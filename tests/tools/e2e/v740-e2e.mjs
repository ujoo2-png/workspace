import { serve, launch, login } from './harness.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
// v7.40.0 E2E — 로컬 모드 복사본에서 실행. Gemini 는 가짜 응답(route)으로 검증한다(실제 Google 서버 아님).
const [root, port] = process.argv.slice(2);
const SHOTS = process.env.SHOTS || path.join(os.tmpdir(), 'v740-shots'); fs.mkdirSync(SHOTS, { recursive: true });
const server = await serve(root, Number(port)); const browser = await launch(); const base = `http://localhost:${port}`;
const errors = []; let fails = 0; const expect = (n, c, d = '') => { if (!c) fails++; console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : d); };
const ctx = await browser.newContext({ viewport: { width: 1500, height: 1500 } }); const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/ERR_|Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
page.on('dialog', (d) => d.accept());
await page.route('**/api.open-meteo.com/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
const sent = []; let mode = 'ok';
const cand = (text) => ({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] });
await page.route('**/generativelanguage.googleapis.com/**', async (r) => {
  const u = r.request().url();
  if (/\/models\?/.test(u)) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ models: [{ name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] }, { name: 'models/gemini-2.5-pro', supportedGenerationMethods: ['generateContent'] }] }) });
  const b = JSON.parse(r.request().postData() || '{}'); const prompt = b.contents[0].parts[0].text; sent.push(prompt);
  if (mode === '429') return r.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ error: { message: 'quota' } }) });
  if (b.generationConfig && b.generationConfig.responseMimeType === 'application/json') {
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(cand(JSON.stringify({ requirements: [
      { text: 'PostgreSQL 설계·운영 경험', tier: 'must', kind: 'skill', status: 'met', evidence: 'PostgreSQL 스키마 설계 및 운영', reason: '명시됨', suggestion: '' },
      { text: 'Kubernetes 운영 경험', tier: 'must', kind: 'skill', status: 'met', evidence: 'Kubernetes 클러스터 운영', reason: '지어낸 근거', suggestion: '' },
      { text: 'Python 데이터 분석', tier: 'preferred', kind: 'skill', status: 'partial', evidence: '센서 데이터 분석 자동화', reason: '언어 불명확', suggestion: '센서 데이터 분석 자동화를 Python 으로 수행' },
      { text: '대시보드 개발', tier: 'duty', kind: 'experience', status: 'met', evidence: '대시보드 개발', reason: '명시', suggestion: '' },
    ] }))) });
  }
  if (/지금 사용 가능한 다른 문구/.test(prompt) || true) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(cand('■ [이름] 대부도농장\n• PostgreSQL 스키마 설계 및 운영\n• 처리 시간 40% 단축, Kafka 도입\n보완 필요: 수치 근거')) });
});
await login(page, base);
await page.evaluate(async () => {
  const s = window.appState;
  await s.addCareerRecord('experiences', { company_name: '대부도농장', department_position: '개발팀 / 책임', employment_type: '정규직', start_date: '2019-03-01', end_date: '2023-04-30', note: 'PostgreSQL 스키마 설계 및 운영\n센서 데이터 분석 자동화\n대시보드 개발' });
  await s.addCareerRecord('education', { school_name: '한국대학교', degree: '컴퓨터공학 학사', status: '졸업', graduation_date: '2018-02-20' });
  await s.store.create('career_basic_info', { user_id: s.user.id, name: '홍길동', phone: '010-1234-5678', email: 'hong@example.com', address: '서울시 강남구 테헤란로 1' });
  await s.refreshAll();
});

