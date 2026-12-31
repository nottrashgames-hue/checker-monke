// The shotgun, and what players can do to each other.
import { Vector3 as V3, Quaternion as Q } from 'three';
import { createPhysics, KINDS, PUMP } from '../src/physics.js';
import { goodHits, packHits } from '../src/sync.js';
const pen = new Proxy({}, { get: () => () => {}, set: () => true }); globalThis.document = { createElement: () => ({ getContext: () => pen }), fonts: { ready: Promise.resolve() } };
const { createFight } = await import('../src/fight.js');
let fails = 0; const ok = (n, c, info = '') => { console.log(c ? 'PASS' : 'FAIL', n, info); if (!c) fails++; };
const dt = 1 / 90, any = () => new Proxy(() => {}, { get: () => () => {} }), FAR = { pos: new V3(0, 50, 0), quat: new Q() };

async function world(no = 0) {
  const P = await createPhysics([]), said = [], bruises = [], kicks = [], all = new Map(), parts = Array.from({ length: 8 }, (_, i) => ({ no: i, pos: new V3(0, .4, 0), q: new Q(), vel: new V3(), A: new V3(0, .3, 0), B: new V3(0, .5, 0) }));
  const self = { parts, alive: true, sore: 99, doll: {}, heal() {}, world: (n, r, o = new V3()) => o.copy(parts[n].pos), rest: () => new V3() };
  const loco = { shapes: [], bodies: [], vel: new V3(), kick: v => kicks.push(v.clone()) }, things = new Map(), sync = { on: true, me: no, things, guests: new Map(), shots: [], shot(...a) { this.shots.push(a); } };
  const items = { gore: { shot() {}, spit() {} }, injury: { self, toRest: () => new V3(), beaten(p, r, power) { bruises.push(power); } }, bang() {}, puff() {}, eject(p) { p.cases = (p.cases ?? 0) + 1; }, handMeshes: [] };
  const F = createFight({ physics: P, items, players: { all }, sync, loco, camera: { add() {} }, sfx: any(), buzz() {}, loud: () => 1, side: () => 0, tell: m => said.push(JSON.parse(JSON.stringify(m))), me: () => ({ menu: false, look: ['#111111', '#222222', '#333333'] }), respawn() {}, nameOfNo: () => 'Somebody' });
  return { P, F, bruises, said, kicks, all, sync, self, loco, run: (T, h = FAR, k = FAR, f) => { for (let t = 0; t < T; t += dt) { f?.(t); P.step(dt, [h, k], null); } } };
}
const hold = (w, at = new V3(0, 1, 0), kind = 'shotgun') => { const p = w.P.spawn(kind, at.clone()), h = { pos: p.pos.clone(), quat: new Q() }; w.P.grab(0, h.pos, h.quat, { found: { prop: p, dist: 0, point: p.pos.clone() }, patient: true }); return [p, h]; };
const gun = (kind = 'shotgun') => ({ kind, K: KINDS[kind], arm: { ready: true, back: false, slide: 0 } });
const fore = (p, back = 0) => PUMP.at.clone().add(new V3(0, 0, back)).applyQuaternion(p.q).add(p.pos);

{ const w = await world(), [p, h] = hold(w); w.run(.3, h); const news = []; w.P.onRack = (_, home) => news.push(home);
  ok('it fires the first time', w.F.trigger(0) === true); ok('  and not again until it is pumped', !w.F.trigger(0) && !p.arm.ready); w.run(1.5, h); ok('  however long you wait', !w.F.trigger(0));
  const k = { pos: fore(p), quat: new Q() }; w.P.grab(1, k.pos, k.quat, { found: { prop: p, dist: 0, point: k.pos.clone() }, patient: true }); ok('the second hand takes the fore-end', w.P.holds[0]?.main && w.P.holds[1] && !w.P.holds[1].main);
  w.run(.3, h, k); const z = k.pos.z; w.run(.25, h, k, t => k.pos.z = z + Math.min(.04, t)); ok('half a pump is no pump', !p.arm.back && !w.F.trigger(0), p.arm.slide.toFixed(2)); w.run(.2, h, k, () => k.pos.z = z);
  w.run(.3, h, k, t => k.pos.z = z + Math.min(.12, t)); ok('all the way back opens it, and it still will not fire', p.arm.back && !w.F.trigger(0), p.arm.slide.toFixed(2)); w.run(.4, h, k, t => k.pos.z = Math.max(z - .02, z + .12 - t)); ok('forward again loads it', p.arm.ready && news.join() === 'false,true', news.join());
  let shots = 0; for (let i = 0; i < 12; i++) { if (w.F.trigger(0)) shots++; w.run(.45, h, k); w.run(.25, h, k, t => k.pos.z = z + Math.min(.12, t)); w.run(.3, h, k, t => k.pos.z = Math.max(z - .02, z + .12 - t)); } ok('it never runs out', shots === 12, `${shots} of 12`); }

