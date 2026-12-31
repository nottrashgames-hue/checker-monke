// The two bits of voice chat that run on the sound card's clock: cutting the microphone into 20 ms frames, and playing out
// what arrives over the network without gaps.
const N = 48000, FRAME = 960, WAIT = 2880, LONG = 5760, MOST = 12000; // samples at 48 kHz: hold 60 ms before starting, hurry a little over 120, jump over 250

export class Jitter {
  constructor(rate = N) { this.step = N / rate; this.buf = new Float32Array(N); this.w = 0; this.r = 0; this.on = false; this.g = 0; this.last = 0; }
  get held() { return this.w - this.r; }
  push(x) { if (x.length > MOST) return; for (let i = 0; i < x.length; i++) this.buf[this.w++ % N] = x[i]; if (this.held > MOST) { this.r = this.w - WAIT; this.g = 0; } }
  fill(out) {
    if (!this.on && this.held >= WAIT) this.on = true; const step = this.step * (this.held > LONG ? 1.02 : 1);
    for (let i = 0; i < out.length; i++) {
      if (this.on && this.held > 1 + step) { const k = Math.floor(this.r), f = this.r - k, a = this.buf[k % N]; this.last = a + (this.buf[(k + 1) % N] - a) * f; this.r += step; this.g = Math.min(1, this.g + 1 / 240); }
      else { this.on = false; this.g = Math.max(0, this.g - 1 / 240); } // ran dry: fade, never click
      out[i] = this.last * this.g;
    }
  }
}

if (globalThis.registerProcessor) {
  registerProcessor('voice-in', class extends AudioWorkletProcessor {
    constructor() { super(); this.x = new Float32Array(FRAME); this.n = 0; }
    process([input]) { const c = input[0]; if (c) for (let i = 0; i < c.length; i++) { this.x[this.n++] = c[i]; if (this.n === FRAME) { this.port.postMessage(this.x, [this.x.buffer]); this.x = new Float32Array(FRAME); this.n = 0; } } return true; }
  });
  registerProcessor('voice-out', class extends AudioWorkletProcessor {
    constructor() { super(); this.j = new Jitter(sampleRate); this.live = true; this.port.onmessage = e => { if (e.data === 'bye') this.live = false; else this.j.push(e.data); }; }
    process(_, [out]) { this.j.fill(out[0]); return this.live; }
  });
}
