// Draws the ragdolls: the ape's own sculpt, bent by the jointed parts in physics.js.
import * as THREE from 'three';
import { DOLL, middle, place, jawAt } from './doll.js';
import { createBrain, stance } from './npc.js';
const V3 = THREE.Vector3, Q = THREE.Quaternion, PER = 14;

export function createRagdolls(scene, avatar, { U, stencil, refl, palette, appear, flesh, injury }) {
  const eyeAt = new V3(), pool = [], one = new V3(1, 1, 1), qs = DOLL.parts.map(() => new Q()), inv = DOLL.parts.map(d => d.r0.clone().invert()), t = new V3(), q1 = new Q(), q2 = new Q(), NECK = new V3(...avatar.rig.neck), BELLY = new V3(0, -.36, .07);
  const looks = (fur, tip, skin) => ({ ...U, uFur: { value: new THREE.Color(fur) }, uTip: { value: new THREE.Color(tip) }, uSkin: { value: new THREE.Color(skin) }, uScan: { value: 1 }, uTorn: { value: Array.from({ length: 7 }, () => new THREE.Vector4()) }, uCutA: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) }, uCutB: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) }, uSock: { value: new THREE.Vector2() }, uRip: { value: new THREE.Vector4() }, uBroke: { value: new THREE.Vector4() }, uJaw: { value: new THREE.Vector2(9, 0) } });
  const slot = () => {
    const u = looks('#fff', '#fff', '#fff'), gaze = { uGaze: { value: new THREE.Vector2(.18, .22) } }, skel = avatar.makeSkeleton(), coat = injury.coat(), wear = { ...flesh, body: coat.geos[0], head: coat.geos[1] }, real = avatar.instance(null, skel, u, gaze, true, wear), mirror = avatar.instance(stencil, skel, u, gaze, true, wear);
    real.root.visible = mirror.root.visible = false; scene.add(real.root); refl.add(mirror.root); const s = { u, skel, real, mirror, coat, cuts: 0, doll: null }; pool.push(s); return s;
  };
  for (let i = 0; i < 4; i++) slot(); let next = Math.floor(Math.random() * palette.length);
  // where a point of the rest pose has gone, carried by part i (or by the lower half of a broken one)
  const lows = {}, carry = (p, q, i, x, out) => out.copy(x).sub(DOLL.parts[i].c).applyQuaternion(q).add(p.pos), at = (P, i, x, out) => carry(P[i], qs[i], i, x, out), low = (P, i, x, out) => lows[i] ? carry(lows[i].p, lows[i].q, i, x, out) : at(P, i, x, out), lq = i => lows[i]?.q ?? qs[i];
  const M = [{ pos: new V3(), q: new Q() }, { pos: new V3(), q: new Q() }], jq = new Q();
  function pose(s, P, joints, broken = {}, doll = null) {
    for (let i = 0; i < 8; i++) { qs[i].copy(P[i].q).multiply(inv[i]); lows[i] = broken[i] ? { p: broken[i], q: broken[i].q.clone().multiply(inv[i]) } : null; } const set = (i, p, q) => s.skel.bones[i].matrixWorld.compose(p, q, one), whole = i => !joints || joints[i].state === 'whole';
    if (doll?.twin) { // torn down the middle: what is still whole moves half-way between the two halves
      for (const i of [0, 1]) for (const [b, side] of [[34, i ? P[1] : P[0]], [38, doll.twin[i] ?? P[i]]]) { if (i) set(b + 2, carry(side, side.q, 1, t.set(0, 0, 0), new V3()), side.q); else { set(b, carry(side, side.q, 0, NECK, new V3()), side.q); set(b + 1, carry(side, side.q, 0, BELLY, new V3()), side.q); } }
      for (const [b, A, B] of [[37, P[0], P[1]], [41, doll.twin[0], doll.twin[1] ?? P[1]]]) set(b, carry(A, A.q, 0, NECK, new V3()).lerp(carry(B, B.q, 1, NECK, new V3()), .5), q2.copy(A.q).slerp(B.q, .5));
      for (const i of [0, 1]) { middle(doll, i, M[i].pos, M[i].q); qs[i].copy(M[i].q); } P = [...M, ...P.slice(2)]; }
    if (doll && doll.jaw.state !== 'in') set(42, jawAt(doll, new V3(), jq), jq);
    const neck = at(P, 0, NECK, new V3()); set(0, neck, qs[0]); set(1, at(P, 0, BELLY, t), qs[0]);
    const hd = at(P, 1, t.set(0, 0, 0), new V3()); set(30, hd, qs[1]); set(31, at(P, 1, NECK, new V3()).lerp(neck, .5), q2.copy(qs[0]).slerp(qs[1], .5));
    for (const x of [s.real, s.mirror]) if (x) { x.head.matrix.compose(hd, qs[1], one); x.head.matrixWorldNeedsUpdate = true; }
    avatar.arms.forEach((a, k) => {
      const b = 2 + k * PER, j = 2 + k * 3, Du = qs[j], Dl = lq(j), De = qs[j + 1], Df = lq(j + 1), Dh = qs[j + 2], off = i => !whole(1 + k * 3 + i), S = doll?.twin && !off(0) ? place(doll, a.S, a.s, new V3()) : at(P, off(0) ? j : 0, a.S, new V3()), E = off(1) ? at(P, j + 1, a.E, new V3()) : low(P, j, a.E, new V3()).lerp(at(P, j + 1, a.E, t), .5), W = low(P, j + 1, a.W, new V3());
      set(b, S, Du); set(32 + k, low(P, j, t.copy(a.S).lerp(a.E, .5).clone(), new V3()), Dl); set(b + 1, E, De); set(b + 11, E, q2.copy(Dl).slerp(De, .5));
      q1.copy(Df).invert().multiply(Dh); let tw = 2 * Math.atan2(q1.x * a.d.x + q1.y * a.d.y + q1.z * a.d.z, q1.w); tw = off(2) ? 0 : Math.atan2(Math.sin(tw), Math.cos(tw)); // the wrist's roll, spread down the forearm
      for (const i of [1, 2]) { if (lows[j + 1]) (i === 1 ? at : low)(P, j + 1, a.E.clone().lerp(a.W, i / 3), t); else t.copy(E).lerp(W, i / 3); set(b + 1 + i, t, q2.copy(i === 1 ? De : Df).multiply(q1.setFromAxisAngle(a.d, tw * i / 3))); }
      q2.copy(Df).multiply(q1.setFromAxisAngle(a.d, tw)); set(b + 12, W, q2); set(b + 13, W, q2.slerp(Dh, .5)); if (off(2)) at(P, j + 2, a.W, W); set(b + 4, W, Dh);
      a.dig.forEach((g, i) => { // limp, half-closed fingers
        const A = g.a.clone().sub(a.W).applyQuaternion(Dh).add(W), D1 = Dh.clone().multiply(q1.setFromAxisAngle(g.axis, i < 2 ? .5 : .2)), B = g.b.clone().sub(g.a).applyQuaternion(D1).add(A); set(b + 5 + i * 2, A, D1); set(b + 6 + i * 2, B, q2.copy(D1).multiply(q1.setFromAxisAngle(g.axis, i < 2 ? .5 : .2)));
      });
    });
  }
  // the still pose, for the menu and the aim preview
  const ghost = (() => { const pos = [], nor = [], idx = []; for (const g of avatar.low) { const p = g.attributes.position, n = g.attributes.normal, o = pos.length / 3; for (let i = 0; i < p.count; i++) { pos.push(p.getX(i) - DOLL.at.x, p.getY(i) - DOLL.at.y, p.getZ(i) - DOLL.at.z); nor.push(n.getX(i), n.getY(i), n.getZ(i)); } for (const i of g.index.array) idx.push(i + o); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx); return g; })();
  // the living ones are shown the way they stand: the same skinning, done once on the processor
  const standing = (() => {
    const skel = avatar.makeSkeleton(); pose({ skel }, stance(createBrain('stand', new V3(), 0))); const M = skel.bones.map((b, i) => new THREE.Matrix4().multiplyMatrices(b.matrixWorld, skel.boneInverses[i])), pos = [], nor = [], idx = [], p = new V3(), n = new V3(), v = new V3(), A = new V3(), B = new V3();
    for (const g of avatar.low) { const at = g.attributes, o = pos.length / 3; for (let i = 0; i < at.position.count; i++) { p.fromBufferAttribute(at.position, i); n.fromBufferAttribute(at.normal, i); A.set(0, 0, 0); B.set(0, 0, 0); for (let k = 0; k < 4; k++) { const w = at.skinWeight.getComponent(i, k); if (!w) continue; const m = M[at.skinIndex.getComponent(i, k)]; A.addScaledVector(v.copy(p).applyMatrix4(m), w); B.addScaledVector(v.copy(n).transformDirection(m), w); } pos.push(A.x, A.y - .252, A.z); nor.push(...B.normalize()); } for (const i of g.index.array) idx.push(i + o); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx); return { g, skel };
  })();
  const mini = (up, colour) => { const I = avatar.instance(null, up ? standing.skel : undefined, looks(...palette[colour].slice(1, 4)), { uGaze: { value: new THREE.Vector2() } }, true), G = new THREE.Group(), face = new THREE.Group(); if (!up) { const k = avatar.makeSkeleton(); k.bones.forEach((b, i) => b.matrixWorld.copy(k.boneInverses[i]).invert()); I.pose(k); } else { I.head.matrix.copy(up.bones[30].matrixWorld); I.head.matrixWorldNeedsUpdate = true; } I.root.position.set(0, up ? -.36 : .26, up ? 0 : -DOLL.at.z); face.rotation.y = Math.PI; face.add(I.root); G.add(face); return G; };
  return {
    pool, ghost, mini, standing,
    update(physics) {
      const dolls = physics.props.filter(p => p.doll?.parts[0] === p).map(p => p.doll); for (const s of pool) if (s.doll && !dolls.includes(s.doll)) { s.doll = null; s.real.root.visible = s.mirror.root.visible = false; }
      for (const d of dolls) {
        let s = pool.find(x => x.doll === d);
        if (!s) { s = pool.find(x => !x.doll) ?? slot(); s.doll = d; const c = palette[next++ % palette.length]; d.fur = c[1]; injury.clear(s); s.u.uFur.value.set(c[1]); s.u.uTip.value.set(c[2]); s.u.uSkin.value.set(c[3]); s.real.root.visible = s.mirror.root.visible = true; }
        const a = Math.min(1, (physics.time - d.parts[0].born) / appear); s.u.uScan.value = a;
        d.joints.forEach((j, i) => { const off = j.state !== 'whole'; if (off) j.popped ??= physics.time; s.real.wounds[i].visible = s.mirror.wounds[i].visible = j.tear > 0; s.u.uTorn.value[i].set(j.tear, j.state === 'gone' ? -1 : off ? j.long : 0, off ? 1 - .8 * Math.exp(-(physics.time - j.popped) / 5) : j.tear * .2, off ? Math.min(1, j.long / j.snap) : 0); }); pose(s, d.parts, d.joints, d.low, d); const torn = d.split, loose = d.jaw.state !== 'in'; s.u.uRip.value.set(torn?.front ?? 0, torn ? 1 : 0, d.twin?.[1] ? 1 : 0, loose ? 1 : 0); s.u.uJaw.value.set(d.jaw.b ? 9 : d.jaw.front ?? 9, d.jaw.way); s.u.uBroke.value.set(...[2, 3, 5, 6].map(i => d.low[i] ? 1 : 0)); for (const x of [s.real, s.mirror]) { x.wounds[7].visible = loose; x.wounds[8].visible = !!torn; } const hd = torn ? M[1] : d.parts[1];
        for (const x of [s.real, s.mirror]) d.eyes.forEach((e, i) => { const m = x.head.children[i]; m.visible = a > .85; if (e.b) { q1.copy(qs[1]).invert(); m.position.copy(e.b.pos).sub(at([, hd], 1, t.set(0, 0, 0), eyeAt)).applyQuaternion(q1); m.quaternion.copy(q1).multiply(e.b.q); } else if (d.twin?.[1]) { q1.copy(qs[1]).invert(); place(d, t.copy(e.at[0]).add(DOLL.parts[1].c).clone(), i ? -1 : 1, m.position, q2); m.position.sub(at([, hd], 1, t.set(0, 0, 0), eyeAt)).applyQuaternion(q1); m.quaternion.copy(q1).multiply(q2); } else { m.position.copy(e.at[0]).add(DOLL.parts[1].c); if (e.pull) m.position.addScaledVector(e.dir, e.pull); m.quaternion.identity(); } });
      }
    },
  };
}
