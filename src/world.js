import * as THREE from 'three';
import { createComputer } from './computer.js';
const skyGLSL = `
uniform sampler2D uNoise; uniform float uTime;
const vec3 HORIZON = vec3(.62,.83,.93);
vec3 skyCol(vec3 d){
  float y = max(d.y,0.);
  vec3 c = mix(HORIZON, vec3(.10,.36,.80), pow(smoothstep(0.,.75,y),.75));
  float s = max(dot(d,normalize(vec3(.45,.75,.40))),0.);
  c += vec3(1.,.85,.55)*(pow(s,900.)*3. + pow(s,24.)*.16);
  vec2 uv = d.xz/(y+.22);
  float n = texture2D(uNoise, uv*.085+uTime*.0012).r*.72 + texture2D(uNoise, uv*.27-uTime*.0010).r*.28;
  float cl = smoothstep(.44,.56,n)*smoothstep(.02,.16,y);
  return mix(c, mix(vec3(.80,.89,.96),vec3(1.),smoothstep(.48,.64,n)), cl*.95);
}`;
const groundFrag = `
precision highp float; ${skyGLSL}
varying vec3 vW; varying vec3 vReal; uniform sampler2D uFurTex; uniform vec4 uShadow[10]; uniform vec3 uCenter;
float checker(vec2 p, vec2 w){ vec2 i = 2.*(abs(fract((p-.5*w)*.5)-.5)-abs(fract((p+.5*w)*.5)-.5))/w; return .5-.5*i.x*i.y; }
void main(){
  vec2 p = vW.xz; vec2 w = max(abs(dFdx(p)),abs(dFdy(p)))+.0008;
  float c = checker(p, w), dist = length(vReal - cameraPosition);
  vec3 col = mix(vec3(.080,.330,.055), vec3(.330,.700,.170), c);       // dark green / light green
  float near = exp(-dist*.10);
  float g = texture2D(uFurTex, p*1.1).r, b = texture2D(uNoise, p*.11).r;
  col *= 1. + near*(g-.45)*.75 + (b-.5)*.22;
  vec2 e = abs(fract(p)-.5); float edge = smoothstep(.478,.497,max(e.x,e.y)); col *= 1.-edge*.13*near*near;   // pressed seams up close
  float sh = 1.;
  if (distance(p,uCenter.xz) < 3.5) for (int i=0;i<10;i++){ vec4 s=uShadow[i]; float h=max(s.y-s.w*.6,0.), r=s.w*1.25+h*.42; vec2 o=p-s.xz+vec2(.45,.40)*h*.35;
    float k=s.w*1.25/r; sh *= 1.-.62*k*k*smoothstep(1.,.12,length(o)/r); }
  col *= mix(vec3(.10,.16,.24),vec3(1.),sh);
  float f = 1.-exp(-pow(dist*.0135,1.6)); col = mix(col, HORIZON, f);
  gl_FragColor = vec4(col,1.);
  #include <colorspace_fragment>
}`;

