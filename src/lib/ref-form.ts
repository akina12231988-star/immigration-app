import { PDFDocument, clip, endPath, popGraphicsState, pushGraphicsState, rectangle, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { birthSeireki, birthWareki } from "@/lib/person-copy";
import { warekiDate } from "@/lib/dependents";
import { SUBMISSION_ITEMS, canonicalSubmissionKey, isChangeAppSubmissionRow, submissionLink, type SubmissionItem } from "@/lib/submission-list";
import { PLAN_DATE_FIELDS, SUPPORT_CONTRACT_YEARS, contractPeriodEnd, type PlanDateKey } from "@/lib/support-plan-dates";
import { calcWageDetail, fixedOtOverHours, formatYen, normalizeWageDetail } from "@/lib/wage-calc";
import { P117_FIELDS, type P117Key } from "@/lib/ref-form-117";
import { isCopyCellKind, isCopyKind, refFormCopyFieldDefs, refFormCopySampleValues } from "@/lib/ref-form-copy";
import { isP132CellKind, isP132Kind, refForm132FieldDefs, refForm132SampleValues } from "@/lib/ref-form-132";
import { isP1111Kind, P1111_FIELDS, REF_FORM_SLASH_VALUE, refForm1111SampleValues } from "@/lib/ref-form-1111";

// 1マスに1文字ずつ書く項目（個人番号・申請書の法人番号・雇用保険適用事業所番号・労働保険番号のマス）
// （1-32号の対象者の在留カード番号のマスも）
export const isRefFormCellKind = (k: string): boolean => k === "my_number" || isCopyCellKind(k) || isP132CellKind(k);

// ---- 参考様式の作成（申請書類作成をアプリ一本化計画・試験中） ----
// 参考様式（1-4号・1-5号・1-6号・1-17号・11-1号など）のひな形PDFを、様式・言語ごとに1回だけ登録し（ref_form_templates。0227）、
// 「どこに何を書くか」（記入位置）と「本人の署名が要るページ」を置いておく。
// 申請準備の詳細（一本化のページ）の提出書類一覧表から、本人・所属機関・登録支援機関の情報を書き込んだPDFを作る。
// 座標はPDFのページの左上を原点にした pt。y は文字の上端（自治体の申請書の記入位置 lib/municipal-form.ts と同じ）。

// 参考様式の行か（様式番号が「参考様式第…」「分野参考様式第…」）
// 外国人から集める書類（申請準備の「必要な書類」で揃える。評価調書など）は、
// 参考様式でもアプリで作らないので、ひな形の欄を出さない。
// ただし健康診断個人票（1-3号）は病院で書いてもらう本人の言語の様式をこちらで用意するので、ひな形を使う
const REF_FORM_ALSO_COLLECTED = new Set(["t1-8-1"]);
// 参考様式ではないが、ひな形で作る申請書（在留期間更新許可申請書・特定技能2号用）
export const APPLICATION_FORM_REF_KEYS = new Set(["v2-3"]);
export function isRefFormItem(item: Pick<SubmissionItem, "formNo" | "key">): boolean {
  if (APPLICATION_FORM_REF_KEYS.has(item.key)) return true;
  if (!/参考様式/.test(item.formNo)) return false;
  return REF_FORM_ALSO_COLLECTED.has(canonicalSubmissionKey(item.key)) || (submissionLink(item.key)?.docs ?? []).length === 0;
}
export const REF_FORM_ITEMS: SubmissionItem[] = SUBMISSION_ITEMS.filter(isRefFormItem);

// ---- 在留資格変更許可申請書（別記第30号様式）の分野別のひな形 ----
// 希望する在留資格・試験名などが分野ごとに違うので、1号・2号と分野ごとにひな形を分ける（キー: chg1-kensetsu・chg2-kensetsu など）。
// 提出書類一覧表の「3 在留資格変更許可申請書」の行（1号 t1-3・2号 s2-3）で、外国人の分野の版を使う
// 分野（申請の「特定産業分野」の名前。application-copy の ONLINE_INDUSTRY_FIELDS と同じ並び）とキー
export const CHANGE_APP_FIELDS: { key: string; ja: string }[] = [
  { key: "kaigo", ja: "介護" },
  { key: "bldg", ja: "ビルクリーニング" },
  { key: "linen", ja: "リネンサプライ" },
  { key: "kogyo", ja: "工業製品製造業" },
  { key: "kensetsu", ja: "建設" },
  { key: "zosen", ja: "造船・舶用工業" },
  { key: "seibi", ja: "自動車整備" },
  { key: "koku", ja: "航空" },
  { key: "shukuhaku", ja: "宿泊" },
  { key: "unso", ja: "自動車運送業" },
  { key: "tetsudo", ja: "鉄道" },
  { key: "butsuryu", ja: "物流倉庫" },
  { key: "nogyo", ja: "農業" },
  { key: "gyogyo", ja: "漁業" },
  { key: "inshoku_seizo", ja: "飲食料品製造業" },
  { key: "gaishoku", ja: "外食業" },
  { key: "ringyo", ja: "林業" },
  { key: "mokuzai", ja: "木材産業" },
  { key: "shigen", ja: "資源循環" },
];
const CHANGE_APP_KEY_RE = /^chg([12])-([a-z_]+)$/;
export function changeAppFormKey(ssw: 1 | 2, fieldKey: string): string {
  return `chg${ssw}-${fieldKey}`;
}
export function isChangeAppFormKey(key: string): boolean {
  const m = CHANGE_APP_KEY_RE.exec(key);
  return !!m && CHANGE_APP_FIELDS.some((f) => f.key === m[2]);
}
// 外国人の分野（「建設」「建設分野」「建設業」「農業／耕種農業全般」など）→ 分野のキー。分からなければ null
export function changeAppFieldKey(field: string | null | undefined): string | null {
  const f = (field ?? "").normalize("NFKC").split(/[／/]/)[0].replace(/\s+/g, "").replace(/分野$/, "");
  if (!f) return null;
  const exact = CHANGE_APP_FIELDS.find((x) => x.ja === f);
  if (exact) return exact.key;
  // 「建設業」→ 建設。長い名前から当てる（「自動車整備」と「自動車運送業」など）
  const sorted = [...CHANGE_APP_FIELDS].sort((a, b) => b.ja.length - a.ja.length);
  return sorted.find((x) => f.startsWith(x.ja))?.key ?? null;
}
// 提出書類一覧表の行で使うひな形のキー。在留資格変更許可申請書の行は、その人の分野の版（1号・2号別）。
// ほかの行は1号のキー（2号でも 1-5号・1-6号 などは同じひな形）
export function rowRefFormKey(rowKey: string, field?: string | null): string {
  if (isChangeAppSubmissionRow(rowKey)) {
    const fk = changeAppFieldKey(field);
    if (fk) return changeAppFormKey(rowKey.startsWith("s2") ? 2 : 1, fk);
  }
  return canonicalSubmissionKey(rowKey);
}
// ひな形で作る申請書か（申請書に貼る情報の項目を置ける・日本語だけで作る）
export function isApplicationFormRefKey(key: string): boolean {
  return APPLICATION_FORM_REF_KEYS.has(key) || isChangeAppFormKey(key);
}

// 様式の短い名前（例: 参考様式第1-4号）
export function refFormName(key: string): string {
  if (key in EXTRA_REF_FORMS) return EXTRA_REF_FORMS[key];
  const chg = CHANGE_APP_KEY_RE.exec(key);
  if (chg && isChangeAppFormKey(key)) {
    const f = CHANGE_APP_FIELDS.find((x) => x.key === chg[2]);
    return `在留資格変更許可申請書（特定技能${chg[1]}号・${f?.ja ?? ""}分野）`;
  }
  if (key === "v2-3") return "在留期間更新許可申請書（特定技能2号用）";
  const it = SUBMISSION_ITEMS.find((i) => i.key === key);
  return it ? it.formNo.replace(/（.*$/, "") : key;
}

// 提出書類一覧表に無いが、同じ「ひな形・記入位置」の仕組みで作る様式（キー → 名前）
export const EXTRA_REF_FORMS: Record<string, string> = {
  nozei3: "納税証明書交付請求書（その3）",
  guidance: "事前ガイダンスの確認書",
  orientation: "生活オリエンテーションの確認書",
  // 推薦状の発行に出す書類（大使館・送り出し機関への申請書など）。申請準備の詳細の「推薦状」の行で作る
  suisen: "推薦状の発行に必要な書類",
  // 支援委託契約書（当社と所属機関の契約書。入管には出さない）。
  // 申請準備の「会社に印鑑をもらう書類」で、ひな形・記入位置を登録して2部印刷する
  "shien-itaku": "支援委託契約書",
  // 定期報告書（定期届出）の添付書類の参考様式。定期報告書の賃金台帳の入力画面で
  // ひな形（PDF）と記入位置を登録して、所属機関の情報を書き込んで印刷する
  "teiki-5-17": "誓約書（参考様式第5-17号。一定の基準を満たさない場合）",
  "teiki-1-11-1": "特定技能所属機関概要書（参考様式第1-11-1号）",
  "teiki-1-11-2": "受け入れた中長期在留者リスト（参考様式第1-11-2号）",
  "teiki-1-11-3": "生活相談業務を行った中長期在留者リスト（参考様式第1-11-3号）",
  "teiki-1-23": "特定技能所属機関の役員に関する誓約書（参考様式第1-23号）",
  "teiki-5-16": "誓約書（参考様式第5-16号。一定の基準を満たす場合）",
  "teiki-1-29": "書類の省略に当たっての誓約書（参考様式第1-29号）",
  "teiki-5-7": "報酬支払証明書（参考様式第5-7号）",
  "teiki-riyusho": "理由書（任意様式）",
};

// キーだけで「日本語だけで作る様式」と決まっている様式か。定期報告書の添付書類（teiki-…）は
// 入管に出す日本語の様式なので、本人の国籍の言語の版は要らない（「◯◯語の版がありません」の注意を出さない）。
// 登録済みのひな形から判定する isJapaneseOnlyRefForm とは別（こちらは未登録でも日本語だけ扱い）
export function isJapaneseOnlyFormKey(key: string): boolean {
  return key.startsWith("teiki-") || key === "shien-itaku" || isApplicationFormRefKey(key);
}

// 定期報告書の画面に出す並び（入管の提出資料一覧表のA・Bに合わせたグループ）
export const TEIKI_REF_FORM_GROUPS: { title: string; keys: string[] }[] = [
  {
    title: "A 「一定の基準」を満たさない場合",
    keys: ["teiki-5-17", "teiki-1-11-1", "teiki-1-11-2", "teiki-1-11-3", "teiki-1-23"],
  },
  { title: "B 「一定の基準」を満たす場合", keys: ["teiki-5-16", "teiki-1-29"] },
  { title: "そのほか（必要なとき）", keys: ["teiki-5-7", "teiki-riyusho"] },
];
export const SUISEN_REF_FORM_KEY = "suisen";
// 入管には出さず、本人に署名してもらうだけの書類（申請準備の提出書類一覧表の下に出す）。
// 「本人に署名してもらうページだけ」では、署名ページの印が無ければ全部のページを入れる
export const SIGN_ONLY_REF_FORM_KEYS = ["guidance", "orientation"] as const;
export const NOZEI3_REF_FORM_KEY = "nozei3";

// ひな形を登録できる様式のキーか（所属機関の「参考様式の準備」で追加した様式も含む）
export function isRefFormKey(key: string): boolean {
  return key in EXTRA_REF_FORMS || REF_FORM_ITEMS.some((i) => i.key === key) || isCustomRefFormKey(key) || isChangeAppFormKey(key);
}

// ---- 追加した参考様式 ----
// 提出書類一覧表にまだ無い参考様式を、所属機関の「参考様式の準備」で追加してひな形を先に用意できる。
// あとで一覧表にその様式の行ができたら、その行に紐づける（ひな形を行のキーへ移す）。
// 一覧は app_settings の custom_ref_forms（{ forms: [...] }）に持つ
export const CUSTOM_REF_FORMS_SETTING = "custom_ref_forms";
export interface CustomRefForm {
  key: string; // custom-xxxxxxxx
  name: string; // 様式の名前（例: 参考様式第1-10号）
  label: string; // 書類の名前（例: 技能移転に係る申告書）
  orgSpecific: boolean; // 所属機関ごとに用意する様式か
  created_at: string;
}
export function isCustomRefFormKey(key: string): boolean {
  return /^custom-[a-z0-9]{8,32}$/.test(key);
}
export function normalizeCustomRefForms(v: unknown): CustomRefForm[] {
  const forms = v && typeof v === "object" ? (v as { forms?: unknown }).forms : null;
  if (!Array.isArray(forms)) return [];
  const out: CustomRefForm[] = [];
  for (const f of forms) {
    const o = (f ?? {}) as Record<string, unknown>;
    if (typeof o.key !== "string" || !isCustomRefFormKey(o.key) || out.some((x) => x.key === o.key)) continue;
    out.push({
      key: o.key,
      name: typeof o.name === "string" && o.name.trim() ? o.name.trim() : "追加した参考様式",
      label: typeof o.label === "string" ? o.label.trim() : "",
      orgSpecific: o.orgSpecific === true,
      created_at: typeof o.created_at === "string" ? o.created_at : "",
    });
  }
  return out;
}

// ---- 言語 ----
export const REF_FORM_LANGUAGES = [
  "日本語",
  "ベトナム語",
  "クメール語",
  "インドネシア語",
  "タガログ語",
  "ミャンマー語",
  "タイ語",
  "ネパール語",
  "中国語",
  "英語",
  "モンゴル語",
  "シンハラ語",
  "ウズベク語",
  "ベンガル語",
] as const;

// 国籍 → その人が分かる言語（参考様式の言語の版を選ぶのに使う）
const NATIONALITY_LANGUAGE: [string, string][] = [
  ["ベトナム", "ベトナム語"],
  ["カンボジア", "クメール語"],
  ["インドネシア", "インドネシア語"],
  ["フィリピン", "タガログ語"],
  ["ミャンマー", "ミャンマー語"],
  ["タイ", "タイ語"],
  ["ネパール", "ネパール語"],
  ["中国", "中国語"],
  ["モンゴル", "モンゴル語"],
  ["スリランカ", "シンハラ語"],
  ["ウズベキスタン", "ウズベク語"],
  ["バングラデシュ", "ベンガル語"],
];
export function languageForNationality(nationality: string): string {
  const n = (nationality ?? "").trim();
  return NATIONALITY_LANGUAGE.find(([k]) => n.includes(k))?.[1] ?? "";
}

export interface RefFormTemplate {
  id: string;
  form_key: string; // 提出書類一覧表の書類のキー（例: t1-4-1）
  language: string;
  organization_id?: string | null; // この所属機関だけで使うひな形（null は全員共通。0228）
  pdf_path: string;
  pdf_name: string;
  layout: unknown;
  sign_pages: number[]; // 本人の署名が要るページ（0 始まり）
  updated_at?: string;
}

// その人に使うひな形。
// その所属機関の版（国籍の言語 → 日本語）→ 全員共通の版（国籍の言語 → 日本語）。
// 国籍と違う言語の版（カンボジアの人にインドネシア語の版など）は使わない。
// language を渡したときは国籍ではなくその言語で選ぶ（まとめてダウンロードで言語を選び直したとき）
export function pickRefFormTemplate<T extends Pick<RefFormTemplate, "form_key" | "language" | "organization_id">>(
  templates: T[],
  formKey: string,
  nationality: string,
  orgId?: string | null,
  language?: string | null,
): T | null {
  const lang = language || languageForNationality(nationality);
  const pick = (list: T[]) =>
    (lang && list.find((t) => t.language === lang)) || list.find((t) => t.language === "日本語") || null;
  const form = templates.filter((t) => t.form_key === formKey);
  const own = orgId ? form.filter((t) => t.organization_id === orgId) : [];
  return pick(own) ?? pick(form.filter((t) => !t.organization_id));
}

// ---- 所属機関ごとに用意する参考様式 ----
// 所属機関ごとに書式・中身が違うので、所属機関がわで PDF を登録して記入位置を置く様式（1号のキー。2号の同じ様式も含む）。
// ほかの様式は全員共通の版を使う
// 1-4号・1-5号・1-6号・1-6号別紙・1-17号（支援計画書）・分野参考様式第11-1号（農業・直接雇用の誓約書）
export const ORG_SPECIFIC_REF_FORM_KEYS = ["t1-4-1", "t1-5", "t1-6-1", "t1-6-2", "t1-18", "t3a-2"] as const;
export function isOrgSpecificRefForm(key: string): boolean {
  return (ORG_SPECIFIC_REF_FORM_KEYS as readonly string[]).includes(canonicalSubmissionKey(key));
}

// 所属機関の「参考様式の準備」の一覧に出す様式（提出書類一覧表の参考様式を1号のキーにまとめたもの＋本人に署名してもらう書類）
export function refFormPrepKeys(): string[] {
  const keys = REF_FORM_ITEMS.map((i) => canonicalSubmissionKey(i.key));
  return [...new Set([...keys, ...SIGN_ONLY_REF_FORM_KEYS])];
}

// 様式 × 言語の準備の状況（所属機関別の様式は、その所属機関の版を見る。ほかは全員共通の版を見る）
//  ok        … 登録済みで、記入位置も置いてある
//  nolayout  … 登録済みだが、記入位置がまだ1つも無い
//  missing   … その言語の版が無い（used は今作ると使われる版。無ければ null）
export function refFormPrepCell<T extends Pick<RefFormTemplate, "form_key" | "language" | "organization_id" | "layout">>(
  templates: T[],
  key: string,
  language: string,
  orgId: string,
  orgSpecificOverride?: boolean, // 追加した様式は、追加したときに選んだ区分を使う
): { orgSpecific: boolean; status: "ok" | "nolayout" | "missing"; template: T | null; used: T | null } {
  const orgSpecific = orgSpecificOverride ?? isOrgSpecificRefForm(key);
  const template =
    templates.find(
      (t) => t.form_key === key && t.language === language && (orgSpecific ? t.organization_id === orgId : !t.organization_id),
    ) ?? null;
  if (template) {
    const count = Array.isArray(template.layout) ? template.layout.length : 0;
    return { orgSpecific, status: count > 0 ? "ok" : "nolayout", template, used: template };
  }
  return { orgSpecific, status: "missing", template: null, used: pickRefFormTemplate(templates, key, "", orgId, language) };
}

// 日本語の版だけで登録している様式か（全員共通とこの所属機関の版で見る）。
// 日本語の版だけの様式は日本語で出す様式なので、本人の国籍の言語の版は要らない（登録を促さない）
export function isJapaneseOnlyRefForm<T extends Pick<RefFormTemplate, "form_key" | "language" | "organization_id">>(
  templates: T[],
  key: string,
  orgId: string | null,
): boolean {
  const list = templates.filter((t) => t.form_key === key && (!t.organization_id || t.organization_id === orgId));
  return list.length > 0 && list.every((t) => t.language === "日本語");
}

// アプリに入れてある入管の参考様式（何も記入していない日本語の版。public/forms/ref-forms/）。
// 画面の「アプリに入っている参考様式を登録」で、全員共通・日本語のひな形として登録する（記入位置はそのあと置く）
export const BUNDLED_REF_FORMS: Record<string, string> = {
  "t1-4-1": "t1-4-1.pdf", // 参考様式第1-4号 特定技能外国人の報酬に関する説明書
  "t1-17": "t1-17.pdf", // 参考様式第1-26号 公的義務履行に関する誓約書
  "s2-8": "s2-8.pdf", // 参考様式第1-32号 2号特定技能外国人の業務内容に関する誓約書
  "t3a-2": "t3a-2.pdf", // 分野参考様式第11-1号 農業・直接雇用の誓約書
  "t3a-4": "t3a-4.pdf", // 分野参考様式第11-4号 登録支援機関誓約書
  "v2-3": "v2-3.pdf", // 別記第30号の2様式 在留期間更新許可申請書（特定技能2号用。2026-11-30 に利用者からもらった）
};

// アプリに入れてある参考様式のうち、全員共通・日本語のひな形がまだ登録されていないもの
export function missingBundledRefForms(templates: Pick<RefFormTemplate, "form_key" | "language" | "organization_id">[]): string[] {
  return Object.keys(BUNDLED_REF_FORMS).filter(
    (k) => !templates.some((t) => t.form_key === k && t.language === "日本語" && !t.organization_id),
  );
}

export function normalizeSignPages(v: unknown): number[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.filter((x): x is number => typeof x === "number" && Number.isInteger(x) && x >= 0))].sort((a, b) => a - b);
}

