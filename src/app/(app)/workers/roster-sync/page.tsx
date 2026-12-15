import { redirect } from "next/navigation";
import { AppHeader } from "@/components/AppHeader";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/supabase/queries/profiles";
import type { RosterWorker } from "@/lib/roster-sync";
import { RosterSyncClient } from "./RosterSyncClient";

export const dynamic = "force-dynamic";

// 在籍名簿（エクセル）の「配属先」「居住について」を外国人詳細へ反映する画面
export default async function RosterSyncPage() {
  const me = await getMyProfile();
  if (!me) redirect("/login");
  if (me.role === "viewer") redirect("/workers");

  const supabase = await createClient();
  const select = (cols: string) => supabase.from("workers").select(cols).order("name");
  let res = await select("id, name, residence_card_no, assigned_office, residence_note, employee_code");
  // 社員コードの列（0240）が無いDBでも、配属先・居住の反映はできるようにする（画面で知らせる）
  const codeColumnMissing = Boolean(res.error);
  if (res.error) res = await select("id, name, residence_card_no, assigned_office, residence_note");
  const data = res.data as unknown as RosterWorker[] | null;

  return (
    <>
      <AppHeader title="在籍名簿から配属先・居住・社員コードを反映" backHref="/workers" />
      <RosterSyncClient workers={data ?? []} codeColumnMissing={codeColumnMissing} />
    </>
  );
}
