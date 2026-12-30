// Lobbies of up to eight. Everyone has one direct WebRTC line to the host, who passes things on. If the host goes, the player
// who has been there longest takes over under the same code and the others come back to them.
import { Hub, openRoom, board, token } from './signal.js';
export const MAX_PLAYERS = 8, VERSION = 1;
const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }], PING = 2000, LOST = 9000, CALL = 5000, STALE = 14000;
const wait = ms => new Promise(r => setTimeout(r, ms)), isCode = c => typeof c === 'string' && /^\d{6}$/.test(c), int = (x, a, b) => Number.isInteger(x) && x >= a && x <= b;
const newCode = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1e6).padStart(6, '0');

// Names are picked from these lists and travel as two numbers, so nobody can put their own words on your screen
const FIRST = ['Wobbly', 'Sneaky', 'Bouncy', 'Sleepy', 'Mighty', 'Fuzzy', 'Dizzy', 'Jolly', 'Speedy', 'Grumpy', 'Lucky', 'Cosmic', 'Soggy', 'Turbo', 'Tiny', 'Giant', 'Crispy', 'Funky', 'Quiet', 'Rowdy', 'Shiny', 'Silly', 'Brave', 'Salty'];
const LAST = ['Monke', 'Banana', 'Mango', 'Coconut', 'Gibbon', 'Baboon', 'Lemur', 'Papaya', 'Chimp', 'Tamarin', 'Macaque', 'Pickle', 'Noodle', 'Waffle', 'Biscuit', 'Pancake', 'Turnip', 'Muffin', 'Pretzel', 'Dumpling', 'Nugget', 'Walnut', 'Radish', 'Kiwi'];
export const randomName = () => [FIRST, LAST].map(l => Math.floor(Math.random() * l.length)), nameOf = n => `${FIRST[n[0]]} ${LAST[n[1]]}`;
const okName = n => Array.isArray(n) && n.length === 2 && int(n[0], 0, FIRST.length - 1) && int(n[1], 0, LAST.length - 1);
export const okInfo = i => i && okName(i.name) && Array.isArray(i.look) && i.look.length === 3 && i.look.every(c => typeof c === 'string' && /^#[0-9a-f]{6}$/.test(c)) ? { name: i.name, look: i.look } : null;

// one direct line: an ordered channel for things that happen and a fast, lossy one for where everything is
class Link {
  constructor(on) {
    this.on = on; this.seen = performance.now(); this.pc = new RTCPeerConnection({ iceServers: ICE });
    this.ev = this.pc.createDataChannel('ev', { negotiated: true, id: 0 }); this.st = this.pc.createDataChannel('st', { negotiated: true, id: 1, ordered: false, maxRetransmits: 0 }); this.st.binaryType = 'arraybuffer';
    this.ev.onopen = () => { this.seen = performance.now(); this.up = true; on.open?.(this); }; this.ev.onclose = () => this.close();
    this.ev.onmessage = e => { this.seen = performance.now(); if (typeof e.data !== 'string' || e.data.length > 60000) return; let m; try { m = JSON.parse(e.data); } catch { return; } if (m && typeof m === 'object') on.event?.(this, m); };
    this.st.onmessage = e => { this.seen = performance.now(); if (e.data instanceof ArrayBuffer && e.data.byteLength < 8192) on.blob?.(this, e.data); };
    this.pc.onconnectionstatechange = () => { if (this.pc.connectionState === 'failed') this.close(); };
  }
  // everything needed to connect goes in one message, so wait for the addresses first
  async describe(kind) { await this.pc.setLocalDescription(kind === 'offer' ? await this.pc.createOffer() : await this.pc.createAnswer()); if (this.pc.iceGatheringState !== 'complete') await Promise.race([new Promise(r => this.pc.addEventListener('icegatheringstatechange', () => this.pc.iceGatheringState === 'complete' && r())), wait(2000)]); return this.pc.localDescription.sdp; }
  send(m) { if (this.ev.readyState === 'open') this.ev.send(typeof m === 'string' ? m : JSON.stringify(m)); }
  blast(b) { if (this.st.readyState === 'open' && this.st.bufferedAmount < 65536) this.st.send(b); }
  close() { if (this.shut) return; this.shut = true; this.up = false; try { this.pc.close(); } catch {} this.on.close?.(this); }
}

export class Net {
  // info() = { name, look }. The game listens through onState, onJoined, onGuest, onEvent, onBlob and onLeft
  constructor(info, hub = new Hub()) {
    this.info = info; this.hub = hub; this.id = token(); this.state = 'off'; this.error = ''; this.code = ''; this.no = 0; this.open = false; this.term = 0; this.roster = new Map(); this.links = new Map(); this.run = 0; this.lobbies = new Map();
    this.onState = this.onJoined = this.onGuest = this.onEvent = this.onBlob = this.onLeft = null; this.hostNo = 0;
  }
  get online() { return this.state === 'on' || this.state === 'moving'; }
  get hosting() { return this.state === 'on' && this.no === this.hostNo; }
  set(state, error = '') { this.state = state; this.error = error; this.onState?.(); }

  /* ---- starting and stopping ---- */
  async host(open) {
    const run = await this.begin(); if (!run) return;
    try {
      for (let i = 0; i < 5; i++) { const code = newCode(); if (await this.room(code, run) && !await this.findHost(1200)) break; if (run !== this.run) return; }
      if (run !== this.run) return; this.open = !!open; this.term = 0; this.no = this.hostNo = 0; this.next = 1; this.roster.clear(); this.promote(); this.onJoined?.(true); this.set('on');
    } catch (e) { this.fail(run, e); }
  }
  async join(code) {
    if (!isCode(code)) { this.set(this.state, 'A code is six numbers.'); return; }
    const run = await this.begin(); if (!run) return;
    try { await this.room(code, run); this.no = -1; await this.reach(run, 12000); } catch (e) { this.fail(run, e); }
  }
  leave(error = '') { const was = this.online; this.shutDown(); this.set('off', error); if (was) this.onLeft?.(); }
  async begin() { if (this.state !== 'off') this.leave(); this.set('busy'); const run = ++this.run; this.hub.hold(); this.held = true; if (!await this.hub.ready()) { this.fail(run, new Error('Could not reach the lobby servers. Check your connection and try again.')); return 0; } return run === this.run ? run : 0; }
  fail(run, e) { if (run === this.run) this.leave(e.message); }
  shutDown() {
    this.run++; const bye = JSON.stringify({ bye: 1 }), old = [...this.links.values()]; this.links.clear(); if (this.up) old.push(this.up); this.up = null; for (const l of old) { l.on = {}; l.send(bye); setTimeout(() => l.close(), 250); }
    if (this.open && this.no === this.hostNo && this.state === 'on') this.call(true); this.stand(); this.line?.close(); this.line = null; this.beacon = null; this.roster.clear(); this.code = ''; this.open = false; if (this.held) { this.held = false; setTimeout(() => this.hub.drop(), 300); }
  }
  async room(code, run) { this.line?.close(); this.beacon = null; const line = await openRoom(this.hub, code, m => this.line === line && this.heard(m), () => this.line === line && this.knock?.()); if (run !== this.run) { line.close(); return false; } this.line = line; this.code = code; return true; }
  async findHost(ms, not = null) { this.beacon = null; this.knock = () => this.line?.send({ t: 'knock' }); const end = performance.now() + ms; let next = 0; while (performance.now() < end && !(this.beacon && this.beacon.h !== not)) { if (performance.now() > next) { this.knock(); next = performance.now() + 1500; } await wait(50); if (!this.line) break; } this.knock = null; return this.beacon && this.beacon.h !== not ? this.beacon : null; }

  /* ---- being the host ---- */
  promote() { this.hostNo = this.no; this.roster.set(this.no, this.info()); this.stand(); this.offAsk = board.onAsk(this.hub, () => { if (performance.now() - (this.asked ?? 0) > 800) { this.asked = performance.now(); this.call(); } }); this.callT = setInterval(() => { this.shine(); this.call(); }, CALL); this.shine(); this.call(); this.pulse(); }
  stand() { clearInterval(this.callT); clearInterval(this.pingT); this.offAsk?.(); this.offAsk = null; }
  shine() { this.line?.send({ t: 'here', h: this.id, v: VERSION, term: this.term, n: this.roster.size }); }
  call(over = false) { if (this.open && this.code) board.call(this.hub, { code: this.code, v: VERSION, n: over ? 0 : this.roster.size, name: this.info().name }); }
  pulse() { clearInterval(this.pingT); this.pingT = setInterval(() => { const now = performance.now(); for (const l of [...this.links.values(), this.up]) if (l) { if (now - l.seen > LOST) l.close(); else l.send('{"ping":1}'); } }, PING); }
  heard(m) {
    if (m.t === 'here' && typeof m.h === 'string' && m.h !== this.id && Number.isInteger(m.term)) { this.beacon = m; if (this.hosting && (m.term > this.term || m.term === this.term && m.h < this.id)) this.rejoin(); } // asleep while somebody else took over: go back as a guest
    else if (m.t === 'knock' && this.hosting) this.shine();
    else if (m.t === 'offer' && m.to === this.id && this.hosting && typeof m.from === 'string' && typeof m.sdp === 'string') this.answer(m);
    else if ((m.t === 'answer' || m.t === 'no') && m.to === this.id) this.reply?.(m);
  }
  async answer(m) {
    const old = this.links.get(m.from); if (old) { if (old.offer === m.sdp) { if (old.reply) this.line.send({ t: 'answer', to: m.from, sdp: old.reply }); return; } old.close(); }
    if (this.links.size >= MAX_PLAYERS - 1) { this.line.send({ t: 'no', to: m.from, why: 'That lobby is full.' }); return; }
    const l = new Link({ event: (l, e) => this.fromGuest(l, e), blob: (l, b) => this.guestBlob(l, b), close: l => { if (this.links.get(l.peer) === l) this.links.delete(l.peer); if (l.no !== undefined) { this.roster.delete(l.no); this.tellRoster(); this.call(); } } });
    l.peer = m.from; l.offer = m.sdp; this.links.set(m.from, l); setTimeout(() => l.no === undefined && l.close(), 25000);
    try { await l.pc.setRemoteDescription({ type: 'offer', sdp: m.sdp }); l.reply = await l.describe('answer'); this.line?.send({ t: 'answer', to: m.from, sdp: l.reply }); } catch { l.close(); }
  }
  fromGuest(l, m) {
    if (m.ping) return; if (m.bye) { l.close(); return; }
    if (m.hello) {
      const info = okInfo(m.hello); if (l.no !== undefined || !info) return; l.no = int(m.no, 0, 65000) && !this.roster.has(m.no) && m.no < this.next ? m.no : this.next++; this.roster.set(l.no, info);
      l.send({ welcome: l.no, host: this.no, open: this.open, term: this.term, roster: [...this.roster] }); this.onGuest?.(l.no); this.tellRoster(); this.call(); return;
    }
    if (l.no === undefined) return; if (m.info) { const i = okInfo(m.info); if (i) { this.roster.set(l.no, i); this.tellRoster(); } return; }
    if (m.x && typeof m.x === 'object') { const s = JSON.stringify({ f: l.no, x: m.x }); for (const o of this.links.values()) if (o !== l && o.no !== undefined) o.send(s); this.onEvent?.(l.no, m.x); }
  }
  guestBlob(l, b) { if (l.no === undefined || b.byteLength < 3) return; new DataView(b).setUint16(1, l.no); for (const o of this.links.values()) if (o !== l && o.no !== undefined) o.blast(b); this.onBlob?.(l.no, new DataView(b)); }
  tellRoster() { const s = JSON.stringify({ roster: [...this.roster] }); for (const l of this.links.values()) if (l.no !== undefined) l.send(s); this.onState?.(); }

  /* ---- being a guest ---- */
  async reach(run, ms, not = null) {
    const h = await this.findHost(ms, not); if (run !== this.run) return; if (!h) throw new Error(`Nobody is hosting ${this.code}.`);
    if (h.v !== VERSION) throw new Error('That lobby runs another version of the game. Reload the page and try again.'); if (h.n >= MAX_PLAYERS && this.no < 0) throw new Error('That lobby is full.');
    let ok, no; const done = new Promise((a, b) => { ok = a; no = b; }), l = new Link({ open: l => l.send({ hello: this.info(), ...(this.no >= 0 && { no: this.no }) }), event: (l, m) => { if (m.welcome !== undefined) { if (this.welcome(l, m)) ok(); } else this.fromHost(l, m); }, blob: (_, b) => { if (this.up === l && b.byteLength > 2) { const v = new DataView(b); this.onBlob?.(v.getUint16(1), v); } }, close: l => { no(new Error('Could not connect to that player. Some networks block direct connections.')); if (this.up === l) this.lost(false); } });
    done.catch(() => {}); const sdp = await l.describe('offer'); let answered = false; this.reply = async m => { if (m.t === 'no') no(new Error(typeof m.why === 'string' && m.why === 'That lobby is full.' ? m.why : 'That lobby turned you away.')); else if (!answered) { answered = true; try { await l.pc.setRemoteDescription({ type: 'answer', sdp: m.sdp }); } catch { no(new Error('Could not connect to that player.')); } } };
    const again = setInterval(() => { if (!answered) ask(); }, 3000), ask = () => this.line?.send({ t: 'offer', from: this.id, to: h.h, sdp }), late = setTimeout(() => no(new Error('Could not connect to that player. Some networks block direct connections.')), 20000); ask();
    try { await done; } catch (e) { l.on = {}; l.close(); throw e; } finally { clearInterval(again); clearTimeout(late); this.reply = null; if (run !== this.run) { l.on = {}; l.close(); } }
    if (run !== this.run) return; this.hostId = h.h; this.line?.close(); this.line = null; if (this.held) { this.held = false; this.hub.drop(); } this.pulse(); // from here on it is just the two of us
  }
  setRoster(r) { if (!Array.isArray(r) || r.length > 32) return false; const m = new Map(); for (const e of r) { const i = Array.isArray(e) && int(e[0], 0, 65535) && okInfo(e[1]); if (i) m.set(e[0], i); } this.roster = m; return true; }
  welcome(l, m) { if (!int(m.welcome, 0, 65535) || !int(m.host, 0, 65535) || !this.setRoster(m.roster)) return false; this.up = l; this.no = m.welcome; this.hostNo = m.host; this.open = !!m.open; this.term = m.term | 0; this.state = 'on'; this.error = ''; this.onJoined?.(false); this.onState?.(); return true; }
  fromHost(l, m) { if (this.up !== l || m.ping) return; if (m.bye) this.lost(true); else if (m.roster) { if (this.setRoster(m.roster)) this.onState?.(); } else if (int(m.f, 0, 65535) && m.x && typeof m.x === 'object') this.onEvent?.(m.f, m.x); }

  /* ---- the host is gone ---- */
  lost(left) { const l = this.up; if (!l) return; this.up = null; l.on = {}; l.close(); this.roster.delete(this.hostNo); this.regroup(left ? this.hostId : null); }
  async rejoin() { this.stand(); const run = ++this.run; for (const l of this.links.values()) { l.on = {}; l.close(); } this.links.clear(); this.no = -1; this.set('moving'); try { await this.reach(run, 12000); } catch (e) { this.fail(run, e); } }
  async regroup(gone) {
    const run = ++this.run, code = this.code, heirs = [...this.roster.keys()].sort((a, b) => a - b); this.stand(); this.set('moving'); if (!this.held) { this.hub.hold(); this.held = true; }
    if (!await this.hub.ready()) { this.fail(run, new Error('Lost the connection.')); return; } if (run !== this.run) return; if (!await this.room(code, run)) return;
    if (!gone) { try { await this.reach(run, 4000); return; } catch { if (run !== this.run) return; } } // perhaps it was only a hiccup
    for (const no of heirs) {
      if (no === this.no) { this.term++; this.next = Math.max(...heirs) + 1; this.roster = new Map(); this.promote(); this.set('on'); return; }
      try { await this.reach(run, 9000, gone ?? this.hostId); return; } catch { if (run !== this.run) return; }
    }
    this.fail(run, new Error('Lost the lobby.'));
  }

  /* ---- talking ---- */
  // something happened: everyone hears about it, or just one guest (host only)
  tell(x, to) { if (this.state !== 'on') return; if (this.hosting) { const s = JSON.stringify({ f: this.no, x }); for (const l of this.links.values()) if (l.no !== undefined && (to === undefined || l.no === to)) l.send(s); } else this.up?.send({ x }); }
  // where things are; byte 1 and 2 say who is talking
  blast(b) { if (this.state !== 'on') return; new DataView(b).setUint16(1, this.no); if (this.hosting) { for (const l of this.links.values()) if (l.no !== undefined) l.blast(b); } else this.up?.blast(b); }
  changed() { if (this.hosting) { this.roster.set(this.no, this.info()); this.tellRoster(); } else if (this.state === 'on') this.up?.send({ info: this.info() }); }

  /* ---- public lobbies ---- */
  watch(fn) {
    if (this.unwatch) { this.unwatch(); } this.hub.hold(); const tell = () => { const now = performance.now(); for (const [c, l] of this.lobbies) if (now - l.at > STALE) this.lobbies.delete(c); fn([...this.lobbies.values()]); };
    const off = board.onCall(this.hub, m => { if (!isCode(m.code) || m.v !== VERSION || !int(m.n, 0, MAX_PLAYERS) || !okName(m.name)) return; if (!m.n) this.lobbies.delete(m.code); else if (this.lobbies.size < 50 || this.lobbies.has(m.code)) this.lobbies.set(m.code, { code: m.code, n: m.n, name: nameOf(m.name), at: performance.now() }); tell(); }), t = setInterval(tell, 2000);
    board.ask(this.hub); this.unwatch = () => { this.unwatch = null; off(); clearInterval(t); this.hub.drop(); }; return this.unwatch;
  }
}
