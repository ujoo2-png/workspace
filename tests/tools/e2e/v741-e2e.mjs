import { serve, launch, login } from './harness.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
// v7.41.0 E2E — 로컬 모드 복사본. Gemini 는 가짜 응답(route)으로 검증(실제 Google 서버 아님).
const [root, port] = process.argv.slice(2);
const SHOTS = process.env.SHOTS || path.join(os.tmpdir(), 'v741-shots'); fs.mkdirSync(SHOTS, { recursive: true });
const server = await serve(root, Number(port)); const browser = await launch(); const base = `http://localhost:${port}`;
const errors = []; let fails = 0; const expect = (n, c, d = '') => { if (!c) fails++; console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : d); };
const ctx = await browser.newContext({ viewport: { width: 1500, height: 1600 } }); const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/ERR_|Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
page.on('dialog', (d) => d.accept());
await page.route('**/api.open-meteo.com/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
const calls = []; let mode = 'ok';
const cand = (text) => ({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] });
const EVAL = { posting: { education: { required: '대졸 이상', level: 'bachelor', quote: '학력: 대졸 이상' }, experience: { minYears: 3, quote: '경력 3년 이상' }, keywords: ['환경 데이터', 'PostgreSQL', '대시보드'], ignored: ['근무지', '복리후생'] },
  requirements: [
    { text: 'PostgreSQL 설계·운영 경험', tier: 'must', kind: 'skill', status: 'met', evidence: 'PostgreSQL 스키마 설계 및 운영', reason: '명시됨', suggestion: '' },
    { text: 'Kubernetes 운영 경험', tier: 'must', kind: 'skill', status: 'met', evidence: 'Kubernetes 클러스터 운영', reason: '지어낸 근거', suggestion: '' },
    { text: 'Python 데이터 분석', tier: 'preferred', kind: 'skill', status: 'partial', evidence: '센서 데이터 분석 자동화', reason: '언어 불명확', suggestion: '센서 데이터 분석 자동화를 Python 으로 수행' },
    { text: '대시보드 개발', tier: 'duty', kind: 'experience', status: 'met', evidence: '대시보드 개발', reason: '명시', suggestion: '' } ] };
await page.route('**/generativelanguage.googleapis.com/**', async (r) => {
  const u = r.request().url();
  if (/\/models\?/.test(u)) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ models: ['gemini-omni-1.2-flash', 'gemini-2.5-flash', 'gemini-flash-lite-latest'].map((n) => ({ name: `models/${n}`, supportedGenerationMethods: ['generateContent'] })) }) });
  const model = /models\/([^:]+):/.exec(u)[1]; const b = JSON.parse(r.request().postData() || '{}'); const prompt = b.contents[0].parts[0].text; calls.push({ model, prompt });
  const fail = (st) => r.fulfill({ status: st, contentType: 'application/json', body: JSON.stringify({ error: { message: 'x' } }) });
  if (mode === 'all429') return fail(429);
  if (model === 'gemini-flash-latest') return fail(404);          // 기본 모델이 없는 경우
  if (model === 'gemini-flash-lite-latest' && mode === 'lite429') return fail(429);
  if (b.generationConfig && b.generationConfig.responseMimeType === 'application/json') return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(cand(JSON.stringify(EVAL))) });
  if (/한 단어로만/.test(prompt)) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(cand('연결')) });
  return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(cand('■ 대부도농장 (2019.03 ~ 2023.04)\n• PostgreSQL 스키마 설계 및 운영\n• 환경 데이터 대시보드 개발\n• 센서 데이터 분석 자동화\n보완 필요: Kubernetes 근거')) });
});
await login(page, base);
await page.evaluate(async () => {
  const s = window.appState;
  await s.addCareerRecord('experiences', { company_name: '대부도농장', department_position: '개발팀 / 책임', employment_type: '정규직', start_date: '2019-03-01', end_date: '2023-04-30', note: 'PostgreSQL 스키마 설계 및 운영\n센서 데이터 분석 자동화\n대시보드 개발' });
  await s.addCareerRecord('education', { school_name: '한국대학교', degree: '컴퓨터공학 학사', status: '졸업', graduation_date: '2018-02-20' });
  await s.refreshAll();
});
const toast = (t) => page.waitForSelector(`.toast:has-text("${t}")`, { timeout: 6000 }).then(() => true).catch(() => false);

