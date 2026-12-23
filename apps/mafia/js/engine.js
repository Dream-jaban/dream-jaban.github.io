// 게임 엔진: 방을 만든 기기(교실 TV 또는 소그룹 방장)에서만 실행되며 사회자 역할을 한다.
// 상태는 rooms/{code}/hs(진행 기기만 읽음)에 저장되어 새로고침해도 이어서 진행된다.
class Engine {
  constructor(code, s) {
    this.code = code;
    this.s = s;
    this.players = {};   // rooms/{code}/players
    this.acts = {};      // rooms/{code}/act (학생들의 선택)
    this.s.local = this.s.local || {}; // 봇·교사 대리 선택 { uid: { n|v|j|r: {k,t,y,ts} } }
    this.lastPub = '';
    this.lastPriv = {};
    this.lastHs = '';
    this.unsubs = [];
    this.timer = null;
    this.chan = null;
  }

  // ---------- 생성 / 이어하기 ----------
  static async create({ hostPlays = false, bundle = null } = {}) {
    await Engine.cleanupOld();
    let code = randCode();
    for (let i = 0; i < 8; i++) {
      if (!(await Net.get(`rooms/${code}/meta`))) break;
      code = randCode();
    }
    const createdAt = Net.now();
    await Net.set(`rooms/${code}/meta`, { hostUid: Net.uid, createdAt, hostPlays, ...(bundle ? { bundle } : {}) });
    await Net.set(`roomTimes/${code}`, createdAt).catch((e) => console.warn('roomTimes', e));
    // 선생님의 모둠 묶음에 이 방을 알린다 (선생님 화면의 모둠 방 목록)
    if (bundle) await Net.set(`bundles/${bundle}/rooms/${code}`, createdAt).catch((e) => console.warn('bundle', e));
    const mine = JSON.parse(localStorage.getItem('mafia-my-rooms') || '{}');
    mine[code] = createdAt;
    localStorage.setItem('mafia-my-rooms', JSON.stringify(mine));
    const saved = JSON.parse(localStorage.getItem('mafia-settings') || '{}');
    const s = {
      phase: 'lobby', hostPlays,
      settings: { len: 'normal', reveal: 'mafia', suspects: true, chat: true, autoCounts: true, counts: { mafia: 3, police: 2, doctor: 2, reporter: 1 }, ...saved },
    };
    const e = new Engine(code, s);
    await e.flush(true);
    e.run();
    localStorage.setItem('mafia-host-room', code);
    return e;
  }
  static async resume(code) {
    const meta = await Net.get(`rooms/${code}/meta`);
    if (!meta || meta.hostUid !== Net.uid) return null;
    const s = await Net.get(`rooms/${code}/hs`);
    if (!s) return null;
    const e = new Engine(code, s);
    if (s.paused == null) s.paused = false;
    e.run();
    return e;
  }

  run() {
    const base = `rooms/${this.code}`;
    this.unsubs.push(Net.on(`${base}/players`, (v) => { this.players = v || {}; this.flush(); }));
    this.unsubs.push(Net.on(`${base}/act`, (v) => { this.acts = v || {}; this.chatIn(); this.flush(); }));
    this.timer = setInterval(() => this.tick(), 250);
    // 같은 브라우저의 교사용 창에서 오는 명령
    if (window.BroadcastChannel) {
      this.chan = new BroadcastChannel('mafia-' + this.code);
      this.chan.onmessage = (e) => this.command(e.data.cmd, e.data.args || []);
    }
    // 다른 기기(선생님의 모둠 지켜보기)에서 오는 명령. 규칙상 묶음을 만든 선생님만 쓸 수 있다
    this.doneCmd = {};
    this.unsubs.push(Net.on(`${base}/tcmd`, (v) => this.teacherCmds(v), () => {}));
  }
  teacherCmds(v) {
    if (!v) return;
    const ok = ['togglePause', 'addTime', 'skip', 'setSettings', 'proxy', 'mute', 'closeRoom'];
    for (const [id, c] of Object.entries(v)) {
      if (this.doneCmd[id]) continue;
      this.doneCmd[id] = 1;
      Net.remove(`rooms/${this.code}/tcmd/${id}`).catch(() => {});
      if (!c || Math.abs(this.now - (c.ts || 0)) > 120000 || !ok.includes(c.cmd)) continue;
      let args = [];
      try { args = JSON.parse(c.a || '[]'); } catch { continue; }
      if (!Array.isArray(args)) continue;
      if (c.cmd === 'setSettings') args = [{ chat: !!(args[0] && args[0].chat) }];
      if (c.cmd === 'addTime') args = [30];
      this.command(c.cmd, args);
    }
  }
  stop() {
    this.unsubs.forEach((u) => u());
    clearInterval(this.timer);
    if (this.chan) this.chan.close();
  }

