import { redirect } from "next/navigation";
import { AppHeader } from "@/components/AppHeader";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/supabase/queries/profiles";
import { listSupportEnds } from "@/lib/supabase/queries/support-end";
import { listWorkersForSupportEnd } from "@/lib/supabase/queries/workers";
import { listOrganizations } from "@/lib/supabase/queries/organizations";
import { AdhocReportTabs } from "../AdhocReportTabs";
import { SupportEndClient } from "./SupportEndClient";

export const dynamic = "force-dynamic";

export default async function SupportEndPage({
  searchParams,
}: {
  // 申請詳細の「在留カードを受け取った」あとの案内から来たときは、この人を選んだ状態で開く
  searchParams: Promise<{ worker?: string; permit?: string; card?: string }>;
}) {
  const sp = await searchParams;
  const me = await getMyProfile();
  if (!me) redirect("/login");

  const supabase = await createClient();
  const canEdit = me.role !== "viewer";
  const [records, workers, organizations] = await Promise.all([
    // 0135 が未適用でもページは開けるようにする（一覧は0件になる）
    listSupportEnds(supabase).catch(() => []),
    canEdit ? listWorkersForSupportEnd(supabase).catch(() => []) : Promise.resolve([]),
    canEdit ? listOrganizations(supabase).catch(() => []) : Promise.resolve([]),
  ]);

  return (
    <>
      <AppHeader title="随時報告書" backHref="/" />
      <div className="mb-4">
        <AdhocReportTabs />
      </div>
      <SupportEndClient
        records={records}
        workers={workers}
        organizations={organizations}
        canEdit={canEdit}
        canDelete={me.role !== "viewer"}
        preset={
          sp.worker
            ? { workerId: sp.worker, permitDate: sp.permit ?? "", cardNo: sp.card ?? "" }
            : undefined
        }
      />
    </>
  );
}
