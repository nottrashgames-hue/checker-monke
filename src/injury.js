// Shot wounds, bruises, trickles, and blood that lands on anyone in its way: ragdolls, and you.
import * as THREE from 'three';
import { DOLL } from './doll.js';
import { createSkin, BLOOD, BRUISE } from './skin.js';
import { Wounds } from './wounds.js';
import { through } from './anatomy.js';
const V3 = THREE.Vector3, Q = THREE.Quaternion, R = Math.random, R1 = () => R() * 2 - 1;
const INV = DOLL.parts.map(d => d.r0.clone().invert());

export function createInjuries({ avatar, U }) {
  const hide = createSkin(avatar.skins), me = hide.coat(), EYES = [1, -1].map(s => new V3(avatar.eye.c[0] * s, avatar.eye.c[1], avatar.eye.c[2])); avatar.real.wear(me.geos); avatar.refl.wear(me.geos);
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
    const list = caps(), wounds = new Wounds(u), rot = new THREE.Matrix4(), was = new V3(), l = new V3(); const parts = DOLL.parts.map((d, no) => ({ no, K: d.K, pos: new V3(), q: new Q(), vel: new V3(), doll: null, fresh: true }));
    const B = {
      caps: list, parts, doll: null, alive: true, uOff(o) { u.uOff.value.set(o[0], o[1], 0); }, eyes: [], wounds,
      heal() { if (B.doll) B.doll.gone = true; coat.wash(); const off = B.doll?.off ?? [9, 9]; wounds.clear(); u.uOff.value.set(off[0], off[1], 0); B.eyes.forEach(I => I.eyes.forEach(e => e.visible = true)); B.doll = { gone: false, parts, off, torn: [0, 0], player: true, skin: { u, coat, wounds, blind: [false, false], eyes: B.eyes } }; B.doll.skin.of = B.doll; for (const p of parts) p.doll = B.doll; B.sore = 0; },
      follow(dt) {
        for (const c of list) { c.m.multiplyMatrices(skel.bones[c.b].matrixWorld, skel.boneInverses[c.b]); c.inv = null; c.wa.copy(c.A).applyMatrix4(c.m); c.wb.copy(c.B).applyMatrix4(c.m); if (c.no > 1) { const t = B.doll.off[c.no > 4 ? 1 : 0] - (c.no - 2) % 3 * .31; c.gone = t <= .02; if (t > 0 && t < .31) c.wb.copy(c.wa).lerp(l.copy(c.B).applyMatrix4(c.m), t / .31); } if (c.b === 1) continue; const p = parts[c.no], d = DOLL.parts[c.no]; was.copy(p.pos); p.pos.copy(d.c).applyMatrix4(c.m); p.q.setFromRotationMatrix(rot.extractRotation(c.m)).multiply(d.r0); if (dt > 0) p.vel.lerp(l.copy(p.pos).sub(was).divideScalar(p.fresh ? 1e9 : Math.max(dt, .004)).clampLength(0, 8), .4); p.fresh = false; p.cut = !!c.gone; }
        if (B.doll && (B.sore += dt) > 90 && !B.keep && (coat.worn || wounds.list.length)) B.heal();
      },
      // how far a point is from the skin, and which part is nearest
      near(x) { let d = 9, c = null; for (const k of list) { if (k.gone) continue; const e = dist(x, k.wa, k.wb) - k.r; if (e < d) { d = e; c = k; } } return { d, c }; },
      ray(from, dir, far) { if (from.distanceTo(parts[0].pos) > far + 1.5) return null; const x = new V3(); let s = 0; for (let i = 0; i < 48 && s < far; i++) { const h = B.near(x.copy(from).addScaledVector(dir, s)); if (h.d < .004) return { dist: s, point: x, no: h.c.no, rest: B.rest(h.c, x) }; s += h.d; } return null; },
      rest(c, x) { c.inv ??= c.m.clone().invert(); return x.clone().applyMatrix4(c.inv); }, world(no, rest, out = new V3()) { return out.copy(rest).applyMatrix4(list.find(c => c.no === no).m); },
    }; B.heal(); return B;
  }
  const self = makeBody(avatar.skeleton, U, me), body = self.caps;
  const leak = (s, p, at, n, life, rate) => { if (leaks.length > 40) leaks.shift(); leaks.push({ s, doll: p.doll, p, src: at.clone(), n0: n.clone(), at: at.clone(), n: n.clone(), life, full: life, rate, t: 0, side: R1() * .5 }); };
  const others = []; // the bodies of the other players in sight
  let dolls = null, list = [], spill = () => {}, wet = () => {}; const slot = d => d.skin ?? dolls.pool.find(s => s.doll === d);
  const spray = (p, at, n, count, speed) => { const w = toWorld(p, at), d = dirWorld(p, n); for (let i = 0; i < count; i++) spill(w.clone().addScaledVector(d, .008), d.clone().multiplyScalar(speed * (.3 + R())).add(t.set(R1(), .4 + R1() * .6, R1()).multiplyScalar(speed * .5)), .0014 + R() * R() * .0045, p.doll); };
  const slots = () => [self.doll.skin, ...others.map(b => b.doll.skin), ...(dolls?.pool.filter(s => s.doll) ?? [])], seedOf = p => { const x = Math.sin(p.x * 127.1 + p.y * 311.7 + p.z * 74.7) * 43758.5453; return x - Math.floor(x); };
  const blind = (s, i) => { if (s.blind[i]) return; s.blind[i] = true; s.eyes.forEach(I => I.eyes[i].visible = false); s.wounds.add({ p: EYES[i].clone().add(t.set(0, 0, -.012)), dir: new V3(0, 0, 1), R: .021, depth: .034, bone: .02, organ: .02, crater: true, reach: .050, no: 1, n: new V3(0, 0, -1) }); };
  /* One hole, in the rest pose: a bullet's, or the crater many pellets made together (n of them). What it opens depends on what
     is under it: the shader draws that. Bone and organs hold out longer than flesh, so they show. returns { p, n, out: { p, n }, what } */
  const pierce = (s, no, rest, dir, n) => {
    const c = hide.closest(rest, .09); if (!c) return null; const d = dir.clone().lerp(t.copy(c.n).negate(), .35).normalize(), limb = no > 1, big = n > 2, path = no === 1 ? through(c.p, dir, .22) : {}, brain = path.brain > .02, seed = seedOf(c.p);
    const what = no === 1 ? (brain ? 'brain' : 'face') : limb ? 'arm' : c.p.y < -.385 ? 'belly' : 'chest', K = { brain: [.055, .008, .012], face: [.046, .019, .012], arm: [.060, .024, .02], belly: [.050, .012, .020], chest: [.052, .015, .020] }[what], size = big ? Math.min(.044, .0135 * Math.sqrt(n)) * (limb ? .82 : what === 'face' ? .92 : 1) : .0045 + seed * .0012;
    s.wounds.add(big ? { p: c.p, dir: d, R: size, depth: K[0], bone: K[1], organ: K[2], crater: true, reach: size * 1.6 + .030, seed, no, n: c.n } : { p: c.p, dir: d, R: size, depth: limb ? .05 : .11, bone: .0014, organ: .0014, crater: false, reach: .017 + seed * .008, seed, no, n: c.n });
    const e = !big || brain || limb ? hide.closest(c.p.clone().addScaledVector(dir, limb ? .095 : no ? .21 : .19), .12) : null; let out = null;
    if (e && e.n.dot(dir) > .1 && e.p.distanceTo(c.p) > .04) { out = e; const R = brain && big ? .050 : big ? size * .9 : .0085 + seed * .003; s.wounds.add({ p: e.p, dir: e.n.clone().negate(), R, depth: big ? .066 : .03, bone: big ? (limb ? .02 : .006) : .003, organ: big ? .004 : .003, crater: big, reach: big ? R + .045 : .028, seed: 1 - seed, no, n: e.n }); }
    if (no === 1) EYES.forEach((x, i) => { if (x.distanceTo(c.p) < (big ? size + .020 : .030)) blind(s, i); }); s.coat.paint(c.p, big ? size + .035 : .024, BRUISE, big ? .55 : .5, c.n); return { p: c.p, n: c.n, out, what, size };
  };
  // hits that landed close together act as one: [{ rest, dir, n }]
  const cluster = L => {
    const left = [...L], out = []; while (left.length) { let best = null; for (const h of left) { const near = left.filter(x => x.rest.distanceTo(h.rest) < .042); if (!best || near.length > best.length) best = near; } if (best.length < 3) { for (const h of left) out.push({ rest: h.rest, dir: h.dir, n: 1 }); break; }
      const m = new V3(), d = new V3(); for (const h of best) { m.add(h.rest); d.add(h.dir); left.splice(left.indexOf(h), 1); } m.divideScalar(best.length); d.normalize(); out.push({ rest: m, dir: d, n: best.length }); best.sort((a, b) => b.rest.distanceTo(m) - a.rest.distanceTo(m)); for (const h of best.slice(0, 2)) out.push({ rest: h.rest.clone().addScaledVector(t.copy(h.rest).sub(m).setLength(.030 + .02 * seedOf(h.rest)), 1), dir: d, n: 1, stray: true }); } return out.slice(0, 9);
  };
  return {
    hide, me, self, makeBody, others, coat: () => hide.coat(avatar.low), slots, toRest, toWorld, dirWorld, dirRest, cluster, slot, start(d, s, w) { dolls = d; spill = s; wet = w; },
    clean() { self.heal(); for (const b of others) b.heal(); },
    clear(s) { s.coat.wash(); s.wounds.clear(); s.jaw = null; s.blind = [false, false]; },
    // a blow leaves a bruise that darkens with every knock. It never cuts
    hurt(p, at, power) {
      const s = slot(p.doll); if (!s) return; const c = hide.closest(toRest(p, at), .11); if (!c) return; const side = t.set(R1(), R1(), R1()).cross(c.n).normalize().clone();
      s.coat.paint(c.p, .042 + .040 * power, BRUISE, .24 + .55 * power, c.n); s.coat.paint(side.clone().multiplyScalar(.022 + R() * .02).add(c.p), .026 + .03 * power, BRUISE, .15 + .45 * power, c.n);
    },
    // shot: `dir` in the rest pose. returns what `pierce` does
    wound(p, rest, dir, n, quiet) {
      const s = slot(p.doll); if (!s) return null; const c = pierce(s, p.no, rest, dir, n); if (!c) return null; if (!quiet) for (let i = 0; i < (n > 2 ? 4 : 1); i++) leak(s, p, t.set(R1(), R1(), R1()).multiplyScalar(n > 2 ? c.size * .7 : 0).add(c.p).clone(), c.n, 8 + R() * 6, i ? 0 : n > 2 ? 16 : 6); return c;
    },
    mark: pierce,
    // a fist on a living player: a bruise that darkens with every knock, and blood when it was a hard one
    beaten(p, rest, power) {
      const s = slot(p.doll), c = hide.closest(rest, .09); if (!s || !c) return; const side = t.set(R1(), R1(), R1()).cross(c.n).normalize().clone();
      s.coat.paint(c.p, .046 + .030 * power, BRUISE, .38 + .5 * power, c.n); s.coat.paint(side.multiplyScalar(.02 + R() * .02).add(c.p), .028 + .026 * power, BRUISE, .25 + .4 * power, c.n);
      if (power > .5) s.coat.paint(c.p, .018 + .022 * power, BLOOD, .6 * power, c.n);
    },
    // some of what sprays out near you is meant for you: a velocity that gets there, or null
    towards(from) { if (!self.alive) return null; const c = body[Math.floor(R() * body.length)]; if (c.wa.distanceToSquared(from) > 2.9) return null; const T = .16 + R() * .22, to = c.wa.clone().lerp(c.wb, R()).add(t.set(R1(), R1(), R1()).multiplyScalar(.06)); return to.sub(from).divideScalar(T).add(t.set(0, 4.9 * T, 0)).clampLength(0, 8); },
    // has this drop landed on somebody?
    lands(b) {
      if (self.alive && !(b.doll === self.doll && b.age < .25) && b.pos.distanceToSquared(body[1].wa) < 1) for (const c of body) if (!c.gone && dist(b.pos, c.wa, c.wb) < c.r) { c.inv ??= c.m.clone().invert(); const h = hide.closest(t.copy(b.pos).applyMatrix4(c.inv), .07); if (!h) continue; me.paint(h.p, .013 + b.r * (3.5 + R() * 4), BLOOD, .5 + R() * .4, h.n); if (b.r > .0035) wet('plop', b.pos, .25); return true; }
      for (const p of list) { if (p.cut || p.doll === b.doll && b.age < .22 || p.pos.distanceToSquared(b.pos) > .05) continue; const [r, h] = p.K.shapes[0].h, y = Math.max(0, h - r), [ox, o] = p.K.shapes[0].p; ap.copy(b.pos).sub(p.pos).applyQuaternion(q.copy(p.q).invert()); ap.x -= ox; ap.y -= o; ap.y -= Math.max(-y, Math.min(y, ap.y)); if (ap.length() > r + .004) continue;
        const s = slot(p.doll), c = s && hide.closest(toRest(p, b.pos), .06); if (!c) continue; s.coat.paint(c.p, .014 + b.r * (3.5 + R() * 4), BLOOD, .45 + R() * .4, c.n); return true; }
      return false;
    },
    update(dt, physics) {
      self.follow(dt); for (const s of slots()) { const on = s.wounds.list.some(w => w.no === 1); s.holed = on; if (!on) s.jaw = null; }
      list = physics.props.filter(p => p.doll); for (const b of others) list.push(...b.parts); if ((dry += dt) > 1.2) { me.dry(2.6 * dry); dry = 0; } for (const s of slots()) if (s.wounds.list.length) s.wounds.flow(dt, (w, out) => { const p = (s.doll ?? s.of).parts[w.no]; dirRest(p, out.set(0, -1, 0), out); out.addScaledVector(w.n, -out.dot(w.n)); if (out.lengthSq() < .01) out.set(w.n.y, -w.n.x, w.n.z * .1 + .01); out.normalize(); });
      for (let i = leaks.length - 1; i >= 0; i--) { // blood finds its own way down over the skin
        const k = leaks[i]; k.life -= dt; if (k.life <= 0 || k.doll.gone) { leaks.splice(i, 1); continue; } if (k.rate && R() < dt * k.rate * k.life / k.full) spill(toWorld(k.p, k.src).addScaledVector(dirWorld(k.p, k.n0), .006), k.p.vel.clone().multiplyScalar(.6).addScaledVector(dirWorld(k.p, k.n0), .15), .0018 + R() * .003, k.doll);
        if ((k.t -= dt) > 0) continue; k.t = .05 + .05 * (1 - k.life / k.full); const g = dirRest(k.p, t.set(0, -1, 0)).clone(); g.addScaledVector(k.n, -g.dot(k.n)); const l = g.length(); k.side = k.side * .9 + R1() * .12; if (l > .12) k.at.addScaledVector(g, .0065 / l).addScaledVector(g.cross(k.n), k.side * .004 / l); const c = hide.closest(k.at, .035); if (c) { k.at.copy(c.p); k.n.copy(c.n); } k.s.coat.paint(k.at, .0125, BLOOD, .34, k.n);
      }
    },
  };
}