// ---- 1-6号別紙（賃金の支払）の値 ----
// 金額はすべて3桁ごとにカンマ（「約」は様式に書いてあるので付けない）
export const W6_FIELDS = [
  { key: "hourly", label: "1時間当たりの金額（月給・日給のとき）", sample: "1,098" },
  { key: "monthly", label: "1か月当たりの金額（日給・時給のとき）", sample: "191,400" },
  ...[1, 2, 3, 4].flatMap((n) => {
    const c = String.fromCharCode(96 + n);
    return [
      { key: `allow${n}_name`, label: `手当(${c})の名前`, sample: ["通勤", "住宅", "皆勤", "資格"][n - 1] },
      { key: `allow${n}_amount`, label: `手当(${c})の金額`, sample: ["5,000", "10,000", "3,000", "2,000"][n - 1] },
      { key: `allow${n}_method`, label: `手当(${c})の計算方法`, sample: ["実費（上限5,000円）", "毎月定額", "欠勤なしの月に支給", "毎月定額"][n - 1] },
    ];
  }),
  { key: "ot_name", label: "固定残業代の手当の名前（(e)「　手当」）", sample: "固定残業" },
  { key: "ot_amount", label: "固定残業代の金額", sample: "20,000" },
  { key: "ot_hours", label: "固定残業代の時間数（〇時間分の時間外手当）", sample: "15" },
  { key: "ot_over_hours", label: "固定残業代の「〇時間を超える」時間数", sample: "15" },
  { key: "allow_total", label: "諸手当の合計", sample: "5,000" },
  { key: "gross", label: "3. 1か月当たりの支払概算額", sample: "196,000" },
  { key: "tax", label: "4(a) 税金", sample: "3,010" },
  { key: "social", label: "4(b) 社会保険料", sample: "27,323" },
  { key: "employment", label: "4(c) 雇用保険料", sample: "955" },
  { key: "food", label: "4(d) 食費", sample: "15,000" },
  { key: "housing", label: "4(e) 居住費", sample: "20,000" },
  { key: "housing_note", label: "4(e) 居住費の算定方法・説明", sample: "家賃÷入居人数" },
  { key: "utility", label: "4(f) その他（水道光熱費）", sample: "7,000" },
  { key: "other1_name", label: "その他控除1の名前", sample: "通信費" },
  { key: "other1_amount", label: "その他控除1の金額", sample: "2,000" },
  { key: "other2_name", label: "その他控除2の名前", sample: "寮の備品代" },
  { key: "other2_amount", label: "その他控除2の金額", sample: "1,000" },
  { key: "deduct_total", label: "控除する金額（合計）", sample: "51,288" },
  { key: "net", label: "5. 手取り支給額", sample: "144,712" },
] as const;
export type W6Key = (typeof W6_FIELDS)[number]["key"];

