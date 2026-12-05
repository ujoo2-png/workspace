import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const read = (rel) => fs.readFileSync(path.join(dir, '..', rel), 'utf8');
globalThis.window = globalThis;
(0, eval)(read('js/utils/careerLogic.js'));
(0, eval)(read('js/utils/fxLogic.js'));
(0, eval)(read('js/utils/statementLogic.js'));
const F = globalThis.FxLogic; const S = globalThis.StatementLogic;

test('kstCompact: 한국시간 기준 날짜(UTC 자정 직전에도 KST 다음 날)', () => {
  assert.equal(F.kstCompact(0, new Date('2026-12-05T20:30:00Z')), '20261206');
  assert.equal(F.kstCompact(1, new Date('2026-12-05T20:30:00Z')), '20261205');
  assert.equal(F.kstCompact(7, new Date('2026-12-05T00:10:00Z')), '20261128');
});

test('withEximParams: searchdate 갱신 + 수출입은행 직접 API 에는 data=AP01 보충', () => {
  const u = F.withEximParams('https://oapi.koreaexim.go.kr/site/program/financial/exchangeJSON?authkey=K&searchdate=20240101', '20261204');
  assert.match(u, /searchdate=20261204/); assert.match(u, /data=AP01/); assert.doesNotMatch(u, /20240101/);
  const u2 = F.withEximParams('https://apis.data.go.kr/B552180/exchRate/exchange?serviceKey=K&searchdate=20240101', '20261204');
  assert.doesNotMatch(u2, /data=AP01/); assert.match(u2, /searchdate=20261204/);
  assert.ok(F.isEximUrl(u) && F.isEximUrl(u2) && !F.isEximUrl('https://example.com/rss'));
});

test('parseEximResponse: result 2 / 빈 배열은 pending, 정상값만 rows, 키 오류는 error', () => {
  const bad = F.parseEximResponse([{ result: 2, cur_unit: null, ttb: null, tts: null }]);
  assert.equal(bad.status, 'pending'); assert.equal(bad.rows.length, 0); assert.equal(bad.code, 2);
  assert.equal(F.parseEximResponse([]).status, 'pending');
  assert.equal(F.parseEximResponse([{ result: 3 }]).status, 'error');
  assert.equal(F.parseEximResponse([{ result: 4 }]).status, 'error');
  const ok = F.parseEximResponse([{ result: 1, cur_unit: 'USD', cur_nm: '미국 달러', deal_bas_r: '1,350.5', ttb: '1,324', tts: '1,376' }, { result: 1, cur_unit: null }]);
  assert.equal(ok.status, 'ok'); assert.equal(ok.rows.length, 1); assert.equal(ok.rows[0].rate, 1350.5);
  const dg = F.parseEximResponse({ response: { header: { resultCode: '00' }, body: { items: { item: [{ cur_unit: 'JPY(100)', deal_bas_r: '900.1' }] } } } });
  assert.equal(dg.status, 'ok'); assert.equal(dg.rows[0].unit, 'JPY(100)');
  assert.equal(F.parseEximResponse({ response: { header: { resultCode: '30', resultMsg: 'SERVICE KEY IS NOT REGISTERED' } } }).status, 'error');
});

const JD = `[담당업무]
- 스마트팜 센서 데이터 수집 및 대시보드 개발
- JavaScript, Supabase 기반 웹 서비스 운영
[자격요건]
- 경력 3년 이상
- 학사 이상
- PostgreSQL 이해
[우대사항]
- 정보처리기사 자격증 보유자
- Python 데이터 분석 경험`;

test('analyzeJd: 섹션 분리 · 가중치 · 경력연수 · 학력', () => {
  const jd = S.analyzeJd(JD);
  assert.equal(jd.requiredYears, 3); assert.equal(jd.eduLabel, '학사');
  const by = Object.fromEntries(jd.terms.map((t) => [t.term, t]));
  assert.equal(by['postgresql'].section, 'required');
  assert.equal(by['스마트팜'].section, 'duties');
  assert.equal(by['python'].section, 'preferred');
  assert.ok(by['postgresql'].weight > by['python'].weight);
  assert.ok(!by['경력'] && !by['이상']);
});

