import { redirect } from "next/navigation";
import { AppHeader } from "@/components/AppHeader";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/supabase/queries/profiles";
import { listWorkersWithOrg } from "@/lib/supabase/queries/workers";
import { listOrganizations } from "@/lib/supabase/queries/organizations";
import { listApplications } from "@/lib/supabase/queries/applications";
import { stuckApplications } from "@/lib/renewal-filter";
import {
  normalizeGapOk,
  isPrepTodoFinished,
  plannedLeavingWorkerIds,
  supportEndedWorkerIds,
  RENEWAL_GAP_OK_KEY,
  renewalPrepGaps,
  splitDismissedGaps,
  withoutFinishedPrep,
  workersWithFinishedTodo,
} from "@/lib/renewal-gaps";
import { getAppSetting } from "@/lib/supabase/queries/app-settings";
import { listTodos, listTodoStatusOptions } from "@/lib/supabase/queries/todos";
import { isImmigrationAppliedStatus, stageOfStatus } from "@/lib/todo";
import { todayStr } from "@/lib/application-alerts";
import { RenewalPrepClient } from "./RenewalPrepClient";

export const dynamic = "force-dynamic";

// 更新準備: 在留期限が4か月以内でTODO番号が未入力の人に、TODO作成を案内する画面
export default async function RenewalPrepPage() {
  // ログイン確認とデータ取得を並列に行い、ページ表示までの待ち時間を短縮する
  const supabase = await createClient();
  const [me, allWorkers, applications, organizations, todos, statusOptions, gapOk, leavings, supportEnds] =
    await Promise.all([
    getMyProfile(),
    listWorkersWithOrg(supabase).catch(() => []),
    listApplications(supabase).catch(() => []),
    listOrganizations(supabase).catch(() => []),
    listTodos(supabase).catch(() => []),
    listTodoStatusOptions(supabase).catch(() => []),
    // アラートで「対応済み」にした人（読めなくても画面は出す）
    getAppSetting(supabase, RENEWAL_GAP_OK_KEY).catch(() => null),
    // 退職の記録（退職予定の人はアラートに出さない）。読めなくても画面は出す
    supabase
      .from("resignations")
      .select("worker_id, leaving_on")
      .then(({ data }) => (data as { worker_id: string | null; leaving_on: string | null }[] | null) ?? []),
    // 支援委託終了の随時報告書の記録（支援対象外になった人は更新準備の対象外にする）
    supabase
      .from("support_end_records")
      .select("worker_id")
      .then(({ data }) => (data as { worker_id: string | null }[] | null) ?? []),
  ]);
  if (!me) redirect("/login");
  // 前回の申請準備のTODOが完了（または削除）しているのに、外国人詳細にその番号・状態が残っている人は、
  // 残っている記録を無いものとして扱う（次の更新の準備に出す。カードで保存すると新しい番号に置き換わる）
  // その外国人の入管申請の記録の申請日（「入管へ申請！！」のTODOが提出済みかを見るのに使う）
  const appDatesByWorker = new Map<string, string[]>();
  for (const a of applications) {
    if (!a.workerId || !a.applicationDate) continue;
    appDatesByWorker.set(a.workerId, [...(appDatesByWorker.get(a.workerId) ?? []), a.applicationDate]);
  }
  const finished = workersWithFinishedTodo(allWorkers, todos, (t, workerId) =>
    isPrepTodoFinished(
      t,
      stageOfStatus(t.status, statusOptions) === "完了",
      isImmigrationAppliedStatus(t.status),
      appDatesByWorker.get(workerId) ?? [],
    ),
  );
  // 支援委託を終了して支援対象外になった人は、弊社で更新の準備をしないので、更新準備にもアラートにも出さない
  const supportEnded = supportEndedWorkerIds(allWorkers, supportEnds);
  const workers = allWorkers
    .filter((w) => !supportEnded.has(w.id))
    .map((w) => (finished.has(w.id) ? withoutFinishedPrep(w) : w));
  // 申請の途中（審査中・在留カード受け取り待ち）の申請。取下げた申請と、
  // 許可年月日が記録済みで状態を進め忘れているだけの申請は除く
  const stuck = stuckApplications(applications, workers);
  // 在留期限まで3か月以内なのに、更新準備にも申請準備にも出ていない人（理由つき）
  // 「対応済み」にした人（在留期限が同じ間）はアラートから外して、下にまとめる
  const { active: gaps, dismissed: dismissedGaps } = splitDismissedGaps(
    renewalPrepGaps(workers, stuck, todayStr(), undefined, plannedLeavingWorkerIds(leavings, todayStr())),
    normalizeGapOk(gapOk),
  );

  return (
    <>
      <AppHeader title="更新準備" backHref="/" />
      <RenewalPrepClient
        workers={workers}
        organizations={organizations.map((o) => ({ id: o.id, name: o.name }))}
        underReviewWorkerIds={[...new Set(stuck.map((a) => a.workerId as string))]}
        gaps={gaps}
        dismissedGaps={dismissedGaps}
        canEdit={me.role !== "viewer"}
      />
    </>
  );
}
