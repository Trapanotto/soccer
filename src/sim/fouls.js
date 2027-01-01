// Gewalt: Grätsche, Schlag, Sprungtritt, Tackling, Treffer mit allen Folgen, Liegen, Aufstehen, Schulter an Schulter.
import { V3, clamp, lerp, rnd, rand, pick, angDiff } from '../core/math.js';
import { mudAt, soak } from '../core/ground.js';
import { hyp, flat, risen, segmentGap, onFirst, onSecond, RAG } from './common.js';

const LINES = {
  slide: ['{a} senst {v} von den Beinen!', 'Blutgrätsche von {a} gegen {v}!', '{a} mäht {v} einfach um!', 'Ball? Welcher Ball? {a} trifft nur {v}.'],
  elbow: ['Ellbogen von {a}, mitten ins Gesicht von {v}!', '{a} verteilt Zahnarzttermine. {v} hat einen.', 'Da fliegt Blut: {a} trifft {v} an der Nase.'],
  headbutt: ['Kopfstoß! {a} streckt {v} nieder!', '{a} köpft. Leider {v} statt den Ball.'],
  flykick: ['Kung-Fu-Tritt von {a} gegen {v}!', '{a} springt {v} mit gestrecktem Bein an!'],
  ko: ['{v} bleibt liegen. Für ihn ist Schluss.', '{v} steht heute nicht mehr auf.', 'Feierabend für {v}!'],
};
const BASE = { slide: .3, elbow: .46, headbutt: .55, flykick: .6 };           // Grundschwere je Art
/** wann und wo ein Schlag trifft: Zeitfenster, Reichweite, Radius */
const SWEEP = {
  elbow: { from: .15, to: .3, reach: .55, r: .62 }, headbutt: { from: .16, to: .3, reach: .5, r: .6 },
  flykick: { from: .12, to: .62, reach: .75, r: .7 }, slide: { from: .05, to: .85, reach: .85, r: .62 },
};
const SHINS = [3, 5];                                  // Kapseln der Unterschenkel (Player.capsules)
const LEFT_FIRST = [RAG.footL, RAG.kneeL, RAG.footR, RAG.kneeR], RIGHT_FIRST = [RAG.footR, RAG.kneeR, RAG.footL, RAG.kneeL];
const BODY_GAP = .42, SHOULDER_GAP = .6;               // Mindestabstand zu Liegenden und Stehenden

const v = new V3(), at = new V3(), dir = new V3(), toLeg = new V3(), touch = new V3(), out = new V3(), away = new V3(), point = new V3();
const down = new V3(0, -.2, 0);
const DEEPEST = .85;
/** Schlamm auf der Kleidung: je schmutziger, desto langsamer */
const smear = (mud, k, a) => { mud[k] += Math.max(0, DEEPEST - mud[k]) * Math.min(1, a); };