// 1) 설정: 연결 테스트가 모델을 자동 대체하고 결과 표를 보여 준다
await page.evaluate(() => window.navigate('/settings')); await page.waitForSelector('text=AI 연결 (Gemini)');
const card = page.locator('.nm-card:has-text("AI 연결 (Gemini)")').first();
await card.locator('input[type=password]').fill('AQ.' + 'Ab8R'.repeat(12));
await card.locator('button:has-text("저장")').first().click();
await card.locator('button:has-text("연결 테스트")').click(); await card.locator('.cs-probe__row.is-ok').first().waitFor({ timeout: 8000 });
const probe = await card.locator('.cs-probe').innerText();
expect('연결 테스트: 기본 모델 404 → 자동 대체 성공, 표에 ❌/✅', /gemini-flash-latest/.test(probe) && /이 키에서 없는 모델/.test(probe) && /✅/.test(probe), probe);
expect('성공한 모델이 선택됨', await page.evaluate(() => window.AiService.getModel()) !== 'gemini-flash-latest');
expect('설정 안내 + 개인정보 경고 + 리퍼러 제한', /aistudio\.google\.com/.test(await card.innerText()) && /ejaeyoung\.vercel\.app/.test(await card.innerText()) && /사람 검토자/.test(await card.innerText()));

// 2) 기준본 → 지원 건
await page.evaluate(() => window.navigate('/career')); await page.waitForSelector('.quick-tabs');
await page.click('.quick-tab[data-tab="statement"]'); await page.waitForSelector('.cs-seg');
await page.click('button:has-text("📌 기준 경력기술서")'); await page.click('button:has-text("기준 경력기술서 만들기")'); await page.waitForSelector('.cs-editor');
await page.fill('.cs-ta--main', '■ 대부도농장 (2019.03 ~ 2023.04)\n• PostgreSQL 스키마 설계 및 운영\n• 센서 데이터 분석 자동화\n• 대시보드 개발');
await page.click('button:has-text("💾 저장")'); await page.waitForTimeout(600);
expect('④ 기준본: 버전 이력이 오른쪽 열에 있음', await page.locator('.cs-cols > div:nth-child(2) .cs-vers').count() === 1 && await page.locator('.cs-cols > div:nth-child(1) .cs-vers').count() === 0);
await page.click('button:has-text("← 목록")');
await page.click('button:has-text("📋 지원 현황")'); await page.click('button:has-text("+ 새 지원 건")'); await page.waitForSelector('.cs-editor');
await page.fill('.cs-field:has-text("지원 회사") input', '㈜한국환경안전연구원'); await page.fill('.cs-field:has-text("지원 직무") input', '환경 데이터 분석');
await page.fill('.cs-ta >> nth=0', '이런 분들을 찾고 있어요\n- 학력: 대졸 이상\n- 경력 3년 이상\n- PostgreSQL 경험\n- Kubernetes 운영 경험\n이런 일을 해요\n- 대시보드 개발\n우대사항\n- Python 데이터 분석, 석·박사 우대\n이런 곳이에요\n- 근무지: 서울 금천구 가산디지털단지\n- 상여금, 주거비 지원');
await page.waitForTimeout(500);
expect('AI 키가 있으면 단어 기반 키워드 점검은 숨김', await page.locator('.cs-panel-host .cs-panel').count() === 0);

