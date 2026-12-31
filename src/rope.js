// Rope: a chain of points that swings, drapes and wraps. Wind it round two wrists and pull it tight and it is a knot: what is
// round the wrists then stays put, and only the loose ends still move. The Rope class draws nothing, so the tests can run it.
import * as THREE from 'three';
import { ground } from './ground.js';
const V3 = THREE.Vector3, Q = THREE.Quaternion, UP = new V3(0, 1, 0);
export const N = 48, SEG = .05, THICK = .011, REACH = .10;
export const WIND = 1.25; const TURNS = 2.5, COIL = 22, NEAR = .26;            // turns in a knot, points it uses up, how close wrists must be, and turns of rope that make a knot when pulled tight
const t1 = new V3(), t2 = new V3(), t3 = new V3(), X = new V3(), Y = new V3(), Z = new V3(), m4 = new THREE.Matrix4();
// how it lies when it is new: a loose coil
export const coilAt = (i, out = new V3()) => { const r = Math.sqrt(.0050 + i * SEG * .024 / Math.PI), a = (r - .0707) / .024 * 6.283185; return out.set(Math.cos(a) * r, .004 * Math.sin(i * 1.7), Math.sin(a) * r); };

export class Rope {
  constructor(at = new V3(), q = new Q()) { this.p = Array.from({ length: N }, (_, i) => coilAt(i).applyQuaternion(q).add(at)); this.o = this.p.map(x => x.clone()); this.w = new Float32Array(N).fill(1); this.pins = new Map(); this.tie = null; this.still = 0; this.floor = this.p.map(() => ({ d: 9, n: new V3() })); this.mid = new V3(); }
  get length() { return (N - 1) * SEG; }
  nearest(x, r = REACH) { let best = r, at = -1; for (let i = 0; i < N; i++) { const d = this.p[i].distanceTo(x); if (d < best) { best = d; at = i; } } return at; }
  wake() { this.still = 0; }
  // pins: Map of anything -> { node, pos }. caps: [{ a, b, r }], the arms and bodies it lies against. sdf(p, n): the land
  step(dt, caps = [], sdf = (p, n) => { n.set(0, 1, 0); return p.y; }) {
    const { p, o, w, pins, tie } = this; if (this.still > 1.2 && !pins.size && !tie) return; w.fill(1); for (const { node, pos } of pins.values()) { w[node] = 0; p[node].copy(pos); }
    if (tie) for (let i = tie.a; i <= tie.b; i++) { w[i] = 0; this.knotAt(i, p[i]); }
    const keep = Math.exp(-dt * .9); for (let i = 0; i < N; i++) { if (!w[i]) { o[i].copy(p[i]); continue; } t1.copy(p[i]).sub(o[i]).multiplyScalar(keep).clampLength(0, 12 * dt); o[i].copy(p[i]); p[i].add(t1); p[i].y -= 9.8 * dt * dt; const f = this.floor[i]; f.d = sdf(p[i], f.n) - THICK; f.at = f.d - p[i].dot(f.n); }
    const box = this.box(), near = caps.filter(c => box.distanceToPoint(t1.copy(c.a).lerp(c.b, .5)) < c.r + c.a.distanceTo(c.b) / 2 + .1);
    for (let it = 0; it < 22; it++) {
      const back = it & 1; for (let k = 0; k < N - 1; k++) { const i = back ? N - 2 - k : k, s = w[i] + w[i + 1]; if (!s) continue; t1.copy(p[i + 1]).sub(p[i]); const l = t1.length() || 1e-6; t1.multiplyScalar((l - SEG) / l / s); p[i].addScaledVector(t1, w[i]); p[i + 1].addScaledVector(t1, -w[i + 1]); }
      if (it % 3 === 0) for (let i = 0; i < N - 2; i++) { const s = w[i] + w[i + 2]; t1.copy(p[i + 2]).sub(p[i]); const l = t1.length() || 1e-6, least = SEG * 1.15; if (!s || l > least) continue; t1.multiplyScalar((l - least) / l / s * .5); p[i].addScaledVector(t1, w[i]); p[i + 2].addScaledVector(t1, -w[i + 2]); } // it does not fold flat
      if (it % 3 === 2 || it > 19) for (let i = 0; i < N; i++) if (w[i]) this.touch(i, near);
    }
    if (pins.size || tie) { // it never stretches: no point gets further from a hand than there is rope
      const ends = [...pins.values()].map(x => [x.node, x.pos]); if (tie) ends.push([tie.a, p[tie.a]], [tie.b, p[tie.b]]); for (const [n, at] of ends) for (const d of [-1, 1]) for (let i = n + d; i >= 0 && i < N && w[i]; i += d) { t1.copy(p[i]).sub(p[i - d]); const l = t1.length(); if (l > SEG * 1.02) { t1.multiplyScalar((SEG * 1.02 - l) / l); p[i].add(t1); } }
    }
    let most = 0; for (let i = 0; i < N; i++) { if (!w[i]) continue; const f = this.floor[i], on = f.hit; f.hit = 0; t1.copy(p[i]).sub(o[i]); if (on) { const n = on === 2 ? f.cn : f.n; t2.copy(n).multiplyScalar(t1.dot(n)); t3.copy(t1).sub(t2); o[i].addScaledVector(t3, on === 2 ? .55 : .5); } most = Math.max(most, t1.length() / dt); }
    this.still = most < .06 ? this.still + dt : 0; this.mid.copy(p[N >> 1]);
  }
  box() { this.b ??= new THREE.Box3(); return this.b.setFromPoints(this.p); }
  touch(i, caps) {
    const x = this.p[i], f = this.floor[i], d = f.at + x.dot(f.n); if (d < 0) { x.addScaledVector(f.n, -d); f.hit = 1; }
    for (const c of caps) { t2.copy(c.b).sub(c.a); const l = Math.max(0, Math.min(1, t3.copy(x).sub(c.a).dot(t2) / (t2.lengthSq() || 1))); t3.copy(c.a).addScaledVector(t2, l); t2.copy(x).sub(t3); const e = t2.length(), r = c.r + THICK; if (e >= r || e < 1e-6) continue; x.addScaledVector(t2, (r - e) / e); (f.cn ??= new V3()).copy(t2).divideScalar(e); f.hit = 2; }
  }
  /* How far it goes round something: `at` the middle, `axis` the way the arms point, `r` how far out still counts.
     returns { turns, a, b, snug } for the longest stretch that stays near */
  wound(at, axis, r) {
    X.copy(Math.abs(axis.y) < .9 ? UP : t1.set(1, 0, 0)).cross(axis).normalize(); Y.crossVectors(axis, X); let best = { turns: 0, a: 0, b: 0, snug: 9 }, run = null, was = 0;
    for (let i = 0; i < N; i++) { t1.copy(this.p[i]).sub(at); const z = t1.dot(axis), x = t1.dot(X), y = t1.dot(Y), far = Math.hypot(x, y); if (Math.abs(z) > .15 || far > r) { run = null; continue; } const g = Math.atan2(y, x); if (!run) run = { sum: 0, a: i, far: 0, n: 0 }; else { let d = g - was; d -= Math.round(d / 6.283185) * 6.283185; run.sum += d; } was = g; run.far += far; run.n++; const turns = run.sum / 6.283185; if (Math.abs(turns) > Math.abs(best.turns)) best = { turns, a: run.a, b: i, snug: run.far / run.n }; }
    return best;
  }
  knot(a, sign = 1) { a = Math.max(1, Math.min(N - COIL - 2, a)); this.tie = { a, b: a + COIL, sign, at: new V3(), q: new Q(), wide: .095 }; this.wake(); return this.tie; }
  // where the two wrists are now: the knot goes with them
  bindTo(w0, w1, axis) { const T = this.tie; T.at.copy(w0).add(w1).multiplyScalar(.5); X.copy(w1).sub(w0); T.wide += (Math.min(.15, X.length() / 2 + .054) - T.wide) * .3; Z.copy(axis).normalize(); X.addScaledVector(Z, -X.dot(Z)); if (X.lengthSq() < 1e-6) X.set(1, 0, 0).addScaledVector(Z, -Z.x); X.normalize(); T.q.setFromRotationMatrix(m4.makeBasis(X, Y.crossVectors(Z, X), Z)); }
  knotAt(i, out) { const T = this.tie, s = (i - T.a) / COIL, a = T.sign * (s * TURNS * 6.283185) + 1.57, k = Math.min(1, Math.min(s, 1 - s) * 9); return out.set(Math.cos(a) * T.wide * (.86 + .14 * k), Math.sin(a) * .061 + (1 - k) * .012, (s - .5) * .058).applyQuaternion(T.q).add(T.at); }
  untie() { this.tie = null; this.wake(); }
  pack() { return this.p.flatMap(x => x.toArray().map(v => +v.toFixed(2))); }
  unpack(L) { if (!Array.isArray(L) || L.length !== N * 3 || !L.every(v => typeof v === 'number' && Math.abs(v) < 5000)) return false; this.p.forEach((x, i) => { x.fromArray(L, i * 3); this.o[i].copy(x); }); this.wake(); return true; }
}

