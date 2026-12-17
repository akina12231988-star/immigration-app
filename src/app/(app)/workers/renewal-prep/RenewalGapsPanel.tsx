"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, Check, ChevronDown, ChevronUp, Undo2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { updateWorker } from "@/lib/supabase/queries/workers";
import { getAppSetting, setAppSetting } from "@/lib/supabase/queries/app-settings";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { remainingLabel } from "@/lib/worker-alerts";
import {
  normalizeGapOk,
  RENEWAL_GAP_MONTHS,
  RENEWAL_GAP_OK_KEY,
  RENEWAL_RESET_PATCH,
  type RenewalGap,
} from "@/lib/renewal-gaps";

type DismissedGap = RenewalGap & { okOn: string };

// 在留期限まで3か月以内なのに、退職にもなっておらず、更新準備にも申請準備にも
// 出ていない人を理由つきで出す。前回の準備の記録が残っているだけなら、ボタンで消して更新準備に出せる。
// すでに対応済みの人は「対応済み」を押すとアラートから外れる（在留期限が変わるとまた出る）
export function RenewalGapsPanel({
  gaps,
  dismissed = [],
  today,
  canEdit,
}: {
  gaps: RenewalGap[];
  dismissed?: DismissedGap[];
  today: string;
  canEdit: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(true);
  const [showDismissed, setShowDismissed] = useState(false);
  const [target, setTarget] = useState<RenewalGap | null>(null);
  const [busy, setBusy] = useState(false);
  const [okBusy, setOkBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function reset() {
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      await updateWorker(createClient(), target.workerId, RENEWAL_RESET_PATCH);
      setTarget(null);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存に失敗しました");
    } finally {
      setBusy(false);
    }
  }

  // 対応済みにする（ok=true）／アラートに戻す（ok=false）。
  // ほかの人が同時に押しても消えないよう、保存の直前に最新の値を読んでから1人分だけ変える
  async function setOk(g: RenewalGap, ok: boolean) {
    setOkBusy(g.workerId);
    setError(null);
    try {
      const supabase = createClient();
      const map = normalizeGapOk(await getAppSetting(supabase, RENEWAL_GAP_OK_KEY));
      if (ok) map[g.workerId] = { expiry: g.expiry, on: today };
      else delete map[g.workerId];
      await setAppSetting(supabase, RENEWAL_GAP_OK_KEY, map as unknown as Record<string, unknown>);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存に失敗しました");
    } finally {
      setOkBusy(null);
    }
  }

  const dismissedList = dismissed.length > 0 && (
    <div className="mt-2">
      <button
        type="button"
        onClick={() => setShowDismissed((v) => !v)}
        className="inline-flex items-center gap-1 text-xs font-bold text-muted underline"
      >
        {showDismissed ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        対応済みにした人 {dismissed.length}名を{showDismissed ? "閉じる" : "見る"}
      </button>
      {showDismissed && (
        <div className="mt-1.5 space-y-1.5">
          {dismissed.map((g) => (
            <div
              key={g.workerId}
              className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-border bg-surface px-3 py-2 text-xs"
            >
              <Link href={`/workers/${g.workerId}`} className="font-bold text-brand underline">
                {g.name}
              </Link>
              <span className="text-muted">
                在留期限 {g.expiry}（{remainingLabel(g.expiry, today)}）・{g.okOn || "—"} に対応済み
              </span>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => void setOk(g, false)}
                  disabled={okBusy === g.workerId}
                  className="ml-auto inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-border px-2.5 font-bold text-muted disabled:opacity-50"
                >
                  <Undo2 size={13} />
                  アラートに戻す
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );

  if (gaps.length === 0) {
    return (
      <div className="rounded-xl border border-border bg-surface px-3.5 py-2.5">
        <p className="text-xs text-muted">
          在留期限まで{RENEWAL_GAP_MONTHS}
          か月以内で、更新準備にも申請準備にも出ていない人はいません（退職・キャンセルの人と、対応済みにした人を除く）。
        </p>
        {error && <p className="mt-1 text-xs font-bold text-seal">{error}</p>}
        {dismissedList}
      </div>
    );
  }

  return (
    <div className="rounded-xl border-2 border-seal/40 bg-seal/5 px-3.5 py-3">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-1.5 text-left text-sm font-bold text-seal"
      >
        <AlertTriangle size={16} className="shrink-0" />
        <span className="flex-1">
          在留期限まで{RENEWAL_GAP_MONTHS}か月以内なのに、どの一覧にも出ていない人が {gaps.length}名います
        </span>
        {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
      </button>
      {open && (
        <div className="mt-2 space-y-2">
          <p className="text-[11px] leading-relaxed text-muted">
            退職・キャンセルになっておらず、この「更新準備」にも、TODO一覧の「申請準備」にも出ていない人です（入管へ申請して審査中の人と、退職の記録で退職予定〔退職日が先・未定〕の人、支援委託を終了して支援対象外になった人は出ません）。
            理由を見て直してください。弊社で更新しない人は、退職の随時報告書を作って在籍状況を「退職」にしてください。
            すでに対応済みの人は「対応済み」を押すと、このアラートから外れます（在留期限が変わると、また出ます）。
          </p>
          {error && <p className="text-xs font-bold text-seal">{error}</p>}
          {gaps.map((g) => (
            <div key={g.workerId} className="rounded-lg border border-border bg-surface px-3 py-2.5">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <Link href={`/workers/${g.workerId}`} className="text-sm font-bold text-brand underline">
                  {g.name}
                </Link>
                <span className="text-xs text-muted">
                  在留期限 {g.expiry}（{remainingLabel(g.expiry, today)}）
                </span>
              </div>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs leading-relaxed">
                {g.reasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
              <div className="mt-2 flex flex-wrap gap-2">
                {canEdit && g.resettable && (
                  <button
                    type="button"
                    onClick={() => setTarget(g)}
                    className="inline-flex min-h-[36px] items-center rounded-lg bg-brand px-3 text-xs font-bold text-white"
                  >
                    前回の記録を消して更新準備に出す
                  </button>
                )}
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => void setOk(g, true)}
                    disabled={okBusy === g.workerId}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-status-approved-fg/40 bg-status-approved-bg px-3 text-xs font-bold text-status-approved-fg disabled:opacity-50"
                  >
                    <Check size={14} />
                    {okBusy === g.workerId ? "保存中…" : "対応済み"}
                  </button>
                )}
              </div>
            </div>
          ))}
          {dismissedList}
        </div>
      )}
      <ConfirmDialog
        open={!!target}
        title="更新準備に出しますか？"
        message={`${target?.name ?? ""}さんの「在留更新の対応状況」「申請TODO番号」「申請準備の種類（新規）」を空にして、更新準備の一覧に出します。前回の申請のときの記録が残っているだけの場合に使ってください。`}
        confirmLabel="消して更新準備に出す"
        busy={busy}
        onConfirm={() => void reset()}
        onCancel={() => setTarget(null)}
      />
    </div>
  );
}
