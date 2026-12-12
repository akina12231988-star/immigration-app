import { describe, expect, it } from "vitest";
import { payeasyName } from "./payeasy-name";

describe("決済（ペイジー）で入れる氏名", () => {
  it("英字は最初の語が姓、残りが名。全角・大文字で、名の語は全角の空白でつなぐ", () => {
    expect(payeasyName("VUONG VAN THANH", "ヴォン ヴァン タァン")).toEqual({
      sei: "ＶＵＯＮＧ",
      mei: "ＶＡＮ　ＴＨＡＮＨ",
      seiKana: "ヴォン",
      meiKana: "ヴァン　タァン",
    });
  });
  it("小文字・余分な空白・全角の空白・半角カナ・ひらがな・「・」区切りもそろえる", () => {
    expect(payeasyName(" vuong  van　thanh ", "ｳﾞｫﾝ・ゔぁん　たぁん")).toEqual({
      sei: "ＶＵＯＮＧ",
      mei: "ＶＡＮ　ＴＨＡＮＨ",
      seiKana: "ヴォン",
      meiKana: "ヴァン　タァン",
    });
  });
  it("1語だけなら名は空。未登録は空", () => {
    expect(payeasyName("SOK", "")).toEqual({ sei: "ＳＯＫ", mei: "", seiKana: "", meiKana: "" });
    expect(payeasyName(null, null)).toEqual({ sei: "", mei: "", seiKana: "", meiKana: "" });
  });
});

describe("PAYEASY_PAYER", () => {
  it("決済する人の氏名は VUONG VAN THANH（全角）", async () => {
    const { PAYEASY_PAYER } = await import("./payeasy-name");
    expect(PAYEASY_PAYER).toEqual({ sei: "ＶＵＯＮＧ", mei: "ＶＡＮ　ＴＨＡＮＨ", seiKana: "ヴォン", meiKana: "ヴァン　タァン" });
  });
});
