// What is inside the ape: bones, organs and hollows as signed distances in the rest pose (metres, -Z is the front, +X its right).
// tools/anatomy.mjs bakes this into volumes the skin's shader cuts open, and src/health.js asks it what a shot went through.
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), hyp = Math.hypot;
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * .25; }, smax = (a, b, k) => -smin(-a, -b, k);
const ell = (x, y, z, cx, cy, cz, rx, ry, rz) => { x -= cx; y -= cy; z -= cz; const a = hyp(x / rx, y / ry, z / rz), b = hyp(x / rx / rx, y / ry / ry, z / rz / rz); return b < 1e-9 ? -Math.min(rx, ry, rz) : a * (a - 1) / b; };
const cone = (x, y, z, a, b, ra, rb = ra) => { const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2], t = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz), 0, 1); return hyp(px - bx * t, py - by * t, pz - bz * t) - ra - (rb - ra) * t; };
const box = (x, y, z, hx, hy, hz, r) => { x = Math.abs(x) - hx + r; y = Math.abs(y) - hy + r; z = Math.abs(z) - hz + r; return hyp(Math.max(x, 0), Math.max(y, 0), Math.max(z, 0)) + Math.min(Math.max(x, y, z), 0) - r; };
const WIDE = 1.13, S = [.142, -.215, .072], D = [.6816036551, -.7317215709, 0], N = [-.7317215709, -.6816036551, 0];

export const BONE = { bone: 0, tooth: 1, gristle: 2 };
export const ORGAN = { none: 0, brain: 1, lung: 2, heart: 3, liver: 4, stomach: 5, gut: 6, colon: 7, tongue: 8, gum: 9, artery: 10, nerve: 11, windpipe: 12, lining: 15 };

/* ---- head: everything is worked out for one side and widened like the face is ---- */
const mouthY = ax => -.0755 + 2.2 * Math.min(.058, ax) ** 2, ARCH = { z: -.008, rx: .054, rz: .053 };
const TEETH = [1, -1].flatMap(up => Array.from({ length: 6 }, (_, i) => { const a = (i + .5) * .245, x = Math.sin(a) * ARCH.rx, z = ARCH.z - Math.cos(a) * ARCH.rz, big = i === 2 ? 1.25 : 1, w = i < 2 ? .0056 : i === 2 ? .0052 : .0062; return { x, z, y: mouthY(x) + up * (.0072 * (i === 2 ? 1.1 : 1)), c: Math.cos(a), s: Math.sin(a), h: [w, .0082 * big, i > 2 ? .0052 : .0036], up }; }));
const archOut = (ax, z) => { const X = ax, Z = Math.min(0, z - ARCH.z), k = hyp(X / ARCH.rx, Z / ARCH.rz) || 1e-6; return (k - 1) * hyp(X, Z) / k; }; // how far outside the row of teeth
const spine = (x, y, z) => { // a stack of vertebrae, with a spur at the back of each
  if (y > -.095 || y < -.60) return 9; const zc = y > -.22 ? .092 + (-.095 - y) * .30 : .130, k = Math.round(y / .027) * .027, Y = y - k; let d = hyp(Math.max(0, hyp(x, z - zc) - .0125), Math.max(0, Math.abs(Y) - .0078)) - .0024; d = Math.min(d, cone(x, y, z, [0, k, zc + .010], [0, k - .010, zc + .030], .0042, .003)); return Math.min(d, cone(Math.abs(x), y, z, [.006, k, zc + .006], [.027, k - .002, zc + .014], .004, .003)); };
