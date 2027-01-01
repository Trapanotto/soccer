// Pässe, Flanken und Schüsse: wer ist frei, welche Gasse ist offen, wie hart muss der Ball kommen.
import { V3, F, clamp, lerp, smooth, rnd } from '../core/math.js';
import { hyp, risen, sideOf } from './common.js';

const AHEAD = [[0, 0], [1.8, 0], [-1.8, 0], [3.6, 0], [-3.6, 0], [0, -3], [2, -2.5], [-2, -2.5]]; // Zielpunkte um den Mitspieler: quer, längs
const PACES = [1, 1.22];
const CROSS_X = [40, 43, 46], CROSS_Z = [6, 2.5, -1, -4.5, -8];
const HEADER_LOFT = .52;                               // Abflugwinkel einer Flanke auf den Kopf
const UP = new V3(0, 1, 0), spot = new V3(), v = new V3(), spin = new V3(), centre = new V3();
/** so lange ist eine Flanke über d Meter unterwegs, bis sie auf Kopfhöhe ist */
const airTime = d => Math.sqrt(2 * Math.max(1, d * Math.tan(HEADER_LOFT) - 1.95) / 9.81);
const loft = d => lerp(.8, .5, smooth(10, 28, d));
const passSpeed = d => clamp(Math.sqrt(58 + 6.8 * d), 8.5, 23.5);
/** Sekunden, bis q am Ort sein kann */
const arrival = (q, x, z, speed) => Math.max(0, hyp(q.pos.x + q.vel.x * .35 - x, q.pos.z + q.vel.z * .35 - z) - .6) / speed;

