// How torn flesh looks: the skin's edge and the wound under a loose jaw, wet meat, bone and blood.
import * as THREE from 'three';
const f3 = v => `vec3(${v.map(x => x.toFixed(5)).join(',')})`, V = '?v=21';
const T = { Float32Array, Int8Array, Uint8Array, Uint16Array };

export async function loadFlesh() {
  const tl = new THREE.TextureLoader(), tex = async (n, srgb) => { const t = await tl.loadAsync(`assets/${n}.webp${V}`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  const [meta, buf, wound, woundN, fibre, fibreN] = await Promise.all([fetch('assets/doll.json' + V).then(r => r.json()), fetch('assets/doll.bin' + V).then(r => r.arrayBuffer()), tex('wound', true), tex('wound_n'), tex('fibre', true), tex('fibre_n')]);
  const geo = (k, list) => { const g = new THREE.BufferGeometry(), at = (a, n, norm) => { const l = meta.layout[`${k}.${a}`]; return l && new THREE.BufferAttribute(new T[l.t](buf, l.o, l.n), n, norm); }; for (const [a, n, norm] of list) { const x = at(a, n, norm); if (x) g.setAttribute(a, x); } g.setIndex(at('index', 1)); return g; };
  // one drawing per joint, so only what is torn costs anything
  const split = (g, joints) => joints.map(j => { const x = new THREE.BufferGeometry(); for (const a in g.attributes) x.setAttribute(a, g.attributes[a]); x.setIndex(g.index); x.setDrawRange(j.first, j.count); return x; });
  const skin = [['position', 3], ['normal', 3, true], ['ao', 1, true], ['palm', 1], ['furPos', 3], ['furNormal', 3, true], ['cut', 4], ['piece', 1], ['flank', 1], ['skinIndex', 4], ['skinWeight', 4, true]];
  return { joints: meta.joints, body: geo('body', skin), head: geo('head', skin), gores: split(geo('gore', [['position', 3], ['normal', 3, true], ['uv', 2], ['skinIndex', 4], ['skinWeight', 4, true], ['aG', 4], ['cut', 4], ['flank', 1]]), [...meta.joints, ...meta.extra]), tex: { uWound: { value: wound }, uWoundN: { value: woundN }, uFibre: { value: fibre }, uFibreN: { value: fibreN } }, glsl: tearGLSL, bend: bendGLSL };
}

const tearGLSL = `
  uniform vec4 uRip, uBroke; uniform vec2 uJaw;
  float jawF(vec3 p){ float x = min(.060, abs(p.x)/1.13), a = p.y+.0735-3.2*x*x, b = p.z-.012-(p.y+.075)*.62, h = max(.016-abs(a-b),0.)/.016; return max(a,b)+h*h*.004; } // the jaw's edge, as in tools/cut.mjs
  // how far along the jaw's edge a point lies: from the mouth over the cheeks to the hinge (.012), then down round the throat (.10); one side gives first
  float jawS(vec3 p){ return p.z + 2.*max(0., -.075-p.y) - uJaw.y*.012*clamp(p.x/.03, -1., 1.); }
  float jawOpen(vec3 p){ return uRip.w < .5 ? 0. : 1.-smoothstep(uJaw.x-.012, uJaw.x+.004, jawS(p)); }
  float throat(vec3 p){ return smoothstep(.004,.022,p.y+.120-.42*(p.z-.05)); } // the neck's edge stays put
  float jIn = 0.; // how far inside the flesh, for the wound's own surface
  float frayed(float x){ return .5 + .22*sin(x*95.) + .16*sin(x*223.+1.7) + .12*sin(x*431.+.6); }
  // the edges of the wound under a loose jaw draw back from each other. in: how far inside the flesh
  vec3 lips(vec3 p, float side, float piece, float in_){ if (uRip.w > .5 && piece > 4.5) { float e = exp(-in_/.010); float f = exp(-abs(jawF(p))/.011) * e * frayed(p.x*.8+p.z*.5) * throat(p) * jawOpen(p); p.y += piece > 5.5 ? -.006*f : f*(.005+.012*(1.-smoothstep(-.06,-.02,p.z))); } return p; }`;

/* uRip.w: whether the jaw has come loose. uBroke: which arm bones are snapped (right upper, right lower, left ...) */
const bendGLSL = `
  // which two bones carry this skin, and how much of the second. Only then are the matrices read: choosing between whole matrices took some graphics drivers minutes to prepare
  vec3 pick(float b, vec3 p, float piece){
    vec3 o = vec3(b, b, 0.);
    if (b > 1.5 && b < 29.5 || b > 31.5) { float r = p.x > 0. ? 0. : 1., b0 = 2.+14.*r, k = b > 31.5 ? 0. : mod(b-2.,14.), t = dot(vec3(abs(p.x),p.yz) - vec3(.142,-.215,.072), vec3(.6816,-.7317,0.)); vec2 broke = r < .5 ? uBroke.xy : uBroke.zw;
      if (k < .5 && broke.x > .5) o = vec3(b0, 32.+r, smoothstep(.143,.167,t));
      if (k > .5 && k < 3.5 && broke.y > .5) o = vec3(b0+2., b0+3., smoothstep(.454,.476,t)); } // a snapped bone kinks sharply
    // where the jaw has not torn loose yet its skin still hangs together with the face, and stretches
    if (uRip.w > .5 && piece > 4.5) { float g = exp(-abs(jawF(p))/.022 - jIn/.012) * (1.-jawOpen(p)), n = .5*throat(p); o = vec3(b, 42., piece > 5.5 ? 1.-(1.-n)*g : n*g); }
    return o; }
  mat4 bm(float b, vec3 p, float side, float piece){ vec3 o = pick(b, p, piece); mat4 A = getBoneMatrix(o.x); if (o.z > .001) A = A*(1.-o.z) + getBoneMatrix(o.y)*o.z; return A; }`;

// light on anything wet: soft red light through the flesh, a tight and a broad shine, and the sky mirrored at the edges
export const wetGLSL = `
  vec3 bump(vec3 n, vec3 v, vec2 uv, vec2 m, float k){ vec3 dx=dFdx(-v), dy=dFdy(-v); vec2 ux=dFdx(uv), uy=dFdy(uv); vec3 a=cross(dy,n), b=cross(n,dx); vec3 t=a*ux.x+b*uy.x, s=a*ux.y+b*uy.y; float l=inversesqrt(max(max(dot(t,t),dot(s,s)),1e-12)); return normalize(n + (t*m.x + s*m.y)*l*k); }
  vec3 wet(vec3 c, vec3 n, vec3 v, float gloss, float ao){ vec3 sun=normalize((viewMatrix*vec4(.4,.8,.45,0.)).xyz), up=normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz), h=normalize(sun+v), r=reflect(-v,n);
    float d=dot(n,sun), nv=max(dot(n,v),0.), nh=max(dot(n,h),0.), fr=.035+.55*pow(1.-nv,5.); vec3 o=c*((.38+.42*dot(n,up)*.5+.21)*ao + max(d,0.)*.95*mix(.55,1.,ao)); o+=c*vec3(1.,.22,.16)*pow(max(0.,(d+.45)/1.45),2.)*.30*ao;
    float s=dot(r,up); vec3 sky=mix(vec3(.10,.075,.05),mix(vec3(.80,.84,.88),vec3(.55,.62,.72),smoothstep(.1,.9,s)),smoothstep(-.06,.10,s)); o+=gloss*ao*(sky*fr*.8 + step(0.,d)*(.95*pow(nh,150.)+.10*pow(nh,22.))); return o; }`;
const HIDE = 'gl_Position = vec4(2.,2.,2.,1.); return;';

export function woundMaterial(F, U, stencil) {
  return new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { ...F.tex, uRip: U.uRip, uBroke: U.uBroke, uJaw: U.uJaw, uNoise: U.uNoise, uTime: U.uTime }, ...stencil, vertexShader: `
    #include <skinning_pars_vertex>
    attribute vec4 aG; attribute float flank; ${F.glsl} ${F.bend} varying vec2 vUv; varying vec3 vN, vV; varying vec4 vK; uniform float uTime;
    mat4 blend(vec4 si, vec4 w){ return bm(si.x,position,flank,aG.w)*w.x + bm(si.y,position,flank,aG.w)*w.y + bm(si.z,position,flank,aG.w)*w.z + bm(si.w,position,flank,aG.w)*w.w; }
    void main(){ if (uRip.w < .5 || aG.y < 6.) { ${HIDE} }
      jIn = uv.x; vec3 C = aG.x > .5 ? vec3(0.,-.045,-.020) : vec3(0.,-.088,-.040), p = lips(C + (position-C)*(.84+.16*jawOpen(position)), flank, aG.w, uv.x); // tucked well inside until the skin over it splits
      vK = vec4(aG.y, uv, aG.z); vUv = vec2(p.x*7. + p.z*2., (p.y+p.z)*6.); mat4 M = blend(skinIndex, skinWeight); vec3 W = (M*vec4(p,1.)).xyz; vN = mat3(viewMatrix)*(mat3(M)*normal);
      vec4 e = modelViewMatrix*vec4(W,1.); vV = -e.xyz; gl_Position = projectionMatrix*e; }`, fragmentShader: `
    uniform sampler2D uWound, uWoundN, uFibre, uFibreN, uNoise; uniform float uTime; varying vec2 vUv; varying vec3 vN, vV; varying vec4 vK; ${wetGLSL}
    void main(){ vec3 v = normalize(vV), n = normalize(cross(dFdx(vV), dFdy(vV))); if (dot(n,v) < 0.) n = -n; vec3 sn = normalize(vN); if (dot(sn,v) < 0.) sn = -sn; n = normalize(mix(n, sn, .75)); vec3 c; float gloss = 1., ao = 1.;
      float film = texture2D(uNoise, vec2(vUv.x*2.3, vUv.y*1.1 + uTime*.035)).r;
      { // skin, fat, meat
        float d = vK.y, a = texture2D(uNoise, vUv*.9).r, b = texture2D(uNoise, vUv*2.7+.3).r; vec4 m = texture2D(uFibreN, vUv*.55); vec3 fib = texture2D(uFibre, vUv*.55).rgb; d += (b-.5)*.0022;
        { vec4 m2 = texture2D(uFibreN, vUv*vec2(1.7,.8)+.4); vec3 f2 = texture2D(uFibre, vUv*vec2(1.7,.8)+.4).rgb, chunk = texture2D(uWound, vUv*.8+.13).rgb; float lumpy = smoothstep(.40,.62,a+(m2.b-.5)*.5);
          c = mix(vec3(.62,.27,.22), vec3(.70,.44,.17)*(.7+.5*b), smoothstep(.0006,.0014,d)); c = mix(c, mix(f2*vec3(.95,.55,.52), chunk*1.05, lumpy), smoothstep(.0026,.0046,d+(m2.b-.5)*.003)); c *= mix(.45, 1.15, smoothstep(.15,.65,m2.b)); c = mix(c, vec3(.60,.42,.30), smoothstep(.70,.78,b)*.45*smoothstep(.004,.008,d)); c = mix(c, vec3(.030,.001,.003), smoothstep(.034,.052,d)*.94); ao = mix(1.,.30,smoothstep(.012,.050,d)); m = mix(m, m2, .7); }
        c = mix(c, vec3(.16,.003,.005), smoothstep(.50,.66,film)*.75); n = bump(n, vV, vUv, (m.rg-.5)*2., 1.1); gloss *= .95; }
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
