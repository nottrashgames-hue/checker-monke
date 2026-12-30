// The living ones. Each part of a ragdoll is steered towards a standing pose, strongly enough to stand and weakly
// enough to be shoved, grabbed and knocked over. The ape has no legs, so it stands and walks on its hands.
import { Vector3 as V3, Quaternion as Q, Matrix4 as M4 } from 'three';
import { DOLL } from './doll.js';
const HEAD_Y = .600, Y = new V3(0, 1, 0), NECK = DOLL.joints[0].at, R = Math.random, clamp = (x, a, b) => Math.min(b, Math.max(a, x)), wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const L1 = .31, L2 = .31, m1 = new M4(), m2 = new M4(), basis = (a, b, m) => m.makeBasis(a, b, new V3().crossVectors(a, b));
// rest frames of the arms: along the bone and round the elbow; and of the hands: fingers, thumb, palm
const ARMS = [1, -1].map((s, k) => { const j = DOLL.joints[1 + k * 3], e = DOLL.joints[2 + k * 3], w = DOLL.joints[3 + k * 3], d = e.at.clone().sub(j.at).normalize(); return { s, u: 2 + k * 3, S: j.at, E: e.at, W: w.at, d, h: e.hinge, rest: basis(d, e.hinge, new M4()).transpose(), hand: new M4().makeBasis(d, new V3(0, 0, -1), new V3(-.7317 * s, -.6816, 0).normalize()).transpose() }; });

export function createBrain(mode, pos, yaw) { const b = { mode, x: pos.x, y: Math.max(0, pos.y - .252), z: pos.z, yaw, home: pos.clone(), speed: 0, goal: yaw, rest: 1 + R() * 2, walk: 0, life: 1, down: 0, look: new V3(), lookT: 0, eye: { yaw: 0, pitch: 0 }, t: R() * 9, lean: 0, plants: [], out: false }; b.plants = [0, 1].map(i => ({ p: neutral(b, i, new V3()), from: new V3(), to: new V3(), k: 1, yaw })); return b; }
const spin = (x, z, yaw, out) => out.set(x * Math.cos(yaw) + z * Math.sin(yaw), 0, -x * Math.sin(yaw) + z * Math.cos(yaw));
const neutral = (b, i, out) => { spin((i ? -1 : 1) * .265, -.13 - b.speed * .16, b.yaw, out); out.x += b.x; out.z += b.z; return out; }; // where a hand wants to be planted

// where every part belongs right now: [{ pos, q }], in the order of DOLL.parts
export function stance(b) {
  const step = Math.max(...b.plants.map(p => p.k < 1 ? Math.sin(p.k * Math.PI) : 0)), body = new Q().setFromAxisAngle(Y, b.yaw).multiply(new Q().setFromAxisAngle(new V3(1, 0, 0), -.05 - b.lean * .16)), top = new V3(b.x, b.y + HEAD_Y + step * .012 + Math.sin(b.t * 1.7) * .004, b.z), neck = NECK.clone().applyQuaternion(new Q().setFromAxisAngle(Y, b.yaw)).add(top);
  const at = p => p.clone().sub(NECK).applyQuaternion(body).add(neck), out = []; out[0] = { pos: at(DOLL.at), q: body.clone() };
  const face = new Q().setFromAxisAngle(Y, b.yaw + b.eye.yaw).multiply(new Q().setFromAxisAngle(new V3(1, 0, 0), b.eye.pitch)); out[1] = { pos: DOLL.parts[1].c.clone().sub(NECK).applyQuaternion(face).add(neck), q: face };
  ARMS.forEach((a, i) => {
    const P = b.plants[i], lift = P.k < 1 ? Math.sin(P.k * Math.PI) * .085 : 0, fwd = spin(0, -1, P.yaw, new V3()).addScaledVector(Y, -.10 + lift * 3).normalize(), up = spin(-a.s, 0, P.yaw, new V3()); up.addScaledVector(fwd, -up.dot(fwd)).normalize();
    const palm = new V3().crossVectors(up, fwd).multiplyScalar(a.s), Dh = new Q().setFromRotationMatrix(m1.makeBasis(fwd, up, palm).multiply(a.hand)), W = P.p.clone().setY(b.y + .052 + lift), S = at(a.S), dir = W.clone().sub(S), D = Math.min(dir.length(), (L1 + L2) * .995); dir.normalize();
    const pole = new V3(a.s * .75, -.1, .72).applyQuaternion(body); pole.addScaledVector(dir, -pole.dot(dir)).normalize(); const c = clamp((L1 * L1 + D * D - L2 * L2) / (2 * L1 * D), -1, 1), E = S.clone().addScaledVector(dir, L1 * c).addScaledVector(pole, L1 * Math.sqrt(1 - c * c)); W.copy(S).addScaledVector(dir, D);
    const du = E.clone().sub(S).normalize(), df = W.clone().sub(E).normalize(), n = new V3().crossVectors(du, df).normalize(); if (n.dot(a.h.clone().applyQuaternion(body)) < 0) n.negate();
    const Du = new Q().setFromRotationMatrix(basis(du, n, m1).multiply(a.rest)), Df = new Q().setFromRotationMatrix(basis(df, n, m1).multiply(a.rest)), put = (k, D0, from, w) => { const d = DOLL.parts[k]; out[k] = { pos: d.c.clone().sub(from).applyQuaternion(D0).add(w), q: D0.clone().multiply(d.r0) }; }; put(a.u, Du, a.S, S); put(a.u + 1, Df, a.E, E); put(a.u + 2, Dh, a.W, W);
  });
  return out;
}

