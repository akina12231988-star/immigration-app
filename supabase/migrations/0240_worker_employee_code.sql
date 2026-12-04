-- 所属機関がつけている社員コード（例: 國崎青果の在籍表の「社員ｺｰﾄﾞ」）。
-- 外国人詳細・個人票に出し、在籍名簿のエクセル（「社員コード」の列）からまとめて反映できる。
-- アプリの外国人ID（worker_code。例: V-1）とは別のもの。
alter table workers add column if not exists employee_code text not null default '';
