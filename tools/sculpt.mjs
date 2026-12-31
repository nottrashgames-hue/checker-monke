// Sculpts the avatar as a signed distance field, meshes it (surface nets), decimates it,
// bakes AO + skin weights and writes assets/avatar.bin + avatar.json.
// Model space: metres, origin between the eyes, +Y up, -Z forward, +X = the ape's right.
import { MeshoptSimplifier } from 'meshoptimizer';
import { writeFileSync } from 'node:fs';
await MeshoptSimplifier.ready; MeshoptSimplifier.useExperimentalFeatures = true;

import { V, add, sub, mul, dot, len, norm, cross, clamp, sstep, smin, smax, ell, sph, cone, NECK, ARM, S, E, F, H, HAND, finger, FINGERS, THUMB, TIP, armField, torsoField, bodyField, EYE, EYE_R, WIDE, headField, NAPE, all, U, N, L1, L2, W } from './ape.mjs';

/* ---------- surface nets ---------- */
function mesh(field, lo, hi, h, sym) {
  const n = lo.map((l, i) => Math.ceil((hi[i] - l) / h) + 1), [nx, ny, nz] = n;
  const g = new Float32Array(nx * ny * nz), B = 8, id = (i, j, k) => i + nx * (j + ny * k);
  const half = sym ? (nx - 1) / 2 : nx; // symmetric fields: sample x <= 0, mirror the rest
  for (let K = 0; K < nz; K += B) for (let J = 0; J < ny; J += B) for (let I = 0; I < nx && I <= half; I += B) {
    const c = field(lo[0] + (I + 4) * h, lo[1] + (J + 4) * h, lo[2] + (K + 4) * h);
    const skip = Math.abs(c) > 9 * h;
    for (let k = K; k < Math.min(K + B, nz); k++) for (let j = J; j < Math.min(J + B, ny); j++) for (let i = I; i < Math.min(I + B, nx); i++)
      g[id(i, j, k)] = skip ? c : field(lo[0] + i * h, lo[1] + j * h, lo[2] + k * h);
  }
  if (sym) for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < half; i++) g[id(nx - 1 - i, j, k)] = g[id(i, j, k)];
  const vid = new Int32Array(g.length).fill(-1), P = [], T = [];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let m = 0, sx = 0, sy = 0, sz = 0, cnt = 0; const v = [];
    for (let c = 0; c < 8; c++) { v[c] = g[id(i + (c & 1), j + (c >> 1 & 1), k + (c >> 2))]; if (v[c] < 0) m |= 1 << c; }
    if (m === 0 || m === 255) continue;
    for (let a = 0; a < 8; a++) for (const b of [1, 2, 4]) if (!(a & b)) {
      const va = v[a], vb = v[a | b]; if ((va < 0) === (vb < 0)) continue;
      const t = va / (va - vb); cnt++;
      sx += (a & 1) + (b === 1 ? t : 0); sy += (a >> 1 & 1) + (b === 2 ? t : 0); sz += (a >> 2) + (b === 4 ? t : 0);
    }
    vid[id(i, j, k)] = P.length;
    P.push([lo[0] + (i + sx / cnt) * h, lo[1] + (j + sy / cnt) * h, lo[2] + (k + sz / cnt) * h]);
  }
  const quad = (a, b, c, d, f) => { if (f) T.push(a, b, c, a, c, d); else T.push(a, c, b, a, d, c); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s = g[id(i, j, k)] < 0;
    if (s !== g[id(i + 1, j, k)] < 0) quad(vid[id(i, j - 1, k - 1)], vid[id(i, j, k - 1)], vid[id(i, j, k)], vid[id(i, j - 1, k)], s);
    if (s !== g[id(i, j + 1, k)] < 0) quad(vid[id(i - 1, j, k - 1)], vid[id(i - 1, j, k)], vid[id(i, j, k)], vid[id(i, j, k - 1)], s);
    if (s !== g[id(i, j, k + 1)] < 0) quad(vid[id(i - 1, j - 1, k)], vid[id(i, j - 1, k)], vid[id(i, j, k)], vid[id(i - 1, j, k)], s);
  }
  return { P, T };
}
const grad = (f, p, e = .0012) => norm([
  f(p[0] + e, p[1], p[2]) - f(p[0] - e, p[1], p[2]),
  f(p[0], p[1] + e, p[2]) - f(p[0], p[1] - e, p[2]),
  f(p[0], p[1], p[2] + e) - f(p[0], p[1], p[2] - e)]);

