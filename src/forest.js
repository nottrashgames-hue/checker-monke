// The forest as numbers: the lie of the land, where the stream runs, and where every tree, rock and bush stands. No
// rendering, and always the same forest from the same code, so players share it without sending it and Node can test it.
import { Vector3 as V3, Quaternion as Q, Matrix4 as M4 } from 'three';
import { TREES, ROCKS, BUSHES } from './forest-models.js';
export const SIZE = 480, CELL = .75, N = SIZE / CELL, HALF = SIZE / 2, EDGE = 234; // metres, and how far out anyone can get
const W = N + 1, SEA = 16; // SEA: metres per square of the lookup grid

const hash = (x, y, s) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1274126177); h = Math.imul(h ^ h >>> 13, 1274126177); h = Math.imul(h ^ h >>> 15, 1911520717); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
const noise = (x, y, s) => { const i = Math.floor(x), j = Math.floor(y); let u = x - i, v = y - j; u = u * u * u * (u * (u * 6 - 15) + 10); v = v * v * v * (v * (v * 6 - 15) + 10); const a = hash(i, j, s), b = hash(i, j + 1, s); return a + (hash(i + 1, j, s) - a) * u + ((b + (hash(i + 1, j + 1, s) - b) * u) - (a + (hash(i + 1, j, s) - a) * u)) * v; };
const fbm = (x, y, s, o) => { let r = 0, a = .5; for (let k = 0; k < o; k++) { r += a * noise(x, y, s + k); x = x * 2.03 + 7.1; y = y * 2.03 + 3.7; a *= .5; } return r / (1 - a * 2); };
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }, bump = (x, z, X, Z, r) => Math.exp(-((x - X) ** 2 + (z - Z) ** 2) / (2 * r * r));

/* ---- the stream: x as a function of z, always running downhill towards +z, over a few little falls ---- */
export const streamX = z => -5.2 + 10 * Math.sin(z * .016) + 4 * (Math.sin(z * .05 + 2.4) - .6755) + 9 * smooth(45, 140, Math.abs(z)) * Math.sin(z * .031 + 1);
const FALLS = [-196, -151, -118, -83, -47, -19, 24, 58, 97, 139, 188];
export const streamY = z => { let y = -1.05 - z * .006; for (const f of FALLS) y -= .24 * (smooth(f - .9, f + .9, z) - (f < 0 ? 1 : 0)); return y; };
export const streamW = z => .52 + .5 * noise(z * .11, 3.3, 71); // half its width
const streamD = (x, z) => { const s = (streamX(z + .5) - streamX(z - .5)); return (x - streamX(z)) / Math.sqrt(1 + s * s); }; // signed distance: west is minus

function land(x, z, L, w, d) {
  const D = Math.abs(d), far = smooth(4, 38, D);
  let h = L + .32 + 8.5 * (1 - Math.exp(-Math.pow(D / 36, 1.6))) + (d < 0 ? 9 * smooth(3, 32, D) : 0);
  h += far * ((fbm(x / 74, z / 74, 1, 3) - .5) * 22 + (fbm(x / 21, z / 21, 9, 2) - .5) * 4) + (fbm(x / 6.5, z / 6.5, 17, 2) - .5) * .62 * smooth(1, 6, D) + (noise(x / 1.9, z / 1.9, 25) - .5) * .10;
  h += 7.5 * bump(x, z, 8, -60, 15) + 1.15 * bump(x, z, 10, -6, 4.5);
  h = Math.min(h, L - .30 * smooth(w, w * .45, D) + Math.max(0, D - w) * (.42 + .5 * noise(z * .3, d < 0 ? 1.5 : 8.5, 33)) + (D < w ? .02 : .02)); // the bed, and its banks
  h -= h * smooth(6.5, 3.2, Math.hypot(x, z)) * smooth(w + .2, w + 1.5, D);                           // level ground where everyone starts
  const out = Math.max(Math.abs(x), Math.abs(z)) - 208; if (out > 0) h += out * out * .034 + out * .25;    // the forest ends in a steep ridge all round
  return h;
}

