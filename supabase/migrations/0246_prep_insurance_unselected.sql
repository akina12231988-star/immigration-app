-- 申請準備の「いまの健康保険・年金（申請時点）」を、最初は未選択で始める（2026-12-13）。
--
-- これまでは has_kokuho / has_nenkin が「not null default false」だったので、
-- 新しい準備リストは最初から「会社の健康保険（社会保険）」「厚生年金」が選ばれていた。
-- null（未選択）を入れられるようにし、新しいリストは null で始める。
-- すでにあるリストの値（false / true）はそのまま（選んだものか最初の値かは見分けられないため）。
-- 何度実行しても安全
alter table application_prep_checklists alter column has_kokuho drop not null;
alter table application_prep_checklists alter column has_kokuho set default null;
alter table application_prep_checklists alter column has_nenkin drop not null;
alter table application_prep_checklists alter column has_nenkin set default null;
