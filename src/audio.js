// Everything is synthesised, no sound files.
let ac, noise, wind, master;
export function unlockAudio() {
  if (ac) { ac.resume(); return; }
  ac = new (window.AudioContext || window.webkitAudioContext)(); master = ac.createGain(); master.gain.value = .8; master.connect(ac.destination);
  noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const s = ac.createBufferSource(); s.buffer = noise; s.loop = true; const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 500; f.Q.value = .5;
  const g = ac.createGain(); g.gain.value = 0; s.connect(f).connect(g).connect(master); s.start(); wind = { f, g };
}
export function tap(side, power, what) {
  if (!ac) return; const t = ac.currentTime, p = .25 + power * .75, wood = what === 'wood', r = .92 + Math.random() * .16;
  const pan = ac.createStereoPanner(); pan.pan.value = side === 0 ? .45 : side === 1 ? -.45 : 0; pan.connect(master);
  const s = ac.createBufferSource(); s.buffer = noise; s.playbackRate.value = r; const f = ac.createBiquadFilter(); f.type = wood ? 'bandpass' : 'lowpass'; f.frequency.value = (wood ? 1500 : 1100) * r; f.Q.value = wood ? 2 : .4;
  const g = ac.createGain(); g.gain.setValueAtTime(.5 * p, t); g.gain.exponentialRampToValueAtTime(.001, t + (wood ? .07 : .11)); s.connect(f).connect(g).connect(pan); s.start(t, Math.random()); s.stop(t + .15);
  const o = ac.createOscillator(); o.frequency.setValueAtTime((wood ? 330 : 150) * r, t); o.frequency.exponentialRampToValueAtTime(wood ? 190 : 55, t + .09);
  const h = ac.createGain(); h.gain.setValueAtTime(.7 * p, t); h.gain.exponentialRampToValueAtTime(.001, t + .13); o.connect(h).connect(pan); o.start(t); o.stop(t + .15);
}
export function pop() { if (!ac) return; const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain(); o.type = 'triangle'; o.frequency.setValueAtTime(420, t); o.frequency.exponentialRampToValueAtTime(880, t + .07); g.gain.setValueAtTime(.22, t); g.gain.exponentialRampToValueAtTime(.001, t + .14); o.connect(g).connect(master); o.start(t); o.stop(t + .15); }
export function windSpeed(s) { if (!ac) return; const k = Math.min(1, Math.max(0, s - 1.5) / 6); wind.g.gain.setTargetAtTime(k * .22, ac.currentTime, .12); wind.f.frequency.setTargetAtTime(380 + k * 700, ac.currentTime, .12); }
export const suspendAudio = () => ac?.suspend(), resumeAudio = () => ac?.resume();
