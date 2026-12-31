// The guns and ragdolls you can hold, throw and shoot. Pure simulation, no rendering, so it runs in Node for the tests.
import RAPIER from 'rapier';
import { Vector3 as V3, Quaternion as Q, Matrix4 as M4 } from 'three';
import { DOLL, DOLL_AT, CUT, ELBOW, limbShape } from './doll.js';
import { ground } from './ground.js';
export { DOLL };

const G = 9.8, MAX_PROPS = 24, REACH = .10, BREAK_GRIP = .75;
const ARM_FORCE = 320, ARM_TORQUE = 20;             // what one hand can do (N, Nm) with a body. Guns weigh nothing in your hands: they are part of the hand (see `guide`)
const box = (hx, hy, hz, x = 0, y = 0, z = 0) => ({ t: 'box', h: [hx, hy, hz], p: [x, y, z] });
export const KINDS = {
  // `arm`: where the shot and the empty case come out, how many pellets and how wide, the least time between shots (ms),
  // how hard it pushes what it hits, and the kick. `probe`: the points of a held gun that rest on the ground and on trees [x, y, z, radius]
  shotgun: { name: 'Shotgun', mass: 3.2, bottom: .14, grip: [.034, -.012, .094], tilt: .72, shapes: [box(.015, .028, .215, 0, .022, -.325), box(.019, .036, .085, 0, .020, -.025), box(.017, .030, .040, 0, -.018, .102), box(.018, .044, .105, 0, -.036, .240)],
    arm: { muzzle: new V3(0, .036, -.546), port: new V3(.022, .033, -.038), pellets: 9, spread: .055, gap: 300, push: .42, kick: 1, back: 1.7 },
    probe: [[0, .036, -.535, .014], [0, .024, -.42, .018], [0, .004, -.28, .022], [0, .010, -.10, .022], [0, -.040, .10, .012], [0, -.012, .335, .020], [0, -.066, .330, .016]] },
  pistol: { name: 'Pistol', mass: 1.1, bottom: .10, grip: [.034, -.040, .036], shapes: [box(.012, .015, .095, 0, .027, -.048), box(.011, .008, .070, 0, .007, -.020), box(.015, .042, .024, 0, -.046, .038)],
    arm: { auto: true, muzzle: new V3(0, .028, -.147), port: new V3(.012, .034, -.036), pellets: 1, spread: .004, gap: 110, push: 1.5, kick: .55, back: .45 }, probe: [[0, .028, -.135, .013], [0, .030, .040, .013], [0, -.076, .040, .014]] },
  gun: { name: 'Spawn gun', grip: [.034, -.032, .030], mass: .6, bottom: .10, shapes: [box(.024, .034, .115, 0, .022, -.055), box(.017, .046, .021, 0, -.045, .032)], probe: [[0, .022, -.150, .022], [0, .026, .044, .024], [0, -.076, .034, .016]] },
};
// the shotgun's sliding fore-end: where it sits, and how far back it goes
export const PUMP = { at: new V3(0, .006, -.300), travel: .085 }; export const SLIDE = .046; // how far the pistol's slide comes back
KINDS.doll = { name: 'Ragdoll', mass: Math.round(DOLL.parts.reduce((m, p) => m + p.K.mass, 0)), bottom: .47 };
KINDS.limb = { name: 'Arm', ...limbShape(.2), mass: .8 }; KINDS.rope = { name: 'Rope', mass: .6, bottom: .02, soft: true, note: '2.4 m', shapes: [{ t: 'cyl', round: true, h: [.03, .03, .03], p: [0, 0, 0] }] }; // how a rope moves is in rope.js
const MAX_DOLLS = 4;
const g = (member, filter) => (member << 16) | filter, STATIC = 1, PROP = 2, TORSO = 4, HELD = 8;
const GROUP = { fixed: g(STATIC, 0xffff), prop: g(PROP, 0xffff), held: g(HELD, STATIC | PROP | HELD), none: 0, torso: g(TORSO, PROP) };

