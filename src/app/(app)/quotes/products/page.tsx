import { redirect } from "next/navigation";
import { AppHeader } from "@/components/AppHeader";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/supabase/queries/profiles";
import { listQuoteProducts } from "@/lib/supabase/queries/quotes";
import { dbErrorMessage } from "@/lib/errors";
import { QUOTE_FIELD_MIGRATION } from "@/lib/quote";
import { QuoteProductsClient } from "./QuoteProductsClient";

export const dynamic = "force-dynamic";

// 見積書の商品項目（項目名・金額・単位・非課税・備考を登録しておき、どの見積書にも同じ内容で入れる）
export default async function QuoteProductsPage() {
  const me = await getMyProfile();
  if (!me) redirect("/login");
  const supabase = await createClient();
  const loaded = await listQuoteProducts(supabase).then(
    (rows) => ({ rows, error: null as string | null }),
    (err: unknown) => ({ rows: [], error: dbErrorMessage(err, QUOTE_FIELD_MIGRATION, "商品項目の読み込みに失敗しました") }),
  );
  return (
    <>
      <AppHeader title="見積書の商品項目" backHref="/quotes" />
      <QuoteProductsClient initial={loaded.rows} loadError={loaded.error} canEdit={me.role !== "viewer"} />
    </>
  );
}
