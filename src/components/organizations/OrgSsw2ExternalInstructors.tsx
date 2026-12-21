"use client";

import { useState } from "react";
import Link from "next/link";
import { Loader2, Pencil, Plus, Save, Trash2, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { dbErrorMessage } from "@/lib/errors";
import {
  externalInstructorMissing,
  type Ssw2ExternalInstructor,
  type Ssw2ExternalInstructorInput,
} from "@/lib/ssw2-external-instructors";
import {
  deleteSsw2ExternalInstructor,
  insertSsw2ExternalInstructor,
  updateSsw2ExternalInstructor,
} from "@/lib/supabase/queries/ssw2-instructees";

// 所属機関の「２号の指導体制」に出す
// 「支援対象外の２号の方が指導している人（所属機関から聞き取り）」。
// 当社が支援していない２号の方が、当社で支援している人を指導対象にしているときに入れる。
const INPUT =
  "min-h-[36px] w-full rounded-lg border border-border bg-background px-2 text-xs focus:border-brand focus:outline-none disabled:opacity-60";

type Draft = { name: string; birth: string; nationality: string; targets: string[]; note: string };
const EMPTY: Draft = { name: "", birth: "", nationality: "", targets: [], note: "" };

export function OrgSsw2ExternalInstructors({
  organizationId,
  members,
  selectable,
  takenNote,
  externals,
  onChange,
  canEdit,
  loadError,
  retiredOf,
}: {
  organizationId: string;
  members: { id: string; name: string }[]; // この機関の在籍者（名前を出すため）
  selectable: Set<string>; // 指導対象者に選べる人（空き＋この方がすでに選んでいる人は呼び出し側で足す）
  takenNote: (workerId: string) => string | null; // 選べない理由（ほかの方の対象者など）
  externals: Ssw2ExternalInstructor[]; // この機関の分
  onChange: (next: Ssw2ExternalInstructor[]) => void;
  canEdit: boolean;
  loadError: string | null;
  retiredOf?: (externalId: string) => string[]; // 退職で外れた指導対象者「LIM（2026-12-10 退職）」
}) {
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nameOf = new Map(members.map((m) => [m.id, m.name]));

  const reset = () => {
    setDraft(EMPTY);
    setEditingId(null);
    setError(null);
  };

  const submit = async () => {
    const input: Ssw2ExternalInstructorInput = {
      organization_id: organizationId,
      name: draft.name.trim(),
      birth: draft.birth || null,
      nationality: draft.nationality.trim(),
      target_worker_ids: draft.targets,
      note: draft.note.trim(),
    };
    const missing = externalInstructorMissing(input);
    if (missing.length > 0) {
      setError(`${missing.join("・")}を入れてください。`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const supabase = createClient();
      if (editingId) {
        const saved = await updateSsw2ExternalInstructor(supabase, editingId, input);
        onChange(externals.map((e) => (e.id === editingId ? saved : e)));
      } else {
        const saved = await insertSsw2ExternalInstructor(supabase, input);
        onChange([...externals, saved]);
      }
      reset();
    } catch (err) {
      setError(dbErrorMessage(err, "0250_ssw2_external_instructors.sql", "保存に失敗しました"));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (e: Ssw2ExternalInstructor) => {
    if (!window.confirm(`${e.name || "この方"}の記録を消します。よろしいですか？`)) return;
    setBusy(true);
    setError(null);
    try {
      await deleteSsw2ExternalInstructor(createClient(), e.id);
      onChange(externals.filter((x) => x.id !== e.id));
      if (editingId === e.id) reset();
    } catch (err) {
      setError(dbErrorMessage(err, "0250_ssw2_external_instructors.sql", "消せませんでした"));
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (e: Ssw2ExternalInstructor) => {
    setEditingId(e.id);
    setError(null);
    setDraft({
      name: e.name,
      birth: e.birth ?? "",
      nationality: e.nationality,
      targets: [...(e.target_worker_ids ?? [])],
      note: e.note,
    });
  };

  const toggleTarget = (id: string) =>
    setDraft((d) => ({
      ...d,
      targets: d.targets.includes(id) ? d.targets.filter((x) => x !== id) : [...d.targets, id],
    }));

  // 編集中の方がすでに選んでいる人は、選べる人に含める
  const canPick = (id: string) => selectable.has(id) || draft.targets.includes(id);

  return (
    <div className="mb-3 rounded-xl border border-border p-3">
      <p className="mb-1 text-xs font-bold">支援対象外の２号の方が指導している人（所属機関から聞き取り）</p>
      <p className="mb-2 text-[11px] leading-relaxed text-muted">
        当社が支援していない２号の方（ご自分で行政書士に頼んだ方など）が、当社で支援している人を
        「指導を受ける対象者」にしているときに入力します。所属機関から、その２号の方の
        氏名・生年月日・国籍を簡単に聞き取って入れてください。入力した人は「空き」から外れ、
        受け入れ人数の計算と、申請準備で対象者を選ぶときの候補からも外れます。
      </p>

      {loadError && (
        <p role="status" className="mb-2 rounded-lg bg-seal/10 px-2 py-1.5 text-[11px] text-seal">
          {loadError}
        </p>
      )}

      {externals.length === 0 ? (
        <p className="mb-2 text-[11px] text-muted">まだ登録がありません。</p>
      ) : (
        <ul className="mb-2 flex flex-col gap-1.5">
          {externals.map((e) => (
            <li
              key={e.id}
              className={`flex flex-wrap items-center gap-1.5 rounded-lg border p-2 text-[11px] ${
                editingId === e.id ? "border-brand bg-brand/5" : "border-border"
              }`}
            >
              <span className="text-xs font-bold">{e.name || "（氏名未入力）"}</span>
              {e.birth && <span className="rounded border border-border px-1.5 py-0.5 text-muted">{e.birth}</span>}
              {e.nationality && (
                <span className="rounded border border-border px-1.5 py-0.5 text-muted">{e.nationality}</span>
              )}
              <span className="text-muted">→ 指導対象者：</span>
              {(e.target_worker_ids ?? []).map((id, i) => (
                <span key={id}>
                  {i > 0 && <span className="mr-1 text-muted">・</span>}
                  <Link href={`/workers/${id}`} className="font-bold text-brand underline">
                    {nameOf.get(id) ?? "（この機関にいない方）"}
                  </Link>
                </span>
              ))}
              {e.note && <span className="text-muted">メモ：{e.note}</span>}
              {(retiredOf?.(e.id) ?? []).length > 0 && (
                <span className="basis-full text-muted">
                  <span className="font-bold">退職で外れた指導対象者：</span>
                  {(retiredOf?.(e.id) ?? []).join("・")}
                </span>
              )}
              {canEdit && (
                <span className="ml-auto flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => startEdit(e)}
                    disabled={busy}
                    className="inline-flex min-h-[28px] items-center gap-1 rounded-lg border border-border px-2 font-bold text-muted disabled:opacity-50"
                  >
                    <Pencil size={12} />
                    直す
                  </button>
                  <button
                    type="button"
                    onClick={() => void remove(e)}
                    disabled={busy}
                    className="inline-flex min-h-[28px] items-center gap-1 rounded-lg border border-seal/40 px-2 font-bold text-seal disabled:opacity-50"
                  >
                    <Trash2 size={12} />
                    消す
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      {canEdit && !loadError && (
        <div className="rounded-lg bg-background p-2">
          <p className="mb-1.5 text-[11px] font-bold">
            {editingId ? "登録した内容を直す" : "新しく入れる"}
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
            <label className="flex flex-col gap-0.5 text-[11px] font-bold text-muted">
              ２号の方の氏名
              <input
                className={INPUT}
                value={draft.name}
                onChange={(ev) => setDraft({ ...draft, name: ev.target.value })}
                placeholder="例：NGUYEN VAN AN"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[11px] font-bold text-muted">
              生年月日
              <input
                type="date"
                className={INPUT}
                value={draft.birth}
                onChange={(ev) => setDraft({ ...draft, birth: ev.target.value })}
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[11px] font-bold text-muted">
              国籍
              <input
                className={INPUT}
                value={draft.nationality}
                onChange={(ev) => setDraft({ ...draft, nationality: ev.target.value })}
                placeholder="例：ベトナム"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[11px] font-bold text-muted">
              メモ（いつ・誰から聞いたか）
              <input
                className={INPUT}
                value={draft.note}
                onChange={(ev) => setDraft({ ...draft, note: ev.target.value })}
                placeholder="例：12/21 担当者様よりメール"
              />
            </label>
          </div>
          <p className="mb-1 mt-2 text-[11px] font-bold text-muted">
            指導対象者（この機関の在籍者から選ぶ・複数可）
          </p>
          {members.length === 0 ? (
            <p className="text-[11px] text-muted">在籍中の外国人がいません。</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {members.map((m) => {
                const on = draft.targets.includes(m.id);
                const ok = canPick(m.id);
                const why = ok ? null : takenNote(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => ok && toggleTarget(m.id)}
                    disabled={!ok || busy}
                    title={why ?? undefined}
                    className={`rounded-lg border px-2 py-1 text-[11px] ${
                      on
                        ? "border-brand bg-brand text-white"
                        : ok
                          ? "border-border bg-surface text-foreground"
                          : "border-border bg-surface text-muted line-through opacity-60"
                    }`}
                  >
                    {on ? "✓ " : ""}
                    {m.name}
                    {why ? `（${why}）` : ""}
                  </button>
                );
              })}
            </div>
          )}
          {error && (
            <p role="status" className="mt-2 text-[11px] font-bold text-seal">
              {error}
            </p>
          )}
          <div className="mt-2 flex items-center gap-2">
            <button
              type="button"
              onClick={() => void submit()}
              disabled={busy}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-brand px-3 text-xs font-bold text-white disabled:opacity-50"
            >
              {busy ? <Loader2 size={13} className="animate-spin" /> : editingId ? <Save size={13} /> : <Plus size={13} />}
              {editingId ? "直した内容を保存" : "追加"}
            </button>
            {editingId && (
              <button
                type="button"
                onClick={reset}
                disabled={busy}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-border px-3 text-xs font-bold text-muted disabled:opacity-50"
              >
                <X size={13} />
                やめる
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