function ao(p, n) {           // cone-ish occlusion from the field itself
  const t = norm(Math.abs(n[1]) < .9 ? cross(n, [0, 1, 0]) : cross(n, [1, 0, 0])), b = cross(n, t);
  let o = 0, w = 0;
  for (let i = 0; i < 24; i++) {
    const r = Math.sqrt((i + .5) / 24) * .92, a = i * 2.39996, c = Math.sqrt(1 - r * r);
    const d = add(mul(n, c), add(mul(t, r * Math.cos(a)), mul(b, r * Math.sin(a))));
    let vis = 1;
    for (const s of [.008, .018, .035, .06, .10]) vis = Math.min(vis, clamp(all(p[0] + d[0] * s, p[1] + d[1] * s, p[2] + d[2] * s) / (s * .55) + .1, 0, 1));
    o += vis * c; w += c;
  }
  return o / w;
}

/* ---------- weights ---------- */
// bones: 0 chest, 1 belly, then per side (R,L): upper fore tw1 tw2 hand  a1 a2 b1 b2 t1 t2 elbow tw3 wrist
const PER = 14; // elbow and wrist are half-angle helpers that keep volume when the joint folds
function weights(p) {
  const w = {}, put = (b, v) => { if (v > .001) w[b] = (w[b] || 0) + v; };
  const x = Math.abs(p[0]), q = [x, p[1], p[2]], base = p[0] >= 0 ? 2 : 2 + PER;
  const t = dot(sub(q, S), ARM);
  // whichever field owns this bit of surface owns the vertex, blended across the shoulder seam
  let arm = sstep(-.022, .050, torsoField(...q) - armField(...q));
  if (x < .06) arm = 0;
  // the neck bends over a band where head and body meet, with a half-way bone so it keeps its thickness when it turns
  const hd = sstep(-.045, .048, bodyField(...q) - headField(...q)), hb = Math.max(0, 2 * hd - 1), hm = 1 - Math.abs(2 * hd - 1), keep = 1 - hb - hm; put(30, hb); put(31, hm); arm *= keep;
  const tor = keep - arm, bl = sstep(-.30, -.50, p[1]);
  put(0, tor * (1 - bl)); put(1, tor * bl);
  if (arm > 0) {
    const el = sstep(L1 - .085, L1 + .085, t);
    put(base, arm * Math.max(0, 1 - 2 * el)); put(base + 11, arm * (1 - Math.abs(2 * el - 1)));
    const fo = Math.max(0, 2 * el - 1);
    const s = clamp((t - L1 - .05) / (L2 - .07), 0, 1) * 3, i = Math.min(2, Math.floor(s)), f = s - i;
    // fingers
    const h = sub(q, W), hf = dot(h, F); let fw = 0;
    if (hf > .02) {
      let best = 9, bi = -1;
      FINGERS.forEach((g, k) => { const d = Math.min(cone(...q, g.a, g.b, g.r0, g.r1), cone(...q, g.b, g.c, g.r1, g.r2)); if (d < best) { best = d; bi = k; } });
      const g = FINGERS[bi], d1 = norm(sub(g.b, g.a)), d2 = norm(sub(g.c, g.b));
      fw = sstep(-.009, .011, dot(sub(q, g.a), d1));
      const tip = sstep(-.009, .009, dot(sub(q, g.b), d2));
      put(base + 5 + bi * 2, arm * fw * (1 - tip)); put(base + 6 + bi * 2, arm * fw * tip);
    }
    // the forearm only twists; all of the bend happens in a short band right at the wrist
    const hw = sstep(-.034, .030, t - L1 - L2), rest = arm * fo * (1 - fw), fa = rest * Math.max(0, 1 - 2 * hw), next = i === 2 ? 12 : 2 + i;
    put(base + 1 + i, fa * (1 - f)); put(base + next, fa * f); put(base + 13, rest * (1 - Math.abs(2 * hw - 1))); put(base + 4, rest * Math.max(0, 2 * hw - 1));
  }
  const a = Object.entries(w).sort((a, b) => b[1] - a[1]).slice(0, 4), s = a.reduce((s, e) => s + e[1], 0);
  while (a.length < 4) a.push([0, 0]);
  return { i: a.map(e => +e[0]), w: a.map(e => e[1] / s), arm };
}

