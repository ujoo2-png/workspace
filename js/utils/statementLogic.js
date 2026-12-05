// 경력기술서 · 지원 공고 매칭 순수 로직 (v7.38.0) — 부작용 없는 함수만(Node 단위 테스트 대상).
// 모든 계산은 브라우저 안에서만 한다(공고·경력 내용을 외부로 보내지 않는다).
//
// ※ 정직한 한계: 이 분석은 "키워드·표현 일치" 기반의 규칙 계산이다. 의미를 이해하는 AI 평가가 아니므로
//    (1) 공고에 쓰인 핵심 표현이 기술서에 들어 있는지, (2) 근무 연수·학력 조건을 충족하는지를 숫자로 보여 주고,
//    (3) 내 경력 기록에 근거가 있는데 기술서에 빠진 내용, 표현만 다른 내용을 찾아 문구를 제안한다.
//    경력에 없는 내용을 만들어 쓰도록 권하지 않는다.
// 일반 <script>로 로드되면 window.StatementLogic 로 등록된다.
(function () {
  const SECTION_WEIGHT = { required: 3, duties: 2, preferred: 1 };
  const SECTION_LABEL = { required: '자격요건', duties: '담당업무', preferred: '우대사항', conditions: '채용조건' };

  const STOP = new Set(('경력 우대 필수 자격 요건 업무 담당 가능 이상 이하 관련 및 등 통한 대한 위한 있는 있음 없음 또는 그리고 모집 채용 지원 신입 사항 내용 기타 해당 분야 수행 경험 능력 사용 활용 이해 보유 우수 가진 갖춘 필요 원활 진행 포함 대해 이에 대한 하는 하고 하며 한다 합니다 입니다 있으며 으로 에서 근무 조건 처우 급여 복리후생 전형 절차 서류 면접 합격 우대사항 자격요건 담당업무 주요업무 년이상 년차 이내 정도 기반 중심 바탕 가능자 가능하신 하신 분 분들 인재 사람 회사 팀 당사 저희 함께 통해 위해 따라 경우 때문 모든 다양한 여러 새로운 최대한 적극 성실 책임감 열정 역량 관심 이상의 학력 졸업 무관').split(/\s+/));
  const JOSA = /(에서의|으로서|에서는|에게는|으로는|으로|에서|에게|까지|부터|이다|하며|하고|하는|하여|합니다|한다|했던|에는|에도|와의|과의|로서|로는|을|를|은|는|이|가|의|에|와|과|로|도|만)$/;
  const NEG_AFTER = { 자바: '스크립트' }; // '자바' 가 '자바스크립트' 안에서 맞았다고 세지 않는다
  const SYN_GROUPS = [
    ['js', 'javascript', '자바스크립트'], ['ts', 'typescript', '타입스크립트'], ['db', 'database', '데이터베이스'], ['postgresql', 'postgres', '포스트그레스'],
    ['ai', '인공지능'], ['ml', '머신러닝', 'machinelearning', '기계학습'], ['pm', '프로젝트매니저', '프로젝트관리', 'projectmanager'], ['qa', '품질보증'], ['품질관리', 'qc'],
    ['ux', '사용자경험'], ['ui', '사용자인터페이스'], ['erp', '전사적자원관리'], ['crm', '고객관계관리'], ['iot', '사물인터넷'], ['api', 'openapi', '오픈api'],
    ['excel', '엑셀'], ['powerpoint', 'ppt', '파워포인트'], ['python', '파이썬'], ['java', '자바'], ['react', '리액트'], ['node', 'nodejs', 'node.js', '노드'],
    ['영업', 'sales', '세일즈'], ['마케팅', 'marketing'], ['기획', 'planning'], ['관리', 'management', '매니지먼트'], ['분석', 'analysis', 'analytics', '애널리틱스'],
    ['리더십', 'leadership', '팀리드', '팀장'], ['커뮤니케이션', 'communication', '의사소통'], ['협업', 'collaboration', '팀워크', '협력'], ['클라우드', 'cloud'],
    ['스마트팜', '스마트농업', '농업iot'], ['센서', 'sensor'], ['대시보드', 'dashboard'], ['자동화', 'automation'], ['보고서', '리포트', 'report'],
  ];
  const SYN = new Map();
  SYN_GROUPS.forEach((g) => g.forEach((w) => SYN.set(w, g)));

  const norm = (s) => String(s || '').normalize('NFKC').toLowerCase();
  const noSpace = (s) => norm(s).replace(/\s+/g, '');
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const isLatin = (t) => /^[a-z0-9+#.\-]+$/.test(t);

  /** 문서에 단어가 들어 있는지(영문은 단어 경계, 한글은 공백 무시 부분 일치). */
  function hasTerm(corpusNorm, corpusNoSpace, term) {
    if (!term) return false;
    if (isLatin(term)) return new RegExp(`(^|[^a-z0-9])${esc(term)}($|[^a-z0-9])`).test(corpusNorm);
    const t = term.replace(/\s+/g, '');
    if (NEG_AFTER[t]) return new RegExp(`${esc(t)}(?!${NEG_AFTER[t]})`).test(corpusNoSpace);
    return corpusNoSpace.includes(t);
  }

  /** 문서 안에서 term 을 찾는다 → { kind:'exact'|'synonym'|null, found } (synonym 이면 실제로 쓰인 표현 found) */
  function findTerm(corpusNorm, corpusNoSpace, term) {
    if (hasTerm(corpusNorm, corpusNoSpace, term)) return { kind: 'exact', found: term };
    const group = SYN.get(term) || SYN.get(term.replace(/\s+/g, ''));
    if (group) for (const w of group) if (w !== term && hasTerm(corpusNorm, corpusNoSpace, w)) return { kind: 'synonym', found: w };
    return { kind: null, found: null };
  }

  function stripJosa(tok) {
    if (/^[가-힣]+$/.test(tok) && tok.length > 2) { const r = tok.replace(JOSA, ''); if (r.length >= 2) return r; }
    return tok;
  }

  function tokensOf(line) {
    const out = [];
    const s = norm(line);
    for (const m of s.matchAll(/[a-z][a-z0-9+#.\-]*[a-z0-9+#]|[a-z]{2}/g)) out.push(m[0].replace(/[.\-]+$/, ''));
    for (const m of s.matchAll(/[가-힣]{2,}/g)) out.push(stripJosa(m[0]));
    return out.filter((t) => t.length >= 2 && !STOP.has(t) && !/^\d+$/.test(t));
  }

  const HEADINGS = [
    { sec: 'preferred', re: /(우대\s*사항|우대|preferred|nice\s*to\s*have|plus)/i },
    { sec: 'required', re: /(자격\s*요건|지원\s*자격|필수\s*(요건|사항|조건)?|자격\s*조건|이런\s*분(들)?(을|이|은)?\s*(찾|원)|requirements?|qualifications?|must\s*have)/i },
    { sec: 'duties', re: /(이런\s*일(을|이)?|함께\s*할\s*일|합류\s*하면|담당\s*업무|주요\s*업무|업무\s*내용|수행\s*업무|하시게\s*될\s*일|하는\s*일|직무\s*내용|responsibilit|what\s*you)/i },
    { sec: 'conditions', re: /(회사\s*소개|기업\s*정보|이런\s*(혜택|복지|환경|곳)|혜택|복지|근무\s*환경|채용\s*조건|근무\s*조건|근무\s*형태|근무\s*지|전형\s*절차|전형|처우|복리\s*후생|급여|채용\s*절차|접수|모집\s*기간)/i },
  ];

  /** 공고 원문을 섹션별 줄로 나눈다. 머리말이 하나도 없으면 전체를 자격요건으로 본다. */
  function splitJd(text) {
    const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const sections = { required: [], duties: [], preferred: [], conditions: [] };
    let cur = null; let sawHeading = false;
    for (const raw of lines) {
      const line = raw.replace(/^[\s\-•·▶▷■□●○◆◇*※\d.)]+/, '').trim();
      const short = line.length <= 24 || /[:：]\s*$/.test(raw);
      // 짧은 줄이라도 "학사 이상 (석·박사 우대)" 같은 내용 줄을 머리말로 오인하지 않게, 머리말 단어가 줄의 절반 이상이거나 콜론으로 끝날 때만 머리말로 본다.
      const head = short ? HEADINGS.find((h) => { const m = h.re.exec(line); return m && (m[0].length >= line.length * 0.45 || /[:：]\s*$/.test(raw) || m.index === 0); }) : null;
      if (head) {
        sawHeading = true; cur = head.sec;
        const rest = line.split(/[:：]/).slice(1).join(':').trim();
        if (rest) sections[cur].push(rest);
        continue;
      }
      // 한 줄 안에 "우대:" 처럼 섞인 경우
      const inline = HEADINGS.find((h) => new RegExp(`^(${h.re.source})\\s*[:：]`, 'i').test(line));
      if (inline) { sawHeading = true; cur = inline.sec; sections[cur].push(line.replace(/^[^:：]*[:：]/, '').trim()); continue; }
      if (line) sections[cur || 'required'].push(line);
    }
    return { sections, sawHeading };
  }

  const LEVELS = [['박사', 5], ['석사', 4], ['학사', 3], ['대졸', 3], ['4년제', 3], ['전문학사', 2], ['초대졸', 2], ['전문대', 2], ['고졸', 1]];

  // 근무지·복리후생·전형 절차·회사 소개 줄은 "요구조건"이 아니다(예: 금천구, 상여금, 가산디지털단지가 보완 필요로 나오던 문제).
  const NOISE_LINE = /(근무지|근무\s*지역|근무\s*장소|근무\s*시간|위치|주소|복리|복지|상여|급여|연봉|주거|식대|휴가|교통비|4대\s*보험|퇴직|전형|서류|면접|제출|접수|마감|회사\s*소개|좋아요|지하철|출근|홈페이지|문의)/;
  const EDU_WORDS = [['박사', 5], ['석사', 4], ['전문학사', 2], ['초대졸', 2], ['전문대', 2], ['학사', 3], ['대졸', 3], ['4년제', 3], ['고졸', 1]];
  /** 학력 요구: 필수/담당업무 줄 중 "학력·학위·졸업" 줄만 보고, "우대" 뒤 문구는 버린다. 여러 학위가 나열되면 가장 낮은 것(예: 학사 또는 석사 → 학사). */
  function detectEducation(sections) {
    for (const line of [...sections.required, ...sections.duties]) {
      if (!/(학력|학위|졸업|대졸|학사|석사|박사)/.test(line)) continue;
      const head = line.split(/우대/)[0];
      if (/무관/.test(head)) return { level: null, label: '', line };
      const lv = EDU_WORDS.filter(([w]) => head.includes(w)).map(([, v]) => v);
      if (lv.length) { const min = Math.min(...lv); const lab = EDU_WORDS.find(([w, v]) => v === min && head.includes(w))[0]; return { level: min, label: lab, line }; }
    }
    return { level: null, label: '', line: '' };
  }

  /** 공고 분석 → 평가할 항목들. */
  function analyzeJd(text) {
    const { sections, sawHeading } = splitJd(text);
    const terms = new Map(); // term → { weight, section, freq }
    for (const sec of ['required', 'duties', 'preferred']) {
      for (const line of sections[sec]) {
        if (NOISE_LINE.test(line)) continue;
        for (const t of tokensOf(line)) {
          const w = SECTION_WEIGHT[sec];
          const prev = terms.get(t);
          if (!prev) terms.set(t, { term: t, weight: w, section: sec, freq: 1 });
          else { prev.freq += 1; if (w > prev.weight) { prev.weight = w; prev.section = sec; } }
        }
      }
    }
    const list = [...terms.values()].map((x) => ({ ...x, weight: x.weight * (1 + Math.min(x.freq - 1, 2) * 0.25) }))
      .sort((a, b) => b.weight - a.weight || a.term.localeCompare(b.term)).slice(0, 40);
    const all = String(text || '');
    const my = /(?:경력|경험)\s*(\d{1,2})\s*년\s*(?:이상|↑)?|(\d{1,2})\s*년\s*이상/.exec(all);
    const requiredYears = my ? Number(my[1] || my[2]) : (/신입/.test(all) && !my ? 0 : null);
    const ed = detectEducation(sections);
    return { terms: list, requiredYears, eduLevel: ed.level, eduLabel: ed.label, eduLine: ed.line, sections, sawHeading };
  }

  function eduRank(text) {
    const t = String(text || '');
    if (/박사/.test(t)) return 5; if (/석사/.test(t)) return 4;
    if (/전문학사|전문대|초대졸|2년제/.test(t)) return 2;
    if (/학사|대졸|4년제|대학교|대학\s*졸/.test(t)) return 3;
    if (/고등학교|고졸/.test(t)) return 1;
    return 0;
  }

  /**
   * 매칭도 계산.
   * @param jd   analyzeJd 결과
   * @param opts { statementText, evidenceText(경력 DB 전체 텍스트), months(총 경력 개월), eduMax(보유 최고 학력 rank) }
   * 현재 매칭도 = 기술서 본문 기준 / 잠재 매칭도 = 기술서 + 경력 기록(근거) 기준.
   */
  function scoreMatch(jd, opts = {}) {
    const stN = norm(opts.statementText); const stS = noSpace(opts.statementText);
    const evN = norm(`${opts.statementText || ''}\n${opts.evidenceText || ''}`); const evS = noSpace(`${opts.statementText || ''}\n${opts.evidenceText || ''}`);
    const items = jd.terms.map((t) => {
      const inStatement = findTerm(stN, stS, t.term);
      const inEvidence = inStatement.kind ? inStatement : findTerm(evN, evS, t.term);
      const credit = (m) => (m.kind === 'exact' ? 1 : m.kind === 'synonym' ? 0.85 : 0);
      return { ...t, statement: inStatement, evidence: inEvidence, hit: credit(inStatement), potential: credit(inEvidence) };
    });
    const parts = [];
    let yearsInfo = null;
    if (jd.requiredYears) {
      const yrs = (opts.months || 0) / 12;
      const s = Math.min(1, yrs / jd.requiredYears);
      yearsInfo = { required: jd.requiredYears, have: Math.round(yrs * 10) / 10, score: s };
      parts.push({ w: 6, cur: s, pot: s });
    }
    let eduInfo = null;
    if (jd.eduLevel) {
      const have = opts.eduMax || 0;
      const s = have >= jd.eduLevel ? 1 : 0;
      eduInfo = { required: jd.eduLabel, ok: s === 1 };
      parts.push({ w: 2, cur: s, pot: s });
    }
    for (const i of items) parts.push({ w: i.weight, cur: i.hit, pot: i.potential });
    const total = parts.reduce((a, p) => a + p.w, 0);
    const pct = (k) => (total ? Math.round((parts.reduce((a, p) => a + p.w * p[k], 0) / total) * 1000) / 10 : 0);
    const bySection = {};
    for (const sec of ['required', 'duties', 'preferred']) {
      const arr = items.filter((i) => i.section === sec);
      const w = arr.reduce((a, i) => a + i.weight, 0);
      bySection[sec] = { count: arr.length, pct: w ? Math.round((arr.reduce((a, i) => a + i.weight * i.hit, 0) / w) * 1000) / 10 : null };
    }
    return { score: pct('cur'), potential: pct('pot'), items, years: yearsInfo, edu: eduInfo, bySection, termCount: items.length };
  }

  const sentencesOf = (text) => String(text || '').split(/\r?\n|(?<=[.!?。])\s+/).map((s) => s.trim()).filter(Boolean);

  /** 경력 기록 텍스트(줄 단위 출처 포함)에서 term 을 포함하는 문장을 찾는다. evidenceLines: [{source, text}] */
  function findEvidence(evidenceLines, term) {
    const hit = (txt) => findTerm(norm(txt), noSpace(txt), term);
    for (const ev of evidenceLines) {
      for (const sent of sentencesOf(ev.text)) {
        const m = hit(sent);
        if (m.kind) return { source: ev.source, sentence: sent.replace(/^[\s\-•·*]+/, ''), found: m.found, kind: m.kind };
      }
    }
    return null;
  }

  /** 문구 수정 제안. kind: reword(표현 맞춤) | add(근거 문장 추가) | gap(근거 없음 — 보완 필요) */
  function suggest(result, { evidenceLines = [], statementText = '', max = 12 } = {}) {
    const out = [];
    for (const it of result.items) {
      if (it.hit >= 1) continue;
      if (it.statement.kind === 'synonym') {
        out.push({ kind: 'reword', term: it.term, section: it.section, weight: it.weight, found: it.statement.found,
          text: `기술서의 "${it.statement.found}" 를 공고 표현 "${it.term}" 로 맞추세요.`,
          apply: { type: 'replace', from: it.statement.found, to: `${it.statement.found}(${it.term})` } });
        continue;
      }
      const ev = findEvidence(evidenceLines, it.term);
      if (ev) {
        out.push({ kind: 'add', term: it.term, section: it.section, weight: it.weight, source: ev.source, sentence: ev.sentence,
          text: `내 경력 기록(${ev.source})에 근거가 있습니다. 기술서에 반영하세요: "${ev.sentence}"`,
          apply: { type: 'append', line: `• ${ev.sentence}` } });
      } else {
        out.push({ kind: 'gap', term: it.term, section: it.section, weight: it.weight,
          text: `"${it.term}" 는 경력 기록에서 근거를 찾지 못했습니다. 실제 경험·교육·자격이 있다면 먼저 경력/교육 기록에 추가하세요(없는 경험을 기술서에 쓰지 마세요).`, apply: null });
      }
    }
    const order = { reword: 0, add: 1, gap: 2 };
    return out.sort((a, b) => order[a.kind] - order[b.kind] || b.weight - a.weight).slice(0, max);
  }

  /** 제안 적용 → 새 기술서 텍스트. */
  function applySuggestion(text, s) {
    if (!s || !s.apply) return String(text || '');
    const t = String(text || '');
    if (s.apply.type === 'replace') {
      const i = t.toLowerCase().indexOf(s.apply.from.toLowerCase());
      return i < 0 ? t : t.slice(0, i) + s.apply.to + t.slice(i + s.apply.from.length);
    }
    if (s.apply.type === 'append') return `${t.replace(/\s+$/, '')}\n${s.apply.line}\n`;
    return t;
  }

  /** 경력 기록 → 기술서 초안(회사별). exps: career_experiences 행, helpers: CareerLogic */
  function buildDraft(exps, { fmt = 'YYYY.MM', todayIso, CL } = {}) {
    const rows = (exps || []).filter((e) => !e.deleted_at).slice().sort((a, b) => String(b.start_date || '').localeCompare(String(a.start_date || '')));
    if (!rows.length) return '';
    return rows.map((e) => {
      const period = CL ? CL.periodText(e.start_date, e.end_date, fmt, '현재') : `${e.start_date || ''} ~ ${e.end_date || '현재'}`;
      const dur = CL ? CL.itemDuration(e, todayIso) : '';
      const lines = String(e.note || '').split(/\r?\n/).map((l) => l.replace(/^[\s\-•·*]+/, '').trim()).filter(Boolean);
      return [
        `■ ${e.company_name}${period ? ` (${period}${dur ? ` · ${dur}` : ''})` : ''}`,
        e.department_position ? `- 부서/직책: ${e.department_position}` : null,
        e.employment_type ? `- 고용형태: ${e.employment_type}` : null,
        '- 담당업무:',
        ...(lines.length ? lines.map((l) => `  • ${l}`) : ['  • (담당업무를 입력하세요)']),
        '- 주요 성과: (수치·결과 중심으로 작성하세요)',
      ].filter((x) => x !== null).join('\n');
    }).join('\n\n');
  }

  const api = { SECTION_LABEL, analyzeJd, scoreMatch, suggest, applySuggestion, buildDraft, findEvidence, splitJd, tokensOf, eduRank, findTerm };
  if (typeof window !== 'undefined') window.StatementLogic = api;
  if (typeof module !== 'undefined') module.exports = api;
})();
