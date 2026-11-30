import { describe, expect, it } from "vitest";
import { findPlanDatesForTodo, planDatesIsForTodo } from "./plan-dates";

describe("支援計画書の日付の保存先", () => {
  const row = (id: string, todo_no: string) =>
    ({ id, todo_no, worker_id: "w", name: "", org: "", is_legal: false, inputs: {}, dates: {}, updated_at: "" });

  it("番号の書き方が違っても同じ申請なら、その行に保存する", () => {
    expect(planDatesIsForTodo(row("a", "TODO-2149"), "todo2149")).toBe(true);
  });

  it("前の申請の行を初期値として出していても、保存先にはしない（新しく作る）", () => {
    const rows = [row("old", "TODO-1500")];
    const shown = findPlanDatesForTodo(rows, "TODO-2149");
    expect(shown?.id).toBe("old");
    expect(planDatesIsForTodo(shown!, "TODO-2149")).toBe(false);
  });
});
