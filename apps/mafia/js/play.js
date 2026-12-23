// 학생 화면 (태블릿). host=1 이면 모둠 방장: 엔진도 함께 실행한다.
let code = null;
let pub = null;
let players = {};
let priv = null;
let myAct = {};
let optimistic = {};  // 방금 누른 선택 (서버 반영 전)
let engine = null;
let viewKey = '';
let lastPhaseKey = '';
let revealState = '';
let chatGid = null;

const me = () => Net.uid;
const dq = () => (Net.mode === 'demo' ? '&demo=1' : '');
// 화면 내용이 실제로 바뀔 때만 다시 그린다 (진행 중 갱신으로 터치가 끊기지 않게)
function put(h) {
  const real = $('#screen');
  if (real.__h === h) return false;
  real.__h = h;
  real.innerHTML = h;
  return true;
}
const scrProxy = { set innerHTML(h) { put(h); } };
const screen = () => scrProxy;

async function main() {
  await Net.init();
  if (Net.mode === 'demo') document.body.insertAdjacentHTML('beforeend', '<div class="demo-banner">연습 모드</div>');
  Sfx.setVolume(Math.min(Sfx.volume, 0.4));
  if (qs('host') != null) return hostFlow();
  const r = qs('room');
  if (r) return enterRoom(r);
  showCodeScreen();
}

// ---------- 입장 ----------
function showCodeScreen(err = '') {
  screen().innerHTML = `
    <div class="hero">${sp('badge_citizen', 'round', 'width:110px')}<div class="logo-t">우리반 마피아</div><p>방 번호 5자리를 넣어요</p></div>
    <input class="field code-in" id="codeIn" inputmode="numeric" maxlength="5" placeholder="00000" value="${esc(localStorage.getItem('mafia-join-room') || '')}">
    <button class="btn gold" id="codeGo" style="font-size:20px;padding:16px">들어가기</button>
    <div class="muted" style="text-align:center;color:#ff9c95">${esc(err)}</div>`;
  const go = () => { const v = $('#codeIn').value.replace(/\D/g, ''); if (v.length === 5) { Sfx.unlock(); enterRoom(v); } };
  $('#codeGo').onclick = go;
  $('#codeIn').onkeydown = (e) => { if (e.key === 'Enter') go(); };
}

async function hostFlow() {
  const prev = localStorage.getItem('mafia-host-room');
  if (prev) {
    const e = await Engine.resume(prev);
    if (e && e.s.hostPlays) { engine = e; return enterRoom(e.code); }
    if (e) e.stop();
  }
  screen().innerHTML = `
    <div class="hero">${sp('badge_citizen', 'round', 'width:110px')}<h1>모둠 방 만들기</h1>
    <p>친구 5명 이상이 모이면 시작할 수 있어요.<br>방을 만든 내 태블릿이 사회자 역할도 함께 해요.<br>(내 역할도 다른 친구처럼 비밀이에요)</p></div>
    ${genderPick()}
    ${pickerHtml()}
    <div class="muted" style="font-size:14px;text-align:center;margin-top:6px">선생님이 알려 준 묶음 번호 (없으면 비워 두기)</div>
    <input class="field" id="bundleIn" inputmode="numeric" maxlength="4" placeholder="0000" value="${esc(lastBundle())}" style="text-align:center;letter-spacing:8px;font-size:22px">
    <div id="mkErr" style="color:#ff9c95;font-size:14px;text-align:center"></div>
    <button class="btn gold" id="mk" style="font-size:20px;padding:16px">방 만들기</button>`;
  bindGender();
  bindPicker();
  $('#mk').onclick = async () => {
    if (!gender) { $('#mkErr').textContent = '성별을 골라요'; return; }
    if (!selNo || !selNick) { $('#mkErr').textContent = '번호와 별명을 골라요'; return; }
    const b = $('#bundleIn').value.replace(/\D/g, '');
    if (b && b.length !== 4) { $('#mkErr').textContent = '묶음 번호는 4자리예요. 없으면 비워 두세요'; return; }
    Sfx.unlock();
    $('#mk').disabled = true;
    if (b) {
      const live = await Net.get(`bundles/${b}/live`).catch(() => null);
      if (!live || Net.now() - live > ROOM_TTL) { $('#mk').disabled = false; $('#mkErr').textContent = `묶음 번호 ${b}을(를) 찾을 수 없어요. 선생님께 다시 확인해요`; return; }
      localStorage.setItem('mafia-bundle-join', JSON.stringify({ b, at: Net.now() }));
    }
    engine = await Engine.create({ hostPlays: true, bundle: b || null });
    await Net.set(`rooms/${engine.code}/players/${me()}`, { name: makeName(selNo, selNick), no: selNo, nick: selNick, gender, av: pickAvatar(gender, {}), joinedAt: Net.now() });
    enterRoom(engine.code);
  };
}

// 12시간 안에 넣었던 묶음 번호는 다음 방을 만들 때 미리 채운다
function lastBundle() {
  try { const o = JSON.parse(localStorage.getItem('mafia-bundle-join')); return o && Net.now() - o.at < ROOM_TTL ? o.b : ''; } catch { return ''; }
}

async function enterRoom(c) {
  const meta = await Net.get(`rooms/${c}/meta`);
  if (!meta) { localStorage.removeItem('mafia-join-room'); return showCodeScreen(`방 ${c}을(를) 찾을 수 없어요. 번호를 다시 확인해요.`); }
  code = c;
  localStorage.setItem('mafia-join-room', c);
  history.replaceState(null, '', `play.html?room=${c}${engine ? '&host=1' : ''}${dq()}`);
  const base = `rooms/${c}`;
  Net.on(`${base}/pub`, (v) => { pub = v; render(); });
  Net.on(`${base}/players`, (v) => {
    players = v || {};
    if (pub && !players[me()] && viewKey === 'wait') viewKey = ''; // 내보내진 경우
    render();
  });
  Net.on(`${base}/priv/${me()}`, (v) => { priv = v; render(); });
  Net.on(`${base}/act/${me()}`, (v) => { myAct = v || {}; render(); });
  setInterval(loop, 250);
}

// ---------- 공통 ----------
const nameOf = (u) => (pub && pub.players && pub.players[u] ? pub.players[u].name : (players[u] ? safeName(players[u]) : '?'));
const inGame = () => pub && pub.order && pub.order.includes(me()) && pub.phase !== 'lobby';
const myRole = () => priv && priv.gid === pub.gid ? priv.role : null;
function chosen(kind) {
  const o = optimistic[kind];
  if (o && o.k === pub.key) return o;
  const a = myAct[kind];
  return a && a.k === pub.key ? a : null;
}
function act(kind, data) {
  const v = { k: pub.key, ts: Net.now(), ...data };
  optimistic[kind] = v;
  Net.update(`rooms/${code}/act/${me()}`, { [kind]: v });
  Sfx.select();
  if (navigator.vibrate) navigator.vibrate(30);
  render(true);
}

