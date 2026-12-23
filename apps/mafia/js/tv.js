// 교실 TV 화면: 방을 만든 기기면 엔진(사회자)도 함께 실행하고, 아니면 보기 전용
let engine = null;
let code = null;
let isHost = false;
let pub = null;
let joined = {};       // rooms/{code}/players
let stageKey = '';
let seqTimers = [];
let lastTickSec = -1;
let prevAlive = {};

const demoQ = () => (Net.mode === 'demo' ? '&demo=1' : '');

async function main() {
  await Net.init();
  if (Net.mode === 'demo') document.body.insertAdjacentHTML('beforeend', '<div class="demo-banner">연습 모드 · 같은 브라우저의 탭끼리만 연결돼요</div>');
  makeSky();

  const roomQ = qs('room');
  if (roomQ) {
    engine = await Engine.resume(roomQ);
    if (engine) isHost = true;
    else if (await Net.get(`rooms/${roomQ}/meta`)) code = roomQ;
    else { $('#stage').innerHTML = `<div class="center"><div class="mid">방 ${esc(roomQ)}을(를) 찾을 수 없어요</div><a class="btn gold" href="index.html${Net.mode === 'demo' ? '?demo=1' : ''}">처음 화면으로</a></div>`; return; }
  } else {
    engine = await Engine.create();
    isHost = true;
  }
  if (engine) code = engine.code;
  history.replaceState(null, '', `tv.html?room=${code}${demoQ()}`);

  $('#roomCode').textContent = code;
  $('#miniQr').innerHTML = qrSvg(joinUrl(code), 120);
  Net.on(`rooms/${code}/pub`, (v) => { if (v) { pub = v; render(); } });
  Net.on(`rooms/${code}/players`, (v) => { joined = v || {}; if (pub && (pub.phase === 'lobby')) updateLobby(); });
  renderControls();
  setInterval(loop, 200);

  // 브라우저 자동재생 제한 때문에 한 번 눌러야 소리가 난다
  const ov = document.createElement('div');
  ov.className = 'start-overlay';
  ov.innerHTML = `${sp('tok_night', 'round', 'width:9rem')}<button class="btn gold">화면 시작 (소리 켜기)</button><div class="muted">TV에 띄운 뒤 눌러 주세요</div>`;
  ov.querySelector('button').onclick = () => { Sfx.unlock(); Sfx.click(); ov.remove(); stageKey = ''; render(); };
  document.body.appendChild(ov);
}

localStorage.removeItem('mafia-roster'); // 예전 버전에서 저장한 실명 명단 지우기
function cmd(name, ...args) { if (engine) engine.command(name, args); }

function makeSky() {
  const st = $('.stars');
  for (let i = 0; i < 90; i++) {
    const d = document.createElement('div');
    d.className = 'star';
    d.style.cssText = `left:${Math.random() * 100}%;top:${Math.random() * 70}%;animation-delay:${Math.random() * 3}s;transform:scale(${0.5 + Math.random()})`;
    st.appendChild(d);
  }
  const cl = $('.clouds');
  for (let i = 0; i < 6; i++) {
    const d = document.createElement('div');
    d.className = 'cloud';
    const w = 8 + Math.random() * 10;
    d.style.cssText = `width:${w}rem;height:${w / 3}rem;top:${5 + Math.random() * 35}%;animation-duration:${60 + Math.random() * 60}s;animation-delay:-${Math.random() * 90}s`;
    cl.appendChild(d);
  }
}

// ---------- 렌더 ----------
const nameOf = (u) => (pub && pub.players && pub.players[u] ? pub.players[u].name : '?');
const aliveCount = () => (pub.order || []).filter((u) => pub.players[u].alive).length;

function render() {
  if (!pub) return;
  document.body.className = `ph-${pub.phase}` + (pub.phase === 'end' ? ` win-${pub.winner}` : '');
  $('#roombox').classList.toggle('hidden', pub.phase === 'lobby');
  $('#dayLbl').textContent = pub.phase === 'lobby' || pub.phase === 'end' || !pub.day ? '' : `${pub.day}일차`;
  $('#phaseLbl').textContent = pub.phase === 'lobby' ? '우리반 마피아' : PHASE_LABEL[pub.phase];
  const key = pub.phase + ':' + (pub.startedAt || '') + ':' + (pub.gid || '');
  if (key !== stageKey) {
    stageKey = key;
    buildStage();
  }
  updateStage();
  renderPlayers();
  renderControls();
}

