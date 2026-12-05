// Supabase 모드 스토어. localStore.js와 동일한 인터페이스를 구현해 app.js가
// 두 모드를 구분하지 않고 쓸 수 있게 한다.
// supabase-js는 CDN(ESM)에서 동적 import() 하므로, 'local' 모드에서는 네트워크 요청조차 나가지 않는다.
// 동적 import()는 이 파일 자체가 일반 <script>(비-모듈)여도 그대로 사용할 수 있다.
(function () {
  // "로그인 상태 유지"를 체크하지 않으면 Supabase 세션을 sessionStorage에만 저장해
  // 탭/브라우저를 닫으면 사라지게 한다(로컬 모드와 동일한 정책). Supabase 클라이언트는
  // 세션을 이 storage 어댑터로만 읽고 쓰므로, 로그인 시점에 REMEMBER_KEY만 바꿔주면
  // 이후의 모든 내부 저장이 알아서 올바른 저장소로 향한다.
  const REMEMBER_KEY = 'workspace:auth:remember';
  const dynamicStorage = {
    getItem(key) {
      try {
        const remember = localStorage.getItem(REMEMBER_KEY) === '1';
        return (remember ? localStorage : sessionStorage).getItem(key);
      } catch {
        return null;
      }
    },
    setItem(key, value) {
      try {
        const remember = localStorage.getItem(REMEMBER_KEY) === '1';
        (remember ? localStorage : sessionStorage).setItem(key, value);
      } catch {}
    },
    removeItem(key) {
      try { localStorage.removeItem(key); } catch {}
      try { sessionStorage.removeItem(key); } catch {}
    },
  };

  // deleted_at(소프트 삭제) 컬럼이 있는 테이블만 명시한다. 이 목록에 없는 테이블에 대해
  // list()가 .is('deleted_at', null) 필터를 걸면 Postgres가 42703(컬럼 없음) 에러를 던지고,
  // 이 에러가 state.js의 refreshAll()에서 조용히 삼켜지면서(.catch(() => []))
  // "등록했는데 목록에 안 보임" 버그로 이어진다(챌린저/차량 정비·주유 기록 등).
  const TABLES_WITH_SOFT_DELETE = new Set([
    'projects', 'schedules', 'programs', 'vehicles', 'playlist_items', 'knowledge_docs', 'devlogs',
    'career_education', 'career_certifications', 'career_trainings', 'career_memberships',
    'career_awards', 'career_experiences', 'career_photos',
    'career_statements', // v7.38.0 (0034) — 경력기술서
    'career_documents', // v7.22.0 (0025) — career_basic_info는 사용자당 1행이라 deleted_at 없음
    'health_medications', // v7.19.0 (0023) — health_med_logs는 챌린지 체크인처럼 hard delete라 deleted_at 없음
    // v7.24.0 (0027): 증권 — 계좌/보유종목은 기록 보존을 위해 소프트 삭제. stock_trades는 hard delete.
    'brokerage_accounts', 'stock_holdings',
    // v7.24.0 (0028): 배당 기록도 소프트 삭제(수익 요약에서 조용히 빠지지 않게).
    'stock_dividends',
    'routines', // v7.33.0 (0032) — 루틴은 소프트 삭제(수행 기록 보존). 스냅샷/로그/주간 브리핑은 hard delete.
  ]);

  class SupabaseStore {
    constructor({ url, anonKey }) {
      if (!url || !anonKey) {
        throw new Error('Supabase 설정이 비어 있습니다. js/config.js의 supabaseUrl/supabaseAnonKey를 채워주세요.');
      }
      this._url = url;
      this._anonKey = anonKey;
      this._client = null;
      this._channels = new Map();
    }

    async _ensureClient() {
      if (this._client) return this._client;
      const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2');
      this._client = createClient(this._url, this._anonKey, {
        auth: { persistSession: true, autoRefreshToken: true, storage: dynamicStorage },
      });
      return this._client;
    }

    // ---- Auth: 이메일/비밀번호 + 회원가입 + 관리자 승인(QMS 스타일) ----
    // profiles.approved/role은 마이그레이션 0011에서 추가된다. 승인 전에는 세션이 있어도
    // 앱 진입을 막고, 승인 대기 화면을 보여준다(로그인 자체는 Supabase Auth가 성공시킨 뒤 여기서 게이트).
    async _fetchProfile(userId) {
      const client = await this._ensureClient();
      const { data } = await client.from('profiles').select('*').eq('id', userId).maybeSingle();
      return data;
    }

    async getSession() {
      const client = await this._ensureClient();
      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      if (!data.session) return null;
      const profile = await this._fetchProfile(data.session.user.id);
      if (!profile || profile.status !== 'approved') {
        return { user: data.session.user, mode: 'supabase', pending: true };
      }
      return { user: { ...data.session.user, name: profile.name, role: profile.role }, mode: 'supabase' };
    }

    // 첫 가입자는 즉시 승인+admin, 이후 가입자는 승인 대기(pending)로 등록된다.
    async signUp({ email, password, name }) {
      const client = await this._ensureClient();
      const { count } = await client.from('profiles').select('id', { count: 'exact', head: true });
      const isFirstUser = !count || count === 0;
      const { data, error } = await client.auth.signUp({ email, password, options: { data: { name } } });
      if (error) throw error;
      const userId = data.user?.id;
      let becameAdmin = false;
      if (userId) {
        // v7.25.0: 0029의 profiles_one_admin 유니크 인덱스가 "admin 1명"을 강제한다.
        // 동시 가입 등으로 admin upsert가 충돌하면 user/pending으로 재시도한다(경쟁 상태 안전).
        const base = { id: userId, email, name: name || email };
        const tryUpsert = (row) => client.from('profiles').upsert(row).then((r) => r.error);
        let upsertErr = await tryUpsert({ ...base, role: isFirstUser ? 'admin' : 'user', status: isFirstUser ? 'approved' : 'pending' });
        if (upsertErr && isFirstUser) {
          // 누군가 먼저 admin이 되었다는 뜻 → 일반 사용자(승인 대기)로 등록.
          upsertErr = await tryUpsert({ ...base, role: 'user', status: 'pending' });
        } else {
          becameAdmin = isFirstUser && !upsertErr;
        }
        if (upsertErr) throw new Error(upsertErr.message || '프로필 저장에 실패했습니다.');
      }
      if (becameAdmin) return { pending: false, message: '첫 번째 계정은 관리자로 즉시 활성화됩니다.' };
      return { pending: true, message: '회원가입 신청이 접수되었습니다. 관리자 승인 후 로그인할 수 있습니다. (이메일 확인이 필요할 수 있습니다)' };
    }

    async signIn(email, password, remember = false) {
      // dynamicStorage가 참조하는 플래그이므로, 클라이언트가 세션을 저장하기 전에 먼저 세팅한다.
      try { localStorage.setItem(REMEMBER_KEY, remember ? '1' : '0'); } catch {}
      const client = await this._ensureClient();
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw new Error('아이디(이메일) 또는 비밀번호가 올바르지 않습니다.');
      const profile = await this._fetchProfile(data.user.id);
      // v7.25.0 보안 강화: "승인된 계정만 로그인"을 화이트리스트로 보장한다.
      // 이전에는 pending/rejected만 차단해 status가 없거나(null/오타 등) 예외값이면 통과했다.
      // 이제는 status !== 'approved'면 프로필 유무와 무관하게 세션을 즉시 파기하고 거부한다.
      if (!profile || profile.status !== 'approved') {
        try { await client.auth.signOut(); } catch { /* 세션 파기 실패는 무시(서버 세션은 만료됨) */ }
        if (!profile) throw new Error('계정 정보를 찾을 수 없습니다. 관리자에게 문의해 주세요.');
        if (profile.status === 'rejected') throw new Error('가입이 거절된 계정입니다. 관리자에게 문의해 주세요.');
        return { pending: true, message: '아직 관리자 승인 대기 중입니다. 승인 후 다시 로그인해 주세요.' };
      }
      return { user: { ...data.user, name: profile.name, role: profile.role }, mode: 'supabase' };
    }

    async signOut() {
      const client = await this._ensureClient();
      await client.auth.signOut();
    }

    // 로그인된 상태에서 현재 비밀번호를 확인한 뒤 새 비밀번호로 바꾼다(설정 화면 "비밀번호 변경").
    // Supabase Auth의 updateUser는 그 자체로 현재 비밀번호를 요구하지 않으므로, 여기서는
    // signInWithPassword로 재인증해 현재 비밀번호가 맞는지 먼저 확인한다.
    async changePassword(currentPassword, newPassword) {
      const client = await this._ensureClient();
      const { data } = await client.auth.getSession();
      const email = data?.session?.user?.email;
      if (!email) throw new Error('로그인 정보를 확인할 수 없습니다. 다시 로그인해 주세요.');
      const { error: reauthError } = await client.auth.signInWithPassword({ email, password: currentPassword });
      if (reauthError) throw new Error('현재 비밀번호가 올바르지 않습니다.');
      if (!newPassword || newPassword.length < 6) throw new Error('새 비밀번호는 6자 이상이어야 합니다.');
      const { error } = await client.auth.updateUser({ password: newPassword });
      if (error) throw error;
    }

    // 비밀번호를 잊은 경우 이메일로 재설정 링크를 보낸다(로그인 화면 "비밀번호를 잊으셨나요?").
    async sendPasswordReset(email) {
      const client = await this._ensureClient();
      const { error } = await client.auth.resetPasswordForEmail(email);
      if (error) throw error;
    }

    // ---- 관리자 승인 관리 (profiles.role === 'admin'인 사용자만 UI에서 노출됨) ----
    async listPendingUsers() {
      const client = await this._ensureClient();
      const { data, error } = await client.from('profiles').select('*').eq('status', 'pending');
      if (error) throw error;
      return data.map((p) => ({ id: p.id, username: p.email, name: p.name, status: p.status, created_at: p.created_at }));
    }
    async listAllUsers() {
      const client = await this._ensureClient();
      const { data, error } = await client.from('profiles').select('*');
      if (error) throw error;
      return data.map((p) => ({ id: p.id, username: p.email, name: p.name, role: p.role, status: p.status, created_at: p.created_at }));
    }
    async approveUser(userId) {
      const client = await this._ensureClient();
      const { error } = await client.from('profiles').update({ status: 'approved' }).eq('id', userId);
      if (error) throw error;
    }
    async rejectUser(userId) {
      const client = await this._ensureClient();
      const { error } = await client.from('profiles').update({ status: 'rejected' }).eq('id', userId);
      if (error) throw error;
    }

    async onAuthChange(cb) {
      const client = await this._ensureClient();
      const { data } = client.auth.onAuthStateChange((_event, session) => {
        cb(session ? { user: session.user, mode: 'supabase' } : null);
      });
      return () => data.subscription.unsubscribe();
    }

    // ---- 데이터 CRUD (RLS가 user_id를 강제하므로 여기서는 그대로 전달) ----
    // columns: 'a,b,c' — 큰 컬럼(첨부파일 base64 본문 등)을 빼고 가볍게 읽을 때 쓴다(기본 '*').
    // v7.26.0: 사용량 화면용 서버 통계(0031 마이그레이션의 app_usage_stats RPC). 함수가 없으면 안내 오류.
    async usageStats() {
      const client = await this._ensureClient();
      const { data, error } = await client.rpc('app_usage_stats');
      if (error) {
        if (/app_usage_stats|42883|PGRST202|schema cache/i.test(`${error.code || ''} ${error.message || ''}`)) throw new Error('사용량 함수(0031)가 아직 없어요. Supabase SQL Editor에서 supabase/combined/all_migrations_0001_to_0031.sql을 실행해 주세요.');
        throw error;
      }
      return data;
    }

    async list(table, { where, orderBy, ascending = true, columns } = {}) {
      const client = await this._ensureClient();
      let q = client.from(table).select(columns || '*');
      if (TABLES_WITH_SOFT_DELETE.has(table)) q = q.is('deleted_at', null);
      if (where) for (const [k, v] of Object.entries(where)) q = q.eq(k, v);
      if (orderBy) q = q.order(orderBy, { ascending });
      const { data, error } = await q;
      if (error) throw error;
      return data;
    }

    /** v7.40.0: 소프트 삭제된 행만(복구 화면용). */
    async listDeleted(table, { where } = {}) {
      const client = await this._ensureClient();
      let q = client.from(table).select('*').not('deleted_at', 'is', null);
      if (where) for (const [k, v] of Object.entries(where)) q = q.eq(k, v);
      const { data, error } = await q;
      if (error) throw error;
      return data;
    }

    async get(table, id) {
      const client = await this._ensureClient();
      const { data, error } = await client.from(table).select('*').eq('id', id).maybeSingle();
      if (error) throw error;
      return data;
    }

    // opts.columns: 응답으로 돌려받을 컬럼(첨부파일은 본문 base64를 다시 받지 않도록 메타 컬럼만 요청한다).
    async create(table, obj, opts = {}) {
      const client = await this._ensureClient();
      const { data, error } = await client.from(table).insert(obj).select(opts.columns || '*').single();
      if (error) throw error;
      return data;
    }

    // 여러 행을 "한 번의 요청"으로 insert한다(PostgREST는 배열 insert를 한 문장=원자적으로 처리).
    // 혈압 수축기/이완기처럼 한 번의 입력이 여러 행이 될 때 왕복 횟수를 줄이기 위한 것(v7.19.0).
    async createMany(table, rows) {
      if (!rows || !rows.length) return [];
      const client = await this._ensureClient();
      const { data, error } = await client.from(table).insert(rows).select();
      if (error) throw error;
      return data;
    }

    async update(table, id, patch) {
      const client = await this._ensureClient();
      const { data, error } = await client.from(table).update(patch).eq('id', id).select().single();
      if (error) throw error;
      return data;
    }

    async softDelete(table, id) {
      // deleted_at 컬럼이 없는 테이블(챌린저·차량 정비 기록 등)은 소프트 삭제 대신
      // 실제로 행을 삭제한다. 그렇지 않으면 update()가 없는 컬럼을 참조해 에러가 난다.
      if (!TABLES_WITH_SOFT_DELETE.has(table)) return this.remove(table, id);
      return this.update(table, id, { deleted_at: new Date().toISOString() });
    }

    async remove(table, id) {
      const client = await this._ensureClient();
      const { error } = await client.from(table).delete().eq('id', id);
      if (error) throw error;
    }

    // ---- 기기 간 설정 동기화(js/services/settingsSync.js가 사용, 0022_user_settings.sql) ----
    // user_settings는 사용자당 1행(user_id PK)이다. 행이 없으면 null(=아직 시드되지 않음),
    // 테이블이 없거나 RLS/네트워크 오류면 throw — 호출부(settingsSync)가 로컬 전용으로 폴백한다.
    async loadUserSettings() {
      const client = await this._ensureClient();
      const { data, error } = await client.from('user_settings').select('settings').maybeSingle();
      if (error) throw error;
      return data ? (data.settings || {}) : null;
    }

    async saveUserSettings(userId, settings) {
      const client = await this._ensureClient();
      const { error } = await client.from('user_settings').upsert({ user_id: userId, settings }, { onConflict: 'user_id' });
      if (error) throw error;
    }

    subscribe(table, cb) {
      // 비동기 초기화이므로 즉시 unsubscribe 함수를 반환할 수 있게 프라미스를 감싼다.
      let unsub = () => {};
      this._ensureClient().then((client) => {
        const channel = client
          .channel(`realtime:${table}`)
          .on('postgres_changes', { event: '*', schema: 'public', table }, () => {
            this.list(table).then(cb).catch(console.error);
          })
          .subscribe();
        this._channels.set(table, channel);
        unsub = () => client.removeChannel(channel);
      });
      return () => unsub();
    }
  }

  window.SupabaseStore = SupabaseStore;
})();