// 賃金（区分・金額）と1-6号別紙の内容から、置く項目の値を出す（画面の「約〇〇円」と同じ計算）。
// annualHours は所属機関の年間所定労働時間（別紙に入れていないときに使う）
export function refFormWage6Values(
  wage: { kind: string; amount: number },
  rawDetail: unknown,
  annualHours: number,
): Record<string, string> {
  const detail = normalizeWageDetail(rawDetail);
  const r = calcWageDetail(wage, detail, annualHours);
  // 0円の欄は書かない（空欄のままにする）
  const y = (n: number) => (Math.round(n) === 0 ? "" : formatYen(n));
  const out: Record<string, string> = {
    hourly:
      wage.kind === "月給" && r.annualHours > 0
        ? y((wage.amount * 12) / r.annualHours)
        : wage.kind === "日給"
          ? y(wage.amount / 8)
          : "",
    monthly: (wage.kind === "日給" || wage.kind === "時給") && r.base > 0 ? y(r.base) : "",
    allow_total: y(r.allowanceTotal),
    gross: y(r.gross),
    tax: y(r.tax),
    social: y(r.social),
    employment: y(r.employment),
    food: y(r.food),
    housing: y(r.housing),
    housing_note: detail.housing_note ?? "",
    utility: y(r.utility),
    deduct_total: y(r.deductTotal),
    net: y(r.net),
    ot_amount: detail.fixed_ot_enabled ? y(detail.fixed_ot_amount) : "",
    ot_hours: detail.fixed_ot_enabled && detail.fixed_ot_hours ? String(detail.fixed_ot_hours) : "",
    ot_name: detail.fixed_ot_enabled ? detail.fixed_ot_name : "",
    ot_over_hours: detail.fixed_ot_enabled && fixedOtOverHours(detail) ? String(fixedOtOverHours(detail)) : "",
  };
  detail.allowances.slice(0, 4).forEach((a, i) => {
    out[`allow${i + 1}_name`] = a.name || a.type;
    out[`allow${i + 1}_amount`] = y(a.amount);
    out[`allow${i + 1}_method`] = a.method;
  });
  detail.others.slice(0, 2).forEach((o, i) => {
    out[`other${i + 1}_name`] = o.name;
    out[`other${i + 1}_amount`] = y(o.amount);
  });
  return out;
}

// ---- 書き込む項目 ----
export type RefFormFieldKind =
  | "name"
  | "kana"
  | "birth_seireki"
  | "birth_wareki"
  | "birth_y"
  | "birth_m"
  | "birth_d"
  | "age"
  | "gender"
  | "nationality"
  | "postal"
  | "address"
  | "card_no"
  | "passport_no"
  | "org_name"
  | "org_postal"
  | "org_address"
  | "org_tel"
  | "org_fax"
  | "org_rep"
  | "org_rep_kana"
  | "org_name_en"
  | "org_rep_en"
  | "org_rep_title_en"
  | "org_rep_name_en"
  | "org_corporate_no"
  | "org_holiday_weekly"
  | "org_holiday_other"
  | "org_holiday_year_days"
  | "org_holiday_irregular_unit"
  | "org_holiday_irregular_days"
  | "org_holiday_irregular_other"
  | "org_support_fee"
  | "referral_fee"
  | "so_name"
  | "so_reg_no"
  | "so_address"
  | "so_tel"
  | "so_fax"
  | "so_rep"
  | "so_manager"
  | "so_staff"
  | "today"
  | "today_seireki"
  | "today_y"
  | "today_m"
  | "today_d"
  | "doc_date"
  | "doc_date_seireki"
  | "doc_y"
  | "doc_m"
  | "doc_d"
  | `plan_${PlanDateKey}`
  | "plan_scFrom"
  | "plan_scTo"
  | "sc_period"
  | "docall_y"
  | "my_number"
  | "tax_office"
  | "tax_office_full"
  | "agent_name"
  | "agent_address"
  | "docall_m"
  | "docall_d"
  | "pdoc_y"
  | "pdoc_m"
  | "pdoc_d"
  | "wage_amount"
  | "wage_monthly"
  | "wage_daily"
  | "wage_hourly"
  | "mark_monthly"
  | "mark_daily"
  | "mark_hourly"
  | `w6_${W6Key}`
  | `p117_${P117Key}`
  | "text"
  | "check"
  | "strike"
  | "circle"
  | "circle_male"
  | "circle_spouse_yes"
  | "circle_spouse_no"
  | "circle_female"
  | "photo"
  // 申請書に貼る情報（紙の申請書の順）の項目。ひな形で作る申請書（APPLICATION_FORM_REF_KEYS）用
  | `copy:${string}`
  // 参考様式第1-32号（２号の業務内容の誓約書）の欄の文章（今の画面の「２号の誓約書に貼る文章」と同じ）
  | `p132:${string}`
  // 参考様式第1-11-1号（特定技能所属機関概要書）の所属役員・決算状況・行方不明者数（所属機関の登録内容）
  | `p1111:${string}`;

