// Cuts the sculpted ape at its seven joints for the ragdolls, and closes every cut with a surface of flesh whose edge is
// the skin's own edge, so a torn joint has no gaps. Writes assets/doll.{bin,json}. usage: node tools/cut.mjs (after sculpt)
import { MeshoptSimplifier } from 'meshoptimizer';
import { readFileSync, writeFileSync } from 'node:fs';
await MeshoptSimplifier.ready; MeshoptSimplifier.useExperimentalFeatures = true; const T = { Float32Array, Int8Array, Uint8Array, Uint16Array }, t0 = Date.now();
const load = n => { const m = JSON.parse(readFileSync(`assets/${n}.json`)), b = readFileSync(`assets/${n}.bin`), g = k => { const l = m.layout[k]; return new T[l.t](b.buffer.slice(b.byteOffset + l.o, b.byteOffset + l.o + l.n * T[l.t].BYTES_PER_ELEMENT)); }; return { m, g }; };
const sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = a => Math.hypot(...a), norm = a => a.map(v => v / (len(a) || 1)), mad = (a, b, s) => a.map((v, i) => v + b[i] * s);
const hash = n => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }, TAU = Math.PI * 2, SEG = 36;
const body = load('body'), head = load('head'), rig = body.m.rig, mir = (a, s) => [a[0] * s, a[1], a[2]];
/* joint order as in physics.js: neck; right shoulder, elbow, wrist; left. n points away from the torso */
const cuts = [{ ...body.m.nape, r: .3 }]; /* head and body are already parted there */ for (const s of [1, -1]) cuts.push({ p: mir([.1475, -.24, .072], s), n: norm(mir([.98, .155, 0], s)), r: .3 }, { p: mir(rig.elbow, s), n: mir(rig.armDir, s), r: .15 }, { p: mir(rig.wrist, s), n: mir(rig.armDir, s), r: .10 });
for (const c of cuts) { c.n = norm(c.n); c.u = norm(cross(Math.abs(c.n[2]) > .8 ? [0, 1, 0] : [0, 0, 1], c.n)); c.v = cross(c.n, c.u); c.loops = [null, null]; c.mid = [null, null]; }

