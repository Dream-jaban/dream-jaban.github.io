// 공통: 역할 정의, 규칙 상수, 유틸, 효과음
const ROLES = {
  mafia: {
    name: '마피아', team: 'mafia', card: 'card_mafia', badge: 'badge_mafia', color: '#e0524a',
    desc: '밤마다 동료 마피아와 함께 한 명을 골라요. 가장 많이 고른 친구가 습격을 받아요.',
    goal: '마피아 수가 시민 편 수와 같아지면 승리!',
  },
  police: {
    name: '경찰', team: 'citizen', card: 'card_police', badge: 'badge_police', color: '#4d8fe0',
    desc: '밤마다 한 명을 조사하면 그 자리에서 마피아인지 알 수 있어요.',
    goal: '마피아를 모두 찾아내면 승리!',
  },
  doctor: {
    name: '의사', team: 'citizen', card: 'card_doctor', badge: 'badge_doctor', color: '#3fbf7f',
    desc: '밤마다 의사 동료와 함께 한 명을 골라 마피아의 습격에서 지켜요. 나 자신도 지킬 수 있어요.',
    goal: '마피아를 모두 찾아내면 승리!',
  },
  reporter: {
    name: '기자', team: 'citizen', card: 'card_reporter', badge: 'badge_reporter', color: '#c98a52',
    desc: '밤마다 한 명을 취재해 바로 직업을 알아내요. 그 밤에 기사를 내면 아침 신문에 그 친구의 직업과 함께 내가 기자인 것도 공개돼요.',
    goal: '마피아를 모두 찾아내면 승리!',
  },
  citizen: {
    name: '시민', team: 'citizen', card: 'card_citizen', badge: 'badge_citizen', color: '#e8b64a',
    desc: '특별한 능력은 없지만 토론과 투표로 마피아를 찾아내요. 밤에는 가장 의심되는 친구를 골라요.',
    goal: '마피아를 모두 찾아내면 승리!',
  },
};

if (location.hostname.endsWith('.netlify.app')) document.documentElement.classList.add('nl'); // 오른쪽 아래 Netlify 표시 자리 비우기

const MIN_PLAYERS = 5;
const MAX_PLAYERS = 35;
const ROOM_TTL = 12 * 60 * 60 * 1000; // 방은 만든 지 12시간이 지나면 지워진다

// 학생 이름: 본명 대신 '번호 + 별명' (별명은 목록에서만 고른다)
const MAX_NO = 35;

