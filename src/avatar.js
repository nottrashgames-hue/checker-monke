import * as THREE from 'three';
import { woundMaterial } from './flesh.js';
const V3 = THREE.Vector3, Q = THREE.Quaternion, M4 = THREE.Matrix4;
const TYPES = { Float32Array, Int8Array, Uint8Array, Uint16Array };
const PER = 14; // bones per arm: upper, fore, twist x2, hand, 3 digits x 2 joints, elbow helper, twist at the wrist, wrist helper
export const PALM = .045; // wrist -> palm centre

async function loadPart(name) {
  const [meta, buf] = await Promise.all([fetch(`assets/${name}.json?v=20`).then(r => r.json()), fetch(`assets/${name}.bin?v=20`).then(r => r.arrayBuffer())]);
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

// `torn` is what flesh.js knows about the ragdolls' joints; the player's own ape never comes apart
export function furMaterial(head, U, stencil, scan, torn) {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff, side: torn ? THREE.DoubleSide : THREE.FrontSide, ...stencil });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      attribute float ao; attribute float palm; attribute vec3 furPos; attribute vec3 furNormal;
      attribute vec4 hurt; varying vec4 vHurt; varying float vAo; varying float vPalm; varying vec3 vRest; varying vec3 vFp; varying vec3 vFn; ${torn ? `attribute vec4 cut; attribute float piece, flank; ${torn.glsl} varying vec3 vLook;` : ''}`)
      .replace('#include <skinning_pars_vertex>', '#include <skinning_pars_vertex>' + (torn ? torn.bend : ''))
      .replace('#include <project_vertex>', '#include <project_vertex>' + (torn && head ? 'vLook = transpose(mat3(boneMatX)) * (transpose(mat3(modelViewMatrix)) * mvPosition.xyz);' : ''))
      .replace('#include <skinbase_vertex>', torn ? `#ifdef USE_SKINNING
        vec4 si = own(skinIndex, piece, position.x); mat4 boneMatX = bm(si.x,position,flank,piece), boneMatY = bm(si.y,position,flank,piece), boneMatZ = bm(si.z,position,flank,piece), boneMatW = bm(si.w,position,flank,piece);
      #endif` : '#include <skinbase_vertex>')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      vAo=ao; vPalm=palm; vRest=position; vFp=furPos; vFn=furNormal; vHurt=hurt; ${torn ? 'transformed = lips(peel(transformed, cut), flank, piece, 0.); transformed += normal*hurt.y*hurt.y*.0045*smoothstep(.0,.03,cut.x<-.5 ? 1. : cut.w);' : 'transformed += normal*hurt.y*hurt.y*.0045;'} // a bad bruise swells`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying float vAo; varying float vPalm; varying vec3 vRest; varying vec3 vFp; varying vec3 vFn; varying vec4 vHurt; ${torn ? torn.glsl + ' varying vec3 vLook; uniform vec2 uSock;' : ''} uniform vec2 uBlood;
      uniform sampler2D uFurTex, uNoise; uniform float uScan; uniform vec3 uFur, uTip, uSkin; ${maskGLSL}
      uniform vec4 uCutA[12], uCutB[12]; float gFuzz, gGore, f0; bool inside = false;`)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n' + (torn ? 'if (!gl_FrontFacing && !inside) normal = -normal;' : ''))
      .replace('#include <color_fragment>', `
      vec3 w = abs(vFn); w = w*w*w; w /= w.x+w.y+w.z;
      float f = texture2D(uFurTex, vFp.zy*3.6).r*w.x + texture2D(uFurTex, vFp.xz*3.6).r*w.y + texture2D(uFurTex, vFp.xy*3.6).r*w.z;
      float blot = texture2D(uNoise, vFp.xy*1.7+vFp.z*.9).r;
      ${head ? headMask : bodyMask}
      float sk = 1.-smoothstep(-.0015,.0015, skin + (f-.45)*.012);
      vec3 fur = mix(uFur, uTip, smoothstep(.30,.72,f)) * (.80+.45*blot);
      vec3 hide = uSkin * (.70+.42*f) * (.86+.28*blot) * shade;
      vec3 c = mix(fur, hide, sk);
      c = mix(c, vec3(.018,.014,.016), ink*.94${head && torn ? '*(1.-uRip.w*step(vRest.y,-.05))' : ''});
      float gore = 0., cupM = 0.; vec3 cupC = vec3(0.); float fk = texture2D(uNoise, vFp.xy*7.+vFp.z*5.).r, fb = texture2D(uNoise, vFp.xy*3.1+vFp.zz*2.3).r;
      { // bruises: yellow at the edge, purple, then nearly black; grazes are raw and streaky
        float mt = texture2D(uNoise, vFp.xy*13.+vFp.zz*9.).r, b = vHurt.y*(.55+.55*fb+.35*mt) + (f-.5)*.10*step(.02,vHurt.y); vec3 bc = mix(vec3(.24,.19,.045), vec3(.17,.022,.10), smoothstep(.16,.46,b)); bc = mix(bc, vec3(.040,.008,.045), smoothstep(.55,1.,b)); c = mix(c, bc*(.65+.7*f), smoothstep(.06,.40,b)*.86);
        float gz = smoothstep(.46,.60, vHurt.z + (f-.5)*.75 + (fk-.5)*.4) * step(.03,vHurt.z); c = mix(c, vec3(.36,.035,.030)*(.6+.8*fk), gz*.88); gore = gz*.45;
        ${torn && head ? `if (vRest.z < .0) { float sk0 = length(vec2(abs(vRest.x),vRest.y) - vec2(.0480,.016)), out0 = uSock[vRest.x > 0. ? 0 : 1]; if (out0 > .5) { float e = sk0 + (fk-.5)*.007; c = mix(c, vec3(.20,.006,.008), smoothstep(.040,.028,e)); gore = max(gore, smoothstep(.040,.030,e));
          if (e < .0265) { // a solid cup of raw flesh: where this line of sight meets the back of the socket
            vec3 rd = normalize(vLook), o = vec3((abs(vRest.x)-.0480)/.0285, (vRest.y-.016)/.0285, .10); rd.x *= sign(vRest.x); vec3 k = vec3(1./.0285, 1./.0285, 1./.030); vec3 d3 = rd*k; float A3 = dot(d3,d3), B3 = dot(o,d3), C3 = dot(o,o)-1., t3 = (-B3 + sqrt(max(0.,B3*B3-A3*C3)))/A3; vec3 h = o + d3*t3; float nz = clamp(h.z,0.,1.), ra = length(h.xy), an = atan(h.y,h.x);
            float m1 = texture2D(uNoise, h.xy*.55+h.z*.3).r, m2 = texture2D(uNoise, vec2(an*.6, ra*.35)).r; vec3 cup = mix(vec3(.42,.040,.036), vec3(.15,.006,.010), nz) * (.55+.95*m1); cup = mix(cup, vec3(.60,.30,.22), smoothstep(.60,.72,m2)*(1.-nz)*.6); cup = mix(cup, vec3(.42,.20,.14)*(.6+.7*m1), smoothstep(.30,.20,length(h.xy-vec2(.10,-.06)))*.85); cup *= mix(1., .45, nz);
            vec3 cn = -normalize(h), sn3 = normalize(vec3(.3,.75,-.6)); cup += .5*pow(max(dot(reflect(rd,normalize(cn+(m1-.5)*.7)), sn3),0.), 26.); cupC = cup; cupM = smoothstep(.0265,.0250,e); } } }` : ''} }
      {
        // cuts and the holes bones come through: dark and deep in the middle, pink lips
        for (int k=0;k<12;k++) { vec4 A = uCutA[k], B = uCutB[k]; if (A.w <= 0.) continue; vec3 q = vRest - A.xyz; float s = dot(q,B.xyz)/A.w; if (abs(s) > 1.) continue; float e = length(q - B.xyz*s*A.w) / (B.w*(1.-s*s*.96)*(.86+.28*fk) + 1e-5);
          c = mix(c, vec3(.50,.17,.13), smoothstep(1.75,1.35,e)*.85); float in1 = smoothstep(1.12,.94,e); c = mix(c, mix(vec3(.030,.000,.001), mix(vec3(.30,.012,.012), vec3(.46,.20,.07), smoothstep(.72,.86,e)*step(.5,fk)), smoothstep(.10,.85,e)), in1); gore = max(gore, in1); }
      }
      ${torn ? `{ float fleck = texture2D(uNoise, vFp.xy*7.+vFp.z*5.).r, soaked = 0.;
        for (int j=0;j<7;j++) { vec4 T = uTorn[j]; if (T.x <= 0. || (j > 0 && (vRest.x > 0.) != (j < 4))) continue; vec3 q = vRest - ${head ? 'jB' : 'jA'}[j]; ${head ? 'if (j > 0) break;' : ''} float R = jR[j].${head ? 'y' : 'x'}, d = max(abs(dot(q, jN[j])), length(q) - R), soak = T.z;
          float wide = T.x*.045 + soak*.060; gore = max(gore, 1.-smoothstep(wide*.55, wide+.004, d + (blot-.5)*(.03+.07*soak) + (f-.5)*.022));
          bool limb = j > 0 && dot(q, jN[j]) > 0.; float below = limb ? max(0., dot(q, vec3(vRest.x > 0. ? .6816 : -.6816, -.7317, 0.)) - .02) : jA[j].y - vRest.y, side = limb ? 0. : length(q.xz) - R*1.05, lane = limb ? (q.x*.7317 + q.y*(vRest.x > 0. ? .6816 : -.6816))*2.4 + q.z*2.1 : q.x*2.6 + q.z*2.2, drip = textureLod(uNoise, vec2(lane, .37 + float(j)*.21 + below*.22), 1.).r; gore = max(gore, step(.001,soak) * smoothstep(.0,.05, drip - .43 - below*.42/(.20+soak*2.2) - max(0.,side)*4. + (f-.5)*.10) * smoothstep(-.02,.0,below)); soaked = max(soaked, soak); }
        if (uRip.y > .5) { float w = opened(vRest.y); soaked = max(soaked, w*.7); if (abs(vRest.x) < .14 ${head ? '&& uRip.z > .5' : ''}) gore = max(gore, w*(1.-smoothstep(.018,.040, abs(vRest.x) + (fleck-.5)*.09 + (f-.5)*.012))); }
        ${head ? 'if (uRip.w > .5) { soaked = max(soaked, .5); float jo = jawOpen(vRest), jd = abs(jawF(vRest)), near = 1.-smoothstep(.0,.034, jawS(vRest)-uJaw.x); gore = max(gore, max(jo, near*.55*step(.45,f+.25*fleck)) * (1.-smoothstep(.006,.018, jd + (fleck-.5)*.030 + (f-.5)*.010))); c = mix(c, vec3(.46,.12,.11)*(.7+.6*f), near*(1.-jo)*(1.-smoothstep(.0,.022,jd))*.75); }' : ''}
        gore = max(gore, smoothstep(.655,.675,fleck + .02*soaked)*soaked);
        c = mix(c, mix(vec3(.055,.001,.002), vec3(.30,.010,.009), smoothstep(.15,.85,f)*.75+.25*fleck), gore*.97); }
        ` : head ? '' : `
        float hb = uBlood[vRest.x > 0. ? 0 : 1]; if (hb > 0.) { float reach = dot(vec3(abs(vRest.x), vRest.yz) - vec3(.5646,-.6687,.072), vec3(.6816,-.7317,0.)); float b2 = texture2D(uNoise, vFp.xy*2.3+vFp.z*1.7).r;
          gore = max(gore, smoothstep(1.-hb*1.05, 1.18-hb*1.05, smoothstep(-.10,.05,reach)*.75 + (b2-.5)*1.3 + (f-.5)*.3) * smoothstep(-.12,-.02,reach)); c = mix(c, vec3(.24,.006,.007), gore*.92); }`}
      { float sp = vHurt.x, wetb = step(.02,sp) * max(smoothstep(.43,.50, sp + (fb-.5)*.50 + (fk-.5)*.30 + (f-.5)*.12), smoothstep(.585,.625,fk)*smoothstep(.04,.22,sp)); c = mix(c, mix(vec3(.085,.001,.003), vec3(.29,.009,.009), smoothstep(.2,.9,f)*.7+.3*fk), wetb*.96); gore = max(gore, wetb); } // whatever blood has landed here
      ${torn ? `{ bool lip = uRip.y > .5 && abs(vRest.x) < .03 && opened(vRest.y) > .02 ${head ? '|| jawOpen(vRest) > .02 && abs(jawF(vRest)) < .02' : ''}; for (int j=0;j<7;j++) if (uTorn[j].x > 0. && (j == 0 || (vRest.x > 0.) == (j < 4)) && abs(dot(vRest - ${head ? 'jB' : 'jA'}[j], jN[j])) < .05) lip = true; inside = !gl_FrontFacing && lip; if (inside) { c = vec3(.17,.006,.006); gore = 1.; } } // the raw underside of a torn edge; anywhere else a back only shows when a twist folds the skin, and that is still fur\n` : ''}
      if (cupM > 0.) { c = mix(c, cupC, cupM); gore = max(gore, cupM); }
      float a = mix(.30,1.,vAo); c *= mix(vec3(a*a), vec3(1.), a) ;
      diffuseColor.rgb = c; gFuzz = (1.-sk*.6)*(.55+.9*f)*(1.-gore*.9); gGore = gore; f0 = f;`)
      .replace('#include <opaque_fragment>', `
      float rim = pow(1.-clamp(dot(normalize(vViewPosition), normal),0.,1.), 3.);
      outgoingLight += uTip * rim * gFuzz * .34 * vAo;
      { vec3 vd = normalize(vViewPosition), sun = normalize((viewMatrix*vec4(.4,.8,.45,0.)).xyz); outgoingLight += (gl_FrontFacing ? 1. : 0.) * gGore * vAo * (.30*pow(max(dot(normal, normalize(vd+sun)),0.), 70.) * (.4+1.2*f0) + .04*rim); } // blood is wet
      ${scan ? `if(uScan<1.){ float line=mix(-.82,.24,uScan)-vRest.y; vec3 cell=abs(fract(vRest*26.)-.5); if(line<0. && (line<-.16 || max(cell.x,max(cell.y,cell.z))<.44)) discard;
        vec3 hot=vec3(.10,.85,1.); outgoingLight=line<0.?hot*1.1:mix(outgoingLight,hot*1.5+.35,exp(-line*22.)); }` : ''}
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'fur' + head + !!scan + !!torn;
  return m;
}

