// Props you can hold, throw, stack, stand on and break. Pure simulation, no rendering, so it runs in Node for the tests.
import RAPIER from 'rapier';
import { Vector3 as V3, Quaternion as Q } from 'three';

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
// A ragdoll: the ape's own proportions (rig in assets/body.json, metres from the middle of the head), as jointed parts.
// Each part's local Y runs along its bone. `r0` turns that into the rest pose.
const DOLL_AT = new V3(0, -.36, .072), NECK = new V3(0, -.135, .072), along = s => new V3(s * .6816, -.7317, 0), on = (s, t) => new V3(s * .142, -.215, .072).addScaledVector(along(s), t);
const limb = (name, mass, r, half, c, r0 = new Q(), shade = .22, box = null) => ({ name, c, r0, K: { name: 'Ragdoll', mass, bottom: r, shade, sound: 'doll', shapes: [box ? { t: 'box', h: box, p: [0, 0, 0] } : { t: 'cyl', round: true, h: [r, half + r, r], p: [0, 0, 0] }] } });
const armOf = s => { const r0 = new Q().setFromUnitVectors(new V3(0, 1, 0), along(s)); return [limb('upper', .28, .046, .09, on(s, .155), r0), limb('fore', .26, .043, .09, on(s, .465), r0), limb('hand', .22, .035, 0, on(s, .680), r0, .2, [.034, .052, .034])]; };
export const DOLL = { at: DOLL_AT, parts: [limb('torso', 1.0, .125, .10, DOLL_AT, new Q(), .56), limb('head', .7, .128, 0, new V3(0, -.004, .022), new Q(), .40), ...armOf(1), ...armOf(-1)],
  joints: [{ a: 0, b: 1, at: NECK, max: .75 }, ...[1, -1].flatMap((s, i) => { const u = 2 + i * 3; return [{ a: 0, b: u, at: on(s, 0), max: 1.6 }, { a: u, b: u + 1, at: on(s, .31), hinge: along(s).cross(new V3(0, 0, -1)).normalize() }, { a: u + 1, b: u + 2, at: on(s, .62), max: .95 }]; })] };
KINDS.doll = { name: 'Ragdoll', mass: Math.round(DOLL.parts.reduce((m, p) => m + p.K.mass, 0)), bottom: .47 };
const MAX_DOLLS = 4, GOO = 230, SNAP = [.46, .42, .36, .30], WEAK = [2, 4, 3, 1, 4, 3, 1]; // the neck lets go once the whole spine is out. N the stretched flesh pulls back with; how far each joint stretches (m); which one goes first
const g = (member, filter) => (member << 16) | filter, STATIC = 1, PROP = 2, TORSO = 4, HELD = 8, BITS = 16;
const GROUP = { fixed: g(STATIC, 0xffff), prop: g(PROP, 0xffff), held: g(HELD, STATIC | PROP | HELD | BITS), torso: g(TORSO, PROP), bits: g(BITS, STATIC | PROP | HELD) }; // loose bits ignore each other: nobody can tell, and it is far cheaper

export async function createPhysics(statics) { await RAPIER.init(); return new Physics(statics); }