function read({ m, g }) {
  const p = g('position'), n = g('normal'), ao = g('ao'), palm = m.layout.palm ? g('palm') : null, fp = g('furPos'), fn = g('furNormal'), si = g('skinIndex'), sw = g('skinWeight'), V = [], tri = [];
  for (let i = 0; i < p.length / 3; i++) V.push({ p: [...p.slice(i * 3, i * 3 + 3)], n: [...n.slice(i * 3, i * 3 + 3)].map(v => v / 127), ao: ao[i] / 255, palm: palm ? palm[i] : 0, fp: [...fp.slice(i * 3, i * 3 + 3)], fn: [...fn.slice(i * 3, i * 3 + 3)].map(v => v / 127), w: [0, 1, 2, 3].map(k => [si[i * 4 + k], sw[i * 4 + k]]).filter(x => x[1] > 0) });
  const ix = g('index').slice(0, m.cap ? -m.cap : undefined), U = rig.shoulder.map((v, k) => v + (rig.elbow[k] - v) / 2); // the lid on the player's neck is left out
  // the upper arm can break half-way: past the middle it hangs on a bone of its own (32 right, 33 left)
  for (const v of V) for (const [b, low] of [[2, 32], [16, 33]]) { const w = v.w.find(x => x[0] === b); if (!w) continue; const t = dot(sub([Math.abs(v.p[0]), v.p[1], v.p[2]], U), rig.armDir), f = Math.min(1, Math.max(0, t / .044 + .5)); if (f <= 0) continue; v.w.push([low, w[1] * f]); w[1] *= 1 - f; v.w = v.w.filter(x => x[1] > .002).sort((a, b) => b[1] - a[1]).slice(0, 4); const s = v.w.reduce((q, x) => q + x[1], 0); v.w.forEach(x => x[1] /= s); }
  for (let t = 0; t < ix.length; t += 3) tri.push([ix[t], ix[t + 1], ix[t + 2]]); return { V, tri };
}
const mix = (a, b, t) => { const l = (x, y) => Array.isArray(x) ? x.map((v, i) => v + (y[i] - v) * t) : x + (y - x) * t, w = new Map(); for (const [k, v] of a.w) w.set(k, v * (1 - t)); for (const [k, v] of b.w) w.set(k, (w.get(k) ?? 0) + v * t); let W = [...w].sort((x, y) => y[1] - x[1]).slice(0, 4); const s = W.reduce((q, x) => q + x[1], 0); return { p: l(a.p, b.p), n: norm(l(a.n, b.n)), ao: l(a.ao, b.ao), palm: l(a.palm, b.palm), fp: l(a.fp, b.fp), fn: norm(l(a.fn, b.fn)), w: W.map(x => [x[0], x[1] / s]) }; };
// split every triangle that crosses the plane; both sides get their own copy of the new vertices
function slice(M, c, keep = [0, 1]) {
  const f = i => dot(sub(M.V[i].p, c.p), c.n), near = i => len(sub(M.V[i].p, c.p)) < c.r, made = new Map(), out = [], next = [new Map(), new Map()], ends = i => M.V[i];
  const cut = (a, b) => { const k = a < b ? `${a}_${b}` : `${b}_${a}`; if (!made.has(k)) { const [x, y] = a < b ? [a, b] : [b, a]; let t = f(x) / (f(x) - f(y)); t = Math.min(.97, Math.max(.03, t)); const v = mix(M.V[x], M.V[y], t); v.p = mad(v.p, c.n, -dot(sub(v.p, c.p), c.n)); M.V.push(v, { ...v, p: [...v.p], w: v.w.map(x => [...x]) }); made.set(k, [M.V.length - 2, M.V.length - 1]); } return made.get(k); };
  for (const t of M.tri) {
    const s = t.map(i => f(i) > 0 ? 1 : 0), n = s[0] + s[1] + s[2]; if (n === 0 || n === 3 || !t.some(near)) { out.push(t); continue; }
    const lone = n === 1 ? s.indexOf(1) : s.indexOf(0), [a, b, d] = [t[lone], t[(lone + 1) % 3], t[(lone + 2) % 3]], sa = s[lone], ab = cut(a, b), ad = cut(a, d); out.push([a, ab[sa], ad[sa]], [ab[1 - sa], b, d], [ab[1 - sa], d, ad[1 - sa]]); next[sa].set(ad[sa], ab[sa]); next[1 - sa].set(ab[1 - sa], ad[1 - sa]);
  }
  M.tri = out; for (const s of keep) { const N = next[s], st = N.keys().next().value, L = []; let i = st; do { L.push(i); i = N.get(i); } while (i !== st && i !== undefined && L.length < 2000); if (L.length !== N.size || i !== st) throw Error('cut is not one closed loop: ' + L.length + ' of ' + N.size);
    c.loops[s] = { M, L }; const P = L.map(i => M.V[i].p); let mid = [0, 0, 0], W = 0; P.forEach((p, k) => { const q = P[(k + 1) % P.length], w = len(sub(p, q)); mid = mad(mid, p.map((v, x) => (v + q[x]) / 2), w); W += w; }); c.mid[s] = mid.map(v => v / W); }
}
// the open edge of a half that is already cut
function rim(M, c, s) { const D = new Set(M.tri.flatMap(t => t.map((a, k) => a + '_' + t[(k + 1) % 3]))), N = new Map(); for (const e of D) { const [a, b] = e.split('_').map(Number); if (!D.has(b + '_' + a)) N.set(a, b); } const st = N.keys().next().value, L = []; let i = st; do { L.push(i); i = N.get(i); } while (i !== st && i !== undefined && L.length < 2000); if (L.length !== N.size) throw Error('the neck is open somewhere else: ' + L.length + ' of ' + N.size); c.loops[s] = { M, L }; let mid = [0, 0, 0], W = 0; L.forEach((a, k) => { const p = M.V[a].p, q = M.V[L[(k + 1) % L.length]].p, w = len(sub(p, q)); mid = mad(mid, p.map((v, x) => (v + q[x]) / 2), w); W += w; }); c.mid[s] = mid.map(v => v / W); }
const B = read(body), H = read(head); cuts.forEach((c, j) => { if (j) slice(B, c); else { rim(B, c, 0); rim(H, c, 1); } });
cuts[0].loops[0].M = B; cuts[0].loops[1].M = H;
const theta = (c, s, p) => { const q = sub(p, c.mid[s]); return Math.atan2(dot(q, c.v), dot(q, c.u)); };

