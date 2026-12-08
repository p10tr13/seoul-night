// Palace roofs at night: pixel-art backdrop generator.
// Drawn after a photo: the curves below are in the photo's 2000x1333 coordinates.
// Paints a 640x360 indexed pixel buffer, vectorizes it into merged SVG paths,
// and adds a few CSS-animated overlays. Deterministic (hash-based randomness).
// Usage: node gen-scene-palace.mjs  ->  scene.ts, scene.svg, scene-b.svg (second animation state, preview only)
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const W = 640, H = 360;
const LIMIT = 120000;

// ---------- helpers
function hash(a, b = 0, c = 0) {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1274126177) ^ 0x9e3779b9;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rgb = (h) => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const toHex = (r, g, b) => '#' + [r, g, b].map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('');
function mix(a, b, t) { const A = rgb(a), B = rgb(b); return toHex(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t); }
const shortHex = (h) => (h[1] === h[2] && h[3] === h[4] && h[5] === h[6] ? '#' + h[1] + h[3] + h[5] : h);

const pal = [], pmap = new Map();
function C(hex) { let i = pmap.get(hex); if (i === undefined) { i = pal.length; pal.push(hex); pmap.set(hex, i); } return i; }
const buf = new Int16Array(W * H);
const skyMask = new Uint8Array(W * H), painting = { sky: true };
function P(x, y, c) { x = Math.floor(x); y = Math.floor(y); if (x < 0 || y < 0 || x >= W || y >= H) return; buf[y * W + x] = C(c); skyMask[y * W + x] = painting.sky ? 1 : 0; }
function rect(x, y, w, h, c) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) P(x + i, y + j, c); }

// ---------- vectorizer: per colour (big areas first), row runs that may bridge over
// pixels painted later, merged vertically into rects; 1px-high runs become strokes.
function vectorize(get, x0, y0, x1, y1) {
  const cnt = new Map();
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const v = get(x, y); if (v >= 0) cnt.set(v, (cnt.get(v) || 0) + 1); }
  const order = [...cnt.keys()].sort((a, b) => cnt.get(b) - cnt.get(a) || a - b);
  const rank = new Int32Array(pal.length).fill(-1);
  order.forEach((c, i) => { rank[c] = i; });
  const byPos = (a, b) => a.v - b.v || a.u - b.u;
  // u runs along the scan direction, v across it
  const variant = (c, T, flat) => {
    const rc = rank[c], g = T ? (u, v) => get(v, u) : get;
    const [u0, u1, w0, w1] = T ? [y0, y1, x0, x1] : [x0, x1, y0, y1];
    const singles = [], rects = [];
    let open = new Map();
    for (let v = w0; v < w1; v++) {
      const cur = new Map();
      let u = u0;
      while (u < u1) {
        if (g(u, v) !== c) { u++; continue; }
        const s = u; let e = u; u++;
        while (u < u1) { const p = g(u, v); if (p === c) { e = u; u++; } else if (p >= 0 && rank[p] > rc) u++; else break; }
        u = e + 1;
        const key = s * 4096 + (e - s + 1);
        const o = open.get(key);
        if (o) { o.h++; cur.set(key, o); } else cur.set(key, { u: s, v, w: e - s + 1, h: 1 });
      }
      for (const [k, r] of open) if (!cur.has(k)) (r.h === 1 ? singles : rects).push(r);
      open = cur;
    }
    for (const r of open.values()) (r.h === 1 ? singles : rects).push(r);
    if (flat) { for (const r of rects) for (let k = 0; k < r.h; k++) singles.push({ u: r.u, v: r.v + k, w: r.w, h: 1 }); rects.length = 0; }
    const col = shortHex(pal[c]);
    let out = '';
    if (singles.length) {
      singles.sort(byPos);
      let d = '', pu = 0, pv = 0;
      singles.forEach((r, i) => {
        if (T) d += i === 0 ? `M${r.v}.5 ${r.u}v${r.w}` : `m${r.v - pv} ${r.u - pu}v${r.w}`;
        else d += i === 0 ? `M${r.u} ${r.v}.5h${r.w}` : `m${r.u - pu} ${r.v - pv}h${r.w}`;
        pu = r.u + r.w; pv = r.v;
      });
      out += `<path stroke="${col}" d="${d}"/>`;
    }
    if (rects.length) {
      rects.sort(byPos);
      let d = '', px = 0, py = 0;
      rects.forEach((r, i) => {
        const [x, y, w, h] = T ? [r.v, r.u, r.h, r.w] : [r.u, r.v, r.w, r.h];
        d += (i === 0 ? `M${x} ${y}` : `m${x - px} ${y - py}`) + `h${w}v${h}h-${w}z`;
        px = x; py = y;
      });
      out += `<path fill="${col}" d="${d}"/>`;
    }
    return out.replace(/ -/g, '-');
  };
  let out = '';
  for (const c of order) out += [variant(c, false), variant(c, true), variant(c, false, true), variant(c, true, true)].reduce((a, b) => (b.length < a.length ? b : a));
  return out;
}

class Sprite {
  constructor() { this.m = new Map(); this.x0 = 1e9; this.y0 = 1e9; this.x1 = -1e9; this.y1 = -1e9; }
  set(x, y, c) {
    x = Math.floor(x); y = Math.floor(y);
    if (x < 0 || x >= W || y < 0 || y >= H + 16) return;
    this.m.set(y * 1024 + x, C(c));
    this.x0 = Math.min(this.x0, x); this.x1 = Math.max(this.x1, x); this.y0 = Math.min(this.y0, y); this.y1 = Math.max(this.y1, y);
  }
  rect(x, y, w, h, c) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c); }
  disc(cx, cy, r, c) { for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) { const dx = x + 0.5 - cx, dy = y + 0.5 - cy; if (dx * dx + dy * dy <= r * r) this.set(x, y, c); } }
  get empty() { return this.m.size === 0; }
  paths() { return this.empty ? '' : vectorize((x, y) => this.m.get(y * 1024 + x) ?? -1, this.x0, this.y0, this.x1 + 1, this.y1 + 1); }
}

