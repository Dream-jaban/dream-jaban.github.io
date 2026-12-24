// 화면과 상관없는 부분: 날짜, 계획을 주소에 담고 푸는 일, 두 기기의 기록 합치기, QR 만들기
(function (root) {
  'use strict';

  // ---------- 날짜 (2026-01-01을 0으로 세는 날짜 번호) ----------
  const DAY = 86400000, BASE = Date.UTC(2026, 0, 1);
  const dayOf = (y, m, d) => Math.round((Date.UTC(y, m - 1, d) - BASE) / DAY);
  const fromISO = s => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s || ''); return m ? dayOf(+m[1], +m[2], +m[3]) : null; };
  const toDate = n => new Date(BASE + n * DAY);
  const toISO = n => toDate(n).toISOString().slice(0, 10);
  const monday = n => n - (toDate(n).getUTCDay() + 6) % 7;
  const today = (d = new Date()) => dayOf(d.getFullYear(), d.getMonth() + 1, d.getDate());

  // ---------- 비트 쓰기/읽기 ----------
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  function Writer() { this.b = []; }
  Writer.prototype.n = function (v, len) { for (let i = len - 1; i >= 0; i--) this.b.push(Math.floor(v / Math.pow(2, i)) % 2); };
  // 한글 한 글자는 16비트, 영문과 숫자는 8비트
  Writer.prototype.s = function (t, max) {
    t = String(t || '').slice(0, max); this.n(t.length, 7);
    for (let i = 0; i < t.length; i++) {
      const c = t.charCodeAt(i);
      if (c < 128) { this.n(0, 1); this.n(c, 7); }
      else if (c >= 0xAC00 && c <= 0xD7A3) { this.n(2, 2); this.n(c - 0xAC00, 14); }
      else { this.n(3, 2); this.n(c, 16); }
    }
  };
  function Reader(bits) { this.b = bits; this.p = 0; }
  Reader.prototype.n = function (len) {
    if (this.p + len > this.b.length) throw new Error('short');
    let v = 0; while (len--) v = v * 2 + this.b[this.p++]; return v;
  };
  Reader.prototype.s = function () {
    let l = this.n(7), t = '';
    while (l--) t += String.fromCharCode(!this.n(1) ? this.n(7) : !this.n(1) ? 0xAC00 + this.n(14) : this.n(16));
    return t;
  };
  const crc = bits => { let c = 0xFFFF; for (const b of bits) { const x = (c >> 15) ^ b; c = (c << 1) & 0xFFFF; if (x) c ^= 0x1021; } return c; };

  const MAX = { nick: 8, what: 24, act: 28, when: 16, hard: 30, note: 40, days: 100, goals: 3, label: 12, blocks: 24 };

  // 하루 계획표에서 바로 고르는 일 [이름, 색]. QR에는 순서 번호로 들어가므로 순서를 바꾸지 말고 뒤에만 더한다(32개까지).
  const PRESET = [['잠자기', 0], ['아침 먹기', 1], ['점심 먹기', 1], ['저녁 먹기', 1], ['씻기', 5], ['공부하기', 3], ['숙제하기', 3], ['책 읽기', 6], ['운동하기', 2], ['학원 가기', 4], ['놀기', 2], ['친구랑 놀기', 2], ['TV 보기', 7], ['게임하기', 7], ['쉬기', 7], ['집안일 돕기', 5]];
  const emptyDay = () => ({ k: 0, b: [] }); // k: 0 원형, 1 표 / b: [{s 시작칸, n 칸수, t 이름, c 색}]
  // 계획표에 한 칸 넣기. 겹치는 시간은 새것으로 바뀐다. drop은 지우고 넣을 칸의 번호, add가 없으면 지우기만 한다.
  function paint(b, add, drop) {
    const cell = new Array(48).fill(null), out = [];
    b.forEach((k, i) => { if (i !== drop) for (let j = 0; j < k.n; j++) cell[(k.s + j) % 48] = k; });
    if (add) for (let j = 0; j < add.n; j++) cell[(add.s + j) % 48] = add;
    let st = cell.findIndex((x, i) => x !== cell[(i + 47) % 48]); if (st < 0) st = add && cell[0] === add ? add.s : cell[0] ? cell[0].s : 0;
    for (let i = 0; i < 48;) { const x = cell[(st + i) % 48]; let n = 1; while (i + n < 48 && cell[(st + i + n) % 48] === x) n++; if (x) out.push({ s: (st + i) % 48, n, t: x.t, c: x.c }); i += n; }
    return out.sort((p, q) => p.s - q.s);
  }

  // ---------- 계획 + 기록 → 글자 ----------
  // plan = {id, ts, dev, nick, start, end, hard, next, goals:[{id,freq,what,act,when}], marks:{goalId:{day:1|2|3}}, notes:{monday:text}}
  function pack(p) {
    const w = new Writer();
    w.n(2, 4); w.n(p.id, 24); w.n(p.ts, 32); w.n(p.dev, 16);
    w.n(p.start, 14); w.n(p.end - p.start, 7);
    w.s(p.nick, MAX.nick); w.s(p.hard, MAX.hard);
    w.n(p.next, 6); w.n(p.goals.length, 2);
    let last = 0;
    for (const g of p.goals) for (const d in p.marks[g.id] || {}) if (+d >= p.start && +d <= p.end) last = Math.max(last, +d - p.start + 1);
    w.n(last, 7);
    for (const g of p.goals) {
      w.n(g.id, 6); w.n(g.freq, 3); w.s(g.what, MAX.what); w.s(g.act, MAX.act); w.s(g.when, MAX.when);
      const m = p.marks[g.id] || {};
      for (let i = 0; i < last; i++) w.n(m[p.start + i] || 0, 2);
    }
    const m0 = monday(p.start);
    const ns = Object.keys(p.notes).filter(k => p.notes[k] && k >= m0 && k <= p.end);
    w.n(ns.length, 4);
    for (const k of ns) { w.n((k - m0) / 7, 4); w.s(p.notes[k], MAX.note); }
    const day = p.day || emptyDay(), bs = day.b.slice(0, MAX.blocks);
    w.n(day.k, 1); w.n(bs.length, 5);
    for (const k of bs) {
      w.n(k.s, 6); w.n(k.n - 1, 6); w.n(k.c, 3);
      const i = PRESET.findIndex(x => x[0] === k.t); w.n(i < 0 ? 0 : 1, 1); if (i < 0) w.s(k.t, MAX.label); else w.n(i, 5);
    }
    w.n(crc(w.b), 16);
    while (w.b.length % 6) w.b.push(0);
    let out = '';
    for (let i = 0; i < w.b.length; i += 6) { let v = 0; for (let j = 0; j < 6; j++) v = v * 2 + w.b[i + j]; out += B64[v]; }
    return out;
  }
  function unpack(t) {
    try {
      const bits = [];
      for (const ch of t) { const v = B64.indexOf(ch); if (v < 0) return null; for (let j = 5; j >= 0; j--) bits.push((v >> j) & 1); }
      const r = new Reader(bits);
      if (r.n(4) !== 2) return null;
      const p = { id: r.n(24), ts: r.n(32), dev: r.n(16), goals: [], marks: {}, notes: {} };
      p.start = r.n(14); p.end = p.start + r.n(7); p.nick = r.s(); p.hard = r.s(); p.next = r.n(6);
      const n = r.n(2), last = r.n(7);
      for (let i = 0; i < n; i++) {
        const g = { id: r.n(6), freq: r.n(3), what: r.s(), act: r.s(), when: r.s() }, m = p.marks[g.id] = {};
        for (let d = 0; d < last; d++) { const v = r.n(2); if (v) m[p.start + d] = v; }
        p.goals.push(g);
      }
      const m0 = monday(p.start);
      for (let c = r.n(4); c--;) { const k = m0 + r.n(4) * 7; p.notes[k] = r.s(); }
      p.day = { k: r.n(1), b: [] };
      for (let c = r.n(5); c--;) { const k = { s: r.n(6), n: r.n(6) + 1, c: r.n(3) }; k.t = r.n(1) ? PRESET[r.n(5)][0] : r.s(); p.day.b.push(k); }
      const at = r.p;
      if (r.n(16) !== crc(bits.slice(0, at)) || !n) return null;
      return p;
    } catch (e) { return null; }
  }

  // ---------- 두 기기의 기록 합치기 ----------
  // known: 기기마다 어디까지 받았는지. 이미 받은 QR을 다시 열어도 기록이 되돌아가지 않는다.
  // 같은 날을 양쪽에서 다르게 눌렀으면 나중에 저장한 쪽을 따른다.
  function merge(local, inc) {
    const known = local.known || {};
    if ((known[inc.dev] || 0) >= inc.ts) return { plan: local, changed: false };
    const incNew = inc.ts > local.ts, a = incNew ? inc : local, b = incNew ? local : inc;
    const out = Object.assign({}, local, {
      nick: a.nick, hard: a.hard, start: a.start, end: a.end, next: Math.max(a.next, b.next),
      goals: a.goals.map(g => Object.assign({}, g)), marks: {}, notes: Object.assign({}, b.notes, a.notes),
      day: a.day || b.day || emptyDay(),
      ts: Math.max(a.ts, b.ts), known: Object.assign({}, known, { [inc.dev]: inc.ts })
    });
    for (const g of a.goals) out.marks[g.id] = Object.assign({}, b.marks[g.id], a.marks[g.id]);
    return { plan: out, changed: true };
  }

  // ---------- QR (바이트 모드) ----------
  const ECW = {
    L: [0,7,10,15,20,26,18,20,24,30,18,20,24,26,30,22,24,28,30,28,28,28,28,30,30,26,28,30,30,30,30,30,30,30,30,30,30,30,30,30,30],
    M: [0,10,16,26,18,24,16,18,22,22,26,30,22,22,24,24,28,28,26,26,26,26,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28]
  };
  const BLK = {
    L: [0,1,1,1,1,1,2,2,2,2,4,4,4,4,4,6,6,6,6,7,8,8,9,9,10,12,12,12,13,14,15,16,17,18,19,19,20,21,22,24,25],
    M: [0,1,1,1,2,2,4,4,4,5,5,5,8,9,9,10,10,11,13,14,16,17,17,18,20,21,23,25,26,28,29,31,33,35,37,38,40,43,45,47,49]
  };
  const EXP = [], LOG = [];
  for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11D; }
  const mul = (a, b) => a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0;
  const rawBits = v => { let r = (16 * v + 128) * v + 64; if (v > 1) { const n = Math.floor(v / 7) + 2; r -= (25 * n - 10) * n - 55; if (v > 6) r -= 36; } return r; };
  const cap = (v, e) => Math.floor(rawBits(v) / 8) - ECW[e][v] * BLK[e][v];
  function ecc(data, len) {
    let g = [1];
    for (let i = 0; i < len; i++) { const n = g.concat(0); for (let j = 0; j < g.length; j++) n[j + 1] ^= mul(g[j], EXP[i]); g = n; }
    const r = new Array(len).fill(0);
    for (const d of data) { const f = d ^ r.shift(); r.push(0); if (f) for (let j = 0; j < len; j++) r[j] ^= mul(g[j + 1], f); }
    return r;
  }
  function qr(text) { // 23단계는 읽지 못하는 판독기(jsQR)가 있어 24단계로 넘긴다
    const bytes = Array.from(new TextEncoder().encode(text));
    const pick = e => { for (let v = 1; v <= 40; v++) if (v !== 23 && 4 + (v < 10 ? 8 : 16) + bytes.length * 8 <= cap(v, e) * 8) return v; return 99; };
    let e = 'M', v = pick('M'); if (v > 14) { e = 'L'; v = pick('L'); }
    if (v > 40) throw new Error('too long');
    const w = new Writer(); w.n(4, 4); w.n(bytes.length, v < 10 ? 8 : 16); bytes.forEach(b => w.n(b, 8));
    const total = cap(v, e) * 8; w.n(0, Math.min(4, total - w.b.length)); while (w.b.length % 8) w.b.push(0);
    for (let p = 0xEC; w.b.length < total; p ^= 0xEC ^ 0x11) w.n(p, 8);
    const data = []; for (let i = 0; i < w.b.length; i += 8) data.push(parseInt(w.b.slice(i, i + 8).join(''), 2));
    const nb = BLK[e][v], el = ECW[e][v], raw = Math.floor(rawBits(v) / 8), nShort = nb - raw % nb, sl = Math.floor(raw / nb) - el;
    const D = [], E = []; for (let i = 0, k = 0; i < nb; i++) { const l = sl + (i < nShort ? 0 : 1), d = data.slice(k, k + l); k += l; D.push(d); E.push(ecc(d, el)); }
    const all = [];
    for (let i = 0; i <= sl; i++) for (const d of D) if (i < d.length) all.push(d[i]);
    for (let i = 0; i < el; i++) for (const x of E) all.push(x[i]);

    const N = v * 4 + 17, M = Array.from({ length: N }, () => new Array(N).fill(0)), F = M.map(r => r.slice());
    const set = (x, y, b) => { if (x >= 0 && y >= 0 && x < N && y < N) { M[y][x] = b ? 1 : 0; F[y][x] = 1; } };
    for (let i = 0; i < N; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    for (const [cx, cy] of [[3, 3], [N - 4, 3], [3, N - 4]]) for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) { const d = Math.max(Math.abs(x), Math.abs(y)); set(cx + x, cy + y, d !== 2 && d !== 4); }
    if (v > 1) {
      const n = Math.floor(v / 7) + 2, st = v === 32 ? 26 : Math.ceil((N - 13) / (n * 2 - 2)) * 2, pos = [6];
      for (let p = N - 7; pos.length < n; p -= st) pos.splice(1, 0, p);
      pos.forEach((cy, i) => pos.forEach((cx, j) => {
        if ((!i && !j) || (!i && j === n - 1) || (i === n - 1 && !j)) return;
        for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) set(cx + x, cy + y, Math.max(Math.abs(x), Math.abs(y)) !== 1);
      }));
    }
    if (v > 6) { let r = v; for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >> 11) * 0x1F25); const b = v << 12 | r; for (let i = 0; i < 18; i++) { const q = N - 11 + i % 3, t = Math.floor(i / 3); set(q, t, b >> i & 1); set(t, q, b >> i & 1); } }
    const format = m => {
      const d = (e === 'L' ? 1 : 0) << 3 | m; let r = d; for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >> 9) * 0x537);
      const b = (d << 10 | r) ^ 0x5412, g = i => b >> i & 1;
      for (let i = 0; i <= 5; i++) set(8, i, g(i)); set(8, 7, g(6)); set(8, 8, g(7)); set(7, 8, g(8));
      for (let i = 9; i < 15; i++) set(14 - i, 8, g(i));
      for (let i = 0; i < 8; i++) set(N - 1 - i, 8, g(i));
      for (let i = 8; i < 15; i++) set(8, N - 15 + i, g(i));
      set(8, N - 8, 1);
    };
    format(0);
    let k = 0;
    for (let r = N - 1; r >= 1; r -= 2) { if (r === 6) r = 5; for (let i = 0; i < N; i++) for (let j = 0; j < 2; j++) { const x = r - j, y = (r + 1) & 2 ? i : N - 1 - i; if (!F[y][x] && k < all.length * 8) { M[y][x] = all[k >> 3] >> (7 - (k & 7)) & 1; k++; } } }
    const MASK = [(x, y) => (x + y) % 2, (x, y) => y % 2, x => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => x * y % 2 + x * y % 3, (x, y) => (x * y % 2 + x * y % 3) % 2, (x, y) => ((x + y) % 2 + x * y % 3) % 2];
    const flip = m => { for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (!F[y][x] && !MASK[m](x, y)) M[y][x] ^= 1; };
    const score = () => {
      let s = 0, dark = 0;
      for (let t = 0; t < 2; t++) for (let i = 0; i < N; i++) {
        let run = 0, prev = -1, line = '';
        for (let j = 0; j < N; j++) { const c = t ? M[j][i] : M[i][j]; line += c; if (c === prev) { run++; if (run === 5) s += 3; else if (run > 5) s++; } else { prev = c; run = 1; } }
        for (const pat of ['10111010000', '00001011101']) for (let q = line.indexOf(pat); q >= 0; q = line.indexOf(pat, q + 1)) s += 40;
      }
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { dark += M[y][x]; if (x && y && M[y][x] === M[y - 1][x] && M[y][x] === M[y][x - 1] && M[y][x] === M[y - 1][x - 1]) s += 3; }
      return s + Math.floor(Math.abs(dark * 20 - N * N * 10) / (N * N)) * 10;
    };
    let best = 0, bs = Infinity;
    for (let m = 0; m < 8; m++) { flip(m); format(m); const s = score(); if (s < bs) { bs = s; best = m; } flip(m); }
    flip(best); format(best);
    return { size: N, version: v, level: e, get: (x, y) => M[y][x] === 1 };
  }

  const api = { dayOf, fromISO, toISO, toDate, monday, today, pack, unpack, merge, qr, paint, emptyDay, PRESET, MAX };
  if (typeof module !== 'undefined') module.exports = api; else root.Core = api;
})(this);