/* ---------- build ---------- */
function build(name, field, lo, hi, h, targetTris, skinned, tidy = x => x) {
  let { P, T } = mesh(field, lo, hi, h, skinned);
  const nrm = new Float32Array(P.length * 3);
  const snap = p => { const n = grad(field, p, .0008), d = clamp(field(...p), -h * .5, h * .5); for (let c = 0; c < 3; c++) p[c] -= n[c] * d * .8; return n; };
  P.forEach((p, i) => nrm.set(snap(p), i * 3));
  const pos = new Float32Array(P.flat());
  const [idx, err] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(T), pos, 3, nrm, 3, [.35, .35, .35], null, targetTris * 3, .02, []);
  const map = new Map(), out = { p: [], n: [], ao: [], skin: [], fp: [], fn: [], si: [], sw: [] }, I = [];
  for (const v of idx) {
    if (!map.has(v)) {
      const p = P[v]; snap(p); const n = grad(field, p); map.set(v, map.size);
      out.p.push(...p); out.n.push(...n); out.ao.push(ao(p, n));
      let pm = -.02, fp = p, fn = n;
      if (skinned) {
        const w = weights(p); out.si.push(...w.i); out.sw.push(...w.w);
        const s = p[0] < 0 ? -1 : 1, q = sub([p[0] * s, p[1], p[2]], W);
        const f = dot(q, F), nn = dot(q, N), uu = dot(q, U);
        // bare palm + finger pads, as a signed distance the shader thresholds
        pm = Math.min(nn - .0015, (f - .004 - 14 * uu * uu) * .6);
        // "unrolled" position so fur strokes run down the arm
        const an = Math.atan2(ARM[0], -ARM[1]) * w.arm * s, c = Math.cos(an), sn = Math.sin(an);
        const o = [S[0] * s, S[1]], dx = p[0] - o[0], dy = p[1] - o[1];
        fp = [o[0] + dx * c + dy * sn, o[1] - dx * sn + dy * c, p[2]]; fn = [n[0] * c + n[1] * sn, -n[0] * sn + n[1] * c, n[2]];
      }
      out.skin.push(pm); out.fp.push(...fp); out.fn.push(...fn);
    }
    I.push(map.get(v));
  }
  // compact winding check: outward normals
  let good = 0; for (let t = 0; t < I.length; t += 3) {
    const g = k => out.p.slice(I[t + k] * 3, I[t + k] * 3 + 3), a = g(0);
    if (dot(cross(sub(g(1), a), sub(g(2), a)), out.n.slice(I[t] * 3, I[t] * 3 + 3)) > 0) good++;
  }
  console.log(name, 'raw tris', T.length / 3, '->', I.length / 3, 'verts', map.size, 'err', err.toFixed(4), 'outward', (good / (I.length / 3)).toFixed(3));
  return tidy({ ...out, index: I });
}
// one half of the ape. Both halves get the same new vertices along the cut, so there is no gap to see
function half(m, top) {
  const f = i => dot(sub(m.p.slice(i * 3, i * 3 + 3), NAPE.p), NAPE.n), F = Float64Array.from({ length: m.p.length / 3 }, (_, i) => f(i)), W = { p: 3, n: 3, ao: 1, skin: 1, fp: 3, fn: 3 }, made = new Map(), tri = [], edge = new Map();
  const add2 = (x, y) => { const k = x < y ? x + '_' + y : y + '_' + x; if (made.has(k)) return made.get(k); if (x > y) [x, y] = [y, x]; const t = F[x] / (F[x] - F[y]), id = m.p.length / 3; for (const a in W) for (let c = 0; c < W[a]; c++) { const u = m[a][x * W[a] + c], v = m[a][y * W[a] + c]; m[a].push(u + (v - u) * t); } const n = norm(m.n.slice(id * 3)); for (let c = 0; c < 3; c++) m.n[id * 3 + c] = n[c]; const w = weights(m.p.slice(id * 3)); m.si.push(...w.i); m.sw.push(...w.w); made.set(k, id); return id; };
  for (let t = 0; t < m.index.length; t += 3) { const v = m.index.slice(t, t + 3), s = v.map(i => F[i] > 0), n = s.filter(Boolean).length; if (n === 0 || n === 3) { if ((n === 3) === top) tri.push(v); continue; }
    const k = s.indexOf(n === 1), [a, b, c] = [v[k], v[(k + 1) % 3], v[(k + 2) % 3]], ab = add2(a, b), ac = add2(a, c); if (s[k] === top) { tri.push([a, ab, ac]); edge.set(ab, ac); } else { tri.push([ab, b, c], [ab, c, ac]); edge.set(ac, ab); } }
  const start = edge.keys().next().value, loop = []; let i = start; do { loop.push(i); i = edge.get(i); } while (i !== start && i !== undefined && loop.length < 3000); if (i !== start || loop.length !== edge.size) throw Error(`the neck is not one ring: ${loop.length} of ${edge.size}`);
  const map = new Map(), out = { p: [], n: [], ao: [], skin: [], fp: [], fn: [], si: [], sw: [], index: [] }, take = i => { if (!map.has(i)) { map.set(i, out.p.length / 3); for (const a in W) for (let c = 0; c < W[a]; c++) out[a].push(m[a][i * W[a] + c]); out.si.push(...m.si.slice(i * 4, i * 4 + 4)); out.sw.push(...m.sw.slice(i * 4, i * 4 + 4)); } return map.get(i); };
  for (const t of tri) out.index.push(...t.map(take)); out.cap = 0;
  if (!top) { // your own head is not drawn in the headset, so the body gets a lid: nobody should look down into an empty neck
    const mid = [0, 1, 2].map(c => loop.reduce((s, i) => s + m.p[i * 3 + c], 0) / loop.length), base = out.p.length / 3, ringAt = (r, h) => loop.map(i => { const q = m.p.slice(i * 3, i * 3 + 3), p = mid.map((v, c) => v + (q[c] - v) * r + NAPE.n[c] * h), nn = norm(add(mul(norm(sub(q, mid)), r * .8), NAPE.n)); out.p.push(...p); out.n.push(...nn); out.ao.push(.75); out.skin.push(-.02); out.fp.push(...p); out.fn.push(...nn); out.si.push(...m.si.slice(i * 4, i * 4 + 4)); out.sw.push(...m.sw.slice(i * 4, i * 4 + 4)); return out.p.length / 3 - 1; }), rings = [ringAt(1, 0), ringAt(.7, .012), ringAt(.35, .018), ringAt(.02, .019)], before = out.index.length, L = loop.length;
    for (let r = 0; r < 3; r++) for (let k = 0; k < L; k++) { const a = rings[r][k], b = rings[r][(k + 1) % L], c = rings[r + 1][k], d = rings[r + 1][(k + 1) % L]; out.index.push(b, a, c, b, c, d); } out.cap = out.index.length - before;
    const P = i => out.p.slice(i * 3, i * 3 + 3), [a, b, c] = out.index.slice(before, before + 3).map(P); if (dot(cross(sub(b, a), sub(c, a)), NAPE.n) < 0) for (let t = before; t < out.index.length; t += 3) [out.index[t + 1], out.index[t + 2]] = [out.index[t + 2], out.index[t + 1]]; }
  console.log("ring", [0, 1, 2].map(a => { const v = loop.map(i => m.p[i * 3 + a]); return Math.min(...v).toFixed(3) + ".." + Math.max(...v).toFixed(3); }).join(" ")); if (top) console.log("widest neck", Math.max(...loop.map(i => m.p[i * 3])).toFixed(3));
  console.log(top ? 'head' : 'body', out.index.length / 3, 'triangles', out.p.length / 3, 'verts, neck ring', loop.length); return out;
}
/* ---------- the spawn gun: one field per material, so the seams between them stay crisp ---------- */
// same axes as in the game: muzzle towards -Z, grip below, origin inside the frame above the trigger
const rbox = (x, y, z, c, h, r) => { const a = Math.abs(x - c[0]) - h[0] + r, b = Math.abs(y - c[1]) - h[1] + r, d = Math.abs(z - c[2]) - h[2] + r; return Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(d, 0)) + Math.min(Math.max(a, b, d), 0) - r; };
const AXY = .027; // height of the barrel axis
const lathe = (x, y, z, pts, r) => { // a rounded profile spun around the barrel axis: pts = [z, radius]...
  const R = Math.hypot(x, y - AXY); let d = 9; for (let i = 0; i + 1 < pts.length; i++) { const [z0, r0] = pts[i], [z1, r1] = pts[i + 1], t = clamp(((z - z0) * (z1 - z0) + (R - r0) * (r1 - r0)) / ((z1 - z0) ** 2 + (r1 - r0) ** 2), 0, 1); d = Math.min(d, Math.hypot(z - z0 - (z1 - z0) * t, R - r0 - (r1 - r0) * t)); } return d - r; };
