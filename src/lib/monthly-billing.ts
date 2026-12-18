// 月末の請求書作成のための集計。
// 対象の年月（YYYY-MM）を決めると、その月に1日でも在籍していた支援対象の外国人を
// 所属機関ごとに並べ、1人ずつの支援費請求額（月額・日割り）を出す。
//
// 請求額の区分は3つ:
//   満額           … その月まるまる在籍 → 支援代（月額）そのまま
//   許可日から日割  … その月に支援が始まった → 1日あたり × 許可日から月末までの日数
//   退職日まで日割  … その月に退職した   → 1日あたり × 月初から退職日までの日数
// 1日あたり = 月額 ÷ その月の日数（小数点以下切り捨て）を先に出してから日数を掛ける
// （弊社の運用。例: 10,000円÷31日=322円 → 322円×15日=4,830円）。
//
// 「その月に支援が始まった」は、在留許可日がその月内で、かつ雇用開始日がその月より前でない
// （＝更新ではなく新しく支援を始めた）場合とする。更新で許可日がその月内でも、
// すでに支援している人は日割りせず満額にする。

import { dailyFee, daysInMonth, monthEnd, monthStart, nextMonthStart } from "@/lib/sales";
import { parseAmount } from "@/lib/organization-intake";
import { isSsw1Residence } from "@/lib/support-system";
import { normalizeOrgEmploymentStarts } from "@/lib/org-employment";
import { normalizePastRecurringSales } from "@/lib/recurring-sales";
import type { Organization, Worker } from "@/types/db";

// 請求額の区分
export type BillingKind =
  | "満額"
  | "満額（更新月）"
  | "許可日から日割"
  | "退職日まで日割"
  | "2号移行前日まで日割" // 特定技能2号の許可月（許可日の前日で支援終了）
  | "支援委託終了日まで日割" // 随時報告書の「支援委託終了の記録」の終了年月日がその月（月初〜終了年月日）
  | "請求しない"; // 病欠・帰国などでその月の支援代をあえて請求しない（金額0円）

// 集計に必要な外国人の項目だけ（一覧の取得を軽くするため）
export type BillingWorker = Pick<
  Worker,
  | "id"
  | "name"
  | "kana"
  | "nationality"
  | "gender"
  | "birth"
  | "residence_status"
  | "residence_card_no"
  | "residence_permit_date"
  | "residence_expiry_date"
  | "employment_start_on"
  | "assigned_office"
  | "residence_note"
  | "recurring_sales_no"
  | "current_organization_id"
  | "support"
  | "status"
  | "residence_renewal_status"
  | "leaving_on"
  | "org_employment_starts"
  | "leaving_org_name"
  | "past_recurring_sales"
> & {
  // 所属機関の社員コード（0240。在籍名簿に出す。未適用のDBでは undefined）
  employee_code?: string;
  // 特定技能総合保険の解約金（返戻金）と解約売上No.（0147。名簿の「保険解約No.」に出す）
  ssw_insurance_refund_amount?: number | null;
  ssw_insurance_refund_sales_no?: string;
  // 在留許可日が対象月より後でも、その月にはすでに同じ在留資格で在籍していたと
  // 分かっている場合に立てる印（あとから下りた更新許可から割り出す）。
  // 在留許可日は実際の値のまま表示し、請求の判定だけこの印で行う
  resident_before_month?: boolean;
  // 特定技能2号（移行準備の特定活動を含む）の許可日が対象月より後で、
  // その月はまだ1号として支援していた人に立てる印（名簿・備考欄で分かるようにする）
  before_ssw2?: boolean;
  // 2号の許可日より前の月だが、その月の時点の在留資格が履歴に無く（2号のまま）、名簿に載せなかった印
  before_ssw2_unknown?: boolean;
  // 特定技能総合保険の有効期限（保険No.の下に出し、期限切れはアラート）。古い読み込みでは undefined
  ssw_insurance_expiry_date?: string | null;
  // 特定技能総合保険の振込日・保険始期希望日と在留期間（0171・0092。保険No.の下に保険料を出すのに使う。古い読み込みでは undefined）
  ssw_insurance_paid_on?: string | null;
  ssw_insurance_start_on?: string | null;
  ssw_insurance_months?: number | null; // 手で直した保険期間（0249）
  ssw_insurance_months_start?: string | null;
  residence_period?: string;
  residence_period_manual?: boolean;
  // 随時報告書の「支援委託終了の記録」の終了年月日（いちばん新しい記録）。
  // この日までは支援していたので、支援区分が「支援対象外」に変わっていてもこの日までの支援代を請求する
  support_ended_on?: string | null;
};

