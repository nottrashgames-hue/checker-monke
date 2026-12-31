// Voice chat. Your microphone is packed as Opus and goes the same way as your hands do: to the host, who passes it on. So no
// player ever connects to anybody but the host. Each voice comes out of the ape it belongs to and fades with distance.
export const VOICE = 3, NEAR = 1.2, FAR = 30; const HEAD = 6, BIGGEST = 500, HANG = 15, LEAD = 3, RATE = 48000, KIND = { codec: 'opus', sampleRate: RATE, numberOfChannels: 1 };
const WORKLET = new URL('./voice-worklet.js?v=22', import.meta.url);

// one packet: type, who (filled in on the way), a running number, 1 when somebody starts talking, then 20 ms of Opus
export function pack(seq, first, bytes) { const b = new Uint8Array(HEAD + bytes.length), v = new DataView(b.buffer); v.setUint8(0, VOICE); v.setUint16(3, seq & 65535); v.setUint8(5, first ? 1 : 0); b.set(bytes, HEAD); return b.buffer; }
export function unpack(v) { if (v.byteLength <= HEAD || v.byteLength > HEAD + BIGGEST || v.getUint8(0) !== VOICE) return null; return { seq: v.getUint16(3), first: !!(v.getUint8(5) & 1), data: new Uint8Array(v.buffer, v.byteOffset + HEAD, v.byteLength - HEAD) }; }
// all of it up close, half at about three metres, nothing at thirty
export const loudness = d => d <= NEAR ? 1 : d >= FAR ? 0 : (NEAR / d) ** .8 * Math.min(1, (FAR - d) / 12);

// Only talking is sent. It opens a moment early, so first letters are not lost, and closes a moment late
export class Gate {
  constructor() { this.quiet = .002; this.left = 0; this.early = []; }
  // returns the frames to send now
  take(x) {
    let s = 0; for (let i = 0; i < x.length; i++) s += x[i] * x[i]; const level = Math.sqrt(s / x.length); this.quiet += (level - this.quiet) * (level < this.quiet ? .2 : .002); this.quiet = Math.min(.02, this.quiet);
    if (level > Math.max(.006, this.quiet * 2.5)) { const was = this.left; this.left = HANG; if (!was) { const out = [...this.early, x]; this.early = []; this.first = true; return out; } return [x]; }
    if (this.left) { this.left--; return [x]; } this.early.push(x); if (this.early.length > LEAD) this.early.shift(); return [];
  }
  shut() { this.left = 0; this.early = []; }
}
// Which packets to play: in order, once each, and no faster than anyone can talk
export class Order {
  constructor() { this.seq = -1; this.room = 40; this.at = 0; }
  // how many were lost before this one, or -1 to leave it out
  take(p, now) {
    this.room = Math.min(40, this.room + (now - this.at) * .06); this.at = now; if (this.room < 1) return -1; this.room--;
    const ahead = this.seq < 0 ? 1 : p.seq - this.seq & 65535; if (ahead === 0 || ahead > 65000) return -1; this.seq = p.seq; return p.first || ahead > 4 ? 0 : ahead - 1;
  }
}

