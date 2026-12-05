// 이력/경력 › 📝 경력기술서 (v7.38.0)
//  · 내 경력 기록으로 회사별 경력기술서 초안을 만들고, 지원할 회사의 채용 공고를 붙여넣으면
//    자격요건·담당업무·우대사항·경력연수·학력을 기준으로 "매칭도(0~100)"를 계산한다.
//  · 기술서를 고칠 때마다 매칭도가 즉시 다시 계산되고, "수정 전 → 현재"의 변화를 숫자로 보여 준다.
//  · 모든 분석은 브라우저 안에서만 한다(공고·경력 내용을 외부로 보내지 않는다). 규칙 기반이라 의미 이해는 하지 못한다 — 화면에 한계를 명시한다.
(function () {
  const { appState, el, toast, confirmDialog, todayISO } = window;
  const SL = window.StatementLogic;
  const CL = window.CareerLogic;

  // 편집 세션(탭을 오가거나 저장 후 다시 그려져도 입력이 사라지지 않게 모듈에 보관)
  let sel = null; // null=목록, 'new' 또는 문서 id
  let ed = null;  // { id, title, company, position, jd, text, original, baseline, dirty }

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
  function eduMax() {
    return Math.max(0, ...((appState.career && appState.career.education) || []).filter((r) => !/재학|휴학|중퇴/.test(r.status || '')).map((r) => SL.eduRank(`${r.degree || ''} ${r.school_name || ''}`)));
  }
  function months() { return CL.totalExperience(((appState.career && appState.career.experiences) || []), todayISO()).months; }
  function compute() {
    const jd = SL.analyzeJd(ed.jd);
    const ev = evidence();
    const res = SL.scoreMatch(jd, { statementText: ed.text, evidenceText: ev.map((e) => e.text).join('\n'), months: months(), eduMax: eduMax() });
    return { jd, res, ev, sug: SL.suggest(res, { evidenceLines: ev, statementText: ed.text }) };
  }
  const fmt = (n) => (n == null ? '-' : `${Number(n).toFixed(1)}`);
  const tone = (n) => (n >= 75 ? 'good' : n >= 50 ? 'mid' : 'low');

  function toList() { sel = null; ed = null; window.__careerStatementRedraw && window.__careerStatementRedraw(); }

  function openDoc(id) {
    if (id === 'new') ed = { id: null, title: '', company: '', position: '', jd: '', text: '', original: '', baseline: null, dirty: false };
    else {
      const r = (appState.careerStatements || []).find((x) => x.id === id);
      if (!r) return;
      const b = r.baseline_score && typeof r.baseline_score.score === 'number' ? r.baseline_score : null;
      ed = { id: r.id, title: r.title || '', company: r.company_name || '', position: r.position_title || '', jd: r.jd_text || '', text: r.statement_text || '', original: r.original_text || '', baseline: b, dirty: false };
    }
    sel = id; window.__careerStatementRedraw && window.__careerStatementRedraw();
  }

  async function save(host) {
    if (!ed.title.trim()) { toast('제목(예: 가나다㈜ 백엔드 지원)을 입력해 주세요.', 'error'); return; }
    const { res } = compute();
    // 수정 전 기준이 아직 없으면 지금 상태를 기준으로 기록한다(첫 저장).
    if (!ed.baseline && ed.jd.trim() && ed.text.trim()) { ed.baseline = { score: res.score, potential: res.potential, at: new Date().toISOString() }; ed.original = ed.text; }
    const payload = { title: ed.title.trim(), company_name: ed.company.trim() || null, position_title: ed.position.trim() || null, jd_text: ed.jd, statement_text: ed.text, original_text: ed.original || '', baseline_score: ed.baseline || {} };
    try {
      if (ed.id) await appState.updateCareerStatement(ed.id, payload);
      else { const row = await appState.addCareerStatement(payload); ed.id = row.id; sel = row.id; }
      ed.dirty = false; toast('경력기술서를 저장했어요.', 'success'); draw(host);
    } catch (e) { toast(e.message || '저장하지 못했습니다.', 'error'); }
  }

  function chip(it) {
    const cls = it.hit >= 1 ? 'is-hit' : it.hit > 0 ? 'is-syn' : it.potential > 0 ? 'is-evi' : 'is-miss';
    const tip = it.hit >= 1 ? '기술서에 있음' : it.hit > 0 ? `표현 다름: 기술서의 "${it.statement.found}"` : it.potential > 0 ? '경력 기록엔 있으나 기술서엔 없음' : '근거 없음';
    return el('span', { class: `cs-chip ${cls}`, title: `${SL.SECTION_LABEL[it.section]} · ${tip}` }, it.term);
  }

  function scorePanel(c) {
    const { res, sug } = c;
    const base = ed.baseline;
    const cur = res.score;
    const delta = base ? Math.round((cur - base.score) * 10) / 10 : null;
    const bar = (v, label, sub) => el('div', { class: 'cs-bar' }, [
      el('div', { class: 'cs-bar__top' }, [el('span', {}, label), el('strong', {}, v == null ? '-' : `${fmt(v)}점`)]),
      el('div', { class: 'cs-bar__track' }, el('div', { class: `cs-bar__fill is-${tone(v || 0)}`, style: `width:${Math.max(0, Math.min(100, v || 0))}%` })),
      sub ? el('div', { class: 'text-muted', style: 'font-size:11px' }, sub) : null,
    ]);
    const panel = el('div', { class: 'cs-panel' });
    panel.append(el('div', { class: 'cs-scores' }, [
      el('div', { class: 'cs-score' }, [el('div', { class: 'cs-score__lab' }, '수정 전'), el('div', { class: 'cs-score__num' }, base ? fmt(base.score) : '—')]),
      el('div', { class: 'cs-arrow' }, '→'),
      el('div', { class: 'cs-score cs-score--cur' }, [el('div', { class: 'cs-score__lab' }, '현재 매칭도'), el('div', { class: `cs-score__num is-${tone(cur)}` }, fmt(cur))]),
      el('div', { class: `cs-delta ${delta == null ? '' : delta > 0 ? 'is-up' : delta < 0 ? 'is-down' : ''}` }, delta == null ? '수정 전 기준 없음' : `${delta > 0 ? '▲' : delta < 0 ? '▼' : '='} ${Math.abs(delta)}점`),
    ]));
    panel.append(
      bar(res.potential, '잠재 매칭도 (내 경력 기록까지 반영하면)', `현재와의 차이 ${fmt(res.potential - cur)}점 = 기록에 근거가 있는데 기술서에 아직 안 쓴 내용`),
      el('div', { class: 'cs-sub' }, ['required', 'duties', 'preferred'].map((k) => el('div', { class: 'cs-sub__i' }, [el('div', { class: 'text-muted', style: 'font-size:11px' }, `${SL.SECTION_LABEL[k]}(${res.bySection[k].count})`), el('strong', {}, res.bySection[k].pct == null ? '-' : `${fmt(res.bySection[k].pct)}`)]))),
    );
    const conds = [];
    if (res.years) conds.push(`경력 ${res.years.required}년 이상 요구 · 내 경력 ${res.years.have}년 → ${res.years.score >= 1 ? '충족 ✅' : `부족 ❌ (달성 ${Math.round(res.years.score * 100)}%)`}`);
    if (res.edu) conds.push(`학력 ${res.edu.required} 이상 요구 → ${res.edu.ok ? '충족 ✅' : '확인 필요 ⚠️ (학력 기록의 학위/전공에 학사·석사 등을 적어 주세요)'}`);
    if (conds.length) panel.append(el('ul', { class: 'cs-conds' }, conds.map((t) => el('li', {}, t))));
    if (ed.jd.trim() && !res.items.length) panel.append(el('div', { class: 'text-muted' }, '공고에서 키워드를 찾지 못했습니다. 자격요건·우대사항·담당업무 내용을 붙여넣어 주세요.'));
    if (res.items.length) {
      panel.append(el('div', { class: 'cs-legend' }, [el('span', { class: 'cs-chip is-hit' }, '기술서에 있음'), el('span', { class: 'cs-chip is-syn' }, '표현만 다름'), el('span', { class: 'cs-chip is-evi' }, '기록엔 있음'), el('span', { class: 'cs-chip is-miss' }, '근거 없음')]));
      panel.append(el('div', { class: 'cs-chips' }, res.items.map(chip)));
    }
    if (sug.length) {
      panel.append(el('h4', { style: 'margin:14px 0 6px' }, '✍️ 문구 수정 제안'));
      panel.append(el('div', { class: 'cs-sugs' }, sug.map((s) => el('div', { class: `cs-sug cs-sug--${s.kind}` }, [
        el('div', { class: 'cs-sug__tag' }, s.kind === 'reword' ? '표현 맞춤' : s.kind === 'add' ? '근거 문장 추가' : '보완 필요'),
        el('div', { class: 'cs-sug__txt' }, s.text),
        s.apply ? el('button', { class: 'nm-btn', onclick: () => { ed.text = SL.applySuggestion(ed.text, s); ed.dirty = true; draw(window.__careerStatementHost); } }, '적용') : null,
      ]))));
    }
    panel.append(el('p', { class: 'text-muted', style: 'font-size:11px; margin-top:12px' }, '※ 키워드·표현 일치로 계산하는 규칙 기반 분석입니다(의미를 이해하는 AI 평가가 아님). 점수를 올리려고 경력에 없는 내용을 쓰지 마세요 — "근거 없음"은 실제 경험을 기록에 먼저 추가하라는 뜻입니다.'));
    return panel;
  }

  function editor(host) {
    const c = compute();
    const wrap = el('div', { class: 'cs-editor' });
    const input = (label, key, ph) => el('label', { class: 'cs-field' }, [el('span', {}, label), (() => { const i = el('input', { class: 'nm-input', placeholder: ph || '' }); i.value = ed[key]; i.addEventListener('input', () => { ed[key] = i.value; ed.dirty = true; }); return i; })()]);
    wrap.append(
      el('div', { class: 'row', style: 'gap:8px; margin-bottom:10px' }, [
        el('button', { class: 'nm-btn', onclick: () => { if (ed.dirty && !confirmDialog('저장하지 않은 변경이 있습니다. 목록으로 돌아갈까요?')) return; toList(); } }, '← 목록'),
        el('button', { class: 'nm-btn nm-btn--primary', onclick: () => save(host) }, ed.dirty ? '💾 저장 *' : '💾 저장'),
        el('button', { class: 'nm-btn', title: '현재 기술서 상태를 "수정 전" 점수로 기록합니다', onclick: () => { const now = compute().res; ed.baseline = { score: now.score, potential: now.potential, at: new Date().toISOString() }; ed.original = ed.text; ed.dirty = true; draw(host); toast('현재 상태를 수정 전 기준으로 기록했어요. 저장하면 유지됩니다.', 'success'); } }, '🎯 지금을 "수정 전"으로 기록'),
      ]),
      el('div', { class: 'cs-grid3' }, [input('제목', 'title', '예: 가나다㈜ 백엔드 지원'), input('지원 회사', 'company'), input('지원 직무', 'position')]),
    );
    const jdBox = el('textarea', { class: 'nm-input cs-ta', rows: '16', placeholder: '채용 공고를 그대로 붙여넣으세요.\n[담당업무] / [자격요건] / [우대사항] / [채용조건] 머리말이 있으면 항목별로 가중치를 다르게 반영합니다.\n(필수 3 · 담당업무 2 · 우대 1)' });
    jdBox.value = ed.jd;
    const stBox = el('textarea', { class: 'nm-input cs-ta', rows: '16', placeholder: '경력기술서를 작성하거나 "경력에서 초안 만들기"를 눌러 시작하세요.' });
    stBox.value = ed.text;
    let t = null;
    const refresh = () => { clearTimeout(t); t = setTimeout(() => { const pos = [document.activeElement === jdBox ? 'jd' : document.activeElement === stBox ? 'st' : null, (document.activeElement || {}).selectionStart]; redrawPanel(); void pos; }, 250); };
    jdBox.addEventListener('input', () => { ed.jd = jdBox.value; ed.dirty = true; refresh(); });
    stBox.addEventListener('input', () => { ed.text = stBox.value; ed.dirty = true; refresh(); });
    const panelHost = el('div', { class: 'cs-panel-host' });
    function redrawPanel() { panelHost.replaceChildren(scorePanel(compute())); }
    redrawPanel();
    wrap.append(el('div', { class: 'cs-cols' }, [
      el('div', {}, [el('h4', { style: 'margin:0 0 6px' }, '① 채용 공고'), jdBox,
        el('h4', { style: 'margin:14px 0 6px' }, '② 경력기술서'),
        el('div', { class: 'row', style: 'gap:6px; flex-wrap:wrap; margin-bottom:6px' }, [
          el('button', { class: 'nm-btn', onclick: () => { const d = SL.buildDraft(appState.career.experiences, { CL, todayIso: todayISO() }); if (!d) { toast('먼저 "경력" 탭에 경력을 등록해 주세요.', 'error'); return; } if (ed.text.trim() && !confirmDialog('현재 내용을 경력 기록 기반 초안으로 바꿀까요?')) return; ed.text = d; ed.dirty = true; draw(host); } }, '📥 경력에서 초안 만들기'),
          el('button', { class: 'nm-btn', onclick: async () => { try { await navigator.clipboard.writeText(ed.text); toast('복사했어요.', 'success'); } catch { toast('복사하지 못했습니다. 직접 선택해 복사해 주세요.', 'error'); } } }, '📋 복사'),
          el('button', { class: 'nm-btn', onclick: () => { const b = new Blob(['﻿' + ed.text], { type: 'text/plain;charset=utf-8' }); const u = URL.createObjectURL(b); const a = document.createElement('a'); a.href = u; a.download = `경력기술서_${(ed.company || ed.title || '초안').replace(/[\\/:*?"<>|]/g, '')}.txt`; a.click(); URL.revokeObjectURL(u); } }, '⬇ .txt'),
        ]),
        stBox]),
      panelHost,
    ]));
    return wrap;
  }

  function list(host) {
    const rows = appState.careerStatements || [];
    const wrap = el('div', {});
    wrap.append(el('div', { class: 'row row--between', style: 'margin-bottom:10px' }, [
      el('p', { class: 'text-muted', style: 'margin:0; font-size:13px' }, '지원할 회사의 채용 공고를 붙여넣으면 내 경력과의 매칭도를 숫자로 보여 주고, 기술서 문구를 고쳐 가며 점수 변화를 확인할 수 있어요.'),
      el('button', { class: 'nm-btn nm-btn--primary', onclick: () => openDoc('new') }, '+ 새 경력기술서'),
    ]));
    if (!rows.length) { wrap.append(el('div', { class: 'empty-state' }, '아직 경력기술서가 없습니다. "+ 새 경력기술서"로 시작하세요. (처음이면 Supabase에서 0034 마이그레이션을 1회 실행해야 저장됩니다.)')); return wrap; }
    wrap.append(el('div', { class: 'item-list' }, rows.filter((r) => !r.deleted_at).map((r) => {
      const jd = SL.analyzeJd(r.jd_text || '');
      const res = SL.scoreMatch(jd, { statementText: r.statement_text, evidenceText: evidence().map((e) => e.text).join('\n'), months: months(), eduMax: eduMax() });
      const b = r.baseline_score && typeof r.baseline_score.score === 'number' ? r.baseline_score.score : null;
      return el('div', { class: 'item-row', style: 'cursor:pointer', onclick: () => openDoc(r.id) }, [
        el('div', { class: 'item-row__main' }, [
          el('div', { style: 'font-weight:600' }, r.title),
          el('div', { class: 'text-muted', style: 'font-size:12px' }, [r.company_name, r.position_title].filter(Boolean).join(' · ') || '-'),
        ]),
        el('div', { class: 'text-muted', style: 'font-size:12px; text-align:right' }, [b != null ? `수정 전 ${fmt(b)} → ` : '', el('strong', { class: `cs-score__num is-${tone(res.score)}`, style: 'font-size:16px' }, `${fmt(res.score)}점`)]),
        el('button', { class: 'nm-btn nm-btn--icon', title: '삭제', onclick: async (e) => { e.stopPropagation(); if (!confirmDialog(`"${r.title}"을(를) 삭제할까요?`)) return; try { await appState.deleteCareerStatements([r.id]); toast('삭제했어요.', 'success'); } catch (err) { toast(err.message || '삭제하지 못했습니다.', 'error'); } } }, '🗑'),
      ]);
    })));
    return wrap;
  }

  function draw(host) {
    window.__careerStatementHost = host;
    window.__careerStatementRedraw = () => draw(host);
    host.replaceChildren(sel === null ? list(host) : editor(host));
  }

  function renderCareerStatements(host) { draw(host); }
  window.renderCareerStatements = renderCareerStatements;
})();
