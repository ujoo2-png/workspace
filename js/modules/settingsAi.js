// v7.40.0 — 설정 › 🤖 AI 연결(Gemini). 키 발급 방법부터 개인정보 주의까지 이 화면에서 안내한다.
(function () {
  const { el, toast } = window;
  window.buildAiSettingsCard = function buildAiSettingsCard() {
    const S = window.AiService;
    const status = el('span', { class: 'text-muted', style: 'font-size:12px' }, '');
    const usageEl = el('div', { class: 'text-muted', style: 'font-size:12px; margin-top:4px' }, '');
    const input = el('input', { class: 'nm-input', type: 'password', autocomplete: 'off', placeholder: 'Gemini API 키 (AIza… 또는 AQ.… 로 시작)', value: S.getKey(), style: 'flex:1; min-width:240px' });
    const modelSel = el('select', { class: 'nm-select', style: 'min-width:220px' }, [el('option', { value: S.getModel() }, `${S.getModel()} (현재)`)]);
    const refresh = () => {
      status.textContent = S.hasKey() ? '키 등록됨' : '미등록';
      const u = S.usage(); usageEl.textContent = `이번 달 앱에서 호출한 횟수: ${u.n}회${u.lastAt ? ` (마지막 ${new Date(u.lastAt).toLocaleString('sv-SE').slice(0, 16)})` : ''} — 무료 한도는 Google 이 정하며 모델별로 다릅니다(AI Studio › 사용량에서 확인).`;
    };
    refresh();
    const save = el('button', { class: 'nm-btn', type: 'button', onclick: () => {
      const v = input.value.trim();
      if (v && !S.isKeyShape(v)) { toast('키 형식이 이상합니다(공백 없이 20자 이상). 복사한 값 앞뒤에 빈칸·줄바꿈이 없는지 확인해 주세요.', 'error'); return; }
      S.setKey(v); refresh(); toast(v ? 'Gemini 키를 저장했습니다. [연결 테스트]로 확인하세요.' : 'Gemini 키를 지웠습니다.', 'success');
    } }, '저장');
    const test = el('button', { class: 'nm-btn', type: 'button', onclick: async () => {
      const v = input.value.trim(); if (v !== S.getKey()) { if (!S.isKeyShape(v)) { toast('키 형식이 올바르지 않습니다.', 'error'); return; } S.setKey(v); }
      const old = test.textContent; test.disabled = true; test.textContent = '확인 중…';
      try {
        const list = await S.listModels();
        if (!list.length) throw new Error('이 키로 쓸 수 있는 모델이 없습니다.');
        const cur = S.getModel();
        modelSel.replaceChildren(...list.map((m) => el('option', { value: m.id, selected: m.id === cur || undefined }, `${m.id}`)));
        if (!list.some((m) => m.id === cur)) { S.setModel(list[0].id); modelSel.value = list[0].id; }
        const r = await S.generate('한 단어로만 답해: 연결', { model: modelSel.value, temperature: 0 });
        refresh(); status.textContent = `연결됨 · ${r.model}`; toast(`Gemini 연결 성공 (${r.model})`, 'success');
      } catch (e) { status.textContent = '연결 실패'; toast('Gemini 연결 실패: ' + (e.message || e), 'error'); }
      test.disabled = false; test.textContent = old;
    } }, '연결 테스트 · 모델 목록');
    modelSel.addEventListener('change', () => { S.setModel(modelSel.value); toast(`모델: ${modelSel.value}`, 'success'); });

    const step = (n, t, d) => el('li', { style: 'margin:6px 0' }, [el('strong', {}, `${n}. ${t} `), ...[].concat(d)]);
    const guide = el('details', { style: 'margin-top:8px', open: S.hasKey() ? undefined : true }, [
      el('summary', { style: 'cursor:pointer; font-weight:700; font-size:13px' }, '📖 Gemini 키 발급·연결 방법 (처음 한 번)'),
      el('ol', { style: 'font-size:12px; padding-left:18px; line-height:1.55' }, [
        step(1, 'Google AI Studio 접속', ['브라우저에서 ', el('a', { href: 'https://aistudio.google.com', target: '_blank', rel: 'noopener' }, 'aistudio.google.com'), ' 을 열고 Google 계정으로 로그인합니다(만 18세 이상). 약관 동의 창이 나오면 동의합니다.']),
        step(2, 'API 키 만들기', '왼쪽(또는 상단)의 "Get API key" → "Create API key"를 누릅니다. 프로젝트를 고르라고 하면 기존 프로젝트를 선택하거나 새로 만들게 두면 됩니다. 화면 문구는 Google 이 바꿀 수 있어 조금 다를 수 있습니다.'),
        step(3, '키 복사', '만들어진 키를 복사합니다(예전 형식은 AIza…, 새 형식은 AQ.… 로 시작 — 둘 다 사용 가능). 이 키는 비밀번호와 같습니다 — 채팅·메일·GitHub 에 붙여넣지 마세요.'),
        step(4, '여기에 붙여넣기', '위 입력칸에 붙여넣고 [저장] → [연결 테스트 · 모델 목록]을 누릅니다. 성공하면 사용할 수 있는 모델 목록이 아래 선택칸에 나타납니다. 처음엔 이름에 "flash"가 들어간 모델(빠르고 무료 한도가 넉넉)을 쓰세요.'),
        step(5, '(권장) 키 보호', ['Google Cloud 콘솔 › API 및 서비스 › 사용자 인증 정보에서 이 키를 열어 ① "API 제한" → Generative Language API 만 선택, ② "애플리케이션 제한" → 웹사이트(HTTP 리퍼러) → ', el('code', {}, 'https://ejaeyoung.vercel.app/*'), ' 를 추가하세요. 키가 새어도 다른 곳에서는 못 쓰게 됩니다. (제한을 걸면 로컬 테스트 주소에서는 403 이 날 수 있습니다.)']),
        step(6, '키를 잃었거나 노출됐다면', 'AI Studio 의 키 목록에서 해당 키를 삭제하고 새로 만든 뒤 여기에 다시 저장하세요.'),
      ]),
      el('div', { style: 'margin-top:8px; padding:8px 10px; border-radius:8px; background:rgba(245,158,11,.15); font-size:12px; line-height:1.55' }, [
        el('strong', {}, '⚠️ 무료 티어의 개인정보 주의 '),
        'Google 약관상 무료(Unpaid) 사용분은 입력한 내용과 응답이 Google 제품·서비스 개선에 사용되고 사람 검토자가 읽을 수 있으며, "민감·기밀·개인 정보는 보내지 말라"고 안내합니다. 그래서 이 앱은 전송 전에 ① 이름·전화·이메일·주민번호 형태·긴 숫자(계좌)·URL 을 자동으로 [이름] [전화] 등으로 바꾸고 ② 실제로 나가는 글을 미리보기로 보여 주며 ③ 확인 체크를 해야 보냅니다. 보내는 것은 채용 공고와 경력기술서 본문뿐이고, 이력서·기본정보 원본은 보내지 않습니다. 회사명·직무·업무 내용 같은 경력 문장은 그대로 나가므로 민감하면 보내지 마세요. Google Cloud 결제 계정을 연결하면 같은 키도 "유료 서비스" 약관(학습 미사용)으로 바뀝니다 — 월 100건 정도의 사용에서는 무료 한도 안이라 실제 청구가 거의 없지만, 한도·요금은 Google 공지를 확인하세요.',
      ]),
    ]);
    return el('div', { class: 'nm-card' }, [
      el('div', { class: 'row row--between' }, [el('h3', {}, '🤖 AI 연결 (Gemini)'), status]),
      el('p', { class: 'text-muted', style: 'font-size:12px' }, '경력기술서의 "정밀 매칭 평가"와 "AI 다듬기"에 쓰입니다. 키는 이 계정에만 저장되고(RLS) 요청은 브라우저에서 Google 로 직접 갑니다. 키가 없으면 해당 버튼만 꺼지고 나머지 기능은 그대로 동작합니다.'),
      el('div', { class: 'row', style: 'gap:8px; flex-wrap:wrap; align-items:center' }, [input, save, test]),
      el('div', { class: 'row', style: 'gap:8px; margin-top:8px; align-items:center; flex-wrap:wrap' }, [el('span', { style: 'font-size:13px' }, '사용 모델'), modelSel]),
      usageEl, guide,
    ]);
  };
})();
