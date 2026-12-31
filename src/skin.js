// What has happened to a skin: blood that landed on it and bruises, kept per vertex so it costs nothing to draw. (Holes are in wounds.js.)
import * as THREE from 'three';
const V3 = THREE.Vector3, CELL = .03;
export const BLOOD = 0, BRUISE = 1;

// `geos` are the body and the head, in the rest pose; every wearer gets a coat of its own
export function createSkin(geos) {
  const cells = new Map(), key = (x, y, z) => (x + 64) * 16384 + (y + 64) * 128 + z + 64, at = v => Math.floor(v / CELL), P = geos.map(g => g.attributes.position), N = geos.map(g => g.attributes.normal);
  P.forEach((p, m) => { for (let i = 0; i < p.count; i++) { const k = key(at(p.getX(i)), at(p.getY(i)), at(p.getZ(i))); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(m, i); } });
  const near = (p, r, f) => { const n = Math.ceil(r / CELL), X = at(p.x), Y = at(p.y), Z = at(p.z); for (let x = -n; x <= n; x++) for (let y = -n; y <= n; y++) for (let z = -n; z <= n; z++) { const c = cells.get(key(X + x, Y + y, Z + z)); if (c) for (let k = 0; k < c.length; k += 2) { const q = P[c[k]], i = c[k + 1], d = Math.hypot(q.getX(i) - p.x, q.getY(i) - p.y, q.getZ(i) - p.z); if (d < r) f(c[k], i, d); } } };
  return {
    // the closest bit of skin: where it is and which way it faces
    closest(p, r = .06) { let best = r, m = -1, i = 0; near(p, r, (a, b, d) => { if (d < best) { best = d; m = a; i = b; } }); return m < 0 ? null : { p: new V3().fromBufferAttribute(P[m], i), n: new V3().fromBufferAttribute(N[m], i).normalize() }; },
    // `draw`: the triangles to use, if not all of them (the light shapes share these vertices)
    coat(draw = geos) {
      const own = draw.map(g => { const x = new THREE.BufferGeometry(); for (const k in g.attributes) x.setAttribute(k, g.attributes[k]); x.setIndex(g.index); const a = new THREE.BufferAttribute(new Uint8Array(g.attributes.position.count * 4), 4, true).setUsage(THREE.DynamicDrawUsage); x.setAttribute('hurt', a); return x; }), A = own.map(g => g.attributes.hurt);
      let any = false; return {
        geos: own, get worn() { return any; },
        paint(p, r, what, amount, n) { near(p, r, (m, i, d) => { if (n && N[m].getX(i) * n.x + N[m].getY(i) * n.y + N[m].getZ(i) * n.z < -.15) return; const a = A[m], k = i * 4 + what, f = 1 - (d / r) ** 2; a.array[k] = Math.min(255, a.array[k] + amount * f * 255); a.needsUpdate = any = true; }); },
        wash() { if (any) A.forEach(a => { a.array.fill(0); a.needsUpdate = true; }); any = false; },
        dry(k) { if (!any) return; any = false; A.forEach(a => { for (let i = 0; i < a.array.length; i += 4) if (a.array[i]) { a.array[i] = Math.max(0, a.array[i] - k); any = true; } a.needsUpdate = true; }); },
      };
    },
  };
}
