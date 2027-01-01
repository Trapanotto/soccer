// Der Schiedsrichter: sieht nicht alles, ist käuflich, hat Angst und trägt trotzdem Karten bei sich.
import { V3, F, clamp, rnd, rand, pick } from '../core/math.js';
import { flat } from './common.js';

const LINES = {
  blind: ['Der Schiri bindet sich gerade die Schuhe.', 'Schiri: „Hab nichts gesehen.“', 'Weiterspielen, sagt der Schiri. Er hat wohl Humor.', 'Der Schiri zählt lieber die Zuschauer.'],
  free: ['Freistoß. Der Schiri hat ausnahmsweise hingesehen.', 'Pfiff! {a} versteht die Welt nicht mehr.', 'Freistoß nach dem Einsatz von {a}.'],
  yellow: ['Gelb für {a}. Fürs Sammelalbum.', '{a} sieht Gelb und zeigt es stolz den Fans.'],
  red: ['{a} darf duschen', '{a} hat Feierabend', '{a} kann die Würstchen vorbereiten'],
  bought: ['{r} steckt den Umschlag ein und guckt in die Luft.', '{r} freut sich auf den Urlaub. Er drückt jetzt beide Augen zu.'],
};
const say = (list, name) => pick(list).replace('{a}', name);
const YELLOW = 0xffd21a, RED = 0xe0121f;
const AFRAID = .85;                                    // ab hier pfeift er nichts mehr gegen dich
const MIN_MEN = 7;                                     // Karten allein beenden nie ein Spiel
const BRIBE_RANGE = 9, THREAT_RANGE = 7;
const from = new V3(), speed = new V3();

