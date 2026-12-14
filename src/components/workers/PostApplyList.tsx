"use client";

import { useState } from "react";
import { Plus, Trash2, X } from "lucide-react";
import {
  addPostApplyNote,
  newPostApplyTask,
  postApplyDocKey,
  prepDocLabel,
  postApplyTaskKey,
  removePostApplyNote,
  unissuedDocIds,
  unmailedDocIds,
  type PostApplyIssueOnlyDoc,
  type PostApplyMailing,
  type PostApplyNotes,
  type PostApplyTask,
} from "@/lib/post-apply";
import { PostApplyMailingPanel } from "@/components/workers/PostApplyMailingPanel";
import { PostApplyItemNotes } from "@/components/workers/PostApplyItemNotes";
import { todayStr } from "@/lib/ssw/calc";

// 申請準備の「申請後に入管へ郵送するリスト」。
// 書類の行で「申請後に発行され次第、入管へ郵送する」にチェックした書類をまとめ、
// そのほかに申請後にすること（タスク）をテキストで足せる。
// ここに出したものは申請一覧の「申請後の郵送・タスク」と、申請詳細のアラートにも出る。
export function PostApplyList({
  docIds,
  issueOnlyDocs = [],
  mailings,
  tasks,
  canEdit,
  onSaveMailings,
  onSaveTasks,
  notes,
  onSaveNotes,
  compact = false,
}: {
  docIds: string[];
  issueOnlyDocs?: PostApplyIssueOnlyDoc[]; // 申請後に発行はするが、入管へは郵送しない書類（0174）
  mailings: PostApplyMailing[]; // 入管へ郵送した記録（投函日・追跡番号）
  tasks: PostApplyTask[];
  canEdit: boolean;
  onSaveMailings: (mailings: PostApplyMailing[]) => void;
  onSaveTasks: (tasks: PostApplyTask[]) => void;
  notes: PostApplyNotes; // 項目ごとのメモ（0172）
  onSaveNotes: (notes: PostApplyNotes) => void;
  compact?: boolean; // 申請準備の左の列（ステータスの下）に置くとき。説明を短くする
}) {
  const [draft, setDraft] = useState("");
  const add = () => {
    if (!draft.trim()) return;
    onSaveTasks([...tasks, newPostApplyTask(draft)]);
    setDraft("");
  };

  return (
    <div className="rounded-xl border border-status-notice-fg/40 bg-status-notice-bg/30 p-3">
      <p className="text-sm font-bold">📮 申請後に入管へ郵送するリスト</p>
      {compact ? (
        <p className="mt-0.5 text-[11px] text-muted">
          必要な書類の「申請後に郵送」にチェックした書類と、申請後にすることです。申請一覧の「申請後の郵送・タスク」にも出ます。
        </p>
      ) : (
      <p className="mt-0.5 text-[11px] text-muted">
        書類の行で「申請後に発行され次第、入管へ郵送する」にチェックした書類と、そのほかに申請後にすることです。
        申請一覧の「申請後の郵送・タスク」と申請詳細にも出ます。郵送したら「入管へ郵送した」で投函日・追跡番号を記録してください（同じ日・同じ追跡番号なら「まとめて入管へ郵送した」で一度に入れられます）。済んだタスクはチェックを付けてください。
      </p>
      )}

      <p className="mt-2 text-[11px] font-bold text-muted">
        入管へ郵送する書類（{docIds.length}件・うち未郵送{unmailedDocIds(docIds, mailings).length}件）
      </p>
      <div className="mt-1">
        <PostApplyMailingPanel
          docIds={docIds}
          mailings={mailings}
          canEdit={canEdit}
          onSave={onSaveMailings}
          notes={notes}
          onSaveNotes={onSaveNotes}
        />
      </div>

      {/* 申請後に発行はするが、入管へは郵送しない書類（郵送待ちと混ざらないよう別の欄に出す） */}
      {issueOnlyDocs.length > 0 && (
        <>
          <p className="mt-3 text-[11px] font-bold text-muted">
            発行はするが入管へは郵送しない書類（{issueOnlyDocs.length}件・うち未発行
            {unissuedDocIds(issueOnlyDocs).length}件）
          </p>
          <ul className="mt-1 space-y-1">
            {issueOnlyDocs.map((d) => (
              <li
                key={d.docId}
                className="flex flex-wrap items-center gap-2 rounded-lg bg-surface px-2.5 py-1.5 text-xs"
              >
                <span className={`min-w-0 flex-1 break-words ${d.done ? "text-muted" : ""}`}>
                  {prepDocLabel(d.docId)}
                </span>
                <span
                  className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                    d.done
                      ? "bg-status-approved-bg text-status-approved-fg"
                      : "bg-status-notice-bg text-status-notice-fg"
                  }`}
                >
                  {d.done ? "発行済み" : "発行待ち"}
                </span>
                <PostApplyItemNotes
                  notes={notes[postApplyDocKey(d.docId)] ?? []}
                  canEdit={canEdit}
                  onAdd={(text, by) =>
                    onSaveNotes(addPostApplyNote(notes, postApplyDocKey(d.docId), text, todayStr(), by))
                  }
                  onRemove={(noteId) =>
                    onSaveNotes(removePostApplyNote(notes, postApplyDocKey(d.docId), noteId))
                  }
                />
              </li>
            ))}
          </ul>
          <p className="mt-1 text-[10px] leading-relaxed text-muted">
            発行できたら、その書類の準備状況を完了（年金記録なら「発行済み」）にするか、申請一覧の「申請後の郵送・タスク」で「発行できた（完了にする）」を押してください。入管へは郵送しません。
          </p>
        </>
      )}

      <p className="mt-3 text-[11px] font-bold text-muted">そのほかのタスク（{tasks.filter((t) => !t.done).length}件）</p>
      {tasks.length > 0 && (
        <ul className="mt-1 space-y-1">
          {tasks.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-surface px-2.5 py-1.5 text-xs">
              <input
                type="checkbox"
                checked={t.done}
                disabled={!canEdit}
                onChange={(e) => onSaveTasks(tasks.map((x) => (x.id === t.id ? { ...x, done: e.target.checked } : x)))}
                aria-label="済み"
                className="h-4 w-4 shrink-0"
              />
              <span className={`min-w-0 flex-1 break-words ${t.done ? "text-muted line-through" : ""}`}>{t.text}</span>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => onSaveTasks(tasks.filter((x) => x.id !== t.id))}
                  aria-label="タスクを削除"
                  className="shrink-0 text-muted hover:text-seal"
                >
                  <Trash2 size={13} />
                </button>
              )}
              <PostApplyItemNotes
                notes={notes[postApplyTaskKey(t.id)] ?? []}
                canEdit={canEdit}
                onAdd={(text, by) => onSaveNotes(addPostApplyNote(notes, postApplyTaskKey(t.id), text, todayStr(), by))}
                onRemove={(noteId) => onSaveNotes(removePostApplyNote(notes, postApplyTaskKey(t.id), noteId))}
              />
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <div className="mt-1.5 flex items-center gap-1.5">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                add();
              }
            }}
            placeholder="例：理由書の原本を郵送する／本人に写真を送ってもらう"
            aria-label="申請後のタスク"
            className="min-h-[36px] min-w-0 flex-1 rounded-lg border border-border bg-surface px-2 text-xs focus:border-brand focus:outline-none"
          />
          {draft && (
            <button type="button" onClick={() => setDraft("")} aria-label="入力を消す" className="text-muted">
              <X size={14} />
            </button>
          )}
          <button
            type="button"
            onClick={add}
            disabled={!draft.trim()}
            className="flex shrink-0 items-center gap-1 rounded-lg bg-brand px-2.5 py-2 text-[11px] font-bold text-brand-foreground disabled:opacity-50"
          >
            <Plus size={12} />
            追加
          </button>
        </div>
      )}
    </div>
  );
}
