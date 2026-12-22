// What the props look like, plus the spawn gun: its menu, aiming and stand.
import * as THREE from 'three';
import { KINDS, DEBRIS } from './physics.js';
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
function gunGeo() {
  const b = new Build(), o = { plain: true, vary: 0, bevel: .007 }, R = Math.PI / 2, body = '#f4f1e6', orange = '#ff7a1c', dark = '#2b3138', glow = '#4ff0ff';
  b.box([.021, .026, .082], [0, .024, -.022], body, o); b.box([.0235, .010, .060], [0, .018, -.028], orange, { ...o, bevel: .003 }); b.box([.010, .006, .070], [0, .053, -.02], dark, { ...o, bevel: .003 });
  b.box([.015, .048, .019], [0, -.040, .034], dark, { ...o, rot: E(-.22, 0, 0) }); b.box([.016, .008, .021], [0, -.088, .045], orange, { ...o, rot: E(-.22, 0, 0), bevel: .004 });
  b.box([.004, .013, .005], [0, -.014, -.008], orange, { ...o, bevel: .002, rot: E(.25, 0, 0) }); b.box([.005, .003, .026], [0, -.034, -.010], dark, { ...o, bevel: .001 }); b.box([.005, .013, .003], [0, -.021, -.035], dark, { ...o, bevel: .001 });
  b.geo(cyl(.017, .020, .05), [0, .026, -.125], dark, { rot: E(R, 0, 0) }); b.geo(new THREE.TorusGeometry(.021, .0055, 10, 24), [0, .026, -.116], glow); b.geo(new THREE.TorusGeometry(.021, .0055, 10, 24), [0, .026, -.137], glow);
  b.geo(new THREE.LatheGeometry([[.011, -.010], [.024, -.006], [.029, .018], [.024, .018], [.012, .0]].map(p => new THREE.Vector2(...p)), 24), [0, .026, -.158], orange, { rot: E(-R, 0, 0) }); b.geo(cyl(.012, .012, .004), [0, .026, -.158], glow, { rot: E(R, 0, 0) });
  b.geo(new THREE.CapsuleGeometry(.0125, .036, 6, 16), [0, .062, .012], glow, { rot: E(R, 0, 0) }); for (const z of [-.012, .036]) b.geo(cyl(.0155, .0155, .008), [0, .062, z], dark, { rot: E(R, 0, 0) });
  return b.done();
}
const debrisGeo = kind => {
  const [x, y, z] = DEBRIS[kind], b = new Build(); if (kind !== 'splinter') return b.box([x, y, z], [0, 0, 0], kind === 'plank' ? '#c78a4a' : '#e0a562', { bevel: .003 }).done();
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
const MENU = [['crate', 'Crate', 'light, breaks'], ['chair', 'Chair', 'light'], ['barrel', 'Barrel', 'heavy'], ['clear', 'Clear all', 'removes everything']], ROW = .058, PW = .215, PH = .285, TOP = .053;
export function createItems(scene, { physics, stencil, reflMatrix, stand }) {
  const map = woodTexture(), refl = new THREE.Group(); refl.matrixAutoUpdate = false; refl.matrix.copy(reflMatrix); scene.add(refl);
  const mat = new THREE.MeshLambertMaterial({ map, vertexColors: true }), fadeMat = new THREE.MeshLambertMaterial({ map, vertexColors: true, transparent: true });
  const fades = m => { m.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aFade; varying float vFade;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFade=aFade;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vFade;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a*=vFade;'); }; m.customProgramCacheKey = () => 'fade' + m.type; return m; };
  fades(fadeMat);
  // one instanced mesh per kind and its mirror image, which shares the same matrices
  const batch = (geo, m, n, fade) => {
    if (fade) geo.setAttribute('aFade', new THREE.InstancedBufferAttribute(new Float32Array(n).fill(1), 1).setUsage(THREE.DynamicDrawUsage));
    const I = new THREE.InstancedMesh(geo, m, n); I.count = 0; I.frustumCulled = false; I.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(I);
    const rm = Object.assign(m.clone(), stencil); if (fade) fades(rm); const R = new THREE.InstancedMesh(geo, rm, 1); R.instanceMatrix = I.instanceMatrix; R.count = 0; R.frustumCulled = false; R.renderOrder = fade ? 12.5 : 12; refl.add(R); return { I, R, fade: geo.attributes.aFade };
  };
  const geos = { crate: crateGeo(), chair: chairGeo(), barrel: barrelGeo(), gun: gunGeo() };
  const B = {}; for (const k in geos) B[k] = batch(geos[k], mat, k === 'gun' ? 1 : 32); for (const k in DEBRIS) B[k] = batch(debrisGeo(k), fadeMat, 120, true);
  const hc = document.createElement('canvas'); hc.width = hc.height = 64; const hx = hc.getContext('2d'), hg = hx.createRadialGradient(32, 32, 4, 32, 32, 32); hg.addColorStop(0, 'rgba(6,20,8,.72)'); hg.addColorStop(.45, 'rgba(6,20,8,.5)'); hg.addColorStop(1, 'rgba(6,20,8,0)'); hx.fillStyle = hg; hx.fillRect(0, 0, 64, 64);
  const shadows = batch(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(hc), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }), 40, true); fades(shadows.I.material); shadows.I.renderOrder = 1; shadows.R.renderOrder = 12.1;

  /* stand */
  const sb = new Build(), sp = new V3(stand.x, 0, stand.z), sq = new Q().setFromAxisAngle(UP, stand.yaw);
  sb.box([.15, .020, .12], [0, .020, 0], '#8a5530', { bevel: .008 }).box([.055, .19, .055], [0, .22, 0], '#d8924c', { bevel: .008 }).box([.16, .018, .105], [0, .422, 0], '#8a5530', { bevel: .008 });
  for (const x of [-.055, .045]) sb.box([.010, .040, .010], [x, .475, -.03], '#d8924c').box([.010, .040, .010], [x, .475, .03], '#d8924c');
  const sg = sb.done(); for (const [p, m] of [[scene, mat], [refl, B.gun.R.material]]) { const s = new THREE.Mesh(sg, m); s.position.copy(sp); s.quaternion.copy(sq); if (p === refl) s.renderOrder = 12; p.add(s); }
  const sc = document.createElement('canvas'); sc.width = 512; sc.height = 288; { const g = sc.getContext('2d'); g.fillStyle = '#f4e4c1'; g.fillRect(0, 0, 512, 288); g.fillStyle = '#3c2413'; g.textAlign = 'center'; g.font = '800 58px "Trebuchet MS", sans-serif'; g.fillText('SPAWN GUN', 256, 76); g.font = '700 36px "Trebuchet MS", sans-serif'; ['Grip to hold', 'Trigger to spawn', 'B / Y for the menu'].forEach((t, i) => g.fillText(t, 256, 138 + i * 50)); }
  const st = new THREE.CanvasTexture(sc); st.colorSpace = THREE.SRGBColorSpace; st.anisotropy = 4; const plate = new THREE.Mesh(new THREE.PlaneGeometry(.27, .152), new THREE.MeshBasicMaterial({ map: st })); plate.position.copy(new V3(0, .300, .112).applyQuaternion(sq).add(sp)); plate.quaternion.copy(sq).multiply(new Q().setFromEuler(E(-.35, 0, 0))); scene.add(plate);
  const home = { pos: new V3(-.005, .505, 0).applyQuaternion(sq).add(sp), q: sq.clone().multiply(new Q().setFromAxisAngle(UP, Math.PI / 2)) };

  /* menu */
  const menu = new THREE.Group(); menu.visible = false; scene.add(menu); const mc = document.createElement('canvas'); mc.width = 516; mc.height = 684; const mx = mc.getContext('2d'), mt = new THREE.CanvasTexture(mc); mt.colorSpace = THREE.SRGBColorSpace; mt.anisotropy = 4;
  menu.add(new THREE.Mesh(new THREE.PlaneGeometry(PW, PH), new THREE.MeshBasicMaterial({ map: mt, alphaTest: .5 })));
  const rowY = i => PH / 2 - TOP - ROW * (i + .5) + .004, minis = ['crate', 'chair', 'barrel'].map((k, i) => { const m = new THREE.Mesh(geos[k], mat); m.scale.setScalar(k === 'chair' ? .062 : .082); m.position.set(-PW / 2 + .036, rowY(i) - (k === 'chair' ? .001 : 0), .020); menu.add(m); return m; });
  const draw = () => {
    const S = mc.width / PW, g = mx; g.clearRect(0, 0, 516, 684); g.fillStyle = '#10241a'; g.beginPath(); g.roundRect(2, 2, 512, 680, 36); g.fill(); g.strokeStyle = '#4ff0ff'; g.lineWidth = 5; g.stroke();
    g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillStyle = '#eafff0'; g.font = '800 46px "Trebuchet MS", sans-serif'; g.fillText('Spawn', 34, 62);
    MENU.forEach(([k, name, note], i) => { const y = (PH / 2 - rowY(i)) * S, h = ROW * S - 12; g.fillStyle = i === api.sel ? '#1f7f8c' : '#1c3a2b'; g.beginPath(); g.roundRect(20, y - h / 2, 476, h, 20); g.fill(); g.fillStyle = '#fff'; g.font = '800 44px "Trebuchet MS", sans-serif'; g.fillText(name, k === 'clear' ? 44 : 162, y - 18); g.fillStyle = i === api.sel ? '#d8fbff' : '#a9c9b4'; g.font = '700 28px "Trebuchet MS", sans-serif'; g.fillText(k === 'clear' ? note : `${KINDS[k].mass} kg, ${note}`, k === 'clear' ? 44 : 162, y + 26); });
    mt.needsUpdate = true;
  };
  /* aim preview */
  const gm = new THREE.MeshBasicMaterial({ color: 0x4ff0ff, transparent: true, opacity: .28, depthWrite: false }), ghost = new THREE.Mesh(geos.crate, gm); ghost.visible = false; ghost.renderOrder = 14; scene.add(ghost);
  const beam = new THREE.Mesh(new THREE.BoxGeometry(.004, .004, 1).translate(0, 0, -.5), new THREE.MeshBasicMaterial({ color: 0x4ff0ff, transparent: true, opacity: .55, depthWrite: false })); beam.visible = false; beam.renderOrder = 14; scene.add(beam);

  const m4 = new M4(), one = new V3(), t1 = new V3(), t2 = new V3(), dir = new V3(), poked = { armed: false }; let gun = null, lost = 0, T = 0;
  const api = {
    sel: 0, open: false, menu, home, onSelect: null, get gun() { return gun; },
    reset() { physics.reset(); gun = physics.spawn('gun', home.pos, home.q, { fixed: true }); api.open = false; draw(); },
    side() { return physics.holds.findIndex(h => h?.prop === gun); }, // which hand has the gun, or -1
    select(i) { i = (i + MENU.length) % MENU.length; if (i === api.sel) return; api.sel = i; draw(); api.onSelect?.(); },
    toggle() { api.open = !api.open; },
    target(head) {
      const kind = MENU[api.sel][0], K = KINDS[kind]; dir.set(0, 0, -1).applyQuaternion(gun.q); const from = t1.set(0, .026, -.18).applyQuaternion(gun.q).add(gun.pos).clone(), hit = physics.aim(from, dir, 5), dist = hit ? hit.dist : 2.2;
      const pos = from.clone().addScaledVector(dir, dist); if (K) { if (hit) pos.addScaledVector(hit.normal, hit.normal.y > .5 ? K.bottom + .012 : .32); pos.y = Math.max(K.bottom + .012, pos.y); const f = t2.set(pos.x - head.x, 0, pos.z - head.z), l = f.length(); if (l < .55) { if (l < .05) f.set(dir.x, 0, dir.z); f.setLength(.55); pos.x = head.x + f.x; pos.z = head.z + f.z; } }
      return { kind, from, pos, end: from.clone().addScaledVector(dir, dist), q: new Q().setFromAxisAngle(UP, Math.atan2(pos.x - head.x, pos.z - head.z)) };
    },
    fire(head) { const t = api.target(head); if (t.kind === 'clear') { physics.clear(); return 'clear'; } physics.spawn(t.kind, t.pos, t.q); return t.kind; },
    // the free hand can poke a menu row
    poke(tip) {
      if (!menu.visible) { poked.armed = false; return; } const p = menu.worldToLocal(t1.copy(tip)), gap = p.z - .018, i = Math.floor((PH / 2 - TOP + .004 - p.y) / ROW), on = Math.abs(p.x) < PW / 2 && i >= 0 && i < MENU.length;
      if (gap > .004) poked.armed = on || gap > .02; else if (on && poked.armed && gap < -.002) { poked.armed = false; api.select(i); return true; }
    },
    update(dt, head) {
      T += dt; const s = api.side(), n = {}; for (const k in B) n[k] = 0; let sh = 0;
      if (s < 0) { lost = !gun.body.isFixed() && gun.pos.distanceTo(head) > 7 ? lost + dt : 0; if (lost > 1.5 || gun.pos.y < -1) { physics.remove(gun); gun = physics.spawn('gun', home.pos, home.q, { fixed: true }); lost = 0; } } // a gun left behind goes back to its stand
      const place = (k, pos, q, size, fade) => { const b = B[k], i = n[k]++; if (i >= b.I.instanceMatrix.count) return; b.I.setMatrixAt(i, m4.compose(pos, q, one.setScalar(size))); if (b.fade) b.fade.setX(i, fade); };
      const shade = (p, r, y, fade = 1) => { if (sh >= 40) return; const h = Math.max(0, p.y - y), f = fade / (1 + h * 2.2) ** 2; if (f < .05) return; shadows.I.setMatrixAt(sh, m4.compose(t1.set(p.x, .004 + sh * .00002, p.z), t0, one.setScalar(r * (1 + h * .8)))); shadows.fade.setX(sh++, f); };
      for (const p of physics.props) { const a = Math.min(1, (physics.time - p.born) / .16); place(p.kind, p.pos, p.q, p.kind === 'gun' ? 1 : a * (1.12 - .12 * a) + (1 - a) * .2); shade(p.pos, { crate: .74, chair: .66, barrel: .66, gun: .24 }[p.kind], p.K.bottom); }
      for (const x of physics.debris) place(x.kind, x.pos, x.q, 1, x.fade);
      for (const k in B) { const b = B[k]; b.I.count = b.R.count = Math.min(n[k], b.I.instanceMatrix.count); b.I.instanceMatrix.needsUpdate = true; if (b.fade) b.fade.needsUpdate = true; }
      shadows.I.count = shadows.R.count = sh; shadows.I.instanceMatrix.needsUpdate = shadows.fade.needsUpdate = true;

      const held = s >= 0; menu.visible = held && api.open; ghost.visible = beam.visible = held; if (!held) return;
      const t = api.target(head); beam.position.copy(t.from); beam.quaternion.copy(gun.q); beam.scale.z = t.from.distanceTo(t.end); ghost.visible = t.kind !== 'clear'; if (ghost.visible) { ghost.geometry = geos[t.kind]; ghost.position.copy(t.pos); ghost.quaternion.copy(t.q); }
      if (menu.visible) { // floats beside the gun, towards the free hand so it never hides the target, always facing you
        t1.set(s ? .19 : -.19, 0, 0).applyQuaternion(gun.q); t1.y = 0; t1.setLength(.19).setY(.10); menu.position.copy(gun.pos).add(t1); menu.lookAt(head); menu.updateMatrixWorld(); minis.forEach((m, i) => { if (i === api.sel) m.rotation.set(.35, T * 1.6, 0); else m.rotation.set(.35, .6, 0); });
      }
    },
  };
  const t0 = new Q(); api.reset(); return api;
}
