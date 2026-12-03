// 参考様式第1-11-1号（特定技能所属機関概要書）のひな形に置ける項目と、既定の記入位置。
// 値は所属機関の登録内容（intake）から作る:
//   １ 所属役員        … intake.officers（ふりがな・氏名・役職。6人以上は「別紙のとおり」）
//   ２ 決算状況        … intake.financials（新しい順に 前年度・前々年度・前々々年度）
//   ３(2) 行方不明者数  … intake.missing_ssw・missing_trainee（空なら 0）
// ３(1) 離職状況・４・５（支援計画の全部を委託する場合は記載不要）はアプリに登録が無いので、自由な文字で置く。
// kind は "p1111:<項目>"。

import type { OrganizationIntake } from "@/types/db";
import { sortedFinancialIndices } from "@/lib/organization-intake";
import { normalizeResignCounts } from "@/lib/resign-counts";

export const P1111_KIND_PREFIX = "p1111:";
// この値の項目は、文字の代わりに枠（最大の幅）に斜線を引く（記載不要の欄）
export const REF_FORM_SLASH_VALUE = "／";
export const isP1111Kind = (k: string): boolean => k.startsWith(P1111_KIND_PREFIX);
export const P1111_GROUP = "1-11-1号 所属機関概要書";
export const P1111_FORM_KEY = "teiki-1-11-1";
// 1-11-1号の様式か。定期報告書の 1-11-1号（teiki-1-11-1）のほか、所属機関の「参考様式の準備」で
// 追加した様式（custom-…）でも、名前に「1-11-1」が入っていれば同じ項目・既定の位置を使う
export function isP1111Form(formKey: string, formName?: string): boolean {
  if (formKey === P1111_FORM_KEY) return true;
  const n = (formName ?? "").normalize("NFKC").replace(/[ー−‐―－]/g, "-").replace(/\s/g, "");
  return /1-11-1(?!\d)/.test(n);
}

const FIN_COLS = ["前年度", "前々年度", "前々々年度"] as const;
const FIN_ROWS = [
  { key: "sales", label: "売上高" },
  { key: "ordinary", label: "経常損益" },
  { key: "net", label: "純損益" },
  { key: "assets", label: "純資産" },
] as const;

export interface P1111FieldDef {
  kind: string;
  label: string;
  sample: string;
  group: string;
}

const def = (key: string, label: string, sample: string): P1111FieldDef => ({
  kind: `${P1111_KIND_PREFIX}${key}`,
  label,
  sample,
  group: P1111_GROUP,
});

export const P1111_FIELDS: P1111FieldDef[] = [
  ...[1, 2, 3, 4, 5].flatMap((n) => [
    def(`officer${n}_kana`, `１ 役員${n}のふりがな`, n === 1 ? "やまだ たろう" : ""),
    def(`officer${n}_name`, `１ 役員${n}の氏名`, n === 1 ? "山田 太郎" : ""),
    def(`officer${n}_title`, `１ 役員${n}の役職`, n === 1 ? "代表取締役" : ""),
  ]),
  def("officer_more", "１ 役員が6人以上のとき「別紙のとおり」", "別紙のとおり"),
  ...FIN_COLS.flatMap((col, i) => [
    def(`fin${i}_label`, `２ ${col}はどの年度か（令和◯年分・第◯期）`, i === 0 ? "第12期" : ""),
    ...FIN_ROWS.map((r) => def(`fin${i}_${r.key}`, `２ ${col}の${r.label}（円の前・数字）`, "12,345,678")),
  ]),
  def("resign_jp_vol", "３(1) 日本人労働者の自発的離職者（数字）", "0"),
  def("resign_jp_invol", "３(1) 日本人労働者の非自発的離職者（数字）", "0"),
  def("resign_fr_vol", "３(1) 外国人労働者の自発的離職者（数字）", "1"),
  def("resign_fr_invol", "３(1) 外国人労働者の非自発的離職者（数字）", "0"),
  def("missing_ssw", "３(2) 行方不明者数 特定技能1号及び2号（数字）", "0"),
  def("missing_trainee", "３(2) 行方不明者数 技能実習（数字）", "0"),
];

