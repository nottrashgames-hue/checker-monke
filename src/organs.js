// What is inside a body that has been torn down the middle: heart, lungs, liver, stomach, brain, backbone, and yards of gut
// that slide out and hang.
import * as THREE from 'three';
import { DOLL, place, opened, halfOf } from './doll.js';
import { wetGLSL } from './flesh.js';
const V3 = THREE.Vector3, Q = THREE.Quaternion, R = Math.random, STEP = .0205, FAT = .0128, MAX = 700, E = (x, y, z) => new Q().setFromEuler(new THREE.Euler(x, y, z));
// kind, half (1 right, -1 left), resting place, turn, size, how far it can slip
const INSIDE = [['lung', 1, [.036, -.286, .086], E(.1, 0, .06), 1.02, .012], ['lung', -1, [-.036, -.286, .086], E(.1, 0, -.06), 1.02, .012], ['heart', -1, [-.014, -.312, .024], E(.15, .3, .5), 1.18, .030], ['liver', 1, [.026, -.405, .056], E(.1, .25, .12), .98, .026], ['stomach', -1, [-.026, -.412, .052], E(.1, -.3, .25), 1.10, .034], ['brain', 1, [.0015, .052, .046], E(0, 0, 0), 1.24, .010], ['brain', -1, [-.0015, .052, .046], E(0, 0, 0), 1.24, .010]];

