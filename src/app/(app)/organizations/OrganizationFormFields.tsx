"use client";

import { STAMP_FEE_PAYERS, isStampFeePayer, stampFeePayerLabel } from "@/lib/stamp-fee";
import { useEffect, useMemo, useRef, useState } from "react";
import { ExternalLink, Loader2, Printer, Trash2, Upload } from "lucide-react";
import { openCaseWindow } from "@/lib/case-window";
import { AttachedFileButton } from "@/components/ui/AttachedFileButton";
import { CopyButton } from "@/components/ui/CopyButton";
import { FileDropArea } from "@/components/ui/FileDropArea";
import { createClient } from "@/lib/supabase/client";
import { OrgTabPanel } from "@/components/organizations/OrgTabs";
import { compressImage } from "@/lib/image-compress";
import { formatAmountInput } from "@/lib/amount-format";
import { NEW_HIRE_WAGE_COMMON, NEW_HIRE_WAGE_STATUSES, amountText } from "@/lib/hire-check";
import { formatPostal } from "@/lib/org-address-label";
import { listOrganizationFiles } from "@/lib/supabase/queries/organization-files";
import {
  createOrgFileTicket,
  deleteOrgFile,
  getOrgFilePreviewUrl,
  registerOrgFile,
} from "@/app/(app)/organizations/actions";
import { SSW_INDUSTRIES, categoriesFor } from "@/lib/industries";
import { ONLINE_MAIN_INDUSTRIES, suggestedMainIndustry } from "@/lib/online-main-industries";
import { defaultSalesItems, hasCustomSalesItems, REFERRAL_SALES_KEY, SALES_APP_KINDS } from "@/lib/sales";
import { todayStr } from "@/lib/ssw/calc";
import { EMPTY_SSW2_DUTIES, ssw2DutiesOf } from "@/lib/org-ssw2-duties";
import {
  emptyCouncilSubmission,
  emptyFinancialYear,
  sortedFinancialIndices,
  emptyJapaneseStaff,
  emptyLodging,
  emptyOfficer,
  emptyOrganizationIntake,
  emptySalesItem,
  digitsOnly,
  flexDocsAlert,
  flexDocsValidUntil,
  formatHoursDecimal,
  formatYen,
  HANDOVER_METHODS,
  parseHoursMinutes,
  lodgingContractKind,
  normalizeOrganizationIntake,
  lodgingCalcText,
  lodgingCharge,
  ownedMonthlyRent,
  ownedRentPerPerson,
  parseAmount,
  reverseLodgingCost,
  suggestedUsefulYears,
  WOODEN_USEFUL_YEARS,
  weeklyHoursText,
  COUNCIL_METHOD_OPTIONS,
  emptyShift,
  emptyWorkplace,
} from "@/lib/organization-intake";
import { canPrintCouncilList } from "@/lib/council-list";
import {
  annualHolidays,
  canPrintWorkplaceList,
  dailyWorkText,
  followWorkSite,
  JOB_INSURANCE_OPTIONS,
} from "@/lib/job-conditions";
import { orgYearlyFileGroups, orgYearlyKind } from "@/lib/org-yearly-files";
import {
  ORG_FILE_KIND_AGRI_NOTICE,
  ORG_FILE_KIND_CHANGE_APP_ANNEX,
  ORG_FILE_KIND_LABOR_AGREEMENT,
  ORG_FILE_KIND_OWNER_ID,
  ORG_FILE_KIND_YEAR_CALENDAR,
  isAgricultureIndustry,
  orgFilesPrintHref,
} from "@/lib/org-attachments";
import { SUPPORT_CONTRACT_STATUSES } from "@/types/db";
import type {
  OrgCouncilSubmission,
  OrgWorkplace,
  OrgFinancialYear,
  OrgJapaneseStaff,
  OrgLodging,
  OrgNewHireWage,
  OrgOfficer,
  OrgSalesItem,
  Organization,
  OrganizationFileRow,
  OrganizationInput,
  OrganizationIntake,
} from "@/types/db";

export const INPUT_CLASS =
  "min-h-[44px] w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-brand focus:outline-none";

const GROUP_CLASS = "mt-1 text-xs font-bold text-brand";
const HINT_CLASS = "text-[11px] leading-relaxed text-muted";
// 求人票に記載する内容の小見出し（雇用条件書の項目）
const SUB_CLASS = "mt-1 border-b border-border pb-0.5 text-xs font-bold";

export function emptyOrganizationInput(): OrganizationInput {
  return {
    name: "",
    industry: "",
    business_category: "",
    address: "",
    postal_code: "",
    main_industry: "",
    contact: "",
    corporate_no: "",
    note: "",
    intake: emptyOrganizationIntake(),
    ssw2_duties: EMPTY_SSW2_DUTIES,
  };
}

// DBの行をフォームの初期値に変換する。
// 電話番号（旧・申込書の項目）は連絡先へ統合。連絡先が空なら旧データを引き継ぐ
export function organizationToInput(org: Organization): OrganizationInput {
  const intake = normalizeOrganizationIntake(org.intake);
  return {
    name: org.name,
    industry: org.industry,
    business_category: org.business_category,
    address: org.address,
    postal_code: org.postal_code ?? "",
    main_industry: org.main_industry ?? "",
    contact: org.contact || intake.phone,
    corporate_no: org.corporate_no,
    note: org.note,
    intake: { ...intake, phone: "" },
    // 特定技能2号の誓約書に書く業務内容（0123 未適用でも空で始める）
    ssw2_duties: ssw2DutiesOf(org),
  };
}

// 会社・機関の基本項目のうち、ロック判定の対象になる文字列項目
type TopTextField =
  | "name"
  | "industry"
  | "business_category"
  | "address"
  | "postal_code"
  | "main_industry"
  | "contact"
  | "corporate_no"
  | "note";

// 詳細表示モードのロック判定。開いた時点で入力済みの欄は表示のみにする
interface FieldLocks {
  detail: boolean; // 詳細表示モードか（行の削除ボタンを隠す）
  top: (key: TopTextField) => boolean;
  intake: (key: keyof OrganizationIntake) => boolean;
  fin: (i: number, key: keyof OrgFinancialYear) => boolean;
  staff: (i: number, key: keyof OrgJapaneseStaff) => boolean;
  lodging: (i: number, key: keyof OrgLodging) => boolean;
  officerField: (i: number, key: "kana" | "name" | "title") => boolean;
  officerRow: (i: number) => boolean;
  newHireWage: (i: number) => boolean; // 新人の時給の決まりの行（金額が入っていれば表示のみ）
}

const NO_LOCKS: FieldLocks = {
  detail: false,
  top: () => false,
  intake: () => false,
  fin: () => false,
  staff: () => false,
  lodging: () => false,
  officerField: () => false,
  officerRow: () => false,
  newHireWage: () => false,
};

function filled(v: unknown): boolean {
  // 支援責任者・支援担当者のように複数選択の項目は、1つでも選ばれていれば入力済み
  if (Array.isArray(v)) return v.some((x) => typeof x === "string" && x.trim() !== "");
  return typeof v === "string" && v.trim() !== "";
}

// 業務区分の入力。分野に対応する区分の一覧から選ぶ。
// 登録済みの値が一覧に無いときはその値も選択肢に残し、分野の表記が一覧に無くて区分が引けないときは
// 自由入力にする（旧名称のまま登録した機関でも業務区分を入れられるように）
function BusinessCategoryField({
  industry,
  value,
  onChange,
}: {
  industry: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const categories = categoriesFor(industry);
  if (categories.length === 0) {
    return (
      <label className="flex flex-col gap-1">
        <span className="text-xs font-bold text-muted">業務区分</span>
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="例: 耕種農業全般"
          className={INPUT_CLASS}
        />
        <span className="px-1 text-[11px] text-muted">
          この業種の表記は一覧に無いため自由入力です。業種を一覧の名称に直すと区分を選べます。
        </span>
      </label>
    );
  }
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-bold text-muted">業務区分</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={INPUT_CLASS}>
        <option value="">選択してください</option>
        {value && !categories.includes(value) && <option value={value}>{value}</option>}
        {categories.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
    </label>
  );
}

// 入力済み項目の表示（詳細表示モードでロックされた欄）
function StaticValue({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-bold text-muted">{label}</span>
      <p className="min-h-[44px] w-full whitespace-pre-wrap rounded-xl bg-border/30 px-3 py-2.5 text-sm">
        {value}
      </p>
    </div>
  );
}

// 申込書の1入力欄（テキスト）
// 月平均所定労働時間数から自動で出す年間（月平均 × 12、小数1桁）。月平均が読めなければ空
function annualFromMonthly(monthly: string): string {
  const n = parseHoursMinutes(monthly);
  return n == null ? "" : String(Math.round(n * 12 * 10) / 10);
}

function IntakeField({
  label,
  value,
  onChange,
  placeholder,
  hint,
  locked,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  hint?: string;
  locked?: boolean;
}) {
  if (locked) return <StaticValue label={label} value={value} />;
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-bold text-muted">{label}</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={INPUT_CLASS}
      />
      {hint && <span className={HINT_CLASS}>{hint}</span>}
    </label>
  );
}

// 「同上」を押すと上の欄と同じ内容を入れる欄。
// 作業する住所・TEL/FAX は会社の所在地・連絡先と同じことが多いので、
// 押すだけで済むようにする。押し直すと空にして、自分で入力できる。
function SameAsAboveField({
  label,
  value,
  onChange,
  sameAsLabel,
  sameValue,
  sameHint,
  placeholder,
  locked,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  sameAsLabel: string; // チェックの見出し（例: 上の所在地と同じ（同上））
  sameValue: string; // 上の欄の内容
  sameHint: string; // 上の欄が空のときの案内
  placeholder?: string;
  locked?: boolean;
}) {
  if (locked) return <StaticValue label={label} value={value} />;
  const trimmed = sameValue.trim();
  // 中身が上と同じなら「同上」が入っている扱いにする（保存しても判定が変わらない）
  const isSame = trimmed !== "" && value.trim() === trimmed;
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-bold text-muted">{label}</span>
      <span className="flex items-center gap-1.5 text-xs font-bold">
        <input
          type="checkbox"
          checked={isSame}
          disabled={trimmed === ""}
          onChange={(e) => onChange(e.target.checked ? trimmed : "")}
          className="size-4 shrink-0"
        />
        {sameAsLabel}
      </span>
      {isSame ? (
        <p className="flex min-h-[44px] items-center rounded-xl bg-border/30 px-3 text-sm">
          {trimmed}
        </p>
      ) : (
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className={INPUT_CLASS}
        />
      )}
      {trimmed === "" && <span className={HINT_CLASS}>{sameHint}</span>}
    </label>
  );
}

// 法人だけの欄（資本金・決算月）。個人事業主のときは入力させない
function NotForSoleProprietor({ label }: { label: string }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-bold text-muted">{label}</span>
      <p className="flex min-h-[44px] items-center rounded-xl bg-border/30 px-3 text-[11px] leading-tight text-muted">
        個人事業主は記入不要
      </p>
    </div>
  );
}

// 支援責任者・支援担当者の選択肢。
// 従業員マスタ（/employees）でその役割にしている人だけを候補にする。
// 既に選任されている名前は、候補から外れても選択を解除できるよう残す。
function supportNameOptions(roleNames: string[], selected: string[]): string[] {
  const options: string[] = [];
  for (const name of [...roleNames, ...selected]) {
    const trimmed = name.trim();
    if (trimmed && !options.includes(trimmed)) options.push(trimmed);
  }
  return options;
}

// 支援責任者・支援担当者（複数選択）。従業員マスタの氏名からチェックで選ぶ
function IntakeNameMulti({
  label,
  value,
  onChange,
  options,
  hint,
  locked,
}: {
  label: string;
  value: string[];
  onChange: (v: string[]) => void;
  options: string[];
  hint?: string;
  locked?: boolean;
}) {
  if (locked) return <StaticValue label={label} value={value.join("・")} />;
  const toggle = (name: string) => {
    onChange(value.includes(name) ? value.filter((v) => v !== name) : [...value, name]);
  };
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-bold text-muted">{label}</span>
      {options.length === 0 ? (
        <span className={HINT_CLASS}>
          該当する従業員がいません。「支援体制（従業員）」で対象者にこの役割をチェックしてください。
        </span>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {options.map((name) => {
            const on = value.includes(name);
            return (
              <button
                key={name}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(name)}
                className={`min-h-[36px] rounded-full border px-3 text-sm transition ${
                  on
                    ? "border-brand bg-brand/10 font-bold text-brand"
                    : "border-border bg-background text-muted"
                }`}
              >
                {name}
              </button>
            );
          })}
        </div>
      )}
      {hint && <span className={HINT_CLASS}>{hint}</span>}
    </div>
  );
}

// 金額の入力欄（数字だけ）。「円」は入力欄の外に表示する
function IntakeYen({
  label,
  value,
  onChange,
  hint,
  locked,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
  locked?: boolean;
}) {
  const digits = digitsOnly(value);
  if (locked) {
    return <StaticValue label={label} value={digits ? formatYen(Number(digits)) : value} />;
  }
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-bold text-muted">{label}</span>
      <span className="flex items-center gap-2">
        <input
          // 打ちながら3桁ごとに「,」を出して桁数が分かるようにする（保存は数字だけ）
          value={formatAmountInput(digits)}
          onChange={(e) => onChange(digitsOnly(e.target.value))}
          inputMode="numeric"
          placeholder="例: 20,000"
          className={`${INPUT_CLASS} text-right`}
        />
        <span className="shrink-0 text-sm text-muted">円</span>
      </span>
      {digits && (
        <span className={HINT_CLASS}>{formatYen(Number(digits))}</span>
      )}
      {hint && <span className={HINT_CLASS}>{hint}</span>}
    </label>
  );
}

