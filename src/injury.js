// Bruises, cuts, trickles, and blood that lands on anyone in its way: ragdolls, and you.
import * as THREE from 'three';
import { DOLL } from './doll.js';
import { createSkin, BLOOD, BRUISE, GRAZE } from './skin.js';
const V3 = THREE.Vector3, Q = THREE.Quaternion, R = Math.random, R1 = () => R() * 2 - 1, CUTS = 6;
const INV = DOLL.parts.map(d => d.r0.clone().invert());

export function createInjuries({ avatar, flesh }) {
  const hide = createSkin([flesh.body, flesh.head]), mine = createSkin(avatar.skins), me = mine.coat(); avatar.real.wear(me.geos); avatar.refl.wear(me.geos);
  const q = new Q(), t = new V3(), ab = new V3(), ap = new V3(), leaks = []; let dry = 0, tick = 0;
  const toRest = (p, x, out = new V3()) => out.copy(x).sub(p.pos).applyQuaternion(q.copy(p.q).invert()).applyQuaternion(DOLL.parts[p.no].r0).add(DOLL.parts[p.no].c);
  const toWorld = (p, x, out = new V3()) => out.copy(x).sub(DOLL.parts[p.no].c).applyQuaternion(INV[p.no]).applyQuaternion(p.q).add(p.pos);
  const dirWorld = (p, n, out = new V3()) => out.copy(n).applyQuaternion(INV[p.no]).applyQuaternion(p.q), dirRest = (p, n, out = new V3()) => out.copy(n).applyQuaternion(q.copy(p.q).invert()).applyQuaternion(DOLL.parts[p.no].r0);
  // the player as a few fat lines, each riding on one bone
  const arm = (a, i) => [{ b: 2 + i * 14, A: a.S, B: a.E, r: .064 }, { b: 3 + i * 14, A: a.E, B: a.W, r: .050 }, { b: 6 + i * 14, A: a.W, B: a.W.clone().addScaledVector(a.F, .10), r: .042 }];
  const body = [{ b: 30, A: new V3(0, .02, .03), B: new V3(0, -.02, .02), r: .128 }, { b: 0, A: new V3(0, -.19, .07), B: new V3(0, -.36, .07), r: .135 }, { b: 1, A: new V3(0, -.36, .06), B: new V3(0, -.47, .06), r: .142 }, ...avatar.arms.flatMap(arm)].map(c => ({ ...c, wa: new V3(), wb: new V3(), m: new THREE.Matrix4(), inv: null }));
  const dist = (p, a, b) => { ab.copy(b).sub(a); ap.copy(p).sub(a); const f = Math.max(0, Math.min(1, ap.dot(ab) / (ab.lengthSq() || 1))); return ap.addScaledVector(ab, -f).length(); };
  const follow = () => { for (const c of body) { c.m.multiplyMatrices(avatar.skeleton.bones[c.b].matrixWorld, avatar.skeleton.boneInverses[c.b]); c.inv = null; c.wa.copy(c.A).applyMatrix4(c.m); c.wb.copy(c.B).applyMatrix4(c.m); } };
  const cut = (s, p, d, len, width) => { const k = s.cuts++ % CUTS; s.u.uCutA.value[k].set(p.x, p.y, p.z, len); s.u.uCutB.value[k].set(d.x, d.y, d.z, width); };
  const leak = (s, p, at, n, life, rate) => { if (leaks.length > 40) leaks.shift(); leaks.push({ s, doll: p.doll, p, src: at.clone(), n0: n.clone(), at: at.clone(), n: n.clone(), life, full: life, rate, t: 0, side: R1() * .5 }); };
  let dolls = null, list = [], spill = () => {}, wet = () => {}; const slot = d => dolls.pool.find(s => s.doll === d);
  const spray = (p, at, n, count, speed) => { const w = toWorld(p, at), d = dirWorld(p, n); for (let i = 0; i < count; i++) spill(w.clone().addScaledVector(d, .008), d.clone().multiplyScalar(speed * (.3 + R())).add(t.set(R1(), .4 + R1() * .6, R1()).multiplyScalar(speed * .5)), .0014 + R() * R() * .0045, p.doll); };
  return {
    hide, me, coat: () => hide.coat(), start(d, s, w) { dolls = d; spill = s; wet = w; },
    clean() { me.wash(); },
    clear(s) { s.coat.wash(); s.cuts = 0; s.u.uCutA.value.forEach(v => v.w = 0); s.u.uSock.value.set(0, 0); },
    // a blow: a bruise that darkens with every knock, a graze, and when it is hard enough the skin splits
    hurt(p, at, power) {
      const s = slot(p.doll); if (!s) return; const c = hide.closest(toRest(p, at), .11); if (!c) return; const side = t.set(R1(), R1(), R1()).cross(c.n).normalize().clone();
      s.coat.paint(c.p, .042 + .040 * power, BRUISE, .24 + .55 * power, c.n); s.coat.paint(side.clone().multiplyScalar(.022 + R() * .02).add(c.p), .026 + .03 * power, BRUISE, .15 + .45 * power, c.n);
      if (power > .28) s.coat.paint(side.clone().multiplyScalar(-.012).add(c.p), .022 + .030 * power, GRAZE, .20 + .45 * power, c.n);
      if (power < .34 || R() > .30 + power * .7) return; const len = .020 + R() * .026 * Math.min(1, power + .3); cut(s, c.p, side, len, .0026 + R() * .0018 + power * .0014); s.coat.paint(c.p, .024, BLOOD, .45, c.n);
      leak(s, p, c.p, c.n, 3 + power * 5, 5); if (R() < .5) leak(s, p, side.clone().multiplyScalar(len * .6).add(c.p), c.n, 2 + power * 3, 0); spray(p, c.p, c.n, 6 + Math.round(power * 22), .7 + power); wet('plop', p.pos, .6 + power * .4);
    },
    // the skin where a snapped bone comes through. returns where, in the part's own space
    hole(br) {
      const p = br.a, s = slot(p.doll), n = br.out.clone().applyQuaternion(DOLL.parts[p.no].r0), c = hide.closest(DOLL.parts[p.no].c.clone().addScaledVector(n, .048), .06); if (!s || !c) return; const along = new V3(0, 1, 0).applyQuaternion(DOLL.parts[p.no].r0);
      cut(s, c.p, along, .034, .0150); cut(s, n.clone().cross(along).multiplyScalar(.008).add(c.p), n.clone().cross(along).addScaledVector(along, .4).normalize(), .024, .0050); s.coat.paint(c.p, .060, BRUISE, .95); s.coat.paint(c.p, .046, BLOOD, .75); s.coat.paint(DOLL.parts[p.no].c, .085, BRUISE, .45); for (let i = 0; i < 4; i++) leak(s, p, along.clone().multiplyScalar(R1() * .02).add(c.p), c.n, 8 + R() * 6, i ? 0 : 14); spray(p, c.p, c.n, 46, 1.9);
    },
    socket(e) { const s = slot(e.doll); if (!s) return; s.u.uSock.value.setComponent(e.eye, 1); const at = new V3((e.eye ? -1 : 1) * .048, -.006, -.075), c = hide.closest(at, .06); if (!c) return; s.coat.paint(new V3(at.x, .016, -.07), .050, BRUISE, .55); s.coat.paint(at, .034, BLOOD, .7); for (let i = 0; i < 4; i++) leak(s, e.a, hide.closest(t.copy(at).add(new V3(R1() * .016, -.006, 0)), .06).p, c.n, 7 + R() * 6, i ? 0 : 6); spray(e.a, at, c.n, 22, 1.2); },
    // some of what sprays out near you is meant for you: a velocity that gets there, or null
    towards(from) { const c = body[Math.floor(R() * body.length)]; if (c.wa.distanceToSquared(from) > 2.9) return null; const T = .16 + R() * .22, to = c.wa.clone().lerp(c.wb, R()).add(t.set(R1(), R1(), R1()).multiplyScalar(.06)); return to.sub(from).divideScalar(T).add(t.set(0, 4.9 * T, 0)).clampLength(0, 8); },
    // has this drop landed on somebody?
    lands(b) {
      if (b.pos.distanceToSquared(body[1].wa) < 1) for (const c of body) if (dist(b.pos, c.wa, c.wb) < c.r) { c.inv ??= c.m.clone().invert(); const h = mine.closest(t.copy(b.pos).applyMatrix4(c.inv), .07); if (!h) continue; me.paint(h.p, .013 + b.r * (3.5 + R() * 4), BLOOD, .5 + R() * .4, h.n); if (b.r > .0035) wet('plop', b.pos, .25); return true; }
      for (const p of list) { if (p.doll === b.doll && b.age < .22 || p.pos.distanceToSquared(b.pos) > .05) continue; const [r, h] = p.K.shapes[0].h, y = Math.max(0, h - r), o = p.K.shapes[0].p[1]; ap.copy(b.pos).sub(p.pos).applyQuaternion(q.copy(p.q).invert()); ap.y -= o; ap.y -= Math.max(-y, Math.min(y, ap.y)); if (ap.length() > r + .004) continue;
        const s = slot(p.doll), c = s && hide.closest(toRest(p, b.pos), .06); if (!c) continue; s.coat.paint(c.p, .014 + b.r * (3.5 + R() * 4), BLOOD, .45 + R() * .4, c.n); return true; }
      return false;
    },
    update(dt, physics) {
      follow(); list = physics.props.filter(p => p.doll); if ((dry += dt) > 1.2) { me.dry(2.6 * dry); dry = 0; }
      for (let i = leaks.length - 1; i >= 0; i--) { // blood finds its own way down over the skin
        const k = leaks[i]; k.life -= dt; if (k.life <= 0 || k.doll.gone) { leaks.splice(i, 1); continue; } if (k.rate && R() < dt * k.rate * k.life / k.full) spill(toWorld(k.p, k.src).addScaledVector(dirWorld(k.p, k.n0), .006), k.p.vel.clone().multiplyScalar(.6).addScaledVector(dirWorld(k.p, k.n0), .15), .0018 + R() * .003, k.doll);
        if ((k.t -= dt) > 0) continue; k.t = .05 + .05 * (1 - k.life / k.full); const g = dirRest(k.p, t.set(0, -1, 0)).clone(); g.addScaledVector(k.n, -g.dot(k.n)); const l = g.length(); k.side = k.side * .9 + R1() * .12; if (l > .12) k.at.addScaledVector(g, .0065 / l).addScaledVector(g.cross(k.n), k.side * .004 / l); const c = hide.closest(k.at, .035); if (c) { k.at.copy(c.p); k.n.copy(c.n); } k.s.coat.paint(k.at, .0125, BLOOD, .34, k.n);
      }
    },
  };
}
