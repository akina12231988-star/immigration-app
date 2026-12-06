-- 請求書作成の「許可売上No.」「保険No.」の下の「freee売上登録」ボタンで、
-- freee販売に売上を登録した日を記録する（登録漏れ・二重登録の防止。定期売上No.の下のボタンと同じ考え方）。
-- 伝票番号があっても、売上として登録したかどうかは別に記録する。
-- 何度実行しても安全。

alter table sales_entries add column if not exists freee_sales_registered_on date;

notify pgrst, 'reload schema';