// ---------- geometry
// photo -> canvas; the right building keeps its place, the left and middle ones move up a little
const K = 0.32, OFF_R = 4, OFF_L = 62;
const curve = (pts, off) => {
  const p = pts.map(([x, y]) => [x * K, y * K - off]);
  return (x) => {
    if (x <= p[0][0]) return p[0][1] + (x - p[0][0]) * (p[1][1] - p[0][1]) / (p[1][0] - p[0][0]);
    const n = p.length - 1;
    if (x >= p[n][0]) return p[n][1] + (x - p[n][0]) * (p[n][1] - p[n - 1][1]) / (p[n][0] - p[n - 1][0]);
    let i = 0; while (x > p[i + 1][0]) i++;
    const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(n, i + 2)];
    const h = c[0] - b[0], t = (x - b[0]) / h;
    const mb = i === 0 ? (c[1] - b[1]) / h : (c[1] - a[1]) / (c[0] - a[0]);
    const mc = i + 1 === n ? (c[1] - b[1]) / h : (d[1] - b[1]) / (d[0] - b[0]);
    const t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * b[1] + (t3 - 2 * t2 + t) * h * mb + (3 * t2 - 2 * t3) * c[1] + (t3 - t2) * h * mc;
  };
};
/** Fractional index of x in a rising list, so u's whole numbers sit on the listed places. */
const indexIn = (list) => (x) => {
  const n = list.length - 1;
  if (x <= list[0]) return (x - list[0]) / (list[1] - list[0]);
  if (x >= list[n]) return n + (x - list[n]) / (list[n] - list[n - 1]);
  let i = 0; while (x > list[i + 1]) i++;
  return i + (x - list[i]) / (list[i + 1] - list[i]);
};
const frac = (v) => v - Math.floor(v);
function art(rows, colors, x0, y0, flip = false, put = P) {
  rows.forEach((r, y) => [...r].forEach((ch, x) => { const c = colors[ch]; if (c) put(Math.round(x0) + (flip ? r.length - 1 - x : x), Math.round(y0) + y, c); }));
}

// ---------- colours
const NIGHT = '#0a0f2a';
// painted woodwork (dancheong) under warm floodlights; `lv` 0..4 is how much light reaches it
const PAINT = {
  k: '#1a1420', g: '#1f8a6c', G: '#5fd0a0', o: '#f0692c', O: '#ffa456', r: '#b02a2a', y: '#ffe2a0',
  b: '#3a54b8', B: '#86a2ec', m: '#a8793a', M: '#7a5630', p: '#6a4a98', w: '#fff3d0',
};
const LIGHT = [0.7, 0.5, 0.32, 0.14, 0];
const dark = (lv) => { const v = clamp(Math.round(lv * 2) / 2, 0, 4), i = Math.min(3, Math.floor(v)); return LIGHT[i] + (LIGHT[i + 1] - LIGHT[i]) * (v - i); };
const paint = (key, lv) => (key === 'k' ? PAINT.k : mix(PAINT[key], NIGHT, dark(lv)));
const RED = (lv) => mix('#9c2428', NIGHT, dark(lv));

// ---------- sky
{
  const stops = [[0, '#050a20'], [80, '#08122f'], [160, '#0e1d46'], [230, '#172c60'], [300, '#24386f']];
  for (let y = 0; y < H; y += 12) {
    const m = y + 6; let i = 0; while (i < stops.length - 2 && m > stops[i + 1][0]) i++;
    const t = clamp((m - stops[i][0]) / (stops[i + 1][0] - stops[i][0]), 0, 1);
    rect(0, y, W, 12, mix(stops[i][1], stops[i + 1][1], t));
  }
}
const MOON = [104, 62, 19];
const twinkle = [];
for (let i = 0; i < 85; i++) {
  const x = Math.floor(hash(i, 1, 3) * W), y = 3 + Math.floor(hash(i, 2, 3) * 190), calm = x > 226 && x < 504;
  if (Math.hypot(x - MOON[0], y - MOON[1]) < 46) continue;
  const h = hash(i, 3, 3);
  P(x, y, calm ? (h < 0.4 ? '#2b3b72' : '#1f2c5a') : h < 0.2 ? '#a9b8ea' : h < 0.5 ? '#6f86c8' : '#3e5596');
  if (!calm && h < 0.3) twinkle.push([x, y]);
}

const skyBuf = buf.slice();
painting.sky = false;

// ---------- roof tiles
const TILE = ['#0d1230', '#1a2146', '#2b355f', '#42507f', '#6a7bae', '#93a6d6'];
/** u: across the row of round tiles (whole numbers on their middles), d: pixels up from the eave. */
function tile(u, d, dim, { half = 0.3, seg = 24, lightLeft = true }) {
  const n = Math.round(u), f = (u - n) * (lightLeft ? 1 : -1);
  let c;
  if (Math.abs(f) < half) {
    const s = f / half;
    c = s < -0.4 ? 4 : 3;
    if (d > 9 && (d + hash(n, 7, 11) * seg) % seg < 1.1) c = 1;
  } else c = 0;
  return mix(TILE[c], '#101a3e', dim);
}
/** The round end of a tile row. */
function tileEnd(x, y, r, dim) {
  const t = (c) => mix(c, '#101a3e', dim);
  for (let j = -Math.ceil(r); j <= r; j++) for (let i = -Math.ceil(r); i <= r; i++) {
    const q = Math.hypot(i, j);
    if (q > r + 0.2) continue;
    P(x + i, y + j, t(q > r - 0.9 ? (i + j < 0 ? '#93a6d6' : '#42507f') : q < r - 2.6 ? '#42507f' : '#1a2146'));
  }
}
/** The tongue-shaped tile between two ends. */
function drip(x, y, w, h, dim) {
  const t = (c) => mix(c, '#101a3e', dim);
  for (let j = 0; j < h; j++) {
    const hw = (w / 2) * Math.sqrt(1 - (j / h) ** 2);
    for (let i = Math.ceil(-hw); i <= hw; i++) P(x + i, y + j, t(Math.abs(i) > hw - 1 || j === h - 1 ? '#6a7bae' : '#1a2146'));
  }
}

