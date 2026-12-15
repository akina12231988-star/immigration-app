import { redirect } from "next/navigation";
import { AppHeader } from "@/components/AppHeader";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/supabase/queries/profiles";
import { listQuoteProducts, listQuotes } from "@/lib/supabase/queries/quotes";
import { listOrganizations } from "@/lib/supabase/queries/organizations";
import { dbErrorMessage } from "@/lib/errors";
import { defaultQuoteItems, productCandidatesFromQuotes, QUOTE_FIELD_MIGRATION } from "@/lib/quote";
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
  // 保存済みの見積書（と新しい見積書の既定の項目）の中で、まだ商品項目に登録していない項目
  const [quotes, organizations] = await Promise.all([
    listQuotes(supabase).catch(() => []),
    listOrganizations(supabase).catch(() => []),
  ]);
  // 会社の候補（登録済みの所属機関＋見積書の宛先の会社名）
  const customerNames = [...new Set([...organizations.map((o) => o.name), ...quotes.map((q) => q.addressee_name)].map((n) => n.trim()).filter(Boolean))];
  const candidates = loaded.error
    ? []
    : productCandidatesFromQuotes([...quotes, { items: defaultQuoteItems(), field: "" }], loaded.rows);
  return (
    <>
      <AppHeader title="見積書の商品項目" backHref="/quotes" />
      <QuoteProductsClient
        initial={loaded.rows}
        candidates={candidates}
        customerNames={customerNames}
        loadError={loaded.error}
        canEdit={me.role !== "viewer"}
      />
    </>
  );
}
