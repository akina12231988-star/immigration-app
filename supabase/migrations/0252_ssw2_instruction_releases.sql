-- 退職したために、特定技能２号の指導のつながりから外した記録。
--
-- 退職の届出を保存して「退職」になったとき（退職日を過ぎて自動で「退職」になったときも）、
-- その人の指導のつながりを消す。消した内容をここに残し、
-- 所属機関の「２号の指導体制」で「○○さん（2026-12-10 退職）」のように、いつ退職して外れたかを出す。
--   reason = 'target'     … 指導を受けていた人が退職した
--   reason = 'instructor' … 指導していた２号の方が退職した
--
-- 冪等（何度実行してもエラーにならない）。
create table if not exists ssw2_instruction_releases (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references organizations(id) on delete set null, -- 退職した人の所属機関
  instructor_worker_id uuid references workers(id) on delete set null,  -- 指導していた２号の方（当社で支援）
  external_instructor_id uuid references ssw2_external_instructors(id) on delete set null, -- 支援対象外の２号の方
  instructor_name text not null default '',
  target_worker_id uuid references workers(id) on delete set null,      -- 指導を受けていた人
  target_name text not null default '',
  reason text not null default 'target',
  left_on date,                                                          -- 退職日
  released_at timestamptz not null default now()
);

create index if not exists ssw2_instruction_releases_org_idx
  on ssw2_instruction_releases (organization_id);

alter table ssw2_instruction_releases enable row level security;

drop policy if exists sel_ssw2_instruction_releases on ssw2_instruction_releases;
create policy sel_ssw2_instruction_releases on ssw2_instruction_releases for select
  using (my_role() is not null);
drop policy if exists ins_ssw2_instruction_releases on ssw2_instruction_releases;
create policy ins_ssw2_instruction_releases on ssw2_instruction_releases for insert
  with check (my_role() in ('admin', 'staff'));
drop policy if exists del_ssw2_instruction_releases on ssw2_instruction_releases;
create policy del_ssw2_instruction_releases on ssw2_instruction_releases for delete
  using (my_role() in ('admin', 'staff'));
