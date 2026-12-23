import type { PrepDocStatusInput } from "@/lib/supabase/queries/application-prep";
import { addMonthsDate, slashDate } from "@/lib/ssw-insurance";
import { daysUntil } from "@/lib/worker-alerts";

// 年金免除の結果待ち（申請準備の「年金記録」）。
// 免除の手続きをしてから結果が出るまで約2か月かかる。結果が出たら、免除が載った年金記録を発行し直す。
// 手続きした日は prep_doc_statuses.date_on に入れる。

export const PREP_STATUS_EXEMPT_WAIT = "年金免除結果待ち";
export const NENKIN_REISSUE_STATUS = "秋吉伽恋に発行依頼中";
export const EXEMPT_RESULT_MONTHS = 2;

export interface ExemptWaitInfo {
  resultOn: string; // 結果が出る目安の日
  days: number; // 今日からの日数（過ぎていれば負）
  due: boolean; // 目安の日になった（年金記録を発行し直す時期）
}

export function exemptWaitInfo(appliedOn: string | null | undefined, today: string): ExemptWaitInfo | null {
  if (!appliedOn || !/^\d{4}-\d{2}-\d{2}$/.test(appliedOn)) return null;
  const resultOn = addMonthsDate(appliedOn, EXEMPT_RESULT_MONTHS);
  const days = daysUntil(resultOn, today);
  return { resultOn, days, due: days <= 0 };
}

// 準備状況を変えたときに、日付と備考をどうするか（変えなくてよければ {}）。
//  ・結果待ちにしたとき: 前の状況の日付（依頼日）が免除の手続き日に見えないよう、空にする
//  ・結果待ちから変えたとき: 手続き日を備考に残して、日付を空にする（次の状況の依頼日などに使うため）
export function exemptStatusChange(
  before: Pick<PrepDocStatusInput, "status" | "date_on" | "memo">,
  nextStatus: string,
): Partial<Pick<PrepDocStatusInput, "date_on" | "memo">> {
  if (before.status === nextStatus) return {};
  if (nextStatus === PREP_STATUS_EXEMPT_WAIT) return { date_on: null };
  if (before.status !== PREP_STATUS_EXEMPT_WAIT || !before.date_on) return {};
  const line = `年金免除の手続き日 ${slashDate(before.date_on)}`;
  const memo = before.memo ?? "";
  return { date_on: null, memo: memo.includes(line) ? memo : [memo, line].filter(Boolean).join("\n") };
}

export interface ExemptWaitRow {
  worker_id: string;
  todo_no: string;
  status: string;
  date_on: string | null;
  updated_at: string;
}

// 年金記録を発行し直す時期になった人（目安の日が早い順）。
// 1人に準備リストがいくつもあるときは、最後に更新した年金記録の状況だけを見る
// （新しいリストで発行し直したのに、前のリストのアラートが残らないように）
export function exemptDueRows(rows: ExemptWaitRow[], today: string): (ExemptWaitRow & { info: ExemptWaitInfo })[] {
  const latest = new Map<string, ExemptWaitRow>();
  for (const r of rows) {
    if (!r.status) continue;
    const cur = latest.get(r.worker_id);
    if (!cur || r.updated_at > cur.updated_at) latest.set(r.worker_id, r);
  }
  return [...latest.values()]
    .flatMap((r) => {
      const info = r.status === PREP_STATUS_EXEMPT_WAIT ? exemptWaitInfo(r.date_on, today) : null;
      return info?.due ? [{ ...r, info }] : [];
    })
    .sort((a, b) => a.info.resultOn.localeCompare(b.info.resultOn));
}
