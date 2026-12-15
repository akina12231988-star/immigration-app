// 登録支援機関への申込書（organizations.intake jsonb）の初期値と正規化。
// DBの既定値は '{}' のため、欠けているキーを補完して画面で安全に扱えるようにする。

import type {
  OrgCouncilSubmission,
  OrgFinancialYear,
  OrgJapaneseStaff,
  OrgLodging,
  OrgNewHireWage,
  OrgOfficer,
  OrgShift,
  OrgWorkplace,
  OrgSalesItem,
  OrgSalesItems,
  OrganizationIntake,
} from "@/types/db";
import { orgSupportManagers, orgSupportStaff } from "@/lib/support-system";

// 決算情報の初期行数（年月の経過に合わせて行は追加できる）
export const FINANCIAL_DEFAULT_ROWS = 3;

// 決算情報の期の並べ替え用の値（大きいほど新しい）。
// 法人は「◯期分」の数字（無ければ期間の終了「8年3月」）、個人事業主は「令和◯年分」の数字。読めなければ null
export function financialOrderKey(row: OrgFinancialYear, fiscalKind: string): number | null {
  const num = (s: string) => {
    const m = /\d+/.exec((s ?? "").normalize("NFKC"));
    return m ? Number(m[0]) : null;
  };
  if (fiscalKind === "個人事業主") return num(row.year);
  const term = num(row.term);
  if (term !== null) return term;
  const m = /(\d+)\s*年\s*(\d+)?/.exec((row.period_to ?? "").normalize("NFKC"));
  return m ? Number(m[1]) * 12 + Number(m[2] ?? 0) : null;
}

// 画面に出す期の順番（元の並びの番号の配列）。desc=新しい期が上・asc=古い期が上。
// 期が読めない行（まだ空の行など）は、入れた順のまま最後に出す
export function sortedFinancialIndices(
  rows: OrgFinancialYear[],
  fiscalKind: string,
  dir: "asc" | "desc",
): number[] {
  const keyed = rows.map((r, i) => ({ i, k: financialOrderKey(r, fiscalKind) }));
  const known = keyed.filter((x): x is { i: number; k: number } => x.k !== null);
  known.sort((a, b) => (dir === "desc" ? b.k - a.k : a.k - b.k) || a.i - b.i);
  return [...known.map((x) => x.i), ...keyed.filter((x) => x.k === null).map((x) => x.i)];
}

// 売上高が入っている決算情報を、新しい期から順に（申請書の「年間売上金額（直近年度）」などに使う）。
// 入れた順ではなく期で並べるので、新しい年の行をあとから足しても最新が先頭になる
export function financialsWithSalesNewestFirst(
  rows: OrgFinancialYear[] | null | undefined,
  fiscalKind: string | null | undefined,
): OrgFinancialYear[] {
  const list = rows ?? [];
  return sortedFinancialIndices(list, fiscalKind ?? "", "desc")
    .map((i) => list[i])
    .filter((f) => !!f && String(f.sales ?? "").trim() !== "");
}

export function emptyFinancialYear(): OrgFinancialYear {
  return {
    year: "",
    term: "",
    period_from: "",
    period_to: "",
    sales: "",
    ordinary: "",
    net: "",
    assets: "",
  };
}

export function emptyJapaneseStaff(): OrgJapaneseStaff {
  return { name: "", role: "", profile: "", pay: "" };
}

export function emptyOfficer(): OrgOfficer {
  return { kana: "", name: "", title: "", not_involved: false };
}

// 協力確認書の提出1件分（提出先・提出日）
export function emptyCouncilSubmission(): OrgCouncilSubmission {
  return { to: "", on: "", method: "", method_note: "" };
}

// 協力確認書の確認方法（トグルで選ぶ。「その他」は内容を文字で入れる）
export const COUNCIL_METHOD_OPTIONS = ["メール", "提出した書面の控え", "その他"] as const;

// 確認方法の表示（「その他」は入れた内容。内容が無ければ「その他」）
export function councilMethodText(r: Pick<OrgCouncilSubmission, "method" | "method_note">): string {
  const m = (r.method ?? "").trim();
  if (m === "その他") return (r.method_note ?? "").trim() || "その他";
  return m;
}

// 協力確認書の提出先がこの数以上あると、A4印刷では文章の代わりにか所数だけを書く（A4 1枚に収めるため）
export const COUNCIL_COUNT_MIN_ROWS = 3;