export type BillingOrg = Pick<Organization, "id" | "name" | "intake">;

export interface MonthlyBillingRow {
  worker: BillingWorker;
  monthlyFee: number; // 支援代（月額）
  periodFrom: string; // 支援費算定期間の開始 YYYY-MM-DD
  periodTo: string; // 支援費算定期間の終了 YYYY-MM-DD
  days: number; // 対象日数
  monthDays: number; // その月の日数
  kind: BillingKind;
  amount: number; // 支援費請求額
  leftThisMonth: boolean; // その月に退職した
  // 当月中に転職した人の「前の所属機関」側の退職精算の行（許可・定期売上のリストには出さない）
  transferredOut?: boolean;
}

export interface MonthlyBillingOrg {
  organizationId: string;
  organizationName: string;
  rows: MonthlyBillingRow[];
  total: number; // 支援費請求額合計
  leftCount: number; // うち当月退職
}

export interface MonthlyBilling {
  month: string; // YYYY-MM
  monthEndOn: string; // 基準日（その月の末日）
  orgs: MonthlyBillingOrg[];
  totalPeople: number;
  totalLeft: number;
  totalAmount: number;
  unpriced: MonthlyBillingRow[]; // 所属機関に支援代（月額）が未登録の人
}

// YYYY-MM が正しい形か
export function isMonthStr(month: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
}

// その年月の初日・末日
export function monthRange(month: string): { from: string; to: string } {
  const from = `${month}-01`;
  return { from: monthStart(from), to: monthEnd(from) };
}

// 「2026-07」→「2026年7月」
export function monthLabel(month: string): string {
  if (!isMonthStr(month)) return month;
  const [y, m] = month.split("-");
  return `${y}年${Number(m)}月`;
}

// 今月の YYYY-MM
export function currentMonth(today: string): string {
  return today.slice(0, 7);
}

// 請求日は対象月の翌月1日（その月の支援が終わってから請求するため）。
// 例: 対象月 2026-06 → 請求日 2026-07-01
export function invoiceBilledOn(month: string): string {
  return isMonthStr(month) ? nextMonthStart(`${month}-01`) : "";
}

// 紹介手数料台帳の請求年月日を自動で入れる値。
// 名簿（請求書作成）で紹介手数料No.を入れた＝freee販売に登録したので、その対象月の請求日（翌月1日）を
// 請求年月日にする。入金を記録したとき（paidOn あり）に請求年月日が空なら入金日を入れる。
// すでに入っている請求年月日はそのまま（null = 入れる値が無い）
export function referralBilledOnPatch(
  existing: string | null | undefined,
  month: string,
  paidOn?: string | null,
): string | null {
  if (existing) return existing;
  if (paidOn) return paidOn;
  return invoiceBilledOn(month) || null;
}

// 紹介手数料の入金日を、所属機関の請求・入金の記録（org_invoices）から自動で引く（2026-12-06）。
// 紹介手数料は所属機関への月々の請求書にまとめて請求しているため、
// 紹介手数料の請求年月日と同じ請求日の、その機関の請求が全額入金済みなら、その入金日を入金年月日にする。
// fees は「外国人|所属機関」の鍵（referralWorkerOrgKey）→ 紹介手数料。
// 返すのは 鍵 → 入金日（入金済み・請求年月日が空・機関が分からない手数料は対象外）
export interface PaidInvoiceLike {
  organization_id: string;
  month: string;
  billed_on: string | null;
  amount: number;
  paid: number;
  paid_on: string | null;
}
export function referralPaidOnFromInvoices(
  fees: Record<string, { billedOn: string | null; paidOn: string | null }>,
  invoices: PaidInvoiceLike[],
): Record<string, string> {
  const paidByOrgBilled = new Map<string, string>();
  for (const inv of invoices) {
    if (!inv.paid_on || !(inv.amount > 0) || inv.paid < inv.amount) continue;
    const billed = inv.billed_on || invoiceBilledOn(inv.month);
    if (!billed) continue;
    paidByOrgBilled.set(`${inv.organization_id}|${billed}`, inv.paid_on);
  }
  const out: Record<string, string> = {};
  for (const [key, fee] of Object.entries(fees)) {
    if (fee.paidOn || !fee.billedOn) continue;
    const orgId = key.slice(key.indexOf("|") + 1);
    if (!orgId) continue;
    const paidOn = paidByOrgBilled.get(`${orgId}|${fee.billedOn}`);
    if (paidOn) out[key] = paidOn;
  }
  return out;
}

// 支払期限は請求日と同じ月の末日。例: 対象月 2026-06 → 支払期限 2026-07-31
export function invoiceDueOn(month: string): string {
  const billed = invoiceBilledOn(month);
  return billed ? monthEnd(billed) : "";
}

