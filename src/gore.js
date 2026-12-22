// What a ragdoll looks like where it has been pulled apart: wounds and bone, stretching flesh, a trailing spine, blood.
import * as THREE from 'three';
import { DOLL } from './physics.js';
const V3 = THREE.Vector3, Q = THREE.Quaternion, UP = new V3(0, 1, 0), R = Math.random, R1 = () => R() * 2 - 1;
const NODES = 5, MAX = 300, BONES = 10, GAP = .038; // spline points per strand; strands; vertebrae and their spacing
// per joint: which wound each side shows, its size, how far along the bone each one sits
const WOUND = [['hole', 'hole', 1.45, -.026, -.016, 2.05], ...[0, 1].flatMap(() => [['hole', 'ball', 1.42, .004, .012, 1.85], ['ball', 'shaft', 1.12, .004, .008], ['shaft', 'ball', .86, .0, .006]])];

export function createGore(scene, { refl, stencil, batch, flesh, sculpts }) {
  const B = { ball: batch(sculpts.ball, flesh, 28), shaft: batch(sculpts.shaft, flesh, 28), hole: batch(sculpts.hole, flesh, 28), vertebra: batch(sculpts.vertebra, flesh, 4 * BONES) }, n = {};
  const red = new THREE.MeshPhongMaterial({ color: 0x7a0206, shininess: 120, specular: 0x999999 }), drops = batch(new THREE.SphereGeometry(1, 7, 5), red, 260);
  const splatTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); g.fillStyle = '#fff'; const blob = (x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }; for (let i = 0; i < 9; i++) { const a = i * .698 + R() * .4; blob(64 + Math.cos(a) * 15, 64 + Math.sin(a) * 15, 13 + R() * 8); } for (let i = 0; i < 26; i++) { const a = R() * 6.28, d = 34 + R() * 24; blob(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 1 + R() * 4 * (1.3 - d / 60)); } return new THREE.CanvasTexture(c); })();
  const splats = batch(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.MeshPhongMaterial({ map: splatTex, color: 0x5c0205, shininess: 90, specular: 0x444444, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), 160, true); splats.I.renderOrder = .5; splats.R.renderOrder = 12.05;

  /* strands: every one is a five-point spline the graphics card turns into a wet tube */
  const g = new THREE.InstancedBufferGeometry(), RING = 10, SIDES = 5, ta = [], ix = []; for (let i = 0; i <= RING; i++) for (let k = 0; k <= SIDES; k++) ta.push(i / RING, k / SIDES * Math.PI * 2, 0); for (let i = 0; i < RING; i++) for (let k = 0; k < SIDES; k++) { const a = i * (SIDES + 1) + k, b = a + SIDES + 1; ix.push(a, a + 1, b, b, a + 1, b + 1); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(ta, 3)); g.setIndex(ix); const C = Array.from({ length: NODES }, (_, i) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('c' + i, a); return a; }), tint = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('tint', tint); g.instanceCount = 0;
  const strandMat = () => new THREE.ShaderMaterial({ side: THREE.DoubleSide, vertexShader: `
    attribute vec4 c0,c1,c2,c3,c4,tint; varying vec3 vN,vV,vC; varying vec2 vU;
    vec4 at(int i){ return i<=0?c0:i==1?c1:i==2?c2:i==3?c3:c4; }
    vec4 curve(float t){ float s=clamp(t,0.,.9999)*4.; int i=int(s); float f=s-float(i); vec4 a=i==0?2.*c0-c1:at(i-1), b=at(i), c=at(i+1), d=i==3?2.*c4-c3:at(i+2); return .5*((2.*b)+(c-a)*f+(2.*a-5.*b+4.*c-d)*f*f+(3.*b-a-3.*c+d)*f*f*f); }
    void main(){ float t=position.x, a=position.y; vec4 p=curve(t); vec3 T=curve(min(1.,t+.02)).xyz-curve(max(0.,t-.02)).xyz; T=normalize(T+vec3(1e-6,0.,0.)); vec3 X=normalize(cross(T,vec3(.31,.17,.93))), Y=cross(T,X);
      float seed=tint.x*91.+tint.y*57., r=max(0.,mix(p.w,min(at(int(t*4.)).w,at(int(t*4.)+1).w),.0))*(1.+.22*sin(t*23.+seed)+.16*sin(t*41.+a*2.+seed)), flatness=tint.w; vec3 o=X*cos(a)+Y*sin(a)*flatness; vN=normalMatrix*normalize(X*cos(a)*flatness+Y*sin(a));
      vec4 e=viewMatrix*modelMatrix*vec4(p.xyz+o*r,1.); vV=-e.xyz; vC=tint.rgb; vU=vec2(t,a); gl_Position=projectionMatrix*e; }`, fragmentShader: `
    varying vec3 vN,vV,vC; varying vec2 vU; void main(){ vec3 n=normalize(vN), v=normalize(vV); if(dot(n,v)<0.) n=-n; vec3 sun=normalize((viewMatrix*vec4(.4,.8,.45,0.)).xyz), up=normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz);
      float d=max(dot(n,sun),0.), hemi=.5+.5*dot(n,up), fib=.72+.28*sin(vU.y*3.+vU.x*7.+sin(vU.x*31.)*.7), ed=1.-max(dot(n,v),0.); vec3 c=vC*fib*(.42+.55*hemi+.75*d); c+=vC*vec3(1.,.25,.2)*ed*.45; // light glows through the thin edges
      c+=pow(max(dot(n,normalize(sun+v)),0.),60.)*.75+pow(ed,4.)*mix(vec3(.06,.12,.05),vec3(.55,.68,.80),smoothstep(-.1,.3,dot(reflect(-v,n),up)))*.35; gl_FragColor=vec4(c,1.);
      #include <colorspace_fragment>
    }` });
  const mesh = new THREE.Mesh(g, strandMat()), twin = new THREE.Mesh(g, Object.assign(strandMat(), stencil)); mesh.frustumCulled = twin.frustumCulled = false; twin.renderOrder = 12; scene.add(mesh); refl.add(twin);

  const strands = [], blood = [], stains = [], wounds = [], spines = []; const m4 = new THREE.Matrix4(), t1 = new V3(), t2 = new V3(), q1 = new Q(), q2 = new Q(), one = new V3();
  const COL = { meat: () => [.34 + R() * .16, .018, .016], sinew: () => [.66 + R() * .12, .34 + R() * .12, .26], fat: () => [.62, .30, .10], cord: () => [.70, .52, .38] };
  // a wound rides on its part. `frame` turns wound space (+Y out of the body) into part space
  function wound(doll, j, side) {
    const p = side ? j.b : j.a, d = DOLL.parts[p.no], [ka, kb, size0, oa, ob, sizeA = size0] = WOUND[j.no], size = side ? size0 : sizeA, inv = d.r0.clone().invert(), axis = (j.no ? DOLL.joints[j.no].at.clone().set(j.no < 4 ? .6816 : -.6816, -.7317, 0) : UP.clone()).multiplyScalar(side ? -1 : 1);
    const q = inv.clone().multiply(new Q().setFromUnitVectors(UP, axis)), w = { doll, j, p, side, kind: side ? kb : ka, size, q, pos: j.at[side].clone().add(axis.clone().applyQuaternion(inv).multiplyScalar(side ? ob : oa)), bleed: 1, pool: null }; wounds.push(w); return w;
  }
  const out = (w, x, y, z, to) => to.set(x, y, z).multiplyScalar(w.size).applyQuaternion(w.q).add(w.pos).applyQuaternion(w.p.q).add(w.p.pos);
  const spill = (at, vel, r) => { if (blood.length < 260) blood.push({ pos: at.clone(), vel: vel.clone(), r, age: 0 }); };
  const burst = (w, count, speed) => { for (let i = 0; i < count; i++) { out(w, R1() * .03, .01, R1() * .03, t1); t2.set(R1() * .7, .5 + R(), R1() * .7).applyQuaternion(w.q).applyQuaternion(w.p.q).multiplyScalar(speed * (.3 + R())); spill(t1, t2, .0022 + R() * R() * .008); } };
  const stain = (x, z, size, grow = 0) => { if (stains.length >= 150) stains.splice(stains.findIndex(s => !s.keep), 1); const s = { x, z, rot: R() * 6.28, size, grow, age: 0, keep: grow }; stains.push(s); return s; };

  function strand(doll, j, a, b, i, count) {
    const kind = i < 3 ? 'thick' : i < 12 ? 'mid' : i < 20 ? 'thin' : 'skin', ang = i * 2.4 + R() * .5, rad = kind === 'skin' ? .042 : .034 * Math.sqrt(R()), at = (k) => [Math.cos(ang + k) * rad, kind === 'skin' ? -.002 : .004 + R() * .008, Math.sin(ang + k) * rad];
    const mirror = at(0); mirror[0] *= 1; const fur = kind === 'skin' && new THREE.Color(doll.fur ?? '#a63'), c = kind === 'skin' ? [fur.r * .55 + .10, fur.g * .35, fur.b * .35] : kind === 'thin' ? (R() < .7 ? COL.sinew() : COL.fat()) : R() < .8 ? COL.meat() : COL.sinew();
    if (strands.length >= MAX - 30) strands.splice(strands.findIndex(s => !s.b), 1);
    // the far end sits where the near end's fibre meets it, seen from the other wound
    const from = out(a, ...mirror, new V3()), lb = from.clone().sub(b.p.pos).applyQuaternion(q1.copy(b.p.q).invert()).sub(b.pos).applyQuaternion(q2.copy(b.q).invert()).divideScalar(b.size); lb.y = mirror[1]; const h = Math.hypot(lb.x, lb.z); if (h > .042) { lb.x *= .042 / h; lb.z *= .042 / h; }
    strands.push({ doll, a, b, la: mirror, lb: lb.toArray(), kind, c, flat: kind === 'skin' ? .22 : kind === 'mid' ? .7 : 1, r: { thick: .0105, mid: .0048 + R() * .003, thin: .0014 + R() * .0014, skin: .0085 }[kind] * a.size, brk: j.snap * (kind === 'thick' ? .80 + R() * .19 : kind === 'skin' ? .12 + R() * .35 : .22 + R() * .74), pts: Array.from({ length: NODES }, () => from.clone()), old: Array.from({ length: NODES }, () => from.clone()), len: .01, still: 0 });
  }
  const snapStrand = s => { // each half springs back and hangs
    const L = s.pts[0].distanceTo(s.pts[4]), cut = .35 + R() * .3; for (const [w, l, k0, k1, f] of [[s.a, s.la, 0, 1, cut], [s.b, s.lb, 4, -1, 1 - cut]]) {
      const base = s.pts[k0], tip = s.pts[4 - k0], pts = Array.from({ length: NODES }, (_, i) => base.clone().lerp(tip, f * i / 4)), len = Math.min(s.kind === 'skin' ? .05 : .15, .030 + L * f * (.35 + R() * .45)), rec = base.clone().sub(tip).setLength(.012);
      strands.push({ ...s, a: w, la: l, b: null, pts, old: pts.map((p, i) => p.clone().addScaledVector(rec, -i / 4)), len, still: 0, r: s.r * .85, dead: false }); if (R() < .6) spill(tip.clone().lerp(base, 1 - f), t2.set(R1(), R(), R1()).multiplyScalar(.5), .003); }
    s.dead = true;
  };
  // the spine: hangs from the head, slides up out of the body as the neck stretches
  function startSpine(doll, j, head, body) { const pts = Array.from({ length: BONES }, () => out(head, 0, 0, 0, new V3())); spines.push({ doll, j, head, body, pts, old: pts.map(p => p.clone()), roll: new V3(), still: 0, tail: false }); }
  function runSpine(s, dt, first) {
    const top = out(s.head, 0, .006, 0, t1).clone(), away = new V3(0, 1, 0).applyQuaternion(s.head.q).applyQuaternion(s.head.p.q), N = s.pts.length;
    if (s.j.state === 'string') { // on the way out: straight between the two wounds, the rest still inside the body
      const hole = out(s.body, 0, 0, 0, new V3()), down = new V3(0, -1, 0).applyQuaternion(s.body.q).applyQuaternion(s.body.p.q), dir = hole.clone().sub(top), L = dir.length(); dir.divideScalar(L || 1);
      s.pts.forEach((p, i) => { const d = i * GAP; s.old[i].copy(p); if (d <= L) p.copy(top).addScaledVector(dir, d); else p.copy(hole).addScaledVector(down, d - L); });
    } else {
      const moved = top.distanceToSquared(s.pts[0]); s.still = moved < 1e-8 && s.energy < 1e-7 ? s.still + dt : 0; if (s.still > .5) return; let e = 0;
      const damp = Math.exp(-1.1 * dt); for (let i = 1; i < N; i++) { const p = s.pts[i], o = s.old[i]; t2.copy(p).sub(o).clampLength(0, .12).multiplyScalar(p.y < .022 ? damp * .75 : damp); o.copy(p); p.add(t2); p.y -= 9.8 * dt * dt; }
      for (let it = 0; it < 14; it++) { s.pts[0].copy(top);
        for (let i = 1; i < N; i++) { const a = s.pts[i - 1], b = s.pts[i]; t2.copy(b).sub(a); const d = t2.length() || 1e-6, k = (d - GAP) / d; if (i === 1) b.addScaledVector(t2, -k); else { a.addScaledVector(t2, k * .5); b.addScaledVector(t2, -k * .5); } }
        for (let i = 2; i < N; i++) { const a = s.pts[i - 2], b = s.pts[i]; t2.copy(b).sub(a); const d = t2.length() || 1e-6, least = GAP * 1.86; if (d < least) { const k = (d - least) / d * .5; if (i > 2) a.addScaledVector(t2, k); b.addScaledVector(t2, -k); } } // vertebrae only bend a little each
        t2.copy(s.pts[1]).sub(top); const c = t2.dot(away); if (c < GAP * .55) s.pts[1].addScaledVector(away, (GAP * .55 - c) * .5); for (const p of s.pts) if (p.y < .020) p.y = .020; }
      for (let i = 1; i < N; i++) e = Math.max(e, s.pts[i].distanceToSquared(s.old[i])); s.energy = e;
    }
  }
  function drawSpine(s) {
    const back = new V3(0, 0, 1).applyQuaternion(s.head.p.q), y = new V3(), z = new V3(), x = new V3(); s.pts.forEach((p, i) => { y.copy(s.pts[Math.max(0, i - 1)]).sub(s.pts[Math.min(s.pts.length - 1, i + 1)]).normalize(); z.copy(back).addScaledVector(y, -back.dot(y)).normalize(); back.copy(z); x.crossVectors(y, z); const size = 1.0 - i * .012; put('vertebra', p, q1.setFromRotationMatrix(m4.makeBasis(x, y, z)), size); });
  }
  const put = (k, pos, q, size) => { const b = B[k], i = n[k]++; if (i < b.I.instanceMatrix.count) b.I.setMatrixAt(i, m4.compose(pos, q, one.setScalar(size))); };

  function runStrand(s, dt) {
    const p = s.pts; if (s.follow) { const S = s.follow.pts, last = S.length - 1; for (let i = 0; i < NODES; i++) { const f = i / 4 * last, k = Math.min(last - 1, Math.floor(f)); p[i].copy(S[k]).lerp(S[k + 1], f - k); t2.set(s.off[0], 0, s.off[1]).applyQuaternion(s.follow.head.p.q); p[i].add(t2); } return; }
    if (s.tip) t1.copy(s.tip.pts.at(-1)); else out(s.a, ...s.la, t1);
    if (s.b) {
      const end = out(s.b, ...s.lb, t2).clone(), L = t1.distanceTo(end); s.len = Math.max(s.len, L); if (L > s.brk || s.j.state === 'gone') { snapStrand(s); return; }
      const slack = Math.sqrt(Math.max(0, s.len * s.len - L * L)) * .45 + L * .03; for (let i = 0; i < NODES; i++) { const f = i / 4, want = one.copy(t1).lerp(end, f); want.y = Math.max(s.r, want.y - slack * 4 * f * (1 - f)); if (i === 0 || i === 4) p[i].copy(want); else { t2.copy(p[i]).sub(s.old[i]).multiplyScalar(.86); s.old[i].copy(p[i]); p[i].add(t2).lerp(want, 1 - Math.exp(-28 * dt)); } } return;
    }
    if (t1.distanceToSquared(p[0]) < 1e-8 && s.energy < 1e-8) { if ((s.still += dt) > .4) return; } else s.still = 0;
    const seg = s.len / 4, damp = Math.exp(-2.2 * dt); for (let i = 1; i < NODES; i++) { t2.copy(p[i]).sub(s.old[i]).clampLength(0, .10).multiplyScalar(p[i].y < s.r + .002 ? .5 : damp); s.old[i].copy(p[i]); p[i].add(t2); p[i].y -= 9.8 * dt * dt; }
    for (let it = 0; it < 5; it++) { p[0].copy(t1); for (let i = 1; i < NODES; i++) { t2.copy(p[i]).sub(p[i - 1]); const d = t2.length() || 1e-6, k = (d - seg) / d; if (i === 1) p[i].addScaledVector(t2, -k); else { p[i - 1].addScaledVector(t2, k * .4); p[i].addScaledVector(t2, -k * .6); } if (p[i].y < s.r) p[i].y = s.r; } }
    s.energy = 0; for (let i = 1; i < NODES; i++) s.energy = Math.max(s.energy, p[i].distanceToSquared(s.old[i]));
  }
  const radius = (s, i) => { // thick where it leaves the flesh, thinned to a thread in the middle the further it is pulled
    if (s.follow) return s.r; if (!s.b) return s.r * [1.25, .85, .62, .5, s.kind === 'thick' || s.kind === 'mid' ? .62 : .1][i]; const thin = Math.min(1, Math.pow(.055 / Math.max(.055, s.len), .75)); return s.r * [1.45, .55 + .45 * thin, thin, .55 + .45 * thin, 1.45][i] * (i === 0 || i === 4 ? 1 : Math.sqrt(thin) * .4 + .6);
  };

  return {
    strands, blood, stains, wounds, spines, clean() { blood.length = stains.length = 0; for (const w of wounds) w.pool = null; },
    event(what, doll, j) {
      if (what === 'skin') { for (let i = 0; i < 3; i++) spill(t1.copy(j.pa).add(t2.set(R1(), R1(), R1()).multiplyScalar(.035)), t2.set(R1() * .4, .2 + R() * .3, R1() * .4), .002 + R() * .003); return; }
      if (what === 'pop') { const a = wound(doll, j, 0), b = wound(doll, j, 1); for (let i = 0; i < 25; i++) { strand(doll, j, a, b, i); strands.at(-1).j = j; } burst(a, 14, 1.3); burst(b, 10, 1.1);
        if (j.no === 0) { startSpine(doll, j, b, a); const s = spines.at(-1); for (const [r, c, off] of [[.0050, COL.cord(), [0, .017]], [.0036, COL.meat(), [.013, .006]], [.0030, COL.sinew(), [-.013, .004]]]) strands.push({ doll, a: b, la: [0, 0, 0], b: null, follow: s, off, kind: 'cord', c, flat: 1, r, pts: s.pts.slice(0, NODES).map(p => p.clone()), old: [], len: 0 }); } return; }
      const pair = wounds.filter(w => w.j === j); if (what === 'stretch') { pair.forEach(w => burst(w, 4, .6)); return; }
      if (what === 'snap') { pair.forEach(w => { burst(w, 26, 2.2); w.bleed = 1; }); const s = spines.find(s => s.j === j); if (s) for (let i = 0; i < 7; i++) { const p = s.pts.at(-1); strands.push({ doll, a: pair[1], la: [0, 0, 0], tip: s, b: null, kind: i ? 'mid' : 'cord', c: i < 2 ? COL.cord() : COL.meat(), flat: 1, r: i ? .0022 + R() * .002 : .0046, pts: Array.from({ length: NODES }, () => p.clone()), old: Array.from({ length: NODES }, () => p.clone().add(t2.set(R1(), 0, R1()).multiplyScalar(.004))), len: .05 + R() * .10, still: 0, energy: 1 }); } }
    },
    update(raw, physics) {
      const dt = Math.min(raw, .025), gone = d => d.gone; for (const L of [strands, wounds, spines]) for (let i = L.length - 1; i >= 0; i--) if (gone(L[i].doll)) L.splice(i, 1);
      for (const k in B) n[k] = 0; for (const s of spines) { runSpine(s, dt); drawSpine(s); }
      for (const w of wounds) {
        out(w, 0, 0, 0, t1); put(w.kind, t1, q1.copy(w.p.q).multiply(w.q), w.size); const wet = w.j.state === 'string' ? 1 : w.bleed = Math.max(0, w.bleed - dt / 16);
        if (wet > 0 && R() < dt * 26 * wet) { out(w, R1() * .03, .012, R1() * .03, t1); spill(t1, t2.copy(w.p.vel).multiplyScalar(.6).add(one.set(R1() * .15, 0, R1() * .15)), .002 + R() * .0035); }
        out(w, 0, .01, 0, t1); if (wet > 0 && t1.y < .16) { if (!w.pool || Math.hypot(w.pool.x - t1.x, w.pool.z - t1.z) > w.pool.size * .8 + .03) w.pool = stain(t1.x, t1.z, .02, 1); w.pool.size = Math.min(.17, w.pool.size + dt * .022 * wet); w.pool.age = 0; } // a pool spreads under a wound on the ground
      }
      for (const s of [...strands]) runStrand(s, dt); for (let i = strands.length - 1; i >= 0; i--) if (strands[i].dead) strands.splice(i, 1); if (strands.length > MAX) strands.splice(0, strands.length - MAX);
      strands.forEach((s, k) => { for (let i = 0; i < NODES; i++) { const p = s.pts[i]; C[i].setXYZW(k, p.x, p.y, p.z, radius(s, i)); } tint.setXYZW(k, ...s.c, s.flat); }); g.instanceCount = strands.length; mesh.visible = twin.visible = strands.length > 0; if (strands.length) for (const a of [...C, tint]) { a.clearUpdateRanges(); a.addUpdateRange(0, strands.length * 4); a.needsUpdate = true; }
      let nd = 0; for (let i = blood.length - 1; i >= 0; i--) { const b = blood[i]; b.age += dt; b.vel.y -= 9.8 * dt; b.pos.addScaledVector(b.vel, dt); if (b.pos.y < .004 || b.age > 4) { if (b.age <= 4) stain(b.pos.x, b.pos.z, b.r * (4 + R() * 5)); blood.splice(i, 1); continue; } const v = b.vel.length(); q1.setFromUnitVectors(UP, t1.copy(b.vel).divideScalar(v || 1)); drops.I.setMatrixAt(nd++, m4.compose(b.pos, q1, one.set(b.r * .8, b.r * (1 + Math.min(2.5, v * .5)), b.r * .8))); }
      drops.I.count = drops.R.count = nd; drops.I.instanceMatrix.needsUpdate = true;
      for (let i = stains.length - 1; i >= 0; i--) { const s = stains[i]; s.age += dt; if (s.age > 34) stains.splice(i, 1); } let ns = 0; for (const s of stains) { splats.I.setMatrixAt(ns, m4.compose(t1.set(s.x, .003 + ns * .000012, s.z), q1.setFromAxisAngle(UP, s.rot), one.setScalar(s.size))); splats.fade.setX(ns++, Math.min(1, (34 - s.age) / 5) * .94); }
      splats.I.count = splats.R.count = ns; splats.I.instanceMatrix.needsUpdate = splats.fade.needsUpdate = true;
      for (const k in B) { B[k].I.count = B[k].R.count = Math.min(n[k], B[k].I.instanceMatrix.count); B[k].I.instanceMatrix.needsUpdate = true; }
    },
  };
}
