// Sculpts the avatar as a signed distance field, meshes it (surface nets), decimates it,
// bakes AO + skin weights and writes assets/avatar.bin + avatar.json.
// Model space: metres, origin between the eyes, +Y up, -Z forward, +X = the ape's right.
import { MeshoptSimplifier } from 'meshoptimizer';
import { writeFileSync } from 'node:fs';
await MeshoptSimplifier.ready; MeshoptSimplifier.useExperimentalFeatures = true;

/* ---------- vec + sdf helpers ---------- */
const V = (x, y, z) => [x, y, z];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = a => Math.hypot(a[0], a[1], a[2]);
const norm = a => mul(a, 1 / (len(a) || 1));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * .25; };
const smax = (a, b, k) => -smin(-a, -b, k);
const ell = (x, y, z, c, r) => {
  const px = x - c[0], py = y - c[1], pz = z - c[2];
  const k0 = Math.hypot(px / r[0], py / r[1], pz / r[2]);
  const k1 = Math.hypot(px / (r[0] * r[0]), py / (r[1] * r[1]), pz / (r[2] * r[2]));
  return k1 < 1e-9 ? -Math.min(...r) : k0 * (k0 - 1) / k1;
};
const sph = (x, y, z, c, r) => Math.hypot(x - c[0], y - c[1], z - c[2]) - r;
const cone = (x, y, z, a, b, ra, rb) => { // tapered capsule
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2];
  const t = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz), 0, 1);
  return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - (ra + (rb - ra) * t);
};

/* ---------- skeleton (right side, mirrored for left) ---------- */
const NECK = V(0, -.135, .072);
const ARM = norm(V(.68, -.73, 0));                 // rest arm direction
const S = V(.142, -.215, .072), L1 = .31, L2 = .31;
const E = add(S, mul(ARM, L1)), W = add(E, mul(ARM, L2));
const F = ARM, U = V(0, 0, -1), N = V(-.73 / Math.hypot(.68, .73), -.68 / Math.hypot(.68, .73), 0); // fingers, thumb side, palm normal
const H = (f, u, n) => add(W, add(mul(F, f), add(mul(U, u), mul(N, n))));
const HAND = .82; // overall hand size; PALM in src/avatar.js follows it
const finger = (f, u, n, df, du, dn, l1, l2, r0, r1, r2) => {
  [f, u, n, l1, l2, r0, r1, r2] = [f, u, n, l1, l2, r0, r1, r2].map(v => v * HAND);
  const a = H(f, u, n), d = norm([df, du, dn]);
  const d2 = norm([df, du * .8, dn + .08]);
  const toW = v => add(mul(F, v[0]), add(mul(U, v[1]), mul(N, v[2])));
  const b = add(a, mul(toW(d), l1)), c = add(b, mul(toW(d2), l2));
  return { a, b, c, r0, r1, r2 };
};
const FINGERS = [ // two chunky fingers and a thumb (the thumb is always last)
  finger(.088, .0262, 0, 1, .13, .04, .046, .038, .0238, .0232, .0222),
  finger(.088, -.0262, 0, 1, -.13, .04, .045, .036, .0236, .0230, .0220),
  finger(.030, .036, .004, .64, .76, .18, .042, .035, .0228, .0222, .0212),
];
const THUMB = FINGERS.length - 1;