  command(cmd, args) {
    const allowed = ['start', 'pause', 'resume', 'togglePause', 'addTime', 'skip', 'setSettings', 'kick', 'assign', 'clearAssign', 'addBots', 'removeBots', 'proxy', 'toLobby', 'closeRoom', 'mute'];
    if (allowed.includes(cmd)) this[cmd](...args);
  }

  // ---------- 보조 ----------
  get now() { return Net.now(); }
  role(u) { return this.s.roles && this.s.roles[u]; }
  aliveIds() { return (this.s.order || []).filter((u) => this.s.alive[u]); }
  key() {
    const s = this.s;
    const m = { roles: 'r', night: 'n' + s.day, vote: 'v' + s.day, judgment: 'j' + s.day };
    return m[s.phase] ? `${s.gid}:${m[s.phase]}` : null;
  }
  // kind: r(역할 확인) n(밤 선택) p(기자: 기사 내기) v(투표) j(찬반)
  act(uid, kind) {
    const k = this.key();
    const a = this.acts[uid] && this.acts[uid][kind];
    const b = this.s.local[uid] && this.s.local[uid][kind];
    const ok = (x) => x && x.k === k;
    if (ok(a) && ok(b)) return (b.ts || 0) > (a.ts || 0) ? b : a;
    return ok(b) ? b : ok(a) ? a : null;
  }
  isBot(u) { return !!(this.players[u] && this.players[u].bot) || (this.s.bots && this.s.bots[u]); }
  playerList() {
    return Object.entries(this.players)
      .filter(([, p]) => p && p.name)
      .sort((a, b) => (a[1].no || 99) - (b[1].no || 99) || (a[1].joinedAt || 0) - (b[1].joinedAt || 0))
      .map(([uid, p]) => ({ uid, ...p, name: safeName(p) }));
  }
  counts(n) {
    const st = this.s.settings;
    const cm = !this.s.hostPlays; // 반 전체(교실 TV) 게임
    return limitCounts(n, st.autoCounts ? defaultCounts(n, cm) : st.counts, cm);
  }

  enter(phase, sec) {
    const s = this.s;
    s.phase = phase;
    s.startedAt = this.now;
    s.endsAt = sec ? this.now + sec * 1000 : null;
    s.paused = false;
    s.remain = null;
    s.early = false;
    this.flush(true);
  }

