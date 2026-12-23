-- 特定技能総合保険の解約を、所属機関ごとに1件ずつ記録する。
--
-- これまでは外国人1人につき保険の記録が1件だけ（workers の列）だったので、
-- 前の所属機関で入った保険の解約と、今の所属機関での加入を同時に進められなかった。
-- 転職した人の「前の所属機関で入った保険」をここに残し、解約手続きのTODO（todos）とひも付ける。
--
-- 何度実行しても安全（if not exists / drop policy if exists）。
create table if not exists ssw_insurance_org_cancels (
  id             uuid primary key default gen_random_uuid(),
  worker_id      uuid not null references workers(id) on delete cascade,
  org_name       text not null default '',  -- 保険に入ったときの所属機関（被保険者証の受入企業）
  cert_no        text not null default '',  -- 被保険者番号
  start_on       date,                      -- 保険始期
  expiry_on      date,                      -- 保険終期
  leaving_on     date,                      -- その所属機関の退職日（届出書の変更日）
  todo_id        uuid references todos(id) on delete set null, -- 解約手続きのTODO
  mailed_on      date,                      -- 解約書類の投函日
  tracking_no    text not null default '',  -- 追跡番号
  refund_amount  integer,                   -- 返戻金（円）
  refund_paid_on date,                      -- 返戻金の振込日
  refund_sales_no text not null default '', -- 解約売上No.（freee販売）
  note           text not null default '',  -- 備考（移す前の受付番号・振込日など）
  created_at     timestamptz not null default now()
);

create index if not exists idx_ssw_insurance_org_cancels_worker
  on ssw_insurance_org_cancels (worker_id);

alter table ssw_insurance_org_cancels enable row level security;

drop policy if exists sel_ssw_insurance_org_cancels on ssw_insurance_org_cancels;
create policy sel_ssw_insurance_org_cancels on ssw_insurance_org_cancels for select
  using (my_role() is not null);
drop policy if exists ins_ssw_insurance_org_cancels on ssw_insurance_org_cancels;
create policy ins_ssw_insurance_org_cancels on ssw_insurance_org_cancels for insert
  with check (my_role() in ('admin', 'staff'));
drop policy if exists upd_ssw_insurance_org_cancels on ssw_insurance_org_cancels;
create policy upd_ssw_insurance_org_cancels on ssw_insurance_org_cancels for update
  using (my_role() in ('admin', 'staff')) with check (my_role() in ('admin', 'staff'));
drop policy if exists del_ssw_insurance_org_cancels on ssw_insurance_org_cancels;
create policy del_ssw_insurance_org_cancels on ssw_insurance_org_cancels for delete
  using (my_role() in ('admin', 'staff'));

notify pgrst, 'reload schema';