// 入力のある提出の行
export function filledCouncilSubmissions(rows: OrgCouncilSubmission[]): OrgCouncilSubmission[] {
  return rows.filter((r) => r.to || r.on || councilMethodText(r));
}

// 協力確認書の提出を1行にする（例: 長崎県雲仙市（2025-04-22・郵送））。画面・印刷で共用
export function councilSubmissionsLine(rows: OrgCouncilSubmission[]): string {
  const filled = filledCouncilSubmissions(rows);
  if (filled.length === 0) return "";
  return filled
    .map((r) => {
      const detail = [r.on || "提出日未記入", councilMethodText(r)].filter(Boolean).join("・");
      return `${r.to || "提出先未記入"}（${detail}）`;
    })
    .join("、");
}

export function emptyWorkplace(): OrgWorkplace {
  return { name: "", address: "", contact: "" };
}

export function emptyShift(): OrgShift {
  return { start: "", end: "", break_minutes: "" };
}

// 就業の場所の正規化（withRow なら空でも1行は出す）
function normalizeWorkplaces(raw: unknown, withRow: boolean): OrgWorkplace[] {
  const rows = (Array.isArray(raw) ? raw : []).map((r) => {
    const o = (r && typeof r === "object" ? r : {}) as Partial<OrgWorkplace>;
    return {
      name: typeof o.name === "string" ? o.name : "",
      address: typeof o.address === "string" ? o.address : "",
      contact: typeof o.contact === "string" ? o.contact : "",
    };
  });
  return rows.length > 0 || !withRow ? rows : [emptyWorkplace()];
}

// 就業の場所が未入力なら、作業する住所・TEL/FAX（既存の欄）を1行目に入れて始める
function workplacesWithWorkSite(rows: OrgWorkplace[], src: Partial<OrganizationIntake>): OrgWorkplace[] {
  const blank = rows.every((r) => !r.name.trim() && !r.address.trim() && !r.contact.trim());
  const address = typeof src.work_address === "string" ? src.work_address : "";
  const contact = typeof src.work_contact === "string" ? src.work_contact : "";
  if (!blank || (!address.trim() && !contact.trim())) return rows;
  return [{ name: "", address, contact }, ...rows.slice(1)];
}

function resignNoticeText(raw: unknown): string {
  const v = typeof raw === "string" ? raw.trim() : "";
  return /^[0-9０-９]+$/.test(v) ? `${v}日` : v;
}

function normalizeShifts(raw: unknown): OrgShift[] {
  return (Array.isArray(raw) ? raw : []).map((r) => {
    const o = (r && typeof r === "object" ? r : {}) as Partial<OrgShift>;
    return {
      start: typeof o.start === "string" ? o.start : "",
      end: typeof o.end === "string" ? o.end : "",
      break_minutes: typeof o.break_minutes === "string" ? o.break_minutes : "",
    };
  });
}

// 確認方法の正規化。選択肢に無い値（以前の自由入力「郵送」など）は「その他」とその内容にする
function normalizeCouncilMethod(method: unknown, note: unknown): { method: string; method_note: string } {
  const m = typeof method === "string" ? method.trim() : "";
  const n = typeof note === "string" ? note : "";
  if (!m || (COUNCIL_METHOD_OPTIONS as readonly string[]).includes(m)) return { method: m, method_note: m === "その他" ? n : "" };
  return { method: "その他", method_note: m };
}

// 協力確認書の提出リストの正規化（不正な形は空行1件にする）
function normalizeCouncilSubmissions(raw: unknown): OrgCouncilSubmission[] {
  const src = Array.isArray(raw) ? raw : [];
  const rows = src.map((r) => {
    const s = (r && typeof r === "object" ? r : {}) as Partial<OrgCouncilSubmission>;
    return {
      to: typeof s.to === "string" ? s.to : "",
      on: typeof s.on === "string" ? s.on : "",
      ...normalizeCouncilMethod(s.method, s.method_note),
    };
  });
  return rows.length > 0 ? rows : [emptyCouncilSubmission()];
}

export function emptySalesItem(): OrgSalesItem {
  return { name: "", amount: "" };
}

