import { redirect } from "next/navigation";
import { AppHeader } from "@/components/AppHeader";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/supabase/queries/profiles";
import { listWorkersWithOrg } from "@/lib/supabase/queries/workers";
import { listOrganizations } from "@/lib/supabase/queries/organizations";
import { listApplications } from "@/lib/supabase/queries/applications";
import { stuckApplications } from "@/lib/renewal-filter";
import { renewalPrepGaps } from "@/lib/renewal-gaps";
import { todayStr } from "@/lib/application-alerts";
import { RenewalPrepClient } from "./RenewalPrepClient";

export const dynamic = "force-dynamic";

// 更新準備: 在留期限が4か月以内でTODO番号が未入力の人に、TODO作成を案内する画面
export default async function RenewalPrepPage() {
  // ログイン確認とデータ取得を並列に行い、ページ表示までの待ち時間を短縮する
  const supabase = await createClient();
  const [me, workers, applications, organizations] = await Promise.all([
    getMyProfile(),
    listWorkersWithOrg(supabase).catch(() => []),
    listApplications(supabase).catch(() => []),
    listOrganizations(supabase).catch(() => []),
  ]);
  if (!me) redirect("/login");
  // 申請の途中（審査中・在留カード受け取り待ち）の申請。取下げた申請と、
  // 許可年月日が記録済みで状態を進め忘れているだけの申請は除く
  const stuck = stuckApplications(applications, workers);
  // 在留期限まで3か月以内なのに、更新準備にも申請準備にも出ていない人（理由つき）
  const gaps = renewalPrepGaps(workers, stuck, todayStr());

  return (
    <>
      <AppHeader title="更新準備" backHref="/" />
      <RenewalPrepClient
        workers={workers}
        organizations={organizations.map((o) => ({ id: o.id, name: o.name }))}
        underReviewWorkerIds={[...new Set(stuck.map((a) => a.workerId as string))]}
        gaps={gaps}
        canEdit={me.role !== "viewer"}
      />
    </>
  );
}
