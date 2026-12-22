// What a ragdoll looks like where it has been pulled apart: wounds and bone, stretching flesh, a trailing spine, blood.
import * as THREE from 'three';
import { DOLL, JAWC, HINGE, SEAM, place, jawAt, jawSkin } from './doll.js';
import { createOrgans } from './organs.js';
import { createTongues } from './tongue.js';
import { boneMaterial, wetGLSL } from './flesh.js';
const V3 = THREE.Vector3, Q = THREE.Quaternion, UP = new V3(0, 1, 0), R = Math.random, R1 = () => R() * 2 - 1;
const NODES = 5, MAX = 460, BONES = 10, GAP = .038; // spline points per strand; strands; vertebrae and their spacing
// per joint: the bone that shows on each side, its size, and how far it stands out
const BONE = [[null, null], ...[0, 1].flatMap(() => [[['socket', 1.55, -.004], ['ball', 1.45, .006]], [['ball', 1.10, .002], ['shaft', 1.10, .002]], [['shaft', .85, .002], ['ball', .78, .002]]])];
const MAXB = 620, POOLS = 240;

export function createGore(scene, { refl, stencil, batch, flesh, sculpts, U, injury }) {
  const meat = (k, m) => batch(sculpts[k], boneMaterial(flesh, U), m, false, boneMaterial(flesh, U, stencil)), B = { ball: meat('ball', 24), shaft: meat('shaft', 24), socket: meat('socket', 12), vertebra: meat('vertebra', 4 * BONES + 68), gob: meat('gob', 90) }, n = {}; for (const [k, m] of [['upper', 8], ['lower', 8], ['tongue', 8], ['lung', 8], ['heart', 4], ['liver', 4], ['stomach', 4], ['brain', 8]]) { B[k] = meat(k, m); B[k].I.material.side = B[k].R.material.side = THREE.DoubleSide; } const organs = createOrgans(scene, { refl, stencil, flesh }), tongues = createTongues(scene, { refl, stencil, flesh, U }), UPPER = new V3(0, -.045, -.045), TEETH = [new V3(0, -.058, -.044), new V3(0, -.0890, -.037)];
  const dropMat = extra => new THREE.ShaderMaterial({ ...extra, vertexShader: 'varying vec3 vN, vV; void main(){ vec4 e=modelViewMatrix*instanceMatrix*vec4(position,1.); vV=-e.xyz; mat3 I=mat3(instanceMatrix); vN=mat3(modelViewMatrix)*(I*(normal/vec3(dot(I[0],I[0]),dot(I[1],I[1]),dot(I[2],I[2])))); gl_Position=projectionMatrix*e; }', fragmentShader: `varying vec3 vN, vV; ${wetGLSL} void main(){ vec3 v=normalize(vV), n=normalize(vN); n=normalize(n+v*max(0.,.15-dot(n,v))); gl_FragColor=vec4(wet(vec3(.21,.003,.005), n, v, .5, 1.),1.);\n#include <colorspace_fragment>\n}` });
  const drops = batch(new THREE.SphereGeometry(1, 6, 5), dropMat(), MAXB, false, dropMat(stencil));
  // four splat shapes; the blur gives each a rounded edge that catches the light like real liquid
  const splatTex = (() => { const c = document.createElement('canvas'), o = document.createElement('canvas'); c.width = c.height = o.width = o.height = 512; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 512, 512); g.fillStyle = '#fff'; const blob = (x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
    for (let q = 0; q < 4; q++) { const X = 128 + q % 2 * 256, Y = 128 + (q >> 1) * 256, turn = R() * 6; for (let i = 0; i < 13; i++) { const a = i * .483 + R() * .35; blob(X + Math.cos(a) * 34, Y + Math.sin(a) * 34, 22 + R() * 20); } for (let i = 0; i < 11 + q * 4; i++) { const a = q > 1 ? turn + R1() * .8 : R() * 6.28, l = 52 + R() * 50, w = 3 + R() * 5; for (let k = 0; k < 12; k++) blob(X + Math.cos(a) * l * k / 11, Y + Math.sin(a) * l * k / 11, w * (1 - k / 15)); if (R() < .6) blob(X + Math.cos(a) * (l + 7), Y + Math.sin(a) * (l + 7), 2 + R() * 3.5); } for (let i = 0; i < 26; i++) { const a = R() * 6.28, d = 60 + R() * 54; blob(X + Math.cos(a) * d, Y + Math.sin(a) * d, 1 + R() * 2.8); } }
    const x = o.getContext('2d'); x.filter = 'blur(3px)'; x.drawImage(c, 0, 0); const t = new THREE.CanvasTexture(o); t.anisotropy = 4; return t; })();
  const splatMat = extra => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2, uniforms: { map: { value: splatTex }, uNoise: U.uNoise }, ...extra, vertexShader: 'attribute float aFade; varying float vF; varying vec2 vUv, vW; varying vec3 vN, vV; void main(){ float q=floor(aFade); vF=fract(aFade); vUv=(uv+vec2(mod(q,2.),floor(q/2.)))*.5; vec4 w=instanceMatrix*vec4(position,1.); vW=w.xz; vec4 e=modelViewMatrix*w; vV=-e.xyz; vN=mat3(modelViewMatrix)*vec3(0.,1.,0.); gl_Position=projectionMatrix*e; }', fragmentShader: `uniform sampler2D map, uNoise; varying float vF; varying vec2 vUv, vW; varying vec3 vN, vV; ${wetGLSL}
    void main(){ float h=texture2D(map,vUv).r, a=smoothstep(.32,.46,h); if(a<.02) discard; float lumps=texture2D(uNoise,vW*2.1).r, rim=1.-smoothstep(.40,.95,h); vec3 v=normalize(vV), n=normalize(vN); if(dot(n,v)<0.) n=-n; vec2 dv=vec2(dFdx(h),dFdy(h)); n=normalize(n-vec3(dv*1.6,0.)*rim+(lumps-.5)*.05);
      vec3 c=mix(vec3(.105,.0015,.003), vec3(.25,.006,.008), rim*.8+(lumps-.5)*.4); gl_FragColor=vec4(wet(c,n,v,.38,1.), a*min(1.,vF*1.06)*.97);
      #include <colorspace_fragment>
    }` });
  const splats = batch(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), splatMat(), POOLS, true, splatMat(stencil)); splats.I.renderOrder = .5; splats.R.renderOrder = 12.05;

  /* strands: every one is a five-point spline the graphics card turns into a wet tube */
  const g = new THREE.InstancedBufferGeometry(), RING = 13, SIDES = 6, ta = [], ix = []; for (let i = 0; i <= RING; i++) for (let k = 0; k <= SIDES; k++) ta.push(i / RING, k / SIDES * Math.PI * 2, 0); for (let i = 0; i < RING; i++) for (let k = 0; k < SIDES; k++) { const a = i * (SIDES + 1) + k, b = a + SIDES + 1; ix.push(a, a + 1, b, b, a + 1, b + 1); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(ta, 3)); g.setIndex(ix); const C = Array.from({ length: NODES }, (_, i) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('c' + i, a); return a; }), tint = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('tint', tint); g.instanceCount = 0;
  const strandMat = () => new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { uFibre: flesh.tex.uFibre, uFibreN: flesh.tex.uFibreN }, vertexShader: `
    attribute vec4 c0,c1,c2,c3,c4,tint; varying vec3 vN,vV,vC; varying vec3 vU;
    vec4 at(int i){ return i<=0?c0:i==1?c1:i==2?c2:i==3?c3:c4; }
    vec4 curve(float t){ float s=clamp(t,0.,.9999)*4.; int i=int(s); float f=s-float(i); vec4 a=i==0?2.*c0-c1:at(i-1), b=at(i), c=at(i+1), d=i==3?2.*c4-c3:at(i+2); return .5*((2.*b)+(c-a)*f+(2.*a-5.*b+4.*c-d)*f*f+(3.*b-a-3.*c+d)*f*f*f); }
    void main(){ float t=position.x, a=position.y; vec4 p=curve(t); vec3 T=curve(min(1.,t+.02)).xyz-curve(max(0.,t-.02)).xyz; T=normalize(T+vec3(1e-6,0.,0.)); vec3 X=normalize(cross(T,vec3(.31,.17,.93))), Y=cross(T,X);
      float seed=tint.x*91.+tint.y*57., r=max(0.,mix(p.w,min(at(int(t*4.)).w,at(int(t*4.)+1).w),.0))*(1.+.22*sin(t*23.+seed)+.16*sin(t*41.+a*2.+seed)), flatness=min(tint.w,1.), pipe=step(1.5,tint.w); r*=mix(1.,(1.+.09*sin(t*70.))/(1.+.22*sin(t*23.+seed)+.16*sin(t*41.+a*2.+seed)),pipe); vec3 o=X*cos(a)+Y*sin(a)*flatness; vN=normalMatrix*normalize(X*cos(a)*flatness+Y*sin(a));
      vec4 e=viewMatrix*modelMatrix*vec4(p.xyz+o*r,1.); vV=-e.xyz; vC=tint.rgb; vU=vec3(t,a,seed+pipe*1000.); gl_Position=projectionMatrix*e; }`, fragmentShader: `
    varying vec3 vN,vV,vC; varying vec3 vU; uniform sampler2D uFibre,uFibreN; ${wetGLSL} void main(){ vec3 n=normalize(vN), v=normalize(vV); if(dot(n,v)<0.) n=-n; float pipe=step(900.,vU.z), sd=vU.z-pipe*1000.; vec2 q=vec2(vU.y*.0796*2.+sd*.13, vU.x*.55+sd*.31); vec3 m=texture2D(uFibreN,q).rgb, f=texture2D(uFibre,q).rgb;
      vec3 c=mix(mix(vec3(.30,.016,.016),f,.55)*vec3(.80,.50,.48)+vC*.12, vC*(.45+.95*f.r), clamp(max(vC.g,vC.b)*3.2-.25,0.,.85)); c=mix(c,vC*(.55+.45*sin(vU.x*70.+1.2))*(.6+f.r),pipe*.8); c=mix(c,vec3(.15,.003,.005),smoothstep(.55,.85,1.-m.b)*.55); if(!gl_FrontFacing) c*=.45;
      n=bump(n,vV,q,(m.rg-.5)*2.,.8); gl_FragColor=vec4(wet(c,n,v,1.,1.),1.);
      #include <colorspace_fragment>
    }` });
  const mesh = new THREE.Mesh(g, strandMat()), twin = new THREE.Mesh(g, Object.assign(strandMat(), stencil)); mesh.frustumCulled = twin.frustumCulled = false; twin.renderOrder = 12; scene.add(mesh); refl.add(twin);

  let turn = 0; const strands = [], blood = [], stains = [], wounds = [], spines = []; const m4 = new THREE.Matrix4(), t1 = new V3(), t2 = new V3(), q1 = new Q(), q2 = new Q(), one = new V3();
  const COL = { meat: () => [.24 + R() * .16, .012, .014], sinew: () => [.50 + R() * .16, .24 + R() * .12, .17], fat: () => [.56, .29, .08], cord: () => [.66, .50, .34], vein: () => [.13, .02, .06], artery: () => [.42, .07, .07], pipe: () => [.52, .27, .23] };
  // a wound rides on its part. `frame` turns wound space (+Y out of the body) into part space
  function wound(doll, j, side) {
    const p = side ? j.b : j.a, d = DOLL.parts[p.no], M = flesh.joints[j.no], inv = d.r0.clone().invert(), n = t1.set(...M.n).multiplyScalar(side ? -1 : 1).clone(), R0 = M.size[side], place = x => new V3(...x).sub(d.c).applyQuaternion(inv), q = inv.clone().multiply(new Q().setFromUnitVectors(UP, n));
    const w = { doll, j, p, side, R: R0, size: R0 / .046, q, pos: place(M.mid[side]), bone: BONE[j.no][side], bleed: 1, pool: null, age: 0 };
    if (w.bone) { const along = j.no % 3 === 1 ? new V3((j.no < 4 ? 1 : -1) * .6816, -.7317, 0).multiplyScalar(side ? -1 : 1).addScaledVector(n, 1).normalize() : n; w.bq = inv.clone().multiply(new Q().setFromUnitVectors(UP, side ? along : n)); w.bpos = w.pos.clone().add(n.clone().applyQuaternion(inv).multiplyScalar(w.bone[2])); }
    if (!j.no) w.spine = place([0, -.100, .052]); wounds.push(w); return w;
  }
  // small wounds of their own: an eye socket, the back of an eye, the hole a snapped bone stands in
  const nick = (doll, j, p, side, pos, dir, R0, more) => { const w = { doll, j, p, side, R: R0, size: R0 / .046, q: new Q().setFromUnitVectors(UP, dir), pos, bone: null, bleed: 1, pool: null, age: 0, ...more }; if (w.bone) { w.bq ??= w.q; w.bpos ??= pos; } wounds.push(w); return w; };
  const root = (w, to) => to.copy(w.spine).applyQuaternion(w.p.q).add(w.p.pos);
  const out = (w, x, y, z, to) => to.set(x, y, z).multiplyScalar(w.size).applyQuaternion(w.q).add(w.pos).applyQuaternion(w.p.q).add(w.p.pos);
  const spill = (at, vel, r, doll) => { if (blood.length < MAXB) blood.push({ pos: at.clone(), vel: vel.clone(), r, age: 0, doll }); };
  const burst = (w, count, speed) => { for (let i = 0; i < count; i++) { out(w, R1() * .03, .01, R1() * .03, t1); t2.set(R1() * .7, .5 + R(), R1() * .7).applyQuaternion(w.q).applyQuaternion(w.p.q).multiplyScalar(speed * (.3 + R())); const you = i % 4 === 0 && injury.towards(t1); spill(t1, you || t2, .0014 + R() * R() * .0055 + (you ? .0012 : 0), w.doll); } };
  const gibs = [], fling = (w, count) => { for (let i = 0; i < count; i++) { if (gibs.length >= 90) gibs.shift(); out(w, R1() * .03, .012, R1() * .03, t1); t2.set(R1() * .8, .5 + R(), R1() * .8).applyQuaternion(w.q).applyQuaternion(w.p.q).multiplyScalar(.7 + R() * 1.8); gibs.push({ doll: w.doll, pos: t1.clone(), vel: t2.clone(), q: new Q().random(), spin: new V3(R1(), R1(), R1()).multiplyScalar(14), size: .28 + R() * R() * 1.0, age: 0, down: false }); } };
  const stain = (x, z, size, grow = 0) => { if (stains.length >= POOLS) stains.splice(Math.max(0, stains.findIndex(s => !s.keep)), 1); const s = { x, z, rot: R() * 6.28, size, grow, age: 0, keep: grow, shape: Math.floor(R() * 4) }; stains.push(s); return s; };

  function strand(doll, j, a, b, i, count) {
    const kind = i < 5 ? 'thick' : i < 15 ? 'mid' : i < 27 ? 'thin' : 'skin', ang = i * 2.4 + R() * .5, rad = kind === 'skin' ? .042 : .038 * Math.sqrt(R()), at = (k) => [Math.cos(ang + k) * rad, kind === 'skin' ? -.008 : -.004 + R() * .006, Math.sin(ang + k) * rad];
    const mirror = at(0); mirror[0] *= 1; const fur = kind === 'skin' && new THREE.Color(doll.fur ?? '#a63'), c = kind === 'skin' ? [fur.r * .30 + .10, fur.g * .16, fur.b * .16] : kind === 'thin' ? COL[['sinew', 'sinew', 'fat', 'vein', 'artery', 'meat'][Math.floor(R() * 6)]]() : R() < .85 ? COL.meat() : COL.sinew();
    if (strands.length >= MAX - 30) strands.splice(strands.findIndex(s => !s.b), 1);
    // the far end sits where the near end's fibre meets it, seen from the other wound
    const from = out(a, ...mirror, new V3()), lb = from.clone().sub(b.p.pos).applyQuaternion(q1.copy(b.p.q).invert()).sub(b.pos).applyQuaternion(q2.copy(b.q).invert()).divideScalar(b.size); lb.y = mirror[1]; const h = Math.hypot(lb.x, lb.z); if (h > .036) { lb.x *= .036 / h; lb.z *= .036 / h; }
    strands.push({ doll, j, a, b, la: mirror, lb: lb.toArray(), kind, c, flat: kind === 'skin' ? .22 : kind === 'mid' ? .7 : 1, r: { thick: .0068 + R() * .002, mid: .0034 + R() * .0026, thin: .0014 + R() * .0014, skin: .0085 }[kind] * (.45 + a.R * 9), brk: j.snap * (kind === 'thick' ? .80 + R() * .19 : kind === 'skin' ? .12 + R() * .35 : .22 + R() * .74), pts: Array.from({ length: NODES }, () => from.clone()), old: Array.from({ length: NODES }, () => from.clone()), len: .01, still: 0 });
  }
  const snapStrand = s => { // each half springs back and hangs
    const L = s.pts[0].distanceTo(s.pts[4]), cut = .35 + R() * .3; for (const [w, l, k0, k1, f] of [[s.a, s.la, 0, 1, cut], [s.b, s.lb, 4, -1, 1 - cut]]) { if (w.small && R() < (w.side ? .82 : .62)) continue; // most of a cheek's fibres shrink back out of sight
      
      const base = s.pts[k0], tip = s.pts[4 - k0], pts = Array.from({ length: NODES }, (_, i) => base.clone().lerp(tip, f * i / 4)), len = Math.min(s.kind === 'skin' ? .05 : .17, .030 + L * f * (.35 + R() * .45)), rec = base.clone().sub(tip).setLength(.012), fine = w.small ? .55 + R() * .3 : 1;
      strands.push({ ...s, a: w, la: l, b: null, pts, old: pts.map((p, i) => p.clone().addScaledVector(rec, -i / 4)), len: w.small ? .018 + R() * R() * .085 : len, still: 0, r: s.r * .85 * fine, dead: false }); if (R() < .6) spill(tip.clone().lerp(base, 1 - f), t2.set(R1(), R(), R1()).multiplyScalar(.5), .003); }
    s.dead = true;
  };
  // the spine: hangs from the head, slides up out of the body as the neck stretches
  function startSpine(doll, j, head, body) { const pts = Array.from({ length: BONES }, () => root(head, new V3())); spines.push({ doll, j, head, body, pts, old: pts.map(p => p.clone()), roll: new V3(), still: 0, tail: false }); }
  function runSpine(s, dt, first) {
    const top = root(s.head, t1).clone(), away = new V3(0, 1, 0).applyQuaternion(s.head.q).applyQuaternion(s.head.p.q), N = s.pts.length;
    if (s.j.state === 'string') { // on the way out: straight between the two wounds, the rest still inside the body
      const hole = root(s.body, new V3()), down = new V3(0, -1, 0).applyQuaternion(s.body.q).applyQuaternion(s.body.p.q), dir = hole.clone().sub(top), L = dir.length(); dir.divideScalar(L || 1);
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
    const back = new V3(0, 0, 1).applyQuaternion(s.head.p.q), y = new V3(), z = new V3(), x = new V3(); s.pts.forEach((p, i) => { y.copy(s.pts[Math.max(0, i - 1)]).sub(s.pts[Math.min(s.pts.length - 1, i + 1)]).normalize(); z.copy(back).addScaledVector(y, -back.dot(y)).normalize(); back.copy(z); x.crossVectors(y, z); const size = 1.12 - i * .014; put('vertebra', p, q1.setFromRotationMatrix(m4.makeBasis(x, y, z)), size); });
  }
  const put = (k, pos, q, size, flip = false) => { const b = B[k], i = n[k]++; if (i < b.I.instanceMatrix.count) { one.setScalar(size); if (flip) one.x = -size; b.I.setMatrixAt(i, m4.compose(pos, q, one)); } };
  // teeth, gums, tongue and jawbone, a half at a time
  function mouth(doll) { const loose = doll.jaw.state !== 'in'; if (!loose && !doll.twin?.[1]) return; for (const s of [1, -1]) { place(doll, TEETH[0], s, t1, q1); put('upper', t1, q1, .97, s < 0); if (loose) { jawAt(doll, t1, q1); t1.add(t2.copy(TEETH[1]).sub(HINGE).applyQuaternion(q1)); } else place(doll, TEETH[1], s, t1, q1); put('lower', t1, q1, .94, s < 0); if (!loose) put('tongue', t1, q1, .94, s < 0); } }

  function runStrand(s, dt) {
    const p = s.pts; if (s.follow) { const S = s.follow.pts, last = S.length - 1; for (let i = 0; i < NODES; i++) { const f = i / 4 * last, k = Math.min(last - 1, Math.floor(f)); p[i].copy(S[k]).lerp(S[k + 1], f - k); t2.set(s.off[0], 0, s.off[1]).applyQuaternion(s.follow.head.p.q); p[i].add(t2); } return; }
    if (s.tip) t1.copy(s.tip.pts.at(-1)); else out(s.a, ...s.la, t1);
    if (s.b) {
      const end = out(s.b, ...s.lb, t2).clone(), L = t1.distanceTo(end); s.len = Math.max(s.len, L); if (!s.nerve && (L > s.brk || s.j.state === 'gone')) { snapStrand(s); return; }
      const slack = Math.sqrt(Math.max(0, s.len * s.len - L * L)) * .45 + L * .03; for (let i = 0; i < NODES; i++) { const f = i / 4, want = one.copy(t1).lerp(end, f); want.y = Math.max(s.r, want.y - slack * 4 * f * (1 - f)); if (i === 0 || i === 4) p[i].copy(want); else { t2.copy(p[i]).sub(s.old[i]).multiplyScalar(.86); s.old[i].copy(p[i]); p[i].add(t2).lerp(want, 1 - Math.exp(-28 * dt)); } } return;
    }
    if (t1.distanceToSquared(p[0]) < 1e-8 && s.energy < 1e-8) { if ((s.still += dt) > .4) return; } else s.still = 0;
    const seg = s.len / 4, damp = Math.exp(-2.2 * dt); for (let i = 1; i < NODES; i++) { t2.copy(p[i]).sub(s.old[i]).clampLength(0, .10).multiplyScalar(p[i].y < s.r + .002 ? .5 : damp); s.old[i].copy(p[i]); p[i].add(t2); p[i].y -= 9.8 * dt * dt; }
    for (let it = 0; it < 5; it++) { p[0].copy(t1); for (let i = 1; i < NODES; i++) { t2.copy(p[i]).sub(p[i - 1]); const d = t2.length() || 1e-6, k = (d - seg) / d; if (i === 1) p[i].addScaledVector(t2, -k); else { p[i - 1].addScaledVector(t2, k * .4); p[i].addScaledVector(t2, -k * .6); } if (p[i].y < s.r) p[i].y = s.r; } }
    s.energy = 0; for (let i = 1; i < NODES; i++) s.energy = Math.max(s.energy, p[i].distanceToSquared(s.old[i]));
  }
  const radius = (s, i) => { // thick where it leaves the flesh, thinned to a thread in the middle the further it is pulled
    if (s.follow) return s.r; if (!s.b) return s.r * (s.kind === 'tube' ? [1.15, 1, .95, .9, s.flat > 1.5 ? 1 : .55] : [1.5, .85, .66, .5, .12])[i]; const thin = Math.min(1, Math.pow(.055 / Math.max(.055, s.len), .75)); return s.r * [1.45, .55 + .45 * thin, thin, .55 + .45 * thin, 1.45][i] * (i === 0 || i === 4 ? 1 : Math.sqrt(thin) * .4 + .6);
  };

  // what was running through the limb: arteries, veins and nerves of all lengths, and in the neck the windpipe and gullet
  const dangle = (w, c, r, len, flat = 1, at) => { const a = R() * 6.28, d = .012 + R() * .018, la = at ?? [Math.cos(a) * d, .004, Math.sin(a) * d], p = out(w, ...la, new V3()), tip = out(w, la[0] * 1.2, la[1] + len / w.size, la[2] * 1.2, new V3()), pts = Array.from({ length: NODES }, (_, i) => p.clone().lerp(tip, i / 4)); strands.push({ doll: w.doll, j: w.j, a: w, la, b: null, kind: 'tube', c, flat, r, pts, old: pts.map(x => x.clone()), len, still: 0, energy: 1 }); };
  const vessels = w => { const k = .5 + w.R * 6; for (let i = 0; i < 2; i++) dangle(w, COL.artery(), .0042 * k, .05 + R() * .07); dangle(w, COL.vein(), .0046 * k, .06 + R() * .09); for (let i = 0; i < 2; i++) dangle(w, COL.cord(), .0024 * k, .08 + R() * .10); for (let i = 0; i < 4; i++) dangle(w, COL.meat(), (.004 + R() * .005) * k, .04 + R() * .08);
    if (!w.j.no) { dangle(w, COL.pipe(), .0125, w.side ? .10 : .045, 2, [0, .002, -.021 * (w.side ? 1 : 1)]); dangle(w, COL.meat(), .0095, w.side ? .13 : .04, 1, [.010, .002, -.010]); } };
  // as the body opens, flesh strings itself across the gap at every height, front and back
  const FRONT = [[-.612, .06], [-.58, -.02], [-.52, -.060], [-.42, -.070], [-.30, -.058], [-.22, -.035], [-.165, -.022], [-.14, -.024], [-.10, -.066], [0, -.070], [.08, -.050], [.125, .005], [.14, .04]], BACK = [[-.612, .07], [-.58, .13], [-.50, .175], [-.38, .188], [-.26, .180], [-.16, .163], [-.08, .147], [.02, .150], [.08, .130], [.125, .08], [.14, .05]], zAt = (L, y) => { let i = 0; while (i + 2 < L.length && L[i + 1][0] < y) i++; const [a, b] = [L[i], L[i + 1]], f = Math.min(1, Math.max(0, (y - a[0]) / (b[0] - a[0]))); return a[1] + (b[1] - a[1]) * f; };
  function zipWounds(doll, j, from, to) {
    j.woundTo = to; for (let y = Math.max(-.60, Math.ceil(from / .042) * .042); y < to; y += .042) { const no = y > -.135 && doll.twin[1] ? 1 : 0, c = DOLL.parts[no].c; for (const [L, o] of [[FRONT, .017], [BACK, -.017]]) { const z = zAt(L, y) + o, W = [1, -1].map(s => nick(doll, j, s > 0 ? doll.parts[no] : doll.twin[no], s > 0 ? 0 : 1, new V3(s * .003, y + R1() * .017, z).sub(c), new V3(-s, 0, 0), .021, { jet: 0, bleed: .16 })); for (const i of [0, 7, 11, 16, 21, 24]) if (i < 20 || R() < .7) strand(doll, j, W[0], W[1], i); if (o < 0 && (Math.abs(y + .27) < .022 || Math.abs(y + .15) < .022)) { W[0].main = 1; W[1].main = .8; } } }
  }
  // the jaw's edge where the tear has just got to: flesh strung between the face and the jaw
  const seamAt = s => { let i = 0; while (i + 2 < SEAM.length && SEAM[i + 1][0] < s) i++; const a = SEAM[i], b = SEAM[i + 1], f = Math.min(1, Math.max(0, (s - a[0]) / (b[0] - a[0]))); return [1, 2, 3].map(k => a[k] + (b[k] - a[k]) * f); };
  function cheek(doll, j, s) { const sk = jawSkin(j); for (const d of [1, -1]) { const g = s + j.way * .012 * d; if (g > .104 || g < -.070) continue; const [x, y, z] = seamAt(g), low = g > .013, n = low ? new V3(-d * .2, -.55, -.8).normalize() : new V3(-d * .35, -1, 0).normalize(), P = new V3(d * Math.max(.004, x - .013), y + (low ? .006 : 0), z + (low ? .008 : 0)), a = nick(doll, j, j.a, 0, P.clone().sub(DOLL.parts[1].c), n, .020, { jet: 0, bleed: .10, small: true }), b = nick(doll, j, sk, 1, P.clone().sub(JAWC), n.clone().negate(), .020, { jet: 0, bleed: .06, small: true });
      for (const i of [1, 6, 9, 13, 16, 19, 22, 25]) { if (i > 12 && R() < .25) continue; strand(doll, j, a, b, i); strands.at(-1).brk = .022 + R() * R() * .075; } burst(a, 5, .9); } }
  return {
    onWet: null, // (what, position, strength): spurts and splats, for the sound
    organs, gibs, strands, blood, stains, wounds, spines, clean() { blood.length = stains.length = gibs.length = 0; for (const w of wounds) w.pool = null; injury.clean(); }, spill,
    event(what, doll, j) {
      if (what === 'skin') { for (let i = 0; i < 9; i++) spill(t1.copy(j.pa).add(t2.set(R1(), R1(), R1()).multiplyScalar(.035)), t2.set(R1() * .7, .3 + R() * .7, R1() * .7), .002 + R() * .004); return; }
      if (what === 'pop') { const a = wound(doll, j, 0), b = wound(doll, j, 1); for (let i = 0; i < 31; i++) { strand(doll, j, a, b, i); strands.at(-1).j = j; } burst(a, 45, 1.7); burst(b, 30, 1.4); fling(a, 3);
        if (j.no === 0) { startSpine(doll, j, b, a); const s = spines.at(-1); for (const [r, c, off] of [[.0050, COL.cord(), [0, .017]], [.0036, COL.meat(), [.013, .006]], [.0030, COL.sinew(), [-.013, .004]]]) strands.push({ doll, a: b, la: [0, 0, 0], b: null, follow: s, off, kind: 'cord', c, flat: 1, r, pts: s.pts.slice(0, NODES).map(p => p.clone()), old: [], len: 0 }); } return; }
      if (what === 'break') { // the jagged end of the upper half stands out through the skin
        const o = j.out, tilt = o.clone().multiplyScalar(.86).add(t2.set(0, .52, 0)).normalize(), w = nick(doll, j, j.a, 0, o.clone().multiplyScalar(.043).add(t2.set(0, .010, 0)), o, .028, { bone: ['shaft', 1.38], bq: new Q().setFromUnitVectors(UP, tilt), bpos: o.clone().multiplyScalar(.030) }); injury.hole(j); burst(w, 60, 2.2); fling(w, 4);
        for (let i = 0; i < 7; i++) { const a = i / 7 * 6.28; dangle(w, i % 3 ? COL.meat() : i ? COL.sinew() : COL.fat(), .0022 + R() * .0022, .016 + R() * .030, 1, [Math.cos(a) * .022, 0, Math.sin(a) * .026]); } return; }
      if (what === 'eyepop') { // out it comes, trailing its nerve
        injury.socket(j); const s = nick(doll, j, j.a, 0, j.at[0].clone().add(t2.set(0, 0, .012)), new V3(0, 0, -1), .019, { jet: .45 }), e = nick(doll, j, j.b, 1, new V3(0, 0, .030), new V3(0, 0, 1), .015, { jet: 0, bleed: .4 }); for (const i of [0, 1, 6, 7, 8, 9, 10, 16, 17, 18, 19, 20]) { strand(doll, j, s, e, i); strands.at(-1).j = j; }
        const p = out(s, 0, 0, 0, new V3()); strands.push({ doll, j, a: e, b: s, la: [0, 0, 0], lb: [0, 0, 0], kind: 'cord', nerve: true, c: COL.cord(), flat: 1, r: .0050, brk: 9, pts: Array.from({ length: NODES }, () => p.clone()), old: Array.from({ length: NODES }, () => p.clone()), len: .02, still: 0 }); burst(s, 26, 1.5); return; }
      if (what === 'eyesnap') { const s = strands.find(s => s.nerve && s.j === j), [k, e] = wounds.filter(w => w.j === j); if (s) { Object.assign(s, { b: null, nerve: false, kind: 'cord', len: .085, energy: 1 }); s.old = s.pts.map(p => p.clone()); } dangle(e, COL.artery(), .0024, .05); dangle(e, COL.meat(), .0034, .035); for (let i = 0; i < 4; i++) dangle(k, i % 2 ? COL.meat() : COL.cord(), .0020 + R() * .0012, .025 + R() * .035); burst(k, 34, 1.7); return; }
      if (what === 'eyestretch') { burst(wounds.find(w => w.j === j), 4, .7); return; }
      if (what === 'jawbreak') { injury.jaw(j); const w = nick(doll, j, j.a, 0, new V3(0, -.070, -.075).sub(DOLL.parts[1].c), new V3(0, -.5, -1).normalize(), .026, { jet: .25, bleed: .7 }); burst(w, 30, 1.6); fling(w, 2); for (let i = 0; i < 6; i++) { w.pos.x = (i - 2.5) * .016; if (i % 2) dangle(w, COL.meat(), .0022, .02 + R() * .02); } w.pos.x = 0; return; }
      if (what === 'jawrip') { cheek(doll, j, j.front); if (R() < .3) fling(wounds.at(-2), 1); return; }
      if (what === 'jawhinge') { const d = j.hinge === 1 ? j.way : -j.way, w = nick(doll, j, j.a, 0, new V3(d * .056, -.058, .004).sub(DOLL.parts[1].c), new V3(d * .25, -1, -.2).normalize(), .028, { jet: .35, bleed: .6, bone: ['gob', 1.5] }); nick(doll, j, jawSkin(j), 1, new V3(d * .050, -.080, .004).sub(JAWC), new V3(0, 1, 0), .022, { jet: 0, bleed: .1, bone: ['gob', 1.15] }); burst(w, 26, 1.6); fling(w, 2); dangle(w, COL.sinew(), .0034, .035 + R() * .02); dangle(w, COL.meat(), .0044, .03 + R() * .03); return; }
      if (what === 'jawstretch') { const w = wounds.find(w => w.j === j); if (w) burst(w, 7, .8); return; }
      if (what === 'jawpop') { const c = DOLL.parts[1].c; for (const w of wounds) if (w.p === j.skin) w.p = j.b; // what hung on the loose jaw now hangs on the torn one
        for (const s of [1, -1]) { const a = nick(doll, j, j.a, 0, new V3(s * .050, -.066, .000).sub(c), new V3(0, -1, 0), .030, { jet: s > 0 ? .5 : 0 }), b = nick(doll, j, j.b, 1, new V3(s * .050, -.072, -.004).sub(JAWC), new V3(0, 1, 0), .026, { jet: 0, bleed: .5 }); for (const i of [0, 1, 2, 5, 6, 7, 8, 9, 16, 17, 18, 19, 27]) strand(doll, j, a, b, i); burst(a, 24, 1.6); } fling(wounds.at(-1), 2); return; }
      if (what === 'jawsnap') { for (const w of wounds.filter(w => w.j === j && !w.small)) { burst(w, 22, 1.7); if (w.p === j.a) { dangle(w, COL.meat(), .0042, .05 + R() * .04); dangle(w, COL.artery(), .0026, .06 + R() * .04); dangle(w, COL.sinew(), .0026, .04); } else dangle(w, COL.meat(), .0036, .035); } return; }
      if (what === 'open') { for (const w of wounds) if (w.doll === doll && !w.side && w.pos.x < 0 && doll.twin[w.p.no] && w.p === doll.parts[w.p.no]) w.p = doll.twin[w.p.no]; // older wounds go with their own half
        organs.open(doll); zipWounds(doll, j, -.70, j.front); burst(wounds.at(-1), 40, 1.6); burst(wounds.at(-2), 40, 1.6); return; }
      if (what === 'zip') { const from = j.woundTo; if (j.front - from > .035) zipWounds(doll, j, from, j.front); const w = wounds.filter(w => w.j === j).slice(-4); w.forEach(x => burst(x, 5, 1.3)); if (R() < .5 && w[0]) fling(w[0], 1); const g = organs.drip(doll); if (g) for (let i = 0; i < 5; i++) spill(g, t2.set(R1() * .3, 0, R1() * .3), .002 + R() * .003, doll); return; }
      if (what === 'halved') { for (const w of wounds.filter(w => w.j === j)) { w.bleed = .55; burst(w, 9, 2.1); if (R() < .4) fling(w, 1); } for (const w of wounds.filter(w => w.j === j && w.main)) { w.age = 0; w.jet = w.main; dangle(w, COL.artery(), .0042, .06 + R() * .05); dangle(w, COL.vein(), .0040, .05 + R() * .05); } return; }
      const pair = wounds.filter(w => w.j === j); if (what === 'stretch') { pair.forEach(w => burst(w, 9, .9)); if (R() < .35) fling(pair[0], 1); return; }
      if (what === 'snap') { pair.forEach(w => { burst(w, 70, 2.6); fling(w, w.side ? 4 : 7); w.bleed = 1; w.age = 0; vessels(w); }); const s = spines.find(s => s.j === j); if (s) for (let i = 0; i < 7; i++) { const p = s.pts.at(-1); strands.push({ doll, a: pair[1], la: [0, 0, 0], tip: s, b: null, kind: i ? 'mid' : 'cord', c: i < 2 ? COL.cord() : COL.meat(), flat: 1, r: i ? .0022 + R() * .002 : .0046, pts: Array.from({ length: NODES }, () => p.clone()), old: Array.from({ length: NODES }, () => p.clone().add(t2.set(R1(), 0, R1()).multiplyScalar(.004))), len: .05 + R() * .10, still: 0, energy: 1 }); } }
    },
    update(raw, physics) {
      const dt = Math.min(raw, .025), gone = d => d.gone; for (const L of [strands, wounds, spines, gibs]) for (let i = L.length - 1; i >= 0; i--) if (gone(L[i].doll)) L.splice(i, 1);
      for (const k in B) n[k] = 0; for (const p of physics.props) if (p.doll?.parts[0] === p) { mouth(p.doll); if (p.doll.jaw.state === 'broken') jawSkin(p.doll.jaw); } tongues.update(dt, physics); organs.update(dt, put); for (const s of spines) { runSpine(s, dt); drawSpine(s); }
      for (const w of wounds) {
        if (w.bone) put(w.bone[0], t1.copy(w.bpos).applyQuaternion(w.p.q).add(w.p.pos), q1.copy(w.p.q).multiply(w.bq), w.bone[1]); const wet = w.j.state === 'string' && !w.small ? 1 : w.bleed = Math.max(0, w.bleed - dt / 26); w.age += dt;
        // the heart's last beats: jets that weaken and slow down
        const beat = Math.pow(Math.max(0, Math.sin(w.age * (8 - Math.min(4, w.age * .4)))), 2.5) * Math.max(0, 1 - w.age / 11) * (w.side ? .45 : 1) * (w.j.state === 'gone' ? 1 : w.j.state === 'broken' ? .7 : .35) * (w.jet ?? 1); w.aim ??= [R1() * .35, R1() * .35]; if (beat < .1) w.up = false; else if (beat > .25 && !w.up && !w.side && (w.j.state === 'gone' || w.j.state === 'broken')) { w.up = true; this.onWet?.('spurt', w.p.pos, Math.max(.35, 1 - w.age / 13)); } if (beat > .05) for (let i = 0; i < 3; i++) { out(w, .017, .010, .012, t1); t2.set(w.aim[0] + R1() * .07, 1, w.aim[1] + R1() * .07).applyQuaternion(w.q).applyQuaternion(w.p.q).multiplyScalar((.5 + 2.1 * beat) * (.92 + R() * .16)); t1.addScaledVector(t2, -dt * i / 3); spill(t1, t2.addScaledVector(w.p.vel, .7), .0018 + R() * .0026 * beat, w.doll); }
        if (wet > 0 && R() < dt * 48 * wet) { out(w, R1() * .03, .012, R1() * .03, t1); spill(t1, t2.copy(w.p.vel).multiplyScalar(.6).add(one.set(R1() * .15, 0, R1() * .15)), .002 + R() * .0035); }
        out(w, 0, .01, 0, t1); if (wet > 0 && t1.y < .16) { if (!w.pool || Math.hypot(w.pool.x - t1.x, w.pool.z - t1.z) > w.pool.size * .8 + .03) w.pool = stain(t1.x, t1.z, .02, 1); w.pool.size = Math.min(.10 + w.R * 2.6, w.pool.size + dt * (.02 + w.R * .35) * wet); w.pool.age = 0; } // a pool spreads under a wound on the ground
      }
      for (const s of [...strands]) runStrand(s, dt); for (let i = strands.length - 1; i >= 0; i--) if (strands[i].dead) strands.splice(i, 1); if (strands.length > MAX) strands.splice(0, strands.length - MAX);
      strands.forEach((s, k) => { for (let i = 0; i < NODES; i++) { const p = s.pts[i]; C[i].setXYZW(k, p.x, p.y, p.z, radius(s, i)); } tint.setXYZW(k, ...s.c, s.flat); }); g.instanceCount = strands.length; mesh.visible = twin.visible = strands.length > 0; if (strands.length) for (const a of [...C, tint]) { a.clearUpdateRanges(); a.addUpdateRange(0, strands.length * 4); a.needsUpdate = true; }
      turn++; injury.update(dt, physics); let nd = 0; for (let i = blood.length - 1; i >= 0; i--) { const b = blood[i]; b.age += dt; b.vel.y -= 9.8 * dt; b.pos.addScaledVector(b.vel, dt); if (b.pos.y < .004 || b.age > 4) { if (b.age <= 4) stain(b.pos.x, b.pos.z, b.r * (7 + R() * 9)); blood.splice(i, 1); continue; } if ((i + turn & 1) && b.age > .03 && injury.lands(b)) { blood.splice(i, 1); continue; } const v = b.vel.length(); q1.setFromUnitVectors(UP, t1.copy(b.vel).divideScalar(v || 1)); drops.I.setMatrixAt(nd++, m4.compose(b.pos, q1, one.set(b.r * .8, b.r * (1 + Math.min(4.5, v * 1.1)), b.r * .8))); }
      drops.I.count = drops.R.count = nd; drops.I.instanceMatrix.needsUpdate = true;
      for (let i = stains.length - 1; i >= 0; i--) { const s = stains[i]; s.age += dt; if (s.age > 60) stains.splice(i, 1); } let ns = 0; for (const s of stains) { splats.I.setMatrixAt(ns, m4.compose(t1.set(s.x, .003 + ns * .000012, s.z), q1.setFromAxisAngle(UP, s.rot), one.setScalar(s.size))); splats.fade.setX(ns++, Math.min(1, (60 - s.age) / 8) * .94 + s.shape); }
      splats.I.count = splats.R.count = ns; splats.I.instanceMatrix.needsUpdate = splats.fade.needsUpdate = true;
      for (let i = gibs.length - 1; i >= 0; i--) { const b = gibs[i]; b.age += dt; if (b.age > 45) { gibs.splice(i, 1); continue; } const rest = b.size * .008; if (!b.down) { b.vel.y -= 9.8 * dt; b.pos.addScaledVector(b.vel, dt); q1.setFromAxisAngle(t1.copy(b.spin).normalize(), b.spin.length() * dt); b.q.premultiply(q1); if (R() < dt * 22) spill(b.pos, t2.copy(b.vel).multiplyScalar(.5), .0016 + R() * .002);
        if (b.pos.y < rest) { b.pos.y = rest; stain(b.pos.x, b.pos.z, .015 + b.size * .035); if (b.vel.y < -.6) this.onWet?.('plop', b.pos, Math.min(1, -b.vel.y / 5)); if (b.vel.y < -1) { b.vel.y *= -.22; b.vel.x *= .45; b.vel.z *= .45; b.spin.multiplyScalar(.4); } else b.down = true; } } put('gob', b.pos, b.q, b.size * Math.min(1, (45 - b.age) / 3)); }
      for (const k in B) { B[k].I.count = B[k].R.count = Math.min(n[k], B[k].I.instanceMatrix.count); B[k].I.instanceMatrix.needsUpdate = true; }
    },
  };
}
