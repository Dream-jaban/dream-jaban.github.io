'use strict';
// 방학 날짜를 정해 두면 계획 쓰기 화면에 미리 채워진다. 비워 두면 학생이 고른다.
const VACATION = { start: '2026-12-31', end: '' };

const C = Core, $ = s => document.querySelector(s), app = $('#app');
const KEY = 'vacationPlan.v1', DRAFT = 'vacationPlan.draft';
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const clone = o => JSON.parse(JSON.stringify(o));
const now = () => Math.floor(Date.now() / 1000);
const rnd = bits => crypto.getRandomValues(new Uint32Array(1))[0] >>> (32 - bits);
const UA = navigator.userAgent;
const IOS = /iP(hone|ad|od)/.test(UA) || (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1);
const PHONE = IOS || /Android/.test(UA);
const INAPP = /KAKAOTALK/i.test(UA) ? 'kakao' : /NAVER\(inapp|Instagram|FBAN|FBAV|Line\//i.test(UA) ? 'etc' : '';
const DOW = '일월화수목금토';
// 목표 1·2·3의 색. 도장, 단추, 횟수, 달력, 기록 그림에 모두 같은 색을 쓴다.
const GOAL = [['#cf3a2b', '#fcedea'], ['#1f66c4', '#e6effb'], ['#0a7d60', '#e2f3ee']];
const tone = i => `style="--stamp:${GOAL[i][0]};--stamp-bg:${GOAL[i][1]}"`;
const LABEL = { 1: '했어요', 2: '조금 했어요', 3: '못 했어요' };

// ---------- 저장 ----------
let ST = { me: 0, cur: 0, plans: {} }, storeOK = true;
function load() {
  try { const t = JSON.parse(localStorage.getItem(KEY) || 'null'); if (t && t.plans) ST = t; for (const k in ST.plans) ST.plans[k].day = ST.plans[k].day || C.emptyDay(); } catch (e) { storeOK = false; }
  if (!ST.me) ST.me = rnd(16) || 1;
}
function write() { try { localStorage.setItem(KEY, JSON.stringify(ST)); storeOK = true; } catch (e) { storeOK = false; } }
const P = () => ST.plans[ST.cur];
const bare = () => location.href.split(/[?#]/)[0].replace(/index\.html$/, '');
const linkOf = p => bare() + '#p' + C.pack(p);
// 주소에도 늘 최신 기록을 담아 둔다. 휴대폰이 저장한 것을 지워도 열어 둔 창이나 즐겨찾기에서 되살아난다.
function syncURL() { try { history.replaceState(null, '', P() ? linkOf(P()) : bare()); } catch (e) {} }
function save(p) {
  p.ts = Math.max(now(), p.ts + 1 || 0); p.dev = ST.me; p.known = p.known || {}; p.known[ST.me] = p.ts;
  ST.plans[p.id] = p; ST.cur = p.id; write(); syncURL();
}
function take(text) { // 링크나 QR로 들어온 계획 받기
  const m = /#p([\w-]+)/.exec(text || ''); if (!m) return null;
  const inc = C.unpack(m[1]); if (!inc) return 'bad';
  const old = ST.plans[inc.id];
  if (!old) { inc.known = { [inc.dev]: inc.ts }; ST.plans[inc.id] = inc; ST.cur = inc.id; write(); return 'new'; }
  const r = C.merge(old, inc); ST.cur = inc.id;
  ST.plans[inc.id] = r.plan;
  if (r.changed) save(r.plan); else write();
  return r.changed ? 'merged' : 'same';
}

// ---------- 글 도우미 ----------
const md = n => { const d = C.toDate(n); return (d.getUTCMonth() + 1) + '월 ' + d.getUTCDate() + '일'; };
const dow = n => DOW[C.toDate(n).getUTCDay()];
const freqT = f => f === 7 ? '날마다' : '일주일에 ' + f + '번';
const title = p => (p.nick ? p.nick + '의 ' : '나의 ') + '겨울방학 계획';
const mark = (p, g, d) => (p.marks[g.id] || {})[d] || 0;
const week = (p, g, mon) => { let a = []; for (let d = mon; d < mon + 7; d++) { const v = mark(p, g, d); if (v === 1 || v === 2) a.push(v); } return a.sort(); };
const count = (p, g, v) => { let n = 0; const m = p.marks[g.id] || {}; for (const d in m) if (d >= p.start && d <= p.end && m[d] === v) n++; return n; };
let tt; function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => e.classList.remove('on'), 2600); }

// ---------- 화면 ----------
const UI = { view: '', day: null, goal: -1, prac: {}, fresh: '', arm: '', pic: '', step: 1, sel: null, ed: -1 };
let D = null; // 쓰는 중인 계획
function go(v) { UI.view = v; UI.arm = ''; UI.fresh = ''; render(); scrollTo(0, 0); }
function render() {
  const p = P();
  if (!p && UI.view !== 'write') UI.view = 'start';
  document.title = p ? title(p) : '나의 겨울방학 계획';
  app.innerHTML = V[UI.view](p); app.className = $('.tabs') ? 'tabbed' : '';
  if (UI.view === 'write') UI.step === 2 ? dayEditor() : preview();
  if (UI.view === 'send') drawQR($('#qr'), qrOf(p).q);
  if (UI.view === 'ready' || UI.view === 'mine') { const i = $('#card'); if (i) i.src = UI.pic = qrCard(p).toDataURL('image/png'); }
  if (UI.view === 'result') $('#card').src = UI.pic = resultCard(p).toDataURL('image/png');
}
const V = {};
const inapp = () => INAPP ? `<div class="notice"><b>${INAPP === 'kakao' ? '카카오톡' : '다른 앱'} 안에서 열렸어요.</b><br>여기에 표시하면 나중에 기록이 안 보일 수 있어요. ${INAPP === 'kakao' ? '<br><button class="btn" data-a="outside">인터넷 앱으로 열기</button>' : '화면의 메뉴에서 ‘다른 브라우저로 열기’를 눌러 주세요.'}</div>` : '';
const nostore = () => storeOK ? '' : '<div class="notice"><b>이 창에는 기록이 저장되지 않아요.</b><br>시크릿 모드(개인정보 보호 모드)를 끄고 다시 열어 주세요.</div>';

V.start = () => `<main class="start">${inapp()}${nostore()}
  <h1>나의 겨울방학 계획</h1>
  <p>방학 동안 이루고 싶은 것을 정하고, 지킨 날마다 도장을 찍어요. 계획과 기록은 내 기기에만 저장돼요.</p>
  <button class="btn main full" data-a="new">계획 쓰기</button>
  <details><summary>저장해 둔 QR이나 링크가 있어요</summary><div class="stack">
    <p class="sub">QR 그림은 다른 화면에 띄우고 휴대폰 카메라로 찍으면 열려요. 링크는 아래에 붙여 넣으세요.</p>
    <input type="text" id="paste" placeholder="받은 링크 붙여 넣기" aria-label="받은 링크"><button class="btn" data-a="paste">불러오기</button></div></details></main>`;

const EX = [['책 5권 읽기', '책 20쪽 읽기', '자기 전'], ['줄넘기 2단 뛰기 10번 넘기', '줄넘기 100번 하기', '점심 먹고'], ['분수의 덧셈 틀리지 않기', '수학 문제 10개 풀기', '아침 먹고']];
const WHEN = ['아침 먹고', '점심 먹고', '저녁 먹고', '자기 전'];
function blankPlan() {
  const s = C.fromISO(VACATION.start), e = C.fromISO(VACATION.end);
  return { id: 0, nick: '', start: s, end: e, hard: '', next: 2, day: C.emptyDay(), goals: [{ id: 1, freq: 0, what: '', act: '', when: '' }] };
}
V.write = () => UI.step === 2 ? dayPage() : `<main class="write"><header><p class="step">1단계 목표</p><h1>${D.id ? '계획 고치기' : '겨울방학 계획 쓰기'}</h1>
  <p class="sub">${D.id ? '계획을 고쳐도 지금까지 표시한 기록은 그대로 남아요.' : '욕심내지 말고, 꼭 지킬 수 있는 만큼만 적어요. 목표는 3개까지 쓸 수 있어요.'}</p></header>
  <div>
  <section class="sec"><div class="f" style="margin-top:0"><b><label for="nick">별명</label></b><input type="text" id="nick" data-f="nick" maxlength="${C.MAX.nick}" value="${esc(D.nick)}" placeholder="이름 말고 별명으로 (안 써도 돼요)" autocomplete="off"></div>
    <div class="two" style="margin-top:16px"><label class="f"><b>방학 첫날</b><input type="date" data-f="start" value="${D.start == null ? '' : C.toISO(D.start)}"></label>
    <label class="f"><b>방학 마지막 날</b><input type="date" data-f="end" value="${D.end == null ? '' : C.toISO(D.end)}"></label></div><p class="err" data-e="date"></p></section>
  ${D.goals.map((g, i) => { const x = EX[i]; return `<section class="sec" data-g="${i}"><div class="row" style="justify-content:space-between"><h2 style="margin:0" ${tone(i)}><i class="gc"></i>목표 ${i + 1}</h2>${D.goals.length > 1 ? `<button class="link" data-a="delgoal" data-i="${i}">${UI.arm === 'g' + i ? '한 번 더 누르면 지워요' : '이 목표 지우기'}</button>` : ''}</div>
    <label class="f"><b>방학이 끝났을 때 이루고 싶은 것</b><input type="text" data-f="what" maxlength="${C.MAX.what}" value="${esc(g.what)}" placeholder="예: ${x[0]}" autocomplete="off"></label>
    <label class="f"><b>목표를 위해 매일 할 일</b><input type="text" data-f="act" maxlength="${C.MAX.act}" value="${esc(g.act)}" placeholder="예: ${x[1]}" autocomplete="off"></label><p class="tip" data-t="act"></p>
    <div class="f"><b>일주일에 몇 번</b><div class="chips">${[1, 2, 3, 4, 5, 6, 7].map(n => `<button class="chip ${g.freq === n ? 'on' : ''}" aria-pressed="${g.freq === n}" data-a="freq" data-i="${i}" data-n="${n}">${n === 7 ? '날마다' : n + '번'}</button>`).join('')}</div></div>
    <label class="f"><b>언제</b><input type="text" data-f="when" maxlength="${C.MAX.when}" value="${esc(g.when)}" placeholder="예: ${x[2]}" autocomplete="off"></label>
    <div class="chips">${WHEN.map(w => `<button class="chip" data-a="when" data-i="${i}">${w}</button>`).join('')}</div>
    <p class="err" data-e="g${i}"></p></section>`; }).join('')}
  ${D.goals.length < 3 ? '<button class="btn full" data-a="addgoal" style="margin-bottom:16px">목표 하나 더 쓰기</button>' : ''}
  <section class="sec"><label class="f" style="margin-top:0"><b>하기 싫은 날에는 이렇게 할래요</b><input type="text" data-f="hard" maxlength="${C.MAX.hard}" value="${esc(D.hard)}" placeholder="예: 딱 5분만 해 본다" autocomplete="off"></label></section>
  <div class="row"><button class="btn main" data-a="step2">다음: 하루 계획표</button><button class="link" data-a="cancel">${D.id ? '고치지 않고 돌아가기' : UI.arm === 'reset' ? '한 번 더 누르면 모두 지워요' : '처음부터 다시 쓰기'}</button></div>
  </div><aside class="side" id="pv"></aside></main>`;
function preview() {
  const e = $('#pv'); if (!e) return; const gh = t => `<span class="ghost">${t}</span>`;
  e.innerHTML = `<div class="sheet"><h2>${esc(title(D))}</h2><p class="sub">${D.start != null && D.end != null && D.end >= D.start ? md(D.start) + '부터 ' + md(D.end) + '까지 ' + (D.end - D.start + 1) + '일' : '방학 날짜를 골라 주세요'}</p>
  <ol>${D.goals.map(g => `<li><span class="sub">${g.what ? esc(g.what) : gh('이루고 싶은 것')}</span><b>${g.act ? esc(g.act) : gh('매일 할 일')}</b><span>${g.freq ? freqT(g.freq) : gh('몇 번')}${g.when ? ', ' + esc(g.when) : ''}</span></li>`).join('')}</ol>${D.hard ? `<p class="hard"><span class="sub">하기 싫은 날에는</span><br>${esc(D.hard)}</p>` : ''}</div>`;
  D.goals.forEach((g, i) => { const t = document.querySelector(`[data-g="${i}"] [data-t=act]`); if (t) t.textContent = vague(g.act); });
}
function vague(a) {
  a = a.trim(); if (a.length < 3 || /[0-9]|[한두세네] ?(번|쪽|장|개|권|시간|곡|바퀴|문제)|다섯|열 ?번|하나/.test(a)) return '';
  return '‘20쪽’, ‘10분’, ‘3개’처럼 얼마나 할지 숫자로 적으면 지켰는지 알기 쉬워요.';
}
function check() {
  document.querySelectorAll('.err').forEach(e => e.textContent = ''); let first = null;
  const bad = (k, t) => { const e = document.querySelector(`[data-e="${k}"]`); e.textContent = t; first = first || e; };
  if (D.start == null || D.end == null) bad('date', '방학 첫날과 마지막 날을 모두 골라 주세요.');
  else if (D.start < 0 || D.end < D.start) bad('date', '마지막 날이 첫날보다 빨라요. 연도와 날짜를 다시 봐 주세요.');
  else if (D.end - D.start > C.MAX.days) bad('date', '방학이 너무 길어요. 연도를 다시 봐 주세요.');
  D.goals.forEach((g, i) => { const m = [!g.what.trim() && '이루고 싶은 것', !g.act.trim() && '매일 할 일', !g.freq && '일주일에 몇 번'].filter(Boolean); if (m.length) bad('g' + i, '아직 안 쓴 칸이 있어요: ' + m.join(', ')); });
  if (first) first.scrollIntoView({ block: 'center' }); return !first;
}

V.send = p => `<main class="send"><div class="qr"><canvas id="qr" role="img" aria-label="내 계획 QR"></canvas></div><div class="stack">
  <h1>휴대폰으로 옮겨요</h1>
  <ol class="steps"><li>휴대폰의 기본 카메라 앱으로 왼쪽 QR을 비춰요.</li><li>화면에 뜬 주소를 눌러요.</li><li>휴대폰에 <b>${esc(title(p))}</b>이 보이면 성공이에요. 하루 계획표도 함께 가요.</li><li>휴대폰에서 <b>내 QR 저장하기</b>까지 해요.</li></ol>
  <div class="row"><button class="btn" data-a="print">종이로 뽑기</button><button class="btn" data-a="saveqr">QR 그림 저장</button><button class="btn" data-a="edit">계획 고치기</button></div>
  <div class="sheet" style="padding:16px 18px;border-top-width:4px"><p>휴대폰에 옮긴 것을 확인했으면 지워 주세요. 다음 친구가 이 컴퓨터를 써요.</p>
  <button class="btn warn" style="margin-top:10px" data-a="wipe">${UI.arm === 'wipe' ? '휴대폰에서 봤어요. 지울게요' : '옮겼어요. 이 컴퓨터에서 지우기'}</button></div>
  <button class="link" data-a="tab" data-v="today">내 컴퓨터라서 여기서 계속 쓸래요</button></div></main>`;

const head = p => { const o = Object.values(ST.plans); return `${inapp()}${nostore()}<div class="top"><b>${esc(title(p))}</b>${o.length > 1 ? `<button class="link" data-a="next">다른 계획 보기 (${o.length}개)</button>` : ''}</div>`; };
const tabs = v => `<nav class="tabs">${[['today', '오늘'], ['plan', '계획표'], ['log', '기록'], ['mine', '내 QR']].map(t => `<button data-a="tab" data-v="${t[0]}" class="${v === t[0] ? 'on' : ''}" ${v === t[0] ? 'aria-current="page"' : ''}>${t[1]}</button>`).join('')}</nav>`;

// ---------- 홈 화면 바로가기 ----------
// 아이폰에서는 manifest를 넣지 않는다. 넣으면 아이콘이 계획이 담긴 주소가 아니라 빈 첫 화면으로 열린다.
const ANDROID = /Android/.test(UA);
const ICON = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; // 아이콘으로 연 창인지
const HOME = { ask: null, state: 'wait' }; // wait 준비 중, ready 누를 수 있음, manual 직접 추가, done 추가함
if (ANDROID && !ICON && /^http/.test(location.protocol)) {
  const l = document.createElement('link'); l.rel = 'manifest'; l.href = 'manifest.json'; document.head.append(l);
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); HOME.ask = e; HOME.state = 'ready'; drawHome(); });
  addEventListener('appinstalled', () => { HOME.state = 'done'; drawHome(); });
  setTimeout(() => { if (HOME.state === 'wait') { HOME.state = 'manual'; drawHome(); } }, 45000); // 크롬은 30초쯤 본 뒤에 허락한다
}
const LINES = '<svg class="ln" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6.5h16M4 12h16M4 17.5h16"/></svg>';
function homeBody(kind) {
  if (kind === 'iphone') return `<ol class="steps how">
    <li>화면 아래 주소 왼쪽의 <b>가로줄 3개</b>를 눌러요.<div class="bar" aria-hidden="true"><span class="hit">${LINES}</span><span>${esc(location.host || '주소')}</span></div></li>
    <li><b>공유</b>를 눌러요.</li><li><b>더 보기</b>를 눌러요.</li><li><b>홈 화면에 추가</b>를 누르고, 오른쪽 위의 <b>추가</b>를 눌러요.</li></ol>
    <p>그다음부터는 꼭 <b>홈 화면에 생긴 아이콘</b>으로 열어요. 여기서 표시한 것은 아이콘에서 안 보일 수 있어요.</p>`;
  if (kind === 'done') return '<p><b>바로가기를 만들었어요.</b> 이제 휴대폰 화면에 생긴 ‘방학 계획’ 아이콘으로 열어요.</p>';
  if (kind === 'manual') return `<p>이 인터넷 앱에서는 단추로 만들 수 없어요. 이렇게 해요.</p><ol class="steps how"><li>인터넷 앱의 메뉴(${LINES} 또는 점 3개)를 눌러요.</li><li><b>홈 화면에 추가</b>를 눌러요. 안 보이면 <b>현재 페이지 추가</b>를 누르고 <b>홈 화면</b>을 골라요.</li></ol>`;
  return `<button class="btn main full" data-a="home" ${kind === 'ready' ? '' : 'disabled'}>${kind === 'ready' ? '바로가기 만들기' : '단추를 준비하고 있어요'}</button><p class="sub">${kind === 'ready' ? '누른 다음, 뜨는 창에서 ‘설치’나 ‘추가’를 눌러요.' : '30초쯤 걸려요. 그동안 다른 것을 먼저 해요.'}</p>`;
}
const homeKind = () => IOS ? 'iphone' : HOME.state;
const canHome = () => PHONE && !ICON && !INAPP;
function drawHome() { const e = $('#home'); if (e) e.innerHTML = homeBody(homeKind()); }

