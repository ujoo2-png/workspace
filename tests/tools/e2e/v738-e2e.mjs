import { serve, launch, login } from './harness.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// v7.38.0 E2E — 로컬 모드 복사본에서 실행(make-local-copy.sh 참고)
const [root, port] = process.argv.slice(2);
const SHOTS = process.env.SHOTS || path.join(os.tmpdir(), 'v738-shots'); fs.mkdirSync(SHOTS, { recursive: true });
const server = await serve(root, Number(port)); const browser = await launch(); const base = `http://localhost:${port}`;
const errors = []; let fails = 0; const expect = (n, c, d = '') => { if (!c) fails++; console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : d); };
const kst = (back = 0) => new Date(Date.now() + 9 * 3600e3 - back * 86400e3).toISOString().slice(0, 10).replace(/-/g, '');
const seen = [];

async function newPage(ctx, { breakRefresh = false } = {}) {
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/ERR_|Failed to load resource|boom|초기 데이터 로드 실패/.test(m.text())) errors.push('console: ' + m.text()); });
  page.on('dialog', (d) => d.accept());
  await page.route('**/api.open-meteo.com/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('**/api/custom-proxy**', async (r) => {
    const target = new URL(r.request().url()).searchParams.get('url'); if (!target || !/koreaexim/.test(target)) return r.fulfill({ status: 404, body: '' }); const u = new URL(target); seen.push(target);
    if (/pending-fx/.test(target)) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ result: 2, cur_unit: null, ttb: null, tts: null }]) });
    const d = u.searchParams.get('searchdate');
    const stale = [kst(0), kst(1), kst(2)].includes(d); // 오늘~2일 전은 고시 없음(주말 가정)
    const body = stale ? [{ result: 2, cur_unit: null, ttb: null, tts: null }]
      : u.searchParams.get('data') === 'AP01' ? [{ result: 1, cur_unit: 'USD', cur_nm: '미국 달러', deal_bas_r: '1,350.5', ttb: '1,324', tts: '1,376' }, { result: 1, cur_unit: 'JPY(100)', cur_nm: '일본 옌', deal_bas_r: '905.2' }] : [{ result: 2 }];
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  if (breakRefresh) await page.addInitScript(() => { let v; Object.defineProperty(window, 'appState', { configurable: true, get() { return v; }, set(x) { v = x; if (x && !x.__broken) { x.__broken = true; x.refreshAll = async () => { throw new Error('boom'); }; } } }); });
  return page;
}
const closeModals = (page) => page.evaluate(() => document.querySelectorAll('.nm-modal-backdrop').forEach((n) => n.remove()));

// ===== 1) 환율 위젯 =====
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1100 } }); const page = await newPage(ctx);
  await login(page, base);
  await page.evaluate(() => {
    window.upsertCustomApi({ id: 'fx1', name: '한국수출입은행-환율정보', urlTemplate: 'https://oapi.koreaexim.go.kr/site/program/financial/exchangeJSON?authkey=K&searchdate=20240101', keyValue: '', menus: ['/home', '/integrations'], enabled: true });
    window.upsertCustomApi({ id: 'fx2', name: '대기중 환율', urlTemplate: 'https://oapi.koreaexim.go.kr/pending-fx?authkey=K&searchdate=20240101&data=AP01', keyValue: '', menus: ['/home'], enabled: true });
  });
  await page.evaluate(() => window.navigate('/integrations')); await page.waitForTimeout(300);
  await page.evaluate(() => window.navigate('/home')); await page.waitForSelector('.nm-card:has-text("한국수출입은행-환율정보")'); await page.waitForTimeout(1500);
  const card1 = await page.locator('.nm-card', { hasText: '한국수출입은행-환율정보' }).last().innerText();
  expect('위젯에 USD 환율이 표로 표시', /USD/.test(card1) && /1,350/.test(card1), card1);
  expect('null/result 원문이 노출되지 않음', !/null|result/.test(card1), card1);
  expect('전날 정상값이면 고시일 표시', /고시일 \d{4}-\d{2}-\d{2}/.test(card1), card1);
  const card2 = await page.locator('.nm-card', { hasText: '대기중 환율' }).last().innerText();
  expect('끝내 없으면 "고시 대기 중" 안내', /고시 대기 중/.test(card2) && !/null/.test(card2), card2);
  expect('data=AP01 이 요청에 붙음 + searchdate 가 오늘 기준으로 갱신', seen.some((u) => /exchangeJSON/.test(u) && /data=AP01/.test(u) && !/20240101/.test(u)), seen.slice(0, 3).join('\n'));
  expect('7일 전까지 거슬러 조회(최대 8회)', seen.filter((u) => /exchangeJSON/.test(u)).length >= 4);
  await page.screenshot({ path: path.join(SHOTS, '01-fx.png'), fullPage: true });
  await ctx.close();
}

