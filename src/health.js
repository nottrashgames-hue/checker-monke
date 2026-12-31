// How a body really gives out: blood, air and a clear head, instead of a number. No rendering, so the tests can run it.
// Time runs faster than in life: what takes minutes takes tens of seconds here.
import { through } from './anatomy.js';
export const FAINT = .64, DRAINED = .50;                    // how much blood is left when you pass out, and when your heart stops
export const TORN = 10, RUINED = 5;                          // pellets in one arm that take it off, and that leave its hand unable to hold anything
const CLOT = .035, PRESS = .16, KO = 4.5;                    // how fast a wound closes by itself, what still gets past a hand pressed on it, and seconds knocked out
const reach = no => no === 1 ? .22 : no === 0 ? .25 : .11;

export class Health {
  constructor() { this.reset(); }
  reset() { this.blood = 1; this.air = 1; this.lungs = 0; this.knock = 0; this.out = 0; this.pain = 0; this.dead = ''; this.wounds = []; this.arm = [0, 0]; this.off = [9, 9]; }
  /* What one shot did: hits are [{ no, rest, dir }], all in the rest pose. Every pellet goes on through whatever is in its way */
  shot(hits) {
    const by = new Map(); for (const h of hits) by.set(h.no, [...by.get(h.no) ?? [], h]);
    for (const [no, L] of by) {
      const many = L.length > 1, share = 1 / Math.sqrt(L.length); let artery = false, rate = 0, clot = CLOT, at = L[0].rest.clone(); for (const h of L.slice(1)) at.add(h.rest); at.divideScalar(L.length);
      for (const h of L) {
        const g = through(h.rest, h.dir, many ? .11 : reach(no)); artery ||= !!g.artery; rate += share * .0042 + share * ((g.liver ? .010 : 0) + (g.stomach || g.gut || g.colon ? .0035 : 0) + (g.bone ? .001 : 0)); this.pain = Math.min(1, this.pain + .22);
        if (g.liver) clot = Math.min(clot, .022); if (g.lung) { this.lungs += many ? .34 : 1; rate += share * .002; }
        if (g.brain > .006) this.dead ||= 'Shot through the brain'; else if (no === 1) this.knock = Math.min(.98, this.knock + .22);
        if (g.spine > .004 && at.y > -.24) this.dead ||= 'Shot through the neck'; if (g.heart > .008) { rate += share * .16; clot = 0; this.heart = true; } if (g.windpipe) this.lungs += many ? .34 : 1;
      }
      if (artery) { rate += no > 1 ? .008 : .022; clot = Math.min(clot, no > 1 ? .036 : .028); } if (many) rate = no > 1 ? rate * .55 : no ? rate : rate + L.length * .0026;
      if (no > 1) this.arm[no > 4 ? 1 : 0] += L.length > 1 ? L.length : .6; if (rate > .06) clot = Math.min(clot, .022); this.wounds.push({ no, at, rate, clot });
    }
    if (this.wounds.length > 24) { const w = this.wounds.sort((a, b) => b.rate - a.rate).pop(); this.wounds[23].rate += w.rate; }
  }
  loseArm(side, t, at) { this.off[side] = t; this.arm[side] = 99; this.wounds = this.wounds.filter(w => w.no < 2 || (w.no > 4 ? 1 : 0) !== side); this.wounds.push({ no: 2 + side * 3 + (t < .31 ? 0 : 1), at, rate: .024, clot: .020, stump: true }); this.pain = 1; }
  // a fist, or something thrown. power 0..1
  blow(no, power) { this.pain = Math.min(1, this.pain + power * .35); this.knock += power * (no === 1 ? .30 : .07); if (this.knock >= 1) { if (this.out > 0) { if (this.knock > 1.9) this.dead ||= 'Beaten to death'; } else { this.out = KO; this.knock = 1; } } }
  // `pressed(wound)`: whether somebody holds a hand on it
  step(dt, pressed = () => false) {
    if (this.dead) return; let flow = 0; for (const w of this.wounds) { const p = w.pressed = w.rate > .0004 && pressed(w); flow += w.rate * (p ? PRESS : 1); w.rate *= Math.exp(-(w.clot + (p ? .10 : 0)) * dt); } this.wounds = this.wounds.filter(w => w.rate > .0002);
    this.flow = flow; this.blood -= flow * Math.min(1, this.blood * 1.15) * dt; if (flow < .0012 && this.blood < 1) this.blood = Math.min(1, this.blood + .010 * dt);
    const most = Math.max(0, 1 - this.lungs * .24); this.air += this.air > most ? Math.max(most - this.air, -dt * (.02 + .014 * this.lungs)) : Math.min(most - this.air, dt * .08); if (!this.wounds.length && this.blood > .95) { this.lungs = Math.max(0, this.lungs - dt * .05); }
    this.pain = Math.max(0, this.pain - dt * .045); this.knock = Math.max(0, this.knock - dt * .055); if (this.out > 0 && (this.out -= dt) <= 0) { this.out = 0; this.knock = Math.min(this.knock, .55); }
    if (this.blood <= DRAINED) this.dead = this.heart ? 'Shot through the heart' : 'Bled out'; else if (this.air <= .02) this.dead = 'Could not breathe';
  }
  get down() { return !!this.dead || this.out > 0 || this.blood < FAINT || this.air < .16; } // out cold
  get well() { return !this.dead && !this.out && this.blood > .985 && this.air > .97 && !this.wounds.length && this.knock < .02; }
  // how much of your strength is left, how far your sight has closed in, and how fast the heart goes
  get power() { return Math.max(.35, Math.min(1, 1 - (1 - this.blood) * 1.5) * Math.min(1, .45 + this.air * .6)); }
  get dark() { const f = (x, a, b) => Math.max(0, Math.min(1, (x - a) / (b - a))); return this.down ? 1 : Math.max(f(this.blood, .88, FAINT) * .92, f(this.air, .62, .16) * .92, f(this.knock, .35, 1) * .85); }
  get beat() { return 66 + (1 - Math.max(this.blood, .5)) * 190 + this.pain * 34 + (1 - this.air) * 40; }
  useless(i) { return this.off[i] < 5 || this.arm[i] >= RUINED || this.down; }
}
