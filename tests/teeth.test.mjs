// What shots do to the teeth, and blood that lands on the ground. Run: node tests/teeth.test.mjs
import { Vector3 as V } from 'three';
import { SEATS, strike, newJaw } from '../src/teeth.js';
import { createBlood } from '../src/blood.js';
let bad = 0; const ok = (what, x, more = '') => { console.log(`${x ? 'ok  ' : 'FAIL'} ${what} ${more}`); if (!x) bad++; };
const w = (x, y, o) => ({ no: 1, p: new V(x, y, -.085), dir: new V(0, 0, 1), depth: .046, R: .037, bone: .019, crater: true, ...o }), count = (j, s) => j.state.filter(x => x === s).length;
ok('24 teeth, the same on both sides', SEATS.length === 24 && SEATS.every(t => SEATS.some(u => u.kind === t.kind && Math.abs(u.neck.x + t.neck.x) < 1e-9 && u.neck.y === t.neck.y)));
ok('uppers point down and lowers up', SEATS.every(t => new V(0, 1, 0).applyQuaternion(t.q).y * (t.neck.y - t.mid.y) < 0)); ok('they face outwards', SEATS.every(t => new V(0, 0, 1).applyQuaternion(t.q).dot(new V(t.mid.x, 0, t.mid.z + .008).normalize()) > .9));
const j = newJaw(), hit = [w(.045, -.075)], out = strike(j, hit); ok('a shotgun in the jaw knocks some out, breaks some, and leaves the rest', out.length > 0 && out.length < 8 && count(j, 2) > 0 && count(j, 0) > 8, [...j.state].join('')); ok('  only on that side', SEATS.every((t, i) => t.mid.x > -.02 || !j.state[i]));
ok('  each comes out once', strike(j, hit).length === 0); ok('  another shot takes more', strike(j, [...hit, w(.02, -.07, { R: .045 })]).length > 0);
{ const k = newJaw(), big = w(.045, -.075, { R: .044 }), first = strike(k, [big]).length; big.R = .05; big.depth = .07; big.bone *= .7; ok('  also when it falls in the same hole', first <= 3 && strike(k, [big]).length > 0); }
const b = newJaw(), one = strike(b, [w(.02, -.068, { R: .005, bone: .0014, crater: false, depth: .11 })]); ok('a bullet takes one or two', one.length >= 1 && one.length <= 2, String(one.length));
for (const [n, y] of [['forehead', .085], ['chest', -.3]]) { const k = newJaw(); ok(`a shot in the ${n} leaves them alone`, !strike(k, [w(0, y)]).length && !count(k, 2)); } const c = newJaw(); strike(c, [{ ...w(.045, -.075), no: 0 }]); ok('so does one that did not hit the head', count(c, 0) === 24);
const B = createBlood({ add() {} }, { refl: { add() {} } }); const d = B.add(0, 0, .01); ok('a drop on a drop makes it deeper', B.add(.002, 0, .01) === d && d.thick > .55 && B.list.length === 1); const s = B.add(1, 0, .01, { vel: new V(3, -1, 0) }); ok('a slanting drop leaves a long mark the way it flew', s.long > 2 && Math.abs(s.rot) < .01); ok('one that falls straight does not', B.add(2, 0, .01, { vel: new V(0, -3, 0) }).long === 1);
const pool = B.add(5, 5, .1, { kind: 0 }); for (let i = 0; i < 3000; i++) B.add(10 + i % 60, 10 + Math.floor(i / 60), .01); ok('there is a limit, and pools outlast drops', B.list.length === 700 && B.list.includes(pool)); B.update(121); ok('it dries up and goes', !B.list.length);
process.exit(bad ? 1 : 0);
