// The shotgun, and what players can do to each other.
import { Vector3 as V3, Quaternion as Q } from 'three';
import { createPhysics, KINDS, PUMP } from '../src/physics.js';
import { goodHits, packHits } from '../src/sync.js';
const pen = new Proxy({}, { get: () => () => {}, set: () => true }); globalThis.document = { createElement: () => ({ getContext: () => pen }), fonts: { ready: Promise.resolve() } };
const { createFight } = await import('../src/fight.js');
let fails = 0; const ok = (n, c, info = '') => { console.log(c ? 'PASS' : 'FAIL', n, info); if (!c) fails++; };
const dt = 1 / 90, any = () => new Proxy(() => {}, { get: () => () => {} }), FAR = { pos: new V3(0, 50, 0), quat: new Q() };

async function world(no = 0) {
  const P = await createPhysics([]), said = [], kicks = [], all = new Map(), parts = Array.from({ length: 8 }, (_, i) => ({ no: i, pos: new V3(0, .4, 0), q: new Q(), vel: new V3(), A: new V3(0, .3, 0), B: new V3(0, .5, 0) }));
  const self = { parts, alive: true, sore: 99, doll: {}, heal() {}, world: (n, r, o = new V3()) => o.copy(parts[n].pos), rest: () => new V3() };
  const loco = { shapes: [], bodies: [], vel: new V3(), kick: v => kicks.push(v.clone()) }, things = new Map(), sync = { on: true, me: no, things, guests: new Map(), shots: [], shot(...a) { this.shots.push(a); } };
  const items = { gore: { shot() {}, spit() {} }, injury: { self, toRest: () => new V3(), smear() {} }, bang() {}, puff() {}, handMeshes: [] };
  const F = createFight({ physics: P, items, players: { all }, sync, loco, camera: { add() {} }, sfx: any(), buzz() {}, loud: () => 1, side: () => 0, tell: m => said.push(JSON.parse(JSON.stringify(m))), me: () => ({ menu: false, look: ['#111111', '#222222', '#333333'] }), respawn() {}, nameOfNo: () => 'Somebody' });
  return { P, F, said, kicks, all, sync, self, loco, run: (T, h = FAR, k = FAR, f) => { for (let t = 0; t < T; t += dt) { f?.(t); P.step(dt, [h, k], null); } } };
}
const hold = (w, at = new V3(0, 1, 0)) => { const p = w.P.spawn('shotgun', at.clone()), h = { pos: p.pos.clone(), quat: new Q() }; w.P.grab(0, h.pos, h.quat, { found: { prop: p, dist: 0, point: p.pos.clone() }, patient: true }); return [p, h]; };
const fore = (p, back = 0) => PUMP.at.clone().add(new V3(0, 0, back)).applyQuaternion(p.q).add(p.pos);

{ const w = await world(), [p, h] = hold(w); w.run(.3, h); const news = []; w.P.onRack = (_, home) => news.push(home);
  ok('it fires the first time', w.F.trigger(0) === true); ok('  and not again until it is pumped', !w.F.trigger(0) && !p.arm.ready); w.run(1.5, h); ok('  however long you wait', !w.F.trigger(0));
  const k = { pos: fore(p), quat: new Q() }; w.P.grab(1, k.pos, k.quat, { found: { prop: p, dist: 0, point: k.pos.clone() }, patient: true }); ok('the second hand takes the fore-end', w.P.holds[0]?.main && w.P.holds[1] && !w.P.holds[1].main);
  w.run(.3, h, k); const z = k.pos.z; w.run(.25, h, k, t => k.pos.z = z + Math.min(.04, t)); ok('half a pump is no pump', !p.arm.back && !w.F.trigger(0), p.arm.slide.toFixed(2)); w.run(.2, h, k, () => k.pos.z = z);
  w.run(.3, h, k, t => k.pos.z = z + Math.min(.12, t)); ok('all the way back opens it, and it still will not fire', p.arm.back && !w.F.trigger(0), p.arm.slide.toFixed(2)); w.run(.4, h, k, t => k.pos.z = Math.max(z - .02, z + .12 - t)); ok('forward again loads it', p.arm.ready && news.join() === 'false,true', news.join());
  let shots = 0; for (let i = 0; i < 12; i++) { if (w.F.trigger(0)) shots++; w.run(.45, h, k); w.run(.25, h, k, t => k.pos.z = z + Math.min(.12, t)); w.run(.3, h, k, t => k.pos.z = Math.max(z - .02, z + .12 - t)); } ok('it never runs out', shots === 12, `${shots} of 12`); }

{ const w = await world(), [p, h] = hold(w, new V3(0, .45, 0)); w.run(.3, h); let broke = 0; w.P.onBreak = () => broke++; const c = w.P.spawn('crate', new V3(0, p.pos.y - .05, -1.3)), z = c.pos.z; w.run(.05, h); w.F.trigger(0); w.run(.4, h); ok('a shot throws or smashes a crate', broke > 0 || c.pos.z < z - .1);
  const v = await world(), [g, a] = hold(v, new V3(0, .45, 0)); v.run(.3, a); v.P.spawn('stander', new V3(0, .252, -1.2)); v.run(.1, a); v.F.trigger(0); const s = v.sync.shots[0]; ok('an NPC is hit by several pellets', s?.[1].length >= 4, `${s?.[1].length}`); }

