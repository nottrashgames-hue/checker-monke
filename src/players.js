// The other players: the same ape as yours in their own colours, moved by their head and hands, with a name over it.
import * as THREE from 'three';
const V3 = THREE.Vector3, Q = THREE.Quaternion;

export function createPlayers(scene, avatar, { U, stencil, reflMatrix }) {
  const all = new Map(), DEFAULT = ['#4a3a32', '#80685a', '#a89a90'];
  function tag() {
    const c = document.createElement('canvas'); c.width = 512; c.height = 96; const g = c.getContext('2d'), t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false })); s.scale.set(.48, .09, 1); s.renderOrder = 15; scene.add(s); let was = '';
    return { s, write(name) { if (name === was) return; was = name; g.clearRect(0, 0, 512, 96); g.font = '800 46px Nunito, "Trebuchet MS", sans-serif'; const w = Math.min(500, g.measureText(name).width + 56); g.fillStyle = 'rgba(23,51,15,.82)'; g.beginPath(); g.roundRect(256 - w / 2, 10, w, 76, 38); g.fill(); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(name, 256, 51, 450); t.needsUpdate = true; }, drop() { scene.remove(s); t.dispose(); s.material.dispose(); } };
  }
  function add() {
    const u = { ...U, uFur: { value: new THREE.Color() }, uTip: { value: new THREE.Color() }, uSkin: { value: new THREE.Color() }, uBlood: { value: new THREE.Vector2() }, uScan: { value: 0 } }, gaze = { uGaze: { value: new THREE.Vector2() } }, skel = avatar.makeSkeleton(), real = avatar.instance(null, skel, u, gaze, true), mirror = avatar.instance(stencil, skel, u, gaze, true);
    mirror.root.matrixAutoUpdate = false; mirror.root.matrix.copy(reflMatrix); scene.add(real.root, mirror.root);
    return { u, real, mirror, skel, pose: avatar.poser(skel, gaze, [real, mirror]), tag: tag(), age: 0, last: new V3(), vel: new V3(), head: new V3(), headQ: new Q(), hands: [0, 1].map(() => ({ palm: new V3(), fwd: new V3(), up: new V3(), curl: [0, 0, 0], q: new Q() })), gun: null, gunAt: { pos: new V3(), q: new Q() } };
  }
  function drop(p) { for (const I of [p.real, p.mirror]) { scene.remove(I.root); I.root.traverse(o => o.material?.dispose()); } p.skel.dispose(); p.tag.drop(); }
  const show = (p, on) => { p.real.root.visible = p.mirror.root.visible = p.tag.s.visible = p.on = on; };
  return {
    all,
    // roster: Map of number -> { name, look }; `nameOf` turns a name into words
    update(dt, sync, roster, nameOf, inMirror) {
      for (const [no, p] of all) if (!sync.guests.has(no)) { drop(p); all.delete(no); }
      const here = []; for (const [no, g] of sync.guests) {
        let p = all.get(no); if (!p) all.set(no, p = add()); const s = sync.shown(g), who = roster.get(no); if (!s) { show(p, false); p.age = 0; continue; }
        const [a, b, k] = s, L = who?.look ?? DEFAULT; p.u.uFur.value.set(L[0]); p.u.uTip.value.set(L[1]); p.u.uSkin.value.set(L[2]); p.tag.write(who ? nameOf(who.name) : '...');
        p.head.lerpVectors(a.head, b.head, k); p.headQ.slerpQuaternions(a.headQ, b.headQ, k); if (!p.age) p.last.copy(p.head); p.vel.lerp(p.last.sub(p.head).divideScalar(-Math.max(dt, .004)).clampLength(0, 8), .25); p.last.copy(p.head);
        p.hands.forEach((h, i) => { const A = a.hands[i], B = b.hands[i]; h.palm.lerpVectors(A.palm, B.palm, k); h.q.slerpQuaternions(A.q, B.q, k); h.fwd.set(0, 0, -1).applyQuaternion(h.q); h.up.set(0, 1, 0).applyQuaternion(h.q); h.curl = B.curl; });
        p.gun = a.gun && b.gun ? p.gunAt : null; if (p.gun) { p.gun.pos.lerpVectors(a.gun.pos, b.gun.pos, k); p.gun.q.slerpQuaternions(a.gun.q, b.gun.q, k); }
        p.pose.update(dt, p.head, p.headQ, p.hands, p.vel); p.age += dt; p.u.uScan.value = Math.min(1, p.age / .55); show(p, true); p.mirror.root.visible = inMirror; p.tag.s.position.copy(p.head).y += .27; here.push(p);
      }
      return here;
    },
  };
}
