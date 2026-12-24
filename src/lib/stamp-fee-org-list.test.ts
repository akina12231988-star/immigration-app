import { describe, expect, it } from "vitest";
import { applyStampFeeOrgPatch, isSupportedOrg, matchStampFeeOrgs } from "./stamp-fee-org-list";
import type { StampFeeOrgRule } from "./stamp-fee";

const rule = (over: Partial<StampFeeOrgRule>): StampFeeOrgRule => ({
  id: "r1",
  orgName: "井上　雅夫",
  renewal: "会社負担",
  newApp: "本人負担",
  from: "2026-12-24",
  ...over,
});

describe("現在支援している所属機関の一覧", () => {
  it("支援中の人がいるか、委託を受けている機関だけ", () => {
    expect(isSupportedOrg({ workerCount: 1, contracted: false })).toBe(true);
    expect(isSupportedOrg({ workerCount: 0, contracted: true })).toBe(true);
    expect(isSupportedOrg({ workerCount: 0, contracted: false })).toBe(false);
  });
  it("空白の違いがあっても登録済みの設定を引き当て、当てはまらない設定は残す", () => {
    const other = rule({ id: "r2", orgName: "支援の終わった農園" });
    const m = matchStampFeeOrgs([{ name: "井上 雅夫" }, { name: "サンプル農園" }], [rule({}), other]);
    expect(m.rows.find((r) => r.org.name === "井上 雅夫")?.rule?.id).toBe("r1");
    expect(m.rows.find((r) => r.org.name === "サンプル農園")?.rule).toBeNull();
    expect(m.others).toEqual([other]);
  });
});

describe("applyStampFeeOrgPatch", () => {
  const patch = (rules: StampFeeOrgRule[], name: string, p: Parameters<typeof applyStampFeeOrgPatch>[2], saved: string[] = []) =>
    applyStampFeeOrgPatch(rules, name, p, "2026-12-25", "new", new Set(saved));
  it("未登録の機関で選ぶと、今日からの設定を足す", () => {
    expect(patch([], "サンプル農園", { renewal: "会社負担" })).toEqual([
      { id: "new", orgName: "サンプル農園", renewal: "会社負担", newApp: "", from: "2026-12-25" },
    ]);
  });
  it("登録済みの機関は適用開始日を変えずに負担だけ変える", () => {
    expect(patch([rule({})], "井上雅夫", { newApp: "会社立替" }, ["r1"])).toEqual([rule({ newApp: "会社立替" })]);
  });
  it("保存前の設定をどちらも戻すと取り消す。保存済みは残す", () => {
    const r = rule({ newApp: "" });
    expect(patch([r], "井上雅夫", { renewal: "" })).toEqual([]);
    expect(patch([r], "井上雅夫", { renewal: "" }, ["r1"])).toHaveLength(1);
  });
});
