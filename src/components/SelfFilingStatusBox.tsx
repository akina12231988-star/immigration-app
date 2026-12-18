"use client";

import { useState } from "react";
import { Check, Loader2, Mailbox, Undo2 } from "lucide-react";
import { todayStr } from "@/lib/application-alerts";
import { selfFilingState, type SelfFilingDates } from "@/lib/self-filing";

export interface SelfFilingPatch {
  guidedOn?: string | null;
  postedOn?: string | null;
  trackingNo?: string;
}

const DATE_INPUT =
  "min-h-[36px] rounded-lg border border-border bg-background px-2 text-xs focus:border-brand focus:outline-none";

// 本人が提出する届出（参考様式1の4・1の5）の進み具合。
// 「本人に案内済み」を押すと案内した日が入り、完了になる。
// 本人の代わりに弊社で投函したときは「弊社で投函した日」を入れる（それも完了）
export function SelfFilingStatusBox({
  dates,
  trackingNo,
  canEdit,
  onSave,
  compact = false,
}: {
  dates: SelfFilingDates;
  trackingNo?: string; // 渡したときだけ追跡番号の欄を出す
  canEdit: boolean;
  onSave: (patch: SelfFilingPatch) => Promise<void>;
  compact?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const state = selfFilingState(dates);

  const save = async (patch: SelfFilingPatch) => {
    setBusy(true);
    setError(null);
    try {
      await onSave(patch);
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存に失敗しました");
    } finally {
      setBusy(false);
    }
  };

  const tone = state.done
    ? "bg-status-approved-bg text-status-approved-fg"
    : state.stage === "署名依頼中"
      ? "bg-status-notice-bg text-status-notice-fg"
      : "bg-seal/10 text-seal";

  return (
    <div className={`flex flex-col gap-2 rounded-lg border border-border bg-background ${compact ? "p-2" : "p-3"}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-bold text-muted">本人が提出する届出の状況</span>
        <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${tone}`}>{state.label}</span>
        {busy && <Loader2 size={14} className="animate-spin text-brand" />}
      </div>
      {error && <p className="text-xs font-bold text-seal">{error}</p>}
      {canEdit && (
        <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
          {dates.guidedOn ? (
            <label className="flex flex-col gap-0.5">
              <span className="text-[11px] font-bold text-muted">本人に案内した日</span>
              <span className="flex items-center gap-1.5">
                <input
                  type="date"
                  defaultValue={dates.guidedOn}
                  key={dates.guidedOn}
                  disabled={busy}
                  onBlur={(e) => {
                    if (e.target.value && e.target.value !== dates.guidedOn) void save({ guidedOn: e.target.value });
                  }}
                  className={DATE_INPUT}
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void save({ guidedOn: null })}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-border px-2.5 text-[11px] font-bold text-muted disabled:opacity-50"
                >
                  <Undo2 size={12} />
                  取り消す
                </button>
              </span>
            </label>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => void save({ guidedOn: todayStr() })}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-brand px-3 text-xs font-bold text-brand-foreground disabled:opacity-50"
            >
              <Check size={14} />
              本人に案内済み（今日の日付で完了）
            </button>
          )}
          <label className="flex flex-col gap-0.5">
            <span className="flex items-center gap-1 text-[11px] font-bold text-muted">
              <Mailbox size={12} />
              弊社で投函した日（本人の代わりに出したときだけ）
            </span>
            <input
              type="date"
              defaultValue={dates.postedOn ?? ""}
              key={dates.postedOn ?? ""}
              disabled={busy}
              onBlur={(e) => {
                if (e.target.value !== (dates.postedOn ?? "")) void save({ postedOn: e.target.value || null });
              }}
              className={DATE_INPUT}
            />
          </label>
          {trackingNo !== undefined && dates.postedOn && (
            <label className="flex flex-col gap-0.5">
              <span className="text-[11px] font-bold text-muted">追跡番号</span>
              <input
                defaultValue={trackingNo}
                key={trackingNo}
                disabled={busy}
                onBlur={(e) => {
                  if (e.target.value.trim() !== trackingNo) void save({ trackingNo: e.target.value.trim() });
                }}
                placeholder="レターパックの追跡番号"
                className={`${DATE_INPUT} w-44`}
              />
            </label>
          )}
        </div>
      )}
      {!compact && (
        <p className="text-[11px] leading-relaxed text-muted">
          届出者は本人なので、本人に案内した時点で完了です。本人の代わりに弊社で投函したときは、投函した日も入れてください。
        </p>
      )}
    </div>
  );
}