V.ready = p => {
  const qr = ['내 QR 저장하기', '<p>휴대폰을 바꾸거나 기록이 사라졌을 때 이 QR로 되살려요.</p><button class="btn main full" data-a="saveqr">내 QR 저장하기</button><img class="pic" id="card" alt="내 계획 QR 카드"><p class="sub">저장이 안 되면 그림을 길게 눌러 저장하세요.</p>'];
  const home = ['휴대폰 화면에 바로가기 만들기', `<div class="stack" id="home">${homeBody(homeKind())}</div>`];
  const alarm = ['알람 맞추기', '<p>이 페이지는 알림을 보내지 못해요. 휴대폰 시계 앱에서 날마다 울리는 알람을 하나 맞추고, 이름을 ‘방학 계획 표시’로 적어요.</p>'];
  const list = !canHome() ? [qr, alarm] : IOS ? [home, qr, alarm] : [qr, home, alarm];
  return `<main class="phone">${head(p)}<div class="stack"><h1>계획이 도착했어요</h1><p>이제 이 휴대폰에서 날마다 표시하면 돼요. 그 전에 ${list.length === 3 ? '세' : '두'} 가지를 해 두세요.</p>
  ${list.map((x, i) => `<section class="box stack"><h2>${i + 1}. ${x[0]}</h2>${x[1]}</section>`).join('')}
  <button class="btn main full" data-a="tab" data-v="today">시작하기</button></div></main>`;
};