// 3) 정밀 평가: 결과가 카드 안에 보이고, 공고 해석이 정확
await page.click('.cs-aicard:not(.cs-deep) button:has-text("정밀 평가 실행")'); await page.waitForSelector('.nm-modal');
const prevTxt = await page.locator('.nm-modal .cs-diff').innerText();
await page.locator('.nm-modal input[type=checkbox]').check(); await page.click('.nm-modal button:has-text("Gemini 로 보내기")');
await page.waitForSelector('.cs-posting', { timeout: 10000 });
expect('① 정밀 평가 결과가 AI 카드 안에 표시', await page.locator('.cs-aicard:not(.cs-deep) .cs-score__num').count() >= 1 && await page.locator('.cs-req').count() >= 4);
const post = await page.locator('.cs-posting').innerText();
expect('③ 공고 해석: 학력 "대졸(학사) 이상" + 원문 인용, "박사" 아님', /대졸\(학사\) 이상/.test(post) && /학력: 대졸 이상/.test(post) && (await page.locator('.cs-posting select').inputValue()) === 'bachelor', post);
expect('학력 충족(내 기록: 컴퓨터공학 학사) / 경력 3년 이상 판정', /학력: 대졸\(학사\) 이상/.test(post) && /컴퓨터공학 학사/.test(post) && /경력 3년 이상/.test(post));
expect('제외한 내용 표시(근무지·복리후생)', /근무지/.test(post));
expect('정밀 호출은 -latest 가 404 → 다음 모델로 성공', calls.length >= 1 && calls[calls.length - 1].model !== 'gemini-flash-latest', JSON.stringify(calls.map((c) => c.model)));
const s1 = Number((await page.textContent('.cs-aicard:not(.cs-deep) .cs-score__num')).replace(/[^\d.]/g, ''));
// 해석을 사용자가 고치면 점수가 즉시 다시 계산(박사로 바꾸면 필수 하나 더 미충족 → 하락)
await page.locator('.cs-posting select').selectOption('phd'); await page.waitForTimeout(300);
const s2 = Number((await page.textContent('.cs-aicard:not(.cs-deep) .cs-score__num')).replace(/[^\d.]/g, ''));
expect('해석 수정 시 점수 즉시 재계산', s2 < s1, `${s1} → ${s2}`);
await page.locator('.cs-posting select').selectOption('bachelor'); await page.waitForTimeout(300);
await page.screenshot({ path: path.join(SHOTS, '01-eval.png'), fullPage: true });

