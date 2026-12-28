// What a foul leads to: feuds and mass brawls, a referee with a price, and a crowd that joins in.
import * as THREE from 'three';
import { F, clamp, rnd, pick } from './util.js';
import { Player } from './player.js';
import { makeAvatar } from './assets.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), t1 = V(), t2 = V(), dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const crew = (id, name) => ({ id, dir: 1, name, short: '', color: '#ff7fb0', players: [], score: 0, stats: { shots: 0, fouls: 0, ko: 0 } });
const REFKIT = { id: 'ref', shirt: '#ee5f8f', alt: '#ee5f8f', trim: '#15161a', shorts: '#15161a', socks: '#15161a', ink: '#15161a', shortInk: '#ffffff', pattern: '' };
const VEST = { id: 'vest', civil: 1, shirt: '#c8e010', alt: '#c8e010', trim: '#9aa3a8', sleeve: '#1b1e24', jacket: '#1b1e24', shorts: '#1b1e24', socks: '#1b1e24', ink: '#111', pattern: 'hoop' };
const fanKit = (id, c, d) => ({ id, civil: 1, shirt: c, alt: d, trim: d, sleeve: c, shorts: '#2c3444', socks: '#2c3444', ink: d, pattern: 'hoop' });
const REFS = ['Pfeifer', 'Blindfisch', 'Regelbert', 'Kartenhaus', 'Abseitz', 'Paragraf'];
const T = {
  blind: ['Der Schiri bindet sich gerade die Schuhe.', 'Schiri: „Hab nichts gesehen.“', 'Weiterspielen, sagt der Schiri. Er hat wohl Humor.', 'Der Schiri zählt lieber die Zuschauer.'],
  free: ['Freistoß. Der Schiri hat ausnahmsweise hingesehen.', 'Pfiff! {a} versteht die Welt nicht mehr.', 'Freistoß nach dem Einsatz von {a}.'],
  yellow: ['Gelb für {a}. Fürs Sammelalbum.', '{a} sieht Gelb und zeigt es stolz den Fans.'],
  red: ['{a} darf duschen', '{a} hat Feierabend', '{a} kann die Würstchen vorbereiten'],
  bottle: ['Eine Flasche trifft {v} am Kopf!', '{v} fängt eine Flasche. Mit der Stirn.'], cup: ['Bierdusche für {v}!', '{v} bekommt ein Bier spendiert, von oben.'], roll: ['Klopapier für {v}. Netter Hinweis.'], flare: ['Ein Bengalo brennt {v} das Trikot an!'],
};
const say = (l, a, v) => pick(l).replaceAll('{a}', a).replaceAll('{v}', v);

export class Trouble {
  constructor(m, o = {}) {
    this.m = m; this.mad = [0, 0]; this.prey = [null, null]; this.throwT = [0, 0]; this.tension = 0; this.brawls = 0; this.brawlC = 18; this.invC = 25; this.invs = 0; this.fear = [0, 0]; this.side = -1; this.cash = o.cash ?? 2; this.strict = m.cfg.ref ?? .5; this.on = this.strict > 0; this.call = null; this.cards = [[0, 0], [0, 0]]; this.log = { brawl: 0, inv: 0, thrown: 0, met: 0, calls: [0, 0], pens: 0 };
    const c = m.cfg.crowd === false ? 0 : 1; this.crowd = c; this.crews = [crew(2, 'Schiedsrichter'), crew(3, 'Fans'), crew(4, 'Ordner')]; this.used = REFS.slice().sort(() => Math.random() - .5);
    this.ref = this.makeRef(); const [f0, f1] = m.club.fans; this.fans = c ? [0, 1, 2, 3].map(i => this.man(1, { idx: i, name: ['Ultra Uwe', 'Kutten-Kalle', 'Zaungast', 'Fahnen-Fred'][i], tough: .75, pace: .84, side: i >> 1 }, { body: i % 2 ? 'm300' : 'm301', head: ['m026', 'm301', 'm300', 'm026'][i], tone: [0, 1, 4, 0][i], kit: i < 2 ? fanKit('fanH', '#b3122a', '#e6e6e0') : fanKit('c' + m.club.id + 'f', f0, f1) })) : [];
    this.guards = c ? [0, 1].map(i => this.man(2, { idx: i, name: ['Ordner Kowalski', 'Ordner Schrank'][i], tough: 1.6, pace: 1 }, { body: 'm301', head: i ? 'm026' : 'm301', tone: i ? 4 : 0, kit: VEST })) : [];
    this.men = [this.ref, ...this.fans, ...this.guards]; this.items(); this.card = new THREE.Mesh(new THREE.PlaneGeometry(.085, .12), new THREE.MeshBasicMaterial({ color: 0xffd21a, side: THREE.DoubleSide })); this.card.visible = false; m.scene.add(this.card);
    if (this.on && o.bent > Math.random()) { this.side = 1; this.tell = 2.5; } // the club has paid him already
    if (o.feud && m.teams[0].players[o.feud.i]) { const p = m.teams[0].players[o.feud.i]; if (p.name === o.feud.name) { p.hated = 3; this.told = p; this.tell2 = 6; } } // a rematch: they have not forgotten
  }
  man(c, info, av) { const p = new Player({ gk: false, num: '', base: [0, 0], skill: .5, anger: 1, ...info }, this.crews[c], this.m.scene, makeAvatar({ size: 512, number: '', ...av })); p.yaw = 0; p.gone = true; p.root.visible = false; p.rag.onHit = (k, v) => this.m.sound.at(p.pos).thud(v * .8); return p; }
  makeRef() { const i = REFS.indexOf(this.used[0]), p = this.man(0, { idx: 2, name: 'Schiri ' + this.used.shift(), tough: .8, pace: .95 }, { body: 'm301', head: ['m301', 'm300', 'm026'][i % 3], tone: [0, 1, 4][i % 3], kit: REFKIT }); p.health = 62; return p; }
  dispose() { for (const im of Object.values(this.im)) { im.removeFromParent(); im.geometry.dispose(); im.material.dispose(); im.dispose(); } this.card.removeFromParent(); this.card.geometry.dispose(); this.card.material.dispose(); }
  get law() { return this.on && this.ref.up; } // somebody there who could blow the whistle
  hide(p) { p.gone = true; p.root.visible = false; p.job = p.v = p.hold1 = null; p.pos.y = 0; }

