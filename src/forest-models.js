// Grows the forest's trees, logs, bushes and rocks. Each comes with less detailed copies for further away that keep the
// same trunk, so nothing jumps when they swap, and with the simple solid shapes the player and the props bump into.
import * as THREE from 'three';
const V3 = THREE.Vector3, UP = new V3(0, 1, 0), TAU = Math.PI * 2;
const rng = s => () => { s = s + 0x6D2B79F5 | 0; let r = Math.imul(s ^ s >>> 15, 1 | s); r = r + Math.imul(r ^ r >>> 7, 61 | r) ^ r; return ((r ^ r >>> 14) >>> 0) / 4294967296; };

// kind: 0 bark, 1 leaf, 2 broken wood. ao: how much sky it sees. sway: how far the wind moves it (metres)
class Mesh {
  constructor() { this.p = []; this.n = []; this.u = []; this.k = []; this.i = []; }
  v(p, n, u, v, kind, ao, sway) { this.p.push(p.x, p.y, p.z); this.n.push(n.x, n.y, n.z); this.u.push(u, v); this.k.push(kind, ao, sway); return this.p.length / 3 - 1; }
  done() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(Int8Array.from(this.n, x => Math.round(Math.max(-1, Math.min(1, x)) * 127)), 3, true)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2)); g.setAttribute('aK', new THREE.Float32BufferAttribute(this.k, 3)); g.setIndex(this.i); return g;
  }
}
const side = new V3(), fwd = new V3(), P = new V3(), Nn = new V3(), dirOf = (pts, i) => new V3().subVectors(pts[Math.min(pts.length - 1, i + 1)], pts[Math.max(0, i - 1)]).normalize();
// a round limb along a line of points. radius(i, angle) may bulge it, for roots
function tube(M, pts, rad, sides, { sway = () => 0, ao = () => 1, flare = null, cap = 0, turns = 1, v0 = 0 } = {}) {
  let along = v0, last = null; const ref = Math.abs(dirOf(pts, 0).y) > .9 ? new V3(1, 0, 0) : UP.clone(); let X = null, prev = null;
  pts.forEach((p, i) => {
    const d = dirOf(pts, i); X = X ? X.addScaledVector(d, -X.dot(d)).normalize() : new V3().crossVectors(d, ref).normalize(); const Z = new V3().crossVectors(d, X); if (last) along += p.distanceTo(last); last = p; const first = M.p.length / 3;
    for (let k = 0; k <= sides; k++) { const a = k / sides * TAU, b = flare ? flare(p, a) : 1; Nn.copy(X).multiplyScalar(Math.cos(a)).addScaledVector(Z, Math.sin(a)); P.copy(p).addScaledVector(Nn, rad[i] * b); if (flare && p.y < .5) Nn.addScaledVector(UP, (b - 1) * .5).normalize(); M.v(P, Nn, k / sides * turns, along, 0, ao(p, i), sway(p, i)); }
    if (prev !== null) for (let k = 0; k < sides; k++) { const a = prev + k, b = first + k; M.i.push(a, a + 1, b, b, a + 1, b + 1); } prev = first;
  });
  if (cap) for (const e of cap === 2 ? [0, pts.length - 1] : [pts.length - 1]) { // snapped off: splinters instead of a neat end
    const d = dirOf(pts, e); if (!e) d.negate(); const base = prev - (e ? 0 : (pts.length - 1) * (sides + 1)), tip = M.v(P.copy(pts[e]).addScaledVector(d, rad[e] * (cap === 2 ? .12 : .9)), d, .5, .5, 2, .8, sway(pts[e], e)), ring = []; for (let k = 0; k <= sides; k++) { const q = (base + k) * 3; ring.push(M.v(P.set(M.p[q], M.p[q + 1], M.p[q + 2]), d, k / sides, 0, 2, .7, sway(pts[e], e))); } for (let k = 0; k < sides; k++) e ? M.i.push(ring[k], ring[k + 1], tip) : M.i.push(ring[k + 1], ring[k], tip);
  }
}
// a leaf: a folded oval, seen from both sides. `fine` gives it a rounder outline
function leaf(M, at, dir, up, L, W, fine, ao, sway, back = true) {
  side.crossVectors(dir, up).normalize(); fwd.copy(dir); const n = new V3().crossVectors(side, fwd).normalize(), q = (x, y, z) => P.copy(at).addScaledVector(side, x * W).addScaledVector(fwd, y * L).addScaledVector(n, z * L);
  const pts = fine ? [[0, 0, 0], [.40, .28, .07], [.42, .60, .05], [0, 1, -.10], [-.42, .60, .05], [-.40, .28, .07], [0, .5, 0]] : [[0, 0, 0], [.5, .45, .06], [0, 1, -.08], [-.5, .45, .06]], T = fine ? [0, 1, 6, 1, 2, 6, 2, 3, 6, 3, 4, 6, 4, 5, 6, 5, 0, 6] : [0, 1, 2, 0, 2, 3];
  const a = pts.map(([x, y, z]) => M.v(q(x, y, z), Nn.copy(n).addScaledVector(side, x * .5).normalize(), x + .5, y, 1, ao, sway)); if (!back) { M.i.push(...T.map(i => a[i])); return; } const b = pts.map(([x, y, z]) => M.v(q(x, y, z), Nn.copy(n).addScaledVector(side, x * .5).normalize().negate(), x + .5, y, 1, ao, sway));
  for (let i = 0; i < T.length; i += 3) M.i.push(a[T[i]], a[T[i + 1]], a[T[i + 2]], b[T[i]], b[T[i + 2]], b[T[i + 1]]);
}