// 支援費の請求対象になる在留資格か。
// 特定技能1号のほか、特定活動（特定技能1号移行準備）も支援を行うため対象にする
export function isBillableResidence(residenceStatus: string | null | undefined): boolean {
  // 「特定技能１号」のように全角の数字で登録されていても同じ在留資格として扱う
  const s = (residenceStatus ?? "").normalize("NFKC").trim();
  if (!s) return false;
  if (isSsw1Residence(s)) return true;
  return s.includes("特定活動") && s.includes("特定技能1号");
}

// 日付として妥当か（YYYY-MM-DD で、年が 1900〜2100）。
// 「0206-09-04」のような年の打ち間違いは文字の比較では「対象月より前」になってしまい、
// 新規の人を「更新（満額）」と誤って判定するので、判定では未登録あつかいにする
export const PLAUSIBLE_YEAR_MIN = 1900;
export const PLAUSIBLE_YEAR_MAX = 2100;
export function isPlausibleYmd(ymd: string | null | undefined): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((ymd ?? "").trim());
  if (!m) return false;
  const y = Number(m[1]);
  return y >= PLAUSIBLE_YEAR_MIN && y <= PLAUSIBLE_YEAR_MAX;
}

// 日付が不正なときの注意文（妥当なら null）。名簿の雇用開始日の横などに出す
export function implausibleDateNote(ymd: string | null | undefined): string | null {
  const v = (ymd ?? "").trim();
  if (!v || isPlausibleYmd(v)) return null;
  return `日付が不正です（${v}）。${PLAUSIBLE_YEAR_MIN}〜${PLAUSIBLE_YEAR_MAX}年の日付に直してください`;
}

// 判定に使う雇用開始年月日（不正な日付は未登録あつかい）
function plausibleEmploymentStart(worker: Pick<BillingWorker, "employment_start_on">): string {
  const v = worker.employment_start_on ?? "";
  return isPlausibleYmd(v) ? v : "";
}

// 今の所属機関での退職日。
// workers.leaving_on は「その人の最新の1件」なので、転職すると前の機関の退職日が残ったままになる
// （例: 8/9 に前の会社を退職 → 8/10 から今の会社で在籍中でも、退職日 8/9 が残る）。
// 今の所属機関での雇用開始日（所属機関別の記録 → 雇用開始年月日）が退職日より後なら、
// その退職日は前の機関のもの（転職済み）なので、今の機関では退職していないとみなして null を返す。
// 当月中の転職の前の機関側の行（退職日までの日割り）は、生の退職日を使う（transferResignationRowFor）
export function currentOrgLeavingOn(
  worker: Pick<BillingWorker, "leaving_on" | "employment_start_on" | "org_employment_starts" | "current_organization_id">,
): string | null {
  const left = worker.leaving_on ?? "";
  if (!left) return null;
  const start = worker.current_organization_id
    ? employmentStartForOrg(worker, worker.current_organization_id)
    : (worker.employment_start_on ?? "");
  if (start && start > left) return null;
  return left;
}

// その月に1日でも在籍していた支援対象者か（＝在籍名簿に載り、支援費を請求する人）。
// 在留許可日がその月の末日までに来ていて、退職日がその月の初日以降（未退職を含む）。
// 支援対象外の人は請求も掲載もしない
export function isBilledInMonth(worker: BillingWorker, month: string): boolean {
  if (worker.support !== "支援対象" && !supportEndCoversMonth(worker, month)) return false;
  // 2号の許可日より前の月（before_ssw2）は、在留資格がすでに2号になっていても1号として支援していた月
  if (
    !worker.before_ssw2 &&
    !isBillableResidence(worker.residence_status) &&
    !ssw2CoveredBySupportEnd(worker, month)
  ) {
    return false;
  }
  const { from, to } = monthRange(month);
  if (!residedInMonth(worker, to)) return false;
  const left = currentOrgLeavingOn(worker);
  if (left && left < from) return false;
  return true;
}

// 支援委託終了の記録があり、その終了年月日が対象月の初日以降か（＝その月はまだ支援していた日がある）。
// 支援区分を「支援対象外」に変えたあとでも、終了年月日までの支援代を請求するために使う
export function supportEndCoversMonth(worker: Pick<BillingWorker, "support_ended_on">, month: string): boolean {
  const ended = worker.support_ended_on ?? "";
  if (!isPlausibleYmd(ended)) return false;
  return ended >= monthRange(month).from;
}

