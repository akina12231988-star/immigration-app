import type { ContractChangeRow, SupportEndRow } from "@/types/db";

// 外国人詳細の「TODO」カードに出す、退職以外の随時報告書（支援委託終了・契約内容変更）の記録。
// これらは随時報告TODO番号だけを持ち、TODOの表には行が作られないため、記録そのものを並べる
export interface WorkerAdhocReportItem {
  key: string;
  label: string; // 支援委託終了 / 契約内容変更
  href: string; // 押すと開く随時報告書の画面
  todoNo: string;
  title: string;
  status: string; // 準備中 / 署名依頼中 / 投函完了
  date: string; // 並び替え用（終了年月日・変更年月日）
}

export function workerAdhocReportItems(
  supportEnds: Pick<SupportEndRow, "id" | "todo_no" | "ended_on" | "org_name" | "status">[],
  contractChanges: Pick<ContractChangeRow, "id" | "todo_no" | "changed_on" | "org_name" | "status">[],
): WorkerAdhocReportItem[] {
  const items: WorkerAdhocReportItem[] = [
    ...supportEnds.map((r) => ({
      key: `se-${r.id}`,
      label: "支援委託終了",
      href: "/resignations/support-end",
      todoNo: r.todo_no,
      title: `支援委託終了の随時報告書${r.org_name ? `（${r.org_name}）` : ""}${r.ended_on ? ` 終了年月日 ${r.ended_on}` : ""}`,
      status: r.status || "準備中",
      date: r.ended_on ?? "",
    })),
    ...contractChanges.map((r) => ({
      key: `cc-${r.id}`,
      label: "契約内容変更",
      href: "/resignations/contract-changes",
      todoNo: r.todo_no,
      title: `契約内容変更の随時報告書${r.org_name ? `（${r.org_name}）` : ""}${r.changed_on ? ` 変更年月日 ${r.changed_on}` : ""}`,
      status: r.status || "準備中",
      date: r.changed_on ?? "",
    })),
  ];
  return items.sort((a, b) => b.date.localeCompare(a.date));
}