// which piece every vertex belongs to
function pieces(M) { const par = M.V.map((_, i) => i), find = i => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; }; for (const [a, b, c] of M.tri) { par[find(a)] = find(b); par[find(b)] = find(c); } return find; }
const fB = pieces(B), fH = pieces(H), name = new Map(); name.set(fB(cuts[1].loops[0].L[0]), 0); for (const s of [0, 3]) for (let k = 0; k < 3; k++) name.set(fB(cuts[1 + s + k].loops[1].L[0]), k + 1);
B.V.forEach((v, i) => v.piece = name.get(fB(i)) ?? 4); H.V.forEach(v => v.piece = 5); // 5: the head
const count = [0, 0, 0, 0, 0]; B.V.forEach(v => count[v.piece]++); console.log('body pieces', count.join(' '), '| neck joins torso', fB(cuts[0].loops[0].L[0]) === fB(cuts[1].loops[0].L[0]));
// for every vertex: nearest cut on its own piece, which side, the angle round it, and how far the edge is
for (const M of [B, H]) { const find = M === B ? fB : fH; M.V.forEach((v, i) => { v.cut = [-1, 0, 0, 9]; cuts.forEach((c, j) => { for (const s of [0, 1]) { const L = c.loops[s]; if (L.M !== M || find(L.L[0]) !== find(i)) continue; if (len(sub(v.p, c.mid[s])) > .34) continue; let d = 9; for (const k of L.L) d = Math.min(d, len(sub(M.V[k].p, v.p))); if (d < v.cut[3]) v.cut = [j, s, theta(c, s, v.p), d]; } }); }); }
// fewer triangles, all of them kept near the cuts so the torn edge stays fine
function lighten(M, target) {
  const N = M.V.length, pos = new Float32Array(M.V.flatMap(v => v.p)), nr = new Float32Array(M.V.flatMap(v => v.n)), lock = new Uint8Array(N); M.V.forEach((v, i) => lock[i] = v.cut[3] < .009 ? 1 : 0);
  const flips = I => { const bad = []; for (let t = 0; t < I.length; t += 3) { const [a, b, c] = [I[t], I[t + 1], I[t + 2]].map(i => M.V[i]), n = norm(cross(sub(b.p, a.p), sub(c.p, a.p))); if (dot(n, a.n) + dot(n, b.n) + dot(n, c.n) < -.3) bad.push(t); } return bad; };
  const [ix] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(M.tri.flat()), pos, 3, nr, 3, [.3, .3, .3], lock, target * 3, .03, []); const map = new Map(), V = []; M.index = [...ix].map(i => { if (!map.has(i)) { map.set(i, V.length); V.push(M.V[i]); } return map.get(i); }); M.out = V; const F0 = flips(M.tri.flat()), F1 = flips(ix); console.log('turned inside out: before', F0.length, 'after', F1.length, F1.slice(0, 6).map(t => M.V[ix[t]].p.map(v => v.toFixed(3)).join()).join(' | ')); console.log('triangles', M.tri.length, '->', ix.length / 3);
}
lighten(B, 6200); lighten(H, 3000);
// no long slivers: bruises and blood are painted on the corners, and would smear along them
function even(M, most) {
  const V = M.out, turn = x => Math.atan2(Math.sin(x), Math.cos(x)), before = M.index.length / 3; for (let pass = 0; pass < 9; pass++) {
    const key = (a, b) => a < b ? a + '_' + b : b + '_' + a, longest = new Set(); for (let t = 0; t < M.index.length; t += 3) { const v = M.index.slice(t, t + 3), l = [0, 1, 2].map(k => len(sub(V[v[k]].p, V[v[(k + 1) % 3]].p))), k = l.indexOf(Math.max(...l)); if (l[k] > most) longest.add(key(v[k], v[(k + 1) % 3])); } // only ever the longest side of a triangle
    const mid = new Map(), half = (a, b) => { if (!longest.has(key(a, b)) || V[a].cut[3] < .009 && V[b].cut[3] < .009) return -1; const k = a < b ? a + '_' + b : b + '_' + a; if (!mid.has(k)) { const [x, y] = [V[Math.min(a, b)], V[Math.max(a, b)]], c = x.cut, d = y.cut, same = c[0] === d[0] && c[1] === d[1], v = mix(x, y, .5); v.piece = x.piece; v.cut = same ? [c[0], c[1], c[2] + turn(d[2] - c[2]) / 2, (c[3] + d[3]) / 2] : [...(c[3] < d[3] ? c : d)]; if (!same) v.cut[3] = Math.min(c[3], d[3]) + len(sub(x.p, y.p)) / 2; mid.set(k, V.length); V.push(v); } return mid.get(k); }, out = [];
    for (let t = 0; t < M.index.length; t += 3) { const v = M.index.slice(t, t + 3), m = [0, 1, 2].map(k => half(v[k], v[(k + 1) % 3])), n = m.filter(x => x >= 0).length; if (!n) out.push(...v); else if (n === 3) out.push(v[0], m[0], m[2], m[0], v[1], m[1], m[2], m[1], v[2], m[0], m[1], m[2]); else { const k = n === 1 ? m.findIndex(x => x >= 0) : (m.findIndex(x => x < 0) + 1) % 3, [a, b, c] = [v[k], v[(k + 1) % 3], v[(k + 2) % 3]], p = m[k], q = m[(k + 1) % 3]; if (n === 1) out.push(a, p, c, p, b, c); else out.push(p, b, q, a, p, q, a, q, c); } }
    M.index = out; if (!mid.size) break; } console.log('evened out', before, '->', M.index.length / 3);
}
even(B, .034); even(H, .026);