// the same land and the same trees and rocks that src/forest.js describes, as Rapier shapes
const landShape = m => { const n = Math.sqrt(m.H.length), h = new Float32Array(m.H.length); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) h[i * n + j] = m.H[j * n + i]; return RAPIER.ColliderDesc.heightfield(n - 1, n - 1, h, { x: m.size, y: 1, z: m.size }); };
// how far a point is from a tree's or a rock's surface, near enough
const gapTo = (s, p) => { const x = p.x - s.c.x, y = p.y - s.c.y, z = p.z - s.c.z; if (s.t !== 'cone') return Math.hypot(x, y, z) - s.R; const l = Math.max(-s.len / 2, Math.min(s.len / 2, x * s.d.x + y * s.d.y + z * s.d.z)); return Math.hypot(x - s.d.x * l, y - s.d.y * l, z - s.d.z * l) - Math.max(s.ra, s.rb); };
// whether a straight shot could touch it
const meets = (s, o, d, far) => {
  const x = o.x - s.c.x, y = o.y - s.c.y, z = o.z - s.c.z, near = l => Math.max(0, Math.min(far, l)), od = x * d.x + y * d.y + z * d.z; if (s.t !== 'cone') { const l = near(-od); return Math.hypot(x + d.x * l, y + d.y * l, z + d.z * l) < s.R; }
  const k = d.x * s.d.x + d.y * s.d.y + d.z * s.d.z, oa = x * s.d.x + y * s.d.y + z * s.d.z, h = s.len / 2, u = Math.max(-h, Math.min(h, (oa - od * k) / Math.max(1e-6, 1 - k * k))), l = near(u * k - od), v = Math.max(-h, Math.min(h, oa + l * k));
  return Math.hypot(x + d.x * l - s.d.x * v, y + d.y * l - s.d.y * v, z + d.z * l - s.d.z * v) < Math.max(s.ra, s.rb) + .02;
};
const solidShape = s => s.t === 'cone' ? RAPIER.ColliderDesc.cylinder(s.len / 2, (s.ra + s.rb) / 2).setTranslation(s.c.x, s.c.y, s.c.z).setRotation(qa.setFromUnitVectors(Y1, s.d)) : RAPIER.ColliderDesc.convexHull(s.hull.map(x => x * s.s)).setTranslation(s.c.x, s.c.y, s.c.z).setRotation(s.q);
export async function createPhysics(statics) { await RAPIER.init(); return new Physics(statics); }

