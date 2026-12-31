// Was auf ein Foul folgt: Fehden, Rudelbildung, dazu Schiedsrichter (referee.js) und Publikum (stands.js).
import { V3, clamp, rnd, rand, pick } from '../core/math.js';
import { Player } from './player.js';
import { KITS, fanKit } from './squads.js';
import { flat, risen, outfield } from './common.js';
import { referee } from './referee.js';
import { stands } from './stands.js';

const crew = (id, name) => ({ id, dir: 1, name, short: '', color: '#ff7fb0', players: [], recv: null, heat: 0, score: 0, stats: { shots: 0, fouls: 0, ko: 0 } });
const REFEREES = ['Pfeifer', 'Blindfisch', 'Regelbert', 'Kartenhaus', 'Abseitz', 'Paragraf'];
const FANS = [
  { name: 'Ultra Uwe', body: 0, head: 2, tone: 0 }, { name: 'Kutten-Kalle', body: 1, head: 0, tone: 1 },
  { name: 'Zaungast', body: 0, head: 1, tone: 4 }, { name: 'Fahnen-Fred', body: 1, head: 2, tone: 0 },
];
const STEWARDS = [{ name: 'Ordner Kowalski', head: 0, tone: 0 }, { name: 'Ordner Schrank', head: 2, tone: 4 }];
const BRAWL_MEN = 6;                                   // höchstens so viele je Seite prügeln wirklich
const shuffled = list => list.map(v => [rand(), v]).sort((a, b) => a[0] - b[0]).map(e => e[1]);

export class Trouble {
  constructor(m, season = {}) {
    this.m = m; const { cfg, club } = m;
    this.mad = [0, 0]; this.prey = [null, null];       // Wut je Fanblock und auf wen
    this.throwT = [0, 0]; this.tension = 0; this.riot = null; this.brawls = 0; this.brawlC = 18; this.feudT = 0; this.warnT = 0;
    this.inv = null; this.invC = 25; this.invs = 0;
    this.fear = [0, 0]; this.side = -1; this.sideT = 0; // Schiri: Angst vor Team 0/1; wer ihn gekauft hat (-1 niemand)
    this.cash = season.cash ?? 2; this.strict = cfg.ref ?? .5; this.on = this.strict > 0;
    this.call = this.later = this.angry = null; this.downed = false; this.blowT = 0; this.wing = 1; this.bribeC = 0; this.threatC = 0;
    this.cards = [[0, 0], [0, 0]]; this.log = { brawl: 0, inv: 0, thrown: 0, met: 0, calls: [0, 0], pens: 0 };
    this.card = { visible: false, color: 0xffd21a, pos: new V3(), yaw: 0 }; this.initItems();

    this.crews = [crew(2, 'Schiedsrichter'), crew(3, 'Fans'), crew(4, 'Ordner')]; this.used = shuffled(REFEREES); this.crowd = cfg.crowd !== false;
    this.ref = this.makeRef(); const colors = [fanKit('fanH', '#b3122a', '#e6e6e0'), fanKit(club.kit.id + 'f', ...club.fans)];
    this.fans = !this.crowd ? [] : FANS.map((f, i) => this.man(1, 23 + i, { idx: i, name: f.name, tough: .75, pace: .84, side: i >> 1 }, { ...f, kit: colors[i >> 1] }));
    this.guards = !this.crowd ? [] : STEWARDS.map((g, i) => this.man(2, 27 + i, { idx: i, name: g.name, tough: 1.6, pace: 1 }, { ...g, body: 0, kit: KITS.steward }));
    this.men = [this.ref, ...this.fans, ...this.guards];

    this.tell = 0; this.told = null; this.tell2 = 0;
    if (this.on && (season.bent || 0) > rand()) { this.side = 1; this.tell = 2.5; } // der Verein hat ihn schon bezahlt
    const old = season.feud && m.teams[0].players[season.feud.i];
    if (old && old.name === season.feud.name) { old.hated = 3; this.told = old; this.tell2 = 6; } // Rückspiel: sie haben nichts vergessen
  }
  /** id: Nummer im ganzen Spiel (0..21 sind die Spieler) */
  man(c, id, info, av) {
    const p = new Player({ gk: false, num: '', base: [0, 0], skill: .5, anger: 1, ...info, id }, this.crews[c], { number: '', look: {}, scars: [], bandage: '', ...av });
    Object.assign(p, { yaw: 0, gone: true, visible: false, bh: 0, fouls: 0, kos: 0, goals: 0, hated: 0, wing: 0, v: null, job: null, ward: null, by: null });
    p.rag.onHit = (point, speed) => this.m.sound.at(p.pos).thud(speed * .8); return p;
  }
  makeRef() {
    const name = this.used.shift(), i = REFEREES.indexOf(name), p = this.man(0, 22, { idx: 2, name: 'Schiri ' + name, tough: .8, pace: .95 }, { body: 0, head: i % 3, tone: [0, 1, 4][i % 3], kit: KITS.referee });
    p.health = 62; return p;
  }
  hide(p) { p.gone = true; p.visible = false; p.job = p.v = p.ward = null; p.pos.y = 0; }