  // ---------------- kick-off ----------------
  lineup() {
    const m = this.m; m.brawl = null; m.set = null; this.call = this.riot = this.angry = null; this.card.visible = false; for (const p of [...this.fans, ...this.guards]) this.hide(p); this.inv = null;
    if (m.half === 2 && m.time < .1) { this.brawlC = m.clock + 18; this.brawls = this.invs = 0; if (this.on && this.ref.koed) { const old = this.ref, p = this.makeRef(); m.shed(old); this.ref = this.men[0] = p; m.cast[m.all.length] = p; this.strict = Math.min(1, this.strict + .25); this.side = -1; this.fear = [0, 0]; m.hud.feed(`Der vierte Offizielle übernimmt: ${p.name}. Er wirkt nervös.`, 1); } }
    const r = this.ref; if (!this.on || r.koed) { if (r.state !== 'play' || !this.on) this.hide(r); return; } r.gone = false; r.root.visible = true; r.reset(); r.yaw = 0; r.pos.set(3, 0, -11); r.root.rotation.y = 0;
  }

  // ---------------- called after every foul ----------------
  onHit(p, o, type, sev, ko) {
    const m = this.m; if (o === this.ref) return this.refHit(p, type, sev, ko); if (o.team.id > 1 || p.team.id > 1 || p.team === o.team) return;
    p.hated = Math.min(6, (p.hated || 0) + sev * (ko ? 2.2 : 1)); o.hated = Math.max(0, (o.hated || 0) - sev * 1.2); o.memo = p; // whoever got his own back sleeps better
    if (ko) { let n = 0; for (const q of o.team.players.filter(q => q.up && !q.gk).sort((x, y) => dist(x.pos, p.pos) - dist(y.pos, p.pos)).slice(0, 2)) if (n++ < 2) { q.grudge = p; q.grudgeT = 14; } if (this.law && dist(this.ref.pos, o.pos) < 12) this.fear[p.team.id] = Math.min(1, this.fear[p.team.id] + .14); }
    this.mad[o.team.id] = Math.min(5, this.mad[o.team.id] + sev * (ko ? 1.1 : .5) * (m.brawl ? .3 : 1)); this.prey[o.team.id] = p; this.tension += sev * (ko ? 1.7 : 1); if (m.brawl) return;
    if (m.state === 'play' && !this.riot && this.tension > 4.6 - 2 * Math.min(1, m.cfg.aggr) && sev > .55 && m.clock > this.brawlC && this.brawls < (m.cfg.aggr > .75 ? 2 : 1) && !this.inv && m.time > 8 && m.time < m.cfg.half - 6) { this.riot = { t: .8, p, o }; this.call = null; return; }
    this.judge(p, o, sev, ko);
  }