// 申請種別ごとの売上明細の正規化（不正な形は空として扱う）
export function normalizeSalesItems(raw: unknown): OrgSalesItems {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: OrgSalesItems = {};
  for (const [kind, rows] of Object.entries(raw as Record<string, unknown>)) {
    if (!Array.isArray(rows)) continue;
    out[kind] = rows.map((r) => {
      const src = (r && typeof r === "object" ? r : {}) as Partial<OrgSalesItem>;
      return {
        name: typeof src.name === "string" ? src.name : "",
        amount: typeof src.amount === "string" ? src.amount : "",
      };
    });
  }
  return out;
}

// 新人の時給（月給）の決まり。知らない形の行は捨て、足りない項目は空にする
export function normalizeNewHireWages(v: unknown): OrgNewHireWage[] {
  if (!Array.isArray(v)) return [];
  const s = (x: unknown) => (typeof x === "string" ? x : "");
  return v
    .filter((r): r is Record<string, unknown> => !!r && typeof r === "object")
    .map((r) => ({ status: s(r.status), amount: s(r.amount), note: s(r.note) }));
}

// 寮・宿泊物件の空行。id は添付ファイルとの紐付けに使うため呼び出し側で採番する
// （normalize が毎回同じ結果を返せるよう、この関数内では乱数を使わない）
export function emptyLodging(id: string): OrgLodging {
  return {
    id,
    name: "",
    address: "",
    kind: "",
    purchase_state: "",
    elapsed_years: "",
    total_cost: "",
    equipment_cost: "",
    useful_years: "",
    rent: "",
    max_residents: "",
    rent_cap: "",
  };
}

// 賃貸契約書の添付ファイル種別。1件目は旧データとの互換のため従来の「賃貸契約書」を使う
export function lodgingContractKind(lodging: OrgLodging): string {
  return lodging.id === "lodging-1" ? "賃貸契約書" : `賃貸契約書:${lodging.id}`;
}

export function emptyOrganizationIntake(): OrganizationIntake {
  return {
    kana: "",
    phone: "",
    fax: "",
    email: "",
    report_staff: "",
    staff_primary: "",
    staff_secondary: "",
    support_contract_status: "",
    support_managers: [],
    support_staff: [],
    fiscal_kind: "",
    support_fee: "",
    posting_note: "",
    posting_gensen: "",
    posting_utility_cost: "",
    posting_utility_kind: "",
    posting_comm_cost: "",
    posting_comm_reason: "",
    posting_pay_closing: "",
    posting_pay_day: "",
    posting_other_conditions: "",
    posting_weekly_hours: "",
    posting_monthly_hours: "",
    posting_annual_hours: "",
    flex_hours_kind: "",
    flex_docs_start: "",
    job_workplaces: [emptyWorkplace()],
    job_workplace_change: "",
    job_workplace_changes: [],
    job_work_start: "",
    job_work_end: "",
    job_break_minutes: "",
    job_shift: false,
    job_shifts: [],
    job_days_week: "",
    job_days_month: "",
    job_days_year: "",
    job_overtime: "",
    job_holiday_weekly: "",
    job_holiday_other: "",
    job_holiday_irregular_unit: "",
    job_holiday_irregular_days: "",
    job_holiday_irregular_other: "",
    job_wage_deduction: "有",
    job_raise: "",
    job_raise_note: "",
    job_bonus: "",
    job_bonus_note: "",
    job_retirement_pay: "",
    job_retirement_pay_note: "",
    job_resign_notice_days: "",
    job_insurances: [],
    job_insurance_other: "",
    job_rules_where: "",
    contact_method: "",
    handover_method: "",
    health_insurance: "",
    pension: "",
    pay_method: "",
    ssw_insurance_burden: "",
    sales_items: {},
    sales_items_custom: [],
    stamp_fee_payer: "",
    pay_system: "",
    new_hire_wages: [],
    new_hire_housing: "",
    freee_case_url: "",
    work_address: "",
    work_contact: "",
    rep_kana: "",
    rep_name: "",
    name_en: "",
    rep_title_en: "",
    rep_name_en: "",
    capital: "",
    fiscal_month: "",
    staff_japanese: "",
    staff_trainee: "",
    staff_ssw1: "",
    staff_ssw2: "",
    staff_katsudo: "",
    staff_updated_on: "",
    financials: Array.from({ length: FINANCIAL_DEFAULT_ROWS }, () => emptyFinancialYear()),
    wage_parity_reason: "",
    rosai_covered: "",
    rosai_no: "",
    rosai_measure: "",
    koyo_covered: "",
    koyo_no: "",
    lodgings: [emptyLodging("lodging-1")],
    first_hired_on: "",
    missing_ssw: "",
    missing_trainee: "",
    council_note: "",
    council_office_submissions: [emptyCouncilSubmission()],
    council_residence_submissions: [emptyCouncilSubmission()],
    japanese_staff: [emptyJapaneseStaff()],
    officers: [emptyOfficer()],
  };
}

