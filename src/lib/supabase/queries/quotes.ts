import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeQuoteProduct, normalizeQuoteRow, type QuoteEvent, type QuoteItem, type QuoteProduct, type QuoteRow } from "@/lib/quote";

// 見積書（0235_quotes.sql）

export async function listQuotes(supabase: SupabaseClient, organizationId?: string): Promise<QuoteRow[]> {
  let q = supabase.from("quotes").select("*").order("updated_at", { ascending: false });
  if (organizationId) q = q.eq("organization_id", organizationId);
  const { data, error } = await q;
  if (error) throw error;
  return ((data as Record<string, unknown>[] | null) ?? []).map(normalizeQuoteRow);
}

export async function getQuote(supabase: SupabaseClient, id: string): Promise<QuoteRow | null> {
  const { data, error } = await supabase.from("quotes").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  return data ? normalizeQuoteRow(data as Record<string, unknown>) : null;
}

export interface QuoteInput {
  organization_id: string | null;
  addressee_name: string;
  addressee_person: string;
  addressee_address: string;
  issued_on: string | null;
  number: string;
  subject: string;
  items: QuoteItem[];
  notes: string;
  show_stamp_table: boolean;
  status: string;
  honorific: string;
  online_fee: number | null;
  attachment_ids: string[];
  // どんなお客様か（0241）。未適用のDBでも見積書を作れるよう、書いたときだけ送る
  customer_note?: string;
  // 分野（0243）。未適用のDBでも見積書を作れるよう、選んだときだけ送る
  field?: string;
}

// 見積書の別紙（0235 の quote_attachments）
export interface QuoteAttachment {
  id: string;
  name: string;
  storage_path: string;
  file_name: string;
  mime_type: string;
  created_at: string;
}

export async function listQuoteAttachments(supabase: SupabaseClient): Promise<QuoteAttachment[]> {
  const { data, error } = await supabase.from("quote_attachments").select("*").order("created_at", { ascending: true });
  if (error) throw error;
  return (data as QuoteAttachment[] | null) ?? [];
}

export async function insertQuote(supabase: SupabaseClient, input: QuoteInput): Promise<QuoteRow> {
  const { data, error } = await supabase.from("quotes").insert(input).select("*").single();
  if (error) throw error;
  return normalizeQuoteRow(data as Record<string, unknown>);
}

export async function updateQuote(
  supabase: SupabaseClient,
  id: string,
  patch: Partial<QuoteInput> & { events?: QuoteEvent[] },
): Promise<void> {
  const { error } = await supabase.from("quotes").update(patch).eq("id", id);
  if (error) throw error;
}

export async function deleteQuote(supabase: SupabaseClient, id: string): Promise<void> {
  const { error } = await supabase.from("quotes").delete().eq("id", id);
  if (error) throw error;
}

// ---- 商品項目（0243 の quote_products）----
export async function listQuoteProducts(supabase: SupabaseClient): Promise<QuoteProduct[]> {
  const { data, error } = await supabase
    .from("quote_products")
    .select("*")
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });
  if (error) throw error;
  return ((data as Record<string, unknown>[] | null) ?? []).map(normalizeQuoteProduct);
}

// 会社（customer_name。0244）は入っているときだけ送る（未適用のDBでも、すべての会社向けの商品項目は登録できるように）。
// 備考のパターン（note_options。0244）も同じ。書き換えのときは withCustomer で空にすることもできる
function productRow(p: Omit<QuoteProduct, "id">, withCustomer = false) {
  return {
    name: p.name,
    price: p.price,
    unit: p.unit,
    tax_free: p.taxFree,
    note: p.note,
    field: p.field,
    sort_order: p.sortOrder,
    ...(withCustomer || p.customer ? { customer_name: p.customer } : {}),
    ...(withCustomer || p.noteOptions.length > 0 ? { note_options: p.noteOptions } : {}),
  };
}

export async function insertQuoteProduct(supabase: SupabaseClient, p: Omit<QuoteProduct, "id">): Promise<QuoteProduct> {
  const { data, error } = await supabase.from("quote_products").insert(productRow(p)).select("*").single();
  if (error) throw error;
  return normalizeQuoteProduct(data as Record<string, unknown>);
}

export async function updateQuoteProduct(
  supabase: SupabaseClient,
  id: string,
  p: Omit<QuoteProduct, "id">,
  customerChanged = false,
): Promise<void> {
  const { error } = await supabase.from("quote_products").update(productRow(p, customerChanged)).eq("id", id);
  if (error) throw error;
}

export async function deleteQuoteProduct(supabase: SupabaseClient, id: string): Promise<void> {
  const { error } = await supabase.from("quote_products").delete().eq("id", id);
  if (error) throw error;
}
