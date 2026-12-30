// The spawn gun's floating menu: a chunky panel with real buttons that sink in when you poke them.
import * as THREE from 'three';
import { KINDS } from './physics.js';
export const ITEMS = [['crate', 'Crate'], ['chair', 'Chair'], ['barrel', 'Barrel'], ['doll', 'Ragdoll'], ['stander', 'Still NPC'], ['wanderer', 'Walking NPC'], ['shotgun', 'Shotgun'], ['clear', 'Clear all']];
const COLS = 2, CLEAR_AT = ITEMS.length - 1;
// walking the grid with a stick: 'Clear all' is one wide button under it
export function step(i, dx, dy) {
  if (dx) return i === CLEAR_AT || i % COLS + dx < 0 || i % COLS + dx >= COLS ? i : Math.min(i + dx, CLEAR_AT - 1);
  if (i === CLEAR_AT) return dy < 0 ? (Math.ceil(CLEAR_AT / COLS) - 1) * COLS : 0; const n = i + dy * COLS; return n < 0 ? CLEAR_AT : Math.min(n, CLEAR_AT);
}
const W = .25, H = .623, PX = 3000, INK = '#17330f', HEAD = '"Lilita One", Impact, sans-serif', BODY = 'Nunito, "Trebuchet MS", sans-serif';
const CARD = { w: .1085, h: .1165 }, CLEAR = { w: .226, h: .036 }, FRONT = .013, GAP = .009, TOP = .051;
const spot = i => { const row = Math.floor(i / COLS); return i === CLEAR_AT - 1 && CLEAR_AT % COLS ? { w: CLEAR.w, h: CARD.h, x: 0, y: H / 2 - TOP - CARD.h / 2 - row * (CARD.h + GAP) } : i < CLEAR_AT ? { ...CARD, x: (i % COLS - (COLS - 1) / 2) * (CARD.w + GAP), y: H / 2 - TOP - CARD.h / 2 - row * (CARD.h + GAP) } : { ...CLEAR, x: 0, y: H / 2 - TOP - Math.ceil(CLEAR_AT / COLS) * (CARD.h + GAP) - CLEAR.h / 2 }; };
function rounded(w, h, r) { const s = new THREE.Shape(), x = w / 2, y = h / 2; s.moveTo(-x + r, -y).lineTo(x - r, -y).absarc(x - r, -y + r, r, -Math.PI / 2, 0).lineTo(x, y - r).absarc(x - r, y - r, r, 0, Math.PI / 2).lineTo(-x + r, y).absarc(-x + r, y - r, r, Math.PI / 2, Math.PI).lineTo(-x, -y + r).absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5); return s; }