// 支援責任者・支援担当者の表示（例: 市原　彩奈（責）・田上　夏季（担））。未設定なら ''。
// 責任者と担当者を兼任している人は「（責・担）」でまとめて1回だけ出す。
export function orgStaffLabel(intake: Partial<OrganizationIntake> | null | undefined): string {
  const managers = orgSupportManagers(intake);
  const staff = orgSupportStaff(intake);
  const parts: string[] = [];
  for (const name of managers) {
    parts.push(staff.includes(name) ? `${name}（責・担）` : `${name}（責）`);
  }
  for (const name of staff) {
    if (!managers.includes(name)) parts.push(`${name}（担）`);
  }
  return parts.join("・");
}

// この機関の支援責任者・支援担当者のいずれかか
export function isOrgStaff(
  intake: Partial<OrganizationIntake> | null | undefined,
  name: string,
): boolean {
  if (!name) return false;
  return orgSupportManagers(intake).includes(name) || orgSupportStaff(intake).includes(name);
}

// 保存済みの intake（欠けたキーや古い形があり得る）を完全な形に補完する
// 会社に渡す外国人資料のやりとり方法（紙で渡すか、mailで送るか）
export const HANDOVER_METHODS = ["紙で資料を渡す", "mailで資料を送る"] as const;

// 労災保険加入等の措置の内容（申請書 所属機関等作成用 3 (29)）。
// 入力があればそれ、無ければ労災の適用事業所なら「労災保険加入」、それ以外は空（未登録）
export function rosaiMeasureText(intake: Pick<OrganizationIntake, "rosai_covered" | "rosai_measure"> | null): string {
  if (!intake) return "";
  if (intake.rosai_measure) return intake.rosai_measure;
  return intake.rosai_covered === "はい" ? "労災保険加入" : "";
}

export function normalizeOrganizationIntake(raw: unknown): OrganizationIntake {
  const base = emptyOrganizationIntake();
  const src = (raw && typeof raw === "object" ? raw : {}) as Partial<OrganizationIntake>;

  // 決算情報は保存済みの行数を維持する（行の追加に対応）。無ければ初期行数分の空行
  const finSrc = Array.isArray(src.financials) ? src.financials : [];
  const financials =
    finSrc.length > 0
      ? finSrc.map((row) => ({ ...emptyFinancialYear(), ...row }))
      : base.financials;

  const staffSrc = Array.isArray(src.japanese_staff) ? src.japanese_staff : [];
  const japanese_staff =
    staffSrc.length > 0 ? staffSrc.map((s) => ({ ...emptyJapaneseStaff(), ...s })) : base.japanese_staff;

  const officerSrc = Array.isArray(src.officers) ? src.officers : [];
  const officers =
    officerSrc.length > 0 ? officerSrc.map((o) => ({ ...emptyOfficer(), ...o })) : base.officers;

  // 寮・宿泊物件。旧形式（フラットな lodging_* 項目）は1件目として移行する。
  // id が無い行には決め打ちの id を振る（保存すると固定される）
  const legacy = src as Record<string, unknown>;
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  const lodSrc = Array.isArray(src.lodgings) ? src.lodgings : [];
  const lodgings: OrgLodging[] =
    lodSrc.length > 0
      ? lodSrc.map((row, i) => ({ ...emptyLodging(`lodging-${i + 1}`), ...row }))
      : [
          {
            ...emptyLodging("lodging-1"),
            address: s(legacy.lodging_address),
            kind: s(legacy.lodging_kind),
            total_cost: s(legacy.lodging_total_cost),
            equipment_cost: s(legacy.lodging_equipment_cost),
            useful_years: s(legacy.lodging_useful_years),
            rent: s(legacy.lodging_rent),
            max_residents: s(legacy.lodging_max_residents),
          },
        ];

  // 支援責任者・支援担当者。未移行データ（旧「主担当」「副担当」）は
  // 主担当 → 支援責任者、副担当 → 支援担当者として引き継ぐ
  const merged: OrganizationIntake & Record<string, unknown> = {
    ...base,
    ...src,
    financials,
    japanese_staff,
    officers,
    lodgings,
    sales_items: normalizeSalesItems(src.sales_items),
    sales_items_custom: Array.isArray(src.sales_items_custom)
      ? src.sales_items_custom.filter((k): k is string => typeof k === "string")
      : [],
    stamp_fee_payer: typeof src.stamp_fee_payer === "string" ? src.stamp_fee_payer : "",
    pay_system: typeof src.pay_system === "string" ? src.pay_system : "",
    new_hire_wages: normalizeNewHireWages(src.new_hire_wages),
    new_hire_housing: typeof src.new_hire_housing === "string" ? src.new_hire_housing : "",
    job_workplaces: workplacesWithWorkSite(normalizeWorkplaces(src.job_workplaces, true), src),
    job_workplace_changes: normalizeWorkplaces(src.job_workplace_changes, false),
    job_shifts: normalizeShifts(src.job_shifts),
    job_shift: src.job_shift === true,
    // 以前は日数（数字だけ）で保存していたので「30」は「30日」として読む
    job_resign_notice_days: resignNoticeText(src.job_resign_notice_days),
    job_insurances: Array.isArray(src.job_insurances)
      ? src.job_insurances.filter((v): v is string => typeof v === "string")
      : [],
    council_office_submissions: normalizeCouncilSubmissions(src.council_office_submissions),
    council_residence_submissions: normalizeCouncilSubmissions(src.council_residence_submissions),
    support_managers: orgSupportManagers(src),
    support_staff: orgSupportStaff(src),
  };
  // 旧フラット項目は保存し直したときに残らないよう取り除く
  for (const key of [
    "lodging_address",
    "lodging_kind",
    "lodging_total_cost",
    "lodging_equipment_cost",
    "lodging_useful_years",
    "lodging_rent",
    "lodging_max_residents",
  ]) {
    delete merged[key];
  }
  return merged;
}