V.today = p => {
  const T = C.today(), before = T < p.start, over = T > p.end;
  if (UI.day == null || UI.day < p.start || UI.day > Math.min(T, p.end)) UI.day = before ? p.start : Math.min(T, p.end);
  const d = UI.day, mon = C.monday(d);
  const lastMon = C.monday(T) - 7, askMon = [6, 0].includes(C.toDate(T).getUTCDay()) ? C.monday(T) : lastMon;
  const ask = !before && askMon + 6 >= p.start && askMon <= p.end && !p.notes[askMon];
  const marked = p.goals.some(g => count(p, g, 1) + count(p, g, 2)), stale = marked && now() - (p.qrAt || 0) > 7 * 86400;
  return `<main class="phone">${head(p)}
  ${before ? `<div class="notice"><b>방학까지 ${p.start - T}일 남았어요.</b><br>단추는 연습으로 눌러 볼 수 있어요. 연습한 것은 저장되지 않아요.</div>` : ''}
  ${over ? '<div class="notice"><b>방학이 끝났어요.</b><br><button class="btn" data-a="tab" data-v="result">내 방학 기록 보기</button></div>' : ''}
  <div class="day"><button class="arrow" data-a="day" data-n="-1" aria-label="하루 전" ${d <= p.start ? 'disabled' : ''}>‹</button><div><h1>${md(d)} ${dow(d)}요일</h1><p class="sub">${before ? '방학 첫날' : d === T ? '오늘, 방학 ' + (d - p.start + 1) + '일째' : (T - d === 1 ? '어제' : T - d + '일 전') + ', 방학 ' + (d - p.start + 1) + '일째'}</p></div><button class="arrow" data-a="day" data-n="1" aria-label="하루 뒤" ${before || d >= Math.min(T, p.end) ? 'disabled' : ''}>›</button></div>
  ${p.goals.map((g, gi) => {
    const v = before ? UI.prac[g.id] || 0 : mark(p, g, d), w = before ? (v === 1 || v === 2 ? [v] : []) : week(p, g, mon), n = Math.max(g.freq, w.length);
    return `<section class="goal" ${tone(gi)}><p class="sub" style="padding-right:74px">${esc(g.what)}</p><h2>${esc(g.act)}</h2>${g.when ? `<p class="sub when">${esc(g.when)}</p>` : ''}
    ${v === 1 || v === 2 ? `<div class="stamp ${v === 2 ? 'half' : ''} ${UI.fresh === g.id ? 'new' : ''}" aria-hidden="true">${v === 1 ? '했음' : '조금<br>했음'}</div>` : ''}
    <div class="wk">${Array.from({ length: n }, (_, i) => `<i class="dot ${w[i] === 1 ? 'on' : w[i] === 2 ? 'half' : ''}"></i>`).join('')}<span>${d >= C.monday(T) || before ? '이번 주' : '그 주'} ${w.length}번 / ${g.freq}번${w.length >= g.freq ? ' 채웠어요' : ''}</span></div>
    <div class="marks">${[1, 2, 3].map(k => `<button class="mk v${k} ${v === k ? 'on' : ''}" aria-pressed="${v === k}" data-a="mark" data-g="${g.id}" data-v="${k}">${LABEL[k]}</button>`).join('')}</div>
    ${v === 3 && p.hard ? `<p class="hint">내가 정해 둔 방법: ${esc(p.hard)}</p>` : ''}</section>`;
  }).join('')}
  <p class="sub">하지 않는 날에는 아무것도 누르지 않아도 돼요. 잘못 눌렀으면 한 번 더 눌러 지워요.</p>
  ${ask ? `<section class="box stack" style="margin-top:14px"><h2>${askMon === C.monday(T) ? '이번 주' : '지난주'}는 어땠나요?</h2><input type="text" id="ask" maxlength="${C.MAX.note}" placeholder="한 줄로 적어 보세요" aria-label="한 줄 돌아보기"><div class="row"><button class="btn main" data-a="ask" data-m="${askMon}">남기기</button><button class="link" data-a="edit">계획이 무리였다면 고치기</button></div></section>` : ''}
  ${stale ? `<div class="notice" style="margin-top:14px">${p.qrAt ? 'QR을 저장한 지 일주일이 지났어요.' : '아직 이 기록이 담긴 QR을 저장하지 않았어요.'}<br><button class="btn" data-a="tab" data-v="mine">새 QR 저장하러 가기</button></div>` : ''}
  </main>${tabs('today')}`;
};

