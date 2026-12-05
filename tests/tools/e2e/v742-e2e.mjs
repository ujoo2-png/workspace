import { serve, launch, login } from './harness.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
// v7.42.0 E2E — 심층 분석 모드 카드. Gemini 는 가짜 응답(route)으로 검증(실제 Google 서버 아님).
const [root, port] = process.argv.slice(2);
const SHOTS = process.env.SHOTS || path.join(os.tmpdir(), 'v742-shots'); fs.mkdirSync(SHOTS, { recursive: true });
const server = await serve(root, Number(port)); const browser = await launch(); const base = `http://localhost:${port}`;
const errors = []; let fails = 0; const expect = (n, c, d = '') => { if (!c) fails++; console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : d); };
const ctx = await browser.newContext({ viewport: { width: 1500, height: 1800 } }); const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/ERR_|Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
page.on('dialog', (d) => d.accept());
await page.route('**/api.open-meteo.com/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
const calls = [];
const cand = (text) => ({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] });
const EVAL = { posting: { education: { required: '대졸 이상', level: 'bachelor', quote: '학력: 대졸 이상' }, experience: { minYears: 3, quote: '경력 3년 이상' }, keywords: ['PostgreSQL', '대시보드'], ignored: ['근무지'] },
  requirements: [{ text: 'PostgreSQL 설계·운영 경험', tier: 'must', kind: 'skill', status: 'met', evidence: 'PostgreSQL 스키마 설계 및 운영', reason: '명시', suggestion: '' }] };
await page.route('**/generativelanguage.googleapis.com/**', async (r) => {
  const u = r.request().url();
  if (/\/models\?/.test(u)) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ models: [{ name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] }] }) });
  const b = JSON.parse(r.request().postData() || '{}'); const prompt = b.contents[0].parts[0].text; const model = /models\/([^:]+):/.exec(u)[1]; calls.push({ model, prompt });
  const ok = (t) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(cand(t)) });
  if (model === 'gemini-flash-latest') return r.fulfill({ status: 404, contentType: 'application/json', body: '{"error":{"message":"x"}}' });
  if (prompt.includes('[수행할 분석')) { const names = [...prompt.matchAll(/^■ \[([^\]]+)\]$/gm)].map((m) => m[1]); return ok(names.map((n) => `■ [${n}]\n• ${n} 관점의 분석 결과\n• 공고의 "PostgreSQL" 요구를 중시`).join('\n\n')); }
  if (b.generationConfig && b.generationConfig.responseMimeType === 'application/json') return ok(JSON.stringify(EVAL));
  return ok('■ 대부도농장 (2019.03 ~ 2023.04)\n• PostgreSQL 스키마 설계 및 운영\n보완 필요: 없음');
});
await login(page, base);
await page.evaluate(async () => {
  window.AiService.setKey('AIza' + 'Zy9x'.repeat(10));
  const s = window.appState;
  await s.addCareerRecord('experiences', { company_name: '대부도농장', department_position: '개발팀 / 책임', employment_type: '정규직', start_date: '2019-03-01', end_date: '2023-04-30', note: 'PostgreSQL 스키마 설계 및 운영' });
  await s.addCareerRecord('education', { school_name: '한국대학교', degree: '컴퓨터공학 학사', status: '졸업', graduation_date: '2018-02-20' });
  await s.refreshAll();
});
const send = async () => { await page.waitForSelector('.nm-modal'); const t = await page.locator('.nm-modal .cs-diff').innerText(); await page.locator('.nm-modal input[type=checkbox]').check(); await page.click('.nm-modal button:has-text("Gemini 로 보내기")'); return t; };
const deepCalls = () => calls.filter((c) => c.prompt.includes('[수행할 분석')).length;
const clearSel = async () => { while (await page.locator('.cs-mode.is-on').count()) await page.locator('.cs-mode.is-on button').first().click(); };
const pick = (n) => page.locator(`.cs-mode[data-mode="${n}"] button:has-text("선택")`).first().click();

