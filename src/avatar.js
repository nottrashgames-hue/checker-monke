import * as THREE from 'three';
import { capGLSL, woundGLSL } from './wounds.js';
import { ground } from './ground.js';
const V3 = THREE.Vector3, Q = THREE.Quaternion, M4 = THREE.Matrix4;
const TYPES = { Float32Array, Int8Array, Uint8Array, Uint16Array };
const PER = 14; // bones per arm: upper, fore, twist x2, hand, 3 digits x 2 joints, elbow helper, twist at the wrist, wrist helper
export const PALM = .045; // wrist -> palm centre

async function loadPart(name) {
  const [meta, buf] = await Promise.all([fetch(`assets/${name}.json?v=23`).then(r => r.json()), fetch(`assets/${name}.bin?v=23`).then(r => r.arrayBuffer())]);
  const g = new THREE.BufferGeometry(), get = k => { const l = meta.layout[k]; return new TYPES[l.t](buf, l.o, l.n); };
  const put = (k, n, norm) => meta.layout[k] && g.setAttribute(k, new THREE.BufferAttribute(get(k), n, norm));
  put('position', 3); put('normal', 3, true); put('ao', 1, true); put('palm', 1); put('furPos', 3); put('furNormal', 3, true); put('skinIndex', 4); put('skinWeight', 4);
  g.setIndex(new THREE.BufferAttribute(get('index'), 1));
  // the same vertices with fewer triangles, for ragdolls
  const low = new THREE.BufferGeometry(); for (const k in g.attributes) low.setAttribute(k, g.attributes[k]); low.setIndex(new THREE.BufferAttribute(get('lod'), 1));
  return { g, low, meta };
}

/* Fur is shaded from the sculpt's rest position, so the face mask, mouth and belly patch are
   exact curves in the shader and stay razor sharp at any distance. */
const maskGLSL = `
float sEll(vec2 p, vec2 c, vec2 r){ p=(p-c)/r; float k=length(p); return (k-1.)*min(r.x,r.y); }
float sMin(float a,float b,float k){ float h=max(k-abs(a-b),0.)/k; return min(a,b)-h*h*k*.25; }`;
const headMask = `
  vec3 r = vRest; r.x /= 1.13; float ax = abs(r.x); // 1.13 = WIDE in tools/sculpt.mjs
  float skin = sEll(vec2(ax,r.y), vec2(.041,.020), vec2(.047,.046));
  skin = sMin(skin, sEll(vec2(ax,r.y), vec2(0.,-.060), vec2(.082,.054)), .03);
  skin = max(skin, r.z + .018);
  float ear = max(.1215 - ax, sEll(r.zy, vec2(.047,.022), vec2(.031,.037)));
  skin = min(skin, ear);
  float mouthY = -.0735 + 3.2*ax*ax;
  float ink = (1.-smoothstep(.0012,.0034, abs(r.y-mouthY))) * (1.-smoothstep(.050,.056,ax)) * step(r.z,-.05);
  ink = max(ink, (1.-smoothstep(.75,1.15,length((vec2(ax,r.y)-vec2(.0115,-.0355))/vec2(.0062,.0048)))) * step(r.z,-.05));
  float ring = 1.-smoothstep(.030,.043, length(vec2(ax,r.y)-vec2(.0425,.016)));
  float shade = 1. - .12*ring*step(r.z,-.03);`;
const bodyMask = `
  vec3 r = vRest;
  vec2 bq = abs(vec2(r.x, r.y+.405))/vec2(.089,.150);
  float skin = (pow(pow(bq.x,2.6)+pow(bq.y,2.6),1./2.6)-1.)*.08;
  skin = max(skin, r.z-.05);
  skin = min(skin, -vPalm);
  float ink = 0., shade = 1.;`;

