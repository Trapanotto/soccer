import * as THREE from 'three';
import { F, clamp, lerp, rnd, pick, smooth, angDiff } from './util.js';
import { Player } from './player.js';
import { makeAvatar, A, scar, bandage } from './assets.js';
import { CLUBS, BENCH } from './league.js';
import { Trouble } from './trouble.js';
import { WX } from './weather.js';
import { soak, mudAt } from './blood.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), t1 = V(), t2 = V(), t3 = V();
// closest points of two segments; returns the distance, leaves the points in sA and sB
const sA = V(), sB = V(), u1 = V(), u2 = V(), u3 = V();
function segs(p1, q1, p2, q2) {
  u1.copy(q1).sub(p1); u2.copy(q2).sub(p2); u3.copy(p1).sub(p2); const a = u1.lengthSq() || 1e-9, e = u2.lengthSq() || 1e-9, f = u2.dot(u3), c = u1.dot(u3), b = u1.dot(u2), n = a * e - b * b;
  let s = n > 1e-9 ? clamp((b * f - c * e) / n, 0, 1) : 0, t = (b * s + f) / e; if (t < 0) { t = 0; s = clamp(-c / a, 0, 1); } else if (t > 1) { t = 1; s = clamp((b - c) / a, 0, 1); }
  sA.copy(p1).addScaledVector(u1, s); sB.copy(p2).addScaledVector(u2, t); return sA.distanceTo(sB);
}
export const KITS = {
  home: { id: 'h', shirt: '#dcdcd6', alt: '#15161a', trim: '#b3122a', shorts: '#17181c', socks: '#dcdcd6', ink: '#15161a', shortInk: '#ffffff', pattern: 'pin' },
  gkH: { long: true, glove: '#f4f4f0', glove2: '#15161a', id: 'gh', shirt: '#2fbf5b', alt: '#0e3d20', trim: '#0e3d20', shorts: '#0e3d20', socks: '#2fbf5b', ink: '#07210f', shortInk: '#ffffff', pattern: '' },
};
const FORM = [[-.97, 0], [-.56, -.72], [-.68, -.25], [-.68, .25], [-.56, .72], [-.22, -.42], [-.34, 0], [-.22, .42], [.24, -.7], [.32, 0], [.24, .7]]; const SLOTS = [2, 3, 6, 9, 1, 4, 5, 7, 8, 10];
export const SQUAD = [
  ['Eisenmann', 'Knüppel', 'Hammer', 'Brecher', 'Sense', 'Wutke', 'Stahl', 'Kracher', 'Blitz', 'Reißer', 'Zorn'],
];
// boots, hair, beard (1 stubble, 2 full), tattooed arm (1 left, 2 right), tape
const LOOKS = [{ boots: 3 }, { boots: 6, beard: 2, tattoo: 1 }, { boots: 3, hair: 'black', beard: 1 }, { boots: 2, tattoo: 2, tape: 1 }, { boots: 1, beard: 1 }, { boots: 4, hair: 'blond' }, { boots: 0, beard: 2, tape: 2 }, { boots: 2, captain: 1, tattoo: 1 }, { boots: 5, hair: 'red' }, { boots: 0, tattoo: 2 }, { boots: 1, hair: 'black', beard: 1 },
  { boots: 0 }, { boots: 3, tattoo: 2, beard: 1 }, { boots: 2, hair: 'blond', beard: 2 }, { boots: 6, tape: 2 }, { boots: 4, hair: 'black' }, { boots: 5, beard: 2, tattoo: 1 }, { boots: 1, captain: 1 }, { boots: 0, hair: 'red', beard: 1 }, { boots: 2, tattoo: 1, tape: 1 }, { boots: 3, beard: 1 }, { boots: 4, hair: 'blond', tattoo: 2 }];
const NUMS = [1, 2, 4, 5, 3, 8, 6, 10, 7, 9, 11];
const FOEBENCH = ['Ersatz-Ede', 'Notnagel', 'Lückenbüßer', 'Aushilfe', 'Leihgabe', 'Probespieler', 'Reservist', 'Vertretung', 'Joker', 'Bankdrücker', 'Zaunkönig'];
const LINES = {
  slide: ['{a} senst {v} von den Beinen!', 'Blutgrätsche von {a} gegen {v}!', '{a} mäht {v} einfach um!', 'Ball? Welcher Ball? {a} trifft nur {v}.'],
  elbow: ['Ellbogen von {a}, mitten ins Gesicht von {v}!', '{a} verteilt Zahnarzttermine. {v} hat einen.', 'Da fliegt Blut: {a} trifft {v} an der Nase.'],
  headbutt: ['Kopfstoß! {a} streckt {v} nieder!', '{a} köpft. Leider {v} statt den Ball.'],
  flykick: ['Kung-Fu-Tritt von {a} gegen {v}!', '{a} springt {v} mit gestrecktem Bein an!'],
  ko: ['{v} bleibt liegen. Für ihn ist Schluss.', '{v} steht heute nicht mehr auf.', 'Feierabend für {v}!'],
};

export class Match {
  constructor(ctx, cfg, club = CLUBS[2], sea = {}) { // sea: what the season knows about the squad (injured, scarred, retired), the envelopes and old scores
    const out = sea.out || [], names = sea.names || SQUAD[0], foe = sea.foe || []; Object.assign(this, ctx); this.cfg = cfg; this.club = club; this.clock = 0; this.all = []; this.time = 0; this.half = 1; this.state = 'wait'; this.stT = 0; this.active = null; this.switchCool = 0; this.slowCool = 0; this.poss = [1, 1];
    this.teams = [0, 1].map(i => ({ id: i, dir: i ? -1 : 1, name: i ? club.name : 'SV Eisenbein', short: i ? club.short : 'SVE', color: i ? club.color : '#ffffff', score: 0, players: [], recv: null, stats: { shots: 0, fouls: 0, ko: 0 } }));
    for (const t of this.teams) FORM.forEach((f, i) => {
      const sub = !t.id && out.includes(i), heir = !t.id && !sub && names[i] !== SQUAD[0][i], res = t.id && foe.includes(i), look = t.id ? (club.id * 5 + i) % 11 + 11 : sub ? (i * 7 + 3) % 22 : i, seed = t.id ? 11 + i + club.id * 3 : sub ? i + 5 : i, info = { idx: i, gk: i === 0, name: t.id ? res ? FOEBENCH[i] : club.squad[i] : sub ? BENCH[i] : names[i], num: sub || res ? 12 + i : heir ? 23 + i : NUMS[i], base: f, pace: [.9, 1.02, .95, .94, 1.03, 1, .97, 1.01, 1.08, 1.05, 1.07][i], skill: [.7, .72, .68, .7, .72, .8, .78, .88, .86, .9, .84][i], tough: rnd(.8, 1.2) * (sub ? .9 : t.id ? cfg.tough ?? 1 : 1), anger: rnd(.6, 1.4) };
      const av = makeAvatar({ body: seed % 2 ? 'm300' : 'm301', head: A.heads[(seed * 2 + (seed / 3 | 0)) % 3], tone: [0, 1, 0, 2, 4, 3, 0, 1, 2, 0, 4][(i * 3 + t.id * (4 + club.id * 2) + (sub ? 5 : 0)) % 11], kit: i === 0 ? (t.id ? club.gkKit : KITS.gkH) : t.id ? club.kit : KITS.home, number: String(info.num), name: info.name, look: LOOKS[heir ? (i * 5 + 4) % 22 : look] }); if (sub || res) { info.skill -= .14; info.pace *= .94; } if (heir) { info.skill -= .05; info.pace *= 1.01; }
      const old = !t.id && !sub, wear = old && sea.wear?.[i] || 0; if (old) for (let k = 0; k < (sea.scars?.[i] || 0); k++) scar(av, i * 3 + k); if (wear) bandage(av, i % 2 ? 'l' : 'r');
      if (t.id) info.skill = clamp(info.skill + (cfg.diff - .5) * .22, .5, .98); const p = new Player(info, t, this.scene, av), s = rnd(.97, 1.045); const wd = [1, 1.05, 1.03, 1.06, .97, 1, 1.02, .98, .96, 1.03, .97][i]; p.root.scale.multiply(t1.set(s * wd, s, s * wd)); p.yaw = t.dir * Math.PI / 2; p.wear = wear; p.legs = wear;
      p.rag.onHit = (k, v) => { this.sound.at(p.pos).thud(v * .8); if (k === 2 && v > 5) { p.bonePos('Head', t1); this.blood.burst(t1, V(0, .6, 0), 10, 2); this.blood.paint(p.av, 'face', 150, 1); } };
      t.players.push(p); this.all.push(p);
    });
    this.tr = new Trouble(this, sea); this.cast = [...this.all, ...this.tr.men]; this.lineup(0); // cast: everybody who can be on the pitch, all: only the two teams
  }
  shed(p) { p.root.removeFromParent(); p.av.bodyTex.dispose(); if (p.av.headCanvas) p.av.headMat.map.dispose(); p.av.mesh.material.forEach(m => m.dispose()); p.av.mesh.skeleton.dispose(); }
  dispose() { this.cast.forEach(p => this.shed(p)); this.tr.dispose(); }
  /** a dead ball: everybody finds his place, then the kicker gets it */
  setpiece(t, x, z, pen) {
    const b = this.ball, k = (b.place(clamp(x, -50, 50), clamp(z, -32.5, 32.5)), this.nearest(t, b.pos)); b.last = null; b.lastTeam = t; for (const q of this.all) { q.grudge = null; q.holding = false; } for (const q of this.teams) q.recv = null; if (!k) { this.state = 'play'; return; }
    this.set = { t, p: k, pen, x: b.pos.x, z: b.pos.z }; this.state = 'set'; this.stT = 0; this.pow = 0; if (!t.id && !this.bot) { this.active = k; this.switchCool = 2; }
  }
  dead(dt) {
    const s = this.set, b = this.ball; if (!s.p.up) { s.p = this.nearest(s.t, b.pos); if (!s.p) { this.state = 'play'; return; } if (!s.t.id && !this.bot) this.active = s.p; } const k = s.p, d = Math.hypot(k.pos.x - b.pos.x, k.pos.z - b.pos.z); b.vel.set(0, 0, 0);
    if (!(this.stT > (s.pen ? 2.2 : 1.5) && d < 1.2 && k.free) && this.stT < 5.5) return; if (d > 1.2) { k.pos.set(b.pos.x - s.t.dir * .6, 0, b.pos.z); k.act = null; } k.yaw = Math.atan2(s.t.dir * F.hx - k.pos.x, -k.pos.z * .6); k.think = .5;
    this.state = 'play'; this.stT = 0; this.set = null; if (this.tr.law) this.sound.at(this.tr.ref.pos).whistle(1); b.owner = k; b.last = k; b.lastTeam = s.t; b.safe = this.clock + .5; this.kicker = k; this.kickTeam = s.t.id; this.guard = 2.6; this.gp = { x: s.x, z: s.z, r: s.pen ? 9 : 6.5 };
  }
  /** positions while the ball is dead */
  setAI(p) {
    const s = this.set, b = this.ball.pos, t = p.team, d = t.dir, gx = s.t.dir * F.hx - b.x, gl = Math.hypot(gx, b.z) || 1; p.strafe = false; if (p === s.p) { this.go(p, b.x - gx / gl * .55, b.z + b.z / gl * .55, true); p.face = Math.atan2(gx, -b.z); return; }
    const [bx, bz] = p.base; let x = clamp(bx * 34 + b.x * d * .6 + (t === s.t ? 9 : -3), -47, 46) * d, z = bz * 26 + b.z * .25; if (s.pen && Math.abs(x) > 34 && Math.sign(x) === Math.sign(b.x)) x = Math.sign(x) * 34; const r = s.pen ? 9.4 : t === s.t ? 2.5 : 7, ox = x - b.x, oz = z - b.z, o = Math.hypot(ox, oz) || 1; if (o < r) { x = b.x + ox / o * r; z = b.z + oz / o * r; } this.go(p, x, z, true, .85);
  }
  keeperFor(t) { const l = this.fit(t); if (l.length && !l.some(p => p.gk)) { const p = l.filter(q => q.up).sort((a, b) => a.base[0] - b.base[0])[0] || l[0]; p.gk = true; p.base = FORM[0]; if (this.active === p) this.active = null; this.regroup(t); this.hud.feed?.(`${p.name} geht ins Tor.`); } }
  // a side with missing men gives up wing and midfield slots first and closes the gaps
  regroup(t) { const l = t.players.filter(p => !p.out && !p.koed && !p.gone && !p.gk), slots = SLOTS.slice(0, l.length).map(i => FORM[i]); while (slots.length && l.length) { const f = slots.shift(); let b = null, s = 1e9; for (const p of l) { const q = Math.abs(p.base[0] - f[0]) * 1.4 + Math.abs(p.base[1] - f[1]); if (q < s) { s = q; b = p; } } b.base = f; l.splice(l.indexOf(b), 1); } }
  skillOf(t) { return t.id === 0 && !this.bot ? .5 : this.cfg.diff; }
  opp(t) { return this.teams[1 - t.id]; }
  fit(t) { return t.players.filter(p => !p.gone && !p.out); }
  lineup(kick) {
    for (const p of this.all) if (p.koed) p.out = true;
    const b = this.ball; b.place(0, 0); b.last = b.lastTeam = null; b.safe = 0; this.kickTeam = kick;
    for (const t of this.teams) {
      this.keeperFor(t); const live = this.fit(t); t.wanted = null;
      for (const p of t.players) { if (p.out) { p.gone = true; p.root.visible = false; continue; } p.legs = Math.max(p.wear || 0, p.legs - .2); p.br = null; p.bh = 0; if (this.time < .1 && this.half === 2) p.health = Math.min(100, p.health + 20); p.reset(); p.holding = false; p.wing = p.cheered = 0; const [x, z] = p.base; p.pos.set(t.dir * Math.min(-1.2, x * 40 - (x > 0 ? 24 * x + 2 : 6) + (p.gk ? -8 : 0)), 0, z * 27); if (p.gk) p.pos.x = -t.dir * 50.5; else if (t.id !== kick) { const r = Math.hypot(p.pos.x, p.pos.z); if (r < 9.6) { if (r < 2) p.pos.set(-t.dir * 9.6, 0, 0); else p.pos.multiplyScalar(9.6 / r); } } p.yaw = Math.atan2(-p.pos.x, -p.pos.z); p.root.rotation.y = p.yaw; p.actW = 0; }
      if (t.id === kick) { const s = live.filter(p => !p.gk).sort((a, c) => c.base[0] - a.base[0]); if (s[0]) { s[0].pos.set(-t.dir * .75, 0, 0); s[0].yaw = t.dir * Math.PI / 2; } if (s[1]) { s[1].pos.set(-t.dir * 2.5, 0, 4.5); } this.kicker = s[0]; }
      t.recv = null;
    }
    this.gp = { x: 0, z: 0, r: 9.3 }; this.tr.lineup(); this.state = 'kickoff'; this.stT = 0; this.active = this.nearest(this.teams[0], b.pos) || null;
  }
  nearest(t, pos, f = p => p.up && !p.gk) { let b = null, d = 1e9; for (const p of t.players) if (f(p)) { const q = Math.hypot(p.pos.x - pos.x, p.pos.z - pos.z); if (q < d) { d = q; b = p; } } return b; }
  near(p, team, r = 1e9) { let b = null, d = r; for (const o of team.players) if (o !== p && o.up) { const q = Math.hypot(o.pos.x - p.pos.x, o.pos.z - p.pos.z); if (q < d) { d = q; b = o; } } return [b, d]; }

