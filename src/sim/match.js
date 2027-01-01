// Ein Spiel: Aufstellung, Spielphasen, Takt, Ruhebälle. Die übrigen Regeln hängen als Methoden am selben Match:
// possession.js Ball annehmen und halten, passing.js Pässe und Schüsse, control.js Benutzer, ai.js Mitspieler und Gegner,
// fouls.js Gewalt und Körper, trouble.js Folgen (Rache, Rudel, Schiedsrichter, Publikum).
import { V3, F, clamp, pick, rnd, angDiff } from '../core/math.js';
import { WX } from '../core/ground.js';
import { Player } from './player.js';
import { CLUBS } from './league.js';
import { SQUAD, KITS, FORM, SLOTS, describe } from './squads.js';
import { Trouble } from './trouble.js';
import { possession } from './possession.js';
import { passing } from './passing.js';
import { control } from './control.js';
import { ai } from './ai.js';
import { fouls } from './fouls.js';
import { hyp, flat, outfield, sideOf } from './common.js';
export { SQUAD, KITS };

const KICKOFF = 1.1, GOAL_PAUSE = 5.2;                 // Sekunden bis zum Anstoß, Jubel nach einem Tor
const BALL_STEP = .006, MIN_MEN = 5;                   // feinster Ballschritt; mit weniger Leuten ist das Spiel verloren
const NO_INPUT = { dir: new V3() }, head = new V3(), upward = new V3(0, .6, 0);

const newTeam = (id, club) => ({
  id, dir: id ? -1 : 1, name: id ? club.name : 'SV Eisenbein', short: id ? club.short : 'SVE', color: id ? club.color : '#ffffff',
  score: 0, players: [], stats: { shots: 0, fouls: 0, ko: 0 },
  recv: null,                                          // wer einen Pass erwartet
  wanted: null,                                        // auf wen es die Elf abgesehen hat
  hunters: [],                                         // die zwei, die den Ball jagen
  heat: 0, calm: 0,                                    // Wut nach Fouls; bis wann sie nach einem eigenen Foul Ruhe gibt
  att: .5, deep: 20, boxT: 0, boxed: false,            // Vorwärtsdrang, tiefster Gegner, Strafraumbesetzung
});

export class Match {
  /**
   * @param env { ball, sound, hud, fx, stage }
   * @param cfg { half, diff, aggr, slowmo, ref, crowd, tough? }
   * @param season was die Liga über den Kader weiß (league.brief) oder {}
   */
  constructor(env, cfg, club = CLUBS[2], season = {}) {
    Object.assign(this, env); this.cfg = cfg; this.club = club; this.keys = null; this.bot = false;
    this.clock = 0; this.time = 0; this.half = 1; this.state = 'wait'; this.stT = 0;
    this.active = null; this.scorer = null; this.conceded = null; this.koWin = null; this.brawl = null; this.set = null; this.shotBy = null;
    this.poss = [1, 1]; this.hitstop = 0; this.shake = 0; this.slowCool = 0; this.rookie = null; this.onBrutal = null; this.onLearnt = null;
    this.kicker = null; this.kickTeam = 0; this.guard = 0; this.ring = { x: 0, z: 0, r: 0 }; this.deadT = 0; this.shoveT = 0; this.nearD = 0;
    this.initControl(); this.initPlan(); this.initPassing();
    this.teams = [newTeam(0, club), newTeam(1, club)]; this.all = [];
    for (const team of this.teams) for (let i = 0; i < FORM.length; i++) this.sign(team, describe(!!team.id, i, club, cfg, season));
    this.tr = new Trouble(this, season); this.cast = [...this.all, ...this.tr.men]; // cast: alle, die auf den Platz können; all: nur die zwei Elfen
    this.events(this.stage.nets); this.lineup(0);
  }
  /** nimmt einen Spieler in die Mannschaft auf */
  sign(team, { info, av, scale, wear }) {
    const p = new Player({ ...info, id: this.all.length }, team, av);
    Object.assign(p, {
      wear, legs: wear, yaw: team.dir * Math.PI / 2, scale, hated: 0, memo: null, bh: 0, br: null, fouls: 0, kos: 0, goals: 0, cheered: 0, wing: 0,
      air: 0, spot: false, spotX: 0, spotZ: 0, dodge: 0, dodgeC: 0, dodgeS: 1, ff: -1, splat: false, holding: false, leave: false, red: false, yellow: 0,
    });
    p.rag.onHit = (point, speed) => this.landed(p, point, speed);
    team.players.push(p); this.all.push(p);
  }
  landed(p, point, speed) {
    this.sound.at(p.pos).thud(speed * .8); if (point !== 2 || speed <= 5) return;
    p.bonePos('Head', head); this.fx.burst(head, upward, 10, 2); this.fx.paint(p.av, 'face', 150, 1);
  }

