// Everything is synthesised, no sound files.
let ac, noise, master;
export function unlockAudio() {
  if (ac) { ac.resume(); return; }
  ac = new (window.AudioContext || window.webkitAudioContext)(); master = ac.createGain(); master.gain.value = .8; master.connect(ac.destination);
  noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}
export function tap(side, power, what) {
  if (!ac) return; const t = ac.currentTime, p = .25 + power * .75, wood = what === 'wood', r = .92 + Math.random() * .16;
  const pan = ac.createStereoPanner(); pan.pan.value = side === 0 ? .45 : side === 1 ? -.45 : 0; pan.connect(master);
  const s = ac.createBufferSource(); s.buffer = noise; s.playbackRate.value = r; const f = ac.createBiquadFilter(); f.type = wood ? 'bandpass' : 'lowpass'; f.frequency.value = (wood ? 1500 : 1100) * r; f.Q.value = wood ? 2 : .4;
  const g = ac.createGain(); g.gain.setValueAtTime(.5 * p, t); g.gain.exponentialRampToValueAtTime(.001, t + (wood ? .07 : .11)); s.connect(f).connect(g).connect(pan); s.start(t, Math.random()); s.stop(t + .15);
  const o = ac.createOscillator(); o.frequency.setValueAtTime((wood ? 330 : 150) * r, t); o.frequency.exponentialRampToValueAtTime(wood ? 190 : 55, t + .09);
  const h = ac.createGain(); h.gain.setValueAtTime(.7 * p, t); h.gain.exponentialRampToValueAtTime(.001, t + .13); o.connect(h).connect(pan); o.start(t); o.stop(t + .15);
}
export function key(what) { if (!ac) return; const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain(); tap(2, .15, 'wood'); o.type = 'square'; o.frequency.value = { digit: 740, channel: 560, preset: 880 }[what]; g.gain.setValueAtTime(.05, t); g.gain.exponentialRampToValueAtTime(.001, t + .08); o.connect(g).connect(master); o.start(t); o.stop(t + .09); }
// a filtered noise burst with a pitched body: knocks, thuds and splinters
function knock(vol, hz, len, noiseHz, q = 1, at = 0) {
  const t = ac.currentTime + at, r = .9 + Math.random() * .2, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = noise; f.type = 'bandpass'; f.frequency.value = noiseHz * r; f.Q.value = q;
  g.gain.setValueAtTime(.6 * vol, t); g.gain.exponentialRampToValueAtTime(.001, t + len * .7); s.connect(f).connect(g).connect(master); s.start(t, Math.random()); s.stop(t + len);
  const o = ac.createOscillator(), h = ac.createGain(); o.frequency.setValueAtTime(hz * r, t); o.frequency.exponentialRampToValueAtTime(hz * .55, t + len); h.gain.setValueAtTime(.7 * vol, t); h.gain.exponentialRampToValueAtTime(.001, t + len); o.connect(h).connect(master); o.start(t); o.stop(t + len);
}
export function thud(kind, power) { if (!ac || power < .02) return; const v = .15 + power * .85; kind === 'doll' ? knock(v * .7, 75, .12, 320, .8) : kind === 'barrel' ? knock(v, 105, .24, 600) : kind === 'gun' ? knock(v * .5, 520, .07, 2600, 2) : knock(v, kind === 'crate' ? 170 : 260, .13, 1300, 1.5); }
export function crack(v, metal) { if (!ac || v < .02) return; for (let i = 0; i < 6; i++) knock(v * (1 - i * .11), 240 + Math.random() * 260, .10 + Math.random() * .1, 1500 + Math.random() * 2200, 1.2, i * .028 + Math.random() * .015); knock(v, 90, .28, 500); if (metal) for (let i = 0; i < 3; i++) knock(v * .5, 900 + i * 410, .3, 3800, 8, .03 + i * .07); }
// wet things: a low filtered slurp with a few pops in it
function slurp(vol, from, to, len, at = 0) {
  const t = ac.currentTime + at, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(), l = ac.createOscillator(), lg = ac.createGain(); s.buffer = noise; s.playbackRate.value = .5; f.type = 'bandpass'; f.Q.value = 5; f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + len);
  l.type = 'triangle'; l.frequency.value = 17 + Math.random() * 14; lg.gain.value = from * .45; l.connect(lg).connect(f.frequency); g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(vol, t + len * .2); g.gain.exponentialRampToValueAtTime(.001, t + len); s.connect(f).connect(g).connect(master); s.start(t, Math.random()); s.stop(t + len); l.start(t); l.stop(t + len);
}
export function gore(what, v) {
  if (!ac || v < .02) return; const R = Math.random;
  if (what === 'skin') { slurp(v * .9, 700 + R() * 500, 1700, .16); for (let i = 0; i < 4; i++) knock(v * .16, 300, .03, 2600 + R() * 1800, 1.5, i * .03 + R() * .02); }
  else if (what === 'pop') { knock(v, 150, .10, 900, 1); knock(v * .9, 420, .05, 2300, 2, .015); slurp(v * 1.6, 900, 260, .38, .02); }
  else if (what === 'stretch') { slurp(v * .9, 260 + R() * 160, 620 + R() * 300, .22); if (R() < .5) knock(v * .25, 260, .04, 1500, 2, R() * .1); }
  else if (what === 'spine') { knock(v * .6, 330 + R() * 120, .05, 1900, 2.5); slurp(v * .8, 420, 240, .18, .01); }
  else if (what === 'snap') { knock(v * .9, 120, .16, 500); for (let i = 0; i < 5; i++) knock(v * .35, 500 + R() * 300, .04, 2500, 2, i * .022); slurp(v * 1.8, 1300, 200, .5); for (let i = 0; i < 5; i++) knock(v * .2, 95, .06, 420, 1, .25 + i * .07 + R() * .05); }
  else knock(v * .12, 110, .05, 600 + R() * 500, 1.5);
}
export function grab() { if (ac) knock(.22, 210, .07, 900); }
export function zap() { if (!ac) return; const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain(); o.type = 'triangle'; o.frequency.setValueAtTime(220, t); o.frequency.exponentialRampToValueAtTime(1100, t + .12); g.gain.setValueAtTime(.25, t); g.gain.exponentialRampToValueAtTime(.001, t + .2); o.connect(g).connect(master); o.start(t); o.stop(t + .21);
  // a shimmer while the thing appears
  [660, 880, 1320, 1760].forEach((f, i) => { const s = t + .08 + i * .055, p = ac.createOscillator(), h = ac.createGain(); p.frequency.value = f; h.gain.setValueAtTime(.0001, s); h.gain.exponentialRampToValueAtTime(.07, s + .01); h.gain.exponentialRampToValueAtTime(.0005, s + .22); p.connect(h).connect(master); p.start(s); p.stop(s + .23); }); }
export const suspendAudio = () => ac?.suspend(), resumeAudio = () => ac?.resume();