function clearSeq() { seqTimers.forEach(clearTimeout); seqTimers = []; }
// steps: [{at(ms), fn(late)}] 화면을 늦게 연 경우 지난 단계는 소리 없이 바로 적용
function seq(steps) {
  const el = elapsedMs(pub);
  for (const st of steps) {
    if (st.at <= el) st.fn(el - st.at > 1500);
    else seqTimers.push(setTimeout(() => st.fn(false), st.at - el));
  }
}
const fresh = () => elapsedMs(pub) < 1500;
function flash(kind = '') { const f = document.createElement('div'); f.className = 'flash ' + kind; document.body.appendChild(f); setTimeout(() => f.remove(), 1100); }

function buildStage() {
  clearSeq();
  const st = $('#stage');
  const ph = pub.phase;
  const late = !fresh();
  Sound.stopFx();

  if (ph === 'lobby') { st.innerHTML = lobbyHtml(); bindLobby(); updateLobby(); return; }

  if (ph === 'roles') {
    const c = pub.counts;
    const order = ['mafia', 'police', 'doctor', 'reporter', 'citizen'].filter((r) => c[r] > 0);
    st.innerHTML = `<div class="center">
      <div class="cards">${order.map((r, i) => `<div class="c" style="animation-delay:${i * 0.25}s">${sp(ROLES[r].card, 'card')}<div class="n" style="color:${ROLES[r].color}">${ROLES[r].name} ${c[r]}명</div></div>`).join('')}</div>
      <div class="mid">카드를 <span class="hl">꾹 눌러</span> 내 역할을 확인하세요</div>
      <div class="sub">몰래 확인</div>
      ${progressHtml()}
    </div>`;
    if (!late) { Sfx.whoosh(); }
    return;
  }

  if (ph === 'night') {
    st.innerHTML = `<div class="center">
      ${sp('tok_night', 'round float token-xl')}
      <div class="big">밤이 되었습니다</div>
      <div class="sub">고개를 숙이고 한 명 선택</div>
      ${progressHtml()}
    </div>`;
    if (!late) Sound.play('clock');
    return;
  }

  if (ph === 'morning') {
    const a = pub.ann || {};
    st.innerHTML = `<div class="center" id="mo"></div>`;
    const mo = $('#mo');
    seq([
      { at: 0, fn: (l) => { mo.innerHTML = `${sp('tok_day', 'round token-xl rise')}<div class="big rise">${pub.day}일차 아침</div>`; if (!l) { Sound.play('birds'); } } },
      { at: 3200, fn: (l) => { mo.innerHTML = `${sp('tok_day', 'round token-l')}<div class="big fade">지난 밤…</div>`; if (!l) { Sound.stopFx(1.2); Sound.play('roll', 2.6); } } },
      { at: 5800, fn: (l) => { mo.innerHTML = `${sp('tok_night', 'round token-l')}<div class="mid fade">${a.killed || a.saved ? '마피아의 습격…' : '밤사이 소식…'}</div>`; if (!l) Sfx.heartbeat(); } },
      { at: REVEAL_AT.morning, fn: (l) => {
        if (a.killed) {
          mo.innerHTML = `<div class="row" style="gap:2rem;justify-content:center">${sp('tok_rip', 'soft token-l pop')}${sp(avOf(pub.players[a.killed]), 'av pop gone', 'width:9rem')}</div>
            <div class="big pop"><span class="hl-red">${esc(nameOf(a.killed))}</span> 탈락</div>
            <div class="mid">마피아의 습격</div>`;
          if (!l) { Sound.play('thunder'); flash(); $('#stage').classList.add('shake'); setTimeout(() => $('#stage').classList.remove('shake'), 1100); }
        } else if (a.saved) {
          mo.innerHTML = `${sp('av_protected', 'av pop', 'width:12rem')}
            <div class="big pop hl-green">의사의 치료 성공</div><div class="mid">탈락 없음</div>`;
          if (!l) { Sound.play('heal'); flash('gold'); }
        } else {
          mo.innerHTML = `${sp('tok_alive', 'soft token-l pop')}<div class="big pop">조용한 밤</div><div class="mid">탈락 없음</div>`;
          if (!l) { Sfx.good(); }
        }
        renderPlayers(true);
      } },
      { at: REVEAL_AT.paper, fn: (l) => showPaper(l) },
    ]);
    return;
  }

  if (ph === 'day') {
    const sus = (pub.suspects || []).filter((u) => pub.players[u] && pub.players[u].alive);
    st.innerHTML = `<div class="center">
      ${sp('tok_day', 'round token-l float')}
      <div class="big">토론 시간</div>
      <div class="sub">남은 친구 <b class="hl">${aliveCount()}명</b></div>
      ${sus.length ? `<div class="panel" style="padding:1rem 1.6rem"><div class="sub" style="margin-bottom:.6rem">어젯밤 많이 의심받은 친구</div><div class="suspects">${sus.map((u, i) => `<div class="s" style="animation-delay:${i * 0.2}s">${sp(avOf(pub.players[u]), 'av')}${esc(nameOf(u))}</div>`).join('')}</div></div>` : ''}
    </div>`;
    if (!late) Sfx.good();
    return;
  }

  if (ph === 'vote') {
    st.innerHTML = `<div class="center">
      <div class="row" style="gap:1.4rem">${sp('tok_vote', 'soft token-l pop')}<div style="text-align:left"><div class="big">투표 시간</div><div class="sub">마피아로 의심되는 친구에게 투표</div></div></div>
      <div class="bars" id="bars"></div>
      ${progressHtml()}
    </div>`;
    if (!late) Sound.play('vote');
    return;
  }

  if (ph === 'voteResult') {
    const acc = pub.accused;
    const top = Object.entries(pub.tally || {}).sort((a, b) => b[1] - a[1]);
    if (acc) {
      st.innerHTML = `<div class="center">
        ${sp(avOf(pub.players[acc]), 'av accused-av pop')}
        <div class="big pop"><span class="hl-red">${esc(nameOf(acc))}</span></div>
        <div class="mid">최다 득표 · ${pub.tally[acc]}표</div>
        <div class="sub">곧 최후 변론</div>
      </div>`;
      if (!late) { Sfx.sting(); }
    } else {
      const tie = pub.voteTie;
      st.innerHTML = `<div class="center">
        ${sp('tok_vote', 'soft token-l pop')}
        <div class="big pop">${tie ? '동점' : '받은 표 없음'}</div>
        ${tie ? `<div class="mid">${tie.map((u) => esc(nameOf(u))).join(', ')}</div>` : ''}
        <div class="sub">탈락 없음</div>
      </div>`;
      if (!late) Sfx.bad();
    }
    return;
  }

  if (ph === 'defense') {
    const acc = pub.accused;
    st.innerHTML = `<div class="spot"></div><div class="center">
      <div class="row" style="gap:1.6rem;justify-content:center">${sp('tok_defense', 'soft token-l')}${sp(avOf(pub.players[acc]), 'av accused-av')}</div>
      <div class="big"><span class="hl">${esc(nameOf(acc))}</span> 최후 변론</div>
      <div class="sub">다른 친구들은 조용히</div>
    </div>`;
    if (!late) Sfx.sting();
    return;
  }

  if (ph === 'judgment') {
    const acc = pub.accused;
    const need = Math.floor((aliveCount() - 1) / 2) + 1;
    st.innerHTML = `<div class="spot"></div><div class="center">
      ${sp('tok_vote', 'soft token-l pop')}
      <div class="big"><span class="hl">${esc(nameOf(acc))}</span> 찬반 투표</div>
      <div class="sub">찬성 <b class="hl">${need}명</b> 이상이면 탈락</div>
      ${progressHtml()}
    </div>`;
    if (!late) Sound.play('vote');
    return;
  }

  if (ph === 'verdict') {
    const v = pub.verdict;
    const acc = pub.accused;
    const nm = esc(nameOf(acc));
    st.innerHTML = `<div class="spot"></div><div class="center" id="vd"></div>`;
    const vd = $('#vd');
    const steps = [
      { at: 0, fn: (l) => {
        vd.innerHTML = `<div class="mid">${nm} 판결</div><div class="vs"><div class="side yes"><div class="num" id="vy">0</div><div class="lab">찬성</div></div><div class="mid">VS</div><div class="side no"><div class="num" id="vn">0</div><div class="lab">반대</div></div></div>`;
        countUp($('#vy'), v.yes, l ? 0 : 1400); countUp($('#vn'), v.no, l ? 0 : 1400);
      } },
      { at: 1700, fn: (l) => { if (!l) Sound.play('gavel'); } },
    ];
    if (!v.executed) {
      steps.push({ at: 2800, fn: (l) => {
        vd.insertAdjacentHTML('beforeend', `<div class="row pop" style="gap:1.2rem;justify-content:center">${sp(avOf(pub.players[acc]), 'av', 'width:6rem')}<div style="text-align:left"><div class="sub">찬성 표 부족</div><div class="mid hl-green">${nm} 생존</div></div></div>`);
        if (!l) { Sfx.save(); }
      } });
    } else {
      const mode = pub.settings.reveal;
      steps.push({ at: 2800, fn: (l) => {
        vd.innerHTML = mode === 'none'
          ? `${sp(avOf(pub.players[acc]), 'av accused-av')}<div class="big fade">${nm}${iGa(nameOf(acc))} 투표로 탈락했습니다.</div>`
          : `${sp(avOf(pub.players[acc]), 'av accused-av')}<div class="big fade">${nm}${eunNeun(nameOf(acc))}…${mode === 'mafia' ? ' 과연…' : ''}</div>`;
      } });
      if (mode !== 'none') {
        steps.push({ at: 5600, fn: (l) => {
          vd.insertAdjacentHTML('beforeend', `<div class="mid fade">${mode === 'role' ? '바로…' : '마피아일까…?'}</div>`);
          if (!l) { Sfx.heartbeat(); }
        } });
      }
      steps.push({ at: REVEAL_AT.verdict, fn: (l) => {
        let word, cls, card;
        if (mode === 'role' && v.rev) { word = ROLES[v.rev].name; cls = v.rev === 'mafia' ? 'hl-red' : 'hl'; card = ROLES[v.rev].card; }
        else if (mode === 'none') { word = '탈락'; cls = ''; card = null; }
        else if (v.mafia) { word = '마피아'; cls = 'hl-red'; card = 'card_mafia'; }
        else { word = '마피아 아님'; cls = 'hl'; card = null; }
        vd.innerHTML = `<div class="row" style="gap:2rem;justify-content:center">${card ? sp(card, 'card pop', 'width:10rem') : ''}${sp('tok_rip', 'soft token-l pop')}</div>
          ${mode === 'none' ? `<div class="big">${nm}${iGa(nameOf(acc))} 투표로 탈락했습니다.</div>` : `<div class="mid">${nm} 탈락</div><div class="reveal-word ${cls}">${word}</div>`}`;
        if (!l) {
          if (v.mafia) { Sfx.good(); flash('gold'); } else { Sfx.bad(); flash(); }
        }
        renderPlayers(true);
      } });
    }
    seq(steps);
    return;
  }

  if (ph === 'end') {
    const roles = pub.allRoles || {};
    const order = pub.order || [];
    const win = pub.winner;
    const mafias = order.filter((u) => roles[u] === 'mafia');
    const specials = order.filter((u) => ['police', 'doctor', 'reporter'].includes(roles[u]));
    const citizens = order.filter((u) => roles[u] === 'citizen');
    const card = (u, i) => `<div class="r ${pub.players[u].alive ? '' : 'dead'}" style="animation-delay:${i * 0.35}s">${sp(ROLES[roles[u]].card, 'card')}<div class="nm">${esc(nameOf(u))}</div></div>`;
    st.innerHTML = `<div class="center" id="en">
      <div class="win-title">${win === 'citizen' ? '시민 팀 승리!' : '마피아 팀 승리!'}</div>
      <div class="mid">${win === 'citizen' ? '마피아 전원 탈락' : '마피아가 마을 차지'}</div>
      <div class="sub">마피아</div>
      <div class="reveal-grid">${mafias.map(card).join('')}</div>
      <div id="en2"></div>
      ${isHost ? `<div class="row" style="margin-top:.6rem"><button class="btn gold" id="again">같은 친구들과 다시 하기</button><button class="btn" id="tolobby">대기실로</button></div>` : ''}
    </div>`;
    seqTimers.push(setTimeout(() => {
      const e2 = $('#en2');
      if (!e2) return;
      e2.innerHTML = `<div class="sub" style="margin:.4rem 0">${specials.length ? '시민 팀 특수 직업' : '시민'}</div><div class="reveal-grid">${specials.map(card).join('')}</div>
        <div class="citizen-names" style="margin-top:.6rem">${citizens.map((u) => `<span class="chip citizen">${esc(nameOf(u))}</span>`).join('')}</div>`;
    }, late ? 0 : 1200 + mafias.length * 350));
    if (isHost) {
      $('#again').onclick = () => cmd('start');
      $('#tolobby').onclick = () => cmd('toLobby');
    }
    if (!late) {
      if (win === 'citizen') { Sound.play('winCity'); confetti(); } else { Sound.play('winMafia'); flash(); }
    }
  }
}

