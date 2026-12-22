import { Vector3 as V3, Quaternion as Q } from 'three';
import { createPhysics, KINDS } from '../src/physics.js';
import { Locomotion, BODY_H } from '../src/locomotion.js';
let fails = 0; const ok = (n, c, info = '') => { console.log(c ? 'PASS' : 'FAIL', n, info); if (!c) fails++; };
const dt = 1 / 90, I = new Q(), FAR = { pos: new V3(0, 50, 0), quat: I };
const mk = () => createPhysics([]);
const sim = (P, T, h0 = FAR, h1 = FAR, f) => { for (let t = 0; t < T; t += dt) { f?.(t); P.step(dt, [h0, h1], null); } };
const hand = (x, y, z) => ({ pos: new V3(x, y, z), quat: new Q() });

{ const P = await mk(); const ps = Object.keys(KINDS).map((k, i) => P.spawn(k, new V3(i, KINDS[k].bottom + .02, 0))); sim(P, 2);
  ok('props rest on the ground', ps.every(p => p.kind === 'gun' || Math.abs(p.pos.y - p.K.bottom) < .012), ps.map(p => p.pos.y.toFixed(3)).join(' '));
  const t = P.spawn('crate', new V3(0, .63, 0)), u = P.spawn('crate', new V3(0, 1.05, 0)); sim(P, 3); ok('crates stack', Math.abs(t.pos.y - .6) < .02 && Math.abs(u.pos.y - 1) < .03, u.pos.y.toFixed(3)); }
// weight: how high does each get in .4 s and 1.5 s when the hand goes up half a metre
{ const lift = async (kind, two) => { const P = await mk(), p = P.spawn(kind, new V3(0, KINDS[kind].bottom, 0)), y = kind === 'chair' ? 0 : .1, w = kind === 'barrel' ? .19 : kind === 'chair' ? .17 : .205; sim(P, .5);
    const a = hand(w, p.pos.y + y, 0), b = hand(-w, p.pos.y + y, 0); P.grab(0, a.pos, a.quat); if (two) P.grab(1, b.pos, b.quat); if (!P.holds[0]) return [-1]; const y0 = p.pos.y, out = []; const A = a.pos.y;
    for (let t = 0; t < 1.5; t += dt) { a.pos.y = b.pos.y = A + Math.min(.5, t * 2.5); P.step(dt, [a, two ? b : FAR], null); if (out.length < 1 && t > .25) out.push(p.pos.y - y0); } out.push(p.pos.y - y0); return out; };
  const g = await lift('chair'), c = await lift('crate'), b1 = await lift('barrel'), b2 = await lift('barrel', true); const s = x => x.map(v => v.toFixed(2)).join('/');
  ok('chair and crate follow the hand', g[1] > .42 && c[1] > .42, s(g) + ' ' + s(c)); ok('barrel is slow in one hand', b1[0] < c[0] * .6, s(b1)); ok('barrel comes up with two hands', b2[1] > .4 && b2[0] > b1[0], s(b2)); }
{ const P = await mk(); let n = 0; P.onBreak = () => n++; P.spawn('crate', new V3(0, 1.0, 0)); sim(P, 1.5); ok('a dropped crate survives', n === 0 && P.props.length === 1);
  const q = P.spawn('crate', new V3(3, 1, 0)); q.body.setLinvel({ x: 6, y: -3, z: 0 }, true); sim(P, 1.5); ok('a thrown crate breaks', n === 1 && P.props.length === 1, `debris ${P.debris.length}`);
  const landed = P.debris.every(x => x.pos.y > 0 && x.pos.y < .3); ok('debris lands on the ground', landed); sim(P, 7.5); ok('debris is solid at 9 s', P.debris.length > 8 && P.debris.every(x => x.fade === 1)); sim(P, 1.9); ok('debris is fading after 10 s', P.debris.some(x => x.fade < 1)); sim(P, 2.5); ok('debris is deleted', P.debris.length === 0 && P.world.bodies.len() === 2, P.world.bodies.len()); }
{ const P = await mk(); let n = 0; P.onBreak = () => n++; const p = P.spawn('crate', new V3(0, .2, 0)); sim(P, .3); P.hit(p, new V3(.2, .3, 0), new V3(-2.5, 0, 0)); sim(P, .5); const moved = p.pos.x; ok('a tap nudges it', n === 0 && moved < -.02, moved.toFixed(2)); P.hit(p, new V3(.2, .3, 0), new V3(-7, 0, 0)); ok('a hard punch breaks it', n === 1); }
{ // swing a held crate into the ground
  const P = await mk(); let n = 0; P.onBreak = () => n++; const p = P.spawn('crate', new V3(0, .2, 0)); sim(P, .3); const a = hand(.2, .3, 0), b = hand(-.2, .3, 0); P.grab(0, a.pos, a.quat); P.grab(1, b.pos, b.quat);
  sim(P, .8, a, b, t => a.pos.y = b.pos.y = .3 + Math.min(.9, t * 2)); const top = p.pos.y; sim(P, .5, a, b, t => a.pos.y = b.pos.y = Math.max(.0, 1.2 - t * 8)); ok('smashing a held crate breaks it', n === 1, top.toFixed(2)); }
{ const P = await mk(); const p = P.spawn('chair', new V3(0, .305, 0)); sim(P, .3); const a = hand(.0, .33, .0); P.grab(0, a.pos, a.quat); sim(P, .5, a, FAR, () => a.pos.y = Math.min(1, a.pos.y + .02)); sim(P, .25, a, FAR, () => a.pos.z -= .06); P.release(0); const z0 = p.pos.z; sim(P, .5); ok('throwing works', z0 - p.pos.z > 1.2, (z0 - p.pos.z).toFixed(2) + 'm'); }