export function createMenu(geos, mat, models = {}) {
  const group = new THREE.Group(), cv = document.createElement('canvas'); cv.width = W * PX; cv.height = H * PX; const g = cv.getContext('2d'), tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const face = new THREE.MeshBasicMaterial({ map: tex }), slab = (w, h, r, depth, colour) => {
    // front face shows its own part of the one canvas; the bevelled edge is lit
    const G = new THREE.Group(), e = .0022, body = new THREE.Mesh(new THREE.ExtrudeGeometry(rounded(w - e * 2, h - e * 2, r - e), { depth: depth - e * 2, bevelSize: e, bevelThickness: e, bevelSegments: 3, curveSegments: 8 }).translate(0, 0, e - depth), new THREE.MeshLambertMaterial({ color: colour })), top = new THREE.Mesh(new THREE.ShapeGeometry(rounded(w - e * 2, h - e * 2, r - e), 8), face);
    top.position.z = .0003; G.add(body, top); return Object.assign(G, { body, top, uv(cx, cy) { const p = top.geometry.attributes.position, u = top.geometry.attributes.uv; for (let i = 0; i < p.count; i++) u.setXY(i, .5 + (p.getX(i) + cx) / W, .5 + (p.getY(i) + cy) / H); } });
  };
  const back = slab(W, H, .026, .012, '#c65310'); back.uv(0, 0); group.add(back);
  const cards = ITEMS.map(([kind], i) => { const s = spot(i), clear = i === CLEAR_AT, c = slab(s.w, s.h, clear ? .013 : .017, .012, '#d9cfb4'); c.uv(s.x, s.y); c.position.set(s.x, s.y, FRONT); group.add(c);
    const model = !clear && (models[kind] ?? new THREE.Mesh(geos[kind], mat)); if (model) { model.position.set(0, kind === 'chair' ? .0145 : kind === 'doll' ? .018 : KINDS[kind].brain ? .021 : .0165, .026); c.add(model); } return { c, model, s, push: 0, grow: 0, size: { crate: .108, chair: .082, barrel: .100, doll: .054, stander: .082, wanderer: .082, shotgun: .150 }[kind] }; });
  const rr = (x, y, w, h, r, fill) => { g.fillStyle = fill; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); }, text = (t, x, y, font, fill, align = 'left') => { g.font = font; g.fillStyle = fill; g.textAlign = align; g.fillText(t, x, y); };
  let state = '', shown = 0, T = 0; const v = new THREE.Vector3();
  const api = {
    group, armed: false,
    draw(sel, count, side) {
      const key = [sel, count, side].join(); if (key === state) return; state = key; const X = x => (x + W / 2) * PX, Y = y => (H / 2 - y) * PX, w = cv.width;
      g.textBaseline = 'middle'; g.fillStyle = '#ff7a1c'; g.fillRect(0, 0, w, cv.height); rr(17, 17, w - 34, cv.height - 34, 64, '#fff6df');
      text('Spawn', 58, 92, `400 82px ${HEAD}`, INK); rr(w - 268, 50, 222, 78, 39, '#e6dcc0'); text(`${count} out`, w - 157, 91, `800 42px ${BODY}`, INK, 'center');
      cards.forEach(({ s }, i) => {
        const on = i === sel, x = X(s.x - s.w / 2), y = Y(s.y + s.h / 2), cw = s.w * PX, ch = s.h * PX, mid = x + cw / 2, clear = i === CLEAR_AT; rr(x, y, cw, ch, clear ? 39 : 51, on ? (clear ? '#d8372b' : '#ff7a1c') : '#ffffff'); const ink = on ? '#fff' : clear ? '#b3261c' : INK;
        if (clear) { text(ITEMS[i][1], mid, y + ch / 2 + 2, `400 52px ${HEAD}`, ink, 'center'); return; }
        rr(x + 14, y + 14, cw - 28, 226, 38, on ? '#ffb479' : '#d5ecc6'); text(ITEMS[i][1], mid, y + 272, `400 ${ITEMS[i][1].length > 9 ? 46 : 54}px ${HEAD}`, ink, 'center'); text(`${KINDS[ITEMS[i][0]].mass} kg`, mid, y + 321, `800 34px ${BODY}`, ink, 'center');
      });
      text(side < 0 ? '' : `Stick: pick   Trigger: ${sel === CLEAR_AT ? 'clear' : 'spawn'}   ${side ? 'Y' : 'B'}: hide`, w / 2, cv.height - 58, `800 35px ${BODY}`, '#4d6142', 'center'); tex.needsUpdate = true;
    },
    // a fingertip: buttons follow it down and fire once near the bottom. returns the row pressed, or -1
    poke(tip) {
      cards.forEach(c => c.want = 0); if (!group.visible || shown < .9) { api.armed = false; return -1; }
      const p = group.worldToLocal(v.copy(tip)), i = cards.findIndex(({ s }) => Math.abs(p.x - s.x) < s.w / 2 && Math.abs(p.y - s.y) < s.h / 2), gap = p.z - FRONT - .009; if (gap > .003) { api.armed = true; return -1; } if (i < 0 || !api.armed && !api.down) return -1; if (gap < -.05) { api.armed = false; return -1; }
      cards[i].want = Math.min(.010, -gap); if (gap < -.005 && api.armed) { api.armed = false; return i; } return -1;
    },
    update(dt, open, sel, at, head) {
      T += dt; shown = Math.max(0, Math.min(1, shown + (open ? dt / .20 : -dt / .12))); group.visible = shown > 0; if (!group.visible) return;
      const k = shown - 1, pop = open ? 1 + 2.2 * k * k * k + 1.2 * k * k : shown * shown; group.scale.setScalar(Math.max(.02, pop)); group.position.copy(at); group.lookAt(head);
      cards.forEach((c, i) => { const on = i === sel, f = 1 - Math.exp(-dt * 16); c.push += ((c.want ?? 0) - c.push) * (1 - Math.exp(-dt * 40)); c.grow += ((on ? 1 : 0) - c.grow) * f; c.c.position.z = FRONT + c.grow * .006 - c.push; c.c.body.material.color.set(on ? (i === CLEAR_AT ? '#8f1f16' : '#c65310') : '#d9cfb4'); if (c.model) { c.model.scale.setScalar(c.size * (1 + c.grow * .16)); c.model.rotation.set(.30, on ? (c.spin = (c.spin ?? .65) + dt * 1.7) : (c.spin = .65), 0); } });
      group.updateMatrixWorld();
    },
  };
  document.fonts?.load(`400 60px ${HEAD}`).then(() => document.fonts.load(`800 40px ${BODY}`)).then(() => { state = ''; }).catch(() => {});
  return api;
}