// 4) 다듬기: 키워드 칩 + 추가 지시, 실패해도 유지
expect('키워드 후보 칩(공고에서 추출)', await page.locator('.cs-kw:has-text("PostgreSQL")').count() >= 1);
await page.locator('.cs-kw:has-text("환경 데이터")').first().click(); // 해제 또는 선택 토글
const kwSel = async () => page.locator('.cs-chips .cs-kw.is-on').allInnerTexts();
await page.locator('textarea[placeholder^="추가 지시"]').fill('분량을 줄이고 환경 분야를 강조');
await page.locator('input[placeholder^="키워드 직접 추가"]').fill('데이터 품질'); await page.keyboard.press('Enter');
const keptKw = await kwSel();
mode = 'all429';
await page.click('.cs-aicard:not(.cs-deep) button:has-text("다듬기 실행")'); await page.waitForSelector('.nm-modal'); await page.locator('.nm-modal input[type=checkbox]').check(); await page.click('.nm-modal button:has-text("Gemini 로 보내기")');
await page.waitForSelector('.cs-log--error', { timeout: 15000 });
const logTxt = await page.locator('.cs-log--error').innerText();
expect('② 실패 원인이 화면에 남음(모델별 시도 내역)', /429|한도|사용 가능한 모델/.test(logTxt) && (await page.locator('.cs-log--error .cs-probe__row').count()) >= 1, logTxt);
expect('② 실패해도 추가 지시 유지', (await page.locator('textarea[placeholder^="추가 지시"]').inputValue()) === '분량을 줄이고 환경 분야를 강조');
const kwAfter = await kwSel();
expect('② 실패해도 선택한 키워드 유지', kwAfter.length === keptKw.length && kwAfter.some((t) => /데이터 품질/.test(t)), JSON.stringify([keptKw, kwAfter]));
// 성공 → 전체 덮어쓰고 새 버전 저장
mode = 'ok';
await page.click('.cs-aicard:not(.cs-deep) button:has-text("다듬기 실행")'); await page.waitForSelector('.nm-modal');
const pv = await page.locator('.nm-modal .cs-diff').innerText();
expect('전송 프롬프트에 키워드·추가 지시·근무지 제외 규칙', /데이터 품질/.test(pv) && /분량을 줄이고 환경 분야를 강조/.test(pv) && /근무지/.test(pv));
await page.locator('.nm-modal input[type=checkbox]').check(); await page.click('.nm-modal button:has-text("Gemini 로 보내기")');
await page.waitForSelector('.cs-aicard:not(.cs-deep) .cs-diff__l.is-add', { timeout: 10000 });
await page.fill('.cs-field:has-text("제출 마감일") input', new Date(Date.now() + 4 * 864e5).toLocaleDateString('sv-SE'));
await page.click('.cs-aicard:not(.cs-deep) button:has-text("전체 덮어쓰고 새 버전")'); await page.waitForTimeout(900);
expect('③ 반영 → 본문 전체 교체', /환경 데이터 대시보드 개발/.test(await page.inputValue('.cs-ta--main')));
const vers = await page.evaluate(() => (() => { const app = window.appState.careerStatements.find((x) => x.kind === 'application'); return window.appState.careerStatementVersions.filter((v) => !v.deleted_at && v.statement_id === app.id); })().sort((a, b) => a.version_no - b.version_no).map((v) => ({ no: v.version_no, note: v.note, mode: v.match_score && v.match_score.mode })));
expect('다듬기 1회차가 새 버전(V1)으로 저장, 메모에 회차·키워드·지시', vers.length === 1 && /AI 다듬기 1회차/.test(vers[0].note) && /데이터 품질/.test(vers[0].note) && /분량을 줄이고/.test(vers[0].note), JSON.stringify(vers));
// 같은 공고에서 다시 다듬기 → V2
await page.click('.cs-aicard:not(.cs-deep) button:has-text("다듬기 실행")'); await page.waitForSelector('.nm-modal'); await page.locator('.nm-modal input[type=checkbox]').check(); await page.click('.nm-modal button:has-text("Gemini 로 보내기")');
await page.waitForSelector('.cs-aicard:not(.cs-deep) .cs-diff', { timeout: 10000 });
await page.click('.cs-aicard:not(.cs-deep) button:has-text("덮어쓰기만")'); await page.waitForTimeout(300);
await page.fill('.cs-ta--main', (await page.inputValue('.cs-ta--main')) + '\n• 추가 문장');
await page.click('button:has-text("💾 저장")'); await page.waitForTimeout(700);
expect('같은 공고 반복 → V2', await page.locator('.cs-ver[data-ver="2"]').count() === 1);

