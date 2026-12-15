"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { FileDropArea } from "@/components/ui/FileDropArea";
import { useCurrentPath } from "@/hooks/useCurrentPath";
import { supportPrintHref } from "@/lib/support-print-link";
import { Briefcase, Printer, Upload } from "lucide-react";
import { CopyButton } from "@/components/ui/CopyButton";
import { createClient } from "@/lib/supabase/client";
import { getAppSetting } from "@/lib/supabase/queries/app-settings";
import { listEmployees } from "@/lib/supabase/queries/employees";
import { listWorkersForSupport, updateWorker } from "@/lib/supabase/queries/workers";
import { dbErrorMessage } from "@/lib/errors";
import { listOrganizationFiles } from "@/lib/supabase/queries/organization-files";
import { getOrgFilePreviewUrl } from "@/app/(app)/organizations/actions";
import { getSupportOrgFilePreviewUrl, listSupportOrgFiles, type SupportOrgFileView } from "@/app/(app)/support-org/actions";
import { AttachedFileButton } from "@/components/ui/AttachedFileButton";
import { SUPPORT_ORG_LISTING_FILE_KIND } from "@/lib/support-org-info";
import {
  CUSTODIAN_SETTING_KEY,
  interpreterForNationality,
  mergeCustodianInfo,
  mergeSupportOrgLists,
  type CustodianInfo,
  type SupportOrgInterpreter,
} from "@/lib/custody";
import {
  WORKERS_PER_SUPPORT_STAFF,
  isActiveEmployee,
  isSupportedSsw1,
  orgSupportManagers,
  orgSupportStaff,
  requiredSupportStaffCount,
  type SupportWorker,
} from "@/lib/support-system";
import { ORG_FILE_KIND_AGRI_NOTICE, latestOrgFiles, orgFilesPrintHref } from "@/lib/org-attachments";
import { filledCouncilSubmissions, lodgingContractKind, normalizeOrganizationIntake } from "@/lib/organization-intake";
import { uploadOrgFiles } from "@/lib/org-file-upload";
import { rosterJpDate } from "@/lib/roster";
import { todayStr } from "@/lib/ssw/calc";
import { findPlanDatesForTodo, listPlanDates } from "@/lib/supabase/queries/plan-dates";
import { listWorkerWages, updateWorkerWage } from "@/lib/supabase/queries/wages";
import {
  HOUSING_PATTERNS,
  effectiveHousingMain,
  housingFallbackText,
  housingPatternOf,
  housingPlanToJson,
  normalizeHousingPlan,
  pickPrepWage,
  type HousingPatternKey,
  type HousingPlan,
} from "@/lib/prep-117-housing";
import { formatYen, housingNoteChargeMismatch, lodgingHousingNote } from "@/lib/wage-calc";
import { OrgAttachmentPreview } from "@/components/workers/ApplicationPrepExtras";
import type { Employee, Organization, OrganizationFileRow, WorkerWage } from "@/types/db";

// 申請準備の詳細ページで使う、登録支援機関・所属機関の情報。
//  ・PlacementAgencyCard: 職業紹介事業者の情報（あっせん「有り」のときに出す。コピーできる）
//  ・Prep117Section: １－１７号の特定技能外国人支援計画書に記載する項目（1つずつコピーできる）
//  ・PrepAgriNoticeSection: 所属機関の農業特定技能加入通知書（未登録ならこの場で添付）

// 値と「コピー」ボタンの1行。値が無いときは「未登録」
function CopyRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-h-[40px] items-center gap-2 border-t border-border px-3 py-1.5 text-xs first:border-t-0">
      <span className="w-28 shrink-0 text-[11px] text-muted">{label}</span>
      <span className={`min-w-0 flex-1 ${value ? "font-bold" : "text-muted"}`}>{value || "未登録"}</span>
      {value && <CopyButton value={value} label={`${label}をコピー`} size={13} className="inline-flex shrink-0" />}
    </div>
  );
}