// 新人（新規採用）の時給（月給）の決まり（在留資格ごと）と、社宅・寮の居住費用の決まり。
// 決まっていれば、申請準備の「所属機関への採用条件の確認」で LINE に送る文章が
// 「時給は〇円、社宅の家賃・光熱費などは〇〇でよろしいでしょうか？」になる
function NewHireRulesField({
  wages,
  housing,
  paySystem,
  onChange,
  locks,
}: {
  wages: OrgNewHireWage[];
  housing: string;
  paySystem: string;
  onChange: (patch: Partial<OrganizationIntake>) => void;
  locks: FieldLocks;
}) {
  const word = paySystem === "月給制" ? "月給" : paySystem === "時給制" ? "時給" : "時給（月給）";
  const setRow = (i: number, patch: Partial<OrgNewHireWage>) =>
    onChange({ new_hire_wages: wages.map((r, idx) => (idx === i ? { ...r, ...patch } : r)) });
  const used = new Set(wages.map((r) => r.status));
  const nextStatus = NEW_HIRE_WAGE_STATUSES.find((st) => !used.has(st)) ?? NEW_HIRE_WAGE_COMMON;
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-border p-2.5">
      <p className="text-xs font-bold text-muted">新人（新規採用）の{word}の決まり（在留資格ごと）</p>
      <p className={HINT_CLASS}>
        決まっている会社だけ入れてください。申請準備の「所属機関への採用条件の確認」で、LINEに送る文章が「{word}は〇円でよろしいでしょうか？」の確認になります。
        在留資格の行が無いときは「共通」の行を使います。
      </p>
      {wages.map((r, i) =>
        locks.newHireWage(i) ? (
          <p key={i} className="text-sm">
            <span className="font-bold">{r.status || NEW_HIRE_WAGE_COMMON}</span>: {amountText(r.amount)}
            {r.note && <span className="text-xs text-muted">（{r.note}）</span>}
          </p>
        ) : (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <select
              value={r.status || NEW_HIRE_WAGE_COMMON}
              onChange={(e) => setRow(i, { status: e.target.value })}
              className={INPUT_CLASS.replace("w-full", "w-auto")}
              aria-label="在留資格"
            >
              {NEW_HIRE_WAGE_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st === NEW_HIRE_WAGE_COMMON ? "共通（在留資格を問わない）" : st}
                </option>
              ))}
            </select>
            <input
              value={r.amount}
              onChange={(e) => setRow(i, { amount: e.target.value })}
              placeholder={paySystem === "月給制" ? "例: 200,000" : "例: 1,100"}
              aria-label={`${r.status || NEW_HIRE_WAGE_COMMON}の新人の${word}`}
              className={INPUT_CLASS.replace("w-full", "w-32")}
            />
            <span className="text-xs text-muted">{r.amount.trim() ? amountText(r.amount) : "円"}</span>
            <input
              value={r.note}
              onChange={(e) => setRow(i, { note: e.target.value })}
              placeholder="メモ（文章には入りません）"
              className={INPUT_CLASS.replace("w-full", "min-w-[10rem] flex-1")}
            />
            <button
              type="button"
              aria-label="この行を削除"
              onClick={() => onChange({ new_hire_wages: wages.filter((_, idx) => idx !== i) })}
              className="rounded-lg p-2 text-muted hover:text-seal"
            >
              <Trash2 size={14} />
            </button>
          </div>
        ),
      )}
      <button
        type="button"
        onClick={() => onChange({ new_hire_wages: [...wages, { status: nextStatus, amount: "", note: "" }] })}
        className="self-start rounded-lg border border-dashed border-brand px-3 py-1.5 text-xs font-bold text-brand"
      >
        ＋ 在留資格ごとの{word}を追加
      </button>
      <IntakeField
        label="社宅・寮の居住費用の決まり（新人が社宅・寮に住むとき）"
        value={housing}
        onChange={(v) => onChange({ new_hire_housing: v })}
        placeholder="例: 家賃 月20,000円・水道光熱費は実費（月5,000円程度）"
        hint="決まっていれば、LINEに送る文章が「社宅の家賃・光熱費などは「〇〇」でよろしいでしょうか？」になります。"
        locked={locks.intake("new_hire_housing")}
      />
    </div>
  );
}

// 申込書の1入力欄（選択式）
function IntakeSelect({
  label,
  value,
  onChange,
  options,
  hint,
  locked,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: string[];
  hint?: string;
  locked?: boolean;
}) {
  if (locked) return <StaticValue label={label} value={value} />;
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-bold text-muted">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={INPUT_CLASS}>
        <option value="">選択してください</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
      {hint && <span className={HINT_CLASS}>{hint}</span>}
    </label>
  );
}

// 決算情報の期表記に使う小さなインライン入力
function InlineNum({
  value,
  onChange,
  placeholder,
  widthClass,
  locked,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  widthClass: string;
  locked?: boolean;
}) {
  if (locked) return <span className="tabular-nums">{value}</span>;
  return (
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className={`min-h-[34px] ${widthClass} rounded-lg border border-border bg-background px-2 text-center text-xs tabular-nums focus:border-brand focus:outline-none`}
    />
  );
}

// 居住費用などの自動計算の結果表示。計算できたら金額を大きく強調する
function CalcResult({
  label,
  value,
  emptyHint,
  suffix = "",
}: {
  label: string;
  value: number | null;
  emptyHint: string;
  suffix?: string; // 金額の後に添える文（会社負担の額など）
}) {
  if (value == null) {
    return (
      <p className={HINT_CLASS}>
        {label}: {emptyHint}
      </p>
    );
  }
  return (
    <p className="rounded-xl bg-brand/10 px-3 py-2.5 text-xs text-muted">
      {label}:{" "}
      <span className="ml-1 align-middle text-lg font-bold tabular-nums text-brand">
        {formatYen(value)}
      </span>
      {suffix && <span className="ml-1 align-middle text-xs">{suffix}</span>}
    </p>
  );
}