const a = new V3(), b = new V3(), c = new V3(), d = new V3(), qa = new Q(), qb = new Q(), Y1 = new V3(0, 1, 0), other = (P, c) => c && P.byCollider.get(c.handle);
class Physics {
  constructor(statics) {
    this.world = new RAPIER.World({ x: 0, y: -G, z: 0 }); this.world.integrationParameters.numSolverIterations = 4;
    this.props = []; this.holds = [null, null]; this.id = 0; this.time = 0;
    this.onImpact = this.onRelease = this.onHurt = null; this.onSpawn = this.onGone = this.onSever = this.onBruise = this.onClaim = this.onDrive = null; this.looks = Math.floor(Math.random() * 7); this.fixed = new Set();
    const fix = (desc) => { const col = this.world.createCollider(desc.setFriction(1).setCollisionGroups(GROUP.fixed)); this.fixed.add(col.handle); return col; };
    this.fix = fix; this.built = new Set(); this.cells = new Map(); fix(ground.map ? landShape(ground.map) : new RAPIER.ColliderDesc(new RAPIER.HalfSpace({ x: 0, y: 1, z: 0 })));
    for (const s of statics) fix(RAPIER.ColliderDesc.cuboid(s.h.x, s.h.y, s.h.z).setTranslation(s.c.x, s.c.y, s.c.z).setRotation(qa.setFromAxisAngle(a.set(0, 1, 0), s.yaw)));
    // the player's belly shoves things aside
    this.torso = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -50, 0));
    this.world.createCollider(RAPIER.ColliderDesc.capsule(.13, .10).setCollisionGroups(GROUP.torso).setFriction(.2), this.torso);
  }

  spawn(kind, pos, quat = new Q(), { fixed = false, theirs = false, pose = null, tint = null, off = null, limb = null } = {}) {
    const p = kind === 'doll' ? this.makeDoll(pos, quat, pose, tint) : this.make(kind, limb ? limbShape(limb.t) : KINDS[kind], pos, quat, fixed || !!KINDS[kind].soft); if (p.K.soft) this.regroup(p); if (limb) p.limb = limb; off?.forEach((t, i) => t < 5 && this.sever(p.doll, i, t));
    if (KINDS[kind]?.arm) p.arm = { ready: true, slide: 0, back: false, z0: 0, wait: 0 };
    if (theirs) return p; if (kind !== 'gun') { this.onSpawn?.(p); const loose = this.things.filter(x => x !== p && !this.isHeld(x)), dolls = loose.filter(x => x.doll); if (p.doll && dolls.length >= MAX_DOLLS) this.remove(dolls[0]); else if (loose.length >= MAX_PROPS) this.remove(loose[0]); }
    return p;
  }
  // everything spawned, a ragdoll counting once
  get things() { return this.props.filter(p => p.kind !== 'gun' && (!p.doll || p.doll.parts[0] === p)); }
  makeDoll(pos, quat, pose, tint) {
    const doll = { id: this.id, parts: [], quiet: 0, off: [9, 9], torn: [0, 0], bound: null, look: this.looks++, tint };
    for (const d of DOLL.parts) { const p = this.make('doll', d.K, d.c.clone().sub(DOLL_AT).applyQuaternion(quat).add(pos), quat.clone().multiply(d.r0), false); p.doll = doll; p.body.setAngularDamping(1.6); doll.parts.push(p); }
    doll.limits = []; doll.joints = []; const whole = [...doll.parts]; doll.parts.forEach((p, i) => { p.no = i; p.lump = whole; });
    for (const j of DOLL.joints) {
      const A = DOLL.parts[j.a], B = DOLL.parts[j.b], inA = A.r0.clone().invert(), inB = B.r0.clone().invert(), at = [[A, inA], [B, inB]].map(([d, q]) => j.at.clone().sub(d.c).applyQuaternion(q));
      const data = j.hinge ? RAPIER.JointData.revolute(...at, j.hinge.clone().applyQuaternion(inA)) : RAPIER.JointData.spherical(...at); if (j.hinge) { data.limitsEnabled = true; data.limits = [-.05, 2.3]; }
      const link = this.world.createImpulseJoint(data, doll.parts[j.a].body, doll.parts[j.b].body, true); link.setContactsEnabled(false);
      doll.joints.push({ no: doll.joints.length, a: doll.parts[j.a], b: doll.parts[j.b], at, data, link });
      if (j.max) doll.limits.push({ no: doll.joints.length - 1, a: doll.parts[j.a], b: doll.parts[j.b], max: j.max, rest: inB.clone().multiply(A.r0) });
    }
    pose?.forEach((w, i) => { const p = doll.parts[i]; p.body.setTranslation(w.pos, true); p.body.setRotation(w.q, true); if (w.vel) p.body.setLinvel(w.vel, true); this.refresh(p); }); // somebody fell over just as they were
    return doll.parts[0];
  }
  ray(from, dir) { return new RAPIER.Ray(from, dir); }
  /* ---- arms that come off ----
     `t` is how far down from the shoulder it was cut. What is past the cut no longer touches anything and is not drawn; the stump hangs */
  sever(doll, side, t) {
    if (doll.gone || doll.off[side] < 5) return false; t = doll.off[side] = Math.max(CUT[0], Math.min(CUT[1], t)); const u = 2 + side * 3, k = t < ELBOW ? u : u + 1, p = doll.parts[k], [r] = p.K.shapes[0].h, from = k === u ? 0 : ELBOW, len = t - from; this.bind(doll, false);
    for (let i = k + 1; i < u + 3; i++) { const x = doll.parts[i]; x.cut = true; this.holds.forEach((h, j) => h?.prop === x && this.release(j)); this.fit(x, { ...x.K, mass: .05, shapes: [{ t: 'cyl', round: true, h: [.03, .03, .03], p: [0, 0, 0] }] }); this.regroup(x); x.body.setLinearDamping(4); x.body.setAngularDamping(8); } // so that it comes to rest
    this.fit(p, { ...p.K, mass: Math.max(.08, p.K.mass * len / .31), shapes: [{ t: 'cyl', round: true, h: [r, Math.max(r, len / 2), r], p: [0, from + len / 2 - (k === u ? .155 : .465), 0] }] }); this.regroup(p); this.onSever?.(doll, side, t); return true;
  }
  // the arm that came off, from the parts it was: a thing of its own
  dropArm(parts, side, t, vel, look) { const f = parts[3 + side * 3]; const p = this.spawn('limb', f.pos.clone().add(a.set(0, -.155, 0).applyQuaternion(f.q)), f.q.clone(), { limb: { side, t, ...look } }); p.body.setLinvel(vel, true); p.body.setAngvel({ x: vel.z * 2, y: 3 * (Math.random() - .5), z: -vel.x * 2 }, true); return p; }
  // both hands tied together
  bind(doll, on) {
    if (!on) { if (doll.bound) this.world.removeImpulseJoint(doll.bound, true); doll.bound = null; return; } if (doll.bound || doll.off.some(t => t < 5)) return;
    const [A, B] = [doll.parts[4], doll.parts[7]]; doll.bound = this.world.createImpulseJoint(RAPIER.JointData.rope(.082, a.set(0, -.03, 0).clone(), b.set(0, -.03, 0).clone()), A.body, B.body, true);
  }
  // a knock leaves a bruise. power 0..1+
  hurt(p, at, power) { if (!p.doll || p.dead || p.cut || power < .10 || (p.sore ?? -1) > this.time) return; p.sore = this.time + .16; this.onHurt?.(p, at, Math.min(1.2, power)); this.onBruise?.(p, at, Math.min(1.2, power)); }
  // ball joints only bend so far: past that the two parts are turned back towards each other
  stiffen(doll, dt) {
    for (const { no, a: A, b: B, max, rest } of doll.limits) {
      if (A.body.isSleeping() && B.body.isSleeping()) continue; const e = B.q.clone().multiply(rest).multiply(qa.copy(A.q).invert()); if (e.w < 0) e.set(-e.x, -e.y, -e.z, -e.w);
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
  /* ---- other players' things ----
     Everything loose belongs to whoever touched it last, and only they work out how it moves. For the rest of us it is a
     solid thing that goes where we are told (sync.js). `theirs` is on while they have it in their hands. */
  setRemote(p, on, theirs = false) {
    for (const x of p.doll ? p.doll.parts : [p]) { if (x.dead) continue; x.theirs = on && theirs; x.free = 0; x.letgo = undefined; this.regroup(x); if (!!x.remote === on) continue; x.remote = on; if (x.K.soft) continue;
      if (on) x.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true); else { const v = x.vel.clampLength(0, 14), w = x.w.clampLength(0, 30); x.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true); x.body.setLinvel(v, true); x.body.setAngvel(w, true); } }
  }
  // move one of their parts along. Far jumps are made at once, so nothing in between gets swept away
  carry(x, pos, q) { if (x.K.soft) return; if (x.pos.distanceToSquared(pos) > 1) { x.body.setTranslation(pos, true); x.body.setRotation(q, true); } x.body.setNextKinematicTranslation(pos); x.body.setNextKinematicRotation(q); }
  // what it can touch right now. A gun in somebody's hand only meets the ground and the trees, through that hand
  regroup(x, held = this.isHeld(x) || x.free > 0) { const k = x.cut || x.K.soft || x.K.grip && this.isHeld(x) ? GROUP.none : held ? GROUP.held : GROUP.prop; x.colliders.forEach(c => c.setCollisionGroups(k)); }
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
      .setTranslation(...s.p).setMass(K.mass * vol[i] / V).setFriction(.55).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min).setRestitution(.15).setCollisionGroups(GROUP.prop), body));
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
  reset() { this.release(0); this.release(1); for (const p of [...this.props]) this.remove(p); }
  isHeld(p) { return p.theirs || this.holds.some(h => h && (h.prop === p || p.doll && h.prop.lump === p.lump)); }
  whole(p) { return p.lump ?? [p]; } // everything attached to it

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
      if (p.cut || p.K.soft || p.pos.distanceToSquared(palm) > 1) continue;
      for (const col of p.colliders) { const r = col.projectPoint(palm, true); if (!r) continue; const dist = r.isInside ? 0 : a.copy(r.point).distanceTo(palm), s = dist - (p.K.grip ? .04 : p === keen ? .06 : p.doll && p.no < 2 ? .045 : 0); /* an arm hangs in front of the chest's side: the chest wins when it is just as close at hand */ if (dist < reach && (!best || s < best.s)) best = { prop: p, dist, s, point: new V3().copy(r.point) }; }
    }
    return best;
  }
  grab(i, palm, quat, { found, patient = false } = {}) {
    const o0 = this.holds[1 - i]?.prop; found ??= this.nearest(palm, REACH, o0?.doll && o0.no === 0 ? o0 : null); /* one hand on the chest: the other one most likely wants its far side */ if (this.holds[i] || !found) return null; const p = found.prop; if (p.remote) this.onClaim?.(p); const H = { prop: p, side: i, la: new V3(), rel: new Q(), hq: new Q(), anchor: new V3(), strain: 0, age: 0, loaded: false, slack: 0, jam: new V3(), patient, contacts: [] };
    const o = this.holds[1 - i]; let main = !!p.K.grip; if (p.arm && !p.K.arm.auto && a.copy(palm).sub(p.pos).applyQuaternion(qa.copy(p.q).invert()).z < -.14) main = false; // a hand on the fore-end works the pump
    if (main) { // always sits in the hand the right way round
      H.main = true; if (o?.prop === p && (o.main || !p.arm)) this.release(1 - i);
      H.la.set((i ? -1 : 1) * p.K.grip[0], p.K.grip[1], p.K.grip[2]);
    } else {
      const inv = qa.copy(p.q).invert(), out = b.copy(palm).sub(found.point); if (found.dist > 1e-4) H.la.copy(found.point).addScaledVector(out.normalize(), Math.min(.022, found.dist)); else H.la.copy(palm);
      H.la.sub(p.pos).applyQuaternion(inv); H.rel.copy(quat).invert().multiply(p.q);
    }
    H.hq.copy(H.rel).invert(); if (main && p.K.tilt) H.hq.multiply(new Q().setFromAxisAngle(new V3(1, 0, 0), -p.K.tilt)); /* the hand lies along the slope of the stock; the gun still points where the hand would */ this.anchor(H); this.holds[i] = H; for (const x of this.whole(p)) this.regroup(x); if (p.K.grip) { p.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true); H.pace = new V3(); H.spin = new V3(); } p.body.wakeUp(); return H;
  }
  anchor(H) { return H.anchor.copy(H.la).applyQuaternion(H.prop.q).add(H.prop.pos); }
  release(i) { const H = this.holds[i]; if (!H) return; const lead = this.lead(H.prop); this.holds[i] = null; if (H.prop.K.grip && !this.holds.some(h => h?.prop === H.prop) && !H.prop.remote) { const p = H.prop; p.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true); p.body.setLinvel(p.vel.copy(lead.pace).clampLength(0, 14), true); p.body.setAngvel(p.w.copy(lead.spin).clampLength(0, 20), true); }
    if (!this.isHeld(H.prop)) for (const x of this.whole(H.prop)) { x.free = .35; x.letgo = .15; this.regroup(x); } this.onRelease?.(H, i); return H.prop; }
  /* ---- guns in the hand ----
     They weigh nothing and never lag: a held gun is where the hand is, turned the way the hand is. What stops the hand is the
     ground, a tree or a rock touching any of the gun's `probe` points, which src/locomotion.js treats just like the palm */
  lead(p) { return this.holds.find(h => h?.prop === p && h.main) ?? this.holds.find(h => h?.prop === p); }
  // before the hands are worked out: where the gun's points are from each hand that carries one
  guide(targets) {
    const pump = this.pumpAim(targets); this.holds.forEach((H, i) => { if (!H) return; const p = H.prop; if (!p.K.grip || this.lead(p) !== H) { H.probes = null; return; }
      const q = qa.copy(H === pump?.main ? pump.quat : targets[i].quat).multiply(H.rel); H.probes ??= p.K.probe.map(x => ({ at: new V3(...x), o: new V3(), r: x[3] })); for (const x of H.probes) x.o.copy(x.at).sub(H.la).applyQuaternion(q); });
  }
  recoil(p, k) { const H = this.lead(p); if (H) H.kick = Math.min(1.3, (H.kick ?? 0) + k); }
  wield(H, target, quat, dt) {
    const p = H.prop, q = quat.clone().multiply(H.rel), k = H.kick = (H.kick ?? 0) * Math.exp(-13 * dt); if (k > .002) q.multiply(qb.setFromAxisAngle(a.set(1, 0, 0), k * .16)); const pos = new V3().copy(H.la).applyQuaternion(q).negate().add(target); if (k > .002) pos.add(a.set(0, 0, k * .030).applyQuaternion(q));
    const f = 1 - Math.exp(-dt * 30), dq = q.clone().multiply(qb.copy(p.q).invert()); if (dq.w < 0) dq.set(-dq.x, -dq.y, -dq.z, -dq.w); const s = Math.hypot(dq.x, dq.y, dq.z); if (H.age > 0) { H.pace.lerp(a.copy(pos).sub(p.pos).divideScalar(dt).clampLength(0, 20), f); H.spin.lerp(a.set(dq.x, dq.y, dq.z).multiplyScalar(s > 1e-6 ? 2 * Math.atan2(s, dq.w) / s / dt : 0).clampLength(0, 40), f); }
    if (p.pos.distanceToSquared(pos) > 1) { p.body.setTranslation(pos, true); p.body.setRotation(q, true); } p.body.setNextKinematicTranslation(pos); p.body.setNextKinematicRotation(q);
  }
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
  pumpAim(targets) { // the two hands together: which way it points, and how far apart they are
    const [H, K] = this.holds; if (!H || !K || H.prop !== K.prop || !H.prop.arm || H.prop.K.arm.auto || !H.main === !K.main) return null; const i = H.main ? 0 : 1, main = this.holds[i], fore = this.holds[1 - i], p = main.prop, T = targets[i], F = targets[1 - i];
    const local = PUMP.at.clone().setY(PUMP.at.y - .02).sub(main.la), way = F.pos.clone().sub(T.pos), z = way.length(), up = Y1.clone().applyQuaternion(T.quat); if (z < .08) way.set(0, 0, -1).applyQuaternion(p.q);
    const frame = (f, u) => { const z = f.clone().normalize().negate(), x = u.clone().cross(z).normalize(); return new Q().setFromRotationMatrix(new M4().makeBasis(x, z.clone().cross(x), z)); }; return { main, fore, p, F, z, quat: frame(way, up).multiply(frame(local, Y1).invert()) };
  }
  pumping(targets, dt) {
    const [H, K] = this.holds; for (const h of this.holds) if (h) h.fore = false; for (const p of this.props) if (p.arm && p.K.arm.auto) { p.arm.slide = Math.max(0, p.arm.slide - dt * 13); p.arm.ready = (p.arm.wait -= dt) <= 0; } else if (p.arm && !p.remote && !(H?.prop === p && K?.prop === p)) this.slide(p, p.arm.back ? 1 : 0);
    const aim = this.pumpAim(targets); if (!aim) return null; const { main, fore, p, F, z, quat } = aim, A = p.arm; fore.fore = true;
    if (A.ready || fore.age < .02) A.z0 = z; else A.z0 = Math.max(A.z0, z); this.slide(p, A.ready ? 0 : Math.min(1, Math.max(0, (A.z0 - z) / PUMP.travel))); // locked until it has been fired
    fore.la.copy(PUMP.at); fore.la.y -= .02; fore.la.z += A.slide * PUMP.travel; fore.rel.copy(F.quat).invert().multiply(p.q); fore.hq.copy(fore.rel).invert(); return { main, fore, quat };
  }
  slide(p, k) { const A = p.arm; A.slide = k; if (A.ready) return; if (!A.back && k > .92) { A.back = true; this.onRack?.(p, false); } else if (A.back && k < .10) { A.back = false; A.ready = true; this.onRack?.(p, true); } }
  // where a pellet goes: { point, normal, dist, prop }, or null. It passes whoever fired it
  pellet(from, dir, far) {
    if (ground.map) { const keys = new Set(); for (let l = 0; l <= far + 8; l += 8) for (const k of ground.map.around(from.x + dir.x * l, from.z + dir.z * l, 9)) keys.add(k); let more = false; for (const k of keys) for (const s of this.solidsIn(k)) if (!s.col && meets(s, from, dir, far)) more = this.harden(s); if (more) this.world.updateSceneQueries(); } // far trees stop shots too
    const own = this.holds.map(h => h?.prop), r = this.world.castRayAndGetNormal(new RAPIER.Ray(from, dir), far, true, undefined, undefined, undefined, undefined, c => { const p = this.byCollider?.get(c.handle); return p ? !p.cut && !own.some(o => o && (o === p || o.lump && o.lump === p.lump)) && p.kind !== 'gun' : this.fixed.has(c.handle); });
    if (!r) return null; const dist = r.timeOfImpact ?? r.toi; return { dist, point: new V3().copy(from).addScaledVector(dir, dist), normal: new V3().copy(r.normal), prop: this.byCollider?.get(r.collider.handle) ?? null };
  }
  // n pellets went into it here, each pushing this hard
  blast(p, at, dir, n, push = .42) {
    if (p.dead) return; if (p.remote && !p.theirs) this.onClaim?.(p);
    if (!p.remote && !p.body.isFixed()) p.body.applyImpulseAtPoint(dir.clone().multiplyScalar(n * push).add(a.set(0, n * push * .2, 0)), at, true);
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
    if (p.doll) this.hurt(p, new V3().copy(at), (s - 1.2) / 4.5);
    p.body.applyImpulseAtPoint(b.copy(vel).clampLength(0, 9).sub(this.velocityAt(p, at, d)).multiplyScalar(p.K.mass * (p.doll ? .6 : .34)), at, true); return s;
  }

  // hurt by hitting something, or being hit by it (dealt with after the step)
  sting(p, at, dv) { const power = (dv - 3.2) / 6; if (power > .10) (this.stings ??= []).push([p, new V3().copy(at), power]); }
  // Trees and rocks are only solid in here while a player, a prop or a shot is near them: thousands at once would slow every step
  build(head) {
    if (!ground.map) return; this.turn = (this.turn ?? -1) + 1; if (this.turn % 6 === 0) { this.solidify(head, 4); for (const p of this.props) if (!p.body.isSleeping()) this.solidify(p.pos, 2.5); }
    if (this.turn % 144 === 143) for (const s of this.built) if (gapTo(s, head) > 10 && !this.props.some(p => gapTo(s, p.pos) < 5)) { this.fixed.delete(s.col.handle); this.world.removeCollider(s.col, false); s.col = null; this.built.delete(s); }
  }
  solidify(p, r) {
    let more = false; for (const k of ground.map.around(p.x, p.z, r + 9)) for (const s of this.solidsIn(k)) if (!s.col && gapTo(s, p) < r) more = this.harden(s); return more;
  }
  solidsIn(k) { let L = this.cells.get(k); if (!L) this.cells.set(k, L = ground.map.solidsIn(k)); return L; }
  harden(s) { s.col = this.fix(solidShape(s)); this.built.add(s); return true; }
  /* ---- step ---- */
  // targets[i] = { pos, quat } where each hand wants to be; head = the player's head
  step(dt, targets, head) {
    this.time += dt; const two = this.holds[0] && this.holds[0].prop === this.holds[1]?.prop;
    const calm = p => { p.vel.copy(p.body.linvel()); p.w.copy(p.body.angvel()); if (p.remote) return; if (p.vel.lengthSq() > 196) p.body.setLinvel(p.vel.setLength(14), true); if (p.w.lengthSq() > 900) p.body.setAngvel(p.w.setLength(30), true); };
    this.props.forEach(calm);
    const aims = this.resist(targets, dt), pump = this.pumping(targets, dt); this.holds.forEach((H, i) => { if (!H || H === pump?.fore) return; if (H.prop.K.grip) { if (this.lead(H.prop) === H) this.wield(H, targets[i].pos, H === pump?.main ? pump.quat : targets[i].quat, dt); } else this.drive(H, aims[i], H === pump?.main ? pump.quat : targets[i].quat, dt, two && !pump ? .35 : 1); });
    this.props.forEach(p => { calm(p); p.speed = p.vel.length(); (p.was ??= new V3()).copy(p.vel); }); // nothing ever moves faster than a hard throw, however it got squeezed
    if (head) { this.build(head); const y = Math.max(ground.at(head.x, head.z) + .24, head.y - .34), t = this.torso.translation(), to = { x: head.x, y, z: head.z }; if (Math.hypot(t.x - to.x, t.y - y, t.z - to.z) > .12) this.torso.setTranslation(to, true); this.torso.setNextKinematicTranslation(to); }
    for (const p of this.props) if (p.doll?.parts[0] === p) { p.doll.quiet -= dt; if (!p.remote) this.stiffen(p.doll, dt); }
    this.onDrive?.(dt);
    this.world.timestep = dt; this.world.step();

    for (const p of this.props) if (p.letgo !== undefined && this.whole(p)[0] === p) { if (this.isHeld(p)) this.whole(p).forEach(x => x.letgo = undefined); else this.settle(p, targets, dt); }
    const claims = new Set(), tp = this.torso.translation(), inBelly = p => Math.hypot(p.pos.x - tp.x, p.pos.z - tp.z) < .42 && p.pos.y > tp.y - .5 && p.pos.y < tp.y + .5 && p.colliders.some(col => { const r = col.projectPoint(tp, true); return r.isInside || Math.hypot(r.point.x - tp.x, r.point.z - tp.z) < .11 && Math.abs(r.point.y - tp.y) < .24; });
    for (const p of this.props) {
      this.refresh(p); p.touch.length = 0; p.quiet -= dt;
      if (p.free > 0 && (p.free -= dt) <= 0 && !this.isHeld(p)) if (inBelly(p)) p.free = .05; else this.regroup(p, false);
      if (p.remote) { if (head && !p.theirs && inBelly(p)) { claims.add(p); if (p.vel.lengthSq() > 9) this.onStruck?.(p, p.vel.clone()); } continue; } // walked into it
      if (p.cut || p.body.isSleeping() || !p.body.isDynamic()) continue; const shoves = p.kind !== 'gun' && (p.speed > .25 || this.isHeld(p)); let worst = 0, by = null, spot = null;
      for (const col of p.colliders) this.world.contactPairsWith(col, o => {
        let J = 0, near = false; const other = this.byCollider.get(o.handle), n = new V3(); let hits = false;
        this.world.contactPair(col, o, (m, flipped) => { for (let k = 0; k < m.numContacts(); k++) { J += m.contactImpulse(k); if (m.contactDist(k) < .006) near = true; hits = true; } if (m.numContacts()) n.copy(m.normal()).multiplyScalar(flipped ? 1 : -1); });
        if (hits && shoves && other?.remote && !other.theirs && other.vel.lengthSq() < p.vel.lengthSq() + .01) claims.add(other); // what my things knock into is mine too
        if (J > worst) { worst = J; by = o; if (p.doll) this.world.contactPair(col, o, m => { if (m.numSolverContacts()) spot = m.solverContactPoint(0); }); }
        if (near && (this.fixed.has(o.handle) || other && n.y > .5 && !this.isHeld(other) && other.vel.lengthSq() < .5)) p.touch.push(n);
      });
      const dv = Math.max(worst / p.K.mass, a.copy(p.vel).sub(p.was).length()); // round things land softly on any one contact, so look at the jolt as well
      if (dv > (p.doll ? 1 : .5) && p.quiet <= 0 && !(p.doll?.quiet > 0)) { p.quiet = .09; if (p.doll) p.doll.quiet = .12; this.onImpact?.(p, Math.min(1, dv / 5), by && this.fixed.has(by.handle)); }
      if (p.doll && spot && !(other(this, by)?.doll === p.doll)) this.sting(p, spot, Math.min(worst / p.K.mass, a.copy(p.vel).sub(p.was).length() * 1.2));
    }
    for (const p of claims) this.onClaim?.(p, true); for (const [p, at, power] of this.stings?.splice(0) ?? []) this.hurt(p, at, power);

    this.holds.forEach((H, i) => {
      if (!H) return; this.anchor(H); H.age += dt; H.contacts = H.prop.touch;
      const far = H.anchor.distanceTo(targets[i].pos); H.strain = far > BREAK_GRIP && !H.prop.K.grip && H.age > .5 && !H.patient ? H.strain + dt : 0; if (H.strain > .12) this.release(i);
    });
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
