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
export function grab() { if (ac) knock(.22, 210, .07, 900); }
export function zap() { if (!ac) return; const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain(); o.type = 'triangle'; o.frequency.setValueAtTime(220, t); o.frequency.exponentialRampToValueAtTime(1100, t + .12); g.gain.setValueAtTime(.25, t); g.gain.exponentialRampToValueAtTime(.001, t + .2); o.connect(g).connect(master); o.start(t); o.stop(t + .21);
  // a shimmer while the thing appears
  [660, 880, 1320, 1760].forEach((f, i) => { const s = t + .08 + i * .055, p = ac.createOscillator(), h = ac.createGain(); p.frequency.value = f; h.gain.setValueAtTime(.0001, s); h.gain.exponentialRampToValueAtTime(.07, s + .01); h.gain.exponentialRampToValueAtTime(.0005, s + .22); p.connect(h).connect(master); p.start(s); p.stop(s + .23); }); }
export const suspendAudio = () => ac?.suspend(), resumeAudio = () => ac?.resume();
