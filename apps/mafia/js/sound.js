// 교실 TV의 배경음악과 효과음 (외부 음원 없이 Web Audio로 합성)
const Sound = (() => {
const NOTE = { C:0, 'C#':1, D:2, 'D#':3, E:4, F:5, 'F#':6, G:7, 'G#':8, A:9, 'A#':10, B:11 };
const hz = (s) => { const m = /^([A-G]#?)(\d)$/.exec(s); return 440 * 2 ** ((NOTE[m[1]] + 12 * (+m[2] + 1) - 69) / 12); };

// 잡음과 울림 재료는 한 번만 만들어 다시 쓴다
let bufs = null;
function buffers(ctx) {
  if (bufs && bufs.ctx === ctx) return bufs;
  const nLen = ctx.sampleRate * 4;
  const nBuf = ctx.createBuffer(1, nLen, ctx.sampleRate);
  const nd = nBuf.getChannelData(0);
  for (let i = 0; i < nLen; i++) nd[i] = Math.random() * 2 - 1;
  const irLen = Math.ceil(ctx.sampleRate * 3);
  const ir = ctx.createBuffer(2, irLen, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    let lp = 0;
    for (let i = 0; i < irLen; i++) { const x = i / irLen; lp += (Math.random() * 2 - 1 - lp) * (0.75 - 0.6 * x); d[i] = lp * (1 - x) ** 3; }
  }
  bufs = { ctx, nBuf, ir };
  return bufs;
}

function makeKit(ctx, out) {
  const { nBuf, ir } = buffers(ctx);
  const rev = ctx.createConvolver(); rev.buffer = ir;
  const revOut = ctx.createGain(); revOut.gain.value = 0.9;
  rev.connect(revOut).connect(out);

  function route(node, { wet = 0.2, pan = 0 }) {
    let n = node;
    if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; n.connect(p); n = p; }
    n.connect(out);
    if (wet) { const w = ctx.createGain(); w.gain.value = wet; n.connect(w).connect(rev); }
  }
  // hold: true면 끝까지 유지하다가 r초 동안 사라짐
  function env(g, t, d, { v = 0.2, a = 0.01, hold = false, r = 0.5 }) {
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + a);
    if (hold) { g.gain.setValueAtTime(v, Math.max(t + a, t + d - r)); g.gain.linearRampToValueAtTime(0, t + d); }
    else g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  }
  function tone(f, t, d, o = {}) {
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = o.type || 'sine';
    if (Array.isArray(f)) { osc.frequency.setValueAtTime(f[0][1], t); f.slice(1).forEach(([dt, x]) => osc.frequency.exponentialRampToValueAtTime(x, t + dt)); }
    else osc.frequency.setValueAtTime(f, t);
    if (o.det) osc.detune.value = o.det;
    if (o.vib) { const l = ctx.createOscillator(), lg = ctx.createGain(); l.frequency.value = o.vib[0]; lg.gain.value = o.vib[1]; l.connect(lg).connect(osc.detune); l.start(t); l.stop(t + d + 0.05); }
    env(g, t, d, o);
    let n = osc;
    if (o.lp) { const f2 = ctx.createBiquadFilter(); f2.type = 'lowpass'; f2.frequency.value = o.lp; n.connect(f2); n = f2; }
    n.connect(g); route(g, o);
    osc.start(t); osc.stop(t + d + 0.05);
  }
  function noise(t, d, o = {}) {
    const s = ctx.createBufferSource(); s.buffer = nBuf; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = o.type || 'lowpass'; f.Q.value = o.q || 0.7;
    const fr = o.f || 1000;
    if (Array.isArray(fr)) { f.frequency.setValueAtTime(fr[0][1], t); fr.slice(1).forEach(([dt, x]) => f.frequency.exponentialRampToValueAtTime(x, t + dt)); }
    else f.frequency.setValueAtTime(fr, t);
    const g = ctx.createGain(); env(g, t, d, o);
    s.connect(f).connect(g); route(g, o);
    s.start(t, Math.random() * 3); s.stop(t + d + 0.05);
  }
  // 오르골: 배음 두 개를 얹은 짧은 울림
  const box = (n, t, v = 0.09, pan = 0) => { const f = hz(n); tone(f, t, 2.2, { v, a: 0.004, wet: 0.7, pan }); tone(f * 3.01, t, 0.7, { v: v * 0.22, a: 0.002, wet: 0.5, pan }); };
  const pluck = (n, t, v = 0.14, pan = 0) => { const f = hz(n); tone(f, t, 0.38, { type: 'triangle', v, a: 0.004, wet: 0.25, pan }); tone(f * 2, t, 0.14, { v: v * 0.35, a: 0.002, wet: 0.2, pan }); noise(t, 0.025, { type: 'bandpass', f: 1800, v: v * 0.4, a: 0.001, wet: 0.1, pan }); };
  const pad = (ns, t, d, v = 0.03, lp = 900) => ns.forEach((n, i) => [-6, 6].forEach((c) => tone(hz(n), t, d, { type: 'sawtooth', v, a: 1.4, hold: true, r: 1.6, lp, det: c, wet: 0.4, pan: (i - 1) * 0.35 })));
  const piano = (n, t, v = 0.16, d = 3) => { const f = hz(n); [1, 2, 3, 4.02].forEach((k, i) => tone(f * k, t, d / (1 + i * 0.6), { v: v / (1 + i * 1.8), a: 0.005, wet: 0.5 })); };
  const bell = (f, t, v = 0.2, d = 4) => [[0.5, 0.6], [1, 1], [1.19, 0.5], [1.5, 0.35], [2, 0.5], [2.74, 0.25]].forEach(([k, a]) => tone(f * k, t, d / Math.sqrt(k), { v: v * a, a: 0.004, wet: 0.5 }));
  return { ctx, tone, noise, box, pluck, pad, piano, bell };
}

// ---------- 배경음악: len초짜리 한 도막을 계속 이어 붙인다 ----------
const BGM = {
  lobby: { len: 16, build(k, t) {
    const b = 16 / 24; // 3박자 8마디
    const bass = ['A2', 'E2', 'A2', 'E2', 'D2', 'A2', 'E2', 'A2'];
    const ch = [['C4', 'E4'], ['B3', 'G#4'], ['C4', 'E4'], ['B3', 'D4'], ['F4', 'A3'], ['C4', 'E4'], ['B3', 'G#3'], ['C4', 'E4']];
    const mel = ['A4', null, 'C5', 'B4', null, 'E4', 'C5', 'D5', 'E5', 'D5', null, 'B4', 'F5', 'E5', 'D5', 'C5', null, 'A4', 'B4', 'C5', 'G#4', 'A4', null, null];
    for (let m = 0; m < 8; m++) { k.pluck(bass[m], t + m * 3 * b, 0.2); [1, 2].forEach((x) => ch[m].forEach((n) => k.pluck(n, t + (m * 3 + x) * b, 0.06, 0.3))); }
    mel.forEach((n, i) => n && k.box(n, t + i * b, 0.07, -0.2));
  } },
  night: { len: 16, build(k, t) {
    for (let i = 0; i < 16; i++) {
      k.noise(t + i, 0.05, { type: 'bandpass', q: 6, f: i % 2 ? 1700 : 2300, v: 0.45, a: 0.001, wet: 0.45, pan: i % 2 ? 0.25 : -0.25 });
      if (i % 2 === 0) { k.tone([[0, 62], [0.2, 40]], t + i, 0.28, { v: 0.42, wet: 0 }); k.tone([[0, 56], [0.2, 38]], t + i + 0.28, 0.28, { v: 0.28, wet: 0 }); }
    }
    k.pad(['D3', 'D#3', 'A3'], t, 9.2, 0.02, 620);
    k.pad(['C#3', 'D3', 'G#3'], t + 8, 9.2, 0.02, 620);
    k.piano('D2', t, 0.2, 5); k.piano('G#4', t + 3.5, 0.06); k.piano('A4', t + 4.5, 0.06);
    k.piano('C#2', t + 8, 0.2, 5); k.piano('F4', t + 11.5, 0.06); k.piano('E4', t + 12.5, 0.06);
  } },
  day: { len: 20, build(k, t) {
    const b = 0.625;
    const bass = ['D2', 'A2', 'D3', 'A2', 'D2', 'A2', 'F2', 'C#2', 'G2', 'D3', 'A#2', 'D3', 'A2', 'E2', 'A2', 'C#3'];
    for (let r = 0; r < 2; r++) bass.forEach((n, i) => k.pluck(n, t + (r * 16 + i) * b, 0.17));
    [['F4', 1.5], ['A4', 2], ['G#4', 2.5], ['A4', 3], ['F4', 5.5], ['E4', 6], ['D4', 6.5], ['G4', 9.5], ['A#4', 10], ['A4', 10.5], ['G4', 11], ['E4', 13.5], ['C#4', 14], ['E4', 14.5],
     ['D5', 17.5], ['C#5', 18], ['D5', 18.5], ['A4', 19], ['F4', 21.5], ['G4', 22], ['G#4', 22.5], ['A#4', 25.5], ['A4', 26], ['G4', 26.5], ['E4', 27], ['A4', 29.5], ['C#4', 30]].forEach(([n, x], i) => k.pluck(n, t + x * b, 0.1, i % 2 ? 0.35 : -0.35));
    for (let i = 1; i < 32; i += 2) k.noise(t + i * b, 0.05, { type: 'highpass', f: 6000, v: 0.05, a: 0.001, wet: 0.1 });
  } },
  tense: { len: 16, build(k, t) {
    const roots = ['D2', 'D2', 'D#2', 'D#2', 'E2', 'E2', 'F2', 'C#2'];
    roots.forEach((n, m) => {
      for (let i = 0; i < 8; i++) k.tone(hz(n), t + m * 2 + i * 0.25, 0.22, { type: 'sawtooth', v: i % 4 === 0 ? 0.24 : 0.14, a: 0.008, lp: 420, wet: 0.1 });
      k.tone([[0, 90], [0.25, 42]], t + m * 2, 0.5, { v: 0.4, wet: 0.2 });
      k.noise(t + m * 2 + 1, 0.05, { type: 'bandpass', q: 5, f: 2200, v: 0.3, a: 0.001, wet: 0.4 });
    });
    [['A4', 0], ['A#4', 4], ['B4', 8], ['C5', 12]].forEach(([n, x]) => k.tone(hz(n), t + x, 4.3, { type: 'sawtooth', v: 0.022, a: 1.5, hold: true, r: 0.5, lp: 1800, vib: [5.5, 14], wet: 0.5 }));
  } },
};

// ---------- 효과음 ----------
const chirp = (k, t, a, b, d, v, pan) => { k.tone([[0, a], [d * 0.4, b], [d, a * 0.92]], t, d, { v, a: d * 0.2, hold: true, r: d * 0.4, wet: 0.25, pan }); };
const cuckoo = (k, t, v = 0.13) => { k.tone(784, t, 0.24, { type: 'triangle', v, a: 0.03, hold: true, r: 0.1, wet: 0.5, pan: 0.4 }); k.tone(622, t + 0.34, 0.42, { type: 'triangle', v, a: 0.03, hold: true, r: 0.2, wet: 0.5, pan: 0.4 }); };
// 북소리: sec초 동안 점점 커진다
function roll(k, t, sec) {
  const n = Math.round(sec / 0.06);
  for (let i = 0; i < n; i++) k.noise(t + i * 0.06, 0.09, { type: 'bandpass', q: 0.8, f: 260, v: 0.12 + 0.44 * (i / n), a: 0.002, wet: 0.15 });
}
// 판사봉: 단단한 나무끼리 부딪히는 맑은 소리 (높은 나무 울림 + 짧은 여운)
function gavel(k, t) {
  const hit = (x, s) => {
    k.noise(t + x, 0.008, { type: 'highpass', f: 3800, v: 0.3 * s, a: 0.0006, wet: 0.08 });
    [[890, 0.2, 0.5], [1420, 0.14, 0.32], [2380, 0.09, 0.2], [3650, 0.05, 0.1]].forEach(([f, d, v]) => k.tone([[0, f * 1.015], [0.015, f]], t + x, d, { v: v * s, a: 0.0008, wet: 0.2 }));
    k.tone(445, t + x, 0.09, { v: 0.16 * s, a: 0.001, wet: 0.1 });
  };
  hit(0, 1); hit(0.085, 0.12);
}

const FX = {
  clock: { len: 8, build(k, t) { [0, 2, 4].forEach((x) => k.bell(196, t + x, 0.2, 4)); } },
  birds: { len: 7, build(k, t) {
    [0.1, 0.35, 0.55, 2.4, 2.6, 4.6, 4.85, 5.05].forEach((x) => chirp(k, t + x, 3300, 4700, 0.11, 0.09, -0.5));
    [1.2, 3.5, 5.6].forEach((x) => { for (let i = 0; i < 9; i++) chirp(k, t + x + i * 0.075, 2700 + i * 60, 3300 + i * 60, 0.06, 0.06, 0.6); });
    [0.9, 3.1].forEach((x) => { chirp(k, t + x, 2100, 2900, 0.22, 0.07, 0.1); chirp(k, t + x + 0.27, 2600, 2200, 0.2, 0.07, 0.1); });
    cuckoo(k, t + 1.9); cuckoo(k, t + 4.0, 0.09);
  } },
  thunder: { len: 4.5, build(k, t) {
    k.noise(t, 0.12, { type: 'highpass', f: 900, v: 0.5, a: 0.002, wet: 0.6 });
    k.noise(t + 0.03, 3.6, { f: [[0, 700], [0.6, 260], [3.6, 70]], v: 0.95, a: 0.02, wet: 0.5 });
    [0.5, 0.95, 1.6, 2.2].forEach((x, i) => k.noise(t + x, 1.1, { f: 170, v: 0.6 - i * 0.12, a: 0.12, wet: 0.4, pan: i % 2 ? 0.4 : -0.4 }));
  } },
  heal: { len: 3, build(k, t) { ['C5', 'E5', 'G5', 'B5', 'E6'].forEach((n, i) => k.box(n, t + i * 0.11, 0.13, (i - 2) * 0.25)); k.pad(['C4', 'E4', 'G4'], t, 3, 0.012, 1600); } },
  news: { len: 3, build(k, t) {
    for (let i = 0; i < 13; i++) { const x = t + i * 0.1 + Math.random() * 0.025; k.noise(x, 0.035, { type: 'bandpass', q: 3, f: 2400 + Math.random() * 1200, v: 0.55, a: 0.001, wet: 0.12 }); k.tone(210, x, 0.04, { v: 0.12, a: 0.001, wet: 0.1 }); }
    k.tone(2093, t + 1.42, 1.1, { v: 0.14, a: 0.002, wet: 0.35 });
    [1.95, 2.05].forEach((x) => k.noise(t + x, 0.05, { type: 'highpass', f: 2600, v: 0.5, a: 0.001, wet: 0.2 }));
  } },
  vote: { len: 3.5, build(k, t) { k.bell(392, t, 0.16, 2.6); k.bell(523, t + 0.5, 0.16, 2.8); } },
  gavel: { len: 1.6, build(k, t) { [0, 0.42].forEach((x) => gavel(k, t + x)); } },
  roll: { len: 2, build(k, t, sec = 2) { roll(k, t, sec); } },
  tick: { len: 1, build(k, t) { k.noise(t, 0.05, { type: 'bandpass', q: 6, f: 2300, v: 0.8, a: 0.001, wet: 0.3 }); k.noise(t + 0.5, 0.05, { type: 'bandpass', q: 6, f: 1600, v: 0.6, a: 0.001, wet: 0.3 }); } },
  winCity: { len: 5, build(k, t) {
    [['G4', 0], ['C5', 0.18], ['E5', 0.36], ['G5', 0.54], ['E5', 0.86], ['G5', 1.04], ['C6', 1.22]].forEach(([n, x]) => { k.tone(hz(n), t + x, 0.5, { type: 'sawtooth', v: 0.09, a: 0.015, lp: 3200, wet: 0.35 }); k.tone(hz(n), t + x, 0.5, { type: 'triangle', v: 0.14, a: 0.01, wet: 0.3 }); });
    ['C4', 'E4', 'G4', 'C5'].forEach((n) => k.tone(hz(n), t + 1.22, 2.6, { type: 'sawtooth', v: 0.045, a: 0.04, lp: 2400, wet: 0.4 }));
    bird(k, t + 2);
  } },
  winMafia: { len: 6, build(k, t) {
    [['D4', 0], ['C#4', 0.6], ['C4', 1.2], ['A3', 1.8]].forEach(([n, x]) => k.piano(n, t + x, 0.2, 2.6));
    k.pad(['D3', 'F3', 'G#3'], t + 1.8, 4.1, 0.03, 700);
    k.tone(hz('D1') * 2, t + 2.4, 3.2, { type: 'sawtooth', v: 0.22, a: 0.02, lp: 240, wet: 0.3 });
    k.bell(147, t + 2.4, 0.18, 3.4);
  } },
};
function bird(k, t) { [0, 0.2, 0.4].forEach((x) => chirp(k, t + x, 3300, 4600, 0.1, 0.05, 0.4)); }

// ---------- 재생 ----------
const BGM_VOL = { lobby: 1.2, night: 0.8, day: 0.75, tense: 0.75 };
const FX_VOL = { birds: 2.2, tick: 2.4, heal: 1.6, winCity: 1.6, gavel: 1.3, roll: 2.6 };
let lim = null, cur = null, shots = [];

function ready() {
  const ctx = Sfx.ctx;
  if (!ctx || ctx.state !== 'running' || !Sfx.enabled) return null;
  if (!lim) {
    lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -4; lim.ratio.value = 12; lim.attack.value = 0.002; lim.release.value = 0.15;
    lim.connect(Sfx.out);
  }
  return ctx;
}
function bus(ctx, v) { const g = ctx.createGain(); g.gain.value = v; g.connect(lim); return g; }
function fadeOut(g, sec) {
  const now = g.context.currentTime;
  g.gain.cancelScheduledValues(now);
  g.gain.setValueAtTime(g.gain.value, now);
  g.gain.linearRampToValueAtTime(0, now + sec);
  setTimeout(() => g.disconnect(), sec * 1000 + 200);
}
// 배경음악 바꾸기 (같은 곡이면 그대로 이어짐, null이면 끔). quiet: 말소리가 잘 들리게 작게
function bgm(id, quiet = false) {
  const vol = id ? BGM_VOL[id] * (quiet ? 0.45 : 1) : 0;
  if (cur && cur.id === id) {
    if (cur.vol !== vol) { cur.vol = vol; cur.g.gain.setTargetAtTime(vol, cur.g.context.currentTime, 0.5); }
    return;
  }
  if (cur) { clearInterval(cur.timer); fadeOut(cur.g, 1.2); cur = null; }
  const ctx = id && ready();
  if (!ctx) return;
  const g = bus(ctx, vol), k = makeKit(ctx, g), B = BGM[id];
  let next = ctx.currentTime + 0.1;
  const run = () => { while (next < ctx.currentTime + 3) { B.build(k, next); next += B.len; } };
  run();
  cur = { id, g, vol, timer: setInterval(run, 700) };
}
function play(name, arg) {
  const ctx = ready();
  if (!ctx) return;
  const g = bus(ctx, FX_VOL[name] || 1);
  FX[name].build(makeKit(ctx, g), ctx.currentTime + 0.03, arg);
  const s = { g };
  shots.push(s);
  s.timer = setTimeout(() => { g.disconnect(); shots = shots.filter((x) => x !== s); }, ((arg || FX[name].len) + 3) * 1000);
}
function stopFx(sec = 0.5) {
  shots.forEach((s) => { clearTimeout(s.timer); fadeOut(s.g, sec); });
  shots = [];
}
return { bgm, play, stopFx, get now() { return cur && cur.id; } };
})();