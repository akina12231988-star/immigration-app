import { notFound, redirect } from "next/navigation";
import { AppHeader } from "@/components/AppHeader";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/supabase/queries/profiles";
import { getWorkerWithHistories } from "@/lib/supabase/queries/workers";
import { todayStr } from "@/lib/ssw/calc";
import { reinstateTransferredWorkers } from "@/lib/supabase/queries/resignations";
import { listOrganizations } from "@/lib/supabase/queries/organizations";
import { listApplicationsByWorker } from "@/lib/supabase/queries/applications";
import { listApplicationsByWorker as listJobApplicationsByWorker } from "@/lib/supabase/queries/jobs";
import { listPostings } from "@/lib/supabase/queries/postings";
import { getActiveCustodyNoForWorker } from "@/lib/supabase/queries/custody";
import { listOpenRemindersByWorker } from "@/lib/supabase/queries/reminders";
import { WorkerDetail } from "./WorkerDetail";
import { listSealsInBox } from "@/lib/supabase/queries/seals";
import { sealsForWorker } from "@/lib/seals";

export const dynamic = "force-dynamic";

export default async function WorkerDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const me = await getMyProfile();
  if (!me) redirect("/login");

  const { id } = await params;
  const supabase = await createClient();
  // 転職して今の所属機関で雇用が始まっているのに「退職」のままの人を「在籍中」に戻す（一覧を開いたときと同じ）
  if (me.role !== "viewer") await reinstateTransferredWorkers(supabase, todayStr()).catch(() => 0);
  const [worker, organizations, applications, jobApplications, postings, custodyNo, reminders, sealsInBox] =
    await Promise.all([
      getWorkerWithHistories(supabase, id),
      listOrganizations(supabase),
      // 各テーブル未作成でも詳細ページ自体は表示できるように握りつぶす
      listApplicationsByWorker(supabase, id).catch(() => []),
      listJobApplicationsByWorker(supabase, id).catch(() => []),
      listPostings(supabase).catch(() => []),
      // 原本を預かっていればIDの横に保管番号を出す
      getActiveCustodyNoForWorker(supabase, id).catch(() => null),
      // 進行中の督促（連絡・返事待ち）があればアラートを出す。テーブル未作成でも開ける
      listOpenRemindersByWorker(supabase, id).catch(() => []),
      // 印鑑BOXに、この人のフリガナに当てはまる印鑑があれば名前の横に出す（0162 未適用なら無し）
      listSealsInBox(supabase).catch(() => []),
    ]);
  if (!worker) notFound();
  const seals = sealsForWorker(sealsInBox, worker.kana).map((s) => s.kana);

  return (
    <>
      <AppHeader title="外国人詳細" backHref="/workers" />
      <WorkerDetail
        worker={worker}
        organizations={organizations}
        applications={applications}
        jobApplications={jobApplications}
        postings={postings}
        custodyNo={custodyNo}
        reminders={reminders}
        seals={seals}
        canEdit={me.role !== "viewer"}
      />
    </>
  );
}
