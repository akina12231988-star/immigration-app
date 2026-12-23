import type { SupabaseClient } from "@supabase/supabase-js";
import { PREP_STATUS_EXEMPT_WAIT, type ExemptWaitRow } from "@/lib/nenkin-exempt";

// 年金免除の結果待ちがある外国人の、年金記録の準備状況（その人の準備リスト全部の分）
export async function listExemptWaitRows(supabase: SupabaseClient): Promise<ExemptWaitRow[]> {
  const waiting = await supabase
    .from("prep_doc_statuses")
    .select("checklist_id")
    .eq("doc_id", "nenkin")
    .eq("status", PREP_STATUS_EXEMPT_WAIT);
  if (waiting.error) throw waiting.error;
  const waitingIds = ((waiting.data as { checklist_id: string }[] | null) ?? []).map((r) => r.checklist_id);
  if (waitingIds.length === 0) return [];
  const owners = await supabase.from("application_prep_checklists").select("worker_id").in("id", waitingIds);
  if (owners.error) throw owners.error;
  const workerIds = [...new Set(((owners.data as { worker_id: string }[] | null) ?? []).map((r) => r.worker_id))];
  const lists = await supabase
    .from("application_prep_checklists")
    .select("id, worker_id, todo_no")
    .in("worker_id", workerIds);
  if (lists.error) throw lists.error;
  const byId = new Map(
    ((lists.data as { id: string; worker_id: string; todo_no: string | null }[] | null) ?? []).map((l) => [l.id, l]),
  );
  const { data, error } = await supabase
    .from("prep_doc_statuses")
    .select("checklist_id, status, date_on, updated_at")
    .eq("doc_id", "nenkin")
    .in("checklist_id", [...byId.keys()]);
  if (error) throw error;
  return (
    (data as { checklist_id: string; status: string; date_on: string | null; updated_at: string }[] | null) ?? []
  ).flatMap((r) => {
    const list = byId.get(r.checklist_id);
    return list ? [{ ...r, worker_id: list.worker_id, todo_no: list.todo_no ?? "" }] : [];
  });
}