// 기자가 기사를 내기로 했을 때만 신문을 띄운다 (기사 결정은 아침 도중에 도착할 수 있음)
let paperShown = '';
function showPaper(late) {
  const a = pub.ann || {};
  const mo = $('#mo');
  if (pub.phase !== 'morning' || !a.article || !mo || paperShown === stageKey) return;
  paperShown = stageKey;
  const t = a.article.t, r = ROLES[a.article.role], by = a.article.by;
  mo.innerHTML = `<div class="paper pop">
      <div class="paper-head">${sp('badge_reporter', 'round', 'width:4.6rem')}<div><div class="paper-title">우리반 신문</div><div class="paper-sub">${pub.day}일차 아침${by ? ` · 기자 <b>${esc(nameOf(by))}</b> 취재` : ''}</div></div></div>
      <div class="paper-body">${sp(avOf(pub.players[t]), 'av', 'width:8rem')}
        <div class="paper-text"><div class="mid">취재 결과</div><div class="big"><span class="hl">${esc(nameOf(t))}</span></div><div class="big" style="color:${r.color}">${r.name}</div></div>
        ${sp(r.card, 'card', 'width:7.5rem')}</div>
      ${a.killed === t ? '<div class="sub">어젯밤 습격으로 탈락</div>' : ''}
    </div>`;
  if (!late) Sound.play('news');
  renderPlayers(true);
}