export const REF_FORM_FIELDS: { kind: RefFormFieldKind; label: string; sample: string; group: string; hidden?: boolean }[] = [
  { kind: "name", label: "氏名", sample: "NGUYEN VAN A", group: "本人" },
  { kind: "kana", label: "フリガナ", sample: "グエン ヴァン ア", group: "本人" },
  { kind: "birth_seireki", label: "生年月日（年月日まとめて・西暦）", sample: "1995年3月8日", group: "本人" },
  { kind: "birth_wareki", label: "生年月日（年月日まとめて・和暦）", sample: "平成7年3月8日", group: "本人" },
  { kind: "birth_y", label: "生年月日の年だけ（西暦）", sample: "1995", group: "本人" },
  { kind: "birth_m", label: "生年月日の月だけ", sample: "3", group: "本人" },
  { kind: "birth_d", label: "生年月日の日だけ", sample: "8", group: "本人" },
  { kind: "age", label: "年齢（書類作成日（支援計画書）の時点・数字だけ）", sample: "31", group: "本人" },
  { kind: "gender", label: "性別（男・女）", sample: "男", group: "本人" },
  { kind: "nationality", label: "国籍", sample: "ベトナム", group: "本人" },
  { kind: "postal", label: "郵便番号（本人）", sample: "〒866-0021", group: "本人" },
  { kind: "address", label: "住所（本人）", sample: "熊本県八代市郡築四番町102-7", group: "本人" },
  { kind: "card_no", label: "在留カード番号", sample: "AB12345678CD", group: "本人" },
  { kind: "passport_no", label: "パスポート番号", sample: "C1234567", group: "本人" },
  { kind: "photo", label: "顔写真（縦4cm×横3cm の枠。作るときにトリミング）", sample: "顔写真", group: "本人" },
  { kind: "org_name", label: "所属機関の名称", sample: "株式会社サンプル農園", group: "所属機関" },
  { kind: "org_postal", label: "所属機関の郵便番号", sample: "〒866-0000", group: "所属機関" },
  { kind: "org_address", label: "所属機関の住所", sample: "熊本県八代市本町1-1-1", group: "所属機関" },
  { kind: "org_tel", label: "所属機関の電話番号", sample: "0965-00-0000", group: "所属機関" },
  { kind: "org_fax", label: "所属機関のFAX番号", sample: "0965-00-0001", group: "所属機関" },
  { kind: "org_rep", label: "代表者の役職・氏名", sample: "代表取締役 山田太郎", group: "所属機関" },
  { kind: "org_rep_kana", label: "代表者のフリガナ", sample: "ヤマダ タロウ", group: "所属機関" },
  { kind: "org_name_en", label: "所属機関の名称（英字）", sample: "Sample Farm Co., Ltd.", group: "所属機関" },
  { kind: "org_rep_en", label: "代表者の役職・氏名（英字）", sample: "President Taro Yamada", group: "所属機関" },
  { kind: "org_rep_title_en", label: "代表者の役職（英字）", sample: "President", group: "所属機関" },
  { kind: "org_rep_name_en", label: "代表者の氏名（英字）", sample: "Taro Yamada", group: "所属機関" },
  { kind: "org_corporate_no", label: "法人番号", sample: "1234567890123", group: "所属機関" },
  { kind: "org_holiday_weekly", label: "休日 定例日の曜日（毎週○曜日の○）", sample: "日", group: "所属機関" },
  { kind: "org_holiday_other", label: "休日 定例日のその他", sample: "企業指定日", group: "所属機関" },
  { kind: "org_holiday_year_days", label: "休日 年間合計休日日数（数字だけ）", sample: "105", group: "所属機関" },
  { kind: "org_holiday_irregular_unit", label: "休日 非定例日の単位（週・月）", sample: "週", group: "所属機関" },
  { kind: "org_holiday_irregular_days", label: "休日 非定例日の日数（数字だけ）", sample: "2", group: "所属機関" },
  { kind: "org_holiday_irregular_other", label: "休日 非定例日のその他", sample: "シフトにより決定", group: "所属機関" },
  // 所属機関の「毎月の支援代（1人あたり月額）」。参考様式第1-25号の「委託料（1名当たりの月額）」など
  { kind: "org_support_fee", label: "支援委託料（1人あたり月額・数字だけ）", sample: "20,000", group: "所属機関" },
  // 1-16号（雇用の経緯に係る説明書）のあっせんの紹介手数料。作るときに金額を入れる（所属機関の「よく使う紹介手数料」から選べる）
  { kind: "referral_fee", label: "紹介手数料（円・数字だけ。作るときに入れる）", sample: "300,000", group: "所属機関" },
  { kind: "so_name", label: "登録支援機関の名称", sample: "VUONG VAN THANH", group: "登録支援機関" },
  { kind: "so_reg_no", label: "登録支援機関の登録番号", sample: "20登-005746", group: "登録支援機関" },
  { kind: "so_address", label: "登録支援機関の住所", sample: "熊本県熊本市東区小山2丁目13-20", group: "登録支援機関" },
  { kind: "so_tel", label: "登録支援機関の電話番号", sample: "050-8890-4000", group: "登録支援機関" },
  { kind: "so_fax", label: "登録支援機関のFAX番号", sample: "050-8890-4001", group: "登録支援機関" },
  { kind: "so_rep", label: "登録支援機関の代表者", sample: "VUONG VAN THANH", group: "登録支援機関" },
  { kind: "so_manager", label: "支援責任者", sample: "VUONG VAN THANH", group: "登録支援機関" },
  { kind: "so_staff", label: "支援担当者", sample: "VUONG VAN THANH", group: "登録支援機関" },
  // 書類作成日（支援計画書）。申請準備の「支援計画書の日付」で保存した日。保存していなければ作った日（今日）。
  // 納税証明書交付請求書など、申請準備の日付を使わない書類では作った日（今日）
  { kind: "today", label: "書類作成日（支援計画書）（令和）", sample: "令和8年11月14日", group: "書類作成日（支援計画書）" },
  { kind: "today_seireki", label: "書類作成日（支援計画書）（西暦）", sample: "2026年11月14日", group: "書類作成日（支援計画書）" },
  { kind: "today_y", label: "書類作成日（支援計画書）の年だけ（西暦）", sample: "2026", group: "書類作成日（支援計画書）" },
  { kind: "today_m", label: "書類作成日（支援計画書）の月だけ", sample: "11", group: "書類作成日（支援計画書）" },
  { kind: "today_d", label: "書類作成日（支援計画書）の日だけ", sample: "14", group: "書類作成日（支援計画書）" },
  // 申請準備の「支援計画書の日付」の書類作成日（全様式共通）。保存していなければ空欄
  { hidden: true, kind: "doc_date", label: "書類作成日（令和）", sample: "令和8年11月14日", group: "日付" },
  { hidden: true, kind: "doc_date_seireki", label: "書類作成日（西暦）", sample: "2026年11月14日", group: "日付" },
  { hidden: true, kind: "doc_y", label: "書類作成日の年だけ（西暦）", sample: "2026", group: "日付" },
  { hidden: true, kind: "doc_m", label: "書類作成日の月だけ", sample: "11", group: "日付" },
  { hidden: true, kind: "doc_d", label: "書類作成日の日だけ", sample: "14", group: "日付" },
  // 申請準備の「支援計画書の日付」の日付。置いたあとに「書き方」（令和・西暦・年・月・日）を選ぶ
  ...PLAN_DATE_FIELDS.map((f) => ({
    kind: `plan_${f.key}` as RefFormFieldKind,
    label: f.label,
    sample: "2026年11月14日",
    group: "支援計画書の日付",
  })),
  // 参考様式第1-25号（支援委託契約書）の契約期間: 支援委託契約日から5年間（申請準備の「支援計画書の日付」の表示と同じ）
  { kind: "plan_scFrom", label: "1-25号 契約期間の始め（支援委託契約日）", sample: "2026年11月12日", group: "支援計画書の日付" },
  { kind: "plan_scTo", label: "1-25号 契約期間の終わり（5年後の前日）", sample: "2031年11月11日", group: "支援計画書の日付" },
  { kind: "sc_period", label: "1-25号 契約期間（〇年〇月〇日から〇年〇月〇日まで）", sample: "2026年11月12日から2031年11月11日まで", group: "支援計画書の日付" },
  // 書類作成日（全様式共通）は「　年　月　日」の欄に置くことが多いので、年・月・日を別の項目でも出す
  { kind: "docall_y", label: "書類作成日（全様式共通）の年だけ（西暦）", sample: "2026", group: "支援計画書の日付" },
  { kind: "docall_m", label: "書類作成日（全様式共通）の月だけ", sample: "11", group: "支援計画書の日付" },
  { kind: "docall_d", label: "書類作成日（全様式共通）の日だけ", sample: "15", group: "支援計画書の日付" },
  // 書類作成日（支援計画書）の年・月・日を別々に置く（「書き方」を選ばなくても置ける）
  { hidden: true, kind: "pdoc_y", label: "書類作成日（支援計画書）の年だけ（西暦）", sample: "2026", group: "支援計画書の日付" },
  { hidden: true, kind: "pdoc_m", label: "書類作成日（支援計画書）の月だけ", sample: "11", group: "支援計画書の日付" },
  { hidden: true, kind: "pdoc_d", label: "書類作成日（支援計画書）の日だけ", sample: "14", group: "支援計画書の日付" },
  // 賃金（外国人詳細の「賃金（1-6号別紙）」の現在の記録）。金額は 3桁ごとにカンマ
  { kind: "wage_amount", label: "賃金の金額（月給・日給・時給どれでも）", sample: "220,000", group: "賃金" },
  { kind: "wage_monthly", label: "月給の金額（月給のときだけ）", sample: "220,000", group: "賃金" },
  { kind: "wage_daily", label: "日給の金額（日給のときだけ）", sample: "9,000", group: "賃金" },
  { kind: "wage_hourly", label: "時給の金額（時給のときだけ）", sample: "1,100", group: "賃金" },
  { kind: "mark_monthly", label: "■ 月給のときだけ（□を塗る）", sample: "■", group: "賃金" },
  { kind: "mark_daily", label: "■ 日給のときだけ（□を塗る）", sample: "■", group: "賃金" },
  { kind: "mark_hourly", label: "■ 時給のときだけ（□を塗る）", sample: "■", group: "賃金" },
  // 1-6号別紙（賃金の支払）。外国人詳細の「賃金（1-6号別紙）」で保存した内容から計算する
  ...W6_FIELDS.map((f) => ({ kind: `w6_${f.key}` as RefFormFieldKind, label: f.label, sample: f.sample, group: "1-6号別紙（賃金の支払）" })),
  // 1-17号 支援計画書に記載する項目（申請準備の「１－１７号の…記載する項目」と同じ値）
  ...P117_FIELDS.map((f) => ({ kind: `p117_${f.key}` as RefFormFieldKind, label: f.label, sample: f.sample, group: "1-17号 支援計画書" })),
  // 証明書類の請求（税務署の納税証明書交付請求書など）で使う項目
  { kind: "my_number", label: "個人番号（1マスに1文字・左詰め）", sample: "123456789012", group: "証明書類の請求" },
  { kind: "tax_office", label: "税務署名（「税務署」を除く。例: 八代）", sample: "八代", group: "証明書類の請求" },
  { kind: "tax_office_full", label: "税務署名（例: 八代税務署）", sample: "八代税務署", group: "証明書類の請求" },
  { kind: "agent_name", label: "代理人の氏名", sample: "野口明菜", group: "証明書類の請求" },
  { kind: "agent_address", label: "代理人の住所", sample: "熊本県熊本市東区小山3-8-87", group: "証明書類の請求" },
  { kind: "text", label: "自由な文字（毎回同じ）", sample: "（文字）", group: "そのほか" },
  { kind: "check", label: "✓ チェック", sample: "✓", group: "そのほか" },
  // 訂正線（横線）。長さは「最大の幅」に持つ（記入位置の画面で右端をドラッグして変える）
  { kind: "strike", label: "― 訂正線（横線）", sample: "", group: "そのほか" },
  { kind: "circle", label: "○ 丸", sample: "○", group: "そのほか" },
  // 性別で○の位置を変える。「男」と「女」の両方に置いておくと、本人の性別の方だけ書き込む
  { kind: "circle_male", label: "○ 丸（男のときだけ）", sample: "○", group: "そのほか" },
  { kind: "circle_spouse_yes", label: "○ 丸（配偶者「有」のときだけ）", sample: "○", group: "そのほか" },
  { kind: "circle_spouse_no", label: "○ 丸（配偶者「無」のときだけ）", sample: "○", group: "そのほか" },
  { kind: "circle_female", label: "○ 丸（女のときだけ）", sample: "○", group: "そのほか" },
  // 申請書に貼る情報（紙の申請書の順）。ひな形で作る申請書（在留期間更新許可申請書など）のときだけ選べる
  ...refFormCopyFieldDefs().map((d) => ({ kind: d.kind as RefFormFieldKind, label: d.label, sample: d.sample, group: d.group })),
  // 参考様式第1-32号の欄の文章。1-32号のひな形のときだけ選べる
  ...refForm132FieldDefs().map((d) => ({ kind: d.kind as RefFormFieldKind, label: d.label, sample: d.sample, group: d.group })),
  // 参考様式第1-11-1号の項目。1-11-1号のひな形のときだけ選べる
  ...P1111_FIELDS.map((d) => ({ kind: d.kind as RefFormFieldKind, label: d.label, sample: d.sample, group: d.group })),
];
// 自由な文字を置いたときの見本。文字を入れないままなら PDF には何も書かない
export const REF_FORM_TEXT_PLACEHOLDER = "（文字）";
export const REF_FORM_FIELD_LABEL = Object.fromEntries(REF_FORM_FIELDS.map((f) => [f.kind, f.label])) as Record<RefFormFieldKind, string>;

