// Keeps everyone's loose things the same. Each thing has one owner, who works out how it moves and sends that along with
// their own hands; whoever touches it next becomes the owner. When two grab at once the later claim wins, then the lower number.
import { Vector3 as V3, Quaternion as Q } from 'three';
import { KINDS } from './physics.js';
export const RATE = 25, DELAY = 100, AWAY = 2500; // packets a second, how far in the past others are shown (ms), and when someone counts as gone quiet
const FULL = 48, FAR = 5000, LIMBS = [2, 3, 5, 6], NONE = { pos: new V3(), q: new Q() }, root = p => p.doll ? p.doll.parts[0] : p, int = (x, a, b) => Number.isInteger(x) && x >= a && x <= b, num = (x, m) => typeof x === 'number' && Math.abs(x) <= m;

/* ---- shots as text: [part, where in the rest pose, which way it flew] ---- */
export const packHits = L => L.slice(0, 12).map(h => [h.no, ...h.rest.toArray().map(x => +x.toFixed(4)), ...h.dir.toArray().map(x => +x.toFixed(2))]);
export const goodHits = L => { if (!Array.isArray(L) || !L.length || L.length > 12) return null; const out = []; for (const h of L) { if (!Array.isArray(h) || h.length !== 7 || !int(h[0], 0, 7) || !h.every(x => num(x, 8))) return null; const dir = new V3(...h.slice(4)); if (dir.lengthSq() < .1) return null; out.push({ no: h[0], rest: new V3(...h.slice(1, 4)), dir: dir.normalize() }); } return out; };

/* ---- packing ---- */
export class Writer {
  constructor(n = 2048) { this.v = new DataView(new ArrayBuffer(n)); this.at = 0; }
  u8(x) { this.v.setUint8(this.at, x); this.at += 1; return this; } u16(x) { this.v.setUint16(this.at, x); this.at += 2; return this; } u32(x) { this.v.setUint32(this.at, x >>> 0); this.at += 4; return this; }
  pos(p) { for (const k of ['x', 'y', 'z']) { this.v.setFloat32(this.at, p[k]); this.at += 4; } return this; }
  quat(q) { for (const k of ['x', 'y', 'z', 'w']) { this.v.setInt16(this.at, Math.round(Math.max(-1, Math.min(1, q[k])) * 32767)); this.at += 2; } return this; }
  done() { return this.v.buffer.slice(0, this.at); }
}
export class Reader { // throws on anything short or silly; nothing that is not a number ever reaches the physics
  constructor(v) { this.v = v; this.at = 0; }
  get more() { return this.at < this.v.byteLength; }
  u8() { return this.v.getUint8(this.at++); } u16() { this.at += 2; return this.v.getUint16(this.at - 2); } u32() { this.at += 4; return this.v.getUint32(this.at - 4); }
  pos() { const a = [0, 4, 8].map(o => this.v.getFloat32(this.at + o)); this.at += 12; if (!a.every(x => num(x, FAR))) throw new Error('bad position'); return new V3(...a); }
  quat() { const q = new Q(...[0, 2, 4, 6].map(o => this.v.getInt16(this.at + o) / 32767)); this.at += 8; if (q.lengthSq() < .5) throw new Error('bad turn'); return q.normalize(); }
}
// snapshots in the order they were sent; `at(t)` gives the two around t and how far between them it is
export class Track {
  constructor() { this.s = []; }
  add(t, x) { const s = this.s; if (s.length && t <= s[s.length - 1].t) return; if (s.length && t - s[s.length - 1].t > 400) s.push({ t: t - 60, x: s[s.length - 1].x }); s.push({ t, x }); if (s.length > 40) s.shift(); }
  at(t) { const s = this.s; if (!s.length) return null; while (s.length > 2 && s[1].t <= t) s.shift(); if (s.length === 1 || t <= s[0].t) return [s[0].x, s[0].x, 0]; return [s[0].x, s[1].x, Math.min(1, (t - s[0].t) / (s[1].t - s[0].t))]; }
}

