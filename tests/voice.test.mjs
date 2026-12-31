// Voice chat: what is sent, what is let through, and that it plays out smoothly over a bad line.
import { Jitter } from '../src/voice-worklet.js';
import { Gate, Order, loudness, pack, unpack, FAR } from '../src/voice.js';
let fails = 0; const ok = (n, c, info = '') => { console.log(c ? 'PASS' : 'FAIL', n, info); if (!c) fails++; };
const tone = (n, at = 0, v = .3) => Float32Array.from({ length: n }, (_, i) => v * Math.sin((at + i) * .05)), view = b => new DataView(b);

{ const p = unpack(view(pack(70000, true, new Uint8Array([1, 2, 3])))); ok('a packet survives the trip', p.seq === 70000 % 65536 && p.first && p.data.join() === '1,2,3'); let threw = false;
  try { for (let n = 0; n < 900; n++) { const b = new Uint8Array(n).map(() => Math.random() * 256); if (n) b[0] = 3; const q = unpack(view(b.buffer)); if (q && (q.data.length < 1 || q.data.length > 500)) threw = true; } } catch { threw = true; } ok('nonsense is turned away', !threw && !unpack(view(new ArrayBuffer(0))) && !unpack(view(new ArrayBuffer(6))) && !unpack(view(new ArrayBuffer(4000)))); }

{ const d = [0, 1, 2, 4, 8, 16, 24, 30, 90].map(loudness); ok('louder the closer you are', d.every((x, i) => !i || x <= d[i - 1]) && d[0] === 1 && loudness(2) > loudness(4) * 1.5, d.map(x => x.toFixed(2)).join(' ')); ok('  and silent far away', loudness(FAR) === 0); }

{ const g = new Gate(), hiss = () => Float32Array.from({ length: 960 }, () => (Math.random() - .5) * .004); let n = 0; for (let i = 0; i < 100; i++) n += g.take(hiss()).length; ok('nothing is sent while nobody talks', n === 0); const out = g.take(tone(960)); ok('talking opens it, with the moment before', out.length === 4 && g.first); let t = 0; for (let i = 0; i < 60; i++) t += g.take(hiss()).length; ok('it closes a moment after', t >= 10 && t <= 20, `${t} frames`); for (let i = 0; i < 500; i++) n += g.take(tone(960, i * 960)).length; ok('it stays open for as long as you talk', n >= 500); }

{ const o = new Order(), P = seq => ({ seq, first: false }); let t = 1000; const go = s => o.take(P(s), t += 20); ok('in order, once each', go(5) === 0 && go(6) === 0 && go(6) === -1 && go(4) === -1); ok('  counting what was lost', go(9) === 2); const w = new Order(); w.take(P(65535), 1); ok('  also when the numbers start over', w.take(P(0), 20) === 0); let n = 0; for (let i = 10; i < 2010; i++) if (o.take(P(i), t += 1) >= 0) n++; ok('nobody can flood you', n < 200, `${n} of 2000 in two seconds`); const s = new Order(); let k = 0; for (let i = 0; i < 1500; i++) if (s.take(P(i), i * 20) >= 0) k++; ok('  but a long talk gets through', k === 1500); }

for (const rate of [48000, 44100]) { const j = new Jitter(rate), mail = [], out = new Float32Array(128), all = []; for (let i = 0; i < 250; i++) mail.push({ at: i * .02 + .05 + Math.random() * .03, x: tone(960, i * 960) }); mail.sort((a, b) => a.at - b.at); // up to 30 ms of jitter
  const inOrder = mail.map(m => m.at); let k = 0, most = 0; for (let t = 0; t < 5.4; t += 128 / rate) { while (k < 250 && inOrder[k] <= t) j.push(tone(960, k++ * 960)); j.fill(out); all.push(...out); most = Math.max(most, j.held); }
  const mid = all.slice(rate * .3, rate * 4.8); let jump = 0, still = 0, run = 0; for (let i = 1; i < mid.length; i++) { jump = Math.max(jump, Math.abs(mid[i] - mid[i - 1])); run = Math.abs(mid[i]) < 1e-3 ? run + 1 : 0; still = Math.max(still, run); }
  ok(`smooth at ${rate}`, jump < .02 && still < 30, `biggest step ${jump.toFixed(3)}`); ok('  and never far behind', most <= 12000, `${Math.round(most / 48)} ms`); ok('  silent once it is over', Math.max(...all.slice(-128).map(Math.abs)) < 1e-6); }
{ const j = new Jitter(); for (let i = 0; i < 100; i++) j.push(tone(960)); ok('a pile that arrives at once is cut short', j.held <= 12000, `${Math.round(j.held / 48)} ms kept`); }
console.log(fails ? `${fails} FAILED` : 'all good'); process.exit(fails ? 1 : 0);
