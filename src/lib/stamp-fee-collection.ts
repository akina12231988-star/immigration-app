// 本人負担の収入印紙代を、許可のあとに本人から受け取る（2026-12-13）。
// 申請詳細 ＞ 許可情報の「本人から収入印紙代を受け取る」で、
//   ・振込先の口座案内（国籍別の画像）と、案内の文を本人に送る（送った日を残す）
//   ・受け取った日・金額・受け取り方・メモを残す
// 保存先は immigration_applications.stamp_fee_collection（jsonb。0247）

import type { StampFeePayer } from "@/lib/stamp-fee";

export const STAMP_FEE_COLLECTION_METHODS = ["振込", "現金", "給与から差し引き"] as const;
export type StampFeeCollectionMethod = (typeof STAMP_FEE_COLLECTION_METHODS)[number];

export interface StampFeeCollection {
  guided_on: string | null; // 振込の案内を送った日（YYYY-MM-DD）
  received_on: string | null; // 受け取った日
  amount: number | null; // 受け取った金額（円）
  method: StampFeeCollectionMethod | "";
  memo: string;
  // 本人負担のはずが、あとから会社立替・会社負担に変わったとき（2026-12-14）。
  // 変えた先と変えた日。本人負担のままなら '' / null
  switched_to: StampFeeSwitchTarget | "";
  switched_on: string | null;
}

// 本人負担から切り替えられる先
export const STAMP_FEE_SWITCH_TARGETS = ["会社立替", "会社負担"] as const;
export type StampFeeSwitchTarget = (typeof STAMP_FEE_SWITCH_TARGETS)[number];

export const EMPTY_STAMP_FEE_COLLECTION: StampFeeCollection = {
  guided_on: null,
  received_on: null,
  amount: null,
  method: "",
  memo: "",
  switched_to: "",
  switched_on: null,
};

const ymd = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

export function normalizeStampFeeCollection(v: unknown): StampFeeCollection {
  if (!v || typeof v !== "object" || Array.isArray(v)) return { ...EMPTY_STAMP_FEE_COLLECTION };
  const r = v as Record<string, unknown>;
  const amount = typeof r.amount === "number" && Number.isFinite(r.amount) ? r.amount : null;
  const method = (STAMP_FEE_COLLECTION_METHODS as readonly string[]).includes(r.method as string)
    ? (r.method as StampFeeCollectionMethod)
    : "";
  return {
    guided_on: ymd(r.guided_on),
    received_on: ymd(r.received_on),
    amount,
    method,
    memo: typeof r.memo === "string" ? r.memo : "",
    switched_to: (STAMP_FEE_SWITCH_TARGETS as readonly string[]).includes(r.switched_to as string)
      ? (r.switched_to as StampFeeSwitchTarget)
      : "",
    switched_on: ymd(r.switched_on),
  };
}

// 切り替えを反映した負担（本人負担から切り替えていれば、切り替えた先）
export function effectiveCollectionPayer(
  payer: StampFeePayer | "" | null | undefined,
  c: StampFeeCollection,
): StampFeePayer | "" {
  if (c.switched_to) return c.switched_to;
  return payer ?? "";
}

// 本人から受け取る申請か（収入印紙代が本人負担のとき。会社立替は会社が給与などから受け取るので出さない）
export function needsStampFeeCollection(payer: StampFeePayer | "" | null | undefined): boolean {
  return payer === "本人負担";
}

export type StampFeeCollectionState = "受け取り済み" | "案内済み・受け取り待ち" | "まだ案内していない";

export function stampFeeCollectionState(c: StampFeeCollection): StampFeeCollectionState {
  if (c.received_on) return "受け取り済み";
  if (c.guided_on) return "案内済み・受け取り待ち";
  return "まだ案内していない";
}

