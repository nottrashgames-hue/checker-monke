// What players do to each other: shoot, punch, shove, grab and drag, and what that does to you. Whoever does it says so; the
// one it is done to works out the damage and how far they fly, so nobody else ever moves your head for you.
import * as THREE from 'three';
import { goodHits, packHits, wayRest } from './sync.js';
import { Health, TORN } from './health.js';
import { CUT } from './doll.js';
import { armT } from './anatomy.js';
const V3 = THREE.Vector3, Q = THREE.Quaternion, R = Math.random;
const FAR = 40;                                                         // how far a shot reaches. What each gun does is in KINDS
const DEAD = 4, SAFE = 1.5;                                             // seconds down, and seconds safe after. What a wound does to you is in health.js
const PULL = 260, SLACK = .12, LET_GO = .95;                            // how hard a grip drags, how far a hand is shown from what it holds, and when it slips off
const good = (a, max) => Array.isArray(a) && a.length === 3 && a.every(x => typeof x === 'number' && Math.abs(x) <= max) ? new V3(...a) : null, round = v => v.toArray().map(x => +x.toFixed(3));

export function createFight({ physics, items, players, sync, loco, camera, sfx, buzz, loud, side, tell, me, respawn, nameOfNo, hand, ropes }) {
  const { gore, injury } = items, self = injury.self, t1 = new V3(), t2 = new V3(), clutch = [null, null], holders = new Map(), last = new Map(), shove = new Map(), swung = [0, 0], struck = new Map(); let T = 0, sent = 0, claps = 0;
  const H = new Health(), S = { dead: 0, safe: 0, flash: 0, by: '', get down() { return H.down; } }; let thump0 = 0, gasp = 0, soaked = 0;
  const online = () => sync.on, body = no => { const p = players.all.get(no); return p?.on ? p : null; }, playing = () => !me().menu && !S.dead; self.keep = true;
  const often = (no, what, ms) => { const k = no + what, now = performance.now(); if (now - (last.get(k) ?? -1e9) < ms) return false; last.set(k, now); return true; };

  /* ---- red at the edges, and the words while you are down ---- */
  const hue = { uHurt: { value: 0 }, uDead: { value: 0 }, uDark: { value: 0 }, uBeat: { value: 0 } }, veil = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: hue, transparent: true, depthTest: false, depthWrite: false, vertexShader: 'varying vec2 p; void main(){ p=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position.xy*1.6,-.5,1.); }', fragmentShader: 'varying vec2 p; uniform float uHurt,uDead,uDark,uBeat; void main(){ float r=length(p); float a=max(uHurt*smoothstep(.15,.75,r), uDead*.86), k=uDark*(1.+.10*uBeat), d=smoothstep(1.05-k*1.05,1.45-k*1.30,r+k*.25)*smoothstep(0.,.12,k); if(d>a){ gl_FragColor=vec4(vec3(.012,0.,.002),min(.97,d)); return; } if(a<.004) discard; gl_FragColor=vec4(mix(vec3(.42,0.,.005),vec3(.05,0.,.002),uDead),a);\n#include <colorspace_fragment>\n}' }));
  veil.frustumCulled = false; veil.renderOrder = 90; veil.visible = false; const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 256; const g = cv.getContext('2d'), tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; const words = new THREE.Mesh(new THREE.PlaneGeometry(.8, .2), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false })); words.position.set(0, 0, -1); words.renderOrder = 91; words.visible = false; camera.add(veil, words); let said = '';
  const say = (a, b) => { if (said === a + b) return; said = a + b; g.clearRect(0, 0, 1024, 256); g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = '400 84px "Lilita One", Impact, sans-serif'; g.fillText(a, 512, 100, 1000); g.font = '800 50px Nunito, "Trebuchet MS", sans-serif'; g.fillText(b, 512, 190, 1000); tex.needsUpdate = true; };

  /* ---- being hurt ---- */
  // `recent` and `knocks` are what your body will show when it drops: hits in the rest pose, a list for every shot
  let recent = [], knocks = []; const pain = (k, from, push) => { S.flash = Math.min(1, S.flash + k); if (from !== undefined) S.by = nameOfNo(from); for (const i of [0, 1]) buzz(i, Math.min(1, .3 + k), 60 + k * 90); if (push) loco.kick(push); };
  const safe = () => !playing() || S.safe > 0;
  function shotAt(hits, from, push) { // hits with the way they flew as seen in the world
    if (safe()) return false; const old = hits.map(h => ({ ...h, dir: wayRest(self.parts[h.no], h.dir) })); gore.shot(self.doll, old); self.sore = 0; recent.push(old); if (recent.length > 12) recent.shift(); H.shot(old); pain(.25 + hits.length * .12, from, push);
    for (const side of [0, 1]) if (H.off[side] > 5 && H.arm[side] >= TORN) lose(side, cutAt(old, side)); for (const i of [0, 1]) if (H.useless(i)) unhand(i); if (H.dead) die(push); return true;
  }
  function blow(no, power, from, push) { if (safe()) return false; H.blow(no, power); pain(power * .6, from, push); if (H.down) for (const i of [0, 1]) unhand(i); if (H.dead) die(push); return true; }
  // where an arm gives way: the middle of what hit it
  const cutAt = (hits, side) => { const L = hits.filter(h => h.no > 1 && (h.no > 4 ? 1 : 0) === side); return Math.max(CUT[0], Math.min(CUT[1], L.length ? L.reduce((s, h) => s + armT(h.rest), 0) / L.length : .3)); };
  const unhand = i => { letGo(i); if (physics.holds[i]) physics.release(i); ropes().release(i); };
  function lose(side, t) {
    const at = self.world(2 + side * 3 + (t < .31 ? 0 : 1), stumpAt(side, t)); unhand(side); ropes().free(sync.me); H.loseArm(side, t, stumpAt(side, t)); self.doll.off[side] = t; self.uOff(self.doll.off); gore.off(self.doll, side, t); physics.dropArm(self.parts, side, t, loco.vel.clone().add(t1.set((side ? -1 : 1) * 1.2, 1.6, 0)), { tint: me().look, log: armLog(side) }); sfx.snap(1, side ? -.5 : .5); buzz(side, 1, 300);
  }
  const stumpAt = (side, t) => new V3((side ? -1 : 1) * (.142 + .6816 * t), -.215 - .7317 * t, .072), armLog = side => recent.map(L => L.filter(h => h.no > 1 && (h.no > 4 ? 1 : 0) === side)).filter(L => L.length).map(packHits);
  // a ragdoll's arm that has taken enough. `last` are the hits that did it
  function tearOff(doll, last) { for (const side of [0, 1]) if (doll.off[side] > 5 && doll.torn[side] >= TORN) { const L = last.filter(h => h.no > 1 && (h.no > 4 ? 1 : 0) === side); if (!L.length) continue; const t = cutAt(L, side), k = 3 + side * 3, vel = doll.parts[k].vel.clone().add(t1.copy(L[0].dir).multiplyScalar(2.2)).add(t2.set(0, 1.3, 0)), log = (doll.log ?? []).filter(x => Array.isArray(x[0])).map(x => x.filter(h => h[0] > 1 && (h[0] > 4 ? 1 : 0) === side)).filter(x => x.length).slice(-8); physics.dropArm(doll.parts, side, t, vel, { tint: doll.tint, look: doll.look, log }); physics.sever(doll, side, t); } }
  function die(push) {
    S.dead = DEAD; letGo(0); letGo(1); holders.clear(); physics.release(0); physics.release(1); ropes().release(0); ropes().release(1); ropes().free(sync.me);
    const pose = self.parts.map(p => ({ pos: p.pos.clone(), q: p.q.clone(), vel: p.vel.clone().clampLength(0, 4).add(loco.vel.clone().clampLength(0, 6)).add(t1.set(0, .4, 0)) })), p = physics.spawn('doll', pose[0].pos, new Q(), { pose, tint: me().look }); p.doll.parts.forEach(x => x.born -= 9); // your body stays behind, just as it was
    p.doll.quietOff = true; H.off.forEach((t, i) => t < 5 && physics.sever(p.doll, i, t)); for (const L of recent) sync.shot(p, L, true); p.doll.torn = [0, 0]; for (const k of knocks) { const b = p.doll.parts[k.no], at = self.world(k.no, k.rest); physics.onBruise?.(b, at, k.power); physics.onHurt?.(b, at, k.power); } recent = []; knocks = []; self.alive = false; mend(); loco.vel.set(0, 0, 0); sfx.flesh(1, 0);
  }
  const mend = () => { self.doll.off = [9, 9]; self.heal(); self.uOff(self.doll.off); };
  function revive() { S.dead = 0; H.reset(); S.safe = SAFE; S.flash = 0; S.by = ''; recent = []; knocks = []; self.alive = true; mend(); respawn(); }
  // whether a wound of mine has a hand on it: mine or a friend's
  const pressed = w => { const at = self.world(w.no, w.at, t2); if (!at) return false; for (const i of [0, 1]) if (!H.useless(i) && (w.no < 2 || (w.no > 4 ? 1 : 0) !== i) && hand[i].palm.distanceTo(at) < .10) return true; for (const p of players.all.values()) if (p.on) for (const h of p.hands) if (h.palm.distanceTo(at) < .11) return true; return false; };

  /* ---- guns ---- */
  function trigger(i) {
    const G = physics.holds[i], p = G?.prop; if (!p?.arm || !G.main || !playing() || H.useless(i)) return false; if (!p.arm.ready) { sfx.click(); buzz(i, .2, 15); return false; }
    const K = p.K.arm; p.arm.ready = false; p.arm.back = false; const from = K.muzzle.clone().applyQuaternion(p.q).add(p.pos), dir = new V3(0, 0, -1).applyQuaternion(p.q), ends = [], dolls = new Map(), props = new Map(), folk = new Map(), eye = from.clone().addScaledVector(dir, -.40); // it starts behind the muzzle, so nothing is too close to hit
    for (let k = 0; k < K.pellets; k++) {
      const a = k * 2.4, s = K.spread * Math.sqrt((k + R() * .8) / K.pellets), d = new V3(Math.cos(a) * s, Math.sin(a) * s, -1).normalize().applyQuaternion(p.q), hit = physics.pellet(eye, d, FAR); let far = hit?.dist ?? FAR, who = null;
      for (const [no, x] of players.all) { if (!x.on) continue; const r = x.body.ray(eye, d, far); if (r) { far = r.dist; who = { no, r }; } } ends.push(eye.clone().addScaledVector(d, far));
      if (who) { if (!folk.has(who.no)) folk.set(who.no, []); folk.get(who.no).push({ no: who.r.no, rest: who.r.rest, dir: d }); }
      else if (hit?.prop?.doll) { const q = hit.prop; if (!dolls.has(q.doll)) dolls.set(q.doll, []); dolls.get(q.doll).push({ part: q, at: hit.point, no: q.no, rest: injury.toRest(q, hit.point), dir: d }); }
      else if (hit?.prop) { const e = props.get(hit.prop) ?? { n: 0, at: hit.point, dir: d }; e.n++; props.set(hit.prop, e); } else if (hit) items.puff(hit.point, hit.normal);
    }
    boom(p, from, dir, ends); if (online()) tell({ e: 'bang', i: p.net?.id ?? 0, p: [from, ...ends].map(round), d: round(dir), v: [...folk].map(([no, h]) => [no, packHits(h)]) });
    for (const [no, h] of folk) bleed(no, h); for (const e of ends) ropes().shot(from, e);
    for (const [doll, L] of dolls) { const by = new Map(); for (const h of L) by.set(h.part, [...by.get(h.part) ?? [], h]); sync.shot(doll.parts[0], L); tearOff(doll, L); for (const [part, h] of by) physics.blast(part, h[0].at, h[0].dir, h.length, K.push); sfx.flesh(loud(L[0].at), side(L[0].at)); }
    for (const [q, e] of props) physics.blast(q, e.at, e.dir, e.n, K.push * 1.9);
    // it kicks: the gun jumps in your hands, and so do you
    physics.recoil(p, K.kick); loco.kick(t2.copy(dir).multiplyScalar(-K.back), .16); physics.holds.forEach((h, k) => h?.prop === p && buzz(k, K.auto ? .8 : 1, K.auto ? 60 : 130)); return true;
  }
  function boom(p, from, dir, ends) { const auto = p.K.arm.auto; items.bang(from, dir, ends, auto ? .55 : 1); sfx.bang(.25 + .75 * loud(from), side(from), auto); p.arm.ready = false; p.arm.back = false; if (auto) { p.arm.slide = 1.25; p.arm.wait = p.K.arm.gap / 1000; items.eject(p); } }
  function bleed(no, hits) { const p = body(no); if (!p) return; gore.shot(p.body.doll, hits.map(h => ({ ...h, dir: wayRest(p.body.parts[h.no], h.dir) }))); p.body.sore = 0; const at = p.body.parts[hits[0].no].pos; sfx.flesh(loud(at), side(at)); }

  /* ---- fists and shoves: called when a hand meets a player's body ---- */
  function hit(i, solid, at, v) {
    const p = body(solid.no), s = t1.copy(v).clampLength(0, 9).sub(solid.vel).length(); if (!p || !playing() || s < 1.7 || T < swung[i]) return; swung[i] = T + .25; const power = Math.min(1, (s - 1.4) / 5), n = p.body.near(at), h = { no: n.c.no, rest: p.body.rest(n.c, at), dir: t1.clone().normalize() };
    tell({ e: 'punch', t: solid.no, p: +power.toFixed(2), h: packHits([h])[0] }); thump(solid.no, h, power); buzz(i, .35 + power * .6, 40 + power * 50);
  }
  function thump(no, h, power) { const b = no === sync.me ? self : body(no)?.body; if (!b) return; const at = b.world(h.no, h.rest); sfx.hurt(power * loud(at), side(at)); if (power > .08) { injury.beaten(b.parts[h.no], h.rest, power); b.sore = 0; if (b === self) { knocks.push({ no: h.no, rest: h.rest.clone(), power }); if (knocks.length > 14) knocks.shift(); } } if (power > .5) gore.spit(b.parts[h.no], at, h.dir, power); }
  function press(i, solid, gap, dt) { if (!playing()) return; const a = shove.get(solid.no) ?? new V3(); a.add(t1.copy(gap).clampLength(0, .15).multiplyScalar(75 * dt)); shove.set(solid.no, a); }

  /* ---- holding on to somebody ---- */
  function grab(i, palm, reach = .11) {
    let best = null; if (!playing()) return false; for (const [no, p] of players.all) { if (!p.on) continue; const n = p.body.near(palm); if (n.d < reach && (!best || n.d < best.n.d)) best = { no, p, n }; } if (!best) return false;
    const { no, p, n } = best, rest = p.body.rest(n.c, palm), from = n.c.A.clone().lerp(n.c.B, .5); if (n.d > .02) rest.lerp(from, Math.min(.9, (n.d - .01) / Math.max(.02, rest.distanceTo(from)))); clutch[i] = { player: true, no, part: n.c.no, rest, anchor: p.body.world(n.c.no, rest), shown: palm.clone(), contacts: [], loaded: false, slack: 0, jam: new V3(), slip: 0 }; tell({ e: 'hold', t: no, s: i, h: [n.c.no, ...round(rest)] }); return true;
  }
  function letGo(i, say = true) { const c = clutch[i]; if (!c) return; clutch[i] = null; if (say) tell({ e: 'drop', t: c.no, s: i }); }

  return {
    S, H, clutch, grab, letGo, trigger, hit, press, shotAt, blow, revive, tearOff, lose, pressed,
    // before the hands are worked out: who is solid, who is dragging me. `targets` is where my hands really are
    step(dt, targets) {
      T += dt; loco.bodies.length = 0; if (!playing()) { holders.clear(); shove.clear(); return; }
      for (const p of players.all.values()) if (p.on) { loco.shapes.push(...p.shapes); loco.bodies.push(...p.balls); }
      for (const [k, h] of holders) { const p = body(h.no); if (!p) { holders.delete(k); continue; } const palm = p.hands[h.side].palm, at = self.world(h.part, h.rest, t1), gap = t2.copy(palm).sub(at), l = gap.length(); if ((h.off = l > 1.3 ? h.off + dt : 0) > .5) { holders.delete(k); continue; } if (l > .025) loco.kick(gap.clampLength(0, .16).multiplyScalar(PULL * dt).addScaledVector(t1.copy(loco.vel).sub(p.solid.vel), -Math.min(.5, 6 * dt)), .06); }
      clutch.forEach((c, i) => { if (!c) return; const p = body(c.no); if (!p) { letGo(i, false); return; } p.body.world(c.part, c.rest, c.anchor); const gap = t1.copy(targets[i].pos).sub(c.anchor), l = gap.length(); c.slip = l > LET_GO ? c.slip + dt : 0; if (c.slip > .25) { letGo(i); return; } c.shown.copy(c.anchor).add(t2.copy(gap).clampLength(0, SLACK)); if (l > .07) loco.kick(gap.clampLength(0, .30).multiplyScalar(-PULL * .13 * dt), .02); }); // they weigh as much as you do
    },
    update(dt) {
      if (online() && T - sent > .06 && shove.size) { sent = T; for (const [no, v] of shove) if (v.lengthSq() > .0004) tell({ e: 'shove', t: no, v: round(v.clampLength(0, 2.5)) }); shove.clear(); }
      if (S.dead) { S.dead = Math.max(0, S.dead - dt); say(H.dead || 'You are down', `${S.by ? S.by + ' got you. ' : ''}Back in ${Math.max(1, Math.ceil(S.dead))}`); if (!S.dead) revive(); }
      S.safe = Math.max(0, S.safe - dt); S.flash = Math.max(0, S.flash - dt * 1.6); if (playing()) { H.step(dt, pressed); if (H.dead) die(); else if (H.down) for (const i of [0, 1]) unhand(i); if (H.well && (recent.length || knocks.length) && (soaked += dt) > 12) { recent = []; knocks = []; self.heal(); } if (!H.well) soaked = 0; }
      const live = playing(), bad = live ? Math.max(0, (H.beat - 84) / 80) : 0; if (live && (thump0 += dt * H.beat / 60) > 1) { thump0 %= 1; if (bad > 0 || H.down) { sfx.heart(Math.min(.9, .25 + bad * .6)); if (bad > .35) for (const i of [0, 1]) buzz(i, Math.min(.35, bad * .25), 35); } hue.uBeat.value = 1; } hue.uBeat.value *= Math.exp(-dt * 7); if (live && (gasp += dt) > (H.air < .6 ? 1.7 : 2.6)) { gasp = 0; if (H.air < .9 || H.pain > .35) sfx.breath(Math.min(1, .25 + (1 - H.air) + H.pain * .3), H.lungs > 0); }
      const low = me().menu ? 0 : Math.max(S.flash * .8, live ? H.pain * .38 : 0), ease = (u, x, k) => u.value += (x - u.value) * Math.min(1, dt * k); ease(hue.uHurt, low, 12); ease(hue.uDark, live ? H.dark : 0, H.down ? 5 : 3); ease(hue.uDead, S.dead && !me().menu ? 1 : 0, 9); veil.visible = hue.uHurt.value > .01 || hue.uDead.value > .01 || hue.uDark.value > .01; words.visible = !!S.dead && !me().menu;
      // two hands smacked together
      if ((claps -= dt) < 0 && playing()) for (const p of players.all.values()) if (p.on) for (const a of self.parts.filter(x => x.no === 4 || x.no === 7)) for (const b of p.body.parts) if ((b.no === 4 || b.no === 7) && a.pos.distanceToSquared(b.pos) < .011) { const v = t1.copy(a.vel).sub(b.vel).length(); if (v > 1.6 && !clutch.some(Boolean)) { claps = .3; sfx.slap(Math.min(1, v / 5) * loud(a.pos), side(a.pos)); buzz(a.no === 4 ? 0 : 1, .8, 45); } }
    },
    // hit by something another player threw or swung
    struck(p, v) { if (!playing() || T < (struck.get(p) ?? 0)) return; if (struck.size > 40) struck.clear(); struck.set(p, T + .5); const m = Math.min(8, physics.whole(p).reduce((s, x) => s + x.K.mass, 0)), hard = m * v.length(); loco.kick(v.clone().multiplyScalar(m / (m + 6)).add(t1.set(0, .5, 0))); sfx.hurt(Math.min(1, hard / 25), 0); if (hard > 9) { const n = self.near(p.pos).c; blow(n?.no ?? 0, Math.min(1, (hard - 9) / 22), sync.guests.has(p.net?.owner) ? p.net.owner : undefined); } },
    bump(b, v) { if (T < (struck.get(b.solid) ?? 0)) return; struck.set(b.solid, T + .35); const at = b.c; sfx.hurt(Math.min(.8, v / 7) * loud(at), side(at)); for (const i of [0, 1]) buzz(i, Math.min(.8, v / 6), 40); },
    left() { clutch.fill(null); holders.clear(); shove.clear(); if (S.dead) revive(); else { H.reset(); recent = []; knocks = []; mend(); } },
    // news from another player. returns false when it is about something else
    hear(from, m) {
      const mine = m.t === sync.me;
      if (m.e === 'bang') {
        const P = Array.isArray(m.p) && m.p.length > 1 && m.p.length < 14 && m.p.map(x => good(x, 5000)), d = good(m.d, 1.1), gun = sync.things.get(m.i)?.p; if (!P || !P.every(Boolean) || !d || !gun?.arm || P.length > gun.K.arm.pellets + 1 || !often(from, 'bang', gun.K.arm.gap * .8)) return true; const K = gun.K.arm; boom(gun, P[0], d, P.slice(1));
        if (Array.isArray(m.v)) for (const e of m.v.slice(0, 8)) { const h = Array.isArray(e) && goodHits(e[1])?.slice(0, K.pellets); if (!h) continue; if (e[0] !== sync.me) { bleed(e[0], h); continue; } if (!playing() || S.safe > 0) continue;
sfx.flesh(1, 0); const push = h.reduce((s, x) => s.add(x.dir), new V3()).multiplyScalar(K.push * 1.8).add(t1.set(0, K.push * .3 * h.length, 0)); letGo(0); letGo(1); shotAt(h, from, push); }
      } else if (m.e === 'punch') {
        const h = goodHits([m.h]), p = typeof m.p === 'number' && m.p >= 0 && m.p <= 1 ? m.p : 0; if (!h || !often(from, 'punch', 110)) return true; if (mine && (!playing() || S.safe > 0)) return true; thump(m.t, h[0], p);
        if (mine) { if (p > .3) { letGo(0); letGo(1); } const push = h[0].dir.clone().multiplyScalar(.6 + p * 2.8).add(t1.set(0, p * 1.1, 0)); if (p > .15) blow(h[0].no, p, from, push); else { loco.kick(push, .15); for (const i of [0, 1]) buzz(i, .4, 40); } }
      } else if (m.e === 'shove') { const v = good(m.v, 3); if (mine && v && playing() && often(from, 'shove', 30)) loco.kick(v, .08); }
      else if (m.e === 'hold') { const k = from + ':' + m.s, h = m.h, r = Array.isArray(h) && good(h.slice(1), 2); if (mine && r && (m.s === 0 || m.s === 1) && Number.isInteger(h[0]) && h[0] >= 0 && h[0] < 8 && playing()) { holders.set(k, { no: from, side: m.s, part: h[0], rest: r, off: 0 }); sfx.grab(); for (const i of [0, 1]) buzz(i, .3, 30); } }
      else if (m.e === 'drop') { if (mine) holders.delete(from + ':' + m.s); }
      else return false; return true;
    },
  };
}
