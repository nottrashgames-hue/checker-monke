import * as THREE from 'three';
import { createComputer } from './computer.js';
import { ground } from './ground.js';
import { createForest } from './forest.js';
import { createForestView, FOG } from './forest-view.js';
export function createWorld(scene, U, palette) {
  const refl = { value: new THREE.Matrix4() }, map = ground.map = createForest();
  const S = { stencilWrite: true, stencilRef: 1, stencilFunc: THREE.EqualStencilFunc }; // "only inside the mirror"
  /* ---- mirror. Reflections are real mirrored geometry seen through a stencil window, so both
     eyes get correct depth and no extra render pass is needed ---- */
  const W = 1.25, H = 1.5, CY = 1.0, mirror = new THREE.Group(), glassG = new THREE.PlaneGeometry(W, H);
  const add = (mat, order, parent = mirror) => { const m = new THREE.Mesh(glassG, mat); m.position.y = CY; m.renderOrder = order; m.frustumCulled = false; parent.add(m); return m; };
  add(new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, stencilWrite: true, stencilRef: 1, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp }), 10);
  const glassSky = add(new THREE.MeshBasicMaterial(), 11), farGlass = new THREE.MeshBasicMaterial({ color: FOG, fog: false, ...S });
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
  // the mirror, the spawn gun and the computer stand side by side on the right of where you start and never move, so the first thing you see is the forest
  const right = (x, z, yaw) => ({ x: -z, z: x, yaw: yaw - Math.PI / 2 }), m = right(-.72, -2.3, .26); placeMirror(m.x, m.z, m.yaw);
  const computer = createComputer(scene, { ...right(.78, -1.95, -.34), wood, dark, stencil: S, reflMatrix: refl.value, ex, rr, palette });
  const stand = right(.17, -2.12, 0); // the spawn gun lives between them; src/items.js builds it
  const standBox = { c: new THREE.Vector3(stand.x, .22, stand.z), h: new THREE.Vector3(.16, .22, .11), yaw: stand.yaw };
  let view = null, wide = false; const ball = new THREE.Sphere(mirror.position.clone().setY(1), 1.3), fr = new THREE.Frustum(), pm = new THREE.Matrix4(), eye = new THREE.Vector3();
  const ready = createForestView(scene, map, U, { mirror: { matrix: refl.value, plane: new THREE.Vector4(n.x, 0, n.z, n.x * m.x + n.z * m.z), at: mirror.position, stencil: S } }).then(v => {
    view = v; glassSky.material = v.skyIn;
    // just before every picture, with the camera it is really taken with (both eyes at once in a headset)
    scene.onBeforeRender = (gl, __, cam) => {
      eye.setFromMatrixPosition(cam.matrixWorld); wide = eye.distanceTo(mirror.position) < 14 && (eye.x - m.x) * n.x + (eye.z - m.z) * n.z > 0 && fr.setFromProjectionMatrix(pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)).intersectsSphere(ball);
      v.reflection.visible = wide; glassSky.material = wide ? v.skyIn : farGlass; v.light = v.modest || gl.xr.isPresenting; v.update(cam);
    };
  });
  return {
    mirror, computer, stand, map, ready, get view() { return view; }, boxes: [box, standBox, ...computer.boxes], reflMatrix: refl.value, stencil: S,
    inFront: p => (p.x - mirror.position.x) * n.x + (p.z - mirror.position.z) * n.z,
    follow(p) { U.uCenter.value.copy(p); },
  };
}
