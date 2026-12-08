// 外国人ごとのメモ（worker_memos・0245）。
// メモを作成した日・入力者の名前・内容を1件1行で残し、新しい順に出す。

export interface WorkerMemo {
  id: string;
  worker_id: string;
  memo_on: string; // メモを作成した日 YYYY-MM-DD
  author_name: string; // 入力者の名前
  content: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export type WorkerMemoInput = Pick<WorkerMemo, "worker_id" | "memo_on" | "author_name" | "content">;
export type WorkerMemoDraft = Pick<WorkerMemo, "memo_on" | "author_name" | "content">;

// 作成した日の新しい順（同じ日なら登録の新しい順）
export function sortMemosNewestFirst<T extends Pick<WorkerMemo, "memo_on" | "created_at">>(rows: T[]): T[] {
  return [...rows].sort((a, b) => {
    const d = b.memo_on.localeCompare(a.memo_on);
    return d !== 0 ? d : b.created_at.localeCompare(a.created_at);
  });
}

// 保存前の入力チェック（日付と内容は必須）。問題なければ null
export function memoInputError(input: WorkerMemoDraft): string | null {
  if (!input.memo_on) return "メモを作成した日を入れてください";
  if (!input.content.trim()) return "メモの内容を入れてください";
  return null;
}

// 新しいメモに、まだ保存していない入力があるか（内容を書きかけているとき）
export function isNewMemoDirty(draft: WorkerMemoDraft): boolean {
  return draft.content.trim() !== "";
}

// 編集中のメモが、保存してある内容から変わっているか
export function isMemoEditDirty(edit: WorkerMemoDraft, saved: WorkerMemoDraft | undefined): boolean {
  if (!saved) return false;
  return (
    edit.memo_on !== saved.memo_on ||
    edit.author_name.trim() !== saved.author_name.trim() ||
    edit.content.trim() !== saved.content.trim()
  );
}
