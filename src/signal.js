// How players find each other. Once they have, they talk directly (net.js) and nothing here is used any more.
// Small messages go over free public MQTT brokers, several at once so one being down does not matter. What is said inside a
// lobby is encrypted with its code, so the broker and anyone listening in on it cannot read it.
export const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt', 'wss://test.mosquitto.org:8081/mqtt'];
const enc = new TextEncoder(), dec = new TextDecoder(), ROOT = 'checker-monke/1/', MAX = 32768;
export const token = (n = 12) => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => (b & 31).toString(32)).join('');

/* ---- just enough MQTT 3.1.1: connect, subscribe, publish without receipts, ping ---- */
const str = s => { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; };
export function packet(head, ...parts) {
  const n = parts.reduce((s, p) => s + p.length, 0), len = []; let x = n; do { len.push(x % 128 | (x > 127 ? 128 : 0)); x = Math.floor(x / 128); } while (x);
  const out = new Uint8Array(1 + len.length + n); out[0] = head; out.set(len, 1); let at = 1 + len.length; for (const p of parts) { out.set(p, at); at += p.length; } return out;
}
// takes whatever has arrived so far; returns [whole packets, what is left over]
export function unpack(buf) {
  const out = []; let at = 0;
  while (at + 2 <= buf.length) { let n = 0, k = 1, i = at + 1, b; do { if (i >= buf.length) return [out, buf.slice(at)]; b = buf[i++]; n += (b & 127) * k; k *= 128; } while (b & 128 && i - at < 6); if (i + n > buf.length) break; out.push({ type: buf[at] >> 4, flags: buf[at] & 15, body: buf.subarray(i, i + n) }); at = i + n; }
  return [out, buf.slice(at)];
}

class Broker {
  constructor(url, hub) { this.url = url; this.hub = hub; this.up = false; this.fails = 0; this.open(); }
  open() {
    let ws; try { ws = this.ws = new WebSocket(this.url, 'mqtt'); } catch { return; } ws.binaryType = 'arraybuffer'; let rest = new Uint8Array(0);
    ws.onopen = () => ws.send(packet(0x10, [...str('MQTT'), 4, 2, 0, 40], str('cm' + token(16))));
    ws.onmessage = e => {
      if (!(e.data instanceof ArrayBuffer)) return; const now = new Uint8Array(e.data), all = new Uint8Array(rest.length + now.length); all.set(rest); all.set(now, rest.length); if (all.length > 4 * MAX) { ws.close(); return; } let got; [got, rest] = unpack(all);
      for (const p of got) {
        if (p.type === 2 && p.body[1] === 0) { this.up = true; this.fails = 0; for (const t of this.hub.subs.keys()) this.sub(t); this.beat = setInterval(() => ws.readyState === 1 && ws.send(packet(0xc0)), 20000); this.hub.opened(); }
        else if (p.type === 3) { const n = p.body[0] << 8 | p.body[1], at = 2 + n + (p.flags & 6 ? 2 : 0); if (p.body.length - at <= MAX) this.hub.got(dec.decode(p.body.subarray(2, 2 + n)), p.body.slice(at)); }
      }
    };
    ws.onclose = () => { this.up = false; clearInterval(this.beat); if (!this.done) this.retry = setTimeout(() => this.open(), Math.min(30000, 1500 * 2 ** this.fails++)); };
  }
  sub(topic) { if (this.up) this.ws.send(packet(0x82, [0, 1], str(topic), [0])); }
  unsub(topic) { if (this.up && this.ws.readyState === 1) this.ws.send(packet(0xa2, [0, 2], str(topic))); }
  pub(topic, bytes) { if (this.up && this.ws.readyState === 1) this.ws.send(packet(0x30, str(topic), bytes)); }
  close() { this.done = true; this.up = false; clearTimeout(this.retry); clearInterval(this.beat); try { this.ws?.close(); } catch {} }
}

// All brokers as one. It is only connected while somebody needs it: `hold` and `drop` count them
export class Hub {
  constructor(urls = globalThis.MONKE_BROKERS ?? BROKERS) { this.urls = urls; this.brokers = []; this.subs = new Map(); this.waits = []; this.seen = new Set(); this.users = 0; }
  hold() { if (!this.users++) this.brokers = this.urls.map(u => new Broker(u, this)); }
  drop() { if (this.users && !--this.users) { this.brokers.forEach(b => b.close()); this.brokers = []; } }
  opened() { this.waits.splice(0).forEach(f => f(true)); for (const s of this.subs.values()) s.hi?.(); }
  ready(ms = 10000) { return this.brokers.some(b => b.up) ? Promise.resolve(true) : new Promise(r => { this.waits.push(r); setTimeout(() => r(false), ms); }); }
  on(topic, fn, hi) { topic = ROOT + topic; this.subs.set(topic, { fn, hi }); this.brokers.forEach(b => b.sub(topic)); return () => { this.subs.delete(topic); this.brokers.forEach(b => b.unsub(topic)); }; }
  send(topic, bytes) { this.brokers.forEach(b => b.pub(ROOT + topic, bytes)); }
  got(topic, bytes) { this.subs.get(topic)?.fn(bytes); }
  // the same message comes in once per broker
  fresh(id) { if (typeof id !== 'string' || id.length > 40 || this.seen.has(id)) return false; this.seen.add(id); if (this.seen.size > 600) this.seen.delete(this.seen.values().next().value); return true; }
}

// A lobby's private line. Its address and its key both come out of the code
export async function openRoom(hub, code, onMessage, onOpen) {
  if (!globalThis.crypto?.subtle) throw new Error('Multiplayer needs an https link.');
  const base = await crypto.subtle.importKey('raw', enc.encode(code), 'PBKDF2', false, ['deriveBits']), bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(ROOT), iterations: 100000 }, base, 384));
  const key = await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']), topic = 'room/' + Array.from(bits.slice(32), b => b.toString(16).padStart(2, '0')).join('');
  const off = hub.on(topic, async b => { let m; try { m = JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, key, b.slice(12)))); } catch { return; } if (m && hub.fresh(m.i)) onMessage(m); }, onOpen);
  return { code, close: off, async send(m) { const iv = crypto.getRandomValues(new Uint8Array(12)), c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify({ ...m, i: token() })))), out = new Uint8Array(12 + c.length); out.set(iv); out.set(c, 12); hub.send(topic, out); } };
}

// The open notice board of public lobbies. Hosts call out every few seconds, and at once when somebody asks
export const board = {
  call(hub, m) { hub.send('public', enc.encode(JSON.stringify({ ...m, i: token() }))); },
  ask(hub) { hub.send('ask', enc.encode(JSON.stringify({ i: token() }))); },
  onAsk(hub, fn) { return hub.on('ask', b => { try { if (hub.fresh(JSON.parse(dec.decode(b)).i)) fn(); } catch {} }); },
  onCall(hub, fn) { return hub.on('public', b => { let m; try { m = JSON.parse(dec.decode(b)); } catch { return; } if (m && hub.fresh(m.i)) fn(m); }, () => board.ask(hub)); },
};
