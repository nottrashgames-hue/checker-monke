// Shots carve real holes. The skin's shader follows the line of sight on into the body wherever a wound has opened it, and draws
// what is there: skin, fat, muscle, bone and organs, out of the volumes tools/anatomy.mjs bakes. Every wearer has a set of wounds.
import * as THREE from 'three';
const V3 = THREE.Vector3, V = '?v=23'; export const MAX = 16;
const f3 = v => `vec3(${v.map(x => x.toFixed(6)).join(',')})`;

export async function loadInsides() {
  const load = async name => { const [m, b] = await Promise.all([fetch(`assets/in_${name}.json${V}`).then(r => r.json()), fetch(`assets/in_${name}.bin${V}`).then(r => new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())]); const t = new THREE.Data3DTexture(new Uint8Array(b), ...m.n); t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 4; t.needsUpdate = true; return { t, m }; };
  const [head, trunk, arm] = await Promise.all(['head', 'trunk', 'arm'].map(load)), N = 64, a = new Uint8Array(N ** 3 * 4); let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  [8, 16, 32].forEach((p, c) => { const L = Float32Array.from({ length: p ** 3 }, rnd), at = (i, j, k) => L[i % p + (j % p) * p + (k % p) * p * p], e = t => t * t * (3 - 2 * t), m = (a, b, t) => a + (b - a) * t; for (let k = 0; k < N; k++) for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const u = i / N * p, v = j / N * p, w = k / N * p, I = u | 0, J = v | 0, K = w | 0, x = e(u - I), y = e(v - J), z = e(w - K); a[(i + j * N + k * N * N) * 4 + c] = 255 * m(m(m(at(I, J, K), at(I + 1, J, K), x), m(at(I, J + 1, K), at(I + 1, J + 1, K), x), y), m(m(at(I, J, K + 1), at(I + 1, J, K + 1), x), m(at(I, J + 1, K + 1), at(I + 1, J + 1, K + 1), x), y), z); } }); for (let i = 3; i < a.length; i += 4) a[i] = rnd() * 255;
  const n = new THREE.Data3DTexture(a, N, N, N); n.minFilter = n.magFilter = THREE.LinearFilter; n.wrapS = n.wrapT = n.wrapR = THREE.RepeatWrapping; n.needsUpdate = true;
  return { uniforms: { uInH: { value: head.t }, uInT: { value: trunk.t }, uInA: { value: arm.t }, uN3: { value: n } }, meta: { head: head.m, trunk: trunk.m, arm: arm.m } };
}

const vecs = () => ({ value: Array.from({ length: MAX }, () => new THREE.Vector4()) });
// A: where, and how wide. B: which way in, and how deep. C: which way blood runs over the skin, times how far; a seed.
// D: how much more bone and organs hold out than flesh does, crater or bullet hole, and how far the blood around it reaches. uOff: where each arm ends, and which arm is all there is
export const woundUniforms = () => ({ uW: { value: 0 }, uWA: vecs(), uWB: vecs(), uWC: vecs(), uWD: vecs(), uOff: { value: new V3(9, 9, 0) } });

export const armGLSL = `const vec3 SH=vec3(.142,-.215,.072), AD=vec3(.6816036551,-.7317215709,0.), AN=vec3(-.7317215709,-.6816036551,0.);
  vec3 armSpace(vec3 p){ vec3 r=vec3(abs(p.x),p.yz)-SH; return vec3(dot(r,AN),dot(r,AD),r.z); }`;
// where an arm has come off its skin is drawn up into a cap just past the end, for the inside to be seen through
export const capGLSL = `uniform vec3 uOff; ${armGLSL}
  vec3 capped(vec3 p){ float off = p.x>0. ? uOff.x : uOff.y; if (abs(uOff.z)<.5 && off>5.) return p; vec3 a=armSpace(p); float s = p.x>0. ? 1. : -1.;
    if (abs(uOff.z)>.5) { float e=off-.05; if (s*uOff.z<0. || length(a.xz)>.105) a=vec3(0.,e,0.); else if (a.y<e) a.y=e; else return p; s=sign(uOff.z); } else { if (a.y<off+.05 || length(a.xz)>.105) return p; a.y=off+.05; }
    a.xz*=min(1.,.078/max(1e-4,length(a.xz))); vec3 q=SH+AN*a.x+AD*a.y+vec3(0.,0.,a.z); q.x*=s; return q; }`;

