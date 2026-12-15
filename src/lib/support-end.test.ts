import { describe, expect, it } from "vitest";
import {
  grantVisaFromSituation,
  needsSupportEndReport,
  supportEndHref,
  SUPPORT_END_DEFAULT_MAJOR,
  SUPPORT_END_DEFAULT_MINOR,
  SUPPORT_END_DEFAULT_OTHER_REASON,
  SUPPORT_END_MAJOR_REASONS,
  SUPPORT_END_MINOR_REASONS,
  endDateFromPermitDate,
  isSupportEnd2goMigration,
  otherReasonTooLong,
  supportEndMajor,
  supportEndMinor,
} from "./support-end";

describe("endDateFromPermitDate", () => {
  it("支援委託の終了年月日は特定技能2号の許可日の前の日", () => {
    expect(endDateFromPermitDate("2026-09-10")).toBe("2026-09-09");
  });

  it("月初・年初でも前の月・前の年に正しく戻る", () => {
    expect(endDateFromPermitDate("2026-09-01")).toBe("2026-08-31");
    expect(endDateFromPermitDate("2026-01-01")).toBe("2025-12-31");
    expect(endDateFromPermitDate("2028-03-01")).toBe("2028-02-29"); // うるう年
  });

  it("許可日が空・形式違いなら空（届出書はまだ作れない）", () => {
    expect(endDateFromPermitDate("")).toBe("");
    expect(endDateFromPermitDate(null)).toBe("");
    expect(endDateFromPermitDate("2026/09/10")).toBe("");
  });
});

describe("終了の事由", () => {
  it("特定技能2号へ移行したときの既定は「委託契約の期間満了」＋「その他」", () => {
    expect(supportEndMajor(SUPPORT_END_DEFAULT_MAJOR)?.label).toBe("委託契約の期間満了");
    expect(SUPPORT_END_DEFAULT_MINOR).toBe("その他");
    expect(SUPPORT_END_DEFAULT_OTHER_REASON).toBe("特定技能２号へ移行した為");
  });

  it("チェック欄のセルは重複しない（同じマスに2つ書き込まない）", () => {
    const cells = [
      ...SUPPORT_END_MAJOR_REASONS.map((r) => r.cell),
      ...SUPPORT_END_MINOR_REASONS.map((r) => r.cell),
    ];
    expect(new Set(cells).size).toBe(cells.length);
  });

  it("小分類は記載要領の対応表どおりに大分類と結びついている", () => {
    expect(supportEndMinor("期間満了")?.majors).toEqual(["期間満了"]);
    expect(supportEndMinor("登録取消し")?.majors).toEqual(["支援機関都合"]);
    // その他はどの大分類でも選べる
    expect(supportEndMinor("その他")?.majors).toEqual([]);
  });
});

describe("isSupportEnd2goMigration", () => {
  it("2号の許可日が入っていれば移行とみなす", () => {
    expect(
      isSupportEnd2goMigration({ permit_date_2go: "2026-10-26", minor_reason: "期間満了", other_reason: "" }),
    ).toBe(true);
  });

  it("許可日が無くても「その他」の理由に2号・移行があれば移行とみなす（全角半角の揺れもそろえる）", () => {
    expect(
      isSupportEnd2goMigration({
        permit_date_2go: null,
        minor_reason: SUPPORT_END_DEFAULT_MINOR,
        other_reason: SUPPORT_END_DEFAULT_OTHER_REASON,
      }),
    ).toBe(true);
    expect(
      isSupportEnd2goMigration({ permit_date_2go: "", minor_reason: "その他", other_reason: "特定技能2号に移行" }),
    ).toBe(true);
  });

  it("移行でない終わり方（経営上の都合など）は移行とみなさない", () => {
    expect(
      isSupportEnd2goMigration({ permit_date_2go: null, minor_reason: "経営上の都合", other_reason: "" }),
    ).toBe(false);
    expect(
      isSupportEnd2goMigration({ permit_date_2go: "", minor_reason: "その他", other_reason: "帰国する為" }),
    ).toBe(false);
  });
});

describe("otherReasonTooLong", () => {
  it("その他の理由は20文字以内", () => {
    expect(otherReasonTooLong("特定技能２号へ移行した為")).toBe(false);
    expect(otherReasonTooLong("あ".repeat(20))).toBe(false);
    expect(otherReasonTooLong("あ".repeat(21))).toBe(true);
  });
});

describe("needsSupportEndReport", () => {
  it("特定技能2号への資格変更は対象", () => {
    expect(needsSupportEndReport({ visaAtGrant: "特定技能2号", applicationContent: "在留資格の変更許可" })).toBe(true);
  });
  it("特定活動（特定技能2号移行準備）への資格変更も対象", () => {
    expect(
      needsSupportEndReport({ visaAtGrant: "特定活動（特定技能2号移行準備）", applicationContent: "在留資格の変更許可" }),
    ).toBe(true);
  });
  it("全角の２号でも判定する", () => {
    expect(needsSupportEndReport({ visaAtGrant: "特定技能２号", applicationContent: "" })).toBe(true);
  });
  it("2号の更新・1号は対象外", () => {
    expect(needsSupportEndReport({ visaAtGrant: "特定技能2号", applicationContent: "在留期間の更新許可" })).toBe(false);
    expect(needsSupportEndReport({ visaAtGrant: "特定技能1号", applicationContent: "在留資格の変更許可" })).toBe(false);
    expect(needsSupportEndReport({ visaAtGrant: "特定活動（特定技能1号以降準備）" })).toBe(false);
    expect(needsSupportEndReport({ visaAtGrant: "" })).toBe(false);
  });
});

describe("supportEndHref", () => {
  it("外国人・許可日・在留カード番号を付ける", () => {
    expect(supportEndHref({ workerId: "w1", permitDate: "2026-12-01", cardNo: "AB123" })).toBe(
      "/resignations/support-end?worker=w1&permit=2026-12-01&card=AB123",
    );
    expect(supportEndHref({ workerId: "w1" })).toBe("/resignations/support-end?worker=w1");
  });
});

describe("grantVisaFromSituation", () => {
  it("申請登録で選んだ２号系の申請内容から在留資格を割り出す", () => {
    expect(grantVisaFromSituation("特定活動（２号以降準備）の審査中")).toBe("特定活動（特定技能2号移行準備）");
    expect(grantVisaFromSituation("２号特定技能の審査中")).toBe("特定技能2号");
    expect(grantVisaFromSituation("特定技能2号申請準備中")).toBe("特定技能2号");
  });
  it("2号の更新・それ以外は空", () => {
    expect(grantVisaFromSituation("２号特定技能更新許可の審査中")).toBe("");
    expect(grantVisaFromSituation("特定技能の審査中")).toBe("");
    expect(grantVisaFromSituation("")).toBe("");
    expect(grantVisaFromSituation(null)).toBe("");
  });
});
