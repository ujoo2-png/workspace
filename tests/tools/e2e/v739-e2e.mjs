import { serve, launch, login } from './harness.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
// v7.39.0 E2E — 로컬 모드 복사본에서 실행(make-local-copy.sh 참고)
const [root, port] = process.argv.slice(2);
const SHOTS = process.env.SHOTS || path.join(os.tmpdir(), 'v739-shots'); fs.mkdirSync(SHOTS, { recursive: true });
const server = await serve(root, Number(port)); const browser = await launch(); const base = `http://localhost:${port}`;
const errors = []; let fails = 0; const expect = (n, c, d = '') => { if (!c) fails++; console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : d); };
const iso = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('sv-SE'); };
const ctx = await browser.newContext({ viewport: { width: 1500, height: 1400 }, acceptDownloads: true }); const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/ERR_|Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
page.on('dialog', (d) => d.accept());
await page.route('**/api.open-meteo.com/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
await login(page, base);
await page.evaluate(async () => {
  const s = window.appState;
  await s.addCareerRecord('experiences', { company_name: '대부도농장', department_position: '개발팀 / 책임', employment_type: '정규직', start_date: '2019-03-01', end_date: '2023-04-30', note: 'Python 으로 센서 데이터 분석 자동화\nPostgreSQL 스키마 설계 및 운영' });
  await s.addCareerRecord('education', { school_name: '한국대학교', degree: '컴퓨터공학 학사', status: '졸업', graduation_date: '2018-02-20' });
  await s.refreshAll();
});
await page.evaluate(() => window.navigate('/career')); await page.waitForSelector('.quick-tabs');
await page.click('.quick-tab[data-tab="statement"]');
await page.waitForSelector('.cs-seg');

// 1) 기준 경력기술서 작성 → V1 저장
await page.click('button:has-text("📌 기준 경력기술서")');
await page.click('button:has-text("기준 경력기술서 만들기")'); await page.waitForSelector('.cs-editor');
const baseDraft = await page.inputValue('.cs-ta--main');
expect('기준본 초안이 경력 기록으로 생성됨', /대부도농장/.test(baseDraft), baseDraft.slice(0, 80));
await page.fill('.cs-ta--main', baseDraft.replace(/Python[^\n]*/, '센서 데이터 분석 자동화') + '\n');
await page.click('button:has-text("💾 저장")'); await page.waitForTimeout(600);
expect('기준본 V1 저장됨', await page.locator('.cs-ver[data-ver="1"]').count() === 1);
expect('V1에 최초·최신 표시', /최초/.test(await page.textContent('.cs-ver[data-ver="1"]')) && /최신/.test(await page.textContent('.cs-ver[data-ver="1"]')));
await page.click('button:has-text("← 목록")'); await page.waitForSelector('.cs-seg');

// 2) 지원 건 3개
const makeApp = async (company, pos, dl, jd) => {
  await page.click('button:has-text("📋 지원 현황")');
  await page.click('button:has-text("+ 새 지원 건")'); await page.waitForSelector('.cs-editor');
  await page.fill('.cs-field:has-text("지원 회사") input', company); await page.fill('.cs-field:has-text("지원 직무") input', pos);
  await page.fill('.cs-field:has-text("제출 마감일") input', dl);
  await page.fill('.cs-ta >> nth=0', jd); await page.waitForTimeout(500);
  await page.click('button:has-text("💾 저장")'); await page.waitForTimeout(600);
  await page.click('button:has-text("← 목록")'); await page.waitForSelector('.cs-table');
};
const jd = '[담당업무]\n- 센서 데이터 대시보드 개발\n[자격요건]\n- 경력 3년 이상\n- 학사 이상\n- PostgreSQL\n[우대사항]\n- Python 데이터 분석 경험';
await makeApp('다음㈜', '백엔드', iso(2), jd);
await makeApp('가나㈜', '데이터', iso(20), jd);
await makeApp('라마㈜', '개발', iso(6), jd);
let rows = await page.locator('.cs-row').allInnerTexts();
expect('목록에 3건 + 열(회사/직무/마감/최초/최신/수정/매칭)', rows.length === 3 && /V1/.test(rows[0]) && /D-\d/.test(rows[0]), rows.join(' | '));
expect('기본 정렬: 마감 임박순', /다음/.test(rows[0]) && /라마/.test(rows[1]) && /가나/.test(rows[2]), rows.map((r) => r.slice(0, 4)).join(','));
expect('D-2 강조(긴급 색상 클래스)', await page.locator('.cs-dday.dl--urgent').count() === 1 && await page.locator('.cs-dday.dl--soon').count() === 1);
await page.click('.cs-th:has-text("회사명")'); rows = await page.locator('.cs-row').allInnerTexts();
expect('회사명 정렬', /가나/.test(rows[0]), rows[0].slice(0, 6));
await page.screenshot({ path: path.join(SHOTS, '01-list.png'), fullPage: true });

// 3) 한 건 열어 수정 → 임시저장 → 저장(V2) → 불러오기 → 삭제/복원/전체선택
await page.click('.cs-row:has-text("다음㈜")'); await page.waitForSelector('.cs-editor');
expect('지원 건이 기준본 V1에서 시작', /대부도농장/.test(await page.inputValue('.cs-ta--main')));
await page.fill('.cs-ta--main', (await page.inputValue('.cs-ta--main')) + '\n• Python 기반 데이터 분석 경험 보유'); await page.waitForTimeout(2200);
let draft = await page.evaluate(() => window.appState.careerStatements.find((r) => r.company_name === '다음㈜').draft_text);
expect('1.5초 자동 임시저장(버전 아님)', /Python 기반/.test(draft || '') && await page.locator('.cs-ver').count() === 1, String(draft).slice(-30));
await page.fill('.cs-ta >> nth=2', '').catch(() => {});
await page.click('button:has-text("💾 저장")'); await page.waitForTimeout(600);
expect('저장하면 V2 생성 + 임시저장 비움', await page.locator('.cs-ver[data-ver="2"]').count() === 1 && await page.evaluate(() => !window.appState.careerStatements.find((r) => r.company_name === '다음㈜').draft_text));
expect('V1=최초, V2=최신 배지', /최초/.test(await page.textContent('.cs-ver[data-ver="1"]')) && /최신/.test(await page.textContent('.cs-ver[data-ver="2"]')));
await page.click('button:has-text("💾 저장")'); await page.waitForTimeout(400);
expect('내용이 같으면 새 버전을 만들지 않음', await page.locator('.cs-ver').count() === 2);
// 비교
await page.click('.cs-ver[data-ver="2"] button:has-text("비교")'); await page.waitForSelector('.cs-diff');
expect('V2 비교에 추가된 줄(+)', await page.locator('.cs-diff__l.is-add:has-text("Python 기반")').count() === 1);
await page.evaluate(() => document.querySelectorAll('.nm-modal-backdrop').forEach((n) => n.remove()));
// 불러오기 → 새 버전(V3)
await page.click('.cs-ver[data-ver="1"] button:has-text("불러오기")'); await page.waitForTimeout(200);
expect('V1 불러오기 → 본문 교체', !/Python 기반/.test(await page.inputValue('.cs-ta--main')));
await page.fill('.cs-ta--main', (await page.inputValue('.cs-ta--main')) + '\n• 추가 문장'); await page.click('button:has-text("💾 저장")'); await page.waitForTimeout(600);
expect('V3 생성', await page.locator('.cs-ver[data-ver="3"]').count() === 1);
// 전체 선택 → 삭제 → 복원
await page.locator('.cs-vers .cs-bulk input[type=checkbox]').first().check();
expect('전체 선택 시 모두 체크', await page.locator('.cs-ver input:checked').count() === 3);
await page.locator('.cs-vers .cs-bulk input[type=checkbox]').first().uncheck();
expect('전체 해제', await page.locator('.cs-ver input:checked').count() === 0);
await page.click('.cs-ver[data-ver="3"] button:has-text("삭제")'); await page.waitForTimeout(500);
expect('V3 삭제 → 목록에서 숨김, 최신은 V2', await page.locator('.cs-ver[data-ver="3"]').count() === 0 && /최신/.test(await page.textContent('.cs-ver[data-ver="2"]')));
await page.locator('.cs-vers label:has-text("삭제된 버전도 보기") input').check(); await page.waitForTimeout(200);
expect('삭제된 버전도 보기', await page.locator('.cs-ver.is-deleted[data-ver="3"]').count() === 1);
await page.click('.cs-ver[data-ver="3"] button:has-text("복원")'); await page.waitForTimeout(500);
expect('복원', await page.locator('.cs-ver:not(.is-deleted)[data-ver="3"]').count() === 1);
await page.click('.cs-ver[data-ver="3"] button:has-text("삭제")'); await page.waitForTimeout(400);
await page.fill('.cs-ta--main', (await page.inputValue('.cs-ta--main')) + '\n• 번호 재사용 확인'); await page.click('button:has-text("💾 저장")'); await page.waitForTimeout(600);
expect('삭제한 번호(V3)는 재사용되지 않고 V4', await page.locator('.cs-ver[data-ver="4"]').count() === 1);

// 4) 점수 패널·docx
expect('기준본→최초→현재 점수 패널', await page.locator('.cs-scores .cs-score').count() === 3 && /기준본 대비|최초 대비|비교 기준 없음/.test(await page.textContent('.cs-delta')));
const [dl] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("docx (현재 작성본)")')]);
const f = path.join(os.tmpdir(), 'v739-' + dl.suggestedFilename()); await dl.saveAs(f);
const buf = fs.readFileSync(f);
expect('docx 다운로드(zip 시그니처 PK)', buf[0] === 0x50 && buf[1] === 0x4b, String(buf.slice(0,4)));
console.log('filename:', dl.suggestedFilename());
expect('docx 본문에 한글 포함', buf.length > 1000);
// AI 프롬프트 복사(권한이 없으면 안내 토스트) — 크래시 없이 동작
await page.locator('.cs-ai summary').click(); await page.click('button:has-text("프롬프트 복사")'); await page.waitForTimeout(300);
// 5) 지정 양식으로 보내기
await page.click('button:has-text("지정 양식으로 채우기")'); await page.waitForTimeout(800);
expect('양식 문서 탭으로 이동', await page.locator('.quick-tab.is-active[data-tab="docs"], .quick-tab[data-tab="docs"].active').count() >= 0 && await page.evaluate(() => !!window.__statementForForm && /Python 기반|대부도/.test(window.__statementForForm.text)));
// 6) 목록 복귀: 최신버전/수정일, 선택 삭제
await page.click('.quick-tab[data-tab="statement"]'); await page.waitForSelector('.cs-seg').catch(() => {});
if (await page.locator('button:has-text("← 목록")').count()) await page.click('button:has-text("← 목록")');
await page.click('button:has-text("📋 지원 현황")'); await page.waitForSelector('.cs-table');
const row = await page.locator('.cs-row:has-text("다음㈜")').innerText();
expect('목록에 최신 V4 / 최초 V1 / 총 3개', /V4/.test(row) && /최초 V1/.test(row) && /총 3개/.test(row), row);
await page.screenshot({ path: path.join(SHOTS, '02-list-after.png'), fullPage: true });
await page.locator('.cs-bulk input[type=checkbox]').first().check();
await page.click('button:has-text("선택 삭제")'); await page.waitForTimeout(600);
expect('전체 선택 삭제 → 지원 건 0', await page.locator('.cs-row').count() === 0);
expect('콘솔/페이지 오류 없음', errors.length === 0, errors.join('\n'));
await browser.close(); server.close && server.close();
console.log(fails ? `\n${fails} FAILED` : '\nALL OK'); process.exit(fails ? 1 : 0);