/* ---- trees ---- */
function limb(R, from, dir, len, r0, steps, droop, kink) { const pts = [from.clone()], rad = [r0], d = dir.clone(); for (let i = 1; i <= steps; i++) { d.x += (R() - .5) * kink; d.z += (R() - .5) * kink; d.y += (R() - .5) * kink * .6 + droop; d.normalize(); pts.push(pts[i - 1].clone().addScaledVector(d, len / steps)); rad.push(r0 * (1 - .80 * i / steps)); } return { pts, rad }; }
function growTree({ name, seed, h, r, limbs, low = .3, fork = 0, snag = 0, leaves = 8, bend = .05 }) {
  const R = rng(seed), rnd = (a, b) => a + (b - a) * R(), trunk = { pts: [], rad: [] }, d = new V3((R() - .5) * .05, 1, (R() - .5) * .05), p = new V3(0, -.35, 0), steps = Math.round(h / 1.15), lobes = [rnd(0, 6), rnd(0, 6), 3 + Math.floor(R() * 3)];
  for (let i = 0; i <= steps; i++) { trunk.pts.push(p.clone()); trunk.rad.push(r * (1 - .80 * Math.pow(i / steps, .9))); if (i === 0) { p.y = .12; continue; } if (i === 1) { p.y = .55; continue; } d.x += (R() - .5) * bend; d.z += (R() - .5) * bend; d.x *= .93; d.z *= .93; d.normalize(); p.addScaledVector(d, h / steps); }
  const flare = (p, a) => 1 + Math.exp(-Math.max(0, p.y + .1) / .24) * (.50 + .55 * Math.max(0, Math.cos(a * lobes[2] + lobes[0])) ** 2) + .05 * Math.cos(a * 2 + lobes[1] + p.y * .5), onTrunk = t => { const f = Math.min(steps - .001, t * steps), i = Math.floor(f); return { at: trunk.pts[i].clone().lerp(trunk.pts[i + 1], f - i), r: trunk.rad[i] + (trunk.rad[i + 1] - trunk.rad[i]) * (f - i), i }; };
  const arms = [], twigs = [], tufts = []; let turn = R() * 6;
  const addArm = (at, dir, len, r0, { dead = false, big = false } = {}) => {
    const L = limb(R, at, dir, len, r0, big ? 7 : 4, dead ? -.01 : .05, dead ? .34 : .42); L.dead = dead; L.big = big; arms.push(L); if (dead && R() < .5) return; const n = big ? 7 : 1 + Math.floor(len * 1.9);
    for (let k = 0; k < n; k++) { const t = rnd(.35, 1), f = t * (L.pts.length - 1.001), i = Math.floor(f), s = L.pts[i].clone().lerp(L.pts[i + 1], f - i), dd = dirOf(L.pts, i).add(new V3(R() - .5, R() * .8 - .1, R() - .5).multiplyScalar(1.5)).normalize(), T = limb(R, s, dd, rnd(.35, .95) * (big ? 1.5 : 1), Math.max(.006, L.rad[i] * .45), 3, .02, .6); twigs.push(T); if (!dead && s.y > h * .33) tufts.push(T.pts[3], T.pts[2]); }
    if (!dead) tufts.push(L.pts.at(-1));
  };
  for (let k = 0; k < limbs; k++) { const t = low + (1 - low) * Math.pow((k + R() * .8) / limbs, .85) * .97, T = onTrunk(t); turn += 2.4 + (R() - .5); const el = rnd(.15, .95), dir = new V3(Math.cos(turn) * Math.cos(el), Math.sin(el), Math.sin(turn) * Math.cos(el)); addArm(T.at, dir, rnd(.7, 2.7) * (1.15 - t * .6), T.r * rnd(.22, .42), { dead: t < .5 ? R() < .75 : R() < .30 }); }
  for (let k = 0; k < fork; k++) { const T = onTrunk(rnd(.24, .46)); turn += 2.2; addArm(T.at, new V3(Math.cos(turn) * .42, 1, Math.sin(turn) * .42).normalize(), h * rnd(.30, .44), T.r * .62, { big: true }); }
  for (let k = 0; k < snag; k++) { const T = onTrunk(rnd(.11, .2)); turn += 2; addArm(T.at, new V3(Math.cos(turn), rnd(-.02, .15), Math.sin(turn)).normalize(), rnd(1.4, 2.6), T.r * .42, { dead: true }); }
  const place = tufts.sort(() => R() - .5).slice(0, leaves), sway = p => Math.pow(Math.max(0, p.y / h), 2) * .10, leafAt = place.map(p => ({ p, L: Array.from({ length: 11 }, () => ({ o: new V3(R() - .5, R() - .45, R() - .5).multiplyScalar(.95), d: new V3(R() - .5, R() * .5 - .35, R() - .5).normalize(), u: new V3(R() - .5, 1, R() - .5).normalize(), s: rnd(.13, .22), a: rnd(.75, 1.1) })) }));
  const thin = (L, every) => ({ pts: L.pts.filter((_, i) => i % every === 0 || i === L.pts.length - 1 || L === trunk && i < 2), rad: L.rad.filter((_, i) => i % every === 0 || i === L.pts.length - 1 || L === trunk && i < 2) }), turns = Math.max(1, Math.round(r * TAU / .62));
  const ao = p => .55 + .45 * Math.min(1, Math.max(0, p.y) / 1.3), lods = [0, 1, 2].map(lod => {
    const M = new Mesh(), T = thin(trunk, [1, 2, 4][lod]); tube(M, T.pts, T.rad, [12, 7, 3][lod], { flare: lod < 2 ? flare : (p, a) => 1 + Math.exp(-Math.max(0, p.y + .1) / .24) * .6, sway, ao, cap: 1, turns });
    for (const A of arms) { if (lod === 2 && !A.big && A.rad[0] < r * .17) continue; const L = thin(A, [1, 2, 4][lod]); tube(M, L.pts, lod === 2 ? L.rad.map(x => x * 1.15) : L.rad, A.big ? [8, 5, 3][lod] : [5, 3, 3][lod], { sway, cap: A.dead && lod === 0 ? 1 : 0, turns: 1 }); }
    if (lod < 2) for (const t of twigs) { const L = lod ? thin(t, 3) : t; tube(M, L.pts, lod ? L.rad.map(x => x * 1.5) : L.rad, 3, { sway }); }
    for (const c of leafAt) c.L.forEach((l, i) => { if (lod === 1 && i % 2 || lod === 2 && i % 5) return; leaf(M, P.copy(c.p).add(l.o).clone(), l.d, l.u, l.s * [1, 1.35, 2.1][lod], l.s * [.7, .95, 1.5][lod], false, l.a, .10 + sway(c.p), lod < 2); }); return M.done();
  });
  const cones = []; for (let i = 0; i < steps; i += 2) { const j = Math.min(steps, i + 2); cones.push({ a: trunk.pts[i], b: trunk.pts[j].clone().addScaledVector(dirOf(trunk.pts, j), .03), ra: trunk.rad[i] * 1.02, rb: trunk.rad[j] * 1.02 }); }
  cones.push({ a: new V3(0, -.35, 0), b: new V3(0, .16, 0), ra: r * 1.75, rb: r * 1.36 }); for (const A of arms) if (A.rad[0] > .028) for (let i = 0; i + 1 < A.pts.length; i += 2) { const j = Math.min(A.pts.length - 1, i + 2); if (A.rad[i] > .02) cones.push({ a: A.pts[i], b: A.pts[j], ra: A.rad[i], rb: A.rad[j] }); }
  return { name, r, h, stand: true, lods, cones };
}
// a fallen trunk, lying along x, and the stump of one
function growLog({ name, seed, len, r }) {
  const R = rng(seed), n = 9, pts = [], rad = [], w = R() * 6; for (let i = 0; i <= n; i++) { const t = i / n; pts.push(new V3((t - .5) * len, Math.sin(t * 5 + w) * r * .16, Math.sin(t * 4 + w * 2) * r * .5)); rad.push(r * (1 - .42 * t) * (1 + (R() - .5) * .10)); }
  const arms = Array.from({ length: 5 }, () => { const i = 2 + Math.floor(R() * 6), a = R() * Math.PI, L = limb(R, pts[i], new V3(.5 * (R() - .2), Math.sin(a) * .9 + .15, Math.cos(a)).normalize(), .35 + R() * 1.1, rad[i] * .32, 3, 0, .5); return L; });
  const lods = [0, 1, 2].map(lod => { const M = new Mesh(), f = (_, i) => lod === 0 || i % (lod === 1 ? 2 : 3) === 0 || i === n; tube(M, pts.filter(f), rad.filter(f), [12, 8, 5][lod], { cap: 2, turns: Math.max(1, Math.round(r * TAU / .95)), ao: () => .9 }); if (lod < 2) for (const A of arms) tube(M, A.pts, A.rad, lod ? 3 : 6, { cap: lod ? 0 : 1 }); return M.done(); });
  const cones = []; for (let i = 0; i < n; i += 3) cones.push({ a: pts[i], b: pts[i + 3], ra: rad[i], rb: rad[i + 3] }); for (const A of arms) if (A.rad[0] > .03) cones.push({ a: A.pts[0], b: A.pts[2], ra: A.rad[0], rb: A.rad[2] }); return { name, r, len, stand: false, lods, cones };
}
function growStump(seed) {
  const R = rng(seed), r = .27, h = .75, pts = [-.3, .1, .4, h].map(y => new V3(0, y, 0)), rad = [r, r, r * .93, r * .9], a0 = R() * 6, flare = (p, a) => 1 + Math.exp(-Math.max(0, p.y + .1) / .24) * (.6 + .7 * Math.max(0, Math.cos(a * 4 + a0)) ** 2), lods = [12, 8, 5].map(s => { const M = new Mesh(); tube(M, pts, rad, s, { flare, cap: 1, turns: 2, ao: p => .6 + .4 * Math.min(1, Math.max(0, p.y)) }); return M.done(); });
  return { name: 'stump', r, h, stand: false, lods, cones: [{ a: new V3(0, -.3, 0), b: new V3(0, h + .12, 0), ra: r * 1.15, rb: r * .75 }, { a: new V3(0, -.35, 0), b: new V3(0, .16, 0), ra: r * 1.75, rb: r * 1.4 }] };
}
export const TREES = [
  growTree({ name: 'pole', seed: 3, h: 19, r: .23, limbs: 15, low: .32, leaves: 10 }), growTree({ name: 'old', seed: 14, h: 21, r: .33, limbs: 14, low: .34, fork: 1, leaves: 9, bend: .07 }),
  growTree({ name: 'forked', seed: 25, h: 18, r: .25, limbs: 12, low: .36, fork: 2, leaves: 11, bend: .08 }), growTree({ name: 'thin', seed: 36, h: 17, r: .16, limbs: 13, low: .30, leaves: 11, bend: .08 }),
  growTree({ name: 'snagged', seed: 47, h: 16, r: .22, limbs: 11, low: .30, fork: 1, snag: 2, leaves: 9, bend: .09 }), growTree({ name: 'dead', seed: 58, h: 15, r: .20, limbs: 12, low: .22, snag: 1, leaves: 2 }), growTree({ name: 'tall', seed: 69, h: 23, r: .28, limbs: 16, low: .42, leaves: 9, bend: .04 }),
  growLog({ name: 'log', seed: 4, len: 7.5, r: .26 }), growLog({ name: 'log2', seed: 9, len: 4.2, r: .20 }), growStump(8),
];

