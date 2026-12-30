// What the props look like, plus the spawn gun: its menu, aiming and stand.
import * as THREE from 'three';
import { KINDS, DEBRIS, PUMP, PORT, MUZZLE } from './physics.js';
import { createMenu, ITEMS as MENU, step } from './spawnmenu.js';
import { createRagdolls } from './ragdoll.js';
import { createGore } from './gore.js';
import { createInjuries } from './injury.js';
const V3 = THREE.Vector3, Q = THREE.Quaternion, M4 = THREE.Matrix4, UP = new V3(0, 1, 0);

/* ---------- modelling helpers: everything is merged into one coloured mesh per kind ---------- */
let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
class Build {
  pos = []; nor = []; uv = []; col = [];
  tri(a, b, c, n, ua, ub, uc, k) { for (const [p, u] of [[a, ua], [b, ub], [c, uc]]) { this.pos.push(p.x, p.y, p.z); this.nor.push(n.x, n.y, n.z); this.uv.push(...u); this.col.push(k.r, k.g, k.b); } }
  // a box with bevelled edges; wood grain runs along its longest side
  box(h, at, color, { rot = null, bevel = .004, vary = .12, plain = false } = {}) {
    const k = new THREE.Color(color); k.multiplyScalar(1 - vary / 2 + rnd() * vary); const H = new V3(...h), P = new V3(...at), b = Math.min(bevel, ...h.map(x => x * .8)), long = h.indexOf(Math.max(...h)), off = [rnd(), rnd()];
    const ax = [0, 1, 2], corner = (s, f) => new V3(...ax.map(i => s[i] * (H.getComponent(i) - (i === f ? 0 : b))));
    const face = (pts, plane) => {
      const n = pts[1].clone().sub(pts[0]).cross(pts[2].clone().sub(pts[0])).normalize(); if (n.dot(pts[0]) < 0) { pts.reverse(); n.negate(); }
      const u = plane === long ? (long + 1) % 3 : long, w = ax.find(i => i !== plane && i !== u), t = p => plain ? [.03, .03] : [p.getComponent(u) * 2.3 + off[0], p.getComponent(w) * 2.3 + off[1]], uvs = pts.map(t);
      const Pn = rot ? n.clone().applyEuler(rot) : n, W = pts.map(p => (rot ? p.clone().applyEuler(rot) : p.clone()).add(P)); for (let i = 1; i + 1 < W.length; i++) this.tri(W[0], W[i], W[i + 1], Pn, uvs[0], uvs[i], uvs[i + 1], k);
    };
    for (const f of ax) for (const s of [-1, 1]) { const [u, w] = ax.filter(i => i !== f); face([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, c]) => { const v = []; v[f] = s; v[u] = a; v[w] = c; return corner(v, f); }), f); }
    for (const e of ax) { const [u, w] = ax.filter(i => i !== e); for (const a of [-1, 1]) for (const c of [-1, 1]) { const v = s => { const r = []; r[e] = s; r[u] = a; r[w] = c; return r; }; face([corner(v(-1), u), corner(v(1), u), corner(v(1), w), corner(v(-1), w)], u); } }
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) face(ax.map(f => corner([x, y, z], f)), 0);
    return this;
  }
  // any three.js geometry; `paint` picks the colour per triangle
  geo(g, at, color, { rot = null, paint = null, plain = true } = {}) {
    g = g.index ? g.toNonIndexed() : g; const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv, k = new THREE.Color(color), m = new M4().compose(new V3(...at), new Q().setFromEuler(rot ?? new THREE.Euler()), new V3(1, 1, 1)), v = new V3();
    for (let i = 0; i < p.count; i++) { const t = Math.floor(i / 3) * 3, c = paint ? paint((u.getX(t) + u.getX(t + 1) + u.getX(t + 2)) / 3, k) : k; v.fromBufferAttribute(p, i).applyMatrix4(m); this.pos.push(v.x, v.y, v.z); v.fromBufferAttribute(n, i).transformDirection(m); this.nor.push(v.x, v.y, v.z); this.uv.push(...(plain ? [.03, .03] : [u.getY(i) * 1.3, u.getX(i) * 4])); this.col.push(c.r, c.g, c.b); }
    return this;
  }
  done() { const g = new THREE.BufferGeometry(); for (const [k, a, n] of [['position', this.pos, 3], ['normal', this.nor, 3], ['uv', this.uv, 2], ['color', this.col, 3]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, n)); return g; }
}
const cyl = (r0, r1, h, n = 20) => new THREE.CylinderGeometry(r0, r1, h, n), E = (x, y, z) => new THREE.Euler(x, y, z);

