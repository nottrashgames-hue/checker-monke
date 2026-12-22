import { Vector3 as V3, Quaternion as Q } from 'three';
// A ragdoll: the ape's own proportions (rig in assets/body.json, metres from the middle of the head), as jointed parts.
// Each part's local Y runs along its bone. `r0` turns that into the rest pose.
export const DOLL_AT = new V3(0, -.36, .072), NECK = new V3(0, -.135, .072), along = s => new V3(s * .6816, -.7317, 0), on = (s, t) => new V3(s * .142, -.215, .072).addScaledVector(along(s), t);
const limb = (name, mass, r, half, c, r0 = new Q(), shade = .22, box = null) => ({ name, c, r0, K: { name: 'Ragdoll', mass, bottom: r, shade, sound: 'doll', shapes: [box ? { t: 'box', h: box, p: [0, 0, 0] } : { t: 'cyl', round: true, h: [r, half + r, r], p: [0, 0, 0] }] } });
const armOf = s => { const r0 = new Q().setFromUnitVectors(new V3(0, 1, 0), along(s)); return [limb('upper', .28, .046, .09, on(s, .155), r0), limb('fore', .26, .043, .09, on(s, .465), r0), limb('hand', .22, .035, 0, on(s, .680), r0, .2, [.034, .052, .034])]; };
export const DOLL = { at: DOLL_AT, parts: [limb('torso', 1.0, .125, .10, DOLL_AT, new Q(), .56), limb('head', .7, .128, 0, new V3(0, -.004, .022), new Q(), .40), ...armOf(1), ...armOf(-1)],
  joints: [{ a: 0, b: 1, at: NECK, max: .75 }, ...[1, -1].flatMap((s, i) => { const u = 2 + i * 3; return [{ a: 0, b: u, at: on(s, 0), max: 1.6 }, { a: u, b: u + 1, at: on(s, .31), hinge: along(s).cross(new V3(0, 0, -1)).normalize() }, { a: u + 1, b: u + 2, at: on(s, .62), max: .95 }]; })] };
/* ---- a body torn down the middle ---- 
   The split starts at the bottom and works its way up. Below it the two halves are separate bodies; above it they still
   move as one. `doll.split.front` is how far up it has come, in rest height. */
export const FLOOR = -.612, HEADTOP = .140, JAWC = new V3(0, -.100, -.035), HINGE = new V3(0, -.065, .012);
const A = new V3(), B = new V3(), F = new V3(), q = new Q(), HALF = [new V3(), new V3()];
export const opened = (doll, y) => { const s = doll.split; if (!s) return 0; const t = Math.min(1, Math.max(0, (y - s.front + .10) / .112)); return 1 - t * t * (3 - 2 * t); }; // the same curve as in src/flesh.js
export const halfOf = (doll, no, side) => side < 0 && doll.twin?.[no] || doll.parts[no];
// where the unsplit frame of part `no` (0 torso, 1 head) is now
export function middle(doll, no, pos, quat) {
  const R = doll.parts[no], L = doll.twin?.[no], c = DOLL.parts[no].c; if (!L) { pos.copy(R.pos); quat.copy(R.q); return; }
  const y = no ? Math.max(NECK.y, doll.split.front) : Math.min(NECK.y, doll.split.front); quat.copy(R.q).slerp(L.q, .5); F.set(0, y, no ? .03 : .07).sub(c); HALF[0].copy(F).applyQuaternion(R.q).add(R.pos); HALF[1].copy(F).applyQuaternion(L.q).add(L.pos); pos.copy(HALF[0]).add(HALF[1]).multiplyScalar(.5).sub(F.applyQuaternion(quat));
}
// a point of the resting body, on its right (side 1) or left (-1): where it is now, and how it is turned
export function place(doll, x, side, pos, quat = q) {
  const no = x.y > NECK.y ? 1 : 0, w = no && !doll.twin?.[1] ? 0 : opened(doll, x.y), h = halfOf(doll, no, side), c = DOLL.parts[no].c; if (w >= 1) { quat.copy(h.q); return pos.copy(x).sub(c).applyQuaternion(h.q).add(h.pos); }
  middle(doll, no, A, quat); pos.copy(x).sub(c).applyQuaternion(quat).add(A); if (w > 0) { B.copy(x).sub(c).applyQuaternion(h.q).add(h.pos); pos.lerp(B, w); quat.slerp(h.q, w); } return pos;
}
// the jaw's edge on one side of the face, from the mouth to the throat: how far along (as jawS in src/flesh.js), then x y z
export const SEAM = [[-.071, .031, -.071, -.071], [-.066, .071, -.062, -.066], [-.055, .094, -.062, -.055], [-.042, .106, -.062, -.042], [-.026, .113, -.062, -.026], [-.001, .117, -.062, -.001], [.013, .116, -.065, .013], [.035, .099, -.092, .002], [.060, .080, -.110, -.010], [.082, .056, -.126, -.020], [.095, .035, -.135, -.025], [.101, .010, -.140, -.028]];
export function jawSkin(j) { const s = j.skin ??= { pos: new V3(), q: new Q(), vel: new V3(), no: 1 }; jawAt(j.doll, s.pos, s.q); s.pos.add(A.copy(JAWC).sub(HINGE).applyQuaternion(s.q)); s.vel.copy(j.a.vel); return s; } // the loose jaw as if it were a part, for flesh to hang on
// a loose jaw: still on its hinge, or a thing of its own. A rest point x is now at pos + quat * (x - HINGE)
export function jawAt(doll, pos, quat) { const j = doll.jaw; if (j.b) { quat.copy(j.b.q); return pos.copy(HINGE).sub(JAWC).applyQuaternion(quat).add(j.b.pos); } quat.copy(j.a.q).multiply(j.turn); return pos.copy(HINGE).sub(DOLL.parts[1].c).applyQuaternion(j.a.q).add(j.a.pos).add(A.copy(j.slip).applyQuaternion(j.a.q)); }
