// 통신 계층: Firebase Realtime Database 또는 연습 모드(같은 브라우저의 여러 탭, localStorage)
// 두 모드 모두 같은 함수(set/update/get/on/remove)를 제공한다.
const Net = (() => {
  let mode = null;
  let uid = null;
  let offset = 0; // 서버 시각 - 내 시각 (ms)
  let fdb = null;

  const clean = (v) => (v === undefined ? null : JSON.parse(JSON.stringify(v)));

  // ---------- 연습 모드 (localStorage) ----------
  const KEY = 'mafia-demo-db-v1';
  const listeners = new Set();
  const loadTree = () => {
    try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
  };
  const parts = (p) => p.split('/').filter(Boolean);
  const getAt = (t, p) => {
    let cur = t;
    for (const k of parts(p)) {
      if (cur == null || typeof cur !== 'object') return null;
      cur = cur[k];
    }
    return cur === undefined ? null : cur;
  };
  const prune = (o) => {
    if (o && typeof o === 'object') {
      for (const k of Object.keys(o)) {
        o[k] = prune(o[k]);
        if (o[k] === null) delete o[k];
      }
      if (Object.keys(o).length === 0) return null;
    }
    return o === undefined ? null : o;
  };
  const setAt = (t, p, v) => {
    const ks = parts(p);
    let cur = t;
    for (let i = 0; i < ks.length - 1; i++) {
      if (cur[ks[i]] == null || typeof cur[ks[i]] !== 'object') cur[ks[i]] = {};
      cur = cur[ks[i]];
    }
    const last = ks[ks.length - 1];
    if (v === null) delete cur[last];
    else cur[last] = v;
  };
  const fire = () => {
    const t = loadTree();
    for (const l of listeners) {
      const v = getAt(t, l.path);
      const s = JSON.stringify(v);
      if (s !== l.last) {
        l.last = s;
        try { l.cb(v == null ? null : JSON.parse(s)); } catch (e) { console.error(e); }
      }
    }
  };
  const demoWrite = (fn) => {
    const t = loadTree();
    fn(t);
    localStorage.setItem(KEY, JSON.stringify(prune(t) || {}));
    setTimeout(fire, 0);
  };

  async function init() {
    const cfg = window.FIREBASE_CONFIG || {};
    const forceDemo = new URLSearchParams(location.search).has('demo');
    if (!forceDemo && cfg.apiKey && cfg.databaseURL && window.firebase) {
      firebase.initializeApp(cfg);
      await firebase.auth().setPersistence(firebase.auth.Auth.Persistence.LOCAL);
      const cred = await firebase.auth().signInAnonymously();
      uid = cred.user.uid;
      fdb = firebase.database();
      fdb.ref('.info/serverTimeOffset').on('value', (s) => { offset = s.val() || 0; });
      mode = 'firebase';
    } else {
      // 탭마다 다른 사용자가 되도록 sessionStorage에 아이디를 둔다 (새로고침해도 유지)
      uid = sessionStorage.getItem('mafia-demo-uid');
      if (!uid) {
        uid = 'u' + Math.random().toString(36).slice(2, 10);
        sessionStorage.setItem('mafia-demo-uid', uid);
      }
      window.addEventListener('storage', (e) => { if (e.key === KEY) fire(); });
      mode = 'demo';
    }
    return { uid, mode };
  }

  async function set(path, v) {
    v = clean(v);
    if (mode === 'firebase') return fdb.ref(path).set(v);
    demoWrite((t) => setAt(t, path, v));
  }
  // updates: { 'a/b': 값, 'c': 값 } (path 기준 상대 경로, 여러 경로 동시 쓰기)
  async function update(path, updates) {
    updates = clean(updates);
    if (mode === 'firebase') return fdb.ref(path).update(updates);
    demoWrite((t) => {
      for (const [k, v] of Object.entries(updates)) setAt(t, path + '/' + k, v);
    });
  }
  async function get(path) {
    if (mode === 'firebase') return (await fdb.ref(path).get()).val();
    const v = getAt(loadTree(), path);
    return v == null ? null : JSON.parse(JSON.stringify(v));
  }
  async function remove(path) { return set(path, null); }
  // path 아래에서 값(숫자)이 t 이하인 항목만 가져온다
  async function olderThan(path, t) {
    if (mode === 'firebase') return (await fdb.ref(path).orderByValue().endAt(t).get()).val();
    const v = getAt(loadTree(), path) || {};
    return Object.fromEntries(Object.entries(v).filter(([, x]) => typeof x === 'number' && x <= t));
  }

  // 값이 바뀔 때마다 cb(값) 호출. 구독 해제 함수를 돌려준다.
  function on(path, cb, onError) {
    if (mode === 'firebase') {
      const r = fdb.ref(path);
      const h = (s) => cb(s.val());
      r.on('value', h, (err) => { console.error(path, err); if (onError) onError(err); });
      return () => r.off('value', h);
    }
    const l = { path, cb, last: undefined };
    listeners.add(l);
    setTimeout(fire, 0);
    return () => listeners.delete(l);
  }

  const now = () => Date.now() + offset;

  return {
    init, set, update, get, remove, olderThan, on, now,
    get uid() { return uid; },
    get mode() { return mode; },
    resetDemo() { localStorage.removeItem(KEY); },
  };
})();