export class Sync {
  // tell(event, to) and blast(buffer) send; now() is in milliseconds
  constructor(physics, { tell, blast, now = () => performance.now() }) {
    Object.assign(this, { physics, tell, blast, now }); this.on = false; this.me = 0; this.mute = false; this.count = 0; this.things = new Map(); this.dead = new Set(); this.guests = new Map(); this.T = 0; this.due = 0; this.onArrive = this.onSound = null;
    const say = f => (...x) => { if (this.on && !this.mute) f(...x); };
    physics.onSpawn = say(p => { this.enlist(p); this.tell({ ...this.describe(p), f: 1 }); });
    physics.onGone = say(p => { const n = root(p).net; if (!n) return; this.forget(n); this.tell(physics.smashing ? { e: 'smash', i: n.id, x: this.pose(p), v: p.vel.toArray().map(x => +x.toFixed(2)) } : { e: 'gone', i: n.id }); });
    physics.onWound = say((what, doll, j) => { const n = doll.parts[0].net; if (n) this.tell({ e: what, i: n.id, ...(what === 'break' ? { l: j.limb, o: j.out.toArray() } : { w: j.way }) }); });
    physics.onBruise = (p, at, power) => { const n = root(p).net, h = [p.no, ...at.clone().sub(p.pos).applyQuaternion(p.q.clone().invert()).toArray().map(x => +x.toFixed(3)), +power.toFixed(2)], log = p.doll.log ??= []; if (log.length > 30) log.shift(); log.push(h); if (this.on && !this.mute && n) this.tell({ e: 'hurt', i: n.id, h }); };
    physics.onRack = (p, home) => { this.onRack?.(p, home); const n = p.net; if (this.on && !this.mute && n) this.tell({ e: 'rack', i: n.id, h: home ? 1 : 0 }); };
    physics.onClaim = (p, soft) => this.claim(p, soft); physics.onDrive = dt => this.drive(dt);
  }
  quietly(f) { const was = this.mute; this.mute = true; try { return f(); } finally { this.mute = was; } }

  /* ---- coming and going ---- */
  // `first`: my own world is the one everyone gets. Otherwise mine is emptied and the host sends theirs
  start(me, first) { this.stop(); this.on = true; this.me = me; this.count = 0; this.dead.clear(); if (first) for (const p of this.physics.things) this.enlist(p); else this.quietly(() => { this.physics.release(0); this.physics.release(1); for (const p of [...this.physics.things]) this.physics.remove(p); }); }
  stop() { for (const n of this.things.values()) { if (n.owner !== this.me) this.take(n); n.p.net = undefined; } this.on = false; this.things.clear(); this.guests.clear(); this.physics.others.length = 0; }
  greet(no) { for (const n of this.things.values()) this.tell(this.describe(n.p), no); }
  // who is here now, from the lobby's list
  roster(nos) { for (const no of this.guests.keys()) if (!nos.includes(no)) this.guests.delete(no); for (const no of nos) if (no !== this.me && !this.guests.has(no)) this.guests.set(no, { no, off: null, seen: this.now(), body: new Track(), hidden: true }); }
  away(g) { return this.now() - g.seen > AWAY; }

  /* ---- who owns what ---- */
  enlist(p, id = (this.me * 65536 + (this.count = this.count + 1 & 65535)) >>> 0, owner = this.me, epoch = 0) { const n = { id, p: root(p), owner, epoch, track: new Track(), at: -1e9, rest: 0, up: false }; n.p.net = n; this.things.set(id, n); return n; }
  forget(n) { this.things.delete(n.id); this.dead.add(n.id); if (this.dead.size > 3000) this.dead.delete(this.dead.values().next().value); n.p.net = undefined; }
  take(n) { n.track = new Track(); this.physics.setRemote(n.p, false); this.physics.adopt(n.p, n.up); }
  claim(p, soft) { const n = root(p).net; if (!this.on || !n || n.owner === this.me || soft && this.now() - n.at < 400) return; n.owner = this.me; n.epoch++; n.at = this.now(); n.rest = 0; this.take(n); this.tell({ e: 'own', i: n.id, n: n.epoch }); }
  yield(n, owner, epoch) { n.epoch = epoch; n.at = this.now(); n.track = new Track(); n.owner = owner; this.physics.holds.forEach((h, i) => { if (h && root(h.prop) === n.p) this.physics.release(i); }); this.physics.setRemote(n.p, true); }
  beats(n, from, epoch) { return epoch > n.epoch || epoch === n.epoch && from < n.owner; }
  mayClear(p) { const n = root(p).net; return !this.on || this.me === this.hostNo || !n || n.id >>> 16 === this.me; } // guests only clear away what they made