export interface RefFormItem {
  id: string;
  kind: RefFormFieldKind;
  page: number; // 0 始まり
  x: number;
  y: number;
  size: number;
  text?: string;
  maxWidth?: number;
  fmt?: RefFormDateFmt; // 支援計画書の日付の書き方（無ければ西暦）
  cell?: number; // 個人番号の1マスの幅（pt）。置いた位置から右へ1マスに1文字ずつ書く
  maxLines?: number; // 「最大の幅」を超えるときに折り返す行数（無ければ1行。住所を2行で書くときなど）
  // 折り返す行数より少ない行で収まるときに、下の行へ寄せて書く（無ければ上の行から書く）
  valign?: "bottom";
  // 「最大の幅」に入らないときも文字を小さくしない（幅は記入位置・作成画面の入力欄の目安にだけ使う）
  noShrink?: boolean;
  // 作成画面で直した中身（自動で入る項目を、その人の分だけ書き換える。空なら書かない）。ひな形には保存しない
  value?: string;
  // 「最大の幅」の右端にそろえて書く（金額を「円」の前に書くときなど）
  align?: "right";
}

// 自動で入る文字の項目か（氏名・日付・所属機関・申請書に貼る情報など）。作成画面で中身と大きさを直せる
export function isRefFormAutoText(kind: RefFormFieldKind): boolean {
  return (
    kind !== "text" &&
    kind !== "photo" &&
    kind !== "check" &&
    kind !== "strike" &&
    !isRefFormCircle(kind) &&
    !isRefFormMark(kind) &&
    !kind.startsWith("p117_check_")
  );
}

// 支援計画書の日付に、計算で出す日付を足す（1-25号の契約期間: 支援委託契約日 → 5年後の前日）
export function withDerivedPlanDates(dates: Record<string, string>): Record<string, string> {
  const out = { ...dates };
  if (/^\d{4}-\d{2}-\d{2}$/.test(dates.con ?? "")) {
    out.scFrom = dates.con;
    out.scTo = contractPeriodEnd(dates.con, SUPPORT_CONTRACT_YEARS);
  }
  return out;
}


// 支援計画書の日付の書き方
export type RefFormDateFmt = "wareki" | "seireki" | "y" | "m" | "d";
export const REF_FORM_DATE_FMTS: { value: RefFormDateFmt; label: string; sample: string }[] = [
  { value: "seireki", label: "西暦（2026年11月14日）", sample: "2026年11月14日" },
  { value: "wareki", label: "令和（令和8年11月14日）", sample: "令和8年11月14日" },
  { value: "y", label: "年だけ（西暦・2026）", sample: "2026" },
  { value: "m", label: "月だけ（11）", sample: "11" },
  { value: "d", label: "日だけ（14）", sample: "14" },
];
const DATE_FMTS = new Set<string>(REF_FORM_DATE_FMTS.map((f) => f.value));
export const isRefFormPlanDate = (k: RefFormFieldKind): k is `plan_${PlanDateKey}` => k.startsWith("plan_");

// 日付（YYYY-MM-DD）を書き方どおりに。空・不正は空欄
export function refFormDateText(date: string | null | undefined, fmt: RefFormDateFmt = "seireki"): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((date ?? "").trim());
  if (!m) return "";
  const [y, mo, d] = [m[1], String(Number(m[2])), String(Number(m[3]))];
  switch (fmt) {
    case "wareki":
      return warekiDate(date ?? "");
    case "y":
      return y;
    case "m":
      return mo;
    case "d":
      return d;
    default:
      return `${y}年${mo}月${d}日`;
  }
}

// 記入位置の画面で見せる見本
export function refFormSampleOf(item: Pick<RefFormItem, "kind" | "text" | "fmt">): string {
  if (isRefFormPlanDate(item.kind)) return REF_FORM_DATE_FMTS.find((f) => f.value === (item.fmt ?? "seireki"))?.sample ?? "";
  const f = REF_FORM_FIELDS.find((x) => x.kind === item.kind);
  // 見本が空の項目は、置いた所が点にならないよう項目の名前を出す
  return f?.sample || f?.label || "";
}

export function normalizeRefFormLayout(v: unknown): RefFormItem[] {
  if (!Array.isArray(v)) return [];
  const kinds = new Set(REF_FORM_FIELDS.map((f) => f.kind));
  const out: RefFormItem[] = [];
  for (const r of v) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    if (typeof o.kind !== "string" || (!kinds.has(o.kind as RefFormFieldKind) && !isCopyKind(o.kind) && !isP132Kind(o.kind) && !isP1111Kind(o.kind))) continue;
    const num = (x: unknown, d: number) => (typeof x === "number" && Number.isFinite(x) ? x : d);
    out.push({
      id: typeof o.id === "string" && o.id ? o.id : `i${out.length}`,
      kind: o.kind as RefFormFieldKind,
      page: Math.max(0, Math.round(num(o.page, 0))),
      x: num(o.x, 0),
      y: num(o.y, 0),
      size: Math.min(40, Math.max(4, num(o.size, 10))),
      text: typeof o.text === "string" ? o.text : undefined,
      maxWidth: typeof o.maxWidth === "number" && o.maxWidth > 0 ? o.maxWidth : undefined,
      fmt: typeof o.fmt === "string" && DATE_FMTS.has(o.fmt) ? (o.fmt as RefFormDateFmt) : undefined,
      cell: typeof o.cell === "number" && o.cell > 0 && o.cell < 100 ? o.cell : undefined,
      maxLines: typeof o.maxLines === "number" && o.maxLines >= 2 && o.maxLines <= 5 ? Math.round(o.maxLines) : undefined,
      valign: o.valign === "bottom" ? "bottom" : undefined,
      noShrink: o.noShrink === true ? true : undefined,
      align: o.align === "right" ? "right" : undefined,
    });
  }
  return out;
}

// 書き込む情報
export interface RefFormData {
  person: {
    name: string;
    kana: string;
    birth: string | null; // YYYY-MM-DD
    gender: string;
    hasSpouse?: string; // 配偶者の有無（有 / 無）。条件つきの○に使う
    nationality: string;
    postalCode: string; // 数字7桁
    address: string;
    cardNo: string;
    passportNo: string;
  };
  org: {
    name: string;
    postalCode: string;
    address: string;
    tel: string;
    fax?: string; // FAX番号（所属機関の登録内容の FAX）
    rep: string;
    repKana: string;
    corporateNo: string;
    // 英字の名称・代表者（所属機関の申込書の情報。無い時は ''）
    nameEn?: string;
    repTitleEn?: string;
    repNameEn?: string;
    // 休日（所属機関 ＞ 求人票に記載する内容 6. 休日）。無い時は ''
    holidayWeekly?: string;
    holidayOther?: string;
    holidayYearDays?: string;
    holidayIrregularUnit?: string;
    holidayIrregularDays?: string;
    holidayIrregularOther?: string;
    // 毎月の支援代（1人あたり月額。所属機関の intake.support_fee）。無い時は ''
    supportFee?: string;
  };
  so: { name: string; regNo: string; address: string; tel: string; fax?: string; rep: string; manager: string; staff: string };
  today: string; // YYYY-MM-DD
  // 書類作成日（申請準備の「支援計画書の日付」の書類作成日。YYYY-MM-DD・無ければ空）
  docDate?: string;
  // 申請準備の「支援計画書の日付」（キー → YYYY-MM-DD）。無ければ空欄
  planDates?: Record<string, string>;
  // 賃金（外国人詳細の「賃金（1-6号別紙）」の現在の記録）。無ければ空欄
  wage?: { kind: string; amount: number } | null;
  // 1-6号別紙（賃金の支払）の値（refFormWage6Values）。無ければ空欄
  wage6?: Record<string, string>;
  // 紹介手数料（円。作るときに入れた金額。数字以外が混じっていてもよい）。無ければ空欄
  referralFee?: string;
  // 1-17号 支援計画書に記載する項目の値（prep117Values）。無ければ空欄
  p117?: Record<string, string>;
  // 申請書に貼る情報（紙の申請書の順）の値（項目の kind → 値。ref-form-copy の copyFieldsOf）
  copy?: Record<string, string>;
  // 参考様式第1-32号の欄の文章（項目の kind → 値。ref-form-132）
  p132?: Record<string, string>;
  // 参考様式第1-11-1号の所属役員・決算状況など（項目の kind → 値。ref-form-1111）
  p1111?: Record<string, string>;
  // 顔写真（外国人詳細の顔写真。JPEG か PNG のファイルの中身）。無ければ貼らない
  photo?: Uint8Array | null;
  // 証明書類の請求で使う値（個人番号・税務署名・代理人）
  myNumber?: string;
  taxOfficeName?: string;
  agent?: { name: string; address: string };
}

const postal = (v: string) => {
  const d = (v ?? "").replace(/[^\d]/g, "");
  return d.length === 7 ? `〒${d.slice(0, 3)}-${d.slice(3)}` : "";
};
const ymd = (v: string | null) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v ?? "");
  return m ? { y: m[1], m: String(Number(m[2])), d: String(Number(m[3])) } : null;
};

