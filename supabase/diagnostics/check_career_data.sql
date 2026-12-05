-- 이력/경력 데이터가 "사라진 것처럼" 보일 때 원인을 구분하는 점검용 SQL (읽기 전용 SELECT + 복구 UPDATE 예시)
-- Supabase 대시보드 › SQL Editor 에서 한 블록씩 실행하세요. 비밀번호/서비스 키는 필요 없습니다(대시보드 로그인으로 실행).

-- 1) 테이블별 행 수: 삭제 표시된 행(deleted) 과 살아 있는 행(alive) 을 나눠서 본다.
select 'career_documents' as t, count(*) filter (where deleted_at is null) as alive, count(*) filter (where deleted_at is not null) as deleted from career_documents
union all select 'career_statements', count(*) filter (where deleted_at is null), count(*) filter (where deleted_at is not null) from career_statements
union all select 'career_statement_versions', count(*) filter (where deleted_at is null), count(*) filter (where deleted_at is not null) from career_statement_versions
union all select 'career_experiences', count(*) filter (where deleted_at is null), count(*) filter (where deleted_at is not null) from career_experiences;

-- 2) 양식 문서 전체 목록(삭제된 것 포함) — 제목/상태/삭제 시각/마지막 수정 시각
select id, title, status, template_name, deleted_at, updated_at, created_at
from career_documents order by coalesce(deleted_at, updated_at) desc;

-- 3) 복구: deleted_at 이 찍힌 문서를 되살린다(앱의 "🗑 삭제한 문서 복구" 버튼과 같은 동작).
--    ※ 삭제할 때 지워진 양식 원본·최종본 파일(attachments)은 되돌릴 수 없다. 본문 값(field_values/mapping)은 남아 있다.
-- update career_documents set deleted_at = null where id = '여기에-id';
-- 전부 되살리기(신중히): update career_documents set deleted_at = null where deleted_at is not null;

-- 4) 경력기술서 지원 건 / 버전 확인
select id, kind, company_name, position_title, deleted_at, latest_version_no, updated_at from career_statements order by updated_at desc;
select statement_id, version_no, left(body, 40) as body_head, deleted_at, created_at from career_statement_versions order by created_at desc limit 50;