function render(force) {
  renderHostBar();
  if (!pub) return;
  if (pub.gid !== chatGid) { chatGid = pub.gid; chatSeen = {}; chatSent = null; chatNote = ''; closeChat(); }
  renderChat();
  document.body.classList.toggle('night', ['night', 'roles'].includes(pub.phase));
  const joinedMe = players[me()];
  let key;
  if (pub.phase === 'lobby') key = joinedMe ? 'wait' : 'name';
  else if (!inGame()) key = 'late';
  else key = 'game:' + pub.phase + ':' + pub.startedAt;

  if (key.startsWith('game') && key !== lastPhaseKey) {
    lastPhaseKey = key;
    optimistic = {};
    if (['night', 'vote', 'judgment', 'roles'].includes(pub.phase) && navigator.vibrate) navigator.vibrate([80, 60, 80]);
  }
  renderTop();
  renderDock();
  if (key === 'name') { if (viewKey !== 'name') { viewKey = 'name'; nameScreen(); } else updateNames(); return; }
  viewKey = key;
  if (key === 'wait') return waitScreen();
  if (key === 'late') return lateScreen();
  gameScreen();
}

function renderTop() {
  const t = $('#topbar');
  const show = pub && pub.phase !== 'lobby';
  t.classList.toggle('hidden', !show);
  if (!show) return;
  $('#meLbl').textContent = `방 ${code} · ${nameOf(me())}`;
  $('#phLbl').innerHTML = `${pub.day && pub.phase !== 'end' ? `<small>${pub.day}일차</small>` : ''}${PHASE_LABEL[pub.phase]}`;
}

// ---------- 성별 고르기 ----------
let gender = null;
const genderPick = () => `
    <div class="gender" id="gender">
      <button data-g="m">${sp('pa1', '', 'width:96px')}<b>남학생</b></button>
      <button data-g="f">${sp('pa2', '', 'width:96px')}<b>여학생</b></button>
    </div>`;
function bindGender(onPick) {
  $('#gender').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    gender = b.dataset.g;
    $$('#gender button').forEach((x) => x.classList.toggle('on', x === b));
    Sfx.select();
    if (onPick) onPick();
  };
}
function genderScreen() {
  screen().innerHTML = `
    <div class="hero"><h2>성별을 골라요</h2><p class="muted">방 ${esc(code)}</p></div>
    ${genderPick()}`;
  bindGender(() => { Sfx.unlock(); nameScreen(); });
}

// ---------- 이름 고르기: 번호 + 별명 ----------
let selNo = null, selNick = null, nickTab = NICK_TABS[0].id;
const pickerHtml = () => `
    <div class="panel pick">
      <div class="pick-h">내 번호</div>
      <div class="nos" id="nos"></div>
      <div class="pick-h">별명</div>
      <div class="tabs" id="nickTabs">${NICK_TABS.map((t) => `<button data-t="${t.id}">${t.label}</button>`).join('')}</div>
      <div class="nicks" id="nicks"></div>
      <div class="preview" id="preview"></div>
    </div>`;
function takenBy(key) {
  return new Set(Object.entries(players).filter(([u, p]) => u !== me() && p && p.name).map(([, p]) => p[key]));
}
function updatePicker() {
  if (!$('#nos')) return;
  const tNo = takenBy('no'), tNick = takenBy('nick');
  if (tNo.has(selNo)) selNo = null; // 그 사이 다른 친구가 고른 경우
  if (tNick.has(selNick)) selNick = null;
  const nos = Array.from({ length: MAX_NO }, (_, i) => i + 1)
    .map((n) => `<button data-no="${n}" class="${n === selNo ? 'on' : ''}" ${tNo.has(n) ? 'disabled' : ''}>${n}</button>`).join('');
  if ($('#nos').innerHTML !== nos) $('#nos').innerHTML = nos;
  $$('#nickTabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === nickTab));
  const tab = NICK_TABS.find((t) => t.id === nickTab);
  const nicks = tab.list.map((n) => `<button data-nk="${n}" class="${n === selNick ? 'on' : ''}" ${tNick.has(n) ? 'disabled' : ''}>${n}</button>`).join('');
  if ($('#nicks').innerHTML !== nicks) $('#nicks').innerHTML = nicks;
  $('#preview').innerHTML = selNo && selNick ? `<b class="hl">${makeName(selNo, selNick)}</b>` : `<span class="muted">${!selNo ? '번호를' : '별명을'} 골라요</span>`;
  if ($('#nameGo')) $('#nameGo').disabled = !(selNo && selNick);
}
function bindPicker() {
  $('#nos').onclick = (e) => { const b = e.target.closest('button'); if (!b || b.disabled) return; selNo = +b.dataset.no; Sfx.select(); updatePicker(); };
  $('#nickTabs').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; nickTab = b.dataset.t; Sfx.click(); updatePicker(); };
  $('#nicks').onclick = (e) => { const b = e.target.closest('button'); if (!b || b.disabled) return; selNick = b.dataset.nk; Sfx.select(); updatePicker(); };
  updatePicker();
}
function nameScreen() {
  if (!gender) return genderScreen();
  screen().innerHTML = `
    <div class="hero"><h2>번호와 별명을 골라요</h2><p class="muted">방 ${esc(code)} · ${gender === 'm' ? '남학생' : '여학생'} <a class="relink" id="reGender">다시 고르기</a></p></div>
    ${pickerHtml()}
    <div id="nameErr" style="color:#ff9c95;font-size:14px;text-align:center"></div>
    <button class="btn gold" id="nameGo" style="font-size:20px;padding:16px" disabled>들어가기</button>`;
  $('#reGender').onclick = () => { gender = null; genderScreen(); };
  $('#nameGo').onclick = join;
  bindPicker();
}
const updateNames = updatePicker;
async function join() {
  if (!selNo || !selNick) return;
  if (takenBy('no').has(selNo) || takenBy('nick').has(selNick)) { $('#nameErr').textContent = '다른 친구가 먼저 골랐어요. 다시 골라요.'; updatePicker(); return; }
  Sfx.unlock();
  const others = Object.fromEntries(Object.entries(players).filter(([u]) => u !== me()));
  await Net.set(`rooms/${code}/players/${me()}`, { name: makeName(selNo, selNick), no: selNo, nick: selNick, gender, av: pickAvatar(gender, others), joinedAt: Net.now() });
  Sfx.good();
}

function waitScreen() {
  const n = Object.values(players).filter((p) => p && p.name).length;
  screen().innerHTML = `
    <div class="hero">${sp(avOf(players[me()]), 'float', 'width:120px')}
      <h2>${esc(nameOf(me()))}, 들어왔어요!</h2>
      <p>지금 <b class="hl">${n}명</b>이 모였어요.<br>${engine ? '친구들이 모두 들어오면 위의 <b>게임 시작</b>을 눌러요.' : pub.hostPlays ? '방장이 게임을 시작할 때까지 기다려요.' : '선생님이 게임을 시작할 때까지 기다려요.'}</p>
    </div>
    <div class="panel prompt"><div class="q">게임 방법</div><div class="h">
      시작하면 카드를 <b>꾹 누르고 있는 동안만</b> 내 역할이 보여요.<br>
      밤에는 <b>모두가 동시에</b> 한 명을 골라요. 시민은 가장 의심되는 친구를 골라요.<br>
      낮에는 토론하고 투표해요. 가장 많은 표를 받은 친구는 최후 변론 뒤 찬반 투표로 탈락이 정해져요.<br>
      마피아를 모두 찾으면 시민 팀 승리, 마피아 수가 시민 편 수와 같아지면 마피아 팀 승리!</div></div>
    <button class="btn ghost" id="leave">이름 바꾸기</button>`;
  $('#leave').onclick = () => { gender = null; Net.remove(`rooms/${code}/players/${me()}`); };
}
function lateScreen() {
  screen().innerHTML = `<div class="hero">${sp('tok_night', 'round', 'width:120px')}<h2>게임 진행 중</h2><p>다음 판부터 참가할 수 있어요</p></div>`;
}

