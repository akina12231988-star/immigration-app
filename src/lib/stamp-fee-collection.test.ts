import { describe, expect, it } from "vitest";
import {
  effectiveCollectionPayer,
  needsStampFeeCollection,
  normalizeStampFeeCollection,
  stampFeeCollectionState,
  stampFeeCollectionSummary,
  stampFeeGuideText,
} from "./stamp-fee-collection";

describe("本人負担の収入印紙代の受け取り", () => {
  it("本人負担のときだけ受け取る（会社立替・会社負担・未設定は出さない）", () => {
    expect(needsStampFeeCollection("本人負担")).toBe(true);
    expect(needsStampFeeCollection("会社立替")).toBe(false);
    expect(needsStampFeeCollection("会社負担")).toBe(false);
    expect(needsStampFeeCollection("")).toBe(false);
  });

  it("保存の中身を読む（形が違うものは捨てる）", () => {
    expect(normalizeStampFeeCollection(null)).toEqual({ guided_on: null, received_on: null, amount: null, method: "", memo: "", switched_to: "", switched_on: null });
    expect(
      normalizeStampFeeCollection({ guided_on: "2026-12-13", received_on: "x", amount: 6000, method: "現金", memo: "受領書あり" }),
    ).toEqual({ guided_on: "2026-12-13", received_on: null, amount: 6000, method: "現金", memo: "受領書あり", switched_to: "", switched_on: null });
    expect(normalizeStampFeeCollection({ method: "カード", amount: "6000" })).toMatchObject({ method: "", amount: null });
  });

  it("状態と見出しの文", () => {
    const c = normalizeStampFeeCollection({});
    expect(stampFeeCollectionState(c)).toBe("まだ案内していない");
    expect(stampFeeCollectionState({ ...c, guided_on: "2026-12-13" })).toBe("案内済み・受け取り待ち");
    const done = { ...c, guided_on: "2026-12-13", received_on: "2026-12-20", amount: 6000, method: "振込" as const };
    expect(stampFeeCollectionState(done)).toBe("受け取り済み");
    expect(stampFeeCollectionSummary(done)).toBe("受け取り済み（2026-12-20 6,000円・振込）");
    expect(stampFeeCollectionSummary({ ...c, guided_on: "2026-12-13" })).toBe("案内済み（2026-12-13）・受け取り待ち");
  });

  it("案内の文に名前・金額・申請内容が入る", () => {
    const t = stampFeeGuideText({ name: "LE VAN TRI", amount: 6000, content: "在留資格の変更許可" });
    expect(t).toContain("LE VAN TRIさん");
    expect(t).toContain("6,000円");
    expect(t).toContain("（在留資格の変更許可）");
    expect(stampFeeGuideText({ name: "", amount: null })).toContain("（金額）円");
  });

  it("本人負担から会社立替・会社負担に切り替えたとき", () => {
    const c = normalizeStampFeeCollection({ switched_to: "会社立替", switched_on: "2026-12-14" });
    expect(c.switched_to).toBe("会社立替");
    expect(normalizeStampFeeCollection({ switched_to: "本人負担" }).switched_to).toBe("");
    expect(effectiveCollectionPayer("本人負担", c)).toBe("会社立替");
    expect(effectiveCollectionPayer("本人負担", normalizeStampFeeCollection({}))).toBe("本人負担");
    expect(stampFeeCollectionSummary(c)).toBe("会社立替に切り替え済み（2026-12-14）・本人からの受け取りは不要");
  });
});
