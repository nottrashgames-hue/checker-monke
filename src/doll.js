import { Vector3 as V3, Quaternion as Q } from 'three';
// A ragdoll: the ape's own proportions (rig in assets/body.json, metres from the middle of the head), as jointed parts.
// Each part's local Y runs along its bone. `r0` turns that into the rest pose.
export const DOLL_AT = new V3(0, -.36, .072), NECK = new V3(0, -.135, .072), along = s => new V3(s * .6816, -.7317, 0), on = (s, t) => new V3(s * .142, -.215, .072).addScaledVector(along(s), t);
const limb = (name, mass, r, half, c, r0 = new Q(), shade = .22, box = null) => ({ name, c, r0, K: { name: 'Ragdoll', mass, bottom: r, shade, sound: 'doll', shapes: [box ? { t: 'box', h: box, p: [0, 0, 0] } : { t: 'cyl', round: true, h: [r, half + r, r], p: [0, 0, 0] }] } });
const armOf = s => { const r0 = new Q().setFromUnitVectors(new V3(0, 1, 0), along(s)); return [limb('upper', .28, .046, .09, on(s, .155), r0), limb('fore', .26, .043, .09, on(s, .465), r0), limb('hand', .22, .035, 0, on(s, .680), r0, .2, [.034, .052, .034])]; };
export const DOLL = { at: DOLL_AT, parts: [limb('torso', 1.0, .125, .10, DOLL_AT, new Q(), .56), limb('head', .7, .128, 0, new V3(0, -.004, .022), new Q(), .40), ...armOf(1), ...armOf(-1)],
  joints: [{ a: 0, b: 1, at: NECK, max: .75 }, ...[1, -1].flatMap((s, i) => { const u = 2 + i * 3; return [{ a: 0, b: u, at: on(s, 0), max: 1.6 }, { a: u, b: u + 1, at: on(s, .31), hinge: along(s).cross(new V3(0, 0, -1)).normalize() }, { a: u + 1, b: u + 2, at: on(s, .62), max: .95 }]; })] };
export const HINGE = new V3(0, -.065, .012); const A = new V3();
// a broken jaw, hanging from its hinge. A rest point x is now at pos + quat * (x - HINGE)
export function jawAt(doll, pos, quat) { const j = doll.jaw; quat.copy(j.a.q).multiply(j.turn); return pos.copy(HINGE).sub(DOLL.parts[1].c).applyQuaternion(j.a.q).add(j.a.pos).add(A.copy(j.slip).applyQuaternion(j.a.q)); }