  // ---------------- main tick ----------------
  update(dt, inp) {
    this.stT += dt; this.slowCool -= dt; this.switchCool -= dt; const b = this.ball;
    if (this.state === 'kickoff') { if (this.stT > .15 && !this.whistled) { this.whistled = true; } if (this.stT > 1.1) { this.state = 'play'; this.whistled = false; this.sound.whistle(1); if (this.kicker?.up) b.owner = this.kicker; this.stT = 0; this.guard = 3; } }
    else if (this.state === 'play') {
      this.time += dt; if (b.lastTeam) this.poss[b.lastTeam.id] += dt; const L = this.cfg.half; const hot = b.shot || Math.abs(b.pos.x) > 28 && b.lastTeam?.dir === Math.sign(b.pos.x) && !b.held; if (this.time >= L && (!hot || this.time > L + 5)) { this.state = 'break'; this.stT = 0; this.sound.whistle(this.half === 2 ? 3 : 2); }
      for (const t of this.teams) if (this.fit(t).length < 5 && this.state === 'play') { this.state = 'break'; this.stT = 0; this.koWin = this.opp(t); this.sound.whistle(3); }
    } else if (this.state === 'goal' && this.stT > 5.2) this.lineup(this.conceded.id); else if (this.state === 'set') this.dead(dt);
    this.tr.update(dt, inp); const live = this.state === 'play' || this.state === 'goal' || this.state === 'brawl', set = this.state === 'set';
    this.plan(dt); this.control(inp, dt, live && !this.bot);
    for (const p of this.all) if (p !== this.active || !live || this.bot || this.state === 'goal' && p === this.scorer) this.ai(p, dt, live || set);
    for (const p of this.cast) { if (p.gone) continue; p.move(dt); this.action(p, dt); this.downed(p, dt); } this.tr.post(dt);
    if (this.guard) { this.guard -= dt; if (this.guard <= 0 || b.owner !== this.kicker || Math.hypot(b.pos.x - this.gp.x, b.pos.z - this.gp.z) > 2.5) this.guard = 0; else for (const p of this.teams[1 - this.kickTeam].players) { const g = this.gp, x = p.pos.x - g.x, z = p.pos.z - g.z, r = Math.hypot(x, z) || .1; if (r < g.r && p.up && !p.gk) { const m = Math.min(g.r - r, dt * 9); p.pos.x += x / r * m; p.pos.z += z / r * m; } } }
    this.separate(dt); this.bodies(); if (WX.wet && live) this.mire(dt);
    const n = Math.max(1, Math.ceil(dt / .006)); this.possess(dt); for (let i = 0; i < n; i++) b.step(dt / n, this.ev);
    if (b.held && b.owner) this.holdBall(b.owner);
    if (b.shot && !b.shot.wide && this.state === 'play' && Math.abs(b.pos.x) > F.hx + .2) { b.shot.wide = 1; if (Math.abs(b.pos.z) < F.goalW + 1.9 && b.pos.y < F.goalH + 1.4) { this.sound.ooh(); this.hud.feed(pick(['Knapp vorbei!', 'Haarscharf daneben!', 'Das war eng!'])); this.stadium.excite = Math.max(this.stadium.excite, .5); } }
    if (this.state === 'play' && !b.owner && !(b.out > 0) && !b.inGoal && Math.abs(b.pos.x) > F.hx + .15 && Math.abs(b.pos.z) < F.goalW + .8) { if ((this.deadT = (this.deadT || 0) + dt) > 1.5) { this.deadT = 0; b.out = .01; } } else this.deadT = 0; // stuck behind the net
    if (b.out > 0) { b.out += dt; if (b.out > 1.1) this.restart(); }
  }
  events(nets) {
    this.ev = { nets, bounce: v => this.sound.at(this.ball.pos).bounce(v), post: v => { this.sound.at(this.ball.pos).post(); this.sound.ooh(); this.hud.feed('ALUMINIUM!'); this.stadium.excite = .6; }, board: v => this.sound.at(this.ball.pos).board(v), net: () => this.sound.at(this.ball.pos).net(), goal: s => this.goal(s), out: () => { this.sound.ooh(); } };
  }
  goal(sx) {
    if (this.state !== 'play') return; const t = this.teams[sx > 0 ? 0 : 1]; t.score++; this.conceded = this.opp(t); this.state = 'goal'; this.stT = 0; this.ball.shot = null; let s = this.ball.last; const by = this.shotBy; if (s && s.team !== t && by?.p.team === t && this.clock - by.at < 3) s = by.p; // a deflected shot still belongs to the shooter
    const own = s && s.team !== t; if (s && !own) s.goals = (s.goals || 0) + 1; this.scorer = own || !s ? this.nearest(t, this.ball.pos) : s;
    t.id ? this.sound.roar(.55, 2.6, .25, -1) : this.sound.roar(1, 4, .25); this.stadium.goalFor(t.id); this.hud.score(this); this.hud.big('TOR!', s ? (own ? `Eigentor ${s.name}` : `${s.num}  ${s.name}`) : t.name, 3.2); this.hud.feed(own ? `Eigentor von ${s.name}. Bitter.` : `Tor für ${t.name}!`, 1);
    
  }
  restart() {
    for (const t of this.teams) this.keeperFor(t); const b = this.ball, x = b.pos.x, z = b.pos.z, last = b.lastTeam || this.teams[0], t = this.opp(last); b.out = 0;
    if (Math.abs(x) > F.hx) { const d = this.teams.find(q => q.dir === -Math.sign(x)), g = d.players.find(p => p.gk && !p.out); b.place(Math.sign(x) * 47, clamp(z, -5, 5)); if (g?.up) this.catchBall(g); else { const q = this.nearest(d, b.pos); if (q) { q.pos.set(b.pos.x, 0, b.pos.z); q.vel.set(0, 0, 0); q.yaw = d.dir * Math.PI / 2; b.owner = q; b.lastTeam = d; } } return; } // nobody in goal: a defender takes it
    b.place(clamp(x, -50, 50), Math.sign(z) * 33.4); const p = this.nearest(t, b.pos); if (p) { p.pos.set(b.pos.x, 0, b.pos.z + Math.sign(z) * .6); p.vel.set(0, 0, 0); p.yaw = Math.atan2(0, -Math.sign(z)); b.owner = p; b.lastTeam = t; }
  }
  // ---------------- ball control ----------------
  possess(dt) {
    const b = this.ball, o = b.owner;
    if (o) {
      if (!o.up || (o.act && !['kick', 'pass'].includes(o.act.name) && !b.held)) { b.owner = null; b.held = false; o.holding = false; b.vel.copy(o.vel).multiplyScalar(.8); return; }
      if (!b.held) {
        const sp = Math.hypot(o.vel.x, o.vel.z), tu = (o.phase + .22) % 1, touch = .5 + (.04 + .03 * sp) * 4 * tu * (1 - tu), side = .13; const s = Math.sin(o.yaw), c = Math.cos(o.yaw);
        const kick = o.act ? .42 : touch, tx = o.pos.x + s * kick - c * side, tz = o.pos.z + c * kick + s * side, dx = tx - b.pos.x, dz = tz - b.pos.z, d = Math.hypot(dx, dz);
        if (d > 2) { b.owner = null; return; } b.vel.set(o.vel.x + dx * 20, b.vel.y, o.vel.z + dz * 20); b.last = o; b.lastTeam = o.team;
        // opponents poke the ball away
        for (const q of this.opp(o.team).players) if (q.free && q.cool <= 0) { const e = Math.hypot(q.pos.x - b.pos.x, q.pos.z - b.pos.z); if (e < .75 && this.state === 'play' && this.clock > (b.safe || 0)) { const ang = Math.abs(angDiff(q.yaw, Math.atan2(b.pos.x - q.pos.x, b.pos.z - q.pos.z))); if (ang < 1.3 && Math.random() < dt * (q === this.active && !this.bot ? 4 : 1 + 2.6 * this.skillOf(q.team)) * (1.5 - o.skill)) { b.owner = q; b.lastTeam = q.team; o.cool = .5; q.team.recv = null; this.sound.at(this.ball.pos).touch(); return; } } }
      }
      return;
    }
    b.held = false; if (b.out > 0 || this.state !== 'play') return;
    let best = null, bd = 9; for (const p of this.all) {
      if (!p.up || (p.act && !p.act.name.startsWith('dive')) || (p === b.last && b.free > 0)) continue; const d = Math.hypot(p.pos.x - b.pos.x, p.pos.z - b.pos.z);
      const rel = Math.hypot(b.vel.x - p.vel.x, b.vel.z - p.vel.z), box = p.gk && Math.abs(p.pos.x) > 34 && Math.abs(p.pos.z) < 21 && Math.sign(p.pos.x) === -p.team.dir && b.lastTeam !== p.team;
      if (p.act) { // diving keeper: hands and body
        p.bonePos('L_Hand', t1); p.bonePos('R_Hand', t2); p.bonePos('Spine2', t3); const h = Math.min(t1.distanceTo(b.pos), t2.distanceTo(b.pos)), body = Math.min(t3.distanceTo(b.pos), p.bonePos('Pelvis', t2).distanceTo(b.pos)); const hr = b.pos.y > 1.6 ? .55 : .36; if (h < hr || body < .4) { this.save(p, rel, h < hr); return; } continue;
      }
      if (box && d < 1 && b.pos.y < 2.35) { if (rel < 21 + p.skill * 6) { this.catchBall(p, rel > 9); return; } this.save(p, rel, true); return; }
      const reach = p.team.recv === p || p === this.active && !this.bot ? .95 : .78; if (d < reach && b.pos.y < (p.team.recv === p ? 1.95 : 1.3) && d < bd) { const hard = rel > 17 && b.lastTeam !== p.team; if (hard) { if (Math.random() < .5) { b.vel.x *= -.25; b.vel.z = b.vel.z * .5 + rnd(-4, 4); b.vel.y = rnd(1, 4); b.free = .2; b.shot = null; b.last = p; this.sound.at(this.ball.pos).touch(); this.stagger(p, .2); return; } } bd = d; best = p; }
      else if (!box && d < 1 && b.pos.y >= 1.3 && b.pos.y < 2.55 && p.free && p.cool <= 0) this.head(p, 1);
      else if (!box && d < 5 && p.free && p.cool <= 0) { const n = this.path[2], y = n.y; if (y > (p.team.recv === p ? 1.9 : 1.62) && y < 2.45 && Math.hypot(n.x - p.pos.x - p.vel.x * .19, n.z - p.pos.z - p.vel.z * .19) < .62) this.head(p); }
    }
    if (best) {
      b.owner = best; b.shot = null; b.lastTeam = best.team; b.pos.y = Math.min(b.pos.y, .4); this.sound.at(this.ball.pos).touch(); best.team.recv = null; best.think = rnd(.1, .4) + (1 - this.skillOf(best.team)) * .35;
      if (best.queued && this.clock - best.queued.at < .9) { const q = best.queued; best.queued = null; q.fn(); }
    }
  }
  /** jump first, meet the ball at the top: wind-up of .2 s, the ball changes direction when the forehead is there */
  head(p, late) { p.cool = .9; p.do('header', { any: 1, fire: .2, t: late ? .13 : 0, fn: () => { const b = this.ball; p.bonePos('Head', t1); if (this.state === 'play' && !b.owner && !b.held && !(b.out > 0) && t1.distanceTo(b.pos) < 1.05) { t2.set(t1.x + Math.sin(p.yaw) * .2, t1.y + .04, t1.z + Math.cos(p.yaw) * .2).sub(b.pos); b.pos.addScaledVector(t2, Math.min(1, .35 / (t2.length() || 1))); this.headBall(p); } } }); } // the last centimetres are bridged in the frame of the impact
  headBall(p) {
    const b = this.ball, t = p.team, g = V(t.dir * F.hx, 0, 0), d = Math.hypot(g.x - p.pos.x, p.pos.z); let v; const st = p === this.active && !this.bot && this.inp?.dir.lengthSq() > .1, gk = this.opp(t).players.find(q => q.gk && q.up);
    if (d < 17 && (!st || this.inp.dir.x * t.dir > .25)) { const z = st && Math.abs(this.inp.dir.z) > .3 ? Math.sign(this.inp.dir.z) * rnd(1.4, 3.2) : -Math.sign(gk ? gk.vel.z || gk.pos.z || rnd(-1, 1) : 1) * rnd(1.2, 3.2); const e = d * .15 * (this.near(p, this.opp(t), 1.5)[0] ? 1.7 : 1); v = V(g.x - b.pos.x, 0, z + rnd(-e, e) - b.pos.z).normalize().multiplyScalar(17.2 - e * 1.1).setY(rnd(-1.5, .8) + rnd(e * .35)); } // against the keeper's run; distance and a marker cost precision and power
    else if (st) v = this.inp.dir.clone().multiplyScalar(13).setY(1.5); else if (d < 15) v = V(g.x - b.pos.x, 0, rnd(-3, 3) - b.pos.z).normalize().multiplyScalar(15).setY(-.5); else { const m = this.bestPass(p)?.mate; v = m ? V(m.pos.x - b.pos.x, 0, m.pos.z - b.pos.z).setLength(11).setY(2.5) : V(t.dir * 12, 4, rnd(-4, 4)); }
    b.kick(v, null, p); if (d < 17) { b.shot = { team: t, p, t: 0, head: 1 }; this.shotBy = { p, at: this.clock }; t.stats.shots++; } this.sound.at(this.ball.pos).kick(.2);
  }
  catchBall(p, wow) { const b = this.ball; b.owner = p; b.held = true; b.shot = null; b.lastTeam = p.team; b.last = p; p.holding = true; p.hold = rnd(1.1, 1.8); b.vel.set(0, 0, 0); if (wow) { this.sound.ooh(); this.stadium.excite = .4; this.hud.feed(`${p.name} hält!`); } }
  save(p, rel, hands) {
    const b = this.ball; if (hands && rel < 17 + p.skill * 6 && Math.random() < .5) { this.catchBall(p, true); return; }
    b.vel.x *= -.12; b.vel.z = b.vel.z * .3 + Math.sign(b.pos.z - p.pos.z || 1) * rnd(5, 9); b.vel.y = rnd(1, 5); b.free = .25; b.last = p; b.lastTeam = p.team; b.shot = null; this.sound.at(this.ball.pos).touch(); this.sound.at(this.ball.pos).kick(.1); this.sound.ooh(); this.stadium.excite = .6; this.hud.feed(`Glanzparade von ${p.name}!`);
  }
  holdBall(p) { const n = p.act?.name, T = p.act?.t || 0; p.bonePos('L_Hand', t1); p.bonePos('R_Hand', t2); if (n === 'roll') { p.bonePos('R_Forearm', t3); const k = smooth(0, .14, T); t1.lerp(t2, .5 + .5 * k); t3.subVectors(t2, t3).setLength(.13 * k); t1.add(t3); t1.y = Math.max(.115, t1.y); } else t1.lerp(t2, .5); t1.x += Math.sin(p.yaw) * .08; t1.z += Math.cos(p.yaw) * .08; if (n === 'kick' || n === 'pass') { const k = clamp(T / p.act.fire, 0, 1); t2.set(p.pos.x + Math.sin(p.yaw) * .5, .32, p.pos.z + Math.cos(p.yaw) * .5); this.drop ??= t1.clone(); if (!T || k < .1) this.drop.copy(t1); t1.lerpVectors(this.drop, t2, k * k); } /* dropped onto the boot */ this.ball.pos.copy(t1); this.ball.vel.set(0, 0, 0); this.ball.mesh.position.copy(t1); }