// ===== 2) 초기 데이터 로드가 실패해도 화면이 빈 채로 남지 않음 =====
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } }); const page = await newPage(ctx, { breakRefresh: true });
  await page.goto(base + '/index.html', { waitUntil: 'load' }); await page.waitForSelector('.lo-card');
  await page.evaluate(async () => { const s = window.getStore(); await s.signUp({ username: 'tester', password: 'pw1234' }); await s.signIn('tester', 'pw1234', true); });
  await page.reload({ waitUntil: 'load' }); await page.waitForSelector('.app-shell', { timeout: 10000 }); await page.waitForTimeout(1200);
  await page.keyboard.press('Escape').catch(() => {}); await closeModals(page);
  const kids = await page.evaluate(() => document.getElementById('view-root').children.length);
  expect('refreshAll 이 실패해도 #view-root 에 화면이 그려짐', kids > 0, `children=${kids}`);
  await page.screenshot({ path: path.join(SHOTS, '02-boot-fail.png') });
  await ctx.close();
}

// ===== 3) 경력기술서 =====
{
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 1300 } }); const page = await newPage(ctx);
  await login(page, base);
  await page.evaluate(async () => {
    const s = window.appState;
    await s.addCareerRecord('experiences', { company_name: '대부도농장', department_position: '개발팀 / 책임', employment_type: '정규직', start_date: '2019-03-01', end_date: '2023-04-30', note: 'Python 으로 센서 데이터 분석 자동화\nPostgreSQL 스키마 설계 및 운영\n자바스크립트 대시보드 개발' });
    await s.addCareerRecord('education', { school_name: '한국대학교', degree: '컴퓨터공학 학사', status: '졸업', graduation_date: '2018-02-20' });
    await s.refreshAll();
  });
  await page.evaluate(() => window.navigate('/career')); await page.waitForSelector('.quick-tabs');
  await page.click('.quick-tab[data-tab="statement"]'); await page.waitForSelector('button:has-text("+ 새 경력기술서")');
  await page.click('button:has-text("+ 새 경력기술서")'); await page.waitForSelector('.cs-editor');
  await page.fill('.cs-field:has-text("제목") input', '가나다㈜ 스마트팜 개발자'); await page.fill('.cs-field:has-text("지원 회사") input', '가나다㈜');
  await page.click('button:has-text("경력에서 초안 만들기")'); await page.waitForTimeout(300);
  const draft = await page.inputValue('.cs-ta >> nth=1');
  expect('경력 기록으로 초안 생성', /■ 대부도농장/.test(draft) && /• Python/.test(draft), draft);
  // 초안에서 일부 표현을 빼 "수정 전" 점수를 낮춘다
  await page.fill('.cs-ta >> nth=1', '■ 대부도농장 (2019.03 ~ 2023.04)\n- 담당업무:\n  • 센서 수집 시스템 운영\n  • 자바스크립트 대시보드 개발');
  await page.fill('.cs-ta >> nth=0', `[담당업무]\n- 스마트팜 센서 데이터 수집 및 대시보드 개발\n- JavaScript, Supabase 기반 웹 서비스 운영\n[자격요건]\n- 경력 3년 이상\n- 학사 이상\n- PostgreSQL 이해\n[우대사항]\n- Python 데이터 분석 경험`);
  await page.waitForTimeout(600);
  await page.click('button:has-text("지금을")'); await page.waitForTimeout(300);
  const num = async (sel) => Number(((await page.textContent(sel)) || '').replace(/[^\d.]/g, ''));
  const before = await num('.cs-score--cur .cs-score__num');
  expect('현재 매칭도가 숫자로 표시', before > 0 && before < 100, String(before));
  const bs = await page.textContent('.cs-scores .cs-score:first-child .cs-score__num'); expect('"수정 전" 점수가 기록됨', Math.abs(Number(bs) - before) < 0.11, `${bs} vs ${before}`);
  expect('경력연수/학력 조건 판정 표시', /경력 3년 이상 요구/.test(await page.textContent('.cs-conds')) && /학력 학사 이상 요구 → 충족/.test(await page.textContent('.cs-conds')));
  expect('근거 문장 추가 제안(Python)이 나옴', (await page.locator('.cs-sug--add:has-text("Python")').count()) >= 1);
  await page.locator('.cs-sug--add:has-text("Python") button').first().click(); await page.waitForTimeout(500);
  const after = await num('.cs-score--cur .cs-score__num');
  expect('제안 적용 후 매칭도 상승', after > before, `${before} → ${after}`);
  expect('변화량(▲)이 표시됨', /▲/.test(await page.textContent('.cs-delta')));
  expect('"근거 없음" 제안에는 적용 버튼이 없음', (await page.locator('.cs-sug--gap button').count()) === 0);
  await page.screenshot({ path: path.join(SHOTS, '03-statement.png'), fullPage: true });
  await page.click('button:has-text("💾 저장")'); await page.waitForTimeout(700);
  const saved = await page.evaluate(() => (window.appState.careerStatements || []).map((r) => ({ t: r.title, b: r.baseline_score && r.baseline_score.score, len: r.statement_text.length })));
  expect('저장됨(수정 전 기준 포함)', saved.length === 1 && saved[0].t.includes('가나다') && typeof saved[0].b === 'number', JSON.stringify(saved));
  await page.click('button:has-text("← 목록")'); await page.waitForSelector('.item-row');
  expect('목록에 수정 전 → 현재 점수', /수정 전 [\d.]+ →/.test(await page.textContent('.item-row')));
  await ctx.close();
}

