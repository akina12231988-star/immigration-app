// 許可が下りたときに入れる収入印紙代の選択肢と表示。
// 通知書受付（/notices/search）で金額を選び、許可のお知らせ画像・請求書作成で使う。
// 金額は在留期間ごとの手数料（窓口の金額）を並べ、オンライン申請の金額も添えて出す

import { STAMP_FEE_BANDS } from "@/lib/estimate";

export type StampFeeMethodChoice = "窓口" | "オンライン";

export interface StampFeeChoice {
  key: string; // 在留期間の区分（1年 など）
  counter: number; // 窓口（収入印紙）の金額
  online: number; // オンライン申請の金額
}

export const STAMP_FEE_CHOICES: StampFeeChoice[] = STAMP_FEE_BANDS.map((b) => ({
  key: b.key,
  counter: b.counter,
  online: b.online,
}));

const yen = (n: number) => `${n.toLocaleString("ja-JP")}円`;

// 保存した金額から、どの区分のどちらの金額か（窓口の金額を優先して探す）
export function stampFeeChoiceOf(amount: number | null | undefined): { choice: StampFeeChoice; method: StampFeeMethodChoice } | null {
  if (amount == null) return null;
  const counter = STAMP_FEE_CHOICES.find((c) => c.counter === amount);
  if (counter) return { choice: counter, method: "窓口" };
  const online = STAMP_FEE_CHOICES.find((c) => c.online === amount);
  return online ? { choice: online, method: "オンライン" } : null;
}

// 許可のお知らせなどに出す金額の文（オンラインの金額も添える）。
// 例: 33,000円（オンラインは 27,000円）／27,000円（オンライン。窓口は 33,000円）。
// オンライン申請で表に無い金額は、入管メールに書かれた決済手数料込みの金額として出す
export function stampFeeAmountLabel(amount: number | null | undefined, appMethod?: string | null): string {
  if (amount == null) return "未入力";
  if (amount <= 0) return "なし";
  const hit = stampFeeChoiceOf(amount);
  if (!hit) return appMethod === "オンライン" ? `${yen(amount)}（オンライン・決済手数料込み）` : yen(amount);
  const { choice, method } = hit;
  if (choice.counter === choice.online) return `${yen(amount)}（窓口・オンライン同額）`;
  return method === "窓口"
    ? `${yen(amount)}（オンラインは ${yen(choice.online)}）`
    : `${yen(amount)}（オンライン。窓口は ${yen(choice.counter)}）`;
}