// ---------- 채팅 ----------
const CHAT_MAX = 40;          // 한 번에 보낼 수 있는 글자 수
const CHAT_GAP = 2000;        // 연속으로 보낼 때 최소 간격(ms)
const CHAT_STRIKES = 3;       // 나쁜 말을 이만큼 쓰면 그 판 동안 채팅 금지
const CHAT_PHASES = ['morning', 'day', 'vote', 'voteResult', 'defense', 'judgment', 'verdict']; // 전체 채팅을 할 수 있는 단계 (밤에는 마피아끼리만, 탈락한 친구는 언제나 탈락자끼리)
const CHAT_LABEL = { all: '전체', mafia: '마피아', dead: '탈락자' };
// 밤의 마피아 신호: 글을 쓰면 옆 친구에게 들키기 쉬워서, 번호·물음표·이모지 버튼만 눌러 보낸다 (한 번에 4개까지)
const SIGNAL_EMOJI = ['👍', '👎', '🤔', '🤫', '❗'];
const SIGNAL_MAX = 4;
function signalOk(text) {
  const toks = String(text || '').trim().split(' ');
  if (!toks.length || toks.length > SIGNAL_MAX) return false;
  return toks.every((x) => x === '?' || SIGNAL_EMOJI.includes(x) || (/^\d{1,2}$/.test(x) && +x >= 1 && +x <= MAX_NO));
}
// 욕설·비속어·괴롭힘 표현. 띄어쓰기, 기호, 숫자를 끼워 넣거나 글자를 반복해도 걸리도록 정리한 뒤 검사한다
const BAD_WORDS = [
  /[시씨쉬쒸씌쓔쓰싀슈]+이*([발빨팔벌뻘봘불]|[바빠](?!견|로|람|다|닥|탕|위|이|지|나|쁘|꿔|꾸|뀌|코))/, /씹|십[새세쌔창팔할]|썅|쌍[놈년넘]/, /[ㅅㅆ][ㅂㅃ]|ㅅㅍ|ㅆ[발바]|ㅅ[발바]|[cs]발|[cs]ㅂ/,
  /[병븅빙뷩벙]+[신싄딱]|ㅂㅅ|ㅄ|븅|병[1맛]/, /[새쌔쎄섀][끼키퀴]|새기|색[기히]|섹기|ㅅㄲ|개[새세쌔쎄색섀놈년넘같]/,
  /[좆좃]|존[나내니]|졸라|조[낸넨]|ㅈㄴ|ㅈ같|ㅈ까|죠까|좆까|조까(?!지)/, /지[랄럴]|ㅈㄹ|염병|엠창|느[금그]|니[애에]미|니미|니[엄엄]마|[애에]미|[애에]비|느개비|ㄴㄱㅁ/,
  /꺼[져지]|ㄲㅈ|닥[쳐치]|ㄷㅊ|[디뒤]져|패버|뒈[져지]/, /미[친췬쳤챠]|ㅁㅊ|또[라롸]이|돌아이|찐따|등신|멍청|바보|쓰레기|꼴통|애자|틀딱|급식충|한남|김치녀|[가-힣]충이/,
  /(개|미친|썅|씨|시)년|년아|ㄴㅕㄴ/, /섹스|야동|봊|보짓|자위|강간|창[녀놈]/,
  /tlqkf|qudtls|wlfkf|whssk|rotorl|fuck|fck|fuk|shit|bitch|dick|sex|porn|asshole|damn/,
];
// 띄어쓰기로 쪼갠 낱말마다 검사한다. 한 글자씩 띄어 쓴 경우(예: 시 발)는 앞뒤 낱말과 붙여서 검사한다
function chatNorm(t) {
  const clean = (w) => w.replace(/[^가-힣ㄱ-ㅎㅏ-ㅣa-z0-9]/g, '');
  const words = String(t || '').normalize('NFC').toLowerCase().split(/\s+/).map(clean).filter(Boolean);
  const groups = [];
  for (let i = 0; i < words.length; i++) {
    let g = words[i];
    while (i + 1 < words.length && (words[i].length === 1 || words[i + 1].length === 1)) g += words[++i];
    groups.push(g);
  }
  const out = [];
  for (const a of groups) {
    const b = a.replace(/[0-9]/g, '');
    out.push(a, b, b.replace(/(.)\1+/g, '$1'), b.replace(/[ㅏ-ㅣ]/g, ''));
  }
  return out;
}
// 결과: { ok, why: 'empty' | 'long' | 'bad' | 'info' }
function chatCheck(text) {
  const t = String(text || '').trim();
  if (!t) return { ok: false, why: 'empty' };
  if (t.length > CHAT_MAX) return { ok: false, why: 'long' };
  if (/ㅗ/.test(t)) return { ok: false, why: 'bad' };
  const forms = chatNorm(t);
  if (BAD_WORDS.some((re) => forms.some((f) => re.test(f)))) return { ok: false, why: 'bad' };
  if (/\d{4,}/.test(t.replace(/[\s.\-]/g, '')) || /https?|www\.|\.com|\.kr|\.net|@/i.test(t)) return { ok: false, why: 'info' };
  return { ok: true };
}
const CHAT_WHY = { empty: '', long: `${CHAT_MAX}자까지 보낼 수 있어요`, bad: '보낼 수 없는 말이 있어요', info: '전화번호, 주소, 링크는 보낼 수 없어요', slow: '조금 천천히 보내요', closed: '지금은 채팅을 할 수 없어요', muted: '이번 판에는 채팅을 할 수 없어요', wait: '발표가 끝나면 채팅할 수 있어요', off: '선생님이 채팅을 꺼 두었어요', signal: '밤에는 버튼으로만 보낼 수 있어요' };
const NICK_TABS = [
  { id: 'animal', label: '동물', list: ['고래', '다람쥐', '토끼', '펭귄', '코끼리', '기린', '판다', '수달', '고양이', '강아지', '햄스터', '부엉이', '돌고래', '거북이', '사슴', '여우', '너구리', '코알라', '앵무새', '오리', '병아리', '사자', '호랑이', '곰'] },
  { id: 'fruit', label: '과일', list: ['사과', '딸기', '바나나', '포도', '복숭아', '수박', '참외', '귤', '오렌지', '레몬', '키위', '망고', '체리', '블루베리', '자두', '감', '배', '멜론', '파인애플', '석류', '앵두', '유자', '무화과', '라임'] },
  { id: 'nature', label: '자연', list: ['하늘', '바다', '구름', '별', '달', '햇살', '바람', '무지개', '노을', '이슬', '눈송이', '산', '숲', '나무', '꽃잎', '새싹', '단풍', '파도', '시냇물', '조약돌', '은하수', '오로라', '소나기', '호수'] },
];
const ALL_NICKS = new Set(NICK_TABS.flatMap((t) => t.list));
const makeName = (no, nick) => `${no}번 ${nick}`;
// 목록에 없는 별명이 들어와도 화면에는 번호만 보이게 한다
function safeName(p) {
  if (!p) return '?';
  if (p.bot) return String(p.name || '봇');
  const no = Number(p.no);
  const okNo = Number.isInteger(no) && no >= 1 && no <= MAX_NO;
  if (okNo && ALL_NICKS.has(p.nick)) return makeName(no, p.nick);
  return okNo ? `${no}번 친구` : '이름 없음';
}