test('scoreMatch: 기술서에 표현이 있으면 점수↑, 동의어는 0.85, 근거만 있으면 잠재 점수에만 반영', () => {
  const jd = S.analyzeJd(JD);
  const base = S.scoreMatch(jd, { statementText: '■ 대부도 농장\n  • 센서 수집', evidenceText: '', months: 24, eduMax: 3 });
  const better = S.scoreMatch(jd, { statementText: '■ 대부도 농장\n  • 스마트팜 센서 데이터 수집, 대시보드 개발\n  • 자바스크립트로 Supabase 웹 서비스 운영\n  • PostgreSQL 설계', evidenceText: 'Python 으로 데이터 분석', months: 24, eduMax: 3 });
  assert.ok(better.score > base.score, `${better.score} > ${base.score}`);
  const js = better.items.find((i) => i.term === 'javascript');
  assert.equal(js.statement.kind, 'synonym'); assert.equal(js.hit, 0.85);
  const py = better.items.find((i) => i.term === 'python');
  assert.equal(py.hit, 0); assert.equal(py.potential, 1);
  assert.ok(better.potential >= better.score);
  assert.equal(better.years.required, 3); assert.ok(better.years.score < 1); // 24개월 < 3년
  assert.equal(better.edu.ok, true);
});

test('hasTerm: java 는 javascript 안에서, 자바 는 자바스크립트 안에서 맞았다고 세지 않는다', () => {
  const m = (text, term) => S.findTerm(text.toLowerCase(), text.toLowerCase().replace(/\s/g, ''), term).kind;
  assert.equal(m('javascript 개발', 'java'), null);
  assert.equal(m('자바스크립트 개발', '자바'), null);
  assert.equal(m('자바 개발', 'java'), 'synonym');
  assert.equal(m('데이터 분석 업무', '데이터분석'), 'exact'); // 공백 무시
});

test('suggest/applySuggestion: 표현 맞춤 · 근거 문장 추가 · 근거 없음은 적용 불가', () => {
  const jd = S.analyzeJd(JD);
  const st = '■ 대부도\n  • 자바스크립트 웹 개발\n  • 센서 수집';
  const lines = [{ source: '경력 · 대부도', text: 'Python 으로 센서 데이터 분석 자동화\nPostgreSQL 스키마 설계' }];
  const r = S.scoreMatch(jd, { statementText: st, evidenceText: lines[0].text, months: 40, eduMax: 3 });
  const sug = S.suggest(r, { evidenceLines: lines, statementText: st, max: 30 });
  const rw = sug.find((s) => s.kind === 'reword' && s.term === 'javascript');
  assert.ok(rw); assert.match(S.applySuggestion(st, rw), /자바스크립트\(javascript\)/);
  const add = sug.find((s) => s.kind === 'add' && s.term === 'python');
  assert.ok(add); assert.match(S.applySuggestion(st, add), /• Python 으로 센서 데이터 분석 자동화/);
  const gap = sug.find((s) => s.kind === 'gap');
  assert.ok(gap); assert.equal(gap.apply, null); assert.equal(S.applySuggestion(st, gap), st);
  // 적용 후 점수는 올라간다
  const st2 = S.applySuggestion(S.applySuggestion(st, rw), add);
  const r2 = S.scoreMatch(jd, { statementText: st2, evidenceText: lines[0].text, months: 40, eduMax: 3 });
  assert.ok(r2.score > r.score);
});

test('buildDraft: 최신 경력부터 회사별 초안', () => {
  const t = S.buildDraft([
    { company_name: '알파', start_date: '2014-03-03', end_date: '2018-02-28', note: '개발\n운영', department_position: '개발팀' },
    { company_name: '베타', start_date: '2019-01-02', note: '' },
  ], { CL: globalThis.CareerLogic, todayIso: '2026-10-07' });
  assert.ok(t.indexOf('베타') < t.indexOf('알파'));
  assert.match(t, /• 개발/); assert.match(t, /주요 성과/);
  assert.equal(S.buildDraft([]), '');
});

