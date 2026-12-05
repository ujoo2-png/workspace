import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const dir = path.dirname(fileURLToPath(import.meta.url));
const read = (rel) => fs.readFileSync(path.join(dir, '..', rel), 'utf8');
globalThis.window = globalThis;
(0, eval)(read('js/utils/aiMatchLogic.js'));
(0, eval)(read('js/services/aiService.js'));
const M = globalThis.AiMatch; const S = globalThis.AiService;

test('redact: 이메일·전화·주민번호·계좌형 번호·URL·본인 이름/주소를 가린다', () => {
  const r = M.redact('홍길동 hong@a.com 010-1234-5678 900101-1234567 110-123-456789 https://x.kr/me 서울시 강남구 1', { names: ['홍길동'], addresses: ['서울시 강남구 1'] });
  assert.doesNotMatch(r.text, /홍길동|hong@|010-|900101|110-123|https:|강남구/);
  assert.match(r.text, /\[이름\]/); assert.match(r.text, /\[이메일\]/); assert.match(r.text, /\[전화\]/); assert.match(r.text, /\[주민번호\]/); assert.match(r.text, /\[URL\]/);
  assert.ok(r.total >= 6);
});
test('redact: 연도/단순 숫자는 그대로(2019.03, 3년, 20%)', () => {
  const r = M.redact('2019.03 ~ 2023.04 3년 20% 개선, 12건', {});
  assert.equal(r.text, '2019.03 ~ 2023.04 3년 20% 개선, 12건'); assert.equal(r.total, 0);
});
test('parseJson: 코드펜스·앞뒤 잡글 허용, 실패는 오류', () => {
  assert.deepEqual(M.parseJson('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(M.parseJson('결과: {"a":2} 끝'), { a: 2 });
  assert.throws(() => M.parseJson('없음'), /JSON/);
});
const STMT = '■ 대부도농장\n• PostgreSQL 스키마 설계 및 운영\n• JavaScript 대시보드 개발';
test('normalizeEval: 근거 문장이 기술서에 있어야 충족, 없으면 부분으로 강등', () => {
  const items = M.normalizeEval({ requirements: [
    { text: 'PostgreSQL 경험', tier: 'must', kind: 'skill', status: 'met', evidence: 'PostgreSQL 스키마 설계 및 운영' },
    { text: 'Kubernetes 운영', tier: 'must', kind: 'skill', status: 'met', evidence: 'Kubernetes 클러스터를 운영함' },
    { text: 'Python', tier: 'preferred', kind: 'skill', status: 'missing', evidence: '' },
    { text: '', tier: 'must' },
  ] }, STMT);
  assert.equal(items.length, 3);
  assert.equal(items[0].status, 'met'); assert.equal(items[0].verified, true);
  assert.equal(items[1].status, 'partial'); assert.equal(items[1].verified, false);
  assert.equal(items[2].status, 'missing');
});
test('scoreEval: 가중(3/2/1)·부분 0.5·필수 미충족 시 상한 79', () => {
  const mk = (tier, status) => ({ tier, status });
  let r = M.scoreEval([mk('must', 'met'), mk('duty', 'met'), mk('preferred', 'met')]);
  assert.equal(r.score, 100); assert.equal(r.capped, false);
  r = M.scoreEval([mk('must', 'met'), mk('must', 'missing'), ...Array(5).fill(mk('duty', 'met')), ...Array(3).fill(mk('preferred', 'met'))]);
  assert.equal(r.mustMissing, 1); assert.equal(r.score, 79); assert.equal(r.capped, true); // 원점수 16/19=84.2 → 필수 미충족 상한 79
});
test('scoreEval: 원점수가 상한 이하면 그대로', () => {
  const mk = (tier, status) => ({ tier, status });
  const r = M.scoreEval([mk('must', 'met'), mk('must', 'missing'), mk('duty', 'met'), mk('duty', 'met'), mk('preferred', 'met')]);
  assert.equal(r.score, 72.7); assert.equal(r.capped, false);
  const r2 = M.scoreEval([mk('must', 'partial'), mk('preferred', 'partial')]);
  assert.equal(r2.score, 50);
  assert.equal(M.scoreEval([]).score, null);
});
test('newFacts: 원문·근거에 없던 숫자와 영문 용어만 잡는다', () => {
  const f = M.newFacts('PostgreSQL 설계, 처리 시간 단축', 'PostgreSQL 설계로 처리 시간을 40% 단축, Kafka 도입', '');
  assert.ok(f.numbers.includes('40%')); assert.ok(f.terms.includes('kafka')); assert.ok(!f.terms.includes('postgresql'));
  const g = M.newFacts('PostgreSQL 20% 개선', 'PostgreSQL 20% 개선 경험', '');
  assert.deepEqual(g, { numbers: [], terms: [] });
});
test('splitPolish: "보완 필요:" 줄 분리', () => {
  const r = M.splitPolish('본문1\n본문2\n보완 필요: 수치 근거');
  assert.equal(r.body, '본문1\n본문2'); assert.match(r.note, /수치 근거/);
});
test('buildEvalPrompt: 근거 글자 그대로·지어내기 금지 규칙 포함', () => {
  const p = M.buildEvalPrompt({ company: 'A', position: 'B', jdText: 'JD', statementText: 'ST' });
  assert.match(p, /글자 그대로/); assert.match(p, /만들지 말고/); assert.match(p, /JD/); assert.match(p, /ST/);
});

test('AiService: 키 형식·모델 목록 필터·generate 응답 파싱·오류 문구', async () => {
  const store = {}; globalThis.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
  assert.equal(S.hasKey(), false);
  S.setKey('AIza' + 'a'.repeat(35)); assert.equal(S.hasKey(), true);
  S.setKey('AQ.' + 'Ab8R'.repeat(12)); assert.equal(S.hasKey(), true); // 새 키 형식
  assert.equal(S.isKeyShape('짧은키'), false); assert.equal(S.isKeyShape('AQ.abc def' + 'x'.repeat(20)), false);
  S.setKey('AIza' + 'a'.repeat(35));
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    if (/\/models\?/.test(url)) return { ok: true, status: 200, json: async () => ({ models: [
      { name: 'models/gemini-2.5-pro', supportedGenerationMethods: ['generateContent'] }, { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-2.5-flash-lite', supportedGenerationMethods: ['generateContent'] }, { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
      { name: 'models/gemini-2.5-flash-preview-tts', supportedGenerationMethods: ['generateContent'] }, { name: 'models/gemma-3', supportedGenerationMethods: ['generateContent'] } ] }) };
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: ' 안녕 ' }] }, finishReason: 'STOP' }] }) };
  };
  const ms = await S.listModels();
  assert.deepEqual(ms.map((m) => m.id), ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-pro']);
  assert.equal(calls[0].init.headers['x-goog-api-key'].startsWith('AIza'), true);
  assert.doesNotMatch(calls[0].url, /key=/); // 키는 URL 이 아니라 헤더로만
  const r = await S.generate('hi', { json: true });
  assert.equal(r.text, '안녕'); assert.equal(S.usage().n, 1);
  const body = JSON.parse(calls[1].init.body); assert.equal(body.generationConfig.responseMimeType, 'application/json');
  globalThis.fetch = async () => ({ ok: false, status: 429, json: async () => ({ error: { message: 'quota' } }) });
  await assert.rejects(() => S.generate('x'), /한도/);
  globalThis.fetch = async () => ({ ok: false, status: 400, json: async () => ({ error: { message: 'API key not valid' } }) });
  await assert.rejects(() => S.generate('x'), /키가 올바르지/);
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(() => S.generate('x'), /네트워크/);
});