// ---------- roof figures (japsang)
const FIG = {
  monk: ['....+...', '....#...', '...+##..', '..+####.', '...+##..', '...+#...', '..+###..', '..+###..', '.+#+##..', '.+####..', '..+###..', '..+####.', '.+#+###.', '.+#####.', '.+######', '+#######'],
  beast: ['..+.+.........', '.+####........', '+##+##........', '+#####+++.....', '..+########...', '..+#########+.', '..+###..####..', '.+###.....###+', '.+##......+##.', '.+##.......##+', '+###.......+##', '+###.......+##'],
  hat: ['...+..........', '...#..........', '.++###........', '+######.......', '..+##.........', '..+##++++.....', '..+########...', '..+#########..', '.+###...+###+.', '.+##.....+###.', '+###......+##.', '+##.......+###', '+###......####'],
  long: ['.++...........', '+##+..........', '+###..........', '..+#..........', '..+##+++......', '..+#######+...', '..+########...', '..+##...+###..', '.+##.....+##+.', '.+##......###.', '+##.......+##.', '+##........+##'],
  dragon: [
    '...................+++..', '................+++##k+.', '.....+........++##kk##+.', '...++#+.....++##kk##k+..', '.++####+++++##kk##kk##+.', '+###kk#######k###k###+..',
    '+####k####k##k##kk##k##+', '.########kk##k##k##k##+.', '..k.k.k###k##k##k##k#+..', '........+##k##k##k###+..', '.......+###k##k##k##+...', '..k.k.+####k##k##k#+....', '.+########k##k##k##+....', '.+#######kk##k##k#+.....', '...++####k##k##k##+.....', '.....+############+.....',
  ],
};
const figure = (name, x, base, flip, dim = 0) => {
  const rows = FIG[name];
  art(rows, { '#': mix('#42507f', '#101a3e', dim), '+': mix('#93a6d6', '#101a3e', dim), k: mix('#1a2146', '#101a3e', dim) }, x - rows[0].length / 2, base - rows.length + 1, flip);
};
/** Plaster of the ridges: pale, worn, lit by the moon from the left. */
const plaster = (x, y, f, dim = 0, seed = 1) => {
  const n = hash(Math.floor(x / 12), Math.floor(y / 5), seed);
  let c = f < 0.12 ? 3 : f > 0.86 ? 0 : n < 0.14 ? 1 : 2;
  return mix(['#4a5078', '#69709a', '#7f88b2', '#b4bede'][c], '#101a3e', dim);
};

/**
 * Everything of a roof edge, from the round tiles down to the rafters' flowers.
 * eave(x): middle of the round ends; ends: their places; scale(x): size of things there.
 */
const STRIPES = ['o', 'O', 'k', 'b', 'B', 'r', 'k'];
function underEave(x, y, top, th, u, lv) {
  const f = (y - top) / th;
  if (f < 0.1) return RED(lv - 2);
  if (f < 0.18) return paint('m', lv);
  if (f < 0.68) {
    const q = frac(u), v = (f - 0.18) / 0.5;
    if (q < 0.34) { const a = q / 0.34; return paint(a < 0.2 || a > 0.8 || v < 0.16 || v > 0.84 ? 'G' : a > 0.36 && a < 0.64 && v > 0.36 && v < 0.64 ? 'w' : 'k', lv); }
    const s = Math.floor(((q - 0.34) / 0.66 + (th > 15 && v > 0.5 ? 0.1 : 0)) * STRIPES.length);
    return paint(STRIPES[Math.min(STRIPES.length - 1, s)], lv);
  }
  if (f < 0.84) return paint('k', 1);
  return paint(f < 0.91 ? 'G' : 'g', lv);
}
function flower(x, y, r, sq, lv) {
  for (let j = -Math.ceil(r); j <= r; j++) for (let i = -Math.ceil(r * sq); i <= r * sq; i++) {
    const a = i / sq, q = Math.hypot(a, j), th = Math.atan2(j, a), edge = r * (0.84 + 0.16 * Math.cos(th * 8));
    if (q > edge + 0.2) continue;
    P(x + i, y + j, paint(q < r * 0.24 ? 'y' : q > edge - 0.8 ? 'y' : q < r * 0.5 ? 'r' : 'o', lv));
  }
}

