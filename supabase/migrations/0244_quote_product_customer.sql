-- 見積書の商品項目を会社（所属機関）ごとに登録できるようにする。
-- 同じ項目名でも、会社によって金額を変えたいときは、会社を指定した商品項目を2つ3つと登録する。
--   customer_name … どの会社向けか（所属機関名・見積書の宛先の会社名。'' = すべての会社）。
--   会社を指定した商品項目は、その会社あての見積書でだけ選べ、印字される
-- 何度実行しても安全。

alter table quote_products add column if not exists customer_name text not null default '';

notify pgrst, 'reload schema';