export function createForest() {
  const H = new Float32Array(W * W), mask = new Uint8Array(W * W * 4); // mask: normal x, normal z, light reaching the ground, moss (0-127) or wet (128-255)
  const LV = [], WV = [], SX = [], SS = []; for (let j = 0; j < W; j++) { const z = j * CELL - HALF; LV[j] = streamY(z); WV[j] = streamW(z); SX[j] = streamX(z); const s = streamX(z + .5) - streamX(z - .5); SS[j] = 1 / Math.sqrt(1 + s * s); }
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) { const x = i * CELL - HALF; H[j * W + i] = land(x, j * CELL - HALF, LV[j], WV[j], (x - SX[j]) * SS[j]); }

  const map = {
    H, mask, size: SIZE, trees: [], rocks: [], bushes: [], what: 'ground',
    // the same two triangles per square that are drawn and that the physics uses
    height(x, z) {
      const fx = clamp((x + HALF) / CELL, 0, N - 1e-4), fz = clamp((z + HALF) / CELL, 0, N - 1e-4), i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * W + i, b = H[k + 1], c = H[k + W];
      return u + v < 1 ? H[k] + (b - H[k]) * u + (c - H[k]) * v : H[k + W + 1] + (c - H[k + W + 1]) * (1 - u) + (b - H[k + W + 1]) * (1 - v);
    },
    normal(x, z, out) {
      const fx = clamp((x + HALF) / CELL, 0, N - 1e-4), fz = clamp((z + HALF) / CELL, 0, N - 1e-4), i = fx | 0, j = fz | 0, k = j * W + i, b = H[k + 1], c = H[k + W];
      return fx - i + fz - j < 1 ? out.set(H[k] - b, CELL, H[k] - c).normalize() : out.set(c - H[k + W + 1], CELL, b - H[k + W + 1]).normalize();
    },
  };
  const { height } = map, up = new V3(0, 1, 0), nn = new V3();

  /* ---- planting ---- */
  const cellsOf = () => { const m = new Map(); return { m, key: (x, z) => Math.floor((x + HALF) / SEA) * 64 + Math.floor((z + HALF) / SEA), add(o) { const k = this.key(o.x, o.z); let L = m.get(k); if (!L) m.set(k, L = []); L.push(o); } }; }, index = cellsOf();
  const near = (x, z, r, f) => { for (let a = Math.floor((x - r + HALF) / SEA); a <= Math.floor((x + r + HALF) / SEA); a++) for (let b = Math.floor((z - r + HALF) / SEA); b <= Math.floor((z + r + HALF) / SEA); b++) { const L = index.m.get(a * 64 + b); if (L) for (const o of L) if (f(o)) return true; } return false; };
  const clear = (x, z, r) => !near(x, z, r + 4, o => o.foot > 0 && Math.hypot(o.x - x, o.z - z) < r + o.foot);
  let R; const reseed = s => { let t = s; R = () => { t = t + 0x6D2B79F5 | 0; let r = Math.imul(t ^ t >>> 15, 1 | t); r = r + Math.imul(r ^ r >>> 7, 61 | r) ^ r; return ((r ^ r >>> 14) >>> 0) / 4294967296; }; }, R1 = () => R() * 2 - 1;
  const tq = new Q(), place = (list, kind, v, x, z, { yaw = R() * 6.2832, s = 1, tilt = null, sink = 0, y = height(x, z), foot = 0 } = {}) => {
    const q = new Q(); if (tilt) q.copy(tilt); q.multiply(tq.setFromAxisAngle(up, yaw)); const o = { kind, v, x, y: y - sink, z, s, q, foot, solids: null }; list.push(o); index.add(o); return o;
  };
  const leaning = (dx, dz) => new Q().setFromUnitVectors(up, new V3(dx, 1, dz).normalize()), slope = (x, z, k) => { map.normal(x, z, nn); return new Q().setFromUnitVectors(up, new V3(nn.x * k, 1, nn.z * k).normalize()); };
  const tree = (v, x, z, s = 1, dx = 0, dz = 0, yaw) => place(map.trees, 'tree', v, x, z, { s, tilt: leaning(dx, dz), sink: .10, foot: TREES[v].r * s * 1.6, yaw });
  const rock = (v, x, z, s, o = {}) => { const M = ROCKS[v]; return place(map.rocks, 'rock', v, x, z, { s, tilt: slope(x, z, .8), sink: -M.h * s * (o.up ?? .45), foot: M.w * s * .8, ...o }); };
  const bush = (v, x, z, s = 1, yaw) => place(map.bushes, 'bush', v, x, z, { s, yaw, tilt: slope(x, z, .25), sink: .02 });
  const T = k => TREES.findIndex(t => t.name === k), B = k => BUSHES.findIndex(t => t.name === k), K = k => ROCKS.findIndex(t => t.name === k), stand = TREES.map((t, i) => t.stand ? i : -1).filter(i => i >= 0);

  // the view from the start, set out by hand
  reseed(5);
  tree(1, -4.3, -3.3, 1.0, -.03, -.03, 1); tree(0, -9.6, -8.6, 1.05, .30, .05, 2.2); tree(2, -8.3, -10.4, 1, .42, -.04, .4); tree(3, -7.0, -12.2, .95, .34, .06, 4); tree(4, -3.6, -10.2, .9, .16, .02, 0); tree(5, -.7, -18.5, .95, .01, 0, 2); tree(0, 2.9, -17.6, .9, -.02, 0, 3); tree(6, 6.7, -7.2, 1.5, -.12, .02, 1.2);
  tree(3, -13.5, -13, 1.1, .2, 0, 1); tree(5, -15.5, -18, 1, .16, .05, 5); tree(2, 9.5, -15, 1, -.1, 0, 2); tree(1, 12.5, -11, 1.05, -.08, .04, 3); tree(4, 6.2, -23, 1, .03, 0, 5); tree(6, -5.4, -24, 1, .05, 0, 2);
  rock(K('slab'), -1.65, -8.5, 1.05, { up: .5, yaw: .2, sink: undefined }); { const a = map.rocks[0], h = a.y; rock(K('slab2'), -1.45, -8.4, .92, { y: h + .40, sink: 0, yaw: 2.7, tilt: leaning(.05, .03) }); rock(K('slab'), -1.75, -8.5, .72, { y: h + .74, sink: 0, yaw: 1.1, tilt: leaning(-.06, .05) }); }
  rock(K('boulder'), .15, -9.3, .95, { yaw: 1 }); rock(K('boulder2'), 1.75, -10.2, .72, { yaw: 3 }); rock(K('slab2'), -3.5, -6.9, .75, { up: .35, yaw: .5 }); rock(K('slab'), -7.6, -5.0, .7, { up: .3 }); rock(K('boulder2'), -6.9, -9.0, .45);
  for (const [x, z, s, y] of [[-19, -21, 1.5, .2], [-16.4, -23, 1.35, .5], [-13.6, -24.3, 1.3, .3], [-10.8, -25, 1.0, .6], [-22, -19, 1.4, 0]]) rock(K('ledge'), x, z, s, { yaw: y, up: .35 }); rock(K('boulder'), 4.6, -25, 1.1); rock(K('ledge'), 9, -24, 1.2, { up: .4, yaw: 0 });
  bush(B('shrub'), 1.55, -5.3, 1.05, .6); bush(B('shrub2'), -5.0, -12.5, .9); bush(B('sapling'), 2.9, -3.0, 1.25, 2.6); bush(B('shrub2'), -9.2, -5.6, .8); bush(B('sapling'), -5.6, -14.8, 1.2); bush(B('fern'), -3.0, -7.4, .8); bush(B('fern'), -.4, -7.6, .6); tree(T('log'), -4.6, -4.4, .55, 0, 0, .35); { const o = map.trees.at(-1); lie(o); }
  function lie(o) { const dir = new V3(1, 0, 0).applyAxisAngle(up, o.yaw ?? R() * 6.28), L = TREES[o.v].len * o.s * .5, r = TREES[o.v].r * o.s, a = new V3(o.x - dir.x * L, 0, o.z - dir.z * L), b = new V3(o.x + dir.x * L, 0, o.z + dir.z * L); a.y = height(a.x, a.z); b.y = height(b.x, b.z); let gap = 0; for (let k = 1; k < 8; k++) { const t = k / 8; gap = Math.max(gap, height(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t) - (a.y + (b.y - a.y) * t)); } o.y = (a.y + b.y) / 2 + r * .55 + gap * .6; o.q.setFromUnitVectors(new V3(1, 0, 0), b.sub(a).normalize()); o.foot = 0; }

  // the rest grows by itself: rocks first, then trees between them, then what grows under the trees
  const hero = (x, z) => x > -17 && x < 13 && z > -26 && z < 5.5, G = 5.6;
  for (let i = 0; i < SIZE / G; i++) for (let j = 0; j < SIZE / G; j++) {
    reseed(hash(i, j, 501) * 2 ** 31); const x = i * G - HALF + R() * G, z = j * G - HALF + R() * G; if (Math.abs(x) > 238 || Math.abs(z) > 238 || hero(x, z)) continue; const d = Math.abs(streamD(x, z)), band = fbm(x / 26, z / 26, 91, 2); map.normal(x, z, nn); const steep = 1 - nn.y;
    if (d < 3.2 ? R() < .62 : band > .60 && R() < .55 || R() < .045) {
      const big = d < 3.2 ? .35 + R() * R() * .75 : .5 + R() * R() * 1.15, flat = steep > .035 && R() < .7, v = flat ? (R() < .55 ? K('ledge') : K('slab')) : Math.floor(R() * ROCKS.length), along = Math.atan2(nn.x, nn.z);
      rock(v, x, z, big * (flat ? 1.15 : 1), { up: .18 + R() * .28, yaw: flat ? along + R1() * .3 : R() * 6.28 }); for (let k = Math.floor(R() * 3.4); k > 0; k--) { const a = flat ? along + (R() < .5 ? 0 : Math.PI) + Math.PI / 2 + R1() * .4 : R() * 6.28, l = ROCKS[v].w * big * (1.1 + R() * .7), X = x + Math.sin(a) * l, Z = z + Math.cos(a) * l; if (!hero(X, Z)) rock(flat ? v : Math.floor(R() * ROCKS.length), X, Z, big * (.35 + R() * .5), { up: .1 + R() * .3, yaw: flat ? along + R1() * .4 : R() * 6.28 }); }
      if (flat && R() < .4) rock(K('slab2'), x + R1() * .3, z + R1() * .3, big * .8, { y: height(x, z) + ROCKS[v].h * big * 1.15, sink: 0, tilt: slope(x, z, .7) });
    }
  }
  for (let j = 0; j < 760; j++) { // stones the stream has washed clean, in it and along it
    reseed(hash(j, 5, 911) * 2 ** 31); const z = (j + R()) / 760 * (SIZE - 30) - HALF + 15, w = streamW(z), o = R1() * (w + .75), x = streamX(z) + o; const s = .07 + R() * R() * .26; if (clear(x, z, s * .4)) rock(R() < .3 ? K('slab') : [K('boulder'), K('boulder2'), K('block')][Math.floor(R() * 3)], x, z, s, { up: .2 + R() * .35 });
  }
  const S = 4.05; for (let i = 0; i < SIZE / S; i++) for (let j = 0; j < SIZE / S; j++) {
    reseed(hash(i, j, 77) * 2 ** 31); const x = (i + .08 + R() * .84) * S - HALF, z = (j + .08 + R() * .84) * S - HALF; if (Math.abs(x) > 239 || Math.abs(z) > 239 || hero(x, z)) continue; const d = Math.abs(streamD(x, z)); if (d < 2.4) continue; const thick = fbm(x / 34, z / 34, 55, 2);
    if (R() > .50 + (thick - .5) * 1.7) { if (R() < .055 && d > 4) { const o = tree(R() < .6 ? T('log') : T('log2'), x, z, .6 + R() * .6); o.yaw = R() * 6.28; lie(o); } else if (R() < .05) tree(T('stump'), x, z, .7 + R() * .7); continue; }
    const s = .72 + R() * .52, v = stand[Math.floor(R() * stand.length)]; if (!clear(x, z, TREES[v].r * s + .15)) continue; map.normal(x, z, nn); const l = R() < .22 ? .24 : .07; tree(v, x, z, s, nn.x * .22 + R1() * l, nn.z * .22 + R1() * l);
  }
  const U = 3.4; for (let i = 0; i < SIZE / U; i++) for (let j = 0; j < SIZE / U; j++) {
    reseed(hash(i, j, 303) * 2 ** 31); const x = (i + R()) * U - HALF, z = (j + R()) * U - HALF; if (Math.abs(x) > 236 || Math.abs(z) > 236 || Math.hypot(x, z) < 4.5 || hero(x, z) && R() < .75) continue; const d = Math.abs(streamD(x, z)); if (d < 1.9) continue; const damp = smooth(16, 2, d), patch = fbm(x / 15, z / 15, 140, 2), p = R();
    const v = p < .09 + damp * .16 + (patch > .62 ? .2 : 0) ? B('fern') : p > .90 - (patch < .42 ? .1 : 0) ? (R() < .5 ? B('shrub') : B('shrub2')) : p > .70 && p < .80 ? B('sapling') : -1; if (v >= 0 && clear(x, z, .12)) bush(v, x, z, .6 + R() * .6);
  }

  /* ---- what the ground is like: its slope for shading, how much light gets down to it, moss, wet ---- */
  const lit = new Float32Array(W * W).fill(1), dim = (x, z, r, k) => { const a = Math.max(0, Math.ceil((x - r + HALF) / CELL)), b = Math.min(N, Math.floor((x + r + HALF) / CELL)), c = Math.max(0, Math.ceil((z - r + HALF) / CELL)), e = Math.min(N, Math.floor((z + r + HALF) / CELL)); for (let j = c; j <= e; j++) for (let i = a; i <= b; i++) { const t = Math.hypot(i * CELL - HALF - x, j * CELL - HALF - z) / r; if (t < 1) lit[j * W + i] *= 1 - k * (1 - t) * (1 - t * .5); } };
  for (const o of map.trees) if (TREES[o.v].stand) dim(o.x, o.z, 1.0 + TREES[o.v].r * o.s * 2.2, .62); for (const o of map.rocks) dim(o.x, o.z, .7 + ROCKS[o.v].w * o.s * 1.25, .55);
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
    const k = j * W + i, l = H[k - (i > 0)], r = H[k + (i < N)], u = H[k - (j > 0 ? W : 0)], v = H[k + (j < N ? W : 0)]; nn.set(l - r, 2 * CELL, u - v).normalize(); const hollow = clamp(1 - ((l + r + u + v) / 4 - H[k]) * 2.2, .55, 1.1);
    const x = i * CELL - HALF, z = j * CELL - HALF, D = Math.abs((x - SX[j]) * SS[j]), above = H[k] - LV[j], wet = D < 5 ? smooth(.22, -.02, above) : 0, mossy = clamp(smooth(1.3, .15, above) * smooth(6, 1.2, D) * .62 + smooth(.58, .74, fbm(x / 9, z / 9, 210, 3)) * .62 + (1 - lit[k]) * .4 - .1, 0, 1) * (Math.hypot(x, z) < 6 ? .35 : 1);
    mask[k * 4] = 127.5 + nn.x * 127; mask[k * 4 + 1] = 127.5 + nn.z * 127; mask[k * 4 + 2] = clamp(lit[k] * hollow, 0, 1) * 255; mask[k * 4 + 3] = wet > .02 ? 128 + wet * 127 : mossy * 127;
  }

  /* ---- solid things. Built the first time anyone comes near ---- */
  const m4 = new M4(), one = new V3(), solidsOf = o => {
    if (o.solids) return o.solids; const L = o.solids = []; if (o.kind === 'bush') return L; const at = new V3(o.x, o.y, o.z); m4.compose(at, o.q, one.setScalar(o.s));
    if (o.kind === 'rock') L.push({ t: 'rock', c: at, q: o.q, qi: o.q.clone().invert(), s: o.s, P: ROCKS[o.v].planes, R: ROCKS[o.v].R * o.s, hull: ROCKS[o.v].hull, what: 'rock' });
    else for (const k of TREES[o.v].cones) { const a = k.a.clone().applyMatrix4(m4), b = k.b.clone().applyMatrix4(m4), d = b.clone().sub(a), len = d.length(); L.push({ t: 'cone', a, d: d.divideScalar(len), len, ra: k.ra * o.s, rb: k.rb * o.s, c: a.clone().add(b).multiplyScalar(.5), R: len / 2 + Math.max(k.ra, k.rb) * o.s, what: 'wood' }); }
    return L;
  };
  // every solid thing within r of a point goes into out
  map.solids = (p, r, out) => { out.length = 0; near(p.x, p.z, r + 9, o => { for (const s of solidsOf(o)) if (s.c.distanceToSquared(p) < (s.R + r) ** 2) out.push(s); return false; }); return out; };
  map.around = (x, z, r) => { const ks = []; for (let a = Math.floor((x - r + HALF) / SEA); a <= Math.floor((x + r + HALF) / SEA); a++) for (let b = Math.floor((z - r + HALF) / SEA); b <= Math.floor((z + r + HALF) / SEA); b++) ks.push(a * 64 + b); return ks; };
  map.solidsIn = key => (index.m.get(key) ?? []).flatMap(solidsOf);

  // signed distance from a point to the whole map, and which way is out
  const close = [], l = new V3(), g = new V3(), t = new V3(); let mid = new V3(1e9, 0, 0);
  map.focus = p => { if (p.distanceToSquared(mid) > .25) { mid.copy(p); map.solids(p, 3.2, close); } };
  map.sdf = (p, n) => {
    map.normal(p.x, p.z, n); let d = (p.y - height(p.x, p.z)) * n.y; map.what = 'ground';
    for (const [e, x, z] of [[EDGE - p.x, -1, 0], [EDGE + p.x, 1, 0], [EDGE - p.z, 0, -1], [EDGE + p.z, 0, 1]]) if (e < d) { d = e; n.set(x, 0, z); }
    for (const s of close) {
      const far = l.copy(p).sub(s.c).length() - s.R; if (far > d) continue;
      if (s.t === 'rock') {
        l.applyQuaternion(s.qi).divideScalar(s.s); const P = s.P; let sum = 0; g.set(0, 0, 0);
        for (let i = 0; i < P.length; i += 3) { const x = l.x * P[i] + l.y * P[i + 1] + l.z * P[i + 2]; if (x <= .02) continue; const x2 = x * x, x4 = x2 * x2, x8 = x4 * x4, x23 = x8 * x8 * x4 * x2 * x; sum += x23 * x; g.x += x23 * P[i]; g.y += x23 * P[i + 1]; g.z += x23 * P[i + 2]; }
        if (sum <= 0) continue; const G = Math.pow(sum, 1 / 24), k = G / sum, gl = g.length() * k, e = (G - 1) / gl * s.s; if (e < d) { d = e; n.copy(g).normalize().applyQuaternion(s.q); map.what = 'rock'; }
      } else {
        l.copy(p).sub(s.a); const h = l.dot(s.d); t.copy(l).addScaledVector(s.d, -h); const rad = t.length(), k = clamp(h / s.len, 0, 1), qx = rad - (s.ra + (s.rb - s.ra) * k), qy = Math.abs(h - s.len / 2) - s.len / 2, e = qx > 0 && qy > 0 ? Math.hypot(qx, qy) : Math.max(qx, qy);
        if (e >= d) continue; d = e; map.what = 'wood'; const a = qx > 0 && qy > 0 ? qx : qx > qy ? 1 : 0, b = qx > 0 && qy > 0 ? qy : qx > qy ? 0 : 1; n.copy(t).multiplyScalar(rad > 1e-6 ? a / rad : 0).addScaledVector(s.d, b * (h > s.len / 2 ? 1 : -1)); if (n.lengthSq() < 1e-9) n.set(0, 1, 0); n.normalize();
      }
    }
    return d;
  };
  return map;
}