// 特定技能2号に変わった人（2号の更新は除く）で、支援委託終了の記録がその月をカバーしているか。
// 在留資格はもう2号でも、終了年月日（2号の許可日の前日）までは1号として支援していたので請求する
function ssw2CoveredBySupportEnd(worker: BillingWorker, month: string): boolean {
  const s = (worker.residence_status ?? "").normalize("NFKC").trim();
  return isSsw2Residence(s) && !/更新$/.test(s) && supportEndCoversMonth(worker, month);
}

// 支援委託終了の終了年月日が対象月の中（末日より前）なら、支援費算定期間を終了年月日までにして日割りする。
// 末日に終わる・その月より後に終わるときはそのまま。退職日などで先に終わっている行もそのまま
export function capAtSupportEnd(row: MonthlyBillingRow, month: string): MonthlyBillingRow {
  const ended = row.worker.support_ended_on ?? "";
  const { from, to } = monthRange(month);
  if (!isPlausibleYmd(ended) || ended < from || ended >= to) return row;
  if (row.periodTo <= ended) return row;
  // 許可日（2号の許可日など）が終了年月日より後なら、支援はそれより前から続いていたので月初から数える
  const periodFrom = row.periodFrom > ended ? from : row.periodFrom;
  const days = Math.max(0, dayNumber(ended) - dayNumber(periodFrom) + 1);
  const amount = row.monthlyFee <= 0 ? 0 : dailyFee(row.monthlyFee, row.monthDays) * days;
  return { ...row, periodFrom, periodTo: ended, days, amount, kind: "支援委託終了日まで日割" };
}

// その月に在留していたか。在留許可日がその月の末日までに来ているか、
// あとから下りた更新許可からその月の在籍が分かっているか
function residedInMonth(worker: BillingWorker, to: string): boolean {
  if (worker.resident_before_month) return true;
  const permit = worker.residence_permit_date;
  return Boolean(permit && permit <= to);
}

// 名簿に載らない理由（載る場合は null）。
// 「なぜ表示されないのか」を請求書作成の画面でそのまま見せるために使う。
//
// 支援区分が「支援対象」でない人は、ほかの条件（在留資格・許可日・退職日）を
// 満たしているときだけ理由を出す。特定技能2号のように在留資格から対象外の人まで
// 挙げると一覧がうるさくなるが、支援区分の変え忘れは拾いたいため
export function billingExclusionReason(worker: BillingWorker, month: string): string | null {
  if (isBilledInMonth(worker, month)) return null;
  // 2号の許可日より前の月だが、その月の在留資格が履歴に無い人（載せていない理由を出して、登録を促す）
  if (worker.before_ssw2_unknown) {
    return "特定技能2号の許可日より前の月ですが、その月の在留資格が履歴に無いため載せていません（申請一覧の許可欄か外国人詳細の在留資格の履歴に、そのときの許可（特定活動・1号）を登録すると載ります）";
  }
  // 2号への移行月は「許可日の前日まで日割り」で名簿に載るので、除外理由には出さない
  if (isSsw2TransitionMonth(worker, month)) return null;
  const { from, to } = monthRange(month);

  if (worker.support !== "支援対象") {
    if (!billableExceptSupport(worker, month)) return null;
    return worker.status === "申請準備中"
      ? `状態が「申請準備中」・支援区分が「${worker.support}」のまま（働き始めているなら「在籍中」・「支援対象」に変えてください）`
      : `支援区分が「${worker.support}」のまま（請求するなら「支援対象」に変えてください）`;
  }

  if (!isBillableResidence(worker.residence_status)) {
    const s = (worker.residence_status ?? "").trim();
    return s ? `在留資格が対象外（${s}）` : "在留資格が未設定";
  }
  const permit = worker.residence_permit_date;
  if (!permit) return "在留許可日が未登録";
  if (!residedInMonth(worker, to)) return `在留許可日が対象月より後（${permit}）`;
  const left = currentOrgLeavingOn(worker);
  if (left && left < from) return `対象月より前に退職済み（退職日 ${left}）`;
  return "掲載条件を満たしていません"; // 想定外（条件を増やしたときの取りこぼし防止）
}

// 支援区分のほかは名簿に載る条件（在留資格・許可日・退職日）を満たしているか
function billableExceptSupport(worker: BillingWorker, month: string): boolean {
  const { from, to } = monthRange(month);
  const leftCurrent = currentOrgLeavingOn(worker);
  return isBillableResidence(worker.residence_status) && residedInMonth(worker, to) && !(leftCurrent && leftCurrent < from);
}