function crateGeo() {
  const b = new Build(), H = .2, R = Math.PI / 2; b.box([.172, .172, .172], [0, 0, 0], '#4a2c14', { vary: 0 });
  for (const [ax, s] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]]) for (let i = 0; i < 4; i++) { // four boards a side
    const t = -.117 + i * .078, h = [.155, .155, .155], p = [0, 0, 0]; h[ax] = .007; p[ax] = s * .181; const a = ax === 1 ? 2 : 1; h[a] = .0365; p[a] = t; b.box(h, p, '#c78a4a', { bevel: .003, vary: .2 });
  }
  const f = '#e0a562', c = H - .021, L = H - .042;
  for (const x of [-c, c]) for (const z of [-c, c]) b.box([.021, H, .021], [x, 0, z], f, { bevel: .005 });
  for (const y of [-c, c]) for (const s of [-c, c]) { b.box([L, .021, .021], [0, y, s], f, { bevel: .005 }); b.box([.021, .021, L], [s, y, 0], f, { bevel: .005 }); }
  for (const s of [1, -1]) { b.box([.205, .019, .005], [0, 0, s * .192], f, { rot: E(0, 0, s * R / 2), bevel: .003 }); b.box([.005, .019, .205], [s * .192, 0, 0], f, { rot: E(s * R / 2, 0, 0), bevel: .003 }); }
  for (const x of [-c, c]) for (const y of [-c, c]) for (const s of [1, -1]) { b.geo(cyl(.006, .006, .004, 8), [x, y, s * .2005], '#6b6f73', { rot: E(R, 0, 0) }); b.geo(cyl(.006, .006, .004, 8), [s * .2005, y, x], '#6b6f73', { rot: E(0, 0, R) }); }
  return b.done();
}
function chairGeo() {
  const b = new Build(), w = '#b9713a', l = '#d9954f';
  b.box([.165, .017, .16], [0, 0, 0], l, { bevel: .009 }); b.box([.135, .008, .13], [0, .021, -.004], '#c8453b', { bevel: .007, plain: true, vary: 0 });
  for (const x of [-.14, .14]) { for (const z of [-.135, .135]) b.box([.017, .145, .017], [x, -.16, z], w, { bevel: .005 }); b.box([.017, .165, .015], [x, .18, .14], w, { bevel: .005 }); b.box([.009, .012, .12], [x, -.205, 0], w); }
  b.box([.125, .012, .009], [0, -.17, -.135], w); b.box([.125, .012, .009], [0, -.17, .135], w);
  b.box([.13, .040, .009], [0, .285, .14], l, { bevel: .006 }); b.box([.13, .024, .008], [0, .20, .14], l, { bevel: .005 }); b.box([.13, .018, .008], [0, .125, .14], l, { bevel: .005 });
  return b.done();
}
function barrelGeo() {
  const b = new Build(), r = y => .155 + .030 * (1 - (y / .27) ** 2), N = 18, prof = []; for (let i = 0; i <= 10; i++) { const y = -.27 + .054 * i; prof.push(new THREE.Vector2(r(y) - .001, y)); }
  const tone = Array.from({ length: N }, () => .82 + rnd() * .3), t = new THREE.Color();
  b.geo(new THREE.LatheGeometry(prof, N * 3), [0, 0, 0], '#a9662f', { plain: false, paint: (u, k) => { const s = u * N, i = Math.floor(s) % N; return t.copy(k).multiplyScalar(tone[i] * (Math.floor(s * 3) % 3 ? 1 : .74)); } });
  for (const y of [-.225, -.10, .10, .225]) b.geo(new THREE.LatheGeometry([[r(y - .016) - .004, y - .017], [r(y - .016) + .004, y - .016], [r(y + .016) + .004, y + .016], [r(y + .016) - .004, y + .017]].map(p => new THREE.Vector2(...p)), 36), [0, 0, 0], '#62686e');
  for (const s of [1, -1]) { b.geo(new THREE.LatheGeometry((s > 0 ? [[.156, .27], [.140, .27], [.138, .252]] : [[.138, -.252], [.140, -.27], [.156, -.27]]).map(p => new THREE.Vector2(...p)), 36), [0, 0, 0], '#c07c3e'); b.geo(new THREE.CircleGeometry(.140, 36), [0, s * .253, 0], '#94582a', { rot: E(-s * Math.PI / 2, 0, 0) }); for (const x of [-.07, 0, .07]) b.box([.0025, .001, Math.sqrt(.137 ** 2 - x * x)], [x, s * .254, 0], '#4a2a12', { plain: true, vary: 0 }); }
  b.geo(cyl(.016, .016, .012, 14), [.05, .257, .035], '#3b2210'); return b.done();
}
// the shotgun: two pieces, because the fore-end slides. Each part says how shiny it is
function shotgunGeo(pump) {
  const out = { position: [], normal: [], color: [], ao: [], fx: [] }, add = (gloss, f) => { const b = new Build(); f(b); out.position.push(...b.pos); out.normal.push(...b.nor); out.color.push(...b.col.map(c => Math.min(1, Math.max(0, c)) ** (1 / 2.2))); for (let i = 0; i < b.pos.length / 3; i++) { out.ao.push(1); out.fx.push(gloss, 0); } };
  const R = Math.PI / 2, tube = (b, r, z0, z1, y, col, n = 22) => b.geo(new THREE.CylinderGeometry(r, r, Math.abs(z1 - z0), n), [0, y, (z0 + z1) / 2], col, { rot: E(R, 0, 0) }), turned = (b, prof, y, z, col) => b.geo(new THREE.LatheGeometry(prof.map(p => new THREE.Vector2(...p)), 26), [0, y, z], col, { rot: E(R, 0, 0) });
  const side = (b, pts, w, bevel, col) => { const s = new THREE.Shape(); s.moveTo(...pts[0]); s.splineThru(pts.slice(1).map(p => new THREE.Vector2(...p))); s.closePath(); const g = new THREE.ExtrudeGeometry(s, { depth: w - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: 4, curveSegments: 10 }).translate(0, 0, -(w - bevel * 2) / 2); b.geo(g, [0, 0, 0], col, { rot: E(0, -R, 0) }); };
  const steel = '#3d434b', dark = '#23272d', wood = '#9a4f22';
  if (pump) { add(.35, b => { const p = [[.0125, -.062], [.0205, -.062], [.0235, -.056]]; for (let i = 0; i < 7; i++) { const y = -.048 + i * .015; p.push([.0245, y - .004], [.0245, y + .003], [.0215, y + .0055], [.0215, y + .0085]); } p.push([.0235, .056], [.0205, .062], [.0125, .062]); turned(b, p, 0, 0, wood); }); add(1, b => { for (const x of [-.0135, .0135]) b.box([.002, .0045, .055], [x, .010, .095], steel, { plain: true, vary: 0, bevel: .001 }); }); }
  else {
    add(1, b => { tube(b, .0135, -.10, -.545, .036, steel, 26); turned(b, [[.0105, -.002], [.0155, -.002], [.0162, .006], [.0155, .016], [.0132, .018]], .036, -.532, dark); tube(b, .0108, -.10, -.470, .006, steel); turned(b, [[.0001, .012], [.0085, .011], [.0125, .006], [.0128, -.010], [.0108, -.012]], .006, -.474, dark); b.box([.0045, .003, .205], [0, .0515, -.330], dark, { plain: true, vary: 0, bevel: .001 }); b.box([.004, .019, .009], [0, .021, -.455], dark, { plain: true, vary: 0, bevel: .002 }); });
    add(.9, b => { b.box([.0195, .034, .088], [0, .020, -.022], steel, { plain: true, vary: 0, bevel: .008 }); b.box([.0015, .010, .034], [PORT.x - .0028, PORT.y, PORT.z], '#0c0d0f', { plain: true, vary: 0, bevel: .0005 }); b.geo(new THREE.TorusGeometry(.021, .0032, 8, 22, Math.PI), [0, -.012, -.008], steel, { rot: E(Math.PI, R, 0) }); b.box([.0025, .009, .003], [0, -.021, -.010], dark, { plain: true, vary: 0, bevel: .001, rot: E(-.35, 0, 0) }); });
    add(1, b => b.geo(new THREE.SphereGeometry(.0042, 12, 8), [0, .058, -.528], '#e0a838')); add(.1, b => b.geo(new THREE.CircleGeometry(.0104, 20), [0, .036, -.5505], '#050505', { rot: E(0, Math.PI, 0) }));
    add(.35, b => side(b, [[.052, .046], [.085, .040], [.120, .024], [.180, .022], [.330, .020], [.338, -.030], [.332, -.088], [.300, -.090], [.200, -.052], [.120, -.032], [.092, -.050], [.074, -.092], [.050, -.100], [.030, -.090], [.030, -.050], [.020, -.012], [.030, .020]], .036, .012, wood)); add(.15, b => b.box([.0165, .053, .008], [0, -.035, .338], '#17181a', { plain: true, vary: 0, bevel: .005 }));
  }
  const g = new THREE.BufferGeometry(); for (const [k, n] of [['position', 3], ['normal', 3], ['color', 3], ['ao', 1], ['fx', 2]]) g.setAttribute(k, new THREE.Float32BufferAttribute(out[k], n)); return g;
}
function shellGeo() { const b = new Build(), R = Math.PI / 2; b.geo(new THREE.CylinderGeometry(.0092, .0092, .040, 14), [0, 0, -.008], '#c02a20', { rot: E(R, 0, 0) }); b.geo(new THREE.CylinderGeometry(.0098, .0098, .016, 14), [0, 0, .018], '#d9a83a', { rot: E(R, 0, 0) }); return b.done(); }
// the gun is sculpted by tools/sculpt.mjs
export async function loadSculpts(names) { return Object.fromEntries(await Promise.all(names.map(async n => [n, await loadSculpt(n)]))); }
async function loadSculpt(name) {
  const [meta, buf] = await Promise.all([fetch(`assets/${name}.json?v=20`).then(r => r.json()), fetch(`assets/${name}.bin?v=20`).then(r => r.arrayBuffer())]), T = { Float32Array, Int8Array, Uint8Array, Uint16Array }, g = new THREE.BufferGeometry();
  const at = (k, n, norm) => { const l = meta.layout[k]; return new THREE.BufferAttribute(new T[l.t](buf, l.o, l.n), n, norm); };
  for (const [k, n, norm] of [['position', 3], ['normal', 3, true], ['color', 3, true], ['ao', 1, true], ['fx', 2, true]]) g.setAttribute(k, at(k, n, norm)); g.setIndex(at('index', 1)); return g;
}
// clean painted plastic and metal: baked shading, highlights and a soft reflection of sky and grass
const glow = { value: 1 };
function gunMaterial(m = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 70, specular: 0x8a8a8a })) {
  m.onBeforeCompile = s => {
    s.uniforms.uGlow = glow; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float ao; attribute vec2 fx; varying vec3 vG;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvG=vec3(ao,fx);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vG; uniform float uGlow;')
      .replace('#include <color_fragment>', 'vec3 paint=pow(vColor.rgb,vec3(2.2)); diffuseColor.rgb*=paint*mix(.28,1.,vG.x)*(1.-vG.z*.7);')
      .replace('#include <specularmap_fragment>', 'float specularStrength=vG.y*vG.x;')
      .replace('#include <opaque_fragment>', `vec3 vd=normalize(vViewPosition), rd=reflect(-vd,normal); float up=dot(rd,normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz)), fr=.05+.6*pow(1.-max(dot(normal,vd),0.),4.);
        vec3 env=mix(vec3(.10,.24,.07),mix(vec3(.80,.90,.95),vec3(.22,.48,.85),smoothstep(.1,.9,up)),smoothstep(-.06,.06,up));
        outgoingLight+=env*fr*vG.y*vG.x*.75; outgoingLight+=paint*vG.z*uGlow; \n#include <opaque_fragment>`);
  }; m.customProgramCacheKey = () => 'gun'; return m;
}
const debrisGeo = kind => {
  const [x, y, z] = DEBRIS[kind], b = new Build(), one = (c, o) => b.box([x, y, z], [0, 0, 0], c, o).done();
  if (kind === 'plank') return one('#c78a4a', { bevel: .003 }); if (kind === 'batten') return one('#e0a562', { bevel: .003 }); if (kind === 'leg' || kind === 'post') return one('#b9713a', { bevel: .005 }); if (kind === 'slat') return one('#d9954f', { bevel: .005 });
  if (kind === 'seat') return b.box([x, y, z], [0, 0, 0], '#d9954f', { bevel: .006 }).box([x * .8, .008, z * .82], [0, .021, 0], '#c8453b', { bevel: .006, plain: true, vary: 0 }).done();
  if (kind === 'lid') return b.geo(new THREE.CylinderGeometry(z, z, y * 2, 20, 1, false, 0, Math.PI), [-x, 0, 0], '#94582a').box([.003, y, z], [-x, 0, 0], '#c07c3e', { bevel: .001 }).done();
  if (kind === 'hoop') return b.geo(new THREE.LatheGeometry([[x - .005, -y], [x, -y], [x + .002, 0], [x, y], [x - .005, y], [x - .004, 0], [x - .005, -y]].map(p => new THREE.Vector2(...p)), 32), [0, 0, 0], '#62686e').done();
  if (kind === 'stave' || kind === 'shard') { // a bowed board; the short one is snapped off
    const n = 8; for (let i = 0; i < n; i++) { const t = (i + .5) / n * 2 - 1, bow = .012 * (1 - t * t) - .006, slope = -.024 * t / y; b.box([x * (1 - .12 * t * t), y / n * 1.04, .007], [0, t * y, bow], '#a9662f', { rot: E(slope, 0, 0), bevel: .0008, vary: .03 }); }
    if (kind === 'shard') for (const [px, h] of [[-.018, .03], [-.003, .05], [.013, .022]]) b.box([.007, h, .006], [px, y + h * .5, -.007], '#d39a5c', { bevel: .002 }); return b.done();
  }
  const s = new THREE.Shape([[-x, -z], [x * .45, -z], [x * .95, -z * .62], [x * .3, -z * .35], [x * 1.05, 0], [x * .4, z * .3], [x * .8, z * .62], [x * .5, z], [-x, z]].map(p => new THREE.Vector2(...p)));
  return b.geo(new THREE.ExtrudeGeometry(s, { depth: y * 2, bevelEnabled: false }).translate(0, 0, -y), [0, 0, 0], '#cf9352', { rot: E(Math.PI / 2, 0, 0) }).done();
};
function woodTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'); g.fillStyle = '#e9e9e9'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 260; i++) { const y = rnd() * 256, v = Math.round(150 + rnd() * 105), A = 1 + rnd() * 3, f = Math.PI * 2 / 256 * (1 + Math.floor(rnd() * 2)), p = rnd() * 6; g.strokeStyle = `rgba(${v},${v},${v},.34)`; g.lineWidth = .6 + rnd() * 1.8; for (const o of [-256, 0, 256]) { g.beginPath(); for (let x = 0; x <= 256; x += 16) g.lineTo(x, y + o + Math.sin(x * f + p) * A); g.stroke(); } }
  g.fillStyle = '#fff'; g.fillRect(0, 248, 16, 8); // plain white corner for unpatterned parts (uv .03,.03)
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; t.colorSpace = THREE.SRGBColorSpace; return t;
}

