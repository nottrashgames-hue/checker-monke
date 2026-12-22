// Props you can hold, throw, stack, stand on and break. Pure simulation, no rendering, so it runs in Node for the tests.
import RAPIER from 'rapier';
import { Vector3 as V3, Quaternion as Q } from 'three';
import { DOLL, DOLL_AT, FLOOR, HEADTOP, NECK, JAWC, HINGE, jawAt, jawSkin } from './doll.js';
import { createBrain, stance, live, knock } from './npc.js';
export { DOLL };

const G = 9.8, MAX_PROPS = 24, MAX_DEBRIS = 90, REACH = .10, BREAK_GRIP = .75;
const ARM_FORCE = 320, ARM_TORQUE = 20;             // what one hand can do (N, Nm). This is the whole weight system: heavy things use it all up
const LINGER = 10, FADE = 1.5;                      // seconds debris lies there, then seconds to fade
const box = (hx, hy, hz, x = 0, y = 0, z = 0) => ({ t: 'box', h: [hx, hy, hz], p: [x, y, z] });
export const KINDS = {
  crate: { name: 'Crate', mass: 2, toughness: 4.7, smash: 5.6, bottom: .20, shapes: [box(.20, .20, .20)] },
  chair: { name: 'Chair', mass: 1.2, toughness: 4.9, smash: 5.6, bottom: .305, shapes: [box(.165, .017, .16), ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => box(.017, .145, .017, x * .14, -.16, z * .135)), ...[-1, 1].map(x => box(.017, .165, .015, x * .14, .18, .14)), box(.13, .085, .010, 0, .245, .14)] },
  barrel: { name: 'Barrel', mass: 5, toughness: 5, smash: 5.6, bottom: .27, shapes: [{ t: 'cyl', h: [.185, .27, .185], p: [0, 0, 0] }] },
  gun: { name: 'Spawn gun', mass: .6, bottom: .10, shapes: [box(.024, .034, .115, 0, .022, -.055), box(.017, .046, .021, 0, -.045, .032)] },
};
export const DEBRIS = { plank: [.18, .010, .055], splinter: [.10, .010, .055], batten: [.18, .018, .018],
  seat: [.082, .017, .16], leg: [.017, .145, .017], post: [.017, .165, .015], slat: [.13, .030, .009],
  stave: [.029, .27, .010], shard: [.029, .13, .010], lid: [.070, .010, .137], hoop: [.180, .016, .180] };
const THIN = 'hoop'; // rings get a flat disc to roll on
KINDS.doll = { name: 'Ragdoll', mass: Math.round(DOLL.parts.reduce((m, p) => m + p.K.mass, 0)), bottom: .47 };
for (const [k, name] of [['stander', 'Still NPC'], ['wanderer', 'Walking NPC']]) KINDS[k] = { name, mass: KINDS.doll.mass, bottom: .240, brain: k === 'wanderer' ? 'wander' : 'stand' }; // the living ones
// eyes: where they sit (from the middle of the head part), and the ball they become once they are out
const EYE = { name: 'Eye', mass: .05, bottom: .0345, shade: .07, shapes: [{ t: 'cyl', round: true, h: [.0335, .0335, .0335], p: [0, 0, 0] }] };
export const EYES = [1, -1].map(s => new V3(s * .0480, .016, -.069).sub(DOLL.parts[1].c));
const JAW = { name: 'Jaw', mass: .10, bottom: .03, shade: .07, shapes: [box(.046, .020, .044, 0, 0, -.004)] }, CHIN = new V3(0, -.112, -.060);
// the two halves of a torn body: [torso, head]
const HALVES = s => [{ mass: .5, shapes: [{ t: 'cyl', round: true, h: [.066, .215, .066], p: [s * .070, -.005, 0] }] }, { mass: .35, shapes: [{ t: 'cyl', round: true, h: [.066, .108, .066], p: [s * .070, .004, 0] }] }], CROOKED = .62;
const MAX_DOLLS = 4, GOO = 230, SNAP = [.46, .42, .36, .30], WEAK = [2, 4, 3, 1, 4, 3, 1]; // the neck lets go once the whole spine is out. N the stretched flesh pulls back with; how far each joint stretches (m); which one goes first
const g = (member, filter) => (member << 16) | filter, STATIC = 1, PROP = 2, TORSO = 4, HELD = 8, BITS = 16;
const GROUP = { fixed: g(STATIC, 0xffff), prop: g(PROP, 0xffff), held: g(HELD, STATIC | PROP | HELD | BITS), torso: g(TORSO, PROP), bits: g(BITS, STATIC | PROP | HELD) }; // loose bits ignore each other: nobody can tell, and it is far cheaper

export async function createPhysics(statics) { await RAPIER.init(); return new Physics(statics); }

