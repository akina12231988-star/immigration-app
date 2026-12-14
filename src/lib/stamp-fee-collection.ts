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