const a = new V3(), b = new V3(), c = new V3(), d = new V3(), qa = new Q(), qb = new Q();
class Physics {
  constructor(statics) {
    this.world = new RAPIER.World({ x: 0, y: -G, z: 0 }); this.world.integrationParameters.numSolverIterations = 4;
    this.props = []; this.debris = []; this.holds = [null, null]; this.id = 0; this.time = 0;
    this.onBreak = this.onImpact = this.onRelease = null; this.fixed = new Set();
    const fix = (desc) => { const col = this.world.createCollider(desc.setFriction(1).setCollisionGroups(GROUP.fixed)); this.fixed.add(col.handle); return col; };
    fix(new RAPIER.ColliderDesc(new RAPIER.HalfSpace({ x: 0, y: 1, z: 0 })));
    for (const s of statics) fix(RAPIER.ColliderDesc.cuboid(s.h.x, s.h.y, s.h.z).setTranslation(s.c.x, s.c.y, s.c.z).setRotation(qa.setFromAxisAngle(a.set(0, 1, 0), s.yaw)));
    // the player's belly shoves things aside
    this.torso = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -50, 0));
    this.world.createCollider(RAPIER.ColliderDesc.capsule(.13, .10).setCollisionGroups(GROUP.torso).setFriction(.2), this.torso);
  }

  spawn(kind, pos, quat = new Q(), { fixed = false } = {}) {
    const p = kind === 'doll' ? this.makeDoll(pos, quat) : this.make(kind, KINDS[kind], pos, quat, fixed);
    if (kind !== 'gun') { const loose = this.things.filter(x => x !== p && !this.isHeld(x)), dolls = loose.filter(x => x.doll); if (p.doll && dolls.length >= MAX_DOLLS) this.remove(dolls[0]); else if (loose.length >= MAX_PROPS) this.remove(loose[0]); }
    return p;
  }
  // everything spawned, a ragdoll counting once
  get things() { return this.props.filter(p => p.kind !== 'gun' && (!p.doll || p.doll.parts[0] === p)); }
  makeDoll(pos, quat) {
    const doll = { id: this.id, parts: [], quiet: 0 };
    for (const d of DOLL.parts) { const p = this.make('doll', d.K, d.c.clone().sub(DOLL_AT).applyQuaternion(quat).add(pos), quat.clone().multiply(d.r0), false); p.doll = doll; p.body.setAngularDamping(1.6); doll.parts.push(p); }
    doll.limits = []; doll.joints = []; const whole = [...doll.parts]; doll.parts.forEach((p, i) => { p.no = i; p.lump = whole; });
    for (const j of DOLL.joints) {
      const A = DOLL.parts[j.a], B = DOLL.parts[j.b], inA = A.r0.clone().invert(), inB = B.r0.clone().invert(), at = [[A, inA], [B, inB]].map(([d, q]) => j.at.clone().sub(d.c).applyQuaternion(q));
      const data = j.hinge ? RAPIER.JointData.revolute(...at, j.hinge.clone().applyQuaternion(inA)) : RAPIER.JointData.spherical(...at); if (j.hinge) { data.limitsEnabled = true; data.limits = [-.05, 2.3]; }
      const link = this.world.createImpulseJoint(data, doll.parts[j.a].body, doll.parts[j.b].body, true); link.setContactsEnabled(false);
      doll.joints.push({ no: doll.joints.length, a: doll.parts[j.a], b: doll.parts[j.b], at, link, tear: 0, state: 'whole', rest: 0, long: 0, snap: SNAP[doll.joints.length ? (doll.joints.length - 1) % 3 + 1 : 0], pa: new V3(), pb: new V3() });
      if (j.max) doll.limits.push({ no: doll.joints.length - 1, a: doll.parts[j.a], b: doll.parts[j.b], max: j.max, rest: inB.clone().multiply(A.r0) });
    }
    return doll.parts[0];
  }
  // ball joints only bend so far: past that the two parts are turned back towards each other
  stiffen(doll, dt) {
    for (const { no, a: A, b: B, max, rest } of doll.limits) {
      if (doll.joints[no].state !== 'whole' || A.body.isSleeping() && B.body.isSleeping()) continue; const e = B.q.clone().multiply(rest).multiply(qa.copy(A.q).invert()); if (e.w < 0) e.set(-e.x, -e.y, -e.z, -e.w);
      const s = Math.hypot(e.x, e.y, e.z), over = 2 * Math.atan2(s, e.w) - max; if (over <= 0) continue; const n = new V3(e.x, e.y, e.z).divideScalar(s);
      const now = B.w.dot(n) - A.w.dot(n), want = -Math.min(8, over * .25 / dt), dw = want - now; if (dw >= 0) continue; const ia = A.I.x + A.I.y + A.I.z, ib = B.I.x + B.I.y + B.I.z;
      B.body.setAngvel(B.w.addScaledVector(n, dw * ia / (ia + ib)), true); A.body.setAngvel(A.w.addScaledVector(n, -dw * ib / (ia + ib)), true);
    }
  }
  /* ---- pulling a ragdoll apart ----
     Hold it in two places and pull. The skin over the weakest joint between your hands splits first, then the bone leaves
     its socket and the flesh stretches like hot cheese, dragging on your hands, until it finally snaps. */
  between(p, q) { // the joints that link two parts (part n hangs from joint n - 1)
    const up = x => { const r = []; for (let n = x.no; n > 0;) { const j = x.doll.joints[n - 1]; r.push(j); n = j.a.no; } return r; }, a = up(p), b = up(q); return [...a.filter(j => !b.includes(j)), ...b.filter(j => !a.includes(j))].filter(j => j.state !== 'gone');
  }
  ends(j) { j.pa.copy(j.at[0]).applyQuaternion(j.a.q).add(j.a.pos); j.pb.copy(j.at[1]).applyQuaternion(j.b.q).add(j.b.pos); return j.long = j.pa.distanceTo(j.pb); }
  rip(targets, dt) {
    const [H, K] = this.holds; this.pull = 0;
    if (H && K && H.prop !== K.prop && H.prop.doll && H.prop.lump === K.prop.lump) {
      const chain = this.between(H.prop, K.prop), want = targets[0].pos.distanceTo(targets[1].pos), have = H.anchor.distanceTo(K.anchor), over = want - have, doll = H.prop.doll;
      const j = chain.find(x => x.state === 'string') ?? chain.sort((x, y) => y.tear - x.tear || WEAK[y.no] - WEAK[x.no])[0];
      if (j) { this.pull = Math.max(0, Math.min(1, (over - .03) / .25)); if (j.state === 'whole' && over > .06) { const was = j.tear; j.tear = Math.min(1, j.tear + dt * Math.min(1.7, .35 + (over - .05) * 5)); if (Math.floor(was * 5) !== Math.floor(j.tear * 5) || !was) this.gore('skin', doll, j); if (j.tear >= 1) this.unhinge(doll, j); } }
    }
    for (const p of this.props) if (p.doll && p.no === 0) for (const j of p.doll.joints) if (j.state === 'string') this.stretch(p.doll, j, dt);
  }
  unhinge(doll, j) {
    j.tear = 1; j.state = 'string'; j.rest = .012; this.world.removeImpulseJoint(j.link, true); this.ends(j);
    j.link = this.world.createImpulseJoint(RAPIER.JointData.rope(3, ...j.at), j.a.body, j.b.body, true); j.link.setContactsEnabled(false); this.gore('pop', doll, j); // the slack rope only keeps the two from colliding
  }
  stretch(doll, j, dt) {
    const l = this.ends(j); if (l > j.snap) { this.part(doll, j); return; } const over = l - j.rest; if (over <= 0) return;
    const n = new V3().copy(j.pb).sub(j.pa).divideScalar(l), va = this.velocityAt(j.a, j.pa, new V3()), vb = this.velocityAt(j.b, j.pb, new V3()), apart = vb.sub(va).dot(n), neck = j.no === 0, J = Math.min((over * .35 / dt + apart * .8) / (this.give(j.a, j.pa, n) + this.give(j.b, j.pb, n)), (neck ? 290 : GOO) * dt); if (J > 0) { j.a.body.applyImpulseAtPoint(new V3().copy(n).multiplyScalar(J), j.pa, true); j.b.body.applyImpulseAtPoint(new V3().copy(n).multiplyScalar(-J), j.pb, true); }
    if (over > .015) { const was = j.rest; j.rest = Math.min(l - .015, j.rest + dt * (neck ? .24 : .38)); /* the spine slides out slowly */ if (Math.floor(was / .035) !== Math.floor(j.rest / .035)) this.gore('stretch', doll, j); } // flesh gives slowly and never goes back
  }
  part(doll, j) {
    this.world.removeImpulseJoint(j.link, true); j.link = null; j.state = 'gone'; const lump = j.a.lump, seen = new Set([j.b]); let grew = true; while (grew) { grew = false; for (const k of doll.joints) if (k.state !== 'gone' && seen.has(k.a) !== seen.has(k.b)) { seen.add(k.a); seen.add(k.b); grew = true; } }
    const off = [...seen], left = lump.filter(x => !seen.has(x)); off.forEach(x => x.lump = off); left.forEach(x => x.lump = left);
    for (const L of [off, left]) if (!L.some(x => this.holds.some(h => h?.prop === x))) L.forEach(x => { x.free = .2; }); this.gore('snap', doll, j);
  }
  gore(what, doll, j) { this.ends(j); this.onGore?.(what, doll, j); }
  make(kind, K, pos, quat, fixed) {
    const desc = fixed ? RAPIER.RigidBodyDesc.fixed() : RAPIER.RigidBodyDesc.dynamic();
    const body = this.world.createRigidBody(desc.setTranslation(pos.x, pos.y, pos.z).setRotation(quat).setCcdEnabled(true).setAngularDamping(.4).setLinearDamping(.05));
    const vol = K.shapes.map(s => s.h[0] * s.h[1] * s.h[2]), V = vol.reduce((x, y) => x + y);
    const colliders = K.shapes.map((s, i) => this.world.createCollider((s.t === 'box' ? RAPIER.ColliderDesc.cuboid(...s.h) : s.round ? (s.h[1] > s.h[0] ? RAPIER.ColliderDesc.capsule(s.h[1] - s.h[0], s.h[0]) : RAPIER.ColliderDesc.ball(s.h[0])) : RAPIER.ColliderDesc.cylinder(s.h[1], s.h[0]))
      .setTranslation(...s.p).setMass(K.mass * vol[i] / V).setFriction(.55).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min).setRestitution(kind === 'crate' ? .08 : .15).setCollisionGroups(GROUP.prop), body));
    body.recomputeMassPropertiesFromColliders();
    const I = body.principalInertia(), f = body.principalInertiaLocalFrame();
    const p = { id: this.id++, kind, K, body, colliders, I: new V3(I.x, I.y, I.z), If: new Q(f.x, f.y, f.z, f.w), com: new V3().copy(body.localCom()), pos: new V3().copy(pos), q: new Q().copy(quat), vel: new V3(), w: new V3(), born: this.time, touch: [], quiet: 0, free: 0, dead: false,
      shapes: K.shapes.map(s => ({ t: s.t, h: new V3(...s.h), o: new V3(...s.p), c: new V3(), q: null, qi: new Q(), top: 0, prop: null })) };
    for (const s of p.shapes) { s.q = p.q; s.prop = p; } this.refresh(p);
    for (const col of colliders) col.owner = p; this.byCollider ??= new Map(); colliders.forEach(col => this.byCollider.set(col.handle, p));
    this.props.push(p); return p;
  }
  remove(p) {
    if (p.dead) return; if (p.doll && !p.doll.gone) { p.doll.gone = true; p.doll.parts.forEach(x => this.remove(x)); return; }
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
  nearest(palm, reach = REACH) {
    let best = null;
    for (const p of this.props) {
      if (p.pos.distanceToSquared(palm) > 1) continue;
      for (const col of p.colliders) { const r = col.projectPoint(palm, true); if (!r) continue; const dist = r.isInside ? 0 : a.copy(r.point).distanceTo(palm), s = dist - (p.kind === 'gun' ? .04 : 0); if (dist < reach && (!best || s < best.s)) best = { prop: p, dist, s, point: new V3().copy(r.point) }; }
    }
    return best;
  }
  grab(i, palm, quat, { found = this.nearest(palm), patient = false } = {}) {
    if (this.holds[i] || !found) return null; const p = found.prop, H = { prop: p, side: i, la: new V3(), rel: new Q(), hq: new Q(), anchor: new V3(), strain: 0, age: 0, loaded: false, slack: 0, jam: new V3(), patient, contacts: [] };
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
  release(i) { const H = this.holds[i]; if (!H) return; this.holds[i] = null; if (!this.isHeld(H.prop)) for (const x of this.whole(H.prop)) { x.free = .35; x.letgo = .15; } this.onRelease?.(H, i); return H.prop; }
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
    const p = H.prop, body = p.body; this.anchor(H); const e = new V3().copy(target).sub(H.anchor), k = .55 / dt;
    // turn it: limited by torque, about its own principal axes so thin things stay stable
    const dq = quat.clone().multiply(H.rel).multiply(qa.copy(p.q).invert()); if (dq.w < 0) dq.set(-dq.x, -dq.y, -dq.z, -dq.w);
    const s = Math.hypot(dq.x, dq.y, dq.z), ang = 2 * Math.atan2(s, dq.w), dw = new V3(dq.x, dq.y, dq.z).multiplyScalar(s > 1e-6 ? ang / s * .45 / dt : 0).clampLength(0, 28).sub(p.w).multiplyScalar(share);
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
    if (p.K.toughness && s > p.K.toughness + .6) { this.shatter(p, vel); return s; }
    p.body.applyImpulseAtPoint(v.multiplyScalar(p.K.mass * (p.doll ? .6 : .34)), at, true); return s;
  }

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
    this.holds.forEach((H, i) => { if (H) this.drive(H, targets[i].pos, targets[i].quat, dt, two ? .35 : 1); });
    this.rip(targets, dt);
    this.props.forEach(p => { calm(p); p.speed = p.vel.length(); (p.was ??= new V3()).copy(p.vel); }); // nothing ever moves faster than a hard throw, however it got squeezed
    if (head) { const y = Math.max(.24, head.y - .34), t = this.torso.translation(), to = { x: head.x, y, z: head.z }; if (Math.hypot(t.x - to.x, t.y - y, t.z - to.z) > .12) this.torso.setTranslation(to, true); this.torso.setNextKinematicTranslation(to); }
    for (const p of this.props) if (p.doll?.parts[0] === p) { p.doll.quiet -= dt; this.stiffen(p.doll, dt); }
    this.world.timestep = dt; this.world.step();

    for (const p of this.props) if (p.letgo !== undefined && this.whole(p)[0] === p) { if (this.isHeld(p)) this.whole(p).forEach(x => x.letgo = undefined); else this.settle(p, targets, dt); }
    const broken = [], tp = this.torso.translation(), inBelly = p => Math.hypot(p.pos.x - tp.x, p.pos.z - tp.z) < .42 && p.pos.y > tp.y - .5 && p.pos.y < tp.y + .5 && p.colliders.some(col => { const r = col.projectPoint(tp, true); return r.isInside || Math.hypot(r.point.x - tp.x, r.point.z - tp.z) < .11 && Math.abs(r.point.y - tp.y) < .24; });
    for (const p of this.props) {
      this.refresh(p); p.touch.length = 0; p.quiet -= dt;
      if (p.free > 0 && (p.free -= dt) <= 0 && !this.isHeld(p)) if (inBelly(p)) p.free = .05; else p.colliders.forEach(col => col.setCollisionGroups(GROUP.prop));
      if (p.body.isSleeping() || p.body.isFixed()) continue; let worst = 0, by = null;
      for (const col of p.colliders) this.world.contactPairsWith(col, o => {
        let J = 0, near = false; const other = this.byCollider.get(o.handle), n = new V3();
        this.world.contactPair(col, o, (m, flipped) => { for (let k = 0; k < m.numContacts(); k++) { J += m.contactImpulse(k); if (m.contactDist(k) < .006) near = true; } if (m.numContacts()) n.copy(m.normal()).multiplyScalar(flipped ? 1 : -1); });
        if (J > worst) { worst = J; by = o; }
        if (near && (this.fixed.has(o.handle) || other && n.y > .5 && !this.isHeld(other) && other.vel.lengthSq() < .5)) p.touch.push(n);
      });
      const dv = Math.max(worst / p.K.mass, a.copy(p.vel).sub(p.was).length()); // round things land softly on any one contact, so look at the jolt as well
      if (dv > (p.doll ? 1 : .5) && p.quiet <= 0 && !(p.doll?.quiet > 0)) { p.quiet = .09; if (p.doll) p.doll.quiet = .12; this.onImpact?.(p, Math.min(1, dv / 5), by && this.fixed.has(by.handle)); }
      if (p.K.toughness && (dv > p.K.toughness || p.speed > p.K.smash && dv > 1)) broken.push(p);
    }
    broken.forEach(p => this.shatter(p));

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
