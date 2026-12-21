import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/supabase/queries/profiles";
import {
  getOrgRoster,
  getOrgUnderReviewWorkers,
  getOrganization,
} from "@/lib/supabase/queries/organizations";
import { listEmployees } from "@/lib/supabase/queries/employees";
import { listWorkersForSupport } from "@/lib/supabase/queries/workers";
import {
  isSupportedSsw1,
  supportManagerOptions,
  supportStaffOptions,
} from "@/lib/support-system";
import { todayStr } from "@/lib/application-alerts";
import { OrganizationRoster } from "@/components/organizations/OrganizationRoster";
import { OrgSsw2Instruction } from "@/components/organizations/OrgSsw2Instruction";
import { OrganizationContacts } from "@/components/organizations/OrganizationContacts";
import { ssw2DutiesOf } from "@/lib/org-ssw2-duties";
import { OrganizationDetail } from "./OrganizationDetail";
import { signOrgIconUrls } from "@/lib/supabase/queries/org-icons";
import { canUseUnifiedPrep } from "@/lib/unified-prep";

export const dynamic = "force-dynamic";

// 所属機関の詳細。登録済みの内容は表示し、未記入の欄だけこの画面で入力・保存できる
// （登録済み内容の修正は一覧の鉛筆ボタンから）
export default async function OrganizationDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const me = await getMyProfile();
  if (!me) redirect("/login");
  if (me.role === "viewer") redirect("/");

  const { id } = await params;
  const supabase = await createClient();
  const organization = await getOrganization(supabase, id);
  if (!organization) notFound();

  const [employees, workers, roster] = await Promise.all([
    listEmployees(supabase),
    listWorkersForSupport(supabase),
    // 在籍者・過去の在籍者。取得に失敗しても機関の画面は開けるようにするが、
    // 「0名」と紛らわしく見せないよう、失敗した事実は画面に出す
    getOrgRoster(supabase, id).then(
      (r) => ({ ...r, error: null as string | null }),
      (e: unknown) => ({
        current: [],
        past: [],
        error: e instanceof Error ? e.message : "在籍者の取得に失敗しました",
      }),
    ),
  ]);
  // この機関への申請が審査中・許可済（在留カード受け取り待ち）の人。
  // 在留カードを受け取るまでは「現在の所属機関」がこの機関にならないため、在籍名簿とは別に拾う
  const applying = await getOrgUnderReviewWorkers(
    supabase,
    id,
    new Set([...roster.current, ...roster.past].map((w) => w.id)),
  ).catch(() => []);
  // ロゴマーク・代表者の顔写真（0221）の表示用URL
  const iconUrls = await signOrgIconUrls([organization.logo_path, organization.rep_photo_path]).catch(
    () => ({}) as Record<string, string>,
  );
  const workerCount = workers.filter(
    (w) => w.current_organization_id === id && isSupportedSsw1(w),
  ).length;

  return (
    <>
      {/* 会社名のバー・編集/保存ボタン・タブは OrganizationDetail の中で上部に固定表示する。
          在籍者は「支援体制・在籍者」、２号の指導体制は「２号の指導体制」のタブに出す */}
      <OrganizationDetail
        organization={organization}
        iconUrls={iconUrls}
        managerNames={supportManagerOptions(employees, todayStr())}
        staffNames={supportStaffOptions(employees, todayStr())}
        workerCount={workerCount}
        roster={
          <OrganizationRoster
            organizationId={id}
            current={roster.current}
            applying={applying}
            past={roster.past}
            today={todayStr()}
            error={roster.error}
            showRefForms={canUseUnifiedPrep(me.role)}
          />
        }
        // 特定技能２号の指導体制（誰が誰を指導するか・あと何人受け入れられるか）
        ssw2={<OrgSsw2Instruction organizationId={id} organizationName={organization.name} duties={ssw2DutiesOf(organization)} canEdit />}
        // 会社との連絡の記録（連絡があった日・方法・内容・対応した人）
        contacts={<OrganizationContacts organizationId={id} canEdit />}
      />
    </>
  );
}