V.log = p => {
  const T = C.today(), all = p.goals.length > 1 && !p.goals[UI.goal], gi = all ? -1 : p.goals[UI.goal] ? UI.goal : 0, g = p.goals[gi], m0 = C.monday(p.start), rows = [], notes = [];
  for (let m = m0; m <= p.end; m += 7) {
    let r = ''; for (let d = m; d < m + 7; d++) {
      const v = all ? 0 : mark(p, g, d), off = d < p.start || d > p.end, x = C.toDate(d).getUTCDate();
      if (all) { // 날짜마다 목표 수만큼 표시를 나란히
        r += `<td>${off ? '' : `<button class="all ${d === T ? 'now' : ''}" ${d > T ? 'disabled' : ''} data-a="pick" data-d="${d}" aria-label="${md(d)} ${p.goals.map(k => k.act + ' ' + (LABEL[mark(p, k, d)] || '표시 안 함')).map(esc).join(', ')}"><span>${x === 1 || d === p.start ? C.toDate(d).getUTCMonth() + 1 + '/' : ''}${x}</span><em>${p.goals.map((k, i) => `<i class="d${mark(p, k, d)}" ${tone(i)}></i>`).join('')}</em></button>`}</td>`;
        continue;
      }
      r += `<td>${off ? '' : `<button class="m${v} ${d === T ? 'now' : ''} ${x === 1 || d === p.start ? 'mo' : ''}" ${d > T ? 'disabled' : ''} data-a="pick" data-d="${d}" aria-label="${md(d)}${v ? ' ' + LABEL[v] : ''}">${x === 1 || d === p.start ? C.toDate(d).getUTCMonth() + 1 + '/' : ''}${x}</button>`}</td>`;
    }
    rows.push(`<tr>${r}${all ? '' : `<td class="w">${m <= T ? week(p, g, m).length + '/' + g.freq : ''}</td>`}</tr>`);
    if (m <= T) notes.unshift(`<div class="note"><label for="n${m}">${md(Math.max(m, p.start))} ~ ${md(Math.min(m + 6, p.end))}</label><input type="text" id="n${m}" data-note="${m}" maxlength="${C.MAX.note}" value="${esc(p.notes[m])}" placeholder="한 줄로 적어 보세요"></div>`);
  }
  return `<main class="phone">${head(p)}<section class="box"><h2>지금까지</h2>${p.goals.map((x, i) => `<div class="total" ${tone(i)}><span><i class="gc"></i>${esc(x.act)}${count(p, x, 2) ? `<br><span class="sub">조금 한 날 ${count(p, x, 2)}번 포함</span>` : ''}</span><strong>${count(p, x, 1) + count(p, x, 2)}번</strong></div>`).join('')}</section>
  <section class="box"><h2>달력</h2>${p.goals.length > 1 ? `<div class="chips"><button class="chip ${all ? 'on' : ''}" aria-pressed="${all}" data-a="cal" data-i="-1">모두 보기</button>${p.goals.map((x, i) => `<button class="chip gchip ${x === g ? 'on' : ''}" ${tone(i)} aria-pressed="${x === g}" data-a="cal" data-i="${i}"><i class="gc"></i>${esc(x.act)}</button>`).join('')}</div>` : `<p class="sub">${esc(g.act)}</p>`}
  <div ${all ? '' : tone(gi)}><table class="cal"><thead><tr>${'월화수목금토일'.split('').map(x => `<th>${x}</th>`).join('')}${all ? '' : '<th>횟수</th>'}</tr></thead><tbody>${rows.join('')}</tbody></table>
  ${all ? '<div class="legend ink"><span><i class="d1"></i>했어요</span><span><i class="d2"></i>조금 했어요</span><span><i class="d3"></i>못 했어요</span><span><i class="d0"></i>표시 안 함</span></div>' : `<div class="legend"><span><i style="background:var(--stamp)"></i>했어요</span><span><i style="box-shadow:inset 0 0 0 2px var(--stamp)"></i>조금 했어요</span><span><i style="background:#c8d1df"></i>못 했어요</span></div>`}</div><p class="sub" style="margin-top:6px">날짜를 누르면 그날로 가서 고칠 수 있어요.</p></section>
  ${notes.length && T >= p.start ? `<section class="box"><h2>한 주에 한 줄</h2>${notes.join('')}</section>` : ''}
  <button class="btn full" data-a="tab" data-v="result">방학 기록 한 장으로 보기</button></main>${tabs('log')}`;
};

