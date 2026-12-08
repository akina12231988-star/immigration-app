"use client";

import { useEffect, useState } from "react";
import { NotebookPen, Pencil, Trash2 } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { UnsavedChangesGuard } from "@/components/UnsavedChangesGuard";
import { createClient } from "@/lib/supabase/client";
import {
  deleteWorkerMemo,
  getMyDisplayName,
  insertWorkerMemo,
  listWorkerMemos,
  updateWorkerMemo,
} from "@/lib/supabase/queries/worker-memos";
import {
  isMemoEditDirty,
  isNewMemoDirty,
  memoInputError,
  sortMemosNewestFirst,
  type WorkerMemo,
  type WorkerMemoDraft,
} from "@/lib/worker-memos";
import { dbErrorMessage, errorMessage } from "@/lib/errors";
import { todayStr } from "@/lib/application-alerts";

const MIGRATION = "0245_worker_memos.sql";

const INPUT =
  "min-h-[40px] w-full rounded-xl border border-border bg-surface px-3 text-sm focus:border-brand focus:outline-none";
const TEXTAREA =
  "w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm focus:border-brand focus:outline-none";

const draftOf = (m: WorkerMemo): WorkerMemoDraft => ({ memo_on: m.memo_on, author_name: m.author_name, content: m.content });