test('연동: 라우터 순번·오류 카드, 환율 폴백, 스크립트 태그', () => {
  const r = read('js/router.js'); assert.match(r, /renderSeq/); assert.match(r, /다시 시도/);
  const a = read('js/app.js'); assert.ok(a.indexOf('window.startRouter()') < a.indexOf('runAutomationNow'));
  assert.match(read('js/services/customApiService.js'), /fetchEximFx/);
  const idx = read('index.html'); for (const f of ['js/utils/fxLogic.js', 'js/utils/statementLogic.js', 'js/modules/careerStatement.js']) assert.ok(idx.includes(f), f);
});

(0, eval)(read('js/utils/vehicleLogic.js'));
const V = globalThis.VehicleLogic;
test('forecast: 타이어 교체(11/28, 20,000km) +15,000km → 목표 35,000km, 일평균·이동평균 날짜를 각각 제시', () => {
  const series = [
    { date: '2026-06-01', odometer: 14000 }, { date: '2026-09-01', odometer: 17000 },
    { date: '2026-11-28', odometer: 20000 }, { date: '2026-12-20', odometer: 21100 },
  ];
  const last = { item: '타이어 교체', service_date: '2026-11-28', odometer: 20000 };
  const f = V.forecast(last, { intervalKm: 15000, intervalMonths: 12, series, today: '2026-12-25' });
  assert.equal(f.targetOdo, 35000); assert.equal(f.currentOdo, 21100); assert.equal(f.remainingKm, 13900);
  assert.ok(f.byAll && f.byMoving);
  assert.notEqual(f.byAll.date, f.byMoving.date);               // 근거가 서로 다르다
  assert.ok(f.byMoving.perDay > f.byAll.perDay);                // 최근 90일이 더 많이 탐
  assert.equal(f.pick.basis === 'moving' || f.pick.basis === 'time', true);
  assert.ok(f.pick.date >= '2026-12-20');
  // 기록에 직접 적은 다음 예정 주행거리가 주기보다 우선
  const g = V.forecast({ ...last, next_due_odometer: 30000 }, { intervalKm: 15000, intervalMonths: 12, series, today: '2026-12-25' });
  assert.equal(g.targetOdo, 30000);
  // 기간(개월) 후보: 12개월 → 2027-11-28, 거리 도달이 더 빠르면 거리 기준
  assert.equal(f.timeDate, '2027-11-28');
});

test('forecast: 이동평균 기록 부족이면 일평균으로 대체, 주행 기록이 없으면 기간 기준', () => {
  const last = { service_date: '2026-01-10', odometer: 10000 };
  const old = [{ date: '2026-01-10', odometer: 10000 }, { date: '2026-03-10', odometer: 12000 }];
  const f = V.forecast(last, { intervalKm: 10000, intervalMonths: 12, series: old, today: '2026-12-25' });
  assert.equal(f.byMoving, null); assert.ok(f.byAll); assert.equal(f.pick.basis === 'all' || f.pick.basis === 'time', true);
  const g = V.forecast({ service_date: '2026-01-10' }, { intervalKm: 10000, intervalMonths: 6, series: [], today: '2026-12-25' });
  assert.equal(g.pick.basis, 'time'); assert.equal(g.pick.date, '2026-07-10');
  assert.equal(V.forecast(null, {}), null);
});

test('주유량: 소수 둘째 자리 입력(step 0.01) 과 반올림 저장', () => {
  const v = read('js/modules/vehicles.js');
  assert.match(v, /step: '0\.01'[^}]*name: 'amount'/); assert.match(v, /Math\.round\(Number\(fd\.get\('amount'\)\) \* 100\) \/ 100/);
  assert.equal(Math.round(Number('38.456') * 100) / 100, 38.46);
});
