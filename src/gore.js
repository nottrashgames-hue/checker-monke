// Everything that leaves a wound: blood, threads of flesh, guts, splinters of bone, and where it all lands.
import * as THREE from 'three';
import { DOLL, ELBOW, BENT } from './doll.js';
import { boneMaterial, wetGLSL } from './flesh.js';
import { ground } from './ground.js';
const V3 = THREE.Vector3, Q = THREE.Quaternion, UP = new V3(0, 1, 0), R = Math.random, R1 = () => R() * 2 - 1;
const NODES = 5, MAX = 160; // spline points per strand; strands
const MAXB = 620, POOLS = 240;

export function createGore(scene, { refl, stencil, batch, flesh, sculpts, U, injury }) {
  const lump = (g, paint) => { const p = g.attributes.position, n = p.count, col = new Float32Array(n * 3), ao = new Float32Array(n), fx = new Float32Array(n * 2).fill(1); for (let i = 0; i < n; i++) { const [c, a, wetness] = paint(p.getX(i), p.getY(i), p.getZ(i)); col.set(c, i * 3); ao[i] = a; fx[i * 2] = wetness; } for (const [k, a, m] of [['color', col, 3], ['ao', ao, 1], ['fx', fx, 2]]) g.setAttribute(k, new THREE.BufferAttribute(a, m)); return g; };
  // a splinter of bone: ivory on the outside, dark and spongy where it broke. A lump of brain: folds in it
  const shard = (() => { const o = [[-.011, -.004], [-.006, .007], [.002, .0055], [.010, .009], [.012, -.001], [.004, -.0075], [-.005, -.0065]], pos = [], tri = (a, b, c) => pos.push(...a, ...b, ...c), up = o.map(([x, z]) => [x, .0016 - x * x * 14, z]), lo = o.map(([x, z]) => [x * .9, -.0016 - x * x * 14, z * .9]); for (let i = 1; i + 1 < o.length; i++) { tri(up[0], up[i], up[i + 1]); tri(lo[0], lo[i + 1], lo[i]); } o.forEach((_, i) => { const k = (i + 1) % o.length; tri(up[i], lo[i], lo[k]); tri(up[i], lo[k], up[k]); }); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); const N = g.attributes.normal; let i = -1; return lump(g, () => { i++; return Math.abs(N.getY(i)) > .6 ? [[.90, .84, .70], 1, .5] : [[.58, .22, .17], .8, 1]; }); })();
  const mush = (() => { const g = new THREE.IcosahedronGeometry(.011, 3), p = g.attributes.position; const fold = (x, y, z) => Math.sin(x * 700 + 2 * Math.sin(y * 520)) * Math.sin(y * 640 + 1.7 * Math.sin(z * 560)); for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + .13 * fold(x, y, z) + .30 * Math.sin(x * 210 + 1) * Math.sin(z * 190); p.setXYZ(i, x * k * 1.25, y * k * .8, z * k); } g.computeVertexNormals(); return lump(g, (x, y, z) => { const f = Math.max(0, .5 + .5 * fold(x, y, z)); return [[.62 + .26 * f, .38 + .30 * f, .36 + .26 * f], .55 + .45 * f, 1]; }); })();
  const meat = (g, m) => batch(g, boneMaterial(flesh, U), m, false, boneMaterial(flesh, U, stencil)), B = { gob: meat(sculpts.gob, 90), shard: meat(shard, 60), mush: meat(mush, 60) }, n = {};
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
      vec3 c=mix(mix(vec3(.30,.016,.016),f,.55)*vec3(.80,.50,.48)+vC*.12, vC*(.45+.95*f.r), clamp(max(vC.g,vC.b)*3.2-.25,0.,.85)); c=mix(c,vC*(.90+.10*sin(vU.x*46.+1.6*sin(vU.y+vU.x*9.)))*(.72+.45*f.r),pipe*.92); c=mix(c,vec3(.15,.003,.005),smoothstep(.55,.85,1.-m.b)*.55); if(!gl_FrontFacing) c*=.45;
      n=bump(n,vV,q,(m.rg-.5)*2.,.8); gl_FragColor=vec4(wet(c,n,v,1.,1.),1.);
      #include <colorspace_fragment>
    }` });
  const mesh = new THREE.Mesh(g, strandMat()), twin = new THREE.Mesh(g, Object.assign(strandMat(), stencil)); mesh.frustumCulled = twin.frustumCulled = false; twin.renderOrder = 12; scene.add(mesh); refl.add(twin);

  let turn = 0; const strands = [], blood = [], stains = [], wounds = []; const m4 = new THREE.Matrix4(), t1 = new V3(), t2 = new V3(), q1 = new Q(), q2 = new Q(), one = new V3();
  const COL = { meat: () => [.24 + R() * .16, .012, .014], sinew: () => [.50 + R() * .16, .24 + R() * .12, .17], fat: () => [.56, .29, .08], cord: () => [.66, .50, .34], vein: () => [.13, .02, .06], artery: () => [.42, .07, .07], pipe: () => [.60, .27, .22] };
  // a wound rides on its part. Its own +Y points out of the body
  const nick = (doll, j, p, side, pos, dir, R0, more) => { const w = { doll, j, p, side, R: R0, size: R0 / .046, q: new Q().setFromUnitVectors(UP, dir), pos, bleed: 1, pool: null, age: 0, ...more }; if (wounds.length > 60) wounds.shift(); wounds.push(w); return w; };
  const out = (w, x, y, z, to) => to.set(x, y, z).multiplyScalar(w.size).applyQuaternion(w.q).add(w.pos).applyQuaternion(w.p.q).add(w.p.pos);
  const spill = (at, vel, r, doll) => { if (blood.length < MAXB) blood.push({ pos: at.clone(), vel: vel.clone(), r, age: 0, doll }); };
  const burst = (w, count, speed) => { for (let i = 0; i < count; i++) { out(w, R1() * .03, .01, R1() * .03, t1); t2.set(R1() * .7, .5 + R(), R1() * .7).applyQuaternion(w.q).applyQuaternion(w.p.q).multiplyScalar(speed * (.3 + R())); const you = i % 4 === 0 && injury.towards(t1); spill(t1, you || t2, .0014 + R() * R() * .0055 + (you ? .0012 : 0), w.doll); } };
  const gibs = [], fling = (w, count, kind = 'gob', speed = 1) => { for (let i = 0; i < count; i++) { if (gibs.length >= 90) gibs.shift(); out(w, R1() * .03, .012, R1() * .03, t1); t2.set(R1() * .8, .5 + R(), R1() * .8).applyQuaternion(w.q).applyQuaternion(w.p.q).multiplyScalar((.7 + R() * 1.8) * speed); gibs.push({ kind, doll: w.doll, pos: t1.clone(), vel: t2.clone(), q: new Q().random(), spin: new V3(R1(), R1(), R1()).multiplyScalar(14), size: .28 + R() * R() * 1.0, age: 0, down: false }); } };
  const stain = (x, z, size, grow = 0) => { if (stains.length >= POOLS) stains.splice(Math.max(0, stains.findIndex(s => !s.keep)), 1); const s = { x, z, rot: R() * 6.28, size, grow, age: 0, keep: grow, shape: Math.floor(R() * 4) }; stains.push(s); return s; };

  const put = (k, pos, q, size, flip = false) => { const b = B[k], i = n[k]++; if (i < b.I.instanceMatrix.count) { one.setScalar(size); if (flip) one.x = -size; b.I.setMatrixAt(i, m4.compose(pos, q, one)); } };
  function runStrand(s, dt) {
    const p = s.pts; out(s.a, ...s.la, t1);
    if (t1.distanceToSquared(p[0]) < 1e-8 && s.energy < 1e-8) { if ((s.still += dt) > .4) return; } else s.still = 0;
    const low = ground.at(t1.x, t1.z), seg = s.len / 4, damp = Math.exp(-2.2 * dt); for (let i = 1; i < NODES; i++) { t2.copy(p[i]).sub(s.old[i]).clampLength(0, .10).multiplyScalar(p[i].y < low + s.r + .002 ? .5 : damp); s.old[i].copy(p[i]); p[i].add(t2); p[i].y -= 9.8 * dt * dt; }
    const end = s.lb && out(s.a, ...s.lb, new V3()); for (let it = 0; it < 5; it++) { p[0].copy(t1); if (end) p[4].copy(end); for (let i = 1; i < NODES; i++) { t2.copy(p[i]).sub(p[i - 1]); const d = t2.length() || 1e-6, k = (d - seg) / d; if (i === 1) p[i].addScaledVector(t2, -k); else { p[i - 1].addScaledVector(t2, k * .4); p[i].addScaledVector(t2, -k * .6); } if (p[i].y < low + s.r) p[i].y = low + s.r; } }
    s.energy = 0; for (let i = 1; i < NODES; i++) s.energy = Math.max(s.energy, p[i].distanceToSquared(s.old[i]));
  }
  const radius = (s, i) => s.flat > 1 ? s.r * (s.lb ? 1 : [1, 1.05, .98, 1.02, .75][i]) : s.r * [1.15, 1, .95, .9, .55][i]; // tapering to its loose end

  // a thread of flesh hanging from a wound
  const dangle = (w, c, r, len, flat = 1, at, back = null) => { const a = R() * 6.28, d = .012 + R() * .018, la = at ?? [Math.cos(a) * d, .004, Math.sin(a) * d], p = out(w, ...la, new V3()), tip = out(w, la[0] * 1.2, la[1] + len / w.size, la[2] * 1.2, new V3()), pts = Array.from({ length: NODES }, (_, i) => p.clone().lerp(tip, i / 4)); strands.push({ doll: w.doll, a: w, la, lb: back, c, flat, r, pts, old: pts.map(x => x.clone()), len, still: 0, energy: 1 }); };
  return {
    onWet: null, // (what, position, strength): spurts and splats, for the sound
    gibs, strands, blood, stains, wounds, 
    // Shot. hits: [{ no, rest, dir }], where, and which way it was flying, in the rest pose. Ragdolls and players alike
    shot(doll, hits, quiet = false) {
      const by = new Map(); for (const h of hits) if (doll.parts[h.no] && !doll.parts[h.no].cut) by.set(h.no, [...by.get(h.no) ?? [], h]);
      for (const [no, L] of by) for (const h of injury.cluster(L)) {
        const p = doll.parts[no], big = h.n > 2, c = injury.wound(p, h.rest, h.dir, h.n, quiet || h.stray); if (!c || h.stray) continue; const r0 = DOLL.parts[no].r0.clone().invert(), local = (x, dir) => (dir ? x.clone() : x.clone().sub(DOLL.parts[no].c)).applyQuaternion(r0), dir = injury.dirWorld(p, h.dir);
        const w = nick(doll, null, p, 0, local(c.p), local(c.n, 1).normalize(), c.size, { jet: big ? 1.2 : .45, bleed: quiet ? .3 : big ? 1 : .5, age: quiet ? 12 : 0 }), rim = (i, k) => { const a = i * 2.4 + R(); return [Math.cos(a) * k, .001, Math.sin(a) * k]; }; w.size = 1;
        if (big) for (let i = 0; i < 5; i++) dangle(w, i % 3 ? COL.meat() : R() < .5 ? COL.sinew() : COL.fat(), .0011 + R() * .0014, .010 + R() * .026, 1, rim(i, c.size * (.85 + R() * .2)));
        if (big && c.what === 'belly') for (let i = 0; i < 3; i++) { const a = rim(i, c.size * .45), b = rim(i + 1.3, c.size * .5); a[1] = b[1] = -.016; dangle(w, COL.pipe(), .0088 + R() * .0016, .15 + R() * .09, 2, a, i ? b : null); } // guts slide out
        if (quiet) continue; burst(w, big ? 30 + h.n * 9 : 22, big ? 2.4 : 1.5); fling(w, big ? h.n : 1); if (big && c.what !== 'belly') fling(w, no > 1 ? 4 : 3, 'shard');
        const x = c.out; if (x) { const e = nick(doll, null, p, 0, local(x.p), local(x.n, 1).normalize(), big ? .04 : .01, { jet: .3, bleed: big ? .9 : .5 }); e.size = 1; if (big) { burst(e, 70, 3.2); fling(e, 6); fling(e, 8, 'shard', 1.7); if (c.what === 'brain') fling(e, 22, 'mush', 1.9); for (let i = 0; i < 6; i++) dangle(e, c.what === 'brain' && i % 2 ? [.62, .36, .33] : COL.meat(), .0016 + R() * .002, .012 + R() * .03, 1, rim(i, .036)); } else if (c.what === 'brain') { fling(e, 5, 'mush'); fling(e, 2, 'shard'); }
          const far = out(e, 0, .004, 0, new V3()); for (let i = 0; i < 10 + h.n * 12; i++) spill(t1.copy(far).add(t2.set(R1(), R1(), R1()).multiplyScalar(big ? .03 : .006)), t2.copy(dir).multiplyScalar(1.5 + R() * 5).add(one.set(R1(), R1() + .5, R1()).multiplyScalar(1.1)), .0014 + R() * R() * .0055, doll); } // and out of the other side
        this.onWet?.('spurt', p.pos, 1);
      }
    },
    // an arm has come off, `t` down from the shoulder. `arm` is the loose one, if it is lying about already
    off(doll, side, t, quiet) {
      const k = 2 + side * 3 + (t < ELBOW ? 0 : 1), p = doll.parts[k], gone = w => w.doll === doll && (w.p.cut || w.p === p && w.pos.y > t - (t < ELBOW ? .155 : .465) - .02); for (const L of [wounds, strands]) for (let i = L.length - 1; i >= 0; i--) if (gone(L[i].a ?? L[i])) L.splice(i, 1);
      const w = nick(doll, null, p, 0, new V3(0, t - (t < ELBOW ? .155 : .465), 0), UP.clone(), .04, { jet: 1.6, bleed: quiet ? .3 : 1.3, age: quiet ? 12 : 0 }); w.size = 1; this.rags(w); if (quiet) return; burst(w, 130, 2.6); fling(w, 12); fling(w, 6, 'shard'); this.onWet?.('spurt', p.pos, 1);
    },
    rags(w) { for (let i = 0; i < 9; i++) { const a = i * 2.4 + R(), d = .012 + R() * .022; dangle(w, [COL.meat, COL.sinew, COL.artery, COL.meat, COL.cord, COL.vein][i % 6](), .0016 + R() * .0022, .022 + R() * .045, 1, [Math.cos(a) * d, .004, Math.sin(a) * d]); } },
    // the raw end of an arm that lies about by itself
    limb(p) { const { t } = p.limb, u = ELBOW - t, d = u > 0 ? new V3(0, -Math.cos(BENT), -Math.sin(BENT)) : new V3(0, -1, 0), doll = { get gone() { return p.dead; } }; const w = nick(doll, null, p, 0, d.clone().multiplyScalar(Math.abs(u) * (u > 0 ? 1 : -1)), d, .04, { jet: .2, bleed: .9 }); w.size = 1; this.rags(w); },
    // a mouthful of blood from a punch
    spit(p, at, dir, power) { for (let i = 0; i < 6 + power * 26; i++) spill(t1.copy(at), t2.copy(dir).multiplyScalar(.6 + R() * 2.2 * power).add(one.set(R1(), R1() + .7, R1()).multiplyScalar(.7)), .0014 + R() * R() * .004, p.doll); },
    clean() { blood.length = stains.length = gibs.length = 0; for (const w of wounds) w.pool = null; injury.clean(); }, spill,
    update(raw, physics) {
      const dt = Math.min(raw, .025), gone = d => d.gone; for (const L of [strands, wounds, gibs]) for (let i = L.length - 1; i >= 0; i--) if (gone(L[i].doll)) L.splice(i, 1);
      for (const k in B) n[k] = 0;
      for (const w of wounds) {
        const wet = w.bleed = Math.max(0, w.bleed - dt / 26); w.age += dt;
        // the heart's last beats: jets that weaken and slow down
        const beat = Math.pow(Math.max(0, Math.sin(w.age * (8 - Math.min(4, w.age * .4)))), 2.5) * Math.max(0, 1 - w.age / 11) * .7 * (w.jet ?? 1); w.aim ??= [R1() * .35, R1() * .35]; if (beat < .1) w.up = false; else if (beat > .25 && !w.up) { w.up = true; this.onWet?.('spurt', w.p.pos, Math.max(.35, 1 - w.age / 13)); } if (beat > .05) for (let i = 0; i < 3; i++) { out(w, .017, .010, .012, t1); t2.set(w.aim[0] + R1() * .07, 1, w.aim[1] + R1() * .07).applyQuaternion(w.q).applyQuaternion(w.p.q).multiplyScalar((.5 + 2.1 * beat) * (.92 + R() * .16)); t1.addScaledVector(t2, -dt * i / 3); spill(t1, t2.addScaledVector(w.p.vel, .7), .0018 + R() * .0026 * beat, w.doll); }
        if (wet > 0 && R() < dt * 48 * wet) { out(w, R1() * .03, .012, R1() * .03, t1); spill(t1, t2.copy(w.p.vel).multiplyScalar(.6).add(one.set(R1() * .15, 0, R1() * .15)), .002 + R() * .0035); }
        out(w, 0, .01, 0, t1); if (wet > 0 && t1.y < ground.at(t1.x, t1.z) + .16) { if (!w.pool || Math.hypot(w.pool.x - t1.x, w.pool.z - t1.z) > w.pool.size * .8 + .03) w.pool = stain(t1.x, t1.z, .02, 1); w.pool.size = Math.min(.10 + w.R * 2.6, w.pool.size + dt * (.02 + w.R * .35) * wet); w.pool.age = 0; } // a pool spreads under a wound on the ground
      }
      for (const s of strands) runStrand(s, dt); if (strands.length > MAX) strands.splice(0, strands.length - MAX);
      strands.forEach((s, k) => { for (let i = 0; i < NODES; i++) { const p = s.pts[i]; C[i].setXYZW(k, p.x, p.y, p.z, radius(s, i)); } tint.setXYZW(k, ...s.c, s.flat); }); g.instanceCount = strands.length; mesh.visible = twin.visible = strands.length > 0; if (strands.length) for (const a of [...C, tint]) { a.clearUpdateRanges(); a.addUpdateRange(0, strands.length * 4); a.needsUpdate = true; }
      turn++; injury.update(dt, physics); let nd = 0; for (let i = blood.length - 1; i >= 0; i--) { const b = blood[i]; b.age += dt; b.vel.y -= 9.8 * dt; b.pos.addScaledVector(b.vel, dt); if (b.pos.y < ground.at(b.pos.x, b.pos.z) + .004 || b.age > 4) { if (b.age <= 4) stain(b.pos.x, b.pos.z, b.r * (7 + R() * 9)); blood.splice(i, 1); continue; } if ((i + turn & 1) && b.age > .03 && injury.lands(b)) { blood.splice(i, 1); continue; } const v = b.vel.length(); q1.setFromUnitVectors(UP, t1.copy(b.vel).divideScalar(v || 1)); drops.I.setMatrixAt(nd++, m4.compose(b.pos, q1, one.set(b.r * .8, b.r * (1 + Math.min(4.5, v * 1.1)), b.r * .8))); }
      drops.I.count = drops.R.count = nd; drops.I.instanceMatrix.needsUpdate = true;
      for (let i = stains.length - 1; i >= 0; i--) { const s = stains[i]; s.age += dt; if (s.age > 60) stains.splice(i, 1); } let ns = 0; for (const s of stains) { splats.I.setMatrixAt(ns, m4.compose(t1.set(s.x, ground.at(s.x, s.z) + .010 + ns * .000012, s.z), ground.tilt(s.x, s.z, q1).multiply(q2.setFromAxisAngle(UP, s.rot)), one.setScalar(s.size))); splats.fade.setX(ns++, Math.min(1, (60 - s.age) / 8) * .94 + s.shape); }
      splats.I.count = splats.R.count = ns; splats.I.instanceMatrix.needsUpdate = splats.fade.needsUpdate = true;
      for (let i = gibs.length - 1; i >= 0; i--) { const b = gibs[i]; b.age += dt; if (b.age > 45) { gibs.splice(i, 1); continue; } const rest = ground.at(b.pos.x, b.pos.z) + b.size * .008; if (!b.down) { b.vel.y -= 9.8 * dt; b.pos.addScaledVector(b.vel, dt); q1.setFromAxisAngle(t1.copy(b.spin).normalize(), b.spin.length() * dt); b.q.premultiply(q1); if (R() < dt * 22) spill(b.pos, t2.copy(b.vel).multiplyScalar(.5), .0016 + R() * .002);
        if (b.pos.y < rest) { b.pos.y = rest; stain(b.pos.x, b.pos.z, .015 + b.size * .035); if (b.vel.y < -.6) this.onWet?.('plop', b.pos, Math.min(1, -b.vel.y / 5)); if (b.vel.y < -1) { b.vel.y *= -.22; b.vel.x *= .45; b.vel.z *= .45; b.spin.multiplyScalar(.4); } else b.down = true; } } put(b.kind, b.pos, b.q, b.size * Math.min(1, (45 - b.age) / 3)); }
      for (const k in B) { B[k].I.count = B[k].R.count = Math.min(n[k], B[k].I.instanceMatrix.count); B[k].I.instanceMatrix.needsUpdate = true; }
    },
  };
}
