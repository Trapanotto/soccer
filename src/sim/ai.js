// Künstliche Mitspieler und Gegner: Vorausberechnung des Balls, Raumaufteilung, Angriff, Abwehr, Torwart, Jubel.
import { V3, F, clamp, lerp, smooth, rnd, rand } from '../core/math.js';
import { hyp, flat, risen, sideOf } from './common.js';
import { RADIUS, rolled, bounciness } from './ball.js';

const TRACK = 46, TRACK_STEP = .1, SUB = .02;          // 4,6 s voraus in Zehntelsekunden
const MIDDLE = -.4;                                    // Grundordnung: davor Mittelfeld und Sturm, dahinter Abwehr
const BOX = [[45.5, 3.5], [41.5, -1], [44.5, -6.5], [34, 4]]; // kurzer Pfosten, Elfmeterpunkt, langer Pfosten, Strafraumkante
const BEATEN = 4;                                      // Meter: so viel weiter weg gilt, wer hinter dem Ball herläuft
const REST = 1e9, spot = new V3(), run = new V3();

export const ai = {
  initPlan() { this.path = Array.from({ length: TRACK }, () => new V3()); this.meetT = 0; this.carry = 0; this.carrier = null; },

  // ---------- Vorausberechnung ----------
  /** wo der Ball sein wird: einmal je Takt für alle, mit denselben Gesetzen wie ball.js */
  track() {
    const { pos, vel } = this.ball, bounce = bounciness(), X = F.bx - .11, Z = F.bz - .11; let { x, y, z } = pos, vx = vel.x, vy = vel.y, vz = vel.z;
    for (let i = 0; i < TRACK; i++) {
      this.path[i].set(x, y, z);
      for (let k = 0; k < TRACK_STEP / SUB; k++) {
        const drag = y > .13 ? Math.exp(-.0125 * Math.sqrt(vx * vx + vy * vy + vz * vz) * SUB) : 1;
        vx *= drag; vy = (vy - 9.81 * SUB) * drag; vz *= drag; x += vx * SUB; y += vy * SUB; z += vz * SUB;
        if (y < RADIUS) {
          y = RADIUS;
          if (vy < -1.1) { vy *= bounce; vx *= .84; vz *= .84; } else {
            vy = 0; const h = hyp(vx, vz); if (h > 0) { const s = rolled(h, SUB) / h; vx *= s; vz *= s; }
          }
        }
        if (x > X || x < -X) { x = x < 0 ? -X : X; vx *= -.62; } if (z > Z || z < -Z) { z = z < 0 ? -Z : Z; vz *= -.62; }
      }
    }
  },
  /** erster Punkt, an dem er den Ball in spielbarer Höhe erreicht; der Zeitpunkt steht danach in meetT */
  meet(p) {
    const speed = p.maxSpeed(true) * .94, top = p.team.recv === p ? p.air > this.clock ? 2.2 : 1.85 : 1.25; let hit = TRACK - 1;
    for (let i = 0; i < TRACK; i++) {
      const q = this.path[i]; if (q.y <= top && Math.max(0, hyp(q.x - p.pos.x, q.z - p.pos.z) - .5) <= i * TRACK_STEP * speed) { hit = i; break; }
    }
    this.meetT = hit * TRACK_STEP; return this.path[hit];
  },
  eta(p) { this.meet(p); return this.meetT; },

  // ---------- Laufen ----------
  chase(p, k) {
    const q = this.meet(p), dx = clamp(q.x, -F.bx + .6, F.bx - .6) - p.pos.x, dz = clamp(q.z, -F.bz + .6, F.bz - .6) - p.pos.z, d = hyp(dx, dz) || 1;
    const s = Math.min(p.maxSpeed(d > 2.5) * k, d * 5) / d; p.want.set(dx * s, 0, dz * s);
  },
  go(p, x, z, sprint, slow = 1) {
    const dx = clamp(x, -54, 54) - p.pos.x, dz = clamp(z, -35.5, 35.5) - p.pos.z, d = hyp(dx, dz); if (d < .5) { p.want.set(0, 0, 0); return; }
    const s = Math.min(p.maxSpeed(sprint) * slow, d * 1.6) / d; p.want.set(dx * s, 0, dz * s);
  },

  // ---------- Plan je Mannschaft ----------
  plan(dt) {
    const { diff } = this.cfg, b = this.ball, base = this.bot ? 1 : .88 + .16 * diff + Math.max(0, diff - .5) * .1, men0 = this.count(this.teams[0]), men1 = this.count(this.teams[1]);
    this.track();
    for (const t of this.teams) {
      const missing = t.id ? men0 - men1 : men1 - men0, extra = 1 + clamp((missing - 1) * .025, 0, .08); // die kleinere Elf rennt um ihr Leben
      const men = t.players, foes = this.opp(t).players; for (let i = 0; i < men.length; i++) men[i].fast = (t.id ? base : 1) * extra;
      t.heat = Math.max(0, t.heat - dt * .05); t.att += ((b.lastTeam === t ? 1 : 0) - t.att) * Math.min(1, dt * .75);
      t.deep = 20; for (let i = 0; i < foes.length; i++) { const o = foes[i]; if (o.up && !o.gk) t.deep = Math.min(t.deep, o.pos.x * t.dir); }
      this.boxRuns(t); this.pickHunters(t); this.checkReceiver(t);
    }
  },
  /** die zwei Nächsten gehen zum Ball; wer schon überlaufen ist, hat das Nachsehen, und der Nächste vor dem Tor rückt heraus */
  pickHunters(t) {
    const b = this.ball, list = t.hunters; list.length = 0; if (b.owner && (b.owner.team === t || b.owner.gk && b.held)) return;
    let first = REST, second = REST;
    for (const p of t.players) {
      if (p.gk || !risen(p) || this.isUser(p)) continue; const s = b.owner ? flat(b.pos, p.pos) + p.legs * 4 + ((p.pos.x - b.pos.x) * t.dir > .8 ? BEATEN : 0) : this.eta(p) * 7 + p.legs * 2;
      if (s < first) { second = first; first = s; list[1] = list[0]; list[0] = p; } else if (s < second) { second = s; list[1] = p; }
    }
    if (second === REST) list.length = first === REST ? 0 : 1;
  },
  checkReceiver(t) {
    const b = this.ball, r = t.recv; if (!r) return;
    if (b.owner && b.owner.team !== t || !r.up || b.shot || !b.owner && b.free < -.3 && (r.gk || hyp(b.vel.x, b.vel.z) < 1.5)) t.recv = null;
  },
  /** Ball auf dem Flügel: der Strafraum wird besetzt */
  boxRuns(t) {
    const b = this.ball, o = b.owner, d = t.dir, wide = o ? o.team === t && b.pos.x * d > 20 && Math.abs(b.pos.z) > 12 : t.boxT > this.clock && b.lastTeam === t;
    if (!wide) { if (t.boxed) { t.boxed = false; for (const p of t.players) p.spot = false; } return; }
    if (!o) return; t.boxT = this.clock + 1.8; t.boxed = true;
    const s = Math.sign(b.pos.z), k = smooth(22, 38, b.pos.x * d); for (const p of t.players) p.spot = false;
    for (let i = 0; i < BOX.length; i++) {
      const x = BOX[i][0], z = BOX[i][1] * s; let best = null, least = REST;
      for (const p of t.players) {
        if (p.gk || !p.up || p === o || p.spot || p.base[0] <= MIDDLE) continue;
        const c = hyp(p.pos.x * d - x, p.pos.z - z) - p.base[0] * 6; if (c < least) { least = c; best = p; }
      }
      if (best) {
        best.spot = true; best.spotX = lerp(Math.min(x, 35), x, k) + Math.sin(this.clock * 2.1 + best.idx * 2) * 1.6; best.spotZ = z;
      } // nie ganz still, das schüttelt den Bewacher ab
    }
  },

  // ---------- ein Spieler ----------
  ai(p, dt, live) {
    if (p.leave && p.state === 'play' && !p.gone) { this.tr.off(p); return; } if (!p.up) return;
    const b = this.ball; p.face = Math.atan2(b.pos.x - p.pos.x, b.pos.z - p.pos.z); p.strafe = false;
    if (!live) { p.want.set(0, 0, 0); return; } if (p.act) return;
    if (this.state === 'brawl') { this.tr.brawler(p, dt); return; } if (this.state === 'set' && !p.gk) { this.setAI(p); return; }
    if (this.state === 'goal') { this.afterGoal(p); return; }
    p.think -= dt; if (p.gk) { this.keeper(p, dt); return; } if (b.owner === p) { this.onBall(p, dt); return; }
    if (this.revenge(p, dt) || this.fetch(p) || this.defend(p, dt) || this.nastiness(p, dt)) return;
    this.position(p, dt);
  },

  // ---------- Jubel und Frust ----------
  afterGoal(p) {
    const t = p.team, s = this.scorer; if (p === s) { this.celebrate(p); return; }
    p.want.set(0, 0, 0); if (this.stT <= .15 + (p.idx * .37 % 1) * .7) return;
    if (t === this.conceded) this.mourn(p); else if (p.gk) { if (p.free) { p.do(p.cheered ? 'cheerFist' : 'cheerUp'); p.cheered = 1; } } else this.congratulate(p, s);
  },
  celebrate(p) {
    p.wing = this.stT < 1.9 && this.stT > .35; if (this.stT < 1.9) { this.go(p, p.team.dir * 49, sideOf(p.pos.z) * 30, true); return; }
    p.want.set(0, 0, 0); if (p.free) { p.do(p.cheered ? 'cheer2' : 'cheerKnee'); p.cheered = 1; }
  },
  mourn(p) {
    if (!p.free) return;
    if (!p.cheered) {
      const k = (p.idx * 7 + this.teams[0].score + this.teams[1].score) % 4;
      if (k < 3 || p.gk) { p.cheered = 1; p.do(p.gk || k === 1 ? 'bent' : 'sad'); } return;
    }
    if (!p.gk) { this.go(p, p.base[0] * 12 * p.team.dir, p.base[1] * 22, false); p.want.multiplyScalar(.28); }
  },
  congratulate(p, s) {
    if (s && flat(s.pos, p.pos) > 2.4 && this.stT < 4.6) {
      const a = p.idx * 2.4; p.wing = p.idx % 3 === 1; if (!p.cheered && p.idx % 3 === 0 && p.free) { p.cheered = 1; p.do('cheerFist'); }
      this.go(p, s.pos.x + Math.sin(a) * 1.9, s.pos.z + Math.cos(a) * 1.9, true); return;
    }
    p.wing = 0; if (s) p.face = Math.atan2(s.pos.x - p.pos.x, s.pos.z - p.pos.z); if (!p.free) return;
    const k = (p.idx + p.cheered) % 3; p.do(k === 0 ? 'cheerFist' : k === 1 ? 'cheerUp' : 'cheer2', p.idx % 3 === 2 ? { t: .5 } : null); p.cheered++;
  },

  // ---------- ohne Ball ----------
  /** Rache geht vor Fußball */
  revenge(p, dt) {
    const g = p.grudge; if (!g || !g.up || g.team === p.team || !this.mayAvenge(p)) return false; const d = flat(g.pos, p.pos);
    if (d >= 7.5) return false;
    this.go(p, g.pos.x + g.vel.x * .25, g.pos.z + g.vel.z * .25, true); if (p.cool > 0) return true;
    if (d < 1.7) { this.strike(p); p.cool = 2.5; p.grudge = null; } else if (d < 4.6 && d > 2.6 && rand() < dt * 1.6) {
      if (rand() < .45) this.fly(p); else this.slide(p); p.cool = 3; p.grudge = null;
    }
    return true;
  },
  /** höchstens zwei Rächer gleichzeitig */
  mayAvenge(p) {
    let n = 0; for (const q of p.team.players) if (q !== p && q.grudge && q.up && q.idx < p.idx) n++; return n < 2 && this.cfg.aggr > .1;
  },
  /** freier Ball: der Empfänger und der Nächste gehen hin */
  fetch(p) {
    const b = this.ball, t = p.team; if (b.owner) return false;
    if (t.recv === p) { this.chase(p, 1); return true; } if (t.hunters[0] !== p || t.recv) return false;
    const r = this.opp(t).recv, awake = b.free < -.02 - (1 - this.skillOf(t)) * .35;
    if (!r || awake && this.eta(p) < this.eta(r) + .12) this.chase(p, 1); else this.go(p, lerp(r.pos.x, -t.dir * F.hx, .06), r.pos.z * .96, true); // Pass des Gegners: seinen Empfänger stellen
    return true;
  },
  defend(p, dt) {
    const b = this.ball, o = b.owner, t = p.team, first = t.hunters[0] === p; if (!o || o.team === t || !first && t.hunters[1] !== p) return false;
    const D = this.skillOf(t);
    if (!first && Math.abs(b.pos.x + t.dir * 52) >= (t.id && !this.bot ? lerp(44, 78, D) : 34)) return false; // je besser die Elf, desto weiter vorn jagen zwei den Ball
    const a = this.active, help = !t.id && !this.bot && a && a.up && a !== p && flat(a.pos, b.pos) < 6; // du bist schon dran: er sichert hinter dir ab
    const d = flat(o.pos, p.pos), T = clamp(d / 9, 0, .7), ax = -t.dir * F.hx - o.pos.x, az = -o.pos.z, off = (help ? 4.6 : first ? Math.min(1.1, d * .25) : 2.2) / (hyp(ax, az) || 1);
    this.go(p, o.pos.x + o.vel.x * T + ax * off, o.pos.z + o.vel.z * T + az * off, d > 2.2, .93 + .07 * D);
    if (!(help && d > 1.6) && p.cool <= 0) this.challenge(p, o, d, dt, D);
    return true;
  },
  /** Zweikampf: meistens Tackling, manchmal mehr */
  challenge(p, o, d, dt, D) {
    const t = p.team, fearless = this.tr.on && this.tr.ref.koed || this.tr.side === t.id ? 1.3 : 1, rough = (t.id && !this.bot ? .6 + this.cfg.diff : 1) * (1 + .22 * t.heat) * fearless;
    const ag = this.cfg.aggr * p.anger * rough, last = Math.abs(o.pos.x + t.dir * F.hx) < 24 ? 1.5 : 1, calm = this.clock < t.calm; let foul = true;
    if (!calm && d < 3.6 && d > 1.3 && rand() < dt * 1.3 * ag * last) { this.slide(p); p.cool = rnd(2.5, 5); }
    else if (d < 1.7 && !this.ball.held && rand() < dt * (1.7 + 1.1 * D)) { this.tackle(p); p.cool = rnd(.9, 1.6); foul = false; }
    else if (!calm && d < 1.5 && rand() < dt * .7 * ag) { this.strike(p); p.cool = rnd(4, 8); }
    else if (!calm && d < 4.6 && d > 3 && rand() < dt * .3 * ag) { this.fly(p); p.cool = 6; } else foul = false;
    if (foul) t.calm = this.clock + rnd(3, 7) * .6 / Math.max(.2, this.cfg.aggr * rough); // nicht Foul an Foul, Angriffe brauchen Luft
  },
  /** Gemeinheiten abseits des Balls */
  nastiness(p, dt) {
    if (p.cool > 0 || rand() >= dt * .07 * this.cfg.aggr * p.anger) return false; const e = this.near(p, this.opp(p.team), 1.9);
    if (!e || e.act) return false;
    this.strike(p); p.cool = rnd(8, 16); return true;
  },
  position(p, dt) {
    const b = this.ball, { team: t, base } = p, bx = base[0], bz = base[1], d = t.dir, attacking = b.lastTeam === t, D = this.skillOf(t);
    let x = clamp(bx * 34 + b.pos.x * d * .6 + lerp(-5, bx < MIDDLE ? 7 : 15, t.att), -47, 46), z = bz * (attacking ? 30 : 23) + b.pos.z * (attacking ? .22 : .42);
    if (attacking) {
      if (p.run && p.run.t >= 0) { p.run.t -= dt; x = Math.min(47, x + p.run.x); z += p.run.z; }
      else if (rand() < dt * (bx > 0 ? .8 : bx > MIDDLE ? .35 : .14) * (t.id && !this.bot ? .8 + 1.2 * D : 1)) p.run = { t: rnd(1.6, 3), x: rnd(9, 18), z: rnd(-7, 7) };
    } else {
      p.run = null; const m = this.nearSpot(x * d, z, this.opp(t), 11), k = bx < MIDDLE ? .5 + .3 * D : .24 + .4 * D;
      if (m) { x = lerp(x, m.pos.x * d - 1.8, k); z = lerp(z, m.pos.z * .96, k); }
    }
    if (bx < MIDDLE) x = Math.max(-44, Math.min(x, t.deep - (Math.abs(bz) < .5 ? 1.5 : 0))); // die Abwehr bleibt auf der Torseite des tiefsten Angreifers
    const box = attacking && p.spot; if (box) { x = p.spotX; z = p.spotZ; }
    const far = hyp(x * d - p.pos.x, z - p.pos.z); this.go(p, x * d, z, far > (box ? 3 : 9) || !!p.run, far < 3 ? .55 : 1);
    p.strafe = far < 4 && !attacking;
  },

  // ---------- mit Ball ----------
  onBall(p, dt) {
    const t = p.team, D = this.skillOf(t), dx = t.dir * F.hx - p.pos.x, d = hyp(dx, p.pos.z), foe = this.near(p, this.opp(t), 14), room = this.nearD;
    if (p === this.kicker && this.guard > 0) { this.restKick(p, dx, d, D); return; }
    this.runWithBall(p, dt, dx, d, foe, room, D);
    this.carry = this.carrier === p ? this.carry + dt : 0; this.carrier = p;
    if (p.think > 0) return; p.think = rnd(.14, .34) + (1 - D) * .2; if (this.stT < .3) return;
    if (this.tryShot(p, dx, d, D)) return;
    if (Math.abs(p.pos.z) > 14 && rand() < .25 + .25 * D) {
      const c = this.crossTo(p); if (c && c.s > .9) { this.pass(p, c.to, true, c.mate, true); return; }
    }
    if (D > .25 && room > 1.2 && rand() < .25 + .5 * D && this.throughBall(p)) return;
    this.tryPass(p, dx, d, room, D);
  },
  /** Anstoß und Freistoß: der Ball liegt, also wird geschossen, geflankt oder gepasst und nicht losgedribbelt */
  restKick(p, dx, d, D) {
    const t = p.team; p.want.set(0, 0, 0); p.face = Math.atan2(dx, -p.pos.z); if (this.stT < .3 || p.think > 0) return; p.think = .25;
    if (d < 28 && Math.abs(p.pos.z) < Math.abs(dx) * 1.1 && rand() < smooth(32, 19, d)) {
      this.shoot(p, clamp(rnd(.4, .68) + d * .006, .25, .86), (rand() < .5 ? -1 : 1) * rnd(1.6, 3.2)); return;
    }
    const c = this.crossTo(p); if (c && c.s > .3) { this.pass(p, c.to, true, c.mate, true); return; }
    const m = this.bestPass(p, null, 0, 1.2) || (this.stT > 1 ? this.bestPass(p) : null); if (m) this.pass(p, m.to, m.ln < 1 && m.d > 13, m.mate);
  },
  /** Richtung Tor, im Bogen um die Verteidiger */
  runWithBall(p, dt, dx, d, foe, room, D) {
    const t = p.team; let ax = dx / d, az = -p.pos.z / d * (d < 30 ? 1 : .35), burst = 1;
    for (const o of this.opp(t).players) {
      if (!o.up || o.gk) continue; const ox = p.pos.x - o.pos.x, oz = p.pos.z - o.pos.z, r = hyp(ox, oz) || 1; if (r >= 6.5) continue;
      const k = (6.5 - r) / 6.5 * 1.25, turn = Math.sign(ax * oz - az * ox) || 1; ax += az * turn * k * .9 + ox / r * k * .35;
      az += ax * turn * k * .55 + oz / r * k * .55;
    }
    if (Math.abs(p.pos.z) > 31) az -= Math.sign(p.pos.z) * .7;
    if (t.id && !this.bot && foe && room < 2.5) this.maybeFeint(p, dt, foe, dx, D);
    p.dodge -= dt;
    if (p.dodge > 0) {
      const s = p.dodgeS, x = dx / d, z = -p.pos.z / d; ax = x * .55 - z * s; az = z * .55 + x * s; if (Math.abs(p.pos.z + az * 3) > 32) az *= -.3;
      burst = 1.12;
    }
    if (t.id && room < 3.4 && p.think > .06 && rand() < dt * (2 + 4 * D) * D) p.think = 0; // sieht ihn kommen und spielt rechtzeitig ab
    const l = hyp(ax, az) || 1, speed = p.maxSpeed(room > 3 || rand() < .7) * .97 * (.92 + .08 * D) * burst / l; p.face = undefined;
    p.want.set(ax * speed, 0, az * speed);
  },
  /** Haken: weg vom Mann vor ihm, je besser die Elf, desto öfter */
  maybeFeint(p, dt, foe, dx, D) {
    if (p.dodge > 0 || this.clock <= p.dodgeC || rand() >= dt * (foe.act?.name === 'slide' ? 7 : foe.act?.tk ? 1.6 : 3) * D) return;
    const b = this.ball; p.dodge = .5; p.dodgeC = this.clock + 3 - 1.4 * D;
    p.dodgeS = (foe.pos.z - p.pos.z) * dx + (foe.pos.x - p.pos.x) * p.pos.z > 0 ? -1 : 1;
    b.safe = Math.max(b.safe, this.clock + .22); this.sound.at(b.pos).touch();
  },
  tryShot(p, dx, d, D) {
    if (d >= 29 || Math.abs(p.pos.z) / Math.max(4, Math.abs(dx)) >= 1.5) return false;
    const op = this.opp(p.team), lane = this.lane(p.pos, p.pos.x + dx, clamp(p.pos.z * .1, -2, 2), op);
    if (rand() >= smooth(33, 14, d) * (.6 + .6 * D) * (lane > .8 ? 1.3 : .5) + (d < 13 ? .5 : 0)) return false;
    const g = this.keeperOf(op), side = g ? -Math.sign(g.pos.z - p.pos.z * .12 || rnd(-1, 1)) : 1;
    this.shoot(p, clamp(rnd(.3, .72) + d * .006, .25, .86), side * rnd(1.6, 3.2)); return true;
  },
  /** in den Lauf von jemandem, der durchbricht */
  throughBall(p) {
    const t = p.team, op = this.opp(t); let best = null, top = 0;
    for (const q of t.players) {
      if (q === p || q.gk || !q.up || q.act || q.vel.x * t.dir < 3.5 || (q.pos.x - p.pos.x) * t.dir < 3) continue;
      spot.set(clamp(q.pos.x + t.dir * 9, -49, 49), 0, clamp(q.pos.z + q.vel.z * .8, -31, 31)); const e = flat(spot, p.pos);
      if (e < 9 || e > 34) continue;
      const l = this.passLane(p.pos, spot, op); if (l < 1.3) continue;
      let foe = REST; for (const o of op.players) if (o.up && !o.gk) foe = Math.min(foe, flat(o.pos, spot));
      const ahead = Math.min(foe, 99) - flat(q.pos, spot); if (ahead < .5) continue; const s = l + ahead * .3 + spot.x * t.dir * .05;
      if (!best || s > top) { best = q; top = s; run.copy(spot); }
    }
    if (best) this.pass(p, run, false, best); return !!best;
  },
  tryPass(p, dx, d, room, D) {
    const t = p.team, m = this.bestPass(p); if (!m) return;
    const press = (room < 2.2 ? 3.4 : room < 4 ? 1.6 : 0) * (t.id && !this.bot ? .8 + .7 * D : 1);
    if (m.s + press + rnd(-1.2, 1.2) <= (d < 30 ? 8.7 : 7.7) - Math.min(1.8, this.carry * .6)) return;
    this.near(m.mate, this.opp(t), 9); const open = this.nearD, cross = Math.abs(p.pos.z) > 15 && Math.abs(dx) < 26 && Math.abs(m.mate.pos.z) < 13;
    const lob = m.d > 13 && m.d < 33 && (cross ? open > 1.2 && m.ln < 1.4 : m.ln < .8 && open > 5 && press > 2 && rand() < .4);
    if (m.ln >= (press ? .7 : 1.2) || lob) this.pass(p, m.to, lob, m.mate);
  },

  // ---------- Torwart ----------
  keeper(p, dt) {
    const b = this.ball, t = p.team, gx = -t.dir * F.hx, D = this.skillOf(t); p.strafe = true;
    if (b.owner === p) { this.distribute(p, dt); return; }
    if (this.stopShot(p, dt, D) || this.claimCross(p, gx, D)) return;
    const bx = b.pos.x - gx, bz = b.pos.z, bd = hyp(bx, bz) || 1, me = flat(b.pos, p.pos), loose = this.state === 'play' && !b.owner && !b.shot && bd < 15 && Math.abs(bz) < 17 && hyp(b.vel.x, b.vel.z) < 12;
    if (loose) { this.nearSpot(b.pos.x, b.pos.z, this.opp(t), 20); if (me < this.nearD + 1) { this.chase(p, 1); p.strafe = false; return; } }
    if (b.owner && b.owner.team !== t && bd < 13 && me < 9) {
      this.go(p, gx + bx * .5, bz * .5, me < 6); if (me < 1.9 && p.cool <= 0 && p.free) { this.slide(p); p.cool = 3; } return;
    }
    const out = clamp(bd * .11, .7, 6); this.go(p, gx + bx / bd * out, clamp(bz / bd * out * 1.05, -3.2, 3.2), false);
  },
  /** Abspiel: abrollen, wenn jemand frei ist, sonst weit weg damit */
  distribute(p, dt) {
    const b = this.ball, t = p.team, op = this.opp(t); p.want.set(0, 0, 0); p.face = t.dir * Math.PI / 2; p.hold -= dt;
    const foe = this.near(p, op, 7), close = this.nearD < 5; if (b.held && foe) p.hold = Math.min(p.hold, .1);
    if (p.hold >= 0 && (b.held || !close)) return;
    const m = this.bestPass(p), long = !m || !!foe || m.ln < 1 || rand() < .15; p.holding = false; p.hold = 1;
    if (long) { spot.set(-t.dir * rnd(8, 20), 0, rnd(-24, 24)); this.pass(p, spot, true, this.nearest(t, spot)); } else this.pass(p, m.to, false, m.mate, false, b.held && m.d < 24);
  },
  stopShot(p, dt, D) {
    const b = this.ball, v = b.vel, t = p.team, dX = Math.abs(b.pos.x - p.pos.x);
    if (b.owner || v.x * -t.dir <= 5 || dX >= 26 || Math.abs(b.pos.x) >= F.hx) { p.react = p.form = undefined; return false; }
    let T = dX / Math.abs(v.x), z = b.pos.z + v.z * T * .97, y = Math.max(.1, b.pos.y + v.y * T - 4.9 * T * T); // wo und wann kommt er an?
    for (let i = 1, P = this.path; i < TRACK; i++) if ((P[i].x - p.pos.x) * t.dir <= 0) {
      const k = clamp((p.pos.x - P[i - 1].x) / (P[i].x - P[i - 1].x || 1), 0, 1); T = (i - 1 + k) * TRACK_STEP; z = lerp(P[i - 1].z, P[i].z, k);
      y = lerp(P[i - 1].y, P[i].y, k); break;
    }
    p.react = (p.react ?? rnd(.14, .3) + (1 - D) * .22 + (b.shot?.head ? .14 : 0)) - dt; p.form ??= rnd(.85, 1.15);
    if (Math.abs(z) >= F.goalW + .8 || y >= 3) return false;
    const dz = z - p.pos.z; p.want.set(0, 0, p.react < 0 ? clamp(dz * 5, -4.9, 4.9) : 0);
    if (p.react < 0 && Math.abs(dz) > .55 && T < (y < .7 ? .62 : .45) && p.free) {
      const left = dz * -Math.sin(p.yaw) > 0, speed = clamp((Math.abs(dz) - 1.05) / Math.max(.12, T), .6, (2.75 + .95 * D) * p.form);
      p.do(left ? 'diveL' : 'diveR', { rate: clamp((y < .7 ? .6 : .36) / Math.max(T, .16), .8, 1.9) }); p.vel.set(0, 0, Math.sign(dz) * speed);
    }
    return true;
  },
  /** läuft aus dem Tor, wenn er eine Flanke erreicht */
  claimCross(p, gx, D) {
    const b = this.ball; if (b.owner || b.shot || b.pos.y <= 1.2 || b.lastTeam === p.team || Math.abs(b.pos.x - p.pos.x) >= 32) return false;
    for (let i = 2; i < 22; i++) {
      const q = this.path[i]; if (q.y > 2.3 || Math.abs(q.x - gx) > 6 || Math.abs(q.z) > 6.5) continue;
      if (hyp(q.x - p.pos.x, q.z - p.pos.z) - .7 >= i * TRACK_STEP * (3.6 + 1.6 * D)) return false;
      this.go(p, q.x, q.z, true); p.strafe = false; return true;
    }
    return false;
  },
};
