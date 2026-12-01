// 申請書（在留期間更新許可申請書など）のひな形に置ける項目。
// 申請準備の「申請書に貼る情報」の「紙の申請書の順」と同じ項目（buildApplicationCopyGroups）を、
// 記入位置の項目（kind = "copy:<欄>|<項目名>"。年・月・日などの部品は末尾に "|p<番号>"）として置けるようにする。
// 置ける項目の一覧は、見本のデータで組み立てた一覧から作る（実際の人では件数で増減する項目がある）。

import { buildApplicationCopyGroups, type CopyGroup, type CopyWorker } from "@/lib/application-copy";
import { emptyOrganizationIntake } from "@/lib/organization-intake";

export const COPY_KIND_PREFIX = "copy:";
export const isCopyKind = (k: string): boolean => k.startsWith(COPY_KIND_PREFIX);

// 欄の短い名前（「申請人等作成用 1（在留資格変更許可申請書）」→「申請人等作成用 1」）
const shortTitle = (title: string) => title.replace(/（.*$/, "").trim();
// 1件目だけのときと2件以上のときで項目名が変わる（「（1件目）」が付く）ので、1件目の印は外してそろえる
const normLabel = (label: string) => label.replace(/（1件目）/g, "").trim();

// 部品の名前（年・月・日など）
function partNames(label: string, value: string, n: number): string[] {
  if (/^28 職歴/.test(label)) return ["入社年", "入社月", "退社年", "退社月", "会社名"].slice(0, n);
  if (/^21 /.test(label)) return ["年", "か月"].slice(0, n);
  if (/\d{4}年\d{1,2}月\d{1,2}日/.test(value)) return ["年", "月", "日", "8桁（19940108）"].slice(0, n);
  if (/\d{4}年\d{1,2}月/.test(value)) return ["年", "月"].slice(0, n);
  return Array.from({ length: n }, (_, i) => `部品${i + 1}`);
}

export interface CopyFieldDef {
  kind: string;
  label: string;
  sample: string;
  group: string;
}

// 組み立てた一覧から、項目 → 値（部品ごとにも）を作る。同じ名前の項目（職歴）は2つ目から「#2」を付ける
export function copyFieldsOf(groups: CopyGroup[]): { defs: CopyFieldDef[]; values: Record<string, string> } {
  const defs: CopyFieldDef[] = [];
  const values: Record<string, string> = {};
  for (const g of groups) {
    const st = shortTitle(g.title);
    const seen = new Map<string, number>();
    for (const item of g.items) {
      const base = normLabel(item.label);
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      const name = n > 1 ? `${base}#${n}` : base;
      const kind = `${COPY_KIND_PREFIX}${st}|${name}`;
      const shown = n > 1 ? `${base}（${n}件目）` : base;
      defs.push({ kind, label: shown, sample: item.value, group: `申請書 ${st}` });
      values[kind] = item.value;
      const parts = item.parts ?? [];
      const names = partNames(base, item.value, parts.length);
      parts.forEach((p, i) => {
        const pk = `${kind}|p${i}`;
        defs.push({ kind: pk, label: `${shown}（${names[i]}）`, sample: p, group: `申請書 ${st}` });
        values[pk] = p;
      });
    }
  }
  return { defs, values };
}

// 見本の人（記入位置の画面の見本と、置ける項目の一覧に使う）
const SAMPLE_WORKER: CopyWorker = {
  name: "NGUYEN VAN A",
  kana: "グエン ヴァン ア",
  nationality: "ベトナム",
  birth: "1995-03-08",
  gender: "男",
  has_spouse: "無",
  field: "農業",
  home_address: "THAI BINH - VIET NAM",
  address: "熊本県八代市郡築四番町102-7",
  passport_no: "C1234567",
  passport_expiry_date: "2030-03-30",
  residence_status: "特定技能2号",
  residence_period: "1年",
  residence_permit_date: "2025-12-26",
  residence_expiry_date: "2026-12-26",
  residence_card_no: "AB12345678CD",
  employment_start_on: "2024-05-15",
  specialty_grade: "",
  cert_senmongai_name: "農業技能測定試験（耕種農業全般）",
  cert_senmongai_location: "日本国内",
  cert_nihongo_name: "日本語能力試験",
  cert_nihongo_location: "日本国内",
  cert_nihongo_level: "N4",
  cert_exams: [
    { id: "s1", kind: "senmongai", name: "2号農業技能測定試験", location: "日本国内", level: "", doc_key: "" },
    { id: "n1", kind: "nihongo", name: "日本語能力試験", location: "日本国内", level: "N3", doc_key: "" },
  ],
  criminal_record: "無",
  criminal_record_note: "",
  relatives_in_japan: "無",
};

function sampleGroups(): CopyGroup[] {
  const intake = {
    ...emptyOrganizationIntake(),
    council_office_submissions: [
      { to: "八代市", on: "2026-04-01" },
      { to: "熊本市", on: "2026-04-02" },
    ],
    council_residence_submissions: [
      { to: "八代市", on: "2026-04-01" },
      { to: "熊本市", on: "2026-04-02" },
    ],
  };
  const histories = [
    { id: "h1", visa: "技能実習", start: "2019-04-01", end: "2022-03-31", org: "技能実習（ベトナム）", role: "農業", note: "" },
    { id: "h2", visa: "特定技能1号", start: "2022-04-01", end: "2024-05-14", org: "株式会社サンプル農園", role: "農業", note: "" },
    { id: "h3", visa: "特定技能2号", start: "2024-05-15", end: null, org: "株式会社サンプル農園", role: "農業／畜産農業全般", note: "" },
  ] as Parameters<typeof buildApplicationCopyGroups>[0]["histories"];
  return buildApplicationCopyGroups({
    worker: SAMPLE_WORKER,
    org: {
      name: "株式会社サンプル農園",
      industry: "農業",
      business_category: "耕種農業",
      address: "熊本県八代市郡築一番町1-1",
      contact: "0965-00-0000",
      corporate_no: "1234567890123",
    },
    intake,
    wages: [],
    histories,
    planDates: { doc: "2026-11-15", es: "2026-12-27" },
    desiredStatus: "特定技能2号",
    appType: "更新",
    today: "2026-11-30",
  });
}

let cache: { defs: CopyFieldDef[]; values: Record<string, string> } | null = null;
function sample() {
  if (!cache) cache = copyFieldsOf(sampleGroups());
  return cache;
}
// 置ける項目の一覧（見本の値つき）
export function refFormCopyFieldDefs(): CopyFieldDef[] {
  return sample().defs;
}
// 見本の値（記入位置の画面・見本の PDF 用）
export function refFormCopySampleValues(): Record<string, string> {
  return sample().values;
}
