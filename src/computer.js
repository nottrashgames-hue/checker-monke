import * as THREE from 'three';
// A desk computer with keys you poke with your index finger. Local space: faces +Z, floor at y = 0.
const V3 = THREE.Vector3, CELL = 128, PITCH = .062, KEY_H = .022, TIP_R = .018, FIRE = .007;

export function createComputer(scene, { x, z, yaw, wood, dark, stencil, reflMatrix, ex, rr, palette }) {
  const group = new THREE.Group(); group.position.set(x, 0, z); group.rotation.y = yaw; scene.add(group);
  const shell = new THREE.MeshLambertMaterial({ color: 0xeee3c8 }), slate = new THREE.MeshLambertMaterial({ color: 0x2c3338 });
  const put = (m, X, Y, Z) => { m.position.set(X, Y, Z); group.add(m); return m; };
  // a side profile (z, y) pulled across the width
  const side = (pts, w, b, m) => { const s = new THREE.Shape(); pts.forEach((p, i) => i ? s.lineTo(...p) : s.moveTo(...p)); s.closePath(); const e = ex(s, w, b, m); e.rotation.y = -Math.PI / 2; return put(e, w / 2, 0, 0); };
  side([[-.30, .012], [.20, .012], [.20, .045], [-.30, .045]], .56, .012, dark);
  side([[-.24, .05], [.12, .05], [.16, .24], [-.28, .24]], .44, .012, wood);
  side([[.255, .245], [.255, .315], [-.02, .475], [-.34, .475], [-.34, .245]], .62, .010, shell);
  put(ex(rr(new THREE.Shape(), .26, .06, .015), .14, .008, slate), 0, .505, -.27);
  put(ex(rr(new THREE.Shape(), .58, .42, .045), .20, .014, shell), 0, .755, -.27);
  put(ex(rr(new THREE.Shape(), .42, .30, .05), .07, .014, shell), 0, .755, -.35);
  const bezel = rr(new THREE.Shape(), .54, .38, .035); bezel.holes.push(rr(new THREE.Path(), .475, .315, .02));
  put(ex(bezel, .012, .005, slate), 0, .755, -.052);

  /* ---- screen ---- */
  const sc = document.createElement('canvas'); sc.width = 960; sc.height = 640; const g = sc.getContext('2d');
  const st = new THREE.CanvasTexture(sc); st.colorSpace = THREE.SRGBColorSpace; st.anisotropy = 4;
  put(new THREE.Mesh(new THREE.PlaneGeometry(.486, .324), new THREE.MeshBasicMaterial({ map: st })), 0, .755, -.050);

  /* ---- keys: one mesh, one label atlas ---- */
  const keys = [], W = .53; let page = 0; // 0: your colour, 1: multiplayer. `on` says which pages a key is on
  const row = (r, list, on) => list.forEach((k, i) => { const w = W / list.length; keys.push({ ...k, on, x: -W / 2 + w * (i + .5), y: (1.5 - r) * PITCH, hw: w / 2 - .004, hh: PITCH / 2 - .004, down: 0, lit: 0, shown: -1 }); });
  row(0, palette.map((p, i) => ({ act: ['preset', i], bg: p[1], bg2: p[2] })), 0);
  const go = (label, page) => ({ act: ['page', page], label, bg: '#17330f', ink: '#9dffb0' }), act = (label, what, bg) => ({ act: ['lobby', what], label, bg, ink: '#fff' });
  row(0, [act('HOST PUBLIC', 'public', '#c65310'), act('HOST PRIVATE', 'private', '#7a4ac2'), act('NEXT LOBBY', 'next', '#2f62d8'), act('MIC', 'mic', '#17330f')], 1);
  row(1, [act('JOIN', 'join', '#2f9a3c'), act('LEAVE', 'leave', '#d8382f'), act('ERASE', 'erase', '#5c6b73'), go('COLORS', 0)], 1);
  row(1, [['RED', '#d8382f'], ['GREEN', '#2f9a3c'], ['BLUE', '#2f62d8']].map(([label, bg], i) => ({ act: ['channel', i], label, bg, ink: '#fff' })).concat(go('PLAY', 1)), 0);
  for (const r of [0, 1]) row(2 + r, [1, 2, 3, 4, 5].map(d => (d + r * 5) % 10).map(d => ({ act: ['digit', d], label: '' + d, bg: '#fbf6e9', ink: '#22302a' })));
  const AW = 4, AH = Math.ceil(keys.length / AW), ac = document.createElement('canvas'); ac.width = AW * CELL * 2; ac.height = AH * CELL; const a = ac.getContext('2d');
  a.textAlign = 'center'; a.textBaseline = 'middle';
  const pos = [], uv = [], col = [], idx = [];
  keys.forEach((k, i) => {
    const X = (i % AW) * CELL * 2, Y = Math.floor(i / AW) * CELL;
    if (k.bg2) { const gr = a.createLinearGradient(X, Y, X + CELL * 2, Y + CELL); gr.addColorStop(0, k.bg2); gr.addColorStop(1, k.bg); a.fillStyle = gr; } else a.fillStyle = k.bg;
    a.fillRect(X, Y, CELL * 2, CELL);
    if (k.label) { a.fillStyle = k.ink; a.font = `800 ${k.label.length > 1 ? 58 : 100}px "Trebuchet MS", sans-serif`; a.save(); a.translate(X + CELL, Y + CELL / 2 + 5); { const sq = CELL * 2 / CELL * (k.hh / k.hw); a.scale(Math.min(sq, (CELL * 2 - 24) / a.measureText(k.label).width), 1); } a.fillText(k.label, 0, 0); a.restore(); }
    // corners: 4 on the cap, then 4 walls; the walls sample one plain texel of the cell
    const u0 = (X + 4) / ac.width, u1 = (X + CELL * 2 - 4) / ac.width, v0 = 1 - (Y + CELL - 4) / ac.height, v1 = 1 - (Y + 4) / ac.height, s = [[-1, -1], [1, -1], [1, 1], [-1, 1]], t = .005;
    const vert = (c, top, U, V, shade) => { pos.push(k.x + c[0] * (k.hw - (top ? t : 0)), k.y + c[1] * (k.hh - (top ? t : 0)), top ? KEY_H : 0); uv.push(U, V); col.push(shade, shade, shade); };
    k.v = pos.length / 3; let b = k.v;
    vert(s[0], 1, u0, v0, 1); vert(s[1], 1, u1, v0, 1); vert(s[2], 1, u1, v1, 1); vert(s[3], 1, u0, v1, 1); idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    s.forEach((c, j) => { const d = s[(j + 1) % 4], sh = [.62, .74, .9, .74][j]; b = pos.length / 3; vert(c, 0, u0, v0, sh); vert(d, 0, u0, v0, sh); vert(d, 1, u0, v0, sh); vert(c, 1, u0, v0, sh); idx.push(b, b + 1, b + 2, b, b + 2, b + 3); });
  });
  const kg = new THREE.BufferGeometry(); kg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); kg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); kg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); kg.setIndex(idx);
  const base = Float32Array.from(col), at = new THREE.CanvasTexture(ac); at.colorSpace = THREE.SRGBColorSpace; at.anisotropy = 4;
  const deck = new THREE.Group(); deck.rotation.x = Math.atan2(.16, .275) - Math.PI / 2; // plane of the sloped panel: x right, y up-slope, z out
  deck.position.set(0, .395 + .010 * .864, .1175 + .010 * .503); group.add(deck);
  const bed = new THREE.Mesh(new THREE.PlaneGeometry(W + .022, PITCH * 4 + .022), slate); bed.position.z = .0012; deck.add(bed);
  const km = new THREE.Mesh(kg, new THREE.MeshBasicMaterial({ map: at, vertexColors: true })); km.position.z = .001; deck.add(km);

  // soft contact shadow
  const hc = document.createElement('canvas'); hc.width = hc.height = 128; const h = hc.getContext('2d'), hg = h.createRadialGradient(64, 64, 12, 64, 64, 64);
  hg.addColorStop(0, 'rgba(8,24,10,.75)'); hg.addColorStop(1, 'rgba(8,24,10,0)'); h.fillStyle = hg; h.fillRect(0, 0, 128, 128);
  const sh = put(new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.05).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(hc), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 })), 0, .003, -.05);
  sh.renderOrder = 1;
  group.updateMatrixWorld(true);

  /* ---- the same thing again, seen in the mirror ---- */
  const refl = new THREE.Group(), copies = new Map(); refl.matrixAutoUpdate = false; refl.matrix.copy(reflMatrix); refl.add(group.clone());
  refl.traverse(o => { if (!o.isMesh) return; if (!copies.has(o.material)) copies.set(o.material, Object.assign(o.material.clone(), stencil)); o.material = copies.get(o.material); o.renderOrder = o.material.transparent ? 12.5 : 12; });
  scene.add(refl);

  const box = (y0, y1, z0, z1, w) => ({ c: new V3(0, (y0 + y1) / 2, (z0 + z1) / 2).applyMatrix4(group.matrixWorld), h: new V3(w / 2, (y1 - y0) / 2, (z1 - z0) / 2), yaw });
  // the steps sit well under the keys so a flat hand can still press them
  const boxes = [box(0, .285, -.35, .265, .64), box(.2, .372, -.35, .06, .64), box(.3, .98, -.36, -.045, .61)];

  const inv = deck.matrixWorld.clone().invert(), p = new V3(), hands = [0, 1].map(() => ({ armed: false, held: null }));
  const find = (q, m = .004) => keys.find(k => (k.on ?? page) === page && Math.abs(q.x - k.x) < k.hw + m && Math.abs(q.y - k.y) < k.hh + m);
  const o = new V3(), d = new V3();
  // l: { code, typed, list, players, status, error, pick }
  function lobbyPage(l) {
    const mono = (w, n) => g.font = `${w} ${n}px "Roboto Mono","DejaVu Sans Mono",Menlo,Consolas,monospace`, say = (t, x, y, n, c, align = 'left', w = 700) => { mono(w, n); g.fillStyle = c; g.textAlign = align; g.fillText(t, x, y, 912 - (align === 'left' ? x - 48 : 0)); };
    g.fillStyle = '#0d1f16'; g.fillRect(0, 0, 960, 640); g.textBaseline = 'middle'; say('PLAY TOGETHER', 48, 72, 62, '#9dffb0'); g.fillStyle = '#2d6a41'; g.fillRect(48, 120, 864, 4); g.fillRect(48, 534, 864, 4);
    if (l.code) {
      say(l.open ? 'PUBLIC LOBBY' : 'PRIVATE LOBBY', 48, 168, 36, '#5fbf78'); say(l.code, 48, 240, 96, '#eafff0'); say(`${l.players.length}/8`, 912, 240, 60, '#9dffb0', 'right'); const M = { off: ['MIC OFF', '#5fbf78'], asking: ['MIC ...', '#5fbf78'], on: ['MIC ON', '#eafff0'], muted: ['MIC MUTED', '#ff9a7a'] }[l.mic.state]; say(M[0], 912, 168, 36, M[1], 'right');
      l.players.forEach((p, i) => { const x = 48 + (i >> 2) * 440, y = 325 + (i & 3) * 52; g.fillStyle = p.fur; g.beginPath(); g.arc(x + 14, y - 2, 14, 0, 7); g.fill(); mono(700, 34); g.fillStyle = p.me ? '#eafff0' : '#6fcf88'; g.textAlign = 'left'; g.fillText(`${i + 1} ${p.name}${p.me ? ' *' : p.muted ? ' (muted)' : ''}`, x + 42, y, 380); });
    } else {
      say('CODE', 48, 200, 44, '#5fbf78'); for (let i = 0; i < 6; i++) { g.strokeStyle = i === l.typed.length ? '#9dffb0' : '#2d6a41'; g.lineWidth = 5; g.strokeRect(220 + i * 114, 152, 98, 96); if (l.typed[i]) say(l.typed[i], 269 + i * 114, 203, 76, '#eafff0', 'center'); }
      say(l.list.length ? 'PUBLIC LOBBIES' : 'NO PUBLIC LOBBIES RIGHT NOW', 48, 296, 34, '#5fbf78'); const at = Math.max(0, Math.min(l.list.length - 4, l.list.findIndex(x => x.code === l.typed) - 1));
      l.list.slice(at, at + 4).forEach((x, i) => { const y = 346 + i * 46, on = x.code === l.typed; if (on) { g.fillStyle = '#1d4a2f'; g.fillRect(36, y - 23, 888, 46); } const c = on ? '#eafff0' : '#6fcf88'; say(x.code, 56, y, 34, c); mono(700, 34); g.fillText(x.name, 230, y, 540); say(`${x.n}/8`, 904, y, 34, c, 'right'); });
    }
    const bad = l.error || l.code && l.mic.error; say(bad || l.status || (l.code ? l.mic.state === 'off' ? 'Press MIC to talk. 1-8 mutes a player.' : '1-8 mutes a player. MIC mutes you.' : ''), 48, 588, 34, bad ? '#ff9a7a' : '#9dffb0', 'left', 600);
  }
  const api = {
    group, boxes, keys, deck, onKey: null, get page() { return page; }, set page(n) { page = n; for (const k of keys) k.shown = -1; },
    // tips: world-space index fingertips. Only a push from above counts, once per push.
    poke(tips) {
      tips.forEach((tip, i) => {
        const H = hands[i], q = p.copy(tip).applyMatrix4(inv), gap = q.z - TIP_R - KEY_H, k = find(q);
        if (gap > -.001) { H.armed = true; H.held = null; } else if (gap < -.12 || !k && !H.held) H.armed = false;
        if (k && gap < .05 && gap > -.12) k.want = 1;
        if (k && H.armed && !H.held && gap < -FIRE) { H.held = k; H.armed = false; api.onKey?.(k.act, i); }
        if (H.held) H.held.push = Math.min(.014, Math.max(0, -gap)); else if (k && H.armed && gap < 0) k.push = -gap;
      });
    },
    // which key a ray lands on (mouse)
    pick(origin, dir, far = 6) {
      o.copy(origin).applyMatrix4(inv); d.copy(dir).transformDirection(inv); if (d.z > -.01) return null;
      const t = (KEY_H - o.z) / d.z; return t > 0 && t < far ? find(o.addScaledVector(d, t), 0) ?? null : null;
    },
    hover(k) { if (k) k.want = 1; },
    click(k) { k.down = .014; api.onKey?.(k.act, -1); },
    update(dt) {
      let dirty = false; const P = kg.attributes.position, C = kg.attributes.color, e = 1 - Math.exp(-22 * dt);
      for (const k of keys) {
        const to = k.push || 0; k.down = to > k.down ? to : k.down + (to - k.down) * e; k.lit += ((k.want || 0) - k.lit) * e; k.push = k.want = 0;
        const s = k.down * 1000 + k.lit; if (Math.abs(s - k.shown) < .004) continue; k.shown = s; dirty = true; const off = (k.on ?? page) !== page;
        for (let i = 0; i < 20; i++) { const v = k.v + i; if (i < 4 || (i - 4) % 4 > 1) P.setZ(v, off ? -.01 : KEY_H - k.down); else P.setZ(v, off ? -.01 : 0); const b = base[v * 3] * (.86 + .5 * k.lit); C.setXYZ(v, b, b, b); }
      }
      if (dirty) P.needsUpdate = C.needsUpdate = true;
    },
    // state: { name, rgb:[0-9 x3], channel, fur, tip }
    draw(s) {
      if (page) { lobbyPage(s.lobby); st.needsUpdate = true; return; }
      g.fillStyle = '#0d1f16'; g.fillRect(0, 0, 960, 640); g.textBaseline = 'middle';
      const mono = (w, n) => g.font = `${w} ${n}px "Roboto Mono","DejaVu Sans Mono",Menlo,Consolas,monospace`;
      g.fillStyle = '#9dffb0'; mono(700, 62); g.textAlign = 'left'; g.fillText('YOUR COLOR', 48, 72);
      g.textAlign = 'right'; mono(700, 40); g.fillStyle = '#5fbf78'; g.fillText(s.name.toUpperCase(), 912, 74);
      g.fillStyle = '#2d6a41'; g.fillRect(48, 120, 864, 4);
      ['RED', 'GREEN', 'BLUE'].forEach((n, i) => {
        const y = 200 + i * 104, on = i === s.channel;
        if (on) { g.fillStyle = '#1d4a2f'; g.fillRect(36, y - 46, 650, 92); }
        g.textAlign = 'left'; mono(700, 54); g.fillStyle = on ? '#eafff0' : '#6fcf88'; g.fillText(n, 56, y + 2);
        for (let k = 0; k < 9; k++) { g.fillStyle = k < s.rgb[i] ? ['#ff5a4d', '#4fd863', '#5b8dff'][i] : '#17352400'; g.fillRect(256 + k * 37, y - 24, 29, 48); if (k >= s.rgb[i]) { g.strokeStyle = '#2d6a41'; g.lineWidth = 3; g.strokeRect(257.5 + k * 37, y - 22.5, 26, 45); } }
        g.textAlign = 'right'; g.fillStyle = on ? '#eafff0' : '#6fcf88'; g.fillText(s.rgb[i], 668, y + 2);
      });
      const gr = g.createLinearGradient(730, 160, 912, 450); gr.addColorStop(0, s.tip); gr.addColorStop(1, s.fur); g.fillStyle = gr; g.beginPath(); g.roundRect(730, 156, 182, 296, 28); g.fill();
      g.fillStyle = '#2d6a41'; g.fillRect(48, 494, 864, 4);
      g.textAlign = 'left'; mono(600, 35); g.fillStyle = '#9dffb0'; g.fillText('Pick RED, GREEN or BLUE, then 0-9.', 48, 542); g.fillStyle = '#5fbf78'; g.fillText('Top row: ready-made colors.', 48, 592);
      st.needsUpdate = true;
    },
  };
  return api;
}