// carved and painted brackets: green scrolls with orange lotus tips
const SCROLL = [
  'kkkkkkkkkkkkkkkkkkkkkkkk', 'kkkggggkkkkkkkkkkggggkkk', 'kkggggggkkkkkkkkggggggkk', 'kkggkkggkkkookkkggkkggkk', 'kkggkkkkkkooookkkkkkggkk', 'kkgggkkkkoooooookkkgggkk',
  'kkkggggkkkkyykkkkggggkkk', 'kkkkkgggkkkyykkkgggkkkkk', 'kkkkkkgggggggggggggkkkkk', 'kkkkkkkkggggggggkkkkkkkk', 'kkkkkkkkkkkkkkkkkkkkkkkk', 'bbbkkkkkkkkkkkkkkkkkkbbb',
];
const scroll = (x, y, lv) => paint(SCROLL[((y % 12) + 12) % 12][((x % 24) + 24) % 24], lv);
// the carved tiers under the corner
const LOTUS = ['gggggggggggggggggggg', 'kkkkkkkkkkkkkkkkkkkk', 'kkkooookkkkkggggkkkk', 'kkooooookkkkggggkkkk', 'kkooyyookkkkggkkkkkk', 'kkooyyookkkkggggggkk', 'kkooooookkkkggggggkk', 'kkkkkkkkkkkkkkkkkkkk', 'mmmmmmmmmmmmmmmmmmmm', 'mmmmmmmmmmmmmmmmmmmm', 'kkkkkkkkkkkkkkkkkkkk'];
const lotus = (x, y, lv) => paint(LOTUS[((y % 11) + 11) % 11][((x % 20) + 20) % 20], lv);
/** An orange tongue of a bracket, curling down and out. */
function tongue(x, y, len, dir, lv) {
  for (let i = 0; i < len; i++) {
    const t = i / (len - 1), yy = y + Math.round(len * 0.75 * (t * t * 0.6 + t * 0.4) - Math.sin(t * Math.PI * 2) * 1.2);
    P(x + dir * i, yy - 1, paint('y', lv)); P(x + dir * i, yy, paint('O', lv)); P(x + dir * i, yy + 1, paint('o', lv)); P(x + dir * i, yy + 2, paint('k', lv));
  }
}
function lintel(x0, x1, yAt, h, lv) {
  for (let x = Math.max(0, x0); x < Math.min(W, x1); x++) {
    const e = Math.min(x - x0, x1 - 1 - x);
    for (let j = 0; j < h; j++) {
      const y = Math.round(yAt(x)) + j, v = Math.abs(j - (h - 1) / 2) / h;
      let c = j === 0 || j === h - 1 ? 'g' : 'm';
      const q = e - Math.round((0.5 - v) * 6);
      if (c === 'm' && q < 18) c = q < 6 ? (q < 3 ? 'g' : 'o') : ['b', 'B', 'k', 'o', 'O', 'k', 'g', 'G', 'y', 'r', 'r', 'k'][Math.min(11, q - 6)];
      else if (c === 'm' && j > h * 0.7) c = 'M';
      P(x, y, paint(c, lv));
    }
  }
}
/** A small lattice panel over the doors. */
function vent(x0, y0, w, h, lv, yAt = () => 0) {
  for (let x = x0; x < Math.min(W, x0 + w); x++) for (let j = 0; j < h; j++) {
    const i = x - x0, edge = i < 2 || j < 2 || i >= w - 2 || j >= h - 2;
    P(x, y0 + j + Math.round(yAt(x)), edge ? mix('#d8b878', NIGHT, LIGHT[lv]) : (i + j) % 10 === 0 || (i - j + 400) % 10 === 0 ? mix('#b08848', NIGHT, LIGHT[lv]) : '#1c1418');
  }
}

// ---------- the roof in the middle, behind the other two
{
  const dim = 0.42;
  // the dark between the buildings: a far roof and trees
  const far = (x) => 330 + Math.abs(x - 262) * 0.12;
  for (let x = 205; x < 420; x++) for (let y = 318; y < H; y++) {
    const f = y - far(x);
    if (f >= 0 || y > 340) P(x, y, f < 1 ? '#42507f' : f < 11 ? '#1a2146' : f < 13 ? '#1f4a4c' : f < 15 ? '#5a3a34' : '#0d1230');
  }
  for (let x = 222; x < 310; x += 7) for (let j = 2; j < 11; j++) P(x + (j >> 2), Math.round(far(x)) + j, '#2b355f');
  const ridge = curve([[940, 1140], [1010, 1128], [1180, 1110], [1310, 1078], [1420, 1010], [1525, 925], [1600, 922], [1750, 926]], OFF_L);
  const eave = curve([[940, 1170], [1000, 1188], [1100, 1208], [1300, 1228], [1500, 1218], [1700, 1190], [1760, 1180]], OFF_L);
  const ends = []; for (let x = 305; x < 590; x += 22) ends.push(x);
  const at = indexIn(ends);
  const under = (x) => 327 + (x - 303) * 0.42;
  for (let x = 301; x < 552; x++) {
    const y0 = Math.round(ridge(x)), ye = eave(x);
    for (let y = y0; y < ye; y++) {
      let ex = x; for (let k = 0; k < 8; k++) { const h = eave(ex) - y; ex = x - 1.35 * h + 0.003 * h * h; }
      const f = Math.abs(at(ex) - Math.round(at(ex)));
      P(x, y, mix(TILE[f < 0.26 ? 3 : 0], '#101a3e', dim));
    }
    P(x, y0, mix('#93a6d6', '#101a3e', dim)); rect(x, y0 + 1, 1, 2, mix('#42507f', '#101a3e', dim)); P(x, y0 + 3, mix('#0d1230', '#101a3e', dim));
    const top = Math.round(ye) + 3;
    for (let y = top - 3; y < Math.min(H, Math.max(top + 7, under(x))); y++) {
      const f = y - top, q = frac(at(x));
      P(x, y, f < 1 ? PAINT.k : f < 5 ? paint(q < 0.4 ? 'g' : q < 0.7 ? 'o' : 'b', 1) : f < 6 ? PAINT.k : f < 7 ? paint('g', 1) : f < 15 ? PAINT.k : f < 16 ? paint('g', 1) : f < 22 ? paint('M', 1) : RED(1));
    }
  }
  for (const x of ends) { const y = Math.round(eave(x)); tileEnd(x, y, 2.6, dim); if (x > 322) { rect(x + 3, y + 13, 4, 2, paint('o', 1.5)); rect(x + 4, y + 12, 2, 4, paint('o', 1.5)); } }
  figure('beast', 497, Math.round(ridge(497)), true, dim);
}

