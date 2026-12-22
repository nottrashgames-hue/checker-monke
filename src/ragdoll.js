// Draws the ragdolls: the ape's own sculpt, bent by the jointed parts in physics.js.
import * as THREE from 'three';
import { DOLL } from './physics.js';
const V3 = THREE.Vector3, Q = THREE.Quaternion, PER = 14;

export function createRagdolls(scene, avatar, { U, stencil, refl, palette, appear, flesh }) {
  const pool = [], one = new V3(1, 1, 1), qs = DOLL.parts.map(() => new Q()), inv = DOLL.parts.map(d => d.r0.clone().invert()), t = new V3(), q1 = new Q(), q2 = new Q(), NECK = new V3(...avatar.rig.neck), BELLY = new V3(0, -.36, .07);
  const looks = (fur, tip, skin) => ({ ...U, uFur: { value: new THREE.Color(fur) }, uTip: { value: new THREE.Color(tip) }, uSkin: { value: new THREE.Color(skin) }, uScan: { value: 1 }, uTorn: { value: Array.from({ length: 7 }, () => new THREE.Vector4()) } });
  const slot = () => {
    const u = looks('#fff', '#fff', '#fff'), gaze = { uGaze: { value: new THREE.Vector2(.18, .22) } }, skel = avatar.makeSkeleton([new V3()]), real = avatar.instance(null, skel, u, gaze, true, flesh), mirror = avatar.instance(stencil, skel, u, gaze, true, flesh);
    real.root.visible = mirror.root.visible = false; scene.add(real.root); refl.add(mirror.root); const s = { u, skel, real, mirror, doll: null }; pool.push(s); return s;
  };
  for (let i = 0; i < 4; i++) slot(); let next = Math.floor(Math.random() * palette.length);
  // where a point of the rest pose has gone, carried by part i
  const at = (P, i, x, out) => out.copy(x).sub(DOLL.parts[i].c).applyQuaternion(qs[i]).add(P[i].pos);
  function pose(s, P, joints) {
    P.forEach((p, i) => qs[i].copy(p.q).multiply(inv[i])); const set = (i, p, q) => s.skel.bones[i].matrixWorld.compose(p, q, one);
    const neck = at(P, 0, NECK, new V3()); set(0, neck, qs[0]); set(1, at(P, 0, BELLY, t), qs[0]);
    for (const x of [s.real, s.mirror]) { x.head.matrix.compose(at(P, 1, t.set(0, 0, 0), new V3()), qs[1], one); x.head.matrixWorldNeedsUpdate = true; } s.skel.bones[30].matrixWorld.copy(s.real.head.matrix);
    avatar.arms.forEach((a, k) => {
      const b = 2 + k * PER, j = 2 + k * 3, Du = qs[j], Df = qs[j + 1], Dh = qs[j + 2], off = i => joints[1 + k * 3 + i].state !== 'whole', S = at(P, off(0) ? j : 0, a.S, new V3()), E = off(1) ? at(P, j + 1, a.E, new V3()) : at(P, j, a.E, new V3()).lerp(at(P, j + 1, a.E, t), .5), W = at(P, j + 1, a.W, new V3());
      set(b, S, Du); set(b + 1, E, Df); set(b + 11, E, q2.copy(Du).slerp(Df, .5));
      q1.copy(Df).invert().multiply(Dh); let tw = 2 * Math.atan2(q1.x * a.d.x + q1.y * a.d.y + q1.z * a.d.z, q1.w); tw = off(2) ? 0 : Math.atan2(Math.sin(tw), Math.cos(tw)); // the wrist's roll, spread down the forearm
      for (const i of [1, 2]) set(b + 1 + i, t.copy(E).lerp(W, i / 3), q2.copy(Df).multiply(q1.setFromAxisAngle(a.d, tw * i / 3)));
      q2.copy(Df).multiply(q1.setFromAxisAngle(a.d, tw)); set(b + 12, W, q2); set(b + 13, W, q2.slerp(Dh, .5)); if (off(2)) at(P, j + 2, a.W, W); set(b + 4, W, Dh);
      a.dig.forEach((g, i) => { // limp, half-closed fingers
        const A = g.a.clone().sub(a.W).applyQuaternion(Dh).add(W), D1 = Dh.clone().multiply(q1.setFromAxisAngle(g.axis, i < 2 ? .5 : .2)), B = g.b.clone().sub(g.a).applyQuaternion(D1).add(A); set(b + 5 + i * 2, A, D1); set(b + 6 + i * 2, B, q2.copy(D1).multiply(q1.setFromAxisAngle(g.axis, i < 2 ? .5 : .2)));
      });
    });
  }
  // the still pose, for the menu and the aim preview
  const ghost = (() => { const pos = [], nor = [], idx = []; for (const g of avatar.low) { const p = g.attributes.position, n = g.attributes.normal, o = pos.length / 3; for (let i = 0; i < p.count; i++) { pos.push(p.getX(i) - DOLL.at.x, p.getY(i) - DOLL.at.y, p.getZ(i) - DOLL.at.z); nor.push(n.getX(i), n.getY(i), n.getZ(i)); } for (const i of g.index.array) idx.push(i + o); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx); return g; })();
  const mini = () => { const I = avatar.instance(null, null, looks(...palette[2].slice(1, 4)), { uGaze: { value: new THREE.Vector2() } }, true), G = new THREE.Group(); I.root.position.copy(DOLL.at).negate().y -= .10; const face = new THREE.Group(); face.rotation.y = Math.PI; face.add(I.root); G.add(face); return G; };
  return {
    pool, ghost, mini,
    update(physics) {
      const dolls = physics.props.filter(p => p.doll?.parts[0] === p).map(p => p.doll); for (const s of pool) if (s.doll && !dolls.includes(s.doll)) { s.doll = null; s.real.root.visible = s.mirror.root.visible = false; }
      for (const d of dolls) {
        let s = pool.find(x => x.doll === d);
        if (!s) { s = pool.find(x => !x.doll) ?? slot(); s.doll = d; const c = palette[next++ % palette.length]; d.fur = c[1]; s.u.uFur.value.set(c[1]); s.u.uTip.value.set(c[2]); s.u.uSkin.value.set(c[3]); s.real.root.visible = s.mirror.root.visible = true; }
        const a = Math.min(1, (physics.time - d.parts[0].born) / appear); s.u.uScan.value = a; for (const x of [s.real, s.mirror]) x.head.children.forEach((e, i) => e.visible = !i || a > .85); d.joints.forEach((j, i) => { const off = j.state !== 'whole'; if (off) j.popped ??= physics.time; s.real.wounds[i].visible = s.mirror.wounds[i].visible = j.tear > 0; s.u.uTorn.value[i].set(j.tear, j.state === 'gone' ? -1 : off ? j.long : 0, off ? 1 - .8 * Math.exp(-(physics.time - j.popped) / 5) : j.tear * .2, off ? Math.min(1, j.long / j.snap) : 0); }); pose(s, d.parts, d.joints);
      }
    },
  };
}