// 職業紹介事業者（国内）＝当社の情報（登録支援機関の画面で登録。全員共通）
export function PlacementAgencyCard() {
  const [info, setInfo] = useState<CustodianInfo | null>(null);
  useEffect(() => {
    let cancelled = false;
    void getAppSetting<Record<string, unknown>>(createClient(), CUSTODIAN_SETTING_KEY)
      .catch(() => null)
      .then((setting) => {
        if (!cancelled) setInfo(mergeCustodianInfo(setting));
      });
    return () => {
      cancelled = true;
    };
  }, []);
  if (!info) return null;
  const rows: [string, string][] = [
    ["許可・届出受理番号", info.placementLicenseNo],
    ["受理年月日", info.placementLicensedOn ? rosterJpDate(info.placementLicensedOn) : ""],
    ["職業紹介事業者の区分", info.placementKind],
    ["職業紹介事業者の氏名", info.placementName],
    ["郵便番号", info.placementPostal],
    ["住所", info.placementAddress],
    ["電話番号", info.placementTel],
  ];
  return (
    <div className="rounded-xl border border-border bg-surface p-3">
      <p className="mb-1 flex flex-wrap items-center gap-1.5 text-sm font-bold">
        <Briefcase size={15} className="text-brand" />
        職業紹介事業者の情報
        <Link href="/support-org" className="ml-auto text-[11px] font-bold text-brand hover:underline">
          登録支援機関の画面で変更 →
        </Link>
      </p>
      <p className="mb-2 text-[11px] text-muted">申請書の「職業紹介事業者（国内）」に書く当社の情報です（全員共通）。</p>
      <div className="overflow-hidden rounded-lg border border-border">
        {rows.map(([k, v]) => (
          <CopyRow key={k} label={k} value={v} />
        ))}
      </div>
      {/* 人材サービス総合サイトに掲載している画面（最新版の画像。登録支援機関の画面で添付） */}
      <ListingImages />
    </div>
  );
}

interface PlanWorker {
  id: string;
  name: string;
  birth: string | null;
  gender: string;
  nationality: string;
}

