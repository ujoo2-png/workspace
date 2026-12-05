// v7.40.0 — AI(Gemini) 경력기술서 정밀 평가·다듬기에 쓰는 순수 로직(브라우저/Node 공용, 네트워크 없음).
//  · redact: 외부로 보내기 전에 이름·연락처·주민번호 형태·긴 숫자(계좌 등)·URL 을 가린다.
//  · buildEvalPrompt / parseJson / normalizeEval: 공고의 "요구조건 한 줄씩" 충족/부분/미충족을 판정시키고,
//    모델이 댄 근거 문장이 기술서에 실제로 있는지 앱이 직접 검증한다(없으면 충족 → 부분으로 강등).
//  · scoreEval: 판정을 점수로 바꾸는 결정적 계산(필수 3 · 담당업무 2 · 우대 1, 부분=0.5, 필수 미충족이 있으면 상한 79).
//  · newFacts: 다듬은 글에 새로 생긴 숫자·영문 용어를 찾아 "사실 확인 필요"로 알린다.
(function () {
  const TIER_W = { must: 3, duty: 2, preferred: 1 };
  const TIER_LABEL = { must: '필수', duty: '담당업무', preferred: '우대' };
  const KIND_LABEL = { skill: '기술/도구', experience: '경력/경험', education: '학력', cert: '자격', domain: '도메인', other: '기타' };
  const CAP_WHEN_MUST_MISSING = 79;

  const esc = (s) => String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  /** identity: { names:[], phones:[], emails:[], addresses:[] } */
  function redact(text, identity = {}) {
    let t = String(text || ''); const counts = {};
    const bump = (k) => { counts[k] = (counts[k] || 0) + 1; };
    const sub = (re, rep, k) => { t = t.replace(re, () => { bump(k); return rep; }); };
    sub(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[이메일]', '이메일');
    sub(/\b\d{6}\s*-\s*[1-8]\d{6}\b/g, '[주민번호]', '주민번호');
    sub(/\b0\d{1,2}[-.\s]?\d{3,4}[-.\s]?\d{4}\b/g, '[전화]', '전화');
    sub(/\b\d{2,6}(?:-\d{2,8}){2,4}\b/g, '[번호]', '긴번호'); // 계좌·사업자번호 형태
    sub(/\b\d{10,}\b/g, '[번호]', '긴번호');
    sub(/https?:\/\/[^\s)]+/g, '[URL]', 'URL');
    const list = (a) => (a || []).map((x) => String(x || '').trim()).filter((x) => x.length >= 2).sort((a, b) => b.length - a.length);
    for (const n of list(identity.names)) sub(new RegExp(esc(n), 'g'), '[이름]', '이름');
    for (const n of list(identity.addresses)) sub(new RegExp(esc(n), 'g'), '[주소]', '주소');
    for (const n of list(identity.phones)) sub(new RegExp(esc(n), 'g'), '[전화]', '전화');
    for (const n of list(identity.emails)) sub(new RegExp(esc(n), 'g'), '[이메일]', '이메일');
    return { text: t, counts, total: Object.values(counts).reduce((a, b) => a + b, 0) };
  }

  function buildEvalPrompt({ company, position, jdText, statementText, reference = '' }) {
    return [
      '너는 채용 공고와 경력기술서를 비교하는 엄격한 심사자다. 한국 채용 플랫폼(원티드·사람인·잡코리아 등)에서 복사한 글이라 "이런 분들을 찾고 있어요", "이런 일을 해요", 근무지·복지·급여·전형 절차·회사 소개가 섞여 있을 수 있다.',
      '',
      '[1단계: 공고 해석] posting 에 채운다.',
      ' - education: "필수 요건"인 학력만. 우대(석·박사 우대 등)·회사 소개의 학위 언급은 필수 학력이 아니다. 학력 무관/언급 없음이면 level "none".',
      '   level 은 "highschool","college2"(전문학사),"bachelor"(대졸·학사),"master","phd","none","unknown" 중 하나. required 는 공고 표현("대졸 이상"), quote 는 근거가 된 공고 문장을 글자 그대로 복사.',
      ' - experience: 요구 경력 연수(숫자, 없으면 null)와 quote(공고 원문 그대로).',
      ' - keywords: 이 공고에서 서류 심사 때 강조될 핵심 키워드 8~12개(기술·도구·업무·역량 단어). 근무지·복지·급여 단어 금지.',
      ' - ignored: 요구조건에서 제외한 문구 유형(예: "근무지", "복리후생")을 짧게.',
      '',
      '[2단계: 요구조건 판정] requirements 에 채운다.',
      ' - 자격요건/담당업무/우대사항에서 지원자가 충족해야 할 조건을 한 줄씩, 최대 25개. 근무지·복리후생·급여·전형 절차·회사 소개·학력·경력 연수(1단계에서 처리)는 넣지 않는다.',
      ' - tier: "must"(필수), "duty"(담당업무), "preferred"(우대). kind: "skill","experience","education","cert","domain","other".',
      ' - 아래 경력기술서만 근거로 판정하고 없는 내용은 추측하지 않는다. 동의어·다른 표현은 같은 것으로 본다.',
      ' - status: "met"(명확히 보여 줌) / "partial"(관련은 있으나 직접적이지 않음) / "missing"(근거 없음).',
      ' - evidence: 근거가 된 기술서 문장을 글자 그대로 복사(met/partial 필수, missing 이면 ""). 요약·바꿔쓰기 금지.',
      ' - reason: 한 줄 이유. suggestion: partial/missing 일 때만, 기술서에 이미 있는 사실을 공고 표현에 맞게 다시 쓴 문구 1개. 없는 경험·숫자·기술은 만들지 말고 쓸 사실이 없으면 "".',
      '',
      '[출력] 설명 없이 JSON 한 개만:',
      '{"posting":{"education":{"required":"","level":"none","quote":""},"experience":{"minYears":null,"quote":""},"keywords":[],"ignored":[]},"requirements":[{"text":"","tier":"must","kind":"skill","status":"met","evidence":"","reason":"","suggestion":""}]}',
      '',
      `[지원 회사/직무] ${company || '-'} / ${position || '-'}`,
      '[채용 공고]', String(jdText || '').trim(),
      reference ? '' : null,
      reference ? '[공고 심층 분석 — 참고용(검증되지 않은 해석)] 요구조건을 해석할 때만 참고하고, status 판정과 evidence 는 반드시 위 공고 원문과 아래 경력기술서만 근거로 하라. 이 분석에만 있는 요구는 requirements 에 넣지 마라.' : null,
      reference || null,
      '',
      '[경력기술서]', String(statementText || '').trim(),
    ].filter((x) => x !== null).join('\n');
  }

  const LEVEL_RANK = { highschool: 1, college2: 2, bachelor: 3, master: 4, phd: 5 };
  const LEVEL_LABEL = { none: '학력 무관/언급 없음', unknown: '확인 필요', highschool: '고졸 이상', college2: '전문학사 이상', bachelor: '대졸(학사) 이상', master: '석사 이상', phd: '박사 이상' };

  /** 공고 해석 정리: 인용문이 공고 원문에 실제로 있는지 앱이 검증한다. */
  function normalizePosting(raw, jdText) {
    const p = raw && raw.posting ? raw.posting : {}; const jd = norm(jdText);
    const q = (t) => { const n = norm(t); return n.length >= 3 && jd.includes(n); };
    const e = p.education || {}; const x = p.experience || {};
    const level = LEVEL_RANK[e.level] ? e.level : (e.level === 'none' ? 'none' : 'unknown');
    const yrs = Number(x.minYears); const minYears = Number.isFinite(yrs) && yrs > 0 && yrs < 40 ? yrs : null;
    return {
      education: { level, required: String(e.required || '').trim(), quote: String(e.quote || '').trim(), verified: q(e.quote) },
      experience: { minYears, quote: String(x.quote || '').trim(), verified: minYears == null ? true : q(x.quote) },
      keywords: [...new Set((Array.isArray(p.keywords) ? p.keywords : []).map((k) => String(k || '').trim()).filter((k) => k && k.length <= 30))].slice(0, 14),
      ignored: (Array.isArray(p.ignored) ? p.ignored : []).map((k) => String(k || '').trim()).filter(Boolean).slice(0, 8),
    };
  }

  /** 학력·경력 연수는 AI 추측이 아니라 "내 경력 기록"으로 앱이 직접 판정한다. override 는 사용자가 해석 카드에서 고친 값. */
  function hardConditions(posting, { eduMax = 0, eduText = '', months = 0, override = {} } = {}) {
    const items = []; if (!posting) return items;
    const level = override.eduLevel !== undefined ? override.eduLevel : (posting.education.verified ? posting.education.level : 'unknown');
    const need = LEVEL_RANK[level] || 0;
    if (need) {
      items.push({ id: 'hard-edu', text: `학력: ${LEVEL_LABEL[level]}`, tier: 'must', kind: 'education', hard: true, status: eduMax >= need ? 'met' : 'missing', evidence: eduText || '', verified: true, reason: eduMax >= need ? '학력 기록이 요건을 충족' : (eduMax ? '학력 기록의 최고 학력이 요건보다 낮음' : '학력 기록이 없음 — 학력 탭을 확인하세요'), suggestion: '' });
    }
    const min = override.minYears !== undefined ? override.minYears : (posting.experience.verified ? posting.experience.minYears : null);
    if (min) {
      const have = Math.round((months / 12) * 10) / 10;
      const st = have >= min ? 'met' : have >= min * 0.8 ? 'partial' : 'missing';
      items.push({ id: 'hard-exp', text: `경력 ${min}년 이상`, tier: 'must', kind: 'experience', hard: true, status: st, evidence: `경력 기록 합계 ${have}년(겹치는 기간 제외)`, verified: true, reason: st === 'met' ? '요구 연수 충족' : `요구 ${min}년 대비 ${have}년`, suggestion: '' });
    }
    return items;
  }

  function buildPolishPrompt({ company, position, jdText, statementText, keywords = [], instruction = '', gaps = [], evidence = [], reference = '' }) {
    const gap = gaps.length ? gaps.map((g) => `- ${g.text} (${g.status === 'missing' ? '기술서에 근거 없음 — 쓰지 말고 "보완 필요"에만 적기' : '부분 충족 — 기술서에 이미 있는 사실로만 표현 보강'})`).join('\n') : '- (없음)';
    const ev = evidence.length ? evidence.map((e) => `- [${e.source}] ${e.sentence}`).join('\n') : '- (없음)';
    return [
      '당신은 한국 채용 서류를 다듬는 전문 편집자입니다. 아래 "내 경력기술서" 전체를 "채용 공고"에 맞게 다듬어 주세요.',
      '',
      '[반드시 지킬 규칙]',
      '1. 내 경력기술서와 "내 경력 근거"에 없는 경험·수치·기술·자격·회사·기간을 절대 만들지 마세요. 근거 없는 항목은 쓰지 말고 마지막 "보완 필요:" 한 줄에만 적으세요.',
      '2. 사실(회사명, 기간, 직책, 수치)은 바꾸지 마세요. 표현·순서·강조만 공고에 맞게 조정하세요.',
      '3. 근무지·복리후생·급여·전형 절차·회사 소개는 경력기술서와 무관하니 반영하지 마세요.',
      '4. 성과는 결과 중심의 간결한 문장으로, 항목은 "•"로 시작하는 불릿으로 쓰세요. 전체 구조(회사별 블록)는 유지하세요.',
      '5. 출력은 경력기술서 본문만(설명·머리말 없이). 마지막에 "보완 필요:" 한 줄만 덧붙이세요.',
      '',
      `[지원] ${company || '(회사명)'} / ${position || '(직무)'}`,
      keywords.length ? `[부각할 키워드 — 내 사실과 연결될 때만 자연스럽게 사용] ${keywords.join(', ')}` : '',
      instruction.trim() ? `[추가 지시]\n${instruction.trim()}` : '',
      '',
      '[채용 공고]', jdText || '(공고 없음)',
      reference ? '[공고 심층 분석 — 참고용(검증되지 않은 해석). 강조할 방향을 잡는 데만 쓰고, 내 경력기술서에 없는 사실을 만드는 근거로 쓰지 마세요]' : '',
      reference || '',
      '',
      '[내 경력기술서]', statementText || '(비어 있음)',
      '',
      '[공고 대비 부족하거나 약한 조건]', gap,
      '',
      '[내 경력 근거(기술서에 반영해도 되는 사실)]', ev,
    ].filter((x) => x !== '').join('\n');
  }

  /** 버전에 함께 저장할 평가 스냅샷(점수·공고 해석·조건별 판정). */
  function snapshot(ai, extra = {}) {
    if (!ai) return null;
    return { mode: 'ai', score: ai.score, capped: !!ai.capped, mustMissing: ai.mustMissing, model: ai.model, at: ai.at,
      must: `${ai.byTier.must.met}/${ai.byTier.must.total}`, posting: ai.posting || null,
      items: (ai.items || []).map((i) => ({ text: i.text, tier: i.tier, kind: i.kind, status: i.status, evidence: i.evidence, reason: i.reason, suggestion: i.suggestion || '', verified: i.verified !== false, hard: !!i.hard })), ...extra };
  }
  /** 저장된 버전들의 정밀 점수 추이. */
  function trend(versions) {
    return (versions || []).filter((v) => !v.deleted_at && v.match_score && v.match_score.mode === 'ai' && typeof v.match_score.score === 'number')
      .sort((a, b) => a.version_no - b.version_no).map((v) => ({ no: v.version_no, score: v.match_score.score }));
  }

  function parseJson(text) {
    let s = String(text || '').trim();
    s = s.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
    const a = s.indexOf('{'); const b = s.lastIndexOf('}');
    if (a < 0 || b <= a) throw new Error('AI 응답에서 JSON 을 찾지 못했습니다.');
    return JSON.parse(s.slice(a, b + 1));
  }

  const norm = (s) => String(s || '').replace(/[\s•·\-–—*▪■□●○▶►※ ]+/g, '').toLowerCase();

  function normalizeEval(raw, statementText) {
    const arr = Array.isArray(raw && raw.requirements) ? raw.requirements : [];
    const body = norm(statementText);
    const items = [];
    arr.slice(0, 40).forEach((r, i) => {
      const text = String((r && r.text) || '').trim(); if (!text) return;
      const tier = TIER_W[r.tier] ? r.tier : 'duty';
      const kind = KIND_LABEL[r.kind] ? r.kind : 'other';
      let status = ['met', 'partial', 'missing'].includes(r.status) ? r.status : 'missing';
      const evidence = String(r.evidence || '').trim();
      let verified = false;
      if (status !== 'missing') {
        const ne = norm(evidence);
        verified = ne.length >= 4 && body.includes(ne);
        if (!verified && status === 'met') status = 'partial'; // 근거 문장을 기술서에서 못 찾으면 충족으로 인정하지 않는다
        if (!verified && !ne) status = status === 'partial' ? 'missing' : status;
      }
      items.push({ id: i + 1, text, tier, kind, status, evidence, verified, reason: String(r.reason || '').trim(), suggestion: status === 'met' ? '' : String(r.suggestion || '').trim() });
    });
    return items;
  }

  function scoreEval(items) {
    let got = 0; let tot = 0; const byTier = {}; let mustMissing = 0;
    for (const t of Object.keys(TIER_W)) byTier[t] = { total: 0, met: 0, partial: 0, missing: 0 };
    for (const it of items) {
      const w = TIER_W[it.tier]; const v = it.status === 'met' ? 1 : it.status === 'partial' ? 0.5 : 0;
      got += w * v; tot += w; byTier[it.tier].total += 1; byTier[it.tier][it.status] += 1;
      if (it.tier === 'must' && it.status === 'missing') mustMissing += 1;
    }
    let score = tot ? Math.round((got / tot) * 1000) / 10 : null;
    let capped = false;
    if (score != null && mustMissing > 0 && score > CAP_WHEN_MUST_MISSING) { score = CAP_WHEN_MUST_MISSING; capped = true; }
    return { score, capped, mustMissing, byTier, count: items.length };
  }

  /** 다듬은 글에서 "원문/근거에 없던" 숫자·영문 용어를 찾는다. */
  function newFacts(oldText, newText, evidenceText = '') {
    const base = `${oldText}\n${evidenceText}`;
    const nums = (s) => new Set((String(s).match(/\d[\d,.]*\s*(?:%|퍼센트|배|건|명|억|만|천|원|개월|년|개|회|위|점|ms|초|분|시간|GB|TB|MB|k|K)?/g) || []).map((x) => x.replace(/\s+/g, '')));
    const words = (s) => new Set((String(s).match(/[A-Za-z][A-Za-z0-9+#.\-]{1,}/g) || []).map((x) => x.toLowerCase()));
    const bn = nums(base); const bw = words(base);
    const outNums = [...nums(newText)].filter((x) => !bn.has(x) && /\d/.test(x));
    const outWords = [...words(newText)].filter((x) => !bw.has(x));
    return { numbers: outNums.slice(0, 15), terms: outWords.slice(0, 20) };
  }

  /** 다듬기 응답에서 "보완 필요:" 줄을 분리한다. */
  function splitPolish(text) {
    const lines = String(text || '').replace(/^```[a-z]*\s*/i, '').replace(/```\s*$/i, '').trim().split('\n');
    const idx = lines.findIndex((l) => /^\s*보완\s*필요\s*[:：]/.test(l));
    if (idx < 0) return { body: lines.join('\n').trim(), note: '' };
    return { body: lines.slice(0, idx).join('\n').trim(), note: lines.slice(idx).join('\n').trim() };
  }

  async function hashText(s) {
    let h = 5381; const t = String(s || '');
    for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0;
    return String(h >>> 0);
  }
  const quickHash = (s) => { let h = 5381; const t = String(s || ''); for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0; return String(h >>> 0); };

  const api = { LEVEL_RANK, LEVEL_LABEL, normalizePosting, hardConditions, buildPolishPrompt, snapshot, trend, TIER_W, TIER_LABEL, KIND_LABEL, CAP_WHEN_MUST_MISSING, redact, buildEvalPrompt, parseJson, normalizeEval, scoreEval, newFacts, splitPolish, quickHash, hashText };
  if (typeof window !== 'undefined') window.AiMatch = api;
  if (typeof globalThis !== 'undefined') globalThis.AiMatch = api;
})();