// ---- 宿泊物件の費用計算 ----

// 金額・数値の文字列から数値を取り出す（カンマ・円・全角数字などを許容）。数値にならなければ null
export function parseAmount(s: string): number | null {
  const half = s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  const cleaned = half.replace(/[^0-9.]/g, "");
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? n : null;
}

// 自己所有物件の1ヶ月分の家賃代 = （かかった総費用＋備品代）÷（耐用年数×12） 円未満四捨五入
export function ownedMonthlyRent(
  totalCost: string,
  equipmentCost: string,
  usefulYears: string,
): number | null {
  const total = parseAmount(totalCost);
  const equipment = parseAmount(equipmentCost) ?? 0;
  const years = parseAmount(usefulYears);
  if (total == null || years == null) return null;
  return Math.round((total + equipment) / (years * 12));
}

// 労働時間数の入力を小数の時間に直す。
// 「173時間20分」「173:20」「173.3」「173時間」のどの形でも入力できるようにする。
// 時間と読めなければ null
export function parseHoursMinutes(v: string): number | null {
  const half = v
    .trim()
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[：]/g, ":")
    .replace(/[．]/g, ".");
  if (!half) return null;
  const hm = half.match(/^(\d+)\s*(?:時間|:)\s*(\d{1,2})\s*分?$/);
  if (hm) {
    const m = Number(hm[2]);
    if (m > 59) return null;
    return Number(hm[1]) + m / 60;
  }
  const hOnly = half.match(/^(\d+(?:\.\d+)?)\s*(?:時間)?$/);
  if (hOnly) return Number(hOnly[1]);
  return null;
}

// 小数の時間の表示（例: 173.3。割り切れないときは小数1桁に丸める）
export function formatHoursDecimal(n: number): string {
  return String(Math.round(n * 10) / 10);
}

