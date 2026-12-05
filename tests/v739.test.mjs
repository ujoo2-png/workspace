import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const dir = path.dirname(fileURLToPath(import.meta.url));
const read = (rel) => fs.readFileSync(path.join(dir, '..', rel), 'utf8');
globalThis.window = globalThis;
(0, eval)(read('js/utils/statementVersionLogic.js'));
const V = globalThis.StatementVersions;
const v = (no, extra = {}) => ({ id: 'v' + no, version_no: no, body: 'b' + no, created_at: `2026-12-0${no}T00:00:00Z`, ...extra });

test('firstLatest: 삭제된 버전은 제외하고 최초/최신 판단', () => {
  const r = V.firstLatest([v(1, { deleted_at: 'x' }), v(2), v(3), v(4, { deleted_at: 'x' })]);
  assert.equal(r.first.version_no, 2); assert.equal(r.latest.version_no, 3); assert.equal(r.count, 2);
  assert.deepEqual(V.firstLatest([]), { first: null, latest: null, count: 0 });
});
test('nextVersionNo: 삭제된 번호는 재사용하지 않음', () => {
  assert.equal(V.nextVersionNo([]), 1);
  assert.equal(V.nextVersionNo([v(1), v(2, { deleted_at: 'x' }), v(3, { deleted_at: 'x' })]), 4);
});
test('deadlineInfo: 단계와 라벨', () => {
  assert.equal(V.deadlineInfo('2026-12-05', '2026-12-05').level, 'today');
  assert.equal(V.deadlineInfo('2026-12-05', '2026-12-05').label, 'D-DAY');
  assert.equal(V.deadlineInfo('2026-12-07', '2026-12-05').level, 'urgent');
  assert.equal(V.deadlineInfo('2026-12-07', '2026-12-05').label, 'D-2');
  assert.equal(V.deadlineInfo('2026-12-10', '2026-12-05').level, 'soon');
  assert.equal(V.deadlineInfo('2026-12-30', '2026-12-05').level, 'ok');
  assert.equal(V.deadlineInfo('2026-12-01', '2026-12-05').level, 'overdue');
  assert.equal(V.deadlineInfo('2026-12-01', '2026-12-05').label, 'D+4');
  assert.equal(V.deadlineInfo('', '2026-12-05').level, 'none');
  assert.equal(V.deadlineInfo('2026-12-06', '2026-12-05', 'submitted').level, 'done');
});
test('summarize + sortRows: 마감 임박순, 마감 없는 건은 뒤', () => {
  const stmts = [
    { id: 'a', company_name: '나', deadline: '2026-12-20', created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-02T00:00:00Z', status: 'writing' },
    { id: 'b', company_name: '가', deadline: '2026-12-08', created_at: '2026-12-03T00:00:00Z', updated_at: '2026-12-04T00:00:00Z', status: 'writing' },
    { id: 'c', company_name: '다', deadline: '', created_at: '2026-12-02T00:00:00Z', updated_at: '2026-12-02T00:00:00Z', status: 'writing' },
  ];
  const vers = [{ ...v(1), statement_id: 'b' }, { ...v(2), statement_id: 'b' }];
  const rows = stmts.map((s) => V.summarize(s, vers, '2026-12-05'));
  assert.equal(rows.find((r) => r.id === 'b').latestNo, 2);
  assert.equal(rows.find((r) => r.id === 'b').firstNo, 1);
  assert.deepEqual(V.sortRows(rows, 'deadline', 'asc').map((r) => r.id), ['b', 'a', 'c']);
  assert.deepEqual(V.sortRows(rows, 'company', 'asc').map((r) => r.id), ['b', 'a', 'c']);
});
test('diffLines: 추가/삭제/동일', () => {
  const d = V.diffLines('a\nb\nc', 'a\nc\nd');
  assert.deepEqual(d.map((x) => x.t + ':' + x.text), ['same:a', 'del:b', 'same:c', 'add:d']);
});
test('baseIsStale: 경력 기록이 저장 이후 수정되면 true', () => {
  assert.equal(V.baseIsStale([{ updated_at: '2026-12-04T00:00:00Z' }], { created_at: '2026-12-03T00:00:00Z' }), true);
  assert.equal(V.baseIsStale([{ updated_at: '2026-12-01T00:00:00Z' }], { created_at: '2026-12-03T00:00:00Z' }), false);
  assert.equal(V.baseIsStale([{ updated_at: '2026-12-01T00:00:00Z' }], null), false);
});
test('buildAiPrompt: 거짓 경험 금지 규칙과 공고·본문 포함', () => {
  const p = V.buildAiPrompt({ company: 'A사', position: '개발', jdText: 'JD본문', statementText: '기술서본문', missing: [{ term: 'Python', kind: 'gap' }], evidence: [] });
  assert.match(p, /A사/); assert.match(p, /JD본문/); assert.match(p, /기술서본문/); assert.match(p, /Python/); assert.match(p, /만들|지어내|없는/);
});
test('docx XML: 특수문자 이스케이프, 줄바꿈 단락, 파일명', () => {
  const x = V.docxDocumentXml('제목 <A>', '첫줄 & 둘째\n\n- 항목');
  assert.match(x, /제목 &lt;A&gt;/); assert.match(x, /첫줄 &amp; 둘째/); assert.match(x, /<w:p[ >]/);
  assert.match(V.docxFileName('가나다㈜', '백엔드/개발', 3, '2026-12-05'), /\.docx$/);
  assert.doesNotMatch(V.docxFileName('가나다㈜', '백엔드/개발', 3, '2026-12-05'), /[\/\\]/);
});
test('buildDocx: JSZip 으로 유효한 docx(zip) 생성', async () => {
  const JSZip = (await import('jszip').catch(() => null))?.default;
  if (!JSZip) return; // 개발 환경에 jszip 이 없으면 e2e 에서 검증
  const blob = await V.buildDocx(JSZip, '제목', '본문\n둘째줄');
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  assert.ok(zip.file('word/document.xml')); assert.ok(zip.file('[Content_Types].xml'));
  assert.match(await zip.file('word/document.xml').async('string'), /둘째줄/);
});
test('formTemplate: summary.statement 소스가 작성본을 반환', () => {
  (0, eval)(read('js/utils/careerLogic.js')); (0, eval)(read('js/services/formTemplate.js'));
  const FT = globalThis.FormTemplate || globalThis.FT;
  const ds = FT.buildDataset({ career: {}, todayIso: '2026-12-05', statementText: '작성본 본문' });
  assert.equal(FT.resolveSource(ds, 'summary.statement'), '작성본 본문');
});