/* ---- wounds ---- */
const G = { p: [], n: [], uv: [], si: [], sw: [], a: [], cut: [], index: [] };
const gv = (p, uv, w, a, cut) => { G.p.push(...p); G.n.push(0, 0, 0); G.uv.push(...uv); const W = [...w, [0, 0], [0, 0], [0, 0], [0, 0]].slice(0, 4); G.si.push(...W.map(x => x[0])); G.sw.push(...W.map(x => x[1])); G.a.push(...a); G.cut.push(...cut); return G.p.length / 3 - 1; };
const face = (a, b, c, flip) => G.index.push(...(flip ? [a, c, b] : [a, b, c])), meta = [];
cuts.forEach((c, j) => {
  const polar = [0, 1].map(s => { const { M, L } = c.loops[s], q = L.map(i => { const v = M.V[i], d = sub(v.p, c.mid[s]); return { i, v, th: theta(c, s, v.p), R: Math.hypot(dot(d, c.u), dot(d, c.v)) }; }).sort((a, b) => a.th - b.th);
    const at = th => { let k = q.findIndex(x => x.th > th); if (k < 0) k = 0; const b = q[k], a = q[(k + q.length - 1) % q.length]; let span = b.th - a.th, o = th - a.th; if (span <= 0) span += TAU; if (o < 0) o += TAU; return a.R + (b.R - a.R) * Math.min(1, o / (span || 1)); };
    const nearest = th => q.reduce((m, x) => { const d = Math.abs(Math.atan2(Math.sin(x.th - th), Math.cos(x.th - th))); return d < m[0] ? [d, x] : m; }, [9, null])[1]; return { q, at, nearest }; });
  const first = G.index.length, size = [0, 1].map(s => polar[s].q.reduce((a, x) => a + x.R, 0) / polar[s].q.length); meta.push({ mid: c.mid, n: c.n, u: c.u, v: c.v, size, first });
  // a ring that runs `depth` behind the cut just under the real skin, whatever shape the body has there
  const under = (s, depth, inset) => { const { M } = c.loops[s], own = M.V.filter(v => v.cut[0] === j && v.cut[1] === s && v.cut[3] < depth + .03), raw = Array.from({ length: SEG }, (_, k) => { const th = -Math.PI + (k + .5) / SEG * TAU; const far = v => { const a = Math.atan2(Math.sin(v.cut[2] - th), Math.cos(v.cut[2] - th)) * size[s]; return a * a + (v.cut[3] - depth) ** 2; }, best = Math.min(...own.map(far)); let w = 0, p = [0, 0, 0]; const bones = new Map(); for (const v of own) { const e = Math.exp(-(far(v) - best) / (2 * .006 ** 2)); w += e; p = mad(p, mad(v.p, v.n, -inset), e); if (e > 1e-6) for (const [b, x] of v.w) bones.set(b, (bones.get(b) ?? 0) + x * e); } let W = [...bones].sort((a, b) => b[1] - a[1]).slice(0, 4); const t = W.reduce((a, x) => a + x[1], 0); return { p: p.map(x => x / w), w: W.map(x => [x[0], x[1] / t]) }; }); return raw.map((r, k) => ({ p: mad(mad(r.p.map(x => x * .5), raw[(k + 1) % SEG].p, .25), raw[(k + SEG - 1) % SEG].p, .25), w: r.w })); }; // it bends with the same bones as the skin above it
  for (const s of [0, 1]) {
    const o = s ? -1 : 1, P = polar[s], pt = (th, rho, h) => mad(mad(mad(c.mid[s], c.u, Math.cos(th) * P.at(th) * rho), c.v, Math.sin(th) * P.at(th) * rho), c.n, o * h), S0 = size[s];
    // the skin's own edge, vertex for vertex
    const lip = P.q.map(x => gv(x.v.p, [.5 + Math.cos(x.th) * .497, .5 + Math.sin(x.th) * .497], x.v.w, [s, 1, 0, x.v.piece], [j, s, x.th, 0]));
    // the thickness of the skin: pink hide, then yellow fat, seen edge on
    const fat = P.q.map(x => gv(mad(mad(x.v.p, sub(x.v.p, c.mid[s]), -.10), c.n, -o * .002), [.5 + Math.cos(x.th) * .425, .5 + Math.sin(x.th) * .425], x.v.w, [s, 1, 1, x.v.piece], [j, s, x.th, 0])); for (let i = 0; i < lip.length; i++) { const k = (i + 1) % lip.length; face(lip[i], lip[k], fat[i], s); face(lip[k], fat[k], fat[i], s); }
    const wall = (depth, inset) => under(s, depth, inset).map(({ p, w }, k) => { const th = -Math.PI + (k + .5) / SEG * TAU, near = P.nearest(th).v; return gv(p, [.5 + Math.cos(th) * .40, .5 + Math.sin(th) * .40], w, [s, 2, depth / .05, near.piece], [j, s, th, 0]); });
    const ring = (rho, h, tag, rough) => Array.from({ length: SEG }, (_, k) => { const th = -Math.PI + (k + .5) / SEG * TAU, near = P.nearest(th).v; let q = rho, hh = h; if (rough) { const a = th + rho * 2.2, cell = Math.sin(a * 5 + j * 2 + s) * Math.sin(rho * 17 + a * 2 + j), fib = hash(k * 7 + Math.round(rho * 100) * 13 + j * 101 + s * 57); hh += S0 * (.10 * cell + .11 * (fib - .35)) * (1 - rho * .35); q += (hash(k * 3 + rho * 991 + s) - .5) * .05; }
      return gv(pt(th, q, hh), [.5 + Math.cos(th) * rho * .5, .5 + Math.sin(th) * rho * .5], near.w, [s, tag, rho, near.piece], [j, s, th, 0]); });
    const stitch = (A, thA, Bq, thB) => { let i = 0, k = 0; const nA = A.length, nB = Bq.length; while (i < nA || k < nB) { const ta = i < nA ? thA[(i + 1) % nA] + (i + 1 >= nA ? TAU : 0) : 99, tb = k < nB ? thB[(k + 1) % nB] + (k + 1 >= nB ? TAU : 0) : 99; if (ta <= tb) { face(A[i % nA], A[(i + 1) % nA], Bq[k % nB], s); i++; } else { face(A[i % nA], Bq[(k + 1) % nB], Bq[k % nB], s); k++; } } };
    const ths = Array.from({ length: SEG }, (_, k) => -Math.PI + (k + .5) / SEG * TAU), rings = [wall(.052, .012), wall(.036, .010), wall(.020, .0095), wall(.008, .012), ring(.84, -.0005, 3), ...[.76, .66, .53, .40, .27, .13].map(r => ring(r, .004, 3, true))];
    stitch(fat, P.q.map(x => x.th), rings[0], ths); for (let r = 1; r < rings.length; r++) for (let k = 0; k < SEG; k++) { const a = rings[r - 1][k], b = rings[r - 1][(k + 1) % SEG], d = rings[r][k], e = rings[r][(k + 1) % SEG]; face(a, b, d, s); face(b, e, d, s); }
    const C = gv(pt(0, 0, .006), [.5, .5], P.nearest(0).v.w, [s, 3, 0, P.nearest(0).v.piece], [j, s, 0, 0]), last = rings.at(-1); for (let k = 0; k < SEG; k++) face(last[k], last[(k + 1) % SEG], C, s);
  }
  // the sleeve of muscle that shows through the split skin, then stretches between the two halves
  const ROWS = 10, grid = [], skins = Array.from({ length: ROWS + 1 }, (_, r) => { const u = r / ROWS; return under(u < .5 ? 0 : 1, Math.abs(u - .5) * .09, .0065); }); for (let r = 0; r <= ROWS; r++) { const u = r / ROWS, row = []; for (let k = 0; k <= SEG; k++) { const th = -Math.PI + (k + .5) / SEG * TAU, tt = Math.atan2(Math.sin(th), Math.cos(th)), s = u < .5 ? 0 : 1, sh = j ? 0 : u, m = c.mid[0].map((v, i) => v + (c.mid[1][i] - v) * u), R = (polar[0].at(tt) * (1 - u) + polar[1].at(tt) * u) * (.925 - .03 * Math.abs(u * 2 - 1)), near = polar[s].nearest(tt).v;
    row.push(gv(j ? skins[r][k % SEG].p : mad(mad(mad(m, c.u, Math.cos(th) * R), c.v, Math.sin(th) * R), c.n, (u - .5) * .085), [k / SEG * 3, u], j ? skins[r][k % SEG].w : near.w, [s, 4, u, near.piece], [j, s, tt, 0])); } grid.push(row); }
  for (let r = 0; r < ROWS; r++) for (let k = 0; k < SEG; k++) { face(grid[r][k], grid[r][k + 1], grid[r + 1][k]); face(grid[r][k + 1], grid[r + 1][k + 1], grid[r + 1][k]); }
  meta[j].count = G.index.length - first;
});
for (let t = 0; t < G.index.length; t += 3) { const [a, b, c] = [0, 1, 2].map(k => G.index[t + k]), P = i => G.p.slice(i * 3, i * 3 + 3), n = cross(sub(P(b), P(a)), sub(P(c), P(a))); for (const i of [a, b, c]) for (let k = 0; k < 3; k++) G.n[i * 3 + k] += n[k]; }
for (let i = 0; i < G.n.length; i += 3) { const n = norm(G.n.slice(i, i + 3)); for (let k = 0; k < 3; k++) G.n[i + k] = n[k]; }
// every wound must be closed: each edge of a cap is shared by two triangles, except the skin's edge itself
{ const E = new Map(); for (let t = 0; t < G.index.length; t += 3) for (let k = 0; k < 3; k++) { const a = G.index[t + k], b = G.index[t + (k + 1) % 3]; if (G.a[a * 4 + 1] === 4) continue; const key = a < b ? a + '_' + b : b + '_' + a; E.set(key, (E.get(key) ?? 0) + 1); } let open = 0; for (const [k, n] of E) if (n !== 2) { const [a, b] = k.split('_').map(Number); if (G.a[a * 4 + 1] !== 1 || G.a[b * 4 + 1] !== 1) open++; } console.log('wound triangles', G.index.length / 3, 'open edges', open); if (open) throw Error('a wound has a hole'); }