// ---------- the left building
const tipL = [];
{
  const ridgeTop = curve([[-10, 578], [150, 590], [350, 604], [420, 606]], OFF_L), ridgeBot = curve([[-10, 655], [150, 668], [385, 690]], OFF_L);
  const slopeTop = curve([[385, 606], [412, 602], [450, 690], [520, 778], [580, 826], [612, 868]], OFF_L);
  const slopeBot = curve([[385, 690], [450, 790], [530, 880], [612, 945]], OFF_L);
  const hipTop = curve([[655, 900], [720, 925], [800, 945], [950, 962], [1133, 962]], OFF_L), hipBot = curve([[655, 946], [800, 985], [950, 1005], [1133, 1012]], OFF_L);
  const eave = curve([[0, 1012], [97, 1025], [207, 1032], [360, 1045], [503, 1055], [640, 1068], [775, 1072], [910, 1068], [1030, 1056], [1110, 1038], [1175, 1020]], OFF_L);
  const ends = [-58, 8, 74, 140, 206, 271, 335, 398, 460, 521, 581, 640, 698, 755, 811, 866, 920, 972, 1022, 1069, 1112, 1150].map((v) => Math.round(v * K));
  const at = indexIn(ends);
  const topOf = (x) => (x < 385 * K ? ridgeBot(x) : x < 612 * K ? slopeBot(x) : hipBot(x)) - 2;
  for (let x = 0; x < 1165 * K; x++) {
    const ye = eave(x);
    for (let y = Math.max(0, Math.round(topOf(x))); y < ye + 2; y++) {
      let ex = x; for (let k = 0; k < 60; k++) { const h = Math.max(0, eave(ex) - y); ex = (ex + x + 1.3 * h - 0.0035 * h * h) / 2; }
      P(x, y, tile(at(ex), Math.floor(Math.max(0, eave(ex) - y)), 0.06, { half: 0.3, seg: 60, lightLeft: false }));
    }
  }
  // under the eave; the light stands by the wall, so the tip stays dark
  const light = (x) => Math.round(3.2 - clamp((x - 170) / 170, 0, 1) * 1.6);
  const under = curve([[690, 1250], [760, 1215], [860, 1170], [985, 1118], [1010, 1095], [1145, 1078]], OFF_L);
  const rise = (x) => x * 0.022;
  for (let x = 0; x < 1150 * K; x++) {
    const top = Math.round(eave(x)) + 6, th = x > 300 ? Math.max(8, 13 - (x - 300) * 0.07) : 13, bot = x < 690 * K ? H : under(x);
    for (let y = top; y < Math.max(bot, top + th); y++) {
      if (y >= H) break;
      const lv = light(x, y), f = y - top - th;
      P(x, y, f < 0 ? underEave(x, y, top, th, at(x) + 0.2, lv) : f < 8 ? (f === 7 ? paint('g', lv) : paint('k', lv)) : x > 690 * K ? lotus(x, Math.round(y - x * 0.1), lv) : scroll(x, y, lv));
    }
  }
  // wall: lintel, red beams, vents
  const y0 = (x) => 317 + rise(x);
  lintel(0, 48, y0, 14, 3); lintel(59, 148, y0, 14, 3); lintel(159, 208, y0, 14, 3);
  for (let x = 0; x < 220; x++) for (let y = Math.round(y0(x)) + 14; y < H; y++) P(x, y, RED(y < y0(x) + 16 ? 1 : 3));
  vent(-6, 335, 44, 19, 3, rise); vent(58, 335, 44, 19, 3, rise); vent(100, 335, 44, 19, 3, rise); vent(162, 335, 41, 19, 3, rise);
  for (const c of [48, 148, 208]) {
    for (let x = c; x < c + 12; x++) for (let y = 314; y < H; y++) P(x, y, RED(x < c + 2 ? 2 : x < c + 8 ? 4 : 1));
    rect(c - 2, 306, 16, 9, paint('k', 3)); rect(c - 3, 304, 18, 2, paint('G', 3)); rect(c - 1, 309, 14, 2, paint('g', 3)); rect(c + 2, 312, 8, 2, paint('O', 3));
    tongue(c + 8, 306, 9, -1, 4); tongue(c + 8, 316, 8, -1, 4);
  }
  for (const x of [20, 34, 78, 94, 110, 126, 176, 190]) tongue(x + 5, 299 + Math.round(rise(x)), 8, -1, 4);
  ends.forEach((x, i) => {
    const y = Math.round(eave(x)), r = x > 320 ? 3.5 : 4.5;
    if (i + 1 < ends.length) { const m = (x + ends[i + 1]) / 2; drip(Math.round(m), Math.round(eave(m)) + 1, 12, 7, 0.06); }
    if (x < 296) flower(x - 3, y + 22, x > 225 ? 3.8 : 4.9, x > 250 ? 0.65 : 1, x > 290 ? 3 : 4);
    tileEnd(x, y, r, 0.06);
  });
  // the corner rafter: an orange line and the dragon head at its end
  for (let x = 312; x < 372; x++) { const y = Math.round(eave(x) + 14 - (x - 312) * 0.04); rect(x, y, 1, 2, paint('g', 2)); rect(x, y + 2, 1, 2, paint('O', 2.6)); P(x, y + 4, paint('r', 2)); }
  const tx = 366, ty = Math.round(eave(366)) + 5;
  art(['.................++.', '######+++......+##+.', '##########+++####+..', '########k######++++.', '#k##k##########kk+..', '#k##k##k####k###+...', '##############+.....', '##########+++.......', '#####++.............'], { '#': '#42507f', '+': '#93a6d6', k: '#1a2146' }, tx, ty - 2);
  tipL.push(tx + 11, ty + 6);
  // ridges
  for (let x = 0; x < 388 * K; x++) { const a = ridgeTop(x), b = ridgeBot(x); for (let y = Math.round(a); y < b; y++) P(x, y, plaster(x, y, (y - a) / (b - a), 0.1, 5)); rect(x, Math.round(a) - 3, 1, 3, '#1a2146'); P(x, Math.round(a) - 4, '#93a6d6'); }
  for (let x = Math.round(385 * K); x < 612 * K; x++) {
    const a = slopeTop(x), b = slopeBot(x);
    for (let y = Math.round(a); y < b; y++) P(x, y, y < a + 5 ? (y < a + 1 ? '#93a6d6' : y < a + 4 ? '#2b355f' : '#0d1230') : plaster(x, y, (y - a - 5) / (b - a - 5), 0.1, 6));
  }
  for (let x = Math.round(612 * K); x < 1133 * K; x++) {
    const block = x < 660 * K, a = block ? 870 * K - OFF_L : hipTop(x), b = block ? 948 * K - OFF_L : hipBot(x);
    for (let y = Math.round(a); y < b; y++) P(x, y, plaster(x, y, block && x > 650 * K ? 0.95 : (y - a) / (b - a), 0.1, 7));
  }
  rect(1131 * K, Math.round(hipTop(362)), 1, 16, '#4a5078');
  // ridge end and figures
  art(['...++++.........', '..+####+........', '.+##++##+.......', '+##+..+##.......', '+##+#+.##.......', '+###+.+##.......', '.+##++###+++++..', '..+###########+.', '..+############+', '..+#############', '..+#############', '..+#############', '..+####+++######', '..+###+...+#####', '..+###+....+####', '..+####+++++####'], { '#': '#42507f', '+': '#93a6d6' }, 103, 604 * K - OFF_L - 14);
  figure('dragon', 193, 866 * K - OFF_L, true); figure('dragon', 229, hipTop(232) + 1, true);
  [['hat', 259], ['long', 285], ['hat', 309], ['beast', 333], ['monk', 354]].forEach(([n, x]) => figure(n, x, Math.round(hipTop(x)) - 1, true));
}

