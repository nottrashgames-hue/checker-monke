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
const finger = (f, u, n, df, du, dn, l1, l2, r0, r1, r2) => {
  const a = H(f, u, n), d = norm([df, du, dn]);
  const d2 = norm([df, du * .7, dn + .22]);
  const toW = v => add(mul(F, v[0]), add(mul(U, v[1]), mul(N, v[2])));
  const b = add(a, mul(toW(d), l1)), c = add(b, mul(toW(d2), l2));
  return { a, b, c, r0, r1, r2 };
};
const FINGERS = [ // two chunky fingers and a thumb (the thumb is always last)
  finger(.090, .0245, 0, 1, .13, .06, .047, .040, .0225, .0212, .0190),
  finger(.090, -.0245, 0, 1, -.13, .06, .046, .038, .0222, .0208, .0186),
  finger(.030, .034, .006, .64, .76, .22, .042, .036, .0215, .0198, .0176),
];
const THUMB = FINGERS.length - 1;

/* ---------- body field ---------- */
// constants hoisted out of the hot loop
const TIP = H(.2, 0, 0), A1 = add(S, mul(ARM, L1 * .42)), A2 = add(E, mul(ARM, -.045)), F1 = add(E, mul(ARM, L2 * .32));
const EL0 = add(E, [0, 0, .025]), EL1 = add(E, [.006, .002, .046]);
const PADS = FINGERS.map(g => add(g.c, mul(N, .002))), KNUCK = FINGERS.map(g => add(g.a, mul(N, -.006)));
function armField(x, y, z) {
  const far = cone(x, y, z, S, TIP, 0, 0); if (far > .2) return far - .12;
  let d = sph(x, y, z, S, .070);
  d = smin(d, cone(x, y, z, S, A1, .066, .0565), .03);
  d = smin(d, cone(x, y, z, A1, A2, .0565, .0445), .02);
  d = smin(d, cone(x, y, z, A2, E, .0445, .0455), .02);
  d = smin(d, cone(x, y, z, E, F1, .0455, .0535), .025);      // big forearms
  d = smin(d, cone(x, y, z, F1, W, .0535, .0330), .03);
  // elbow fur tuft (points back)
  d = smin(d, cone(x, y, z, EL0, EL1, .028, .015), .03);
  // hand
  const q = sub([x, y, z], W), f = dot(q, F), u = dot(q, U), n = dot(q, N);
  if (f > -.05) {
    const rf = Math.abs(f - .055) - .030, ru = Math.abs(u) - (.030 + .06 * clamp(f - .02, 0, .07)), rn = Math.abs(n) - .005;
    const palm = Math.hypot(Math.max(rf, 0), Math.max(ru, 0), Math.max(rn, 0)) + Math.min(Math.max(rf, ru, rn), 0) - .0155;
    d = smin(d, palm, .028);
    let fd = 9;
    for (let i = 0; i < FINGERS.length; i++) { const g = FINGERS[i];
      let q1 = smin(cone(x, y, z, g.a, g.b, g.r0, g.r1), cone(x, y, z, g.b, g.c, g.r1, g.r2), .006);
      q1 = smin(q1, sph(x, y, z, PADS[i], g.r2 - .0010), .008);   // fingertip pad
      if (i < THUMB) q1 = smin(q1, sph(x, y, z, KNUCK[i], .0205), .008); // knuckle
      fd = i < THUMB ? smin(fd, q1, .003) : smin(fd, q1, .006);
    }
    d = smin(d, fd, .012);
    d = smin(d, ell(f, u, n, [.045, .026, .012], [.030, .018, .014]), .014);  // thumb heel
  }
  return d;
}
function torsoField(x, y, z) {
  let d = ell(x, y, z, [0, -.275, .078], [.132, .125, .096]);           // ribcage
  d = smin(d, ell(x, y, z, [0, -.430, .066], [.121, .170, .104]), .06);  // tummy
  d = smin(d, ell(x, y, z, [0, -.525, .070], [.112, .080, .096]), .05);  // rounded base, no legs
  d = smin(d, cone(x, y, z, [0, -.125, .075], [.135, -.205, .078], .060, .062), .05); // traps
  d = smin(d, cone(x, y, z, [0, -.10, .066], [0, -.2, .075], .062, .075), .04);  // neck
  d = smin(d, ell(x, y, z, [.056, -.262, .008], [.062, .050, .034]), .03);     // pecs
  d = smin(d, ell(x, y, z, [.075, -.30, .125], [.055, .09, .04]), .04);        // back muscles
  d += .006 * Math.exp(-((x / .012) ** 2)) * sstep(.10, .16, z) * sstep(-.5, -.4, y); // spine groove
  // stubby tail tuft
  d = smin(d, cone(x, y, z, [0, -.535, .150], [0, -.520, .200], .024, .007), .03);
  return d;
}
const bodyField = (x, y, z) => { x = Math.abs(x); return smin(torsoField(x, y, z), armField(x, y, z), .035); };