{ const v = await world(), [g, a] = hold(v, new V3(0, .45, 0)); v.run(.3, a); const d = v.P.spawn('doll', new V3(0, .45, -1.2)).doll, z = d.parts[0].pos.z; v.run(.05, a); v.F.trigger(0); const s = v.sync.shots[0]; ok('a ragdoll is hit by several pellets', s?.[1].length >= 4, `${s?.[1].length}`); v.run(.3, a); ok('  and thrown back', d.parts[0].pos.z < z - .1, (d.parts[0].pos.z - z).toFixed(2)); }

// the pistol: one bullet a pull, loads itself, never faster than its slide
{ const w = await world(), [p, h] = hold(w, new V3(0, .45, 0), 'pistol'); w.run(.3, h); const d = w.P.spawn('doll', new V3(0, .45, -1.2)).doll; w.run(.05, h); ok('the pistol fires', w.F.trigger(0) === true); ok('  one bullet, into the ragdoll', w.sync.shots[0]?.[1].length === 1 && w.sync.shots[0][0].doll === d); w.run(.03, h); ok('  its slide is back and a case has come out', p.arm.slide > .5 && p.cases === 1, p.arm.slide.toFixed(2)); ok('  not again while it moves', !w.F.trigger(0)); w.run(.2, h); ok('  then again, with no pumping', p.arm.slide < .05 && w.F.trigger(0) === true);
  let n = 0, t0 = 0; w.run(2, h, FAR, () => { t0 += dt; if (w.F.trigger(0)) n++; }); ok('  as often as you like, up to its speed', n > 10 && n <= 2 / (KINDS.pistol.arm.gap / 1000) + 1, `${n} in 2 s`); w.run(.2, h); const k = { pos: p.pos.clone().add(new V3(-.03, -.02, -.02)), quat: new Q() }; ok('  it can change hands and still fires', !!p.K.arm.auto && (w.P.grab(1, k.pos, k.quat, { found: { prop: p, dist: 0, point: k.pos.clone() }, patient: true }), w.run(.3, FAR, k), !w.P.holds[0] && w.F.trigger(1))); }

{ const w = await world(1), bang = (no, n) => ({ e: 'bang', i: 7, p: [[0, 1, 0], [0, 1, -2]], d: [0, 0, -1], v: [[1, packHits(Array.from({ length: n }, () => ({ no, rest: new V3(), dir: new V3(0, 0, -1) })))]] }); w.sync.things.set(7, { p: gun() });
  w.F.hear(0, bang(0, 4)); ok('being shot hurts and throws you', w.F.S.hp < 100 && w.F.S.hp > 0 && w.kicks.at(-1).z < -1, `${w.F.S.hp} left`); const hp = w.F.S.hp; w.F.hear(0, bang(0, 4)); ok('nobody shoots faster than the gun can', w.F.S.hp === hp);
  await new Promise(r => setTimeout(r, 320)); w.F.hear(0, bang(1, 6)); ok('enough of it puts you down and leaves your body', w.F.S.dead > 0 && w.P.props.some(p => p.doll)); w.F.update(2.9); ok('  down for three seconds', w.F.S.dead > 0); w.F.update(.2); ok('  then back, whole', !w.F.S.dead && w.F.S.hp === 100 && w.F.S.safe > 0);
  await new Promise(r => setTimeout(r, 320)); w.F.hear(0, bang(1, 6)); ok('  and safe for a moment', w.F.S.hp === 100); w.F.update(2); w.F.S.hp = 50; w.F.S.calm = 0; w.F.update(1); ok('you do not mend at once', w.F.S.hp === 50); w.F.S.calm = 6; w.F.update(1); ok('  but you do mend', w.F.S.hp > 60); }

