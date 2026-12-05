// 이력/경력 › 📝 경력기술서 (v7.39.0)
//  · 📌 기준 경력기술서(내 경력 탭 기록이 원천) 1개 + 📋 지원 건(회사별) 여러 개를 동시에 관리한다.
//  · 저장할 때마다 불변 버전(V1, V2 …)이 쌓이고, 최초/최신 버전을 목록에서 바로 보며, 버전은 불러와 고치거나(=새 버전) 삭제(복원 가능)한다.
//  · 임시저장은 버전이 아니라 문서의 "작성 중 한 칸"(덮어쓰기). 입력 후 1.5초 뒤 자동 임시저장.
//  · 채용 공고를 붙여넣으면 기준본 대비 매칭도를 계산하고 보완 문구를 제안한다(브라우저 안 규칙 계산, 외부 전송 없음).
//  · AI 다듬기: 프롬프트를 만들어 주면 Claude(구독)에 붙여넣고, 답을 다시 붙여넣어 반영한다(개인정보를 앱이 외부로 보내지 않는다).
//  · 출력: 현재 작성본/선택 버전 → .docx, 지정 양식(양식 문서 탭)으로 보내 항목별로 채우기.
(function () {
  const { appState, el, toast, confirmDialog, openModal, todayISO } = window;
  const SL = window.StatementLogic; const SV = window.StatementVersions; const CL = window.CareerLogic;

  let view = 'list';        // 'list' | 'editor'
  let tabSel = 'apps';      // 'apps' | 'base'
  let sortKey = 'deadline'; let sortDir = 'asc';
  const listSel = new Set(); // 지원 현황 선택
  const verSel = new Set();  // 버전 선택
  let showDeleted = false;
  let ed = null;
  let host = null;
  let autoTimer = null;

  const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString('sv-SE') : '-');
  const fmtTime = (iso) => (iso ? new Date(iso).toLocaleString('sv-SE').slice(0, 16) : '-');
  const stmts = () => (appState.careerStatements || []).filter((r) => !r.deleted_at);
  const versionsOf = (id) => (appState.careerStatementVersions || []).filter((v) => v.statement_id === id);
  const baseStmt = () => stmts().filter((r) => r.kind === 'base').sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')))[0] || null;
  const baseLatest = () => { const b = baseStmt(); return b ? SV.firstLatest(versionsOf(b.id)).latest : null; };
  const isEditing = () => view === 'editor';
  window.__csEditing = isEditing;

  function evidence() {
    const c = appState.career || {};
    const lines = [];
    const push = (source, ...parts) => { const t = parts.filter(Boolean).join('\n'); if (t.trim()) lines.push({ source, text: t }); };
    (c.experiences || []).forEach((r) => push(`경력 · ${r.company_name}`, r.department_position, r.note));
    (c.trainings || []).forEach((r) => push(`교육 · ${r.training_name}`, r.training_name, r.institution, r.note));
    (c.certifications || []).forEach((r) => push(`자격 · ${r.cert_name}`, r.cert_name, r.issuing_org, r.note));
    (c.education || []).forEach((r) => push(`학력 · ${r.school_name}`, r.school_name, r.degree, r.note));
    (c.awards || []).forEach((r) => push('포상', ...Object.values(r).filter((v) => typeof v === 'string' && v.length < 300 && !/^[0-9a-f-]{20,}$/i.test(v) && !/^\d{4}-\d{2}-\d{2}/.test(v))));
    (c.memberships || []).forEach((r) => push(`단체 · ${r.org_name}`, r.org_name, r.role, r.note));
    return lines;
  }
  const eduMax = () => Math.max(0, ...((appState.career && appState.career.education) || []).filter((r) => !/재학|휴학|중퇴/.test(r.status || '')).map((r) => SL.eduRank(`${r.degree || ''} ${r.school_name || ''}`)));
  const months = () => CL.totalExperience(((appState.career && appState.career.experiences) || []), todayISO()).months;
  const careerRows = () => { const c = appState.career || {}; return [].concat(c.experiences || [], c.education || [], c.certifications || [], c.trainings || [], c.awards || [], c.memberships || []); };
  const fmt1 = (n) => (n == null ? '-' : Number(n).toFixed(1));
  const tone = (n) => (n >= 75 ? 'good' : n >= 50 ? 'mid' : 'low');
  const scoreOf = (jdText, text) => SL.scoreMatch(SL.analyzeJd(jdText), { statementText: text, evidenceText: evidence().map((e) => e.text).join('\n'), months: months(), eduMax: eduMax() });

  function compute() {
    const jd = SL.analyzeJd(ed.jd);
    const ev = evidence();
    const base = { evidenceText: ev.map((e) => e.text).join('\n'), months: months(), eduMax: eduMax() };
    const res = SL.scoreMatch(jd, { statementText: ed.text, ...base });
    const bl = ed.kind === 'application' ? baseLatest() : null;
    const baseRes = bl && ed.jd.trim() ? SL.scoreMatch(jd, { statementText: bl.body, ...base }) : null;
    return { jd, res, ev, sug: SL.suggest(res, { evidenceLines: ev, statementText: ed.text }), baseRes };
  }



  // ---------------- v7.40.0: 목록 읽기 실패 안내 · 삭제한 항목 복구(양식 문서와 공용) ----------------
  window.careerLoadBanner = function careerLoadBanner(tables) {
    const f = appState.loadFailures || {}; const bad = tables.filter((t) => f[t]);
    if (!bad.length) return null;
    return el('div', { class: 'cs-banner cs-banner--warn', style: 'display:block' }, [
      el('strong', {}, '⚠️ 목록을 불러오지 못했습니다. '), '데이터가 지워진 것이 아니라 읽기에 실패한 상태일 수 있습니다(저장은 하지 마시고 먼저 다시 불러오세요). ',
      el('code', {}, bad.map((t) => `${t}: ${f[t]}`).join(' / ')), ' ',
      el('button', { class: 'nm-btn', onclick: async () => { try { await appState.refreshAll(); } catch (e) { toast(e.message || '다시 불러오지 못했습니다.', 'error'); } if (!(appState.loadFailures || {})[bad[0]]) toast('다시 불러왔어요.', 'success'); } }, '다시 불러오기'),
    ]);
  };
  window.openTrashModal = function openTrashModal(table, label, titleOf) {
    window.openModal({ title: `🗑 삭제한 ${label} 복구`, width: '640px', async contentBuilder(body) {
      body.append(el('div', { class: 'text-muted' }, '불러오는 중…'));
      let rows = [];
      try { rows = await appState.listDeletedRows(table); } catch (e) { body.replaceChildren(el('div', { class: 'cs-warn' }, `삭제 목록을 읽지 못했습니다: ${e.message || e}`)); return; }
      const draw = () => {
        body.replaceChildren();
        if (!rows.length) { body.append(el('div', { class: 'empty-state' }, `삭제한 ${label}이(가) 없습니다.`)); return; }
        body.append(el('p', { class: 'text-muted', style: 'font-size:12px' }, '복구하면 목록에 다시 나타납니다. 양식 문서는 삭제할 때 함께 지운 양식 원본·최종본 파일은 되돌릴 수 없어, 복구 후 양식 파일을 다시 올려야 할 수 있습니다.'));
        rows.forEach((r) => body.append(el('div', { class: 'cs-ver' }, [
          el('div', { class: 'cs-ver__main' }, [el('strong', {}, titleOf(r) || '(제목 없음)'), el('div', { class: 'text-muted', style: 'font-size:11px' }, `삭제 ${fmtTime(r.deleted_at)} · 마지막 수정 ${fmtTime(r.updated_at)}`)]),
          el('button', { class: 'nm-btn nm-btn--primary', onclick: async () => { try { await appState.restoreRows(table, [r.id]); rows = rows.filter((x) => x.id !== r.id); toast('복구했어요.', 'success'); draw(); } catch (e) { toast(e.message || '복구하지 못했습니다.', 'error'); } } }, '복구'),
        ])));
      };
      draw();
    } });
  };

  // ---------------- v7.40.0: AI(Gemini) ----------------
  const AM = window.AiMatch;
  function identity() {
    const b = appState.careerBasic || {};
    return { names: [b.name, b.name_en, b.name_hanja], phones: [b.phone], emails: [b.email], addresses: [b.address] };
  }
  /** 전송 전 확인창: 실제로 나갈 글을 보여 주고 확인해야 resolve(true). */
  function confirmSend(title, redactedText, info) {
    return new Promise((resolve) => {
      let done = false; const fin = (v) => { if (!done) { done = true; resolve(v); } };
      window.openModal({ title, width: '760px', contentBuilder(body, close) {
        const chk = el('input', { type: 'checkbox' });
        const go = el('button', { class: 'nm-btn nm-btn--primary', disabled: true, onclick: () => { fin(true); close(); } }, 'Gemini 로 보내기');
        chk.addEventListener('change', () => { go.disabled = !chk.checked; });
        body.append(
          el('p', { style: 'font-size:13px; margin:0 0 6px' }, `아래 글이 Google(Gemini 무료 티어)로 전송됩니다. 자동으로 가린 항목: ${info.total ? Object.entries(info.counts).map(([k, v]) => `${k} ${v}건`).join(', ') : '없음(가릴 항목 없음)'}`),
          el('div', { class: 'cs-diff', style: 'max-height:46vh; white-space:pre-wrap; padding:8px; border:1px solid rgba(120,120,120,.3); border-radius:8px' }, redactedText),
          el('p', { class: 'text-muted', style: 'font-size:11px' }, '무료 티어 입력은 Google 제품 개선에 쓰이고 사람이 검토할 수 있습니다. 위 글에 남아 있는 민감한 내용(회사 내부 정보 등)이 있으면 [취소] 후 지우고 다시 하세요.'),
          el('label', { class: 'cs-inline', style: 'margin:6px 0' }, [chk, ' 위 내용을 확인했고 전송에 동의합니다']),
          el('div', { class: 'row', style: 'gap:8px; justify-content:flex-end' }, [el('button', { class: 'nm-btn', onclick: () => { fin(false); close(); } }, '취소'), go]),
        );
        new MutationObserver((_, obs) => { if (!document.body.contains(body)) { fin(false); obs.disconnect(); } }).observe(document.body, { childList: true, subtree: true });
      } });
    });
  }
  function needKey() {
    if (window.AiService && window.AiService.hasKey()) return false;
    ed.aiLog = { kind: 'error', at: new Date().toISOString(), text: 'Gemini 키가 없습니다. 아래 "⚙ 연결 설정"에서 키를 저장하고 [연결 테스트]를 눌러 주세요.' };
    ed.connOpen = true; drawAi();
    return true;
  }
  const hasAi = () => !!(window.AiService && window.AiService.hasKey());
  const eduText = () => ((appState.career && appState.career.education) || []).filter((r) => !/재학|휴학|중퇴/.test(r.status || '')).map((r) => `${r.school_name || ''} ${r.degree || ''}`.trim()).filter(Boolean).join(' / ');

  /** 화면용: AI 가 판정한 항목 + 앱이 직접 판정한 하드 조건(학력·경력 연수) → 점수. 해석 카드에서 값을 고치면 이 계산만 다시 한다. */
  function aiView() {
    if (!ed.ai) return null;
    const hard = AM.hardConditions(ed.ai.posting, { eduMax: eduMax(), eduText: eduText(), months: months(), override: ed.postOverride || {} });
    const items = [...hard, ...ed.ai.llmItems];
    return { ...ed.ai, items, ...AM.scoreEval(items), hard };
  }
  const logOk = (text, r) => { ed.aiLog = { kind: 'ok', at: new Date().toISOString(), text, attempts: r && r.attempts }; };
  const logErr = (e) => { ed.aiLog = { kind: 'error', at: new Date().toISOString(), text: e.message || String(e), attempts: e.attempts }; };

  async function runAiEval() {
    if (needKey()) return;
    if (!ed.jd.trim() || !ed.text.trim()) { ed.aiLog = { kind: 'error', at: new Date().toISOString(), text: '채용 공고와 경력기술서를 모두 입력해 주세요.' }; drawAi(); return; }
    const id = identity();
    const rj = AM.redact(ed.jd, id); const rs = AM.redact(ed.text, id);
    const rr = AM.redact(deepRef(), id);
    const prompt = AM.buildEvalPrompt({ company: ed.company, position: ed.position, jdText: rj.text, statementText: rs.text, reference: rr.text });
    const counts = {}; [rj.counts, rs.counts, rr.counts].forEach((c) => Object.entries(c).forEach(([k, v]) => { counts[k] = (counts[k] || 0) + v; }));
    if (!(await confirmSend('🎯 정밀 평가 — 전송 내용 확인', `${rj.text}${rr.text ? `\n\n──── 공고 심층 분석(선택한 것만, 참고용) ────\n${rr.text}` : ''}\n\n──── 경력기술서 ────\n${rs.text}`, { counts, total: rj.total + rs.total + rr.total }))) return;
    ed.aiBusy = 'eval'; ed.aiLog = { kind: 'run', at: new Date().toISOString(), text: '모델에 요청 중… (최대 1~2분, 막힌 모델은 자동으로 건너뜁니다)', attempts: [] }; drawAi();
    try {
      const r = await window.AiService.generateRobust(prompt, { json: true, temperature: 0, onAttempt: (a, all) => { ed.aiLog = { kind: 'run', at: ed.aiLog.at, text: `시도 중: ${a.model}${a.ok ? ' ✅' : ' ❌ ' + a.status}`, attempts: all.slice() }; drawAi(); } });
      let raw; try { raw = AM.parseJson(r.text); } catch (pe) { throw Object.assign(new Error(`AI 응답을 해석하지 못했습니다(${pe.message}). 다시 실행해 주세요.${r.truncated ? ' (응답이 길이 제한에 잘렸습니다)' : ''}`), { attempts: r.attempts }); }
      const llmItems = AM.normalizeEval(raw, rs.text).filter((i) => i.kind !== 'education' || true);
      const posting = AM.normalizePosting(raw, rj.text);
      if (!llmItems.length && !posting.education.required) throw Object.assign(new Error('AI 가 요구조건을 찾지 못했습니다. 공고 원문을 더 붙여넣어 보세요.'), { attempts: r.attempts });
      ed.postOverride = {};
      ed.ai = { llmItems, posting, model: r.model, at: new Date().toISOString(), hash: AM.quickHash(ed.text + '\u0001' + ed.jd) };
      if (posting.keywords.length && !(ed.kwPicked || []).length) ed.kwPicked = posting.keywords.slice(0, 5);
      const v = aiView(); logOk(`정밀 평가 완료 — ${v.score}점 (모델 ${r.model})`, r);
    } catch (e) { logErr(e); }
    ed.aiBusy = null; drawAi();
  }

  async function runAiPolish() {
    if (needKey()) return;
    if (!ed.text.trim()) { ed.aiLog = { kind: 'error', at: new Date().toISOString(), text: '다듬을 경력기술서가 비어 있습니다.' }; drawAi(); return; }
    const id = identity(); const v = aiView();
    const gaps = v ? v.items.filter((i) => i.status !== 'met' && !i.hard).map((i) => ({ text: i.text, status: i.status })) : [];
    const evi = [];
    const prompt = AM.buildPolishPrompt({ company: ed.company, position: ed.position, jdText: ed.jd, statementText: ed.text, keywords: ed.kwPicked || [], instruction: ed.polishInstr || '', gaps, evidence: evi, reference: deepRef() });
    const rp = AM.redact(prompt, id);
    if (!(await confirmSend('✨ AI 다듬기 — 전송 내용 확인', rp.text, rp))) return;
    ed.aiBusy = 'polish'; ed.aiLog = { kind: 'run', at: new Date().toISOString(), text: '모델에 요청 중…', attempts: [] }; drawAi();
    try {
      const r = await window.AiService.generateRobust(rp.text, { temperature: 0.3, onAttempt: (a, all) => { ed.aiLog = { kind: 'run', at: ed.aiLog.at, text: `시도 중: ${a.model}${a.ok ? ' ✅' : ' ❌ ' + a.status}`, attempts: all.slice() }; drawAi(); } });
      const sp = AM.splitPolish(r.text);
      ed.polish = { body: sp.body, note: sp.note, model: r.model, truncated: r.truncated, facts: AM.newFacts(ed.text, sp.body, evidence().map((e) => e.text).join('\n')), masked: /\[(이름|전화|이메일|주소|주민번호|번호|URL)\]/.test(sp.body), kw: (ed.kwPicked || []).slice(), instr: ed.polishInstr || '' };
      logOk(`다듬기 완료 (모델 ${r.model}) — 아래 변경점을 확인하고 반영하세요.`, r);
    } catch (e) { logErr(e); } // 입력해 둔 추가 지시·키워드는 ed 에 그대로 남는다
    ed.aiBusy = null; drawAi();
  }

  async function applyPolish(saveAsVersion) {
    const pol = ed.polish; if (!pol) return;
    const n = (ed.polishRuns || 0) + 1; ed.polishRuns = n;
    ed.text = pol.body; ed.polish = null; ed.dirty = true; ed.loadedFrom = null;
    if (saveAsVersion) {
      ed.note = `AI 다듬기 ${n}회차${pol.kw.length ? ` · 강조: ${pol.kw.join(', ')}` : ''}${pol.instr.trim() ? ` · 지시: ${pol.instr.trim().slice(0, 80)}` : ''}`;
      await saveVersion(); // 새 버전(이전 버전은 그대로 남는다). saveVersion 이 화면을 다시 그린다.
    } else { scheduleAuto(); redrawEditor(); toast('반영했어요. [저장]을 누르면 새 버전이 됩니다.', 'success'); }
  }

  let aiHostRef = null; let kwRedraw = null;
  function drawAi() { if (aiHostRef && ed) aiHostRef.replaceChildren(aiCard()); }
  function redrawPanelNow() { drawAi(); }

  function logBox(g = ed.aiLog) {
    if (!g) return null;
    const rows = (g.attempts || []).map((a) => el('div', { class: `cs-probe__row ${a.ok ? 'is-ok' : 'is-bad'}` }, [el('span', {}, a.ok ? '✅' : '❌'), el('strong', {}, a.model), el('span', { class: 'text-muted' }, a.ok ? '성공' : ({ 404: '이 키에서 없는 모델', 429: '무료 한도 0/소진', 503: '서버 과부하' }[a.status] || a.msg || `오류 ${a.status}`))]));
    return el('div', { class: `cs-log cs-log--${g.kind}` }, [
      el('div', {}, [el('strong', {}, g.kind === 'error' ? '⚠️ 실패 · ' : g.kind === 'ok' ? '✔ ' : '⏳ '), g.text, el('span', { class: 'text-muted', style: 'font-size:11px; margin-left:8px' }, fmtTime(g.at).slice(11))]),
      rows.length ? el('div', { class: 'cs-probe' }, rows) : null,
      g.kind === 'error' ? el('div', { class: 'text-muted', style: 'font-size:12px' }, '입력한 공고·기술서·추가 지시·키워드는 그대로 남아 있습니다. 한도(429)·과부하(503)는 잠시 뒤 다시 실행하거나, 아래 "⚙ 연결 설정 → 연결 테스트"로 쓸 수 있는 모델을 확인하세요.') : null,
    ]);
  }

  function postingCard(v) {
    const p = v.posting; const ov = ed.postOverride || {};
    const lvl = ov.eduLevel !== undefined ? ov.eduLevel : (p.education.verified ? p.education.level : 'unknown');
    const yrs = ov.minYears !== undefined ? ov.minYears : (p.experience.verified ? p.experience.minYears : null);
    const sel = el('select', { class: 'nm-input', style: 'max-width:200px' }, Object.entries(AM.LEVEL_LABEL).map(([k, l]) => el('option', { value: k }, l)));
    sel.value = lvl; sel.addEventListener('change', () => { ed.postOverride = { ...(ed.postOverride || {}), eduLevel: sel.value }; drawAi(); });
    const yi = el('input', { class: 'nm-input', type: 'number', min: '0', max: '40', step: '1', style: 'width:80px', placeholder: '없음' }); yi.value = yrs || '';
    yi.addEventListener('change', () => { const n = Number(yi.value); ed.postOverride = { ...(ed.postOverride || {}), minYears: Number.isFinite(n) && n > 0 ? n : null }; drawAi(); });
    const quote = (q, ok) => (q ? el('div', { class: 'text-muted cs-req__ev' }, [ok ? '공고 원문: ' : '⚠️ 원문에서 이 문장을 찾지 못함(AI 가 바꿔 적었을 수 있음): ', `"${q}"`]) : null);
    const hardRows = v.hard.map((h) => el('div', { class: `cs-req is-${h.status}` }, [el('span', { class: `cs-chip ${h.status === 'met' ? 'is-hit' : h.status === 'partial' ? 'is-syn' : 'is-miss'}` }, h.status === 'met' ? '충족' : h.status === 'partial' ? '부분' : '미충족'), el('strong', {}, ` ${h.text}`), el('div', { class: 'text-muted cs-req__ev' }, `내 기록: ${h.evidence || '-'} · ${h.reason}`)]));
    return el('div', { class: 'cs-posting' }, [
      el('strong', {}, '📑 공고 해석 (틀리면 직접 고치세요 — 점수가 바로 다시 계산됩니다)'),
      el('div', { class: 'cs-grid2' }, [
        el('div', {}, [el('div', { class: 'cs-score__lab' }, '요구 학력'), sel, quote(p.education.quote, p.education.verified)]),
        el('div', {}, [el('div', { class: 'cs-score__lab' }, '요구 경력(년 이상)'), yi, quote(p.experience.quote, p.experience.verified)]),
      ]),
      hardRows.length ? el('div', { class: 'cs-reqs', style: 'margin-top:6px; max-height:none' }, hardRows) : el('div', { class: 'text-muted', style: 'font-size:12px' }, '학력·경력 연수 요건이 없거나 확인되지 않았습니다.'),
      p.ignored.length ? el('div', { class: 'text-muted', style: 'font-size:11px; margin-top:4px' }, `요구조건에서 제외한 내용: ${p.ignored.join(', ')}`) : null,
    ]);
  }

  // ---------------- v7.42.0: ① 채용공고 심층 분석(모드 카드) ----------------
  const AMo = window.AiModes; const MODES_KEY = 'workspace:ai:analysisModes';
  const readModeStore = () => { try { const ss = window.settingsSync; return AMo.parseStore(ss ? ss.get(MODES_KEY) : globalThis.localStorage && globalThis.localStorage.getItem(MODES_KEY)); } catch { return {}; } };
  const writeModeStore = (o) => { try { const v = JSON.stringify(o); const ss = window.settingsSync; if (ss) ss.set(MODES_KEY, v); else if (globalThis.localStorage) globalThis.localStorage.setItem(MODES_KEY, v); } catch { /* noop */ } };
  const modeList = () => AMo.resolveModes(readModeStore());
  let deepHostRef = null;
  function drawDeep() { if (deepHostRef && ed) deepHostRef.replaceChildren(deepCard()); }
  const deepStale = () => !!(ed.deepRes && ed.deepRes.hash !== AM.quickHash(ed.jd));
  /** 정밀 평가·다듬기로 넘길 참고 블록: 사용자가 체크한 구역만, 공고가 바뀌어 낡은 분석은 제외. */
  function deepRef() { return ed && ed.deepRes && !deepStale() ? AMo.referenceBlock(ed.deepRes.sections, ed.deepRes.pass) : ''; }
  function refNote() {
    const r = ed.deepRes; if (!r) return '심층 분석 참고: 없음 (① 심층 분석을 실행하고 넘길 구역을 체크하면 반영됩니다. 점수 판정은 항상 공고 원문 기준입니다)';
    if (deepStale()) return '⚠️ 심층 분석 후 공고가 바뀌어 이 분석은 넘기지 않습니다. ①에서 다시 실행하세요.';
    const n = (r.pass || []).length; return n ? `심층 분석 참고: ${r.sections.filter((x) => r.pass.includes(x.id)).map((x) => x.name).join(', ')} (참고용 — 점수 판정은 공고 원문 기준)` : '심층 분석 참고: 넘기도록 체크한 구역이 없습니다(① 카드에서 체크).';
  }
  async function persistDeep() { try { if (ed.id || ed.jd.trim()) await saveDraft(false); } catch { /* saveDraft 가 토스트 처리 */ } }

  function openModeEditor(mode) {
    const isNew = !mode; const m = mode || { id: `c${Date.now().toString(36)}`, name: '', tag: 'extract', prompt: '', caution: '', builtin: false };
    openModal({ title: isNew ? '＋ 분석 모드 추가' : `모드 편집 — ${m.name}`, width: '680px', contentBuilder(body, close) {
      const name = el('input', { class: 'nm-input', placeholder: '모드 이름', maxlength: '40' }); name.value = m.name;
      const tag = el('select', { class: 'nm-input' }, AMo.TAG_ORDER.map((k) => el('option', { value: k }, AMo.TAGS[k].label))); tag.value = m.tag;
      const hint = el('div', { class: 'text-muted', style: 'font-size:11px' }, AMo.TAGS[m.tag].hint); tag.addEventListener('change', () => { hint.textContent = AMo.TAGS[tag.value].hint; });
      const pr = el('textarea', { class: 'nm-input', rows: '7', style: 'width:100%', placeholder: '채용 공고만을 분석 대상으로 하는 지시문을 쓰세요. 예) 이 공고의 숨은 요구사항 5가지를 찾아라.' }); pr.value = m.prompt;
      const cau = el('textarea', { class: 'nm-input', rows: '2', style: 'width:100%', placeholder: '선택 시 카드에 보일 주의 사항(선택)' }); cau.value = m.caution || '';
      body.append(
        el('p', { class: 'text-muted', style: 'font-size:12px; margin:0 0 6px' }, '이 지시문은 "공고 원문"과 공통 규칙(공고에 없는 내용은 지어내지 않기, 근무지·복지·급여 제외) 뒤에 한 번의 호출로 엮여 전송됩니다. 내 이력은 보내지 않으니 "내 현재 상황" 같은 표현 대신 "이 공고" 기준으로 쓰세요.'),
        el('label', { class: 'cs-field' }, [el('span', {}, '이름'), name]),
        el('label', { class: 'cs-field' }, [el('span', {}, '유형(충돌·중복 판정에 쓰입니다)'), tag, hint]),
        el('label', { class: 'cs-field' }, [el('span', {}, '프롬프트'), pr]),
        el('label', { class: 'cs-field' }, [el('span', {}, '주의 사항'), cau]),
        el('div', { class: 'row', style: 'gap:8px; justify-content:flex-end; margin-top:8px' }, [
          el('button', { class: 'nm-btn', onclick: close }, '취소'),
          el('button', { class: 'nm-btn nm-btn--primary', onclick: () => {
            const nm = name.value.trim(); const pt = pr.value.trim();
            if (!nm) { toast('모드 이름을 입력하세요.', 'error'); return; } if (pt.length < 10) { toast('프롬프트를 10자 이상 입력하세요.', 'error'); return; }
            if (modeList().some((x) => x.id !== m.id && x.name === nm)) { toast('같은 이름의 모드가 있습니다.', 'error'); return; }
            const st = readModeStore(); const val = { name: nm, tag: tag.value, prompt: pt, caution: cau.value.trim() };
            if (m.builtin) st.overrides = { ...(st.overrides || {}), [m.id]: val };
            else st.custom = [...(st.custom || []).filter((x) => x.id !== m.id), { id: m.id, ...val }];
            writeModeStore(st); close(); toast('저장했어요.', 'success'); drawDeep();
          } }, '저장'),
        ]),
      );
    } });
  }
  function deleteMode(m) {
    if (!confirmDialog(m.builtin ? `기본 모드 "${m.name}"을 목록에서 숨길까요? (아래 "삭제한 기본 모드 복원"으로 되돌릴 수 있습니다)` : `모드 "${m.name}"을 삭제할까요?`)) return;
    const st = readModeStore();
    if (m.builtin) st.removed = [...new Set([...(st.removed || []), m.id])]; else st.custom = (st.custom || []).filter((x) => x.id !== m.id);
    writeModeStore(st); ed.deepSel = (ed.deepSel || []).filter((i) => i !== m.id); drawDeep();
  }

  async function runDeep(useIds) {
    if (!hasAi()) { ed.deepLog = { kind: 'error', at: new Date().toISOString(), text: 'Gemini 키가 없습니다. 아래 ② 카드의 "⚙ 연결 설정"에서 키를 저장하고 [연결 테스트]를 눌러 주세요.' }; ed.connOpen = true; drawAi(); drawDeep(); return; }
    if (!ed.jd.trim()) { ed.deepLog = { kind: 'error', at: new Date().toISOString(), text: '채용 공고를 먼저 붙여넣어 주세요.' }; drawDeep(); return; }
    const modes = modeList(); const ids = (useIds || ed.deepSel || []).filter((i) => modes.some((m) => m.id === i));
    const chk = AMo.check(modes, ids);
    if (!chk.ok) { ed.deepNotice = { text: chk.message, suggestion: chk.suggestion, empty: !!chk.empty }; drawDeep(); return; } // 상충·중복이면 실행하지 않는다
    ed.deepNotice = null; ed.deepSel = ids;
    const chosen = ids.map((i) => modes.find((m) => m.id === i));
    const id = identity(); const rj = AM.redact(ed.jd, id);
    const rp = AM.redact(AMo.buildPrompt({ company: ed.company, position: ed.position, jdText: rj.text, modes: chosen }), id);
    if (!(await confirmSend('🔍 공고 심층 분석 — 전송 내용 확인(공고만 전송, 내 이력은 보내지 않음)', rp.text, rp))) return;
    ed.deepBusy = true; ed.deepLog = { kind: 'run', at: new Date().toISOString(), text: `${chosen.length}개 모드를 한 번에 요청 중… (막힌 모델은 자동으로 건너뜁니다)`, attempts: [] }; drawDeep();
    try {
      const r = await window.AiService.generateRobust(rp.text, { temperature: 0.4, onAttempt: (a, all) => { ed.deepLog = { kind: 'run', at: ed.deepLog.at, text: `시도 중: ${a.model}${a.ok ? ' ✅' : ' ❌ ' + a.status}`, attempts: all.slice() }; drawDeep(); } });
      const sections = AMo.splitSections(r.text, chosen);
      ed.deepRes = { at: new Date().toISOString(), model: r.model, hash: AM.quickHash(ed.jd), modeIds: ids, sections, pass: [], truncated: !!r.truncated, split: !(sections.length === 1 && sections[0].fallback) };
      ed.deepTab = sections[0] && sections[0].id; ed.dirty = true;
      const warn = !ed.deepRes.split && chosen.length > 1 ? ' — 모드별 구역 나누기에 실패해 한 칸에 모았습니다' : '';
      ed.deepLog = { kind: 'ok', at: new Date().toISOString(), text: `심층 분석 완료 (모델 ${r.model})${warn}. 정밀 평가·다듬기에 넘길 구역을 체크하세요.`, attempts: r.attempts };
      await persistDeep();
    } catch (e) { ed.deepLog = { kind: 'error', at: new Date().toISOString(), text: e.message || String(e), attempts: e.attempts }; }
    ed.deepBusy = false; drawDeep(); drawAi();
  }

  function deepCard() {
    const box = el('div', { class: 'cs-aicard cs-deep' });
    const modes = modeList(); const st = readModeStore(); const sel = (ed.deepSel || []).filter((i) => modes.some((m) => m.id === i)); const selSet = new Set(sel);
    box.append(el('div', { class: 'row row--between', style: 'align-items:center; gap:8px; flex-wrap:wrap' }, [
      el('strong', {}, '🔍 ① 채용공고 심층 분석 — 공고만 분석(내 이력은 보내지 않음)'),
      el('div', { class: 'row', style: 'gap:6px; align-items:center' }, [
        el('span', { class: 'text-muted', style: 'font-size:12px' }, `선택 ${sel.length}개`),
        el('button', { class: 'nm-btn nm-btn--primary', disabled: ed.deepBusy || !sel.length ? true : undefined, onclick: () => runDeep() }, ed.deepBusy ? '분석 중…' : '심층 분석 실행'),
      ]),
    ]));
    box.append(el('p', { class: 'text-muted', style: 'font-size:12px; margin:4px 0 6px' }, `흐름: ① 심층 분석 → ② 정밀 평가 → ③ AI 다듬기. 모드를 1~${AMo.MAX_MODES}개 고르면 하나의 글로 엮어 한 번에 호출합니다. 서로 상충·중복되는 조합은 실행하지 않고 권장 조합을 제안합니다.`));
    const log = logBox(ed.deepLog); if (log) box.append(log);
    if (ed.deepNotice) {
      const nt = ed.deepNotice; const byId = new Map(modes.map((m) => [m.id, m]));
      box.append(el('div', { class: 'cs-banner cs-banner--warn', style: 'display:block' }, [
        el('strong', {}, nt.empty ? '모드를 선택하세요' : '⛔ 이 조합은 실행하지 않았습니다'),
        el('div', { style: 'white-space:pre-wrap; margin-top:4px' }, nt.text),
        nt.suggestion && nt.suggestion.length ? el('div', { style: 'margin-top:6px' }, [`권장 조합: ${nt.suggestion.map((i) => (byId.get(i) || {}).name).join(' + ')}`]) : null,
        el('div', { class: 'row', style: 'gap:6px; margin-top:6px' }, [
          nt.suggestion && nt.suggestion.length ? el('button', { class: 'nm-btn nm-btn--primary', onclick: () => { ed.deepSel = nt.suggestion.slice(); ed.deepNotice = null; drawDeep(); runDeep(nt.suggestion); } }, '권장 조합으로 실행') : null,
          el('button', { class: 'nm-btn', onclick: () => { ed.deepNotice = null; drawDeep(); } }, '닫기(직접 다시 고르기)'),
        ]),
      ]));
    }
    const grid = el('div', { class: 'cs-modes' }, modes.map((m) => {
      const on = selSet.has(m.id);
      return el('div', { class: `cs-mode ${on ? 'is-on' : ''}`, 'data-mode': m.id }, [
        el('div', { class: 'row row--between', style: 'align-items:flex-start; gap:4px' }, [el('strong', { style: 'font-size:13px' }, m.name), el('span', { class: 'cs-chip', title: AMo.TAGS[m.tag].hint }, AMo.TAGS[m.tag].label)]),
        el('div', { class: 'cs-mode__pr', title: m.prompt }, m.prompt),
        m.caution ? el('div', { class: `cs-mode__cau ${on ? 'is-show' : ''}` }, `⚠ ${m.caution}`) : null,
        el('div', { class: 'row', style: 'gap:4px; margin-top:6px; flex-wrap:wrap' }, [
          el('button', { class: `nm-btn ${on ? 'nm-btn--primary' : ''}`, onclick: () => { ed.deepSel = on ? sel.filter((i) => i !== m.id) : [...sel, m.id]; ed.deepNotice = null; drawDeep(); } }, on ? '✓ 선택됨' : '선택'),
          el('button', { class: 'nm-btn', onclick: () => openModeEditor(m) }, '편집'),
          m.builtin && m.edited ? el('button', { class: 'nm-btn', title: '기본 프롬프트로 되돌립니다', onclick: () => { const s2 = readModeStore(); const o = { ...(s2.overrides || {}) }; delete o[m.id]; s2.overrides = o; writeModeStore(s2); drawDeep(); } }, '기본값') : null,
          el('button', { class: 'nm-btn nm-btn--danger', onclick: () => deleteMode(m) }, '삭제'),
        ]),
      ]);
    }));
    grid.append(el('button', { class: 'cs-mode cs-mode--add', onclick: () => openModeEditor(null) }, '＋ 모드 추가'));
    box.append(grid);
    const removed = (st.removed || []).length;
    if (removed) box.append(el('div', { style: 'margin-top:6px' }, el('button', { class: 'nm-btn', onclick: () => { const s2 = readModeStore(); s2.removed = []; writeModeStore(s2); drawDeep(); } }, `삭제한 기본 모드 복원 (${removed}개)`)));
    const cautions = sel.map((i) => modes.find((m) => m.id === i)).filter((m) => m && m.caution);
    if (cautions.length) box.append(el('div', { class: 'cs-banner', style: 'display:block; margin-top:8px' }, [el('strong', {}, '선택한 모드 주의 사항'), ...cautions.map((m) => el('div', { style: 'font-size:12px; margin-top:2px' }, `• ${m.name}: ${m.caution}`))]));

    const res = ed.deepRes;
    if (res && res.sections && res.sections.length) {
      const tab = res.sections.find((x) => x.id === ed.deepTab) || res.sections[0];
      box.append(el('div', { style: 'margin-top:10px' }, [
        el('div', { class: 'row row--between', style: 'align-items:center; gap:6px; flex-wrap:wrap' }, [
          el('strong', {}, `분석 결과 (${fmtTime(res.at)} · ${res.model})`),
          el('div', { class: 'row', style: 'gap:6px' }, [
            el('button', { class: 'nm-btn', onclick: () => { const all = (res.pass || []).length === res.sections.length; res.pass = all ? [] : res.sections.map((x) => x.id); ed.dirty = true; persistDeep(); drawDeep(); drawAi(); } }, '전체 넘기기 선택/해제'),
            el('button', { class: 'nm-btn', onclick: async () => { try { await navigator.clipboard.writeText(res.sections.map((x) => `■ ${x.name}\n${x.text}`).join('\n\n')); toast('복사했어요.', 'success'); } catch { toast('복사하지 못했습니다.', 'error'); } } }, '📋 복사'),
          ]),
        ]),
        deepStale() ? el('div', { class: 'cs-warn', style: 'font-size:12px' }, '⚠️ 분석 후 공고가 바뀌었습니다. 이 분석은 정밀 평가·다듬기에 넘기지 않습니다. 다시 실행하세요.') : null,
        res.truncated ? el('div', { class: 'cs-warn', style: 'font-size:12px' }, '응답이 길이 제한으로 잘렸을 수 있습니다. 모드를 줄여 다시 실행해 보세요.') : null,
        el('div', { class: 'cs-tabs' }, res.sections.map((x) => el('button', { class: `cs-tab ${x.id === tab.id ? 'is-on' : ''}`, onclick: () => { ed.deepTab = x.id; drawDeep(); } }, `${(res.pass || []).includes(x.id) ? '✔ ' : ''}${x.name}`))),
        el('label', { class: 'cs-inline', style: 'margin:6px 0' }, [(() => { const c = el('input', { type: 'checkbox' }); c.checked = (res.pass || []).includes(tab.id); c.addEventListener('change', () => { const s2 = new Set(res.pass || []); if (c.checked) s2.add(tab.id); else s2.delete(tab.id); res.pass = [...s2]; ed.dirty = true; persistDeep(); drawDeep(); drawAi(); }); return c; })(), ' 이 결과를 정밀 평가·AI 다듬기에 참고로 넘기기 (체크한 구역만 전송됩니다)']),
        el('div', { class: 'cs-deepres' }, tab.text),
        el('p', { class: 'text-muted', style: 'font-size:11px; margin:4px 0 0' }, '※ AI 의 해석이라 틀릴 수 있습니다. 넘긴 결과는 "참고용"으로만 쓰이며 정밀 평가의 충족/미충족 판정과 점수는 공고 원문과 내 기술서만 근거로 합니다.'),
      ]));
    }
    return box;
  }

  function aiCard() {
    const S = window.AiService; const box = el('div', { class: 'cs-aicard' });
    const v = aiView();
    box.append(el('div', { class: 'row row--between', style: 'align-items:center' }, [
      el('strong', {}, '🤖 AI 분석·다듬기 (Gemini)'),
      el('div', { class: 'row', style: 'gap:6px; align-items:center' }, [el('span', { class: 'text-muted', style: 'font-size:12px' }, hasAi() ? `연결: ${S.getModel()}` : '키 미등록'), el('button', { class: 'nm-btn', onclick: () => { ed.connOpen = !ed.connOpen; drawAi(); } }, ed.connOpen ? '⚙ 닫기' : '⚙ 연결 설정')]),
    ]));
    if (ed.connOpen || !hasAi()) box.append(el('div', { class: 'cs-conn-wrap' }, window.buildAiConnection ? (ed.connEl || (ed.connEl = window.buildAiConnection({ compact: true, onChange: () => { drawAi(); if (kwRedraw) kwRedraw(); } }))) : el('div', { class: 'cs-warn' }, '연결 패널을 불러오지 못했습니다.')));
    const log = logBox(); if (log) box.append(log);

    // ① 정밀 평가
    box.append(el('div', { class: 'row row--between', style: 'margin-top:10px; align-items:center' }, [
      el('strong', {}, '② 정밀 평가 — 공고 조건 vs 내 경력기술서'),
      el('button', { class: 'nm-btn nm-btn--primary', disabled: ed.aiBusy ? true : undefined, onclick: runAiEval }, ed.aiBusy === 'eval' ? '평가 중…' : (v ? '다시 평가' : '정밀 평가 실행')),
    ]));
    box.append(el('div', { class: 'text-muted', style: 'font-size:12px; margin-top:4px' }, refNote()));
    if (!v) {
      box.append(el('p', { class: 'text-muted', style: 'font-size:12px; margin:4px 0 0' }, '공고를 AI 가 해석해(필수/담당/우대·학력·경력 연수, 근무지·복지는 제외) 조건별로 내 기술서가 충족하는지 근거 문장과 함께 보여 줍니다. 결과는 이 자리에 표시되고 [저장]하면 버전에 함께 보관됩니다.'));
    } else {
      const stale = v.hash !== AM.quickHash(ed.text + '\u0001' + ed.jd);
      const prev = ed.id ? SV.firstLatest(versionsOf(ed.id)).latest : null;
      const ps = prev && prev.match_score && prev.match_score.mode === 'ai' && typeof prev.match_score.score === 'number' ? prev.match_score.score : null;
      const d = ps == null ? null : Math.round((v.score - ps) * 10) / 10;
      box.append(el('div', { class: 'cs-scores', style: 'margin-top:8px' }, [
        el('div', { class: 'cs-score' }, [el('div', { class: 'cs-score__lab' }, '정밀 점수'), el('div', { class: `cs-score__num is-${tone(v.score)}` }, fmt1(v.score))]),
        el('div', { class: 'cs-score' }, [el('div', { class: 'cs-score__lab' }, '필수 충족'), el('div', { class: 'cs-score__num', style: 'font-size:22px' }, `${v.byTier.must.met}/${v.byTier.must.total}`)]),
        el('div', { class: 'cs-score' }, [el('div', { class: 'cs-score__lab' }, '담당업무'), el('div', { class: 'cs-score__num', style: 'font-size:22px' }, `${v.byTier.duty.met}/${v.byTier.duty.total}`)]),
        el('div', { class: 'cs-score' }, [el('div', { class: 'cs-score__lab' }, '우대'), el('div', { class: 'cs-score__num', style: 'font-size:22px' }, `${v.byTier.preferred.met}/${v.byTier.preferred.total}`)]),
        d == null ? null : el('div', { class: `cs-delta ${d > 0 ? 'is-up' : d < 0 ? 'is-down' : ''}` }, `직전 저장본(V${prev.version_no}) 대비 ${d > 0 ? '▲' : d < 0 ? '▼' : '='} ${Math.abs(d)}점`),
      ]));
      const tr = AM.trend(versionsOf(ed.id || '-')); if (tr.length) box.append(el('div', { class: 'text-muted', style: 'font-size:12px' }, `저장된 버전별 정밀 점수: ${tr.map((t) => `V${t.no} ${fmt1(t.score)}`).join(' → ')}`));
      if (v.capped) box.append(el('div', { class: 'cs-warn', style: 'font-size:12px' }, `필수 조건 ${v.mustMissing}개가 근거 없음 → 점수 상한 ${AM.CAP_WHEN_MUST_MISSING}점 적용`));
      if (stale) box.append(el('div', { class: 'cs-warn', style: 'font-size:12px' }, '⚠️ 평가 후 공고/기술서가 바뀌었습니다. [다시 평가]로 갱신하세요.'));
      box.append(postingCard(v));
      const order = { must: 0, duty: 1, preferred: 2 };
      box.append(el('div', { class: 'cs-reqs' }, v.llmItems.slice().sort((x, y) => order[x.tier] - order[y.tier] || (x.status === 'met') - (y.status === 'met')).map((it) => el('div', { class: `cs-req is-${it.status}` }, [
        el('div', {}, [el('span', { class: `cs-chip ${it.status === 'met' ? 'is-hit' : it.status === 'partial' ? 'is-syn' : 'is-miss'}` }, it.status === 'met' ? '충족' : it.status === 'partial' ? '부분' : '근거 없음'), el('span', { class: 'cs-chip' }, `${AM.TIER_LABEL[it.tier]} · ${AM.KIND_LABEL[it.kind]}`), ' ', el('strong', {}, it.text)]),
        it.evidence ? el('div', { class: 'text-muted cs-req__ev' }, [it.verified ? '근거: ' : '⚠️ 근거 문장을 기술서에서 찾지 못함: ', `"${it.evidence}"`]) : null,
        it.reason ? el('div', { class: 'text-muted', style: 'font-size:12px' }, it.reason) : null,
        it.suggestion ? el('div', { class: 'cs-req__sg' }, [el('span', {}, `✍️ ${it.suggestion}`), el('button', { class: 'nm-btn', title: '기술서 끝에 추가', onclick: () => { ed.text = `${ed.text.replace(/\s+$/, '')}\n• ${it.suggestion}\n`; ed.dirty = true; scheduleAuto(); redrawEditor(); } }, '추가')]) : null,
      ]))));
      box.append(el('p', { class: 'text-muted', style: 'font-size:11px' }, `모델 ${v.model} · 점수 = 필수3/담당2/우대1 가중, 부분=0.5, 학력·경력 연수는 내 경력 기록으로 앱이 직접 판정. 제안 문구는 기술서에 이미 있는 사실을 다시 쓴 것이어야 합니다 — 없는 경험이면 추가하지 마세요.`));
    }

    // ② 다듬기
    box.append(el('div', { class: 'row row--between', style: 'margin-top:12px; align-items:center' }, [
      el('strong', {}, '③ AI 다듬기 — 전체 문장을 공고에 맞게'),
      el('button', { class: 'nm-btn nm-btn--primary', disabled: ed.aiBusy ? true : undefined, onclick: runAiPolish }, ed.aiBusy === 'polish' ? '다듬는 중…' : '다듬기 실행'),
    ]));
    box.append(el('div', { class: 'text-muted', style: 'font-size:12px; margin-top:4px' }, refNote()));
    const cands = [...new Set([...(v ? v.posting.keywords : []), ...(ed.kwExtra || [])])];
    const picked = new Set(ed.kwPicked || []);
    box.append(el('div', { class: 'text-muted', style: 'font-size:12px; margin:6px 0 2px' }, cands.length ? '부각할 키워드(눌러서 선택/해제 · 내 사실과 연결될 때만 쓰입니다)' : '부각할 키워드: 정밀 평가를 실행하면 공고에서 뽑은 후보가 나타납니다. 직접 추가도 됩니다.'));
    box.append(el('div', { class: 'cs-chips' }, cands.map((k) => el('button', { class: `cs-kw ${picked.has(k) ? 'is-on' : ''}`, onclick: () => { const s = new Set(ed.kwPicked || []); if (s.has(k)) s.delete(k); else s.add(k); ed.kwPicked = [...s]; drawAi(); } }, `${picked.has(k) ? '✓ ' : ''}${k}`))));
    const kwIn = el('input', { class: 'nm-input', placeholder: '키워드 직접 추가 후 Enter', style: 'max-width:260px' });
    kwIn.addEventListener('keydown', (e) => { if (e.key !== 'Enter') return; e.preventDefault(); const k = kwIn.value.trim(); if (!k) return; ed.kwExtra = [...new Set([...(ed.kwExtra || []), k])]; ed.kwPicked = [...new Set([...(ed.kwPicked || []), k])]; drawAi(); });
    box.append(kwIn);
    const ex = el('div', { class: 'cs-ex' }, ['분량 20% 줄이기', '성과를 결과 중심 한 줄로', '직무 용어를 공고 표현으로 통일', '자기소개 톤 빼고 사실 위주로'].map((t) => el('button', { class: 'cs-kw', onclick: () => { ed.polishInstr = `${(ed.polishInstr || '').trim()}${ed.polishInstr ? '\n' : ''}${t}`; drawAi(); } }, `+ ${t}`)));
    const instr = el('textarea', { class: 'nm-input', rows: '3', style: 'width:100%; margin-top:6px', placeholder: '추가 지시(선택) — 실패해도 지워지지 않습니다' }); instr.value = ed.polishInstr || '';
    instr.addEventListener('input', () => { ed.polishInstr = instr.value; });
    box.append(ex, instr);
    if (ed.polish) {
      const pol = ed.polish; const df = SV.diffLines(ed.text, pol.body);
      if (pol.truncated) box.append(el('div', { class: 'cs-warn', style: 'font-size:12px' }, '응답이 길이 제한으로 잘렸을 수 있습니다. 반영 전에 끝부분을 확인하세요.'));
      if (pol.masked) box.append(el('div', { class: 'cs-warn', style: 'font-size:12px' }, '결과에 [이름]·[전화] 같은 가림 표시가 남아 있습니다. 반영 후 실제 값으로 직접 고치세요.'));
      if (pol.facts.numbers.length || pol.facts.terms.length) box.append(el('div', { class: 'cs-banner cs-banner--warn', style: 'display:block' }, [el('strong', {}, '🔎 사실 확인 필요 — 원문·경력 기록에 없던 값이 새로 생겼습니다: '), `숫자 ${pol.facts.numbers.join(', ') || '없음'} / 용어 ${pol.facts.terms.join(', ') || '없음'}. 실제 경험과 다르면 반영하지 마세요.`]));
      else box.append(el('div', { class: 'text-muted', style: 'font-size:12px' }, '새로 생긴 숫자·영문 용어는 발견되지 않았습니다(그래도 내용은 직접 읽어 확인하세요).'));
      if (pol.note) box.append(el('div', { class: 'text-muted', style: 'font-size:12px; white-space:pre-wrap' }, pol.note));
      box.append(el('div', { class: 'cs-diff', style: 'max-height:300px; margin-top:6px' }, df.map((x) => el('div', { class: `cs-diff__l is-${x.t}` }, `${x.t === 'add' ? '+ ' : x.t === 'del' ? '- ' : '  '}${x.text}`))));
      box.append(el('div', { class: 'row', style: 'gap:6px; margin-top:6px; flex-wrap:wrap' }, [
        el('button', { class: 'nm-btn nm-btn--primary', onclick: () => applyPolish(true) }, `전체 덮어쓰고 새 버전(V${SV.nextVersionNo(ed.id ? versionsOf(ed.id) : [])})으로 저장`),
        el('button', { class: 'nm-btn', onclick: () => applyPolish(false) }, '덮어쓰기만(저장 안 함)'),
        el('button', { class: 'nm-btn', onclick: () => { ed.polish = null; drawAi(); } }, '버리기'),
      ]));
    } else box.append(el('p', { class: 'text-muted', style: 'font-size:12px; margin:6px 0 0' }, `같은 공고에 여러 번 다듬을 수 있습니다. 결과는 바로 적용되지 않고 변경점과 "새로 생긴 숫자·용어" 경고를 먼저 보여 주며, [덮어쓰고 새 버전으로 저장]하면 이전 버전은 그대로 남습니다${ed.polishRuns ? ` (이번 작업에서 ${ed.polishRuns}회 반영)` : ''}.`));
    if (!hasAi()) box.append(el('button', { class: 'nm-btn', style: 'margin-top:8px', onclick: async () => { const rp = AM.redact(AM.buildPolishPrompt({ company: ed.company, position: ed.position, jdText: ed.jd, statementText: ed.text, keywords: ed.kwPicked || [], instruction: ed.polishInstr || '' }), identity()); try { await navigator.clipboard.writeText(rp.text); toast('프롬프트를 복사했어요. Claude 등에 붙여넣으세요.', 'success'); } catch { toast('복사하지 못했습니다.', 'error'); } } }, '📋 (키 없이) 프롬프트만 복사해서 Claude 에 붙여넣기'));
    return box;
  }

  // ---------------- 저장 ----------------
  const metaPatch = () => ({
    title: ed.kind === 'base' ? '기준 경력기술서' : (`${ed.company} ${ed.position}`.trim() || '새 지원 건'),
    company_name: ed.company.trim() || null, position_title: ed.position.trim() || null, deadline: ed.deadline || null,
    status: ed.status, job_url: ed.jobUrl.trim() || null, jd_text: ed.jd, kind: ed.kind, source_note: ed.sourceNote || null,
    baseline_score: ed.kind === 'application' && ed.deepRes ? { deep: ed.deepRes } : {}, // v7.42.0 — 공고 심층 분석 결과(지원 건에 함께 보관)
  });
  async function ensureRow() {
    if (ed.id) return ed.id;
    const row = await appState.addCareerStatement({ ...metaPatch(), statement_text: '', original_text: '', draft_text: ed.text, draft_at: new Date().toISOString(), latest_version_no: 0 });
    ed.id = row.id; return ed.id;
  }
  async function saveDraft(manual) {
    if (!ed) return;
    clearTimeout(autoTimer);
    if (!ed.id && !ed.company.trim() && !ed.text.trim() && !ed.jd.trim()) { if (manual) toast('내용을 입력한 뒤 임시저장해 주세요.', 'error'); return; }
    try {
      const id = await ensureRow();
      await appState.updateCareerStatement(id, { ...metaPatch(), draft_text: ed.text, draft_at: new Date().toISOString() });
      ed.dirty = false; ed.draftAt = new Date().toISOString(); refreshHeader();
      if (manual) toast('임시저장했어요. (버전은 "저장"을 눌러야 쌓입니다)', 'success');
    } catch (e) { toast(e.message || '임시저장하지 못했습니다.', 'error'); }
  }
  async function saveVersion() {
    if (!ed.text.trim()) { toast('경력기술서 내용을 입력해 주세요.', 'error'); return; }
    if (ed.kind === 'application' && !ed.company.trim()) { toast('지원 회사명을 입력해 주세요.', 'error'); return; }
    clearTimeout(autoTimer);
    const latest = ed.id ? SV.firstLatest(versionsOf(ed.id)).latest : null;
    if (latest && latest.body === ed.text) { await saveDraft(false); toast('기술서 본문이 최신 버전과 같아 새 버전은 만들지 않고, 지원 정보만 저장했어요.', 'info'); return; }
    try {
      const id = await ensureRow();
      const { res } = compute();
      const av = aiView(); const aiFresh = av && av.hash === AM.quickHash(ed.text + '\u0001' + ed.jd);
      const ms = aiFresh ? AM.snapshot(av, { hash: av.hash, keyword: res.score }) : { score: res.score, mode: 'keyword', potential: res.potential, at: new Date().toISOString() };
      const row = await appState.saveCareerStatementVersion(id, { body: ed.text, note: ed.note.trim(), matchScore: ms, patch: metaPatch() });
      ed.dirty = false; ed.note = ''; ed.loadedFrom = null; ed.draftAt = null;
      toast(`V${row.version_no} 로 저장했어요.`, 'success'); redrawEditor();
    } catch (e) { toast(e.message || '저장하지 못했습니다.', 'error'); }
  }
  function scheduleAuto() { clearTimeout(autoTimer); autoTimer = setTimeout(() => { if (ed && ed.dirty && (ed.id || ed.company.trim() || ed.text.trim() || ed.jd.trim())) saveDraft(false); }, 1500); }

  // ---------------- 열기 ----------------
  function blank(kind) {
    return { id: null, kind, company: '', position: '', deadline: '', status: 'writing', jobUrl: '', jd: '', text: '', note: '', dirty: false, draftAt: null, sourceNote: '', loadedFrom: null, fromDraft: false, deepRes: null, deepSel: [] };
  }
  function openNew(kind) {
    ed = blank(kind);
    if (kind === 'base') { ed.text = SL.buildDraft(appState.career.experiences, { CL, todayIso: todayISO() }); ed.sourceNote = '내 경력 탭 기록으로 만든 초안'; }
    else { const bl = baseLatest(); if (bl) { ed.text = bl.body; ed.sourceNote = `기준본 V${bl.version_no}에서 시작`; } }
    ed.dirty = !!ed.text; view = 'editor'; verSel.clear(); showDeleted = false; draw();
  }
  function openExisting(id) {
    const r = stmts().find((x) => x.id === id); if (!r) return;
    const { latest } = SV.firstLatest(versionsOf(id));
    const useDraft = r.draft_text && (!latest || r.draft_text !== latest.body);
    ed = { id: r.id, kind: r.kind || 'application', company: r.company_name || '', position: r.position_title || '', deadline: r.deadline || '', status: r.status || 'writing', jobUrl: r.job_url || '', jd: r.jd_text || '', text: useDraft ? r.draft_text : (latest ? latest.body : (r.statement_text || '')), note: '', dirty: false, draftAt: useDraft ? r.draft_at : null, sourceNote: r.source_note || '', loadedFrom: null, fromDraft: !!useDraft };
    const dp = r.baseline_score && r.baseline_score.deep; if (dp && Array.isArray(dp.sections)) { ed.deepRes = dp; ed.deepSel = (dp.modeIds || []).slice(); ed.deepTab = dp.sections[0] && dp.sections[0].id; } else { ed.deepRes = null; ed.deepSel = []; }
    const snap = latest && latest.match_score && latest.match_score.mode === 'ai' && Array.isArray(latest.match_score.items) ? latest.match_score : null;
    if (snap) ed.ai = { llmItems: snap.items.filter((i) => !i.hard).map((i) => ({ ...i, verified: i.verified !== false })), posting: snap.posting, model: snap.model, at: snap.at, hash: snap.hash || '' };
    if (ed.ai && ed.ai.posting && ed.ai.posting.keywords && ed.ai.posting.keywords.length) ed.kwPicked = ed.ai.posting.keywords.slice(0, 5);
    view = 'editor'; verSel.clear(); showDeleted = false; draw();
  }
  function backToList() {
    if (ed && ed.dirty && !confirmDialog('저장하지 않은 변경이 있습니다. 임시저장하고 목록으로 갈까요? (취소하면 계속 편집)')) return;
    const go = () => { clearTimeout(autoTimer); ed = null; view = 'list'; draw(); };
    if (ed && ed.dirty) saveDraft(false).then(go); else go();
  }

  // ---------------- docx / 지정 양식 ----------------
  async function exportDocx(text, versionNo) {
    if (!String(text || '').trim()) { toast('내보낼 내용이 없습니다.', 'error'); return; }
    try {
      await window.loadJsZip();
      const title = ed.kind === 'base' ? '경력기술서' : `${ed.company} ${ed.position} 경력기술서`.replace(/\s+/g, ' ').trim();
      const blob = await SV.buildDocx(window.JSZip, title, text);
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
      a.download = SV.docxFileName(ed.company, ed.position, versionNo, todayISO()); a.style.display = 'none'; document.body.appendChild(a); a.click(); setTimeout(() => { a.remove(); URL.revokeObjectURL(a.href); }, 2000);
      toast('docx 파일을 내려받았어요.', 'success');
    } catch (e) { toast(e.message || 'docx를 만들지 못했습니다.', 'error'); }
  }
  function sendToForm() {
    if (!ed.text.trim()) { toast('경력기술서 내용을 먼저 작성해 주세요.', 'error'); return; }
    window.__statementForForm = { label: `${ed.company || '기준본'} ${ed.position || ''}`.trim(), text: ed.text };
    toast('"양식 문서" 탭으로 이동합니다. 새 양식 문서를 만들고, "경력기술서(작성본)" 항목에 이 본문이 들어갑니다.', 'success');
    saveDraft(false).then(() => { if (window.__careerGoTab) window.__careerGoTab('docs'); });
  }

  // ---------------- 화면: 지원 현황 ----------------
  function list() {
    const wrap = el('div', {});
    const apps = stmts().filter((r) => r.kind !== 'base');
    const seg = el('div', { class: 'cs-seg' }, [
      el('button', { class: `nm-btn ${tabSel === 'apps' ? 'nm-btn--primary' : ''}`, onclick: () => { tabSel = 'apps'; draw(); } }, `📋 지원 현황 (${apps.length})`),
      el('button', { class: `nm-btn ${tabSel === 'base' ? 'nm-btn--primary' : ''}`, onclick: () => { tabSel = 'base'; draw(); } }, '📌 기준 경력기술서'),
    ]);
    wrap.append(seg);
    const lb = window.careerLoadBanner(['career_statements', 'career_statement_versions']); if (lb) wrap.append(lb);
    if (tabSel === 'base') { wrap.append(baseCard()); return wrap; }

    const today = todayISO();
    const rows = SV.sortRows(apps.map((r) => SV.summarize(r, appState.careerStatementVersions, today)), sortKey, sortDir);
    const open = rows.filter((r) => ['writing'].includes(r.status) && r.dl.dDay != null && r.dl.dDay >= 0 && r.dl.dDay <= 7).length;
    wrap.append(el('div', { class: 'cs-toolbar' }, [
      el('button', { class: 'nm-btn nm-btn--primary', onclick: () => openNew('application') }, '+ 새 지원 건'),
      el('label', { class: 'cs-inline' }, ['정렬 ', (() => { const s = el('select', { class: 'nm-input' }, Object.entries(SV.SORTS).map(([k, d]) => el('option', { value: k }, d.label))); s.value = sortKey; s.addEventListener('change', () => { sortKey = s.value; draw(); }); return s; })()]),
      el('button', { class: 'nm-btn', title: '오름/내림차순', onclick: () => { sortDir = sortDir === 'asc' ? 'desc' : 'asc'; draw(); } }, sortDir === 'asc' ? '↑ 오름차순' : '↓ 내림차순'),
      open ? el('span', { class: 'cs-warn' }, `⏰ 7일 안에 마감되는 작성중 ${open}건`) : null,
      el('button', { class: 'nm-btn cs-trash', onclick: () => window.openTrashModal('career_statements', '지원 건', (r) => `${r.company_name || ''} ${r.position_title || ''}`.trim() || r.title) }, '🗑 삭제한 지원 건 복구'),
    ]));
    if (!rows.length) { wrap.append(el('div', { class: 'empty-state' }, '아직 지원 건이 없습니다. "+ 새 지원 건"을 눌러 회사·직무·마감일과 채용 공고를 등록하세요. (기준 경력기술서가 있으면 그 내용으로 시작합니다)')); return wrap; }

    const allOn = rows.length && rows.every((r) => listSel.has(r.id));
    const selAll = el('input', { type: 'checkbox', title: '전체 선택/해제' }); selAll.checked = !!allOn;
    selAll.addEventListener('change', () => { if (selAll.checked) rows.forEach((r) => listSel.add(r.id)); else rows.forEach((r) => listSel.delete(r.id)); draw(); });
    const th = (k, label) => el('th', { class: `cs-th ${sortKey === k ? 'is-sort' : ''}`, onclick: () => { if (sortKey === k) sortDir = sortDir === 'asc' ? 'desc' : 'asc'; else { sortKey = k; sortDir = 'asc'; } draw(); } }, `${label}${sortKey === k ? (sortDir === 'asc' ? ' ▲' : ' ▼') : ''}`);
    const n = [...listSel].filter((id) => rows.some((r) => r.id === id)).length;
    wrap.append(el('div', { class: 'cs-bulk' }, [
      el('label', { class: 'cs-inline' }, [selAll, ' 전체 선택/해제']),
      el('span', { class: 'text-muted' }, `선택 ${n}건`),
      el('button', { class: 'nm-btn nm-btn--danger', disabled: n ? undefined : true, onclick: async () => { const ids = [...listSel]; if (!confirmDialog(`선택한 ${ids.length}건의 지원 건을 삭제할까요? (버전 기록은 DB에 남습니다)`)) return; try { await appState.deleteCareerStatements(ids); ids.forEach((i) => listSel.delete(i)); toast('삭제했어요.', 'success'); draw(); } catch (e) { toast(e.message || '삭제하지 못했습니다.', 'error'); } } }, '선택 삭제'),
    ]));
    const tbl = el('table', { class: 'cs-table' }, [
      el('thead', {}, el('tr', {}, [el('th', {}, ''), th('company', '회사명'), th('position', '지원 직무'), th('deadline', '마감일'), th('createdAt', '최초 작성일'), th('latestNo', '최신 버전'), th('updatedAt', '최종 수정일'), th('score', '매칭도'), th('status', '상태'), el('th', {}, '')])),
      el('tbody', {}, rows.map((r) => {
        const cb = el('input', { type: 'checkbox' }); cb.checked = listSel.has(r.id);
        cb.addEventListener('click', (e) => e.stopPropagation());
        cb.addEventListener('change', () => { if (cb.checked) listSel.add(r.id); else listSel.delete(r.id); draw(); });
        return el('tr', { class: `cs-row dl--${r.dl.level}`, 'data-rid': r.id, onclick: () => openExisting(r.id) }, [
          el('td', {}, cb),
          el('td', { class: 'cs-co' }, r.company || '(회사명 없음)'),
          el('td', {}, r.position || '-'),
          el('td', { class: 'cs-dl' }, r.deadline ? [el('strong', {}, r.deadline), ' ', el('span', { class: `cs-dday dl--${r.dl.level}` }, r.dl.label)] : '-'),
          el('td', {}, fmtDate(r.createdAt)),
          el('td', {}, r.latestNo ? `V${r.latestNo} (최초 V${r.firstNo} · 총 ${r.versionCount}개)` : '저장 전'),
          el('td', {}, fmtTime(r.updatedAt)),
          el('td', {}, r.score == null ? '-' : el('strong', { class: `cs-score__num is-${tone(r.score)}`, style: 'font-size:14px' }, fmt1(r.score))),
          el('td', {}, SV.STATUS[r.status] || r.status),
          el('td', {}, r.hasDraft ? el('span', { class: 'cs-chip is-syn', title: '저장하지 않은 임시저장본이 있습니다' }, '임시저장') : ''),
        ]);
      })),
    ]);
    wrap.append(el('div', { class: 'cs-tablewrap' }, tbl));
    return wrap;
  }

  function baseCard() {
    const b = baseStmt();
    const wrap = el('div', { class: 'cs-basecard' });
    wrap.append(el('p', { class: 'text-muted', style: 'font-size:13px; margin:0 0 10px' }, '기준 경력기술서는 모든 지원 건의 출발점입니다. 내 경력 탭 기록을 바탕으로 만들고, 새 지원 건을 만들 때 이 최신 버전이 복사됩니다(이후 지원 건은 독립적으로 수정되고, 기준본을 고쳐도 기존 지원 건은 바뀌지 않습니다).'));
    if (!b) { wrap.append(el('div', { class: 'empty-state' }, [el('div', {}, '아직 기준 경력기술서가 없습니다.'), el('button', { class: 'nm-btn nm-btn--primary', style: 'margin-top:8px', onclick: () => openNew('base') }, '+ 기준 경력기술서 만들기 (경력 탭 기록으로 초안)')])); return wrap; }
    const { first, latest, count } = SV.firstLatest(versionsOf(b.id));
    const stale = SV.baseIsStale(careerRows(), latest);
    wrap.append(el('div', { class: 'nm-card' }, [
      el('div', { class: 'row row--between' }, [
        el('div', {}, [el('strong', {}, '기준 경력기술서'), el('div', { class: 'text-muted', style: 'font-size:12px' }, latest ? `최신 V${latest.version_no} (${fmtTime(latest.created_at)}) · 최초 V${first.version_no} · 총 ${count}개 · 최초 작성 ${fmtDate(b.created_at)}` : '아직 저장한 버전이 없습니다(임시저장만 있음)')]),
        el('button', { class: 'nm-btn nm-btn--primary', onclick: () => openExisting(b.id) }, '열기 / 수정'),
      ]),
      stale ? el('div', { class: 'cs-warn', style: 'margin-top:8px' }, '⚠️ 마지막 저장 이후 경력 탭의 기록이 바뀌었습니다. 기준본을 열어 "경력 기록으로 초안 다시 만들기"로 반영 여부를 확인하세요.') : null,
    ]));
    return wrap;
  }

  // ---------------- 화면: 편집기 ----------------
  function refreshHeader() {
    const s = host && host.querySelector('.cs-draftstate'); if (!s || !ed) return;
    s.textContent = ed.dirty ? '● 저장 안 된 변경' : ed.draftAt ? `임시저장됨 ${fmtTime(ed.draftAt).slice(11)}` : (ed.id ? '저장됨' : '새 문서');
    s.className = `cs-draftstate ${ed.dirty ? 'is-dirty' : ''}`;
  }

  function scorePanel(c) {
    const { res, sug, baseRes } = c;
    const verList = ed.id ? SV.firstLatest(versionsOf(ed.id)) : { first: null, latest: null };
    const fm = verList.first && verList.first.match_score; const first = fm && typeof fm.score === 'number' ? (fm.mode === 'ai' ? (typeof fm.keyword === 'number' ? fm.keyword : null) : fm.score) : null;
    const cur = res.score;
    const ref = baseRes ? baseRes.score : first;
    const delta = ref == null ? null : Math.round((cur - ref) * 10) / 10;
    const box = (lab, v, cls = '') => el('div', { class: `cs-score ${cls}` }, [el('div', { class: 'cs-score__lab' }, lab), el('div', { class: `cs-score__num ${v == null ? '' : 'is-' + tone(v)}` }, v == null ? '—' : fmt1(v))]);
    const panel = el('div', { class: 'cs-panel' });
    panel.append(el('h4', { style: 'margin:0 0 4px' }, '🔤 키워드 점검 (AI 키가 없을 때의 대체 · 단어 일치 기준)'));
    panel.append(el('div', { class: 'cs-scores' }, [
      ed.kind === 'application' ? box('기준본(최신)', baseRes ? baseRes.score : null) : null,
      ed.kind === 'application' ? el('div', { class: 'cs-arrow' }, '→') : null,
      box(`최초 저장${verList.first ? ` V${verList.first.version_no}` : ''}`, first),
      el('div', { class: 'cs-arrow' }, '→'),
      box('현재 작성본', cur, 'cs-score--cur'),
      el('div', { class: `cs-delta ${delta == null ? '' : delta > 0 ? 'is-up' : delta < 0 ? 'is-down' : ''}` }, delta == null ? '비교 기준 없음' : `${baseRes ? '기준본 대비 ' : '최초 대비 '}${delta > 0 ? '▲' : delta < 0 ? '▼' : '='} ${Math.abs(delta)}점`),
    ]));
    const bar = (v, label, sub) => el('div', { class: 'cs-bar' }, [el('div', { class: 'cs-bar__top' }, [el('span', {}, label), el('strong', {}, v == null ? '-' : `${fmt1(v)}점`)]), el('div', { class: 'cs-bar__track' }, el('div', { class: `cs-bar__fill is-${tone(v || 0)}`, style: `width:${Math.max(0, Math.min(100, v || 0))}%` })), sub ? el('div', { class: 'text-muted', style: 'font-size:11px' }, sub) : null]);
    panel.append(bar(res.potential, '잠재 매칭도 (내 경력 기록까지 반영하면)', `현재와의 차이 ${fmt1(res.potential - cur)}점 = 기록에 근거가 있는데 기술서에 아직 안 쓴 내용`));
    panel.append(el('div', { class: 'cs-sub' }, ['required', 'duties', 'preferred'].map((k) => el('div', { class: 'cs-sub__i' }, [el('div', { class: 'text-muted', style: 'font-size:11px' }, `${SL.SECTION_LABEL[k]}(${res.bySection[k].count})`), el('strong', {}, res.bySection[k].pct == null ? '-' : fmt1(res.bySection[k].pct))]))));
    const conds = [];
    if (res.years) conds.push(`경력 ${res.years.required}년 이상 요구 · 내 경력 ${res.years.have}년 → ${res.years.score >= 1 ? '충족 ✅' : `부족 ❌ (달성 ${Math.round(res.years.score * 100)}%)`}`);
    if (res.edu) conds.push(`학력 ${res.edu.required} 이상 요구 → ${res.edu.ok ? '충족 ✅' : '확인 필요 ⚠️ (학력 기록의 학위/전공에 학사·석사 등을 적어 주세요)'}`);
    if (conds.length) panel.append(el('ul', { class: 'cs-conds' }, conds.map((t) => el('li', {}, t))));
    if (!ed.jd.trim()) panel.append(el('div', { class: 'text-muted', style: 'font-size:12px' }, '← 왼쪽에 채용 공고를 붙여넣으면 매칭도와 보완 제안이 나타납니다.'));
    else if (!res.items.length) panel.append(el('div', { class: 'text-muted' }, '공고에서 키워드를 찾지 못했습니다. 자격요건·우대사항·담당업무 내용을 붙여넣어 주세요.'));
    if (res.items.length) {
      panel.append(el('div', { class: 'cs-legend' }, [el('span', { class: 'cs-chip is-hit' }, '기술서에 있음'), el('span', { class: 'cs-chip is-syn' }, '표현만 다름'), el('span', { class: 'cs-chip is-evi' }, '기록엔 있음'), el('span', { class: 'cs-chip is-miss' }, '근거 없음')]));
      panel.append(el('div', { class: 'cs-chips' }, res.items.map((it) => {
        const cls = it.hit >= 1 ? 'is-hit' : it.hit > 0 ? 'is-syn' : it.potential > 0 ? 'is-evi' : 'is-miss';
        return el('span', { class: `cs-chip ${cls}`, title: SL.SECTION_LABEL[it.section] }, it.term);
      })));
    }
    if (sug.length) {
      panel.append(el('h4', { style: 'margin:14px 0 6px' }, '✍️ 문구 수정 제안'));
      panel.append(el('div', { class: 'cs-sugs' }, sug.map((s) => el('div', { class: `cs-sug cs-sug--${s.kind}` }, [
        el('div', { class: 'cs-sug__tag' }, s.kind === 'reword' ? '표현 맞춤' : s.kind === 'add' ? '근거 문장 추가' : '보완 필요'),
        el('div', { class: 'cs-sug__txt' }, s.text),
        s.apply ? el('button', { class: 'nm-btn', onclick: () => { ed.text = SL.applySuggestion(ed.text, s); ed.dirty = true; scheduleAuto(); redrawEditor(); } }, '적용') : null,
      ]))));
    }
    panel.append(el('p', { class: 'text-muted', style: 'font-size:11px; margin-top:12px' }, '※ 키워드·표현 일치로 계산하는 규칙 기반 분석입니다(의미를 이해하는 AI 평가가 아님). 점수는 "빠뜨린 항목 점검표"로 쓰세요. 점수를 올리려고 경력에 없는 내용을 쓰지 마세요 — "근거 없음"은 실제 경험을 경력 기록에 먼저 추가하라는 뜻입니다.'));
    return panel;
  }

  function aiBox(c) {
    const det = el('details', { class: 'cs-ai' });
    det.append(el('summary', {}, '📋 (대안) Claude 구독에 붙여넣어 다듬기 — 복사/붙여넣기'));
    det.append(el('p', { class: 'text-muted', style: 'font-size:12px; margin:6px 0' }, '① [프롬프트 복사] → ② claude.ai 대화창에 붙여넣기 → ③ 받은 답변을 아래 칸에 붙여넣고 [반영]. 앱이 내용을 외부로 보내지 않고, 보낼 내용은 직접 확인하고 붙여넣습니다. 프롬프트에는 "없는 경험을 만들지 말 것" 규칙이 들어 있습니다.'));
    det.append(el('button', { class: 'nm-btn', onclick: async () => {
      const cc = compute();
      const missing = cc.sug.map((s) => ({ term: s.term, kind: s.kind }));
      const evid = cc.sug.filter((s) => s.kind === 'add').map((s) => ({ source: s.source, sentence: s.sentence }));
      const prompt = SV.buildAiPrompt({ company: ed.company, position: ed.position, jdText: ed.jd, statementText: ed.text, missing, evidence: evid });
      try { await navigator.clipboard.writeText(prompt); toast('프롬프트를 복사했어요. Claude 대화창에 붙여넣으세요.', 'success'); } catch { toast('복사하지 못했습니다. 아래 칸에서 직접 복사해 주세요.', 'error'); ta.value = prompt; }
    } }, '📋 프롬프트 복사'));
    const ta = el('textarea', { class: 'nm-input cs-ta', rows: '6', placeholder: 'Claude가 준 답변을 여기에 붙여넣으세요.' });
    det.append(ta, el('div', { class: 'row', style: 'gap:6px; margin-top:6px' }, [
      el('button', { class: 'nm-btn', onclick: () => { if (!ta.value.trim()) return; if (!confirmDialog('현재 작성본을 이 답변으로 바꿀까요? (바꾼 뒤 저장하기 전에는 이전 저장 버전이 그대로 남아 있습니다)')) return; ed.text = ta.value.trim(); ed.dirty = true; scheduleAuto(); redrawEditor(); } }, '덮어쓰기로 반영'),
      el('button', { class: 'nm-btn', onclick: () => { if (!ta.value.trim()) return; ed.text = `${ed.text.replace(/\s+$/, '')}\n\n${ta.value.trim()}\n`; ed.dirty = true; scheduleAuto(); redrawEditor(); } }, '끝에 추가'),
    ]));
    return det;
  }

  function versionsPanel() {
    const box = el('div', { class: 'cs-vers' });
    if (!ed.id) { box.append(el('h4', { style: 'margin:0 0 6px' }, '🕘 버전 이력'), el('div', { class: 'text-muted', style: 'font-size:12px' }, '아직 저장한 버전이 없습니다. [저장]을 누르면 V1 이 만들어집니다.')); return box; }
    const all = versionsOf(ed.id).slice().sort((a, b) => b.version_no - a.version_no);
    const liveV = all.filter((v) => !v.deleted_at); const shown = showDeleted ? all : liveV;
    const { first, latest } = SV.firstLatest(all);
    const ids = shown.map((v) => v.id);
    const allOn = ids.length && ids.every((i) => verSel.has(i));
    const selAll = el('input', { type: 'checkbox', title: '전체 선택/해제' }); selAll.checked = !!allOn;
    selAll.addEventListener('change', () => { if (selAll.checked) ids.forEach((i) => verSel.add(i)); else ids.forEach((i) => verSel.delete(i)); renderVersions(); });
    const selN = [...verSel].filter((i) => ids.includes(i));
    const selLive = selN.filter((i) => !all.find((v) => v.id === i).deleted_at);
    const selDel = selN.filter((i) => all.find((v) => v.id === i).deleted_at);
    box.append(el('div', { class: 'row row--between' }, [el('h4', { style: 'margin:0' }, `🕘 버전 이력 (${liveV.length}개)`), el('label', { class: 'cs-inline text-muted', style: 'font-size:12px' }, [(() => { const c = el('input', { type: 'checkbox' }); c.checked = showDeleted; c.addEventListener('change', () => { showDeleted = c.checked; renderVersions(); }); return c; })(), ' 삭제된 버전도 보기'])]));
    box.append(el('div', { class: 'cs-bulk' }, [
      el('label', { class: 'cs-inline' }, [selAll, ' 전체 선택/해제']),
      el('span', { class: 'text-muted' }, `선택 ${selN.length}개`),
      el('button', { class: 'nm-btn nm-btn--danger', disabled: selLive.length ? undefined : true, onclick: () => deleteVersions(selLive) }, '선택 삭제'),
      selDel.length ? el('button', { class: 'nm-btn', onclick: () => restoreVersions(selDel) }, '선택 복원') : null,
    ]));
    if (!shown.length) box.append(el('div', { class: 'text-muted', style: 'font-size:12px' }, '표시할 버전이 없습니다.'));
    box.append(el('div', { class: 'cs-verlist' }, shown.map((v) => {
      const cb = el('input', { type: 'checkbox' }); cb.checked = verSel.has(v.id);
      cb.addEventListener('change', () => { if (cb.checked) verSel.add(v.id); else verSel.delete(v.id); renderVersions(); });
      return el('div', { class: `cs-ver ${v.deleted_at ? 'is-deleted' : ''}`, 'data-ver': v.version_no }, [
        cb,
        el('div', { class: 'cs-ver__main' }, [
          el('div', {}, [el('strong', {}, `V${v.version_no}`), first && v.id === first.id ? el('span', { class: 'cs-chip is-evi' }, '최초') : null, latest && v.id === latest.id ? el('span', { class: 'cs-chip is-hit' }, '최신') : null, v.deleted_at ? el('span', { class: 'cs-chip is-miss' }, '삭제됨') : null, typeof (v.match_score || {}).score === 'number' ? el('span', { class: 'text-muted', style: 'font-size:11px; margin-left:6px' }, `${v.match_score.mode === 'ai' ? '정밀' : '키워드'} ${fmt1(v.match_score.score)}`) : null]),
          el('div', { class: 'text-muted', style: 'font-size:11px' }, `${fmtTime(v.created_at)}${v.note ? ' · ' + v.note : ''}`),
        ]),
        el('div', { class: 'cs-ver__btns' }, [
          v.deleted_at ? null : el('button', { class: 'nm-btn', title: '이 버전을 편집기로 불러옵니다(저장하면 새 버전)', onclick: () => loadVersion(v) }, '불러오기'),
          v.deleted_at ? null : el('button', { class: 'nm-btn', onclick: () => compareVersion(v, all) }, '비교'),
          !v.deleted_at && v.match_score && Array.isArray(v.match_score.items) ? el('button', { class: 'nm-btn', title: '이 버전을 저장할 때의 정밀 평가 결과', onclick: () => showSavedEval(v) }, '평가') : null,
          v.deleted_at ? null : el('button', { class: 'nm-btn', title: '이 버전을 docx로', onclick: () => exportDocx(v.body, v.version_no) }, '📄'),
          v.deleted_at ? el('button', { class: 'nm-btn', onclick: () => restoreVersions([v.id]) }, '복원') : el('button', { class: 'nm-btn nm-btn--danger', onclick: () => deleteVersions([v.id]) }, '삭제'),
        ]),
      ]);
    })));
    box.append(el('p', { class: 'text-muted', style: 'font-size:11px; margin-top:8px' }, '※ 저장한 버전은 바뀌지 않습니다. "불러오기"로 고친 뒤 저장하면 새 버전이 만들어지고, 삭제는 숨김 처리라 "삭제된 버전도 보기"에서 복원할 수 있습니다.'));
    return box;
  }
  async function deleteVersions(ids) {
    if (!ids.length || !confirmDialog(`${ids.length}개 버전을 삭제할까요? (숨김 처리 — 복원할 수 있습니다)`)) return;
    try { await appState.setCareerStatementVersionsDeleted(ids, true); ids.forEach((i) => verSel.delete(i)); const l = SV.firstLatest(versionsOf(ed.id)).latest; await appState.updateCareerStatement(ed.id, { statement_text: l ? l.body : '', latest_version_no: l ? l.version_no : 0 }); toast('삭제했어요.', 'success'); renderVersions(); } catch (e) { toast(e.message || '삭제하지 못했습니다.', 'error'); }
  }
  async function restoreVersions(ids) {
    try { await appState.setCareerStatementVersionsDeleted(ids, false); ids.forEach((i) => verSel.delete(i)); const l = SV.firstLatest(versionsOf(ed.id)).latest; if (l) await appState.updateCareerStatement(ed.id, { statement_text: l.body, latest_version_no: l.version_no }); toast('복원했어요.', 'success'); renderVersions(); } catch (e) { toast(e.message || '복원하지 못했습니다.', 'error'); }
  }
  function loadVersion(v) {
    if (ed.dirty && !confirmDialog('저장하지 않은 변경이 사라집니다. V' + v.version_no + ' 을(를) 불러올까요?')) return;
    ed.text = v.body; ed.loadedFrom = v.version_no; ed.dirty = true; ed.fromDraft = false; scheduleAuto(); redrawEditor();
  }
  function compareVersion(v, all) {
    const live = all.filter((x) => !x.deleted_at).sort((a, b) => a.version_no - b.version_no);
    const idx = live.findIndex((x) => x.id === v.id); const prev = idx > 0 ? live[idx - 1] : null;
    openModal({ title: `V${v.version_no} ${prev ? `← V${prev.version_no} 과(와) 비교` : '(이전 버전 없음)'}`, contentBuilder(body) {
      const d = SV.diffLines(prev ? prev.body : '', v.body);
      body.append(el('div', { class: 'cs-diff' }, d.map((x) => el('div', { class: `cs-diff__l is-${x.t}` }, `${x.t === 'add' ? '+ ' : x.t === 'del' ? '- ' : '  '}${x.text}`))));
      body.append(el('p', { class: 'text-muted', style: 'font-size:11px' }, '+ 초록: 이 버전에서 추가된 줄 / - 빨강: 이전 버전에서 빠진 줄'));
    } });
  }

  function showSavedEval(v) {
    const m = v.match_score; const order = { must: 0, duty: 1, preferred: 2 };
    window.openModal({ title: `V${v.version_no} 저장 당시 정밀 평가 — ${fmt1(m.score)}점`, width: '760px', contentBuilder(body) {
      body.append(el('div', { class: 'text-muted', style: 'font-size:12px' }, `모델 ${m.model || '-'} · ${fmtTime(m.at)} · 필수 ${m.must || '-'}${m.capped ? ' · 필수 미충족 상한 적용' : ''}`));
      if (m.posting && m.posting.education) body.append(el('div', { style: 'margin:6px 0; font-size:13px' }, `공고 해석 — 학력: ${AM.LEVEL_LABEL[m.posting.education.level] || '-'}${m.posting.education.quote ? ` ("${m.posting.education.quote}")` : ''} / 경력: ${m.posting.experience && m.posting.experience.minYears ? m.posting.experience.minYears + '년 이상' : '없음'}`));
      body.append(el('div', { class: 'cs-reqs', style: 'max-height:50vh' }, m.items.slice().sort((x, y) => order[x.tier] - order[y.tier]).map((it) => el('div', { class: `cs-req is-${it.status}` }, [el('span', { class: `cs-chip ${it.status === 'met' ? 'is-hit' : it.status === 'partial' ? 'is-syn' : 'is-miss'}` }, it.status === 'met' ? '충족' : it.status === 'partial' ? '부분' : '근거 없음'), el('span', { class: 'cs-chip' }, `${AM.TIER_LABEL[it.tier] || ''}`), ' ', el('strong', {}, it.text), it.evidence ? el('div', { class: 'text-muted cs-req__ev' }, `근거: "${it.evidence}"`) : null]))));
    } });
  }
  function renderVersions() { const h = host && host.querySelector('.cs-vers-host'); if (h) h.replaceChildren(versionsPanel()); refreshHeader(); }
  function redrawEditor() { if (view === 'editor') draw(); }

  function editor() {
    const c0 = compute();
    const wrap = el('div', { class: 'cs-editor' });
    const isBase = ed.kind === 'base';
    const latest = ed.id ? SV.firstLatest(versionsOf(ed.id)).latest : null;
    const field = (label, key, type, ph) => el('label', { class: 'cs-field' }, [el('span', {}, label), (() => { const i = el('input', { class: 'nm-input', type: type || 'text', placeholder: ph || '' }); i.value = ed[key]; i.addEventListener('input', () => { ed[key] = i.value; ed.dirty = true; refreshHeader(); scheduleAuto(); }); i.addEventListener('change', () => { ed[key] = i.value; ed.dirty = true; scheduleAuto(); }); return i; })()]);
    const statusSel = el('label', { class: 'cs-field' }, [el('span', {}, '진행 상태'), (() => { const s = el('select', { class: 'nm-input' }, Object.entries(SV.STATUS).map(([k, l]) => el('option', { value: k }, l))); s.value = ed.status; s.addEventListener('change', () => { ed.status = s.value; ed.dirty = true; scheduleAuto(); refreshHeader(); }); return s; })()]);
    wrap.append(el('div', { class: 'cs-head' }, [
      el('button', { class: 'nm-btn', onclick: backToList }, '← 목록'),
      el('strong', { class: 'cs-h1' }, isBase ? '📌 기준 경력기술서' : (ed.id ? `📋 ${ed.company || '지원 건'} · ${ed.position || ''}` : '📋 새 지원 건')),
      el('span', { class: 'cs-draftstate' }, ''),
      el('span', { style: 'flex:1' }),
      el('button', { class: 'nm-btn', onclick: () => saveDraft(true) }, '📝 임시저장'),
      el('button', { class: 'nm-btn nm-btn--primary', onclick: saveVersion }, `💾 저장 (V${SV.nextVersionNo(ed.id ? versionsOf(ed.id) : [])}로)`),
      el('button', { class: 'nm-btn', onclick: () => exportDocx(ed.text, null) }, '📄 docx (현재 작성본)'),
      el('button', { class: 'nm-btn', onclick: sendToForm }, '📎 지정 양식으로 채우기'),
    ]));
    if (ed.fromDraft) wrap.append(el('div', { class: 'cs-banner' }, [`임시저장본을 불러왔어요${latest ? ` (마지막 저장은 V${latest.version_no})` : ''}. `, latest ? el('button', { class: 'nm-btn', onclick: () => { if (!confirmDialog('임시저장본을 버리고 최신 저장 버전으로 되돌릴까요?')) return; ed.text = latest.body; ed.fromDraft = false; ed.dirty = true; scheduleAuto(); redrawEditor(); } }, '최신 저장본으로 되돌리기') : null]));
    if (ed.loadedFrom) wrap.append(el('div', { class: 'cs-banner' }, `V${ed.loadedFrom} 을(를) 불러와 수정 중입니다. 저장하면 새 버전이 만들어집니다.`));
    if (ed.sourceNote && !ed.id) wrap.append(el('div', { class: 'cs-banner' }, `출발점: ${ed.sourceNote}`));
    if (isBase && latest && SV.baseIsStale(careerRows(), latest)) wrap.append(el('div', { class: 'cs-banner cs-banner--warn' }, ['경력 탭의 기록이 마지막 저장 이후 바뀌었습니다. ', el('button', { class: 'nm-btn', onclick: () => { if (!confirmDialog('현재 작성본을 경력 탭 기록으로 만든 새 초안으로 바꿀까요? (저장 전까지 기존 버전은 그대로입니다)')) return; ed.text = SL.buildDraft(appState.career.experiences, { CL, todayIso: todayISO() }); ed.dirty = true; scheduleAuto(); redrawEditor(); } }, '경력 기록으로 초안 다시 만들기')]));
    if (!isBase) wrap.append(el('div', { class: 'cs-grid4' }, [field('지원 회사', 'company', 'text', '예: 가나다㈜'), field('지원 직무', 'position', 'text', '예: 백엔드 개발자'), field('제출 마감일', 'deadline', 'date'), statusSel]));
    if (!isBase) wrap.append(el('div', { class: 'cs-grid1' }, [field('채용 공고 주소(선택)', 'jobUrl', 'url', 'https://...')]));
    const jdBox = el('textarea', { class: 'nm-input cs-ta', rows: '14', placeholder: '채용 공고를 그대로 붙여넣으세요.\n[담당업무] / [자격요건] / [우대사항] / [채용조건] 머리말이 있으면 항목별로 가중치를 다르게 반영합니다.\n(필수 3 · 담당업무 2 · 우대 1) — 공고 원문은 이 지원 건에 함께 보관됩니다.' });
    jdBox.value = ed.jd;
    const stBox = el('textarea', { class: 'nm-input cs-ta cs-ta--main', rows: '18', placeholder: '경력기술서를 작성하세요.' }); stBox.value = ed.text;
    const panelHost = el('div', { class: 'cs-panel-host' }); // 키워드 점검(AI 키 없을 때만)
    const aiHost = el('div', { class: 'cs-ai-host' }); aiHostRef = aiHost;
    const deepHost = el('div', { class: 'cs-deep-host' }); deepHostRef = deepHost;
    let t = null; const redrawPanel = () => { if (hasAi()) panelHost.replaceChildren(); else panelHost.replaceChildren(scorePanel(compute())); }; kwRedraw = redrawPanel;
    const refresh = () => { clearTimeout(t); t = setTimeout(() => { const keep = document.activeElement; redrawPanel(); if (keep && keep.focus && document.contains(keep)) keep.focus(); }, 250); };
    jdBox.addEventListener('input', () => { ed.jd = jdBox.value; ed.dirty = true; refreshHeader(); refresh(); scheduleAuto(); });
    stBox.addEventListener('input', () => { ed.text = stBox.value; ed.dirty = true; refreshHeader(); refresh(); scheduleAuto(); });
    redrawPanel(); drawAi(); if (!isBase) drawDeep();
    const memo = el('input', { class: 'nm-input', placeholder: '이번 저장의 변경 메모(선택) — 예: 공고의 Python 경험 강조' }); memo.value = ed.note; memo.addEventListener('input', () => { ed.note = memo.value; });
    wrap.append(el('div', { class: 'cs-cols' }, [
      el('div', {}, [
        isBase ? null : el('h4', { style: 'margin:0 0 6px' }, '채용 공고 (원문 붙여넣기)'), isBase ? null : jdBox,
        el('div', { class: 'row', style: 'gap:6px; flex-wrap:wrap; margin:12px 0 6px; align-items:center' }, [
          el('h4', { style: 'margin:0' }, isBase ? '경력기술서(기준본)' : '경력기술서'),
          isBase
            ? el('button', { class: 'nm-btn', title: '내 경력 탭의 기록으로 새 초안을 만듭니다(기준본을 처음 만들거나 경력이 바뀌었을 때)', onclick: () => { const d = SL.buildDraft(appState.career.experiences, { CL, todayIso: todayISO() }); if (!d) { toast('먼저 "경력" 탭에 경력을 등록해 주세요.', 'error'); return; } if (ed.text.trim() && !confirmDialog('현재 내용을 경력 기록 기반 새 초안으로 바꿀까요? (저장하기 전에는 기존 버전이 그대로 남습니다)')) return; ed.text = d; ed.dirty = true; scheduleAuto(); redrawEditor(); } }, '📥 경력 기록으로 초안 만들기')
            : el('button', { class: 'nm-btn', title: '기준 경력기술서의 최신 저장 버전 본문을 가져옵니다', onclick: () => { const bl = baseLatest(); if (!bl) { toast('기준 경력기술서가 아직 없습니다. "📌 기준 경력기술서"에서 먼저 만들어 저장해 주세요.', 'error'); return; } if (ed.text.trim() && ed.text !== bl.body && !confirmDialog(`현재 내용을 기준 경력기술서 최신본(V${bl.version_no})으로 바꿀까요? (저장하기 전에는 기존 버전이 그대로 남습니다)`)) return; ed.text = bl.body; ed.sourceNote = `기준본 V${bl.version_no}에서 다시 불러옴`; ed.dirty = true; scheduleAuto(); redrawEditor(); toast(`기준 경력기술서 최신본(V${bl.version_no})을 불러왔어요.`, 'success'); } }, `📌 기준 경력기술서 최신본 불러오기${baseLatest() ? ` (V${baseLatest().version_no})` : ''}`),
          el('button', { class: 'nm-btn', onclick: async () => { try { await navigator.clipboard.writeText(ed.text); toast('복사했어요.', 'success'); } catch { toast('복사하지 못했습니다. 직접 선택해 복사해 주세요.', 'error'); } } }, '📋 복사'),
        ]),
        stBox,
        el('div', { style: 'margin-top:6px' }, memo),
        isBase ? null : el('div', { class: 'cs-vers-host', style: 'margin-top:14px' }, versionsPanel()),
      ]),
      isBase ? el('div', {}, [el('div', { class: 'cs-banner' }, '기준본은 채용 공고 없이 작성합니다. 지원 건에서 공고를 붙여넣으면 이 기준본과의 매칭도가 계산됩니다.'), el('div', { class: 'cs-vers-host', style: 'margin-top:10px' }, versionsPanel())]) : el('div', {}, [deepHost, aiHost, panelHost]),
    ]));
    setTimeout(refreshHeader, 0);
    return wrap;
  }

  function draw() {
    if (!host) return;
    host.replaceChildren(view === 'editor' && ed ? editor() : list());
  }
  window.renderCareerStatements = function (h) { host = h; if (view === 'editor' && !ed) view = 'list'; draw(); };
})();