V.mine = p => `<main class="phone">${head(p)}<section class="box stack"><h2>내 QR 저장하기</h2><p>이 QR에는 계획과 <b>지금까지의 기록</b>이 들어 있어요. 저장한 뒤에 새로 누른 것은 들어 있지 않으니, 일주일에 한 번은 새로 저장해요.</p>
  <button class="btn main full" data-a="saveqr">내 QR 저장하기</button><img class="pic" id="card" alt="내 계획 QR 카드"><p class="sub">저장이 안 되면 그림을 길게 눌러 저장하세요.${qrOf(p).cut ? ' 한 줄 글은 길어서 QR에 넣지 못했어요. 아래 링크에는 들어 있어요.' : ''}</p></section>
  ${canHome() ? `<section class="box stack"><h2>휴대폰 화면에 바로가기 만들기</h2><div class="stack" id="home">${homeBody(homeKind())}</div></section>` : ''}
  <section class="box stack"><h2>링크로 보관하기</h2><p>카카오톡 ‘나와의 채팅’에 보내 두어도 돼요. QR과 똑같이 쓸 수 있어요.</p><button class="btn full" data-a="share">${navigator.share ? '링크 보내기' : '링크 복사하기'}</button></section>
  <section class="box stack"><h2>휴대폰을 바꿀 때</h2><ol class="steps"><li>쓰던 휴대폰에서 이 화면을 열어요.</li><li>새 휴대폰 카메라로 위의 QR을 찍어요.</li></ol><p class="sub">쓰던 휴대폰이 없으면 저장해 둔 QR 그림을 다른 화면에 띄워서 찍어요. QR은 아무에게나 보여 주지 마세요. 찍은 사람이 내 계획을 볼 수 있어요.</p></section>
  <section class="box row"><button class="btn" data-a="edit">계획 고치기</button><button class="btn" data-a="print">종이로 뽑기</button><button class="btn" data-a="new">새 계획 쓰기</button><button class="btn warn" data-a="wipe">${UI.arm === 'wipe' ? '한 번 더 누르면 기록까지 지워요' : '이 기기에서 지우기'}</button></section></main>${tabs('mine')}`;

V.result = p => `<main class="phone">${head(p)}<div class="stack"><img class="pic" id="card" alt="방학 기록"><button class="btn main full" data-a="saveresult">그림으로 저장하기</button><p class="sub">저장이 안 되면 그림을 길게 눌러 저장하세요. 누구에게 보여 줄지는 내가 정해요.</p></div></main>${tabs('log')}`;

// ---------- 하루 계획표 ----------
V.plan = p => `<main class="phone">${head(p)}<div class="row" style="justify-content:space-between;margin-bottom:10px"><h1>하루 계획표</h1>${p.day.b.length ? '<button class="btn" data-a="editday">고치기</button>' : ''}</div>
  ${p.day.b.length ? `<div class="dayv">${Day.svg(p.day, { now: nowSlot() })}</div><p class="sub" style="margin:8px 0 14px">빨간 선이 지금 시각이에요.</p>
  <section class="box">${p.day.b.map(k => `<div class="item"><i style="background:${Day.COLOR[k.c]}"></i><b>${esc(k.t)}</b><span class="sub">${Day.clock(k.s)} ~ ${Day.clock(k.s + k.n)}</span></div>`).join('')}</section>` : '<section class="box stack"><p>아직 하루 계획표가 없어요.</p><button class="btn main" data-a="editday">계획표 만들기</button></section>'}</main>${tabs('plan')}`;
const nowSlot = () => { const d = new Date(); return d.getHours() * 2 + d.getMinutes() / 30; };
const usedBy = s => D.day.b.findIndex(k => (s - k.s + 48) % 48 < k.n);
function nextFree(from) { // 다음 빈 시간을 30분(한 칸) 골라 둔다
  for (let i = 0; i < 48; i++) { const s = (from + i) % 48; if (usedBy(s) < 0) { UI.sel = { s, n: 1 }; return; } }
  UI.sel = null;
}
function openDay() { UI.step = 2; UI.ed = -1; if (D.day.b.length) nextFree(14); else UI.sel = { s: 44, n: 18 }; go('write'); }
function putBlock(t, c) {
  if (!UI.sel) return;
  const was = UI.ed, b = C.paint(D.day.b, { s: UI.sel.s, n: UI.sel.n, t: t.slice(0, C.MAX.label), c }, was);
  if (b.length > C.MAX.blocks) return toast('칸이 너무 많아요. 몇 개를 합쳐 주세요.');
  D.day.b = b; if (was >= 0) UI.ed = usedBy(UI.sel.s); else nextFree(UI.sel.s + UI.sel.n);
  keep(); dayEditor();
}
const dayPage = () => `<main class="write day2"><header><p class="step">2단계 하루 계획표</p><h1>방학 동안 하루를 어떻게 보낼까요?</h1></header>
  <div><div class="seg" role="group" aria-label="계획표 모양">${['원형으로 짜기', '표로 짜기'].map((t, i) => `<button data-a="kind" data-k="${i}" class="${D.day.k === i ? 'on' : ''}" aria-pressed="${D.day.k === i}">${t}</button>`).join('')}</div>
  <div class="dayv edit" id="dayv"></div></div><section class="sec" id="panel"></section>
  <footer class="row"><button class="btn main" data-a="finish">${D.id ? '고친 계획 저장하기' : '다 썼어요'}</button><button class="btn" data-a="step1">목표 고치러 가기</button>${D.id ? '<button class="link" data-a="cancel">고치지 않고 돌아가기</button>' : ''}</footer></main>`;
