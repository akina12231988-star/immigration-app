// 参考様式第1-11-1号「３(1) 過去1年における特定技能外国人と同種の業務に従事する労働者の離職状況」。
// 外国人労働者は、退職の記録（随時報告書）の「自己都合」＝自発的離職者、「会社都合」＝非自発的離職者で数える。
// 日本人労働者はアプリに退職の記録が無いので、所属機関に聞いて入力する。
// 定期報告書の画面で一覧を確かめて人数を確定すると、所属機関の登録内容（intake.resign_counts）に残り、1-11-1号に入る

export interface ResignCounts {
  fy: number; // 何年度の分か（4月〜翌3月）
  jp_vol: string; // 日本人 自発的離職者
  jp_invol: string; // 日本人 非自発的離職者
  fr_vol: string; // 外国人 自発的離職者
  fr_invol: string; // 外国人 非自発的離職者
  checked_on: string; // 確定した日 YYYY-MM-DD
}

export interface ResignationLike {
  id: string;
  worker_id: string;
  kind: string; // 自己都合 / 会社都合
  leaving_on: string | null;
  reason?: string;
  residence_status?: string;
  worker_name?: string;
}

export interface ResignListRow extends ResignationLike {
  voluntary: boolean; // 自発的離職（自己都合）
}

// 対象年度（fy年4月1日〜翌年3月31日）に退職した人の一覧（退職日の順）と人数
export function resignationsInFiscalYear(
  list: ResignationLike[],
  fy: number,
): { rows: ResignListRow[]; vol: number; invol: number } {
  const from = `${fy}-04-01`;
  const to = `${fy + 1}-03-31`;
  const rows = list
    .filter((r) => !!r.leaving_on && r.leaving_on >= from && r.leaving_on <= to)
    .map((r) => ({ ...r, voluntary: r.kind !== "会社都合" }))
    .sort((a, b) => (a.leaving_on ?? "").localeCompare(b.leaving_on ?? ""));
  return { rows, vol: rows.filter((r) => r.voluntary).length, invol: rows.filter((r) => !r.voluntary).length };
}

export function normalizeResignCounts(v: unknown): ResignCounts | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const fy = typeof o.fy === "number" ? o.fy : Number(o.fy);
  if (!Number.isFinite(fy)) return null;
  const s = (x: unknown) => (typeof x === "string" ? x : typeof x === "number" ? String(x) : "");
  return {
    fy,
    jp_vol: s(o.jp_vol),
    jp_invol: s(o.jp_invol),
    fr_vol: s(o.fr_vol),
    fr_invol: s(o.fr_invol),
    checked_on: s(o.checked_on),
  };
}