  /* ---- things as text, for events ---- */
  pose(p) { return [...p.pos.toArray(), ...p.q.toArray()].map(x => +x.toFixed(4)); }
  describe(p) { p = root(p); const n = p.net, d = p.doll; return { e: 'spawn', i: n.id, k: d?.brain ? (d.brain.mode === 'wander' ? 'wanderer' : 'stander') : p.kind, o: n.owner, n: n.epoch, x: d ? d.parts.map(x => this.pose(x)) : [this.pose(p)], ...(d && { l: d.look, u: d.brain?.life > .5 ? 1 : 0, b: d.breaks.map(b => [b.limb, ...b.out.toArray()]), j: d.jaw.state === 'in' ? 0 : d.jaw.way, z: d.brain?.out ? 1 : 0, ...(d.tint && { c: d.tint }), h: d.log ?? [] }) }; }
  goodPose(x) { return Array.isArray(x) && x.length === 7 && x.every(v => num(v, FAR)) && Math.hypot(...x.slice(3)) > .5; }
  place(p, x) { p.pos.set(...x.slice(0, 3)); p.q.set(...x.slice(3)).normalize(); p.body.setTranslation(p.pos, true); p.body.setRotation(p.q, true); this.physics.refresh(p); }

  hear(from, m) {
    if (!this.on) return; const P = this.physics, n = this.things.get(m.i), part = no => int(no, 0, 7) ? n.p.doll?.parts[no] : null, vec = a => Array.isArray(a) && a.length === 3 && a.every(x => num(x, 100)) ? new V3(...a) : null;
    this.quietly(() => {
      if (m.e === 'spawn') {
        if (n || !int(m.i, 0, 2 ** 32 - 1) || this.dead.has(m.i) || this.things.size >= FULL || !Object.hasOwn(KINDS, m.k) || m.k === 'gun' || !int(m.o, 0, 65535) || !int(m.n, 0, 65535) || !Array.isArray(m.x) || !m.x.every(x => this.goodPose(x))) return;
        const doll = m.k === 'doll' || !!KINDS[m.k].brain; if (m.x.length < (doll ? 8 : 1) || m.x.length > 12) return; const p = P.spawn(m.k, new V3(...m.x[0].slice(0, 3)), new Q(...m.x[0].slice(3)).normalize(), { theirs: true, tint: Array.isArray(m.c) && m.c.length === 3 && m.c.every(c => typeof c === 'string' && /^#[0-9a-f]{6}$/.test(c)) ? m.c : null }), N = this.enlist(p, m.i, m.o, m.n);
        if (doll) { const d = p.doll; d.look = int(m.l, 0, 1e9) ? m.l : 0; N.up = !!m.u; if (m.z && d.brain) d.brain.out = true; d.parts.forEach((x, i) => this.place(x, m.x[i])); if (Array.isArray(m.b)) for (const b of m.b.slice(0, 4)) { const o = Array.isArray(b) && vec(b.slice(1)); if (o && LIMBS.includes(b[0])) P.crack(d.parts[b[0]], o.applyQuaternion(d.parts[b[0]].q)); } d.parts.slice(8).forEach((x, i) => m.x[8 + i] && this.place(x, m.x[8 + i])); if (m.j) this.jaw(d, m.j); N.log = Array.isArray(m.h) ? m.h.slice(0, 42) : []; } else this.place(p, m.x[0]);
        P.setRemote(p, m.o !== this.me); if (p.doll?.tint) p.doll.parts.forEach(x => x.born -= 9); /* a body that dropped, not something made */ else if (m.f) this.onArrive?.(p, from); return;
      }
      if (!n) return;
      if (m.e === 'own') { if (int(m.n, 0, 65535) && this.beats(n, from, m.n)) this.yield(n, from, m.n); }
      else if (m.e === 'gone') { this.forget(n); P.remove(n.p); }
      else if (m.e === 'smash') { const v = vec(m.v); if (!n.p.K.toughness || !v || !this.goodPose(m.x)) return; this.forget(n); this.place(n.p, m.x); n.p.vel.copy(v); P.shatter(n.p, v.clone()); }
      else if (m.e === 'break') { const p = part(m.l), o = vec(m.o); if (p && o && LIMBS.includes(m.l)) P.crack(p, o.applyQuaternion(p.q)); }
      else if (m.e === 'jawbreak') { if (n.p.doll) this.jaw(n.p.doll, m.w); }
      else if (m.e === 'hurt') this.bruise(n, m.h);
      else if (m.e === 'shot') { const h = goodHits(m.h); if (h && n.p.doll) this.wound(n.p, h, m.z); }
      else if (m.e === 'rack') { if (n.p.arm) { n.p.arm.back = !m.h; if (m.h) n.p.arm.ready = true; this.onRack?.(n.p, !!m.h); } }
      else if (m.e === 'thud') { if (num(m.p, 1)) this.onSound?.(n.p, m.p); }
    });
  }
  jaw(d, way) { d.jaw.way = way < 0 ? -1 : 1; this.physics.unjaw(d); }
  // shot, here or elsewhere: hits as in gore.js. `out`: it will not get up again
  shot(p, hits, out) { p = root(p); const n = p.net; this.wound(p, hits, out); if (this.on && n) this.tell({ e: 'shot', i: n.id, h: packHits(hits), z: out ? 1 : 0 }); }
  wound(p, hits, out, quiet = false) { const log = p.doll.log ??= []; for (const h of packHits(hits)) { if (log.length > 40) log.shift(); log.push(h); } if (out && p.doll.brain) p.doll.brain.out = true; this.onShot?.(p.doll, hits, quiet); }
  bruise(n, h) { if (Array.isArray(h) && h.length === 7) { const g = goodHits([h]); if (g && n.p.doll) this.wound(n.p, g, false, true); return; } if (!n.p.doll || !Array.isArray(h) || h.length !== 5 || !int(h[0], 0, 7) || !h.every(x => num(x, 8))) return; const p = n.p.doll.parts[h[0]], log = n.p.doll.log ??= []; if (log.length > 30) log.shift(); log.push(h); this.physics.onHurt?.(p, new V3(h[1], h[2], h[3]).applyQuaternion(p.q).add(p.pos), Math.max(0, Math.min(1.2, h[4]))); }

  /* ---- where everything is, many times a second ---- */
  clock(g, t) { const d = this.now() - t; g.off = g.off === null || d < g.off || d - g.off > 1000 ? d : g.off + (d - g.off) * .01; g.seen = this.now(); }
  got(from, view) {
    const g = this.guests.get(from); if (!this.on || !g) return; const r = new Reader(view);
    try {
      const type = r.u8(); r.u16(); const t = r.u32();
      if (type === 1) { const f = r.u8(), s = { gun: null }; g.hidden = !!(f & 1); if (!g.hidden) { s.head = r.pos(); s.headQ = r.quat(); s.hands = [0, 1].map(() => ({ palm: r.pos(), q: r.quat(), curl: [0, 1, 2].map(() => r.u8() / 255) })); if (f & 2) s.gun = { pos: r.pos(), q: r.quat() }; if (g.was) g.body = new Track(); g.body.add(t, s); } g.was = g.hidden; this.clock(g, t); }
      else if (type === 2) while (r.more) {
        const id = r.u32(), epoch = r.u16(), f = r.u8(), mask = r.u8(), n = this.things.get(id), doll = f & 4, parts = []; const count = doll ? 8 + LIMBS.filter((_, i) => mask >> i & 1).length : 1; for (let i = 0; i < count; i++) parts.push({ pos: r.pos(), q: r.quat() });
        if (!n || !!doll !== !!n.p.doll) continue; if (n.owner !== from || epoch !== n.epoch) { if (n.owner === from || !this.beats(n, from, epoch)) continue; this.yield(n, from, epoch); }
        n.track.add(t, { parts, mask }); n.up = !!(f & 2); if (n.p.arm) { n.p.arm.slide = mask / 255; n.p.arm.ready = !!(f & 8); } if (!!(f & 1) !== !!n.p.theirs) this.physics.setRemote(n.p, true, !!(f & 1));
      }
    } catch { /* a damaged packet: the next one is along in a moment */ }
  }
  // me = { hidden, head, headQ, hands: [{ palm, q, curl }], gun }
  tick(me) {
    if (!this.on) return; const now = this.now(); this.T = now; this.heir();
    this.physics.others.length = 0; for (const g of this.guests.values()) { const s = this.shown(g); if (s) this.physics.others.push(s[1].head); }
    for (const n of this.things.values()) if (n.log && n.p.doll.shown) { const L = n.log; n.log = null; n.p.doll.log = []; this.quietly(() => { for (const h of L) this.bruise(n, h); }); }
    if (now < this.due) return; this.due = Math.max(this.due + 1000 / RATE, now - 100);
    const w = new Writer(); w.u8(1).u16(0).u32(now).u8((me.hidden ? 1 : 0) | (me.gun ? 2 : 0)); if (!me.hidden) { w.pos(me.head).quat(me.headQ); for (const h of me.hands) { w.pos(h.palm).quat(h.q); for (const c of h.curl) w.u8(Math.max(0, Math.min(1, c)) * 255); } if (me.gun) w.pos(me.gun.pos).quat(me.gun.q); } this.blast(w.done());
    let b = null; const flush = () => { if (b) this.blast(b.done()); b = null; };
    for (const n of this.things.values()) {
      if (n.owner !== this.me) continue; const p = n.p, d = p.doll; if ((d ? d.parts : [p]).every(x => x.body.isSleeping())) { if (n.rest > 5 && now - n.sent < 1500) continue; n.rest++; } else n.rest = 0; n.sent = now; // lying still: just a reminder now and then
      const mask = d ? LIMBS.reduce((m, l, i) => m | (d.low[l] ? 1 << i : 0), 0) : p.arm ? Math.round(p.arm.slide * 255) : 0, parts = d ? [...d.parts.slice(0, 8), ...LIMBS.map(l => d.low[l]).filter(Boolean)] : [p];
      if (b && b.at + 8 + parts.length * 20 > 1100) flush(); b ??= new Writer().u8(2).u16(0).u32(now); b.u32(n.id).u16(n.epoch).u8((this.physics.isHeld(p) ? 1 : 0) | (d?.brain?.life > .5 ? 2 : 0) | (d ? 4 : 0) | (p.arm?.ready ? 8 : 0)).u8(mask); for (const x of parts) b.pos(x.pos).quat(x.q);
    }
    flush();
  }
  // things whose owner has left, or whose page is asleep, go to the longest-standing player who is awake
  heir() { const here = no => no === this.me || this.guests.has(no) && !this.away(this.guests.get(no)); let first = this.me; for (const no of this.guests.keys()) if (no < first && here(no)) first = no; if (first === this.me) for (const n of this.things.values()) if (!here(n.owner)) this.claim(n.p); }
  thud(p, power) { const n = root(p).net; if (this.on && !this.mute && n && n.owner === this.me && power > .08) this.tell({ e: 'thud', i: n.id, p: +power.toFixed(2) }); }

  // what a guest looks like right now: [before, after, between], or null
  shown(g) { return g.hidden || g.off === null || this.away(g) ? null : g.body.at(this.T - g.off - DELAY); }
  drive(dt) {
    if (!this.on) return; this.T += dt * 1000;
    for (const n of this.things.values()) {
      if (n.owner === this.me) continue; const g = this.guests.get(n.owner), s = g && g.off !== null && n.track.at(this.T - g.off - DELAY); if (!s) continue; const [a, b, k] = s, d = n.p.doll;
      const go = (x, A, B) => { if (x && A && B) this.physics.carry(x, NONE.pos.lerpVectors(A.pos, B.pos, k), NONE.q.slerpQuaternions(A.q, B.q, k)); };
      if (!d) { go(n.p, a.parts[0], b.parts[0]); continue; } for (let i = 0; i < 8; i++) go(d.parts[i], a.parts[i], b.parts[i]);
      const at = (x, i) => x.mask >> i & 1 ? x.parts[8 + LIMBS.filter((_, j) => j < i && x.mask >> j & 1).length] : x.parts[LIMBS[i]]; LIMBS.forEach((l, i) => go(d.low[l], at(a, i), at(b, i)));
    }
  }
}
