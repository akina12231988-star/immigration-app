"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Plus, Trash2, UserCheck } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { dbErrorMessage } from "@/lib/errors";
import {
  EMPTY_SSW2_DUTIES,
  ssw2DutiesOf,
  withInstructeeDefaults,
  type OrgSsw2Duties,
} from "@/lib/org-ssw2-duties";
import {
  candidateNote,
  instructeeCandidates,
  instructeeConflicts,
  normalizeInstructeeName,
  instructeeMissingFields,
  instructeeNationalityOptions,
  instructeeShortage,
  matchesInstructeeNationality,
  requiredInstructeeCount,
  type InstructeeCandidate,
  type InstructeeCandidateWorker,
  type Ssw2Instructee,
} from "@/lib/ssw2-instructees";
import {
  deleteSsw2Instructee,
  fetchSsw2PrepWorkerIds,
  insertSsw2Instructee,
  listSsw2ExternalInstructors,
  listSsw2InstructionLinks,
  listSsw2Instructees,
  updateSsw2Instructee,
} from "@/lib/supabase/queries/ssw2-instructees";
import {
  externalInstructorLabel,
  externalTakenMap,
  isSsw1SpecialExtension,
} from "@/lib/ssw2-external-instructors";
import { toCalcHistory } from "@/lib/supabase/queries/histories";
import type { WorkHistoryRow } from "@/types/db";
import type { WorkHistory } from "@/types/ssw";
import { SSW2_PLEDGE_GUIDE_HREF } from "@/lib/ssw2-pledge-guide";

const INPUT =
  "min-h-[34px] w-full rounded-lg border border-border bg-background px-2 text-xs focus:border-brand focus:outline-none disabled:opacity-60";

