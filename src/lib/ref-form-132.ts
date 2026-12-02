// 参考様式第1-32号（２号特定技能外国人の業務内容に関する誓約書）のひな形に置ける項目。
// 今の画面の「２号の誓約書に貼る文章」（buildSsw2PledgeCopy）と同じ組み立てで、様式の欄ごとの文章を
// 記入位置の項目（kind = "p132:<見出し>|<欄>"。年・月・日・氏名などの部品は末尾に "|<部品名>"）として置けるようにする。

import { buildSsw2PledgeCopy, type PledgeCopySection, type Ssw2PledgeInput } from "@/lib/ssw2-pledge";
import { EMPTY_SSW2_DUTIES } from "@/lib/org-ssw2-duties";
import type { Ssw2Instructee } from "@/lib/ssw2-instructees";

export const P132_KIND_PREFIX = "p132:";
export const isP132Kind = (k: string): boolean => k.startsWith(P132_KIND_PREFIX);
export const P132_GROUP = "1-32号 業務内容の誓約書";
// マス（1マスに1文字）で書く項目（対象者の在留カード番号）
export const isP132CellKind = (k: string): boolean => isP132Kind(k) && k.endsWith("|在留カード番号");
// 1-32号のひな形のキー（2号の変更申請の行。2号の更新の行も同じひな形）
export const P132_FORM_KEY = "s2-8";

// 見出しの短い名前（「１　当該２号…」→「１」・「冒頭の文章」→「冒頭」・「最後の署名欄」→「署名欄」）
const shortTitle = (title: string) => {
  const t = title.trim();
  const m = /^([０-９0-9]+)/.exec(t);
  if (m) return m[1];
  return t.replace(/^最後の/, "").replace(/の文章$/, "");
};
// 欄の名前（かぎかっこと「の右の欄」を外す。冒頭の空欄は「２号特定技能外国人の氏名」）
const shortWhere = (where: string) =>
  /との間で/.test(where)
    ? "２号特定技能外国人の氏名（冒頭の空欄）"
    : where.replace(/「/g, " ").replace(/」/g, "").replace(/の右の欄$/, "").trim();

export interface P132FieldDef {
  kind: string;
  label: string;
  sample: string;
  group: string;
}

export function p132FieldsOf(sections: PledgeCopySection[]): { defs: P132FieldDef[]; values: Record<string, string> } {
  const defs: P132FieldDef[] = [];
  const values: Record<string, string> = {};
  for (const sec of sections) {
    const st = shortTitle(sec.title);
    for (const item of sec.items) {
      // 本人が自分で書く署名欄は置かない
      // （「事業所及び所属部署名」も「署名」で終わるので、欄の名前そのもので見分ける）
      if (/外国人の署名$/.test(item.where.replace(/[「」]/g, ""))) continue;
      const w = shortWhere(item.where);
      const kind = `${P132_KIND_PREFIX}${st}|${w}`;
      defs.push({ kind, label: `${st} ${w}`, sample: item.value, group: P132_GROUP });
      values[kind] = item.value;
      for (const p of item.parts ?? []) {
        const pk = `${kind}|${p.label}`;
        defs.push({ kind: pk, label: `${st} ${w}（${p.label}）`, sample: p.value, group: P132_GROUP });
        values[pk] = p.value;
      }
    }
  }
  return { defs, values };
}

// 見本（記入位置の画面と、置ける項目の一覧に使う）。様式の対象者の枠は①〜⑤なので5人
const SAMPLE_INSTRUCTEES: Ssw2Instructee[] = Array.from({ length: 5 }, (_, i) => ({
  id: `s${i}`,
  worker_id: "w",
  target_worker_id: null,
  name: `NGUYEN VAN ${String.fromCharCode(66 + i)}`,
  residence_card_no: `AB1234567${i}CD`,
  office: "本社農場 栽培部",
  position: "作業員",
  duties: "露地野菜の栽培作業",
  sort_order: i,
  created_at: "",
  updated_at: "",
}));

export const P132_SAMPLE_INPUT: Ssw2PledgeInput = {
  workerName: "NGUYEN VAN A",
  orgName: "株式会社サンプル農園",
  authorName: "代表取締役 山田太郎",
  filledOn: "2026-11-15",
  duties: {
    ...EMPTY_SSW2_DUTIES,
    department: "栽培部",
    position: "班長",
    duties: "露地野菜の栽培管理（作付計画・作業工程の管理・後進の指導）",
    difference: "1号特定技能外国人への作業指導と工程管理を行う",
  },
  instructees: SAMPLE_INSTRUCTEES,
};

let cache: { defs: P132FieldDef[]; values: Record<string, string> } | null = null;
function sample() {
  if (!cache) cache = p132FieldsOf(buildSsw2PledgeCopy(P132_SAMPLE_INPUT));
  return cache;
}
export function refForm132FieldDefs(): P132FieldDef[] {
  return sample().defs;
}
export function refForm132SampleValues(): Record<string, string> {
  return sample().values;
}
// 実際の人の値
export function refForm132Values(input: Ssw2PledgeInput): Record<string, string> {
  return p132FieldsOf(buildSsw2PledgeCopy(input)).values;
}
