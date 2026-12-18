-- 本人が入管へ提出する届出（参考様式1の4・1の5）の進み具合。
--
-- どちらも届出者は外国人本人なので、弊社の作業は「本人に案内した」時点で完了とする。
-- 本人の代わりに弊社で投函したときは、投函日も残す（投函日が入っていても完了）。
--
-- 1) 退職の記録（resignations）: 参考様式1の4（契約機関に関する届出・契約の終了）
--    form14_guided_on … 本人に案内した日
--    form14_posted_on … 弊社で投函した日
-- 2) 契約機関に関する届出（参考様式1の5・新たな契約の締結）の記録（contract_org_notices）
--    申請詳細の「届出のExcelを作成」で作り、随時報告書の画面で進み具合を見る。
--    sign_requested_on … 本人に署名を頼んだ日（Excelを作った日）
--    guided_on         … 本人に案内した日（完了）
--    posted_on         … 弊社で投函した日（完了）
--
-- すべて冪等（何度実行してもエラーにならない）。

alter table resignations add column if not exists form14_guided_on date;
alter table resignations add column if not exists form14_posted_on date;
comment on column resignations.form14_guided_on is '参考様式1の4（本人が提出）を本人に案内した日';
comment on column resignations.form14_posted_on is '参考様式1の4（本人が提出）を弊社で投函した日';

create table if not exists contract_org_notices (
  id                uuid primary key default gen_random_uuid(),
  worker_id         uuid not null references workers (id) on delete cascade,
  application_id    uuid references immigration_applications (id) on delete set null,
  organization_id   uuid references organizations (id) on delete set null,
  org_name          text not null default '',   -- 新しい契約機関の名称（作ったときのスナップショット）
  concluded_on      date,                       -- 新たな契約を締結した年月日（雇用開始日）
  sign_requested_on date,                       -- 本人に署名を頼んだ日（Excelを作った日）
  guided_on         date,                       -- 本人に案内した日（完了）
  posted_on         date,                       -- 弊社で投函した日（完了）
  tracking_no       text not null default '',   -- 弊社で投函したときの追跡番号
  note              text not null default '',
  created_by        uuid references profiles (id) on delete set null default auth.uid(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- 1つの申請につき記録は1つ
create unique index if not exists uq_contract_org_notices_application
  on contract_org_notices (application_id) where application_id is not null;
create index if not exists idx_contract_org_notices_worker
  on contract_org_notices (worker_id, created_at desc);

comment on table public.contract_org_notices is
  '契約機関に関する届出（参考様式1の5・新たな契約の締結）の進み具合';

alter table contract_org_notices enable row level security;

-- 閲覧は全ロール、追加・更新は admin/staff、削除は admin のみ（resignations と同じ方針）
drop policy if exists sel_contract_org_notices on contract_org_notices;
create policy sel_contract_org_notices on contract_org_notices for select
  using (my_role() is not null);
drop policy if exists ins_contract_org_notices on contract_org_notices;
create policy ins_contract_org_notices on contract_org_notices for insert
  with check (my_role() in ('admin', 'staff'));
drop policy if exists upd_contract_org_notices on contract_org_notices;
create policy upd_contract_org_notices on contract_org_notices for update
  using (my_role() in ('admin', 'staff')) with check (my_role() in ('admin', 'staff'));
drop policy if exists del_contract_org_notices on contract_org_notices;
create policy del_contract_org_notices on contract_org_notices for delete
  using (my_role() = 'admin');

drop trigger if exists contract_org_notices_updated on contract_org_notices;
create trigger contract_org_notices_updated before update on contract_org_notices
  for each row execute procedure moddatetime(updated_at);