  // ---------- 진행 명령 ----------
  start() {
    const s = this.s;
    if (s.phase !== 'lobby' && s.phase !== 'end') return;
    const list = this.playerList();
    if (list.length < MIN_PLAYERS) return;
    const c = this.counts(list.length);
    const pool = shuffle([
      ...Array(c.mafia).fill('mafia'), ...Array(c.police).fill('police'),
      ...Array(c.doctor).fill('doctor'), ...Array(c.reporter || 0).fill('reporter'), ...Array(c.citizen).fill('citizen'),
    ]);
    s.gid = Math.random().toString(36).slice(2, 8);
    s.order = list.map((p) => p.uid);
    s.names = Object.fromEntries(list.map((p) => [p.uid, p.name]));
    s.avs = Object.fromEntries(list.map((p) => [p.uid, p.av || null]));
    s.bots = Object.fromEntries(list.filter((p) => p.bot).map((p) => [p.uid, true]));
    // 선생님이 정한 직업을 먼저 주고, 나머지는 무작위 (정해진 수를 넘친 만큼도 무작위)
    const forced = s.hostPlays ? {} : s.forced || {};
    s.roles = {};
    for (const u of shuffle([...s.order])) {
      const i = forced[u] ? pool.indexOf(forced[u]) : -1;
      if (i >= 0) s.roles[u] = pool.splice(i, 1)[0];
    }
    for (const u of s.order) if (!s.roles[u]) s.roles[u] = pool.pop();
    s.forced = {}; // 다음 판은 다시 무작위부터
    s.alive = Object.fromEntries(s.order.map((u) => [u, true]));
    s.counts = c;
    s.day = 1;
    s.results = [];
    s.ann = null; s.tally = null; s.skipVotes = 0; s.accused = null; s.judg = null; s.verdict = null;
    s.suspects = []; s.winner = null; s.log = []; s.exposed = {}; s.scoops = [];
    s.gameAt = this.now; s.chat = []; s.chatBad = []; s.chatSeen = {}; s.chatLast = {}; s.chatErr = {}; s.strikes = {}; s.muted = {};
    this.s.local = {};
    localStorage.setItem('mafia-settings', JSON.stringify(s.settings));
    this.enter('roles', DUR.roles);
  }
  pause() {
    const s = this.s;
    if (s.paused || !s.endsAt) return;
    s.paused = true;
    s.remain = Math.max(0, s.endsAt - this.now);
    this.flush(true);
  }
  resume() {
    const s = this.s;
    if (!s.paused) return;
    s.paused = false;
    s.endsAt = this.now + (s.remain || 0);
    s.remain = null;
    this.flush(true);
  }
  togglePause() { this.s.paused ? this.resume() : this.pause(); }
  addTime(sec = 30) {
    const s = this.s;
    if (!s.endsAt) return;
    if (s.paused) s.remain = (s.remain || 0) + sec * 1000;
    else s.endsAt = Math.max(s.endsAt, this.now) + sec * 1000;
    this.flush(true);
  }
  skip() {
    const s = this.s;
    if (!s.endsAt) return;
    s.paused = false;
    s.endsAt = this.now;
    this.next();
  }
  setSettings(patch) {
    const st = this.s.settings;
    Object.assign(st, patch);
    if (patch.counts) st.counts = { ...st.counts, ...patch.counts };
    localStorage.setItem('mafia-settings', JSON.stringify(st));
    this.flush(true);
  }
  // 반 전체 게임에서 선생님이 직업을 미리 정한다 (교사용 창). role이 없으면 무작위
  assign(uid, role) {
    const s = this.s;
    if (s.hostPlays || (s.phase !== 'lobby' && s.phase !== 'end')) return;
    s.forced = { ...(s.forced || {}) };
    if (role && ROLES[role]) s.forced[uid] = role; else delete s.forced[uid];
    this.flush(true);
  }
  clearAssign() { this.s.forced = {}; this.flush(true); }
  kick(uid) {
    if (this.s.phase !== 'lobby' && this.s.phase !== 'end') return;
    Net.remove(`rooms/${this.code}/players/${uid}`);
  }
  addBots(n = 1) {
    if (Net.mode !== 'demo') return; // 연습용 봇은 연습 모드에서만
    const list = this.playerList();
    const usedNo = new Set(list.map((p) => p.no));
    const usedNick = new Set(list.map((p) => p.nick));
    const freeNo = Array.from({ length: MAX_NO }, (_, i) => MAX_NO - i).filter((x) => !usedNo.has(x)); // 큰 번호부터
    const freeNick = [...ALL_NICKS].filter((x) => !usedNick.has(x)).sort(() => Math.random() - 0.5);
    const ups = {};
    let num = list.filter((p) => p.bot).length;
    for (let i = 0; i < n && list.length + i < MAX_PLAYERS && freeNo.length && freeNick.length; i++) {
      num++;
      const id = 'bot' + Math.random().toString(36).slice(2, 8);
      const gender = num % 2 ? 'm' : 'f';
      const av = pickAvatar(gender, { ...this.players, ...ups });
      const no = freeNo.shift(), nick = freeNick.shift();
      ups[id] = { name: makeName(no, nick), no, nick, gender, av, joinedAt: this.now + i, bot: true };
    }
    Net.update(`rooms/${this.code}/players`, ups);
  }
  removeBots() {
    const ups = {};
    this.playerList().filter((p) => p.bot).forEach((p) => { ups[p.uid] = null; });
    Net.update(`rooms/${this.code}/players`, ups);
  }
  // 태블릿이 없는 학생 대신 선택 (교사용 창)
  proxy(uid, kind, t, y) {
    const k = this.key();
    if (!k) return;
    this.s.local[uid] = this.s.local[uid] || {};
    this.s.local[uid][kind] = { k, t: t ?? null, y: y ?? null, ts: this.now };
    this.flush();
  }
  toLobby() {
    const s = this.s;
    s.phase = 'lobby';
    s.endsAt = null;
    s.paused = false;
    this.flush(true);
  }
  // 만든 지 12시간이 지난 방을 지운다 (새 방을 만들 때마다 실행)
  static async cleanupOld() {
    // 1) 이 기기에서 만든 방 중 12시간이 지난 방 (방장은 언제든 자기 방을 지울 수 있음)
    const mine = JSON.parse(localStorage.getItem('mafia-my-rooms') || '{}');
    for (const [c, t] of Object.entries(mine)) {
      if (Net.now() - t < ROOM_TTL) continue;
      await Net.remove(`roomTimes/${c}`).catch(() => {});
      await Net.remove(`rooms/${c}`).catch(() => {});
      delete mine[c];
    }
    localStorage.setItem('mafia-my-rooms', JSON.stringify(mine));
    // 2) 다른 기기에서 만든 방 중 12시간이 지난 방
    try {
      const old = await Net.olderThan('roomTimes', Net.now() - ROOM_TTL - 60000);
      for (const c of Object.keys(old || {})) {
        await Net.remove(`rooms/${c}`).catch(() => {});
        await Net.remove(`roomTimes/${c}`).catch(() => {});
      }
    } catch (e) { console.warn('cleanupOld', e); }
  }
  async closeRoom() {
    this.stop();
    localStorage.removeItem('mafia-host-room');
    const mine = JSON.parse(localStorage.getItem('mafia-my-rooms') || '{}');
    delete mine[this.code];
    localStorage.setItem('mafia-my-rooms', JSON.stringify(mine));
    await Net.remove(`roomTimes/${this.code}`).catch(() => {});
    const meta = await Net.get(`rooms/${this.code}/meta`).catch(() => null);
    if (meta && meta.bundle) await Net.remove(`bundles/${meta.bundle}/rooms/${this.code}`).catch(() => {});
    await Net.remove(`rooms/${this.code}`);
    location.href = 'index.html' + (Net.mode === 'demo' ? '?demo=1' : '');
  }