// ---------- the right building
const tipR = [];
const paper = [];
{
  const hipTop = curve([[945, 205], [1120, 204], [1300, 193], [1460, 176], [1600, 154], [1720, 122], [1834, 88]], OFF_R);
  const hipBot = curve([[945, 292], [1080, 284], [1240, 272], [1430, 248], [1600, 214], [1740, 188], [1840, 164], [2010, 112]], OFF_R);
  const eave = curve([[880, 300], [935, 322], [1045, 341], [1153, 355], [1264, 363], [1320, 365], [1382, 357], [1500, 343], [1632, 321], [1765, 297], [1912, 255], [2010, 226]], OFF_R);
  const ends = [935, 990, 1045, 1097, 1153, 1207, 1264, 1320, 1382, 1440, 1500, 1565, 1632, 1697, 1765, 1840, 1912, 1985, 2060].map((v) => Math.round(v * K));
  const at = indexIn(ends);
  const green = curve([[905, 395], [1000, 420], [1180, 452], [1330, 464], [1480, 468], [1620, 458], [1760, 440], [1900, 408], [2010, 376]], OFF_R);
  for (let x = Math.round(912 * K); x < W; x++) {
    for (let y = Math.max(0, Math.round(hipBot(x)) - 2); y < eave(x) + 2; y++) {
      let ex = x; for (let k = 0; k < 60; k++) { const h = Math.max(0, eave(ex) - y); ex = (ex + x - 1.85 * h) / 2; }
      if (x < 302 && y < eave(x) - 4) continue;
      P(x, y, tile(at(ex), Math.max(0, Math.round(x - ex)), 0, { half: 0.34, seg: 52 }));
    }
  }
  // ridge
  for (let x = Math.round(945 * K); x < 1840 * K; x++) { const a = hipTop(x), b = hipBot(x); for (let y = Math.round(a); y < b; y++) P(x, y, plaster(x, y, (y - a) / (b - a), 0, 9)); }
  for (let x = Math.round(1833 * K); x < W; x++) { const corner = x < 1905 * K, b = corner ? 168 * K - OFF_R : hipBot(x); for (let y = 0; y < b; y++) P(x, y, plaster(x, y, x < 1840 * K ? 0 : corner ? 0.5 : y > b - 3 ? 0.95 : 0.6, corner ? 0 : 0.18, 10)); }
  // light falls off towards the tip and the top of the chat column
  const light = (x) => 1.5 + clamp((x - 320) / 240, 0, 1) * 2.4;
  const edge = curve([[905, 412], [1170, 478], [1182, 520], [1300, 575], [1420, 625], [1560, 695], [1705, 772]], OFF_R);
  const beam = curve([[1170, 500], [1250, 520], [1400, 540], [1640, 532], [1700, 530]], OFF_R);
  const wallY = (x) => 756 * K - OFF_R - (x - 546) * 0.1;
  for (let x = Math.round(905 * K); x < W; x++) {
    const top = Math.round(eave(x)) + 8, g = green(x), th = g - top + 2, bot = x < 1705 * K ? edge(x) : wallY(x);
    for (let y = top; y < Math.max(bot, g + 2); y++) {
      const lv = light(x, y), f = y - top - th;
      let c;
      if (f < 0) c = underEave(x, y, top, th, at(x) + 0.35, lv);
      else if (f < 14 && (x > 1705 * K || y < beam(x))) c = f > 12 ? paint('g', lv) : f < 3 ? paint('k', lv) : lotus(x, Math.floor(f) - 3 > 5 ? 0 : Math.floor(f) - 2, lv - 1);
      else if (x < 1660 * K) { const b = y - beam(x); c = b < 0 ? paint('M', lv - 1) : b < 3 ? paint(b < 1 ? 'G' : 'g', lv) : b < 7 ? paint(b < 4 ? 'y' : b < 6 ? 'O' : 'o', lv) : lotus(x, Math.round(y - x * 0.22), lv - (y > bot - 3 ? 1.5 : 0)); }
      else c = y < g + 22 ? paint('M', lv) : scroll(x, y, lv);
      P(x, y, c);
    }
  }
  // corner rafter
  for (let x = Math.round(905 * K); x < 1172 * K; x++) { const y = Math.round(edge(x)); rect(x, y - 4, 1, 2, paint('g', 2.4)); rect(x, y - 2, 1, 2, paint('O', 2.8)); P(x, y, paint('r', 2)); }
  ends.forEach((x, i) => {
    const y = Math.round(eave(x)), r = 4.6 + clamp((x - 290) / 350, 0, 1) * 1.6;
    if (i + 1 < ends.length) { const m = (x + ends[i + 1]) / 2; drip(Math.round(m), Math.round(eave(m)) + 2, (ends[i + 1] - x) * 0.72, 9, 0); }
    tileEnd(x, y, r, 0);
  });
  for (const [x, r, sq] of [[1425, 4, 0.4], [1526, 4.6, 0.5], [1590, 5, 0.6], [1652, 5.4, 0.75], [1715, 5.8, 0.85], [1787, 6.2, 1], [1848, 6.4, 1], [1908, 6.6, 1], [1967, 6.8, 1]]) flower(Math.round(x * K), Math.round(green(x * K)) + 10, r, sq, light(x * K, 0) + 0.4);
  // brackets by the column and beside it
  const bracket = (x, y, n, lv) => {
    for (let t = 0; t < n; t++) {
      const w = 30 - t * 5, yy = y + t * 12;
      rect(x - w / 2, yy, w, 2, paint('G', lv)); rect(x - w / 2 + 1, yy + 2, w - 2, 5, paint('g', lv)); rect(x - w / 2 + 3, yy + 3, w - 6, 2, paint('k', lv)); rect(x - 3, yy + 3, 6, 2, paint('o', lv));
      rect(x - w / 2 + 3, yy + 7, w - 6, 1, paint('k', lv));
      tongue(x - 2, yy + 5, 11, -1, 4);
    }
  };
  bracket(556, 166, 5, 3.4); bracket(606, 160, 3, 3.6);
  { const [ex, ey] = [Math.round(1672 * K), Math.round(530 * K - OFF_R)]; for (let j = -9; j <= 9; j++) for (let i = -9; i <= 9; i++) { const q = Math.hypot(i, j); if (q <= 9.3) P(ex + i, ey + j, paint(q > 7.6 ? 'G' : q > 6.4 ? 'g' : q > 5.4 ? 'k' : q < 1.6 ? 'O' : Math.cos(Math.atan2(j, i) * 8) > 0 ? 'y' : 'k', 3.6)); } }
  // wall
  lintel(566, 700, (x) => wallY(x) - 24, 25, 4);
  const down = (x) => -(x - 566) * 0.1;
  for (let x = 546; x < W; x++) for (let y = Math.round(wallY(x)); y < H; y++) P(x, y, RED(y < wallY(x) + 2 ? 1 : y < wallY(x) + 5 ? 4 : 3));
  vent(573, 247, 90, 34, 4, down);
  // doors: lattice in front of lit paper
  for (let x = 575; x < W; x++) for (let y = Math.round(294 + down(x) * 0.6); y < H; y++) {
    const i = x - 575, j = y - Math.round(294 + down(x) * 0.6), frame = i < 3 || j < 3 || (i > 44 && i < 50);
    const a = (i > 44 ? i - 50 : i - 3), gx = a % 14, gy = (j - 3) % 18;
    const bar = gx === 0 || gy === 0 || (gx === 5 && gy < 12) || (gy === 6 && gx > 5) || (gx === 10 && gy > 6) || (gy === 12 && gx < 10);
    if (frame) P(x, y, i === 47 ? '#3a1a1c' : i < 1 || j < 1 || i === 45 || i === 49 ? '#8a6238' : '#c89a58');
    else if (bar) P(x, y, '#6e4526');
    else { P(x, y, j < 22 ? '#f0b458' : '#ffd07a'); if (gx > 5 && gx < 10 && gy > 6 && gy < 12) paper.push([x, y]); }
  }
  for (let x = 546; x < 566; x++) for (let y = Math.round(wallY(546)) - 1; y < H; y++) P(x, y, RED(x < 549 ? 2 : x < 559 ? 4 : x < 563 ? 2 : 1));
  // dragon head on the corner rafter
  art([
    '++...........................', '.##+......+++++++++++........', '.+###+.+++###########+++.....', '..######################++...', '+++######kk###############+..', '.##########################..', '..+#####k##################..',
    '...kk##k###k###k###k#######..', '....+######k###k###k#######..', '......+####kk##kk##kk######..', '........+###################', '..........+#################', '.............+##############', '................+###########', '...................+########', '......................+#####',
  ], { '#': '#42507f', '+': '#93a6d6', k: '#1a2146' }, 262, 103);
  tipR.push(283, 121);
  figure('dragon', 547, hipTop(547) + 3, false);
  [['monk', 315], ['beast', 347], ['hat', 382], ['beast', 417], ['hat', 451], ['long', 482], ['long', 514]].forEach(([n, x]) => figure(n, x, Math.round(hipTop(x)) - 1, false));
}

