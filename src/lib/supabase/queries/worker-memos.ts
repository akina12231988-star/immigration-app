import type { SupabaseClient } from "@supabase/supabase-js";
import type { WorkerMemo, WorkerMemoInput } from "@/lib/worker-memos";

// ---- 外国人ごとのメモ（0245_worker_memos.sql） ----

export async function listWorkerMemos(supabase: SupabaseClient, workerId: string): Promise<WorkerMemo[]> {
  const { data, error } = await supabase
    .from("worker_memos")
    .select("*")
    .eq("worker_id", workerId)
    .order("memo_on", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data as WorkerMemo[]) ?? [];
}

export async function insertWorkerMemo(supabase: SupabaseClient, input: WorkerMemoInput): Promise<WorkerMemo> {
  const { data, error } = await supabase.from("worker_memos").insert(input).select().single();
  if (error) throw error;
  return data as WorkerMemo;
}

export async function updateWorkerMemo(
  supabase: SupabaseClient,
  id: string,
  patch: Partial<Omit<WorkerMemoInput, "worker_id">>,
): Promise<void> {
  const { error } = await supabase.from("worker_memos").update(patch).eq("id", id);
  if (error) throw error;
}

export async function deleteWorkerMemo(supabase: SupabaseClient, id: string): Promise<void> {
  const { error } = await supabase.from("worker_memos").delete().eq("id", id);
  if (error) throw error;
}

// ログイン中の人の名前（メモの入力者に最初から入れておく）。名前が無ければメールアドレス、読めなければ空
export async function getMyDisplayName(supabase: SupabaseClient): Promise<string> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return "";
  const { data } = await supabase.from("profiles").select("display_name, email").eq("id", user.id).maybeSingle();
  const p = data as { display_name?: string | null; email?: string | null } | null;
  return (p?.display_name ?? "").trim() || (p?.email ?? user.email ?? "").trim();
}
