// Every sound is a recording: tools/sounds.py packs them into one file, cut up here by assets/sounds.json.
const V = '?v=15', raw = Promise.all([fetch('assets/sounds.json' + V).then(r => r.json()), fetch('assets/sounds.mp3' + V).then(r => r.arrayBuffer())]); raw.catch(() => {});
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
export function land(power) { play('grass', .3 + power * .6, { rate: .8 }); play('body', .2 + power * .8, { rate: .85 }); }
export function key(what) { what === 'channel' ? play('toggle', .45) : what === 'preset' ? play('done', .4) : play('key', .6); }
export function thud(kind, power, pan) {
  if (power < .02) return; const v = (kind === 'doll' ? .05 : .15) + power * 1.1, o = { pan };
  if (kind === 'doll') { play('body', v * .8, o); if (power > .25) play('pat', v * .5, { pan, rate: .8 }); }
  else play(kind === 'barrel' ? 'barrel' : kind === 'gun' ? 'metal' : kind === 'crate' ? 'crate' : 'stick', v * (kind === 'gun' ? .7 : 1.1), o);
}
export function crack(v, metal, pan) { play('smash', v * 1.3, { pan, rate: metal ? .88 : 1.05 }); play('crate', v * .8, { pan, rate: .75 }); if (metal) play('hoops', v * .55, { pan, at: .06 }); }
export function gore(what, v, pan) {
  if (what === 'skin') play('rip', v * 1.1, { pan }); // skin and meat giving way bit by bit
  else if (what === 'pop') { play('bone', v * 1.3, { pan }); play('tear', v * .8, { pan, at: .04, rate: .9 }); play('squelch', v * .6, { pan, at: .16 }); }
  else if (what === 'stretch') { if (spaced('stretch', .09)) { play('squelch', v * .75, { pan }); if (R() < .4) play('rip', v * .5, { pan, rate: .85, at: .05 }); } }
  else if (what === 'spine') { if (spaced('spine', .07)) { play('spine', v * .9, { pan }); play('squelch', v * .4, { pan, rate: .8, at: .03 }); } }
  else if (what === 'snap') { play('tear', v * 1.1, { pan }); play('bone', v * .9, { pan, at: .03, rate: .85 }); play('splat', v * 1.1, { pan, at: .07 }); play('splat', v * .5, { pan, at: .38, rate: .8 }); }
  else if (what === 'break') { play('bone', v * 1.5, { pan, rate: .92 }); play('bone', v * .8, { pan, at: .035, rate: 1.2 }); play('tear', v * .7, { pan, at: .05 }); play('splat', v * .8, { pan, at: .10 }); }
  else if (what === 'eyepop') { play('squelch', v, { pan, rate: 1.15 }); play('plop', v * .9, { pan, at: .03 }); play('splat', v * .4, { pan, at: .10, rate: 1.2 }); }
  else if (what === 'eyestretch') { if (spaced('eye', .10)) play('squelch', v * .45, { pan, rate: 1.25 }); }
  else if (what === 'eyesnap') { play('rip', v * .9, { pan, rate: 1.2 }); play('splat', v * .6, { pan, at: .04, rate: 1.15 }); }
}
// a blow landing on a body
export function hurt(v, pan) { if (v < .03) return; play('body', .15 + v * .9, { pan, rate: .95 }); if (v > .25) play('pat', v * .7, { pan, rate: .75 }); if (v > .45) play('squelch', v * .35, { pan, at: .02, rate: .9 }); }
export function step(v, pan) { if (v > .03) play('pat', v * .30, { pan, rate: .95 }); }
export function wet(what, v, pan) { if (what === 'spurt') { if (spaced('spurt', .12)) play('spurt', v * .35, { pan, rate: 1.05 }); } else if (spaced('plop', .05)) play('plop', .1 + v * .45, { pan, rate: .9 }); }
export function grab() { play('grab', .3); play('pat', .35); }
export function zap() { play('spawn', .6); }
export function clear() { play('clear', .55); }
export const suspendAudio = () => ac?.suspend(), resumeAudio = () => ac?.resume();
export const audioState = () => ({ ready: !!bank, voices: playing.filter(x => x > ac.currentTime).length, sets: table && Object.keys(table), bank, table });