  // ---------------- main tick, before anybody moves ----------------
  update(dt, inp) {
    const m = this.m, live = m.state === 'play' || m.state === 'goal' || m.state === 'brawl' || m.state === 'set'; this.tension = Math.max(0, this.tension - dt * .045);
    for (const i of [0, 1]) { this.mad[i] = Math.max(0, this.mad[i] - dt * .028); this.fear[i] = Math.max(0, this.fear[i] - dt * .004); }
    if (this.tell > 0 && m.state === 'play' && (this.tell -= dt) <= 0) m.hud.feed(`${this.ref.name} fährt ein neues Auto. Bezahlt hat ${m.teams[1].name}.`, 1);
    if (this.tell2 > 0 && m.state === 'play' && (this.tell2 -= dt) <= 0) m.hud.feed(`${m.teams[1].name} hat ${this.told.name} vom letzten Mal nicht vergessen.`, 1);
    if (this.side === 0 && m.state === 'play' && (this.sideT -= dt) <= 0) { this.side = -1; m.hud.feed(`${this.ref.name} hat das Geld verspielt. Ab jetzt pfeift er wieder normal.`, 1); } // an envelope does not last for ever
    if (this.riot && (this.riot.t -= dt) <= 0) { const r = this.riot; this.riot = null; if (m.state === 'play') this.startBrawl(r.p, r.o); }
    if (m.brawl) this.brawl(dt); this.feud(dt); if (this.call) this.whistle(dt); if (this.crowd && live) { this.throwing(dt); this.invasion(dt); }
    if (!m.bot && inp) { if (inp.bribe) this.bribe(m.active); if (inp.threat) this.threaten(m.active); }
    if (!this.ref.gone) this.refAI(this.ref, dt, live);
  }
  /** after everybody has moved: men on the boards, things in the air, the card in his hand */
  post(dt) {
    for (const p of this.men) if (p.v) { const v = p.v; v.t += dt / .62; const k = Math.min(1, v.t); p.pos.set(v.x + (v.X - v.x) * k, Math.sin(Math.PI * k) * 1.08, v.z + (v.Z - v.z) * k); p.vel.set((v.X - v.x) / .62, 0, (v.Z - v.z) / .62); p.yaw = Math.atan2(v.X - v.x, v.Z - v.z); if (k >= 1) { p.pos.y = 0; p.v = null; if (v.out) this.hide(p); } }
    this.fly(dt); const r = this.ref, a = r.act; this.card.visible = a?.name === 'card' && a.t > .16 && a.t < 1.55 && !r.gone; if (this.card.visible) { r.bonePos('R_Hand', this.card.position); this.card.position.y += .09; this.card.rotation.y = r.yaw; }
  }

  // ---------------- feuds ----------------
  feud(dt) {
    const m = this.m; if ((this.fT = (this.fT || 0) - dt) > 0) return; this.fT = .5; if (m.state !== 'play') return;
    for (const p of m.all) p.hated = Math.max(0, (p.hated || 0) - .006);
    for (const t of m.teams) {
      let w = null; for (const o of m.opp(t).players) if (o.up && !o.gk && o.hated > 1.3 && (!w || o.hated > w.hated)) w = o; if (w && w !== t.wanted && !t.wanted?.up || w && w.hated > (t.wanted?.hated || 0) + .8) { t.wanted = w; if (t.id && w.hated > 1.8 && m.clock > (this.warnT || 0)) { this.warnT = m.clock + 35; m.hud.feed(`${m.teams[1].name} hat es auf ${w.name} abgesehen.`, 1); } } if (!w || t.wanted && !(t.wanted.up && t.wanted.hated > .6)) t.wanted = w;
      if (!t.wanted) continue; for (const p of t.players) if (p.up && !p.gk && !p.grudge && m.ball.owner !== p && dist(p.pos, t.wanted.pos) < 8 && Math.random() < .05 * m.cfg.aggr * p.anger * t.wanted.hated * (p.memo === t.wanted ? 2.5 : 1)) { p.grudge = t.wanted; p.grudgeT = 7; }
    }
  }
  startBrawl(p, o) {
    const m = this.m, b = m.ball, B = m.brawl = { t: 0, dur: 6.5 + 3 * Math.min(1, m.cfg.aggr), x: clamp((p.pos.x + o.pos.x) / 2, -48, 48), z: clamp((p.pos.z + o.pos.z) / 2, -30, 30), y: 0, a: p, team: o.team, next: .2 }; m.state = 'brawl'; m.stT = 0; this.tension = 0; this.brawls++; this.log.brawl++; this.brawlC = m.clock + 75; this.invC = Math.max(this.invC, m.clock + 26);
    if (b.owner) b.owner.holding = false; b.owner = null; b.held = false; b.shot = null; b.vel.multiplyScalar(.3); const k = clamp(Math.round(3 + 3 * m.cfg.aggr), 3, 6);
    for (const t of m.teams) { t.recv = null; t.players.filter(q => q.up && !q.gk).sort((x, y) => dist(x.pos, B) - dist(y.pos, B)).forEach((q, i) => { q.br = { fight: i < k, a: q.idx * 1.7 + t.id * .8, r: rnd(3.8, 5.6) }; q.grudge = null; }); }
    if (!m.bot) { m.active = m.nearest(m.teams[0], B) || m.active; m.pow = 0; } m.hud.big('RUDELBILDUNG!', pick(['Jetzt reden alle durcheinander', 'Der Ball ist Nebensache', 'Sportliche Aussprache']), 2.4); m.sound.roar(.8, 5); m.stadium.excite = 1.3;
  }
  brawl(dt) {
    const m = this.m, B = m.brawl; B.t += dt; B.next -= dt; m.stadium.excite = Math.max(m.stadium.excite, .8); const n = m.teams.map(t => t.players.filter(p => p.up && p.br?.fight).length); if (B.t < B.dur && Math.min(...n) > 0) return;
    m.brawl = null; for (const p of m.all) p.br = null; this.tension = 0; let done = false;
    if (this.law) { const l = m.all.filter(p => p.up && p.bh).sort((x, y) => y.bh - x.bh), a = B.a.up && !this.covers(B.a) ? B.a : l.find(p => !this.covers(p)); m.sound.at(this.ref.pos).whistle(2); if (a) { this.show(a, Math.random() < (a.bh > 2 ? .6 : .25) * this.strict ? 2 : 1); done = true; } }
    for (const p of m.all) p.bh = 0; if (!done) m.hud.feed(pick(['Die Zähne sind eingesammelt. Weiter geht es.', 'Alle haben sich ausgesprochen. Weiter geht es.', 'Durchgezählt, abgewischt, weiter.'])); m.setpiece(B.team, B.x, B.z);
  }
  /** one player during a brawl */
  brawler(p, dt) {
    const m = this.m, B = m.brawl, r = p.br; p.strafe = true; if (p.gk || !r) { p.want.set(0, 0, 0); p.face = Math.atan2(B.x - p.pos.x, B.z - p.pos.z); return; }
    if (!r.fight) { m.go(p, B.x + Math.sin(r.a) * r.r, B.z + Math.cos(r.a) * r.r, false, .8); p.face = Math.atan2(B.x - p.pos.x, B.z - p.pos.z); if (!p.ge && p.free && Math.random() < dt * .3) p.ge = { n: pick(['wave', 'shrug', 'flex']), t: 0, w: 0 }; return; }
    if (!r.q?.up || (r.t -= dt) < 0) { r.t = rnd(2, 4); let s = 1e9; r.q = null; for (const o of m.opp(p.team).players) if (o.up && !o.act?.getup && !o.gk) { let on = 0; for (const q of p.team.players) if (q !== p && q.br?.q === o) on++; const e = dist(o.pos, p.pos) + on * 3.5 + (o.br?.fight ? 0 : 6) + dist(o.pos, B) * .9 - (o === B.a ? 4 : 0); if (e < s) { s = e; r.q = o; } } }
    const q = r.q; if (!q) { p.want.set(0, 0, 0); return; } const dx = q.pos.x - p.pos.x, dz = q.pos.z - p.pos.z, d = Math.hypot(dx, dz) || 1; p.face = Math.atan2(dx, dz);
    if (d > 1.3) { p.strafe = d < 3; m.go(p, q.pos.x - dx / d * .8, q.pos.z - dz / d * .8, d > 4); return; } const s = Math.sin(m.clock * 1.3 + p.idx * 2) * 1.1; p.want.set(-dz / d * s + dx * (d - .85), 0, dx / d * s + dz * (d - .85));
    if (B.next < 0 && p.cool <= 0 && p.free) { B.next = rnd(.25, .5); p.cool = rnd(1, 2.2); Math.random() < .5 ? this.shove(p, q) : m.strike(p); }
  }
  shove(p, q) { const m = this.m, dx = q.pos.x - p.pos.x, dz = q.pos.z - p.pos.z, d = Math.hypot(dx, dz) || 1; p.yaw = Math.atan2(dx, dz); p.do('shove', { any: 1, fire: .2, fn: () => { if (dist(p.pos, q.pos) > 1.6 || !q.up) return; q.jolt(dx / d * 5, dz / d * 5); q.vel.x += dx / d * 3; q.vel.z += dz / d * 3; m.sound.at(q.pos).thud(4); if (Math.random() < .45) { m.stagger(q); q.vel.set(dx / d * 2.6, 0, dz / d * 2.6); } } }); }