{ const w = await world(1), bang = (no, n) => ({ e: 'bang', i: 7, p: [[0, 1, 0], [0, 1, -2]], d: [0, 0, -1], v: [[1, packHits(Array.from({ length: n }, () => ({ no, rest: new V3(), dir: new V3(0, 0, -1) })))]] }); w.sync.things.set(7, { p: { arm: { ready: true } } });
  w.F.hear(0, bang(0, 4)); ok('being shot hurts and throws you', w.F.S.hp < 100 && w.F.S.hp > 0 && w.kicks.at(-1).z < -1, `${w.F.S.hp} left`); const hp = w.F.S.hp; w.F.hear(0, bang(0, 4)); ok('nobody shoots faster than the gun can', w.F.S.hp === hp);
  await new Promise(r => setTimeout(r, 320)); w.F.hear(0, bang(1, 6)); ok('enough of it puts you down and leaves your body', w.F.S.dead > 0 && w.P.props.some(p => p.doll)); w.F.update(2.9); ok('  down for three seconds', w.F.S.dead > 0); w.F.update(.2); ok('  then back, whole', !w.F.S.dead && w.F.S.hp === 100 && w.F.S.safe > 0);
  await new Promise(r => setTimeout(r, 320)); w.F.hear(0, bang(1, 6)); ok('  and safe for a moment', w.F.S.hp === 100); w.F.update(2); w.F.S.hp = 50; w.F.S.calm = 0; w.F.update(1); ok('you do not mend at once', w.F.S.hp === 50); w.F.S.calm = 6; w.F.update(1); ok('  but you do mend', w.F.S.hp > 60); }

{ const w = await world(1); w.F.S.hp = 100; w.F.hear(0, { e: 'punch', t: 1, p: 1, h: [1, 0, 0, 0, 0, 0, -1] }); ok('a punch hurts and shoves', w.F.S.hp < 100 && w.kicks.length === 1 && w.kicks[0].length() < 5, w.kicks[0]?.length().toFixed(1)); const n = w.kicks.length; w.F.hear(0, { e: 'shove', t: 2, v: [1, 0, 0] }); ok('a shove meant for another does nothing to you', w.kicks.length === n); w.F.hear(0, { e: 'shove', t: 1, v: [1, 0, 0] }); ok('  one meant for you does', w.kicks.length === n + 1);
  const palm = new V3(.4, .4, 0); w.all.set(0, { on: true, no: 0, hands: [{ palm }, { palm }], solid: { vel: new V3() }, shapes: [], balls: [], body: { parts: [] } }); w.F.hear(0, { e: 'hold', t: 1, s: 0, h: [0, 0, 0, 0] }); w.kicks.length = 0; w.F.step(dt, [FAR, FAR]); ok('someone holding you can drag you', w.kicks[0]?.x > 0); w.F.hear(0, { e: 'drop', t: 1, s: 0 }); w.kicks.length = 0; w.F.step(dt, [FAR, FAR]); ok('  until they let go', !w.kicks.length); }

{ ok('hits survive the trip', goodHits(JSON.parse(JSON.stringify(packHits([{ no: 3, rest: new V3(.1, .2, .3), dir: new V3(0, 0, -1) }]))))?.[0].no === 3); const w = await world(1), pick = l => l[Math.floor(Math.random() * l.length)], junk = [null, undefined, NaN, 1e99, -1, 0, 1, 7, 'x', {}, [], [NaN, 0, 0], [0, 0, 0], [1e9, 0, 0], [[1, 0, 0, 0, 0, 0, 0]], [[1, [[9, 0, 0, 0, 0, 0, 1]]]], [1, 0, 0, 0, 0, 0, 1], [[0, 0, 0], [0, 0, 1]], [1, [2]], true]; w.sync.things.set(7, { p: { arm: { ready: true } } }); let threw = '';
  for (let i = 0; i < 20000; i++) { const m = { e: pick(['bang', 'punch', 'shove', 'hold', 'drop', 'toString']), t: 1 }; for (const k of 'ipdvhs') if (Math.random() < .8) m[k] = pick(junk); if (Math.random() < .5) m.i = 7; try { w.F.hear(0, m); w.F.step(dt, [FAR, FAR]); } catch (e) { threw ||= JSON.stringify(m) + ' ' + e.message; } } ok('nonsense from another player does no harm', !threw && Number.isFinite(w.F.S.hp) && w.kicks.every(k => Number.isFinite(k.x + k.y + k.z) && k.length() < 20), threw); }
console.log(fails ? `${fails} FAILED` : 'all good'); process.exit(fails ? 1 : 0);
