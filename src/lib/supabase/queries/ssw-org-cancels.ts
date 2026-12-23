import type { SupabaseClient } from "@supabase/supabase-js";
import { SSW_INSURANCE_TODO_KIND, type SswInsuranceWorker } from "@/lib/ssw-insurance";
import { sswOrgCancelTodoTitle, type SswOrgCancel, type SswOrgCancelInput } from "@/lib/ssw-org-cancel";
import { insertTodo, updateTodo } from "@/lib/supabase/queries/todos";
import { updateSswInsurance, type SswInsurancePatch } from "@/lib/supabase/queries/ssw-insurance";

// 所属機関ごとの解約（0253_ssw_insurance_org_cancels.sql）の読み書き
const TABLE = "ssw_insurance_org_cancels";
export const SSW_ORG_CANCEL_MIGRATION = "0253_ssw_insurance_org_cancels.sql";

export async function listSswOrgCancels(supabase: SupabaseClient, workerId?: string): Promise<SswOrgCancel[]> {
  const base = supabase.from(TABLE).select("*");
  const { data, error } = await (workerId ? base.eq("worker_id", workerId) : base).order("created_at", {
    ascending: false,
  });
  if (error) throw error;
  return (data as SswOrgCancel[] | null) ?? [];
}

export async function updateSswOrgCancel(
  supabase: SupabaseClient,
  id: string,
  patch: Partial<Omit<SswOrgCancel, "id" | "worker_id" | "created_at">>,
): Promise<void> {
  const { error } = await supabase.from(TABLE).update(patch).eq("id", id);
  if (error) throw error;
}

export async function deleteSswOrgCancel(supabase: SupabaseClient, id: string): Promise<void> {
  const { error } = await supabase.from(TABLE).delete().eq("id", id);
  if (error) throw error;
}

// 解約手続きのTODOを作って（または reuseTodoId のTODOを付け替えて）記録にひも付ける
export async function linkSswOrgCancelTodo(
  supabase: SupabaseClient,
  rec: Pick<SswOrgCancel, "id" | "worker_id" | "org_name">,
  reuse?: { todoId: string; status?: string },
): Promise<string> {
  const title = sswOrgCancelTodoTitle(rec.org_name);
  let todoId = reuse?.todoId ?? "";
  if (reuse) await updateTodo(supabase, reuse.todoId, { title, ...(reuse.status ? { status: reuse.status } : {}) });
  else {
    todoId = (
      await insertTodo(supabase, { kind: SSW_INSURANCE_TODO_KIND, worker_id: rec.worker_id, title, status: "未着手" })
    ).id;
  }
  await updateSswOrgCancel(supabase, rec.id, { todo_id: todoId });
  return todoId;
}

// 外国人の保険の記録（workers）を空にする内容。所属機関ごとの記録に移したあとに使う
const CLEARED: SswInsurancePatch = {
  ssw_insurance_no: "",
  ssw_insurance_expiry_date: null,
  ssw_insurance_start_on: null,
  ssw_insurance_paid_on: null,
  ssw_insurance_request_no: "",
  ssw_insurance_requested_on: null,
  ssw_insurance_cancel_mailed_on: null,
  ssw_insurance_cancel_tracking_no: "",
  ssw_insurance_refund_amount: null,
  ssw_insurance_refund_paid_on: null,
  ssw_insurance_refund_sales_no: "",
};

// 所属機関ごとの解約を1件追加して、解約手続きのTODOを作る。
//  ・reuse: すでにある解約手続きのTODOを使う（二重に作らない）
//  ・moveFrom: 外国人の保険の記録をこちらに移す（今の所属機関での加入手続きができるようになる）。
//    記録とTODOができてから元を空にするので、途中で失敗しても元の記録は残る
export async function createSswOrgCancel(
  supabase: SupabaseClient,
  input: SswOrgCancelInput,
  opts: { reuse?: { todoId: string; status?: string }; moveFrom?: SswInsuranceWorker } = {},
): Promise<SswOrgCancel> {
  const same = (await listSswOrgCancels(supabase, input.worker_id)).find((r) => r.cert_no === input.cert_no);
  if (same) throw new Error(`被保険者番号 ${input.cert_no} は、${same.org_name}の解約としてもう登録されています`);
  const w = opts.moveFrom;
  const { data, error } = await supabase
    .from(TABLE)
    .insert({
      ...input,
      ...(w
        ? {
            mailed_on: w.ssw_insurance_cancel_mailed_on ?? null,
            tracking_no: w.ssw_insurance_cancel_tracking_no ?? "",
            refund_amount: w.ssw_insurance_refund_amount ?? null,
            refund_paid_on: w.ssw_insurance_refund_paid_on ?? null,
            refund_sales_no: w.ssw_insurance_refund_sales_no ?? "",
            note: [
              w.ssw_insurance_request_no && `受付番号 ${w.ssw_insurance_request_no}`,
              w.ssw_insurance_requested_on && `加入依頼日 ${w.ssw_insurance_requested_on}`,
              w.ssw_insurance_paid_on && `振込日 ${w.ssw_insurance_paid_on}`,
            ]
              .filter(Boolean)
              .join("・"),
          }
        : {}),
    })
    .select("*")
    .single();
  if (error) throw error;
  const rec = data as SswOrgCancel;
  await linkSswOrgCancelTodo(supabase, rec, opts.reuse);
  if (w) await updateSswInsurance(supabase, w.id, CLEARED);
  return rec;
}