const disc = (x, y, z, z0, z1, r, e) => { const a = Math.hypot(x, y - AXY) - r + e, b = Math.abs(z - (z0 + z1) / 2) - (z1 - z0) / 2 + e; return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0) - e; };
const shellBase = (x, y, z) => cone(x * 1.12, y, z, [0, AXY, -.068], [0, .0265, .038], .0255, .0295); // one smooth teardrop
const lowLine = (y, z) => y - .009 - .05 * z;
const gunShell = (x, y, z) => smax(smax(shellBase(x, y, z), -lowLine(y, z), .004), -(z + .090), .005);
function gunFrame(x, y, z) {
  x = Math.abs(x); let d = Math.max(shellBase(x, y, z) + .0024, y - .045);
  d = smin(d, rbox(x, y, z, [0, .002, -.020], [.0145, .0115, .056], .008), .010);
  // grip: a smooth oval that leans back
  const t = clamp((y + .088) / .090, 0, 1), cz = .0485 - .0215 * t, g = Math.max(y - .012, -.090 - y), ex = .0155 + .002 * Math.exp(-(((y + .040) / .026) ** 2)), ez = .0215 + .003 * sstep(.35, 0, t), k = Math.hypot(x / ex, (z - cz) / ez);
  d = smin(d, smax((k - 1) * Math.min(ex, ez), g, .012), .014); d = smin(d, ell(x, y, z, [0, .008, .054], [.0125, .008, .015]), .012);
  // trigger guard
  const qz = Math.abs(z + .0165 + .10 * y) - .0165, qy = Math.abs(y + .0225) - .0100, loop = Math.abs(Math.hypot(Math.max(qz, 0), Math.max(qy, 0)) + Math.min(Math.max(qz, qy), 0) - .0085);
  d = smin(d, Math.hypot(loop, Math.max(0, x - .0035)) - .0027, .004);
  return Math.min(d, disc(x, y, z, -.136, -.080, .0195, .003)); // plain round barrel
}
const gunTrigger = (x, y, z) => smin(cone(x, y, z, [0, -.006, -.0085], [0, -.0165, -.0125], .0036, .0033), cone(x, y, z, [0, -.0165, -.0125], [0, -.0270, -.0180], .0033, .0028), .004);
const BELL = Array.from({ length: 13 }, (_, i) => { const t = i / 12 * 2 - 1; return [-.144 + t * .0145, .0155 + .0070 * Math.sqrt(1 - .75 * t * t)]; });
const gunMuzzle = (x, y, z) => lathe(x, y, z, BELL, .0045);
const gunGlow = (x, y, z) => Math.min(ell(x, y, z, [0, AXY, -.150], [.0150, .0150, .0110]), cone(x, y, z, [0, .0500, -.044], [0, .0525, .010], .0085, .0085)); // the lens and the one light on top
const GUN = [ // field, colour, gloss, glow, bounds, triangles
  [gunShell, '#f3efe4', .75, 0, [[-.040, -.004, -.098], [.040, .062, .074]], 4000], [gunFrame, '#2b313a', .35, 0, [[-.031, -.096, -.140], [.031, .054, .080]], 4500],
  [gunTrigger, '#aab4bf', 1, 0, [[-.006, -.034, -.026], [.006, .002, .000]], 300], [gunMuzzle, '#f3efe4', .75, 0, [[-.031, -.006, -.170], [.031, .060, -.120]], 2000], [gunGlow, '#3fe9ff', 0, 1, [[-.020, .008, -.166], [.020, .072, .022]], 1500],
];
/* ---------- wounds for the ragdolls: what is left when a joint is pulled apart. +Y points out of the wound ---------- */
const hash = n => { const s = Math.sin(n * 127.1 + 3.7) * 43758.5453; return s - Math.floor(s); };
const lump = (x, y, z, f) => (Math.sin(x * f + 1.3 * Math.sin(z * f * .8)) + Math.sin(y * f * 1.1 + 2 + 1.1 * Math.sin(x * f * .9)) + Math.sin(z * f * .95 + 4 + 1.2 * Math.sin(y * f * .7))) / 3;
const blend = (a, b, t) => a.map((v, i) => v + (b[i] - v) * clamp(t, 0, 1)), BONE = [.80, .70, .50], BLOOD = [.16, .003, .004], MEAT = [.36, .016, .016], FAT = [.72, .42, .13], SINEW = [.70, .36, .28];
const bundles = (n, seed, spread, len, rad) => Array.from({ length: n }, (_, i) => { const a = (i + hash(seed + i) * .8) / n * 6.283, R = spread * (.62 + .38 * hash(seed + i * 3 + 1)), h = len * (.35 + .65 * hash(seed + i * 5 + 2)), q = a + (hash(seed + i * 7) - .5) * 1.2, lean = R * (1.0 + .35 * hash(seed + i)); return { a: [Math.cos(a) * R, -.012, Math.sin(a) * R], b: [Math.cos(q) * lean, h, Math.sin(q) * lean], r: rad * (.7 + .6 * hash(seed + i * 11)) }; });
const MUSCLE = bundles(13, 1, .031, .021, .0088), CORE = bundles(8, 40, .018, .014, .0075), CORDS = bundles(7, 80, .030, .040, .0028);
const flesh = (x, y, z) => {
  let d = ell(x, y, z, [0, -.014, 0], [.0465, .0190, .0465]) + lump(x, y, z, 330) * .0016; for (const m of MUSCLE) d = smin(d, cone(x, y, z, m.a, m.b, m.r, m.r * .55), .0035); for (const m of CORE) d = smin(d, cone(x, y, z, m.a, m.b, m.r, m.r * .6), .003);
  return d + lump(x, y * .35, z, 900) * .0006; // fibres run outward
};
const fleshCol = p => { const n = lump(...p, 420) * .5 + .5, deep = sstep(.004, -.010, p[1]); return blend(blend(MEAT, [.52, .06, .045], n * n), BLOOD, deep * .75 + (lump(p[2], p[0], p[1], 210) > .25 ? .5 : 0)); };
// a shaft snapped across: hollow, with long splinters
const snapped = (x, y, z) => { const a = Math.atan2(z, x), R = Math.hypot(x, z), edge = .030 + .0075 * Math.sin(a + .6) + .0045 * Math.abs(((a * 1.9 + 7) % 1) - .5) * 2 + .0055 * Math.abs(((a * 3.3 + 9) % 1) - .5) * 2; let d = R - .0118 - .0022 * sstep(.012, -.012, y) - .0006 * Math.sin(a * 3); d = smax(d, y - edge, .0008); d = smax(d, -(y + .024), .002); return smax(d, -Math.max(R - .0068, .010 - y), .001); };
// neck: two vertebrae with the cord trailing out
const SCRAPS = bundles(9, 200, .019, .006, .0048).map(m => ({ a: [m.a[0], -.012, m.a[2]], b: [m.b[0] * .85, .004 + m.b[1], m.b[2] * .85], r: m.r })), scraps = (x, y, z) => { let d = 9; for (const m of SCRAPS) d = smin(d, cone(x, y, z, m.a, m.b, m.r, m.r * .4), .002); return d + lump(x, y, z, 600) * .0010; };
// gristle and torn meat that clings to the root of a bone
const CLING = bundles(11, 300, .0165, .024, .0056).map(m => ({ a: [m.a[0], -.020, m.a[2]], b: [m.b[0] * .72, m.b[1] - .002, m.b[2] * .72], r: m.r })), cling = (x, y, z) => { let d = 9; for (const m of CLING) d = smin(d, cone(x, y, z, m.a, m.b, m.r, m.r * .35), .003); return d + lump(x, y * .4, z, 700) * .0009; };
const clingCol = p => blend(fleshCol(p), SINEW, lump(...p, 300) > .3 ? .6 : 0), CL = [cling, clingCol, 1, 0, [[-.034, -.030, -.034], [.034, .034, .034]], 420];
// the empty socket a joint came out of: a gristle ring round a smooth cup
const cup = (x, y, z) => { const a = Math.atan2(z, x), rim = Math.hypot(Math.hypot(x, z) - .0215, y - .006 - .0020 * Math.sin(a * 3)) - .0056 - .0010 * Math.sin(a * 7 + 1), bowl = smax(ell(x, y, z, [0, -.006, 0], [.0250, .0150, .0250]), -sph(x, y, z, [0, .0190, 0], .0225), .003); return smin(rim, bowl, .004) + lump(x, y, z, 480) * .0005; };
const gob = (x, y, z) => { let d = ell(x, y, z, [0, 0, 0], [.0165, .0100, .0125]); d = smin(d, cone(x, y, z, [.004, 0, 0], [.024, .004, .006], .0070, .0024), .005); d = smin(d, cone(x, y, z, [-.006, 0, .002], [-.021, -.003, -.009], .0062, .0020), .005); d = smin(d, sph(x, y, z, [-.004, .006, .006], .0070), .004); return d + lump(x, y, z, 420) * .0016 + lump(x * .5, y, z, 1000) * .0006; };
const STUMPS = {
  gob: [[gob, p => blend(fleshCol([p[0], .01, p[2]]), FAT, lump(...p, 190) > .45 ? .7 : 0), 1, 0, [[-.030, -.018, -.022], [.032, .020, .022]], 220]],
};
const MODEL = STUMPS[process.argv[2]] ?? GUN;
const gunAll = (x, y, z) => { let d = 9; for (const g of MODEL) if (!g[3]) d = Math.min(d, g[0](x, y, z)); return d; };
function buildGun() {
  const out = { p: [], n: [], ao: [], col: [], fx: [], index: [] }, hex = h => [1, 3, 5].map(i => (parseInt(h.slice(i, i + 2), 16) / 255) ** 2.2);
  for (const [f, colour, gloss, glow, [lo, hi], tris] of MODEL) {
    const h = .00105, { P, T } = mesh(f, lo, hi, h, false), nrm = new Float32Array(P.length * 3), C = typeof colour === 'function' ? null : hex(colour);
    const snap = p => { for (let k = 0; k < 2; k++) { const n = grad(f, p, .0004), d = clamp(f(...p), -h * .5, h * .5); for (let c = 0; c < 3; c++) p[c] -= n[c] * d * .8; } return grad(f, p, .0004); };
    P.forEach((p, i) => nrm.set(snap(p), i * 3)); const [idx] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(T), new Float32Array(P.flat()), 3, nrm, 3, [.25, .25, .25], null, tris * 3, .02, []), map = new Map(), base = out.p.length / 3;
    for (const v of idx) { if (!map.has(v)) { map.set(v, base + map.size); const p = P[v], n = [...nrm.slice(v * 3, v * 3 + 3)]; out.p.push(...p); out.n.push(...n); out.col.push(...(C ?? colour(p))); out.fx.push(gloss, glow); out.ao.push(glow ? 1 : gunAo(p, n)); } out.index.push(map.get(v)); }
    console.log(' ', f.name, T.length / 3, '->', idx.length / 3);
  }
  return out;
}
function gunAo(p, n) {
  const t = norm(Math.abs(n[1]) < .9 ? cross(n, [0, 1, 0]) : cross(n, [1, 0, 0])), b = cross(n, t); let o = 0, w = 0;
  for (let i = 0; i < 16; i++) { const r = Math.sqrt((i + .5) / 16) * .92, a = i * 2.39996, c = Math.sqrt(1 - r * r), d = add(mul(n, c), add(mul(t, r * Math.cos(a)), mul(b, r * Math.sin(a)))); let vis = 1; for (const s of [.002, .005, .011, .022]) vis = Math.min(vis, clamp(gunAll(p[0] + d[0] * s, p[1] + d[1] * s, p[2] + d[2] * s) / (s * .55) + .12, 0, 1)); o += vis * c; w += c; }
  return o / w;
}