export function createOrgans(scene, { refl, stencil, flesh }) {
  const g = new THREE.InstancedBufferGeometry(), RING = 5, SIDES = 9, ta = [], ix = []; for (let i = 0; i <= RING; i++) for (let k = 0; k <= SIDES; k++) ta.push(i / RING, k / SIDES * Math.PI * 2, 0); for (let i = 0; i < RING; i++) for (let k = 0; k < SIDES; k++) { const a = i * (SIDES + 1) + k, b = a + SIDES + 1; ix.push(a, a + 1, b, b, a + 1, b + 1); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(ta, 3)); g.setIndex(ix); const C = [0, 1, 2, 3].map(i => { const a = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('c' + i, a); return a; }); g.instanceCount = 0;
  const mat = () => new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { uFibre: flesh.tex.uFibre, uFibreN: flesh.tex.uFibreN }, vertexShader: `
    attribute vec4 c0,c1,c2,c3; varying vec3 vN,vV; varying vec2 vU; vec3 curve(float f){ return .5*(2.*c1.xyz+(c2.xyz-c0.xyz)*f+(2.*c0.xyz-5.*c1.xyz+4.*c2.xyz-c3.xyz)*f*f+(3.*c1.xyz-c0.xyz-3.*c2.xyz+c3.xyz)*f*f*f); } vec3 along(float f){ return normalize(.5*((c2.xyz-c0.xyz)+2.*(2.*c0.xyz-5.*c1.xyz+4.*c2.xyz-c3.xyz)*f+3.*(3.*c1.xyz-c0.xyz-3.*c2.xyz+c3.xyz)*f*f)+vec3(1e-6,0.,0.)); }
    void main(){ float f=position.x, a=position.y, s=c1.w+f; vec3 p=curve(f), T=along(f), X=normalize(cross(T,abs(T.y)<.9?vec3(.1,1.,.05):vec3(1.,.1,.05))), Y=cross(T,X); float r=mix(c2.w,c3.w,f)*(1.+.16*sqrt(abs(sin(s*2.1+1.6*sin(s*.63))))-.10+.07*sin(s*1.7+a)+.05*sin(a*3.+s*2.)); vN=mat3(viewMatrix*modelMatrix)*normalize(X*cos(a)+Y*sin(a)-T*.22*cos(s*2.1+1.6*sin(s*.63))*sign(sin(s*2.1+1.6*sin(s*.63)))); vec4 e=viewMatrix*modelMatrix*vec4(p+(X*cos(a)+Y*sin(a))*r,1.); vV=-e.xyz; vU=vec2(a/6.2832,s); gl_Position=projectionMatrix*e; }`, fragmentShader: `
    varying vec3 vN,vV; varying vec2 vU; uniform sampler2D uFibre,uFibreN; ${wetGLSL} void main(){ vec3 n=normalize(vN), v=normalize(vV); if(dot(n,v)<0.) n=-n; vec2 q=vec2(vU.x*2., vU.y*.11); vec3 m=texture2D(uFibreN,q).rgb, k=texture2D(uFibreN,q*vec2(1.,.43)+.37).rgb; float fold=pow(1.-abs(sin(vU.y*2.1+1.6*sin(vU.y*.63))),5.);
      vec3 c=mix(vec3(.60,.29,.24),vec3(.44,.13,.13),k.b*.9); c=mix(c,vec3(.68,.44,.30),smoothstep(.55,.9,m.r)*.35); c*=1.-.38*fold; float ve=abs(sin(vU.x*12.566+2.*sin(vU.y*1.3)+m.g*1.5)); c=mix(c,vec3(.30,.02,.05),smoothstep(.16,.04,ve)*.65); c=mix(c,vec3(.20,.005,.008),smoothstep(.55,.80,1.-k.b)*.75); if(!gl_FrontFacing) c*=.4;
      n=bump(n,vV,q,(m.rg-.5)*2.,.45); gl_FragColor=vec4(wet(c,n,v,1.,1.),1.);
      #include <colorspace_fragment>
    }` });
  const mesh = new THREE.Mesh(g, mat()), twin = new THREE.Mesh(g, Object.assign(mat(), stencil)); mesh.frustumCulled = twin.frustumCulled = false; twin.renderOrder = 12; scene.add(mesh); refl.add(twin);
  const t = new V3(), t2 = new V3(), q = new Q(), q1 = new Q(), v = new V3(), ropes = [], bags = [];
  function rope(doll, n, rest, ends, stay = false) { const nodes = Array.from({ length: n }, (_, i) => { const r = rest(i / (n - 1)), p = place(doll, r, Math.sign(r.x) || 1, new V3()).clone(); return { r, side: Math.sign(r.x) || 1, p, o: p.clone(), held: true, end: i === 0 && ends[0] || i === n - 1 && ends[1], late: Math.abs(i / (n - 1) - .5) * 1.5 + R() * .1 }; }); ropes.push({ doll, nodes, stay, open: 0, still: 0, phase: R() * 40 }); }
  // in and out of the body's middle in rows, from the stomach down
  const coil = (x0, x1, y0, y1, rows, wide) => f => { const a = f * rows, row = Math.floor(Math.min(rows - .001, a)), w = a - row, s = row % 2 ? 1 - w : w; return new V3(x0 + (x1 - x0) * (.5 - .5 * Math.cos(f * Math.PI * 3)), y0 + (y1 - y0) * f + .006 * Math.sin(w * Math.PI), .070 + (s - .5) * wide); };
  return {
    ropes, open(doll) {
      if (bags.some(b => b.doll === doll)) return; bags.push({ doll, items: INSIDE.map(([k, side, at, turn, size, slack]) => ({ k, side, at: new V3(...at), turn, size, slack, slip: new V3() })), head: !!doll.twin?.[1], spine: doll.joints[0].state === 'whole' });
      rope(doll, 66, coil(-.036, .040, -.448, -.560, 6, .150), [true, true]); rope(doll, 28, f => new V3(-.050 + .012 * Math.sin(f * 9), -.462 - .085 * Math.sin(f * Math.PI), .025 + f * .090), [true, true]); rope(doll, 22, f => new V3(.046 + .012 * Math.sin(f * 7), -.470 - .080 * Math.sin(f * Math.PI), .130 - f * .110), [true, true]);
      for (const s of [1, -1]) rope(doll, 46, f => { const a = f * 5, w = a % 1, row = Math.floor(Math.min(4.999, a)), u = row % 2 ? 1 - w : w; return new V3(s * (.030 + .020 * Math.sin(f * 21 + s)), -.462 - .098 * f + .010 * Math.sin(u * 9 + row * 2), .066 + (u - .5) * (.150 - .05 * Math.max(0, f - .6) * 2.5)); }, [true, true], true); // the rest stays packed in the belly
    },
    // still steaming where it hangs: somewhere for blood to drip from
    drip(doll) { const L = ropes.filter(r => r.doll === doll); return L.length ? L[Math.floor(R() * L.length)].nodes.at(Math.floor(R() * 20)).p : null; },
    update(dt, put) {
      for (const L of [bags, ropes]) for (let i = L.length - 1; i >= 0; i--) if (L[i].doll.gone) L.splice(i, 1);
      for (const { doll, items, head, spine } of bags) {
        for (const o of items) { if (o.k === 'brain' && !head) continue; const w = opened(doll, o.at.y), h = halfOf(doll, o.k === 'brain' ? 1 : 0, o.side); if (o.k === 'brain' && w <= 0) continue; t.set(0, -1, 0).applyQuaternion(q.copy(h.q).invert()); t.x = o.side * Math.max(-1, Math.min(.05, t.x * o.side)); t.multiplyScalar(o.slack * w); o.slip.lerp(t, 1 - Math.exp(-4 * dt)); place(doll, t.copy(o.at).add(o.slip), o.side, v, q); put(o.k, v, q.multiply(o.turn), o.size, o.side < 0); }
        if (spine) for (let i = 0; i < 17; i++) { const y = -.560 + i * .0275; if (y > -.10) break; const z = .148 - .30 * Math.max(0, y + .30) ** 1.35 - .10 * Math.max(0, -.44 - y); place(doll, t.set(.006, y, z), 1, v, q); put('vertebra', v, q, .86); }
      }
      let n = 0; for (const r of ropes) {
        const { doll, nodes } = r, halves = [1, -1].map(s => halfOf(doll, 0, s)), zipped = doll.split.front > -.40; r.open += dt; let move = 0;
        const span = nodes[0].p.distanceTo(nodes.at(-1).p); if (!r.stay && nodes.at(-1).end && nodes[0].end && span > nodes.length * STEP * .92) nodes.at(-1).end = false; // too short to reach across any more
        for (const k of nodes) { if (!r.stay && k.held && !k.end && opened(doll, k.r.y) > .8 && r.open > .5 + k.late) k.held = false; if (!r.stay && k.end === false && k.held && opened(doll, k.r.y) > .8 && r.open > 2.5) k.held = false;
          if (k.held) { k.o.copy(k.p); place(doll, k.r, k.side, k.p, q); if (r.open < .05) k.o.copy(k.p); move = Math.max(move, k.p.distanceToSquared(k.o)); } }
        r.still = move < 1e-8 && (r.speed ?? 1) < 2e-7 ? r.still + dt : 0; if (!r.stay && r.still < .6) {
          const damp = Math.exp(-2.6 * dt); let sp = 0; for (const k of nodes) if (!k.held) { t.copy(k.p).sub(k.o).clampLength(0, .07); sp = Math.max(sp, t.lengthSq()); t.multiplyScalar(k.p.y < FAT + .002 ? .45 : damp); k.o.copy(k.p); k.p.add(t); k.p.y -= 9.8 * dt * dt; } r.speed = sp;
          for (let it = 0; it < 10; it++) { for (let i = 1; i < nodes.length; i++) { const a = nodes[i - 1], b = nodes[i]; t.copy(b.p).sub(a.p); const d = t.length() || 1e-6, k = (d - STEP) / d; if (a.held && b.held) continue; if (a.held) b.p.addScaledVector(t, -k); else if (b.held) a.p.addScaledVector(t, k); else { a.p.addScaledVector(t, k * .5); b.p.addScaledVector(t, -k * .5); } }
            if (it % 3 === 2) { for (let i = 2; i < nodes.length; i++) { const a = nodes[i - 2], b = nodes[i]; t.copy(b.p).sub(a.p); const d = t.length() || 1e-6, least = STEP * 1.45; if (d < least) { const k = (d - least) / d * .5; if (!a.held) a.p.addScaledVector(t, k); if (!b.held) b.p.addScaledVector(t, -k); } }
              for (let i = 0; i < nodes.length; i++) for (let j = i + 4; j < nodes.length; j++) { const a = nodes[i], b = nodes[j]; if (Math.abs(a.p.y - b.p.y) > .024 || a.held && b.held) continue; t.copy(b.p).sub(a.p); const d2 = t.lengthSq(); if (d2 > 5.3e-4 || d2 < 1e-10) continue; const d = Math.sqrt(d2), k = (d - .023) / d * .35; if (!a.held) a.p.addScaledVector(t, k); if (!b.held) b.p.addScaledVector(t, -k); } // loops lie on each other, not in each other
              if (zipped) for (const k of nodes) { if (k.held) continue; halves.forEach((h, e) => { const s = e ? -1 : 1; t.copy(k.p).sub(h.pos).applyQuaternion(q1.copy(h.q).invert()).add(DOLL.parts[0].c); const x = t.x * s, el = ((t.z - .065) / .122) ** 2 + ((t.y + .40) / .205) ** 2; if (x < -.004 || el > .98) return; const wide = .128 * Math.sqrt(1 - el) + FAT, cave = el < .62 ? .070 : 0; if (x >= wide || x <= cave) return; t.x = s * (x < wide - .020 ? cave : wide); k.p.copy(t).sub(DOLL.parts[0].c).applyQuaternion(h.q).add(h.pos); }); }
              for (const k of nodes) if (k.p.y < FAT) k.p.y = FAT; } } } else if (r.stay) for (const k of nodes) if (k.p.y < FAT) k.p.y = FAT;
        for (let i = 0; i + 1 < nodes.length && n < MAX; i++, n++) { const a = nodes[i], b = nodes[i + 1], z = nodes[i - 1], y = nodes[i + 2], fat = k => FAT * Math.min(1.08, Math.max(.5, STEP / (Math.max(k ? k.p.distanceTo(nodes[Math.max(0, nodes.indexOf(k) - 1)].p) : 0, STEP * .9)))) * (r.nodes.length < 30 ? .78 : 1), P0 = z ? z.p : t.copy(a.p).multiplyScalar(2).sub(b.p), P3 = y ? y.p : t2.copy(b.p).multiplyScalar(2).sub(a.p);
          C[0].setXYZW(n, P0.x, P0.y, P0.z, 0); C[1].setXYZW(n, a.p.x, a.p.y, a.p.z, i + Math.floor(r.phase)); C[2].setXYZW(n, b.p.x, b.p.y, b.p.z, fat(i ? a : b)); C[3].setXYZW(n, P3.x, P3.y, P3.z, fat(b)); }
      }
      g.instanceCount = n; mesh.visible = twin.visible = n > 0; if (n) for (const a of C) { a.clearUpdateRanges(); a.addUpdateRange(0, n * 4); a.needsUpdate = true; }
    },
  };
}
