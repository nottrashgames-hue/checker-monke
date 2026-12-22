// The spawn gun's floating menu: a chunky panel with real buttons that sink in when you poke them.
import * as THREE from 'three';
import { KINDS } from './physics.js';
export const ITEMS = [['crate', 'Crate'], ['chair', 'Chair'], ['barrel', 'Barrel'], ['clear', 'Clear all']];
const W = .25, H = .352, PX = 3000, INK = '#17330f', HEAD = '"Lilita One", Impact, sans-serif', BODY = 'Nunito, "Trebuchet MS", sans-serif';
const CARD = { w: .226, h: .070 }, CLEAR = { w: .226, h: .040 }, FRONT = .013;
const spot = i => i < 3 ? { ...CARD, y: H / 2 - .092 - i * .0765 } : { ...CLEAR, y: H / 2 - .092 - 3 * .0765 + .0155 };
function rounded(w, h, r) { const s = new THREE.Shape(), x = w / 2, y = h / 2; s.moveTo(-x + r, -y).lineTo(x - r, -y).absarc(x - r, -y + r, r, -Math.PI / 2, 0).lineTo(x, y - r).absarc(x - r, y - r, r, 0, Math.PI / 2).lineTo(-x + r, y).absarc(-x + r, y - r, r, Math.PI / 2, Math.PI).lineTo(-x, -y + r).absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5); return s; }

