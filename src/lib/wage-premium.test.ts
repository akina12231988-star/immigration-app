import { describe, expect, it } from "vitest";
import { hourlyBase, mostCommonStartedOn, premiumHourly, roundYen } from "./wage-premium";

describe("wage-premium", () => {
  it("割増後の時給は1円未満を四捨五入する", () => {
    expect(premiumHourly(1100, 25)).toBe(1375);
    expect(premiumHourly(1150, 25)).toBe(1438); // 1437.5 → 1438
    expect(premiumHourly(1150, 35)).toBe(1553); // 1552.5 → 1553
    expect(premiumHourly(1101, 25)).toBe(1376); // 1376.25 → 1376
    expect(roundYen(0.49)).toBe(0);
  });
  it("月給は年間所定労働時間で1時間あたりにする", () => {
    expect(hourlyBase("時給", 1100, 0)).toBe(1100);
    expect(hourlyBase("月給", 200000, 2000)).toBe(1200);
    expect(hourlyBase("月給", 200000, 0)).toBeNull();
    expect(hourlyBase(null, null, 2000)).toBeNull();
  });
  it("いちばん多い適用開始日", () => {
    expect(mostCommonStartedOn(["2026-11-01", "2026-11-01", "2026-04-01", null])).toBe("2026-11-01");
    expect(mostCommonStartedOn([])).toBe("");
  });
});
