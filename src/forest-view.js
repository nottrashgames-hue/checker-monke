// Draws the forest. Nothing here has see-through cut-outs or shadow maps: leaves are real little shapes, light under
// trees and rocks is baked into the ground, and the fog hides everything past 118 m, so only that much is ever drawn.
import * as THREE from 'three';
import { SIZE, CELL, N, HALF, streamX, streamY, streamW } from './forest.js';
import { ground } from './ground.js';
import { TREES, ROCKS, BUSHES } from './forest-models.js';
const V3 = THREE.Vector3, FAR = 118, W = N + 1, CHUNK = 30, SQ = CHUNK / CELL, K = SIZE / CHUNK, lin = h => new THREE.Color(h);
export const FOG = lin('#d0d6dc'), TOP = lin('#e2e9f4');
const TREE_LOD = [16, 38], ROCK_LOD = 16, BUSH_LOD = [8, 24], BUSH_FAR = 58;

const fogGLSL = `
uniform vec3 uFog; uniform vec3 uTop; uniform float uTime;
float fogOf(float d, vec3 w){ float x = d*.0178*(1. + .26*exp(-max(w.y+1.5,0.)*.22) + .10*sin(w.x*.045+uTime*.11)*sin(w.z*.052-uTime*.07)); return 1.-exp(-x*x); }
vec3 skyCol(vec3 d){ return mix(uFog, uTop, smoothstep(.02,.55,d.y)); }
vec3 shown(vec3 c){ c *= 1.5; return c/(1.+c*.30); }`; // bright leaves roll off instead of clipping
const landGLSL = `
uniform highp sampler2D uLand; uniform sampler2D uMask;
float landAt(vec2 p){ vec2 f = clamp((p+${HALF}.)/${CELL}, 0., ${N}.-.0001); ivec2 i = ivec2(f); vec2 u = f-vec2(i); float b = texelFetch(uLand,i+ivec2(1,0),0).r, c = texelFetch(uLand,i+ivec2(0,1),0).r;
  if (u.x+u.y < 1.) { float a = texelFetch(uLand,i,0).r; return a+(b-a)*u.x+(c-a)*u.y; } float d = texelFetch(uLand,i+ivec2(1,1),0).r; return d+(c-d)*(1.-u.x)+(b-d)*(1.-u.y); }
vec4 maskAt(vec2 p){ return texelFetch(uMask, ivec2(clamp((p+${HALF}.)/${CELL}+.5, 0., ${N}.)), 0); }`;
// light from an overcast sky: strongest from straight above, a little from the bright side, a warm bounce off the leaves
const lightGLSL = `vec3 light(vec3 n, float ao){ float u = n.y*.5+.5; return (mix(vec3(.30,.235,.19), vec3(1.02,1.06,1.12), u*u*(3.-2.*u)) + vec3(.34,.33,.31)*max(0., dot(n, vec3(.42,.55,-.72))))*ao; }`;

