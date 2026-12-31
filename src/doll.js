import { Vector3 as V3, Quaternion as Q } from 'three';
// A ragdoll: the ape's own proportions (rig in assets/body.json, metres from the middle of the head), as jointed parts.
// Each part's local Y runs along its bone. `r0` turns that into the rest pose.
export const DOLL_AT = new V3(0, -.36, .072), NECK = new V3(0, -.135, .072), along = s => new V3(s * .6816, -.7317, 0), on = (s, t) => new V3(s * .142, -.215, .072).addScaledVector(along(s), t);
const limb = (name, mass, r, half, c, r0 = new Q(), shade = .22, box = null) => ({ name, c, r0, K: { name: 'Ragdoll', mass, bottom: r, shade, sound: 'doll', shapes: [box ? { t: 'box', h: box, p: [0, 0, 0] } : { t: 'cyl', round: true, h: [r, half + r, r], p: [0, 0, 0] }] } });
const armOf = s => { const r0 = new Q().setFromUnitVectors(new V3(0, 1, 0), along(s)); return [limb('upper', .28, .046, .09, on(s, .155), r0), limb('fore', .26, .043, .09, on(s, .465), r0), limb('hand', .22, .035, 0, on(s, .680), r0, .2, [.034, .052, .034])]; };
export const DOLL = { at: DOLL_AT, parts: [limb('torso', 1.0, .125, .10, DOLL_AT, new Q(), .56), limb('head', .7, .128, 0, new V3(0, -.004, .022), new Q(), .40), ...armOf(1), ...armOf(-1)],
  joints: [{ a: 0, b: 1, at: NECK, max: .75 }, ...[1, -1].flatMap((s, i) => { const u = 2 + i * 3; return [{ a: 0, b: u, at: on(s, 0), max: 1.6 }, { a: u, b: u + 1, at: on(s, .31), hinge: along(s).cross(new V3(0, 0, -1)).normalize() }, { a: u + 1, b: u + 2, at: on(s, .62), max: .95 }]; })] };

/* ---- arms that come off ----
   t is how far down the arm it was cut, in metres from the shoulder: the elbow is at .31, the wrist at .62 */
export const ELBOW = .31, WRIST = .62, BENT = .55, CUT = [.07, .60]; // a loose arm lies a little bent at the elbow
export const hingeOf = side => DOLL.joints[side ? 5 : 2].hinge, armOfPart = no => no > 4 ? 1 : no > 1 ? 0 : -1;
// the loose arm as one solid thing. Its middle is the elbow, and its Y runs down the forearm
export const limbShape = t => { const a = Math.max(t, ELBOW), L = WRIST - a, S = []; if (L > .02) S.push({ t: 'cyl', round: true, h: [.040, L / 2 + .02, .040], p: [0, a - ELBOW + L / 2, 0] }); S.push({ t: 'box', h: [.034, .052, .034], p: [0, .37, 0] }); for (let u = .06; u < ELBOW - t; u += .055) S.push({ t: 'cyl', round: true, h: [.048, .048, .048], p: [0, -u * Math.cos(BENT), -u * Math.sin(BENT)] }); return { name: 'Arm', mass: .35 + (WRIST - Math.min(t, .55)) * .8, bottom: .06, shade: .24, sound: 'doll', shapes: S }; };
