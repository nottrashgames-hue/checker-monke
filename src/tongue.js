// The tongue. It lies in a broken jaw and lolls along with it.
import * as THREE from 'three';
import { DOLL, HINGE, jawAt } from './doll.js';
import { boneMaterial } from './flesh.js';
const V3 = THREE.Vector3, Q = THREE.Quaternion, R = Math.random;
const REST = [[0, -.080, .016], [0, -.0730, .003], [0, -.0670, -.010], [0, -.0650, -.023], [0, -.0650, -.036], [0, -.0670, -.047], [0, -.0700, -.056]].map(p => new V3(...p)), N = REST.length, RINGS = 18, SIDES = 18;
const WIDE = [.0150, .0185, .0200, .0205, .0195, .0165, .0105], TALL = [.0105, .0105, .0095, .0082, .0070, .0056, .0040], at = (L, f) => { const k = Math.min(N - 2, Math.floor(f)), t = f - k; return L[k] + (L[k + 1] - L[k]) * t; };

export function createTongues(scene, { refl, stencil, flesh, U }) {
  const pool = [], t = new V3(), t2 = new V3(), q = new Q(), jq = new Q(), T = new V3(), X = new V3(), Y = new V3(), C = new V3(), jp = new V3();
  const mat = extra => { const m = boneMaterial(flesh, U, extra); m.side = THREE.DoubleSide; m.vertexShader = 'attribute vec3 rest;' + m.vertexShader.replace('vP = position', 'vP = rest'); return m; };
  function slot() {
    const g = new THREE.BufferGeometry(), n = (RINGS + 1) * SIDES + 2, F = k => new Float32Array(n * k), rest = F(3), col = F(3), ao = F(1).fill(.95), fx = F(2).fill(1), ix = []; const id = (r, s) => r * SIDES + (s % SIDES + SIDES) % SIDES;
    for (let r = 0; r <= RINGS; r++) for (let s = 0; s < SIDES; s++) { const a = s / SIDES * 6.2832, i = id(r, s), top = Math.max(0, Math.sin(a)), f = r / RINGS, raw = Math.max(0, 1 - f * 4), sp = R() * .10; rest.set([Math.cos(a) * .02 + .5, Math.sin(a) * .008, f * .09], i * 3); col.set([.50 + .16 * top + sp - raw * .16, .15 + .13 * top + sp * .8 - raw * .10, .15 + .11 * top + sp * .7 - raw * .09], i * 3); }
    for (const [i, f] of [[n - 2, 0], [n - 1, 1]]) { rest.set([.5, 0, f * .09], i * 3); col.set([.45, .12, .12], i * 3); }
    for (let r = 0; r < RINGS; r++) for (let s = 0; s < SIDES; s++) ix.push(id(r, s), id(r, s + 1), id(r + 1, s), id(r, s + 1), id(r + 1, s + 1), id(r + 1, s)); for (let s = 0; s < SIDES; s++) ix.push(n - 2, id(0, s + 1), id(0, s), n - 1, id(RINGS, s), id(RINGS, s + 1));
    for (const [k, a, c] of [['position', F(3), 3], ['normal', F(3), 3], ['rest', rest, 3], ['color', col, 3], ['ao', ao, 1], ['fx', fx, 2]]) g.setAttribute(k, new THREE.BufferAttribute(a, c)); g.setIndex(ix); g.attributes.position.setUsage(THREE.DynamicDrawUsage); g.attributes.normal.setUsage(THREE.DynamicDrawUsage);
    const [real, mirror] = [mat(), mat(stencil)].map(m => { const x = new THREE.InstancedMesh(g, m, 1); x.setMatrixAt(0, new THREE.Matrix4()); x.frustumCulled = false; x.visible = false; return x; }); mirror.renderOrder = 12; scene.add(real); refl.add(mirror);
    const s = { g, real, mirror, doll: null, p: REST.map(() => new V3()), o: REST.map(() => new V3()) }; pool.push(s); return s;
  }
  const show = (s, on) => { s.real.visible = s.mirror.visible = on; };
  function run(s) {
    const j = s.doll.jaw, h = j.a, c = DOLL.parts[1].c, head = (r, out) => out.copy(r).sub(c).applyQuaternion(h.q).add(h.pos);
    jawAt(s.doll, jp, jq); let far = 0; REST.forEach((r, i) => { head(r, t); t2.copy(r).sub(HINGE).applyQuaternion(jq).add(jp); s.o[i].copy(s.p[i]); s.p[i].copy(t).lerp(t2, Math.min(1, i / 3.2) * .92); far = Math.max(far, s.p[i].distanceToSquared(s.o[i])); }); return far > 1e-9;
  }
  function draw(s) {
    const P = s.g.attributes.position, p = s.p, side = t2.set(1, 0, 0).applyQuaternion(s.doll.jaw.a.q).clone(), n = P.count; let i = 0;
    for (let r = 0; r <= RINGS; r++) { const f = r / RINGS * (N - 1), k = Math.min(N - 2, Math.floor(f)), u = f - k, b = p[k], c = p[k + 1], a = p[k - 1] ?? T.copy(b).multiplyScalar(2).sub(c).clone(), d = p[k + 2] ?? T.copy(c).multiplyScalar(2).sub(b).clone();
      const h = x => .5 * (2 * b[x] + (c[x] - a[x]) * u + (2 * a[x] - 5 * b[x] + 4 * c[x] - d[x]) * u * u + (3 * b[x] - a[x] - 3 * c[x] + d[x]) * u ** 3), dh = x => .5 * ((c[x] - a[x]) + 2 * (2 * a[x] - 5 * b[x] + 4 * c[x] - d[x]) * u + 3 * (3 * b[x] - a[x] - 3 * c[x] + d[x]) * u * u); C.set(h('x'), h('y'), h('z')); T.set(dh('x'), dh('y'), dh('z')).normalize();
      X.copy(side).addScaledVector(T, -side.dot(T)).normalize(); Y.crossVectors(X, T); const g = r / RINGS, end = Math.sqrt(Math.max(.02, 1 - Math.max(0, (g - .86) / .14) ** 2)), w = at(WIDE, f) * end, tl = at(TALL, f) * end;
      for (let v = 0; v < SIDES; v++) { const th = v / SIDES * 6.2832, x = Math.cos(th), y = Math.sin(th), dent = y > 0 ? .30 * Math.exp(-((x / .22) ** 2)) * Math.min(1, g * 3) : 0; t.copy(C).addScaledVector(X, x * w).addScaledVector(Y, (y * (1 - dent) + (x * x) * .22) * tl); P.setXYZ(i++, t.x, t.y, t.z); }
      if (!r) P.setXYZ(n - 2, C.x, C.y, C.z); if (r === RINGS) { t.copy(C).addScaledVector(T, .0012); P.setXYZ(n - 1, t.x, t.y, t.z); } }
    P.needsUpdate = true; s.g.computeVertexNormals();
  }
  return { pool, update(physics) {
    const L = physics.props.filter(p => p.doll?.parts[0] === p && p.doll.jaw.state !== 'in').map(p => p.doll); for (const s of pool) if (s.doll && !L.includes(s.doll)) { s.doll = null; show(s, false); }
    for (const d of L) { let s = pool.find(x => x.doll === d); const fresh = !s; if (!s) { s = pool.find(x => !x.doll) ?? slot(); s.doll = d; show(s, true); } if (run(s) || fresh) draw(s); }
  } };
}