const a = new V3(), b = new V3(), c = new V3(), d = new V3(), qa = new Q(), qb = new Q(), Y1 = new V3(0, 1, 0), other = (P, c) => c && P.byCollider.get(c.handle);
class Physics {
  constructor(statics) {
    this.world = new RAPIER.World({ x: 0, y: -G, z: 0 }); this.world.integrationParameters.numSolverIterations = 4;
    this.props = []; this.debris = []; this.holds = [null, null]; this.id = 0; this.time = 0;
    this.onBreak = this.onImpact = this.onRelease = this.onHurt = this.onStep = null; this.fixed = new Set();
    const fix = (desc) => { const col = this.world.createCollider(desc.setFriction(1).setCollisionGroups(GROUP.fixed)); this.fixed.add(col.handle); return col; };
    fix(new RAPIER.ColliderDesc(new RAPIER.HalfSpace({ x: 0, y: 1, z: 0 })));
    for (const s of statics) fix(RAPIER.ColliderDesc.cuboid(s.h.x, s.h.y, s.h.z).setTranslation(s.c.x, s.c.y, s.c.z).setRotation(qa.setFromAxisAngle(a.set(0, 1, 0), s.yaw)));
    // the player's belly shoves things aside
    this.torso = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -50, 0));
    this.world.createCollider(RAPIER.ColliderDesc.capsule(.13, .10).setCollisionGroups(GROUP.torso).setFriction(.2), this.torso);
  }

  spawn(kind, pos, quat = new Q(), { fixed = false } = {}) {
    const p = kind === 'doll' || KINDS[kind].brain ? this.makeDoll(pos, quat, KINDS[kind].brain) : this.make(kind, KINDS[kind], pos, quat, fixed);
    if (kind !== 'gun') { const loose = this.things.filter(x => x !== p && !this.isHeld(x)), dolls = loose.filter(x => x.doll); if (p.doll && dolls.length >= MAX_DOLLS) this.remove(dolls[0]); else if (loose.length >= MAX_PROPS) this.remove(loose[0]); }
    return p;
  }
  // everything spawned, a ragdoll counting once
  get things() { return this.props.filter(p => p.kind !== 'gun' && p.kind !== 'eye' && p.kind !== 'jaw' && (!p.doll || p.doll.parts[0] === p)); }
  makeDoll(pos, quat, mode) {
    const doll = { id: this.id, parts: [], quiet: 0, low: {}, breaks: [], eyes: [] };
    for (const d of DOLL.parts) { const p = this.make('doll', d.K, d.c.clone().sub(DOLL_AT).applyQuaternion(quat).add(pos), quat.clone().multiply(d.r0), false); p.doll = doll; p.body.setAngularDamping(1.6); doll.parts.push(p); }
    doll.limits = []; doll.joints = []; const whole = [...doll.parts]; doll.parts.forEach((p, i) => { p.no = i; p.lump = whole; });
    for (const j of DOLL.joints) {
      const A = DOLL.parts[j.a], B = DOLL.parts[j.b], inA = A.r0.clone().invert(), inB = B.r0.clone().invert(), at = [[A, inA], [B, inB]].map(([d, q]) => j.at.clone().sub(d.c).applyQuaternion(q));
      const data = j.hinge ? RAPIER.JointData.revolute(...at, j.hinge.clone().applyQuaternion(inA)) : RAPIER.JointData.spherical(...at); if (j.hinge) { data.limitsEnabled = true; data.limits = [-.05, 2.3]; }
      const link = this.world.createImpulseJoint(data, doll.parts[j.a].body, doll.parts[j.b].body, true); link.setContactsEnabled(false);
      doll.joints.push({ no: doll.joints.length, a: doll.parts[j.a], b: doll.parts[j.b], at, data, link, tear: 0, state: 'whole', rest: 0, long: 0, snap: SNAP[doll.joints.length ? (doll.joints.length - 1) % 3 + 1 : 0], pa: new V3(), pb: new V3() });
      if (j.max) doll.limits.push({ no: doll.joints.length - 1, a: doll.parts[j.a], b: doll.parts[j.b], max: j.max, rest: inB.clone().multiply(A.r0) });
    }
    EYES.forEach((at, k) => doll.eyes.push({ no: -1, eye: k, doll, a: doll.parts[1], b: null, at: [at, new V3(0, 0, .030)], state: 'in', tear: 0, rest: 0, long: 0, snap: .19, goo: 13, give: .30, pa: new V3(), pb: new V3() }));
    doll.jaw = { no: -2, jaw: true, doll, a: doll.parts[1], b: null, at: [HINGE.clone().sub(DOLL.parts[1].c), HINGE.clone().sub(JAWC)], state: 'in', tear: 0, rest: 0, long: 0, snap: .25, goo: 24, give: .20, pa: new V3(), pb: new V3(), open: 0, roll: 0, vo: 0, vr: 0, turn: new Q(), slip: new V3(), way: Math.random() < .5 ? -1 : 1, front: 9, hinge: 0, drop: new V3() };
    if (mode) { const f = new V3(0, 0, -1).applyQuaternion(quat); doll.brain = createBrain(mode, pos, Math.atan2(-f.x, -f.z)); stance(doll.brain).forEach((w, i) => { const p = doll.parts[i]; p.body.setTranslation(w.pos, true); p.body.setRotation(w.q, true); this.refresh(p); }); }
    return doll.parts[0];
  }
  ray(from, dir) { return new RAPIER.Ray(from, dir); }
  /* ---- breaking bones ----
     A limb that is hit hard enough, or bent across your hands like a stick, breaks in the middle. Its lower half becomes a
     part of its own that keeps the same frame, so everything fixed to the limb stays where it was. `out` is where the bone comes through. */
  crack(p, out) {
    const doll = p.doll, no = p.no; if (!doll || p.dead || ![2, 3, 5, 6].includes(no) || doll.low[no]) return false; const [r, H] = p.K.shapes[0].h, part = s => ({ ...p.K, mass: p.K.mass / 2, shapes: [{ t: 'cyl', round: true, h: [r, H / 2 + .006, r], p: [0, s * H / 2, 0] }] }), group = p.colliders[0].collisionGroups(), up = part(-1), down = part(1);
    this.fit(p, up); const low = this.make('doll', down, p.pos, p.q, false); Object.assign(low, { doll, no, lump: p.lump, free: p.free, letgo: p.letgo, half: true }); low.body.setAngularDamping(5); low.body.setLinvel(p.vel, true); low.body.setAngvel(p.w, true); p.lump.push(low); doll.parts.push(low); doll.low[no] = low; for (const x of [p, low]) x.colliders.forEach(c => c.setCollisionGroups(group));
    for (const j of doll.joints) if (j.a === p) { j.a = low; if (j.link) { this.world.removeImpulseJoint(j.link, true); j.link = this.world.createImpulseJoint(j.state === 'whole' ? j.data : RAPIER.JointData.rope(3, ...j.at), j.a.body, j.b.body, true); j.link.setContactsEnabled(false); } } for (const l of doll.limits) if (l.a === p) l.a = low;
    for (const h of this.holds) if (h?.prop === p && h.la.y > 0) h.prop = low; const o = (out ? out.clone() : new V3(Math.random() - .5, .3, Math.random() - .5)).applyQuaternion(p.q.clone().invert()); o.y = 0; if (o.lengthSq() < 1e-6) o.set(1, 0, 0); o.normalize();
    // it sets crooked and stays that way: no swinging about like a rope
    const mid = new V3(), kink = new Q().setFromUnitVectors(Y1, o.clone().multiplyScalar(-Math.sin(CROOKED)).add(new V3(0, Math.cos(CROOKED), 0))), link = this.world.createImpulseJoint(RAPIER.JointData.fixed(mid, kink, mid, new Q()), p.body, low.body, true); link.setContactsEnabled(false); low.body.setRotation(low.q.copy(p.q).multiply(kink), true); this.refresh(low); for (const h of this.holds) if (h?.prop === low) { h.la.applyQuaternion(kink.clone().invert()); h.rel.multiply(kink); h.hq.copy(h.rel).invert(); }
    const br = { no: 90 + no, limb: no, doll, a: p, b: low, at: [mid, mid], link, state: 'broken', tear: 0, long: 0, snap: 1, out: o, pa: new V3(), pb: new V3() }; doll.breaks.push(br); if (doll.brain) knock(doll.brain, 9); this.gore('break', doll, br); return true;
  }
  // a knock: bruises, and cuts or breaks if it is bad enough. power 0..1+
  hurt(p, at, power, push) {
    if (!p.doll || p.dead || power < .10 || (p.sore ?? -1) > this.time) return; p.sore = this.time + .16; this.onHurt?.(p, at, Math.min(1.2, power)); const b = p.doll.brain; if (b && power > .30) knock(b, .7 + power * 1.6); if (p.no === 1 && power > .62 && p.doll.jaw.state === 'in') { const l = d.copy(at).sub(p.pos).applyQuaternion(qa.copy(p.q).invert()); if (l.y < -.035 && l.z < -.02) this.unjaw(p.doll); } if (power > .98) this.crack(p, push);
  }
  /* ---- the jaw ----
     A hard blow to the chin, or a pull, breaks it: then it hangs open. Pull on and the cheeks split from the corners of the
     mouth, one hinge pops, then the other, the skin peels down round the throat, and last it hangs on strings that snap.
     `front` is how far along its edge the tear has come (SEAM in doll.js). */
  unjaw(doll, front = -.046) { const j = doll.jaw; if (j.state !== 'in' || doll.twin?.[1]) return; j.state = 'broken'; j.front = front; jawSkin(j); j.vo = -9; j.vr = j.way * 4; if (doll.brain) knock(doll.brain, 9); this.gore('jawbreak', doll, j); }
  loll(j, dt, held) { // hangs from what is left of its hinge, always wanting to point down
    const g = a.set(0, -1, 0).applyQuaternion(qa.copy(j.a.q).invert()), to = held ? held.open : -.50 + Math.max(-.16, Math.min(.16, g.z * -.16)), lim = .24 + .76 * Math.min(1, Math.max(0, (j.front + .06) / .075)), tr = (held ? held.roll : j.way * .17 + g.x * .12) + (j.hinge === 1 ? j.way * .20 : 0), k = held ? 500 : 130, c = held ? 34 : 10;
    j.drop.lerp(held ? held.drop : b.set(0, -.005 * j.hinge, 0), 1 - Math.exp(-(held ? 12 : 5) * dt)); j.vo += ((Math.max(-lim, to) - j.open) * k - j.vo * c) * dt; j.vr += ((tr - j.roll) * k - j.vr * c) * dt; j.open = Math.max(-1.0, Math.min(.02, j.open + j.vo * dt)); j.roll = Math.max(-.45, Math.min(.45, j.roll + j.vr * dt)); j.turn.setFromAxisAngle(a.set(1, 0, 0), j.open).multiply(qa.setFromAxisAngle(a.set(0, 0, 1), j.roll)); j.slip.set(j.way * .005, -.007, -.002).multiplyScalar(Math.min(1, -j.open * 3)).add(j.drop);
  }
  chin(j, out) { const q = qb; jawAt(j.doll, out, q); return out.add(d.copy(CHIN).sub(HINGE).applyQuaternion(q)); }
  wrench(H, target, dt) {
    const j = H.eye, at = this.chin(j, new V3()), to = target.clone().sub(H.off0).sub(at), l = to.length(); H.off0.multiplyScalar(Math.exp(-2 * dt)); H.anchor.copy(at); this.pull = Math.max(this.pull, Math.min(1, l / .10)); if (j.a.dead) return;
    j.a.body.applyImpulseAtPoint(to.clone().multiplyScalar(Math.min(1, .10 / (l || 1)) * 60 * dt), at, true);
    const v = target.clone().sub(H.off1).sub(j.a.pos).applyQuaternion(j.a.q.clone().invert()).sub(j.at[0]), c0 = CHIN.clone().sub(HINGE), wrap = x => Math.atan2(Math.sin(x), Math.cos(x)); j.held = { open: Math.max(-.95, Math.min(0, wrap(Math.atan2(v.y, -v.z) - Math.atan2(c0.y, -c0.z)))), roll: Math.max(-.4, Math.min(.4, v.x * 4)), drop: v.clone().sub(c0.applyQuaternion(j.turn)).clampLength(0, .009 * j.hinge + .060 * Math.max(0, Math.min(1, (j.front - .012) / .10))) };
    if (j.state === 'in') { if (l > .050) this.unjaw(j.doll, -.060); return; } H.off1.multiplyScalar(Math.exp(-1.5 * dt)); const was = j.front; j.front += dt * Math.max(0, Math.min(1, (l - .022) / .09)) * (was < .012 ? .058 : .080);
    if (Math.floor(was / .009) !== Math.floor(j.front / .009)) this.gore('jawrip', j.doll, j); for (const [n, at] of [[1, -.010], [2, .022]]) if (j.hinge < n && j.front > at) { j.hinge = n; j.vr += j.way * (n === 1 ? 5 : -5); this.gore('jawhinge', j.doll, j); } if (j.front < .116) return;
    const q = new Q(), o = jawAt(j.doll, new V3(), q), pos = JAWC.clone().sub(HINGE).applyQuaternion(q).add(o), p = this.make('jaw', JAW, pos, q, false); p.jaw = j; j.b = p; j.held = null; j.front = 9; j.state = 'string'; j.tear = 1; j.rest = Math.max(.02, this.ends(j)); p.body.setAngularDamping(3); p.body.setLinearDamping(.4);
    p.colliders.forEach(c => c.setCollisionGroups(GROUP.held)); H.prop = p; H.eye = null; H.la.copy(CHIN).sub(JAWC); H.rel.copy(target.quat).invert().multiply(q); H.hq.copy(H.rel).invert(); this.gore('jawpop', j.doll, j);
  }
  /* ---- torn down the middle ----
     Take hold of both sides of the chest and pull: it opens from the bottom, and goes up as fast as you can tear it. */
  chest(H, K) { return !!H && !!K && !H.eye && !K.eye && H.prop === K.prop && H.prop.no === 0 && !H.prop.doll.split && H.la.x * K.la.x < 0 && Math.abs(H.la.x - K.la.x) > .07; }
  tearing(H, K) { const s = H && K && !H.eye && !K.eye && H.prop.doll?.split; return !!s && s.state === 'zip' && K.prop.doll === H.prop.doll && H.prop.no < 2 && K.prop.no < 2 && (H.prop.flank ?? 1) !== (K.prop.flank ?? 1) && s; }
  open(doll) {
    const head = doll.joints[0].state === 'whole', [R, Rh] = doll.parts, group = R.colliders[0].collisionGroups(); doll.twin = {};
    for (const p of head ? [R, Rh] : [R]) {
      const k = s => ({ ...p.K, ...HALVES(s)[p.no] }); this.fit(p, k(1)); p.flank = 1; const low = this.make('doll', k(-1), p.pos, p.q, false); Object.assign(low, { doll, no: p.no, lump: p.lump, free: p.free, letgo: p.letgo, half: true, flank: -1 }); low.body.setLinvel(p.vel, true); low.body.setAngvel(p.w, true); for (const x of [p, low]) { x.body.setAngularDamping(3); x.colliders.forEach(c => c.setCollisionGroups(group)); }
      p.lump.push(low); doll.parts.push(low); doll.twin[p.no] = low; for (const h of this.holds) if (h?.prop === p && h.la.x < 0) h.prop = low;
    }
    const L = doll.twin[0], arm = doll.joints[4]; if (arm.link) { this.world.removeImpulseJoint(arm.link, true); arm.link = this.world.createImpulseJoint(arm.state === 'whole' ? arm.data : RAPIER.JointData.rope(3, ...arm.at), L.body, arm.b.body, true); arm.link.setContactsEnabled(false); } arm.a = L; for (const l of doll.limits) if (l.no === 4) l.a = L;
    if (head) { const n = doll.joints[0], Lh = doll.twin[1], link = this.world.createImpulseJoint(n.data, L.body, Lh.body, true); link.setContactsEnabled(false); doll.limits.find(l => l.no === 0).max = .30; doll.limits.push({ no: -1, a: L, b: Lh, max: .30, rest: new Q() }); doll.breaks.push({ no: 97, a: L, b: Lh, at: n.at, link, state: 'broken', pa: new V3(), pb: new V3() }); doll.eyes[1].a = Lh; }
    const s = doll.split = { no: 98, doll, a: R, b: L, at: [new V3(), new V3()], link: null, state: 'zip', tear: 1, long: 0, snap: .32, front: FLOOR + .03, top: head ? HEADTOP : NECK.y + .02, head, pa: new V3(), pb: new V3() }; doll.breaks.push(s); this.rehinge(s); if (doll.brain) { doll.brain.out = true; } this.gore('open', doll, s);
  }
  rehinge(s) { // the halves turn about the point where the split has got to
    const no = s.head && s.front > NECK.y ? 1 : 0, at = new V3(0, s.front, no ? .03 : .07).sub(DOLL.parts[no].c), f = (s.front - FLOOR) / (s.top - FLOOR), data = RAPIER.JointData.revolute(at, at, { x: 0, y: 0, z: 1 }); data.limitsEnabled = true; data.limits = [-(.14 + .74 * f ** 1.4), .01]; if (s.link) this.world.removeImpulseJoint(s.link, true);
    s.a = s.doll.parts[no]; s.b = s.doll.twin[no]; s.at[0].copy(at); s.at[1].copy(at); s.link = this.world.createImpulseJoint(data, s.a.body, s.b.body, true); s.link.setContactsEnabled(false);
  }
  zip(s, over, dt) {
    const push = Math.max(0, Math.min(1, (over - .012) / .16)); this.pull = push; if (!push) return; const was = s.front; s.front += dt * (.075 + .105 * push) * (s.front > NECK.y ? .75 : 1); if (s.front >= s.top) { s.front = 9; s.a = s.doll.parts[0]; s.b = s.doll.twin[0]; this.part(s.doll, s, 'halved'); return; }
    if (Math.floor(was / .010) !== Math.floor(s.front / .010)) this.rehinge(s); if (Math.floor(was / .030) !== Math.floor(s.front / .030)) this.gore('zip', s.doll, s);
  }
  // an eye between your fingers: it bulges, pops, and then hangs on by its nerve
  pluck(H, target, dt) {
    if (H.eye.jaw) return this.wrench(H, target, dt);
    const e = H.eye, a0 = b.copy(e.at[0]).applyQuaternion(e.a.q).add(e.a.pos).clone(), to = target.clone().sub(H.off0).sub(a0), l = to.length(); H.off0.multiplyScalar(Math.exp(-2 * dt)); e.pull = Math.min(.016, l * .22); e.dir = to.clone().divideScalar(l || 1).applyQuaternion(e.a.q.clone().invert()); this.pull = Math.max(this.pull, Math.min(1, l / .09)); H.anchor.copy(a0).addScaledVector(to, Math.min(1, .03 / (l || 1)));
    e.a.body.applyImpulseAtPoint(to.multiplyScalar(Math.min(1, .09 / (l || 1)) * 45 * dt), a0, true); if (l < .070) return;
    const q = e.a.q.clone(), p = this.make('eye', EYE, a0.clone().addScaledVector(H.anchor.clone().sub(a0).normalize(), .035), q, false); p.eye = e; e.b = p; e.state = 'string'; e.tear = 1; e.rest = .02; p.body.setAngularDamping(3); p.body.setLinearDamping(.6);
    p.colliders.forEach(c => c.setCollisionGroups(GROUP.held)); H.prop = p; H.eye = null; H.la.set(0, 0, 0); H.rel.copy(H.hq).invert(); H.rel.copy(target.quat ?? qa.identity()).invert().multiply(q); H.hq.copy(H.rel).invert(); this.gore('eyepop', e.doll, e);
  }
  eyeNear(palm, tip) { let best = null; for (const p of this.props) if (p.doll && p.no === 1) for (const e of p.doll.eyes) { if (e.state !== 'in' || e.a !== p) continue; const at = b.copy(e.at[0]).applyQuaternion(p.q).add(p.pos), d = Math.min(at.distanceTo(palm) - .012, tip ? at.distanceTo(tip) - .008 : 9); if (d < .030 && (!best || d < best.d)) best = { e, d, at: at.clone(), p }; }
    for (const p of this.props) { const j = p.doll?.jaw; if (!j || j.a !== p || j.state !== 'broken' && (j.state !== 'in' || p.doll.twin?.[1])) continue; const at = this.chin(j, new V3()), d = Math.min(at.distanceTo(palm) - .030, tip ? at.distanceTo(tip) - .012 : 9); if (d < .016 && (!best || d < best.d)) best = { e: j, d, at, p }; } return best; }
  // ball joints only bend so far: past that the two parts are turned back towards each other
  stiffen(doll, dt) {
    for (const { no, a: A, b: B, max, rest } of doll.limits) {
      if (no >= 0 && doll.joints[no].state !== 'whole' || doll.brain?.life > .5 && no % 3 === 0 && no > 0 || A.body.isSleeping() && B.body.isSleeping()) continue; const e = B.q.clone().multiply(rest).multiply(qa.copy(A.q).invert()); if (e.w < 0) e.set(-e.x, -e.y, -e.z, -e.w);
      const s = Math.hypot(e.x, e.y, e.z), over = 2 * Math.atan2(s, e.w) - max; if (over <= 0) continue; const n = new V3(e.x, e.y, e.z).divideScalar(s);
      const now = B.w.dot(n) - A.w.dot(n), want = -Math.min(8, over * .25 / dt), dw = want - now; if (dw >= 0) continue; const ia = A.I.x + A.I.y + A.I.z, ib = B.I.x + B.I.y + B.I.z;
      B.body.setAngvel(B.w.addScaledVector(n, dw * ia / (ia + ib)), true); A.body.setAngvel(A.w.addScaledVector(n, -dw * ib / (ia + ib)), true);
    }
  }
  /* ---- pulling a ragdoll apart ----
     Hold it in two places and pull. The skin over the weakest joint between your hands splits first, then the bone leaves
     its socket and the flesh stretches like hot cheese, dragging on your hands, until it finally snaps. */
  between(p, q) { // the joints that link two parts (part n hangs from joint n - 1)
    const up = x => { const r = []; for (let n = x.no; n > 0;) { const j = x.doll.joints[n - 1]; r.push(j); n = j.a.no; } return r; }, a = up(p), b = up(q); return [...a.filter(j => !b.includes(j)), ...b.filter(j => !a.includes(j))].filter(j => j.state !== 'gone' && !(j.no === 0 && p.doll.split?.head));
  }
  ends(j) { if (!j.b) { j.pa.copy(j.at[0]).applyQuaternion(j.a.q).add(j.a.pos); j.pb.copy(j.pa); return j.long = 0; } j.pa.copy(j.at[0]).applyQuaternion(j.a.q).add(j.a.pos); j.pb.copy(j.at[1]).applyQuaternion(j.b.q).add(j.b.pos); return j.long = j.pa.distanceTo(j.pb); }
  // Both hands on one body: they only get as far apart as it lets them, at the pace its flesh gives. Without this the
  // hands and the flesh take turns overpowering each other, and your hands shake.
  resist(targets, dt) {
    const raw = [targets[0].pos, targets[1].pos], at = this.resisted(targets, dt); this.shift ??= [new V3(), new V3()];
    return at.map((p, i) => { const s = this.shift[i]; if (this.gap) { s.copy(p).sub(raw[i]); return p; } if (!this.holds[i]) { s.set(0, 0, 0); return p; } s.multiplyScalar(Math.exp(-7 * dt)); return s.lengthSq() < 1e-7 ? p : p.clone().add(s); }); // when the other hand lets go, this one eases back instead of leaping
  }
  resisted(targets, dt) {
    const [H, K] = this.holds, [p, q] = [targets[0].pos, targets[1].pos]; if (!H || !K || H.eye || K.eye || !H.prop.doll || H.prop === K.prop && !this.chest(H, K) || H.prop.lump !== K.prop.lump && !(this.apart > 0)) { this.gap = null; this.apart = 0; return [p, q]; }
    const want = p.distanceTo(q), have = H.anchor.distanceTo(K.anchor), one = H.prop.lump === K.prop.lump; if (want < 1e-3) return [p, q]; this.gap ??= { have, sep: Math.min(want, have) }; const g = this.gap; g.have += (have - g.have) * Math.min(1, dt * 22);
    if (one && (H.prop === K.prop || this.tearing(H, K))) { this.apart = .5; g.sep = want < g.sep ? want : Math.min(want, g.sep + dt * .34, g.have + .026); }
    else if (one) { this.apart = .5; const string = this.between(H.prop, K.prop).find(j => j.state === 'string'); g.sep = want < g.sep ? want : Math.min(want, g.sep + dt * (string ? (string.no ? .42 : .17) + Math.min(string.no ? .5 : .08, (want - g.sep) * 1.1) : 3), g.have + (string ? .035 : .022)); }
    else { this.apart -= dt; g.sep += (want - g.sep) * Math.min(1, dt * 11); } // it has come off: the hands ease out to where they really are
    const m = p.clone().add(q).multiplyScalar(.5), h = p.clone().sub(q).multiplyScalar(g.sep / want / 2); return [m.clone().add(h), m.sub(h)];
  }
  rip(targets, dt) {
    const [H, K] = this.holds; this.pull = 0; const s = this.tearing(H, K), both = s || this.chest(H, K); if (!both) this.strainT = 0;
    if (both) { const w = targets[0].pos.clone().sub(targets[1].pos), over = w.length() - H.anchor.distanceTo(K.anchor);
      if (s) this.zip(s, over, dt); else { const ax = a.set(1, 0, 0).applyQuaternion(H.prop.q), across = Math.abs(w.normalize().dot(ax)); this.pull = Math.max(0, Math.min(1, (over - .03) / .2)); const was = this.strainT ?? 0; this.strainT = over > .07 && across > .6 ? was + dt * Math.min(2, .8 + over * 4) : Math.max(0, was - dt); if (this.strainT > .15 && Math.floor(was / .16) !== Math.floor(this.strainT / .16)) { const j = { no: -3, a: H.prop, b: H.prop, at: [new V3(0, -.20, -.13), new V3(0, -.20, -.13)], pa: new V3(), pb: new V3() }; this.gore('skin', H.prop.doll, j); } if (this.strainT > .8) { this.strainT = 0; this.open(H.prop.doll); } } }
    if (H && K && !H.eye && !K.eye && H.prop !== K.prop && H.prop.doll && H.prop.lump === K.prop.lump) {
      const chain = this.between(H.prop, K.prop), want = targets[0].pos.distanceTo(targets[1].pos), have = H.anchor.distanceTo(K.anchor), over = want - have, doll = H.prop.doll;
      const j = chain.find(x => x.state === 'string') ?? chain.sort((x, y) => y.tear - x.tear || WEAK[y.no] - WEAK[x.no])[0];
      if (j) { this.pull = Math.max(0, Math.min(1, (over - .03) / .25)); j.yield = j.state === 'string' ? this.pull : 0; if (j.state === 'whole' && over > .06) { const was = j.tear; j.tear = Math.min(1, j.tear + dt * Math.min(1.7, .35 + (over - .05) * 5)); if (Math.floor(was * 5) !== Math.floor(j.tear * 5) || !was) this.gore('skin', doll, j); if (j.tear >= 1) this.unhinge(doll, j); } }
    }
    if (H && K && !H.eye && !K.eye && H.prop === K.prop && H.prop.doll) this.bend(H, K, targets, dt);
    for (const p of [...this.props]) if (p.doll && p.no === 0) { for (const j of p.doll.joints) if (j.state === 'string') this.stretch(p.doll, j, dt); for (const e of [...p.doll.eyes, p.doll.jaw]) if (e.state === 'string') this.stretch(p.doll, e, dt); const j = p.doll.jaw; if (j.state === 'broken') this.loll(j, dt, j.held); j.held = null; }
    [H, K].forEach((h, i) => { if (h?.eye) this.pluck(h, Object.assign(targets[i].pos.clone(), { quat: targets[i].quat }), dt); });
  }
  // two hands on one arm, bending it where it has no joint
  bend(H, K, targets, dt) {
    const arm = p => p.no > 4 ? 2 : p.no > 1 ? 1 : 0, A = arm(H.prop); if (!A || A !== arm(K.prop)) { this.bent = 0; return false; }
    if (H.prop !== K.prop) { this.bent = 0; return false; } const want = [H, K].map((h, i) => Y1.clone().applyQuaternion(h.rel).applyQuaternion(targets[i].quat)), p = H.prop, e = want[0].angleTo(want[1]);
    if (p.no % 3 === 1 || p.doll.low[p.no]) { this.bent = 0; return false; } this.bent = e > .80 ? (this.bent ?? 0) + dt : 0; if (e > .35) this.pull = Math.max(this.pull, Math.min(1, e)); if (this.bent < .10) return false;
    const bow = want[0].clone().sub(want[1]).multiplyScalar(H.la.y < K.la.y ? 1 : -1); this.bent = 0; return this.crack(p, bow.lengthSq() > .01 ? bow : null);
  }
  unhinge(doll, j) {
    j.tear = 1; j.state = 'string'; j.rest = .012; this.world.removeImpulseJoint(j.link, true); this.ends(j);
    j.link = this.world.createImpulseJoint(RAPIER.JointData.rope(3, ...j.at), j.a.body, j.b.body, true); j.link.setContactsEnabled(false); this.gore('pop', doll, j); // the slack rope only keeps the two from colliding
  }
  stretch(doll, j, dt) {
    const l = this.ends(j); if (l > j.snap) { this.part(doll, j); return; } const over = l - j.rest; if (over <= 0 && !j.yield) return;
    const n = new V3().copy(j.pb).sub(j.pa).divideScalar(l), va = this.velocityAt(j.a, j.pa, new V3()), vb = this.velocityAt(j.b, j.pb, new V3()), apart = vb.sub(va).dot(n), neck = j.no === 0, J = Math.min((Math.min(over * .30 / dt, this.gap ? .35 : .9) + apart * .6) / (this.give(j.a, j.pa, n) + this.give(j.b, j.pb, n)) * (over > 0 ? 1 : 0), (j.goo ?? (neck ? 290 : GOO)) * dt); if (J > 0) { j.a.body.applyImpulseAtPoint(new V3().copy(n).multiplyScalar(J), j.pa, true); j.b.body.applyImpulseAtPoint(new V3().copy(n).multiplyScalar(-J), j.pb, true); }
    const y = j.yield ?? 0; j.yield = 0; if (over > .015 || y) { const was = j.rest; j.rest = Math.max(was, Math.min(l - (over > .015 ? .015 : .015 - .030 * y), was + dt * (j.give ?? (neck ? .24 : .38)) * (over > .015 ? 1 : y))); /* and it gives for as long as you pull, however light the body */ /* the spine slides out slowly */ if (Math.floor(was / .035) !== Math.floor(j.rest / .035)) this.gore(j.jaw ? 'jawstretch' : j.eye === undefined ? 'stretch' : 'eyestretch', doll, j); } // flesh gives slowly and never goes back
  }
  part(doll, j, what = 'snap') {
    if (j.eye !== undefined || j.jaw) { j.state = 'gone'; j.b.free = .3; this.gore(j.jaw ? 'jawsnap' : 'eyesnap', doll, j); return; }
    this.world.removeImpulseJoint(j.link, true); j.link = null; j.state = 'gone'; const lump = j.a.lump, seen = new Set([j.b]); let grew = true; while (grew) { grew = false; for (const k of [...doll.joints, ...doll.breaks]) if (k.state !== 'gone' && seen.has(k.a) !== seen.has(k.b)) { seen.add(k.a); seen.add(k.b); grew = true; } }
    const off = [...seen], left = lump.filter(x => !seen.has(x)); off.forEach(x => x.lump = off); left.forEach(x => x.lump = left);
    for (const L of [off, left]) if (!L.some(x => this.holds.some(h => h?.prop === x))) L.forEach(x => { x.free = .2; }); this.gore(what, doll, j);
  }
  gore(what, doll, j) { this.ends(j); this.onGore?.(what, doll, j); }
  make(kind, K, pos, quat, fixed) {
    const desc = fixed ? RAPIER.RigidBodyDesc.fixed() : RAPIER.RigidBodyDesc.dynamic();
    const body = this.world.createRigidBody(desc.setTranslation(pos.x, pos.y, pos.z).setRotation(quat).setCcdEnabled(true).setAngularDamping(.4).setLinearDamping(.05));
    const p = { id: this.id++, kind, K, body, colliders: [], I: new V3(), If: new Q(), com: new V3(), pos: new V3().copy(pos), q: new Q().copy(quat), vel: new V3(), w: new V3(), born: this.time, touch: [], quiet: 0, free: 0, dead: false, shapes: [] }; this.fit(p, K); this.props.push(p); return p;
  }
  // gives a body its solid shapes, or new ones
  fit(p, K) {
    const { body, kind } = p; for (const c of p.colliders) { this.byCollider.delete(c.handle); this.world.removeCollider(c, false); } p.K = K;
    const vol = K.shapes.map(s => s.h[0] * s.h[1] * s.h[2]), V = vol.reduce((x, y) => x + y);
    const colliders = p.colliders = K.shapes.map((s, i) => this.world.createCollider((s.t === 'box' ? RAPIER.ColliderDesc.cuboid(...s.h) : s.round ? (s.h[1] > s.h[0] ? RAPIER.ColliderDesc.capsule(s.h[1] - s.h[0], s.h[0]) : RAPIER.ColliderDesc.ball(s.h[0])) : RAPIER.ColliderDesc.cylinder(s.h[1], s.h[0]))
      .setTranslation(...s.p).setMass(K.mass * vol[i] / V).setFriction(.55).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min).setRestitution(kind === 'crate' ? .08 : .15).setCollisionGroups(GROUP.prop), body));
    body.recomputeMassPropertiesFromColliders();
    const I = body.principalInertia(), f = body.principalInertiaLocalFrame();
    p.I.set(I.x, I.y, I.z); p.If.set(f.x, f.y, f.z, f.w); p.com.copy(body.localCom()); p.shapes = K.shapes.map(s => ({ t: s.t, h: new V3(...s.h), o: new V3(...s.p), c: new V3(), q: null, qi: new Q(), top: 0, prop: null }));
    for (const s of p.shapes) { s.q = p.q; s.prop = p; } this.refresh(p);
    for (const col of colliders) col.owner = p; this.byCollider ??= new Map(); colliders.forEach(col => this.byCollider.set(col.handle, p));
  }
  remove(p) {
    if (p.dead) return; if (p.doll && !p.doll.gone) { p.doll.gone = true; p.doll.parts.forEach(x => this.remove(x)); [...p.doll.eyes, p.doll.jaw].forEach(e => e.b && this.remove(e.b)); return; }
    this.holds.forEach((h, i) => { if (h?.prop === p) this.release(i); });
    p.dead = true; p.colliders.forEach(col => this.byCollider.delete(col.handle)); this.world.removeRigidBody(p.body); this.props.splice(this.props.indexOf(p), 1);
  }
  clear() { for (const p of [...this.props]) if (p.kind !== 'gun' && !this.isHeld(p)) this.remove(p); }
  reset() { this.release(0); this.release(1); for (const p of [...this.props]) this.remove(p); for (const x of this.debris) this.world.removeRigidBody(x.body); this.debris.length = 0; }
  isHeld(p) { return this.holds.some(h => h && (h.prop === p || p.doll && h.prop.lump === p.lump)); }
  whole(p) { return p.lump ?? [p]; } // everything still attached to it

  refresh(p) {
    p.pos.copy(p.body.translation()); p.q.copy(p.body.rotation()); p.vel.copy(p.body.linvel()); p.w.copy(p.body.angvel());
    for (const s of p.shapes) {
      s.c.copy(s.o).applyQuaternion(p.q).add(p.pos); s.qi.copy(p.q).invert();
      const u = a.set(0, 1, 0).applyQuaternion(s.qi); // extent along world up
      s.top = s.c.y + (s.t === 'box' ? Math.abs(u.x) * s.h.x + Math.abs(u.y) * s.h.y + Math.abs(u.z) * s.h.z : Math.hypot(u.x, u.z) * s.h.x + Math.abs(u.y) * s.h.y);
    }
  }
  velocityAt(p, at, out) { return out.copy(at).sub(c.copy(p.com).applyQuaternion(p.q).add(p.pos)).cross(p.w).negate().add(p.vel); }

  /* ---- hands ---- */
  // nearest thing the palm could close on: { prop, point, dist }
  nearest(palm, reach = REACH, keen = null) {
    let best = null;
    for (const p of this.props) {
      if (p.pos.distanceToSquared(palm) > 1) continue;
      for (const col of p.colliders) { const r = col.projectPoint(palm, true); if (!r) continue; const dist = r.isInside ? 0 : a.copy(r.point).distanceTo(palm), s = dist - (p.kind === 'gun' ? .04 : p === keen ? .06 : p.doll && p.no === 0 ? .045 : 0); /* an arm hangs in front of the chest's side: the chest wins when it is just as close at hand */ if (dist < reach && (!best || s < best.s)) best = { prop: p, dist, s, point: new V3().copy(r.point) }; }
    }
    return best;
  }
  grab(i, palm, quat, { found, patient = false, tip = null } = {}) {
    const eye = !found && !this.holds[i] && this.eyeNear(palm, tip); if (eye) found = { prop: eye.p, dist: 0, point: eye.at }; const o0 = this.holds[1 - i]?.prop, keen = o0?.doll && o0.no === 0 ? (o0.doll.split ? this.whole(o0).includes(o0.doll.twin[0]) && (o0.flank > 0 ? o0.doll.twin[0] : o0.doll.parts[0]) : o0) : null; found ??= this.nearest(palm, REACH, keen); /* one hand on the chest: the other one most likely wants its far side */ if (this.holds[i] || !found) return null; const p = found.prop, H = { prop: p, side: i, la: new V3(), rel: new Q(), hq: new Q(), anchor: new V3(), strain: 0, age: 0, loaded: false, slack: 0, jam: new V3(), patient, contacts: [] };
    if (eye) { H.eye = eye.e; H.off0 = palm.clone().sub(eye.at); H.off1 = H.off0.clone(); }
    if (p.kind === 'gun') { // always sits in the hand the right way round
      const o = this.holds[1 - i]; if (o?.prop === p) this.release(1 - i);
      if (p.body.isFixed()) p.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
      H.la.set(i ? -.034 : .034, -.032, .030);
    } else {
      const inv = qa.copy(p.q).invert(), out = b.copy(palm).sub(found.point); if (found.dist > 1e-4) H.la.copy(found.point).addScaledVector(out.normalize(), Math.min(.022, found.dist)); else H.la.copy(palm);
      H.la.sub(p.pos).applyQuaternion(inv); H.rel.copy(quat).invert().multiply(p.q);
    }
    H.hq.copy(H.rel).invert(); this.anchor(H); this.holds[i] = H; for (const x of this.whole(p)) x.colliders.forEach(col => col.setCollisionGroups(GROUP.held)); p.body.wakeUp(); return H;
  }
  anchor(H) { return H.anchor.copy(H.la).applyQuaternion(H.prop.q).add(H.prop.pos); }
  release(i) { const H = this.holds[i]; if (!H) return; this.holds[i] = null; if (H.eye) H.eye.pull = 0; if (!this.isHeld(H.prop)) for (const x of this.whole(H.prop)) { x.free = .35; x.letgo = .15; } this.onRelease?.(H, i); return H.prop; }
  // just let go of: hands pass through it until they are clear, so opening your fingers never bats it away
  settle(p, targets, dt) {
    if (p.letgo > 0) p.letgo -= dt; const parts = this.whole(p), gap = (at, x) => Math.min(...x.colliders.map(col => { const r = col.projectPoint(at, true); return r.isInside ? 0 : a.copy(r.point).distanceTo(at); }));
    if (p.letgo <= 0 && !targets.some(t => t.pos && parts.some(x => x.pos.distanceToSquared(t.pos) < 1 && gap(t.pos, x) < .10))) parts.forEach(x => x.letgo = undefined);
  }
  // what the hand looks like while it holds something: it follows the object, not the controller
  handQuat(i, out) { const H = this.holds[i]; return out.copy(H.prop.q).multiply(H.hq); }

  // change in velocity at a point per unit impulse along n
  give(p, at, n) {
    const r = c.copy(p.com).applyQuaternion(p.q).add(p.pos).negate().add(at), t = d.copy(r).cross(n), f = qb.copy(p.q).multiply(p.If);
    t.applyQuaternion(f.invert()); t.set(t.x / p.I.x, t.y / p.I.y, t.z / p.I.z).applyQuaternion(f.invert()); return 1 / p.K.mass + t.cross(r).dot(n);
  }
  drive(H, target, quat, dt, share) {
    if (H.eye) return; // still in its socket: see pluck
    const p = H.prop, body = p.body, limp = !!p.doll && (!!this.gap || p.lump.length < 8); this.anchor(H); const e = new V3().copy(target).sub(H.anchor), k = (limp ? .34 : .55) / dt;
    // turn it: limited by torque, about its own principal axes so thin things stay stable
    const dq = quat.clone().multiply(H.rel).multiply(qa.copy(p.q).invert()); if (dq.w < 0) dq.set(-dq.x, -dq.y, -dq.z, -dq.w);
    const s = Math.hypot(dq.x, dq.y, dq.z), ang = 2 * Math.atan2(s, dq.w), dw = new V3(dq.x, dq.y, dq.z).multiplyScalar(s > 1e-6 ? ang / s * (limp ? .10 : .45) / dt : 0).clampLength(0, limp ? 12 : 28).sub(p.w).multiplyScalar(share);
    const f = p.q.clone().multiply(p.If), L = dw.clone().applyQuaternion(f.clone().invert()).multiply(p.I), cap = ARM_TORQUE * dt, m = L.length(); if (m > cap) dw.multiplyScalar(cap / m);
    p.w.add(dw); body.setAngvel(p.w, true);
    // then pull the grip point to the hand: limited by strength
    const v = this.velocityAt(p, H.anchor, new V3()), dv = e.multiplyScalar(k).clampLength(0, 14).sub(v); if (!H.loaded) dv.y += G * dt; const l = dv.length(); if (l < 1e-6) return;
    const n = dv.divideScalar(l), J = Math.min(l / this.give(p, H.anchor, n), ARM_FORCE * dt); body.applyImpulseAtPoint(n.multiplyScalar(J), H.anchor, true);
    p.vel.copy(body.linvel()); p.w.copy(body.angvel());
  }
  // a bare hand leaning on or hitting something
  // it shoves things along at walking pace, and never flings them however light they are
  press(p, at, gap, dt) {
    const l = gap.length(); if (p.dead || l < 1e-5 || this.isHeld(p)) return; const n = b.copy(gap).divideScalar(l).clone(), dv = Math.min(l * 14, 2) - this.velocityAt(p, at, new V3()).dot(n); if (dv <= 0) return;
    p.body.applyImpulseAtPoint(n.clone().multiplyScalar(Math.min(l * 900 * dt, ARM_FORCE * .8 * dt, dv * .5 / this.give(p, at, n))), at, true);
  }
  hit(p, at, vel) {
    if (p.dead) return 0;
    const v = b.copy(vel).clampLength(0, 9).sub(this.velocityAt(p, at, d)), s = v.length(); if (s < .4 || p.body.isFixed()) return s;
    if (p.K.toughness && s > p.K.toughness + .6) { this.shatter(p, vel); return s; } if (p.doll) this.hurt(p, new V3().copy(at), (s - 1.2) / 4.5, new V3().copy(vel)); if (p.dead) return s;
    p.body.applyImpulseAtPoint(b.copy(vel).clampLength(0, 9).sub(this.velocityAt(p, at, d)).multiplyScalar(p.K.mass * (p.doll ? .6 : .34)), at, true); return s;
  }

  // hurt by hitting something, or being hit by it (dealt with after the step, since breaking a bone changes the bodies)
  sting(p, at, dv, way) { const power = (dv - 3.2) / 6; if (power > .10) (this.stings ??= []).push([p, new V3().copy(at), power, way]); }
  /* ---- breaking ---- */
  shatter(p, push = a.set(0, 0, 0)) {
    if (p.dead) return; const { pos, q, vel, w } = p, P = pos.clone(), R = q.clone(), v = vel.clone().multiplyScalar(.45).addScaledVector(push, .18).clampLength(0, 5), W = w.clone().multiplyScalar(.4); this.remove(p); this.onBreak?.(P, v, p.kind);
    const flat = new Q(), half = Math.PI / 2, up = [[0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]], kind0 = p.kind;
    const add = (kind, at, rot) => {
      const o = new V3(...at), out = o.clone().applyQuaternion(R), wp = out.clone().add(P); wp.y = Math.max(.03, wp.y);
      const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(wp.x, wp.y, wp.z).setRotation(R.clone().multiply(rot)).setAngularDamping(.6)
        .setLinvel(v.x + out.x * (3 + Math.random() * 5), v.y + out.y * 4 + .6 + Math.random() * 1.1, v.z + out.z * (3 + Math.random() * 5)).setAngvel({ x: W.x + (Math.random() - .5) * 9, y: W.y + (Math.random() - .5) * 9, z: W.z + (Math.random() - .5) * 9 }));
      this.world.createCollider((kind === THIN ? RAPIER.ColliderDesc.cylinder(DEBRIS[kind][1], DEBRIS[kind][0]) : RAPIER.ColliderDesc.cuboid(...DEBRIS[kind])).setDensity(300).setFriction(.9).setRestitution(.12).setCollisionGroups(GROUP.bits), body);
      this.debris.push({ kind, body, age: 0, down: 0, fade: 1, pos: wp, q: new Q(), seed: Math.random() });
    };
    const yaw = t => new Q().setFromAxisAngle(new V3(0, 1, 0), t);
    if (kind0 === 'chair') {
      for (const x of [-1, 1]) { add('seat', [x * .083, 0, 0], yaw(0)); add('post', [x * .14, .18, .14], yaw(0)); for (const z of [-1, 1]) add('leg', [x * .14, -.16, z * .135], yaw(0)); }
      for (const y of [.125, .20, .285]) add('slat', [0, y, .14], yaw(0));
    } else if (kind0 === 'barrel') {
      for (let i = 0; i < 9; i++) { const t = i / 9 * Math.PI * 2, at = y => [Math.sin(t) * .165, y, Math.cos(t) * .165]; if (i % 3) add('stave', at(0), yaw(t)); else add('shard', at(i % 2 ? .13 : -.13), yaw(t)); }
      for (const y of [-.2, .2]) add('hoop', [0, y, 0], yaw(0)); for (const x of [-1, 1]) add('lid', [x * .070, .25, 0], yaw(0));
    } else {
    // one whole board and one snapped half per face, then the corner posts
    up.forEach((n, k) => {
      flat.setFromUnitVectors(new V3(0, 1, 0), new V3(...n)); if (k & 1) flat.multiply(new Q().setFromAxisAngle(new V3(0, 1, 0), half));
      const at = (x, z) => new V3(x, 0, z).applyQuaternion(flat).addScaledVector(new V3(...n), .17).toArray();
      add('plank', at(0, -.07), flat.clone()); if (k < 5) add('splinter', at((k % 2 ? 1 : -1) * .07, .07), flat.clone());
    });
    for (const [x, z] of [[-1, -1], [1, 1], [-1, 1]]) add('batten', [x * .15, 0, z * .15], new Q().setFromAxisAngle(new V3(0, 0, 1), half));
    }
    // too many bits lying about: the oldest go first
    const live = this.debris.filter(x => x.down < LINGER); live.slice(0, Math.max(0, live.length - MAX_DEBRIS)).forEach(x => x.down = LINGER + FADE * .8);
  }

  /* ---- step ---- */
  // targets[i] = { pos, quat } where each hand wants to be; head = the player's head
  step(dt, targets, head) {
    this.time += dt; const two = this.holds[0] && this.holds[0].prop === this.holds[1]?.prop;
    const calm = p => { p.vel.copy(p.body.linvel()); p.w.copy(p.body.angvel()); if (p.vel.lengthSq() > 196) p.body.setLinvel(p.vel.setLength(14), true); if (p.w.lengthSq() > 900) p.body.setAngvel(p.w.setLength(30), true); };
    this.props.forEach(calm);
    const aims = this.resist(targets, dt); this.holds.forEach((H, i) => { if (H) this.drive(H, aims[i], targets[i].quat, dt, two ? .35 : 1); });
    this.rip(targets, dt);
    this.props.forEach(p => { calm(p); p.speed = p.vel.length(); (p.was ??= new V3()).copy(p.vel); }); // nothing ever moves faster than a hard throw, however it got squeezed
    if (head) { const y = Math.max(.24, head.y - .34), t = this.torso.translation(), to = { x: head.x, y, z: head.z }; if (Math.hypot(t.x - to.x, t.y - y, t.z - to.z) > .12) this.torso.setTranslation(to, true); this.torso.setNextKinematicTranslation(to); }
    for (const p of this.props) if (p.doll?.parts[0] === p) { p.doll.quiet -= dt; this.stiffen(p.doll, dt); if (p.doll.brain) live(this, p.doll, dt, head); }
    this.world.timestep = dt; this.world.step();

    for (const p of this.props) if (p.letgo !== undefined && this.whole(p)[0] === p) { if (this.isHeld(p)) this.whole(p).forEach(x => x.letgo = undefined); else this.settle(p, targets, dt); }
    const broken = [], tp = this.torso.translation(), inBelly = p => Math.hypot(p.pos.x - tp.x, p.pos.z - tp.z) < .42 && p.pos.y > tp.y - .5 && p.pos.y < tp.y + .5 && p.colliders.some(col => { const r = col.projectPoint(tp, true); return r.isInside || Math.hypot(r.point.x - tp.x, r.point.z - tp.z) < .11 && Math.abs(r.point.y - tp.y) < .24; });
    for (const p of this.props) {
      this.refresh(p); p.touch.length = 0; p.quiet -= dt;
      if (p.free > 0 && (p.free -= dt) <= 0 && !this.isHeld(p)) if (inBelly(p)) p.free = .05; else p.colliders.forEach(col => col.setCollisionGroups(GROUP.prop));
      if (p.body.isSleeping() || p.body.isFixed()) continue; let worst = 0, by = null, spot = null, way = null;
      for (const col of p.colliders) this.world.contactPairsWith(col, o => {
        let J = 0, near = false; const other = this.byCollider.get(o.handle), n = new V3();
        this.world.contactPair(col, o, (m, flipped) => { for (let k = 0; k < m.numContacts(); k++) { J += m.contactImpulse(k); if (m.contactDist(k) < .006) near = true; } if (m.numContacts()) n.copy(m.normal()).multiplyScalar(flipped ? 1 : -1); });
        if (J > worst) { worst = J; by = o; way = n; if (p.doll) this.world.contactPair(col, o, m => { if (m.numSolverContacts()) spot = m.solverContactPoint(0); }); }
        if (near && (this.fixed.has(o.handle) || other && n.y > .5 && !this.isHeld(other) && other.vel.lengthSq() < .5)) p.touch.push(n);
      });
      const dv = Math.max(worst / p.K.mass, a.copy(p.vel).sub(p.was).length()); // round things land softly on any one contact, so look at the jolt as well
      if (dv > (p.doll ? 1 : .5) && p.quiet <= 0 && !(p.doll?.quiet > 0)) { p.quiet = .09; if (p.doll) p.doll.quiet = .12; this.onImpact?.(p, Math.min(1, dv / 5), by && this.fixed.has(by.handle)); }
      if (p.doll && spot && !(other(this, by)?.doll === p.doll)) this.sting(p, spot, Math.min(worst / p.K.mass, a.copy(p.vel).sub(p.was).length() * 1.2), way);
      if (p.K.toughness && (dv > p.K.toughness || p.speed > p.K.smash && dv > 1)) broken.push(p);
    }
    broken.forEach(p => this.shatter(p)); for (const [p, at, power, way] of this.stings?.splice(0) ?? []) this.hurt(p, at, power, way);

    this.holds.forEach((H, i) => {
      if (!H) return; this.anchor(H); H.age += dt; H.contacts = H.prop.touch;
      const far = H.anchor.distanceTo(targets[i].pos); H.strain = far > BREAK_GRIP && H.age > .5 && !H.patient && !this.tearing(...this.holds) ? H.strain + dt : 0; if (H.strain > .12) this.release(i);
    });
    for (const x of this.debris) {
      x.age += dt; x.pos.copy(x.body.translation()); x.q.copy(x.body.rotation());
      if (x.down > 0 || x.pos.y < .10 || x.age > 5) x.down += dt; x.fade = Math.min(1, 1 - (x.down - LINGER) / FADE);
    }
    this.debris = this.debris.filter(x => x.fade > 0 || (this.world.removeRigidBody(x.body), false));
  }
  // snap turns swing whatever is in your hands along with you
  swing(pivot, yaw) {
    qa.setFromAxisAngle(a.set(0, 1, 0), yaw); const done = new Set();
    for (const H of this.holds) if (H) for (const p of this.whole(H.prop)) { if (done.has(p)) continue; done.add(p); p.pos.sub(pivot).applyQuaternion(qa).add(pivot); p.q.premultiply(qa); p.vel.applyQuaternion(qa); p.body.setTranslation(p.pos, true); p.body.setRotation(p.q, true); p.body.setLinvel(p.vel, true); this.refresh(p); }
    this.holds.forEach(H => H && this.anchor(H));
  }
  // where a ray lands, ignoring what is being held
  aim(from, dir, far) {
    const r = this.world.castRayAndGetNormal(new RAPIER.Ray(from, dir), far, true, undefined, g(0xffff, STATIC | PROP));
    return r ? { dist: r.timeOfImpact ?? r.toi, point: new V3().copy(from).addScaledVector(dir, r.timeOfImpact ?? r.toi), normal: new V3().copy(r.normal), prop: this.byCollider?.get(r.collider.handle) } : null;
  }
}