export const woundGLSL = (head, meta) => { const vol = (t, m, p) => `textureLod(${t}, ((${p}-${f3(m.lo)})/${m.h.toFixed(6)}+.5)/${f3(m.n)}, 0.)`, cell = (t, m, p) => `texelFetch(${t}, ivec3(clamp((${p}-${f3(m.lo)})/${m.h.toFixed(6)}+.5, vec3(0.), ${f3(m.n.map(n => n - 1))})), 0).a`; return `
  uniform highp sampler3D uN3, ${head ? 'uInH' : 'uInT, uInA'}; uniform int uW; uniform vec4 uWA[${MAX}], uWB[${MAX}], uWC[${MAX}], uWD[${MAX}]; uniform vec3 uOff; varying vec3 vRay, vSunR, vUpR, vNr; ${armGLSL}
  vec4 sn(vec3 p){ p=mat3(.36,.48,-.8,-.8,.6,0.,.48,.64,.6)*p; p+=.017*sin(p.yzx*41.)+.007*sin(p.zxy*97.); p=p*64.+.5; vec3 i=floor(p), f=p-i; f=f*f*(3.-2.*f); return textureLod(uN3,(i+f-.5)/64.,0.); } // smooth, so nothing shows its grid
  vec4 A0,A1,A2,A3,B0,B1,B2,B3,D0,D1,D2,D3; float gArm=0., gOff=9., gHit=0.; int gId=0;
  vec4 deep(vec3 p){ vec4 a; ${head ? `a = ${vol('uInH', meta.head, 'p')};` : `if (gArm>.5) { vec3 q=armSpace(p); a = ${vol('uInA', meta.arm, 'q')}; } else a = ${vol('uInT', meta.trunk, 'p')};`} return vec4(a.x*.064-.056, a.yz*.024-.012, 0.); }
  int kindAt(vec3 p){ float a; ${head ? `a = ${cell('uInH', meta.head, 'p')};` : `if (gArm>.5) { vec3 q=armSpace(p); a = ${cell('uInA', meta.arm, 'q')}; } else a = ${cell('uInT', meta.trunk, 'p')};`} return int(a*255.+.5); }
  float bore(vec3 p, vec4 A, vec4 B, float n){ vec3 q=p-A.xyz; float s=clamp(dot(q,B.xyz),-.06,B.w), k=max(0.,s)/B.w; return length(q-B.xyz*s)-A.w*(1.-.45*k*k)+n*min(A.w*.62,.0165); }
  // how far outside the hole a point is: for flesh, for bone, for organs
  vec3 hole(vec3 p){ vec4 z=sn(p*10.5), y=textureLod(uN3,p*3.6+.37,0.); float n=(y.r-.5)*1.25+(z.r-.5)*1.05+(z.g-.5)*.8+(z.b-.5)*.40; vec3 c=vec3(9.); float d;
    d=bore(p,A0,B0,n); c=min(c,vec3(d,d+D0.x,d+D0.y)); d=bore(p,A1,B1,n); c=min(c,vec3(d,d+D1.x,d+D1.y)); d=bore(p,A2,B2,n); c=min(c,vec3(d,d+D2.x,d+D2.y)); d=bore(p,A3,B3,n); c=min(c,vec3(d,d+D3.x,d+D3.y));
    ${head ? '' : `if (gOff<5.) { vec3 as=armSpace(p); float t=as.y; d=(abs(uOff.z)>.5 ? t-gOff : max(gOff-t, length(as.xz)-.100))+n*.030; c=min(c,vec3(d,d+.026+(z.b-.5)*.026,d+.010)); }`} return c; }
  vec3 solid(vec3 p, vec4 a){ vec3 c=hole(p); return max(a.xyz,-c); }
  float field(vec3 p){ vec3 s=solid(p,deep(p)); vec4 z=sn(p*32.); return min(s.x+(z.g-.5)*.0016+(z.b-.5)*.0008,min(s.y+(z.b-.5)*.0003,s.z+(z.g-.5)*.0004)); }
  void near4(vec3 p){ A0=A1=A2=A3=vec4(0.,9.,0.,.001); B0=B1=B2=B3=vec4(0.,1.,0.,.01); D0=D1=D2=D3=vec4(0.); vec4 e=vec4(9.); ${head ? '' : 'vec3 as=armSpace(p); gArm=step(.075,as.y)*step(.19,abs(p.x)); gOff = p.x>0. ? uOff.x : uOff.y;'}
    for (int k=0;k<${MAX};k++) { if (k>=uW) break; vec4 A=uWA[k], B=uWB[k], D=uWD[k]; vec3 q=p-A.xyz; float s=clamp(dot(q,B.xyz),-.06,B.w), d=length(q-B.xyz*s)-A.w; if (d>.05) continue;
      if (d<e.x) { e=vec4(d,e.xyz); A3=A2;B3=B2;D3=D2; A2=A1;B2=B1;D2=D1; A1=A0;B1=B0;D1=D0; A0=A;B0=B;D0=D; } else if (d<e.y) { e=vec4(e.x,d,e.yz); A3=A2;B3=B2;D3=D2; A2=A1;B2=B1;D2=D1; A1=A;B1=B;D1=D; } else if (d<e.z) { e=vec4(e.xy,d,e.z); A3=A2;B3=B2;D3=D2; A2=A;B2=B;D2=D; } else if (d<e.w) { e.w=d; A3=A;B3=B;D3=D; } } }
  // light on wet things. n, v, sun and up in any one space
  vec3 wetLit(vec3 c, vec3 n, vec3 v, vec3 sun, vec3 up, float gloss, float ao){ vec3 h=normalize(sun+v), r=reflect(-v,n); float d=dot(n,sun), nv=max(dot(n,v),0.), nh=max(dot(n,h),0.), fr=.04+.6*pow(1.-nv,5.), s=dot(r,up);
    vec3 o=c*((.62+.30*dot(n,up))*ao+max(d,0.)*.95*mix(.35,1.,ao)); o+=c*vec3(1.,.25,.18)*pow(max(0.,(d+.45)/1.45),2.)*.35*ao; vec3 sky=mix(vec3(.10,.075,.05),mix(vec3(.82,.85,.88),vec3(.60,.66,.74),smoothstep(.1,.9,s)),smoothstep(-.08,.12,s));
    return o+gloss*mix(.25,1.,ao)*(sky*fr*.85+step(0.,d)*(1.1*pow(nh,170.)+.13*pow(nh,24.))); }
  // the inside of a wound, seen from p along r. w is 0 when there is only air
  vec4 innards(vec3 o, vec3 r){ float t=.0004; vec3 p=o, s=vec3(0.); vec4 a=vec4(0.); bool hit=false;
    for (int i=0;i<34;i++) { p=o+r*t; a=deep(p); if (a.x>.0066 && t>.010 || t>.26) return vec4(0.); s=solid(p,a); float d=min(s.x,min(s.y,s.z)); if (d<.0005) { hit=true; gHit=t; break; } t+=max(d*.86,.0008); }
    vec3 k=vec3(1.,-1.,0.)*.0010, n=normalize(k.xyy*field(p+k.xyy)+k.yyx*field(p+k.yyx)+k.yxy*field(p+k.yxy)+k.xxx*field(p+k.xxx)); vec3 v=-r; if (dot(n,v)<0.) n=normalize(n-v*dot(n,v)*1.05); vec3 q=p-n*.0012; int id=kindAt(q), org=id&15, bt=(id>>4)&3; bool lined=(id&64)!=0;
    vec3 c=hole(p), g; vec4 z1=sn(p*8.5), z2=sn(p*27.), z3=sn(p*vec3(75.,19.,75.)+z1.xyz*.3); float gloss=1., e=-a.x, open=D0.z>.5 ? max(A0.w,.012) : max(A0.w*.75,.0026);
    if (gOff<5.) open=.05; float ao=1./(1.+pow(t/(open*2.1),2.)); float soak=.5;
    if (s.y<=s.x+.0002 && s.y<=s.z+.0002) { // bone: ivory outside, a hard white ring and red marrow where it is broken across
      float in1=-a.y; bool cut=-c.y>a.y-.0002; g=mix(vec3(.80,.70,.52),vec3(.62,.48,.31),z1.g*.8); if (bt==2) { g=vec3(.62,.66,.66); soak=.35; }
      if (cut && bt==0) g=mix(g*1.05, mix(vec3(.30,.030,.020),vec3(.52,.20,.10),step(.52,z2.b)), smoothstep(.0012,.0026,in1+(z2.g-.5)*.0012)); soak*=1.05; gloss=.6; }
    else if (s.z<=s.x+.0002) { soak=.32; vec3 vein=vec3(.30,.02,.04);
      if (org==1) { vec3 w=p*190.+(z1.xyz-.5)*7.; float f=abs(sin(w.x+1.7*sin(w.y*.8))*.5+sin(w.y*1.1+1.6*sin(w.z*.9))*.5+sin(w.z+1.5*sin(w.x*.7))*.3), sul=smoothstep(.0,.42,f); g=mix(vec3(.34,.045,.045),mix(vec3(.78,.50,.42),vec3(.70,.36,.31),z1.r),sul); ao*=mix(.55,1.,sul); g=mix(g,vein,smoothstep(.70,.78,z2.r)*.6); if (-c.z>a.z-.0002) g=mix(g,mix(vec3(.80,.62,.52),vec3(.52,.10,.09),z1.g),.6); }
      else if (org==2) { g=mix(vec3(.62,.20,.20),vec3(.36,.06,.07),smoothstep(.35,.7,z1.r)); g*=.75+.5*z2.b; g=mix(g,vec3(.12,.03,.04),smoothstep(.66,.76,z2.r)*.5); }
      else if (org==3) { g=mix(vec3(.30,.022,.022),vec3(.62,.42,.18),smoothstep(.60,.72,z1.r)); g=mix(g,vein*.6,smoothstep(.64,.70,z2.r)); }
      else if (org==4) { g=vec3(.17,.024,.016)*(.8+.5*z1.g); soak=.12; }
      else if (org==5) g=mix(vec3(.66,.34,.28),vec3(.50,.16,.15),z1.g);
      else if (org==6||org==7) { g=org==6?mix(vec3(.72,.36,.31),vec3(.60,.22,.20),z1.g):mix(vec3(.56,.26,.20),vec3(.42,.17,.13),z1.g); g=mix(g,vein,smoothstep(.61,.67,z2.r)*.65); g=mix(g,vec3(.72,.52,.22),smoothstep(.70,.80,z1.r)*.7); if (-c.z>a.z-.0002) g*=vec3(.55,.42,.35); }
      else if (org==8) g=mix(vec3(.55,.17,.16),vec3(.68,.28,.25),z2.b);
      else if (org==9) g=mix(vec3(.60,.19,.18),vec3(.42,.06,.07),z1.r);
      else if (org==10) g=vec3(.50,.05,.04); else if (org==11) g=vec3(.74,.62,.42); else g=vec3(.60,.52,.46); }
    else { // flesh, layer by layer
      if (c.x>.0025 && !lined && a.x>-.0012) return vec4(0.); // out through the other side: that is somebody's skin, drawn on its own
      float fat=${head ? '.0052' : 'mix(.0125,.0068,gArm)'}*(.7+.6*z1.r), ed=e+(z2.g-.5)*.0016; vec3 mus=mix(vec3(.17,.006,.008),vec3(.46,.050,.040),smoothstep(.25,.75,z3.g*.6+z3.b*.4)); mus=mix(mus,vec3(.62,.36,.28),smoothstep(.70,.80,z3.r)*.55); mus=mix(mus,vec3(.60,.42,.17),smoothstep(.70,.78,z1.g)*.5);
      vec3 yel=mix(vec3(.60,.36,.13),vec3(.46,.13,.06),smoothstep(.25,.62,z2.g)); g=mus; soak=.46; if (!lined) { g=mix(yel,mus,smoothstep(fat-.0012,fat+.0012,ed)); g=mix(vec3(.60,.27,.21),g,smoothstep(.0012,.0021,ed)); soak=mix(.42,.48,smoothstep(fat-.001,fat+.001,ed)); } else { g=mix(vec3(.40,.055,.055),mus,smoothstep(.0005,.0022,e)); gloss=1.2; } }
    bool dryish=s.y<=s.x+.0002 && s.y<=s.z+.0002; if (dryish) { soak+=.06; g=mix(g,vec3(.46,.07,.045),.25*z1.b+.35*smoothstep(.45,.75,z2.r)); } float film=smoothstep(.0,dryish?.30:.09,soak*1.12-(z1.r*.55+z2.g*.45)+.10*smoothstep(.0,.06,t)); g=mix(g,mix(vec3(.21,.004,.005),vec3(.060,.001,.002),z2.r),film*.93); gloss=mix(gloss,1.25,film);
    if (D0.z<.5 && gOff>5.) { g=mix(g,vec3(.10,.004,.005),.72); g*=mix(1.,.25,smoothstep(.0,.008,t)); gloss*=.5; }
    return vec4(wetLit(g,n,v,normalize(vSunR),normalize(vUpR),gloss*(.25+.75*ao),ao),1.); }

  // what a shot does to the skin around it. raw flesh, blood lying on it, blood running down, powder; h is how proud it all stands
  float gWet=0.; vec3 gG=vec3(0.); // gG: how the surface slopes, in the rest pose
  float lumps(vec3 p){ vec4 a=sn(p*8.5), b=sn(p*26.); return (a.r-.5)*.85+(a.g-.5)*.65+(b.r-.5)*.40+(b.g-.5)*.28; }
  vec3 around(vec3 c0, vec3 p, float skinK, vec3 nr){ vec3 c=c0; bool any=false; for (int k=0;k<${MAX};k++) { if (k>=uW) break; vec3 q=p-uWA[k].xyz; float far=uWD[k].w*1.35+uWA[k].w+length(uWC[k].xyz)+.01; if (dot(q,q)<far*far) { any=true; break; } } if (!any) return c;
    vec4 z1=sn(p*8.5), z2=sn(p*26.); float n=lumps(p), e=.0009; vec3 gn=(vec3(lumps(p+vec3(e,0.,0.)),lumps(p+vec3(0.,e,0.)),lumps(p+vec3(0.,0.,e)))-n)/e; float bl=0., thick=0., raw=0., scab=0.;
    for (int k=0;k<${MAX};k++) { if (k>=uW) break; vec4 A=uWA[k], B=uWB[k], C=uWC[k], D=uWD[k]; vec3 q=p-A.xyz; float L=length(C.xyz), far=D.w*1.35+A.w+L; if (dot(q,q)>far*far || dot(nr,B.xyz)>.35) continue; float big=step(.5,D.z), al=dot(q,B.xyz); vec3 rv=q-B.xyz*clamp(al,-.06,.02); float r=length(rv)-A.w; rv/=max(1e-5,r+A.w);
      float bruise=1.-smoothstep(.0,mix(.013,.050,big),r+n*.012); c=mix(c,c*vec3(.55,.24,.34),bruise*.7*skinK);
      raw=max(raw,big*(1.-smoothstep(.16,.44,r/(A.w*1.1)+n*.75))); scab=max(scab,(1.-big)*(1.-smoothstep(.0012,.0030,r+n*.0030)));
      float X=1.-r/D.w-.40-n*1.45, w=smoothstep(.0,.07,X); bl=max(bl,w); thick=max(thick,w*clamp(X*1.6,0.,1.)); float u=clamp(X/.22,0.,1.); gG+=(1.-u)*step(0.,X)*(-1.45*gn-rv/D.w)*.0085; // thick at the rim, where it has crept to and set
      if (L>.002) { vec3 g=C.xyz/L, s=normalize(cross(nr,g)+vec3(1e-5)); float dn=dot(q,g), la=dot(q,s), wd=mix(.02,A.w*.62,big), i=big*clamp(floor(la/wd+.5),-2.,2.), hs=fract(sin(i*37.7+C.w*91.3)*4375.85), le=L*mix(1.,.35+.65*hs,big), wob=(sn(vec3(dn*4.5,C.w+i*.31,.4)).r-.5)*.017*smoothstep(0.,.03,dn), y=la-i*wd-wob, wi=(.0019+.0012*hs+.0010*smoothstep(.012,.0,abs(dn-le+.004)))*(.75+.5*z1.g), pastEnd=max(0.,dn-le), x=length(vec2(y,pastEnd)); float dr=(1.-smoothstep(wi*.82,wi,x))*step(0.,dn); bl=max(bl,dr); thick=max(thick,dr*(.70-.35*x/wi)); gG-=dr*s*y/(wi*wi)*.0016; }
      if (big>.5 && r<.10) { vec3 v=p*260., f=fract(v)-.5; float ho=textureLod(uN3,(floor(v)+.5)/64.,0.).a, sp=1.-smoothstep(.10,.32,length(f)+(1.-ho)*.25); c=mix(c,vec3(.018,.014,.018),sp*step(.80+.17*smoothstep(.02,.10,r),ho)*.85); } }
    vec3 meat=mix(vec3(.085,.003,.004),vec3(.34,.040,.032),smoothstep(.38,.66,z2.r*.55+z1.b*.45)); meat=mix(meat,vec3(.56,.22,.16),smoothstep(.62,.70,z2.g)*.45); c=mix(c,meat,raw*.97); c=mix(c,vec3(.115,.018,.014),scab*.9);
    vec3 bc=mix(vec3(.31,.010,.009),vec3(.070,.001,.003),smoothstep(.05,.70,thick+(z1.r-.5)*.9)); bl*=1.-raw*smoothstep(.46,.60,z2.b*.5+z1.g*.5)*.8; c=mix(c,bc,bl*mix(.90,.98,thick)); gWet=max(gWet,max(bl,max(raw,scab*.5))); gG+=raw*gn*.0052*(1.-bl*.5); return c; }`; };