/* ---- bushes ---- */
function growShrub({ name, seed, stems, h, spread, twigsPer, leafL }) {
  const R = rng(seed), S = [], T = [], L = []; for (let i = 0; i < stems; i++) {
    const a = i / stems * TAU + R(), s = limb(R, new V3(Math.cos(a) * .05, -.06, Math.sin(a) * .05), new V3(Math.cos(a) * spread * (.4 + R()), 1, Math.sin(a) * spread * (.4 + R())).normalize(), h * (.65 + R() * .45), .013 + R() * .006, 5, -.03, .34); S.push(s);
    for (let k = 0; k < twigsPer; k++) { const t = .25 + .75 * (k + R()) / twigsPer, f = t * 4.99, j = Math.floor(f), at = s.pts[j].clone().lerp(s.pts[j + 1], f - j), b = R() * TAU, w = limb(R, at, new V3(Math.cos(b), .25 + R() * .45, Math.sin(b)).normalize(), h * (.16 + R() * .24), .0055, 3, -.04, .4); T.push(w); for (let q = 0; q < 5; q++) { const g = (q + .6) / 5 * 2.99, m = Math.floor(g), d = dirOf(w.pts, m), z = new V3().crossVectors(d, UP).multiplyScalar(q % 2 ? 1 : -1); L.push({ p: w.pts[m].clone().lerp(w.pts[m + 1], g - m), d: q === 4 ? d.clone() : d.clone().multiplyScalar(.55).add(z).add(new V3(0, R() * .5 - .3, 0)).normalize(), u: new V3((R() - .5) * .7, 1, (R() - .5) * .7).normalize(), s: leafL * (.7 + R() * .6), a: .62 + .5 * R() }); } }
  }
  return { name, lods: [0, 1, 2].map(lod => { const M = new Mesh(), sway = p => Math.max(0, p.y) * .018; for (const s of S) { const f = (_, i) => lod < 2 || i % 5 === 0; tube(M, s.pts.filter(f), s.rad.filter(f), lod ? 3 : 5, { sway }); } for (const t of T) if (!lod) tube(M, t.pts, t.rad, 3, { sway }); L.forEach((l, i) => { if (i % [1, 2, 6][lod] === 0) leaf(M, l.p, l.d, l.u, l.s * [1, 1.45, 2.3][lod], l.s * [.58, .85, 1.5][lod], !lod, l.a, sway(l.p) + .004, lod < 2); }); return M.done(); }) };
}
function growFern(seed) { // a crown of arching fronds, each with pairs of narrow leaflets
  const R = rng(seed), F = Array.from({ length: 9 }, (_, i) => ({ a: i / 9 * TAU + R() * .5, l: .45 + R() * .28, r: .8 + R() * .5, s: .7 + R() * .4 })); return { name: 'fern', lods: [15, 7, 4].map((n, lod) => { const M = new Mesh(); for (const f of F) { const c = new V3(Math.cos(f.a), 0, Math.sin(f.a)), z = new V3(-c.z, 0, c.x), rib = t => c.clone().multiplyScalar(f.l * t).add(new V3(0, f.r * f.l * Math.sin(t * 2.2) * .75, 0)); if (lod < 2) { const s = [0, .25, .5, .75, 1].filter((_, i) => !lod || i % 2 === 0); tube(M, s.map(rib), s.map(t => .0045 * (1.1 - t)), 3, {}); } for (let i = 1; i <= n; i++) { const t = .12 + .88 * i / n, at = rib(t), w = .17 * Math.sin(Math.PI * Math.min(1, t * .92 + .08)) ** .8 * f.s + .01; for (const s of [1, -1]) leaf(M, at, z.clone().multiplyScalar(s).addScaledVector(c, .45).add(new V3(0, -.12, 0)).normalize(), UP, w, [.028, .07, .13][lod], false, .30 + t * .32, .02 * t, lod < 2); } } return M.done(); }) };
}
export const BUSHES = [growShrub({ name: 'shrub', seed: 5, stems: 6, h: 1.3, spread: .55, twigsPer: 6, leafL: .135 }), growShrub({ name: 'shrub2', seed: 16, stems: 4, h: .8, spread: .8, twigsPer: 5, leafL: .11 }), growShrub({ name: 'sapling', seed: 27, stems: 1, h: 2.6, spread: .16, twigsPer: 15, leafL: .15 }), growFern(7)];