// 支援区分（と申請準備中の状態）の変え忘れで名簿に載っていない人か。
// 在留資格・許可日・退職日は名簿に載る条件を満たしているのに、支援区分が「支援対象」でない人。
// 請求漏れになりやすいので、請求書作成の画面で目立たせて、その場で直せるようにする
// 所属機関が未設定の人・雇用開始日が対象月より後の人は、まだ雇用開始前（申請準備中・審査中）なので挙げない
// （「名簿に載っていない人」の理由の一覧には出る）
export function isSupportScopeMissing(worker: BillingWorker, month: string): boolean {
  if (isBilledInMonth(worker, month) || worker.before_ssw2_unknown) return false;
  if (isSsw2TransitionMonth(worker, month)) return false;
  if (!worker.current_organization_id) return false;
  const start = employmentStartForOrg(worker, worker.current_organization_id);
  if (isPlausibleYmd(start) && start > monthRange(month).to) return false;
  return worker.support !== "支援対象" && billableExceptSupport(worker, month);
}

// 支援区分の変え忘れを直すときの更新内容（申請準備中なら在籍中にもする）
export function supportScopeFixPatch(worker: Pick<BillingWorker, "status">): { status?: "在籍中"; support: "支援対象" } {
  return worker.status === "申請準備中" ? { status: "在籍中", support: "支援対象" } : { support: "支援対象" };
}

// 当月中の転職（前の所属機関を退職 → 現在の所属機関で開始）か。
// 退職日がその月内で、そのあとに現在の機関の雇用開始日または在留許可日が来ている場合。
// この場合、退職日は前の機関のものなので、現在の機関の行では退職あつかいにしない
export function isMidMonthTransfer(worker: BillingWorker, month: string): boolean {
  const { from, to } = monthRange(month);
  const left = worker.leaving_on ?? "";
  if (!left || left < from || left > to) return false;
  const permit = worker.residence_permit_date ?? "";
  const newStart = worker.employment_start_on ?? "";
  return Boolean(
    (newStart && newStart > left) ||
      (permit && permit >= from && permit <= to && permit > left),
  );
}

// 当月中に転職した人の「前の所属機関」のID。
// その機関での雇用開始日。所属機関別の記録（org_employment_starts）を優先し、
// 無ければ外国人情報の雇用開始年月日を使う。未登録は空文字。
// 在籍名簿（画面・エクセル）で「雇用開始日」の列と並び順に使う
export function employmentStartForOrg(
  worker: Pick<BillingWorker, "employment_start_on" | "org_employment_starts">,
  organizationId: string,
): string {
  const e = normalizeOrgEmploymentStarts(worker.org_employment_starts).find(
    (x) => x.organization_id === organizationId && x.start_on,
  );
  return e?.start_on || worker.employment_start_on || "";
}

// 在籍名簿の既定の並び順: 雇用開始日の古い順。
// 未登録の人は最後にまとめ、同じ日は氏名順にする
export function sortRowsByEmploymentStart(
  rows: MonthlyBillingRow[],
  organizationId: string,
  dir: "asc" | "desc" = "asc",
): MonthlyBillingRow[] {
  return [...rows].sort((a, b) => {
    const av = employmentStartForOrg(a.worker, organizationId);
    const bv = employmentStartForOrg(b.worker, organizationId);
    const byName = a.worker.name.localeCompare(b.worker.name, "ja");
    if (!av && !bv) return byName;
    if (!av) return 1;
    if (!bv) return -1;
    if (av === bv) return byName;
    return dir === "asc" ? av.localeCompare(bv) : bv.localeCompare(av);
  });
}

// 在籍名簿のNo.を振る並び（エクセルの在籍名簿と、請求書と照合のPDFで必ず同じにする）。
// 画面の並び替え（氏名順・売上No.順など）とは切り離し、いつでも雇用開始日の古い順にする
export function rosterOrderRows(org: {
  organizationId: string;
  rows: MonthlyBillingRow[];
}): MonthlyBillingRow[] {
  return sortRowsByEmploymentStart(org.rows, org.organizationId);
}

// 所属機関別の雇用開始日（org_employment_starts）から、現在の機関以外で
// 開始日が退職日以前のいちばん新しいものを採る。見つからなければ null
export function transferredFromOrgId(worker: BillingWorker, month: string): string | null {
  if (!isMidMonthTransfer(worker, month)) return null;
  const left = worker.leaving_on ?? "";
  const candidates = normalizeOrgEmploymentStarts(worker.org_employment_starts)
    .filter(
      (e) =>
        e.organization_id &&
        e.organization_id !== worker.current_organization_id &&
        (!e.start_on || e.start_on <= left),
    )
    .sort((a, b) => (a.start_on ?? "").localeCompare(b.start_on ?? ""));
  return candidates.length > 0 ? candidates[candidates.length - 1].organization_id : null;
}