// audio() = { ac, out } once sound is on; live() says whether anyone should be hearing me
export function createVoice({ audio, blast, live, onChange }) {
  const all = new Map(), muted = new Set(), can = 'AudioEncoder' in globalThis && 'AudioWorkletNode' in globalThis && !!navigator.mediaDevices?.getUserMedia; let state = 'off', error = '', run = 0, mic = null, sent = -1e9; const loaded = new WeakMap();
  const set = (s, e = '') => { state = s; error = e; onChange?.(); }, load = ac => { if (!loaded.has(ac)) loaded.set(ac, ac.audioWorklet.addModule(WORKLET)); return loaded.get(ac); };

  /* ---- my microphone ---- */
  function close(m) { m.track?.stop(); if (m.enc && m.enc.state !== 'closed') m.enc.close(); m.ac?.close().catch(() => {}); }
  function stop() { run++; if (mic) close(mic); mic = null; if (state !== 'off' || error) set('off'); }
  async function start() {
    if (!can) { set('off', 'This browser cannot do voice chat.'); return; } const me = ++run, m = {}; set('asking');
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } }); m.track = s.getAudioTracks()[0]; if (me !== run) { close(m); return; }
      m.ac = new AudioContext({ sampleRate: RATE }); await Promise.all([m.ac.resume(), load(m.ac)]); if (me !== run) { close(m); return; }
      let seq = 0, t = 0, first = false; const gate = new Gate(); m.enc = new AudioEncoder({ output: c => { const b = new Uint8Array(c.byteLength); c.copyTo(b); if (b.length > BIGGEST || !live()) return; blast(pack(seq++, first, b)); first = false; sent = performance.now(); }, error: () => { if (mic === m) { stop(); set('off', 'The microphone stopped working.'); } } });
      m.enc.configure({ ...KIND, bitrate: 24000, opus: { frameDuration: 20000 } });
      const node = new AudioWorkletNode(m.ac, 'voice-in'); node.port.onmessage = e => {
        if (mic !== m || state !== 'on' || !live()) { gate.shut(); return; } if (m.enc.state !== 'configured' || m.enc.encodeQueueSize > 25) return;
        for (const x of gate.take(e.data)) { if (gate.first) { first = true; gate.first = false; } const d = new AudioData({ format: 'f32', sampleRate: RATE, numberOfFrames: x.length, numberOfChannels: 1, timestamp: t, data: x }); t += 20000; m.enc.encode(d); d.close(); }
      };
      m.ac.createMediaStreamSource(s).connect(node).connect(m.ac.destination); m.track.onended = () => { if (mic === m) { stop(); set('off', 'The microphone was unplugged or turned off.'); } }; mic = m; set('on');
    } catch (e) { close(m); if (me === run) set('off', e.name === 'NotAllowedError' ? 'The microphone is blocked. Allow it for this page in your browser.' : e.name === 'NotFoundError' ? 'No microphone found.' : 'The microphone could not be started.'); }
  }

  /* ---- everybody else ---- */
  function open(no) {
    const a = audio(); if (!a || !('AudioDecoder' in globalThis) || !a.ac.audioWorklet) return null; const v = { order: new Order(), heard: -1e9, gain: a.ac.createGain(), pan: a.ac.createPanner(), node: null, dec: null, last: null, ends: false }; v.gain.gain.value = 0; v.pan.panningModel = 'HRTF'; v.pan.rolloffFactor = 0; v.gain.connect(v.pan).connect(a.out); all.set(no, v);
    load(a.ac).then(() => { if (v.ends) return; v.node = new AudioWorkletNode(a.ac, 'voice-out', { numberOfInputs: 0, outputChannelCount: [1] }); v.node.connect(v.gain); }).catch(() => {}); return v;
  }
  function decoder(v) {
    const d = new AudioDecoder({ output: a => { const x = new Float32Array(Math.min(a.numberOfFrames, 5760)); try { a.copyTo(x, { planeIndex: 0, frameCount: x.length, format: 'f32-planar' }); } catch { a.close(); return; } a.close(); v.last = x.slice(); v.node?.port.postMessage(x, [x.buffer]); }, error: () => { v.rest = performance.now() + 1000; } }); d.configure(KIND); return d; // nonsense from somebody: leave them be for a second
  }
  function drop(no) { const v = all.get(no); if (!v) return; all.delete(no); v.ends = true; if (v.dec && v.dec.state !== 'closed') v.dec.close(); v.node?.port.postMessage('bye'); v.node?.disconnect(); v.gain.disconnect(); v.pan.disconnect(); }
  return {
    get state() { return state; }, get error() { return error; }, get talking() { return state === 'on' && performance.now() - sent < 250; }, all, start, stop,
    // off, on, silent
    toggle() { if (state === 'off') start(); else if (state === 'asking') stop(); else { const on = state !== 'on'; mic.track.enabled = on; set(on ? 'on' : 'muted'); } },
    // `who` is their number and name, so the choice survives the host changing
    mute(who) { if (!muted.delete(who)) muted.add(who); onChange?.(); }, isMuted: who => muted.has(who),
    leave() { stop(); for (const no of [...all.keys()]) drop(no); muted.clear(); },
    got(no, view) {
      const p = unpack(view), a = audio(), now = performance.now(); if (!p || a?.ac.state !== 'running') return; const v = all.get(no) ?? open(no); if (!v) return; const lost = v.order.take(p, now); if (lost < 0 || v.quiet || now < (v.rest ?? 0)) return; v.heard = now; if (!v.node) return;
      try { if (!v.dec || v.dec.state === 'closed') v.dec = decoder(v); if (v.dec.decodeQueueSize > 25) return; if (v.last) for (let i = 0; i < lost; i++) { v.last = v.last.map(x => x * .5); v.node.port.postMessage(v.last.slice()); } v.dec.decode(new EncodedAudioChunk({ type: 'key', timestamp: p.seq * 20000, data: p.data })); } catch { v.rest = now + 1000; } // a lost bit is covered by a fainter copy of the one before
    },
    // every frame: put each voice where its ape's head is, as seen from mine
    update(players, idOf, head, headQ) {
      const a = audio(), now = performance.now(); for (const no of [...all.keys()]) if (!players.has(no)) drop(no);
      for (const [no, p] of players) {
        const v = all.get(no); p.mute = muted.has(idOf(no)); p.talk = !!v && !p.mute && now - v.heard < 250; if (!v || !a) continue; const at = p.head.clone().sub(head), d = at.length(), g = p.mute ? 0 : loudness(d); v.quiet = g === 0; at.applyQuaternion(headQ.clone().invert()); if (d < .15) at.set(0, 0, -1); const t = a.ac.currentTime;
        v.gain.gain.setTargetAtTime(g * 1.3, t, .03); v.pan.positionX.setTargetAtTime(at.x, t, .02); v.pan.positionY.setTargetAtTime(at.y, t, .02); v.pan.positionZ.setTargetAtTime(at.z, t, .02);
      }
    },
  };
}