function countUp(el, to, ms) {
  if (!el) return;
  if (!ms || !to) { el.textContent = to; return; }
  const t0 = performance.now();
  const f = (t) => { const p = Math.min(1, (t - t0) / ms); el.textContent = Math.round(to * p); if (p < 1) requestAnimationFrame(f); };
  requestAnimationFrame(f);
}

function progressHtml() {
  return `<div class="progress"><div class="bar"><div class="fill" id="pfill" style="width:0%"></div></div><div class="txt" id="ptxt"></div></div>`;
}

function updateStage() {
  const p = pub.progress;
  if (p && $('#pfill')) {
    $('#pfill').style.width = `${p.total ? (p.done / p.total) * 100 : 0}%`;
    const lbl = { roles: '역할 확인', night: '선택 완료', vote: '투표 완료', judgment: '판결 완료' }[pub.phase] || '완료';
    $('#ptxt').textContent = `${lbl} ${p.done} / ${p.total}명`;
  }
  if (pub.phase === 'vote' && $('#bars')) {
    const t = pub.tally || {};
    const rows = Object.entries(t).sort((a, b) => b[1] - a[1]).slice(0, 8);
    const max = Math.max(1, ...rows.map((r) => r[1]));
    $('#bars').innerHTML = rows.length
      ? rows.map(([u, n], i) => `<div class="b ${i === 0 ? 'top' : ''}"><div class="nm">${esc(nameOf(u))}</div><div class="track"><div class="fill" style="width:${(n / max) * 100}%"></div></div><div class="v">${n}</div></div>`).join('')
      : '<div class="sub" style="text-align:center">아직 표가 없어요</div>';
  }
  if (pub.phase === 'lobby') updateLobby();
  if (pub.phase === 'morning' && elapsedMs(pub) >= REVEAL_AT.paper) showPaper(elapsedMs(pub) - REVEAL_AT.paper > 1500);
}

