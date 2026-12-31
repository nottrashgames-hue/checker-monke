// The ape's teeth: real little sculpts, rooted in the gums, that crack, come loose or fly out when something hits them.
import * as THREE from 'three';
import { TEETH, WIDE } from './anatomy.js';
import { wetGLSL } from './flesh.js';
const V3 = THREE.Vector3, Q = THREE.Quaternion;

// a tooth stands on its neck at y = 0 with its crown up and its root down; x runs along the row and z faces out
function sculpt(kind) {
  const H = [.0150, .0195, .0128][kind], ROOT = [.013, .017, .011][kind], SIDES = 18, rows = [], pos = [], ix = [], e = (a, b, t) => { t = Math.min(1, Math.max(0, (t - a) / (b - a))); return t * t * (3 - 2 * t); }, m = (a, b, t) => a + (b - a) * t;
  for (let i = 0; i <= 7; i++) { const t = i / 7, k = Math.sqrt(1 - (1 - t) ** 2.4); rows.push([m(-ROOT, 0, t), .0046 * k + .0003, [.0040, .0046, .0050][kind] * k + .0003, 0]); }
  for (let i = 1; i <= 10; i++) { const t = i / 10; // the crown swells just above the gum
    rows.push(kind === 0 ? [H * (t < 1 ? t : .995), m(.0049, .0066, e(0, .75, t)) - (t > .9 ? .0007 : 0), m(.0042, .0010, e(.12, 1, t)) + .0007 * e(0, .2, t) * (1 - t), 0] : kind === 1 ? [H * t, .0062 * Math.sqrt(Math.max(.004, 1 - t ** 2.1)), .0056 * Math.sqrt(Math.max(.004, 1 - t ** 1.7)), 0] : [H * Math.min(1, t * 1.04), m(.0053, .0066, e(0, .5, t)) - .0012 * e(.8, 1, t), m(.0054, .0068, e(0, .45, t)) - .0016 * e(.75, 1, t), e(.72, 1, t)]); }
  const [, w1, d1] = rows.at(-1); for (const k of [.78, .5, .22]) rows.push([kind === 2 ? H - (1 - k) * .0030 : H, w1 * k, d1 * k, kind === 2 ? k : 0]); // four cusps with a cross of grooves between them
  for (const [y, w, d, cusp] of rows) for (let k = 0; k < SIDES; k++) { const a = k / SIDES * 6.28319, c = Math.cos(a), s = Math.sin(a), r = (Math.abs(c) ** 2.7 + Math.abs(s) ** 2.7) ** (-1 / 2.7); pos.push(c * r * w, y + cusp * .0015 * (Math.abs(Math.sin(2 * a)) - .5), s * r * d - (kind < 2 && y > 0 ? (y / H) ** 2 * .0014 : 0)); }
  const n = rows.length; for (let i = 0; i < n - 1; i++) for (let k = 0; k < SIDES; k++) { const a = i * SIDES + k, b = i * SIDES + (k + 1) % SIDES; ix.push(a, a + SIDES, b, b, a + SIDES, b + SIDES); }
  for (const [i, up] of [[0, 0], [n - 1, 1]]) { const c = pos.length / 3, q = i * SIDES; pos.push(0, rows[i][0] - (up && kind === 2 ? .0009 : 0), 0); for (let k = 0; k < SIDES; k++) up ? ix.push(q + k, c, q + (k + 1) % SIDES) : ix.push(q + (k + 1) % SIDES, c, q + k); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals(); g.setAttribute('aT', new THREE.InstancedBufferAttribute(new Float32Array(MAXT[kind] * 4), 4).setUsage(THREE.DynamicDrawUsage)); return g;
}
const MAXT = [110, 60, 160];

// aT: a seed, how high it is broken off (metres over the gum), how bloody, and how much light gets to it
const toothMaterial = (U, stencil) => new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { uNoise: U.uNoise }, ...stencil, vertexShader: `
    attribute vec4 aT; varying vec4 vT; varying vec3 vN, vV, vP; void main(){ vT=aT; vP=position; vec4 e=modelViewMatrix*instanceMatrix*vec4(position,1.); vV=-e.xyz; vN=mat3(modelViewMatrix)*(mat3(instanceMatrix)*normal); gl_Position=projectionMatrix*e; }`, fragmentShader: `
    uniform sampler2D uNoise; varying vec4 vT; varying vec3 vN, vV, vP; ${wetGLSL}
    void main(){ vec2 q=vec2(vP.x+vP.z*.7,vP.y)*31.+vT.x*vec2(7.1,3.7); float a=texture2D(uNoise,q*.55).r, b=texture2D(uNoise,q*2.1).r, line=vP.y-vT.y-(b-.5)*.006-vP.x*(fract(vT.x*9.)-.5)*1.1; if (line>0. || (vT.w<.9 && vP.y<-.0055)) discard; // the rest of a root is only there once it is out
      vec3 v=normalize(vV), n=normalize(vN); if (dot(n,v)<0.) n=-n; float root=1.-smoothstep(-.0012,.0010,vP.y+(b-.5)*.0016), tip=smoothstep(.007,.015,vP.y);
      vec3 c=mix(vec3(.74,.67,.50),vec3(.80,.77,.68),tip); c=mix(c,vec3(.52,.40,.22),root*.85); c*=.86+.28*b; c=mix(c,vec3(.50,.34,.15),smoothstep(.008,.0,abs(vP.y-.0008)*3.)*.35*a);
      if (!gl_FrontFacing) c=mix(vec3(.46,.30,.15),vec3(.24,.015,.012),smoothstep(-.004,.003,-line-.004)); else c=mix(vec3(.62,.46,.26),c,smoothstep(.0,.0011,-line)); // broken: dentine, and the nerve
      float bl=smoothstep(.50,.66,a*.62+b*.30+vT.z*.30-smoothstep(0.,.010,vP.y)*.16+root*.10); c=mix(c,mix(vec3(.36,.012,.010),vec3(.15,.003,.004),a),bl*.90);
      gl_FragColor=vec4(wet(c,n,v,mix(.75,1.,bl),vT.w)*mix(.35,1.,vT.w),1.);
      #include <colorspace_fragment>
    }` });

