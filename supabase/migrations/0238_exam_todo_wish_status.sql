-- 試験の申込のTODOの経過に「本人からの試験受験希望あり」を追加（未着手の扱い）。
-- 本人から「試験を受けたい」と連絡があったが、まだ何も手を付けていないときに選ぶ。
-- 何度実行しても安全（on conflict do nothing）。
insert into todo_status_options (kind, stage, name, sort_no) values
  ('試験の申込', '未着手', '本人からの試験受験希望あり', 3)
on conflict (kind, name) do nothing;