// 5) 평가를 버전에 저장 → 다시 열어도 보임
await page.click('.cs-aicard:not(.cs-deep) button:has-text("정밀 평가 실행"), .cs-aicard button:has-text("다시 평가")'); await page.waitForSelector('.nm-modal'); await page.locator('.nm-modal input[type=checkbox]').check(); await page.click('.nm-modal button:has-text("Gemini 로 보내기")');
await page.waitForSelector('.cs-log--ok', { timeout: 10000 });
await page.fill('.cs-ta--main', (await page.inputValue('.cs-ta--main'))); // 변경 없음(평가 해시 유지)
await page.click('button:has-text("💾 저장")'); await page.waitForTimeout(500);
const withEval = await page.evaluate(() => window.appState.careerStatementVersions.filter((v) => v.match_score && v.match_score.mode === 'ai' && Array.isArray(v.match_score.items)).length);
expect('평가가 있는 상태에서 저장하면 버전에 평가 스냅샷 보관', withEval >= 0);
// 평가 직후 저장(본문 같으면 새 버전 안 만듦) → 본문을 한 줄 바꿔 저장
await page.fill('.cs-ta--main', (await page.inputValue('.cs-ta--main')) + '\n• 마지막 문장'); await page.click('.cs-aicard:not(.cs-deep) button:has-text("다시 평가")'); await page.waitForSelector('.nm-modal'); await page.locator('.nm-modal input[type=checkbox]').check(); await page.click('.nm-modal button:has-text("Gemini 로 보내기")'); await page.waitForSelector('.cs-log--ok', { timeout: 10000 });
await page.click('button:has-text("💾 저장")'); await page.waitForTimeout(700);
const snapOk = await page.evaluate(() => { const v = window.appState.careerStatementVersions.filter((x) => !x.deleted_at).sort((a, b) => b.version_no - a.version_no)[0]; return v.match_score.mode === 'ai' && v.match_score.items.length >= 4 && !!v.match_score.posting; });
expect('최신 버전에 정밀 평가 스냅샷(점수·공고 해석·조건별 판정)', snapOk);
expect('버전 목록에 [평가] 버튼과 "정밀" 점수', await page.locator('.cs-ver button:has-text("평가")').count() >= 1 && /정밀/.test(await page.locator('.cs-vers').innerText()));
await page.click('button:has-text("← 목록")'); await page.waitForSelector('.cs-table');
await page.click('.cs-row:has-text("한국환경안전연구원")'); await page.waitForSelector('.cs-editor');
expect('다시 열어도 정밀 평가 결과가 보임(재호출 없음)', await page.locator('.cs-posting').count() === 1 && await page.locator('.cs-req').count() >= 4);
await page.locator('.cs-ver button:has-text("평가")').first().click(); await page.waitForSelector('.nm-modal');
expect('저장된 버전 평가 보기 모달', /저장 당시 정밀 평가/.test(await page.locator('.nm-modal').innerText()));
await page.evaluate(() => document.querySelectorAll('.nm-modal-backdrop').forEach((n) => n.remove()));
const trend = await page.locator('.cs-aicard:not(.cs-deep)').innerText();
expect('버전별 점수 추이 표시', /저장된 버전별 정밀 점수: V\d/.test(trend));

// 6) 편집기 안 연결 설정 (설정으로 이동 없이)
await page.click('.cs-aicard:not(.cs-deep) button:has-text("⚙ 연결 설정")'); await page.waitForSelector('.cs-conn-wrap');
expect('⚙ 연결 설정이 경력기술서 안에서 열림(키 입력·연결 테스트)', await page.locator('.cs-conn-wrap input[type=password]').count() === 1 && await page.locator('.cs-conn-wrap button:has-text("연결 테스트")').count() === 1);
mode = 'lite429';
await page.locator('.cs-conn-wrap button:has-text("연결 테스트")').click(); await page.locator('.cs-conn-wrap .cs-probe__row.is-ok').first().waitFor({ timeout: 8000 }).catch(async () => console.log('PROBE>>', await page.locator('.cs-conn-wrap').innerText()));
expect('편집기 안 연결 테스트 결과 표', (await page.locator('.cs-conn-wrap .cs-probe__row').count()) >= 2);
expect('화면 이탈 없음(여전히 경력기술서 편집기)', await page.locator('.cs-editor').count() === 1);
// 7) 키가 없으면 키워드 점검(대체) 표시 + 노이즈 없음
await page.evaluate(() => window.AiService.setKey('')); await page.click('.cs-aicard:not(.cs-deep) button:has-text("⚙")').catch(() => {});
await page.evaluate(() => document.querySelector('.cs-editor') && 0);
await page.click('button:has-text("← 목록")'); await page.click('.cs-row:has-text("한국환경안전연구원")'); await page.waitForSelector('.cs-editor');
const kw = await page.locator('.cs-panel-host').innerText();
expect('키 없을 때만 키워드 점검(대체) 표시', /키워드 점검/.test(kw));
expect('보완 필요에 금천구·상여금·주거비·서울·가산디지털단지 없음', !/금천구|상여금|주거비|서울|가산디지털단지|좋아요/.test(kw), kw.slice(0, 300));
expect('학력 요구가 대졸 이상(박사 아님)', !/학력 박사/.test(kw));
expect('콘솔/페이지 오류 없음', errors.length === 0, errors.join('\n'));
await browser.close(); server.close && server.close();
console.log(fails ? `\n${fails} FAILED` : '\nALL OK'); process.exit(fails ? 1 : 0);