  // ---------- Auskunft ----------
  opp(t) { return this.teams[1 - t.id]; }
  isUser(p) { return p === this.active && !this.bot; }
  /** alle, die noch zum Spiel gehören, auch wenn sie gerade liegen */
  fit(t) { return t.players.filter(p => !p.gone && !p.out); }
  count(t) { let n = 0; for (const p of t.players) if (!p.gone && !p.out) n++; return n; }
  skillOf(t) { return t.id === 0 && !this.bot ? .5 : this.cfg.diff; }
  keeperOf(t) { for (const p of t.players) if (p.gk && p.up) return p; return null; }
  nearest(t, pos, fits = outfield) {
    let best = null, least = 1e9;
    for (let i = 0; i < t.players.length; i++) {
      const p = t.players[i]; if (!fits(p)) continue; const d = flat(p.pos, pos); if (d < least) { least = d; best = p; }
    }
    return best;
  }
  /** nächster stehender Mann einer Mannschaft im Umkreis; sein Abstand steht danach in nearD (ohne Fund: r) */
  near(p, team, r = 1e9) { return this.nearSpot(p.pos.x, p.pos.z, team, r, p); }
  nearSpot(x, z, team, r, except = null) {
    let best = null, least = r;
    for (let i = 0; i < team.players.length; i++) {
      const o = team.players[i]; if (o === except || !o.up) continue; const d = hyp(o.pos.x - x, o.pos.z - z); if (d < least) { least = d; best = o; }
    }
    this.nearD = least; return best;
  }
  /** was der Benutzer gerade tun kann; für die Bedeutung der Bildschirmknöpfe */
  context(out) {
    const p = this.active, b = this.ball, o = b.owner, ref = this.tr.ref, law = this.tr.law && !!p;
    out.own = !!o && o === p || !!this.taker(); out.theirs = !!o && o.team === this.teams[1];
    out.refNear = law && flat(p.pos, ref.pos) < 7; out.canBribe = this.tr.cash > 0 && this.tr.side !== 0;
    out.foulNear = !!p && p.up && !out.own && !!this.near(p, this.teams[1], 2.1);
    return out;
  }
  /** Ergebnis aus Sicht des Benutzers: 1, 0, -1 */
  get result() { const [a, b] = this.teams; return this.koWin ? (this.koWin === a ? 1 : -1) : Math.sign(a.score - b.score); }
  /** was die Liga nach dem Spiel wissen will (drittes Argument von league.book); names: league.roster(SQUAD[0]) */
  report(names) {
    const men = this.teams[0].players.filter(p => names[p.idx] === p.name); // Aushilfen zählen nicht
    const worst = men.reduce((a, p) => !a || p.hated > a.hated ? p : a, null);
    return {
      men: men.map(p => ({ i: p.idx, ko: !!p.koed, red: !!p.red, sev: p.koSev, legs: p.legs })), cash: this.tr.cash,
      foe: this.teams[1].players.filter(p => p.koed).map(p => p.idx), feud: worst?.hated > 1.5 ? { i: worst.idx, name: worst.name } : null,
    };
  }

