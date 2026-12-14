import type { SupabaseClient } from "@supabase/supabase-js";
import { pickEstimateChecklist, type EstimateChecklistLike } from "@/lib/estimate-summary";
import { normalizeOrganizationIntake } from "@/lib/organization-intake";
import type { StampFeePayer } from "@/lib/stamp-fee";

// 申請ごとの収入印紙代の負担（本人負担・会社負担・会社立替。分からなければ ''）。
// 請求書作成と同じく、その人の申請準備のうち負担が決まっているいちばん新しいものを使い、
// 申請準備で選んでいなければ所属機関の情報で選んだ負担を使う。
// 通知書受付・許可のお知らせ画像で、対象の人だけ読む
export async function stampPayersForApplications(
  supabase: SupabaseClient,
  apps: { id: string; workerId: string | null; organizationId: string | null; organizationName?: string | null }[],
): Promise<Record<string, StampFeePayer | "">> {
  const detail = await stampPayerDetailsForApplications(supabase, apps);
  return Object.fromEntries(Object.entries(detail).map(([k, v]) => [k, v.payer]));
}

// 負担と、その負担を決めた申請準備（無ければ null。所属機関の既定から決まったときも申請準備の id は入る）
export async function stampPayerDetailsForApplications(
  supabase: SupabaseClient,
  apps: { id: string; workerId: string | null; organizationId: string | null; organizationName?: string | null }[],
): Promise<Record<string, { payer: StampFeePayer | ""; checklistId: string | null }>> {
  const workerIds = [...new Set(apps.map((a) => a.workerId).filter((v): v is string => !!v))];
  const orgIds = [...new Set(apps.map((a) => a.organizationId).filter((v): v is string => !!v))];
  if (workerIds.length === 0) return {};
  const [prep, orgs] = await Promise.all([
    supabase
      .from("application_prep_checklists")
      .select("id, worker_id, todo_no, app_content, app_type, stamp_fee_payer, updated_at")
      .in("worker_id", workerIds),
    orgIds.length
      ? supabase.from("organizations").select("id, intake").in("id", orgIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (prep.error) throw prep.error;
  type Row = EstimateChecklistLike & { worker_id: string; id: string };
  const byWorker = new Map<string, Row[]>();
  for (const r of (prep.data as Row[] | null) ?? []) {
    const list = byWorker.get(r.worker_id) ?? [];
    list.push(r);
    byWorker.set(r.worker_id, list);
  }
  const orgDefault = new Map<string, string>();
  for (const o of (orgs.data as { id: string; intake: unknown }[] | null) ?? []) {
    orgDefault.set(o.id, normalizeOrganizationIntake(o.intake).stamp_fee_payer ?? "");
  }
  const out: Record<string, { payer: StampFeePayer | ""; checklistId: string | null }> = {};
  for (const a of apps) {
    if (!a.workerId) continue;
    const picked = pickEstimateChecklist(
      byWorker.get(a.workerId) ?? [],
      a.organizationName,
      a.organizationId ? orgDefault.get(a.organizationId) ?? "" : "",
    );
    out[a.id] = { payer: picked?.payer ?? "", checklistId: picked?.checklist.id ?? null };
  }
  return out;
}