// one-handed throw at a given hand speed, from chest height
{ const toss = async speed => { const P = await mk(); let broke = 0; P.onBreak = () => broke++; const p = P.spawn('crate', new V3(0, .2, 0)); sim(P, .3); const a = hand(.2, .3, 0); P.grab(0, a.pos, a.quat); sim(P, .6, a, FAR, () => a.pos.y = Math.min(.8, a.pos.y + .012)); let v = 0;
    sim(P, .3, a, FAR, t => { v = Math.min(speed, v + 45 * dt); a.pos.z -= v * dt; a.pos.y += v * dt * .25; }); const out = p.vel.length(); P.release(0); sim(P, 1.5); return [broke, out.toFixed(1)]; };
  const slow = await toss(1.5), fast = await toss(5.5); ok('a gentle toss lands in one piece', !slow[0], slow[1] + ' m/s'); ok('a hard throw smashes it', fast[0] === 1, fast[1] + ' m/s'); }
{ const P = await mk(), ks = ['crate', 'chair', 'barrel']; for (let i = 0; i < 24; i++) P.spawn(ks[i % 3], new V3((i % 5) * .5, .5 + Math.floor(i / 5) * .7, (i % 3) * .5)); const t0 = performance.now(); sim(P, 2); const ms = (performance.now() - t0) / 180; ok('a full pile is cheap to simulate', ms < 3, ms.toFixed(2) + ' ms a step'); }
// together with the player: push a held thing into the ground and it lifts you
const player = async () => { const P = await mk(), l = new Locomotion(), headL = new V3(0, 1.6, 0), hands = [new V3(.27, 1.35, -.3), new V3(-.27, 1.35, -.3)]; l.pos.set(0, BODY_H - 1.6, 0); const w = p => p.clone().add(l.pos); l.onPress = (i, p, at, gap, d) => P.press(p, at, gap, d); l.onHit = (i, p, at, v) => P.hit(p, at, v);
  const s = { P, l, headL, hands, w, top: 0, bad: 0, head: () => w(headL), tick() { l.shapes = P.props.filter(p => !P.isHeld(p)).flatMap(p => p.shapes); l.held = P.holds; l.step(dt, headL, hands, w); P.step(dt, hands.map(h => ({ pos: l.reach(w(headL), w(h)), quat: I })), w(headL)); const y = s.head().y; s.top = Math.max(s.top, y); if (!Number.isFinite(y) || y < BODY_H - .02) s.bad++; }, run(T, f) { for (let t = 0; t < T; t += dt) { f?.(t); s.tick(); } } }; return s; };
