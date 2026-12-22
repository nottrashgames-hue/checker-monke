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
    const K = KINDS[kind], desc = fixed ? RAPIER.RigidBodyDesc.fixed() : RAPIER.RigidBodyDesc.dynamic();
    const body = this.world.createRigidBody(desc.setTranslation(pos.x, pos.y, pos.z).setRotation(quat).setCcdEnabled(true).setAngularDamping(.4).setLinearDamping(.05));
    const vol = K.shapes.map(s => s.h[0] * s.h[1] * s.h[2]), V = vol.reduce((x, y) => x + y);
    const colliders = K.shapes.map((s, i) => this.world.createCollider((s.t === 'box' ? RAPIER.ColliderDesc.cuboid(...s.h) : RAPIER.ColliderDesc.cylinder(s.h[1], s.h[0]))
      .setTranslation(...s.p).setMass(K.mass * vol[i] / V).setFriction(.55).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min).setRestitution(kind === 'crate' ? .08 : .15).setCollisionGroups(GROUP.prop), body));
    body.recomputeMassPropertiesFromColliders();
    const I = body.principalInertia(), f = body.principalInertiaLocalFrame();
    const p = { id: this.id++, kind, K, body, colliders, I: new V3(I.x, I.y, I.z), If: new Q(f.x, f.y, f.z, f.w), com: new V3().copy(body.localCom()), pos: new V3().copy(pos), q: new Q().copy(quat), vel: new V3(), w: new V3(), born: this.time, touch: [], quiet: 0, free: 0, dead: false,
      shapes: K.shapes.map(s => ({ t: s.t, h: new V3(...s.h), o: new V3(...s.p), c: new V3(), q: null, qi: new Q(), top: 0, prop: null })) };
    for (const s of p.shapes) { s.q = p.q; s.prop = p; } this.refresh(p);
    for (const col of colliders) col.owner = p; this.byCollider ??= new Map(); colliders.forEach(col => this.byCollider.set(col.handle, p));
    this.props.push(p);
    if (kind !== 'gun') { const loose = this.props.filter(x => x.kind !== 'gun' && !this.isHeld(x)); if (loose.length > MAX_PROPS) this.remove(loose[0]); }
    return p;
  }
  remove(p) {
    if (p.dead) return; this.holds.forEach((h, i) => { if (h?.prop === p) this.release(i); });
    p.dead = true; p.colliders.forEach(col => this.byCollider.delete(col.handle)); this.world.removeRigidBody(p.body); this.props.splice(this.props.indexOf(p), 1);
  }
  clear() { for (const p of [...this.props]) if (p.kind !== 'gun' && !this.isHeld(p)) this.remove(p); }
  reset() { this.release(0); this.release(1); for (const p of [...this.props]) this.remove(p); for (const x of this.debris) this.world.removeRigidBody(x.body); this.debris.length = 0; }
  isHeld(p) { return this.holds.some(h => h?.prop === p); }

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
    H.hq.copy(H.rel).invert(); this.anchor(H); this.holds[i] = H; p.colliders.forEach(col => col.setCollisionGroups(GROUP.held)); p.body.wakeUp(); return H;
  }
  anchor(H) { return H.anchor.copy(H.la).applyQuaternion(H.prop.q).add(H.prop.pos); }
  release(i) { const H = this.holds[i]; if (!H) return; this.holds[i] = null; if (!this.isHeld(H.prop)) H.prop.free = .35; this.onRelease?.(H, i); return H.prop; }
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
  press(p, at, gap, dt) { if (p.dead) return; const J = Math.min(gap.length() * 900, ARM_FORCE * .8) * dt; if (J > 1e-5 && !this.isHeld(p)) p.body.applyImpulseAtPoint(a.copy(gap).setLength(J), at, true); }
  hit(p, at, vel) {
    if (p.dead) return 0;
    const v = b.copy(vel).clampLength(0, 9).sub(this.velocityAt(p, at, d)), s = v.length(); if (s < .4 || p.body.isFixed()) return s;
    if (p.K.toughness && s > p.K.toughness + .6) { this.shatter(p, vel); return s; }
    p.body.applyImpulseAtPoint(v.multiplyScalar(Math.min(2.2, p.K.mass * .5)), at, true); return s;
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
    this.props.forEach(p => { calm(p); p.speed = p.vel.length(); (p.was ??= new V3()).copy(p.vel); }); // nothing ever moves faster than a hard throw, however it got squeezed
    if (head) { const y = Math.max(.24, head.y - .34), t = this.torso.translation(), to = { x: head.x, y, z: head.z }; if (Math.hypot(t.x - to.x, t.y - y, t.z - to.z) > .12) this.torso.setTranslation(to, true); this.torso.setNextKinematicTranslation(to); }
    this.world.timestep = dt; this.world.step();

    const broken = [];
    for (const p of this.props) {
      this.refresh(p); p.touch.length = 0; p.quiet -= dt;
      if (p.free > 0 && (p.free -= dt) <= 0 && !this.isHeld(p)) p.colliders.forEach(col => col.setCollisionGroups(GROUP.prop));
      if (p.body.isSleeping() || p.body.isFixed()) continue; let worst = 0, by = null;
      for (const col of p.colliders) this.world.contactPairsWith(col, o => {
        let J = 0, near = false; const other = this.byCollider.get(o.handle), n = new V3();
        this.world.contactPair(col, o, (m, flipped) => { for (let k = 0; k < m.numContacts(); k++) { J += m.contactImpulse(k); if (m.contactDist(k) < .006) near = true; } if (m.numContacts()) n.copy(m.normal()).multiplyScalar(flipped ? 1 : -1); });
        if (J > worst) { worst = J; by = o; }
        if (near && (this.fixed.has(o.handle) || other && n.y > .5 && !this.isHeld(other) && other.vel.lengthSq() < .5)) p.touch.push(n);
      });
      const dv = Math.max(worst / p.K.mass, a.copy(p.vel).sub(p.was).length()); // round things land softly on any one contact, so look at the jolt as well
      if (dv > .5 && p.quiet <= 0) { p.quiet = .09; this.onImpact?.(p, Math.min(1, dv / 5), by && this.fixed.has(by.handle)); }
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
    for (const H of this.holds) if (H && !done.has(H.prop)) { const p = H.prop; done.add(p); p.pos.sub(pivot).applyQuaternion(qa).add(pivot); p.q.premultiply(qa); p.vel.applyQuaternion(qa); p.body.setTranslation(p.pos, true); p.body.setRotation(p.q, true); p.body.setLinvel(p.vel, true); this.refresh(p); }
    this.holds.forEach(H => H && this.anchor(H));
  }
  // where a ray lands, ignoring what is being held
  aim(from, dir, far) {
    const r = this.world.castRayAndGetNormal(new RAPIER.Ray(from, dir), far, true, undefined, g(0xffff, STATIC | PROP));
    return r ? { dist: r.timeOfImpact ?? r.toi, point: new V3().copy(from).addScaledVector(dir, r.timeOfImpact ?? r.toi), normal: new V3().copy(r.normal), prop: this.byCollider?.get(r.collider.handle) } : null;
  }
}