export const passing = {
  initPassing() {
    this.choice = { mate: null, s: 0, to: new V3(), ln: 0, d: 0, f: 1 };       // Ergebnis von bestPass, wird wiederverwendet
    this.cross = { mate: null, s: 0, to: new V3() };                           // Ergebnis von crossTo
    this.lane2 = { v: 0, to: new V3(), ln: 0, f: 1 };                          // Ergebnis von thread
    this.drop = new V3();
  },

  // ---------- Ausführung ----------
  /**
   * lob: hoher Ball; high: kommt auf Kopfhöhe an (Flanke); roll: der Torwart rollt ab; f: Tempofaktor.
   * Der Ball verlässt den Fuß erst, wenn der Schwung dort ist.
   */
  pass(p, to, lob = false, mate = null, high = false, roll = false, f = 1) {
    const t = p.team, at = to.clone(); if (lob && mate && !high) this.lobSpot(p, mate, at);
    t.recv = mate; p.want.set(0, 0, 0); p.face = undefined; this.turnTo(p, at.x, at.z, .75);
    p.do(roll ? 'roll' : lob ? 'kick' : 'pass', { fire: roll ? .4 : lob ? .2 : .1, fn: () => this.releasePass(p, at, lob, mate, high, f) });
  },
  /** wo ein hoher Ball und der laufende Mitspieler zusammenkommen */
  lobSpot(p, m, out) {
    let { x, z } = m.pos;
    for (let i = 0; i < 3; i++) {
      const d = hyp(x - p.pos.x, z - p.pos.z), T = .2 + Math.sqrt(2 * d * Math.tan(loft(d)) / 9.81), run = Math.min(T * .75, 9 / Math.max(1, hyp(m.vel.x, m.vel.z)));
      x = m.pos.x + m.vel.x * run + p.team.dir * .8; z = m.pos.z + m.vel.z * run;
    }
    out.set(clamp(x, -50, 50), 0, clamp(z, -32, 32));
  },
  releasePass(p, to, lob, mate, high, f) {
    const b = this.ball, dx = to.x - b.pos.x, dz = to.z - b.pos.z, d = Math.max(2, hyp(dx, dz));
    const err = (1 - p.skill) * .16 * (1 + p.legs) * (this.isUser(p) ? .15 : 1.3 - .7 * this.skillOf(p.team)), dir = Math.atan2(dx, dz) + rnd(-err, err);
    b.held = false;
    if (lob) {
      const th = high ? HEADER_LOFT : loft(d), plain = high ? d / Math.cos(th) * Math.sqrt(4.905 / Math.max(1, d * Math.tan(th) - 1.95)) : Math.sqrt(9.81 * d / Math.sin(2 * th));
      const s = plain * (1 + d * .0042); v.set(Math.sin(dir) * s * Math.cos(th), s * Math.sin(th), Math.cos(dir) * s * Math.cos(th));
      if (high && mate) mate.air = this.clock + 2.2;
    } else { const s = passSpeed(d) * f; v.set(Math.sin(dir) * s, .25, Math.cos(dir) * s); }
    b.kick(v, null, p); p.yaw = dir; this.sound.at(b.pos).kick(lob ? .45 : .18);
    if (mate && mate.team.id === 0 && mate.up && !mate.gk) { this.active = mate; this.switchCool = .5; }
  },
  /** Streuung eines Schusses: Entfernung, Bedrängnis, kaputte Beine und zu viel Kraft */
  spread(p, pow, d) {
    this.near(p, this.opp(p.team), 3); const pressed = this.nearD < 1.4 ? 1.5 : 1, calm = this.isUser(p) ? .6 : 1.3 - .6 * this.skillOf(p.team);
    return (1.12 - p.skill) * calm * (1 + p.legs) * pressed * (.45 + d / 20 + Math.max(0, d - 21) * .13) * (.6 + pow * .9);
  },
  shoot(p, pow, zAim) {
    p.want.set(0, 0, 0); p.yaw = Math.atan2(p.team.dir * F.hx - p.pos.x, clamp(zAim, -5, 5) - p.pos.z);
    p.do('kick', { fire: .2, fn: () => this.releaseShot(p, pow, zAim) });
  },
  releaseShot(p, pow, zAim) {
    const b = this.ball, t = p.team, gx = t.dir * F.hx, d = hyp(gx - b.pos.x, zAim - b.pos.z), e = this.spread(p, pow, d), over = Math.max(0, pow - .88);
    const z = zAim + rnd(-2.2, 2.2) * e * (this.isUser(p) ? 1.7 * (1 + over * 6) : 2.4), s = 17 + pow * 15;
    const y = clamp(.25 + pow * 1.75 + rnd(-.7, .9) * e + over * rnd(-3, 16) + d * d * .0005, .12, 7);
    const T = Math.min(1.5, d / (s * (1 - Math.min(d, 90) * .0052))), dx = gx - b.pos.x, dz = z - b.pos.z, l = hyp(dx, dz) || 1, curve = rnd(-1, 1) * 7 * (.4 + pow * .4);
    b.kick(v.set(dx / l * s, (y - b.pos.y) / T + 4.905 * T, dz / l * s), spin.set(0, curve, 0), p); b.vel.applyAxisAngle(UP, -curve * .0048 * T * .5);
    b.shot = { team: t, p, z, y }; this.shotBy = { p, at: this.clock }; t.stats.shots++;
    this.sound.at(b.pos).kick(.5 + pow * .5); this.cheer(.35); if (d < 26) this.sound.roar(.3, .6);
  },

  // ---------- Gassen ----------
  /** freier Raum entlang einer Linie, in Metern (für Schüsse) */
  lane(a, x, z, team) {
    const dx = x - a.x, dz = z - a.z, L = dx * dx + dz * dz || 1; let m = 9;
    for (const o of team.players) {
      if (!o.up) continue; const k = ((o.pos.x - a.x) * dx + (o.pos.z - a.z) * dz) / L; if (k < .06 || k > 1.02) continue;
      m = Math.min(m, hyp(a.x + dx * k - o.pos.x, a.z + dz * k - o.pos.z) / (.5 + k));
    }
    return m;
  },
  /** kommt jemand in einen Flachpass? schlechtester Zeitvorsprung des Balls entlang des Wegs, auf Meter umgerechnet */
  passLane(a, to, team, f = 1) {
    const dx = to.x - a.x, dz = to.z - a.z, d = hyp(dx, dz) || 1, speed = passSpeed(d) * .88 * f; let m = 9;
    for (const o of team.players) {
      if (!o.up) continue; const ox = o.pos.x + o.vel.x * .2, oz = o.pos.z + o.vel.z * .2;
      for (let k = .12; k <= 1.01; k += .11) {
        const e = (Math.max(0, hyp(a.x + dx * k - ox, a.z + dz * k - oz) - .75) / 6.3 + .3 - d * k / speed) * 4.5 + 1;
        if (e < m) { m = e; if (m <= 0) return 0; }
      }
    }
    return m;
  },
  /** Zielpunkt eines Passes in den Lauf; der Mitspieler kommt entgegen, ein paar Meter Vorhalt genügen */
  lead(p, m, out) {
    let { x, z } = m.pos;
    for (let i = 0; i < 3; i++) {
      const d = hyp(x - p.pos.x, z - p.pos.z), T = .1 + d / (passSpeed(d) * .82); x = m.pos.x + m.vel.x * T * .9; z = m.pos.z + m.vel.z * T * .9;
    }
    const lx = x - m.pos.x, lz = z - m.pos.z, k = Math.min(1, 5.5 / (hyp(lx, lz) || 1));
    return out.set(clamp(m.pos.x + lx * k, -51, 51), 0, clamp(m.pos.z + lz * k, -33, 33));
  },
  /** Pass des Benutzers auf m: welcher Punkt um ihn herum und welches Tempo kommen an den Gegnern vorbei? */
  thread(p, m) {
    const op = this.opp(p.team), best = this.lane2, c = this.lead(p, m, centre), dx = c.x - p.pos.x, dz = c.z - p.pos.z, d = hyp(dx, dz) || 1, ux = dx / d, uz = dz / d;
    let found = false;
    for (const [side, along] of AHEAD) for (const f of PACES) {
      spot.set(clamp(c.x - uz * side + ux * along, -51, 51), 0, clamp(c.z + ux * side + uz * along, -33, 33));
      const e = hyp(spot.x - p.pos.x, spot.z - p.pos.z); if (e < 3) continue;
      const T = e / (passSpeed(e) * .85 * f) + .1, run = Math.max(0, hyp(spot.x - m.pos.x - m.vel.x * .25, spot.z - m.pos.z - m.vel.z * .25) - .8) / 6;
      if (run > T + .1) continue;                      // er muss rechtzeitig dort sein
      const ln = this.passLane(p.pos, spot, op, f), worth = Math.min(ln, 2.6) - (Math.abs(side) + Math.abs(along)) * .07 - (f > 1 ? .25 : 0);
      if (!found || worth > best.v) { found = true; best.v = worth; best.to.copy(spot); best.ln = ln; best.f = f; }
    }
    if (!found) { best.v = 0; best.to.copy(c); best.ln = this.passLane(p.pos, c, op); best.f = 1; }
    return best;
  },
  /**
   * Wer soll den Ball bekommen? dir: Richtung des Benutzers (ohne: KI). Liefert this.choice oder null;
   * das Ergebnis gilt bis zum nächsten Aufruf. open: so frei muss die Gasse mindestens sein.
   */
  bestPass(p, dir = null, cone = .45, open = 0) {
    const t = p.team, op = this.opp(t), best = this.choice; let found = false;
    for (const m of t.players) {
      if (m === p || !risen(m)) continue;
      const dx = m.pos.x - p.pos.x, dz = m.pos.z - p.pos.z, d = hyp(dx, dz), cos = dir ? (dx * dir.x + dz * dir.z) / d : 1;
      if (d < 4 || d > 45 || dir && cos < cone) continue;
      let to, ln, f = 1; if (dir) ({ to, ln, f } = this.thread(p, m)); else { to = this.lead(p, m, centre); ln = this.passLane(p.pos, to, op); }
      if (ln < open) continue;
      this.near(m, op, 12); const s = dir ? this.rateAimed(m, cos, d, ln, this.nearD) : this.rateFree(p, m, d, ln, this.nearD);
      if (!found || s > best.s) { found = true; best.mate = m; best.s = s; best.to.copy(to); best.ln = ln; best.d = d; best.f = f; }
    }
    if (found) return best;
    return dir && cone > 0 ? this.bestPass(p, dir, -.6) : null; // niemand davor: lieber ungefähr die Richtung als ein Ball ins Nichts
  },
  /** die gezeigte Richtung zählt am meisten, und der Ring springt nicht hin und her */
  rateAimed(m, cos, d, ln, open) {
    const a = Math.acos(clamp(cos, -1, 1)) / .3;
    return 8 - a * a * 1.5 - Math.abs(d - 15) * .05 + Math.min(ln, 2) * 1.6 - (ln < .8 ? 2.5 : 0) + Math.min(open, 6) * .2 - (m.gk ? 4 : 0) + (m === this.aimMate ? .8 : 0);
  },
  rateFree(p, m, d, ln, open) {
    const t = p.team, forward = (m.pos.x - p.pos.x) * t.dir * (t.id && !this.bot ? .15 + .14 * this.skillOf(t) : .17);
    return forward + Math.min(open, 8) * .4 + Math.min(ln, 3) * 1.1 - Math.abs(d - 15) * .06 - (m.gk ? 5 : 0) - m.legs * 2 + (Math.abs(m.pos.x - t.dir * 52) < 20 ? 1.2 : 0);
  },
  /** Flanke: welcher Mitspieler ist an welchem Punkt vor dem Tor zuerst, während der Ball fliegt? */
  crossTo(p, dir = null) {
    const t = p.team, d = t.dir, s = sideOf(p.pos.z), op = this.opp(t), best = this.cross; let found = false;
    if (p.pos.x * d < 24 || Math.abs(p.pos.z) < 11 || dir && dir.x * d < -.8) return null; // zu tief, zu zentral oder absichtlich zurück
    for (const cx of CROSS_X) for (let i = 0; i < CROSS_Z.length; i++) {
      const x = cx * d, z = CROSS_Z[i] * s, L = hyp(x - p.pos.x, z - p.pos.z); if (L < 11) continue;
      let me = 9, foe = 9, m = null;
      for (const q of t.players) if (q !== p && !q.gk && risen(q)) {
        const a = arrival(q, x, z, q.maxSpeed(true) * .85) + .25; if (a < me) { me = a; m = q; }
      }
      if (!m || me > airTime(L) + .2) continue;
      for (const q of op.players) if (risen(q)) foe = Math.min(foe, arrival(q, x, z, q.gk ? 5 : 6.3) + (q.gk ? .1 : .3));
      const aimed = dir ? ((x - p.pos.x) * dir.x + (z - p.pos.z) * dir.z) / L : 0, worth = Math.min(1.2, foe - me) * 2.2 + aimed * 1.1 - Math.abs(z) * .05 + (cx - 40) * .04;
      if (!found || worth > best.s) { found = true; best.mate = m; best.s = worth; best.to.set(x, 0, z); }
    }
    return found ? best : null;
  },
};