for (const kind of ['chair', 'crate', 'barrel']) {
  const s = await player(), K = KINDS[kind], p = s.P.spawn(kind, new V3(.3, K.bottom, -.35)); s.run(.4); const top = kind === 'chair' ? .325 : K.bottom * 2; s.hands[0].set(.3, top - s.l.pos.y + .06, -.35); s.run(.2);
  const h = s.P.grab(0, s.w(s.hands[0]), I); if (!h) { ok(kind + ' grabbed', false); continue; } const y0 = s.head().y, H = s.hands[0].y; s.run(.7, t => s.hands[0].y = H - Math.min(.25, t * .5)); s.run(.5); const rise = s.head().y - y0; let lo = 9, hi = 0; s.run(.5, () => { lo = Math.min(lo, s.head().y); hi = Math.max(hi, s.head().y); });
  ok(`pushing a held ${kind} into the ground lifts you`, rise > .16 && rise < .3 && !s.bad, `${rise.toFixed(3)}m wobble ${(hi - lo).toFixed(4)}`);
  s.hands[0].y = H; s.run(1); ok('  and lets you down again', s.head().y < y0 + .05, s.head().y.toFixed(3)); }
{ const s = await player(), p = s.P.spawn('chair', new V3(.3, .305, -.35)); s.run(.3); s.hands[0].set(.3, .385 - s.l.pos.y, -.35); s.run(.2); s.P.grab(0, s.w(s.hands[0]), I); const H = s.hands[0].y; s.run(.3, t => s.hands[0].y = H - Math.min(.4, t * 3)); s.run(.4, () => s.hands[0].y = H); ok('a quick shove pogo-jumps', s.top - BODY_H > .3 && s.top < 3 && !s.bad, (s.top - BODY_H).toFixed(2)); }
{ const s = await player(); s.P.spawn('crate', new V3(0, .2, 0)); s.l.pos.y += 1; s.l.reset(s.headL, s.hands, s.w); s.hands.forEach((h, i) => h.set(i ? -.5 : .5, 1.5, 0)); s.run(1.5); ok('you can sit on a crate', Math.abs(s.head().y - BODY_H - .4) < .03, s.head().y.toFixed(3)); }
{ const s = await player(); const y0 = BODY_H, to = s.hands.map((h, i) => new V3(i ? -.1 : .1, .50 - s.l.pos.y, -.45)); s.hands.forEach((h, i) => h.copy(to[i]).add(new V3(0, .15, 0))); s.run(.1); s.P.spawn('crate', new V3(0, .2, -.45)); s.run(.5, () => s.hands.forEach((h, i) => h.lerp(to[i], .06))); s.run(.6, t => s.hands.forEach(h => h.y -= .3 * dt / .6)); ok('open hands push up off a crate', s.head().y - y0 > .1 && s.P.props.length === 1, (s.head().y - y0).toFixed(3)); }
{ // chaos: flail with things in both hands
  const s = await player(); let r = 7; const R = () => (r = (r * 16807) % 2147483647) / 2147483647; let vmax = 0, far = 0; const tgt = s.hands.map(h => h.clone()); ['crate', 'chair', 'barrel', 'crate', 'chair'].forEach((k, i) => s.P.spawn(k, new V3(i * .5 - 1, .6, -.6)));
  s.run(40, t => { s.hands.forEach((h, i) => { if (R() < .06) tgt[i].set((R() - .5) * 1.5, .75 + R() * 1.2, (R() - .5) * 1.5); h.lerp(tgt[i], .2); if (!s.P.holds[i]) s.P.grab(i, s.w(h), I); else if (R() < .004) s.P.release(i); }); if (R() < .01) s.P.spawn(['crate', 'chair', 'barrel'][Math.floor(R() * 3)], s.head().add(new V3(0, 1, -.6))); vmax = Math.max(vmax, s.l.vel.length()); for (const p of s.P.props) { if (!Number.isFinite(p.pos.y) || p.pos.y < -.05) far++; } });
  ok('40s of chaos stays sane', !s.bad && !far && vmax < 25, `bad ${s.bad} sunk ${far} top speed ${vmax.toFixed(1)} props ${s.P.props.length} debris ${s.P.debris.length}`); }
process.exit(fails ? 1 : 0);