// カタカナ（半角カナも）をひらがなにする（長音・記号はそのまま）
export function toHiragana(s: string): string {
  return s.normalize("NFKC").replace(/[\u30A1-\u30F6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
}

// 金額を3桁区切りにする（数字以外が入っていればそのまま）
function yen(v: string | null | undefined): string {
  const t = (v ?? "").normalize("NFKC").replace(/[,，\s円]/g, "").trim();
  if (!t) return "";
  if (!/^[-−▲△]?\d+$/.test(t)) return (v ?? "").trim();
  const neg = /^[-−▲△]/.test(t);
  const n = Number(t.replace(/^[-−▲△]/, ""));
  return `${neg ? "-" : ""}${n.toLocaleString("ja-JP")}`;
}

// 決算の年度の名前（個人事業主: 令和◯年分、法人: 第◯期（◯年◯月〜◯年◯月））
function finLabel(f: { year?: string; term?: string; period_from?: string; period_to?: string } | undefined, fiscalKind: string): string {
  if (!f) return "";
  if (fiscalKind === "個人事業主" || (!f.term && f.year)) return f.year ? `令和${f.year}年分` : "";
  const period = f.period_from || f.period_to ? `（${f.period_from ?? ""}〜${f.period_to ?? ""}）` : "";
  return f.term ? `第${f.term}期${period}` : "";
}

// 所属機関の登録内容から、項目 → 値。
// 決算状況は、登録した決算情報を毎回新しい順に並べて前年度・前々年度・前々々年度に入れる
// （新しい年度を所属機関に足せば、自動で1つずつずれる）
export function p1111Values(
  intake: (Pick<OrganizationIntake, "officers" | "financials" | "fiscal_kind" | "missing_ssw" | "missing_trainee"> &
    Partial<Pick<OrganizationIntake, "rep_name" | "rep_kana">>) | null,
  orgName = "",
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!intake) return out;
  // 個人事業主は役員がいないので、①に事業主本人（代表者の氏名・フリガナ。無ければ所属機関の名称）を書き、役職は「代表」。
  // 置く項目は役員1のふりがな・氏名・役職のまま（入る値だけ切り替える）
  const officers =
    intake.fiscal_kind === "個人事業主"
      ? [
          {
            kana: (intake.rep_kana ?? "").trim(),
            name: (intake.rep_name ?? "").replace(/^(代表者?|事業主)[\s　:：]*/, "").trim() || orgName.trim(),
            title: "代表",
            not_involved: false,
          },
        ].filter((o) => o.name)
      : (intake.officers ?? []).filter((o) => (o.name ?? "").trim());
  officers.slice(0, 5).forEach((o, i) => {
    // 様式の欄は「ふりがな」なので、カタカナ（半角も）で登録されていてもひらがなにする
    out[`${P1111_KIND_PREFIX}officer${i + 1}_kana`] = toHiragana((o.kana ?? "").trim());
    out[`${P1111_KIND_PREFIX}officer${i + 1}_name`] = (o.name ?? "").trim();
    out[`${P1111_KIND_PREFIX}officer${i + 1}_title`] = (o.title ?? "").trim();
  });
  out[`${P1111_KIND_PREFIX}officer_more`] = officers.length > 5 ? "別紙のとおり" : "";
  const fins = intake.financials ?? [];
  sortedFinancialIndices(fins, intake.fiscal_kind ?? "", "desc")
    .slice(0, 3)
    .forEach((idx, col) => {
      out[`${P1111_KIND_PREFIX}fin${col}_label`] = finLabel(fins[idx], intake.fiscal_kind ?? "");
      for (const r of FIN_ROWS) out[`${P1111_KIND_PREFIX}fin${col}_${r.key}`] = yen(fins[idx]?.[r.key]);
      if (intake.fiscal_kind === "個人事業主") {
        // 個人事業主は純損益の記載が要らないので斜線を引く
        out[`${P1111_KIND_PREFIX}fin${col}_net`] = REF_FORM_SLASH_VALUE;
        // 貸借対照表が無い年は純資産（元入金）が書けない（評価書を添付する）。斜線にする
        if ((fins[idx] as { no_bs?: boolean } | undefined)?.no_bs) out[`${P1111_KIND_PREFIX}fin${col}_assets`] = REF_FORM_SLASH_VALUE;
      }
    });
  const count = (v: string | null | undefined) => (v ?? "").normalize("NFKC").replace(/[名人\s]/g, "") || "0";
  // ３(1) 離職状況: 定期報告書の画面で確かめて確定した人数
  const rc = normalizeResignCounts((intake as { resign_counts?: unknown }).resign_counts);
  if (rc) {
    out[`${P1111_KIND_PREFIX}resign_jp_vol`] = count(rc.jp_vol);
    out[`${P1111_KIND_PREFIX}resign_jp_invol`] = count(rc.jp_invol);
    out[`${P1111_KIND_PREFIX}resign_fr_vol`] = count(rc.fr_vol);
    out[`${P1111_KIND_PREFIX}resign_fr_invol`] = count(rc.fr_invol);
  }
  out[`${P1111_KIND_PREFIX}missing_ssw`] = count(intake.missing_ssw);
  out[`${P1111_KIND_PREFIX}missing_trainee`] = count(intake.missing_trainee);
  return out;
}

export function refForm1111SampleValues(): Record<string, string> {
  return Object.fromEntries(P1111_FIELDS.map((f) => [f.kind, f.sample]));
}

// ---- 既定の記入位置（入管の様式 参考様式第１－１１－１号・4ページ。座標は左上が原点の pt） ----
// 記入位置の画面の「既定の位置に置く」で、まだ置いていない項目を置く。置いたあとは動かして直せる
type DefaultItem = {
  kind: string;
  page: number;
  x: number;
  y: number;
  size: number;
  maxWidth?: number;
  align?: "right";
  text?: string;
};

export function p1111DefaultLayout(): DefaultItem[] {
  const items: DefaultItem[] = [];
  // １ 所属役員（①〜⑤の行。行の高さ 42.6pt）。ふりがなは点線の上、氏名は点線の下、役職は「役職」の右
  [124.5, 167.1, 209.7, 252.3, 294.9].forEach((top, i) => {
    const n = i + 1;
    items.push({ kind: `${P1111_KIND_PREFIX}officer${n}_kana`, page: 0, x: 262, y: top + 1.5, size: 7, maxWidth: 160 });
    items.push({ kind: `${P1111_KIND_PREFIX}officer${n}_name`, page: 0, x: 262, y: top + 17, size: 11, maxWidth: 160 });
    items.push({ kind: `${P1111_KIND_PREFIX}officer${n}_title`, page: 0, x: 470, y: top + 16, size: 9, maxWidth: 88 });
  });
  // ２ 決算状況（「円」の前に右寄せ）
  const cols = [
    { x: 175, w: 120 },
    { x: 310, w: 111 },
    { x: 437, w: 111 },
  ];
  const rowsY = [426.4, 446.8, 467.2, 487.4];
  cols.forEach((c, i) => {
    FIN_ROWS.forEach((r, j) => {
      items.push({ kind: `${P1111_KIND_PREFIX}fin${i}_${r.key}`, page: 0, x: c.x, y: rowsY[j], size: 9, maxWidth: c.w, align: "right" });
    });
  });
  // ３(1) 離職状況（「名」の前に右寄せ。自発的＝左の列、非自発的＝右の列）
  items.push({ kind: `${P1111_KIND_PREFIX}resign_jp_vol`, page: 0, x: 300, y: 619.1, size: 9, maxWidth: 58, align: "right" });
  items.push({ kind: `${P1111_KIND_PREFIX}resign_jp_invol`, page: 0, x: 490, y: 619.1, size: 9, maxWidth: 60, align: "right" });
  items.push({ kind: `${P1111_KIND_PREFIX}resign_fr_vol`, page: 0, x: 300, y: 645.1, size: 9, maxWidth: 58, align: "right" });
  items.push({ kind: `${P1111_KIND_PREFIX}resign_fr_invol`, page: 0, x: 490, y: 645.1, size: 9, maxWidth: 62, align: "right" });
  // ３(2) 行方不明者数（「名」の前に右寄せ）
  items.push({ kind: `${P1111_KIND_PREFIX}missing_ssw`, page: 0, x: 300, y: 677.7, size: 9, maxWidth: 58, align: "right" });
  items.push({ kind: `${P1111_KIND_PREFIX}missing_trainee`, page: 0, x: 300, y: 718.5, size: 9, maxWidth: 58, align: "right" });
  // 4ページ目: 作成日（年・月・日の前）・所属機関の名称・作成責任者
  items.push({ kind: "docall_y", page: 3, x: 395, y: 80, size: 10, maxWidth: 36, align: "right" });
  items.push({ kind: "docall_m", page: 3, x: 462, y: 80, size: 10, maxWidth: 29, align: "right" });
  items.push({ kind: "docall_d", page: 3, x: 512, y: 80, size: 10, maxWidth: 29, align: "right" });
  items.push({ kind: "org_name", page: 3, x: 392, y: 100.2, size: 10, maxWidth: 170 });
  items.push({ kind: "org_rep", page: 3, x: 392, y: 140.2, size: 10, maxWidth: 170 });
  return items;
}
