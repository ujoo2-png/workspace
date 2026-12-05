// v7.42.0 — 채용공고 "심층 분석" 모드(프롬프트 카드) 순수 로직. DOM·네트워크 없음(단위 테스트 대상).
//  · 기본 10개 모드는 "공고만" 분석하도록 보정한 프롬프트다(내 이력은 넣지 않는다 — 이력 비교는 정밀 평가의 몫).
//  · 충돌 판정은 AI 가 아니라 유형 태그 규칙표로 한다(비용 0, 결과 일정). 충돌·중복이면 실행하지 않고 권장 조합을 제안한다.
//  · 선택한 모드는 "한 번의 호출"로 보낸다: 공통 규칙 + 모드별 지시를 하나의 글로 엮고, 결과는 "■ [모드명]" 구역으로 나눠 받는다.
(function () {
  const TAGS = {
    ask: { label: '질문 먼저', hint: '답을 미루고 질문을 던짐 — 결론·행동을 내는 모드와 함께 쓰면 상충' },
    critique: { label: '냉정 평가', hint: '약점·위험을 냉정하게 분석 — 같은 유형끼리는 중복' },
    plan: { label: '로드맵·행동 설계', hint: '단계·행동·시스템을 설계 — 같은 유형끼리는 중복' },
    extract: { label: '핵심 추출', hint: '핵심 인사이트 추출 — 다른 유형과 잘 어울림' },
    compare: { label: '비교·결정', hint: '선택지를 비교해 결론 — 질문 먼저 모드와 상충' },
    explore: { label: '기회 탐색', hint: '숨은 기회·관점 탐색 — 다른 유형과 잘 어울림' },
  };
  const TAG_ORDER = ['ask', 'critique', 'plan', 'extract', 'compare', 'explore'];

  // 규칙표. 같은 태그끼리 중복으로 막을 유형, 서로 상충하는 태그쌍.
  const DUP_TAGS = new Set(['critique', 'plan']);
  const CONFLICT_PAIRS = [['ask', 'compare'], ['ask', 'plan']];
  const MAX_MODES = 4; // 한 번의 호출에 엮을 수 있는 모드 수(길이가 늘면 어색해지고 한도에도 불리)

  const COMMON = '아래 [채용 공고]만을 분석 대상으로 한다. 지원자 입장에서 읽되, 지원자의 이력·경력은 주어지지 않았으니 추측하지 않는다. 공고에 없는 내용은 지어내지 말고 "공고에 없음"이라고 적는다. 근무지·복리후생·급여는 분석하지 않는다(질문·평가 대상에서 제외). 가능하면 공고의 표현을 짧게 인용해 근거를 보인다.';

  // 기본 10개(오타 교정: 전력가→전략가, 정기적→장기적, 숨겨진 전체→전제, 중단 한→중단할). 모두 "공고만" 기준으로 보정.
  const DEFAULT_MODES = [
    { id: 'm1', name: '사고 파트너', tag: 'ask', caution: '질문만 나옵니다. 결론·로드맵·비교 모드와는 함께 쓸 수 없습니다.',
      prompt: '바로 결론을 내리지 말고 이 공고의 핵심 의도(회사가 정말 원하는 사람과 일)를 먼저 파악해 한두 문장으로 적은 뒤, 지원 전에 꼭 확인해야 할 핵심 질문 3가지를 던져라. 질문은 공고만으로는 알 수 없는 것(역할 범위, 우선순위, 평가 기준 등)이어야 한다.' },
    { id: 'm2', name: '냉혹한 비평가', tag: 'critique', caution: '공고 자체의 약점·모호함을 짚습니다. "내 약점"은 이력이 있어야 하므로 정밀 평가에서 나옵니다. 시뮬레이터와 함께 쓸 수 없습니다.',
      prompt: '이 공고에 무조건 동의하지 말고, 공고의 가장 치명적인 약점 5가지(모호한 요구, 비현실적 조건, 역할 과다, 위험 신호 등)와 전제의 허점, 이 채용이 기대한 대로 되지 않을 수 있는 이유를 냉정하게 분석하라. 지원자가 지원 전에 조심할 점으로 정리하라.' },
    { id: 'm3', name: '역설계 전략가', tag: 'plan', caution: '로드맵 유형입니다. 전략 고문·학습 가속기·시스템 구축가와는 중복이라 하나만 고르세요.',
      prompt: '이 공고의 합격(서류 통과)을 목표로 최종 지점에서 거꾸로 역산하라. 서류 통과에 필요한 단계, 보여줘야 할 기술·도구·성과, 핵심 선택 기준(채용 측이 무엇으로 가릴지), 중간 목표를 짚고 가장 효율적인 준비 로드맵을 짜라.' },
    { id: 'm4', name: '상위 1% 헤드헌터', tag: 'critique', caution: '냉정 평가 유형입니다. 비평가와는 중복이라 하나만 고르세요.',
      prompt: '상위 1% 헤드헌터의 입장에서 이 공고를 냉정하게 해석하라. 이 공고가 실제로 찾는 사람의 모습, 지원자가 흔히 하는 오해와 실수, 합격자가 보여주는 차별화 포인트, 한 단계 높은 지원 전략을 알려라.' },
    { id: 'm5', name: '의사결정 설계자', tag: 'compare', caution: '지원할지 말지 판단하는 표를 만듭니다. 내 사정(연봉·거리 등)은 모르므로 공고에 근거한 일반 기준만 씁니다. 사고 파트너와는 함께 쓸 수 없습니다.',
      prompt: '선택지 A "이 공고에 지원한다"와 선택지 B "지원하지 않고 다른 공고를 찾는다"를 비교하는 의사결정 표를 만들어라. 비교 기준은 우선순위(요구 역량과 직무의 성격), 리스크, 기회비용, 장기적 결과이며, 공고에서 확인되는 근거만 쓴다. 판단에 필요한 정보가 공고에 없으면 "확인 필요"로 표시하고, 마지막에 조건부 결론(어떤 경우에 지원, 어떤 경우에 보류)을 내려라.' },
    { id: 'm6', name: '숨은 기회 사냥꾼', tag: 'explore', caution: '공고 밖의 산업 지식이 섞일 수 있습니다. 공고 근거와 추정을 구분해 표시하도록 지시되어 있으니 추정은 직접 확인하세요.',
      prompt: '이 공고의 직무·산업 맥락에서 지원자가 놓치기 쉬운 숨겨진 기회 10가지를 찾아라. 각 기회마다 (1) 공고의 어느 대목에서 보이는지(인용), (2) 그 기회가 생기는 원인, (3) 이 기회를 중요하게 볼 채용 측/고객층, (4) 지원 서류에 활용하는 구체적 방법을 적어라. 공고에 근거가 없는 일반 추정은 "추정"이라고 표시하라.' },
    { id: 'm7', name: '지식 추출기', tag: 'extract', caution: '공고 분석에 가장 잘 맞는 모드입니다. 다른 유형과 함께 써도 좋습니다.',
      prompt: '이 공고를 단순 요약하지 말고 다음을 추출하라: 핵심 인사이트(회사가 진짜 중요하게 보는 것), 글쓴이(채용 담당)가 드러내지 않은 전제, 통념과 다른 반전 포인트, 서류에 반영하는 실전 방법, 오늘 당장 할 수 있는 준비 아이디어.' },
    { id: 'm8', name: '판을 뒤집는 전략 고문', tag: 'plan', caution: '로드맵 유형입니다. 역설계 전략가·학습 가속기·시스템 구축가와는 중복이라 하나만 고르세요.',
      prompt: '나의 전략 고문 입장에서 이 공고에 지원해 합격하기 위한 가장 강력한 레버리지와 파급력이 큰 행동, 당장 중단할 일(서류에서 빼거나 줄일 것), 가장 크게 효과를 낼 다음 3가지 핵심 행동을 알려라. 지원자의 이력은 모르므로 공고가 요구하는 것에 맞춰 일반화하라.' },
    { id: 'm9', name: '학습 가속기', tag: 'plan', caution: '이 공고에서 요구하는 핵심 기술을 배우는 계획입니다. 로드맵 유형이라 다른 로드맵 모드와는 중복입니다.',
      prompt: '이 공고가 요구하는 핵심 기술 중 가장 중요한 1~2개를 골라(고른 이유를 공고 인용으로), 그 기술을 실무 핵심 지식 위주로 빠르게 익힐 맞춤형 학습 시스템을 설계하라. 의식적 연습, 능동적 회상, 간격 반복 학습, 실전 프로젝트 기반 과제를 포함하라.' },
    { id: 'm10', name: '시스템 구축가', tag: 'plan', caution: '로드맵 유형입니다. 다른 로드맵 모드와는 중복이라 하나만 고르세요.',
      prompt: '이 공고에 지원하는 일을 의지력에 기대지 않고 꾸준히 끝내기 위한 반복 가능한 실행 시스템을 설계하라. 뻔한 조언 대신 매일의 구체적 행동, 트리거, 점검 기준, 피드백 방법, 성과 지표를 포함하라.' },
  ];

  const clone = (o) => JSON.parse(JSON.stringify(o));

  /** 저장 형식: { custom:[mode…], overrides:{id:{name,tag,prompt,caution}}, removed:[id…] }  → 화면용 목록. */
  function resolveModes(store) {
    const s = store && typeof store === 'object' ? store : {};
    const ov = s.overrides || {}; const rm = new Set(s.removed || []);
    const base = DEFAULT_MODES.filter((m) => !rm.has(m.id)).map((m) => ({ ...clone(m), builtin: true, edited: !!ov[m.id], ...(ov[m.id] || {}) }));
    const custom = (s.custom || []).map((m) => ({ ...m, builtin: false, edited: false }));
    return [...base, ...custom].map((m) => ({ ...m, tag: TAGS[m.tag] ? m.tag : 'extract' }));
  }
  const parseStore = (raw) => { try { const o = JSON.parse(raw || '{}'); return o && typeof o === 'object' ? o : {}; } catch { return {}; } };

  /** 사용자가 고른 모드(선택 순서 유지)를 판정한다. 충돌·중복이 있으면 ok=false 와 안내 문구, 권장 조합을 돌려준다. */
  function check(modes, selectedIds) {
    const byId = new Map(modes.map((m) => [m.id, m]));
    const sel = selectedIds.map((id) => byId.get(id)).filter(Boolean);
    const issues = [];
    if (!sel.length) return { ok: false, empty: true, issues: [], suggestion: [], message: '모드를 1개 이상 선택하세요.' };
    for (const t of DUP_TAGS) {
      const g = sel.filter((m) => m.tag === t);
      if (g.length > 1) issues.push({ kind: 'dup', tag: t, ids: g.map((m) => m.id), text: `중복: ${g.map((m) => `"${m.name}"`).join(' + ')} — 둘 다 "${TAGS[t].label}" 유형이라 같은 말이 반복됩니다. 하나만 고르세요.` });
    }
    for (const [a, b] of CONFLICT_PAIRS) {
      const ga = sel.filter((m) => m.tag === a); const gb = sel.filter((m) => m.tag === b);
      if (ga.length && gb.length) issues.push({ kind: 'conflict', tags: [a, b], ids: [...ga, ...gb].map((m) => m.id), text: `상충: ${ga.map((m) => `"${m.name}"`).join(', ')}(${TAGS[a].label})은 답을 미루고 질문만 던지는데, ${gb.map((m) => `"${m.name}"`).join(', ')}(${TAGS[b].label})은 결론·행동을 내놓습니다. 한 글에 엮으면 어색해집니다.` });
    }
    if (sel.length > MAX_MODES) issues.push({ kind: 'many', ids: sel.slice(MAX_MODES).map((m) => m.id), text: `너무 많음: 한 번에 ${MAX_MODES}개까지만 엮을 수 있습니다(${sel.length}개 선택). 많이 엮으면 문장이 어색해지고 무료 한도에도 불리합니다.` });
    const suggestion = suggest(sel);
    return { ok: !issues.length, issues, suggestion: suggestion.map((m) => m.id), message: issues.map((i) => i.text).join('\n') };
  }

  /** 선택 순서대로 보며, 앞서 채택한 모드와 충돌·중복되면 뺀다. 최대 MAX_MODES. */
  function suggest(sel) {
    const kept = [];
    for (const m of sel) {
      if (kept.length >= MAX_MODES) break;
      const bad = kept.some((k) => (DUP_TAGS.has(m.tag) && k.tag === m.tag) || CONFLICT_PAIRS.some(([a, b]) => (m.tag === a && k.tag === b) || (m.tag === b && k.tag === a)));
      if (!bad) kept.push(m);
    }
    return kept;
  }

  /** 선택한 모드를 하나의 자연스러운 글로 엮는다. 결과는 "■ [모드명]" 구역으로 요청. */
  function buildPrompt({ company, position, jdText, modes }) {
    const n = modes.length;
    const lines = [
      '당신은 한국 채용 공고를 읽고 지원자를 돕는 분석가입니다. 아래 지시를 한 번에 수행하되, 각 분석은 서로 겹치지 않게 서로 다른 관점으로 쓰세요.',
      '',
      '[공통 규칙]', COMMON,
      '',
      `[수행할 분석 ${n}가지]`,
      ...modes.map((m, i) => `${i + 1}. "${m.name}" 관점 — ${String(m.prompt).trim()}`),
      '',
      '[출력 형식] 각 분석을 아래 머리말로 시작하는 별도 구역으로 쓰세요. 머리말은 그대로, 구역 밖의 설명은 쓰지 마세요. 항목은 "•"로 시작하는 짧은 문장으로 쓰고, 마크다운 기호(#, *, **)는 쓰지 마세요.',
      ...modes.map((m) => `■ [${m.name}]`),
      '',
      `[지원 회사/직무] ${company || '-'} / ${position || '-'}`,
      '[채용 공고]', String(jdText || '').trim(),
    ];
    return lines.join('\n');
  }

  /** 응답을 모드별 구역으로 나눈다. 머리말이 없으면 전체를 한 구역으로(첫 모드) 돌려준다. */
  function splitSections(text, modes) {
    const t = String(text || '').replace(/\r/g, '').trim();
    const re = /^\s*■\s*\[([^\]\n]+)\]\s*$/gm;
    const marks = []; let m;
    while ((m = re.exec(t))) marks.push({ name: m[1].trim(), start: m.index, end: re.lastIndex });
    const clean = (s) => s.replace(/\*\*/g, '').replace(/^#{1,4}\s*/gm, '').trim();
    if (!marks.length) return [{ id: modes[0] ? modes[0].id : 'x', name: modes[0] ? modes[0].name : '분석', text: clean(t), fallback: true }];
    const out = marks.map((mk, i) => {
      const body = t.slice(mk.end, i + 1 < marks.length ? marks[i + 1].start : t.length);
      const mode = modes.find((x) => x.name === mk.name) || modes.find((x) => mk.name.includes(x.name) || x.name.includes(mk.name));
      return { id: mode ? mode.id : `x${i}`, name: mode ? mode.name : mk.name, text: clean(body) };
    }).filter((s) => s.text);
    return out;
  }

  /** 정밀 평가·다듬기 프롬프트에 붙일 참고 블록(선택한 구역만). 판정 근거가 아니라 참고임을 명시. */
  function referenceBlock(sections, pickedIds, maxChars = 2800) {
    const pick = (sections || []).filter((s) => (pickedIds || []).includes(s.id));
    if (!pick.length) return '';
    let acc = ''; const parts = [];
    for (const s of pick) { const chunk = `■ ${s.name}\n${s.text}`; if ((acc + chunk).length > maxChars) { parts.push(chunk.slice(0, Math.max(0, maxChars - acc.length)) + '…'); break; } parts.push(chunk); acc += chunk; }
    return parts.join('\n\n');
  }

  const api = { TAGS, TAG_ORDER, DEFAULT_MODES, MAX_MODES, COMMON, resolveModes, parseStore, check, suggest, buildPrompt, splitSections, referenceBlock };
  if (typeof window !== 'undefined') window.AiModes = api;
  if (typeof globalThis !== 'undefined') globalThis.AiModes = api;
})();