// 当月中に転職した人の、前の所属機関側の退職精算の行（月初〜退職日の日割り）
export function transferResignationRowFor(
  worker: BillingWorker,
  month: string,
  monthlyFee: number,
): MonthlyBillingRow {
  const { from } = monthRange(month);
  const monthDays = daysInMonth(from);
  const left = worker.leaving_on ?? "";
  const days = dayNumber(left);
  const full = days === monthDays;
  const amount = monthlyFee <= 0 ? 0 : full ? monthlyFee : dailyFee(monthlyFee, monthDays) * days;
  return {
    worker,
    monthlyFee,
    periodFrom: from,
    periodTo: left,
    days,
    monthDays,
    kind: "退職日まで日割",
    amount,
    leftThisMonth: true,
    transferredOut: true,
  };
}

// その機関の行に出す定期売上No.。
// 転職した人の前の機関の行では、当時の番号（過去の定期売上No.）を出す
export function recurringSalesNoForRow(row: MonthlyBillingRow, organizationId: string): string {
  if (!row.transferredOut) return row.worker.recurring_sales_no;
  const past = normalizePastRecurringSales(row.worker.past_recurring_sales);
  return past.find((e) => e.organization_id === organizationId)?.sales_no ?? "";
}

// 特定技能2号か（支援の対象外になる在留資格）
function isSsw2Residence(status: string | null | undefined): boolean {
  return (status ?? "").normalize("NFKC").includes("特定技能2号");
}

// 前日（YYYY-MM-DD）
export function prevDay(dateStr: string): string {
  const t = Date.parse(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(t)) return dateStr;
  return new Date(t - 86400000).toISOString().slice(0, 10);
}

// 特定技能2号への移行月か。
// 2号の許可日がその月内で、月初より前から在籍している（それまで1号として支援していた）人。
// この月は許可日の前日まで支援代を日割りで請求し、以後は支援対象外として請求しない。
// 2号の更新許可（すでに支援は終わっている）は対象にしない。
// 許可日が1日のときは前日が前月になるため、その月の請求は無し
export function isSsw2TransitionMonth(worker: BillingWorker, month: string): boolean {
  const s = (worker.residence_status ?? "").normalize("NFKC").trim();
  if (!isSsw2Residence(s) || /更新$/.test(s)) return false;
  const { from, to } = monthRange(month);
  const permit = worker.residence_permit_date ?? "";
  if (!permit || permit < from || permit > to) return false;
  if (dayNumber(permit) <= 1) return false;
  return Boolean(worker.employment_start_on && worker.employment_start_on < from);
}

// 特定技能2号（移行準備の特定活動を含む）になった人で、2号の許可日が対象月の末日より後の人。
// その月はまだ特定技能1号（特定活動を含む）として支援していたので、支援区分が「支援対象外」に
// 変わっていても、その月の名簿には支援対象として載せる（支援委託の終了は2号の許可日の前日）。
// 対象月の末日までに雇用が始まっていて、その月より前に退職していない人だけ
export function supportedBeforeSsw2(worker: BillingWorker, month: string): boolean {
  const s = (worker.residence_status ?? "").normalize("NFKC").trim();
  if (!isSsw2Residence(s)) return false;
  const { from, to } = monthRange(month);
  const permit = worker.residence_permit_date ?? "";
  if (!permit || permit <= to) return false;
  const start = plausibleEmploymentStart(worker);
  if (!start || start > to) return false;
  const left = currentOrgLeavingOn(worker);
  if (left && left < from) return false;
  return true;
}

// 2号の許可日より前の月の行にする（支援対象として載せる）。
// その月の時点の在留資格が履歴から分かっている（特定活動・1号など、2号以外）ときだけ載せ、
// 在留資格がまだ2号のまま（その月の在留資格が分からない）なら null（名簿には載せない。
// 請求書に「特定技能2号」の人が出ないようにするため）
export function markBeforeSsw2(worker: BillingWorker): BillingWorker | null {
  const status = (worker.residence_status ?? "").normalize("NFKC").trim();
  if (isSsw2Residence(status)) return null;
  return { ...worker, support: "支援対象", resident_before_month: true, before_ssw2: true };
}

// 2号の許可日が対象月の1日の人（支援委託は前月末で終わり、その月の請求は無い）。
// 名簿の行は無いが、備考欄に「特定技能２号へ資格変更のため支援委託終了」と書くために拾う。
// 2号の更新許可（すでに支援は終わっている）は対象にしない
export function ssw2SupportEndOnFirstDay(worker: BillingWorker, month: string): boolean {
  const s = (worker.residence_status ?? "").normalize("NFKC").trim();
  if (!isSsw2Residence(s) || /更新$/.test(s)) return false;
  const { from, to } = monthRange(month);
  const permit = worker.residence_permit_date ?? "";
  if (!permit || permit < from || permit > to) return false;
  if (dayNumber(permit) !== 1) return false;
  return Boolean(worker.employment_start_on && worker.employment_start_on < from);
}