/* ---------- body field ---------- */
// constants hoisted out of the hot loop
const TIP = H(.2, 0, 0);
function armField(x, y, z) {
  const far = cone(x, y, z, S, TIP, 0, 0); if (far > .22) return far - .13;
  // plump, even arms: one long soft taper, no muscles
  let d = sph(x, y, z, S, .072);
  d = smin(d, cone(x, y, z, S, E, .076, .054), .04);
  d = Math.min(d, cone(x, y, z, E, W, .054, .039)); // same radius at the joint, so no blend: blending swells the elbow
  // hand
  const q = sub([x, y, z], W); let f = dot(q, F), u = dot(q, U), n = dot(q, N);
  if (f > -.05) {
    f /= HAND; u /= HAND; n /= HAND;
    const rf = Math.abs(f - .052) - .024, ru = Math.abs(u) - (.028 + .05 * clamp(f - .02, 0, .07)), rn = Math.abs(n) - .003;
    const palm = Math.hypot(Math.max(rf, 0), Math.max(ru, 0), Math.max(rn, 0)) + Math.min(Math.max(rf, ru, rn), 0) - .0205;
    d = smin(d, palm * HAND, .035);
    let fd = 9;
    for (let i = 0; i < FINGERS.length; i++) { const g = FINGERS[i];
      const q1 = smin(cone(x, y, z, g.a, g.b, g.r0, g.r1), cone(x, y, z, g.b, g.c, g.r1, g.r2), .003);
      fd = smin(fd, q1, i < THUMB ? .004 : .012);
    }
    d = smin(d, fd, .012);
  }
  return d;
}
function torsoField(x, y, z) {
  let d = ell(x, y, z, [0, -.275, .078], [.136, .130, .106]);           // chest
  d = smin(d, ell(x, y, z, [0, -.420, .058], [.142, .168, .130]), .07);  // soft round tummy
  d = smin(d, ell(x, y, z, [0, -.510, .064], [.126, .094, .114]), .06);  // rounded base, no legs
  d = smin(d, cone(x, y, z, [0, -.150, .075], [.120, -.212, .078], .062, .063), .07); // soft shoulders
  d = smin(d, cone(x, y, z, [0, -.10, .066], [0, -.2, .075], .070, .085), .05);  // neck
  return d;
}
const bodyField = (x, y, z) => { x = Math.abs(x); return smin(torsoField(x, y, z), armField(x, y, z), .035); };