  // ---------- 채팅 ----------
  // 학생은 act/{uid}/c 에 글을 올리고, 진행 기기가 다시 검사한 뒤에만 다른 친구에게 보낸다
  // 채널: all(살아 있는 친구, 낮), mafia(살아 있는 마피아, 밤), dead(탈락한 친구끼리, 언제나). 탈락한 친구는 전체 채팅을 보기만 한다
  chatChannel(u) {
    const s = this.s;
    if (!s.order || !s.order.includes(u) || ['lobby', 'end', 'roles'].includes(s.phase)) return { why: 'closed' };
    if (s.settings.chat === false) return { why: 'off' };
    if (s.muted && s.muted[u]) return { why: 'muted' };
    const el = this.now - (s.startedAt || 0);
    if ((s.phase === 'morning' && el < REVEAL_AT.morning) || (s.phase === 'verdict' && el < REVEAL_AT.verdict)) return { why: 'wait' };
    if (!s.alive[u]) return { ch: 'dead' };
    if (s.phase === 'night') return this.role(u) === 'mafia' ? { ch: 'mafia' } : { why: 'closed' };
    return CHAT_PHASES.includes(s.phase) ? { ch: 'all' } : { why: 'closed' };
  }
  // 빈 목록·객체는 저장되지 않으므로(새로고침 뒤 이어하기) 쓰기 전에 채워 둔다
  chatInit() {
    const s = this.s;
    s.chat = s.chat || []; s.chatBad = s.chatBad || []; s.chatSeen = s.chatSeen || {}; s.chatLast = s.chatLast || {};
    s.chatErr = s.chatErr || {}; s.strikes = s.strikes || {}; s.muted = s.muted || {};
  }
  chatIn() {
    const s = this.s;
    if (!s.order || s.phase === 'lobby') return;
    this.chatInit();
    let changed = false;
    for (const u of s.order) {
      const c = this.acts[u] && this.acts[u].c;
      if (!c || !c.id || s.chatSeen[u] === c.id || (c.ts || 0) < (s.gameAt || 0)) continue;
      s.chatSeen[u] = c.id;
      changed = true;
      const text = String(c.t || '').trim();
      const reject = (why) => { s.chatErr = s.chatErr || {}; s.chatErr[u] = { id: c.id, why }; };
      const where = this.chatChannel(u);
      if (!where.ch) { reject(where.why); continue; }
      // 밤의 마피아는 버튼 신호만 받는다
      if (where.ch === 'mafia') {
        if (!signalOk(text)) { reject('signal'); continue; }
        if (this.now - (s.chatLast[u] || 0) < CHAT_GAP) { reject('slow'); continue; }
        this.postChat(u, text, 'mafia', c.id);
        continue;
      }
      const chk = chatCheck(text);
      if (!chk.ok) {
        reject(chk.why);
        if (chk.why === 'bad' || chk.why === 'info') {
          s.chatBad.push({ u, t: text.slice(0, 60), ts: this.now, why: chk.why });
          if (s.chatBad.length > 50) s.chatBad.shift();
        }
        if (chk.why === 'bad') {
          s.strikes[u] = (s.strikes[u] || 0) + 1;
          if (s.strikes[u] >= CHAT_STRIKES) s.muted[u] = true;
        }
        continue;
      }
      if (this.now - (s.chatLast[u] || 0) < CHAT_GAP) { reject('slow'); continue; }
      this.postChat(u, text, where.ch, c.id);
    }
    if (changed) this.flush(true);
  }
  postChat(u, text, ch, id) {
    const s = this.s;
    this.chatInit();
    s.chatLast[u] = this.now;
    s.chat.push({ id: id || Math.random().toString(36).slice(2, 9), u, t: text, ch, ts: this.now });
    if (s.chat.length > 150) s.chat.shift();
  }
  // 선생님: 채팅 금지 / 풀기 (풀면 경고 횟수도 처음부터)
  mute(u, on) {
    const s = this.s;
    if (!s.order) return;
    this.chatInit();
    if (on) s.muted[u] = true;
    else { delete s.muted[u]; s.strikes[u] = 0; }
    this.flush(true);
  }
  chatFor(ch, n = 40) {
    return (this.s.chat || []).filter((m) => m.ch === ch).slice(-n);
  }

