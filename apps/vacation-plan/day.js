'use strict';
// 하루 계획표: 원형과 표 그림, 시간 고르기. 하루를 30분씩 48칸으로 센다(0은 밤 12시).
const Day = (() => {
  const COLOR = ['#bcd7f5', '#ffe392', '#c9e7bd', '#ffc9bd', '#dccbf2', '#bfe8e6', '#ffd3a6', '#e3e7ee'];
  const INK = '#1f2a44', RED = '#cf3a2b';
  const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const time = s => { s = (s % 48 + 48) % 48; const h = Math.floor(s / 2), m = s % 2 ? ' 30분' : ''; return (h === 0 ? '밤 12시' : h === 12 ? '낮 12시' : (h < 12 ? '오전 ' : '오후 ') + (h > 12 ? h - 12 : h) + '시') + m; };
  const clock = s => { s %= 48; const h = Math.floor(s / 2); return (h === 0 ? '밤 ' : h === 12 ? '낮 ' : h < 12 ? '오전 ' : '오후 ') + (h % 12 || 12) + (s % 2 ? ':30' : ':00'); };
  const span = n => [n >= 2 ? Math.floor(n / 2) + '시간' : '', n % 2 ? '30분' : ''].filter(Boolean).join(' ');
  const units = t => [...t].reduce((n, c) => n + (c.charCodeAt(0) > 255 ? 1 : c === ' ' ? .35 : .62), 0);
  const pt = (s, r) => { const a = (s * 7.5 - 90) * Math.PI / 180; return [r * Math.cos(a), r * Math.sin(a)].map(v => v.toFixed(1)).join(' '); };
  const pie = (s, n, r) => n >= 48 ? `M0 ${-r}A${r} ${r} 0 1 1 -.1 ${-r}Z` : `M0 0L${pt(s, r)}A${r} ${r} 0 ${n > 24 ? 1 : 0} 1 ${pt(s + n, r)}Z`;
  function wrap(t, max) { const out = []; for (const w of t.split(' ')) { const l = out[out.length - 1]; if (l != null && units(l + ' ' + w) <= max) out[out.length - 1] = l + ' ' + w; else out.push(w); } return out; }

  function wheel(b, o) {
    let g = '';
    for (let i = 0; i < 32; i++) g += `<ellipse cx="0" cy="-226" rx="21" ry="21" fill="${i % 2 ? '#a7c7ea' : '#c9def4'}" transform="rotate(${i * 11.25})"/>`;
    g += `<circle r="224" fill="${INK}"/><circle r="196" fill="#fff"/>`;
    for (let h = 0; h < 24; h++) { const [x, y] = pt(h * 2, 210).split(' '); g += `<text x="${x}" y="${y}" dy=".36em" text-anchor="middle" font-size="16" font-weight="700" fill="#fff">${h % 12 || 12}</text><path d="M${pt(h * 2, 196)}L${pt(h * 2, h % 6 ? 189 : 182)}" stroke="#a9b4c6"/>`; }
    for (const k of b) g += `<path d="${pie(k.s, k.n, 196)}" fill="${COLOR[k.c]}" stroke="#fff" stroke-width="2"/>`;
    for (const k of b) {
      const mid = k.s + k.n / 2, u = units(k.t);
      if (k.n >= 6) { // 넓은 칸은 가로로, 좁은 칸은 바늘 방향으로 쓴다
        const w = Math.min(160, 220 * Math.sin(Math.min(90, k.n * 3.75) * Math.PI / 180)), ls = wrap(k.t, w / 20), sz = Math.min(20, w / Math.max(...ls.map(units)));
        const [x, y] = k.n >= 48 ? [0, -60] : pt(mid, 122).split(' ').map(Number);
        ls.forEach((l, i) => g += `<text x="${x}" y="${y + (i - (ls.length - 1) / 2) * sz * 1.2}" dy=".36em" text-anchor="middle" font-size="${sz.toFixed(1)}" font-weight="700" fill="${INK}">${esc(l)}</text>`);
      } else {
        const sz = Math.min(18, 132 / u, k.n * 14), a = mid * 7.5 - 90, m = mid % 48;
        g += `<text transform="rotate(${a}) translate(120 0)${m > 24 ? ' rotate(180)' : ''}" dy=".36em" text-anchor="middle" font-size="${sz.toFixed(1)}" font-weight="700" fill="${INK}">${esc(k.t)}</text>`;
      }
    }
    if (o.sel) g += `<path d="${pie(o.sel.s, o.sel.n, 194)}" fill="${RED}" fill-opacity="${o.edit ? 0 : .13}" stroke="${RED}" stroke-width="4" stroke-linejoin="round"/>`;
    if (o.now != null) g += `<path d="M0 0L${pt(o.now, 184)}" stroke="${RED}" stroke-width="5" stroke-linecap="round"/>`;
    return `<svg viewBox="-250 -250 500 500" role="img" aria-label="원형 하루 계획표">${g}<circle r="9" fill="${INK}"/></svg>`;
  }

  const TOP = 36, ROW = 20, LEFT = 38, COL = 206, STEP = 256;
  const parts = k => { const out = []; let s = k.s, n = k.n; while (n > 0) { const m = Math.min(n, 24 - s % 24); out.push([s % 48, m]); s += m; n -= m; } return out; };
  const rect = (s, n) => `x="${Math.floor(s / 24) * STEP + LEFT}" y="${TOP + s % 24 * ROW}" width="${COL}" height="${n * ROW}"`;
  function table(b, o) {
    let g = '';
    for (let c = 0; c < 2; c++) {
      const x = c * STEP;
      g += `<text x="${x + LEFT + COL / 2}" y="22" text-anchor="middle" font-size="17" font-weight="700" fill="${INK}">${c ? '오후' : '오전'}</text><rect x="${x + LEFT}" y="${TOP}" width="${COL}" height="${ROW * 24}" fill="#fff"/>`;
      for (let i = 0; i <= 24; i++) g += `<path d="M${x + (i % 2 ? LEFT : LEFT - 6)} ${TOP + i * ROW}H${x + LEFT + COL}" stroke="${i % 2 ? '#e2e8f1' : '#b5bfd0'}"/>${i < 24 && i % 2 === 0 ? `<text x="${x + LEFT - 10}" y="${TOP + i * ROW}" dy="${i ? '.36em' : '.8em'}" text-anchor="end" font-size="15" fill="#56617a">${i / 2 || 12}</text>` : ''}`;
    }
    for (const k of b) for (const [s, n] of parts(k)) {
      const sz = Math.min(16, 186 / units(k.t));
      g += `<rect ${rect(s, n)} fill="${COLOR[k.c]}" stroke="#fff" stroke-width="2"/><text x="${Math.floor(s / 24) * STEP + LEFT + 12}" y="${TOP + (s % 24 + n / 2) * ROW}" dy=".36em" font-size="${sz.toFixed(1)}" font-weight="700" fill="${INK}">${esc(k.t)}</text>`;
    }
    if (o.sel) for (const [s, n] of parts(o.sel)) g += `<rect ${rect(s, n)} fill="${RED}" fill-opacity="${o.edit ? 0 : .13}" stroke="${RED}" stroke-width="3"/>`;
    if (o.now != null) { const x = Math.floor(o.now / 24) * STEP + LEFT, y = TOP + o.now % 24 * ROW; g += `<path d="M${x - 4} ${y}h${COL + 8}" stroke="${RED}" stroke-width="3"/>`; }
    return `<svg viewBox="0 0 500 ${TOP + ROW * 24 + 8}" role="img" aria-label="하루 시간표">${g}</svg>`;
  }
  const svg = (day, o) => (day.k ? table : wheel)(day.b, o || {});

  // 손가락이나 마우스로 시간 고르기. onPick(범위, 끌었는지, 끝났는지)
  function drag(box, kind, onPick) {
    let a = null, last = 0, total = 0, moved = false;
    const at = (e, strict) => {
      const v = box.querySelector('svg'), r = v.getBoundingClientRect(), vb = v.viewBox.baseVal;
      const x = vb.x + (e.clientX - r.left) / r.width * vb.width, y = vb.y + (e.clientY - r.top) / r.height * vb.height;
      if (kind()) { if (strict && (y < TOP || y > TOP + ROW * 24)) return null; return (x > STEP - 4 ? 24 : 0) + Math.max(0, Math.min(23, Math.floor((y - TOP) / ROW))); }
      const d = Math.hypot(x, y); if (strict && (d > 224 || d < 12)) return null;
      return Math.floor(((Math.atan2(y, x) * 180 / Math.PI + 450) % 360) / 7.5) % 48;
    };
    const range = () => total >= 0 ? { s: a, n: Math.min(48, total + 1) } : { s: ((a + total) % 48 + 48) % 48, n: Math.min(48, 1 - total) };
    box.onpointerdown = e => { const s = at(e, true); if (s == null || e.button) return; e.preventDefault(); a = last = s; total = 0; moved = false; try { box.setPointerCapture(e.pointerId); } catch (_) {} };
    box.onpointermove = e => {
      if (a == null) return; const s = at(e); if (s === last) return;
      if (kind()) total = s - a; else total = Math.max(-47, Math.min(47, total + ((s - last + 72) % 48) - 24));
      last = s; moved = true; onPick(range(), true, false);
    };
    box.onpointerup = () => { if (a == null) return; const r = range(); a = null; onPick(r, moved, true); };
    box.onpointercancel = () => { a = null; };
  }
  return { COLOR, time, clock, span, units, svg, drag };
})();
