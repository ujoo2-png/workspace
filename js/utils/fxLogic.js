// 한국수출입은행 환율 API 응답 처리용 순수 함수 모음(테스트 가능). 일반 <script>로 로드된다.
// · oapi.koreaexim.go.kr/.../exchangeJSON : [{ result:1, cur_unit:'USD', deal_bas_r:'1,350.5', ... }]
//     result 1=성공, 2=DATA 코드 오류(또는 data=AP01 누락), 3=인증코드 오류, 4=일일 호출 한도 초과
//     비영업일·오전 11시 이전엔 빈 배열이거나 result 가 1이 아닌 한 줄만 돌아온다.
// · apis.data.go.kr/B552180/exchRate/exchange : { response:{ header, body:{ items:{ item:[...] } } } }
(function () {
  const RESULT_MSG = { 2: 'DATA 코드 오류(data=AP01 누락 또는 잘못된 값)', 3: '인증코드(authkey) 오류', 4: '일일 호출 한도 초과' };

  /** KST(UTC+9) 기준 YYYYMMDD. back=며칠 전. */
  function kstCompact(back = 0, now = new Date()) {
    const t = new Date(now.getTime() + 9 * 3600 * 1000 - back * 86400000);
    return t.toISOString().slice(0, 10).replace(/-/g, '');
  }

  function isEximUrl(url) {
    return /oapi\.koreaexim\.go\.kr/i.test(url) || /exchRate\/exchange/i.test(url) || /exchangeJSON/i.test(url);
  }

  /** searchdate 를 지정한 날짜로 바꾸고, 수출입은행 직접 API 면 data=AP01 이 없을 때 붙인다. */
  function withEximParams(url, dateCompact) {
    let u;
    try { u = new URL(url); } catch { return url; }
    u.searchParams.set('searchdate', dateCompact);
    if (/koreaexim\.go\.kr/i.test(u.hostname) && !u.searchParams.get('data')) u.searchParams.set('data', 'AP01');
    return u.toString();
  }

  function itemsOf(data) {
    if (Array.isArray(data)) return data;
    const raw = data && data.response && data.response.body && data.response.body.items;
    const it = raw && (raw.item || raw);
    return it ? (Array.isArray(it) ? it : [it]) : [];
  }

  /**
   * 응답을 분석한다.
   * @returns {{status:'ok'|'pending'|'error', rows:Array, code:number|null, message:string}}
   *  ok=유효 환율 있음 / pending=오늘 고시 없음(재조회 대상) / error=키·코드 문제(재조회해도 소용없음)
   */
  function parseEximResponse(data) {
    const header = data && data.response && data.response.header;
    if (header && header.resultCode && header.resultCode !== '00') return { status: 'error', rows: [], code: null, message: header.resultMsg || '환율 API 오류' };
    const items = itemsOf(data).filter((x) => x && typeof x === 'object');
    const rows = items.filter((x) => x.cur_unit && (x.result === undefined || Number(x.result) === 1)).map((x) => ({
      unit: String(x.cur_unit).trim(),
      name: x.cur_nm || x.cur_unit,
      rate: Number(String(x.deal_bas_r ?? '').replace(/,/g, '')),
      ttb: x.ttb == null ? null : x.ttb,
      tts: x.tts == null ? null : x.tts,
    })).filter((r) => Number.isFinite(r.rate) && r.rate > 0);
    if (rows.length) return { status: 'ok', rows, code: null, message: '' };
    const codes = items.map((x) => Number(x.result)).filter((n) => Number.isFinite(n) && n !== 1);
    const code = codes.length ? codes[0] : null;
    if (code === 3 || code === 4) return { status: 'error', rows: [], code, message: RESULT_MSG[code] };
    // 빈 배열 · result 2(비영업일/미고시/파라미터) → 이전 영업일 재조회 대상
    return { status: 'pending', rows: [], code, message: code ? RESULT_MSG[code] : '고시된 환율이 없습니다' };
  }

  window.FxLogic = { kstCompact, isEximUrl, withEximParams, parseEximResponse, RESULT_MSG };
})();