export async function createForestView(scene, map, U, { mirror = null } = {}) {
  const load = async (name, srgb) => { const t = await new THREE.TextureLoader().loadAsync(`assets/forest/${name}.webp`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  const [litter, litterN, bark, barkN, rock, rockN, moss] = await Promise.all([['litter', 1], ['litter_n'], ['bark', 1], ['bark_n'], ['rock', 1], ['rock_n'], ['moss', 1]].map(a => load(...a)));
  const land = new THREE.DataTexture(map.H, W, W, THREE.RedFormat, THREE.FloatType); land.needsUpdate = true; const mask = new THREE.DataTexture(map.mask, W, W, THREE.RGBAFormat); mask.needsUpdate = true;
  const own = { uFog: { value: FOG }, uTop: { value: TOP }, uTime: U.uTime, uNoise: U.uNoise, uLand: { value: land }, uMask: { value: mask }, uLitter: { value: litter }, uLitterN: { value: litterN }, uBark: { value: bark }, uBarkN: { value: barkN }, uRock: { value: rock }, uRockN: { value: rockN }, uMoss: { value: moss }, uShadow: U.uShadow, uCenter: U.uCenter };
  const M = (vs, fs, defines = {}, extra = {}) => { const m = new THREE.ShaderMaterial({ uniforms: { ...own, ...extra.uniforms }, defines, vertexShader: 'precision highp float; precision highp int;\n' + fogGLSL + landGLSL + vs, fragmentShader: 'precision highp float;\n' + fogGLSL + lightGLSL + fs, ...extra.set }); m.own = true; return m; };
  ground.view = { uniforms: own, vertex: fogGLSL + landGLSL, fragment: fogGLSL + lightGLSL }; // for the blood that lies on it
  // in the mirror: `vP` stays the real place, so only what is in front of the glass may show
  const cut = 'if (uClip.w < 9e8 && dot(vP, uClip.xyz) < uClip.w) discard;', reflected = m => { const r = m.clone(); r.own = true; r.uniforms = { ...m.uniforms, uClip: { value: mirror.plane } }; r.defines = { ...m.defines, CLIPPED: 1 }; Object.assign(r, mirror.stencil); return r; };
  const clip = `\n#ifdef CLIPPED\nuniform vec4 uClip;\n#define CUT ${cut}\n#else\n#define CUT\n#endif\n`;
  const end = `\n#include <colorspace_fragment>\n}`;

  /* ---- the ground: squares of one grid, lifted to the right height by the graphics card ---- */
  const groundVS = `attribute vec3 aAt; varying vec3 vP; varying vec3 vN; varying vec3 vK; varying float vF;
    void main(){ vec2 p = aAt.xy+position.xz; ivec2 i = ivec2((p+${HALF}.)/${CELL}+.5); float h = texelFetch(uLand,i,0).r; vec4 m = texelFetch(uMask,i,0); vec2 s = (m.xy*255.-127.5)/127.; vN = vec3(s.x, sqrt(max(0.,1.-dot(s,s))), s.y); float a = m.w*255.;
      vK = vec3(m.z, a < 127.5 ? a/127. : 0., a > 127.5 ? (a-128.)/127. : 0.); vP = vec3(p.x, h, p.y); vec4 w = modelMatrix*vec4(p.x, h+position.y, p.y, 1.); vF = fogOf(distance(w.xyz,cameraPosition), vP); gl_Position = projectionMatrix*viewMatrix*w; }`;
  const groundFS = clip + `uniform sampler2D uLitter, uLitterN, uMoss, uNoise, uRock; uniform vec4 uShadow[10]; uniform vec3 uCenter; varying vec3 vP; varying vec3 vN; varying vec3 vK; varying float vF;
    void main(){ CUT
      vec2 p = vP.xz; float big = texture2D(uNoise, p*.021).r, mid = texture2D(uNoise, p*.13).r; vec2 a = p*.5, b = vec2(p.x*.829-p.y*.559, p.x*.559+p.y*.829)*.37+.31; float k = smoothstep(.46,.54, mid);
      
      #ifdef COARSE
        vec3 c = texture2D(uLitter, b).rgb;
      #else
        // two layouts of the leaves, swapped in patches so no repeat shows. Only one is ever read
        bool two = k > .5; vec2 uv = two ? b : a, gx = two ? dFdx(b) : dFdx(a), gy = two ? dFdy(b) : dFdy(a); vec3 c = textureGrad(uLitter, uv, gx, gy).rgb;
      #endif
      float lum = dot(c, vec3(.3,.5,.2)); c = mix(vec3(lum)*vec3(1.12,.98,.86), c, .80)*(.72+.62*big)*(.82+.36*mid);
      vec3 n = normalize(vN); float ao = vK.x;
      #ifndef COARSE
        vec3 t = textureGrad(uLitterN, uv, gx, gy).xyz; vec2 s = (t.xy*2.-1.)*1.15; if (two) s = vec2(s.x*.829+s.y*.559, -s.x*.559+s.y*.829); n = normalize(n+vec3(s.x,0.,s.y)); ao *= .45+.55*t.z;
      #endif
      float g = smoothstep(.34,.66, vK.y*.85+(mid-.5)*1.3+(big-.5)*.8+(lum-.05)*-3.2); if (g > .01) { vec3 m = texture2D(uMoss, p*.9).rgb; c = mix(c, m*vec3(.80,.72,.66)*(.6+.6*big), g*.82); }
      if (vK.z > .01) { vec3 mud = texture2D(uRock, p*.8).rgb*vec3(.20,.155,.115)+c*.12; c = mix(c, mud, smoothstep(.05,.7, vK.z+(mid-.5)*.4)); }
      #if !defined(COARSE) && !defined(CLIPPED)
        if (distance(p,uCenter.xz) < 3.5) { float sh = 1.; for (int i=0;i<10;i++){ vec4 q=uShadow[i]; float h=max(q.y-vP.y-q.w*.6,0.), r=q.w*1.25+h*.42; vec2 o=p-q.xz; float z=q.w*1.25/r; sh *= 1.-.50*z*z*smoothstep(1.,.12,length(o)/r); } ao *= sh; }
      #endif
      gl_FragColor = vec4(mix(shown(c*light(n,ao)*2.05), uFog, vF), 1.);${end}`;
  const grid = (step, skirt) => { const g = new THREE.InstancedBufferGeometry(), p = [], ix = [], n = SQ / step, at = new Map(), V = (i, j, d = 0) => { const k = `${i},${j},${d}`; if (!at.has(k)) { at.set(k, p.length / 3); p.push(i * step * CELL, -d, j * step * CELL); } return at.get(k); };
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = V(i, j), b = V(i + 1, j), c = V(i, j + 1), d = V(i + 1, j + 1); ix.push(a, c, b, b, c, d); }
    if (skirt) for (let i = 0; i < n; i++) for (const [a, b, c, d] of [[i, 0, i + 1, 0], [i + 1, n, i, n], [0, i + 1, 0, i], [n, i, n, i + 1]]) { const A = V(a, b), B = V(c, d), C = V(a, b, skirt), D = V(c, d, skirt); ix.push(A, B, C, B, D, C); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.setAttribute('aAt', new THREE.InstancedBufferAttribute(new Float32Array(K * K * 3), 3).setUsage(THREE.DynamicDrawUsage)); g.instanceCount = 0; return g; };
  const add = (g, m, order, to = scene) => { const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.renderOrder = order; o.matrixAutoUpdate = false; to.add(o); return o; };
  const fineMat = M(groundVS, groundFS), coarseMat = M(groundVS, groundFS, { COARSE: 1 }), nearLand = add(grid(1), fineMat, 2), farLand = add(grid(2, .7), coarseMat, 3);

  /* ---- trees, bushes, rocks ---- */
  const inst = `mat4 I = instanceMatrix; vec4 q = I*vec4(position,1.); vP = q.xyz; vN = normalize(mat3(I)*normal); float id = fract(sin(dot(I[3].xz, vec2(12.9898,78.233)))*43758.5453);`;
  const treeVS = `attribute vec3 aK; varying vec3 vP; varying vec3 vN; varying vec4 vK; varying vec2 vUv; varying float vF;
    void main(){ ${inst} float t = uTime*1.1+q.x*.35+q.z*.27; q.xz += vec2(sin(t)+.4*sin(t*2.7+position.y), cos(t*.83)+.3*sin(t*3.1+position.x*3.))*aK.z*.55; vUv = uv; vK = vec4(aK.xy, id, position.y);
      vec4 w = modelMatrix*q; vF = fogOf(distance(w.xyz,cameraPosition), vP); gl_Position = projectionMatrix*viewMatrix*w; }`;
  const treeFS = clip + `uniform sampler2D uBark, uBarkN, uMoss, uNoise; varying vec3 vP; varying vec3 vN; varying vec4 vK; varying vec2 vUv; varying float vF;
    void main(){ CUT
      vec3 n = normalize(vN), c; float ao = vK.y;
      if (vK.x > .5 && vK.x < 1.5) { // a leaf: some of the sky shines through it
        float rib = smoothstep(.05,.0,abs(vUv.x-.5)), v = smoothstep(.10,.0,abs(fract(vUv.y*5.-abs(vUv.x-.5)*3.)-.5)); c = mix(vec3(.150,.290,.045), vec3(.33,.46,.085), fract(vK.z*7.+vK.y*3.7)); c *= 1.+rib*.35+v*.10; c = c*(light(vec3(n.x*.5,abs(n.y)*.6+.4,n.z*.5),1.)*.72+.34)*vK.y; gl_FragColor = vec4(mix(shown(c), uFog, vF*.96), 1.); }
      else {
        vec2 u = vUv*vec2(1.,.80); c = texture2D(uBark, u).rgb; c = mix(vec3(dot(c,vec3(.34))), c, .8); c = mix(vec3(.066,.056,.046), c, .72)*.86;
        #ifdef FINE
          vec3 t = texture2D(uBarkN, u).xyz; vec3 dx = dFdx(vP), dy = dFdy(vP); vec2 ux = dFdx(vUv), uy = dFdy(vUv); vec3 T = dx*uy.y-dy*ux.y, B = dy*ux.x-dx*uy.x; float l = max(dot(T,T),dot(B,B)); if (l > 0.) { float z = inversesqrt(l); vec2 s = (t.xy*2.-1.)*.75; n = normalize(n+(T*s.x+B*s.y)*z*sign(ux.x*uy.y-ux.y*uy.x)); } ao *= .5+.5*t.z;
        #endif
        if (vK.x > 1.5) c = vec3(.30,.20,.115)*(.6+texture2D(uNoise, vUv*vec2(3.,.4)).r*.8);
        c *= .78+.5*vK.z; float m = texture2D(uNoise, vP.xz*.9+vP.y*.31).r, foot = smoothstep(1.3,.0,vK.w)*.55*step(0.,vK.w); float g = smoothstep(.52,.70, m*.7+max(0.,vN.y)*.55+foot*.7-.12); 
        #ifndef COARSE
          if (g > .01) c = mix(c, texture2D(uMoss, vP.xz*1.3+vP.y*.8).rgb, g*.85);
        #endif
        gl_FragColor = vec4(mix(shown(c*light(n,ao)*1.25), uFog, vF), 1.); }${end}`;
  const rockVS = `varying vec3 vP; varying vec3 vN; varying vec4 vK; varying float vF; varying vec3 vL, vLn;
    void main(){ ${inst} float s = length(I[0].xyz); vL = position*s; vLn = normal; vK = vec4(id, q.y-landAt(q.xz), 0., 0.); vec4 w = modelMatrix*q; vF = fogOf(distance(w.xyz,cameraPosition), vP); gl_Position = projectionMatrix*viewMatrix*w; }`;
  const rockFS = clip + `uniform sampler2D uRock, uRockN, uMoss, uNoise; varying vec3 vP; varying vec3 vN; varying vec4 vK; varying float vF; varying vec3 vL, vLn;
    void main(){ CUT
      vec3 n = normalize(vN), a = pow(abs(normalize(vLn)), vec3(4.)); a /= a.x+a.y+a.z; vec3 q = vL*.62+vK.x*vec3(7.3,3.1,5.7); vec3 c = texture2D(uRock,q.zy).rgb*a.x+texture2D(uRock,q.xz).rgb*a.y+texture2D(uRock,q.xy).rgb*a.z; float ao = .42+.58*smoothstep(-.05,.45,vK.y);
      #ifdef FINE
        vec3 tx = texture2D(uRockN,q.zy).xyz, ty = texture2D(uRockN,q.xz).xyz, tz = texture2D(uRockN,q.xy).xyz; vec3 s = vec3(0.,tx.y*2.-1.,tx.x*2.-1.)*a.x+vec3(ty.x*2.-1.,0.,ty.y*2.-1.)*a.y+vec3(tz.x*2.-1.,tz.y*2.-1.,0.)*a.z; n = normalize(n+s*1.35); ao *= .4+.6*(tx.z*a.x+ty.z*a.y+tz.z*a.z);
      #endif
      float m = texture2D(uNoise, vP.xz*.55+vP.y*.4).r, z = texture2D(uNoise, vP.xz*2.3+vP.y*1.7).r; float g = smoothstep(.50,.66, vN.y*.55+(m-.5)*1.2+(z-.5)*.8+(vK.x-.5)*.4+.16); if (g > .01) c = mix(c, texture2D(uMoss, vP.xz*1.2+vP.y*.7).rgb*1.05, g);
      c *= .75+.5*vK.x; c = mix(c*vec3(.55,.48,.40), c, smoothstep(-.02,.20,vK.y+(z-.5)*.2)); gl_FragColor = vec4(mix(shown(c*light(n,ao)*1.02), uFog, vF), 1.);${end}`;
  const near = M(treeVS, treeFS, { FINE: 1 }), midM = M(treeVS, treeFS), farM = M(treeVS, treeFS, { COARSE: 1 }, { set: { side: THREE.DoubleSide } }), rockNear = M(rockVS, rockFS, { FINE: 1 }), rockFar = M(rockVS, rockFS);
  const crowd = (list, models, mats, orders, caps) => { // every copy's matrix in one array; only the ones in view are handed over
    const all = new Float32Array(list.length * 16), m = new THREE.Matrix4(), s = new V3(), p = new V3(); list.forEach((o, i) => { m.compose(p.set(o.x, o.y, o.z), o.q, s.setScalar(o.s)).toArray(all, i * 16); o.no = i; });
    const sets = models.map((x, v) => x.lods.map((g, l) => { const I = new THREE.InstancedMesh(g, mats[l], Math.min(caps[l], list.filter(o => o.v === v).length || 1)); I.instanceMatrix.setUsage(THREE.DynamicDrawUsage); I.count = 0; I.visible = false; I.frustumCulled = false; I.matrixAutoUpdate = false; I.renderOrder = orders[l]; scene.add(I); return I; })); return { all, sets };
  };
  const trees = crowd(map.trees, TREES, [near, midM, farM], [0, 1, 4], [90, 260, 900]), bushes = crowd(map.bushes, BUSHES, [near, midM, farM], [0, 1, 4], [90, 260, 700]), rocks = crowd(map.rocks, ROCKS, [rockNear, rockFar], [1, 1.5], [120, 600]);
  const put = (C, o, l) => { const I = C.sets[o.v][l]; if (I.count < I.instanceMatrix.count) { const a = I.instanceMatrix.array, s = o.no * 16, d = I.count++ * 16; for (let k = 0; k < 16; k++) a[d + k] = C.all[s + k]; } };

  /* ---- loose leaves and grass close by. They live in a square that wraps round the camera, all on the graphics card ---- */
  const strew = (geo, count, S, vs, fs, order) => { const g = new THREE.InstancedBufferGeometry(); for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]); g.setIndex(geo.index); const a = new Float32Array(count * 4); let t = 9; const R = () => (t = t * 16807 % 2147483647) / 2147483647; for (let i = 0; i < a.length; i += 4) { a[i] = R() * S; a[i + 1] = R() * S; a[i + 2] = R(); a[i + 3] = R(); } g.setAttribute('aR', new THREE.InstancedBufferAttribute(a, 4)); g.instanceCount = count;
    return add(g, M(`attribute vec4 aR; uniform vec3 uCenter; varying vec3 vP; varying vec3 vN; varying vec4 vK; varying vec2 vUv; varying float vF; void main(){ vec2 at = aR.xy+${S.toFixed(1)}*floor((uCenter.xz-aR.xy)/${S.toFixed(1)}+.5); float away = distance(at,uCenter.xz)/${(S / 2).toFixed(1)}, size = smoothstep(1.,.72,away); vec4 m = maskAt(at); float code = m.w*255., damp = code < 127.5 ? code/127. : 0., wet = code > 127.5 ? 1. : 0.; vec2 s = (m.xy*255.-127.5)/127.; vec3 up = vec3(s.x, sqrt(max(0.,1.-dot(s,s))), s.y); vUv = uv; vec3 p = position; ${vs} vP = p; vF = fogOf(distance(p,cameraPosition), p); gl_Position = projectionMatrix*viewMatrix*vec4(p,1.); }`, `varying vec3 vP; varying vec3 vN; varying vec4 vK; varying vec2 vUv; varying float vF; void main(){ vec3 n = normalize(vN), c; ${fs} gl_FragColor = vec4(mix(shown(c), uFog, vF), 1.);${end}`, {}, { set: { side: THREE.DoubleSide } }), order); };
  const lg = new THREE.BufferGeometry(); { const O = [[0, -.12, 0], [.03, 0, 0], [.20, .16, .05], [.27, .38, .085], [.25, .60, .08], [.13, .84, .03], [0, 1, -.03]], p = [], uv = [], ix = [], rib = [[0, -.12, .02], [0, .2, 0], [0, .5, -.015], [0, .78, 0]]; O.forEach(([x, y, z]) => { p.push(x, z, y - .45); uv.push(x, y); }); O.slice(1, 6).forEach(([x, y, z]) => { p.push(-x, z * .7, y - .45); uv.push(-x, y); }); rib.forEach(([x, y, z]) => { p.push(x, z, y - .45); uv.push(x, y); }); const r = 12; for (const o of [[0, 1, 2, 3, 4, 5, 6], [0, 7, 8, 9, 10, 11, 6]]) ix.push(o[1], o[2], r + 1, o[2], o[3], r + 1, o[3], r + 2, r + 1, o[3], o[4], r + 2, o[4], o[5], r + 2, o[5], r + 3, r + 2, o[5], o[6], r + 3, o[0], o[1], r + 1); lg.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); lg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); lg.setIndex(ix); }
  const leaves = strew(lg, 1500, 15, `
      float a = aR.z*6.2832, b = (aR.w-.5)*1.1, sz = (.055+.055*fract(aR.w*17.3))*size*(1.-wet); p.y *= .6+2.2*fract(aR.z*31.7); p.x *= .85+.5*fract(aR.z*13.1); vec3 nn = normalize(vec3(-p.x*.9, 1., -p.z*.35)); mat2 r = mat2(cos(a),-sin(a),sin(a),cos(a)); mat2 t = mat2(cos(b),-sin(b),sin(b),cos(b)); p.xy = t*p.xy; nn.xy = t*nn.xy; p.xz = r*p.xz; nn.xz = r*nn.xz; p *= sz; p.y += dot(p.xz, -up.xz/up.y)+.008+abs(b)*.18*sz; vN = normalize(nn+vec3(up.x,0.,up.z)); p += vec3(at.x, landAt(at), at.y); vK = vec4(aR.zw, m.z, 0.);`, `
      float t = fract(vK.x*91.7), u = fract(vK.y*57.3); c = t < .30 ? vec3(.36,.150,.050) : t < .55 ? vec3(.250,.105,.045) : t < .74 ? vec3(.42,.235,.105) : t < .86 ? vec3(.135,.062,.034) : t < .95 ? vec3(.60,.30,.055) : vec3(.36,.30,.22); c *= .7+.6*u;
      float rib = smoothstep(.022,.006,abs(vUv.x)), v = smoothstep(.16,.02,abs(fract(vUv.y*8.-abs(vUv.x)*9.)-.5)); c *= 1.-rib*.35-v*.05; if (!gl_FrontFacing) { n = -n; c = mix(c, vec3(dot(c,vec3(.4))), .3)*1.15; } c *= light(normalize(n+vec3(0.,.35,0.)), .35+.65*vK.z)*1.25;`, 1.8);
  const gg = new THREE.BufferGeometry(); { const p = [], uv = [], ix = []; let t = 5; const R = () => (t = t * 16807 % 2147483647) / 2147483647; for (let i = 0; i < 9; i++) { const a = R() * 6.28, r = R() * .05, x = Math.cos(a) * r, z = Math.sin(a) * r, h = .10 + R() * .16, b = .03 + R() * .10, w = .0032, c = Math.cos(a), s = Math.sin(a), k = p.length / 3; for (const [y, f, q] of [[0, 0, 1], [.55, .3, .8], [1, 1, 0]]) for (const e of q ? [-1, 1] : [0]) { p.push(x + c * b * f - s * w * e * q, y * h, z + s * b * f + c * w * e * q); uv.push(e, y); } ix.push(k, k + 1, k + 2, k + 1, k + 3, k + 2, k + 2, k + 3, k + 4); } gg.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); gg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); gg.setIndex(ix); }
  const grass = strew(gg, 1100, 18, `
      float a = aR.z*6.2832, sz = (.7+.9*aR.w)*size*smoothstep(.42,.75,damp+(aR.w-.5)*.3); mat2 r = mat2(cos(a),-sin(a),sin(a),cos(a)); p.xz = r*p.xz; p *= sz; p.xz += sin(uTime*1.6+at.x*2.+at.y)*.010*uv.y*uv.y; p += vec3(at.x, landAt(at)-.006, at.y); vN = up; vK = vec4(aR.zw, m.z, 0.);`, `c = mix(vec3(.030,.055,.014), vec3(.165,.235,.050), vUv.y)*(.7+.6*vK.y); c = mix(c, vec3(.26,.20,.09), step(.8,vK.x)*.7); c *= light(n, .4+.6*vK.z)*1.4;`, 1.7);

  /* ---- the stream ---- */
  const wg = new THREE.BufferGeometry(); { const p = [], ix = [], A = 6, n = Math.floor((SIZE - 24) / .75); for (let j = 0; j <= n; j++) { const z = j * .75 - HALF + 12, x = streamX(z), s = streamX(z + .5) - streamX(z - .5), l = 1 / Math.sqrt(1 + s * s), w = streamW(z) + 1.3; for (let i = 0; i <= A; i++) { const o = (i / A * 2 - 1) * w; p.push(x + o * l, streamY(z), z - o * s * l); } if (j) { const b = p.length / 3 - A - 1, a = b - A - 1; for (let i = 0; i < A; i++) ix.push(a + i, b + i, a + i + 1, a + i + 1, b + i, b + i + 1); } } wg.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); wg.setIndex(ix); }
  const waterMat = M(`varying vec3 vP; varying float vF, vD; void main(){ vP = position; vD = position.y-landAt(position.xz); vec4 w = modelMatrix*vec4(position,1.); vF = fogOf(distance(w.xyz,cameraPosition), vP); gl_Position = projectionMatrix*viewMatrix*w; }`, `uniform sampler2D uNoise, uRock, uRockN; varying vec3 vP; varying float vF, vD;
    void main(){ if (vD < -.02) discard; vec3 dx = dFdx(vP), dy = dFdy(vP); float fall = 1.-abs(normalize(cross(dx,dy)).y); vec2 p = vP.xz; vec2 r1 = texture2D(uRockN, p*vec2(.62,.40)-vec2(.02,.13)*uTime).xy*2.-1., r2 = texture2D(uRockN, vec2(p.x*.9+p.y*.3,p.y*.55-p.x*.3)*1.4-vec2(-.03,.21)*uTime).xy*2.-1.; float b = texture2D(uNoise, p*vec2(1.3,.62)-vec2(0.,uTime*.23)).r;
      vec2 w = (r1+r2)*(.30+fall*.8); vec3 n = normalize(vec3(w.x, 1., w.y)), v = normalize(cameraPosition-vP); float f = .04+.90*pow(1.-max(0.,dot(n,v)),3.); vec3 r = reflect(-v,n);
      float trunks = smoothstep(.42,.54, texture2D(uNoise, vec2(r.x/(abs(r.z)+.3)*.8+p.x*.02, .3)).r)*smoothstep(.9,.35,r.y); vec3 sky = mix(skyCol(r)*.88, vec3(.085,.080,.070), trunks*.6); sky += vec3(.55,.58,.62)*smoothstep(.10,.24, w.x*.6+w.y+(b-.5)*.25);
      vec3 bed = texture2D(uRock, (p+n.xz*vD*1.2)*.9).rgb*vec3(.36,.29,.18)*exp(-max(vD,0.)*5.)*light(vec3(0.,1.,0.),1.)*1.4+vec3(.012,.010,.006);
      float foam = smoothstep(.03,.30,fall)*smoothstep(.42,.60,b+r1.x*.5)+smoothstep(.035,.0,vD)*smoothstep(.52,.62,b)*.25; vec3 c = mix(bed, sky, f); c = mix(c, vec3(.72,.76,.78), foam*.7); float al = smoothstep(-.02,.03,vD); gl_FragColor = vec4(mix(c, uFog, vF), al);${end}`, {}, { set: { transparent: true, depthWrite: false } });
  const water = add(wg, waterMat, .2); wg.computeBoundingSphere();

  /* ---- the sky ---- */
  const skyVS = `varying vec3 vD; void main(){ vD = mat3(uTurn)*position; vec4 p = projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.); gl_Position = p.xyww; }`, skyFS = `uniform sampler2D uNoise; varying vec3 vD; void main(){ vec3 d = normalize(vD); vec3 c = skyCol(d); float y = max(d.y,.0); c *= 1.+(texture2D(uNoise, d.xz/(y+.5)*.16+uTime*.0008).r-.5)*.11*smoothstep(.05,.4,y); gl_FragColor = vec4(c,1.);${end}`;
  const skyG = new THREE.SphereGeometry(100, 24, 16), turn = { value: new THREE.Matrix4() }; { const m = M('uniform mat4 uTurn;' + skyVS, skyFS, {}, { uniforms: { uTurn: turn }, set: { side: THREE.BackSide, depthWrite: false } }); add(skyG, m, 6); }

  /* ---- everything else in the game is given the same fog ---- */
  scene.fog = new THREE.FogExp2(FOG, .0186);
  const fogLine = 'gl_FragColor.rgb = mix(gl_FragColor.rgb, forestFog, 1.-exp(-pow(.0186/gl_FragCoord.w,2.)));\n#include <colorspace_fragment>';
  const patch = function (s) { if (this.own || this.blending === THREE.AdditiveBlending || !s.fragmentShader.includes('#include <colorspace_fragment>')) return; s.fragmentShader = `const vec3 forestFog = vec3(${FOG.toArray().map(x => x.toFixed(5))});\n` + s.fragmentShader.replace('#include <colorspace_fragment>', fogLine); };
  THREE.ShaderMaterial.prototype.onBeforeCompile = patch; THREE.ShaderMaterial.prototype.customProgramCacheKey = function () { return this.own ? 'forest' : this.blending === THREE.AdditiveBlending ? 'glow' : 'fogged'; };

  /* ---- what is in view ---- */
  const chunks = Array.from({ length: K * K }, (_, k) => ({ x: k % K * CHUNK - HALF, z: Math.floor(k / K) * CHUNK - HALF, t: [], r: [], b: [], lo: 1e9, hi: -1e9 })), chunkAt = o => chunks[Math.min(K - 1, Math.floor((o.z + HALF) / CHUNK)) * K + Math.min(K - 1, Math.floor((o.x + HALF) / CHUNK))];
  for (const o of map.trees) chunkAt(o).t.push(o); for (const o of map.rocks) chunkAt(o).r.push(o); for (const o of map.bushes) chunkAt(o).b.push(o);
  for (const c of chunks) { const a = Math.round((c.x + HALF) / CELL), b = Math.round((c.z + HALF) / CELL); for (let j = 0; j <= SQ; j += 4) for (let i = 0; i <= SQ; i += 4) { const h = map.H[(b + j) * W + a + i]; c.lo = Math.min(c.lo, h); c.hi = Math.max(c.hi, h); } c.ball = new THREE.Sphere(new V3(c.x + CHUNK / 2, (c.lo + c.hi) / 2, c.z + CHUNK / 2), Math.hypot(CHUNK * .71, (c.hi - c.lo) / 2 + 1) + 2.5); c.tall = new THREE.Sphere(new V3(c.x + CHUNK / 2, (c.lo + c.hi) / 2 + 12, c.z + CHUNK / 2), Math.hypot(CHUNK * .71 + 4, (c.hi - c.lo) / 2 + 14)); }
  const fr = new THREE.Frustum(), pm = new THREE.Matrix4(), eye = new V3(), look = new V3(), lastEye = new V3(1e9, 0, 0), lastLook = new V3(), wide = new THREE.Matrix4(), stats = { fills: 0 };
  const sets = [...trees.sets, ...bushes.sets, ...rocks.sets].flat(), sent = a => { a.clearUpdateRanges(); a.addUpdateRange(0, a.used); a.needsUpdate = true; };
  let detail = 1; // below 1 the lighter shapes start closer to you
  function fill() {
    stats.fills++; const less = 1 / detail; leaves.geometry.instanceCount = Math.round(1500 * detail); grass.geometry.instanceCount = Math.round(1100 * detail); for (const I of sets) I.count = 0; let nN = 0, nF = 0; const A = nearLand.geometry.attributes.aAt, B = farLand.geometry.attributes.aAt; const seen = [];
    for (const c of chunks) { const dx = Math.max(c.x - eye.x, 0, eye.x - c.x - CHUNK), dz = Math.max(c.z - eye.z, 0, eye.z - c.z - CHUNK), d = Math.hypot(dx, dz); if (d < FAR && fr.intersectsSphere(c.tall)) seen.push([d, c]); } seen.sort((a, b) => a[0] - b[0]);
    for (const [d, c] of seen) {
      if (fr.intersectsSphere(c.ball)) { if (d < 24) A.setXYZ(nN++, c.x, c.z, 0); else B.setXYZ(nF++, c.x, c.z, 0); }
      for (const o of c.t) { const q = Math.hypot(o.x - eye.x, o.z - eye.z); if (q < FAR) put(trees, o, q * less < TREE_LOD[0] ? 0 : q * less < TREE_LOD[1] ? 1 : 2); }
      if (d < 90) for (const o of c.r) { const q = Math.hypot(o.x - eye.x, o.z - eye.z); if (q * less < 12 + o.s * 85) put(rocks, o, q * less < ROCK_LOD ? 0 : 1); }
      if (d < BUSH_FAR) for (const o of c.b) { const q = Math.hypot(o.x - eye.x, o.z - eye.z); if (q * less < (o.v === 3 ? 34 : BUSH_FAR)) put(bushes, o, q * less < BUSH_LOD[0] ? 0 : q * less < BUSH_LOD[1] ? 1 : 2); }
    }
    nearLand.geometry.instanceCount = nN; farLand.geometry.instanceCount = nF; nearLand.visible = nN > 0; farLand.visible = nF > 0; A.used = nN * 3; B.used = nF * 3; sent(A); sent(B); for (const I of sets) { I.visible = I.count > 0; if (I.count) { I.instanceMatrix.used = I.count * 16; sent(I.instanceMatrix); } }
  }
  const view = {
    modest: false, stats, water, leaves, grass, FOG,
    // a headset draws everything twice, on a small chip, so it gets the lighter shapes sooner
    set light(on) { const k = on ? .7 : 1; if (k !== detail) { detail = k; lastEye.set(1e9, 0, 0); } },
    // cam: the camera, or both eyes' shared one in a headset
    update(cam, force) {
      cam.updateMatrixWorld?.(); eye.setFromMatrixPosition(cam.matrixWorld); look.set(0, 0, -1).transformDirection(cam.matrixWorld);
      if (!force && eye.distanceToSquared(lastEye) < 1.2 && look.dot(lastLook) > .9945) return; lastEye.copy(eye); lastLook.copy(look);
      wide.copy(cam.projectionMatrix); wide.elements[0] *= .78; wide.elements[5] *= .74; fr.setFromProjectionMatrix(pm.multiplyMatrices(wide, cam.matrixWorldInverse)); fill(); // wider than the picture, so turning never shows a gap
    },
  };

  /* ---- the same again in the mirror, which never moves: a fixed handful of what stands in front of it ---- */
  if (mirror) {
    const G = new THREE.Group(); G.matrixAutoUpdate = false; G.matrix.copy(mirror.matrix); G.matrixWorldNeedsUpdate = true; scene.add(G); const at = mirror.at, front = (x, z, m) => x * mirror.plane.x + z * mirror.plane.z > mirror.plane.w + m;
    const g = grid(2, .7), a = g.attributes.aAt; let n = 0; for (const c of chunks) if (Math.hypot(c.x + 15 - at.x, c.z + 15 - at.z) < 85 && [[0, 0], [30, 0], [0, 30], [30, 30]].some(([i, j]) => front(c.x + i, c.z + j, 0))) a.setXYZ(n++, c.x, c.z, 0); g.instanceCount = n; const twin = (g, m) => add(g, reflected(m), 12, G); twin(g, coarseMat);
    const m = new THREE.Matrix4(), copies = (list, models, C, mats, pick) => models.forEach((x, v) => x.lods.forEach((geo, l) => { const L = list.filter(o => o.v === v && front(o.x, o.z, -.5) && pick(Math.hypot(o.x - at.x, o.z - at.z), o) === l); if (!L.length) return; const I = new THREE.InstancedMesh(geo, reflected(mats[l]), L.length); L.forEach((o, i) => I.setMatrixAt(i, m.fromArray(C.all, o.no * 16))); I.frustumCulled = false; I.matrixAutoUpdate = false; I.renderOrder = 12; G.add(I); }));
    copies(map.trees, TREES, trees, [near, midM, farM], d => d < 13 ? 1 : d < 70 ? 2 : -1); copies(map.rocks, ROCKS, rocks, [rockNear, rockFar], (d, o) => d < 5 + o.s * 50 ? 1 : -1); copies(map.bushes, BUSHES, bushes, [near, midM, farM], d => d < 7 ? 1 : d < 28 ? 2 : -1); view.reflection = G; view.skyIn = M('uniform mat4 uTurn;' + `varying vec3 vD; void main(){ vec4 w = modelMatrix*vec4(position,1.); vD = mat3(uTurn)*(w.xyz-cameraPosition); gl_Position = projectionMatrix*viewMatrix*w; gl_Position.z = gl_Position.w*.99999; }`, skyFS, {}, { uniforms: { uTurn: { value: mirror.matrix } }, set: { ...mirror.stencil, depthFunc: THREE.AlwaysDepth } });
  }
  return view;
}