function drawDay() { $('#dayv').innerHTML = Day.svg(D.day, { sel: UI.sel, edit: UI.ed >= 0 }); }
function dayEditor() {
  drawDay(); drawPanel();
  Day.drag($('#dayv'), () => D.day.k, (r, moved, end) => {
    if (moved) { UI.ed = -1; UI.sel = r; }
    else { const i = usedBy(r.s); if (i >= 0) { UI.ed = i; UI.sel = { s: D.day.b[i].s, n: D.day.b[i].n }; } else { UI.ed = -1; UI.sel = { s: r.s, n: 1 }; } }
    drawDay(); if (end) drawPanel(); else { const h = $('#panel h2'); if (h && UI.ed < 0) h.textContent = rangeT(); }
  });
}
const rangeT = () => Day.time(UI.sel.s) + ' ~ ' + Day.time(UI.sel.s + UI.sel.n);
function drawPanel() {
  const e = $('#panel'), k = D.day.b[UI.ed], S = UI.sel, free = 48 - D.day.b.reduce((n, x) => n + x.n, 0);
  if (!S) { e.innerHTML = '<h2>하루 24시간을 모두 채웠어요</h2><p>고치고 싶은 칸이 있으면 계획표에서 그 칸을 누르세요.</p>'; return; }
  const own = D.goals.map(g => [g.act.trim(), g.what.trim()].find(t => t && t.length <= C.MAX.label)).filter((t, i, a) => t && a.indexOf(t) === i && !C.PRESET.some(x => x[0] === t));
  const chip = (t, c) => `<button class="chip pre ${k && k.t === t ? 'sel' : ''}" style="background:${Day.COLOR[c]}" data-a="put" data-t="${esc(t)}" data-c="${c}">${esc(t)}</button>`;
  e.innerHTML = `<h2>${k ? '‘' + esc(k.t) + '’ 고치기' : rangeT()}</h2>
  <p class="sub">${k ? '시간을 바꾸거나 다른 일을 고르면 바로 바뀌어요.' : !D.day.b.length ? '잠자는 시간부터 넣어 볼까요? 시간을 맞추고 ‘잠자기’를 눌러요.' : '한 칸은 30분이에요. 더 길게 하려면 계획표를 끌거나 ‘끝’ 시각을 바꾸고, 할 일을 눌러요.'}</p>
  <div class="two" style="margin-top:12px"><label class="f"><b>시작</b><select id="ts">${Array.from({ length: 48 }, (_, i) => `<option value="${i}" ${i === S.s ? 'selected' : ''}>${Day.time(i)}</option>`).join('')}</select></label>
  <label class="f"><b>끝</b><select id="tn">${Array.from({ length: 48 }, (_, i) => i + 1).map(n => `<option value="${n}" ${n === S.n ? 'selected' : ''}>${Day.time(S.s + n)} (${Day.span(n)})</option>`).join('')}</select></label></div>
  ${own.length ? `<p class="f"><b>내 목표</b></p><div class="chips">${own.map((t, i) => chip(t, [3, 0, 5][i])).join('')}</div>` : ''}
  <p class="f"><b>할 일</b></p><div class="chips">${C.PRESET.map(x => chip(x[0], x[1])).join('')}</div>
  <div class="row own"><input type="text" id="own" maxlength="${C.MAX.label}" value="${k ? esc(k.t) : ''}" placeholder="직접 쓰기 (예: 피아노 학원)" aria-label="할 일 직접 쓰기" autocomplete="off"><button class="btn" data-a="putown">${k ? '바꾸기' : '넣기'}</button></div>
  ${k ? `<p class="f"><b>색</b></p><div class="chips">${Day.COLOR.map((c, i) => `<button class="sw ${k.c === i ? 'on' : ''}" style="background:${c}" data-a="color" data-c="${i}" aria-label="색 ${i + 1}" aria-pressed="${k.c === i}"></button>`).join('')}</div>
  <div class="row" style="margin-top:14px"><button class="btn warn" data-a="delblock">이 칸 비우기</button><button class="btn" data-a="another">다른 시간 넣기</button></div>` : ''}
  <p class="sub" style="margin-top:12px">${free ? '아직 빈 시간이 ' + Day.span(free) + ' 있어요. 비워 두어도 괜찮아요.' : '하루 24시간을 모두 채웠어요.'}</p>`;
}