/* ---- rocks: the space inside a couple of dozen planes, with the edges worn round. planes holds normal / distance,
   and the surface is where the sum of (plane . p)^24 is one, for the picture and for bumping into alike ---- */
function growRock({ name, seed, size, faces, wear = .16, flat = [] }) {
  const R = rng(seed), A = new V3(...size), planes = [], add = (n, k) => { const d = Math.hypot(n.x * A.x, n.y * A.y, n.z * A.z) * k; planes.push(n.x / d, n.y / d, n.z / d); };
  for (let i = 0; i < faces; i++) { const y = 1 - 2 * (i + .5) / faces, a = i * 2.39996 + R() * .5, s = Math.sqrt(1 - y * y); add(new V3(Math.cos(a) * s + (R() - .5) * .3, y + (R() - .5) * .3, Math.sin(a) * s + (R() - .5) * .3).normalize(), 1 - R() * wear); } for (const [x, y, z, k] of flat) add(new V3(x, y, z).normalize(), k);
  const reach = d => { let s = 0; for (let i = 0; i < planes.length; i += 3) { const x = d.x * planes[i] + d.y * planes[i + 1] + d.z * planes[i + 2]; if (x > 0) s += x ** 24; } return 1 / s ** (1 / 24); }; const f = [1, 2.3, 4.7, 8.9].map(k => [k, R() * 9, R() * 9, R() * 9]), rough = d => { let s = 0; for (const [k, a, b, c] of f) s += Math.sin(d.x * 5 * k + a) * Math.sin(d.y * 5 * k + b) * Math.sin(d.z * 5 * k + c) / k; return s; };
  const lods = [5, 2].map((detail, lod) => { // welded, so the light runs smoothly over it
    const s = new THREE.IcosahedronGeometry(1, [7, 3][lod]), p = s.attributes.position, seen = new Map(), M = new Mesh(), d = new V3(), ix = []; for (let i = 0; i < p.count; i++) { d.fromBufferAttribute(p, i).normalize(); const key = d.toArray().map(x => Math.round(x * 5e3)).join(); let k = seen.get(key); if (k === undefined) { const r = reach(d) * (1 + rough(d) * .026); k = M.v(P.copy(d).multiplyScalar(r), d, 0, 0, 0, 1, 0); seen.set(key, k); } ix.push(k); }
    const g = M.done(); g.deleteAttribute('uv'); g.deleteAttribute('aK'); g.setAttribute('normal', new THREE.Float32BufferAttribute(M.n, 3)); g.setIndex(ix); g.computeVertexNormals(); return g; });
  const q = lods[1].attributes.position; let far = 0, wide = 0, hi = 0; for (let i = 0; i < q.count; i++) { far = Math.max(far, Math.hypot(q.getX(i), q.getY(i), q.getZ(i))); wide = Math.max(wide, Math.hypot(q.getX(i), q.getZ(i))); hi = Math.max(hi, q.getY(i)); }
  return { name, lods, planes: Float32Array.from(planes), R: far * 1.08, w: wide * .82, h: hi, hull: q.array };
}
export const ROCKS = [
  growRock({ name: 'boulder', seed: 2, size: [.92, .74, .80], faces: 26 }), growRock({ name: 'boulder2', seed: 13, size: [.80, .66, .95], faces: 20, wear: .24 }), growRock({ name: 'slab', seed: 24, size: [1.15, .27, .82], faces: 16, wear: .12, flat: [[.05, 1, 0, .86], [0, -1, .04, .9], [1, .1, .3, .9]] }),
  growRock({ name: 'slab2', seed: 35, size: [.95, .22, .78], faces: 14, wear: .16, flat: [[-.06, 1, .05, .86], [.02, -1, 0, .9], [-.8, .1, .6, .84]] }), growRock({ name: 'ledge', seed: 46, size: [1.7, .52, .78], faces: 18, wear: .14, flat: [[0, 1, .08, .84], [.1, .1, 1, .82], [0, .05, -1, .86], [1, 0, .1, .9]] }), growRock({ name: 'block', seed: 57, size: [.72, .56, .60], faces: 12, wear: .26 }),
];