// ---------- animated overlays
const B = { on: false };
function moon() {
  const [mx, my, r] = MOON, halo = [new Sprite(), new Sprite()], s = new Sprite();
  halo[0].disc(mx, my, r + 19, '#5f7cc8'); halo[1].disc(mx, my, r + 8, '#8fa8e4');
  s.disc(mx, my, r, '#f6e6b8');
  for (const [x, y, q] of [[-6, -5, 5], [4, 3, 6], [-8, 7, 3], [8, -8, 3], [0, -11, 2.5]]) for (let j = -7; j <= 7; j++) for (let i = -7; i <= 7; i++) if (Math.hypot(i, j) <= q && Math.hypot(x + i, y + j) < r - 1.5) s.set(mx + x + i, my + y + j, '#e2cb96');
  return `<g opacity=".13">${halo[0].paths()}</g><g opacity=".16"><g class="ha"${B.on ? ' opacity=".6"' : ''}>${halo[1].paths()}</g></g>${s.paths()}`;
}
function clouds() {
  return [[70, 76, 74, '#2b3f7c'], [190, 128, 96, '#1c2f66'], [8, 104, 60, '#20356e'], [330, 186, 110, '#1d3168']].map(([x, y, w, c], n) => {
    const s = new Sprite();
    for (let k = 0; k < 5; k++) { const a = Math.round(hash(n, k, 21) * w * 0.4), l = Math.round(w * (0.35 + 0.25 * hash(n, k, 22)) * (k === 2 ? 1.6 : 1)); s.rect(x + a, y + k * 2, Math.min(l, w), 2, c); }
    return `<g class="cl a${n}"${B.on ? ` transform="translate(${n % 2 ? -10 : 10})"` : ''}>${s.paths()}</g>`;
  }).join('');
}
function stars() {
  const sp = [0, 1, 2].map(() => new Sprite());
  twinkle.forEach(([x, y], i) => { const s = sp[i % 3]; s.set(x, y, '#f2f6ff'); if (i % 4 === 0) for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) s.set(x + a, y + b, '#6f86c8'); });
  return sp.map((s, n) => `<g class="st a${n}"${B.on && n !== 1 ? ' opacity="0"' : ''}>${s.paths()}</g>`).join('');
}
/** Wind chimes (punggyeong): a bell and a fish under the corners. */
function chimes() {
  return [tipR, tipL].map(([x, y], n) => {
    const s = new Sprite(), put = (a, b, c) => s.set(a, b, c);
    s.rect(x, y, 1, 5, '#8a7a5a');
    art(['..yyy..', '.yommy.', '.yommM.', '.yommM.', 'yoommMM', 'MMMMMMM'], { y: '#ffe2a0', o: '#e8b45c', m: '#b8863c', M: '#6e4c26' }, x - 3, y + 5, false, put);
    s.rect(x, y + 11, 1, 4, '#8a7a5a');
    art(['g..ggg..', 'GgGGGGg.', '.GGGGkGg', 'GgGGGGg.', 'g..gg...'], { g: '#3f9c84', G: '#8fe0c0', k: '#10242c' }, x - 4, y + 15, false, put);
    return `<g class="sw a${n}"${B.on ? ` transform="rotate(${n ? 8 : -8} ${x} ${y})"` : ''}>${s.paths()}</g>`;
  }).join('');
}
function candle() {
  const s = new Sprite(); for (const [x, y] of paper) s.set(x, y, '#fff0b8');
  return `<g class="cd"${B.on ? ' opacity=".3"' : ''}>${s.paths()}</g>`;
}