// ---------- 그림 ----------
function qrOf(p) { // 너무 촘촘해지면 한 줄 글을 빼고 만든다
  let q = null; try { q = C.qr(linkOf(p)); } catch (e) {}
  if (q && (q.version <= 25 || !Object.keys(p.notes).length)) return { q };
  return { q: C.qr(linkOf(Object.assign({}, p, { notes: {}, ts: p.ts - 1 }))), cut: true };
}
function drawQR(cv, q) { const s = Math.max(4, Math.ceil(900 / (q.size + 8))), x = cv.getContext('2d'); cv.width = cv.height = (q.size + 8) * s; x.fillStyle = '#fff'; x.fillRect(0, 0, cv.width, cv.width); x.fillStyle = '#000'; for (let j = 0; j < q.size; j++) for (let i = 0; i < q.size; i++) if (q.get(i, j)) x.fillRect((i + 4) * s, (j + 4) * s, s, s); return cv; }
const FONT = '"Pretendard","Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR",sans-serif';
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.fillStyle = '#cf3a2b'; x.fillRect(0, 0, w, 18); x.textBaseline = 'top'; return [c, x]; }
function text(x, t, l, y, size, color, bold, max) { // 줄을 바꿔 가며 쓰고 다음 y를 돌려준다
  x.font = (bold ? '700 ' : '400 ') + size + 'px ' + FONT; x.fillStyle = color || '#1f2a44'; let line = '';
  for (const ch of String(t)) { if (max && x.measureText(line + ch).width > max) { x.fillText(line, l, y); y += size * 1.35; line = ch.trim(); } else line += ch; }
  x.fillText(line, l, y); return y + size * 1.35;
}
function qrCard(p) {
  const q = qrOf(p).q, s = Math.floor(960 / (q.size + 8)), w = s * (q.size + 8), T = C.today();
  const [c, x] = canvas(1080, 1560 + p.goals.length * 60), tmp = drawQR(document.createElement('canvas'), q);
  let y = text(x, title(p), 60, 64, 54, '', true, 960);
  y = text(x, T < p.start ? md(p.start) + '부터 ' + md(p.end) + '까지' : md(T) + '까지의 기록이 들어 있어요', 60, y + 4, 34, '#56617a');
  x.imageSmoothingEnabled = false; x.drawImage(tmp, Math.round((1080 - w) / 2), y + 10, w, w); y += w + 26;
  for (const g of p.goals) y = text(x, g.act + ' (' + freqT(g.freq) + ')', 60, y, 34, '', true, 960);
  y = text(x, '카메라로 찍으면 내 계획과 기록이 열려요. 다른 사람에게는 보여 주지 않아요.', 60, y + 14, 30, '#56617a', false, 960);
  return crop(c, y + 40);
}
function crop(c, h) { const [o, x] = canvas(c.width, Math.ceil(h)); x.drawImage(c, 0, 0); return o; }
function resultCard(p) {
  const weeks = Math.ceil((p.end + 1 - C.monday(p.start)) / 7), T = C.today();
  const [c, x] = canvas(1080, 900 + p.goals.length * (420 + weeks * 44) + weeks * 130);
  let y = text(x, (p.nick ? p.nick + '의 ' : '나의 ') + '겨울방학 기록', 60, 64, 54, '', true, 960);
  y = text(x, md(p.start) + '부터 ' + md(p.end) + '까지' + (T >= p.start && T < p.end ? ' (오늘은 ' + md(T) + ')' : ''), 60, y + 4, 32, '#56617a') + 24;
  for (const [gi, g] of p.goals.entries()) {
    const tint = GOAL[gi][0]; x.fillStyle = '#d3dae5'; x.fillRect(60, y, 960, 2); y += 26; const top = y;
    y = text(x, g.what, 60, y, 30, '#56617a', false, 560); y = text(x, g.act, 60, y, 40, '', true, 560); y = text(x, freqT(g.freq) + (g.when ? ', ' + g.when : ''), 60, y + 2, 30, '#56617a', false, 560);
    y = text(x, count(p, g, 1) + count(p, g, 2) + '번', 60, y + 8, 76, tint, true);
    if (count(p, g, 2)) y = text(x, '조금 한 날 ' + count(p, g, 2) + '번 포함', 60, y, 28, '#56617a');
    let gy = top + 8;
    for (let m = C.monday(p.start); m <= p.end; m += 7) { for (let d = m; d < m + 7; d++) { if (d < p.start || d > p.end) continue; const v = mark(p, g, d), cx = 690 + (d - m) * 50, cy = gy + 16; x.beginPath(); x.arc(cx, cy, v === 1 ? 17 : v === 2 ? 14 : 5, 0, 7); if (v === 2) { x.strokeStyle = tint; x.lineWidth = 5; x.stroke(); } else { x.fillStyle = v === 1 ? tint : v === 3 ? '#56617a' : '#c3ccda'; x.fill(); } } gy += 44; }
    y = Math.max(y, gy) + 26;
  }
  const ns = Object.keys(p.notes).filter(k => p.notes[k]).sort((a, b) => a - b);
  if (ns.length) { x.fillStyle = '#d3dae5'; x.fillRect(60, y, 960, 2); y = text(x, '한 주에 한 줄', 60, y + 26, 36, '', true) + 6; for (const k of ns) { text(x, md(Math.max(+k, p.start)), 60, y + 2, 28, '#56617a'); y = text(x, p.notes[k], 240, y, 32, '', false, 780) + 6; } }
  return crop(c, y + 50);
}
function file(url, name) { const b = atob(url.split(',')[1]), a = new Uint8Array(b.length); for (let i = 0; i < a.length; i++) a[i] = b.charCodeAt(i); return new File([a], name, { type: 'image/png' }); }
async function savePic(url, name) { // 아이폰은 공유 창의 '이미지 저장', 나머지는 내려받기
  const f = file(url, name);
  if (IOS && navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f] }); return true; } catch (e) { if (e.name === 'AbortError') return false; } }
  const a = document.createElement('a'), u = URL.createObjectURL(f); a.href = u; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 30000); return true;
}
async function copy(t) { try { await navigator.clipboard.writeText(t); return true; } catch (e) { const i = document.createElement('textarea'); i.value = t; document.body.append(i); i.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (_) {} i.remove(); return ok; } }

function fillPrint(p) {
  const days = []; for (let d = p.start; d <= p.end; d++) days.push(d);
  const cols = days.length > 40 ? 3 : 2, per = Math.ceil(days.length / cols), hd = `<th>날짜</th>${p.goals.map((_, i) => `<th>${i + 1}</th>`).join('')}`;
  const sym = v => v === 1 ? '○' : v === 2 ? '△' : v === 3 ? '×' : '';
  let rows = ''; for (let i = 0; i < per; i++) { rows += '<tr>'; for (let c = 0; c < cols; c++) { const d = days[c * per + i]; rows += d == null ? `<td></td>${p.goals.map(() => '<td></td>').join('')}` : `<td>${C.toDate(d).getUTCMonth() + 1}/${C.toDate(d).getUTCDate()} ${dow(d)}</td>${p.goals.map(g => `<td>${sym(mark(p, g, d))}</td>`).join('')}`; } rows += '</tr>'; }
  $('#print').innerHTML = `<div class="head"><div><h1>${esc(title(p))}</h1><p>${md(p.start)}부터 ${md(p.end)}까지</p>${p.hard ? `<p>하기 싫은 날에는: ${esc(p.hard)}</p>` : ''}<p>한 날은 ○, 조금 한 날은 △, 못 한 날은 × 를 그려요.</p></div><img alt="" src="${drawQR(document.createElement('canvas'), qrOf(p).q).toDataURL()}"></div>
  <table><tr><th></th><th>이루고 싶은 것</th><th>매일 할 일</th><th>몇 번</th><th>언제</th></tr>${p.goals.map((g, i) => `<tr><td>${i + 1}</td><td class="l">${esc(g.what)}</td><td class="l">${esc(g.act)}</td><td>${freqT(g.freq)}</td><td>${esc(g.when)}</td></tr>`).join('')}</table>
  ${p.day.b.length ? `<div class="dayp">${Day.svg(p.day)}</div>` : ''}
  <table class="daily"><tr>${hd.repeat(cols)}</tr>${rows}</table>`;
}
function printPlan(p) {
  fillPrint(p); const im = $('#print img'); (im.decode ? im.decode() : Promise.resolve()).catch(() => {}).then(() => window.print());
}

