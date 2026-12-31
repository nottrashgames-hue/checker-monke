// Every sound is a recording: tools/sounds.py packs them into one file, cut up here by assets/sounds.json.
const V = '?v=22', raw = Promise.all([fetch('assets/sounds.json' + V).then(r => r.json()), fetch('assets/sounds.mp3' + V).then(r => r.arrayBuffer())]); raw.catch(() => {});
let ac, master, bank, table, playing = []; const last = {}, R = Math.random;
export function unlockAudio() {
  if (ac) { ac.resume(); return; }
  ac = new (window.AudioContext || window.webkitAudioContext)(); master = ac.createGain(); master.gain.value = 1.1;
  const squeeze = ac.createDynamicsCompressor(); squeeze.threshold.value = -14; squeeze.ratio.value = 5; squeeze.attack.value = .003; squeeze.release.value = .16; const soft = ac.createWaveShaper(); soft.curve = Float32Array.from({ length: 1025 }, (_, i) => { const x = i / 512 - 1, a = Math.abs(x); return Math.sign(x) * (a < .6 ? a : .6 + .36 * Math.tanh((a - .6) / .36)); }); master.connect(squeeze).connect(soft).connect(ac.destination); // many at once must not crackle
  raw.then(async ([t, b]) => { bank = await ac.decodeAudioData(b.slice(0)); table = t; }).catch(e => console.warn('No sound:', e));
}
// one recording from a set, never the same one twice in a row, a little higher or lower each time
function play(set, vol, { pan = 0, rate = 1, at = 0, cut = 0 } = {}) {
  if (!bank || vol < .015) return; playing = playing.filter(x => x > ac.currentTime); if (playing.length > 20) return; const L = table[set]; let i = Math.floor(R() * L.length); if (i === last[set]) i = (i + 1) % L.length; last[set] = i;
  const s = ac.createBufferSource(), g = ac.createGain(), p = ac.createStereoPanner(), t = ac.currentTime + at, [from, len] = L[i]; s.buffer = bank; s.playbackRate.value = rate * (.94 + R() * .12);
  g.gain.value = vol; p.pan.value = Math.max(-1, Math.min(1, pan * .8)); let out = s; if (cut) { const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cut; out = s.connect(f); }
  out.connect(g).connect(p).connect(master); playing.push(t + len / s.playbackRate.value); s.onended = () => p.disconnect(); s.start(t, from, len);
}
const ready = {}, spaced = (k, gap) => { const t = ac?.currentTime ?? 0; if (t < (ready[k] ?? 0)) return false; ready[k] = t + gap; return true; };