const CSS = [
  '.sw{transform-box:fill-box;transform-origin:50% 0;animation:sw 3.6s steps(6) infinite alternate}',
  '@keyframes sw{from{transform:rotate(-9deg)}to{transform:rotate(9deg)}}',
  '.cl{animation:cl 60s steps(40) infinite alternate}',
  '@keyframes cl{from{transform:translate(-20px,0)}to{transform:translate(20px,0)}}',
  '.st{animation:st 5s step-end infinite}',
  '@keyframes st{45%{opacity:0}70%{opacity:1}}',
  '.ha{animation:ha 8s step-end infinite}',
  '@keyframes ha{50%{opacity:.6}}',
  '.cd{animation:cd 5s step-end infinite}',
  '@keyframes cd{30%{opacity:.5}36%{opacity:1}62%{opacity:.3}70%{opacity:.8}}',
  '.a1{animation-delay:-1.7s}',
  '.a2{animation-delay:-3.1s}',
  '.a3{animation-delay:-23s}',
  '@media (prefers-reduced-motion:reduce){*{animation:none!important}}',
].join('\n');

// the sky is one layer and the buildings another, so the clouds pass behind the roofs
const skyArt = vectorize((x, y) => skyBuf[y * W + x], 0, 0, W, H);
const roofArt = vectorize((x, y) => (skyMask[y * W + x] ? -1 : buf[y * W + x]), 0, 0, W, H);
function build(b) {
  B.on = b;
  const parts = { sky: skyArt, stars: stars(), moon: moon(), clouds: clouds(), roofs: roofArt, candle: candle(), chimes: chimes() };
  // The desktop app runs a backdrop's animations only when its CSS has one rule per line and
  // the markup holds no shape-rendering anywhere (attribute or CSS): pixels stay crisp without it
  // at whole-number scales.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" preserveAspectRatio="xMidYMid slice">${b ? '' : `<style>\n${CSS}\n</style>`}<rect width="640" height="360" fill="#050a20"/><g fill="none">${Object.values(parts).join('')}</g></svg>`;
  return { svg, parts };
}
const a = build(false), b = build(true);
writeFileSync(path.join(DIR, 'scene.svg'), a.svg);
writeFileSync(path.join(DIR, 'scene-b.svg'), b.svg);
writeFileSync(path.join(DIR, 'scene.ts'), `export const SCENE = ${JSON.stringify(a.svg)}\n`);
for (const [k, v] of Object.entries(a.parts)) console.log(k.padEnd(12), v.length);
console.log('colours', pal.length);
console.log('SVG characters:', a.svg.length, a.svg.length <= LIMIT ? '(ok)' : '(OVER LIMIT)');
if (a.svg.length > LIMIT) process.exitCode = 1;