// 会社・機関フォームの全入力欄（基本項目＋申込書の情報）。
// snapshot を渡すと詳細表示モードになり、開いた時点で入力済みの欄は表示のみ・
// 未記入の欄だけ入力できる（編集は一覧の鉛筆ボタンから）。
export function OrganizationFormBody({
  form,
  setForm,
  orgId,
  snapshot,
  managerNames = [],
  staffNames = [],
}: {
  form: OrganizationInput;
  setForm: React.Dispatch<React.SetStateAction<OrganizationInput>>;
  orgId: string | null;
  snapshot: OrganizationInput | null;
  managerNames?: string[]; // 支援責任者にしている従業員（/employees で設定）
  staffNames?: string[]; // 支援担当者にしている従業員（/employees で設定）
}) {
  const locks = useMemo<FieldLocks>(() => {
    if (!snapshot) return NO_LOCKS;
    const snapIntake = normalizeOrganizationIntake(snapshot.intake);
    return {
      detail: true,
      top: (key) => filled(snapshot[key]),
      intake: (key) => filled(snapIntake[key]),
      fin: (i, key) => filled(snapIntake.financials[i]?.[key]),
      staff: (i, key) => filled(snapIntake.japanese_staff[i]?.[key]),
      lodging: (i, key) => filled(snapIntake.lodgings[i]?.[key]),
      officerField: (i, key) => filled(snapIntake.officers[i]?.[key]),
      newHireWage: (i) => filled(snapIntake.new_hire_wages?.[i]?.amount),
      officerRow: (i) => {
        const row = snapIntake.officers[i];
        return !!row && (filled(row.kana) || filled(row.name) || filled(row.title));
      },
    };
  }, [snapshot]);

  const set = <K extends keyof OrganizationInput>(key: K, value: OrganizationInput[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const intake = normalizeOrganizationIntake(form.intake);
  const setIntake = (patch: Partial<OrganizationIntake>) =>
    setForm((f) => ({ ...f, intake: { ...normalizeOrganizationIntake(f.intake), ...patch } }));

  // 支援責任者と支援担当者を兼任している人
  const dualNames = intake.support_managers.filter((n) => intake.support_staff.includes(n));

  // 会社の基本情報（名称・業種・所在地・連絡先など）。バラバラに並べず、
  // 「申込書の情報 ＞ 会社の情報」にフリガナ・FAX・Emailと一緒にまとめて表示する
  const companyFields = (
    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
      {locks.top("name") ? (
        <StaticValue label="名称" value={form.name} />
      ) : (
        <label className="flex flex-col gap-1">
          <span className="text-xs font-bold text-muted">名称（必須）</span>
          <input
            required
            value={form.name}
            onChange={(e) => set("name", e.target.value)}
            placeholder="株式会社◯◯食品"
            className={INPUT_CLASS}
          />
        </label>
      )}
      <IntakeField
        label="名称のフリガナ"
        value={intake.kana}
        onChange={(v) => setIntake({ kana: v })}
        locked={locks.intake("kana")}
      />
      {locks.top("industry") ? (
        <StaticValue label="業種（特定技能 産業分野）" value={form.industry} />
      ) : (
        <label className="flex flex-col gap-1">
          <span className="text-xs font-bold text-muted">業種（特定技能 産業分野）</span>
          <select
            value={form.industry}
            onChange={(e) => {
              // 分野を変えたら業務区分をリセット
              setForm((f) => ({ ...f, industry: e.target.value, business_category: "" }));
            }}
            className={INPUT_CLASS}
          >
            <option value="">選択してください</option>
            {/* 一覧に無い表記で登録済み（旧名称・自由入力）でも消さずに選択肢に残す */}
            {form.industry && !SSW_INDUSTRIES.includes(form.industry) && (
              <option value={form.industry}>{form.industry}</option>
            )}
            {SSW_INDUSTRIES.map((ind) => (
              <option key={ind} value={ind}>
                {ind}
              </option>
            ))}
          </select>
        </label>
      )}
      {/* 主たる業種（オンライン申請 3.4 のプルダウンと同じ一覧。特定技能の産業分野とは別） */}
      {locks.top("main_industry") ? (
        <StaticValue label="業種 主たる業種（オンライン申請 3.4）" value={form.main_industry ?? ""} />
      ) : (
        <label className="flex flex-col gap-1">
          <span className="text-xs font-bold text-muted">業種 主たる業種（オンライン申請 3.4）</span>
          <select
            value={form.main_industry ?? ""}
            onChange={(e) => setForm((f) => ({ ...f, main_industry: e.target.value }))}
            className={INPUT_CLASS}
          >
            <option value="">選択してください</option>
            {form.main_industry && !(ONLINE_MAIN_INDUSTRIES as readonly string[]).includes(form.main_industry) && (
              <option value={form.main_industry}>{form.main_industry}</option>
            )}
            {ONLINE_MAIN_INDUSTRIES.map((ind) => (
              <option key={ind} value={ind}>
                {ind}
              </option>
            ))}
          </select>
          <span className={HINT_CLASS}>
            日本標準産業分類の業種。オンライン申請の「特定技能所属機関 (4)業種 主たる業種」にそのまま出ます。
            {!form.main_industry && suggestedMainIndustry(form.industry)
              ? `この分野は通常「${suggestedMainIndustry(form.industry)}」です。`
              : ""}
          </span>
        </label>
      )}
      {/* 業務区分。分野が決まっていれば必ず出す（分野の表記が一覧に無くて区分が引けないときは自由入力） */}
      {form.industry &&
        (locks.top("business_category") ? (
          <StaticValue label="業務区分" value={form.business_category} />
        ) : (
          <BusinessCategoryField
            industry={form.industry}
            value={form.business_category}
            onChange={(v) => set("business_category", v)}
          />
        ))}
      {/* 農業の会社は「農業特定技能加入通知書」を添付する（申請準備でも表示・印刷できる） */}
      {isAgricultureIndustry(form.industry) && (
        <div className="flex flex-col gap-1 sm:col-span-2">
          <span className="text-xs font-bold text-muted">{ORG_FILE_KIND_AGRI_NOTICE}</span>
          {orgId ? (
            <OrgFileAttachments
              orgId={orgId}
              kind={ORG_FILE_KIND_AGRI_NOTICE}
              addLabel={`${ORG_FILE_KIND_AGRI_NOTICE}を追加（画像・PDF）`}
            />
          ) : (
            <p className={HINT_CLASS}>
              {ORG_FILE_KIND_AGRI_NOTICE}は、会社・機関を登録したあとに編集画面から添付できます。
            </p>
          )}
        </div>
      )}
      {/* 在留資格変更許可申請書に毎回付ける別紙（申請準備の提出書類一覧表の3番に出て、まとめた PDF にも入る） */}
      <div className="flex flex-col gap-1 sm:col-span-2">
        <span className="text-xs font-bold text-muted">{ORG_FILE_KIND_CHANGE_APP_ANNEX}</span>
        {orgId ? (
          <>
            <OrgFileAttachments
              orgId={orgId}
              kind={ORG_FILE_KIND_CHANGE_APP_ANNEX}
              addLabel={`${ORG_FILE_KIND_CHANGE_APP_ANNEX}を追加（画像・PDF）`}
            />
            <p className={HINT_CLASS}>
              この会社の在留資格変更の申請で、申請書に添える別紙です。申請準備の「添付した書類をまとめて PDF でダウンロード」で、申請書のすぐ後に入ります（いちばん新しい日に添付した分）。
            </p>
          </>
        ) : (
          <p className={HINT_CLASS}>
            {ORG_FILE_KIND_CHANGE_APP_ANNEX}は、会社・機関を登録したあとに編集画面から添付できます。
          </p>
        )}
      </div>
      {/* 郵便番号は住所のテープ印刷（〒の行）に使う。空なら住所印刷の画面で住所から自動で探せる */}
      {locks.top("postal_code") ? (
        <StaticValue label="郵便番号" value={formatPostal(form.postal_code)} />
      ) : (
        <label className="flex flex-col gap-1">
          <span className="text-xs font-bold text-muted">郵便番号</span>
          <input
            value={form.postal_code ?? ""}
            onChange={(e) => set("postal_code", e.target.value.replace(/[^0-9０-９-－−]/g, ""))}
            inputMode="numeric"
            placeholder="861-8041"
            className={INPUT_CLASS}
          />
          <span className={HINT_CLASS}>空のままでも、住所印刷の画面で住所から自動で探せます。</span>
        </label>
      )}
      <div className="sm:col-span-2">
        {locks.top("address") ? (
          <StaticValue label="所在地" value={form.address} />
        ) : (
          <label className="flex flex-col gap-1">
            <span className="text-xs font-bold text-muted">所在地</span>
            <input
              value={form.address}
              onChange={(e) => set("address", e.target.value)}
              className={INPUT_CLASS}
            />
            <span className={HINT_CLASS}>
              法人で支店などがある場合は本店の所在地を記載してください。
              個人事業主の場合は事業主の免許証の住所を記載してください。
            </span>
          </label>
        )}
      </div>
      {locks.top("contact") ? (
        <StaticValue label="電話番号・連絡先" value={form.contact} />
      ) : (
        <label className="flex flex-col gap-1">
          <span className="text-xs font-bold text-muted">電話番号・連絡先</span>
          <input
            value={form.contact}
            onChange={(e) => set("contact", e.target.value)}
            placeholder="電話番号など"
            className={INPUT_CLASS}
          />
          <span className={HINT_CLASS}>
            入管から連絡が来ても対応できる連絡先を記載してください。
          </span>
        </label>
      )}
      <IntakeField
        label="FAX"
        value={intake.fax}
        onChange={(v) => setIntake({ fax: v })}
        locked={locks.intake("fax")}
      />
      <IntakeField
        label="Email"
        value={intake.email}
        onChange={(v) => setIntake({ email: v })}
        locked={locks.intake("email")}
      />
      <IntakeField
        label="定期報告書・随時報告書の担当者名"
        value={intake.report_staff}
        onChange={(v) => setIntake({ report_staff: v })}
        placeholder="例: 井上　有基"
        hint="随時報告書の様式（3-1-2号・3-4号・3-1-1号）の届出機関担当者欄に自動転記されます。"
        locked={locks.intake("report_staff")}
      />
    </div>
  );

  return (
    <>
      <OrgTabPanel tab="support">
      {/* この機関の支援責任者・支援担当者（複数可）。外国人詳細・申請一覧・ダッシュボードに表示され、
          申請一覧では担当者での絞り込みに使う。令和9年4月1日施行の省令改正に対応 */}
      <div className="flex flex-col gap-2.5 rounded-xl border border-border p-3">
        <IntakeSelect
          label="支援委託の状況"
          value={intake.support_contract_status}
          onChange={(v) => setIntake({ support_contract_status: v })}
          options={[...SUPPORT_CONTRACT_STATUSES]}
          hint="「支援委託中」「特定技能1号の許可後に支援委託開始」を選ぶと、委託を受けている機関として数えます（支援責任者1人当たり10機関未満）。見積書を出しただけで委託に至らなかった会社は「見積書のみで終了（委託に至らず）」にしてください（委託の数には入りません）。所属機関の一覧からも切り替えられます。"
          locked={locks.intake("support_contract_status")}
        />
        <p className="text-xs leading-relaxed text-muted">
          支援責任者・支援担当者は、支援業務を行う事務所ごとに常勤の役員又は職員からそれぞれ1名以上選任します（兼務可）。
          <strong>「支援体制（従業員）」でその役割にしている在籍者だけが候補に出ます。</strong>
          候補に出ない場合は、先に従業員側で役割をチェックしてください。
        </p>
        <IntakeNameMulti
          label="この機関の支援責任者（複数選択可）"
          value={intake.support_managers}
          onChange={(v) => setIntake({ support_managers: v })}
          options={supportNameOptions(managerNames, intake.support_managers)}
          hint="支援計画の作成・実施を統括する責任者。外国人詳細・申請一覧・ダッシュボードに表示されます。"
          locked={locks.intake("support_managers")}
        />
        <IntakeNameMulti
          label="この機関の支援担当者（複数選択可）"
          value={intake.support_staff}
          onChange={(v) => setIntake({ support_staff: v })}
          options={supportNameOptions(staffNames, intake.support_staff)}
          hint="実際に支援業務を行う担当者。支援責任者との兼任も可（両方で同じ人を選ぶと「兼任」と表示されます）。"
          locked={locks.intake("support_staff")}
        />
        {dualNames.length > 0 && (
          <p className="text-xs font-bold text-brand">兼任: {dualNames.join("・")}</p>
        )}
      </div>
      </OrgTabPanel>
      <OrgTabPanel tab="company">
      {locks.top("corporate_no") ? (
        <StaticValue label="法人番号" value={form.corporate_no} />
      ) : (
        <label className="flex flex-col gap-1">
          <span className="text-xs font-bold text-muted">法人番号（13桁・法人でない場合は空欄）</span>
          <input
            value={form.corporate_no}
            onChange={(e) => set("corporate_no", e.target.value)}
            placeholder="1234567890123"
            inputMode="numeric"
            maxLength={13}
            className={INPUT_CLASS}
          />
        </label>
      )}
      {locks.top("note") ? (
        <StaticValue label="備考" value={form.note} />
      ) : (
        <label className="flex flex-col gap-1">
          <span className="text-xs font-bold text-muted">備考</span>
          <input
            value={form.note}
            onChange={(e) => set("note", e.target.value)}
            className={INPUT_CLASS}
          />
        </label>
      )}
      </OrgTabPanel>

      <IntakeSection
        intake={intake}
        setIntake={setIntake}
        companyAddress={form.address}
        companyName={form.name}
        // 「上の電話番号・FAX」は連絡先とFAXを合わせたもの
        companyContact={[
          form.contact.trim() && `TEL ${form.contact.trim()}`,
          intake.fax.trim() && `FAX ${intake.fax.trim()}`,
        ]
          .filter(Boolean)
          .join(" / ")}
        orgId={orgId}
        locks={locks}
        companyFields={companyFields}
      />
    </>
  );
}

// 登録支援機関への申込書の内容。折りたたまず最初から全項目を表示する
function IntakeSection({
  intake,
  setIntake,
  companyAddress,
  companyName,
  companyContact,
  orgId,
  locks,
  companyFields,
}: {
  intake: OrganizationIntake;
  setIntake: (patch: Partial<OrganizationIntake>) => void;
  // 「同上」で入れる元になる、会社の所在地と電話番号・FAX
  companyAddress: string;
  companyName: string; // 就業の場所の事業所名に入れる会社名
  companyContact: string;
  orgId: string | null; // 見積書の添付に使う（新規登録時は保存後に添付可）
  locks: FieldLocks;
  companyFields?: React.ReactNode; // 会社の基本情報（名称・業種・所在地など。ここにまとめて表示）
}) {
  // 資本金・決算月は法人だけの欄。個人事業主のときは入力させない
  const isSoleProprietor = intake.fiscal_kind === "個人事業主";

  // 決算情報の期の並び（画面の表示だけ。保存されている順番は変えない）。既定は新しい期が上
  const [finOrder, setFinOrder] = useState<"desc" | "asc">("desc");
  const finIndices = sortedFinancialIndices(intake.financials, intake.fiscal_kind, finOrder);

  const setFinancial = (i: number, patch: Partial<OrgFinancialYear>) =>
    setIntake({
      financials: intake.financials.map((row, idx) => (idx === i ? { ...row, ...patch } : row)),
    });
  const setStaff = (i: number, patch: Partial<OrgJapaneseStaff>) =>
    setIntake({
      japanese_staff: intake.japanese_staff.map((row, idx) =>
        idx === i ? { ...row, ...patch } : row,
      ),
    });
  const setOfficer = (i: number, patch: Partial<OrgOfficer>) =>
    setIntake({
      officers: intake.officers.map((row, idx) => (idx === i ? { ...row, ...patch } : row)),
    });
  const setLodging = (i: number, patch: Partial<OrgLodging>) =>
    setIntake({
      lodgings: intake.lodgings.map((row, idx) => (idx === i ? { ...row, ...patch } : row)),
    });
  // 自己所有物件の費用・耐用年数・最大入居人数を入れたら、1人あたりの家賃の目安を
  // 「家賃（1人あたり）」に自動で入れる。手で別の金額に直してあれば上書きしない
  // （家賃が空か、前回の目安と同じ＝自動で入れた値のときだけ更新する）
  const setOwnedLodging = (i: number, patch: Partial<OrgLodging>) => {
    const before = intake.lodgings[i];
    const after = { ...before, ...patch };
    const prevEstimate = ownedRentPerPerson(before);
    const nextEstimate = ownedRentPerPerson(after);
    const rentNow = parseAmount(before.rent);
    const autoFilled = rentNow == null || (prevEstimate != null && rentNow === prevEstimate);
    if (nextEstimate != null && autoFilled && !locks.lodging(i, "rent")) {
      setLodging(i, { ...patch, rent: formatAmountInput(String(nextEstimate)) });
    } else {
      setLodging(i, patch);
    }
  };
  // 常勤職員数は年1回更新するため、入力したらその日の日付を最終更新日として記録する
  const setStaffCount = (patch: Partial<OrganizationIntake>) =>
    setIntake({ ...patch, staff_updated_on: todayStr() });

  return (
    <div className="rounded-xl border border-border">
      <p className="px-3 pt-3 text-sm font-bold">申込書の情報（登録支援機関への申込書）</p>
      <div className="flex flex-col gap-2.5 p-3">
        <OrgTabPanel tab="company">
        <p className={GROUP_CLASS}>会社の情報</p>
        {companyFields}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <IntakeSelect
            label="資料のやりとり方法"
            value={intake.contact_method}
            onChange={(v) => setIntake({ contact_method: v })}
            options={["FAX", "グループLINE", "email"]}
            locked={locks.intake("contact_method")}
          />
          <IntakeSelect
            label="会社に渡す外国人資料のやりとり方法"
            value={intake.handover_method}
            onChange={(v) => setIntake({ handover_method: v })}
            options={[...HANDOVER_METHODS]}
            hint="外国人の資料（入社書類など）を会社へ紙で渡すか、mailで送るかを選びます。"
            locked={locks.intake("handover_method")}
          />
          <IntakeSelect
            label="保険（事業所としての適用内容）"
            value={intake.health_insurance}
            onChange={(v) => setIntake({ health_insurance: v })}
            options={["国民健康保険", "社会保険", "その他"]}
            locked={locks.intake("health_insurance")}
          />
          <IntakeSelect
            label="特定技能総合保険の負担"
            value={intake.ssw_insurance_burden}
            onChange={(v) => setIntake({ ssw_insurance_burden: v })}
            options={["会社負担", "外国人負担"]}
            hint="外国人詳細の「特定技能総合保険」欄の表示が切り替わります。外国人負担の場合は、本人が自己負担加入を希望したときだけリンク先と有効期限を表示します。"
            locked={locks.intake("ssw_insurance_burden")}
          />
          <IntakeSelect
            label="年金（事業所としての適用内容）"
            value={intake.pension}
            onChange={(v) => setIntake({ pension: v })}
            options={["国民年金", "厚生年金"]}
            locked={locks.intake("pension")}
          />
          <IntakeSelect
            label="給与支払い方法"
            value={intake.pay_method}
            onChange={(v) => setIntake({ pay_method: v })}
            options={["通貨払い", "口座振込"]}
            hint="賃金（1-6号別紙）の入力画面に表示されます。"
            locked={locks.intake("pay_method")}
          />
          <IntakeSelect
            label="給与の形態（月給制／時給制）"
            value={intake.pay_system ?? ""}
            onChange={(v) => setIntake({ pay_system: v })}
            options={["月給制", "時給制"]}
            hint="申請準備の「所属機関への採用条件の確認」で、時給と月給のどちらを聞くかに使います。"
            locked={locks.intake("pay_system")}
          />
        </div>
        {/* 新人（新規採用）の時給と社宅・寮の費用の決まり。申請準備の「所属機関への採用条件の確認」の文章に入る */}
        <NewHireRulesField
          wages={intake.new_hire_wages ?? []}
          housing={intake.new_hire_housing ?? ""}
          paySystem={intake.pay_system ?? ""}
          onChange={setIntake}
          locks={locks}
        />
        {/* 会社の所在地・連絡先と同じことが多いので、「同上」を押せば入力しなくてよい */}
        <SameAsAboveField
          label="作業する住所（会社の住所と別の場合）"
          value={intake.work_address}
          onChange={(v) =>
            setIntake({
              work_address: v,
              job_workplaces: followWorkSite(
                intake.job_workplaces,
                { address: intake.work_address, contact: intake.work_contact },
                { address: v, contact: intake.work_contact },
                companyName,
              ),
            })
          }
          sameAsLabel="上の所在地と同じ（同上）"
          sameValue={companyAddress}
          sameHint="所在地が未登録です。先に上の「所在地」を入れてください。"
          placeholder="〒　住所"
          locked={locks.intake("work_address")}
        />
        <SameAsAboveField
          label="作業する住所のTEL・FAX"
          value={intake.work_contact}
          onChange={(v) =>
            setIntake({
              work_contact: v,
              job_workplaces: followWorkSite(
                intake.job_workplaces,
                { address: intake.work_address, contact: intake.work_contact },
                { address: intake.work_address, contact: v },
                companyName,
              ),
            })
          }
          sameAsLabel="上の電話番号・FAXと同じ（同上）"
          sameValue={companyContact}
          sameHint="電話番号・FAXが未登録です。先に上の欄を入れてください。"
          locked={locks.intake("work_contact")}
        />
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <IntakeField
            label="代表者フリガナ"
            value={intake.rep_kana}
            onChange={(v) => setIntake({ rep_kana: v })}
            locked={locks.intake("rep_kana")}
          />
          <IntakeField
            label="代表者役職・氏名"
            value={intake.rep_name}
            onChange={(v) => setIntake({ rep_name: v })}
            placeholder="例: 代表取締役 ◯◯ ◯◯"
            locked={locks.intake("rep_name")}
          />
          {/* 英字の名称・代表者（雇用契約書などの外国語版のひな形に置ける） */}
          <IntakeField
            label="会社の名称（英字）"
            value={intake.name_en ?? ""}
            onChange={(v) => setIntake({ name_en: v })}
            placeholder="例: Sample Farm Co., Ltd."
            locked={locks.intake("name_en")}
          />
          <IntakeField
            label="代表者の役職（英字）"
            value={intake.rep_title_en ?? ""}
            onChange={(v) => setIntake({ rep_title_en: v })}
            placeholder="例: President / Representative Director"
            locked={locks.intake("rep_title_en")}
          />
          <IntakeField
            label="代表者の氏名（英字）"
            value={intake.rep_name_en ?? ""}
            onChange={(v) => setIntake({ rep_name_en: v })}
            placeholder="例: Taro Yamada"
            locked={locks.intake("rep_name_en")}
          />
          {/* 資本金・決算月は法人だけの欄。個人事業主のときは入力しない */}
          {isSoleProprietor ? (
            <NotForSoleProprietor label="資本金（法人）" />
          ) : (
            <IntakeField
              label="資本金（法人）"
              value={formatAmountInput(intake.capital)}
              onChange={(v) => setIntake({ capital: formatAmountInput(v) })}
              placeholder="例: 3,000,000円"
              locked={locks.intake("capital")}
            />
          )}
          {isSoleProprietor ? (
            <NotForSoleProprietor label="決算月（法人）" />
          ) : (
            <IntakeField
              label="決算月（法人）"
              value={intake.fiscal_month}
              onChange={(v) => setIntake({ fiscal_month: v })}
              placeholder="例: 3月"
              locked={locks.intake("fiscal_month")}
            />
          )}
        </div>
        </OrgTabPanel>

        <OrgTabPanel tab="support">
        <p className={GROUP_CLASS}>
          常勤職員数（専従者も含む）
          <span className="ml-2 font-medium text-muted">
            {intake.staff_updated_on
              ? `最終更新: ${intake.staff_updated_on}`
              : "未更新（入力すると日付が記録されます）"}
          </span>
        </p>
        <p className={HINT_CLASS}>年に1回情報を更新してください。入力するとその日の日付が自動で記録されます。</p>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
          <IntakeField
            label="日本人"
            value={intake.staff_japanese}
            onChange={(v) => setStaffCount({ staff_japanese: v })}
            locked={locks.intake("staff_japanese")}
          />
          <IntakeField
            label="技能実習生"
            value={intake.staff_trainee}
            onChange={(v) => setStaffCount({ staff_trainee: v })}
            locked={locks.intake("staff_trainee")}
          />
          <IntakeField
            label="特定技能1号"
            value={intake.staff_ssw1}
            onChange={(v) => setStaffCount({ staff_ssw1: v })}
            locked={locks.intake("staff_ssw1")}
          />
          <IntakeField
            label="特定技能2号"
            value={intake.staff_ssw2}
            onChange={(v) => setStaffCount({ staff_ssw2: v })}
            locked={locks.intake("staff_ssw2")}
          />
          <IntakeField
            label="特定活動"
            value={intake.staff_katsudo}
            onChange={(v) => setStaffCount({ staff_katsudo: v })}
            locked={locks.intake("staff_katsudo")}
          />
        </div>
        </OrgTabPanel>

        <OrgTabPanel tab="money">
        <p className={GROUP_CLASS}>決算情報（年月が経過したら行を追加）</p>
        <p className={HINT_CLASS}>
          個人事業主は、売上高＝青色決算書の「売上（収入）金額」、経常損益＝「所得金額」、
          純資産＝貸借対照表の「元入金」を記入してください（純損益は記載不要）。
        </p>
        {locks.intake("fiscal_kind") ? (
          <p className="text-xs font-bold">
            <span className="text-muted">区分: </span>
            {intake.fiscal_kind}
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-4">
            <span className="text-[11px] font-bold text-muted">区分:</span>
            {["個人事業主", "法人"].map((k) => (
              <label key={k} className="flex items-center gap-1.5 text-xs font-bold">
                <input
                  type="radio"
                  name="fiscal-kind"
                  checked={intake.fiscal_kind === k}
                  onChange={() => setIntake({ fiscal_kind: k })}
                  className="h-4 w-4"
                />
                {k}
              </label>
            ))}
          </div>
        )}
        {intake.financials.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-muted">期の並び:</span>
            {(
              [
                ["desc", "新しい期が上（降順）"],
                ["asc", "古い期が上（昇順）"],
              ] as const
            ).map(([v, label]) => (
              <button
                key={v}
                type="button"
                onClick={() => setFinOrder(v)}
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                  finOrder === v ? "border-brand bg-brand text-brand-foreground" : "border-border bg-surface text-brand"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {finIndices.map((i) => ({ row: intake.financials[i], i })).map(({ row, i }) => (
          <div key={i} className="rounded-xl border border-border p-2.5">
            {/* 期の表記: 個人事業主は「令和◯年分売上情報」、法人は「◯期分（令和◯年◯月分〜令和◯年◯月分）」 */}
            {intake.fiscal_kind === "法人" ? (
              <div className="mb-1.5 flex flex-wrap items-center gap-1.5 text-xs font-bold">
                <InlineNum
                  value={row.term}
                  onChange={(v) => setFinancial(i, { term: v })}
                  placeholder="12"
                  widthClass="w-14"
                  locked={locks.fin(i, "term")}
                />
                期分（令和
                <InlineNum
                  value={row.period_from}
                  onChange={(v) => setFinancial(i, { period_from: v })}
                  placeholder="7年4月"
                  widthClass="w-20"
                  locked={locks.fin(i, "period_from")}
                />
                分〜令和
                <InlineNum
                  value={row.period_to}
                  onChange={(v) => setFinancial(i, { period_to: v })}
                  placeholder="8年3月"
                  widthClass="w-20"
                  locked={locks.fin(i, "period_to")}
                />
                分）
              </div>
            ) : (
              <div className="mb-1.5 flex items-center gap-1.5 text-xs font-bold">
                令和
                <InlineNum
                  value={row.year}
                  onChange={(v) => setFinancial(i, { year: v })}
                  placeholder="7"
                  widthClass="w-14"
                  locked={locks.fin(i, "year")}
                />
                年分売上情報
              </div>
            )}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <IntakeField
                label="売上高"
                value={row.sales}
                onChange={(v) => setFinancial(i, { sales: v })}
                locked={locks.fin(i, "sales")}
              />
              <IntakeField
                label="経常損益"
                value={row.ordinary}
                onChange={(v) => setFinancial(i, { ordinary: v })}
                locked={locks.fin(i, "ordinary")}
              />
              {/* 純損益は個人事業主では記載不要のため、選択中は記入できないようにする */}
              {intake.fiscal_kind === "個人事業主" ? (
                <div className="flex flex-col gap-1">
                  <span className="text-xs font-bold text-muted">純損益</span>
                  <p className="flex min-h-[44px] items-center rounded-xl bg-border/30 px-3 text-[11px] leading-tight text-muted">
                    個人事業主は記入不要
                  </p>
                </div>
              ) : (
                <IntakeField
                  label="純損益"
                  value={row.net}
                  onChange={(v) => setFinancial(i, { net: v })}
                  locked={locks.fin(i, "net")}
                />
              )}
              {intake.fiscal_kind === "個人事業主" && row.no_bs ? (
                <div className="flex flex-col gap-1">
                  <span className="text-xs font-bold text-muted">純資産</span>
                  <p className="flex min-h-[44px] items-center rounded-xl bg-border/30 px-3 text-[11px] leading-tight text-muted">
                    貸借対照表なし（評価書が必要）
                  </p>
                </div>
              ) : (
                <IntakeField
                  label="純資産"
                  value={row.assets}
                  onChange={(v) => setFinancial(i, { assets: v })}
                  locked={locks.fin(i, "assets")}
                />
              )}
            </div>
            {/* 個人事業主で貸借対照表が無い（青色申告特別控除が10万円・白色申告）年は、純資産（元入金）が書けない。
                税理士等による企業評価の書面が要るので、定期報告書の証明書リストに自動で足す */}
            {intake.fiscal_kind === "個人事業主" && (
              <label className="mt-1.5 flex items-center gap-1.5 text-[11px] font-bold">
                <input
                  type="checkbox"
                  checked={!!row.no_bs}
                  disabled={locks.detail}
                  onChange={(e) => setFinancial(i, { no_bs: e.target.checked })}
                  className="h-4 w-4"
                />
                貸借対照表なし（青色申告特別控除が10万円・白色申告など）
                <span className="font-normal text-muted">… 税理士等による評価書が必要になります</span>
              </label>
            )}
            {!locks.detail && intake.financials.length > 1 && (
              <button
                type="button"
                onClick={() =>
                  setIntake({ financials: intake.financials.filter((_, idx) => idx !== i) })
                }
                className="mt-1.5 text-[11px] font-bold text-seal"
              >
                この期を削除
              </button>
            )}
          </div>
        ))}
        <button
          type="button"
          onClick={() => setIntake({ financials: [...intake.financials, emptyFinancialYear()] })}
          className="self-start text-xs font-bold text-brand"
        >
          ＋ 期を追加
        </button>

        <IntakeYen
          label="毎月の支援代（1人あたり月額）"
          value={intake.support_fee}
          onChange={(v) => setIntake({ support_fee: v })}
          hint="数字だけを入力してください（例: 20000）。在留カード受領後の売上登録・退職時の日割り計算に使います。"
          locked={locks.intake("support_fee")}
        />
        <label className="flex flex-col gap-1">
          <span className="text-xs font-bold text-muted">よく使う紹介手数料（円・いくつでも）</span>
          <input
            value={intake.referral_fees ?? ""}
            onChange={(e) => setIntake({ referral_fees: e.target.value })}
            placeholder="例: 300000、250000"
            className={INPUT_CLASS}
          />
          <span className={HINT_CLASS}>
            「、」で区切って複数入れられます。申請準備で参考様式第1-16号（雇用の経緯に係る説明書）を作るとき、今回の手数料をボタンで選べます。
          </span>
        </label>
        {locks.intake("posting_note") ? (
          <StaticValue
            label="求人で必須としている他条件（求人情報の画面で注意喚起として表示されます）"
            value={intake.posting_note}
          />
        ) : (
          <label className="flex flex-col gap-1">
            <span className="text-xs font-bold text-muted">
              求人で必須としている他条件（求人情報の画面で注意喚起として表示されます）
            </span>
            <textarea
              value={intake.posting_note}
              onChange={(e) => setIntake({ posting_note: e.target.value })}
              rows={2}
              placeholder="例: 普通自動車免許必須・寮なし など"
              className={`${INPUT_CLASS} min-h-[60px] py-2 leading-relaxed`}
            />
          </label>
        )}
        </OrgTabPanel>

        <OrgTabPanel tab="work">
        <p className={GROUP_CLASS}>求人票に記載する内容（雇用条件書の順番）</p>
        <p className={HINT_CLASS}>
          この会社の求人を登録するときに、求人票の欄へ自動で反映されます（毎回同じ値を入れ直さなくて済みます）。雇用条件書と同じ順番で並べています。
        </p>

        <p className={SUB_CLASS}>1. 就業の場所</p>
        <p className={HINT_CLASS}>
          上の「作業する住所」「作業する住所のTEL・FAX」を1行目に自動で入れます（1行目を別の内容に書き換えた場合は上書きしません）。
        </p>
        <WorkplaceRows
          rows={intake.job_workplaces}
          onChange={(rows) => setIntake({ job_workplaces: rows })}
          addLabel="＋ 就業の場所を追加"
          minRows={1}
        />
        <ToggleRow
          label="変更の可能性"
          value={intake.job_workplace_change}
          options={["有", "無"]}
          onChange={(v) => setIntake({ job_workplace_change: v, job_workplace_changes: v === "有" && intake.job_workplace_changes.length === 0 ? [emptyWorkplace()] : intake.job_workplace_changes })}
        />
        {intake.job_workplace_change === "有" && (
          <WorkplaceRows
            label="変更先の事業所"
            rows={intake.job_workplace_changes}
            onChange={(rows) => setIntake({ job_workplace_changes: rows })}
            addLabel="＋ 変更先の事業所を追加"
            minRows={1}
          />
        )}
        {canPrintWorkplaceList(intake) &&
          (orgId ? (
            <a
              href={`/organizations/${orgId}/workplaces/print`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 self-start rounded-lg border border-brand px-3 py-1.5 text-xs font-bold text-brand"
            >
              <Printer size={13} />
              就業場所の一覧表を印刷（A4縦・PDF保存）
            </a>
          ) : null)}
        {canPrintWorkplaceList(intake) &&
          (orgId ? (
            <p className={HINT_CLASS}>一覧表は保存済みの内容で作ります。事業所を直したときは、先に保存してから開いてください。</p>
          ) : (
            <p className={HINT_CLASS}>就業場所の一覧表（A4）は、会社・機関を登録したあとに印刷できます。</p>
          ))}

        <p className={SUB_CLASS}>2. 始業・終業の時刻、休憩時間</p>
        <WorkTimeRow
          start={intake.job_work_start}
          end={intake.job_work_end}
          breakMinutes={intake.job_break_minutes}
          onChange={(p) =>
            setIntake({
              ...(p.start !== undefined ? { job_work_start: p.start } : {}),
              ...(p.end !== undefined ? { job_work_end: p.end } : {}),
              ...(p.breakMinutes !== undefined ? { job_break_minutes: p.breakMinutes } : {}),
            })
          }
        />
        {locks.intake("flex_hours_kind") ? (
          <StaticValue label="変形労働時間制" value={intake.flex_hours_kind} />
        ) : (
          <label className="flex flex-col gap-1">
            <span className="text-xs font-bold text-muted">
              変形労働時間制（求人票へ自動反映されます）
            </span>
            <select
              value={intake.flex_hours_kind}
              onChange={(e) => setIntake({ flex_hours_kind: e.target.value })}
              className={INPUT_CLASS}
            >
              <option value="">—</option>
              <option value="なし">なし</option>
              <option value="1ヶ月単位">1ヶ月単位</option>
              <option value="1年単位">1年単位</option>
            </select>
          </label>
        )}
        {/* 書類の添付は1年単位の変形労働時間制をとっている会社だけ */}
        {intake.flex_hours_kind === "1年単位" && (
          <>
            <p className={HINT_CLASS}>
              1年単位の変形労働時間制の会社は、年間カレンダーと労使協定書を添付してください。書類は開始日から1年間有効です。求人票の入力画面から確認できます。
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              {locks.intake("flex_docs_start") ? (
                <StaticValue label="書類の有効期間の開始日" value={intake.flex_docs_start} />
              ) : (
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-bold text-muted">書類の有効期間の開始日</span>
                  <input
                    type="date"
                    value={intake.flex_docs_start}
                    onChange={(e) => setIntake({ flex_docs_start: e.target.value })}
                    className={INPUT_CLASS}
                  />
                </label>
              )}
              <div className="flex flex-col gap-1">
                <span className="text-xs font-bold text-muted">有効期限（開始日から1年間）</span>
                {(() => {
                  const until = flexDocsValidUntil(intake.flex_docs_start);
                  const expired = until !== "" && until < todayStr();
                  return (
                    <p
                      className={`flex min-h-[44px] items-center rounded-xl px-3 text-sm font-bold ${
                        expired ? "bg-seal/10 text-seal" : "bg-border/30"
                      }`}
                    >
                      {until
                        ? `${until} まで${expired ? "（期限切れ・新しい書類を添付してください）" : ""}`
                        : "開始日を入力すると自動で入ります"}
                    </p>
                  );
                })()}
              </div>
            </div>
            {/* 有効期限の2か月前からお知らせを出し、新しい書類の作成ツールへ案内する */}
            {(() => {
              const alert = flexDocsAlert(intake.flex_docs_start, todayStr());
              if (!alert) return null;
              const expired = alert.kind === "expired";
              return (
                <div
                  className={`rounded-xl p-3 text-xs leading-relaxed ${
                    expired
                      ? "bg-seal/10 text-seal"
                      : "bg-status-notice-bg text-status-notice-fg"
                  }`}
                >
                  <p className="font-bold">
                    {expired
                      ? `年間カレンダー・労使協定書の有効期限（${alert.until}）が切れています。`
                      : `年間カレンダー・労使協定書の有効期限（${alert.until}）まで2か月を切りました。`}
                  </p>
                  <p className="mt-1">
                    新しい年間カレンダーと労使協定書を作成して下に添付し、
                    「書類の有効期間の開始日」を新しい開始日に直してください。
                  </p>
                  <a
                    href="https://kyu-yo-keisan.vercel.app/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1.5 inline-flex items-center gap-1 rounded-lg border border-current bg-surface px-3 py-1.5 font-bold"
                  >
                    給与計算ツールで年間カレンダー・労使協定書を作成する →
                  </a>
                </div>
              );
            })()}
            {orgId ? (
              <>
                <OrgFileAttachments
                  orgId={orgId}
                  kind={ORG_FILE_KIND_YEAR_CALENDAR}
                  addLabel="年間カレンダーを追加（画像・PDF）"
                />
                <OrgFileAttachments
                  orgId={orgId}
                  kind={ORG_FILE_KIND_LABOR_AGREEMENT}
                  addLabel="労使協定書を追加（画像・PDF）"
                />
              </>
            ) : (
              <p className={HINT_CLASS}>
                年間カレンダー・労使協定書は、会社・機関を登録したあとに編集画面から添付できます。
              </p>
            )}
          </>
        )}

        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={intake.job_shift}
            onChange={(e) =>
              setIntake({
                job_shift: e.target.checked,
                job_shifts: e.target.checked && intake.job_shifts.length === 0 ? [emptyShift()] : intake.job_shifts,
              })
            }
            className="h-4 w-4"
          />
          交代制
        </label>
        {intake.job_shift && (
          <div className="flex flex-col gap-2 rounded-xl border border-border p-2.5">
            <p className="text-xs font-bold">交代制の勤務時間の組み合わせ</p>
            {intake.job_shifts.map((sh, i) => (
              <div key={i} className="flex items-end gap-2">
                <div className="min-w-0 flex-1">
                  <WorkTimeRow
                    label={`勤務${i + 1}`}
                    start={sh.start}
                    end={sh.end}
                    breakMinutes={sh.break_minutes}
                    onChange={(p) =>
                      setIntake({
                        job_shifts: intake.job_shifts.map((x, j) =>
                          j === i
                            ? {
                                start: p.start ?? x.start,
                                end: p.end ?? x.end,
                                break_minutes: p.breakMinutes ?? x.break_minutes,
                              }
                            : x,
                        ),
                      })
                    }
                  />
                </div>
                {intake.job_shifts.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setIntake({ job_shifts: intake.job_shifts.filter((_, j) => j !== i) })}
                    aria-label="この勤務時間を削除"
                    className="mb-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border text-seal"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            ))}
            <button
              type="button"
              onClick={() => setIntake({ job_shifts: [...intake.job_shifts, emptyShift()] })}
              className="self-start text-xs font-bold text-brand"
            >
              ＋ 勤務時間を追加
            </button>
          </div>
        )}

        <p className={SUB_CLASS}>3. 所定労働時間数（週・月・年間）</p>
        {/* 月平均を入れると年間が自動で入る（月平均×12＝年間）。年間は手で直せて、直した値はそのまま保存する
            （月平均を入れ直しても、手で直した年間は上書きしない） */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {/* 申請書（所属機関等作成用）の「所定労働時間（週平均）」にそのまま使う */}
          <IntakeField
            label="週平均所定労働時間数"
            value={intake.posting_weekly_hours}
            onChange={(v) => setIntake({ posting_weekly_hours: v })}
            placeholder="例: 40"
            hint={(() => {
              const w = weeklyHoursText(intake);
              return w.auto
                ? `申請書の所定労働時間（週平均）に使います。空のままなら年間 ÷ 52 ＝ ${w.value}時間 として自動で出します。`
                : "申請書の所定労働時間（週平均）に使います。空なら年間所定労働時間 ÷ 52 で自動計算します。";
            })()}
            locked={locks.intake("posting_weekly_hours")}
          />
          {/* 「173時間20分」の形で入れても小数（173.3）に自動で直して計算に使う */}
          <IntakeField
            label="月平均所定労働時間数"
            value={intake.posting_monthly_hours}
            onChange={(v) => {
              const n = parseHoursMinutes(v);
              // 年間が空か、いまの月平均から自動で入れた値のままなら、新しい月平均から入れ直す。
              // 手で直した年間（月平均×12 と違う値）はそのまま残す
              const annual = intake.posting_annual_hours.trim();
              const annualIsAuto = !annual || annual === annualFromMonthly(intake.posting_monthly_hours);
              setIntake({
                posting_monthly_hours: v,
                posting_annual_hours:
                  n != null && annualIsAuto ? String(Math.round(n * 12 * 10) / 10) : intake.posting_annual_hours,
              });
            }}
            placeholder="例: 173時間20分／173.3"
            hint={(() => {
              const n = parseHoursMinutes(intake.posting_monthly_hours);
              if (n == null) return "「173時間20分」「173:20」「173.3」のどの形でも入力できます。";
              return `＝ ${formatHoursDecimal(n)}時間（年間が空なら ${Math.round(n * 12 * 10) / 10}時間 を自動で入れます）。`;
            })()}
            locked={locks.intake("posting_monthly_hours")}
          />
          <IntakeField
            label="年間所定労働時間数"
            value={intake.posting_annual_hours}
            onChange={(v) => {
              const n = parseAmount(v);
              // 年間を手で直しても月平均はそのまま（月平均が空のときだけ年間 ÷ 12 を入れる）
              setIntake({
                posting_annual_hours: v,
                posting_monthly_hours:
                  n != null && !intake.posting_monthly_hours.trim()
                    ? String(Math.round((n / 12) * 10) / 10)
                    : intake.posting_monthly_hours,
              });
            }}
            placeholder="例: 2080 / 2347.5"
            hint={(() => {
              const auto = annualFromMonthly(intake.posting_monthly_hours);
              const annual = intake.posting_annual_hours.trim();
              if (auto && annual && annual !== auto) {
                return `月平均 × 12（${auto}時間）と違う値です。手で直した ${annual}時間 を保存して、求人票の時給⇔月給換算・手取りプレビューに使います。`;
              }
              return "月平均を入れると自動で入りますが、手で直せます（直した値をそのまま保存します）。小数も入れられます（例: 2347.5）。求人票の時給⇔月給換算・手取りプレビューに使います。";
            })()}
            // 月平均から自動で入る欄なので、詳細表示でも手で直せるようにする
            locked={false}
          />
        </div>


        <p className={SUB_CLASS}>4. 所定労働日数（週・月・年）</p>
        <div className="grid grid-cols-3 gap-2.5">
          <IntakeField
            label="週（日）"
            value={intake.job_days_week}
            onChange={(v) => setIntake({ job_days_week: v })}
            placeholder="例: 5"
            locked={locks.intake("job_days_week")}
          />
          <IntakeField
            label="月（日）"
            value={intake.job_days_month}
            onChange={(v) => setIntake({ job_days_month: v })}
            placeholder="例: 21.6"
            locked={locks.intake("job_days_month")}
          />
          <IntakeField
            label="年（日）"
            value={intake.job_days_year}
            onChange={(v) => setIntake({ job_days_year: v })}
            placeholder="例: 260"
            locked={locks.intake("job_days_year")}
          />
        </div>

        <p className={SUB_CLASS}>5. 所定時間外労働</p>
        <ToggleRow
          label="所定時間外労働の有無"
          value={intake.job_overtime}
          options={["有", "無"]}
          onChange={(v) => setIntake({ job_overtime: v })}
        />

        <p className={SUB_CLASS}>6. 休日</p>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-bold text-muted">定例日</span>
            <span className="flex items-center gap-1.5 text-sm">
              毎週
              <input
                value={intake.job_holiday_weekly}
                onChange={(e) => setIntake({ job_holiday_weekly: e.target.value })}
                placeholder="例: 土・日"
                className={`${INPUT_CLASS} flex-1`}
              />
              曜日
            </span>
          </label>
          <IntakeField
            label="その他"
            value={intake.job_holiday_other}
            onChange={(v) => setIntake({ job_holiday_other: v })}
            placeholder="例: 国民の祝日、年末年始（12/29〜1/3）"
          />
        </div>
        {/* 非定例日（雇用条件書 V. 休日 2.「週・月当たり○日、その他（　）」） */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-bold text-muted">非定例日</span>
            <span className="flex items-center gap-1.5 text-sm">
              <select
                value={intake.job_holiday_irregular_unit ?? ""}
                onChange={(e) => setIntake({ job_holiday_irregular_unit: e.target.value })}
                className={`${INPUT_CLASS} w-24`}
                aria-label="非定例日の単位（週・月）"
              >
                <option value="">週・月</option>
                <option value="週">週</option>
                <option value="月">月</option>
              </select>
              当たり
              <input
                inputMode="numeric"
                value={intake.job_holiday_irregular_days ?? ""}
                onChange={(e) => setIntake({ job_holiday_irregular_days: e.target.value })}
                placeholder="例: 2"
                className={`${INPUT_CLASS} w-20`}
                aria-label="非定例日の日数"
              />
              日
            </span>
          </label>
          <IntakeField
            label="非定例日のその他"
            value={intake.job_holiday_irregular_other ?? ""}
            onChange={(v) => setIntake({ job_holiday_irregular_other: v })}
            placeholder="例: シフトにより決定"
          />
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-xs font-bold text-muted">年間合計休日日数（365日 − 年間所定労働日数）</span>
          <p className="flex min-h-[44px] items-center rounded-xl bg-border/30 px-3 text-sm font-bold">
            {(() => {
              const h = annualHolidays(intake.job_days_year);
              return h != null
                ? `${h}日（365日 − ${intake.job_days_year.trim()}日）`
                : "上の「所定労働日数（年）」を入れると自動で入ります";
            })()}
          </p>
        </div>

        <p className={SUB_CLASS}>7. 年次有給休暇</p>
        <div className="rounded-xl bg-background px-3 py-2.5 text-sm leading-relaxed">
          <p>6ヶ月継続勤務した場合 → 10日付与</p>
          <p>6ヶ月未満の年次有給休暇 → 無し</p>
        </div>

        <p className={SUB_CLASS}>8. 賃金</p>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <IntakeField
            label="賃金締切日（毎月○日）"
            value={intake.posting_pay_closing}
            onChange={(v) => setIntake({ posting_pay_closing: v })}
            placeholder="例: 10日／末日"
            locked={locks.intake("posting_pay_closing")}
          />
          <IntakeField
            label="賃金の支払日（毎月○日）"
            value={intake.posting_pay_day}
            onChange={(v) => setIntake({ posting_pay_day: v })}
            placeholder="例: 25日／翌月10日"
            locked={locks.intake("posting_pay_day")}
          />
        </div>
        <ToggleRow
          label="賃金支払方法"
          value={intake.pay_method}
          options={["口座振込", "通貨払い"]}
          onChange={(v) => setIntake({ pay_method: v })}
          hint="上の「給与支払い方法」と同じ項目です。"
        />
        <ToggleRow
          label="労使協定に基づく賃金支払時の控除"
          value={intake.job_wage_deduction}
          options={["有", "無"]}
          onChange={(v) => setIntake({ job_wage_deduction: v })}
        />

        <ToggleWithNote
          label="昇給"
          value={intake.job_raise}
          note={intake.job_raise_note}
          onChange={(v) => setIntake({ job_raise: v })}
          onNote={(v) => setIntake({ job_raise_note: v })}
          placeholder="例: 年1回（4月）、業績・勤務成績による"
        />
        <ToggleWithNote
          label="賞与"
          value={intake.job_bonus}
          note={intake.job_bonus_note}
          onChange={(v) => setIntake({ job_bonus: v })}
          onNote={(v) => setIntake({ job_bonus_note: v })}
          placeholder="例: 年2回（7月・12月）、業績による"
        />
        <ToggleWithNote
          label="退職金"
          value={intake.job_retirement_pay}
          note={intake.job_retirement_pay_note}
          onChange={(v) => setIntake({ job_retirement_pay: v })}
          onNote={(v) => setIntake({ job_retirement_pay_note: v })}
          placeholder="例: 勤続3年以上、退職金規程による"
        />
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-xs font-bold text-muted">休業手当</span>
          <span className="rounded-lg bg-background px-3 py-1.5 font-bold">有（平均賃金の60%）</span>
        </div>

        <p className={SUB_CLASS}>9. 退職</p>
        <label className="flex flex-wrap items-center gap-1.5 text-sm">
          <span className="text-xs font-bold text-muted">自己都合の場合：</span>
          <input
            value={intake.job_resign_notice_days}
            onChange={(e) => setIntake({ job_resign_notice_days: e.target.value })}
            placeholder="例: 3ヶ月"
            className="min-h-[40px] w-32 rounded-xl border border-border bg-background px-3 text-right text-sm focus:border-brand focus:outline-none"
          />
          前に社長・工場長等に届けること
        </label>

        <p className={SUB_CLASS}>10. 社会保険の加入状況・労働保険の適用状況</p>
        <div className="flex flex-wrap gap-1.5">
          {JOB_INSURANCE_OPTIONS.map((o) => {
            const on = intake.job_insurances.includes(o);
            return (
              <button
                key={o}
                type="button"
                onClick={() =>
                  setIntake({
                    job_insurances: on ? intake.job_insurances.filter((x) => x !== o) : [...intake.job_insurances, o],
                  })
                }
                className={`rounded-lg border px-3 py-1.5 text-xs font-bold ${
                  on ? "border-brand bg-brand text-brand-foreground" : "border-border bg-surface text-muted"
                }`}
              >
                {on ? "✓ " : ""}
                {o}
              </button>
            );
          })}
        </div>
        {intake.job_insurances.includes("その他") && (
          <IntakeField
            label="その他の保険"
            value={intake.job_insurance_other}
            onChange={(v) => setIntake({ job_insurance_other: v })}
            placeholder="例: 特定技能総合保険"
          />
        )}

        <p className={SUB_CLASS}>11. 就業規則を確認できる方法や場所</p>
        <IntakeField
          label="確認できる方法・場所"
          value={intake.job_rules_where}
          onChange={(v) => setIntake({ job_rules_where: v })}
          placeholder="例: 事務所の掲示板に掲示／休憩室に備え付け"
        />
        </OrgTabPanel>

        <OrgTabPanel tab="work">
        <p className={GROUP_CLASS}>1-6号別紙に記載する内容（求人票に記載するその他の内容）</p>
        <div className="grid grid-cols-2 gap-2.5">
          <IntakeField
            label="通信費（約・円）"
            value={formatAmountInput(intake.posting_comm_cost)}
            onChange={(v) => setIntake({ posting_comm_cost: formatAmountInput(v) })}
            placeholder="例: 3000／無し"
            hint="徴収しない会社は「無し」と入力してください。"
            locked={locks.intake("posting_comm_cost")}
          />
          <IntakeField
            label="水道光熱費（約・円）"
            value={formatAmountInput(intake.posting_utility_cost)}
            onChange={(v) => setIntake({ posting_utility_cost: formatAmountInput(digitsOnly(v)) })}
            placeholder="例: 8000"
            locked={locks.intake("posting_utility_cost")}
          />
          {locks.intake("posting_utility_kind") ? (
            <StaticValue label="水道光熱費の徴収" value={intake.posting_utility_kind} />
          ) : (
            <label className="flex flex-col gap-1">
              <span className="text-xs font-bold text-muted">水道光熱費の徴収</span>
              <select
                value={intake.posting_utility_kind}
                onChange={(e) => setIntake({ posting_utility_kind: e.target.value })}
                className={INPUT_CLASS}
              >
                <option value="">—</option>
                <option value="実費">実費</option>
                <option value="固定">固定</option>
              </select>
            </label>
          )}
        </div>
        <IntakeField
          label="通信費を徴収しない理由（聞いていたら記録）"
          value={intake.posting_comm_reason}
          onChange={(v) => setIntake({ posting_comm_reason: v })}
          placeholder="例: Wi-Fiは会社負担で本人契約のスマホ代のみのため など"
          locked={locks.intake("posting_comm_reason")}
        />
        {locks.intake("posting_other_conditions") ? (
          <StaticValue
            label="その他（応募条件。採用の際に必ず確認）"
            value={intake.posting_other_conditions}
          />
        ) : (
          <label className="flex flex-col gap-1">
            <span className="text-xs font-bold text-muted">
              その他（応募条件。採用の際に必ず確認）
            </span>
            <textarea
              value={intake.posting_other_conditions}
              onChange={(e) => setIntake({ posting_other_conditions: e.target.value })}
              rows={2}
              placeholder="例: タトゥー（刺青）のある人は不可 など"
              className={`${INPUT_CLASS} min-h-[60px] py-2 leading-relaxed`}
            />
            <span className={HINT_CLASS}>
              求人票の「その他（応募条件）」へ自動で反映されます。タトゥー（刺青）不可などの条件はここに登録しておくと採用の際に見落としません。
            </span>
          </label>
        )}
        </OrgTabPanel>
        <OrgTabPanel tab="docs">
        <p className={GROUP_CLASS}>見積書の添付（複数可）</p>
        {orgId ? (
          <OrgFileAttachments orgId={orgId} kind="見積書" addLabel="見積書を追加（画像・PDF）" />
        ) : (
          <p className={HINT_CLASS}>見積書は、会社・機関を登録したあとに編集画面から添付できます。</p>
        )}
        </OrgTabPanel>

        <OrgTabPanel tab="money">
        {/* freee販売のこの機関の案件ページ。請求書作成の当月許可者リストの「案件」ボタンで開く。
            未登録なら請求書作成の画面からも貼り付けて保存できる（保存先はどちらも同じこの欄） */}
        <IntakeField
          label="案件のリンク（freee販売のこの機関の案件ページ）"
          value={intake.freee_case_url}
          onChange={(v) => setIntake({ freee_case_url: v })}
          placeholder="例: https://…（案件ページのリンクを貼り付け）"
          hint="請求書作成 ＞ 当月許可者リストの「案件」ボタンでこのリンクを開きます。"
          locked={locks.intake("freee_case_url")}
        />
        {intake.freee_case_url.trim().startsWith("http") && (
          <button
            type="button"
            onClick={() => openCaseWindow(intake.freee_case_url.trim())}
            className="inline-flex items-center gap-1 self-start text-xs font-bold text-brand"
            title="横に並べやすい別ウィンドウで開きます（請求書作成の「案件」と同じウィンドウ）"
          >
            <ExternalLink size={13} />
            案件を開く
          </button>
        )}
        <p className={GROUP_CLASS}>申請種別ごとの売上明細（freee販売）</p>
        <p className={HINT_CLASS}>
          見積書と在留カード受領後の売上登録に入る明細です。はじめは全所属機関共通の既定の明細が入っています
          （特定技能申請の申請取次支援業務費は有限会社國崎青果・BASE・西田祐一が28,500円、ほかは78,500円。税抜）。
          変更・追加するとこの機関だけその内容になり、「既定に戻す」で共通の明細に戻ります。
          金額は数字だけ・税抜で入力してください。あっせん（人材紹介手数料）は紹介手数料台帳の手数料の初期値になります
          （名前に「国内」「国外」を入れておくと、国内・国外で選び分けます）。
        </p>
        {[...SALES_APP_KINDS, REFERRAL_SALES_KEY].map((kind) => {
          // 既定の明細（lib/sales.ts。特定技能申請は入力中の名称で金額が決まる）を出し、
          // 変更・追加したらこの機関だけの明細（sales_items_custom にその種別を入れる）に切り替える
          const custom = hasCustomSalesItems(intake, kind);
          const rows = custom ? (intake.sales_items[kind] ?? []) : defaultSalesItems(kind, companyName);
          const setRows = (next: OrgSalesItem[]) =>
            setIntake({
              sales_items: { ...intake.sales_items, [kind]: next },
              sales_items_custom: custom ? intake.sales_items_custom : [...intake.sales_items_custom, kind],
            });
          const resetToDefault = () =>
            setIntake({
              sales_items: { ...intake.sales_items, [kind]: [] },
              sales_items_custom: intake.sales_items_custom.filter((k) => k !== kind),
            });
          return (
            <div key={kind} className="rounded-xl border border-border p-2.5">
              <p className="mb-1.5 flex flex-wrap items-center gap-2 text-xs font-bold">
                <span>{kind === REFERRAL_SALES_KEY ? "あっせん（人材紹介手数料）" : kind}</span>
                {custom ? (
                  <>
                    <span className="rounded-full bg-status-notice-bg px-2 py-0.5 text-[10px] text-status-notice-fg">この機関だけの明細</span>
                    <button type="button" onClick={resetToDefault} className="text-[11px] font-bold text-brand">
                      既定に戻す
                    </button>
                  </>
                ) : (
                  <span className="rounded-full bg-surface px-2 py-0.5 text-[10px] font-medium text-muted">既定の明細（全所属機関共通）</span>
                )}
              </p>
              {rows.length === 0 && (
                <p className={HINT_CLASS}>明細がありません。「＋ 明細を追加」で登録するか、「既定に戻す」を押してください。</p>
              )}
              <div className="flex flex-col gap-2">
                {rows.map((row, i) => (
                  <div key={i} className="flex items-end gap-2">
                    <div className="min-w-0 flex-1">
                      <IntakeField
                        label="明細項目"
                        value={row.name}
                        onChange={(v) =>
                          setRows(rows.map((r, idx) => (idx === i ? { ...r, name: v } : r)))
                        }
                        placeholder="例: 申請取次費用"
                      />
                    </div>
                    <div className="w-36 shrink-0">
                      <IntakeYen
                        label="金額"
                        value={row.amount}
                        onChange={(v) =>
                          setRows(rows.map((r, idx) => (idx === i ? { ...r, amount: v } : r)))
                        }
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setRows(rows.filter((_, idx) => idx !== i))}
                      className="min-h-[44px] shrink-0 text-[11px] font-bold text-seal"
                    >
                      削除
                    </button>
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setRows([...rows, emptySalesItem()])}
                className="mt-1.5 text-xs font-bold text-brand"
              >
                ＋ 明細を追加
              </button>
            </div>
          );
        })}
        {/* 収入印紙代（申請手数料）の負担。6,000円以下は会社負担で決まり、6,000円を超えるときの負担の既定をここで選ぶ。
            申請準備の詳細の「収入印紙代」で未選択のときにこの負担を使う（申請ごとに選び直せる） */}
        <div className="rounded-xl border border-border p-2.5">
          <p className="mb-1 text-xs font-bold">収入印紙代（申請手数料）</p>
          <p className={HINT_CLASS}>
            6,000円以下（改定前の手数料など）は会社負担として請求します。6,000円を超える場合の負担を選んでください。
            申請準備の詳細の「収入印紙代」で選んでいない申請は、この負担を使います。本人負担のときは請求書に印紙代を入れず、「印紙代は本人負担です。」と備考に書きます。
          </p>
          {locks.intake("stamp_fee_payer") ? (
            <StaticValue label="6,000円を超える場合の負担" value={stampFeePayerLabel(isStampFeePayer(intake.stamp_fee_payer) ? intake.stamp_fee_payer : "")} />
          ) : (
            <div className="mt-1.5 flex flex-wrap gap-2">
              {STAMP_FEE_PAYERS.map((p) => {
                const active = intake.stamp_fee_payer === p;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setIntake({ stamp_fee_payer: active ? "" : p })}
                    className={`min-h-[40px] rounded-xl border px-3 text-xs font-bold ${
                      active ? "border-brand bg-brand text-brand-foreground" : "border-border bg-background text-foreground"
                    }`}
                  >
                    {stampFeePayerLabel(p)}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        </OrgTabPanel>

        <OrgTabPanel tab="support">
        <p className={GROUP_CLASS}>一緒に働く日本人常勤職員（専従者）</p>
        <p className={HINT_CLASS}>記入した職員については、定期報告の際に賃金台帳を提出します。</p>
        {intake.japanese_staff.map((row, i) => (
          <div key={i} className="rounded-xl border border-border p-2.5">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <IntakeField
                label="氏名"
                value={row.name}
                onChange={(v) => setStaff(i, { name: v })}
                locked={locks.staff(i, "name")}
              />
              <IntakeField
                label="役職・職務内容・責任程度"
                value={row.role}
                onChange={(v) => setStaff(i, { role: v })}
                locked={locks.staff(i, "role")}
              />
              <IntakeField
                label="年齢・性別・経験年数"
                value={row.profile}
                onChange={(v) => setStaff(i, { profile: v })}
                placeholder="例: 45歳・男・経験10年"
                locked={locks.staff(i, "profile")}
              />
              <IntakeField
                label="報酬（月給/時給）"
                value={formatAmountInput(row.pay)}
                onChange={(v) => setStaff(i, { pay: formatAmountInput(v) })}
                placeholder="例: 月給250,000円"
                locked={locks.staff(i, "pay")}
              />
            </div>
            {!locks.detail && intake.japanese_staff.length > 1 && (
              <button
                type="button"
                onClick={() =>
                  setIntake({ japanese_staff: intake.japanese_staff.filter((_, idx) => idx !== i) })
                }
                className="mt-1.5 text-[11px] font-bold text-seal"
              >
                この職員を削除
              </button>
            )}
          </div>
        ))}
        <button
          type="button"
          onClick={() => setIntake({ japanese_staff: [...intake.japanese_staff, emptyJapaneseStaff()] })}
          className="self-start text-xs font-bold text-brand"
        >
          ＋ 職員を追加
        </button>
        {locks.intake("wage_parity_reason") ? (
          <StaticValue
            label="特定技能外国人の報酬が日本人と同等以上であると考えられる理由"
            value={intake.wage_parity_reason}
          />
        ) : (
          <label className="flex flex-col gap-1">
            <span className="text-xs font-bold text-muted">
              特定技能外国人の報酬が日本人と同等以上であると考えられる理由
            </span>
            <textarea
              value={intake.wage_parity_reason}
              onChange={(e) => setIntake({ wage_parity_reason: e.target.value })}
              rows={3}
              className={`${INPUT_CLASS} min-h-[70px] py-2 leading-relaxed`}
            />
          </label>
        )}
        </OrgTabPanel>

        <OrgTabPanel tab="insure">
        <p className={GROUP_CLASS}>労災保険・雇用保険</p>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <IntakeSelect
            label="労災保険の適用事業所か"
            value={intake.rosai_covered}
            onChange={(v) => setIntake({ rosai_covered: v })}
            options={["はい", "いいえ"]}
            hint="民間の労災保険に加入の場合は、保険証の写しをもらってください。"
            locked={locks.intake("rosai_covered")}
          />
          <IntakeField
            label="労働保険番号"
            value={intake.rosai_no}
            onChange={(v) => setIntake({ rosai_no: v })}
            locked={locks.intake("rosai_no")}
          />
          <IntakeField
            label="労災保険加入等の措置の内容"
            value={intake.rosai_measure}
            onChange={(v) => setIntake({ rosai_measure: v })}
            placeholder={intake.rosai_covered === "はい" ? "労災保険加入（空ならこの内容で出ます）" : "例: 民間の労災保険に加入"}
            hint="申請書（所属機関等作成用 3 (29)）に書く内容。労災の適用事業所で空なら「労災保険加入」になります。"
            locked={locks.intake("rosai_measure")}
          />
          <IntakeSelect
            label="雇用保険の適用事業所か"
            value={intake.koyo_covered}
            onChange={(v) => setIntake({ koyo_covered: v })}
            options={["はい", "いいえ"]}
            locked={locks.intake("koyo_covered")}
          />
          <IntakeField
            label="雇用保険適用事業所番号"
            value={intake.koyo_no}
            onChange={(v) => setIntake({ koyo_no: v })}
            hint="末尾4桁は割り振られている場合のみ記入。"
            locked={locks.intake("koyo_no")}
          />
          {/* 事業主の確認書類（名刺・住民票・免許証の画像）。どの所属機関でも添付できる。
              雇用保険の適用事業所でない会社は、外国人雇用状況届出書（雇入れ・離職）に添えてハローワークへ出す */}
          <div className="flex flex-col gap-1 sm:col-span-2">
            <span className="text-xs font-bold text-muted">
              {ORG_FILE_KIND_OWNER_ID}（名刺・住民票・免許証のどれかの画像）
            </span>
            <p className={HINT_CLASS}>
              雇用保険の適用事業所でない会社は、外国人雇用状況届出書（ハローワーク）に添えます。随時報告書（退職）の届出書作成画面から入れた画像もここに出ます。
            </p>
            {orgId ? (
              <>
                <OrgFileAttachments
                  orgId={orgId}
                  kind={ORG_FILE_KIND_OWNER_ID}
                  addLabel="名刺・住民票・免許証の画像を追加"
                />
                <a
                  href={orgFilesPrintHref(orgId, [ORG_FILE_KIND_OWNER_ID])}
                  target="_blank"
                  rel="noopener"
                  className="inline-flex min-h-[40px] items-center gap-1.5 self-start rounded-lg border border-brand px-3 text-xs font-bold text-brand hover:bg-brand/5"
                >
                  <Printer size={14} />
                  確認書類を印刷（A4縦・中央に配置）
                </a>
              </>
            ) : (
              <p className={HINT_CLASS}>確認書類は、会社・機関を登録したあとに編集画面から添付できます。</p>
            )}
          </div>
        </div>
        </OrgTabPanel>

        <OrgTabPanel tab="insure">
        <p className={GROUP_CLASS}>寮・宿泊物件の情報（特定技能外国人の宿泊先）</p>
        <p className={HINT_CLASS}>女子寮・男子寮など物件が複数ある場合は「＋ 寮を追加」で登録してください。</p>
        {intake.lodgings.map((lodging, i) => (
          <div key={lodging.id} className="flex flex-col gap-2.5 rounded-xl border border-border p-2.5">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <IntakeField
                label="寮の名前"
                value={lodging.name}
                onChange={(v) => setLodging(i, { name: v })}
                placeholder="例: 女子寮 / 男子寮 / 第1寮"
                locked={locks.lodging(i, "name")}
              />
              <IntakeField
                label="宿泊住所"
                value={lodging.address}
                onChange={(v) => setLodging(i, { address: v })}
                placeholder="〒　住所"
                locked={locks.lodging(i, "address")}
              />
            </div>
            {locks.lodging(i, "kind") ? (
              <p className="text-xs font-bold">
                <span className="text-muted">宿泊物件の区分: </span>
                {lodging.kind}
              </p>
            ) : (
              <div className="flex flex-wrap items-center gap-4">
                <span className="text-[11px] font-bold text-muted">宿泊物件の区分:</span>
                {["自己所有物件", "賃貸物件"].map((k) => (
                  <label key={k} className="flex items-center gap-1.5 text-xs font-bold">
                    <input
                      type="radio"
                      name={`lodging-kind-${lodging.id}`}
                      checked={lodging.kind === k}
                      onChange={() => setLodging(i, { kind: k })}
                      className="h-4 w-4"
                    />
                    {k}
                  </label>
                ))}
              </div>
            )}
            {lodging.kind === "自己所有物件" && (
              <>
                {/* 新品/中古から耐用年数の目安を自動で入れる（木造住宅22年・中古は簡便法）。
                    入れたあとの微調整は耐用年数の欄で直せる */}
                <div className="flex flex-wrap items-center gap-4">
                  <span className="text-[11px] font-bold text-muted">購入時の状態:</span>
                  {["新品", "中古"].map((k) => (
                    <label key={k} className="flex items-center gap-1.5 text-xs font-bold">
                      <input
                        type="radio"
                        name={`lodging-state-${lodging.id}`}
                        checked={lodging.purchase_state === k}
                        onChange={() => {
                          const years = suggestedUsefulYears(k, lodging.elapsed_years);
                          setLodging(i, {
                            purchase_state: k,
                            useful_years: years != null ? String(years) : lodging.useful_years,
                          });
                        }}
                        className="h-4 w-4"
                      />
                      {k}
                    </label>
                  ))}
                </div>
                {lodging.purchase_state === "中古" && (
                  <IntakeField
                    label="購入時の築年数（年）"
                    value={lodging.elapsed_years}
                    onChange={(v) => {
                      const years = suggestedUsefulYears("中古", v);
                      setLodging(i, {
                        elapsed_years: v,
                        useful_years: years != null ? String(years) : lodging.useful_years,
                      });
                    }}
                    placeholder="例: 25"
                    hint={`築年数から耐用年数の目安を自動で入れます（木造住宅${WOODEN_USEFUL_YEARS}年・中古の簡便法）。`}
                    locked={locks.lodging(i, "elapsed_years")}
                  />
                )}
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <IntakeField
                    label="かかった総費用（円）"
                    value={formatAmountInput(lodging.total_cost)}
                    onChange={(v) => setOwnedLodging(i, { total_cost: formatAmountInput(v) })}
                    placeholder="例: 15,000,000"
                    locked={locks.lodging(i, "total_cost")}
                  />
                  <IntakeField
                    label="備品代（円）"
                    value={formatAmountInput(lodging.equipment_cost)}
                    onChange={(v) => setOwnedLodging(i, { equipment_cost: formatAmountInput(v) })}
                    placeholder="例: 500,000"
                    locked={locks.lodging(i, "equipment_cost")}
                  />
                  <IntakeField
                    label="耐用年数（年）"
                    value={lodging.useful_years}
                    onChange={(v) => setOwnedLodging(i, { useful_years: v })}
                    placeholder="例: 22"
                    hint="新品/中古を選ぶと目安が自動で入ります。直すこともできます。"
                    locked={locks.lodging(i, "useful_years")}
                  />
                </div>
                <CalcResult
                  label="1ヶ月分の家賃代・物件全体（(総費用＋備品代) ÷ (耐用年数×12)）"
                  value={ownedMonthlyRent(
                    lodging.total_cost,
                    lodging.equipment_cost,
                    lodging.useful_years,
                  )}
                  emptyHint="総費用と耐用年数を入力すると自動計算されます"
                />
                <CalcResult
                  label="1人あたりの家賃の目安（物件全体の家賃 ÷ 最大入居人数）"
                  value={ownedRentPerPerson(lodging)}
                  emptyHint="総費用・耐用年数・最大入居人数を入力すると自動計算されます"
                />
                {ownedRentPerPerson(lodging) != null && (
                  <p className={HINT_CLASS}>
                    この目安は下の「家賃（1人あたり）」に自動で入ります（手で直した金額はそのまま残ります）。
                  </p>
                )}
                {/* 家賃から逆算: この家賃で説明するには最低これぐらいの費用がかかった想定になる */}
                {(() => {
                  const reverse = reverseLodgingCost(
                    lodging.rent,
                    lodging.max_residents,
                    lodging.useful_years,
                  );
                  if (reverse == null) return null;
                  return (
                    <div className="rounded-xl border border-dashed border-border bg-background p-2.5">
                      <p className="text-[11px] font-bold text-muted">
                        家賃からの逆算（1人あたり家賃 × 最大入居人数 × 耐用年数 × 12）
                      </p>
                      <p className="mt-0.5 text-xs leading-relaxed">
                        この1人あたりの家賃（月額）で説明するには、かかった総費用＋備品代が
                        <span className="font-bold"> 約{formatYen(reverse)} </span>
                        かかった想定になります。
                      </p>
                      {!locks.lodging(i, "total_cost") && (
                        <button
                          type="button"
                          onClick={() => setLodging(i, { total_cost: formatAmountInput(String(reverse)) })}
                          className="mt-1.5 rounded-lg border border-border px-2.5 py-1.5 text-[11px] font-bold text-brand"
                        >
                          この金額を「かかった総費用」に入れる（あとで微調整できます）
                        </button>
                      )}
                    </div>
                  );
                })()}
              </>
            )}
            {lodging.kind === "賃貸物件" && (
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-bold text-muted">賃貸契約書のコピー（複数可）</span>
                {orgId ? (
                  <OrgFileAttachments
                    orgId={orgId}
                    kind={lodgingContractKind(lodging)}
                    addLabel="賃貸契約書を追加（画像・PDF）"
                  />
                ) : (
                  <p className={HINT_CLASS}>賃貸契約書は、会社・機関を登録したあとに編集画面から添付できます。</p>
                )}
              </div>
            )}
            {lodging.kind && (
              <>
                {/* 家賃は「1人あたり」で登録する（賃金の別紙・求人票の居住費にそのまま使う） */}
                <div className="grid grid-cols-2 gap-2.5">
                  <IntakeField
                    label="家賃（1人あたり・月額・円）"
                    value={formatAmountInput(lodging.rent)}
                    onChange={(v) => setLodging(i, { rent: formatAmountInput(v) })}
                    placeholder="例: 13,000"
                    hint={
                      lodging.kind === "自己所有物件"
                        ? "上の「1人あたりの家賃の目安」が自動で入ります。別の金額にするときは直してください。"
                        : "物件全体の家賃を最大入居人数で割った1人あたりの金額を入力してください。"
                    }
                    locked={locks.lodging(i, "rent")}
                  />
                  <IntakeField
                    label="最大入居人数"
                    value={lodging.max_residents}
                    onChange={(v) =>
                      lodging.kind === "自己所有物件"
                        ? setOwnedLodging(i, { max_residents: v })
                        : setLodging(i, { max_residents: v })
                    }
                    placeholder="例: 3"
                    locked={locks.lodging(i, "max_residents")}
                  />
                </div>
                <CalcResult
                  label="物件全体の家賃（1人あたり × 最大入居人数）"
                  value={(() => {
                    const r = parseAmount(lodging.rent);
                    const n = parseAmount(lodging.max_residents);
                    return r != null && n != null ? Math.round(r * n) : null;
                  })()}
                  emptyHint="1人あたりの家賃と最大入居人数を入力すると自動計算されます"
                />
                {/* 本人から徴収する上限。按分した家賃がこれを超える分は会社負担（賃金の別紙・求人票の居住費は上限までの額になる） */}
                <div className="grid grid-cols-2 gap-2.5">
                  <IntakeField
                    label="本人から徴収する上限（1人あたり・月額・円）"
                    value={formatAmountInput(lodging.rent_cap ?? "")}
                    onChange={(v) => setLodging(i, { rent_cap: formatAmountInput(v) })}
                    placeholder="例: 15,000（上限なしなら空）"
                    hint="按分した家賃がこの額を超えるときは、ここまでを本人から徴収し、残りは会社負担として説明文に書きます。"
                    locked={locks.lodging(i, "rent_cap")}
                  />
                  <CalcResult
                    label="本人から徴収する額 ／ 会社負担（1人あたり・月額）"
                    value={(() => {
                      const r = parseAmount(lodging.rent);
                      if (r == null) return null;
                      const c = lodgingCharge(lodging, r);
                      return c.capped ? c.charge : null;
                    })()}
                    suffix={(() => {
                      const r = parseAmount(lodging.rent);
                      if (r == null) return "";
                      const c = lodgingCharge(lodging, r);
                      return c.capped ? `（会社負担 ${formatYen(c.employer)}）` : "";
                    })()}
                    emptyHint="上限を入れると、徴収する額と会社負担が出ます（家賃が上限以下なら全額を徴収）"
                  />
                </div>
                {/* 計算の内容を文章にしたもの。申請書の別紙や入管への説明にそのまま貼れる。
                    自動で作った文を手で直せる（直した文は所属機関に保存され、以後はその文を使う）。
                    詳細表示のときも直して保存できる（現在の入居人数で書いている機関などに合わせる） */}
                {/* 自動の文が作れないとき（家賃も上限も未入力）でも、手で書けるように枠は出しておく */}
                <LodgingCalcNoteBox
                  auto={lodgingCalcText(lodging)}
                  note={lodging.calc_note ?? ""}
                  canEdit
                  onChange={(calc_note) => setLodging(i, { calc_note })}
                />
              </>
            )}
            {!locks.detail && intake.lodgings.length > 1 && (
              <button
                type="button"
                onClick={() =>
                  setIntake({ lodgings: intake.lodgings.filter((_, idx) => idx !== i) })
                }
                className="self-start text-[11px] font-bold text-seal"
              >
                この寮を削除
              </button>
            )}
          </div>
        ))}
        <button
          type="button"
          onClick={() => setIntake({ lodgings: [...intake.lodgings, emptyLodging(crypto.randomUUID())] })}
          className="self-start text-xs font-bold text-brand"
        >
          ＋ 寮を追加
        </button>
        </OrgTabPanel>

        <OrgTabPanel tab="company">
        <p className={GROUP_CLASS}>その他</p>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <IntakeField
            label="労働者の雇用開始日（国籍問わず・大体で可）"
            value={intake.first_hired_on}
            onChange={(v) => setIntake({ first_hired_on: v })}
            placeholder="例: 2015年4月頃〜"
            locked={locks.intake("first_hired_on")}
          />
          <IntakeField
            label="過去1年間の行方不明者数（特定技能）"
            value={intake.missing_ssw}
            onChange={(v) => setIntake({ missing_ssw: v })}
            locked={locks.intake("missing_ssw")}
          />
          <IntakeField
            label="過去1年間の行方不明者数（技能実習生）"
            value={intake.missing_trainee}
            onChange={(v) => setIntake({ missing_trainee: v })}
            locked={locks.intake("missing_trainee")}
          />
        </div>
        </OrgTabPanel>
        <OrgTabPanel tab="docs">
        {/* 申請書に貼る情報のフリー欄から #council で開いたときの移動先 */}
        <p id="council" className={`${GROUP_CLASS} scroll-mt-20`}>協力確認書の提出（提出先・提出日・確認方法）</p>
        <p className={HINT_CLASS}>
          提出先・提出日・確認方法（メール／提出した書面の控え／その他）を分けて記録します。複数ある場合は「＋提出を追加」で行を足してください。協議会の加入通知書などがある場合はコピーをもらってください。
        </p>
        <CouncilSubmissionRows
          label="特定技能外国人の活動する事業所の所在地での提出"
          rows={intake.council_office_submissions}
          onChange={(rows) => setIntake({ council_office_submissions: rows })}
        />
        <CouncilSubmissionRows
          label="特定技能外国人の住居地での提出"
          rows={intake.council_residence_submissions}
          onChange={(rows) => setIntake({ council_residence_submissions: rows })}
        />
        {/* 提出先が複数あるときは一覧表（3 V別紙・1-17号別紙）を印刷できる */}
        {canPrintCouncilList(intake.council_office_submissions, intake.council_residence_submissions) &&
          (orgId ? (
            <div className="flex flex-col gap-1">
              <div className="flex flex-wrap gap-2">
                <a
                  href={`/organizations/${orgId}/council/print?form=3v`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-brand px-3 py-1.5 text-xs font-bold text-brand"
                >
                  <Printer size={13} />
                  所属機関等作成用3 V（別紙）を印刷（A4縦）
                </a>
                <a
                  href={`/organizations/${orgId}/council/print?form=1-17`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-brand px-3 py-1.5 text-xs font-bold text-brand"
                >
                  <Printer size={13} />
                  1-17号（別紙）を印刷（A4横・翻訳つき）
                </a>
              </div>
              <p className={HINT_CLASS}>
                一覧表は保存済みの内容で作ります。提出先は「（本社）長崎県雲仙市」のように営業所名を括弧で書くと、営業所名の列に分かれます。
              </p>
            </div>
          ) : (
            <p className={HINT_CLASS}>提出先の一覧表（3 V別紙・1-17号別紙）は、会社・機関を登録したあとに印刷できます。</p>
          ))}
        <IntakeField
          label="協議会の加入メモ（旧: 提出先・提出日をまとめて書いていた欄）"
          value={intake.council_note}
          onChange={(v) => setIntake({ council_note: v })}
          hint="以前この欄にまとめて書いていた提出先・提出日は、上の欄へ分けて記録し直せます。"
          locked={locks.intake("council_note")}
        />
        </OrgTabPanel>

        <OrgTabPanel tab="docs">
        <p className={GROUP_CLASS}>定期報告・賃金台帳（毎年の提出データ）</p>
        {orgId ? (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <OrgYearlyFiles
              orgId={orgId}
              baseKind="定期報告書"
              label="定期報告書の提出データ"
              hint="毎年の定期報告で提出したデータです。追加で提出した書類も同じ年度にアップロードできます。"
            />
            <OrgYearlyFiles
              orgId={orgId}
              baseKind="賃金台帳"
              label="賃金台帳"
              hint="毎年の賃金台帳のデータをアップロードして保存します。"
            />
          </div>
        ) : (
          <p className={HINT_CLASS}>
            定期報告・賃金台帳のデータは、会社・機関を登録したあとに編集画面から添付できます。
          </p>
        )}
        </OrgTabPanel>

        <OrgTabPanel tab="company">
        <p className={GROUP_CLASS}>所属役員（法人の場合）</p>
        <p className={HINT_CLASS}>
          特定技能外国人の受入れ業務の執行に直接関与しない役員はチェックしてください。
        </p>
        {intake.officers.map((row, i) => (
          <div key={i} className="rounded-xl border border-border p-2.5">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <IntakeField
                label="ふりがな"
                value={row.kana}
                onChange={(v) => setOfficer(i, { kana: v })}
                locked={locks.officerField(i, "kana")}
              />
              <IntakeField
                label="氏名"
                value={row.name}
                onChange={(v) => setOfficer(i, { name: v })}
                locked={locks.officerField(i, "name")}
              />
              <IntakeField
                label="役職"
                value={row.title}
                onChange={(v) => setOfficer(i, { title: v })}
                locked={locks.officerField(i, "title")}
              />
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-xs">
                <input
                  type="checkbox"
                  checked={row.not_involved}
                  onChange={(e) => setOfficer(i, { not_involved: e.target.checked })}
                  disabled={locks.officerRow(i)}
                  className="h-4 w-4"
                />
                受入れ業務の執行に直接関与しない
              </label>
              {!locks.detail && intake.officers.length > 1 && (
                <button
                  type="button"
                  onClick={() => setIntake({ officers: intake.officers.filter((_, idx) => idx !== i) })}
                  className="text-[11px] font-bold text-seal"
                >
                  この役員を削除
                </button>
              )}
            </div>
          </div>
        ))}
        <button
          type="button"
          onClick={() => setIntake({ officers: [...intake.officers, emptyOfficer()] })}
          className="self-start text-xs font-bold text-brand"
        >
          ＋ 役員を追加
        </button>
        </OrgTabPanel>
      </div>
    </div>
  );
}

// 有／無などをボタンで選ぶ行。同じボタンをもう一度押すと選択を外す
function ToggleRow({
  label,
  value,
  options,
  onChange,
  hint,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (v: string) => void;
  hint?: string;
}) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-bold text-muted">{label}</span>
        {options.map((o) => (
          <button
            key={o}
            type="button"
            onClick={() => onChange(value === o ? "" : o)}
            className={`min-w-[4rem] rounded-lg border px-3 py-1.5 text-xs font-bold ${
              value === o ? "border-brand bg-brand text-brand-foreground" : "border-border bg-surface text-muted"
            }`}
          >
            {o}
          </button>
        ))}
      </div>
      {hint && <span className={HINT_CLASS}>{hint}</span>}
    </div>
  );
}

// 有／無を選び、有のときだけ内容を文字で入れる行（昇給・賞与・退職金）
function ToggleWithNote({
  label,
  value,
  note,
  onChange,
  onNote,
  placeholder,
}: {
  label: string;
  value: string;
  note: string;
  onChange: (v: string) => void;
  onNote: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <ToggleRow label={label} value={value} options={["有", "無"]} onChange={onChange} />
      {value === "有" && (
        <input
          value={note}
          onChange={(e) => onNote(e.target.value)}
          placeholder={placeholder ?? `${label}の内容`}
          className={INPUT_CLASS}
        />
      )}
    </div>
  );
}

// 就業の場所（事業所名・所在地・連絡先）の複数行入力
function WorkplaceRows({
  label,
  rows,
  onChange,
  addLabel,
  minRows = 0,
}: {
  label?: string;
  rows: OrgWorkplace[];
  onChange: (rows: OrgWorkplace[]) => void;
  addLabel: string;
  minRows?: number;
}) {
  const setRow = (i: number, patch: Partial<OrgWorkplace>) =>
    onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const input = "min-h-[40px] w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-brand focus:outline-none";
  return (
    <div className="flex flex-col gap-1.5 rounded-xl border border-border p-2.5">
      {label && <p className="text-xs font-bold">{label}</p>}
      {rows.map((row, i) => (
        <div key={i} className="flex flex-wrap items-end gap-2">
          <label className="flex min-w-[9rem] flex-1 flex-col gap-1">
            <span className="text-[11px] text-muted">事業所名</span>
            <input value={row.name} onChange={(e) => setRow(i, { name: e.target.value })} placeholder="例: 本社" className={input} />
          </label>
          <label className="flex min-w-[14rem] flex-[2] flex-col gap-1">
            <span className="text-[11px] text-muted">所在地</span>
            <input value={row.address} onChange={(e) => setRow(i, { address: e.target.value })} placeholder="例: 長崎県雲仙市…" className={input} />
          </label>
          <label className="flex min-w-[9rem] flex-1 flex-col gap-1">
            <span className="text-[11px] text-muted">連絡先</span>
            <input value={row.contact} onChange={(e) => setRow(i, { contact: e.target.value })} placeholder="例: 0957-00-0000" className={input} />
          </label>
          {rows.length > minRows && (
            <button
              type="button"
              onClick={() => onChange(rows.filter((_, j) => j !== i))}
              aria-label="この事業所を削除"
              className="mb-1 flex h-9 w-9 items-center justify-center rounded-lg border border-border text-seal"
            >
              <Trash2 size={14} />
            </button>
          )}
        </div>
      ))}
      <button
        type="button"
        onClick={() => onChange([...rows, emptyWorkplace()])}
        className="self-start text-xs font-bold text-brand"
      >
        {addLabel}
      </button>
    </div>
  );
}

// 始業・終業・休憩の入力と、1日の所定労働時間（自動）
function WorkTimeRow({
  label,
  start,
  end,
  breakMinutes,
  onChange,
}: {
  label?: string;
  start: string;
  end: string;
  breakMinutes: string;
  onChange: (p: { start?: string; end?: string; breakMinutes?: string }) => void;
}) {
  const daily = dailyWorkText(start, end, breakMinutes);
  const input = "min-h-[40px] w-full rounded-xl border border-border bg-background px-2 text-sm focus:border-brand focus:outline-none";
  return (
    <div className="flex flex-col gap-1">
      {label && <span className="text-[11px] font-bold">{label}</span>}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <label className="flex flex-col gap-1">
          <span className="text-[11px] text-muted">始業時刻</span>
          <input type="time" value={start} onChange={(e) => onChange({ start: e.target.value })} className={input} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[11px] text-muted">終業時刻</span>
          <input type="time" value={end} onChange={(e) => onChange({ end: e.target.value })} className={input} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[11px] text-muted">休憩時間（分）</span>
          <input
            inputMode="numeric"
            value={breakMinutes}
            onChange={(e) => onChange({ breakMinutes: e.target.value.replace(/[^0-9]/g, "") })}
            placeholder="例: 60"
            className={input}
          />
        </label>
        <div className="flex flex-col gap-1">
          <span className="text-[11px] text-muted">1日の所定労働時間数</span>
          <p className="flex min-h-[40px] items-center rounded-xl bg-border/30 px-3 text-sm font-bold">
            {daily || "自動で表示"}
          </p>
        </div>
      </div>
    </div>
  );
}

// 協力確認書の提出（提出先・提出日）の複数行入力。行の追加・削除ができる
function CouncilSubmissionRows({
  label,
  rows,
  onChange,
}: {
  label: string;
  rows: OrgCouncilSubmission[];
  onChange: (rows: OrgCouncilSubmission[]) => void;
}) {
  const setRow = (i: number, patch: Partial<OrgCouncilSubmission>) =>
    onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div className="rounded-xl border border-border p-2.5">
      <p className="mb-1.5 text-xs font-bold">{label}</p>
      <div className="flex flex-col gap-1.5">
        {rows.map((row, i) => (
          <div key={i} className="flex flex-col gap-1.5 rounded-lg bg-background/60 p-1.5">
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex min-w-[12rem] flex-1 flex-col gap-1">
              <span className="text-[11px] text-muted">提出先</span>
              <input
                value={row.to}
                onChange={(e) => setRow(i, { to: e.target.value })}
                placeholder="例: 熊本県八代市"
                className="min-h-[40px] w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-brand focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-muted">提出日</span>
              <input
                type="date"
                value={row.on}
                onChange={(e) => setRow(i, { on: e.target.value })}
                className="min-h-[40px] rounded-xl border border-border bg-background px-2 text-sm focus:border-brand focus:outline-none"
              />
            </label>
            {rows.length > 1 && (
              <button
                type="button"
                onClick={() => onChange(rows.filter((_, j) => j !== i))}
                aria-label="この提出を削除"
                className="mb-1 flex h-9 w-9 items-center justify-center rounded-lg border border-border text-seal"
              >
                <Trash2 size={14} />
              </button>
            )}
          </div>
          {/* 確認方法（メール / 提出した書面の控え / その他）。同じボタンをもう一度押すと選択を外す */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-muted">確認方法</span>
            {COUNCIL_METHOD_OPTIONS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setRow(i, { method: row.method === m ? "" : m })}
                className={`rounded-lg border px-2.5 py-1 text-xs font-bold ${
                  row.method === m ? "border-brand bg-brand text-brand-foreground" : "border-border bg-surface text-muted"
                }`}
              >
                {m}
              </button>
            ))}
            {row.method === "その他" && (
              <input
                value={row.method_note ?? ""}
                onChange={(e) => setRow(i, { method_note: e.target.value })}
                placeholder="確認方法を入力（例: 電話で確認）"
                className="min-h-[34px] min-w-[12rem] flex-1 rounded-lg border border-border bg-background px-2.5 text-sm focus:border-brand focus:outline-none"
              />
            )}
          </div>
          </div>
        ))}
      </div>
      <button
        type="button"
        onClick={() => onChange([...rows, emptyCouncilSubmission()])}
        className="mt-1.5 text-xs font-bold text-brand"
      >
        ＋ 提出を追加
      </button>
    </div>
  );
}

// 毎年の提出データ（定期報告書・賃金台帳）。年度ラベルごとにまとめて保存・表示する
export function OrgYearlyFiles({
  orgId,
  baseKind,
  label,
  hint,
}: {
  orgId: string;
  baseKind: string; // 定期報告書 / 賃金台帳
  label: string;
  hint?: string;
}) {
  const [files, setFiles] = useState<OrganizationFileRow[]>([]);
  const [newLabel, setNewLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // どの年度（kind）へアップロードするか。空文字は新しい年度ラベル入力を使う
  const uploadKindRef = useRef<string>(baseKind);

  const load = () =>
    listOrganizationFiles(createClient(), orgId)
      .then((rows) =>
        setFiles(rows.filter((r) => r.kind === baseKind || r.kind.startsWith(`${baseKind}:`))),
      )
      .catch(() => undefined);

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId, baseKind]);

  const groups = orgYearlyFileGroups(files, baseKind);

  function startUpload(kind: string) {
    uploadKindRef.current = kind;
    inputRef.current?.click();
  }

  // 年度の枠にドラッグ＆ドロップしたとき（入力中の年度で登録する）
  async function dropYearlyFiles(list: FileList) {
    uploadKindRef.current = orgYearlyKind(baseKind, newLabel);
    await handleFiles(list);
  }

  async function handleFiles(list: FileList | null) {
    if (!list || list.length === 0) return;
    const kind = uploadKindRef.current;
    setBusy(true);
    setError(null);
    try {
      for (const file of Array.from(list)) {
        const { blob, mimeType, fileName } = await compressImage(file);
        const ticket = await createOrgFileTicket(orgId, fileName, mimeType);
        if (!ticket.ok) throw new Error(ticket.message);
        const { error: upErr } = await createClient()
          .storage.from("app-files")
          .uploadToSignedUrl(ticket.path, ticket.token, blob, { contentType: mimeType });
        if (upErr) throw new Error(`アップロードに失敗しました: ${upErr.message}`);
        const res = await registerOrgFile(orgId, kind, ticket.path, fileName, mimeType);
        if (!res.ok) throw new Error(res.message);
      }
      setNewLabel("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "アップロードに失敗しました");
    } finally {
      setBusy(false);
    }
  }

  async function preview(id: string) {
    const res = await getOrgFilePreviewUrl(id);
    if (res.ok) window.open(res.url, "_blank", "noopener");
    else setError(res.message);
  }

  async function remove(f: OrganizationFileRow) {
    if (!window.confirm(`「${f.file_name}」を削除します。よろしいですか？`)) return;
    setError(null);
    const res = await deleteOrgFile(f.id);
    if (res.ok) setFiles((prev) => prev.filter((x) => x.id !== f.id));
    else setError(res.message);
  }

  return (
    <div className="rounded-xl border border-border p-2.5">
      <p className="text-xs font-bold">{label}</p>
      {hint && <p className={`${HINT_CLASS} mb-1.5`}>{hint}</p>}
      {error && <p className="mb-1.5 rounded-lg bg-seal/10 px-2.5 py-1.5 text-xs text-seal">{error}</p>}
      <div className="flex flex-col gap-2">
        {groups.map((g) => (
          <div key={g.kind} className="rounded-lg bg-background p-2">
            <p className="mb-1 flex items-center justify-between gap-2 text-[11px] font-bold text-muted">
              {g.label || "年度未設定"}
              <button
                type="button"
                onClick={() => startUpload(g.kind)}
                disabled={busy}
                className="font-bold text-brand disabled:opacity-50"
              >
                ＋ この年度に追加
              </button>
            </p>
            <div className="flex flex-col gap-1">
              {g.files.map((f) => (
                <div key={f.id} className="flex items-center gap-1.5">
                  <AttachedFileButton
                    fileName={f.file_name}
                    note={f.created_at.slice(0, 10)}
                    onOpen={() => void preview(f.id)}
                    className="flex-1"
                  />
                  <button
                    type="button"
                    onClick={() => void remove(f)}
                    aria-label="削除"
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-border text-seal"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        ))}
        <div className="flex items-center gap-2">
          <input
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            placeholder="年度（例: 令和7年）"
            className="min-h-[36px] w-32 rounded-lg border border-border bg-background px-2 text-xs focus:border-brand focus:outline-none"
          />
          <button
            type="button"
            onClick={() => startUpload(orgYearlyKind(baseKind, newLabel))}
            disabled={busy}
            className="flex items-center gap-1.5 rounded-lg border border-dashed border-brand px-3 py-2 text-xs font-bold text-brand disabled:opacity-50"
          >
            {busy ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
            {busy ? "アップロード中…" : "アップロード"}
          </button>
        </div>
        {/* 年度を入れてから、この枠にドラッグ＆ドロップしても添付できる */}
        <FileDropArea
          onFiles={(files) => void dropYearlyFiles(files)}
          disabled={busy}
          className="mt-1 rounded-lg border border-dashed border-border px-2 py-1.5"
        >
          <p className="text-[11px] text-muted">
            画像・PDFをこの枠にドラッグ＆ドロップしても添付できます（上の年度で登録されます）。
          </p>
        </FileDropArea>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*,application/pdf"
        multiple
        className="hidden"
        onChange={(e) => {
          void handleFiles(e.target.files);
          e.target.value = "";
        }}
      />
    </div>
  );
}

// 会社・機関へのファイル添付（見積書・賃貸契約書など・複数可）。kind で種類を分けて保存する
export function OrgFileAttachments({
  orgId,
  kind,
  addLabel,
}: {
  orgId: string;
  kind: string;
  addLabel: string;
}) {
  const [files, setFiles] = useState<OrganizationFileRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    listOrganizationFiles(createClient(), orgId)
      .then((rows) => {
        if (!cancelled) setFiles(rows.filter((r) => r.kind === kind));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [orgId, kind]);

  async function handleFiles(list: FileList | null) {
    if (!list || list.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      for (const file of Array.from(list)) {
        const { blob, mimeType, fileName } = await compressImage(file);
        const ticket = await createOrgFileTicket(orgId, fileName, mimeType);
        if (!ticket.ok) throw new Error(ticket.message);
        const { error: upErr } = await createClient()
          .storage.from("app-files")
          .uploadToSignedUrl(ticket.path, ticket.token, blob, { contentType: mimeType });
        if (upErr) throw new Error(`アップロードに失敗しました: ${upErr.message}`);
        const res = await registerOrgFile(orgId, kind, ticket.path, fileName, mimeType);
        if (!res.ok) throw new Error(res.message);
      }
      setFiles((await listOrganizationFiles(createClient(), orgId)).filter((r) => r.kind === kind));
    } catch (err) {
      setError(err instanceof Error ? err.message : "アップロードに失敗しました");
    } finally {
      setBusy(false);
    }
  }

  async function preview(id: string) {
    const res = await getOrgFilePreviewUrl(id);
    if (res.ok) window.open(res.url, "_blank", "noopener");
    else setError(res.message);
  }

  async function remove(f: OrganizationFileRow) {
    if (!window.confirm(`「${f.file_name}」を削除します。よろしいですか？`)) return;
    setError(null);
    const res = await deleteOrgFile(f.id);
    if (res.ok) setFiles((prev) => prev.filter((x) => x.id !== f.id));
    else setError(res.message);
  }

  return (
    <div className="flex flex-col gap-1.5">
      {error && <p className="rounded-lg bg-seal/10 px-2.5 py-1.5 text-xs text-seal">{error}</p>}
      {files.map((f) => (
        <div key={f.id} className="flex items-center gap-1.5">
          <AttachedFileButton
            fileName={f.file_name}
            note={f.created_at.slice(0, 10)}
            onOpen={() => preview(f.id)}
            className="flex-1"
          />
          <button
            type="button"
            onClick={() => remove(f)}
            aria-label="削除"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-border text-seal"
          >
            <Trash2 size={13} />
          </button>
        </div>
      ))}
      {/* ボタンからでも、枠にドラッグ＆ドロップでも添付できる */}
      <FileDropArea
        onFiles={(files) => void handleFiles(files)}
        disabled={busy}
        className="flex flex-col gap-1 rounded-lg border border-dashed border-border p-2"
      >
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={busy}
          className="flex items-center gap-1.5 self-start rounded-lg border border-dashed border-brand px-3 py-2 text-xs font-bold text-brand disabled:opacity-50"
        >
          {busy ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
          {busy ? "アップロード中…" : addLabel}
        </button>
        <p className="text-[11px] text-muted">
          画像・PDFをこの枠にドラッグ＆ドロップしても添付できます。
        </p>
      </FileDropArea>
      <input
        ref={inputRef}
        type="file"
        accept="image/*,application/pdf"
        multiple
        className="hidden"
        onChange={(e) => {
          void handleFiles(e.target.files);
          e.target.value = "";
        }}
      />
    </div>
  );
}

// 寮の「計算内容の説明」。自動で作った文を表示し、「文章を編集」で手で直せる。
// 直した文は家賃などを変えても自動では変わらないので、「自動の文に戻す」で作り直せる
function LodgingCalcNoteBox({
  auto,
  note,
  canEdit,
  onChange,
}: {
  auto: string; // 家賃・人数などから自動で作った文
  note: string; // 手で直した文（空なら自動の文を使う）
  canEdit: boolean;
  onChange: (note: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const edited = note.trim() !== "";
  const text = edited ? note : auto;
  return (
    <div className="flex flex-col gap-1.5 rounded-xl border border-dashed border-border bg-background p-2.5">
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 text-[11px] font-bold text-muted">
          計算内容の説明（コピーして使えます）
          {edited && <span className="ml-1.5 rounded bg-brand/10 px-1.5 py-0.5 text-[10px] text-brand">手で直した文</span>}
        </p>
        <CopyButton value={text} label="計算内容の説明をコピー" />
      </div>
      {editing ? (
        <textarea
          placeholder="例: 自己所有物件（築年数が古く耐用年数を過ぎているため、家賃は近隣の相場をもとに設定）。家賃 1人あたり 月額 15,000円"
          value={text}
          onChange={(e) => onChange(e.target.value)}
          rows={4}
          autoFocus
          aria-label="計算内容の説明"
          className="w-full rounded-lg border border-border bg-surface px-2.5 py-2 text-xs leading-relaxed focus:border-brand focus:outline-none"
        />
      ) : text ? (
        <p className="whitespace-pre-wrap text-xs leading-relaxed">{text}</p>
      ) : (
        <p className="text-xs leading-relaxed text-muted">
          家賃（1人あたり）か本人から徴収する上限を入れると自動で文ができます（最大入居人数も入れると按分の式が入ります）。
          「文章を編集」で直接書くこともできます（総費用・耐用年数は入れなくても保存できます）。
        </p>
      )}
      {canEdit && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setEditing((v) => !v)}
            className="min-h-[32px] rounded-lg border border-border bg-surface px-2.5 text-[11px] font-bold text-brand"
          >
            {editing ? "編集を閉じる" : "文章を編集"}
          </button>
          {edited && (
            <button
              type="button"
              onClick={() => {
                onChange("");
                setEditing(false);
              }}
              className="min-h-[32px] rounded-lg border border-border bg-surface px-2.5 text-[11px] font-bold text-muted"
            >
              自動の文に戻す
            </button>
          )}
          {edited && (
            <span className="text-[10px] text-muted">
              手で直した文は、家賃や人数を変えても自動では変わりません。所属機関を保存すると残ります。
            </span>
          )}
        </div>
      )}
    </div>
  );
}
