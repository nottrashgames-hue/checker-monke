// Bakes what is inside the ape (src/anatomy.js) into three small volumes: head, chest and belly, and one arm.
// Four bytes a cell: depth under the skin, distance to bone, distance to an organ, and which they are. usage: node tools/anatomy.mjs [head|trunk|arm]
import { gzipSync } from 'node:zlib'; import { writeFileSync } from 'node:fs';
import { all, S, ARM, N } from './ape.mjs'; import { inside, ORGAN } from '../src/anatomy.js';
const VOLUMES = { // lowest corner, cells, size of a cell. The arm's runs along its own axis: palm side, down the arm, back
  head: { lo: [-.170, -.200, -.102], n: [114, 124, 94], h: .003 }, trunk: { lo: [-.206, -.625, -.092], n: [104, 134, 76], h: .004 }, arm: { lo: [-.080, .030, -.080], n: [44, 214, 44], h: .00375, arm: true },
};
const byte = (d, lo, span) => 2 * Math.max(0, Math.min(127, Math.round((d - lo) / span * 127.5)));
for (const [name, v] of Object.entries(VOLUMES)) {
  if (process.argv[2] && process.argv[2] !== name) continue; const t0 = Date.now(), [X, Y, Z] = v.n, a = new Uint8Array(X * Y * Z * 4), o = {}; let i = 0;
  for (let k = 0; k < Z; k++) for (let j = 0; j < Y; j++) for (let x = 0; x < X; x++, i += 4) {
    let p = [v.lo[0] + x * v.h, v.lo[1] + j * v.h, v.lo[2] + k * v.h]; if (v.arm) p = [S[0] + ARM[0] * p[1] + N[0] * p[0], S[1] + ARM[1] * p[1] + N[1] * p[0], S[2] + p[2]];
    const skin = all(...p); if (skin > .02) { a[i] = a[i + 1] = a[i + 2] = 255; continue; } inside(...p, o); const hole = Math.min(.005, -o.hollow), near = hole > skin; // a hollow never reads as far out as the open air does
    a[i] = Math.max(0, Math.min(255, Math.round((Math.max(skin, hole) + .056) / .064 * 255))); a[i + 1] = byte(o.bone, -.012, .024); a[i + 2] = byte(o.organ, -.012, .024); a[i + 3] = o.kind | o.type << 4 | (near ? 64 : 0);
  }
  const z = gzipSync(a, { level: 9 }); writeFileSync(`assets/in_${name}.bin`, z); writeFileSync(`assets/in_${name}.json`, JSON.stringify({ lo: v.lo, n: v.n, h: v.h })); console.log(name, X * Y * Z, 'cells', z.length, 'bytes', ((Date.now() - t0) / 1000).toFixed(1) + 's');
}
