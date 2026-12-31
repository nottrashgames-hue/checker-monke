// Bruises, cuts, trickles, and blood that lands on anyone in its way: ragdolls, and you.
import * as THREE from 'three';
import { DOLL } from './doll.js';
import { createSkin, BLOOD, BRUISE, GRAZE } from './skin.js';
const V3 = THREE.Vector3, Q = THREE.Quaternion, R = Math.random, R1 = () => R() * 2 - 1, CUTS = 12;
const INV = DOLL.parts.map(d => d.r0.clone().invert());

export function createInjuries({ avatar, flesh, U }) {
  const hide = createSkin([flesh.body, flesh.head]), mine = createSkin(avatar.skins), thin = createSkin(avatar.low), me = mine.coat(); avatar.real.wear(me.geos); avatar.refl.wear(me.geos);
  const q = new Q(), t = new V3(), ab = new V3(), ap = new V3(), leaks = []; let dry = 0, tick = 0;
  const toRest = (p, x, out = new V3()) => out.copy(x).sub(p.pos).applyQuaternion(q.copy(p.q).invert()).applyQuaternion(DOLL.parts[p.no].r0).add(DOLL.parts[p.no].c);
  const toWorld = (p, x, out = new V3()) => out.copy(x).sub(DOLL.parts[p.no].c).applyQuaternion(INV[p.no]).applyQuaternion(p.q).add(p.pos);
  const dirWorld = (p, n, out = new V3()) => out.copy(n).applyQuaternion(INV[p.no]).applyQuaternion(p.q), dirRest = (p, n, out = new V3()) => out.copy(n).applyQuaternion(q.copy(p.q).invert()).applyQuaternion(DOLL.parts[p.no].r0);
  // the player as a few fat lines, each riding on one bone
  const arm = (a, i) => [{ b: 2 + i * 14, A: a.S, B: a.E, r: .064 }, { b: 3 + i * 14, A: a.E, B: a.W, r: .050 }, { b: 6 + i * 14, A: a.W, B: a.W.clone().addScaledVector(a.F, .10), r: .042 }];
  const caps = () => [{ b: 30, A: new V3(0, .02, .03), B: new V3(0, -.02, .02), r: .128 }, { b: 0, A: new V3(0, -.19, .07), B: new V3(0, -.36, .07), r: .135 }, { b: 1, A: new V3(0, -.36, .06), B: new V3(0, -.47, .06), r: .142 }, ...avatar.arms.flatMap(arm)].map((c, i) => ({ ...c, no: [1, 0, 0, 2, 3, 4, 5, 6, 7][i], wa: new V3(), wb: new V3(), m: new THREE.Matrix4(), inv: null }));
  const dist = (p, a, b) => { ab.copy(b).sub(a); ap.copy(p).sub(a); const f = Math.max(0, Math.min(1, ap.dot(ab) / (ab.lengthSq() || 1))); return ap.addScaledVector(ab, -f).length(); };
  /* The body of somebody who plays: fat lines riding on the bones, for touching and hitting, and `doll.parts`, which can be
     hurt just like a ragdoll's. `heal` starts over with a clean skin, and whatever was stuck in the old one goes. */
  function makeBody(skel, u, coat) {
    const list = caps(), rot = new THREE.Matrix4(), was = new V3(), l = new V3(); const parts = DOLL.parts.map((d, no) => ({ no, K: d.K, pos: new V3(), q: new Q(), vel: new V3(), doll: null, fresh: true }));
    const B = {
      caps: list, parts, doll: null, alive: true,
      heal() { if (B.doll) B.doll.gone = true; coat.wash(); u.uCutA.value.forEach(v => v.w = 0); B.doll = { gone: false, parts, breaks: [], low: {}, player: true, skin: { u, coat, cuts: 0 } }; for (const p of parts) p.doll = B.doll; B.sore = 0; },
      follow(dt) {
        for (const c of list) { c.m.multiplyMatrices(skel.bones[c.b].matrixWorld, skel.boneInverses[c.b]); c.inv = null; c.wa.copy(c.A).applyMatrix4(c.m); c.wb.copy(c.B).applyMatrix4(c.m); if (c.b === 1) continue; const p = parts[c.no], d = DOLL.parts[c.no]; was.copy(p.pos); p.pos.copy(d.c).applyMatrix4(c.m); p.q.setFromRotationMatrix(rot.extractRotation(c.m)).multiply(d.r0); if (dt > 0) p.vel.lerp(l.copy(p.pos).sub(was).divideScalar(p.fresh ? 1e9 : Math.max(dt, .004)).clampLength(0, 8), .4); p.fresh = false; }
        if (B.doll && (B.sore += dt) > 25 && coat.worn) B.heal();
      },
      // how far a point is from the skin, and which part is nearest
      near(x) { let d = 9, c = null; for (const k of list) { const e = dist(x, k.wa, k.wb) - k.r; if (e < d) { d = e; c = k; } } return { d, c }; },
      ray(from, dir, far) { if (from.distanceTo(parts[0].pos) > far + 1.5) return null; const x = new V3(); let s = 0; for (let i = 0; i < 48 && s < far; i++) { const h = B.near(x.copy(from).addScaledVector(dir, s)); if (h.d < .004) return { dist: s, point: x, no: h.c.no, rest: B.rest(h.c, x) }; s += h.d; } return null; },
      rest(c, x) { c.inv ??= c.m.clone().invert(); return x.clone().applyMatrix4(c.inv); }, world(no, rest, out = new V3()) { return out.copy(rest).applyMatrix4(list.find(c => c.no === no).m); },
    }; B.heal(); return B;
  }
  const self = makeBody(avatar.skeleton, U, me), body = self.caps;
  const cut = (s, p, d, len, width) => { const k = s.cuts++ % CUTS; s.u.uCutA.value[k].set(p.x, p.y, p.z, len); s.u.uCutB.value[k].set(d.x, d.y, d.z, width); };
  const leak = (s, p, at, n, life, rate) => { if (leaks.length > 40) leaks.shift(); leaks.push({ s, doll: p.doll, p, src: at.clone(), n0: n.clone(), at: at.clone(), n: n.clone(), life, full: life, rate, t: 0, side: R1() * .5 }); };
  const others = []; // the bodies of the other players in sight
  let dolls = null, list = [], spill = () => {}, wet = () => {}; const slot = d => d.skin ?? dolls.pool.find(s => s.doll === d);
  const spray = (p, at, n, count, speed) => { const w = toWorld(p, at), d = dirWorld(p, n); for (let i = 0; i < count; i++) spill(w.clone().addScaledVector(d, .008), d.clone().multiplyScalar(speed * (.3 + R())).add(t.set(R1(), .4 + R1() * .6, R1()).multiplyScalar(speed * .5)), .0014 + R() * R() * .0045, p.doll); };
  return {
    hide, me, self, makeBody, others, thinCoat: () => thin.coat(), toRest, coat: () => hide.coat(), start(d, s, w) { dolls = d; spill = s; wet = w; },
    clean() { self.heal(); for (const b of others) b.heal(); },
    clear(s) { s.coat.wash(); s.cuts = 0; s.u.uCutA.value.forEach(v => v.w = 0); },
    // a blow leaves a bruise that darkens with every knock. It never cuts
    hurt(p, at, power) {
      const s = slot(p.doll); if (!s) return; const c = hide.closest(toRest(p, at), .11); if (!c) return; const side = t.set(R1(), R1(), R1()).cross(c.n).normalize().clone();
      s.coat.paint(c.p, .042 + .040 * power, BRUISE, .24 + .55 * power, c.n); s.coat.paint(side.clone().multiplyScalar(.022 + R() * .02).add(c.p), .026 + .03 * power, BRUISE, .15 + .45 * power, c.n);
    },
    // the skin where a snapped bone comes through. returns where, in the part's own space
    hole(br) {
      const p = br.a, s = slot(p.doll), n = br.out.clone().applyQuaternion(DOLL.parts[p.no].r0), c = hide.closest(DOLL.parts[p.no].c.clone().addScaledVector(n, .048), .06); if (!s || !c) return; const along = new V3(0, 1, 0).applyQuaternion(DOLL.parts[p.no].r0);
      cut(s, c.p, along, .034, .0150); cut(s, n.clone().cross(along).multiplyScalar(.008).add(c.p), n.clone().cross(along).addScaledVector(along, .4).normalize(), .024, .0050); s.coat.paint(c.p, .060, BRUISE, .95); s.coat.paint(c.p, .046, BLOOD, .75); s.coat.paint(DOLL.parts[p.no].c, .085, BRUISE, .45); for (let i = 0; i < 4; i++) leak(s, p, along.clone().multiplyScalar(R1() * .02).add(c.p), c.n, 8 + R() * 6, i ? 0 : 14); spray(p, c.p, c.n, 46, 1.9);
    },
    // a pellet goes in: a small round hole, or a great crater where many went in together. returns where, in rest space
    pellet(p, rest, crater, quiet) {
      const s = slot(p.doll), c = hide.closest(rest, .09); if (!s || !c) return null; const d = t.set(R1(), R1(), R1()).cross(c.n).normalize().clone(); p.doll.gored = true;
      if (crater) { const w = p.no > 1 ? .023 : .031; cut(s, c.p, d, w * 1.15, w); for (let i = 0; i < 3; i++) { const a = d.clone().applyAxisAngle(c.n, i * 2.1 + R()); cut(s, a.clone().multiplyScalar(w * .9).add(c.p), a, w * (.8 + R() * .6), .006 + R() * .004); } s.coat.paint(c.p, .13, BLOOD, .9, c.n); s.coat.paint(c.p, .11, GRAZE, .8, c.n); if (!quiet) for (let i = 0; i < 6; i++) leak(s, p, d.clone().multiplyScalar(R1() * .03).add(c.p), c.n, 9 + R() * 6, i > 1 ? 0 : 18); }
      else { cut(s, c.p, d, .0125, .0090); s.coat.paint(c.p, .045, BLOOD, .75, c.n); s.coat.paint(c.p, .035, BRUISE, .8, c.n); if (!quiet) leak(s, p, c.p, c.n, 7 + R() * 5, 6); } return c;
    },
    // where something that went in at `rest`, flying `dir` through the world, comes out again
    through(p, rest, dir) { const d = dirRest(p, dir), c = hide.closest(rest.clone().addScaledVector(d, p.no > 1 ? .09 : .25), .12); return c && c.n.dot(d) > .1 ? c.p : null; },
    // a fist on a living player: a bruise that darkens with every knock, and blood when it was a hard one
    beaten(p, rest, power) {
      const s = slot(p.doll), c = hide.closest(rest, .09); if (!s || !c) return; const side = t.set(R1(), R1(), R1()).cross(c.n).normalize().clone();
      s.coat.paint(c.p, .046 + .030 * power, BRUISE, .38 + .5 * power, c.n); s.coat.paint(side.multiplyScalar(.02 + R() * .02).add(c.p), .028 + .026 * power, BRUISE, .25 + .4 * power, c.n);
      if (power > .5) s.coat.paint(c.p, .018 + .022 * power, BLOOD, .6 * power, c.n);
    },
    // the jaw gives: split cheeks, blood from the mouth
    jaw(j) { const s = slot(j.doll); if (!s) return; for (const x of [-.055, -.03, 0, .03, .055]) s.coat.paint(new V3(x, -.075, -.055), .034, BLOOD, .6); for (const x of [-1, 1]) { s.coat.paint(new V3(x * .07, -.07, -.02), .05, BRUISE, .7); const c = hide.closest(t.set(x * .03 * R(), -.088, -.07), .05); if (c) leak(s, j.a, c.p, c.n, 8 + R() * 5, 9); } spray(j.a, new V3(0, -.075, -.075), new V3(0, -.2, -1).normalize(), 30, 1.5); },
    // some of what sprays out near you is meant for you: a velocity that gets there, or null
    towards(from) { if (!self.alive) return null; const c = body[Math.floor(R() * body.length)]; if (c.wa.distanceToSquared(from) > 2.9) return null; const T = .16 + R() * .22, to = c.wa.clone().lerp(c.wb, R()).add(t.set(R1(), R1(), R1()).multiplyScalar(.06)); return to.sub(from).divideScalar(T).add(t.set(0, 4.9 * T, 0)).clampLength(0, 8); },
    // has this drop landed on somebody?
    lands(b) {
      if (self.alive && !(b.doll === self.doll && b.age < .25) && b.pos.distanceToSquared(body[1].wa) < 1) for (const c of body) if (dist(b.pos, c.wa, c.wb) < c.r) { c.inv ??= c.m.clone().invert(); const h = mine.closest(t.copy(b.pos).applyMatrix4(c.inv), .07); if (!h) continue; me.paint(h.p, .013 + b.r * (3.5 + R() * 4), BLOOD, .5 + R() * .4, h.n); if (b.r > .0035) wet('plop', b.pos, .25); return true; }
      for (const p of list) { if (p.doll === b.doll && b.age < .22 || p.pos.distanceToSquared(b.pos) > .05) continue; const [r, h] = p.K.shapes[0].h, y = Math.max(0, h - r), [ox, o] = p.K.shapes[0].p; ap.copy(b.pos).sub(p.pos).applyQuaternion(q.copy(p.q).invert()); ap.x -= ox; ap.y -= o; ap.y -= Math.max(-y, Math.min(y, ap.y)); if (ap.length() > r + .004) continue;
        const s = slot(p.doll), c = s && hide.closest(toRest(p, b.pos), .06); if (!c) continue; s.coat.paint(c.p, .014 + b.r * (3.5 + R() * 4), BLOOD, .45 + R() * .4, c.n); return true; }
      return false;
    },
    update(dt, physics) {
      self.follow(dt); list = physics.props.filter(p => p.doll); for (const b of others) list.push(...b.parts); if ((dry += dt) > 1.2) { me.dry(2.6 * dry); dry = 0; }
      for (let i = leaks.length - 1; i >= 0; i--) { // blood finds its own way down over the skin
        const k = leaks[i]; k.life -= dt; if (k.life <= 0 || k.doll.gone) { leaks.splice(i, 1); continue; } if (k.rate && R() < dt * k.rate * k.life / k.full) spill(toWorld(k.p, k.src).addScaledVector(dirWorld(k.p, k.n0), .006), k.p.vel.clone().multiplyScalar(.6).addScaledVector(dirWorld(k.p, k.n0), .15), .0018 + R() * .003, k.doll);
        if ((k.t -= dt) > 0) continue; k.t = .05 + .05 * (1 - k.life / k.full); const g = dirRest(k.p, t.set(0, -1, 0)).clone(); g.addScaledVector(k.n, -g.dot(k.n)); const l = g.length(); k.side = k.side * .9 + R1() * .12; if (l > .12) k.at.addScaledVector(g, .0065 / l).addScaledVector(g.cross(k.n), k.side * .004 / l); const c = hide.closest(k.at, .035); if (c) { k.at.copy(c.p); k.n.copy(c.n); } k.s.coat.paint(k.at, .0125, BLOOD, .34, k.n);
      }
    },
  };
}