// １－１７号の特定技能外国人支援計画書に記載する項目。どの値も1つずつコピーできる
//  1. 外国人（連名の方を含む）: 氏名・生年月日・性別・国籍
//  2. 所属機関: 会社名・住所・電話番号
//  3. 支援している特定技能外国人の人数
//  4. 支援責任者・支援担当者の名簿（A4で印刷）
//  5. 事前ガイダンスの実施日（支援計画書の日付から）
//  6. 住居（A 自分で契約／B 社宅・賃貸物件／C 社宅・自己所有物件 のどれにするかを選ぶ。未選択なら 1-6号別紙の居住費から。
//     選んだ欄に雇用開始日、できなかったときに対応予定の候補の欄に「○の社宅入居に合意しなかった場合、実施予定」）
//  7. 生活オリエンテーションの実施日（支援計画書の日付から）
//  8. 所属機関の協力確認書: 提出先・提出日
export function Prep117Section({
  orgId,
  workerIds,
  todoNo = "",
  refreshKey = 0,
  canEdit = false,
  rosterPrintedOn = null,
  onRosterPrinted,
}: {
  orgId: string | null;
  workerIds: string[];
  rosterPrintedOn?: string | null; // 名簿を印刷した日（申請準備ごと。未印刷なら null）
  onRosterPrinted?: () => void; // 名簿の印刷ボタンを押したとき（印刷した日を記録する）
  todoNo?: string; // 支援計画書の日付（事前ガイダンス・雇用開始日・生活オリエンテーション）を引くTODO番号
  refreshKey?: number; // 値が変わると読み直す（同じページで支援計画書の日付などを保存したとき）
  canEdit?: boolean; // 住居の選択（6. 住居）をこの場で保存できるか
}) {
  const workerKey = workerIds.join(",");
  // 名簿の印刷ページの「←」で、この申請準備の画面へ戻れるようにする
  const currentPath = useCurrentPath();
  const [data, setData] = useState<{
    key: string;
    workers: PlanWorker[];
    employees: Employee[];
    supportWorkers: SupportWorker[];
    org: Organization | null;
    planDates: Record<string, string>; // 保存済みの支援計画書の日付（es / guid / orient など）
    wage: WorkerWage | null; // 1-6号別紙（居住費）を見る賃金の記録
    housingPlan: HousingPlan; // 6. 住居の選択（workers.housing_plan。0209）
    interpreters: SupportOrgInterpreter[]; // 登録支援機関の情報で言語ごとに登録した通訳者
  } | null>(null);
  // 6. 住居の選択の保存中・エラー
  const [housingBusy, setHousingBusy] = useState(false);
  const [housingError, setHousingError] = useState<string | null>(null);
  // 別のタブで賃金（1-6号別紙）や所属機関の寮を直して戻ってきたときに読み直す
  const [focusKey, setFocusKey] = useState(0);
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") setFocusKey((k) => k + 1);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    const ids = workerKey ? workerKey.split(",") : [];
    void Promise.all([
      ids.length > 0
        ? supabase
            .from("workers")
            .select("id, name, birth, gender, nationality")
            .in("id", ids)
            .then(({ data: rows }) => (rows as PlanWorker[] | null) ?? [])
        : Promise.resolve([] as PlanWorker[]),
      listEmployees(supabase).catch(() => [] as Employee[]),
      listWorkersForSupport(supabase).catch(() => [] as SupportWorker[]),
      orgId
        ? supabase.from("organizations").select("*").eq("id", orgId).maybeSingle().then(({ data: o }) => (o as Organization | null) ?? null)
        : Promise.resolve(null),
      ids[0]
        ? listPlanDates(supabase, ids[0])
            .then((rows) => findPlanDatesForTodo(rows, todoNo)?.dates ?? {})
            .catch(() => ({}) as Record<string, string>)
        : Promise.resolve({} as Record<string, string>),
      ids[0] ? listWorkerWages(supabase, ids[0]).catch(() => [] as WorkerWage[]) : Promise.resolve([] as WorkerWage[]),
      // 6. 住居の選択（0209 が未適用の環境では列が無いので未選択として扱う）
      ids[0]
        ? supabase
            .from("workers")
            .select("housing_plan")
            .eq("id", ids[0])
            .maybeSingle()
            .then(({ data: row, error }) =>
              normalizeHousingPlan(error ? null : (row as { housing_plan?: unknown } | null)?.housing_plan),
            )
        : Promise.resolve(normalizeHousingPlan(null)),
      // 言語ごとの通訳者（登録支援機関の情報）
      getAppSetting<Record<string, unknown>>(supabase, CUSTODIAN_SETTING_KEY)
        .then((v) => mergeSupportOrgLists(v).interpreters)
        .catch(() => [] as SupportOrgInterpreter[]),
    ]).then(([workers, employees, supportWorkers, org, planDates, wages, housingPlan, interpreters]) => {
      if (cancelled) return;
      // 本人を先に、連名の方をあとに並べる
      const order = new Map(ids.map((id, i) => [id, i]));
      workers.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
      setData({
        key: `${orgId ?? ""}|${workerKey}|${todoNo}`,
        workers,
        employees,
        supportWorkers,
        org,
        planDates,
        wage: pickPrepWage(wages, orgId),
        housingPlan,
        interpreters,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [orgId, workerKey, todoNo, refreshKey, focusKey]);

  if (!data || data.key !== `${orgId ?? ""}|${workerKey}|${todoNo}`) return null;
  const { workers, employees, supportWorkers, org, planDates, wage, housingPlan, interpreters } = data;
  const employStart = planDates.es ?? "";
  const housing = housingPatternOf(wage?.detail ?? null, normalizeOrganizationIntake(org?.intake).lodgings);
  const mainWorkerId = workerIds[0] ?? "";
  // 6. 住居: 選んで保存した住居（無ければ 1-6号別紙の居住費からの候補）と、できなかったときの候補
  const housingMain = effectiveHousingMain(housingPlan, housing.key);
  const housingFallback = housingMain && housingPlan.fallback !== housingMain ? housingPlan.fallback : null;
  const saveHousingPlan = async (next: HousingPlan) => {
    if (!mainWorkerId) return;
    setHousingBusy(true);
    setHousingError(null);
    try {
      await updateWorker(createClient(), mainWorkerId, { housing_plan: housingPlanToJson(next) });
      setData((d) => (d ? { ...d, housingPlan: normalizeHousingPlan(housingPlanToJson(next)) } : d));
    } catch (err) {
      setHousingError(dbErrorMessage(err, "0209_worker_housing_plan.sql", "住居の選択を保存できませんでした"));
    } finally {
      setHousingBusy(false);
    }
  };
  // 1-6号別紙の居住費の説明文を、選んだ寮（所属機関の寮費の説明、無ければいまの居住費で作った文）で直して保存する
  const housingNoteFresh = housing.lodging ? lodgingHousingNote(housing.lodging, housing.amount) : "";
  const housingNoteMismatch = housing.key && housing.key !== "A" ? housingNoteChargeMismatch(housing.note, housing.amount) : null;
  const fixHousingNote = async () => {
    if (!wage || !housingNoteFresh) return;
    setHousingBusy(true);
    setHousingError(null);
    try {
      const detail = { ...(wage.detail ?? {}), housing_note: housingNoteFresh };
      await updateWorkerWage(createClient(), wage.id, { detail });
      setData((d) => (d && d.wage ? { ...d, wage: { ...d.wage, detail } } : d));
    } catch (err) {
      setHousingError(dbErrorMessage(err, "", "1-6号別紙の居住費の説明を保存できませんでした"));
    } finally {
      setHousingBusy(false);
    }
  };
  const housingSelectCls =
    "min-h-[36px] rounded-lg border border-border bg-background px-2 text-xs focus:border-brand focus:outline-none disabled:opacity-60";
  const today = todayStr();
  const intake = normalizeOrganizationIntake(org?.intake);

  // 3. 人数（全体と、この所属機関）
  const supported = supportWorkers.filter(isSupportedSsw1);
  const orgCount = orgId ? supported.filter((w) => w.current_organization_id === orgId).length : 0;
  const activeStaffCount = employees.filter((e) => isActiveEmployee(e, today) && e.is_support_staff).length;
  const requiredStaff = requiredSupportStaffCount(supported.length);

  // 4. 名簿（この所属機関に選任されている人。未選任なら在籍中の全員を出す）
  const orgManagers = org ? orgSupportManagers(org.intake) : [];
  const orgStaff = org ? orgSupportStaff(org.intake) : [];
  const managers = orgManagers.length > 0 ? orgManagers : employees.filter((e) => isActiveEmployee(e, today) && e.is_support_manager).map((e) => e.name);
  const staff = orgStaff.length > 0 ? orgStaff : employees.filter((e) => isActiveEmployee(e, today) && e.is_support_staff).map((e) => e.name);

  // 5. 協力確認書（事業所の所在地・住居地）
  const councils = [
    { label: "事業所の所在地", rows: filledCouncilSubmissions(intake.council_office_submissions) },
    { label: "住居地", rows: filledCouncilSubmissions(intake.council_residence_submissions) },
  ];

  const heading = (text: string, right?: React.ReactNode) => (
    <p className="mb-1.5 flex flex-wrap items-center gap-2 text-sm font-bold text-brand">
      <span className="flex-1">{text}</span>
      {right}
    </p>
  );

  return (
    <div className="flex flex-col gap-4">
      {/* 1. 外国人（連名の方を含む） */}
      <div>
        {heading("1. 外国人（連名の方を含む）")}
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full min-w-[34rem] text-xs">
            <thead className="bg-background text-[11px] text-muted">
              <tr>
                <th className="px-3 py-1.5 text-left font-bold">氏名</th>
                <th className="px-3 py-1.5 text-left font-bold">生年月日</th>
                <th className="px-3 py-1.5 text-left font-bold">性別</th>
                <th className="px-3 py-1.5 text-left font-bold">国籍</th>
              </tr>
            </thead>
            <tbody>
              {workers.map((w, i) => (
                <tr key={w.id} className="border-t border-border">
                  {[
                    w.name,
                    rosterJpDate(w.birth),
                    w.gender,
                    w.nationality,
                  ].map((v, j) => (
                    <td key={j} className="px-3 py-1.5">
                      <span className="flex items-center gap-1.5">
                        <span className={v ? (j === 0 ? "font-bold" : "") : "text-muted"}>{v || "未登録"}</span>
                        {j === 0 && i > 0 && (
                          <span className="rounded bg-brand/10 px-1.5 py-0.5 text-[10px] font-bold text-brand">連名</span>
                        )}
                        {v && <CopyButton value={v} label={`${w.name}の${["氏名", "生年月日", "性別", "国籍"][j]}をコピー`} size={12} className="ml-auto inline-flex shrink-0" />}
                      </span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 2. 所属機関 */}
      <div>
        {heading("2. 所属機関")}
        {!org ? (
          <p className="text-xs text-muted">所属機関が未設定です。</p>
        ) : (
          <div className="overflow-hidden rounded-xl border border-border">
            <CopyRow label="会社名" value={org.name} />
            <CopyRow label="住所" value={org.address ?? ""} />
            <CopyRow label="電話番号" value={org.contact ?? ""} />
          </div>
        )}
      </div>

      {/* 3. 支援している特定技能外国人の人数 */}
      <div>
        {heading("3. 支援している特定技能外国人の人数")}
        <dl className="grid grid-cols-1 gap-2 text-[11px] sm:grid-cols-3">
          <div className="rounded-lg bg-background p-2.5">
            <dt className="text-muted">当社全体（支援対象・在籍中の1号）</dt>
            <dd className="mt-0.5 flex items-center gap-1.5 text-lg font-bold">
              {supported.length}名
              <CopyButton value={String(supported.length)} label="当社全体の人数をコピー" size={13} className="inline-flex" />
            </dd>
          </div>
          <div className="rounded-lg bg-background p-2.5">
            <dt className="text-muted">この所属機関{org ? `（${org.name}）` : ""}</dt>
            <dd className="mt-0.5 flex items-center gap-1.5 text-lg font-bold">
              {orgId ? (
                <>
                  {orgCount}名
                  <CopyButton value={String(orgCount)} label="この所属機関の人数をコピー" size={13} className="inline-flex" />
                </>
              ) : (
                "所属機関が未設定"
              )}
            </dd>
          </div>
          <div className="rounded-lg bg-background p-2.5">
            <dt className="text-muted">必要な支援担当者（1人当たり{WORKERS_PER_SUPPORT_STAFF}人未満）</dt>
            <dd className="mt-0.5 text-lg font-bold">
              {requiredStaff}名 <span className="text-xs font-normal text-muted">／ 現在 {activeStaffCount}名</span>
            </dd>
          </div>
        </dl>
      </div>

      {/* 4. 支援責任者・支援担当者の名簿 */}
      <div>
        {heading(
          "4. 支援責任者・支援担当者の名簿",
          <span className="flex flex-wrap items-center gap-1.5">
            {rosterPrintedOn ? (
              <span className="rounded-full bg-status-approved-bg px-2 py-0.5 text-[10px] font-bold text-status-approved-fg">✓ 印刷済み（{rosterPrintedOn}）</span>
            ) : (
              <span className="rounded-full bg-seal px-2 py-0.5 text-[10px] font-bold text-seal-foreground">必ず印刷</span>
            )}
            <a
              href={supportPrintHref(orgId, currentPath ? `${currentPath}#prep-plan` : null)}
              target="_blank"
              rel="noopener"
              onClick={() => onRosterPrinted?.()}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold text-brand-foreground ${
                rosterPrintedOn ? "bg-brand" : "bg-seal ring-2 ring-seal/30 animate-pulse"
              }`}
            >
              <Printer size={11} />
              名簿をA4で印刷
            </a>
          </span>,
        )}
        {!rosterPrintedOn && (
          <p className="mb-1.5 rounded-lg border border-seal/40 bg-seal/5 px-2.5 py-1.5 text-xs font-bold text-seal">
            まだ名簿を印刷していません。申請書類と一緒に提出するので、必ず「名簿をA4で印刷」を押して印刷してください。
          </p>
        )}
        <div className="overflow-hidden rounded-xl border border-border">
          {managers.length === 0 && <CopyRow label="支援責任者" value="" />}
          {managers.map((n) => (
            <CopyRow key={`m-${n}`} label="支援責任者" value={n} />
          ))}
          {staff.length === 0 && <CopyRow label="支援担当者" value="" />}
          {staff.map((n) => (
            <CopyRow key={`s-${n}`} label="支援担当者" value={n} />
          ))}
        </div>
        {org && (orgManagers.length === 0 || orgStaff.length === 0) && (
          <p className="mt-1 text-[11px] text-muted">
            この所属機関に選任されていないため、在籍中の全員を出しています。選任は
            <Link href={`/organizations/${org.id}`} className="mx-1 font-bold text-brand hover:underline">
              所属機関の画面
            </Link>
            の「支援体制」で行います。
          </p>
        )}
      </div>

      {/* 4-2. 母国語の通訳者（登録支援機関の情報で言語ごとに登録した通訳者から、本人の国籍の言語の人を出す） */}
      <div>
        {heading("4-2. 母国語の通訳者")}
        <div className="overflow-hidden rounded-xl border border-border">
          {workers.map((w) => {
            const { language, interpreter } = interpreterForNationality(interpreters, w.nationality);
            return (
              <CopyRow
                key={`interp-${w.id}`}
                label={`${workers.length > 1 ? `${w.name} ` : ""}${language || "母国語（国籍が未登録）"}`}
                value={interpreter?.name ?? ""}
              />
            );
          })}
        </div>
        {workers.some((w) => !interpreterForNationality(interpreters, w.nationality).interpreter) && (
          <p className="mt-1 text-[11px] text-muted">
            通訳者が見つからない言語があります。
            <Link href="/support-org" className="mx-1 font-bold text-brand hover:underline">
              登録支援機関の画面
            </Link>
            の「編集」で、言語ごとに通訳者の氏名を登録してください。
          </p>
        )}
      </div>

      {/* 5. 事前ガイダンスの実施日 */}
      <div>
        {heading("5. 事前ガイダンスの実施日")}
        <div className="overflow-hidden rounded-xl border border-border">
          <CopyRow label="事前ガイダンス" value={planDates.guid ? rosterJpDate(planDates.guid) : ""} />
        </div>
      </div>

      {/* 6. 住居（A・B・C のどれにするかを選び、選んだ欄に雇用開始日、
          できなかったときに対応予定の候補の欄に「○の社宅入居に合意しなかった場合、実施予定」を出す） */}
      <div>
        {heading(
          "6. 住居（社宅か、自分で契約する住居か）",
          <Link
            href={`/workers/${mainWorkerId}#wages`}
            className="rounded-full border border-brand px-2.5 py-1 text-[10px] font-bold text-brand"
          >
            賃金（1-6号別紙）を開く
          </Link>,
        )}
        {/* どれか一つを選ぶ。選ぶとその場で保存する（1-6号別紙の居住費からの候補が初期値） */}
        {canEdit && (
          <div className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px]">
            <label className="flex items-center gap-1.5">
              <span className="text-muted">住居</span>
              <select
                value={housingPlan.main ?? ""}
                disabled={housingBusy}
                onChange={(e) => {
                  const main = (e.target.value || null) as HousingPatternKey | null;
                  void saveHousingPlan({
                    main,
                    fallback: housingPlan.fallback && housingPlan.fallback !== main ? housingPlan.fallback : null,
                  });
                }}
                className={housingSelectCls}
              >
                <option value="">
                  {housing.key ? `未選択（1-6号別紙の居住費から ${housing.key}）` : "未選択（1-6号別紙の居住費が未入力）"}
                </option>
                {HOUSING_PATTERNS.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.key}：{p.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1.5">
              <span className="text-muted">もし、できなかったら</span>
              <select
                value={housingFallback ?? ""}
                disabled={housingBusy || !housingMain}
                onChange={(e) => {
                  const fallback = (e.target.value || null) as HousingPatternKey | null;
                  // 1-6号別紙からの候補のまま「できなかったら」だけ選んだときは、その候補を住居として保存する
                  void saveHousingPlan({ main: housingMain, fallback });
                }}
                className={housingSelectCls}
                title={housingMain ? "" : "先に住居を選んでください"}
              >
                <option value="">{housingMain ? "対応予定の候補を選ぶ" : "先に住居を選ぶ"}</option>
                {HOUSING_PATTERNS.filter((p) => p.key !== housingMain).map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.key}：{p.label}
                  </option>
                ))}
              </select>
            </label>
            {housingBusy && <span className="text-muted">保存中…</span>}
            {!housingPlan.main && housing.key && (
              <span className="text-muted">1-6号別紙の居住費からの候補を出しています（選び直せます）</span>
            )}
          </div>
        )}
        {housingError && (
          <p role="alert" className="mb-1.5 rounded-lg bg-seal/10 px-3 py-1.5 text-[11px] text-seal">
            {housingError}
          </p>
        )}
        <div className="overflow-hidden rounded-xl border border-border">
          {HOUSING_PATTERNS.map((p) => {
            const hit = housingMain === p.key;
            const alt = housingFallback === p.key;
            const altText = alt && housingMain ? housingFallbackText(housingMain) : "";
            return (
              <div
                key={p.key}
                className={`flex min-h-[40px] items-center gap-2 border-t border-border px-3 py-1.5 text-xs first:border-t-0 ${hit ? "bg-brand/5" : alt ? "bg-status-notice-bg/40" : ""}`}
              >
                <span className={`w-6 shrink-0 text-center text-sm font-black ${hit || alt ? "text-brand" : "text-muted"}`}>{p.key}</span>
                <span className={`w-44 shrink-0 text-[11px] ${hit || alt ? "font-bold" : "text-muted"}`}>{p.label}</span>
                <span className={`min-w-0 flex-1 ${hit || alt ? "font-bold" : "text-muted"}`}>
                  {hit ? (employStart ? `雇用開始日 ${rosterJpDate(employStart)}` : "雇用開始日が未登録") : alt ? altText : "—"}
                </span>
                {hit && employStart && (
                  <CopyButton value={rosterJpDate(employStart)} label={`${p.key}の雇用開始日をコピー`} size={13} className="inline-flex shrink-0" />
                )}
                {alt && altText && (
                  <CopyButton value={altText} label={`${p.key}の文章をコピー`} size={13} className="inline-flex shrink-0" />
                )}
              </div>
            );
          })}
        </div>
        {/* 1-6号別紙の居住費の内容 */}
        <div className="mt-1.5 rounded-lg bg-background px-3 py-2 text-[11px] leading-relaxed">
          <p className="font-bold text-muted">1-6号別紙の居住費</p>
          {!wage ? (
            <p className="text-muted">賃金（1-6号別紙）の記録がまだありません。「賃金（1-6号別紙）を開く」から居住費を入れてください。</p>
          ) : housing.key === null ? (
            <p className="text-seal">居住費（社宅か、外国人本人が契約か）が未入力です。「賃金（1-6号別紙）を開く」から入れてください。</p>
          ) : (
            <>
              <p>
                {housing.key === "A"
                  ? "外国人本人が契約する住居"
                  : `社宅：${housing.lodging?.name || "名称未登録"}（${housing.lodging?.kind || "区分未設定"}）`}
                {housing.lodging?.address && <span className="text-muted">　{housing.lodging.address}</span>}
              </p>
              {housing.key !== "A" && <p>居住費 月額 {formatYen(housing.amount)}円</p>}
              {/* 賃貸物件は、所属機関に保存している賃貸契約書を印刷できる */}
              {housing.key === "B" && housing.lodging && orgId && (
                <a
                  href={orgFilesPrintHref(orgId, [lodgingContractKind(housing.lodging)])}
                  target="_blank"
                  rel="noopener"
                  className="mt-1 inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-brand px-3 text-[11px] font-bold text-brand-foreground"
                >
                  <Printer size={13} />
                  賃貸契約書を印刷（A4縦）
                </a>
              )}
              {housing.note && <p className="whitespace-pre-wrap text-muted">{housing.note}</p>}
              {/* 説明文の徴収額が居住費と違う（寮を選んだときに家賃が未登録だった など）／所属機関の寮費の説明と違うとき */}
              {housing.lodging && housingNoteFresh && housingNoteFresh !== housing.note && (
                <div className="mt-1 space-y-1 rounded-lg border border-seal/30 bg-seal/5 px-2 py-1.5">
                  <p className="font-bold text-seal">
                    {housingNoteMismatch != null
                      ? `説明文の徴収額（${formatYen(housingNoteMismatch)}円）が、居住費（${formatYen(housing.amount)}円）と違います。`
                      : (housing.lodging.calc_note ?? "").trim()
                        ? "所属機関に入れた寮費の説明と違います。"
                        : "いまの寮の登録内容で作った説明文と違います。"}
                  </p>
                  <p className="whitespace-pre-wrap">{housingNoteFresh}</p>
                  {canEdit && (
                    <button
                      type="button"
                      disabled={housingBusy}
                      onClick={() => void fixHousingNote()}
                      className="inline-flex min-h-[32px] items-center rounded-lg bg-brand px-2.5 text-[11px] font-bold text-brand-foreground disabled:opacity-50"
                    >
                      {housingBusy ? "保存中…" : "この説明文で1-6号別紙を直す"}
                    </button>
                  )}
                </div>
              )}
            </>
          )}
          {!employStart && (
            <p className="mt-0.5 text-muted">雇用開始日は「支援計画書の日付」を保存すると入ります。</p>
          )}
        </div>
      </div>

      {/* 7. 生活オリエンテーションの実施日 */}
      <div>
        {heading("7. 生活オリエンテーションの実施日")}
        <div className="overflow-hidden rounded-xl border border-border">
          <CopyRow label="生活オリエンテーション" value={planDates.orient ? rosterJpDate(planDates.orient) : ""} />
        </div>
        {(!planDates.guid || !planDates.orient) && (
          <p className="mt-1 text-[11px] text-muted">未登録の日付は、上の「支援計画書の日付」を保存すると入ります。</p>
        )}
      </div>

      {/* 8. 所属機関の協力確認書 */}
      <div>
        {heading("8. 所属機関の協力確認書")}
        <div className="overflow-hidden rounded-xl border border-border">
          {councils.map((c) =>
            c.rows.length === 0 ? (
              <CopyRow key={c.label} label={`${c.label} 提出先`} value="" />
            ) : (
              c.rows.map((r, i) => (
                <div key={`${c.label}-${i}`}>
                  <CopyRow label={`${c.label} 提出先`} value={r.to} />
                  <CopyRow label={`${c.label} 提出日`} value={r.on ? rosterJpDate(r.on) : ""} />
                </div>
              ))
            ),
          )}
        </div>
        <p className="mt-1 text-[11px] text-muted">未登録の提出日は「基本情報・所属機関」の所属機関の欄で入れられます。</p>
      </div>
    </div>
  );
}

// 所属機関の農業特定技能加入通知書（添付データ）。未登録ならこの場で添付でき、所属機関にも保存される
export function PrepAgriNoticeSection(props: { orgId: string; canEdit: boolean; onChanged?: () => void }) {
  return <PrepOrgFileSection {...props} kind={ORG_FILE_KIND_AGRI_NOTICE} linkLabel="所属機関の画面で加入通知書を見る・添付する →" newLabel="新しい通知書を添付" />;
}

// 所属機関に登録する添付ファイル（種類ごと・最新版）を申請準備で見せ、その場で添付もできる欄
export function PrepOrgFileSection({
  orgId,
  canEdit,
  onChanged,
  kind,
  linkLabel,
  newLabel,
}: {
  orgId: string;
  canEdit: boolean;
  onChanged?: () => void;
  kind: string;
  linkLabel: string;
  newLabel: string;
}) {
  const [files, setFiles] = useState<OrganizationFileRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    listOrganizationFiles(createClient(), orgId)
      .then((rows) => {
        if (!cancelled) setFiles(rows);
      })
      .catch(() => {
        if (!cancelled) setFiles([]);
      });
    return () => {
      cancelled = true;
    };
  }, [orgId, reloadKey]);

  const preview = async (id: string) => {
    const res = await getOrgFilePreviewUrl(id);
    if (res.ok) window.open(res.url, "_blank", "noopener");
    else setError(res.message);
  };

  const upload = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      await uploadOrgFiles(orgId, kind, list);
      setReloadKey((k) => k + 1);
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "アップロードに失敗しました");
    } finally {
      setBusy(false);
    }
  };

  if (!files) return null;
  const latest = latestOrgFiles(files, kind);
  return (
    // 画像・PDF をこの枠にドラッグ＆ドロップしても添付できる
    <FileDropArea
      disabled={!canEdit || busy}
      onFiles={(list) => void upload(list)}
      title={`${kind}の画像・PDFをここにドロップしても添付できます`}
      className="flex flex-col gap-2 rounded-lg text-[11px] leading-relaxed"
    >
      {error && <p className="rounded-lg bg-seal/10 px-2.5 py-1.5 text-xs text-seal">{error}</p>}
      {latest ? (
        <OrgAttachmentPreview
          label={kind}
          latest={latest}
          onPreview={preview}
          printHref={orgFilesPrintHref(orgId, [kind])}
          printLabel="印刷（A4縦）"
        />
      ) : (
        <p className="text-sm font-bold text-seal">所属機関にまだ登録されていません。ここで添付すると、所属機関にも保存されます。</p>
      )}
      <Link
        href={`/organizations/${orgId}`}
        target="_blank"
        className="self-start text-xs font-bold text-brand underline"
      >
        {linkLabel}
      </Link>
      {canEdit && (
        <>
          <button
            type="button"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
            className="flex min-h-[44px] items-center gap-1.5 self-start rounded-lg bg-brand px-4 text-sm font-bold text-brand-foreground disabled:opacity-50"
          >
            <Upload size={15} />
            {busy ? "アップロード中…" : latest ? newLabel : "ファイルを選んで添付"}
          </button>
          <input
            ref={inputRef}
            type="file"
            accept="image/*,application/pdf"
            multiple
            className="hidden"
            onChange={(e) => {
              void upload(e.target.files);
              e.target.value = "";
            }}
          />
        </>
      )}
      {canEdit && <p className="text-[10px] text-muted">画像・PDFをこの枠にドラッグ＆ドロップしても添付できます</p>}
    </FileDropArea>
  );
}

