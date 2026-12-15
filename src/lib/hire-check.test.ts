import { describe, expect, it } from "vitest";
import { amountText, daysSince, hireConditionMessage, housingQuestionText, newHireStatusOfPrep, normalizeHireCheck, pickNewHireWage, thanhAskState } from "./hire-check";

describe("hireConditionMessage（所属機関への文章）", () => {
  it("給与の形態と住居がそろわないと作らない", () => {
    expect(hireConditionMessage("NGUYEN VAN A", "", "社宅")).toBeNull();
    expect(hireConditionMessage("NGUYEN VAN A", "時給制", "")).toBeNull();
  });
  it("時給制・社宅", () => {
    const t = hireConditionMessage("NGUYEN VAN A", "時給制", "社宅")!;
    expect(t).toContain("お世話になっております。");
    expect(t).toContain("NGUYEN VAN Aさんの採用を聞きました。");
    expect(t).toContain("この方の時給の金額と、社宅の家賃・光熱費などの費用を教えていただけますか？");
  });
  it("月給制・自分で契約", () => {
    const t = hireConditionMessage("NGUYEN VAN A", "月給制", "自分で契約")!;
    expect(t).toContain("この方の月給の金額を教えていただけますか？");
    expect(t).toContain("もし住宅手当をご検討されている場合は、教えていただけると助かります。");
    expect(t).not.toContain("ご負担の有無");
  });
});

describe("normalizeHireCheck・housingQuestionText", () => {
  it("知らない値は捨てる", () => {
    expect(normalizeHireCheck({ housing: "x", resume_path: "p" })).toMatchObject({ housing: "", resume_path: "p" });
    expect(normalizeHireCheck(null).housing).toBe("");
  });
  it("THANHへの質問（印紙代が未設定なら一緒に聞く）", () => {
    expect(housingQuestionText({ askStampFee: true })).toBe(
      "@Vương Văn Thanh\n印紙代は\n本人負担？会社負担？\n\n居住場所は\n本人契約のアパート？社宅に住む？",
    );
    expect(housingQuestionText({ askStampFee: false })).toBe("@Vương Văn Thanh\n居住場所は\n本人契約のアパート？社宅に住む？");
  });
});

describe("thanhAskState（THANHに聞いた状況）", () => {
  it("まだ聞いていない・返答待ち・返答あり", () => {
    expect(thanhAskState({ thanh_asked_on: null, housing: "" }, false)).toBe("notAsked");
    expect(thanhAskState({ thanh_asked_on: "2026-11-08", housing: "" }, true)).toBe("waiting");
    // 居住場所の答えがあっても、聞いた印紙代の答えがまだなら返答待ち
    expect(thanhAskState({ thanh_asked_on: "2026-11-08", housing: "社宅" }, false)).toBe("waiting");
    expect(thanhAskState({ thanh_asked_on: "2026-11-08", housing: "社宅" }, true)).toBe("answered");
  });
  it("daysSince", () => {
    expect(daysSince("2026-11-05", "2026-11-08")).toBe(3);
    expect(daysSince(null, "2026-11-08")).toBeNull();
  });
});

describe("所属機関で決まっている新人の時給・居住費用", () => {
  it("時給と社宅の費用が決まっていれば、確認の文にする", () => {
    const t = hireConditionMessage("NGUYEN VAN A", "時給制", "社宅", { wage: "1100", housingCost: "家賃 月2万円・光熱費は実費" })!;
    expect(t).toContain("この方の時給は1,100円、社宅の家賃・光熱費などは「家賃 月2万円・光熱費は実費」でよろしいでしょうか？");
    expect(t).not.toContain("教えていただけますか");
  });
  it("時給だけ決まっていれば、費用は聞く", () => {
    const t = hireConditionMessage("A", "時給制", "社宅", { wage: "1,100" })!;
    expect(t).toContain("この方の時給は1,100円でよろしいでしょうか？");
    expect(t).toContain("社宅の家賃・光熱費などの費用を教えていただけますか？");
  });
  it("費用だけ決まっていれば、時給は聞く", () => {
    const t = hireConditionMessage("A", "月給制", "社宅", { housingCost: "家賃2万円" })!;
    expect(t).toContain("この方の月給の金額を教えていただけますか？");
    expect(t).toContain("社宅の家賃・光熱費などは「家賃2万円」でよろしいでしょうか？");
  });
  it("自分で契約なら社宅の費用は入れない", () => {
    const t = hireConditionMessage("A", "時給制", "自分で契約", { wage: "1000円（試用期間3か月）", housingCost: "家賃2万円" })!;
    expect(t).toContain("この方の時給は1000円（試用期間3か月）でよろしいでしょうか？");
    expect(t).not.toContain("家賃2万円");
  });
  it("amountText", () => {
    expect(amountText("１１００")).toBe("1,100円");
    expect(amountText(" 200,000 ")).toBe("200,000円");
    expect(amountText("1,100円")).toBe("1,100円");
  });
  it("申請種別から在留資格を決め、その行（無ければ共通）を選ぶ", () => {
    expect(newHireStatusOfPrep("特定技能申請準備中")).toBe("特定技能1号");
    expect(newHireStatusOfPrep("特定技能2号申請準備中")).toBe("特定技能2号");
    expect(newHireStatusOfPrep("特定活動（特定技能２号移行準備のため）準備中")).toBe("特定活動");
    expect(newHireStatusOfPrep("", "特定活動")).toBe("特定活動");
    expect(newHireStatusOfPrep("")).toBe("");
    const rules = [
      { status: "共通", amount: "1000" },
      { status: "特定技能1号", amount: "1100" },
      { status: "特定活動", amount: "" },
    ];
    expect(pickNewHireWage(rules, "特定技能1号")?.amount).toBe("1100");
    expect(pickNewHireWage(rules, "特定活動")?.amount).toBe("1000");
    expect(pickNewHireWage([{ status: "特定技能1号", amount: "1100" }], "特定技能2号")).toBeNull();
    expect(pickNewHireWage(undefined, "特定技能1号")).toBeNull();
  });
});

describe("THANHへの質問にあっせんの有無も入れる", () => {
  it("あっせんが未選択なら一緒に聞く", () => {
    expect(housingQuestionText({ askStampFee: true, askAssen: true })).toBe(
      "@Vương Văn Thanh\n印紙代は\n本人負担？会社負担？\n\nあっせんは\n有り？無し？\n\n居住場所は\n本人契約のアパート？社宅に住む？",
    );
    expect(housingQuestionText({ askStampFee: false, askAssen: true })).toBe(
      "@Vương Văn Thanh\nあっせんは\n有り？無し？\n\n居住場所は\n本人契約のアパート？社宅に住む？",
    );
  });
  it("あっせんの答えがまだなら返答待ち", () => {
    expect(thanhAskState({ thanh_asked_on: "2026-12-01", housing: "社宅" }, true, false)).toBe("waiting");
    expect(thanhAskState({ thanh_asked_on: "2026-12-01", housing: "社宅" }, true, true)).toBe("answered");
  });
});