const brainAt = (ax, y, z) => ell(ax, y, z, 0, .046, .046, .0915, .0885, .099);
function head(x, y, z, out) {
  const ax = Math.abs(x) / WIDE, b = brainAt(ax, y, z); let bone = Math.abs(b - .0068) - .0036, organ = 9, kind = 0, type = 0; // the skull: an even shell round the brain
  const organs = (d, k) => { if (d < organ) { organ = d; kind = k; } };
  const orbit = hyp(ax - .0425, y - .016, z + .066) - .0365, nose = ell(ax, y, z, .0075, -.030, -.066, .0085, .015, .022), my = mouthY(ax), out2 = archOut(ax, z);
  let face = smin(ell(ax, y, z, 0, -.022, -.020, .080, .038, .046), cone(ax, y, z, [.066, -.012, -.040], [.090, -.004, .040], .0085, .007), .010); // cheekbones and upper jaw
  face = smin(face, Math.max(smax(out2 - .003, Math.abs(y - my - .026) - .011, .004), z - .020), .008); face = Math.max(face, -(b - .003)); face = smax(face, -(orbit - .002), .003); face = smax(face, -nose, .002); face = Math.max(face, -(y - my - .0145)); bone = smin(bone, face, .006);
  bone = Math.max(bone, -(orbit + .0005)); bone = Math.max(bone, -b);
  let jaw = smax(Math.abs(out2 + .004) - .0060, Math.abs(y - my + .0245) - .0095, .004); jaw = Math.max(jaw, z - .010); // the lower jaw, and up to its hinge
  jaw = smin(jaw, cone(ax, y, z, [.0515, -.098, -.004], [.066, -.082, .030], .0085, .0085), .008); jaw = smin(jaw, cone(ax, y, z, [.066, -.082, .030], [.078, -.034, .032], .0085, .0062), .008); bone = Math.min(bone, jaw);
  let tooth = 9; if (z < .05 && Math.abs(y - my) < .035) for (const t of TEETH) { const dx = ax - t.x, dz = z - t.z, u = dx * t.c + dz * t.s, v = -dx * t.s + dz * t.c, yy = (y - t.y) * t.up; tooth = Math.min(tooth, box(u * (1 + yy * 9), yy, v, ...t.h, .0024)); }
  if (tooth < bone) { bone = tooth; type = BONE.tooth; }
  const s = spine(x, y, z); if (s < bone) { bone = s; type = BONE.bone; }
  const gum = Math.min(...[1, -1].map(up => smax(Math.abs(out2 + .001) - .0066, Math.abs(y - my - up * .0170) - .0050, .004)), 9); organs(Math.max(gum, z - .012), ORGAN.gum);
  organs(ell(ax, y, z, 0, my - .0095, .000, .034, .0095, .046), ORGAN.tongue); organs(b, ORGAN.brain); organs(cone(x, y, z, [0, -.02, .070], [0, -.12, .098], .012, .007), ORGAN.nerve);
  organs(cone(ax, y, z, [.034, -.16, .062], [.046, -.07, .050], .0042, .0034), ORGAN.artery); organs(cone(x, y, z, [0, -.112, .046], [0, -.20, .060], .0105), ORGAN.windpipe);
  let hollow = smax(out2 - .0058, Math.abs(y - my) - .0165, .006); hollow = smin(hollow, ell(ax, y, z, 0, -.075, .02, .036, .016, .045), .008); hollow = Math.min(Math.max(hollow, z - .055), orbit, nose); // the mouth, the eye sockets and the nose
  out.bone = bone; out.type = type; out.organ = organ; out.kind = kind; out.hollow = hollow;
}

/* ---- chest and belly ---- */
const GUT = (() => { // the small intestine: rows of loops, front to back, joined into one tube
  const P = []; for (let L = 0; L < 3; L++) for (let r = 0; r < 6; r++) { const row = L % 2 ? 5 - r : r, y = -.418 - row * .0225, w = .078 * Math.sqrt(Math.max(.2, 1 - ((y + .465) / .085) ** 2)), way = (r + L) % 2 ? 1 : -1; for (let i = 0; i <= 14; i++) { const u = (i / 14 * 2 - 1) * way; P.push([u * w, y + Math.sin(u * 7 + L * 2 + row) * .0065, -.040 + L * .0265 + u * u * .020 + Math.cos(u * 5.5 + row * 2.1) * .0055]); } } return P; })();