export function createWorld(scene, U, palette) {
  const refl = { value: new THREE.Matrix4() }, ident = { value: new THREE.Matrix4() };
  const S = { stencilWrite: true, stencilRef: 1, stencilFunc: THREE.EqualStencilFunc }; // "only inside the mirror"
  const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 20), new THREE.ShaderMaterial({
    uniforms: U, side: THREE.BackSide, depthWrite: false,
    vertexShader: `varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.); }`,
    fragmentShader: `precision highp float; varying vec3 d; ${skyGLSL} void main(){ gl_FragColor=vec4(skyCol(normalize(d)),1.);
    #include <colorspace_fragment>
    }` }));
  sky.renderOrder = -100; sky.frustumCulled = false; scene.add(sky);

  const groundMat = (m, st) => new THREE.ShaderMaterial({
    uniforms: { ...U, uM: m }, ...st, side: THREE.DoubleSide,
    vertexShader: `uniform mat4 uM; varying vec3 vW; varying vec3 vReal; void main(){ vec4 w=modelMatrix*vec4(position,1.); vReal=w.xyz; vW=(uM*w).xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: groundFrag });
  const gg = new THREE.PlaneGeometry(700, 700, 24, 24).rotateX(-Math.PI / 2);
  const ground = new THREE.Mesh(gg, groundMat(ident)); ground.frustumCulled = false; scene.add(ground);

  /* ---- mirror. Reflections are real mirrored geometry seen through a stencil window, so both
     eyes get correct depth and no extra render pass is needed ---- */
  const W = 1.25, H = 1.5, CY = 1.0, mirror = new THREE.Group(), glassG = new THREE.PlaneGeometry(W, H);
  const add = (mat, order, parent = mirror) => { const m = new THREE.Mesh(glassG, mat); m.position.y = CY; m.renderOrder = order; m.frustumCulled = false; parent.add(m); return m; };
  add(new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, stencilWrite: true, stencilRef: 1, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp }), 10);
  add(new THREE.ShaderMaterial({ uniforms: { ...U, uM: refl }, ...S, depthFunc: THREE.AlwaysDepth,
    vertexShader: `uniform mat4 uM; varying vec3 d; void main(){ vec4 w=modelMatrix*vec4(position,1.); d=mat3(uM)*(w.xyz-cameraPosition); gl_Position=projectionMatrix*viewMatrix*w; gl_Position.z=gl_Position.w*.99999; }`,
    fragmentShader: `precision highp float; varying vec3 d; ${skyGLSL} void main(){ gl_FragColor=vec4(skyCol(normalize(d)),1.);
    #include <colorspace_fragment>
    }` }), 11);
  const rground = new THREE.Mesh(gg, groundMat(refl, S)); rground.renderOrder = 12; rground.frustumCulled = false; scene.add(rground);
  add(new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, ...S,
    vertexShader: `varying vec2 u; void main(){ u=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `varying vec2 u; void main(){ vec2 e=min(u,1.-u)*vec2(1.25,1.5); float s=u.x*.9+u.y; float band=smoothstep(.02,.0,abs(s-1.22)-.07)+smoothstep(.02,.0,abs(s-1.42)-.02);
      gl_FragColor=vec4(vec3(.85,.95,1.),.045+band*.06+.12*smoothstep(.05,.0,min(e.x,e.y))); }` }), 13);

  const rr = (P, w, h, r) => { const x = -w / 2, y = -h / 2; P.moveTo(x + r, y); P.lineTo(x + w - r, y); P.quadraticCurveTo(x + w, y, x + w, y + r); P.lineTo(x + w, y + h - r); P.quadraticCurveTo(x + w, y + h, x + w - r, y + h); P.lineTo(x + r, y + h); P.quadraticCurveTo(x, y + h, x, y + h - r); P.lineTo(x, y + r); P.quadraticCurveTo(x, y, x + r, y); return P; };
  const shape = rr(new THREE.Shape(), W + .16, H + .16, .10); shape.holes.push(rr(new THREE.Path(), W - .01, H - .01, .04));
  const wood = new THREE.MeshLambertMaterial({ color: 0xd8924c }), dark = new THREE.MeshLambertMaterial({ color: 0x8a5530 });
  const ex = (s, d, b, m) => new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 3, curveSegments: 8 }), m);
  const frame = ex(shape, .05, .014, wood); frame.position.set(0, CY, -.035); mirror.add(frame);
  const back = ex(rr(new THREE.Shape(), W + .06, H + .06, .06), .012, .004, dark); back.position.set(0, CY, -.05); mirror.add(back);
  for (const s of [-1, 1]) {
    const foot = ex(rr(new THREE.Shape(), .58, .09, .04), .07, .012, dark); foot.rotation.y = Math.PI / 2; foot.position.set(s * .5 - .035, .057, 0); mirror.add(foot);
    const post = ex(rr(new THREE.Shape(), .09, .22, .02), .05, .01, wood); post.position.set(s * .5, .14, -.035); mirror.add(post);
  }
  // sign
  const c = document.createElement('canvas'); c.width = 1024; c.height = 256; const g = c.getContext('2d');
  g.fillStyle = '#f4e4c1'; g.fillRect(0, 0, 1024, 256); g.fillStyle = '#3c2413'; g.textAlign = 'center'; g.font = '700 66px "Trebuchet MS", sans-serif'; g.fillText('Push off the ground to move', 512, 98); g.font = '600 50px "Trebuchet MS", sans-serif'; g.fillText('Colors and multiplayer: the computer', 512, 188);
  const st = new THREE.CanvasTexture(c); st.colorSpace = THREE.SRGBColorSpace; st.anisotropy = 4;
  const board = ex(rr(new THREE.Shape(), 1.0, .27, .04), .03, .01, wood); board.position.set(0, CY + H / 2 + .22, -.03); mirror.add(board);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(.94, .235), new THREE.MeshBasicMaterial({ map: st })); sign.position.set(0, CY + H / 2 + .22, .0115); mirror.add(sign);
  scene.add(mirror);

  const box = { c: new THREE.Vector3(), h: new THREE.Vector3(W / 2 + .09, H / 2 + .09, .045), yaw: 0 }, n = new THREE.Vector3();
  const placeMirror = (x, z, yaw) => {
    mirror.position.set(x, 0, z); mirror.rotation.y = yaw; mirror.updateMatrixWorld(true);
    n.set(Math.sin(yaw), 0, Math.cos(yaw)); const d = n.x * x + n.z * z;
    refl.value.set(1 - 2 * n.x * n.x, 0, -2 * n.x * n.z, 2 * d * n.x, 0, 1, 0, 0, -2 * n.x * n.z, 0, 1 - 2 * n.z * n.z, 2 * d * n.z, 0, 0, 0, 1);
    box.c.set(x - n.x * .012, CY, z - n.z * .012); box.yaw = yaw;
  };
  // the mirror and the computer live here and never move
  placeMirror(-.72, -2.3, .26);
  const computer = createComputer(scene, { x: .78, z: -1.95, yaw: -.34, wood, dark, stencil: S, reflMatrix: refl.value, ex, rr, palette });
  const stand = { x: .17, z: -2.12, yaw: 0 }; // the spawn gun lives between them; src/items.js builds it
  const standBox = { c: new THREE.Vector3(stand.x, .22, stand.z), h: new THREE.Vector3(.16, .22, .11), yaw: 0 };
  return {
    mirror, computer, stand, boxes: [box, standBox, ...computer.boxes], reflMatrix: refl.value, stencil: S,
    inFront: p => (p.x - mirror.position.x) * n.x + (p.z - mirror.position.z) * n.z,
    follow(p) { for (const m of [ground, rground]) m.position.set(Math.round(p.x), 0, Math.round(p.z)); U.uCenter.value.copy(p); },
  };
}
