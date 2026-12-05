-- v7.39.0 경력기술서 버전 관리 + 지원 현황:
--  · career_statements 를 "문서(기준본 1개 + 지원 건 여러 개)"로 확장: kind / deadline / status / draft_text / latest_version_no ...
--  · career_statement_versions: 저장할 때마다 쌓이는 "불변 스냅샷". 수정 = 새 버전 저장, 삭제 = deleted_at 표시(복원 가능).
--  · 임시저장은 career_statements.draft_text 한 칸을 덮어쓴다(버전이 아니다).
-- 재실행해도 안전(if not exists / drop policy if exists / 백필은 버전이 없는 행만).
alter table career_statements add column if not exists kind text not null default 'application';
alter table career_statements add column if not exists deadline date;
alter table career_statements add column if not exists status text not null default 'writing';
alter table career_statements add column if not exists draft_text text;
alter table career_statements add column if not exists draft_at timestamptz;
alter table career_statements add column if not exists latest_version_no int not null default 0;
alter table career_statements add column if not exists job_url text;
alter table career_statements add column if not exists source_note text;
alter table career_statements drop constraint if exists career_statements_kind_chk;
alter table career_statements add constraint career_statements_kind_chk check (kind in ('base', 'application'));
create index if not exists idx_career_statements_deadline on career_statements (user_id, deadline) where deleted_at is null;

create table if not exists career_statement_versions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  statement_id uuid not null references career_statements(id) on delete cascade,
  version_no int not null,
  body text not null default '',
  note text,
  match_score jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (statement_id, version_no)
);
create index if not exists idx_career_statement_versions_stmt on career_statement_versions (statement_id, version_no desc);

alter table career_statement_versions enable row level security;
drop policy if exists career_statement_versions_own_rows on career_statement_versions;
create policy career_statement_versions_own_rows on career_statement_versions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- 0034(v7.38.0)에서 저장한 기술서는 V1 로 옮긴다(이미 버전이 있으면 건드리지 않음).
insert into career_statement_versions (user_id, statement_id, version_no, body, note, match_score, created_at)
select s.user_id, s.id, 1, s.statement_text, '이전 버전(v7.38.0)에서 가져옴', coalesce(s.baseline_score, '{}'::jsonb), s.created_at
from career_statements s
where s.deleted_at is null and coalesce(s.statement_text, '') <> ''
  and not exists (select 1 from career_statement_versions v where v.statement_id = s.id);
update career_statements s set latest_version_no = 1
where s.latest_version_no = 0 and exists (select 1 from career_statement_versions v where v.statement_id = s.id);

notify pgrst, 'reload schema';