/* ---------- head field ---------- */
const EYE = V(.0425, .016, -.0690), EYE_R = .0345; // round balls that bulge well out of the flat face
const WIDE = 1.13; // head width; the face paint in src/avatar.js uses the same number
function headField(x, y, z) {
  const ax = Math.abs(x) / WIDE;
  let d = ell(ax, y, z, [0, .043, .045], [.116, .116, .124]);                    // cranium
  d = smin(d, ell(ax, y, z, [0, -.045, .045], [.098, .075, .092]), .05);          // back jaw
  d = smin(d, ell(ax, y, z, [0, -.034, -.022], [.100, .088, .080]), .05);         // face
  d = smax(d, -(z + .078), .045);                                                 // ...pressed flat; nose and mouth are painted on
  // ears
  let ear = ell(ax, y, z, [.124, .022, .052], [.021, .043, .036]);
  ear = smax(ear, -ell(ax, y, z, [.143, .021, .040], [.016, .028, .024]), .008);
  d = smin(d, ear, .014);
  return d;
}
// head and body are one skin: they melt together into a short thick neck, and are only parted afterwards, along a plane that slopes up from under the chin
const NAPE = { p: [0, -.120, .050], n: norm([0, 1, -.42]) };
function all(x, y, z) { const b = bodyField(x, y, z), h = headField(x, y, z); return smin(b, h, .055); }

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
const cords = (x, y, z) => { let d = 9; for (const m of CORDS) d = Math.min(d, cone(x, y, z, m.a, m.b, m.r, m.r * .45)); return d + lump(x, y, z, 700) * .0004; };
const fatRim = (x, y, z) => { const a = Math.atan2(z, x), R = .0425 + .0022 * Math.sin(a * 5 + 1), h = -.004 + .0045 * Math.sin(a * 3) + .0025 * Math.sin(a * 11 + 2); return Math.hypot(Math.hypot(x, z) - R, (y - h) * .8) - .0030 - .0010 * Math.sin(a * 9 + 1) - .0006 * Math.sin(a * 17) + lump(x, y, z, 600) * .0009; };
const fleshCol = p => { const n = lump(...p, 420) * .5 + .5, deep = sstep(.004, -.010, p[1]); return blend(blend(MEAT, [.52, .06, .045], n * n), BLOOD, deep * .75 + (lump(p[2], p[0], p[1], 210) > .25 ? .5 : 0)); };
// blood soaks the bone at its root and runs up it in streaks
const boneCol = (from, to) => p => { const a = Math.atan2(p[2], p[0]), streak = .5 + .5 * Math.sin(a * 4 + Math.sin(p[1] * 260)), t = sstep(to, from, p[1] + streak * .010 - .005) + (lump(...p, 520) > .42 ? .35 : 0); return blend(blend(BONE, [.62, .46, .27], lump(...p, 260) * .5 + .3), [.30, .012, .010], t * .92); };
// the ball end that popped out of the socket: shaft, neck, head, two knuckles
const ballBone = (x, y, z) => { let d = cone(x, y, z, [0, -.02, 0], [.002, .030, 0], .0098, .0108); d = smin(d, sph(x, y, z, [-.0045, .0470, .001], .0172), .008); d = smin(d, sph(x, y, z, [.0125, .0390, .003], .0095), .006); d = smin(d, sph(x, y, z, [.006, .0370, -.0100], .0070), .005); return smax(d, -(Math.abs(x + .004) - .0012 + Math.abs(z - .012) * .4), .002) + lump(x, y, z, 520) * .0003; };
const ballCol = p => { const c = boneCol(.020, .054)(p), top = sstep(.044, .052, p[1]); return blend(c, [.72, .74, .72], top * .8 * (1 - (lump(...p, 300) > .3 ? .7 : 0))); }; // gristle shines on the head
// a shaft snapped across: hollow, with long splinters
const snapped = (x, y, z) => { const a = Math.atan2(z, x), R = Math.hypot(x, z), edge = .030 + .0075 * Math.sin(a + .6) + .0045 * Math.abs(((a * 1.9 + 7) % 1) - .5) * 2 + .0055 * Math.abs(((a * 3.3 + 9) % 1) - .5) * 2; let d = R - .0118 - .0022 * sstep(.012, -.012, y) - .0006 * Math.sin(a * 3); d = smax(d, y - edge, .0008); d = smax(d, -(y + .024), .002); return smax(d, -Math.max(R - .0068, .010 - y), .001); };
const marrow = (x, y, z) => Math.max(Math.hypot(x, z) - .0074, Math.abs(y - .010) - .0115) + lump(x, y, z, 900) * .0016;
// neck: two vertebrae with the cord trailing out
const vertebra = (x, y, z, h) => { const Y = y - h; let d = smax(Math.hypot(x, z * 1.15) - .0150 + .0022 * (1 - (Y / .008) ** 2 * .9), Math.abs(Y) - .0078, .003); d = smin(d, cone(x, y, z, [0, h, .012], [0, h - .008, .0350], .0052, .0030), .004); const X = Math.abs(x); d = smin(d, cone(X, y, z, [.010, h, .009], [.0295, h - .002, .0145], .0050, .0030), .004); return smax(d, -Math.max(Math.hypot(x, z - .0165) - .0048, -9), .002); };
const spine = (x, y, z) => vertebra(x, y, z, 0) + lump(x, y, z, 480) * .0005;
const discs = (x, y, z) => smax(Math.hypot(x, z * 1.1) - .0146, Math.abs(y + .0128) - .0052, .003) + lump(x, y, z, 700) * .0007;
const SCRAPS = bundles(9, 200, .019, .006, .0048).map(m => ({ a: [m.a[0], -.012, m.a[2]], b: [m.b[0] * .85, .004 + m.b[1], m.b[2] * .85], r: m.r })), scraps = (x, y, z) => { let d = 9; for (const m of SCRAPS) d = smin(d, cone(x, y, z, m.a, m.b, m.r, m.r * .4), .002); return d + lump(x, y, z, 600) * .0010; };
// gristle and torn meat that clings to the root of a bone
const CLING = bundles(11, 300, .0165, .024, .0056).map(m => ({ a: [m.a[0], -.020, m.a[2]], b: [m.b[0] * .72, m.b[1] - .002, m.b[2] * .72], r: m.r })), cling = (x, y, z) => { let d = 9; for (const m of CLING) d = smin(d, cone(x, y, z, m.a, m.b, m.r, m.r * .35), .003); return d + lump(x, y * .4, z, 700) * .0009; };
const clingCol = p => blend(fleshCol(p), SINEW, lump(...p, 300) > .3 ? .6 : 0), CL = [cling, clingCol, 1, 0, [[-.034, -.030, -.034], [.034, .034, .034]], 420];
// the empty socket a joint came out of: a gristle ring round a smooth cup
const cup = (x, y, z) => { const a = Math.atan2(z, x), rim = Math.hypot(Math.hypot(x, z) - .0215, y - .006 - .0020 * Math.sin(a * 3)) - .0056 - .0010 * Math.sin(a * 7 + 1), bowl = smax(ell(x, y, z, [0, -.006, 0], [.0250, .0150, .0250]), -sph(x, y, z, [0, .0190, 0], .0225), .003); return smin(rim, bowl, .004) + lump(x, y, z, 480) * .0005; };
const cupCol = p => { const R = Math.hypot(p[0], p[2]); return blend(blend([.70, .66, .60], [.52, .20, .17], sstep(.014, .024, R)), [.24, .008, .010], (lump(...p, 230) * .5 + .5) * .75); };
const gob = (x, y, z) => { let d = ell(x, y, z, [0, 0, 0], [.0165, .0100, .0125]); d = smin(d, cone(x, y, z, [.004, 0, 0], [.024, .004, .006], .0070, .0024), .005); d = smin(d, cone(x, y, z, [-.006, 0, .002], [-.021, -.003, -.009], .0062, .0020), .005); d = smin(d, sph(x, y, z, [-.004, .006, .006], .0070), .004); return d + lump(x, y, z, 420) * .0016 + lump(x * .5, y, z, 1000) * .0006; };
/* ---- what is inside: teeth and jaw (each half on its own, since a body can be torn down the middle), and the organs ---- */
// both rows of teeth run round the same curve, from the middle to the back. numbers are places in the resting head
const ARCH = [[0, -.0650], [.012, -.0635], [.0235, -.0560], [.0320, -.0430], [.0375, -.0270], [.0405, -.0100], [.0415, .0060]], alongArch = t => { let L = 0; for (let i = 0; i + 1 < ARCH.length; i++) { const [a, b] = [ARCH[i], ARCH[i + 1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L + l >= t || i + 2 === ARCH.length) { const f = (t - L) / l; return { x: a[0] + (b[0] - a[0]) * f, z: a[1] + (b[1] - a[1]) * f, tx: (b[0] - a[0]) / l, tz: (b[1] - a[1]) / l }; } L += l; } };
const JAW = [0, -.085, -.045], UPPER = [0, -.045, -.045]; // the middles these two sculpts are measured from (also in src/physics.js)
// width along the row, height, thickness: two incisors, a canine, two premolars, two molars
const TOOTH = [[.0048, .0088, .0027], [.0043, .0082, .0026], [.0046, .0102, .0034], [.0046, .0076, .0042], [.0047, .0074, .0045], [.0058, .0072, .0054], [.0056, .0068, .0054]];
const teethRow = (dir, base) => { let t = 0; const T = TOOTH.map(([w, h, d], i) => { const a = alongArch(t + w); t += w * 2 + .0003; return { ...a, w, h: h * (dir > 0 && i < 2 ? .88 : 1), d, i, lean: (hash(i * 7 + dir) - .5) * .10 }; }); return (x, y, z) => { let D = 9; for (const a of T) { const dx = x - a.x, dz = z - a.z; if (Math.hypot(dx, dz) > .016) continue; const u = dx * a.tx + dz * a.tz + (y - base) * a.lean, v = -dx * a.tz + dz * a.tx, up = (y - base) * dir, k = clamp(up / a.h, 0, 1);
  const molar = a.i > 2, ww = a.w * (molar ? 1 - .10 * k * k : a.i === 2 ? 1 - .62 * k ** 1.7 : .90 + .14 * k - .10 * k * k), dd = a.d * (molar ? 1 - .12 * k : 1 - .62 * k), top = a.h + (molar ? .0011 * Math.cos(u / a.w * 4.6) * Math.cos(v / a.d * 3.1) : a.i === 2 ? .0006 : -.0004 * (u / a.w) ** 2), r = molar ? .0016 : .0011;
  const q = [Math.abs(u) - ww + r, up > top / 2 ? up - top + r : -.006 - up + r, Math.abs(v) - dd + r]; D = Math.min(D, Math.hypot(Math.max(q[0], 0), Math.max(q[1], 0), Math.max(q[2], 0)) + Math.min(Math.max(...q), 0) - r); } return D; }; };
const archTube = (x, y, z, Y, r, squash = 1) => { let d = 9; for (let i = 0; i + 1 < ARCH.length; i++) d = smin(d, cone(x, y * squash, z, [ARCH[i][0], Y * squash, ARCH[i][1]], [ARCH[i + 1][0], Y * squash, ARCH[i + 1][1]], r, r), .002); return d; };
const gumEdge = (x, z, dir) => .0009 * Math.cos((Math.hypot(x, z + .02)) * 700) * dir, lowT = teethRow(1, -.0720), upT = teethRow(-1, -.0420), RAMUS = [[.0425, -.085, .006], [.0465, -.070, .017], [.0470, -.048, .022]];
const halfOf = (f, [cx, cy, cz]) => (x, y, z) => Math.max(f(x + cx, y + cy, z + cz), -x);
const jawBone = (x, y, z) => { let d = archTube(x, y, z, -.0865, .0072, .72); d = smin(d, cone(x, y, z, [0, -.0935, -.0645], [.010, -.0935, -.0625], .0066, .0055), .006); d = smin(d, cone(x, y, z, ...RAMUS.slice(0, 2), .0092, .0068), .006); d = smin(d, cone(x, y, z, ...RAMUS.slice(1), .0066, .0050), .004); d = smin(d, sph(x, y, z, [.0470, -.0440, .0235], .0066), .003); d = smin(d, cone(x, y, z, [.0450, -.066, .010], [.0445, -.050, .006], .0040, .0022), .004); return d + lump(x, y, z, 420) * .0004; };
const lowGum = (x, y, z) => archTube(x, y + gumEdge(x, z, 1), z, -.0762, .0061, .85) + lump(x, y, z, 700) * .0003, upBone = (x, y, z) => archTube(x, y, z, -.0290, .0070, .8) + lump(x, y, z, 420) * .0004, upGum = (x, y, z) => archTube(x, y + gumEdge(x, z, -1), z, -.0380, .0061, .85) + lump(x, y, z, 700) * .0003;
const palate = (x, y, z) => smax(ell(x, y, z, [0, -.040, -.020], [.0400, .0200, .0420]), -ell(x, y, z, [0, -.050, -.020], [.0350, .0190, .0390]), .002) + Math.abs(Math.sin(z * 420)) * .0005, tongue = (x, y, z) => smax(smin(ell(x, y, z, [.004, -.0660, -.030], [.0190, .0072, .0260]), ell(x, y, z, [0, -.071, -.004], [.0200, .0110, .0220]), .010), -(Math.abs(x) - .0004 + Math.max(0, .0008 - Math.abs(y + .059) * .2)), .002) + lump(x, y, z, 1100) * .0004;
// the muscle slung between the two sides of the jaw, torn off at the back
const mouthFloor = (x, y, z) => { const a = Math.abs(x); let d = ell(x, y, z, [0, -.0850, -.024], [.0405, .0090, .0400]); d = smin(d, cone(x, y, z, [.006, -.084, -.052], [.009, -.081, .012], .0062, .0085), .006); d = smin(d, cone(x, y, z, [.024, -.084, -.036], [.027, -.080, .012], .0055, .0080), .006); d = smax(d, z - .012 - .010 * Math.sin(a * 230) * Math.sin(y * 300 + a * 90), .004); return d + .0008 * Math.sin(a * 900 + z * 60 + lump(x, y, z, 90) * 6) + lump(x, y, z, 300) * .0012; }, floorCol = p => { const k = lump(...p, 260) * .5 + .5, f = Math.sin(Math.abs(p[0]) * 900 + p[2] * 60 + lump(...p, 90) * 6) * .5 + .5; return blend(blend([.24, .014, .018], [.50, .08, .075], f * .8 + k * .3), [.60, .40, .24], lump(p[2], p[0], p[1], 420) > .45 ? .55 : 0); };
const from = (o, f) => p => f(p.map((v, i) => v + o[i])), ivory = dir => from(dir > 0 ? JAW : UPPER, p => { const k = clamp((p[1] - (dir > 0 ? -.072 : -.042)) * dir / .009, 0, 1), n = lump(...p, 260) * .5 + .5; return blend(blend([.60, .40, .17], [.84, .77, .58], k * 1.5 + .1 * n), [.80, .78, .70], (k - .55) * 1.6); }), gumCol = p => blend([.62, .17, .17], [.40, .05, .06], lump(...p, 330) * .6 + .4), tongueCol = p => blend([.55, .14, .15], [.66, .27, .25], lump(...p, 900) * .5 + .4), deadBone = p => blend(blend(BONE, [.62, .46, .27], lump(...p, 260) * .5 + .3), [.30, .012, .010], lump(...p, 170) * 1.1 + .25);
// organs
const lungF = (x, y, z) => { let d = ell(x, y, z, [0, -.004, 0], [.036, .072, .044]); d = smin(d, ell(x, y, z, [.002, -.045, .004], [.038, .040, .046]), .02); d = smax(d, -(Math.abs(y + .012 + z * .55 + .004 * Math.sin(z * 120)) - .0009), .005); return smax(d, -ell(x, y, z, [-.036, .008, -.006], [.014, .034, .022]), .012) + lump(x, y, z, 260) * .0010; };
const heartF = (x, y, z) => { let d = ell(x, y, z, [0, .006, 0], [.026, .026, .023]); d = smin(d, sph(x, y, z, [-.007, -.022, -.006], .0125), .022); d = smin(d, ell(x, y, z, [.014, .020, .004], [.014, .012, .013]), .008); return d + lump(x, y, z, 380) * .0007; }, pipeF = (x, y, z) => { let d = cone(x, y, z, [-.004, .022, 0], [-.006, .046, .002], .0085, .0078); d = smin(d, cone(x, y, z, [-.006, .046, .002], [.012, .052, .008], .0078, .0066), .004); d = Math.min(d, cone(x, y, z, [.012, .024, -.006], [.016, .048, -.008], .0062, .0056)); return smax(d, -Math.min(cone(x, y, z, [-.006, .046, .002], [.020, .054, .012], .0052, .0050), cone(x, y, z, [.015, .040, -.007], [.017, .060, -.009], .0040, .0040)), .001); };
const liverF = (x, y, z) => { let d = ell(x, y, z, [.010, 0, 0], [.050, .030, .042]); d = smin(d, ell(x, y, z, [-.034, .004, -.006], [.030, .020, .030]), .02); d = smax(d, -(Math.abs(x + .018 + .1 * y) - .001), .008); return smax(d, -(y + .020 + .25 * x), .014) + lump(x, y, z, 200) * .0009; }, stomachF = (x, y, z) => { let d = ell(x, y, z, [-.008, .010, 0], [.028, .034, .026]); d = smin(d, cone(x, y, z, [-.004, -.016, 0], [.022, -.028, 0], .021, .0125), .016); d = smin(d, cone(x, y, z, [.022, -.028, 0], [.040, -.018, .002], .0105, .0080), .008); d = smin(d, cone(x, y, z, [-.002, .038, 0], [.006, .058, 0], .0085, .0070), .008); return d + lump(x, y, z, 240) * .0012; };
// half a brain: folds that wander, a cleft at the side, and the little one underneath
const brainF = (x, y, z) => { let d = ell(x, y, z, [.012, .008, 0], [.046, .044, .066]); d = smin(d, ell(x, y, z, [.018, -.026, .038], [.030, .020, .026]), .006); const w = lump(x, y, z, 60) * 2.2, f = Math.abs(Math.sin(x * 210 + w * 2.1 + Math.sin(z * 150 + w) * 1.2) * .6 + Math.sin(y * 230 + z * 90 + w * 1.7) * .6); return d + .0075 * Math.max(0, .46 - f) / .46; }, inFold = (y, z) => { const w = lump(y, z, .3, 55) * 2.4; return Math.abs(Math.sin(y * 185 + w * 2 + Math.sin(z * 120 + w) * 1.5) * .6 + Math.sin(z * 175 + w * 2.2) * .5); }, brainHalf = (x, y, z) => smax(brainF(x, y, z), -x + .0075 * Math.max(0, .42 - inFold(y, z)) / .42, .003), brainCol = p => { if (p[0] < .009) { const g = inFold(p[1], p[2]); return blend(blend([.22, .010, .018], [.70, .36, .32], g * 2.1 - .1), [.42, .02, .03], lump(...p, 120) > .42 ? .6 : 0); } const w = lump(...p, 60) * 2.2, f = Math.abs(Math.sin(p[0] * 210 + w * 2.1 + Math.sin(p[2] * 150 + w) * 1.2) * .6 + Math.sin(p[1] * 230 + p[2] * 90 + w * 1.7) * .6); return blend(blend([.24, .012, .02], [.70, .36, .32], f * 1.9 - .15), [.42, .02, .03], lump(...p, 120) > .42 ? .7 : 0); };
const mottled = (a, b, c, f) => p => blend(blend(a, b, lump(...p, f) * .7 + .4), c, lump(p[2], p[0], p[1], f * 2.7) > .38 ? .7 : 0), veined = (g, dark) => p => { const c = g(p), v = Math.abs(lump(p[0] * 1.3, p[1], p[2], 150)); return v < .035 ? blend(c, dark, .75) : c; };
const STUMPS = {
  lower: [[halfOf(jawBone, JAW), deadBone, .5, 0, [[-.002, -.022, -.030], [.060, .052, .080]], 900], [halfOf(lowGum, JAW), gumCol, 1, 0, [[-.002, .000, -.030], [.056, .020, .064]], 480], [halfOf(lowT, JAW), ivory(1), .85, 0, [[-.002, .004, -.030], [.056, .028, .064]], 1500], [halfOf(mouthFloor, JAW), floorCol, 1, 0, [[-.002, -.022, -.034], [.050, .022, .064]], 700]],
  tongue: [[halfOf(tongue, JAW), tongueCol, 1, 0, [[-.002, -.004, -.020], [.030, .040, .070]], 420]],
  upper: [[halfOf(upBone, UPPER), deadBone, .5, 0, [[-.002, .004, -.032], [.056, .030, .064]], 420], [halfOf(upGum, UPPER), gumCol, 1, 0, [[-.002, -.004, -.032], [.056, .018, .064]], 480], [halfOf(upT, UPPER), ivory(-1), .85, 0, [[-.002, -.014, -.032], [.056, .012, .064]], 1500], [halfOf(palate, UPPER), gumCol, 1, 0, [[-.002, -.004, -.020], [.046, .030, .070]], 300]],
  lung: [[lungF, mottled([.60, .22, .21], [.44, .10, .11], [.20, .020, .035], 120), 1, 0, [[-.044, -.092, -.052], [.046, .074, .056]], 900]],
  heart: [[heartF, veined(mottled([.40, .030, .028], [.26, .010, .014], [.62, .42, .16], 160), [.13, .008, .03]), 1, 0, [[-.032, -.040, -.030], [.034, .040, .030]], 700], [pipeF, mottled([.62, .28, .22], [.45, .10, .09], [.25, .01, .02], 200), 1, 0, [[-.020, .010, -.020], [.026, .064, .022]], 420]],
  liver: [[liverF, mottled([.21, .022, .018], [.13, .010, .012], [.30, .05, .03], 140), 1, 0, [[-.070, -.036, -.048], [.066, .036, .048]], 760]],
  brain: [[brainHalf, brainCol, 1, 0, [[-.002, -.052, -.070], [.062, .056, .070]], 2300]],
  stomach: [[stomachF, veined(mottled([.62, .31, .24], [.50, .17, .14], [.36, .04, .04], 130), [.32, .02, .03]), 1, 0, [[-.042, -.056, -.032], [.054, .070, .032]], 760]],
  ball: [CL, [ballBone, ballCol, .85, 0, [[-.026, -.034, -.026], [.026, .068, .026]], 760]],
  shaft: [CL, [snapped, boneCol(.012, .046), .75, 0, [[-.017, -.028, -.017], [.017, .052, .017]], 820], [marrow, p => blend([.20, .006, .008], [.42, .06, .03], lump(...p, 700)), 1, 0, [[-.012, -.006, -.012], [.012, .026, .012]], 60]],
  socket: [[cup, cupCol, .9, 0, [[-.034, -.026, -.034], [.034, .018, .034]], 520], [cords, p => blend(SINEW, MEAT, .4 - p[1] * 9), .9, 0, [[-.050, -.018, -.050], [.050, .046, .050]], 200]],
  gob: [[gob, p => blend(fleshCol([p[0], .01, p[2]]), FAT, lump(...p, 190) > .45 ? .7 : 0), 1, 0, [[-.030, -.018, -.022], [.032, .020, .022]], 220]],
  vertebra: [[spine, boneCol(-.016, .010), .85, 0, [[-.036, -.014, -.022], [.036, .014, .042]], 420], [discs, p => blend([.62, .50, .43], [.40, .03, .02], lump(...p, 420) * .8 + .3), 1, 0, [[-.018, -.022, -.018], [.018, -.004, .018]], 80], [scraps, fleshCol, 1, 0, [[-.032, -.024, -.032], [.032, .020, .032]], 210]],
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

// usage: node tools/sculpt.mjs ape|gun|ball|shaft|... (see STUMPS)   (independent, so `npm run sculpt` runs them at once). "ape" writes head and body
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
