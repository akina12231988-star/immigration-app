"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ChevronDown, ChevronUp } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { updateWorker } from "@/lib/supabase/queries/workers";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { remainingLabel } from "@/lib/worker-alerts";
import { RENEWAL_GAP_MONTHS, RENEWAL_RESET_PATCH, type RenewalGap } from "@/lib/renewal-gaps";

// 在留期限まで3か月以内なのに、退職にもなっておらず、更新準備にも申請準備にも
// 出ていない人を理由つきで出す。前回の準備の記録が残っているだけなら、ボタンで消して更新準備に出せる
export function RenewalGapsPanel({
  gaps,
  today,
  canEdit,
}: {
  gaps: RenewalGap[];
  today: string;
  canEdit: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(true);
  const [target, setTarget] = useState<RenewalGap | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (gaps.length === 0) {
    return (
      <p className="rounded-xl border border-border bg-surface px-3.5 py-2.5 text-xs text-muted">
        在留期限まで{RENEWAL_GAP_MONTHS}
        か月以内で、更新準備にも申請準備にも出ていない人はいません（退職・キャンセルの人を除く）。
      </p>
    );
  }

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
            退職・キャンセルになっておらず、この「更新準備」にも、TODO一覧の「申請準備」にも出ていない人です。
            理由を見て直してください。弊社で更新しない人は、退職の随時報告書を作って在籍状況を「退職」にしてください。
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
                {g.applicationId && (
                  <Link
                    href={`/applications/${g.applicationId}`}
                    className="inline-flex min-h-[36px] items-center rounded-lg border border-border px-3 text-xs font-bold"
                  >
                    入管申請の記録を開く
                  </Link>
                )}
                {canEdit && g.resettable && (
                  <button
                    type="button"
                    onClick={() => setTarget(g)}
                    className="inline-flex min-h-[36px] items-center rounded-lg bg-brand px-3 text-xs font-bold text-white"
                  >
                    前回の記録を消して更新準備に出す
                  </button>
                )}
              </div>
            </div>
          ))}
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