  // ---------------- kicks ----------------
  loft(d) { return lerp(.8, .5, smooth(10, 28, d)); }
  passSpeed(d) { return clamp(Math.sqrt(58 + 6.8 * d), 8.5, 23.5); }
  lead(p, m) { let x = m.pos.x, z = m.pos.z; for (let i = 0; i < 3; i++) { const d = Math.hypot(x - p.pos.x, z - p.pos.z), T = .1 + d / (this.passSpeed(d) * .82); x = m.pos.x + m.vel.x * T * .9; z = m.pos.z + m.vel.z * T * .9; } const lx = x - m.pos.x, lz = z - m.pos.z, k = Math.min(1, 5.5 / (Math.hypot(lx, lz) || 1)); x = m.pos.x + lx * k; z = m.pos.z + lz * k; /* he comes to meet the ball, so a few metres in front of him are enough */ return V(clamp(x, -51, 51), 0, clamp(z, -33, 33)); }
  pass(p, to, lob, mate, high, roll, f = 1) { // high: the ball arrives at head height
    if (lob && mate && !high) { let x = mate.pos.x, z = mate.pos.z; for (let i = 0; i < 3; i++) { const d = Math.hypot(x - p.pos.x, z - p.pos.z), T = .2 + Math.sqrt(2 * d * Math.tan(this.loft(d)) / 9.81), run = Math.min(T * .75, 9 / Math.max(1, Math.hypot(mate.vel.x, mate.vel.z))); x = mate.pos.x + mate.vel.x * run + p.team.dir * .8; z = mate.pos.z + mate.vel.z * run; } to = V(clamp(x, -50, 50), 0, clamp(z, -32, 32)); }
    const t = p.team; t.recv = mate || null; const b = this.ball; p.want.set(0, 0, 0); p.face = undefined; const at = Math.atan2(to.x - p.pos.x, to.z - p.pos.z); p.yaw += angDiff(p.yaw, at) * .75;
    p.do(roll ? 'roll' : lob ? 'kick' : 'pass', { fire: roll ? .4 : lob ? .2 : .1, fn: () => { b.held = false;
      const dx = to.x - b.pos.x, dz = to.z - b.pos.z, d = Math.max(2, Math.hypot(dx, dz)), err = (1 - p.skill) * .16 * (1 + p.legs) * (p === this.active && !this.bot ? .15 : 1.3 - .7 * this.skillOf(t)), an = Math.atan2(dx, dz) + rnd(-err, err); let v;
      if (lob) { const th = high ? .52 : this.loft(d), s = (high ? d / Math.cos(th) * Math.sqrt(4.905 / Math.max(1, d * Math.tan(th) - 1.95)) : Math.sqrt(9.81 * d / Math.sin(2 * th))) * (1 + d * .0042); if (high && mate) mate.air = this.clock + 2.2; v = V(Math.sin(an) * s * Math.cos(th), s * Math.sin(th), Math.cos(an) * s * Math.cos(th)); }
      else { const s = this.passSpeed(d) * f; v = V(Math.sin(an) * s, .25, Math.cos(an) * s); }
      b.kick(v, null, p); p.yaw = an; this.sound.at(this.ball.pos).kick(lob ? .45 : .18); if (mate && mate.team.id === 0 && mate.up && !mate.gk) { this.active = mate; this.switchCool = .5; }
    } });
  }
  /** spread of a shot: distance, pressure, hurt legs and too much power */
  spread(p, pow, d) {
    const t = p.team, user = p === this.active && !this.bot, pr = this.near(p, this.opp(t), 3)[1];
    return (1.12 - p.skill) * (user ? .6 : 1.3 - .6 * this.skillOf(t)) * (1 + p.legs) * (pr < 1.4 ? 1.5 : 1) * (.45 + d / 20 + Math.max(0, d - 21) * .13) * (.6 + pow * .9);
  }
  shoot(p, pow, zAim) {
    const b = this.ball, t = p.team, gx = t.dir * F.hx; p.yaw = Math.atan2(gx - p.pos.x, clamp(zAim, -5, 5) - p.pos.z); p.want.set(0, 0, 0);
    p.do('kick', { fire: .2, fn: () => {
      const d = Math.hypot(gx - b.pos.x, zAim - b.pos.z), user = p === this.active, e = this.spread(p, pow, d), z = zAim + rnd(-2.2, 2.2) * e * (user && !this.bot ? 1.7 * (1 + Math.max(0, pow - .88) * 6) : 2.4), y = clamp(.25 + pow * 1.75 + rnd(-.7, .9) * e + Math.max(0, pow - .88) * rnd(-3, 16) + d * d * .0005, .12, 7), s = 17 + pow * 15;
      const T = Math.min(1.5, d / (s * (1 - Math.min(d, 90) * .0052))), dx = gx - b.pos.x, dz = z - b.pos.z, l = Math.hypot(dx, dz), curve = rnd(-1, 1) * 7 * (.4 + pow * .4); b.kick(V(dx / l * s, (y - b.pos.y) / T + 4.905 * T, dz / l * s), V(0, curve, 0), p); b.vel.applyAxisAngle(V(0, 1, 0), -curve * .0048 * T * .5);
      b.shot = { team: t, p, t: 0, z, y }; this.shotBy = { p, at: this.clock }; t.stats.shots++; this.sound.at(this.ball.pos).kick(.5 + pow * .5); this.stadium.excite = Math.max(this.stadium.excite, .35); if (d < 26) this.sound.roar(.3, .6);
    } });
  }
  lane(a, b, team) { let m = 9; const dx = b.x - a.x, dz = b.z - a.z, L = dx * dx + dz * dz || 1; for (const o of team.players) if (o.up) { const k = ((o.pos.x - a.x) * dx + (o.pos.z - a.z) * dz) / L; if (k < .06 || k > 1.02) continue; m = Math.min(m, Math.hypot(a.x + dx * k - o.pos.x, a.z + dz * k - o.pos.z) / (.5 + k)); } return m; }
  // can anybody step into a ground pass? worst time margin (opponent minus ball) along the way, scaled to read like metres
  passLane(a, to, team, f = 1) {
    const dx = to.x - a.x, dz = to.z - a.z, d = Math.hypot(dx, dz) || 1, sp = this.passSpeed(d) * .88 * f; let m = 9;
    for (const o of team.players) if (o.up) { const ox = o.pos.x + o.vel.x * .2, oz = o.pos.z + o.vel.z * .2; for (let k = .12; k <= 1.01; k += .11) { const e = (Math.max(0, Math.hypot(a.x + dx * k - ox, a.z + dz * k - oz) - .75) / 6.3 + .3 - d * k / sp) * 4.5 + 1; if (e < m) m = e; } } return Math.max(0, m);
  }
  /** the user's pass to m: which spot around him and which pace gets past the opponents? */
  thread(p, m) {
    const op = this.opp(p.team), c = this.lead(p, m), dx = c.x - p.pos.x, dz = c.z - p.pos.z, d = Math.hypot(dx, dz) || 1, ux = dx / d, uz = dz / d; let best = null;
    for (const [s, a] of [[0, 0], [1.8, 0], [-1.8, 0], [3.6, 0], [-3.6, 0], [0, -3], [2, -2.5], [-2, -2.5]]) for (const f of [1, 1.22]) {
      const to = V(clamp(c.x - uz * s + ux * a, -51, 51), 0, clamp(c.z + ux * s + uz * a, -33, 33)), e = Math.hypot(to.x - p.pos.x, to.z - p.pos.z); if (e < 3) continue;
      const T = e / (this.passSpeed(e) * .85 * f) + .1, run = Math.max(0, Math.hypot(to.x - m.pos.x - m.vel.x * .25, to.z - m.pos.z - m.vel.z * .25) - .8) / 6; if (run > T + .1) continue; // he has to be there in time
      const ln = this.passLane(p.pos, to, op, f), v = Math.min(ln, 2.6) - (Math.abs(s) + Math.abs(a)) * .07 - (f > 1 ? .25 : 0); if (!best || v > best.v) best = { v, to, ln, f };
    }
    return best || { v: 0, to: c, ln: this.passLane(p.pos, c, op), f: 1 };
  }
  bestPass(p, dir, cone = .45) {
    let best = null; const t = p.team, op = this.opp(t); for (const m of t.players) {
      if (m === p || !m.up || m.act?.getup) continue; const dx = m.pos.x - p.pos.x, dz = m.pos.z - p.pos.z, d = Math.hypot(dx, dz); if (d < 4 || d > 45 || dir && (dx * dir.x + dz * dir.z) / d < cone) continue; const th = dir ? this.thread(p, m) : null, to = th?.to || this.lead(p, m), ln = th ? th.ln : this.passLane(p.pos, to, op), [, od] = this.near(m, op, 12); let s;
      if (dir) { const c = (dx * dir.x + dz * dir.z) / d, a = Math.acos(clamp(c, -1, 1)) / .3; s = 8 - a * a * 1.5 - Math.abs(d - 15) * .05 + Math.min(ln, 2) * 1.6 - (ln < .8 ? 2.5 : 0) + Math.min(od, 6) * .2 - (m.gk ? 4 : 0) + (m === this.aimMate ? .8 : 0); } // where the stick points counts most, and the ring does not jump about
      else { const prog = dx * t.dir; s = prog * (t.id && !this.bot ? .15 + .14 * this.skillOf(t) : .17) + Math.min(od, 8) * .4 + Math.min(ln, 3) * 1.1 - Math.abs(d - 15) * .06 - (m.gk ? 5 : 0) - m.legs * 2; if (Math.abs(m.pos.x - t.dir * 52) < 20) s += 1.2; }
      if (!best || s > best.s) best = { mate: m, s, to, ln, d, f: th?.f };
    } return best || (dir && cone > 0 ? this.bestPass(p, dir, -.6) : null); // nobody in front: the nearest thing to the wanted direction instead of a ball into nowhere
  }