export const referee = {
  /** ist jemand da, der pfeifen könnte? */
  get law() { return this.on && this.ref.up; },
  covers(p) { return this.side === p.team.id || this.fear[p.team.id] > AFRAID; },
  faceEachOther(p) { const r = this.ref; r.yaw = Math.atan2(p.pos.x - r.pos.x, p.pos.z - r.pos.z); },
  replaceRef() {
    const m = this.m, p = this.makeRef(); this.ref = this.men[0] = p; m.cast[m.all.length] = p;
    this.strict = Math.min(1, this.strict + .25); this.side = -1; this.fear[0] = this.fear[1] = 0; this.downed = false;
    m.hud.feed(`Der vierte Offizielle übernimmt: ${p.name}. Er wirkt nervös.`, 1);
  },

  // ---------- Pfiffe und Karten ----------
  /** hat er es gesehen, und will er es gesehen haben? */
  judge(p, o, sev, ko, i) {
    const m = this.m; if (!this.law || this.call || m.state !== 'play') return;
    const sees = clamp(1.25 - flat(this.ref.pos, o.pos) / 45, .25, 1), bought = this.side < 0 ? 1 : this.side === i ? .08 : 1.7;
    if (rand() > this.strict * (.25 + .8 * sev) * sees * (ko ? 1.6 : 1) * (1 - .85 * this.fear[i]) * bought) {
      if (sev > .85 && !ko && rand() < .35) this.later = { t: 1.6, text: pick(LINES.blind) }; return;
    }
    let card = 0; if (ko || sev > 1) card = rand() < .08 + .34 * this.strict ? 2 : 1; else if (sev > .72 && rand() < .6) card = 1;
    this.call = { t: .55, p, o, x: o.pos.x, z: o.pos.z, card };
  },
  whistle(dt) {
    const m = this.m, c = this.call; if ((c.t -= dt) > 0) return; this.call = null; if (m.state !== 'play' || !this.law) return;
    const t = c.o.team, sinner = c.p.team, owner = m.ball.owner;
    if (!c.card && owner && owner.team === t && !owner.gk) { m.hud.feed('Vorteil! Der Schiri lässt laufen.'); return; }
    const pen = c.x * -sinner.dir > 36 && Math.abs(c.z) < 20.2; m.sound.at(this.ref.pos).whistle(1); this.log.calls[sinner.id]++;
    if (!this.ref.act) this.ref.do('blow');
    m.hud.feed(pen ? `Strafstoß! ${c.p.name} hat im falschen Strafraum zugelangt.` : say(LINES.free, c.p.name), 1);
    if (c.card) this.show(c.p, c.card);
    if (pen) { this.log.pens++; m.hud.big('ELFMETER!', `für ${t.name}`, 2.2); m.setpiece(t, -sinner.dir * (F.hx - 11), 0, true); } else m.setpiece(t, c.x, c.z);
    this.mad[sinner.id] = Math.min(5, this.mad[sinner.id] + .35);
  },
  /** n: 1 gelb, 2 rot; die zweite Gelbe ist rot */
  show(p, n) {
    const m = this.m, i = p.team.id; if (p.leave || p.out) return; if (n === 1 && p.yellow) n = 2; if (n === 2 && m.count(p.team) <= MIN_MEN) n = 1;
    this.faceEachOther(p); if (this.ref.up) this.ref.do('card'); this.card.color = n > 1 ? RED : YELLOW; this.cards[i][n - 1]++;
    if (n === 1) { p.yellow = 1; m.hud.feed(say(LINES.yellow, p.name), 1); return; }
    p.leave = p.out = p.red = true; p.grudge = null; m.dropBall(p); if (m.active === p) m.active = null; m.regroup(p.team); m.keeperFor(p.team);
    m.hud.big('ROTE KARTE!', say(LINES.red, p.name), 2.6); m.sound.ooh(); this.mad[i] = Math.min(5, this.mad[i] + .9);
  },
  /** vom Platz gestellt: er trabt zum Tunnel */
  off(p) {
    if (p.act) return; const { x, z } = p.pos; if (z < -F.hz - 1 && Math.abs(x) < 2.5) { p.gone = true; p.visible = false; return; }
    if (z < 1.5 - F.hz && Math.abs(x) < 2.6) { p.want.set(-x, 0, -3); p.face = undefined; p.strafe = false; return; } // die letzten Schritte: go() hielte kurz vor dem Tunnel an
    this.m.go(p, clamp(x, -2, 2), z > -30 && Math.abs(x) > 8 ? z - 9 : -F.hz - 1.45, false, .8); p.face = undefined; p.strafe = false;
  },

  // ---------- Laufwege ----------
  refAI(r, dt, live) {
    const m = this.m, b = m.ball;
    if (this.later && (this.later.t -= dt) <= 0) { if (this.law && m.state === 'play') m.hud.feed(this.later.text); this.later = null; }
    if (!r.up || r.act) return; if (!live) { r.want.set(0, 0, 0); return; }
    const c = m.brawl || b.pos; r.face = Math.atan2(c.x - r.pos.x, c.z - r.pos.z); r.strafe = false;
    if (this.angry) { this.remember(this.angry); return; } if (m.brawl) { this.watchBrawl(r, dt); return; } if (m.state === 'goal') {
      m.go(r, 3, -9, false); return;
    }
    const behind = b.lastTeam ? b.lastTeam.dir : 1; if (b.pos.z > 5) this.wing = -1; else if (b.pos.z < -5) this.wing = 1;
    let x = b.pos.x * .94 - behind * 6, z = b.pos.z * .6 + this.wing * 8.5; const d = flat(r.pos, b.pos) || 1;
    if (d < 4) { x = r.pos.x + (r.pos.x - b.pos.x) / d * 5; z = r.pos.z + (r.pos.z - b.pos.z) / d * 5; } // aus dem Weg
    const far = Math.sqrt((x - r.pos.x) ** 2 + (z - r.pos.z) ** 2); if (far < 2.5 && d > 5) { r.want.multiplyScalar(.9); return; }
    m.go(r, clamp(x, -47, 47), clamp(z, -31, 31), far > 13, far < 6 ? .6 : .95);
  },
  watchBrawl(r, dt) {
    const m = this.m, B = m.brawl, d = flat(r.pos, B); m.go(r, B.x + (r.pos.x - B.x) / (d || 1) * 7, B.z + (r.pos.z - B.z) / (d || 1) * 7, d > 14);
    if (d < 12 && (this.blowT -= dt) < 0) { this.blowT = 2.6; m.sound.at(r.pos).whistle(1); r.do('blow'); }
  },
  /** er steht wieder und weiß noch, wer es war */
  remember(p) {
    const m = this.m; this.angry = null; if (p.gone || p.out) return;
    if (this.covers(p)) m.hud.feed(`${this.ref.name} entschuldigt sich bei ${p.name}.`, 1); else {
      m.sound.at(this.ref.pos).whistle(1); this.show(p, 2);
    }
  },
  refHit(p) {
    const m = this.m, i = p.team.id; if (i > 1) return; const meant = m.isUser(p) || !!p.act && p.act.tgt === this.ref;
    this.fear[i] = Math.min(1, this.fear[i] + .3); this.call = null;
    if (!this.ref.koed) { if (meant) this.angry = p; return; } if (this.downed) return;
    this.downed = true; this.side = -1; this.angry = null; m.hud.big('SCHIRI K.O.!', 'Ab jetzt pfeift hier keiner mehr', 2.8);
    m.hud.feed(`${p.name} schickt ${this.ref.name} in den Feierabend.`, 1); m.sound.roar(1, 4); m.stage.excite = 1.6;
  },

  // ---------- Umschlag und Drohung ----------
  reachable(p, range, act) {
    const { hud } = this.m; if (!p) return false;
    if (!this.law) { hud.feed(this.on ? 'Der Schiri ist gerade nicht ansprechbar.' : 'Hier gibt es keinen Schiri.'); return false; }
    if (flat(p.pos, this.ref.pos) > range) { hud.feed(`Zum ${act} musst du näher an den Schiri.`); return false; } return true;
  },
  bribe(p) {
    const m = this.m, r = this.ref, { hud } = m; if (m.clock < this.bribeC || !this.reachable(p, BRIBE_RANGE, 'Bestechen')) return;
    if (this.cash <= 0) { hud.feed('Die schwarze Kasse ist leer.'); return; } if (this.side === 0) { hud.feed('Der gehört dir schon.'); return; }
    this.bribeC = m.clock + 1.5; this.cash--; this.faceEachOther(p); from.set(p.pos.x, 1.3, p.pos.z);
    for (let i = 0; i < 6; i++) this.toss('bill', from, speed.set((r.pos.x - p.pos.x) * .7 + rnd(-1, 1), rnd(1.5, 3), (r.pos.z - p.pos.z) * .7 + rnd(-1, 1)));
    if (this.side === 1) { this.side = -1; hud.feed(`${r.name} nimmt beide Umschläge. Jetzt ist er wieder neutral.`, 1); return; }
    if (rand() < .8 + .2 * this.fear[0]) {
      this.side = 0; this.sideT = Math.min(80, m.cfg.half * .5); r.ge = { n: 'wave', t: 0, w: 0 };
      hud.feed(pick(LINES.bought).replace('{r}', r.name), 1); return;
    }
    hud.feed(`${r.name} zählt nach und ist beleidigt.`, 1); m.sound.at(r.pos).whistle(1); this.show(p, 1);
  },
  threaten(p) {
    const m = this.m, r = this.ref, { hud } = m; if (m.clock < this.threatC || !p || !p.free || !this.reachable(p, THREAT_RANGE, 'Drohen')) return;
    this.threatC = m.clock + 2.5; m.turnTo(p, r.pos.x, r.pos.z); this.faceEachOther(p); const close = flat(p.pos, r.pos) < 1.9 && m.ball.owner !== p;
    if (close) this.shove(p, r); else {
      p.ge = { n: 'wave', t: 0, w: 0 }; r.jolt(Math.sin(p.yaw) * 2, Math.cos(p.yaw) * 2); m.sound.at(p.pos).scream(.3);
    }
    const f = this.fear[0] = Math.min(1, this.fear[0] + (close ? .4 : .22));
    if (rand() < .4 * this.strict * (1 - f) && this.side !== 0) {
      m.sound.at(r.pos).whistle(1); hud.feed(`${r.name} lässt sich das nicht bieten.`, 1); this.show(p, 1); return;
    }
    hud.feed(f > AFRAID ? `${r.name} pfeift gegen dich heute nichts mehr.` : f > .5 ? `${r.name} schwitzt.` : `${p.name} erklärt ${r.name} seine Regeln.`);
  },
  /** Zustand für die Anzeige */
  label() {
    if (!this.on) return ''; if (this.ref.koed) return 'Schiri k. o.'; const f = this.fear[0];
    const mood = this.side === 0 ? `gekauft (${Math.max(0, Math.ceil(this.sideT))} s)` : this.side === 1 ? 'vom Gegner gekauft' : f > AFRAID ? 'hat Angst vor dir' : f > .4 ? 'nervös' : 'neutral';
    return `Schiri: ${mood} · Umschläge: ${this.cash}`;
  },
};