const chunks = [], layout = {}; let off = 0; const push = (key, arr) => { const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength); chunks.push(b); layout[key] = { t: arr.constructor.name, o: off, n: arr.length }; off += b.length; const pad = (4 - off % 4) % 4; if (pad) { chunks.push(Buffer.alloc(pad)); off += pad; } };
const f32 = a => new Float32Array(a), u16 = a => Uint16Array.from(a, v => Math.round(v * 65535)), i8 = a => Int8Array.from(a, v => Math.round(Math.max(-1, Math.min(1, v)) * 127)), u8 = a => Uint8Array.from(a, v => Math.round(v * 255)), four = (w, k) => [0, 1, 2, 3].map(i => w[i]?.[k] ?? 0);
for (const [k, M] of [['body', B], ['head', H]]) { const V = M.out; push(k + '.position', f32(V.flatMap(v => v.p))); push(k + '.normal', i8(V.flatMap(v => v.n))); push(k + '.ao', u8(V.map(v => v.ao))); push(k + '.palm', f32(V.map(v => v.palm))); push(k + '.furPos', f32(V.flatMap(v => v.fp))); push(k + '.furNormal', i8(V.flatMap(v => v.fn))); push(k + '.cut', f32(V.flatMap(v => v.cut))); push(k + '.piece', Uint8Array.from(V.map(v => v.piece))); push(k + '.index', Uint16Array.from(M.index)); push(k + '.skinIndex', Uint8Array.from(V.flatMap(v => four(v.w, 0)))); push(k + '.skinWeight', u16(V.flatMap(v => four(v.w, 1)))); }
push('gore.position', f32(G.p)); push('gore.normal', i8(G.n)); push('gore.uv', f32(G.uv)); push('gore.skinIndex', Uint8Array.from(G.si)); push('gore.skinWeight', u16(G.sw)); push('gore.aG', f32(G.a)); push('gore.cut', f32(G.cut)); push('gore.index', Uint16Array.from(G.index));
writeFileSync('assets/doll.bin', Buffer.concat(chunks)); writeFileSync('assets/doll.json', JSON.stringify({ layout, joints: meta })); console.log('doll', off, 'bytes', Date.now() - t0, 'ms'); meta.forEach((m, j) => console.log(j, 'radius', m.size.map(v => v.toFixed(3)).join(' '), 'mid', m.mid.map(q => q.map(v => v.toFixed(3)).join()).join(' / ')));