  /** a cross: which team-mate can be first at which spot in front of goal while the ball is in the air? */
  crossTo(p, dir) {
    const t = p.team, d = t.dir; if (p.pos.x * d < 24 || Math.abs(p.pos.z) < 11) return null; if (dir && dir.x * d < -.8) return null; // too deep, too central or played back on purpose
    const s = Math.sign(p.pos.z), op = this.opp(t).players; let best = null;
    for (const x of [40, 43, 46]) for (const z of [s * 6, s * 2.5, -s, -s * 4.5, -s * 8]) {
      const X = x * d, L = Math.hypot(X - p.pos.x, z - p.pos.z); if (L < 11) continue; const T = this.airT(L) + .2, at = (q, v) => Math.max(0, Math.hypot(q.pos.x + q.vel.x * .35 - X, q.pos.z + q.vel.z * .35 - z) - .6) / v; let foe = 9, me = 9, m = null;
      for (const q of t.players) if (q !== p && q.up && !q.gk && !q.act?.getup) { const a = at(q, q.maxSpeed(true) * .85) + .25; if (a < me) { me = a; m = q; } } if (!m || me > T) continue;
      for (const q of op) if (q.up && !q.act?.getup) foe = Math.min(foe, at(q, q.gk ? 5 : 6.3) + (q.gk ? .1 : .3)); const c = dir ? ((X - p.pos.x) * dir.x + (z - p.pos.z) * dir.z) / L : 0, w = Math.min(1.2, foe - me) * 2.2 + c * 1.1 - Math.abs(z) * .05 + (x - 40) * .04;
      if (!best || w > best.s) best = { mate: m, to: V(X, 0, z), s: w };
    } return best;
  }
  airT(d) { return Math.sqrt(2 * Math.max(1, d * Math.tan(.52) - 1.95) / 9.81); }