  // ---------- 매 틱 ----------
  tick() {
    const s = this.s;
    if (!s.endsAt || s.paused) { this.flush(); return; }
    this.botActs();
    this.botChat();
    this.nightScoop();
    this.nightInv();
    const p = this.progress();
    if (p && p.total > 0 && p.done >= p.total && !s.early) {
      s.early = true;
      const wait = { roles: 2000, night: 2500, vote: 1500, judgment: 1500 }[s.phase] || 2000;
      if (s.endsAt - this.now > wait) { s.endsAt = this.now + wait; this.flush(true); }
    }
    if (this.now >= s.endsAt) this.next();
    else this.flush();
  }

  progress() {
    const s = this.s;
    const alive = this.aliveIds();
    if (s.phase === 'roles') return { done: s.order.filter((u) => this.act(u, 'r')).length, total: s.order.length };
    if (s.phase === 'night') {
      const sc = this.todayScoop();
      const ok = (u) => this.act(u, 'n') && (this.role(u) !== 'reporter' || (sc && sc.pub != null));
      return { done: alive.filter(ok).length, total: alive.length };
    }
    if (s.phase === 'vote') return { done: alive.filter((u) => this.act(u, 'v')).length, total: alive.length };
    if (s.phase === 'judgment') {
      const el = alive.filter((u) => u !== s.accused);
      return { done: el.filter((u) => this.act(u, 'j')).length, total: el.length };
    }
    return null;
  }