// ---------- 게임 화면 ----------
function tileHtml(u, { sel = false, disabled = false, mates = [], memo = '', dead = false, sus = false, votes = 0 } = {}) {
  return `<button class="tile ${sel ? 'sel' : ''} ${dead ? 'dead' : ''} ${sus ? 'sus' : ''}" data-u="${esc(u)}" ${disabled ? 'disabled' : ''}>
    ${mates.length ? `<div class="mates">${mates.map((m) => `<span>${esc(m)}</span>`).join('')}</div>` : ''}
    ${votes ? `<span class="vcount">${votes}표</span>` : ''}
    ${memo === '의심' || memo === '믿음' ? `<span class="memo ${memo === '의심' ? 'sus' : 'trust'}">${memo}</span>` : ''}
    ${shownExposed(pub, u) ? `<span class="conf ${shownExposed(pub, u)}">${ROLES[shownExposed(pub, u)].name}</span>` : ''}
    ${sp(avOf(pub.players[u]), 'av')}<div class="nm">${esc(nameOf(u))}${u === me() ? ' (나)' : ''}</div></button>`;
}
const aliveIds = () => pub.order.filter((u) => pub.players[u].alive);

function gameScreen() {
  const ph = pub.phase;
  const el = screen();
  const role = myRole();
  const amAlive = shownAlive(pub, me());

  if (ph === 'end') return endScreen();
  if (!amAlive) return ghostScreen();

  if (ph === 'roles') {
    const done = chosen('r');
    el.innerHTML = `
      <div class="hero"><h2>내 역할 카드</h2><p>눌러서 역할 확인</p>${pub.hostPlays && pub.counts ? `<div class="row" style="justify-content:center">${['mafia', 'police', 'doctor', 'reporter', 'citizen'].filter((r) => pub.counts[r] > 0).map((r) => `<span class="chip ${r}">${ROLES[r].name} ${pub.counts[r]}</span>`).join('')}</div>` : ''}</div>
      <div class="cardback" id="cardback">?</div>
      <button class="btn ${done ? '' : 'gold'}" id="okRole" style="font-size:18px;padding:16px" ${done ? 'disabled' : ''}>${done ? '확인 완료' : '역할을 확인했어요'}</button>
      <div class="donebar">${groupProgress('역할 확인')}</div>`;
    bindHold($('#cardback'), roleOverlay);
    $('#okRole').onclick = () => { if (!window.__seenRole) { toast('먼저 카드를 꾹 눌러 역할을 확인해요'); return; } act('r', {}); };
    return;
  }

  if (ph === 'night' && role === 'reporter') return reporterNight();
  if (ph === 'night' && role === 'police') return policeNight();

  if (ph === 'night') {
    const c = chosen('n');
    const team = new Set((priv && priv.team) || []);
    const picks = (priv && priv.picks) || {};
    const prompts = {
      mafia: ['누구를 습격할까요?', '(동점인 경우 무작위)'],
      police: ['누구를 조사할까요?', ''],
      doctor: ['누구를 치료할까요?', ''],
      reporter: ['누구를 취재할까요?', ''],
      citizen: ['가장 의심되는 친구를 골라요', ''],
    };
    const [q, h] = prompts[role] || prompts.citizen;
    const cands = aliveIds();
    el.innerHTML = `
      <div class="panel prompt"><div class="q">${q}</div>${h ? `<div class="h">${h}</div>` : ''}</div>
      <div class="grid" id="grid">${cands.map((u) => {
        let dis = false;
        if (role === 'mafia') dis = u === me() || team.has(u);
        else if (role === 'police') dis = u === me() || team.has(u);
        else if (role === 'reporter') dis = u === me() || team.has(u) || !!shownExposed(pub, u);
        else if (role === 'citizen') dis = u === me();
        const mates = Object.entries(picks).filter(([, t]) => t === u).map(([m]) => nameOf(m));
        return tileHtml(u, { sel: c && c.t === u, disabled: dis, mates });
      }).join('')}</div>
      ${role === 'citizen' ? `<button class="btn ${c && c.t === 'skip' ? 'gold' : ''}" id="skip">기권하기</button>` : ''}
      <div class="donebar">${c ? (c.t === 'skip' ? '기권 완료 · 시간 안에 변경 가능' : '선택 완료 · 시간 안에 변경 가능') : ''}${groupProgress('선택 완료')}</div>`;
    $('#grid').onclick = (e) => { const b = e.target.closest('.tile'); if (b && !b.disabled) act('n', { t: b.dataset.u }); };
    if ($('#skip')) $('#skip').onclick = () => act('n', { t: 'skip' });
    return;
  }

  if (ph === 'morning' || ph === 'verdict') {
    if (pub.hostPlays) return groupAnnounce(ph);
    const revealed = elapsedMs(pub) >= REVEAL_AT[ph];
    if (!revealed) {
      el.innerHTML = `<div class="hero">${sp(ph === 'morning' ? 'tok_day' : 'tok_vote', 'soft float', 'width:130px')}<h2>TV 화면을 봐 주세요</h2><p>${ph === 'morning' ? '아침 발표 중' : '판결 발표 중'}</p></div>`;
      return;
    }
    let msg = '', news = '';
    if (ph === 'morning') {
      const a = pub.ann || {};
      msg = a.killed ? `<b class="hl-red">${esc(nameOf(a.killed))}</b> 탈락` : a.saved ? '의사의 치료 성공 · 탈락 없음' : '조용한 밤 · 탈락 없음';
      if (a.article && elapsedMs(pub) >= REVEAL_AT.paper) {
        const r = ROLES[a.article.role];
        news = `<div class="panel news">${sp('badge_reporter', 'round', 'width:52px')}<div><div class="muted" style="font-size:13px">우리반 신문${a.article.by ? ` · 기자 ${esc(nameOf(a.article.by))} 취재` : ''}</div><div style="font-size:18px;font-weight:700"><span class="hl">${esc(nameOf(a.article.t))}</span> · <span style="color:${r.color}">${r.name}</span></div></div></div>`;
      }
    } else {
      const v = pub.verdict;
      msg = !v.executed ? `찬성 표 부족<br><b class="hl-green">${esc(nameOf(pub.accused))}</b> 생존` : pub.settings.reveal === 'none' ? `<b class="hl-red">${esc(nameOf(pub.accused))}</b>${iGa(nameOf(pub.accused))} 투표로 탈락했습니다.` : `<b class="hl-red">${esc(nameOf(pub.accused))}</b> 탈락${v.rev === 'notmafia' ? '<br>마피아 아님' : v.rev ? `<br>${ROLES[v.rev].name}` : ''}`;
    }
    el.innerHTML = `<div class="hero">${sp(ph === 'morning' ? 'tok_day' : 'tok_vote', 'soft', 'width:110px')}<h2>${ph === 'morning' ? '아침' : '판결'}</h2><p style="font-size:18px">${msg}</p></div>${news}`;
    return;
  }

  if (ph === 'day') {
    const memos = loadMemos();
    el.innerHTML = `
      <div class="panel prompt"><div class="q">토론 시간</div><div class="h">친구를 누르면 나만 보는 메모: 의심 → 믿음 → 없음</div></div>
      <div class="grid" id="grid">${pub.order.map((u) => tileHtml(u, { dead: !shownAlive(pub, u), memo: memos[u] || '', sus: (pub.suspects || []).includes(u) })).join('')}</div>`;
    $('#grid').onclick = (e) => {
      const b = e.target.closest('.tile');
      if (!b) return;
      const m = loadMemos();
      const cyc = ['', '의심', '믿음'];
      m[b.dataset.u] = cyc[(cyc.indexOf(m[b.dataset.u] || '') + 1) % 3];
      localStorage.setItem('mafia-memo-' + pub.gid, JSON.stringify(m));
      Sfx.click();
      gameScreen();
    };
    return;
  }

  if (ph === 'vote') {
    const c = chosen('v');
    const memos = loadMemos();
    el.innerHTML = `
      <div class="panel prompt"><div class="q">마피아로 의심되는 친구에게 투표</div><div class="h">비밀 투표 · 시간 안에 변경 가능</div></div>
      <div class="grid" id="grid">${aliveIds().filter((u) => u !== me()).map((u) => tileHtml(u, { sel: c && c.t === u, memo: memos[u] || '', votes: pub.hostPlays ? (pub.tally || {})[u] || 0 : 0 })).join('')}</div>
      <button class="btn ${c && c.t === 'skip' ? 'gold' : ''}" id="skip">기권하기</button>
      <div class="donebar">${c ? (c.t === 'skip' ? '기권 완료' : '투표 완료') : ''}${groupProgress('투표 완료')}</div>`;
    $('#grid').onclick = (e) => { const b = e.target.closest('.tile'); if (b) act('v', { t: b.dataset.u }); };
    $('#skip').onclick = () => act('v', { t: 'skip' });
    return;
  }

  if (ph === 'voteResult') {
    const acc = pub.accused;
    el.innerHTML = `<div class="hero">${sp('tok_vote', 'soft', 'width:110px')}<h2>투표 결과</h2><p style="font-size:18px">${acc ? `<b class="hl">${esc(nameOf(acc))}</b> 최다 득표 · ${pub.tally[acc]}표<br>곧 최후 변론` : '탈락 없음'}</p></div>`;
    return;
  }

  if (ph === 'defense') {
    const acc = pub.accused;
    el.innerHTML = acc === me()
      ? `<div class="hero">${sp('tok_defense', 'soft float', 'width:140px')}<h1 class="hl">내 차례!</h1><p style="font-size:18px">마피아가 아닌 이유를 말해요</p></div>`
      : `<div class="hero">${sp('tok_defense', 'soft', 'width:120px')}<h2><span class="hl">${esc(nameOf(acc))}</span> 최후 변론</h2><p>곧 찬반 투표</p></div>`;
    return;
  }

  if (ph === 'judgment') {
    const acc = pub.accused;
    if (acc === me()) {
      el.innerHTML = `<div class="hero">${sp('tok_vote', 'soft float', 'width:120px')}<h2>친구들이 투표 중</h2><p>${pub.hostPlays ? '곧 판결 발표' : '결과는 TV에서 발표'}</p></div><div class="donebar">${groupProgress('투표 완료')}</div>`;
      return;
    }
    const c = chosen('j');
    el.innerHTML = `
      <div class="hero">${sp('tok_vote', 'soft', 'width:100px')}<h2><span class="hl">${esc(nameOf(acc))}</span> 찬반 투표</h2><p class="muted">찬성이 절반을 넘으면 탈락</p></div>
      <div class="judge"><button class="yes ${c && c.y === true ? 'sel' : ''}" data-y="1">찬성<small>탈락</small></button><button class="no ${c && c.y === false ? 'sel' : ''}" data-y="0">반대<small>생존</small></button></div>
      <div class="donebar">${c ? '선택 완료 · 시간 안에 변경 가능' : ''}${groupProgress('투표 완료')}</div>`;
    $$('.judge button').forEach((b) => { b.onclick = () => act('j', { y: b.dataset.y === '1' }); });
  }
}

