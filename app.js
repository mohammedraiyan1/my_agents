// ============================================================================
// Sheikh bots in the desert: a THROWAWAY first-look prototype for brainstorming.
// Not product code. One file, everything procedural, no tests.
// ============================================================================
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

// ---------------------------------------------------------------- utils
const D2R = Math.PI / 180;
const $ = (id) => document.getElementById(id);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const frac = (x) => x - Math.floor(x);
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
const easeOutBack = (t) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
const loadMsg = (t) => { const m = $('loadmsg'); if (m) m.textContent = t; };
// requestAnimationFrame stops while a tab is hidden; a slow timer stands in, so loading still finishes.
function raf(cb) {
  let done = false;
  requestAnimationFrame((t) => { if (!done) { done = true; cb(t, false); } });
  setTimeout(() => { if (!done) { done = true; cb(performance.now(), true); } }, 120);
}
const nextFrame = () => new Promise((r) => raf(() => setTimeout(r, 0)));
let seedState = 20261205;
const rnd = () => ((seedState = (seedState * 1664525 + 1013904223) >>> 0) / 4294967296);
const Z_AXIS = new THREE.Vector3(0, 0, 1);

// ---------------------------------------------------------------- 2D simplex noise (seeded)
const perm = new Uint8Array(512), permMod12 = new Uint8Array(512);
(() => {
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  let x = 1337;
  const r = () => ((x = (x * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = p[i]; p[i] = p[j]; p[j] = t; }
  for (let i = 0; i < 512; i++) { perm[i] = p[i & 255]; permMod12[i] = perm[i] % 12; }
})();
const GRAD = new Float32Array([1, 1, -1, 1, 1, -1, -1, -1, 1, 0, -1, 0, 1, 0, -1, 0, 0, 1, 0, -1, 0, 1, 0, -1]);
const F2 = 0.5 * (Math.sqrt(3) - 1), G2 = (3 - Math.sqrt(3)) / 6;
function sn(xin, yin) {
  let n0 = 0, n1 = 0, n2 = 0;
  const s = (xin + yin) * F2;
  const i = Math.floor(xin + s), j = Math.floor(yin + s);
  const t = (i + j) * G2;
  const x0 = xin - (i - t), y0 = yin - (j - t);
  const i1 = x0 > y0 ? 1 : 0, j1 = x0 > y0 ? 0 : 1;
  const x1 = x0 - i1 + G2, y1 = y0 - j1 + G2, x2 = x0 - 1 + 2 * G2, y2 = y0 - 1 + 2 * G2;
  const ii = i & 255, jj = j & 255;
  let t0 = 0.5 - x0 * x0 - y0 * y0;
  if (t0 >= 0) { const g = permMod12[ii + perm[jj]] * 2; t0 *= t0; n0 = t0 * t0 * (GRAD[g] * x0 + GRAD[g + 1] * y0); }
  let t1 = 0.5 - x1 * x1 - y1 * y1;
  if (t1 >= 0) { const g = permMod12[ii + i1 + perm[jj + j1]] * 2; t1 *= t1; n1 = t1 * t1 * (GRAD[g] * x1 + GRAD[g + 1] * y1); }
  let t2 = 0.5 - x2 * x2 - y2 * y2;
  if (t2 >= 0) { const g = permMod12[ii + 1 + perm[jj + 1]] * 2; t2 *= t2; n2 = t2 * t2 * (GRAD[g] * x2 + GRAD[g + 1] * y2); }
  return 70 * (n0 + n1 + n2);
}

// ---------------------------------------------------------------- dunes
// Transverse dunes built by the shamal: wind toward the SSE, slip faces on the lee side.
// The camp sits in a long flat corridor that runs toward the winter sunset (WSW), so the
// setting sun shines straight down it.
const WIND = 1.13, CW = Math.cos(WIND), SW = Math.sin(WIND);
const SUNSET_AZ = 245 * D2R;
const SUNSET_X = Math.sin(SUNSET_AZ), SUNSET_Z = -Math.cos(SUNSET_AZ);
let lastTone = 0.5;
function prof(f, k) {
  if (f < k) { const t = f / k; return 0.5 * Math.pow(t, 1.5) + 0.5 * Math.pow(Math.sin(t * Math.PI * 0.5), 1.25); } // windward: long gentle rise, still climbing at the brink
  return Math.pow(1 - (f - k) / (1 - k), 1.25); // slip face: short and steep
}
function profBlur(u, k, d) {
  return (prof(frac(u - 2 * d), k) + 2 * prof(frac(u - d), k) + 3 * prof(frac(u), k) + 2 * prof(frac(u + d), k) + prof(frac(u + 2 * d), k)) / 9;
}
const W2 = WIND + 1.05, CW2 = Math.cos(W2), SW2 = Math.sin(W2);

// ---------------------------------------------------------------- places
// Five places to move the colony between. The homes and the bots come along; the ground, the
// scenery and the colours change. Every place keeps the same flat ground under the homes.
const PLACES = {
  empty: {
    label: 'Empty Quarter', ground: 'dunes', sand: ['#d49a5a', '#efc28a'], fog: 0.0009,
    cw: 17, cwx: 24, cwq: 3, cws: 24, amp: 1, lambda: 1, megaNear: 120, megaFar: 460, megaAmp: 1, lowSun: 0.7, lowFar: 0.7,
  },
  liwa: { // red mega-dunes over a spring-fed pool and a date grove
    label: 'Liwa oasis', ground: 'dunes', sand: ['#c46a34', '#e59a5c'], fog: 0.00085,
    cw: 24, cwx: 30, cwq: -6, cws: 30, amp: 1.75, lambda: 1.55, megaNear: 80, megaFar: 300, megaAmp: 1.7, lowSun: 0.75, lowFar: 0.35,
    pool: { s: -0.5, q: -15, a: 4.8, b: 3.1, rot: 0.25, depth: 1.0, y: -0.15 }, wet: [-0.15, 0.1], build: buildLiwa,
  },
  khor: { // pale dunes running down into a calm inland sea
    label: 'Khor Al Adaid', ground: 'dunes', sand: ['#d2aa78', '#eccfa0'], fog: 0.00105,
    cw: 17, cwx: 24, cwq: 3, cws: 24, amp: 1, lambda: 1, megaNear: 140, megaFar: 420, megaAmp: 0.9, lowSun: 0.7, lowFar: 0.2,
    sea: { y: -0.6 }, wet: [-0.6, 0.38], build: buildKhor,
  },
  wadi: { // a gravel riverbed between rocky brown mountains
    label: 'Wadi', ground: 'wadi', sand: ['#9c8264', '#c6aa84'], rock: ['#4d3a2d', '#a47c58'], fog: 0.0011, sparkle: 0.12, ripple: 0,
    build: buildWadi,
  },
  rum: { // Wadi Rum: red sand between sheer sandstone mountains, the valley the desert films were shot in
    label: 'Wadi Rum', ground: 'canyon', canyon: true, sand: ['#b5663f', '#dba176'], rock: ['#7a3a25', '#d6b48c'], fog: 0.00062,
    cw: 17, cwx: 24, cwq: 3, cws: 24, amp: 0.45, lambda: 0.8, megaNear: 120, megaFar: 460, megaAmp: 0, lowSun: 0, lowFar: 0,
    haze: 0.32, fogTint: '#aab6c4', build: buildRum, fine: [-33, 14], // where the moon comes up over the cliffs, degrees: the long lens looks there
  },
};
let PL = PLACES.empty, placeKey = 'empty';
// The village's flat ground, camp-local metres (s across the valley, q along it toward the camera).
// Worked out from the homes before any ground is built; every place keeps it dead flat.
let VILLAGE = { s0: -17.5, s1: 23.5, q0: -3, q1: 12 };
let PADS = [], padsOff = false; // each home's flat pad, camp-local { s, q, r }; the ground is levelled only there
const plotDist = (s, q) => {
  if (padsOff) return 1e9;
  if (!PADS.length) return Math.max(VILLAGE.s0 - s, s - VILLAGE.s1, VILLAGE.q0 - q, q - VILLAGE.q1, 0);
  let d = 1e9;
  for (let i = 0; i < PADS.length; i++) { const p = PADS[i], dd = Math.hypot(s - p.s, q - p.q) - p.r; if (dd < d) d = dd; }
  return d > 0 ? d : 0;
};
const SPREAD = 80; // the open ground the camp lies in is this much wider than it was: room to spread out
// The camel racing track (see placeTrack): its centre in camp coordinates and its size. The ground is graded
// level in a band round it, the way each home gets a flat pad: the sand between the rails, the road inside
// them, and room outside for the grandstand.
let TRACK = null;
const tracks = {};
const trackRing = (s, q, tr = TRACK) => Math.hypot(s - tr.s, Math.max(Math.abs(q - tr.q) - tr.Lh, 0)) - tr.R; // signed distance from its centre line
const trackGrade = (s, q) => { if (!TRACK) return 1e9; const d = trackRing(s, q); return d < 0 ? Math.max(0, -d - TRACK.Wh - 6.7) : Math.max(0, d - TRACK.Wh - 10); };
const nearTrack = (s, q, m = 0) => !!TRACK && trackGrade(s, q) < m + 1e-3;

// ---- the real ground: open SRTM elevation (AWS Terrain Tiles) round a real spot for each place.
// The big shapes (mega-dunes, the Hajar's ridges) come from it; the small dunes, ripples and gravel stay
// procedural on top. The village settles on the lowest flat ground near the spot, as real settlements do.
const DEM = {};
let DEMMETA = null;
async function loadDem(k) {
  if (DEM[k] !== undefined) return DEM[k];
  try {
    DEMMETA = DEMMETA || await (await fetch('assets/dem/dem.json')).json();
    const m = DEMMETA[k];
    if (!m) return (DEM[k] = null);
    const N = 768, cv = document.createElement('canvas'); cv.width = cv.height = N;
    const g = cv.getContext('2d', { willReadFrequently: true });
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
      const bm = await createImageBitmap(await (await fetch(`assets/dem/dem-${k}-${i}${j}.png`)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      g.drawImage(bm, i * 256, j * 256);
    }
    const px = g.getImageData(0, 0, N, N).data;
    let h = new Float32Array(N * N);
    for (let p = 0; p < N * N; p++) h[p] = px[p * 4] * 256 + px[p * 4 + 1] + px[p * 4 + 2] / 256 - 32768;
    const canyon = !!PLACES[k].canyon;
    for (let pass = 0; pass < (canyon ? 1 : 2); pass++) { // soften the 30 m data's stair-steps (less where the walls should stay sheer)
      const o = new Float32Array(N * N);
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        let a = 0, c = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < N && yy < N) { a += h[yy * N + xx]; c++; } }
        o[y * N + x] = a / c;
      }
      h = o;
    }
    const D = { N, h, px: m.px, cx: m.cx, cy: m.cy, h0: 0 };
    const at = (u, v) => { u = clamp(u, 0, N - 1.001); v = clamp(v, 0, N - 1.001); const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
      return lerp(lerp(h[j * N + i], h[j * N + i + 1], fu), lerp(h[(j + 1) * N + i], h[(j + 1) * N + i + 1], fu), fv); };
    D.at = at;
    const wide = (u, v) => { let a = 0; for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) a += at(u + dx, v + dy); return a / 49; };
    if (k !== 'khor' && !canyon) { // the lowest broad flat within about a kilometre and a half
      const R = Math.round(1500 / D.px);
      let best = Infinity, bu = D.cx, bv = D.cy;
      for (let dv = -R; dv <= R; dv += 2) for (let du = -R; du <= R; du += 2) {
        if (du * du + dv * dv > R * R) continue;
        const w = wide(D.cx + du, D.cy + dv) + 0.004 * Math.hypot(du, dv) * D.px;
        if (w < best) { best = w; bu = D.cx + du; bv = D.cy + dv; }
      }
      D.cx = bu; D.cy = bv;
    }
    D.h0 = wide(D.cx, D.cy);
    if (canyon) { // the valley floor under every point: the lowest ground within about a kilometre, worked out on a coarser grid
      const C = N / 4, R = 16, lo = new Float32Array(C * C), t = new Float32Array(C * C);
      for (let j = 0; j < C; j++) for (let i = 0; i < C; i++) {
        let m = 1e9;
        for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) m = Math.min(m, h[(j * 4 + y) * N + i * 4 + x]);
        lo[j * C + i] = m;
      }
      const minLine = (src, dst, di, dj) => { for (let j = 0; j < C; j++) for (let i = 0; i < C; i++) {
        let m = 1e9;
        for (let d = -R; d <= R; d++) { const ii = i + d * di, jj = j + d * dj; if (ii >= 0 && jj >= 0 && ii < C && jj < C) m = Math.min(m, src[jj * C + ii]); }
        dst[j * C + i] = m;
      } };
      minLine(lo, t, 1, 0); minLine(t, lo, 0, 1);
      // the floor slopes, so the lowest point is not the floor everywhere: average the ground that lies near that lowest
      // level, over about 800 m, and the floor follows the valley as it rises and falls
      const mean = new Float32Array(C * C), num = new Float32Array(C * C), den = new Float32Array(C * C);
      for (let j = 0; j < C; j++) for (let i = 0; i < C; i++) {
        let a = 0;
        for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) a += h[(j * 4 + y) * N + i * 4 + x];
        mean[j * C + i] = a / 16;
        const w = 1 - smooth(18, 30, a / 16 - lo[j * C + i]);
        num[j * C + i] = (a / 16) * w; den[j * C + i] = w;
      }
      const box = (src, R2) => { const a = new Float32Array(C * C), b = new Float32Array(C * C);
        for (let j = 0; j < C; j++) for (let i = 0; i < C; i++) { let v = 0; for (let d = -R2; d <= R2; d++) { const ii = i + d; if (ii >= 0 && ii < C) v += src[j * C + ii]; } a[j * C + i] = v; }
        for (let j = 0; j < C; j++) for (let i = 0; i < C; i++) { let v = 0; for (let d = -R2; d <= R2; d++) { const jj = j + d; if (jj >= 0 && jj < C) v += a[jj * C + i]; } b[j * C + i] = v; }
        return b; };
      const nb = box(num, 12), db = box(den, 12);
      for (let o = 0; o < C * C; o++) lo[o] = db[o] > 0.5 ? nb[o] / db[o] : lo[o];
      for (let pass = 0; pass < 3; pass++) { // soften its steps
        for (let j = 0; j < C; j++) for (let i = 0; i < C; i++) {
          let a = 0, c = 0;
          for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const xx = i + dx, yy = j + dy; if (xx >= 0 && yy >= 0 && xx < C && yy < C) { a += lo[yy * C + xx]; c++; } }
          t[j * C + i] = a / c;
        }
        lo.set(t);
      }
      D.lo = (u, v) => { u = clamp(u / 4 - 0.5, 0, C - 1.001); v = clamp(v / 4 - 0.5, 0, C - 1.001); const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
        return lerp(lerp(lo[j * C + i], lo[j * C + i + 1], fu), lerp(lo[(j + 1) * C + i], lo[(j + 1) * C + i + 1], fu), fv); };
    }
    return (DEM[k] = D);
  } catch (e) { console.warn('no real ground for', k, e); return (DEM[k] = null); }
}
const demRel = (D, x, z) => D.at(D.cx + x / D.px, D.cy + z / D.px) - D.h0;
const demLo = (D, x, z) => D.lo(D.cx + x / D.px, D.cy + z / D.px) - D.h0; // the canyon's floor under a point

function duneHeight(x, z) {
  const s = x * CW + z * SW; // along the wind
  const q = -x * SW + z * CW; // along the crests
  return PL.ground === 'wadi' ? wadiHeight(x, z, s, q) : sandHeight(x, z, s, q);
}
function sandHeight(x, z, s, q) {
  const P = PL, dist = Math.hypot(x, z);
  const e = Math.hypot(q / 280, s / (P.cw + SPREAD + P.cwx * Math.exp(-(((q - P.cwq) / P.cws) ** 2)))); // the valley widens round the camp, room for the homes
  const plot = Math.min(plotDist(s, q), trackGrade(s, q)), flat = Math.min(smooth(0.55, 1.5, e), smooth(1.5, 26, plot));
  const warp = 26 * sn(q * 0.0065, s * 0.0035) + 10 * sn(q * 0.02 + 11.3, s * 0.012 - 4.1) + 3 * sn(q * 0.06, s * 0.05);
  const lambda = 74 * P.lambda;
  let A = 7 + 6 * sn(q * 0.004 + 3.1, s * 0.003) + 3 * sn(q * 0.013 + 5.2, s * 0.009 - 1.7);
  A = Math.max(1.5, A) * P.amp * (0.45 + 0.55 * smooth(0.8, 2.4, e));
  const k = clamp(1 - (1.45 * A) / lambda, 0.55, 0.86);
  const pm = profBlur((s + warp) / lambda, k, 0.8 / lambda);
  let h = A * pm;
  const s2 = x * CW2 + z * SW2, q2 = -x * SW2 + z * CW2;
  // the small dunes and swells stay even on the open ground round the camp (only each home's own pad is flat),
  // so the valley floor rolls like real interdune sand instead of lying dead flat
  let rockK = 0;
  let hs = (0.9 + 0.6 * sn(x * 0.006 - 2.0, z * 0.006 + 9.0)) * 0.9 * profBlur((s2 + 6 * sn(q2 * 0.02 + 7.7, s2 * 0.015)) / 23, 0.72, 0.8 / 23);
  hs += 0.35 * sn(x * 0.05, z * 0.05) + 0.6 * sn(x * 0.013 + 4.0, z * 0.013 - 2.0);
  const sx = x * CW + z * SW + 3 * sn(x * 0.04, z * 0.04); // little ripple-dunes (zibar), a few tens of cm, across the wind
  hs += 0.22 * (0.6 + 0.4 * sn(x * 0.02 + 1.0, z * 0.02)) * profBlur(sx / 9, 0.75, 0.6 / 9);
  const mega = smooth(P.megaNear, P.megaFar, dist), D = DEM[placeKey];
  if (D) { // the real relief, held back where the sea is
    let rel = demRel(D, x, z);
    if (P.sea) rel *= Math.max(smooth(seaCoast(s), seaCoast(s) + 45, q), smooth(seaFar(s), seaFar(s) - 45, q));
    if (P.canyon) { // how far this point stands above the valley floor: sand below, sheer rock above
      const r = Math.max(rel - demLo(D, x, z), 0);
      rockK = smooth(16, 28, r + 6 * sn(x * 0.03 + 1.3, z * 0.03 - 0.7)); // sand banks up the first twenty-odd metres
      h = h * (1 - smooth(8, 24, r)) + canyonRock(rel, r, x, z);
      hs *= 1 - rockK;
    } else h += Math.max(rel, -3);
  } else if (mega > 0) {
    const warpB = 120 * sn(q * 0.0012 + 1.0, s * 0.0009) + 40 * sn(q * 0.004 - 3.0, s * 0.003 + 2.0);
    const AB = (34 + 18 * sn(q * 0.0011 - 5.0, s * 0.0013 + 0.5)) * P.megaAmp;
    const kB = clamp(1 - (1.45 * AB) / 640, 0.6, 0.86);
    const c = (x / dist) * SUNSET_X + (z / dist) * SUNSET_Z;
    // a low horizon toward the sunset; down the far end of the valley it depends on the place
    const sector = 1 - P.lowSun * smooth(0.82, 0.97, c) - P.lowFar * smooth(0.82, 0.97, -c);
    h += mega * sector * AB * profBlur((s + warpB) / 640, kB, 8 / 640);
  }
  const pan = 0.04 * sn(x * 0.21, z * 0.21) * smooth(2.5, 7, dist) * smooth(0, 2, plot);
  lastTone = clamp(0.32 + 0.55 * pm * flat + 0.13 * sn(x * 0.017 + 2.2, z * 0.017 - 8.1) + 0.1 * (1 - flat), 0, 1);
  h = h * flat + hs * lerp(0.4, 1, flat) * smooth(1.0, 9, plot) + pan * (1 - flat);
  if (P.canyon) lastTone = rockK * flat; // in the canyon the tone marks the rock instead (the shader works out the sand's own)
  if (P.sea) h = seaFloor(h, s, q, P.sea.y);
  if (P.pool) h = poolBasin(h, s, q, P.pool);
  return h;
}
// Wadi Rum's walls: the real relief, crumpled into buttresses and gullies and stepped along its bedding
// The 30 m elevation data rounds them into slopes; real ones go up sheer from a sand ramp, so the rise above
// the ramp is pulled in and lifted (a cliff a hundred-odd metres high), then broken by buttresses, gullies and ledges.
function canyonRock(rel, r, x, z) {
  const k = smooth(18, 40, r);
  if (k <= 0) return rel;
  let H = rel + 120 * smooth(25, 90, r);
  H += k * (34 * ridged(x + 517, z - 303) - 12 + 10 * ridged(x * 3.1 - 211, z * 3.1 + 97) - 3);
  H += k * 2.6 * (ridged(x * 9.7 + 61, z * 9.7 - 23) - 0.45); // cracks and knobs a few metres across, for the skyline
  const st = 26, f = H / st, fi = Math.floor(f), ff = f - fi;
  return lerp(H, (fi + ff * ff * ff * ff) * st, 0.55 * k);
}
// duneHeight works out the ground's tone (lastTone) alongside its height. Read the two together through heightTone,
// never lastTone on its own, so nothing that runs or caches in between can hand back another spot's tone.
const HT = { h: 0, tone: 0 }; // reused: copy what you need before the next call
function heightTone(x, z) { HT.h = duneHeight(x, z); HT.tone = lastTone; return HT; }
const rockAt = (s, q) => { if (!PL.canyon) return 0; const w = campToWorld(s, 0, q); return heightTone(w.x, w.z).tone; }; // 0 on sand, 1 on the canyon's rock
// Khor Al Adaid: past a short beach the ground slides under the water; dunes rise again on the far shore
const seaCoast = (s) => Math.min(-12, -19 + 5 * sn(s * 0.021 + 3.3, 1.7) + 2.5 * sn(s * 0.067 - 1.1, 4.2));
const seaFar = (s) => -300 + 45 * sn(s * 0.0042 + 7.7, 0.3) + 15 * sn(s * 0.013, 2.2);
function seaFloor(h, s, q, y) {
  const coast = seaCoast(s), far = seaFar(s);
  h *= lerp(0.7, 1, Math.max(smooth(coast, coast + 25, q), smooth(far, far - 25, q))); // dunes ease down to the water
  const inSea = smooth(coast, coast - 9, q) * smooth(far - 40, far + 15, q);
  if (inSea <= 0) return h;
  const toShore = Math.min(coast - q, q - far);
  const bed = y - 0.3 - 6.5 * smooth(2, 110, toShore) + 0.25 * sn(s * 0.06, q * 0.06);
  return lerp(h, bed, inSea);
}
// Liwa: a spring-fed pool behind the camp, an uneven oval with soft banks
function poolDist(s, q, P) { // under 1 inside the pool
  const c = Math.cos(P.rot), si = Math.sin(P.rot), ds = s - P.s, dq = q - P.q;
  const u = (ds * c + dq * si) / P.a, v = (-ds * si + dq * c) / P.b, a = Math.atan2(v, u);
  return Math.hypot(u, v) * (1 + 0.09 * Math.sin(a * 3 + 1.2) + 0.05 * Math.sin(a * 5 - 0.4));
}
function poolBasin(h, s, q, P) {
  const d = poolDist(s, q, P);
  return d > 1.4 ? h : h - P.depth * smooth(1.3, 0.45, d);
}
// The wadi: ridged noise gives crests and gullies, a warp folds them, and they step into ledges
function ridged(x, z) {
  let sum = 0, amp = 0.55, f = 1 / 150, w = 1;
  for (let i = 0; i < 5; i++) {
    let n = 1 - Math.abs(sn(x * f + i * 17.3, z * f - i * 9.1));
    n *= n * w;
    w = clamp(n * 1.8, 0, 1);
    sum += n * amp;
    amp *= 0.5; f *= 2.05;
  }
  return sum; // about 0 to 1
}
function wadiHeight(x, z, s, q) {
  const dist = Math.hypot(x, z);
  // flat gravel round the camp, like the flat valley floor in the dunes
  const e = Math.hypot(q / 140, s / (26 + SPREAD * 0.5 + 26 * Math.exp(-(((q - 3) / 26) ** 2))));
  const plot = plotDist(s, q), flat = Math.min(smooth(0.55, 1.4, e), smooth(1.5, 26, plot));
  // away from the camp the riverbed winds between the mountains
  const bend = 60 * sn(q * 0.0032 + 1.3, 0.7) * smooth(60, 380, Math.abs(q));
  const half = 34 + 10 * sn(q * 0.009 + 4.4, 2.0);
  const a = Math.abs(s - bend);
  const wx = x + 40 * sn(x * 0.003 + 2.0, z * 0.003), wz = z + 40 * sn(x * 0.003 - 5.0, z * 0.003 + 1.0);
  const rise = smooth(half, half + 190, a + 18 * sn(wx * 0.01, wz * 0.01));
  const r = ridged(wx, wz), D = DEM[placeKey];
  let H, rel = 0;
  if (D) { // the Hajar as it really stands round Wadi Shawka, crumpled a little more at close range
    rel = Math.max(demRel(D, x, z), 0);
    const rr = smooth(3, 40, rel);
    H = rel + rr * (14 * ridged(wx * 3.1 + 517, wz * 3.1 - 303) - 4);
  } else {
    H = 175 * Math.pow(rise, 1.35) * (0.35 + 0.95 * r);
    if (rise > 0) H += rise * (40 * ridged(wx * 3.1 + 517, wz * 3.1 - 303) - 10); // smaller crests and gullies: crumpled, not smooth
    H += 210 * smooth(520, 1350, -q) * (0.3 + 0.9 * r); // a far range closes the valley to the east; the sunset end stays open
  }
  if (H > 2) { const st = 7.5, f = H / st, fi = Math.floor(f), ff = f - fi; H = lerp(H, (fi + ff * ff * ff) * st, 0.35 * smooth(2, 12, H)); } // ledges
  H += 3.2 * smooth(half * 0.7, half * 1.25, a) * (0.6 + 0.4 * sn(x * 0.02, z * 0.02)); // scree and gravel banks
  const ch = s - bend - 9 * sn(q * 0.021 + 0.5, 3.0); // braided channels in the bed
  H -= 0.35 * Math.exp(-((ch / 3.2) ** 2)) + 0.25 * Math.exp(-(((ch + 14) / 2.5) ** 2));
  H += 0.12 * sn(x * 0.09, z * 0.09) + 0.05 * sn(x * 0.4, z * 0.4);
  const pan = 0.03 * sn(x * 0.21, z * 0.21) * smooth(2.5, 7, dist) * smooth(0, 2, plot);
  const rk = D ? smooth(2, 14, rel) : smooth(0.03, 0.2, rise);
  lastTone = D ? rk : rk + smooth(520, 900, -q) * (1 - rk); // where the rock starts; the shader adds the steep slopes
  return H * flat + pan * (1 - flat);
}

// ---------------------------------------------------------------- sun & moon (Doha, early December)
const LAT = 25.29 * D2R, DEC = -22.3 * D2R, SOLAR_NOON = 11.5;
function sunAt(hours) {
  const H = (hours - SOLAR_NOON) * 15 * D2R;
  const sinEl = Math.sin(LAT) * Math.sin(DEC) + Math.cos(LAT) * Math.cos(DEC) * Math.cos(H);
  const el = Math.asin(sinEl);
  const cosAz = clamp((Math.sin(DEC) - sinEl * Math.sin(LAT)) / (Math.cos(el) * Math.cos(LAT)), -1, 1);
  let az = Math.acos(cosAz);
  if (H > 0) az = 2 * Math.PI - az;
  return { el, az };
}
// azimuth from north, clockwise; north is -z, east is +x
const dirFrom = (el, az, out) => out.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));

const SKY_KEYS = [
  [-90, '#050a1d', '#0f1a36', '#000000'],
  [-16, '#071230', '#18264a', '#000000'],
  [-9, '#0e1a42', '#2a3560', '#180a14'],
  [-5, '#1b2b5c', '#6d5a7c', '#4a2018'],
  [-1.5, '#2f4680', '#c97a62', '#a8441c'],
  [1, '#4268a3', '#eda068', '#ff7a30'],
  [4, '#4b77b6', '#f2bd86', '#ff9440'],
  [10, '#3f76c2', '#ecdcc0', '#ffaa60'],
  [25, '#2e6bc6', '#e4dccb', '#ffd9a8'],
  [90, '#2160c0', '#dcd8cb', '#ffeed4'],
].map(([el, zen, hor, glow]) => ({ el, zen: new THREE.Color(zen), hor: new THREE.Color(hor), glow: new THREE.Color(glow) }));
const SUN_KEYS = [
  [-2, '#ff5a20', 0], [0, '#ff7436', 0.8], [2.5, '#ff9850', 1.9], [6, '#ffbd7a', 2.9],
  [12, '#ffdcae', 3.6], [25, '#fff0da', 4.2], [90, '#fff7ec', 4.5],
].map(([el, col, I]) => ({ el, col: new THREE.Color(col), I }));
const MOON_COL = new THREE.Color('#a9bde8');
function sampleKeys(keys, el) {
  if (el <= keys[0].el) return [0, 0];
  for (let i = 0; i < keys.length - 1; i++) if (el <= keys[i + 1].el) return [i, (el - keys[i].el) / (keys[i + 1].el - keys[i].el)];
  return [keys.length - 2, 1];
}

// ---------------------------------------------------------------- shared uniforms
const HF_N = 512, HF_HALF = 400;
const U = {
  uHeightTex: { value: null },
  uHeightRect: { value: new THREE.Vector4(-HF_HALF, -HF_HALF, HF_HALF * 2, 60) },
  uKeyDir: { value: new THREE.Vector3(0, 1, 0) },
  uLampPos: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) }, // view space xyz, range
  uLampCol: { value: Array.from({ length: 8 }, () => new THREE.Vector3()) }, // colour x intensity
  uHfSteps: { value: 46 }, // a uniform loop bound: the shader compiler can't unroll it, so every material compiles far faster
  uKeyCol: { value: new THREE.Color() },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunGlow: { value: new THREE.Color() },
  uSandA: { value: new THREE.Color() },
  uSandB: { value: new THREE.Color() },
  uSparkle: { value: 1 },
  uZenith: { value: new THREE.Color() },
  uHorizon: { value: new THREE.Color() },
  uSunDisk: { value: 1 },
  uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
  uMoonVis: { value: 0 },
  uNight: { value: 0 },
  uGround: { value: new THREE.Color() },
  uEnvPass: { value: 0 },
  uBandN: { value: new THREE.Vector3(0.35, 0.55, -0.76).normalize() },
  uBelt: { value: new THREE.Color() },
  uTime: { value: 0 },
  uPixelRatio: { value: 1 },
  uRipple: { value: 1 }, // wind ripples in the sand (none on gravel)
  uRock: { value: 0 }, // 1 in the wadi: gravel bed and layered rock instead of sand
  uRockA: { value: new THREE.Color() },
  uRockB: { value: new THREE.Color() },
  uWet: { value: new THREE.Vector2(-1000, 0) }, // water level, and how far above it the sand is damp
  uPaths: { value: Array.from({ length: 64 }, () => new THREE.Vector4(1e5, 1e5, 1e5, 1e5)) }, // trodden paths: segments x0 z0 x1 z1, world metres
  uPathN: { value: 0 },
  uTrack: { value: new THREE.Vector4(0, 0, 1, 1) }, // the race track: world centre x and z, half the straight, radius of the bends
  uTrackB: { value: new THREE.Vector4(1, 0, 0, 0) }, // its half width; w is 1 where there is one
  uWetK: { value: new THREE.Vector2() }, // how wet the rain has made things, and how hard it is falling
  uRoof: { value: null }, // the height of the highest roof over each spot in the village
  uRoofR: { value: new THREE.Vector4(0, 0, 0, -1e5) }, // where that map lies: corner x z, 1 over its size, the height it counts from
  uCloud: { value: 0 }, uCloudC: { value: new THREE.Color() }, // overcast
  uFlash: { value: new THREE.Vector4(1, 0, 0, 0) }, // lightning: the way it lies x z, how bright, its shape
  uStarK: { value: 1 },
};

// ---------------------------------------------------------------- GLSL
// Dune self-shadowing: march toward the key light through a heightfield of the dunes.
const SHADOW_GLSL = /* glsl */ `
uniform vec4 uLampPos[8];
uniform vec3 uLampCol[8];
uniform sampler2D uHeightTex;
uniform vec4 uHeightRect;
uniform vec3 uKeyDir;
uniform int uHfSteps;
uniform vec2 uWetK;
uniform sampler2D uRoof;
uniform vec4 uRoofR;
varying vec3 vWPos;
float openSky(vec3 p) { // 1 in the open, 0 under a roof
  vec2 uv = (p.xz - uRoofR.xy) * uRoofR.z; float k = 0.16 * uRoofR.z, y = p.y + 0.25 - uRoofR.w;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return 1.0;
  return 0.25 * (step(texture2D(uRoof, uv + vec2(k, k)).r, y) + step(texture2D(uRoof, uv + vec2(-k, k)).r, y) + step(texture2D(uRoof, uv + vec2(k, -k)).r, y) + step(texture2D(uRoof, uv - vec2(k, k)).r, y));
}
float terrainShadow(vec3 wp) {
  vec3 L = normalize(uKeyDir);
  if (L.y <= 0.003) return 1.0;
  float t = 0.3;
  float res = 1.0;
  for (int i = 0; i < uHfSteps; i++) {
    vec3 p = wp + L * t;
    vec2 uv = (p.xz - uHeightRect.xy) / uHeightRect.z;
    if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0 || p.y > uHeightRect.w) break;
    float dh = p.y - texture2D(uHeightTex, uv).r + 0.06;
    res = min(res, clamp(9.0 * dh / t + 0.5, 0.0, 1.0));
    if (res < 0.003) break;
    t += max(0.3, t * 0.11);
  }
  return smoothstep(0.0, 1.0, res);
}
`;
const LB_TARGET = 'getDirectionalLightInfo( directionalLight, directLight );';
const LB_PATCHED = THREE.ShaderChunk.lights_fragment_begin.includes(LB_TARGET)
  ? THREE.ShaderChunk.lights_fragment_begin.replace(LB_TARGET, LB_TARGET + '\n\t\tdirectLight.color *= hfShadow;')
  : null;
const LAMP_GLSL = `
	{ // lamplight from the homes, diffuse only
		for (int i = 0; i < 8; i++) {
			if (uLampCol[i].r + uLampCol[i].g + uLampCol[i].b <= 0.0) continue;
			vec3 lv = uLampPos[i].xyz - geometryPosition;
			float ld = length(lv);
			float la = getDistanceAttenuation(ld, uLampPos[i].w, 2.0);
			if (la <= 0.0) continue;
			reflectedLight.directDiffuse += uLampCol[i] * (la * saturate(dot(normal, lv / ld))) * BRDF_Lambert(material.diffuseColor);
		}
	}`;
const LB_FULL = (LB_PATCHED || '#include <lights_fragment_begin>') + LAMP_GLSL;
const LIGHTS_END_FALLBACK = '#include <lights_fragment_end>\n\treflectedLight.directDiffuse *= hfShadow;\n\treflectedLight.directSpecular *= hfShadow;';

const TERRAIN_PARS = /* glsl */ `
uniform vec3 uKeyCol;
uniform vec3 uSunDir;
uniform vec3 uSunGlow;
uniform vec3 uSandA;
uniform vec3 uSandB;
uniform float uSparkle;
uniform float uRipple;
uniform float uRock;
uniform vec3 uRockA;
uniform vec3 uRockB;
uniform vec2 uWet;
uniform vec4 uPaths[64];
uniform int uPathN;
uniform vec4 uTrack;
uniform vec4 uTrackB;
uniform float uTime;
varying float vTone;
vec3 hash33(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float vn2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), f.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), f.x), f.y);
}
// scattered round pebbles: x is the pebble's own random value, y the distance from its centre over
// its radius (under 1 means inside it), z its radius in cells
vec3 pebble(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  float best = 8.0, id = 0.0, rad = 0.3;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y)), o = i + g;
    float r = 0.16 + 0.3 * hash12(o + 5.3);
    float d = length(g + 0.2 + 0.6 * hash22(o) - f) / r;
    if (d < best) { best = d; id = hash12(o + 17.0); rad = r; }
  }
  return vec3(id, best, rad);
}
// how trodden the ground is here: 1 on a path between the tents and the well, fading off its edges
float pathWear(vec2 p) {
  float best = 1e5;
  for (int i = 0; i < 64; i++) {
    if (i >= uPathN) break;
    vec4 sg = uPaths[i]; vec2 a = sg.xy, ab = sg.zw - sg.xy;
    float t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0);
    best = min(best, length(p - a - ab * t));
  }
  float wob = 0.38 + 0.28 * vn2(p * 0.35); // paths widen and narrow as feet wander
  return (1.0 - smoothstep(wob * 0.4, wob * 1.4, best)) * (0.65 + 0.35 * vn2(p * 1.3 + 4.0));
}
`;
const TERRAIN_COLOR = /* glsl */ `
float camDist = length(vWPos - cameraPosition);
float grain = mix(1.0, 0.93 + 0.1 * vn2(vWPos.xz * 55.0) + 0.04 * vn2(vWPos.xz * 140.0 + 3.1), 1.0 - smoothstep(4.0, 16.0, camDist)); // soft grain, no square texels
float sTone = uRock > 1.5 ? 0.2 + 0.42 * vn2(vWPos.xz * 0.004 + 5.0) + 0.24 * vn2(vWPos.xz * 0.017 - 2.0) + 0.12 * vn2(vWPos.xz * 0.06 + 1.0) : vTone; // the canyon's tone marks its rock, so its sand gets its own
diffuseColor.rgb = mix(uSandA, uSandB, sTone) * grain;
`;
// Wind ripples, built into the normal (no geometry), with their real slope so light rakes them.
const TERRAIN_NORMAL = /* glsl */ `
vec3 sandGeoNW = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
vec3 sandNW = sandGeoNW;
float ripTone = 0.0, leeK = 0.0, wearK = 0.0;
float trkK = 0.0, roadK = 0.0, trkDR = 0.0;
{
  vec2 Wd = vec2(${CW.toFixed(5)}, ${SW.toFixed(5)});
  vec2 Wp = vec2(-Wd.y, Wd.x);
  float al = dot(vWPos.xz, Wd);
  float ac = dot(vWPos.xz, Wp);
  float a1 = ac * 0.9 + 1.7 * sin(al * 0.37);
  float a2 = ac * 0.23 - al * 0.11;
  float warp = 0.55 * sin(a1) + 1.3 * sin(a2);
  float dWac = 0.495 * cos(a1) + 0.299 * cos(a2);
  float dWal = 0.346 * cos(a1) * cos(al * 0.37) - 0.143 * cos(a2);
  float ph = al * 13.0 + warp * 2.2;
  vec2 gph = Wd * (13.0 + 2.2 * dWal) + Wp * (2.2 * dWac);
  float aa = clamp(1.0 - fwidth(ph) * 0.45, 0.0, 1.0);
  leeK = smoothstep(0.06, 0.26, dot(sandGeoNW.xz, Wd)) * (1.0 - smoothstep(0.84, 0.97, sandGeoNW.y)); // the slip face: steep and facing downwind
  float flatness = smoothstep(0.55, 0.85, sandGeoNW.y) * (1.0 - leeK);
  wearK = (uRock < 0.5 || uRock > 1.5) ? pathWear(vWPos.xz) * (1.0 - smoothstep(90.0, 220.0, camDist)) : 0.0;
  flatness *= 1.0 - wearK; // feet and hooves flatten the ripples
  vec2 trkG = vec2(0.0);
  if (uTrackB.w > 0.5) { // the race track: groomed sand between the rails, the asphalt road inside them
    vec2 tsA = Wd, tqA = Wp, td = vWPos.xz - uTrack.xy;
    float tu = dot(td, tsA), tv = dot(td, tqA), tx = max(abs(tv) - uTrack.z, 0.0), tl = max(length(vec2(tu, tx)), 1e-3);
    trkDR = tl - uTrack.w;
    float Wh = uTrackB.x;
    trkK = 1.0 - smoothstep(Wh - 0.1, Wh + 0.2, abs(trkDR));
    roadK = smoothstep(-Wh - 6.5, -Wh - 6.3, trkDR) * (1.0 - smoothstep(-Wh - 2.2, -Wh - 2.0, trkDR));
    flatness *= 1.0 - max(trkK, roadK);
    // fine lines raked along it by the harrow after every race
    float hp = trkDR * 19.0 + 1.6 * vn2(vec2(tv * 0.03, trkDR * 0.4));
    float hk = trkK * clamp(1.0 - fwidth(hp) * 0.5, 0.0, 1.0) * (1.0 - smoothstep(10.0, 35.0, camDist));
    trkG = ((tu * tsA + tx * sign(tv) * tqA) / tl) * (0.0045 * 19.0 * cos(hp) * hk);
  }
  float amp = 0.0105 * aa * flatness * (1.0 - smoothstep(30.0, 90.0, camDist)) * uRipple;
  ripTone = (cos(ph) * 0.6 + 0.4 * cos(2.0 * ph + 1.0)) * clamp(1.0 - fwidth(ph) * 0.25, 0.0, 1.0) * flatness * uRipple * (1.0 - smoothstep(60.0, 160.0, camDist));
  float dfd = cos(ph) + 0.5 * cos(2.0 * ph);
  vec2 rg = gph * (amp * dfd) + trkG;
  sandNW = normalize(sandGeoNW + vec3(-rg.x, 0.0, -rg.y));
  normal = normalize((viewMatrix * vec4(sandNW, 0.0)).xyz);
}
`;
// What each place does to the ground: in the wadi a pebbly gravel bed and layered rock on the
// mountains (bumped through the normal); by water, sand that turns dark and glossy where it is damp.
const TERRAIN_PLACE = /* glsl */ `
if (uRock > 0.5 && uRock < 1.5) {
  float rk = clamp(max(1.0 - smoothstep(0.62, 0.86, sandGeoNW.y), vTone * 0.8), 0.0, 1.0);
  float nearG = 1.0 - smoothstep(4.0, 16.0, camDist);
  float mott = vn2(vWPos.xz * 0.23) * 0.65 + vn2(vWPos.xz * 1.9) * 0.35;
  vec3 grav = mix(uSandA, uSandB, mott) * (0.84 + 0.26 * vn2(vWPos.xz * 0.045 + 3.0));
  float silt = smoothstep(-0.1, -0.26, vWPos.y) * (1.0 - rk); // the channels carry pale sand, not pebbles
  grav = mix(grav, uSandB * 1.06, silt * 0.75);
  float bh = 0.0;
  if (nearG > 0.0) { // up close: big pebbles scattered on the sand, small gravel between them
    vec3 pa = pebble(vWPos.xz * 4.5), pb = pebble(vWPos.xz * 11.0 + 7.3);
    float has = step(0.5, pa.x) * (1.0 - silt * 0.8);
    float inA = (1.0 - smoothstep(0.8, 1.0, pa.y)) * has;
    float inB = (1.0 - smoothstep(0.75, 1.0, pb.y)) * (1.0 - inA) * (1.0 - silt);
    vec3 sA = pa.x < 0.72 ? vec3(0.36, 0.33, 0.29) : (pa.x < 0.9 ? vec3(0.24, 0.17, 0.11) : vec3(0.12, 0.1, 0.09));
    vec3 sB = mix(vec3(0.34, 0.31, 0.27), vec3(0.2, 0.15, 0.11), pb.x);
    float shadeA = 1.0 - 0.22 * has * (smoothstep(1.35, 1.0, pa.y) - inA); // a little shade round each big pebble
    grav = mix(grav * mix(1.0, shadeA, nearG), sA * (0.88 + 0.24 * vn2(vWPos.xz * 60.0)), inA * nearG);
    grav = mix(grav, sB, inB * nearG * 0.6);
    // soft domes: flat on top, easing into the sand at the edge
    bh = nearG * (inA * smoothstep(1.0, 0.15, pa.y) * pa.z * 0.11 + inB * smoothstep(1.0, 0.15, pb.y) * pb.z * 0.04);
  }
  // rock in layers of uneven thickness, dipping a little; dark varnish on the steep faces, dust on the ledges
  float band = (vWPos.y + 0.18 * vWPos.x - 0.07 * vWPos.z) * 0.22 + 1.6 * vn2(vWPos.xz * 0.013);
  float layer = vn2(vec2(band, 1.7)) * 0.7 + vn2(vec2(band * 3.1, 8.3)) * 0.3;
  vec3 rockC = mix(uRockA, uRockB, smoothstep(0.22, 0.78, layer));
  float steep = 1.0 - smoothstep(0.5, 0.85, sandGeoNW.y);
  rockC *= mix(1.06, 0.7, steep);
  rockC = mix(rockC, mix(uSandA, uSandB, 0.5) * 0.92, (1.0 - steep) * 0.35);
  rockC *= 0.84 + 0.32 * vn2(vec2(vWPos.x + vWPos.y * 0.7, vWPos.z) * 0.9);
  diffuseColor.rgb = mix(grav, rockC, rk) * grain;
  float bfar = 1.0 - smoothstep(25.0, 160.0, camDist);
  bh = bh * (1.0 - rk) + rk * bfar * (vn2(vWPos.xz * 1.3 + vWPos.y * 0.5) * 0.22 + vn2(vWPos.xz * 5.1 - vWPos.y) * 0.06);
  vec3 dpx = dFdx(vWPos), dpy = dFdy(vWPos);
  float dhx = dFdx(bh), dhy = dFdy(bh);
  vec3 r1 = cross(dpy, sandNW), r2 = cross(sandNW, dpx);
  float det = dot(dpx, r1);
  sandNW = normalize(abs(det) * sandNW - sign(det) * (dhx * r1 + dhy * r2));
  normal = normalize((viewMatrix * vec4(sandNW, 0.0)).xyz);
  roughnessFactor = mix(0.92, 0.84, rk);
}
if (uRock < 0.5 || uRock > 1.5) {
  vec2 Wd2 = vec2(${CW.toFixed(5)}, ${SW.toFixed(5)}), Wp2 = vec2(-Wd2.y, Wd2.x);
  float al2 = dot(vWPos.xz, Wd2), ac2 = dot(vWPos.xz, Wp2);
  float mott = vn2(vWPos.xz * 0.011 + 3.7) * 0.55 + vn2(vWPos.xz * 0.047 - 1.3) * 0.3 + vn2(vWPos.xz * 0.21 + 9.1) * 0.15;
  vec3 sc = diffuseColor.rgb * (0.9 + 0.2 * mott);
  sc = mix(sc, sc * vec3(1.03, 0.97, 0.92), leeK * 0.75); // slip faces: deeper and warmer, coarser grains roll down there
  float streak = vn2(vec2(ac2 * 1.6, al2 * 0.12)) * 0.6 + vn2(vec2(ac2 * 5.0, al2 * 0.4)) * 0.4;
  sc *= 1.0 + leeK * (streak - 0.5) * 0.2 * (1.0 - smoothstep(80.0, 260.0, camDist)); // avalanche streaks down them
  sc *= 1.0 + ripTone * 0.05; // ripple crests catch a little more light, even where they're too small to shade
  float hollow = smoothstep(0.4, 0.18, sTone) * smoothstep(0.9, 0.98, sandGeoNW.y);
  sc = mix(sc, sc * vec3(0.92, 0.92, 0.93) + vec3(0.035, 0.032, 0.03), hollow * (0.35 + 0.4 * vn2(vWPos.xz * 0.4))); // crusted, duller ground between the dunes
  float crest = smoothstep(0.62, 0.86, sTone) * (1.0 - leeK);
  sc *= 1.0 + 0.05 * crest; // wind-scoured, paler near the crests
  if (wearK > 0.0) { // trodden sand: churned, a little darker and greyer, pocked with old footprints
    float pock = vn2(vWPos.xz * 7.0) * 0.6 + vn2(vWPos.xz * 19.0 + 2.0) * 0.4;
    sc = mix(sc, sc * vec3(0.92, 0.89, 0.86) * (0.92 + 0.14 * pock), wearK * 0.55);
  }
  if (trkK + roadK > 0.0) {
    float Wh = uTrackB.x, n1 = vn2(vWPos.xz * 0.7) * 0.5 + vn2(vWPos.xz * 2.9 + 7.0) * 0.5;
    vec3 tc = mix(uSandA, uSandB, 0.55) * vec3(1.0, 0.93, 0.86) * (0.93 + 0.07 * n1); // groomed sand: even, a little darker and redder
    float hoof = (1.0 - smoothstep(2.6, 3.9, abs(trkDR))) * (1.0 - smoothstep(4.0, 28.0, camDist));
    float pk = vn2(vWPos.xz * 5.5) * 0.6 + vn2(vWPos.xz * 14.0 + 3.0) * 0.4;
    tc *= 1.0 - hoof * 0.16 * smoothstep(0.5, 0.85, pk); // cut up by the hooves where the camels run
    tc = mix(tc, sc * 1.05, smoothstep(Wh - 1.1, Wh - 0.15, abs(trkDR)) * 0.55); // loose sand thrown up against the rails
    sc = mix(sc, tc, trkK);
    vec3 ap = vec3(0.4, 0.345, 0.285) * (0.9 + 0.14 * vn2(vWPos.xz * 2.2)) * (0.95 + 0.1 * vn2(vWPos.xz * 31.0)); // sun-bleached asphalt
    ap = mix(ap, sc * 0.7, 0.38); // filmed with fine dust
    float edge = min(trkDR + Wh + 6.4, -Wh - 2.1 - trkDR); // how far in from the road's edge
    float drift = clamp(smoothstep(0.62, 0.9, vn2(vWPos.xz * 0.3 + 2.0)) * 0.35 + (1.0 - smoothstep(0.0, 0.5, edge)) * 0.85, 0.0, 1.0); // sand blown over the asphalt
    sc = mix(sc, mix(ap, sc, drift), roadK);
  }
  diffuseColor.rgb = sc;
}
if (uRock > 1.5) { // Wadi Rum: sandstone walls standing straight out of the sand
  float steep = 1.0 - smoothstep(0.42, 0.8, sandGeoNW.y);
  float rk = clamp(vTone * (0.55 + 0.45 * steep) + steep * smoothstep(0.02, 0.25, vTone), 0.0, 1.0);
  float hy = vWPos.y;
  // red-brown sandstone low down, pale buff above, in beds of uneven thickness
  float bed = hy * 0.16 + 1.3 * vn2(vWPos.xz * 0.011);
  float layer = vn2(vec2(bed, 2.3)) * 0.7 + vn2(vec2(bed * 3.3, 6.1)) * 0.3;
  float up = smoothstep(150.0, 260.0, hy + 60.0 * vn2(vWPos.xz * 0.004 + 1.7));
  vec3 rockC = mix(mix(uRockA, uRockA * vec3(1.28, 1.12, 1.0), layer), mix(uRockB * vec3(0.9, 0.85, 0.8), uRockB, layer), up);
  // desert varnish: dark streaks running down the steep faces
  float vs = vn2(vec2((vWPos.x - vWPos.z) * 0.11, hy * 0.008)) * 0.65 + vn2(vec2((vWPos.x + vWPos.z) * 0.4, hy * 0.03)) * 0.35;
  rockC *= mix(1.0, 0.5, smoothstep(0.58, 0.86, vs) * steep);
  rockC *= mix(1.04, 0.8, steep);
  rockC = mix(rockC, diffuseColor.rgb * 0.95, (1.0 - steep) * (1.0 - steep) * 0.45 * (1.0 - 0.6 * up)); // sand lying on the ledges
  rockC *= 0.86 + 0.28 * vn2(vec2(vWPos.x + hy * 0.6, vWPos.z) * 0.7);
  diffuseColor.rgb = mix(diffuseColor.rgb, rockC * grain, rk);
  float bfar = 1.0 - smoothstep(30.0, 220.0, camDist);
  float bh = rk * bfar * (vn2(vWPos.xz * 0.9 + hy * 0.4) * 0.35 + vn2(vWPos.xz * 3.7 - hy) * 0.08);
  vec3 dpx = dFdx(vWPos), dpy = dFdy(vWPos);
  float dhx = dFdx(bh), dhy = dFdy(bh);
  vec3 r1 = cross(dpy, sandNW), r2 = cross(sandNW, dpx);
  float det = dot(dpx, r1);
  sandNW = normalize(abs(det) * sandNW - sign(det) * (dhx * r1 + dhy * r2));
  normal = normalize((viewMatrix * vec4(sandNW, 0.0)).xyz);
  roughnessFactor = mix(roughnessFactor, 0.86, rk);
}
if (uWet.y > 0.0) {
  float wet = smoothstep(uWet.x + uWet.y, uWet.x + 0.03, vWPos.y);
  diffuseColor.rgb *= 1.0 - 0.42 * wet;
  roughnessFactor = mix(roughnessFactor, 0.32, wet);
}
if (uWetK.x > 0.0) { // rain: the sand goes dark, and water stands in the flat places
  float ow = uWetK.x * openSky(vWPos + vec3(vn2(vWPos.xz * 2.7) - 0.5, 0.0, vn2(vWPos.zx * 2.7 + 5.0) - 0.5) * 0.7), pn = vn2(vWPos.xz * 0.16 + 11.0) * 0.55 + vn2(vWPos.xz * 0.55 + 3.0) * 0.32 + vn2(vWPos.xz * 2.1) * 0.13;
  float pud = smoothstep(0.0, 0.16, pn - mix(0.95, 0.585, ow)) * smoothstep(0.955, 0.992, sandGeoNW.y) * ow;
  float damp = ow * (0.8 + 0.2 * smoothstep(0.3, 0.6, pn));
  diffuseColor.rgb *= mix(vec3(1.0), vec3(0.52, 0.48, 0.45), damp);
  roughnessFactor = mix(roughnessFactor, 0.52, damp * 0.8);
  pud *= mix(1.0, 0.45, smoothstep(30.0, 140.0, camDist)); // far off, the wet sand between them breaks the shine up
  if (pud > 0.0) {
    vec2 rip = vec2(0.0); float rk = uWetK.y * (1.0 - smoothstep(9.0, 24.0, camDist));
    if (rk > 0.0) for (int i = 0; i < 2; i++) { // rings where the drops land
      vec2 gp = vWPos.xz * 3.1 + float(i) * 7.7, id = floor(gp), f = fract(gp); float h = hash12(id + float(i) * 31.0), tt = uTime * 1.3 + h * 9.0, ph = fract(tt);
      vec2 c = 0.3 + 0.4 * hash22(id + floor(tt) * 3.7), d = f - c; float l = length(d) + 1e-4, w = (l - ph * 0.42) * 30.0;
      rip += (d / l) * sin(w) * exp(-w * w * 0.12) * (1.0 - ph) * smoothstep(0.5, 0.35, l);
    }
    sandNW = normalize(mix(sandNW, normalize(vec3(rip.x * 0.32 * rk, 1.0, rip.y * 0.32 * rk)), pud));
    normal = normalize((viewMatrix * vec4(sandNW, 0.0)).xyz);
    diffuseColor.rgb *= 1.0 - 0.42 * pud; roughnessFactor = mix(roughnessFactor, 0.07, pud);
  }
}
`;
// Glints off single grains, and a soft rim at grazing angles.
const TERRAIN_SPARKLE = /* glsl */ `
{
  vec3 Vw = normalize(cameraPosition - vWPos);
  vec3 Lw = normalize(uKeyDir);
  float lit = hfShadow * step(0.0, Lw.y);
  vec3 cr = hash33(floor(vWPos * 62.0));
  if (cr.x > 0.8) {
    vec3 gN = normalize(sandNW + (cr - 0.5) * 1.5);
    float sp = pow(max(dot(gN, normalize(Lw + Vw)), 0.0), 520.0);
    sp *= (1.0 - smoothstep(5.0, 34.0, camDist)) * smoothstep(0.02, 0.3, dot(sandNW, Lw));
    outgoingLight += uKeyCol * sp * 3.5 * lit * uSparkle;
  }
  // sunlight bounced off the lit sand around fills the shadows with warm light (sand reflects a lot of it)
  float shadeK = (1.0 - lit * smoothstep(0.0, 0.25, dot(sandNW, Lw))) * step(0.0, Lw.y);
  outgoingLight += uKeyCol * diffuseColor.rgb * mix(vec3(0.62), diffuseColor.rgb, 0.4) * 0.09 * shadeK * smoothstep(-0.05, 0.2, Lw.y);
  float rim = pow(1.0 - max(dot(sandNW, Vw), 0.0), 5.0);
  outgoingLight += uKeyCol * diffuseColor.rgb * rim * 0.05 * lit;
}
`;
// Fog that picks up the sun's glow, so far dunes melt into the sky without a seam.
const TERRAIN_FOG = /* glsl */ `
#ifdef USE_FOG
{
  vec3 fdir = normalize(vWPos - cameraPosition);
  float fmu = max(dot(fdir, uSunDir), 0.0);
  vec3 fcol = fogColor + uSunGlow * (pow(fmu, 6.0) * 0.35 + pow(fmu, 48.0) * 0.8);
  #ifdef FOG_EXP2
  float fogFactor = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
  #else
  float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
  #endif
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fcol, fogFactor);
}
#endif
`;
const SKY_FRAG = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSunDir;
uniform vec3 uSunGlow;
uniform float uSunDisk;
uniform vec3 uMoonDir;
uniform float uMoonVis;
uniform float uNight;
uniform vec3 uGround;
uniform float uEnvPass;
uniform vec3 uBandN;
uniform vec3 uBelt;
uniform float uTime;
uniform float uCloud;
uniform vec3 uCloudC;
uniform vec4 uFlash;
varying vec3 vDir;
float h13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h13(i), h13(i + vec3(1.0, 0.0, 0.0)), f.x), mix(h13(i + vec3(0.0, 1.0, 0.0)), h13(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
             mix(mix(h13(i + vec3(0.0, 0.0, 1.0)), h13(i + vec3(1.0, 0.0, 1.0)), f.x), mix(h13(i + vec3(0.0, 1.0, 1.0)), h13(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z);
}
float jag(float y, float s) { float i = floor(y); return mix(h13(vec3(i, s, 2.0)), h13(vec3(i + 1.0, s, 2.0)), y - i) - 0.5; } // a crooked line
float fbm(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + 1.7; a *= 0.5; } return s; }
// A high, thin layer: cirrus streaks drawn out by the wind, and a few small puffs. Mostly clear, as a
// desert sky is; they catch the colour of the low sun and go dark grey-blue under the moon.
float clouds(vec3 d) {
  vec2 cp = d.xz / (d.y + 0.07);
  vec2 q = cp * 0.8 + vec2(uTime * 0.005, uTime * 0.0018);
  vec2 qs = vec2(q.x * 0.38 + q.y * 0.22, q.y * 1.7 - q.x * 0.32);
  float cirrus = smoothstep(0.56, 0.86, fbm(vec3(qs * 1.25, 2.0))) * (0.45 + 0.55 * fbm(vec3(q * 7.0, 7.0)));
  float puffs = smoothstep(0.64, 0.82, fbm(vec3(q * 2.1 + 13.0, 5.0)));
  return clamp(cirrus * 0.75 + puffs * 0.5, 0.0, 1.0) * smoothstep(0.015, 0.16, d.y);
}
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  float hh = max(h, 0.0);
  vec3 col = mix(uHorizon, uZenith, pow(hh, 0.55));
  col = mix(col, uHorizon, exp(-hh * 16.0) * 0.55);
  col = mix(col, uHorizon * vec3(1.04, 0.96, 0.86), exp(-hh * 42.0) * 0.4 * (1.0 - uNight)); // the dust layer: a brownish band hugging the horizon
  vec2 sh = normalize(uSunDir.xz + 1e-5);
  float anti = max(dot(normalize(d.xz + 1e-5), -sh), 0.0);
  col += uBelt * anti * smoothstep(0.0, 0.07, hh) * (1.0 - smoothstep(0.07, 0.28, hh));
  float mu = max(dot(d, uSunDir), 0.0);
  col += uSunGlow * (pow(mu, 6.0) * 0.35 + pow(mu, 48.0) * 0.8);
  if (h > 0.0) {
    col += uSunGlow * 28.0 * uSunDisk * smoothstep(0.99990, 0.99996, mu);
    float cl = clouds(d) * (1.0 - 0.75 * uNight);
    if (cl > 0.001) {
      vec3 base = mix(uZenith, uHorizon, 0.65) * 1.3 + vec3(0.05) * (1.0 - uNight);
      vec3 ccol = base + uSunGlow * (0.22 + 1.1 * pow(mu, 3.0)) * (1.0 - 0.45 * cl);
      col = mix(col, ccol, cl * 0.82);
    }
    float bd = dot(d, uBandN);
    float band = exp(-bd * bd * 30.0) * (0.25 + 0.75 * fbm(d * 7.0)) * (0.55 + 0.45 * fbm(d * 19.0 + 4.0));
    col += vec3(0.62, 0.66, 0.82) * band * 0.05 * uNight * smoothstep(0.0, 0.16, h);
    if (uMoonVis > 0.0) {
      float mm = dot(d, uMoonDir);
      vec3 mr = d - uMoonDir * mm;
      float disk = smoothstep(0.9999406, 0.999949, mm); // a crisp edge: the long lens shows it
      float maria = (1.0 - 0.5 * smoothstep(0.44, 0.6, fbm(mr * 380.0 + 3.0))) * (0.94 + 0.06 * fbm(mr * 2400.0)) * (0.82 + 0.18 * sqrt(max(0.0, 1.0 - dot(mr, mr) / 1.1e-4))); // dark seas on the bright highlands, a little darker at the rim
      vec3 moonTint = mix(vec3(1.0, 0.66, 0.42), vec3(1.0, 0.97, 0.9), smoothstep(0.0, 0.16, uMoonDir.y));
      // by day the moon is only a little brighter than the sky around it
      col += moonTint * disk * maria * mix(0.42, 1.1, uNight) * uMoonVis * uSunDisk;
      col += vec3(0.55, 0.62, 0.8) * (pow(max(mm, 0.0), 900.0) * 0.25 + pow(max(mm, 0.0), 40.0) * 0.035) * uMoonVis * mix(0.15, 1.0, uNight);
    }
  }
  if (uCloud > 0.0) { // a low, heavy sky, lit from inside when lightning strikes
    vec2 cp = d.xz / (hh + 0.14);
    float c1 = fbm(vec3(cp * 0.8 + vec2(uTime * 0.02, uTime * 0.008), 3.0)), c2 = fbm(vec3(cp * 2.3 - uTime * 0.012, 9.0));
    vec3 oc = uCloudC * (0.42 + 0.95 * smoothstep(0.25, 0.75, c1 * 0.65 + c2 * 0.35) + 0.3 * exp(-hh * 9.0));
    if (uFlash.z > 0.0 && uEnvPass < 0.5) {
      vec2 dn = normalize(d.xz + 1e-5); float cs = dot(dn, uFlash.xy), sn = dn.x * uFlash.y - dn.y * uFlash.x;
      oc += vec3(0.66, 0.76, 1.0) * uFlash.z * (0.12 + 1.5 * pow(max(cs, 0.0), 22.0) * c1) * exp(-hh * 1.6);
      if (cs > 0.8 && h > -0.05 && h < 0.4) {
        float y = h * 10.0, s = uFlash.w * 57.0;
        float px = 0.075 * jag(y * 0.9, s) + 0.036 * jag(y * 3.3, s + 4.0) + 0.013 * jag(y * 11.0, s + 8.0) + 0.004 * jag(y * 37.0, s + 9.0);
        float fork = 0.12 + 0.16 * fract(s), p2 = px + (fork - h) * (fract(s * 3.3) > 0.5 ? 0.55 : -0.55) + 0.03 * jag(y * 5.0, s + 12.0) + 0.01 * jag(y * 17.0, s + 13.0);
        float b = 0.0009 / (abs(sn - px) + 0.0004) + (h < fork ? 0.00042 / (abs(sn - p2) + 0.0005) : 0.0);
        oc += vec3(0.78, 0.86, 1.0) * (b * b * 5.0 + b * 0.5) * uFlash.z * smoothstep(0.4, 0.33, h);
      }
    }
    col = mix(col, oc, uCloud);
  }
  if (uEnvPass > 0.5 && h < 0.0) col = mix(col, uGround, smoothstep(0.0, -0.2, h));
  gl_FragColor = vec4(col, 1.0);
}
`;

const WET_GLSL = /* glsl */ `
if (uWetK.x > 0.0) { // rained on: whatever faces the sky goes darker and glossier
  float wk = uWetK.x * smoothstep(-0.3, 0.6, (vec4(normal, 0.0) * viewMatrix).y) * openSky(vWPos);
  diffuseColor.rgb *= 1.0 - 0.34 * wk;
  roughnessFactor = mix(roughnessFactor, min(roughnessFactor, 0.36), wk * 0.75);
}
`;
function patchShadow(m) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uHeightTex = U.uHeightTex;
    sh.uniforms.uHeightRect = U.uHeightRect;
    sh.uniforms.uKeyDir = U.uKeyDir; sh.uniforms.uHfSteps = U.uHfSteps; sh.uniforms.uLampPos = U.uLampPos; sh.uniforms.uLampCol = U.uLampCol;
    sh.uniforms.uWetK = U.uWetK; sh.uniforms.uRoof = U.uRoof; sh.uniforms.uRoofR = U.uRoofR;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n\tvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + SHADOW_GLSL)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + WET_GLSL)
      .replace('#include <lights_fragment_begin>', 'float hfShadow = terrainShadow(vWPos);\n' + LB_FULL);
    if (!LB_PATCHED) sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', LIGHTS_END_FALLBACK);
  };
  m.customProgramCacheKey = () => 'hf-shadow-v3';
  return m;
}
const mat = (params, physical = true) => patchShadow(physical ? new THREE.MeshPhysicalMaterial(params) : new THREE.MeshStandardMaterial(params));

function makeTerrainMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.94, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    for (const k of ['uHeightTex', 'uHeightRect', 'uKeyDir', 'uHfSteps', 'uLampPos', 'uLampCol', 'uKeyCol', 'uSunDir', 'uSunGlow', 'uSandA', 'uSandB', 'uSparkle', 'uRipple', 'uRock', 'uRockA', 'uRockB', 'uWet', 'uPaths', 'uPathN', 'uTrack', 'uTrackB', 'uWetK', 'uRoof', 'uRoofR', 'uTime']) sh.uniforms[k] = U[k];
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aTone;\nvarying float vTone;\nvarying vec3 vWPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n\tvTone = aTone;\n#ifdef USE_INSTANCING\n\tvWPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;\n#else\n\tvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\n#endif');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + SHADOW_GLSL + TERRAIN_PARS)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + TERRAIN_COLOR)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + TERRAIN_NORMAL + TERRAIN_PLACE)
      .replace('#include <lights_fragment_begin>', 'float hfShadow = terrainShadow(vWPos + sandGeoNW * 0.1);\n' + LB_FULL)
      .replace('#include <opaque_fragment>', TERRAIN_SPARKLE + '\n#include <opaque_fragment>')
      .replace('#include <fog_fragment>', TERRAIN_FOG);
    if (!LB_PATCHED) sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', LIGHTS_END_FALLBACK);
  };
  m.customProgramCacheKey = () => 'terrain-v7';
  return m;
}

// Water, for the sea and the oasis pool. Its colour comes from how deep it is (read off the ground's
// heightfield), with foam where it laps the shore. Ripples live in the normal; the sky and the sun
// (or the moon) do the rest through the reflections.
const WATER_PARS = /* glsl */ `
uniform vec3 uKeyCol;
uniform vec3 uSunDir;
uniform vec3 uSunGlow;
uniform vec3 uSandB;
uniform float uTime;
uniform float uWaterY;
uniform vec3 uShallow;
uniform vec3 uDeep;
uniform float uFoam;
uniform float uWaveAmp;
uniform float uDepthK;
float wh12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float wn(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(wh12(i), wh12(i + vec2(1.0, 0.0)), u.x), mix(wh12(i + vec2(0.0, 1.0)), wh12(i + vec2(1.0, 1.0)), u.x), u.y);
}
vec3 wnd(vec2 p) { // value noise, and its slope
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f), du = 6.0 * f * (1.0 - f);
  float a = wh12(i), b = wh12(i + vec2(1.0, 0.0)), c = wh12(i + vec2(0.0, 1.0)), d = wh12(i + vec2(1.0, 1.0));
  return vec3(a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y, du * (vec2(b - a, c - a) + (a - b - c + d) * u.yx));
}
`;
const WATER_COLOR = /* glsl */ `
float wCam = length(vWPos - cameraPosition);
vec2 wuv = (vWPos.xz - uHeightRect.xy) / uHeightRect.z;
float inHF = step(0.0, wuv.x) * step(0.0, wuv.y) * step(wuv.x, 1.0) * step(wuv.y, 1.0);
float bed = mix(uWaterY - 40.0, texture2D(uHeightTex, clamp(wuv, 0.0, 1.0)).r, inHF);
float wDepth = max(uWaterY - bed, 0.0);
float tS = exp(-wDepth * uDepthK);
vec3 body = mix(uDeep, uShallow, tS);
body = mix(body, uSandB * 0.9, tS * tS * tS * 0.55); // the sandy bottom shows through at the very edge
float lap = 0.5 + 0.5 * sin(uTime * 1.1 + wn(vWPos.xz * 0.3) * 6.2832);
float foamN = wn(vWPos.xz * 2.6 + vec2(uTime * 0.21, -uTime * 0.13)) * 0.6 + wn(vWPos.xz * 8.0 - vec2(uTime * 0.35, uTime * 0.2)) * 0.4;
float foam = uFoam * smoothstep(0.1 + 0.08 * lap, 0.0, wDepth) * smoothstep(0.3, 0.62, foamN);
diffuseColor.rgb = mix(body, vec3(0.93, 0.95, 0.96), foam);
`;
const WATER_NORMAL = /* glsl */ `
{
  vec2 wp = vWPos.xz;
  float f1 = 1.0 - smoothstep(80.0, 520.0, wCam), f2 = 1.0 - smoothstep(25.0, 160.0, wCam), f3 = 1.0 - smoothstep(8.0, 50.0, wCam);
  vec3 na = wnd(wp * 0.21 + vec2(uTime * 0.05, uTime * 0.035));
  vec3 nb = wnd(wp * 0.73 + vec2(-uTime * 0.12, uTime * 0.09));
  vec3 nc = wnd(wp * 2.3 + vec2(uTime * 0.27, -uTime * 0.22));
  vec2 sl = (na.yz * (0.21 * 0.12) * f1 + nb.yz * (0.73 * 0.035) * f2 + nc.yz * (2.3 * 0.008) * f3) * uWaveAmp;
  vec3 wN = normalize(vec3(-sl.x, 1.0, -sl.y));
  normal = normalize((viewMatrix * vec4(wN, 0.0)).xyz);
  roughnessFactor = mix(mix(0.045, 0.14, smoothstep(40.0, 600.0, wCam)), 0.7, foam);
}
`;
// Light that enters the shallows and comes back up off the sandy bottom. Refraction steepens a low
// sun under water, so this hardly fades toward sunset: it keeps the shallows turquoise then.
const WATER_SCATTER = /* glsl */ `
outgoingLight += diffuseColor.rgb * uKeyCol * (0.2 * tS * (1.0 - foam)) * hfShadow * step(0.0, uKeyDir.y);
`;
function makeWaterMaterial(o) {
  const own = {
    uWaterY: { value: o.y }, uShallow: { value: new THREE.Color(o.shallow) }, uDeep: { value: new THREE.Color(o.deep) },
    uFoam: { value: o.foam }, uWaveAmp: { value: o.wave }, uDepthK: { value: o.depthK },
  };
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.05, metalness: 0, envMapIntensity: o.env });
  m.onBeforeCompile = (sh) => {
    for (const k of ['uHeightTex', 'uHeightRect', 'uKeyDir', 'uHfSteps', 'uLampPos', 'uLampCol', 'uKeyCol', 'uSunDir', 'uSunGlow', 'uSandB', 'uTime']) sh.uniforms[k] = U[k];
    Object.assign(sh.uniforms, own);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n\tvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + SHADOW_GLSL + WATER_PARS)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + WATER_COLOR)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + WATER_NORMAL)
      .replace('#include <lights_fragment_begin>', 'float hfShadow = terrainShadow(vWPos);\n' + LB_FULL)
      .replace('#include <opaque_fragment>', WATER_SCATTER + '\n#include <opaque_fragment>')
      .replace('#include <fog_fragment>', TERRAIN_FOG);
    if (!LB_PATCHED) sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', LIGHTS_END_FALLBACK);
  };
  m.customProgramCacheKey = () => 'water-v2';
  // three.js only honours envMapIntensity when the material holds its own envMap (with scene.environment
  // it uses scene.environmentIntensity), so the water keeps a reference to the sky map, renewed in regenEnv.
  ownEnv.add(m);
  if (envRT) m.envMap = envRT.texture;
  return m;
}
const ownEnv = new Set();
const waterMats = {};
function waterMat(kind) {
  return waterMats[kind] || (waterMats[kind] = makeWaterMaterial(kind === 'sea'
    ? { y: PLACES.khor.sea.y, shallow: '#3ec3b5', deep: '#0a3552', foam: 1, wave: 1, depthK: 0.5, env: 0.6 }
    // ringed by palms, the pool sees little open sky: it mirrors less of it and shows its own green
    : { y: PLACES.liwa.pool.y, shallow: '#5e9876', deep: '#0e3127', foam: 0, wave: 0.35, depthK: 1.4, env: 0.5 }));
}

// The last step: a film grade on the finished image (display space). A gentle S-curve and a little
// more colour, shadows nudged cool and highlights warm, a soft vignette, and grain too fine to see
// that keeps the sky's gradients from banding.
const GRADE_SHADER = {
  uniforms: { tDiffuse: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uTime: { value: 0 }, uNight: { value: 0 },
    uFilm: { value: 0 }, uLo: { value: new THREE.Vector3(1, 1, 1) }, uHi: { value: new THREE.Vector3(1, 1, 1) }, uSat: { value: 1 }, uCon: { value: 0 }, uExp: { value: 1 }, uBars: { value: new THREE.Vector2() }, uFade: { value: 1 } }, // film mode's look
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform vec2 uRes; uniform float uTime; uniform float uNight; uniform float uFilm, uSat, uCon, uExp, uFade; uniform vec3 uLo, uHi; uniform vec2 uBars; varying vec2 vUv;
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      c = mix(c, c * c * (3.0 - 2.0 * c), 0.3);
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, mix(1.14, 1.04, uNight));
      c = mix(c, c * vec3(0.93, 0.99, 1.07), (1.0 - l) * 0.38);
      c = mix(c, c * vec3(1.05, 1.0, 0.93), l * l * 0.4);
      vec2 d = vUv - 0.5; d.x *= uRes.x / uRes.y;
      c *= 1.0 - 0.34 * smoothstep(0.38, 1.0, length(d));
      float n = fract(sin(dot(vUv * uRes + fract(uTime) * 97.0, vec2(12.9898, 78.233))) * 43758.5453);
      c += (n - 0.5) * 0.011;
      if (uFilm > 0.0) { // cool shadows, warm lights, a gentle S-curve that keeps blacks soft, grain heaviest in the mid tones
        c = c * uExp / (1.0 + max(uExp - 1.0, 0.0) * c); // lifts the dark without burning the lamps
        float L = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(vec3(L), c, uSat) * mix(uLo, uHi, smoothstep(0.08, 0.75, L));
        c = clamp(c, 0.0, 1.0); c = mix(c, c * c * (3.0 - 2.0 * c), uCon) * 0.975 + 0.012;
        c += (n - 0.5) * 0.045 * (1.0 - abs(2.0 * L - 1.0) * 0.7);
        c *= uFade * step(uBars.y, vUv.y) * step(vUv.y, 1.0 - uBars.y);
      }
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }`,
};

// ---------------------------------------------------------------- terrain build
function buildHeightTexture() {
  const data = new Uint16Array(HF_N * HF_N);
  let maxH = 0;
  for (let j = 0; j < HF_N; j++) {
    const z = -HF_HALF + ((j + 0.5) / HF_N) * 2 * HF_HALF;
    for (let i = 0; i < HF_N; i++) {
      const x = -HF_HALF + ((i + 0.5) / HF_N) * 2 * HF_HALF;
      const h = duneHeight(x, z);
      if (h > maxH) maxH = h;
      data[j * HF_N + i] = THREE.DataUtils.toHalfFloat(h);
    }
  }
  const tex = new THREE.DataTexture(data, HF_N, HF_N, THREE.RedFormat, THREE.HalfFloatType);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return { tex, maxH };
}
// Polar rings: dense where the camera is, coarse at the horizon. Cliffs need more than dunes: past the camp their
// rings are closer and finer, and finest of all across the stretch of skyline the long lens looks at.
function buildTerrainGeometry(detail = false) {
  const SEG = 360, R0 = 0.9, RMAX = 1800, TAU = Math.PI * 2, rings = [], even = [[], []];
  for (let i = 0; i < SEG; i++) { even[0].push((i / SEG) * TAU); even[1].push(((i + 0.5) / SEG) * TAU); }
  const fine = detail ? [[], []] : null, RF = 110;
  if (fine) for (const k of [0, 1]) {
    const c = ((PL.fine[0] + 360) % 360) * D2R, w = PL.fine[1] * D2R, N = 480, M = 480;
    for (let i = 0; i < N; i++) fine[k].push(c - w + ((i + k * 0.5) / N) * 2 * w);
    for (let i = 0; i < M; i++) fine[k].push(c + w + ((i + k * 0.5) / M) * (TAU - 2 * w));
  }
  for (let r = R0, n = 0; r < RMAX; n++) { const f = fine && r > RF; rings.push({ r, a: (f ? fine : even)[n % 2] }); r *= f ? 1.01 : 1 + TAU / SEG; }
  rings.push({ r: RMAX, a: (fine || even)[rings.length % 2] });
  let vcount = 1, tris = SEG;
  rings.forEach((R, n) => { R.o = vcount; vcount += R.a.length; if (n) tris += R.a.length + rings[n - 1].a.length; });
  const pos = new Float32Array(vcount * 3), tone = new Float32Array(vcount);
  { const t = heightTone(0, 0); pos[1] = t.h; tone[0] = t.tone; }
  let o = 1;
  for (const { r, a } of rings) for (let i = 0; i < a.length; i++, o++) {
    const x = Math.cos(a[i]) * r, z = Math.sin(a[i]) * r, t = heightTone(x, z);
    pos[o * 3] = x; pos[o * 3 + 1] = t.h; pos[o * 3 + 2] = z; tone[o] = t.tone;
  }
  const idx = new Uint32Array(tris * 3);
  let k = 0;
  for (let i = 0; i < SEG; i++) { idx[k++] = 0; idx[k++] = 1 + ((i + 1) % SEG); idx[k++] = 1 + i; }
  for (let n = 1; n < rings.length; n++) { // zip each ring to the next, whatever their counts
    const A = rings[n - 1], B = rings[n], na = A.a.length, nb = B.a.length;
    let ia = 0, ib = 0; const base = A.a[0], rel = (v) => { let d = (v - base) % TAU; if (d < -1e-9) d += TAU; return d; };
    let b0 = 0; for (let i = 1; i < nb; i++) if (rel(B.a[i]) < rel(B.a[b0])) b0 = i; // start both at the same bearing
    const angA = (i) => (i >= na ? TAU : rel(A.a[i])), angB = (i) => (i >= nb ? TAU + rel(B.a[b0]) : rel(B.a[(b0 + i) % nb]));
    while (ia < na || ib < nb) {
      const a = A.o + (ia % na), b = B.o + ((b0 + ib) % nb);
      if (ib >= nb || (ia < na && angA(ia + 1) <= angB(ib + 1))) { idx[k++] = a; idx[k++] = A.o + ((ia + 1) % na); idx[k++] = b; ia++; }
      else { idx[k++] = a; idx[k++] = B.o + ((b0 + ib + 1) % nb); idx[k++] = b; ib++; }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aTone', new THREE.BufferAttribute(tone, 1));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------- geometry helpers
const SPH = new THREE.SphereGeometry(1, 32, 22);
const BEAD = new THREE.SphereGeometry(1, 10, 7); // prayer beads are a few millimetres: 140 triangles, not 1,300
function smoothSeams(g) {
  const p = g.attributes.position, n = g.attributes.normal, map = new Map();
  for (let i = 0; i < p.count; i++) {
    const key = `${Math.round(p.getX(i) * 1e4)},${Math.round(p.getY(i) * 1e4)},${Math.round(p.getZ(i) * 1e4)}`;
    const list = map.get(key);
    if (list) list.push(i); else map.set(key, [i]);
  }
  const v = new THREE.Vector3();
  for (const list of map.values()) {
    if (list.length < 2) continue;
    v.set(0, 0, 0);
    for (const i of list) { v.x += n.getX(i); v.y += n.getY(i); v.z += n.getZ(i); }
    v.normalize();
    for (const i of list) n.setXYZ(i, v.x, v.y, v.z);
  }
  n.needsUpdate = true;
}
function gridIndices(rows, segU) {
  const idx = [], W = segU + 1;
  for (let j = 0; j < rows - 1; j++) for (let i = 0; i < segU; i++) {
    const a = j * W + i, b = (j + 1) * W + i, c = (j + 1) * W + i + 1, d = j * W + i + 1;
    idx.push(a, b, d, b, c, d);
  }
  return idx;
}
const tube = (pts, r, m, segs = 48, closed = false) => new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, closed), segs, r, 8, closed), m);
function ball(m, sx, sy, sz, x = 0, y = 0, z = 0) { const o = new THREE.Mesh(SPH, m); o.scale.set(sx, sy ?? sx, sz ?? sx); o.position.set(x, y, z); return o; }

// ---------------------------------------------------------------- textures
let maxAniso = 4;
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = maxAniso;
  return t;
}
function rosette(g, x, y, r, c1, c2) {
  g.save(); g.translate(x, y); g.fillStyle = c1;
  for (let k = 0; k < 8; k++) { g.rotate(Math.PI / 4); g.beginPath(); g.ellipse(r * 0.55, 0, r * 0.45, r * 0.2, 0, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = c2; g.beginPath(); g.arc(0, 0, r * 0.32, 0, Math.PI * 2); g.fill();
  g.restore();
}
function starPoly(g, x, y, rOut, rIn, n, rot = 0) {
  g.beginPath();
  for (let k = 0; k < n * 2; k++) { const a = rot + (k * Math.PI) / n, r = k % 2 ? rIn : rOut; g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); }
  g.closePath();
}
function drawCarpet(g, W, H) {
  const red = '#7c1520', navy = '#1c2550', cream = '#ead6aa', gold = '#c8983d';
  g.fillStyle = red; g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(25,8,10,0.35)'; g.lineWidth = 2;
  for (let x = -H; x < W + H; x += 40) {
    g.beginPath(); g.moveTo(x, 0); g.lineTo(x + H, H); g.stroke();
    g.beginPath(); g.moveTo(x + H, 0); g.lineTo(x, H); g.stroke();
  }
  g.fillStyle = 'rgba(200,152,61,0.55)';
  for (let y = 20; y < H; y += 40) for (let x = (y / 40) % 2 < 1 ? 20 : 0; x < W; x += 40) { starPoly(g, x, y, 5, 2.2, 4, Math.PI / 4); g.fill(); }
  const cx = W / 2, cy = H / 2, R = H * 0.3, B = Math.round(H * 0.12);
  for (const [x, y] of [[B, B], [W - B, B], [B, H - B], [W - B, H - B]]) {
    g.fillStyle = navy; g.beginPath(); g.arc(x, y, R * 0.55, 0, Math.PI * 2); g.fill();
    g.strokeStyle = cream; g.lineWidth = 3; g.stroke();
  }
  g.fillStyle = navy; starPoly(g, cx, cy, R, R * 0.8, 16); g.fill();
  g.strokeStyle = cream; g.lineWidth = 4; starPoly(g, cx, cy, R, R * 0.8, 16); g.stroke();
  g.fillStyle = red; starPoly(g, cx, cy, R * 0.62, R * 0.36, 8, Math.PI / 8); g.fill();
  g.strokeStyle = gold; g.lineWidth = 3; g.stroke();
  g.fillStyle = cream; starPoly(g, cx, cy, R * 0.3, R * 0.18, 8); g.fill();
  g.fillStyle = gold; g.beginPath(); g.arc(cx, cy, R * 0.1, 0, Math.PI * 2); g.fill();
  for (const s of [-1, 1]) {
    g.fillStyle = navy; g.beginPath();
    g.moveTo(cx + s * R * 0.95, cy - R * 0.22); g.lineTo(cx + s * R * 1.45, cy); g.lineTo(cx + s * R * 0.95, cy + R * 0.22);
    g.closePath(); g.fill(); g.strokeStyle = cream; g.lineWidth = 3; g.stroke();
    rosette(g, cx + s * R * 1.2, cy, R * 0.12, cream, gold);
  }
  g.fillStyle = navy; g.fillRect(0, 0, W, B); g.fillRect(0, H - B, W, B); g.fillRect(0, 0, B, H); g.fillRect(W - B, 0, B, H);
  for (let x = B * 0.5; x < W; x += B * 0.92) { rosette(g, x, B / 2, B * 0.34, cream, gold); rosette(g, x, H - B / 2, B * 0.34, cream, gold); }
  for (let y = B * 1.4; y < H - B; y += B * 0.92) { rosette(g, B / 2, y, B * 0.34, cream, gold); rosette(g, W - B / 2, y, B * 0.34, cream, gold); }
  g.lineWidth = 5; g.strokeStyle = cream; g.strokeRect(B + 7, B + 7, W - 2 * B - 14, H - 2 * B - 14);
  g.lineWidth = 3; g.strokeStyle = gold; g.strokeRect(B - 3, B - 3, W - 2 * B + 6, H - 2 * B + 6);
  g.lineWidth = 7; g.strokeStyle = gold; g.strokeRect(4, 4, W - 8, H - 8);
  const img = g.getImageData(0, 0, W, H), dd = img.data;
  for (let i = 0; i < dd.length; i += 4) { const n = (Math.random() - 0.5) * 20; dd[i] += n; dd[i + 1] += n; dd[i + 2] += n; }
  g.putImageData(img, 0, 0);
}
function drawShemagh(g, w, h) {
  const white = '#f6f2ea', red = '#b31e2a', cell = 32;
  g.fillStyle = white; g.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += cell) for (let x = 0; x < w; x += cell) {
    g.fillStyle = red;
    g.fillRect(x, y + 12, cell, 8);
    g.fillRect(x + 12, y, 8, cell);
    g.fillRect(x + 3, y + 3, 5, 5); g.fillRect(x + 24, y + 24, 5, 5);
    g.fillStyle = white; g.fillRect(x + 14, y + 14, 4, 4);
  }
}

// ---------------------------------------------------------------- real cloth
// Photo-scanned fabrics from Poly Haven (CC0). The hand-painted colours and patterns stay; the scans add
// the real weave: its relief (normal map) and where it catches the light (roughness map).
const texLoader = new THREE.TextureLoader();
function phTex(name, kind, rx, ry = rx, srgb = false) {
  const t = texLoader.load(`assets/textures/tex-${name}_${kind}.jpg`);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function weave(m, name, rx, ry = rx, strength = 0.7, rough = true) { // give a material the scan's weave
  m.normalMap = phTex(name, 'nor', rx, ry); m.normalScale = new THREE.Vector2(strength, strength);
  if (rough) m.roughnessMap = phTex(name, 'rough', rx, ry);
  m.bumpMap = null;
  m.needsUpdate = true;
  return m;
}

// ---------------------------------------------------------------- materials
let M = null;
function initMaterials() {
  const shemagh = canvasTex(256, 256, drawShemagh);
  shemagh.wrapS = shemagh.wrapT = THREE.RepeatWrapping;
  shemagh.repeat.set(6, 3);
  M = {
    skin: mat({ color: '#b98466', roughness: 0.52, sheen: 0.55, sheenColor: '#ffb08a', sheenRoughness: 0.5 }),
    sclera: mat({ color: '#ece6dc', roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05 }),
    iris: mat({ color: '#3b2414', roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.04 }),
    beard: mat({ color: '#3a2a20', roughness: 0.95, sheen: 0.6, sheenColor: '#6a5040' }),
    lip: mat({ color: '#94544a', roughness: 0.45, sheen: 0.4, sheenColor: '#ffb0a0' }),
    hair: mat({ color: '#2a1c14', roughness: 0.72, sheen: 0.6, sheenColor: '#7b5b48', sheenRoughness: 0.5 }),
    nostril: mat({ color: '#3a2018', roughness: 0.8 }, false),
    lid: mat({ color: '#a2705a', roughness: 0.5, sheen: 0.5, sheenColor: '#ffb08a', sheenRoughness: 0.5 }),
    brow: mat({ color: '#241a12', roughness: 0.9, sheen: 0.6, sheenColor: '#5a4636', sheenRoughness: 0.6 }),
    beardHair: mat({ vertexColors: true, transparent: true, roughness: 0.93, sheen: 0.8, sheenColor: '#8a7060', sheenRoughness: 0.55 }),
    limbal: mat({ color: '#140b06', roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.04 }),
    irisIn: mat({ color: '#6a4422', roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.04 }),
    eye: mat({ color: '#130d0b', roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05 }),
    eyeHi: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.45, 1.45, 1.45), fog: false }),
    mouth: mat({ color: '#5c1c16', roughness: 0.6 }),
    tongue: mat({ color: '#d0645c', roughness: 0.5 }),
    ghutraWhite: mat({ color: '#f8f6f1', roughness: 0.86, sheen: 0.8, sheenColor: '#ffffff', sheenRoughness: 0.45, side: THREE.DoubleSide }),
    ghutraRed: mat({ color: '#ffffff', map: shemagh, roughness: 0.86, sheen: 0.6, sheenColor: '#ffe6e6', sheenRoughness: 0.5, side: THREE.DoubleSide }),
    agal: mat({ color: '#151517', roughness: 0.5, sheen: 0.5, sheenColor: '#5a5a6a', sheenRoughness: 0.4 }),
    gold: mat({ color: '#e3b14e', metalness: 1, roughness: 0.24 }, false),
    brass: mat({ color: '#caa04a', metalness: 1, roughness: 0.3 }, false),
    leather: mat({ color: '#4a2f1f', roughness: 0.72 }, false),
    glove: mat({ color: '#7a5034', roughness: 0.66 }, false),
    pearl: mat({ color: '#f4f0e8', roughness: 0.22, clearcoat: 1 }),
    lens: mat({ color: '#15171c', metalness: 0.5, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.03, side: THREE.DoubleSide }),
    amber: mat({ color: '#c8741f', roughness: 0.2, clearcoat: 1 }),
    porcelain: mat({ color: '#f7f4ee', roughness: 0.18, clearcoat: 1 }),
    velvet: mat({ color: '#7c1823', roughness: 0.75, sheen: 1, sheenColor: '#ff8a8a', sheenRoughness: 0.35 }),
    dial: mat({ color: '#1a2340', roughness: 0.2, clearcoat: 1 }),
  };
  const pores = canvasTex(256, 256, (x, w, h) => { // fine grain and pores, so skin catches light unevenly
    const im = x.createImageData(w, h);
    for (let i = 0; i < w * h; i++) { const px = i % w, py = (i / w) | 0, v = 150 + 40 * Math.sin(px * 0.196 * 2) * Math.sin(py * 0.147 * 2 + px * 0.049) + 90 * (Math.random() - 0.5); im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = 255; }
    x.putImageData(im, 0, 0);
    x.fillStyle = 'rgba(30,30,30,.5)'; for (let i = 0; i < 260; i++) { x.beginPath(); x.arc(Math.random() * w, Math.random() * h, 0.8 + Math.random(), 0, 7); x.fill(); }
  });
  pores.wrapS = pores.wrapT = THREE.RepeatWrapping; pores.repeat.set(9, 6); pores.colorSpace = THREE.NoColorSpace;
  M.headSkin = mat({ color: '#b28266', roughness: 0.5, sheen: 0.55, sheenColor: '#ffb08a', sheenRoughness: 0.5, vertexColors: true, bumpMap: pores, bumpScale: 0.5 });
  M.eyeball = mat({ map: canvasTex(1024, 1024, drawEyeball), roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.03 });
  M.ghutraW = (red, turn) => windCloth(red ? weave(mat({ color: '#ffffff', map: shemagh, roughness: 0.86, sheen: 0.6, sheenColor: '#ffe6e6', sheenRoughness: 0.5, side: THREE.DoubleSide }), 'terlenka', 7, 7, 0.4, false) : weave(mat({ color: '#f8f6f1', roughness: 0.86, sheen: 0.8, sheenColor: '#ffffff', sheenRoughness: 0.45, side: THREE.DoubleSide }), 'terlenka', 7, 7, 0.45), 'ghutra', turn);
  M.leather.map = phTex('brown_leather', 'diff', 2, 2, true); M.leather.color.set('#9a7a66'); weave(M.leather, 'brown_leather', 2, 2, 0.8);
  weave(M.agal, 'brown_leather', 3, 3, 0.5, false);
  weave(M.ghutraWhite, 'terlenka', 7, 7, 0.45);
  weave(M.ghutraRed, 'terlenka', 7, 7, 0.4, false);
}

// ---------------------------------------------------------------- the sheikh bot
// A grown man's proportions, in camp metres: about 1.38 tall (1.8 m real, like the camels), the head
// about a seventh of that, shoulders at 1.1. Faces +z. Feet at y = 0.
const R = 0.25; // the head is modelled at this radius, then scaled by HEAD_K
const HEAD_K = 0.375, NECK_Y = 1.12, HEAD_UP = 0.185; // head centre at NECK_Y + HEAD_UP
// the thobe's outline, ankle to collar: straight-falling, a little fuller over the hips, broad at the shoulders
const THOBE_PTS = [[0.0, 0.034], [0.162, 0.035], [0.172, 0.05], [0.174, 0.09], [0.17, 0.2], [0.165, 0.35], [0.162, 0.5], [0.165, 0.65], [0.169, 0.75], [0.164, 0.86], [0.162, 0.95], [0.167, 1.03], [0.164, 1.08], [0.148, 1.12], [0.112, 1.15], [0.068, 1.166], [0.05, 1.172], [0.0, 1.175]];
const depthK = (y) => lerp(0.8, 0.62, smooth(0.6, 1.0, y)); // a body is wider than it is deep
const thobeF = (y) => thobeR(y) * depthK(y); // how far the thobe's front stands out
function thobeR(y) {
  for (let i = 1; i < THOBE_PTS.length - 1; i++) {
    const [r0, y0] = THOBE_PTS[i], [r1, y1] = THOBE_PTS[i + 1];
    if (y >= y0 && y <= y1) return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
  }
  return y < 0.035 ? 0.162 : 0;
}
const tummyAt = (y, phi, amt) => { const f = Math.max(0, Math.cos(phi)); return amt * Math.exp(-(((y - 0.84) / 0.13) ** 2)) * f * f; };
const GHUTRA_PTS = [[0.0, 1.137], [0.09, 1.127], [0.17, 1.097], [0.229, 1.047], [0.263, 0.987], [0.28, 0.92], [0.287, 0.85], [0.282, 0.78], [0.271, 0.72], [0.263, 0.665], [0.262, 0.61], [0.27, 0.555], [0.305, 0.49], [0.39, 0.44], [0.53, 0.395], [0.615, 0.31], [0.635, 0.17], [0.64, 0.02], [0.645, -0.1]];
const G_PROFILE = new THREE.SplineCurve(GHUTRA_PTS.map(([r, y]) => new THREE.Vector2(r, y))).getSpacedPoints(160);
function ghutraR(y) {
  for (let i = 0; i < G_PROFILE.length - 1; i++) {
    const a = G_PROFILE[i], b = G_PROFILE[i + 1];
    if ((y <= a.y && y >= b.y) || (y >= a.y && y <= b.y)) return a.x + (b.x - a.x) * ((y - a.y) / (b.y - a.y || 1e-6));
  }
  return 0.27;
}

const BOT_DEFS = {
  A: { label: 'Brown bisht', robe: '#f4f1ea', ghutra: 'white', bisht: '#5a3b26', bishtSheen: '#c79a6b', beard: 'neat', tails: false, goldAgal: true, watch: true, placket: 'gold', tummy: 0.026, pitch: 1.0 },
  B: { label: 'Big boss', robe: '#f6f4ee', ghutra: 'white', bisht: '#18171c', bishtSheen: '#6a6d84', beard: 'full', tails: false, goldAgal: true, glasses: true, watch: true, beads: true, placket: 'gold', tummy: 0.036, pitch: 0.92 },
  C: { label: 'Camel bisht', robe: '#efe5cf', ghutra: 'white', bisht: '#c8ad84', bishtSheen: '#fff1d6', beard: 'goatee', tails: false, goldAgal: true, glasses: true, falcon: true, placket: 'gold', tummy: 0.018, pitch: 1.08 },
};

// Cloth in the wind: folds travelling down it, and the whole hem leaning downwind. aSway says how free each point is
// (0 where it lies on the body, 1 at the hem). The walker's feet push the thobe and the cloak out in front of them.
const CLOTH = { // ripple height, folds along the height (per unit), lean, how much of the ripple is outward only
  robe: [0.007, 16, 0.02, 0.2, 1], bisht: [0.012, 14, 0.035, 0.9, 1], ghutra: [0.022, 13, 0.07, 0.9, 0],
};
function windCloth(m, kind, feet = { value: new THREE.Vector2() }, depth = false) {
  const [A, K, L, B, F] = CLOTH[kind].map((v) => v.toFixed(4)), prev = m.onBeforeCompile;
  const phase = `float clH = modelMatrix[3].x * 1.7 + modelMatrix[3].z * 2.3, clA = atan(position.x, position.z), clG = 0.25 + uGust;
        float cl1 = clA * 3.0 + position.y * ${K} + uWT * 4.4 + clH, cl2 = clA * 7.0 - position.y * ${K} * 1.7 - uWT * 6.7 + clH * 2.0;`;
  m.onBeforeCompile = (sh, r) => {
    prev.call(m, sh, r);
    sh.uniforms.uWT = U.uTime; sh.uniforms.uGust = GUST; sh.uniforms[kind === 'ghutra' ? 'uTurn' : 'uFeet'] = feet;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nuniform float uWT, uGust;\n${kind === 'ghutra' ? 'uniform mat3 uTurn;' : 'uniform vec2 uFeet;'}\nattribute float aSway;`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        ${depth ? '' : phase}
        objectNormal.y -= aSway * ${A} * ${K} * clG * (cos(cl1) - 0.85 * cos(cl2));
        objectNormal = normalize(objectNormal);`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        ${depth ? phase : ''}
        { vec2 clR = position.xz / max(length(position.xz), 1e-4);
          transformed.xz += clR * aSway * ${A} * clG * (sin(cl1) + 0.5 * sin(cl2) + ${B});
          vec3 clW = transpose(mat3(modelMatrix)) * vec3(${CW.toFixed(4)}, 0.0, ${SW.toFixed(4)});
          transformed.xz += normalize(clW.xz + 1e-5) * aSway * aSway * ${L} * clG * (1.0 + 0.45 * sin(uWT * 1.9 + clH));
          ${kind === 'ghutra' ? 'vec3 nk = vec3(0.0, -0.493, 0.0); transformed = mix(transformed, uTurn * (transformed - nk) + nk, smoothstep(-0.12, -0.5, position.y));' // what lies on the shoulders stays there when he turns his head
            : `transformed.z += ${F} * mix(uFeet.y, uFeet.x, smoothstep(-0.07, 0.07, position.x)) * smoothstep(0.62, 0.05, position.y) * 0.62;`} }`);
  };
  const pk = depth ? () => 'depth' : m.customProgramCacheKey.bind(m);
  m.customProgramCacheKey = () => pk() + '|cloth-' + kind;
  if (!depth) m.userData.cloth = windCloth(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: m.side }), kind, feet, true);
  return m;
}
function freeAt(g, f) { // mark how free each point of a cloth is, by its height
  const p = g.attributes.position, a = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) a[i] = f(p.getY(i));
  g.setAttribute('aSway', new THREE.BufferAttribute(a, 1));
  return g;
}
function headSlim(g) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * lerp(1, 0.9, smooth(-0.42, -0.2, p.getY(i)))); } // close round the narrow head, full width on the shoulders
const FREE = { robe: (y) => smooth(0.8, 0.04, y), bisht: (y) => smooth(1.0, 0.07, y), ghutra: (y) => smooth(-0.3, -0.95, y) };
function thobeGeometry(tummy) {
  const pts = new THREE.SplineCurve(THOBE_PTS.map(([r, y]) => new THREE.Vector2(r, y))).getSpacedPoints(70);
  const g = new THREE.LatheGeometry(pts, 120, Math.PI); // seam at the back
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), r = Math.hypot(x, z);
    if (r < 1e-4) continue;
    const phi = Math.atan2(x, z), low = Math.max(0, 1 - y / 0.9);
    const dr = Math.sin(phi * 11 + Math.sin(phi * 3) * 0.8) * 0.006 * low * low + tummyAt(y, phi, tummy) / depthK(y);
    const k = (r + dr) / r;
    p.setX(i, x * k); p.setZ(i, z * k * depthK(y));
  }
  g.computeVertexNormals();
  smoothSeams(g);
  return g;
}
function ghutraGeometry(openHalf = 0.92, flap = 0.11) {
  const rows = 72, segU = 120;
  const prof = new THREE.SplineCurve(GHUTRA_PTS.map(([r, y]) => new THREE.Vector2(r, y))).getSpacedPoints(rows - 1);
  const pos = [], uv = [], edgeL = [], edgeR = [], bottom = [];
  for (let j = 0; j < rows; j++) {
    const r0 = prof[j].x, y0 = prof[j].y;
    const h = openHalf * smooth(0.98, 0.915, y0), hem = j < rows - 1 && openHalf * smooth(0.98, 0.915, prof[j + 1].y) > 0;
    const lower = smooth(0.8, 0.6, y0);
    for (let i = 0; i <= segU; i++) {
      const u = i / segU, phi = h + u * (2 * Math.PI - 2 * h);
      const fromFront = Math.min(phi, 2 * Math.PI - phi);
      const fold = 0.6 * Math.sin(phi * 9 + 0.7 + 1.3 * Math.sin(phi * 2)) + 0.4 * Math.sin(phi * 17 + 2 * Math.sin(phi * 3 + 1));
      const r = r0 + 0.006 * lower * fold + 0.02 * smooth(0.45, 0.1, y0) * (fold + 0.3);
      const flapW = h > 0.01 ? smooth(h + 0.9, h + 0.05, fromFront) : 0;
      const y = y0 - flap * lower * flapW - 0.865;
      const P = new THREE.Vector3(Math.sin(phi) * r, y, Math.cos(phi) * r * lerp(1, 0.78, smooth(0.5, 0.3, y0))); // lying flatter on the shoulders and back
      pos.push(P.x, P.y, P.z);
      uv.push(u, 1 - j / (rows - 1));
      if ((h > 0 || hem) && i === 0) edgeL.push(P);
      if ((h > 0 || hem) && i === segU) edgeR.push(P);
      if (j === rows - 1 && i % 3 === 0) bottom.push(P);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(gridIndices(rows, segU));
  geo.computeVertexNormals();
  smoothSeams(geo);
  const hem = [...edgeR].reverse().concat(edgeL.slice(1));
  return { geo, hem, bottom };
}
function makeFoot() {
  const g = new THREE.Group();
  g.add(ball(M.leather, 0.05, 0.014, 0.078, 0, 0.012, 0));
  g.add(ball(M.skin, 0.04, 0.026, 0.062, 0, 0.026, 0.005));
  const strap = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.008, 6, 16, Math.PI), M.leather);
  strap.scale.set(1, 0.8, 1); strap.position.set(0, 0.014, 0.02);
  g.add(strap);
  return g;
}
function makePlacket(robeMat, buttonMat, tummy) {
  const g = new THREE.Group(), y0 = 0.96, y1 = 1.15;
  const z0 = thobeF(y0) + tummyAt(y0, 0, tummy) + 0.003, z1 = thobeF(y1) + 0.003;
  const strip = new THREE.Mesh(new THREE.BoxGeometry(0.034, Math.hypot(z1 - z0, y1 - y0), 0.005), robeMat);
  strip.position.set(0, (y0 + y1) / 2, (z0 + z1) / 2);
  strip.rotation.x = Math.atan2(z1 - z0, y1 - y0);
  g.add(strip);
  for (const f of [0.22, 0.5, 0.78]) g.add(ball(buttonMat, 0.0062, 0.0062, 0.0062, 0, lerp(y0, y1, f), lerp(z0, z1, f) + 0.004));
  return g;
}
function makeTassel(tummy) {
  const g = new THREE.Group(), cord = mat({ color: '#d9cdb1', roughness: 0.8 });
  const pts = [1.15, 1.1, 1.05, 1.0, 0.95].map((y) => new THREE.Vector3(0, y, thobeF(y) + tummyAt(y, 0, tummy) + 0.006));
  g.add(tube(pts, 0.0045, cord, 20));
  const t = new THREE.Mesh(new THREE.ConeGeometry(0.013, 0.055, 10), cord);
  t.position.copy(pts[4]); t.position.y -= 0.027;
  g.add(t);
  return g;
}
function makeBisht(bm, tummy, gold = M.gold) {
  const rows = 56, segU = 112, yTop = 1.15, yBot = 0.07;
  const pos = [], uv = [], open = (v) => 0.3 + 0.32 * v;
  const at = (phi, y, off, out = new THREE.Vector3()) => {
    const v = (yTop - y) / (yTop - yBot), dk = lerp(depthK(y), 1, 0.25 * v), sx = Math.sin(phi); // the cloak hangs a little rounder than the body under it
    const r = thobeR(y) + 0.014 + 0.024 * v * v + tummyAt(y, phi, tummy) / dk + Math.sin(phi * 9 + 1.3) * 0.007 * v * v + off;
    const over = 0.026 * sx * sx * smooth(1.135, 1.06, y) * lerp(0.45, 1, smooth(0.2, 0.75, y)); // it lies over the shoulders and the tops of the arms
    return out.set(sx * (r + over), y, Math.cos(phi) * r * dk);
  };
  const P = new THREE.Vector3();
  for (let j = 0; j < rows; j++) {
    const v = j / (rows - 1), y = lerp(yTop, yBot, v), h = open(v);
    for (let i = 0; i <= segU; i++) { const u = i / segU; at(h + u * (2 * Math.PI - 2 * h), y, 0, P); pos.push(P.x, P.y, P.z); uv.push(u, 1 - v); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(gridIndices(rows, segU));
  geo.computeVertexNormals();
  const band = (n, m, f) => { // a ribbon of n by m, lying just off the cloth
    const bp = [], bu = [];
    for (let j = 0; j < n; j++) for (let i = 0; i <= m; i++) { f(j / (n - 1), i / m, P); bp.push(P.x, P.y, P.z); bu.push(i / m, j / (n - 1)); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(bu, 2));
    g.setIndex(gridIndices(n, m)); g.computeVertexNormals();
    return new THREE.Mesh(freeAt(g, FREE.bisht), gold);
  };
  const g = new THREE.Group();
  g.add(new THREE.Mesh(freeAt(geo, FREE.bisht), bm));
  const wide = (v) => lerp(0.17, 0.1, v);
  g.add(band(rows, 4, (v, u, o) => at(open(v) - 0.012 + u * wide(v), lerp(yTop, yBot, v), 0.0035, o)));
  g.add(band(rows, 4, (v, u, o) => at(-open(v) + 0.012 - (1 - u) * wide(v), lerp(yTop, yBot, v), 0.0035, o)));
  g.add(band(4, 96, (v, u, o) => at(0.3 + u * (2 * Math.PI - 0.6), lerp(yTop + 0.002, yTop - 0.017, v), 0.0035, o)));
  return g;
}
// A real hand: palm, four fingers resting a little curled toward it, and a thumb, in one mesh
const handGeos = {};
function handGeometry(side) {
  if (handGeos[side]) return handGeos[side];
  const parts = [place(new THREE.SphereGeometry(1, 16, 12), -side * 0.003, -0.012, 0, 0, 0, 0, 0.018, 0.034, 0.03)];
  parts.push(place(new THREE.SphereGeometry(1, 12, 8), -side * 0.004, 0.012, 0, 0, 0, 0, 0.02, 0.018, 0.027)); // the wrist
  [[0.019, 0.04, 0.0074], [0.0065, 0.045, 0.0076], [-0.0065, 0.043, 0.0072], [-0.019, 0.035, 0.0064]].forEach(([z, len, r], i) => {
    const g = new THREE.CapsuleGeometry(r, len, 4, 8).translate(0, -len / 2 - r * 0.5, 0);
    parts.push(place(g, -side * 0.002, -0.04, z, 0, (i - 1.5) * -0.05, -side * 0.3));
  });
  const th = new THREE.CapsuleGeometry(0.0082, 0.028, 4, 8).translate(0, -0.018, 0);
  parts.push(place(th, -side * 0.012, -0.012, 0.024, 0, -0.65, -side * 0.35));
  return (handGeos[side] = merged(parts));
}
const ARM_U = 0.22, ARM_F = 0.29; // shoulder to elbow, elbow to the middle of the hand
function makeArm(side, d, robeMat, bishtMat) {
  const pivot = new THREE.Group(), fore = new THREE.Group();
  pivot.position.set(side * 0.163, 1.055, 0); fore.position.y = -ARM_U; pivot.add(fore);
  const sleeveMat = bishtMat || robeMat, LEN = 0.44 - ARM_U, rE = bishtMat ? 0.062 : 0.053;
  const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.05, rE, ARM_U, 28, 1, true), sleeveMat); upper.position.y = -ARM_U / 2;
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(rE, bishtMat ? 0.078 : 0.058, LEN, 28, 1, !!bishtMat), sleeveMat); sleeve.position.y = -LEN / 2;
  const shoulder = ball(sleeveMat, 0.054, 0.046, 0.05); shoulder.position.y = -0.004; // rounded into the slope of the shoulder
  pivot.add(upper, shoulder); fore.add(sleeve, ball(sleeveMat, rE * 0.995));
  if (bishtMat) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.076, 0.0075, 8, 36), M.gold);
    band.rotation.x = Math.PI / 2; band.position.y = -LEN + 0.003;
    const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.05, 0.16, 24), robeMat);
    inner.position.y = -LEN + 0.045;
    fore.add(band, inner);
  } else {
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.0075, 8, 36), robeMat);
    cuff.rotation.x = Math.PI / 2; cuff.position.y = -LEN + 0.002;
    fore.add(cuff);
  }
  const wrist = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.03, 0.06, 14), M.skin); // the wrist, out of the cuff
  wrist.position.y = -LEN - 0.02; fore.add(wrist);
  const hand = new THREE.Group();
  hand.position.y = -LEN - 0.04;
  hand.scale.setScalar(1.3);
  fore.add(hand);
  const gloved = d.falcon && side > 0;
  const hm = gloved ? M.glove : M.skin;
  if (gloved) {
    hand.add(ball(hm, 0.052, 0.05, 0.048), ball(hm, 0.017, 0.022, 0.017, -side * 0.03, 0.006, 0.026));
    const gaunt = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.075, 20), M.glove); gaunt.position.y = 0.035; hand.add(gaunt);
  } else hand.add(new THREE.Mesh(handGeometry(side), M.skin));
  const finger = new THREE.Mesh(new THREE.CapsuleGeometry(0.0105, 0.04, 4, 8), M.skin);
  finger.rotation.x = Math.PI / 2; finger.position.set(0, -0.004, 0.05); finger.visible = false;
  hand.add(finger);
  if (d.watch && side > 0) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.053, 0.006, 8, 32), M.gold);
    band.rotation.x = Math.PI / 2; band.position.y = -LEN - 0.022; band.scale.setScalar(0.6);
    const face = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.007, 24), M.gold);
    face.rotation.z = Math.PI / 2; face.position.set(0.033, -LEN - 0.022, 0);
    const dial = new THREE.Mesh(new THREE.CircleGeometry(0.0155, 24), M.dial);
    dial.rotation.y = Math.PI / 2; dial.position.set(0.0372, -LEN - 0.022, 0); dial.scale.setScalar(0.7);
    fore.add(band, face, dial);
  }
  if (d.beads && side < 0) {
    const n = 26, beads = new THREE.InstancedMesh(BEAD, M.amber, n);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(0.0072, 0.0072, 0.0072);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      m4.compose(new THREE.Vector3(Math.sin(a) * 0.024, -0.02 - (0.075 * (1 - Math.cos(a))) / 2, 0.028), q, sc);
      beads.setMatrixAt(i, m4);
    }
    const tas = new THREE.Mesh(new THREE.ConeGeometry(0.01, 0.035, 8), M.amber);
    tas.position.set(0, -0.115, 0.028);
    hand.add(beads, tas);
  }
  return { pivot, fore, hand, finger };
}
// A real face, sculpted from the head sphere: brow ridge, eye sockets, a nose with a bridge and wings,
// cheekbones, lips, a narrower jaw and a longer chin. Works on unit directions (z = forward).
const g2 = (dx, dy, sg) => Math.exp(-(dx * dx + dy * dy) / (sg * sg));
function faceBump(x, y, z) {
  const f = smooth(0.12, 0.7, z);
  if (f <= 0) return 0;
  const ax = Math.abs(x);
  let d = 0;
  const ny = clamp((0.04 - y) / 0.26, 0, 1); // 0 at the bridge, 1 at the tip
  d += (0.035 + 0.13 * ny * ny) * Math.exp(-(x * x) / (0.0025 + 0.006 * ny)) * smooth(-0.34, -0.25, y) * (1 - smooth(0.04, 0.12, y));
  d += 0.05 * g2(ax - 0.09, y + 0.25, 0.05) * smooth(-0.33, -0.26, y); // nostril wings
  d -= 0.05 * g2(ax - 0.31, y - 0.0, 0.12); // eye sockets
  d += 0.03 * g2(ax - 0.28, y - 0.15, 0.11); // brow ridge
  d += 0.028 * g2(ax - 0.5, y + 0.13, 0.14); // cheekbones
  d -= 0.02 * g2(ax - 0.44, y + 0.4, 0.13); // under the cheekbones
  d += 0.014 * g2(x / 1.7, y + 0.43, 0.065); // the mouth's mound
  d += 0.026 * g2(x / 1.55, y + 0.405, 0.028) * (1 - 0.5 * g2(x, y + 0.392, 0.012)); // upper lip, with its cupid's bow
  d += 0.032 * g2(x / 1.7, y + 0.468, 0.034); // the fuller lower lip
  d -= 0.012 * g2(x / 1.8, y + 0.433, 0.011); // the line between them
  d -= 0.01 * g2(ax - 0.185, y + 0.44, 0.03); // mouth corners, tucked in
  d += 0.012 * g2(x / 3, y + 0.33, 0.04); // above the upper lip
  d += 0.007 * g2(ax - 0.024, y + 0.355, 0.014); // the two ridges of the philtrum
  d += 0.03 * g2(x / 1.15, y + 0.225, 0.048) * smooth(-0.31, -0.2, y); // the bulb of the nose tip
  d -= 0.012 * g2(x, y + 0.29, 0.022); // under the tip, between the nostrils
  d -= 0.016 * Math.exp(-Math.pow(segDist(ax, y, 0.115, -0.25, 0.2, -0.47) / 0.022, 2)); // the folds from nose to mouth
  d += 0.012 * g2(ax - 0.21, y + 0.3, 0.07); // the cheek above them
  d -= 0.016 * g2(x / 2, y + 0.545, 0.035); // the groove above the chin
  d += 0.045 * g2(x / 1.3, y + 0.74, 0.12); // chin
  d -= 0.02 * g2(ax - 0.62, y - 0.17, 0.13); // temples
  d += 0.011 * g2(ax - 0.31, y + 0.1, 0.04); // the soft bags under the eyes
  d += 0.009 * g2(ax - 0.31, y - 0.075, 0.05); // the upper lids under the brow
  d -= 0.012 * g2(ax - 0.31, y - 0.0, 0.07); // and the eyes set a little deeper
  return d * f;
}
function segDist(px, py, ax, ay, bx, by) { // distance from a point to a segment, in 2D
  const dx = bx - ax, dy = by - ay, t = clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy), 0, 1);
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}
// where a beard grows (0..1), on unit directions: jaw and chin, along the jawline to the ears, the moustache; never the lips
function beardMask(beard, x, y, z) {
  const ax = Math.abs(x);
  // a trimmed beard's cheek line runs from the sideburn, high by the ear, down to the corner of the mouth
  const yb = lerp(-0.5, -0.04, smooth(0.12, 0.72, ax));
  let b = smooth(yb + 0.06, yb - 0.08, y) * smooth(-0.25, 0.15, z);
  const mo = smooth(0.02, 0.0, Math.hypot(x / 3.4, (y + 0.35 + 0.05 * x * x / 0.03) * 1.25) - 0.03); // the moustache, the width of the mouth, its ends turning down
  b = Math.max(b, mo * smooth(0.3, 0.6, z));
  b = Math.max(b, smooth(0.04, 0.015, Math.hypot(ax - 0.19, (y + 0.43) * 0.7)) * smooth(0.3, 0.6, z)); // joined down past the mouth corners
  b *= 1 - smooth(0.062, 0.03, Math.hypot(x / 1.8, (y + 0.445) * 1.05)); // the lips stay clear
  if (beard === 'goatee') b *= Math.max(smooth(0.05, -0.05, ax - lerp(0.17, 0.09, smooth(-0.5, -0.85, y)) + 0.02 * sn(x * 40, y * 40)) * smooth(-0.93, -0.8, y), mo); // rounding in toward the chin
  return clamp(b, 0, 1);
}
// The features are worked out on a ball, small and close together; a real face fills the front of the head,
// so the front of the ball is spread out, and the head made narrower than it is tall, with a jaw and a chin.
const FM = new THREE.Vector3();
function facePoint(n, out = new THREE.Vector3()) { // unit direction → point on the face, head-local
  const b = faceBump(n.x, n.y, n.z);
  FM.set(n.x, n.y, n.z * lerp(1, 0.72, smooth(-0.2, 0.6, n.z))).normalize();
  const x = FM.x, y = FM.y, ax = Math.abs(x);
  out.copy(FM).multiplyScalar(R * (1 + b * 1.12));
  const low = smooth(-0.15, -0.95, y);
  out.x *= 0.8 - 0.18 * low + 0.05 * g2(ax - 0.75, y + 0.5, 0.25); // the sides run down to the corners of the jaw, then in to the chin
  out.z *= lerp(1.04, 0.97, low);
  out.z -= R * 0.1 * smooth(0.35, 0.95, y) * smooth(0, 0.5, FM.z); // the forehead slopes back
  if (y < 0) out.y *= 1.17;
  return out;
}
function onHead(x, y, z, off = 0) { const n = new THREE.Vector3(x, y, z).normalize(); return { pos: facePoint(n).addScaledVector(n, off), n }; }
const headGeos = {};
function headGeometry(beard) { // the sculpted head, its skin tones painted into the vertices
  if (headGeos[beard]) return headGeos[beard];
  const g = new THREE.SphereGeometry(1, 176, 140), p = g.attributes.position, col = [], n = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    n.set(p.getX(i), p.getY(i), p.getZ(i)).normalize();
    facePoint(n, v); p.setXYZ(i, v.x, v.y, v.z);
    const { x, y, z } = n, ax = Math.abs(x), fr = smooth(0.3, 0.7, z);
    let r = 1, gg = 1, bb = 1;
    const mul = (k, kr = k, kg = k, kb = k) => { r *= kr; gg *= kg; bb *= kb; };
    const st = beardMask(beard, x, y, z); // stubble where the beard grows, so its edge fades into the skin
    mul(1, 1 - 0.55 * st, 1 - 0.57 * st, 1 - 0.56 * st);
    const lip = Math.max(g2(x / 1.55, y + 0.405, 0.028), g2(x / 1.7, y + 0.47, 0.04)) * fr;
    mul(1, 1 - 0.2 * lip, 1 - 0.55 * lip, 1 - 0.45 * lip); // lips: deeper, rosier
    const under = g2(ax - 0.3, y + 0.105, 0.055) * fr;
    mul(1, 1 - 0.14 * under, 1 - 0.17 * under, 1 - 0.12 * under); // a little shadow under the eyes
    const sock = g2(ax - 0.31, y - 0.04, 0.09) * fr;
    mul(1, 1 - 0.12 * sock, 1 - 0.14 * sock, 1 - 0.12 * sock); // the eye sockets and lids
    const warm = (g2(x / 1.2, y + 0.22, 0.06) + 0.8 * g2(ax - 0.42, y + 0.14, 0.14)) * fr;
    mul(1, 1 + 0.03 * warm, 1 - 0.05 * warm, 1 - 0.06 * warm); // the nose tip and cheeks a touch warmer
    const shade = 0.2 * g2(x / 1.5, y + 0.3, 0.03) + 0.14 * Math.exp(-Math.pow(segDist(ax, y, 0.115, -0.25, 0.2, -0.47) / 0.025, 2)) + 0.12 * g2(x / 2, y + 0.54, 0.035);
    mul(1 - shade * fr); // under the nose, the folds beside the mouth, above the chin
    mul(1 + 0.05 * smooth(0.3, 0.6, y) * fr); // a lighter forehead
    const mot = 1 + 0.035 * sn(x * 21 + z * 7, y * 21) + 0.02 * sn(x * 63, y * 63 + z * 11); // skin is never one flat colour
    col.push(r * mot, gg * mot, bb * mot);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return (headGeos[beard] = g);
}
// The beard as hair with depth: a shell over the skin, thickest where it grows fullest and thinning
// to nothing at its edge, clumped like real hair. Grey runs through the boss's.
const beardGeos = {};
function beardGeometry(beard) {
  if (beardGeos[beard]) return beardGeos[beard];
  const g = new THREE.SphereGeometry(1, 240, 180), p = g.attributes.position, col = [], mk = [], n = new THREE.Vector3(), v = new THREE.Vector3();
  const thick = beard === 'full' ? 0.036 : beard === 'goatee' ? 0.026 : 0.022;
  const base = new THREE.Color(beard === 'full' ? '#2e241e' : '#1e1612'), grey = new THREE.Color('#8a8580');
  for (let i = 0; i < p.count; i++) {
    n.set(p.getX(i), p.getY(i), p.getZ(i)).normalize();
    const b = beardMask(beard, n.x, n.y, n.z); mk.push(b);
    const clump = lerp(1, 0.7 + 0.3 * sn(n.x * 55 + n.z * 20, n.y * 55) + 0.15 * sn(n.x * 140, n.y * 140 + n.z * 40), smooth(0.35, 0.85, b)); // smooth near the edge: noise there makes it jagged
    const fullness = smooth(0.08, 0.75, b) * (n.y < -0.5 ? 1 + 0.25 * smooth(-0.5, -0.8, n.y) : 1); // fuller at the chin
    facePoint(n, v).addScaledVector(n, R * ((0.003 + thick * fullness * clump))); // at its edge it dips under the skin: a soft line, no steps
    p.setXYZ(i, v.x, v.y, v.z);
    const sh = 0.75 + 0.35 * clump, gr = beard === 'full' ? 0.35 * smooth(0.2, 0.7, sn(n.x * 30, n.y * 90)) * smooth(-0.4, -0.7, n.y) : 0;
    col.push((base.r + (grey.r - base.r) * gr) * sh, (base.g + (grey.g - base.g) * gr) * sh, (base.b + (grey.b - base.b) * gr) * sh, smooth(0.03, 0.55, b));
  }
  const src = g.index.array, keep = [];
  for (let i = 0; i < src.length; i += 3) if (Math.max(mk[src[i]], mk[src[i + 1]], mk[src[i + 2]]) > 0.02) keep.push(src[i], src[i + 1], src[i + 2]);
  g.setIndex(keep);
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  return (beardGeos[beard] = g);
}
function orient(o, n, roll = 0) {
  o.quaternion.setFromUnitVectors(Z_AXIS, n);
  if (roll) o.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(Z_AXIS, roll));
}
// A real eye: a ball that turns in its socket, and two lids that close over it from the corners.
function drawEyeball(x, w, h) { // laid out from the pupil (top) round to the back
  const px = (deg) => (deg / 180) * h, G = x.createLinearGradient(0, 0, 0, h);
  G.addColorStop(0, '#efe8df'); G.addColorStop(0.3, '#ece3d8'); G.addColorStop(0.42, '#dcc0b0'); G.addColorStop(1, '#b98a7c');
  x.fillStyle = G; x.fillRect(0, 0, w, h);
  x.strokeStyle = 'rgba(176,70,58,.16)'; x.lineWidth = 1.4; // a few fine veins, from the back forward
  for (let i = 0; i < 46; i++) { let u = Math.random() * w, v = px(85); x.beginPath(); x.moveTo(u, v); while (v > px(40 + Math.random() * 22)) { u += (Math.random() - 0.5) * 22; v -= 12; x.lineTo(u, v); } x.stroke(); }
  const R1 = px(29), g = x.createLinearGradient(0, 0, 0, R1); // the iris: amber round the pupil, darker outward, a dark ring at its edge
  g.addColorStop(0, '#7a4c22'); g.addColorStop(0.45, '#6a3f1c'); g.addColorStop(0.8, '#42240f'); g.addColorStop(0.93, '#1c0e06'); g.addColorStop(1, 'rgba(40,24,16,.35)');
  x.fillStyle = g; x.fillRect(0, 0, w, R1);
  for (let i = 0; i < 520; i++) { const u = Math.random() * w, a = 0.1 + Math.random() * 0.25; x.strokeStyle = Math.random() < 0.55 ? `rgba(196,132,66,${a})` : `rgba(20,8,2,${a})`; x.lineWidth = 1 + Math.random() * 3; x.beginPath(); x.moveTo(u, px(11)); x.lineTo(u + (Math.random() - 0.5) * 14, px(17 + Math.random() * 10)); x.stroke(); }
  x.fillStyle = '#070403'; x.fillRect(0, 0, w, px(11));
}
const EYE = {}; // shared shapes
const EYE_R = 0.03;
function makeEye(side) {
  if (!EYE.ball) {
    EYE.ball = new THREE.SphereGeometry(EYE_R, 48, 40).rotateX(Math.PI / 2);
    EYE.up = new THREE.SphereGeometry(EYE_R * 1.075, 36, 14, 0, Math.PI * 2, 0, Math.PI / 2); // half a shell: it turns about the line through the corners
    EYE.lo = EYE.up.clone().rotateX(Math.PI).scale(0.965, 0.965, 0.965);
    EYE.lash = new THREE.TorusGeometry(EYE_R * 1.085, 0.0013, 6, 40, Math.PI).rotateX(Math.PI / 2);
    EYE.rim = new THREE.TorusGeometry(EYE_R * 1.03, 0.0011, 6, 40, Math.PI).rotateX(Math.PI / 2);
  }
  const { pos, n } = onHead(side * 0.31, 0.0, 0.95, 0);
  const g = new THREE.Group(), dir = n.clone().lerp(Z_AXIS, 0.6).normalize();
  g.position.copy(pos).addScaledVector(dir, -0.0125); orient(g, dir);
  g.scale.set(1.22, 1.08, 0.66); // set in a shallow curve, not a marble
  g.rotateZ(side * 0.07); // the outer corner a touch higher
  const eb = new THREE.Mesh(EYE.ball, M.eyeball), up = new THREE.Group(), lo = new THREE.Group();
  up.add(new THREE.Mesh(EYE.up, M.lid), new THREE.Mesh(EYE.lash, M.hair));
  lo.add(new THREE.Mesh(EYE.lo, M.lid), new THREE.Mesh(EYE.rim, M.lid));
  g.add(eb, up, lo);
  return { g, eb, up, lo };
}
function setEye(e, open, yaw, pitch) { // open: 1 wide, 0 shut; pitch > 0 looks down. The lids follow the gaze
  const p = clamp(pitch, -0.35, 0.45);
  e.eb.rotation.set(p, clamp(yaw, -0.55, 0.55) - e.g.userData.yaw, 0);
  e.up.rotation.x = lerp(0.2, -0.33 + p * 0.55, open);
  e.lo.rotation.x = lerp(0.2, 0.33 + p * 0.25, open);
}
function makeBrow(side) { // hairs, lying outward along the ridge, thick at the inner end and thinning to a point
  const { pos, n } = onHead(side * 0.29, 0.15, 0.94, 0.001), hairs = [], g = new THREE.Group();
  for (let i = 0; i < 170; i++) {
    const t = i / 170, th = lerp(0.0075, 0.0018, Math.pow(t, 1.4)), y = (Math.random() - 0.5) * 2 * th, arch = 0.011 * Math.sin(Math.PI * clamp(t * 0.8 + 0.1, 0, 1));
    const h = new THREE.ConeGeometry(0.0011, 0.015, 4).translate(0, 0.006, 0);
    hairs.push(place(h, -side * lerp(-0.046, 0.05, t) * -1, arch + y, 0.0015 - 0.012 * t * t, 0, -0.12, side * -lerp(0.75, 1.75, Math.sqrt(t))));
  }
  g.add(new THREE.Mesh(merged(hairs), M.brow));
  g.position.copy(pos);
  g.userData = { n, side };
  return g;
}
const setBrow = (b, theta) => orient(b, b.userData.n, theta);
function makeGlasses() {
  const g = new THREE.Group(), s = new THREE.Shape();
  s.moveTo(-0.036, 0.02);
  s.bezierCurveTo(-0.012, 0.03, 0.026, 0.03, 0.04, 0.017);
  s.bezierCurveTo(0.05, 0.002, 0.042, -0.028, 0.014, -0.036);
  s.bezierCurveTo(-0.012, -0.042, -0.038, -0.024, -0.038, -0.002);
  s.lineTo(-0.036, 0.02);
  const lensGeo = new THREE.ShapeGeometry(s, 16);
  const rim = s.getPoints(48).map((p) => new THREE.Vector3(p.x, p.y, 0));
  const lenses = [];
  for (const side of [-1, 1]) {
    const { pos, n } = onHead(side * 0.33, -0.01, 0.95, 0.036);
    const lg = new THREE.Group();
    lg.position.copy(pos); lg.scale.setScalar(1.3);
    lg.quaternion.setFromUnitVectors(Z_AXIS, n.clone().lerp(Z_AXIS, 0.7).normalize());
    if (side < 0) lg.scale.x = -1.3;
    lg.add(new THREE.Mesh(lensGeo, M.lens), tube(rim, 0.0028, M.gold, 96, true));
    g.add(lg); lenses.push({ lg, side });
  }
  g.updateMatrixWorld(true);
  const inner = lenses.map(({ lg }) => lg.localToWorld(new THREE.Vector3(-0.034, 0.021, 0)));
  const mid = inner[0].clone().add(inner[1]).multiplyScalar(0.5).add(new THREE.Vector3(0, 0.006, 0.004));
  g.add(tube([inner[0], mid, inner[1]], 0.0026, M.gold, 16));
  for (const { lg, side } of lenses) {
    const a = lg.localToWorld(new THREE.Vector3(0.04, 0.017, 0));
    g.add(tube([a, V3(side * 0.2, a.y + 0.004, a.z - 0.05), V3(side * 0.222, a.y + 0.002, 0.03)], 0.0026, M.gold, 16));
  }
  return g;
}
function makeAgal(tails, goldAccent) {
  const g = new THREE.Group(), tilt = new THREE.Group();
  tilt.rotation.x = -0.09; // back sits a little lower
  g.add(tilt);
  const ring = (r, tb, y, m) => { const t = new THREE.Mesh(new THREE.TorusGeometry(r, tb, 12, 80), m); t.rotation.x = Math.PI / 2; t.position.y = y; return t; };
  tilt.add(ring(0.268, 0.019, 0.985 - 0.865, M.agal), ring(0.255, 0.019, 1.018 - 0.865, M.agal));
  if (goldAccent) tilt.add(ring(0.262, 0.0055, 1.0015 - 0.865, M.gold));
  if (tails) {
    for (const dphi of [-0.13, 0.13]) {
      const phi = Math.PI + dphi;
      const pts = [0.958, 0.9, 0.83, 0.76, 0.69].map((y) => { const r = ghutraR(y) + 0.012; return new THREE.Vector3(Math.sin(phi) * r, y - 0.865, Math.cos(phi) * r); });
      g.add(tube(pts, 0.0075, M.agal, 24));
      const tas = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.06, 10), M.agal);
      tas.position.copy(pts[pts.length - 1]); tas.position.y -= 0.03;
      g.add(tas);
    }
  }
  return g;
}
function buildFalcon() {
  const g = new THREE.Group();
  const brown = mat({ color: '#7d6448', roughness: 0.8, sheen: 0.5, sheenColor: '#c8b08a', sheenRoughness: 0.6 });
  const cream = mat({ map: canvasTex(128, 128, (x, w, h) => { x.fillStyle = '#cdb48c'; x.fillRect(0, 0, w, h); x.fillStyle = '#5e452c'; for (let i = 0; i < 150; i++) { x.beginPath(); x.ellipse(Math.random() * w, Math.random() * h, 1.3, 4, 0, 0, 7); x.fill(); } }), roughness: 0.85 });
  const dark = mat({ color: '#5f4a34', roughness: 0.8 });
  const hoodM = mat({ color: '#7a2a1c', roughness: 0.45, clearcoat: 0.6 });
  const yellow = mat({ color: '#e8b830', roughness: 0.5 }, false);
  const beakM = mat({ color: '#2a2a2e', roughness: 0.35 }, false);
  g.add(ball(brown, 0.062, 0.085, 0.066, 0, 0.09, 0), ball(cream, 0.05, 0.07, 0.04, 0, 0.085, 0.03));
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.01, 0.09), dark);
  tail.position.set(0, 0.035, -0.06); tail.rotation.x = -0.9;
  g.add(tail);
  const head = new THREE.Group();
  head.position.set(0, 0.175, 0.012);
  head.add(ball(brown, 0.045), ball(cream, 0.038, 0.03, 0.03, 0, -0.012, 0.018));
  const hood = new THREE.Mesh(new THREE.SphereGeometry(0.049, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.62), hoodM);
  hood.rotation.x = 0.3;
  const plume = new THREE.Mesh(new THREE.ConeGeometry(0.009, 0.04, 8), M.gold);
  plume.position.set(0, 0.062, 0.016);
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.03, 10), beakM);
  beak.rotation.x = Math.PI / 2 + 0.5; beak.position.set(0, -0.012, 0.05);
  head.add(hood, plume, beak, ball(yellow, 0.009, 0.009, 0.009, 0, -0.002, 0.044));
  g.add(head);
  const wings = [];
  for (const s of [-1, 1]) {
    const p = new THREE.Group();
    p.position.set(s * 0.05, 0.13, -0.005);
    const w = ball(dark, 0.022, 0.085, 0.055, s * 0.012, -0.05, -0.008);
    w.rotation.z = s * 0.12;
    p.add(w); g.add(p); wings.push(p);
  }
  for (const s of [-1, 1]) { const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.006, 0.03, 8), yellow); leg.position.set(s * 0.02, 0.012, 0.012); g.add(leg); }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { g, head, wings, lookY: 0, nextLook: 0 };
}

let blobTex = null, starTex = null;
function buildBot(d) {
  const key = d.key || '';
  const robeMat = weave(mat({ color: d.robe, roughness: 0.82, sheen: 0.75, sheenColor: '#ffffff', sheenRoughness: 0.5 }), 'terlenka', 9, 6, 0.4);
  const bishtMat = d.bisht ? weave(mat({ color: d.bisht, roughness: 0.6, sheen: 1, sheenColor: d.bishtSheen, sheenRoughness: 0.32, side: THREE.DoubleSide }), 'poly_wool_herringbone', 7, 5, 0.6) : null;
  const blushMat = mat({ color: '#ff8c84', roughness: 0.85, transparent: true, opacity: 0.36, depthWrite: false }, false);
  const root = new THREE.Group(), body = new THREE.Group();
  root.add(body);

  const stride = { value: new THREE.Vector2() }; // where the feet are, for the cloth
  const robeW = windCloth(weave(mat({ color: d.robe, roughness: 0.82, sheen: 0.75, sheenColor: '#ffffff', sheenRoughness: 0.5 }), 'terlenka', 9, 6, 0.4), 'robe', stride);
  body.add(new THREE.Mesh(freeAt(thobeGeometry(d.tummy), FREE.robe), robeW));
  const feet = [];
  for (const sx of [-1, 1]) { const f = makeFoot(); f.scale.setScalar(1.3); f.position.set(sx * 0.075, 0, 0.065); f.rotation.y = sx * 0.12; body.add(f); feet.push(f); }
  if (d.placket) body.add(makePlacket(robeMat, d.placket === 'gold' ? M.gold : M.pearl, d.tummy));
  if (d.tassel) body.add(makeTassel(d.tummy));
  if (bishtMat) body.add(makeBisht(windCloth(weave(mat({ color: d.bisht, roughness: 0.6, sheen: 1, sheenColor: d.bishtSheen, sheenRoughness: 0.32, side: THREE.DoubleSide }), 'poly_wool_herringbone', 7, 5, 0.6), 'bisht', stride), d.tummy,
    windCloth(weave(mat({ color: '#d8a544', metalness: 0.85, roughness: 0.42, side: THREE.DoubleSide }, false), 'poly_wool_herringbone', 2, 40, 0.8, false), 'bisht', stride)));
  const armL = makeArm(1, d, robeMat, bishtMat), armR = makeArm(-1, d, robeMat, bishtMat);
  body.add(armL.pivot, armR.pivot);

  const headPivot = new THREE.Group();
  headPivot.position.y = NECK_Y;
  body.add(headPivot);
  const neckM = new THREE.Mesh(new THREE.CylinderGeometry(0.043, 0.05, 0.13, 20), M.skin); // the neck, under the collar and the ghutra
  neckM.position.y = 0.045; headPivot.add(neckM);
  const head = new THREE.Group();
  head.position.y = HEAD_UP;
  head.scale.setScalar(HEAD_K);
  headPivot.add(head);
  head.add(new THREE.Mesh(headGeometry(d.beard), M.headSkin));

  const eyes = [makeEye(-1), makeEye(1)];
  eyes.forEach((e) => { head.add(e.g); e.g.userData.yaw = Math.atan2(new THREE.Vector3(0, 0, 1).applyQuaternion(e.g.quaternion).x, 1) * 0.92; });
  const brows = [makeBrow(-1), makeBrow(1)];
  brows.forEach((b) => { setBrow(b, -b.userData.side * 0.12); head.add(b); });
  for (const side of [-1, 1]) { // a faint flush on the cheeks, mostly gone now: real faces don't blush pink discs
    const { pos, n } = onHead(side * 0.5, -0.15, 0.85, 0.003);
    const c = new THREE.Mesh(new THREE.CircleGeometry(0.03, 24), blushMat);
    c.position.copy(pos); orient(c, n); c.scale.set(1.3, 0.8, 1);
    head.add(c);
  }
  const mp = onHead(0, -0.43, 0.92, 0.002);
  const ARC_M = 0.8;
  const smileM = new THREE.Group(); // lips: the line between them, and the fuller lower lip
  const line = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.0032, 6, 24, ARC_M), M.mouth);
  line.rotation.z = -Math.PI / 2 - ARC_M / 2; line.position.y = 0.09;
  line.scale.set(1, 1, 0.6); smileM.add(line);
  smileM.position.copy(mp.pos); orient(smileM, mp.n.clone().lerp(Z_AXIS, 0.4).normalize());
  const mouthOpen = new THREE.Group();
  mouthOpen.position.copy(mp.pos); orient(mouthOpen, mp.n);
  mouthOpen.add(ball(M.mouth, 0.03, 0.02, 0.01), ball(M.porcelain, 0.022, 0.004, 0.006, 0, 0.013, 0.004), ball(M.tongue, 0.016, 0.008, 0.008, 0, -0.01, 0.004),
    ball(M.lip, 0.033, 0.006, 0.007, 0, 0.019, 0.001), ball(M.lip, 0.03, 0.007, 0.007, 0, -0.02, 0.001));
  mouthOpen.visible = false;
  head.add(smileM, mouthOpen);
  { const bm = new THREE.Mesh(beardGeometry(d.beard), M.beardHair); bm.renderOrder = 1; head.add(bm); }
  for (const sx of [-1, 1]) { const { pos, n } = onHead(sx * 0.055, -0.285, 0.95, -0.004); const ns = ball(M.nostril, 0.0115, 0.006, 0.011); ns.position.copy(pos); orient(ns, n.clone().lerp(new THREE.Vector3(0, -1, 0), 0.6).normalize()); head.add(ns); } // nostrils

  const gh = ghutraGeometry();
  const turn = { value: new THREE.Matrix3() }, ghMat = M.ghutraW(d.ghutra === 'red', turn);
  for (const o of [new THREE.Mesh(gh.geo, ghMat), tube(gh.hem, 0.0065, ghMat, 120), tube(gh.bottom, 0.006, ghMat, 120)]) { freeAt(o.geometry, FREE.ghutra); headSlim(o.geometry); head.add(o); }
  const agal = makeAgal(d.tails, d.goldAgal); agal.scale.x = 0.9; head.add(agal);
  const glasses = d.glasses ? makeGlasses() : null;
  if (glasses) head.add(glasses);

  root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; if (o.material.userData.cloth) o.customDepthMaterial = o.material.userData.cloth; } });

  const blob = new THREE.Mesh(new THREE.CircleGeometry(0.3, 32), new THREE.MeshBasicMaterial({ map: blobTex, color: 0x000000, transparent: true, depthWrite: false, opacity: 0.55 }));
  blob.rotation.x = -Math.PI / 2; blob.position.y = 0.004;
  root.add(blob);
  const proxy = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 1.4, 12), new THREE.MeshBasicMaterial({ visible: false }));
  proxy.position.y = 0.7;
  root.add(proxy);

  const dizzy = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: starTex, color: new THREE.Color(2.4, 2.0, 0.45), depthWrite: false, fog: false }));
    sp.scale.setScalar(0.075);
    const a = (i / 3) * Math.PI * 2;
    sp.position.set(Math.cos(a) * 0.2, 0.02 * i, Math.sin(a) * 0.2);
    dizzy.add(sp);
  }
  dizzy.visible = false;

  const labels = $('labels');
  const bubble = document.createElement('div'); bubble.className = 'bubble'; labels.appendChild(bubble);
  const tag = document.createElement('div'); tag.className = 'tag bot-tag'; tag.textContent = d.label || ''; labels.appendChild(tag);
  const badge = document.createElement('div'); badge.className = 'badge'; badge.style.display = 'none'; labels.appendChild(badge);

  const b = {
    key, def: d, root, body, feet, headPivot, head, armL, armR, eyes, brows, smileM, mouthOpen, blushMat, blob, proxy, dizzy, glasses, bubble, tag, badge,
    id: '', status: 'idle', title: '', home: null, laptop: null, tagOn: true,
    falcon: d.falcon ? buildFalcon() : null,
    stride, turn, lid: 1, gz: { yaw: 0, p: 0, next: 0 }, ges: null, nextGes: T + 3 + rnd() * 8,
    seed: rnd() * 10, mode: 'idle', mt: 0, level: 1, combo: 0, lastPoke: -9, sq: 1, sqV: 0, talks: [], bub: null,
    lookY: 0, nextLook: 1 + rnd() * 2, nextBlink: 1 + rnd() * 3, blinkUntil: 0, salamDur: 2,
    restL: d.falcon ? { x: -0.5, z: 0.1, e: 1.12 } : { x: 0.05, z: 0.13 }, restR: { x: 0.05, z: -0.13 },
    cur: { hx: 0, hy: 0, hz: 0, Lx: 0, Ly: 0, Lz: 0.13, Rx: 0, Ry: 0, Rz: -0.13, Le: 0.25, Re: 0.25, Li: 0.1, Ri: 0.1, brow: -0.12, smile: 1, blush: 0.36 },
    pose: {},
  };
  if (d.falcon) { b.cur.Lx = -0.5; b.cur.Lz = 0.1; b.cur.Le = 1.12; }
  proxy.userData.bot = b;
  return b;
}

// ---------------------------------------------------------------- props
function buildCarpet() {
  const g = new THREE.Group();
  const top = canvasTex(1024, 683, drawCarpet);
  const sideM = mat({ color: '#1c2550', roughness: 0.9 }, false);
  const topM = weave(mat({ map: top, roughness: 0.95, sheen: 0.4, sheenColor: '#ff9a7a', sheenRoughness: 0.7 }), 'quatrefoil_jacquard_fabric', 5, 3.4, 0.7);
  const c = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.018, 2.4), [sideM, sideM, topM, sideM, sideM, sideM]);
  c.position.y = 0.009; c.receiveShadow = true;
  g.add(c);
  const fr = canvasTex(64, 256, (x, w, h) => {
    x.clearRect(0, 0, w, h); x.strokeStyle = '#efe6d2'; x.lineWidth = 2;
    for (let y = 2; y < h; y += 5) { x.beginPath(); x.moveTo(0, y); x.lineTo(w - (y * 7) % 13, y + (Math.random() - 0.5) * 2); x.stroke(); }
  });
  const frM = mat({ map: fr, alphaTest: 0.4, transparent: false, side: THREE.DoubleSide, roughness: 0.9 }, false);
  for (const s of [-1, 1]) {
    const f = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 2.3), frM);
    f.rotation.x = -Math.PI / 2; if (s < 0) f.rotation.z = Math.PI;
    f.position.set(s * 1.845, 0.004, 0);
    f.receiveShadow = true;
    g.add(f);
  }
  return g;
}
function buildLantern(i) {
  const g = new THREE.Group();
  const lattice = canvasTex(128, 256, (x, w, h) => {
    x.fillStyle = '#000'; x.fillRect(0, 0, w, h); x.fillStyle = '#fff';
    for (let y = 40; y < h; y += 58) { starPoly(x, w / 2, y, 22, 10, 8); x.fill(); }
    for (let y = 12; y < h; y += 29) for (const xx of [16, w - 16]) { x.beginPath(); x.arc(xx, y, 5, 0, Math.PI * 2); x.fill(); }
  });
  lattice.wrapS = THREE.RepeatWrapping; lattice.repeat.set(6, 1);
  const glass = mat({ color: '#2c1d0c', metalness: 0.6, roughness: 0.35, emissive: '#ffae55', emissiveMap: lattice, emissiveIntensity: 0.1 }, false);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.1, 0.04, 6), M.brass); base.position.y = 0.02;
  const bodyM = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.24, 6, 1, true), glass); bodyM.position.y = 0.16;
  const roof = new THREE.Mesh(new THREE.ConeGeometry(0.098, 0.12, 6), M.brass); roof.position.y = 0.34;
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.024, 0.04, 12), M.brass); neck.position.y = 0.415;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.006, 8, 24), M.brass); ring.position.y = 0.465;
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.012, 6), M.brass); top.position.y = 0.282;
  g.add(base, bodyM, roof, neck, ring, top);
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.25, 0.01), M.brass);
    post.position.set(Math.sin(a) * 0.075, 0.16, Math.cos(a) * 0.075);
    g.add(post);
  }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  const light = new THREE.PointLight('#ffb066', 0, 9, 2);
  light.position.y = 0.17;
  g.add(light);
  return { g, glass, light, i, baseE: 0.1, baseI: 0 };
}
function buildCoffeeSet() {
  const g = new THREE.Group();
  const tray = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.165, 0.012, 40), M.brass); tray.position.y = 0.006;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.168, 0.005, 6, 48), M.brass); rim.rotation.x = Math.PI / 2; rim.position.y = 0.013;
  g.add(tray, rim);
  const P = [[0.0, 0.0], [0.074, 0.0], [0.082, 0.012], [0.084, 0.04], [0.086, 0.07], [0.078, 0.1], [0.058, 0.125], [0.04, 0.148], [0.034, 0.166], [0.04, 0.188], [0.054, 0.206], [0.058, 0.216], [0.044, 0.222], [0.036, 0.236], [0.03, 0.25], [0.02, 0.262], [0.026, 0.274], [0.014, 0.292], [0.0, 0.305]];
  const dallah = new THREE.Group();
  dallah.add(new THREE.Mesh(new THREE.LatheGeometry(P.map(([r, y]) => new THREE.Vector2(r, y)), 48), M.brass));
  dallah.add(tube([[0.07, 0.085], [0.11, 0.13], [0.135, 0.19], [0.15, 0.245], [0.178, 0.272]].map(([x, y]) => new THREE.Vector3(x, y, 0)), 0.013, M.brass, 32));
  dallah.add(tube([[-0.045, 0.21], [-0.1, 0.205], [-0.12, 0.15], [-0.095, 0.09], [-0.075, 0.075]].map(([x, y]) => new THREE.Vector3(x, y, 0)), 0.008, M.brass, 32));
  dallah.position.set(0.035, 0.012, -0.035); dallah.rotation.y = -0.6;
  g.add(dallah);
  const cupP = [[0.0, 0.0], [0.016, 0.0], [0.02, 0.006], [0.026, 0.024], [0.029, 0.036], [0.026, 0.036], [0.023, 0.026], [0.0, 0.024]];
  const cupGeo = new THREE.LatheGeometry(cupP.map(([r, y]) => new THREE.Vector2(r, y)), 28);
  for (const [x, z] of [[-0.09, 0.07], [-0.02, 0.11], [0.06, 0.1]]) {
    const cup = new THREE.Mesh(cupGeo, M.porcelain); cup.position.set(x, 0.012, z);
    const gr = new THREE.Mesh(new THREE.TorusGeometry(0.0285, 0.0018, 6, 28), M.gold); gr.rotation.x = Math.PI / 2; gr.position.set(x, 0.048, z);
    g.add(cup, gr);
  }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}
function buildCushions() {
  const g = new THREE.Group();
  for (const sx of [-0.62, 0.62]) {
    const c = new THREE.Mesh(new THREE.CapsuleGeometry(0.125, 1.0, 8, 24), M.velvet);
    c.rotation.z = Math.PI / 2; c.position.set(sx, 0.018 + 0.125, -1.36);
    g.add(c);
    for (const dx of [-0.42, 0.42]) {
      const r = new THREE.Mesh(new THREE.TorusGeometry(0.127, 0.008, 8, 32), M.gold);
      r.rotation.y = Math.PI / 2; r.position.set(sx + dx, 0.143, -1.36);
      g.add(r);
    }
  }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

// ---------------------------------------------------------------- homes: tent → majlis → fort → palace
// Throwaway like everything here. Each builder returns a group standing on y = 0 with its front
// facing +z, at chibi scale so the bots (about 1.2 m) look at home in it.
let HM = null;
const homes = [];
const homeGlows = []; // emissive bits that come up after dark: { m, day, night }
const homeLights = []; // { light, base, flicker }
let homeLamp = 0, flameMap = null;
const flames = []; // { sp, w, h, ph }
const XF = new THREE.Matrix4(), XQ = new THREE.Quaternion(), XE = new THREE.Euler(), XP = new THREE.Vector3(), XS = new THREE.Vector3(), YUP = new THREE.Vector3(0, 1, 0);
function place(geo, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  XF.compose(XP.set(x, y, z), XQ.setFromEuler(XE.set(rx, ry, rz, 'YXZ')), XS.set(sx, sy, sz));
  return geo.applyMatrix4(XF);
}
const merged = (list) => mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)), false);
function meshOf(geo, m, cast = true) { const o = new THREE.Mesh(geo, m); o.castShadow = cast; o.receiveShadow = true; return o; }
function segment(a, b, r0, r1 = r0, radial = 6) { // a thin cylinder from a to b
  const d = new THREE.Vector3().subVectors(b, a), L = d.length();
  const geo = new THREE.CylinderGeometry(r1, r0, L, radial, 1);
  geo.translate(0, L / 2, 0);
  XQ.setFromUnitVectors(YUP, d.normalize());
  XF.compose(a, XQ, XS.set(1, 1, 1));
  return geo.applyMatrix4(XF);
}
function scaleUV(geo, s) { const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * s, uv.getY(i) * s); return geo; }
function boxUV(geo, s = 0.45) { // world-scale box projection, so every wall gets the same texel size
  const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    if (ax >= ay && ax >= az) uv.setXY(i, p.getZ(i) * s, p.getY(i) * s);
    else if (ay >= az) uv.setXY(i, p.getX(i) * s, p.getZ(i) * s);
    else uv.setXY(i, p.getX(i) * s, p.getY(i) * s);
  }
  return geo;
}
const mudBox = (w, h, d, r = 0.07) => boxUV(new RoundedBoxGeometry(w, h, d, 2, r));

// ---- textures
function noiseOver(g, w, h, amt) {
  const img = g.getImageData(0, 0, w, h), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * amt; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(img, 0, 0);
}
function blotches(g, w, h, n, rMin, rMax, pick) { // soft stains that wrap, so the texture tiles
  for (let i = 0; i < n; i++) {
    const x = Math.random() * w, y = Math.random() * h, r = rMin + Math.random() * (rMax - rMin), [cr, cg, cb, ca] = pick();
    for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) {
      const cx = x + ox, cy = y + oy;
      if (cx + r < 0 || cx - r > w || cy + r < 0 || cy - r > h) continue;
      const gr = g.createRadialGradient(cx, cy, 0, cx, cy, r);
      gr.addColorStop(0, `rgba(${cr},${cg},${cb},${ca})`); gr.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
      g.fillStyle = gr; g.fillRect(cx - r, cy - r, 2 * r, 2 * r);
    }
  }
}
const repeatTex = (t, u = 1, v = 1) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(u, v); return t; };
function plasterTex(base, dark, light, n) {
  return repeatTex(canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    blotches(g, w, h, n, 16, 96, () => (Math.random() < 0.55 ? [...dark, 0.05 + Math.random() * 0.1] : [...light, 0.05 + Math.random() * 0.09]));
    g.globalAlpha = 0.06; g.strokeStyle = `rgb(${dark.join(',')})`;
    for (let i = 0; i < 30; i++) { const y = Math.random() * h; g.lineWidth = 1 + Math.random() * 2.5; g.beginPath(); g.moveTo(-10, y); g.bezierCurveTo(w * 0.3, y + 7, w * 0.6, y - 7, w + 10, y); g.stroke(); }
    g.globalAlpha = 1;
    noiseOver(g, w, h, 12);
  }));
}
function saduBand(g, w, y0, bh) { // a strip of Bedouin sadu weaving: diamonds, triangles, a hot orange eye
  g.fillStyle = '#8e1c1c'; g.fillRect(0, y0, w, bh);
  const e = Math.max(3, bh * 0.12);
  g.fillStyle = '#17110e'; g.fillRect(0, y0, w, e); g.fillRect(0, y0 + bh - e, w, e);
  g.fillStyle = '#efe3cb'; g.fillRect(0, y0 + e, w, e * 0.45); g.fillRect(0, y0 + bh - e * 1.45, w, e * 0.45);
  const cy = y0 + bh / 2, dh = bh / 2 - e * 1.6, step = w / Math.max(1, Math.round(w / (dh * 2.1)));
  for (let x = 0; x <= w + 0.5; x += step) {
    g.fillStyle = '#efe3cb'; g.beginPath(); g.moveTo(x, cy - dh); g.lineTo(x + dh, cy); g.lineTo(x, cy + dh); g.lineTo(x - dh, cy); g.closePath(); g.fill();
    g.fillStyle = '#17110e'; g.beginPath(); g.moveTo(x, cy - dh * 0.55); g.lineTo(x + dh * 0.55, cy); g.lineTo(x, cy + dh * 0.55); g.lineTo(x - dh * 0.55, cy); g.closePath(); g.fill();
    g.fillStyle = '#e2892d'; g.fillRect(x - dh * 0.16, cy - dh * 0.16, dh * 0.32, dh * 0.32);
    g.fillStyle = '#efe3cb';
    const m = x + step / 2;
    g.beginPath(); g.moveTo(m, cy - dh); g.lineTo(m + dh * 0.3, cy - dh * 0.5); g.lineTo(m - dh * 0.3, cy - dh * 0.5); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(m, cy + dh); g.lineTo(m + dh * 0.3, cy + dh * 0.5); g.lineTo(m - dh * 0.3, cy + dh * 0.5); g.closePath(); g.fill();
  }
}
function initHomeMaterials() {
  const bump = repeatTex(canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
    blotches(g, w, h, 160, 5, 34, () => { const v = Math.random() < 0.5 ? 50 : 210; return [v, v, v, 0.1 + Math.random() * 0.14]; });
    noiseOver(g, w, h, 46);
  }, false));
  const hair = repeatTex(canvasTex(512, 512, (g, w, h) => { // goat hair, woven in long strips sewn edge to edge
    for (let y = 0; y < h; y += 64) {
      const t = 26 + Math.random() * 16, br = Math.random() * 10;
      g.fillStyle = `rgb(${t + 12 + br},${t + 6 + br * 0.6},${t})`; g.fillRect(0, y, w, 64);
      for (let k = 0; k < 900; k++) { // the weft: short uneven threads across the strip
        const x = Math.random() * w, yy = y + Math.random() * 64, v = Math.random() < 0.5 ? 0 : 90;
        g.fillStyle = `rgba(${v + 20},${v + 12},${v},${0.05 + Math.random() * 0.1})`; g.fillRect(x, yy, 1 + Math.random() * 1.5, 3 + Math.random() * 7);
      }
      g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(0, y + 61, w, 3); // the seam
      g.fillStyle = 'rgba(150,130,100,0.18)'; g.fillRect(0, y + 59, w, 1);
    }
    for (const [y, hh, a] of [[64 * 2 + 22, 6, 0.55], [64 * 2 + 31, 3, 0.4], [64 * 5 + 28, 5, 0.45]]) { // pale stripes of sheep's wool
      g.fillStyle = `rgba(214,196,160,${a})`; g.fillRect(0, y, w, hh);
    }
    blotches(g, w, h, 30, 20, 80, () => [120, 96, 70, 0.04 + Math.random() * 0.05]); // sun-faded patches
    noiseOver(g, w, h, 26);
  }));
  const sadu = repeatTex(canvasTex(512, 96, (g, w, h) => { saduBand(g, w, 0, h); noiseOver(g, w, h, 16); }));
  const canvasT = repeatTex(canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#ece3d1'; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 128) { // a sewn seam between panels: a doubled fold and two rows of stitches
      g.fillStyle = 'rgba(110,90,60,0.16)'; g.fillRect(x, 0, 6, h);
      g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(x + 6, 0, 2, h);
      g.fillStyle = 'rgba(90,70,45,0.3)'; for (let y = 0; y < h; y += 6) { g.fillRect(x + 1, y, 1, 3); g.fillRect(x + 4, y + 3, 1, 3); }
    }
    blotches(g, w, h, 40, 20, 70, () => [150, 130, 100, 0.04 + Math.random() * 0.05]);
    noiseOver(g, w, h, 10);
  }));
  const lining = repeatTex(canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#7a1a22'; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(232,190,120,0.35)';
    for (let y = 16; y < h; y += 32) for (let x = ((y / 32) % 2) * 16 + 8; x < w; x += 32) { starPoly(g, x, y, 5, 2.2, 4, Math.PI / 4); g.fill(); }
    for (const x0 of [0, 256]) { g.save(); g.translate(x0 + 64, 0); g.rotate(Math.PI / 2); saduBand(g, h, -32, 64); g.restore(); }
    noiseOver(g, w, h, 14);
  }));
  const valance = repeatTex(canvasTex(512, 128, (g, w, h) => { // sadu band, gold stripe, scalloped hem
    g.clearRect(0, 0, w, h);
    saduBand(g, w, 0, 34);
    g.fillStyle = '#d6a64a'; g.fillRect(0, 34, w, 6);
    g.fillStyle = '#efe7d8'; g.fillRect(0, 40, w, 52);
    const n = 16, cw = w / n;
    for (let i = 0; i < n; i++) { g.beginPath(); g.arc((i + 0.5) * cw, 92, cw / 2, 0, Math.PI); g.fill(); }
    g.strokeStyle = '#8e1c1c'; g.lineWidth = 4;
    for (let i = 0; i < n; i++) { g.beginPath(); g.arc((i + 0.5) * cw, 92, cw / 2 - 3, 0, Math.PI); g.stroke(); }
  }));
  const wood = repeatTex(canvasTex(128, 256, (g, w, h) => {
    g.fillStyle = '#5c3b22'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) {
      const x = Math.random() * w, a = 0.08 + Math.random() * 0.18;
      g.strokeStyle = Math.random() < 0.5 ? `rgba(30,16,8,${a})` : `rgba(140,96,60,${a})`;
      g.lineWidth = 0.6 + Math.random() * 1.8;
      g.beginPath(); g.moveTo(x, 0); for (let y = 0; y <= h; y += 16) g.lineTo(x + Math.sin(y * 0.05 + i) * 2.5, y); g.stroke();
    }
    noiseOver(g, w, h, 10);
  }));
  const mud = plasterTex('#c39a6d', [96, 64, 38], [236, 214, 178], 190);
  const white = plasterTex('#efe8db', [160, 140, 112], [255, 252, 246], 70);
  const stone = repeatTex(canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#d9c9a6'; g.fillRect(0, 0, w, h);
    blotches(g, w, h, 60, 10, 50, () => [150, 125, 90, 0.05 + Math.random() * 0.07]);
    g.strokeStyle = 'rgba(110,88,60,0.45)'; g.lineWidth = 2;
    for (let y = 0; y < h; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); for (let x = ((y / 32) % 2) * 32; x < w; x += 64) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 32); g.stroke(); } }
    noiseOver(g, w, h, 12);
  }));
  const door = canvasTex(256, 512, (g, w, h) => {
    g.fillStyle = '#c8973a'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#7d5a1c'; g.lineWidth = 10; g.strokeRect(10, 10, w - 20, h - 20);
    g.fillStyle = '#7d5a1c'; g.fillRect(w / 2 - 3, 0, 6, h);
    for (let y = 80; y < h - 40; y += 92) for (const x of [w * 0.27, w * 0.73]) {
      g.fillStyle = '#f2cc68'; starPoly(g, x, y, 30, 22, 8); g.fill();
      g.fillStyle = '#9a7024'; starPoly(g, x, y, 16, 10, 8, Math.PI / 8); g.fill();
    }
    g.fillStyle = '#f4d47a'; for (let y = 22; y < h; y += 26) for (const x of [22, w - 22]) { g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2); g.fill(); }
    noiseOver(g, w, h, 10);
  });
  const latDraw = (g, w, h, bar, bg) => { // mashrabiya: turned-wood lattice
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.fillStyle = bar;
    for (let y = 0; y < h; y += 16) g.fillRect(0, y, w, 4);
    for (let x = 0; x < w; x += 16) g.fillRect(x, 0, 4, h);
    for (let y = 8; y < h; y += 16) for (let x = 8; x < w; x += 16) { g.beginPath(); g.arc(x + 2, y + 2, 3.4, 0, Math.PI * 2); g.fill(); }
  };
  const lat = repeatTex(canvasTex(128, 128, (g, w, h) => latDraw(g, w, h, '#6a4527', '#140d08')));
  const latE = repeatTex(canvasTex(128, 128, (g, w, h) => latDraw(g, w, h, '#000', '#fff')));
  const trunk = repeatTex(canvasTex(128, 128, (g, w, h) => { // old leaf bases
    g.fillStyle = '#6a4f33'; g.fillRect(0, 0, w, h);
    for (let y = -16; y < h + 16; y += 16) for (let x = ((y / 16) & 1) * 16 - 16; x < w + 16; x += 32) {
      g.fillStyle = '#806344'; g.beginPath(); g.moveTo(x, y - 9); g.lineTo(x + 15, y); g.lineTo(x, y + 9); g.lineTo(x - 15, y); g.closePath(); g.fill();
      g.strokeStyle = '#3b2a1a'; g.lineWidth = 2; g.stroke();
    }
    noiseOver(g, w, h, 16);
  }));
  const frond = canvasTex(128, 512, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const cx = w / 2;
    for (let y = h - 6; y > 4; y -= 5) {
      const t = 1 - y / h; // 0 at the base (bottom of the canvas), 1 at the tip
      const L = (w / 2 - 4) * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.02 + 0.03)), 0.6);
      for (const s of [-1, 1]) {
        const k = 0.85 + Math.random() * 0.3;
        g.strokeStyle = `rgb(${(78 * k) | 0},${(122 * k) | 0},${(52 * k) | 0})`;
        g.lineWidth = 3.4;
        g.beginPath(); g.moveTo(cx, y); g.quadraticCurveTo(cx + s * L * 0.5, y - L * 0.3, cx + s * L, y - L * 0.55); g.stroke();
      }
    }
    g.strokeStyle = '#8a8a4a'; g.lineWidth = 4; g.beginPath(); g.moveTo(cx, h); g.lineTo(cx, 0); g.stroke();
  });
  // carved plaster: eight-pointed stars and crosses, cut back into shadow
  const carved = (g, w, h, face, cut, line) => {
    g.fillStyle = cut; g.fillRect(0, 0, w, h);
    for (const [x, y] of [[w / 2, h / 2], [0, 0], [w, 0], [0, h], [w, h]]) { g.fillStyle = face; starPoly(g, x, y, w * 0.3, w * 0.215, 8, Math.PI / 8); g.fill(); g.strokeStyle = line; g.lineWidth = w * 0.02; starPoly(g, x, y, w * 0.2, w * 0.13, 8, Math.PI / 8); g.stroke(); g.fillStyle = cut; g.beginPath(); g.arc(x, y, w * 0.05, 0, Math.PI * 2); g.fill(); }
    g.strokeStyle = face; g.lineWidth = w * 0.055; for (const [x, y] of [[w / 2, 0], [0, h / 2], [w, h / 2], [w / 2, h]]) { g.beginPath(); g.arc(x, y, w * 0.12, 0, Math.PI * 2); g.stroke(); }
  };
  const carveT = repeatTex(canvasTex(256, 256, (g, w, h) => { carved(g, w, h, '#efe8db', '#a8977c', '#c4b496'); noiseOver(g, w, h, 8); }));
  const carveB = repeatTex(canvasTex(256, 256, (g, w, h) => carved(g, w, h, '#fff', '#000', '#777'), false));
  const tileT = repeatTex(canvasTex(256, 256, (g, w, h) => { // glazed tile: cream stars and brass lines on deep blue and turquoise
    g.fillStyle = '#16406b'; g.fillRect(0, 0, w, h);
    for (const [x, y] of [[w / 2, 0], [0, h / 2], [w, h / 2], [w / 2, h]]) { g.fillStyle = '#1f8a8c'; starPoly(g, x, y, w * 0.21, w * 0.13, 4); g.fill(); g.strokeStyle = '#d9b25c'; g.lineWidth = 4; g.stroke(); }
    for (const [x, y] of [[w / 2, h / 2], [0, 0], [w, 0], [0, h], [w, h]]) { g.fillStyle = '#efe6d0'; starPoly(g, x, y, w * 0.27, w * 0.18, 8, Math.PI / 8); g.fill(); g.strokeStyle = '#d9b25c'; g.lineWidth = 5; g.stroke(); g.fillStyle = '#16406b'; starPoly(g, x, y, w * 0.13, w * 0.07, 8); g.fill(); }
    noiseOver(g, w, h, 12);
  }));
  const inlayT = repeatTex(canvasTex(512, 512, (g, w, h) => { // marble paving with a star let into each slab
    g.fillStyle = '#e2d8c4'; g.fillRect(0, 0, w, h);
    blotches(g, w, h, 50, 20, 90, () => [160, 140, 110, 0.05 + Math.random() * 0.06]);
    for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) { const cx = (x + 0.5) * w / 2, cy = (y + 0.5) * h / 2; g.fillStyle = (x + y) & 1 ? '#8d6a45' : '#5f7a78'; starPoly(g, cx, cy, 70, 50, 8, Math.PI / 8); g.fill(); g.fillStyle = '#ece4d2'; starPoly(g, cx, cy, 36, 22, 8); g.fill(); g.strokeStyle = 'rgba(95,75,50,0.6)'; g.lineWidth = 3; g.strokeRect(x * w / 2, y * h / 2, w / 2, h / 2); }
    noiseOver(g, w, h, 10);
  }));
  const hedgeT = repeatTex(canvasTex(128, 128, (g, w, h) => { g.fillStyle = '#33502a'; g.fillRect(0, 0, w, h); for (let i = 0; i < 700; i++) { const k = Math.random(); g.fillStyle = `rgb(${45 + k * 60},${75 + k * 70},${35 + k * 30})`; g.beginPath(); g.ellipse(Math.random() * w, Math.random() * h, 4, 2, Math.random() * 3, 0, 7); g.fill(); } }), 4, 3);
  HM = {
    adobe: mat({ map: mud, vertexColors: true, roughness: 0.95, bumpMap: bump, bumpScale: 1.6 }, false),
    clay: mat({ map: mud, color: '#c98a62', roughness: 0.85 }, false),
    gilt: mat({ color: '#e3b14e', metalness: 1, roughness: 0.27, emissive: '#c8792a', emissiveIntensity: 0 }, false),
    carve: mat({ map: carveT, roughness: 0.75, bumpMap: carveB, bumpScale: 3 }, false),
    tile: mat({ map: tileT, roughness: 0.22, clearcoat: 0.8, clearcoatRoughness: 0.1 }),
    inlay: mat({ map: inlayT, roughness: 0.35 }, false),
    lamp: mat({ color: '#f3dcae', emissive: '#ffb45e', emissiveIntensity: 0, roughness: 0.4 }, false),
    hedge: mat({ map: hedgeT, roughness: 0.9 }, false),
    hair: mat({ map: hair, vertexColors: true, roughness: 1, sheen: 0.25, sheenColor: '#6e5e4c', sheenRoughness: 0.8, side: THREE.DoubleSide, envMapIntensity: 0.25 }),
    sadu: mat({ map: sadu, roughness: 0.9, sheen: 0.3, sheenColor: '#ffcaa0', side: THREE.DoubleSide }),
    canvas: mat({ map: canvasT, vertexColors: true, roughness: 0.95, sheen: 0.12, sheenColor: '#fff4e0', shadowSide: THREE.DoubleSide, envMapIntensity: 0.35 }),
    lining: mat({ map: lining, roughness: 0.85, sheen: 0.5, sheenColor: '#ff9a7a', side: THREE.BackSide, envMapIntensity: 0.4 }),
    curtain: mat({ map: lining, roughness: 0.8, sheen: 0.6, sheenColor: '#ff9a7a', side: THREE.DoubleSide }),
    valance: mat({ map: valance, alphaTest: 0.5, roughness: 0.85, side: THREE.DoubleSide }),
    pole: mat({ map: wood, roughness: 0.75 }, false),
    rope: mat({ color: '#b39874', roughness: 0.9 }, false),
    stoneGrey: mat({ color: '#7a6e60', roughness: 0.95, vertexColors: true }, false),
    char: mat({ color: '#1c1410', roughness: 1 }, false),
    ember: mat({ color: '#2a160c', emissive: '#ff5a14', emissiveIntensity: 0.5, roughness: 0.9 }, false),
    mud: mat({ map: mud, roughness: 0.95, bumpMap: bump, bumpScale: 1.6 }, false),
    dark: mat({ color: '#21170f', emissive: '#ffa955', emissiveIntensity: 0, roughness: 1 }, false), // window slits, lit from inside at night
    wood: mat({ map: wood, roughness: 0.68 }, false),
    stud: mat({ color: '#b48e3e', metalness: 1, roughness: 0.42 }, false),
    white: mat({ map: white, roughness: 0.6, bumpMap: bump, bumpScale: 0.4 }, false),
    stone: mat({ map: stone, roughness: 0.82 }, false),
    goldDoor: mat({ map: door, metalness: 1, roughness: 0.3 }, false),
    lattice: mat({ map: lat, emissive: '#ffb468', emissiveMap: latE, emissiveIntensity: 0, roughness: 0.65 }, false),
    water: mat({ color: '#13414b', roughness: 0.03, clearcoat: 1, clearcoatRoughness: 0.02 }),
    jet: new THREE.MeshBasicMaterial({ color: '#e8f4ff', transparent: true, opacity: 0.45, depthWrite: false }),
    trunk: mat({ map: trunk, roughness: 0.94, bumpMap: trunk, bumpScale: 1.2 }, false),
    frond: mat({ map: frond, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.62, sheen: 0.5, sheenColor: '#d8e8a0', sheenRoughness: 0.5 }),
    date: mat({ color: '#b25d1a', roughness: 0.32, clearcoat: 0.7 }),
    flag: mat({ color: '#7a1430', roughness: 0.7, sheen: 0.6, sheenColor: '#ff9ab0', side: THREE.DoubleSide }),
  };
  weave(HM.hair, 'hessian_230', 3.5, 3.5, 1.0, false);
  for (const k of ['hair', 'canvas']) { ownEnv.add(HM[k]); if (envRT) HM[k].envMap = envRT.texture; }
  weave(HM.sadu, 'quatrefoil_jacquard_fabric', 3, 3, 0.6, false);
  weave(HM.valance, 'quatrefoil_jacquard_fabric', 3, 1, 0.5, false);
  weave(HM.canvas, 'rough_linen', 4, 4, 0.7, false);
  weave(HM.lining, 'quatrefoil_jacquard_fabric', 4, 4, 0.5, false);
  weave(HM.curtain, 'quatrefoil_jacquard_fabric', 4, 4, 0.5, false);
  weave(HM.mud, 'clay_plaster', 1.5, 1.5, 1.0);
  weave(HM.adobe, 'clay_plaster', 1.5, 1.5, 1.0);
  weave(HM.white, 'clay_plaster', 1.5, 1.5, 0.5, false);
  homeGlows.push({ m: HM.gilt, day: 0, night: 0.07 }, { m: HM.lamp, day: 0.05, night: 1.7 });
  homeGlows.push({ m: HM.lattice, day: 0, night: 2.4 }, { m: HM.ember, day: 0.6, night: 3.0 }, { m: HM.dark, day: 0, night: 1.5 });
  flameMap = canvasTex(64, 128, (g, w, h) => { // a soft teardrop, brightest low down
    const gr = g.createRadialGradient(w / 2, h * 0.74, 2, w / 2, h * 0.64, h * 0.52);
    gr.addColorStop(0, 'rgba(255,244,214,1)'); gr.addColorStop(0.28, 'rgba(255,176,70,0.9)'); gr.addColorStop(0.62, 'rgba(232,84,22,0.35)'); gr.addColorStop(1, 'rgba(120,20,0,0)');
    g.fillStyle = gr; g.beginPath(); g.moveTo(w / 2, 3);
    g.bezierCurveTo(w * 0.96, h * 0.52, w * 0.86, h * 0.97, w / 2, h - 3); g.bezierCurveTo(w * 0.14, h * 0.97, w * 0.04, h * 0.52, w / 2, 3); g.fill();
  });
}
function pennant(len = 0.6, h = 0.32) {
  const geo = new THREE.PlaneGeometry(len, h, 10, 2), p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i) + len / 2, y = p.getY(i); p.setXYZ(i, x, y * (1 - (x / len) * 0.92), 0.05 * Math.sin(x * 9) * (x / len)); }
  geo.computeVertexNormals();
  return geo;
}

// ---- a date palm, as bare geometry, so a grove can merge many of them into a few meshes
function palmParts(h = 3.6, seed = 1, dates = false, ox = 0, oy = 0, oz = 0, out = { trunk: [], frond: [], date: [] }, lod = 0) {
  let s = (seed * 9301 + 49297) >>> 0;
  const rr = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const az = rr() * Math.PI * 2, lean = 0.06 + rr() * 0.12;
  const top = new THREE.Vector3(Math.cos(az) * lean * h, h, Math.sin(az) * lean * h);
  const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(top.x * 0.12, h * 0.33, top.z * 0.12), new THREE.Vector3(top.x * 0.5, h * 0.68, top.z * 0.5), top]);
  const SEG = lod ? 16 : 30, RAD = lod ? 7 : 10, fr = curve.computeFrenetFrames(SEG, false), pos = [], nor = [], uv = [], idx = [];
  for (let i = 0; i <= SEG; i++) {
    const u = i / SEG, c = curve.getPointAt(u), N = fr.normals[i], B = fr.binormals[i];
    const r = 0.15 * (1 - 0.3 * u) + 0.13 * Math.exp(-u * 16) + 0.01 * Math.sin(u * h * 18);
    for (let j = 0; j <= RAD; j++) {
      const a = (j / RAD) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      const nx = ca * N.x + sa * B.x, ny = ca * N.y + sa * B.y, nz = ca * N.z + sa * B.z;
      pos.push(ox + c.x + nx * r, oy + c.y + ny * r, oz + c.z + nz * r); nor.push(nx, ny, nz); uv.push((j / RAD) * 2, (u * h) / 0.42);
    }
  }
  for (let i = 0; i < SEG; i++) for (let j = 0; j < RAD; j++) { const a = i * (RAD + 1) + j, b = a + RAD + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const tg = new THREE.BufferGeometry();
  tg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  tg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  tg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  tg.setIndex(idx);
  out.trunk.push(tg, place(new THREE.SphereGeometry(0.2, lod ? 8 : 12, lod ? 6 : 10), ox + top.x, oy + top.y - 0.08, oz + top.z, 0, 0, 0, 1, 0.8, 1));
  const NF = 18;
  for (let k = 0; k < NF; k++) {
    const young = k >= NF - 4;
    const faz = young ? rr() * Math.PI * 2 : (k / (NF - 4)) * Math.PI * 2 + rr() * 0.4;
    const elev = young ? 0.8 + rr() * 0.4 : -0.42 + (k % 3) * 0.3 + rr() * 0.16;
    const len = h * (young ? 0.36 : 0.5 + rr() * 0.12), wid = len * 0.42, droop = young ? 0.05 : 0.16 + rr() * 0.12;
    const n = 12, FP = [], FU = [], FI = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n, sx = t * len;
      const x = Math.cos(elev) * sx, y = Math.sin(elev) * sx - (droop * sx * sx) / len;
      const wv = wid * 0.5 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.06 + t * 0.98)), 0.55);
      FP.push(x, y + wv * 0.35, -wv, x, y, 0, x, y + wv * 0.35, wv);
      FU.push(0, t, 0.5, t, 1, t);
    }
    for (let i = 0; i < n; i++) { const a = i * 3; FI.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5); }
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute(FP, 3));
    fg.setAttribute('uv', new THREE.Float32BufferAttribute(FU, 2));
    fg.setIndex(FI); fg.computeVertexNormals();
    out.frond.push(place(fg, ox + top.x, oy + top.y - 0.05, oz + top.z, faz));
  }
  if (dates) {
    for (const a of [az + 1.2, az + 3.6]) {
      const cx = top.x + Math.cos(a) * 0.2, cz = top.z + Math.sin(a) * 0.2;
      for (let i = 0; i < 28; i++) { const t = rr(), r = 0.13 * (1 - t * 0.7) * Math.sqrt(rr()), b = rr() * Math.PI * 2; out.date.push(place(new THREE.SphereGeometry(0.028, 8, 6), ox + cx + Math.cos(b) * r, oy + top.y - 0.2 - t * 0.36, oz + cz + Math.sin(b) * r, 0, 0, 0, 1, 1.3, 1)); }
    }
  }
  return out;
}
function buildPalm(h = 3.6, seed = 1, dates = false) {
  const P = palmParts(h, seed, dates), g = new THREE.Group();
  g.add(meshOf(merged(P.trunk), HM.trunk), meshOf(merged(P.frond), HM.frond));
  if (P.date.length) g.add(meshOf(merged(P.date), HM.date));
  return g;
}

function tint(geo, f) { // per-vertex colour: sun fading, dust and dirt (multiplies the texture)
  const p = geo.attributes.position, c = new Float32Array(p.count * 3), o = [1, 1, 1];
  for (let i = 0; i < p.count; i++) { o[0] = o[1] = o[2] = 1; f(p.getX(i), p.getY(i), p.getZ(i), o); c[i * 3] = o[0]; c[i * 3 + 1] = o[1]; c[i * 3 + 2] = o[2]; }
  geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return geo;
}
function sagRope(out, a, b, r = 0.006, droop = 0.025, n = 6) { // a guy rope with a little belly in it
  let prev = a; const L = a.distanceTo(b);
  for (let i = 1; i <= n; i++) { const t = i / n, q = new THREE.Vector3().lerpVectors(a, b, t); q.y -= droop * 4 * t * (1 - t) * L; out.push(segment(prev, q, r, r, 5)); prev = q; }
}
function pegAt(out, b, dirX, dirZ) { // a wooden stake leaning away from the tent, its rope loop round the head
  const lean = 0.4, a = Math.atan2(dirX, dirZ);
  out.push(place(new THREE.CylinderGeometry(0.016, 0.007, 0.22, 6), b.x, 0.05, b.z, a, lean));
  out.push(place(new THREE.CylinderGeometry(0.022, 0.022, 0.03, 6), b.x + Math.sin(a) * 0.04, 0.13, b.z + Math.cos(a) * 0.04, a, lean));
}
const dustAt = (y, x, z, o, k = 1, col = [2.3, 1.95, 1.5]) => { // dust thrown up on the cloth's hem, uneven along it
  const d = k * smooth(0.45, 0.0, y) * (0.6 + 0.4 * sn(x * 3.1 + 7, z * 3.1));
  for (let i = 0; i < 3; i++) o[i] *= lerp(1, col[i], d);
};

// ---- 1 · Bedouin tent (bayt al-sha'ar): woven goat hair on poles, the long front side open
function buildBedouinTent() {
  const g = new THREE.Group();
  const W = 3.4, D = 2.5, yF = 1.12, yR = 1.6, yB = 0.6, zF = D / 2 + 0.22, zR = -0.15, zB = -D / 2, xE = W / 2 + 0.15;
  const PX = [-1.25, -0.42, 0.42, 1.25];
  const nearPole = (x) => Math.min(...PX.map((p) => Math.abs(x - p)));
  const roofY = (x, z) => {
    let y;
    if (z >= zR) { const t = (z - zR) / (zF - zR); y = lerp(yR, yF, Math.pow(t, 1.1)) - 0.07 * Math.sin(Math.PI * t); }
    else { const t = Math.min(1, (zR - z) / (zR - zB)); y = lerp(yR, yB, Math.pow(t, 0.95)) - 0.05 * Math.sin(Math.PI * t); }
    const pole = 1 - smooth(0, 0.42, nearPole(x));
    const ridge = Math.exp(-Math.pow((z - zR) / 0.5, 2)), front = smooth(zF - 0.6, zF, z);
    y += 0.14 * pole * ridge + 0.09 * (pole - 0.6) * front; // cloth peaks over each pole and sags between
    y -= 0.05 * smooth(zB + 0.5, zB, z) * (1 - Math.abs(Math.cos(x * Math.PI / 0.42))); // the back edge pulled down at each rope
    y -= 0.08 * smooth(W / 2 - 0.4, xE, Math.abs(x));
    return y + 0.016 * sn(x * 2.6 + 3, z * 2.6) + 0.006 * sn(x * 9, z * 9);
  };
  const roof = new THREE.PlaneGeometry(2 * xE, zF - zB, 44, 22).rotateX(-Math.PI / 2).translate(0, 0, (zF + zB) / 2);
  {
    const p = roof.attributes.position, uv = roof.attributes.uv;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setY(i, roofY(x, z)); uv.setXY(i, x / 2.2, z / 4.8); }
    roof.computeVertexNormals();
  }
  tint(roof, (x, y, z, o) => { const f = 0.25 + 0.2 * sn(x * 0.9 + 1, z * 0.9); o[0] = 1 + 0.5 * f; o[1] = 1 + 0.35 * f; o[2] = 1 + 0.15 * f; }); // the sun browns the top
  g.add(meshOf(roof, HM.hair));
  const sheet = (n, at, uvOf) => { // a cloth panel hung from the roof's edge
    const geo = new THREE.PlaneGeometry(1, 1, n, 8), p = geo.attributes.position, uv = geo.attributes.uv;
    for (let i = 0; i < p.count; i++) { const u = clamp(p.getX(i) + 0.5, 0, 1), v = clamp(p.getY(i) + 0.5, 0, 1), q = at(u, v); p.setXYZ(i, q.x, q.y, q.z); uv.setXY(i, ...uvOf(q, u, v)); }
    geo.computeVertexNormals();
    return geo;
  };
  // walls: hung from the roof's edge and pegged out at the foot, so they lean out, fold, and the hem lies on the sand
  const fold = (t, k) => 0.045 * Math.sin(t * 7.3 + 0.8 * Math.sin(t * 2.1 + k)) + 0.02 * Math.sin(t * 17 + k);
  const wallTint = (geo) => tint(geo, (x, y, z, o) => dustAt(y, x, z, o));
  const back = sheet(60, (u, v) => { const x = lerp(-xE, xE, u), lo = 1 - v; return { x, y: lerp(-0.02, roofY(x, zB) + 0.02, Math.pow(v, 0.9)), z: zB - 0.3 * Math.pow(lo, 1.4) + fold(x, 0) * lo }; }, (q) => [q.x / 2.2, q.y / 4.8]);
  back.attributes.position && g.add(meshOf(wallTint(back), HM.hair));
  for (const s of [-1, 1]) g.add(meshOf(wallTint(sheet(36, (u, v) => { const z = lerp(zB, zF - 0.6, u), lo = 1 - v, open = smooth(0.7, 1, u); return { x: s * (xE + (0.26 * Math.pow(lo, 1.4) + fold(z, s) * lo) * (1 - 0.6 * open)), y: lerp(lerp(-0.02, 0.5, open), roofY(s * xE, z) + 0.02, Math.pow(v, 0.9)), z }; }, (q) => [q.z / 2.2, q.y / 4.8])), HM.hair));
  for (const s of [-1, 1]) { // the front end of each side wall rolled up and tied
    const roll = new THREE.CylinderGeometry(0.06, 0.06, 1, 10, 1).rotateZ(Math.PI / 2 + s * 0.18);
    const rx = s * (xE + 0.05), ry = 0.55, rz = zF - 0.62;
    g.add(meshOf(tint(place(new THREE.CylinderGeometry(0.055, 0.05, roofY(s * xE, rz) - 0.45, 10, 3), rx, (roofY(s * xE, rz) + 0.45) / 2, rz), (x, y, z, o) => dustAt(y, x, z, o, 0.5)), HM.hair));
  }
  g.add(meshOf(sheet(44, (u, v) => { const x = lerp(-xE, xE, u); return { x, y: roofY(x, zF) - 0.004 - 0.2 * (1 - v), z: zF + 0.006 }; }, (q, u, v) => [q.x / 1.3, v]), HM.sadu, false));
  const wood = [], rope = [];
  for (const px of PX) { // poles: rough, slightly crooked, a little lean
    const hf = roofY(px, zF - 0.05), hr = roofY(px, zR), lean = 0.025 * Math.sin(px * 5);
    wood.push(place(new THREE.CylinderGeometry(0.022, 0.03, hf, 7), px, hf / 2, zF - 0.05, 0, 0, lean));
    wood.push(place(new THREE.CylinderGeometry(0.028, 0.038, hr, 7), px, hr / 2, zR, 0, 0, -lean));
    const b = new THREE.Vector3(px * 1.18, 0.03, zF + 1.0);
    sagRope(rope, new THREE.Vector3(px, hf - 0.02, zF), b); pegAt(wood, b, px * 0.18, 1);
  }
  for (let px = -1.66; px <= 1.67; px += 0.416) { // the back edge is held down all along
    const b = new THREE.Vector3(px * 1.1, 0.03, zB - 0.95);
    sagRope(rope, new THREE.Vector3(px, roofY(px, zB) - 0.01, zB - 0.01), b, 0.005); pegAt(wood, b, px * 0.1, -1);
  }
  for (const s of [-1, 1]) for (const z of [zB + 0.25, 0.05, zF - 0.75]) {
    const b = new THREE.Vector3(s * (xE + 0.95), 0.03, z * 1.1);
    sagRope(rope, new THREE.Vector3(s * (xE + 0.01), roofY(s * xE, z) - 0.01, z), b, 0.005); pegAt(wood, b, s, 0);
  }
  for (const s of [-1, 1]) for (let x = -xE + 0.2; x < xE; x += 0.55) wood.push(place(new THREE.CylinderGeometry(0.01, 0.006, 0.12, 5), x, 0.03, zB - 0.31 + 0.02 * s, 0, -0.3)); // small pegs along the back wall's hem
  for (const s of [-1, 1]) for (let z = zB + 0.25; z < zF - 0.9; z += 0.55) wood.push(place(new THREE.CylinderGeometry(0.01, 0.006, 0.12, 5), s * (xE + 0.27), 0.03, z, 0, 0, s * 0.3));
  g.add(meshOf(merged(wood), HM.pole), meshOf(merged(rope), HM.rope));
  const rug = buildCarpet(); rug.scale.setScalar(0.66); rug.position.set(0, 0.004, 0.08); g.add(rug);
  const cush = buildCushions(); cush.scale.setScalar(0.85); cush.position.set(0, 0, 0.3); g.add(cush);
  const coffee = buildCoffeeSet(); coffee.position.set(0.55, 0.012, 0.35); g.add(coffee);
  const fx = 0, fz = zF + 1.2, stones = [], logs = [];
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2 + 0.2 * Math.sin(k * 3.1), st = new THREE.IcosahedronGeometry(1, 2), sp = st.attributes.position;
    for (let i = 0; i < sp.count; i++) { const x = sp.getX(i), y = sp.getY(i), z = sp.getZ(i), k2 = 1 + 0.22 * sn(x * 2.3 + k * 5, y * 2.3 + z * 1.7); sp.setXYZ(i, x * k2, Math.max(y * k2, -0.4), z * k2); }
    st.computeVertexNormals();
    const r = 0.06 + 0.025 * ((k * 7) % 3) / 2;
    stones.push(tint(place(st, fx + Math.cos(a) * 0.25, 0.025, fz + Math.sin(a) * 0.25, a * 1.7, 0.3 * k, 0, r * 1.2, r * 0.75, r), (x, y, z, o) => { const c = smooth(0.32, 0.18, Math.hypot(x - fx, z - fz)); for (let j = 0; j < 3; j++) o[j] *= 1 - 0.7 * c; }));
  }
  for (let k = 0; k < 3; k++) logs.push(place(new THREE.CylinderGeometry(0.028, 0.032, 0.36, 8), fx, 0.05, fz, (k / 3) * Math.PI, Math.PI / 2 - 0.25));
  g.add(meshOf(merged(stones), HM.stoneGrey), meshOf(merged(logs), HM.char));
  g.add(buildWoodpile(fx + 0.75, fz - 0.1));
  if (Math.random() < 0.6) g.add(buildWaterTank(-(xE + 0.45), zB + 0.45));
  const embers = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 8), HM.ember); embers.scale.y = 0.25; embers.position.set(fx, 0.02, fz); g.add(embers);
  for (let k = 0; k < 3; k++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameMap, color: new THREE.Color(3.2, 2.3, 1.5), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }));
    sp.center.set(0.5, 0.02); sp.position.set(fx + (k - 1) * 0.07, 0.04, fz + (k === 1 ? -0.04 : 0.03));
    g.add(sp); flames.push({ sp, w: k === 1 ? 0.2 : 0.14, h: k === 1 ? 0.42 : 0.28, ph: k * 3.7 });
  }
  const fire = new THREE.PointLight('#ff8a3c', 0, 6, 2); fire.position.set(fx, 0.35, fz); g.add(fire); homeLights.push({ light: fire, base: 3, flicker: true });
  g.userData = { top: 1.8, foot: [-(xE + 0.95), xE + 0.95, zB - 0.95, fz + 0.33], fire: [fx, 0.05, fz] };
  return g;
}

// Camp things, from real Gulf winter camps.
// A wakar: the falconer's perch, a stake driven into the sand with a padded round top, a hooded falcon on it.
function buildWakar(x, z, yaw) {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.62, 8), mat({ color: '#3a3430', roughness: 0.5, metalness: 0.6 }, false));
  pole.position.y = 0.31;
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.07, 0.045, 20), mat({ color: '#2f6b3c', roughness: 0.95 }, false)); // the green turf top falcons grip
  pad.position.y = 0.64;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.008, 6, 20), M.gold); rim.rotation.x = Math.PI / 2; rim.position.y = 0.62;
  const f = buildFalcon(); f.g.scale.setScalar(1.45); f.g.position.y = 0.66;
  const leash = segment(V3(0.02, 0.69, 0.02), V3(0.05, 0.6, 0.04), 0.003, 0.003, 4);
  g.add(pole, pad, rim, f.g, new THREE.Mesh(leash, mat({ color: '#d8c8a8', roughness: 0.9 }, false)));
  g.position.set(x, 0, z); g.rotation.y = yaw;
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}
// Firewood: ghaf and samr branches, grey and twisted, heaped by the hearth.
function buildWoodpile(x, z) {
  const parts = [], rr = prng(Math.floor(x * 131 + z * 71) & 0xffff);
  for (let i = 0; i < 11; i++) {
    const a = rr() * Math.PI * 2, l = 0.35 + rr() * 0.35, r = 0.018 + rr() * 0.02, y = 0.03 + Math.floor(i / 4) * 0.035;
    const c = V3(x + (rr() - 0.5) * 0.25, y, z + (rr() - 0.5) * 0.22), d = V3(Math.cos(a) * l / 2, (rr() - 0.5) * 0.06, Math.sin(a) * l / 2);
    const mid = c.clone().add(V3((rr() - 0.5) * 0.04, 0.01, (rr() - 0.5) * 0.04));
    parts.push(segment(c.clone().sub(d), mid, r, r * 0.9, 6), segment(mid, c.clone().add(d), r * 0.9, r * 0.6, 6));
    if (rr() < 0.5) parts.push(segment(mid, mid.clone().add(V3((rr() - 0.5) * 0.15, 0.06, (rr() - 0.5) * 0.15)), r * 0.5, r * 0.25, 5));
  }
  return meshOf(merged(parts), mat({ color: '#7a6d60', roughness: 0.97 }, false));
}
// The water tank: a white ribbed plastic drum on a low steel stand, filled by the bowser every few days.
function buildWaterTank(x, z) {
  const g = new THREE.Group(), white = mat({ color: '#e9e6df', roughness: 0.55, clearcoat: 0.2 }), steel = mat({ color: '#6e6a64', roughness: 0.6, metalness: 0.5 }, false);
  const prof = []; for (let i = 0; i <= 24; i++) { const t = i / 24; prof.push(new THREE.Vector2(0.3 + 0.012 * Math.cos(t * Math.PI * 10) * (t > 0.06 && t < 0.92 ? 1 : 0) - (t > 0.94 ? (t - 0.94) * 2.4 : 0), t * 0.7)); }
  prof.push(new THREE.Vector2(0.0, 0.72));
  const drum = new THREE.Mesh(new THREE.LatheGeometry(prof, 28), white); drum.position.y = 0.16;
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.04, 20), mat({ color: '#2c5aa0', roughness: 0.5 }, false)); lid.position.y = 0.9;
  const tap = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.08, 8), M.gold); tap.rotation.z = Math.PI / 2; tap.position.set(0.33, 0.22, 0);
  g.add(drum, lid, tap);
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.17, 0.03), steel); leg.position.set(sx * 0.22, 0.085, sz * 0.22); g.add(leg); }
  const deck = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.025, 0.52), steel); deck.position.y = 0.16; g.add(deck);
  const stain = new THREE.Mesh(new THREE.CircleGeometry(0.28, 20), new THREE.MeshStandardMaterial({ color: '#000', transparent: true, opacity: 0.18, depthWrite: false })); // the damp patch under the tap
  stain.rotation.x = -Math.PI / 2; stain.position.set(0.42, 0.006, 0); g.add(stain);
  g.position.set(x, 0, z); g.rotation.y = 0.4;
  g.traverse((o) => { if (o.isMesh && o !== stain) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

// ---- 2 · Majlis tent: white canvas, three peaks, sadu-lined inside, cushions all round
function buildMajlisTent() {
  const g = new THREE.Group();
  const W = 5.6, D = 4.0, E = 1.85, P = 2.75, ov = 0.14, w3 = W / 3;
  const roofY = (x, z) => {
    const cx = clamp(Math.round(x / w3), -1, 1) * w3;
    const m = Math.max(Math.abs(x - cx) / (w3 / 2), Math.abs(z) / (D / 2));
    if (m >= 1) return E - (m - 1) * 0.45;
    const t = 1 - m, ax = Math.abs(x - cx) / (w3 / 2), az = Math.abs(z) / (D / 2);
    const lat = m > 1e-4 ? Math.min(ax, az) / m : 0; // 0 mid-panel, 1 on the hip seam
    return E + (P - E) * Math.pow(t, 1.35) - 0.045 * Math.sin(Math.PI * t) - 0.07 * (1 - lat * lat) * 4 * t * (1 - t) + 0.006 * sn(x * 3, z * 3);
  };
  const roof = new THREE.PlaneGeometry(W + 2 * ov, D + 2 * ov, 84, 60).rotateX(-Math.PI / 2);
  {
    const p = roof.attributes.position, uv = roof.attributes.uv;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setY(i, roofY(x, z)); uv.setXY(i, x / 1.4, z / 1.4); }
    roof.computeVertexNormals();
  }
  tint(roof, (x, y, z, o) => { const d = 0.08 * smooth(E + 0.4, E - 0.1, y) + 0.05 * smooth(0.3, 0.8, sn(x * 0.7, z * 0.7)); o[0] = 1 - d; o[1] = 1 - d * 1.2; o[2] = 1 - d * 1.6; }); // dust settles low on the slopes
  g.add(meshOf(roof, HM.canvas), meshOf(roof, HM.lining, false));
  const wall = (w, x, z, ry) => {
    const geo = new THREE.PlaneGeometry(w, E, Math.ceil(w * 7), 3), p = geo.attributes.position, uv = geo.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const xx = p.getX(i), v = clamp((p.getY(i) + E / 2) / E, 0, 1), lo = 1 - v;
      const fold = 0.026 * Math.sin(xx * 9 + 0.7 * Math.sin(xx * 2.3)) + 0.012 * Math.sin(xx * 23 + 1.3);
      p.setZ(i, fold * (0.3 + 0.7 * lo) + 0.07 * Math.pow(lo, 2.2)); // slack between the poles, pegged out at the foot
      uv.setXY(i, xx / 1.4, (v * E) / 1.4);
    }
    geo.computeVertexNormals();
    tint(geo, (xx, yy, zz, o) => { yy += E / 2; const d = smooth(0.5, 0.0, yy) * (0.55 + 0.45 * sn(xx * 2.7 + x, yy * 4)); o[0] = 1 - 0.16 * d; o[1] = 1 - 0.24 * d; o[2] = 1 - 0.36 * d; });
    place(geo, x, E / 2, z, ry);
    g.add(meshOf(geo, HM.canvas), meshOf(geo, HM.lining, false));
  };
  wall(W, 0, -D / 2, Math.PI);
  wall(D, -W / 2, 0, -Math.PI / 2);
  wall(D, W / 2, 0, Math.PI / 2);
  const prof = [[0.2, 0], [0.18, 0.4], [0.1, 0.95], [0.08, 1.02], [0.12, 1.12], [0.14, 1.45], [0.1, 1.75], [0.05, E]].map(([r, y]) => new THREE.Vector2(r, y));
  for (const s of [-1, 1]) { // curtains tied back at the front corners
    const c = new THREE.LatheGeometry(prof, 20), p = c.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), k = 1 + 0.12 * Math.sin(Math.atan2(z, x) * 7); p.setX(i, x * k); p.setZ(i, z * k); }
    c.computeVertexNormals();
    g.add(meshOf(place(c, s * (W / 2 - 0.22), 0, D / 2 - 0.18), HM.curtain));
    const tie = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.014, 8, 24), M.gold); tie.rotation.x = Math.PI / 2; tie.position.set(s * (W / 2 - 0.22), 1.0, D / 2 - 0.18); g.add(tie);
  }
  const val = (len) => { const geo = new THREE.PlaneGeometry(len, 0.34, 1, 1), uv = geo.attributes.uv; uv.setXY(1, len / 1.36, 1); uv.setXY(3, len / 1.36, 0); return geo; };
  g.add(meshOf(place(val(W + 2 * ov), 0, E - 0.2, D / 2 + ov + 0.003), HM.valance, false));
  for (const s of [-1, 1]) g.add(meshOf(place(val(D + 2 * ov), s * (W / 2 + ov + 0.003), E - 0.2, 0, s * Math.PI / 2), HM.valance, false));
  const brass = [], gold = [];
  for (const x of [-W / 2, -W / 6, W / 6, W / 2]) brass.push(place(new THREE.CylinderGeometry(0.03, 0.035, E - 0.05, 10), x, (E - 0.05) / 2, D / 2 + ov - 0.04));
  brass.push(place(new THREE.CylinderGeometry(0.014, 0.016, 0.8, 8), 0, P + 0.4, 0));
  for (const cx of [-w3, 0, w3]) { gold.push(place(new THREE.SphereGeometry(0.065, 16, 12), cx, P + 0.03, 0)); if (cx) gold.push(place(new THREE.ConeGeometry(0.025, 0.18, 10), cx, P + 0.17, 0)); }
  g.add(meshOf(merged(brass), M.brass), meshOf(merged(gold), M.gold));
  { // guy ropes from the eaves at the back and sides, staked out in the sand
    const rope = [], wood = [], eY = E - 0.05, oz = D / 2 + ov, ox = W / 2 + ov;
    for (const x of [-W / 2, -W / 6, W / 6, W / 2]) { const b = new THREE.Vector3(x * 1.08, 0.03, -oz - 1.15); sagRope(rope, new THREE.Vector3(x, eY, -oz), b); pegAt(wood, b, 0, -1); }
    for (const s of [-1, 1]) for (const z of [-D / 2, 0, D / 2]) { const b = new THREE.Vector3(s * (ox + 1.15), 0.03, z * 1.08); sagRope(rope, new THREE.Vector3(s * ox, eY, z * 0.98), b); pegAt(wood, b, s, 0); }
    for (const s of [-1, 1]) for (let t = -D / 2 + 0.3; t < D / 2; t += 0.5) wood.push(place(new THREE.CylinderGeometry(0.01, 0.006, 0.12, 5), s * (W / 2 + 0.08), 0.03, t, 0, 0, s * 0.3));
    for (let t = -W / 2 + 0.3; t < W / 2; t += 0.5) wood.push(place(new THREE.CylinderGeometry(0.01, 0.006, 0.12, 5), t, 0.03, -D / 2 - 0.08, 0, -0.3));
    g.add(meshOf(merged(rope), HM.rope), meshOf(merged(wood), HM.pole));
  }
  const flag = meshOf(pennant(0.62, 0.34), HM.flag); flag.position.set(0.01, P + 0.62, 0); g.add(flag);
  const rug = buildCarpet(); rug.scale.setScalar(1.38); rug.position.set(0, 0.004, 0.05); g.add(rug);
  const seat = [], bols = [];
  seat.push(place(new RoundedBoxGeometry(W - 0.5, 0.14, 0.55, 2, 0.05), 0, 0.07, -D / 2 + 0.36));
  for (const s of [-1, 1]) seat.push(place(new RoundedBoxGeometry(0.55, 0.14, D - 1.3, 2, 0.05), s * (W / 2 - 0.36), 0.07, -0.25));
  for (let x = -W / 2 + 0.75; x <= W / 2 - 0.75 + 1e-6; x += 0.82) bols.push(place(new THREE.CapsuleGeometry(0.12, 0.5, 6, 16), x, 0.3, -D / 2 + 0.17, 0, 0, Math.PI / 2));
  g.add(meshOf(merged(seat), M.velvet), meshOf(merged(bols), M.velvet));
  const coffee = buildCoffeeSet(); coffee.scale.setScalar(1.3); coffee.position.set(0, 0.012, 0.3); g.add(coffee);
  for (const s of [-1, 1]) {
    const L = buildLantern(0); L.g.remove(L.light); L.g.scale.setScalar(1.25); L.g.position.set(s * (W / 2 - 0.45), 0.004, D / 2 - 0.6); g.add(L.g);
    homeGlows.push({ m: L.glass, day: 0.1, night: 4.5 });
  }
  const lamp = new THREE.PointLight('#ffad62', 0, 7, 2); lamp.position.set(0, 1.35, 0.2); g.add(lamp); homeLights.push({ light: lamp, base: 5 });
  for (const s of [-1, 1]) g.add(buildWakar(s * (W / 2 + 0.6), D / 2 - 0.3, s * 0.4));
  g.userData = { top: P + 0.95, foot: [-(W / 2 + ov + 1.15), W / 2 + ov + 1.15, -(D / 2 + ov + 1.15), D / 2 + ov] };
  return g;
}

// ---- 3 · Mud-brick fort: pointed crenellations, a round tower, a wind tower, beam ends
const MERLON = (() => { const sh = new THREE.Shape(); sh.moveTo(-0.15, 0); sh.lineTo(0.15, 0); sh.lineTo(0.15, 0.2); sh.lineTo(0, 0.4); sh.lineTo(-0.15, 0.2); sh.closePath(); return sh; })();
function merlonGeo(depth = 0.2, scale = 1) {
  const geo = new THREE.ExtrudeGeometry(MERLON, { depth, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 1, curveSegments: 4 });
  geo.translate(0, 0, -depth / 2);
  if (scale !== 1) geo.scale(scale, scale, scale);
  return scaleUV(geo, 0.45);
}

// ---- 4 · Palace: white walls, a pointed-arch arcade, a gold dome, palms and a pool
function archPts(cx, y0, w, hs, ht, n = 10) { // pointed arch: foot left, up, over the point, down to foot right
  const pts = [], x0 = cx - w / 2, x1 = cx + w / 2, cy = hs + (ht - hs) * 0.72;
  pts.push(new THREE.Vector2(x0, y0), new THREE.Vector2(x0, hs));
  for (let i = 1; i <= n; i++) { const t = i / n, a = 1 - t; pts.push(new THREE.Vector2(a * a * x0 + 2 * a * t * x0 + t * t * cx, a * a * hs + 2 * a * t * cy + t * t * ht)); }
  for (let i = 1; i <= n; i++) { const t = i / n, a = 1 - t; pts.push(new THREE.Vector2(a * a * cx + 2 * a * t * x1 + t * t * x1, a * a * ht + 2 * a * t * cy + t * t * hs)); }
  pts.push(new THREE.Vector2(x1, y0));
  return pts;
}
const archBand = (cx, y0, w, hs, ht, t) => new THREE.Shape([...archPts(cx, y0, w + 2 * t, hs, ht + t * 1.3), ...archPts(cx, y0, w, hs, ht).reverse()]);
function fitUV(geo, x0, y0, w, h) { const p = geo.attributes.position, uv = geo.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) - x0) / w, (p.getY(i) - y0) / h); return geo; }
const DOME = [[1.0, 0], [1.07, 0.16], [1.1, 0.36], [1.06, 0.58], [0.95, 0.8], [0.76, 1.02], [0.52, 1.22], [0.27, 1.38], [0.09, 1.48], [0.0, 1.53]];
const domeGeo = (r, seg = 48) => new THREE.LatheGeometry(DOME.map(([x, y]) => new THREE.Vector2(x * r, y * r)), seg);
// ---------- the fort: hand-laid mud, never quite straight ----------
const mudN = (x, y, z, s) => sn(x * 0.7 + y * 0.45 + s, z * 0.7 - y * 0.35 + s * 2) * 0.62 + sn(x * 2.3 - y * 1.4 + s, z * 2.3 + y * 1.8) * 0.26;
function mudField(x, y, z, o) { // how far the builders' hands wandered at a point; walls also lean in as they rise
  const up = Math.min(Math.max(y, 0), 2.6), b = 0.024 * up - 0.034 * (1 - smooth(0, 0.5, y)); // and spread at the foot, where every winter's repairs pile up
  const k = z > 2.4 ? 0.12 + 0.88 * smooth(1.25, 1.8, Math.abs(x)) : 1; // the gatehouse is dressed flatter than the rest
  o[0] = mudN(x, y, z, 3.1) * 0.055 * k - x * b; o[2] = mudN(x, y, z, 9.7) * 0.055 * k - z * b; o[1] = sn(x * 0.8 + 5, z * 0.8) * 0.022 * up * k;
  return o;
}
function handLaid(geo) { // bend a mesh by that field and turn its normals to suit
  const p = geo.attributes.position, n = geo.attributes.normal, D = [0, 0, 0], X = [0, 0, 0], Y = [0, 0, 0], Z = [0, 0, 0], e = 0.04;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = n.getX(i), b = n.getY(i), c = n.getZ(i);
    mudField(x, y, z, D); mudField(x + e, y, z, X); mudField(x, y + e, z, Y); mudField(x, y, z + e, Z);
    const g = (J) => ((J[0] - D[0]) * a + (J[1] - D[1]) * b + (J[2] - D[2]) * c) / e;
    const nx = a - g(X), ny = b - g(Y), nz = c - g(Z), l = Math.hypot(nx, ny, nz) || 1;
    p.setXYZ(i, x + D[0], y + D[1], z + D[2]); n.setXYZ(i, nx / l, ny / l, nz / l);
  }
  return geo;
}
function softBox(w, h, d, r = 0.07, seg = 0.22) { // a finely divided box with worn edges
  const k = (v) => Math.max(1, Math.min(48, Math.round(v / seg))), geo = new THREE.BoxGeometry(w, h, d, k(w), k(h), k(d)), p = geo.attributes.position, n = geo.attributes.normal;
  const ix = w / 2 - r, iy = h / 2 - r, iz = d / 2 - r, cl = (v, m) => Math.max(-m, Math.min(m, v));
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), qx = cl(x, ix), qy = cl(y, iy), qz = cl(z, iz), dx = x - qx, dy = y - qy, dz = z - qz, l = Math.hypot(dx, dy, dz);
    p.setXYZ(i, qx + (dx / l) * r, qy + (dy / l) * r, qz + (dz / l) * r); n.setXYZ(i, dx / l, dy / l, dz / l);
  }
  return geo;
}
function faceUV(src, s = 0.45) { // like boxUV, but a whole triangle at a time, so nothing smears round a worn corner
  const geo = src.index ? src.toNonIndexed() : src, p = geo.attributes.position, uv = geo.attributes.uv, A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    A.fromBufferAttribute(p, i); B.fromBufferAttribute(p, i + 1).sub(A); C.fromBufferAttribute(p, i + 2).sub(A); B.cross(C);
    const ax = Math.abs(B.x), ay = Math.abs(B.y), az = Math.abs(B.z);
    for (let k = i; k < i + 3; k++) uv.setXY(k, (ax > az && ax >= ay ? p.getZ(k) : p.getX(k)) * s, (ay > ax && ay > az ? p.getZ(k) : p.getY(k)) * s);
  }
  return geo;
}
const shapeOf = (pts, holes = []) => { const s = new THREE.Shape(pts); for (const h of holes) s.holes.push(new THREE.Path(h)); return s; };
const rectPts = (x0, y0, x1, y1) => [new THREE.Vector2(x0, y0), new THREE.Vector2(x1, y0), new THREE.Vector2(x1, y1), new THREE.Vector2(x0, y1)];
const slab = (shape, depth, uv = 0.45) => scaleUV(new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false }), uv);
function lathe(profile, seg = 48, step = 0) { // [r, y] pairs, foot first; step adds rings so colour and wobble have something to hold
  const pts = [];
  for (let i = 0; i < profile.length; i++) {
    const [r, y] = profile[i]; pts.push(new THREE.Vector2(r, y));
    if (step && i + 1 < profile.length) { const [r1, y1] = profile[i + 1], n = Math.floor(Math.hypot(r1 - r, y1 - y) / step); for (let k = 1; k < n; k++) pts.push(new THREE.Vector2(lerp(r, r1, k / n), lerp(y, y1, k / n))); }
  }
  return new THREE.LatheGeometry(pts, seg);
}
const jarGeo = (h) => lathe([[0.001, 0], [0.2, 0], [0.3, 0.16], [0.36, 0.4], [0.33, 0.64], [0.2, 0.82], [0.15, 0.88], [0.15, 0.95], [0.2, 1], [0.17, 1], [0.12, 0.9]].map(([r, y]) => [r * h, y * h]), 24);
function roundMerlon(w, h, d) { // a rounded tooth, patted into shape by hand
  const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w * 0.47, h * 0.45); s.quadraticCurveTo(w * 0.42, h * 0.8, 0, h); s.quadraticCurveTo(-w * 0.42, h * 0.8, -w * 0.47, h * 0.45); s.closePath();
  return scaleUV(new THREE.ExtrudeGeometry(s, { depth: d - 0.06, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.025, bevelSegments: 2, curveSegments: 6 }).translate(0, 0, -(d - 0.06) / 2), 0.45);
}
function buildFort() {
  const g = new THREE.Group();
  const S = 6.4, T = 0.55, Hw = 2.5, h2 = S / 2, dW = 1.5, dH = 1.62;
  const walls = [], trim = [], wood = [], dark = [], pit = [], iron = [], lattice = [], clay = [], cloth = [], spouts = [];
  const wall = (w, h, d, x, y, z, r) => walls.push(faceUV(place(softBox(w, h, d, r), x, y, z)));
  const beam = (x, y, z, L, ax, r = 0.05) => wood.push(place(new THREE.CylinderGeometry(r * 0.92, r, L, 9), x, y, z, 0, ax === 'z' ? Math.PI / 2 : 0, ax === 'x' ? Math.PI / 2 : 0));
  // the curtain walls
  const sw = h2 - 1.15;
  wall(S, Hw, T, 0, Hw / 2, -h2 + T / 2); wall(T, Hw, S, -h2 + T / 2, Hw / 2, 0); wall(T, Hw, S, h2 - T / 2, Hw / 2, 0);
  for (const s of [-1, 1]) wall(sw, Hw, T, s * (h2 - sw / 2), Hw / 2, h2 - T / 2);
  // the parapet: a rounded lip, then the teeth
  const lip = 0.1, e = h2 - 0.17;
  for (const [w, d, x, z] of [[S + 0.1, 0.62, 0, -h2 + 0.26], [0.62, S + 0.1, -h2 + 0.26, 0], [0.62, S + 0.1, h2 - 0.26, 0], [sw, 0.62, -(h2 - sw / 2), h2 - 0.26], [sw, 0.62, h2 - sw / 2, h2 - 0.26]]) wall(w, lip, d, x, Hw - 0.02, z, 0.045);
  const teeth = (x0, z0, x1, z1) => {
    const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(L / 0.46)), ry = Math.atan2(x1 - x0, z1 - z0) + Math.PI / 2;
    for (let i = 0; i <= n; i++) { const t = i / n, x = lerp(x0, x1, t), z = lerp(z0, z1, t), k = 1 + 0.12 * sn(x * 3.1, z * 3.3); trim.push(place(roundMerlon(0.31, 0.44 * k, 0.24), x, Hw + 0.01, z, ry)); }
  };
  teeth(-e, -e, e, -e); teeth(-e, e, -1.5, e); teeth(1.5, e, e - 0.9, e); teeth(-e, -e + 0.46, -e, e - 0.46); teeth(e, -e + 0.46, e, e - 1.0);
  // ceiling beams poke through the walls; between them, wooden spouts throw the rain clear and stain the mud below
  for (let x = -h2 + 0.55; x < h2 - 0.4; x += 0.5) beam(x, Hw - 0.42, -h2 - 0.04, 0.34, 'z', 0.045 + 0.008 * sn(x * 5, 1));
  for (let z = -h2 + 0.55; z < h2 - 1.2; z += 0.5) for (const s of [-1, 1]) beam(s * (h2 + 0.04), Hw - 0.42, z, 0.34, 'x', 0.045 + 0.008 * sn(z * 5, s));
  for (const x of [-2.75, -2.25, -1.75, 1.5]) beam(x, Hw - 0.42, h2 + 0.04, 0.3, 'z');
  const spout = (x, z, ax, s) => {
    const L = 0.62, o = s * (h2 + 0.14), px = ax === 'x' ? o : x, pz = ax === 'z' ? o : z, y = Hw - 0.17;
    wood.push(place(new THREE.BoxGeometry(ax === 'x' ? L : 0.13, 0.03, ax === 'z' ? L : 0.13), px, y, pz));
    for (const q of [-1, 1]) wood.push(place(new THREE.BoxGeometry(ax === 'x' ? L : 0.025, 0.08, ax === 'z' ? L : 0.025), px + (ax === 'z' ? q * 0.06 : 0), y + 0.04, pz + (ax === 'x' ? q * 0.06 : 0)));
    spouts.push([ax === 'x' ? s * h2 : x, ax === 'z' ? s * h2 : z]);
  };
  spout(-2.0, 0, 'z', 1); spout(-0.6, 0, 'z', -1); spout(1.9, 0, 'z', -1); spout(0, 0.1, 'x', -1); spout(0, -1.4, 'x', 1); spout(0, 1.0, 'x', 1);
  // the gatehouse: a pointed arch in a raised frame, with panels cut into the plaster either side
  const PW = 2.5, PH = 2.92, pz = h2 + 0.27, back = h2 - T;
  trim.push(place(slab(shapeOf([new THREE.Vector2(-PW / 2, 0), ...archPts(0, 0, dW, 1.72, 2.34), new THREE.Vector2(PW / 2, 0), new THREE.Vector2(PW / 2, PH), new THREE.Vector2(-PW / 2, PH)]), pz - back), 0, 0, back));
  trim.push(place(slab(archBand(0, 0, dW + 0.1, 1.72, 2.38, 0.09), 0.06), 0, 0, pz));
  trim.push(place(slab(shapeOf(rectPts(-PW / 2 + 0.08, 0, PW / 2 - 0.08, PH - 0.1), [rectPts(-PW / 2 + 0.17, 0.02, PW / 2 - 0.17, PH - 0.19)]), 0.07), 0, 0, pz));
  wall(PW + 0.16, 0.13, pz - back + 0.12, 0, PH + 0.03, (pz + back) / 2, 0.05);
  for (let i = -2; i <= 2; i++) trim.push(place(roundMerlon(0.34, 0.5, 0.24), i * 0.53, PH + 0.08, pz - 0.2));
  for (let k = 0; k < 7; k++) pit.push(place(triGeo(0.13, 0.05), (k - 3) * 0.24, 2.55, pz + 0.03, 0, 0, k % 2 ? Math.PI : 0)); // a frieze of little triangles
  // the doors: planks on rails, iron-studded, with a wicket to duck through
  const dz = back + 0.3;
  for (const s of [-1, 1]) {
    for (let k = 0; k < 4; k++) { const w = dW / 8; wood.push(place(new THREE.BoxGeometry(w - 0.008, dH - 0.02, 0.055 + 0.008 * (k % 2)), s * (k + 0.5) * w, dH / 2, dz)); }
    for (const y of [0.2, 0.62, 1.04, 1.44]) {
      wood.push(place(new THREE.BoxGeometry(dW / 2 - 0.05, 0.085, 0.035), s * dW / 4, y, dz + 0.045));
      for (let k = 0; k < 6; k++) iron.push(place(new THREE.SphereGeometry(0.021, 6, 4), s * (0.06 + k * 0.124), y, dz + 0.066, 0, 0, 0, 1, 1, 0.7));
    }
    iron.push(place(new THREE.TorusGeometry(0.055, 0.009, 8, 20), s * 0.1, 0.84, dz + 0.055));
  }
  wood.push(place(new THREE.BoxGeometry(0.07, dH, 0.05), 0, dH / 2, dz + 0.05), place(new THREE.BoxGeometry(dW + 0.3, 0.13, 0.24), 0, dH + 0.06, dz + 0.02), place(new THREE.BoxGeometry(dW, 0.05, 0.3), 0, 0.025, dz));
  lattice.push(place(scaleUV(new THREE.ShapeGeometry(new THREE.Shape(archPts(0, 1.72, dW, 1.721, 2.34))), 2.6), 0, 0, dz));
  // arched windows with wooden bars, sunk in a raised surround
  const win = (x, y, z, ry, w = 0.42, hh = 0.72) => {
    const M = (geo, list) => list.push(place(geo, x, y, z, ry));
    M(slab(archBand(0, 0, w, hh * 0.62, hh, 0.07), 0.12).translate(0, 0, -0.03), trim);
    M(new THREE.ShapeGeometry(new THREE.Shape(archPts(0, 0, w, hh * 0.62, hh))).translate(0, 0, 0.045), dark);
    for (let k = 1; k < 4; k++) M(new THREE.CylinderGeometry(0.012, 0.012, hh * 0.9, 6).translate((k / 4 - 0.5) * w, hh * 0.45, 0.055), wood);
    for (const q of [0.3, 0.62]) M(new THREE.BoxGeometry(w, 0.025, 0.025).translate(0, hh * q, 0.057), wood);
    M(new THREE.BoxGeometry(w + 0.2, 0.05, 0.13).translate(0, -0.025, 0.04), wood);
  };
  for (const s of [-1, 1]) for (const z of s < 0 ? [-1.7, 0.2, 1.9] : [-1.9, -0.2]) win(s * h2, 1.12, z, s * Math.PI / 2);
  for (const x of [-1.5, 0.4, 2.1]) win(x, 1.12, -h2, Math.PI);
  win(-2.35, 1.12, h2, 0);
  // the round tower at the front right
  const tr = 1.0, th = 3.75, tx = h2 - 0.3, tz = h2 - 0.3;
  const drum = lathe([[1.12, -0.05], [1.05, 0.25], [1.0, 0.7], [0.93, 2.6], [0.9, 3.02], [0.97, 3.08], [0.98, 3.17], [0.9, 3.24], [0.88, th], [0.68, th], [0.68, 3.35], [0.001, 3.35]], 64, 0.15);
  { const uv = drum.attributes.uv, p = drum.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 3, p.getY(i) * 0.45); }
  walls.push(place(drum, tx, 0, tz));
  for (let k = 0; k < 13; k++) { const a = (k / 13) * Math.PI * 2; trim.push(place(roundMerlon(0.27, 0.42, 0.2), tx + Math.sin(a) * 0.78, th - 0.02, tz + Math.cos(a) * 0.78, a)); }
  for (let k = 0; k < 18; k++) { const a = (k / 18) * Math.PI * 2; pit.push(place(triGeo(0.15, 0.08), tx + Math.sin(a) * 0.945, 2.72, tz + Math.cos(a) * 0.945, a, 0, k % 2 ? Math.PI : 0)); }
  for (const a of [0.15, 1.25, 2.3]) win(tx + Math.sin(a) * 0.955, 1.62, tz + Math.cos(a) * 0.955, a, 0.3, 0.6);
  for (let k = 0; k < 9; k++) { const a = (k / 9) * Math.PI * 2 + 0.2; wood.push(place(new THREE.CylinderGeometry(0.035, 0.04, 0.3, 8), tx + Math.sin(a) * 0.95, 3.44, tz + Math.cos(a) * 0.95, a, Math.PI / 2)); }
  beam(tx, th + 0.5, tz, 1.5, 'y', 0.02);
  // the wind tower at the back left: paired arches on every side, cross-walls inside to turn the breeze down
  const bw = 1.5, bx = -h2 + bw / 2 + 0.02, bz = -h2 + bw / 2 + 0.02, b1 = 3.3, bh = 1.3;
  wall(bw, b1, bw, bx, b1 / 2, bz, 0.05);
  wall(bw + 0.14, 0.12, bw + 0.14, bx, b1, bz, 0.05);
  const face = () => slab(shapeOf(rectPts(-bw / 2, 0, bw / 2, bh), [-1, 1].map((s) => archPts(s * 0.35, 0.14, 0.48, 0.78, 1.08))), 0.14);
  const blind = () => slab(shapeOf(rectPts(-bw / 2 + 0.1, 0, bw / 2 - 0.1, 0.62), [-1, 0, 1].map((k) => archPts(k * 0.42, 0.08, 0.28, 0.34, 0.52, 5))), 0.045);
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2, sx = Math.sin(a), cz = Math.cos(a);
    trim.push(place(face(), bx + sx * (bw / 2 - 0.14), b1 + 0.04, bz + cz * (bw / 2 - 0.14), a), place(blind(), bx + sx * bw / 2, 2.62, bz + cz * bw / 2, a));
    for (const s of [-1, 0, 1]) trim.push(place(roundMerlon(0.24, 0.3, 0.16), bx + sx * 0.7 + cz * s * 0.56, b1 + bh + 0.17, bz + cz * 0.7 - sx * s * 0.56, a));
  }
  for (const s of [-1, 1]) trim.push(boxUV(place(new THREE.BoxGeometry(bw * 1.25, bh, 0.07), bx, b1 + bh / 2, bz, s * Math.PI / 4)));
  wall(bw + 0.16, 0.16, bw + 0.16, bx, b1 + bh + 0.1, bz, 0.05);
  for (let k = 0; k < 3; k++) { beam(bx, b1 - 0.14, bz - 0.45 + k * 0.45, bw + 0.55, 'x', 0.03); beam(bx - 0.45 + k * 0.45, b1 + bh - 0.08, bz, bw + 0.5, 'z', 0.026); }
  // inside: rooms along the back, a stair up to their roof, a firing step behind the gate, a well
  const rz = -h2 + T + 0.85, rh = 1.95;
  wall(S - 2 * T + 0.1, rh, 1.7, 0, rh / 2, rz, 0.05); wall(S - 2 * T + 0.1, 0.24, 0.18, 0, rh + 0.08, rz + 0.78, 0.05);
  for (let x = -2.4; x < 2.6; x += 0.42) beam(x, rh - 0.18, rz + 0.9, 0.3, 'z', 0.04);
  for (const x of [-0.6, 1.5]) { trim.push(place(slab(archBand(x, 0, 0.7, 1.1, 1.5, 0.08), 0.05), 0, 0, rz + 0.85)); wood.push(place(fitUV(new THREE.ShapeGeometry(new THREE.Shape(archPts(x, 0, 0.7, 1.1, 1.5))), x - 0.35, 0, 0.7, 1.5), 0, 0, rz + 0.862)); }
  win(0.45, 0.8, rz + 0.85, 0, 0.34, 0.55);
  for (let k = 0; k < 9; k++) wall(0.62, 0.215 * (k + 1), 0.31, -h2 + T + 0.31, (0.215 * (k + 1)) / 2, 1.95 - k * 0.3, 0.03);
  for (const s of [-1, 1]) { wood.push(place(new THREE.BoxGeometry(1.35, 0.06, 0.6), s * 1.9 - 0.1, 1.72, back - 0.26)); for (const o of [-0.55, 0, 0.55]) beam(s * 1.9 - 0.1 + o, 1.66, back - 0.26, 0.7, 'z', 0.035); }
  walls.push(place(lathe([[0.42, 0], [0.42, 0.5], [0.3, 0.5], [0.3, 0.05]], 28, 0.12), -0.9, 0, 0.9)); pit.push(place(new THREE.CircleGeometry(0.31, 24), -0.9, 0.2, 0.9, 0, -Math.PI / 2));
  for (const s of [-1, 1]) beam(-0.9 + s * 0.4, 0.6, 0.9, 1.2, 'y', 0.03); beam(-0.9, 1.17, 0.9, 0.95, 'x', 0.03);
  // out front: a mud bench with a rug, water jars in the shade, firewood
  wall(1.35, 0.4, 0.46, -2.45, 0.2, h2 + 0.3, 0.07);
  cloth.push(boxUV(place(new RoundedBoxGeometry(1.2, 0.07, 0.42, 2, 0.03), -2.45, 0.43, h2 + 0.31), 1.4), boxUV(place(new RoundedBoxGeometry(0.42, 0.26, 0.14, 2, 0.06), -2.8, 0.58, h2 + 0.16, 0, -0.2), 1.4), boxUV(place(new RoundedBoxGeometry(0.42, 0.26, 0.14, 2, 0.06), -2.15, 0.58, h2 + 0.16, 0, -0.2), 1.4));
  for (const [x, z, h] of [[1.52, h2 + 0.36, 0.62], [1.85, h2 + 0.24, 0.48], [-1.52, h2 + 0.3, 0.5]]) clay.push(place(jarGeo(h), x, 0, z, x * 5));
  for (let k = 0; k < 14; k++) { const row = k < 5 ? 0 : k < 9 ? 1 : k < 12 ? 2 : 3, i = k - [0, 5, 9, 12][row]; wood.push(place(new THREE.CylinderGeometry(0.045, 0.05, 0.72 + 0.1 * sn(k * 3.3, 2), 7), -h2 - 0.32 - 0.03 * sn(k, 5), 0.05 + row * 0.085, 1.2 + i * 0.1 + row * 0.05, 0.05 * sn(k * 2, 1), Math.PI / 2, Math.PI / 2)); }
  // weathering: damp and splashed sand at the foot, long stains under the spouts, sun-bleached above
  const age = (fine) => (x, y, z, c) => {
    let v = 1.02 + 0.11 * mudN(x * 1.3, y, z * 1.3, 21) + 0.05 * sn(x * 5 + y * 4, z * 5 - y * 3), warm = 0;
    if (fine) {
      const low = 1 - THREE.MathUtils.smoothstep(y + 0.22 * sn(x * 2.2, z * 2.2), 0.05, 0.85); v *= 1 - 0.24 * low; warm += 0.05 * low;
      if (y < Hw - 0.1) for (const [sx, sz] of spouts) { const d = Math.hypot(x - sx, z - sz); if (d < 0.5) v *= 1 - 0.34 * Math.max(0, 1 - Math.abs(d + 0.06 * sn(y * 3, sx)) / (0.15 + 0.07 * (Hw - y))) * (0.45 + 0.55 * (y / Hw)); }
    }
    if (y > Hw - 0.15) v *= 1.05;
    c[0] = v * (1 + warm * 0.4); c[1] = v; c[2] = v * (1 - warm);
  };
  for (const [list, m, fine, cast] of [[walls, HM.adobe, true, true], [trim, HM.adobe, false, true], [wood, HM.wood, null, true], [dark, HM.dark, null, false], [pit, HM.char, null, false], [iron, HM.stud, null, true], [lattice, HM.lattice, null, false], [clay, HM.clay, null, true], [cloth, HM.curtain, null, true]]) {
    const geo = merged(list); if (fine !== null) tint(geo, age(fine)); g.add(meshOf(handLaid(geo), m, cast));
  }
  const F = mudField(tx, 2.6, tz, [0, 0, 0]);
  const flag = meshOf(pennant(0.8, 0.42), HM.flag); flag.position.set(tx + F[0] + 0.01, th + 1.0, tz + F[2]); g.add(flag);
  // two lanterns on iron arms beside the gate
  for (const s of [-1, 1]) {
    const L = buildLantern(1); L.g.remove(L.light); L.g.position.set(s * 1.0, 1.42, pz + 0.12); g.add(L.g); homeGlows.push({ m: L.glass, day: 0.1, night: 5 });
    g.add(meshOf(place(new THREE.BoxGeometry(0.025, 0.025, 0.3), s * 1.0, 1.92, pz + 0.02), HM.char));
  }
  const gateLight = new THREE.PointLight('#ffb066', 0, 8, 2); gateLight.position.set(0.75, 1.6, pz + 0.5); g.add(gateLight); homeLights.push({ light: gateLight, base: 4, flicker: true });
  const palm = buildPalm(4.3, 7); palm.position.set(1.1, 0, 0.75); g.add(palm);
  g.userData = { top: 5.0, foot: [-(h2 + 0.23), tx + tr, -(h2 + 0.23), tz + tr] };
  return g;
}
function triGeo(w, d) { const h = w * 0.87; return new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-w / 2, -h / 2), new THREE.Vector2(w / 2, -h / 2), new THREE.Vector2(0, h / 2)]), { depth: d, bevelEnabled: false }).translate(0, 0, -d + 0.012); }
// ---------- the palace: white plaster, carved bands, tile and gilding ----------
function ribbedDome(r, ribs, seg = 4) { // a melon dome: the profile of domeGeo, gathered into ribs
  const pts = new THREE.SplineCurve(DOME.map(([x, y]) => new THREE.Vector2(x * r, y * r))).getPoints(r > 1 ? 28 : 16), geo = new THREE.LatheGeometry(pts, ribs * seg), p = geo.attributes.position, n = geo.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), a = Math.atan2(x, z), k = 0.045 * Math.abs(Math.sin((a * ribs) / 2)), t = Math.min(1, Math.hypot(x, z) / (0.5 * r));
    p.setX(i, x * (1 + k * t)); p.setZ(i, z * (1 + k * t));
  }
  const old = n.clone(); geo.computeVertexNormals();
  const W = seg * ribs + 1, H = pts.length; // the last column repeats the first: share their normals so no seam shows
  for (let j = 0; j < H; j++) { const a = j, b = (W - 1) * H + j, x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b), l = Math.hypot(x, y, z) || 1; for (const q of [a, b]) n.setXYZ(q, x / l, y / l, z / l); }
  for (let i = 0; i < W; i++) { const q = i * H + H - 1; n.setXYZ(q, 0, 1, 0); }
  if (n.getX(3) * old.getX(3) + n.getZ(3) * old.getZ(3) < 0) for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
  return geo;
}
function buildPalace() {
  const g = new THREE.Group();
  const y0 = 0.4, Wm = 8.0, Dm = 5.6, Hm = 3.0, zA = 3.75, zF = Dm / 2, V = (x, y) => new THREE.Vector2(x, y);
  const white = [], gold = [], gilt = [], stone = [], lattice = [], doors = [], carve = [], tile = [], floor = [], lamp = [], hedge = [], pit = [];
  const box = (list, w, h, d, x, y, z, r = 0) => list.push(boxUV(place(r ? new RoundedBoxGeometry(w, h, d, 2, r) : new THREE.BoxGeometry(w, h, d), x, y, z)));
  const strip = (list, w, h, x, y, z, ry, s) => list.push(place(scaleUV(fitUV(new THREE.PlaneGeometry(w, h), -w / 2, -h / 2, h, h), s || 1), x, y, z, ry)); // a band whose pattern repeats to fit its height
  const column = (x, y, z, h, r) => {
    white.push(place(lathe([[r * 1.7, 0], [r * 1.7, r * 0.7], [r * 1.25, r * 1.2], [r * 1.4, r * 1.7], [r, r * 2.3], [r * 1.05, h * 0.45], [r * 0.88, h - r * 4.2], [r * 1.15, h - r * 3.4], [r * 1.9, h - r * 0.9], [r * 2, h]], 20), x, y, z));
    gold.push(place(new THREE.TorusGeometry(r * 0.98, r * 0.2, 4, 12), x, y + h - r * 4.1, z, 0, Math.PI / 2)); box(white, r * 4.2, r * 0.9, r * 4.2, x, y + h + r * 0.45, z);
  };
  // the podium: two courses with a moulded lip, and an inlaid floor under the arcade
  box(stone, 9.5, y0 - 0.1, 7.45, 0, (y0 - 0.1) / 2, 0.52); box(white, 9.62, 0.1, 7.57, 0, y0 - 0.05, 0.52, 0.035);
  floor.push(place(boxUV(new THREE.PlaneGeometry(8.3, 1.35), 1), 0, y0 + 0.004, zF + 0.68, 0, -Math.PI / 2));
  // the main block
  box(white, Wm, Hm, Dm, 0, y0 + Hm / 2, 0, 0.03); box(white, Wm + 0.12, 0.3, Dm, 0, y0 + 0.15, -0.06, 0.03); for (const s of [-1, 1]) box(white, Wm / 2 - 0.7, 0.3, 0.12, s * (Wm / 4 + 0.35), y0 + 0.15, zF, 0.03);
  // the arcade: slim columns carrying pointed arches, either side of a tall portal
  const AH = 2.85, hs = 1.72, ht = 2.42, xi = 1.12, xo = 4.2, bay = (xo - xi) / 2, aw = bay - 0.22, dA = 0.3;
  for (const s of [-1, 1]) {
    const cs = [s * (xi + bay / 2), s * (xi + bay * 1.5)].sort((a, b) => a - b), x0 = Math.min(s * xi, s * xo), x1 = Math.max(s * xi, s * xo);
    const out = [V(x0, hs)]; for (const cx of cs) out.push(...archPts(cx, hs, aw, hs, ht, 14).slice(1, -1)); out.push(V(x1, hs), V(x1, AH), V(x0, AH));
    white.push(place(slab(new THREE.Shape(out), dA), 0, y0, zA - dA / 2));
    for (const cx of cs) {
      gold.push(place(slab(shapeOf([...archPts(cx, hs, aw + 0.12, hs, ht + 0.08, 14).slice(1, -1), ...archPts(cx, hs, aw, hs, ht, 14).slice(1, -1).reverse()]), 0.03), 0, y0, zA + dA / 2));
      gold.push(place(slab(shapeOf([V(cx - bay / 2 + 0.03, hs + 0.05), V(cx - bay / 2 + 0.055, hs + 0.05), V(cx - bay / 2 + 0.055, AH - 0.095), V(cx + bay / 2 - 0.055, AH - 0.095), V(cx + bay / 2 - 0.055, hs + 0.05), V(cx + bay / 2 - 0.03, hs + 0.05), V(cx + bay / 2 - 0.03, AH - 0.07), V(cx - bay / 2 + 0.03, AH - 0.07)]), 0.018), 0, y0, zA + dA / 2));
      for (const q of [-1, 1]) { const rx = cx + q * 0.5, ry = y0 + 2.42; carve.push(place(fitUV(new THREE.CircleGeometry(0.13, 8), -0.13, -0.13, 0.26, 0.26), rx, ry, zA + dA / 2 + 0.006)); gold.push(place(new THREE.TorusGeometry(0.135, 0.012, 6, 8), rx, ry, zA + dA / 2 + 0.004, 0, 0, Math.PI / 8)); }
    }
    for (const x of [s * (xi + 0.02), s * (xi + bay), s * (xo - 0.08)]) for (const q of [-1, 1]) column(x, y0, zA + q * 0.1, hs - 0.07, 0.062);
    // the open end of the arcade
    white.push(place(slab(shapeOf([V(-0.48, hs), ...archPts(0, hs, 0.72, hs, ht - 0.1).slice(1, -1), V(0.48, hs), V(0.48, AH), V(-0.48, AH)]), 0.2), s * (xo - 0.1) - (s > 0 ? 0.1 : -0.1), y0, zF + 0.47, s * Math.PI / 2));
    // carved frieze and little battlements along its roof
    strip(carve, xo - xi, 0.22, s * (xi + xo) / 2, y0 + AH + 0.13, zA + 0.216, 0);
    for (let k = 0; k < 8; k++) white.push(place(merlonGeo(0.1, 0.62), s * (xi + 0.2 + k * 0.4), y0 + AH + 0.27, zA + 0.08));
  }
  box(white, 2 * xo + 0.1, 0.28, zA + 0.2 - zF, 0, y0 + AH + 0.14, (zA + 0.2 + zF) / 2, 0.02);
  for (const y of [0.0, 0.27]) for (const s of [-1, 1]) box(gold, xo - xi, 0.035, 0.05, s * (xi + xo) / 2, y0 + AH + y, zA + 0.21);
  // the portal: a tall arch framed in tile, stepping back in three gilded orders
  const PW = 2.4, PH = 3.7, zP = zA + 0.42, pw = 1.5, ps = 1.95, pt = 2.95;
  white.push(place(slab(shapeOf([V(-PW / 2, 0), ...archPts(0, 0, pw, ps, pt, 18), V(PW / 2, 0), V(PW / 2, PH), V(-PW / 2, PH)]), 0.3), 0, y0, zP - 0.3));
  white.push(place(slab(shapeOf([V(-PW / 2 + 0.06, 0), ...archPts(0, 0, pw - 0.2, ps - 0.04, pt - 0.14, 18), V(PW / 2 - 0.06, 0), V(PW / 2 - 0.06, PH - 0.05), V(-PW / 2 + 0.06, PH - 0.05)]), 0.32), 0, y0, zP - 0.62));
  gold.push(place(slab(archBand(0, 0, pw, ps, pt, 0.055), 0.03), 0, y0, zP), place(slab(archBand(0, 0, pw - 0.2, ps - 0.04, pt - 0.14, 0.04), 0.02), 0, y0, zP - 0.3));
  tile.push(place(slab(shapeOf([V(-1.06, 0.12), V(-0.86, 0.12), V(-0.86, 3.26), V(0.86, 3.26), V(0.86, 0.12), V(1.06, 0.12), V(1.06, 3.5), V(-1.06, 3.5)]), 0.02, 2.4), 0, y0, zP));
  for (const [a, b] of [[1.06, 3.5], [0.86, 3.26]]) gold.push(place(slab(shapeOf([V(-a - 0.025, 0.1), V(-a, 0.1), V(-a, b), V(a, b), V(a, 0.1), V(a + 0.025, 0.1), V(a + 0.025, b + 0.025), V(-a - 0.025, b + 0.025)]), 0.035), 0, y0, zP));
  box(white, PW + 0.12, 0.14, 0.86, 0, y0 + PH + 0.05, zP - 0.34, 0.03); box(gold, PW + 0.16, 0.035, 0.9, 0, y0 + PH - 0.03, zP - 0.34);
  for (let i = -3; i <= 3; i++) white.push(place(merlonGeo(0.12, 0.8), i * 0.36, y0 + PH + 0.11, zP - 0.12));
  for (const s of [-1, 1]) for (const q of [0.5]) white.push(place(lathe([[0.075, 0], [0.075, PH + 0.1], [0.11, PH + 0.16], [0.11, PH + 0.24], [0.05, PH + 0.3], [0.09, PH + 0.42], [0.07, PH + 0.52], [0.001, PH + 0.62]], 14), s * (PW / 2 + 0.02), y0, zP - 0.02));
  // the door and the windows behind the arcade
  const zi = zF + 0.006;
  doors.push(place(fitUV(new THREE.ShapeGeometry(new THREE.Shape(archPts(0, 0, 1.24, 1.75, 2.4))), -0.62, 0, 1.24, 2.4), 0, y0, zi));
  gold.push(place(slab(archBand(0, 0, 1.24, 1.75, 2.4, 0.1), 0.05), 0, y0, zF));
  for (const s of [-1, 1]) gold.push(place(new THREE.TorusGeometry(0.06, 0.011, 8, 20), s * 0.12, y0 + 1.05, zi + 0.03));
  const win = (cx, face, w = 0.8, b = 0.55, sp = 1.5, tp = 2.05) => { // face: 0 front, ±1 sides, 2 back
    const parts = [[scaleUV(new THREE.ShapeGeometry(new THREE.Shape(archPts(cx, b, w, sp, tp))), 2.2), lattice], [slab(archBand(cx, b, w, sp, tp, 0.05), 0.05), gold], [slab(archBand(cx, b, w + 0.1, sp, tp + 0.07, 0.09), 0.035), white],
      [new THREE.BoxGeometry(w + 0.4, 0.07, 0.16).translate(cx, b - 0.035, 0.05), white], [new THREE.BoxGeometry(0.03, tp - b - 0.1, 0.03).translate(cx, (b + tp) / 2 - 0.05, 0.02), gold], [new THREE.BoxGeometry(w, 0.03, 0.03).translate(cx, sp, 0.02), gold]];
    for (const [geom, list] of parts) { if (face === 0) list.push(place(geom, 0, y0, zi)); else if (face === 2) list.push(place(geom, 0, y0, -zi, Math.PI)); else list.push(place(geom, face * (Wm / 2 + 0.006), y0, 0, face * Math.PI / 2)); }
  };
  for (const cx of [-xi - bay / 2, -xi - bay * 1.5 + 0.1, xi + bay / 2, xi + bay * 1.5 - 0.1]) win(cx, 0);
  for (const cx of [-3, -1.5, 0, 1.5, 3]) win(cx, 2);
  for (const s of [-1, 1]) for (const z of [-2.05, 1.0]) win(-z * s, s, 0.7);
  // a latticed balcony box on each side
  for (const s of [-1, 1]) {
    const x = s * (Wm / 2 + 0.22), z = -0.55, w = 1.25, d = 0.44, yb = y0 + 0.95, h = 1.15;
    strip(lattice, w, h, x + s * d / 2, yb + h / 2, z, s * Math.PI / 2, 2.6); for (const q of [-1, 1]) strip(lattice, d, h, x, yb + h / 2, z + q * w / 2, q > 0 ? 0 : Math.PI, 2.6);
    for (const y of [0, h * 0.4, h]) box(white, d + 0.1, 0.07, w + 0.1, x, yb + y, z);
    for (const q of [-1, 0, 1]) { box(white, 0.06, h, 0.06, x + s * d / 2, yb + h / 2, z + q * w / 2); white.push(place(new THREE.BoxGeometry(0.4, 0.09, 0.09), x - s * 0.06, yb - 0.16, z + q * w * 0.4, 0, 0, s * 0.6)); }
    gilt.push(place(new THREE.ConeGeometry(0.72, 0.36, 4, 1).rotateY(Math.PI / 4), x, yb + h + 0.21, z, 0, 0, 0, 0.6, 1, 1.4));
  }
  // the roofline: a carved band between gilt lines, stepped battlements, a paved roof
  const dy = y0 + Hm;
  for (const [w, x, z, ry] of [[Wm, 0, zF + 0.012, 0], [Wm, 0, -zF - 0.012, Math.PI], [Dm, Wm / 2 + 0.012, 0, Math.PI / 2], [Dm, -Wm / 2 - 0.012, 0, -Math.PI / 2]]) strip(carve, w, 0.3, x, dy - 0.24, z, ry);
  for (const y of [-0.41, -0.07]) { box(gold, Wm + 0.06, 0.035, Dm + 0.06, 0, dy + y, 0); }
  box(white, Wm + 0.12, 0.07, Dm + 0.12, 0, dy - 0.01, 0, 0.02);
  for (let x = -Wm / 2 + 0.16; x <= Wm / 2 - 0.1; x += 0.384) for (const z of [-zF + 0.08, zF - 0.08]) white.push(place(merlonGeo(0.12, 0.85), x, dy + 0.02, z));
  for (let z = -zF + 0.46; z <= zF - 0.4; z += 0.384) for (const s of [-1, 1]) white.push(place(merlonGeo(0.12, 0.85), s * (Wm / 2 - 0.08), dy + 0.02, z, Math.PI / 2));
  stone.push(place(boxUV(new THREE.PlaneGeometry(Wm - 0.4, Dm - 0.4), 0.5), 0, dy + 0.03, 0, 0, -Math.PI / 2));
  // the great dome: a drum of lit windows between colonnettes, a ring of brackets, then the gilded ribs
  box(white, 3.7, 0.3, 3.7, 0, dy + 0.15, 0, 0.03); const d0 = dy + 0.3, R = 1.5, dh = 0.85;
  white.push(place(lathe([[R + 0.12, 0], [R + 0.12, 0.08], [R, 0.12], [R, dh - 0.12], [R + 0.08, dh - 0.06], [R + 0.16, dh + 0.02], [R + 0.16, dh + 0.08], [R - 0.2, dh + 0.1]], 72), 0, d0, 0));
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2, b = a + Math.PI / 12, sx = Math.sin(a), cz = Math.cos(a);
    lattice.push(place(scaleUV(new THREE.ShapeGeometry(new THREE.Shape(archPts(0, 0, 0.36, 0.36, 0.56))), 2.4), sx * (R + 0.012), d0 + 0.15, cz * (R + 0.012), a)); gold.push(place(slab(new THREE.Shape([...archPts(0, 0, 0.43, 0.36, 0.605, 5), ...archPts(0, 0, 0.36, 0.36, 0.56, 5).reverse()]), 0.03), sx * R, d0 + 0.15, cz * R, a));
    white.push(place(new THREE.CylinderGeometry(0.035, 0.035, dh - 0.24, 10), Math.sin(b) * (R + 0.03), d0 + dh / 2 - 0.01, Math.cos(b) * (R + 0.03)));
  }
  for (let k = 0; k < 48; k++) { const a = (k / 48) * Math.PI * 2; white.push(place(new THREE.ConeGeometry(0.055, 0.12, 4), Math.sin(a) * (R + 0.07), d0 + dh - 0.12, Math.cos(a) * (R + 0.07), a, Math.PI)); }
  gold.push(place(new THREE.TorusGeometry(R + 0.12, 0.03, 8, 72), 0, d0 + dh + 0.1, 0, 0, Math.PI / 2));
  const yd = d0 + dh + 0.1; gilt.push(place(ribbedDome(R - 0.02, 24), 0, yd, 0));
  const finial = (x, y, z, k) => { gold.push(place(lathe([[0.16, 0], [0.12, 0.05], [0.04, 0.1], [0.04, 0.14], [0.14, 0.24], [0.14, 0.32], [0.035, 0.42], [0.035, 0.47], [0.09, 0.54], [0.09, 0.6], [0.025, 0.68], [0.05, 0.74], [0.012, 0.84], [0.004, 1.15]].map(([r, h]) => [r * k, h * k]), 18), x, y, z)); };
  finial(0, yd + 1.53 * R - 0.09, 0, 1);
  // corner towers, each with an open pavilion on top and a lamp hanging in it
  for (const s of [-1, 1]) {
    const tx = s * (Wm / 2 + 0.12), tz = zF - 0.62, H = 3.75, w = 1.2;
    box(white, w, H, w, tx, y0 + H / 2, tz, 0.025); box(white, w + 0.14, 0.3, w + 0.14, tx, y0 + 0.15, tz, 0.03); box(white, w + 0.16, 0.1, w + 0.16, tx, y0 + H, tz, 0.03); box(gold, w + 0.06, 0.035, w + 0.06, tx, y0 + H - 0.09, tz);
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2, sx = Math.sin(a), cz = Math.cos(a);
      if (k !== (s > 0 ? 3 : 1)) { lattice.push(place(scaleUV(new THREE.ShapeGeometry(new THREE.Shape(archPts(0, 0, 0.4, 0.62, 0.9))), 2.2), tx + sx * 0.606, y0 + 1.9, tz + cz * 0.606, a)); gold.push(place(slab(archBand(0, 0, 0.4, 0.62, 0.9, 0.045), 0.035), tx + sx * 0.6, y0 + 1.9, tz + cz * 0.6, a)); }
      strip(carve, w, 0.24, tx + sx * 0.606, y0 + H - 0.24, tz + cz * 0.606, a);
      white.push(place(slab(shapeOf([V(-0.5, 0.42), ...archPts(0, 0.42, 0.74, 0.42, 0.8).slice(1, -1), V(0.5, 0.42), V(0.5, 0.98), V(-0.5, 0.98)]), 0.1), tx + sx * 0.4, y0 + H + 0.05, tz + cz * 0.4, a));
      column(tx + (sx + cz) * 0.44, y0 + H + 0.05, tz + (cz - sx) * 0.44, 0.39, 0.036);
    }
    box(white, w + 0.02, 0.08, w + 0.02, tx, y0 + H + 1.07, tz, 0.02); gold.push(place(new THREE.TorusGeometry(0.5, 0.02, 5, 32), tx, y0 + H + 1.12, tz, 0, Math.PI / 2));
    gilt.push(place(ribbedDome(0.46, 16), tx, y0 + H + 1.12, tz)); finial(tx, y0 + H + 1.12 + 0.46 * 1.53 - 0.03, tz, 0.5);
    lamp.push(place(new THREE.SphereGeometry(0.06, 14, 10), tx, y0 + H + 0.6, tz, 0, 0, 0, 1, 1.4)); gold.push(place(new THREE.CylinderGeometry(0.006, 0.006, 0.3, 5), tx, y0 + H + 0.86, tz));
  }
  // broad steps between low walls that carry lamps
  for (let k = 0; k < 4; k++) { const sh = (y0 * (4 - k)) / 5; box(stone, 2.3, sh, 0.26, 0, sh / 2, 4.31 + 0.13 + k * 0.25); }
  for (const s of [-1, 1]) {
    box(white, 0.3, y0 + 0.12, 1.12, s * 1.3, (y0 + 0.12) / 2, 4.82, 0.03);
    gold.push(place(lathe([[0.1, 0], [0.1, 0.04], [0.03, 0.08], [0.03, 0.6], [0.08, 0.66]], 14), s * 1.3, y0 + 0.12, 5.18), place(new THREE.ConeGeometry(0.13, 0.14, 8), s * 1.3, y0 + 1.1, 5.18)); lamp.push(place(new THREE.CylinderGeometry(0.075, 0.06, 0.25, 8), s * 1.3, y0 + 0.9, 5.18));
    gold.push(place(new THREE.CylinderGeometry(0.008, 0.008, 0.6, 5), s * (xi + bay / 2), y0 + 2.5, zF + 0.55)); lamp.push(place(new THREE.SphereGeometry(0.1, 14, 10), s * (xi + bay / 2), y0 + 2.15, zF + 0.55, 0, 0, 0, 1, 1.4));
    // clipped hedges and round shrubs along the podium
    for (let k = 0; k < 5; k++) hedge.push(place(leafBall(0.27, k + s * 9), s * (1.85 + k * 0.62), 0.22, 4.56, k));
  }
  // the forecourt: paving, a rimmed pool and a fountain bowl
  const pz0 = 5.72, pz1 = 6.82, px = 2.1, rim = 0.16, pc = (pz0 + pz1) / 2;
  floor.push(place(boxUV(new THREE.PlaneGeometry(2 * px + 2.4, 1.8), 1), 0, 0.03, pc - 0.12, 0, -Math.PI / 2)); box(stone, 2 * px + 2.46, 0.05, 1.86, 0, 0.0, pc - 0.12);
  for (const z of [pz0 - rim / 2, pz1 + rim / 2]) box(white, 2 * px + 2 * rim, 0.26, rim, 0, 0.13, z, 0.035); for (const s of [-1, 1]) box(white, rim, 0.26, pz1 - pz0, s * (px + rim / 2), 0.13, pc, 0.035);
  for (const [z, ry] of [[pz0 - rim - 0.005, Math.PI], [pz1 + rim + 0.005, 0]]) strip(tile, 2 * px + 0.2, 0.12, 0, 0.12, z, ry);
  white.push(place(lathe([[0.2, 0], [0.12, 0.08], [0.06, 0.2], [0.07, 0.3], [0.2, 0.36], [0.38, 0.44], [0.4, 0.48], [0.36, 0.47], [0.1, 0.4], [0.001, 0.4]], 32), 0, 0.12, pc));
  for (const [list, m, cast] of [[white, HM.white], [gold, M.gold], [gilt, HM.gilt], [stone, HM.stone], [floor, HM.inlay, false], [carve, HM.carve, false], [tile, HM.tile, false], [lattice, HM.lattice, false], [doors, HM.goldDoor, false], [lamp, HM.lamp, false], [hedge, HM.hedge]]) g.add(meshOf(merged(list), m, cast !== false));
  const water = new THREE.Mesh(new THREE.PlaneGeometry(2 * px, pz1 - pz0), HM.water); water.rotation.x = -Math.PI / 2; water.position.set(0, 0.19, pc); water.receiveShadow = true; g.add(water);
  const bowl = new THREE.Mesh(new THREE.CircleGeometry(0.35, 28), HM.water); bowl.rotation.x = -Math.PI / 2; bowl.position.set(0, 0.575, pc); g.add(bowl);
  const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.03, 0.45, 8, 1, true), HM.jet); jet.position.set(0, 0.8, pc); g.add(jet);
  for (const [x, z, h, sd] of [[-2.95, 6.25, 3.4, 11], [2.95, 6.25, 3.75, 12], [-3.1, -3.75, 4.7, 13], [3.1, -3.75, 4.95, 14]]) { const p = buildPalm(h, sd, true); p.position.set(x, 0, z); g.add(p); }
  const glow = new THREE.PointLight('#ffb468', 0, 11, 2); glow.position.set(0, y0 + 1.7, zP + 0.9); g.add(glow); homeLights.push({ light: glow, base: 8 });
  g.userData = { top: yd + 1.53 * R + 1.0, foot: [-4.75, 4.75, -4.05, 7.0] };
  return g;
}
function leafBall(r, seed) { // a clipped shrub: a ball roughened into leaves
  const geo = new THREE.IcosahedronGeometry(r, 4), p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + 0.1 * sn(x * 26 + seed * 3, z * 26 + y * 19) + 0.05 * sn(x * 60 + y * 41, z * 60 + seed); p.setXYZ(i, x * k, y * k * 0.95, z * k); }
  geo.computeVertexNormals(); return geo;
}

// ---------------------------------------------------------------- scenery for each place
// Built the first time a place is visited, then kept. Positions are in the camp's frame, like the
// homes: x across the valley, z along it (+z toward the sunset and the camera).
const prng = (seed) => { let s = (seed * 9301 + 49297) >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); };
const groundAt = (s, q) => { const w = campToWorld(s, 0, q); return duneHeight(w.x, w.z); };
let PM = null;
function initPlaceMaterials() {
  if (PM) return;
  const leaf = canvasTex(256, 256, (g, w, h) => { // a clump of fine acacia leaflets on clear ground
    g.clearRect(0, 0, w, h);
    for (let i = 0; i < 1500; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * w * 0.47 * (0.82 + 0.18 * Math.sin(a * 5 + 1));
      const x = w / 2 + Math.cos(a) * r, y = h / 2 + Math.sin(a) * r, l = 4 + Math.random() * 7, t = Math.random();
      g.fillStyle = `hsl(${68 + t * 26}, ${32 + t * 22}%, ${15 + t * 24}%)`;
      g.beginPath(); g.ellipse(x, y, l, l * 0.36, Math.random() * Math.PI, 0, Math.PI * 2); g.fill();
    }
  });
  PM = {
    bark: mat({ color: '#4e3d30', roughness: 0.95 }, false),
    barkGrey: mat({ color: '#6d655c', roughness: 0.96 }, false),
    leaf: mat({ map: leaf, alphaTest: 0.5, vertexColors: true, roughness: 0.8 }, false),
    rock: mat({ vertexColors: true, roughness: 0.9 }, false),
    reed: mat({ vertexColors: true, roughness: 0.75 }, false),
  };
}

// ---- an umbrella-thorn acacia: a forked trunk under a flat, layered crown of leafy cards
function acaciaParts(rr, x, y, z, sc, bark, leaf) {
  const H = (2.6 + rr() * 0.9) * sc, R = (2.0 + rr() * 1.1) * sc, lean = rr() * Math.PI * 2;
  const fork = new THREE.Vector3(x + Math.cos(lean) * 0.35 * sc, y + H * (0.3 + rr() * 0.14), z + Math.sin(lean) * 0.35 * sc);
  bark.push(segment(new THREE.Vector3(x, y - 0.15, z), fork, 0.17 * sc, 0.12 * sc, 7));
  const nb = 3 + Math.floor(rr() * 2);
  for (let b = 0; b < nb; b++) {
    const az = (b / nb) * Math.PI * 2 + rr() * 0.7, out = R * (0.4 + rr() * 0.35);
    const tip = new THREE.Vector3(fork.x + Math.cos(az) * out, y + H * (0.86 + rr() * 0.1), fork.z + Math.sin(az) * out);
    const mid = fork.clone().lerp(tip, 0.45);
    mid.x += (rr() - 0.5) * 0.3 * sc; mid.z += (rr() - 0.5) * 0.3 * sc; mid.y -= 0.12 * sc;
    bark.push(segment(fork, mid, 0.11 * sc, 0.08 * sc, 6), segment(mid, tip, 0.08 * sc, 0.045 * sc, 6));
    for (let k = 0; k < 2; k++) {
      const a2 = az + (rr() - 0.5) * 1.8, l = (0.5 + rr() * 0.6) * sc;
      bark.push(segment(tip, tip.clone().add(new THREE.Vector3(Math.cos(a2) * l, (0.12 + rr() * 0.2) * sc, Math.sin(a2) * l)), 0.042 * sc, 0.018 * sc, 5));
    }
  }
  // the crown: cards scattered through a flat lens, their normals bent outward from its middle so it
  // shades like one soft mass; the lower cards sit in the crown's own shade
  const cx = (x + fork.x) / 2, cz = (z + fork.z) / 2, cy = y + H + 0.18 * sc, T = 0.45 * sc;
  const P = [], N = [], C = [], UV = [], m = new THREE.Matrix4(), e = new THREE.Euler(), v = new THREE.Vector3(), n = new THREE.Vector3();
  const corners = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]], uvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
  for (let i = 0; i < 160; i++) {
    const a = rr() * Math.PI * 2, d = Math.sqrt(rr()), rim = d * d;
    const px = cx + Math.cos(a) * d * R, pz = cz + Math.sin(a) * d * R;
    const py = cy + (rr() - 0.45) * T * (1 - 0.65 * rim) - 0.18 * sc * rim; // the rim droops a little
    const size = (0.7 + rr() * 0.55) * sc, shade = 0.55 + 0.45 * clamp((py - cy + T) / (2 * T), 0, 1);
    m.makeRotationFromEuler(e.set((rr() - 0.5) * 1.5, rr() * Math.PI * 2, 0, 'YXZ'));
    const vs = corners.map(([u, w]) => { v.set(u * size, 0, w * size).applyMatrix4(m); return [px + v.x, py + v.y, pz + v.z]; });
    const ns = vs.map(([qx, qy, qz]) => { n.set((qx - cx) / R, 0.9 + ((qy - cy) / T) * 0.5, (qz - cz) / R).normalize(); return [n.x, n.y, n.z]; });
    for (const tri of [[0, 1, 2], [0, 2, 3], [2, 1, 0], [3, 2, 0]]) for (const k of tri) { P.push(...vs[k]); N.push(...ns[k]); UV.push(...uvs[k]); C.push(shade, shade, shade); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  leaf.push(g);
}

// ---- a boulder: a lumpy ball with a few flat broken faces, squashed, darker where it meets the ground
function boulderGeo(rr, r, red = false) { // red: Wadi Rum's sandstone
  let g = new THREE.IcosahedronGeometry(1, 2);
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  g = mergeVertices(g);
  const p = g.attributes.position, o1 = rr() * 50, o2 = rr() * 50, v = new THREE.Vector3(), cuts = [];
  for (let k = 0; k < 3; k++) cuts.push([new THREE.Vector3(rr() - 0.5, rr() * 0.8 - 0.2, rr() - 0.5).normalize(), 0.6 + rr() * 0.25]);
  const squash = 0.55 + rr() * 0.25;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    v.multiplyScalar(1 + 0.2 * sn(v.x * 1.6 + o1, v.y * 1.6 + v.z * 0.8) + 0.08 * sn(v.z * 3.4 + o2, v.x * 3.4 - v.y));
    for (const [cn, d] of cuts) { const t = v.dot(cn); if (t > d) v.addScaledVector(cn, d - t); }
    p.setXYZ(i, v.x * r, v.y * r * squash, v.z * r);
  }
  g.computeVertexNormals();
  const col = new Float32Array(p.count * 3), base = red ? new THREE.Color().setHSL(0.025 + rr() * 0.03, 0.4 + rr() * 0.15, 0.3 + rr() * 0.14, THREE.SRGBColorSpace)
    : new THREE.Color().setHSL(0.06 + rr() * 0.04, 0.16 + rr() * 0.14, 0.3 + rr() * 0.16, THREE.SRGBColorSpace);
  for (let i = 0; i < p.count; i++) { const k = 0.6 + 0.4 * smooth(-0.5 * r * squash, 0.4 * r * squash, p.getY(i)); col[i * 3] = base.r * k; col[i * 3 + 1] = base.g * k; col[i * 3 + 2] = base.b * k; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

// ---- reeds and rushes along the pool's edge: thin blades seen from both sides
function reedsGeo(rr, P) {
  const pos = [], nor = [], col = [], cb = new THREE.Color(), ct = new THREE.Color(), cv = new THREE.Color();
  let clumps = 0, tries = 0;
  while (clumps < 70 && tries++ < 5000) {
    const s = P.s + (rr() - 0.5) * P.a * 3, q = P.q + (rr() - 0.5) * P.a * 3, d = poolDist(s, q, P);
    if (d < 0.98 || d > 1.34) continue;
    clumps++;
    const nBl = 6 + Math.floor(rr() * 10), hc = 0.4 + rr() * 0.8;
    for (let b = 0; b < nBl; b++) {
      const bs = s + (rr() - 0.5) * 0.4, bq = q + (rr() - 0.5) * 0.4, y0 = groundAt(bs, bq) - 0.04;
      const hgt = hc * (0.55 + rr() * 0.6), wid = 0.016 + rr() * 0.018;
      const az = rr() * Math.PI * 2, lean = 0.1 + rr() * 0.45, fa = rr() * Math.PI;
      const dx = Math.cos(az), dz = Math.sin(az), fx = Math.cos(fa), fz = Math.sin(fa);
      cb.setHSL(0.19 + rr() * 0.05, 0.45, 0.13 + rr() * 0.05, THREE.SRGBColorSpace);
      ct.setHSL(0.15 + rr() * 0.06, 0.5, 0.36 + rr() * 0.14, THREE.SRGBColorSpace);
      const L = [];
      for (let k = 0; k <= 3; k++) {
        const t = k / 3, w = wid * (1 - 0.85 * t), off = Math.sin(lean) * hgt * t * t;
        const x = bs + dx * off, y = y0 + hgt * t, z = bq + dz * off;
        cv.copy(cb).lerp(ct, t);
        L.push({ a: [x - fx * w, y, z - fz * w], b: [x + fx * w, y, z + fz * w], c: [cv.r, cv.g, cv.b] });
      }
      const nl = Math.hypot(dx * 0.35, 1, dz * 0.35), N = [(dx * 0.35) / nl, 1 / nl, (dz * 0.35) / nl];
      for (let k = 0; k < 3; k++) {
        const A = L[k], B = L[k + 1];
        for (const [p0, p1, p2, c0, c1, c2] of [[A.a, A.b, B.b, A.c, A.c, B.c], [A.a, B.b, B.a, A.c, B.c, B.c], [B.b, A.b, A.a, B.c, A.c, A.c], [B.a, B.b, A.a, B.c, B.c, A.c]]) {
          pos.push(...p0, ...p1, ...p2); col.push(...c0, ...c1, ...c2); nor.push(...N, ...N, ...N);
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

// ---- Liwa: a pool behind the camp, date palms round it and in a grove behind the homes, reeds
function buildLiwa() {
  initPlaceMaterials();
  const P = PL.pool, rr = prng(7), g = new THREE.Group();
  g.rotation.y = CAMP_ROT;
  const water = new THREE.Mesh(new THREE.CircleGeometry(P.a * 1.45, 64), waterMat('pool'));
  water.rotation.x = -Math.PI / 2; water.position.set(P.s, P.y, P.q); water.receiveShadow = true;
  g.add(water);
  const spots = [];
  for (let i = 0; i < 9; i++) { // round the water, but not on the camp's side of it
    const a = (i / 9) * Math.PI * 2 + 0.5 + rr() * 0.4;
    if (Math.sin(a) > 0.35) continue;
    spots.push([P.s + Math.cos(a) * P.a * 1.5, P.q + Math.sin(a) * P.b * 1.65, 1]);
  }
  for (let q = -7.5; q >= -40; q -= 5.4) for (let s = -34; s <= 34; s += 5.8) {
    const ps = s + (rr() - 0.5) * 3.6, pq = q + (rr() - 0.5) * 3.4;
    if (rr() < 0.2 || poolDist(ps, pq, P) < 1.75) continue;
    if (Math.abs(ps - P.s) < 4.5 && pq > P.q) continue; // keep the view of the water open from the camp
    spots.push([ps, pq, 0]);
  }
  for (const [ps, pq] of [[-24, 3], [-27, 9], [29, 4], [31, -1]]) spots.push([ps, pq, 0]);
  const parts = { trunk: [], frond: [], date: [] };
  let seed = 100;
  for (const [ps, pq, ring] of spots) {
    const y = groundAt(ps, pq);
    if (y > 1.4 || plotDist(ps, pq) < 3) continue; // no palms up the dunes, or among the homes
    palmParts(ring ? 4.2 + rr() * 1.6 : 3.9 + rr() * 2.7, seed++, rr() < 0.3, ps, y - 0.05, pq, parts, 1);
  }
  g.add(meshOf(merged(parts.trunk), HM.trunk), meshOf(merged(parts.frond), HM.frond));
  if (parts.date.length) g.add(meshOf(merged(parts.date), HM.date));
  g.add(meshOf(reedsGeo(rr, P), PM.reed, false));
  return g;
}

// ---- Khor Al Adaid: one sheet of water at sea level; the ground's shape makes the shores
function buildKhor() {
  const g = new THREE.Group();
  g.rotation.y = CAMP_ROT;
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(3200, 400), waterMat('sea'));
  sea.rotation.x = -Math.PI / 2; sea.position.set(0, PL.sea.y, -210); sea.receiveShadow = true;
  g.add(sea);
  return g;
}

// ---- the wadi: acacias along the bed, boulders at the foot of the mountains and scattered on the gravel
function buildWadi() {
  initPlaceMaterials();
  const rr = prng(31), g = new THREE.Group();
  g.rotation.y = CAMP_ROT;
  const bark = [], leaf = [];
  for (const [s, q] of [[-27, 3], [31, -3], [-14, -17], [13, -22], [-34, -35], [39, -30], [3, -50], [-21, -66], [26, -74], [-46, 16], [48, 20], [-6, -95]]) {
    if (plotDist(s, q) < 4) continue;
    acaciaParts(rr, s, groundAt(s, q), q, 0.9 + rr() * 0.35, bark, leaf);
  }
  g.add(meshOf(merged(bark), PM.bark), meshOf(merged(leaf), PM.leaf));
  const rocks = [];
  const blocked = (s, q, r) => plotDist(s, q) < 2 + r || (r > 0.4 && s > VILLAGE.s0 - 6 && s < VILLAGE.s1 + 6 && q > VILLAGE.q1 && q < VILLAGE.q1 + 90);
  for (let i = 0; i < 200 && rocks.length < 75; i++) {
    const big = rocks.length < 26, r = big ? 0.9 + rr() * 1.6 : 0.18 + rr() * 0.6;
    const s = big ? (rr() < 0.5 ? -1 : 1) * (40 + rr() * 40) : (rr() - 0.5) * 90, q = big ? -130 + rr() * 190 : -80 + rr() * 120;
    if (blocked(s, q, r)) continue;
    rocks.push(place(boulderGeo(rr, r), s, groundAt(s, q) - 0.25 * r, q, rr() * Math.PI * 2, (rr() - 0.5) * 0.3, (rr() - 0.5) * 0.3));
  }
  g.add(meshOf(merged(rocks), PM.rock));
  return g;
}

// ---- Wadi Rum: rockfall at the foot of the walls
function buildRum() {
  initPlaceMaterials();
  const rr = prng(53), g = new THREE.Group();
  g.rotation.y = CAMP_ROT;
  const rocks = [];
  for (let i = 0; i < 2600 && rocks.length < 140; i++) {
    const a = rr() * Math.PI * 2, d = 120 + rr() * 900, s = Math.cos(a) * d, q = Math.sin(a) * d;
    if (plotDist(s, q) < 8 || nearTrack(s, q, 6)) continue;
    const rk = rockAt(s, q);
    if (rk < 0.02 || rk > 0.45) continue; // just where the sand meets the rock
    const r = (0.6 + rr() * 2.4) * (d > 500 ? 2 : 1);
    rocks.push(place(boulderGeo(rr, r, true), s, groundAt(s, q) - 0.3 * r, q, rr() * Math.PI * 2, (rr() - 0.5) * 0.4, (rr() - 0.5) * 0.4));
  }
  if (rocks.length) g.add(meshOf(merged(rocks), PM.rock));
  const at = archSpot(); rumArch = at; // Moonrise keeps clear of it
  if (at) g.add(buildArch(prng(71), at));
  return g;
}
// Somewhere open behind the homes for the arch to stand, clear of the rock walls, the track and the pads, on level sand
function archSpot() {
  const V = VILLAGE, cs = (V.s0 + V.s1) / 2, cq = (V.q0 + V.q1) / 2;
  let best = null;
  for (let d = 150; d <= 330; d += 15) for (let a = -0.7; a <= 0.7; a += 0.1) {
    const s = cs + Math.sin(a) * d, q = cq - Math.cos(a) * d;
    if (plotDist(s, q) < 35 || nearTrack(s, q, 28)) continue;
    const h = groundAt(s, q);
    let ok = Math.abs(h) < 8;
    for (let k = 0; k < 8 && ok; k++) { const ss = s + Math.cos(k * 0.785) * 22, qq = q + Math.sin(k * 0.785) * 22; ok = rockAt(ss, qq) < 0.01 && Math.abs(groundAt(ss, qq) - h) < 3.5; }
    if (!ok) continue;
    const cost = Math.abs(d - 210) * 0.02 + Math.abs(a) * 2;
    if (!best || cost < best.cost) best = { s, q, cost, yaw: Math.atan2(cs - s, cq - q) };
  }
  return best;
}
// A natural arch: a squarish rib of sandstone about 20 m across, a thick lintel over the opening, swelling into
// heavy feet, worn along its bedding and heaped round with fallen rock. Coloured in the walls' own bands.
function buildArch(rr, at) {
  const W = 20, Hh = 12, pts = [];
  for (let i = -3; i <= 23; i++) { const th = Math.PI * i / 20, sn0 = Math.sin(th); pts.push(new THREE.Vector3(-(W / 2) * Math.cos(th), Hh * Math.sign(sn0) * Math.pow(Math.abs(sn0), 0.7), 0)); }
  const curve = new THREE.CatmullRomCurve3(pts), TS = 150, RS = 28;
  const geo = new THREE.TubeGeometry(curve, TS, 1, RS, false), p = geo.attributes.position, c = new THREE.Vector3(), v = new THREE.Vector3(), w = new THREE.Vector3();
  for (let i = 0; i <= TS; i++) {
    const u = i / TS, foot = smooth(0.3, 0.05, u) + smooth(0.7, 0.95, u); // 0 at the crown, 1 at the feet
    curve.getPointAt(u, c);
    const rib = lerp(2.9, 7.5, foot), fin = lerp(2.3, 5.8, foot);
    for (let j = 0; j <= RS; j++) {
      const o = i * (RS + 1) + j;
      v.fromBufferAttribute(p, o).sub(c); // a unit offset from the centre line: part in the arch's plane, part through it
      const ip = Math.hypot(v.x, v.y), dp = v.z, rs = 1 / Math.pow(ip ** 4 + Math.abs(dp) ** 4, 0.25); // squared off, not round
      w.set(v.x * rs * rib, v.y * rs * rib, dp * rs * fin).add(c);
      const out = v.clone().normalize();
      const d = 0.55 * sn(w.x * 0.17 + 3.1, w.y * 0.17 + w.z * 0.13) + 0.12 * sn(w.x * 0.7 - 1.0, w.y * 0.6 - w.z * 0.5)
        + 0.42 * Math.max(Math.sin(w.y * 1.25 + 0.6 * sn(w.x * 0.1, w.z * 0.1)), -0.3); // broad worn hollows, and the bedding standing out in ledges
      w.addScaledVector(out, d * (0.6 + 0.4 * foot));
      p.setXYZ(o, w.x, w.y, w.z);
    }
  }
  geo.deleteAttribute('uv');
  geo.computeVertexNormals();
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(p.count * 3), 3)); // painted below, with the boulders
  const parts = [geo];
  for (const sx of [-1, 1]) for (let k = 0; k < 4; k++) { // the fallen rock heaped round each foot
    const r = 2.2 + rr() * 3, b = boulderGeo(rr, r, true);
    b.translate(sx * (W / 2 + (rr() - 0.2) * 6), -0.3 * r, (rr() - 0.5) * 9);
    parts.push(b);
  }
  const all = mergeGeometries(parts.map((g) => { const x = g.index ? g.toNonIndexed() : g; for (const n of Object.keys(x.attributes)) if (n !== 'position' && n !== 'normal' && n !== 'color') x.deleteAttribute(n); return x; }), false);
  const P = all.attributes.position, col = new Float32Array(P.count * 3), lo = new THREE.Color('#5a2a1a'), hi = new THREE.Color('#9c5b3e'), cc = new THREE.Color();
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    const band = 0.5 + 0.5 * sn(y * 0.5 + 0.5 * sn(x * 0.08, z * 0.08), 3.3);
    const varn = smooth(0.35, 0.75, sn((x + z) * 0.5, y * 0.04 + 2.0)); // dark varnish running down
    cc.copy(lo).lerp(hi, clamp(y / 16, 0, 1) * 0.6 + band * 0.4).multiplyScalar((0.85 + 0.25 * (0.5 + 0.5 * sn(x * 0.6, y * 0.6 + z))) * (1 - 0.3 * varn));
    col[i * 3] = cc.r; col[i * 3 + 1] = cc.g; col[i * 3 + 2] = cc.b;
  }
  all.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = meshOf(all, PM.rock);
  m.position.set(at.s, Math.min(groundAt(at.s, at.q), ...[-1, 1].map((sx) => groundAt(at.s + Math.cos(at.yaw) * sx * W / 2, at.q - Math.sin(at.yaw) * sx * W / 2))) - 1.2, at.q);
  m.rotation.y = at.yaw;
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

// ---------------------------------------------------------------- engine state
let renderer, scene, camera, controls, composer, pmrem, envScene, envRT = null, key, hemi, sky, stars;
let bots = [], lanterns = [], fireGlow = null;
let T = 0, timeH = 16.25, timeChanged = true, timeTween = null, cycling = false, envDirty = true, lastEnv = -1e9;
let voicePitch = 1.55, camTween = null, dpr = 1, gtao = null, grade = null;
const sandMid = new THREE.Color();
function setSand([a, b]) { // the ground's two tones: they come with the place
  U.uSandA.value.set(a); U.uSandB.value.set(b);
  sandMid.copy(U.uSandA.value).lerp(U.uSandB.value, 0.5);
  timeChanged = true;
}

const sunDir = new THREE.Vector3(), moonDir = new THREE.Vector3(), tmpC = new THREE.Color(), tmpFog = new THREE.Color();
const POLE = new THREE.Vector3(0, Math.sin(LAT), -Math.cos(LAT));
const BAND_N0 = new THREE.Vector3(0.35, 0.55, -0.76).normalize();
const BELT = new THREE.Color('#c97f8f');
const starQ = new THREE.Quaternion();
function phaseLabel(elD, h) {
  if (elD < -12) return 'Night';
  if (elD < -6) return h < 12 ? 'Before dawn' : 'Dusk';
  if (elD < 0) return 'Blue hour';
  if (elD < 3) return h < 12 ? 'Sunrise' : 'Sunset';
  if (elD < 9) return 'Golden hour';
  if (Math.abs(h - SOLAR_NOON) < 0.75) return 'Noon';
  return h < 12 ? 'Morning' : 'Afternoon';
}
function applyTime() {
  const { el, az } = sunAt(timeH);
  dirFrom(el, az, sunDir);
  const elD = el / D2R;
  const mEl = -el + 9 * D2R; // a day short of full: already up when the sun is low
  dirFrom(mEl, az + Math.PI + 0.15, moonDir); // full moon, roughly opposite the sun
  const mElD = mEl / D2R;
  U.uSunDir.value.copy(sunDir);
  U.uMoonDir.value.copy(moonDir);
  let [i, t] = sampleKeys(SKY_KEYS, elD);
  U.uZenith.value.copy(SKY_KEYS[i].zen).lerp(SKY_KEYS[i + 1].zen, t);
  U.uHorizon.value.copy(SKY_KEYS[i].hor).lerp(SKY_KEYS[i + 1].hor, t);
  U.uSunGlow.value.copy(SKY_KEYS[i].glow).lerp(SKY_KEYS[i + 1].glow, t).multiplyScalar(smooth(-10, -1, elD));
  if (PL.fogTint) U.uHorizon.value.lerp(tmpFog.set(PL.fogTint), 0.3 * smooth(-4, 8, elD)); // dust in the air: a pale blue-grey haze by day
  if (PL.haze) U.uZenith.value.lerp(U.uHorizon.value, PL.haze * smooth(-4, 6, elD)); // and a bleached sky over it
  U.uMoonVis.value = smooth(-1, 2, mElD);
  U.uNight.value = smooth(-5, -14, elD);
  U.uBelt.value.copy(BELT).multiplyScalar(0.3 * smooth(6, 1, elD) * (1 - smooth(-2, -8, elD)));
  scene.fog.color.copy(U.uHorizon.value);
  [i, t] = sampleKeys(SUN_KEYS, elD);
  const sunI = lerp(SUN_KEYS[i].I, SUN_KEYS[i + 1].I, t);
  tmpC.copy(SUN_KEYS[i].col).lerp(SUN_KEYS[i + 1].col, t);
  const moonI = 0.42 * smooth(0, 6, mElD) * smooth(-1, -8, elD);
  if (sunI >= moonI) { key.color.copy(tmpC); key.intensity = sunI; U.uKeyDir.value.copy(sunDir); }
  else { key.color.copy(MOON_COL); key.intensity = moonI; U.uKeyDir.value.copy(moonDir); }
  U.uKeyCol.value.copy(key.color).multiplyScalar(key.intensity);
  placeKeyLight();
  const night = smooth(-3, -12, elD);
  renderer.toneMappingExposure = 1.0 + 0.6 * night;
  U.uSparkle.value = (1 - 0.85 * night) * (PL.sparkle ?? 1);
  WX.hemi = hemi.intensity = 0.45 * night;
  U.uStarK.value = 1; U.uCloud.value = 0;
  if (wxAny() || WX.near > 0 || WX.fx.wet > 0) weatherLight();
  const lamp = Math.max(smooth(3, -3, elD), 0.8 * Math.max(WX.fx.rain, WX.fx.storm)); // the lamps are lit when it gets dark, whatever the hour
  for (const L of lanterns) { L.baseE = 0.1 + 4.5 * lamp; L.baseI = 3.4 * lamp; }
  if (fireGlow) fireGlow.userData.base = 6 * lamp;
  homeLamp = lamp;
  for (const G of homeGlows) G.m.emissiveIntensity = lerp(G.day, G.night, lamp);
  const hl = U.uHorizon.value, hlum = 0.3 * hl.r + 0.59 * hl.g + 0.11 * hl.b;
  U.uGround.value.copy(sandMid).multiplyScalar(key.intensity * Math.max(U.uKeyDir.value.y, 0) * 0.22 + 0.45 * hlum);
  starQ.setFromAxisAngle(POLE, -(timeH - 20) * 15 * D2R);
  if (stars) stars.quaternion.copy(starQ);
  U.uBandN.value.copy(BAND_N0).applyQuaternion(starQ);
  envDirty = true;
  const hh = Math.floor(timeH) % 24, mm = Math.floor((timeH % 1) * 60);
  $('clock').textContent = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  $('phase').textContent = phaseLabel(elD, timeH) + (!film && WX_LABEL[WX.kind] ? ' · ' + WX_LABEL[WX.kind] : '');
}
function regenEnv() {
  U.uSunDisk.value = 0; U.uEnvPass.value = 1;
  const rt = pmrem.fromScene(envScene, 0, 0.1, 100);
  U.uSunDisk.value = 1; U.uEnvPass.value = 0;
  if (envRT) envRT.dispose();
  envRT = rt;
  scene.environment = rt.texture;
  for (const m of ownEnv) m.envMap = rt.texture;
}

// ---------------------------------------------------------------- voice
// Recorded greetings are optional and none ship with the colony, so none are asked for: the browser's own Arabic
// voice speaks instead. To use your own, put la.wav, salam.wav, salam-full.wav and wsalam.wav in assets/audio/
// and list the names here.
const VOICE_CLIPS = [];
let actx = null, audioLoading = null;
const buffers = {};
function ensureAudio() {
  if (!actx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return Promise.resolve();
    actx = new AC();
    startWindAudio();
    audioLoading = Promise.all(VOICE_CLIPS.map(async (n) => {
      try {
        const r = await fetch(`assets/audio/${n}.wav`);
        if (r.ok) buffers[n] = await actx.decodeAudioData(await r.arrayBuffer());
      } catch (e) { /* a missing clip just means silence */ }
    }));
  }
  if (actx.state === 'suspended') actx.resume();
  return audioLoading;
}
const SAY = { la: 'لا', salam: 'السلام عليكم', 'salam-full': 'السلام عليكم ورحمة الله وبركاته', wsalam: 'وعليكم السلام' };
let arVoice;
function sayAloud(name, rate, gain, delay) { // no recorded clip: the browser's speech, an Arabic voice if it has one
  const ss = window.speechSynthesis; if (!ss || !SAY[name]) return 0.25;
  if (arVoice === undefined) arVoice = ss.getVoices().find((v) => /^ar/i.test(v.lang)) || null;
  const u = new SpeechSynthesisUtterance(SAY[name]);
  u.lang = arVoice ? arVoice.lang : 'ar-SA'; if (arVoice) u.voice = arVoice;
  u.pitch = clamp(rate, 0.3, 2); u.rate = name === 'la' ? 1.1 : 0.95; u.volume = clamp(gain, 0, 1);
  setTimeout(() => ss.speak(u), delay * 1000);
  return (name === 'la' ? 0.3 : SAY[name].length * 0.07) / u.rate;
}
function speak(name, rate, gain = 0.9, delay = 0) {
  const buf = buffers[name] || (name === 'la' ? null : buffers.la);
  if (!actx || !buf) return sayAloud(name, rate, gain, delay);
  const src = actx.createBufferSource();
  src.buffer = buf; src.playbackRate.value = rate;
  const g = actx.createGain(); g.gain.value = gain;
  src.connect(g).connect(actx.destination);
  src.start(actx.currentTime + delay);
  return buf.duration / rate;
}
function talk(b, clip, rateMul, delay, syl, gain = 0.9) {
  const dur = speak(clip, voicePitch * b.def.pitch * rateMul, gain, delay);
  b.talks.push({ t0: T + delay, dur: Math.max(0.12, dur), syl });
  return dur;
}
function showBubble(b, ar, en, dur = 1.25, delay = 0) { b.bub = { ar, en, at: T + delay, until: T + delay + dur, shown: false }; }

// ---------------------------------------------------------------- behaviour
const timers = [];
const later = (delay, fn) => timers.push({ at: T + delay, fn });
function runTimers() { for (let i = timers.length - 1; i >= 0; i--) if (T >= timers[i].at) { const f = timers[i].fn; timers.splice(i, 1); f(); } }
const setMode = (b, mode) => { b.mode = mode; b.mt = 0; };
const isDown = (b) => b.mode === 'fall' || b.mode === 'down' || b.mode === 'getup';

async function poke(b) {
  await ensureAudio();
  if (isDown(b)) {
    if (b.mode === 'down') { talk(b, 'la', 0.8, 0, 1, 0.5); showBubble(b, 'لا…', 'no…', 0.9); b.mt = Math.min(b.mt, 1.2); }
    return;
  }
  b.combo = T - b.lastPoke < 0.9 ? b.combo + 1 : 1;
  b.lastPoke = T;
  if (b.combo >= 4) { b.combo = 0; startFall(b); } else startLa(b, b.combo);
}
function startLa(b, L) {
  b.level = L;
  setMode(b, 'la');
  b.sqV -= 2.6 + L * 0.7;
  if (L === 1) { talk(b, 'la', 1, 0, 1); showBubble(b, 'لا!', 'no!', 1.0); }
  else if (L === 2) { talk(b, 'la', 1, 0, 1); talk(b, 'la', 1.08, 0.24, 1); showBubble(b, 'لا لا!', 'no, no!', 1.15); }
  else { talk(b, 'la', 1.02, 0, 1); talk(b, 'la', 1.12, 0.17, 1); talk(b, 'la', 1.24, 0.34, 1); showBubble(b, 'لا لا لا!', 'NO!', 1.3); }
}
function startFall(b) { setMode(b, 'fall'); b.sqV -= 4; talk(b, 'la', 1.32, 0, 1, 1.0); showBubble(b, 'لاااا!', 'nooo!', 1.0); }
function startGrumpy(b) { setMode(b, 'grumpy'); talk(b, 'la', 0.84, 0.12, 1, 0.95); showBubble(b, 'لا.', 'hmph.', 1.3, 0.12); }
function startSalam(b, delay, clip, syl, ar, en) {
  later(delay, () => {
    if (isDown(b)) return;
    const dur = talk(b, clip, 1.0, 0.05, syl);
    b.salamDur = Math.max(1.6, dur + 0.7);
    setMode(b, 'salam');
    showBubble(b, ar, en, Math.max(1.3, dur + 0.5));
  });
}
function salamAll() { // the bots nearest you: one greets, the rest answer
  const list = bots.filter((b) => !isDown(b)).map((b) => [b, b.root.getWorldPosition(new THREE.Vector3()).distanceTo(camera.position)])
    .sort((a, b) => a[1] - b[1]).slice(0, 5).map((x) => x[0]);
  if (!list.length) return;
  const [first, ...rest] = list;
  startSalam(first, 0, 'salam-full', 5, 'السلام عليكم', 'peace be upon you');
  const full = buffers['salam-full'] ? buffers['salam-full'].duration : 1.5;
  const d = full / (voicePitch * first.def.pitch) + 0.15;
  const has = !!buffers.wsalam;
  const clip = has ? 'wsalam' : 'salam', syl = has ? 5 : 2;
  const ar = has ? 'وعليكم السلام' : 'سلام!', en = has ? 'and upon you, peace' : 'salam!';
  rest.forEach((b, i) => startSalam(b, d + i * 0.22, clip, syl, ar, en));
}
function advanceMode(b) {
  const t = b.mt;
  if (b.mode === 'la' && t > 0.85 + 0.22 * b.level) setMode(b, 'idle');
  else if (b.mode === 'fall' && t > 0.65) setMode(b, 'down');
  else if (b.mode === 'down' && t > 1.9) setMode(b, 'getup');
  else if (b.mode === 'getup' && t > 0.75) startGrumpy(b);
  else if (b.mode === 'grumpy' && t > 1.9) setMode(b, 'idle');
  else if (b.mode === 'salam' && t > b.salamDur) setMode(b, 'idle');
  else if (b.mode === 'hop' && t > 0.85) setMode(b, 'idle');
}
function computePose(b) {
  const t = b.mt, s = b.seed, P = b.pose, perch = !!b.def.falcon;
  P.lean = 0; P.spin = 0; P.lift = 0;
  P.hx = 0.035 * Math.sin(T * 0.8 + s); P.hy = b.lookY; P.hz = 0.035 * Math.sin(T * 0.53 + s * 1.7);
  P.Lx = b.restL.x + 0.03 * Math.sin(T * 1.1 + s); P.Lz = b.restL.z + 0.02 * Math.sin(T * 0.9 + s); P.Ly = 0;
  P.Rx = b.restR.x + 0.03 * Math.sin(T * 1.05 + s + 1); P.Rz = b.restR.z - 0.02 * Math.sin(T * 0.85 + s); P.Ry = 0;
  P.Le = (b.restL.e || 0.27) + 0.03 * Math.sin(T * 0.7 + s); P.Re = 0.27 + 0.03 * Math.sin(T * 0.63 + s * 1.3); P.Li = perch ? -0.05 : 0.14; P.Ri = 0.14; P.gy = null; P.gp = 0;
  P.eye = 'open'; P.brow = -0.12; P.smile = 1; P.blush = 0.36; P.finger = false; P.stars = false; P.glassTilt = 0; P.fly = false; P.flap = 0;
  switch (b.mode) {
    case 'la': {
      const L = b.level, dur = 0.85 + 0.22 * L;
      const hold = smooth(0, 0.08, t) * (1 - smooth(dur - 0.28, dur, t));
      const f = L === 1 ? 4.4 : 5.2;
      P.hy = lerp(P.hy, Math.sin(t * Math.PI * 2 * f) * (L === 1 ? 0.3 : 0.38), hold);
      P.brow = lerp(-0.12, 0.45, hold); P.blush = lerp(0.36, 0.62, hold);
      if (L === 1) {
        P.Rx = lerp(P.Rx, -2.05, hold); P.Rz = lerp(P.Rz, -0.28 + 0.3 * Math.sin(t * Math.PI * 2 * 4.4), hold); P.finger = hold > 0.3;
      } else if (L === 2) {
        P.Rx = lerp(P.Rx, -1.5, hold); P.Rz = lerp(P.Rz, -0.12, hold);
        if (!perch) { P.Lx = lerp(P.Lx, -1.5, hold); P.Lz = lerp(P.Lz, 0.12, hold); }
        P.hx = lerp(P.hx, -0.08, hold);
      } else {
        const st = clamp(t / 0.6, 0, 1);
        P.spin = Math.PI * 2 * easeInOut(st); P.lift = 0.16 * Math.sin(Math.PI * st);
        P.Rx = lerp(P.Rx, -0.3, hold); P.Rz = lerp(P.Rz, -2.5 + 0.25 * Math.sin(t * 30), hold);
        if (!perch) { P.Lx = lerp(P.Lx, -0.3, hold); P.Lz = lerp(P.Lz, 2.5 - 0.25 * Math.sin(t * 30), hold); }
        if (t < 0.6) P.eye = 'squint';
        P.flap = perch ? 0.8 : 0;
      }
      break;
    }
    case 'fall': {
      const ft = clamp(t / 0.42, 0, 1);
      let a = 1.48 * ft * ft;
      if (t > 0.42) { const bt = t - 0.42; a = 1.48 - 0.1 * Math.abs(Math.sin(bt * 14)) * Math.exp(-bt * 7); }
      P.lean = -a; P.lift = 0.22 * Math.sin(a);
      P.Rx = -0.2; P.Rz = -2.3; P.Lx = -0.2; P.Lz = 2.3;
      P.eye = t > 0.42 ? 'x' : 'squint'; P.brow = -0.35; P.hy = 0; P.stars = t > 0.45; P.fly = true;
      break;
    }
    case 'down':
      P.lean = -1.48 + 0.015 * Math.sin(T * 3); P.lift = 0.22 * Math.sin(1.48);
      P.Rx = 0.1; P.Rz = -1.85 + 0.08 * Math.sin(T * 2.3); P.Lx = 0.1; P.Lz = 1.85 - 0.08 * Math.sin(T * 2.1);
      P.eye = 'x'; P.brow = -0.35; P.hy = 0.28 * Math.sin(T * 2.6); P.stars = true; P.glassTilt = 0.32; P.fly = true;
      break;
    case 'getup': {
      const gt = clamp(t / 0.7, 0, 1), a = 1.48 * (1 - easeOutBack(gt));
      P.lean = -a; P.lift = 0.22 * Math.sin(Math.max(0, a));
      P.Rx = lerp(0.1, -0.6, gt); P.Rz = lerp(-1.85, -0.5, gt); P.Lx = lerp(0.1, -0.6, gt); P.Lz = lerp(1.85, 0.5, gt);
      P.eye = gt < 0.4 ? 'x' : 'open'; P.brow = -0.35; P.glassTilt = 0.32 * (1 - gt); P.fly = gt < 0.8;
      break;
    }
    case 'grumpy': {
      const hold = smooth(0, 0.2, t) * (1 - smooth(1.55, 1.9, t));
      P.Rx = lerp(P.Rx, -1.32, hold); P.Rz = lerp(P.Rz, 0.66, hold);
      if (!perch) { P.Lx = lerp(P.Lx, -1.25, hold); P.Lz = lerp(P.Lz, -0.66, hold); }
      P.hy = lerp(P.hy, 0.5, hold); P.hx = lerp(P.hx, -0.12, hold);
      P.brow = lerp(-0.12, 0.42, hold); P.blush = lerp(0.36, 0.55, hold);
      if (hold > 0.4) P.eye = 'squint';
      break;
    }
    case 'salam': {
      const dur = b.salamDur, hold = smooth(0, 0.18, t) * (1 - smooth(dur - 0.35, dur, t));
      P.Rx = lerp(P.Rx, -0.25, hold); P.Rz = lerp(P.Rz, -2.55 + 0.32 * Math.sin(t * Math.PI * 2 * 2.4), hold);
      P.hz = lerp(P.hz, 0.13, hold); P.hy = lerp(P.hy, 0, hold); P.hx = lerp(P.hx, -0.04, hold);
      P.eye = hold > 0.3 ? 'happy' : 'open'; P.smile = 1 + 0.4 * hold; P.blush = lerp(0.36, 0.6, hold);
      P.lift = 0.05 * Math.sin(Math.PI * clamp(t / 0.32, 0, 1));
      P.flap = hold > 0.3 ? 0.6 : 0;
      break;
    }
    case 'hop':
      P.lift = 0.12 * Math.sin(Math.PI * clamp(t / 0.42, 0, 1));
      P.eye = t < 0.7 ? 'happy' : 'open'; P.smile = 1.35; P.blush = 0.55;
      P.hy = lerp(P.hy, 0, smooth(0, 0.2, t));
      break;
    default:
      statusPose(b, P);
      gesture(b, P);
      break;
  }
  return P;
}
// The hand goes where a gesture wants it: the shoulder and elbow follow (two bones, the elbow hanging low and out).
const RQ = new THREE.Quaternion(), RQ2 = new THREE.Quaternion(), RE = new THREE.Euler(), RA = new THREE.Vector3(), RB = new THREE.Vector3(), RC = new THREE.Vector3();
function reach(side, x, y, z) {
  RA.set(x - side * 0.163, y - 1.055, z); const d = clamp(RA.length(), 0.09, ARM_U + ARM_F - 0.005); RA.normalize();
  const e = Math.PI - Math.acos(clamp((ARM_U * ARM_U + ARM_F * ARM_F - d * d) / (2 * ARM_U * ARM_F), -1, 1));
  RB.set(0, -ARM_U - ARM_F * Math.cos(e), ARM_F * Math.sin(e)).normalize();
  RQ.setFromUnitVectors(RB, RA); let best = 1e9, bq = 0;
  for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; RC.set(0, -1, 0).applyQuaternion(RQ2.setFromAxisAngle(RA, a).multiply(RQ)); const c = RC.y * 1.0 - RC.x * side * 0.55 + RC.z * 0.25; if (c < best) { best = c; bq = a; } }
  RE.setFromQuaternion(RQ2.setFromAxisAngle(RA, bq).multiply(RQ));
  return { x: RE.x, y: RE.y, z: RE.z, e };
}
const GESTURES = {
  beard: { dur: 4.2, at: (t) => [[-0.012, 1.135 + 0.018 * Math.sin(t * 3.4), 0.15], null] }, // stroking his beard
  heart: { dur: 2.6, at: () => [[0.045, 0.98, 0.16], null], nod: 0.16 }, // the hand on the heart
  clasp: { dur: 9, at: (t) => [[-0.012, 0.85, 0.205], [0.012, 0.845, 0.215]] }, // hands folded in front
  cloth: { dur: 3, at: (t) => [[-0.12, 1.2 + 0.02 * Math.sin(t * 5), 0.09], null], tilt: 0.12 }, // setting the ghutra straight
  talk: { dur: 5.5, at: (t, s) => [[-0.15 + 0.05 * Math.sin(t * 2.3 + s), 0.93 + 0.05 * Math.sin(t * 3.7), 0.27 + 0.03 * Math.sin(t * 2.9)], [0.16 + 0.04 * Math.sin(t * 2.0 + 1), 0.9 + 0.045 * Math.sin(t * 3.1 + 2), 0.26]], talk: true }, // explaining something
};
function gesture(b, P) {
  const G = b.ges, still = b.status === 'idle' && (!b.wk || b.wk.w < 0.05);
  if (!still) { b.ges = null; b.nextGes = Math.max(b.nextGes, T + 1.5); return; }
  if (!G) {
    if (T < b.nextGes) return;
    const near = nearestBot(b, 2.6), r = rnd();
    b.ges = { k: near && r < 0.4 ? 'talk' : r < 0.55 ? 'clasp' : r < 0.75 ? 'beard' : r < 0.88 ? 'cloth' : 'heart', t0: T };
    if (near && b.ges.k !== 'clasp') { b.lookY = near.yaw; b.nextLook = T + 3; }
    return;
  }
  const D = GESTURES[G.k], t = T - G.t0;
  if (t > D.dur) { b.ges = null; b.nextGes = T + 3 + rnd() * 9; return; }
  const k = smooth(0, 0.65, t) * (1 - smooth(D.dur - 0.7, D.dur, t)), [r, l] = D.at(t, b.seed);
  { const a = reach(-1, ...r); P.Rx = lerp(P.Rx, a.x, k); P.Ry = lerp(P.Ry, a.y, k); P.Rz = lerp(P.Rz, a.z, k); P.Re = lerp(P.Re, a.e, k); P.Ri *= 1 - k; }
  if (l && !b.def.falcon) { const a = reach(1, ...l); P.Lx = lerp(P.Lx, a.x, k); P.Ly = lerp(P.Ly, a.y, k); P.Lz = lerp(P.Lz, a.z, k); P.Le = lerp(P.Le, a.e, k); P.Li *= 1 - k; }
  if (D.nod) P.hx += D.nod * k;
  if (D.tilt) P.hz -= D.tilt * k;
  if (D.talk) { P.hx += 0.05 * Math.sin(t * 2.7) * k; P.brow += 0.1 * Math.sin(t * 1.9) * k; }
}
function nearestBot(b, far) { // the closest other sheikh at this home, and which way he is
  let best = null; const p = b.root.position;
  for (const o of b.home ? b.home.bots : []) {
    if (o === b) continue;
    const dx = o.root.position.x - p.x, dz = o.root.position.z - p.z, d = Math.hypot(dx, dz);
    if (d < far && (!best || d < best.d)) { let y = Math.atan2(dx, dz) - b.root.rotation.y; y = Math.atan2(Math.sin(y), Math.cos(y)); if (Math.abs(y) < 1.9) best = { o, d, yaw: clamp(y, -1.05, 1.05) }; }
  }
  return best;
}
// What the agent behind a bot is doing shows in how it stands, between pokes.
function statusPose(b, P) {
  const s = b.seed;
  switch (b.status) {
    case 'working': { // head down over the gold laptop, typing
      P.hx = 0.2 + 0.02 * Math.sin(T * 1.7 + s); P.hy = 0.06 * Math.sin(T * 0.4 + s);
      const burst = smooth(-0.5, 0.1, Math.sin(T * 0.7 + s) + 0.6 * Math.sin(T * 1.9 + s * 2)); // typing in bursts, with a pause to read
      P.Rx = -0.42; P.Rz = -0.1; P.Re = 0.98 + 0.045 * Math.sin(T * 13 + s) * burst; P.Ri = 0.3 + 0.05 * Math.sin(T * 2.3 + s);
      P.Lx = -0.42; P.Lz = 0.1; P.Le = 0.98 + 0.045 * Math.sin(T * 11.3 + s * 2.1) * burst; P.Li = 0.3 + 0.05 * Math.sin(T * 1.9 + s);
      P.gp = 0.3 + 0.04 * Math.sin(T * 0.6); P.gy = 0.09 * (1 - 2 * frac(T * 0.45 + s)); // eyes along the lines
      P.brow = 0.05; P.smile = 0.85;
      break;
    }
    case 'waiting': { // looks up at you and, every so often, waves
      P.hx = -0.05; P.brow = -0.2;
      const ph = (T + s * 3) % 7;
      if (ph < 1.6) {
        const hold = smooth(0, 0.2, ph) * (1 - smooth(1.3, 1.6, ph));
        P.Rx = lerp(P.Rx, -0.25, hold); P.Rz = lerp(P.Rz, -2.5 + 0.3 * Math.sin(ph * Math.PI * 2 * 2.2), hold);
        P.Re = lerp(P.Re, 0.55 + 0.25 * Math.sin(ph * Math.PI * 2 * 2.2), hold);
        if (hold > 0.4) P.eye = 'happy';
      }
      break;
    }
    case 'blocked': // slumped, looking at his feet
      P.hx = 0.28; P.hy = 0.1 * Math.sin(T * 0.5 + s); P.brow = -0.4; P.smile = 0.55; P.blush = 0.15;
      P.Rz = -0.12; P.Lz = 0.12;
      break;
    case 'celebrating': { // a merged pull request: arms up, hopping
      const ph = (T + s) % 2.4;
      P.lift = 0.14 * Math.max(0, Math.sin(Math.PI * clamp(ph / 0.45, 0, 1)));
      P.eye = 'happy'; P.smile = 1.4; P.blush = 0.6; P.Rx = -0.3; P.Rz = -2.4; P.Lx = -0.3; P.Lz = 2.4;
      break;
    }
    default: break;
  }
}
function mouthOpenness(b) {
  let o = 0;
  for (let i = b.talks.length - 1; i >= 0; i--) {
    const k = b.talks[i], u = (T - k.t0) / k.dur;
    if (u > 1.05) { b.talks.splice(i, 1); continue; }
    if (u >= 0) o = Math.max(o, Math.pow(Math.abs(Math.sin(Math.PI * k.syl * clamp(u, 0, 1))), 0.6));
  }
  return o;
}
const tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3();
const tmpM4 = new THREE.Matrix4();
const STEP_CYCLE = 0.56; // metres covered in one full stride (two steps)
const BUSY_MODES = new Set(['la', 'fall', 'down', 'getup', 'grumpy', 'salam', 'hop']);
const WV = new THREE.Vector3(), WV2 = new THREE.Vector3();
const PERSONAL = 0.31, CLEAR = 2 * PERSONAL; // how wide a sheikh is, and the gap two keep between their centres
function crowdOf(b) {
  const br = b.home.brazier; // the others at this home: where each stands (and his laptop table if he has one out), and where he's heading
  const out = br ? [{ x: br.position.x, z: br.position.z, r: PERSONAL + 0.3, walking: false, o: null }] : [];
  for (const o of b.home.bots) {
    if (o === b) continue;
    const p = o.root.position, wk = o.wk, walking = !!wk && wk.w > 0.3 && wk.st !== 'rest' && wk.st !== 'pause';
    out.push({ x: p.x, z: p.z, r: CLEAR, walking, o });
    if (o.laptop && o.laptop.visible) { const a = o.root.rotation.y; out.push({ x: p.x + Math.sin(a) * 0.44, z: p.z + Math.cos(a) * 0.44, r: PERSONAL + 0.28, walking: false, o }); }
  }
  return out;
}
function freeSpot(b, x, z) { // nobody standing there, walking there or about to
  const br = b.home.brazier; if (br && Math.hypot(br.position.x - x, br.position.z - z) < 0.85) return false;
  for (const o of b.home.bots) {
    if (o === b) continue;
    const p = o.root.position;
    if (Math.hypot(p.x - x, p.z - z) < 1.1) return false;
    if (o.wk && o.wk.st === 'out' && Math.hypot(o.wk.tx - x, o.wk.tz - z) < 1.3) return false;
  }
  return true;
}
function strollUpdate(b, dt, P) {
  const sp = b.spot; if (!sp || !b.home) return 0;
  const W = b.wk || (b.wk = { st: 'rest', until: T + 4 + rnd() * 18, tx: sp.x, tz: sp.z, ph: rnd(), w: 0, yaw: sp.ry });
  const r = b.root.position, busy = BUSY_MODES.has(b.mode), away = Math.hypot(r.x - sp.x, r.z - sp.z) > 0.04;
  if ((b.status !== 'idle' || WX.shelter) && W.st !== 'rest') W.st = 'home'; // back to work, or in under the awning
  if (W.st === 'rest' && b.status === 'idle' && !busy && !WX.shelter && T > W.until) { // somewhere a few steps out in front, that nobody else has
    W.until = T + 3 + rnd() * 5;
    for (let k = 0; k < 10; k++) {
      const tx = sp.x + (rnd() - 0.5) * 4.5, tz = sp.fz + 1.2 + rnd() * 2.6;
      if (freeSpot(b, tx, tz)) { W.tx = tx; W.tz = tz; W.st = 'out'; W.best = 1e9; W.stuckT = 0; break; }
    }
  }
  let goX = null, goZ = null, v = 0.48;
  if (W.st === 'out') { goX = W.tx; goZ = W.tz; }
  else if (W.st === 'back' || W.st === 'home') { goX = sp.x; goZ = sp.z; if (W.st === 'home') v = WX.shelter ? 1.05 : 0.75; }
  else if (W.st === 'pause' && T > W.until) { W.st = 'back'; W.best = 1e9; W.stuckT = 0; }
  let moving = 0, wantYaw = W.st === 'rest' ? sp.ry : W.yaw;
  if (goX !== null && !busy) {
    const dx = goX - r.x, dz = goZ - r.z, d = Math.hypot(dx, dz);
    if (d < 0.05) {
      r.x = goX; r.z = goZ;
      if (W.st === 'out') { W.st = 'pause'; W.until = T + 2 + rnd() * 4; b.lookY = (rnd() - 0.5) * 1.2; }
      else { W.st = 'rest'; W.until = T + 10 + rnd() * 30; }
    } else {
      // steering: head for the goal, ease away from anyone close, and walk round whoever is in the way
      // (always passing them on the same hand, so two coming head-on step aside the same way and pass)
      const crowd = crowdOf(b), ux = dx / d, uz = dz / d, nearGoal = smooth(0.25, 1.0, d);
      let sx = ux, sz = uz, slow = 1;
      for (const c of crowd) {
        const ox = r.x - c.x, oz = r.z - c.z, od = Math.hypot(ox, oz), R = c.r + (c.walking ? 1.1 : 0.55);
        if (od > R || od < 1e-4) continue;
        const ax = ox / od, az = oz / od, push = (R - od) / (R - c.r * 0.5), ahead = -(ax * ux + az * uz); // ahead > 0: he's in front of me
        const tk = c.walking ? 2.6 : 1.8;
        sx += ax * push * push * 1.6 * nearGoal; sz += az * push * push * 1.6 * nearGoal; // fades out on the last steps, so he can settle on his own spot between neighbours
        if (ahead > 0) {
          const side = (ux * -az - uz * -ax) >= -0.05 ? 1 : -1; // go round on the side he isn't
          sx += -az * side * push * ahead * tk; sz += ax * side * push * ahead * tk;
          if (c.walking && od < c.r + 0.35) slow = Math.min(slow, 0.35); // let a walker cross first
        }
      }
      const sl = Math.hypot(sx, sz) || 1; sx /= sl; sz /= sl;
      wantYaw = Math.atan2(sx, sz);
      const turn = Math.abs(((wantYaw - W.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      moving = turn < 0.9 ? 1 : 0.5; // turn on the spot first, in small steps
      const k = turn < 0.9 ? Math.min(d, v * dt * W.w * slow) : 0;
      r.x += sx * k; r.z += sz * k;
      for (const c of crowd) { // and never through anyone
        const ox = r.x - c.x, oz = r.z - c.z, od = Math.hypot(ox, oz);
        if (od < c.r && od > 1e-4) { r.x = c.x + (ox / od) * c.r; r.z = c.z + (oz / od) * c.r; }
      }
      // boxed in for a while: give up on that spot (or, heading home, wait and try again)
      if (d < W.best - 0.05) { W.best = d; W.stuckT = 0; } else W.stuckT = (W.stuckT || 0) + dt;
      if (W.stuckT > 3.5) { W.stuckT = 0; W.best = 1e9; if (W.st === 'out') { W.st = 'pause'; W.until = T + 1 + rnd() * 2; } }
    }
  }
  if (W.st === 'rest' && Math.abs(((sp.ry - W.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI) > 0.05 && !busy) moving = Math.max(moving, 0.4);
  let dy = ((wantYaw - W.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  W.yaw += dy * Math.min(1, dt * 4.5);
  b.root.rotation.y = W.yaw;
  W.w += ((moving ? 1 : 0) - W.w) * Math.min(1, dt * 7);
  W.ph += (dt * (moving ? v * Math.max(moving, 0.6) : 0)) / STEP_CYCLE;
  if (away || W.w > 0.01) { // keep the feet on the sand off the flat pad
    const h = b.home; b.root.getWorldPosition(WV); h.plot.getWorldPosition(WV2);
    r.y = 0.018 + (duneHeight(WV.x, WV.z) - WV2.y);
  }
  if (b.laptop) { b.laptop.visible = b.status === 'working' && !away; b.laptop.userData.glow.intensity = 0.16 * homeLamp; }
  const w = W.w;
  if (w < 0.002) { b.stride.value.set(0, 0); for (const f of b.feet) { f.position.y = 0; f.position.z = 0.065; f.rotation.x = 0; } return 0; }
  const g = W.ph * Math.PI * 2;
  P.lift += -0.012 * Math.cos(2 * g) * w; // highest as the body passes over the planted foot
  P.lean += 0.05 * w;
  P.spin += 0.05 * Math.sin(g) * w; P.hy -= 0.05 * Math.sin(g) * w; // the hips turn with the stride, the head stays steady
  P.hx += 0.04 * w;
  if (!BUSY_MODES.has(b.mode)) {
    if (!b.def.falcon) { P.Lx = lerp(P.Lx, 0.06 + 0.34 * Math.cos(g - 0.15), w); P.Le = lerp(P.Le, 0.32 - 0.2 * Math.cos(g - 0.5), w); }
    P.Rx = lerp(P.Rx, 0.06 - 0.3 * Math.cos(g - 0.15), w); P.Re = lerp(P.Re, 0.32 + 0.2 * Math.cos(g - 0.5), w); // each arm swings with the opposite leg
  }
  const HALF = STEP_CYCLE * 0.6 / 2, duty = 0.6;
  for (let k = 0; k < 2; k++) {
    const u = frac(W.ph + (k === 1 ? 0 : 0.5)), f = b.feet[k];
    let z, y = 0, rx;
    if (u < duty) { const t = u / duty; z = lerp(HALF, -HALF, t); rx = t < 0.15 ? -0.25 * (1 - t / 0.15) : t > 0.72 ? 0.6 * (t - 0.72) / 0.28 : 0; y = t > 0.72 ? 0.03 * (t - 0.72) / 0.28 : 0; }
    else { const t = (u - duty) / (1 - duty), e = 0.5 - 0.5 * Math.cos(Math.PI * t); z = lerp(-HALF, HALF, e); y = 0.03 + 0.035 * Math.sin(Math.PI * t); rx = lerp(0.6, -0.25, e); }
    b.stride.value.setComponent(1 - k, Math.max(z, -0.05) * w);
    f.position.z = 0.065 + z * w; f.position.y = (y - P.lift) * w; f.rotation.x = rx * w;
  }
  return -0.03 * Math.cos(g - 0.6 * Math.PI) * w; // sway: the weight goes over the planted foot
}
function updateBot(b, dt) {
  b.mt += dt;
  advanceMode(b);
  if (b.mode === 'idle' && T > b.nextLook) { // someone nearby, straight ahead, or something off to one side
    const o = rnd() < 0.5 ? nearestBot(b, 4) : null;
    b.lookY = o ? o.yaw : rnd() < 0.4 ? 0 : (rnd() - 0.5) * 0.9; b.nextLook = T + 2 + rnd() * 4;
  }
  const P = computePose(b);
  if (WX.fx.storm > 0.35 && !BUSY_MODES.has(b.mode)) { P.eye = 'squint'; P.brow = Math.min(P.brow, -0.2); P.hx += 0.14 * WX.fx.storm; } // head down, eyes narrowed against the sand
  const c = b.cur, sway = strollUpdate(b, dt, P);
  const busy = BUSY_MODES.has(b.mode), kH = 1 - Math.exp(-dt * (busy ? 30 : 4.5)), kA = 1 - Math.exp(-dt * (busy ? 18 : 9)), kF = 1 - Math.exp(-dt * 20);
  c.hx += (P.hx - c.hx) * kH; c.hy += (P.hy - c.hy) * kH; c.hz += (P.hz - c.hz) * kH;
  c.Lx += (P.Lx - c.Lx) * kA; c.Ly += (P.Ly - c.Ly) * kA; c.Lz += (P.Lz - c.Lz) * kA;
  c.Rx += (P.Rx - c.Rx) * kA; c.Ry += (P.Ry - c.Ry) * kA; c.Rz += (P.Rz - c.Rz) * kA;
  c.Le += (P.Le - c.Le) * kA; c.Re += (P.Re - c.Re) * kA; c.Li += (P.Li - c.Li) * kA; c.Ri += (P.Ri - c.Ri) * kA;
  c.brow += (P.brow - c.brow) * kF; c.smile += (P.smile - c.smile) * kF; c.blush += (P.blush - c.blush) * kF;
  // jelly squash (the Talking-Tom bit)
  b.sqV += (-260 * (b.sq - 1) - 13 * b.sqV) * dt;
  b.sq = clamp(b.sq + b.sqV * dt, 0.7, 1.25);
  const sq = 1 + (b.sq - 1) * 0.25 + 0.004 * Math.sin(T * 2.1 + b.seed), inv = 1 / Math.sqrt(sq); // breathing, and a small give when poked
  b.body.position.y = P.lift;
  b.body.rotation.set(P.lean, P.spin, sway);
  b.body.scale.set(inv, sq, inv);
  b.headPivot.rotation.set(c.hx, c.hy, c.hz); b.turn.value.setFromMatrix4(tmpM4.makeRotationFromEuler(b.headPivot.rotation)).transpose();
  b.armL.pivot.rotation.set(c.Lx, c.Ly, c.Lz);
  b.armR.pivot.rotation.set(c.Rx, c.Ry, c.Rz);
  b.armL.fore.rotation.set(-c.Le, 0, -c.Li); b.armR.fore.rotation.set(-c.Re, 0, c.Ri);
  b.armR.finger.visible = P.finger;
  // the eyes lead and the head follows; between, they jump from point to point. The lids close and open over them.
  if (T > b.gz.next) {
    if (Math.abs(b.gz.yaw) > 0.1 && T > b.nextBlink - 1.2 && rnd() < 0.5) b.nextBlink = T;
    b.gz.yaw = (rnd() - 0.5) * (rnd() < 0.3 ? 0.5 : 0.12); b.gz.p = (rnd() - 0.45) * 0.14; b.gz.next = T + 0.4 + rnd() * rnd() * 3;
  }
  if (T > b.nextBlink) { b.blinkUntil = T + 0.26; b.nextBlink = T + (rnd() < 0.15 ? 0.35 : 2 + rnd() * 4); }
  const bl = 1 - (b.blinkUntil - T) / 0.26, blink = bl < 1 ? smooth(0, 0.3, bl) * (1 - smooth(0.42, 1, bl)) : 0;
  const lid = P.eye === 'open' ? 1 : P.eye === 'squint' ? 0.45 : P.eye === 'happy' ? 0.62 : 0; // smiling eyes narrow; knocked out, they shut
  b.lid += (lid - b.lid) * kF;
  const look = P.gy !== null ? P.gy : b.mode === 'idle' || !busy ? P.hy - c.hy + b.gz.yaw : 0, pitch = P.gp + (P.gy !== null ? 0 : b.gz.p);
  for (const e of b.eyes) setEye(e, b.lid * (1 - blink), look, pitch);
  for (const br of b.brows) setBrow(br, br.userData.side * c.brow);
  const open = mouthOpenness(b);
  b.smileM.visible = open < 0.06;
  b.mouthOpen.visible = !b.smileM.visible;
  b.mouthOpen.scale.set(1.2 + 0.12 * open, 0.4 + 0.85 * open, 1.2);
  b.smileM.scale.setScalar(c.smile * 1.3);
  b.blushMat.opacity = c.blush * 0.18;
  if (b.glasses) b.glasses.rotation.z += (P.glassTilt - b.glasses.rotation.z) * kF;
  const lie = clamp(-P.lean / 1.48, 0, 1);
  b.blob.scale.set(1, 1 + 1.3 * lie, 1);
  b.blob.position.z = -0.42 * lie;
  b.root.updateMatrixWorld(true);
  b.head.getWorldPosition(tmpV);
  b.dizzy.visible = P.stars;
  if (P.stars) { b.dizzy.position.copy(tmpV).add(tmpV2.set(0, 0.32, 0)); b.dizzy.rotation.y += dt * 5; }
  if (b.falcon) {
    const F = b.falcon;
    if (P.fly) { tmpV2.set(0.15, 1.55 + 0.05 * Math.sin(T * 5), 0.25); b.root.localToWorld(tmpV2); }
    else { b.armL.hand.getWorldPosition(tmpV2); tmpV2.y += 0.045; }
    F.g.position.lerp(tmpV2, 1 - Math.exp(-dt * (P.fly ? 5 : 18)));
    F.g.rotation.y = CAMP_ROT + b.root.rotation.y + (P.fly ? 0.4 * Math.sin(T * 1.3) : 0);
    const flap = P.fly ? 1 : P.flap;
    const wa = flap > 0 ? (0.25 + Math.abs(Math.sin(T * (P.fly ? 24 : 16)))) * flap : 0;
    F.wings[0].rotation.z = -wa; F.wings[1].rotation.z = wa;
    if (T > F.nextLook) { F.lookY = (rnd() - 0.5) * 2.0; F.nextLook = T + 0.8 + rnd() * 2.2; }
    F.head.rotation.y += (F.lookY - F.head.rotation.y) * (1 - Math.exp(-dt * 25));
  }
}
function placeEl(el, wp) {
  tmpV.copy(wp).project(camera);
  if (tmpV.z > 1 || tmpV.z < -1) { el.style.visibility = 'hidden'; return; }
  el.style.visibility = '';
  el.style.left = ((tmpV.x * 0.5 + 0.5) * innerWidth).toFixed(1) + 'px';
  el.style.top = ((-tmpV.y * 0.5 + 0.5) * innerHeight).toFixed(1) + 'px';
}
function updateLabels(b) {
  if (b.bub) {
    if (!b.bub.shown && T >= b.bub.at) {
      b.bubble.innerHTML = `<span class="ar">${b.bub.ar}</span>${b.bub.en ? `<span class="en">${b.bub.en}</span>` : ''}`;
      b.bubble.classList.remove('show'); void b.bubble.offsetWidth; b.bubble.classList.add('show');
      b.bub.shown = true;
    }
    if (T > b.bub.until) { b.bubble.classList.remove('show'); b.bub = null; }
  }
  b.head.getWorldPosition(tmpV2); tmpV2.y += 0.44;
  placeEl(b.bubble, tmpV2);
  if (b.badge.style.display !== 'none') { placeEl(b.badge, tmpV2); b.badge.style.opacity = b.bub ? '0' : '1'; }
  b.root.localToWorld(tmpV2.set(0, 0, 0.36));
  placeEl(b.tag, tmpV2);
}

// ---------------------------------------------------------------- main
// The camp faces the sunset, so the camera looks past the bots down the open corridor:
// golden light on their faces, and the sky (and the moonrise) behind them.
const CAMP_ROT = -WIND;
const UP = new THREE.Vector3(0, 1, 0);
const campToWorld = (x, y, z) => new THREE.Vector3(x, y, z).applyAxisAngle(UP, CAMP_ROT);
const CLOSE = { pos: campToWorld(0, 1.12, 4.6), tgt: campToWorld(0, 0.48, 0) };
const BASE_FOV = 35, BASE_POLAR = 1.53; // the usual lens, and how far the camera may tip (the Moonrise shot looks up, with a long lens)
function tweenCamera(to) {
  camTween = { p0: camera.position.clone(), t0: controls.target.clone(), p1: to.pos.clone(), t1: to.tgt.clone(), s: T, dur: 1.6, f0: camera.fov, f1: to.fov ?? BASE_FOV, polar: to.polar ?? BASE_POLAR };
  controls.maxPolarAngle = Math.max(controls.maxPolarAngle, camTween.polar); // tighten only once there, so the camera doesn't jump
}
// ---------------------------------------------------------------- homes in the world
// One home per project, from the live colony the scanner writes (content/colony.json). A home's size
// comes from how much agent work it has seen: a tent, a majlis at 5 sessions, a fort at 20, a palace at
// 60. They sit on a grid, busiest in the middle; each awake session stands in front of its home as a bot.
// A home is dozens of small pieces that never move. Pieces sharing a material become one mesh,
// so each home costs a handful of draws instead of twenty-five. Anything that moves on its own or
// sways in the wind (its shader works from the piece's own coordinates), and anything see-through,
// is left as it is.
const FZ = new THREE.Matrix4();
function freezeStatic(g) {
  g.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(g.matrixWorld).invert(), groups = new Map();
  g.traverse((o) => {
    if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh || Array.isArray(o.material) || !o.geometry) return;
    const mt = o.material;
    const sways = mt === HM.valance || mt === HM.curtain || mt === HM.flag || mt === HM.frond || (typeof PM !== 'undefined' && PM && (mt === PM.leaf || mt === PM.reed)); // the wind is added to these later
    if (sways || mt.userData.windy || mt.transparent || o.children.length || o.geometry.morphAttributes.position) return;
    let vis = true; for (let p = o; p && p !== g; p = p.parent) if (!p.visible) vis = false;
    if (!vis) return;
    const ga = o.geometry, key = [mt.uuid, o.castShadow, o.receiveShadow, o.renderOrder, !!ga.index, Object.keys(ga.attributes).sort().join(',')].join('|');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(o);
  });
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const geos = list.map((o) => o.geometry.clone().applyMatrix4(FZ.multiplyMatrices(inv, o.matrixWorld)));
    const merged = mergeGeometries(geos, false);
    geos.forEach((x) => x.dispose());
    if (!merged) continue;
    const one = new THREE.Mesh(merged, list[0].material);
    one.castShadow = list[0].castShadow; one.receiveShadow = list[0].receiveShadow; one.renderOrder = list[0].renderOrder;
    for (const o of list) o.parent.remove(o);
    g.add(one);
  }
  return g;
}
const TIER_BUILD = { tent: buildBedouinTent, majlis: buildMajlisTent, fort: buildFort, palace: buildPalace };
const TIER_LABEL = { tent: 'Tent', majlis: 'Majlis', fort: 'Fort', palace: 'Palace' };
const MAX_LIT = 6, MAX_BOTS = 6;
let colony = null, colonySig = '', campGroup = null, busyOrder = [];
const CAMP_C = new THREE.Vector3(), PLAZA = new THREE.Vector2();
async function loadColony() {
  try {
    const r = await fetch('data/colony.json?t=' + Date.now(), { cache: 'no-store' });
    if (r.ok) return await r.json();
  } catch (e) { /* not written yet */ }
  return null;
}
const sigOf = (c) => (c ? c.homes.map((h) => h.key + ':' + h.tier).join('|') : '');
function hashStr(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
const esc = (v) => String(v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const BISHTS = [['#18171c', '#6a6d84'], ['#3b2618', '#c79a6b'], ['#a8743e', '#ffe2b4'], ['#1c2638', '#8296c4'], ['#2d2d30', '#a2a2aa'], ['#4a1f24', '#d39a9a'], ['#c8ad84', '#fff1d6']];
function botDefFor(id) { // every bot a Big Boss, each with his own bisht, beard and glasses
  const h = hashStr(id), [bisht, sheen] = BISHTS[h % BISHTS.length];
  return { ...BOT_DEFS.B, label: '', bisht, bishtSheen: sheen, glasses: (h >>> 4) % 3 !== 0, beard: ['full', 'neat', 'goatee'][(h >>> 7) % 3], tummy: 0.02 + ((h >>> 9) % 4) * 0.006, pitch: 0.86 + ((h >>> 11) % 5) * 0.06 };
}
// Laid out the way old Gulf villages and Bedouin winter camps are: rings of homes round an open square
// with a well, every door facing it, the busiest home at the head of the square. The rings open toward
// you, so every home and its people can be seen.
const ARC = 2.7; // radians of each ring that are built on
function layoutVillage(feet) { // busiest first → { s, q, rot } in camp-local metres
  const n = feet.length, gap = Math.max(...feet.map((f) => f.w)) + 4.8, step = Math.max(...feet.map((f) => f.dep)) + 7.5;
  const rings = [];
  let left = n, R = 15;
  while (left > 0) { const fit = Math.max(1, Math.floor((R * ARC) / gap)); rings.push({ R, k: Math.min(fit, left) }); left -= fit; R += step; }
  const Rmax = rings[rings.length - 1].R, Qp = Rmax + 2; // the square sits forward, so the back ring stays clear of the water
  const slots = [];
  for (const { R, k } of rings) {
    const dphi = gap / R;
    for (let i = 0; i < k; i++) {
      const o = k % 2 ? (i === 0 ? 0 : (i % 2 ? 1 : -1) * Math.ceil(i / 2)) : (i % 2 ? 1 : -1) * (Math.floor(i / 2) + 0.5); // middle first, then out to both sides
      const phi = (o + 0.12 * Math.sin(R * 1.7 + o * 2.3)) * dphi;
      slots.push({ s: R * Math.sin(phi), q: Qp - R * Math.cos(phi), rot: -phi });
    }
  }
  return { slots, plaza: { s: 0, q: Qp } };
}
function buildHomes(camp) {
  initHomeMaterials();
  campGroup = camp;
  const list = colony ? colony.homes : [];
  const built = list.map((d) => {
    const g = freezeStatic(TIER_BUILD[d.tier]()), [x0, x1, z0, z1] = g.userData.foot;
    return { d, g, x0, z0, w: x1 - x0, dep: z1 - z0 };
  });
  const { slots, plaza } = layoutVillage(built.length ? built : [{ w: 5, dep: 5 }]);
  PLAZA.set(plaza.s, plaza.q);
  let s0 = Infinity, s1 = -Infinity, q0 = Infinity, q1 = -Infinity;
  built.forEach((B, i) => {
    const { d, g, x0, z0, w, dep } = B, cx = slots[i].s, cz = slots[i].q, rot = slots[i].rot;
    if (i >= MAX_LIT) { // a handful of homes cast lamplight; past that their lamps only glow
      const off = [];
      g.traverse((o) => { if (o.isPointLight) off.push(o); });
      for (const L of off) { L.parent.remove(L); const k = homeLights.findIndex((x) => x.light === L); if (k >= 0) homeLights.splice(k, 1); }
    }
    const plot = new THREE.Group(); // the home, its carpet and its people, turned to face the square
    plot.position.set(cx, 0, cz); plot.rotation.y = rot;
    camp.add(plot);
    g.position.set(-w / 2 - x0, 0, -dep / 2 - z0);
    plot.add(g);
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.25, dep * 1.25), new THREE.MeshBasicMaterial({ map: blobTex, color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false }));
    blob.rotation.x = -Math.PI / 2; blob.position.set(0, 0.012, 0);
    plot.add(blob);
    const tag = document.createElement('div');
    tag.className = 'tag home-tag';
    $('labels').appendChild(tag);
    const h = { key: d.key, d, g, plot, rot, blob, sink: d.tier === 'fort' ? 0.06 : 0, cx, cz, y: 0, w, dep, top: g.userData.top, x0, z0, tag, anchor: new THREE.Vector3(), bots: [], carpet: null, prio: (d.awake ? 100 : 0) + d.sessions };
    tag.addEventListener('click', () => goHome(h));
    homes.push(h);
    const ext = Math.hypot(w, dep) / 2 + 1;
    s0 = Math.min(s0, cx - ext); s1 = Math.max(s1, cx + ext); q0 = Math.min(q0, cz - ext); q1 = Math.max(q1, cz + ext);
  });
  if (homes.length) { wellGroup = buildWell(); camp.add(wellGroup); }
  if (homes.length) VILLAGE = { s0: s0 - 3, s1: s1 + 3, q0: q0 - 3, q1: Math.max(q1, PLAZA.y + 6) + 3 };
  if (homes.length) warmMoonrise(); // the camp's outline moved: work the shot out again while it's quiet
  CAMP_C.copy(campToWorld((VILLAGE.s0 + VILLAGE.s1) / 2, 0.6, (VILLAGE.q0 + VILLAGE.q1) / 2));
  busyOrder = homes.slice();
  for (const h of homes) syncHomeBots(h);
}
function setHomeTag(h) {
  const d = h.d, n = (st) => d.bots.filter((b) => b.status === st).length;
  const work = n('working'), wait = n('waiting'), err = n('blocked');
  const kind = d.kind === 'fork' ? ' · fork' : d.kind === 'folder' ? ' · local folder' : d.kind === 'scratch' ? ' · desktop scratch' : '';
  h.tag.innerHTML = `<b>${esc(d.name)}</b><span class="meta">${TIER_LABEL[d.tier]}${kind} · ${d.sessions} session${d.sessions === 1 ? '' : 's'}</span>`
    + (work ? `<span class="chip work">⚙ ${work}</span>` : '') + (wait ? `<span class="chip wait">? ${wait}</span>` : '') + (err ? `<span class="chip err">! ${err}</span>` : '');
  h.tag.title = d.repo ? `${d.repo.owner}/${d.repo.name}${d.repo.private ? ' (private)' : ''}${d.repo.lang ? ' · ' + d.repo.lang : ''}` : d.name;
}
// The awake sessions of a home stand on a carpet in front of it; asleep ones (three quiet days) stay in.
function syncHomeBots(h) {
  const want = h.d.bots.filter((b) => b.status !== 'sleeping').slice(0, MAX_BOTS);
  const same = want.length === h.bots.length && want.every((w, i) => h.bots[i].id === w.id);
  if (!same) { // keep the sheikhs who are still here (they walk to their new places); only the new arrive, the gone leave
    const byId = new Map(h.bots.map((b) => [b.id, b]));
    h.bots = want.map((w) => { const b = byId.get(w.id); if (b) { byId.delete(w.id); return b; } return addBot(h, w); });
    for (const b of byId.values()) removeBot(b);
    layoutHomeBots(h);
  }
  h.bots.forEach((b, i) => setBotStatus(b, want[i]));
  setHomeTag(h);
}
// A brazier in front of the sheikhs: an iron bowl of coals on three legs. After dark its fire lights their faces.
function buildBrazier() {
  const g = new THREE.Group(), iron = [], coals = [];
  iron.push(new THREE.LatheGeometry([[0, 0.24], [0.1, 0.25], [0.18, 0.29], [0.215, 0.36], [0.225, 0.365], [0.19, 0.3], [0.1, 0.262], [0, 0.255]].map(([r, y]) => new THREE.Vector2(r, y)), 36));
  for (let k = 0; k < 3; k++) { const a = (k / 3) * Math.PI * 2 + 0.4; iron.push(segment(V3(Math.cos(a) * 0.13, 0.27, Math.sin(a) * 0.13), V3(Math.cos(a) * 0.2, 0, Math.sin(a) * 0.2), 0.012, 0.009, 8)); }
  for (let k = 0; k < 15; k++) { const a = k * 2.4, r = 0.15 * Math.sqrt(k / 15); coals.push(place(new THREE.IcosahedronGeometry(1, 1), Math.cos(a) * r, 0.31 + 0.012 * (k % 3), Math.sin(a) * r, a, a, 0, 0.034, 0.024, 0.03)); }
  g.add(meshOf(merged(iron.map((x) => { const y = x.index ? x.toNonIndexed() : x; for (const n of Object.keys(y.attributes)) if (n !== 'position' && n !== 'normal') y.deleteAttribute(n); return y; })), HM.char), meshOf(merged(coals), HM.ember, false));
  for (let k = 0; k < 4; k++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameMap, color: new THREE.Color(3.2, 2.3, 1.5), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }));
    sp.center.set(0.5, 0.02); sp.position.set((k - 1.5) * 0.055, 0.31, (k % 2 - 0.5) * 0.06);
    g.add(sp); flames.push({ sp, w: k % 3 ? 0.17 : 0.12, h: k % 3 ? 0.34 : 0.22, cov: true, ph: k * 2.9 + Math.random() * 9 });
  }
  const fire = new THREE.PointLight('#ff8f42', 0, 9, 2); fire.position.set(0, 0.62, 0); fire.visible = false; g.add(fire); homeLights.push({ light: fire, base: 6.5, flicker: true });
  g.userData.fire = [0, 0.4, 0];
  return g;
}
function layoutHomeBots(h) {
  const n = h.bots.length;
  if (h.carpet) h.carpet.visible = n > 0;
  if (h.brazier) { h.brazier.visible = n > 0; h.brazier.userData.fire = n > 0 ? [0, 0.4, 0] : null; }
  if (!n) return;
  const perRow = Math.min(n, 4), rows = Math.ceil(n / perRow), gap = 0.95, fz = h.dep / 2 + 1.5;
  if (!h.carpet) { h.carpet = buildCarpet(); h.plot.add(h.carpet); }
  h.carpet.scale.set(Math.max(1.3, perRow * gap + 0.6) / 3.6, 1, (rows * 1.0 + 1.0) / 2.4);
  h.carpet.position.set(0, 0, fz - (rows - 1) * 0.5);
  h.carpet.visible = true;
  if (!h.brazier) { h.brazier = buildBrazier(); h.plot.add(h.brazier); }
  h.brazier.position.set(perRow % 2 ? 0.42 : 0, 0, fz + 1.35);
  h.bots.forEach((b, i) => {
    const r = Math.floor(i / perRow), c = i % perRow, inRow = Math.min(perRow, n - r * perRow), off = c - (inRow - 1) / 2;
    const spot = { x: off * gap, z: fz - r * 1.0, ry: -off * 0.08, fz };
    if (b.spot && b.wk) { // already here: walk over to the new place rather than jump
      b.spot = spot;
      if (Math.hypot(b.root.position.x - spot.x, b.root.position.z - spot.z) > 0.05 && b.wk.st !== 'out' && b.wk.st !== 'pause') { b.wk.st = 'back'; b.wk.best = 1e9; b.wk.stuckT = 0; }
      return;
    }
    b.root.position.set(spot.x, 0.018, spot.z);
    b.root.rotation.y = spot.ry;
    b.spot = spot;
    b.wk = null;
  });
}
function addBot(h, w) {
  const b = buildBot(botDefFor(w.id));
  b.id = w.id; b.home = h;
  h.plot.add(b.root);
  scene.add(b.dizzy);
  bots.push(b); lampsDue = true;
  return b;
}
function removeBot(b) {
  b.root.removeFromParent();
  scene.remove(b.dizzy);
  b.bubble.remove(); b.tag.remove(); b.badge.remove();
  const i = bots.indexOf(b);
  if (i >= 0) bots.splice(i, 1);
}
const BADGE = { working: '⚙', waiting: '?', blocked: '!', celebrating: '★' };
function setBotStatus(b, w) {
  b.title = w.title;
  b.tag.textContent = w.title.length > 36 ? w.title.slice(0, 35) + '…' : w.title;
  b.tag.title = `${w.title}${w.branch ? ' · ' + w.branch : ''}${w.model ? ' · ' + w.model : ''}`;
  if (b.status === w.status) return;
  b.status = w.status;
  b.badge.textContent = BADGE[w.status] || '';
  b.badge.className = 'badge ' + w.status;
  b.badge.style.display = BADGE[w.status] ? '' : 'none';
  if (w.status === 'working' && !b.laptop) { b.laptop = buildLaptop(); b.root.add(b.laptop); }
  if (b.laptop) b.laptop.visible = w.status === 'working';
}
// A working sheikh types on a gold laptop, on a low table in front of him.
let LAPTOP = null;
function buildLaptop() {
  if (!LAPTOP) LAPTOP = {
    wood: mat({ color: '#5a3820', roughness: 0.5, clearcoat: 0.4, clearcoatRoughness: 0.35 }),
    screen: new THREE.MeshStandardMaterial({ color: '#05080c', emissive: '#a9cbff', emissiveIntensity: 1.4, roughness: 0.25 }),
  };
  const g = new THREE.Group(), L = LAPTOP;
  const top = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.03, 0.32), L.wood); top.position.y = 0.72; g.add(top);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.71, 0.035), L.wood); leg.position.set(sx * 0.22, 0.355, sz * 0.13); g.add(leg); }
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.012, 0.2), M.gold); base.position.y = 0.741; g.add(base);
  const lid = new THREE.Group(); lid.position.set(0, 0.747, 0.1); lid.rotation.x = 0.28; g.add(lid);
  const shell = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.2, 0.01), M.gold); shell.position.y = 0.1; lid.add(shell);
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.27, 0.17), L.screen); scr.position.set(0, 0.102, -0.0056); scr.rotation.y = Math.PI; lid.add(scr);
  const glow = new THREE.PointLight('#a9cbff', 0, 2.2, 2); glow.position.set(0, 0.86, 0.02); glow.visible = false; g.add(glow); g.userData.glow = glow; // the screen's light on his face and hands
  g.position.set(0, 0, 0.44);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

const PHONE = matchMedia('(max-width: 640px), (pointer: coarse) and (max-height: 500px)'); // the same test as the style sheet's
// camera views, worked out when asked for, so they fit whatever shape the window is, and sit in
// the part of it the panel doesn't cover
function visibleFrac() {
  const P = PHONE.matches ? $('tabs') : $('panel'); // on a phone the sheet closes as the camera sets off
  const ph = !P || P.classList.contains('hidden') ? 0 : P.getBoundingClientRect().height + 12;
  return clamp(1 - ph / innerHeight, 0.45, 1);
}
function viewFrom(tgtL, yaw, el, halfW, halfH, margin) { // camp-local target; yaw 0 puts the camera straight in front (+z)
  const t = Math.tan((BASE_FOV * D2R) / 2), vis = visibleFrac();
  const dist = Math.max(halfH / (t * vis), halfW / (t * camera.aspect)) * margin;
  const dir = new THREE.Vector3(Math.sin(yaw) * Math.cos(el), Math.sin(el), Math.cos(yaw) * Math.cos(el));
  const up = new THREE.Vector3(0, 1, 0).addScaledVector(dir, -Math.sin(el)).normalize(); // the camera's own up
  const tgt = tgtL.clone().addScaledVector(up, -(1 - vis) * t * dist); // nudge it all down: the subject rises into view
  const pos = tgt.clone().addScaledVector(dir, dist);
  return { pos: campToWorld(pos.x, pos.y, pos.z), tgt: campToWorld(tgt.x, tgt.y, tgt.z) };
}
function viewFor(name) {
  if (!homes.length) return CLOSE;
  if (name === 'all') {
    const V = VILLAGE, tall = smooth(1, 0.55, camera.aspect), el = lerp(PL.canyon ? 0.2 : 0.36, PL.canyon ? 0.16 : 0.2, tall); // lower in the canyon, so its walls stand up behind the homes; lower on an upright phone too, to keep the sky in
    if (tall > 0) { // and closer: the middle of the camp, the edges a drag away
      const near = homes.filter((h) => h.bots.length || h.d.tier !== 'tent')[0] || homes[0];
      return viewFrom(new THREE.Vector3(lerp((V.s0 + V.s1) / 2, near.cx, tall * 0.7), 1.2, lerp((V.q0 + V.q1) / 2, near.cz, tall * 0.4)), 0, el, ((V.s1 - V.s0) / 2) * lerp(1.04, 0.2, tall), ((V.q1 - V.q0) / 2) * Math.sin(el) * lerp(1, 0.5, tall) + 2.6, 1.0);
    }
    return viewFrom(new THREE.Vector3((V.s0 + V.s1) / 2, 1.2, (V.q0 + V.q1) / 2), 0, el, ((V.s1 - V.s0) / 2) * 1.04, ((V.q1 - V.q0) / 2) * Math.sin(el) + 2.6, 1.0);
  }
  const h = homes.find((x) => x.key === name);
  return h ? viewForHome(h) : viewFor('all');
}
function viewForHome(h) { // from the square, looking at its door
  const f = 1.2, tx = h.cx + Math.sin(h.rot) * f, tz = h.cz + Math.cos(h.rot) * f;
  return viewFrom(new THREE.Vector3(tx, h.y + h.top * 0.4, tz), h.rot + 0.25, 0.2, Math.max(h.w, h.dep) * 0.5 + 1, h.top * 0.55 + 0.8, 1.25);
}
function viewForBot(b) {
  const p = campGroup.worldToLocal(b.root.getWorldPosition(new THREE.Vector3()));
  return viewFrom(new THREE.Vector3(p.x, p.y + 0.75, p.z), b.home.rot + b.root.rotation.y, 0.1, 0.95, 0.85, 1.35);
}
const cycleIx = {};
let raceIx = -1;
function raceView() { // each press: the whole track from above the far rail, then low at the finish line as they come
  const tr = TRACK; if (!tr) return null;
  raceIx = (raceIx + 1) % 2;
  const hs = tr.home;
  if (raceIx === 0) { const el = 0.5; return viewFrom(new THREE.Vector3(tr.s, 0.5, tr.q), -hs * Math.PI / 2, el, tr.Lh + tr.R + tr.Wh + 4, (tr.R + tr.Wh + 8) * Math.sin(el) + 3, 1.0); }
  const sH = tr.s + hs * tr.R; // they run +q up the +s straight and -q down the other, so they come at the line heading hs
  return { pos: campToWorld(sH - hs * (tr.Wh + 1.4), 1.5, tr.q + hs * 16), tgt: campToWorld(sH + hs * 0.6, 0.9, tr.q - hs * 20) }; // inside the inner rail, the stand across the track
}
// Moonrise: the long-lens shot. Photographers get a huge moon behind a peak by standing far off with a narrow lens;
// this finds a spot on the open ground and an evening time when the moon sits just over a wall's top (in places
// without walls, just over the dunes), then stands the camera there and narrows the lens to a few degrees.
let rumArch = null; // where buildRum stood the arch (camp-local s, q), so the Moonrise camera can keep clear of it
function moonriseView() {
  const arch = PL.build === buildRum ? rumArch : null, archW = arch && campToWorld(arch.s, 0, arch.q), archG = arch ? groundAt(arch.s, arch.q) : 0;
  const V = VILLAGE, cs = (V.s0 + V.s1) / 2, cq = (V.q0 + V.q1) / 2, rr = prng(97), dir = new THREE.Vector3();
  const moonAt = (h) => { const { el, az } = sunAt(h); return { elD: el / D2R, mEl: -el + 9 * D2R, mAz: az + Math.PI + 0.15 }; }; // as applyTime has it
  const timeFor = (elD) => { let a = 14, b = 23.5; for (let i = 0; i < 30; i++) { const m = (a + b) / 2; if (sunAt(m).el / D2R > elD) a = m; else b = m; } return (a + b) / 2; }; // the evening, sun going down
  const horizon = (x, z, eye, az) => { // the highest angle the ground reaches along a bearing, and how far off
    const dx = Math.sin(az), dz = -Math.cos(az); let best = -1, bd = 0;
    for (let r = 40; r < 1750; r *= 1.06) { const a = Math.atan2(duneHeight(x + dx * r, z + dz * r) - eye, r); if (a > best) { best = a; bd = r; } }
    return [best, bd];
  };
  let pick = null;
  for (let t = 0; t < 140; t++) {
    const a = rr() * Math.PI * 2, d = 20 + rr() * 520, s = cs + Math.cos(a) * d, q = cq + Math.sin(a) * d;
    if (plotDist(s, q) < 4 || nearTrack(s, q, 1)) continue;
    if ((PL.sea && q < seaCoast(s) + 6) || (PL.pool && poolDist(s, q, PL.pool) < 2)) continue; // not out on the water
    const g = groundAt(s, q); if (Math.abs(g) > 6 || rockAt(s, q) > 0.01) continue;
    const w = campToWorld(s, 0, q), eye = g + 2.2;
    let h = 18, M = moonAt(h), hz = null;
    for (let it = 0; it < 2 && h !== null; it++) { // the moon's bearing moves with the hour, so settle it twice
      hz = horizon(w.x, w.z, eye, M.mAz);
      const elD = 9 - (hz[0] / D2R + 0.35); // the sun's height that puts the moon a third of itself behind that top
      if (elD > 8.5 || elD < -40) h = null; else { h = timeFor(elD); M = moonAt(h); } // from sunset to well into the night
    }
    if (h === null) continue;
    if (arch) { // not standing in the rockfall, and the arch not between the camera and the moon
      const dx = archW.x - w.x, dz = archW.z - w.z, D = Math.hypot(dx, dz);
      if (D < 45) continue;
      const off = Math.abs(((Math.atan2(dx, -dz) - M.mAz) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI);
      if (off < Math.atan2(17, D) + D2R && Math.atan2(archG + 14 - eye, D) > M.mEl - 0.8 * D2R) continue;
    }
    const L = horizon(w.x, w.z, eye, M.mAz - 1.2 * D2R)[0], R = horizon(w.x, w.z, eye, M.mAz + 1.2 * D2R)[0];
    const peak = (hz[0] - Math.max(L, R)) / D2R; // a top that falls away either side frames the moon best
    const cost = Math.abs(M.elD + 9) * 0.1 + (1 - smooth(250, 900, hz[1])) * 2 - Math.min(peak, 2) * 0.8; // dusk turning to night, a far wall, a peak
    if (!pick || cost < pick.cost) pick = { cost, h, M, w, eye };
  }
  if (!pick) return null;
  dirFrom(pick.M.mEl - 1.2 * D2R, pick.M.mAz, dir); // the moon a little above the middle, the rock under it
  const pos = new THREE.Vector3(pick.w.x, pick.eye, pick.w.z);
  return { pos, tgt: pos.clone().addScaledVector(dir, 600), fov: 7, polar: Math.PI * 0.8, time: pick.h };
}
// Run the clock to an hour the short way round, so 02:00 to 19:30 goes back through the night, not forward through a whole day
function tweenTime(to, dur) { timeTween = { from: timeH, to: timeH + ((((to - timeH) % 24) + 36) % 24) - 12, s: T, dur }; }
// The Moonrise shot depends only on the place, the camp's layout and the arch, so it's worked out once, in a quiet
// moment after the place is built, and the button just flies there.
let moonCache = null;
function moonriseShot() {
  const V = VILLAGE, k = [placeKey, V.s0, V.s1, V.q0, V.q1, rumArch ? rumArch.s : ''].join();
  if (!moonCache || moonCache.k !== k) moonCache = { k, v: moonriseView() };
  return moonCache.v;
}
function warmMoonrise() { (window.requestIdleCallback || ((f) => setTimeout(f, 1500)))(() => moonriseShot(), { timeout: 5000 }); }
function goView(name) {
  let v = null;
  if (name === 'all') v = viewFor('all');
  else if (name === 'moonrise') {
    v = moonriseShot();
    if (!v) { toast('No clear view of the moon from here'); return; }
    cycling = false; updateCycleBtn();
    tweenTime(v.time, 1.6);
  }
  else if (name === 'race') { v = raceView(); if (!v) { toast('There is no race track at this place'); return; } }
  else if (name === 'busiest') v = busyOrder[0] ? viewForHome(busyOrder[0]) : null;
  else { // 'working' or 'waiting': each press moves on to the next bot in that state
    const list = bots.filter((b) => b.status === name);
    if (!list.length) { toast(name === 'working' ? 'No agent is working right now' : 'Nobody is waiting for you'); return; }
    const i = (cycleIx[name] = ((cycleIx[name] ?? -1) + 1) % list.length);
    v = viewForBot(list[i]);
    selBot(list[i]);
    toast(`${list[i].home.d.name}: ${list[i].title}`);
  }
  if (v) tweenCamera(v);
  document.querySelectorAll('button[data-view]').forEach((b) => b.classList.toggle('on', b.dataset.view === name));
  for (const h of homes) h.tag.classList.toggle('sel', name === 'busiest' && h === busyOrder[0]);
}
function goHome(h) {
  tweenCamera(viewForHome(h));
  for (const x of homes) x.tag.classList.toggle('sel', x === h);
  document.querySelectorAll('button[data-view]').forEach((b) => b.classList.remove('on'));
}
function selBot(b) {
  for (const x of bots) x.tag.classList.toggle('sel', x === b);
  if (b.mode === 'idle') setMode(b, 'hop');
}
let toastTimer = 0;
function toast(msg) {
  const el = $('toast');
  if (!el) return;
  el.textContent = msg; el.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}
// The scanner rewrites colony.json every few seconds. Bots come, go and change state in place; a new
// home, or one that has grown, means a new village plan, so the page starts over.
async function pollColony() {
  if (film || recBusy) return; // not in the middle of the film
  const c = await loadColony();
  if (!c || film || recBusy) return;
  if (sigOf(c) !== colonySig) { location.reload(); return; }
  colony = c;
  const byKey = new Map(c.homes.map((d) => [d.key, d]));
  for (const h of homes) { const d = byKey.get(h.key); if (d) { h.d = d; syncHomeBots(h); } }
  updateSummary();
}
function updateSummary() {
  const el = $('summary');
  if (!el) return;
  const k = colony && colony.counts;
  if (!k) { el.textContent = 'No agents found yet: is colony-scan.mjs running?'; return; }
  el.innerHTML = `${k.homes} projects · ${k.sessions} agent sessions · <b>${k.working}</b> working · <b>${k.waiting}</b> waiting for you`
    + (k.blocked ? ` · <b class="err">${k.blocked}</b> stuck` : '') + ` · ${k.awake} awake`;
  $('waitCount').textContent = k.waiting || '';
}


// The square: a stone well in the middle with its pulley frame, a fire pit, and date palms in the gaps
// between neighbouring homes, the way an oasis village keeps shade round its well.
function buildSquare(plaza, slots) {
  const g = new THREE.Group(), cx = plaza.s, cz = plaza.q;
  const stone = mat({ color: '#b49a76', roughness: 0.93 }), wood = HM.trunk;
  const wellR = 0.85;
  const well = new THREE.Mesh(new THREE.CylinderGeometry(wellR, wellR * 1.06, 0.75, 28, 1, true), stone); well.position.set(cx, 0.375, cz);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(wellR, 0.11, 10, 32), stone); rim.rotation.x = Math.PI / 2; rim.position.set(cx, 0.76, cz);
  const water = new THREE.Mesh(new THREE.CircleGeometry(wellR - 0.05, 28), new THREE.MeshStandardMaterial({ color: '#0b1a17', roughness: 0.1 })); water.rotation.x = -Math.PI / 2; water.position.set(cx, 0.35, cz);
  for (const sx of [-1, 1]) { const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 1.7, 8), wood); post.position.set(cx + sx * 0.95, 0.85, cz); g.add(post); }
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.1, 8), wood); beam.rotation.z = Math.PI / 2; beam.position.set(cx, 1.68, cz);
  const pit = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.14, 8, 18), stone); pit.rotation.x = Math.PI / 2; pit.position.set(cx + 3.4, 0.1, cz + 2.4);
  g.add(well, rim, water, beam, pit);
  const parts = { trunk: [], frond: [], date: [] }, ang = (sl) => Math.atan2(sl.s - cx, cz - sl.q), rad = (sl) => Math.hypot(sl.s - cx, cz - sl.q);
  const all = slots.slice().sort((a, b) => rad(a) - rad(b) || ang(a) - ang(b));
  let seed = 400;
  for (let i = 0; i + 1 < all.length; i++) { // between neighbours on the same ring
    const a = all[i], b = all[i + 1];
    if (Math.abs(rad(a) - rad(b)) > 3 || Math.hypot(a.s - b.s, a.q - b.q) > 16) continue;
    const ms = (a.s + b.s) / 2, mq = (a.q + b.q) / 2, back = 1.5 / Math.max(1, rad({ s: ms, q: mq }));
    palmParts(4.4 + ((seed * 7) % 10) * 0.2, seed++, seed % 3 === 0, ms + (ms - cx) * back, 0, mq + (mq - cz) * back, parts, 1);
  }
  if (parts.trunk.length) { g.add(meshOf(merged(parts.trunk), HM.trunk), meshOf(merged(parts.frond), HM.frond)); if (parts.date.length) g.add(meshOf(merged(parts.date), HM.date)); }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}
// Labels that would land on top of each other: the busier home keeps its label, the other waits until
// you come closer (hover still works on a shown one).
let tagFrame = 0;
function declutterTags() {
  if ((tagFrame++ & 3) !== 0) return;
  const list = homes.filter((h) => h.tag.style.visibility !== 'hidden').map((h) => {
    if (!h.tagSize || (tagFrame & 63) === 0 || h.tagSizeFar !== h.far) { h.tagSize = [h.tag.offsetWidth, h.tag.offsetHeight]; h.tagSizeFar = h.far; }
    return { h, x: parseFloat(h.tag.style.left), y: parseFloat(h.tag.style.top), w: h.tagSize[0], ht: h.tagSize[1], d: camera.position.distanceTo(h.anchor) };
  }).sort((a, b) => b.h.prio - a.h.prio || a.d - b.d);
  const kept = [];
  for (const t of list) {
    const hit = kept.some((k) => Math.abs(k.x - t.x) < (k.w + t.w) / 2 + 4 && Math.abs(k.y - t.y) < (k.ht + t.ht) / 2 + 2);
    t.h.tag.style.opacity = hit ? '0' : '1';
    t.h.tag.style.pointerEvents = hit ? 'none' : '';
    if (!hit) kept.push(t);
  }
}


// ================================================================ the wider desert
// Homes spread out the way a real camp lies: loose family clusters and loners, far apart, each on
// low flat ground; around them camels, horses, oryx, a fox at night, birds, snakes and lizards; dry
// shrubs and grass over the sand; and the wind: sand streaming low over the ground, dust devils far
// off, cloth, fronds and grass moving with the gusts, and its sound.

// ---- where the homes go, worked out once per place from the real ground
const layouts = {};
function scatterLayout(k) {
  if (layouts[k]) return layouts[k];
  const rr = prng(hashStr('camp:' + k) % 100003), n = homes.length, out = [];
  padsOff = true;
  const okAt = (s, q, strict) => {
    if (PL.sea && q < seaCoast(s) + 16) return false;
    if (PL.pool && poolDist(s, q, PL.pool) < 2.8) return false;
    if (!strict) return true;
    const h = groundAt(s, q);
    if (Math.abs(h) > 1.8) return false;
    const e = 4;
    return Math.max(Math.abs(groundAt(s + e, q) - h), Math.abs(groundAt(s - e, q) - h), Math.abs(groundAt(s, q + e) - h), Math.abs(groundAt(s, q - e) - h)) < 1.0;
  };
  const RX = 70 + 8 * Math.sqrt(n), Q0 = PL.sea ? -2 : -50, Q1 = 70 + 8 * Math.sqrt(n);
  const nc = 3 + Math.floor(n / 6), centres = [];
  for (let i = 0; i < nc; i++) centres.push([(rr() - 0.5) * 1.6 * RX, lerp(Q0, Q1, 0.15 + rr() * 0.75)]);
  let gapK = 1;
  for (let i = 0; i < n; i++) {
    const want = 22 + rr() * 22;
    let placed = null;
    for (let tries = 0; tries < 700 && !placed; tries++) {
      let s, q;
      if (i === 0) { s = (rr() - 0.5) * 30; q = 12 + (rr() - 0.5) * 24; }
      else if (rr() < 0.65) { const c = centres[Math.floor(rr() * nc)], a = rr() * Math.PI * 2, d = Math.sqrt(rr()) * 48; s = c[0] + Math.cos(a) * d; q = c[1] + Math.sin(a) * d; }
      else { s = (rr() - 0.5) * 2 * RX; q = lerp(Q0, Q1, rr()); }
      if (Math.abs(s) > RX * 1.15 || q < Q0 || q > Q1 * 1.1) continue;
      if (out.some((o) => Math.hypot(o.s - s, o.q - q) < ((o.gap + want) / 2) * gapK)) continue;
      if (!okAt(s, q, gapK > 0.45)) continue;
      placed = { s, q, rot: (rr() - 0.5) * 1.3, gap: want };
    }
    if (!placed) { gapK *= 0.85; i--; continue; }
    out.push(placed);
  }
  padsOff = false;
  return (layouts[k] = out);
}
let wellGroup = null;
const WELL = { s: 0, q: 0 };
function useLayout(k) {
  TRACK = null;
  if (!homes.length) return;
  const L = scatterLayout(k);
  PADS = [];
  let s0 = Infinity, s1 = -Infinity, q0 = Infinity, q1 = -Infinity;
  homes.forEach((h, i) => {
    const sl = L[i];
    h.cx = sl.s; h.cz = sl.q; h.rot = sl.rot;
    h.plot.position.x = sl.s; h.plot.position.z = sl.q; h.plot.rotation.y = sl.rot;
    const r = Math.max(h.w, h.dep) / 2 + 3.6, f = 1.3;
    PADS.push({ s: sl.s + Math.sin(sl.rot) * f, q: sl.q + Math.cos(sl.rot) * f, r });
    s0 = Math.min(s0, sl.s - r); s1 = Math.max(s1, sl.s + r); q0 = Math.min(q0, sl.q - r); q1 = Math.max(q1, sl.q + r);
  });
  const h = homes[0], a = h.rot + 0.55;
  WELL.s = h.cx + Math.sin(a) * 11; WELL.q = h.cz + Math.cos(a) * 11;
  PADS.push({ s: WELL.s, q: WELL.q, r: 2.6 });
  if (wellGroup) wellGroup.position.set(WELL.s, 0, WELL.q);
  updatePaths();
  VILLAGE = { s0: s0 - 2, s1: s1 + 2, q0: q0 - 2, q1: q1 + 2 };
  CAMP_C.copy(campToWorld((VILLAGE.s0 + VILLAGE.s1) / 2, 0.6, (VILLAGE.q0 + VILLAGE.q1) / 2));
  placeTrack(k);
}
// Trodden paths: from each tent's door to the well, bending a little on the way, and a few between neighbours.
function updatePaths() {
  const P = U.uPaths.value, rr = prng(homes.length * 97 + 13);
  let n = 0;
  const add = (a, b) => { if (n < 64) { const A = campToWorld(a[0], 0, a[1]), B = campToWorld(b[0], 0, b[1]); P[n++].set(A.x, A.z, B.x, B.z); } };
  const door = (h) => { const f = h.dep / 2 + 0.7; return [h.cx + Math.sin(h.rot) * f, h.cz + Math.cos(h.rot) * f]; };
  const W = [WELL.s, WELL.q];
  for (const h of homes.slice(0, 26)) {
    const d = door(h), mx = (d[0] + W[0]) / 2, mq = (d[1] + W[1]) / 2, L = Math.hypot(W[0] - d[0], W[1] - d[1]);
    const nx = -(W[1] - d[1]) / (L || 1), nq = (W[0] - d[0]) / (L || 1), off = (rr() - 0.5) * L * 0.18;
    const m = [mx + nx * off, mq + nq * off];
    add(d, m); add(m, W);
  }
  for (let i = 0; i + 1 < Math.min(homes.length, 12); i += 2) add(door(homes[i]), door(homes[i + 1]));
  for (let i = n; i < 64; i++) P[i].set(1e5, 1e5, 1e5, 1e5);
  U.uPathN.value = n;
}
// The camel racing track: a stadium-shaped oval on the flat beside the camp, like the training tracks
// out of every Gulf town (none in the wadi). It goes where it clears every home and the water by a
// good margin and the ground is already nearly level; the straights run along the valley.
function stadium(cs, cq, Lh, r, step = 1.5) { // points round it: up the +s straight (+q), over the far bend, back down, round the near one
  const pts = [], nS = Math.max(2, Math.round((2 * Lh) / step)), nA = Math.max(4, Math.round((Math.PI * r) / step));
  for (let i = 0; i < nS; i++) pts.push([cs + r, cq - Lh + (2 * Lh * i) / nS]);
  for (let i = 0; i < nA; i++) { const a = (Math.PI * i) / nA; pts.push([cs + r * Math.cos(a), cq + Lh + r * Math.sin(a)]); }
  for (let i = 0; i < nS; i++) pts.push([cs - r, cq + Lh - (2 * Lh * i) / nS]);
  for (let i = 0; i < nA; i++) { const a = Math.PI + (Math.PI * i) / nA; pts.push([cs + r * Math.cos(a), cq - Lh + r * Math.sin(a)]); }
  return pts;
}
function pathOfPts(pts) {
  const n = pts.length, len = [0];
  for (let i = 1; i <= n; i++) { const a = pts[i - 1], b = pts[i % n]; len.push(len[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
  return { pts, len, total: len[n] };
}
function placeTrack(k) {
  if (!(k in tracks)) {
    tracks[k] = null;
    if (PL.ground !== 'wadi') {
      const V = VILLAGE, cs = (V.s0 + V.s1) / 2, cq = (V.q0 + V.q1) / 2, size = { Lh: 46, R: 21, Wh: 4.6 }, cands = [];
      for (let s = -264; s <= 264; s += 12) for (let q = -264; q <= 264; q += 12) cands.push([s, q, Math.hypot(s - cs, q - cq)]);
      cands.sort((a, b) => a[2] - b[2]);
      let best = null, tested = 0;
      for (const [s, q, d] of cands) {
        const tr = { s, q, ...size };
        if (PADS.some((p) => trackRing(p.s, p.q, tr) < tr.Wh + 12 + p.r)) continue;
        const ring = [...stadium(s, q, tr.Lh, tr.R + tr.Wh + 4, 9), ...stadium(s, q, tr.Lh, tr.R - tr.Wh - 7, 9)];
        if (ring.some(([a, b]) => (PL.sea && b < seaCoast(a) + 12) || (PL.pool && poolDist(a, b, PL.pool) < 2.2))) continue;
        if ([[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]].some(([a, b]) => Math.abs(groundAt(s + a * tr.R, q + b * tr.Lh)) > 6)) continue; // a quick look first
        let worst = 0;
        for (const [a, b] of ring) worst = Math.max(worst, Math.abs(groundAt(a, b)));
        const cost = worst + d * 0.015;
        if (worst < 6 && (!best || cost < best.cost)) best = { ...tr, cost };
        if (++tested >= 400) break;
      }
      if (best) best.home = cs < best.s ? -1 : 1; // the home straight, with the grandstand and the finish, faces the camp
      tracks[k] = best;
    }
  }
  TRACK = tracks[k];
  if (TRACK) { const w = campToWorld(TRACK.s, 0, TRACK.q); U.uTrack.value.set(w.x, w.z, TRACK.Lh, TRACK.R); U.uTrackB.value.set(TRACK.Wh, 0, 0, 1); }
  else U.uTrackB.value.set(1, 0, 0, 0);
}
// The well by the busiest home: stone ring, water, a pulley frame, a fire pit beside it.
function buildWell() {
  const g = new THREE.Group();
  const stone = weave(mat({ color: '#b49a76', roughness: 0.93 }), 'clay_plaster', 2, 1, 0.9), wood = HM.trunk;
  const wellR = 0.85;
  const well = new THREE.Mesh(new THREE.CylinderGeometry(wellR, wellR * 1.06, 0.75, 28, 1, true), stone); well.position.set(0, 0.375, 0);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(wellR, 0.11, 10, 32), stone); rim.rotation.x = Math.PI / 2; rim.position.set(0, 0.76, 0);
  const water = new THREE.Mesh(new THREE.CircleGeometry(wellR - 0.05, 28), new THREE.MeshStandardMaterial({ color: '#0b1a17', roughness: 0.1 })); water.rotation.x = -Math.PI / 2; water.position.set(0, 0.35, 0);
  for (const sx of [-1, 1]) { const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 1.7, 8), wood); post.position.set(sx * 0.95, 0.85, 0); g.add(post); }
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.1, 8), wood); beam.rotation.z = Math.PI / 2; beam.position.set(0, 1.68, 0);
  // the fire pit: a ring of fire-blackened stones round ash and embers, as by any camp's well
  const stones = [];
  for (let k = 0; k < 11; k++) {
    const a = (k / 11) * Math.PI * 2 + 0.15 * Math.sin(k * 2.7), r = 0.1 + 0.035 * ((k * 5) % 3) / 2, st = new THREE.IcosahedronGeometry(1, 1);
    stones.push(tint(place(st, 3.4 + Math.cos(a) * 0.55, 0.05, 2.4 + Math.sin(a) * 0.55, a * 1.3, k, 0, r * 1.3, r * 0.75, r), (x, y, z, o) => { for (let j = 0; j < 3; j++) o[j] *= 0.55 + 0.45 * smooth(0.45, 0.65, Math.hypot(x - 3.4, z - 2.4)); }));
  }
  const pit = meshOf(merged(stones), HM.stoneGrey);
  const ash = new THREE.Mesh(new THREE.CircleGeometry(0.45, 20), HM.char); ash.rotation.x = -Math.PI / 2; ash.position.set(3.4, 0.012, 2.4);
  const coals = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 7), HM.ember); coals.scale.y = 0.22; coals.position.set(3.4, 0.02, 2.4);
  g.add(well, rim, water, beam, pit, ash, coals);
  coals.userData.fire = [0, 0.03, 0];
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

// ---- shapes for living things
function sweep(pts, rad, rs = 10, cap = true) { // a tube through points, its radius a number or fn(t)
  const curve = new THREE.CatmullRomCurve3(pts);
  const segs = Math.max(6, pts.length * 5), fr = curve.computeFrenetFrames(segs, false), pos = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs, p = curve.getPointAt(t), r = typeof rad === 'function' ? rad(t) : rad, N = fr.normals[i], B = fr.binormals[i];
    for (let j = 0; j < rs; j++) {
      const a = (j / rs) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      pos.push(p.x + r * (c * N.x + s * B.x), p.y + r * (c * N.y + s * B.y), p.z + r * (c * N.z + s * B.z));
    }
  }
  for (let i = 0; i < segs; i++) for (let j = 0; j < rs; j++) {
    const a = i * rs + j, b = i * rs + ((j + 1) % rs), c = (i + 1) * rs + j, d = (i + 1) * rs + ((j + 1) % rs);
    idx.push(a, b, c, b, d, c);
  }
  if (cap) for (const end of [0, segs]) {
    const p = curve.getPointAt(end / segs), ci = pos.length / 3;
    pos.push(p.x, p.y, p.z);
    for (let j = 0; j < rs; j++) { const a = end * rs + j, b = end * rs + ((j + 1) % rs); if (end === 0) idx.push(ci, b, a); else idx.push(ci, a, b); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
// A smooth curve through [t, value] keys (cubic Hermite, Catmull-Rom slopes): body profiles.
function keys(K) {
  const n = K.length, slope = (j) => { const a = K[Math.max(0, j - 1)], b = K[Math.min(n - 1, j + 1)]; return (b[1] - a[1]) / (b[0] - a[0]); };
  return (t) => {
    if (t <= K[0][0]) return K[0][1];
    if (t >= K[n - 1][0]) return K[n - 1][1];
    let i = 1; while (K[i][0] < t) i++;
    const [t0, v0] = K[i - 1], [t1, v1] = K[i], h = t1 - t0, u = (t - t0) / h, u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * v0 + (u3 - 2 * u2 + u) * h * slope(i - 1) + (-2 * u3 + 3 * u2) * v1 + (u3 - u2) * h * slope(i);
  };
}
// A lofted surface: along a curve, a rounded-box cross-section of half-width W(t), reaching Top(t) on
// its upper side and Bot(t) below. narrow(t) pinches the upper half inward (a hump, a crest).
// One smooth piece with real silhouettes, where ellipsoids only ever give blobs.
const LX_ = new THREE.Vector3(), LY_ = new THREE.Vector3(), LT_ = new THREE.Vector3();
function loftFrame(curve, t, up = UP) {
  const c = curve.getPointAt(t); curve.getTangentAt(t, LT_);
  LX_.crossVectors(up, LT_); if (LX_.lengthSq() < 1e-6) LX_.set(1, 0, 0); LX_.normalize();
  LY_.crossVectors(LT_, LX_).normalize();
  return { c, X: LX_.clone(), Y: LY_.clone(), T: LT_.clone() };
}
function loft(pts, W, Top, Bot, { segs = 32, rs = 18, e = 2.3, narrow = null } = {}) {
  const curve = new THREE.CatmullRomCurve3(pts), pos = [], idx = [], cen = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs, { c, X, Y } = loftFrame(curve, t), w = W(t), tp = Top(t), bt = Bot(t), nr = narrow ? narrow(t) : 0;
    cen.push(c);
    for (let j = 0; j < rs; j++) {
      const a = (j / rs) * Math.PI * 2, cu = Math.cos(a), sv = Math.sin(a);
      const px = Math.sign(cu) * Math.pow(Math.abs(cu), 2 / e), py = Math.sign(sv) * Math.pow(Math.abs(sv), 2 / e);
      const xs = w * px * (sv > 0 ? 1 - nr * Math.pow(sv, 1.5) : 1), ys = sv > 0 ? tp * py : bt * py;
      pos.push(c.x + X.x * xs + Y.x * ys, c.y + X.y * xs + Y.y * ys, c.z + X.z * xs + Y.z * ys);
    }
  }
  for (let i = 0; i < segs; i++) for (let j = 0; j < rs; j++) {
    const a = i * rs + j, b = i * rs + ((j + 1) % rs), c = (i + 1) * rs + j, d = (i + 1) * rs + ((j + 1) % rs);
    idx.push(a, c, b, b, c, d);
  }
  for (const end of [0, segs]) {
    const ci = pos.length / 3, p = cen[end];
    pos.push(p.x, p.y, p.z);
    for (let j = 0; j < rs; j++) { const a = end * rs + j, b = end * rs + ((j + 1) % rs); if (end === 0) idx.push(ci, b, a); else idx.push(ci, a, b); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  // make sure the faces point outward (the winding depends on the frame's handedness)
  const n = g.attributes.normal, mid = Math.floor(segs / 2) * rs, c = cen[Math.floor(segs / 2)];
  if ((pos[mid * 3] - c.x) * n.getX(mid) + (pos[mid * 3 + 1] - c.y) * n.getY(mid) + (pos[mid * 3 + 2] - c.z) * n.getZ(mid) < 0) {
    const ix = g.index.array; for (let k = 0; k < ix.length; k += 3) { const tmp = ix[k + 1]; ix[k + 1] = ix[k + 2]; ix[k + 2] = tmp; }
    g.computeVertexNormals();
  }
  g.userData.curve = curve;
  return g;
}
// a point on a lofted part: side sx (-1, 0, 1) times wf of its half-width, yf of the way to its top (yf > 0) or bottom (yf < 0)
function onLoft(g, W, Top, Bot, t, sx, wf, yf) {
  const { c, X, Y } = loftFrame(g.userData.curve, t);
  return c.addScaledVector(X, sx * wf * W(t)).addScaledVector(Y, yf * (yf > 0 ? Top(t) : Bot(t)));
}
const cone = (r, h, x, y, z, rotx = 0, roty = 0, rotz = 0, sx = 1, sz = 1) => place(new THREE.ConeGeometry(r, h, 10), x, y, z, roty, rotx, rotz, sx, 1, sz);
const ell = (rx, ry, rz, x = 0, y = 0, z = 0, rotx = 0, roty = 0, rotz = 0) => place(new THREE.SphereGeometry(1, 18, 12), x, y, z, roty, rotx, rotz, rx, ry, rz);
// Parts bound rigidly to bones and merged into one skinned mesh: a whole animal is one draw call.
// Animals of one kind and colouring share one geometry (each still has its own skeleton), kept indexed:
// a herd costs a fraction of the GPU memory it would otherwise.
const skinGeos = {};
function rigidSkinned(bones, parts, material, shade = true, key = null) {
  bones[0].updateMatrixWorld(true);
  if (key && skinGeos[key]) return skinnedMesh(skinGeos[key], bones, material);
  const geos = [];
  let topY = -1e9;
  const indexed = parts.every((p) => p.geo.index);
  for (const p of parts) {
    let g = indexed ? p.geo : p.geo.index ? p.geo.toNonIndexed() : p.geo;
    g.applyMatrix4(bones[p.bone].matrixWorld);
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    const n = g.attributes.position.count, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), col = new Float32Array(n * 3), c = new THREE.Color(p.color);
    for (let i = 0; i < n; i++) { si[i * 4] = p.bone; sw[i * 4] = 1; col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geos.push(g);
    g.computeBoundingBox(); topY = Math.max(topY, g.boundingBox.max.y);
  }
  if (shade && topY > 0.2) for (const g of geos) {
    const p = g.attributes.position, c = g.attributes.color;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const k = (0.82 + 0.18 * smooth(0.05, topY * 0.5, y)) * (1 + 0.06 * Math.sin(x * 23 + z * 17) * Math.sin(y * 29 - x * 13) + 0.035 * Math.sin(z * 61 + y * 47));
      c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k);
    }
  }
  const geo = mergeGeometries(geos, false);
  for (const g of geos) g.dispose();
  if (key) skinGeos[key] = geo;
  return skinnedMesh(geo, bones, material);
}
function skinnedMesh(geo, bones, material) {
  const mesh = new THREE.SkinnedMesh(geo, material);
  mesh.add(bones[0]);
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones));
  mesh.castShadow = true; mesh.receiveShadow = true;
  // culled like anything else (the shadow and AO passes drew every animal, even behind the camera):
  // its rest-pose sphere, padded for legs and necks on the move
  if (!geo.boundingSphere) geo.computeBoundingSphere();
  mesh.boundingSphere = geo.boundingSphere.clone(); mesh.boundingSphere.radius *= 1.6;
  return mesh;
}
let LM = null; // life materials
function initLifeMaterials() {
  if (LM) return;
  LM = {
    fur: mat({ vertexColors: true, roughness: 0.95 }, false),
    wool: mat({ vertexColors: true, roughness: 0.92, sheen: 0.9, sheenColor: '#f2dcb8', sheenRoughness: 0.75 }), // camel hair: soft, catching light at the edges
    coat: mat({ vertexColors: true, roughness: 0.52, sheen: 0.35, sheenColor: '#ffffff', sheenRoughness: 0.45 }), // a groomed horse: short and glossy
    scales: mat({ vertexColors: true, roughness: 0.58 }, false),
    plant: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }),
    grass: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }),
  };
  windSway(LM.plant, 'shrub'); windSway(LM.grass, 'grass');
}

// ---- four-legged animals. Real sizes in metres, scaled down with the rest of the camp.
// Bones: 0 root, 1 body, 2 neck, 3 head, 4 tail, 5-8 upper legs (FL FR HL HR), 9-12 lower legs.
const LIFE_K = 0.77;
const RACE_SILKS = ['#c62828', '#1565c0', '#2e7d32', '#f9a825', '#6a1b9a', '#00838f', '#ef6c00'];
const RACE_CAPS = ['#ffffff', '#ffd54f', '#ffffff', '#1a237e', '#ffffff', '#ffeb3b', '#212121'];
const QUADS = {
  camel: {
    bodyY: 1.42, hips: [[0.15, -0.3, 0.6], [-0.15, -0.3, 0.6], [0.14, -0.3, -0.62], [-0.14, -0.3, -0.62]], upLen: 0.56, hock: 0.1,
    neckAt: [0, 0.18, 0.86], headAt: [0, 0.4, 1.0], tailAt: [0, 0.16, -0.9], speed: 1.25, stride: 1.5, swing: 0.32, knee: 0.75, bob: 0.03, roll: 0.07, nod: 0.09, duty: 0.64,
    gait: [0, 0.5, 0, 0.5], neckRest: 0, neckGraze: 0.6, neckSit: -0.55, sitY: 0.47, sitUp: [-1.38, -1.38, 1.52, 1.52], sitLo: [2.98, 2.98, -2.98, -2.98], mat: 'wool',
    run: { stride: 3.6, duty: 0.32, gait: [0.6, 0.5, 0, 0.1], knee: 1.0, bob: 0.07, roll: 0.025, nod: 0.14 }, // the racing gallop
    build(c, P, v) {
      const B = c.body, L = c.legs, pad = c.pad, dark = c.tuft;
      // the torso, one piece: small high hindquarters, a tucked flank, a deep chest, and the hump grown out of the back
      const zB = -0.95, zF = 0.95, Z = (t) => lerp(zB, zF, t);
      const hump = (z) => { const d = (z + 0.04) / 0.36; return 0.28 / (1 + d * d * d * d); }; // a broad round dome, not a cone
      const tW = keys([[-0.95, 0.05], [-0.86, 0.17], [-0.68, 0.24], [-0.35, 0.27], [0.1, 0.32], [0.5, 0.31], [0.75, 0.22], [0.88, 0.12], [0.95, 0.04]]);
      const tT = keys([[-0.95, 0.06], [-0.86, 0.2], [-0.68, 0.3], [-0.4, 0.33], [0.3, 0.34], [0.6, 0.34], [0.8, 0.27], [0.9, 0.16], [0.95, 0.05]]);
      const tB = keys([[-0.95, 0.06], [-0.86, 0.18], [-0.68, 0.27], [-0.42, 0.24], [-0.1, 0.32], [0.35, 0.42], [0.62, 0.38], [0.82, 0.26], [0.95, 0.06]]);
      const W = (t) => tW(Z(t)), Top = (t) => tT(Z(t)) + hump(Z(t)), Bot = (t) => tB(Z(t));
      P.push({ bone: 1, color: B, geo: loft([V3(0, 0, zB), V3(0, 0, zF)], W, Top, Bot, { segs: 44, rs: 22, e: 2.2, narrow: (t) => 0.1 * hump(Z(t)) / 0.28 }) });
      P.push({ bone: 1, color: pad, geo: ell(0.11, 0.05, 0.14, 0, -0.42, 0.38) }); // the chest pad it kneels on
      if (!v.saddle && !v.race) P.push({ bone: 1, color: c.hump, geo: ell(0.12, 0.05, 0.26, 0, tT(-0.04) + hump(-0.04) - 0.025, -0.04) }); // shaggier hair on top of the hump
      for (const sx of [-1, 1]) {
        P.push({ bone: 1, color: B, geo: ell(0.085, 0.26, 0.15, sx * 0.17, -0.24, 0.6, -0.15) }); // shoulder over the foreleg
        P.push({ bone: 1, color: B, geo: ell(0.085, 0.18, 0.16, sx * 0.14, -0.14, -0.6, 0.1) }); // thigh
        P.push({ bone: 1, color: B, geo: ell(0.05, 0.13, 0.24, sx * 0.13, -0.2, -0.44, 0.25) }); // the skin web from thigh to belly
      }
      if (v.saddle) { // a woven blanket draped over the hump, a gold hem along its edge, a wooden frame and a cushion on top, bags hanging down
        const cl = ['#7e1b20', '#2c3a5a', '#5a2a1a'][(c.body.charCodeAt(2) + (v.k || 0)) % 3];
        const z0 = -0.5, z1 = 0.42, Zs = (t) => lerp(z0, z1, t), nr = (t) => 0.1 * hump(Zs(t)) / 0.28, peak = tT(-0.04) + hump(-0.04);
        P.push({ bone: 1, color: cl, geo: loft([V3(0, 0, z0), V3(0, 0, z1)], (t) => tW(Zs(t)) + 0.018, (t) => tT(Zs(t)) + hump(Zs(t)) + 0.02, () => -0.02, { segs: 26, rs: 22, e: 2.2, narrow: nr }) });
        P.push({ bone: 1, color: '#c9a046', geo: loft([V3(0, -0.01, z0 - 0.01), V3(0, -0.01, z1 + 0.01)], (t) => tW(lerp(z0 - 0.01, z1 + 0.01, t)) + 0.026, () => 0.045, () => -0.04, { segs: 26, rs: 22, e: 2.2 }) });
        P.push({ bone: 1, color: '#d8c49a', geo: ell(0.22, 0.045, 0.3, 0, peak - 0.012, -0.05) }); // a sheepskin over the top of the hump
        P.push({ bone: 1, color: '#4a3020', geo: ell(0.025, 0.06, 0.025, 0, peak + 0.035, 0.26) }, { bone: 1, color: '#4a3020', geo: ell(0.16, 0.022, 0.03, 0, peak - 0.03, 0.24) }); // the saddle's front horn and bar
        for (const sx of [-1, 1]) {
          P.push({ bone: 1, color: '#8a6a3a', geo: place(new THREE.BoxGeometry(0.07, 0.24, 0.26), sx * 0.355, 0.04, -0.05, 0, 0, sx * 0.06) }, { bone: 1, color: '#6a4e2a', geo: place(new THREE.BoxGeometry(0.075, 0.07, 0.265), sx * 0.355, 0.13, -0.05, 0, 0, sx * 0.06) }); // woven saddle bags and their flaps
          for (let k = 0; k < 3; k++) P.push({ bone: 1, color: k === 1 ? '#c9a046' : cl, geo: ell(0.012, 0.035, 0.012, sx * 0.335, -0.08, -0.13 + k * 0.08) }); // tassels
        }
      }
      if (v.race) { // racing silks over the back, a white number cloth each side, and the robot jockey strapped on behind the hump
        const silk = RACE_SILKS[(v.k || 0) % RACE_SILKS.length], cap = RACE_CAPS[(v.k || 0) % RACE_CAPS.length];
        const z0 = -0.68, z1 = 0.32, Zs = (t) => lerp(z0, z1, t), nr = (t) => 0.1 * hump(Zs(t)) / 0.28;
        P.push({ bone: 1, color: silk, geo: loft([V3(0, 0, z0), V3(0, 0, z1)], (t) => tW(Zs(t)) + 0.014, (t) => tT(Zs(t)) + hump(Zs(t)) + 0.014, () => 0.02, { segs: 26, rs: 22, e: 2.2, narrow: nr }) });
        for (const sx of [-1, 1]) P.push({ bone: 1, color: '#f3f1ea', geo: ell(0.012, 0.085, 0.12, sx * 0.305, 0.12, -0.22) }, { bone: 1, color: '#1d1d1f', geo: ell(0.006, 0.05, 0.016, sx * 0.315, 0.12, -0.22) });
        const zj = -0.44, yj = tT(zj) + hump(zj) + 0.014; // its saddle, just behind the hump
        P.push({ bone: 1, color: '#3a2a1e', geo: ell(0.12, 0.03, 0.11, 0, yj, zj) });
        P.push({ bone: 1, color: silk, geo: place(new THREE.BoxGeometry(0.13, 0.19, 0.09), 0, yj + 0.12, zj - 0.01, 0, 0.1, 0) }); // the jockey's body, in the owner's silks
        P.push({ bone: 1, color: cap, geo: place(new THREE.BoxGeometry(0.14, 0.035, 0.095), 0, yj + 0.17, zj - 0.005, 0, 0.1, 0) }); // a band across its shoulders
        for (const sx of [-1, 1]) P.push({ bone: 1, color: '#e8e8e4', geo: place(new THREE.BoxGeometry(0.035, 0.11, 0.05), sx * 0.085, yj + 0.035, zj + 0.03, 0, 0.5, 0) }); // little legs either side of the saddle
        P.push({ bone: 1, color: '#c8c8c4', geo: place(new THREE.BoxGeometry(0.075, 0.075, 0.075), 0, yj + 0.25, zj - 0.005) }); // its head: a box of electronics
        P.push({ bone: 1, color: cap, geo: ell(0.048, 0.03, 0.048, 0, yj + 0.29, zj - 0.005) }, { bone: 1, color: cap, geo: ell(0.035, 0.007, 0.03, 0, yj + 0.282, zj + 0.04) }); // the cap and its peak
        P.push({ bone: 1, color: '#202020', geo: sweep([V3(-0.045, yj + 0.2, zj - 0.04), V3(-0.055, yj + 0.38, zj - 0.08), V3(-0.06, yj + 0.5, zj - 0.12)], 0.0035, 4) }); // the radio aerial its owner steers it by
      }
      // the neck: a long U, deep and heavy at the chest, thin up by the head
      const nW = keys([[0, 0.17], [0.22, 0.15], [0.45, 0.1], [0.7, 0.082], [1, 0.075]]), nT = keys([[0, 0.17], [0.22, 0.15], [0.5, 0.09], [0.75, 0.08], [1, 0.08]]), nB = keys([[0, 0.2], [0.22, 0.22], [0.5, 0.12], [0.75, 0.1], [1, 0.1]]);
      const neck = loft([V3(0, -0.12, -0.26), V3(0, -0.1, 0.06), V3(0, -0.13, 0.34), V3(0, -0.1, 0.62), V3(0, 0.12, 0.85), V3(0, 0.38, 0.98)], nW, nT, nB, { segs: 34, rs: 16, e: 2.1 }); // its root sunk deep in the chest
      P.push({ bone: 2, color: B, geo: neck });
      { // shaggy hair along the underside of the neck: a soft ridge, not beads
        const q = [0.3, 0.45, 0.62].map((t) => onLoft(neck, nW, nT, nB, t, 0, 0, -0.9));
        P.push({ bone: 2, color: c.hump, geo: loft(q, keys([[0, 0.08], [0.5, 0.06], [1, 0.03]]), keys([[0, 0.03], [1, 0.02]]), keys([[0, 0.07], [0.4, 0.06], [1, 0.02]]), { segs: 14, rs: 10 }) });
      }
      // the head: long, a domed skull, heavy-lidded eyes set high, a split upper lip hanging over a soft lower one
      const hW = keys([[0, 0.05], [0.12, 0.105], [0.3, 0.115], [0.55, 0.08], [0.8, 0.062], [0.93, 0.068], [1, 0.03]]);
      const hT = keys([[0, 0.05], [0.15, 0.115], [0.3, 0.1], [0.6, 0.07], [0.85, 0.066], [1, 0.03]]);
      const hB = keys([[0, 0.06], [0.15, 0.12], [0.35, 0.1], [0.6, 0.072], [0.85, 0.08], [1, 0.03]]);
      const head = loft([V3(0, 0.04, -0.14), V3(0, 0.01, 0.06), V3(0, -0.07, 0.27), V3(0, -0.11, 0.37)], hW, hT, hB, { segs: 26, rs: 16, e: 2.2 });
      P.push({ bone: 3, color: B, geo: head });
      for (const sx of [-1, 1]) {
        const eye = onLoft(head, hW, hT, hB, 0.33, sx, 0.86, 0.4), brow = onLoft(head, hW, hT, hB, 0.31, sx, 0.78, 0.6);
        const ear = onLoft(head, hW, hT, hB, 0.06, sx, 0.7, 0.85), nos = onLoft(head, hW, hT, hB, 0.88, sx, 0.5, 0.65), lip = onLoft(head, hW, hT, hB, 0.95, sx, 0.4, 0);
        P.push({ bone: 3, color: '#100a06', geo: ell(0.022, 0.02, 0.024, eye.x, eye.y, eye.z) },
          { bone: 3, color: B, geo: ell(0.026, 0.012, 0.036, brow.x - sx * 0.004, brow.y, brow.z) }, // the heavy lid and brow that shade a camel's eyes
          { bone: 3, color: '#1a120c', geo: ell(0.026, 0.004, 0.012, eye.x + sx * 0.004, eye.y + 0.016, eye.z + 0.012) }, // long lashes
          { bone: 3, color: B, geo: ell(0.022, 0.04, 0.016, ear.x + sx * 0.02, ear.y + 0.02, ear.z, -0.3, 0, -sx * 0.5) }, // small rounded ears
          { bone: 3, color: '#2a1c12', geo: ell(0.006, 0.02, 0.012, nos.x, nos.y, nos.z, 0.3, 0, -sx * 0.4) }, // slit nostrils
          { bone: 3, color: c.lip, geo: ell(0.026, 0.026, 0.04, lip.x - sx * 0.006, lip.y - 0.012, lip.z) }); // the two halves of the upper lip
      }
      P.push({ bone: 3, color: c.lip, geo: ell(0.04, 0.024, 0.055, 0, -0.165, 0.33) }); // the droopy lower lip
      P.push({ bone: 4, color: B, geo: sweep([V3(0, 0, 0), V3(0, -0.2, -0.08), V3(0, -0.5, -0.06)], (t) => lerp(0.035, 0.022, t), 6) }, { bone: 4, color: dark, geo: ell(0.035, 0.1, 0.03, 0, -0.55, -0.06) });
      // legs: long and lean, knobbly knees with calluses, the hind ones angled back to a high hock, broad two-toed pads
      for (let i = 0; i < 4; i++) {
        const hind = i > 1, hk = hind ? 0.1 : 0;
        P.push({ bone: 5 + i, color: B, geo: sweep([V3(0, 0.14, 0), V3(0, -0.28, hind ? -0.05 : 0.015), V3(0, -0.56, -hk)], (t) => (hind ? lerp(0.12, 0.05, Math.pow(t, 0.7)) : lerp(0.095, 0.048, Math.pow(t, 0.8))), 12) });
        P.push({ bone: 5 + i, color: L, geo: ell(0.054, 0.1, 0.056, 0, -0.55, -hk + 0.008) });
        if (!hind) P.push({ bone: 5 + i, color: c.hump, geo: ell(0.04, 0.05, 0.016, 0, -0.55, 0.046) }); // knee callus
        else P.push({ bone: 5 + i, color: L, geo: ell(0.03, 0.05, 0.035, 0, -0.53, -hk - 0.05) }); // point of the hock
        P.push({ bone: 9 + i, color: L, geo: sweep([V3(0, 0, 0), V3(0, -0.22, 0), V3(0, -0.42, 0.005)], (t) => lerp(0.043, 0.036, t), 10) });
        P.push({ bone: 9 + i, color: L, geo: ell(0.046, 0.075, 0.048, 0, -0.43, 0.01) }); // fetlock
        P.push({ bone: 9 + i, color: L, geo: sweep([V3(0, -0.43, 0.01), V3(0, -0.48, 0.045)], 0.04, 10) }); // short pastern
        P.push({ bone: 9 + i, color: L, geo: ell(0.07, 0.04, 0.1, 0, -0.495, 0.06) }, { bone: 9 + i, color: pad, geo: ell(0.078, 0.022, 0.112, 0, -0.513, 0.065) }); // the broad soft foot, its pad beneath
        for (const tx of [-1, 1]) P.push({ bone: 9 + i, color: '#2a2018', geo: ell(0.022, 0.018, 0.03, tx * 0.034, -0.49, 0.175) }); // two toenails
      }
    },
    colors: [{ body: '#a88a66', hump: '#9a7c58', legs: '#a08662', pad: '#5b4636', lip: '#7a5a42', tuft: '#4a3424' }, { body: '#8a6a4e', hump: '#7a5c42', legs: '#836448', pad: '#4a382a', lip: '#664a34', tuft: '#33241a' },
      { body: '#c2a072', hump: '#b08e62', legs: '#b8986c', pad: '#6a5444', lip: '#8a6e54', tuft: '#5a4434' }, { body: '#6e5240', hump: '#5e4434', legs: '#665040', pad: '#3a2c22', lip: '#523a2a', tuft: '#2a1d14' }],
  },
  horse: {
    bodyY: 1.18, hips: [[0.14, -0.22, 0.47], [-0.14, -0.22, 0.47], [0.14, -0.2, -0.5], [-0.14, -0.2, -0.5]], upLen: 0.48, hock: 0.1,
    neckAt: [0, 0.2, 0.6], headAt: [0, 0.46, 0.4], tailAt: [0, 0.27, -0.78], speed: 1.45, stride: 1.3, swing: 0.36, knee: 0.9, bob: 0.025, roll: 0.02, nod: 0.13, duty: 0.62,
    gait: [0.25, 0.75, 0, 0.5], neckRest: 0, neckGraze: 1.05, neckSit: 0, sitY: 1.18, sitUp: [0, 0, 0, 0], sitLo: [0, 0, 0, 0], mat: 'coat',
    build(c, P, v) {
      const B = c.body, M2 = c.mane;
      // the torso: round hindquarters, a dip behind the withers, a deep girth and a ribbed barrel
      const zB = -0.8, zF = 0.74, Z = (t) => lerp(zB, zF, t);
      const tW = keys([[-0.8, 0.06], [-0.72, 0.19], [-0.55, 0.25], [-0.25, 0.25], [0.1, 0.27], [0.42, 0.24], [0.6, 0.19], [0.74, 0.05]]);
      const tT = keys([[-0.8, 0.05], [-0.72, 0.23], [-0.55, 0.33], [-0.35, 0.34], [-0.05, 0.29], [0.25, 0.31], [0.45, 0.39], [0.6, 0.34], [0.74, 0.08]]);
      const tB = keys([[-0.8, 0.05], [-0.72, 0.21], [-0.55, 0.31], [-0.36, 0.29], [-0.1, 0.38], [0.25, 0.41], [0.5, 0.35], [0.64, 0.28], [0.74, 0.08]]);
      P.push({ bone: 1, color: B, geo: loft([V3(0, 0, zB), V3(0, 0, zF)], (t) => tW(Z(t)), (t) => tT(Z(t)), (t) => tB(Z(t)), { segs: 40, rs: 22, e: 2.15, narrow: (t) => 0.25 * smooth(0.2, 0.5, Z(t)) * (1 - smooth(0.55, 0.7, Z(t))) }) });
      for (const sx of [-1, 1]) {
        P.push({ bone: 1, color: B, geo: ell(0.07, 0.24, 0.14, sx * 0.17, -0.06, 0.45, -0.45) }); // the sloping shoulder
        P.push({ bone: 1, color: B, geo: ell(0.09, 0.26, 0.2, sx * 0.16, -0.1, -0.5, 0.2) }); // the big muscles of the hindquarters
        P.push({ bone: 1, color: B, geo: ell(0.09, 0.14, 0.1, sx * 0.13, -0.24, 0.5) }); // forearm top, the elbow
      }
      if (v.saddle) { // a saddle cloth draped on the back, the saddle on it, a girth round the belly, stirrups hanging
        const z0 = -0.18, z1 = 0.34, Zs = (t) => lerp(z0, z1, t), top = tT(0.08);
        P.push({ bone: 1, color: '#8a1d22', geo: loft([V3(0, 0.12, z0), V3(0, 0.12, z1)], (t) => tW(Zs(t)) * 0.93 + 0.016, (t) => tT(Zs(t)) - 0.1, () => -0.02, { segs: 16, rs: 22, e: 2.2 }) });
        P.push({ bone: 1, color: '#d8b45a', geo: loft([V3(0, 0.1, z0 - 0.01), V3(0, 0.1, z1 + 0.01)], (t) => tW(lerp(z0 - 0.01, z1 + 0.01, t)) * 0.95 + 0.022, () => 0.03, () => -0.025, { segs: 16, rs: 22, e: 2.2 }) });
        P.push({ bone: 1, color: '#4a2f1f', geo: ell(0.15, 0.05, 0.2, 0, top + 0.02, 0.07) }, { bone: 1, color: '#4a2f1f', geo: ell(0.07, 0.06, 0.05, 0, top + 0.05, 0.24) }, { bone: 1, color: '#4a2f1f', geo: ell(0.11, 0.05, 0.04, 0, top + 0.05, -0.1) });
        P.push({ bone: 1, color: '#2e2016', geo: place(new THREE.TorusGeometry(0.28, 0.016, 6, 28), 0, -0.05, 0.22, 0, 0, 0, 1, 1.24, 1) });
        for (const sx of [-1, 1]) P.push({ bone: 1, color: '#2e2016', geo: sweep([V3(sx * 0.2, 0.25, 0.08), V3(sx * 0.29, 0.05, 0.08), V3(sx * 0.3, -0.2, 0.08)], 0.008, 4) }, { bone: 1, color: '#a8a8a8', geo: place(new THREE.TorusGeometry(0.035, 0.007, 4, 10), sx * 0.3, -0.24, 0.08, Math.PI / 2) }); // stirrups
      }
      // the neck: an arched crest, deep at the chest, slimmer at the throat
      const nW = keys([[0, 0.17], [0.5, 0.115], [1, 0.08]]), nT = keys([[0, 0.16], [0.5, 0.11], [1, 0.075]]), nB = keys([[0, 0.27], [0.45, 0.16], [1, 0.1]]);
      const npts = [V3(0, -0.06, -0.12), V3(0, 0.14, 0.1), V3(0, 0.33, 0.27), V3(0, 0.46, 0.4)];
      const neck = loft(npts, nW, nT, nB, { segs: 26, rs: 16, e: 2.2, narrow: () => 0.35 });
      P.push({ bone: 2, color: B, geo: neck });
      // the mane along the crest, falling to one side
      const crest = [0.02, 0.35, 0.68, 1].map((t) => onLoft(neck, nW, nT, nB, t, 0, 0, 0.92));
      P.push({ bone: 2, color: M2, geo: loft(crest, keys([[0, 0.03], [0.5, 0.036], [1, 0.03]]), keys([[0, 0.035], [0.4, 0.05], [1, 0.04]]), keys([[0, 0.02], [1, 0.02]]), { segs: 20, rs: 10, e: 2 }) });
      // and the hair falling over the right side of the neck
      const fall = [0.02, 0.35, 0.68, 1].map((t) => onLoft(neck, nW, nT, nB, t, 1, 0.62, 0.62));
      P.push({ bone: 2, color: M2, geo: loft(fall, keys([[0, 0.022], [1, 0.02]]), keys([[0, 0.07], [0.5, 0.08], [1, 0.05]]), keys([[0, 0.07], [0.5, 0.09], [1, 0.05]]), { segs: 20, rs: 10, e: 2 }) });
      // the head: round cheeks, a long straight face, a soft muzzle; ears pricked
      const hW = keys([[0, 0.05], [0.12, 0.085], [0.25, 0.098], [0.42, 0.075], [0.7, 0.055], [0.9, 0.062], [1, 0.035]].map(([t, v]) => [t, v * 1.15]));
      const hT = keys([[0, 0.05], [0.15, 0.07], [0.4, 0.05], [0.7, 0.045], [0.9, 0.05], [1, 0.03]].map(([t, v]) => [t, v * 1.15]));
      const hB = keys([[0, 0.06], [0.2, 0.125], [0.38, 0.095], [0.55, 0.064], [0.8, 0.058], [0.92, 0.066], [1, 0.035]].map(([t, v]) => [t, v * 1.15]));
      const head = loft([V3(0, 0.06, -0.05), V3(0, -0.08, 0.1), V3(0, -0.24, 0.26), V3(0, -0.34, 0.36)].map((p) => p.multiplyScalar(1.15)), hW, hT, hB, { segs: 26, rs: 16, e: 2.5 });
      P.push({ bone: 3, color: B, geo: head });
      for (const sx of [-1, 1]) {
        const eye = onLoft(head, hW, hT, hB, 0.24, sx, 0.88, 0.45), nos = onLoft(head, hW, hT, hB, 0.9, sx, 0.62, 0.5);
        P.push({ bone: 3, color: '#0c0806', geo: ell(0.02, 0.022, 0.026, eye.x, eye.y, eye.z) }, { bone: 3, color: B, geo: ell(0.024, 0.012, 0.034, eye.x, eye.y + 0.018, eye.z) },
          { bone: 3, color: '#1a1410', geo: ell(0.01, 0.022, 0.016, nos.x, nos.y, nos.z, 0.5, 0, -sx * 0.3) },
          { bone: 3, color: B, geo: cone(0.028, 0.12, sx * 0.05, 0.17, -0.08, -0.35, 0, -sx * 0.12, 0.75, 1) }, // pricked ears
          { bone: 3, color: c.muzzle, geo: ell(0.05, 0.045, 0.055, sx * 0.022, -0.38, 0.38) });
      }
      P.push({ bone: 3, color: M2, geo: ell(0.045, 0.09, 0.028, 0, 0.07, 0.03, 0.6) }); // forelock
      if (v.socks) P.push({ bone: 3, color: '#ece6dc', geo: loft([0.18, 0.45, 0.75, 0.9].map((t) => onLoft(head, hW, hT, hB, t, 0, 0, 0.93)), keys([[0, 0.022], [0.6, 0.014], [1, 0.02]]), keys([[0, 0.008], [1, 0.008]]), keys([[0, 0.008], [1, 0.008]]), { segs: 12, rs: 8 }) }); // a white blaze down the face
      // the tail: a short dock, then long hair, full and flowing
      P.push({ bone: 4, color: M2, geo: loft([V3(0, 0.02, 0.02), V3(0, 0.03, -0.12), V3(0, -0.22, -0.22), V3(0, -0.5, -0.23), V3(0, -0.72, -0.18)], keys([[0, 0.04], [0.3, 0.05], [0.7, 0.07], [1, 0.03]]), keys([[0, 0.04], [0.5, 0.05], [1, 0.02]]), keys([[0, 0.04], [0.5, 0.06], [1, 0.02]]), { segs: 18, rs: 12 }) });
      // legs: muscled forearm and gaskin, flat knees, clean cannons, a fetlock, a sloping pastern and a hoof
      for (let i = 0; i < 4; i++) {
        const hind = i > 1, hk = hind ? 0.1 : 0, sock = v.socks && (i === 1 || i === 2) ? '#ece6dc' : c.legs;
        P.push({ bone: 5 + i, color: B, geo: sweep([V3(0, 0.08, 0), V3(0, -0.22, hind ? -0.045 : 0.01), V3(0, -0.48, -hk)], (t) => (hind ? lerp(0.105, 0.042, Math.pow(t, 0.75)) : lerp(0.082, 0.04, Math.pow(t, 0.9))), 12) });
        P.push({ bone: 5 + i, color: hind ? B : c.legs, geo: ell(hind ? 0.04 : 0.042, 0.08, hind ? 0.052 : 0.044, 0, -0.475, -hk + (hind ? -0.01 : 0.005)) });
        if (hind) P.push({ bone: 5 + i, color: B, geo: ell(0.022, 0.04, 0.03, 0, -0.44, -hk - 0.05) }); // point of the hock
        P.push({ bone: 9 + i, color: c.legs, geo: sweep([V3(0, 0, 0), V3(0, -0.16, 0), V3(0, -0.31, 0.005)], (t) => lerp(0.034, 0.03, t), 10) });
        P.push({ bone: 9 + i, color: sock, geo: ell(0.038, 0.06, 0.042, 0, -0.32, 0.0) }); // fetlock
        P.push({ bone: 9 + i, color: sock, geo: sweep([V3(0, -0.32, 0.0), V3(0, -0.385, 0.03)], (t) => lerp(0.032, 0.036, t), 10) }); // pastern
        P.push({ bone: 9 + i, color: '#262019', geo: place(new THREE.CylinderGeometry(0.034, 0.047, 0.065, 14), 0, -0.422, 0.038, 0, 0.18, 0) }); // hoof
      }
    },
    colors: [{ body: '#cbc3b6', mane: '#ece6dc', legs: '#a8a096', muzzle: '#6a625c' }, { body: '#6e4128', mane: '#1e1814', legs: '#1e1814', muzzle: '#3a2a20' },
      { body: '#8c4e2a', mane: '#5e3018', legs: '#6e3c22', muzzle: '#4a3020' }, { body: '#24201c', mane: '#141210', legs: '#1a1714', muzzle: '#2e2824' }],
  },
  oryx: {
    bodyY: 0.82, hips: [[0.11, -0.16, 0.35], [-0.11, -0.16, 0.35], [0.11, -0.15, -0.37], [-0.11, -0.15, -0.37]], upLen: 0.32,
    neckAt: [0, 0.12, 0.48], headAt: [0, 0.32, 0.18], tailAt: [0, 0.08, -0.58], speed: 1.0, stride: 1.1, swing: 0.36, knee: 0.9, bob: 0.02,
    gait: [0.25, 0.75, 0, 0.5], neckRest: 0, neckGraze: 1.2, neckSit: 0, sitY: 0.82, sitUp: [0, 0, 0, 0], sitLo: [0, 0, 0, 0], mat: 'fur',
    build(c, P) {
      const B = c.body, D = c.dark;
      P.push({ bone: 1, color: B, geo: ell(0.19, 0.24, 0.46) }, { bone: 1, color: B, geo: ell(0.18, 0.24, 0.22, 0, 0.03, 0.36) }, { bone: 1, color: B, geo: ell(0.19, 0.23, 0.22, 0, 0.03, -0.38) },
        { bone: 1, color: c.flank, geo: ell(0.192, 0.06, 0.4, 0, -0.17, 0) });
      P.push({ bone: 2, color: B, geo: sweep([V3(0, 0, 0), V3(0, 0.16, 0.1), V3(0, 0.3, 0.16)], (t) => lerp(0.12, 0.08, t), 10) });
      P.push({ bone: 3, color: B, geo: ell(0.07, 0.08, 0.11) }, { bone: 3, color: D, geo: sweep([V3(0, 0, 0.03), V3(0, -0.09, 0.16), V3(0, -0.15, 0.24)], (t) => lerp(0.066, 0.045, t), 10) },
        { bone: 3, color: B, geo: ell(0.04, 0.03, 0.05, 0, -0.16, 0.25) },
        { bone: 3, color: '#2a2622', geo: sweep([V3(0.04, 0.07, -0.02), V3(0.05, 0.36, -0.2), V3(0.06, 0.62, -0.42)], (t) => lerp(0.017, 0.004, t), 6) },
        { bone: 3, color: '#2a2622', geo: sweep([V3(-0.04, 0.07, -0.02), V3(-0.05, 0.36, -0.2), V3(-0.06, 0.62, -0.42)], (t) => lerp(0.017, 0.004, t), 6) },
        { bone: 3, color: B, geo: ell(0.02, 0.06, 0.03, 0.07, 0.06, -0.04, 0, 0, -0.9) }, { bone: 3, color: B, geo: ell(0.02, 0.06, 0.03, -0.07, 0.06, -0.04, 0, 0, 0.9) });
      P.push({ bone: 4, color: B, geo: sweep([V3(0, 0, 0), V3(0, -0.15, -0.04), V3(0, -0.3, -0.03)], 0.02, 6) }, { bone: 4, color: D, geo: ell(0.03, 0.08, 0.03, 0, -0.33, -0.03) });
      for (let i = 0; i < 4; i++) {
        const hind = i > 1;
        P.push({ bone: 5 + i, color: B, geo: sweep([V3(0, 0.05, 0), V3(0, -0.16, hind ? -0.04 : 0.01), V3(0, -0.32, 0)], (t) => lerp(hind ? 0.075 : 0.06, 0.03, t), 8) });
        P.push({ bone: 9 + i, color: D, geo: sweep([V3(0, 0, 0), V3(0, -0.18, 0), V3(0, -0.32, 0.01)], (t) => lerp(0.026, 0.022, t), 8) });
        P.push({ bone: 9 + i, color: '#ece6da', geo: ell(0.026, 0.03, 0.028, 0, -0.27, 0.01) }, { bone: 9 + i, color: '#1e1a16', geo: ell(0.03, 0.025, 0.035, 0, -0.335, 0.015) });
      }
    },
    colors: [{ body: '#efe9df', dark: '#3a3028', flank: '#6a5848' }],
  },
  fox: {
    bodyY: 0.3, hips: [[0.06, -0.08, 0.2], [-0.06, -0.08, 0.2], [0.06, -0.08, -0.2], [-0.06, -0.08, -0.2]], upLen: 0.11,
    neckAt: [0, 0.06, 0.26], headAt: [0, 0.1, 0.1], tailAt: [0, 0.03, -0.28], speed: 1.1, stride: 0.55, swing: 0.5, knee: 0.9, bob: 0.012,
    gait: [0, 0.5, 0.5, 0], neckRest: 0, neckGraze: 0.6, neckSit: 0, sitY: 0.3, sitUp: [0, 0, 0, 0], sitLo: [0, 0, 0, 0], mat: 'fur',
    build(c, P) {
      const B = c.body;
      P.push({ bone: 1, color: B, geo: ell(0.1, 0.11, 0.27) }, { bone: 1, color: B, geo: ell(0.095, 0.105, 0.12, 0, 0.02, 0.21) }, { bone: 1, color: '#e8dccb', geo: ell(0.07, 0.05, 0.2, 0, -0.07, 0.04) });
      P.push({ bone: 2, color: B, geo: sweep([V3(0, 0, 0), V3(0, 0.05, 0.05), V3(0, 0.09, 0.08)], (t) => lerp(0.07, 0.055, t), 8) });
      P.push({ bone: 3, color: B, geo: ell(0.065, 0.06, 0.075) }, { bone: 3, color: B, geo: sweep([V3(0, -0.01, 0.04), V3(0, -0.025, 0.1), V3(0, -0.03, 0.16)], (t) => lerp(0.04, 0.014, t), 8) },
        { bone: 3, color: '#120c08', geo: ell(0.012, 0.01, 0.01, 0, -0.03, 0.165) },
        { bone: 3, color: B, geo: ell(0.03, 0.075, 0.012, 0.045, 0.08, -0.01, 0, 0, -0.3) }, { bone: 3, color: B, geo: ell(0.03, 0.075, 0.012, -0.045, 0.08, -0.01, 0, 0, 0.3) });
      P.push({ bone: 4, color: B, geo: sweep([V3(0, 0, 0), V3(0, -0.08, -0.15), V3(0, -0.14, -0.3)], (t) => 0.03 + 0.04 * Math.sin(Math.PI * t), 8) }, { bone: 4, color: '#f2ede4', geo: ell(0.03, 0.03, 0.05, 0, -0.145, -0.32) });
      for (let i = 0; i < 4; i++) {
        P.push({ bone: 5 + i, color: B, geo: sweep([V3(0, 0.03, 0), V3(0, -0.11, 0)], (t) => lerp(0.03, 0.02, t), 6) });
        P.push({ bone: 9 + i, color: '#3a2a20', geo: sweep([V3(0, 0, 0), V3(0, -0.11, 0.01)], 0.017, 6) });
      }
    },
    colors: [{ body: '#b9773f' }],
  },
};
function buildQuad(kind, rr, v = {}) {
  const S = QUADS[kind], c = S.colors[Math.floor(rr() * S.colors.length)];
  const bones = [];
  for (let i = 0; i < 13; i++) bones.push(new THREE.Bone());
  const [root, body, neck, head, tail] = bones;
  root.add(body); body.position.y = S.bodyY;
  body.add(neck); neck.position.set(...S.neckAt);
  neck.add(head); head.position.set(...S.headAt);
  body.add(tail); tail.position.set(...S.tailAt);
  for (let i = 0; i < 4; i++) { const up = bones[5 + i], lo = bones[9 + i]; body.add(up); up.position.set(...S.hips[i]); up.add(lo); lo.position.set(0, -S.upLen, i > 1 ? -(S.hock || 0) : 0); }
  const ci = S.colors.indexOf(c), key = `v7|${kind}|${ci}|${v.saddle ? 1 : 0}|${v.socks ? 1 : 0}|${v.k || 0}|${v.race ? 1 : 0}`, parts = [];
  if (!skinGeos[key]) S.build(c, parts, v);
  const mesh = rigidSkinned(bones, parts, LM[S.mat], true, key);
  mesh.scale.setScalar(LIFE_K * (v.scale || 1));
  return { mesh, kind, S, B: { body, neck, head, tail, up: bones.slice(5, 9), lo: bones.slice(9, 13) }, t: rr() * 50, seed: rr() * 10, ph: rr() * 6, sc: v.scale || 1 };
}
function gaitGeom(S) { // leg lengths, sweep angle and how far the body settles while walking
  const duty = S.duty || 0.6, L = S.hips.map((h) => S.bodyY + h[1]);
  const A = Math.asin(Math.min(0.7, (duty * S.stride) / (2 * L[0])));
  return { duty, L, A, drop: L[0] * (1 - Math.cos(A)) };
}
function legPose(S, G, i, u, out) {
  const L = G.L[i], a = S.upLen, b = Math.max(0.05, L - a), H = L - G.drop, A = G.A, d = G.duty;
  let th, len;
  if (u < d) { th = lerp(-A, A, u / d); len = H / Math.cos(th); } // planted: the hip passes over the hoof
  else { const t = (u - d) / (1 - d), e = 0.5 - 0.5 * Math.cos(Math.PI * t); th = lerp(A, -A, e); len = H / Math.cos(th) - S.knee * 0.3 * L * Math.sin(Math.PI * t); } // lifted and carried forward
  len = clamp(len, Math.abs(a - b) + 0.05 * L, L);
  const phi = Math.acos(clamp((len * len - a * a - b * b) / (2 * a * b), -1, 1)); // knee bend that gives that length
  const al = Math.atan2(b * Math.sin(phi), a + b * Math.cos(phi));
  if (i < 2) { out.up = th - al; out.lo = phi; } // a camel's or horse's knee folds the hoof back
  else { out.up = th + al; out.lo = -phi; } // the hock swings it forward
  return out;
}
const LEGO = { up: 0, lo: 0 };
function quadTo(a, mode) { // change what it's doing, easing over from how it stands now
  const B = a.B; a.mode = mode;
  a.was = film ? null : { y: B.body.position.y, n: B.neck.rotation.x, up: B.up.map((o) => o.rotation.x), lo: B.lo.map((o) => o.rotation.x), k: 0 };
}
function poseQuad(a, dt) {
  const { S, B } = a;
  a.t += dt;
  let bodyY = S.bodyY, neckX = S.neckRest, headX = 0, neckY = 0;
  const up = [0, 0, 0, 0], lo = [0, 0, 0, 0];
  let roll = 0, pitch = 0;
  if (a.mode === 'walk') {
    a.ph += (dt * Math.PI * 2 * (a.speed || 0) * (a.path ? a.slow ?? 1 : 1)) / (S.stride * (a.sc || 1)); // the path moves it speed × LIFE_K a second and a stride is stride × LIFE_K long, so the hooves don't skate
    const G = S.G || (S.G = gaitGeom(S)), c = a.ph / (Math.PI * 2);
    for (let i = 0; i < 4; i++) { legPose(S, G, i, frac(c + S.gait[i]), LEGO); up[i] = LEGO.up; lo[i] = LEGO.lo; }
    bodyY = S.bodyY - G.drop + S.bob * 0.5 * Math.cos(a.ph * 2); // up as the legs pass under, down as the hooves land
    roll = -(S.roll || 0) * Math.cos(a.ph - G.duty * Math.PI); // the weight goes over the side whose legs are down
    pitch = 0.012 * Math.sin(a.ph * 2);
    neckX = S.neckRest + (S.nod || 0.06) * Math.sin(a.ph * 2 + 0.6); // the head nods with each step
  } else if (a.mode === 'run') { // racing: a gallop, the back rocking once a stride, the neck stretched out and pumping
    const R = S.R || (S.R = { ...S, ...S.run, G: null });
    a.ph += (dt * Math.PI * 2 * (a.speed || 0)) / (R.stride * (a.sc || 1));
    const G = R.G || (R.G = gaitGeom(R)), c = a.ph / (Math.PI * 2);
    for (let i = 0; i < 4; i++) { legPose(R, G, i, frac(c + R.gait[i]), LEGO); up[i] = LEGO.up; lo[i] = LEGO.lo; }
    bodyY = S.bodyY - G.drop + R.bob * Math.cos(a.ph - 0.6);
    roll = R.roll * Math.sin(a.ph);
    pitch = 0.06 * Math.sin(a.ph + 0.8);
    neckX = S.neckRest + 0.32 + R.nod * Math.sin(a.ph + 1.2);
  } else if (a.mode === 'graze') {
    neckX = S.neckGraze + 0.06 * Math.sin(a.t * 0.7 + a.seed); headX = 0.25; neckY = 0.25 * sn(a.t * 0.15, a.seed);
  } else if (a.mode === 'sit') {
    bodyY = S.sitY; for (let i = 0; i < 4; i++) { up[i] = S.sitUp[i]; lo[i] = S.sitLo[i]; }
    neckX = S.neckSit + 0.04 * Math.sin(a.t * 0.5 + a.seed); neckY = 0.35 * sn(a.t * 0.1, a.seed);
  } else { // standing about: looking round now and then
    neckY = 0.4 * sn(a.t * 0.12, a.seed); neckX = S.neckRest + 0.08 * sn(a.t * 0.2, a.seed + 3);
  }
  B.body.position.y = bodyY; B.body.rotation.set(pitch, 0, roll);
  B.neck.rotation.set(neckX, neckY, 0);
  B.head.rotation.x = headX - neckX * 0.4;
  B.tail.rotation.set(0.1 + 0.05 * Math.sin(a.t * 1.1), 0, 0.22 * Math.sin(a.t * 1.6 + a.seed) * (0.5 + 0.5 * sn(a.t * 0.3, a.seed)));
  for (let i = 0; i < 4; i++) { B.up[i].rotation.x = up[i]; B.lo[i].rotation.x = lo[i]; }
  if (a.was) {
    const w = a.was, k = easeInOut(Math.min(1, (w.k += dt / 1.8)));
    B.body.position.y = lerp(w.y, B.body.position.y, k); B.neck.rotation.x = lerp(w.n, B.neck.rotation.x, k);
    for (let i = 0; i < 4; i++) { B.up[i].rotation.x = lerp(w.up[i], up[i], k); B.lo[i].rotation.x = lerp(w.lo[i], lo[i], k); }
    if (w.k >= 1) a.was = null;
  }
}

// ---- paths for things that walk: closed loops, walked at a steady pace
function loopPath(cs, cq, rs, rq, rr, wob = 0.18, n = 96) {
  const pts = [], ph = rr() * 6, ph2 = rr() * 6;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, w = 1 + wob * Math.sin(a * 3 + ph) + wob * 0.6 * Math.sin(a * 5 + ph2);
    pts.push([cs + Math.cos(a) * rs * w, cq + Math.sin(a) * rq * w]);
  }
  // step round the homes: any point on a pad (or too near one) is pushed out past its edge
  for (let pass = 0; pass < 3; pass++) for (const p of pts) for (const pd of PADS) {
    const ds = p[0] - pd.s, dq = p[1] - pd.q, d = Math.hypot(ds, dq), need = pd.r + 3.5;
    if (d < need) { const k = d > 0.01 ? need / d : 0; p[0] = pd.s + (d > 0.01 ? ds * k : need); p[1] = pd.q + dq * k; }
  }
  if (TRACK) for (const p of pts) { // and round the race track, not over its rails
    const tr = TRACK, v = clamp(p[1] - tr.q, -tr.Lh, tr.Lh), u = p[0] - tr.s, x = p[1] - tr.q - v, d = Math.hypot(u, x), need = tr.R + tr.Wh + 4;
    if (d < need) { const k = d > 0.01 ? need / d : 0; p[0] = tr.s + (d > 0.01 ? u * k : need); p[1] = tr.q + v + x * k; }
  }
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < n; i++) { // and smooth out the kinks that leaves
    const a = pts[(i + n - 1) % n], b = pts[i], c = pts[(i + 1) % n];
    const ms = (a[0] + c[0]) / 2, mq = (a[1] + c[1]) / 2;
    if (plotDist(ms, mq) > 3) { b[0] = (b[0] + ms) / 2; b[1] = (b[1] + mq) / 2; }
  }
  const len = [0];
  for (let i = 1; i <= n; i++) { const a = pts[i - 1], b = pts[i % n]; len.push(len[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
  return { pts, len, total: len[n] };
}
function pathAt(P, u, out) {
  u = ((u % P.total) + P.total) % P.total;
  let i = 1; while (P.len[i] < u) i++;
  const a = P.pts[i - 1], b = P.pts[i % P.pts.length], f = (u - P.len[i - 1]) / (P.len[i] - P.len[i - 1]);
  out.s = lerp(a[0], b[0], f); out.q = lerp(a[1], b[1], f); out.yaw = Math.atan2(b[0] - a[0], b[1] - a[1]);
  return out;
}

// ---- birds: a body and two wings on bones; small flocks low down, raptors soaring high
function buildBird(rr, raptor) {
  const bones = [new THREE.Bone(), new THREE.Bone(), new THREE.Bone()];
  bones[0].add(bones[1], bones[2]); bones[1].position.set(0.03, 0.01, 0.01); bones[2].position.set(-0.03, 0.01, 0.01);
  const c = raptor ? { b: '#5e4a36', w: '#4e3c2c', belly: '#c9b08a' } : { b: '#8a7a62', w: '#6e604c', belly: '#c8b89a' }, span = raptor ? 0.2 : 0.13;
  const P = [{ bone: 0, color: c.b, geo: ell(0.035, 0.03, 0.09) }, { bone: 0, color: c.belly, geo: ell(0.03, 0.022, 0.07, 0, -0.012, 0) }, { bone: 0, color: c.b, geo: ell(0.026, 0.025, 0.03, 0, 0.015, 0.09) },
    { bone: 0, color: '#3a3020', geo: ell(0.008, 0.008, 0.02, 0, 0.01, 0.12) }, { bone: 0, color: c.w, geo: ell(0.04, 0.005, 0.055, 0, 0, -0.11) },
    { bone: 1, color: c.w, geo: ell(span, 0.006, 0.05, span, 0, -0.01) }, { bone: 2, color: c.w, geo: ell(span, 0.006, 0.05, -span, 0, -0.01) }];
  if (raptor) { // broad wings with splayed primaries at the tips, a fanned tail: a falcon or an eagle overhead
    for (const [bn, sx] of [[1, 1], [2, -1]]) {
      P.push({ bone: bn, color: c.w, geo: ell(span * 0.7, 0.006, 0.07, sx * span * 0.75, 0, -0.02) });
      for (let f = 0; f < 5; f++) P.push({ bone: bn, color: '#2e241a', geo: ell(0.05, 0.004, 0.011, sx * (span * 1.9 + 0.02), 0, 0.02 - f * 0.022, 0, sx * (0.25 - f * 0.14), 0) });
    }
    P.push({ bone: 0, color: c.w, geo: ell(0.06, 0.004, 0.06, 0, 0, -0.15) });
  }
  const mesh = rigidSkinned(bones, P, LM.fur, true, raptor ? 'bird|r' : 'bird|s');
  mesh.castShadow = raptor;
  mesh.scale.setScalar(raptor ? 3.2 : 1.6);
  return { mesh, wl: bones[1], wr: bones[2], raptor, ph: rr() * 6, seed: rr() * 10 };
}

// ---- snakes: a skinned tube whose bones follow the trail the head leaves in the sand
function buildSnake(rr) {
  const N = 14, Lb = 0.9, rs = 8, segs = 48, bones = [], pos = [], col = [], si = [], sw = [], idx = [];
  for (let i = 0; i < N; i++) { const b = new THREE.Bone(); b.position.set(0, 0, (-i * Lb) / (N - 1)); bones.push(b); }
  const base = new THREE.Color('#c4a678'), dark = new THREE.Color('#8e7050'), belly = new THREE.Color('#e2d0aa');
  const rad = (t) => (t < 0.07 ? lerp(0.017, 0.026, t / 0.07) : t < 0.11 ? lerp(0.026, 0.017, (t - 0.07) / 0.04) : 0.017 + 0.012 * Math.sin(Math.PI * Math.min(1, (t - 0.11) / 0.6)) * (1 - smooth(0.6, 1, t)) + 0.003 * (1 - t));
  for (let i = 0; i <= segs; i++) {
    const t = i / segs, z = -t * Lb, r = Math.max(0.003, rad(t)), f = t * (N - 1), i0 = Math.min(N - 2, Math.floor(f)), w = f - i0;
    for (let j = 0; j < rs; j++) {
      const a = (j / rs) * Math.PI * 2, x = Math.cos(a) * r * 1.2, y = Math.sin(a) * r * 0.8 + r * 0.8;
      pos.push(x, y, z);
      const c = Math.sin(a) < -0.4 ? belly : (Math.sin(t * 70) * Math.cos(a * 2 + t * 9) > 0.35 && t > 0.1) ? dark : base; // blotches, not bands
      col.push(c.r, c.g, c.b); si.push(i0, i0 + 1, 0, 0); sw.push(1 - w, w, 0, 0);
    }
  }
  for (let i = 0; i < segs; i++) for (let j = 0; j < rs; j++) {
    const a = i * rs + j, b = i * rs + ((j + 1) % rs), c = (i + 1) * rs + j, d = (i + 1) * rs + ((j + 1) % rs);
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setIndex(idx); g.computeVertexNormals();
  const mesh = new THREE.SkinnedMesh(g, LM.scales);
  for (const b of bones) mesh.add(b);
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones));
  mesh.castShadow = true; mesh.frustumCulled = false;
  mesh.scale.setScalar(1); // its bones carry camp positions, so the mesh stays put
  return { mesh, bones, N, seg: Lb / (N - 1), Lb, trail: [], seed: rr() * 10, pause: 0, ph: 0 };
}
function buildLizard(rr) {
  // a spiny-tailed lizard: flat body, wedge head, legs splayed out to the sides, a long tapering tail
  const c = '#a8935e', d = '#8a7448', parts = [ell(0.042, 0.018, 0.09), ell(0.026, 0.016, 0.042, 0, 0.004, 0.105), ell(0.014, 0.01, 0.03, 0, 0.0, 0.14),
    sweep([V3(0, 0, -0.07), V3(0.01, 0, -0.2), V3(0, 0, -0.34)], (t) => lerp(0.028, 0.004, t), 6)];
  for (const [sx, sz] of [[1, 0.05], [-1, 0.05], [1, -0.055], [-1, -0.055]]) {
    const fw = sz > 0 ? 1 : -1;
    parts.push(sweep([V3(sx * 0.03, 0, sz), V3(sx * 0.065, 0.004, sz + fw * 0.008), V3(sx * 0.078, -0.016, sz + fw * 0.03)], 0.007, 5));
    parts.push(ell(0.012, 0.004, 0.014, sx * 0.08, -0.018, sz + fw * 0.036));
  }
  const geos = parts.map((p, i) => { const g = p.index ? p.toNonIndexed() : p; for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k); const cc = new THREE.Color(i === 3 ? d : c), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let j = 0; j < n; j++) { a[j * 3] = cc.r; a[j * 3 + 1] = cc.g; a[j * 3 + 2] = cc.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; });
  const mesh = new THREE.Mesh(mergeGeometries(geos, false), LM.scales);
  mesh.castShadow = true; mesh.scale.setScalar(1.3);
  return { mesh, t: rr() * 5, seed: rr() * 10, dart: null };
}

// ---- plants: dry shrubs and grass tufts, instanced over the sand
function colored(g, color) {
  g = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
function shrubGeo(rr) {
  const parts = [];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + rr() * 0.5, lean = 0.35 + rr() * 0.5, len = 0.35 + rr() * 0.35;
    const tip = V3(Math.sin(a) * Math.sin(lean) * len, Math.cos(lean) * len, Math.cos(a) * Math.sin(lean) * len);
    parts.push(colored(sweep([V3(0, 0, 0), tip.clone().multiplyScalar(0.5).add(V3(0, 0.04, 0)), tip], (t) => lerp(0.012, 0.004, t), 4, false), '#6b5540'));
    const lc = ['#7d7a4a', '#8a8450', '#6e6c42'][i % 3];
    parts.push(colored(place(new THREE.IcosahedronGeometry(1, 0), tip.x, tip.y, tip.z, rr() * 3, rr() * 3, 0, 0.09 + rr() * 0.06, 0.07 + rr() * 0.04, 0.09 + rr() * 0.06), lc));
  }
  parts.push(colored(place(new THREE.IcosahedronGeometry(1, 1), 0, 0.12, 0, 0, 0, 0, 0.22, 0.14, 0.22), '#76724a'));
  return mergeGeometries(parts, false);
}
// Desert plants, drawn from life. Their stems are crossed ribbons; normals bend out from the plant's
// middle, so each lights as one airy mass. Real Arabian sands flora:
//   arta (Calligonum comosum): a loose tangle of thin, jointed green stems on grey wood, 1-2 m
//   rimth (Haloxylon salicornicum): a low, dense cushion of yellow-green twigs
//   dead bushes: grey, leafless skeletons, common everywhere out there
//   thmam (Panicum turgidum): stiff blue-green grass in dense tussocks, straw-coloured at the tips
function twigGeo(rr, o) {
  const P = [], N = [], C = [], cen = V3(0, o.h * 0.45, 0), up = V3(0, 1, 0), tmp = V3(0, 0, 0);
  const cS = new THREE.Color(o.stem), cT = new THREE.Color(o.tip), cW = new THREE.Color(o.whip || o.tip);
  const nrm = (v) => { tmp.copy(v).sub(cen); tmp.y *= 0.6; return tmp.normalize().lerp(up, 0.45).normalize(); };
  const ribbon = (a, b, w0, w1, c0, c1) => {
    const d = b.clone().sub(a).normalize();
    const p1 = Math.abs(d.y) > 0.95 ? V3(1, 0, 0) : d.clone().cross(up).normalize(), p2 = d.clone().cross(p1).normalize();
    for (const px of [p1, p2]) {
      const q = [a.clone().addScaledVector(px, -w0), a.clone().addScaledVector(px, w0), b.clone().addScaledVector(px, w1), b.clone().addScaledVector(px, -w1)];
      const cc = [c0, c0, c1, c1];
      for (const k of [0, 1, 2, 0, 2, 3]) { P.push(q[k].x, q[k].y, q[k].z); const n = nrm(q[k]); N.push(n.x, n.y, n.z); C.push(cc[k].r, cc[k].g, cc[k].b); }
    }
  };
  const bend = (dir, amt) => {
    const ax = V3(rr() - 0.5, rr() - 0.5, rr() - 0.5).cross(dir).normalize();
    return dir.clone().applyAxisAngle(ax, amt).normalize();
  };
  const grow = (a, dir, len, w, lvl) => {
    const b = a.clone().addScaledVector(dir, len);
    const t0 = lvl / (o.depth + 1), t1 = (lvl + 1) / (o.depth + 1);
    ribbon(a, b, w, w * 0.75, cS.clone().lerp(cT, t0 * t0), cS.clone().lerp(cT, t1 * t1));
    if (lvl < o.depth) {
      const kids = o.kids + (rr() < 0.4 ? 1 : 0);
      for (let i = 0; i < kids; i++) {
        const nd = bend(dir, o.spread * (0.6 + rr() * 0.7)); nd.y -= o.droop * lvl; nd.normalize();
        grow(b, nd, len * o.lenK * (0.8 + rr() * 0.4), w * 0.72, lvl + 1);
      }
    } else for (let i = 0; i < o.whips; i++) { // the green, jointed tips: long, whippy, nodding over
      const nd = bend(dir, o.spread * (0.4 + rr() * 0.9)), l = o.whipLen * (0.7 + rr() * 0.6);
      const m = b.clone().addScaledVector(nd, l * 0.5); nd.y -= 0.35 + rr() * 0.3; nd.normalize();
      const e = m.clone().addScaledVector(nd, l * 0.5);
      const cw = cW.clone().multiplyScalar(0.85 + rr() * 0.3);
      ribbon(b, m, w * 0.6, w * 0.45, cT, cw); ribbon(m, e, w * 0.45, w * 0.2, cw, cw);
    }
  };
  for (let i = 0; i < o.stems; i++) {
    const az = (i / o.stems) * Math.PI * 2 + rr() * 0.8, lean = o.lean[0] + rr() * (o.lean[1] - o.lean[0]);
    const dir = V3(Math.sin(az) * Math.sin(lean), Math.cos(lean), Math.cos(az) * Math.sin(lean));
    grow(V3(Math.sin(az) * 0.02, -0.02, Math.cos(az) * 0.02), dir, o.len * (0.75 + rr() * 0.5), o.w, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  return g;
}
const artaGeo = (rr) => twigGeo(rr, { h: 0.75, stems: 8, depth: 2, kids: 2, len: 0.2, lenK: 0.8, w: 0.012, lean: [0.2, 0.8], spread: 0.55, droop: 0.12, whips: 5, whipLen: 0.3, stem: '#6c5f50', tip: '#858a55', whip: '#9ba367' });
const rimthGeo = (rr) => twigGeo(rr, { h: 0.35, stems: 11, depth: 1, kids: 3, len: 0.13, lenK: 0.75, w: 0.01, lean: [0.65, 1.2], spread: 0.6, droop: 0.15, whips: 3, whipLen: 0.12, stem: '#7a6e5c', tip: '#a3a057', whip: '#b8b264' });
const deadGeo = (rr) => twigGeo(rr, { h: 0.6, stems: 5, depth: 3, kids: 2, len: 0.17, lenK: 0.78, w: 0.011, lean: [0.3, 0.9], spread: 0.6, droop: 0.08, whips: 0, whipLen: 0, stem: '#6e665c', tip: '#9a9286' });
function tussockGeo(rr, dry) {
  const pos = [], col = [], nrm = [];
  const cB = new THREE.Color(dry ? '#8f7c58' : '#69704c'), cM = new THREE.Color(dry ? '#bba776' : '#8f9a6a'), cT = new THREE.Color(dry ? '#e2d2a2' : '#d3c48e');
  const n = dry ? 34 : 46;
  for (let i = 0; i < n; i++) {
    const a = rr() * Math.PI * 2, r0 = Math.sqrt(rr()) * 0.07, lean = 0.08 + Math.pow(rr(), 1.5) * 0.75, h = (0.38 + rr() * 0.32) * (dry ? 0.85 : 1), w = 0.01;
    const dx = Math.sin(a), dz = Math.cos(a), bx = dx * r0, bz = dz * r0;
    const mx = bx + dx * Math.sin(lean) * h * 0.5, my = Math.cos(lean) * h * 0.5, mz = bz + dz * Math.sin(lean) * h * 0.5;
    const l2 = lean + 0.25 + rr() * 0.35; // stiff stems arc outward toward the tip
    const tx = mx + dx * Math.sin(l2) * h * 0.5, ty = my + Math.cos(l2) * h * 0.5, tz = mz + dz * Math.sin(l2) * h * 0.5;
    const px = -dz * w, pz = dx * w, c2 = cM.clone().multiplyScalar(0.88 + rr() * 0.24);
    const quad = [[bx + px, 0, bz + pz, cB], [bx - px, 0, bz - pz, cB], [mx - px * 0.7, my, mz - pz * 0.7, c2], [mx + px * 0.7, my, mz + pz * 0.7, c2]];
    const tri = [[mx + px * 0.7, my, mz + pz * 0.7, c2], [mx - px * 0.7, my, mz - pz * 0.7, c2], [tx, ty, tz, cT]];
    for (const k of [0, 1, 2, 0, 2, 3]) { const v = quad[k]; pos.push(v[0], v[1], v[2]); col.push(v[3].r, v[3].g, v[3].b); }
    for (const v of tri) { pos.push(v[0], v[1], v[2]); col.push(v[3].r, v[3].g, v[3].b); }
    for (let k = 0; k < 9; k++) { const nn = V3(dx * 0.6, 1, dz * 0.6).normalize(); nrm.push(nn.x, nn.y, nn.z); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}
// The ghaf (Prosopis cineraria), the UAE's national tree: grey bark, a dense rounded crown of fine
// leaves weeping almost to the sand. It stands alone on the flats between the dunes.
function ghafParts(rr, x, y, z, sc, bark, leaf) {
  const H = (3.0 + rr() * 1.2) * sc, R = (2.1 + rr() * 0.9) * sc, nT = 1 + Math.floor(rr() * 3);
  const crown = V3(x, y + H * 0.62, z);
  for (let t = 0; t < nT; t++) { // often several trunks from one root, twisting apart
    const a = rr() * Math.PI * 2, b0 = V3(x + Math.cos(a) * 0.12 * sc, y - 0.2, z + Math.sin(a) * 0.12 * sc);
    const mid = V3(x + Math.cos(a) * 0.5 * sc, y + H * 0.35, z + Math.sin(a) * 0.5 * sc);
    bark.push(segment(b0, mid, (0.16 - t * 0.03) * sc, 0.11 * sc, 7));
    for (let k = 0; k < 3; k++) {
      const a2 = a + (k - 1) * 1.1 + (rr() - 0.5) * 0.5, tip = V3(mid.x + Math.cos(a2) * R * 0.6, y + H * (0.7 + rr() * 0.15), mid.z + Math.sin(a2) * R * 0.6);
      bark.push(segment(mid, tip, 0.09 * sc, 0.04 * sc, 6));
    }
  }
  const P = [], N = [], C = [], UV = [], m = new THREE.Matrix4(), e = new THREE.Euler(), v = V3(0, 0, 0), n = V3(0, 0, 0);
  const corners = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]], uvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
  for (let i = 0; i < 240; i++) {
    const a = rr() * Math.PI * 2, d = Math.pow(rr(), 0.6), u = d * d * d;
    const px = crown.x + Math.cos(a) * d * R, pz = crown.z + Math.sin(a) * d * R;
    const py = crown.y + (1 - d * d) * H * 0.32 - u * H * 0.5 + (rr() - 0.5) * 0.35 * sc; // a dome whose rim weeps down
    const size = (0.6 + rr() * 0.45) * sc, shade = 0.5 + 0.5 * clamp((py - (y + H * 0.15)) / (H * 0.85), 0, 1);
    m.makeRotationFromEuler(e.set(-0.4 + rr() * 0.8 + u * 1.1, rr() * Math.PI * 2, 0, 'YXZ')); // rim cards hang
    const vs = corners.map(([cu, cw]) => { v.set(cu * size, 0, cw * size * (1 + u * 0.8)).applyMatrix4(m); return [px + v.x, py + v.y, pz + v.z]; });
    const ns = vs.map(([qx, qy, qz]) => { n.set((qx - crown.x) / R, 0.7 + (qy - crown.y) / H, (qz - crown.z) / R).normalize(); return [n.x, n.y, n.z]; });
    for (const tri of [[0, 1, 2], [0, 2, 3], [2, 1, 0], [3, 2, 0]]) for (const k of tri) { P.push(...vs[k]); N.push(...ns[k]); UV.push(...uvs[k]); C.push(shade * 1.3, shade * 1.34, shade * 1.12); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  leaf.push(g);
}
function nebkhaGeo() { // unit mound: a dome round the plant, a long low tail downwind (+x)
  const seg = 6, pos = [], idx = [];
  for (let r = 0; r <= seg; r++) for (let a = 0; a < 28; a++) {
    const t = r / seg, ang = (a / 28) * Math.PI * 2, cx = Math.cos(ang), cz = Math.sin(ang);
    const tail = cx > 0 ? 1 + 1.8 * cx * cx : 1;
    const x = cx * t * tail, z = cz * t * (cx > 0 ? 1 - 0.35 * cx : 1);
    const h = Math.pow(1 - t * t, 1.6) * (cx > 0 ? 1 - 0.25 * cx * t : 1);
    pos.push(x, h, z);
  }
  for (let r = 0; r < seg; r++) for (let a = 0; a < 28; a++) {
    const i0 = r * 28 + a, i1 = r * 28 + (a + 1) % 28, i2 = i0 + 28, i3 = i1 + 28;
    idx.push(i0, i1, i2, i1, i3, i2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx); geo.computeVertexNormals();
  geo.setAttribute('aTone', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3).fill(0.5), 1));
  return geo;
}
function grassGeo(rr) {
  const pos = [], col = [], c1 = new THREE.Color('#c9b27a'), c2 = new THREE.Color('#9a8a58');
  for (let i = 0; i < 16; i++) {
    const a = rr() * Math.PI * 2, lean = 0.15 + rr() * 0.6, h = 0.3 + rr() * 0.3, w = 0.012;
    const dx = Math.sin(a), dz = Math.cos(a), tx = dx * Math.sin(lean) * h, ty = Math.cos(lean) * h, tz = dz * Math.sin(lean) * h;
    const px = -dz * w, pz = dx * w;
    pos.push(px, 0, pz, -px, 0, -pz, tx, ty, tz);
    for (let k = 0; k < 2; k++) col.push(c2.r, c2.g, c2.b);
    col.push(c1.r, c1.g, c1.b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

// ---- the wind: one gust value drives everything that moves with it
const GUST = { value: 0.5 };
let windGust = 0.5;
const SWAY = {
  hem: 'transformed.z += (1.0 - uv.y) * (0.025 + 0.05 * uGust) * sin(uWT * 5.0 + position.x * 2.3 + position.z * 1.7);',
  flag: 'transformed.z += uv.x * (0.04 + 0.08 * uGust) * sin(uWT * 7.0 - uv.x * 6.0 + position.y * 3.0);',
  frond: 'transformed += vec3(0.8, 0.15, 0.5) * uv.y * uv.y * (0.05 + 0.12 * uGust) * (sin(uWT * 1.7 + position.x * 0.4 + position.z * 0.3) + 0.4 * sin(uWT * 3.1 + position.y * 2.0));',
  leaf: 'transformed.x += (0.02 + 0.05 * uGust) * sin(uWT * 1.9 + position.x * 0.7 + position.z * 0.5);',
  grass: 'vec3 bd = vec3(1.0, 0.0, 0.25); vec2 ip = vec2(0.0);\n#ifdef USE_INSTANCING\nmat3 swIm = mat3(instanceMatrix); bd = transpose(swIm) * bd / dot(swIm[0], swIm[0]); ip = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);\n#endif\nfloat gw = max(position.y, 0.0); transformed += bd * gw * gw * (0.35 + 0.9 * uGust) * (0.7 + 0.3 * sin(uWT * 2.6 + ip.x * 0.35 + ip.y * 0.2));',
  shrub: 'vec3 bd = vec3(1.0, 0.0, 0.25); vec2 ip = vec2(0.0);\n#ifdef USE_INSTANCING\nmat3 swIm = mat3(instanceMatrix); bd = transpose(swIm) * bd / dot(swIm[0], swIm[0]); ip = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);\n#endif\nfloat gw = max(position.y, 0.0); transformed += bd * gw * gw * (0.06 + 0.2 * uGust) * (0.7 + 0.3 * sin(uWT * 2.1 + ip.x * 0.35 + ip.y * 0.2));',
};
function windSway(m, kind) {
  if (!m || m.userData.windy) return;
  m.userData.windy = true;
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    if (prev) prev.call(m, sh, r);
    sh.uniforms.uWT = U.uTime; sh.uniforms.uGust = GUST;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWT;\nuniform float uGust;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + SWAY[kind]);
  };
  const pk = m.customProgramCacheKey.bind(m);
  m.customProgramCacheKey = () => pk() + '|sway-' + kind;
  m.needsUpdate = true;
}

// Sand blowing low over the ground (streaks along the wind) and a little dust higher up, in a box
// round wherever you look; it fades out close to the camera and far off.
const DUST_R = 45, DUST_G = 33;
let dust = null;
const DUST_VS = /* glsl */ `
attribute float aSize; attribute float aAlpha; attribute float aStreak;
uniform float uPix; uniform float uOpacity; uniform float uAspect; uniform vec3 uDir;
varying float vA; varying float vS; varying vec2 vDir;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  vec4 p2 = projectionMatrix * (modelViewMatrix * vec4(position + uDir * 0.5, 1.0));
  vec2 d = p2.xy / p2.w - gl_Position.xy / gl_Position.w; d.x *= uAspect;
  vDir = normalize(d + vec2(1e-5, 0.0));
  gl_PointSize = clamp(aSize * uPix / -mv.z, 0.0, 90.0);
  vA = aAlpha * uOpacity * smoothstep(1.5, 5.0, -mv.z) * (1.0 - smoothstep(38.0, 55.0, -mv.z));
  vS = aStreak;
}`;
const DUST_FS = /* glsl */ `
uniform vec3 uColor;
varying float vA; varying float vS; varying vec2 vDir;
void main() {
  vec2 c = gl_PointCoord - 0.5; c.y = -c.y;
  vec2 r = vec2(dot(c, vDir), dot(c, vec2(-vDir.y, vDir.x)));
  float streak = exp(-(r.x * r.x * 5.0 + r.y * r.y * 520.0));
  float puff = exp(-dot(c, c) * 9.0);
  float a = mix(puff, streak, vS) * vA;
  if (a < 0.003) discard;
  gl_FragColor = vec4(uColor, a);
}`;
function buildDust() {
  const N = 2400, pos = new Float32Array(N * 3), size = new Float32Array(N), alpha = new Float32Array(N), streak = new Float32Array(N);
  const D = { n: N, x: new Float32Array(N), z: new Float32Array(N), h: new Float32Array(N), sp: new Float32Array(N), cx: 1e9, cz: 1e9, grid: new Float32Array(DUST_G * DUST_G) };
  for (let i = 0; i < N; i++) {
    const low = i < N * 0.8;
    D.x[i] = (Math.random() - 0.5) * 2 * DUST_R; D.z[i] = (Math.random() - 0.5) * 2 * DUST_R;
    D.h[i] = low ? Math.pow(Math.random(), 2.2) * 0.3 + 0.01 : 0.4 + Math.pow(Math.random(), 1.6) * 5;
    D.sp[i] = (low ? 1 : 0.6) * (0.7 + 0.6 * Math.random());
    size[i] = low ? 0.3 + Math.random() * 0.45 : 1.6 + Math.random() * 2; alpha[i] = low ? 0.1 + Math.random() * 0.16 : 0.035 + Math.random() * 0.035; streak[i] = low ? 1 : 0;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  g.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
  g.setAttribute('aStreak', new THREE.BufferAttribute(streak, 1));
  const m = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color() }, uOpacity: { value: 1 }, uPix: { value: 600 }, uAspect: { value: 1 }, uDir: { value: new THREE.Vector3(1, 0, 0.25) } },
    vertexShader: DUST_VS, fragmentShader: DUST_FS, transparent: true, depthWrite: false,
  });
  D.points = new THREE.Points(g, m);
  D.points.frustumCulled = false; D.points.renderOrder = 2;
  return D;
}
const tmpL = new THREE.Vector3(), sandC = new THREE.Color();
function dustGround(D, x, z) {
  const f = (v, c) => clamp(((v - c + DUST_R + 6) / (2 * DUST_R + 12)) * (DUST_G - 1), 0, DUST_G - 1.001);
  const gx = f(x, D.cx), gz = f(z, D.cz), i = Math.floor(gx), j = Math.floor(gz), u = gx - i, v = gz - j, G = D.grid;
  return lerp(lerp(G[j * DUST_G + i], G[j * DUST_G + i + 1], u), lerp(G[(j + 1) * DUST_G + i], G[(j + 1) * DUST_G + i + 1], u), v);
}
function updateDust(dt) {
  const D = dust; if (!D || !campGroup) return;
  campGroup.worldToLocal(tmpL.copy(controls.target));
  if (Math.hypot(tmpL.x - D.cx, tmpL.z - D.cz) > 10 || D.place !== placeKey) {
    D.cx = tmpL.x; D.cz = tmpL.z; D.place = placeKey;
    for (let j = 0; j < DUST_G; j++) for (let i = 0; i < DUST_G; i++) D.grid[j * DUST_G + i] = groundAt(D.cx - DUST_R - 6 + (i / (DUST_G - 1)) * (2 * DUST_R + 12), D.cz - DUST_R - 6 + (j / (DUST_G - 1)) * (2 * DUST_R + 12));
  }
  const pos = D.points.geometry.attributes.position.array, w = 3.2 + 4.5 * windGust;
  for (let i = 0; i < D.n; i++) {
    let x = D.x[i] + w * D.sp[i] * dt, z = D.z[i] + w * 0.25 * D.sp[i] * dt + 0.3 * Math.sin(T * 1.3 + i) * dt;
    x = D.cx + ((((x - D.cx + DUST_R) % (2 * DUST_R)) + 2 * DUST_R) % (2 * DUST_R)) - DUST_R;
    z = D.cz + ((((z - D.cz + DUST_R) % (2 * DUST_R)) + 2 * DUST_R) % (2 * DUST_R)) - DUST_R;
    D.x[i] = x; D.z[i] = z;
    const lowBob = D.h[i] < 0.35 ? 0.04 * Math.sin(T * 6 + i * 1.7) : 0.3 * Math.sin(T * 0.5 + i);
    pos[i * 3] = x; pos[i * 3 + 1] = dustGround(D, x, z) + D.h[i] + lowBob; pos[i * 3 + 2] = z;
  }
  D.points.geometry.attributes.position.needsUpdate = true;
  const m = D.points.material.uniforms, night = U.uNight.value;
  m.uOpacity.value = (0.2 + 0.8 * windGust) * (1 - WX.fx.wet) * (1 - 0.8 * WX.fx.fog) * (1 - 0.75 * night) * (PL.ground === 'wadi' ? 0.55 : 1);
  sandC.set(PL.sand[1]).multiplyScalar(lerp(lerp(0.16, 1.05, smooth(-4, 5, Math.asin(clamp(sunDir.y, -1, 1)) / D2R)), 0.05, night)); // airborne sand has only the light that falls on it: it dims as the sun goes, not after
  m.uColor.value.copy(sandC);
  m.uPix.value = (renderer.domElement.height / 2) / Math.tan((camera.fov * Math.PI) / 360);
  m.uAspect.value = camera.aspect;
}
// Woodsmoke from the campfires: soft puffs that rise, spread and lean off downwind, one draw for all
// of them. Grey-blue by day; by night barely there, warmed from below by the embers.
const SMOKE_PER = 16;
let smoke = null;
function buildSmoke() {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(3 * SMOKE_PER * 64), 3));
  geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(new Float32Array(SMOKE_PER * 64).map((_, i) => (i % SMOKE_PER) / SMOKE_PER + Math.random() * 0.04), 1));
  geo.setDrawRange(0, 0);
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTime: U.uTime, uNight: U.uNight, uGust: GUST, uCol: { value: new THREE.Color() }, uPix: { value: 600 }, uWind: { value: new THREE.Vector2(CW, SW) } },
    vertexShader: `
      attribute float aSeed; uniform float uTime, uGust, uPix; uniform vec2 uWind;
      varying float vLife, vAlpha, vSeed;
      void main() {
        float life = fract(uTime * 0.085 + aSeed); vLife = life; vSeed = aSeed;
        vec3 p = position;
        p.y += 0.12 + life * 2.4;
        p.xz += uWind * (life * life * (1.4 + 2.2 * uGust)) + vec2(sin(aSeed * 47.0 + uTime * 0.6), cos(aSeed * 31.0 + uTime * 0.45)) * 0.18 * life;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float size = 0.14 + life * 1.25;
        gl_PointSize = clamp(size * uPix / -mv.z, 0.0, 512.0);
        vAlpha = smoothstep(0.0, 0.1, life) * (1.0 - smoothstep(0.45, 1.0, life)) * (1.0 - smoothstep(60.0, 150.0, -mv.z));
      }`,
    fragmentShader: `
      uniform vec3 uCol; uniform float uNight; uniform float uTime;
      varying float vLife, vAlpha, vSeed;
      float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        vec2 c = gl_PointCoord - 0.5; float r = length(c) * 2.0;
        float n = vn(c * 4.0 + vSeed * 19.0 + uTime * 0.15) * 0.6 + vn(c * 9.0 - vSeed * 7.0) * 0.4;
        float a = vAlpha * smoothstep(1.0, 0.15, r + (n - 0.5) * 0.5) * 0.2;
        if (a < 0.003) discard;
        vec3 col = mix(uCol, vec3(0.9, 0.42, 0.16) * 0.55, uNight * (1.0 - smoothstep(0.0, 0.22, vLife)));
        gl_FragColor = vec4(col, a);
      }`,
  });
  smoke = new THREE.Points(geo, m);
  smoke.frustumCulled = false; smoke.renderOrder = 3;
  scene.add(smoke);
}
const SM_A = new THREE.Color('#b9b3ab'), SM_B = new THREE.Color('#26231f'), SM_V = new THREE.Vector3();
function gatherSmoke() { // where the fires are now: homes come and go as the colony changes
  if (!smoke) return;
  const pos = smoke.geometry.attributes.position.array, cap = pos.length / (3 * SMOKE_PER);
  let n = 0;
  for (const h of [...homes, { g: wellGroup }]) {
    if (n >= cap) break;
    h.g?.traverse?.((o) => {
      if (n >= cap || !o.userData?.fire) return;
      o.localToWorld(SM_V.fromArray(o.userData.fire));
      for (let i = 0; i < SMOKE_PER; i++) SM_V.toArray(pos, (n * SMOKE_PER + i) * 3);
      n++;
    });
  }
  smoke.geometry.attributes.position.needsUpdate = true;
  smoke.geometry.setDrawRange(0, n * SMOKE_PER);
}
function updateSmoke() {
  if (!smoke) return;
  const u = smoke.material.uniforms;
  u.uCol.value.copy(SM_A).lerp(SM_B, U.uNight.value);
  u.uPix.value = (renderer.domElement.height / 2) / Math.tan((camera.fov * Math.PI) / 360);
}
// Dust devils: a spinning, rising column far out on the flats, now and then, by day
function buildDevil() {
  const N = 320, pos = new Float32Array(N * 3), size = new Float32Array(N), alpha = new Float32Array(N), streak = new Float32Array(N);
  const D = { n: N, a: new Float32Array(N), h: new Float32Array(N), r: new Float32Array(N), life: -10, s: 0, q: 0, vs: 0, vq: 0 };
  for (let i = 0; i < N; i++) { D.a[i] = Math.random() * 6.28; D.h[i] = Math.random() * 16; D.r[i] = Math.random(); size[i] = 2.5 + Math.random() * 3; alpha[i] = 0.05 + Math.random() * 0.05; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('aSize', new THREE.BufferAttribute(size, 1)); g.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1)); g.setAttribute('aStreak', new THREE.BufferAttribute(streak, 1));
  const m = dust.points.material.clone();
  m.vertexShader = DUST_VS.replace('(1.0 - smoothstep(38.0, 55.0, -mv.z))', '(1.0 - smoothstep(380.0, 520.0, -mv.z))');
  D.points = new THREE.Points(g, m); D.points.frustumCulled = false; D.points.visible = false;
  return D;
}
function updateDevil(D, dt) {
  D.life -= dt;
  const night = U.uNight.value;
  if (D.life < -18 - Math.random() * 30 && night < 0.3) { // a new one somewhere out on the flats
    const a = Math.random() * Math.PI * 2, d = 110 + Math.random() * 150;
    campGroup.worldToLocal(tmpL.copy(controls.target));
    D.s = tmpL.x + Math.cos(a) * d; D.q = tmpL.z + Math.sin(a) * d; D.life = D.dur = 22 + Math.random() * 18; D.vs = 2 + Math.random() * 2; D.vq = (Math.random() - 0.5) * 2;
  }
  D.points.visible = D.life > 0 && night < 0.5;
  if (!D.points.visible) return;
  D.s += D.vs * dt; D.q += D.vq * dt;
  const y0 = groundAt(D.s, D.q), pos = D.points.geometry.attributes.position.array, fade = smooth(0, 4, D.life) * smooth(0, 4, D.dur - D.life);
  D.points.material.uniforms.uOpacity.value = fade * (1 - night);
  D.points.material.uniforms.uColor.value.copy(dust.points.material.uniforms.uColor.value);
  D.points.material.uniforms.uPix.value = dust.points.material.uniforms.uPix.value;
  for (let i = 0; i < D.n; i++) {
    D.h[i] += dt * (1.5 + 2.5 * D.r[i]); if (D.h[i] > 18) D.h[i] = 0;
    const h = D.h[i], R = 0.5 + h * 0.22 + D.r[i] * 0.8;
    D.a[i] += dt * (5 - h * 0.18);
    pos[i * 3] = D.s + Math.cos(D.a[i]) * R + Math.sin(h * 0.3 + T) * h * 0.05; pos[i * 3 + 1] = y0 + h; pos[i * 3 + 2] = D.q + Math.sin(D.a[i]) * R;
  }
  D.points.geometry.attributes.position.needsUpdate = true;
}
// The wind's sound: filtered noise that swells with the gusts
let windGain = null, windFilter = null, windAudioT = 0;
function startWindAudio() {
  if (!actx || windGain) return;
  const len = actx.sampleRate * 4, buf = actx.createBuffer(1, len, actx.sampleRate), d = buf.getChannelData(0);
  let b = 0;
  for (let i = 0; i < len; i++) { b = 0.985 * b + 0.015 * (Math.random() * 2 - 1); d[i] = b * 6; }
  const src = actx.createBufferSource(); src.buffer = buf; src.loop = true;
  windFilter = actx.createBiquadFilter(); windFilter.type = 'bandpass'; windFilter.frequency.value = 450; windFilter.Q.value = 0.5;
  windGain = actx.createGain(); windGain.gain.value = 0;
  src.connect(windFilter).connect(windGain).connect(actx.destination);
  src.start();
}

// ---- everything alive in one place, made the first time the place is visited
// Sand blowing off the dune crests: when the wind gusts, a thin veil of sand streams off each crest and out
// over its slip face, lit gold when you look toward the sun. The crests are found once per place from the
// ground itself: near ones from the heightfield, the mega-dunes far out from the dune function.
const DRIFT_VS = /* glsl */ `
attribute float aSeed; attribute float aDrop; attribute float aScale;
uniform float uTime; uniform float uGust; uniform float uPix; uniform float uAspect; uniform float uOpacity; uniform vec3 uSunDir;
varying float vA; varying vec2 vDir; varying float vGlow; varying float vEl;
void main() {
  float es = fract(sin(dot(position.xz, vec2(12.9898, 78.233))) * 43758.5453); // this crest's own gusts
  float life = fract(uTime * 0.3 / sqrt(aScale) + aSeed);
  float r1 = fract(aSeed * 91.7), r2 = fract(aSeed * 37.3), r3 = fract(aSeed * 13.1);
  float gust = clamp(uGust + 0.45 * sin(uTime * 0.23 + es * 40.0) + 0.2 * sin(uTime * 1.1 + es * 17.0), 0.0, 1.6);
  float gate = smoothstep(0.45, 1.05, gust);
  float travel = (4.5 + 8.5 * gust) * aScale * life;
  vec3 p = position;
  p.x += travel; // camp-local +x is downwind
  p.z += (r1 - 0.5) * aScale * 7.5 + (r3 - 0.5) * travel * 0.4 + travel * 0.12;
  p.y += aScale * (0.06 + (0.2 + 0.75 * r2 * r2) * sin(min(life * 1.5, 1.0) * 1.5708)) - min(travel * 0.1, aDrop * 0.6);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  vec4 mw = modelViewMatrix * vec4(p + vec3(0.5, 0.0, 0.06), 1.0);
  vec3 dv = mw.xyz - mv.xyz;
  vEl = length(dv.xy) / max(length(dv), 1e-4); // 1 side-on, 0 when the wind blows straight at the camera
  vec4 p2 = projectionMatrix * mw;
  vec2 d = p2.xy / p2.w - gl_Position.xy / gl_Position.w; d.x *= uAspect;
  vDir = normalize(d + vec2(1e-5, 0.0));
  gl_PointSize = clamp((1.0 + 3.0 * life) * aScale * mix(1.25, 1.0, vEl) * uPix / -mv.z, 0.0, 180.0);
  float fade = smoothstep(0.0, 0.12, life) * (1.0 - smoothstep(0.45, 1.0, life));
  vA = uOpacity * gate * fade * (0.6 + 0.4 * r2) * smoothstep(4.0, 14.0, -mv.z) * (1.0 - smoothstep(900.0, 1500.0, -mv.z));
  vec3 wp = (modelMatrix * vec4(p, 1.0)).xyz;
  vGlow = pow(max(dot(normalize(wp - cameraPosition), uSunDir), 0.0), 5.0);
}`;
const DRIFT_FS = /* glsl */ `
uniform vec3 uColor; uniform float uNight;
varying float vA; varying vec2 vDir; varying float vGlow; varying float vEl;
void main() {
  vec2 c = gl_PointCoord - 0.5; c.y = -c.y;
  vec2 r = vec2(dot(c, vDir), dot(c, vec2(-vDir.y, vDir.x)));
  float g = vGlow * (1.0 - uNight), el = vEl * vEl;
  float a = exp(-(r.x * r.x * 14.0 + r.y * r.y * mix(14.0, 150.0, el))) * vA * (0.75 + 0.9 * g) * mix(0.35, 1.0, el); // a long thin streak side-on; end-on, a soft haze
  if (a < 0.002) discard;
  gl_FragColor = vec4(uColor * (1.0 + 2.4 * g), a);
}`;
function findCrests() {
  const raw = U.uHeightTex.value.image.data, N = HF_N, H = new Float32Array(N * N), F = THREE.DataUtils.fromHalfFloat;
  for (let i = 0; i < N * N; i++) H[i] = F(raw[i]);
  const hf = (x, z) => {
    const gx = ((x + HF_HALF) / (2 * HF_HALF)) * N - 0.5, gz = ((z + HF_HALF) / (2 * HF_HALF)) * N - 0.5;
    if (gx < 0 || gz < 0 || gx >= N - 1 || gz >= N - 1) return NaN;
    const i = gx | 0, j = gz | 0, u = gx - i, v = gz - j, o = j * N + i;
    return lerp(lerp(H[o], H[o + 1], u), lerp(H[o + N], H[o + N + 1], u), v);
  };
  const V = VILLAGE, cs = (V.s0 + V.s1) / 2, cq = (V.q0 + V.q1) / 2;
  const inSea = (s, q) => !!PL.sea && q < seaCoast(s) + 8 && q > seaFar(s) - 8;
  const wx = (s, q) => s * CW - q * SW, wz = (s, q) => s * SW + q * CW; // camp-local to world
  const scan = (st, half, get, dropMin, riseMin, keep) => { // a crest: highest along the wind, a gentle rise before it, a steep drop after
    const n = Math.round((2 * half) / st) + 1, G = new Float32Array(n * n), out = [];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) G[j * n + i] = get(-half + i * st, -half + j * st);
    for (let j = 0; j < n; j++) for (let i = 2; i < n - 2; i++) {
      const o = j * n + i, h = G[o];
      if (!(h - G[o + 2] > dropMin && h - G[o - 2] > riseMin && h >= G[o - 1] && h >= G[o + 1])) continue;
      const s = -half + i * st, q = -half + j * st;
      if (!keep(s, q)) continue;
      out.push([s, q, h, h - G[o + 2], (h - G[o + 2]) * (1.2 - 0.6 * smooth(60, 420, Math.hypot(s - cs, q - cq)))]);
    }
    return out;
  };
  const pick = (c, gap, cap) => { // the strongest crests first, spread out along the crest lines
    c.sort((a, b) => b[4] - a[4]);
    const out = [];
    for (const e of c) {
      if (out.length >= cap) break;
      if (!out.some((o) => (o[0] - e[0]) ** 2 + (o[1] - e[1]) ** 2 < gap * gap)) out.push(e);
    }
    return out;
  };
  const near = scan(2.5, 370, (s, q) => hf(wx(s, q), wz(s, q)), 1.0, 0.12, (s, q) => plotDist(s, q) > 18 && !nearTrack(s, q, 6) && !inSea(s, q) && !(PL.pool && poolDist(s, q, PL.pool) < 2) && rockAt(s, q) < 0.25);
  const far = scan(14, 1008, (s, q) => { const x = wx(s, q), z = wz(s, q); return Math.max(Math.abs(x), Math.abs(z)) < HF_HALF - 30 ? NaN : duneHeight(x, z); }, 6, 1, (s, q) => !inSea(s, q) && rockAt(s, q) < 0.25);
  return { near: pick(near, 7, 320), far: pick(far, 26, 150) };
}
function buildDrift(g) {
  const C = findCrests(), em = [...C.near.map((c) => [c[0], c[1], c[2], c[3], 1, 30]), ...C.far.map((c) => [c[0], c[1], c[2], c[3], 3.4, 20])];
  let n = 0;
  for (const e of em) n += e[5];
  const pos = new Float32Array(n * 3), seed = new Float32Array(n), drop = new Float32Array(n), scale = new Float32Array(n);
  let k = 0;
  for (const [s, q, y, d, sc, per] of em) {
    const es = sc * (0.8 + Math.random() * 0.4);
    for (let j = 0; j < per; j++, k++) { pos[k * 3] = s; pos[k * 3 + 1] = y + 0.05; pos[k * 3 + 2] = q; seed[k] = (j + Math.random() * 0.85) / per; drop[k] = d; scale[k] = es; }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  geo.setAttribute('aDrop', new THREE.BufferAttribute(drop, 1));
  geo.setAttribute('aScale', new THREE.BufferAttribute(scale, 1));
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uGust: GUST, uSunDir: U.uSunDir, uNight: U.uNight, uPix: { value: 600 }, uAspect: { value: 1 }, uOpacity: { value: 0.12 }, uColor: { value: new THREE.Color() } },
    vertexShader: DRIFT_VS, fragmentShader: DRIFT_FS, transparent: true, depthWrite: false,
  });
  const pts = new THREE.Points(geo, m);
  pts.frustumCulled = false; pts.renderOrder = 2;
  pts.userData.crests = [C.near.length, C.far.length];
  g.add(pts);
  return pts;
}
function updateDrift(P) {
  const m = P.material.uniforms, night = U.uNight.value;
  m.uOpacity.value = 0.065 * (1 - 0.85 * night);
  m.uColor.value.copy(sandC); // the dust's sand colour, darkened for the night
  m.uPix.value = (renderer.domElement.height / 2) / Math.tan((camera.fov * Math.PI) / 360);
  m.uAspect.value = camera.aspect;
}

// ---- the race track's furniture: white rails both sides, the finish line, a grandstand and timing tower
let TM = null;
function trackMaterials() {
  if (TM) return TM;
  TM = {
    rail: mat({ color: '#f1f1ec', roughness: 0.38, metalness: 0.4 }),
    paint: mat({ color: '#f5f5f2', roughness: 0.22, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.06 }), // a white 4x4's paint
    glass: mat({ color: '#141b20', roughness: 0.06, metalness: 0.5 }),
    tyre: mat({ color: '#151515', roughness: 0.85 }, false),
    plaster: mat({ color: '#e6dccb', roughness: 0.9 }, false),
    seat: mat({ color: '#7a1f2b', roughness: 0.6 }, false),
    canopy: mat({ color: '#f7f5ef', roughness: 0.55, side: THREE.DoubleSide }, false),
    steel: mat({ color: '#9aa0a4', roughness: 0.45, metalness: 0.6 }, false),
    black: mat({ color: '#141414', roughness: 0.6 }, false),
    white: mat({ color: '#f4f4f0', roughness: 0.5 }, false),
    line: new THREE.MeshStandardMaterial({ color: '#f6f4ee', roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  };
  return TM;
}
function buildTrackScenery(tr, g) {
  const M = trackMaterials(), rails = [], wh = [], bk = [];
  for (const r of [tr.R + tr.Wh + 0.3, tr.R - tr.Wh - 0.3]) {
    const ring = stadium(tr.s, tr.q, tr.Lh, r, 1.5);
    for (const y of [0.55, 0.92]) {
      const curve = new THREE.CatmullRomCurve3(ring.map(([s, q]) => new THREE.Vector3(s, groundAt(s, q) + y, q)), true, 'catmullrom', 0.5);
      rails.push(new THREE.TubeGeometry(curve, ring.length * 2, y > 0.6 ? 0.035 : 0.025, 6, true));
    }
    for (const [s, q] of stadium(tr.s, tr.q, tr.Lh, r, 3)) rails.push(place(new THREE.CylinderGeometry(0.03, 0.035, 0.95, 6), s, groundAt(s, q) + 0.47, q));
  }
  g.add(meshOf(merged(rails), M.rail));
  // the finish: a white line across the sand, a post at each rail with a chequered board on top
  const hs = tr.home, sH = tr.s + hs * tr.R;
  const stripe = new THREE.Mesh(new THREE.PlaneGeometry(tr.Wh * 2, 0.16), M.line);
  stripe.rotation.x = -Math.PI / 2; stripe.position.set(sH, groundAt(sH, tr.q) + 0.02, tr.q); stripe.receiveShadow = true;
  g.add(stripe);
  for (const side of [-1, 1]) {
    const s = sH + side * (tr.Wh + 0.3), y0 = groundAt(s, tr.q);
    wh.push(place(new THREE.CylinderGeometry(0.05, 0.06, 3.2, 8), s, y0 + 1.6, tr.q));
    for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) ((i + j) % 2 ? bk : wh).push(place(new THREE.BoxGeometry(0.04, 0.2, 0.2), s, y0 + 2.7 + j * 0.2, tr.q - 0.5 + i * 0.2 + 0.1));
  }
  g.add(meshOf(merged(wh), M.white), meshOf(merged(bk), M.black));
  // the grandstand: stepped tiers with a red seat along each, a back wall, a cantilevered white canopy
  const len = 26, qc = tr.q - hs * 3, front = sH + hs * (tr.Wh + 3.6), yb = groundAt(front, qc), at = (d) => front + hs * d;
  const plaster = [], seats = [], canopy = [], steel = [], glass = [];
  for (let k = 0; k < 5; k++) {
    const h = 0.42 * (k + 1);
    plaster.push(place(new THREE.BoxGeometry(1.0, h + 1, len), at(k + 0.5), yb + h / 2 - 0.5, qc));
    seats.push(place(new THREE.BoxGeometry(0.42, 0.14, len - 0.6), at(k + 0.32), yb + h + 0.07, qc));
  }
  plaster.push(place(new THREE.BoxGeometry(0.3, 5.6, len), at(5.15), yb + 2.3, qc));
  canopy.push(place(new THREE.BoxGeometry(6.4, 0.12, len + 1), at(2.5), yb + 4.75, qc, 0, 0, -hs * 0.07));
  seats.push(place(new THREE.BoxGeometry(0.14, 0.45, len + 1), at(-0.62), yb + 4.92, qc)); // a red fascia along its front edge
  for (let i = 0; i <= 4; i++) steel.push(place(new THREE.CylinderGeometry(0.09, 0.09, 4.6, 8), at(4.9), yb + 2.3, qc - len / 2 + (i * len) / 4));
  // and the timing tower at the end of the stand, its glass box over the line
  const tq = qc - hs * (len / 2 + 1.8);
  plaster.push(place(new THREE.BoxGeometry(2.2, 6.6, 2.2), at(2.2), yb + 2.8, tq));
  glass.push(place(new THREE.BoxGeometry(2.36, 1.0, 2.36), at(2.2), yb + 5.7, tq));
  canopy.push(place(new THREE.BoxGeometry(2.8, 0.16, 2.8), at(2.2), yb + 6.3, tq));
  g.add(meshOf(merged(plaster), M.plaster), meshOf(merged(seats), M.seat), meshOf(merged(canopy), M.canopy), meshOf(merged(steel), M.steel), meshOf(merged(glass), M.glass));
}
// The owners' white 4x4s, driving the road inside the rails beside their camels, steering the robot
// jockeys by radio, as they do at every real race.
let SUV_GEO = null;
function buildSUV() {
  const M = trackMaterials();
  if (!SUV_GEO) {
    const W = 1.5, L = 3.75, b = (w, h, d, x, y, z, rx = 0) => place(new THREE.BoxGeometry(w, h, d), x, y, z, 0, rx);
    const taper = (geo, kx, dzF, dzB) => { // pull the top of a box in: the cab's tumblehome and its raked windscreen
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) { p.setX(i, p.getX(i) * kx); p.setZ(i, p.getZ(i) + (p.getZ(i) > 0 ? -dzF : dzB)); }
      geo.computeVertexNormals();
      return geo;
    };
    const paint = [b(W, 0.62, L, 0, 0.68, 0), b(W * 0.82, 0.07, 1.92, 0, 1.615, -0.39), b(W * 0.9, 0.1, 1.0, 0, 1.0, 1.3, 0.08), b(W * 0.93, 0.5, 0.11, 0, 1.28, -0.4), b(W * 0.9, 0.5, 0.14, 0, 1.28, -1.24)];
    const glass = [place(taper(new THREE.BoxGeometry(W * 0.92, 0.58, L * 0.6), 0.88, 0.34, 0.04), 0, 1.3, -0.25)];
    const dark = [b(W * 1.02, 0.2, L * 1.02, 0, 0.42, 0), b(W * 0.7, 0.2, 0.05, 0, 0.8, L / 2 + 0.01)];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) dark.push(place(new THREE.CylinderGeometry(0.37, 0.37, 0.3, 14), sx * (W / 2 - 0.08), 0.37, sz * 1.18, 0, 0, Math.PI / 2));
    dark.push(place(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 14), 0, 0.9, -L / 2 - 0.13, 0, Math.PI / 2)); // the spare wheel on the tailgate
    const lamps = [], tail = [];
    for (const sx of [-1, 1]) { lamps.push(b(0.32, 0.12, 0.05, sx * 0.52, 0.84, L / 2 + 0.01)); tail.push(b(0.1, 0.3, 0.04, sx * 0.7, 0.85, -L / 2 - 0.01)); }
    SUV_GEO = { paint: merged(paint), glass: merged(glass), dark: merged(dark), lamps: merged(lamps), tail: merged(tail) };
  }
  const g = new THREE.Group();
  g.add(meshOf(SUV_GEO.paint, M.paint), meshOf(SUV_GEO.glass, M.glass), meshOf(SUV_GEO.dark, M.tyre), meshOf(SUV_GEO.lamps, M.white, false), meshOf(SUV_GEO.tail, M.seat, false));
  return { g, yaw: 0 };
}
let WHIP_GEO = null;
function buildRace(rr, g) {
  const tr = TRACK, M = trackMaterials(), R = { group: new THREE.Group(), camels: [], cars: [], speed: 9 };
  buildTrackScenery(tr, g);
  R.P = pathOfPts(stadium(tr.s, tr.q, tr.Lh, tr.R, 1.2));
  R.CP = pathOfPts(stadium(tr.s, tr.q, tr.Lh, tr.R - tr.Wh - 4.3, 1.0));
  const lanes = [-3, -2, -1, 0, 1, 2, 3].sort(() => rr() - 0.5), tmp = { s: 0, q: 0, yaw: 0 };
  for (let i = 0; i < 7; i++) {
    const a = buildQuad('camel', rr, { race: true, k: i, scale: 0.95 });
    a.mode = 'run'; a.u = -i * 2.4 - rr() * 1.5; a.lane = lanes[i] * 1.05; a.v = a.speed = R.speed;
    pathAt(R.P, a.u, tmp); a.yaw = tmp.yaw; a.s = tmp.s; a.q = tmp.q;
    const whip = new THREE.Mesh(WHIP_GEO || (WHIP_GEO = new THREE.CylinderGeometry(0.004, 0.008, 0.46, 4).translate(0, -0.23, 0)), M.black);
    whip.position.set(0.075, 0.62, -0.445); a.B.body.add(whip); a.whip = whip;
    R.group.add(a.mesh); R.camels.push(a);
  }
  for (let i = 0; i < 3; i++) { const c = buildSUV(); c.lag = 1 + i * 8 + rr() * 2; R.group.add(c.g); R.cars.push(c); } // spaced along the road behind the pack
  R.dust = buildRaceDust(); R.group.add(R.dust.points);
  g.add(R.group);
  return R;
}
// the sand their feet throw up: puffs that hang, spread and drift off on the wind
function buildRaceDust() {
  const N = 480, geo = new THREE.BufferGeometry();
  const D = { n: N, i: 0, x: new Float32Array(N), y: new Float32Array(N), z: new Float32Array(N), y0: new Float32Array(N), vx: new Float32Array(N), vy: new Float32Array(N), vz: new Float32Array(N), age: new Float32Array(N).fill(99), life: new Float32Array(N).fill(1) };
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(N), 1).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(N), 1).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aStreak', new THREE.BufferAttribute(new Float32Array(N), 1));
  const m = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color() }, uOpacity: { value: 1 }, uPix: { value: 600 }, uAspect: { value: 1 }, uDir: { value: new THREE.Vector3(1, 0, 0) } },
    vertexShader: DUST_VS.replace('smoothstep(1.5, 5.0, -mv.z)', 'smoothstep(0.8, 3.0, -mv.z)').replace('smoothstep(38.0, 55.0, -mv.z)', 'smoothstep(260.0, 420.0, -mv.z)').replace('90.0', '200.0'),
    fragmentShader: DUST_FS, transparent: true, depthWrite: false,
  });
  D.points = new THREE.Points(geo, m);
  D.points.frustumCulled = false; D.points.renderOrder = 2;
  return D;
}
function raceKick(D, a, dt) {
  a.kick = (a.kick || 0) + dt * 18 * (a.v / 9);
  while (a.kick >= 1) {
    a.kick -= 1;
    const i = D.i; D.i = (D.i + 1) % D.n;
    const fs = Math.sin(a.yaw), fq = Math.cos(a.yaw), lat = (Math.random() - 0.5) * 0.7, sp = 1.2 + Math.random() * 1.8;
    D.x[i] = a.s - fs * 0.55 + fq * lat; D.z[i] = a.q - fq * 0.55 - fs * lat; D.y[i] = D.y0[i] = a.mesh.position.y + 0.08;
    D.vx[i] = -fs * sp + (Math.random() - 0.5) * 0.8; D.vz[i] = -fq * sp + (Math.random() - 0.5) * 0.8; D.vy[i] = 0.5 + Math.random();
    D.age[i] = 0; D.life[i] = 1.1 + Math.random() * 0.9;
  }
}
function updateRaceDust(D, dt) {
  const G = D.points.geometry.attributes, pos = G.position.array, sz = G.aSize.array, al = G.aAlpha.array, wind = 1 + 2 * windGust, drag = Math.exp(-dt * 1.6);
  for (let i = 0; i < D.n; i++) {
    if (D.age[i] > D.life[i]) { al[i] = 0; continue; }
    D.age[i] += dt;
    const t = Math.min(1, D.age[i] / D.life[i]);
    D.vx[i] = D.vx[i] * drag + wind * 0.8 * dt; D.vz[i] *= drag; D.vy[i] = D.vy[i] * drag - 0.5 * dt;
    D.x[i] += D.vx[i] * dt; D.y[i] = Math.max(D.y0[i], D.y[i] + D.vy[i] * dt); D.z[i] += D.vz[i] * dt;
    pos[i * 3] = D.x[i]; pos[i * 3 + 1] = D.y[i]; pos[i * 3 + 2] = D.z[i];
    sz[i] = 0.35 + 2.6 * t; al[i] = 0.2 * Math.pow(1 - t, 1.3) * Math.min(1, t * 12);
  }
  G.position.needsUpdate = G.aSize.needsUpdate = G.aAlpha.needsUpdate = true;
  const m = D.points.material.uniforms;
  m.uColor.value.copy(sandC); m.uOpacity.value = 1 - 0.7 * U.uNight.value;
  m.uPix.value = (renderer.domElement.height / 2) / Math.tan((camera.fov * Math.PI) / 360);
  m.uAspect.value = camera.aspect;
}
// By day the camels are out training: a pack at full gallop, each one's pace wandering so places change,
// a soft pull keeping the pack together so nobody gets lapped. At night the track is empty.
const raceTmp = { s: 0, q: 0, yaw: 0 };
function updateRace(R, dt) {
  const on = U.uNight.value < 0.45;
  R.group.visible = on;
  if (!on) return;
  let mean = 0;
  for (const a of R.camels) mean += a.u;
  mean /= R.camels.length;
  const near = Math.hypot(TRACK.s - camL.x, TRACK.q - camL.z) < 320;
  const slow = wxPace(R, dt * 0.6, WX.fx.rain > 0.35 || Math.max(WX.fx.storm, film ? 0 : WX.near) > 0.45 ? 0 : 1), gait = slow > 0.45 ? 'run' : slow > 0.04 ? 'walk' : 'stand'; // the race is called off till it passes
  for (const a of R.camels) {
    if (a.mode !== gait) quadTo(a, gait);
    const want = slow * R.speed * (1 + 0.07 * sn(T * 0.08, a.seed) + 0.03 * sn(T * 0.37, a.seed + 5)) + 0.06 * (mean - a.u) * slow;
    a.v += (want - a.v) * Math.min(1, dt * (slow < 1 ? 2.5 : 0.7)); if (!slow) a.v = 0;
    a.speed = a.v; a.u += a.v * LIFE_K * dt;
    pathAt(R.P, a.u, raceTmp);
    const lane = a.lane + 0.45 * sn(T * 0.05, a.seed + 9);
    a.s = raceTmp.s + Math.cos(raceTmp.yaw) * lane; a.q = raceTmp.q - Math.sin(raceTmp.yaw) * lane;
    let dy = raceTmp.yaw - a.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); a.yaw += dy * Math.min(1, dt * 6);
    a.mesh.position.set(a.s, groundAt(a.s, a.q), a.q); a.mesh.rotation.y = a.yaw;
    if (near) { poseQuad(a, dt); a.whip.rotation.set(-0.5 + 1.2 * slow * Math.max(0, Math.sin(T * 5.5 + a.seed * 3)), 0, 0.35); }
    raceKick(R.dust, a, dt);
  }
  for (const c of R.cars) {
    pathAt(R.CP, (mean / R.P.total) * R.CP.total - c.lag, raceTmp);
    let dy = raceTmp.yaw - c.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); c.yaw += dy * Math.min(1, dt * 5);
    c.g.position.set(raceTmp.s, groundAt(raceTmp.s, raceTmp.q), raceTmp.q); c.g.rotation.y = c.yaw;
  }
  updateRaceDust(R.dust, dt);
}
function lifeSpot(rr, near, minD, maxD, cs, cq) { // somewhere open, low and not on anyone's pad
  for (let t = 0; t < 60; t++) {
    const a = rr() * Math.PI * 2, d = lerp(minD, maxD, Math.sqrt(rr())), s = cs + Math.cos(a) * d, q = cq + Math.sin(a) * d;
    if (plotDist(s, q) < near) continue;
    if (nearTrack(s, q, Math.min(near, 8))) continue;
    if (PL.sea && q < seaCoast(s) + 6) continue;
    if (PL.pool && poolDist(s, q, PL.pool) < 1.6) continue;
    if (Math.abs(groundAt(s, q)) > 3.5) continue;
    return [s, q];
  }
  return null;
}
function buildLife(k) {
  initLifeMaterials();
  windSway(HM.valance, 'hem'); windSway(HM.curtain, 'hem'); windSway(HM.flag, 'flag'); windSway(HM.frond, 'frond');
  if (typeof PM !== 'undefined' && PM) { windSway(PM.leaf, 'leaf'); windSway(PM.reed, 'leaf'); }
  const rr = prng(hashStr('life:' + k) % 100003), g = new THREE.Group();
  const L = { group: g, quads: [], birds: [], snakes: [], lizards: [], devil: null };
  const V = VILLAGE, cs = (V.s0 + V.s1) / 2, cq = (V.q0 + V.q1) / 2, rad = Math.max(V.s1 - V.s0, V.q1 - V.q0) / 2;
  const addQuad = (kind, s, q, yaw, mode, v = {}) => {
    const a = buildQuad(kind, rr, v);
    a.mode = mode; a.s = s; a.q = q; a.yaw = yaw;
    a.mesh.position.set(s, groundAt(s, q), q); a.mesh.rotation.y = yaw;
    g.add(a.mesh); L.quads.push(a); poseQuad(a, 0);
    return a;
  };
  // by the homes: camels couched or standing beside a tent, now and then a horse tied up, saddled
  for (const h of homes) {
    const side = rr() < 0.5 ? -1 : 1, cr = Math.cos(h.rot), sr = Math.sin(h.rot);
    const toCamp = (lx, lz) => [h.cx + lx * cr + lz * sr, h.cz - lx * sr + lz * cr];
    if (rr() < 0.55) {
      const n = rr() < 0.35 ? 2 : 1;
      for (let j = 0; j < n; j++) {
        const [s, q] = toCamp(side * (h.w / 2 + 2.8 + j * 2.6), -h.dep * 0.25 + (rr() - 0.5) * 2.5);
        addQuad('camel', s, q, h.rot + (rr() - 0.5) * 2.4, rr() < 0.7 ? 'sit' : 'stand', { saddle: rr() < 0.3, k: Math.floor(rr() * 3) });
      }
    }
    if (rr() < 0.3) { const [s, q] = toCamp(-side * (h.w / 2 + 2.4), (rr() - 0.3) * 2); addQuad('horse', s, q, h.rot + side * 1.4 + (rr() - 0.5) * 0.6, 'stand', { saddle: true, socks: rr() < 0.4 }); }
  }
  // out in the open: small herds of camels resting and grazing, horses grazing
  for (let gI = 0; gI < 3; gI++) {
    const c = lifeSpot(rr, 8, rad * 0.6, rad + 60, cs, cq); if (!c) continue;
    const n = 2 + Math.floor(rr() * 4);
    for (let j = 0; j < n; j++) { const s = c[0] + (rr() - 0.5) * 14, q = c[1] + (rr() - 0.5) * 14; if (plotDist(s, q) < 5 || nearTrack(s, q, 3)) continue; addQuad('camel', s, q, rr() * 6.28, ['sit', 'stand', 'graze', 'sit'][Math.floor(rr() * 4)]); }
  }
  for (let j = 0; j < 3; j++) { const c = lifeSpot(rr, 8, rad * 0.4, rad + 40, cs, cq); if (c) addQuad('horse', c[0], c[1], rr() * 6.28, rr() < 0.6 ? 'graze' : 'stand', { socks: rr() < 0.4 }); }
  // on the move: two camel caravans round the camp, a horse on its own, oryx far out, a fox at night
  const walkers = (kind, n, P, speed, gap, v = {}) => {
    const u0 = rr() * P.total;
    for (let j = 0; j < n; j++) { const a = addQuad(kind, 0, 0, 0, 'walk', v); a.path = P; a.u = u0 - j * gap; a.speed = speed; }
  };
  walkers('camel', 3 + Math.floor(rr() * 2), loopPath(cs, cq, (V.s1 - V.s0) / 2 + 28, (V.q1 - V.q0) / 2 + 22, rr), 1.0, 4.2, { saddle: true, k: Math.floor(rr() * 3) });
  walkers('camel', 2 + Math.floor(rr() * 2), loopPath(cs + (rr() - 0.5) * 40, cq + (rr() - 0.5) * 30, (V.s1 - V.s0) / 2 + 60, (V.q1 - V.q0) / 2 + 45, rr), 0.9, 4.2);
  walkers('horse', 1, loopPath(cs, cq, (V.s1 - V.s0) / 2 + 12, (V.q1 - V.q0) / 2 + 40, rr, 0.25), 1.2, 0, { socks: true });
  if (PL.ground !== 'wadi' || rr() < 0.5) {
    const c = lifeSpot(rr, 30, rad + 60, rad + 160, cs, cq);
    if (c) {
      for (let j = 0; j < 6; j++) addQuad('oryx', c[0] + (rr() - 0.5) * 22, c[1] + (rr() - 0.5) * 22, rr() * 6.28, rr() < 0.6 ? 'graze' : 'stand');
      walkers('oryx', 2, loopPath(c[0], c[1], 18, 14, rr), 0.7, 3);
    }
  }
  { const a = addQuad('fox', 0, 0, 0, 'walk'); a.path = loopPath(cs, cq, (V.s1 - V.s0) / 2 + 6, (V.q1 - V.q0) / 2 + 8, rr, 0.3); a.u = rr() * a.path.total; a.speed = 1.6; a.night = true; }
  // birds: two small flocks, two raptors soaring high (three over the mountains)
  for (let f = 0; f < 2; f++) {
    const centre = [cs + (rr() - 0.5) * rad, cq + (rr() - 0.5) * rad], R = 30 + rr() * 40, H = 7 + rr() * 8, spd = 0.2 + rr() * 0.12;
    for (let j = 0; j < 7; j++) { const b = buildBird(rr, false); Object.assign(b, { centre, R, H, spd, off: [(rr() - 0.5) * 6, (rr() - 0.5) * 3, (rr() - 0.5) * 6], dir: f ? 1 : -1 }); g.add(b.mesh); L.birds.push(b); }
  }
  for (let j = 0; j < (PL.ground === 'wadi' ? 3 : 2); j++) {
    const b = buildBird(rr, true);
    Object.assign(b, { centre: [cs + (rr() - 0.5) * rad * 1.5, cq + (rr() - 0.5) * rad * 1.5], R: 40 + rr() * 50, H: 35 + rr() * 35, spd: 0.07 + rr() * 0.05, off: [0, 0, 0], dir: rr() < 0.5 ? 1 : -1 });
    g.add(b.mesh); L.birds.push(b);
  }
  // snakes and lizards, about the edges of the camp
  for (let j = 0; j < 5; j++) {
    const c = lifeSpot(rr, 3, 8, rad + 20, cs, cq); if (!c) continue;
    const sn2 = buildSnake(rr); sn2.home = c; sn2.s = c[0]; sn2.q = c[1]; sn2.yaw = rr() * 6.28;
    const y = groundAt(c[0], c[1]);
    for (let i = 0; i < 40; i++) sn2.trail.push({ s: c[0] - Math.sin(sn2.yaw) * i * 0.03, q: c[1] - Math.cos(sn2.yaw) * i * 0.03, y });
    g.add(sn2.mesh); L.snakes.push(sn2);
  }
  for (let j = 0; j < 7; j++) {
    const c = lifeSpot(rr, 3, 6, rad + 15, cs, cq); if (!c) continue;
    const lz = buildLizard(rr); lz.home = c; lz.s = c[0]; lz.q = c[1]; lz.yaw = rr() * 6.28;
    g.add(lz.mesh); L.lizards.push(lz);
  }
  // shrubs and grass over the sand, thinner in the Empty Quarter, thickest in the wadi's bed
  const dens = { empty: 0.45, liwa: 1, khor: 0.8, wadi: 1.3, rum: 0.55 }[k] ?? 1, RR = 330;
  const scatter = (geo, m, n, sMin, sMax, keepLow) => {
    const im = new THREE.InstancedMesh(geo, m, n), M4 = new THREE.Matrix4(), Q4 = new THREE.Quaternion(), S4 = new THREE.Vector3(), P4 = new THREE.Vector3();
    let i = 0; const spots = [];
    for (let t = 0; t < n * 6 && i < n; t++) {
      const a = rr() * Math.PI * 2, d = RR * Math.pow(rr(), 0.75), s = cs + Math.cos(a) * d, q = cq + Math.sin(a) * d;
      if (plotDist(s, q) < 2.5) continue;
      if (nearTrack(s, q, 0.6)) continue;
      if (PL.sea && q < seaCoast(s) + 3) continue;
      if (PL.pool && poolDist(s, q, PL.pool) < 1.2) continue;
      if (rockAt(s, q) > 0.3) continue; // no grass growing out of a cliff
      const y = groundAt(s, q);
      if (rr() < smooth(keepLow, keepLow * 4, y)) continue;
      const sc = lerp(sMin, sMax, rr());
      M4.compose(P4.set(s, y - 0.03, q), Q4.setFromAxisAngle(UP, rr() * 6.28), S4.set(sc, sc * (0.8 + rr() * 0.4), sc));
      im.setMatrixAt(i++, M4); spots.push([s, y, q, sc]);
    }
    im.count = i; im.receiveShadow = true; im.userData.spots = spots;
    return im;
  };
  const low = PL.ground === 'wadi' ? 1.5 : 2.5;
  const mounds = [];
  for (const [geo, n, a, b, mk] of [[artaGeo(rr), 150, 0.75, 1.6, 1], [artaGeo(rr), 110, 0.6, 1.3, 1], [rimthGeo(rr), 230, 0.7, 1.5, 0.8], [deadGeo(rr), 90, 0.6, 1.4, 0.6]]) {
    const im = scatter(geo, LM.plant, Math.round(n * dens), a, b, low); im.castShadow = true; g.add(im);
    if (PL.ground !== 'wadi') for (const sp of im.userData.spots) mounds.push([...sp, mk]);
  }
  // nebkha: the sand each bush catches, a low mound with a tail streaming off downwind (camp-local +x),
  // drawn in the ground's own material and tone so it melts into the sand round it
  if (mounds.length) {
    const im = new THREE.InstancedMesh(nebkhaGeo(), terrain.material, mounds.length), M4 = new THREE.Matrix4(), Q4 = new THREE.Quaternion().setFromAxisAngle(UP, -0.24), S4 = new THREE.Vector3(), P4 = new THREE.Vector3();
    const tones = new Float32Array(mounds.length);
    mounds.forEach(([s, y, q, sc, mk], i) => {
      const r = sc * mk * (0.6 + rr() * 0.3), w = campToWorld(s, 0, q); tones[i] = heightTone(w.x, w.z).tone; // the sand's own tone just there (in the canyon, the rock mask: ~0, as plants keep off rock)
      im.setMatrixAt(i, M4.compose(P4.set(s, y - 0.03, q), Q4, S4.set(r, r * (0.16 + rr() * 0.1), r)));
    });
    im.geometry.deleteAttribute('aTone'); im.geometry.setAttribute('aTone', new THREE.InstancedBufferAttribute(tones, 1));
    im.receiveShadow = true; im.castShadow = false; g.add(im);
  }
  g.add(scatter(tussockGeo(rr, false), LM.grass, Math.round(520 * dens), 0.7, 1.35, PL.ground === 'wadi' ? 1.2 : 2),
    scatter(tussockGeo(rr, true), LM.grass, Math.round(420 * dens), 0.6, 1.2, PL.ground === 'wadi' ? 1.2 : 2),
    scatter(grassGeo(rr), LM.grass, Math.round(500 * dens), 0.5, 1.0, PL.ground === 'wadi' ? 1.2 : 2));
  // trees on the flats: lone ghafs, and here and there a samr (umbrella acacia); none in the wadi's camp (it has its own)
  if (PL.ground !== 'wadi') {
    initPlaceMaterials();
    const bark = [], barkG = [], leaf = [], nTree = { empty: 5, liwa: 10, khor: 4, rum: 3 }[k] ?? 6;
    for (let t = 0; t < nTree; t++) {
      const c = lifeSpot(rr, 9, rad * 0.55, rad + 150, cs, cq); if (!c) continue;
      const y = groundAt(c[0], c[1]);
      if (rr() < 0.7) ghafParts(rr, c[0], y, c[1], 0.8 + rr() * 0.45, barkG, leaf);
      else acaciaParts(rr, c[0], y, c[1], 0.75 + rr() * 0.3, bark, leaf);
    }
    if (barkG.length) g.add(meshOf(merged(barkG), PM.barkGrey));
    if (bark.length) g.add(meshOf(merged(bark), PM.bark));
    if (leaf.length) { const lm = meshOf(merged(leaf), PM.leaf); g.add(lm); }
  }
  if (PL.ground !== 'wadi') L.drift = buildDrift(g);
  if (TRACK) L.race = buildRace(rr, g);
  return L;
}

// ---- moving it all, every frame
let LIFE = null;
const pathTmp = { s: 0, q: 0, yaw: 0 }, camL = new THREE.Vector3();
function updateLife(dt) {
  windGust = clamp(0.45 + 0.35 * sn(T * 0.21, 1.3) + 0.25 * sn(T * 0.9, 4.1) + 0.15 * Math.max(0, sn(T * 0.05, 7.7)), 0, 1.2);
  if (film) { if (film.wind) windGust = film.wind; }
  else windGust = lerp(windGust, 1.75 + 0.3 * sn(T * 0.9, 4.1), Math.max(WX.fx.storm, WX.near * 0.8)) * (1 - 0.7 * WX.fx.fog) + 0.25 * WX.fx.rain;
  GUST.value = windGust;
  updateDust(dt);
  if (dust && dust.devil) { updateDevil(dust.devil, dt); if (WX.fx.wet > 0.2 || WX.fx.fog > 0.3 || WX.fx.storm > 0.3) dust.devil.points.visible = false; }
  const halt = WX.fx.rain > 0.35 || Math.max(WX.fx.storm, film ? 0 : WX.near) > 0.45 ? 0 : 1; // bad weather: everything stops where it is
  if (windGain && T - windAudioT > 0.2) { windAudioT = T; rainAudio(); windGain.gain.setTargetAtTime((film ? 0 : 1) * (0.02 + 0.07 * windGust) * (1 + 1.6 * WX.fx.storm) * (1 - 0.5 * U.uNight.value), actx.currentTime, 0.4); windFilter.frequency.setTargetAtTime(320 + 520 * windGust, actx.currentTime, 0.5); }
  const L = LIFE; if (!L) return;
  const night = U.uNight.value;
  campGroup.worldToLocal(camL.copy(camera.position));
  for (const a of L.quads) {
    if (a.night) a.mesh.visible = night > 0.3;
    if (!a.mesh.visible) continue;
    const slow = wxPace(a, dt, halt), can = a.S.sitUp[0] !== 0; // the camels lie down, the rest stand with their heads low
    if (a.day === undefined) a.day = a.mode;
    const mode = slow > 0.02 || a.day === 'run' ? a.day : can ? 'sit' : 'stand';
    if (mode !== a.mode) quadTo(a, mode);
    if (a.path) {
      a.u += a.speed * slow * LIFE_K * dt;
      pathAt(a.path, a.u, pathTmp);
      a.s = pathTmp.s; a.q = pathTmp.q;
      let dy = pathTmp.yaw - a.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); a.yaw += dy * Math.min(1, dt * 3);
      a.mesh.position.set(a.s, groundAt(a.s, a.q), a.q); a.mesh.rotation.y = a.yaw;
    }
    if (Math.hypot(a.s - camL.x, a.q - camL.z) < 260) poseQuad(a, dt);
  }
  for (const b of L.birds) {
    b.mesh.visible = night < 0.6 && halt > 0;
    if (!b.mesh.visible) continue;
    const t = T * b.spd * b.dir + b.seed, wob = b.raptor ? 0 : 0.25;
    const s = b.centre[0] + Math.cos(t) * b.R * (1 + wob * Math.sin(t * 2.3)) + b.off[0], q = b.centre[1] + Math.sin(t) * b.R * (1 + wob * Math.cos(t * 1.7)) + b.off[2];
    const h = b.H + b.off[1] + (b.raptor ? 4 * Math.sin(t * 0.7) : 2 * Math.sin(t * 3));
    b.mesh.position.set(s, groundAt(s, q) * 0.6 + h, q);
    b.mesh.rotation.set(0, Math.atan2(-Math.sin(t) * b.dir, Math.cos(t) * b.dir), (b.raptor ? 0.35 : 0.2) * -b.dir, 'YXZ');
    b.ph += dt * (b.raptor ? 4 : 17);
    const flap = b.raptor ? 0.08 + (Math.sin(T * 0.4 + b.seed) > 0.75 ? 0.45 * Math.sin(b.ph) : 0.03 * Math.sin(b.ph)) : (Math.sin(T * 0.8 + b.seed * 3) > -0.3 ? 0.75 * Math.sin(b.ph) : 0.05);
    b.wl.rotation.z = flap; b.wr.rotation.z = -flap;
  }
  for (const sk of L.snakes) {
    if (Math.hypot(sk.s - camL.x, sk.q - camL.z) > 120) continue;
    if (sk.pause > 0) sk.pause -= dt;
    else {
      const sp = 0.22 * LIFE_K;
      sk.yaw += sn(T * 0.35, sk.seed) * 1.2 * dt;
      const hs = sk.home[0] - sk.s, hq = sk.home[1] - sk.q;
      if (Math.hypot(hs, hq) > 12) { let d = Math.atan2(hs, hq) - sk.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); sk.yaw += d * dt * 1.5; }
      sk.s += Math.sin(sk.yaw) * sp * dt; sk.q += Math.cos(sk.yaw) * sp * dt;
      sk.ph += dt * sp * 13;
      const lat = 0.05 * Math.sin(sk.ph), hs2 = sk.s + Math.cos(sk.yaw) * lat, hq2 = sk.q - Math.sin(sk.yaw) * lat, last = sk.trail[0];
      if (Math.hypot(hs2 - last.s, hq2 - last.q) > 0.02) { sk.trail.unshift({ s: hs2, q: hq2, y: groundAt(hs2, hq2) }); if (sk.trail.length > 90) sk.trail.pop(); }
      if (Math.random() < dt * 0.06) sk.pause = 2 + Math.random() * 5;
    }
    let bi = 0, acc = 0;
    for (let i = 0; i < sk.trail.length - 1 && bi < sk.N; i++) {
      const p = sk.trail[i], n = sk.trail[i + 1], d = Math.hypot(n.s - p.s, n.q - p.q);
      while (bi < sk.N && acc + d >= bi * sk.seg) {
        const f = d > 0 ? (bi * sk.seg - acc) / d : 0, bone = sk.bones[bi];
        bone.position.set(lerp(p.s, n.s, f), lerp(p.y, n.y, f) + 0.004, lerp(p.q, n.q, f));
        bone.rotation.set(0, Math.atan2(p.s - n.s, p.q - n.q), 0);
        bi++;
      }
      acc += d;
    }
    for (; bi < sk.N; bi++) { const prev = sk.bones[bi - 1]; sk.bones[bi].position.copy(prev.position); sk.bones[bi].rotation.copy(prev.rotation); }
  }
  for (const lz of L.lizards) {
    if (Math.hypot(lz.s - camL.x, lz.q - camL.z) > 80) continue;
    lz.t += dt;
    let lift = 0;
    if (lz.dart) {
      const sp = 2.4 * LIFE_K;
      lz.s += Math.sin(lz.yaw) * sp * dt; lz.q += Math.cos(lz.yaw) * sp * dt; lz.dart -= dt;
      if (lz.dart <= 0) lz.dart = null;
    } else {
      const pu = (lz.t + lz.seed) % 6; if (pu < 1.2) lift = Math.max(0, Math.sin(pu * Math.PI * 4)) * 0.012; // push-ups in the sun
      if (Math.random() < dt * 0.12) { lz.dart = 0.4 + Math.random() * 0.6; const hs = lz.home[0] - lz.s, hq = lz.home[1] - lz.q; lz.yaw = Math.hypot(hs, hq) > 5 ? Math.atan2(hs, hq) : Math.random() * 6.28; }
    }
    lz.mesh.position.set(lz.s, groundAt(lz.s, lz.q) + 0.03 + lift, lz.q); lz.mesh.rotation.y = lz.yaw;
  }
  if (L.drift) updateDrift(L.drift);
  if (L.race) updateRace(L.race, dt);
}
function useLife(k) {
  const c = placeCache[k];
  if (!c.life) { c.life = buildLife(k); campGroup.add(c.life.group); }
  for (const kk in placeCache) if (placeCache[kk].life) placeCache[kk].life.group.visible = kk === k;
  LIFE = c.life;
  if (!dust) { dust = buildDust(); campGroup.add(dust.points); dust.devil = buildDevil(); campGroup.add(dust.devil.points); }
  if (!smoke) buildSmoke();
  dust.place = null;
}

// ---------------------------------------------------------------- moving between places
// A place's ground (heightfield and mesh) and scenery are built the first time it is visited and
// then kept, so going back is instant. The homes and the bots stay where they are in the camp.
let terrain = null, placeBusy = false;
const placeCache = {};
function applyPlace(k) {
  const P = PLACES[k], c = placeCache[k] || (placeCache[k] = {});
  PL = P; placeKey = k;
  useLayout(k);
  if (!c.geo) { const hf = buildHeightTexture(); c.tex = hf.tex; c.maxH = hf.maxH; c.geo = buildTerrainGeometry(); c.fine = P.fine ? buildTerrainGeometry(true) : c.geo; }
  U.uHeightTex.value = c.tex;
  U.uHeightRect.value.set(-HF_HALF, -HF_HALF, HF_HALF * 2, c.maxH + 0.5);
  terrain.geometry = c.geo; // frame() brings in the fine one for the film and the long lens
  if (c.group === undefined) { c.group = P.build ? P.build() : null; if (c.group) scene.add(c.group); }
  for (const kk in placeCache) if (placeCache[kk].group) placeCache[kk].group.visible = kk === k;
  setSand(P.sand);
  U.uRipple.value = P.ripple ?? 1;
  U.uRock.value = P.canyon ? 2 : P.rock ? 1 : 0;
  if (P.rock) { U.uRockA.value.set(P.rock[0]); U.uRockB.value.set(P.rock[1]); }
  U.uWet.value.set(...(P.wet || [-1000, 0]));
  scene.fog.density = P.fog;
  rehome();
  useLife(k);
  timeChanged = true;
  document.querySelectorAll('#placeOpts .option').forEach((o) => o.classList.toggle('selected', o.dataset.place === k));
}
function rehome() { // every place keeps flat ground under the homes; set them on it all the same
  for (const h of homes) {
    const ground = groundAt(h.cx, h.cz);
    h.y = ground; h.plot.position.y = ground; h.g.position.y = -h.sink;
    h.anchor.copy(campToWorld(h.cx, ground + h.top + 0.5, h.cz));
  }
  if (wellGroup) wellGroup.position.y = groundAt(WELL.s, WELL.q);
}
async function setPlace(k) {
  if (placeBusy || k === placeKey || !PLACES[k]) return;
  placeBusy = true;
  $('veilMsg').textContent = `Moving the colony to ${PLACES[k].label}…`;
  $('veil').classList.add('show');
  try {
    await Promise.all([new Promise((r) => setTimeout(r, 400)), loadDem(k)]);
    applyPlace(k);
    goView('all');
    collectLamps(); collectDetail();
    try { await renderer.compileAsync(scene, camera); } catch (e) { /* it compiles on the first frame instead */ }
    warmMoonrise();
  } finally {
    await nextFrame();
    $('veil').classList.remove('show');
    placeBusy = false;
  }
}

// The sun's shadow box follows the camera: tight around the bots close up, wide enough for the
// whole row from afar. Its size changes in steps and its centre snaps to whole shadow texels,
// so the shadows don't shimmer while the camera moves.
const LX = new THREE.Vector3(), LY = new THREE.Vector3(), LC = new THREE.Vector3();
let shadowHalf = 0;
function placeKeyLight() {
  const want = film ? film.shot.box : clamp(camera.position.distanceTo(controls.target) * 0.6, 5.5, 150); // a film shot holds one size, so shadows don't step as the camera moves
  const half = 5.5 * Math.pow(1.25, Math.ceil(Math.log(want / 5.5) / Math.log(1.25) - 1e-6));
  const sc = key.shadow.camera;
  if (half !== shadowHalf) {
    shadowHalf = half;
    sc.left = -half; sc.right = half; sc.top = half; sc.bottom = -half;
    sc.updateProjectionMatrix();
    key.shadow.normalBias = 0.025 * (half / 5.5);
  }
  const dir = U.uKeyDir.value, texel = (2 * half) / key.shadow.mapSize.x, t = controls.target;
  LX.crossVectors(UP, dir);
  if (LX.lengthSq() < 1e-8) LX.set(1, 0, 0);
  LX.normalize();
  LY.crossVectors(dir, LX);
  LC.copy(LX).multiplyScalar(Math.round(t.dot(LX) / texel) * texel)
    .addScaledVector(LY, Math.round(t.dot(LY) / texel) * texel)
    .addScaledVector(dir, t.dot(dir));
  key.target.position.copy(LC);
  key.position.copy(LC).addScaledVector(dir, 120);
}
function showError(e) {
  let L = $('loading');
  if (!L) { L = document.createElement('div'); L.id = 'loading'; L.innerHTML = '<div><span id="loadmsg"></span></div>'; document.body.appendChild(L); }
  L.style.opacity = '1';
  loadMsg('Something broke: ' + (e && e.message ? e.message : e));
}

async function main() {
  const canvas = $('c');
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  // If the GPU drops the page (memory pressure, the window hidden a long time), start over cleanly
  // instead of leaving a white screen.
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault(); broken = true;
    const v = $('veil'); if (v) { $('veilMsg').textContent = 'The graphics card reset. Picking the colony back up…'; v.classList.add('show'); }
  });
  canvas.addEventListener('webglcontextrestored', () => location.reload());
  dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  renderer.setPixelRatio(dpr);
  renderer.setSize(innerWidth, innerHeight, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  maxAniso = renderer.capabilities.getMaxAnisotropy();
  U.uPixelRatio.value = dpr;

  scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0xcccccc, 0.0016);
  camera = new THREE.PerspectiveCamera(BASE_FOV, innerWidth / innerHeight, 0.15, 9000);
  if (innerWidth / innerHeight < 1.2) CLOSE.pos.sub(CLOSE.tgt).multiplyScalar(1.3 / Math.max(0.5, innerWidth / innerHeight)).add(CLOSE.tgt);
  camera.position.copy(CLOSE.pos);
  controls = new OrbitControls(camera, canvas);
  controls.target.copy(CLOSE.tgt);
  controls.enableDamping = true; controls.dampingFactor = 0.08;
  controls.minDistance = 1.6; controls.maxDistance = 700; controls.maxPolarAngle = BASE_POLAR;
  controls.update();

  // the ground's mesh; its shape comes with the place, below
  terrain = new THREE.Mesh(new THREE.BufferGeometry(), makeTerrainMaterial());
  terrain.receiveShadow = true;
  scene.add(terrain);
  if (PLACES[location.hash.slice(1)]) placeKey = location.hash.slice(1); // e.g. sheikh-desert.html#wadi

  loadMsg('Dressing the sheikhs…');
  await nextFrame();
  initMaterials();
  blobTex = canvasTex(128, 128, (g) => {
    const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,0.75)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.3)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  }, false);
  starTex = canvasTex(64, 64, (g) => {
    g.fillStyle = '#fff'; g.shadowColor = '#fff'; g.shadowBlur = 8;
    starPoly(g, 32, 32, 26, 11, 5, -Math.PI / 2); g.fill();
  });

  // sky (+ a copy of it for image-based lighting), stars
  const skyMat = new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = vec4(p.xy, p.w * 0.99999, p.w); }',
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide, depthWrite: false, fog: false,
  });
  sky = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), skyMat);
  sky.frustumCulled = false; sky.renderOrder = -1;
  scene.add(sky);
  envScene = new THREE.Scene();
  const envSky = new THREE.Mesh(new THREE.SphereGeometry(50, 48, 24), skyMat);
  envSky.frustumCulled = false;
  envScene.add(envSky);
  pmrem = new THREE.PMREMGenerator(renderer);
  {
    const N = 2800, pos = new Float32Array(N * 3), col = new Float32Array(N * 3), size = new Float32Array(N), ph = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      let x, y, z, l;
      do { x = rnd() * 2 - 1; y = rnd() * 2 - 1; z = rnd() * 2 - 1; l = x * x + y * y + z * z; } while (l > 1 || l < 0.01);
      l = Math.sqrt(l);
      pos.set([(x / l) * 3000, (y / l) * 3000, (z / l) * 3000], i * 3);
      const m = Math.pow(rnd(), 7), tint = rnd(), br = 0.35 + m * 3.2;
      const [r, g, bb] = tint < 0.2 ? [0.75, 0.85, 1] : tint > 0.88 ? [1, 0.85, 0.65] : [1, 1, 1];
      col.set([r * br, g * br, bb * br], i * 3);
      size[i] = 1 + m * 3.2; ph[i] = rnd() * 100;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    g.setAttribute('aPh', new THREE.BufferAttribute(ph, 1));
    stars = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: { uNight: U.uNight, uTime: U.uTime, uPixelRatio: U.uPixelRatio, uStarK: U.uStarK },
      vertexShader: `attribute vec3 aCol; attribute float aSize; attribute float aPh; uniform float uPixelRatio;
        varying vec3 vCol; varying float vPh; varying float vFade;
        void main(){ vCol = aCol; vPh = aPh; vec3 wd = normalize(mat3(modelMatrix) * position); vFade = smoothstep(0.0, 0.12, wd.y);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = aSize * uPixelRatio; }`,
      fragmentShader: `uniform float uNight, uStarK; uniform float uTime; varying vec3 vCol; varying float vPh; varying float vFade;
        void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d); a *= a;
          float tw = 0.7 + 0.3 * sin(uTime * (1.5 + fract(vPh) * 3.0) + vPh);
          gl_FragColor = vec4(vCol * tw * a * uNight * vFade * uStarK, 1.0); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    }));
    stars.frustumCulled = false;
    scene.add(stars);
  }

  // lights
  key = new THREE.DirectionalLight(0xffffff, 3);
  key.castShadow = true;
  key.shadow.mapSize.set(4096, 4096);
  Object.assign(key.shadow.camera, { left: -5.5, right: 5.5, top: 5.5, bottom: -5.5, near: 1, far: 260 });
  key.shadow.bias = -0.0003; key.shadow.normalBias = 0.025;
  scene.add(key, key.target);
  hemi = new THREE.HemisphereLight('#4b5f9c', '#2a2219', 0);
  scene.add(hemi);

  // the camp, turned to face the sunset
  const camp = new THREE.Group();
  camp.rotation.y = CAMP_ROT;
  scene.add(camp);
  loadMsg('Finding your agents…');
  colony = await loadColony();
  colonySig = sigOf(colony);
  loadMsg('Pitching the tents…');
  await nextFrame();
  buildHomes(camp);
  for (const b of bots) updateBot(b, 0.016);
  loadMsg('Reading the real ground…');
  await loadDem(placeKey);
  loadMsg('Raising the dunes…');
  await nextFrame();
  applyPlace(placeKey);
  { const v = viewFor('all'); camera.position.copy(v.pos); controls.target.copy(v.tgt); controls.update(); }
  warmMoonrise();

  // post: HDR target with MSAA, gentle bloom, ACES at the end
  const rt = new THREE.WebGLRenderTarget(innerWidth * dpr, innerHeight * dpr, { type: THREE.HalfFloatType, samples: 4 });
  composer = new EffectComposer(renderer, rt);
  composer.setPixelRatio(dpr);
  composer.setSize(innerWidth, innerHeight);
  const scenePass = new RenderPass(scene, camera), drawScene = scenePass.render;
  scenePass.render = function (r, w, read, ...a) { sceneDepth = read.depthTexture; drawScene.call(this, r, w, read, ...a); };
  composer.addPass(scenePass);
  // ambient occlusion: the soft darkening where things meet (a tent on the sand, a sheikh on his carpet,
  // the inside of the majlis). Worked at half size; only solid, opaque things take part.
  gtao = new GTAOPass(scene, camera, Math.round(innerWidth * dpr * 0.5), Math.round(innerHeight * dpr * 0.5));
  gtao.updateGtaoMaterial({ radius: 0.9, distanceExponent: 1.4, thickness: 2.0, scale: 1.15, samples: 12, distanceFallOff: 1.0, screenSpaceRadius: false });
  gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
  gtao.blendIntensity = 1.0;
  gtao.overrideVisibility = function () {
    const cache = this._visibilityCache;
    this.scene.traverse((o) => {
      cache.set(o, o.visible);
      const m = o.material;
      if (o.isMesh && !o.isInstancedMesh && o !== terrain && o.matrixWorld.elements[12] !== undefined
        && DV.setFromMatrixPosition(o.matrixWorld).distanceToSquared(this.camera.position) > 3600) { o.visible = false; return; } // AO can't be seen past ~60 m
      if (o.isPoints || o.isLine || o.isSprite || o === sky || (m && !Array.isArray(m) && (m.transparent || m.alphaTest > 0 || m.visible === false))) o.visible = false;
    });
  };
  composer.addPass(gtao);
  filmPass = new FilmPass(); composer.addPass(filmPass);
  filmCv = $('filmCv');
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.42, 0.6, 1.6));
  composer.addPass(new OutputPass());
  grade = new ShaderPass(GRADE_SHADER);
  grade.uniforms.uRes.value.set(innerWidth, innerHeight);
  composer.addPass(grade);

  applyTime();
  regenEnv(); envDirty = false; lastEnv = performance.now();
  wireUI();
  addEventListener('resize', () => {
    if (film && film.size) return; // recording: the picture keeps its own size
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight, false); composer.setSize(innerWidth, innerHeight);
    setRenderScale(renderScale);
    grade.uniforms.uRes.value.set(innerWidth, innerHeight);
  });

  loadMsg('Lighting the lanterns…');
  await nextFrame();
  collectLamps(); collectDetail(); updateLamps();
  try { await renderer.compileAsync(scene, camera); } catch (e) { /* older drivers: compile on first frame */ }
  composer.render();
  const L = $('loading');
  if (L) { L.style.opacity = '0'; setTimeout(() => L.remove(), 800); }
  window.__mock = { WX, setWeather, renderFilmSound, loadMs: Math.round(performance.now()), composer, gtao, life: () => LIFE, cg: () => campGroup, bots, homes, goView, viewFor, setPlace, scene, groundAt, place: () => placeKey, U, renderer, camera, controls, key, colony: () => colony, VILLAGE: () => VILLAGE, track: () => TRACK, rockAt, dem: () => DEM[placeKey], hold: (v, k) => { capHold = v; if (k) setRenderScale(k); }, step: (ms = 1000 / 30) => frame(lastFrame + ms, true), film: (o) => startFilm(o), filmState: () => film, endFilm, recordFilm, setTime: (h) => { timeH = h; timeChanged = true; }, poke: (i) => poke(bots[i]), salam: () => ensureAudio().then(salamAll) };
  updateSummary();
  setInterval(pollColony, /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? 4000 : 60000); // live scanner locally; the published snapshot changes far less often
  lastFrame = performance.now();
  raf(loop);
}

// ---------------------------------------------------------------- weather
// Morning fog, sandstorms, and now and then rain with lightning. On 'auto' it comes and goes by itself, mostly
// clear. `sim` is the weather in the everyday view, `fx` what is showing now (a film shot brings its own).
const WX_KEYS = ['fog', 'storm', 'rain', 'wet'];
const WX = { mode: 'auto', kind: 'clear', next: 0, from: 0, sim: { fog: 0, storm: 0, rain: 0, wet: 0 }, fx: { fog: 0, storm: 0, rain: 0, wet: 0 }, last: '',
  wall: null, wallK: 0, near: 0, flash: 0, hemi: 0, bolt: null, nextBolt: 0, shelter: false, roofFor: '', roofDue: 0, dustC: new THREE.Color(), rainC: new THREE.Color() };
const WX_CALM = matchMedia('(prefers-reduced-motion: reduce)').matches; // softer lightning for those who ask for less motion
const wxAny = () => WX.fx.fog + WX.fx.storm + WX.fx.rain > 0.002 || WX.wallK > 0.002;
const WX_LABEL = { fog: 'fog', storm: 'sandstorm', rain: 'rain' };
const ease = (v, to, dt, secs) => { const s = dt / secs; return v < to ? Math.min(to, v + s) : Math.max(to, v - s); };
function setWeather(mode) { // from the panel: auto, clear, fog, storm or rain
  WX.mode = mode; WX.next = T + 90 + Math.random() * 180;
  if (mode === 'auto') WX.kind = 'clear'; else wxStart(mode);
  document.querySelectorAll('button[data-wx]').forEach((b) => b.classList.toggle('on', b.dataset.wx === mode));
}
function wxStart(kind) {
  if (kind === WX.kind) return;
  WX.kind = kind; WX.from = T; timeChanged = true;
  if (kind === 'rain') WX.nextBolt = T + 5;
  if (kind === 'storm' && homes.length) { // the wall comes from where you're looking, so you see it coming
    const f = camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize(), V = VILLAGE, cs = (V.s0 + V.s1) / 2, cq = (V.q0 + V.q1) / 2, C = campToWorld(cs, 0, cq);
    WX.wall = { x: -f.x, z: -f.z, c0: -(C.x * f.x + C.z * f.z), far: 520, end: -(Math.max(V.s1 - V.s0, V.q1 - V.q0) / 2 + 40 + Math.hypot(camera.position.x - C.x, camera.position.z - C.z)), y: groundAt(cs, cq) - 4 };
  }
}
function wxAuto() { // mostly clear; fog around dawn, a sandstorm by day, rain seldom
  if (!WX.next) WX.next = T + 200 + Math.random() * 240;
  if (T < WX.next) return;
  if (WX.kind !== 'clear') { wxStart('clear'); WX.next = T + 240 + Math.random() * 360; return; }
  const dawn = timeH > 4.5 && timeH < 8.5, r = Math.random();
  wxStart(dawn && r < 0.7 ? 'fog' : r < 0.78 ? 'storm' : 'rain');
  WX.next = T + 75 + Math.random() * 45;
}
function flashAt(t) { // how bright a strike is t seconds after it: a stroke, a dip, and a second one dying away
  if (t < 0 || t > 0.9) return 0;
  return Math.exp(-t * 26) + (t > 0.13 ? 0.75 * Math.exp(-(t - 0.13) * 9) : 0);
}
function updateWeather(dt) {
  const S = WX.sim, F = WX.fx, W = WX.wall;
  if (!film) {
    if (WX.mode === 'auto') wxAuto();
    const k = WX.kind;
    S.fog = ease(S.fog, k === 'fog' ? 1 : 0, dt, k === 'fog' ? 7 : 9);
    S.rain = ease(S.rain, k === 'rain' ? 1 : 0, dt, 6);
    S.wet = S.rain > 0.3 ? ease(S.wet, 1, dt, 14) : ease(S.wet, 0, dt, 60); // the sun takes a while to dry it
    let storm = 0; WX.near = 0;
    if (W) {
      if (k === 'storm') W.far = Math.max(W.end, W.far - dt * (W.far > 60 ? 38 : W.far > -20 ? 30 : 55));
      const d = camera.position.x * W.x + camera.position.z * W.z - (W.c0 - W.far); // how far the front still is from the camera
      WX.wallK = k === 'storm' ? smooth(-50, 10, d) * (W.far > W.end ? 1 : 0) : ease(WX.wallK, 0, dt, 3);
      if (k === 'storm') { storm = W.far <= W.end ? 1 : smooth(45, -35, d); WX.near = smooth(380, 0, Math.min(d, W.far)); }
      else if (!WX.wallK && !S.storm) WX.wall = null;
    }
    S.storm = k === 'storm' ? Math.max(ease(S.storm, storm, dt, 9), storm) : ease(S.storm, 0, dt, 8);
    if (S.rain > 0.6 && k === 'rain' && T > WX.nextBolt) strike();
    WX.flash = WX.bolt ? flashAt(T - WX.bolt.t) : 0;
  } else WX.wallK = 0;
  const src = film ? (film.shot && film.shot.wx) || {} : S;
  for (const k of WX_KEYS) F[k] = src[k] || 0;
  WX.shelter = Math.max(F.rain, F.storm, film ? 0 : WX.near * 1.2) > 0.25;
  const sig = WX_KEYS.map((k) => F[k].toFixed(3)).join() + WX.near.toFixed(2);
  if (sig !== WX.last) { WX.last = sig; timeChanged = true; }
  U.uWetK.value.set(F.wet, F.rain);
  if (!film && wxAny() !== filmPass.enabled) filmSize(false); // the lens draws the air: it's only there while there's something in it
}
function strike() {
  const f = camera.getWorldDirection(tmpV), a = Math.atan2(f.x, f.z) + (Math.random() - 0.5) * 1.1, far = 0.7 + Math.random() * 2.2;
  WX.bolt = { t: T, x: Math.sin(a), z: Math.cos(a), seed: Math.random() }; WX.nextBolt = T + 7 + Math.random() * 13;
  if (actx && actx.state === 'running') thunder(actx, actx.destination, actx.currentTime + far, 0.55 / (0.6 + far * 0.4)); // the sound comes after the light
}
function weatherLight() { // what the weather does to the sky and the light: called from applyTime, once they are set for the hour
  const F = WX.fx, hor = U.uHorizon.value, zen = U.uZenith.value, lum = 0.3 * hor.r + 0.59 * hor.g + 0.11 * hor.b, sun = key.intensity * Math.max(U.uKeyDir.value.y, 0.12);
  WX.dustC.set(PL.sand[1]).lerp(tmpC.set('#c98d4c'), 0.35).multiplyScalar(lum * 0.62 + sun * 0.055);
  WX.rainC.setRGB(0.9, 0.98, 1.06).multiplyScalar(lum * 0.58 + sun * 0.012 + 0.012);
  if (F.fog > 0) { zen.lerp(hor, 0.45 * F.fog); key.intensity *= 1 - 0.35 * F.fog; }
  const st = Math.max(F.storm, 0.25 * WX.near);
  if (st > 0) { hor.lerp(WX.dustC, 0.92 * st); zen.lerp(tmpC.copy(WX.dustC).multiplyScalar(0.72), 0.88 * st); key.intensity *= 1 - 0.8 * st; key.color.lerp(tmpC.set('#ffb163'), 0.5 * st); U.uSunGlow.value.multiplyScalar(1 - 0.75 * st); }
  if (F.rain > 0) {
    hor.lerp(WX.rainC, 0.94 * F.rain); zen.lerp(tmpC.copy(WX.rainC).multiplyScalar(0.62), 0.94 * F.rain); key.intensity *= 1 - 0.86 * F.rain; key.color.lerp(tmpC.set('#dfe6ee'), 0.7 * F.rain);
    U.uSunGlow.value.multiplyScalar(1 - 0.95 * F.rain); U.uMoonVis.value *= 1 - F.rain;
  }
  U.uBelt.value.multiplyScalar(1 - Math.max(st, F.rain, F.fog * 0.6));
  U.uCloud.value = F.rain; U.uCloudC.value.copy(WX.rainC).multiplyScalar(1.25);
  U.uKeyCol.value.copy(key.color).multiplyScalar(key.intensity); scene.fog.color.copy(hor);
  U.uSparkle.value *= (1 - F.wet) * (1 - st);
  U.uStarK.value = 1 - Math.max(st, F.rain, F.fog * 0.5);
}
const wxM = new THREE.Matrix4(), wxC = new THREE.Color();
function lensWeather() { // the air between the camera and everything else, for this frame
  const F = WX.fx, L = filmPass.m.uniforms, fl = WX.flash * (WX_CALM ? 0.25 : 1);
  hemi.intensity = WX.hemi + 3.2 * fl * F.rain;
  U.uFlash.value.set(WX.bolt ? WX.bolt.x : 1, WX.bolt ? WX.bolt.z : 0, fl, WX.bolt ? WX.bolt.seed : 0);
  if (!filmPass.enabled) return;
  L.uFogK.value.set(0.025 * F.fog, 6.5, film && film.fogY !== undefined ? film.fogY : CAMP_C.y, 0.85);
  { const c = L.uFogC.value.copy(U.uHorizon.value), l = 0.3 * c.r + 0.59 * c.g + 0.11 * c.b; c.lerp(tmpC.setRGB(l, l * 1.01, l * 1.06), 0.5); } // paler than the sky: it's water, not dust L.uSunG.value.copy(U.uSunGlow.value); L.uSunD.value.copy(U.uSunDir.value);
  L.uHaze.value.set(0.0052 * F.storm, 0.0015 * F.rain, T, 0.42 / Math.tan((camera.fov * D2R) / 2));
  L.uDustC.value.copy(WX.dustC); L.uRainC.value.copy(WX.rainC).multiplyScalar(1.05).addScalar(0.16 * fl);
  camera.updateMatrixWorld();
  L.uIP.value.copy(camera.projectionMatrixInverse); L.uCW.value.copy(camera.matrixWorld); L.uNear.value = camera.near; L.uFar.value = camera.far;
  if (film) return;
  const W = WX.wall;
  L.uCoc.value = 0; L.uRays.value = 0; L.uStorm.value = W ? WX.wallK : 0;
  if (W && WX.wallK) { L.uSW.value.set(W.x, W.z, W.c0 - W.far); L.uSH.value.set(W.y, 105); L.uT.value = T; stormLight(L); }
}
function stormLight(L) { // a dust wall is lit like the sand it is made of
  const sk = U.uHorizon.value; L.uSunW.value.copy(U.uKeyDir.value);
  L.uLit.value.copy(U.uSandB.value).multiply(U.uKeyCol.value).multiply(tmpC.setRGB(0.25, 0.215, 0.18)).add(tmpC.copy(sk).multiplyScalar(0.16));
  L.uDark.value.copy(U.uSandA.value).multiply(tmpC.copy(U.uKeyCol.value).multiplyScalar(0.05).add(sk)).multiplyScalar(0.42);
}

// Where it's dry: the height of the highest roof over every spot in the village, drawn from above. Drops stop
// at it, and the ground, the carpets and the men under it stay dry.
let roofRT = null, roofPix = null;
const ROOF_N = 1024, roofCam = new THREE.OrthographicCamera(-4000, 4000, 4000, -4000, -4000, 4000);
function drawRoofs() {
  if (!homes.length) return;
  if (!roofRT) {
    roofRT = new THREE.WebGLRenderTarget(ROOF_N, ROOF_N, { type: THREE.HalfFloatType, generateMipmaps: false });
    roofCam.layers.set(5); roofCam.rotation.x = -Math.PI / 2;
    roofCam.userData.m = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { uR: U.uRoofR },
      vertexShader: `uniform vec4 uR; varying float vH; void main(){ vec4 w = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          w = instanceMatrix * w;
        #endif
        w = modelMatrix * w; vH = w.y - uR.w; gl_Position = vec4((w.xz - uR.xy) * uR.z * 2.0 - 1.0, clamp(-vH / 400.0, -1.0, 1.0), 1.0); }`,
      fragmentShader: 'varying float vH; void main(){ gl_FragColor = vec4(vH, 0.0, 0.0, 1.0); }' });
    U.uRoof.value = roofRT.texture;
  }
  const V = VILLAGE, c = campToWorld((V.s0 + V.s1) / 2, 0, (V.q0 + V.q1) / 2), size = Math.hypot(V.s1 - V.s0, V.q1 - V.q0) + 8;
  U.uRoofR.value.set(c.x - size / 2, c.z - size / 2, 1 / size, CAMP_C.y - 40);
  for (const h of homes) for (const g of [h.g, h.canopy]) if (g) g.traverse((o) => { if (o.isMesh && !(o.material && o.material.transparent)) o.layers.enable(5); });
  const old = { rt: renderer.getRenderTarget(), auto: renderer.shadowMap.autoUpdate, a: renderer.getClearAlpha() }; renderer.getClearColor(wxC);
  renderer.shadowMap.autoUpdate = false; scene.overrideMaterial = roofCam.userData.m; roofCam.updateMatrixWorld();
  renderer.setRenderTarget(roofRT); renderer.setClearColor(0x000000, 1); renderer.clear(); renderer.render(scene, roofCam);
  scene.overrideMaterial = null; renderer.shadowMap.autoUpdate = old.auto; renderer.setClearColor(wxC, old.a);
  roofPix = roofPix || new Uint16Array(ROOF_N * ROOF_N * 4);
  renderer.readRenderTargetPixels(roofRT, 0, 0, ROOF_N, ROOF_N, roofPix);
  renderer.setRenderTarget(old.rt);
}
function roofOver(x, z) { // its height above a point in the world, or far below if there's only sky
  const R = U.uRoofR.value, i = Math.floor((x - R.x) * R.z * ROOF_N), j = Math.floor((z - R.y) * R.z * ROOF_N);
  if (!roofPix || i < 0 || j < 0 || i >= ROOF_N || j >= ROOF_N) return -1e4;
  const v = THREE.DataUtils.fromHalfFloat(roofPix[(j * ROOF_N + i) * 4]); return v > 0 ? v + R.w : -1e4;
}

// Rain close by: real drops falling through a box that goes with the camera, drawn as streaks as long as a
// film frame would see them. Further off the lens draws it as a grey veil. Splashes where it lands.
let rain = null;
function buildRain() {
  const N = 9000, g = new THREE.InstancedBufferGeometry(), seed = new Float32Array(N * 3), M = 420;
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 3)); g.instanceCount = N;
  const u = { uTime: U.uTime, uRoof: U.uRoof, uRoofR: U.uRoofR, uAt: { value: new THREE.Vector3() }, uVel: { value: new THREE.Vector3() }, uPx: { value: 0.001 }, uCol: { value: new THREE.Color() }, uK: { value: 0 } };
  const drops = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `attribute vec3 aSeed; uniform float uTime, uPx, uK; uniform vec3 uAt, uVel; uniform sampler2D uRoof; uniform vec4 uRoofR; varying float vA; varying vec2 vC;
      void main() {
        vec3 B = vec3(22.0, 13.0, 22.0), v = uVel * (0.85 + 0.3 * fract(aSeed.x * 37.7));
        vec3 p = mod(aSeed * B + v * uTime - uAt, B) - 0.5 * B + uAt;
        float d = distance(p, cameraPosition), w = max(0.0016, uPx * d * 0.6); vec2 r = (p.xz - uRoofR.xy) * uRoofR.z;
        vA = 0.5 * sqrt(0.0016 / w) * smoothstep(1.0, 2.6, d) * (1.0 - smoothstep(8.0, 11.0, distance(p.xz, uAt.xz))) * step(aSeed.y * 0.97, uK);
        if (r.x > 0.0 && r.y > 0.0 && r.x < 1.0 && r.y < 1.0 && texture2D(uRoof, r).r + uRoofR.w > p.y) vA = 0.0;
        vec3 q = p + v * 0.021 * position.y; vC = position.xy;
        q += normalize(cross(v, q - cameraPosition)) * w * position.x;
        gl_Position = vA > 0.0 ? projectionMatrix * viewMatrix * vec4(q, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: `uniform vec3 uCol; varying float vA; varying vec2 vC; void main(){ gl_FragColor = vec4(uCol, vA * (1.0 - vC.x * vC.x * 0.7) * smoothstep(0.0, 0.3, vC.y) * smoothstep(1.0, 0.8, vC.y)); }` }));
  const pos = new Float32Array(M * 3), age = new Float32Array(M), sg = new THREE.BufferGeometry(), life = new Float32Array(M);
  for (let i = 0; i < M; i++) { life[i] = 0.16 + Math.random() * 0.14; age[i] = Math.random(); pos[i * 3 + 1] = -1e4; }
  sg.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage)); sg.setAttribute('aAge', new THREE.BufferAttribute(age, 1).setUsage(THREE.DynamicDrawUsage));
  const su = { uPix: { value: 600 }, uCol: u.uCol };
  const splash = new THREE.Points(sg, new THREE.ShaderMaterial({ uniforms: su, transparent: true, depthWrite: false,
    vertexShader: 'attribute float aAge; uniform float uPix; varying float vT; void main(){ vT = aAge; vec4 m = viewMatrix * vec4(position + vec3(0.0, 0.028, 0.0), 1.0); gl_Position = projectionMatrix * m; gl_PointSize = clamp(0.1 * uPix / -m.z, 1.0, 64.0); }',
    fragmentShader: `uniform vec3 uCol; varying float vT; void main(){ vec2 c = (gl_PointCoord - vec2(0.5, 0.78)) * vec2(2.0, -2.0); float r = 0.2 + 0.7 * vT;
      float crown = exp(-pow((length(c * vec2(1.0, 3.2)) - r) * 9.0, 2.0)) * 0.7; vec2 s = vec2(abs(c.x), c.y); float jet = 0.0;
      for (int i = 0; i < 3; i++) { float a = float(i) * 0.42; vec2 q = vec2(sin(a), cos(a)) * vT * 1.5; q.y -= vT * vT * 0.9; jet += exp(-dot(s - q, s - q) * 130.0); }
      gl_FragColor = vec4(uCol * 1.2, (crown + jet) * (1.0 - vT) * 0.55); }` }));
  drops.frustumCulled = splash.frustumCulled = false; drops.renderOrder = splash.renderOrder = 4;
  const group = new THREE.Group(); group.add(drops, splash); scene.add(group);
  return { group, u, su, pos, age, life, M, geo: sg };
}
function updateRain(dt) {
  const k = WX.fx.rain;
  if (WX.fx.wet > 0 || k > 0) {
    const sig = placeKey + homes.map((h) => h.key).join() + homes.filter((h) => h.canopyK >= 1).length;
    if (sig !== WX.roofFor && T > WX.roofDue) { WX.roofFor = sig; WX.roofDue = T + 0.3; drawRoofs(); }
  }
  if (k <= 0) { if (rain) rain.group.visible = false; return; }
  if (!rain) rain = buildRain();
  const R = rain, f = camera.getWorldDirection(tmpV), px = Math.tan((camera.fov * D2R) / 2) / (renderer.domElement.height / 2);
  R.group.visible = true; R.u.uK.value = k; R.u.uPx.value = px; R.su.uPix.value = 1 / px;
  R.u.uAt.value.copy(camera.position).addScaledVector(f, 7); R.u.uVel.value.set(CW * 1.7, -9, SW * 1.7);
  R.u.uCol.value.copy(WX.rainC).multiplyScalar(1.9).addScalar(0.5 * WX.flash);
  // they land in front of the camera: round the point it looks at, or as near to it as they can be seen
  const at = tmpV2.copy(camera.position).addScaledVector(f, Math.min(camera.position.distanceTo(controls.target), 9)), local = campGroup.worldToLocal(at.clone());
  for (let i = 0; i < R.M; i++) {
    R.age[i] += dt / R.life[i];
    if (R.age[i] < 1) continue;
    R.age[i] = R.age[i] > 2 ? Math.random() : 0;
    const a = Math.random() * 6.2832, r = 7 * Math.sqrt(Math.random()), s = local.x + Math.cos(a) * r, q = local.z + Math.sin(a) * r, w = campToWorld(s, 0, q);
    const roof = roofOver(w.x, w.z), y = Math.max(groundAt(s, q), U.uWet.value.x, roof);
    R.pos[i * 3] = w.x; R.pos[i * 3 + 1] = Math.random() < k && (y > roof || roof < camera.position.y) ? y : -1e4; // (none on a roof seen from below)
    R.pos[i * 3 + 2] = w.z;
  }
  R.geo.attributes.position.needsUpdate = R.geo.attributes.aAge.needsUpdate = true;
}

// Shelter: a goat-hair awning on poles goes up over the carpet and the brazier before the weather hits.
function buildCanopy(h) {
  const g = new THREE.Group(), c = h.carpet, W = 3.6 * c.scale.x + 1.0, z0 = c.position.z - 1.2 * c.scale.z - 0.35, z1 = h.brazier.position.z + 0.75, D = z1 - z0, hb = 2.3, hf = 2.08, nx = 28, nz = 18;
  const y = (u, v) => lerp(hb, hf, v) - 0.2 * Math.sin(Math.PI * u) * (0.35 + 0.65 * Math.sin(Math.PI * v)) + 0.07 * Math.pow(Math.abs(2 * u - 1), 6) + 0.012 * Math.sin(u * 40);
  const cloth = new THREE.PlaneGeometry(W, D, nx, nz).rotateX(-Math.PI / 2), p = cloth.attributes.position, uv = cloth.attributes.uv;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setY(i, y(x / W + 0.5, z / D + 0.5)); uv.setXY(i, x / 1.4, z / 1.4); }
  cloth.computeVertexNormals(); cloth.setAttribute('color', new THREE.BufferAttribute(new Float32Array(p.count * 3).fill(1), 3));
  const roof = meshOf(cloth, HM.hair); g.add(roof); g.userData.roof = roof; g.userData.base = p.array.slice(); g.userData.W = W;
  const poles = [], ropes = [];
  for (const sx of [-1, 1]) for (const v of [0, 1]) {
    const x = sx * (W / 2 - 0.06), z = v ? D / 2 - 0.06 : -D / 2 + 0.06, t = y(sx < 0 ? 0 : 1, v);
    poles.push(segment(V3(x + sx * 0.05, -0.3, z), V3(x, t + 0.05, z), 0.028, 0.022, 8));
    ropes.push(segment(V3(x, t, z), V3(x + sx * 0.75, -0.05, z + (v ? 0.6 : -0.15)), 0.007, 0.007, 5));
  }
  poles.push(segment(V3(0, -0.3, -D / 2 + 0.05), V3(0, y(0.5, 0) + 0.03, -D / 2 + 0.05), 0.026, 0.02, 8));
  g.add(meshOf(merged(poles), HM.pole), meshOf(merged(ropes), HM.rope));
  g.position.set(0, 0, (z0 + z1) / 2); g.userData.for = h.bots.length; h.plot.add(g);
  return g;
}
function updateCanopies(dt) {
  for (const h of homes) {
    const want = WX.shelter && h.bots.length && h.carpet ? 1 : 0;
    if (!want && !h.canopy) continue;
    if (h.canopy && h.canopyK <= 0 && h.canopy.userData.for !== h.bots.length) { h.plot.remove(h.canopy); h.canopy.traverse((o) => o.geometry && o.geometry.dispose()); h.canopy = null; if (!want) continue; }
    if (!h.canopy) { h.canopy = buildCanopy(h); h.canopyK = 0; }
    h.canopyK = film ? want : ease(h.canopyK, want, dt, 2.4);
    const C = h.canopy, k = h.canopyK, u = C.userData; C.visible = k > 0.01;
    if (!C.visible) continue;
    C.scale.set(1, Math.max(0.02, easeInOut(k)), 1);
    if (camera.position.distanceToSquared(h.anchor) > 3600) continue;
    const p = u.roof.geometry.attributes.position, amp = 0.012 + 0.035 * Math.max(WX.fx.storm, WX.near) + 0.01 * WX.fx.rain; // it bellies and snaps in the wind
    for (let i = 0; i < p.count; i++) { const x = u.base[i * 3], z = u.base[i * 3 + 2], e = 1 - Math.pow(Math.abs(x) / (u.W / 2), 4); p.setY(i, u.base[i * 3 + 1] + amp * e * (Math.sin(T * 7.3 + x * 2.1 + z * 1.3) + 0.6 * Math.sin(T * 11.9 - x * 3.2 + z * 2.6))); }
    p.needsUpdate = true; if (frameNo % 3 === 0) u.roof.geometry.computeVertexNormals();
  }
}
function wxPace(a, dt, target) { // an animal slowing to a stop for the weather, or setting off again (at once, on a film cut)
  a.slow = film ? target : ease(a.slow ?? 1, target, dt, 3); return a.slow;
}
let rainGain = null;
function rainAudio() { // a soft hiss, and the drops on the cloth above it
  if (!rainGain) {
    if (WX.fx.rain <= 0) return;
    const white = sndBuf('white', 3, (d) => { for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }); rainGain = actx.createGain(); rainGain.gain.value = 0; rainGain.connect(actx.destination);
    for (const [f, q, v, off] of [[1500, 0.3, 0.5, 0], [5200, 0.5, 0.35, 1.3]]) { const s = actx.createBufferSource(), b = actx.createBiquadFilter(), g = actx.createGain(); s.buffer = white; s.loop = true; b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q; g.gain.value = v; s.connect(b).connect(g).connect(rainGain); s.start(0, off); }
  }
  rainGain.gain.setTargetAtTime(film ? 0 : 0.11 * WX.fx.rain, actx.currentTime, 0.5);
}
function thunder(ctx, out, t, v) { // a crack, then a long uneven roll
  const buf = sndBuf('thunder', 7, (d) => {
    let b = 0, m = 0; const hits = Array.from({ length: 9 }, (_, i) => [i * 0.38 + Math.random() * 0.4, Math.pow(0.72, i) * (0.5 + Math.random() * 0.7), 1.6 + Math.random() * 2.2]);
    for (let i = 0; i < d.length; i++) { const s = i / SR; b = 0.986 * b + 0.014 * (Math.random() * 2 - 1); let e = 0; for (const [at, a, dec] of hits) if (s > at) e += a * Math.min(1, (s - at) * 22) * Math.exp(-(s - at) * dec); d[i] = b * 7 * e + (Math.random() * 2 - 1) * 0.22 * Math.exp(-s * 13); m = Math.max(m, Math.abs(d[i])); }
    for (let i = 0; i < d.length; i++) d[i] *= (0.95 / m) * Math.min(1, (d.length - i) / 20000);
  }, 2);
  const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = buf; s.playbackRate.value = 0.85 + Math.random() * 0.3; g.gain.value = v; s.connect(g).connect(out); s.start(Math.max(t, 0));
}

// ---------------------------------------------------------------- film mode
// The colony as a short film: directed shots from dawn to moonrise, cut together, with a film lens (shallow focus,
// light shafts), a widescreen frame, a grade per scene and a title. Every shot is worked out from what is really
// there (the busiest home, a caravan on its path, the race, the moon), so it plays in every place, with live data.
const FILM_ASPECT = 2.39, FILM_FPS = 24;
let film = null, filmPass = null, filmCv = null, sceneDepth = null;
const FILM_LENS = { // HDR, straight after the scene and its ambient occlusion: blur by distance from the focus, and the sun's shafts
  uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, uNear: { value: 0.15 }, uFar: { value: 9000 }, uFocus: { value: 10 }, uCoc: { value: 0 },
    uAspect: { value: 1 }, uSun: { value: new THREE.Vector2() }, uRays: { value: 0 }, uRayCol: { value: new THREE.Color() }, uPx: { value: 1 / 800 },
    uFogK: { value: new THREE.Vector4() }, uHaze: { value: new THREE.Vector4() }, uFogC: { value: new THREE.Color() }, uSunG: { value: new THREE.Color() }, uSunD: { value: new THREE.Vector3(0, 1, 0) }, uDustC: { value: new THREE.Color() }, uRainC: { value: new THREE.Color() },
    uStorm: { value: 0 }, uSW: { value: new THREE.Vector3() }, uSH: { value: new THREE.Vector2() }, uT: { value: 0 }, uLit: { value: new THREE.Color() }, uDark: { value: new THREE.Color() }, uSunW: { value: new THREE.Vector3() }, uIP: { value: new THREE.Matrix4() }, uCW: { value: new THREE.Matrix4() } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse, tDepth; uniform float uNear, uFar, uFocus, uCoc, uAspect, uRays, uPx; uniform vec2 uSun; uniform vec3 uRayCol; varying vec2 vUv;
    uniform float uStorm, uT; uniform vec4 uFogK, uHaze; uniform vec3 uFogC, uSunG, uSunD, uDustC, uRainC; uniform vec3 uSW, uLit, uDark, uSunW; uniform vec2 uSH; uniform mat4 uIP, uCW;
    float dist(vec2 p){ float d = texture2D(tDepth, p).x; return uNear * uFar / (uFar - d * (uFar - uNear)); }
    float coc(float z){ return clamp(abs(1.0 - uFocus / z) * uCoc, 0.0, 0.016); } // blur radius, in frame heights
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    float h3(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
    float n3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y), mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }
    float gN;
    float dust(vec3 p){ // the wall of a sandstorm: a rolling front (uSW: the way it moves, and how far it has come) and a billowing top
      float d = uSW.z - dot(p.xz, uSW.xy), h = (p.y - uSH.x) / uSH.y;
      if (d < -70.0 || h > 1.6) return 0.0;
      vec3 q = vec3(p.x - uSW.x * uSW.z * 0.85, p.y * 1.25 - uT * 9.0, p.z - uSW.y * uSW.z * 0.85) * 0.0125;
      float n = 0.53 * n3(q) + 0.27 * n3(q * 2.1 + 3.7) + 0.13 * n3(q * 4.3 + 1.3) + 0.07 * n3(q * 9.1); gN = n;
      return smoothstep(0.0, 9.0, d + (n - 0.5) * 120.0 - max(h, 0.0) * 22.0) * smoothstep(0.0, 0.2, 1.0 + (n - 0.5) * 1.5 - h);
    }
    vec3 storm(vec3 c){
      vec4 v = uIP * vec4(vUv * 2.0 - 1.0, 1.0, 1.0); vec3 e = normalize(v.xyz / v.w), rd = normalize(mat3(uCW) * e), ro = uCW[3].xyz;
      float tm = min(dist(vUv) / -e.z, 1100.0), d0 = uSW.z - dot(ro.xz, uSW.xy), k = dot(rd.xz, uSW.xy), t = 0.0;
      if (d0 < -70.0) { if (k >= -1e-3) return c; t = (d0 + 70.0) / k; }
      if (t >= tm) return c;
      float st = min(tm - t, 330.0) / 34.0, tr = 1.0; vec3 acc = vec3(0.0); t += st * hash(vUv * 713.0 + fract(uT));
      for (int i = 0; i < 34; i++) {
        vec3 p = ro + rd * t; gN = 0.5; float a = dust(p), na = gN;
        if (a > 0.004) {
          dust(p + uSunW * 17.0); float h = clamp((p.y - uSH.x) / uSH.y, 0.0, 1.0), o = 1.0 - exp(-a * st * 0.055 * uStorm);
          acc += tr * o * mix(uDark, uLit, clamp(0.24 + (na - gN) * 3.4 + h * 0.2, 0.0, 1.0)) * (0.5 + 0.5 * h);
          tr *= 1.0 - o; if (tr < 0.01) break;
        }
        t += st;
      }
      return c * tr + acc;
    }
    vec3 air(vec3 c){ // fog lying on the ground, blown sand, or rain, between here and what's behind
      vec4 v = uIP * vec4(vUv * 2.0 - 1.0, 1.0, 1.0); vec3 e = normalize(v.xyz / v.w), rd = normalize(mat3(uCW) * e), ro = uCW[3].xyz;
      float z = dist(vUv), t = z / -e.z, sky = step(uFar * 0.9, z), mu = max(dot(rd, uSunD), 0.0);
      if (sky > 0.5) t = 140.0 + 1500.0 * exp(-max(rd.y, 0.0) * 11.0);
      if (uFogK.x > 0.0) { // thickest at the ground and thinning with height, in drifting banks
        float H = uFogK.y, tt = min(t, 1200.0), y0 = max(ro.y - uFogK.z, -H), y1 = max(ro.y + rd.y * tt - uFogK.z, -H), n = 0.0;
        float od = uFogK.x * tt * (abs(y1 - y0) < 0.01 ? exp(-y0 / H) : H * (exp(-y0 / H) - exp(-y1 / H)) / (y1 - y0)), reach = min(tt, 220.0);
        for (int i = 0; i < 4; i++) { float k = (float(i) + 0.6) / 4.0; n += n3((ro + rd * reach * k * k) * vec3(0.035, 0.11, 0.035) + vec3(uHaze.z * 0.05, 0.0, uHaze.z * 0.03)); }
        od *= mix(1.0, smoothstep(0.24, 0.72, n * 0.25) * 1.75, uFogK.w);
        c = mix(c, uFogC + uSunG * (pow(mu, 5.0) * 0.4 + pow(mu, 48.0) * 0.8), 1.0 - exp(-od));
      }
      if (uHaze.x > 0.0) { // sand on the wind, in streaming gusts
        vec3 w = vec3(${CW.toFixed(4)}, 0.0, ${SW.toFixed(4)}) * uHaze.z; float n = 0.0;
        for (int i = 0; i < 3; i++) { vec3 p = ro + rd * min(t, 6.0 + float(i * i) * 17.0); n += n3((p - w * 17.0) * vec3(0.06, 0.16, 0.06)) * 0.6 + n3((p - w * 21.0) * vec3(0.21, 0.6, 0.21)) * 0.4; }
        n /= 3.0; c = mix(c, uDustC * (0.72 + 0.56 * n) + uSunG * pow(mu, 8.0) * 0.12, 1.0 - exp(-uHaze.x * min(t, 700.0) * (0.35 + 1.3 * n) - uHaze.x * 9.0 * n));
      }
      if (uHaze.y > 0.0) { // rain further off: a grey veil, with sheets falling through it
        float az = atan(rd.x, rd.z), el = rd.y / max(length(rd.xz), 0.05), s = 0.0;
        for (int i = 0; i < 2; i++) { float k = float(i); s += smoothstep(0.62, 0.95, n3(vec3((az * (380.0 + 300.0 * k) + el * 40.0) * uHaze.w, el * (9.0 + 7.0 * k) * uHaze.w + uHaze.z * (9.0 + 3.0 * k), k * 9.0))); }
        c = mix(c, uRainC, 1.0 - exp(-uHaze.y * min(t, sky > 0.5 ? 170.0 : 900.0)));
        c += uRainC * s * 0.075 * (uHaze.y / 0.0015) * smoothstep(8.0, 40.0, t) * smoothstep(1.1, 0.3, abs(el));
      }
      return c;
    }
    void main(){
      vec3 c = min(texture2D(tDiffuse, vUv).rgb, vec3(40.0));
      if (uCoc > 0.0) { // a disc of samples; sharp things in front keep their edges, blurred ones spill over what's behind
        float z0 = dist(vUv), c0 = coc(z0), a = hash(vUv * 917.0) * 6.2832, tot = 1.0;
        for (int i = 1; i <= 44; i++) {
          float r = sqrt(float(i) / 44.0) * 0.016; a += 2.39996;
          vec2 p = vUv + vec2(cos(a) / uAspect, sin(a)) * r;
          float z = dist(p), k = coc(z);
          if (z > z0) k = min(k, c0 * 2.0);
          float w = smoothstep(r - uPx, r + uPx, k);
          c += mix(c / tot, min(texture2D(tDiffuse, p).rgb, vec3(40.0)), w); tot += 1.0;
        }
        c /= tot;
      }
      if (uRays > 0.0) { // march toward the sun through the frame: open sky lights the air, anything in the way shades it
        vec2 d = (uSun - vUv) / 40.0, p = vUv + d * hash(vUv * 531.0); float s = 0.0, w = 1.0, tw = 0.0;
        for (int i = 0; i < 40; i++) {
          vec2 q = clamp(p, 0.0, 1.0), e = (q - uSun) * vec2(uAspect, 1.0);
          s += w * step(0.99999, texture2D(tDepth, q).x) * exp(-dot(e, e) * 9.0); tw += w; w *= 0.965; p += d;
        }
        vec2 e = (vUv - uSun) * vec2(uAspect, 1.0);
        c += uRayCol * uRays * (s / tw) * exp(-length(e) * 1.1);
      }
      if (uStorm > 0.002) c = storm(c);
      if (uFogK.x + uHaze.x + uHaze.y > 0.0) c = air(c);
      gl_FragColor = vec4(c, 1.0);
    }`,
};
class FilmPass extends Pass { // draws to a target of its own: it reads the scene's depth, which hangs off one of the composer's
  constructor() {
    super(); this.enabled = false; this.needsSwap = false;
    this.m = new THREE.ShaderMaterial({ ...FILM_LENS, uniforms: THREE.UniformsUtils.clone(FILM_LENS.uniforms), depthTest: false, depthWrite: false });
    this.cp = new THREE.ShaderMaterial({ uniforms: { t: { value: null } }, vertexShader: FILM_LENS.vertexShader, depthTest: false, depthWrite: false,
      fragmentShader: 'uniform sampler2D t; varying vec2 vUv; void main(){ gl_FragColor = texture2D(t, vUv); }' });
    this.quad = new FullScreenQuad(this.m);
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
  }
  setSize(w, h) { this.w = w; this.h = h; if (this.enabled) this.rt.setSize(w, h); }
  render(r, write, read) {
    const u = this.m.uniforms;
    u.tDiffuse.value = read.texture; u.tDepth.value = sceneDepth; u.uAspect.value = this.w / this.h; u.uPx.value = 1 / this.h;
    this.quad.material = this.m; r.setRenderTarget(this.rt); this.quad.render(r);
    this.cp.uniforms.t.value = this.rt.texture;
    this.quad.material = this.cp; r.setRenderTarget(read); this.quad.render(r);
  }
}
// Colour per scene: shadow tint, highlight tint, saturation, contrast, exposure
const FILM_LOOKS = {
  dawn: [[0.9, 0.97, 1.14], [1.1, 0.99, 0.86], 0.95, 0.22, 1], day: [[0.93, 1.0, 1.06], [1.05, 1.01, 0.92], 0.84, 0.3, 0.92],
  gold: [[0.84, 0.97, 1.12], [1.12, 0.99, 0.82], 1.0, 0.3, 1], dusk: [[0.8, 0.95, 1.2], [1.16, 0.98, 0.78], 0.88, 0.16, 1.9], night: [[0.84, 0.97, 1.16], [1.03, 1.0, 0.95], 0.88, 0.16, 1.2],
  ember: [[0.74, 0.93, 1.3], [1.14, 0.99, 0.8], 0.95, 0.2, 1.9], storm: [[0.98, 0.98, 0.98], [1.08, 1.0, 0.86], 0.9, 0.24, 0.95],
  rain: [[0.86, 0.98, 1.12], [1.06, 1.0, 0.92], 0.86, 0.24, 1.5],
};
function hourFor(elD, evening) { // when the sun stands at a height, before or after noon
  let a = evening ? SOLAR_NOON : SOLAR_NOON - 11.5, b = evening ? SOLAR_NOON + 11.5 : SOLAR_NOON;
  for (let i = 0; i < 30; i++) { const m = (a + b) / 2; if ((sunAt(m).el / D2R > elD) === evening) a = m; else b = m; }
  return (a + b) / 2;
}
const toCampDir = (v) => v.clone().applyAxisAngle(UP, -CAMP_ROT);
function sunSide(h) { const d = new THREE.Vector3(); const { az } = sunAt(h); dirFrom(0, az, d); return toCampDir(d); } // camp-local, flat, toward the sun
const camV = (s, y, q) => new THREE.Vector3(s, y, q);
const onGround = (s, q, h) => camV(s, groundAt(s, q) + h, q);
function smoothGround(s, q, r) { let g = 0; for (let i = 0; i < 8; i++) g += groundAt(s + Math.cos(i * 0.785) * r, q + Math.sin(i * 0.785) * r); return Math.max(g / 8, groundAt(s, q)); }
const wet = (s, q) => (PL.sea && q < seaCoast(s) + 3) || (PL.pool && poolDist(s, q, PL.pool) < 1.5);
const filmRay = new THREE.Raycaster();
function sightClear(from, to, stop = 0.5) { // camp-local: nothing solid between the lens and its subject
  const a = campToWorld(from.x, from.y, from.z), b = campToWorld(to.x, to.y, to.z), d = b.clone().sub(a), L = d.length();
  for (let i = 1; i < 12; i++) { const p = from.clone().lerp(to, i / 12); if (groundAt(p.x, p.z) > p.y - 0.05) return false; }
  filmRay.set(a, d.normalize()); filmRay.near = 0; filmRay.far = Math.max(L - stop, 0.1); filmRay.camera = camera;
  return !filmRay.intersectObjects([campGroup], true).some((h) => h.object !== terrain && h.object.visible && h.object.material?.visible !== false && !h.object.isPoints && !h.object.isSprite);
}
// Each shot: a set-up that returns { dur, hour, look, at(u, t) } or null when this place has nothing for it.
// at() gives, in camp space: p the camera, l where it looks, f what is in focus; w the lens (degrees across the frame).
const FILM_SHOTS = {
  dawn() { // the camp against the first light, the camera rising
    const h = hourFor(1.6, false), d = sunSide(h), V = VILLAGE, cs = (V.s0 + V.s1) / 2, cq = (V.q0 + V.q1) / 2, R = Math.max(V.s1 - V.s0, V.q1 - V.q0) / 2;
    let best = null;
    for (let i = -8; i <= 8; i++) for (const far of [20, 45, 80]) {
      const a = Math.atan2(-d.x, -d.z) + i * 0.09, s = cs + Math.sin(a) * (R + far), q = cq + Math.cos(a) * (R + far), g = groundAt(s, q);
      if (rockAt(s, q) > 0.05 || nearTrack(s, q, 2) || plotDist(s, q) < 6) continue;
      const c = Math.abs(i) * 0.3 + Math.abs(g - 4) * 0.12 + far * 0.01;
      if (!best || c < best.c) best = { c, s, q, a };
    }
    if (!best) return null;
    const f = camV(-Math.sin(best.a), 0, -Math.cos(best.a)), y0 = smoothGround(best.s, best.q, 6);
    return { dur: 11, hour: [h - 0.03, h + 0.07], look: 'dawn', coc: 0.002, rays: 1, sway: 0.15, box: 90, at: (u) => {
      const y = y0 + lerp(3, 15, easeInOut(u)), p = camV(best.s, y, best.q);
      return { p, l: p.clone().addScaledVector(f, 200).setY(y + lerp(26, 0, easeInOut(u))), f: camV(cs, 1, cq), w: 46 };
    } };
  },
  fog() { // low among the tents, the sun coming up through the mist
    const h = hourFor(5, false), d = sunSide(h), sd = Math.hypot(d.x, d.z) || 1, fx = d.x / sd, fz = d.z / sd; let best = null;
    for (const t of homes) for (const off of [-0.35, -0.15, 0.15, 0.35]) for (const r of [15, 20]) { // a tent near by against the light, and more of them fading off behind it
      const c0 = Math.cos(off), s0 = Math.sin(off), x = fx * c0 + fz * s0, z = fz * c0 - fx * s0, s = t.cx - x * r, q = t.cz - z * r;
      if (rockAt(s, q) > 0.05 || wet(s, q) || nearTrack(s, q, 3) || plotDist(s, q) < 3) continue;
      let c = (t.top > 3 ? 4 : 0) + Math.abs(off) * 2 + Math.abs(groundAt(s, q) - t.y) * 0.8 + (sightClear(camV(s, groundAt(s, q) + 1.8, q), camV(t.cx, t.y + 1.2, t.cz), t.dep * 0.5 + 3) ? 0 : 6), n = 0;
      for (const o of homes) { if (o === t) continue; const as = o.cx - s, aq = o.cz - q, al = as * x + aq * z, ac = Math.abs(as * z - aq * x); if (al > r + 6 && al < 90 && ac < al * 0.45) n++; }
      c -= Math.min(n, 5) * 0.7; if (!best || c < best.c) best = { c, s, q, x, z, t };
    }
    if (!best) return null;
    const { s: s0, q: q0, x, z, t } = best;
    return { dur: 8, hour: [h, h + 0.05], look: 'dawn', coc: 0.003, rays: 0.35, sway: 0.25, box: 40, wx: { fog: 0.48 }, at: (u) => {
      const k = lerp(-2.5, 2.5, u), s = s0 - z * k + x * u * 2.5, q = q0 + x * k + z * u * 2.5, y = smoothGround(s, q, 3) + 1.7;
      return { p: camV(s, y, q), l: camV(s + x * 40, y + 2.2, q + z * 40), f: camV(t.cx, t.y + 1, t.cz), w: 44 };
    } };
  },
  rain() { // the men under their awning, the brazier lit, lightning behind the camp
    const t = homes.find((h) => h.bots.length && h === busyOrder[0]) || homes.find((h) => h.bots.length); if (!t) return null;
    const h = hourFor(1.5, true); let best = null;
    for (const off of [0.42, -0.42, 0.2, -0.2, 0.7, -0.7]) {
      const a = t.rot + off, q0 = onGround(t.cx + Math.sin(a) * 13, t.cz + Math.cos(a) * 13, 1.1), c = (plotDist(q0.x, q0.z) < 0.5 ? 3 : 0) + (sightClear(q0, camV(t.cx, t.y + 1.2, t.cz), t.dep * 0.5 + 3) ? 0 : 4) + Math.abs(off);
      if (!best || c < best.c) best = { c, a };
    }
    const fz = t.dep / 2 + 1.5, cx = t.cx + Math.sin(t.rot) * fz, cz = t.cz + Math.cos(t.rot) * fz, B = (at, k) => { const w = campToWorld(-Math.sin(best.a + k), 0, -Math.cos(best.a + k)); return { t: at, x: w.x, z: w.z, seed: 0.37 + k }; };
    return { dur: 9, hour: [h, h + 0.02], look: 'rain', coc: 0.008, rays: 0, sway: 0.45, box: 14, wx: { rain: 1, wet: 1 }, bolts: [B(2.2, 0.16), B(6.3, -0.12)], at: (u) => {
      const r = lerp(9, 6, easeInOut(u)), a = best.a + lerp(0.06, -0.04, u), s = cx + Math.sin(a) * r, q = cz + Math.cos(a) * r;
      return { p: camV(s, smoothGround(s, q, 1) + 0.85, q), l: camV(cx, t.y + 1.35, cz), f: camV(cx, t.y + 0.8, cz), w: 46, wind: 0.8 };
    } };
  },
  falcon() { // on the falcon's tail as he comes down over the tents
    if (!homes.length) return null;
    const h = hourFor(13, false), sun = sunSide(h), V = VILLAGE, cs = (V.s0 + V.s1) / 2, cq = (V.q0 + V.q1) / 2; let best = null;
    for (let i = 0; i < 24; i++) { // the lowest way in, with the light from ahead or the side
      const a = i * 0.262, e = camV(Math.sin(a), 0, Math.cos(a)); let c = e.dot(sun) * -4;
      for (let r = -110; r <= 90; r += 10) c += Math.max(groundAt(cs + e.x * r, cq + e.z * r) - 6, 0) * (r > 0 ? 0.5 : 1) + (r > 20 ? 0.1 * groundAt(cs + e.x * r, cq + e.z * r) : 0);
      if (!best || c < best.c) best = { c, e };
    }
    const F = flightFalcon(), e = best.e, sd = camV(e.z, 0, -e.x), P = (u, out) => { // down out of the sky, across the camp, and up again
      const r = lerp(-92, 34, u), w = 9 * Math.sin(u * 5.2 + 0.4); out.set(cs + e.x * r + sd.x * w, 0, cq + e.z * r + sd.z * w);
      out.y = lerp(30, 9.5, smooth(0, 0.72, u)) + 7 * smooth(0.72, 1.1, u); return out;
    }, prof = [];
    for (let i = 0; i <= 24; i++) { const p = P(i / 20 - 0.1, new THREE.Vector3()); prof.push(smoothGround(p.x, p.z, 9)); } // the ground under his way, smoothed so he doesn't bob over it
    for (let k = 0; k < 6; k++) for (let i = 1; i < 24; i++) prof[i] = Math.max(prof[i] * 0.6, (prof[i - 1] + prof[i] * 2 + prof[i + 1]) / 4);
    const at = (u, out) => { P(u, out); const f = clamp((u + 0.1) * 20, 0, 23.99), i = Math.floor(f); out.y += lerp(prof[i], prof[i + 1], f - i); return out; };
    const p = new THREE.Vector3(), p1 = new THREE.Vector3(), c0 = new THREE.Vector3(), d = new THREE.Vector3(); let roll = 0;
    campGroup.add(F.g); F.g.visible = true;
    return { dur: 8, hour: [h, h + 0.02], look: 'gold', coc: 0.0035, rays: 0.6, sway: 0.5, box: 60, wind: 0, end: () => F.g.removeFromParent(), at: (u, t) => {
      at(u, p); at(u + 0.012, p1); d.subVectors(p1, p).normalize();
      const y0 = Math.atan2(d.x, d.z); at(u + 0.05, p1); let turn = Math.atan2(p1.x - p.x, p1.z - p.z) - y0; turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      roll = lerp(roll, clamp(-turn * 3.2, -0.6, 0.6), 0.08);
      F.g.position.copy(p); F.g.rotation.set(-Math.asin(d.y) * 0.8, y0, roll, 'YXZ'); flapFalcon(F, t);
      at(u - 0.0125 - 0.004 * Math.sin(t * 0.7), c0); c0.y += 0.42 + 0.1 * Math.sin(t * 0.9); c0.addScaledVector(sd, 0.35 * Math.cos(t * 0.5));
      return { p: c0.clone(), l: p.clone().add(camV(d.x * 9, d.y * 4.5 - 1.1, d.z * 9)), f: p.clone(), w: 62 };
    } };
  },
  storm() { // a wall of sand rolls down on the camp, and over the camera
    if (!homes.length) return null;
    const h = hourFor(17, true), sun = sunSide(h), V = VILLAGE, cs = (V.s0 + V.s1) / 2, cq = (V.q0 + V.q1) / 2, R = Math.max(V.s1 - V.s0, V.q1 - V.q0) / 2; let best = null;
    for (let i = 0; i < 32; i++) { // it comes from where the view is longest
      const a = i * 0.19635, e = camV(Math.sin(a), 0, Math.cos(a)), s = cs - e.x * (R + 26), q = cq - e.z * (R + 26); let c = e.dot(sun) * 1.6;
      if (rockAt(s, q) > 0.05 || wet(s, q) || plotDist(s, q) < 4) c += 6;
      for (let r = 0; r <= 30; r += 10) for (const w of [-0.55, 0, 0.55]) if (nearTrack(s + (e.x + e.z * w) * r, q + (e.z - e.x * w) * r, 6)) { c += 5; r = 99; break; } // no grandstand in front of the lens
      const g = groundAt(s, q) + 6; for (let r = 40; r < 620; r *= 1.25) c += Math.max(Math.atan2(groundAt(cs + e.x * r, cq + e.z * r) - g, r + R + 26) / D2R, 0) * 0.35;
      for (let r = 6; r < R + 20; r += 6) c += Math.max(groundAt(s + e.x * r, q + e.z * r) - g + 3, 0);
      if (!best || c < best.c) best = { c, e, s, q };
    }
    const { e, s, q } = best, y0 = smoothGround(s, q, 6), o = campToWorld(0, 0, 0), w = campToWorld(-e.x, 0, -e.z).sub(o).setY(0).normalize(), C = campToWorld(cs, 0, cq), c0 = C.x * w.x + C.z * w.z;
    return { dur: 11, hour: [h, h + 0.02], look: 'storm', coc: 0.002, rays: 0, sway: 0.9, box: 60, at: (u, t) => {
      const far = lerp(470, -(R + 75), Math.pow(clamp(t / 10.2, 0, 1), 0.82)), p = camV(s, y0 + lerp(5, 7.5, u), q);
      return { p, l: p.clone().addScaledVector(e, 200).add(camV(0, lerp(22, 14, u), 0)), f: camV(cs, 1, cq), w: 62,
        wind: lerp(0.5, 1.9, smooth(350, 20, far)), storm: { x: w.x, z: w.z, front: c0 - far, y: groundAt(cs, cq) - 4, h: 105 } };
    } };
  },
  ridge() { // the caravan crossing a crest, small and black against the sunset
    const train = LIFE ? LIFE.quads.filter((a) => a.path && a.kind === 'camel' && a.mode === 'walk') : []; if (train.length < 2) return null;
    const V = VILLAGE, cs = (V.s0 + V.s1) / 2, cq = (V.q0 + V.q1) / 2, sun = sunSide(hourFor(5, true)), as = Math.atan2(sun.x, sun.z);
    const sky = (s, q, eye, a, out) => { // the skyline that way: where, how far, how high
      let top = -9; const sx = Math.sin(a), sz = Math.cos(a); out.d = 0;
      for (let d = 14; d < 900; d *= d < 220 ? 1.045 : 1.12) { const e = Math.atan2(groundAt(s + sx * d, q + sz * d) - eye, d); if (e > top) { top = e; out.d = d; } }
      out.e = top; out.s = s + sx * out.d; out.q = q + sz * out.d; return out;
    };
    let best = null;
    for (let r = 10; r < 190; r += 20) for (let i = 0; i < 18; i++) {
      const b = i * 0.349 + r, s = cs + Math.sin(b) * r, q = cq + Math.cos(b) * r;
      if (plotDist(s, q) < 3 || nearTrack(s, q, 1) || wet(s, q) || rockAt(s, q) > 0.05) continue;
      const eye = groundAt(s, q) + 1.5;
      for (const off of [0, 0.22, -0.22, 0.45, -0.45, 0.7, -0.7]) {
        const m = sky(s, q, eye, as + off, {}); if (m.d < 52 || m.d > 185 || m.e < 1.2 * D2R || m.e > 15 * D2R) continue;
        const half = 21 / m.d, pts = []; let c = Math.abs(off) * 3 + Math.abs(m.d - 95) * 0.015 + Math.abs(m.e / D2R - 5) * 0.12, ok = true, last = null;
        for (let k = -7; k <= 7 && ok; k++) {
          const p = sky(s, q, eye, as + off + (k / 7) * half * 1.35, {}); ok = p.d > 40 && p.d < 230 && plotDist(p.s, p.q) > 2 && !nearTrack(p.s, p.q, 2) && !wet(p.s, p.q) && rockAt(p.s, p.q) < 0.3;
          p.y = groundAt(p.s, p.q); if (last) { const dd = Math.abs(p.d - last.d); ok = ok && dd < 16 && Math.abs(p.y - last.y) < 0.36 * Math.hypot(p.s - last.s, p.q - last.q); c += 4 * Math.max(Math.abs(p.y - last.y) / Math.hypot(p.s - last.s, p.q - last.q) - 0.15, 0); c += dd * 0.1 + Math.abs(p.e - last.e) * 25; }
          last = p; pts.push([p.s, p.q]);
        }
        if (ok && (!best || c < best.c)) best = { c, s, q, m, pts, a: as + off };
      }
    }
    if (!best) return null;
    let { pts } = best; const { s, q, m, a } = best, keep = train.map((x) => [x, x.path, x.u, x.speed]);
    for (let k = 0; k < 3; k++) pts = pts.map((p, i) => (i && i < pts.length - 1 ? [(pts[i - 1][0] + p[0] * 2 + pts[i + 1][0]) / 4, (pts[i - 1][1] + p[1] * 2 + pts[i + 1][1]) / 4] : p));
    const n = pts.length, ex = (p, o) => [p[0] * 6 - o[0] * 5, p[1] * 6 - o[1] * 5], back = Math.sin(a) * 60, bq = Math.cos(a) * 60; // out past both ends, and round behind to close the loop
    const E0 = ex(pts[0], pts[1]), E1 = ex(pts[n - 1], pts[n - 2]), path = pathOfPts([E0, ...pts, E1, [E1[0] + back, E1[1] + bq], [E0[0] + back, E0[1] + bq]]);
    const lead = path.len[Math.round(n * 0.62)] ; train.forEach((x, j) => { x.path = path; x.u = lead - j * 4.4; x.speed = 1.05; pathAt(path, x.u, x); });
    const h = hourFor(clamp(m.e / D2R + 2.1, 2, 14), true), eye = groundAt(s, q) + 1.5, side = camV(Math.cos(a), 0, -Math.sin(a)), gy = groundAt(m.s, m.q), w = clamp((2 * Math.atan(18 / m.d)) / D2R, 10, 38);
    return { dur: 8.5, hour: [h, h + 0.015], look: 'gold', coc: 0.002, rays: 1.1, sway: 0.12, box: 45, end: () => { for (const [x, p, u, v] of keep) { x.path = p; x.u = u; x.speed = v; pathAt(p, u, x); } }, at: (u) => {
      const p = camV(s, eye, q).addScaledVector(side, lerp(-1.5, 1.5, u));
      return { p, l: camV(m.s, gy + m.d * Math.tan(w * 0.075 * D2R), m.q), f: camV(m.s, gy + 1, m.q), w };
    } };
  },
  glide() { // knee-high over the sand toward the homes
    const h = hourFor(9, false), t = busyOrder[0] || homes[0]; if (!t) return null;
    const sun = sunSide(h); let best = null;
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2, e = camV(Math.sin(a), 0, Math.cos(a)); let clear = 99, slope = 0, g0 = null;
      for (let r = 14; r <= 62; r += 2) {
        const s = t.cx + e.x * r, q = t.cz + e.z * r, g = groundAt(s, q);
        if (nearTrack(s, q, 3) || wet(s, q) || rockAt(s, q) > 0.05) { clear = -1; break; }
        clear = Math.min(clear, r < 26 ? 9 : plotDist(s, q)); if (g0 !== null) slope = Math.max(slope, Math.abs(g - g0)); g0 = g;
      }
      if (clear < 2) continue;
      const c = -Math.min(clear, 8) * 0.2 + slope * 1.5 - Math.cos(a - t.rot) * 1.2 + Math.abs(e.dot(sun)) * 0.8; // side light, and the tent's open side
      if (!best || c < best.c) best = { c, e };
    }
    if (!best) return null;
    return { dur: 8, hour: [h, h + 0.03], look: 'dawn', coc: 0.004, rays: 0.6, sway: 0.5, box: 40, at: (u) => {
      const r = lerp(58, 24, u), s = t.cx + best.e.x * r, q = t.cz + best.e.z * r;
      return { p: camV(s, smoothGround(s, q, 3) + lerp(0.7, 1.3, u), q), l: camV(t.cx, t.y + 1.6, t.cz), f: camV(t.cx, t.y + 1, t.cz), w: 58 };
    } };
  },
  caravan() { // walking with the camels, against the light
    const list = LIFE ? LIFE.quads.filter((a) => a.path && a.kind === 'camel' && a.mode === 'walk') : []; if (!list.length) return null;
    const h = hourFor(16, false), sun = sunSide(h), P = {}; let best = null;
    for (const path of new Set(list.map((a) => a.path))) {
      const train = list.filter((a) => a.path === path).sort((a, b) => b.u - a.u), a = train[0], n = Math.ceil(path.total / 6);
      for (let j = 0; j < n; j++) for (const side of [-1, 1]) { // the straightest, most level stretch of its round, from the side the light likes
        const u = a.u + j * 6; let c = 0, g0 = 0, y0 = 0;
        for (let k = -8; k <= 12; k += 2) {
          pathAt(path, u + k, P); const g = groundAt(P.s, P.q), s = P.s + Math.cos(P.yaw) * side * 9, q = P.q - Math.sin(P.yaw) * side * 9, cg = groundAt(s, q);
          if (k === -8) { g0 = g; y0 = P.yaw; }
          if (plotDist(s, q) < 1 || nearTrack(s, q, 1) || wet(s, q) || rockAt(s, q) > 0.05) c += 5;
          c += Math.max(cg - g - 0.3, 0) * 2 + Math.max(g - cg - 1.5, 0) + Math.abs(g - g0) * 0.4 + (1 - Math.cos(P.yaw - y0)) * 6;
          c += (Math.cos(P.yaw) * side * sun.x - Math.sin(P.yaw) * side * sun.z) * 0.25;
        }
        c -= train.length * 0.5;
        if (!best || c < best.c) best = { c, a, side, train, du: j * 6 };
      }
    }
    for (const b of best.train) { b.u += best.du; pathAt(b.path, b.u, b); } // the cut finds them there
    const { a, side } = best; let yaw = a.yaw, first = true;
    return { dur: 8, hour: [h, h + 0.02], look: 'gold', coc: 0.012, rays: 0.8, sway: 0.6, box: 22, at: (u, t, dt) => {
      let d = a.yaw - yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); yaw = first ? a.yaw : yaw + d * Math.min(1, dt * 0.8); first = false;
      const fs = Math.sin(yaw), fq = Math.cos(yaw), ls = Math.cos(yaw) * side, lq = -Math.sin(yaw) * side, D = lerp(10, 8, u), ah = lerp(5, 1.5, u);
      const s = a.s + ls * D + fs * ah, q = a.q + lq * D + fq * ah, g = groundAt(a.s, a.q);
      return { p: camV(s, smoothGround(s, q, 2) + 1.0, q), l: camV(a.s - fs * 1.6, g + 1.35, a.q - fq * 1.6), f: camV(a.s, g + 1.4, a.q), w: 40 };
    } };
  },
  race() { // ahead of the pack, looking back at them
    const R = LIFE && LIFE.race; if (!TRACK || !R || !R.camels.length) return null;
    const h = hourFor(24, true), P = {}; let u0 = null;
    return { dur: 7, hour: [h, h + 0.01], look: 'day', coc: 0.01, rays: 0.3, sway: 0.8, box: 26, at: (u) => {
      let lead = -1e9, mean = 0; for (const a of R.camels) { lead = Math.max(lead, a.u); mean += a.u / R.camels.length; }
      const m = (lead + mean) / 2; u0 = u0 === null ? m : lerp(u0, m, 0.2);
      pathAt(R.P, u0 + lerp(17, 10, u), P); const c = pathAt(R.P, u0, {});
      const ls = Math.cos(P.yaw), lq = -Math.sin(P.yaw), inn = Math.sign((TRACK.s - P.s) * ls + (clamp(P.q, TRACK.q - TRACK.Lh, TRACK.q + TRACK.Lh) - P.q) * lq) || 1;
      const s = P.s + ls * inn * 3.4, q = P.q + lq * inn * 3.4;
      return { p: camV(s, groundAt(s, q) + 1.25, q), l: camV(c.s, groundAt(c.s, c.q) + 1.5, c.q), f: camV(c.s, groundAt(c.s, c.q) + 1.5, c.q), w: 34 };
    } };
  },
  vista() { // the land itself: the rock arch in Wadi Rum, elsewhere the best crest, against the low sun
    let h = hourFor(7, true); const sun = sunSide(h), V = VILLAGE, cs = (V.s0 + V.s1) / 2, cq = (V.q0 + V.q1) / 2; let T0 = null, D = 34, H = 9;
    if (PL.build === buildRum && rumArch) { T0 = camV(rumArch.s, groundAt(rumArch.s, rumArch.q) + 8, rumArch.q); D = 42; }
    else {
      if (film && film.done.has('ridge')) return null; // the caravan has already crossed this place's best crest
      let b = null;
      for (let r = 45; r < 190; r += 9) for (let i = 0; i < 40; i++) {
        const a = i * 0.157, s = cs + Math.sin(a) * r, q = cq + Math.cos(a) * r; if (nearTrack(s, q, 12) || wet(s, q) || plotDist(s, q) < 12) continue;
        const g = groundAt(s, q), ps = s - sun.x * 62, pq = q - sun.z * 62; if (nearTrack(ps, pq, 2) || plotDist(ps, pq) < 4) continue;
        const up = g - groundAt(ps, pq), behind = g - groundAt(s + sun.x * 25, q + sun.z * 25), near = groundAt(s - sun.x * 45, q - sun.z * 45) - groundAt(ps, pq); // a crest that stands clear, with open sand before it
        const c = Math.min(up, 11) + Math.min(behind, 5) - Math.max(near, 0) * 1.5 - Math.max(up - 11, 0) - r * 0.008; if (up < 2.5 || up > 11 || (b && c <= b.c)) continue;
        const eye = groundAt(ps, pq) + 1.6, top = Math.atan2(g - eye, 62); let open = true; // nothing higher between the lens and the sun, or beside the crest
        for (const off of [-0.25, 0, 0.25]) for (let d = 12; d < 700 && open; d *= 1.18) {
          const x = Math.sin(Math.atan2(sun.x, sun.z) + off), z = Math.cos(Math.atan2(sun.x, sun.z) + off);
          if (Math.atan2(groundAt(ps + x * d, pq + z * d) - eye, d) > top + (d < 90 ? 3 : 0.5) * D2R) open = false;
        }
        if (open) b = { c, s, q, g, up };
      }
      if (!b || b.c < 1.5) return null;
      T0 = camV(b.s, b.g - 1.5, b.q); H = 1.5; D = 62; h = hourFor(Math.atan2(b.up - 1.6, 62) / D2R + 1.2, true); // the sun just over it
    }
    const side = camV(sun.z, 0, -sun.x), arch = H > 5, dir = arch ? camV(-Math.sin(rumArch.yaw), 0, -Math.cos(rumArch.yaw)) : sun; // the arch square on
    if (arch) side.set(dir.z, 0, -dir.x);
    return { dur: 8, hour: [h, h + 0.05], look: 'gold', coc: 0.003, rays: 1.2, sway: 0.2, box: 45, at: (u) => {
      const p = T0.clone().addScaledVector(dir, -lerp(D, D * 0.8, u)).addScaledVector(side, lerp(-9, 5, u)); p.y = smoothGround(p.x, p.z, 4) + lerp(1.2, 3, u);
      return { p, l: T0.clone().add(camV(0, arch ? -1 : 1.5, 0)), f: T0, w: 50 };
    } };
  },
  home() { // to the door of the busiest home as the sun goes
    const t = busyOrder[0] || homes[0]; if (!t) return null; const h = hourFor(4, true);
    let best = null;
    for (const off of [0.35, -0.35, 0.1, -0.1, 0.65, -0.65]) {
      const a = t.rot + off, q0 = onGround(t.cx + Math.sin(a) * 21, t.cz + Math.cos(a) * 21, 1.6), c = (plotDist(q0.x, q0.z) < 0.5 ? 3 : 0) + (sightClear(q0, camV(t.cx, t.y + 1.4, t.cz), t.dep * 0.5 + 3) ? 0 : 4) + Math.abs(off);
      if (!best || c < best.c) best = { c, a };
    }
    return { dur: 8, hour: [h, h + 0.02], look: 'gold', coc: 0.006, rays: 0.8, sway: 0.5, box: 16, at: (u) => {
      const r = lerp(20, 11, easeInOut(u)), a = best.a + lerp(0.12, -0.05, u), s = t.cx + Math.sin(a) * r, q = t.cz + Math.cos(a) * r;
      return { p: camV(s, smoothGround(s, q, 1.5) + lerp(2.2, 1.3, u), q), l: camV(t.cx, t.y + t.top * 0.42, t.cz), f: camV(t.cx + Math.sin(t.rot) * 3, t.y + 1, t.cz + Math.cos(t.rot) * 3), w: 44 };
    } };
  },
  sheikh() { // one of them at work, close, the focus finding his face
    const h = hourFor(2.5, true), rank = { working: 0, waiting: 1, celebrating: 2 }; let best = null;
    for (const b of bots) {
      if (isDown(b)) continue;
      const hp = campGroup.worldToLocal(b.head.getWorldPosition(new THREE.Vector3())), y = b.home.rot + b.root.rotation.y;
      for (const off of [0.5, -0.5, 0.25, -0.25, 0.8, -0.8]) {
        const p = hp.clone().add(camV(Math.sin(y + off) * 2.7, 0.05, Math.cos(y + off) * 2.7)), c = (rank[b.status] ?? 3) + Math.abs(off) * 0.5 + (sightClear(p, hp, 0.45) ? 0 : 10);
        if (!best || c < best.c) best = { c, b, off, y, hp };
      }
    }
    if (!best) return null;
    const { b, off, y } = best, hp = best.hp.clone(), v = new THREE.Vector3();
    return { dur: 8, hour: [h, h + 0.01], look: 'gold', coc: 0.03, rays: 0, sway: 0.7, box: 6, at: (u, t, dt) => {
      campGroup.worldToLocal(b.head.getWorldPosition(v)); hp.lerp(v, Math.min(1, dt * 2.5));
      const a = y + off + lerp(0.08, -0.08, u), r = lerp(2.7, 2.0, easeInOut(u)), e = camV(Math.sin(a), 0, Math.cos(a)), side = camV(e.z, 0, -e.x), pull = easeInOut(clamp((t - 0.6) / 1.6, 0, 1));
      const p = hp.clone().addScaledVector(e, r); p.y += 0.04;
      return { p, l: hp.clone().addScaledVector(side, 0.16).add(camV(0, -0.12, 0)), f: p.clone().lerp(hp, lerp(0.3, 0.94, pull)), w: 32 };
    } };
  },
  dusk() { // lamps and fires in the blue hour
    const t = busyOrder[0] || homes[0]; if (!t) return null; const h = hourFor(-4.2, true); let best = null;
    for (const off of [0.45, -0.45, 0.6, -0.6, 0.25, -0.25]) {
      const a = t.rot + off, p = onGround(t.cx + Math.sin(a) * 12, t.cz + Math.cos(a) * 12, 0.8), c = (sightClear(p, camV(t.cx, t.y + 1.2, t.cz), t.dep * 0.5 + 3) ? 0 : 5) - Math.abs(off) * 0.4;
      if (!best || c < best.c) best = { c, a };
    }
    return { dur: 8, hour: [h, h + 0.03], look: 'dusk', coc: 0.008, rays: 0, sway: 0.4, box: 14, at: (u) => {
      const a = best.a + lerp(0.16, -0.16, u), r = lerp(11, 14, u), s = t.cx + Math.sin(a) * r, q = t.cz + Math.cos(a) * r;
      return { p: camV(s, smoothGround(s, q, 1.5) + lerp(0.7, 1.5, u), q), l: camV(t.cx, t.y + t.top * 0.4, t.cz), f: camV(t.cx + Math.sin(t.rot) * 3, t.y + 0.8, t.cz + Math.cos(t.rot) * 3), w: 48 };
    } };
  },
  fire() { // night, close: the fire on their faces against the blue dark
    let best = null;
    for (const h of homes) if (h.brazier && h.brazier.visible) for (const b of h.bots) {
      if (isDown(b)) continue;
      const hp = campGroup.worldToLocal(b.head.getWorldPosition(new THREE.Vector3())), f = campGroup.worldToLocal(h.brazier.getWorldPosition(new THREE.Vector3())), y = Math.atan2(f.x - hp.x, f.z - hp.z);
      for (const off of [0.55, -0.55, 0.85, -0.85, 0.3, -0.3]) {
        const p = hp.clone().add(camV(Math.sin(y + off) * 3, -0.25, Math.cos(y + off) * 3)), c = Math.hypot(f.x - hp.x, f.z - hp.z) + Math.abs(off) * 0.2 + (b.def.glasses ? 0.4 : 0) + (sightClear(p, hp, 0.45) ? 0 : 10);
        if (!best || c < best.c) best = { c, b, off, y, hp };
      }
    }
    if (!best) return null;
    const h = hourFor(-10, true), { b, off, y } = best, hp = best.hp.clone(), v = new THREE.Vector3();
    return { dur: 8, hour: [h, h + 0.02], look: 'ember', coc: 0.028, rays: 0, sway: 0.6, box: 6, at: (u, t, dt) => {
      campGroup.worldToLocal(b.head.getWorldPosition(v)); hp.lerp(v, Math.min(1, dt * 2.5));
      const a = y + off + lerp(-0.12, 0.12, u), r = lerp(3.1, 2.2, easeInOut(u)), side = camV(Math.cos(a), 0, -Math.sin(a));
      return { p: hp.clone().add(camV(Math.sin(a) * r, -0.22, Math.cos(a) * r)), l: hp.clone().addScaledVector(side, -Math.sign(off) * 0.2).add(camV(0, -0.14, 0)), f: hp, w: 34 };
    } };
  },
  moon() { // the long lens on the moon; the film ends here
    const v = moonriseShot(); if (!v) return null;
    const p = campGroup.worldToLocal(v.pos.clone()), l = campGroup.worldToLocal(v.tgt.clone()), D = p.distanceTo(l);
    if (sunAt(v.time).el > -4 * D2R) { // where the ground is low the moon is up before dark: wait for the night, and tilt from the camp up to it
      const h = hourFor(-7.5, true), az = sunAt(h).az + Math.PI + 0.15, d = new THREE.Vector3();
      return { dur: 11, hour: [h, h + 0.08], look: 'night', coc: 0, rays: 0, sway: 0.15, box: 60, at: (u) => {
        const e = easeInOut(clamp(u * 1.5, 0, 1)); dirFrom(lerp(1.5, 12.5, e) * D2R, az, d);
        return { p, l: p.clone().addScaledVector(toCampDir(d), 200), f: l, w: lerp(46, 38, e) };
      } };
    }
    return { dur: 11, hour: [v.time - 0.03, v.time + 0.05], look: 'night', coc: 0, rays: 0, sway: 0.06, box: 60, at: (u) => ({ p, l: l.clone().add(camV(0, D * Math.tan(lerp(0.3, 1.5, easeInOut(u)) * D2R), 0)), f: l, w: 13 }) };
  },
};
const FILM_CUT = ['dawn', 'fog', 'falcon', 'glide', 'caravan', 'race', 'storm', 'ridge', 'vista', 'home', 'sheikh', 'rain', 'dusk', 'fire', 'moon'];

// ---- the falcon the camera follows: a saker with real flight feathers, drawn once and cut out
let filmFalcon = null;
function flightFalcon() {
  if (filmFalcon) return filmFalcon;
  const feather = (x, x0, y0, a, len, wd, base, bars) => { // one feather, from its root outward
    x.save(); x.translate(x0, y0); x.rotate(a);
    x.beginPath(); x.moveTo(0, -wd * 0.35); x.bezierCurveTo(len * 0.3, -wd * 0.62, len * 0.85, -wd * 0.55, len, 0); x.bezierCurveTo(len * 0.85, wd * 0.6, len * 0.3, wd * 0.6, 0, wd * 0.35); x.closePath();
    x.fillStyle = base; x.fill(); x.save(); x.clip();
    x.fillStyle = 'rgba(222,190,146,.5)'; for (let i = 0; i < bars; i++) { x.beginPath(); x.ellipse(len * (0.2 + (0.72 * i) / bars), wd * 0.32, len * 0.022, wd * 0.36, 0.2, 0, 7); x.fill(); }
    x.restore(); x.strokeStyle = 'rgba(238,214,178,.55)'; x.lineWidth = 1.6; x.stroke();
    x.strokeStyle = 'rgba(30,18,8,.6)'; x.lineWidth = 1.4; x.beginPath(); x.moveTo(0, 0); x.lineTo(len * 0.97, 0); x.stroke(); x.restore();
  };
  const cut = (w, h, f) => { const t = canvasTex(w, h, f); return mat({ map: t, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.82, sheen: 0.3, sheenColor: '#d8b890', sheenRoughness: 0.6 }); };
  const wingM = cut(1024, 512, (x, w, h) => { // root at the left, tip at the right, leading edge at the top
    x.clearRect(0, 0, w, h);
    for (let i = 0; i < 12; i++) feather(x, 30 + i * 36, 170 - i * 3, 1.5 - i * 0.035, 265 - i * 5, 62, i % 2 ? '#5d432b' : '#664a30', 6); // secondaries
    for (let i = 0; i < 10; i++) feather(x, 455 + i * 9, 150 - i * 6, 1.05 - i * 0.108, 330 + i * 20, 54 - i * 1.5, i % 2 ? '#3f2d1d' : '#463322', 7); // primaries, fanning to the tip
    for (let r = 0; r < 5; r++) for (let i = 0; i < 24 - r * 2; i++) feather(x, 14 + i * 22 + (r % 2) * 11, 190 - r * 27 - i * 1.6, 1.25, 66 - r * 6, 36 - r * 3, r % 2 ? '#7a5a3a' : '#6d4f33', 1); // coverts
    x.fillStyle = '#80603f'; x.beginPath(); x.moveTo(0, 96); x.quadraticCurveTo(260, 40, 500, 74); x.quadraticCurveTo(570, 92, 590, 116); x.quadraticCurveTo(300, 84, 0, 134); x.fill();
  });
  const tailM = cut(256, 512, (x, w, h) => { x.clearRect(0, 0, w, h); for (const i of [-4, 4, -3, 3, -2, 2, -1, 1, 0]) feather(x, w / 2 + i * 7, 12, Math.PI / 2 - i * 0.075, 470 - Math.abs(i) * 14, 58, i % 2 ? '#6b4d30' : '#775637', 9); });
  const backM = mat({ map: canvasTex(256, 256, (x, w, h) => { x.fillStyle = '#73533a'; x.fillRect(0, 0, w, h); for (let j = 0; j < 14; j++) for (let i = 0; i < 14; i++) feather(x, i * 19 + (j % 2) * 9, 256 - j * 19, -Math.PI / 2, -24, 18, j % 2 ? '#6a4b32' : '#7d5c40', 0); }), roughness: 0.85, sheen: 0.3, sheenColor: '#d8b890', sheenRoughness: 0.6 });
  const buff = mat({ color: '#dcc6a2', roughness: 0.85 }), dark = mat({ color: '#2a1c12', roughness: 0.4 }), g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.LatheGeometry([[0, -0.2], [0.018, -0.19], [0.036, -0.13], [0.053, -0.03], [0.058, 0.04], [0.05, 0.1], [0.036, 0.135], [0.03, 0.15], [0, 0.155]].map(([r, y]) => new THREE.Vector2(r, y)), 28).rotateX(Math.PI / 2), backM); body.scale.y = 0.86; g.add(body);
  g.add(ball(buff, 0.05, 0.036, 0.13, 0, -0.016, 0.0));
  const head = new THREE.Group(); head.position.set(0, 0.012, 0.165); g.add(head);
  head.add(ball(buff, 0.031, 0.03, 0.036), ball(backM, 0.03, 0.02, 0.034, 0, 0.013, -0.004));
  for (const sx of [-1, 1]) head.add(ball(dark, 0.0065, 0.0065, 0.0065, sx * 0.026, 0.004, 0.014), ball(dark, 0.004, 0.014, 0.007, sx * 0.027, -0.013, 0.012));
  { const bk = new THREE.Mesh(new THREE.ConeGeometry(0.0095, 0.03, 10), dark); bk.rotation.x = Math.PI / 2 + 0.55; bk.position.set(0, -0.007, 0.042); head.add(bk); }
  const tail = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.2, 4, 4).rotateX(-Math.PI / 2).rotateY(Math.PI).translate(0, 0.002, -0.25), tailM); g.add(tail);
  { const p = tail.geometry.attributes.position, uv = tail.geometry.attributes.uv; for (let i = 0; i < p.count; i++) { const z = p.getZ(i); uv.setY(i, clamp((z + 0.35) / 0.2, 0, 1)); p.setX(i, p.getX(i) * lerp(1.5, 0.75, clamp((z + 0.35) / 0.2, 0, 1))); } }
  const wings = [], IN = 0.2, OUT = 0.27;
  for (const sx of [-1, 1]) {
    const inner = new THREE.Group(), outer = new THREE.Group(); inner.position.set(sx * 0.035, 0.018, 0.05); outer.position.set(sx * IN, 0, 0); inner.add(outer); g.add(inner);
    const part = (len, u0, u1) => {
      const w = new THREE.PlaneGeometry(len, 0.22, 10, 6), p = w.attributes.position, uv = w.attributes.uv;
      for (let i = 0; i < p.count; i++) { const f = p.getX(i) / len + 0.5, c = p.getY(i) / 0.22 + 0.5; uv.setXY(i, lerp(u0, u1, f), c); p.setXYZ(i, sx * f * len, 0.012 * Math.sin(c * Math.PI) , (c - 1) * 0.22 + 0.05); }
      w.computeVertexNormals(); return new THREE.Mesh(w, wingM);
    };
    inner.add(part(IN, 0, IN / (IN + OUT))); outer.add(part(OUT, IN / (IN + OUT), 1)); wings.push({ inner, outer, sx });
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return (filmFalcon = { g, head, wings, tail });
}
function flapFalcon(F, t) { // a few strong beats, then a long glide
  const beat = smooth(-0.15, 0.3, Math.sin(t * 1.25 + 0.9)), ph = t * 15, a = beat * Math.sin(ph) * 0.62 + (1 - beat) * 0.1, b = beat * Math.sin(ph - 0.9) * 0.55 - (1 - beat) * 0.05 + 0.04 * sn(t * 3, 1.1);
  for (const w of F.wings) { w.inner.rotation.set(0, -w.sx * 0.12, w.sx * a); w.outer.rotation.set(0, w.sx * lerp(0.42, 0.2, beat), w.sx * b); }
  F.tail.rotation.z = 0.12 * sn(t * 1.1, 6.2); F.head.rotation.y = 0.3 * sn(t * 0.6, 2.4); F.head.rotation.x = 0.12;
}

function filmSize(on) { // the lens needs the scene's depth, which the everyday picture does without (unless there's weather)
  on = on || wxAny();
  composer.reset(new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, ...(on ? { depthTexture: new THREE.DepthTexture(4, 4) } : {}) }));
  if (on) composer.renderTarget2.depthTexture = new THREE.DepthTexture(4, 4); // a cloned one shares its memory with the first, and each pass would overwrite the scene's
  filmPass.enabled = on;
  setRenderScale(renderScale);
  if (!on) { sceneDepth = null; filmPass.rt.dispose(); }
}
const viewW = () => (film && film.size ? film.size[0] : innerWidth), viewH = () => (film && film.size ? film.size[1] : innerHeight);
function startFilm(opts = {}) {
  if (film || placeBusy || !homes.length) return false;
  film = { names: opts.only || FILM_CUT, i: -1, t: 0, all: 0, shot: null, done: new Set(), wind: 0, cues: [], sound: null, size: opts.size || null, over: false, onEnd: opts.onEnd || null,
    keep: { pos: camera.position.clone(), tgt: controls.target.clone(), fov: camera.fov, h: timeTween ? ((timeTween.to % 24) + 24) % 24 : timeH, rs: renderScale } };
  if (camTween) { film.keep.pos = camTween.p1; film.keep.tgt = camTween.t1; film.keep.fov = camTween.f1; controls.maxPolarAngle = camTween.polar; }
  camTween = null; timeTween = null; cycling = false; updateCycleBtn();
  controls.enabled = false;
  document.body.classList.add('film');
  if (film.size) { renderScale = 1; camera.aspect = film.size[0] / film.size[1]; }
  filmSize(true);
  nextShot();
  return !!film;
}
function nextShot() {
  if (film.shot) { film.done.add(film.name); if (film.shot.end) film.shot.end(); film.shot = null; }
  for (const x of LIFE ? LIFE.quads : []) if (x.day && x.day !== x.mode) { x.mode = x.day; x.was = null; x.slow = 1; } // up again, if the weather had them lying down
  if (LIFE && LIFE.race) { LIFE.race.slow = 1; for (const x of LIFE.race.camels) { x.mode = 'run'; x.was = null; x.v = Math.max(x.v, LIFE.race.speed); } }
  while (++film.i < film.names.length) {
    const h = timeH; let s = null;
    try { s = FILM_SHOTS[film.names[film.i]](); } catch (e) { console.warn('film: skipped', film.names[film.i], e); }
    timeH = h;
    if (!s) continue;
    film.shot = s; film.t = 0; film.name = film.names[film.i]; film.last = !film.names.slice(film.i + 1).length;
    updateWeather(0); if (wxAny()) updateCanopies(0);
    timeH = s.hour[0]; applyTime(); lastEnv = -1e9; // a cut: the light is there at once
    if (film.size) film.cues.push({ name: film.name, t: film.all });
    else if (actx) { try { film.sound = film.sound || filmSound(actx, actx.destination); film.sound.cut(film.name, actx.currentTime + 0.03, s.dur); } catch (e) { console.warn('film: no sound', e); } }
    return;
  }
  endFilm(true);
}
function endFilm(done) {
  if (!film) return;
  const f = film; film = null; WX.bolt = null; WX.flash = 0; updateWeather(0);
  if (f.shot && f.shot.end) f.shot.end();
  if (f.sound) f.sound.stop(actx.currentTime, done ? 2.5 : 0.5);
  document.body.classList.remove('film');
  if (filmCv) filmCv.getContext('2d').clearRect(0, 0, filmCv.width, filmCv.height);
  camera.up.set(0, 1, 0); camera.aspect = innerWidth / innerHeight; camera.fov = f.keep.fov; camera.updateProjectionMatrix();
  camera.position.copy(f.keep.pos); controls.target.copy(f.keep.tgt); controls.enabled = true; controls.update();
  timeH = f.keep.h; timeChanged = true; lastEnv = -1e9;
  renderScale = f.keep.rs; filmSize(false);
  Object.assign(grade.uniforms.uFilm, { value: 0 }); grade.uniforms.uBars.value.set(0, 0); grade.uniforms.uFade.value = 1;
  grade.uniforms.uRes.value.set(innerWidth, innerHeight);
  if (f.onEnd) f.onEnd(done);
}
const filmA = new THREE.Vector3(), filmB = new THREE.Vector3();
function filmFrame(dt) { // the camera, the lens and the grade for this frame; false once the film is over
  film.t += dt; film.all += dt;
  if (film.t >= film.shot.dur) { nextShot(); if (!film) return false; }
  const S = film.shot, u = clamp(film.t / S.dur, 0, 1), W = viewW(), H = viewH(), asp = W / H;
  const fr = asp < 1.25 ? 1.25 : FILM_ASPECT; // on a phone held upright, a taller frame
  const c = S.at(u, film.t, dt), k = S.sway * 0.0035, w2 = Math.tan((c.w * D2R) / 2);
  timeH = lerp(S.hour[0], S.hour[1], u); timeChanged = true;
  camera.position.copy(campToWorld(c.p.x, c.p.y, c.p.z));
  camera.position.y = Math.max(camera.position.y, duneHeight(camera.position.x, camera.position.z) + 0.35);
  controls.target.copy(campToWorld(c.f.x, c.f.y, c.f.z)); // the shadows and the ambient occlusion centre on the subject
  camera.fov = (2 * Math.atan(w2 / Math.min(asp, FILM_ASPECT))) / D2R; camera.updateProjectionMatrix();
  camera.up.set(0, 1, 0); camera.lookAt(campToWorld(c.l.x, c.l.y, c.l.z));
  camera.rotateY(k * sn(film.all * 0.55, 3.1) + k * 0.35 * sn(film.all * 1.7, 8.2)); camera.rotateX(k * sn(film.all * 0.6, 12.4) + k * 0.35 * sn(film.all * 1.9, 5.5)); // a held camera is never quite still
  camera.updateMatrixWorld();
  const L = filmPass.m.uniforms;
  L.uNear.value = camera.near; L.uFar.value = camera.far; L.uCoc.value = S.coc;
  L.uFocus.value = Math.max(0.2, -filmA.copy(controls.target).applyMatrix4(camera.matrixWorldInverse).z);
  const sun = filmB.copy(sunDir).multiplyScalar(1000).add(camera.position), front = -filmA.copy(sun).applyMatrix4(camera.matrixWorldInverse).z / 1000;
  sun.project(camera); L.uSun.value.set(sun.x * 0.5 + 0.5, sun.y * 0.5 + 0.5);
  const off = Math.max(Math.abs(sun.x), Math.abs(sun.y));
  L.uRays.value = S.rays * smooth(0.1, 0.4, front) * smooth(2.2, 1.0, off) * smooth(-2, 1, sunDir.y / D2R) * 0.55;
  L.uStorm.value = c.storm ? 1 : 0; film.wind = c.wind || 0;
  { const B = S.bolts && S.bolts.find((b) => film.t >= b.t && film.t < b.t + 0.9); WX.bolt = B ? { ...B, t: 0 } : null; WX.flash = B ? flashAt(film.t - B.t) : 0; }
  if (c.storm) {
    const o = c.storm; L.uSW.value.set(o.x, o.z, o.front); L.uSH.value.set(o.y, o.h); L.uT.value = film.all;
    L.uIP.value.copy(camera.projectionMatrixInverse); L.uCW.value.copy(camera.matrixWorld); stormLight(L);
  }
  L.uRayCol.value.copy(U.uSunGlow.value).lerp(tmpC.set('#ffe2b0'), 0.5);
  const G = grade.uniforms, K = FILM_LOOKS[S.look];
  G.uFilm.value = 1; G.uLo.value.set(...K[0]); G.uHi.value.set(...K[1]); G.uSat.value = K[2]; G.uCon.value = K[3]; G.uExp.value = K[4];
  G.uBars.value.set(0, asp < fr ? (1 - asp / fr) / 2 : 0); G.uRes.value.set(W, H);
  const first = film.i === 0 || film.all === film.t;
  G.uFade.value = (first ? smooth(0, 1.6, film.t) : 1) * (film.last ? 1 - smooth(S.dur - 2, S.dur - 0.15, film.t) : 1);
  film.titles = { bars: G.uBars.value.y, title: first && film.name === 'dawn' ? smooth(2, 3.6, film.t) * (1 - smooth(7, 8.6, film.t)) : 0,
    end: film.last && film.name === 'moon' ? smooth(3.5, 5, film.t) * (1 - smooth(S.dur - 1.6, S.dur - 0.4, film.t)) : 0 };
  return true;
}
function drawTitles(g, w, h) { // the title and the end card, on the screen or into the recording
  const T0 = film && film.titles; if (!T0) return;
  const fh = h * (1 - 2 * T0.bars), k = Math.min(fh, w / 1.6), cy = h / 2;
  g.save(); g.textAlign = 'center'; g.textBaseline = 'middle'; g.shadowColor = 'rgba(50,20,5,.75)'; g.shadowBlur = k * 0.035;
  const line = (txt, y, px, sp, a, font = 'Marcellus, "Times New Roman", serif') => {
    g.globalAlpha = a; g.fillStyle = '#fff6e6'; g.font = `${px}px ${font}`;
    if ('letterSpacing' in g) g.letterSpacing = `${sp * px}px`;
    g.fillText(txt, w / 2 + (sp * px) / 2, y);
  };
  if (T0.title > 0.002) { line('DESERT COLONY', cy - k * 0.03, k * 0.105, 0.34, T0.title); line(PL.label.toUpperCase(), cy + k * 0.1, k * 0.038, 0.5, T0.title); }
  if (T0.end > 0.002) {
    const n = (colony && colony.counts && colony.counts.sessions) || bots.length, m = homes.length;
    line(`${m} ${m === 1 ? 'home' : 'homes'}, ${n} ${n === 1 ? 'session' : 'sessions'}`.toUpperCase(), cy + fh * 0.26, k * 0.042, 0.4, T0.end);
    line('EVERY HOME A REPO, EVERY SHEIKH AN AGENT', cy + fh * 0.345, k * 0.022, 0.35, T0.end * 0.8);
  }
  g.restore();
}
function drawFilmOverlay() {
  if (film.size) return;
  const p = Math.min(devicePixelRatio || 1, 2), w = Math.round(innerWidth * p), h = Math.round(innerHeight * p), g = filmCv.getContext('2d');
  if (filmCv.width !== w || filmCv.height !== h) { filmCv.width = w; filmCv.height = h; }
  g.clearRect(0, 0, w, h); drawTitles(g, w, h);
}

// ---- the film's sound: an original score and the place itself, all made here from oscillators and noise. One player
// serves both the screen (each shot cued as it is cut to) and the recording (all of it rendered at once afterwards).
const SR = 48000, sndBufs = {};
function sndBuf(name, secs, fill, chans = 1) {
  if (!sndBufs[name]) { const b = new AudioBuffer({ length: Math.round(secs * SR), sampleRate: SR, numberOfChannels: chans }); for (let c = 0; c < chans; c++) fill(b.getChannelData(c), c); sndBufs[name] = b; }
  return sndBufs[name];
}
const HIJAZ = [0, 1, 4, 5, 7, 8, 10];
const note = (d, o = 0) => 146.83 * Math.pow(2, (HIJAZ[((d % 7) + 7) % 7] + 12 * Math.floor(d / 7)) / 12 + o); // degree of the scale on D, and octaves up or down
function filmSound(ctx, dest) {
  const master = ctx.createGain(), comp = ctx.createDynamicsCompressor(), wet = ctx.createConvolver(), wetG = ctx.createGain();
  master.gain.value = 0.85; comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.01; comp.release.value = 0.3;
  const irLen = Math.round(ctx.sampleRate * 3.4), ir = new AudioBuffer({ length: irLen, sampleRate: ctx.sampleRate, numberOfChannels: 2 }); // a wide, open space
  for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); let lp = 0; for (let i = 0; i < irLen; i++) { const u = i / irLen; lp += ((Math.random() * 2 - 1) - lp) * lerp(0.75, 0.12, Math.sqrt(u)); d[i] = lp * Math.pow(1 - u, 3.2) * Math.min(1, i / 400); } }
  wet.buffer = ir; wetG.gain.value = 0.9; wet.connect(wetG).connect(master); master.connect(comp).connect(dest);
  const white = sndBuf('white', 3, (d) => { for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; });
  const brown = sndBuf('brown', 7, (d) => { let b = 0; for (let i = 0; i < d.length; i++) { b = 0.985 * b + 0.015 * (Math.random() * 2 - 1); d[i] = b * 6 * Math.min(1, i / 4000, (d.length - i) / 4000); } }, 2);
  const crackle = sndBuf('crackle', 6, (d) => { for (let k = 0; k < 90; k++) { const at = Math.floor(Math.random() * (d.length - 3000)), a = Math.pow(Math.random(), 3) * 0.9 + 0.05, dec = 60 + Math.random() * 500; for (let i = 0; i < dec * 6 && at + i < d.length; i++) d[at + i] += (Math.random() * 2 - 1) * a * Math.exp(-i / dec); } });
  const gainTo = (v, pan, outs) => { const g = ctx.createGain(); g.gain.value = v; let o = g; if (pan) { o = ctx.createStereoPanner(); o.pan.value = pan; g.connect(o); } for (const [n, k] of outs) { if (k === 1) o.connect(n); else { const s2 = ctx.createGain(); s2.gain.value = k; o.connect(s2).connect(n); } } return g; };
  const M = (v, pan = 0, w = 0.35) => gainTo(v, pan, [[master, 1], [wet, w]]);
  const noise = (buf, t, dur, type, f, Q, out, loop = false, off = 0) => { const n = ctx.createBufferSource(), fl = ctx.createBiquadFilter(); n.buffer = buf; n.loop = loop; fl.type = type; fl.frequency.value = f; fl.Q.value = Q; n.connect(fl).connect(out); n.start(t, off); n.stop(t + dur); return { n, fl }; };
  const env = (g, t, a, v, hold, r) => { g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + a); g.gain.setValueAtTime(v, t + a + hold); g.gain.exponentialRampToValueAtTime(0.0001, t + a + hold + r); };
  // the instruments
  const oud = (f, t, v = 0.5, pan = -0.15) => { // a plucked double course: a burst of noise going round a delay the length of the string
    const b = sndBuf('oud' + f.toFixed(1), 2.6, (d) => {
      const N = SR / f; for (const [det, amp] of [[1, 1], [1.0035, 0.8]]) {
        const L = Math.round(N / det), r = new Float32Array(L); let lp = 0; for (let i = 0; i < L; i++) { lp += ((Math.random() * 2 - 1) - lp) * 0.42; r[i] = lp; } const c = r.slice(), pk = Math.floor(L * 0.22); for (let i = 0; i < L; i++) r[i] = c[i] - c[(i + pk) % L] * 0.8;
        let j = 0, damp = Math.pow(0.001, 1 / (f * 2.3)); for (let i = 0; i < d.length; i++) { const k = (j + 1) % L, y = r[j]; d[i] += y * amp; r[j] = damp * (0.62 * y + 0.38 * r[k]); j = k; }
      }
      let m = 0; for (const x of d) m = Math.max(m, Math.abs(x)); for (let i = 0; i < d.length; i++) d[i] *= (0.9 / m) * Math.min(1, (d.length - i) / 6000);
    });
    const n = ctx.createBufferSource(), body = ctx.createBiquadFilter(), g = M(v * 1.25, pan, 0.3); n.buffer = b; body.type = 'peaking'; body.frequency.value = 210; body.gain.value = 6; body.Q.value = 0.9; n.connect(body).connect(g); n.start(t);
  };
  const ney = (line, t0, v = 0.2, pan = 0.12) => { // a reed flute: one breath over a whole phrase, sliding from note to note. line: [note, beats from the start, length]
    const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = M(0, pan, 0.8), lp = ctx.createBiquadFilter(), vib = ctx.createOscillator(), vg = ctx.createGain(), h = ctx.createGain();
    const end = t0 + Math.max(...line.map((l) => l[1] + l[2])) + 1; o.type = 'sine'; o2.type = 'triangle'; h.gain.value = 0.45; lp.type = 'lowpass'; lp.frequency.value = 2100;
    const br = ctx.createGain(), bn = noise(white, t0, end - t0, 'bandpass', line[0][0] * 2, 3, br, true); br.gain.value = 0.16; br.connect(lp);
    vib.frequency.value = 5.1; vg.gain.value = 0; vib.connect(vg); vg.connect(o.detune); vg.connect(o2.detune); o.connect(lp); o2.connect(h).connect(lp); lp.connect(g);
    g.gain.setValueAtTime(0.0001, t0);
    line.forEach(([f, at, len], i) => { const t = t0 + at, gl = i ? 0.09 : 0.001; for (const x of [o, o2]) { if (!i) x.frequency.setValueAtTime(f * 0.97, t); x.frequency.setTargetAtTime(f, t, gl); } bn.fl.frequency.setTargetAtTime(f * 2, t, gl);
      g.gain.setTargetAtTime(v, t, i ? 0.05 : 0.16); g.gain.setTargetAtTime(v * 0.72, t + len * 0.45, len * 0.4); vg.gain.setTargetAtTime(4, t, 0.05); vg.gain.setTargetAtTime(17, t + Math.min(len * 0.5, 0.7), 0.3);
      const nx = line[i + 1]; if (!nx || nx[1] > at + len + 0.05) g.gain.setTargetAtTime(0.0001, t + len, 0.18); });
    for (const x of [o, o2, vib]) { x.start(t0); x.stop(end + 0.5); }
  };
  const drum = (t, k, v = 0.6, pan = 0) => { // a frame drum: 'd' the deep stroke in the middle, 't' the bright one at the rim, 'B' a big one
    const deep = k !== 't', g = M(0, pan, k === 'B' ? 0.7 : 0.3), o = ctx.createOscillator(), len = k === 'B' ? 1.7 : deep ? 0.5 : 0.14;
    o.frequency.setValueAtTime(k === 'B' ? 92 : deep ? 118 : 310, t); o.frequency.exponentialRampToValueAtTime(k === 'B' ? 36 : deep ? 64 : 230, t + (k === 'B' ? 0.32 : 0.09));
    env(g, t, 0.003, v * (deep ? 0.95 : 0.28), 0, len); o.connect(g); o.start(t); o.stop(t + len + 0.1);
    const s2 = M(0, pan, 0.3); env(s2, t, 0.001, v * (deep ? 0.12 : 0.34), 0, deep ? 0.05 : 0.09); noise(white, t, 0.2, deep ? 'lowpass' : 'bandpass', deep ? 700 : 2900, 0.8, s2, false, Math.random() * 2);
  };
  const pad = (fs, t, dur, v = 0.09, c0 = 500, c1 = 1100, a = 1.8, r = 2.6) => { // strings: every note a few players, not quite together
    const g = M(0, 0, 0.6), lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.4; lp.frequency.setValueAtTime(c0, t); lp.frequency.linearRampToValueAtTime(c1, t + dur * 0.7); lp.connect(g);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + a); g.gain.setValueAtTime(v, Math.max(t + dur, t + a)); g.gain.linearRampToValueAtTime(0.0001, Math.max(t + dur, t + a) + r);
    for (const f of fs) for (const [det, p] of [[-7, -0.6], [1, 0], [8, 0.6]]) { const o = ctx.createOscillator(), sp = ctx.createStereoPanner(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det + (Math.random() - 0.5) * 3; sp.pan.value = p; o.connect(sp).connect(lp); o.start(t); o.stop(Math.max(t + dur, t + a) + r + 0.05); }
  };
  const horn = (f, t, v = 0.3) => { // a low brass blast that opens up
    const g = M(0, 0, 0.8), lp = ctx.createBiquadFilter(), sh = ctx.createWaveShaper(); sh.curve = Float32Array.from({ length: 257 }, (_, i) => Math.tanh((i / 128 - 1) * 2.6)); lp.type = 'lowpass'; lp.frequency.setValueAtTime(110, t); lp.frequency.exponentialRampToValueAtTime(980, t + 0.5); lp.frequency.exponentialRampToValueAtTime(160, t + 2.6);
    env(g, t, 0.12, v, 0.7, 2.2); const mx = ctx.createGain(); mx.gain.value = 0.3; mx.connect(sh).connect(lp).connect(g); for (const d of [-9, 0, 7]) for (const k of [1, 0.5]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f * k; o.detune.value = d; o.connect(mx); o.start(t); o.stop(t + 3.3); }
  };
  const D = note(0), A = note(4);
  const riff = (seq, t, beat, n, v) => { for (let i = 0; i < n; i++) { const x = seq[i % seq.length]; if (x !== null) oud(note(x), t + i * beat, v * (i % 4 ? 0.75 : 1) * (0.9 + Math.random() * 0.2)); } };
  const beat = (pat, t, step, n, v) => { for (let i = 0; i < n; i++) { const c = pat[i % pat.length]; if (c !== '-') drum(t + i * step + Math.random() * 0.008, c, v * (0.85 + Math.random() * 0.25), c === 't' ? 0.2 : -0.05); } };
  // the place: each of these plays into the shot's own bus, which closes at the cut
  const place = (bus) => {
    const B = (v, pan = 0) => gainTo(v, pan, [[bus, 1], [wet, 0.12]]);
    return {
      wind(t, d, v0, v1, f0, f1) { for (const [k, p, m] of [[1, -0.3, 1], [2.3, 0.4, 0.4]]) { const g = B(v0 * m, p), { fl } = noise(brown, t, d * 1.6 + 2, 'bandpass', f0 * k, k > 2 ? 1.6 : 0.6, g, true, k); let u = 0; g.gain.setValueAtTime(v0 * m, t); while (u < d * 1.5) { u += 0.5 + Math.random() * 0.8; const e = Math.min(u / d, 1), gu = 0.65 + Math.random() * 0.6; g.gain.linearRampToValueAtTime(lerp(v0, v1, e) * m * gu, t + u); fl.frequency.linearRampToValueAtTime(lerp(f0, f1, e) * k * (0.8 + gu * 0.25), t + u); } } },
      hooves(t, d, n, rate, v) { for (let c = 0; c < n; c++) { const ph = Math.random(), p = (c / Math.max(n - 1, 1) - 0.5) * 1.1, r = rate * (0.95 + Math.random() * 0.1); for (let i = 0; i < (d * 1.15 + 0.5) * r; i++) for (const o of [0, 0.17, 0.42, 0.6]) { const at = t + (i + ph + o) / r, g = B(0, p); env(g, at, 0.004, v * (0.5 + Math.random() * 0.6), 0, 0.1); noise(brown, at, 0.16, 'lowpass', 190 + Math.random() * 160, 1.4, g, false, Math.random() * 6); } } },
      fire(t, d, v) { noise(crackle, t, d * 1.6 + 2, 'highpass', 900, 0.4, B(v * 0.55, 0.15), true, Math.random() * 4); noise(brown, t, d * 1.6 + 2, 'lowpass', 260, 0.5, B(v * 0.5), true, 1); },
      cloth(t, d, v) { let u = 0.2; while (u < d * 1.2) { const at = t + u, n = 1 + Math.floor(Math.random() * 3); for (let k = 0; k < n; k++) { const g = B(0, (Math.random() - 0.5) * 1.2); env(g, at + k * 0.09, 0.02, v * (0.4 + Math.random() * 0.6), 0, 0.12 + Math.random() * 0.1); noise(brown, at + k * 0.09, 0.4, 'bandpass', 260 + Math.random() * 380, 0.8, g, false, Math.random() * 6); } u += 0.5 + Math.random() * 1.6; } },
      bells(t, d, v) { for (let u = 0.3; u < d * 1.2; u += 0.62 + Math.random() * 0.12) for (const [r, a, l] of [[1, 1, 0.7], [2.76, 0.5, 0.35], [5.4, 0.22, 0.16]]) { const o = ctx.createOscillator(), g = B(0, 0.3 * Math.sin(u * 2)); o.frequency.value = (Math.round(u) % 2 ? 610 : 548) * r; env(g, t + u, 0.002, v * a, 0, l); o.connect(g); o.start(t + u); o.stop(t + u + l + 0.1); } },
      steps(t, d, n, v) { for (let c = 0; c < n; c++) for (let u = Math.random() * 0.5; u < d * 1.2; u += 0.52 + Math.random() * 0.06) { const g = B(0, (c / n - 0.5)); env(g, t + u, 0.03, v * (0.5 + Math.random() * 0.5), 0, 0.14); noise(white, t + u, 0.25, 'bandpass', 420 + Math.random() * 300, 0.7, g, false, Math.random() * 2); } },
      wings(t, d, v) { for (let u = 0; u < d * 1.1; u += 0.419) { if (Math.sin(u * 1.25 + 0.9) < 0.1) continue; const g = B(0); env(g, t + u, 0.06, v, 0, 0.16); noise(brown, t + u, 0.3, 'bandpass', 420, 0.8, g, false, Math.random() * 6); } }, // in time with the falcon's own beats
      rain(t, d, v) { for (const [f, q, k, p] of [[1500, 0.3, 0.6, -0.4], [5200, 0.5, 0.35, 0.45], [420, 0.8, 0.5, 0]]) noise(white, t, d * 1.6 + 2, 'bandpass', f, q, B(v * k, p), true, k * 3); },
      thunder(t, v) { thunder(ctx, B(1), t, v); },
      cry(t, v) { for (let k = 0; k < 4; k++) { const o = ctx.createOscillator(), g = gainTo(0, 0.2, [[bus, 1], [wet, 0.9]]), at = t + k * 0.23; o.type = 'triangle'; o.frequency.setValueAtTime(2050, at); o.frequency.linearRampToValueAtTime(2500, at + 0.05); o.frequency.exponentialRampToValueAtTime(1750, at + 0.19); env(g, at, 0.02, v * (1 - k * 0.15), 0.06, 0.12); o.connect(g); o.start(at); o.stop(at + 0.3); } },
      crickets(t, d, v) { for (const [f, p, r] of [[4300, -0.6, 2.1], [4750, 0.5, 1.7]]) { const o = ctx.createOscillator(), g = B(0, p); o.frequency.value = f; for (let u = Math.random(); u < d * 1.3; u += r * 0.36 + Math.random() * 0.12) for (let k = 0; k < 3; k++) { const at = t + u + k * 0.052; g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(v, at + 0.012); g.gain.linearRampToValueAtTime(0, at + 0.036); } o.connect(g); o.start(t); o.stop(t + d * 1.5 + 1); } },
    };
  };
  const N = (d, o) => note(d, o), theme = (o) => [[N(4, o), 0, 1.5], [N(5, o), 1.5, 0.45], [N(4, o), 1.95, 1.2], [N(3, o), 3.2, 0.4], [N(2, o), 3.6, 0.9], [N(1, o), 4.5, 0.5], [N(0, o), 5, 2]];
  const SCORE = {
    dawn(t, d, P) { P.wind(t, d, 0.12, 0.2, 330, 420); pad([D / 2, A / 2], t, d - 1, 0.075, 180, 620, 4, 3.5); drum(t + 2.2, 'B', 0.8); ney([[N(4, 1), 0, 1.7], [N(5, 1), 1.7, 0.4], [N(4, 1), 2.1, 1.5], [N(3, 1), 3.8, 0.4], [N(2, 1), 4.2, 2.6]], t + 3, 0.15); pad([N(4), N(7)], t + 5.5, d - 6.5, 0.04, 500, 1500, 2.5, 3); drum(t + d - 2, 'd', 0.5); drum(t + d - 1, 'd', 0.7); },
    fog(t, d, P) { P.wind(t, d, 0.06, 0.08, 260, 280); P.bells(t, d, 0.007); pad([D / 2, A / 2, N(4)], t, d - 1, 0.06, 240, 760, 2, 2.8); ney([[N(2, 1), 0, 1.6], [N(3, 1), 1.6, 0.4], [N(2, 1), 2, 1], [N(1, 1), 3, 0.5], [N(0, 1), 3.5, 2.6]], t + 1, 0.13); },
    rain(t, d, P) { P.rain(t, d, 0.2); P.wind(t, d, 0.1, 0.14, 300, 360); P.fire(t, d, 0.2); P.thunder(t + 3.1, 0.75); P.thunder(t + 7, 0.5); riff([0, null, null, 4, null, null, 3, null, 2, null, null, 1, null, null, 0], t + 0.5, 0.5, 15, 0.42); pad([D / 2, A / 2, N(3)], t, d - 1, 0.05, 220, 620, 1.6, 2.6); },
    falcon(t, d, P) { P.wind(t, d, 0.3, 0.42, 520, 760); P.wings(t, d, 0.5); P.cry(t + 1.1, 0.05); pad([D / 2, D, A], t, d - 0.5, 0.075, 500, 2300, 0.6, 2.2); beat('d--td-t-', t, 0.3125, 25, 0.42); ney([[N(7, 1), 0, 1.3], [N(6, 1), 1.3, 0.4], [N(5, 1), 1.7, 0.4], [N(4, 1), 2.1, 1.6], [N(5, 1), 3.9, 0.5], [N(6, 1), 4.4, 0.5], [N(7, 1), 4.9, 2.2]], t + 0.8, 0.13); drum(t, 'B', 0.75); },
    glide(t, d, P) { P.wind(t, d, 0.16, 0.12, 380, 340); riff([0, 4, 7, 4, 1, 4, 8, 4, 0, 4, 7, 9, 8, 7, 5, 4], t + 0.1, 0.357, 22, 0.5); pad([D / 2, A / 2], t, d, 0.05, 300, 700, 1, 2); beat('d---t---', t, 0.357, 22, 0.24); },
    caravan(t, d, P) { P.wind(t, d, 0.1, 0.14, 340, 380); P.bells(t, d, 0.035); P.steps(t, d, 3, 0.14); beat('dd-td-t-', t, 0.341, 23, 0.46); riff([0, null, 2, 3, 4, 3, 2, 1, 0, null, 4, 5, 4, 3, 2, null], t + 0.02, 0.341, 23, 0.55); pad([D / 2], t, d, 0.06, 260, 420, 0.8, 2); },
    race(t, d, P) { P.hooves(t, d, 6, 2.1, 0.62); P.wind(t, d, 0.14, 0.18, 520, 600); beat('dt-td-tt', t, 0.2174, 32, 0.72); beat('d---d---', t, 0.2174, 32, 0.5); riff([0, 0, 1, 0, 2, 0, 1, 0, 3, 3, 2, 1, 2, 1, 0, null], t, 0.2174, 32, 0.46); pad([D / 2, D], t, d - 0.4, 0.06, 500, 1700, 0.4, 1); },
    storm(t, d, P) { P.wind(t, d - 1, 0.18, 1.5, 230, 620); P.cloth(t + 2, d - 3, 0.7); pad([D / 4, D / 2, N(1) / 2], t, d - 1.2, 0.09, 140, 2400, 2.5, 1.2); pad([N(4), N(5), N(8)], t + 4, d - 5.2, 0.05, 300, 3600, 4, 0.8); for (const [u, f, v] of [[0.2, D / 2, 0.2], [3.5, N(1) / 2, 0.26], [6.4, D / 2, 0.32], [8.6, N(1) / 2, 0.36]]) { horn(f, t + u, v); drum(t + u, 'B', 0.7 + u * 0.05); } let u = 4, g = 0.6; while (u < d - 1.6) { drum(t + u, 'd', 0.3 + u * 0.05, (Math.random() - 0.5) * 0.5); u += g; g = Math.max(0.12, g * 0.9); } },
    ridge(t, d, P) { P.wind(t, d, 0.2, 0.13, 420, 320); P.bells(t, d, 0.009); ney(theme(1), t + 0.5, 0.17); pad([D / 2, A / 2, N(2)], t, 3.4, 0.065, 500, 1400, 0.9, 1.6); pad([N(5, -1), D, N(3)], t + 3.4, 1.8, 0.065, 900, 1500, 1, 1.4); pad([D / 2, A / 2, D], t + 5.4, d - 5.4, 0.07, 1100, 600, 1, 2.6); drum(t + 0.05, 'B', 0.55); drum(t + 5.4, 'B', 0.4); },
    vista(t, d, P) { P.wind(t, d, 0.2, 0.26, 360, 480); pad([D / 2, A / 2, N(2), N(4)], t, d - 1.5, 0.06, 420, 1900, 1.2, 2.4); horn(D / 2, t + 0.05, 0.13); ney([[N(2, 1), 0, 1.2], [N(3, 1), 1.2, 0.5], [N(4, 1), 1.7, 2.6], [N(7, 1), 4.4, 2]], t + 1, 0.13); drum(t, 'B', 0.6); },
    home(t, d, P) { P.wind(t, d, 0.08, 0.1, 340, 360); P.cloth(t, d, 0.22); P.fire(t, d, 0.16); riff([4, null, 5, 4, 3, null, 2, null, 3, 2, 1, null, 0, null, null, null, 4, 7, 6, 5, 4], t + 0.3, 0.42, 18, 0.55); pad([D / 2, A / 2, N(2)], t, d - 1, 0.04, 300, 700, 1.5, 2); },
    sheikh(t, d, P) { P.wind(t, d, 0.06, 0.06, 320, 340); P.cloth(t, d, 0.14); riff([0, null, 4, null, 7, null, 6, 5, 4, null, 2, 3, 2, 1, 0], t + 0.4, 0.5, 15, 0.5); pad([N(5, -1), D, N(3)], t, d - 1.5, 0.045, 300, 900, 2, 2.4); },
    dusk(t, d, P) { P.wind(t, d, 0.09, 0.07, 260, 240); P.crickets(t, d, 0.007); P.fire(t, d, 0.3); ney(theme(0), t + 0.7, 0.17); pad([D / 2, A / 2], t, d - 1, 0.055, 220, 460, 1.6, 2.6); },
    fire(t, d, P) { P.fire(t, d, 0.75); P.crickets(t, d, 0.006); P.wind(t, d, 0.05, 0.05, 240, 240); for (const [n, u, v] of [[-3, 0.5, 0.6], [0, 0.95, 0.5], [2, 1.35, 0.5], [1, 2.1, 0.5], [2, 2.35, 0.45], [1, 2.6, 0.45], [0, 2.9, 0.6], [4, 4, 0.55], [3, 4.35, 0.45], [2, 4.7, 0.5], [1, 5.3, 0.5], [0, 6, 0.65], [-7, 6.05, 0.5]]) oud(note(n), t + u, v); pad([D / 2, A / 2], t + 1.5, d - 3, 0.03, 200, 420, 2, 2.6); },
    moon(t, d, P) { P.wind(t, d - 1.6, 0.11, 0.05, 260, 220); P.crickets(t, d - 1.6, 0.005); pad([D / 2, A / 2, D], t, 3.8, 0.055, 260, 900, 1.8, 2); ney([[N(4, 1), 0, 1.6], [N(5, 1), 1.6, 0.45], [N(4, 1), 2.05, 1.1], [N(2, 1), 3.2, 0.7], [N(1, 1), 3.9, 0.5], [N(0, 1), 4.4, 3]], t + 0.6, 0.15); drum(t + 4.2, 'B', 0.8); pad([D / 4, D / 2, A / 2, N(2), N(4), N(7)], t + 4.2, d - 7.4, 0.062, 700, 2200, 1.2, 2.8); oud(D / 2, t + 7.6, 0.5); oud(D, t + 7.75, 0.45); },
  };
  let last = null;
  return {
    cut(name, t, d) { // the next shot begins at t
      if (last) last.gain.setTargetAtTime(0.0001, t, 0.22);
      const bus = ctx.createGain(); bus.gain.setValueAtTime(0.0001, Math.max(t - 0.02, 0)); bus.gain.setTargetAtTime(1, t, 0.12); bus.connect(master); last = bus;
      if (SCORE[name]) SCORE[name](t, d, place(bus));
    },
    stop(t, over = 0.5) { master.gain.setTargetAtTime(0.0001, t, over / 3); setTimeout(() => comp.disconnect(), over * 1000 + 400); },
  };
}
async function renderFilmSound(cues, secs) { // the whole soundtrack, as two channels of samples
  const len = Math.ceil(secs * SR), ch = [new Float32Array(len), new Float32Array(len)]; let pk = 0;
  for (let i = 0; i < cues.length; i++) { // a shot at a time, each with its echo running on into the next
    const at = Math.round(cues[i].t * SR), d = (i + 1 < cues.length ? cues[i + 1].t : secs) - cues[i].t, ctx = new OfflineAudioContext(2, Math.ceil((d + 4) * SR), SR), S = filmSound(ctx, ctx.destination);
    S.cut(cues[i].name, 0, d); if (i + 1 < cues.length) S.cut('', d, 0);
    const b = await ctx.startRendering();
    for (let c = 0; c < 2; c++) { const x = b.getChannelData(c), o = ch[c]; for (let k = 0; k < x.length && at + k < len; k++) o[at + k] += x[k]; }
  }
  for (const c of ch) for (let i = 0; i < c.length; i++) pk = Math.max(pk, Math.abs(c[i]));
  const k = pk > 0 ? 0.89 / pk : 1, tail = SR * 0.4; for (const c of ch) for (let i = 0; i < c.length; i++) c[i] *= k * Math.min(1, (c.length - i) / tail);
  return ch;
}
const AAC = { codec: 'mp4a.40.2', sampleRate: SR, numberOfChannels: 2, bitrate: 192000 };
async function encodeAudio(ch) { // AAC, or null where the browser can't: the film is saved silent then
  if (!window.AudioEncoder || !window.OfflineAudioContext || !(await AudioEncoder.isConfigSupported(AAC)).supported) return null;
  const out = []; let asc = null, err = null;
  const enc = new AudioEncoder({ error: (e) => { err = e; }, output: (c, m) => { const d = m && m.decoderConfig && m.decoderConfig.description; if (d) asc = ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice() : new Uint8Array(d.slice(0)); const u = new Uint8Array(c.byteLength); c.copyTo(u); out.push(u); } });
  enc.configure(AAC);
  for (let i = 0; i < ch[0].length && !err; i += SR) {
    const n = Math.min(SR, ch[0].length - i), d = new Float32Array(n * 2); d.set(ch[0].subarray(i, i + n)); d.set(ch[1].subarray(i, i + n), n);
    const a = new AudioData({ format: 'f32-planar', sampleRate: SR, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((i / SR) * 1e6), data: d }); enc.encode(a); a.close();
  }
  await enc.flush(); enc.close();
  if (err) throw err;
  return asc && out.length ? { chunks: out, asc } : null;
}

// ---- recording: every frame drawn in full and in turn, however long it takes, then written out as an MP4
async function recordFilm() {
  if (film || recBusy) return;
  const [w, h] = [1920, 804], msg = $('recMsg');
  let cfg = null;
  if (window.VideoEncoder) for (const codec of ['avc1.640032', 'avc1.4d0032', 'avc1.420032']) {
    const c = { codec, width: w, height: h, bitrate: 10e6, framerate: FILM_FPS, avc: { format: 'avc' } };
    try { if ((await VideoEncoder.isConfigSupported(c)).supported) { cfg = c; break; } } catch (e) { /* try the next */ }
  }
  if (!cfg) { toast('This browser can’t record video. Chrome or Safari can.'); return; }
  recBusy = true; recStop = false;
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const g = cv.getContext('2d'), chunks = []; let cues = [], avcC = null, err = null, finished = false;
  const enc = new VideoEncoder({ error: (e) => { err = e; }, output: (c, meta) => {
    if (meta && meta.decoderConfig && meta.decoderConfig.description) { const d = meta.decoderConfig.description; avcC = ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice() : new Uint8Array(d.slice(0)); }
    const data = new Uint8Array(c.byteLength); c.copyTo(data); chunks.push({ data, key: c.type === 'key', n: Math.round((c.timestamp * FILM_FPS) / 1e6) });
  } });
  enc.configure(cfg);
  const ch = new MessageChannel(), breathe = () => new Promise((r) => { ch.port1.onmessage = r; ch.port2.postMessage(0); }); // timers are held to one a second in a hidden tab, messages aren't
  try { await document.fonts.load('40px Marcellus'); } catch (e) { /* the fallback serif then */ }
  capHold = true; lastFrame = performance.now();
  document.body.classList.add('recording');
  try {
    if (!startFilm({ size: [w, h], only: recordFilm.only, onEnd: (ok) => { finished = ok; } })) throw new Error('the film could not start');
    cues = film.cues;
    const total = Math.ceil(film.names.length * 8.6 * FILM_FPS);
    for (let n = 0; film && !err; n++) {
      if (recStop) { endFilm(false); break; }
      frame(lastFrame + 1000 / FILM_FPS, true);
      if (!film) break;
      g.drawImage(renderer.domElement, 0, 0, w, h); drawTitles(g, w, h);
      const f = new VideoFrame(cv, { timestamp: Math.round((n * 1e6) / FILM_FPS), duration: Math.round(1e6 / FILM_FPS) });
      enc.encode(f, { keyFrame: n % (FILM_FPS * 2) === 0 }); f.close();
      if (n % 6 === 0) msg.textContent = `Recording the film: ${Math.min(99, Math.round((n / total) * 100))}%`;
      do await breathe(); while (enc.encodeQueueSize > 4 && !err);
    }
    if (err) throw err;
    if (finished) {
      msg.textContent = 'Finishing the video';
      await enc.flush();
      if (err) throw err;
      msg.textContent = 'Playing in the score';
      let audio = null; try { audio = await encodeAudio(await renderFilmSound(cues, chunks.length / FILM_FPS)); } catch (e) { console.warn('film: saved without sound', e); }
      const blob = new Blob(mp4Parts(chunks, avcC, w, h, FILM_FPS, audio), { type: 'video/mp4' });
      recordFilm.blob = blob;
      if (!recordFilm.quiet) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `desert-colony-${placeKey}.mp4`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
      toast(`Film saved (${(blob.size / 1048576).toFixed(0)} MB)`);
    }
  } catch (e) { console.error(e); if (film) endFilm(false); toast('The recording stopped: ' + (e.message || e)); }
  finally {
    if (enc.state !== 'closed') enc.close();
    ch.port1.close();
    document.body.classList.remove('recording');
    recBusy = false; capHold = false; lastFrame = performance.now(); lastEnv = -1e9;
  }
}
let recBusy = false, recStop = false;
// The smallest MP4 that plays everywhere: one H.264 track, its index, then the frames
function mp4Parts(chunks, avcC, w, h, fps, audio = null) {
  const cat = (...a) => { let n = 0; for (const x of a) n += x.length; const o = new Uint8Array(n); n = 0; for (const x of a) { o.set(x, n); n += x.length; } return o; };
  const u32 = (...v) => { const o = new Uint8Array(v.length * 4), d = new DataView(o.buffer); v.forEach((x, i) => d.setUint32(i * 4, x >>> 0)); return o; };
  const u16 = (...v) => { const o = new Uint8Array(v.length * 2), d = new DataView(o.buffer); v.forEach((x, i) => d.setUint16(i * 2, x)); return o; };
  const str = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0)), box = (t, ...b) => { const d = cat(...b); return cat(u32(d.length + 8), str(t), d); };
  const mat3 = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000), ts = fps * 512, dur = chunks.length * 512, ms = Math.round((chunks.length * 1000) / fps);
  const keys = []; chunks.forEach((c, i) => { if (c.key) keys.push(i + 1); });
  const re = chunks.some((c, i) => c.n !== i); // frames stored out of showing order (B-frames) need their offsets
  const avc1 = box('avc1', new Uint8Array(6), u16(1), new Uint8Array(16), u16(w, h), u32(0x480000, 0x480000, 0), u16(1), new Uint8Array(32), u16(24, 0xffff), box('avcC', avcC),
    box('colr', str('nclx'), u16(1, 1, 1), new Uint8Array([0])));
  const runs = [[], []], data = []; let n = 0; // each second: its frames, then its sound
  for (let k = 0, vi = 0, ai = 0; vi < chunks.length || (audio && ai < audio.chunks.length); k++) for (const tr of audio ? [0, 1] : [0]) {
    const list = tr ? audio.chunks : chunks, i0 = tr ? ai : vi, i1 = Math.min(list.length, Math.ceil((k + 1) * (tr ? SR / 1024 : fps))); if (i1 <= i0) continue;
    runs[tr].push({ at: n, len: i1 - i0 }); for (let i = i0; i < i1; i++) { const d = tr ? list[i] : list[i].data; data.push(d); n += d.length; }
    if (tr) ai = i1; else vi = i1;
  }
  const stsc = (r) => box('stsc', u32(0, r.length, ...r.flatMap((x, i) => [i + 1, x.len, 1]))), stco = (r, at) => box('stco', u32(0, r.length, ...r.map((x) => x.at + at)));
  const tag = (t, ...b) => { const d = cat(...b); return cat(new Uint8Array([t, d.length]), d); };
  const sound = (at) => (!audio ? [] : [box('trak', box('tkhd', u32(3, 0, 0, 2, 0, ms, 0, 0), u16(0, 1, 0x100, 0), mat3, u32(0, 0)),
    box('mdia', box('mdhd', u32(0, 0, 0, SR, audio.chunks.length * 1024), u16(0x55c4, 0)), box('hdlr', u32(0, 0), str('soun'), u32(0, 0, 0), str('Sound\0')),
      box('minf', box('smhd', u32(0, 0)), box('dinf', box('dref', u32(0, 1), box('url ', u32(1)))),
        box('stbl', box('stsd', u32(0, 1), box('mp4a', new Uint8Array(6), u16(1), u32(0, 0), u16(2, 16, 0, 0), u32(SR * 65536),
          box('esds', u32(0), tag(3, u16(0), new Uint8Array([0]), tag(4, new Uint8Array([0x40, 0x15, 0, 0, 0]), u32(AAC.bitrate, AAC.bitrate), tag(5, audio.asc)), tag(6, new Uint8Array([2])))))),
          box('stts', u32(0, 1, audio.chunks.length, 1024)), stsc(runs[1]), box('stsz', u32(0, 0, audio.chunks.length, ...audio.chunks.map((c) => c.length))), stco(runs[1], at)))))]);
  const moov = (at) => box('moov',
    box('mvhd', u32(0, 0, 0, 1000, ms, 0x10000), u16(0x100, 0), u32(0, 0), mat3, new Uint8Array(24), u32(audio ? 3 : 2)),
    box('trak', box('tkhd', u32(3, 0, 0, 1, 0, ms, 0, 0), u16(0, 0, 0, 0), mat3, u32(w * 65536, h * 65536)),
      box('mdia', box('mdhd', u32(0, 0, 0, ts, dur), u16(0x55c4, 0)), box('hdlr', u32(0, 0), str('vide'), u32(0, 0, 0), str('Video\0')),
        box('minf', box('vmhd', u32(1, 0, 0)), box('dinf', box('dref', u32(0, 1), box('url ', u32(1)))),
          box('stbl', box('stsd', u32(0, 1), avc1), box('stts', u32(0, 1, chunks.length, 512)),
            ...(re ? [box('ctts', u32(0x1000000, chunks.length), u32(...chunks.flatMap((c, i) => [1, (c.n - i) * 512])))] : []),
            box('stss', u32(0, keys.length, ...keys)), stsc(runs[0]),
            box('stsz', u32(0, 0, chunks.length, ...chunks.map((c) => c.data.length))), stco(runs[0], at))))), ...sound(at));
  const ftyp = box('ftyp', str('isom'), u32(512), str('isomiso2avc1mp41'));
  return [ftyp, moov(ftyp.length + moov(0).length + 8), u32(n + 8), str('mdat'), ...data];
}

// The point lights stay in the scene as holders of position, colour and flicker, hidden from three.js
// itself; their light reaches the materials through uLampPos/uLampCol (LAMP_GLSL).
let LAMPS = [], lampsDue = false;
const DV = new THREE.Vector3();
function collectLamps() {
  const L = [];
  scene.traverse((o) => { if (o.isPointLight) { o.visible = false; L.push(o); } });
  LAMPS = L;
}
function updateLamps() {
  camera.updateMatrixWorld();
  const P = U.uLampPos.value, C = U.uLampCol.value;
  const lit = LAMPS.filter((L) => L.parent && L.parent.visible && L.intensity > 0.001);
  if (lit.length > 8) lit.sort((a, b) => a.getWorldPosition(DV).distanceToSquared(camera.position) - b.getWorldPosition(tmpV).distanceToSquared(camera.position));
  let n = 0;
  for (; n < Math.min(8, lit.length); n++) {
    const L = lit[n];
    L.getWorldPosition(DV).applyMatrix4(camera.matrixWorldInverse);
    P[n].set(DV.x, DV.y, DV.z, L.distance || 1e4);
    C[n].set(L.color.r, L.color.g, L.color.b).multiplyScalar(L.intensity);
  }
  for (; n < 8; n++) C[n].set(0, 0, 0);
}
// Things a pixel or two across on screen still cost a draw (three, with the shadow and AO passes).
// They drop out of the camera's layer until they're big enough to see, and stop casting shadows
// a little before that.
let DETAIL = [];
function collectDetail() {
  const L = [];
  scene.traverse((o) => {
    if (!o.isMesh || o === terrain || o === sky || !o.geometry || o.userData.bot) return;
    const g = o.isInstancedMesh ? o : o.geometry; // an instanced mesh's sphere covers all its copies
    if (!g.boundingSphere) g.computeBoundingSphere();
    if (!g.boundingSphere || !(g.boundingSphere.radius < 1e5)) return;
    if (o.userData.cast === undefined) o.userData.cast = o.castShadow;
    L.push(o);
  });
  DETAIL = L;
}
function cullDetail() {
  const pxK = (innerHeight * 0.5) / Math.tan(THREE.MathUtils.degToRad(camera.fov) * 0.5), cp = camera.position;
  for (const o of DETAIL) {
    const bs = (o.isInstancedMesh ? o : o.geometry).boundingSphere, e = o.matrixWorld.elements;
    DV.copy(bs.center).applyMatrix4(o.matrixWorld);
    const sc = Math.sqrt(Math.max(e[0] * e[0] + e[1] * e[1] + e[2] * e[2], e[4] * e[4] + e[5] * e[5] + e[6] * e[6], e[8] * e[8] + e[9] * e[9] + e[10] * e[10]));
    const px = (bs.radius * sc * pxK) / Math.max(0.1, DV.distanceTo(cp) - bs.radius * sc);
    if (px > 1.1) o.layers.enable(0); else o.layers.disable(0);
    o.castShadow = o.userData.cast && px > 4;
  }
}
// Render size follows the frame rate: down when frames run long, back up when there's room, so the
// motion stays even on whatever screen this runs on (60, 120 Hz...).
let renderScale = 1, frameAcc = 0, frameN = 0, frameMin = 1, lastRescale = 0, gtaoOK = true, frameNo = 0;
function setRenderScale(k) {
  renderScale = k;
  const p = film && film.size ? 1 : dpr * k;
  renderer.setPixelRatio(p); composer.setPixelRatio(p);
  const w = viewW(), h = viewH();
  renderer.setSize(w, h, false); composer.setSize(w, h);
  gtao.setSize(Math.round(w * p * 0.5), Math.round(h * p * 0.5));
  U.uPixelRatio.value = p;
}

let lastFrame = 0, broken = false, fpsN = 0, fpsT = 0, capHold = false; // capHold: frames stepped by hand, for recording clips
// Nobody sees a hidden tab, so the world stands still there: nothing is drawn and no time passes, which leaves the
// laptop's fan and battery alone. A film keeps playing, so its picture stays with its music.
let asleep = false, hushed = false;
function loop(now, viaTimer) {
  raf(loop);
  if (broken || capHold) return;
  if (document.hidden && !film) { asleep = true; return; }
  if (asleep) { asleep = false; lastFrame = now; frame.prev = now; } // back again: carry on from this moment, and don't count the gap as a slow frame
  try { frame(now, viaTimer); } catch (e) { broken = true; console.error(e); showError(e); }
}
function frame(now, viaTimer) {
  const dt = clamp((now - lastFrame) / 1000, 0, 0.05);
  lastFrame = now;
  T += dt; U.uTime.value = T;
  if (grade) { grade.uniforms.uTime.value = T; grade.uniforms.uNight.value = U.uNight.value; }
  runTimers();
  if (timeTween) {
    const u = clamp((T - timeTween.s) / timeTween.dur, 0, 1);
    timeH = (lerp(timeTween.from, timeTween.to, easeInOut(u)) + 24) % 24; timeChanged = true;
    if (u >= 1) timeTween = null;
  }
  if (cycling) { timeH = (timeH + dt * 0.32) % 24; timeChanged = true; }
  if (film) filmFrame(dt);
  updateWeather(dt);
  if (timeChanged) { applyTime(); $('time').value = String(timeH); timeChanged = false; }
  if (envDirty && now - lastEnv > 140) { regenEnv(); envDirty = false; lastEnv = now; }
  for (const b of bots) updateBot(b, dt);
  updateLife(dt); updateCanopies(dt);
  for (const L of lanterns) {
    const f = 0.9 + 0.1 * sn(T * 5.5 + L.i * 11.7, 0.3);
    L.glass.emissiveIntensity = L.baseE * f; L.light.intensity = L.baseI * f;
  }
  if (fireGlow) fireGlow.intensity = fireGlow.userData.base * (0.84 + 0.16 * sn(T * 7.3, 2.1));
  const wetF = 1 - 0.96 * smooth(0.2, 0.8, WX.fx.rain); // the open fires go out in the rain; the braziers are under the awnings
  for (const f of flames) { const k = (0.8 + 0.28 * sn(T * 9.3 + f.ph, 0.5)) * (f.cov ? 1 : wetF); f.sp.scale.set(f.w * (0.92 + 0.12 * k), f.h * k, 1); }
  for (let i = 0; i < homeLights.length; i++) { const L = homeLights[i]; L.light.intensity = L.base * homeLamp * (L.flicker ? 0.78 + 0.22 * sn(T * 8.1 + i * 5.3, 0.7) : 1); }
  if (film) { /* filmFrame has placed the camera */ }
  else if (camTween) {
    const u = easeInOut(clamp((T - camTween.s) / camTween.dur, 0, 1));
    camera.position.lerpVectors(camTween.p0, camTween.p1, u);
    controls.target.lerpVectors(camTween.t0, camTween.t1, u);
    if (camTween.f0 !== camTween.f1) { camera.fov = lerp(camTween.f0, camTween.f1, u); camera.updateProjectionMatrix(); }
    if (u >= 1) { controls.maxPolarAngle = camTween.polar; camTween = null; }
  }
  if (!film) controls.update();
  const floor = duneHeight(camera.position.x, camera.position.z) + 0.4;
  if (camera.position.y < floor) camera.position.y = floor;
  placeKeyLight();
  sky.position.copy(camera.position);
  stars.position.copy(camera.position);
  frameNo++;
  if (frameNo % 120 === 0 || lampsDue) { lampsDue = false; collectLamps(); collectDetail(); }
  if (frameNo % 120 === 1) gatherSmoke();
  updateSmoke();
  updateLamps();
  if (frameNo % 3 === 0) cullDetail();
  { const c = placeCache[placeKey], g = c && (film || camera.fov < 24 ? c.fine : c.geo); if (g && terrain.geometry !== g) terrain.geometry = g; } // the fine cliffs, where they show: from afar they are smaller than a pixel
  gtao.enabled = gtaoOK && camera.position.distanceTo(controls.target) < 70; // from afar the AO is invisible, and it re-draws the scene
  updateRain(dt); lensWeather();
  composer.render();
  if (film) { drawFilmOverlay(); if (film.t < 0.2) cullDetail(); }
  if (!film) for (const b of bots) { // a bot's session title only makes sense close up
    const on = camera.position.distanceTo(b.root.getWorldPosition(tmpV)) < 13;
    if (on !== b.tagOn) { b.tagOn = on; b.tag.style.display = on ? '' : 'none'; }
  }
  if (!film) for (const b of bots) updateLabels(b);
  const upClose = PHONE.matches && homes.some((h) => camera.position.distanceTo(h.anchor) < 14); // at someone's door on a small screen: leave out the names showing through from behind
  if (!film) for (const h of homes) {
    placeEl(h.tag, h.anchor);
    if (parseFloat(h.tag.style.top) < 70 || (upClose && camera.position.distanceTo(h.anchor) > 32)) h.tag.style.visibility = 'hidden';
    const far = camera.position.distanceTo(h.anchor) > 32;
    if (far !== h.far) { h.far = far; h.tag.classList.toggle('far', far); }
  }
  if (!film) declutterTags();
  fpsN++; fpsT += dt;
  if (!viaTimer) { // timer frames say nothing about the GPU
    const raw = (now - (frame.prev || now)) / 1000;
    if (raw > 0) { frameAcc += raw; frameN++; frameMin = Math.min(frameMin, raw); }
  }
  frame.prev = now;
  if (fpsT > 0.5) { $('fps').textContent = ` · ${Math.round(fpsN / fpsT)} fps`; fpsN = 0; fpsT = 0; }
  if (frameN >= 45 && now - lastRescale > 1500) {
    const avg = frameAcc / frameN, refresh = Math.max(1 / 240, frameMin); // the screen's own interval: the fastest frame seen
    if (avg > refresh * 1.3 && renderScale > 0.55) setRenderScale(Math.max(0.55, renderScale - 0.1));
    else if (avg < refresh * 1.08 && renderScale < 1) setRenderScale(Math.min(1, renderScale + 0.1));
    else if (avg > 0.05 && renderScale <= 0.55 && gtaoOK) { gtaoOK = false; toast('Graphics eased off a little to keep things smooth'); }
    frameAcc = 0; frameN = 0; frameMin = 1; lastRescale = now;
  }
}

// ---------------------------------------------------------------- UI
function selectIn(container, el) { container.querySelectorAll('.option').forEach((o) => o.classList.toggle('selected', o === el)); }
function updateCycleBtn() { const b = $('cycle'); b.textContent = cycling ? '⏸ Pause' : '▶ Run a day'; b.classList.toggle('on', cycling); }
function wireUI() {
  const canvas = renderer.domElement, ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  let downX = 0, downY = 0, downT = 0, fingers = 0, multi = false, lastTap = null;
  const openTab = (name) => { // phones: which sheet is up, if any
    const P = $('panel'); if (name) P.dataset.open = name; else delete P.dataset.open;
    document.querySelectorAll('#tabs button').forEach((b) => b.setAttribute('aria-expanded', String(b.dataset.tab === name)));
  };
  document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => openTab($('panel').dataset.open === b.dataset.tab ? null : b.dataset.tab)));
  $('panel').addEventListener('click', (e) => { if (e.target.closest('button[data-view], #filmBtn, #recBtn, .option, #salamBtn')) openTab(null); }, true); // these change what you see: get out of the way first
  const flyToSpot = (e) => { // double-tap: go to that patch of ground, or that home
    const r = canvas.getBoundingClientRect(), o = camera.position, p = new THREE.Vector3();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera);
    const d = ray.ray.direction, high = (t) => { p.copy(o).addScaledVector(d, t); return p.y - duneHeight(p.x, p.z); };
    let a = 0, b = 0; for (let t = 0.5; t < 900; t *= 1.03) { if (high(t) < 0) { b = t; break; } a = t; }
    if (!b) return; // the sky
    for (let i = 0; i < 18; i++) { const m = (a + b) / 2; if (high(m) < 0) b = m; else a = m; }
    high(b);
    const l = campGroup.worldToLocal(p.clone()), h = homes.find((x) => Math.hypot(l.x - x.cx, l.z - x.cz) < Math.max(x.w, x.dep) * 0.75);
    if (h && b > 30) { goHome(h); return; }
    p.y += 0.8; const far = Math.max(5, b * 0.45), back = d.clone().multiplyScalar(-far); back.y = Math.max(back.y, far * 0.16);
    tweenCamera({ pos: p.clone().add(back), tgt: p.clone() });
    document.querySelectorAll('button[data-view]').forEach((x) => x.classList.remove('on'));
  };
  const pickNear = (e) => { // a fingertip covers a patch: try its middle, then around it
    for (const [x, y] of [[0, 0], [12, 0], [-12, 0], [0, 14], [0, -14], [20, 0], [-20, 0], [0, 24]]) { const b = pick({ clientX: e.clientX + x, clientY: e.clientY + y }); if (b) return b; }
    return null;
  };
  const pick = (e) => {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hits = ray.intersectObjects(bots.map((b) => b.proxy), false);
    return hits.length ? hits[0].object.userData.bot : null;
  };
  const lifted = (e) => { if (e.pointerType !== 'mouse') fingers = Math.max(0, fingers - 1); };
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse') { if (e.isPrimary) fingers = 0; fingers++; multi = fingers > 1; controls.screenSpacePanning = false; } // two fingers slide over the ground, not up into the air
    if (e.isPrimary) { downX = e.clientX; downY = e.clientY; downT = performance.now(); }
    ensureAudio();
  });
  canvas.addEventListener('pointercancel', lifted);
  canvas.addEventListener('pointerup', (e) => {
    const touch = e.pointerType !== 'mouse', pinched = multi; lifted(e);
    if (!e.isPrimary || pinched || Math.hypot(e.clientX - downX, e.clientY - downY) > (touch ? 12 : 6) || performance.now() - downT > 450) { lastTap = null; return; }
    if (touch && $('panel').dataset.open) { openTab(null); return; } // a tap on the scene puts the sheet away
    const b = touch ? pickNear(e) : pick(e);
    if (!b) {
      if (!touch) return;
      const now = performance.now();
      if (lastTap && now - lastTap.t < 380 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 36) { lastTap = null; flyToSpot(e); } else lastTap = { t: now, x: e.clientX, y: e.clientY };
      return;
    }
    lastTap = null;
    poke(b);
    selBot(b);
    if (camera.position.distanceTo(b.root.getWorldPosition(tmpV)) > 14) tweenCamera(viewForBot(b)); // from afar, fly to him
  });
  canvas.addEventListener('pointermove', (e) => { // a finger on the scene takes over from a flight under way
    if (e.pointerType === 'mouse' || !camTween || film || camTween.f0 !== camTween.f1 || Math.hypot(e.clientX - downX, e.clientY - downY) < 14) return;
    controls.maxPolarAngle = camTween.polar; camTween = null;
  });
  canvas.addEventListener('pointermove', (e) => { if (!e.buttons) canvas.style.cursor = pick(e) ? 'pointer' : 'grab'; });

  document.querySelectorAll('#placeOpts .option').forEach((el) => el.addEventListener('click', () => {
    setPlace(el.dataset.place);
    window.brainstorm?.send({ type: 'place', value: el.dataset.place });
  }));
  const slider = $('time');
  slider.addEventListener('input', () => { cycling = false; timeTween = null; updateCycleBtn(); timeH = parseFloat(slider.value); timeChanged = true; });
  document.querySelectorAll('button[data-t]').forEach((btn) => btn.addEventListener('click', () => {
    cycling = false; updateCycleBtn();
    tweenTime(parseFloat(btn.dataset.t), 1.4);
    window.brainstorm?.send({ type: 'time-preset', value: btn.textContent.trim() });
  }));
  $('cycle').addEventListener('click', () => { cycling = !cycling; timeTween = null; updateCycleBtn(); });
  const pitch = $('pitch');
  pitch.addEventListener('input', () => { voicePitch = parseFloat(pitch.value); });
  pitch.addEventListener('change', () => {
    ensureAudio().then(() => { const b = bots[0]; if (b && !isDown(b)) startLa(b, 1); });
    window.brainstorm?.send({ type: 'voice-pitch', value: voicePitch });
  });
  document.querySelectorAll('button[data-wx]').forEach((btn) => btn.addEventListener('click', () => {
    ensureAudio(); setWeather(btn.dataset.wx);
    window.brainstorm?.send({ type: 'weather', value: btn.dataset.wx });
  }));
  $('salamBtn').addEventListener('click', () => { ensureAudio().then(salamAll); window.brainstorm?.send({ type: 'salam' }); });
  document.querySelectorAll('button[data-view]').forEach((btn) => btn.addEventListener('click', () => {
    goView(btn.dataset.view);
    window.brainstorm?.send({ type: 'view', value: btn.dataset.view });
  }));
  // Find a home by name: the list offers every home that stands; Enter takes the nearest match.
  const find = $('findHome');
  const homeNamed = (q) => {
    q = q.trim().toLowerCase(); if (!q) return null;
    const by = (f) => homes.filter((h) => f(h.d.name.toLowerCase())).sort((a, b) => a.d.name.length - b.d.name.length)[0];
    return by((n) => n === q) || by((n) => n.startsWith(q)) || by((n) => n.includes(q)) || null;
  };
  const flyTo = (h) => { goHome(h); toast(h.d.name); find.value = ''; find.blur(); openTab(null); };
  find.addEventListener('focus', () => { // the homes change as repos come and go, so the list is made fresh each time
    $('homeNames').replaceChildren(...homes.map((h) => h.d.name).sort((a, b) => a.localeCompare(b)).map((n) => Object.assign(document.createElement('option'), { value: n })));
  });
  find.addEventListener('input', (e) => { // picked from the list (not typed letter by letter): go straight there
    if (e.inputType && e.inputType !== 'insertReplacementText') return;
    const h = homes.find((x) => x.d.name === find.value); if (h) flyTo(h);
  });
  find.addEventListener('keydown', (e) => {
    e.stopPropagation(); // typing a name is not a shortcut for anything else
    if (e.key === 'Escape') { find.value = ''; find.blur(); return; }
    if (e.key !== 'Enter' || !find.value.trim() || film) return;
    const h = homeNamed(find.value);
    if (h) flyTo(h); else toast(`No home called “${find.value.trim()}”`);
  });
  $('filmBtn').addEventListener('click', () => { ensureAudio(); startFilm(); });
  $('recBtn').addEventListener('click', recordFilm);
  $('film').addEventListener('click', () => { if (!recBusy) endFilm(false); });
  $('recStop').addEventListener('click', (e) => { e.stopPropagation(); recStop = true; });
  addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (recBusy) recStop = true; else endFilm(false); } });
  matchMedia('(orientation: portrait)').addEventListener('change', () => setTimeout(() => { // phone turned: frame the same view again for the new shape
    const on = document.querySelector('button[data-view].on')?.dataset.view;
    if (PHONE.matches && !film && (on === 'all' || on === 'busiest')) goView(on);
  }, 150));
  $('hideBtn').addEventListener('click', () => $('panel').classList.add('hidden'));
  $('showBtn').addEventListener('click', () => $('panel').classList.remove('hidden'));
}

document.addEventListener('visibilitychange', () => { // the wind falls silent with the picture
  if (!actx) return;
  if (document.hidden) { if (!film && !recBusy && actx.state === 'running') { hushed = true; actx.suspend(); } }
  else if (hushed) { hushed = false; actx.resume(); }
});

main().catch((e) => { console.error(e); showError(e); });