/* ---------- everything on screen ---------- */
const APPEAR = .55; // seconds a spawned thing takes to materialise
export function createItems(scene, { physics, stencil, reflMatrix, stand, sculpts, flesh, avatar, U, palette }) {
  const map = woodTexture(), refl = new THREE.Group(); refl.matrixAutoUpdate = false; refl.matrix.copy(reflMatrix); scene.add(refl);
  const mat = new THREE.MeshLambertMaterial({ map, vertexColors: true }), fadeMat = new THREE.MeshLambertMaterial({ map, vertexColors: true, transparent: true });
  // spawned things are printed from the bottom up behind a bright scan line
  const appears = m => { m.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aFade; varying float vScan; varying vec3 vL;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvL=position; vScan=aFade;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vScan; varying vec3 vL;').replace('#include <opaque_fragment>', `if(vScan<1.){ float line=mix(-.34,.40,vScan)-vL.y+.010*sin(vL.x*70.)*sin(vL.z*70.+vScan*30.); vec3 cell=abs(fract(vL*26.)-.5);
      if(line<0. && (line<-.13 || max(cell.x,max(cell.y,cell.z))<.44)) discard; vec3 hot=vec3(.10,.85,1.); outgoingLight=line<0.?hot*1.1:mix(outgoingLight,hot*1.5+.35,exp(-line*26.)); }\n#include <opaque_fragment>`); }; m.customProgramCacheKey = () => 'appear'; return m; };
  const solid = appears(new THREE.MeshLambertMaterial({ map, vertexColors: true }));
  const fades = m => { m.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aFade; varying float vFade;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFade=aFade;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vFade;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a*=vFade;'); }; m.customProgramCacheKey = () => 'fade' + m.type; return m; };
  fades(fadeMat);
  const gunMat = gunMaterial();
  // one instanced mesh per kind and its mirror image, which shares the same matrices
  const batch = (geo, m, n, fade, twin) => {
    if (fade) geo.setAttribute('aFade', new THREE.InstancedBufferAttribute(new Float32Array(n).fill(1), 1).setUsage(THREE.DynamicDrawUsage));
    const I = new THREE.InstancedMesh(geo, m, n); I.count = 0; I.frustumCulled = false; I.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(I);
    const rm = twin ?? Object.assign(m.clone(), stencil); if (twin); else if (m === solid) appears(rm); else if (m === gunMat) gunMaterial(rm); else if (fade) fades(rm); const R = new THREE.InstancedMesh(geo, rm, 1); R.instanceMatrix = I.instanceMatrix; R.count = 0; R.frustumCulled = false; R.renderOrder = m.transparent ? 12.5 : 12; refl.add(R); return { I, R, fade: geo.attributes.aFade };
  };
  const geos = { crate: crateGeo(), chair: chairGeo(), barrel: barrelGeo(), gun: sculpts.gun, shotgun: shotgunGeo(false), pump: shotgunGeo(true) };
  const sculpted = k => k === 'gun' || k === 'shotgun' || k === 'pump', B = {}; B.shell = batch(shellGeo(), fadeMat, 60, true); for (const k in geos) B[k] = sculpted(k) ? batch(geos[k], gunMat, k === 'gun' ? 8 : 24) : batch(geos[k], solid, 32, true); for (const k in DEBRIS) B[k] = batch(debrisGeo(k), fadeMat, 120, true);
  const hc = document.createElement('canvas'); hc.width = hc.height = 64; const hx = hc.getContext('2d'), hg = hx.createRadialGradient(32, 32, 4, 32, 32, 32); hg.addColorStop(0, 'rgba(6,20,8,.72)'); hg.addColorStop(.45, 'rgba(6,20,8,.5)'); hg.addColorStop(1, 'rgba(6,20,8,0)'); hx.fillStyle = hg; hx.fillRect(0, 0, 64, 64);
  const shadows = batch(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(hc), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }), 72, true); fades(shadows.I.material); shadows.I.renderOrder = 1; shadows.R.renderOrder = 12.1;

  /* spawn effect: sparks, rings on the ground and soft glows, all pooled */
  const add = m => Object.assign(m, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }), dot = (paint) => { const c = document.createElement('canvas'); c.width = c.height = 128; paint(c.getContext('2d')); return new THREE.CanvasTexture(c); };
  const radial = stops => dot(x => { const g = x.createRadialGradient(64, 64, 0, 64, 64, 64); stops.forEach(([t, a]) => g.addColorStop(t, `rgba(255,255,255,${a})`)); x.fillStyle = g; x.fillRect(0, 0, 128, 128); });
  const FX = { spark: batch(new THREE.OctahedronGeometry(1, 0), add(new THREE.MeshBasicMaterial({ color: 0x7af2ff })), 220, true), glow: batch(new THREE.PlaneGeometry(2, 2), add(new THREE.MeshBasicMaterial({ map: radial([[0, 1], [.18, .6], [.5, .16], [1, 0]]), color: 0x4fe6ff })), 24, true) };
  for (const k in FX) { FX[k].I.renderOrder = 5; FX[k].n = 0; } const live = [], R1 = () => Math.random() * 2 - 1, fq = new Q(), fs = new V3(), fv = new V3();
  const effect = (from, to, bottom) => {
    const base = new V3(to.x, Math.max(.012, to.y - bottom + .006), to.z), path = to.clone().sub(from), L = path.length(), dirn = path.clone().normalize();
    live.push({ k: 'glow', pos: from.clone().addScaledVector(dirn, .01), life: .14, s: .13, s1: .05 }, { k: 'glow', pos: to.clone(), wait: .06, life: .45, s: .15, s1: .62, a: .55 });
    for (let i = 0; i < 22; i++) live.push({ k: 'spark', pos: from.clone().addScaledVector(path, i / 22), vel: new V3(R1(), R1(), R1()).multiplyScalar(.22).addScaledVector(dirn, .5), wait: i / 22 * .07, life: .16 + Math.random() * .16, s: .0055, dir: dirn, long: Math.min(6, L * 4 + 2) });   // the bolt
    for (let i = 0; i < 34; i++) live.push({ k: 'spark', c: base, r: .27 + Math.random() * .06, t: i * 2.4, w: 7 + Math.random() * 3, up: bottom * 2 / APPEAR * (.75 + Math.random() * .6), wait: .06 + Math.random() * .34, life: .3 + Math.random() * .25, s: .0045 + Math.random() * .004, pos: new V3() }); // swirl up round it
    for (let i = 0; i < 20; i++) { const a = i / 20 * 6.283, v = new V3(Math.cos(a), .5 + Math.random() * 1.3, Math.sin(a)); live.push({ k: 'spark', pos: to.clone().addScaledVector(v, .18), vel: v.multiplyScalar(.7 + Math.random() * .6), g: 2.6, wait: APPEAR * .84, life: .35 + Math.random() * .25, s: .007 }); } // done!
    if (live.length > 400) live.splice(0, live.length - 400);
  };
  const runFx = (dt, head) => {
    for (const k in FX) FX[k].n = 0;
    for (let i = live.length - 1; i >= 0; i--) {
      const x = live[i]; if (x.wait > 0) { x.wait -= dt; continue; } x.age = (x.age ?? 0) + dt; const t = x.age / x.life; if (t >= 1) { live.splice(i, 1); continue; }
      if (x.c) { x.t += x.w * dt; x.pos.set(x.c.x + Math.cos(x.t) * x.r, x.c.y + x.age * x.up, x.c.z + Math.sin(x.t) * x.r); } else if (x.vel) { if (x.g) x.vel.y -= x.g * dt; x.pos.addScaledVector(x.vel, dt); }
      const b = FX[x.k], n = b.n; if (n >= b.fade.count) continue; b.n++; const e = 1 - (1 - t) ** 3, s = x.s1 ? x.s + (x.s1 - x.s) * e : x.s * (1 - t * .7); fs.setScalar(s); fq.identity();
      if (x.k === 'glow' || x.k === 'flash' || x.k === 'blaze') fq.setFromRotationMatrix(m4.lookAt(head, x.pos, UP)); else if (x.dir && x.k !== 'flash') { fq.setFromUnitVectors(UP, x.dir); fs.y *= x.long; }
      b.I.setMatrixAt(n, m4.compose(x.pos, fq, fs)); b.fade.setX(n, (x.a ?? 1) * (1 - t) ** (x.k === 'spark' ? .6 : 1.3));
    }
    for (const k in FX) { const b = FX[k]; b.I.count = b.R.count = b.n; b.I.instanceMatrix.needsUpdate = b.fade.needsUpdate = true; }
  };
  /* stand */
  const sb = new Build(), sp = new V3(stand.x, 0, stand.z), sq = new Q().setFromAxisAngle(UP, stand.yaw);
  sb.box([.15, .020, .12], [0, .020, 0], '#8a5530', { bevel: .008 }).box([.055, .19, .055], [0, .22, 0], '#d8924c', { bevel: .008 }).box([.16, .018, .105], [0, .422, 0], '#8a5530', { bevel: .008 });
  for (const x of [-.055, .045]) sb.box([.010, .040, .010], [x, .475, -.03], '#d8924c').box([.010, .040, .010], [x, .475, .03], '#d8924c');
  const sg = sb.done(); for (const [p, m] of [[scene, mat], [refl, Object.assign(mat.clone(), stencil)]]) { const s = new THREE.Mesh(sg, m); s.position.copy(sp); s.quaternion.copy(sq); if (p === refl) s.renderOrder = 12; p.add(s); }
  const sc = document.createElement('canvas'); sc.width = 512; sc.height = 288; { const g = sc.getContext('2d'); g.fillStyle = '#f4e4c1'; g.fillRect(0, 0, 512, 288); g.fillStyle = '#3c2413'; g.textAlign = 'center'; g.font = '800 58px "Trebuchet MS", sans-serif'; g.fillText('SPAWN GUN', 256, 76); g.font = '700 36px "Trebuchet MS", sans-serif'; ['Grip to hold', 'Trigger to spawn', 'B / Y for the menu'].forEach((t, i) => g.fillText(t, 256, 138 + i * 50)); }
  const st = new THREE.CanvasTexture(sc); st.colorSpace = THREE.SRGBColorSpace; st.anisotropy = 4; const plate = new THREE.Mesh(new THREE.PlaneGeometry(.27, .152), new THREE.MeshBasicMaterial({ map: st })); plate.position.copy(new V3(0, .300, .112).applyQuaternion(sq).add(sp)); plate.quaternion.copy(sq).multiply(new Q().setFromEuler(E(-.35, 0, 0))); scene.add(plate);
  const home = { pos: new V3(-.005, .505, 0).applyQuaternion(sq).add(sp), q: sq.clone().multiply(new Q().setFromAxisAngle(UP, Math.PI / 2)) };

  const injury = createInjuries({ avatar, flesh, U }), dolls = createRagdolls(scene, avatar, { U, stencil, refl, palette, appear: APPEAR, flesh, injury }); geos.doll = dolls.ghost; geos.stander = geos.wanderer = dolls.standing.g;
  const gore = createGore(scene, { refl, stencil, batch, flesh, sculpts, U, injury }); injury.start(dolls, gore.spill, (...x) => gore.onWet?.(...x));
  function miniGun() { const G = new THREE.Group(), t = new THREE.Group(); const a = new THREE.Mesh(geos.shotgun, gunMat), b = new THREE.Mesh(geos.pump, gunMat); b.position.copy(PUMP.at); t.add(a, b); t.position.z = .10; t.rotation.y = 0; G.add(t); return G; }
  const flashTex = dot(x => { x.translate(64, 64); for (let i = 0; i < 9; i++) { x.rotate(.7); const g = x.createLinearGradient(0, 0, 62, 0); g.addColorStop(0, 'rgba(255,255,255,.95)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.beginPath(); x.moveTo(0, -9); x.lineTo(i % 2 ? 40 : 62, 0); x.lineTo(0, 9); x.fill(); } }), hot = { flash: batch(new THREE.PlaneGeometry(2, 2), add(new THREE.MeshBasicMaterial({ map: flashTex, color: 0xffc46a })), 16, true), blaze: batch(new THREE.PlaneGeometry(2, 2), add(new THREE.MeshBasicMaterial({ map: FX.glow.I.material.map, color: 0xff9a3c })), 8, true), streak: batch(new THREE.OctahedronGeometry(1, 0), add(new THREE.MeshBasicMaterial({ color: 0xffd9a0 })), 120, true) }; for (const k in hot) { FX[k] = hot[k]; FX[k].I.renderOrder = 5; FX[k].n = 0; }
  const shells = [];
  const menuUi = createMenu(geos, mat, { doll: dolls.mini(null, 2), stander: dolls.mini(dolls.standing.skel, 1), wanderer: dolls.mini(dolls.standing.skel, 0), shotgun: miniGun() }), menu = menuUi.group; scene.add(menu); const menuAt = new V3();
  /* aim preview */
  const holo = { uT: { value: 0 } }, shine = (vs, fs, side) => new THREE.ShaderMaterial({ uniforms: holo, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side, vertexShader: `varying vec3 vL,vN,vV; void main(){vL=position;vec4 e=modelViewMatrix*vec4(position,1.);vN=normalMatrix*normal;vV=-e.xyz;${vs}gl_Position=projectionMatrix*e;}`, fragmentShader: `uniform float uT; varying vec3 vL,vN,vV; void main(){${fs}\n#include <colorspace_fragment>\n}` });
  const ghost = new THREE.Mesh(geos.crate, shine('', 'float f=pow(1.-abs(dot(normalize(vN),normalize(vV))),2.), l=smoothstep(.55,.9,fract(vL.y*22.-uT*.7)); gl_FragColor=vec4(.08,.62,.85,.10+f*.55+l*.16);', THREE.FrontSide)); ghost.visible = false; ghost.renderOrder = 14; scene.add(ghost);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(.0016, .0026, 1, 8, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -.5), shine('', 'float d=-vL.z; gl_FragColor=vec4(.12,.78,1.,(.25+.55*smoothstep(.6,1.,fract(d*6.-uT*2.2)))*(1.-d*.45));', THREE.DoubleSide)); beam.visible = false; beam.renderOrder = 14; scene.add(beam);

  const m4 = new M4(), one = new V3(1, 1, 1), t1 = new V3(), t2 = new V3(), dir = new V3(); let gun = null, lost = 0, T = 0, charge = 0;
  const api = {
    sel: 0, open: false, menu, home, live, APPEAR, gore, flesh, injury, dolls, onSelect: null, mayClear: () => true, guests: [], get gun() { return gun; },
    // `keep`: the props are shared with other players, so only what is in your hands goes
    reset(keep) { if (keep) { physics.release(0); physics.release(1); if (gun) physics.remove(gun); } else physics.reset(); gun = physics.spawn('gun', home.pos, home.q, { fixed: true }); api.open = false; live.length = 0; },
    side() { return physics.holds.findIndex(h => h?.prop === gun); }, // which hand has the gun, or -1
    select(i) { i = (i + MENU.length) % MENU.length; if (i === api.sel) return; api.sel = i; api.onSelect?.(); },
    move(dx, dy) { api.select(step(api.sel, dx, dy)); },
    toggle() { api.open = !api.open; },
    target(head) {
      const kind = MENU[api.sel][0], K = KINDS[kind]; dir.set(0, 0, -1).applyQuaternion(gun.q); const from = t1.set(0, .027, -.172).applyQuaternion(gun.q).add(gun.pos).clone(), hit = physics.aim(from, dir, 5), dist = hit ? hit.dist : 2.2;
      const pos = from.clone().addScaledVector(dir, dist); if (K) { if (hit) pos.addScaledVector(hit.normal, hit.normal.y > .5 ? K.bottom + .012 : .32); pos.y = Math.max(K.bottom + .012, pos.y); const f = t2.set(pos.x - head.x, 0, pos.z - head.z), l = f.length(); if (l < .55) { if (l < .05) f.set(dir.x, 0, dir.z); f.setLength(.55); pos.x = head.x + f.x; pos.z = head.z + f.z; } }
      return { kind, from, pos, end: from.clone().addScaledVector(dir, dist), q: new Q().setFromAxisAngle(UP, Math.atan2(pos.x - head.x, pos.z - head.z)) };
    },
    fire(head) { const t = api.target(head); charge = 1;
      gun.body.applyImpulseAtPoint(t2.set(0, .5, 1).applyQuaternion(gun.q).multiplyScalar(.16), t.from, true); // a little kick
      if (t.kind === 'clear') { let n = 0; for (const p of physics.things) if (!physics.isHeld(p) && api.mayClear(p) && n++ < 8) live.push({ k: 'glow', pos: p.pos.clone(), life: .35, s: .45, s1: .05 }); gore.clean(); physics.clear(api.mayClear); return 'clear'; }
      const p = physics.spawn(t.kind, t.pos, t.q); p.fresh = true; effect(t.from, t.pos, KINDS[t.kind].bottom); return t.kind; },
    // something another player made
    arrive(p, from) { p.fresh = true; effect(from ?? p.pos.clone().add(t2.set(0, .6, 0)), p.pos.clone(), p.K.bottom); },
    // a shotgun goes off: flame, smoke, and where every pellet went
    bang(from, dir, ends) {
      live.push({ k: 'flash', pos: from.clone().addScaledVector(dir, .015), life: .055, s: .15, s1: .22 }, { k: 'blaze', pos: from.clone().addScaledVector(dir, .06), life: .10, s: .26, s1: .40, a: .7 });
      for (let i = 0; i < 14; i++) live.push({ k: 'streak', pos: from.clone(), vel: dir.clone().multiplyScalar(2 + Math.random() * 5).add(new V3(R1(), R1(), R1()).multiplyScalar(1.1)), g: 4, life: .10 + Math.random() * .22, s: .004 });
      for (const e of ends) { const path = e.clone().sub(from), L = path.length(), d = path.clone().normalize(); live.push({ k: 'streak', pos: from.clone().addScaledVector(d, Math.min(L * .5, .5)), vel: d.clone().multiplyScalar(Math.max(0, L - .6) / .07), life: .07, s: .0035, dir: d, long: 60 }); }
      if (live.length > 400) live.splice(0, live.length - 400);
    },
    puff(at, normal) { for (let i = 0; i < 4; i++) live.push({ k: 'streak', pos: at.clone(), vel: normal.clone().multiplyScalar(.8 + Math.random()).add(new V3(R1(), R1(), R1()).multiplyScalar(.7)), g: 6, life: .12 + Math.random() * .15, s: .003 }); },
    eject(p) { if (shells.length > 50) shells.shift(); const q = p.q, side = new V3(1, .55, .25).applyQuaternion(q); shells.push({ pos: PORT.clone().applyQuaternion(q).add(p.pos), q: q.clone(), vel: side.multiplyScalar(1.3 + Math.random() * .5).add(p.vel), spin: new V3(R1(), R1(), R1()).multiplyScalar(18), age: 0, hits: 0 }); },
    // the free hand can poke a menu row
    poke(tip) { const i = menuUi.poke(tip); if (i < 0) return false; if (i === api.sel) api.onSelect?.(); else api.select(i); return true; },
    update(dt, head) {
      T += dt; holo.uT.value = T; charge = Math.max(0, charge - dt * 2.6); glow.value = .95 + .10 * Math.sin(T * 3) + charge * 2.2; const s = api.side(), n = {}; for (const k in B) n[k] = 0; let sh = 0;
      if (s < 0) { lost = !gun.body.isFixed() && gun.pos.distanceTo(head) > 7 ? lost + dt : 0; if (lost > 1.5 || gun.pos.y < -1) { physics.remove(gun); gun = physics.spawn('gun', home.pos, home.q, { fixed: true }); lost = 0; } } // a gun left behind goes back to its stand
      const place = (k, pos, q, size, fade) => { const b = B[k], i = n[k]++; if (i >= b.I.instanceMatrix.count) return; b.I.setMatrixAt(i, m4.compose(pos, q, one.setScalar(size))); if (b.fade) b.fade.setX(i, fade); };
      const shade = (p, r, y, fade = 1) => { if (sh >= 72) return; const h = Math.max(0, p.y - y), f = fade / (1 + h * 2.2) ** 2; if (f < .05) return; shadows.I.setMatrixAt(sh, m4.compose(t1.set(p.x, .004 + sh * .00002, p.z), t0, one.setScalar(r * (1 + h * .8)))); shadows.fade.setX(sh++, f); };
      for (const p of physics.props) { if (p.doll) { shade(p.pos, p.K.shade, p.K.bottom, Math.min(1, (physics.time - p.doll.parts[0].born) / APPEAR)); continue; } const a = p.fresh ? Math.min(1, (physics.time - p.born) / APPEAR) : 1, bump = p.fresh ? Math.max(0, 1 - Math.abs(physics.time - p.born - APPEAR) / .10) : 0; place(p.kind, p.pos, p.q, 1 + bump * .05, a); if (p.arm) place('pump', t2.copy(PUMP.at).setZ(PUMP.at.z + p.arm.slide * PUMP.travel).applyQuaternion(p.q).add(p.pos), p.q, 1 + bump * .05, a); shade(p.pos, { crate: .74, chair: .66, barrel: .66, gun: .24, shotgun: .5 }[p.kind], p.K.bottom, a); }
      for (const x of api.guests) { shade(x.head, .56, .47); if (x.gun) { place('gun', x.gun.pos, x.gun.q, 1); shade(x.gun.pos, .24, .10); } } // the other players' own shadows and spawn guns
      for (let i = shells.length - 1; i >= 0; i--) { const s = shells[i]; if ((s.age += dt) > 12) { shells.splice(i, 1); continue; } if (s.hits < 4) { s.vel.y -= 9.8 * dt; s.pos.addScaledVector(s.vel, dt); fq.setFromAxisAngle(t2.copy(s.spin).normalize(), s.spin.length() * dt); s.q.premultiply(fq); if (s.pos.y < .010) { s.pos.y = .010; s.hits++; api.onShell?.(s.pos, -s.vel.y); s.vel.y *= -.35; s.vel.x *= .6; s.vel.z *= .6; s.spin.multiplyScalar(.5); if (s.hits > 3) { const d = t2.set(0, 0, 1).applyQuaternion(s.q).setY(0); s.q.setFromUnitVectors(new V3(0, 0, 1), d.lengthSq() > .001 ? d.normalize() : d.set(1, 0, 0)); } } } place('shell', s.pos, s.q, 1, Math.min(1, 12 - s.age)); }
      runFx(dt, head); dolls.update(physics); gore.update(dt, physics);
      for (const x of physics.debris) place(x.kind, x.pos, x.q, 1, x.fade);
      for (const k in B) { const b = B[k]; b.I.count = b.R.count = Math.min(n[k], b.I.instanceMatrix.count); b.I.instanceMatrix.needsUpdate = true; if (b.fade) b.fade.needsUpdate = true; }
      shadows.I.count = shadows.R.count = sh; shadows.I.instanceMatrix.needsUpdate = shadows.fade.needsUpdate = true;

      const held = s >= 0; ghost.visible = beam.visible = held;
      if (held) {
        const t = api.target(head); beam.position.copy(t.from); beam.quaternion.copy(gun.q); beam.scale.z = t.from.distanceTo(t.end); ghost.visible = t.kind !== 'clear'; if (ghost.visible) { ghost.geometry = geos[t.kind]; ghost.position.copy(t.pos); ghost.quaternion.copy(t.q); }
        t1.set(s ? .21 : -.21, 0, 0).applyQuaternion(gun.q); t1.y = 0; t1.setLength(.21).setY(.10); menuAt.copy(gun.pos).add(t1); // beside the gun, towards the free hand, so it never hides the target
        if (api.open) menuUi.draw(api.sel, physics.things.length, s);
      }
      menuUi.update(dt, held && api.open, api.sel, menuAt, head);
    },
  };
  const t0 = new Q(); api.reset(); return api;
}