/* ---------- head field ---------- */
const EYE = V(.0425, .016, -.0700), EYE_R = .0315;
function headField(x, y, z) {
  const ax = Math.abs(x);
  let d = ell(ax, y, z, [0, .043, .045], [.116, .116, .124]);                    // cranium
  d = smin(d, ell(ax, y, z, [0, -.045, .045], [.098, .080, .092]), .05);          // back jaw
  d = smin(d, ell(ax, y, z, [.044, -.022, -.036], [.058, .058, .048]), .03);       // cheeks
  d = smin(d, ell(ax, y, z, [0, -.056, -.070], [.074, .047, .050]), .028);        // muzzle
  d = smin(d, ell(ax, y, z, [0, -.090, -.050], [.055, .032, .044]), .025);        // chin
  d = smin(d, cone(ax, y, z, [0, .0560, -.080], [.074, .0500, -.052], .0185, .0165), .022); // brow ridge
  d = smin(d, ell(ax, y, z, [0, -.012, -.090], [.017, .030, .018]), .02);         // nose bridge
  d = smin(d, ell(ax, y, z, [.011, -.032, -.113], [.017, .0125, .012]), .012);     // nose
  d = smax(d, -sph(ax, y, z, [EYE[0], EYE[1], EYE[2] - .004], EYE_R + .0015), .008); // sockets
  // nostrils
  d = smax(d, -ell(ax, y, z, [.0115, -.036, -.126], [.0052, .0042, .008]), .004);
  // mouth crease: gentle grin
  if (z < -.02) {
    const m = y - (-.0735 + 3.2 * ax * ax), e = sstep(.066, .052, ax);
    d += .0055 * e * Math.exp(-((m / .0048) ** 2));
    d -= .0022 * e * Math.exp(-(((m + .011) / .008) ** 2));                        // lower lip
  }
  // ears
  let ear = ell(ax, y, z, [.124, .022, .052], [.021, .043, .036]);
  ear = smax(ear, -ell(ax, y, z, [.143, .021, .040], [.016, .028, .024]), .008);
  d = smin(d, ear, .014);
  // shaggy sideburns
  d = smin(d, cone(ax, y, z, [.086, -.030, .030], [.119, -.066, .030], .030, .006), .022);
  d = smin(d, cone(ax, y, z, [.080, -.058, .036], [.109, -.100, .044], .028, .006), .02);
  d = smin(d, cone(ax, y, z, [.066, -.078, .052], [.086, -.124, .072], .026, .006), .02);
  // messy swept-back mop, deliberately lopsided
  for (const [a, b, r] of [
    [[.006, .135, -.030], [.030, .180, -.034], .021], [[-.024, .136, -.012], [-.044, .178, .006], .021],
    [[.024, .140, .016], [.050, .180, .040], .021], [[-.006, .146, .022], [-.012, .196, .052], .022],
    [[-.036, .128, .050], [-.062, .158, .086], .021], [[.018, .134, .066], [.028, .172, .110], .021], [[-.006, .112, .110], [-.012, .134, .158], .021]])
    d = smin(d, cone(x, y, z, a, b, r, .0045), .013);
  return d;
}
const all = (x, y, z) => Math.min(bodyField(x, y, z), headField(x, y, z));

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
// bones: 0 chest, 1 belly, then per side (R,L): upper fore tw1 tw2 hand  a1 a2 b1 b2 t1 t2 elbow
const PER = 12; // the last is a half-angle elbow helper that keeps volume when the arm folds
function weights(p) {
  const w = {}, put = (b, v) => { if (v > .001) w[b] = (w[b] || 0) + v; };
  const x = Math.abs(p[0]), q = [x, p[1], p[2]], base = p[0] >= 0 ? 2 : 2 + PER;
  const t = dot(sub(q, S), ARM);
  // whichever field owns this bit of surface owns the vertex, blended across the shoulder seam
  let arm = sstep(-.022, .050, torsoField(...q) - armField(...q));
  if (x < .06) arm = 0;
  const tor = 1 - arm, bl = sstep(-.30, -.50, p[1]);
  put(0, tor * (1 - bl)); put(1, tor * bl);
  if (arm > 0) {
    const el = sstep(L1 - .085, L1 + .085, t);
    put(base, arm * Math.max(0, 1 - 2 * el)); put(base + 11, arm * (1 - Math.abs(2 * el - 1)));
    const fo = Math.max(0, 2 * el - 1);
    const s = clamp((t - L1 - .06) / (L2 - .07), 0, 1) * 3, i = Math.min(2, Math.floor(s)), f = s - i;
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
    put(base + 1 + i, arm * fo * (1 - f) * (1 - fw)); put(base + 2 + i, arm * fo * f * (1 - fw));
  }
  const a = Object.entries(w).sort((a, b) => b[1] - a[1]).slice(0, 4), s = a.reduce((s, e) => s + e[1], 0);
  while (a.length < 4) a.push([0, 0]);
  return { i: a.map(e => +e[0]), w: a.map(e => e[1] / s), arm };
}

