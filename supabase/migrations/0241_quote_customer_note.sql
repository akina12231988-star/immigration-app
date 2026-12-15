-- 見積書に「どんなお客様か」のメモを足す（見積書には印字しない。社内の記録用）。
-- 会社名がまだ分からないお客様にも見積書を出すので、業種・人数・紹介元・問い合わせのきっかけなどを残す。
-- 何度実行しても安全。

alter table quotes add column if not exists customer_note text not null default '';

notify pgrst, 'reload schema';
