"use client";

import { CalendarClock, RotateCcw } from "lucide-react";
import { slashDate } from "@/lib/ssw-insurance";
import { EXEMPT_RESULT_MONTHS, NENKIN_REISSUE_STATUS, exemptWaitInfo } from "@/lib/nenkin-exempt";

// 年金免除結果待ちの案内: 結果が出る目安の日と、年金記録の発行し直し
export function NenkinExemptWait({
  appliedOn,
  today,
  canEdit,
  onReissue,
}: {
  appliedOn: string | null;
  today: string;
  canEdit: boolean;
  onReissue: () => void;
}) {
  const info = exemptWaitInfo(appliedOn, today);
  if (!info) {
    return (
      <p className="text-[11px] font-bold text-status-notice-fg">
        免除の手続きをした日を入れると、結果が出る目安の日（{EXEMPT_RESULT_MONTHS}か月後）を出します。
      </p>
    );
  }
  return (
    <div
      className={`flex flex-wrap items-center gap-2 rounded-lg px-2.5 py-2 text-[11px] ${
        info.due ? "bg-seal/10 text-seal" : "bg-status-notice-bg text-status-notice-fg"
      }`}
    >
      <CalendarClock size={14} className="shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block font-bold">
          {info.due
            ? "免除の結果が出る時期です。年金記録を発行し直してください"
            : `結果が出る目安: ${slashDate(info.resultOn)}（あと${info.days}日）`}
        </span>
        <span className="block">
          {info.due
            ? `目安の日 ${slashDate(info.resultOn)}${info.days < 0 ? `（${-info.days}日過ぎています）` : "（今日）"}`
            : "この日になったら、年金記録の発行し直しをダッシュボードで知らせます。"}
        </span>
      </span>
      {canEdit && (
        <button
          type="button"
          onClick={onReissue}
          className={`flex min-h-[32px] items-center gap-1 rounded-lg px-2.5 font-bold ${
            info.due ? "bg-seal text-seal-foreground" : "border border-border bg-surface text-brand"
          }`}
          title={`準備状況を「${NENKIN_REISSUE_STATUS}」にして、依頼日を今日にします。免除の手続き日は備考に残ります`}
        >
          <RotateCcw size={12} />
          {info.due ? "年金記録の再発行を依頼する" : "結果が出たので再発行を依頼する"}
        </button>
      )}
    </div>
  );
}
