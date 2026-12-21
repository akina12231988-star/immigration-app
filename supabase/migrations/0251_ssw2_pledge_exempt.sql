-- 特定技能２号を取ったときに、参考様式第１－３２号（指導を受ける対象者）がいらなかった人の印。
--
-- 印をつけた２号の人は、所属機関の「２号の指導体制」と在籍名簿のエクセルに
-- 「特定技能２号取得の際には必要なかったので、指導対象者は入りませんが更新の際には指導対象者がいります。」
-- の備考が出る。
--
-- 冪等（何度実行してもエラーにならない）。
alter table workers add column if not exists ssw2_pledge_exempt boolean not null default false;
comment on column workers.ssw2_pledge_exempt is '特定技能２号を取ったときに参考様式第1-32号がいらなかった';
