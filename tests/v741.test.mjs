import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const dir = path.dirname(fileURLToPath(import.meta.url));
const read = (rel) => fs.readFileSync(path.join(dir, '..', rel), 'utf8');
globalThis.window = globalThis;
(0, eval)(read('js/utils/statementLogic.js'));
(0, eval)(read('js/utils/aiMatchLogic.js'));
(0, eval)(read('js/services/aiService.js'));
const SL = globalThis.StatementLogic; const M = globalThis.AiMatch; const S = globalThis.AiService;

test('학력: "대졸 이상" 공고에 박사 문구가 우대/회사소개에만 있으면 대졸(3)로 본다', () => {
  const jd = '회사 소개\n우리는 박사급 연구원이 다수 근무합니다\n이런 분들을 찾고 있어요\n- 학력: 대졸 이상\n우대사항\n- 석·박사 우대';
  const a = SL.analyzeJd(jd);
  assert.equal(a.eduLevel, 3); assert.equal(a.eduLabel, '대졸'); assert.match(a.eduLine, /대졸 이상/);
});
test('학력: 한 줄에 "학사 이상 (석·박사 우대)"면 우대 앞만 본다 / 학력 무관은 요구 없음', () => {
  assert.equal(SL.analyzeJd('자격요건\n- 학사 이상 (석·박사 우대)').eduLevel, 3);
  assert.equal(SL.analyzeJd('자격요건\n- 학력 무관').eduLevel, null);
  assert.equal(SL.analyzeJd('자격요건\n- 학사 또는 석사').eduLevel, 3);
});
test('노이즈: 근무지·복지·급여·전형 줄은 키워드가 되지 않는다', () => {
  const jd = '이런 분들을 찾고 있어요\n- 환경 데이터 분석 경험\n이런 곳이에요\n- 근무지: 서울 금천구 가산디지털단지\n- 상여금, 주거비 지원\n- 좋아요 복지 많음';
  const t = SL.analyzeJd(jd).terms.map((x) => x.term);
  assert.ok(t.includes('환경') && t.includes('데이터') && t.includes('분석'));
  for (const bad of ['금천구', '상여금', '주거비', '서울', '좋아요', '가산디지털단지', '근무지']) assert.ok(!t.includes(bad), bad);
});
test('이런 분들을 찾고 있어요 / 이런 일을 해요 머리말을 인식', () => {
  const { sections, sawHeading } = SL.splitJd('이런 일을 해요\n- 대시보드 개발\n이런 분들을 찾고 있어요\n- PostgreSQL');
  assert.equal(sawHeading, true); assert.deepEqual(sections.duties, ['대시보드 개발']); assert.deepEqual(sections.required, ['PostgreSQL']);
});

test('normalizePosting: 인용문이 공고에 없으면 verified=false, 연수 범위 검증', () => {
  const jd = '이런 분들을 찾고 있어요\n- 학력: 대졸 이상\n- 경력 3년 이상';
  const p = M.normalizePosting({ posting: { education: { required: '대졸 이상', level: 'bachelor', quote: '학력: 대졸 이상' }, experience: { minYears: 3, quote: '경력 3년 이상' }, keywords: ['환경', '환경', '데이터'], ignored: ['근무지'] } }, jd);
  assert.equal(p.education.level, 'bachelor'); assert.equal(p.education.verified, true); assert.equal(p.experience.verified, true);
  assert.deepEqual(p.keywords, ['환경', '데이터']);
  const q = M.normalizePosting({ posting: { education: { level: 'phd', quote: '박사 이상' }, experience: { minYears: 99, quote: '' } } }, jd);
  assert.equal(q.education.verified, false); assert.equal(q.experience.minYears, null);
});
test('hardConditions: 학력·경력 연수는 내 기록으로 앱이 판정, 인용 미검증이면 판정 안 함, 사용자 수정이 우선', () => {
  const posting = M.normalizePosting({ posting: { education: { level: 'bachelor', quote: '학력: 대졸 이상' }, experience: { minYears: 5, quote: '경력 5년 이상' } } }, '학력: 대졸 이상\n경력 5년 이상');
  let h = M.hardConditions(posting, { eduMax: 3, eduText: '한국대 학사', months: 48 });
  assert.equal(h.find((x) => x.id === 'hard-edu').status, 'met');
  assert.equal(h.find((x) => x.id === 'hard-exp').status, 'partial'); // 4년/5년 = 80%
  h = M.hardConditions(posting, { eduMax: 0, months: 12 }); assert.equal(h.find((x) => x.id === 'hard-edu').status, 'missing'); assert.equal(h.find((x) => x.id === 'hard-exp').status, 'missing');
  h = M.hardConditions(posting, { eduMax: 3, months: 60, override: { eduLevel: 'phd', minYears: null } });
  assert.equal(h.find((x) => x.id === 'hard-edu').status, 'missing'); assert.equal(h.find((x) => x.id === 'hard-exp'), undefined);
  const unver = M.normalizePosting({ posting: { education: { level: 'phd', quote: '없는 문장' } } }, '학력: 대졸 이상');
  assert.equal(M.hardConditions(unver, { eduMax: 3 }).length, 0);
});
test('buildPolishPrompt: 키워드·추가 지시·지어내기 금지·근무지 제외 포함', () => {
  const p = M.buildPolishPrompt({ company: 'A', position: 'B', jdText: 'JD', statementText: 'ST', keywords: ['환경', '데이터'], instruction: '분량 줄이기', gaps: [{ text: 'K8s', status: 'missing' }] });
  assert.match(p, /환경, 데이터/); assert.match(p, /분량 줄이기/); assert.match(p, /절대 만들지/); assert.match(p, /근무지/); assert.match(p, /K8s/);
});
test('snapshot/trend: 버전별 정밀 점수 추이', () => {
  const ai = { score: 77.8, byTier: { must: { met: 1, total: 2 } }, model: 'm', at: 'x', items: [{ text: 't', tier: 'must', kind: 'skill', status: 'met', evidence: 'e', reason: '', hard: false, verified: true }], posting: { keywords: [] } };
  const sn = M.snapshot(ai, { hash: 'h' }); assert.equal(sn.mode, 'ai'); assert.equal(sn.must, '1/2'); assert.equal(sn.hash, 'h'); assert.equal(sn.items[0].verified, true);
  const t = M.trend([{ version_no: 2, match_score: { mode: 'ai', score: 70 } }, { version_no: 1, match_score: { mode: 'ai', score: 60 } }, { version_no: 3, match_score: { mode: 'keyword', score: 1 } }, { version_no: 4, deleted_at: 'x', match_score: { mode: 'ai', score: 99 } }]);
  assert.deepEqual(t, [{ no: 1, score: 60 }, { no: 2, score: 70 }]);
});

