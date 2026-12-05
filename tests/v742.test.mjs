import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
require('../js/utils/aiMatchLogic.js'); require('../js/utils/aiModes.js');
const M = globalThis.AiModes; const A = globalThis.AiMatch;
const modes = () => M.resolveModes({});
const ids = (...n) => n.map((x) => `m${x}`);

test('기본 10개: 유형 유효·프롬프트 비어있지 않음·오타 교정', () => {
  const d = M.DEFAULT_MODES; assert.equal(d.length, 10);
  for (const m of d) { assert.ok(M.TAGS[m.tag], m.id); assert.ok(m.prompt.length > 40, m.id); assert.ok(m.name); }
  const all = d.map((m) => m.name + m.prompt).join('\n');
  for (const typo of ['전력가', '정기적 결과', '숨겨진 전체', '중단 한']) assert.ok(!all.includes(typo), typo);
  assert.ok(all.includes('전략가') && all.includes('장기적') && all.includes('전제') && all.includes('중단할'));
  assert.ok(!/\[현재 상황\]|\(배우고 싶은 기술\)|\(원하는 목표\)|선택지a/.test(all), '빈칸 자리표시자가 남아 있으면 안 됨');
});

test('resolveModes: 수정(override)·삭제(removed)·추가(custom) 반영, 잘못된 유형은 extract', () => {
  const r = M.resolveModes({ overrides: { m2: { name: '내 비평가', prompt: '약점 5가지를 써라 (수정본)', tag: 'critique', caution: '' } }, removed: ['m10'], custom: [{ id: 'c1', name: '면접 질문', tag: 'ask', prompt: '면접 질문 5개를 예상하라' }, { id: 'c2', name: '이상', tag: 'zzz', prompt: '아무거나 써라 열 글자 이상' }] });
  assert.equal(r.length, 11); assert.equal(r.find((m) => m.id === 'm2').name, '내 비평가'); assert.ok(r.find((m) => m.id === 'm2').edited);
  assert.ok(!r.find((m) => m.id === 'm10')); assert.equal(r.find((m) => m.id === 'c1').builtin, false); assert.equal(r.find((m) => m.id === 'c2').tag, 'extract');
  assert.deepEqual(M.parseStore('깨진 json'), {}); assert.deepEqual(M.parseStore(''), {});
});

test('check: 빈 선택·단독·어울리는 조합은 통과', () => {
  assert.equal(M.check(modes(), []).ok, false); assert.equal(M.check(modes(), []).empty, true);
  assert.equal(M.check(modes(), ids(7)).ok, true);
  assert.equal(M.check(modes(), ids(7, 2, 6)).ok, true); // 추출 + 비평 + 탐색
  assert.equal(M.check(modes(), ids(2, 3, 7, 6)).ok, true);
});

test('check: 중복(비평 2개 / 로드맵 2개 이상)은 막고 권장 조합 제안', () => {
  const c = M.check(modes(), ids(2, 4)); assert.equal(c.ok, false); assert.match(c.message, /중복/); assert.deepEqual(c.suggestion, ids(2));
  const p = M.check(modes(), ids(3, 8, 10, 7)); assert.equal(p.ok, false); assert.deepEqual(p.suggestion, ids(3, 7));
  assert.ok(p.issues.some((i) => i.kind === 'dup' && i.tag === 'plan'));
});

test('check: 질문 먼저 ↔ 결론(비교·로드맵)은 상충', () => {
  const c = M.check(modes(), ids(1, 5)); assert.equal(c.ok, false); assert.match(c.message, /상충/); assert.deepEqual(c.suggestion, ids(1));
  assert.equal(M.check(modes(), ids(1, 8)).ok, false);
  assert.equal(M.check(modes(), ids(1, 7, 2)).ok, true); // 질문 + 추출 + 비평은 가능
  // 선택 순서가 우선: 결론 모드를 먼저 골랐다면 그쪽을 남긴다
  assert.deepEqual(M.check(modes(), ids(5, 1)).suggestion, ids(5));
});