// ---------- 대기실 ----------
function lobbyHtml() {
  const url = joinUrl(code);
  return `<div class="lobby">
    <div class="join panel">
      <div class="logo">${sp('badge_mafia', 'round', 'width:4.5rem')}<div class="t">우리반 마피아</div>${sp('badge_police', 'round', 'width:4.5rem')}</div>
      <div class="qr">${qrSvg(url, 300) || '<div style="color:#333;padding:2rem">QR을 불러오지 못했어요.<br>아래 주소로 들어오세요.</div>'}</div>
      <div class="sub">QR을 찍거나, 주소창에 입력하고 방 번호를 넣어요</div>
      <div class="url">${esc(url.replace(/^https?:\/\//, '').replace(/\?.*$/, ''))}</div>
      <div class="digits">${code.split('').map((d) => `<span>${d}</span>`).join('')}</div>
    </div>
    <div class="lobby-side panel">
      <h2><span class="hl" id="joinCount">0</span>명 들어왔어요</h2>
      <div class="join-list" id="joinList"></div>
      <div id="countChips" class="row"></div>
      ${isHost ? `
      <div class="set-row"><span class="lbl">토론 시간</span><span class="seg" data-set="len"><button data-v="short">짧게</button><button data-v="normal">보통</button><button data-v="long">길게</button></span><span class="muted" style="font-size:.85rem" id="lenHint"></span></div>
      <div class="set-row"><span class="lbl">탈락할 때 공개</span><span class="seg" data-set="reveal"><button data-v="mafia">마피아인지만</button><button data-v="role">직업까지</button><button data-v="none">공개 안 함</button></span></div>
      <div class="set-row"><span class="lbl">직업 수</span><span class="seg" data-set="autoCounts"><button data-v="true">인원에 맞게 자동</button><button data-v="false">직접 정하기</button></span><span id="manualCounts"></span></div>
      <div class="set-row"><span class="lbl">의심 레이더</span><span class="seg" data-set="suspects"><button data-v="true">보여 주기</button><button data-v="false">숨기기</button></span></div>
      <div class="set-row"><span class="lbl">채팅</span><span class="seg" data-set="chat"><button data-v="true">켜기</button><button data-v="false">끄기</button></span></div>
      <div class="start-row">
        <button class="btn gold" id="startBtn">게임 시작</button>
        ${Net.mode === 'demo' ? `<button class="btn small" id="botBtn">연습용 봇 +5</button>
        <button class="btn small ghost" id="botDel">봇 지우기</button>` : ''}
        <span class="muted" id="startHint"></span>
      </div>` : '<div class="sub">선생님이 게임을 시작할 때까지 기다려요</div>'}
    </div>
  </div>`;
}

