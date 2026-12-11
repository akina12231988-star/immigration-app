// オンライン申請の手数料の決済（銀行決済・ATM（ペイジー））で入れる氏名。
// 審査完了のあと、決済の画面で「姓・名・姓（カナ）・名（カナ）」を全角で入れる（2026-12-11）。
//   姓      … 英字の氏名の最初の語（全角・大文字）。例: ＶＵＯＮＧ
//   名      … 残りの語を全角の空白でつなぐ。例: ＶＡＮ　ＴＨＡＮＨ
//   姓（カナ）… カナの最初の語（全角カタカナ）。例: ヴォン
//   名（カナ）… 残りの語を全角の空白でつなぐ。例: ヴァン　タァン
// 英字・カナとも、空白（半角・全角）か「・」で区切った語の最初を姓にする（パスポートの氏名の順）。

import { toZenkaku, upperName } from "@/lib/online-application";

export interface PayeasyName {
  sei: string;
  mei: string;
  seiKana: string;
  meiKana: string;
}

const words = (s: string) => s.split(/[\s　・･]+/).filter(Boolean);

// ひらがな → カタカナ（半角カナは NFKC で全角にしてから）
function toKatakana(s: string): string {
  return s.normalize("NFKC").replace(/[ぁ-ゖ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 0x60));
}

export function payeasyName(name: string | null | undefined, kana: string | null | undefined): PayeasyName {
  const en = words(upperName(name));
  const ka = words(toKatakana(kana ?? ""));
  return {
    sei: toZenkaku(en[0] ?? ""),
    mei: en.slice(1).map((w) => toZenkaku(w)).join("　"),
    seiKana: ka[0] ?? "",
    meiKana: ka.slice(1).join("　"),
  };
}

// 決済する人の氏名。手数料の決済はいつもこの人の名義でするので、どの申請でもこの氏名を出す（2026-12-11）
export const PAYEASY_PAYER: PayeasyName = payeasyName("VUONG VAN THANH", "ヴォン ヴァン タァン");
