// Blood on the ground. Every drop and pool is stamped into a small map of how deep the blood lies, so what touches runs together.
// The map is then laid over the land: blood fills the gaps between the leaves first, shines while it is wet, and dries brown from the edges.
import * as THREE from 'three';
import { ground } from './ground.js';
const TILE = 3, PAD = .06, SPAN = TILE + PAD * 2, PX = 768, TILES = 6, EACH = 500, LIFE = 120, FADE = 12, MOST = 700; // metres, pixels, seconds

export function createBlood(scene, { renderer, refl, stencil }) {
  const list = [], tiles = [], view = ground.view; let clock = 0;
  // shapes: 0 a pool, 1 a drop that fell, 2 a smear
  const q = new THREE.InstancedBufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); q.setIndex([0, 1, 2, 0, 2, 3]); const A = ['a0', 'a1'].map(k => { const a = new THREE.InstancedBufferAttribute(new Float32Array(EACH * 4), 4).setUsage(THREE.DynamicDrawUsage); q.setAttribute(k, a); return a; });
  const stampMat = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, transparent: true, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, uniforms: { uAt: { value: new THREE.Vector2() } }, vertexShader: `
      attribute vec4 a0, a1; uniform vec2 uAt; varying vec2 vQ; varying vec4 vK; void main(){ vQ=position.xy; vK=a1; float c=cos(a1.x), s=sin(a1.x); vec2 p=position.xy*a0.zw; p=vec2(p.x*c-p.y*s,p.x*s+p.y*c)+a0.xy; gl_Position=vec4((p-uAt)/${SPAN.toFixed(3)}*2.-1.,0.,1.); }`, fragmentShader: `
      varying vec2 vQ; varying vec4 vK; void main(){ float kind=floor(vK.y), seed=fract(vK.y)*61.3, a=atan(vQ.y,vQ.x), h; vec2 q=vQ;
        if (kind<.5) { float r=.72+.10*sin(a*2.+seed)+.07*sin(a*3.+seed*2.3)+.05*sin(a*5.-seed*1.7)+.03*sin(a*9.+seed*3.1); h=1.-smoothstep(.30,1.,length(q)/r); }
        else if (kind<1.5) { q.y*=1.+.55*q.x; float r=.60+.05*sin(a*5.+seed), k=9.+floor(fract(seed)*6.); r+=.34*pow(.5+.5*sin(a*k+seed*2.+sin(a*2.+seed)*2.),7.)*fract(sin(floor((a+3.1416)/6.2832*k)*12.9+seed)*437.5); h=1.-smoothstep(.45,1.,length(q)/r); }
        else { float y=q.y*4.+seed, i=floor(y), f=fract(y), s=mix(fract(sin(i*12.9)*437.5),fract(sin((i+1.)*12.9)*437.5),f*f*(3.-2.*f)); h=(1.-smoothstep(.45,.95,abs(q.y)))*(1.-smoothstep(.35+.55*s,.60+.40*s,abs(q.x)))*(.35+.75*s); }
        h*=vK.z; gl_FragColor=vec4(h,h*vK.w,0.,0.); }` });
  const stampScene = new THREE.Scene(), stamps = new THREE.Mesh(q, stampMat), eye = new THREE.Camera(); stamps.frustumCulled = false; stampScene.add(stamps);

  const S = 4, pos = [], ix = []; for (let j = 0; j <= S; j++) for (let i = 0; i <= S; i++) pos.push(i * TILE / S, 0, j * TILE / S); for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const a = j * (S + 1) + i, b = a + 1, c = a + S + 1; ix.push(a, c, b, b, c, c + 1); } // the same triangles as the land under it
  const sheet = new THREE.BufferGeometry(); sheet.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); sheet.setIndex(ix);
  const look = (tile, extra) => new THREE.ShaderMaterial({ ...extra, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4, uniforms: { ...view.uniforms, uBlood: { value: tile.rt.texture }, uAt: { value: tile.at } }, vertexShader: `precision highp float; precision highp int; ${view.vertex} uniform vec2 uAt; varying vec3 vP, vN, vE; varying float vF;
      void main(){ vec2 p=position.xz+uAt; vP=vec3(p.x,landAt(p),p.y); vec4 m=maskAt(p); vec2 s=(m.xy*255.-127.5)/127.; vN=vec3(s.x,sqrt(max(0.,1.-dot(s,s))),s.y); vec4 w=modelMatrix*vec4(vP+vec3(0.,.005,0.),1.); vE=transpose(mat3(modelMatrix))*(cameraPosition-w.xyz); vF=fogOf(length(vE),vP); gl_Position=projectionMatrix*viewMatrix*w; }`, fragmentShader: `precision highp float; ${view.fragment} uniform sampler2D uBlood, uLitterN, uNoise; uniform vec2 uAt; varying vec3 vP, vN, vE; varying float vF;
      vec2 at(vec2 p){ return texture2D(uBlood,(p-uAt+${PAD.toFixed(3)})/${SPAN.toFixed(3)}).rg; }
      void main(){ vec2 p=vP.xz; float mid=texture2D(uNoise,p*.13).r; vec2 a=p*.5, b=vec2(p.x*.829-p.y*.559,p.x*.559+p.y*.829)*.37+.31; bool two=mid>.5; vec2 uv=two?b:a, gx=two?dFdx(b):dFdx(a), gy=two?dFdy(b):dFdy(a); // the same leaves as in forest-view.js
        vec3 t=textureGrad(uLitterN,uv,gx,gy).xyz; vec2 s=(t.xy*2.-1.)*1.15; if (two) s=vec2(s.x*.829+s.y*.559,-s.x*.559+s.y*.829);
        float n1=texture2D(uNoise,p*1.7).r, n2=texture2D(uNoise,p*1.7+.37).r, n3=texture2D(uNoise,p*9.).r, n4=texture2D(uNoise,p*9.+.61).r; vec2 q=p+(vec2(n1,n2)-.5)*.045+(vec2(n3,n4)-.5)*.016+s*.004; // it creeps along the leaves
        vec2 B=at(q); float H=B.x+(n3-.5)*.10*smoothstep(.02,.2,B.x), L=t.z*.34; if (H<.03) discard;
        float coat=smoothstep(.05,.13,H), pool=smoothstep(L+.06,L+.15,H), deep=clamp((H-L-.08)/.75,0.,1.), wetness=clamp(B.y/max(B.x,1e-4),0.,1.), dry=smoothstep(.15,.75,1.-wetness-deep*.30+(n1-.5)*.35);
        float e=.006; vec2 g=vec2(at(q+vec2(e,0.)).x-at(q-vec2(e,0.)).x,at(q+vec2(0.,e)).x-at(q-vec2(0.,e)).x)/(2.*e);
        vec2 slope=s*(1.-pool*.94)-clamp(g*.016,-.55,.55)*(1.-smoothstep(.15,.6,deep))*pool; vec3 n=normalize(normalize(vN)+vec3(slope.x,0.,slope.y)), v=normalize(vE);
        float clot=smoothstep(.50,.68,n2*.6+n4*.5)*smoothstep(.1,.5,deep); vec3 c=mix(vec3(.030,.0014,.0012)*(.45+.9*t.z), mix(vec3(.066,.0012,.0012),vec3(.027,.0004,.0005),clamp(deep*1.15+(n2-.5)*.5+clot*.4,0.,1.)), pool); c=mix(c,vec3(.018,.0046,.0028)*(.6+.8*n3),dry*.88);
        n=normalize(n+vec3(n3-.5,0.,n4-.5)*.05*pool+vec3(n1-.5,0.,n2-.5)*.04); float gloss=mix(.35,1.,pool)*mix(1.,.08,dry)*(1.-clot*.55), nv=max(dot(n,v),0.), fr=.022+.60*pow(1.-nv,5.); vec3 r=reflect(-v,n);
        float az=atan(r.z,r.x), trunks=smoothstep(.40,.52,texture2D(uNoise,vec2(az*.8,.3+r.y*.05)).r), twigs=smoothstep(.36,.60,texture2D(uNoise,r.xz*.55+p*.02).r), sky=smoothstep(.02,.30,r.y)*mix(trunks,twigs,smoothstep(.45,.85,r.y)); // bare branches overhead
        vec3 col=shown(c*light(n,mix(.45+.55*t.z,1.,pool))*2.05)+mix(vec3(.030,.022,.018),skyCol(r)*vec3(1.,.90,.84),sky)*fr*gloss*.62; col+=vec3(.7)*pow(max(dot(n,normalize(v+vec3(.42,.72,-.55))),0.),260.)*gloss*.5;
        gl_FragColor=vec4(mix(col,uFog,vF),max(coat*mix(.62,.80,1.-t.z),pool*.985));
        #include <colorspace_fragment>
      }` });
  const make = () => { const t = { rt: new THREE.WebGLRenderTarget(PX, PX, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter }), at: new THREE.Vector2(1e6, 1e6), key: null, dirty: false, last: 0, used: 0 }; t.I = new THREE.Mesh(sheet, look(t)); t.R = new THREE.Mesh(sheet, look(t, stencil)); for (const m of [t.I, t.R]) { m.frustumCulled = false; m.visible = false; } t.rt.texture.anisotropy = 4; t.I.renderOrder = 4; t.R.renderOrder = 12.05; scene.add(t.I); refl.add(t.R); tiles.push(t); return t; };
  if (view) make();
  const reach = s => Math.max(s.size, s.size * s.long) * 1.05;
  const touch = s => { if (!view) return; const r = reach(s); for (let i = Math.floor((s.x - r) / TILE); i <= Math.floor((s.x + r) / TILE); i++) for (let j = Math.floor((s.z - r) / TILE); j <= Math.floor((s.z + r) / TILE); j++) { const key = i + ',' + j; let t = tiles.find(t => t.key === key); if (!t) { t = tiles.find(t => t.key === null) ?? (tiles.length < TILES ? make() : tiles.reduce((a, b) => a.used < b.used ? a : b)); t.key = key; t.at.set(i * TILE, j * TILE); t.last = -9; t.I.visible = t.R.visible = false; } t.dirty = true; t.used = clock; } };
  const draw = t => {
    let n = 0; for (const s of list) { const r = reach(s); if (s.x + r < t.at.x - PAD || s.x - r > t.at.x + TILE + PAD || s.z + r < t.at.y - PAD || s.z - r > t.at.y + TILE + PAD || n >= EACH) continue; A[0].setXYZW(n, s.x, s.z, s.size * s.long, s.size); A[1].setXYZW(n++, s.rot, s.kind + s.seed * .99, s.thick * Math.min(1, (LIFE - s.age) / FADE), Math.max(0, 1 - s.age / (s.kind ? 45 : 100))); }
    t.dirty = false; t.last = clock; if (!n) { t.key = null; t.I.visible = t.R.visible = false; return; } q.instanceCount = n; for (const a of A) { a.clearUpdateRanges(); a.addUpdateRange(0, n * 4); a.needsUpdate = true; } stampMat.uniforms.uAt.value.set(t.at.x - PAD, t.at.y - PAD);
    const was = renderer.getRenderTarget(), xr = renderer.xr.enabled, col = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha(); renderer.xr.enabled = false; renderer.setRenderTarget(t.rt); renderer.setClearColor(0, 0); renderer.clear(true, false, false); renderer.render(stampScene, eye); renderer.setRenderTarget(was); renderer.setClearColor(col, alpha); renderer.xr.enabled = xr; t.I.visible = t.R.visible = true;
  };
  return {
    list, tiles, touch,
    // `vel`: how it was flying. A slanting drop leaves a long mark that points the way it went
    add(x, z, size, { kind = 1, thick = .55, vel = null, rot = Math.random() * 6.28, long = 1 } = {}) { if (vel) { const l = Math.hypot(vel.x, vel.z); if (l > .25) { rot = Math.atan2(vel.z, vel.x); long = Math.min(3.4, Math.hypot(l, vel.y) / Math.max(.3, Math.abs(vel.y))); size /= Math.sqrt(long); } } if (kind === 1) { const on = list.find(s => s.kind < 2 && (s.x - x) ** 2 + (s.z - z) ** 2 < (s.size * (s.kind ? .55 : .7)) ** 2); if (on) { if (on.kind) { on.thick = Math.min(1.1, on.thick + .12); on.size = Math.min(.045, Math.hypot(on.size, size * .45)); } on.age *= .8; touch(on); return on; } } // it runs into what is there already
      if (list.length >= MOST) list.splice(Math.max(0, list.findIndex(s => s.kind === 1)), 1); const s = { x, z, size, kind, thick, rot, long, seed: Math.random(), age: 0 }; list.push(s); touch(s); return s; },
    clear() { list.length = 0; for (const t of tiles) { t.key = null; t.dirty = false; t.I.visible = t.R.visible = false; } },
    update(dt) { clock += dt; for (let i = list.length - 1; i >= 0; i--) if ((list[i].age += dt) > LIFE) list.splice(i, 1); let n = 0; for (const t of tiles) if (t.key !== null && n < 2 && (t.dirty ? clock - t.last > .05 : clock - t.last > 2)) { draw(t); n++; } },
  };
}
