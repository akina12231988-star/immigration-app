-- 求職受付（求職管理簿の求職受付番号・受付年月日・有効期間）を、応募（求職）ごとに持てるようにする。
-- これまでは外国人ごとに1つ（workers.jobseeker_*）だったため、退職して次の転職先に応募すると
-- 前の求職と同じ受付として扱われ、受付年月日を直すと前の求職の分まで変わっていた。
-- 退職後の新しい求職は、新しい求職受付番号・受付年月日で求職管理簿に別に載せる。
-- workers.jobseeker_* は「いちばん新しい求職受付」として残す（求職票などで使う）。
-- 何度実行しても安全。
alter table job_applications
  add column if not exists jobseeker_no text not null default '',
  add column if not exists jobseeker_accepted_on date,
  add column if not exists jobseeker_valid_until date;

comment on column job_applications.jobseeker_no is '求職受付番号（この応募の求職受付。空なら外国人の求職受付を使う）';
comment on column job_applications.jobseeker_accepted_on is '求職受付年月日（この応募の求職受付）';
comment on column job_applications.jobseeker_valid_until is '求職の有効期間（この応募の求職受付）';

-- これまでの応募には、いまの外国人の求職受付を写しておく（前の求職の受付が後から変わらないように）
update job_applications a
   set jobseeker_no = w.jobseeker_no,
       jobseeker_accepted_on = w.jobseeker_accepted_on,
       jobseeker_valid_until = w.jobseeker_valid_until
  from workers w
 where w.id = a.worker_id
   and a.jobseeker_no = ''
   and a.jobseeker_accepted_on is null
   and (w.jobseeker_no <> '' or w.jobseeker_accepted_on is not null);