  // 기자: 밤에 취재 대상을 고르면(바꿀 수 없음) 바로 결과를 알려 주고, 그 밤 안에 '기사 내기 / 내지 않기'를 고른다
  todayScoop() {
    const s = this.s;
    return (s.scoops || []).find((x) => x.day === s.day) || null;
  }
  nightScoop() {
    const s = this.s;
    if (s.phase !== 'night') return;
    s.scoops = s.scoops || [];
    const reps = this.aliveIds().filter((x) => this.role(x) === 'reporter');
    let sc = this.todayScoop();
    if (!sc) {
      let first = null;
      for (const u of reps) {
        const a = this.act(u, 'n');
        if (!a || !a.t || !s.alive[a.t] || this.role(a.t) === 'reporter' || (s.exposed && s.exposed[a.t])) continue;
        if (!first || (a.ts || 0) < (first.a.ts || 0)) first = { u, a };
      }
      if (!first) return;
      sc = { day: s.day, t: first.a.t, role: this.role(first.a.t), pub: null };
      s.scoops.push(sc);
      this.flush(true);
    }
    if (sc.pub != null) return;
    let dec = null;
    for (const u of reps) {
      const a = this.act(u, 'p');
      if (a && (!dec || (a.ts || 0) < (dec.a.ts || 0))) dec = { u, a };
    }
    if (!dec) return;
    sc.pub = !!dec.a.y;
    sc.by = dec.u;
    this.flush(true);
  }
  // 경찰: 밤에 조사 대상을 고르면(바꿀 수 없음) 바로 마피아인지 알려 준다. 경찰이 2명이면 먼저 고른 친구를 함께 조사
  todayInv() {
    const s = this.s;
    return (s.results || []).find((x) => x.day === s.day) || null;
  }
  nightInv() {
    const s = this.s;
    if (s.phase !== 'night' || this.todayInv()) return;
    let first = null;
    for (const u of this.aliveIds().filter((x) => this.role(x) === 'police')) {
      const a = this.act(u, 'n');
      if (!a || !a.t || !s.alive[a.t] || this.role(a.t) === 'police') continue;
      if (!first || (a.ts || 0) < (first.ts || 0)) first = a;
    }
    if (!first) return;
    s.results = s.results || [];
    s.results.push({ day: s.day, t: first.t, mafia: this.role(first.t) === 'mafia' });
    this.flush(true);
  }
  // 연습용 봇: 잠시 뒤 무작위로 선택
  // 연습 모드 봇의 짧은 잡담
  botChat() {
    const s = this.s;
    if (!s.bots || !s.order) return;
    this.chatInit();
    const lines = { all: ['누가 마피아일까', '나는 시민이야', '어제 조용했어', '나 믿어 줘', '수상한 사람 있어?', '투표 잘하자'], mafia: ['?', '👍', '🤫', '🤔'], dead: ['아쉽다', '누가 마피아였을까'] };
    for (const u of Object.keys(s.bots)) {
      if (Math.random() > 0.003) continue;
      const where = this.chatChannel(u);
      if (!where.ch || this.now - (s.chatLast[u] || 0) < 8000) continue;
      const l = lines[where.ch];
      this.postChat(u, l[Math.floor(Math.random() * l.length)], where.ch);
      this.flush(true);
    }
  }
  botActs() {
    const s = this.s;
    const k = this.key();
    if (!k || !s.bots) return;
    const alive = this.aliveIds();
    for (const u of Object.keys(s.bots)) {
      if (Math.random() > 0.06) continue;
      const kind = { roles: 'r', night: 'n', vote: 'v', judgment: 'j' }[s.phase];
      if (s.phase === 'night' && this.role(u) === 'reporter' && s.alive[u] && this.act(u, 'n')) {
        const sc = this.todayScoop();
        if (sc && sc.pub == null && !this.act(u, 'p')) this.proxy(u, 'p', null, Math.random() < 0.5);
        continue;
      }
      if (this.act(u, kind)) continue;
      if (s.phase === 'roles') { this.proxy(u, 'r'); continue; }
      if (!s.alive[u]) continue;
      const r = this.role(u);
      let t = null, y = null;
      if (s.phase === 'night') {
        const pool = r === 'mafia' ? alive.filter((x) => this.role(x) !== 'mafia')
          : r === 'doctor' ? alive
          : r === 'reporter' ? alive.filter((x) => this.role(x) !== 'reporter' && !(s.exposed && s.exposed[x]))
          : alive.filter((x) => x !== u && !(r === 'police' && this.role(x) === 'police'));
        t = r === 'citizen' && Math.random() < 0.15 ? 'skip' : pick(pool);
      } else if (s.phase === 'vote') {
        t = Math.random() < 0.15 ? 'skip' : pick(alive.filter((x) => x !== u));
      } else if (s.phase === 'judgment') {
        if (u === s.accused) continue;
        y = Math.random() < 0.6;
      }
      this.proxy(u, kind, t, y);
    }
  }

  next() {
    const s = this.s;
    switch (s.phase) {
      case 'roles': return this.enter('night', DUR.night);
      case 'night': this.resolveNight(); return this.enter('morning', DUR.morning + (s.ann.article ? DUR.paper : 0));

      case 'morning': {
        if ((s.winner = this.winner())) return this.endGame();
        return this.enter('day', discussSeconds(this.aliveIds().length, s.settings.len));
      }
      case 'day': s.tally = {}; s.skipVotes = 0; return this.enter('vote', DUR.vote);
      case 'vote': this.resolveVote(); return this.enter('voteResult', DUR.voteResult);
      case 'voteResult':
        if (s.accused) return this.enter('defense', DUR.defense);
        s.day++;
        return this.enter('night', DUR.night);
      case 'defense': s.judg = null; return this.enter('judgment', DUR.judgment);
      case 'judgment': this.resolveJudgment(); return this.enter('verdict', DUR.verdict);
      case 'verdict':
        if ((s.winner = this.winner())) return this.endGame();
        s.day++;
        return this.enter('night', DUR.night);
    }
  }

