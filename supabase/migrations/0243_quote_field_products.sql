-- 見積書に「分野」（特定技能の特定産業分野。農業・建設など）を足し、
-- 見積書の項目を「商品項目」として登録しておけるようにする。
--
-- quotes.field … その見積書の分野（農業・建設・外食業 など。'' = 未設定）。
--   どの分野のお客様にどんな見積もりを出したかを、一覧で分野ごとに見返せるようにする
--
-- quote_products … 見積書の項目の登録（商品項目）。一度登録すれば、どの見積書にも同じ内容で入れられる。
--   同じ項目名でも、備考（いつかかるか など）が違うものは別の行として登録する（備考のパターン）
--   name … 項目名 / price … 金額（税抜・円。null = 空欄。実費など） / unit … 単位（1人あたり・毎月など）
--   tax_free … 非課税 / note … 備考 / field … どの分野向けか（'' = すべての分野） / sort_order … 並び順
-- 何度実行しても安全。

alter table quotes add column if not exists field text not null default '';

create table if not exists quote_products (
  id          uuid primary key default gen_random_uuid(),
  name        text not null default '',
  price       integer,
  unit        text not null default '',
  tax_free    boolean not null default false,
  note        text not null default '',
  field       text not null default '',
  sort_order  integer not null default 0,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists quote_products_sort on quote_products (sort_order, name);

alter table quote_products enable row level security;

-- 閲覧: ログイン者全員 / 追加・更新・削除: admin・staff
drop policy if exists sel_quote_products on quote_products;
drop policy if exists ins_quote_products on quote_products;
drop policy if exists upd_quote_products on quote_products;
drop policy if exists del_quote_products on quote_products;
create policy sel_quote_products on quote_products for select using (my_role() is not null);
create policy ins_quote_products on quote_products for insert with check (my_role() in ('admin', 'staff'));
create policy upd_quote_products on quote_products for update
  using (my_role() in ('admin', 'staff')) with check (my_role() in ('admin', 'staff'));
create policy del_quote_products on quote_products for delete using (my_role() in ('admin', 'staff'));

drop trigger if exists quote_products_updated on quote_products;
create trigger quote_products_updated before update on quote_products
  for each row execute procedure moddatetime(updated_at);

notify pgrst, 'reload schema';
