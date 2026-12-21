import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/supabase/queries/profiles";
import { getResignationForForms } from "@/lib/supabase/queries/resignations";
import { isSswCancelable } from "@/lib/ssw-insurance";
import { todayStr } from "@/lib/ssw/calc";
import { normalizeOrganizationIntake } from "@/lib/organization-intake";
import { adhocReportStatus } from "@/lib/adhoc-report-progress";
import { needsKoyoJokyoForm } from "@/lib/koyo-jokyo";
import { ResignationForms } from "./ResignationForms";

export const dynamic = "force-dynamic";

export default async function ResignationFormsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const me = await getMyProfile();
  if (!me) redirect("/login");

  const { id } = await params;
  const supabase = await createClient();
  const resignation = await getResignationForForms(supabase, id);
  if (!resignation || !resignation.workers) notFound();
  // 様式には退職日を書く欄があるため、退職日が未定のうちは作成画面を開かない
  // （一覧に「退職日を聞いて！！」と出ているので、そこで入れてもらう）
  if (!resignation.leaving_on) redirect("/resignations");

  const w = resignation.workers;
  return (
    <ResignationForms
      resignation={{
        id: resignation.id,
        kind: resignation.kind,
        reason: resignation.reason,
        leavingOn: resignation.leaving_on,
        todoNo: resignation.todo_no,
        orgName: resignation.org_name,
        orgAddress: resignation.org_address,
        orgContact: resignation.org_contact,
        note: resignation.note ?? "",
        organizationId: resignation.organization_id,
        orgCorporateNo: resignation.organizations?.corporate_no ?? "",
        businessCategory: resignation.organizations?.business_category ?? "",
        // 所属機関に登録した「定期報告書・随時報告書の担当者名」を様式の担当者欄の初期値にする
        orgReportStaff: normalizeOrganizationIntake(resignation.organizations?.intake).report_staff,
        // 雇用保険の適用事業所でない所属機関は、外国人雇用状況届出書（離職）と事業主の確認書類も用意する
        koyoUncovered: needsKoyoJokyoForm(
          normalizeOrganizationIntake(resignation.organizations?.intake).koyo_covered,
        ),
        // 様式をダウンロードしたら「署名依頼中」へ進めるための今の進み具合（0086）
        status: adhocReportStatus(resignation),
        // 1の4（本人が提出）の案内日・弊社で投函した日（0248 未適用なら undefined）
        form14GuidedOn: resignation.form14_guided_on ?? null,
        form14PostedOn: resignation.form14_posted_on ?? null,
        // 特定活動の人（随時報告書が要らない）は、1の4（本人が提出）だけを作る
        reportNeeded: resignation.report_needed !== false,
        residenceStatus: resignation.residence_status || w.residence_status || "",
      }}
      worker={{
        id: w.id,
        name: w.name,
        kana: w.kana,
        gender: w.gender,
        birth: w.birth,
        nationality: w.nationality,
        address: w.address,
        residenceCardNo: w.residence_card_no,
        field: w.field,
        // 特定技能総合保険に加入中（解約できる状態）なら、様式を作ったときに解約手続きのTODOも一緒に作る
        sswInsured: isSswCancelable(
          { ssw_insurance_no: w.ssw_insurance_no ?? "", ssw_insurance_expiry_date: w.ssw_insurance_expiry_date },
          todayStr(),
        ),
      }}
      canEdit={me.role !== "viewer"}
    />
  );
}