export function tap(hand, power, what) { const pan = hand === 0 ? .55 : hand === 1 ? -.55 : 0, v = .2 + power * .8; if (what === 'wood') play('board', v, { pan }); else { play('grass', v * .40, { pan }); play('pat', v * .42, { pan, rate: .9 }); } }
// another player's hand, further off
export function tapAt(v, pan, what) { if (v < .03) return; if (what === 'wood') play('board', v, { pan }); else { play('grass', v * .40, { pan }); play('pat', v * .42, { pan, rate: .9 }); } }
export function land(power) { play('grass', .3 + power * .6, { rate: .8 }); play('body', .2 + power * .8, { rate: .85 }); }
export function key(what) { what === 'channel' ? play('toggle', .45) : what === 'preset' ? play('done', .4) : play('key', .6); }
export function thud(kind, power, pan) {
  if (power < .02) return; const v = (kind === 'doll' ? .05 : .15) + power * 1.1, o = { pan };
  if (kind === 'doll') { play('body', v * .8, o); if (power > .25) play('pat', v * .5, { pan, rate: .8 }); }
  else { play('metal', v * .7, o); if (kind === 'shotgun') play('stick', v * .6, o); }
}
export function snap(v, pan) { play('bone', v * 1.3, { pan, rate: .9 }); play('tear', v, { pan, at: .03, rate: .85 }); play('splat', v, { pan, at: .06 }); play('squelch', v * .8, { pan, at: .12, rate: .8 }); } // an arm comes off
// The blast is the one sound made on the spot: a crack, a roar that closes up as it fades and a thump, over a recorded smash
const noiseBuf = () => { const h = ac.createBuffer(1, ac.sampleRate * 1.2, ac.sampleRate), d = h.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = R() * 2 - 1; return h; };
let hiss; export function bang(v, pan, small) {
  if (!ac || v < .02) return; const t = ac.currentTime + .001, out = ac.createStereoPanner(); out.pan.value = Math.max(-1, Math.min(1, pan * .6)); out.connect(master); hiss ??= noiseBuf();
  const noise = (type, f0, f1, len, g) => { const s = ac.createBufferSource(), f = ac.createBiquadFilter(), a = ac.createGain(); s.buffer = hiss; f.type = type; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + len); a.gain.setValueAtTime(g * v, t); a.gain.exponentialRampToValueAtTime(.0005, t + len); s.connect(f).connect(a).connect(out); s.start(t, R() * .1, len); return s; };
  if (small) { noise('highpass', 3400, 1500, .035, 1.0); noise('lowpass', 6500, 420, .16, 1.25); noise('lowpass', 1100, 140, .55, .32).onended = () => out.disconnect(); } else { noise('highpass', 2600, 1200, .05, .9); noise('lowpass', 5200, 240, .34, 1.5); } if (!small) noise('lowpass', 900, 90, .95, .55).onended = () => out.disconnect();
  const o = ac.createOscillator(), a = ac.createGain(); o.frequency.setValueAtTime(small ? 230 : 150, t); o.frequency.exponentialRampToValueAtTime(small ? 60 : 34, t + (small ? .09 : .20)); a.gain.setValueAtTime((small ? .8 : 1.3) * v, t); a.gain.exponentialRampToValueAtTime(.001, t + .26); o.connect(a).connect(out); o.start(t); o.stop(t + .28); if (small) play('metal', v * .3, { pan, at: .05, rate: 1.4 }); else play('smash', v * .7, { pan, rate: .55, cut: 1400 });
}
export function rack(home, v, pan) { play('metal', v * .55, { pan, rate: home ? 1.25 : .85 }); play('toggle', v * .7, { pan, rate: home ? .8 : .6 }); play('stick', v * .45, { pan, at: .02, rate: home ? 1.3 : 1 }); }
export function click() { play('toggle', .5, { rate: 1.5 }); } export function shell(v, pan) { play('metal', v * .16, { pan, rate: 2.1 }); }
export function flesh(v, pan) { play('splat', v * 1.1, { pan }); play('squelch', v * .8, { pan, at: .03, rate: .9 }); play('body', v * .9, { pan, rate: .8 }); play('bone', v * .6, { pan, at: .02 }); }
export function slap(v, pan) { play('pat', v, { pan, rate: 1.5 }); }
// a blow landing on a body
export function hurt(v, pan) { if (v < .03) return; play('body', .15 + v * .9, { pan, rate: .95 }); if (v > .25) play('pat', v * .7, { pan, rate: .75 }); if (v > .45) play('squelch', v * .35, { pan, at: .02, rate: .9 }); }
export function wet(what, v, pan) { if (what === 'spurt') { if (spaced('spurt', .12)) play('spurt', v * .35, { pan, rate: 1.05 }); } else if (spaced('plop', .05)) play('plop', .1 + v * .45, { pan, rate: .9 }); }
export function tie(v, pan) { play('grab', .5 * v, { pan, rate: .75 }); play('tear', .35 * v, { pan, rate: .7, cut: 1800 }); play('pat', .5 * v, { pan, at: .05, rate: .8 }); }
// your own heart and breath, when things are bad
export function heart(v) { if (!ac || v < .02) return; for (const [at, g, f] of [[0, 1, 62], [.17, .7, 50]]) { const t = ac.currentTime + at, o = ac.createOscillator(), a = ac.createGain(); o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * .55, t + .12); a.gain.setValueAtTime(.0001, t); a.gain.exponentialRampToValueAtTime(v * g, t + .015); a.gain.exponentialRampToValueAtTime(.0005, t + .16); o.connect(a).connect(master); o.start(t); o.stop(t + .18); } }
export function breath(v, wet) { if (!ac || v < .02) return; hiss ??= noiseBuf(); for (const [at, len, f] of [[0, .55, 900], [.75, .8, 520]]) { const t = ac.currentTime + at, s = ac.createBufferSource(), b = ac.createBiquadFilter(), a = ac.createGain(); s.buffer = hiss; s.loop = true; b.type = 'bandpass'; b.frequency.value = f; b.Q.value = 1.1; a.gain.setValueAtTime(.0001, t); a.gain.linearRampToValueAtTime(v * .16, t + len * .4); a.gain.linearRampToValueAtTime(.0001, t + len); s.connect(b).connect(a).connect(master); s.start(t); s.stop(t + len); } if (wet) play('squelch', v * .25, { rate: .6, cut: 900 }); }
export function grab() { play('grab', .3); play('pat', .35); }
export function zap() { play('spawn', .6); }
export function clear() { play('clear', .55); }
export const output = () => ac && { ac, out: master };
export const suspendAudio = () => ac?.suspend(), resumeAudio = () => ac?.resume();
export const audioState = () => ({ ready: !!bank, voices: playing.filter(x => x > ac.currentTime).length, sets: table && Object.keys(table), bank, table });