// ---------- 모둠 게임: TV 없이 각자 화면에 진행 화면 ----------
function groupProgress(lbl) {
  const p = pub.progress;
  return pub.hostPlays && p && p.total ? `<div class="muted" style="margin-top:4px">${lbl} ${p.done} / ${p.total}명</div>` : '';
}
// 발표 단계 번호 (TV 화면과 같은 시점)
const STAGES = { morning: [3200, 5800, REVEAL_AT.morning], verdict: [2800, 5600, REVEAL_AT.verdict] };
function stageOf(ph) {
  const el = elapsedMs(pub);
  return (STAGES[ph] || []).filter((t) => el >= t).length;
}
// 발표 효과음: 그 단계에 막 들어선 순간에만 한 번 (늦게 열거나 새로고침하면 소리 없음)
let lastSfxKey = '';
function sfxOnce(k, at, f) {
  if (lastSfxKey === k) return;
  lastSfxKey = k;
  if (elapsedMs(pub) - at < 1500) f();
}
function groupAnnounce(ph, tail = '') {
  const el = { set innerHTML(h) { put(h + tail); } };
  const st = stageOf(ph);
  const k = `${ph}:${pub.startedAt}:${st}`;
  const at = st ? STAGES[ph][st - 1] : 0;
  const nm = (u) => esc(nameOf(u));
  if (ph === 'morning') {
    const a = pub.ann || {};
    if (st === 0) { el.innerHTML = `<div class="hero">${sp('tok_day', 'round float', 'width:140px')}<h1>${pub.day}일차 아침</h1></div>`; return; }
    if (st === 1) { el.innerHTML = `<div class="hero">${sp('tok_day', 'round', 'width:120px')}<h1>지난 밤…</h1></div>`; return; }
    if (st === 2) {
      el.innerHTML = `<div class="hero">${sp('tok_night', 'round', 'width:120px')}<h2>${a.killed || a.saved ? '마피아의 습격…' : '밤사이 소식…'}</h2></div>`;
      sfxOnce(k, at, () => Sfx.heartbeat());
      return;
    }
    if (a.killed) {
      el.innerHTML = `<div class="hero"><div class="row" style="justify-content:center;gap:16px">${sp('tok_rip', 'soft pop', 'width:96px')}${sp(avOf(pub.players[a.killed]), 'av pop', 'width:96px')}</div><h1><span class="hl-red">${nm(a.killed)}</span> 탈락</h1><p>마피아의 습격</p></div>`;
      sfxOnce(k, at, () => Sfx.bad());
    } else if (a.saved) {
      el.innerHTML = `<div class="hero">${sp('av_protected', 'av pop', 'width:130px')}<h1 class="hl-green">의사의 치료 성공</h1><p>탈락 없음</p></div>`;
      sfxOnce(k, at, () => Sfx.save());
    } else {
      el.innerHTML = `<div class="hero">${sp('tok_alive', 'soft pop', 'width:110px')}<h1>조용한 밤</h1><p>탈락 없음</p></div>`;
      sfxOnce(k, at, () => Sfx.good());
    }
    return;
  }
  const v = pub.verdict;
  const acc = pub.accused;
  const counts = `<div class="row" style="justify-content:center;gap:22px;font-size:20px"><div><b class="hl-red" style="font-size:40px">${v.yes}</b><br>찬성</div><div style="align-self:center">VS</div><div><b class="hl-green" style="font-size:40px">${v.no}</b><br>반대</div></div>`;
  if (st === 0) { el.innerHTML = `<div class="hero">${sp('tok_vote', 'soft', 'width:100px')}<h2>${nm(acc)} 판결</h2>${counts}</div>`; return; }
  if (!v.executed) {
    el.innerHTML = `<div class="hero">${sp(avOf(pub.players[acc]), 'av pop', 'width:110px')}<p>찬성 표 부족</p><h1 class="hl-green">${nm(acc)} 생존</h1>${counts}</div>`;
    sfxOnce(k, at, () => Sfx.save());
    return;
  }
  const mode = pub.settings.reveal;
  if (st < 3) {
    el.innerHTML = `<div class="hero">${sp(avOf(pub.players[acc]), 'av', 'width:120px')}<h1>${mode === 'none' ? `${nm(acc)}${iGa(nameOf(acc))} 투표로 탈락했습니다.` : `${nm(acc)}${eunNeun(nameOf(acc))}…${mode === 'mafia' ? ' 과연…' : ''}`}</h1>${st === 2 && mode !== 'none' ? `<h2>${mode === 'role' ? '바로…' : '마피아일까…?'}</h2>` : ''}</div>`;
    if (st === 2 && mode !== 'none') sfxOnce(k, at, () => Sfx.heartbeat());
    return;
  }
  let word, cls = '', card = null;
  if (mode === 'role' && v.rev) { word = ROLES[v.rev].name; cls = v.rev === 'mafia' ? 'hl-red' : 'hl'; card = ROLES[v.rev].card; }
  else if (mode === 'none') word = '탈락';
  else if (v.mafia) { word = '마피아'; cls = 'hl-red'; card = 'card_mafia'; }
  else { word = '마피아 아님'; cls = 'hl'; }
  el.innerHTML = `<div class="hero"><div class="row" style="justify-content:center;gap:16px">${card ? sp(card, 'card pop', 'width:110px') : ''}${sp('tok_rip', 'soft pop', 'width:90px')}</div>
    ${mode === 'none' ? `<h1>${nm(acc)}${iGa(nameOf(acc))} 투표로 탈락했습니다.</h1>` : `<p style="font-size:18px">${nm(acc)} 탈락</p><h1 class="${cls}">${word}</h1>`}</div>`;
  sfxOnce(k, at, () => (v.mafia ? Sfx.good() : Sfx.bad()));
}

