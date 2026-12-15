import { describe, expect, it } from "vitest";
import { STAMP_FEE_CHOICES, stampFeeAmountLabel } from "./stamp-fee-choice";
import { invoiceStampFee } from "./stamp-fee";

describe("収入印紙代の選択肢と表示", () => {
  it("窓口の金額は 10,000〜75,000円の7つ", () => {
    expect(STAMP_FEE_CHOICES.map((c) => c.counter)).toEqual([10000, 18000, 25000, 33000, 48000, 64000, 75000]);
  });
  it("オンラインの金額も添える", () => {
    expect(stampFeeAmountLabel(33000)).toBe("33,000円（オンラインは 27,000円）");
    expect(stampFeeAmountLabel(27000)).toBe("27,000円（オンライン。窓口は 33,000円）");
    expect(stampFeeAmountLabel(10000)).toBe("10,000円（窓口・オンライン同額）");
    expect(stampFeeAmountLabel(6000)).toBe("6,000円");
    expect(stampFeeAmountLabel(null)).toBe("未入力");
  });
  it("会社立替は名前入りで給与から徴収をお願いする文を備考に出す", () => {
    expect(invoiceStampFee(33000, "会社立替", "JOSE DENVER BARRIENTOS").note).toBe(
      "会社立替でJOSE DENVER BARRIENTOSさんの分は一度、会社に請求しますが、後ほど本人の給与から差し引いて徴収をお願いします。",
    );
  });
});

describe("オンライン申請の決済手数料込みの金額", () => {
  it("表に無い金額はオンラインなら手数料込みとして出す", () => {
    expect(stampFeeAmountLabel(27330, "オンライン")).toBe("27,330円（オンライン・決済手数料込み）");
    expect(stampFeeAmountLabel(27330, "窓口")).toBe("27,330円");
  });
});