{ const w = await world(1), shot = (no, n = 1) => ({ e: 'bang', i: 8, p: [[0, 1, 0], [0, 1, -2]], d: [0, 0, -1], v: [[1, packHits(Array.from({ length: n }, () => ({ no, rest: new V3(), dir: new V3(0, 0, -1) })))]] }), pause = () => new Promise(r => setTimeout(r, 120)); w.sync.things.set(8, { p: gun('pistol') });
  w.F.hear(0, shot(0, 9)); ok('a pistol bullet to the body is one wound, however many are claimed', w.F.S.hp === 100 - KINDS.pistol.arm.hurt[0], `${w.F.S.hp} left`); await pause(); w.F.hear(0, shot(0)); await pause(); w.F.hear(0, shot(0)); ok('  the third one kills', w.F.S.dead > 0 && w.P.props.some(p => p.doll)); }
{ const w = await world(1), at = no => ({ e: 'punch', t: 1, p: 1, h: [no, 0, 0, 0, 0, 0, -1] }); let n = 0; while (!w.F.S.dead && n < 20) { w.F.hear(0, at(1)); n++; await new Promise(r => setTimeout(r, 115)); } ok('punches kill in the end, and every one bruises', w.F.S.dead > 0 && n >= 4 && n <= 8 && w.bruises.length === n, `${n} to the head`); const v = await world(1); v.F.hear(0, { ...at(0), p: .25 }); ok('  even a light one leaves a mark', v.bruises.length === 1 && v.F.S.hp < 100); }

{ const w = await world(1); w.F.S.hp = 100; w.F.hear(0, { e: 'punch', t: 1, p: 1, h: [1, 0, 0, 0, 0, 0, -1] }); ok('a punch hurts and shoves', w.F.S.hp < 100 && w.kicks.length === 1 && w.kicks[0].length() < 5, w.kicks[0]?.length().toFixed(1)); const n = w.kicks.length; w.F.hear(0, { e: 'shove', t: 2, v: [1, 0, 0] }); ok('a shove meant for another does nothing to you', w.kicks.length === n); w.F.hear(0, { e: 'shove', t: 1, v: [1, 0, 0] }); ok('  one meant for you does', w.kicks.length === n + 1);
  const palm = new V3(.4, .4, 0); w.all.set(0, { on: true, no: 0, hands: [{ palm }, { palm }], solid: { vel: new V3() }, shapes: [], balls: [], body: { parts: [] } }); w.F.hear(0, { e: 'hold', t: 1, s: 0, h: [0, 0, 0, 0] }); w.kicks.length = 0; w.F.step(dt, [FAR, FAR]); ok('someone holding you can drag you', w.kicks[0]?.x > 0); w.F.hear(0, { e: 'drop', t: 1, s: 0 }); w.kicks.length = 0; w.F.step(dt, [FAR, FAR]); ok('  until they let go', !w.kicks.length); }

{ ok('hits survive the trip', goodHits(JSON.parse(JSON.stringify(packHits([{ no: 3, rest: new V3(.1, .2, .3), dir: new V3(0, 0, -1) }]))))?.[0].no === 3); const w = await world(1), pick = l => l[Math.floor(Math.random() * l.length)], junk = [null, undefined, NaN, 1e99, -1, 0, 1, 7, 'x', {}, [], [NaN, 0, 0], [0, 0, 0], [1e9, 0, 0], [[1, 0, 0, 0, 0, 0, 0]], [[1, [[9, 0, 0, 0, 0, 0, 1]]]], [1, 0, 0, 0, 0, 0, 1], [[0, 0, 0], [0, 0, 1]], [1, [2]], true]; w.sync.things.set(7, { p: gun() }); let threw = '';
  for (let i = 0; i < 20000; i++) { const m = { e: pick(['bang', 'punch', 'shove', 'hold', 'drop', 'toString']), t: 1 }; for (const k of 'ipdvhs') if (Math.random() < .8) m[k] = pick(junk); if (Math.random() < .5) m.i = 7; try { w.F.hear(0, m); w.F.step(dt, [FAR, FAR]); } catch (e) { threw ||= JSON.stringify(m) + ' ' + e.message; } } ok('nonsense from another player does no harm', !threw && Number.isFinite(w.F.S.hp) && w.kicks.every(k => Number.isFinite(k.x + k.y + k.z) && k.length() < 20), threw); }
console.log(fails ? `${fails} FAILED` : 'all good'); process.exit(fails ? 1 : 0);