const e1 = new V3(), dq = new Q();
export function live(P, doll, dt, head) {
  const b = doll.brain, T = doll.parts[0], hd = doll.parts[1]; b.t += dt;
  if (!b.out && doll.breaks.length) b.out = true; // too badly hurt ever to stand again
  if (b.out) { b.life = Math.max(0, b.life - dt * 3.5); if (b.life <= 0) return; }
  const held = P.holds.map(h => h && h.prop.lump === T.lump ? h : null), any = held.some(Boolean);
  if (b.down > 0) { b.down -= dt; b.life = 0; if (b.down <= 0) { if (any || T.vel.lengthSq() > .5) b.down = .25; else { b.x = T.pos.x; b.z = T.pos.z; const f = e1.set(0, 0, -1).applyQuaternion(T.q); if (Math.hypot(f.x, f.z) > .3) b.yaw = b.goal = Math.atan2(-f.x, -f.z); b.plants.forEach((p, i) => { p.k = 1; p.yaw = b.yaw; neutral(b, i, p.p); }); b.walk = 0; b.speed = 0; b.rest = 1.5; } } return; }
  if (!b.out) b.life = Math.min(1, b.life + dt / 1.1);

  if ((b.feel = (b.feel ?? 0) - dt) < 0) { b.feel = .12; const h = P.world.castRay(P.ray(new V3(b.x, T.pos.y, b.z), new V3(0, -1, 0)), 3, true, undefined, undefined, undefined, undefined, c => P.byCollider.get(c.handle)?.doll !== doll); b.floor = h ? Math.max(0, T.pos.y - (h.timeOfImpact ?? h.toi)) : 0; if (b.floor > b.y + .12 && b.life > .9) b.floor = b.y; } b.y += (b.floor - b.y) * Math.min(1, dt * 9); // what it is standing on

  /* mind: potter about, look round, watch whoever is close */
  const near = head ? Math.hypot(head.x - b.x, head.z - b.z) : 99; let vx = 0;
  if (b.mode === 'wander' && b.life > .95 && !any) {
    if (b.walk > 0) { b.walk -= dt; const turnBy = wrap(b.goal - b.yaw); b.yaw += clamp(turnBy, -1.7 * dt, 1.7 * dt); if (Math.abs(turnBy) < .7) vx = .46;
      if ((b.peek = (b.peek ?? 0) - dt) < 0) { b.peek = .2; const f = spin(0, -1, b.yaw, new V3()), from = new V3(b.x, .27, b.z).addScaledVector(f, .20), hit = P.world.castRay(P.ray(from, f), .62, true, undefined, undefined, undefined, undefined, c => P.byCollider.get(c.handle)?.doll !== doll); const player = head && near < .95 && e1.set(head.x - b.x, 0, head.z - b.z).dot(f) > 0; if (hit || player) { b.goal = b.yaw + (R() < .5 ? -1 : 1) * (1.4 + R() * 1.2); if (player) { b.walk = 0; b.rest = 1.5 + R() * 2; } } }
      if (b.walk <= 0) b.rest = .8 + R() * 3.5;
    } else if ((b.rest -= dt) < 0) { const gone = Math.hypot(b.home.x - b.x, b.home.z - b.z); b.goal = gone > 2.6 ? Math.atan2(b.x - b.home.x, b.z - b.home.z) + (R() - .5) * .8 : b.yaw + (R() - .5) * 4.2; b.walk = 1.6 + R() * 4; }
  }
  b.speed += (vx - b.speed) * Math.min(1, dt * 5); b.lean += (b.speed / .46 - b.lean) * Math.min(1, dt * 4); const f = spin(0, -1, b.yaw, new V3()); b.x += f.x * b.speed * dt; b.z += f.z * b.speed * dt;
  if ((b.lookT -= dt) < 0) { b.lookT = .8 + R() * 2.4; b.watch = near < 3 && R() < .75; b.look.set((R() - .5) * 1.5, (R() - .5) * .5, 0); }
  let ly = b.look.x, lp = b.look.y; if (b.watch && head) { ly = wrap(Math.atan2(b.x - head.x, b.z - head.z) - b.yaw); lp = Math.atan2(head.y - HEAD_Y - b.y, near); if (Math.abs(ly) > 1.5) ly = b.look.x; } b.eye.yaw += (clamp(ly, -.95, .95) - b.eye.yaw) * Math.min(1, dt * 5); b.eye.pitch += (clamp(lp, -.35, .45) - b.eye.pitch) * Math.min(1, dt * 5);

  /* balance: shoved or dragged, it goes along and puts its hands down somewhere new; too far and it falls */
  const want = stance(b), off = e1.copy(T.pos).sub(want[0].pos); if (b.life > .95 && !b.out) { const lx = off.x, lz = off.z, l = Math.hypot(lx, lz); if (l > .03) { const k = Math.min(1, dt * 7); b.x += lx * k; b.z += lz * k; } if (l > .34 || Math.abs(off.y) > .24 || e1.set(0, 1, 0).applyQuaternion(T.q).y < .5) { knock(b, .8 + R() * .8); return; } }
  b.plants.forEach((p, i) => {
    const o = b.plants[1 - i]; if (p.k < 1) { p.k = Math.min(1, p.k + dt / .25); neutral(b, i, p.to).addScaledVector(f, b.speed * .20); p.p.lerpVectors(p.from, p.to, p.k * p.k * (3 - 2 * p.k)); p.yaw = b.yaw; if (p.k >= 1) P.onStep?.(p.p, b.speed); return; }
    const d = p.p.distanceTo(neutral(b, i, p.to)); if (o.k >= 1 && (d > .15 || Math.abs(wrap(p.yaw - b.yaw)) > .5) && d >= o.p.distanceTo(neutral(b, 1 - i, new V3())) - .02) { p.k = 0; p.from.copy(p.p); }
  });

  /* muscles */
  const s = b.life * b.life; doll.parts.slice(0, 8).forEach((x, k) => {
    if (doll.low[k]) return; const g = want[k], grip = held.some(h => h?.prop === x), soft = grip ? .12 : any ? .6 : 1, cap = (k ? 70 : 85) * dt * s * soft, spinCap = 420 * dt * s * soft;
    const v = g.pos.clone().sub(x.pos).multiplyScalar(.22 / dt).clampLength(0, 2.6).sub(x.vel); v.y += 9.8 * dt; x.vel.add(v.multiplyScalar(s).clampLength(0, cap)); x.body.setLinvel(x.vel, true);
    dq.copy(g.q).multiply(x.q.clone().invert()); if (dq.w < 0) dq.set(-dq.x, -dq.y, -dq.z, -dq.w); const l = Math.hypot(dq.x, dq.y, dq.z), w = new V3(dq.x, dq.y, dq.z).multiplyScalar(l > 1e-6 ? 2 * Math.atan2(l, dq.w) / l * .22 / dt : 0).clampLength(0, 9).sub(x.w); x.w.add(w.multiplyScalar(s).clampLength(0, spinCap)); x.body.setAngvel(x.w, true);
  });
}
// this ape was somebody else's to think for until now: carry on from however it is standing or lying
export function adopt(b, parts, up) {
  const T = parts[0], f = e1.set(0, 0, -1).applyQuaternion(T.q); b.x = T.pos.x; b.z = T.pos.z; b.y = Math.max(0, T.pos.y - .24); b.floor = b.y; if (Math.hypot(f.x, f.z) > .3) b.yaw = b.goal = Math.atan2(-f.x, -f.z);
  b.plants.forEach((p, i) => { p.k = 1; p.yaw = b.yaw; p.p.copy(parts[4 + i * 3].pos).setY(0); }); b.walk = b.speed = b.lean = b.feel = 0; b.rest = 1; b.life = up ? 1 : 0; b.down = up ? 0 : .8;
}
export function knock(b, seconds) { if (b.out) return; b.down = Math.max(b.down, seconds); b.life = 0; }
