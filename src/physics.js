// Props you can hold, throw, stack, stand on and break. Pure simulation, no rendering, so it runs in Node for the tests.
import RAPIER from 'rapier';
import { Vector3 as V3, Quaternion as Q, Matrix4 as M4 } from 'three';
import { DOLL, DOLL_AT, HINGE } from './doll.js';
import { createBrain, stance, live, knock, adopt } from './npc.js';
export { DOLL };

const G = 9.8, MAX_PROPS = 24, MAX_DEBRIS = 90, REACH = .10, BREAK_GRIP = .75;
const ARM_FORCE = 320, ARM_TORQUE = 20;             // what one hand can do (N, Nm). This is the whole weight system: heavy things use it all up
const LINGER = 10, FADE = 1.5;                      // seconds debris lies there, then seconds to fade
const box = (hx, hy, hz, x = 0, y = 0, z = 0) => ({ t: 'box', h: [hx, hy, hz], p: [x, y, z] });
export const KINDS = {
  crate: { name: 'Crate', mass: 2, toughness: 4.7, smash: 5.6, bottom: .20, shapes: [box(.20, .20, .20)] },
  chair: { name: 'Chair', mass: 1.2, toughness: 4.9, smash: 5.6, bottom: .305, shapes: [box(.165, .017, .16), ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => box(.017, .145, .017, x * .14, -.16, z * .135)), ...[-1, 1].map(x => box(.017, .165, .015, x * .14, .18, .14)), box(.13, .085, .010, 0, .245, .14)] },
  barrel: { name: 'Barrel', mass: 5, toughness: 5, smash: 5.6, bottom: .27, shapes: [{ t: 'cyl', h: [.185, .27, .185], p: [0, 0, 0] }] },
  shotgun: { name: 'Shotgun', mass: 2.4, bottom: .10, grip: [.034, -.032, .030], shapes: [box(.015, .028, .215, 0, .022, -.325), box(.019, .036, .085, 0, .020, -.025), box(.016, .038, .135, 0, -.012, .195)] },
  gun: { name: 'Spawn gun', grip: [.034, -.032, .030], mass: .6, bottom: .10, shapes: [box(.024, .034, .115, 0, .022, -.055), box(.017, .046, .021, 0, -.045, .032)] },
};
// the shotgun's sliding fore-end: where it sits, and how far back it goes
export const PUMP = { at: new V3(0, .006, -.300), travel: .085 }, MUZZLE = new V3(0, .036, -.545), PORT = new V3(.022, .032, -.03);
export const DEBRIS = { plank: [.18, .010, .055], splinter: [.10, .010, .055], batten: [.18, .018, .018],
  seat: [.082, .017, .16], leg: [.017, .145, .017], post: [.017, .165, .015], slat: [.13, .030, .009],
  stave: [.029, .27, .010], shard: [.029, .13, .010], lid: [.070, .010, .137], hoop: [.180, .016, .180] };
const THIN = 'hoop'; // rings get a flat disc to roll on
KINDS.doll = { name: 'Ragdoll', mass: Math.round(DOLL.parts.reduce((m, p) => m + p.K.mass, 0)), bottom: .47 };
for (const [k, name] of [['stander', 'Still NPC'], ['wanderer', 'Walking NPC']]) KINDS[k] = { name, mass: KINDS.doll.mass, bottom: .240, brain: k === 'wanderer' ? 'wander' : 'stand' }; // the living ones
const CROOKED = .62; // how far a broken bone sets out of line
const MAX_DOLLS = 4;
const g = (member, filter) => (member << 16) | filter, STATIC = 1, PROP = 2, TORSO = 4, HELD = 8, BITS = 16;
const GROUP = { fixed: g(STATIC, 0xffff), prop: g(PROP, 0xffff), held: g(HELD, STATIC | PROP | HELD | BITS), torso: g(TORSO, PROP), bits: g(BITS, STATIC | PROP | HELD) }; // loose bits ignore each other: nobody can tell, and it is far cheaper

export async function createPhysics(statics) { await RAPIER.init(); return new Physics(statics); }