// 外国人ごとのメモ（外国人詳細の「メモ」タブ）。作成した日・入力者の名前・内容を1件ずつ残し、新しい順に出す。
// 新しいメモは「保存」で残し、残したメモは「編集」→ 直す →「保存」で直す。
// 保存していない入力があるまま別の画面へ行こうとしたら、保存するか確認を出す
export function WorkerMemos({ workerId, canEdit }: { workerId: string; canEdit: boolean }) {
  const [rows, setRows] = useState<WorkerMemo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<WorkerMemoDraft>(() => ({ memo_on: todayStr(), author_name: "", content: "" }));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [edit, setEdit] = useState<WorkerMemoDraft>({ memo_on: "", author_name: "", content: "" });
  const [deleting, setDeleting] = useState<WorkerMemo | null>(null);

  useEffect(() => {
    let cancelled = false;
    listWorkerMemos(createClient(), workerId)
      .then((list) => {
        if (!cancelled) setRows(list);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        // テーブル未作成（0245 未適用）でも外国人詳細は開けるようにする
        setError(dbErrorMessage(err, MIGRATION, errorMessage(err, "メモを読み込めませんでした")));
        setRows([]);
      });
    return () => {
      cancelled = true;
    };
  }, [workerId]);

  // 入力者の名前は、ログイン中の人の名前を最初から入れておく（直すこともできる）
  useEffect(() => {
    if (!canEdit) return;
    let cancelled = false;
    getMyDisplayName(createClient())
      .then((name) => {
        if (!cancelled && name) setDraft((d) => (d.author_name ? d : { ...d, author_name: name }));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [canEdit]);

  const savedOfEditing = (rows ?? []).find((r) => r.id === editingId);
  const newDirty = canEdit && isNewMemoDirty(draft);
  const editDirty = canEdit && isMemoEditDirty(edit, savedOfEditing ? draftOf(savedOfEditing) : undefined);

  // 新しいメモを保存する（できたら true）
  const add = async (): Promise<boolean> => {
    const problem = memoInputError(draft);
    if (problem) {
      setError(problem);
      return false;
    }
    setBusy(true);
    setError(null);
    try {
      const row = await insertWorkerMemo(createClient(), {
        worker_id: workerId,
        memo_on: draft.memo_on,
        author_name: draft.author_name.trim(),
        content: draft.content.trim(),
      });
      setRows((prev) => sortMemosNewestFirst([row, ...(prev ?? [])]));
      // 入力者の名前はそのまま残し、日付は今日・内容は空に戻す
      setDraft((d) => ({ memo_on: todayStr(), author_name: d.author_name, content: "" }));
      return true;
    } catch (err) {
      setError(dbErrorMessage(err, MIGRATION, errorMessage(err, "メモの保存に失敗しました")));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (m: WorkerMemo) => {
    setEditingId(m.id);
    setEdit(draftOf(m));
    setError(null);
  };

  // 編集中のメモを保存する（できたら true）
  const saveEdit = async (): Promise<boolean> => {
    if (!editingId) return true;
    const problem = memoInputError(edit);
    if (problem) {
      setError(problem);
      return false;
    }
    setBusy(true);
    setError(null);
    try {
      const patch = { memo_on: edit.memo_on, author_name: edit.author_name.trim(), content: edit.content.trim() };
      await updateWorkerMemo(createClient(), editingId, patch);
      setRows((prev) => sortMemosNewestFirst((prev ?? []).map((r) => (r.id === editingId ? { ...r, ...patch } : r))));
      setEditingId(null);
      return true;
    } catch (err) {
      setError(dbErrorMessage(err, MIGRATION, errorMessage(err, "メモの保存に失敗しました")));
      return false;
    } finally {
      setBusy(false);
    }
  };

  // 移動する前の確認で「保存して移動」を押したとき（書きかけの新しいメモと、編集中のメモの両方）
  const saveAll = async (): Promise<boolean> => {
    if (editDirty && !(await saveEdit())) return false;
    if (newDirty && !(await add())) return false;
    return true;
  };

  const remove = async () => {
    if (!deleting) return;
    const target = deleting;
    setDeleting(null);
    setError(null);
    try {
      await deleteWorkerMemo(createClient(), target.id);
      setRows((prev) => (prev ?? []).filter((r) => r.id !== target.id));
      if (editingId === target.id) setEditingId(null);
    } catch (err) {
      setError(errorMessage(err, "メモの削除に失敗しました"));
    }
  };

  // 新しいメモ・編集で共通の入力欄
  const fields = (v: WorkerMemoDraft, set: (patch: Partial<WorkerMemoDraft>) => void) => (
    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
      <label className="flex flex-col gap-1">
        <span className="text-[11px] font-bold text-muted">メモを作成した日</span>
        <input type="date" value={v.memo_on} onChange={(e) => set({ memo_on: e.target.value })} className={INPUT} />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-[11px] font-bold text-muted">入力者の名前</span>
        <input
          value={v.author_name}
          onChange={(e) => set({ author_name: e.target.value })}
          placeholder="例: 市原"
          className={INPUT}
        />
      </label>
      <label className="flex flex-col gap-1 sm:col-span-2">
        <span className="text-[11px] font-bold text-muted">内容</span>
        <textarea
          rows={4}
          value={v.content}
          onChange={(e) => set({ content: e.target.value })}
          placeholder="例: 本人から、来月引っ越す予定と連絡あり。住所が決まったら教えてもらう"
          className={TEXTAREA}
        />
      </label>
    </div>
  );

  return (
    <Card className="p-4">
      <UnsavedChangesGuard dirty={newDirty || editDirty} onSave={saveAll} saveLabel="保存" />
      <h2 className="mb-1 flex items-center gap-1.5 text-sm font-bold">
        <NotebookPen size={16} />
        メモ
        {rows && rows.length > 0 && <span className="text-xs font-medium text-muted">（{rows.length}件）</span>}
      </h2>
      <p className="mb-3 text-[11px] leading-relaxed text-muted">
        この人について気づいたこと・引き継ぎたいことを、日付と入力者の名前つきで残します。新しい順に並びます。
      </p>

      {error && (
        <p role="alert" className="mb-3 rounded-lg bg-seal/10 px-3 py-2 text-xs text-seal">
          {error}
        </p>
      )}

      {canEdit && (
        <div className="mb-3 rounded-xl border border-dashed border-border p-3">
          <p className="mb-2 text-xs font-bold">新しいメモ</p>
          {fields(draft, (patch) => setDraft((d) => ({ ...d, ...patch })))}
          <div className="mt-3">
            <Button fullWidth disabled={busy || !newDirty} onClick={() => void add()}>
              {busy ? "保存中…" : "保存"}
            </Button>
          </div>
        </div>
      )}

      {rows === null ? (
        <p className="text-xs text-muted">読み込み中…</p>
      ) : rows.length === 0 ? (
        <p className="rounded-xl bg-background p-4 text-center text-xs text-muted">メモはまだありません。</p>
      ) : (
        <div className="flex flex-col gap-2">
          {rows.map((m) =>
            editingId === m.id ? (
              <div key={m.id} className="rounded-xl border border-brand/40 bg-background p-3">
                {fields(edit, (patch) => setEdit((d) => ({ ...d, ...patch })))}
                <div className="mt-3 flex gap-2">
                  <Button fullWidth disabled={busy} onClick={() => void saveEdit()}>
                    {busy ? "保存中…" : "保存"}
                  </Button>
                  <button
                    type="button"
                    onClick={() => setEditingId(null)}
                    className="min-h-[44px] shrink-0 px-3 text-sm font-bold text-muted"
                  >
                    やめる
                  </button>
                </div>
              </div>
            ) : (
              <div key={m.id} className="rounded-xl border border-border bg-background p-3">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                  <span className="font-bold tabular-nums">{m.memo_on}</span>
                  {m.author_name && <span className="text-muted">入力者 {m.author_name}</span>}
                  {canEdit && (
                    <span className="ml-auto flex shrink-0 gap-1">
                      <button
                        type="button"
                        onClick={() => startEdit(m)}
                        disabled={editingId !== null}
                        className="flex h-8 items-center gap-1 rounded-lg border border-border px-2 font-bold text-brand disabled:opacity-40"
                      >
                        <Pencil size={13} />
                        編集
                      </button>
                      <button
                        type="button"
                        aria-label="このメモを削除"
                        onClick={() => setDeleting(m)}
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-border text-seal"
                      >
                        <Trash2 size={14} />
                      </button>
                    </span>
                  )}
                </div>
                <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed">{m.content}</p>
              </div>
            ),
          )}
        </div>
      )}

      <ConfirmDialog
        open={deleting !== null}
        title="メモを削除"
        message={deleting ? `${deleting.memo_on} のメモを削除します。よろしいですか？` : ""}
        confirmLabel="削除する"
        onConfirm={() => void remove()}
        onCancel={() => setDeleting(null)}
      />
    </Card>
  );
}
