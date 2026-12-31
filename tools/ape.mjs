// The shape of the ape as a signed distance field, shared by the sculptor (sculpt.mjs) and by what is inside it (anatomy.mjs).
// Model space: metres, origin between the eyes, +Y up, -Z forward, +X = the ape's right.
/* ---------- vec + sdf helpers ---------- */
const V = (x, y, z) => [x, y, z];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = a => Math.hypot(a[0], a[1], a[2]);
const norm = a => mul(a, 1 / (len(a) || 1));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * .25; };
const smax = (a, b, k) => -smin(-a, -b, k);
const ell = (x, y, z, c, r) => {
  const px = x - c[0], py = y - c[1], pz = z - c[2];
  const k0 = Math.hypot(px / r[0], py / r[1], pz / r[2]);
  const k1 = Math.hypot(px / (r[0] * r[0]), py / (r[1] * r[1]), pz / (r[2] * r[2]));
  return k1 < 1e-9 ? -Math.min(...r) : k0 * (k0 - 1) / k1;
};
const sph = (x, y, z, c, r) => Math.hypot(x - c[0], y - c[1], z - c[2]) - r;
const cone = (x, y, z, a, b, ra, rb) => { // tapered capsule
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2];
  const t = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz), 0, 1);
  return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - (ra + (rb - ra) * t);
};

/* ---------- skeleton (right side, mirrored for left) ---------- */
const NECK = V(0, -.135, .072);
const ARM = norm(V(.68, -.73, 0));                 // rest arm direction
const S = V(.142, -.215, .072), L1 = .31, L2 = .31;
const E = add(S, mul(ARM, L1)), W = add(E, mul(ARM, L2));
const F = ARM, U = V(0, 0, -1), N = V(-.73 / Math.hypot(.68, .73), -.68 / Math.hypot(.68, .73), 0); // fingers, thumb side, palm normal
const H = (f, u, n) => add(W, add(mul(F, f), add(mul(U, u), mul(N, n))));
const HAND = .82; // overall hand size; PALM in src/avatar.js follows it
const finger = (f, u, n, df, du, dn, l1, l2, r0, r1, r2) => {
  [f, u, n, l1, l2, r0, r1, r2] = [f, u, n, l1, l2, r0, r1, r2].map(v => v * HAND);
  const a = H(f, u, n), d = norm([df, du, dn]);
  const d2 = norm([df, du * .8, dn + .08]);
  const toW = v => add(mul(F, v[0]), add(mul(U, v[1]), mul(N, v[2])));
  const b = add(a, mul(toW(d), l1)), c = add(b, mul(toW(d2), l2));
  return { a, b, c, r0, r1, r2 };
};
const FINGERS = [ // two chunky fingers and a thumb (the thumb is always last)
  finger(.088, .0262, 0, 1, .13, .04, .046, .038, .0238, .0232, .0222),
  finger(.088, -.0262, 0, 1, -.13, .04, .045, .036, .0236, .0230, .0220),
  finger(.030, .036, .004, .64, .76, .18, .042, .035, .0228, .0222, .0212),
];
const THUMB = FINGERS.length - 1;

/* ---------- body field ---------- */
// constants hoisted out of the hot loop
const TIP = H(.2, 0, 0);
function armField(x, y, z) {
  const far = cone(x, y, z, S, TIP, 0, 0); if (far > .22) return far - .13;
  // plump, even arms: one long soft taper, no muscles
  let d = sph(x, y, z, S, .072);
  d = smin(d, cone(x, y, z, S, E, .076, .054), .04);
  d = Math.min(d, cone(x, y, z, E, W, .054, .039)); // same radius at the joint, so no blend: blending swells the elbow
  // hand
  const q = sub([x, y, z], W); let f = dot(q, F), u = dot(q, U), n = dot(q, N);
  if (f > -.05) {
    f /= HAND; u /= HAND; n /= HAND;
    const rf = Math.abs(f - .052) - .024, ru = Math.abs(u) - (.028 + .05 * clamp(f - .02, 0, .07)), rn = Math.abs(n) - .003;
    const palm = Math.hypot(Math.max(rf, 0), Math.max(ru, 0), Math.max(rn, 0)) + Math.min(Math.max(rf, ru, rn), 0) - .0205;
    d = smin(d, palm * HAND, .035);
    let fd = 9;
    for (let i = 0; i < FINGERS.length; i++) { const g = FINGERS[i];
      const q1 = smin(cone(x, y, z, g.a, g.b, g.r0, g.r1), cone(x, y, z, g.b, g.c, g.r1, g.r2), .003);
      fd = smin(fd, q1, i < THUMB ? .004 : .012);
    }
    d = smin(d, fd, .012);
  }
  return d;
}
function torsoField(x, y, z) {
  let d = ell(x, y, z, [0, -.275, .078], [.136, .130, .106]);           // chest
  d = smin(d, ell(x, y, z, [0, -.420, .058], [.142, .168, .130]), .07);  // soft round tummy
  d = smin(d, ell(x, y, z, [0, -.510, .064], [.126, .094, .114]), .06);  // rounded base, no legs
  d = smin(d, cone(x, y, z, [0, -.150, .075], [.120, -.212, .078], .062, .063), .07); // soft shoulders
  d = smin(d, cone(x, y, z, [0, -.10, .066], [0, -.2, .075], .070, .085), .05);  // neck
  return d;
}
const bodyField = (x, y, z) => { x = Math.abs(x); return smin(torsoField(x, y, z), armField(x, y, z), .035); };

/* ---------- head field ---------- */
const EYE = V(.0425, .016, -.0690), EYE_R = .0345; // round balls that bulge well out of the flat face
const WIDE = 1.13; // head width; the face paint in src/avatar.js uses the same number
function headField(x, y, z) {
  const ax = Math.abs(x) / WIDE;
  let d = ell(ax, y, z, [0, .043, .045], [.116, .116, .124]);                    // cranium
  d = smin(d, ell(ax, y, z, [0, -.045, .045], [.098, .075, .092]), .05);          // back jaw
  d = smin(d, ell(ax, y, z, [0, -.034, -.022], [.100, .088, .080]), .05);         // face
  d = smax(d, -(z + .078), .045);                                                 // ...pressed flat; nose and mouth are painted on
  // ears
  let ear = ell(ax, y, z, [.124, .022, .052], [.021, .043, .036]);
  ear = smax(ear, -ell(ax, y, z, [.143, .021, .040], [.016, .028, .024]), .008);
  d = smin(d, ear, .014);
  return d;
}
// head and body are one skin: they melt together into a short thick neck, and are only parted afterwards, along a plane that slopes up from under the chin
const NAPE = { p: [0, -.120, .050], n: norm([0, 1, -.42]) };
function all(x, y, z) { const b = bodyField(x, y, z), h = headField(x, y, z); return smin(b, h, .055); }
export { V, add, sub, mul, dot, len, norm, cross, clamp, sstep, smin, smax, ell, sph, cone, NECK, ARM, S, E, F, H, HAND, finger, FINGERS, THUMB, TIP, armField, torsoField, bodyField, EYE, EYE_R, WIDE, headField, NAPE, all, U, N, L1, L2, W };
