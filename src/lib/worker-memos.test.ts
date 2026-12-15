import { describe, expect, it } from "vitest";
import { isMemoEditDirty, isNewMemoDirty, memoInputError, sortMemosNewestFirst } from "./worker-memos";

describe("外国人ごとのメモ", () => {
  it("作成した日の新しい順（同じ日なら登録の新しい順）", () => {
    const rows = [
      { id: "a", memo_on: "2026-12-01", created_at: "2026-12-01T01:00:00Z" },
      { id: "b", memo_on: "2026-12-08", created_at: "2026-12-08T01:00:00Z" },
      { id: "c", memo_on: "2026-12-08", created_at: "2026-12-08T05:00:00Z" },
    ];
    expect(sortMemosNewestFirst(rows).map((r) => r.id)).toEqual(["c", "b", "a"]);
  });

  it("日付と内容は必須", () => {
    expect(memoInputError({ memo_on: "", author_name: "A", content: "x" })).toBe("メモを作成した日を入れてください");
    expect(memoInputError({ memo_on: "2026-12-08", author_name: "A", content: "  " })).toBe("メモの内容を入れてください");
    expect(memoInputError({ memo_on: "2026-12-08", author_name: "", content: "x" })).toBeNull();
  });

  it("保存していない入力があるか（移動する前の確認に使う）", () => {
    expect(isNewMemoDirty({ memo_on: "2026-12-08", author_name: "市原", content: "" })).toBe(false);
    expect(isNewMemoDirty({ memo_on: "2026-12-08", author_name: "市原", content: "引っ越し予定" })).toBe(true);
    const saved = { memo_on: "2026-12-08", author_name: "市原", content: "引っ越し予定" };
    expect(isMemoEditDirty(saved, saved)).toBe(false);
    expect(isMemoEditDirty({ ...saved, content: "引っ越し予定。住所は未定" }, saved)).toBe(true);
    expect(isMemoEditDirty(saved, undefined)).toBe(false);
  });
});