// ===== 1) 설정: AI 연결 카드 =====
await page.evaluate(() => window.navigate('/settings')); await page.waitForSelector('text=AI 연결 (Gemini)');
const card = page.locator('.nm-card:has-text("AI 연결 (Gemini)")').first();
const txt = await card.innerText();
expect('설정에 발급 방법(AI Studio·Create API key)', /aistudio\.google\.com/.test(txt) && /Create API key/.test(txt));
expect('키 보호 안내(리퍼러 제한)', /ejaeyoung\.vercel\.app/.test(txt));
expect('무료 티어 개인정보 경고', /사람 검토자|개선에 사용/.test(txt));
await card.locator('input[type=password]').fill('AQ.' + 'Ab8R'.repeat(12));
await card.locator('button:has-text("저장")').first().click();
await card.locator('button:has-text("연결 테스트")').click(); await page.waitForTimeout(800);
const opts = await card.locator('select option').allInnerTexts();
expect('연결 테스트가 모델 목록을 채움', opts.includes('gemini-2.5-flash') && opts.includes('gemini-2.5-pro'), opts.join(','));
expect('연결됨 표시', /연결됨/.test(await card.innerText()));
await page.screenshot({ path: path.join(SHOTS, '01-settings-ai.png'), fullPage: true });

// ===== 2) 기준본 → 지원 건: 초안 버튼 =====
await page.evaluate(() => window.navigate('/career')); await page.waitForSelector('.quick-tabs');
await page.click('.quick-tab[data-tab="statement"]'); await page.waitForSelector('.cs-seg');
await page.click('button:has-text("📌 기준 경력기술서")'); await page.click('button:has-text("기준 경력기술서 만들기")'); await page.waitForSelector('.cs-editor');
await page.fill('.cs-ta--main', '■ 대부도농장 (2019.03 ~ 2023.04)\n• PostgreSQL 스키마 설계 및 운영\n• 센서 데이터 분석 자동화\n• 대시보드 개발\n홍길동 010-1234-5678');
await page.click('button:has-text("💾 저장")'); await page.waitForTimeout(600);
await page.click('button:has-text("← 목록")');
await page.click('button:has-text("📋 지원 현황")'); await page.click('button:has-text("+ 새 지원 건")'); await page.waitForSelector('.cs-editor');
await page.fill('.cs-field:has-text("지원 회사") input', '다음㈜'); await page.fill('.cs-field:has-text("지원 직무") input', '백엔드');
await page.fill('.cs-ta >> nth=0', '[자격요건]\n- PostgreSQL 경험\n- Kubernetes 운영 경험\n[담당업무]\n- 대시보드 개발\n[우대사항]\n- Python 데이터 분석');
await page.fill('.cs-ta--main', '아무거나 다른 내용'); await page.waitForTimeout(400);
await page.click('button:has-text("기준 경력기술서 최신본 불러오기")'); await page.waitForTimeout(400);
const t1 = await page.inputValue('.cs-ta--main');
expect('③ 버튼이 기준본 최신본을 불러옴(더미 아님)', /PostgreSQL 스키마 설계 및 운영/.test(t1) && !/아무거나/.test(t1) && !/\[이름\]/.test(t1), t1.slice(0, 60));
expect('③ 버튼 이름 변경', await page.locator('button:has-text("경력 기록으로 초안 만들기")').count() === 0);