test('AiService.modelRank: -latest 별칭이 먼저, preview/omni 는 뒤', () => {
  const ids = ['gemini-omni-1.2-flash', 'gemini-2.5-pro', 'gemini-flash-lite-latest', 'gemini-flash-latest', 'gemini-2.5-flash-preview-05'];
  assert.deepEqual(ids.slice().sort((a, b) => S.modelRank(a) - S.modelRank(b)), ['gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-2.5-pro', 'gemini-2.5-flash-preview-05', 'gemini-omni-1.2-flash']);
});
test('generateRobust: 404→429→503(재시도)→성공 순으로 자동 대체, 성공 모델을 기억', async () => {
  const store = {}; globalThis.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
  S.setKey('AQ.' + 'x'.repeat(40)); S.setModel('gemini-2.5-flash');
  const seq = [];
  const plan = { 'gemini-2.5-flash': [404], 'gemini-flash-latest': [429], 'gemini-flash-lite-latest': [503, 200] };
  globalThis.fetch = async (url) => {
    if (/\/models\?/.test(url)) return { ok: true, status: 200, json: async () => ({ models: [{ name: 'models/gemini-omni-1.2-flash', supportedGenerationMethods: ['generateContent'] }, { name: 'models/gemini-flash-latest', supportedGenerationMethods: ['generateContent'] }] }) };
    const m = /models\/([^:]+):generateContent/.exec(url)[1]; seq.push(m);
    const st = (plan[m] || [500]).shift();
    return st === 200 ? { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: 'OK' }] } }] }) } : { ok: false, status: st, json: async () => ({ error: { message: 'x' } }) };
  };
  const seen = [];
  const r = await S.generateRobust('hi', { sleepMs: 1, onAttempt: (a) => seen.push(`${a.model}:${a.status}`) });
  assert.equal(r.text, 'OK'); assert.equal(r.model, 'gemini-flash-lite-latest'); assert.equal(S.getModel(), 'gemini-flash-lite-latest');
  assert.deepEqual(seen, ['gemini-2.5-flash:404', 'gemini-flash-latest:429', 'gemini-flash-lite-latest:503', 'gemini-flash-lite-latest:200']);
  assert.ok(r.attempts.length === 4);
});
test('generateRobust: 키 오류(400/403)는 모델을 바꿔도 소용없으니 즉시 중단, attempts 포함', async () => {
  globalThis.fetch = async () => ({ ok: false, status: 403, json: async () => ({ error: { message: 'denied' } }) });
  await assert.rejects(() => S.generateRobust('x', { sleepMs: 1 }), (e) => /권한/.test(e.message) && Array.isArray(e.attempts) && e.attempts.length === 1);
});
test('generateRobust: 전부 막히면 시도 내역이 담긴 오류', async () => {
  globalThis.fetch = async (url) => (/\/models\?/.test(url) ? { ok: true, status: 200, json: async () => ({ models: [] }) } : { ok: false, status: 429, json: async () => ({ error: { message: 'q' } }) });
  await assert.rejects(() => S.generateRobust('x', { sleepMs: 1 }), (e) => /사용 가능한 모델을 찾지 못했습니다/.test(e.message) && e.attempts.length >= 2);
});