function bindLobby() {
  if (!isHost) return;
  $$('.seg[data-set]').forEach((seg) => {
    seg.onclick = (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      let v = b.dataset.v;
      if (v === 'true' || v === 'false') v = v === 'true';
      cmd('setSettings', { [seg.dataset.set]: v });
      Sfx.click();
    };
  });
  $('#startBtn').onclick = () => { Sfx.unlock(); cmd('start'); };
  if ($('#botBtn')) {
    $('#botBtn').onclick = () => cmd('addBots', 5);
    $('#botDel').onclick = () => cmd('removeBots');
  }
  $('#joinList').onclick = (e) => {
    const el = e.target.closest('.nm.on');
    if (!el || !el.dataset.uid) return;
    if (confirm(`${el.textContent} 학생을 내보낼까요?`)) cmd('kick', el.dataset.uid);
  };
}

function updateLobby() {
  if (!pub || pub.phase !== 'lobby' || !$('#joinList')) return;
  const list = Object.entries(joined).filter(([, p]) => p && p.name).sort((a, b) => (a[1].no || 99) - (b[1].no || 99) || a[1].joinedAt - b[1].joinedAt);
  let html = '';
  for (const [u, p] of list) html += `<span class="nm on" data-uid="${esc(u)}">${p.av ? sp(p.av) : ''}${esc(safeName(p))}</span>`;
  if (!html) html = '<div class="muted">학생이 들어오면 여기에 이름이 나타나요</div>';
  const jl = $('#joinList');
  if (jl.innerHTML !== html) jl.innerHTML = html;
  $('#joinCount').textContent = list.length;
  const cm = !pub.hostPlays;
  const c = limitCounts(list.length, pub.settings.autoCounts ? defaultCounts(list.length, cm) : pub.settings.counts, cm);
  $('#countChips').innerHTML = list.length >= MIN_PLAYERS
    ? ['mafia', 'police', 'doctor', 'reporter', 'citizen'].filter((r) => c[r] > 0).map((r) => `<span class="chip ${r}">${ROLES[r].name} ${c[r]}</span>`).join('')
    : `<span class="muted">${MIN_PLAYERS}명부터 시작할 수 있어요 · 경찰은 6명, 의사는 7명${cm ? `, 기자는 ${REPORTER_MIN}명` : ''} 이상일 때 등장해요</span>`;
  if (isHost) {
    $$('.seg[data-set]').forEach((seg) => {
      const v = pub.settings[seg.dataset.set];
      const cur = String(seg.dataset.set === 'chat' ? v !== false : v);
      $$('button', seg).forEach((b) => b.classList.toggle('on', b.dataset.v === cur));
    });
    // 토론 시간: 지금 인원 기준 첫날 시간을 버튼에 표시 (인원이 줄면 점점 짧아짐)
    const n0 = Math.max(list.length, MIN_PLAYERS);
    const LEN_NAME = { short: '짧게', normal: '보통', long: '길게' };
    $$('.seg[data-set="len"] button').forEach((b) => {
      b.textContent = `${LEN_NAME[b.dataset.v]} ${fmtDur(discussSeconds(n0, b.dataset.v))}`;
    });
    $('#lenHint').textContent = `${n0}명 기준 · 탈락자가 생기면 점점 줄어 최소 ${fmtDur(discussSeconds(0, pub.settings.len))}`;
    const mc = $('#manualCounts');
    if (!pub.settings.autoCounts) {
      mc.innerHTML = ['mafia', 'police', 'doctor', ...(cm ? ['reporter'] : [])].map((r) => `<span class="cnt"><span class="chip ${r}">${ROLES[r].name}</span><button data-r="${r}" data-d="-1">−</button><b>${pub.settings.counts[r] || 0}</b><button data-r="${r}" data-d="1">+</button></span>`).join(' ');
      mc.onclick = (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        const r = b.dataset.r;
        const v = Math.max(0, Math.min(5, (pub.settings.counts[r] || 0) + +b.dataset.d));
        cmd('setSettings', { counts: { [r]: v } });
      };
    } else mc.innerHTML = '';
    $('#startBtn').disabled = list.length < MIN_PLAYERS;
    $('#startHint').textContent = list.length < MIN_PLAYERS ? `${MIN_PLAYERS - list.length}명 더 필요해요` : '';
  }
}