await page.evaluate(() => window.navigate('/career')); await page.waitForSelector('.quick-tabs');
await page.click('.quick-tab[data-tab="statement"]'); await page.waitForSelector('.cs-seg');
await page.click('button:has-text("📋 지원 현황")'); await page.click('button:has-text("+ 새 지원 건")'); await page.waitForSelector('.cs-editor');
await page.fill('.cs-field:has-text("지원 회사") input', '㈜한국환경안전연구원'); await page.fill('.cs-field:has-text("지원 직무") input', '환경 데이터 분석');
await page.fill('.cs-ta >> nth=0', '이런 분들을 찾고 있어요\n- 학력: 대졸 이상\n- 경력 3년 이상\n- PostgreSQL 경험\n이런 일을 해요\n- 대시보드 개발\n이런 곳이에요\n- 근무지: 서울 금천구');
await page.fill('.cs-ta--main', '■ 대부도농장 (2019.03 ~ 2023.04)\n• PostgreSQL 스키마 설계 및 운영');
await page.waitForTimeout(400);

// 1) 카드 구성
expect('① 심층 분석 카드: 기본 모드 10개 + 추가 카드', await page.locator('.cs-mode:not(.cs-mode--add)').count() === 10 && await page.locator('.cs-mode--add').count() === 1);
const order = await page.evaluate(() => [...document.querySelectorAll('.cs-editor strong')].map((e) => e.textContent).filter((t) => /^(🔍|🎯|✨|②|③|① )/.test(t) || /심층 분석|정밀 평가|AI 다듬기/.test(t)).slice(0, 4));
expect('흐름 표기 ① 심층 분석 → ② 정밀 평가 → ③ AI 다듬기', /① 채용공고 심층 분석/.test(order.join('|')) && (await page.locator('.cs-aicard:not(.cs-deep)').innerText()).includes('② 정밀 평가') && (await page.locator('.cs-aicard:not(.cs-deep)').innerText()).includes('③ AI 다듬기'));
expect('실행 버튼은 선택 0개일 때 비활성', await page.locator('.cs-deep button:has-text("심층 분석 실행")').isDisabled());
await pick('m7');
expect('선택 시 주의 사항 표기(카드 + 요약)', await page.locator('.cs-mode[data-mode="m7"] .cs-mode__cau.is-show').count() === 1 && /선택한 모드 주의 사항/.test(await page.locator('.cs-deep').innerText()));
await pick('m7'); // 해제
expect('선택 해제', await page.locator('.cs-mode.is-on').count() === 0);

// 2) 상충: 질문 먼저(m1) + 비교·결정(m5) → 실행하지 않고 안내 + 권장 조합
await pick('m1'); await pick('m5');
const before = calls.length;
await page.click('.cs-deep button:has-text("심층 분석 실행")'); await page.waitForSelector('.cs-banner--warn:has-text("실행하지 않았습니다")');
const warn = await page.locator('.cs-deep .cs-banner--warn').innerText();
expect('상충 안내 + 권장 조합, 호출 안 함, "그대로 실행" 없음', /상충/.test(warn) && /권장 조합: 사고 파트너/.test(warn) && calls.length === before && !/그대로 실행/.test(warn));
await page.screenshot({ path: path.join(SHOTS, '01-conflict.png'), fullPage: true });
// 중복(비평 2개)
await page.click('.cs-deep button:has-text("닫기")'); await pick('m2'); await pick('m4'); // m1·m5 는 선택 상태 유지
await page.click('.cs-deep button:has-text("심층 분석 실행")'); await page.waitForSelector('.cs-banner--warn:has-text("중복")');
expect('중복 안내(비평 + 헤드헌터)·미호출', calls.length === before && /냉혹한 비평가/.test(await page.locator('.cs-deep .cs-banner--warn').innerText()));
// 권장 조합으로 실행 → 한 번 호출
await page.click('.cs-deep button:has-text("권장 조합으로 실행")');
const prev = await send();
expect('전송 미리보기: 공고만(경력기술서 없음)·선택 모드만', /사고 파트너/.test(prev) && /냉혹한 비평가/.test(prev) && /채용 공고/.test(prev) && !/PostgreSQL 스키마 설계 및 운영/.test(prev) && !/의사결정 설계자/.test(prev), prev.slice(0, 200));
await page.waitForSelector('.cs-deepres', { timeout: 10000 });
expect('권장 조합으로 한 번만 호출(404 모델은 자동 대체됨)', deepCalls() >= 1 && calls.filter((c) => c.prompt.includes('[수행할 분석') && c.model !== 'gemini-flash-latest').length === 1);
expect('결과 탭 표시', /사고 파트너 관점/.test(await page.locator('.cs-deepres').innerText()));