  // ---------- vor jedem Anstoß ----------
  lineup() {
    const m = this.m; this.call = this.riot = this.angry = this.inv = null; this.card.visible = false; for (const p of this.fans) this.hide(p);
    for (const p of this.guards) this.hide(p);
    if (m.half === 2 && m.time < .1) { this.brawlC = m.clock + 18; this.brawls = this.invs = 0; if (this.on && this.ref.koed) this.replaceRef(); }
    const r = this.ref; if (!this.on || r.koed) { if (r.state !== 'play' || !this.on) this.hide(r); return; }
    r.gone = false; r.visible = true; r.yaw = 0; r.reset(); r.pos.set(3, 0, -11);
  }

  // ---------- nach jedem Foul ----------
  onHit(p, o, type, sev, ko) {
    if (o === this.ref) { this.refHit(p); return; } if (o.team.id > 1 || p.team.id > 1 || p.team === o.team) return;
    const m = this.m, mine = p.team.id, theirs = o.team.id;
    p.hated = Math.min(6, p.hated + sev * (ko ? 2.2 : 1)); o.hated = Math.max(0, o.hated - sev * 1.2);
    o.memo = p; // wer sich gerächt hat, schläft besser
    if (ko) this.avenge(p, o);
    this.mad[theirs] = Math.min(5, this.mad[theirs] + sev * (ko ? 1.1 : .5) * (m.brawl ? .3 : 1)); this.prey[theirs] = p;
    this.tension += sev * (ko ? 1.7 : 1); if (m.brawl) return;
    if (m.state === 'play' && sev > .55 && this.boiling()) { this.riot = { t: .8, p, o }; this.call = null; return; }
    this.judge(p, o, sev, ko, mine);
  }
  avenge(p, o) {
    const pals = o.team.players.filter(outfield).sort((a, b) => flat(a.pos, p.pos) - flat(b.pos, p.pos));
    for (const q of pals.slice(0, 2)) { q.grudge = p; q.grudgeT = 14; }
    if (this.law && flat(this.ref.pos, o.pos) < 12) this.fear[p.team.id] = Math.min(1, this.fear[p.team.id] + .14);
  }
  boiling() {
    const m = this.m, { aggr, half } = m.cfg;
    return !this.riot && !this.inv && this.tension > 4.6 - 2 * Math.min(1, aggr) && m.clock > this.brawlC && this.brawls < (aggr > .75 ? 2 : 1) && m.time > 8 && m.time < half - 6;
  }

  // ---------- Takt, bevor sich jemand bewegt ----------
  update(dt, inp) {
    const m = this.m, playing = m.state === 'play', live = playing || m.state === 'goal' || m.state === 'brawl' || m.state === 'set';
    this.tension = Math.max(0, this.tension - dt * .045);
    for (let i = 0; i < 2; i++) { this.mad[i] = Math.max(0, this.mad[i] - dt * .028); this.fear[i] = Math.max(0, this.fear[i] - dt * .004); }
    if (playing) this.news(dt);
    if (this.riot && (this.riot.t -= dt) <= 0) { const { p, o } = this.riot; this.riot = null; if (playing) this.startBrawl(p, o); }
    if (m.brawl) this.brawl(dt); this.feud(dt); if (this.call) this.whistle(dt);
    if (this.crowd && live) { this.throwing(dt); this.invasion(dt); }
    if (!m.bot && inp) { if (inp.bribe) this.bribe(m.active); if (inp.threat) this.threaten(m.active); }
    if (!this.ref.gone) this.refAI(this.ref, dt, live);
  }
  news(dt) {
    const { hud, teams } = this.m, name = this.ref.name;
    if (this.tell > 0 && (this.tell -= dt) <= 0) hud.feed(`${name} fährt ein neues Auto. Bezahlt hat ${teams[1].name}.`, 1);
    if (this.tell2 > 0 && (this.tell2 -= dt) <= 0) hud.feed(`${teams[1].name} hat ${this.told.name} vom letzten Mal nicht vergessen.`, 1);
    if (this.side === 0 && (this.sideT -= dt) <= 0) {
      this.side = -1; hud.feed(`${name} hat das Geld verspielt. Ab jetzt pfeift er wieder normal.`, 1);
    } // ein Umschlag hält nicht ewig
  }
  /** nachdem sich alle bewegt haben: Männer auf der Bande, Dinge in der Luft, die Karte in der Hand */
  post(dt) {
    for (let i = 0; i < this.men.length; i++) if (this.men[i].v) this.vaulting(this.men[i], dt); this.fly(dt);
    const r = this.ref, a = r.act, c = this.card; c.visible = !!a && a.name === 'card' && a.t > .16 && a.t < 1.55 && !r.gone;
    if (c.visible) { r.bonePos('R_Hand', c.pos); c.pos.y += .09; c.yaw = r.yaw; }
  }

