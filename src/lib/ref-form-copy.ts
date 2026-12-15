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
  // 「〇年〇月〇日 から 〇年〇月〇日 まで」（雇用契約期間・派遣期間など）は、開始と終了の年・月・日
  const dates = value.match(/\d{4}年\d{1,2}月\d{1,2}日/g) ?? [];
  if (dates.length >= 2 && n > 3) return ["開始年", "開始月", "開始日", "終了年", "終了月", "終了日"].slice(0, n);
  if (dates.length > 0) return ["年", "月", "日", "8桁（19940108）"].slice(0, n);
  if (/\d{4}年\d{1,2}月/.test(value)) return ["年", "月"].slice(0, n);
  return Array.from({ length: n }, (_, i) => `部品${i + 1}`);
}

// マス（1マスに1文字）で書く番号。数字だけにして、様式の区切りごと（労働保険番号なら 府県・所掌・管轄・基幹番号・枝番号）にも分ける
const BOXED_NUMBERS: { test: RegExp; segs: { name: string; len: number }[] }[] = [
  { test: /法人番号/, segs: [{ name: "13桁", len: 13 }] },
  {
    test: /雇用保険適用事業所番号/,
    segs: [
      { name: "前4桁", len: 4 },
      { name: "中6桁", len: 6 },
      { name: "末尾1桁", len: 1 },
    ],
  },
  {
    test: /労働保険番号/,
    segs: [
      { name: "府県2桁", len: 2 },
      { name: "所掌1桁", len: 1 },
      { name: "管轄2桁", len: 2 },
      { name: "基幹番号6桁", len: 6 },
      { name: "枝番号3桁", len: 3 },
    ],
  },
];
// マスに書く項目（数字だけ・区切りごと）の kind か
export const isCopyCellKind = (k: string): boolean => isCopyKind(k) && /\|(digits|seg\d+)$/.test(k);

// 市町村名から都道府県名と末尾の「市・区・町・村」を外す（様式に「市(区・町・村長)」と印刷されている欄用。
// 八代市 → 八代、熊本県八代市 → 八代、葦北郡芦北町 → 芦北）
export function stripMunicipalSuffix(name: string): string {
  return name
    .trim()
    .replace(/^(東京都|北海道|京都府|大阪府|.{2,3}県)/, "")
    .replace(/^.+?郡/, "")
    .replace(/(市|区|町|村)$/, "");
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
      const add = (suffix: string, label: string, value: string) => {
        defs.push({ kind: `${kind}|${suffix}`, label: `${shown}（${label}）`, sample: value, group: `申請書 ${st}` });
        values[`${kind}|${suffix}`] = value;
      };
      // 番号をマスに書く（数字だけ。区切りごとにも）
      const boxed = BOXED_NUMBERS.find((b) => b.test.test(base));
      if (boxed) {
        const digits = item.value.normalize("NFKC").replace(/\D/g, "");
        add("digits", "マスに1文字ずつ・数字だけ", digits);
        if (boxed.segs.length > 1) {
          let at = 0;
          boxed.segs.forEach((seg, i) => {
            add(`seg${i}`, `マス・${seg.name}`, digits.slice(at, at + seg.len));
            at += seg.len;
          });
        }
      }
      // 協力確認書の提出先: 「市・区・町・村」を外した名前（様式に「市(区・町・村長)」と印刷されている）
      if (/提出先の市町村名/.test(base)) add("city", "市・区・町・村を除く", stripMunicipalSuffix(item.value));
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
    koyo_no: "4301-123456-7",
    rosai_no: "43-1-01-123456-000",
    council_office_submissions: [
      { to: "八代市", on: "2026-04-01" },
      { to: "熊本市", on: "2026-04-02" },
    ],
    council_residence_submissions: [
      { to: "八代市", on: "2026-04-01" },
      { to: "熊本市", on: "2026-04-02" },
    ],
  };
  // 職歴は10件（サンプル農園の2件は1件にまとまる。置ける項目の一覧に「28 職歴（10件目）」まで出す。申請書の欄は6件、足りなければ別紙に書く）
  const older = ["2010", "2011", "2012", "2013", "2014", "2015", "2016", "2017"].map((y, i) => ({
    id: `o${i}`,
    visa: "",
    start: `${y}-04-01`,
    end: `${y}-12-31`,
    org: `サンプル商店${i + 1}（ベトナム）`,
    role: "販売",
    note: "",
  }));
  const histories = [
    ...older,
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