// 「２号特定技能外国人の業務内容に関する誓約書」（参考様式第１－３２号）の
// 「２ 当該２号特定技能外国人に指導を受ける対象者一覧」。
// 準備の内容が「特定技能2号申請準備中」「特定技能2号更新の準備中」のときに出す。
// ほかの2号の人の対象者は選べず、同じ人を2行に選ぶこともできない（被らないように）。
export function Ssw2Instructees({
  workerId,
  workerName,
  organizationId,
  field,
  canEdit = false,
}: {
  workerId: string;
  workerName: string;
  organizationId: string | null | undefined;
  field: string; // 特定産業分野（必要な対象者数の判定に使う）
  canEdit?: boolean;
}) {
  const [rows, setRows] = useState<Ssw2Instructee[]>([]);
  const [candidates, setCandidates] = useState<InstructeeCandidate[]>([]);
  // 全員の「だれがだれを指導するか」（被りの確認用）
  const [allLinks, setAllLinks] = useState<Awaited<ReturnType<typeof listSsw2InstructionLinks>>>([]);
  // 対象者の行ごとに選んでいる国籍（空 = すべて）。人数が多いとき、名前の前に国籍でしぼる
  const [nationalityBy, setNationalityBy] = useState<Record<string, string>>({});
  // 所属機関に入れた「対象者の共通の内容」（事業所・役職・職務内容）。空の欄はこれを使う
  const [orgDuties, setOrgDuties] = useState<OrgSsw2Duties>(EMPTY_SSW2_DUTIES);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 読み直しの合図。保存・削除のあとに1つ増やして、下の useEffect を走らせる
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    Promise.all([
      listSsw2Instructees(supabase, workerId),
      listSsw2InstructionLinks(supabase),
      // ほかに2号の申請準備をしている人は候補から外す（所属機関の画面と同じ判定）
      fetchSsw2PrepWorkerIds(supabase),
      supabase
        .from("workers")
        .select(
          "id, name, status, nationality, residence_status, residence_card_no, current_situation, current_organization_id, residence_expiry_date",
        ),
      // 0123 が未適用でも（列が無くても）空で続ける
      organizationId
        ? supabase
            .from("organizations")
            .select("ssw2_duties")
            .eq("id", organizationId)
            .maybeSingle()
            .then(({ data }) => ssw2DutiesOf(data as { ssw2_duties?: unknown } | null))
        : Promise.resolve(EMPTY_SSW2_DUTIES),
      // 支援対象外の２号の方の指導対象者（0250。未適用なら空）
      listSsw2ExternalInstructors(supabase),
    ])
      .then(async ([list, links, ssw2PrepIds, res, org, externals]) => {
        if (cancelled) return;
        const ws = (res.data as (InstructeeCandidateWorker & { residence_expiry_date?: string | null })[] | null) ?? [];
        // 特例延長者（特定技能1号で通算5年を超えて在留）は対象者にできない。
        // 同じ所属機関の人の職歴だけ読んで判定する（読めなければ判定しない）
        const blocked = new Map<string, string>();
        const sameOrg = ws.filter((w) => organizationId && w.current_organization_id === organizationId);
        if (sameOrg.length > 0) {
          const { data: hs } = await supabase
            .from("work_histories")
            .select("*")
            .in(
              "worker_id",
              sameOrg.map((w) => w.id),
            );
          const byWorker = new Map<string, WorkHistory[]>();
          for (const h of (hs as (WorkHistoryRow & { worker_id: string })[] | null) ?? []) {
            const arr = byWorker.get(h.worker_id) ?? [];
            arr.push(toCalcHistory(h));
            byWorker.set(h.worker_id, arr);
          }
          const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" });
          for (const w of sameOrg) {
            if (isSsw1SpecialExtension(w.residence_status, byWorker.get(w.id) ?? [], w.residence_expiry_date, today))
              blocked.set(w.id, "特例延長者");
          }
        }
        if (cancelled) return;
        setRows(list);
        setAllLinks(links);
        setOrgDuties(org);
        // すでにほかの2号申請者の対象者になっている人（様式の留意事項4）
        const taken = new Map<string, string>();
        for (const l of links) {
          if (l.applicantId !== workerId && l.targetWorkerId) taken.set(l.targetWorkerId, l.applicantName);
        }
        // 支援対象外の２号の方（所属機関から聞き取り）が指導している人も選べない
        for (const [id, e] of externalTakenMap(externals)) {
          if (!taken.has(id)) taken.set(id, externalInstructorLabel(e.name));
        }
        setCandidates(
          instructeeCandidates(ws, {
            selfWorkerId: workerId,
            organizationId,
            takenBy: taken,
            ssw2PrepIds,
            linkApplicantIds: new Set(links.map((l) => l.applicantId)),
            blocked,
          }),
        );
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          dbErrorMessage(err, "0120_ssw2_instructees.sql", "指導対象者の読み込みに失敗しました"),
        );
      });
    return () => {
      cancelled = true;
    };
  }, [workerId, organizationId, reloadKey]);

  // ほかの2号の人の対象者と被っている行（氏名を直接入れた人も氏名で比べる）
  const conflicts = useMemo(() => instructeeConflicts(rows, allLinks, workerId), [rows, allLinks, workerId]);

  const handle = async (run: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await run();
      setReloadKey((k) => k + 1);
    } catch (err) {
      // 一意制約（0120）で弾かれたときは、何が起きたかを日本語で伝える
      const code = (err as { code?: string } | null)?.code;
      setError(
        code === "23505"
          ? "この人はすでに、ほかの２号申請者の指導対象者になっています。様式の留意事項4のとおり、同じ人を2か所に書くことはできません。"
          : dbErrorMessage(err, "0120_ssw2_instructees.sql", "保存に失敗しました"),
      );
    } finally {
      setBusy(false);
    }
  };

  const add = () =>
    handle(() =>
      insertSsw2Instructee(createClient(), {
        worker_id: workerId,
        target_worker_id: null,
        name: "",
        residence_card_no: "",
        // 空のままにしておくと、所属機関の共通の内容が使われる（あとで会社側を直しても追従する）
        office: "",
        position: "",
        duties: "",
        sort_order: rows.length,
      }),
    );

  // 画面だけ先に変えて、離れたときに保存する（1文字ごとに保存しない）
  const edit = (id: string, patch: Partial<Ssw2Instructee>) =>
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const save = (row: Ssw2Instructee) =>
    handle(() =>
      updateSsw2Instructee(createClient(), row.id, {
        target_worker_id: row.target_worker_id,
        name: row.name,
        residence_card_no: row.residence_card_no,
        office: row.office,
        position: row.position,
        duties: row.duties,
      }),
    );

  // 登録のある外国人を選んだら、氏名と在留カード番号を入れる
  const pickWorker = (row: Ssw2Instructee, targetId: string) => {
    const c = candidates.find((x) => x.id === targetId);
    const next = {
      ...row,
      target_worker_id: targetId || null,
      name: c ? c.name : row.name,
      residence_card_no: c ? c.residence_card_no : row.residence_card_no,
    };
    setRows((prev) => prev.map((r) => (r.id === row.id ? next : r)));
    void save(next);
  };

  // この人の事業所・役職・職務内容を空にして、所属機関の共通の内容を使う
  const applyOrgDefaults = (row: Ssw2Instructee) => {
    const next = { ...row, office: "", position: "", duties: "" };
    setRows((prev) => prev.map((r) => (r.id === row.id ? next : r)));
    void save(next);
  };

  const hasOrgDefaults =
    !!orgDuties.instructee_office.trim() ||
    !!orgDuties.instructee_position.trim() ||
    !!orgDuties.instructee_duties.trim();

  const remove = (row: Ssw2Instructee) => {
    if (!window.confirm(`「${row.name || "未入力"}」を指導対象者から外します。よろしいですか？`)) return;
    void handle(() => deleteSsw2Instructee(createClient(), row.id));
  };

  const required = requiredInstructeeCount(field);
  const shortage = instructeeShortage(field, rows.length);
  const disabled = !canEdit || busy;
  // 候補に出ている国籍（五十音順・人数付き）
  const nationalities = useMemo(() => instructeeNationalityOptions(candidates), [candidates]);

  return (
    <div className="rounded-xl border border-border p-3">
      <p className="mb-1 flex items-center gap-1.5 text-xs font-bold">
        <UserCheck size={13} className="shrink-0 text-muted" />
        指導を受ける対象者（誓約書 参考様式第１－３２号）
      </p>
      <p className="mb-2 text-[11px] leading-relaxed text-muted">
        {workerName}さんが指導する相手を選びます。候補に出るのは
        <span className="font-bold">同じ所属機関に在籍している外国人</span>だけです
        （すでに特定技能２号を持っている方と、ほかに２号の申請準備をしている方は、指導する側なので出ません）。
        人数が多いときは、先に<span className="font-bold">国籍</span>を選ぶと名前の一覧がしぼれます。
        日本人従業員や、ほかの所属機関の方は「選ばない」にして氏名を直接入力してください。
        対象者は同じ事業所に出勤し、原則同じ部署でフルタイムで働いている人に限ります。
        <span className="font-bold">
          すでに他の２号申請者の対象者になっている人は選べません
        </span>
        （様式の留意事項4）。登録の無い日本人従業員は、氏名を直接入力してください。
        事業所・役職・職務内容が全員同じなら、所属機関の情報の「特定技能２号の指導体制 ＞
        ２ 指導を受ける対象者の共通の内容」に一度入れておくと、空の欄に自動で入ります。
        <Link href={SSW2_PLEDGE_GUIDE_HREF} className="ml-1 font-bold text-brand underline">
          誓約書（1-32号）の作り方の案内 →
        </Link>
      </p>

      {required > 0 && (
        <p
          className={`mb-2 rounded-lg px-2 py-1 text-[11px] font-bold leading-relaxed ${
            shortage > 0 ? "border border-seal/40 bg-seal/10 text-seal" : "bg-background text-muted"
          }`}
        >
          {field || "この分野"}は<span className="mx-0.5">{required}名以上</span>必要です。
          {shortage > 0 ? `いま${rows.length}名なので、あと${shortage}名足してください。` : `いま${rows.length}名で足りています。`}
        </p>
      )}

      {error && (
        <p role="alert" className="mb-2 rounded-lg bg-seal/10 px-2 py-1.5 text-[11px] leading-relaxed text-seal">
          {error}
        </p>
      )}

      <ul className="flex flex-col gap-2">
        {rows.map((row, i) => {
          const missing = instructeeMissingFields(withInstructeeDefaults(row, orgDuties));
          const conflict = conflicts.get(row.id);
          const dupInList = rows.some(
            (r2, j) =>
              j < i &&
              ((row.target_worker_id && r2.target_worker_id === row.target_worker_id) ||
                (!!normalizeInstructeeName(row.name) && normalizeInstructeeName(r2.name) === normalizeInstructeeName(row.name))),
          );
          return (
            <li key={row.id} className={`rounded-lg border p-2 ${conflict || dupInList ? "border-seal bg-seal/5" : "border-border"}`}>
              {conflict && (
                <p className="mb-1 text-[11px] font-bold text-seal">
                  ⚠ この人は {conflict} さんの指導を受ける対象者に登録されています。ほかの2号の人の対象者は書けません（様式の留意事項4）。どちらかから外してください。
                </p>
              )}
              {dupInList && <p className="mb-1 text-[11px] font-bold text-seal">⚠ この一覧に同じ人が2回入っています。</p>}
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-muted">{i + 1}人目</span>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => remove(row)}
                    disabled={busy}
                    className="flex items-center gap-1 text-[11px] font-bold text-seal disabled:opacity-40"
                  >
                    <Trash2 size={12} />
                    外す
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="grid grid-cols-1 gap-2 sm:col-span-2 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)]">
                  <label className="block">
                    <span className="mb-0.5 block text-[11px] text-muted">国籍でしぼる</span>
                    <select
                      value={nationalityBy[row.id] ?? ""}
                      disabled={disabled}
                      onChange={(e) => setNationalityBy((prev) => ({ ...prev, [row.id]: e.target.value }))}
                      className={INPUT}
                    >
                      <option value="">すべての国籍（{candidates.length}人）</option>
                      {nationalities.map((n) => (
                        <option key={n.value} value={n.value}>
                          {n.label}（{n.count}人）
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="mb-0.5 block text-[11px] text-muted">
                      この所属機関の外国人から選ぶ（日本人・ほかの所属機関の方は、下の氏名に直接入力）
                    </span>
                    <select
                      value={row.target_worker_id ?? ""}
                      disabled={disabled}
                      onChange={(e) => pickWorker(row, e.target.value)}
                      className={INPUT}
                    >
                      <option value="">選ばない（氏名を直接入力する）</option>
                      {/* 選んだあとで候補から外れた人（2号になった・ほかの所属機関に移った など）も、選んだまま見えるようにする */}
                      {row.target_worker_id && !candidates.some((c) => c.id === row.target_worker_id) && (
                        <option value={row.target_worker_id}>
                          {row.name || "（氏名未入力）"}（いまは候補の条件から外れています）
                        </option>
                      )}
                      {/* 選んだ国籍の人だけ出す。いま選んでいる人は、国籍でしぼっても消えないように残す */}
                      {candidates
                        .filter(
                          (c) =>
                            matchesInstructeeNationality(c, nationalityBy[row.id] ?? "") ||
                            c.id === row.target_worker_id,
                        )
                        .map((c) => (
                          <option
                            key={c.id}
                            value={c.id}
                            // 他の2号申請者に押さえられている人・この一覧のほかの行で選んだ人は選べないようにする
                            disabled={
                              c.id !== row.target_worker_id &&
                              (c.takenBy !== null ||
                                !!c.blocked ||
                                rows.some((r2) => r2.id !== row.id && r2.target_worker_id === c.id))
                            }
                          >
                            {c.name}（{candidateNote(c)}
                            {c.id !== row.target_worker_id && rows.some((r2) => r2.id !== row.id && r2.target_worker_id === c.id)
                              ? "・この一覧で選び済み"
                              : ""}
                            ）
                          </option>
                        ))}
                    </select>
                  </label>
                </div>
                <label className="block">
                  <span className="mb-0.5 block text-[11px] text-muted">対象者の氏名</span>
                  <input
                    value={row.name}
                    disabled={disabled || row.target_worker_id !== null}
                    onChange={(e) => edit(row.id, { name: e.target.value })}
                    onBlur={() => save(row)}
                    className={INPUT}
                  />
                </label>
                <label className="block">
                  <span className="mb-0.5 block text-[11px] text-muted">
                    在留カード番号（外国人のみ）
                  </span>
                  <input
                    value={row.residence_card_no}
                    disabled={disabled}
                    onChange={(e) => edit(row.id, { residence_card_no: e.target.value })}
                    onBlur={() => save(row)}
                    className={INPUT}
                  />
                </label>
                <label className="block">
                  <span className="mb-0.5 block text-[11px] text-muted">事業所及び所属部署名</span>
                  <input
                    value={row.office}
                    placeholder={orgDuties.instructee_office ? `空なら「${orgDuties.instructee_office}」` : undefined}
                    disabled={disabled}
                    onChange={(e) => edit(row.id, { office: e.target.value })}
                    onBlur={() => save(row)}
                    className={INPUT}
                  />
                </label>
                <label className="block">
                  <span className="mb-0.5 block text-[11px] text-muted">役職又は地位</span>
                  <input
                    value={row.position}
                    placeholder={orgDuties.instructee_position ? `空なら「${orgDuties.instructee_position}」` : undefined}
                    disabled={disabled}
                    onChange={(e) => edit(row.id, { position: e.target.value })}
                    onBlur={() => save(row)}
                    className={INPUT}
                  />
                </label>
                <label className="block sm:col-span-2">
                  <span className="mb-0.5 block text-[11px] text-muted">指導を受ける職務内容</span>
                  <input
                    value={row.duties}
                    placeholder={orgDuties.instructee_duties ? `空なら「${orgDuties.instructee_duties}」` : undefined}
                    disabled={disabled}
                    onChange={(e) => edit(row.id, { duties: e.target.value })}
                    onBlur={() => save(row)}
                    className={INPUT}
                  />
                </label>
              </div>
              {canEdit && hasOrgDefaults && (row.office || row.position || row.duties) && (
                <button
                  type="button"
                  onClick={() => applyOrgDefaults(row)}
                  disabled={busy}
                  className="mt-1.5 text-[11px] font-bold text-brand underline disabled:opacity-40"
                >
                  事業所・役職・職務内容を所属機関の共通の内容にする
                </button>
              )}
              {missing.length > 0 && (
                <p className="mt-1.5 text-[11px] text-seal">
                  誓約書に書けていない欄: {missing.join("・")}
                </p>
              )}
            </li>
          );
        })}
      </ul>

      {canEdit && (
        <button
          type="button"
          onClick={add}
          disabled={busy}
          className="mt-2 flex items-center gap-1 rounded-lg border border-border px-3 py-1.5 text-[11px] font-bold text-muted disabled:opacity-40"
        >
          <Plus size={13} />
          対象者を足す
        </button>
      )}
    </div>
  );
}