  // ---------- Aufstellung ----------
  /** steht niemand im Tor, muss der hinterste Mann hinein */
  keeperFor(t) {
    const men = this.fit(t); if (!men.length || men.some(p => p.gk)) return;
    const p = men.filter(q => q.up).sort((a, b) => a.base[0] - b.base[0])[0] || men[0];
    p.gk = true; p.base = FORM[0]; if (this.active === p) this.active = null;
    this.regroup(t); this.hud.feed(`${p.name} geht ins Tor.`);
  }
  /** in Unterzahl werden zuerst Flügel und Mittelfeld aufgegeben, der Rest rückt zusammen */
  regroup(t) {
    const men = this.fit(t).filter(p => !p.koed && !p.gk), n = men.length;
    for (let k = 0; k < n; k++) {
      const f = FORM[SLOTS[k]], cost = p => Math.abs(p.base[0] - f[0]) * 1.4 + Math.abs(p.base[1] - f[1]);
      let best = men[0]; for (const p of men) if (cost(p) < cost(best)) best = p;
      best.base = f; men.splice(men.indexOf(best), 1);
    }
  }
  /** alle auf ihre Plätze, Mannschaft kick hat Anstoß */
  lineup(kick) {
    const b = this.ball; for (const p of this.all) if (p.koed) p.out = true;
    b.place(0, 0); b.last = b.lastTeam = null; b.safe = 0; this.kickTeam = kick; this.brawl = this.set = null; this.pow = 0;
    for (const t of this.teams) {
      this.keeperFor(t); t.wanted = t.recv = null; t.boxed = false;
      for (const p of t.players) if (p.out) { p.gone = true; p.visible = false; } else this.toPlace(p, t.id === kick);
      if (t.id === kick) this.placeKickers(t);
    }
    this.ring.x = this.ring.z = 0; this.ring.r = 9.3;
    this.tr.lineup(); this.state = 'kickoff'; this.stT = 0; this.active = this.nearest(this.teams[0], b.pos);
  }
  toPlace(p, kicking) {
    const { dir } = p.team, [x, z] = p.base;
    p.legs = Math.max(p.wear, p.legs - .2); if (this.half === 2 && this.time < .1) p.health = Math.min(100, p.health + 20);
    p.br = null; p.bh = p.wing = p.cheered = 0; p.holding = p.spot = false; p.dodge = 0;
    if (p.gk) p.pos.set(-dir * 50.5, 0, 0); else {
      p.pos.set(dir * Math.min(-1.2, x * 40 - (x > 0 ? 24 * x + 2 : 6)), 0, z * 27);
      const r = hyp(p.pos.x, p.pos.z);                 // der Gegner bleibt außerhalb des Mittelkreises
      if (!kicking && r < 9.6) { if (r < 2) p.pos.set(-dir * 9.6, 0, 0); else p.pos.multiplyScalar(9.6 / r); }
    }
    p.yaw = Math.atan2(-p.pos.x, -p.pos.z); p.reset(); p.actW = 0;
  }
  placeKickers(t) {
    const [first, second] = this.fit(t).filter(p => !p.gk).sort((a, b) => b.base[0] - a.base[0]); this.kicker = first || null;
    if (first) { first.pos.set(-t.dir * .75, 0, 0); first.yaw = t.dir * Math.PI / 2; }
    if (second) second.pos.set(-t.dir * 2.5, 0, 4.5);
  }
  /** nach der Pause; Halbzeit zeigt der Ablauf, sobald state 'break' erreicht ist */
  secondHalf() { this.half = 2; this.time = 0; this.lineup(1); }