// `inside` is what the wounds need to know about the body (src/wounds.js)
export function furMaterial(head, U, stencil, inside) {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff, ...stencil });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, U, inside.uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      attribute float ao; attribute float palm; attribute vec3 furPos; attribute vec3 furNormal; uniform int uW; varying vec3 vRay, vSunR, vUpR, vNr; varying vec2 vLens; ${capGLSL}
      attribute vec4 hurt; varying vec4 vHurt; varying float vAo; varying float vPalm; varying vec3 vRest; varying vec3 vFp; varying vec3 vFn;`)
      .replace('#include <begin_vertex>', `vec3 transformed = capped(position);
      vAo=ao; vPalm=palm; vRest=transformed; vFp=furPos; vFn=furNormal; vHurt=hurt; vNr=normal; transformed += normal*hurt.y*hurt.y*.0045; // a bad bruise swells`)
      .replace('#include <project_vertex>', `vRay=vec3(0.,0.,1.); vSunR=vUpR=vec3(0.,1.,0.); if (uW>0 || uOff.x+uOff.y<17.) { mat3 toRest=mat3(skinMatrix); vRay=(transformed-(inverse(modelViewMatrix)*vec4(0.,0.,0.,1.)).xyz)*toRest; vSunR=vec3(.40,.80,.45)*toRest; vUpR=vec3(0.,1.,0.)*toRest; }
      #include <project_vertex>
      vLens=vec2(projectionMatrix[2][2],projectionMatrix[3][2]);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying float vAo; varying float vPalm; varying vec3 vRest; varying vec3 vFp; varying vec3 vFn; varying vec4 vHurt; varying vec2 vLens;
      uniform sampler2D uFurTex, uNoise; uniform float uScan; uniform vec3 uFur, uTip, uSkin; ${maskGLSL} ${woundGLSL(head, inside.meta)}
      float gFuzz, f0; vec3 gDeep=vec3(0.); bool gOpen=false;`)
      .replace('#include <color_fragment>', `
      vec3 w = abs(vFn); w = w*w*w; w /= w.x+w.y+w.z;
      float f = texture2D(uFurTex, vFp.zy*3.6).r*w.x + texture2D(uFurTex, vFp.xz*3.6).r*w.y + texture2D(uFurTex, vFp.xy*3.6).r*w.z;
      float blot = texture2D(uNoise, vFp.xy*1.7+vFp.z*.9).r, fk = texture2D(uNoise, vFp.xy*7.+vFp.z*5.).r, fb = texture2D(uNoise, vFp.xy*3.1+vFp.zz*2.3).r, mt = texture2D(uNoise, vFp.xy*13.+vFp.zz*9.).r;
      bool hurtHere = uW>0 || uOff.x+uOff.y<17.; vec3 open3 = vec3(9.);
      if (hurtHere) { near4(vRest); open3=hole(vRest); if (open3.x<0.) { vec4 in4=innards(vRest,normalize(vRay)); if (in4.a<.5) discard; gOpen=true; gDeep=in4.rgb; } }
      ${head ? headMask : bodyMask}
      float sk = 1.-smoothstep(-.0015,.0015, skin + (f-.45)*.012);
      vec3 fur = mix(uFur, uTip, smoothstep(.30,.72,f)) * (.80+.45*blot);
      vec3 hide = uSkin * (.70+.42*f) * (.86+.28*blot) * shade;
      vec3 c = mix(fur, hide, sk);
      c = mix(c, vec3(.018,.014,.016), ink*.94);
      { // bruises: yellow at the edge, purple, then nearly black
        float b = vHurt.y*(.55+.55*fb+.35*mt) + (f-.5)*.10*step(.02,vHurt.y); vec3 bc = mix(vec3(.24,.19,.045), vec3(.17,.022,.10), smoothstep(.16,.46,b)); bc = mix(bc, vec3(.040,.008,.045), smoothstep(.55,1.,b)); c = mix(c, bc*(.65+.7*f), smoothstep(.06,.40,b)*.86); }
      if (vHurt.x > .01) { float sp = vHurt.x; vec4 y1 = sn(vRest*9.), y2 = sn(vRest*30.); float ny = (y1.r-.5)*.9+(y1.g-.5)*.8+(y2.r-.5)*.5+(f-.5)*.10, x = sp*.85-.34+ny*.95, wetb = smoothstep(.0,.05,x); wetb = max(wetb, smoothstep(.70,.74,y2.g*.6+y1.b*.4)*smoothstep(.04,.2,sp)); c = mix(c, mix(vec3(.30,.010,.009), vec3(.080,.001,.003), smoothstep(.0,.55,x+(y2.g-.5)*.4)), wetb*mix(.82,.97,smoothstep(0.,.3,x))); gWet = wetb*.85; } // whatever blood has landed here
      if (hurtHere && !gOpen) { c = around(c, vRest, .35+.65*sk, normalize(vNr)); float lip=1.-smoothstep(.0,.0024,open3.x); c=mix(c,vec3(.40,.075,.06),lip*.85); gWet=max(gWet,lip); }
      float a = mix(.30,1.,vAo); c *= mix(vec3(a*a), vec3(1.), a) ;
      diffuseColor.rgb = c; gFuzz = (1.-sk*.6)*(.55+.9*f)*(1.-gWet*.95); f0 = f;`)
      .replace('#include <opaque_fragment>', `
      { vec3 vd=normalize(vViewPosition); float rim = pow(1.-clamp(dot(vd, normal),0.,1.), 3.); outgoingLight += uTip * rim * gFuzz * .34 * vAo;
        if (gWet>.004) { vec3 wn=normal, su=normalize((viewMatrix*vec4(.40,.80,.45,0.)).xyz), up=normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz); if (hurtHere) { wn=normalize(vNr); vec3 g=gG-wn*dot(gG,wn); g*=min(1.,1.3/max(1e-4,length(g))); wn=normalize(wn-g); vd=-normalize(vRay); su=normalize(vSunR); up=normalize(vUpR); }
          outgoingLight = mix(outgoingLight, wetLit(diffuseColor.rgb, wn, vd, su, up, .85, mix(.4,1.,vAo)), gWet); } }
      if (gOpen) outgoingLight = gDeep;
      if(uScan<1.){ float line=mix(-.82,.24,uScan)-vRest.y; vec3 cell=abs(fract(vRest*26.)-.5); if(line<0. && (line<-.16 || max(cell.x,max(cell.y,cell.z))<.44)) discard;
        vec3 hot=vec3(.10,.85,1.); outgoingLight=line<0.?hot*1.1:mix(outgoingLight,hot*1.5+.35,exp(-line*22.)); }
      ${head ? `// what is seen inside a hole is as far off as it looks, so that solid things (teeth) can stand in it
        gl_FragDepth=gl_FragCoord.z; if (gOpen) { float z=-vViewPosition.z*(1.+gHit/length(vViewPosition)); gl_FragDepth=clamp(.5-.5*(vLens.x*z+vLens.y)/z,0.,1.); }` : ''}
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'fur' + head;
  return m;
}

// round glossy eyes; veins run in from the back
export const eyeMaterial = (U, stencil) => new THREE.ShaderMaterial({
  uniforms: U, ...stencil,
  vertexShader: `varying vec3 p, vN, vV; void main(){ p=normalize(position); vN=normalize(mat3(modelMatrix)*normal); vec4 e=modelViewMatrix*vec4(position,1.); vV=normalize(mat3(modelMatrix)*normal)*0.+(cameraPosition-(modelMatrix*vec4(position,1.)).xyz); gl_Position=projectionMatrix*e; }`,
  fragmentShader: `varying vec3 p, vN, vV; uniform vec2 uGaze;
  void main(){ vec3 d=normalize(p); vec3 g=normalize(vec3(uGaze,-1.)), n=normalize(vN), v=normalize(vV);
    float a=acos(clamp(dot(d,g),-1.,1.)), back=acos(clamp(-d.z,-1.,1.)); float w=clamp(length(fwidth(d))*.6,.01,.16);
    vec3 c=vec3(.95,.94,.91)*(.60+.40*clamp(n.y*.6+.62,0.,1.)); c*=mix(.78,1.,smoothstep(0.,.5,dot(n,v))); c*=1.-.30*smoothstep(.95,1.45,back);
    float t=atan(d.y,d.x), vein=smoothstep(.972,1.,sin(t*7.+1.3*sin(back*6.+t*3.)+.6*sin(back*17.+t))*.5+.5); c=mix(c,vec3(.62,.05,.05),vein*smoothstep(1.35,1.75,back)*.85); vec3 k=d*9.; float mm=sin(k.x*1.7+2.*sin(k.y*.9+k.z))*sin(k.y*1.9+1.6*sin(k.x*1.1))*.5+.5; c=mix(c,mix(vec3(.20,.010,.012),vec3(.56,.10,.075),mm),smoothstep(1.85,2.45,back+.35*(mm-.5)));
    float pu=1.-smoothstep(.58-w,.58+w,a); c=mix(c,vec3(.012,.011,.014)+.05*smoothstep(-.1,-.5,d.y-g.y)*vec3(.6,.5,.4),pu);
    float h=1.-smoothstep(.16-w,.16+w,acos(clamp(dot(d,normalize(vec3(uGaze*.6+vec2(-.27,.30),-1.))),-1.,1.)));
    float h2=1.-smoothstep(.08-w,.08+w,acos(clamp(dot(d,normalize(vec3(uGaze*.6+vec2(.24,-.24),-1.))),-1.,1.)));
    c=mix(c,vec3(1.),max(h,h2*.55)); c+=.35*pow(max(dot(n,normalize(v+normalize(vec3(.4,.8,.45)))),0.),90.); gl_FragColor=vec4(c,1.);
    #include <colorspace_fragment>
  }`,
});

export async function createAvatar(U, reflStencil, inside) {
  const [head, body] = await Promise.all([loadPart('head'), loadPart('body')]);
  const rig = body.meta.rig, v = a => new V3(...a), mir = (a, s) => new V3(a[0] * s, a[1], a[2]);
  const gazeU = { uGaze: { value: new THREE.Vector2() } };

  const smallEye = new THREE.SphereGeometry(head.meta.eye.r, 20, 16);

  /* rest pose, per side */
  const NECK = v(rig.neck), BELLY = new V3(0, -.36, .07);
  const arms = [1, -1].map(s => ({
    s, S: mir(rig.shoulder, s), E: mir(rig.elbow, s), W: mir(rig.wrist, s), d: mir(rig.armDir, s),
    F: mir(rig.armDir, s), U: mir(rig.thumbDir, s), N: mir(rig.palmDir, s),
    dig: rig.fingers.map((f, i) => {
      const a = mir(f.a, s), b = mir(f.b, s), c = mir(f.c, s), n = mir(rig.palmDir, s), u = mir(rig.thumbDir, s);
      const dir = b.clone().sub(a).normalize();
      // hinge that closes the digit onto the palm; the thumb folds across it
      const to = i < 2 ? n : n.clone().multiplyScalar(.75).addScaledVector(u, -.75);
      return { a, b, tip: c.sub(b), axis: dir.clone().cross(to).normalize() };
    }),
  }));
  const pivots = [NECK, BELLY];
  for (const a of arms) { a.restInv = new M4().makeBasis(a.F, a.U, a.N).transpose(); pivots.push(a.S, a.E, a.E.clone().lerp(a.W, 1 / 3), a.E.clone().lerp(a.W, 2 / 3), a.W); for (const g of a.dig) pivots.push(g.a, g.b); pivots.push(a.E, a.W, a.W); }
  pivots.push(new V3(), NECK); // 30 head, 31 half-way up the neck
  const makeSkeleton = () => new THREE.Skeleton(pivots.map(() => new THREE.Bone()), pivots.map(p => new M4().makeTranslation(-p.x, -p.y, -p.z)));
  const skeleton = makeSkeleton();

  function instance(stencil, skel = skeleton, u = U, gaze = gazeU, low = false) {
    const root = new THREE.Group(), hg = new THREE.Group(); hg.matrixAutoUpdate = false;
    // head and body are one skin over one skeleton; only the eyes are separate
    const skinned = (g, m) => { const x = new THREE.SkinnedMesh(g, m); x.bindMode = 'detached'; x.bind(skel, new M4()); return x; };
    const bm = skinned(low ? body.low : body.g, furMaterial(false, u, stencil, inside)), hm = skinned(low ? head.low : head.g, furMaterial(true, u, stencil, inside)), eyes = [];
    for (const s of [1, -1]) {
      const c = v(head.meta.eye.c); c.x *= s;
      const e = new THREE.Mesh(low ? smallEye : new THREE.SphereGeometry(head.meta.eye.r, 28, 20), eyeMaterial(gaze, stencil)); e.position.copy(c);
      hg.add(e); eyes.push(e);
    }
    root.add(bm, hm, hg); root.traverse(o => { o.frustumCulled = false; if (stencil) o.renderOrder = 12; });
    return { root, head: hg, body: bm, face: hm, eyes, show(on) { hm.visible = hg.visible = on; }, pose(k) { for (const m of [bm, hm]) m.bind(k, new M4()); }, wear(geos) { bm.geometry = geos[0]; hm.geometry = geos[1]; } };
  }
  const real = instance(null), refl = instance(reflStencil);
  refl.root.matrixAutoUpdate = false;

  // where an arm is cut off, the bones past the cut go straight on from it, so the stump keeps its shape
  const stiffM = new V3(), unit = new V3(1, 1, 1);
  function stiff(bones, a, b, off, S, Du, E, Df) {
    if (off > 5) return; const low = off >= rig.L1, from = low ? a.E : a.S, p = low ? E : S, q = low ? Df : Du;
    for (let i = low ? 1 : 0; i < PER; i++) { if (low && i === 11) continue; bones[b + i].matrixWorld.compose(stiffM.copy(pivots[b + i]).sub(from).applyQuaternion(q).add(p), q, unit); }
  }

  /* ---- posing ----
     One of these per ape that moves by its head and hands: you, and every other player. `faces` are the instances it moves */
  function poser(skeleton, gazeU, faces) {
  const bones = skeleton.bones, own = arms.map(() => ({ tw: 0, curl: [.2, .2, .2], e: new V3(), w: new V3(), eo: new V3(), wo: new V3(), loose: false })), limbs = { limp: [false, false], off: [9, 9] };
  const mid = new V3(), tq = new Q(), t1 = new V3(), t2 = new V3(), t3 = new V3(), q1 = new Q(), q2 = new Q(), m1 = new M4(), m2 = new M4(), one = new V3(1, 1, 1);
  const inv = new Q(), sway = new V3(), swayV = new V3(); let yaw = 0, gz = 0, first = true, T = 0;
  const gazeT = new THREE.Vector2(), shadow = Array.from({ length: 10 }, () => new THREE.Vector4(0, -9, 0, .1));
  const tips = [new V3(), new V3()]; // index fingertips, world space
  const setBone = (i, p, q, d, s) => {
    const m = bones[i].matrixWorld.compose(p, q, one);
    if (d && Math.abs(s - 1) > 1e-3) { const k = s - 1; m2.set(1 + k * d.x * d.x, k * d.x * d.y, k * d.x * d.z, 0, k * d.x * d.y, 1 + k * d.y * d.y, k * d.y * d.z, 0, k * d.x * d.z, k * d.y * d.z, 1 + k * d.z * d.z, 0, 0, 0, 0, 1); m.multiply(m2); }
  };

  // an arm that nobody moves any more: two points hanging from the shoulder
  const hang = (o, S, E0, W0, dt, body) => {
    if (!o.loose) { o.loose = true; o.e.copy(E0); o.w.copy(W0); o.eo.copy(E0); o.wo.copy(W0); } const n = Math.max(1, Math.ceil(dt / .012)), h = dt / n, damp = Math.exp(-1.6 * h);
    for (let i = 0; i < n; i++) {
      for (const [p, q] of [[o.e, o.eo], [o.w, o.wo]]) { t2.copy(p).sub(q).multiplyScalar(damp).clampLength(0, .12); q.copy(p); p.add(t2); p.y -= 9.8 * h * h; }
      for (let k = 0; k < 4; k++) { t2.copy(o.e).sub(S); o.e.copy(S).addScaledVector(t2, rig.L1 / (t2.length() || 1)); t2.copy(o.w).sub(o.e); const l = t2.length() || 1, c = (l - rig.L2) / l; o.w.addScaledVector(t2, -c * .6); o.e.addScaledVector(t2, c * .4);
        for (const [p, r] of [[o.e, .05], [o.w, .045]]) { const low = ground.at(p.x, p.z) + r; if (p.y < low) p.y = low; t2.set(p.x - body.x, 0, p.z - body.z); const d = t2.length(), R = .15 + r; if (d < R && p.y < body.y) p.addScaledVector(t2, (R - d) / (d || 1)); } }
      t2.copy(o.e).sub(S); o.e.copy(S).addScaledVector(t2, rig.L1 / (t2.length() || 1)); t2.copy(o.w).sub(o.e); o.w.copy(o.e).addScaledVector(t2, rig.L2 / (t2.length() || 1));
    }
  };
  return { tips, shadow, limbs,
    /* hands[side] = { palm, fwd, up, curl:[index,outer finger,thumb] } in world space, side 0 = right */
    update(dt, headPos, headQuat, hands, vel) {
      T += dt;
      // body yaw follows the head; near-vertical gazes use the head's up vector so the torso never spins
      const f = t1.set(0, 0, -1).applyQuaternion(headQuat), u = t2.set(0, 1, 0).applyQuaternion(headQuat);
      const k = Math.abs(f.y); if (k > .7) f.addScaledVector(u, (f.y > 0 ? -1 : 1) * (k - .7) * 4);
      const ty = Math.atan2(-f.x, -f.z); let dy = Math.atan2(Math.sin(ty - yaw), Math.cos(ty - yaw));
      if (first) { yaw = ty; first = false; } else { const dead = .12; if (Math.abs(dy) > dead) yaw += (dy - Math.sign(dy) * dead) * (1 - Math.exp(-14 * dt)); }
      tq.setFromAxisAngle(t3.set(0, 1, 0), yaw);
      // soft body sway: belly trails behind the motion
      const lv = t3.copy(vel).applyQuaternion(inv.copy(tq).invert());
      const n = Math.max(1, Math.ceil(dt / .012)), h = dt / n;
      for (let i = 0; i < n; i++) { swayV.x += (-lv.z * .10 - sway.x) * 130 * h - swayV.x * 13 * h; swayV.z += (lv.x * .10 - sway.z) * 130 * h - swayV.z * 13 * h; sway.addScaledVector(swayV, h); }
      sway.x = THREE.MathUtils.clamp(sway.x, -.4, .4); sway.z = THREE.MathUtils.clamp(sway.z, -.4, .4);
      const neck = mid.copy(NECK).applyQuaternion(headQuat).add(headPos);
      const breathe = Math.sin(T * 1.7) * .012;
      tq.multiply(q1.setFromEuler(new THREE.Euler(sway.x * .45 + breathe, 0, sway.z * .45)));
      setBone(0, neck, tq);
      const at = (p, out) => out.copy(p).sub(NECK).applyQuaternion(tq).add(neck);
      q2.copy(tq).multiply(q1.setFromEuler(new THREE.Euler(sway.x * .7 - breathe, 0, sway.z * .7)));
      setBone(1, at(BELLY, new V3()), q2);
      setBone(30, headPos, headQuat); setBone(31, neck, q2.copy(tq).slerp(headQuat, .5));

      const si = [new V3(), new V3()];
      arms.forEach((a, ai) => {
        const H = hands[ai], b = 2 + ai * PER, limp = limbs.limp[ai] || limbs.off[ai] < 5;
        const F = H.fwd, U = t1.copy(H.up).addScaledVector(F, -H.up.dot(F)).normalize().clone(), N = new V3().crossVectors(U, F).multiplyScalar(a.s);
        let Dh = new Q().setFromRotationMatrix(m1.makeBasis(F, U, N).multiply(a.restInv));
        const S = at(a.S, new V3()), W = H.palm.clone().addScaledVector(F, -PALM);
        const to = W.clone().sub(S); let D = to.length(); const dir = to.clone().divideScalar(D || 1);
        // shoulders reach a little before the arm has to stretch
        const reach = limp ? 0 : Math.max(0, D - .52) * .35, r2 = Math.min(reach, .05); S.addScaledVector(dir, r2); D -= r2;
        const full = (rig.L1 + rig.L2) * .995, st = limp ? 1 : Math.max(1, D / full), l1 = rig.L1 * st, l2 = rig.L2 * st;
        const pole = new V3(a.s * .75, -.35, .62).applyQuaternion(tq); pole.addScaledVector(N, -.25);
        pole.addScaledVector(dir, -pole.dot(dir)).normalize();
        const c = THREE.MathUtils.clamp((l1 * l1 + D * D - l2 * l2) / (2 * l1 * D), -1, 1), s = Math.sqrt(1 - c * c);
        const E = S.clone().addScaledVector(dir, l1 * c).addScaledVector(pole, l1 * s);
        if (limp) { hang(own[ai], S, E, W, dt, t3.copy(neck)); E.copy(own[ai].e); W.copy(own[ai].w); } else own[ai].loose = false;
        const du = E.clone().sub(S).normalize(), df = W.clone().sub(E).normalize();
        inv.copy(tq).invert();
        const Du = tq.clone().multiply(q1.setFromUnitVectors(a.d, t2.copy(du).applyQuaternion(inv)));
        const Df = new Q().setFromUnitVectors(t2.copy(a.d).applyQuaternion(Du), df).multiply(Du);
        if (limp) { Dh = Df.clone(); own[ai].tw = 0; }
        // spread the wrist's roll down the forearm
        q1.copy(Df).invert().multiply(Dh); const tw = 2 * Math.atan2(q1.x * a.d.x + q1.y * a.d.y + q1.z * a.d.z, q1.w);
        // stay on the same side while the wrist rolls past half a turn, so the forearm never flips
        let twist = tw + Math.round((own[ai].tw - tw) / (2 * Math.PI)) * 2 * Math.PI; if (Math.abs(twist) > 3.6) twist -= Math.sign(twist) * 2 * Math.PI;
        own[ai].tw = twist;
        setBone(b, S, Du, a.d, st); setBone(b + 1, E, Df, a.d, st); setBone(b + 11, E, q2.copy(Du).slerp(Df, .5), a.d, st);
        for (const i of [1, 2]) setBone(b + 1 + i, t3.copy(E).lerp(W, i / 3), q2.copy(Df).multiply(q1.setFromAxisAngle(a.d, twist * i / 3)), a.d, st);
        q2.copy(Df).multiply(q1.setFromAxisAngle(a.d, twist)); setBone(b + 12, W, q2, a.d, st); setBone(b + 13, W, q2.slerp(Dh, .5));
        setBone(b + 4, W, Dh);
        a.dig.forEach((g, i) => {
          own[ai].curl[i] += ((limp ? .35 : H.curl[i]) - own[ai].curl[i]) * (1 - Math.exp(-22 * dt));
          const cu = own[ai].curl[i], A = g.a.clone().sub(a.W).applyQuaternion(Dh).add(W);
          const D1 = Dh.clone().multiply(q1.setFromAxisAngle(g.axis, cu * (i < 2 ? 1.45 : .85)));
          const B = g.b.clone().sub(g.a).applyQuaternion(D1).add(A);
          setBone(b + 5 + i * 2, A, D1);
          setBone(b + 6 + i * 2, B, q2.copy(D1).multiply(q1.setFromAxisAngle(g.axis, cu * (i < 2 ? 1.6 : 1.0))));
        });
        stiff(bones, a, b, limbs.off[ai], S, Du, E, Df);
        tips[ai].copy(a.dig[0].tip).applyMatrix4(bones[b + 6].matrixWorld); if (limp) tips[ai].y = -99;
        shadow[3 + ai * 3].set(E.x, E.y, E.z, .075); shadow[4 + ai * 3].set((E.x + W.x) / 2, (E.y + W.y) / 2, (E.z + W.z) / 2, .075);
        shadow[5 + ai * 3].set(H.palm.x, H.palm.y, H.palm.z, .085); si[ai].copy(S);
      });
      shadow[0].set(headPos.x, headPos.y, headPos.z, .15); at(new V3(0, -.27, .07), t1); shadow[1].set(t1.x, t1.y, t1.z, .175);
      at(new V3(0, -.47, .07), t1); shadow[2].set(t1.x, t1.y, t1.z, .165);

      // little glances
      gz -= dt; if (gz < 0) { gz = .7 + Math.random() * 2; gazeT.set((Math.random() - .5) * .3, (Math.random() - .5) * .16); }
      gazeU.uGaze.value.lerp(gazeT, 1 - Math.exp(-18 * dt));
      for (const I of faces) {
        I.head.matrix.compose(headPos, headQuat, one); I.head.matrixWorldNeedsUpdate = true;
      }
    },
  };
  }
  const mine = poser(skeleton, gazeU, [real, refl]);
  return {
    real, refl, shadow: mine.shadow, tips: mine.tips, update: mine.update, limbs: mine.limbs, stiff, rig, arms, skeleton, poser, instance, makeSkeleton, low: [body.low, head.low], skins: [body.g, head.g], eye: head.meta.eye,
  };
}