/* ---- how it looks ---- */
const SIDES = 7, SUB = 3, RINGS = (N - 1) * SUB + 1;
function texture() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), I = g.createImageData(128, 128); let s = 9; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) { const u = ((x / 128 * 3 + y / 128 * 1) % 1), f = Math.sin(u * Math.PI), h = .30 + .70 * Math.pow(f, .55), v = h * (.84 + .16 * Math.sin((u * 5 + y / 128 * 9) * 6.283)) * (.90 + rnd() * .16), k = (y * 128 + x) * 4; I.data[k] = 205 * v; I.data[k + 1] = 168 * v; I.data[k + 2] = 112 * v; I.data[k + 3] = 255; }
  g.putImageData(I, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function tube() {
  const n = RINGS * (SIDES + 1), uv = new Float32Array(n * 2), ix = []; for (let r = 0; r < RINGS; r++) for (let s = 0; s <= SIDES; s++) { const k = r * (SIDES + 1) + s; uv[k * 2] = s / SIDES; uv[k * 2 + 1] = r / SUB * SEG / .055; if (r + 1 < RINGS && s < SIDES) ix.push(k, k + 1, k + SIDES + 1, k + 1, k + SIDES + 2, k + SIDES + 1); }
  const g = new THREE.BufferGeometry(); for (const [k, a, m] of [['position', new Float32Array(n * 3), 3], ['normal', new Float32Array(n * 3), 3], ['uv', uv, 2]]) g.setAttribute(k, new THREE.BufferAttribute(a, m).setUsage(k === 'uv' ? THREE.StaticDrawUsage : THREE.DynamicDrawUsage)); g.setIndex(ix); return g;
}
const cr = (a, b, c, d, t, out) => { const u = t * t, v = u * t; for (const k of ['x', 'y', 'z']) out[k] = .5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * u + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * v); return out; };
function shape(g, p) {
  const P = g.attributes.position, M = g.attributes.normal, side = new V3(1, 0, 0), dir = new V3(), at = new V3(), next = new V3(), up = new V3(), pt = (r, out) => { const i = Math.min(N - 2, Math.floor(r / SUB)), t = r / SUB - i; return cr(p[Math.max(0, i - 1)], p[i], p[i + 1], p[Math.min(N - 1, i + 2)], t, out); };
  pt(0, at); for (let r = 0; r < RINGS; r++) {
    if (r + 1 < RINGS) { pt(r + 1, next); dir.copy(next).sub(at).normalize(); } side.addScaledVector(dir, -side.dot(dir)); if (side.lengthSq() < 1e-4) side.set(dir.y, dir.z, -dir.x).addScaledVector(dir, -side.dot(dir)); side.normalize(); up.crossVectors(dir, side); const e = Math.min(r, RINGS - 1 - r), R = e === 0 ? .002 : e === 1 ? THICK * 1.35 : THICK;
    for (let s = 0; s <= SIDES; s++) { const a = s / SIDES * 6.283185, c = Math.cos(a), d = Math.sin(a), k = r * (SIDES + 1) + s; t1.copy(side).multiplyScalar(c).addScaledVector(up, d); M.setXYZ(k, t1.x, t1.y, t1.z); P.setXYZ(k, at.x + t1.x * R, at.y + t1.y * R, at.z + t1.z * R); } at.copy(next);
  }
  P.needsUpdate = M.needsUpdate = true;
}