export function refFormValue(item: Pick<RefFormItem, "kind" | "text" | "fmt" | "value">, data: RefFormData): string {
  // 作成画面で中身を直した項目は、その文字を書く
  if (item.value !== undefined) return item.value;
  const p = data.person;
  const b = ymd(p.birth);
  // 「書類作成日（支援計画書）」のまとまりの日付。保存した書類作成日、無ければ作った日（今日）
  const t = ymd(data.planDates?.doc || data.today);
  const dd = ymd(data.docDate ?? null);
  const wageIs = (k: string) => (data.wage && data.wage.kind === k ? data.wage.amount.toLocaleString("ja-JP") : "");
  if (isCopyKind(item.kind)) return data.copy?.[item.kind] ?? "";
  if (isP132Kind(item.kind)) return data.p132?.[item.kind] ?? "";
  if (isP1111Kind(item.kind)) return data.p1111?.[item.kind] ?? "";
  switch (item.kind) {
    case "wage_amount":
      return data.wage ? data.wage.amount.toLocaleString("ja-JP") : "";
    case "wage_monthly":
      return wageIs("月給");
    case "wage_daily":
      return wageIs("日給");
    case "wage_hourly":
      return wageIs("時給");
  }
  if (item.kind.startsWith("w6_")) return data.wage6?.[item.kind.slice(3)] ?? "";
  if (item.kind.startsWith("p117_")) return data.p117?.[item.kind.slice(5)] ?? "";
  switch (item.kind) {
    case "my_number": {
      const digits = (data.myNumber ?? "").replace(/[^0-9]/g, "");
      return digits.length === 12 ? digits : "";
    }
    case "tax_office":
      return (data.taxOfficeName ?? "").trim().replace(/税務署$/, "");
    case "tax_office_full":
      return (data.taxOfficeName ?? "").trim();
    case "agent_name":
      return data.agent?.name ?? "";
    case "agent_address":
      return data.agent?.address ?? "";
  }
  if (item.kind === "pdoc_y" || item.kind === "pdoc_m" || item.kind === "pdoc_d") {
    return refFormDateText(data.planDates?.doc, item.kind === "pdoc_y" ? "y" : item.kind === "pdoc_m" ? "m" : "d");
  }
  if (item.kind === "docall_y" || item.kind === "docall_m" || item.kind === "docall_d") {
    // 書類作成日（全様式共通）。保存していなければ書類作成日（支援計画書）、それも無ければ作った日（今日）
    return refFormDateText(
      data.planDates?.docAll || data.planDates?.doc || data.today,
      item.kind === "docall_y" ? "y" : item.kind === "docall_m" ? "m" : "d",
    );
  }
  if (item.kind === "sc_period") {
    const from = refFormDateText(data.planDates?.scFrom);
    const to = refFormDateText(data.planDates?.scTo);
    return from && to ? `${from}から${to}まで` : "";
  }
  if (isRefFormPlanDate(item.kind)) {
    const key = item.kind.slice("plan_".length);
    // 書類作成日は、保存していなければ作った日（今日）。全様式共通は支援計画書の書類作成日 → 今日の順
    const v =
      key === "doc"
        ? data.planDates?.doc || data.docDate || data.today
        : key === "docAll"
          ? data.planDates?.docAll || data.planDates?.doc || data.today
          : (data.planDates?.[key] ?? "");
    return refFormDateText(v, item.fmt);
  }
  switch (item.kind) {
    case "name":
      return p.name;
    case "kana":
      return p.kana;
    case "birth_seireki":
      return birthSeireki(p.birth);
    case "birth_wareki":
      return birthWareki(p.birth);
    case "birth_y":
      return b?.y ?? "";
    case "birth_m":
      return b?.m ?? "";
    case "birth_d":
      return b?.d ?? "";
    case "age": {
      // 書類作成日（支援計画書。無ければ作った日）の時点の満年齢（誕生日の前日までは1つ少ない）
      if (!b || !t) return "";
      const before = Number(t.m) < Number(b.m) || (t.m === b.m && Number(t.d) < Number(b.d));
      const age = Number(t.y) - Number(b.y) - (before ? 1 : 0);
      return age >= 0 ? String(age) : "";
    }
    case "gender":
      return p.gender;
    case "nationality":
      return p.nationality;
    case "postal":
      return postal(p.postalCode);
    case "address":
      return p.address;
    case "card_no":
      return p.cardNo;
    case "passport_no":
      return p.passportNo;
    case "org_name":
      return data.org.name;
    case "org_postal":
      return postal(data.org.postalCode);
    case "org_address":
      return data.org.address;
    case "org_tel":
      return data.org.tel;
    case "org_fax":
      return data.org.fax ?? "";
    case "org_rep":
      return data.org.rep;
    case "org_rep_kana":
      return data.org.repKana;
    case "org_name_en":
      return data.org.nameEn ?? "";
    case "org_rep_en":
      return [data.org.repTitleEn ?? "", data.org.repNameEn ?? ""].map((v) => v.trim()).filter(Boolean).join(" ");
    case "org_rep_title_en":
      return data.org.repTitleEn ?? "";
    case "org_rep_name_en":
      return data.org.repNameEn ?? "";
    case "org_corporate_no":
      return data.org.corporateNo;
    case "org_holiday_weekly":
      return data.org.holidayWeekly ?? "";
    case "org_holiday_other":
      return data.org.holidayOther ?? "";
    case "org_holiday_year_days":
      return data.org.holidayYearDays ?? "";
    case "org_holiday_irregular_unit":
      return data.org.holidayIrregularUnit ?? "";
    case "org_holiday_irregular_days":
      return data.org.holidayIrregularDays ?? "";
    case "org_holiday_irregular_other":
      return data.org.holidayIrregularOther ?? "";
    case "referral_fee": {
      const n = parseYenAmount(data.referralFee ?? "");
      return n > 0 ? n.toLocaleString("ja-JP") : "";
    }
    case "org_support_fee": {
      const n = Number((data.org.supportFee ?? "").replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[^0-9]/g, ""));
      return n > 0 ? n.toLocaleString("ja-JP") : "";
    }
    case "so_name":
      return data.so.name;
    case "so_reg_no":
      return data.so.regNo;
    case "so_address":
      return data.so.address;
    case "so_tel":
      return data.so.tel;
    case "so_fax":
      return data.so.fax ?? "";
    case "so_rep":
      return data.so.rep;
    case "so_manager":
      return data.so.manager;
    case "so_staff":
      return data.so.staff;
    case "doc_date":
      return dd ? warekiDate(data.docDate ?? "") : "";
    case "doc_date_seireki":
      return dd ? `${dd.y}年${dd.m}月${dd.d}日` : "";
    case "doc_y":
      return dd?.y ?? "";
    case "doc_m":
      return dd?.m ?? "";
    case "doc_d":
      return dd?.d ?? "";
    case "today":
      return warekiDate(data.planDates?.doc || data.today);
    case "today_seireki":
      return t ? `${t.y}年${t.m}月${t.d}日` : "";
    case "today_y":
      return t?.y ?? "";
    case "today_m":
      return t?.m ?? "";
    case "today_d":
      return t?.d ?? "";
    case "text": {
      // 文字を入れていない（置いたときの見本「（文字）」のまま）なら何も書かない
      const v = (item.text ?? "").trim();
      return v === REF_FORM_TEXT_PLACEHOLDER ? "" : v;
    }
    default:
      return "";
  }
}

// 見本（記入位置の確認用）
export const REF_FORM_SAMPLE_DATA: RefFormData = {
  copy: refFormCopySampleValues(),
  p132: refForm132SampleValues(),
  p1111: refForm1111SampleValues(),
  person: {
    name: "NGUYEN VAN A",
    kana: "グエン ヴァン ア",
    birth: "1995-03-08",
    gender: "男",
    hasSpouse: "無",
    nationality: "ベトナム",
    postalCode: "8660021",
    address: "熊本県八代市郡築四番町102-7 サンプルハイツ101",
    cardNo: "AB12345678CD",
    passportNo: "C1234567",
  },
  org: {
    name: "株式会社サンプル農園",
    postalCode: "8660000",
    address: "熊本県八代市本町1-1-1",
    tel: "0965-00-0000",
    fax: "0965-00-0001",
    rep: "代表取締役 山田太郎",
    repKana: "ヤマダ タロウ",
    corporateNo: "1234567890123",
    nameEn: "Sample Farm Co., Ltd.",
    repTitleEn: "President",
    repNameEn: "Taro Yamada",
    holidayWeekly: "日",
    holidayOther: "企業指定日",
    holidayYearDays: "105",
    holidayIrregularUnit: "週",
    holidayIrregularDays: "2",
    holidayIrregularOther: "シフトにより決定",
    supportFee: "20000",
  },
  so: {
    name: "VUONG VAN THANH",
    regNo: "20登-005746",
    address: "熊本県熊本市東区小山2丁目13-20 日産共同住宅201号",
    tel: "050-8890-4000",
    fax: "050-8890-4001",
    rep: "VUONG VAN THANH",
    manager: "VUONG VAN THANH",
    staff: "VUONG VAN THANH",
  },
  today: "",
  docDate: "2026-11-14",
  wage: { kind: "月給", amount: 220000 },
  wage6: Object.fromEntries(W6_FIELDS.map((f) => [f.key, f.sample])),
  p117: Object.fromEntries(P117_FIELDS.map((f) => [f.key, f.sample])),
  myNumber: "123456789012",
  taxOfficeName: "八代税務署",
  agent: { name: "野口明菜", address: "熊本県熊本市東区小山3-8-87カームリーハウスB201" },
  planDates: { scFrom: "2026-11-12", scTo: "2031-11-11", docAll: "2026-11-15", doc: "2026-11-14", cond: "2026-11-10", con: "2026-11-12", es: "2026-12-01", apply: "2026-11-20" },
};

// 賃金の種類で塗る□（■）
export const REF_FORM_MARK_KIND: Partial<Record<RefFormFieldKind, string>> = {
  mark_monthly: "月給",
  mark_daily: "日給",
  mark_hourly: "時給",
};
export const isRefFormMark = (k: RefFormFieldKind) => k in REF_FORM_MARK_KIND;

export const isRefFormCircle = (k: RefFormFieldKind) =>
  k === "circle" || k === "circle_male" || k === "circle_female" || k === "circle_spouse_yes" || k === "circle_spouse_no";

// 作るときに外せる○の一覧（見分け用の名前つき）。名前が無いときは「1ページ目の○（2個目）」
export function refFormCircles(layout: RefFormItem[]): { id: string; label: string }[] {
  const circles = layout.filter((i) => isRefFormCircle(i.kind));
  const perPage = new Map<number, number>();
  return circles
    .slice()
    .sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x)
    .map((c) => {
      const n = (perPage.get(c.page) ?? 0) + 1;
      perPage.set(c.page, n);
      const name = (c.text ?? "").trim();
      const cond =
        c.kind === "circle_male"
          ? "（男のときだけ）"
          : c.kind === "circle_female"
            ? "（女のときだけ）"
            : c.kind === "circle_spouse_yes"
              ? "（配偶者「有」のときだけ）"
              : c.kind === "circle_spouse_no"
                ? "（配偶者「無」のときだけ）"
                : "";
      return { id: c.id, label: `${name || `${c.page + 1}ページ目の○（${n}個目）`}${cond}` };
    });
}

// 作るときに外す○（URL の off=テンプレートID:項目ID,...）から、そのひな形の分の項目IDを取り出す
export function refFormOffIds(off: string | null, templateId: string): Set<string> {
  const out = new Set<string>();
  for (const part of (off ?? "").split(",")) {
    const i = part.indexOf(":");
    if (i > 0 && part.slice(0, i) === templateId && part.slice(i + 1)) out.add(part.slice(i + 1));
  }
  return out;
}

// ---- 作成画面で直した分（0230） ----
// 作成画面で、この人の分として入れた文字・動かした位置・外した項目
export interface RefFormEdits {
  texts: Record<string, string>; // 項目ID → 文字（自由な文字）
  moves: Record<string, { x: number; y: number }>; // 項目ID → 位置（pt）
  off: string[]; // 書かない項目ID
  sizes?: Record<string, number>; // 項目ID → 文字の大きさ（pt）。この人の分だけ小さく・大きくした所
}
export const EMPTY_REF_FORM_EDITS: RefFormEdits = { texts: {}, moves: {}, off: [], sizes: {} };

