// 아주 작은 해시 라우터. 일반 <script>로 로드된다.
(function () {
  const routes = new Map();
  let currentUnmount = null;

  function registerRoute(path, renderFn) {
    routes.set(path, renderFn);
  }

  function navigate(path) {
    if (location.hash !== `#${path}`) location.hash = `#${path}`;
    else render();
  }

  function currentPath() {
    const hash = location.hash.replace(/^#/, '');
    return hash || '/home';
  }

  let renderSeq = 0; // v7.38.0: 늦게 끝난 이전 렌더가 새 화면 위에 덮어쓰지 않도록 순번으로 구분한다.
  let started = false;

  async function render() {
    const seq = ++renderSeq;
    const path = currentPath();
    const view = routes.get(path) || routes.get('/home');
    const root = document.getElementById('view-root');
    if (!root) return;

    if (typeof currentUnmount === 'function') {
      try {
        currentUnmount();
      } catch (e) {
        console.warn('이전 화면 정리 중 오류', e);
      }
      currentUnmount = null;
    }

    root.innerHTML = '';
    document.querySelectorAll('.nav-item').forEach((n) => n.classList.toggle('nav-item--active', n.dataset.path === path));

    let result;
    try {
      result = await view(root);
    } catch (e) {
      // v7.38.0: 화면 렌더 중 오류가 나도 조용히 빈 화면이 되지 않도록 안내 + 다시 시도 버튼을 보여 준다.
      console.error('화면 렌더링 실패:', path, e);
      if (seq === renderSeq) {
        root.innerHTML = '';
        const box = document.createElement('div');
        box.className = 'nm-card';
        box.style.margin = '16px';
        const msg = document.createElement('div');
        msg.textContent = `화면을 불러오지 못했습니다: ${(e && e.message) || e}`;
        const btn = document.createElement('button');
        btn.className = 'nm-btn';
        btn.style.marginTop = '8px';
        btn.textContent = '다시 시도';
        btn.addEventListener('click', () => render());
        box.append(msg, btn);
        root.append(box);
      }
      return;
    }
    if (seq !== renderSeq) { if (typeof result === 'function') { try { result(); } catch {} } return; } // 더 새로운 렌더가 이미 진행 중
    if (typeof result === 'function') currentUnmount = result;
    // 설정 화면에서 이 메뉴에 연결해둔 커스텀 API가 있으면 화면 하단에 카드로 보여준다.
    if (window.injectDiagramButton) window.injectDiagramButton(root, path);
    if (window.renderCustomApiWidgetsForRoute) window.renderCustomApiWidgetsForRoute(root, path);
  }

  function startRouter() {
    if (!started) { window.addEventListener('hashchange', render); started = true; }
    render();
    // v7.38.0: 첫 진입 직후 root 가 비어 있으면(초기 데이터·세션 확정 타이밍) 한 번 더 그린다.
    setTimeout(() => { const r = document.getElementById('view-root'); if (r && !r.firstChild) render(); }, 400);
  }

  window.registerRoute = registerRoute;
  window.navigate = navigate;
  window.startRouter = startRouter;
})();