// 인원별 기본 직업 수: 경찰은 6명 이상, 의사는 7명 이상일 때만 등장
// 기자는 반 전체(교실 TV) 게임에서 12명 이상일 때만 등장 (모둠 게임에는 없음)
const REPORTER_MIN = 12;
function defaultCounts(n, classMode = false) {
  return {
    mafia: n <= 7 ? 1 : n <= 15 ? 2 : 3,
    police: n < 6 ? 0 : n < 12 ? 1 : 2,
    doctor: n < 7 ? 0 : n < 12 ? 1 : 2,
    reporter: classMode && n >= REPORTER_MIN ? 1 : 0,
  };
}
function limitCounts(n, c, classMode = false) {
  const maxMafia = Math.max(1, Math.min(5, Math.floor((n - 1) / 2)));
  const out = {
    mafia: Math.max(1, Math.min(maxMafia, c.mafia | 0)),
    police: n < 6 ? 0 : Math.max(0, Math.min(2, c.police | 0)),
    doctor: n < 7 ? 0 : Math.max(0, Math.min(2, c.doctor | 0)),
    reporter: classMode && n >= REPORTER_MIN ? Math.max(0, Math.min(2, c.reporter | 0)) : 0,
  };
  // 특수 직업이 전체 인원을 넘지 않게
  const special = () => out.mafia + out.police + out.doctor + out.reporter;
  while (special() > n - 1 && (out.police || out.doctor || out.reporter)) {
    if (out.reporter) out.reporter--;
    else if (out.doctor >= out.police && out.doctor) out.doctor--; else out.police--;
  }
  out.citizen = n - special();
  return out;
}

// 단계별 시간(초)
const DUR = {
  roles: 25, night: 40, morning: 14, paper: 7, vote: 30, voteResult: 7,
  defense: 30, judgment: 15, verdict: 12,
};
const DISCUSS_MULT = { short: 0.7, normal: 1, long: 1.3 };
function discussSeconds(alive, len) {
  const base = Math.max(60, Math.min(150, 60 + 4 * alive));
  return Math.round(base * (DISCUSS_MULT[len] || 1) / 5) * 5;
}

// 초 → "1분 45초" / "2분" / "40초"
function fmtDur(sec) {
  const m = Math.floor(sec / 60), s = sec % 60;
  return m ? `${m}분${s ? ` ${s}초` : ''}` : `${s}초`;
}

const PHASE_LABEL = {
  lobby: '참가 대기', roles: '역할 확인', night: '밤', morning: '아침',
  day: '낮 토론', vote: '투표', voteResult: '투표 결과', defense: '최후 변론',
  judgment: '찬반 투표', verdict: '판결', end: '게임 끝',
};

// ---------- 유틸 ----------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const fmtTime = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
// 받침 여부에 따라 '은/는', '이/가'
const hasBatchim = (name) => { const c = String(name || '').trim().slice(-1).charCodeAt(0); return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 > 0; };
const eunNeun = (name) => (hasBatchim(name) ? '은' : '는');
const iGa = (name) => (hasBatchim(name) ? '이' : '가');
const randCode = () => String(Math.floor(10000 + Math.random() * 90000));
const qs = (k) => new URLSearchParams(location.search).get(k);

function remainMs(pub) {
  if (!pub || !pub.endsAt) return 0;
  if (pub.paused) return pub.remain || 0;
  return Math.max(0, pub.endsAt - Net.now());
}
function elapsedMs(pub) { return pub && pub.startedAt ? Net.now() - pub.startedAt : 0; }

// 아침·판결 발표 연출 도중에는 탈락 사실을 아직 숨긴다
const REVEAL_AT = { morning: 8500, verdict: 9000, paper: 13500 };
// 기자가 공개한 직업 (아침 신문 발표 전에는 숨김)
function shownExposed(pub, uid) {
  const p = pub && pub.players && pub.players[uid];
  if (!p || !p.exposed) return null;
  if (pub.phase === 'morning' && p.exposedDay === pub.day && elapsedMs(pub) < REVEAL_AT.paper) return null;
  return p.exposed;
}
function deathHidden(pub, uid) {
  if (!pub) return false;
  const el = elapsedMs(pub);
  if (pub.phase === 'morning' && pub.ann && pub.ann.killed === uid) return el < REVEAL_AT.morning;
  if (pub.phase === 'verdict' && pub.verdict && pub.verdict.executed && pub.accused === uid) return el < REVEAL_AT.verdict;
  return false;
}
function shownAlive(pub, uid) {
  const p = pub && pub.players && pub.players[uid];
  if (!p) return false;
  return p.alive || deathHidden(pub, uid);
}