export const fouls = {
  // ---------- Angriffe ----------
  /** bester Gegner in Reichweite und Blickrichtung; der Benutzer darf auch Schiedsrichter und Fans treffen */
  target(p, range, cone = 1.2) {
    const wild = p.team.id > 1, user = this.isUser(p); let best = null, least = 1e9;
    for (const o of wild ? this.all : this.cast) {
      if (o === p || !risen(o) || o.team.id === 4 || !wild && (o.team === p.team || o.team.id > 1 && !user)) continue;
      const d = flat(o.pos, p.pos); if (d > range) continue;
      const a = Math.abs(angDiff(p.yaw, Math.atan2(o.pos.x - p.pos.x, o.pos.z - p.pos.z))); if (a > cone) continue;
      if (d + a * 1.2 < least) { least = d + a * 1.2; best = o; }
    }
    return best;
  },
  slide(p, aim = null) {
    const b = this.ball, user = this.isUser(p); if (aim) p.yaw = Math.atan2(aim.x, aim.z);
    const o = this.target(p, user ? 4.6 : 5, .75), speed = clamp(hyp(p.vel.x, p.vel.z) * 1.2, 8.4, 10), goal = o || (flat(b.pos, p.pos) < 5 ? b : null);
    if (goal) {
      let T = .3;                                      // der vordere Fuß kommt dort an, wo das Opfer dann ist
      for (let i = 0; i < 5; i++) {
        const need = Math.max(.1, hyp(goal.pos.x + goal.vel.x * T - p.pos.x, goal.pos.z + goal.vel.z * T - p.pos.z) - .85);
        T = clamp(-Math.log(Math.max(.2, 1 - need * .75 / speed)) / .75, .13, .85);
      }
      const d = angDiff(p.yaw, Math.atan2(goal.pos.x + goal.vel.x * T - p.pos.x, goal.pos.z + goal.vel.z * T - p.pos.z));
      if (Math.abs(d) < 1.1) p.yaw += d + (user ? 0 : rnd(-.1, .1) * (1.3 - this.cfg.diff));
    }
    p.do('slide'); p.vel.set(Math.sin(p.yaw) * speed, 0, Math.cos(p.yaw) * speed); p.stam = Math.max(0, p.stam - .15); this.sound.at(p.pos).slide();
  },
  /** sauberes Tackling: ein schneller Fuß zum Ball, kein Blut. act.tk: 1 gelingt, -1 geht daneben. auto: beim Stellen von selbst ausgelöst, das sitzt seltener als ein eigener Tritt */
  tackle(p, auto = false) {
    const b = this.ball, o = b.owner, d = flat(b.pos, p.pos), user = this.isUser(p); if (d < 2.6) this.turnTo(p, b.pos.x, b.pos.z);
    const behind = o && ((p.pos.x - o.pos.x) * Math.sin(o.yaw) + (p.pos.z - o.pos.z) * Math.cos(o.yaw)) / (flat(p.pos, o.pos) || 1) < -.5;
    const chance = (user ? auto ? .68 : .84 : .58 + .3 * this.skillOf(p.team)) - Math.max(0, (o ? o.skill : .8) - .7) * .5 - (behind ? .14 : 0);
    p.do('pass', { tk: chance > rand() ? 1 : -1 }); p.cool = Math.max(p.cool, user ? auto ? .85 : .45 : .7);
    if (d < 2.6) this.lunge(p, clamp(d * 3, 2, 6), o, .5); this.sound.at(p.pos).whoosh();
  },
  /** Ausfallschritt in Blickrichtung, dazu der Anteil k vom Tempo des Gegners */
  lunge(p, speed, o, k) { p.vel.set(Math.sin(p.yaw) * speed + (o ? o.vel.x * k : 0), 0, Math.cos(p.yaw) * speed + (o ? o.vel.z * k : 0)); },
  strike(p) {
    const o = this.target(p, 2.1, 2.4), butt = rand() < .3; p.stam = Math.max(0, p.stam - .14); if (o) this.turnTo(p, o.pos.x, o.pos.z);
    p.do(butt ? 'headbutt' : 'elbow', { tgt: o, reach: butt ? .62 : .56, at: .2 });
    this.lunge(p, o ? clamp(flat(o.pos, p.pos) * 3.4, 1, 6) : 2, o, .7); this.sound.at(p.pos).whoosh();
  },
  fly(p, aim = null) {
    if (p.stam < .3) {
      if (this.isUser(p) && this.clock > this.hintF) { this.hintF = this.clock + 6; this.hud.feed(`${p.name} hat keine Puste für den Sprungtritt.`); }
      return;
    }
    if (aim) p.yaw = Math.atan2(aim.x, aim.z); const o = this.target(p, 5.5, .8), T = .35;
    if (o) this.turnTo(p, o.pos.x + o.vel.x * T, o.pos.z + o.vel.z * T);
    const speed = Math.max(6.4, hyp(p.vel.x, p.vel.z)); p.do('flykick', { tgt: o, reach: 1.02, at: .34 }); this.lunge(p, speed, null, 0);
    p.stam = Math.max(0, p.stam - .3); this.sound.at(p.pos).whoosh();
  },
  stagger(p) { if (p.free) { p.do('stagger'); p.vel.multiplyScalar(.5); } },

  // ---------- laufende Aktion ----------
  action(p, dt) {
    const a = p.act; if (!a) return; const T = a.t;
    if (a.tk && !a.done.tk && T > .05 && T < .34) this.reachForBall(p, a, dt);
    if (a.fire && !a.done.fired && T >= a.fire) this.fire(p, a);
    if (a.tgt && a.tgt.up && T < a.at) this.closeIn(p, a, dt);
    if (a.near && a.near.length) this.slideIn(p, a, dt);
    if (p.act !== a) return; const w = SWEEP[a.name]; if (!w) return;
    if (T > w.from && T < w.to) { this.sweep(p, a, w.reach, w.r); if (a.name === 'slide') this.slideBall(p, a, w.reach); }
    if (a.name === 'slide') this.slideMarks(p, a); else if (a.name === 'flykick' && T >= w.to) this.crash(p);
  },
  /** der Schwung ist beim Ball: Pass, Schuss, Kopfball, Schubser */
  fire(p, a) {
    const b = this.ball; a.done.fired = 1; if (a.any) { a.fn(); return; }
    if (b.owner === p || !b.owner && flat(b.pos, p.pos) < 1.4 && b.pos.y < 1.4) { p.holding = false; a.fn(); }
  },
  /** der Fuß bleibt eine Drittelsekunde draußen und folgt dem Ball */
  reachForBall(p, a, dt) {
    const b = this.ball, q = b.owner, dx = b.pos.x - p.pos.x, dz = b.pos.z - p.pos.z, d = hyp(dx, dz) || 1;
    if (!q) {                                          // er spielt ihn weg, und der Fuß ist schon da
      if (a.tk > 0 && d < 1.15 && b.pos.y < .7 && b.last?.team !== p.team && this.state === 'play' && !(b.out > 0)) { this.winBall(p, a, .5); this.opp(p.team).recv = null; } return;
    }
    if (q.team === p.team || b.held || this.clock <= b.safe) return;
    const k = Math.min(1, dt * 10), s = Math.min(6.5, d * 5) / d; this.turnTo(p, b.pos.x, b.pos.z, Math.min(1, dt * 12));
    p.vel.x = lerp(p.vel.x, dx * s + q.vel.x * .55, k); p.vel.z = lerp(p.vel.z, dz * s + q.vel.z * .55, k); if (d >= 1.3) return;
    if (a.tk < 0) { a.done.tk = 1; this.sound.at(b.pos).touch(); return; }
    const user = this.isUser(p); this.winBall(p, a, user ? 1.3 : .8); q.team.recv = null; q.cool = user ? 1.2 : .8; if (rand() < .35) this.stagger(q);
  },
  winBall(p, a, safe) {
    const b = this.ball; a.done.tk = 1; p.queued = null; if (this.isUser(p)) this.wonAt = this.clock; b.owner = b.last = p; b.lastTeam = p.team; b.safe = this.clock + safe; b.shot = null; p.team.recv = null;
    this.sound.at(b.pos).kick(.15);
  },
  /** Abstand schließen, damit Knochen auf Knochen trifft */
  closeIn(p, a, dt) {
    const o = a.tgt, dx = o.pos.x - p.pos.x, dz = o.pos.z - p.pos.z, d = hyp(dx, dz) || 1; if (d >= 5) return;
    const e = clamp((d - a.reach) * clamp(dt / Math.max(dt, a.at - a.t), 0, 1), -.09, .16) / d; p.pos.x += dx * e; p.pos.z += dz * e;
    this.turnTo(p, o.pos.x, o.pos.z, Math.min(1, dt * 14));
  },
  /** trifft jeden einmal, der auf der Strecke vor dem Angreifer steht oder liegt */
  sweep(p, a, reach, r) {
    const type = a.name, lx = Math.sin(p.yaw) * reach, lz = Math.cos(p.yaw) * reach, ll = reach * reach, b = this.ball;
    for (const o of this.cast) {
      if (o === p || o.gone || o.state === 'out' || o.leave || o.v || a.hits & 1 << o.id || p.team.id > 1 && o.team.id > 1) continue;
      const mate = o.team === p.team; if (mate && o.state !== 'play') continue;
      const k = clamp(((o.pos.x - p.pos.x) * lx + (o.pos.z - p.pos.z) * lz) / ll, .3, 1);
      if (hyp(o.pos.x - p.pos.x - lx * k, o.pos.z - p.pos.z - lz * k) >= r) continue;
      a.hits |= 1 << o.id;
      if (mate && (type !== 'slide' || b.owner === o || this.isUser(o) || this.isUser(p) || rand() < .75)) continue; // Mitspieler trifft es selten und nur beim Grätschen
      if (type === 'slide' && o.state === 'play') (a.near ??= []).push({ o, t: a.t }); else this.hit(p, o, type);
    }
  },
  slideBall(p, a, reach) {
    const b = this.ball, s = Math.sin(p.yaw), c = Math.cos(p.yaw);
    if (a.done.ball || b.pos.y >= .7 || b.held || hyp(b.pos.x - p.pos.x - s * reach, b.pos.z - p.pos.z - c * reach) >= .75) return;
    a.done.ball = 1; const o = b.owner; if (o && o.team === p.team) return;
    b.kick(v.set(s * 8 + rnd(-2, 2), rnd(.5, 2), c * 8 + rnd(-2, 2)), null, p); b.free = .15; if (o) o.cool = .6; this.sound.at(b.pos).kick(.3);
  },
  slideMarks(p, a) {
    if (a.t > .3 && !a.done.scuff) {
      a.done.scuff = 1; const l = hyp(p.vel.x, p.vel.z) * .5;
      this.fx.scuff(p.pos.x + Math.sin(p.yaw) * l * .4, p.pos.z + Math.cos(p.yaw) * l * .4, p.yaw, l + 1);
      this.fx.mud(p.av, 'lthigh', 3); this.fx.mud(p.av, 'lshin', 2);
    }
    if (a.t > .9 && !a.done.any && !a.done.ball) a.rate = .62; // wer danebengrätscht, liegt länger
  },
  /** niemand landet nach einem Sprungtritt auf den Füßen */
  crash(p) {
    p.fall(v.copy(p.vel).setY(-2.2), .5); p.pooled = true; p.blendRate = 24; const u = p.rag.v; u[RAG.kneeL].y += .9; u[RAG.footL].y += .9;
    u[RAG.kneeR].y += .9; u[RAG.footR].y += .9;
  },
  /** er wird getroffen: die Grätsche schließt auf, und das Foul passiert, wenn der Stiefel wirklich ein Bein berührt */
  slideIn(p, a, dt) {
    const legs = p.capsules(), near = a.near; let kept = 0;
    for (let n = 0; n < near.length; n++) {
      const { o, t } = near[n]; if (!o.up) continue; const theirs = o.capsules(), wait = a.t - t; let gap = 9, side = 'L';
      for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
        const mine = legs[SHINS[i]], leg = theirs[SHINS[j]], e = segmentGap(mine.a, mine.b, leg.a, leg.b) - (i ? .02 : 0);
        if (e < gap) { gap = e; side = j ? 'R' : 'L'; touch.copy(onSecond); toLeg.copy(onSecond).sub(onFirst); }
      }
      if (gap < .15 || wait > .24) {
        this.hit(p, o, 'slide', side, touch); p.vel.multiplyScalar(o.team === p.team ? .8 : .55); continue;
      } // das Bein nimmt der Grätsche den Schwung
      const m = Math.min(.09, Math.max(0, gap - .1) * clamp(dt / Math.max(dt, .2 - wait), 0, 1)) / (hyp(toLeg.x, toLeg.z) || 1);
      p.pos.x += toLeg.x * m; p.pos.z += toLeg.z * m;
      near[kept++] = near[n];
    }
    near.length = kept;
  },

  // ---------- Treffer ----------
  /** p trifft o. type: slide, elbow, headbutt, flykick; side und where: getroffenes Bein und Stelle (Grätsche) */
  hit(p, o, type, side = '', where = null) {
    const s = Math.sin(p.yaw), c = Math.cos(p.yaw), rel = hyp(p.vel.x - o.vel.x, p.vel.z - o.vel.z), sev = this.severity(p, o, type, rel, s, c), user = p === this.active || o === this.active;
    const lesson = this.rookie != null && this.isUser(p) && o.team !== p.team; if (lesson) this.rookie = null;
    p.team.stats.fouls++; p.fouls++; if (p.act) p.act.done.any = 1; o.team.heat = Math.min(4, o.team.heat + sev); this.spillBall(o);
    const harm = this.harm(p, o); if (this.brawl) p.bh++; o.health -= sev * 31 / o.tough * (this.brawl ? .55 : 1) * harm; o.bleed = Math.min(1, o.bleed + sev * .5);
    if (type === 'slide') { side ||= rand() < .5 ? 'L' : 'R'; o.legs = Math.min(1, o.legs + sev * .3); } this.wound(p, o, type, sev, side, where, s, c);
    this.sound.at(o.pos).crunch(sev); this.sound.at(o.pos).scream(sev); this.sound.roar(clamp((sev - .45) * .5, 0, .35), .5 + sev * .6);
    this.cheer(sev * .8);
    const ko = o.health <= 0 || sev > 1.15 && rand() < .22 * harm; this.shake = Math.max(this.shake, user ? sev * .5 : sev * .2);
    this.knock(p, o, type, sev, rel, side, ko, s, c);
    if (ko && !o.koed) { o.koed = true; o.koSev = sev; p.team.stats.ko++; p.kos++; this.regroup(o.team); }
    this.sowGrudge(p, o); this.comment(p, o, type, user); if (lesson) this.onLearnt?.();
    if (this.cfg.slowmo && (this.slowCool <= 0 && sev > (user ? .85 : 1.05) || ko && user && this.slowCool < 8)) {
      this.slowCool = user ? 20 : 30; this.onBrutal?.(p, o, sev);
    }
    this.tr.onHit(p, o, type, sev, ko);
  },
  /**
   * Wie sehr ein Treffer an die Gesundheit geht. Lange Spiele dürfen nicht an Verletzten enden, bevor der Fußball entscheidet:
   * was die KI austeilt, verteilt sich auf die Halbzeitlänge und wird milder, je weniger Leute noch stehen. Der Benutzer trifft immer voll.
   */
  harm(p, o) {
    if (this.isUser(p) || o.team.id > 1) return 1;
    return clamp((150 / this.cfg.half) ** .9, .5, 1.3) * clamp((this.count(o.team) - 4) / 6.5, .25, 1) * (o.team.id || this.bot ? 1 : 1 - .25 * this.cfg.diff);
  },
  severity(p, o, type, rel, s, c) {
    const behind = o.vel.x * s + o.vel.z * c > 2 || Math.cos(o.yaw - p.yaw) > .5, sev = BASE[type] + rel / 22 + (behind ? .1 : 0) + rnd(-.1, .22);
    return clamp(o.state === 'rag' ? sev * .7 : sev, .15, 1.3);
  },
  /** der Ball läuft weiter, er ist kein Geschenk für den Foulenden */
  spillBall(o) {
    const b = this.ball; if (b.owner !== o) return; b.owner = null; if (b.held) { b.held = false; o.holding = false; }
    b.vel.set(o.vel.x * .9 + rnd(-3, 3), rnd(.5, 2), o.vel.z * .9 + rnd(-3, 3)); b.free = 0;
  },
  /** Blut an der richtigen Stelle; Orte in cm im Bindungsraum */
  wound(p, o, type, sev, side, where, s, c) {
    const { fx } = this; dir.set(s, .35, c);
    if (type === 'slide') {
      const left = side === 'L', shin = left ? 'lshin' : 'rshin';
      if (where) at.copy(where); else { o.bonePos(side + '_Calf', at); at.y = Math.max(.15, at.y - .15); }
      fx.paint(o.av, shin, 80 + sev * 90, 2 + sev * 3, [left ? 11.5 : -11.5, 30, 6]); fx.paint(o.av, shin, 60, 1 + sev * 2);
      if (sev > .6) fx.paint(o.av, left ? 'lthigh' : 'rthigh', 60 + sev * 40, 1 + sev);
      fx.burst(at, dir, 14 + sev * 60, 3 + sev * 3); fx.paint(p.av, 'rshin', 90, 2); return;
    }
    o.bonePos('Head', at); at.x -= s * .1; at.y += .02; at.z -= c * .1; const cheek = rand() < .5 ? -4 : 4;
    fx.paint(o.av, 'face', 110 + sev * 130, 2 + sev * 2, rand() < .55 ? [0, 164, 13] : [cheek, 171, 9]);
    fx.paint(o.av, 'torso', 50 + sev * 70, 2 + sev * 4, [rnd(-6, 6), 141, 12]);
    if (type === 'flykick') fx.paint(o.av, 'torso', 130, 2, [rnd(-5, 5), 130, 13]);
    fx.burst(at, dir, 26 + sev * 90, 3.5 + sev * 3); fx.paint(p.av, type === 'elbow' ? 'rarm' : type === 'headbutt' ? 'face' : 'rshin', 90, 2);
  },
  /** taumeln oder fallen */
  knock(p, o, type, sev, rel, side, ko, s, c) {
    const low = type === 'slide', j = low ? -1.5 : 3 + sev * 3; o.jolt(s * j, c * j); if (!low) p.jolt(-s * 1.5, -c * 1.5);
    if (!ko && sev < .42 && low && rand() < .4 && o.state === 'play') { this.stagger(o); return; }
    this.hitstop = Math.max(this.hitstop, .03 + sev * .04); const lie = 1 + sev * 1.7; if (o.state !== 'rag') o.fall(o.vel, lie);
    o.downT = Math.max(o.downT, lie);
    const k = 2 + rel * .42 + sev * 1.6;
    if (low) this.sweepLegs(o.rag, side, k, sev, s, c); else this.strikeHead(o.rag, type === 'flykick', k, sev, s, c);
    o.pooled = false; o.rag.dead = !!o.koed || ko; p.look = o; p.lookT = rnd(1.6, 2.6);
  },
  sweepLegs(rag, side, k, sev, s, c) {
    const u = rag.v, [foot, knee, foot2, knee2] = side === 'L' ? LEFT_FIRST : RIGHT_FIRST, g = rnd(.3, .6), twist = rnd(-2, 2); rag.guard = foot;
    push(u[foot], s * k * 1.35, 1.7 + sev * 2.6, c * k * 1.35); push(u[knee], s * k * .8, 1.2 + sev, c * k * .8);
    push(u[foot2], s * k * g, 1 + sev * g, c * k * g); push(u[knee2], s * k * g * .6, .6 + sev * .5, c * k * g * .6);
    push(u[RAG.neck], -s * 1.2, .8 + sev, -c * 1.2); push(u[RAG.hip], 0, 1.2 + sev * 1.5, 0); push(u[RAG.head], -s * 1.5, .5, -c * 1.5);
    push(u[RAG.armL], c * twist, 0, -s * twist); push(u[RAG.armR], -c * twist, 0, s * twist);
  },
  strikeHead(rag, flying, k, sev, s, c) {
    const u = rag.v, head = k * .8 * (flying ? .75 : 1), chest = k * (flying ? 1 : .55), hip = k * (flying ? .9 : .25), twist = rnd(1, 3) * (rand() < .5 ? -1 : 1);
    rag.guard = RAG.head; rag.knee[0] = rnd(.12, .22); rag.knee[1] = rnd(.12, .22);
    push(u[RAG.head], s * head, .3 + sev * .3, c * head); push(u[RAG.hip], s * hip, .6, c * hip);
    push(u[RAG.neck], s * chest, .2 + sev * .4, c * chest);
    push(u[RAG.armL], s * chest + c * twist, .2 + sev * .4, c * chest - s * twist);
    push(u[RAG.armR], s * chest - c * twist, .2 + sev * .4, c * chest + s * twist);
  },
  /** wer getroffen wurde, merkt es sich, manchmal auch ein Freund */
  sowGrudge(p, o) {
    if (o.koed || o.team === p.team || p.team.id > 1 || rand() >= (o.team.id && !this.bot ? .8 : .55)) return; o.grudge = p; o.grudgeT = 16;
    const pal = this.near(o, o.team, 14); if (pal && rand() < .12 * pal.anger * this.cfg.aggr * 1.5) { pal.grudge = p; pal.grudgeT = 7; }
  },
  comment(p, o, type, user) {
    this.hud.feed(pick(LINES[type]).replace('{a}', p.name).replace('{v}', o.name)); if (!o.koed || o.koSaid) return;
    o.koSaid = true; this.hud.feed(pick(LINES.ko).replace('{v}', o.name), 1); this.sound.ooh();
    if (user) this.hud.big(pick(['K.O.!', 'BEINBRUCH!', 'AUS DIE MAUS!', 'KRANKENHAUS!']), `${p.name} erledigt ${o.name}`, 2.2);
  },

  // ---------- am Boden ----------
  downed(p, dt) {
    if (p.state !== 'rag') { this.drip(p, dt); return; } const r = p.rag; p.downT -= dt;
    if (!p.pooled && r.still > .25 && p.bleed > .3) {
      p.pooled = true; const q = r.p[p.legs > .45 && rand() < .6 ? RAG.footL : RAG.head];
      this.fx.pool(q.x, q.z, (.35 + p.bleed * .5) * (p.koed ? 1.7 : 1));
    }
    if (p.koed) { if (r.still > .6 || p.downT < -3) { p.state = 'out'; p.out = true; if (p.gk) this.keeperFor(p.team); } } else if (p.downT <= 0 && r.still > .15 || p.downT < -3) p.getUp();
  },
  /** wer verwundet weiterspielt, tropft */
  drip(p, dt) {
    if (p.up && p.bleed > .25 && p.health < 65 && rand() < dt * p.bleed * 1.6) {
      p.bonePos(p.legs > .3 ? 'R_Calf' : 'Head', at); this.fx.burst(at, down, 2, .3);
    }
    p.bleed = Math.max(0, p.bleed - dt * .012);
  },
  /** wer nahe bei einem Fallenden steht oder liegt, ist seiner Stoffpuppe im Weg; und der Ball rollt an Körpern ab */
  bodies() {
    const l = this.cast;
    for (let i = 0; i < l.length; i++) {
      const o = l[i]; if (o.state !== 'rag' || o.gone) continue; const { obs, still } = o.rag; obs.length = 0; if (still > 1.2) continue;
      for (let j = 0; j < l.length; j++) {
        const p = l[j]; if (p === o || p.gone) continue; const dx = p.pos.x - o.pos.x, dz = p.pos.z - o.pos.z; if (dx * dx + dz * dz >= 3.6) continue;
        const caps = p.capsules(); for (let k = 0; k < caps.length; k++) obs.push(caps[k]);
      }
    }
    const b = this.ball; if (b.held || b.pos.y > .7) return;
    for (let i = 0; i < l.length; i++) {
      const o = l[i]; if (o.state !== 'play' && !o.gone && flat(o.pos, b.pos) < 1.3) this.ballOffBody(o.capsules());
    }
  },
  ballOffBody(caps) {
    const b = this.ball, B = b.pos;
    for (let i = 0; i < caps.length; i++) {
      const c = caps[i]; segmentGap(B, B, c.a, c.b); out.copy(B).sub(onSecond); const r = b.r + c.r, d = out.length();
      if (d >= r || d < 1e-4) continue;
      out.divideScalar(d); if (out.y < .5) out.setY(0).normalize(); B.addScaledVector(out, Math.min(r - d, .05)); const n = b.vel.dot(out);
      if (n < 0) b.vel.addScaledVector(out, -n * 1.35);
    }
  },

  // ---------- niemand läuft durch niemanden ----------
  separate(dt) {
    const l = this.cast;
    for (let i = 0; i < l.length; i++) {
      const o = l[i]; if (o.gone || o.state === 'play' || o.rag.t < .5) continue;
      for (let j = 0; j < l.length; j++) if (l[j].up && !l[j].v) this.aroundBody(l[j], o, dt);
    }
    for (let i = 0; i < l.length; i++) {
      const a = l[i]; if (a.up && !a.v) for (let j = i + 1; j < l.length; j++) if (l[j].up && !l[j].v) this.shoulder(a, l[j]);
    }
  },
  /** um den Liegenden herum oder über ihn drüber */
  aroundBody(p, o, dt) {
    const a = p.act; if (a && (a.name === 'slide' || a.name === 'flykick' || a.getup)) return;
    const g = o.rag.p[RAG.hip], h = o.rag.p[RAG.neck], lx = h.x - g.x, lz = h.z - g.z, k = clamp(((p.pos.x - g.x) * lx + (p.pos.z - g.z) * lz) / (lx * lx + lz * lz || 1), -.9, 1.35);
    const dx = p.pos.x - g.x - lx * k, dz = p.pos.z - g.z - lz * k, d = hyp(dx, dz); if (d > BODY_GAP || d < 1e-3) return;
    const m = (BODY_GAP - d) * Math.min(1, dt * 14) / d; p.pos.x += dx * m; p.pos.z += dz * m;
    if (hyp(p.vel.x, p.vel.z) <= 4.5 || p.trip === o) return;
    p.trip = o; if (!p.free || rand() >= .1) { p.jolt(p.vel.x * .3, p.vel.z * .3); return; }
    this.dropBall(p); p.fall(v.copy(p.vel).multiplyScalar(.8).setY(.9), .7); p.pooled = true; this.sound.at(p.pos).thud(4);
    this.hud.feed(`${p.name} stolpert über ${o.name}.`);
  },
  dropBall(p) { const b = this.ball; if (b.owner !== p) return; b.owner = null; b.held = false; p.holding = false; b.vel.copy(p.vel); },
  /** Schulter an Schulter: beide spüren es */
  shoulder(a, b) {
    const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d2 = dx * dx + dz * dz;
    if (d2 > SHOULDER_GAP * SHOULDER_GAP || d2 < 1e-6 || a.act?.name === 'slide' || b.act?.name === 'slide') return;
    const d = Math.sqrt(d2), nx = dx / d, nz = dz / d, m = (SHOULDER_GAP - d) * .5, foes = a.team !== b.team, closing = (a.vel.x - b.vel.x) * nx + (a.vel.z - b.vel.z) * nz;
    if (closing > .4 && foes && !a.act && !b.act) {
      const k = closing * .22, j = Math.min(2.6, closing * .5); a.vel.x -= nx * k; a.vel.z -= nz * k; b.vel.x += nx * k; b.vel.z += nz * k;
      a.jolt(-nx * j, -nz * j); b.jolt(nx * j, nz * j);
      if (closing > 2.2 && this.shoveT < this.clock) { this.shoveT = this.clock + .25; this.sound.at(a.pos).thud(1.5 + closing * .35); }
    }
    a.pos.x -= nx * m; a.pos.z -= nz * m; b.pos.x += nx * m; b.pos.z += nz * m;
    if (foes && this.state === 'play') this.collision(a, b, nx, nz);
  },
  /** mit vollem Tempo ineinander: der Langsamere taumelt oder fällt */
  collision(a, b, nx, nz) {
    const closing = (a.vel.x - b.vel.x) * nx + (a.vel.z - b.vel.z) * nz; if (closing <= 6.8) return;
    const w = a.vel.lengthSq() > b.vel.lengthSq() ? b : a, sign = w === b ? 3 : -3; if (!w.free || rand() >= .5) return; this.sound.at(w.pos).thud(5);
    const falls = closing > 9.5 && rand() < .5;
    if (falls) { w.fall(away.set(nx * sign, .8, nz * sign).add(w.vel), .8); w.pooled = true; } else this.stagger(w);
    this.dropBall(w);
  },

  // ---------- nasser Platz ----------
  /** Stollen wühlen ihn auf; wer rutscht oder fällt, nimmt ihn auf dem Trikot mit nach Hause */
  mire(dt) {
    for (const p of this.all) {
      if (p.gone || p.state === 'out') continue;
      if (p.state === 'rag') this.mireLying(p, dt); else if (p.act?.name === 'slide') this.mireSliding(p, dt); else this.mireRunning(p);
    }
  },
  mireLying(p, dt) {
    const { p: q, v: u, faceUp } = p.rag, neck = q[RAG.neck], hip = q[RAG.hip], speed = u[RAG.hip].length(); if (neck.y >= .34 || hip.y >= .3) return;
    const side = faceUp ? 1 : 2, m = mudAt(hip.x, hip.z), mud = p.av.mud;
    if (!p.splat) {
      p.splat = true; smear(mud, side, .3 + m * .2); smear(mud, 0, .12); soak(hip.x, hip.z, .5, 1, .3); this.sound.at(p.pos).splash(.6);
      this.fx.dirt(point.set(neck.x, .08, neck.z), v.set(u[RAG.neck].x * .2, .8, u[RAG.neck].z * .2), 44, 3, .25 + m);
    }
    if (speed > .8) { smear(mud, side, speed * dt * (.06 + .08 * m)); soak(hip.x, hip.z, .3, 1, dt * speed * .3); }
  },
  mireSliding(p, dt) {
    const { t, done } = p.act, speed = hyp(p.vel.x, p.vel.z), { x, z } = p.pos; if (t <= .16 || t >= 1 || speed <= 1) return;
    const m = mudAt(x, z), k = dt * speed, s = Math.sin(p.yaw), c = Math.cos(p.yaw); smear(p.av.mud, 0, k * (.08 + .08 * m));
    smear(p.av.mud, 1, k * (.065 + .06 * m)); soak(x, z, .24, 1, k * 1.1);
    this.fx.dirt(point.set(x + s * .55, .05, z + c * .55), v.set(s * .7, .7, c * .7), Math.ceil(k * 70), 2 + speed * .36, .3 + m);
    if (!done.wet) { done.wet = 1; this.sound.at(p.pos).splash(1); }
  },
  mireRunning(p) {
    const speed = hyp(p.vel.x, p.vel.z), foot = p.phase * 2 | 0, mud = p.av.mud, { x, z } = p.pos; if (foot === p.ff || speed < 2.4) return;
    p.ff = foot; p.splat = false;
    const m = mudAt(x, z), side = foot ? .09 : -.09; soak(x + Math.cos(p.yaw) * side, z - Math.sin(p.yaw) * side, .17, 1, .02 + speed * .006);
    mud[0] = Math.max(mud[0], Math.min(.8, mud[0] + .0009 + m * .005 * (speed / 7)));
    if (speed <= 4.5) return; mud[1] = Math.max(mud[1], Math.min(.45, mud[1] + m * .0012));
    this.fx.dirt(point.set(x, .04, z), v.set(-p.vel.x / speed * .5, .7, -p.vel.z / speed * .5), 2 + (speed > 6.5 ? 2 : 0), 1.7, .25 + m);
  },
};
function push(u, x, y, z) { u.x += x; u.y += y; u.z += z; }
