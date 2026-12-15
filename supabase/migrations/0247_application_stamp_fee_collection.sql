-- 本人負担の収入印紙代を、許可のあとに本人から受け取った記録（2026-12-13）。
--
-- 申請詳細 ＞ 許可情報 ＞ 「本人から収入印紙代を受け取る」で使う。
-- 中身（jsonb）: { guided_on: 振込の案内を送った日, received_on: 受け取った日, amount: 受け取った金額（円）,
--                 method: 振込／現金／給与から差し引き, memo: メモ }
-- 何度実行しても安全（if not exists）
alter table immigration_applications add column if not exists stamp_fee_collection jsonb not null default '{}'::jsonb;