export function createMenu(geos, mat) {
  const group = new THREE.Group(), cv = document.createElement('canvas'); cv.width = W * PX; cv.height = H * PX; const g = cv.getContext('2d'), tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const face = new THREE.MeshBasicMaterial({ map: tex }), slab = (w, h, r, depth, colour) => {
    // front face shows its own part of the one canvas; the bevelled edge is lit
    const G = new THREE.Group(), e = .0022, body = new THREE.Mesh(new THREE.ExtrudeGeometry(rounded(w - e * 2, h - e * 2, r - e), { depth: depth - e * 2, bevelSize: e, bevelThickness: e, bevelSegments: 3, curveSegments: 8 }).translate(0, 0, e - depth), new THREE.MeshLambertMaterial({ color: colour })), top = new THREE.Mesh(new THREE.ShapeGeometry(rounded(w - e * 2, h - e * 2, r - e), 8), face);
    top.position.z = .0003; G.add(body, top); return Object.assign(G, { body, top, uv(cx, cy) { const p = top.geometry.attributes.position, u = top.geometry.attributes.uv; for (let i = 0; i < p.count; i++) u.setXY(i, .5 + (p.getX(i) + cx) / W, .5 + (p.getY(i) + cy) / H); } });
  };
  const back = slab(W, H, .026, .012, '#c65310'); back.uv(0, 0); group.add(back);
  const cards = ITEMS.map(([kind], i) => { const s = spot(i), c = slab(s.w, s.h, i < 3 ? .015 : .013, .012, '#d9cfb4'); c.uv(0, s.y); c.position.set(0, s.y, FRONT); group.add(c);
    const model = i < 3 && new THREE.Mesh(geos[kind], mat); if (model) { model.position.set(-s.w / 2 + .039, kind === 'chair' ? -.002 : 0, .022); c.add(model); } return { c, model, s, push: 0, grow: 0, size: kind === 'crate' ? .096 : kind === 'chair' ? .088 : .094 }; });
  const rr = (x, y, w, h, r, fill) => { g.fillStyle = fill; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); }, text = (t, x, y, font, fill, align = 'left') => { g.font = font; g.fillStyle = fill; g.textAlign = align; g.fillText(t, x, y); };
  let state = '', shown = 0, T = 0; const v = new THREE.Vector3();
  const api = {
    group, armed: false,
    draw(sel, count, side) {
      const key = [sel, count, side].join(); if (key === state) return; state = key; const X = x => (x + W / 2) * PX, Y = y => (H / 2 - y) * PX, w = cv.width;
      g.textBaseline = 'middle'; g.fillStyle = '#ff7a1c'; g.fillRect(0, 0, w, cv.height); rr(17, 17, w - 34, cv.height - 34, 64, '#fff6df');
      text('Spawn', 58, 92, `400 82px ${HEAD}`, INK); rr(w - 268, 50, 222, 78, 39, '#e6dcc0'); text(`${count} out`, w - 157, 91, `800 42px ${BODY}`, INK, 'center');
      cards.forEach(({ s }, i) => {
        const on = i === sel, x = X(-s.w / 2), y = Y(s.y + s.h / 2), cw = s.w * PX, ch = s.h * PX, clear = i === 3; rr(x, y, cw, ch, clear ? 39 : 45, on ? (clear ? '#d8372b' : '#ff7a1c') : '#ffffff'); const ink = on ? '#fff' : clear ? '#b3261c' : INK;
        if (clear) { text(ITEMS[i][1], x + cw / 2, y + ch / 2 + 2, `400 54px ${HEAD}`, ink, 'center'); return; }
        rr(x + 14, y + 14, 206, ch - 28, 32, on ? '#ffb479' : '#d5ecc6'); text(ITEMS[i][1], x + 252, y + 74, `400 68px ${HEAD}`, ink); const m = KINDS[ITEMS[i][0]].mass;
        text(`${m} kg`, x + 252, y + 148, `800 40px ${BODY}`, ink); for (let k = 0; k < 5; k++) rr(x + 392 + k * 50, y + 137, 40, 22, 11, k < Math.round(m) ? ink : on ? '#ffa565' : '#e3e7da');   // weight at a glance
      });
      text(side < 0 ? '' : `Stick: pick   Trigger: ${sel === 3 ? 'clear' : 'spawn'}   ${side ? 'Y' : 'B'}: hide`, w / 2, cv.height - 58, `800 35px ${BODY}`, '#4d6142', 'center'); tex.needsUpdate = true;
    },
    // a fingertip: buttons follow it down and fire once near the bottom. returns the row pressed, or -1
    poke(tip) {
      cards.forEach(c => c.want = 0); if (!group.visible || shown < .9) { api.armed = false; return -1; }
      const p = group.worldToLocal(v.copy(tip)), i = cards.findIndex(({ s }) => Math.abs(p.x) < s.w / 2 && Math.abs(p.y - s.y) < s.h / 2), gap = p.z - FRONT - .009; if (gap > .003) { api.armed = true; return -1; } if (i < 0 || !api.armed && !api.down) return -1; if (gap < -.05) { api.armed = false; return -1; }
      cards[i].want = Math.min(.010, -gap); if (gap < -.005 && api.armed) { api.armed = false; return i; } return -1;
    },
    update(dt, open, sel, at, head) {
      T += dt; shown = Math.max(0, Math.min(1, shown + (open ? dt / .20 : -dt / .12))); group.visible = shown > 0; if (!group.visible) return;
      const k = shown - 1, pop = open ? 1 + 2.2 * k * k * k + 1.2 * k * k : shown * shown; group.scale.setScalar(Math.max(.02, pop)); group.position.copy(at); group.lookAt(head);
      cards.forEach((c, i) => { const on = i === sel, f = 1 - Math.exp(-dt * 16); c.push += ((c.want ?? 0) - c.push) * (1 - Math.exp(-dt * 40)); c.grow += ((on ? 1 : 0) - c.grow) * f; c.c.position.z = FRONT + c.grow * .006 - c.push; c.c.body.material.color.set(on ? (i === 3 ? '#8f1f16' : '#c65310') : '#d9cfb4'); if (c.model) { c.model.scale.setScalar(c.size * (1 + c.grow * .16)); c.model.rotation.set(.38, on ? (c.spin = (c.spin ?? .65) + dt * 1.7) : (c.spin = .65), 0); } });
      group.updateMatrixWorld();
    },
  };
  document.fonts?.load(`400 60px ${HEAD}`).then(() => document.fonts.load(`800 40px ${BODY}`)).then(() => { state = ''; }).catch(() => {});
  return api;
}
