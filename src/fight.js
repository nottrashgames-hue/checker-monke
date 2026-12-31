// What players do to each other: shoot, punch, shove, grab and drag, and what that does to you. Whoever does it says so; the
// one it is done to works out the damage and how far they fly, so nobody else ever moves your head for you.
import * as THREE from 'three';
import { goodHits, packHits } from './sync.js';
const V3 = THREE.Vector3, Q = THREE.Quaternion, R = Math.random;
const FAR = 40;                                                         // how far a shot reaches. What each gun does is in KINDS
const DEAD = 3, SAFE = 1.5, REST = 5, MEND = 14;                        // seconds down, seconds safe after, seconds until you mend, and how much a second
const PULL = 260, SLACK = .12, LET_GO = .95;                            // how hard a grip drags, how far a hand is shown from what it holds, and when it slips off
const good = (a, max) => Array.isArray(a) && a.length === 3 && a.every(x => typeof x === 'number' && Math.abs(x) <= max) ? new V3(...a) : null, round = v => v.toArray().map(x => +x.toFixed(3));

export function createFight({ physics, items, players, sync, loco, camera, sfx, buzz, loud, side, tell, me, respawn, nameOfNo }) {
  const { gore, injury } = items, self = injury.self, t1 = new V3(), t2 = new V3(), clutch = [null, null], holders = new Map(), last = new Map(), shove = new Map(), swung = [0, 0], struck = new Map(); let T = 0, sent = 0, claps = 0;
  const S = { hp: 100, dead: 0, safe: 0, calm: 9, flash: 0, by: '' };
  const online = () => sync.on, body = no => { const p = players.all.get(no); return p?.on ? p : null; }, playing = () => !me().menu && !S.dead;
  const often = (no, what, ms) => { const k = no + what, now = performance.now(); if (now - (last.get(k) ?? -1e9) < ms) return false; last.set(k, now); return true; };

  /* ---- red at the edges, and the words while you are down ---- */
  const hue = { uHurt: { value: 0 }, uDead: { value: 0 } }, veil = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: hue, transparent: true, depthTest: false, depthWrite: false, vertexShader: 'varying vec2 p; void main(){ p=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position.xy*1.6,-.5,1.); }', fragmentShader: 'varying vec2 p; uniform float uHurt,uDead; void main(){ float r=length(p); float a=max(uHurt*smoothstep(.15,.75,r), uDead*.86); if(a<.004) discard; gl_FragColor=vec4(mix(vec3(.42,0.,.005),vec3(.05,0.,.002),uDead),a);\n#include <colorspace_fragment>\n}' }));
  veil.frustumCulled = false; veil.renderOrder = 90; veil.visible = false; const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 256; const g = cv.getContext('2d'), tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; const words = new THREE.Mesh(new THREE.PlaneGeometry(.8, .2), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false })); words.position.set(0, 0, -1); words.renderOrder = 91; words.visible = false; camera.add(veil, words); let said = '';
  const say = (a, b) => { if (said === a + b) return; said = a + b; g.clearRect(0, 0, 1024, 256); g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = '400 84px "Lilita One", Impact, sans-serif'; g.fillText(a, 512, 100, 1000); g.font = '800 50px Nunito, "Trebuchet MS", sans-serif'; g.fillText(b, 512, 190, 1000); tex.needsUpdate = true; };

  /* ---- being hurt ---- */
  // `hits` are what your body will show when it drops
  let recent = [], knocks = []; function harm(amount, from, push, hits = []) {
    if (!playing() || S.safe > 0) return false; S.hp -= amount; S.calm = 0; S.flash = Math.min(1, S.flash + amount / 45); recent.push(...hits); if (recent.length > 12) recent = recent.slice(-12); for (const i of [0, 1]) buzz(i, Math.min(1, .3 + amount / 40), 60 + amount * 2); if (push) loco.kick(push); if (S.hp <= 0) die(from, push); return true;
  }
  function die(from, push) {
    S.dead = DEAD; S.by = from === undefined ? '' : nameOfNo(from); letGo(0); letGo(1); holders.clear(); physics.release(0); physics.release(1);
    const pose = self.parts.map(p => ({ pos: p.pos.clone(), q: p.q.clone(), vel: p.vel.clone().clampLength(0, 4).add(loco.vel.clone().clampLength(0, 6)).add(t1.set(0, .4, 0)) })), p = physics.spawn('doll', pose[0].pos, new Q(), { pose, tint: me().look }); p.doll.parts.forEach(x => x.born -= 9); // your body stays behind, just as it was
    if (recent.length) sync.shot(p, recent, true); for (const k of knocks) { const b = p.doll.parts[k.no], at = self.world(k.no, k.rest); physics.onBruise?.(b, at, k.power); physics.onHurt?.(b, at, k.power); } recent = []; knocks = []; self.alive = false; self.heal(); loco.vel.set(0, 0, 0); sfx.flesh(1, 0);
  }
  function revive() { S.dead = 0; S.hp = 100; S.safe = SAFE; S.flash = 0; S.calm = 9; self.alive = true; self.heal(); respawn(); }

  /* ---- guns ---- */
  function trigger(i) {
    const H = physics.holds[i], p = H?.prop; if (!p?.arm || !H.main || !playing()) return false; if (!p.arm.ready) { sfx.click(); buzz(i, .2, 15); return false; }
    const K = p.K.arm; p.arm.ready = false; p.arm.back = false; const from = K.muzzle.clone().applyQuaternion(p.q).add(p.pos), dir = new V3(0, 0, -1).applyQuaternion(p.q), ends = [], dolls = new Map(), props = new Map(), folk = new Map(), eye = from.clone().addScaledVector(dir, -.40); // it starts behind the muzzle, so nothing is too close to hit
    for (let k = 0; k < K.pellets; k++) {
      const a = k * 2.4, s = K.spread * Math.sqrt((k + R() * .8) / K.pellets), d = new V3(Math.cos(a) * s, Math.sin(a) * s, -1).normalize().applyQuaternion(p.q), hit = physics.pellet(eye, d, FAR); let far = hit?.dist ?? FAR, who = null;
      for (const [no, x] of players.all) { if (!x.on) continue; const r = x.body.ray(eye, d, far); if (r) { far = r.dist; who = { no, r }; } } ends.push(eye.clone().addScaledVector(d, far));
      if (who) { if (!folk.has(who.no)) folk.set(who.no, []); folk.get(who.no).push({ no: who.r.no, rest: who.r.rest, dir: d }); }
      else if (hit?.prop?.doll) { const q = hit.prop; if (!dolls.has(q.doll)) dolls.set(q.doll, []); dolls.get(q.doll).push({ part: q, at: hit.point, no: q.no, rest: injury.toRest(q, hit.point), dir: d }); }
      else if (hit?.prop) { const e = props.get(hit.prop) ?? { n: 0, at: hit.point, dir: d }; e.n++; props.set(hit.prop, e); } else if (hit) items.puff(hit.point, hit.normal);
    }
    boom(p, from, dir, ends); if (online()) tell({ e: 'bang', i: p.net?.id ?? 0, p: [from, ...ends].map(round), d: round(dir), v: [...folk].map(([no, h]) => [no, packHits(h)]) });
    for (const [no, h] of folk) bleed(no, h);
    for (const [doll, L] of dolls) { const by = new Map(); for (const h of L) by.set(h.part, [...by.get(h.part) ?? [], h]); sync.shot(doll.parts[0], L); for (const [part, h] of by) physics.blast(part, h[0].at, h[0].dir, h.length, K.push); sfx.flesh(loud(L[0].at), side(L[0].at)); }
    for (const [q, e] of props) physics.blast(q, e.at, e.dir, e.n, K.push * 1.9);
    // it kicks: the gun jumps in your hands, and so do you
    p.body.applyImpulseAtPoint(t1.set(0, .45, 1).applyQuaternion(p.q).multiplyScalar(K.kick), from, true); loco.kick(t2.copy(dir).multiplyScalar(-K.back), .16); physics.holds.forEach((h, k) => h?.prop === p && buzz(k, K.auto ? .8 : 1, K.auto ? 60 : 130)); return true;
  }
  function boom(p, from, dir, ends) { const auto = p.K.arm.auto; items.bang(from, dir, ends, auto ? .55 : 1); sfx.bang(.25 + .75 * loud(from), side(from), auto); p.arm.ready = false; p.arm.back = false; if (auto) { p.arm.slide = 1.25; p.arm.wait = p.K.arm.gap / 1000; items.eject(p); } }
  function bleed(no, hits) { const p = body(no); if (!p) return; gore.shot(p.body.doll, hits); p.body.sore = 0; const at = p.body.parts[hits[0].no].pos; sfx.flesh(loud(at), side(at)); }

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
    S, clutch, grab, letGo, trigger, hit, press, harm, revive,
    // before the hands are worked out: who is solid, who is dragging me. `targets` is where my hands really are
    step(dt, targets) {
      T += dt; loco.bodies.length = 0; if (!playing()) { holders.clear(); shove.clear(); return; }
      for (const p of players.all.values()) if (p.on) { loco.shapes.push(...p.shapes); loco.bodies.push(...p.balls); }
      for (const [k, h] of holders) { const p = body(h.no); if (!p) { holders.delete(k); continue; } const palm = p.hands[h.side].palm, at = self.world(h.part, h.rest, t1), gap = t2.copy(palm).sub(at), l = gap.length(); if ((h.off = l > 1.3 ? h.off + dt : 0) > .5) { holders.delete(k); continue; } if (l > .025) loco.kick(gap.clampLength(0, .16).multiplyScalar(PULL * dt).addScaledVector(t1.copy(loco.vel).sub(p.solid.vel), -Math.min(.5, 6 * dt)), .06); }
      clutch.forEach((c, i) => { if (!c) return; const p = body(c.no); if (!p) { letGo(i, false); return; } p.body.world(c.part, c.rest, c.anchor); const gap = t1.copy(targets[i].pos).sub(c.anchor), l = gap.length(); c.slip = l > LET_GO ? c.slip + dt : 0; if (c.slip > .25) { letGo(i); return; } c.shown.copy(c.anchor).add(t2.copy(gap).clampLength(0, SLACK)); if (l > .07) loco.kick(gap.clampLength(0, .30).multiplyScalar(-PULL * .13 * dt), .02); }); // they weigh as much as you do
    },
    update(dt) {
      if (online() && T - sent > .06 && shove.size) { sent = T; for (const [no, v] of shove) if (v.lengthSq() > .0004) tell({ e: 'shove', t: no, v: round(v.clampLength(0, 2.5)) }); shove.clear(); }
      if (S.dead) { S.dead = Math.max(0, S.dead - dt); say(S.by ? `${S.by} got you` : 'You are down', `Back in ${Math.max(1, Math.ceil(S.dead))}`); if (!S.dead) revive(); }
      S.safe = Math.max(0, S.safe - dt); S.calm += dt; if (!S.dead && S.calm > REST && S.hp < 100) { S.hp = Math.min(100, S.hp + MEND * dt); if (S.hp === 100) { recent = []; knocks = []; }; } S.flash = Math.max(0, S.flash - dt * 1.6);
      const low = me().menu ? 0 : Math.max(S.flash * .8, (1 - S.hp / 100) * .55); hue.uHurt.value += (low - hue.uHurt.value) * Math.min(1, dt * 12); hue.uDead.value += ((S.dead && !me().menu ? 1 : 0) - hue.uDead.value) * Math.min(1, dt * 9); veil.visible = hue.uHurt.value > .01 || hue.uDead.value > .01; words.visible = !!S.dead && !me().menu;
      // two hands smacked together
      if ((claps -= dt) < 0 && playing()) for (const p of players.all.values()) if (p.on) for (const a of self.parts.filter(x => x.no === 4 || x.no === 7)) for (const b of p.body.parts) if ((b.no === 4 || b.no === 7) && a.pos.distanceToSquared(b.pos) < .011) { const v = t1.copy(a.vel).sub(b.vel).length(); if (v > 1.6 && !clutch.some(Boolean)) { claps = .3; sfx.slap(Math.min(1, v / 5) * loud(a.pos), side(a.pos)); buzz(a.no === 4 ? 0 : 1, .8, 45); } }
    },
    // hit by something another player threw or swung
    struck(p, v) { if (!playing() || T < (struck.get(p) ?? 0)) return; if (struck.size > 40) struck.clear(); struck.set(p, T + .5); const m = Math.min(8, physics.whole(p).reduce((s, x) => s + x.K.mass, 0)), hard = m * v.length(); loco.kick(v.clone().multiplyScalar(m / (m + 6)).add(t1.set(0, .5, 0))); sfx.hurt(Math.min(1, hard / 25), 0); if (hard > 9) harm(Math.min(35, (hard - 9) * 1.3), sync.guests.has(p.net?.owner) ? p.net.owner : undefined); },
    bump(b, v) { if (T < (struck.get(b.solid) ?? 0)) return; struck.set(b.solid, T + .35); const at = b.c; sfx.hurt(Math.min(.8, v / 7) * loud(at), side(at)); for (const i of [0, 1]) buzz(i, Math.min(.8, v / 6), 40); },
    left() { clutch.fill(null); holders.clear(); shove.clear(); S.hp = 100; if (S.dead) revive(); },
    // news from another player. returns false when it is about something else
    hear(from, m) {
      const mine = m.t === sync.me;
      if (m.e === 'bang') {
        const P = Array.isArray(m.p) && m.p.length > 1 && m.p.length < 14 && m.p.map(x => good(x, 5000)), d = good(m.d, 1.1), gun = sync.things.get(m.i)?.p; if (!P || !P.every(Boolean) || !d || !gun?.arm || P.length > gun.K.arm.pellets + 1 || !often(from, 'bang', gun.K.arm.gap * .8)) return true; const K = gun.K.arm; boom(gun, P[0], d, P.slice(1));
        if (Array.isArray(m.v)) for (const e of m.v.slice(0, 8)) { const h = Array.isArray(e) && goodHits(e[1])?.slice(0, K.pellets); if (!h) continue; if (e[0] !== sync.me) { bleed(e[0], h); continue; } if (!playing() || S.safe > 0) continue;
          gore.shot(self.doll, h); self.sore = 0; sfx.flesh(1, 0); const push = h.reduce((s, x) => s.add(x.dir), new V3()).multiplyScalar(K.push * 1.8).add(t1.set(0, K.push * .3 * h.length, 0)); letGo(0); letGo(1); harm(h.reduce((s, x) => s + K.hurt[x.no], 0), from, push, h); }
      } else if (m.e === 'punch') {
        const h = goodHits([m.h]), p = typeof m.p === 'number' && m.p >= 0 && m.p <= 1 ? m.p : 0; if (!h || !often(from, 'punch', 110)) return true; if (mine && (!playing() || S.safe > 0)) return true; thump(m.t, h[0], p);
        if (mine) { if (p > .3) { letGo(0); letGo(1); } const push = h[0].dir.clone().multiplyScalar(.6 + p * 2.8).add(t1.set(0, p * 1.1, 0)); if (p > .15) harm(p * (h[0].no === 1 ? 22 : 14), from, push); else { loco.kick(push, .15); for (const i of [0, 1]) buzz(i, .4, 40); } }
      } else if (m.e === 'shove') { const v = good(m.v, 3); if (mine && v && playing() && often(from, 'shove', 30)) loco.kick(v, .08); }
      else if (m.e === 'hold') { const k = from + ':' + m.s, h = m.h, r = Array.isArray(h) && good(h.slice(1), 2); if (mine && r && (m.s === 0 || m.s === 1) && Number.isInteger(h[0]) && h[0] >= 0 && h[0] < 8 && playing()) { holders.set(k, { no: from, side: m.s, part: h[0], rest: r, off: 0 }); sfx.grab(); for (const i of [0, 1]) buzz(i, .3, 30); } }
      else if (m.e === 'drop') { if (mine) holders.delete(from + ':' + m.s); }
      else return false; return true;
    },
  };
}