// 週平均所定労働時間（申請書 所属機関等作成用 1 (3)）。
// 登録があればそれ、無ければ年間所定労働時間（無ければ月平均×12）÷ 52 で自動計算する（例: 2080 ÷ 52 = 40）。
// 戻り値の auto が true なら自動計算した値
export function weeklyHoursText(
  intake: Pick<OrganizationIntake, "posting_weekly_hours" | "posting_monthly_hours" | "posting_annual_hours"> | null,
): { value: string; auto: boolean } {
  if (!intake) return { value: "", auto: false };
  if (intake.posting_weekly_hours.trim()) {
    // 「45時間08分」「45:08」のような登録も、申請書には小数の時間（45.1）で出す
    const n = parseHoursMinutes(intake.posting_weekly_hours);
    return { value: n != null ? formatHoursDecimal(n) : intake.posting_weekly_hours.trim(), auto: false };
  }
  const annualRaw = Number.parseFloat(intake.posting_annual_hours.replace(/[^\d.]/g, ""));
  const monthly = parseHoursMinutes(intake.posting_monthly_hours);
  const annual = Number.isFinite(annualRaw) && annualRaw > 0 ? annualRaw : monthly != null ? monthly * 12 : 0;
  if (!annual) return { value: "", auto: false };
  return { value: formatHoursDecimal(annual / 52), auto: true };
}

// 木造住宅の法定耐用年数（寮はほとんど木造のため、目安の計算に使う。直すこともできる）
export const WOODEN_USEFUL_YEARS = 22;

// 新品/中古から耐用年数の目安を出す（国税庁の中古資産の簡便法・木造住宅22年で計算）。
// 中古: 全部経過→22×20%、一部経過→(22−築年数)＋築年数×20%（いずれも年未満切捨て・最低2年）
export function suggestedUsefulYears(
  purchaseState: string,
  elapsedYears: string,
): number | null {
  if (purchaseState === "新品") return WOODEN_USEFUL_YEARS;
  if (purchaseState !== "中古") return null;
  const elapsed = parseAmount(elapsedYears);
  if (elapsed == null) return null;
  const years =
    elapsed >= WOODEN_USEFUL_YEARS
      ? WOODEN_USEFUL_YEARS * 0.2
      : WOODEN_USEFUL_YEARS - elapsed + elapsed * 0.2;
  return Math.max(2, Math.floor(years));
}

// 1人あたりの家賃（月額）から逆算した「かかった総費用＋備品代」の想定額
// = 1人あたり家賃 × 最大入居人数 × 耐用年数 × 12。
// 「この家賃にするには最低これぐらいの費用がかかった想定になる」と説明するのに使う
export function reverseLodgingCost(
  rentPerPerson: string,
  maxResidents: string,
  usefulYears: string,
): number | null {
  const r = parseAmount(rentPerPerson);
  const n = parseAmount(maxResidents);
  const years = parseAmount(usefulYears);
  if (r == null || n == null || years == null) return null;
  return Math.round(r * n * years * 12);
}

// 変形労働時間制の書類（年間カレンダー・労使協定書）の有効期限。
// 開始日から1年間有効（開始日＋1年−1日）。日付と読めなければ空
export function flexDocsValidUntil(start: string): string {
  const m = start.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return "";
  const d = new Date(Date.UTC(Number(m[1]) + 1, Number(m[2]) - 1, Number(m[3])));
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

// 変形労働時間制の書類の有効期限のお知らせ。
// 期限の2か月前から「そろそろ切れる」、期限を過ぎたら「期限切れ」を返し、
// 新しい年間カレンダー・労使協定書の作成へ早めに動けるようにする
export function flexDocsAlert(
  start: string,
  today: string,
): { kind: "expired" | "expiring"; until: string } | null {
  const until = flexDocsValidUntil(start);
  if (!until) return null;
  if (until < today) return { kind: "expired", until };
  const m = until.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  // 期限の2か月前の日。この日以降はお知らせを出す
  const from = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 3, Number(m[3])))
    .toISOString()
    .slice(0, 10);
  return today >= from ? { kind: "expiring", until } : null;
}

// 1人あたりの居住費用 = 家賃（月額）÷ 最大入居人数 円未満四捨五入
export function perResidentCost(rent: string, maxResidents: string): number | null {
  const r = parseAmount(rent);
  const n = parseAmount(maxResidents);
  if (r == null || n == null) return null;
  return Math.round(r / n);
}

// 金額の表示（例: 25,000円）
export function formatYen(n: number): string {
  return `${n.toLocaleString("ja-JP")}円`;
}

// 金額入力を数字だけにする（全角数字は半角に。カンマ・「円」・「/人」などは取り除く）。
// 保存する値を数字だけに揃えることで、日割り計算やfreee販売への転記で読み違えが起きないようにする
export function digitsOnly(s: string): string {
  return s
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[^0-9]/g, "");
}

