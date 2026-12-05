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

  function buildEvalPrompt({ company, position, jdText, statementText }) {
    return [
      '너는 채용 공고와 경력기술서를 비교해 "요구조건 충족 여부"를 판정하는 엄격한 심사자다.',
      '',
      '[할 일]',
      '1) 채용 공고에서 지원자가 충족해야 할 요구조건을 한 줄씩 뽑는다. 최대 25개, 중복·홍보 문구·복리후생은 제외.',
      '   tier: "must"(자격요건/필수), "duty"(담당업무), "preferred"(우대사항) 중 하나. 공고에 머리말이 없으면 문맥으로 판단한다.',
      '   kind: "skill"(기술·도구), "experience"(경력 연수·경험), "education"(학력), "cert"(자격증), "domain"(업종·도메인), "other".',
      '2) 각 요구조건을 아래 경력기술서만 근거로 판정한다. 기술서에 없는 내용은 추측하지 않는다.',
      '   status: "met"(기술서가 명확히 보여 줌) / "partial"(관련은 있으나 직접적이지 않거나 수준이 불명확) / "missing"(근거 없음).',
      '   동의어·다른 표현(예: 데이터베이스 설계 = DB 모델링)은 같은 것으로 본다.',
      '   evidence: 판정 근거가 된 기술서 문장을 글자 그대로 복사한다(met/partial 일 때 필수, missing 이면 빈 문자열). 요약·바꿔쓰기 금지.',
      '   reason: 한 줄 이유(한국어).',
      '   suggestion: partial/missing 일 때만. 기술서에 이미 있는 사실을 공고 표현에 맞춰 다시 쓰는 문구 1개. 기술서에 없는 경험·숫자·기술은 절대 만들지 말고, 쓸 사실이 없으면 빈 문자열.',
      '',
      '[출력] 설명 없이 JSON 한 개만:',
      '{"requirements":[{"text":"","tier":"must","kind":"skill","status":"met","evidence":"","reason":"","suggestion":""}]}',
      '',
      `[지원 회사/직무] ${company || '-'} / ${position || '-'}`,
      '[채용 공고]', String(jdText || '').trim(),
      '',
      '[경력기술서]', String(statementText || '').trim(),
    ].join('\n');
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

  const api = { TIER_W, TIER_LABEL, KIND_LABEL, CAP_WHEN_MUST_MISSING, redact, buildEvalPrompt, parseJson, normalizeEval, scoreEval, newFacts, splitPolish, quickHash, hashText };
  if (typeof window !== 'undefined') window.AiMatch = api;
  if (typeof globalThis !== 'undefined') globalThis.AiMatch = api;
})();