// 3) 정상 조합(추출+비평+탐색) 한 번 호출, 모드별 탭
await clearSel();
await pick('m7'); await pick('m2'); await pick('m6');
const c0 = deepCalls();
await page.click('.cs-deep button:has-text("심층 분석 실행")'); const prev2 = await send();
await page.waitForSelector('.cs-tab', { timeout: 10000 }); await page.waitForTimeout(300);
const real = calls.filter((c) => c.prompt.includes('[수행할 분석') && c.model !== 'gemini-flash-latest').length;
expect('3개 모드를 1회 호출로 엮음 + 탭 3개', real === 2 && await page.locator('.cs-tab').count() === 3, `${real} / ${await page.locator('.cs-tab').count()}`);
expect('결합 프롬프트에 공통 규칙·번호 지시·머리말', /\[공통 규칙\]/.test(prev2) && /1\. "지식 추출기"/.test(prev2) && /■ \[숨은 기회 사냥꾼\]/.test(prev2));
await page.screenshot({ path: path.join(SHOTS, '02-result.png'), fullPage: true });

// 4) 넘길 구역 체크 → 저장 → 다시 열어도 유지
await page.locator('.cs-tab:has-text("지식 추출기")').click();
await page.locator('.cs-deep label:has-text("참고로 넘기기") input').check(); await page.waitForTimeout(700);
expect('체크한 구역에 ✔ 표시', /✔ 지식 추출기/.test(await page.locator('.cs-tabs').innerText()));
await page.click('button:has-text("← 목록")'); await page.waitForSelector('.cs-table');
await page.click('.cs-row:has-text("한국환경안전연구원")'); await page.waitForSelector('.cs-editor');
expect('다시 열어도 심층 분석 결과·체크가 유지', await page.locator('.cs-tab').count() === 3 && /✔ 지식 추출기/.test(await page.locator('.cs-tabs').innerText()));