// 本人に送る案内の文（Messenger に口座案内の画像と一緒に貼る）
export function stampFeeGuideText(opts: { name: string; amount: number | null; content?: string }): string {
  const amount = opts.amount != null ? `${opts.amount.toLocaleString("ja-JP")}円` : "（金額）円";
  const what = opts.content ? `（${opts.content}）` : "";
  return [
    `${opts.name ? `${opts.name}さん` : ""}`.trim(),
    `在留資格の許可が下りました${what}。おめでとうございます。`,
    `収入印紙代 ${amount} は本人負担です。下の口座に振り込んでください。`,
    "振り込んだら、振込の画面の写真を送ってください。",
  ]
    .filter(Boolean)
    .join("\n");
}

// 申請詳細の見出しなどに出す短い文
export function stampFeeCollectionSummary(c: StampFeeCollection): string {
  if (c.switched_to) return `${c.switched_to}に切り替え済み${c.switched_on ? `（${c.switched_on}）` : ""}・本人からの受け取りは不要`;
  if (c.received_on) {
    const amount = c.amount != null ? ` ${c.amount.toLocaleString("ja-JP")}円` : "";
    return `受け取り済み（${c.received_on}${amount}${c.method ? `・${c.method}` : ""}）`;
  }
  if (c.guided_on) return `案内済み（${c.guided_on}）・受け取り待ち`;
  return "まだ案内していない";
}

// ── 印紙代の受け取り待ちの一覧（2026-12-14）──────────────────────────
// 許可が下りた本人負担の申請のうち、まだ本人から受け取っていないもの。
// 会社立替・会社負担に切り替えた申請と、取下げは出さない。

export interface StampFeeCollectionAppLike {
  id: string;
  name: string;
  workerId?: string | null;
  workerName?: string | null;
  organizationName?: string | null;
  applicationContent?: string;
  status: string;
  approved: boolean;
  approvalDate?: string;
  stampFeeAmount?: number | null;
  stampFeeCollection?: StampFeeCollection;
}

export interface StampFeeCollectionRow {
  id: string;
  name: string;
  workerId: string | null;
  orgName: string;
  content: string;
  approvalDate: string; // 許可日（YYYY-MM-DD。分からなければ ''）
  amount: number | null; // 受け取る金額（受け取った金額 → 許可のときの印紙代）
  state: StampFeeCollectionState;
  guidedOn: string | null;
  receivedOn: string | null;
  days: number | null; // 許可日から今日までの日数
}

const daysBetween = (from: string, to: string): number | null => {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Number.isNaN(a) || Number.isNaN(b) ? null : Math.round((b - a) / 86400000);
};

export function buildStampFeeCollectionRows(
  apps: StampFeeCollectionAppLike[],
  payers: Record<string, StampFeePayer | "">,
  today: string,
): StampFeeCollectionRow[] {
  const rows: StampFeeCollectionRow[] = [];
  for (const a of apps) {
    if (a.status === "取下げ") continue;
    if (!a.approved && a.status !== "許可済" && a.status !== "在留カード受領") continue;
    const c = a.stampFeeCollection ?? EMPTY_STAMP_FEE_COLLECTION;
    if (c.switched_to) continue;
    // 本人負担の申請と、負担が変わっても受け取りの記録が残っている申請
    if (!needsStampFeeCollection(payers[a.id]) && !c.received_on && !c.guided_on) continue;
    const approvalDate = (a.approvalDate ?? "").slice(0, 10);
    rows.push({
      id: a.id,
      name: a.workerName || a.name || "（氏名なし）",
      workerId: a.workerId ?? null,
      orgName: a.organizationName ?? "",
      content: a.applicationContent ?? "",
      approvalDate,
      amount: c.amount ?? a.stampFeeAmount ?? null,
      state: stampFeeCollectionState(c),
      guidedOn: c.guided_on,
      receivedOn: c.received_on,
      days: approvalDate ? daysBetween(approvalDate, today) : null,
    });
  }
  // 受け取り待ちを先に、その中で許可日の古い順（長く待っているものから）
  const rank = (r: StampFeeCollectionRow) => (r.state === "まだ案内していない" ? 0 : r.state === "案内済み・受け取り待ち" ? 1 : 2);
  return rows.sort((x, y) => rank(x) - rank(y) || (rank(x) === 2 ? (y.receivedOn ?? "").localeCompare(x.receivedOn ?? "") : x.approvalDate.localeCompare(y.approvalDate)));
}