  // ---------------- user ----------------
  control(inp, dt, live) {
    this.inp = inp; this.clock = (this.clock || 0) + dt; const t = this.teams[0], b = this.ball; let p = this.active;
    if (b.owner && b.owner.team === t && !b.owner.gk && b.owner !== p) p = this.active = b.owner;
    if (!p || !p.up || p.gone) { p = this.active = this.nearest(t, b.pos); this.switchCool = .6; }
    if (!p) return; const own = b.owner === p, theirs = b.owner && b.owner.team !== t;
    const mine = b.owner ? b.owner.team === t : null; if (theirs && this.mine !== false) this.turned = this.clock; if (mine !== null) this.mine = mine; // moment the ball was lost
    const away = Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z), hunt = theirs && !b.held && inp.passHeld && this.huntT > .12; this.huntT = inp.passHeld && theirs ? (this.huntT || 0) + dt : 0; for (const q of t.players) q.ctl = q === p;
    if (inp.sw && !own) { if (this.clock - (this.swAt ?? -9) > 1.2) { this.swL = this.ranked(p, inp.dir); this.swI = -1; } const c = this.swL.filter(q => q.up && !q.gk), i = c.indexOf(p); this.swAt = this.clock; let k = (this.swI + 1) % c.length; if (k === i) k = (k + 1) % c.length; this.swI = k; if (c[k]) { p = this.active = c[k]; this.switchCool = 3; this.helpT = 0; } }
    else if (!own && !t.recv && !p.act && away > (hunt ? 9 : 4)) { // right after losing the ball at once, later only when somebody is much better placed
      const fresh = this.clock - (this.turned ?? -9) < .5; if (fresh && this.switchCool < 2 || this.switchCool <= 0 && (this.steady > .6 || away > 11)) { const n = this.best(t), gain = n && n !== p ? this.reachScore(p) - this.reachScore(n) : 0; if (gain > (fresh ? .4 : 1.5)) { p = this.active = n; this.switchCool = 2; this.turned = -9; this.helpT = .5; this.helpH = this.lastH; } }
    }
    if ((this.nextT = (this.nextT || 0) - dt) <= 0) { this.nextT = .12; this.nextMate = own || t.recv ? null : this.ranked(p, inp.dir).find(q => q !== p) || null; } // whom Q would pick
    const h = inp.dir.lengthSq() > .1 ? Math.round(Math.atan2(inp.dir.x, inp.dir.z) * 2) : 99; this.steady = h === this.lastH ? (this.steady || 0) + dt : 0; this.lastH = h;
    if (this.state === 'goal' && p === this.scorer) return;
    if (!live) { this.pow = 0; { p.want.set(0, 0, 0); p.face = Math.atan2(b.pos.x - p.pos.x, b.pos.z - p.pos.z); } if (!live) return; }
    if (this.rookie > 0 && this.state === 'play' && this.time > 6 && theirs && !b.held && this.clock > (this.rookT || 0) && Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z) < 7) { this.rookT = this.clock + 25; this.rookie--; this.hud.feed(this.rookText, 1); }
    if (inp.slide && own && this.clock > (this.hintT || 0)) { this.hintT = this.clock + 12; this.hud.feed('Gegrätscht wird ohne Ball. J passt, K schießt.'); }
    const mv = inp.dir.lengthSq() > .02, aim = mv ? inp.dir.clone().normalize() : V(Math.sin(p.yaw), 0, Math.cos(p.yaw)); p.face = !mv && !own ? Math.atan2(b.pos.x - p.pos.x, b.pos.z - p.pos.z) : undefined; p.strafe = false;
    if (p.free) { let sp = p.maxSpeed(inp.sprint && p.stam > .03) * (own ? inp.sprint ? .89 : .94 : 1); p.want.copy(inp.dir).multiplyScalar(sp); if (t.recv === p && !b.owner && !b.held) { this.chase(p, 1); if (mv) p.want.addScaledVector(inp.dir, 2); } // meet the pass, steering only bends the run
      else if (hunt) this.hunt(p, inp, mv); else if ((this.helpT = (this.helpT || 0) - dt) > 0 && h === this.helpH && !own) this.chase(p, 1); } // just switched: he goes for the ball until the stick says something new
    this.aimT = (this.aimT || 0) - dt; if (!own) this.aimMate = null; else if (this.aimT <= 0) { this.aimT = .06; this.aimMate = this.bestPass(p, aim)?.mate || null; }
    // charge shot
    if (inp.shootHeld && (own || !theirs)) this.pow = Math.min(1, (this.pow || 0) + dt / .7); const rel = inp.shootUp; const pow = this.pow || 0; if (!inp.shootHeld) this.pow = 0;
    const zA = () => { const dz = inp.dir.z; if (Math.abs(dz) > .15) return Math.sign(dz) * lerp(2, 3, Math.abs(dz)); const g = this.teams[1].players.find(q => q.gk && q.up); return g ? -Math.sign(g.pos.z - p.pos.z * .1 || rnd(-1, 1)) * 2.4 : 0; };
    if (own && p.free && p.queued) { const k = p.queued; p.queued = null; if (this.clock - k.at < .45) k.fn(); } // pressed a moment too early still counts
    this.aimShot = own && inp.shootHeld && Math.hypot(F.hx * t.dir - p.pos.x, p.pos.z) < 40 ? { z: zA(), pow: clamp(pow, .12, 1) } : null;
    const act = (fn) => { if (own && p.free) fn(); else if (!theirs) p.queued = { at: this.clock, fn: () => { if (p === this.active && p.free) fn(); } }; };
    if (inp.pass) { if (theirs) { if (p.free && Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z) < 2.6) this.tackle(p); } else act(() => { const m = this.bestPass(p, aim); m ? this.pass(p, m.to, false, m.mate, 0, false, m.f) : this.pass(p, V(p.pos.x + aim.x * 14, 0, p.pos.z + aim.z * 14), false); }); }
    if (inp.lob) act(() => { const c = this.crossTo(p, aim); if (c) return this.pass(p, c.to, true, c.mate, 1); const m = this.bestPass(p, aim); m ? this.pass(p, m.to.addScaledVector(V(t.dir, 0, 0), 2), true, m.mate) : this.pass(p, V(p.pos.x + aim.x * 26, 0, p.pos.z + aim.z * 26), true); });
    if (rel) act(() => this.shoot(p, clamp(pow, .12, 1), zA()));
    if (p.free && !own || p.free && (inp.elbow || inp.fly)) { if (inp.slide && !own) this.slide(p, mv ? aim : null); else if (inp.elbow) this.strike(p); else if (inp.fly) this.fly(p, mv ? aim : null); }
  }

  /** team-mates in the order Q goes through them: first to the ball, the stick may point at somebody */
  ranked(p, dir) { const f = q => this.reachScore(q) + (q !== p && dir.lengthSq() > .1 ? (1 - ((q.pos.x - p.pos.x) * dir.x + (q.pos.z - p.pos.z) * dir.z) / (Math.hypot(q.pos.x - p.pos.x, q.pos.z - p.pos.z) || 1)) * .45 : 0); return p.team.players.filter(q => q.up && !q.gk).map(q => [q, f(q)]).sort((x, y) => x[1] - y[1]).slice(0, 4).map(q => q[0]); }
  /** pass key held without the ball: get goal-side of the man on the ball, stay with him, tackle when he is in reach */
  hunt(p, inp, mv) {
    const o = this.ball.owner, B = this.ball.pos, gx = -p.team.dir * F.hx, d = Math.hypot(o.pos.x - p.pos.x, o.pos.z - p.pos.z), T = clamp(d / 8, 0, .8), ax = gx - o.pos.x, az = -o.pos.z, l = Math.hypot(ax, az) || 1, off = d > 3 ? 1.3 : .75, x = o.pos.x + o.vel.x * T + ax / l * off, z = o.pos.z + o.vel.z * T + az / l * off;
    const dx = x - p.pos.x, dz = z - p.pos.z, e = Math.hypot(dx, dz) || 1, sp = Math.min(p.maxSpeed(p.stam > .03 && (d > 2.4 || inp.sprint)), e * 6 + Math.hypot(o.vel.x, o.vel.z) * .5); p.want.set(dx / e * sp, 0, dz / e * sp); if (mv) p.want.addScaledVector(inp.dir, 1.6); p.face = Math.atan2(B.x - p.pos.x, B.z - p.pos.z);
    if (p.cool <= 0 && Math.hypot(B.x - p.pos.x, B.z - p.pos.z) < 1.35) this.tackle(p);
  }

  // ---------------- violence ----------------
  target(p, range, cone = 1.2) { let b = null, s = 1e9; for (const o of p.team.id > 1 ? this.all : p === this.active && !this.bot ? [...this.opp(p.team).players, ...this.tr.men] : this.opp(p.team).players) if (o.up && !o.act?.getup && o.team.id !== 4) { const dx = o.pos.x - p.pos.x, dz = o.pos.z - p.pos.z, d = Math.hypot(dx, dz); if (d > range) continue; const a = Math.abs(angDiff(p.yaw, Math.atan2(dx, dz))); if (a > cone) continue; const q = d + a * 1.2; if (q < s) { s = q; b = o; } } return b; }
  slide(p, aim) {
    const b = this.ball, user = p === this.active && !this.bot; if (aim) p.yaw = Math.atan2(aim.x, aim.z);
    const o = this.target(p, user ? 4.6 : 5, .75), sp = clamp(Math.hypot(p.vel.x, p.vel.z) * 1.2, 8.4, 10), px = p.pos.x, pz = p.pos.z; let tx, tz;
    const meet = (qx, qz, vx, vz) => { let T = .3; for (let i = 0; i < 5; i++) { const need = Math.max(.1, Math.hypot(qx + vx * T - px, qz + vz * T - pz) - .85); T = clamp(-Math.log(Math.max(.2, 1 - need * .75 / sp)) / .75, .13, .85); } tx = qx + vx * T; tz = qz + vz * T; }; // the leading foot arrives where the victim will be
    if (o) meet(o.pos.x, o.pos.z, o.vel.x, o.vel.z); else if (Math.hypot(b.pos.x - px, b.pos.z - pz) < 5) meet(b.pos.x, b.pos.z, b.vel.x, b.vel.z);
    if (tx !== undefined) { const d = angDiff(p.yaw, Math.atan2(tx - px, tz - pz)); if (Math.abs(d) < 1.1) p.yaw += d + (user ? 0 : rnd(-.1, .1) * (1.3 - this.cfg.diff)); }
    p.do('slide'); p.vel.set(Math.sin(p.yaw) * sp, 0, Math.cos(p.yaw) * sp); p.stam = Math.max(0, p.stam - .15); this.sound.at(p.pos).slide();
  }
  // clean standing tackle: a quick foot at the ball, no blood
  tackle(p) {
    const b = this.ball, o = b.owner; const a = Math.atan2(b.pos.x - p.pos.x, b.pos.z - p.pos.z), d = Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z); if (d < 2.6) p.yaw += angDiff(p.yaw, a);
    const user = p === this.active && !this.bot, back = o ? ((p.pos.x - o.pos.x) * Math.sin(o.yaw) + (p.pos.z - o.pos.z) * Math.cos(o.yaw)) / (Math.hypot(p.pos.x - o.pos.x, p.pos.z - o.pos.z) || 1) < -.5 : false, D = this.skillOf(p.team);
    p.do('pass', { tk: (user ? .96 : .5 + .38 * D) - Math.max(0, (o?.skill || .8) - .7) * .5 - (back ? .14 : 0) > Math.random() ? 1 : -1 }); p.cool = Math.max(p.cool, user ? .45 : .7); if (d < 2.6) { const s = clamp(d * 3, 2, 6); p.vel.set(Math.sin(p.yaw) * s + (o ? o.vel.x * .5 : 0), 0, Math.cos(p.yaw) * s + (o ? o.vel.z * .5 : 0)); } this.sound.at(p.pos).whoosh();
  }
  strike(p) { p.stam = Math.max(0, p.stam - .14); const o = this.target(p, 2.1, 2.4), hb = Math.random() < .3; const tgt = o; if (o) p.yaw = Math.atan2(o.pos.x - p.pos.x, o.pos.z - p.pos.z); p.do(hb ? 'headbutt' : 'elbow', { tgt, reach: hb ? .62 : .56, at: .2 }); const s = o ? clamp(Math.hypot(o.pos.x - p.pos.x, o.pos.z - p.pos.z) * 3.4, 1, 6) : 2; p.vel.set(Math.sin(p.yaw) * s + (o ? o.vel.x * .7 : 0), 0, Math.cos(p.yaw) * s + (o ? o.vel.z * .7 : 0)); this.sound.at(p.pos).whoosh(); }
  fly(p, aim) { if (p.stam < .3) { if (p === this.active && !this.bot && this.clock > (this.hintF || 0)) { this.hintF = this.clock + 6; this.hud.feed(`${p.name} hat keine Puste für den Sprungtritt.`); } return; } if (aim) p.yaw = Math.atan2(aim.x, aim.z); const o = this.target(p, 5.5, .8); if (o) { const T = .35; p.yaw = Math.atan2(o.pos.x + o.vel.x * T - p.pos.x, o.pos.z + o.vel.z * T - p.pos.z); } const sp = Math.max(6.4, Math.hypot(p.vel.x, p.vel.z)); p.do('flykick', { tgt: o, reach: 1.02, at: .34 }); p.vel.set(Math.sin(p.yaw) * sp, 0, Math.cos(p.yaw) * sp); p.stam = Math.max(0, p.stam - .3); this.sound.at(p.pos).whoosh(); }
  stagger(p, d) { if (p.free) { p.do('stagger'); p.vel.multiplyScalar(.5); } }
  action(p, dt) {
    const a = p.act; if (!a) return; const b = this.ball, T = a.t;
    if (a.tk && !a.done.tk && T > .05 && T < .34) { // the foot stays out for a third of a second and follows the ball
      const q = b.owner, dx = b.pos.x - p.pos.x, dz = b.pos.z - p.pos.z, d = Math.hypot(dx, dz) || 1; if (q && q.team !== p.team && !b.held && this.clock > (b.safe || 0)) { p.yaw += angDiff(p.yaw, Math.atan2(dx, dz)) * Math.min(1, dt * 12); const s = Math.min(6.5, d * 5); p.vel.x = lerp(p.vel.x, dx / d * s + q.vel.x * .55, Math.min(1, dt * 10)); p.vel.z = lerp(p.vel.z, dz / d * s + q.vel.z * .55, Math.min(1, dt * 10));
        if (d < 1.3) { a.done.tk = 1; if (a.tk > 0) { b.owner = p; b.lastTeam = p.team; b.last = p; const mine = p === this.active && !this.bot; b.safe = this.clock + (mine ? 1.3 : .8); b.shot = null; q.team.recv = null; q.cool = mine ? 1.2 : .8; this.sound.at(b.pos).kick(.15); if (Math.random() < .35) this.stagger(q); } else this.sound.at(b.pos).touch(); } }
      else if (!q && a.tk > 0 && d < 1.15 && b.pos.y < .7 && b.last?.team !== p.team && this.state === 'play') { a.done.tk = 1; b.owner = p; b.lastTeam = p.team; b.last = p; b.safe = this.clock + .5; b.shot = null; p.team.recv = null; this.opp(p.team).recv = null; this.sound.at(b.pos).kick(.15); } } // he plays it away and the foot is already there
    if (a.fire && !a.done.f && T >= a.fire) { a.done.f = 1; if (a.any) a.fn(); else if (b.owner === p || (!b.owner && Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z) < 1.4 && b.pos.y < 1.4)) { p.holding = false; a.fn(); } }
    if (a.tgt?.up && T < a.at) { // close the distance so that bone meets bone
      const o = a.tgt, dx = o.pos.x - p.pos.x, dz = o.pos.z - p.pos.z, d = Math.hypot(dx, dz) || 1, k = clamp(dt / Math.max(dt, a.at - T), 0, 1); if (d < 5) { const e = clamp((d - a.reach) * k, -.09, .16); p.pos.x += dx / d * e; p.pos.z += dz / d * e; p.yaw += angDiff(p.yaw, Math.atan2(dx, dz)) * Math.min(1, dt * 14); } }
    const s = Math.sin(p.yaw), c = Math.cos(p.yaw), hit = (x, z, r, type) => { const lx = x - p.pos.x, lz = z - p.pos.z, ll = lx * lx + lz * lz || 1; for (const o of this.cast) { if (o === p || a.done[o.name] || o.gone || o.state === 'out' || o.leave || o.v || p.team.id > 1 && o.team.id > 1) continue; if (o.team === p.team && !(o.state === 'play')) continue; const k = clamp(((o.pos.x - p.pos.x) * lx + (o.pos.z - p.pos.z) * lz) / ll, .3, 1); if (Math.hypot(o.pos.x - p.pos.x - lx * k, o.pos.z - p.pos.z - lz * k) < r) { a.done[o.name] = 1; if (o.team === p.team) { if (type !== 'slide' || b.owner === o || !this.bot && (o === this.active || p === this.active) || Math.random() < .75) continue; } if (type === 'slide' && o.state === 'play') (a.near ??= []).push({ o, t: T }); else this.hit(p, o, type); } } };
    if (a.near?.length) this.slideIn(p, a, dt);
    if (a.name === 'slide') {
      if (T > .05 && T < .85) { const fx = p.pos.x + s * .85, fz = p.pos.z + c * .85; hit(fx, fz, .62, 'slide');
        if (!a.done.ball && b.pos.y < .7 && !b.held && Math.hypot(b.pos.x - fx, b.pos.z - fz) < .75) { a.done.ball = 1; const o = b.owner; if (o && o.team === p.team) return; b.kick(V(s * 8 + rnd(-2, 2), rnd(.5, 2), c * 8 + rnd(-2, 2)), null, p); b.free = .15; if (o) o.cool = .6; this.sound.at(this.ball.pos).kick(.3); } }
      if (T > .3 && !a.done.sc) { a.done.sc = 1; const l = Math.hypot(p.vel.x, p.vel.z) * .5; this.blood.scuff(p.pos.x + s * l * .4, p.pos.z + c * l * .4, p.yaw, l + 1); this.blood.mud(p.av, 'lthigh', 3); this.blood.mud(p.av, 'lshin', 2); }
      if (T > .9 && !a.done.any && !a.done.ball) a.rate = .62; // whoever misses stays down longer
    } else if (a.name === 'elbow' && T > .15 && T < .3) hit(p.pos.x + s * .55, p.pos.z + c * .55, .62, 'elbow');
    else if (a.name === 'headbutt' && T > .16 && T < .3) hit(p.pos.x + s * .5, p.pos.z + c * .5, .6, 'headbutt');
    else if (a.name === 'flykick' && T > .12 && T < .62) hit(p.pos.x + s * .75, p.pos.z + c * .75, .7, 'flykick');
    else if (a.name === 'flykick' && T > .6) { p.fall(p.vel.clone().setY(-2.2), .9); p.downT = .5; p.pooled = true; p.blendRate = 24; const R = p.rag; for (const i of [10, 11, 13, 14]) R.v[i].y += .9; } // nobody lands a flying kick on his feet: hip and back take it
  }
  /** he is going to be hit: the slide closes in, and the foul happens when the boot really meets a leg */
  slideIn(p, a, dt) {
    const leg = p.capsules(); a.near = a.near.filter(n => {
      const o = n.o; if (!o.up) return false; const q = o.capsules(); let d = 9, L = 'L', at = null; for (const i of [3, 5]) for (const j of [3, 5]) { const e = segs(leg[i].a, leg[i].b, q[j].a, q[j].b) - (i === 5 ? .02 : 0); if (e < d) { d = e; L = j === 3 ? 'L' : 'R'; at = sB.clone(); u1.copy(sB).sub(sA); } }
      const w = a.t - n.t; if (d < .15 || w > .24) { const k = o.team === p.team ? .8 : .55; this.hit(p, o, 'slide', L, at); p.vel.multiplyScalar(k); return false; } // the leg takes the speed out of the slide
      const l = Math.hypot(u1.x, u1.z) || 1, m = Math.min(.09, Math.max(0, d - .1) * clamp(dt / Math.max(dt, .2 - w), 0, 1)); p.pos.x += u1.x / l * m; p.pos.z += u1.z / l * m; return true;
    });
  }
  /** wet pitch: boots churn it up, whoever slides or falls takes it home on his shirt */
  mire(dt) {
    const add = (M, k, a) => { M[k] += Math.max(0, .85 - M[k]) * Math.min(1, a); }; // the dirtier, the slower
    for (const p of this.all) {
      if (p.gone) continue; const M = p.av.mud.value, sp = Math.hypot(p.vel.x, p.vel.z), x = p.pos.x, z = p.pos.z;
      if (p.state === 'rag') { const R = p.rag, c = R.p[1], g = R.p[0], v = R.v[0].length(), low = c.y < .34 && g.y < .3; if (!low) continue; const up = R.faceUp ? 'y' : 'z', m = mudAt(g.x, g.z); if (!p.splat) { p.splat = true; add(M, up, .3 + m * .2); add(M, 'x', .12); soak(g.x, g.z, .5, 1, .3); this.blood.dirt(t1.set(c.x, .08, c.z), t2.set(R.v[1].x * .2, .8, R.v[1].z * .2), 44, 3, .25 + m); this.sound.at(p.pos).splash(.6); } if (v > .8) { add(M, up, v * dt * (.06 + .08 * m)); soak(g.x, g.z, .3, 1, dt * v * .3); } continue; }
      if (p.act?.name === 'slide') { const T = p.act.t; if (T > .16 && T < 1 && sp > 1) { const m = mudAt(x, z), k = dt * sp; add(M, 'x', k * (.08 + .08 * m)); add(M, 'y', k * (.065 + .06 * m)); soak(x, z, .24, 1, k * 1.1); const s = Math.sin(p.yaw), c = Math.cos(p.yaw); this.blood.dirt(t1.set(x + s * .55, .05, z + c * .55), t2.set(s * .7, .7, c * .7), Math.ceil(k * 70), 2 + sp * .36, .3 + m); if (!p.act.done.wet) { p.act.done.wet = 1; this.sound.at(p.pos).splash(1); } } continue; }
      const f = p.phase * 2 | 0; if (f === p.ff || sp < 2.4) continue; p.ff = f; const m = mudAt(x, z), side = f ? .09 : -.09; soak(x + Math.cos(p.yaw) * side, z - Math.sin(p.yaw) * side, .17, 1, .02 + sp * .006); M.x = Math.min(.8, M.x + .0009 + m * .005 * (sp / 7)); if (sp > 4.5) { M.y = Math.min(.45, M.y + m * .0012); this.blood.dirt(t1.set(x, .04, z), t2.set(-p.vel.x / sp * .5, .7, -p.vel.z / sp * .5), 2 + (sp > 6.5 ? 2 : 0), 1.7, .25 + m); }
      p.splat = false;
    }
  }
  /** who is in whose way: everybody close to a falling or lying player becomes an obstacle for his ragdoll */
  bodies() {
    for (const o of this.cast) { if (o.state !== 'rag' || o.gone) continue; const R = o.rag; R.obs.length = 0; if (R.still > 1.2) continue; for (const p of this.cast) { if (p === o || p.gone) continue; const dx = p.pos.x - o.pos.x, dz = p.pos.z - o.pos.z; if (dx * dx + dz * dz < 3.6) R.obs.push(...p.capsules()); } }
    const b = this.ball, B = b.pos; if (b.held || B.y > .7) return; // the ball rolls off bodies instead of into them
    for (const o of this.cast) { if (o.state === 'play' || o.gone) continue; const dx = o.pos.x - B.x, dz = o.pos.z - B.z; if (dx * dx + dz * dz > 1.7) continue; for (const c of o.capsules()) { segs(B, B, c.a, c.b); u1.copy(B).sub(sB); const r = b.r + c.r, d = u1.length(); if (d >= r || d < 1e-4) continue; u1.divideScalar(d); if (u1.y < .5) u1.setY(0).normalize(); B.addScaledVector(u1, Math.min(r - d, .05)); const n = b.vel.dot(u1); if (n < 0) b.vel.addScaledVector(u1, -n * 1.35); } }
  }
  hit(p, o, type, side, at) {
    const s = Math.sin(p.yaw), c = Math.cos(p.yaw), rx = p.vel.x - o.vel.x, rz = p.vel.z - o.vel.z, rel = Math.hypot(rx, rz), behind = o.vel.x * s + o.vel.z * c > 2 || Math.cos(o.yaw - p.yaw) > .5;
    let sev = { slide: .3, elbow: .46, headbutt: .55, flykick: .6 }[type] + rel / 22 + (behind ? .1 : 0) + rnd(-.1, .22); if (o.state === 'rag') sev *= .7; sev = clamp(sev, .15, 1.3);
    const B = this.blood, b = this.ball, dir = V(s, .35, c), user = p === this.active || o === this.active; p.team.stats.fouls++; p.fouls = (p.fouls || 0) + 1; const learnt = this.rookie !== undefined && p === this.active && !this.bot && o.team !== p.team; if (learnt) this.rookie = undefined; const had = b.owner === o; if (had) { b.owner = null; if (b.held) { b.held = false; o.holding = false; } b.vel.set(o.vel.x * .9 + rnd(-3, 3), rnd(.5, 2), o.vel.z * .9 + rnd(-3, 3)); b.free = 0; } // the ball runs on, it is not a present for the fouler
    o.team.heat = Math.min(4, (o.team.heat || 0) + sev); p.act && (p.act.done.any = 1);
    const dmg = sev * 31 / o.tough * (this.brawl ? .55 : 1); o.health -= dmg; if (this.brawl) p.bh = (p.bh || 0) + 1; o.bleed = Math.min(1, o.bleed + sev * .5); let pos = V(), hurtLeg = null;
    if (type === 'slide') { const L = side || (Math.random() < .5 ? 'L' : 'R'); if (at) pos.copy(at); else { o.bonePos(L + '_Calf', pos); pos.y = Math.max(.15, pos.y - .15); } o.legs = Math.min(1, o.legs + sev * .3); const X = L === 'L' ? 11.5 : -11.5; B.paint(o.av, L === 'L' ? 'lshin' : 'rshin', 80 + sev * 90, 2 + sev * 3, [X, 30, 6]); B.paint(o.av, L === 'L' ? 'lshin' : 'rshin', 60, 1 + sev * 2); if (sev > .6) B.paint(o.av, L === 'L' ? 'lthigh' : 'rthigh', 60 + sev * 40, 1 + sev); hurtLeg = L; B.burst(pos, dir, 14 + sev * 60, 3 + sev * 3); B.paint(p.av, 'rshin', 90, 2); }
    else { o.bonePos('Head', pos); pos.y += .02; pos.x -= s * .1; pos.z -= c * .1; const m = Math.random() < .5 ? -1 : 1; B.paint(o.av, 'face', 110 + sev * 130, 2 + sev * 2, Math.random() < .55 ? [0, 164, 13] : [m * 4, 171, 9]); B.paint(o.av, 'torso', 50 + sev * 70, 2 + sev * 4, [rnd(-6, 6), 141, 12]); B.burst(pos, dir, 26 + sev * 90, 3.5 + sev * 3); B.paint(p.av, type === 'elbow' ? 'rarm' : type === 'headbutt' ? 'face' : 'rshin', 90, 2); if (type === 'flykick') B.paint(o.av, 'torso', 130, 2, [rnd(-5, 5), 130, 13]); }
    this.sound.at(o.pos).crunch(sev); this.sound.at(o.pos).scream(sev); this.stadium.excite = Math.max(this.stadium.excite, sev * .8); this.sound.roar(clamp((sev - .45) * .5, 0, .35), .5 + sev * .6);
    const ko = o.health <= 0 || sev > 1.15 && Math.random() < .22; this.shake = Math.max(this.shake || 0, user ? sev * .5 : sev * .2);
    o.jolt(s * (type === 'slide' ? -1.5 : 3 + sev * 3), c * (type === 'slide' ? -1.5 : 3 + sev * 3)); if (type !== 'slide') p.jolt(-s * 1.5, -c * 1.5);
    if (!ko && sev < .42 && type === 'slide' && Math.random() < .4 && o.state === 'play') this.stagger(o); else {
      this.hitstop = Math.max(this.hitstop || 0, .03 + sev * .04); const vel = o.vel.clone(); if (o.state !== 'rag') o.fall(vel, 1 + sev * 1.7); o.downT = Math.max(o.downT, 1 + sev * 1.7); const R = o.rag, I = (i, x, y, z) => R.v[i].add(t1.set(x, y, z)), k = 2 + rel * .42 + sev * 1.6;
      if (type === 'slide') { const F1 = hurtLeg === 'L' ? [11, 10, 14, 13] : [14, 13, 11, 10], g2 = rnd(.3, .6); I(F1[0], s * k * 1.35, 1.7 + sev * 2.6, c * k * 1.35); I(F1[1], s * k * .8, 1.2 + sev, c * k * .8); I(F1[2], s * k * g2, 1 + sev * g2, c * k * g2); I(F1[3], s * k * g2 * .6, .6 + sev * .5, c * k * g2 * .6); R.guard = F1[0]; I(1, -s * 1.2, .8 + sev, -c * 1.2); I(0, 0, 1.2 + sev * 1.5, 0); I(2, -s * 1.5, .5, -c * 1.5); const tw = rnd(-2, 2); I(3, c * tw, 0, -s * tw); I(6, -c * tw, 0, s * tw); }
      else { R.guard = 2; R.knee = [rnd(.12, .22), rnd(.12, .22)]; const h = type === 'flykick' ? .75 : 1; I(2, s * k * .8 * h, .3 + sev * .3, c * k * .8 * h); for (const i of [1, 3, 6]) I(i, s * k * (type === 'flykick' ? 1 : .55), .2 + sev * .4, c * k * (type === 'flykick' ? 1 : .55)); I(0, s * k * (type === 'flykick' ? .9 : .25), .6, c * k * (type === 'flykick' ? .9 : .25)); const tw = rnd(1, 3) * (Math.random() < .5 ? -1 : 1); I(3, c * tw, 0, -s * tw); I(6, -c * tw, 0, s * tw); }
      o.pooled = false; R.dead = o.koed || ko; p.look = o; p.lookT = rnd(1.6, 2.6);
    }
    if (ko && !o.koed) { o.koed = true; o.koSev = sev; p.team.stats.ko++; p.kos = (p.kos || 0) + 1; this.regroup(o.team); }
    if (!o.koed && o.team !== p.team && p.team.id < 2 && Math.random() < (o.team.id && !this.bot ? .8 : .55)) { o.grudge = p; o.grudgeT = 16; const pal = this.near(o, o.team, 14)[0]; if (pal && Math.random() < .12 * pal.anger * this.cfg.aggr * 1.5) { pal.grudge = p; pal.grudgeT = 7; } }
    const line = pick(LINES[type]).replace('{a}', p.name).replace('{v}', o.name); this.hud.feed(line); if (learnt) this.onLearnt?.(); if (o.koed && !o.koSaid) { o.koSaid = 1; this.hud.feed(pick(LINES.ko).replace('{v}', o.name), 1); this.sound.ooh(); if (user) this.hud.big(pick(['K.O.!', 'BEINBRUCH!', 'AUS DIE MAUS!', 'KRANKENHAUS!']), `${p.name} erledigt ${o.name}`, 2.2); }
    if (this.cfg.slowmo && this.slowCool <= 0 && sev > (user ? .85 : 1.05) || this.cfg.slowmo && ko && user && this.slowCool < 8) { this.slowCool = user ? 20 : 30; this.onBrutal?.(p, o, sev); }
    this.tr.onHit(p, o, type, sev, ko);
  }
  downed(p, dt) {
    if (p.state !== 'rag') { if (p.up && p.bleed > .25 && p.health < 65 && Math.random() < dt * p.bleed * 1.6) { p.bonePos(p.legs > .3 ? 'R_Calf' : 'Head', t1); this.blood.burst(t1, V(0, -.2, 0), 2, .3); } p.bleed = Math.max(0, p.bleed - dt * .012); return; }
    p.downT -= dt; if (!p.pooled && p.rag.still > .25 && p.bleed > .3) { p.pooled = true; const i = p.legs > .45 && Math.random() < .6 ? 11 : 2, q = p.rag.p[i]; this.blood.pool(q.x, q.z, (.35 + p.bleed * .5) * (p.koed ? 1.7 : 1)); }
    if (p.koed) { if (p.rag.still > .6 || p.downT < -3) { p.state = 'out'; p.out = true; if (p.gk) this.keeperFor(p.team); } } else if (p.downT <= 0 && p.rag.still > .15 || p.downT < -3) p.getUp();
  }
  separate(dt) {
    for (const o of this.cast) { if (o.gone || o.state === 'play' || o.rag.t < .5) continue; const h = o.rag.p[1], g = o.rag.p[0]; for (const p of this.cast) { if (!p.up || p.act?.name === 'slide' || p.act?.getup || p.act?.name === 'flykick') continue; const lx = h.x - g.x, lz = h.z - g.z, k = clamp(((p.pos.x - g.x) * lx + (p.pos.z - g.z) * lz) / (lx * lx + lz * lz || 1), -.9, 1.35), dx = p.pos.x - g.x - lx * k, dz = p.pos.z - g.z - lz * k, d = Math.hypot(dx, dz); if (d > .42 || d < 1e-3) { continue; }
      const sp = Math.hypot(p.vel.x, p.vel.z), m = (.42 - d) * Math.min(1, dt * 14); p.pos.x += dx / d * m; p.pos.z += dz / d * m; if (sp > 4.5 && p.trip !== o) { p.trip = o; if (p.free && Math.random() < .1) { p.fall(p.vel.clone().multiplyScalar(.8).setY(.9), .7); p.pooled = true; this.sound.at(p.pos).thud(4); this.hud.feed(`${p.name} stolpert über ${o.name}.`); if (this.ball.owner === p) { const b = this.ball; b.owner = null; b.held = false; p.holding = false; b.vel.copy(p.vel); } } else p.jolt(p.vel.x * .3, p.vel.z * .3); } } } // round the bodies on the ground, or over them
    const A2 = this.cast; for (let i = 0; i < A2.length; i++) { const a = A2[i]; if (!a.up || a.v) continue; for (let j = i + 1; j < A2.length; j++) { const b = A2[j]; if (!b.up || b.v) continue; const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d2 = dx * dx + dz * dz; if (d2 > .36 || d2 < 1e-6) continue; const d = Math.sqrt(d2), m = (.6 - d) * .5, nx = dx / d, nz = dz / d; if (a.act?.name === 'slide' || b.act?.name === 'slide') continue; { const r = (a.vel.x - b.vel.x) * nx + (a.vel.z - b.vel.z) * nz; if (r > .4 && a.team !== b.team && !a.act && !b.act) { const k = r * .22; a.vel.x -= nx * k; a.vel.z -= nz * k; b.vel.x += nx * k; b.vel.z += nz * k; const j = Math.min(2.6, r * .5); a.jolt(-nx * j, -nz * j); b.jolt(nx * j, nz * j); if (r > 2.2 && (this.shoveT || 0) < this.clock) { this.shoveT = this.clock + .25; this.sound.at(a.pos).thud(1.5 + r * .35); } } } /* shoulder against shoulder: both feel it, and nobody runs through anybody */ a.pos.x -= nx * m; a.pos.z -= nz * m; b.pos.x += nx * m; b.pos.z += nz * m;
      const rv = (a.vel.x - b.vel.x) * nx + (a.vel.z - b.vel.z) * nz; if (rv > 6.8 && a.team !== b.team && this.state === 'play') { const w = Math.hypot(a.vel.x, a.vel.z) > Math.hypot(b.vel.x, b.vel.z) ? b : a; if (w.free && Math.random() < .5) { this.sound.at(w.pos).thud(5); if (rv > 9.5 && Math.random() < .5) { w.fall(w.vel.clone().add(t1.set(nx * (w === b ? 3 : -3), .8, nz * (w === b ? 3 : -3))), .8); w.pooled = true; } else this.stagger(w); if (this.ball.owner === w) { const b = this.ball; b.owner = null; b.held = false; w.holding = false; b.vel.copy(w.vel); } } } } }
  }

  // ---------------- AI ----------------
  // where the ball will be: one shared physics rollout per tick (same constants as ball.js), 0.1 s apart
  track() {
    const b = this.ball, P = this.path ??= Array.from({ length: 46 }, () => V()); let x = b.pos.x, y = b.pos.y, z = b.pos.z, vx = b.vel.x, vy = b.vel.y, vz = b.vel.z; const h = .02;
    for (let i = 0; i < 46; i++) { P[i].set(x, y, z); for (let k = 0; k < 5; k++) { const sp = Math.hypot(vx, vy, vz), d = y > .13 ? Math.exp(-.0125 * sp * h) : 1; vy -= 9.81 * h; vx *= d; vy *= d; vz *= d; x += vx * h; y += vy * h; z += vz * h; if (y < .112) { y = .112; if (vy < -1.1) { vy *= WX.wet ? -.5 : -.58; vx *= .84; vz *= .84; } else { vy = 0; const H = Math.hypot(vx, vz), n = Math.max(0, H - (WX.wet ? 1.35 + H * .13 : 1.9 + H * .16) * h); if (H > 0) { vx *= n / H; vz *= n / H; } } } if (Math.abs(x) > F.bx - .11) { x = Math.sign(x) * (F.bx - .11); vx *= -.62; } if (Math.abs(z) > F.bz - .11) { z = Math.sign(z) * (F.bz - .11); vz *= -.62; } } }
  }
  meet(p) { // first moment this player can reach the ball at playable height
    const P = this.path, sp = p.maxSpeed(true) * .94, top = p.team.recv === p ? p.air > this.clock ? 2.2 : 1.85 : 1.25; let hit = 45; for (let i = 0; i < 46; i++) { const q = P[i]; if (q.y > top) continue; if (Math.max(0, Math.hypot(q.x - p.pos.x, q.z - p.pos.z) - .5) / sp <= i * .1) { hit = i; break; } } this.meetT = hit * .1; return P[hit];
  }
  predict(p) { const q = this.meet(p); return t3.set(clamp(q.x, -F.bx + .6, F.bx - .6), 0, clamp(q.z, -F.bz + .6, F.bz - .6)); }
  eta(p) { this.meet(p); return this.meetT; }
  reachScore(p) { const b = this.ball, side = (p.pos.x - b.pos.x) * p.team.dir > 1 ? .7 : 0; return (b.owner ? Math.hypot(b.pos.x + b.vel.x * .3 - p.pos.x, b.pos.z + b.vel.z * .3 - p.pos.z) / 7 : this.eta(p)) + side + p.legs; } // seconds, being beaten costs extra
  best(t) { let b = null, s = 1e9; for (const p of t.players) if (p.up && !p.gk && !p.act?.getup) { const q = this.reachScore(p); if (q < s) { s = q; b = p; } } return b; }
  chase(p, k) { const q = this.predict(p), dx = q.x - p.pos.x, dz = q.z - p.pos.z, d = Math.hypot(dx, dz) || 1, sp = p.maxSpeed(d > 2.5) * k; p.want.set(dx / d * Math.min(sp, d * 5), 0, dz / d * Math.min(sp, d * 5)); }
  go(p, x, z, sprint, slow = 1) { const dx = clamp(x, -54, 54) - p.pos.x, dz = clamp(z, -35.5, 35.5) - p.pos.z, d = Math.hypot(dx, dz); if (d < .5) { p.want.set(0, 0, 0); return; } const sp = p.maxSpeed(sprint) * slow, s = Math.min(sp, d * 1.6); p.want.set(dx / d * s, 0, dz / d * s); }
  plan(dt) {
    const fast = this.bot ? 1 : .84 + .2 * this.cfg.diff + Math.max(0, this.cfg.diff - .5) * .1, men = this.teams.map(t => this.fit(t).length); for (const t of this.teams) { const extra = 1 + clamp((men[1 - t.id] - men[t.id] - 1) * .025, 0, .08); t.heat = Math.max(0, (t.heat || 0) - dt * .05); for (const p of t.players) p.fast = (t.id ? fast : 1) * extra; } // the smaller side runs for its life
    for (const t of this.teams) { t.att = (t.att ?? .5) + ((this.ball.lastTeam === t ? 1 : 0) - (t.att ?? .5)) * Math.min(1, dt * .75); t.deep = 20; for (const o of this.opp(t).players) if (o.up && !o.gk) t.deep = Math.min(t.deep, o.pos.x * t.dir); }
    this.track(); const b = this.ball; for (const t of this.teams) this.boxRuns(t); for (const t of this.teams) { const own = b.owner?.team === t; t.c = []; if (!own) { t.c = t.players.filter(p => p.up && !p.gk && !p.act?.getup && (this.bot || p !== this.active)).map(p => [p, b.owner ? Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z) + p.legs * 4 : this.eta(p) * 7 + p.legs * 2]).sort((x, y) => x[1] - y[1]).slice(0, 2).map(x => x[0]); if (b.owner && b.owner.gk && b.held) t.c = []; } if (b.owner && b.owner.team !== t) t.recv = null; if (t.recv && (!t.recv.up || b.shot || !b.owner && b.free < -.3 && (t.recv.gk || Math.hypot(b.vel.x, b.vel.z) < 1.5))) t.recv = null; }
  }
  // somebody has the ball out wide: near post, penalty spot, far post and the edge of the box get manned
  boxRuns(t) {
    const b = this.ball, d = t.dir, o = b.owner; if (o ? o.team === t && b.pos.x * d > 20 && Math.abs(b.pos.z) > 12 : t.boxT > this.clock && b.lastTeam === t) { if (o) t.boxT = this.clock + 1.8; else return; } else { t.box = null; return; }
    const s = Math.sign(b.pos.z), k = smooth(22, 38, b.pos.x * d), free = t.players.filter(p => p.up && !p.gk && p !== o && p.base[0] > -.4), sp = [[45.5, s * 3.5], [41.5, -s], [44.5, -s * 6.5], [34, s * 4]]; t.box = new Map();
    for (const [x, z] of sp) { let q = null, e = 1e9; for (const p of free) if (!t.box.has(p)) { const l = Math.hypot(p.pos.x * d - x, p.pos.z - z) - p.base[0] * 6; if (l < e) { e = l; q = p; } } if (q) t.box.set(q, [lerp(Math.min(x, 35), x, k) + Math.sin(this.clock * 2.1 + q.idx * 2) * 1.6, z]); } // never quite still, that loses the marker
  }
  ai(p, dt, live) {
    if (p.leave && p.state === 'play' && !p.gone) return this.tr.off(p); if (!p.up || p.gone) return; const b = this.ball, t = p.team, op = this.opp(t); p.face = Math.atan2(b.pos.x - p.pos.x, b.pos.z - p.pos.z); p.strafe = false; const foul = (t.id && !this.bot ? .6 + this.cfg.diff : 1) * (1 + .22 * (t.heat || 0)) * (this.tr.on && this.tr.ref.koed || this.tr.side === t.id ? 1.3 : 1); // no whistle to fear
    if (!live) { p.want.set(0, 0, 0); return; } if (p.act) return; if (this.state === 'brawl') return this.tr.brawler(p, dt); if (this.state === 'set' && !p.gk) return this.setAI(p);
    if (this.state === 'goal' && p === this.scorer) { p.wing = this.stT < 1.9 && this.stT > .35; if (this.stT < 1.9) this.go(p, t.dir * 49, Math.sign(p.pos.z || 1) * 30, true); else { p.want.set(0, 0, 0); if (p.free) p.do(p.cheered ? 'cheer2' : 'cheerKnee'), p.cheered = 1; } return; }
    if (this.state === 'goal') { // scorers' team runs to him, everyone in his own way; the others take it badly
      const s = this.scorer, late = this.stT > .15 + (p.idx * .37 % 1) * .7; p.want.set(0, 0, 0); if (!late) return;
      if (t === this.conceded) { if (p.free && !p.cheered) { const k = (p.idx * 7 + this.teams[0].score + this.teams[1].score) % 4; if (k < 3 || p.gk) { p.cheered = 1; p.do(p.gk || k === 1 ? 'bent' : 'sad'); } } else if (p.free && !p.gk) this.go(p, p.base[0] * 12 * t.dir, p.base[1] * 22, false), p.want.multiplyScalar(.28); return; }
      if (p.gk) { if (p.free) p.do(p.cheered ? 'cheerFist' : 'cheerUp'), p.cheered = 1; return; }
      if (s && s !== p && s.pos.distanceTo(p.pos) > 2.4 && this.stT < 4.6) { const a = p.idx * 2.4; p.wing = p.idx % 3 === 1; if (!p.cheered && p.idx % 3 === 0 && p.free) { p.cheered = 1; p.do('cheerFist'); } this.go(p, s.pos.x + Math.sin(a) * 1.9, s.pos.z + Math.cos(a) * 1.9, true); }
      else { p.wing = 0; if (s && s !== p) p.face = Math.atan2(s.pos.x - p.pos.x, s.pos.z - p.pos.z); if (p.free) p.do(['cheerFist', 'cheerUp', 'cheer2'][(p.idx + (p.cheered | 0)) % 3], p.idx % 3 === 2 ? { t: .5 } : {}), p.cheered = (p.cheered | 0) + 1; } return; }
    p.think -= dt; if (p.gk) return this.keeper(p, dt); const D = this.skillOf(t), own = b.owner === p;
    if (own) return this.onBall(p, dt);
    // revenge comes before football
    const g = p.grudge; if (g && g.up && g.team !== t && this.angry(p)) { const d = Math.hypot(g.pos.x - p.pos.x, g.pos.z - p.pos.z); if (d < 7.5) { this.go(p, g.pos.x + g.vel.x * .25, g.pos.z + g.vel.z * .25, true); if (p.cool <= 0) { if (d < 1.7) { this.strike(p); p.cool = 2.5; p.grudge = null; } else if (d < 4.6 && d > 2.6 && Math.random() < dt * 1.6) { Math.random() < .45 ? this.fly(p) : this.slide(p); p.cool = 3; p.grudge = null; } } return; } }
    if (t.recv === p && !b.owner) return this.chase(p, 1);
    const i = t.c.indexOf(p), theirs = b.owner && b.owner.team === op;
    if (!b.owner && i === 0 && !(t.recv)) { const r = op.recv; if (!r || b.free < .28 - .3 - (1 - D) * .35 && this.eta(p) < this.eta(r) + .12) return this.chase(p, 1); return this.go(p, lerp(r.pos.x, -t.dir * 52.5, .06) , r.pos.z * .96, true); }
    if (theirs) { const o = b.owner;
      if (i === 0 || (i === 1 && Math.abs(b.pos.x + t.dir * 52) < (t.id && !this.bot ? lerp(30, 78, D) : 34))) { // the better the side, the higher up two of them hunt the ball
        const d = Math.hypot(o.pos.x - p.pos.x, o.pos.z - p.pos.z), lead = clamp(d / 9, 0, .7), gx = -t.dir * 52.5, help = !t.id && !this.bot && this.active?.up && this.active !== p && Math.hypot(this.active.pos.x - b.pos.x, this.active.pos.z - b.pos.z) < 6, off = help ? 4.6 : i ? 2.2 : Math.min(1.1, d * .25), ax = gx - o.pos.x, az = -o.pos.z, al = Math.hypot(ax, az) || 1; this.go(p, o.pos.x + o.vel.x * lead + ax / al * off, o.pos.z + o.vel.z * lead + az / al * off, d > 2.2, .93 + .07 * D);
        if (help && d > 1.6) return; // you are on him already: the team-mate covers behind you instead of taking over
        if (p.cool <= 0 && !p.act) { const ag = this.cfg.aggr * p.anger * foul, last = Math.abs(o.pos.x - gx) < 24 ? 1.5 : 1, calm = this.clock < (t.calm || 0), rest = () => { t.calm = this.clock + rnd(3, 7) * .6 / Math.max(.2, this.cfg.aggr * foul); }; // a side does not foul in a chain, attacks need room to breathe
          if (!calm && d < 3.6 && d > 1.3 && Math.random() < dt * 1.3 * ag * last) { this.slide(p); p.cool = rnd(2.5, 5); rest(); } else if (d < 1.7 && !b.held && Math.random() < dt * (1.2 + 1.6 * D)) { this.tackle(p); p.cool = rnd(.9, 1.6); } else if (!calm && d < 1.5 && Math.random() < dt * .7 * ag) { this.strike(p); p.cool = rnd(4, 8); rest(); } else if (!calm && d < 4.6 && d > 3 && Math.random() < dt * .3 * ag) { this.fly(p); p.cool = 6; rest(); } } return; }
    }
    // off-the-ball nastiness
    if (p.cool <= 0 && Math.random() < dt * .07 * this.cfg.aggr * p.anger) { const [e, ed] = this.near(p, op, 1.9); if (e && !e.act) { this.strike(p); p.cool = rnd(8, 16); return; } }
    // positional play
    const pos = b.lastTeam === t, [bx, bz] = p.base, d = t.dir; let x = bx * 34 + b.pos.x * d * .6 + lerp(-5, bx < -.4 ? 7 : 15, t.att), z = bz * (pos ? 30 : 23) + b.pos.z * (pos ? .22 : .42); x = clamp(x, -47, 46);
    if (pos) { if (!p.run || p.run.t < 0) { if (Math.random() < dt * (bx > 0 ? .8 : bx > -.4 ? .35 : .14) * (t.id && !this.bot ? .8 + 1.2 * D : 1)) p.run = { t: rnd(1.6, 3), x: rnd(9, 18), z: rnd(-7, 7) }; } else { p.run.t -= dt; x = Math.min(47, x + p.run.x); z += p.run.z; } }
    else { p.run = null; const m = this.near({ pos: V(x * d, 0, z) }, op, 11)[0]; if (m) { const k = bx < -.4 ? .5 + .3 * D : .24 + .4 * D; x = lerp(x, m.pos.x * d - 1.8, k); z = lerp(z, m.pos.z * .96, k); } }
    if (bx < -.4) x = Math.max(-44, Math.min(x, t.deep - (Math.abs(bz) < .5 ? 1.5 : 0))); // the back line stays goal-side of the deepest attacker
    const box = pos && t.box?.get(p); if (box) [x, z] = box;
    const dist = Math.hypot(x * d - p.pos.x, z - p.pos.z); this.go(p, x * d, z, dist > (box ? 3 : 9) || !!p.run, dist < 3 ? .55 : 1); p.strafe = dist < 4 && !pos;
  }
  angry(p) { let n = 0; for (const q of p.team.players) if (q !== p && q.grudge && q.up && q.idx < p.idx) n++; return n < 2 && this.cfg.aggr > .1; }
  onBall(p, dt) {
    const b = this.ball, t = p.team, op = this.opp(t), D = this.skillOf(t), gx = t.dir * F.hx, dx = gx - p.pos.x, d = Math.hypot(dx, p.pos.z), [no, nd] = this.near(p, op, 14);
    // dribble direction: towards goal, bending around defenders
    let ax = dx / d, az = -p.pos.z / d * (d < 30 ? 1 : .35); for (const o of op.players) if (o.up && !o.gk) { const ox = p.pos.x - o.pos.x, oz = p.pos.z - o.pos.z, r = Math.hypot(ox, oz); if (r < 6.5) { const k = (6.5 - r) / 6.5 * 1.25, cr = Math.sign(ax * oz - az * ox) || 1; ax += (-az * -cr) * k * .9 + ox / r * k * .35; az += (ax * cr) * k * .55 + oz / r * k * .55; } }
    if (Math.abs(p.pos.z) > 31) az -= Math.sign(p.pos.z) * .7; let burst = 1;
    if (t.id && !this.bot && no && nd < 2.5 && !(p.dodge > 0) && this.clock > (p.dodgeC || 0) && Math.random() < dt * (no.act?.name === 'slide' ? 7 : no.act?.tk ? 1.6 : 3) * D) { p.dodge = .5; p.dodgeC = this.clock + 3 - 1.4 * D; p.dodgeS = Math.sign((no.pos.z - p.pos.z) * dx + (no.pos.x - p.pos.x) * p.pos.z) > 0 ? -1 : 1; b.safe = Math.max(b.safe || 0, this.clock + .22); this.sound.at(b.pos).touch(); } // a feint: cuts away from the man in front of him, the better the side the more often
    if ((p.dodge = (p.dodge || 0) - dt) > 0) { const s = p.dodgeS, x = dx / d, z = -p.pos.z / d; ax = x * .55 - z * s; az = z * .55 + x * s; if (Math.abs(p.pos.z + az * 3) > 32) az *= -.3; burst = 1.12; }
    const l = Math.hypot(ax, az) || 1; p.face = undefined; const sp = p.maxSpeed(nd > 3 || Math.random() < .7) * .97 * (.92 + .08 * D) * burst; if (t.id && nd < 3.4 && p.think > .06 && Math.random() < dt * (2 + 4 * D) * D) p.think = 0; /* sees him coming and gets rid of the ball in time */ p.want.set(ax / l * sp, 0, az / l * sp);
    this.carry = this.carrier === p ? this.carry + dt : 0; this.carrier = p; if (p.think > 0) return; p.think = rnd(.14, .34) + (1 - D) * .2; if (this.stT < .3) return;
    const lane = this.lane(p.pos, V(gx, 0, clamp(p.pos.z * .1, -2, 2)), op), ang = Math.abs(p.pos.z) / Math.max(4, Math.abs(dx));
    if (d < 29 && ang < 1.5) { const want = smooth(33, 14, d) * (.6 + .6 * D) * (lane > .8 ? 1.3 : .5) + (d < 13 ? .5 : 0); if (Math.random() < want) { const g = op.players.find(q => q.gk && q.up), side = g ? -Math.sign(g.pos.z - p.pos.z * .12 || rnd(-1, 1)) : 1; return this.shoot(p, clamp(rnd(.3, .72) + d * .006, .25, .86), side * rnd(1.6, 3.2)); } }
    if (Math.abs(p.pos.z) > 14 && Math.random() < .25 + .25 * D) { const c = this.crossTo(p); if (c && c.s > .9) return this.pass(p, c.to, true, c.mate, 1); }
    if (D > .25 && nd > 1.2 && Math.random() < .25 + .5 * D) { // ball into the run of somebody breaking through
      let r = null, rs = 0; for (const q of t.players) { if (q === p || q.gk || !q.up || q.act || q.vel.x * t.dir < 3.5 || (q.pos.x - p.pos.x) * t.dir < 3) continue; const to = V(clamp(q.pos.x + t.dir * 9, -49, 49), 0, clamp(q.pos.z + q.vel.z * .8, -31, 31)), e = Math.hypot(to.x - p.pos.x, to.z - p.pos.z); if (e < 9 || e > 34) continue; const l = this.passLane(p.pos, to, op), first = Math.min(...op.players.filter(o => o.up && !o.gk).map(o => Math.hypot(o.pos.x - to.x, o.pos.z - to.z))) - Math.hypot(q.pos.x - to.x, q.pos.z - to.z); if (l < 1.3 || first < .5) continue; const s = l + first * .3 + to.x * t.dir * .05; if (!r || s > rs) { r = { q, to }; rs = s; } }
      if (r) return this.pass(p, r.to, false, r.q);
    }
    const m = this.bestPass(p); if (!m) return; const press = (nd < 2.2 ? 3.4 : nd < 4 ? 1.6 : 0) * (t.id && !this.bot ? .8 + .7 * D : 1); if (m.s + press + rnd(-1.2, 1.2) > (d < 30 ? 8.7 : 7.7) - Math.min(1.8, this.carry * .6)) { const [, open] = this.near(m.mate, op, 9), cross = Math.abs(p.pos.z) > 15 && Math.abs(dx) < 26 && Math.abs(m.mate.pos.z) < 13, lob = m.d > 13 && m.d < 33 && (cross ? open > 1.2 && m.ln < 1.4 : m.ln < .8 && open > 5 && press > 2 && Math.random() < .4); if (m.ln < (press ? .7 : 1.2) && !lob) return; this.pass(p, m.to, lob, m.mate); }
  }
  keeper(p, dt) {
    const b = this.ball, t = p.team, gx = -t.dir * F.hx, D = this.skillOf(t); p.strafe = true;
    if (b.owner === p) { p.want.set(0, 0, 0); p.face = t.dir * Math.PI / 2; p.hold -= dt; const foe = this.near(p, this.opp(t), 7)[0]; if (b.held && foe) p.hold = Math.min(p.hold, .1); if (p.hold < 0 || !b.held && this.near(p, this.opp(t), 5)[0]) { const m = this.bestPass(p); p.holding = false; const long = !m || !!foe || m.ln < 1 || Math.random() < .15, to = long ? V(-t.dir * rnd(8, 20), 0, rnd(-24, 24)) : m.to; p.hold = 1; this.pass(p, to, long, long ? this.nearest(t, to) : m.mate, 0, b.held && !long && m.d < 24); } return; }
    // shot stopping
    const v = b.vel, toward = v.x * -t.dir > 5, dX = Math.abs(b.pos.x - p.pos.x); if (!b.owner && toward && dX < 26 && Math.abs(b.pos.x) < F.hx) { let T = dX / Math.abs(v.x), z = b.pos.z + v.z * T * .97, y = Math.max(.1, b.pos.y + v.y * T - 4.9 * T * T); for (let i = 1, P = this.path; i < 46; i++) if ((P[i].x - p.pos.x) * t.dir <= 0) { const k = clamp((p.pos.x - P[i - 1].x) / (P[i].x - P[i - 1].x || 1), 0, 1); T = (i - 1 + k) * .1; z = lerp(P[i - 1].z, P[i].z, k); y = lerp(P[i - 1].y, P[i].y, k); break; } p.react = (p.react ?? rnd(.14, .3) + (1 - D) * .22 + (b.shot?.head ? .14 : 0)) - dt; p.form ??= rnd(.85, 1.15);
      if (Math.abs(z) < F.goalW + .8 && y < 3) { const dz = z - p.pos.z; p.want.set(0, 0, p.react < 0 ? clamp(dz * 5, -4.9, 4.9) : 0); if (p.react < 0 && Math.abs(dz) > .55 && T < (y < .7 ? .62 : .45) && p.free) { const left = dz * -Math.sin(p.yaw) > 0, need = clamp((Math.abs(dz) - 1.05) / Math.max(.12, T), .6, (2.35 + 1.75 * D) * p.form); p.do(left ? 'diveL' : 'diveR', { rate: clamp((y < .7 ? .6 : .36) / Math.max(T, .16), .8, 1.9) }); p.vel.set(0, 0, Math.sign(dz) * need); } return; } } else p.react = p.form = undefined;
    if (!b.owner && !b.shot && b.pos.y > 1.2 && b.lastTeam !== t && dX < 32) for (let i = 2, P = this.path; i < 22; i++) { const q = P[i]; if (q.y > 2.3 || Math.abs(q.x - gx) > 6 || Math.abs(q.z) > 6.5) continue; if (Math.hypot(q.x - p.pos.x, q.z - p.pos.z) - .7 < i * .1 * (3.6 + 1.6 * D)) { this.go(p, q.x, q.z, true); p.strafe = false; return; } break; } // comes out for a cross he can reach
    const bx = b.pos.x - gx, bz = b.pos.z, bd = Math.hypot(bx, bz) || 1, near = this.state === 'play' && !b.owner && bd < 15 && Math.abs(bz) < 17 && !b.shot && Math.hypot(v.x, v.z) < 12, [, od] = this.near({ pos: b.pos }, this.opp(t), 20), me = Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z);
    if (near && me < od + 1) { this.chase(p, 1); p.strafe = false; return; } if (b.owner && b.owner.team !== t && bd < 13 && me < 9) { const k = .5; this.go(p, gx + bx * k, bz * k, me < 6); if (me < 1.9 && p.cool <= 0 && p.free) { this.slide(p); p.cool = 3; } return; }
    const out = clamp(bd * .11, .7, 6); this.go(p, gx + bx / bd * out, clamp(bz / bd * out * 1.05, -3.2, 3.2), false, 1);
  }
}