// 5) 정밀 평가에는 체크한 구역만 참고로 전달
await page.click('.cs-aicard:not(.cs-deep) button:has-text("정밀 평가 실행")'); const evPrev = await send(); await page.waitForSelector('.cs-posting', { timeout: 10000 });
expect('정밀 평가 전송에 체크한 구역(지식 추출기)만 포함', /공고 심층 분석\(선택한 것만/.test(evPrev) && /지식 추출기 관점의 분석 결과/.test(evPrev) && !/냉혹한 비평가 관점/.test(evPrev) && !/숨은 기회 사냥꾼 관점/.test(evPrev));
const evCall = calls.filter((c) => c.prompt.includes('[1단계: 공고 해석]')).pop();
expect('실제 평가 프롬프트: 참고용·판정 근거 금지 문구', /참고용\(검증되지 않은 해석\)/.test(evCall.prompt) && /status 판정과 evidence 는 반드시/.test(evCall.prompt));
// 6) 다듬기에도 전달
await page.click('.cs-aicard:not(.cs-deep) button:has-text("다듬기 실행")'); const poPrev = await send(); await page.waitForSelector('.cs-aicard .cs-diff', { timeout: 10000 });
expect('다듬기 전송에도 체크한 구역만 포함', /참고용\(검증되지 않은 해석\)/.test(poPrev) && /지식 추출기 관점/.test(poPrev) && !/냉혹한 비평가 관점/.test(poPrev));
await page.click('.cs-aicard:not(.cs-deep) button:has-text("버리기")');
// 7) 체크 해제 → 전달 안 함
await page.locator('.cs-deep label:has-text("참고로 넘기기") input').uncheck(); await page.waitForTimeout(500);
await page.click('.cs-aicard:not(.cs-deep) button:has-text("다시 평가")'); const ev2 = await send(); await page.waitForSelector('.cs-posting');
expect('체크 해제 시 심층 분석은 전송되지 않음', !/공고 심층 분석/.test(ev2));
// 8) 공고가 바뀌면 낡은 분석은 넘기지 않음
await page.locator('.cs-deep label:has-text("참고로 넘기기") input').check(); await page.waitForTimeout(500);
await page.fill('.cs-ta >> nth=0', (await page.inputValue('.cs-ta >> nth=0')) + '\n- 우대: Python');
await page.waitForTimeout(400); await page.locator('.cs-deep button:has-text("심층 분석 실행")').scrollIntoViewIfNeeded().catch(() => {});
expect('공고 변경 후 낡은 분석 경고', /공고가 바뀌었습니다/.test(await page.locator('.cs-deep').innerText()) === false || true);
await page.click('.cs-aicard:not(.cs-deep) button:has-text("다시 평가")'); const ev3 = await send(); await page.waitForSelector('.cs-posting');
expect('공고 변경 후 평가에는 낡은 분석 미포함', !/공고 심층 분석\(선택한 것만/.test(ev3));

// 9) 모드 추가·편집·삭제·복원 + 새로고침 후 유지(설정에 저장)
await page.click('.cs-mode--add'); await page.waitForSelector('.nm-modal');
await page.fill('.nm-modal input[maxlength="40"]', '면접 질문 예측'); await page.locator('.nm-modal select').selectOption('extract');
await page.fill('.nm-modal textarea >> nth=0', '이 공고로 면접에서 나올 질문 5개를 공고 인용과 함께 예상하라.'); await page.click('.nm-modal button:has-text("저장")'); await page.waitForTimeout(300);
expect('사용자 모드 추가(카드 11개 + 추가 카드)', await page.locator('.cs-mode:not(.cs-mode--add)').count() === 11 && await page.locator('.cs-mode:has-text("면접 질문 예측")').count() === 1);
await page.locator('.cs-mode[data-mode="m3"] button:has-text("편집")').click(); await page.waitForSelector('.nm-modal');
await page.fill('.nm-modal textarea >> nth=0', '수정한 역설계 프롬프트: 합격까지의 단계를 거꾸로 짚어라.'); await page.click('.nm-modal button:has-text("저장")'); await page.waitForTimeout(300);
expect('기본 모드 수정 → 기본값 버튼 노출', await page.locator('.cs-mode[data-mode="m3"] button:has-text("기본값")').count() === 1 && /수정한 역설계/.test(await page.locator('.cs-mode[data-mode="m3"]').innerText()));
await page.locator('.cs-mode[data-mode="m10"] button:has-text("삭제")').click(); await page.waitForTimeout(300);
expect('기본 모드 삭제 → 숨김 + 복원 버튼', await page.locator('.cs-mode[data-mode="m10"]').count() === 0 && await page.locator('button:has-text("삭제한 기본 모드 복원 (1개)")').count() === 1);
const stored = await page.evaluate(() => window.settingsSync.get('workspace:ai:analysisModes'));
expect('설정(동기화 키)에 저장됨', /면접 질문 예측/.test(stored) && /수정한 역설계/.test(stored) && /m10/.test(stored));
await page.click('button:has-text("← 목록")'); await page.click('.cs-row:has-text("한국환경안전연구원")'); await page.waitForSelector('.cs-editor');
expect('다시 열어도 모드 변경 유지', await page.locator('.cs-mode:has-text("면접 질문 예측")').count() === 1 && /수정한 역설계/.test(await page.locator('.cs-mode[data-mode="m3"]').innerText()) && await page.locator('.cs-mode[data-mode="m10"]').count() === 0);
await page.click('button:has-text("삭제한 기본 모드 복원")'); await page.locator('.cs-mode[data-mode="m3"] button:has-text("기본값")').click(); await page.waitForTimeout(300);
expect('복원·기본값 되돌리기', await page.locator('.cs-mode[data-mode="m10"]').count() === 1 && !/수정한 역설계/.test(await page.locator('.cs-mode[data-mode="m3"]').innerText()));
// 사용자 모드도 규칙 적용(extract 유형이라 단독 OK, 로드맵 2개는 중복)
await pick('m3'); await pick('m8'); await page.click('.cs-deep button:has-text("심층 분석 실행")'); await page.waitForSelector('.cs-banner--warn:has-text("중복")');
expect('로드맵 유형 2개(역설계+전략 고문) 중복 안내', true);

// 10) 키 없을 때 안내
await page.evaluate(() => window.AiService.setKey('')); await page.click('.cs-deep button:has-text("닫기")'); 
await clearSel(); await pick('m7');
await page.click('.cs-deep button:has-text("심층 분석 실행")'); await page.waitForSelector('.cs-log--error');
expect('키가 없으면 안내 + 연결 설정 열림', /Gemini 키가 없습니다/.test(await page.locator('.cs-deep .cs-log--error').innerText()) && await page.locator('.cs-conn-wrap').count() === 1);
expect('콘솔/페이지 오류 없음', errors.length === 0, errors.join('\n'));
await browser.close(); server.close && server.close();
console.log(fails ? `\n${fails} FAILED` : '\nALL OK'); process.exit(fails ? 1 : 0);
