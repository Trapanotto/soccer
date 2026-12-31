// Das Publikum: Becher, Flaschen, Klopapier und Bengalos, dazu Fans auf dem Platz und Ordner, die sie holen.
import { V3, F, clamp, rnd, rand, pick } from '../core/math.js';
import { hyp, flat, sideOf } from './common.js';

const EACH = 30, KINDS = ['cup', 'bottle', 'roll', 'flare', 'bill'];
const LIES = { cup: .036, bottle: .036, roll: .06, flare: .018, bill: .006 };  // Höhe des liegenden Gegenstands
const LINES = {
  bottle: ['Eine Flasche trifft {v} am Kopf!', '{v} fängt eine Flasche. Mit der Stirn.'], cup: ['Bierdusche für {v}!', '{v} bekommt ein Bier spendiert, von oben.'],
  roll: ['Klopapier für {v}. Netter Hinweis.'], flare: ['Ein Bengalo brennt {v} das Trikot an!'],
};
const FLYING = 1, LYING = 2, SPARK = 0xff5a3a, FLARE_BURNS = 16;
const VAULT = .62;                                     // Sekunden für den Sprung über die Bande
const at = new V3(), v = new V3(), start = new V3(), lift = new V3(0, 1, 0);

export const stands = {
  // ---------- Geworfenes ----------
  /** items: reine Daten für die Grafik. on: 0 weg, 1 fliegt, 2 liegt; a und b sind Drehwinkel, die Lage bestimmt gfx/props.js */
  initItems() {
    this.items = []; this.nextItem = {};
    for (const kind of KINDS) {
      this.nextItem[kind] = 0;
      for (let i = 0; i < EACH; i++) this.items.push({ kind, on: 0, x: 0, y: 0, z: 0, a: 0, b: 0, vx: 0, vy: 0, vz: 0, w: 0, t: 0, spark: 0, hit: false, spilt: false });
    }
  },
  toss(kind, pos, vel) {
    const i = this.nextItem[kind]; this.nextItem[kind] = (i + 1) % EACH; const p = this.items[KINDS.indexOf(kind) * EACH + i];
    p.on = FLYING; p.x = pos.x; p.y = pos.y; p.z = pos.z; p.vx = vel.x; p.vy = vel.y; p.vz = vel.z; p.a = rnd(6.28); p.b = rnd(6.28);
    p.w = rnd(4, 11); p.t = p.spark = 0; p.hit = p.spilt = false;
  },
  throwing(dt) {
    if (this.m.state === 'goal') return;
    for (let i = 0; i < 2; i++) if (this.mad[i] >= .8 && (this.throwT[i] -= dt) <= 0) {
      this.throwT[i] = rnd(2, 5.5) / Math.min(1.8, this.mad[i]); const q = this.victim(i); if (q) this.throwAt(q, i);
    }
  },
  /** der Übeltäter, manchmal der gekaufte Schiri, sonst wer den Ball hat */
  victim(i) {
    if (this.law && this.side === 1 - i && rand() < .5) return this.ref; const q = this.prey[i]; if (q && q.up) return q;
    const o = this.m.ball.owner; return o && o.team.id !== i ? o : null;
  },
  throwAt(q, i) {
    const { x, z } = q.pos, end = i ? 1 : -1;          // aus dem eigenen Block: Längsseite oder Kurve, was näher liegt
    const sx = clamp(x + rnd(-9, 9), i ? 10 : -48, i ? 48 : 4), sz = sideOf(z) * (F.bz + rnd(5, 10)), cx = end * (F.bx + rnd(5, 9)), cz = clamp(z + rnd(-8, 8), -30, 30);
    if (hyp(sx - x, sz - z) <= hyp(cx - x, cz - z)) start.set(sx, rnd(3, 5.5), sz); else start.set(cx, rnd(3, 5.5), cz);
    const d = hyp(start.x - x, start.z - z); if (d > 46) return; const t = .75 + d * .033, e = .35 + d * .035, r = rand(); this.log.thrown++;
    v.set((x + q.vel.x * t + rnd(-e, e) - start.x) / t, (1.3 - start.y + 4.905 * t * t) / t, (z + q.vel.z * t + rnd(-e, e) - start.z) / t);
    this.toss(r < .4 ? 'cup' : r < .68 ? 'bottle' : r < .9 ? 'roll' : 'flare', start, v);
  },
  fly(dt) {
    const { fx } = this.m;
    for (let i = 0; i < this.items.length; i++) {
      const p = this.items[i]; if (!p.on) continue; p.t += dt;
      if (p.on === FLYING) { this.flying(p, dt, fx); continue; }
      if (p.kind !== 'flare' || p.t >= FLARE_BURNS) { if (p.kind === 'flare') p.on = 0; continue; }
      if ((p.spark -= dt) < 0) { p.spark = .09; fx.spray(at.set(p.x, .1, p.z), v.set(0, .5, 0), 3, SPARK, .6); }
    }
  },
  flying(p, dt, fx) {
    const paper = p.kind === 'bill'; p.vy -= 9.81 * dt;
    if (paper) { const e = Math.exp(-3.2 * dt); p.vx = p.vx * e + Math.sin(p.t * 9 + p.a) * 4 * dt; p.vy *= e; p.vz *= e; }
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.a += p.w * dt;
    if (p.kind === 'flare') fx.spray(at.set(p.x, p.y, p.z), v.set(0, .2, 0), 1, SPARK, .4);
    if (!paper && !p.hit && p.y < 1.95) this.seekHead(p);
    const floor = LIES[p.kind]; if (p.y >= floor) return; p.y = floor;
    if (p.kind === 'cup' && !p.spilt) { p.spilt = true; fx.dirt(at.set(p.x, .05, p.z), lift, 8, 1.4, 0); }
    if (paper || p.vy > -1.2) { p.on = LYING; p.b = rnd(6.28); } else { p.vy *= -.35; p.vx *= .55; p.vz *= .55; p.w *= .6; }
  },
  seekHead(p) {
    const { cast } = this.m;
    for (let i = 0; i < cast.length; i++) {
      const q = cast[i]; if (!q.up || q.v) continue; const dx = q.pos.x - p.x, dz = q.pos.z - p.z; if (dx * dx + dz * dz >= .14) continue;
      p.hit = true; p.vx *= -.2; p.vz *= -.2; p.vy = 1; this.struck(q, p); return;
    }
  },
  struck(q, p) {
    const m = this.m, { fx } = m, k = p.kind, l = hyp(p.vx, p.vz) || 1, x = -p.vx / l, z = -p.vz / l; this.log.met++; q.jolt(x * 3, z * 3);
    m.sound.at(q.pos).thud(3); q.bonePos('Head', at);
    if (k === 'bottle') {
      q.health = Math.max(4, q.health - 9); q.bleed = Math.min(1, q.bleed + .3); fx.burst(at, v.set(x, .4, z), 16, 2.4);
      fx.paint(q.av, 'face', 120, 2, [rnd(-4, 4), 171, 9]); m.sound.at(q.pos).crunch(.3); m.stagger(q);
    } else if (k === 'cup') { p.spilt = true; fx.dirt(at, v.set(x, .5, z), 26, 2.4, 0); if (rand() < .35) m.stagger(q);
    } else if (k === 'flare') { q.health = Math.max(4, q.health - 6); m.stagger(q); }
    if (q === m.active || k !== 'roll' && rand() < .5) m.hud.feed(pick(LINES[k]).replace('{v}', q.name), q === m.active);
    if (k !== 'roll') m.sound.ooh();
  },

  // ---------- Platzsturm ----------
  /** Sprung über die Bande auf der Seite von z; out: hinaus statt hinein */
  vault(p, x, z, out = false) {
    const s = sideOf(z), outside = s * (F.bz + 1.3), inside = s * (F.bz - 1);
    if (!out) { p.fullReset(); p.koed = p.koSaid = false; p.pos.set(x, 0, outside); p.job = 'in'; }
    p.v = { t: 0, x, z: out ? inside : outside, Z: out ? outside : inside, out };
  },
  vaulting(p, dt) {
    const j = p.v; j.t += dt / VAULT; const k = Math.min(1, j.t), way = j.Z - j.z; p.pos.set(j.x, Math.sin(Math.PI * k) * 1.08, j.z + way * k);
    p.vel.set(0, 0, way / VAULT); p.yaw = way > 0 ? 0 : Math.PI;
    if (k >= 1) { p.pos.y = 0; p.v = null; if (j.out) this.hide(p); }
  },
  invasion(dt) {
    const m = this.m, I = this.inv; if (!I) { this.maybeInvade(); return; } I.t += dt;
    if (!I.q || !I.q.up) I.q = m.nearest(m.teams[1 - I.i], I.men[0].pos);
    for (const p of I.men) if (!p.gone && !p.v && p.up && !p.act) this.invader(p, I);
    if (I.t > 3.5 && !I.guarded) {
      I.guarded = true; this.guards.forEach((g, i) => this.vault(g, clamp(I.x + (i ? 9 : -9), -50, 50), I.z));
      m.hud.feed('Die Ordner sind auch schon wach.');
    }
    if (I.guarded) for (const g of this.guards) if (!g.gone && !g.v && g.up && !g.act) this.steward(g, I);
    if (I.t > 6 && this.cleared(I.men) && this.cleared(this.guards)) { this.inv = null; this.invC = m.clock + 60; }
  },
  cleared(men) { for (const p of men) if (!p.gone && !p.koed) return false; return true; },
  maybeInvade() {
    const m = this.m; if (this.invs >= 1 || m.clock <= this.invC || m.state !== 'play' || m.time >= m.cfg.half - 10) return;
    for (let i = 0; i < 2; i++) if (this.mad[i] > 1.9 && this.prey[i] && this.prey[i].up) { this.start(i); return; }
  },
  start(i) {
    const m = this.m, q = this.prey[i], n = this.mad[i] > 2.6 || rand() < .4 ? 2 : 1, z = sideOf(q.pos.z), x = clamp(q.pos.x + rnd(-6, 6), i ? 6 : -50, i ? 50 : 10), men = this.fans.filter(f => f.side === i).slice(0, n);
    men.forEach((f, k) => { this.vault(f, clamp(x + k * 2.2, -51, 51), z); f.health = 48; f.fast = .95; });
    this.inv = { i, t: 0, men, q, x, z, guarded: false }; this.invs++; this.log.inv++; this.mad[i] *= .45;
    m.hud.big('PLATZSTURM!', `${n > 1 ? 'Zwei Fans wollen' : 'Ein Fan will'} zu ${q.name}`, 2.4); m.sound.roar(.9, 4); m.stage.excite = 1.4;
  },
  invader(p, I) {
    const m = this.m, q = I.q; if (p.job === 'held') { this.dragged(p, p.by); return; } p.face = undefined; p.strafe = false;
    if (I.t > 15 || !q) { p.job = 'flee'; p.wing = 0; this.leavePitch(p, true, 1); return; }
    const d = flat(p.pos, q.pos); m.go(p, q.pos.x + q.vel.x * .3, q.pos.z + q.vel.z * .3, true); p.wing = d > 9; if (d >= 1.7 || p.cool > 0) return;
    m.strike(p); p.cool = rnd(1.4, 2.4); if (!q.grudge && !m.isUser(q)) { q.grudge = p; q.grudgeT = 5; }
  },
  /** im Polizeigriff neben dem Ordner her */
  dragged(p, g) {
    if (!g || !g.up) { p.job = 'in'; return; } p.face = g.yaw;
    p.want.set(g.vel.x + (g.pos.x - p.pos.x - Math.cos(g.yaw) * .55) * 3, 0, g.vel.z + (g.pos.z - p.pos.z + Math.sin(g.yaw) * .55) * 3);
  },
  /** zur nächsten Bande und darüber */
  leavePitch(p, sprint, slow) {
    const s = sideOf(p.pos.z); if (Math.abs(p.pos.z) > 35) this.vault(p, p.pos.x, p.pos.z, true); else this.m.go(p, p.pos.x, s * 36, sprint, slow);
  },
  steward(g, I) {
    const m = this.m; g.face = undefined; g.strafe = false; let f = g.ward; if (f && (f.job !== 'held' || !f.up)) f = g.ward = null;
    if (f) {
      if (Math.abs(g.pos.z) <= 34.8) { this.leavePitch(g, false, .8); return; }
      this.vault(g, g.pos.x, g.pos.z, true); this.vault(f, f.pos.x, g.pos.z, true); g.ward = null; return;
    }
    f = this.nextWard(g, I.men); if (!f) { if (this.busy(I.men)) g.want.set(0, 0, 0); else this.leavePitch(g, false, 1); return; }
    m.go(g, f.pos.x + f.vel.x * .2, f.pos.z + f.vel.z * .2, true); if (flat(g.pos, f.pos) >= 1.05) return;
    f.job = 'held'; f.act = null; f.by = g; f.wing = 0; g.ward = f; m.hud.feed(`${g.name} führt ${f.name} ab. Stadionverbot bis Dienstag.`);
  },
  nextWard(g, men) {
    let best = null, least = 1e9;
    for (const p of men) if (p.up && !p.v && p.job !== 'held') { const d = flat(p.pos, g.pos); if (d < least) { least = d; best = p; } } return best;
  },
  /** gibt es noch einen, auf den man warten muss? */
  busy(men) { for (const p of men) if (p.v || !p.gone && p.job === 'held' || p.state === 'rag' && !p.koed) return true; return false; },
};