// ===== 3) 정밀 평가 =====
sent.length = 0;
await page.click('.cs-aicard button:has-text("정밀 평가 실행")'); await page.waitForSelector('.nm-modal');
const prev = await page.locator('.nm-modal .cs-diff').innerText();
expect('전송 미리보기에 이름/전화가 가려져 있음', !/홍길동|010-1234|hong@/.test(prev) && /\[이름\]|\[전화\]/.test(prev), prev.slice(-120));
expect('동의 전에는 보내기 비활성', await page.locator('.nm-modal button:has-text("Gemini 로 보내기")').isDisabled());
await page.locator('.nm-modal input[type=checkbox]').check();
await page.click('.nm-modal button:has-text("Gemini 로 보내기")'); await page.waitForSelector('.cs-req', { timeout: 8000 });
expect('실제 전송 본문에도 개인정보 없음', sent.length === 1 && !/홍길동|010-1234|hong@|테헤란/.test(sent[0]), sent[0] && sent[0].slice(-200));
expect('요구조건 4줄 표시', await page.locator('.cs-req').count() === 4);
expect('지어낸 근거(Kubernetes)는 충족이 아니라 부분 + 경고', /근거 문장을 기술서에서 찾지 못함/.test(await page.locator('.cs-req:has-text("Kubernetes")').innerText()) && await page.locator('.cs-req.is-partial:has-text("Kubernetes")').count() === 1);
const score = Number((await page.textContent('.cs-aicard .cs-score__num')).replace(/[^\d.]/g, ''));
// must: PostgreSQL met(3), Kubernetes partial(1.5) | duty met(2) | preferred partial(0.5) → 7/9 = 77.8
expect('정밀 점수 계산(77.8)', Math.abs(score - 77.8) < 0.11, String(score));
expect('필수 충족 1/2 표시', /1\/2/.test(await page.locator('.cs-aicard .cs-scores').innerText()));
await page.screenshot({ path: path.join(SHOTS, '02-ai-eval.png'), fullPage: true });
await page.locator('.cs-req:has-text("Python") button:has-text("추가")').click(); await page.waitForTimeout(300);
expect('제안 문구 추가', /Python 으로 수행/.test(await page.inputValue('.cs-ta--main')));

// ===== 4) 다듬기: diff + 새 사실 경고 =====
await page.click('.cs-aicard button:has-text("다듬기 실행")'); await page.waitForSelector('.nm-modal');
await page.locator('.nm-modal input[type=checkbox]').check(); await page.click('.nm-modal button:has-text("Gemini 로 보내기")');
await page.waitForSelector('text=사실 확인 필요', { timeout: 8000 });
const warn = await page.locator('.cs-banner--warn:has-text("사실 확인 필요")').innerText();
expect('새 숫자(40%)·용어(Kafka) 경고', /40%/.test(warn) && /kafka/i.test(warn), warn);
expect('가림 표시([이름]) 경고', /가림 표시가 남아/.test(await page.locator('.cs-aicard').nth(1).innerText()));
expect('diff 표시(+/-)', await page.locator('.cs-aicard .cs-diff__l.is-add').count() >= 1);
await page.click('button:has-text("이 결과 반영")'); await page.waitForTimeout(300);
expect('반영 후 본문 교체', /Kafka 도입/.test(await page.inputValue('.cs-ta--main')));
// 저장 시 정밀 점수 기록: 본문이 바뀌었으니 stale → 키워드 모드로 기록
await page.fill('.cs-field:has-text("제출 마감일") input', new Date(Date.now() + 5 * 864e5).toLocaleDateString('sv-SE'));
await page.click('button:has-text("💾 저장")'); await page.waitForTimeout(600);
const mode1 = await page.evaluate(() => window.appState.careerStatementVersions.filter((v) => v.version_no === 1 && v.match_score).map((v) => v.match_score.mode));
expect('평가 후 수정된 본문은 키워드 모드로 기록', mode1.includes('keyword'), mode1.join(','));
// 429 오류 메시지
mode = '429';
await page.click('.cs-aicard button:has-text("다시 평가")'); await page.waitForSelector('.nm-modal');
await page.locator('.nm-modal input[type=checkbox]').check(); await page.click('.nm-modal button:has-text("Gemini 로 보내기")');
await page.waitForSelector('.toast--error:has-text("무료 사용 한도")', { timeout: 5000 }).then(() => expect('429 한도 초과 안내 토스트', true)).catch(() => expect('429 한도 초과 안내 토스트', false));
mode = 'ok';
// 취소하면 전송 없음
const n0 = sent.length;
await page.click('.cs-aicard button:has-text("다시 평가")'); await page.waitForSelector('.nm-modal');
await page.click('.nm-modal button:has-text("취소")'); await page.waitForTimeout(300);
expect('취소하면 아무것도 전송하지 않음', sent.length === n0);