const a = new V3(), b = new V3(), c = new V3(), d = new V3(), qa = new Q(), qb = new Q(), Y1 = new V3(0, 1, 0), other = (P, c) => c && P.byCollider.get(c.handle);
class Physics {
  constructor(statics) {
    this.world = new RAPIER.World({ x: 0, y: -G, z: 0 }); this.world.integrationParameters.numSolverIterations = 4;
    this.props = []; this.debris = []; this.holds = [null, null]; this.id = 0; this.time = 0;
    this.onBreak = this.onImpact = this.onRelease = this.onHurt = this.onStep = null; this.onSpawn = this.onGone = this.onWound = this.onBruise = this.onClaim = this.onDrive = null; this.others = []; this.looks = Math.floor(Math.random() * 7); this.fixed = new Set();
    const fix = (desc) => { const col = this.world.createCollider(desc.setFriction(1).setCollisionGroups(GROUP.fixed)); this.fixed.add(col.handle); return col; };
    fix(new RAPIER.ColliderDesc(new RAPIER.HalfSpace({ x: 0, y: 1, z: 0 })));
    for (const s of statics) fix(RAPIER.ColliderDesc.cuboid(s.h.x, s.h.y, s.h.z).setTranslation(s.c.x, s.c.y, s.c.z).setRotation(qa.setFromAxisAngle(a.set(0, 1, 0), s.yaw)));
    // the player's belly shoves things aside
    this.torso = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -50, 0));
    this.world.createCollider(RAPIER.ColliderDesc.capsule(.13, .10).setCollisionGroups(GROUP.torso).setFriction(.2), this.torso);
  }

  spawn(kind, pos, quat = new Q(), { fixed = false, theirs = false, pose = null, tint = null } = {}) {
    const p = kind === 'doll' || KINDS[kind].brain ? this.makeDoll(pos, quat, KINDS[kind].brain, pose, tint) : this.make(kind, KINDS[kind], pos, quat, fixed);
    if (kind === 'shotgun') p.arm = { ready: true, slide: 0, back: false, z0: 0 };
    if (theirs) return p; if (kind !== 'gun') { this.onSpawn?.(p); const loose = this.things.filter(x => x !== p && !this.isHeld(x)), dolls = loose.filter(x => x.doll); if (p.doll && dolls.length >= MAX_DOLLS) this.remove(dolls[0]); else if (loose.length >= MAX_PROPS) this.remove(loose[0]); }
    return p;
  }
  // everything spawned, a ragdoll counting once
  get things() { return this.props.filter(p => p.kind !== 'gun' && (!p.doll || p.doll.parts[0] === p)); }
  makeDoll(pos, quat, mode, pose, tint) {
    const doll = { id: this.id, parts: [], quiet: 0, low: {}, breaks: [], look: this.looks++, tint };
    for (const d of DOLL.parts) { const p = this.make('doll', d.K, d.c.clone().sub(DOLL_AT).applyQuaternion(quat).add(pos), quat.clone().multiply(d.r0), false); p.doll = doll; p.body.setAngularDamping(1.6); doll.parts.push(p); }
    doll.limits = []; doll.joints = []; const whole = [...doll.parts]; doll.parts.forEach((p, i) => { p.no = i; p.lump = whole; });
    for (const j of DOLL.joints) {
      const A = DOLL.parts[j.a], B = DOLL.parts[j.b], inA = A.r0.clone().invert(), inB = B.r0.clone().invert(), at = [[A, inA], [B, inB]].map(([d, q]) => j.at.clone().sub(d.c).applyQuaternion(q));
      const data = j.hinge ? RAPIER.JointData.revolute(...at, j.hinge.clone().applyQuaternion(inA)) : RAPIER.JointData.spherical(...at); if (j.hinge) { data.limitsEnabled = true; data.limits = [-.05, 2.3]; }
      const link = this.world.createImpulseJoint(data, doll.parts[j.a].body, doll.parts[j.b].body, true); link.setContactsEnabled(false);
      doll.joints.push({ no: doll.joints.length, a: doll.parts[j.a], b: doll.parts[j.b], at, data, link });
      if (j.max) doll.limits.push({ no: doll.joints.length - 1, a: doll.parts[j.a], b: doll.parts[j.b], max: j.max, rest: inB.clone().multiply(A.r0) });
    }
    doll.jaw = { no: -2, doll, a: doll.parts[1], at: HINGE.clone().sub(DOLL.parts[1].c), state: 'in', pa: new V3(), open: 0, roll: 0, vo: 0, vr: 0, turn: new Q(), slip: new V3(), way: Math.random() < .5 ? -1 : 1, front: 9 };
    if (mode) { const f = new V3(0, 0, -1).applyQuaternion(quat); doll.brain = createBrain(mode, pos, Math.atan2(-f.x, -f.z)); stance(doll.brain).forEach((w, i) => { const p = doll.parts[i]; p.body.setTranslation(w.pos, true); p.body.setRotation(w.q, true); this.refresh(p); }); }
    pose?.forEach((w, i) => { const p = doll.parts[i]; p.body.setTranslation(w.pos, true); p.body.setRotation(w.q, true); if (w.vel) p.body.setLinvel(w.vel, true); this.refresh(p); }); // somebody fell over just as they were
    return doll.parts[0];
  }
  ray(from, dir) { return new RAPIER.Ray(from, dir); }
  /* ---- breaking bones ----
     A limb that is hit hard enough, or bent across your hands like a stick, breaks in the middle. Its lower half becomes a
     part of its own that keeps the same frame, so everything fixed to the limb stays where it was. `out` is where the bone comes through. */
  crack(p, out) {
    const doll = p.doll, no = p.no; if (!doll || p.dead || ![2, 3, 5, 6].includes(no) || doll.low[no]) return false; const [r, H] = p.K.shapes[0].h, part = s => ({ ...p.K, mass: p.K.mass / 2, shapes: [{ t: 'cyl', round: true, h: [r, H / 2 + .006, r], p: [0, s * H / 2, 0] }] }), group = p.colliders[0].collisionGroups(), up = part(-1), down = part(1);
    this.fit(p, up); const low = this.make('doll', down, p.pos, p.q, false); Object.assign(low, { doll, no, lump: p.lump, free: p.free, letgo: p.letgo, half: true }); low.body.setAngularDamping(5); low.body.setLinvel(p.vel, true); low.body.setAngvel(p.w, true); p.lump.push(low); doll.parts.push(low); doll.low[no] = low; for (const x of [p, low]) x.colliders.forEach(c => c.setCollisionGroups(group));
    for (const j of doll.joints) if (j.a === p) { j.a = low; this.world.removeImpulseJoint(j.link, true); j.link = this.world.createImpulseJoint(j.data, j.a.body, j.b.body, true); j.link.setContactsEnabled(false); } for (const l of doll.limits) if (l.a === p) l.a = low;
    for (const h of this.holds) if (h?.prop === p && h.la.y > 0) h.prop = low; const o = (out ? out.clone() : new V3(Math.random() - .5, .3, Math.random() - .5)).applyQuaternion(p.q.clone().invert()); o.y = 0; if (o.lengthSq() < 1e-6) o.set(1, 0, 0); o.normalize();
    // it sets crooked and stays that way: no swinging about like a rope
    const mid = new V3(), kink = new Q().setFromUnitVectors(Y1, o.clone().multiplyScalar(-Math.sin(CROOKED)).add(new V3(0, Math.cos(CROOKED), 0))), link = this.world.createImpulseJoint(RAPIER.JointData.fixed(mid, kink, mid, new Q()), p.body, low.body, true); link.setContactsEnabled(false); low.body.setRotation(low.q.copy(p.q).multiply(kink), true); this.refresh(low); for (const h of this.holds) if (h?.prop === low) { h.la.applyQuaternion(kink.clone().invert()); h.rel.multiply(kink); h.hq.copy(h.rel).invert(); }
    const br = { no: 90 + no, limb: no, doll, a: p, b: low, at: mid, link, state: 'broken', out: o, pa: new V3() }; doll.breaks.push(br); if (doll.brain) knock(doll.brain, 9); if (p.remote) this.setRemote(p, true, p.theirs); this.onWound?.('break', doll, br); this.gore('break', doll, br); return true;
  }
  // a knock: bruises, and cuts or breaks if it is bad enough. power 0..1+
  hurt(p, at, power, push) {
    if (!p.doll || p.dead || power < .10 || (p.sore ?? -1) > this.time) return; p.sore = this.time + .16; this.onHurt?.(p, at, Math.min(1.2, power)); this.onBruise?.(p, at, Math.min(1.2, power)); const b = p.doll.brain; if (b && power > .30) knock(b, .7 + power * 1.6); if (p.no === 1 && power > .62 && p.doll.jaw.state === 'in') { const l = d.copy(at).sub(p.pos).applyQuaternion(qa.copy(p.q).invert()); if (l.y < -.035 && l.z < -.02) this.unjaw(p.doll); } if (power > .98) this.crack(p, push);
  }
  // a hard blow to the chin breaks the jaw: then it hangs open. `front` is how far its edge has split
  unjaw(doll) { const j = doll.jaw; if (j.state !== 'in') return; j.state = 'broken'; j.front = -.046; j.vo = -9; j.vr = j.way * 4; if (doll.brain) knock(doll.brain, 9); this.onWound?.('jawbreak', doll, j); this.gore('jawbreak', doll, j); }
  loll(j, dt) { // hangs from its hinge, always wanting to point down
    const g = a.set(0, -1, 0).applyQuaternion(qa.copy(j.a.q).invert()), to = -.50 + Math.max(-.16, Math.min(.16, g.z * -.16)), lim = .24 + .76 * Math.min(1, Math.max(0, (j.front + .06) / .075)), tr = j.way * .17 + g.x * .12;
    j.vo += ((Math.max(-lim, to) - j.open) * 130 - j.vo * 10) * dt; j.vr += ((tr - j.roll) * 130 - j.vr * 10) * dt; j.open = Math.max(-1.0, Math.min(.02, j.open + j.vo * dt)); j.roll = Math.max(-.45, Math.min(.45, j.roll + j.vr * dt)); j.turn.setFromAxisAngle(a.set(1, 0, 0), j.open).multiply(qa.setFromAxisAngle(a.set(0, 0, 1), j.roll)); j.slip.set(j.way * .005, -.007, -.002).multiplyScalar(Math.min(1, -j.open * 3));
  }
  // ball joints only bend so far: past that the two parts are turned back towards each other
  stiffen(doll, dt) {
    for (const { no, a: A, b: B, max, rest } of doll.limits) {
      if (doll.brain?.life > .5 && no % 3 === 0 && no > 0 || A.body.isSleeping() && B.body.isSleeping()) continue; const e = B.q.clone().multiply(rest).multiply(qa.copy(A.q).invert()); if (e.w < 0) e.set(-e.x, -e.y, -e.z, -e.w);
      const s = Math.hypot(e.x, e.y, e.z), over = 2 * Math.atan2(s, e.w) - max; if (over <= 0) continue; const n = new V3(e.x, e.y, e.z).divideScalar(s);
      const now = B.w.dot(n) - A.w.dot(n), want = -Math.min(8, over * .25 / dt), dw = want - now; if (dw >= 0) continue; const ia = A.I.x + A.I.y + A.I.z, ib = B.I.x + B.I.y + B.I.z;
      B.body.setAngvel(B.w.addScaledVector(n, dw * ia / (ia + ib)), true); A.body.setAngvel(A.w.addScaledVector(n, -dw * ib / (ia + ib)), true);
    }
  }
  // Both hands on one body: they only get as far apart as it lets them, and nothing ever comes off. Without this the
  // hands and the body take turns overpowering each other, and your hands shake.
  resist(targets, dt) {
    const raw = [targets[0].pos, targets[1].pos], at = this.resisted(targets, dt); this.shift ??= [new V3(), new V3()];
    return at.map((p, i) => { const s = this.shift[i]; if (this.gap) { s.copy(p).sub(raw[i]); return p; } if (!this.holds[i]) { s.set(0, 0, 0); return p; } s.multiplyScalar(Math.exp(-7 * dt)); return s.lengthSq() < 1e-7 ? p : p.clone().add(s); }); // when the other hand lets go, this one eases back instead of leaping
  }
  resisted(targets, dt) {
    const [H, K] = this.holds, [p, q] = [targets[0].pos, targets[1].pos]; if (!H || !K || !H.prop.doll || H.prop === K.prop && H.prop.no || H.prop.lump !== K.prop.lump) { this.gap = null; return [p, q]; }
    const want = p.distanceTo(q), have = H.anchor.distanceTo(K.anchor); if (want < 1e-3) return [p, q]; this.gap ??= { have, sep: Math.min(want, have) }; const g = this.gap; g.have += (have - g.have) * Math.min(1, dt * 22);
    g.sep = want < g.sep ? want : Math.min(want, g.sep + dt * (H.prop === K.prop ? .34 : 3), g.have + .022); const m = p.clone().add(q).multiplyScalar(.5), h = p.clone().sub(q).multiplyScalar(g.sep / want / 2); return [m.clone().add(h), m.sub(h)];
  }
  // two hands on one arm, bending it where it has no joint
  bend(targets, dt) {
    const [H, K] = this.holds; this.pull = 0; if (!H || !K || H.prop !== K.prop || !H.prop.doll) return false;
    const arm = p => p.no > 4 ? 2 : p.no > 1 ? 1 : 0, A = arm(H.prop); if (!A || A !== arm(K.prop)) { this.bent = 0; return false; }
    const want = [H, K].map((h, i) => Y1.clone().applyQuaternion(h.rel).applyQuaternion(targets[i].quat)), p = H.prop, e = want[0].angleTo(want[1]);
    if (p.no % 3 === 1 || p.doll.low[p.no]) { this.bent = 0; return false; } this.bent = e > .80 ? (this.bent ?? 0) + dt : 0; if (e > .35) this.pull = Math.max(this.pull, Math.min(1, e)); if (this.bent < .10) return false;
    const bow = want[0].clone().sub(want[1]).multiplyScalar(H.la.y < K.la.y ? 1 : -1); this.bent = 0; return this.crack(p, bow.lengthSq() > .01 ? bow : null);
  }
  /* ---- other players' things ----
     Everything loose belongs to whoever touched it last, and only they work out how it moves. For the rest of us it is a
     solid thing that goes where we are told (sync.js). `theirs` is on while they have it in their hands. */
  setRemote(p, on, theirs = false) {
    for (const x of p.doll ? p.doll.parts : [p]) { if (x.dead) continue; x.theirs = on && theirs; x.free = 0; x.letgo = undefined; x.colliders.forEach(c => c.setCollisionGroups(x.theirs ? GROUP.held : GROUP.prop)); if (!!x.remote === on) continue; x.remote = on;
      if (on) x.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true); else { const v = x.vel.clampLength(0, 14), w = x.w.clampLength(0, 30); x.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true); x.body.setLinvel(v, true); x.body.setAngvel(w, true); } }
  }
  adopt(p, up) { if (p.doll?.brain) adopt(p.doll.brain, p.doll.parts, up); }
  // move one of their parts along. Far jumps are made at once, so nothing in between gets swept away
  carry(x, pos, q) { if (x.pos.distanceToSquared(pos) > 1) { x.body.setTranslation(pos, true); x.body.setRotation(q, true); } x.body.setNextKinematicTranslation(pos); x.body.setNextKinematicRotation(q); }
  gore(what, doll, j) { j.pa.copy(j.at).applyQuaternion(j.a.q).add(j.a.pos); this.onGore?.(what, doll, j); }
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
    if (p.dead) return; if (p.kind !== 'gun' && !p.doll?.gone) this.onGone?.(p); if (p.doll && !p.doll.gone) { p.doll.gone = true; p.doll.parts.forEach(x => this.remove(x)); return; }
    this.holds.forEach((h, i) => { if (h?.prop === p) this.release(i); });
    p.dead = true; p.colliders.forEach(col => this.byCollider.delete(col.handle)); this.world.removeRigidBody(p.body); this.props.splice(this.props.indexOf(p), 1);
  }
  clear(which = () => true) { for (const p of [...this.props]) if (p.kind !== 'gun' && !this.isHeld(p) && which(p)) this.remove(p); }
  reset() { this.release(0); this.release(1); for (const p of [...this.props]) this.remove(p); for (const x of this.debris) this.world.removeRigidBody(x.body); this.debris.length = 0; }
  isHeld(p) { return p.theirs || this.holds.some(h => h && (h.prop === p || p.doll && h.prop.lump === p.lump)); }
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
      for (const col of p.colliders) { const r = col.projectPoint(palm, true); if (!r) continue; const dist = r.isInside ? 0 : a.copy(r.point).distanceTo(palm), s = dist - (p.K.grip ? .04 : p === keen ? .06 : p.doll && p.no < 2 ? .045 : 0); /* an arm hangs in front of the chest's side: the chest wins when it is just as close at hand */ if (dist < reach && (!best || s < best.s)) best = { prop: p, dist, s, point: new V3().copy(r.point) }; }
    }
    return best;
  }
  grab(i, palm, quat, { found, patient = false } = {}) {
    const o0 = this.holds[1 - i]?.prop; found ??= this.nearest(palm, REACH, o0?.doll && o0.no === 0 ? o0 : null); /* one hand on the chest: the other one most likely wants its far side */ if (this.holds[i] || !found) return null; const p = found.prop; if (p.remote) this.onClaim?.(p); const H = { prop: p, side: i, la: new V3(), rel: new Q(), hq: new Q(), anchor: new V3(), strain: 0, age: 0, loaded: false, slack: 0, jam: new V3(), patient, contacts: [] };
    const o = this.holds[1 - i]; let main = !!p.K.grip; if (p.arm && a.copy(palm).sub(p.pos).applyQuaternion(qa.copy(p.q).invert()).z < -.14) main = false; // a hand on the fore-end works the pump
    if (main) { // always sits in the hand the right way round
      H.main = true; if (o?.prop === p && (o.main || !p.arm)) this.release(1 - i);
      if (p.body.isFixed()) p.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
      H.la.set((i ? -1 : 1) * p.K.grip[0], p.K.grip[1], p.K.grip[2]);
    } else {
      const inv = qa.copy(p.q).invert(), out = b.copy(palm).sub(found.point); if (found.dist > 1e-4) H.la.copy(found.point).addScaledVector(out.normalize(), Math.min(.022, found.dist)); else H.la.copy(palm);
      H.la.sub(p.pos).applyQuaternion(inv); H.rel.copy(quat).invert().multiply(p.q);
    }
    H.hq.copy(H.rel).invert(); this.anchor(H); this.holds[i] = H; for (const x of this.whole(p)) x.colliders.forEach(col => col.setCollisionGroups(GROUP.held)); p.body.wakeUp(); return H;
  }
  anchor(H) { return H.anchor.copy(H.la).applyQuaternion(H.prop.q).add(H.prop.pos); }
  release(i) { const H = this.holds[i]; if (!H) return; this.holds[i] = null; if (!this.isHeld(H.prop)) for (const x of this.whole(H.prop)) { x.free = .35; x.letgo = .15; } this.onRelease?.(H, i); return H.prop; }
  // just let go of: hands pass through it until they are clear, so opening your fingers never bats it away
  settle(p, targets, dt) {
    if (p.letgo > 0) p.letgo -= dt; const parts = this.whole(p), gap = (at, x) => Math.min(...x.colliders.map(col => { const r = col.projectPoint(at, true); return r.isInside ? 0 : a.copy(r.point).distanceTo(at); }));
    if (p.letgo <= 0 && !targets.some(t => t.pos && parts.some(x => x.pos.distanceToSquared(t.pos) < 1 && gap(t.pos, x) < .10))) parts.forEach(x => x.letgo = undefined);
  }
  // what the hand looks like while it holds something: it follows the object, not the controller
  handQuat(i, out) { const H = this.holds[i]; return out.copy(H.prop.q).multiply(H.hq); }

  /* ---- the shotgun ----
     One hand on the grip, the other on the fore-end: the two together aim it, and once it has been fired the fore-end slides
     back and forth with that hand. It only counts when it goes all the way back and all the way home again. */
  pumping(targets) {
    const [H, K] = this.holds; for (const h of this.holds) if (h) h.fore = false; for (const p of this.props) if (p.arm && !p.remote && !(H?.prop === p && K?.prop === p)) this.slide(p, p.arm.back ? 1 : 0);
    if (!H || !K || H.prop !== K.prop || !H.prop.arm || !H.main === !K.main) return null; const i = H.main ? 0 : 1, main = this.holds[i], fore = this.holds[1 - i], p = main.prop, A = p.arm, T = targets[i], F = targets[1 - i]; fore.fore = true;
    const local = PUMP.at.clone().setY(PUMP.at.y - .02).sub(main.la), way = F.pos.clone().sub(T.pos), up = Y1.clone().applyQuaternion(T.quat); if (way.length() < .08) way.set(0, 0, -1).applyQuaternion(p.q);
    const frame = (f, u) => { const z = f.clone().normalize().negate(), x = u.clone().cross(z).normalize(); return new Q().setFromRotationMatrix(new M4().makeBasis(x, z.clone().cross(x), z)); }, quat = frame(way, up).multiply(frame(local, Y1).invert());
    const z = way.length(); if (A.ready || fore.age < .02) A.z0 = z; else A.z0 = Math.max(A.z0, z); this.slide(p, A.ready ? 0 : Math.min(1, Math.max(0, (A.z0 - z) / PUMP.travel))); // locked until it has been fired
    fore.la.copy(PUMP.at); fore.la.y -= .02; fore.la.z += A.slide * PUMP.travel; fore.rel.copy(F.quat).invert().multiply(p.q); fore.hq.copy(fore.rel).invert(); return { main, fore, quat };
  }
  slide(p, k) { const A = p.arm; A.slide = k; if (A.ready) return; if (!A.back && k > .92) { A.back = true; this.onRack?.(p, false); } else if (A.back && k < .10) { A.back = false; A.ready = true; this.onRack?.(p, true); } }
  // where a pellet goes: { point, normal, dist, prop }, or null. It passes whoever fired it
  pellet(from, dir, far) {
    const own = this.holds.map(h => h?.prop), r = this.world.castRayAndGetNormal(new RAPIER.Ray(from, dir), far, true, undefined, undefined, undefined, undefined, c => { const p = this.byCollider?.get(c.handle); return p ? !own.some(o => o && (o === p || o.lump && o.lump === p.lump)) && p.kind !== 'gun' : this.fixed.has(c.handle); });
    if (!r) return null; const dist = r.timeOfImpact ?? r.toi; return { dist, point: new V3().copy(from).addScaledVector(dir, dist), normal: new V3().copy(r.normal), prop: this.byCollider?.get(r.collider.handle) ?? null };
  }
  // n pellets went into it here
  blast(p, at, dir, n) {
    if (p.dead) return; if (p.remote && !p.theirs) this.onClaim?.(p); if (p.K.toughness && n > 1) { if (!p.theirs) this.shatter(p, dir.clone().multiplyScalar(12)); return; }
    if (p.doll) { const b = p.doll.brain, was = p.no; if (b) { knock(b, 3); if (was < 2 && n > 2) b.out = true; } if (n > 2) { if (was === 1) this.unjaw(p.doll); else this.crack(p, dir.clone().negate()); } }
    if (!p.remote && !p.body.isFixed()) p.body.applyImpulseAtPoint(dir.clone().multiplyScalar(n * (p.doll ? .42 : .8)).add(a.set(0, n * .08, 0)), at, true);
  }
  // change in velocity at a point per unit impulse along n
  give(p, at, n) {
    const r = c.copy(p.com).applyQuaternion(p.q).add(p.pos).negate().add(at), t = d.copy(r).cross(n), f = qb.copy(p.q).multiply(p.If);
    t.applyQuaternion(f.invert()); t.set(t.x / p.I.x, t.y / p.I.y, t.z / p.I.z).applyQuaternion(f.invert()); return 1 / p.K.mass + t.cross(r).dot(n);
  }
  drive(H, target, quat, dt, share) {
    const p = H.prop, body = p.body, limp = !!p.doll && !!this.gap; this.anchor(H); const e = new V3().copy(target).sub(H.anchor), k = (limp ? .34 : .55) / dt;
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
    const l = gap.length(); if (p.dead || l < 1e-5 || this.isHeld(p)) return; const n = b.copy(gap).divideScalar(l).clone(), dv = Math.min(l * 14, 2) - this.velocityAt(p, at, new V3()).dot(n); if (dv <= 0) return; if (p.remote) this.onClaim?.(p);
    p.body.applyImpulseAtPoint(n.clone().multiplyScalar(Math.min(l * 900 * dt, ARM_FORCE * .8 * dt, dv * .5 / this.give(p, at, n))), at, true);
  }
  hit(p, at, vel) {
    if (p.dead) return 0; if (p.theirs) return 0; if (p.remote) this.onClaim?.(p);
    const v = b.copy(vel).clampLength(0, 9).sub(this.velocityAt(p, at, d)), s = v.length(); if (s < .4 || p.body.isFixed()) return s;
    if (p.K.toughness && s > p.K.toughness + .6) { this.shatter(p, vel); return s; } if (p.doll) this.hurt(p, new V3().copy(at), (s - 1.2) / 4.5, new V3().copy(vel)); if (p.dead) return s;
    p.body.applyImpulseAtPoint(b.copy(vel).clampLength(0, 9).sub(this.velocityAt(p, at, d)).multiplyScalar(p.K.mass * (p.doll ? .6 : .34)), at, true); return s;
  }

  // hurt by hitting something, or being hit by it (dealt with after the step, since breaking a bone changes the bodies)
  sting(p, at, dv, way) { const power = (dv - 3.2) / 6; if (power > .10) (this.stings ??= []).push([p, new V3().copy(at), power, way]); }
  /* ---- breaking ---- */
  shatter(p, push = a.set(0, 0, 0)) {
    if (p.dead) return; this.smashing = true; const { pos, q, vel, w } = p, P = pos.clone(), R = q.clone(), v = vel.clone().multiplyScalar(.45).addScaledVector(push, .18).clampLength(0, 5), W = w.clone().multiplyScalar(.4); this.remove(p); this.smashing = false; this.onBreak?.(P, v, p.kind);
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
    const calm = p => { p.vel.copy(p.body.linvel()); p.w.copy(p.body.angvel()); if (p.remote) return; if (p.vel.lengthSq() > 196) p.body.setLinvel(p.vel.setLength(14), true); if (p.w.lengthSq() > 900) p.body.setAngvel(p.w.setLength(30), true); };
    this.props.forEach(calm);
    const aims = this.resist(targets, dt), pump = this.pumping(targets); this.holds.forEach((H, i) => { if (H && H !== pump?.fore) this.drive(H, aims[i], H === pump?.main ? pump.quat : targets[i].quat, dt, two && !pump ? .35 : 1); });
    this.bend(targets, dt);
    this.props.forEach(p => { calm(p); p.speed = p.vel.length(); (p.was ??= new V3()).copy(p.vel); }); // nothing ever moves faster than a hard throw, however it got squeezed
    if (head) { const y = Math.max(.24, head.y - .34), t = this.torso.translation(), to = { x: head.x, y, z: head.z }; if (Math.hypot(t.x - to.x, t.y - y, t.z - to.z) > .12) this.torso.setTranslation(to, true); this.torso.setNextKinematicTranslation(to); }
    for (const p of this.props) if (p.doll?.parts[0] === p) { p.doll.quiet -= dt; if (!p.remote) this.stiffen(p.doll, dt); if (p.doll.jaw.state === 'broken') this.loll(p.doll.jaw, dt); if (p.doll.brain && !p.remote) live(this, p.doll, dt, this.closest(p.pos, head)); }
    this.onDrive?.(dt);
    this.world.timestep = dt; this.world.step();

    for (const p of this.props) if (p.letgo !== undefined && this.whole(p)[0] === p) { if (this.isHeld(p)) this.whole(p).forEach(x => x.letgo = undefined); else this.settle(p, targets, dt); }
    const claims = new Set(), broken = [], tp = this.torso.translation(), inBelly = p => Math.hypot(p.pos.x - tp.x, p.pos.z - tp.z) < .42 && p.pos.y > tp.y - .5 && p.pos.y < tp.y + .5 && p.colliders.some(col => { const r = col.projectPoint(tp, true); return r.isInside || Math.hypot(r.point.x - tp.x, r.point.z - tp.z) < .11 && Math.abs(r.point.y - tp.y) < .24; });
    for (const p of this.props) {
      this.refresh(p); p.touch.length = 0; p.quiet -= dt;
      if (p.free > 0 && (p.free -= dt) <= 0 && !this.isHeld(p)) if (inBelly(p)) p.free = .05; else p.colliders.forEach(col => col.setCollisionGroups(GROUP.prop));
      if (p.remote) { if (head && !p.theirs && inBelly(p)) { claims.add(p); if (p.vel.lengthSq() > 9) this.onStruck?.(p, p.vel.clone()); } continue; } // walked into it
      if (p.body.isSleeping() || p.body.isFixed()) continue; const shoves = p.kind !== 'gun' && (p.speed > .25 || this.isHeld(p)); let worst = 0, by = null, spot = null, way = null;
      for (const col of p.colliders) this.world.contactPairsWith(col, o => {
        let J = 0, near = false; const other = this.byCollider.get(o.handle), n = new V3(); let hits = false;
        this.world.contactPair(col, o, (m, flipped) => { for (let k = 0; k < m.numContacts(); k++) { J += m.contactImpulse(k); if (m.contactDist(k) < .006) near = true; hits = true; } if (m.numContacts()) n.copy(m.normal()).multiplyScalar(flipped ? 1 : -1); });
        if (hits && shoves && other?.remote && !other.theirs && other.vel.lengthSq() < p.vel.lengthSq() + .01) claims.add(other); // what my things knock into is mine too
        if (J > worst) { worst = J; by = o; way = n; if (p.doll) this.world.contactPair(col, o, m => { if (m.numSolverContacts()) spot = m.solverContactPoint(0); }); }
        if (near && (this.fixed.has(o.handle) || other && n.y > .5 && !this.isHeld(other) && other.vel.lengthSq() < .5)) p.touch.push(n);
      });
      const dv = Math.max(worst / p.K.mass, a.copy(p.vel).sub(p.was).length()); // round things land softly on any one contact, so look at the jolt as well
      if (dv > (p.doll ? 1 : .5) && p.quiet <= 0 && !(p.doll?.quiet > 0)) { p.quiet = .09; if (p.doll) p.doll.quiet = .12; this.onImpact?.(p, Math.min(1, dv / 5), by && this.fixed.has(by.handle)); }
      if (p.doll && spot && !(other(this, by)?.doll === p.doll)) this.sting(p, spot, Math.min(worst / p.K.mass, a.copy(p.vel).sub(p.was).length() * 1.2), way);
      if (p.K.toughness && (dv > p.K.toughness || p.speed > p.K.smash && dv > 1)) broken.push(p);
    }
    for (const p of claims) this.onClaim?.(p, true); broken.forEach(p => this.shatter(p)); for (const [p, at, power, way] of this.stings?.splice(0) ?? []) this.hurt(p, at, power, way);

    this.holds.forEach((H, i) => {
      if (!H) return; this.anchor(H); H.age += dt; H.contacts = H.prop.touch;
      const far = H.anchor.distanceTo(targets[i].pos); H.strain = far > BREAK_GRIP && H.age > .5 && !H.patient ? H.strain + dt : 0; if (H.strain > .12) this.release(i);
    });
    for (const x of this.debris) {
      x.age += dt; x.pos.copy(x.body.translation()); x.q.copy(x.body.rotation());
      if (x.down > 0 || x.pos.y < .10 || x.age > 5) x.down += dt; x.fade = Math.min(1, 1 - (x.down - LINGER) / FADE);
    }
    this.debris = this.debris.filter(x => x.fade > 0 || (this.world.removeRigidBody(x.body), false));
  }
  // of all the players' heads, the nearest
  closest(pos, head) { let best = head, d = head ? pos.distanceToSquared(head) : 1e9; for (const h of this.others) { const e = pos.distanceToSquared(h); if (e < d) { d = e; best = h; } } return best; }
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
