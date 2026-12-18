import { redirect } from "next/navigation";
import { AppHeader } from "@/components/AppHeader";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/supabase/queries/profiles";
import { listContractOrgNotices } from "@/lib/supabase/queries/contract-org-notices";
import { AdhocReportTabs } from "../AdhocReportTabs";
import { ContractOrgNoticesClient } from "./ContractOrgNoticesClient";

export const dynamic = "force-dynamic";

// 契約機関に関する届出（参考様式1の5・新たな契約の締結）の記録。
// 申請詳細で「届出のExcelを作成」を押すと記録ができ（署名依頼中）、このページに移る
export default async function ContractOrgNoticesPage({
  searchParams,
}: {
  searchParams: Promise<{ focus?: string }>;
}) {
  const sp = await searchParams;
  const me = await getMyProfile();
  if (!me) redirect("/login");

  const supabase = await createClient();
  // 0248 が未適用でもページは開けるようにする（一覧は0件＋案内）
  const result = await listContractOrgNotices(supabase)
    .then((records) => ({ records, migrationMissing: false }))
    .catch(() => ({ records: [], migrationMissing: true }));
  const { records, migrationMissing } = result;

  return (
    <>
      <AppHeader title="随時報告書" backHref="/" />
      <div className="mb-4">
        <AdhocReportTabs />
      </div>
      <ContractOrgNoticesClient
        records={records}
        canEdit={me.role !== "viewer"}
        canDelete={me.role === "admin"}
        focusId={sp.focus ?? null}
        migrationMissing={migrationMissing}
      />
    </>
  );
}
