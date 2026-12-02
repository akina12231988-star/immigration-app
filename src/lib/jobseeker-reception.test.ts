import { describe, expect, it } from "vitest";
import { defaultReceptionMode } from "./jobseeker-no";
import { groupSeekerApps } from "./supabase/queries/recruit-ledgers";

describe("求職受付を求職ごとに持つ（0239）", () => {
  const prev = { no: "BKS-78", acceptedOn: "2026-03-05", validUntil: null };

  it("前の求職が採用で終わっていれば、新しい求職は新しい受付にする", () => {
    const apps = [{ result: "採用", result_on: "2026-04-01", applied_on: "2026-03-10" }];
    expect(defaultReceptionMode(prev, apps, "2026-12-01")).toBe("new");
  });

  it("まだ採用になっていない（同じ求職で別の会社にも応募）なら前の受付のまま", () => {
    const apps = [{ result: "不採用", result_on: "2026-04-01", applied_on: "2026-03-10" }];
    expect(defaultReceptionMode(prev, apps, "2026-04-10")).toBe("same");
  });

  it("前の受付の有効期間が切れていれば新しい受付。前の受付が無ければ新しい受付", () => {
    expect(defaultReceptionMode({ ...prev, validUntil: "2026-09-04" }, [], "2026-12-01")).toBe("new");
    expect(defaultReceptionMode(null, [], "2026-12-01")).toBe("new");
  });

  it("求職管理簿は求職受付ごとにまとめる（応募に受付が無い古い応募は外国人の受付）", () => {
    const groups = groupSeekerApps(
      [
        { applied_on: "2026-03-10", jobseeker_no: "", jobseeker_accepted_on: null },
        { applied_on: "2026-08-01", jobseeker_no: "BKS-90", jobseeker_accepted_on: "2026-07-20" },
        { applied_on: "2026-09-01", jobseeker_no: "BKS-90", jobseeker_accepted_on: "2026-07-20" },
      ],
      { no: "BKS-78", acceptedOn: "2026-03-05", validUntil: null },
    );
    expect(groups.map((g) => [g.no, g.acceptedOn, g.apps.length])).toEqual([
      ["BKS-78", "2026-03-05", 1],
      ["BKS-90", "2026-07-20", 2],
    ]);
  });
});