// ---------- 플레이어 줄 ----------
function renderPlayers(force) {
  const box = $('#players');
  if (!pub || pub.phase === 'lobby' || pub.phase === 'end' || !pub.order) { box.innerHTML = ''; return; }
  const ph = pub.phase;
  const tally = ph === 'vote' ? pub.tally || {} : {};
  const accusedPh = ['voteResult', 'defense', 'judgment', 'verdict'].includes(ph);
  const sus = new Set(['day'].includes(ph) || (ph === 'morning' && elapsedMs(pub) > REVEAL_AT.morning) ? pub.suspects || [] : []);
  const html = pub.order.map((u) => {
    const p = pub.players[u];
    const alive = shownAlive(pub, u);
    const accused = accusedPh && pub.accused === u && alive;
    const isSus = alive && !accused && sus.has(u);
    let tag = '';
    if (!alive && p.rev) {
      const lab = p.rev === 'mafia' ? '마피아' : p.rev === 'notmafia' ? '시민편' : ROLES[p.rev].name;
      tag = `<span class="tag ${p.rev}">${lab}</span>`;
    }
    const ex = shownExposed(pub, u);
    if (ex) tag = `<span class="tag ${ex} conf">${ROLES[ex].name}</span>`;
    if (ph === 'end' && pub.allRoles) { const r = pub.allRoles[u]; tag = `<span class="tag ${r}">${ROLES[r].name}</span>`; }
    const v = tally[u] ? `<span class="votes">${tally[u]}</span>` : '';
    const died = prevAlive[u] && !alive && force;
    prevAlive[u] = alive;
    return `<div class="pt ${alive ? '' : 'dead'} ${accused ? 'accused' : ''} ${isSus ? 'sus' : ''} ${died ? 'just-died' : ''}">${sp(avOf(p), 'av')}${tag}${v}<div class="nm">${esc(p.name)}</div></div>`;
  }).join('');
  if (box.innerHTML !== html) box.innerHTML = html;
}

// ---------- 타이머 / 루프 ----------
// 장면별 배경음악. 아침·판결·끝 화면은 효과음이 잘 들리도록 음악을 끈다
const PHASE_BGM = { lobby: 'lobby', roles: 'lobby', night: 'night', day: 'day', vote: 'tense', voteResult: 'tense', defense: 'tense', judgment: 'tense' };
function syncBgm() {
  const el = elapsedMs(pub);
  let id = !Sfx.enabled || pub.paused ? null : PHASE_BGM[pub.phase] || null;
  if (id === 'night' && el < 5500) id = null; // 괘종시계가 울린 뒤 시작
  Sound.bgm(id, pub.phase === 'defense');
}
function loop() {
  if (!pub) return;
  syncBgm();
  const tm = $('#timer');
  const show = !!pub.endsAt && pub.phase !== 'lobby' && pub.phase !== 'end';
  tm.classList.toggle('hidden', !show);
  if (show) {
    const rem = remainMs(pub);
    const total = Math.max(1, pub.endsAt - pub.startedAt);
    const frac = pub.paused ? (pub.remain || 0) / total : rem / total;
    $('#timerFg').style.strokeDashoffset = String(276.46 * (1 - Math.max(0, Math.min(1, frac))));
    $('#timerTxt').innerHTML = pub.paused ? `${fmtTime(rem)}<small>일시정지</small>` : fmtTime(rem);
    const sec = Math.ceil(rem / 1000);
    const countPh = ['night', 'day', 'vote', 'defense', 'judgment', 'roles'].includes(pub.phase);
    tm.classList.toggle('warn', countPh && sec <= 10 && !pub.paused);
    if (countPh && !pub.paused && sec !== lastTickSec && sec <= 5 && sec > 0) {
      Sound.play('tick');
      if (pub.phase === 'defense') Sfx.heartbeat();
    }
    lastTickSec = sec;
  }
  // 아침/판결 발표 시점에 플레이어 줄 갱신
  if (pub.phase === 'morning' || pub.phase === 'verdict') renderPlayers(true);
}