// QR 코드 (qrcode-generator 라이브러리가 있으면 사용)
function qrSvg(text, px = 200) {
  if (typeof qrcode !== 'function') return '';
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  const c = px / (n + 4);
  let d = '';
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.isDark(r, k)) d += `M${(k + 2) * c},${(r + 2) * c}h${c}v${c}h-${c}z`;
  return `<svg viewBox="0 0 ${px} ${px}" width="100%" height="100%"><rect width="${px}" height="${px}" fill="#fff"/><path d="${d}" fill="#111"/></svg>`;
}
function joinUrl(code) {
  const base = location.href.replace(/[^/]*(\?.*)?$/, '');
  return `${base}play.html?room=${code}${Net.mode === 'demo' ? '&demo=1' : ''}`;
}

// ---------- 효과음 (Web Audio로 직접 합성) ----------
const Sfx = (() => {
  let ctx = null, master = null;
  let enabled = localStorage.getItem('mafia-sound') !== 'off';
  let volume = +(localStorage.getItem('mafia-volume') || 0.7);

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = enabled ? volume : 0;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  function tone(freq, start, dur, { type = 'sine', vol = 0.3, to = null, attack = 0.01 } = {}) {
    if (!ensure()) return;
    const t = ctx.currentTime + start;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }
  function noise(start, dur, { vol = 0.3, freq = 1000, q = 1, type = 'lowpass' } = {}) {
    if (!ensure()) return;
    const t = ctx.currentTime + start;
    const len = Math.ceil(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const s = ctx.createBufferSource();
    s.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(master);
    s.start(t);
  }
  const chord = (freqs, start, dur, opt) => freqs.forEach((f) => tone(f, start, dur, opt));

  const fx = {
    click() { tone(880, 0, 0.08, { type: 'triangle', vol: 0.15 }); },
    select() { tone(660, 0, 0.07, { type: 'triangle', vol: 0.18 }); tone(990, 0.05, 0.1, { type: 'triangle', vol: 0.15 }); },
    heartbeat() { tone(60, 0, 0.18, { vol: 0.6, to: 40 }); tone(55, 0.22, 0.2, { vol: 0.45, to: 38 }); },
    whoosh() { noise(0, 0.6, { vol: 0.25, freq: 800, type: 'bandpass', q: 0.7 }); },
    sting() { chord([196, 233, 277], 0, 1.4, { type: 'sawtooth', vol: 0.05 }); tone(98, 0, 1.5, { vol: 0.3, to: 70 }); },
    save() { [784, 988, 1175, 1568].forEach((f, i) => tone(f, i * 0.09, 0.6, { type: 'triangle', vol: 0.12 })); tone(2093, 0.4, 0.8, { vol: 0.06 }); },
    good() { [523.3, 659.3, 784].forEach((f, i) => tone(f, i * 0.12, 0.5, { type: 'triangle', vol: 0.16 })); },
    bad() { tone(330, 0, 0.35, { type: 'square', vol: 0.09 }); tone(262, 0.3, 0.6, { type: 'square', vol: 0.09 }); },
    fanfare() {
      const seq = [[523.3, 0], [659.3, 0.15], [784, 0.3], [1046.5, 0.5], [784, 0.75], [1046.5, 0.9]];
      seq.forEach(([f, t]) => { tone(f, t, 0.5, { type: 'sawtooth', vol: 0.06 }); tone(f, t, 0.5, { type: 'triangle', vol: 0.12 }); });
      chord([523.3, 659.3, 784, 1046.5], 1.1, 1.8, { type: 'triangle', vol: 0.08 });
    },
  };

  return {
    ...Object.fromEntries(Object.entries(fx).map(([k, f]) => [k, (...a) => { if (enabled && ensure()) f(...a); }])),
    unlock: ensure,
    get ctx() { return ctx; },
    get out() { return master; },
    get enabled() { return enabled; },
    setEnabled(v) { enabled = v; localStorage.setItem('mafia-sound', v ? 'on' : 'off'); if (master) master.gain.value = v ? volume : 0; },
    get volume() { return volume; },
    setVolume(v) { volume = v; localStorage.setItem('mafia-volume', v); if (master && enabled) master.gain.value = v; },
  };
})();