// ===== 4) 차량: 주유량 0.01 · 점검 예측 근거 =====
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1500 } }); const page = await newPage(ctx);
  await login(page, base);
  const iso = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d.toLocaleDateString('sv-SE'); };
  await page.evaluate(async ({ a, b, c, d }) => {
    const s = window.appState; const v = await s.store.create('vehicles', { user_id: s.user.id, name: '아반떼', plate_number: '12가3456', fuel_type: 'gasoline' });
    await s.store.create('vehicle_maintenance', { vehicle_id: v.id, item: '타이어 교체', service_date: b, odometer: 20000, cost: 400000 });
    await s.store.create('vehicle_maintenance', { vehicle_id: v.id, item: '엔진오일 교체', service_date: a, odometer: 14000, cost: 80000 });
    await s.store.create('vehicle_odometer_logs', { vehicle_id: v.id, logged_at: c, odometer: 20800 });
    await s.store.create('vehicle_odometer_logs', { vehicle_id: v.id, logged_at: d, odometer: 21500 });
    await s.refreshAll();
  }, { a: iso(150), b: iso(40), c: iso(12), d: iso(2) });
  await page.evaluate(() => window.navigate('/vehicles')); await page.waitForSelector('.ai-suggest-row');
  const rows = await page.locator('.ai-suggest-row').allInnerTexts();
  const tire = rows.find((t) => /타이어 위치교환/.test(t)) || '';
  expect('타이어 교체 기록을 기준으로 위치교환 예상일 계산', /예상 \(D-?\d+/.test(tire) && /35,000km/.test(tire), tire);
  expect('일평균과 이동평균 근거를 각각 제시', /일평균 [\d.]+km → \d{4}-\d{2}-\d{2}/.test(tire) && /최근 90일 [\d.]+km\/일 → \d{4}-\d{2}-\d{2}/.test(tire), tire);
  const oil = rows.find((t) => /엔진오일/.test(t)) || '';
  expect('엔진오일도 마지막 교환 기준으로 예측', /예상 \(D/.test(oil), oil);
  await page.locator('.ai-suggest-row:has-text("타이어 위치교환") button[title^="주기 변경"]').first().click(); await page.waitForSelector('.nm-modal form');
  expect('주기 기본값 15,000km', (await page.inputValue('.nm-modal input[name=km]')) === '15000');
  await page.fill('.nm-modal input[name=km]', '12000'); await page.click('.nm-modal button[type=submit]'); await page.waitForTimeout(400);
  const tire2 = (await page.locator('.ai-suggest-row').allInnerTexts()).find((t) => /타이어 위치교환/.test(t)) || '';
  expect('주기를 12,000km 로 바꾸면 목표 32,000km', /32,000km/.test(tire2), tire2);
  await page.screenshot({ path: path.join(SHOTS, '04-vehicle.png'), fullPage: true });
  await page.click('button:has-text("+ 주유 기록")'); await page.waitForSelector('.nm-modal form');
  expect('주유량 입력 step=0.01', (await page.getAttribute('.nm-modal input[name=amount]', 'step')) === '0.01');
  await page.fill('.nm-modal input[name=amount]', '38.45'); await page.fill('.nm-modal input[name=cost]', '65000'); await page.click('.nm-modal button[type=submit]'); await page.waitForTimeout(500);
  const amt = await page.evaluate(() => { const s = window.appState; const id = s.vehicles[0].id; return (s.fuelLogsByVehicle[id] || []).map((f) => f.amount); });
  expect('소수 둘째 자리(38.45)로 저장', amt.includes(38.45), JSON.stringify(amt));
  await ctx.close();
}
expect('콘솔 오류 없음', errors.length === 0, errors.join(' | '));
await browser.close(); server.close(); console.log(fails ? `FAILED ${fails}` : 'ALL OK'); process.exit(fails ? 1 : 0);
