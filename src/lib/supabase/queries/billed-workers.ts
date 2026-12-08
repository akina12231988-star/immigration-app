import type { SupabaseClient } from "@supabase/supabase-js";
import { listWorkersForBilling } from "@/lib/supabase/queries/workers";
import { currentMonth, summarizeMonthlyBilling } from "@/lib/monthly-billing";

// 今月の請求書作成の名簿で、この機関の行に載る人のID（請求書作成とまったく同じ判定を使う）。
// 当月中に退職・転職して出ていった人の行（退職精算）は在籍中ではないので除く。
// 取れないときは空（在籍中・審査中の判定だけで名簿を作る）
export async function billedWorkerIdsThisMonth(
  supabase: SupabaseClient,
  organizationId: string,
  today: string,
): Promise<Set<string>> {
  try {
    const workers = await listWorkersForBilling(supabase);
    const billing = summarizeMonthlyBilling(workers, [], currentMonth(today));
    const org = billing.orgs.find((o) => o.organizationId === organizationId);
    return new Set(
      (org?.rows ?? []).filter((r) => !r.leftThisMonth && !r.transferredOut).map((r) => r.worker.id),
    );
  } catch {
    return new Set();
  }
}
