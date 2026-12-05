-- v7.38.0 경력기술서 + 지원 공고 매칭: 사용자가 작성한 경력기술서(지원 회사별)와 붙여넣은 채용 공고 원문을 저장한다.
--  · 본인 행만 읽고 쓴다(RLS user_id = auth.uid()). 외부 서비스로 전송하지 않는다 — 매칭 분석은 모두 브라우저 안에서 계산한다.
--  · original_text = "수정 전" 기준본, statement_text = 현재 수정본, baseline_score = 수정 전 매칭도(분석 결과 요약 jsonb)
-- 재실행해도 안전(if not exists / drop policy if exists).
create table if not exists career_statements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null,
  company_name text,
  position_title text,
  jd_text text not null default '',
  original_text text not null default '',
  statement_text text not null default '',
  baseline_score jsonb not null default '{}'::jsonb,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists idx_career_statements_user on career_statements (user_id, updated_at desc) where deleted_at is null;

alter table career_statements enable row level security;
drop policy if exists career_statements_own_rows on career_statements;
create policy career_statements_own_rows on career_statements for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop trigger if exists trg_career_statements_updated_at on career_statements;
create trigger trg_career_statements_updated_at before update on career_statements
  for each row execute function set_updated_at();

notify pgrst, 'reload schema';