  // ---------- Takt ----------
  update(dt, inp = NO_INPUT) {
    const b = this.ball; this.stT += dt; this.slowCool -= dt; this.switchCool -= dt;
    this.phase(dt); this.tr.update(dt, inp);
    const live = this.state === 'play' || this.state === 'goal' || this.state === 'brawl', set = this.state === 'set';
    this.plan(dt); this.control(inp, dt, live && !this.bot);
    const { all, cast } = this;
    for (let i = 0; i < all.length; i++) {
      const p = all[i]; if (p !== this.active || !live || this.bot || this.state === 'goal' && p === this.scorer) this.ai(p, dt, live || set);
    }
    for (let i = 0; i < cast.length; i++) { const p = cast[i]; if (!p.gone) { p.move(dt); this.action(p, dt); this.downed(p, dt); } }
    this.tr.post(dt); if (this.guard > 0) this.keepDistance(dt);
    this.separate(dt); this.bodies(); if (WX.wet && live) this.mire(dt);
    this.possess(dt); const n = Math.max(1, Math.ceil(dt / BALL_STEP)); for (let i = 0; i < n; i++) b.step(dt / n, this.ev);
    if (b.held && b.owner) this.holdBall(b.owner);
    this.afterBall(dt);
  }
  phase(dt) {
    const b = this.ball;
    if (this.state === 'kickoff' && this.stT > KICKOFF) {
      this.state = 'play'; this.stT = 0; this.guard = 3; this.sound.whistle(1); if (this.kicker?.up) b.owner = this.kicker;
    } else if (this.state === 'play') this.playing(dt);
    else if (this.state === 'goal' && this.stT > GOAL_PAUSE) this.lineup(this.conceded.id);
    else if (this.state === 'set') this.dead();
  }
  playing(dt) {
    const b = this.ball, L = this.cfg.half; this.time += dt; if (b.lastTeam) this.poss[b.lastTeam.id] += dt;
    const hot = b.shot || Math.abs(b.pos.x) > 28 && b.lastTeam?.dir === Math.sign(b.pos.x) && !b.held; // ein Angriff darf noch zu Ende gehen
    if (this.time >= L && (!hot || this.time > L + 5)) this.finish(this.half === 2 ? 3 : 2);
    for (const t of this.teams) if (this.state === 'play' && this.count(t) < MIN_MEN) { this.koWin = this.opp(t); this.finish(3); }
  }
  finish(whistles) { this.state = 'break'; this.stT = 0; this.sound.whistle(whistles); }
  /** beim Anstoß und bei Ruhebällen hält der Gegner Abstand, bis der Ball gespielt ist */
  keepDistance(dt) {
    const b = this.ball, g = this.ring; this.guard -= dt;
    if (this.guard <= 0 || b.owner !== this.kicker || hyp(b.pos.x - g.x, b.pos.z - g.z) > 2.5) { this.guard = 0; return; }
    for (const p of this.teams[1 - this.kickTeam].players) {
      if (!p.up || p.gk) continue; const x = p.pos.x - g.x, z = p.pos.z - g.z, r = hyp(x, z) || .1; if (r >= g.r) continue;
      const m = Math.min(g.r - r, dt * 9) / r; p.pos.x += x * m; p.pos.z += z * m;
    }
  }
  afterBall(dt) {
    const b = this.ball, { x, y, z } = b.pos; if (this.state !== 'play') return;
    if (b.shot && !b.shot.wide && Math.abs(x) > F.hx + .2) {
      b.shot.wide = true;
      if (Math.abs(z) < F.goalW + 1.9 && y < F.goalH + 1.4) {
        this.sound.ooh(); this.hud.feed(pick(['Knapp vorbei!', 'Haarscharf daneben!', 'Das war eng!'])); this.cheer(.5);
      }
    }
    const behindNet = !b.owner && !(b.out > 0) && !b.inGoal && Math.abs(x) > F.hx + .15 && Math.abs(z) < F.goalW + .8;
    this.deadT = behindNet ? this.deadT + dt : 0; if (this.deadT > 1.5) { this.deadT = 0; b.out = .01; }
    if (b.out > 0 && (b.out += dt) > 1.1) this.restart();
  }
  /** Stimmung im Stadion mindestens auf k heben */
  cheer(k) { this.stage.excite = Math.max(this.stage.excite, k); }

  events(nets) {
    const at = () => this.sound.at(this.ball.pos);
    this.ev = {
      nets, bounce: v => at().bounce(v), board: v => at().board(v), net: () => at().net(), goal: side => this.goal(side), out: () => this.sound.ooh(),
      post: () => { at().post(); this.sound.ooh(); this.hud.feed('ALUMINIUM!'); this.stage.excite = .6; },
    };
  }
  goal(side) {
    if (this.state !== 'play') return;
    const t = this.teams[side > 0 ? 0 : 1], by = this.shotBy, ball = this.ball; let s = ball.last; ball.shot = null;
    if (s && s.team !== t && by && by.p.team === t && this.clock - by.at < 3) s = by.p; // ein abgefälschter Schuss gehört dem Schützen
    const own = !!s && s.team !== t; if (s && !own) s.goals++;
    t.score++; this.conceded = this.opp(t); this.state = 'goal'; this.stT = 0; this.scorer = own || !s ? this.nearest(t, ball.pos) : s;
    if (t.id) this.sound.roar(.55, 2.6, .25, -1); else this.sound.roar(1, 4, .25);
    this.stage.goalFor(t.id); this.hud.score(this);
    this.hud.big('TOR!', s ? (own ? `Eigentor ${s.name}` : `${s.num}  ${s.name}`) : t.name, 3.2);
    this.hud.feed(own ? `Eigentor von ${s.name}. Bitter.` : `Tor für ${t.name}!`, 1);
  }

