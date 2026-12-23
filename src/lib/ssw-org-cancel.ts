import {
  SSW_CANCEL_LIMIT_MONTHS,
  SSW_CANCEL_TODO_TITLE,
  SSW_TODO_CANCELED_STATUS,
  isSswCancelable,
  type SswInsuranceRow,
  type SswInsuranceWorker,
  type SswTodoRef,
} from "@/lib/ssw-insurance";

// 所属機関ごとの解約（0253）。
// 外国人1人の保険の記録（workers）は1件だけなので、転職した人の「前の所属機関で入った保険」は
// ここに1件ずつ残して、今の所属機関での加入と混ざらないようにする。

export interface SswOrgCancel {
  id: string;
  worker_id: string;
  org_name: string; // 保険に入ったときの所属機関（被保険者証の受入企業）
  cert_no: string;
  start_on: string | null;
  expiry_on: string | null;
  leaving_on: string | null; // その所属機関の退職日
  todo_id: string | null;
  mailed_on: string | null;
  tracking_no: string;
  refund_amount: number | null;
  refund_paid_on: string | null;
  refund_sales_no: string;
  note: string;
  created_at: string;
}

export type SswOrgCancelInput = Pick<
  SswOrgCancel,
  "worker_id" | "org_name" | "cert_no" | "start_on" | "expiry_on" | "leaving_on"
>;

// TODOの内容。所属機関名を付けて、TODO一覧でもどこの保険の解約か分かるようにする
export function sswOrgCancelTodoTitle(orgName: string): string {
  return `${SSW_CANCEL_TODO_TITLE}（${orgName.trim()}）`;
}

// 解約手続きの表・返戻金の表で使う形にする。
// 番号・期限・退職日・郵送・返戻金を、その所属機関での内容に差し替える（外国人の id・氏名はそのまま）
export function sswOrgCancelWorker(rec: SswOrgCancel, worker: SswInsuranceWorker): SswInsuranceWorker {
  return {
    ...worker,
    ssw_insurance_no: rec.cert_no,
    ssw_insurance_start_on: rec.start_on,
    ssw_insurance_expiry_date: rec.expiry_on,
    leaving_on: rec.leaving_on,
    ssw_insurance_cancel_mailed_on: rec.mailed_on,
    ssw_insurance_cancel_tracking_no: rec.tracking_no,
    ssw_insurance_refund_amount: rec.refund_amount,
    ssw_insurance_refund_paid_on: rec.refund_paid_on,
    ssw_insurance_refund_sales_no: rec.refund_sales_no,
  };
}

export type SswCancelRow = SswInsuranceRow & { orgCancel?: SswOrgCancel };

export function sswOrgCancelRow(
  rec: SswOrgCancel,
  worker: SswInsuranceWorker,
  todo: SswTodoRef | undefined,
): SswCancelRow {
  return {
    worker: sswOrgCancelWorker(rec, worker),
    orgName: rec.org_name,
    burden: "",
    state: "cancel",
    todos: todo ? { cancel: todo } : {},
    orgCancel: rec,
  };
}

// 表の行の区別。同じ人が所属機関ごとに何行も出るので、人の id だけでは区別できない
export function sswCancelRowKey(row: { worker: { id: string }; orgCancel?: { id: string } }): string {
  return row.orgCancel?.id ?? row.worker.id;
}

// 解約が済んだか（キャンセルは「解約した」ではないので数えない）
export function isSswCancelTodoFinished(todo: SswTodoRef | undefined): boolean {
  return !!todo?.done && todo.status !== SSW_TODO_CANCELED_STATUS;
}

// 解約する保険の所属機関。退職の記録があれば、今の所属機関ではなく退職した所属機関
export function sswCancelOrgName(
  w: Pick<SswInsuranceWorker, "leaving_on" | "leaving_org_name">,
  currentOrgName: string,
): string {
  return (w.leaving_on && (w.leaving_org_name ?? "").trim()) || currentOrgName;
}

// 「解約済み」に出ているのに、番号も投函日も返戻金も無い人（まだ解約していないかもしれない）
export function isSswCancelRecordEmpty(w: SswInsuranceWorker): boolean {
  return (
    !(w.ssw_insurance_no ?? "").trim() &&
    !w.ssw_insurance_cancel_mailed_on &&
    w.ssw_insurance_refund_amount == null &&
    !w.ssw_insurance_refund_paid_on
  );
}

// 入力内容の注意（保存前に画面に出す）
export function sswOrgCancelWarnings(v: Omit<SswOrgCancelInput, "worker_id">, today: string): string[] {
  const list: string[] = [];
  if (!v.leaving_on) list.push("退職日が空です。届出書の「変更日」が空のまま出力されます。");
  if (v.leaving_on && v.start_on && v.leaving_on < v.start_on) {
    list.push("退職日が保険始期より前です。別の所属機関の退職日ではないか確認してください。");
  }
  if (v.start_on && v.expiry_on && v.expiry_on < v.start_on) list.push("保険終期が保険始期より前です。");
  if (v.expiry_on && !isSswCancelable({ ssw_insurance_no: "x", ssw_insurance_expiry_date: v.expiry_on }, today)) {
    list.push(`保険終期から${SSW_CANCEL_LIMIT_MONTHS}か月以上たっているため、解約できない可能性があります。`);
  }
  return list;
}