  // ---------------- the referee ----------------
  covers(p) { return this.side === p.team.id || this.fear[p.team.id] > .85; }
  judge(p, o, sev, ko) {
    const m = this.m; if (!this.law || this.call || m.state !== 'play') return; const i = p.team.id, see = clamp(1.25 - dist(this.ref.pos, o.pos) / 45, .25, 1); let k = this.strict * (.25 + .8 * sev) * see * (ko ? 1.6 : 1) * (1 - .85 * this.fear[i]); if (this.side >= 0) k *= this.side === i ? .08 : 1.7;
    if (Math.random() > k) { if (sev > .85 && !ko && Math.random() < .35) this.later = { t: 1.6, s: pick(T.blind) }; return; }
    this.call = { t: .55, p, o, x: o.pos.x, z: o.pos.z, card: ko || sev > 1 ? Math.random() < .08 + .34 * this.strict ? 2 : 1 : sev > .72 && Math.random() < .6 ? 1 : 0 };
  }
  whistle(dt) {
    const m = this.m, c = this.call; if ((c.t -= dt) > 0) return; this.call = null; if (m.state !== 'play' || !this.law) return; const o = m.ball.owner, t = c.o.team; if (!c.card && o?.team === t && !o.gk) { m.hud.feed('Vorteil! Der Schiri lässt laufen.'); return; }
    m.sound.at(this.ref.pos).whistle(1); this.log.calls[c.p.team.id]++; const pen = c.x * -c.p.team.dir > 36 && Math.abs(c.z) < 20.2; if (pen) this.log.pens++; this.ref.act || this.ref.do('blow'); m.hud.feed(pen ? `Strafstoß! ${c.p.name} hat im falschen Strafraum zugelangt.` : say(T.free, c.p.name), 1); if (c.card) this.show(c.p, c.card); if (pen) m.hud.big('ELFMETER!', `für ${t.name}`, 2.2);
    m.setpiece(t, pen ? -c.p.team.dir * (F.hx - 11) : c.x, pen ? 0 : c.z, pen); this.mad[c.p.team.id] = Math.min(5, this.mad[c.p.team.id] + .35);
  }
  show(p, n) { // 1 yellow, 2 red
    const m = this.m, r = this.ref, i = p.team.id; if (n === 1 && p.yellow) n = 2; if (n === 2 && m.fit(p.team).length <= 7) n = 1; /* cards alone never end a match */ r.yaw = Math.atan2(p.pos.x - r.pos.x, p.pos.z - r.pos.z); if (r.up) r.do('card'); this.card.material.color.set(n > 1 ? 0xe0121f : 0xffd21a); this.cards[i][n - 1]++;
    if (n === 1) { p.yellow = 1; m.hud.feed(say(T.yellow, p.name), 1); return; } p.leave = p.out = p.red = true; p.grudge = null; if (m.active === p) m.active = null; m.regroup(p.team); m.keeperFor(p.team); m.hud.big('ROTE KARTE!', say(T.red, p.name), 2.6); m.sound.ooh(); this.mad[i] = Math.min(5, this.mad[i] + .9);
  }
  /** sent off: he trots to the tunnel */
  off(p) { const m = this.m; if (p.act) return; if (p.pos.z < -F.hz - 1 && Math.abs(p.pos.x) < 2.5) { p.gone = true; p.root.visible = false; return; } m.go(p, clamp(p.pos.x, -2, 2), p.pos.z > -30 && Math.abs(p.pos.x) > 8 ? p.pos.z - 9 : -F.hz - 1.45, false, .8); p.face = undefined; p.strafe = false; }
  refAI(r, dt, live) {
    const m = this.m, b = m.ball; if (this.later && (this.later.t -= dt) <= 0) { if (this.law && m.state === 'play') m.hud.feed(this.later.s); this.later = null; }
    if (!r.up || r.act) return; if (!live) { r.want.set(0, 0, 0); return; } const c = m.brawl || b.pos; r.face = Math.atan2(c.x - r.pos.x, c.z - r.pos.z); r.strafe = false;
    const a = this.angry; if (a) { this.angry = null; if (m.fit(a.team).includes(a)) { if (this.covers(a)) m.hud.feed(`${r.name} entschuldigt sich bei ${a.name}.`, 1); else { m.sound.at(r.pos).whistle(1); this.show(a, 2); } } return; } // he is back on his feet and remembers who it was
    if (m.brawl) { const d = dist(r.pos, m.brawl); m.go(r, m.brawl.x + (r.pos.x - m.brawl.x) / (d || 1) * 7, m.brawl.z + (r.pos.z - m.brawl.z) / (d || 1) * 7, d > 14); if (d < 12 && (this.blowT = (this.blowT || 0) - dt) < 0) { this.blowT = 2.6; m.sound.at(r.pos).whistle(1); r.do('blow'); } return; }
    if (m.state === 'goal') { m.go(r, 3, -9, false); return; } const s = b.lastTeam ? b.lastTeam.dir : 1, zs = this.zs = b.pos.z > 5 ? -1 : b.pos.z < -5 ? 1 : this.zs || 1; let x = b.pos.x * .94 - s * 6, z = b.pos.z * .6 + zs * 8.5; const dx = r.pos.x - b.pos.x, dz = r.pos.z - b.pos.z, d = Math.hypot(dx, dz) || 1; if (d < 4) { x = r.pos.x + dx / d * 5; z = r.pos.z + dz / d * 5; } const D = Math.hypot(x - r.pos.x, z - r.pos.z); if (D < 2.5 && d > 5) { r.want.multiplyScalar(.9); return; } m.go(r, clamp(x, -47, 47), clamp(z, -31, 31), D > 13, D < 6 ? .6 : .95);
  }
  refHit(p, type, sev, ko) {
    const m = this.m, i = p.team.id; if (i > 1) return; const meant = p === m.active && !m.bot || p.act?.tgt === this.ref; this.fear[i] = Math.min(1, this.fear[i] + .3); this.call = null;
    if (this.ref.koed) { if (this.downed) return; this.downed = 1; m.hud.big('SCHIRI K.O.!', 'Ab jetzt pfeift hier keiner mehr', 2.8); m.hud.feed(`${p.name} schickt ${this.ref.name} in den Feierabend.`, 1); m.sound.roar(1, 4); m.stadium.excite = 1.6; this.side = -1; this.angry = null; }
    else if (meant) this.angry = p;
  }
  near(p, r, act) { const m = this.m; if (!p) return false; if (!this.on || this.ref.gone || !this.ref.up) { m.hud.feed(this.on ? 'Der Schiri ist gerade nicht ansprechbar.' : 'Hier gibt es keinen Schiri.'); return false; } if (dist(p.pos, this.ref.pos) > r) { m.hud.feed(`Zum ${act} musst du näher an den Schiri.`); return false; } return true; }
  bribe(p) {
    const m = this.m; if (m.clock < (this.bC || 0) || !this.near(p, 9, 'Bestechen')) return; if (this.cash <= 0) { m.hud.feed('Die schwarze Kasse ist leer.'); return; } if (this.side === 0) { m.hud.feed('Der gehört dir schon.'); return; } this.bC = m.clock + 1.5; this.cash--; const r = this.ref; r.yaw = Math.atan2(p.pos.x - r.pos.x, p.pos.z - r.pos.z);
    for (let i = 0; i < 6; i++) this.toss('bill', t1.set(p.pos.x, 1.3, p.pos.z), V((r.pos.x - p.pos.x) * .7 + rnd(-1, 1), rnd(1.5, 3), (r.pos.z - p.pos.z) * .7 + rnd(-1, 1)));
    if (this.side === 1) { this.side = -1; m.hud.feed(`${r.name} nimmt beide Umschläge. Jetzt ist er wieder neutral.`, 1); } else if (Math.random() < .8 + .2 * this.fear[0]) { this.side = 0; this.sideT = Math.min(80, m.cfg.half * .5); r.ge = { n: 'wave', t: 0, w: 0 }; m.hud.feed(pick([`${r.name} steckt den Umschlag ein und guckt in die Luft.`, `${r.name} freut sich auf den Urlaub. Er drückt jetzt beide Augen zu.`]), 1); } else { m.hud.feed(`${r.name} zählt nach und ist beleidigt.`, 1); m.sound.at(r.pos).whistle(1); this.show(p, 1); }
  }
  threaten(p) {
    const m = this.m; if (m.clock < (this.tC || 0) || !p?.free || !this.near(p, 7, 'Drohen')) return; this.tC = m.clock + 2.5; const r = this.ref, d = dist(p.pos, r.pos), f = this.fear[0]; p.yaw = Math.atan2(r.pos.x - p.pos.x, r.pos.z - p.pos.z); r.yaw = p.yaw + Math.PI;
    if (d < 1.9 && m.ball.owner !== p) { this.shove(p, r); this.fear[0] = Math.min(1, f + .4); } else { p.ge = { n: 'wave', t: 0, w: 0 }; r.jolt(Math.sin(p.yaw) * 2, Math.cos(p.yaw) * 2); this.fear[0] = Math.min(1, f + .22); m.sound.at(p.pos).scream(.3); }
    if (Math.random() < .4 * this.strict * (1 - this.fear[0]) && this.side !== 0) { m.sound.at(r.pos).whistle(1); m.hud.feed(`${r.name} lässt sich das nicht bieten.`, 1); this.show(p, 1); } else m.hud.feed(this.fear[0] > .85 ? `${r.name} pfeift gegen dich heute nichts mehr.` : this.fear[0] > .5 ? `${r.name} schwitzt.` : `${p.name} erklärt ${r.name} seine Regeln.`);
  }
  label() { if (!this.on) return ''; const f = this.fear[0]; return (this.ref.koed ? 'Schiri k. o.' : this.side === 0 ? `Schiri: gekauft (${Math.max(0, Math.ceil(this.sideT))} s)` : this.side === 1 ? 'Schiri: vom Gegner gekauft' : f > .85 ? 'Schiri: hat Angst vor dir' : f > .4 ? 'Schiri: nervös' : 'Schiri: neutral') + (this.ref.koed ? '' : ` · Umschläge: ${this.cash}`); }