// 特定技能2号への移行月の行（月初〜許可日の前日の日割り。支援終了の精算）
export function ssw2TransitionRowFor(
  worker: BillingWorker,
  month: string,
  monthlyFee: number,
): MonthlyBillingRow {
  const { from } = monthRange(month);
  const monthDays = daysInMonth(from);
  const periodTo = prevDay(worker.residence_permit_date ?? "");
  const days = dayNumber(periodTo);
  const amount = monthlyFee <= 0 ? 0 : dailyFee(monthlyFee, monthDays) * days;
  return {
    worker,
    monthlyFee,
    periodFrom: from,
    periodTo,
    days,
    monthDays,
    kind: "2号移行前日まで日割",
    amount,
    leftThisMonth: false,
  };
}

// 1人分の請求額を出す。支援代（月額）が0以下なら金額0で区分は満額として返す
export function billingRowFor(
  worker: BillingWorker,
  month: string,
  monthlyFee: number,
): MonthlyBillingRow {
  const { from, to } = monthRange(month);
  const monthDays = daysInMonth(from);
  const permit = worker.residence_permit_date ?? "";
  // 今の所属機関での退職日（前の機関の退職日が残っているだけなら空）
  const left = currentOrgLeavingOn(worker) ?? "";
  // 当月中の転職は、退職日を前の機関の行（transferResignationRowFor）で使い、
  // 現在の機関のこの行では退職あつかいにしない
  const leftThisMonth =
    Boolean(left && left >= from && left <= to) && !isMidMonthTransfer(worker, month);

  // その月に支援が始まったか（更新で許可が下りただけの人は日割りしない）
  const permitThisMonth = Boolean(permit && permit >= from && permit <= to);
  // 雇用開始日が不正（年の打ち間違いなど）なら未登録あつかいにして、新規として日割りする
  const employmentStart = plausibleEmploymentStart(worker);
  const startedBefore = Boolean(employmentStart && employmentStart < from);
  const newlyStarted = permitThisMonth && !startedBefore;

  const periodFrom = newlyStarted ? permit : from;
  const periodTo = leftThisMonth ? left : to;

  let kind: BillingKind = "満額";
  if (newlyStarted) kind = "許可日から日割";
  else if (leftThisMonth) kind = "退職日まで日割";
  else if (permitThisMonth) kind = "満額（更新月）";

  const days = dayNumber(periodTo) - dayNumber(periodFrom) + 1;
  // 日割りでも月まるごと（月初許可〜未退職など）は満額にする
  const full = kind === "満額" || kind === "満額（更新月）" || days === monthDays;
  const amount = monthlyFee <= 0 ? 0 : full ? monthlyFee : dailyFee(monthlyFee, monthDays) * days;

  return {
    worker,
    monthlyFee,
    periodFrom,
    periodTo,
    days: full ? monthDays : days,
    monthDays,
    kind,
    amount,
    leftThisMonth,
  };
}

// YYYY-MM-DD の日にち部分
function dayNumber(dateStr: string): number {
  return Number(dateStr.slice(8, 10)) || 0;
}

// 所属機関に登録されている支援代（月額）。未登録・数値にならない場合は0
export function orgMonthlyFee(org: BillingOrg | undefined): number {
  if (!org) return 0;
  return parseAmount(org.intake?.support_fee ?? "") ?? 0;
}

