import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/supabase/queries/profiles";
import { getOrganization, getOrgRoster, getOrgUnderReviewWorkers } from "@/lib/supabase/queries/organizations";
import { listUnderReviewWorkerIdSet } from "@/lib/supabase/queries/applications";
import { billedWorkerIdsThisMonth } from "@/lib/supabase/queries/billed-workers";
import { splitCurrentRoster } from "@/lib/org-roster-groups";
import { pickWageNoticeWorkers } from "@/lib/wage-notice";
import { todayStr } from "@/lib/ssw/calc";
import { WagePremiumSheet } from "./WagePremiumSheet";

export const dynamic = "force-dynamic";

// 時給と割増賃金の一覧（A4横）。
// 所属機関の在籍名簿から開き、名簿（在籍中・審査中）の一人ずつ、賃金と適用開始日、
// 1時間あたりの賃金に割増率をかけた時給の額を並べて印刷する。名簿の選び方は「最低賃金の案内」と同じ
export default async function OrganizationWagePremiumPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await getMyProfile();
  if (!me) redirect("/login");

  const { id } = await params;
  const supabase = await createClient();
  const organization = await getOrganization(supabase, id);
  if (!organization) notFound();

  const roster = await getOrgRoster(supabase, id).catch(() => ({ current: [], past: [] }));
  const { active, notYet } = splitCurrentRoster(roster.current);
  const today = todayStr();
  const [linkedUnderReviewIds, applying, billedIds] = await Promise.all([
    listUnderReviewWorkerIdSet(
      supabase,
      notYet.map((w) => w.id),
    ).catch(() => new Set<string>()),
    getOrgUnderReviewWorkers(
      supabase,
      id,
      new Set(roster.current.map((w) => w.id)),
    ).catch(() => []),
    billedWorkerIdsThisMonth(supabase, id, today),
  ]);
  const underReviewIds = new Set([...linkedUnderReviewIds, ...applying.map((w) => w.id)]);
  const workers = pickWageNoticeWorkers(active, [...notYet, ...applying], underReviewIds, billedIds);

  return (
    <WagePremiumSheet
      organizationId={organization.id}
      organizationName={organization.name}
      workers={workers}
      annualWorkHours={organization.annual_work_hours ?? 0}
      today={today}
    />
  );
}
