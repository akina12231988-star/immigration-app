import { redirect } from "next/navigation";
import { AppHeader } from "@/components/AppHeader";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/supabase/queries/profiles";
import { listApplications } from "@/lib/supabase/queries/applications";
import { stampPayersForApplications } from "@/lib/supabase/queries/stamp-payer";
import { buildStampFeeCollectionRows, type StampFeeCollectionRow } from "@/lib/stamp-fee-collection";
import { todayStr } from "@/lib/application-alerts";
import { errorMessage } from "@/lib/errors";
import { StampFeeCollectionClient } from "./StampFeeCollectionClient";

export const dynamic = "force-dynamic";

// 印紙代の受け取り待ち: 許可が下りた本人負担の申請のうち、まだ本人から収入印紙代を受け取っていないもの。
// 受け取りの記録は申請詳細 ＞ 許可情報の「本人から収入印紙代を受け取る」で付ける
export default async function StampFeeCollectionPage() {
  const me = await getMyProfile();
  if (!me) redirect("/login");

  const supabase = await createClient();
  const today = todayStr();
  let rows: StampFeeCollectionRow[] = [];
  let error: string | null = null;
  try {
    const apps = (await listApplications(supabase)).filter(
      (a) => a.status !== "取下げ" && (a.approved || a.status === "許可済" || a.status === "在留カード受領"),
    );
    const payers = await stampPayersForApplications(
      supabase,
      apps.map((a) => ({ id: a.id, workerId: a.workerId ?? null, organizationId: a.organizationId ?? null, organizationName: a.organizationName ?? null })),
    );
    rows = buildStampFeeCollectionRows(apps, payers, today);
  } catch (e) {
    error = errorMessage(e, "申請の取得に失敗しました");
  }

  return (
    <>
      <AppHeader title="印紙代の受け取り待ち" backHref="/" />
      <StampFeeCollectionClient rows={rows} error={error} />
    </>
  );
}