// round glossy eyes; the back, which only shows once an eye is out, is raw and full of veins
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

export async function createAvatar(U, reflStencil) {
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
  pivots.push(new V3(), NECK); for (const a of arms) pivots.push(a.S.clone().lerp(a.E, .5)); // 30 head, 31 half-way up the neck, 32 and 33 the lower half of a broken upper arm
  for (let i = 0; i < 2; i++) pivots.push(NECK, BELLY, new V3(), NECK); pivots.push(new V3(0, -.065, .012)); // 34-37 the right half of a body torn down the middle (torso, belly, head, neck), 38-41 the left, 42 a loose jaw
  const makeSkeleton = () => new THREE.Skeleton(pivots.map(() => new THREE.Bone()), pivots.map(p => new M4().makeTranslation(-p.x, -p.y, -p.z)));
  const skeleton = makeSkeleton();

  function instance(stencil, skel = skeleton, u = U, gaze = gazeU, low = false, doll = null) {
    const root = new THREE.Group(), hg = new THREE.Group(); hg.matrixAutoUpdate = false;
    // head and body are one skin over one skeleton; only the eyes are separate
    const skinned = (g, m) => { const x = new THREE.SkinnedMesh(g, m); x.bindMode = 'detached'; x.bind(skel, new M4()); return x; };
    const bm = skinned(doll?.body ?? (low ? body.low : body.g), furMaterial(false, u, stencil, low, doll)), hm = skinned(doll?.head ?? (low ? head.low : head.g), furMaterial(true, u, stencil, low, doll));
    for (const s of [1, -1]) {
      const c = v(head.meta.eye.c); c.x *= s;
      const e = new THREE.Mesh(low ? smallEye : new THREE.SphereGeometry(head.meta.eye.r, 28, 20), eyeMaterial(gaze, stencil)); e.position.copy(c);
      hg.add(e);
    }
    let wounds = null; if (doll) { const m = woundMaterial(doll, u, stencil); wounds = doll.gores.map(g => { const w = new THREE.SkinnedMesh(g, m); w.bindMode = 'detached'; w.bind(skel, new M4()); w.visible = false; root.add(w); return w; }); }
    root.add(bm, hm, hg); root.traverse(o => { o.frustumCulled = false; if (stencil) o.renderOrder = 12; });
    return { root, head: hg, wounds, show(on) { hm.visible = hg.visible = on; }, pose(k) { for (const m of [bm, hm]) m.bind(k, new M4()); }, wear(geos) { bm.geometry = geos[0]; hm.geometry = geos[1]; } };
  }
  const real = instance(null), refl = instance(reflStencil);
  refl.root.matrixAutoUpdate = false;

  /* ---- posing ----
     One of these per ape that moves by its head and hands: you, and every other player. `faces` are the instances it moves */
  function poser(skeleton, gazeU, faces) {
  const bones = skeleton.bones, own = arms.map(() => ({ tw: 0, curl: [.2, .2, .2] }));
  const mid = new V3(), tq = new Q(), t1 = new V3(), t2 = new V3(), t3 = new V3(), q1 = new Q(), q2 = new Q(), m1 = new M4(), m2 = new M4(), one = new V3(1, 1, 1);
  const inv = new Q(), sway = new V3(), swayV = new V3(); let yaw = 0, gz = 0, first = true, T = 0;
  const gazeT = new THREE.Vector2(), shadow = Array.from({ length: 10 }, () => new THREE.Vector4(0, -9, 0, .1));
  const tips = [new V3(), new V3()]; // index fingertips, world space
  const setBone = (i, p, q, d, s) => {
    const m = bones[i].matrixWorld.compose(p, q, one);
    if (d && Math.abs(s - 1) > 1e-3) { const k = s - 1; m2.set(1 + k * d.x * d.x, k * d.x * d.y, k * d.x * d.z, 0, k * d.x * d.y, 1 + k * d.y * d.y, k * d.y * d.z, 0, k * d.x * d.z, k * d.y * d.z, 1 + k * d.z * d.z, 0, 0, 0, 0, 1); m.multiply(m2); }
  };

  return { tips, shadow,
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
        const H = hands[ai], b = 2 + ai * PER;
        const F = H.fwd, U = t1.copy(H.up).addScaledVector(F, -H.up.dot(F)).normalize().clone(), N = new V3().crossVectors(U, F).multiplyScalar(a.s);
        const Dh = new Q().setFromRotationMatrix(m1.makeBasis(F, U, N).multiply(a.restInv));
        const S = at(a.S, new V3()), W = H.palm.clone().addScaledVector(F, -PALM);
        const to = W.clone().sub(S); let D = to.length(); const dir = to.clone().divideScalar(D || 1);
        // shoulders reach a little before the arm has to stretch
        const reach = Math.max(0, D - .52) * .35, r2 = Math.min(reach, .05); S.addScaledVector(dir, r2); D -= r2;
        const full = (rig.L1 + rig.L2) * .995, st = Math.max(1, D / full), l1 = rig.L1 * st, l2 = rig.L2 * st;
        const pole = new V3(a.s * .75, -.35, .62).applyQuaternion(tq); pole.addScaledVector(N, -.25);
        pole.addScaledVector(dir, -pole.dot(dir)).normalize();
        const c = THREE.MathUtils.clamp((l1 * l1 + D * D - l2 * l2) / (2 * l1 * D), -1, 1), s = Math.sqrt(1 - c * c);
        const E = S.clone().addScaledVector(dir, l1 * c).addScaledVector(pole, l1 * s);
        const du = E.clone().sub(S).normalize(), df = W.clone().sub(E).normalize();
        inv.copy(tq).invert();
        const Du = tq.clone().multiply(q1.setFromUnitVectors(a.d, t2.copy(du).applyQuaternion(inv)));
        const Df = new Q().setFromUnitVectors(t2.copy(a.d).applyQuaternion(Du), df).multiply(Du);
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
          own[ai].curl[i] += (H.curl[i] - own[ai].curl[i]) * (1 - Math.exp(-22 * dt));
          const cu = own[ai].curl[i], A = g.a.clone().sub(a.W).applyQuaternion(Dh).add(W);
          const D1 = Dh.clone().multiply(q1.setFromAxisAngle(g.axis, cu * (i < 2 ? 1.45 : .85)));
          const B = g.b.clone().sub(g.a).applyQuaternion(D1).add(A);
          setBone(b + 5 + i * 2, A, D1);
          setBone(b + 6 + i * 2, B, q2.copy(D1).multiply(q1.setFromAxisAngle(g.axis, cu * (i < 2 ? 1.6 : 1.0))));
        });
        tips[ai].copy(a.dig[0].tip).applyMatrix4(bones[b + 6].matrixWorld);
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
    real, refl, shadow: mine.shadow, tips: mine.tips, update: mine.update, rig, arms, skeleton, poser, instance, makeSkeleton, low: [body.low, head.low], skins: [body.g, head.g], eye: head.meta.eye,
  };
}
