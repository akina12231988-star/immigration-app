-- 外国人ごとのメモ（外国人詳細 ＞ 「メモ」タブ）。
--
-- その人について気づいたこと・引き継ぎたいことを、日付・入力者の名前・内容で1件1行残す。
-- 入力者の名前は、書いたときの名前をそのまま残す（あとから名前の表示が変わっても当時の名前が分かる）。
-- 何度実行しても安全（if not exists）
create table if not exists worker_memos (
  id          uuid primary key default gen_random_uuid(),
  worker_id   uuid not null references workers (id) on delete cascade,
  memo_on     date not null default current_date,  -- メモを作成した日
  author_name text not null default '',            -- 入力者の名前
  content     text not null default '',            -- メモの内容
  created_by  uuid references profiles (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists idx_worker_memos_worker
  on worker_memos (worker_id, memo_on desc);

alter table worker_memos enable row level security;

-- 閲覧は全ロール、追加・更新・削除は admin/staff（所属機関との連絡の記録と同じ方針）
drop policy if exists sel_worker_memos on worker_memos;
create policy sel_worker_memos on worker_memos for select
  using (my_role() is not null);
drop policy if exists ins_worker_memos on worker_memos;
create policy ins_worker_memos on worker_memos for insert
  with check (my_role() in ('admin', 'staff'));
drop policy if exists upd_worker_memos on worker_memos;
create policy upd_worker_memos on worker_memos for update
  using (my_role() in ('admin', 'staff')) with check (my_role() in ('admin', 'staff'));
drop policy if exists del_worker_memos on worker_memos;
create policy del_worker_memos on worker_memos for delete
  using (my_role() in ('admin', 'staff'));

drop trigger if exists worker_memos_updated on worker_memos;
create trigger worker_memos_updated before update on worker_memos
  for each row execute procedure moddatetime(updated_at);