/* ---- one wearer's wounds ---- */
export class Wounds {
  constructor(u) { this.u = u; this.list = []; }
  clear() { this.list.length = 0; this.u.uW.value = 0; this.u.uOff.value.set(9, 9, 0); }
  get worn() { return this.list.length > 0 || this.u.uOff.value.x < 5 || this.u.uOff.value.y < 5; }
  // { p, dir (inwards), R, depth, bone, organ, crater, reach }. One that falls on another makes it bigger; when all are used the nearest takes it in
  add(w) {
    let near = null, gap = 9; for (const o of this.list) { const d = o.p.distanceTo(w.p) - (o.crater ? o.R * .6 : 0); if (d < gap) { gap = d; near = o; } }
    if (near && (this.list.length >= MAX || near.crater && w.crater && gap < 0)) { const o = near, k = w.R ** 2 / (w.R ** 2 + o.R ** 2); o.p.lerp(w.p, k); o.dir.lerp(w.dir, k).normalize(); o.R = Math.min(.062, Math.hypot(o.R, w.R * .8)); o.depth = Math.min(.20, Math.max(o.depth, w.depth) + (w.crater ? .025 : 0)); o.bone = Math.min(o.bone, w.bone) * (w.crater ? .7 : 1); o.organ = Math.min(o.organ, w.organ) * (w.crater ? .8 : 1); o.crater ||= w.crater; o.reach = Math.min(.17, Math.max(o.reach, w.reach) + .01); this.write(); return o; }
    w = { ...w, p: w.p.clone(), dir: w.dir.clone().normalize(), run: new V3(), to: w.crater ? .10 + Math.random() * .07 : .03 + Math.random() * .08, seed: w.seed ?? Math.random(), len: 0 }; this.list.push(w); this.write(); return w;
  }
  write() { const u = this.u; u.uW.value = this.list.length; this.list.forEach((w, i) => { u.uWA.value[i].set(w.p.x, w.p.y, w.p.z, w.R); u.uWB.value[i].set(w.dir.x, w.dir.y, w.dir.z, w.depth); u.uWC.value[i].set(w.run.x * w.len, w.run.y * w.len, w.run.z * w.len, w.seed); u.uWD.value[i].set(w.bone, w.organ, w.crater ? 1 : 0, w.reach); }); }
  // blood creeps down over the skin; `down(w, out)` is which way that is in the rest pose
  flow(dt, down) { let more = false; for (const w of this.list) if (w.len < w.to) { down(w, tmp); if (w.len) w.run.lerp(tmp, Math.min(1, dt * 1.5)).normalize(); else w.run.copy(tmp); w.len = Math.min(w.to, w.len + dt * .035 * (1.15 - w.len / w.to)); more = true; } if (more) this.write(); }
}
const tmp = new V3();