// ---------- 기자: 밤에 취재하면 바로 결과를 보고, 기사를 낼지 고른다 ----------
function myScoop() {
  return myRole() === 'reporter' && priv && priv.scoops ? priv.scoops.find((x) => x.day === pub.day) || null : null;
}
function reporterNight() {
  const el = screen();
  const c = chosen('n');
  const sc = myScoop();
  if (sc) {
    const r = ROLES[sc.role];
    const p = chosen('p');
    const decided = sc.pub != null ? sc.pub : p ? p.y : null;
    el.innerHTML = `
      <div class="hero">${sp('badge_reporter', 'round', 'width:90px')}<div class="muted">취재 결과</div>
        <h2>${esc(nameOf(sc.t))}</h2><h1 style="color:${r.color};margin:0">${r.name}</h1></div>
      ${decided == null ? `
      <div class="panel prompt"><div class="q">기사를 낼까요?</div><div class="h">기사를 내면 내가 기자인 것도 아침에 공개돼요</div></div>
      <div class="row" style="justify-content:center;gap:12px">
        <button class="btn gold" data-y="1" style="font-size:20px;padding:16px 24px">기사 내기</button>
        <button class="btn" data-y="0" style="font-size:20px;padding:16px 24px">내지 않기</button>
      </div>
      <div class="donebar">밤이 끝나기 전에 골라요</div>` : `<div class="donebar">${decided ? '기사를 냅니다 · 아침 신문에 실려요' : '기사를 내지 않습니다'}</div>`}`;
    $$('button[data-y]').forEach((b) => { b.onclick = () => act('p', { y: b.dataset.y === '1' }); });
    return;
  }
  if (c) {
    el.innerHTML = `<div class="hero">${sp('badge_reporter', 'round float', 'width:100px')}<h2>취재 중…</h2><p>${esc(nameOf(c.t))}</p></div>`;
    return;
  }
  const team = new Set((priv && priv.team) || []);
  const picks = (priv && priv.picks) || {};
  el.innerHTML = `
    <div class="panel prompt"><div class="q">누구를 취재할까요?</div><div class="h">한 번 고르면 바꿀 수 없어요</div></div>
    <div class="grid" id="grid">${aliveIds().map((u) => {
      const dis = u === me() || team.has(u) || !!shownExposed(pub, u);
      const mates = Object.entries(picks).filter(([, t]) => t === u).map(([m]) => nameOf(m));
      return tileHtml(u, { disabled: dis, mates });
    }).join('')}</div>`;
  $('#grid').onclick = (e) => {
    const b = e.target.closest('.tile');
    if (!b || b.disabled) return;
    if (confirm(`${nameOf(b.dataset.u)} 친구를 취재할까요? 바꿀 수 없어요.`)) act('n', { t: b.dataset.u });
  };
}
// ---------- 경찰: 밤에 조사하면 바로 결과를 본다 ----------
function policeNight() {
  const el = screen();
  const c = chosen('n');
  const res = priv && priv.results ? priv.results.find((x) => x.day === pub.day) : null;
  if (res) {
    el.innerHTML = `
      <div class="hero">${sp('ico_investigate', 'ico', 'width:100px')}<div class="muted">조사 결과</div>
        <h2>${esc(nameOf(res.t))}</h2><h1 style="margin:0;color:${res.mafia ? '#ff8d86' : '#8ff0bd'}">${res.mafia ? '마피아' : '마피아 아님'}</h1></div>
      <div class="donebar">조사 완료 · 다음 밤에 다시 조사할 수 있어요${groupProgress('선택 완료')}</div>`;
    return;
  }
  if (c) {
    el.innerHTML = `<div class="hero">${sp('ico_investigate', 'ico float', 'width:100px')}<h2>조사 중…</h2><p>${esc(nameOf(c.t))}</p></div>`;
    return;
  }
  const team = new Set((priv && priv.team) || []);
  const picks = (priv && priv.picks) || {};
  el.innerHTML = `
    <div class="panel prompt"><div class="q">누구를 조사할까요?</div><div class="h">한 번 고르면 바꿀 수 없어요${team.size ? ' · 동료가 먼저 고르면 그 친구를 함께 조사해요' : ''}</div></div>
    <div class="grid" id="grid">${aliveIds().map((u) => {
      const mates = Object.entries(picks).filter(([, t]) => t === u).map(([m]) => nameOf(m));
      return tileHtml(u, { disabled: u === me() || team.has(u), mates });
    }).join('')}</div>
    <div class="donebar">${groupProgress('선택 완료')}</div>`;
  $('#grid').onclick = (e) => {
    const b = e.target.closest('.tile');
    if (!b || b.disabled) return;
    if (confirm(`${nameOf(b.dataset.u)} 친구를 조사할까요? 바꿀 수 없어요.`)) act('n', { t: b.dataset.u });
  };
}
function scoopOverlay() {
  const sc = myScoop();
  if (!sc) return `${sp('tok_night', 'round', 'width:120px')}<div class="res">경찰의 발언을 기다리세요</div>`;
  const r = ROLES[sc.role];
  return `${sp('badge_reporter', 'round', 'width:110px')}<div class="res">${esc(nameOf(sc.t))}</div>
    <div class="res" style="font-size:40px;color:${r.color}">${r.name}</div>`;
}
function ghostScreen() {
  const ph = pub.phase;
  // 모둠 게임은 TV가 없으므로 탈락한 친구도 발표를 자기 화면으로 본다
  if (pub.hostPlays && (ph === 'morning' || ph === 'verdict')) {
    return groupAnnounce(ph, '<div class="donebar">탈락 · 말하지 않고 지켜봐요</div>');
  }
  let now = `지금은 <b class="hl">${PHASE_LABEL[ph]}</b>`;
  if (pub.hostPlays && pub.accused) {
    const nm = `<b class="hl">${esc(nameOf(pub.accused))}</b>`;
    if (ph === 'voteResult') now = `${nm} 최다 득표 · ${(pub.tally || {})[pub.accused] || 0}표`;
    if (ph === 'defense') now = `${nm} 최후 변론`;
    if (ph === 'judgment') now = `${nm} 찬반 투표`;
  } else if (pub.hostPlays && ph === 'voteResult') now = '투표 결과 · 탈락 없음';
  const votes = (u) => (pub.hostPlays && ph === 'vote' ? (pub.tally || {})[u] || 0 : 0);
  screen().innerHTML = `<div class="hero ghost-wrap">${sp('badge_ghost', 'round float', 'width:110px')}<h2>탈락</h2>
    <p><b>말하지 않고</b> 지켜봐요<br>${now}</p></div>
    <div class="grid">${pub.order.map((u) => tileHtml(u, { dead: !shownAlive(pub, u), disabled: true, votes: votes(u) })).join('')}</div>`;
}

