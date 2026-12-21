-- 当社が支援していない特定技能２号の方（ご自分で行政書士に頼んだ方など）が、
-- 当社で支援している外国人を「指導を受ける対象者」（参考様式第１－３２号）にしているときの記録。
--
-- 所属機関から、その２号の方の氏名・生年月日・国籍を簡単に聞き取って入れる。
-- ここに入った対象者は、所属機関の「２号の指導体制」で「空き」から外れ、
-- 申請準備で指導対象者を選ぶときの候補からも外れる（様式の留意事項4）。
--
-- 冪等（何度実行してもエラーにならない）。
create table if not exists ssw2_external_instructors (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  name text not null default '',          -- ２号の方の氏名
  birth date,                             -- 生年月日
  nationality text not null default '',   -- 国籍
  target_worker_ids uuid[] not null default '{}', -- 指導対象者（当社で支援している外国人）
  note text not null default '',          -- いつ・誰から聞いたか
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists ssw2_external_instructors_org_idx
  on ssw2_external_instructors (organization_id);

alter table ssw2_external_instructors enable row level security;

drop policy if exists sel_ssw2_external_instructors on ssw2_external_instructors;
create policy sel_ssw2_external_instructors on ssw2_external_instructors for select
  using (my_role() is not null);
drop policy if exists ins_ssw2_external_instructors on ssw2_external_instructors;
create policy ins_ssw2_external_instructors on ssw2_external_instructors for insert
  with check (my_role() in ('admin', 'staff'));
drop policy if exists upd_ssw2_external_instructors on ssw2_external_instructors;
create policy upd_ssw2_external_instructors on ssw2_external_instructors for update
  using (my_role() in ('admin', 'staff')) with check (my_role() in ('admin', 'staff'));
drop policy if exists del_ssw2_external_instructors on ssw2_external_instructors;
create policy del_ssw2_external_instructors on ssw2_external_instructors for delete
  using (my_role() in ('admin', 'staff'));

drop trigger if exists ssw2_external_instructors_updated on ssw2_external_instructors;
create trigger ssw2_external_instructors_updated before update on ssw2_external_instructors
  for each row execute procedure moddatetime(updated_at);
