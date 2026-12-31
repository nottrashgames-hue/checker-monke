// Arm-swing locomotion. A JavaScript port of the algorithm in Another Axiom's
// GorillaLocomotion (MIT, see THIRD_PARTY.md): hands stick to what they touch, the body moves by
// however far the hand *would* have gone, and the averaged body velocity is kept on release.
import { Vector3 as V3 } from 'three';
const HAND_R = .05, HEAD_R = .15, BODY_R = .14, ARM = 1.0, UNSTICK = 1.0;
const VEL_LIMIT = .4, MAX_JUMP = 6.5, JUMP_MULT = 1.1, SLIDE = .03, HISTORY = .1, G = 9.8;
export const BODY_H = .625;

const n0 = new V3(), pa = new V3(), pb = new V3(), lp = new V3(), gp = new V3(), gn = new V3(), nn0 = new V3();
export class Locomotion {
  constructor() {
    this.pos = new V3(0, 0, 0);         // rig origin
    this.vel = new V3(); this.map = null; this.boxes = []; this.shapes = []; this.held = [null, null]; this.loaded = [false, false]; this.hitProp = null; this.soft = false; this.hist = []; this.avg = new V3(); this.prev = new V3(); this.lastHead = new V3();
    this.hands = [0, 1].map(() => ({ last: new V3(), touching: false, hit: null, n: new V3(0, 1, 0) }));
    this.grounded = false; this.ready = false; this.onTap = null; this.onLand = null; this.onPress = null; this.onHit = null;
    this.probes = null; this.numb = [false, false]; this.meek = [false, false]; this.power = 1; // a held gun's points, arms that cannot do anything, hands that never push you (desktop), and how strong you still are
    this.bodies = []; this.loose = 0; // other players' heads and bellies [{ c, r, vel }], and for how long a blow keeps your hands from holding on
  }
  // signed distance + normal of the whole world: the land and what grows on it (src/forest.js, or a plain floor without one), fixed boxes, and loose props near the player.
  // With `soft` on (head and torso) a prop only counts when it is underneath: you can stand on a ragdoll, or shove it aside
  sdf(p, n) {
    let d = p.y; if (this.map) d = this.map.sdf(p, n); else n.set(0, 1, 0); this.what = this.map?.what ?? 'ground'; this.hitProp = null;
    for (const b of this.boxes) {
      const c = Math.cos(b.yaw), s = Math.sin(b.yaw), X = p.x - b.c.x, Z = p.z - b.c.z;
      const lx = X * c - Z * s, lz = X * s + Z * c, ly = p.y - b.c.y;
      const qx = Math.abs(lx) - b.h.x, qy = Math.abs(ly) - b.h.y, qz = Math.abs(lz) - b.h.z;
      const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0), out = Math.hypot(ox, oy, oz), e = out + Math.min(Math.max(qx, qy, qz), 0);
      if (e < d) {
        d = e; this.what = 'wood'; let nx, ny, nz;
        if (out > 1e-9) { nx = ox * Math.sign(lx); ny = oy * Math.sign(ly); nz = oz * Math.sign(lz); }
        else { nx = ny = nz = 0; if (qx > qy && qx > qz) nx = Math.sign(lx) || 1; else if (qy > qz) ny = Math.sign(ly) || 1; else nz = Math.sign(lz) || 1; }
        n.set(nx * c + nz * s, ny, -nx * s + nz * c).normalize();
      }
    }
    if (!this.probes) for (const s of this.shapes) {
      if (s.prop.dead || this.soft && p.y < s.top + .02) continue;
      const l = lp.copy(p).sub(s.c).applyQuaternion(s.qi), rad = s.t === 'cyl' ? Math.hypot(l.x, l.z) : 0;
      if (s.t === 'cap') { const y = Math.max(-s.h.y, Math.min(s.h.y, l.y)), e = Math.hypot(l.x, l.y - y, l.z) - s.h.x; if (e >= d) continue; d = e; this.what = 'body'; this.hitProp = s.prop; n.set(l.x, l.y - y, l.z); if (n.lengthSq() < 1e-9) n.set(0, 1, 0); n.applyQuaternion(s.q).normalize(); continue; }
      const qx = s.t === 'cyl' ? rad - s.h.x : Math.abs(l.x) - s.h.x, qy = Math.abs(l.y) - s.h.y, qz = s.t === 'cyl' ? -1 : Math.abs(l.z) - s.h.z;
      const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0), out = Math.hypot(ox, oy, oz), e = out + Math.min(Math.max(qx, qy, qz), 0);
      if (e >= d) continue; d = e; this.what = 'wood'; this.hitProp = s.prop; let nx = ox, ny = oy, nz = oz;
      if (out <= 1e-9) { nx = ny = nz = 0; if (qx > qy && qx > qz) nx = 1; else if (qy > qz) ny = 1; else nz = 1; }
      if (s.t === 'cyl') n.set(nx * (rad > 1e-6 ? l.x / rad : 1), ny * (Math.sign(l.y) || 1), nx * (rad > 1e-6 ? l.z / rad : 0)); else n.set(nx * (Math.sign(l.x) || 1), ny * (Math.sign(l.y) || 1), nz * (Math.sign(l.z) || 1));
      n.applyQuaternion(s.q).normalize();
    }
    return d;
  }
  // how far a hand is from touching anything: the palm, or every point of the gun in it. A gun only meets the world, not loose things
  gap(p, r, n) { const L = this.probes; if (!L) return this.sdf(p, n) - r; let best = 9, what = 'ground'; for (const q of L) { const d = this.sdf(gp.copy(p).add(q.o), gn) - q.r; if (d < best) { best = d; what = this.what; n.copy(gn); } } this.what = what; return best; }
  // sweep a sphere (or a gun); returns the resting centre, or null when the way is clear
  sweep(start, r, move, out, nrm) {
    const L = move.length(); out.copy(start); let t = 0;
    for (let i = 0; i < 48; i++) {
      const d = this.gap(out, r, nrm);
      if (d < 5e-4) {
        if (d < -1e-4) out.addScaledVector(nrm, -d);
        if (move.dot(nrm) < 0) return true;
        if (L < 1e-9) return false;
        t += .004;                          // already touching but leaving: step off
      } else t += d;
      if (t >= L) { out.copy(start).add(move); let e = this.gap(out, r, nrm); if (e >= 0) return false; for (let k = 0; k < 4 && e < 0; k++) { out.addScaledVector(nrm, -e); if (this.probes) e = this.gap(out, r, nn0); else break; if (e < 0) nrm.copy(nn0); } return true; }
      out.copy(start).addScaledVector(move, t / L);
    }
    return false;
  }
  sweepSlide(start, r, move, out, slip) {
    const n = new V3(); if (!this.sweep(start, r, move, out, n)) return null;
    const what = this.what, prop = this.hitProp, rest = pa.copy(start).add(move).sub(out); rest.addScaledVector(n, -rest.dot(n)).multiplyScalar(slip);
    const first = pb.copy(out).clone(); this.sweep(first, r, rest, out, n0); return { n, what, prop };
  }
  reach(head, h) { const d = h.clone().sub(head), l = d.length(); return l < ARM ? h : head.clone().addScaledVector(d, ARM / l); }
  reset(headL, handsL, toWorld) { this.vel.set(0, 0, 0); this.hist.length = 0; this.avg.set(0, 0, 0); this.prev.copy(this.pos); this.lastHead.copy(toWorld(headL)); handsL.forEach((h, i) => { this.hands[i].last.copy(toWorld(h)); this.hands[i].touching = false; }); this.loaded[0] = this.loaded[1] = false; this.ready = true; }
  turned(yaw) { const a = new V3(0, 1, 0); this.vel.applyAxisAngle(a, yaw); for (const h of this.hist) h.v.applyAxisAngle(a, yaw); }
  // knocked, dragged or thrown: your grip on the ground goes for a moment, so it really moves you
  kick(v, loose = .25) { this.vel.add(v).clampLength(0, 11); this.loose = Math.max(this.loose, loose); if (loose > .1) { this.hist.length = 0; this.avg.set(0, 0, 0); } }
  // call after moving the rig by hand (turning, teleporting) so it does not count as speed
  rebase(headL, handsL, toWorld) { this.prev.copy(this.pos); this.lastHead.copy(toWorld(headL)); }

  step(dt, headL, handsL, toWorld) {
    if (!this.ready) this.reset(headL, handsL, toWorld);
    const { pos, vel, hands } = this; this.map?.focus(toWorld(headL));
    /* rigidbody: gravity, then keep the head and torso out of the world */
    vel.y -= G * dt; const vyIn = vel.y; pos.addScaledVector(vel, dt);
    this.soft = true; const was = this.grounded; this.grounded = false; const nn = new V3();
    for (const [dy, r] of [[0, HEAD_R], [-.25, BODY_R], [-(BODY_H - BODY_R), BODY_R]]) {
      const p = toWorld(headL); p.y += dy; const d = this.sdf(p, nn) - r;
      if (d < 0) { pos.addScaledVector(nn, -d); const v = vel.dot(nn); if (v < 0) vel.addScaledVector(nn, -v); if (nn.y > .7) this.grounded = true; }
    }
    if (this.grounded) { // belly drags on the grass
      const s = Math.hypot(vel.x, vel.z), k = s > 1e-5 ? Math.max(0, s - 5.5 * dt) / s : 0; vel.x *= k; vel.z *= k;
      if (!was && vyIn < -1.5) this.onLand?.(-vyIn);
    }
    // two players cannot be in the same place: each gives way by half, and speed passes from one to the other
    for (const [dy, r] of [[-.02, .13], [-.27, .15], [-.44, .15]]) { const p = toWorld(headL); p.y += dy; for (const b of this.bodies) { nn.copy(p).sub(b.c); const l = nn.length(), over = r + b.r - l; if (over <= 0) continue; if (l > 1e-4) nn.divideScalar(l); else nn.set(1, 0, 0); if (nn.y < .7) nn.setY(nn.y * .3).normalize(); pos.addScaledVector(nn, Math.min(over * .5, .04)); const v = nn.dot(vel) - nn.dot(b.vel); if (v < 0) { vel.addScaledVector(nn, -v * .6); if (v < -1) this.loose = Math.max(this.loose, .12); if (v < -1.2) this.onBump?.(b, -v); } } }
    this.soft = false; const loose = this.loose > 0; this.loose = Math.max(0, this.loose - dt);
    /* hands */
    const cur = i => { const h = toWorld(headL); return this.reach(h, toWorld(handsL[i])); };
    const fin = new V3(), move = new V3(), g = -2 * G * dt * dt, col = [false, false], hard = [1, 1], push = [new V3(), new V3()], slam = Math.hypot(vel.x, vel.y, vel.z);
    for (let i = 0; i < 2; i++) {
      const c = cur(i), h = hands[i], H = this.held[i], gun = H?.probes; if (this.numb[i]) { this.loaded[i] = h.touching = false; h.last.copy(c); continue; }
      if (H && !gun) { // something is in this hand: when it is jammed against the world, it props the player up like a crutch
        const e = move.copy(c).sub(H.anchor); let n = null, dn = 0; for (const m of H.contacts) { const q = e.dot(m); if (!n || q < dn) { n = m; dn = q; } }
        // contact can flicker for a frame or two while something is planted; that must not drop the player
        if (n) { H.jam.copy(n); H.slack = 0; } else if (this.loaded[i] && (H.slack += dt) < .06) { n = H.jam; dn = e.dot(n); }
        const side = n ? Math.sqrt(Math.max(0, e.lengthSq() - dn * dn)) : 0, was = this.loaded[i];
        this.loaded[i] = !!n && (was ? dn < .008 && side < .07 : dn < -.012 && side < .02 - dn * 1.3);
        H.loaded = this.loaded[i]; if (this.loaded[i]) { push[i].copy(e).negate(); col[i] = true; h.n.copy(n); if (!was) this.onTap?.(i, Math.min(1, -dn * 12 + slam * .06), 'wood'); vel.set(0, 0, 0); }
        continue;
      }
      this.loaded[i] = false; move.copy(c).sub(h.last); move.y += g;
      if (gun) this.probes = gun; if (loose) h.touching = false; const hit = this.sweepSlide(h.last, HAND_R, move, fin, loose ? 1 : .001); this.probes = null; if (gun) { if (!hit) H.clear = true; if (!H.clear || this.meek[i]) continue; } // one picked up off the ground does not throw you into the air
      if (hit) {
        push[i].copy(h.touching ? h.last : fin).sub(c); col[i] = true; h.n.copy(hit.n);
        if (hit.prop) { // loose things only push back as hard as their weight allows, unless something is holding them up
          const m = hit.prop.K.mass, k = hard[i] = hit.n.y > .5 && hit.prop.vel.lengthSq() < 1 ? 1 : m / (m + 22);
          if (!h.touching) this.onHit?.(i, hit.prop, fin, move.clone().divideScalar(Math.max(dt, .004)));
          this.onPress?.(i, hit.prop, fin, c.clone().sub(fin), dt); push[i].multiplyScalar(k); if (k < 1) h.last.copy(fin);
        }
        if (!h.touching) this.onTap?.(i, Math.min(1, (move.length() / Math.max(dt, .004)) / 4 + slam * .05), hit.what);
        if (!loose) vel.multiplyScalar(1 - hard[i]); else if (vel.y < 0 && hit.n.y > .7) vel.y *= .6;
      }
    }
    const both = (col[0] || hands[0].touching) && (col[1] || hands[1].touching);
    const mv = push[0].add(push[1]); if (both) mv.multiplyScalar(.5);
    // the head must not be dragged through anything
    this.soft = true;
    move.copy(toWorld(headL)).add(mv).sub(this.lastHead);
    if (this.sweepSlide(this.lastHead, HEAD_R * .98, move, fin, 1)) mv.copy(fin).sub(toWorld(headL));
    this.soft = false; pos.add(mv);
    const head = toWorld(headL); this.lastHead.copy(head);
    // torso on the floor again after the push, so pressing down lifts you and pulling up never sinks you
    const low = BODY_H + (this.map?.height(head.x, head.z) ?? 0); if (head.y < low) { pos.y += low - head.y; this.lastHead.y = low; }
    for (let i = 0; i < 2; i++) {
      const c = cur(i), h = hands[i]; const H = this.held[i], gun = H?.probes; if (this.numb[i]) { h.last.copy(c); continue; } if (H && !gun) { h.last.copy(H.anchor); continue; } move.copy(c).sub(h.last);
      if (gun) this.probes = gun; const hit = this.sweepSlide(h.last, HAND_R, move, fin, loose || this.meek[i] && gun ? 1 : both ? SLIDE : .001); this.probes = null;
      if (hit) { h.last.copy(fin); col[i] = !gun || !!H.clear && !this.meek[i]; h.n.copy(hit.n); } else h.last.copy(c);
    }
    /* averaged velocity -> launch. Time based, so 72 / 90 / 120 Hz headsets all jump the same */
    this.hist.push({ v: pos.clone().sub(this.prev).divideScalar(dt), dt }); this.prev.copy(pos);
    let T = this.hist.reduce((s, h) => s + h.dt, 0); while (this.hist.length > 1 && T - this.hist[0].dt > HISTORY) T -= this.hist.shift().dt;
    this.avg.set(0, 0, 0); for (const h of this.hist) this.avg.addScaledVector(h.v, h.dt / Math.max(T, HISTORY));
    if (!loose) if (col[0] && hard[0] === 1 || col[1] && hard[1] === 1) { const s = this.avg.length(); if (s > VEL_LIMIT) vel.copy(this.avg).multiplyScalar(Math.min(JUMP_MULT * (.55 + .45 * this.power), MAX_JUMP * this.power / s)); }
    for (let i = 0; i < 2; i++) {
      const c = cur(i), h = hands[i];
      if ((!this.held[i] || this.held[i].probes) && col[i] && c.distanceTo(h.last) > UNSTICK && this.sdf(c, nn) > HAND_R) { h.last.copy(c); col[i] = false; }
      h.touching = col[i];
    }
  }
}
