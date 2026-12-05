// v7.41.0 — AI 연결(Gemini) 패널. 설정 화면과 이력/경력 › 경력기술서의 AI 카드 안에서 같은 패널을 쓴다
// (키가 막혀 설정으로 이동하면 작업 중이던 화면을 벗어나는 문제를 없애기 위해).
(function () {
  const { el, toast } = window;
  const lastTime = (iso) => (iso ? new Date(iso).toLocaleString('sv-SE').slice(0, 16) : '');

  /** opts: { compact, onChange } — compact 는 경력기술서 안에 끼워 넣는 작은 버전(발급 안내는 접어 둠). */
  window.buildAiConnection = function buildAiConnection(opts = {}) {
    const S = window.AiService; const done = () => { if (opts.onChange) opts.onChange(); };
    const status = el('span', { class: 'text-muted', style: 'font-size:12px' }, '');
    const usageEl = el('div', { class: 'text-muted', style: 'font-size:12px; margin-top:4px' }, '');
    const probeHost = el('div', { style: 'margin-top:6px' });
    const input = el('input', { class: 'nm-input', type: 'password', autocomplete: 'off', placeholder: 'Gemini API 키 (AIza… 또는 AQ.… 로 시작)', value: S.getKey(), style: 'flex:1; min-width:240px' });
    const modelSel = el('select', { class: 'nm-select', style: 'min-width:220px' }, [el('option', { value: S.getModel() }, `${S.getModel()} (현재)`)]);
    const refresh = () => {
      status.textContent = S.hasKey() ? '키 등록됨' : '미등록';
      const u = S.usage(); usageEl.textContent = `이번 달 앱에서 호출한 횟수: ${u.n}회${u.lastAt ? ` (마지막 ${lastTime(u.lastAt)})` : ''} — 무료 한도는 Google 이 정하며 모델별로 다릅니다.`;
    };
    refresh();
    const save = el('button', { class: 'nm-btn', type: 'button', onclick: () => {
      const v = input.value.trim();
      if (v && !S.isKeyShape(v)) { toast('키 형식이 이상합니다(공백 없이 20자 이상). 복사한 값 앞뒤에 빈칸·줄바꿈이 없는지 확인해 주세요.', 'error'); return; }
      S.setKey(v); refresh(); done(); toast(v ? 'Gemini 키를 저장했습니다. [연결 테스트]로 확인하세요.' : 'Gemini 키를 지웠습니다.', 'success');
    } }, '저장');

    function drawProbe(rows) {
      probeHost.replaceChildren(el('div', { class: 'cs-probe' }, rows.map((r) => el('div', { class: `cs-probe__row ${r.ok ? 'is-ok' : 'is-bad'}` }, [
        el('span', {}, r.ok ? '✅' : '❌'), el('strong', {}, r.model), el('span', { class: 'text-muted' }, r.ok ? '사용 가능' : ({ 404: '이 키에서 없는 모델', 429: '무료 한도 0/소진', 503: '서버 과부하(잠시 뒤 재시도)', 500: '서버 오류' }[r.status] || r.msg || `오류 ${r.status}`)),
      ]))));
    }
    const test = el('button', { class: 'nm-btn nm-btn--primary', type: 'button', onclick: async () => {
      const v = input.value.trim(); if (v && v !== S.getKey()) { if (!S.isKeyShape(v)) { toast('키 형식이 올바르지 않습니다.', 'error'); return; } S.setKey(v); } else if (!S.hasKey()) { toast('먼저 키를 붙여넣고 저장하세요.', 'error'); return; }
      const old = test.textContent; test.disabled = true; test.textContent = '확인 중…'; probeHost.replaceChildren(el('div', { class: 'text-muted' }, '모델을 차례로 확인하는 중…'));
      try {
        const list = await S.listModels();
        if (!list.length) throw new Error('이 키로 쓸 수 있는 모델이 없습니다.');
        const cur = S.getModel();
        modelSel.replaceChildren(...[...new Set([cur, ...list.map((m) => m.id)])].map((id) => el('option', { value: id, selected: id === S.getModel() || undefined }, id)));
        const r = await S.generateRobust('한 단어로만 답해: 연결', { temperature: 0, onAttempt: (a, all) => drawProbe(all) });
        modelSel.value = S.getModel(); refresh(); status.textContent = `연결됨 · ${r.model}`; done();
        toast(`Gemini 연결 성공 (${r.model}) — 막히는 모델은 자동으로 건너뜁니다.`, 'success');
      } catch (e) {
        status.textContent = '연결 실패'; if (e.attempts) drawProbe(e.attempts);
        probeHost.append(el('div', { class: 'cs-warn', style: 'font-size:12px; margin-top:4px' }, `연결 실패: ${e.message || e}`));
      }
      test.disabled = false; test.textContent = old;
    } }, '연결 테스트 · 모델 자동 선택');
    modelSel.addEventListener('change', () => { S.setModel(modelSel.value); toast(`모델: ${modelSel.value}`, 'success'); });

    const step = (n, t, d) => el('li', { style: 'margin:6px 0' }, [el('strong', {}, `${n}. ${t} `), ...[].concat(d)]);
    const guide = el('details', { style: 'margin-top:8px', open: (!opts.compact && !S.hasKey()) || undefined }, [
      el('summary', { style: 'cursor:pointer; font-weight:700; font-size:13px' }, '📖 Gemini 키 발급·연결 방법 (처음 한 번)'),
      el('ol', { style: 'font-size:12px; padding-left:18px; line-height:1.55' }, [
        step(1, 'Google AI Studio 접속', ['브라우저에서 ', el('a', { href: 'https://aistudio.google.com', target: '_blank', rel: 'noopener' }, 'aistudio.google.com'), ' 을 열고 Google 계정으로 로그인합니다(만 18세 이상). 약관 동의 창이 나오면 동의합니다.']),
        step(2, 'API 키 만들기', '"Get API key" → "Create API key"를 누릅니다. 프로젝트를 고르라고 하면 기존 프로젝트를 선택하거나 새로 만들게 두면 됩니다. 화면 문구는 Google 이 바꿀 수 있어 조금 다를 수 있습니다.'),
        step(3, '키 복사', '만들어진 키를 복사합니다(예전 형식은 AIza…, 새 형식은 AQ.… 로 시작 — 둘 다 사용 가능). 이 키는 비밀번호와 같습니다 — 채팅·메일·GitHub·화면 캡처·콘솔 로그에 붙여넣지 마세요.'),
        step(4, '여기에 붙여넣기', '위 입력칸(Gemini 칸)에 붙여넣고 [저장] → [연결 테스트 · 모델 자동 선택]을 누릅니다. 설정의 다른 카드(TMDB 등)에 붙이지 않도록 주의하세요. 모델이 막혀 있으면(404/429/503) 앱이 알아서 다른 모델로 바꿔 시도하고 결과를 아래 표로 보여 줍니다.'),
        step(5, '(권장) 키 보호', ['Google Cloud 콘솔 › API 및 서비스 › 사용자 인증 정보에서 이 키를 열어 ① "API 제한" → Generative Language API 만 선택, ② "애플리케이션 제한" → 웹사이트(HTTP 리퍼러) → ', el('code', {}, 'https://ejaeyoung.vercel.app/*'), ' 를 추가하세요. 키가 새어도 다른 곳에서는 못 쓰게 됩니다.']),
        step(6, '키가 노출됐다면', 'AI Studio 의 키 목록에서 해당 키를 삭제하고 새로 만든 뒤 여기에 다시 저장하세요.'),
      ]),
      el('div', { style: 'margin-top:8px; padding:8px 10px; border-radius:8px; background:rgba(245,158,11,.15); font-size:12px; line-height:1.55' }, [
        el('strong', {}, '⚠️ 무료 티어의 개인정보 주의 '),
        'Google 약관상 무료(Unpaid) 사용분은 입력한 내용과 응답이 Google 제품·서비스 개선에 사용되고 사람 검토자가 읽을 수 있으며 "민감·기밀·개인 정보는 보내지 말라"고 안내합니다. 그래서 이 앱은 전송 전에 이름·전화·이메일·주민번호 형태·긴 숫자·URL 을 자동으로 가리고, 실제로 나가는 글을 미리보기로 보여 주며, 확인 체크를 해야 보냅니다. 회사명·업무 내용 같은 경력 문장은 그대로 나가므로 민감하면 보내지 마세요. Google Cloud 결제 계정을 연결하면 같은 키도 "유료 서비스" 약관(학습 미사용)으로 바뀝니다.',
      ]),
    ]);
    return el('div', { class: 'cs-conn' }, [
      el('div', { class: 'row', style: 'gap:8px; flex-wrap:wrap; align-items:center' }, [input, save, test, status]),
      el('div', { class: 'row', style: 'gap:8px; margin-top:8px; align-items:center; flex-wrap:wrap' }, [el('span', { style: 'font-size:13px' }, '사용 모델'), modelSel]),
      probeHost, usageEl, guide,
    ]);
  };

  window.buildAiSettingsCard = function buildAiSettingsCard() {
    return el('div', { class: 'nm-card' }, [
      el('h3', {}, '🤖 AI 연결 (Gemini)'),
      el('p', { class: 'text-muted', style: 'font-size:12px' }, '경력기술서의 "정밀 평가"와 "AI 다듬기"에 쓰입니다. 같은 연결 패널이 이력/경력 › 경력기술서 화면에도 있어, 작업 중에 이 화면으로 이동하지 않고 바로 재연결할 수 있습니다. 키는 이 계정에만 저장되고(RLS) 요청은 브라우저에서 Google 로 직접 갑니다.'),
      window.buildAiConnection({}),
    ]);
  };
})();