// 人材サービス総合サイトの掲載画面（最新版 = いちばん新しいアップロード日の分）を表示する。
// 画像はその場に、PDF は「添付済み」ボタンで別タブに開く
function ListingImages() {
  const [files, setFiles] = useState<SupportOrgFileView[] | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listSupportOrgFiles(SUPPORT_ORG_LISTING_FILE_KIND)
      .then((rows) => {
        if (cancelled) return;
        const newestDay = rows[0]?.created_at.slice(0, 10) ?? "";
        const latest = rows.filter((f) => f.created_at.slice(0, 10) === newestDay).reverse();
        setFiles(latest);
        return Promise.all(
          latest
            .filter((f) => f.mime_type.startsWith("image/"))
            .map(async (f) => {
              const res = await getSupportOrgFilePreviewUrl(f.id);
              return [f.id, res.ok ? res.url : ""] as const;
            }),
        ).then((pairs) => {
          if (!cancelled) setUrls(Object.fromEntries(pairs));
        });
      })
      // 0153 未適用などで読めないときは、この枠だけ出さない
      .catch(() => {
        if (!cancelled) setFiles([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const open = async (id: string) => {
    const res = await getSupportOrgFilePreviewUrl(id);
    if (res.ok) window.open(res.url, "_blank", "noopener");
    else setError(res.message);
  };

  if (!files) return null;
  return (
    <div className="mt-2 border-t border-border pt-2 text-[11px]">
      <p className="mb-1 font-bold">
        {SUPPORT_ORG_LISTING_FILE_KIND}の掲載画面（最新版）
        {files[0] && <span className="font-normal text-muted">（{files[0].created_at.slice(0, 10)} にアップロード）</span>}
      </p>
      {error && <p className="mb-1 rounded-lg bg-seal/10 px-2 py-1 text-seal">{error}</p>}
      {files.length === 0 ? (
        <p className="text-muted">
          未登録（
          <Link href="/support-org" className="font-bold text-brand hover:underline">
            登録支援機関の画面
          </Link>
          の職業紹介事業者の欄からアップロードできます）
        </p>
      ) : (
        <div className="flex flex-col gap-1.5">
          {files.map((f) => (
            <div key={f.id} className="flex flex-col gap-1">
              <AttachedFileButton fileName={f.file_name} onOpen={() => void open(f.id)} className="self-start" />
              {f.mime_type.startsWith("image/") && urls[f.id] && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={urls[f.id]}
                  alt={`${SUPPORT_ORG_LISTING_FILE_KIND} ${f.file_name}`}
                  className="max-h-80 w-auto max-w-full self-start rounded-lg border border-border bg-white object-contain"
                />
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