function endScreen() {
  const role = pub.allRoles[me()];
  const win = pub.winner === ROLES[role].team;
  screen().innerHTML = `
    <div class="hero">${sp(ROLES[role].card, 'card pop', 'width:170px')}
      <h1>${pub.winner === 'citizen' ? '시민 팀 승리!' : '마피아 팀 승리!'}</h1>
      <p style="font-size:18px">나는 <b style="color:${ROLES[role].color}">${ROLES[role].name}</b> · ${win ? '우리 팀 승리' : '우리 팀 패배'}</p></div>
    <div class="panel prompt"><div class="q">모두의 역할</div><div class="row" style="margin-top:8px">${pub.order.map((u) => `<span class="chip ${pub.allRoles[u]}">${esc(nameOf(u))} · ${ROLES[pub.allRoles[u]].name}</span>`).join('')}</div></div>`;
  if (win && !window.__endSfx) { window.__endSfx = pub.gid; Sfx.fanfare(); }
}

function loadMemos() { try { return JSON.parse(localStorage.getItem('mafia-memo-' + pub.gid)) || {}; } catch { return {}; } }

// ---------- 꾹 누르기 ----------
// 누르는 동안 화면이 다시 그려져 버튼이 바뀌어도 닫히도록, 손을 떼는 것은 창 전체에서 받는다
let holdOv = null;
function hideHold() { if (holdOv) { holdOv.remove(); holdOv = null; } }
['pointerup', 'pointercancel', 'blur'].forEach((t) => window.addEventListener(t, hideHold));
document.addEventListener('visibilitychange', hideHold);
function bindHold(el, contentFn) {
  if (!el || el.__hold) return;
  el.__hold = true;
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    hideHold();
    holdOv = document.createElement('div');
    holdOv.className = 'hold-view';
    holdOv.innerHTML = contentFn();
    document.body.appendChild(holdOv);
  });
  el.addEventListener('pointerleave', hideHold);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}
function roleOverlay() {
  const r = myRole();
  if (!r) return '<div class="res">역할을 불러오는 중…</div>';
  window.__seenRole = true;
  const R = ROLES[r];
  const team = (priv.team || []).map((u) => `${esc(nameOf(u))}${pub.players[u] && !shownAlive(pub, u) ? '(탈락)' : ''}`);
  let res = r === 'police' && priv.results && priv.results.length
    ? `<div class="results">${priv.results.map((x) => `<div>${x.day}일차 밤 · ${esc(nameOf(x.t))} → ${x.mafia ? '<b class="hl-red">마피아!</b>' : '마피아 아님'}</div>`).join('')}</div>` : '';
  if (r === 'reporter' && priv.scoops && priv.scoops.length) {
    res = `<div class="results">${priv.scoops.map((x) => `<div>${x.day}일차 밤 · ${esc(nameOf(x.t))} → ${ROLES[x.role].name}${x.pub ? ' (기사 냄)' : ''}</div>`).join('')}</div>`;
  }
  return `${sp(R.card, 'card')}
    <div class="res" style="color:${R.color}">나는 ${R.name}</div>
    <div class="desc">${R.desc}<br><b>${R.goal}</b></div>
    ${team.length ? `<div class="mates">같은 ${R.name} 친구: <span class="hl">${team.join(', ')}</span></div>` : ''}${res}`;
}
function nightResultOverlay() {
  const r = myRole();
  const res = r === 'police' && priv.results ? priv.results.find((x) => x.day === pub.day) : null;
  if (res) {
    return `${sp('ico_investigate', 'ico', 'width:110px')}<div class="res">${esc(nameOf(res.t))}</div>
      <div class="res ${res.mafia ? 'hl-red' : 'hl-green'}" style="font-size:40px">${res.mafia ? '마피아' : '마피아 아님'}</div>`;
  }
  if (r === 'reporter' && myScoop()) return scoopOverlay();
  return `${sp('tok_night', 'round', 'width:120px')}<div class="res">경찰의 발언을 기다리세요</div>`;
}

function renderDock() {
  const d = $('#dock');
  const show = inGame() && pub.phase !== 'roles' && pub.phase !== 'end';
  d.classList.toggle('hidden', !show);
  if (!show) { d.dataset.h = ''; closeChat(); return; }
  const afterNight = (pub.phase === 'morning' && elapsedMs(pub) >= REVEAL_AT.morning) || ['day', 'vote', 'voteResult', 'defense', 'judgment', 'verdict'].includes(pub.phase);
  const h = `r${afterNight ? 1 : 0}`;
  if (d.dataset.h !== h) {
    d.dataset.h = h;
    d.innerHTML = `<button class="btn" id="holdRole">내 역할 확인</button>${afterNight ? '<button class="btn" id="holdNight">조사 결과</button>' : ''}<button class="btn chat-btn" id="chatBtn">채팅<span class="badge hidden" id="chatBadge"></span></button>`;
    bindHold($('#holdRole'), roleOverlay);
    if (afterNight) bindHold($('#holdNight'), nightResultOverlay);
    $('#chatBtn').onclick = () => openChat();
  }
  updateChatBadge();
}