  // 같은 팀의 선택 결정: 가장 많이 고른 사람, 동점이면 mafia는 무작위, 그 외는 가장 최근에 고른 사람
  teamDecision(members, valid, tieMode) {
    const cnt = {}, last = {};
    for (const u of members) {
      const a = this.act(u, 'n');
      if (!a || !a.t || !valid(a.t)) continue;
      cnt[a.t] = (cnt[a.t] || 0) + 1;
      last[a.t] = Math.max(last[a.t] || 0, a.ts || 0);
    }
    const ids = Object.keys(cnt);
    if (!ids.length) return null;
    const max = Math.max(...ids.map((t) => cnt[t]));
    const top = ids.filter((t) => cnt[t] === max);
    if (top.length === 1) return top[0];
    if (tieMode === 'random') return pick(top);
    return top.sort((a, b) => last[b] - last[a])[0];
  }

  resolveNight() {
    const s = this.s;
    const alive = this.aliveIds();
    const byRole = (r) => alive.filter((u) => this.role(u) === r);
    const isAlive = (t) => !!s.alive[t];
    const kill = this.teamDecision(byRole('mafia'), (t) => isAlive(t) && this.role(t) !== 'mafia', 'random');
    const heal = this.teamDecision(byRole('doctor'), isAlive, 'latest');
    this.nightInv();
    const inv = this.todayInv() ? this.todayInv().t : null;
    // 기자: 밤 안에 '기사 내기'를 골랐다면 아침 신문으로 공개 (그 밤에 기자나 대상이 탈락해도 기사는 나감)
    s.exposed = s.exposed || {};
    this.nightScoop();
    const sc = this.todayScoop();
    if (sc && sc.pub == null) sc.pub = false;
    const article = sc && sc.pub ? { t: sc.t, role: sc.role, by: sc.by } : null;
    if (article) {
      s.exposed[sc.t] = { role: sc.role, day: s.day };
      if (!s.exposed[sc.by]) s.exposed[sc.by] = { role: 'reporter', day: s.day };
    }
    const art = sc ? sc.t : null;
    const killed = kill && kill !== heal ? kill : null;
    if (killed) s.alive[killed] = false;
    // 시민들의 '의심' 지목 집계 (판정에는 쓰지 않음)
    const sus = {};
    for (const u of byRole('citizen')) {
      const a = this.act(u, 'n');
      if (a && a.t && s.alive[a.t]) sus[a.t] = (sus[a.t] || 0) + 1;
    }
    s.suspects = Object.entries(sus).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([u]) => u);
    s.ann = { day: s.day, killed, saved: !!kill && kill === heal, investigated: !!inv, article };
    s.log.push({ day: s.day, type: 'night', kill, heal, inv, art, killed });
    if (sc) s.log.push({ day: s.day, type: 'paper', by: sc.by || null, t: sc.t, pub: !!sc.pub });
  }

  resolveVote() {
    const s = this.s;
    const tally = {};
    let skip = 0;
    for (const u of this.aliveIds()) {
      const a = this.act(u, 'v');
      if (!a || !a.t) continue;
      if (a.t === 'skip') skip++;
      else if (s.alive[a.t]) tally[a.t] = (tally[a.t] || 0) + 1;
    }
    s.tally = tally;
    s.skipVotes = skip;
    const ids = Object.keys(tally);
    const max = ids.length ? Math.max(...ids.map((t) => tally[t])) : 0;
    const top = ids.filter((t) => tally[t] === max);
    s.accused = max > 0 && top.length === 1 ? top[0] : null;
    s.voteTie = max > 0 && top.length > 1 ? top : null;
    s.log.push({ day: s.day, type: 'vote', tally, accused: s.accused });
  }

  resolveJudgment() {
    const s = this.s;
    const el = this.aliveIds().filter((u) => u !== s.accused);
    let yes = 0, no = 0;
    for (const u of el) {
      const a = this.act(u, 'j');
      if (!a) continue;
      if (a.y) yes++; else no++;
    }
    const executed = yes > el.length / 2;
    if (executed) s.alive[s.accused] = false;
    s.verdict = { yes, no, eligible: el.length, executed, mafia: this.role(s.accused) === 'mafia' };
    s.log.push({ day: s.day, type: 'judgment', accused: s.accused, yes, no, executed });
  }

  winner() {
    const alive = this.aliveIds();
    const m = alive.filter((u) => this.role(u) === 'mafia').length;
    if (m === 0) return 'citizen';
    if (m >= alive.length - m) return 'mafia';
    return null;
  }
  endGame() {
    this.enter('end', 0);
  }

  // ---------- 공개 정보 / 개인 정보 기록 ----------
  revealOf(u) {
    const mode = this.s.settings.reveal;
    if (mode === 'none') return null;
    if (mode === 'role') return this.role(u);
    return this.role(u) === 'mafia' ? 'mafia' : 'notmafia';
  }

  buildPub() {
    const s = this.s;
    const pub = {
      phase: s.phase, startedAt: s.startedAt || null, endsAt: s.endsAt || null, paused: !!s.paused, remain: s.remain || null,
      hostPlays: !!s.hostPlays, settings: s.settings, key: this.key(),
    };
    if (s.phase === 'lobby') {
      pub.counts = this.counts(this.playerList().length);
      return pub;
    }
    Object.assign(pub, {
      gid: s.gid, day: s.day, order: s.order, counts: s.counts,
      players: Object.fromEntries(s.order.map((u) => [u, {
        name: s.names[u], av: (s.avs && s.avs[u]) || null, alive: !!s.alive[u], bot: !!(s.bots && s.bots[u]),
        rev: !s.alive[u] ? this.revealOf(u) : null,
        exposed: (s.exposed && s.exposed[u] && s.exposed[u].role) || null,
        exposedDay: (s.exposed && s.exposed[u] && s.exposed[u].day) || null,
      }])),
      progress: this.progress(),
      ann: ['morning', 'day', 'vote', 'voteResult', 'defense', 'judgment', 'verdict'].includes(s.phase) ? s.ann : null,
      suspects: s.settings.suspects && ['morning', 'day'].includes(s.phase) ? s.suspects : [],
      chat: this.chatFor('all'),
    });
    if (s.phase === 'vote') {
      // 투표 중에는 실시간 득표 수만 공개 (누가 누구를 찍었는지는 비공개)
      const live = {};
      for (const u of this.aliveIds()) {
        const a = this.act(u, 'v');
        if (a && a.t && a.t !== 'skip') live[a.t] = (live[a.t] || 0) + 1;
      }
      pub.tally = live;
    }
    if (['voteResult', 'defense', 'judgment', 'verdict'].includes(s.phase)) {
      pub.tally = s.tally; pub.skipVotes = s.skipVotes; pub.accused = s.accused; pub.voteTie = s.voteTie || null;
    }
    if (s.phase === 'verdict') {
      // 살아남았거나 '공개 안 함'이면 마피아 여부를 내보내지 않는다
      const open = s.verdict.executed && s.settings.reveal !== 'none';
      pub.verdict = { ...s.verdict, mafia: open && s.verdict.mafia, rev: open ? this.revealOf(s.accused) : null };
    }
    if (s.phase === 'end') {
      pub.winner = s.winner;
      pub.allRoles = s.roles;
    }
    return pub;
  }

  buildPrivs() {
    const s = this.s;
    const out = {};
    if (s.phase === 'lobby' || !s.order) return out;
    for (const u of s.order) {
      if (this.isBot(u)) continue;
      const r = this.role(u);
      const p = { gid: s.gid, role: r };
      if (r !== 'citizen') {
        p.team = s.order.filter((x) => x !== u && this.role(x) === r);
        if (s.phase === 'night') {
          p.picks = {};
          for (const x of p.team) {
            const a = s.alive[x] && this.act(x, 'n');
            if (a && a.t) p.picks[x] = a.t;
          }
        }
      }
      if (r === 'police') p.results = s.results;
      if (r === 'reporter') p.scoops = s.scoops || [];
      if (!s.alive[u]) p.chat = this.chatFor('dead');
      else if (r === 'mafia') p.chat = this.chatFor('mafia');
      if (s.muted && s.muted[u]) p.muted = true;
      if (s.chatErr && s.chatErr[u]) p.chatErr = s.chatErr[u];
      out[u] = p;
    }
    return out;
  }

  async flush(force = false) {
    const base = `rooms/${this.code}`;
    const pub = this.buildPub();
    const pubStr = JSON.stringify(pub);
    const writes = {};
    if (pubStr !== this.lastPub) { writes.pub = pub; this.lastPub = pubStr; }
    const privs = this.buildPrivs();
    for (const [u, p] of Object.entries(privs)) {
      const str = JSON.stringify(p);
      if (str !== this.lastPriv[u]) { writes[`priv/${u}`] = p; this.lastPriv[u] = str; }
    }
    const hsStr = JSON.stringify(this.s);
    if (hsStr !== this.lastHs && (force || !this.hsTimer)) {
      writes.hs = this.s;
      this.lastHs = hsStr;
      this.hsTimer = setTimeout(() => { this.hsTimer = null; }, 800);
    }
    if (Object.keys(writes).length) {
      try { await Net.update(base, writes); } catch (e) { console.error('저장 실패', e); }
    }
  }
}