// ===== 5) 양식 문서: 읽기 실패 경고 + 삭제 문서 복구 =====
await page.evaluate(async () => {
  const s = window.appState; const d = await s.addCareerDocument({ title: '이력서 작성', template_name: 'a.docx', status: 'draft' });
  await s.addCareerDocument({ title: '제출용 양식', template_name: 'b.docx', status: 'saved' });
  window.__docId = d.id;
});
await page.click('.quick-tab[data-tab="docs"]'); await page.waitForSelector('.cd-search', { timeout: 20000 });
expect('양식 문서 2건 표시', (await page.locator('.cd-search').count()) === 1 && /이력서 작성/.test(await page.locator('body').innerText()));
// 읽기 실패 시뮬레이션: 데이터를 지우지 않고 경고
await page.evaluate(async () => {
  const s = window.appState; const orig = s.store.list.bind(s.store);
  s.store.list = (t, o) => (t === 'career_documents' ? Promise.reject(new Error('timeout')) : orig(t, o));
  await s.refreshAll(); window.__restoreList = () => { s.store.list = orig; };
});
await page.waitForTimeout(500);
const kept = await page.evaluate(() => window.appState.careerDocuments.length);
expect('읽기 실패해도 기존 문서 2건을 비우지 않음', kept === 2, String(kept));
expect('실패 경고 배너', /목록을 불러오지 못했습니다/.test(await page.locator('body').innerText()));
await page.evaluate(() => window.__restoreList());
await page.locator('button:has-text("다시 불러오기")').first().click().catch(() => {}); await page.waitForTimeout(600);
// 삭제 → 복구
await page.evaluate(async () => { await window.appState.deleteCareerDocuments([window.__docId]); });
await page.waitForTimeout(400);
expect('삭제 후 1건', await page.evaluate(() => window.appState.careerDocuments.length) === 1);
await page.click('button:has-text("🗑 삭제한 문서 복구")'); await page.waitForSelector('.nm-modal:has-text("삭제한 양식 문서")');
expect('복구 목록에 삭제한 문서', /이력서 작성/.test(await page.locator('.nm-modal').innerText()));
await page.click('.nm-modal button:has-text("복구")'); await page.waitForTimeout(700);
expect('복구 후 2건', await page.evaluate(() => window.appState.careerDocuments.length) === 2);
await page.evaluate(() => document.querySelectorAll('.nm-modal-backdrop').forEach((n) => n.remove()));
// 지원 건 삭제 → 복구
await page.click('.quick-tab[data-tab="statement"]'); await page.waitForSelector('.cs-seg').catch(() => {});
if (await page.locator('button:has-text("← 목록")').count()) await page.click('button:has-text("← 목록")');
await page.click('button:has-text("📋 지원 현황")'); await page.waitForSelector('.cs-table');
await page.locator('.cs-bulk input[type=checkbox]').first().check(); await page.click('button:has-text("선택 삭제")'); await page.waitForTimeout(600);
expect('지원 건 삭제', await page.locator('.cs-row').count() === 0);
await page.click('button:has-text("🗑 삭제한 지원 건 복구")'); await page.waitForSelector('.nm-modal:has-text("삭제한 지원 건")');
await page.click('.nm-modal button:has-text("복구")'); await page.waitForTimeout(700);
await page.evaluate(() => document.querySelectorAll('.nm-modal-backdrop').forEach((n) => n.remove()));
expect('지원 건 복구됨', await page.locator('.cs-row:has-text("다음㈜")').count() === 1);
expect('콘솔/페이지 오류 없음', errors.length === 0, errors.join('\n'));
await browser.close(); server.close && server.close();
console.log(fails ? `\n${fails} FAILED` : '\nALL OK'); process.exit(fails ? 1 : 0);