// 文字の大きさ（sizes）は、保存先（ref_form_drafts.moves の jsonb）に入れて残す（列を増やさない）
export const REF_FORM_SIZES_KEY = "__sizes";
export const REF_FORM_MIN_SIZE = 4;
export const REF_FORM_MAX_SIZE = 40;
export function clampRefFormSize(n: number): number {
  return Math.min(REF_FORM_MAX_SIZE, Math.max(REF_FORM_MIN_SIZE, Math.round(n * 2) / 2));
}
// 保存する moves（位置）に文字の大きさを入れたもの
export function refFormMovesForSave(
  moves: Record<string, { x: number; y: number }>,
  sizes: Record<string, number> | undefined,
): Record<string, unknown> {
  return sizes && Object.keys(sizes).length > 0 ? { ...moves, [REF_FORM_SIZES_KEY]: sizes } : { ...moves };
}

// 保存値（jsonb）を読む。形が違うものは捨てる
export function normalizeRefFormEdits(
  v: { texts?: unknown; moves?: unknown; off?: unknown; sizes?: unknown } | null | undefined,
): RefFormEdits {
  const texts: Record<string, string> = {};
  if (v?.texts && typeof v.texts === "object") {
    for (const [k, t] of Object.entries(v.texts as Record<string, unknown>)) if (typeof t === "string") texts[k] = t;
  }
  const moves: Record<string, { x: number; y: number }> = {};
  if (v?.moves && typeof v.moves === "object") {
    for (const [k, m] of Object.entries(v.moves as Record<string, unknown>)) {
      const o = m as { x?: unknown; y?: unknown } | null;
      if (o && typeof o.x === "number" && typeof o.y === "number" && Number.isFinite(o.x) && Number.isFinite(o.y)) {
        moves[k] = { x: o.x, y: o.y };
      }
    }
  }
  const off = Array.isArray(v?.off) ? [...new Set((v.off as unknown[]).filter((x): x is string => typeof x === "string"))] : [];
  // 文字の大きさ: 送られてきた sizes か、保存先の moves の中の __sizes
  const sizes: Record<string, number> = {};
  const rawSizes =
    v?.sizes && typeof v.sizes === "object"
      ? v.sizes
      : v?.moves && typeof v.moves === "object"
        ? (v.moves as Record<string, unknown>)[REF_FORM_SIZES_KEY]
        : null;
  if (rawSizes && typeof rawSizes === "object") {
    for (const [k, n] of Object.entries(rawSizes as Record<string, unknown>)) {
      if (typeof n === "number" && Number.isFinite(n)) sizes[k] = clampRefFormSize(n);
    }
  }
  return { texts, moves, off, sizes };
}

// 作成画面で入れられる項目（自由な文字）か
export const isRefFormEditableText = (k: RefFormFieldKind) => k === "text";

// 自由な文字の最初の値: この人の一時保存 → 所属機関の共通 → 記入位置で決めた文字（見本の「（文字）」は空）
export function refFormInitialText(
  item: Pick<RefFormItem, "id" | "text">,
  draftTexts: Record<string, string>,
  orgTexts: Record<string, string>,
): string {
  if (item.id in draftTexts) return draftTexts[item.id];
  if (item.id in orgTexts) return orgTexts[item.id];
  const t = (item.text ?? "").trim();
  return t === REF_FORM_TEXT_PLACEHOLDER ? "" : t;
}

// 記入位置に、作成画面で直した分（文字・位置・外した項目）を重ねる。
// orgTexts は所属機関の共通の文字（この人の分で入れていない所に使う）
export function applyRefFormEdits(
  layout: RefFormItem[],
  edits: RefFormEdits,
  orgTexts: Record<string, string> = {},
): RefFormItem[] {
  const off = new Set(edits.off);
  return layout
    .filter((i) => !off.has(i.id))
    .map((i) => {
      const m = edits.moves[i.id];
      const sz = edits.sizes?.[i.id];
      const moved = { ...i, ...(m ? { x: m.x, y: m.y } : {}), ...(sz ? { size: sz } : {}) };
      // 顔写真のトリミングは、その人の一時保存の文字（拡大率,横のずれ,縦のずれ）
      if (i.kind === "photo") return i.id in edits.texts ? { ...moved, text: edits.texts[i.id] } : moved;
      // 自動で入る項目を作成画面で直したときは、その中身を書く
      if (isRefFormAutoText(i.kind) && i.id in edits.texts) return { ...moved, value: edits.texts[i.id] };
      return isRefFormEditableText(i.kind) ? { ...moved, text: refFormInitialText(i, edits.texts, orgTexts) } : moved;
    });
}

// 金額の文字（全角・カンマ・「円」入り可）を数字にする。読めなければ 0
export function parseYenAmount(s: string): number {
  const n = Number((s ?? "").replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[^0-9]/g, ""));
  return Number.isFinite(n) ? n : 0;
}

// 所属機関の「よく使う紹介手数料」（「300000、250000」のような書き方）を金額の一覧にする（同じ金額は1つ）
export function parseReferralFeePresets(s: string): number[] {
  // 「250,000」の3桁区切りのカンマは区切りにしない（「300000,250000」のカンマは区切り）
  const t = (s ?? "").replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/(\d),(?=\d{3}(?:\D|$))/g, "$1");
  return [...new Set(t.split(/[,、，\s／/]+/).map(parseYenAmount).filter((n) => n > 0))];
}

// 訂正線の長さ（pt）と太さ（pt）
export const REF_FORM_STRIKE_DEFAULT_LENGTH = 40;
export function refFormStrikeLength(item: Pick<RefFormItem, "maxWidth">): number {
  return item.maxWidth ?? REF_FORM_STRIKE_DEFAULT_LENGTH;
}
export function refFormStrikeThickness(item: Pick<RefFormItem, "size">): number {
  return Math.max(0.5, Math.round(item.size) / 10);
}

// 個人番号の1マスの幅（pt）。入れていなければ文字の大きさの1.5倍
export function refFormCellWidth(item: Pick<RefFormItem, "cell" | "size">): number {
  return item.cell ?? Math.round(item.size * 1.5 * 10) / 10;
}

// 性別で出し分ける○を書き込むか（性別が分からないときはどちらも書かない）
// 条件つきの○を書き込むか（性別・配偶者の有無が分からないときはどちらも書かない）
export function refFormCircleShown(kind: RefFormFieldKind, person: { gender: string; hasSpouse?: string }): boolean {
  if (kind === "circle_spouse_yes" || kind === "circle_spouse_no") {
    const v = (person.hasSpouse ?? "").trim();
    return kind === "circle_spouse_yes" ? v === "有" : v === "無";
  }
  if (kind !== "circle_male" && kind !== "circle_female") return true;
  const g = (person.gender ?? "").trim();
  const sex = g.includes("女") || /^f/i.test(g) ? "female" : g.includes("男") || /^m/i.test(g) ? "male" : "";
  return kind === "circle_male" ? sex === "male" : sex === "female";
}

// ---- 顔写真（申請書の写真欄。縦4cm×横3cm） ----
// 記入位置の枠は「最大の幅」を横幅にし、高さは横幅の 4/3（縦4cm×横3cm）。既定は横3cm
export const REF_FORM_PHOTO_DEFAULT_WIDTH = 85; // pt（30mm ≒ 85pt）
export function refFormPhotoBox(item: Pick<RefFormItem, "maxWidth">): { w: number; h: number } {
  const w = item.maxWidth && item.maxWidth > 0 ? item.maxWidth : REF_FORM_PHOTO_DEFAULT_WIDTH;
  return { w, h: (w * 4) / 3 };
}

// トリミング（作成画面で決める。その人の一時保存の文字として「拡大率,横のずれ,縦のずれ」で残す）。
// 拡大率は 1（枠いっぱい）〜4、ずれは枠の幅・高さに対する割合（写真を右・下へ動かすと正）
export interface RefFormPhotoCrop {
  zoom: number;
  ox: number;
  oy: number;
}
export const REF_FORM_PHOTO_MAX_ZOOM = 4;
export function parseRefFormPhotoCrop(v: string | null | undefined): RefFormPhotoCrop {
  const [z, x, y] = (v ?? "").split(",").map((n) => Number(n));
  const fin = (n: number, d: number) => (Number.isFinite(n) ? n : d);
  return { zoom: Math.min(REF_FORM_PHOTO_MAX_ZOOM, Math.max(1, fin(z, 1))), ox: fin(x, 0), oy: fin(y, 0) };
}
export function formatRefFormPhotoCrop(c: RefFormPhotoCrop): string {
  const r = (n: number) => Math.round(n * 1000) / 1000;
  return `${r(c.zoom)},${r(c.ox)},${r(c.oy)}`;
}

// 枠（w×h）に写真（iw×ih）を置く位置と大きさ（枠の左上からの距離）。
// 拡大率1で枠いっぱい（はみ出す所は切る）。ずれは、枠に空きができないところまでに収める
export function refFormPhotoPlacement(
  box: { w: number; h: number },
  img: { w: number; h: number },
  crop: RefFormPhotoCrop,
): { x: number; y: number; w: number; h: number; crop: RefFormPhotoCrop } {
  const s = Math.max(box.w / img.w, box.h / img.h) * crop.zoom;
  const w = img.w * s;
  const h = img.h * s;
  const maxX = (w - box.w) / 2 / box.w;
  const maxY = (h - box.h) / 2 / box.h;
  const ox = Math.min(maxX, Math.max(-maxX, crop.ox));
  const oy = Math.min(maxY, Math.max(-maxY, crop.oy));
  return { x: (box.w - w) / 2 + ox * box.w, y: (box.h - h) / 2 + oy * box.h, w, h, crop: { zoom: crop.zoom, ox, oy } };
}

// 写真のファイルを PDF に入れる（JPEG・PNG。読めなければ null）
async function embedPhoto(doc: PDFDocument, bytes: Uint8Array | null | undefined): Promise<PDFImage | null> {
  if (!bytes || bytes.length < 4) return null;
  try {
    return bytes[0] === 0x89 && bytes[1] === 0x50 ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
  } catch {
    return null;
  }
}

function drawPhoto(page: PDFPage, item: RefFormItem, image: PDFImage | null | undefined) {
  if (!image) return;
  const { height } = page.getSize();
  const box = refFormPhotoBox(item);
  const pl = refFormPhotoPlacement(box, { w: image.width, h: image.height }, parseRefFormPhotoCrop(item.text));
  const left = item.x;
  const bottom = height - item.y - box.h;
  // 枠の外にはみ出す所は切る（クリップ）
  page.pushOperators(pushGraphicsState(), rectangle(left, bottom, box.w, box.h), clip(), endPath());
  page.drawImage(image, { x: left + pl.x, y: height - item.y - pl.y - pl.h, width: pl.w, height: pl.h });
  page.pushOperators(popGraphicsState());
}