// 決算情報の期の表記。個人事業主は「令和7年分」、法人は「第12期（令和7年4月〜令和8年3月）」。
// 区分が未選択のときは、入っている項目（年 / 期・期間）から判断する
export function financialTermLabel(f: OrgFinancialYear, fiscalKind: string): string {
  const corporate =
    fiscalKind === "法人" || (!f.year && !!(f.term || f.period_from || f.period_to));
  if (corporate) {
    const term = f.term ? `第${f.term}期` : "期未記入";
    if (!f.period_from && !f.period_to) return term;
    return `${term}（令和${f.period_from || "未記入"}〜令和${f.period_to || "未記入"}）`;
  }
  return f.year ? `令和${f.year}年分` : "年度未記入";
}

// 売上高の表示（数字だけなら「13,903,547円」。「約1億円」のような文字はそのまま）
export function financialAmountText(s: string): string {
  const half = s.trim().replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  const digits = half.replace(/[,，]/g, "").replace(/円$/, "");
  if (!/^\d+$/.test(digits)) return s.trim();
  return formatYen(Number(digits));
}

// 申請準備に出す直近の売上高の1件分（例: 「令和7年分 13,903,547円」）
export function financialSalesText(f: OrgFinancialYear, fiscalKind: string): string {
  return `${financialTermLabel(f, fiscalKind)} ${financialAmountText(f.sales)}`;
}

// ---- 常勤職員数（日本人・技能実習生・特定技能1号・特定技能2号・特定活動） ----
//
// 申請準備の「所属機関の情報」に1行で出す。年1回の更新なので最終更新日も添え、
// 1年以上たっていれば更新を促す。

export type StaffCountKey =
  | "staff_japanese"
  | "staff_trainee"
  | "staff_ssw1"
  | "staff_ssw2"
  | "staff_katsudo";

export const STAFF_COUNT_FIELDS: { key: StaffCountKey; label: string }[] = [
  { key: "staff_japanese", label: "日本人" },
  { key: "staff_trainee", label: "技能実習生" },
  { key: "staff_ssw1", label: "特定技能1号" },
  { key: "staff_ssw2", label: "特定技能2号" },
  { key: "staff_katsudo", label: "特定活動" },
];

// 「日本人 5・技能実習生 0・特定技能1号 12・特定技能2号 0・特定活動 0（合計 17）」。
// どれも未入力なら空文字（＝未登録）
export function staffCountText(intake: Pick<OrganizationIntake, StaffCountKey>): string {
  const parts: string[] = [];
  let total = 0;
  let any = false;
  for (const f of STAFF_COUNT_FIELDS) {
    const raw = String(intake[f.key] ?? "").trim();
    if (raw === "") continue;
    const n = Number.parseInt(raw.replace(/[^\d]/g, ""), 10);
    if (!Number.isFinite(n)) continue;
    any = true;
    total += n;
    parts.push(`${f.label} ${n}`);
  }
  return any ? `${parts.join("・")}（合計 ${total}）` : "";
}

// 最終更新日の添え書き。1年以上前なら更新を促す
export function staffCountUpdatedNote(updatedOn: string, today: string): string {
  if (!updatedOn) return "最終更新日が未記録";
  const [y, m, d] = updatedOn.split("-");
  const limit = `${Number(y) + 1}-${m}-${d}`;
  return today >= limit
    ? `最終更新 ${updatedOn}。1年以上たっているので所属機関で更新してください`
    : `最終更新 ${updatedOn}`;
}

// ---- 寮の家賃の計算の説明文（コピー用・申請準備の居住費の説明にも使う） ----

// 自己所有物件の1人あたりの家賃の目安（物件全体の月額 ÷ 最大入居人数）。計算できなければ null
export function ownedRentPerPerson(
  lodging: Pick<OrgLodging, "total_cost" | "equipment_cost" | "useful_years" | "max_residents">,
): number | null {
  const whole = ownedMonthlyRent(lodging.total_cost, lodging.equipment_cost, lodging.useful_years);
  const n = parseAmount(lodging.max_residents);
  return whole != null && n != null && n > 0 ? Math.round(whole / n) : null;
}

// 本人から徴収する上限（1人あたり・月額）。空・0 なら null（上限なし）
export function lodgingRentCap(lodging: Pick<OrgLodging, "rent_cap">): number | null {
  const cap = parseAmount(lodging.rent_cap ?? "");
  return cap != null && cap > 0 ? cap : null;
}