  // ---------------- things from the stand ----------------
  items() {
    const N = this.N = 30, mk = (g, o) => { const im = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial(o), N); im.frustumCulled = false; im.castShadow = !o.side; im.count = 0; im.receiveShadow = true; im.n = 0; im.p = Array.from({ length: N }, () => ({ on: 0 })); this.m.scene.add(im); return im; };
    const bt = [[0, 0], [.034, 0], [.036, .02], [.036, .13], [.014, .19], [.013, .25], [0, .25]].map(p => new THREE.Vector2(p[0], p[1] - .11)), roll = new THREE.CylinderGeometry(.06, .06, .1, 14);
    this.im = { cup: mk(new THREE.CylinderGeometry(.047, .033, .13, 12), { color: 0xf2efe4, roughness: .45 }), bottle: mk(new THREE.LatheGeometry(bt, 12), { color: 0x2f6b34, roughness: .15, metalness: .1, envMapIntensity: 1.6 }), roll: mk(roll, { color: 0xf6f5f0, roughness: 1 }), flare: mk(new THREE.CylinderGeometry(.018, .018, .24, 8), { color: 0xd22a1a, emissive: 0xff2a10, emissiveIntensity: 5 }), bill: mk(new THREE.PlaneGeometry(.15, .08), { color: 0x7fae7c, roughness: .9, side: THREE.DoubleSide }) }; this.o = new THREE.Object3D();
  }
  toss(kind, pos, vel, by = -1) { const im = this.im[kind], i = im.n; im.n = (i + 1) % this.N; im.count = Math.max(im.count, i + 1); Object.assign(im.p[i], { on: 1, x: pos.x, y: pos.y, z: pos.z, vx: vel.x, vy: vel.y, vz: vel.z, a: rnd(6.28), b: rnd(6.28), w: rnd(4, 11), t: 0, by, hit: 0 }); }
  throwing(dt) {
    const m = this.m; if (m.state === 'goal') return; for (const i of [0, 1]) {
      if (this.mad[i] < .8 || (this.throwT[i] -= dt) > 0) continue; this.throwT[i] = rnd(2, 5.5) / Math.min(1.8, this.mad[i]); let q = this.prey[i]; if (this.law && this.side === 1 - i && Math.random() < .5) q = this.ref; if (!q || q.gone || q.team.id < 2 && !q.up) { q = m.ball.owner; if (!q || q.team.id === i) continue; }
      const x = q.pos.x, z = q.pos.z, end = i ? 1 : -1, S = [[clamp(x + rnd(-9, 9), i ? 10 : -48, i ? 48 : 4), Math.sign(z || 1) * (F.bz + rnd(5, 10))], [end * (F.bx + rnd(5, 9)), clamp(z + rnd(-8, 8), -30, 30)]].sort((a, b) => Math.hypot(a[0] - x, a[1] - z) - Math.hypot(b[0] - x, b[1] - z))[0], d = Math.hypot(S[0] - x, S[1] - z); if (d > 46) continue;
      const h = rnd(3, 5.5), t = .75 + d * .033, e = .35 + d * .035, r = Math.random(), k = r < .4 ? 'cup' : r < .68 ? 'bottle' : r < .9 ? 'roll' : 'flare'; this.log.thrown++; this.toss(k, t1.set(S[0], h, S[1]), t2.set((x + q.vel.x * t + rnd(-e, e) - S[0]) / t, (1.3 - h + 4.905 * t * t) / t, (z + q.vel.z * t + rnd(-e, e) - S[1]) / t), i);
    }
  }
  fly(dt) {
    const m = this.m, o = this.o; for (const k in this.im) {
      const im = this.im[k]; let ch = false; for (let i = 0; i < im.count; i++) {
        const p = im.p[i]; if (!p.on) continue; p.t += dt;
        if (p.on === 2) { if (k === 'flare' && p.t < 16) { if ((p.s = (p.s || 0) - dt) < 0) { p.s = .09; m.blood.spray(t1.set(p.x, .1, p.z), t2.set(0, .5, 0), 3, 0xff5a3a, .6); } } else p.on = 0; continue; } ch = true;
        const paper = k === 'bill'; p.vy -= 9.81 * dt; if (paper) { const e = Math.exp(-3.2 * dt); p.vx *= e; p.vy *= e; p.vz *= e; p.vx += Math.sin(p.t * 9 + p.a) * 4 * dt; } p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.a += p.w * dt; if (k === 'flare') m.blood.spray(t1.set(p.x, p.y, p.z), t2.set(0, .2, 0), 1, 0xff5a3a, .4);
        if (p.y < 1.95 && !p.hit && !paper) for (const q of m.cast) if (!q.gone && q.up && (q.pos.x - p.x) ** 2 + (q.pos.z - p.z) ** 2 < .14 && !q.v) { p.hit = 1; p.vx *= -.2; p.vz *= -.2; p.vy = 1; this.struck(q, k, p); break; }
        const y0 = k === 'roll' ? .06 : k === 'flare' ? .018 : paper ? .006 : .036; if (p.y < y0) { p.y = y0; if (!p.wet && k === 'cup') { p.wet = 1; m.blood.dirt(t1.set(p.x, .05, p.z), t2.set(0, 1, 0), 8, 1.4, 0); } if (paper || p.vy > -1.2) { p.on = 2; p.b = rnd(6.28); } else { p.vy *= -.35; p.vx *= .55; p.vz *= .55; p.w *= .6; } }
        o.position.set(p.x, p.y, p.z); if (p.on === 2) o.rotation.set(Math.PI / 2, 0, p.b, 'YXZ'); else o.rotation.set(p.a, p.b, p.a * .4, 'YXZ'); o.updateMatrix(); im.setMatrixAt(i, o.matrix);
      } if (ch) im.instanceMatrix.needsUpdate = true;
    }
  }
  struck(q, k, p) {
    const m = this.m, l = Math.hypot(p.vx, p.vz) || 1, x = -p.vx / l, z = -p.vz / l; this.log.met++; q.jolt(x * 3, z * 3); m.sound.at(q.pos).thud(3);
    if (k === 'bottle') { q.health = Math.max(4, q.health - 9); q.bleed = Math.min(1, q.bleed + .3); q.bonePos('Head', t1); m.blood.burst(t1, t2.set(x, .4, z), 16, 2.4); m.blood.paint(q.av, 'face', 120, 2, [rnd(-4, 4), 171, 9]); m.sound.at(q.pos).crunch(.3); m.stagger(q); } else if (k === 'cup') { p.wet = 1; q.bonePos('Head', t1); m.blood.dirt(t1, t2.set(x, .5, z), 26, 2.4, 0); if (Math.random() < .35) m.stagger(q); } else if (k === 'flare') { q.health = Math.max(4, q.health - 6); m.stagger(q); }
    if (q === m.active || k !== 'roll' && Math.random() < .5) m.hud.feed(say(T[k], '', q.name), q === m.active); if (k !== 'roll') m.sound.ooh();
  }

  // ---------------- pitch invaders ----------------
  vault(p, x, z, out, X = x, Z = z) { const s = Math.sign(z), a = s * (F.bz + 1.3), b = s * (F.bz - 1); p.v = { t: 0, x, X, z: out ? b : a, Z: out ? a : b, out }; if (!out) { p.fullReset(); p.pos.set(x, 0, a); p.job = 'in'; } }
  invasion(dt) {
    const m = this.m, I = this.inv;
    if (!I) { for (const i of [0, 1]) if (this.mad[i] > 1.9 && m.clock > this.invC && this.invs < 1 && m.state === 'play' && m.time < m.cfg.half - 10 && this.prey[i]?.up) { this.start(i); break; } return; }
    I.t += dt; const q0 = I.q?.up ? I.q : (I.q = m.nearest(m.teams[1 - I.i], I.men[0].pos));
    for (const p of I.men) {
      if (p.gone || p.v || !p.up || p.act) continue; if (p.job === 'held') { const g = p.by; if (!g?.up) { p.job = 'in'; continue; } p.want.copy(g.vel); p.face = g.yaw; const dx = g.pos.x - p.pos.x, dz = g.pos.z - p.pos.z; p.want.x += (dx - Math.cos(g.yaw) * .55) * 3; p.want.z += (dz + Math.sin(g.yaw) * .55) * 3; continue; }
      if (I.t > 15 || !q0) { p.job = 'flee'; const s = Math.sign(p.pos.z || 1); if (Math.abs(p.pos.z) > 35) { this.vault(p, p.pos.x, p.pos.z, 1); continue; } m.go(p, p.pos.x, s * 36, true); continue; }
      const d = dist(p.pos, q0.pos); p.face = undefined; p.strafe = false; m.go(p, q0.pos.x + q0.vel.x * .3, q0.pos.z + q0.vel.z * .3, true); p.wing = d > 9; if (d < 1.7 && p.cool <= 0) { m.strike(p); p.cool = rnd(1.4, 2.4); if (!q0.grudge && !q0.ctl) { q0.grudge = p; q0.grudgeT = 5; } }
    }
    if (I.t > 3.5 && !I.g) { I.g = 1; this.guards.forEach((g, i) => this.vault(g, clamp(I.x + (i ? 9 : -9), -50, 50), I.z)); m.hud.feed('Die Ordner sind auch schon wach.'); }
    if (I.g) for (const g of this.guards) {
      if (g.gone || g.v || !g.up || g.act) continue; g.face = undefined; g.strafe = false; let f = g.hold1; if (f && (f.job !== 'held' || !f.up)) f = g.hold1 = null;
      if (f) { const s = Math.sign(g.pos.z || 1); if (Math.abs(g.pos.z) > 34.8) { this.vault(g, g.pos.x, g.pos.z, 1); this.vault(f, f.pos.x, g.pos.z, 1); g.hold1 = null; } else m.go(g, g.pos.x, s * 36, false, .8); continue; }
      f = I.men.filter(p => !p.gone && p.up && !p.v && p.job !== 'held').sort((a, b) => dist(a.pos, g.pos) - dist(b.pos, g.pos))[0]; if (!f) { const s = Math.sign(g.pos.z || 1); if (I.men.some(p => p.v || p.job === 'held' || p.state === 'rag' && !p.koed)) { g.want.set(0, 0, 0); continue; } if (Math.abs(g.pos.z) > 35) this.vault(g, g.pos.x, g.pos.z, 1); else m.go(g, g.pos.x, s * 36, false); continue; }
      m.go(g, f.pos.x + f.vel.x * .2, f.pos.z + f.vel.z * .2, true); if (dist(g.pos, f.pos) < 1.05) { f.job = 'held'; f.act = null; f.by = g; f.wing = 0; g.hold1 = f; m.hud.feed(`${g.name} führt ${f.name} ab. Stadionverbot bis Dienstag.`); }
    }
    if (I.t > 6 && [...I.men, ...this.guards].every(p => p.gone || p.koed)) { this.inv = null; this.invC = m.clock + 60; }
  }
  start(i) {
    const m = this.m, q = this.prey[i], n = 1 + (this.mad[i] > 2.6 || Math.random() < .4 ? 1 : 0), s = Math.sign(q.pos.z || 1), x = clamp(q.pos.x + rnd(-6, 6), i ? 6 : -50, i ? 50 : 10), men = this.fans.filter(f => f.side === i).slice(0, n); men.forEach((f, k) => { this.vault(f, clamp(x + k * 2.2, -51, 51), s); f.health = 48; f.fast = .95; f.koed = f.koSaid = false; });
    this.inv = { i, t: 0, men, q, x, z: s }; this.invs++; this.log.inv++; this.mad[i] *= .45; m.hud.big('PLATZSTURM!', `${n > 1 ? 'Zwei Fans wollen' : 'Ein Fan will'} zu ${q.name}`, 2.4); m.sound.roar(.9, 4); m.stadium.excite = 1.4;
  }
}