// where every tooth sits in the rest pose, both sides
export const SEATS = TEETH.flatMap((t, i) => [1, -1].map(side => {
  const n = i % 6, kind = n < 2 ? 0 : n === 2 ? 1 : 2, y = new V3(0, -t.up, 0), z = new V3(-t.s * side, 0, -t.c).normalize(); z.set(Math.sin((n + .5) * .245) * side, 0, -Math.cos((n + .5) * .245)); const x = new V3().crossVectors(y, z);
  return { kind, mid: new V3(t.x * WIDE * side, t.y, t.z), neck: new V3(t.x * WIDE * side, t.y + t.up * .0076, t.z), q: new Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)), seed: (Math.sin(i * 12.9 + side * 4.1) * 43758.5 % 1 + 1) % 1 };
}));

const q3 = new V3();
// how far inside a wound's bore a point is, as the skin's shader works it out (below 0: gone)
const bored = (w, p, hold) => { q3.copy(p).sub(w.p); const s = Math.max(-.06, Math.min(w.depth, q3.dot(w.dir))), k = Math.max(0, s) / w.depth; return q3.addScaledVector(w.dir, -s).length() - w.R * (1 - .45 * k * k) + hold; };
/* What a head's wounds have done to its teeth. returns the ones that have just been knocked out. state: 0 sound, 1 loose, 2 broken off, 3 gone */
export function strike(jaw, wounds) {
  const all = wounds.filter(w => w.no === 1), sum = all.reduce((a, w) => a + w.R + w.depth + w.p.x * .37, 0), out = []; if (sum === jaw.sum) return out; jaw.sum = sum; // nothing new has hit it
  const near = SEATS.map((t, i) => [Math.min(9, ...all.map(w => bored(w, t.mid, w.crater ? w.bone - .003 : -.0035))), i]).filter(x => jaw.state[x[1]] !== 3).sort((a, b) => a[0] - b[0]);
  for (const [d, i] of near) if (d < 0 && out.length < 2) { jaw.state[i] = 3; out.push(i); } else jaw.state[i] = Math.max(jaw.state[i], d < .005 ? 2 : d < .013 ? 1 : 0); // two at most: the others crack
  return out;
}
export const newJaw = () => ({ state: new Uint8Array(SEATS.length), sum: 0 });

export function createTeeth(batch, U, stencil) {
  const B = [0, 1, 2].map(k => batch(sculpt(k), toothMaterial(U), MAXT[k], false, toothMaterial(U, stencil))), n = [0, 0, 0], real = [0, 0, 0], m4 = new THREE.Matrix4(), one = new V3(1, 1, 1), at = new V3(), q = new Q(), tilt = new Q(), e = new THREE.Euler();
  const put = (kind, pos, rot, size, seed, cut, blood, light) => { const i = n[kind]; if (i >= MAXT[kind]) return; n[kind]++; one.setScalar(size); B[kind].I.setMatrixAt(i, m4.compose(pos, rot, one)); B[kind].I.geometry.attributes.aT.setXYZW(i, seed, cut, blood, light); };
  return {
    begin() { n.fill(0); }, put,
    // all that are left in one head: `turn` takes the rest pose to the world, and `toWorld` a point of it
    head(jaw, turn, toWorld) { SEATS.forEach((t, i) => { const s = jaw.state[i]; if (s === 3) return; q.copy(turn).multiply(t.q); if (s) { q.multiply(tilt.setFromEuler(e.set((t.seed - .5) * .55, (t.seed * 7 % 1 - .5) * .5, (t.seed * 13 % 1 - .5) * .7))); } put(t.kind, toWorld(t.neck, at), q, 1, t.seed, s === 2 ? .0055 + t.seed * .005 : 1, s ? .9 : .38 + t.seed * .3, .74); }); },
    mark() { for (let k = 0; k < 3; k++) real[k] = n[k]; }, // what comes after this is only seen in the mirror
    end() { B.forEach((b, k) => { b.I.count = real[k]; b.R.count = n[k]; b.I.instanceMatrix.needsUpdate = b.I.geometry.attributes.aT.needsUpdate = true; }); },
  };
}