const COLON = [[.088, -.505, .020], [.096, -.45, .012], [.090, -.408, .000], [.045, -.398, -.026], [0, -.404, -.034], [-.045, -.396, -.026], [-.092, -.405, .000], [-.098, -.46, .014], [-.086, -.52, .028], [-.035, -.545, .040], [0, -.555, .060]];
const tube = (x, y, z, P, r, far, wobble = 0) => { let d = 9; for (let i = 0; i + 1 < P.length; i++) { const a = P[i]; if (Math.abs(a[0] - x) > far || Math.abs(a[1] - y) > far || Math.abs(a[2] - z) > far) continue; d = Math.min(d, cone(x, y, z, a, P[i + 1], r)); } return d + (wobble && d < 1 ? wobble * Math.sin((x + y * 1.3 + z * .7) * 300) : 0); };
function chest(x, y, z, out) {
  const ax = Math.abs(x), cage = ell(x, y, z, 0, -.292, .080, .110, .132, .088), front = z < .02 ? 1 : 0; let bone = 9, type = 0, organ = 9, kind = 0; const organs = (d, k) => { if (d < organ) { organ = d; kind = k; } }, bones = (d, k = 0) => { if (d < bone) { bone = d; type = k; } };
  const slope = y - .42 * (z - .08) * -1, low = -.405 + .075 * Math.exp(-((x / .045) ** 2)) * (z < .04 ? 1 : 0), k = Math.round(slope / .0245), v = slope - k * .0245; // ribs run down towards the front
  const rib = Math.max(hyp(Math.max(0, Math.abs(cage) - .0010), Math.max(0, Math.abs(v) * .92 - .0032)) - .0030, low - y, y + .188); bones(rib, z < .03 && ax < .040 ? BONE.gristle : BONE.bone);
  if (z < .05) bones(smax(Math.abs(cage) - .0042, Math.max(ax - .0125 - .004 * Math.sin(y * 130), -.345 - y, y + .195), .004)); // breastbone
  bones(cone(ax, y, z, [.012, -.200, .016], [.126, -.196, .060], .0062, .0066)); bones(Math.max(ell(ax, y, z, .080, -.262, .166, .040, .054, .0062), -9)); bones(spine(x, y, z));
  const hip = ell(x, y, z, 0, -.515, .078, .098, .070, .082); bones(Math.max(Math.abs(hip) - .0048, y + .488 - .035 * clamp((z - .02) / .1, 0, 1), -(ell(x, y, z, 0, -.575, .055, .034, .030, .06)), Math.min(.030 - z, .062 - ax)));
  if (hyp(ax - S[0], y - S[1], z - S[2]) < .20) { const o = limb(ax, y, z); bones(o.bone, o.type); organs(o.organ, o.kind); }
  organs(smax(ell(ax, y, z, .052, -.285, .086, .0435, .092, .066), -(ell(x, y, z, -.014, -.312, .034, .041, .049, .044)), .006), ORGAN.lung);
  organs(smin(ell(x, y, z, -.012, -.314, .036, .034, .040, .034), cone(x, y, z, [.002, -.285, .050], [.004, -.250, .062], .0135, .011), .014), ORGAN.heart);
  organs(smax(ell(x, y, z, .034, -.378, .058, .068, .030, .058), -(z + .040), .01), ORGAN.liver); organs(ell(x, y, z, -.046, -.384, .040, .044, .027, .046), ORGAN.stomach);
  if (y < -.36) { organs(tube(x, y, z, GUT, .0112, .045, .0004), ORGAN.gut); organs(tube(x, y, z, COLON, .0165, .085, .0011), ORGAN.colon); organs(ell(ax, y, z, .058, -.42, .112, .020, .032, .016), ORGAN.liver); }
  organs(cone(x, y, z, [.004, -.255, .064], [.006, -.55, .106], .0075, .0055), ORGAN.artery); organs(cone(ax, y, z, [.010, -.245, .064], [.034, -.13, .062], .0045, .0042), ORGAN.artery); organs(cone(x, y, z, [0, -.10, .046], [0, -.262, .070], .0105, .0095), ORGAN.windpipe);
  const belly = ell(x, y, z, 0, -.462, .040, .112, .096, .092); out.bone = bone; out.type = type; out.organ = organ; out.kind = kind; out.hollow = Math.min(Math.max(cage + .0062, -.385 - y), belly);
}