// ---------- 누르기 ----------
const arm = k => { if (UI.arm === k) { UI.arm = ''; return true; } UI.arm = k; render(); return false; };
const keep = () => { if (!D.id) try { localStorage.setItem(DRAFT, JSON.stringify(D)); } catch (e) {} };
const drop = () => { try { localStorage.removeItem(DRAFT); } catch (e) {} };
const A = {
  new() { let d = null; try { d = JSON.parse(localStorage.getItem(DRAFT)); } catch (e) {} D = d && d.goals ? d : blankPlan(); D.day = D.day || C.emptyDay(); UI.step = 1; go('write'); },
  paste() { const r = take($('#paste').value); if (!r || r === 'bad') return toast('링크가 잘렸거나 맞지 않아요. 끝까지 복사했는지 봐 주세요.'); syncURL(); go(r === 'new' ? 'ready' : 'today'); },
  outside() { location.href = 'kakaotalk://web/openExternal?url=' + encodeURIComponent(P() ? linkOf(P()) : bare()); },
  freq(b) { D.goals[b.dataset.i].freq = +b.dataset.n; b.parentNode.querySelectorAll('.chip').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); keep(); preview(); },
  when(b) { D.goals[b.dataset.i].when = b.textContent; b.closest('.sec').querySelector('[data-f=when]').value = b.textContent; keep(); preview(); },
  addgoal() { let id = D.next++; if (id > 62) { id = 1; while (D.goals.some(g => g.id === id)) id++; } D.goals.push({ id, freq: 0, what: '', act: '', when: '' }); keep(); render(); document.querySelector(`[data-g="${D.goals.length - 1}"] input`).focus(); },
  delgoal(b) { const i = +b.dataset.i; if (!arm('g' + i)) return; D.goals.splice(i, 1); keep(); render(); },
  cancel() { if (D.id) return go('today'); if (!arm('reset')) return; drop(); D = blankPlan(); UI.step = 1; P() ? go('today') : go('write'); },
  step1() { UI.step = 1; go('write'); },
  step2() { if (check()) openDay(); },
  kind(b) { D.day.k = +b.dataset.k; keep(); render(); },
  put(b) { putBlock(b.dataset.t, +b.dataset.c); },
  putown() { const e = $('#own'), t = e.value.trim(); if (!t) { toast('무엇을 할지 적어 주세요.'); return e.focus(); } const x = C.PRESET.find(k => k[0] === t), ed = D.day.b[UI.ed]; putBlock(t, x ? x[1] : ed ? ed.c : [...t].reduce((n, c) => n + c.charCodeAt(0), 0) % 7 + 1); },
  color(b) { D.day.b[UI.ed].c = +b.dataset.c; keep(); dayEditor(); },
  delblock() { D.day.b = C.paint(D.day.b, null, UI.ed); UI.ed = -1; keep(); dayEditor(); },
  another() { UI.ed = -1; nextFree(UI.sel ? UI.sel.s + UI.sel.n : 14); dayEditor(); },
  editday() { A.edit(); openDay(); },
  finish() {
    if (!D.day.b.length) return toast('하루 계획표에 할 일을 하나라도 넣어 주세요.');
    D.nick = D.nick.trim(); D.hard = D.hard.trim(); D.goals.forEach(g => { for (const k of ['what', 'act', 'when']) g[k] = g[k].trim(); });
    if (D.id) { const p = ST.plans[D.id]; Object.assign(p, clone(D)); p.goals.forEach(g => p.marks[g.id] = p.marks[g.id] || {}); save(p); UI.goal = -1; go(PHONE || C.today() >= p.start ? 'today' : 'send'); return toast('고친 계획을 저장했어요.'); }
    const p = Object.assign(clone(D), { id: rnd(24) || 1, marks: {}, notes: {} }); p.goals.forEach(g => p.marks[g.id] = {}); save(p); drop(); go(PHONE ? 'ready' : 'send');
  },
  edit() { const p = P(); D = clone({ id: p.id, nick: p.nick, start: p.start, end: p.end, hard: p.hard, next: p.next, goals: p.goals, day: p.day }); UI.step = 1; go('write'); },
  wipe() { if (!arm('wipe')) return; delete ST.plans[ST.cur]; ST.cur = +Object.keys(ST.plans)[0] || 0; write(); syncURL(); go(ST.cur ? 'today' : 'start'); toast('이 기기에서 지웠어요.'); },
  next() { const k = Object.keys(ST.plans); ST.cur = +k[(k.indexOf(String(ST.cur)) + 1) % k.length]; UI.day = null; UI.goal = -1; UI.prac = {}; write(); syncURL(); go('today'); },
  tab(b) { if (b.dataset.v === 'today') UI.day = null; go(b.dataset.v); },
  day(b) { UI.day += +b.dataset.n; UI.fresh = ''; render(); },
  pick(b) { UI.day = +b.dataset.d; go('today'); },
  cal(b) { UI.goal = +b.dataset.i; render(); },
  mark(b) {
    const p = P(), g = +b.dataset.g, v = +b.dataset.v, m = C.today() < p.start ? UI.prac : (p.marks[g] = p.marks[g] || {}), k = m === UI.prac ? g : UI.day;
    if (m[k] === v) { delete m[k]; UI.fresh = ''; } else { m[k] = v; UI.fresh = g; }
    if (m !== UI.prac) save(p);
    const y = scrollY, s = `[data-g="${g}"][data-v="${v}"]`; render(); scrollTo(0, y); const n = document.querySelector(s); if (n) n.focus({ preventScroll: true });
  },
  ask(b) { const t = $('#ask').value.trim(); if (!t) return toast('한 줄만 적어 볼까요?'); const p = P(); p.notes[b.dataset.m] = t; save(p); render(); toast('기록에 남겼어요.'); },
  async home() { const e = HOME.ask; if (!e) return; HOME.ask = null; e.prompt(); const r = await e.userChoice; HOME.state = r.outcome === 'accepted' ? 'done' : 'manual'; drawHome(); },
  async saveqr() { const p = P(), u = UI.view === 'send' ? qrCard(p).toDataURL('image/png') : UI.pic; if (await savePic(u, '방학계획QR_' + C.toISO(C.today()) + '.png')) { p.qrAt = now(); write(); toast('저장한 그림이 있는지 사진첩에서 확인해요.'); } },
  async saveresult() { await savePic(UI.pic, '방학기록.png'); },
  async share() { const u = linkOf(P()); if (navigator.share) { try { await navigator.share({ title: title(P()), url: u }); return; } catch (e) { if (e.name === 'AbortError') return; } } toast(await copy(u) ? '링크를 복사했어요.' : '복사하지 못했어요. QR로 저장해 주세요.'); },
  print() { printPlan(P()); }
};
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && !b.disabled) A[b.dataset.a](b); });
app.addEventListener('input', e => {
  const f = e.target.dataset.f; if (!f || !D) return; const v = e.target.value, s = e.target.closest('[data-g]');
  if (f === 'start' || f === 'end') D[f] = C.fromISO(v); else if (s) D.goals[s.dataset.g][f] = v; else D[f] = v;
  keep(); preview();
});
app.addEventListener('change', e => {
  if (e.target.id === 'ts' || e.target.id === 'tn') {
    UI.sel = { s: +$('#ts').value, n: +$('#tn').value }; const k = D.day.b[UI.ed], id = e.target.id;
    if (k) putBlock(k.t, k.c); else dayEditor(); return $('#' + id).focus({ preventScroll: true });
  }
  const m = e.target.dataset.note; if (!m) return; const p = P(), t = e.target.value.trim(); if (t) p.notes[m] = t; else delete p.notes[m]; save(p); toast('저장했어요.'); });

app.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'own' && !e.isComposing) A.putown(); });

// ---------- 시작 ----------
function arrive() {
  const r = take(location.hash);
  if (r === 'bad') setTimeout(() => toast('QR이나 링크를 끝까지 읽지 못했어요. 다시 찍어 주세요.'), 100);
  syncURL(); UI.day = null;
  if (r === 'new') return go('ready');
  if (r === 'merged') { go('today'); return toast('QR에 있던 기록을 합쳤어요.'); }
  go(P() ? (!PHONE && C.today() < P().start && P().dev === ST.me ? 'send' : 'today') : 'start');
}
load(); arrive();
addEventListener('hashchange', arrive);
addEventListener('beforeprint', () => { if (P()) fillPrint(P()); });
// 켜 둔 채 날이 바뀌거나 다른 창에서 표시했을 때
let seen = C.today();
document.addEventListener('visibilitychange', () => { if (document.hidden || !['today', 'plan'].includes(UI.view)) return; load(); if (C.today() !== seen) { seen = C.today(); UI.day = null; } render(); });
addEventListener('storage', e => { if (e.key === KEY && UI.view !== 'write') { load(); render(); } });
