// Draws the ragdolls: the ape's own sculpt, bent by the jointed parts in physics.js.
import * as THREE from 'three';
import { DOLL, ELBOW, BENT } from './doll.js';
import { woundUniforms, Wounds } from './wounds.js';
const V3 = THREE.Vector3, Q = THREE.Quaternion, PER = 14;

export function createRagdolls(scene, avatar, { U, stencil, refl, palette, appear, injury }) {
  const pool = [], one = new V3(1, 1, 1), qs = DOLL.parts.map(() => new Q()), inv = DOLL.parts.map(d => d.r0.clone().invert()), t = new V3(), q1 = new Q(), q2 = new Q(), NECK = new V3(...avatar.rig.neck), BELLY = new V3(0, -.36, .07);
  const looks = (fur, tip, skin) => ({ ...U, uFur: { value: new THREE.Color(fur) }, uTip: { value: new THREE.Color(tip) }, uSkin: { value: new THREE.Color(skin) }, uScan: { value: 1 }, ...woundUniforms() });
  const slot = () => {
    const u = looks('#fff', '#fff', '#fff'), gaze = { uGaze: { value: new THREE.Vector2(.18, .22) } }, skel = avatar.makeSkeleton(), coat = injury.coat(), real = avatar.instance(null, skel, u, gaze, true), mirror = avatar.instance(stencil, skel, u, gaze, true); real.wear(coat.geos); mirror.wear(coat.geos);
    real.root.visible = mirror.root.visible = false; scene.add(real.root); refl.add(mirror.root); const s = { u, skel, real, mirror, coat, wounds: new Wounds(u), blind: [false, false], eyes: [real, mirror], doll: null }; return s;
  }, more = () => { const s = slot(); pool.push(s); return s; };
  for (let i = 0; i < 4; i++) more();
  // where a point of the rest pose has gone, carried by part i
  const at = (P, i, x, out) => out.copy(x).sub(DOLL.parts[i].c).applyQuaternion(qs[i]).add(P[i].pos);
  function pose(s, P, off) {
    for (let i = 0; i < 8; i++) qs[i].copy(P[i].q).multiply(inv[i]); const set = (i, p, q) => s.skel.bones[i].matrixWorld.compose(p, q, one);
    const neck = at(P, 0, NECK, new V3()); set(0, neck, qs[0]); set(1, at(P, 0, BELLY, t), qs[0]);
    const hd = at(P, 1, t.set(0, 0, 0), new V3()); set(30, hd, qs[1]); set(31, at(P, 1, NECK, new V3()).lerp(neck, .5), q2.copy(qs[0]).slerp(qs[1], .5));
    for (const x of [s.real, s.mirror]) if (x) { x.head.matrix.compose(hd, qs[1], one); x.head.matrixWorldNeedsUpdate = true; }
    avatar.arms.forEach((a, k) => {
      const b = 2 + k * PER, j = 2 + k * 3, Du = qs[j], De = qs[j + 1], Df = De, Dh = qs[j + 2], S = at(P, 0, a.S, new V3()), E = at(P, j, a.E, new V3()).lerp(at(P, j + 1, a.E, t), .5), W = at(P, j + 1, a.W, new V3());
      set(b, S, Du); set(b + 1, E, De); set(b + 11, E, q2.copy(Du).slerp(De, .5));
      q1.copy(Df).invert().multiply(Dh); let tw = 2 * Math.atan2(q1.x * a.d.x + q1.y * a.d.y + q1.z * a.d.z, q1.w); tw = Math.atan2(Math.sin(tw), Math.cos(tw)); // the wrist's roll, spread down the forearm
      for (const i of [1, 2]) { t.copy(E).lerp(W, i / 3); set(b + 1 + i, t, q2.copy(Df).multiply(q1.setFromAxisAngle(a.d, tw * i / 3))); }
      q2.copy(Df).multiply(q1.setFromAxisAngle(a.d, tw)); set(b + 12, W, q2); set(b + 13, W, q2.slerp(Dh, .5)); set(b + 4, W, Dh);
      a.dig.forEach((g, i) => { // limp, half-closed fingers
        const A = g.a.clone().sub(a.W).applyQuaternion(Dh).add(W), D1 = Dh.clone().multiply(q1.setFromAxisAngle(g.axis, i < 2 ? .5 : .2)), B = g.b.clone().sub(g.a).applyQuaternion(D1).add(A); set(b + 5 + i * 2, A, D1); set(b + 6 + i * 2, B, q2.copy(D1).multiply(q1.setFromAxisAngle(g.axis, i < 2 ? .5 : .2)));
      });
      avatar.stiff(s.skel.bones, a, b, off[k], S, Du, E, De);
    });
  }
  /* ---- arms that have come off: the same ape, of which only that arm is left ---- */
  const arms = [], du = new Q(), bend = [0, 1].map(k => new Q().setFromAxisAngle(new V3(1, 0, 0).applyQuaternion(DOLL.parts[3 + k * 3].r0), BENT));
  function poseArm(s, p) {
    const { side, t: off } = p.limb, a = avatar.arms[side], b = 2 + side * PER, q = q1.copy(p.q).multiply(inv[3 + side * 3]), M = new THREE.Matrix4(), put = (i, q) => s.skel.bones[i].matrixWorld.compose(t.setFromMatrixPosition(M.copy(s.skel.boneInverses[i]).invert()).sub(a.E).applyQuaternion(q).add(p.pos), q, one); du.copy(q).multiply(bend[side]);
    for (let i = 0; i < s.skel.bones.length; i++) put(i, off < ELBOW ? du : q); put(b, du); for (let i = 1; i < PER; i++) put(b + i, q); put(b + 11, q2.copy(du).slerp(q, .5));
  }
  function runArms(physics) {
    const L = physics.props.filter(p => p.limb); for (const s of arms) if (s.arm && !L.includes(s.arm)) { s.arm = null; s.real.root.visible = s.mirror.root.visible = false; }
    for (const p of L) { let s = arms.find(x => x.arm === p); if (!s) { s = arms.find(x => !x.arm); if (!s) { s = slot(); arms.push(s); } s.arm = p; const m = p.limb, c = m.tint ? ['', ...m.tint] : palette[(m.look ?? 0) % palette.length]; injury.clear(s); s.u.uFur.value.set(c[1]); s.u.uTip.value.set(c[2]); s.u.uSkin.value.set(c[3]); s.u.uOff.value.set(m.t, m.t, m.side ? -1 : 1); for (const x of [s.real, s.mirror]) { x.show(false); x.root.visible = true; } onArm?.(p, s); } poseArm(s, p); }
  }
  let onArm = null;
  // the still pose, for the aim preview
  const ghost = (() => { const pos = [], nor = [], idx = []; for (const g of avatar.low) { const p = g.attributes.position, n = g.attributes.normal, o = pos.length / 3; for (let i = 0; i < p.count; i++) { pos.push(p.getX(i) - DOLL.at.x, p.getY(i) - DOLL.at.y, p.getZ(i) - DOLL.at.z); nor.push(n.getX(i), n.getY(i), n.getZ(i)); } for (const i of g.index.array) idx.push(i + o); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx); return g; })();
  const mini = colour => { const I = avatar.instance(null, undefined, looks(...palette[colour].slice(1, 4)), { uGaze: { value: new THREE.Vector2() } }, true), G = new THREE.Group(), face = new THREE.Group(), k = avatar.makeSkeleton(); k.bones.forEach((b, i) => b.matrixWorld.copy(k.boneInverses[i]).invert()); I.pose(k); I.root.position.set(0, .26, -DOLL.at.z); face.rotation.y = Math.PI; face.add(I.root); G.add(face); return G; };
  return {
    pool, ghost, mini, arms, set onArm(f) { onArm = f; },
    update(physics) {
      const dolls = physics.props.filter(p => p.doll?.parts[0] === p).map(p => p.doll); for (const s of pool) if (s.doll && !dolls.includes(s.doll)) { s.doll = null; s.real.root.visible = s.mirror.root.visible = false; }
      for (const d of dolls) {
        let s = pool.find(x => x.doll === d);
        if (!s) { s = pool.find(x => !x.doll) ?? more(); s.doll = d; d.shown = true; const c = d.tint ? ['', ...d.tint] : palette[d.look % palette.length]; d.fur = c[1]; injury.clear(s); s.u.uFur.value.set(c[1]); s.u.uTip.value.set(c[2]); s.u.uSkin.value.set(c[3]); s.real.root.visible = s.mirror.root.visible = true; }
        const a = Math.min(1, (physics.time - d.parts[0].born) / appear); s.u.uScan.value = a;
        pose(s, d.parts, d.off); s.u.uOff.value.set(d.off[0], d.off[1], 0);
        for (const x of [s.real, s.mirror]) x.eyes.forEach((e, i) => e.visible = a > .85 && !s.blind[i]);
      } runArms(physics);
    },
  };
}
