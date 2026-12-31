// How anything raw looks: wet meat, bone, and the threads and lumps that fly out of a wound. (The wounds themselves are in wounds.js.)
import * as THREE from 'three';
const V = '?v=22';
export async function loadFlesh() {
  const tl = new THREE.TextureLoader(), tex = async (n, srgb) => { const t = await tl.loadAsync(`assets/${n}.webp${V}`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  const [fibre, fibreN] = await Promise.all([tex('fibre', true), tex('fibre_n')]); return { tex: { uFibre: { value: fibre }, uFibreN: { value: fibreN } } };
}

// light on anything wet: soft red light through the flesh, a tight and a broad shine, and the sky mirrored at the edges
export const wetGLSL = `
  vec3 bump(vec3 n, vec3 v, vec2 uv, vec2 m, float k){ vec3 dx=dFdx(-v), dy=dFdy(-v); vec2 ux=dFdx(uv), uy=dFdy(uv); vec3 a=cross(dy,n), b=cross(n,dx); vec3 t=a*ux.x+b*uy.x, s=a*ux.y+b*uy.y; float l=inversesqrt(max(max(dot(t,t),dot(s,s)),1e-12)); return normalize(n + (t*m.x + s*m.y)*l*k); }
  vec3 wet(vec3 c, vec3 n, vec3 v, float gloss, float ao){ vec3 sun=normalize((viewMatrix*vec4(.4,.8,.45,0.)).xyz), up=normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz), h=normalize(sun+v), r=reflect(-v,n);
    float d=dot(n,sun), nv=max(dot(n,v),0.), nh=max(dot(n,h),0.), fr=.035+.55*pow(1.-nv,5.); vec3 o=c*((.38+.42*dot(n,up)*.5+.21)*ao + max(d,0.)*.95*mix(.55,1.,ao)); o+=c*vec3(1.,.22,.16)*pow(max(0.,(d+.45)/1.45),2.)*.30*ao;
    float s=dot(r,up); vec3 sky=mix(vec3(.10,.075,.05),mix(vec3(.80,.84,.88),vec3(.55,.62,.72),smoothstep(.1,.9,s)),smoothstep(-.06,.10,s)); o+=gloss*ao*(sky*fr*.8 + step(0.,d)*(.95*pow(nh,150.)+.10*pow(nh,22.))); return o; }`;
// loose meat and splinters: painted per vertex, smeared with blood
export const boneMaterial = (F, U, stencil) => new THREE.ShaderMaterial({ uniforms: { uNoise: U.uNoise, uFibreN: F.tex.uFibreN }, ...stencil, vertexShader: `
    attribute vec3 color; attribute float ao; attribute vec2 fx; varying vec3 vC, vN, vV, vP; varying vec2 vF; void main(){ vC = pow(color, vec3(2.2)); vF = vec2(ao, fx.x); vP = position + instanceMatrix[3].xyz*0.; vec4 e = modelViewMatrix*instanceMatrix*vec4(position,1.); vV = -e.xyz; vN = mat3(modelViewMatrix)*(mat3(instanceMatrix)*normal); gl_Position = projectionMatrix*e; }`, fragmentShader: `
    uniform sampler2D uNoise, uFibreN; varying vec3 vC, vN, vV, vP; varying vec2 vF; ${wetGLSL}
    void main(){ vec3 v = normalize(vV), n = normalize(vN); if (dot(n,v) < 0.) n = -n; float a = texture2D(uNoise, vP.xy*9.+vP.z*7.).r, b = texture2D(uNoise, vP.zy*4.5+vP.x*3.).r, f = texture2D(uNoise, vP.zy*42.+vP.x*30.).r; vec3 c = vC*(.78+.40*f);
      float blood = smoothstep(.46,.60,b*.6+a*.5); c = mix(c, mix(vec3(.30,.010,.010), vec3(.10,.002,.004), a), blood*.90); vec2 q = vec2(vP.x*14.+vP.z*11., vP.y*9.); n = bump(n, vV, q, (texture2D(uFibreN, q).rg-.5)*2., .45);
      gl_FragColor = vec4(wet(c, n, v, mix(vF.y*.55, 1., blood), vF.x), 1.);
      #include <colorspace_fragment>
    }` });