/* ---------- build ---------- */
function build(name, field, lo, hi, h, targetTris, skinned) {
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
  return { ...out, index: I };
}
// usage: node tools/sculpt.mjs head|body   (independent, so `npm run sculpt` runs both at once)
const part = process.argv[2], t0 = Date.now();
const m = part === 'head'
  ? build('head', headField, [-.18, -.18, -.18], [.18, .23, .21], .004, 9000, false)
  : build('body', bodyField, [-.756, -.88, -.12], [.756, -.02, .25], .0042, 17000, true);

const chunks = [], layout = {}; let off = 0;
const push = (key, arr) => { const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength); chunks.push(b); layout[key] = { t: arr.constructor.name, o: off, n: arr.length }; off += b.length; const pad = (4 - off % 4) % 4; if (pad) { chunks.push(Buffer.alloc(pad)); off += pad; } };
const i8 = a => Int8Array.from(a, v => Math.round(clamp(v, -1, 1) * 127));
const u8 = a => Uint8Array.from(a, v => Math.round(clamp(v, 0, 1) * 255));
push('position', new Float32Array(m.p)); push('normal', i8(m.n)); push('ao', u8(m.ao));
push('palm', new Float32Array(m.skin)); push('furPos', new Float32Array(m.fp)); push('furNormal', i8(m.fn));
push('index', new Uint16Array(m.index));
if (m.si.length) { push('skinIndex', new Uint8Array(m.si)); push('skinWeight', new Float32Array(m.sw)); }
const meta = { layout, eye: { c: EYE, r: EYE_R }, rig: { neck: NECK, shoulder: S, elbow: E, wrist: W, armDir: ARM, thumbDir: U, palmDir: N, L1, L2, fingers: FINGERS.map(g => ({ a: g.a, b: g.b, c: g.c })) } };
writeFileSync(`assets/${part}.bin`, Buffer.concat(chunks));
writeFileSync(`assets/${part}.json`, JSON.stringify(meta));
console.log(part, 'bytes', off, 'in', ((Date.now() - t0) / 1000).toFixed(1) + 's');
