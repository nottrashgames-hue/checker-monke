// The "Play together" part of the menu page. The computer in the game does the same things for people already in a headset.
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
export function createPanel(root, { host, join, leave, onOpen, mic, mute }) {
  const open = el('button', 'plain', 'Play together'), box = el('section', 'card'); open.id = 'together'; box.hidden = true; box.setAttribute('aria-label', 'Play together'); open.setAttribute('aria-expanded', 'false'); root.append(open, box);
  open.onclick = () => { box.hidden = !box.hidden; open.setAttribute('aria-expanded', String(!box.hidden)); onOpen(!box.hidden); };
  const out = el('div'), inside = el('div'), note = el('p', 'say'); note.setAttribute('role', 'status'); box.append(out, inside, note);
  // not in a lobby
  const form = el('form', 'code'), input = el('input'), go = el('button', 'dark', 'Join'); input.id = 'code'; input.inputMode = 'numeric'; input.autocomplete = 'off'; input.maxLength = 7; input.placeholder = '6-number code'; input.setAttribute('aria-label', 'Lobby code'); form.append(input, go);
  form.onsubmit = e => { e.preventDefault(); join(input.value.replace(/\D/g, '')); };
  const make = el('div', 'row'), pub = el('button', 'plain', 'Host public'), priv = el('button', 'plain', 'Host private'); pub.onclick = () => host(true); priv.onclick = () => host(false); make.append(pub, priv);
  const list = el('ul'), head = el('h2', '', 'Public lobbies'); out.append(form, make, head, list);
  // in one
  const big = el('div', 'big'), kind = el('p', 'kind'), who = el('ul'), copy = el('button', 'plain', 'Copy code'), bye = el('button', 'plain', 'Leave'), acts = el('div', 'row'); acts.append(copy, bye); const talk = el('button', 'dark'), heard = el('p', 'say'); talk.id = 'mic'; talk.onclick = mic; inside.append(kind, big, who, talk, heard, acts); bye.onclick = leave;
  copy.onclick = async () => { try { await navigator.clipboard.writeText(big.textContent); copy.textContent = 'Copied'; } catch { copy.textContent = 'Could not copy'; } setTimeout(() => copy.textContent = 'Copy code', 1500); };
  let was = '';
  return {
    get open() { return !box.hidden; },
    // s: { state, code, open, players, list, status, error }, the same thing the computer shows
    draw(s) {
      const on = !!s.code, busy = s.state === 'busy'; out.hidden = on; inside.hidden = !on; for (const b of [go, pub, priv]) b.disabled = busy; note.textContent = s.error || s.status; note.classList.toggle('bad', !!s.error); open.textContent = on ? `Lobby ${s.code}` : 'Play together';
      const key = JSON.stringify([on, busy, s.code, s.open, s.players, s.list, s.mic]); if (key === was) return; was = key;
      if (on) { talk.textContent = { off: 'Turn mic on', asking: 'Waiting for the mic...', on: 'Mute my mic', muted: 'Unmute my mic' }[s.mic.state]; heard.textContent = s.mic.error || { off: 'Your mic is off.', asking: 'Allow the microphone if your browser asks.', on: 'Your mic is on. Players hear you once you are in the game.', muted: 'Your mic is muted.' }[s.mic.state]; heard.classList.toggle('bad', !!s.mic.error); kind.textContent = s.open ? 'Public lobby. Anyone can join.' : 'Private lobby. Share this code:'; big.textContent = s.code; who.replaceChildren(...s.players.map(p => { const li = el('li'), dot = el('i'); dot.style.background = p.fur; li.append(dot, el('span', '', p.name + (p.me ? ' (you)' : ''))); if (!p.me) { const b = el('button', 'plain', p.muted ? 'Unmute' : 'Mute'); b.setAttribute('aria-label', `${b.textContent} ${p.name}`); b.onclick = () => mute(p); li.append(b); } return li; })); return; }
      list.replaceChildren(...(s.list.length ? s.list.map(l => { const li = el('li'), b = el('button', 'dark', l.n >= 8 ? 'Full' : 'Join'); b.disabled = busy || l.n >= 8; b.setAttribute('aria-label', `Join ${l.name}`); b.onclick = () => join(l.code); li.append(el('span', '', l.name), el('em', '', `${l.n}/8`), b); return li; }) : [el('li', 'none', 'None right now. Host one!')]));
    },
  };
}