  // ---------- Ball im Aus ----------
  restart() {
    const b = this.ball, { x, z } = b.pos; for (const t of this.teams) this.keeperFor(t);
    if (Math.abs(x) > F.hx) { this.goalKick(sideOf(x), z); return; }
    const t = this.opp(b.lastTeam || this.teams[0]), side = sideOf(z); b.place(clamp(x, -50, 50), side * 33.4); // Einwurf mit dem Fuß
    const p = this.nearest(t, b.pos); if (p) this.giveBall(p, b.pos.x, b.pos.z + side * .6, side > 0 ? Math.PI : 0);
  }
  goalKick(side, z) {
    const b = this.ball, t = this.teams[side > 0 ? 1 : 0], keeper = this.keeperOf(t); b.place(side * 47, clamp(z, -5, 5));
    if (keeper) { this.catchBall(keeper); return; }
    const p = this.nearest(t, b.pos); if (p) this.giveBall(p, b.pos.x, b.pos.z, t.dir * Math.PI / 2); // der Torwart liegt: ein Verteidiger macht es
  }
  giveBall(p, x, z, yaw) { p.pos.set(x, 0, z); p.vel.set(0, 0, 0); p.yaw = yaw; this.ball.owner = p; this.ball.lastTeam = p.team; }

  // ---------- Freistoß und Strafstoß ----------
  /** der Ball ruht: jeder sucht seinen Platz, dann bekommt ihn der Schütze */
  setpiece(t, x, z, pen = false) {
    const b = this.ball; b.place(clamp(x, -50, 50), clamp(z, -32.5, 32.5)); b.last = null; b.lastTeam = t;
    for (const q of this.all) { q.grudge = null; q.holding = false; } for (const q of this.teams) q.recv = null;
    const p = this.nearest(t, b.pos); if (!p) { this.state = 'play'; return; }
    this.set = { t, p, pen, x: b.pos.x, z: b.pos.z }; this.state = 'set'; this.stT = 0; this.pow = 0;
    if (!t.id && !this.bot) { this.active = p; this.switchCool = 2; }
  }
  dead() {
    const s = this.set, b = this.ball; b.vel.set(0, 0, 0);
    if (!s.p.up) {
      s.p = this.nearest(s.t, b.pos); if (!s.p) { this.state = 'play'; this.set = null; return; }
      if (!s.t.id && !this.bot) this.active = s.p;
    }
    const k = s.p, d = flat(k.pos, b.pos), ready = this.stT > (s.pen ? 2.2 : 1.5) && d < 1.2 && k.free; if (!ready && this.stT < 5.5) return;
    if (d > 1.2) { k.pos.set(b.pos.x - s.t.dir * .6, 0, b.pos.z); k.act = null; }
    k.yaw = Math.atan2(s.t.dir * F.hx - k.pos.x, -k.pos.z * .6); k.think = 0;
    this.state = 'play'; this.stT = 0; this.set = null; if (this.tr.law) this.sound.at(this.tr.ref.pos).whistle(1);
    b.owner = b.last = k; b.lastTeam = s.t; b.safe = this.clock + .5;
    this.kicker = k; this.kickTeam = s.t.id; this.guard = 2.6; this.ring.x = s.x; this.ring.z = s.z; this.ring.r = s.pen ? 9 : 6.5;
    if (s.pen && (s.t.id || this.bot)) this.shoot(k, rnd(.5, .75), pick([-1, 1]) * rnd(1.8, 3.1)); // vom Punkt, ohne erst näher heranzulaufen
  }
  /** Laufwege, während der Ball ruht */
  setAI(p) {
    const s = this.set, b = this.ball.pos, { team: t, base } = p, gx = s.t.dir * F.hx - b.x, gl = hyp(gx, b.z) || 1; p.strafe = false;
    if (p === s.p) { this.go(p, b.x - gx / gl * .55, b.z + b.z / gl * .55, true); p.face = Math.atan2(gx, -b.z); return; }
    let x = clamp(base[0] * 34 + b.x * t.dir * .6 + (t === s.t ? 9 : -3), -47, 46) * t.dir, z = base[1] * 26 + b.z * .25;
    if (s.pen && Math.abs(x) > 34 && Math.sign(x) === Math.sign(b.x)) x = Math.sign(x) * 34;
    const r = s.pen ? 9.4 : t === s.t ? 2.5 : 7, ox = x - b.x, oz = z - b.z, o = hyp(ox, oz) || 1;
    if (o < r) { x = b.x + ox / o * r; z = b.z + oz / o * r; }
    this.go(p, x, z, true, .85);
  }

  /** dreht den Spieler um den Anteil k zu einem Ort */
  turnTo(p, x, z, k = 1) { p.yaw += angDiff(p.yaw, Math.atan2(x - p.pos.x, z - p.pos.z)) * k; }
}
Object.assign(Match.prototype, possession, passing, control, ai, fouls);