// usage: node tools/sculpt.mjs ape|gun|gob   (independent, so `npm run sculpt` runs them at once). "ape" writes head and body
const part = process.argv[2], hard = part !== 'ape', t0 = Date.now();
function save(part, m) {
  const chunks = [], layout = {}; let off = 0;
  const push = (key, arr) => { const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength); chunks.push(b); layout[key] = { t: arr.constructor.name, o: off, n: arr.length }; off += b.length; const pad = (4 - off % 4) % 4; if (pad) { chunks.push(Buffer.alloc(pad)); off += pad; } };
  const i8 = a => Int8Array.from(a, v => Math.round(clamp(v, -1, 1) * 127));
  const u8 = a => Uint8Array.from(a, v => Math.round(clamp(v, 0, 1) * 255));
  push('position', new Float32Array(m.p)); push('normal', i8(m.n)); push('ao', u8(m.ao));
  if (hard) { push('color', u8(m.col.map(c => c ** (1 / 2.2)))); push('fx', u8(m.fx)); } else { push('palm', new Float32Array(m.skin)); push('furPos', new Float32Array(m.fp)); push('furNormal', i8(m.fn)); }
  push('index', new Uint16Array(m.index));
  // the menu's little apes share the vertices but draw a lighter set of triangles; the neck ring stays put so the halves still meet
  if (!hard) { push('lod', new Uint16Array(MeshoptSimplifier.simplify(new Uint32Array(m.index), new Float32Array(m.p), 3, Math.floor(m.index.length * .36 / 3) * 3, .03, ['LockBorder'])[0])); push('skinIndex', new Uint8Array(m.si)); push('skinWeight', new Float32Array(m.sw)); }
  const meta = hard ? { layout } : { layout, cap: m.cap, nape: NAPE, eye: { c: [EYE[0] * WIDE, EYE[1], EYE[2]], r: EYE_R }, rig: { neck: NECK, shoulder: S, elbow: E, wrist: W, armDir: ARM, thumbDir: U, palmDir: N, L1, L2, fingers: FINGERS.map(g => ({ a: g.a, b: g.b, c: g.c })) } };
  writeFileSync(`assets/${part}.bin`, Buffer.concat(chunks)); writeFileSync(`assets/${part}.json`, JSON.stringify(meta)); console.log(part, 'bytes', off, 'in', ((Date.now() - t0) / 1000).toFixed(1) + 's');
}
if (hard) save(part, buildGun()); else { const m = build('ape', all, [-.756, -.88, -.18], [.756, .24, .25], .0042, 26500, true); const copy = () => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, [...v]])); save('head', half(copy(), true)); save('body', half(copy(), false)); }
