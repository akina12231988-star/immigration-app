import { SUISEN_ATTACH_LABEL, SUISEN_ATTACH_ROW, suisenDocKey, suisenDocsHref } from "@/lib/suisen-docs";
import { notFound, redirect } from "next/navigation";
import { AppHeader } from "@/components/AppHeader";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/supabase/queries/profiles";
import { canUseUnifiedPrep } from "@/lib/unified-prep";
import { isChangeAppFormKey, isRefFormKey, refFormName, SUISEN_REF_FORM_KEY } from "@/lib/ref-form";
import { SUBMISSION_ITEMS, canAttachToSubmissionRow, canonicalSubmissionKey, isChangeAppSubmissionRow } from "@/lib/submission-list";
import { RefFormCreator } from "@/components/ref-forms/RefFormCreator";

export const dynamic = "force-dynamic";

// 参考様式の作成画面（申請書類作成をアプリ一本化計画・試験中。管理者・職員）。
// 記入位置を元に、この人の分を見ながら自由な文字を入れ、○を動かし、印刷・PDFで保存・一時保存する
export default async function RefFormCreatePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; key: string }>;
  searchParams: Promise<{ todo?: string; fee?: string; row?: string }>;
}) {
  const { id, key } = await params;
  const { todo, fee, row } = await searchParams;
  // 作ったPDFを添付する提出書類一覧表の行（この様式の行で、行に直接添付できるものだけ）
  const attachRowKey =
    row &&
    (canonicalSubmissionKey(row) === canonicalSubmissionKey(key) ||
      // 分野別の在留資格変更許可申請書（1号は t1-3、2号は s2-3 の行）
      (isChangeAppFormKey(key) && isChangeAppSubmissionRow(row) && key.startsWith(row.startsWith("s2") ? "chg2-" : "chg1-"))) &&
    canAttachToSubmissionRow(row)
      ? row
      : null;
  const attachItem = attachRowKey ? SUBMISSION_ITEMS.find((i) => i.key === attachRowKey) : null;
  // 推薦状の発行に出す書類は、推薦状の書類の一覧の（1）交付申請書に添付し、戻る先もその一覧にする
  const suisenAttach = key === SUISEN_REF_FORM_KEY && row === SUISEN_ATTACH_ROW;
  const me = await getMyProfile();
  if (!me) redirect("/login");
  if (!canUseUnifiedPrep(me.role)) notFound();
  if (!isRefFormKey(key)) notFound();

  const supabase = await createClient();
  const { data } = await supabase
    .from("workers")
    .select("id, name, nationality, gender, has_spouse, application_prep_organization_id, current_organization_id")
    .eq("id", id)
    .maybeSingle();
  if (!data) notFound();
  const w = data as {
    id: string;
    name: string;
    nationality: string | null;
    gender: string | null;
    has_spouse: string | null;
    application_prep_organization_id: string | null;
    current_organization_id: string | null;
  };
  const orgId = w.application_prep_organization_id || w.current_organization_id || null;
  let orgName = "";
  if (orgId) {
    const { data: o } = await supabase.from("organizations").select("name").eq("id", orgId).maybeSingle();
    orgName = (o as { name: string } | null)?.name ?? "";
  }

  return (
    <>
      <AppHeader
        title={`${w.name}｜${refFormName(key)}を作成（試験中）`}
        backHref={suisenAttach ? suisenDocsHref(w.id, todo ?? "") : `/workers/${w.id}/application-prep/unified`}
      />
      <div className="px-4 pb-10 pt-4 md:px-8">
        <RefFormCreator
          workerId={w.id}
          formKey={key}
          todoNo={todo ?? ""}
          fee={(fee ?? "").replace(/[^0-9]/g, "")}
          attachRowKey={attachRowKey}
          attachLabel={suisenAttach ? SUISEN_ATTACH_LABEL : attachItem ? `${attachItem.no}${attachItem.sub ?? ""} ${attachItem.label}` : ""}
          attachDocKey={suisenAttach ? suisenDocKey("app") : null}
          backHref={suisenAttach ? suisenDocsHref(id, todo ?? "") : null}
          nationality={w.nationality ?? ""}
          gender={w.gender ?? ""}
          hasSpouse={w.has_spouse ?? ""}
          orgId={orgId}
          orgName={orgName}
        />
      </div>
    </>
  );
}