// ---------- 채팅 ----------
// 살아 있는 친구: 낮에는 전체 채팅, 밤에는 마피아끼리만. 탈락한 친구: 전체 채팅은 보기만, 탈락자끼리 이야기
let chatTab = null;
let chatSeen = {};       // 채널별로 마지막으로 읽은 시각
let chatSent = null;     // 방금 보낸 글 { id, t }
let chatNote = '';
function myChatChannel() {
  if (!inGame()) return null;
  if (!shownAlive(pub, me())) return 'dead';
  if (pub.phase === 'night') return myRole() === 'mafia' ? 'mafia' : null;
  return CHAT_PHASES.includes(pub.phase) ? 'all' : null;
}
function chatLists() {
  const mine = priv && priv.gid === pub.gid && priv.chat ? priv.chat : [];
  const dead = !shownAlive(pub, me());
  const tabs = [{ ch: 'all', list: pub.chat || [], send: !dead }];
  if (dead) tabs.push({ ch: 'dead', list: mine, send: true });
  else if (myRole() === 'mafia') tabs.push({ ch: 'mafia', list: mine, send: true });
  return tabs;
}
function chatClosedWhy(ch) {
  if (pub.settings && pub.settings.chat === false) return 'off';
  if (priv && priv.muted) return 'muted';
  const el = elapsedMs(pub);
  if ((pub.phase === 'morning' && el < REVEAL_AT.morning) || (pub.phase === 'verdict' && el < REVEAL_AT.verdict)) return 'wait';
  if (ch === 'all' && !shownAlive(pub, me())) return 'watch';
  if (myChatChannel() !== ch) return ch === 'mafia' ? 'mafiaDay' : 'closed';
  return '';
}
const CHAT_CLOSED = { off: CHAT_WHY.off, muted: CHAT_WHY.muted, wait: CHAT_WHY.wait, watch: '탈락한 친구는 보기만 해요', mafiaDay: '마피아 신호는 밤에만 보낼 수 있어요', closed: '밤에는 채팅을 할 수 없어요' };
function unreadOf(tab) { return tab.list.filter((m) => m.ts > (chatSeen[tab.ch] || 0) && m.u !== me()).length; }
function updateChatBadge() {
  const b = $('#chatBadge');
  if (!b || !pub || !pub.order) return;
  const n = chatLists().reduce((s, tb) => s + (chatTab === tb.ch && $('#chatSheet') ? 0 : unreadOf(tb)), 0);
  b.textContent = n > 9 ? '9+' : String(n);
  b.classList.toggle('hidden', !n);
}
function openChat() {
  if ($('#chatSheet')) return;
  const tabs = chatLists();
  chatTab = (tabs.find((x) => x.ch === myChatChannel()) || tabs[0]).ch;
  const el = document.createElement('div');
  el.id = 'chatSheet';
  el.className = 'chat-sheet';
  el.innerHTML = `<div class="chat-box panel">
    <div class="chat-head"><div class="chat-tabs" id="chatTabs"></div><button class="btn small ghost" id="chatX">닫기</button></div>
    <div class="chat-list" id="chatList"></div>
    <div class="chat-note" id="chatNote"></div>
    <div class="chat-pad hidden" id="chatPad"></div>
    <form class="chat-in" id="chatForm"><input class="field" id="chatIn" maxlength="${CHAT_MAX}" autocomplete="off" placeholder="${CHAT_MAX}자까지"><button class="btn gold" id="chatGo">보내기</button></form>
  </div>`;
  document.body.appendChild(el);
  $('#chatX').onclick = closeChat;
  el.onclick = (e) => { if (e.target === el) closeChat(); };
  $('#chatTabs').onclick = (e) => { const b = e.target.closest('button[data-ch]'); if (b) { chatTab = b.dataset.ch; chatNote = ''; renderChat(true); } };
  $('#chatForm').onsubmit = (e) => { e.preventDefault(); sendChat(); };
  $('#chatPad').onclick = (e) => {
    const b = e.target.closest('button[data-s]');
    if (!b) return;
    const s = b.dataset.s;
    if (s === 'del') sigToks.pop();
    else if (s === 'go') return sendSignal();
    else if (sigToks.length < SIGNAL_MAX) sigToks.push(s);
    renderPad();
  };
  renderChat(true);
}
// ---------- 밤의 마피아 신호 (버튼만) ----------
let sigToks = [];
function signalMode() { return chatTab === 'mafia' && !chatClosedWhy('mafia'); }
function renderPad() {
  const pad = $('#chatPad');
  if (!pad) return;
  const nums = aliveIds().map((u) => parseInt(nameOf(u), 10)).filter((n) => n > 0).sort((a, b) => a - b);
  const h = nums.join(',') + '|' + sigToks.join(' ');
  if (pad.__h === h) return;
  pad.__h = h;
  pad.innerHTML = `<div class="sig-prev">${sigToks.length ? sigToks.map((x) => `<span>${esc(x)}</span>`).join('') : '<em>버튼을 눌러 신호를 만들어요</em>'}</div>
    <div class="sig-nums">${nums.map((n) => `<button type="button" data-s="${n}">${n}</button>`).join('')}</div>
    <div class="sig-row">${['?', ...SIGNAL_EMOJI].map((x) => `<button type="button" data-s="${x}">${x}</button>`).join('')}</div>
    <div class="sig-row"><button type="button" class="btn small" data-s="del">지우기</button><button type="button" class="btn small gold" data-s="go" ${sigToks.length ? '' : 'disabled'}>보내기</button></div>`;
}
function sendSignal() {
  if (!sigToks.length || !signalMode()) return;
  if (chatSent && Net.now() - chatSent.at < CHAT_GAP) { chatNote = CHAT_WHY.slow; return renderChat(true); }
  const id = Math.random().toString(36).slice(2, 10);
  Net.update(`rooms/${code}/act/${me()}`, { c: { id, t: sigToks.join(' '), ts: Net.now() } });
  chatSent = { id, at: Net.now() };
  sigToks = [];
  chatNote = '';
  renderPad();
  Sfx.select();
}
function closeChat() { const el = $('#chatSheet'); if (el) el.remove(); updateChatBadge(); }
function sendChat() {
  const inp = $('#chatIn');
  const text = inp.value.trim();
  if (!text || chatClosedWhy(chatTab)) return;
  if (chatSent && Net.now() - chatSent.at < CHAT_GAP) { chatNote = CHAT_WHY.slow; return renderChat(); }
  const chk = chatCheck(text);
  const id = Math.random().toString(36).slice(2, 10);
  // 나쁜 말도 진행 기기로 보낸다: 그곳에서 다시 검사해 막고, 횟수를 세고, 선생님 창에 남긴다
  Net.update(`rooms/${code}/act/${me()}`, { c: { id, t: text.slice(0, CHAT_MAX + 5), ts: Net.now() } });
  chatSent = { id, at: Net.now() };
  if (!chk.ok) { chatNote = CHAT_WHY[chk.why] || ''; inp.value = ''; return renderChat(); }
  chatNote = '';
  inp.value = '';
  Sfx.select();
}
function renderChat(force) {
  const sheet = $('#chatSheet');
  updateChatBadge();
  if (!sheet || !pub || !pub.order) return;
  const tabs = chatLists();
  if (!tabs.find((x) => x.ch === chatTab)) chatTab = tabs[0].ch;
  const tab = tabs.find((x) => x.ch === chatTab);
  // 진행 기기가 막은 글 알림
  if (priv && priv.chatErr && chatSent && priv.chatErr.id === chatSent.id && !chatSent.err) {
    chatSent.err = true;
    chatNote = CHAT_WHY[priv.chatErr.why] || '';
  }
  const why = chatClosedWhy(chatTab);
  const tabsH = tabs.length > 1 ? tabs.map((x) => `<button type="button" class="${x.ch === chatTab ? 'on' : ''}" data-ch="${x.ch}">${CHAT_LABEL[x.ch]}${x.ch !== chatTab && unreadOf(x) ? ' <b class="dot"></b>' : ''}</button>`).join('') : `<span class="one">${CHAT_LABEL[chatTab]} 채팅</span>`;
  const listH = tab.list.length ? tab.list.map((m) => `<div class="msg ${m.u === me() ? 'me' : ''}"><div class="who">${esc(nameOf(m.u))}</div><div class="txt">${esc(m.t)}</div></div>`).join('') : '<div class="muted empty">아직 글이 없어요</div>';
  const h = tabsH + '|' + listH + '|' + why + '|' + chatNote + '|' + signalMode();
  if (!force && sheet.__h === h) return;
  sheet.__h = h;
  $('#chatTabs').innerHTML = tabsH;
  const list = $('#chatList');
  const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
  list.innerHTML = listH;
  if (atBottom || force) list.scrollTop = list.scrollHeight;
  $('#chatNote').textContent = why ? CHAT_CLOSED[why] : chatNote;
  $('#chatNote').classList.toggle('warn', !why && !!chatNote);
  const sig = signalMode();
  $('#chatPad').classList.toggle('hidden', !sig);
  $('#chatForm').classList.toggle('hidden', sig);
  if (sig) renderPad(); else sigToks = [];
  const inp = $('#chatIn');
  inp.disabled = !!why;
  $('#chatGo').disabled = !!why;
  inp.placeholder = why ? '' : `${CHAT_MAX}자까지`;
  chatSeen[chatTab] = Math.max(chatSeen[chatTab] || 0, ...tab.list.map((m) => m.ts), 0);
  updateChatBadge();
}

