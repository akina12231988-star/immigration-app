import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/supabase/queries/profiles";
import { prepDetailHref } from "@/lib/application-prep";
import { BackButton } from "@/components/BackButton";
import { SuisenDocsChecklist } from "./SuisenDocsChecklist";

export const dynamic = "force-dynamic";

// 推薦状の発行に必要な書類の一覧（書類ごとに添付したか・用意したかを確かめる）。
// 申請準備の詳細の「推薦状」の行の「必要な書類の一覧」から、表示しているTODO番号を付けて開く
export default async function SuisenDocsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ todo?: string }>;
}) {
  const me = await getMyProfile();
  if (!me) redirect("/login");
  const { id } = await params;
  const { todo } = await searchParams;
  const supabase = await createClient();
  const { data } = await supabase.from("workers").select("id, name, nationality, residence_status").eq("id", id).maybeSingle();
  if (!data) notFound();
  const worker = data as { id: string; name: string; nationality: string | null; residence_status: string | null };
  const backHref = todo ? `${prepDetailHref(id)}?todo=${encodeURIComponent(todo)}` : prepDetailHref(id);

  return (
    <>
      <div className="sticky top-0 z-20 flex items-center gap-3 border-b border-border bg-brand px-4 py-3 text-brand-foreground lg:px-8">
        <BackButton fallbackHref={backHref} />
        <h1 className="flex-1 text-lg font-bold">推薦状の発行に必要な書類（{worker.name}）</h1>
      </div>
      <div className="px-4 py-6 lg:px-8">
        <SuisenDocsChecklist
          workerId={id}
          nationality={worker.nationality ?? ""}
          residenceStatus={worker.residence_status ?? ""}
          canEdit={me.role !== "viewer"}
          backHref={backHref}
        />
      </div>
    </>
  );
}
