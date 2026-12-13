import { normalizeStampFeeCollection } from "@/lib/stamp-fee-collection";
import type { SupabaseClient } from "@supabase/supabase-js";
import { monthEnd } from "@/lib/sales";
import { UNDER_REVIEW_STATUSES } from "@/lib/renewal-filter";
import { dropHiddenPermits } from "@/lib/visa-history";
import type {
  Application,
  ApplicationContent,
  ApplicationMethod,
  ApplicationStatus,
  OrgHonorific,
} from "@/types/application";
import type { ImmigrationApplicationRow } from "@/types/db";

// workers / organizations を JOIN したときの行型
type RowWithRefs = ImmigrationApplicationRow & {
  workers: { id: string; name: string; residence_renewal_status: string | null } | null;
  organizations: { id: string; name: string } | null;
};

const SELECT =
  "*, workers(id, name, residence_renewal_status), organizations(id, name)";

function toApplication(row: RowWithRefs): Application {
  return {
    id: row.id,
    workerId: row.worker_id,
    workerName: row.workers?.name ?? null,
    workerRenewalStatus: row.workers?.residence_renewal_status ?? null,
    organizationId: row.organization_id ?? null,
    organizationName: row.organizations?.name ?? null,
    name: row.name,
    applicationDate: row.application_date,
    applicationNumber: row.application_no,
    applicationContent: row.content as ApplicationContent | "",
    method: (row.method as ApplicationMethod) ?? "窓口",
    emailLink: row.email_link ?? "",
    onlineAppType: row.online_app_type ?? undefined,
    onlineRefNo: row.online_ref_no ?? undefined,
    onlineReceivedOn: row.online_received_on ?? undefined,
    onlineTempNo: row.online_temp_no ?? undefined,
    onlineCardNo: row.online_card_no ?? undefined,
    onlineMail2Link: row.online_mail2_link ?? undefined,
    onlineMail3Link: row.online_mail3_link ?? undefined,
    residenceExpiryAtApply: row.residence_expiry_at_apply ?? undefined,
    isSelfApply: row.is_self_apply ?? false,
    receiptImageUrl: row.receipt_image_url ?? undefined,
    noticeImageUrl: row.notice_image_url ?? undefined,
    residenceCardImageUrl: row.residence_card_image_url ?? undefined,
    approvalDate: row.approval_date ?? undefined,
    stampFeeAmount: row.stamp_fee_amount ?? null,
    stampFeeCollection: normalizeStampFeeCollection(row.stamp_fee_collection),
    receiptScheduledOn: row.receipt_scheduled_on ?? undefined,
    receiptReason: row.receipt_reason ?? undefined,
    grantedCardNo: row.granted_card_no ?? undefined,
    grantedPermitDate: row.granted_permit_date ?? undefined,
    grantedExpiryDate: row.granted_expiry_date ?? undefined,
    grantedPeriodNote: row.granted_period_note ?? undefined,
    employmentStartOn: row.employment_start_on ?? undefined,
    visaAtGrant: row.visa_at_grant ?? undefined,
    reportOrgHonorific: (row.report_org_honorific as OrgHonorific) ?? "御中",
    cardReceivedOn: row.card_received_on ?? undefined,
    cardReceiptChangedOn: row.card_receipt_changed_on ?? undefined,
    withdrawnOn: row.withdrawn_on ?? undefined,
    approvalReported: row.approval_reported ?? false,
    lineReported: row.line_reported,
    notionSynced: row.notion_synced,
    approved: row.approved,
    status: row.status as ApplicationStatus,
    assignee: row.assignee,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// アプリ側の Partial<Application> を DB 列名へ変換（updated_at はトリガー任せ）
function toRowPatch(patch: Partial<Application>): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  if (patch.workerId !== undefined) row.worker_id = patch.workerId;
  if ("organizationId" in patch) row.organization_id = patch.organizationId ?? null;
  if (patch.name !== undefined) row.name = patch.name;
  if (patch.applicationDate !== undefined) row.application_date = patch.applicationDate;
  if (patch.applicationNumber !== undefined) row.application_no = patch.applicationNumber;
  if (patch.applicationContent !== undefined) row.content = patch.applicationContent;
  if (patch.status !== undefined) row.status = patch.status;
  if (patch.assignee !== undefined) row.assignee = patch.assignee;
  if (patch.lineReported !== undefined) row.line_reported = patch.lineReported;
  if (patch.notionSynced !== undefined) row.notion_synced = patch.notionSynced;
  if (patch.approved !== undefined) row.approved = patch.approved;
  if (patch.approvalDate !== undefined) row.approval_date = patch.approvalDate ?? null;
  if ("stampFeeAmount" in patch) row.stamp_fee_amount = patch.stampFeeAmount ?? null;
  // 本人負担の収入印紙代の受け取り（0247）。直したときだけ送る
  if (patch.stampFeeCollection !== undefined) row.stamp_fee_collection = patch.stampFeeCollection;
  if (patch.method !== undefined) row.method = patch.method;
  if (patch.emailLink !== undefined) row.email_link = patch.emailLink;
  // オンライン申請の受付メールの内容（0205）。値を入れたときだけ送る
  if (patch.onlineAppType !== undefined) row.online_app_type = patch.onlineAppType;
  if (patch.onlineRefNo !== undefined) row.online_ref_no = patch.onlineRefNo;
  if ("onlineReceivedOn" in patch) row.online_received_on = patch.onlineReceivedOn ?? null;
  if (patch.onlineTempNo !== undefined) row.online_temp_no = patch.onlineTempNo;
  if (patch.onlineCardNo !== undefined) row.online_card_no = patch.onlineCardNo;
  if (patch.onlineMail2Link !== undefined) row.online_mail2_link = patch.onlineMail2Link;
  if (patch.onlineMail3Link !== undefined) row.online_mail3_link = patch.onlineMail3Link;
  if ("residenceExpiryAtApply" in patch)
    row.residence_expiry_at_apply = patch.residenceExpiryAtApply ?? null;
  if (patch.isSelfApply !== undefined) row.is_self_apply = patch.isSelfApply;
  if ("receiptScheduledOn" in patch) row.receipt_scheduled_on = patch.receiptScheduledOn ?? null;
  if (patch.receiptReason !== undefined) row.receipt_reason = patch.receiptReason;
  if (patch.grantedCardNo !== undefined) row.granted_card_no = patch.grantedCardNo;
  if ("grantedPermitDate" in patch) row.granted_permit_date = patch.grantedPermitDate ?? null;
  if ("grantedExpiryDate" in patch) row.granted_expiry_date = patch.grantedExpiryDate ?? null;
  if (patch.grantedPeriodNote !== undefined) row.granted_period_note = patch.grantedPeriodNote;
  if ("employmentStartOn" in patch) row.employment_start_on = patch.employmentStartOn ?? null;
  if (patch.visaAtGrant !== undefined) row.visa_at_grant = patch.visaAtGrant;
  if (patch.reportOrgHonorific !== undefined) row.report_org_honorific = patch.reportOrgHonorific;
  // 在留カード受領の取り消しで null に戻せるよう、キーの存在で判定する
  if ("cardReceivedOn" in patch) row.card_received_on = patch.cardReceivedOn ?? null;
  if ("cardReceiptChangedOn" in patch) row.card_receipt_changed_on = patch.cardReceiptChangedOn ?? null;
  // 取下げの取り消しで null に戻せるよう、キーの存在で判定する
  if ("withdrawnOn" in patch) row.withdrawn_on = patch.withdrawnOn ?? null;
  if (patch.approvalReported !== undefined) row.approval_reported = patch.approvalReported;
  return row;
}

export async function listApplications(supabase: SupabaseClient): Promise<Application[]> {
  const { data, error } = await supabase
    .from("immigration_applications")
    .select(SELECT)
    .order("application_date", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) throw error;
  return ((data as RowWithRefs[]) ?? []).map(toApplication);
}

// 外国人詳細ページ用: 紐づく申請のみ（受付日の新しい順）
export async function listApplicationsByWorker(
  supabase: SupabaseClient,
  workerId: string,
): Promise<Application[]> {
  const { data, error } = await supabase
    .from("immigration_applications")
    .select(SELECT)
    .eq("worker_id", workerId)
    .order("application_date", { ascending: false });
  if (error) throw error;
  return ((data as RowWithRefs[]) ?? []).map(toApplication);
}

export type NewApplication = Omit<
  Application,
  "id" | "createdAt" | "updatedAt" | "workerName"
>;

export async function insertApplication(
  supabase: SupabaseClient,
  input: NewApplication,
): Promise<Application> {
  const { data, error } = await supabase
    .from("immigration_applications")
    .insert(toRowPatch(input))
    .select(SELECT)
    .single();
  if (error) throw error;
  return toApplication(data as RowWithRefs);
}

export async function updateApplicationRow(
  supabase: SupabaseClient,
  id: string,
  patch: Partial<Application>,
): Promise<Application> {
  const { data, error } = await supabase
    .from("immigration_applications")
    .update(toRowPatch(patch))
    .eq("id", id)
    .select(SELECT)
    .single();
  if (error) throw error;
  return toApplication(data as RowWithRefs);
}

// 対象月に許可が下りた申請の「申請内容」を外国人ごとに返す（worker_id → 申請内容）。
// 請求書の備考で新規（在留資格の変更）と更新（在留期間の更新）を区別するために使う。
// 同じ月に複数あれば許可日の新しいものを採る
export async function listPermitContentsByMonth(
  supabase: SupabaseClient,
  month: string,
): Promise<Record<string, string>> {
  const { data, error } = await supabase
    .from("immigration_applications")
    // 申請内容の列は content（画面では applicationContent）
    .select("worker_id, content, granted_permit_date")
    .gte("granted_permit_date", `${month}-01`)
    .lte("granted_permit_date", monthEnd(`${month}-01`))
    .order("granted_permit_date", { ascending: false });
  if (error) throw error;

  const rows =
    (data as | { worker_id: string | null; content: string | null }[] | null) ?? [];
  const out: Record<string, string> = {};
  for (const r of rows) {
    if (!r.worker_id || out[r.worker_id]) continue;
    out[r.worker_id] = r.content ?? "";
  }
  return out;
}

// 対象月に許可が下りた申請の、許可のときに入れた収入印紙代（worker_id → 円。未入力は null）。
// 請求書作成の当月許可者リストの「許可の明細」に使う。0213 未適用なら null を返す（列が無い）
export async function listPermitStampFeesByMonth(
  supabase: SupabaseClient,
  month: string,
): Promise<Record<string, number | null> | null> {
  const { data, error } = await supabase
    .from("immigration_applications")
    .select("worker_id, stamp_fee_amount, granted_permit_date")
    .gte("granted_permit_date", `${month}-01`)
    .lte("granted_permit_date", monthEnd(`${month}-01`))
    .order("granted_permit_date", { ascending: false });
  if (error) return null;
  const out: Record<string, number | null> = {};
  for (const r of ((data as { worker_id: string | null; stamp_fee_amount: number | null }[] | null) ?? [])) {
    if (!r.worker_id || r.worker_id in out) continue;
    out[r.worker_id] = r.stamp_fee_amount ?? null;
  }
  return out;
}

// 対象月に許可が下りた申請（worker_id → 申請ID・申請内容・印紙代）。
// 請求書作成の当月許可者リストで印紙代をその場で入れて保存するのに使う。0213 未適用なら null
export interface PermitStampApp {
  appId: string;
  content: string;
  amount: number | null;
}
export async function listPermitStampAppsByMonth(
  supabase: SupabaseClient,
  month: string,
): Promise<Record<string, PermitStampApp> | null> {
  const { data, error } = await supabase
    .from("immigration_applications")
    .select("id, worker_id, content, stamp_fee_amount, granted_permit_date")
    .gte("granted_permit_date", `${month}-01`)
    .lte("granted_permit_date", monthEnd(`${month}-01`))
    .order("granted_permit_date", { ascending: false });
  if (error) return null;
  const out: Record<string, PermitStampApp> = {};
  for (const r of ((data as { id: string; worker_id: string | null; content: string | null; stamp_fee_amount: number | null }[] | null) ?? [])) {
    if (!r.worker_id || r.worker_id in out) continue;
    out[r.worker_id] = { appId: r.id, content: r.content ?? "", amount: r.stamp_fee_amount ?? null };
  }
  return out;
}

// 審査中（申請済みでまだ許可も取下げもされていない）の申請がある外国人のID一覧。
// 外国人詳細の「在留更新の対応状況」が審査中になっていなくても、
// 入管申請の記録から審査中と分かるようにする（請求書作成の期限切れ表示で使う）
export async function listInReviewWorkerIds(
  supabase: SupabaseClient,
): Promise<Set<string>> {
  const { data, error } = await supabase
    .from("immigration_applications")
    .select("worker_id")
    .in("status", ["申請済", "LINE報告済", "通知書到着"])
    .is("granted_permit_date", null)
    .is("withdrawn_on", null);
  if (error) throw error;
  const out = new Set<string>();
  for (const r of ((data as { worker_id: string | null }[] | null) ?? [])) {
    if (r.worker_id) out.add(r.worker_id);
  }
  return out;
}

// 指定した外国人のうち、申請の途中（申請済〜許可済＝審査中・在留カード受け取り待ち）の申請がある人のID。
// 取下げた申請は数えない。最低賃金の案内の名簿で、まだ在籍中になっていない審査中の人を拾うのに使う
export async function listUnderReviewWorkerIdSet(
  supabase: SupabaseClient,
  workerIds: string[],
): Promise<Set<string>> {
  if (workerIds.length === 0) return new Set();
  const { data, error } = await supabase
    .from("immigration_applications")
    .select("worker_id")
    .in("worker_id", workerIds)
    .in("status", UNDER_REVIEW_STATUSES)
    .is("withdrawn_on", null);
  if (error) throw error;
  const out = new Set<string>();
  for (const r of ((data as { worker_id: string | null }[] | null) ?? [])) {
    if (r.worker_id) out.add(r.worker_id);
  }
  return out;
}

// 許可が下りた申請の記録（外国人ごとの在留許可の履歴）。
//
// workers.residence_permit_date は「現在の在留資格の許可日」なので、更新許可が
// 下りると日付が上書きされ、その人が過去の月の名簿から消えてしまう。
// 過去の月を作り直しても同じ結果になるよう、申請に残っている許可の履歴を使う
export interface GrantedPermit {
  workerId: string;
  permitDate: string; // 在留許可日 YYYY-MM-DD
  visa: string; // 許可時の在留資格（未登録なら空）
  content: string; // 申請内容（在留期間の更新許可 など）
}

// 申請一覧の許可欄のほかに、外国人詳細の「在留資格の履歴」で手で入れた分（worker_visa_history・0138）と
// 在留カードを書き換える前の記録（worker_card_history・0137）も、対象月の時点の在留資格を割り出すのに使う。
// どちらかのテーブルが無い環境でも落とさない（読めなかった分は無しとして扱う）。
// 在留資格の履歴で「削除」した印（hidden・0153）の行は許可として返さず、hidden に分けて返す
async function readPermitHistoryExtras(
  supabase: SupabaseClient,
): Promise<{ permits: GrantedPermit[]; hidden: GrantedPermit[] }> {
  const [manual, cards] = await Promise.all([
    // hidden（0153）が未適用でも読めるよう select("*")
    supabase
      .from("worker_visa_history")
      .select("*")
      .then(
        (r) =>
          r.error
            ? []
            : ((r.data as { worker_id: string; permit_date: string; status: string | null; kind: string | null; hidden?: boolean | null }[] | null) ?? []),
        () => [],
      ),
    supabase
      .from("worker_card_history")
      .select("worker_id, residence_permit_date, residence_status")
      .not("residence_permit_date", "is", null)
      .then(
        (r) =>
          r.error
            ? []
            : ((r.data as { worker_id: string; residence_permit_date: string; residence_status: string | null }[] | null) ?? []),
        () => [],
      ),
  ]);
  const toPermit = (r: (typeof manual)[number]): GrantedPermit => ({
    workerId: r.worker_id,
    permitDate: r.permit_date,
    visa: r.status ?? "",
    content: r.kind ?? "",
  });
  const valid = manual.filter((r) => r.worker_id && r.permit_date);
  return {
    permits: [
      ...valid.filter((r) => r.hidden !== true).map(toPermit),
      ...cards
        .filter((r) => r.worker_id && r.residence_permit_date)
        .map((r) => ({ workerId: r.worker_id, permitDate: r.residence_permit_date, visa: r.residence_status ?? "", content: "" })),
    ],
    hidden: valid.filter((r) => r.hidden === true).map(toPermit),
  };
}

// 在留許可の履歴（申請一覧の許可欄＋手で入れた履歴＋在留カードの記録）から、
// 在留資格の履歴で「削除」した許可を外したもの。対象月の時点の在留資格を割り出すのに使う
export async function listPermitHistory(supabase: SupabaseClient): Promise<GrantedPermit[]> {
  const [granted, extras] = await Promise.all([listGrantedPermits(supabase), readPermitHistoryExtras(supabase)]);
  return dropHiddenPermits([...granted, ...extras.permits], extras.hidden);
}

export async function listGrantedPermits(
  supabase: SupabaseClient,
): Promise<GrantedPermit[]> {
  const { data, error } = await supabase
    .from("immigration_applications")
    // 申請内容の列は content（画面では applicationContent）
    .select("worker_id, granted_permit_date, visa_at_grant, content")
    .not("granted_permit_date", "is", null)
    .order("granted_permit_date", { ascending: false });
  if (error) throw error;

  return (
    (data as
      | {
          worker_id: string | null;
          granted_permit_date: string;
          visa_at_grant: string | null;
          content: string | null;
        }[]
      | null) ?? []
  )
    .filter((r) => r.worker_id)
    .map((r) => ({
      workerId: r.worker_id as string,
      permitDate: r.granted_permit_date,
      visa: r.visa_at_grant ?? "",
      content: r.content ?? "",
    }));
}