// ---------- 진행 버튼 ----------
function renderControls() {
  const c = $('#ctl');
  c.classList.remove('hidden');
  const inGame = pub && pub.phase !== 'lobby' && pub.phase !== 'end';
  const html = `
    ${isHost && inGame ? `<button class="btn" data-c="togglePause">${pub.paused ? '계속' : '멈춤'}</button><button class="btn" data-c="addTime">+30초</button><button class="btn" data-c="skip">다음 단계</button>` : ''}
    <button class="btn" data-c="sound" title="효과음">${Sfx.enabled ? '소리 켬' : '소리 끔'}</button>
    <button class="btn" data-c="full" title="전체 화면">전체 화면</button>
    ${isHost ? `<button class="btn" data-c="teacher">교사용 창</button><button class="btn" data-c="menu">메뉴</button>` : ''}`;
  if (c.dataset.h === html) return;
  c.dataset.h = html;
  c.innerHTML = html;
  c.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const k = b.dataset.c;
    if (k === 'togglePause') cmd('togglePause');
    else if (k === 'addTime') cmd('addTime', 30);
    else if (k === 'skip') { if (confirm('지금 단계를 끝내고 다음으로 넘어갈까요?')) cmd('skip'); }
    else if (k === 'sound') { Sfx.setEnabled(!Sfx.enabled); renderControls(); }
    else if (k === 'full') { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {}); }
    else if (k === 'teacher') window.open(`teacher.html?room=${code}${demoQ()}`, 'mafia-teacher', 'width=1100,height=820');
    else if (k === 'menu') openMenu();
  };
}

function openMenu() {
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal"><h2>메뉴</h2>
    <div class="row" style="flex-direction:column;align-items:stretch">
      <button class="btn" data-k="lobby">게임 끝내고 대기실로 (학생은 그대로)</button>
      <button class="btn" data-k="viewer">모둠 화면 주소 복사 (보기 전용)</button>
      <button class="btn red" data-k="close">방 닫기 (모든 학생 연결 종료)</button>
      <button class="btn ghost" data-k="x">닫기</button>
    </div></div>`;
  document.body.appendChild(bg);
  bg.onclick = async (e) => {
    const k = e.target.closest('button') && e.target.closest('button').dataset.k;
    if (!k && e.target !== bg) return;
    if (k === 'lobby' && confirm('진행 중인 게임을 끝내고 대기실로 갈까요?')) cmd('toLobby');
    if (k === 'viewer') { const u = location.href; try { await navigator.clipboard.writeText(u); toast('주소를 복사했어요'); } catch { prompt('이 주소를 복사하세요', u); } }
    if (k === 'close' && confirm('방을 닫을까요? 학생들의 연결이 모두 끊어져요.')) cmd('closeRoom');
    bg.remove();
  };
}
function toast(t) { const d = document.createElement('div'); d.className = 'toast'; d.textContent = t; document.body.appendChild(d); setTimeout(() => d.remove(), 2200); }

// ---------- 꽃가루 ----------
function confetti() {
  const cv = document.createElement('canvas');
  cv.className = 'confetti';
  cv.width = innerWidth; cv.height = innerHeight;
  document.body.appendChild(cv);
  const g = cv.getContext('2d');
  const colors = ['#f3c65b', '#e0524a', '#4d8fe0', '#3fbf7f', '#8d6be0', '#ffffff'];
  const ps = Array.from({ length: 220 }, () => ({ x: Math.random() * cv.width, y: -20 - Math.random() * cv.height * 0.6, vx: (Math.random() - 0.5) * 3, vy: 2 + Math.random() * 4, r: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.3, s: 6 + Math.random() * 8, c: pick(colors) }));
  const t0 = performance.now();
  const f = (t) => {
    g.clearRect(0, 0, cv.width, cv.height);
    for (const p of ps) {
      p.x += p.vx; p.y += p.vy; p.r += p.vr; p.vy += 0.03;
      g.save(); g.translate(p.x, p.y); g.rotate(p.r); g.fillStyle = p.c; g.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); g.restore();
    }
    if (t - t0 < 7000) requestAnimationFrame(f); else cv.remove();
  };
  requestAnimationFrame(f);
}

main();
