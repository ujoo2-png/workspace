// v7.40.0 — Gemini(Google AI Studio 무료 키) 클라이언트. 브라우저에서 Google 로 직접 호출한다(중간 서버 없음).
//  · 키·모델은 설정(settingsSync)에 저장 → 다른 API 키와 같이 이 계정의 RLS 행에만 보관된다.
//  · ⚠️ 무료(Unpaid) 티어는 입력·응답이 Google 제품 개선에 쓰이고 사람이 검토할 수 있다(약관). 호출 전에 반드시 가림(redact)+미리보기를 거친다(UI 쪽 책임).
(function () {
  const BASE = 'https://generativelanguage.googleapis.com/v1beta';
  const KEY = 'workspace:ai:geminiKey';
  const MODEL = 'workspace:ai:geminiModel';
  const USAGE = 'workspace:ai:usage'; // 기기별(동기화 안 함) {m:'YYYY-MM', n, lastAt}
  const sync = () => (typeof window !== 'undefined' && window.settingsSync) || null;
  const ls = () => { try { return globalThis.localStorage; } catch { return null; } };
  const getRaw = (k) => { try { const s = sync(); return String((s ? s.get(k) : ls() && ls().getItem(k)) || ''); } catch { return ''; } };
  const setRaw = (k, v) => { try { const s = sync(); const val = String(v || '').trim(); if (s) s.set(k, val); else if (ls()) { if (val) ls().setItem(k, val); else ls().removeItem(k); } } catch { /* noop */ } };

  const getKey = () => getRaw(KEY).trim();
  const setKey = (v) => setRaw(KEY, v);
  // 형식은 느슨하게 본다: 예전 키는 "AIza…", 새 키는 "AQ.…" 로 시작한다(Google 이 형식을 바꿔 왔다). 공백 없는 20자 이상 토큰이면 통과.
  const isKeyShape = (v) => /^[0-9A-Za-z][0-9A-Za-z_.\-]{19,}$/.test(String(v || '').trim());
  const hasKey = () => isKeyShape(getKey());
  // 고정 버전 이름(예: gemini-2.5-flash)은 Google 이 내리면 404 가 된다 → 항상 최신을 가리키는 별칭을 기본으로 쓴다.
  const DEFAULT_MODEL = 'gemini-flash-latest';
  const getModel = () => getRaw(MODEL).trim() || DEFAULT_MODEL;
  const setModel = (v) => setRaw(MODEL, v);

  const monthKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  function usage() { try { const u = JSON.parse(ls().getItem(USAGE)) || {}; return u.m === monthKey() ? u : { m: monthKey(), n: 0 }; } catch { return { m: monthKey(), n: 0 }; } }
  function bump() { try { const u = usage(); u.n += 1; u.lastAt = new Date().toISOString(); ls().setItem(USAGE, JSON.stringify(u)); } catch { /* noop */ } }

  function httpError(status, body) {
    const msg = (body && body.error && body.error.message) || '';
    if (status === 400 && /API key/i.test(msg)) return new Error('API 키가 올바르지 않습니다. 설정에서 키를 다시 확인해 주세요.');
    if (status === 400) return new Error(`요청이 거절됐습니다(400): ${msg.slice(0, 160)}`);
    if (status === 401 || status === 403) return new Error('키 권한 오류(403): 키가 이 사이트 주소로 제한돼 있거나 Generative Language API 사용이 꺼져 있을 수 있습니다.');
    if (status === 404) return new Error('모델을 찾을 수 없습니다(404). 설정에서 모델을 다시 선택해 주세요.');
    if (status === 429) return new Error('무료 사용 한도를 넘었습니다(429). 잠시(1분) 뒤 다시 하거나 내일 다시 시도하세요.');
    if (status >= 500) return new Error(`Google 서버 오류(${status}). 잠시 뒤 다시 시도하세요.`);
    return new Error(`AI 호출 실패(${status}) ${msg.slice(0, 120)}`);
  }

  async function request(path, init, { timeoutMs = 60000 } = {}) {
    const key = getKey();
    if (!hasKey()) throw new Error('Gemini API 키가 없습니다(설정 → AI 연결).');
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeoutMs);
    let res;
    try { res = await globalThis.fetch(`${BASE}${path}`, { ...init, signal: ctl.signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key, ...(init && init.headers) } }); }
    catch (e) { clearTimeout(t); throw new Error(e && e.name === 'AbortError' ? '응답이 너무 오래 걸려 중단했습니다(60초).' : '네트워크 오류: 인터넷 연결 또는 키의 "웹사이트 제한" 설정을 확인하세요.'); }
    clearTimeout(t);
    let body = null; try { body = await res.json(); } catch { /* JSON 아님 */ }
    if (!res.ok) { const err = httpError(res.status, body); err.status = res.status; throw err; }
    return body;
  }

  /** 자동 선택 우선순위(작을수록 먼저): -latest 별칭 → 안정 flash → flash-lite → pro → preview/exp/omni 등 불안정 모델. */
  function modelRank(id) {
    const base = /flash/.test(id) && !/lite/.test(id) ? 10 : /lite/.test(id) ? 20 : /pro/.test(id) ? 30 : 40;
    return base + (/latest/.test(id) ? -5 : 0) + (/preview|exp|thinking/.test(id) ? 50 : 0) + (/omni/.test(id) ? 60 : 0);
  }

  /** 이 키로 쓸 수 있는 텍스트 생성 모델 목록(이름 하드코딩이 낡는 것을 피한다). */
  async function listModels() {
    const body = await request('/models?pageSize=200', { method: 'GET' }, { timeoutMs: 20000 });
    const bad = /(tts|image|embedding|embed|live|audio|aqa|imagen|veo|robotics|computer-use|learnlm|gemma)/i;
    const ms = (body.models || []).filter((m) => (m.supportedGenerationMethods || []).includes('generateContent') && /gemini/i.test(m.name) && !bad.test(m.name))
      .map((m) => ({ id: String(m.name).replace(/^models\//, ''), label: m.displayName || m.name }));
    return ms.sort((a, b) => modelRank(a.id) - modelRank(b.id) || b.id.localeCompare(a.id));
  }

  async function generate(prompt, { json = false, temperature = 0.2, model } = {}) {
    const m = model || getModel();
    const gen = { temperature, maxOutputTokens: 8192 };
    if (json) gen.responseMimeType = 'application/json';
    const body = await request(`/models/${encodeURIComponent(m)}:generateContent`, { method: 'POST', body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: String(prompt) }] }], generationConfig: gen }) });
    bump();
    if (body && body.promptFeedback && body.promptFeedback.blockReason) throw new Error(`AI 가 요청을 막았습니다(${body.promptFeedback.blockReason}).`);
    const cand = body && body.candidates && body.candidates[0];
    const text = ((cand && cand.content && cand.content.parts) || []).map((p) => p.text || '').join('').trim();
    if (!text) throw new Error(`AI 응답이 비어 있습니다${cand && cand.finishReason ? ` (${cand.finishReason})` : ''}.`);
    return { text, model: m, truncated: !!(cand && cand.finishReason === 'MAX_TOKENS') };
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const statusOf = (e) => (e && e.status) || 0;

  /** 모델이 막히면 다음 모델로 자동 대체한다. 404(없음)·429(한도)·503/500(과부하)은 다음 후보로, 400(키)·403(권한)은 즉시 중단.
   *  503 은 2초 뒤 한 번 더 시도한다. 실패해도 attempts(모델별 결과)를 담아 던지므로 화면에 원인을 남길 수 있다. */
  async function generateRobust(prompt, { json = false, temperature = 0.2, maxModels = 5, onAttempt, sleepMs = 2000 } = {}) {
    const attempts = []; const tried = new Set();
    const note = (a) => { attempts.push(a); if (onAttempt) { try { onAttempt(a, attempts); } catch { /* noop */ } } };
    let list = [];
    const order = [getModel()];
    const fail = (e) => { const err = new Error(e.message); err.attempts = attempts; err.status = e.status; return err; };
    for (let i = 0; i < order.length && tried.size < maxModels; i++) {
      const m = order[i]; if (tried.has(m)) continue; tried.add(m);
      for (let retry = 0; retry < 2; retry++) {
        try {
          const r = await generate(prompt, { json, temperature, model: m });
          note({ model: m, ok: true, status: 200 });
          if (m !== getModel()) setModel(m); // 성공한 모델을 기억한다
          return { ...r, attempts };
        } catch (e) {
          const st = statusOf(e);
          if (st === 503 || st === 500) { note({ model: m, ok: false, status: st, msg: '서버 과부하' }); if (retry === 0) { await sleep(sleepMs); continue; } }
          else note({ model: m, ok: false, status: st, msg: e.message });
          if (st === 400 || st === 401 || st === 403 || st === 0) throw fail(e); // 키·권한·네트워크 문제는 모델을 바꿔도 소용없다
          break;
        }
      }
      if (i === order.length - 1 && !list.length) { // 후보가 떨어지면 이 키의 모델 목록에서 보충
        try { list = await listModels(); } catch (e) { throw fail(Object.assign(new Error(`${attempts.map((a) => `${a.model}:${a.status}`).join(', ')} 모두 실패했고 모델 목록도 읽지 못했습니다.`), { status: statusOf(e) })); }
        ['gemini-flash-latest', 'gemini-flash-lite-latest', ...list.map((x) => x.id)].forEach((id) => { if (!order.includes(id)) order.push(id); });
      }
    }
    const last = attempts[attempts.length - 1] || {};
    throw fail(Object.assign(new Error(`사용 가능한 모델을 찾지 못했습니다(시도: ${attempts.map((a) => `${a.model} ${a.status}`).join(' / ')}). 잠시 뒤 다시 하거나 내일 시도하세요.`), { status: last.status }));
  }

  const api = { modelRank, generateRobust, isKeyShape, BASE, KEY, MODEL, DEFAULT_MODEL, getKey, setKey, hasKey, getModel, setModel, usage, listModels, generate, httpError };
  if (typeof window !== 'undefined') window.AiService = api;
  if (typeof globalThis !== 'undefined') globalThis.AiService = api;
})();