function drawItem(page: PDFPage, font: PDFFont, item: RefFormItem, data: RefFormData, photo?: PDFImage | null) {
  if (item.kind === "photo") {
    drawPhoto(page, item, photo);
    return;
  }
  const black = rgb(0, 0, 0);
  const { height } = page.getSize();
  // ✓（いつも書く／1-17号の住居は選んだ欄だけ）
  const isP117Check = item.kind.startsWith("p117_check_");
  if (item.kind === "check" || isP117Check) {
    if (isP117Check && !refFormValue(item, data)) return;
    const s = item.size;
    const x = item.x;
    const top = height - item.y;
    page.drawLine({ start: { x, y: top - s * 0.55 }, end: { x: x + s * 0.35, y: top - s }, thickness: Math.max(1, s / 8), color: black });
    page.drawLine({ start: { x: x + s * 0.35, y: top - s }, end: { x: x + s, y: top }, thickness: Math.max(1, s / 8), color: black });
    return;
  }
  if (item.kind === "strike") {
    // 置いた所の高さの真ん中に、長さ（最大の幅）の横線を引く。太さは大きさの1/10
    const y = height - item.y - item.size / 2;
    page.drawLine({ start: { x: item.x, y }, end: { x: item.x + refFormStrikeLength(item), y }, thickness: refFormStrikeThickness(item), color: black });
    return;
  }
  if (isRefFormMark(item.kind)) {
    // 本人の賃金の種類のときだけ、□の大きさの■を塗る
    if (data.wage?.kind !== REF_FORM_MARK_KIND[item.kind]) return;
    page.drawRectangle({ x: item.x, y: height - item.y - item.size, width: item.size, height: item.size, color: black });
    return;
  }
  if (isRefFormCircle(item.kind)) {
    if (!refFormCircleShown(item.kind, data.person)) return;
    const r = item.size / 2;
    page.drawEllipse({ x: item.x + r, y: height - item.y - r, xScale: r, yScale: r, borderColor: black, borderWidth: Math.max(0.8, item.size / 18) });
    return;
  }
  // 個人番号: 置いた位置から右へ、1マスに1文字ずつ（マスの真ん中に）書く
  if (isRefFormCellKind(item.kind)) {
    const digits = refFormValue(item, data);
    if (!digits) return;
    const cell = refFormCellWidth(item);
    const ascent = font.heightAtSize(item.size, { descender: false });
    [...digits].forEach((ch, i) => {
      const w = font.widthOfTextAtSize(ch, item.size);
      page.drawText(ch, { x: item.x + i * cell + (cell - w) / 2, y: height - item.y - ascent, size: item.size, font, color: black });
    });
    return;
  }
  const text = refFormValue(item, data).replace(/\s+/g, " ").trim();
  if (!text) return;
  // 記載不要の欄: 文字の代わりに、最大の幅の枠に左下から右上へ斜線を引く
  if (text === REF_FORM_SLASH_VALUE && item.maxWidth) {
    const top = height - item.y + item.size * 0.3;
    const bottom = height - item.y - item.size * 1.3;
    page.drawLine({ start: { x: item.x, y: bottom }, end: { x: item.x + item.maxWidth, y: top }, thickness: 0.8, color: black });
    return;
  }
  // 「最大の幅」を超えるときは、行数（既定1行）までは折り返し、それでも入らなければ文字を小さくする
  const { size, lines } = refFormFitLines(text, item, (t, sz) => font.widthOfTextAtSize(t, sz));
  const ascent = font.heightAtSize(size, { descender: false });
  // 下の行へ寄せるときは、空く行の数だけ下から書き始める（1行で収まるとき下段に書く）
  const skip = refFormLineSkip(item, lines.length);
  lines.forEach((line, i) => {
    // 右寄せ: 最大の幅の右端に文字の終わりをそろえる
    const x = item.align === "right" && item.maxWidth ? item.x + item.maxWidth - font.widthOfTextAtSize(line, size) : item.x;
    page.drawText(line, { x, y: height - item.y - ascent - (i + skip) * size * REF_FORM_LINE_HEIGHT, size, font, color: black });
  });
}

// 書き始めの前に空ける行の数。下の行へ寄せる項目で、行数より少ない行で収まったときだけ空ける
export function refFormLineSkip(item: Pick<RefFormItem, "maxLines" | "valign">, lineCount: number): number {
  if (item.valign !== "bottom") return 0;
  return Math.max(0, (item.maxLines ?? 1) - lineCount);
}

// 折り返したときの行の間隔（文字の大きさの倍率）
export const REF_FORM_LINE_HEIGHT = 1.2;

// 幅に収まるよう1文字ずつ折り返す（日本語の住所などのため単語では区切らない）
export function refFormWrap(text: string, width: number, measure: (t: string) => number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const ch of text) {
    if (line && measure(line + ch) > width) {
      lines.push(line);
      line = ch;
    } else {
      line += ch;
    }
  }
  if (line) lines.push(line);
  return lines;
}

// 書く文字の大きさと行。最大の幅が無ければ1行そのまま。
// 行数（maxLines・既定1）までに収まるまで、0.5pt ずつ小さくする（5pt まで）
export function refFormFitLines(
  text: string,
  item: Pick<RefFormItem, "size" | "maxWidth" | "maxLines" | "noShrink">,
  measure: (t: string, size: number) => number,
): { size: number; lines: string[] } {
  if (!item.maxWidth) return { size: item.size, lines: [text] };
  const maxW = item.maxWidth;
  const n = Math.max(1, item.maxLines ?? 1);
  // 小さくしない項目は、大きさはそのまま（折り返す行数があれば折り返すだけ。入らない分ははみ出す）
  if (item.noShrink) return { size: item.size, lines: n === 1 ? [text] : refFormWrap(text, maxW, (t) => measure(t, item.size)) };
  let size = item.size;
  for (;;) {
    const lines = n === 1 ? [text] : refFormWrap(text, maxW, (t) => measure(t, size));
    const fits = lines.length <= n && lines.every((l) => measure(l, size) <= maxW);
    if (fits || size <= 5) return { size, lines };
    size -= 0.5;
  }
}

// ひな形1つに書き込む
export async function fillRefForm(
  pdfBytes: Uint8Array | ArrayBuffer,
  fontBytes: Uint8Array | ArrayBuffer,
  layout: RefFormItem[],
  data: RefFormData,
  // 作るときに外す項目（○）の id
  offIds?: ReadonlySet<string>,
  // 書き込んだあとに、同じフォントでページを足す（1-17号のうしろの名簿など）
  after?: (doc: PDFDocument, font: PDFFont) => void,
): Promise<PDFDocument> {
  const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(fontBytes, { subset: false });
  const pages = doc.getPages();
  const photo = layout.some((i) => i.kind === "photo") ? await embedPhoto(doc, data.photo) : null;
  for (const item of layout) {
    if (offIds?.has(item.id)) continue;
    const page = pages[item.page];
    if (page) drawItem(page, font, item, data, photo);
  }
  after?.(doc, font);
  return doc;
}

// 何枚もの様式を書き込んで1つのPDFにする（一気にダウンロード用）。
// 様式ごとにフォント（約3.6MB）を入れると様式の数だけ重くなる（8様式で30MB）ので、
// まとめる先のPDFにフォントを1回だけ入れ、様式のページを写してからそこに書き込む
export async function fillRefFormsMerged(
  fontBytes: Uint8Array | ArrayBuffer,
  parts: {
    pdfBytes: Uint8Array | ArrayBuffer;
    layout: RefFormItem[];
    data: RefFormData;
    offIds?: ReadonlySet<string>;
    onlyPages?: number[]; // その様式のこのページだけ（署名ページ）
    after?: (doc: PDFDocument, font: PDFFont) => void; // 書き込んだあとにページを足す（1-17号の名簿）
  }[],
): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  out.registerFontkit(fontkit);
  const font = await out.embedFont(fontBytes, { subset: false });
  // 顔写真は同じ写真なら1回だけ入れる
  const photos = new Map<Uint8Array, PDFImage | null>();
  for (const part of parts) {
    const src = await PDFDocument.load(part.pdfBytes, { ignoreEncryption: true });
    const count = src.getPageCount();
    const idx = (part.onlyPages ?? Array.from({ length: count }, (_, i) => i)).filter((i) => i >= 0 && i < count);
    if (idx.length === 0) continue;
    const copied = await out.copyPages(src, idx);
    // 元のページ番号 → まとめた先のページ
    const pageOf = new Map<number, PDFPage>();
    copied.forEach((p, n) => {
      out.addPage(p);
      pageOf.set(idx[n], p);
    });
    let photo: PDFImage | null = null;
    const pb = part.data.photo;
    if (pb && part.layout.some((i) => i.kind === "photo")) {
      if (!photos.has(pb)) photos.set(pb, await embedPhoto(out, pb));
      photo = photos.get(pb) ?? null;
    }
    for (const item of part.layout) {
      if (part.offIds?.has(item.id)) continue;
      const page = pageOf.get(item.page);
      if (page) drawItem(page, font, item, part.data, photo);
    }
    part.after?.(out, font);
  }
  return out.save();
}

// 書き込んだ様式を1つのPDFにまとめる。onlyPages を渡すと、その様式のそのページだけ（署名ページ）
export async function mergeRefForms(parts: { doc: PDFDocument; onlyPages?: number[] }[]): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  for (const part of parts) {
    const count = part.doc.getPageCount();
    const idx = (part.onlyPages ?? Array.from({ length: count }, (_, i) => i)).filter((i) => i >= 0 && i < count);
    if (idx.length === 0) continue;
    const copied = await out.copyPages(part.doc, idx);
    for (const p of copied) out.addPage(p);
  }
  return out.save();
}

// ダウンロードの種類: one = その様式だけ / all = 「有」の参考様式を一気に / sign = 署名ページだけ
export type RefFormMode = "one" | "all" | "sign";
export function parseRefFormMode(v: unknown): RefFormMode {
  return v === "all" || v === "sign" ? v : "one";
}

export function refFormFileName(mode: RefFormMode, workerName: string, formKey?: string): string {
  const clean = (s: string) => (s ?? "").replace(/[\\/:*?"<>|]+/g, "").replace(/\s+/g, " ").trim();
  const what = mode === "all" ? "参考様式一式" : mode === "sign" ? "署名ページ" : refFormName(formKey ?? "");
  return `${[clean(workerName), what].filter(Boolean).join("_")}.pdf`;
}

// 署名ページだけのときは署名ページの印が無い様式を入れない
export function refFormPagesFor(mode: RefFormMode, signPages: number[], formKey = ""): number[] | undefined {
  if (mode !== "sign") return undefined;
  // 署名だけの書類（事前ガイダンス・生活オリエンテーションの確認書）は、印が無ければ全部のページ
  if (signPages.length === 0 && (SIGN_ONLY_REF_FORM_KEYS as readonly string[]).includes(formKey)) return undefined;
  return signPages;
}

export const REF_FORM_MIGRATION = "0227_ref_form_templates.sql";

