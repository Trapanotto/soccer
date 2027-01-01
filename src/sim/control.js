// Der Benutzer: Laufen, Pass, Schuss, Zweikampf, Spielerwechsel und die Hilfen dafür.
import { V3, F, clamp, lerp, rnd } from '../core/math.js';
import { hyp, flat, risen } from './common.js';

const ORDER_MAX = 4;                                   // so viele Mitspieler stehen beim Wechsel zur Wahl
const SERIES = .36;                                    // Sekunden: so dicht folgen die Drücke, wenn jemand beim Tackling hämmert
const aim = new V3(), passTo = new V3();

export const control = {
  initControl() {
    this.inp = { dir: new V3() }; this.pow = 0;        // Schusskraft 0..1
    this.aimMate = null; this.nextMate = null; this.aimShot = null; // was der Pass, der Wechsel und der Schuss gerade treffen würden
    this.shotSpot = { z: 0, pow: 0 }; this.aimT = 0; this.nextT = 0;
    this.order = []; this.orderScore = new Float64Array(ORDER_MAX);
    this.switchCool = 0; this.swAt = -9; this.swList = []; this.swIndex = -1;
    this.mine = null; this.turned = -9;                // haben wir den Ball? wann ging er verloren?
    this.heading = 99; this.steady = 0;                // gerastete Richtung des Steuerknüppels und wie lange sie steht
    this.wonAt = -9; this.jabT = -9;                   // wann du den Ball erobert und wann du zuletzt nach ihm getreten hast
    this.armed = false;                                // Schuss vor dem Pfiff: erst, wenn die Taste neu gedrückt wurde
    this.helpT = 0; this.helpHeading = 99; this.huntT = 0; this.hintT = 0; this.hintF = 0; this.rookT = 0;
  },

  /** nur einer der Elf wird gesteuert */
  mark(t, p) { for (let i = 0; i < t.players.length; i++) t.players[i].ctl = t.players[i] === p; },
  control(inp, dt, live) {
    this.inp = inp; this.clock += dt;
    const t = this.teams[0], b = this.ball; let p = this.active;
    if (b.owner && b.owner.team === t && !b.owner.gk) p = this.active = b.owner;
    if (!p || !p.up) { p = this.active = this.nearest(t, b.pos); this.switchCool = .6; }
    if (!p) return;
    const own = b.owner === p, theirs = !!b.owner && b.owner.team !== t;
    if (b.owner) { if (theirs && this.mine !== false) this.turned = this.clock; this.mine = !theirs; }
    this.huntT = inp.passHeld && theirs ? this.huntT + dt : 0; const hunt = theirs && !b.held && inp.passHeld && this.huntT > .12;
    this.mark(t, p);
    if (!own) { p = inp.sw ? this.switchBy(p, inp) : this.switchAuto(p, hunt); this.mark(t, p); }
    this.showNext(p, own, inp, dt); this.feelStick(inp, dt);
    if (this.state === 'goal' && p === this.scorer) return;
    if (!live) {
      if (!this.prepare(inp, dt)) { this.pow = 0; this.aimMate = this.aimShot = null; }
      p.want.set(0, 0, 0); p.face = Math.atan2(b.pos.x - p.pos.x, b.pos.z - p.pos.z); return;
    }
    this.hints(p, inp, own, theirs);
    this.steer(p, inp, dt, own, hunt); this.showAim(p, own, dt);
    this.buttons(p, inp, dt, own, theirs);
  },

  // ---------- Spielerwechsel ----------
  /** Wechseltaste: reihum durch die besten Kandidaten */
  switchBy(p, inp) {
    if (this.clock - this.swAt > 1.2) { this.swList = this.ranked(p, inp.dir).slice(); this.swIndex = -1; }
    this.swAt = this.clock; const list = this.swList, n = list.length;
    for (let i = 1; i <= n; i++) {
      const k = (this.swIndex + i) % n, q = list[k]; if (q === p || !q.up || q.gk) continue;
      this.swIndex = k; this.switchCool = 3; this.helpT = 0; this.active = q; return q;
    }
    return p;
  },
  /** gleich nach einem Ballverlust sofort, sonst nur, wenn jemand deutlich besser steht */
  switchAuto(p, hunt) {
    const t = p.team; if (t.recv || p.act || flat(this.ball.pos, p.pos) <= (hunt ? 9 : 4)) return p;
    const fresh = this.clock - this.turned < .5, far = flat(this.ball.pos, p.pos) > 11;
    if (!(fresh && this.switchCool < 2 || this.switchCool <= 0 && (this.steady > .6 || far))) return p;
    const n = this.best(t); if (!n || n === p || this.reachScore(p) - this.reachScore(n) <= (fresh ? .4 : 1.5)) return p;
    this.active = n; this.switchCool = 2; this.turned = -9; this.helpT = .5; this.helpHeading = this.heading; return n;
  },
  /** Mitspieler in der Reihenfolge des Wechsels: zuerst am Ball, der Steuerknüppel darf auf jemanden zeigen (gemeinsames Feld) */
  ranked(p, dir) {
    const list = this.order, score = this.orderScore, pointing = dir.lengthSq() > .1; list.length = 0;
    for (const q of p.team.players) {
      if (!q.up || q.gk) continue; let s = this.reachScore(q);
      if (q !== p && pointing) {
        const dx = q.pos.x - p.pos.x, dz = q.pos.z - p.pos.z; s += (1 - (dx * dir.x + dz * dir.z) / (hyp(dx, dz) || 1)) * .45;
      }
      let i = list.length; if (i === ORDER_MAX) { if (s >= score[i - 1]) continue; i--; }
      while (i > 0 && score[i - 1] > s) { score[i] = score[i - 1]; list[i] = list[i - 1]; i--; }
      score[i] = s; list[i] = q;
    }
    return list;
  },
  showNext(p, own, inp, dt) {
    if ((this.nextT -= dt) > 0) return; this.nextT = .12; this.nextMate = null; if (own || p.team.recv) return;
    const list = this.ranked(p, inp.dir); this.nextMate = list[0] !== p ? list[0] || null : list[1] || null;
  },

  // ---------- Laufen ----------
  feelStick(inp, dt) {
    const h = inp.dir.lengthSq() > .1 ? Math.round(Math.atan2(inp.dir.x, inp.dir.z) * 2) : 99;
    this.steady = h === this.heading ? this.steady + dt : 0; this.heading = h;
  },
  steer(p, inp, dt, own, hunt) {
    const b = this.ball, moving = inp.dir.lengthSq() > .02; p.strafe = false; this.helpT -= dt;
    if (moving) aim.copy(inp.dir).normalize(); else aim.set(Math.sin(p.yaw), 0, Math.cos(p.yaw));
    p.face = !moving && !own ? Math.atan2(b.pos.x - p.pos.x, b.pos.z - p.pos.z) : undefined;
    if (!p.free) return;
    p.want.copy(inp.dir).multiplyScalar(p.maxSpeed(inp.sprint && p.stam > .03) * (own ? inp.sprint ? .86 : .94 : 1));
    if (p.team.recv === p && !b.owner && !b.held) {
      this.chase(p, 1); if (moving) p.want.addScaledVector(inp.dir, 2);
    } // dem Pass entgegen, Lenken biegt den Lauf nur
    else if (hunt) this.hunt(p, inp, moving);
    else if (this.helpT > 0 && this.heading === this.helpHeading && !own) this.chase(p, 1); // eben gewechselt: er geht zum Ball, bis der Knüppel etwas Neues sagt
  },
  /** Passtaste ohne Ball gehalten: auf die Torseite des Gegners, dranbleiben, zupacken */
  hunt(p, inp, moving) {
    const o = this.ball.owner, B = this.ball.pos, d = flat(o.pos, p.pos), T = clamp(d / 8, 0, .8), ax = -p.team.dir * F.hx - o.pos.x, az = -o.pos.z, l = hyp(ax, az) || 1, off = (d > 3 ? 1.3 : .75) / l;
    const dx = o.pos.x + o.vel.x * T + ax * off - p.pos.x, dz = o.pos.z + o.vel.z * T + az * off - p.pos.z, e = hyp(dx, dz) || 1;
    const speed = Math.min(p.maxSpeed(p.stam > .03 && (d > 2.4 || inp.sprint)), e * 6 + hyp(o.vel.x, o.vel.z) * .5) / e;
    p.want.set(dx * speed, 0, dz * speed); if (moving) p.want.addScaledVector(inp.dir, 1.6);
    p.face = Math.atan2(B.x - p.pos.x, B.z - p.pos.z); if (p.cool <= 0 && flat(B, p.pos) < 1.35) this.tackle(p, true);
  },

  // ---------- Knöpfe ----------
  showAim(p, own, dt) {
    this.aimT -= dt; if (!own) this.aimMate = null; else if (this.aimT <= 0) { this.aimT = .06; this.aimMate = this.bestPass(p, aim)?.mate || null; }
  },
  buttons(p, inp, dt, own, theirs) {
    const b = this.ball, pow = this.charge(inp, dt, own || !theirs), q = p.queued;
    if (own && p.free && q) { p.queued = null; if (q.whistle ? p === this.kicker && this.stT < .6 : this.clock - q.at < .45) this.perform(p, q); } // einen Moment zu früh gedrückt zählt trotzdem
    this.showShot(p, own && inp.shootHeld, pow);
    if (inp.pass && !this.jab(own, theirs)) { if (!theirs) this.request(p, 'pass', own, 0); else if (p.free && flat(b.pos, p.pos) < 2.6) this.tackle(p); }
    if (inp.lob) this.request(p, 'lob', own, 0, theirs);
    if (inp.shootUp) this.request(p, 'shoot', own, clamp(pow, .12, 1), theirs);
    if (!p.free) return; const way = inp.dir.lengthSq() > .02 ? aim : null;
    if (inp.slide && !own) this.slide(p, way); else if (inp.elbow) this.strike(p); else if (inp.fly) this.fly(p, way);
  },
  showShot(p, on, pow) {
    this.aimShot = on && hyp(F.hx * p.team.dir - p.pos.x, p.pos.z) < 40 ? this.shotSpot : null; if (!this.aimShot) return;
    this.shotSpot.z = this.corner(p); this.shotSpot.pow = clamp(pow, .12, 1);
  },
  /** Tackling und Pass liegen auf derselben Taste: wer hämmert, bis er den Ball hat, will ihn nicht gleich wieder hergeben */
  jab(own, theirs) {
    const now = this.clock, since = now - this.wonAt, late = since < .3 || now - this.jabT < SERIES && (!own || since < 1.2);
    if (theirs || late) this.jabT = now; return late && !theirs;
  },
  /** der eigene Mann, der gleich Anstoß, Freistoß oder Strafstoß ausführt */
  taker() {
    if (this.bot) return null; return this.state === 'set' ? !this.set.t.id && this.set.p || null : this.state === 'kickoff' && !this.kickTeam ? this.kicker : null;
  },
  /** Anstoß und Ruheball: was vor dem Pfiff gedrückt wird, geschieht mit dem Pfiff; der Schuss lädt schon auf */
  prepare(inp, dt) {
    const s = this.set, k = this.taker(); if (!k) return false;
    const armed = this.armed; if (!inp.shootHeld) this.armed = true;
    if (this.stT < .3) { this.armed = !inp.shootHeld; return false; } // was noch zum Spiel davor gehört, zählt nicht
    if (inp.dir.lengthSq() > .02) aim.copy(inp.dir).normalize(); else if (s) aim.set(k.team.dir * F.hx - s.x, 0, -s.z).normalize(); else aim.set(k.team.dir, 0, 0);
    const pow = this.charge(inp, dt, armed, .8), kind = inp.pass ? 'pass' : inp.lob ? 'lob' : inp.shootUp && armed ? 'shoot' : '';
    if (kind) k.queued = { at: this.clock, kind, pow: clamp(pow, .12, 1), aim: aim.clone(), whistle: true };
    this.showAim(k, true, dt); this.showShot(k, armed && inp.shootHeld, pow); return true;
  },
  /** Schuss aufladen; liefert die Kraft auch noch in dem Bild, in dem losgelassen wird */
  charge(inp, dt, may, most = 1) {
    if (inp.shootHeld && may) this.pow = Math.min(most, this.pow + dt / .7);
    const pow = this.pow; if (!inp.shootHeld) this.pow = 0; return pow;
  },
  /** sofort ausführen oder vormerken, falls er den Ball gleich bekommt */
  request(p, kind, own, pow, theirs = false) {
    if (own && p.free) this.perform(p, { kind, pow, aim }); else if (!theirs) p.queued = { at: this.clock, kind, pow, aim: aim.clone() };
  },
  perform(p, { kind, pow, aim: way }) {
    if (kind === 'shoot') { this.shoot(p, pow, this.corner(p)); return; }
    const cross = kind === 'lob' ? this.crossTo(p, way) : null; if (cross) { this.pass(p, cross.to, true, cross.mate, true); return; }
    const m = this.bestPass(p, way), lob = kind === 'lob';
    if (!m) { const far = lob ? 26 : 14; this.pass(p, passTo.set(p.pos.x + way.x * far, 0, p.pos.z + way.z * far), lob); return; }
    if (lob) { m.to.x += p.team.dir * 2; this.pass(p, m.to, true, m.mate); } else this.pass(p, m.to, false, m.mate, false, false, m.f);
  },
  /** Torecke: die gezeigte, sonst die, aus der der Torwart gerade kommt */
  corner(p) {
    const dz = this.inp.dir.z; if (Math.abs(dz) > .15) return Math.sign(dz) * lerp(2, 3, Math.abs(dz));
    const g = this.keeperOf(this.teams[1]); return g ? -Math.sign(g.pos.z - p.pos.z * .1 || rnd(-1, 1)) * 2.4 : 0;
  },

  // ---------- Hinweise ----------
  /** match.keys = { slide, elbow, pass, shoot, bribe, threat }: Namen der Tasten; ohne sie (Bildschirmgriffe) bleiben die Texte allgemein */
  hint(what) {
    const k = this.keys;
    if (what === 'foul') return k ? `Hier wird selten gepfiffen. Grätsche: ${k.slide}, Ellbogen: ${k.elbow}.` : 'Hier wird selten gepfiffen. Grätsche und Ellbogen sind zum Benutzen da.';
    if (what === 'ball') return k ? `Gegrätscht wird ohne Ball. Pass: ${k.pass}, Schuss: ${k.shoot}.` : 'Gegrätscht wird ohne Ball. Mit Ball wird gepasst oder geschossen.';
    if (!this.tr.on) return 'Hat der Gegner nur noch vier Mann, ist Schluss.';
    return k ? `Pfeift der Schiri doch: Bestechen mit ${k.bribe}, Drohen mit ${k.threat}.` : 'Pfeift der Schiri doch: geh zu ihm hin. Er ist bestechlich und ängstlich.';
  },
  hints(p, inp, own, theirs) {
    const near = theirs && !this.ball.held && flat(this.ball.pos, p.pos) < 7;
    if (this.rookie > 0 && near && this.state === 'play' && this.time > 6 && this.clock > this.rookT) {
      this.rookT = this.clock + 25; this.rookie--; this.hud.feed(this.hint('foul'), 1);
    }
    if (inp.slide && own && this.clock > this.hintT) { this.hintT = this.clock + 12; this.hud.feed(this.hint('ball')); }
  },

  // ---------- Bewertung ----------
  /** Sekunden bis zum Ball; wer schon überspielt ist, zahlt drauf */
  reachScore(p) {
    const b = this.ball, beaten = (p.pos.x - b.pos.x) * p.team.dir > 1 ? .7 : 0;
    return (b.owner ? hyp(b.pos.x + b.vel.x * .3 - p.pos.x, b.pos.z + b.vel.z * .3 - p.pos.z) / 7 : this.eta(p)) + beaten + p.legs;
  },
  best(t) {
    let best = null, least = 1e9;
    for (const p of t.players) if (!p.gk && risen(p)) { const s = this.reachScore(p); if (s < least) { least = s; best = p; } }
    return best;
  },
};