  // ---------- Fehden ----------
  feud(dt) {
    const m = this.m; if ((this.feudT -= dt) > 0) return; this.feudT = .5; if (m.state !== 'play') return;
    for (const p of m.all) p.hated = Math.max(0, p.hated - .006);
    for (const t of m.teams) { this.choosePrey(t); if (t.wanted) this.incite(t, t.wanted); }
  }
  /** auf wen hat es die Elf abgesehen? */
  choosePrey(t) {
    const m = this.m, now = t.wanted; let worst = null;
    for (const o of m.opp(t).players) if (outfield(o) && o.hated > 1.3 && (!worst || o.hated > worst.hated)) worst = o;
    if (worst && worst !== now && (!now || !now.up || worst.hated > now.hated + .8)) {
      t.wanted = worst;
      if (t.id && worst.hated > 1.8 && m.clock > this.warnT) {
        this.warnT = m.clock + 35; m.hud.feed(`${t.name} hat es auf ${worst.name} abgesehen.`, 1);
      }
    } else if (!worst || !(now && now.up && now.hated > .6)) t.wanted = worst;
  }
  incite(t, prey) {
    const m = this.m;
    for (const p of t.players) {
      if (!outfield(p) || p.grudge || m.ball.owner === p || flat(p.pos, prey.pos) >= 8) continue;
      if (rand() < .05 * m.cfg.aggr * p.anger * prey.hated * (p.memo === prey ? 2.5 : 1)) { p.grudge = prey; p.grudgeT = 7; }
    }
  }

