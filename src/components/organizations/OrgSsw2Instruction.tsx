"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ClipboardList, Download, GraduationCap, Loader2, Pencil, Save, X } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { useOrgEditSection } from "@/components/organizations/OrgEditContext";
import { createClient } from "@/lib/supabase/client";
import { dbErrorMessage, errorMessage } from "@/lib/errors";
import {
  SSW2_DUTY_FIELDS,
  SSW2_INSTRUCTEE_DEFAULT_FIELDS,
  type OrgSsw2Duties,
} from "@/lib/org-ssw2-duties";
import { updateOrganizationSsw2Duties } from "@/lib/supabase/queries/organizations";
import { SSW2_PLEDGE_GUIDE_HREF } from "@/lib/ssw2-pledge-guide";
import {
  isSsw2Applicant,
  isSsw2Holder,
  orgSsw2Field,
  requiredInstructeeCount,
  ssw2ApplicantOrgId,
  ssw2Capacity,
  type InstructeeCandidateWorker,
  type Ssw2Applicant,
} from "@/lib/ssw2-instructees";
import {
  fetchSsw2PrepWorkerIds,
  listSsw2ExternalInstructors,
  listSsw2InstructionLinks,
  listSsw2RosterWorkers,
  type Ssw2InstructionLink,
} from "@/lib/supabase/queries/ssw2-instructees";
import {
  externalInstructorLabel,
  externalTakenMap,
  SSW2_PLEDGE_EXEMPT_NOTE,
  ssw2RosterFileName,
  ssw2RosterSheets,
  type Ssw2ExternalInstructor,
  type Ssw2InstructorGroup,
  type Ssw2MemberState,
  type Ssw2RosterWorker,
} from "@/lib/ssw2-external-instructors";
import { employmentStartForOrg } from "@/lib/monthly-billing";
import { buildXlsx, downloadBlob } from "@/lib/xlsx-export";
import { OrgSsw2ExternalInstructors } from "@/components/organizations/OrgSsw2ExternalInstructors";

// 所属機関の画面に出す「特定技能２号の指導体制」。
//  ・誰が誰の指導対象になっているかを一覧で見せる（在籍者ごとにも出す）
//  ・この機関があと何人２号を受け入れられるかを出す
// 入力そのものは、各人の申請準備（準備の内容＝特定技能2号申請準備中）で行う。
const DUTY_INPUT =
  "min-h-[34px] w-full rounded-lg border border-border bg-background px-2 text-xs focus:border-brand focus:outline-none disabled:opacity-60";

