import * as THREE from 'three';
import { furTexture, noiseTexture } from './textures.js';
import { createAvatar, PALM } from './avatar.js';
import { Locomotion, BODY_H } from './locomotion.js';
import { createWorld } from './world.js';
import { createPhysics, PUMP } from './physics.js';
import { createFight } from './fight.js';
import { through } from './anatomy.js';
import { createRopes } from './rope.js';
import { loadFlesh } from './flesh.js';
import { loadInsides, woundUniforms } from './wounds.js';
import { createItems, loadSculpts, loadGuns } from './items.js';
import { Net, randomName, nameOf } from './net.js';
import { Sync } from './sync.js';
import { createPlayers } from './players.js';
import { createPanel } from './lobby.js';
import { ground } from './ground.js';
import * as sfx from './audio.js';
import { createVoice, VOICE } from './voice.js';

const V3 = THREE.Vector3, $ = id => document.getElementById(id), Y = new V3(0, 1, 0);
const renderer = new THREE.WebGLRenderer({ antialias: true, stencil: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(innerWidth, innerHeight); $('stage').append(renderer.domElement);
renderer.xr.enabled = true; renderer.xr.setReferenceSpaceType('local-floor'); renderer.xr.setFoveation(1);

const scene = new THREE.Scene(), rig = new THREE.Group(), camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, .03, 800);
rig.add(camera); scene.add(rig);
scene.add(new THREE.HemisphereLight(0xe6ebf4, 0x8f7763, 2.5));
const sun = new THREE.DirectionalLight(0xf4f2ee, 1.1); sun.position.set(.45, .75, .40); scene.add(sun);

const PALETTE = [ // fur, tips, skin
  ['Tangerine', '#e2601a', '#ffa850', '#cfc0b2'], ['Blueberry', '#1f5fd0', '#5aa6ff', '#c6c8d0'], ['Bubblegum', '#d63c86', '#ff8fc0', '#dcc2c4'],
  ['Banana', '#d9a214', '#ffe063', '#a08a74'], ['Grape', '#6a35c4', '#ab7dff', '#c2b8cc'], ['Snow', '#b9c3cc', '#ffffff', '#80858e'], ['Classic', '#4a3a32', '#80685a', '#a89a90'],
];
const U = {
  uFurTex: { value: furTexture() }, uNoise: { value: noiseTexture() }, uTime: { value: 0 }, uCenter: { value: new V3() }, uShadow: { value: [] },
  uScan: { value: 1 }, ...woundUniforms(), uFur: { value: new THREE.Color() }, uTip: { value: new THREE.Color() }, uSkin: { value: new THREE.Color() },
};
// colour is a palette index, or -1 for one mixed on the computer; rgb is 0-9 per channel
let colour = 0, rgb = [0, 0, 0], channel = 0, world = null;
const save = (k, v) => { try { localStorage.setItem(k, v); } catch {} }, hex = c => '#' + c.getHexString();
const paint = (name, fur, tip, skin) => {
  U.uFur.value.set(fur); U.uTip.value.set(tip); U.uSkin.value.set(skin); save('fur', colour); save('rgb', rgb.join(''));
  screen = { name, fur: hex(U.uFur.value), tip: hex(U.uTip.value) }; redraw(); recolour?.();
};
let screen = null, recolour = null, lobby = { mic: { state: 'off', error: '' }, code: '', typed: '', list: [], players: [], status: '', error: '' }; const redraw = () => world?.computer.draw({ ...screen, rgb, channel, lobby });
const setColour = i => { colour = (i + PALETTE.length) % PALETTE.length; const p = PALETTE[colour], n = parseInt(p[1].slice(1), 16); rgb = [16, 8, 0].map(s => Math.round((n >> s & 255) / 255 * 9)); paint(...p); };
const setRGB = v => {
  colour = -1; rgb = v; const s = rgb.map(d => d / 9), css = c => `rgb(${c.map(x => Math.round(x * 255)).join(',')})`, mix = (c, t, k) => c.map((x, i) => x + (t[i] - x) * k);
  paint('Custom', css(mix(s, [.16, .15, .15], .12)), css(mix(s, [1, 1, 1], .34)), css(mix([.79, .75, .72], s, .10)));
};

const loco = new Locomotion(); world = createWorld(scene, U, PALETTE); loco.boxes.push(...world.boxes); loco.map = world.map;
{ let f = 0, m = ''; try { f = +localStorage.getItem('fur') || 0; m = localStorage.getItem('rgb') || ''; } catch {} f === -1 && /^\d{3}$/.test(m) ? setRGB([...m].map(Number)) : setColour(f < 0 ? 0 : f); }
world.computer.onKey = ([what, n], side) => {
  if (what === 'page') { world.computer.page = n; listen(); redraw(); } else if (what === 'lobby') lobbyKey(n); else if (what === 'digit' && world.computer.page && net.online) { const p = lobby.players[n - 1]; if (p && !p.me) voice.mute(p.id); } else if (what === 'digit' && world.computer.page) { typed = (typed.length > 5 ? '' : typed) + n; net.error = ''; tellLobby(); }
  else if (what === 'preset') setColour(n); else if (what === 'channel') { channel = n; redraw(); } else setRGB(rgb.map((d, i) => i === channel ? n : d));
  sfx.key(what === 'page' || what === 'lobby' ? 'channel' : what); if (side >= 0) buzz(side, .5, 22);
};
const [avatar, physics, sculpts, flesh, guns] = await Promise.all([loadInsides().then(x => createAvatar(U, world.stencil, x)), createPhysics(world.boxes), loadSculpts(['gun', 'gob']), loadFlesh(), loadGuns(renderer), world.ready]);
const items = createItems(scene, { renderer, physics, stencil: world.stencil, reflMatrix: world.reflMatrix, stand: world.stand, sculpts, guns, flesh, avatar, U, palette: PALETTE }); U.uShadow.value = avatar.shadow;
avatar.refl.root.matrix.copy(world.reflMatrix); scene.add(avatar.real.root, avatar.refl.root);

/* ---------- other players ---------- */
let myName = null; try { myName = JSON.parse(localStorage.getItem('name')); } catch {} if (!Array.isArray(myName) || !nameOf(myName) || /undefined/.test(nameOf(myName))) { myName = randomName(); save('name', JSON.stringify(myName)); }
const net = new Net(() => ({ name: myName, look: [U.uFur, U.uTip, U.uSkin].map(c => hex(c.value)) })), sync = new Sync(physics, { tell: (x, to) => net.tell(x, to), blast: b => net.blast(b) }), players = createPlayers(scene, avatar, { U, stencil: world.stencil, reflMatrix: world.reflMatrix, injury: items.injury });
let typed = '', lobbies = [], crowd = 0, repaint = 0; const panel = createPanel($('mp'), { host: o => net.host(o), join: c => net.join(c), leave: () => net.leave(), mic: () => voice.toggle(), mute: p => voice.mute(p.id), onOpen: on => { $('ui').classList.toggle('friends', on); listen(); tellLobby(); } });
// nobody hears you from the menu page, or while the headset is off
const idOf = no => { const i = net.roster.get(no); return i ? `${no}:${i.name}` : ''; }, voice = createVoice({ audio: sfx.output, blast: b => net.blast(b), live: () => net.state === 'on' && net.roster.size > 1 && mode !== 'menu' && sfx.output()?.ac.state === 'running', onChange: () => tellLobby() });
// the list of public lobbies is only fetched while somebody is looking at it
function listen() { const want = (panel.open || world.computer.page === 1) && !net.online; if (want && !net.unwatch) net.watch(l => { lobbies = l.sort((a, b) => a.code < b.code ? -1 : 1); tellLobby(); }); else if (!want && net.unwatch) { net.unwatch(); lobbies = []; } }
function tellLobby() {
  const list = [...net.roster].sort((a, b) => a[0] - b[0]).map(([no, i]) => ({ id: idOf(no), muted: voice.isMuted(idOf(no)), name: nameOf(i.name), fur: i.look[0], me: no === net.no })), status = { off: panel.open || world.computer.page ? 'Type a code, or host your own.' : '', busy: 'Connecting...', on: list.length > 1 ? '' : 'Waiting for others to join.', moving: 'The host left. Getting everyone back together...' }[net.state];
  lobby = { state: net.state, code: net.online ? net.code : '', open: net.open, typed, list: lobbies, players: list, status, error: net.error, mic: { state: voice.state, error: voice.error } }; panel.draw(lobby); if (world.computer.page) redraw(); $('who').textContent = lobby.code ? `Lobby ${lobby.code}, ${list.length} playing` : ''; $('micro').textContent = !lobby.code ? '' : voice.error || `M mic: ${{ off: 'off', asking: 'asking...', on: 'on', muted: 'muted' }[voice.state]}`;
}
function lobbyKey(what) {
  if (what === 'public' || what === 'private') net.host(what === 'public'); else if (what === 'leave') net.leave(); else if (what === 'mic') { if (net.online) voice.toggle(); return; } else if (net.online) return; else if (what === 'join') net.join(typed); else if (what === 'erase') typed = typed.slice(0, -1); else if (what === 'next' && lobbies.length) typed = lobbies[(lobbies.findIndex(l => l.code === typed) + 1) % lobbies.length].code;
  tellLobby();
}
net.onState = () => { sync.hostNo = net.hostNo; if (sync.on) sync.roster([...net.roster.keys()]); if (net.state === 'on' && net.roster.size > crowd && crowd && mode !== 'menu') sfx.key('preset'); crowd = net.state === 'on' ? net.roster.size : 0; listen(); tellLobby(); };
net.onJoined = first => { sync.hostNo = net.hostNo; sync.start(net.no, first); sync.roster([...net.roster.keys()]); if (!first && mode !== 'menu') stepAside(); };
net.onGuest = no => sync.greet(no); net.onLeft = () => { sync.stop(); fight.left(); voice.leave(); }; net.onBlob = (no, v) => v.getUint8(0) === VOICE ? voice.got(no, v) : sync.got(no, v);
net.onEvent = (no, m) => { if (m.e === 'tap') { const p = players.all.get(no); if (p?.on && (m.h === 0 || m.h === 1) && m.p >= 0 && m.p <= 1 && mode !== 'menu') { const at = p.hands[m.h].palm; sfx.tapAt((.2 + m.p * .8) * loud(at) ** 2, side(at), m.w === 'wood' ? 'wood' : 'ground'); } } else if (!ropes.hear(no, m) && !fight.hear(no, m)) sync.hear(no, m); };
sync.onSound = (p, power) => physics.onImpact(p, power); sync.onArrive = (p, from) => { items.arrive(p, players.all.get(from)?.gun?.pos.clone()); if (mode !== 'menu' && loud(p.pos) > .2) sfx.zap(); };
items.mayClear = p => sync.mayClear(p); recolour = () => { clearTimeout(repaint); repaint = setTimeout(() => net.changed(), 250); };
addEventListener('pagehide', () => net.leave());
// everyone starts in the same place, so stand next to each other rather than inside each other
const spot = () => { const k = sync.on ? net.no % 8 : 0; return [k ? (k & 1 ? 1 : -1) * Math.ceil(k / 2) * .85 : 0, k > 4 ? .9 : 0]; };
function stepAside() { const h = toWorld(headL), [x, z] = spot(); if (Math.hypot(h.x, h.z) < 1) standAt(x, z, h.y - ground.at(h.x, h.z)); }
// puts you down here with your head this far above the ground
function standAt(x, z, up) { const h = toWorld(headL); loco.pos.add(new V3(x - h.x, ground.at(x, z) + up - h.y, z - h.z)); loco.reset(headL, handsL, toWorld); }

/* ---------- shared player state (rig-local) ---------- */
let rigYaw = 0, mode = 'menu', third = true, snapReady = true;
const headL = new V3(0, 1.6, 0), headQL = new THREE.Quaternion(), handsL = [new V3(.27, 1.03, -.25), new V3(-.27, 1.03, -.25)];
const hand = [0, 1].map(() => ({ palm: new V3(), fwd: new V3(0, 0, -1), up: new V3(0, 1, 0), curl: [.2, .25, .2], fwdL: new V3(0, 0, -1), upL: new V3(0, 1, 0), want: [.2, .25, .2], source: null, prev: [], grip: false, near: null, q: new THREE.Quaternion() }));
const rigQ = new THREE.Quaternion(), toWorld = p => p.clone().applyQuaternion(rigQ).add(loco.pos);
const turn = a => { const h = toWorld(headL); rigYaw += a; rigQ.setFromAxisAngle(Y, rigYaw); loco.pos.add(h.sub(toWorld(headL))); hand.forEach((_, i) => { loco.hands[i].last.sub(h2()).applyAxisAngle(Y, a).add(h2()); loco.hands[i].touching = false; }); physics.swing(h2(), a); loco.turned(a); loco.rebase(headL, handsL, toWorld); };
const h2 = () => toWorld(headL);
const buzz = (i, a, ms) => { try { hand[i].source?.gamepad?.hapticActuators?.[0]?.pulse(a, ms); } catch {} };
loco.onTap = (i, p, what) => { if (mode === 'menu') return; if (sync.on) sync.tell({ e: 'tap', h: i, p: +p.toFixed(2), w: what === 'wood' ? 'wood' : 'ground' }); sfx.tap(i, p, what); buzz(i, .2 + p * .5, 28 + p * 30); };
loco.onLand = v => { if (mode !== 'menu') sfx.land(Math.min(1, v / 8)); };

/* ---------- hands and props ---------- */
loco.onPress = (i, p, at, gap, dt) => p.player ? fight.press(i, p, gap, dt) : physics.press(p, at, gap, dt); loco.onHit = (i, p, at, v) => p.player ? fight.hit(i, p, at, v) : physics.hit(p, at, v);
const side_ = p => side(p), loud = p => Math.max(0, 1 - p.distanceTo(headW) / 14), ear = new V3(), side = p => { ear.setFromMatrixColumn((renderer.xr.isPresenting ? renderer.xr.getCamera() : camera).matrixWorld, 0); const d = p.distanceTo(headW); return (p.x - headW.x) * ear.x / (d + .3) + (p.y - headW.y) * ear.y / (d + .3) + (p.z - headW.z) * ear.z / (d + .3); };
physics.onImpact = (p, power) => { sync.thud(p, power); if (mode === 'menu') return; sfx.thud(p.kind, power * loud(p.pos), side(p.pos)); physics.holds.forEach((H, i) => { if (H?.prop === p) buzz(i, .15 + power * .6, 20 + power * 40); }); };
physics.onHurt = (p, at, power) => { if (!p.doll.shown) { const w = at.clone().sub(p.pos).applyQuaternion(p.q.clone().invert()); waiting.push([p.doll, () => items.injury.hurt(p, w.applyQuaternion(p.q).add(p.pos), power)]); return; } items.injury.hurt(p, at, power); sfx.hurt(power * loud(at), side(at)); for (const i of [0, 1]) if (hand[i].palm.distanceTo(at) < .3) buzz(i, .3 + power * .6, 45); };
const fight = createFight({ physics, items, players, sync, loco, camera, sfx, buzz, loud, side, tell: m => net.tell(m), me: () => ({ menu: mode === 'menu', look: net.info().look }), nameOfNo: no => { const i = net.roster.get(no); return i ? nameOf(i.name) : 'Somebody'; }, respawn: () => standAt(...spot(), BODY_H + .05), hand, ropes: () => ropes });
const ropes = createRopes(scene, { physics, sync, players, injury: items.injury, loco, hand, stencil: world.stencil, reflMatrix: world.reflMatrix, tell: m => net.tell(m), sfx, buzz, loud, side });
loco.held = { get 0() { return physics.holds[0] ?? fight.clutch[0]; }, get 1() { return physics.holds[1] ?? fight.clutch[1]; } }; loco.onBump = fight.bump; physics.onStruck = fight.struck;
// a body that has only just appeared has no skin to put holes in until it has been drawn once
const waiting = []; sync.onTorn = (doll, side, t) => { const go = () => { items.gore.off(doll, side, t, !!doll.quietOff); if (!doll.quietOff) { const at = doll.parts[3 + side * 3].pos; sfx.snap(loud(at), side_(at)); } }; if (doll.shown) go(); else { doll.quietOff = true; waiting.push([doll, go]); } }; sync.onShot = (doll, hits, quiet) => { if (doll.shown) items.gore.shot(doll, hits, quiet); else waiting.push([doll, hits, quiet]); };
sync.onRack = (p, home) => { sfx.rack(home, loud(p.pos), side(p.pos)); if (!home) items.eject(p); physics.holds.forEach((h, i) => h?.prop === p && buzz(i, home ? .8 : .5, home ? 45 : 30)); }; items.onShell = (at, v) => { if (v > .5) sfx.shell(Math.min(1, v / 3) * loud(at), side(at)); };
physics.onRelease = (H, i) => { hand[i].grip = false; buzz(i, .12, 15); };
const basis = new THREE.Matrix4(), bx = new V3(), by = new V3(), bz = new V3();
const handQuat = (fwd, up, out) => { bz.copy(fwd).normalize().negate(); by.copy(up).addScaledVector(bz, -up.dot(bz)).normalize(); bx.crossVectors(by, bz); return out.setFromRotationMatrix(basis.makeBasis(bx, by, bz)); };
const gunHand = () => items.side(), useless = i => mode !== 'menu' && fight.H.useless(i);
function grab(i, opt) {
  const H = hand[i]; if (fight.S.dead || useless(i)) return null; if (!opt && !physics.holds[i] && ropes.grab(i, H.palm, .055)) { sfx.grab(); buzz(i, .3, 25); return null; } const got = physics.grab(i, H.palm, handQuat(H.fwd, H.up, H.q), opt); if (!got) { if (!opt && ropes.grab(i, H.palm)) { sfx.grab(); buzz(i, .3, 25); return null; } if (!opt && fight.grab(i, H.palm)) { sfx.grab(); buzz(i, .6, 45); } return null; }
  H.palm.copy(got.anchor); sfx.grab(); buzz(i, .45, 35); if (got.prop === items.gun) items.open = true; return got;
}
function fire(i) { const what = items.fire(headW); if (what === 'clear') sfx.clear(); else sfx.zap(); buzz(i, .7, 45); }
items.onSelect = () => sfx.key('digit'); items.gore.onWet = (what, pos, v) => { if (mode !== 'menu') sfx.wet(what, v * loud(pos), side(pos)); };

/* ---------- VR ---------- */
const tmpQ = new THREE.Quaternion(), aim = new V3(), gx = new V3();
let xrSeen = [false, false];
function readXR(frame) {
  const space = renderer.xr.getReferenceSpace(), vp = frame.getViewerPose(space); if (!vp) return false;
  const t = vp.transform; headL.copy(t.position); headQL.copy(t.orientation);
  for (const src of frame.session.inputSources) {
    const i = src.handedness === 'right' ? 0 : src.handedness === 'left' ? 1 : -1; if (i < 0 || !src.gripSpace) continue;
    const g = frame.getPose(src.gripSpace, space), a = frame.getPose(src.targetRaySpace, space), H = hand[i]; H.source = src;
    if (g) {
      tmpQ.copy(g.transform.orientation);
      const knuckle = H.fwdL.set(0, -1, 0).applyQuaternion(tmpQ); H.upL.set(0, 0, -1).applyQuaternion(tmpQ);
      if (a) knuckle.multiplyScalar(.45).addScaledVector(aim.set(0, 0, -1).applyQuaternion(tmpQ.copy(a.transform.orientation)), .55);
      knuckle.normalize(); handsL[i].copy(g.transform.position).addScaledVector(knuckle, .045); xrSeen[i] = true;
    }
    const gp = src.gamepad; if (!gp) continue; const B = gp.buttons, tr = B[0]?.value || 0, sq = B[1]?.value || 0;
    H.want[0] = .10 + tr * .85; H.want[1] = .13 + sq * .82;
    H.want[2] = [3, 4, 5, 6].some(k => B[k]?.touched || B[k]?.pressed) ? .75 : .05 + sq * .2;
    const edge = k => { const d = !!B[k]?.pressed, was = H.prev[k]; H.prev[k] = d; return d && !was; };
    // grip: close on whatever the palm is next to, let go to drop or throw it
    if (sq > .6 && !H.grip) { H.grip = true; grab(i); } else if (sq < .35 && H.grip) { H.grip = false; physics.release(i); fight.letGo(i); ropes.release(i); }
    const close = !physics.holds[i] && !H.grip ? physics.nearest(H.palm)?.prop ?? null : null; if (close && close !== H.near) buzz(i, .12, 12); H.near = close;
    const b = edge(5), pull = tr > .6 && !H.pull; H.pull = tr > (H.pull ? .35 : .6); if (pull) fight.trigger(i);
    if (gunHand() === i) { // holding the spawn gun
      if (b) { items.toggle(); sfx.key('channel'); buzz(i, .3, 25); } if (pull) fire(i);
      const sx = gp.axes[2] ?? 0, sy = gp.axes[3] ?? 0, m = Math.max(Math.abs(sx), Math.abs(sy)); // the stick walks round the grid
      if (items.open && !H.flick && m > .7) { H.flick = true; if (Math.abs(sx) > Math.abs(sy)) items.move(Math.sign(sx), 0); else items.move(0, Math.sign(sy)); } else if (m < .35) H.flick = false;
    }
    if (i === 0) { const x = items.open && gunHand() === 0 ? 0 : gp.axes[2] ?? gp.axes[0] ?? 0; if (snapReady && Math.abs(x) > .7 && Math.abs(x) > Math.abs(gp.axes[3] ?? 0)) { turn(-Math.sign(x) * Math.PI / 4); snapReady = false; } else if (Math.abs(x) < .35) snapReady = true; }
  }
  // a controller that has not reported yet just hangs by the player's side
  for (const i of [0, 1]) if (!xrSeen[i]) handsL[i].set(i ? -.25 : .25, headL.y - .5, headL.z - .2);
  return true;
}
let session = null;
async function enterVR() {
  sfx.unlockAudio(); $('note').textContent = '';
  try {
    session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor'] });
    session.addEventListener('end', () => { session = null; setMode('menu'); });
    session.addEventListener('visibilitychange', () => session?.visibilityState === 'visible' ? sfx.resumeAudio() : sfx.suspendAudio());
    // some headsets cannot say where the floor is: head height is worked out from the head anyway
    const floor = await session.requestReferenceSpace('local-floor').then(() => true, () => false); renderer.xr.setReferenceSpaceType(floor ? 'local-floor' : 'local');
    xrSeen = [false, false]; xrFirst = true; setMode('vr'); // before the first headset frame, and never waiting on anything optional: that left people stuck in the menu scene
    await renderer.xr.setSession(session);
    try { const r = session.supportedFrameRates; if (r?.length && session.updateTargetFrameRate) session.updateTargetFrameRate([...r].filter(x => x <= 90).pop() ?? r[0]).catch(() => {}); } catch {}
  } catch (e) { session?.end().catch(() => {}); session = null; setMode('menu'); $('note').textContent = `VR did not start: ${e.message}`; }
}
let xrFirst = false;

/* ---------- desktop: the same physics, driven by simulated arm swings ---------- */
const keys = new Set(), look = { yaw: 0, pitch: 0 }; let phase = 0, slam = 0, walkT = 0, punch = 0, pumping = 0; const PUNCH = .30, RACK = .56, fore = new V3();
function readDesktop(dt, demo) {
  headL.set(0, 1.6, 0); headQL.setFromEuler(new THREE.Euler(demo ? Math.sin(U.uTime.value * .5) * .05 : look.pitch, demo ? Math.sin(U.uTime.value * .37) * .16 : look.yaw, 0, 'YXZ'));
  const k = c => keys.has(c) ? 1 : 0; let mx = 0, mz = 0;
  if (!demo) { mx = Math.max(k('KeyD'), k('ArrowRight')) - Math.max(k('KeyA'), k('ArrowLeft')); mz = Math.max(k('KeyS'), k('ArrowDown')) - Math.max(k('KeyW'), k('ArrowUp')); }
  const moving = mx || mz, run = k('ShiftLeft') || k('ShiftRight'), ml = Math.hypot(mx, mz) || 1; mx /= ml; mz /= ml;
  walkT += ((moving ? 1 : 0) - walkT) * Math.min(1, dt * 12); phase += dt / (run ? .42 : .64);
  if (slam > 0) slam = Math.max(0, slam - dt); if (punch > 0) punch = Math.max(0, punch - dt); if (pumping > 0 && (pumping = Math.max(0, pumping - dt)) === 0) physics.release(1);
  const yq = tmpQ.setFromAxisAngle(Y, demo ? 0 : look.yaw);
  for (const i of [0, 1]) {
    const s = i ? -1 : 1, t = (phase + i * .5) % 1, st = .55; let a, y;
    if (t < st) { a = -.40 + .56 * (t / st); y = -.605; } else { const u = (t - st) / (1 - st); a = .16 - .56 * (u * u * (3 - 2 * u)); y = -.605 + Math.sin(u * Math.PI) * .24; }
    const o = new V3(s * .27 + mx * (a + .1), y, mz ? -mz * a : -.18), idle = new V3(s * .29, -.560, -.20), H = hand[i];
    if (demo) { // menu pose: one hand waves
      idle.set(s * .33, -.555, -.12); const w = Math.sin(U.uTime.value * 7); if (!i) idle.set(.42 + w * .035, -.02, -.20);
      H.fwdL.set(i ? -.1 : .12 + w * .28, i ? -.25 : 1, i ? -1 : -.12).normalize(); H.upL.set(i ? 1 : -1, i ? .5 : .1, i ? -.4 : .1); H.want = i ? [.1, .1, .1] : [.03, .02, .02];
    } else {
      o.lerp(idle, 1 - walkT); if (slam > 0) { const q = 1 - slam / .34; o.set(s * .24, q < .45 ? -.36 : -.36 - .55 * Math.min(1, (q - .45) / .4), -.16); }
      H.fwdL.set(-s * .12, -.35, -1).normalize().applyQuaternion(yq); H.upL.set(-s, .35, 0).applyQuaternion(yq); const c = .06 + .3 * walkT * (t < st ? 0 : 1); H.want = [c, c, .1];
    }
    if (!demo && !i && (punch > 0 || fight.clutch[0])) { const u = punch > 0 ? 1 - punch / PUNCH : 0, k = fight.clutch[0] ? .62 : u < .25 ? -u * .4 : Math.sin((u - .25) / .75 * Math.PI) * .95; o.set(.17 - k * (punch > 0 ? .24 : .10), -.24 + k * .08, -.22 - k * .62).applyEuler(new THREE.Euler(look.pitch, 0, 0)); H.fwdL.set(0, 0, -1).applyQuaternion(headQL); H.upL.set(-.3, 1, 0).applyQuaternion(headQL); H.want = punch > 0 ? [.95, .95, .8] : H.want; }
    if (!demo && !i && physics.holds[0]) { // carrying something: hold it out where you look
      const gun = !!physics.holds[0].prop.K.grip; o.set(gun ? .20 : .16, gun ? -.17 : -.20, gun ? -.42 : -.46).applyEuler(new THREE.Euler(look.pitch, 0, 0)); if (physics.holds[0].prop.arm) H.fwdL.set(0, 0, -3).applyEuler(new THREE.Euler(look.pitch, 0, 0)).sub(o).applyQuaternion(yq).normalize(); else H.fwdL.set(0, 0, -1).applyQuaternion(headQL); H.upL.set(0, 1, 0).applyQuaternion(headQL); }
    if (!demo && (keys.has('KeyH') || ropes.bound) && !physics.holds[0]) { o.set(s * .055, -.24, -.46).applyEuler(new THREE.Euler(look.pitch * .5, 0, 0)); H.fwdL.set(0, .1, -1).applyQuaternion(yq); H.upL.set(-s, .3, 0).applyQuaternion(yq); H.want = [.35, .35, .3]; } else if (!demo && !i && ropes.holding(0)) o.set(.20, -.22, -.42).applyEuler(new THREE.Euler(look.pitch, 0, 0));
    if (!demo && keys.has('KeyF')) { const w = fight.H.wounds.filter(w => w.rate > .0004 && !(w.no > 1 && (w.no > 4 ? 1 : 0) === i)).sort((a, b) => b.rate - a.rate)[0]; if (w) o.copy(items.injury.self.world(w.no, w.at)).sub(loco.pos).applyQuaternion(rigQ.clone().invert()).sub(headL).applyQuaternion(yq.clone().invert()).multiplyScalar(1.06); }
    handsL[i].copy(demo ? idle : o).applyQuaternion(yq).add(headL);
    if (i && pumping > 0 && physics.holds[0]?.prop.arm) { const u = 1 - pumping / RACK, k = u < .15 ? 0 : u < .45 ? (u - .15) / .3 : u < .55 ? 1 : u < .85 ? 1 - (u - .55) / .3 : 0; handsL[1].copy(PUMP.at).setY(PUMP.at.y - .02).sub(physics.holds[0].la).setZ(PUMP.at.z - physics.holds[0].la.z + k * PUMP.travel * 1.2).applyQuaternion(headQL).add(handsL[0]); H.fwdL.set(.5, .2, -1).normalize().applyQuaternion(headQL); H.upL.set(-1, .2, 0).applyQuaternion(headQL); } // the left hand works the pump
  }
}

/* ---------- frame ---------- */
const bz2 = new V3(), by2 = new V3(), headW = new V3(), headQW = new THREE.Quaternion(), camP = new V3(), camT = new V3(), camPos = new V3(0, 1, -2), camLook = new V3(); let orbit = 0;
function clearGround(H, p) { // fingers lie flat on a surface rather than sinking into it
  const len = .140, minY = -(p.y - ground.at(p.x, p.z) - .019) / len; if (H.fwd.y < minY && minY > -1) { const m = Math.max(minY, -.95), h = Math.hypot(H.fwd.x, H.fwd.z); if (h < .15) H.fwd.addScaledVector(gx.set(0, 0, -1).applyQuaternion(headQW).setY(0).normalize(), .3); const k = Math.sqrt(1 - Math.min(m * m, .99)) / Math.hypot(H.fwd.x, H.fwd.z); H.fwd.set(H.fwd.x * k, m, H.fwd.z * k).normalize(); }
}
// holding flesh: your hand keeps to its place on the body, but the little shakes of the pull are taken out. What is smoothed
// is how far the hand is from where you really hold it, so it never lags behind you
const sq = new THREE.Quaternion(), sv = new V3();
function steady(H, G, t, i, dt) {
  const k = G.age < .03 ? 1 : 1 - Math.exp(-22 * dt); physics.handQuat(i, sq); H.off ??= new V3(); H.offQ ??= new THREE.Quaternion(); H.off.lerp(sv.copy(G.anchor).sub(t.pos), k); H.palm.copy(t.pos).add(H.off); sv.copy(H.palm).sub(G.anchor).clampLength(0, .012); H.palm.copy(G.anchor).add(sv);
  sq.premultiply(tmpQ.copy(t.quat).invert()); H.offQ.slerp(sq, k); H.q.copy(t.quat).multiply(H.offQ); 
}
const nobody = [0, 1].map(() => ({ pos: new V3(0, 90, 0), quat: new THREE.Quaternion() })), targets = [0, 1].map(() => ({ pos: new V3(), quat: new THREE.Quaternion() }));
function simulate(dt) {
  loco.shapes.length = 0; for (const p of physics.props) if (!physics.isHeld(p) && p.letgo === undefined && !p.theirs && !p.body.isFixed() && p.pos.distanceToSquared(headW) < 4) loco.shapes.push(...p.shapes);
  if (ropes.join(handsL)) { aim.copy(hand[0].fwdL).add(hand[1].fwdL); if (aim.lengthSq() > .1) for (const H of hand) H.fwdL.copy(aim).normalize(); }
  fight.step(dt, targets); const live = mode !== 'menu'; loco.power = live ? fight.H.power : 1; for (const i of [0, 1]) { loco.numb[i] = live && useless(i); loco.meek[i] = !renderer.xr.isPresenting; }
  if (live) { headW.copy(toWorld(headL)); hand.forEach((H, i) => { const t = targets[i]; t.pos.copy(loco.reach(headW, toWorld(handsL[i]))); handQuat(bz2.copy(H.fwdL).applyQuaternion(rigQ), by2.copy(H.upL).applyQuaternion(rigQ), t.quat); }); physics.guide(targets); }
  if (!fight.S.dead) loco.step(dt, headL, handsL, toWorld);
  headW.copy(toWorld(headL)); headQW.copy(rigQ).multiply(headQL);
  hand.forEach((H, i) => {
    const L = loco.hands[i], t = targets[i]; t.pos.copy(loco.reach(headW, toWorld(handsL[i]))); handQuat(bz2.copy(H.fwdL).applyQuaternion(rigQ), by2.copy(H.upL).applyQuaternion(rigQ), t.quat);
    if (physics.holds[i]) { if (physics.holds[i].probes) t.pos.copy(L.last); return; } H.palm.copy(fight.clutch[i]?.shown ?? L.last); H.fwd.copy(H.fwdL).applyQuaternion(rigQ).normalize(); H.up.copy(H.upL).applyQuaternion(rigQ);
    if (!fight.clutch[i]) clearGround(H, H.palm); if (Math.abs(H.up.dot(H.fwd)) > .98) H.up.set(0, 1, .2);
    H.curl = fight.clutch[i] ? [.55, .55, .45] : ropes.holding(i) ? [.92, .92, .6] : L.touching ? H.want.map(c => c * .25) : H.want;
  });
  if (mode !== 'menu' && !fight.S.dead) physics.step(dt, targets, headW); else if (sync.on || fight.S.dead) physics.step(dt, nobody, null); // the shared world carries on behind the menu
  // a hand that holds something goes where the thing is: heavy things lag, jammed things stop
  physics.holds.forEach((G, i) => { if (!G) return; const H = hand[i], g = G.main; if (G.prop.doll) steady(H, G, targets[i], i, dt); else { H.palm.copy(G.anchor); physics.handQuat(i, H.q); } H.fwd.set(0, 0, -1).applyQuaternion(H.q); H.up.set(0, 1, 0).applyQuaternion(H.q); H.curl = g ? [.35 + H.want[0] * .5, .85, .5] : [.42, .42, .35]; });
  avatar.limbs.off = fight.H.off; avatar.limbs.limp = [0, 1].map(i => useless(i)); avatar.update(dt, headW, headQW, hand, loco.vel); ropes.step(dt);
}
const away = new V3(0, 99, 0); let strain = 0;
// a slow computer gets lighter shapes, then no more than one pixel per point, one step at a time. It never goes back up, so it cannot flicker between them
const pace = { step: 0, n: -120, sum: 0 };
function ease(dt) {
  if (dt >= .1 || document.hidden || pace.step > 1 || ++pace.n <= 0) return; pace.sum += dt; if (pace.n < 120) return; const slow = pace.sum / pace.n > 1 / 48; pace.n = 0; pace.sum = 0; if (!slow) return; pace.n = -30;
  if (++pace.step === 1) world.view.modest = true; else { renderer.setPixelRatio(Math.min(renderer.getPixelRatio(), 1)); renderer.setSize(innerWidth, innerHeight); }
}
let last = 0, manual = false, acc = [], quiet = 0;
function frame(now, xf) {
  if (manual && !xf) return; const raw = Math.min(.1, (now - last) / 1000 || .011); last = now; if (!xf) ease(raw); tick(raw, xf);
}
function tick(raw, xf) {
  sync.T = performance.now() - raw * 1000; U.uTime.value += raw; const vr = mode === 'vr';
  if (vr) { if (!xf || !readXR(xf)) return; if (xrFirst) { xrFirst = false; loco.pos.set(-headL.x, BODY_H + .02 - headL.y, 0); rigYaw = 0; rigQ.identity(); loco.reset(headL, handsL, toWorld); const f = new V3(0, 0, -1).applyQuaternion(headQL); turn(-Math.atan2(-f.x, -f.z)); standAt(...spot(), BODY_H + .02); } }
  // big hitches are cut into small steps so the physics never tunnels
  const n = Math.ceil(raw / .018), dt = raw / n; for (let i = 0; i < n; i++) { if (!vr) readDesktop(dt, mode === 'menu'); simulate(dt); }
  rig.position.copy(loco.pos); rig.quaternion.copy(rigQ);
  if (!Number.isFinite(loco.pos.x + loco.pos.y + loco.pos.z)) { loco.pos.set(0, 0, 0); standAt(0, 0, BODY_H + .02); }
  avatar.real.root.visible = !fight.S.dead; avatar.real.show(!vr && (mode === 'menu' || third));
  avatar.refl.root.visible = world.inFront(headW) > 0 && !fight.S.dead; world.follow(headW);
  if (!vr) placeCamera(raw);
  if (vr) { world.computer.poke(avatar.tips.map((t, i) => physics.holds[i] ? away : t)); const g = gunHand(); if (g >= 0 && !physics.holds[1 - g] && items.poke(avatar.tips[1 - g])) buzz(1 - g, .5, 22); } else if (mode === 'desktop') world.computer.hover(aimKey());
  if (physics.pull > .02 && (strain -= raw) < 0) { strain = .05; for (const i of [0, 1]) buzz(i, .12 + physics.pull * .5, 40); }
  if (sync.on) sync.tick({ hidden: mode === 'menu' || !!fight.S.dead, head: headW, headQ: headQW, hands: hand.map(H => ({ palm: H.palm, q: handQuat(H.fwd, H.up, H.sent ??= new THREE.Quaternion()), curl: H.curl })), gun: items.gun.body.isFixed() ? null : items.gun, off: fight.H.off, limp: [0, 1].map(i => useless(i)) });
  items.guests = players.update(raw, sync, net.roster, nameOf, world.inFront(headW) > 0); voice.update(players.all, idOf, headW, headQW); fight.update(raw); items.injury.others.length = 0; for (const p of items.guests) items.injury.others.push(p.body);
  world.computer.update(raw); items.update(raw, headW); while (waiting.length && (waiting[0][0].shown || waiting[0][0].gone)) { const w = waiting.shift(); if (w[0].gone) continue; if (typeof w[1] === 'function') w[1](); else items.gore.shot(...w); }
  ropes.draw(); renderer.render(scene, camera);
}
function placeCamera(dt) {
  if (mode === 'menu') {
    const wide = innerWidth > 760, a = Math.sin(U.uTime.value * .22) * .42 + .22, R = wide ? 1.75 : 2.3; 
    camT.set(headW.x - (wide ? .34 * Math.cos(a) : 0), wide ? .44 : .22, headW.z - (wide ? .34 * Math.sin(a) : 0)); camP.set(headW.x - Math.sin(a) * R, .72, headW.z + Math.cos(a) * R); camera.position.copy(camP); camera.up.set(0, 1, 0);
  } else if (third) {
    const b = new V3(.32, .30, 1.75).applyEuler(new THREE.Euler(look.pitch * .8, look.yaw, 0, 'YXZ')); camP.copy(headW).add(b); camP.y = Math.max(ground.at(camP.x, camP.z) + .12, camP.y); camera.position.lerp(camP, 1 - Math.exp(-14 * dt)); camT.copy(headW).add(new V3(.2, .02, -1.2).applyEuler(new THREE.Euler(look.pitch, look.yaw, 0, 'YXZ')));
  } else { camera.position.copy(rigInv(headW)); camera.quaternion.copy(headQL); camera.updateMatrixWorld(); return; }
  // desktop views are world space, so undo the rig
  camera.lookAt(camT); const m = new THREE.Matrix4().lookAt(camera.position, camT, Y); camera.quaternion.setFromRotationMatrix(m);
  rig.position.set(0, 0, 0); rig.quaternion.identity(); 
}
// the key under the crosshair (mouse captured) or under the cursor
const ray = new THREE.Raycaster(), cursor = new THREE.Vector2();
const aimKey = () => { camera.updateMatrixWorld(); if (document.pointerLockElement) cursor.set(0, 0); ray.setFromCamera(cursor, camera); return world.computer.pick(ray.ray.origin, ray.ray.direction); };
// desktop: E picks up what you look at (or the gun), click spawns or throws
const gazeDir = () => new V3(0, 0, -1).applyQuaternion(headQL);
function deskGrab() {
  if (physics.holds[0]) { physics.release(0); return; } if (ropes.holding(0)) { ropes.release(0); return; } if (fight.clutch[0])  { fight.letGo(0); return; } if (fight.S.dead) return;
  let best = null, d = gazeDir(); for (const p of physics.props) { const to = p.pos.clone().sub(headW), l = to.length(), a = to.normalize().dot(d); if (l < 1.7 && a > .72 && (!best || a > best.a)) best = { p, a }; }
  for (const p of players.all.values()) if (p.on) { const to = p.body.parts[0].pos.clone().sub(headW), l = to.length(), a = to.normalize().dot(d); if (l < 1.25 && a > .6 && (!best || a > best.a)) best = { player: p, a }; }
  for (const R of ropes.list.values()) for (const x of R.p) { const to = x.clone().sub(headW), l = to.length(), a = to.normalize().dot(d); if (l < 2 && a > .9 && (!best || a > best.a)) best = { rope: x, a }; }
  if (best?.rope) { if (!useless(0) && ropes.grab(0, best.rope)) sfx.grab(); return; }
  if (best?.player) { const x = best.player.body.parts[0].pos.clone(); x.add(headW.clone().sub(x).setY(0).setLength(.12)); if (fight.grab(0, x, .2)) sfx.grab(); } else if (best) deskHold(best.p);
}
function deskHold(p) { const at = new V3().copy(p.colliders[0].projectPoint(hand[0].palm, true).point); grab(0, { found: { prop: p, point: at, dist: hand[0].palm.distanceTo(at) }, patient: true }); }
function deskClick() {
  const H = physics.holds[0]; if (fight.S.dead || useless(0)) return true; if (!H && ropes.holding(0)) { ropes.knotNear(headW, ropes.holding(0)); return true; } if (!H) { if (punch > 0 || !document.pointerLockElement && !fight.clutch[0]) return false; punch = PUNCH; return true; } if (H.prop === items.gun) { fire(0); return true; } if (H.prop.arm) { if (pumping <= 0) fight.trigger(0); return true; }
  const p = physics.release(0), v = Math.min(8, 60 / p.K.mass); for (const x of physics.whole(p)) x.body.setLinvel(gazeDir().multiplyScalar(v).add(loco.vel).add(new V3(0, 1.2, 0)), true); return true;
}
function deskPump() { const H = physics.holds[0], p = H?.prop; if (!p?.arm || p.K.arm.auto || pumping > 0 || p.arm.ready) return; physics.release(1); fore.copy(PUMP.at).applyQuaternion(p.q).add(p.pos); if (physics.grab(1, fore, p.q.clone(), { found: { prop: p, point: fore.clone(), dist: 0 }, patient: true })) pumping = RACK; }
const rigInv = p => p.clone().sub(rig.position).applyQuaternion(rigQ.clone().invert());

/* ---------- shell ---------- */
function setMode(m) {
  ropes.release(0); ropes.release(1); fight.letGo(0); fight.letGo(1); pumping = punch = 0; if (fight.S.dead) fight.left(); items.reset(sync.on); if (m === 'menu') physics.torso.setTranslation({ x: 0, y: -50, z: 0 }, true); hand.forEach(H => { H.grip = false; H.near = null; });
  sun.position.set(.4, .8, m === 'menu' ? .55 : .35);
  mode = m; document.body.dataset.mode = m; camera.fov = 60; camera.updateProjectionMatrix();
  if (m !== 'vr') { headL.set(0, 1.6, 0); rigYaw = m === 'menu' ? Math.PI : 0; rigQ.setFromAxisAngle(Y, rigYaw); look.yaw = look.pitch = 0; loco.pos.set(m === 'menu' ? -1.7 : spot()[0], BODY_H - 1.6, m === 'menu' ? 0 : spot()[1]); readDesktop(.001, m === 'menu'); loco.reset(headL, handsL, toWorld); camera.position.set(0, .9, 1.8); }
}
$('vr').onclick = enterVR;
$('desk').onclick = () => { sfx.unlockAudio(); setMode('desktop'); renderer.domElement.requestPointerLock?.()?.catch?.(() => {}); };
$('menu').onclick = () => { document.exitPointerLock?.(); setMode('menu'); };
addEventListener('keydown', e => {
  if (e.target instanceof HTMLInputElement) return; if (mode !== 'desktop') return; if (/^(Arrow|Space)/.test(e.code)) e.preventDefault(); if (e.repeat) return; keys.add(e.code);
  if (e.code === 'Space' && slam <= 0) slam = .34; if (e.code === 'KeyM' && net.online) voice.toggle(); if (e.code === 'KeyV') third = !third; if (e.code === 'KeyE') deskGrab(); if (e.code === 'KeyR') deskPump(); if (e.code === 'KeyG') { const had = gunHand() === 0; physics.release(0); if (!had) deskHold(items.gun); } if (e.code === 'KeyB' && gunHand() === 0) { items.toggle(); sfx.key('channel'); } if (/^Digit[1-5]$/.test(e.code) && gunHand() === 0) items.select(+e.code[5] - 1);
});
addEventListener('keyup', e => keys.delete(e.code)); addEventListener('blur', () => keys.clear());
let drag = false; const cv = renderer.domElement;
cv.addEventListener('pointermove', e => cursor.set(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2));
document.addEventListener('pointerlockchange', () => document.body.classList.toggle('aim', !!document.pointerLockElement));
cv.addEventListener('pointerdown', () => { const k = mode === 'desktop' && aimKey(); if (k) { world.computer.click(k); return; } if (mode === 'desktop' && deskClick()) { if (!document.pointerLockElement) cv.requestPointerLock?.()?.catch?.(() => {}); return; } drag = true; if (mode === 'desktop') cv.requestPointerLock?.()?.catch?.(() => {}); }); addEventListener('pointerup', () => drag = false);
addEventListener('pointermove', e => { if (mode !== 'desktop' || !(drag || document.pointerLockElement)) return; look.yaw -= e.movementX * .0024; look.pitch = THREE.MathUtils.clamp(look.pitch - e.movementY * .0024, -1.35, 1.2); });
addEventListener('resize', () => { if (renderer.xr.isPresenting) return; camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

const checkVR = async () => { const ok = !!navigator.xr && await navigator.xr.isSessionSupported('immersive-vr').catch(() => false); $('vr').disabled = !ok; $('vr').textContent = ok ? 'Enter VR' : 'No headset found'; $('note').textContent = ok ? '' : isSecureContext ? "Open this page in your headset's browser to play in VR." : 'VR needs an https link.'; };
checkVR(); navigator.xr?.addEventListener?.('devicechange', checkVR);
for (const no of [0, 1, 2]) for (let i = 0; i < 6; i++) through(new V3([.03, 0, .25][no], [-.45, .06, -.33][no], [-.07, -.08, .02][no]), new V3(0, 0, 1), .22); // worked out once now, so the first shot does not stutter
setMode('menu'); renderer.setAnimationLoop(frame); document.body.classList.add('ready');
renderer.compileAsync(scene, camera).catch(() => {}); // what is still hidden (ragdolls, wounds, blood) gets ready in the background, so nothing stutters when it first shows

// test hooks: step the game by hand and look at it from anywhere
window.game = { ropes, fight, voice, sfx, deskPump, get punch() { return punch; }, set punch(v) { punch = v; }, net, sync, players, THREE, loco, physics, items, grab, fire, deskGrab, deskClick, avatar, world, renderer, scene, camera, hand, keys, look, U, setMode, setColour, setRGB, enterVR, turn, headL, handsL, toWorld, get mode() { return mode; }, set manual(v) { manual = v; }, tick, headW,
  shot(p, t, fov = 40) { rig.position.set(0, 0, 0); rig.quaternion.identity(); camera.fov = fov; camera.updateProjectionMatrix(); camera.position.set(...p); camera.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(camera.position, new V3(...t), Y)); renderer.render(scene, camera); } };