// 1人あたりの家賃に上限をかけた「本人から徴収する額」と「会社負担」。
// 上限が無い・家賃が上限以下なら、徴収＝家賃、会社負担 0
export function lodgingCharge(
  lodging: Pick<OrgLodging, "rent_cap">,
  perPerson: number,
): { charge: number; employer: number; capped: boolean } {
  const cap = lodgingRentCap(lodging);
  if (cap == null || perPerson <= cap) return { charge: perPerson, employer: 0, capped: false };
  return { charge: cap, employer: perPerson - cap, capped: true };
}

// 徴収上限の説明（上限がかかるときだけ。「。本人からの徴収は上限 月額 15,000円とし、差額 5,000円は会社負担」）
function capText(lodging: Pick<OrgLodging, "rent_cap">, perPerson: number | null): string {
  if (perPerson == null) return "";
  const c = lodgingCharge(lodging, perPerson);
  return c.capped ? `。本人からの徴収は上限 月額 ${formatYen(c.charge)}とし、差額 ${formatYen(c.employer)}は会社負担` : "";
}

// 計算内容の説明として出す文。手で直した文があればそれを、無ければ自動で作った文を使う
export function lodgingCalcNote(lodging: OrgLodging): string {
  return (lodging.calc_note ?? "").trim() || lodgingCalcText(lodging);
}

// 計算の内容を1文にまとめる（所属機関の画面でコピーして、申請書の別紙や説明に貼る）。
// 自己所有: 取得費用を耐用年数で月割りして入居人数で按分。賃貸: 1人あたり家賃 × 人数 ＝ 物件全体
export function lodgingCalcText(lodging: OrgLodging): string {
  const name = lodging.name ? `${lodging.name}: ` : "";
  if (lodging.kind === "自己所有物件") {
    const total = parseAmount(lodging.total_cost);
    const equipment = parseAmount(lodging.equipment_cost) ?? 0;
    const years = parseAmount(lodging.useful_years);
    const whole = ownedMonthlyRent(lodging.total_cost, lodging.equipment_cost, lodging.useful_years);
    const state = lodging.purchase_state ? `・${lodging.purchase_state}` : "";
    // 総費用・耐用年数が無い（築年数が古く耐用年数を過ぎているなど）ときは、家賃・人数・上限だけで書く
    if (total == null || years == null || whole == null) return rentOnlyText(lodging, `${name}自己所有物件${state}。`);
    const n = parseAmount(lodging.max_residents);
    const per = ownedRentPerPerson(lodging);
    const head =
      `${name}自己所有物件${state}。かかった総費用 ${formatYen(total)} ＋ 備品代 ${formatYen(equipment)} ＝ ${formatYen(total + equipment)} を` +
      `耐用年数 ${years}年（${years * 12}ヶ月）で月割り ＝ 物件全体の家賃 月額 ${formatYen(whole)}`;
    return n != null && per != null
      ? `${head}。最大入居人数 ${n}名で按分 ＝ 1人あたり 月額 ${formatYen(per)}${capText(lodging, per)}`
      : `${head}（最大入居人数を入れると1人あたりの金額が出ます）`;
  }
  return rentOnlyText(lodging, `${name}${lodging.kind ? `${lodging.kind}。` : ""}`);
}

// 家賃（1人あたり）・最大入居人数・徴収の上限だけで作る文（賃貸物件と、費用の入っていない自己所有物件）。
// 家賃が無く上限だけ入っているときは、上限の額を本人から徴収する額として書く
function rentOnlyText(lodging: OrgLodging, head: string): string {
  const r = parseAmount(lodging.rent);
  const n = parseAmount(lodging.max_residents);
  if (r == null) {
    const cap = lodgingRentCap(lodging);
    if (cap == null) return "";
    return `${head}本人から徴収する額 1人あたり 月額 ${formatYen(cap)}（上限）${n != null ? `、最大入居人数 ${n}名` : ""}`;
  }
  return n != null
    ? `${head}家賃 1人あたり 月額 ${formatYen(r)} × 最大入居人数 ${n}名 ＝ 物件全体の家賃 月額 ${formatYen(r * n)}${capText(lodging, r)}`
    : `${head}家賃 1人あたり 月額 ${formatYen(r)}${capText(lodging, r)}`;
}