export function OrgSsw2Instruction({
  organizationId,
  organizationName = "",
  duties: initialDuties,
  canEdit = false,
}: {
  organizationId: string;
  organizationName?: string;
  duties: OrgSsw2Duties;
  canEdit?: boolean;
}) {
  // 誓約書の「１ 業務内容」。この会社に一度登録しておけば、２号の申請のたびに自動で入る
  const [duties, setDuties] = useState<OrgSsw2Duties>(initialDuties);
  const [dutiesBusy, setDutiesBusy] = useState(false);
  const [dutiesSaved, setDutiesSaved] = useState(false);
  const [dutiesError, setDutiesError] = useState<string | null>(null);
  // 入力は「編集」を押してから。保存は右上の「保存」で（うっかり書き換えないように）
  const [editing, setEditing] = useState(false);
  const [savedDuties, setSavedDuties] = useState<OrgSsw2Duties>(initialDuties);
  const dirty = JSON.stringify(duties) !== JSON.stringify(savedDuties);

  const saveDuties = async (next: OrgSsw2Duties): Promise<boolean> => {
    setDutiesBusy(true);
    setDutiesError(null);
    try {
      await updateOrganizationSsw2Duties(createClient(), organizationId, next);
      setSavedDuties(next);
      setDutiesSaved(true);
      setEditing(false);
      return true;
    } catch (err) {
      setDutiesError(dbErrorMessage(err, "0123_org_ssw2_duties.sql", "保存に失敗しました"));
      return false;
    } finally {
      setDutiesBusy(false);
    }
  };
  // 所属機関の画面の中では、画面の上の「編集」「編集した内容を保存」で入力・保存する（編集ボタンは1つだけ）
  const pageEdit = useOrgEditSection("ssw2", {
    dirty,
    save: () => saveDuties(duties),
    reset: () => {
      setDuties(savedDuties);
      setDutiesError(null);
    },
  });
  const isEditing = pageEdit ? pageEdit.editing : editing;
  const cancelEdit = () => {
    if (dirty && !window.confirm("入力した内容を保存せずに戻します。よろしいですか？")) return;
    setDuties(savedDuties);
    setDutiesError(null);
    setEditing(false);
  };
  // 保存していない入力があるまま画面を離れようとしたら知らせる
  useEffect(() => {
    if (pageEdit || !editing || !dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [pageEdit, editing, dirty]);

  const [workers, setWorkers] = useState<InstructeeCandidateWorker[]>([]);
  const [rawLinks, setLinks] = useState<Ssw2InstructionLink[]>([]);
  // 申請種別が「特定技能2号申請準備中」の申請準備がある人（申請準備の画面と同じ判定に使う）
  const [ssw2PrepIds, setSsw2PrepIds] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  // 支援対象外の２号の方（0250）。全機関分（ほかの機関の対象者も「選べない」に数えるため）
  const [externals, setExternals] = useState<Ssw2ExternalInstructor[]>([]);
  const [extError, setExtError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  // 特定技能２号を取ったときに1-32号がいらなかった人（0251）
  const [exempt, setExempt] = useState<Set<string>>(new Set());
  const [exemptReady, setExemptReady] = useState(true);
  const [exemptError, setExemptError] = useState<string | null>(null);
  const toggleExempt = async (workerId: string, on: boolean) => {
    setExemptError(null);
    const { error: upErr } = await createClient()
      .from("workers")
      .update({ ssw2_pledge_exempt: on })
      .eq("id", workerId);
    if (upErr) {
      setExemptError(dbErrorMessage(upErr, "0251_ssw2_pledge_exempt.sql", "保存に失敗しました"));
      return;
    }
    setExempt((prev) => {
      const next = new Set(prev);
      if (on) next.add(workerId);
      else next.delete(workerId);
      return next;
    });
  };

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    Promise.all([
      listSsw2InstructionLinks(supabase),
      fetchSsw2PrepWorkerIds(supabase),
      // 1-32号がいらなかった印（0251）が無い古いDBでも開けるよう、無ければ外して読み直す
      (async () => {
        const cols =
          "id, name, status, field, residence_status, residence_card_no, current_situation, current_organization_id, application_prep_organization_id";
        const first = await supabase.from("workers").select(`${cols}, ssw2_pledge_exempt`);
        if (!first.error) return { res: first, exemptReady: true };
        return { res: await supabase.from("workers").select(cols), exemptReady: false };
      })(),
      // 0250 が未適用のときは、欄の中にだけ知らせてほかは出す
      listSsw2ExternalInstructors(supabase, { strict: true }).catch((err) => {
        if (!cancelled)
          setExtError(
            dbErrorMessage(err, "0250_ssw2_external_instructors.sql", "支援対象外の２号の方を読み込めませんでした"),
          );
        return [] as Ssw2ExternalInstructor[];
      }),
    ])
      .then(([linkRows, prepIds, { res, exemptReady: ready }, extRows]) => {
        if (cancelled) return;
        setExternals(extRows);
        setExemptReady(ready);
        setLinks(linkRows);
        setSsw2PrepIds(prepIds);
        const ws = (res.data as (InstructeeCandidateWorker & { ssw2_pledge_exempt?: boolean })[] | null) ?? [];
        setWorkers(ws);
        setExempt(new Set(ws.filter((w) => w.ssw2_pledge_exempt).map((w) => w.id)));
        setLoaded(true);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(dbErrorMessage(err, "0120_ssw2_instructees.sql", "指導体制を読み込めませんでした"));
        setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [organizationId]);

  // 退職した人のつながりは数えない（退職の届出を保存したときに消しているが、
  // ステータスを手で「退職」にしたときなど、消えていない分もここで外す）
  const retired = new Set(workers.filter((w) => w.status === "退職").map((w) => w.id));
  const links = rawLinks.filter(
    (l) => !retired.has(l.applicantId) && !(l.targetWorkerId && retired.has(l.targetWorkerId)),
  );

  // この機関に在籍している外国人
  const members = workers.filter(
    (w) => w.current_organization_id === organizationId && w.status !== "退職",
  );
  const field = orgSsw2Field(members);

  // いま2号の準備をしている人（申請準備の画面と同じ判定）。
  //  ・申請種別が２号の申請準備がある／只今の状況が２号の申請準備中／対象者を登録している
  //  ・許可が出て、在留資格がすでに特定技能2号になった人は外す
  const linkApplicantIds = new Set(links.map((l) => l.applicantId));
  const allApplicants = workers.filter((w) =>
    isSsw2Applicant(w, { ssw2PrepIds, linkApplicantIds }),
  );
  const allApplicantIds = new Set(allApplicants.map((w) => w.id));
  // この機関で申請する人。申請準備の所属機関（転職先）があればそちらで数える
  const applicants: Ssw2Applicant[] = allApplicants
    .filter((w) => ssw2ApplicantOrgId(w) === organizationId)
    .map((w) => ({
      workerId: w.id,
      name: w.name,
      field: (w.field ?? "").trim(),
      instructeeCount: links.filter((l) => l.applicantId === w.id).length,
    }));

  // すでに誰かの対象者になっている人（会社をまたいで見る）
  const takenBy = new Map<string, string>();
  for (const l of links) if (l.targetWorkerId) takenBy.set(l.targetWorkerId, l.applicantName);
  // 支援対象外の２号の方（所属機関から聞き取り）が指導している人
  const extTaken = externalTakenMap(externals);
  const orgExternals = externals.filter((e) => e.organization_id === organizationId);

  // まだ誰の対象者にもなっていない、この機関の在籍者。
  // 2号の申請準備をしている人（ほかの機関へ転職して申請する人も）と、
  // すでに特定技能2号の人は指導する側なので、対象者の候補には数えない
  const freeMembers = members.filter(
    (w) =>
      !takenBy.has(w.id) &&
      !extTaken.has(w.id) &&
      !allApplicantIds.has(w.id) &&
      !isSsw2Holder(w.residence_status),
  );
  const workerById = new Map(workers.map((w) => [w.id, w]));
  const orgIdOf = (id: string) => {
    const w = workerById.get(id);
    return w ? ssw2ApplicantOrgId(w) : null;
  };

  const cap = ssw2Capacity({ field, applicants, free: freeMembers.length });

  // 在籍者ごとの２号の指導の状況（画面の「在籍者ごとの状況」とエクセルで共通）
  const stateOf = (w: InstructeeCandidateWorker): Ssw2MemberState => {
    if (allApplicantIds.has(w.id)) return { kind: "applicant", elsewhere: orgIdOf(w.id) !== organizationId };
    if (isSsw2Holder(w.residence_status)) return { kind: "holder" };
    const by = takenBy.get(w.id);
    if (by) return { kind: "instructee", by };
    const ext = extTaken.get(w.id);
    if (ext) return { kind: "external", by: ext.name, birth: ext.birth ?? "", nationality: ext.nationality };
    return { kind: "free" };
  };

  // 在籍名簿（２号の指導担当つき）をエクセルで出す
  const exportRoster = async () => {
    setExporting(true);
    setExportError(null);
    try {
      const raw = await listSsw2RosterWorkers(createClient(), members.map((w) => w.id));
      const byId = new Map(raw.map((r) => [String(r.id), r]));
      const str = (v: unknown) => (v == null ? "" : String(v));
      const rows = members.map((w) => {
        const r = byId.get(w.id) ?? {};
        const worker: Ssw2RosterWorker = {
          id: w.id,
          name: w.name,
          kana: str(r.kana),
          employee_code: str(r.employee_code),
          nationality: str(r.nationality),
          gender: str(r.gender),
          birth: str(r.birth),
          residence_status: str(r.residence_status ?? w.residence_status),
          residence_card_no: str(r.residence_card_no ?? w.residence_card_no),
          employment_start: employmentStartForOrg(
            {
              employment_start_on: (r.employment_start_on as string | null) ?? null,
              org_employment_starts: r.org_employment_starts as never,
            },
            organizationId,
          ),
          residence_expiry_date: str(r.residence_expiry_date),
          assigned_office: str(r.assigned_office),
        };
        const st = stateOf(w);
        return {
          worker,
          state: st,
          note: st.kind === "holder" && exempt.has(w.id) ? SSW2_PLEDGE_EXEMPT_NOTE : "",
        };
      });
      // ２号の方ごと: この機関で申請する人・この機関の在籍者を指導している人と、支援対象外の方
      const memberIds = new Set(members.map((w) => w.id));
      const applicantIdsHere = new Set<string>(applicants.map((a) => a.workerId));
      for (const l of links) if (l.targetWorkerId && memberIds.has(l.targetWorkerId)) applicantIdsHere.add(l.applicantId);
      const groups: Ssw2InstructorGroup[] = [...applicantIdsHere].map((id) => {
        const mine = links.filter((l) => l.applicantId === id);
        return {
          name: workerById.get(id)?.name ?? mine[0]?.applicantName ?? "（不明）",
          kind: "当社で支援",
          birth: "",
          nationality: "",
          targets: mine.map((l) => l.targetName || "（氏名未入力）"),
          note: "",
        };
      });
      for (const e of orgExternals) {
        groups.push({
          name: e.name,
          kind: "支援対象外（所属機関から聞き取り）",
          birth: e.birth ?? "",
          nationality: e.nationality,
          targets: (e.target_worker_ids ?? []).map((id) => workerById.get(id)?.name ?? "（不明）"),
          note: e.note,
        });
      }
      const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" });
      const orgName = organizationName || "所属機関";
      const blob = await buildXlsx(ssw2RosterSheets({ orgName, baseDate: today, rows, groups }));
      downloadBlob(blob, ssw2RosterFileName(orgName, today));
    } catch (err) {
      setExportError(errorMessage(err, "エクセルの書き出しに失敗しました"));
    } finally {
      setExporting(false);
    }
  };

  if (!loaded) return null;

  return (
    <Card className="p-4">
      <h2 className="mb-1 flex flex-wrap items-center gap-2 text-sm font-bold">
        <GraduationCap size={16} />
        特定技能２号の指導体制
        {/* 右上の編集・保存。「編集」を押すまでは入力できない */}
        {canEdit && !pageEdit && (
          <span className="ml-auto flex items-center gap-1.5">
            {editing ? (
              <>
                {dirty && <span className="text-[11px] font-bold text-seal">保存していない変更があります</span>}
                <button
                  type="button"
                  onClick={cancelEdit}
                  disabled={dutiesBusy}
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-border px-2.5 text-xs font-bold text-muted disabled:opacity-50"
                >
                  <X size={13} />
                  やめる
                </button>
                <button
                  type="button"
                  onClick={() => void saveDuties(duties)}
                  disabled={dutiesBusy}
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-brand px-3 text-xs font-bold text-brand-foreground disabled:opacity-50"
                >
                  <Save size={13} />
                  {dutiesBusy ? "保存中…" : "保存"}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setEditing(true);
                  setDutiesSaved(false);
                }}
                className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-border px-2.5 text-xs font-bold text-brand"
              >
                <Pencil size={13} />
                編集
              </button>
            )}
          </span>
        )}
      </h2>
      <p className="mb-3 text-[11px] leading-relaxed text-muted">
        ２号の申請には、誓約書（参考様式第１－３２号）に「指導を受ける対象者」を書きます。
        同じ人を2人以上の２号申請者の対象者にすることはできないので、この機関で何人まで
        受け入れられるかが決まります。対象者の登録は、各人の
        <span className="font-bold">申請準備 ＞ 準備の内容「在留資格の変更許可（特定技能２号）※本人申請」</span>
        から行います。
        <Link href={SSW2_PLEDGE_GUIDE_HREF} className="ml-1 font-bold text-brand underline">
          誓約書（1-32号）の作り方の案内 →
        </Link>
      </p>

      {error && (
        <p role="alert" className="mb-3 rounded-lg bg-seal/10 px-3 py-2 text-xs text-seal">
          {error}
        </p>
      )}

      {/* 誓約書の「１ 業務内容」。この会社に一度登録しておけば、２号の申請のたびに自動で入る */}
      <div className="mb-3 rounded-xl border border-border p-3">
        <p className="mb-1 flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
          １　当該２号特定技能外国人の業務内容
          <Link
            href={`/organizations/${organizationId}/ssw2-interview`}
            className="flex items-center gap-1 rounded-lg border border-brand px-2.5 py-1 text-[11px] font-bold text-brand"
          >
            <ClipboardList size={12} />
            聞き取りの質問票を印刷
          </Link>
        </p>
        <p className="mb-2 text-[11px] leading-relaxed text-muted">
          この会社で２号を申請するときに出す誓約書の欄です。一度入れておけば、同じ会社で申請する
          たびに誓約書に貼る文章へ自動で入ります。会社に聞かないと分からないときは、右の質問票を印刷して
          そのまま聞いてください。在留諸申請の許否に大きく影響するため、具体的に書きます。
        </p>
        {dutiesError && (
          <p role="alert" className="mb-2 rounded-lg bg-seal/10 px-2 py-1.5 text-[11px] text-seal">
            {dutiesError}
          </p>
        )}
        <div className="flex flex-col gap-2">
          {SSW2_DUTY_FIELDS.map((f) => (
            <label key={f.key} className="block">
              <span className="mb-0.5 block text-[11px] font-bold text-muted">
                {f.no} {f.label}
              </span>
              {f.multiline ? (
                <textarea
                  rows={3}
                  value={duties[f.key]}
                  disabled={!canEdit || !isEditing || dutiesBusy}
                  onChange={(e) => {
                    setDuties({ ...duties, [f.key]: e.target.value });
                    setDutiesSaved(false);
                  }}
                  className={`${DUTY_INPUT} min-h-[72px] py-1.5 leading-relaxed`}
                />
              ) : (
                <input
                  value={duties[f.key]}
                  disabled={!canEdit || !isEditing || dutiesBusy}
                  onChange={(e) => {
                    setDuties({ ...duties, [f.key]: e.target.value });
                    setDutiesSaved(false);
                  }}
                  className={DUTY_INPUT}
                />
              )}
              {f.hint && <span className="mt-0.5 block text-[11px] text-muted">{f.hint}</span>}
            </label>
          ))}
        </div>
        <p className="mt-1.5 text-[11px] text-muted">
          {dutiesBusy
            ? "保存中…"
            : isEditing
              ? pageEdit
                ? "入力したら画面の上の「編集した内容を保存」を押してください。"
                : "入力したら右上の「保存」を押してください。"
              : dutiesSaved
                ? "保存しました。"
                : pageEdit
                  ? "直すときは画面の上の「編集」を押してください。"
                  : "直すときは右上の「編集」を押してください。"}
        </p>
      </div>

      {/* 誓約書の「２ 指導を受ける対象者一覧」の共通の内容。対象者が全員同じなら、ここに一度入れれば自動で入る */}
      <div className="mb-3 rounded-xl border border-border p-3">
        <p className="mb-1 text-xs font-bold">２　指導を受ける対象者の共通の内容</p>
        <p className="mb-2 text-[11px] leading-relaxed text-muted">
          対象者が全員同じ事業所・役職・職務内容なら、ここに一度入れておけば、各人の申請準備で
          対象者を足したときと、誓約書に貼る文章に自動で入ります。対象者ごとに違うときは、
          申請準備の「指導を受ける対象者」でその人の欄を直してください（そちらが優先されます）。
        </p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {SSW2_INSTRUCTEE_DEFAULT_FIELDS.map((f) => (
            <label key={f.key} className={`block ${f.key === "instructee_duties" ? "sm:col-span-2" : ""}`}>
              <span className="mb-0.5 block text-[11px] font-bold text-muted">{f.label}</span>
              <input
                value={duties[f.key]}
                disabled={!canEdit || !isEditing || dutiesBusy}
                placeholder={f.placeholder}
                onChange={(e) => {
                  setDuties({ ...duties, [f.key]: e.target.value });
                  setDutiesSaved(false);
                }}
                className={DUTY_INPUT}
              />
            </label>
          ))}
        </div>
        <p className="mt-1.5 text-[11px] text-muted">
          {dutiesBusy
            ? "保存中…"
            : isEditing
              ? pageEdit
                ? "入力したら画面の上の「編集した内容を保存」を押してください。"
                : "入力したら右上の「保存」を押してください。"
              : dutiesSaved
                ? "保存しました。"
                : pageEdit
                  ? "直すときは画面の上の「編集」を押してください。"
                  : "直すときは右上の「編集」を押してください。"}
        </p>
      </div>

      {/* 受け入れ可能人数 */}
      <div className="mb-3 rounded-xl border border-border p-3">
        <p className="mb-1.5 text-xs font-bold">あと何人２号を受け入れられるか</p>
        {cap.required === 0 ? (
          <p className="text-[11px] leading-relaxed text-muted">
            {field
              ? `この機関の分野（${field}）は、様式に必要な対象者数の記載がありません。対象者が不在でも差し支えない分野です（在籍する場合は必ず記載します）。`
              : "在籍者の特定産業分野が未登録のため、必要な対象者数を判定できません。外国人詳細の「特定産業分野・職種」を登録すると出ます。"}
          </p>
        ) : (
          <>
            <p
              className={`text-sm font-bold ${cap.more === 0 ? "text-seal" : "text-brand"}`}
            >
              {cap.more === 0
                ? "いまの人数では、これ以上受け入れられません"
                : `あと ${cap.more} 名まで受け入れられます`}
            </p>
            <ul className="mt-1.5 flex flex-col gap-0.5 text-[11px] leading-relaxed text-muted">
              <li>
                分野: {field}（２号1人あたり <span className="font-bold">{cap.required}名以上</span> の対象者が必要）
              </li>
              <li>いま２号の準備をしている人: {cap.applicants}名</li>
              <li>
                対象者に選べる在籍者（まだ誰にも紐づいていない人）:{" "}
                <span className="font-bold">{cap.free}名</span>
              </li>
              {cap.shortage > 0 && (
                <li className="font-bold text-seal">
                  準備中の人の対象者が、あと {cap.shortage}名 足りていません
                </li>
              )}
            </ul>
            <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
              ほかの所属機関の方や、登録の無い日本人従業員を対象者にする場合は、この人数に
              含まれていません。実際にはもう少し受け入れられることがあります。
            </p>
          </>
        )}
      </div>

      {/* 誰が誰を指導するか */}
      <p className="mb-1.5 text-xs font-bold">２号申請者ごとの指導対象者</p>
      {applicants.length === 0 ? (
        <p className="mb-3 text-[11px] text-muted">
          この機関には、いま２号の準備をしている方がいません。
        </p>
      ) : (
        <ul className="mb-3 flex flex-col gap-2">
          {applicants.map((a) => {
            const mine = links.filter((l) => l.applicantId === a.workerId);
            const need = requiredInstructeeCount(a.field || field);
            const short = Math.max(0, need - mine.length);
            return (
              <li key={a.workerId} className="rounded-lg border border-border p-2">
                <p className="text-xs font-bold">
                  <Link href={`/workers/${a.workerId}`} className="text-brand underline">
                    {a.name}
                  </Link>
                  <span className="ml-1.5 font-normal text-muted">
                    {a.field || field}
                    {need > 0 ? `・${need}名以上必要` : "・人数の決まりなし"}
                    {workerById.get(a.workerId)?.current_organization_id !== organizationId &&
                      "・この機関へ転職して申請"}
                  </span>
                </p>
                {mine.length === 0 ? (
                  <p className="mt-1 text-[11px] text-seal">対象者がまだ登録されていません。</p>
                ) : (
                  <ol className="mt-1 flex flex-col gap-0.5 text-[11px] text-muted">
                    {mine.map((l, i) => (
                      <li key={`${l.applicantId}-${i}`}>
                        {i + 1}. {l.targetName || "（氏名未入力）"}
                        {l.targetWorkerId ? "" : "（登録の無い方・手入力）"}
                        {(l.office || duties.instructee_office) ? ` ／ ${l.office || duties.instructee_office}` : ""}
                      </li>
                    ))}
                  </ol>
                )}
                {short > 0 && (
                  <p className="mt-1 text-[11px] font-bold text-seal">あと {short}名 足してください。</p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {/* 支援対象外の２号の方（所属機関から聞き取り） */}
      <OrgSsw2ExternalInstructors
        organizationId={organizationId}
        members={members.map((w) => ({ id: w.id, name: w.name }))}
        selectable={new Set(freeMembers.map((w) => w.id))}
        takenNote={(id) => {
          const w = workerById.get(id);
          if (!w) return null;
          const st = stateOf(w);
          if (st.kind === "instructee") return `${st.by}さんの対象者`;
          if (st.kind === "external") return `${externalInstructorLabel(st.by)}の対象者`;
          if (st.kind === "applicant") return "２号の申請準備中";
          if (st.kind === "holder") return "特定技能２号";
          return null;
        }}
        externals={orgExternals}
        onChange={(next) =>
          setExternals((prev) => [...prev.filter((e) => e.organization_id !== organizationId), ...next])
        }
        canEdit={canEdit}
        loadError={extError}
      />

      {/* 在籍者ごとの状況（誰の指導として登録されているか） */}
      <div className="mb-1.5 flex flex-wrap items-center gap-2">
        <p className="text-xs font-bold">在籍者ごとの状況</p>
        <button
          type="button"
          onClick={() => void exportRoster()}
          disabled={exporting || members.length === 0}
          className="ml-auto inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-brand/40 bg-brand/10 px-2.5 text-xs font-bold text-brand disabled:opacity-50"
        >
          {exporting ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
          在籍名簿をエクセルで出力（２号の指導担当つき）
        </button>
      </div>
      {!exemptReady && (
        <p className="mb-1.5 text-[11px] text-muted">
          「２号を取ったときに1-32号はいらなかった」のチェックを使うには、Supabase の SQL Editor で
          0251_ssw2_pledge_exempt.sql を適用してください。
        </p>
      )}
      {exemptError && (
        <p role="status" className="mb-1.5 text-[11px] font-bold text-seal">
          {exemptError}
        </p>
      )}
      {exportError && (
        <p role="status" className="mb-1.5 text-[11px] font-bold text-seal">
          {exportError}
        </p>
      )}
      {members.length === 0 ? (
        <p className="text-[11px] text-muted">在籍中の外国人がいません。</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {members.map((w) => {
            const by = takenBy.get(w.id);
            const ext = extTaken.get(w.id);
            const isApplicant = allApplicantIds.has(w.id);
            // ほかの所属機関（転職先）で２号を申請する人
            const elsewhere = isApplicant && orgIdOf(w.id) !== organizationId;
            return (
              <li key={w.id} className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <Link href={`/workers/${w.id}`} className="font-bold text-brand underline">
                  {w.name}
                </Link>
                {isApplicant ? (
                  <span className="rounded border border-brand/40 bg-brand/10 px-1.5 py-0.5 font-bold text-brand">
                    {elsewhere ? "２号の申請準備中（転職先で申請）" : "２号の申請準備中"}
                  </span>
                ) : isSsw2Holder(w.residence_status) ? (
                  <>
                    <span className="rounded border border-border px-1.5 py-0.5 text-muted">
                      特定技能２号（指導する側）
                    </span>
                    {/* ２号を取ったときに1-32号がいらなかった人（0251） */}
                    {exemptReady && (
                      <label className="inline-flex items-center gap-1 rounded border border-brand/40 px-1.5 py-0.5 text-brand">
                        <input
                          type="checkbox"
                          checked={exempt.has(w.id)}
                          disabled={!canEdit}
                          onChange={(e) => void toggleExempt(w.id, e.target.checked)}
                        />
                        ２号を取ったときに1-32号はいらなかった
                      </label>
                    )}
                    {exempt.has(w.id) && (
                      <span className="basis-full rounded border border-amber-400/60 bg-amber-50 px-2 py-1 text-amber-800">
                        備考：{SSW2_PLEDGE_EXEMPT_NOTE}
                      </span>
                    )}
                  </>
                ) : by ? (
                  <span className="rounded border border-seal/40 bg-seal/10 px-1.5 py-0.5 font-bold text-seal">
                    {by}さんの指導対象者
                  </span>
                ) : ext ? (
                  <span className="rounded border border-amber-400/60 bg-amber-50 px-1.5 py-0.5 font-bold text-amber-700">
                    {ext.name || "（氏名未入力）"}さん（支援対象外）の指導対象者
                  </span>
                ) : (
                  <span className="rounded border border-border px-1.5 py-0.5 text-muted">
                    空き（対象者にできます）
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
