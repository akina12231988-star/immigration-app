import { describe, expect, test } from "vitest";
import { selfFilingState } from "@/lib/self-filing";

describe("selfFilingState（本人が提出する届出）", () => {
  test("何も無ければ未案内", () => {
    expect(selfFilingState({})).toMatchObject({ stage: "準備中", done: false, label: "未案内" });
  });
  test("署名を頼んだだけなら署名依頼中", () => {
    expect(selfFilingState({ signRequestedOn: "2026-12-18" })).toMatchObject({ stage: "署名依頼中", done: false });
  });
  test("本人に案内した時点で完了", () => {
    expect(selfFilingState({ signRequestedOn: "2026-12-18", guidedOn: "2026-12-19" })).toMatchObject({
      stage: "完了",
      done: true,
      label: "完了（本人に案内済み 2026/12/19）",
    });
  });
  test("弊社で投函したときも完了で、投函日を出す", () => {
    expect(selfFilingState({ guidedOn: "2026-12-19", postedOn: "2026-12-20" }).label).toBe(
      "完了（弊社で投函 2026/12/20・本人に案内 2026/12/19）",
    );
    expect(selfFilingState({ postedOn: "2026-12-20" })).toMatchObject({ stage: "完了", done: true });
  });
});