// ---------- 모둠 방장 버튼 ----------
function renderHostBar() {
  const hb = $('#hostbar');
  if (!engine || !code) { hb.innerHTML = ''; return; }
  const ph = pub ? pub.phase : 'lobby';
  const n = Object.values(players).filter((p) => p && p.name).length;
  const inG = ph !== 'lobby' && ph !== 'end';
  const h = `${ph}|${n}|${pub && pub.paused}`;
  if (hb.dataset.h === h) return;
  hb.dataset.h = h;
  hb.innerHTML = `<div class="hostbar panel">
    <div><div class="lbl">모둠 방 번호</div><div class="code">${code}</div></div>
    <button class="btn small" data-c="qr">QR</button>
    ${ph === 'lobby' ? `${Net.mode === 'demo' ? '<button class="btn small" data-c="bots">봇 +3</button>' : ''}<button class="btn small gold" data-c="start" ${n < MIN_PLAYERS ? 'disabled' : ''}>게임 시작 (${n}명)</button>` : ''}
    ${inG ? `<button class="btn small" data-c="togglePause">${pub.paused ? '계속' : '멈춤'}</button><button class="btn small" data-c="addTime">+30초</button><button class="btn small" data-c="skip">다음</button>` : ''}
    ${ph === 'end' ? '<button class="btn small gold" data-c="start">다시 하기</button><button class="btn small" data-c="toLobby">대기실</button>' : ''}
    <button class="btn small ghost" data-c="menu">메뉴</button></div>`;
  hb.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const c = b.dataset.c;
    if (c === 'qr') return showQr();
    if (c === 'bots') return engine.command('addBots', [3]);
    if (c === 'skip' && !confirm('지금 단계를 끝내고 다음으로 넘어갈까요?')) return;
    if (c === 'addTime') return engine.command('addTime', [30]);
    if (c === 'menu') return hostMenu();
    engine.command(c, []);
  };
}
function showQr() {
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal" style="text-align:center"><h2>방 번호 ${code}</h2><div class="qrbig">${qrSvg(joinUrl(code), 300)}</div><p class="muted">친구 태블릿으로 QR을 찍거나 방 번호를 넣어요</p><button class="btn gold">닫기</button></div>`;
  bg.onclick = () => bg.remove();
  document.body.appendChild(bg);
}
function hostMenu() {
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  const tv = location.href.replace(/play\.html.*$/, `tv.html?room=${code}${dq()}`);
  bg.innerHTML = `<div class="modal"><h2>방장 메뉴</h2><div class="row" style="flex-direction:column;align-items:stretch">
    <button class="btn" data-k="tv">모둠 화면 주소 복사 (다른 기기를 TV처럼)</button>
    <button class="btn" data-k="lobby">게임 끝내고 대기실로</button>
    <button class="btn red" data-k="close">방 닫기</button>
    <button class="btn ghost" data-k="x">닫기</button></div></div>`;
  document.body.appendChild(bg);
  bg.onclick = async (e) => {
    const k = e.target.closest('button') && e.target.closest('button').dataset.k;
    if (!k && e.target !== bg) return;
    if (k === 'tv') { try { await navigator.clipboard.writeText(tv); toast('주소를 복사했어요'); } catch { prompt('이 주소를 복사하세요', tv); } }
    if (k === 'lobby' && confirm('게임을 끝내고 대기실로 갈까요?')) engine.command('toLobby', []);
    if (k === 'close' && confirm('방을 닫을까요?')) engine.command('closeRoom', []);
    bg.remove();
  };
}
function toast(t) { const d = document.createElement('div'); d.className = 'toast'; d.textContent = t; document.body.appendChild(d); setTimeout(() => d.remove(), 2200); }

// ---------- 루프 ----------
function loop() {
  if (!pub) return;
  const tm = $('#tmLbl');
  if (pub.endsAt && pub.phase !== 'end') {
    const rem = remainMs(pub);
    tm.textContent = pub.paused ? '멈춤 ' + fmtTime(rem) : fmtTime(rem);
    tm.classList.toggle('warn', rem < 10000 && !pub.paused);
  } else tm.textContent = '';
  // 발표 시점이 지나면 화면을 다시 그린다
  const rs = (pub.phase === 'morning' || pub.phase === 'verdict')
    ? pub.phase + stageOf(pub.phase) + (pub.phase === 'morning' ? String(elapsedMs(pub) >= REVEAL_AT.paper) : '') : '';
  if (rs !== revealState) { revealState = rs; if (viewKey.startsWith('game')) render(true); }
  renderChat();
}

main();