/* ---- ropes in the game ----
   Everyone works out the swinging for themselves; who holds which point, knots, and how it lay when let go are what gets told */
export function createRopes(scene, { physics, sync, players, injury, loco, hand, stencil, reflMatrix, tell, sfx, buzz, loud, side }) {
  const tex = texture(), mat = new THREE.MeshLambertMaterial({ map: tex }), matR = new THREE.MeshLambertMaterial({ map: tex, ...stencil }), lump = new THREE.TorusKnotGeometry(.015, .0085, 48, 7, 2, 3), list = new Map(), num = x => typeof x === 'number' && Math.abs(x) < 1e6, key = (no, i) => no + ':' + i, mine = i => key(sync.me, i); let shaken = 0; const was = [new V3(), new V3()];
  const say = m => { if (sync.on) tell(m); }, idOf = R => R.prop.net?.id ?? 0, find = id => [...list.values()].find(R => idOf(R) === id);
  const make = prop => { const g = tube(), R = Object.assign(new Rope(prop.pos.clone(), prop.q), { prop, g, mesh: new THREE.Mesh(g, mat), twin: new THREE.Mesh(g, matR), bump: new THREE.Mesh(lump, mat), bumpR: new THREE.Mesh(lump, matR), who: null, tug: 0 }); for (const m of [R.mesh, R.twin, R.bump, R.bumpR]) { m.frustumCulled = false; scene.add(m); } for (const m of [R.twin, R.bumpR]) { m.matrixAutoUpdate = false; m.renderOrder = 12; } R.twin.matrix.copy(reflMatrix); list.set(prop, R); prop.rope = R; R.state = () => ({ x: R.pack(), ...(R.tie && { t: [R.who.p ?? -1, R.who.d ?? -1, R.tie.a, R.tie.sign] }) }); const s = prop.ropeWas; if (s) { R.unpack(s.x); R.later = s.t; } return R; };
  const drop = R => { letLoose(R); list.delete(R.prop); R.g.dispose(); for (const m of [R.mesh, R.twin, R.bump, R.bumpR]) scene.remove(m); };
  // two hands of anybody: a doll or a player, in the same words
  const partsOf = who => { if (who.d !== undefined) { const d = who.doll && !who.doll.gone ? who.doll : who.d >= 0 ? sync.things.get(who.d)?.p.doll : null; who.doll = d; return d && !d.gone ? d : null; } if (who.p === sync.me) return injury.self.alive ? injury.self.doll : null; const p = players.all.get(who.p); return p?.on ? p.body.doll : null; };
  const W = [new V3(), new V3()], ax = new V3(), wrists = who => { const d = partsOf(who); if (!d || d.off[0] < 5 || d.off[1] < 5) return false; ax.set(0, 0, 0); [4, 7].forEach((n, i) => { const x = d.parts[n]; t1.set(0, 1, 0).applyQuaternion(x.q); W[i].copy(x.pos).addScaledVector(t1, -.082); ax.add(t1); }); if (ax.lengthSq() < .04) ax.set(0, 1, 0).applyQuaternion(d.parts[4].q); ax.normalize(); return true; };
  const everyone = () => [...physics.things.filter(p => p.doll).map(p => ({ d: p.net?.id ?? -1, doll: p.doll })), ...[...players.all].filter(([, p]) => p.on).map(([no]) => ({ p: no }))];
  const taken = who => [...list.values()].some(R => R.tie && (who.p !== undefined ? R.who.p === who.p : partsOf(R.who) === who.doll));
  function letLoose(R) { if (!R.tie) return; const d = partsOf(R.who); if (d && R.who.d !== undefined) physics.bind(d, false); R.untie(); R.who = null; R.tug = 0; }
  function tieUp(R, who, a, sign) { if (R.tie || taken(who) || !wrists(who)) return false; R.who = who; R.knot(a, sign); R.bindTo(W[0], W[1], ax); if (who.d !== undefined) physics.bind(partsOf(who), true); shaken = 0; const at = R.tie.at; sfx.tie(Math.max(.1, loud(at)), side(at)); if (who.p === sync.me) for (const i of [0, 1]) buzz(i, .9, 160); return true; }
  const tieTold = (R, who, a, sign) => { if (!tieUp(R, who, a, sign)) return false; say({ e: 'rope', i: idOf(R), w: 'tie', p: who.p ?? -1, d: who.d ?? -1, a: R.tie.a, s: sign }); return true; }, loosen = R => { const at = R.tie.at; sfx.tie(loud(at) * .7, side(at)); letLoose(R); say({ e: 'rope', i: idOf(R), w: 'untie' }); };
  const me = () => [...list.values()].find(R => R.tie && R.who.p === sync.me && sync.on);
  const caps = [], tmp = { pos: new V3() };
  return {
    list, everyone, wrists, W, tieTold,
    holding: i => { for (const R of list.values()) if (R.pins.has(mine(i))) return R; return null; }, get bound() { return !!me(); },
    grab(i, palm, reach = REACH) {
      let best = null; const tied = me(); for (const R of list.values()) { const n = R.nearest(palm, reach); if (n < 0 || R === tied && n >= R.tie.a - 1 && n <= R.tie.b + 1) continue; const d = R.p[n].distanceTo(palm); if (!best || d < best.d) best = { R, n, d }; } if (!best) return false;
      let { R, n } = best; for (const [k, x] of R.pins) if (x.node === n) n = Math.min(N - 1, n + 1); R.pins.set(mine(i), { node: n, pos: palm.clone(), first: n }); R.wake(); say({ e: 'rope', i: idOf(R), w: 'grab', s: i, n }); return true;
    },
    release(i) { for (const R of list.values()) if (R.pins.delete(mine(i))) { R.wake(); say({ e: 'rope', i: idOf(R), w: 'drop', s: i, x: R.pack() }); } },
    // a shot cuts a knot it goes through
    shot(from, to) { for (const R of list.values()) if (R.tie) { t1.copy(to).sub(from); const l = t1.length(), k = Math.max(0, Math.min(l, t2.copy(R.tie.at).sub(from).dot(t1) / l)); if (t2.copy(from).addScaledVector(t1, k / l).distanceTo(R.tie.at) < .045) loosen(R); } },
    free(who) { for (const R of list.values()) if (R.tie && R.who.p === who) loosen(R); },
    // with both hands tied they move as one: called with where the hands are, next to the head
    join(hands) { if (!me()) return false; t1.copy(hands[0]).add(hands[1]).multiplyScalar(.5); t2.copy(hands[0]).sub(hands[1]).setY(0); if (t2.lengthSq() < 1e-6) t2.set(1, 0, 0); if (t2.x < 0 && Math.abs(t2.x) > Math.abs(t2.z)) t2.negate(); t2.setLength(.045); hands[0].copy(t1).add(t2); hands[1].copy(t1).sub(t2); return true; },
    step(dt) {
      for (const R of [...list.values()]) if (R.prop.dead) drop(R); for (const p of physics.props) if (p.kind === 'rope' && !list.has(p)) make(p); if (!list.size) return;
      caps.length = 0; const add = (c, a, b, r, hand, who) => caps.push({ a, b, r, hand, who }); if (injury.self.alive) for (const c of injury.self.caps) if (!c.gone) add(c, c.wa, c.wb, c.r * .92, c.no > 2 && c.no !== 5, sync.me); for (const [no, p] of players.all) if (p.on) for (const c of p.body.caps) if (!c.gone) add(c, c.wa, c.wb, c.r * .92, c.no > 2 && c.no !== 5, no);
      for (const p of physics.props) if (p.doll && !p.cut) { const s = p.shapes[0], h = s.t === 'box' ? .03 : Math.max(0, s.h.y - s.h.x); t1.set(0, h, 0).applyQuaternion(p.q); add(null, s.c.clone().add(t1), s.c.clone().sub(t1), Math.min(s.h.x, .125) * .95, false, -1); }
      for (const R of list.values()) {
        if (R.later && R.prop.net) { const [p, d, a, s] = R.later; R.later = undefined; tieUp(R, p >= 0 ? { p } : { d }, a, s); }
        const holders = new Set(); for (const [k, x] of [...R.pins]) { const [no, i] = k.split(':').map(Number), palm = no === sync.me ? hand[i].palm : players.all.get(no)?.on ? players.all.get(no).hands[i].palm : null; if (!palm) { R.pins.delete(k); R.wake(); continue; } x.pos.copy(palm); holders.add(no); }
        if (R.tie) { if (!wrists(R.who)) letLoose(R); else R.bindTo(W[0], W[1], ax); }
        if (R.tie) for (const [k, x] of R.pins) { // the loose ends drag whoever is tied up
          const isMine = k.startsWith(sync.me + ':'), end = x.node < R.tie.a ? R.tie.a : x.node > R.tie.b ? R.tie.b : -1, d = t1.copy(x.pos).sub(R.tie.at).length();
          if (end < 0) { if (isMine && R.who.p !== sync.me && (R.tug = d > .15 ? R.tug + dt : 0) > .35) { loosen(R); break; } continue; } // pulling at the knot itself undoes it
          const over = d - Math.abs(end - x.node) * SEG - .05; if (over < 0) continue; t1.divideScalar(d); if (R.who.p === sync.me && !isMine) loco.kick(t1.multiplyScalar(Math.min(.3, over) * 260 * dt), .06);
          else if (isMine && R.who.d !== undefined) { const L = partsOf(R.who).parts; if (L[0].remote) physics.onClaim?.(L[0], true); for (const n of [4, 7]) if (!L[n].remote) { const v = t2.copy(L[n].vel).dot(t1); L[n].body.applyImpulse(t2.copy(t1).multiplyScalar(Math.max(0, Math.min(.5, over) * 150 - v * 6) * dt), true); } }
        }
        const use = caps.filter(c => !(c.hand && holders.has(c.who))); for (const c of use) if (R.still > 1 && R.mid.distanceToSquared(c.a) < 1.5 && c.who >= 0) { const v = c.who === sync.me ? loco.vel : players.all.get(c.who)?.vel; if (v?.lengthSq() > .02) R.wake(); }
        R.step(dt, R.tie ? use.filter(c => t1.copy(c.a).lerp(c.b, .5).distanceToSquared(R.tie.at) > .015) : use, (p, n) => { if (loco.map) return loco.map.sdf(p, n); n.set(0, 1, 0); return p.y - ground.at(p.x, p.z); });
        R.prop.body.setTranslation(R.tie ? R.tie.at : R.mid, false); R.prop.pos.copy(R.tie ? R.tie.at : R.mid);
        // wound round two wrists by somebody who has hold of both sides of it, and pulled tight
        const A = R.pins.get(mine(0)), B = R.pins.get(mine(1)); if (!R.tie && A && B) { const lo = Math.min(A.node, B.node), hi = Math.max(A.node, B.node); for (const who of everyone()) { if (!wrists(who)) continue; const gap = W[0].distanceTo(W[1]); if (gap > NEAR) continue; const c = t3.copy(W[0]).add(W[1]).multiplyScalar(.5).clone(), r = R.wound(c, ax.clone(), gap / 2 + .16); if (Math.abs(r.turns) >= WIND && r.a > lo - 2 && r.b < hi + 2 && r.snug < gap / 2 + .085) { tieTold(R, who, Math.round((r.a + r.b) / 2 - COIL / 2), Math.sign(r.turns)); break; } } }
      }
      const T = me(); if (T) { hand.forEach((h, i) => { const v = was[i].distanceTo(h.palm) / dt - loco.vel.length(); was[i].copy(h.palm); if (v > 1.6 && v < 12) shaken += dt * .5; }); if (shaken > 9) loosen(T); } // fighting it for long enough works it loose
    },
    // desktop: ties up whoever is within reach
    knotNear(at, R) { let best = null; for (const who of everyone()) { if (taken(who) || !wrists(who)) continue; const gap = W[0].distanceTo(W[1]), d = t1.copy(W[0]).add(W[1]).multiplyScalar(.5).distanceTo(at); if (d < 1.3 && gap < (who.doll ? 1.2 : .30) && (!best || d < best.d)) best = { who, d }; } return !!best && tieTold(R, best.who, (N - COIL) >> 1, 1); },
    draw() {
      for (const R of list.values()) { if (R.still < 1.4 || R.tie || !R.drawn) { shape(R.g, R.p); R.drawn = true; } const T = R.tie; R.bump.visible = R.bumpR.visible = !!T; if (T) { R.bump.position.set(0, .068, 0).applyQuaternion(T.q).add(T.at); R.bump.quaternion.copy(T.q); R.bump.updateMatrix(); R.bump.updateMatrixWorld(); R.bumpR.matrix.multiplyMatrices(reflMatrix, R.bump.matrix); } }
    },
    clear() { for (const R of list.values()) for (const i of [0, 1]) R.pins.delete(mine(i)); },
    hear(from, m) {
      if (m.e !== 'rope') return false; const R = find(m.i); if (!R) return true; const s = m.s === 0 || m.s === 1;
      if (m.w === 'grab' && s && Number.isInteger(m.n) && m.n >= 0 && m.n < N) { R.pins.set(key(from, m.s), { node: m.n, pos: R.p[m.n].clone() }); R.wake(); } else if (m.w === 'drop' && s) { R.pins.delete(key(from, m.s)); if (!R.pins.size && !R.tie) R.unpack(m.x); R.wake(); }
      else if (m.w === 'tie' && num(m.p) && num(m.d ?? -1) | (m.d > 0) && Number.isInteger(m.a) && (m.s === 1 || m.s === -1)) tieUp(R, m.p >= 0 ? { p: m.p } : { d: m.d }, m.a, m.s); else if (m.w === 'untie') { if (R.tie) sfx.tie(loud(R.tie.at) * .7, side(R.tie.at)); letLoose(R); } return true;
    },
  };
}
// the coil as one solid thing, for the menu and the aim preview
export function ropeModel() { const c = new THREE.CatmullRomCurve3(Array.from({ length: N }, (_, i) => coilAt(i))); const geo = new THREE.TubeGeometry(c, 150, THICK, 7); const u = geo.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getY(i), u.getX(i) * 43); return { geo, mat: new THREE.MeshLambertMaterial({ map: texture() }) }; }
