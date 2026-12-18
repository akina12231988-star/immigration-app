-- 特定技能総合保険の保険期間（何ヶ月）を手で直せるようにする。
--
-- ふだんは保険始期希望日から在留期限までの月数を自動で計算する。
-- 計算と違う月数で申し込むときは、特定技能総合保険の画面の①の表で月数を直す。
--   ssw_insurance_months       … 手で入れた保険期間（月数）
--   ssw_insurance_months_start … その月数を入れたときの保険始期。保険始期が変わったら（次の加入など）
--                                 手で入れた月数は使わず、また自動の計算に戻る
--
-- 冪等（何度実行してもエラーにならない）。

alter table workers add column if not exists ssw_insurance_months integer;
alter table workers add column if not exists ssw_insurance_months_start date;
comment on column workers.ssw_insurance_months is '特定技能総合保険の保険期間（月数）を手で直した値';
comment on column workers.ssw_insurance_months_start is '保険期間を手で直したときの保険始期（始期が変わったら手入力は使わない）';