  // ---------- Rudelbildung ----------
  startBrawl(p, o) {
    const m = this.m, b = m.ball, heat = Math.min(1, m.cfg.aggr), men = clamp(Math.round(3 + 3 * m.cfg.aggr), 3, BRAWL_MEN);
    const B = m.brawl = { t: 0, dur: 6.5 + 3 * heat, x: clamp((p.pos.x + o.pos.x) / 2, -48, 48), y: 0, z: clamp((p.pos.z + o.pos.z) / 2, -30, 30), a: p, team: o.team, next: .2 };
    m.state = 'brawl'; m.stT = 0; this.tension = 0; this.brawls++; this.log.brawl++; this.brawlC = m.clock + 75;
    this.invC = Math.max(this.invC, m.clock + 26);
    if (b.owner) b.owner.holding = false; b.owner = b.shot = null; b.held = false; b.vel.multiplyScalar(.3);
    for (const t of m.teams) {
      t.recv = null; const near = t.players.filter(outfield).sort((x, y) => flat(x.pos, B) - flat(y.pos, B));
      near.forEach((q, i) => { q.br = { fight: i < men, a: q.idx * 1.7 + t.id * .8, r: rnd(3.8, 5.6), q: null, t: 0 }; q.grudge = null; });
    }
    if (!m.bot) { m.active = m.nearest(m.teams[0], B) || m.active; m.pow = 0; }
    m.hud.big('RUDELBILDUNG!', pick(['Jetzt reden alle durcheinander', 'Der Ball ist Nebensache', 'Sportliche Aussprache']), 2.4);
    m.sound.roar(.8, 5); m.stage.excite = 1.3;
  }
  fighters(t) { let n = 0; for (const p of t.players) if (p.up && p.br && p.br.fight) n++; return n; }
  brawl(dt) {
    const m = this.m, B = m.brawl; B.t += dt; B.next -= dt; m.cheer(.8);
    if (B.t < B.dur && this.fighters(m.teams[0]) && this.fighters(m.teams[1])) return;
    m.brawl = null; this.tension = 0; for (const p of m.all) p.br = null; const guilty = this.law ? this.culprit(B.a) : null;
    if (this.law) m.sound.at(this.ref.pos).whistle(2);
    if (guilty) this.show(guilty, rand() < (guilty.bh > 2 ? .6 : .25) * this.strict ? 2 : 1);
    else m.hud.feed(pick(['Die Zähne sind eingesammelt. Weiter geht es.', 'Alle haben sich ausgesprochen. Weiter geht es.', 'Durchgezählt, abgewischt, weiter.']));
    for (const p of m.all) p.bh = 0; m.setpiece(B.team, B.x, B.z);
  }
  /** wer angefangen hat, sonst der Fleißigste; Gekaufte und Verängstigte übersehen den Schuldigen */
  culprit(first) {
    if (first.up && !this.covers(first)) return first; let worst = null;
    for (const p of this.m.all) if (p.up && p.bh && !this.covers(p) && (!worst || p.bh > worst.bh)) worst = p; return worst;
  }
  /** ein Spieler im Rudel */
  brawler(p, dt) {
    const m = this.m, B = m.brawl, r = p.br; p.strafe = true; p.face = Math.atan2(B.x - p.pos.x, B.z - p.pos.z);
    if (p.gk || !r) { p.want.set(0, 0, 0); return; }
    if (!r.fight) {                                    // Zuschauer mit Meinung
      m.go(p, B.x + Math.sin(r.a) * r.r, B.z + Math.cos(r.a) * r.r, false, .8);
      if (!p.ge && p.free && rand() < dt * .3) p.ge = { n: pick(['wave', 'shrug', 'flex']), t: 0, w: 0 }; return;
    }
    r.t -= dt; if (!r.q || !r.q.up || r.t < 0) { r.t = rnd(2, 4); r.q = this.sparring(p); } const q = r.q; if (!q) { p.want.set(0, 0, 0); return; }
    const dx = q.pos.x - p.pos.x, dz = q.pos.z - p.pos.z, d = Math.sqrt(dx * dx + dz * dz) || 1; p.face = Math.atan2(dx, dz);
    if (d > 1.3) { p.strafe = d < 3; m.go(p, q.pos.x - dx / d * .8, q.pos.z - dz / d * .8, d > 4); return; }
    const s = Math.sin(m.clock * 1.3 + p.idx * 2) * 1.1; p.want.set(-dz / d * s + dx * (d - .85), 0, dx / d * s + dz * (d - .85)); // umkreisen
    if (B.next < 0 && p.cool <= 0 && p.free) { B.next = rnd(.25, .5); p.cool = rnd(1, 2.2); if (rand() < .5) this.shove(p, q); else m.strike(p); }
  }
  sparring(p) {
    const m = this.m, B = m.brawl; let best = null, least = 1e9;
    for (const o of m.opp(p.team).players) {
      if (o.gk || !risen(o)) continue; let taken = 0; for (const q of p.team.players) if (q !== p && q.br && q.br.q === o) taken++;
      const c = flat(o.pos, p.pos) + taken * 3.5 + (o.br && o.br.fight ? 0 : 6) + flat(o.pos, B) * .9 - (o === B.a ? 4 : 0);
      if (c < least) { least = c; best = o; }
    }
    return best;
  }
  shove(p, q) {
    const m = this.m, d = flat(q.pos, p.pos) || 1, x = (q.pos.x - p.pos.x) / d, z = (q.pos.z - p.pos.z) / d; p.yaw = Math.atan2(x, z);
    p.do('shove', { any: 1, fire: .2, fn: () => {
      if (flat(p.pos, q.pos) > 1.6 || !q.up) return; q.jolt(x * 5, z * 5); q.vel.x += x * 3; q.vel.z += z * 3; m.sound.at(q.pos).thud(4);
      if (rand() < .45) { m.stagger(q); q.vel.set(x * 2.6, 0, z * 2.6); }
    } });
  }
}
for (const part of [referee, stands]) Object.defineProperties(Trouble.prototype, Object.getOwnPropertyDescriptors(part));
