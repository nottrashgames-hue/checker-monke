// How torn flesh looks: the peeling skin edge, the wounds that close each cut, wet meat, bone and blood.
import * as THREE from 'three';
const f3 = v => `vec3(${v.map(x => x.toFixed(5)).join(',')})`, V = '?v=17';
const T = { Float32Array, Int8Array, Uint8Array, Uint16Array };

export async function loadFlesh() {
  const tl = new THREE.TextureLoader(), tex = async (n, srgb) => { const t = await tl.loadAsync(`assets/${n}.webp${V}`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  const [meta, buf, wound, woundN, fibre, fibreN] = await Promise.all([fetch('assets/doll.json' + V).then(r => r.json()), fetch('assets/doll.bin' + V).then(r => r.arrayBuffer()), tex('wound', true), tex('wound_n'), tex('fibre', true), tex('fibre_n')]);
  const geo = (k, list) => { const g = new THREE.BufferGeometry(), at = (a, n, norm) => { const l = meta.layout[`${k}.${a}`]; return l && new THREE.BufferAttribute(new T[l.t](buf, l.o, l.n), n, norm); }; for (const [a, n, norm] of list) { const x = at(a, n, norm); if (x) g.setAttribute(a, x); } g.setIndex(at('index', 1)); return g; };
  // one drawing per joint, so only what is torn costs anything
  const split = (g, joints) => joints.map(j => { const x = new THREE.BufferGeometry(); for (const a in g.attributes) x.setAttribute(a, g.attributes[a]); x.setIndex(g.index); x.setDrawRange(j.first, j.count); return x; });
  const skin = [['position', 3], ['normal', 3, true], ['ao', 1, true], ['palm', 1], ['furPos', 3], ['furNormal', 3, true], ['cut', 4], ['piece', 1], ['flank', 1], ['skinIndex', 4], ['skinWeight', 4, true]];
  return { joints: meta.joints, body: geo('body', skin), head: geo('head', skin), gores: split(geo('gore', [['position', 3], ['normal', 3, true], ['uv', 2], ['skinIndex', 4], ['skinWeight', 4, true], ['aG', 4], ['cut', 4], ['flank', 1]]), [...meta.joints, ...meta.extra]), tex: { uWound: { value: wound }, uWoundN: { value: woundN }, uFibre: { value: fibre }, uFibreN: { value: fibreN } }, glsl: tearGLSL(meta.joints), bend: bendGLSL };
}

/* uTorn, one per joint (neck; right shoulder, elbow, wrist; left): x skin torn 0..1, y metres stretched or -1 once it is
   off, z how far blood has soaked in, w how close to snapping */
const tearGLSL = J => `
  uniform vec4 uTorn[7], uRip, uBroke; uniform vec2 uJaw;
  float opened(float y){ return uRip.y*(1.-smoothstep(uRip.x-.10, uRip.x+.012, y)); }
  float jawF(vec3 p){ float x = min(.060, abs(p.x)/1.13), a = p.y+.0735-3.2*x*x, b = p.z-.012-(p.y+.075)*.62, h = max(.016-abs(a-b),0.)/.016; return max(a,b)+h*h*.004; } // the jaw's edge, as in tools/cut.mjs
  // how far along the jaw's edge a point lies: from the mouth over the cheeks to the hinge (.012), then down round the throat (.10); one side gives first
  float jawS(vec3 p){ return p.z + 2.*max(0., -.075-p.y) - uJaw.y*.012*clamp(p.x/.03, -1., 1.); }
  float jawOpen(vec3 p){ if (uRip.w < .5) return 0.; float o = 1.-smoothstep(uJaw.x-.012, uJaw.x+.004, jawS(p));
    return uRip.y > .5 && uRip.z > .5 && p.x < 0. ? max(o, smoothstep(-.15, -.08, uRip.x)) : o; } // a loose jaw stays with the right half of a split head, and tears off the left
  float throat(vec3 p){ return smoothstep(.004,.022,p.y+.120-.42*(p.z-.05)); } // the neck's edge stays put
  float jIn = 0.; // how far inside the flesh, for the wound's own surface
  float frayed(float x){ return .5 + .22*sin(x*95.) + .16*sin(x*223.+1.7) + .12*sin(x*431.+.6); }
  // the edges of the two big wounds draw back from each other. in: how far inside the flesh
  vec3 lips(vec3 p, float side, float piece, float in_){ float e = exp(-in_/.010); if (piece > 4.5 ? uRip.z > .5 : piece < .5) p.x += side * opened(p.y) * exp(-abs(p.x)/.018) * e * (.002+.014*frayed(p.y+p.z*.7));
    if (uRip.w > .5 && piece > 4.5) { float f = exp(-abs(jawF(p))/.011) * e * frayed(p.x*.8+p.z*.5) * throat(p) * jawOpen(p); p.y += piece > 5.5 ? -.006*f : f*(.005+.012*(1.-smoothstep(-.06,-.02,p.z))); } return p; }
  const vec3 jN[7] = vec3[7](${J.map(j => f3(j.n))}); const vec3 jU[7] = vec3[7](${J.map(j => f3(j.u))}); const vec3 jV[7] = vec3[7](${J.map(j => f3(j.v))});
  const vec3 jA[7] = vec3[7](${J.map(j => f3(j.mid[0]))}); const vec3 jB[7] = vec3[7](${J.map(j => f3(j.mid[1]))}); const vec2 jR[7] = vec2[7](${J.map(j => `vec2(${j.size.map(x => x.toFixed(4))})`)});
  float jag(float x, float s){ x = fract(x + s); return abs(x - .5) * 2.; }
  float ragged(float th, float s){ float a = th / 6.28318; return .28*(.5+.5*sin(th*2.+s*2.1)) + .22*(.5+.5*sin(th*5.+s*3.7)) + .30*pow(jag(a*9.+.35*sin(th*4.+s), s*.37),1.6) + .20*jag(a*23., s*.71); }
  // the split starts at one spot and runs round the limb both ways
  float split(int j, float th){ float T = uTorn[j].x, s = float(j)*1.7+.6, a = abs(atan(sin(th-s), cos(th-s))) / 3.14159; return smoothstep(0., .30, T*1.32 - a - .05*sin(th*7.+s)); }
  // skin shrinks back from the wound, bunching up behind and curling at the lip
  vec3 peel(vec3 p, vec4 cut){ int j = int(cut.x + .5); if (cut.x < -.5 || uTorn[j].x <= 0. || cut.w > .3) return p; float R = jR[j].x, o = split(j, cut.z), side = cut.y > .5 ? 1. : -1., full = uTorn[j].x >= 1. ? 1. : .85;
    float back = o * full * (.04 + .46 * ragged(cut.z, float(j)*3.1 + cut.y*5.3)) * min(R, .075); vec3 rad = jU[j]*cos(cut.z) + jV[j]*sin(cut.z);
    return p + jN[j] * side * back * exp(-cut.w / .055) + rad * o * full * .05 * R * (exp(-cut.w / .014) + .35 * exp(-abs(cut.w-.035)/.018)); }
  float seg(float b){ if (b > 31.5) return 1.; if (b < 1.5 || b > 29.5) return 0.; float k = mod(b-2., 14.); return k<.5?1.:k<3.5?2.:k<10.5?3.:k<11.5?1.5:k<12.5?2.:2.5; }
  // once a joint is off, each half follows its own bones and nothing of the other half's
  vec4 own(vec4 si, float piece, float x){ if (uTorn[0].x >= 1.) for (int c = 0; c < 4; c++) if (si[c] > 29.5 && si[c] < 31.5 || piece > 4.5) si[c] = piece > 4.5 ? 30. : 0.; if (piece > 4.5) return si; float b0 = x > 0. ? 2. : 16.; int j0 = x > 0. ? 1 : 4;
    for (int k = 0; k < 3; k++) { if (uTorn[j0+k].x < 1.) continue; float K = float(k); for (int c = 0; c < 4; c++) { float g = seg(si[c]); if (piece > K+.5 && g < K+.75) si[c] = b0 + (k==0?0.:k==1?1.:4.); if (piece < K+.5 && g > K+.25) si[c] = k==0 ? 0. : k==1 ? (x > 0. ? 32. : 33.) : b0 + 3.; } } return si; }`;

/* uRip: x how far up the split down the middle has come (rest height), y whether there is one, z whether it takes the head
   along, w whether the jaw has come loose. uBroke: which arm bones are snapped (right upper, right lower, left ...) */
const bendGLSL = `
  mat4 bone(float b, vec3 p, float side){
    if (b > 1.5 && b < 29.5 || b > 31.5) { float r = p.x > 0. ? 0. : 1., b0 = 2.+14.*r, k = b > 31.5 ? 0. : mod(b-2.,14.), t = dot(vec3(abs(p.x),p.yz) - vec3(.142,-.215,.072), vec3(.6816,-.7317,0.));
      if (k < .5 && uBroke[int(r)*2] > .5) { float w = smoothstep(.143,.167,t); return getBoneMatrix(b0)*(1.-w) + getBoneMatrix(32.+r)*w; }
      if (k > .5 && k < 3.5 && uBroke[int(r)*2+1] > .5) { float w = smoothstep(.454,.476,t); return getBoneMatrix(b0+2.)*(1.-w) + getBoneMatrix(b0+3.)*w; } // a snapped bone kinks sharply
      return getBoneMatrix(b); }
    float k = b < .5 ? 0. : b < 1.5 ? 1. : b < 30.5 ? 2. : 3.; if (uRip.y < .5 || k > 1.5 && uRip.z < .5) return getBoneMatrix(b);
    float w = opened(p.y); return w <= 0. ? getBoneMatrix(b) : getBoneMatrix(b)*(1.-w) + getBoneMatrix((side > 0. ? 34. : 38.) + k)*w; }
  // where the jaw has not torn loose yet its skin still hangs together with the face, and stretches
  mat4 bm(float b, vec3 p, float side, float piece){
    if (uRip.w < .5 || piece < 4.5) return bone(b, p, side); float g = exp(-abs(jawF(p))/.022 - jIn/.012) * (1.-jawOpen(p)), n = .5*throat(p), k = piece > 5.5 ? 1.-(1.-n)*g : n*g;
    return k <= .001 ? bone(b, p, side) : k >= .999 ? getBoneMatrix(42.) : bone(b, p, side)*(1.-k) + getBoneMatrix(42.)*k; }`;

// light on anything wet: soft red light through the flesh, a tight and a broad shine, and the sky mirrored at the edges
export const wetGLSL = `
  vec3 bump(vec3 n, vec3 v, vec2 uv, vec2 m, float k){ vec3 dx=dFdx(-v), dy=dFdy(-v); vec2 ux=dFdx(uv), uy=dFdy(uv); vec3 a=cross(dy,n), b=cross(n,dx); vec3 t=a*ux.x+b*uy.x, s=a*ux.y+b*uy.y; float l=inversesqrt(max(max(dot(t,t),dot(s,s)),1e-12)); return normalize(n + (t*m.x + s*m.y)*l*k); }
  vec3 wet(vec3 c, vec3 n, vec3 v, float gloss, float ao){ vec3 sun=normalize((viewMatrix*vec4(.4,.8,.45,0.)).xyz), up=normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz), h=normalize(sun+v), r=reflect(-v,n);
    float d=dot(n,sun), nv=max(dot(n,v),0.), nh=max(dot(n,h),0.), fr=.035+.55*pow(1.-nv,5.); vec3 o=c*((.38+.42*dot(n,up)*.5+.21)*ao + max(d,0.)*.95*mix(.55,1.,ao)); o+=c*vec3(1.,.22,.16)*pow(max(0.,(d+.45)/1.45),2.)*.30*ao;
    float s=dot(r,up); vec3 sky=mix(vec3(.05,.10,.04),mix(vec3(.80,.90,.95),vec3(.22,.48,.85),smoothstep(.1,.9,s)),smoothstep(-.06,.10,s)); o+=gloss*ao*(sky*fr*.8 + step(0.,d)*(.95*pow(nh,150.)+.10*pow(nh,22.))); return o; }`;
const HIDE = 'gl_Position = vec4(2.,2.,2.,1.); return;';

export function woundMaterial(F, U, stencil) {
  return new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { ...F.tex, uTorn: U.uTorn, uRip: U.uRip, uBroke: U.uBroke, uJaw: U.uJaw, uNoise: U.uNoise, uTime: U.uTime }, ...stencil, vertexShader: `
    #include <skinning_pars_vertex>
    attribute vec4 aG, cut; attribute float flank; ${F.glsl} ${F.bend} varying vec2 vUv; varying vec3 vN, vV; varying vec4 vK; varying float vTh; uniform float uTime;
    mat4 blend(vec4 si, vec4 w){ return bm(si.x,position,flank,aG.w)*w.x + bm(si.y,position,flank,aG.w)*w.y + bm(si.z,position,flank,aG.w)*w.z + bm(si.w,position,flank,aG.w)*w.w; }
    void main(){ int j = int(cut.x+.5); vec4 T = uTorn[j]; float tag = aG.y, u = aG.z, side = aG.x; if (tag > 4.5 ? (tag < 6. ? uRip.y < .5 || aG.w > 4.5 && uRip.z < .5 || aG.w > 5.5 && uRip.w > .5 : uRip.w < .5) : T.x <= 0.) { // whole joints only: hiding part of a wound would drag its triangles across the view
        ${HIDE} }
      vec3 p = position, W, nn = normal; if (tag > 6.) { jIn = uv.x; vec3 C = side > .5 ? vec3(0.,-.045,-.020) : vec3(0.,-.088,-.040); p = C + (p-C)*(.84+.16*jawOpen(position)); } /* tucked well inside until the skin over it splits */ vK = vec4(tag, u, T.w, T.y < 0. ? 1. : 0.); vTh = cut.z; vUv = uv; float tw = float(j)*1.9 + side*2.6; if (tag < 3.5) vUv = mat2(cos(tw),sin(tw),-sin(tw),cos(tw))*(uv-.5)+.5; else vUv.x += float(j)*.37;
      if (tag < 1.5) p = peel(p, vec4(cut.xyz, 0.));
      if (tag > 4.5 && tag < 6. && u < 2.5) { vec2 C = u < .5 ? vec2(-.36,.07) : u < 1.5 ? vec2(-.018,.06) : vec2(-.098,-.048); p.yz = C + (p.yz-C)*(.94+.06*smoothstep(0.,.06,opened(p.y))); } // keep well inside until it opens
      if (tag > 4.5) { p = lips(p, flank, aG.w, uv.x); vK = vec4(tag, uv, u); vTh = p.y; vUv = tag > 6. ? vec2(p.x*7. + p.z*2., (p.y+p.z)*6.) : p.zy*6.; } else if (j == 0) p = lips(p, flank, aG.w, 0.);
      if (tag > 3.5 && tag < 4.5 && T.x >= 1.) { // the sleeve, pulled out between two halves that no longer share a bone
        float b0 = j < 4 ? 2. : 16.; int k = (j-1) % 3; float ba = j==0||k==0 ? 0. : k==1 ? (j < 4 ? 32. : 33.) : b0+3., bb = j==0 ? 30. : k==0 ? b0 : k==1 ? b0+1. : b0+4.; float hs = j==0 ? flank : j < 4 ? 1. : -1.; mat4 A = bm(ba, jA[j], hs, 0.), B = bm(bb, jB[j], hs, 0.); // on a body torn in two, the half this arm hung from
        vec3 mid = mix(jA[j], jB[j], j==0 ? u : .5), n = jN[j], rad = (p-mid) - n*dot(p-mid,n); vec3 ca = (A*vec4(jA[j]-n*.012,1.)).xyz, cb = (B*vec4(jB[j]+n*.012,1.)).xyz;
        if (T.y >= 0.) { float s = T.y/.05, m = pow(sin(3.14159*u), .8), thin = 1. - (1.-1./sqrt(1.+s*1.5))*m; vec3 c = mix(ca, cb, u) - vec3(0.,.04,0.)*m*min(1.,s*.2)*T.w; vec3 rr = mix(mat3(A)*rad, mat3(B)*rad, u); W = c + rr*thin*(1.+.10*sin(vTh*6.+u*9.)*m); nn = rr; }
        else { bool a = u < .52; float t = a ? u*2. : (1.-u)*2.; mat4 M = a ? A : B; float L = .012 + .055*ragged(vTh, float(j)+side*4.); vec3 q = (a ? jA[j] : jB[j]) + rad*(1.-.30*t*t) + n*(a?1.:-1.)*(t*L-.010); W = (M*vec4(q,1.)).xyz; W.y -= .030*t*t; nn = mat3(M)*(rad + n*(a?1.:-1.)*.02); vK.z = t; }
        vN = (viewMatrix*vec4(nn,0.)).xyz;
      } else { mat4 M = blend(own(skinIndex, aG.w, tag > 4.5 ? position.x : j==0 ? 1. : j<4 ? 1. : -1.), skinWeight); W = (M*vec4(p,1.)).xyz; vN = mat3(viewMatrix)*(mat3(M)*nn); }
      vec4 e = modelViewMatrix*vec4(W,1.); vV = -e.xyz; vN = mat3(modelMatrix)*vec3(0.)+vN; gl_Position = projectionMatrix*e; }`, fragmentShader: `
    uniform sampler2D uWound, uWoundN, uFibre, uFibreN, uNoise; uniform float uTime; varying vec2 vUv; varying vec3 vN, vV; varying vec4 vK; varying float vTh; ${wetGLSL}
    void main(){ vec3 v = normalize(vV), n = normalize(cross(dFdx(vV), dFdy(vV))); if (dot(n,v) < 0.) n = -n; vec3 sn = normalize(vN); if (dot(sn,v) < 0.) sn = -sn; n = normalize(mix(n, sn, .75)); vec3 c; float gloss = 1., ao = 1.;
      float film = texture2D(uNoise, vec2(vUv.x*2.3, vUv.y*1.1 + uTime*.035)).r;
      if (vK.x > 4.5) { // the split body: skin, fat, meat, and a wet hollow with bone in its wall
        float d = vK.y, deep = vK.z, zone = floor(vK.w+.5), a = texture2D(uNoise, vUv*.9).r, b = texture2D(uNoise, vUv*2.7+.3).r; vec4 m = texture2D(uFibreN, vUv*.55); vec3 fib = texture2D(uFibre, vUv*.55).rgb, meat = texture2D(uWound, vUv*.42+.21).rgb; d += (b-.5)*.0022;
        if (vK.x > 6.) { vec4 m2 = texture2D(uFibreN, vUv*vec2(1.7,.8)+.4); vec3 f2 = texture2D(uFibre, vUv*vec2(1.7,.8)+.4).rgb, chunk = texture2D(uWound, vUv*.8+.13).rgb; float lumpy = smoothstep(.40,.62,a+(m2.b-.5)*.5);
          c = mix(vec3(.62,.27,.22), vec3(.70,.44,.17)*(.7+.5*b), smoothstep(.0006,.0014,d)); c = mix(c, mix(f2*vec3(.95,.55,.52), chunk*1.05, lumpy), smoothstep(.0026,.0046,d+(m2.b-.5)*.003)); c *= mix(.45, 1.15, smoothstep(.15,.65,m2.b)); c = mix(c, vec3(.60,.42,.30), smoothstep(.70,.78,b)*.45*smoothstep(.004,.008,d)); c = mix(c, vec3(.030,.001,.003), smoothstep(.034,.052,d)*.94); ao = mix(1.,.30,smoothstep(.012,.050,d)); m = mix(m, m2, .7); }
        else if (zone > 2.5) { c = mix(vec3(.80,.68,.50), vec3(.60,.42,.26), b*.6); c = mix(c, vec3(.30,.012,.012), smoothstep(.42,.60,a+(b-.5)*.5)*.85); gloss = .7; ao = .92; }
        else { c = mix(vec3(.62,.27,.22), vec3(.74,.50,.17)*(.8+.4*b), smoothstep(.0010,.0018,d)); c = mix(c, meat*1.05, smoothstep(.0055,.0070,d));
          if (zone > .5 && zone < 1.5 && vTh > -.030) { float s = smoothstep(.0072,.0080,d)*(1.-smoothstep(.0125,.0135,d))*smoothstep(-.030,-.015,vTh); c = mix(c, mix(vec3(.84,.74,.56), vec3(.52,.20,.14), smoothstep(.50,.68,texture2D(uNoise,vUv*9.).r)*.7), s); gloss = 1.-.4*s; }
          float vein = smoothstep(.045,.0,abs(a-.5+.25*(b-.5))); vec3 lining = mix(mix(vec3(.30,.022,.024), vec3(.50,.13,.11), smoothstep(.35,.7,b)), vec3(.13,.01,.04), vein*.6); if (zone > .5 && vTh < -.02) lining = mix(vec3(.46,.12,.11), vec3(.26,.02,.03), a); c = mix(c, lining, smoothstep(.08,.40,deep)); ao = mix(1., .52, smoothstep(.1,1.,deep)); }
        c = mix(c, vec3(.16,.003,.005), smoothstep(.50,.66,film)*.75); n = bump(n, vV, vUv, (m.rg-.5)*2., 1.1); gloss *= .95; }
      else if (vK.x > 3.5) { float off = vK.w, u = vK.y, reach = off > .5 ? vK.z : pow(sin(3.14159*u), .45), run = mix(1., 3., clamp(vK.z,0.,1.)*(1.-off)); vec2 q = vec2(vUv.x, vUv.y*mix(.55,.9,off)); vec4 m = texture2D(uFibreN, q);
        if (off > .5 && u > .499 && u < .601) discard; float thr = off > .5 ? reach*1.12-.10 : clamp(vK.z*1.25-.08, 0., .90)*reach; if (m.b < thr) discard; float edge = smoothstep(thr, thr+.10, m.b);
        c = texture2D(uFibre, q*vec2(1.,1.)).rgb; c = mix(c*vec3(1.35,.75,.65), c, edge); c *= .72+.5*film; n = bump(n, vV, q, vec2((m.r-.5)*2., (m.g-.5)*2.) + (thr > 0. ? vec2(dFdx(m.b),dFdy(m.b))*(1.-edge)*4. : vec2(0.)), 1.1); ao = mix(.62, 1., edge); }
      else { vec2 q = vK.x < 2.5 ? mix(vUv, vec2(vTh*.48, vK.y*.45), step(1.5, vK.x)) : vUv; bool side = vK.x > 1.5 && vK.x < 2.6; if (side) q = vec2(vTh*.48, vK.y*.22 + .1*sin(vTh*3.)); vec4 m = side ? texture2D(uFibreN, q) : texture2D(uWoundN, vUv); if (side) m.b = .95; c = side ? texture2D(uFibre, q).rgb*.72 : texture2D(uWound, vUv).rgb; vec2 vUv = q; if (vK.x < 1.5) { c = mix(vec3(.62,.27,.22), mix(c, vec3(.62,.36,.10), .45), smoothstep(.18,.34,vK.y)); c = mix(c, vec3(.17,.004,.006), smoothstep(.40,.62,film)*.8); } c *= mix(vec3(1.), vec3(.55,.12,.12), smoothstep(.45,.75,film)*.75); n = bump(n, vV, vUv, (m.rg-.5)*2., 1.5); gloss = m.b; if (side) ao = mix(1., .45, clamp(vK.y,0.,1.)); }
      c *= vec3(.70,.47,.47); gl_FragColor = vec4(wet(c, n, v, gloss, ao), 1.);
      #include <colorspace_fragment>
    }` });
}
// bone, vertebrae and loose meat: sculpted, painted per vertex, smeared with blood
export const boneMaterial = (F, U, stencil) => new THREE.ShaderMaterial({ uniforms: { uNoise: U.uNoise, uFibreN: F.tex.uFibreN }, ...stencil, vertexShader: `
    attribute vec3 color; attribute float ao; attribute vec2 fx; varying vec3 vC, vN, vV, vP; varying vec2 vF; void main(){ vC = pow(color, vec3(2.2)); vF = vec2(ao, fx.x); vP = position + instanceMatrix[3].xyz*0.; vec4 e = modelViewMatrix*instanceMatrix*vec4(position,1.); vV = -e.xyz; vN = mat3(modelViewMatrix)*(mat3(instanceMatrix)*normal); gl_Position = projectionMatrix*e; }`, fragmentShader: `
    uniform sampler2D uNoise, uFibreN; varying vec3 vC, vN, vV, vP; varying vec2 vF; ${wetGLSL}
    void main(){ vec3 v = normalize(vV), n = normalize(vN); if (dot(n,v) < 0.) n = -n; float a = texture2D(uNoise, vP.xy*9.+vP.z*7.).r, b = texture2D(uNoise, vP.zy*4.5+vP.x*3.).r, f = texture2D(uNoise, vP.zy*42.+vP.x*30.).r; vec3 c = vC*(.78+.40*f);
      float blood = smoothstep(.46,.60,b*.6+a*.5); c = mix(c, mix(vec3(.30,.010,.010), vec3(.10,.002,.004), a), blood*.90); vec2 q = vec2(vP.x*14.+vP.z*11., vP.y*9.); n = bump(n, vV, q, (texture2D(uFibreN, q).rg-.5)*2., .45);
      gl_FragColor = vec4(wet(c, n, v, mix(vF.y*.55, 1., blood), vF.x), 1.);
      #include <colorspace_fragment>
    }` });