// その月の請求書作成用の集計を組み立てる。
// noCharge は「この月の支援代を請求しない」と記録した外国人のID。
// 名簿には載せたまま、支援費請求額を0円・区分「請求しない」にして合計から外す
export function summarizeMonthlyBilling(
  workers: BillingWorker[],
  organizations: BillingOrg[],
  month: string,
  noCharge: Set<string> = new Set(),
): MonthlyBilling {
  const { to } = monthRange(month);
  const orgById = new Map(organizations.map((o) => [o.id, o]));
  const byOrg = new Map<string, MonthlyBillingOrg>();
  const unpriced: MonthlyBillingRow[] = [];

  const pushRow = (orgId: string, row: MonthlyBillingRow) => {
    const org = orgById.get(orgId);
    if (!byOrg.has(orgId)) {
      byOrg.set(orgId, {
        organizationId: orgId,
        organizationName: org?.name ?? "所属機関未設定",
        rows: [],
        total: 0,
        leftCount: 0,
      });
    }
    const bucket = byOrg.get(orgId)!;
    bucket.rows.push(row);
    bucket.total += row.amount;
    if (row.leftThisMonth) bucket.leftCount += 1;
  };

  for (const worker of workers) {
    if (!isBilledInMonth(worker, month)) {
      // 特定技能2号への移行月は、許可日の前日まで支援代を日割りで請求する（支援終了の精算）
      if (isSsw2TransitionMonth(worker, month)) {
        const orgId = worker.current_organization_id ?? "";
        let row = ssw2TransitionRowFor(worker, month, orgMonthlyFee(orgById.get(orgId)));
        if (noCharge.has(worker.id)) row = { ...row, amount: 0, kind: "請求しない" };
        if (row.monthlyFee <= 0) unpriced.push(row);
        pushRow(orgId, row);
      }
      continue;
    }
    const orgId = worker.current_organization_id ?? "";
    const org = orgById.get(orgId);
    // 支援委託終了の記録の終了年月日がその月なら、終了年月日までの日割りにする
    let row = capAtSupportEnd(billingRowFor(worker, month, orgMonthlyFee(org)), month);
    if (noCharge.has(worker.id)) row = { ...row, amount: 0, kind: "請求しない" };
    if (row.monthlyFee <= 0) unpriced.push(row);
    pushRow(orgId, row);

    // 当月中に転職した人は、前の所属機関にも退職精算（月初〜退職日の日割り）の行を出す
    const oldOrgId = transferredFromOrgId(worker, month);
    if (oldOrgId && oldOrgId !== orgId) {
      let oldRow = transferResignationRowFor(worker, month, orgMonthlyFee(orgById.get(oldOrgId)));
      if (noCharge.has(worker.id)) oldRow = { ...oldRow, amount: 0, kind: "請求しない" };
      if (oldRow.monthlyFee <= 0) unpriced.push(oldRow);
      pushRow(oldOrgId, oldRow);
    }
  }

  const orgs = [...byOrg.values()].sort((a, b) =>
    a.organizationName.localeCompare(b.organizationName, "ja"),
  );
  // 機関の中は氏名順（名簿のNo.は rosterOrderRows で雇用開始日順に振る）
  for (const o of orgs) o.rows.sort((a, b) => a.worker.name.localeCompare(b.worker.name, "ja"));

  return {
    month,
    monthEndOn: to,
    orgs,
    totalPeople: orgs.reduce((sum, o) => sum + o.rows.length, 0),
    totalLeft: orgs.reduce((sum, o) => sum + o.leftCount, 0),
    totalAmount: orgs.reduce((sum, o) => sum + o.total, 0),
    unpriced,
  };
}

// 「2026-07-01〜2026-07-31」（エクセルの支援費算定期間の表記）
export function periodText(row: MonthlyBillingRow): string {
  return `${row.periodFrom}〜${row.periodTo}`;
}

// 「24/31」（エクセルの日数の表記）
export function daysText(row: MonthlyBillingRow): string {
  return `${row.days}/${row.monthDays}`;
}

// 所属機関をまたいだ1行（当月許可者・当月退職者のリスト用）
export interface CrossOrgBillingRow {
  org: MonthlyBillingOrg;
  row: MonthlyBillingRow;
}

function crossOrgRows(billing: MonthlyBilling): CrossOrgBillingRow[] {
  return billing.orgs.flatMap((org) => org.rows.map((row) => ({ org, row })));
}

// 当月に在留許可が下りた人（新規・更新の両方。見分けは区分 row.kind）。許可日の古い順。
// 転職した人の前の機関側の行（退職精算）は、許可は新しい機関のことなので出さない
export function permittedThisMonthRows(billing: MonthlyBilling): CrossOrgBillingRow[] {
  return crossOrgRows(billing)
    .filter(
      ({ row }) =>
        !row.transferredOut &&
        (row.worker.residence_permit_date ?? "").startsWith(billing.month),
    )
    .sort((a, b) => {
      const d = (a.row.worker.residence_permit_date ?? "").localeCompare(
        b.row.worker.residence_permit_date ?? "",
      );
      return d !== 0 ? d : a.row.worker.name.localeCompare(b.row.worker.name, "ja");
    });
}

// 当月に退職した人（退職日まで日割りで請求している人）。退職日の古い順
export function leftThisMonthRows(billing: MonthlyBilling): CrossOrgBillingRow[] {
  return crossOrgRows(billing)
    .filter(({ row }) => row.leftThisMonth)
    .sort((a, b) => {
      const d = (a.row.worker.leaving_on ?? "").localeCompare(b.row.worker.leaving_on ?? "");
      return d !== 0 ? d : a.row.worker.name.localeCompare(b.row.worker.name, "ja");
    });
}