test('check: 사용자 추가 모드도 유형 규칙을 따른다 / 5개 이상은 막는다', () => {
  const r = M.resolveModes({ custom: [{ id: 'c1', name: '면접 질문', tag: 'ask', prompt: '면접에서 나올 질문을 예상하라(열 자 이상)' }] });
  assert.equal(M.check(r, ['c1', 'm3']).ok, false);
  const many = M.check(M.resolveModes({}), ids(7, 2, 6, 5, 1)); assert.equal(many.ok, false); assert.ok(many.issues.some((i) => i.kind === 'many'));
  assert.ok(many.suggestion.length <= M.MAX_MODES);
});

test('buildPrompt: 공통 규칙 + 모드별 지시 + 머리말 + 공고만(이력 없음)', () => {
  const chosen = modes().filter((m) => ['m2', 'm7'].includes(m.id));
  const p = M.buildPrompt({ company: '㈜한국환경', position: '데이터 분석', jdText: '학력: 대졸 이상', modes: chosen });
  assert.ok(p.includes('[공통 규칙]') && p.includes('지어내지 말고'));
  assert.ok(p.includes('1. "냉혹한 비평가"') && p.includes('2. "지식 추출기"'));
  assert.ok(p.includes('■ [냉혹한 비평가]') && p.includes('■ [지식 추출기]'));
  assert.ok(p.includes('[채용 공고]') && p.includes('학력: 대졸 이상'));
  assert.ok(!p.includes('[경력기술서]') && !p.includes('[내 경력'), '이력은 전송되지 않는다');
});

test('splitSections: 머리말로 나누고 마크다운 기호 제거, 머리말이 없으면 한 칸', () => {
  const ms = modes().filter((m) => ['m2', 'm7'].includes(m.id));
  const t = '■ [냉혹한 비평가]\n• **모호한 요구**\n## 약점\n\n■ [지식 추출기]\n• 핵심: 데이터 품질';
  const s = M.splitSections(t, ms); assert.equal(s.length, 2); assert.equal(s[0].id, 'm2'); assert.ok(!s[0].text.includes('**') && !s[0].text.includes('##')); assert.equal(s[1].id, 'm7'); assert.match(s[1].text, /데이터 품질/);
  const f = M.splitSections('그냥 줄글', ms); assert.equal(f.length, 1); assert.equal(f[0].fallback, true);
  const loose = M.splitSections('■ [지식 추출기 모드]\n내용', ms); assert.equal(loose[0].id, 'm7');
});

test('referenceBlock: 체크한 구역만, 길이 제한', () => {
  const sec = [{ id: 'm2', name: 'A', text: '가'.repeat(100) }, { id: 'm7', name: 'B', text: '나'.repeat(100) }];
  assert.equal(M.referenceBlock(sec, []), ''); assert.equal(M.referenceBlock(sec, undefined), '');
  const one = M.referenceBlock(sec, ['m7']); assert.ok(one.startsWith('■ B') && !one.includes('가'));
  assert.ok(M.referenceBlock(sec, ['m2', 'm7'], 150).length <= 160);
});

test('정밀 평가·다듬기 프롬프트: 참고 블록은 있을 때만, 판정 근거로 쓰지 말라는 문구 포함', () => {
  const ev = A.buildEvalPrompt({ company: 'c', position: 'p', jdText: 'JDTEXT', statementText: 'STTEXT', reference: '■ 지식 추출기\n참고내용' });
  assert.ok(ev.includes('참고용') && ev.includes('참고내용') && ev.includes('판정과 evidence 는 반드시 위 공고 원문'));
  assert.ok(ev.indexOf('JDTEXT') < ev.indexOf('참고내용') && ev.indexOf('참고내용') < ev.indexOf('STTEXT'));
  const none = A.buildEvalPrompt({ company: 'c', position: 'p', jdText: 'JD', statementText: 'ST' }); assert.ok(!none.includes('심층 분석'));
  const po = A.buildPolishPrompt({ company: 'c', position: 'p', jdText: 'JD', statementText: 'ST', reference: '■ X\ny' }); assert.ok(po.includes('■ X') && po.includes('없는 사실을 만드는 근거로 쓰지 마세요'));
  assert.ok(!A.buildPolishPrompt({ company: 'c', position: 'p', jdText: 'JD', statementText: 'ST' }).includes('심층 분석'));
});