/* ---- arm: t runs down it from the shoulder, n towards the palm, z back ---- */
const DIGITS = [[[.088, .0262], [.1337, .0322], [.1717, .0372]], [[.088, -.0262], [.1326, -.0322], [.1684, -.0372]], [[.030, .036], [.0569, .0680], [.0790, .0940]]].map(d => d.map(([f, u]) => [.62 + f * .82, 0, -u * .82]));
const LIMB = { bone: 9, type: 0, organ: 9, kind: 0 };
function limb(ax, y, z) {
  const rx = ax - S[0], ry = y - S[1], t = rx * D[0] + ry * D[1], n = rx * N[0] + ry * N[1], w = z - S[2]; let b = 9;
  if (t < .36) { b = cone(t, n, w, [.004, 0, 0], [.298, 0, 0], .0098, .0104); b = smin(b, hyp(t - .002, n, w) - .0185, .014); b = smin(b, cone(t, n, w, [.298, 0, -.013], [.298, 0, .013], .0125), .014); }
  if (t > .27) { let f = cone(t, n, w, [.324, .001, -.011], [.606, 0, -.012], .0072, .0098); f = Math.min(f, cone(t, n, w, [.312, -.005, .010], [.608, 0, .012], .0100, .0062)); if (t > .56) { for (const [a, c] of [[.626, -.013], [.626, .010], [.640, 0], [.644, -.018], [.644, .017]]) f = Math.min(f, hyp(t - a, n, w - c) - .0088); for (const d of DIGITS) { f = Math.min(f, cone(t, n, w, [.650, 0, d[0][2] * .55], d[0], .0056, .0068), cone(t, n, w, d[0], d[1], .0064, .0056), cone(t, n, w, d[1], d[2], .0056, .0046)); } } b = Math.min(b, f); }
  const a = cone(t, n, w, [.0, .024, -.004], [.300, .020, .004], .0038, .0032), v = cone(t, n, w, [.0, .029, .010], [.300, .026, .014], .0030), a2 = cone(t, n, w, [.300, .020, .004], [.610, .012, -.014], .0030, .0022), organ = Math.min(a, v, a2);
  LIMB.bone = b; LIMB.type = 0; LIMB.organ = organ; LIMB.kind = v <= organ ? ORGAN.nerve : ORGAN.artery; return LIMB;
}
export const armT = p => (Math.abs(p.x) - S[0]) * D[0] + (p.y - S[1]) * D[1]; // how far down the arm a point of the rest pose lies

const mix = (a, b) => { if (b.bone < a.bone) { a.bone = b.bone; a.type = b.type; } if (b.organ < a.organ) { a.organ = b.organ; a.kind = b.kind; } a.hollow = Math.min(a.hollow, b.hollow ?? 9); return a; }, tmp = {};
// { bone, type, organ, kind, hollow } at a point of the rest pose
export function inside(x, y, z, o = {}) {
  o.bone = o.organ = o.hollow = 9; o.type = o.kind = 0; if (y > -.21) { head(x, y, z, tmp); mix(o, tmp); } if (y < -.09 && Math.abs(x) < .24) { chest(x, y, z, tmp); mix(o, tmp); } if (Math.abs(x) > .18) mix(o, { ...limb(Math.abs(x), y, z), hollow: 9 }); return o;
}
// what something going in at `p` and flying `d` (both in the rest pose) passes through: { brain: metres, heart: ..., bone: ... }
export function through(p, d, far, wide = .004) {
  const got = {}, o = {}, step = .004; for (let l = 0; l < far; l += step) { inside(p.x + d.x * l, p.y + d.y * l, p.z + d.z * l, o); if (o.bone < wide) got.bone = (got.bone ?? 0) + step; if (o.organ < wide) for (const k in ORGAN) if (ORGAN[k] === o.kind) got[k] = (got[k] ?? 0) + step; const sp = spine(p.x + d.x * l, p.y + d.y * l, p.z + d.z * l); if (sp < wide) got.spine = (got.spine ?? 0) + step; } return got;
}
