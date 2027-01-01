// Prüft das Regelwerk ohne Browser: node test/regelwerk.mjs [spiele|eingaben|folgen|liga|tempo] [Vereinsnummer]
// Ohne Angabe läuft alles. Jeder Lauf ist durch Startwerte festgelegt und wiederholbar.
import { readFileSync } from 'node:fs';
import { parseCore } from '../src/core/assets.js';
import { V3, F, seed, clamp } from '../src/core/math.js';
import { WX, clearGround, ground } from '../src/core/ground.js';
import { initRig } from '../src/anim/rig.js';
import { silentEnv } from '../src/sim/silent.js';
import { Match, SQUAD } from '../src/sim/match.js';
import { FORM } from '../src/sim/squads.js';

const store = new Map(), fakeStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => { store.set(k, String(v)); } };
const setStorage = value => Object.defineProperty(globalThis, 'localStorage', { value, configurable: true, writable: true });
setStorage(fakeStorage); const league = await import('../src/sim/league.js'), { CLUBS } = league;

const file = readFileSync(new URL('../assets/core.bin', import.meta.url));
initRig(parseCore(file.buffer.slice(file.byteOffset, file.byteOffset + file.length)));

const [part, only] = process.argv.slice(2), DT = 1 / 60; let failed = 0;
const check = (ok, text) => { if (!ok) failed++; console.log((ok ? 'ok      ' : 'FEHLER  ') + text); };
const wants = name => !part || part === name;

// ---------- Handwerkszeug ----------
/** Spiel mit Protokoll der Meldungen in m.said */
function game(nr, { club = 2, season = {}, bot = false, wet = 0, ...more } = {}) {
  seed(nr); WX.wet = wet; const env = silentEnv(), said = []; env.hud.feed = text => said.push(text);
  env.hud.big = (title, line) => said.push(`${title} ${line}`);
  const c = CLUBS[club], m = new Match(env, { half: 120, diff: c.diff, aggr: c.aggr, tough: c.tough, ref: .5, crowd: true, slowmo: false, ...more }, c, season);
  m.bot = bot; m.said = said; return m;
}
const input = (more = {}) => ({ dir: new V3(more.x || 0, 0, more.z || 0), sprint: false, shootHeld: false, passHeld: false, ...more });
const idle = input();
function tick(m, inp = idle, dt = DT) { m.update(dt, inp); for (const p of m.cast) p.anim(dt, m.ball.pos, 1); }
/** n Takte; Tasten (Kanten) wirken nur im ersten; endet, sobald until wahr ist */
function run(m, seconds, inp = idle, until = null) {
  const later = { ...inp }; for (const k of ['pass', 'lob', 'slide', 'elbow', 'fly', 'sw', 'bribe', 'threat', 'shootUp']) later[k] = 0;
  for (let i = 0; i < seconds * 60; i++) { tick(m, i ? later : inp); if (until && until()) return true; } return !until;
}
const put = (p, x, z, yaw = p.team.dir * Math.PI / 2) => { p.pos.set(x, 0, z); p.vel.set(0, 0, 0); p.yaw = yaw; p.reset(); p.anim(DT, null, 0); };
/** laufendes Spiel, in dem alle weit weg in der linken hinteren Ecke stehen, außer den Torwarten */
function empty(nr, more) {
  const m = game(nr, more); run(m, 1.3); m.guard = 0; let n = 0;
  for (const p of m.all) if (!p.gk) { put(p, -50 + n % 8 * 1.5, -33 + (n / 8 | 0) * 1.5); n++; }
  m.ball.place(0, 0); m.ball.lastTeam = m.teams[0]; for (const t of m.teams) t.recv = null; return m;
}
const give = (m, p) => {
  const b = m.ball; b.place(p.pos.x + Math.sin(p.yaw) * .5, p.pos.z + Math.cos(p.yaw) * .5); b.owner = b.last = p; b.lastTeam = p.team;
  if (!p.team.id) m.active = p; b.safe = 0;
};
const freeze = (m, ...men) => { for (const p of men) p.cool = 1e9; };
const rate = (n, trial) => { let k = 0; for (let i = 0; i < n; i++) if (trial(100 + i)) k++; return k / n; };
const pct = v => Math.round(v * 100) + ' %';

// ---------- Unverletzliches ----------
const STATES = { kickoff: 1.3, play: 1e9, goal: 5.4, set: 5.8, brawl: 11, break: 1e9 }, ACTS = ['play', 'rag', 'out'];
/** wirft beim ersten Verstoß */
function watch(m, w, dt) {
  const b = m.ball, bad = text => { throw new Error(`${text} (Spielzeit ${m.time.toFixed(1)}, Zustand ${m.state})`); }, ok = v => Number.isFinite(v.x + v.y + v.z);
  if (!ok(b.pos) || !ok(b.vel)) bad('Ball ist keine Zahl');
  const beyond = b.out > 0 ? 70 : 2.5; // über die Bande geschossen fliegt er bis zum Abstoß weiter in die Ränge
  if (Math.abs(b.pos.x) > F.bx + beyond || Math.abs(b.pos.z) > F.bz + beyond || b.pos.y < .05) bad(`Ball außerhalb der Welt: ${b.pos.x.toFixed(1)}, ${b.pos.y.toFixed(1)}, ${b.pos.z.toFixed(1)}`);
  if (!(m.state in STATES)) bad('unbekannter Zustand'); if (m.stT > STATES[m.state]) bad('Zustand dauert zu lange');
  for (const p of m.cast) {
    if (!ok(p.pos) || !ok(p.vel) || !Number.isFinite(p.yaw + p.health + p.stam + p.legs + p.hated + p.bh)) bad(`${p.name} ist keine Zahl`);
    if (!ACTS.includes(p.state)) bad(`${p.name}: Zustand ${p.state}`);
    if (!Number.isFinite(p.skin[3] + p.skin[100])) bad(`${p.name}: Haut ist keine Zahl`);
    if (!p.gone && !p.v && (Math.abs(p.pos.x) > F.bx + .35 || Math.abs(p.pos.z) > F.bz + .35)) bad(`${p.name} außerhalb der Bande`);
    if (p.holding && !(b.held && b.owner === p)) bad(`${p.name}: Hände und Ball passen nicht zusammen`);
    if (p.gone && p.visible) bad(`${p.name} ist weg, aber sichtbar`);
    w.leave[p.id] = p.leave && !p.gone && m.state === 'play' && p.state === 'play' ? (w.leave[p.id] || 0) + dt : 0;
    if (w.leave[p.id] > 45) bad(`${p.name} geht nach Rot nicht vom Platz`);
  }
  if (b.owner && (!b.owner.up || b.owner.team.id > 1)) bad('Ballführender kann nicht spielen');
  for (const t of m.teams) if (t.players.filter(p => p.gk && !p.out && !p.koed).length > 1) bad('zwei Torwarte');
  const still = m.state === 'play' && Math.hypot(b.pos.x - w.x, b.pos.z - w.z) < 1.2;
  if (still) w.t += dt; else { w.t = 0; w.x = b.pos.x; w.z = b.pos.z; }
  w.worst = Math.max(w.worst, w.t); if (w.t > 7) bad(`Ball steckt fest bei ${b.pos.x.toFixed(1)}, ${b.pos.z.toFixed(1)}`);
}
/** ein ganzes Spiel mit zwei Halbzeiten; liefert eine Kurzfassung */
function whole(nr, dt, options) {
  const m = game(nr, { bot: true, half: 60, ...options }), w = { x: 0, z: 0, t: 0, worst: 0, leave: [] }; let steps = 0;
  for (m.half = 1; ; m.secondHalf()) {
    while (m.state !== 'break') { tick(m, idle, dt); watch(m, w, dt); if (++steps > 600 / dt) throw new Error('Spiel endet nicht'); }
    if (m.half === 2 || m.koWin) break;
  }
  const [a, b] = m.teams;
  return { m, text: `${a.score}:${b.score}, Fouls ${a.stats.fouls}/${b.stats.fouls}, K.o. ${a.stats.ko}/${b.stats.ko}${m.koWin ? ', K.o.-Sieg' : ''}`, print: [a.score, b.score, a.stats.shots, b.stats.fouls, m.ball.pos.x, m.all.reduce((s, p) => s + p.pos.x, 0)].join(), worst: w.worst };
}

if (wants('spiele')) for (const club of CLUBS) {
  if (only !== undefined && club.id !== +only) continue;
  for (const dt of [1 / 60, 1 / 30]) {
    try { const r = whole(club.id * 10 + 1, dt, { club: club.id, wet: +(club.wx[1] === 'regen') }); check(true, `${club.name}, Takt 1/${Math.round(1 / dt)}: ${r.text}, Ball höchstens ${r.worst.toFixed(1)} s am Fleck`); } catch (e) {
      check(false, `${club.name}, Takt 1/${Math.round(1 / dt)}: ${e.message}`);
    }
  }
}
if (wants('spiele') && only === undefined) {
  clearGround(); const a = whole(5, 1 / 60, { half: 25 }).print; clearGround();
  check(a === whole(5, 1 / 60, { half: 25 }).print, 'gleicher Startwert, gleiches Spiel');
  try { const r = whole(77, 1 / 60, { half: 45, aggr: 1, ref: 0, crowd: false }); check(true, `ohne Schiri und Publikum: ${r.text}`); } catch (e) {
    check(false, 'ohne Schiri: ' + e.message);
  }
}

// ---------- Eingaben ----------
function inputs() {
  const mates = m => m.teams[0].players, foes = m => m.teams[1].players;
  const duel = (nr, gap = 1.2) => {
    const m = empty(nr), me = mates(m)[9], him = foes(m)[6]; put(me, 0, 0); put(him, gap, 0, -Math.PI / 2); freeze(m, him); m.active = me;
    return { m, me, him };
  };

  check(rate(20, nr => { const m = empty(nr), me = mates(m)[9], pal = mates(m)[8]; put(me, 0, 0); put(pal, 15, 3); give(m, me); return run(m, 2.5, input({ x: 1, pass: 1 }), () => m.ball.owner === pal); }) >= .95, 'Pass kommt beim Mitspieler an, und der wird gesteuert');
  {
    const m = empty(1), me = mates(m)[9], pal = mates(m)[8]; put(me, 0, 0); put(pal, 15, 0); put(foes(m)[6], 7.5, 0); give(m, me); m.aimT = 0;
    tick(m, input({ x: 1 })); const c = m.bestPass(me, new V3(1, 0, 0));
    check(m.aimMate === pal && Math.abs(c.to.z) > .8, `Pass sucht den freien Weg am Gegner vorbei (${Math.abs(c.to.z).toFixed(1)} m daneben gezielt)`);
  }
  {
    const m = empty(2), me = mates(m)[9], pal = mates(m)[8]; put(me, 0, 0); put(pal, 14, 0); m.ball.place(1.6, 0); m.ball.vel.set(-4, 0, 0);
    m.active = me; check(run(m, 2.5, input({ x: 1, pass: 1 }), () => m.ball.owner === pal), 'zu früh gedrückter Pass wird vorgemerkt');
  }
  {
    // wie in der alten Fassung hält ein gut stehender Torwart fast jeden Kopfball; ohne ihn muss der Ball drin sein
    const cross = (nr, guarded) => {
      const m = empty(300 + nr), me = mates(m)[8], pal = mates(m)[9], keeper = foes(m)[0]; let headed = false;
      put(me, 40, -26); put(pal, 38, nr % 9 - 5);
      if (guarded) put(keeper, 50, nr % 5 - 2); else { keeper.koed = true; keeper.fall(keeper.vel, 1); keeper.pos.set(20, 0, 30); }
      give(m, me); tick(m, input({ z: 1, lob: 1 }));
      run(m, 3.5, idle, () => { headed ||= pal.act?.name === 'header'; return m.state === 'goal'; });
      return { headed, goal: m.state === 'goal' && m.scorer === pal && pal.goals === 1 };
    };
    const N = 24; let headed = 0, held = 0, goals = 0;
    for (let i = 0; i < N; i++) { const a = cross(i, true), b = cross(i, false); headed += a.headed; held += a.goal; goals += b.goal; }
    check(headed >= N * .7, `Flanke wird ${headed} von ${N} Mal geköpft (${held} Tore gegen den stehenden Torwart)`);
    check(goals >= N * .4, `Kopfball ins leere Tor: ${goals} von ${N}`);
  }
  {
    const shot = (nr, x, hold, z = 0) => {
      const m = empty(nr), me = mates(m)[9]; put(me, x, z); give(m, me); let ring = false;
      run(m, hold, input({ shootHeld: true, z: .5 }), () => { ring ||= !!m.aimShot; return false; }); const pow = m.pow;
      tick(m, input({ shootUp: 1, z: .5 })); run(m, 1.8, idle, () => m.state === 'goal'); return { m, me, pow, ring };
    };
    const one = shot(3, 40, .35);
    check(one.ring && one.pow > .4 && one.pow < .6 && one.m.teams[0].stats.shots === 1, `Schuss lädt sich auf (${one.pow.toFixed(2)} nach 0,35 s) und zeigt sein Ziel`);
    const close = rate(24, nr => shot(nr, 42, .3).m.state === 'goal'), far = rate(24, nr => shot(nr, 24, .3).m.state === 'goal');
    check(close > .5 && far < close, `Schuss aus 10 m trifft zu ${pct(close)}, aus 28 m zu ${pct(far)}`);
    const over = rate(60, nr => shot(nr, 34, 1).m.state === 'goal'), good = rate(60, nr => shot(nr, 34, .55).m.state === 'goal');
    check(good > over, `aus 18 m: dosiert ${pct(good)}, voll durchgezogen ${pct(over)}`);
    let dives = 0, saves = 0;
    for (let i = 0; i < 20; i++) {
      const m = empty(500 + i), me = mates(m)[9], g = foes(m)[0]; put(me, 34, 0); give(m, me); tick(m, input({ shootUp: 1, z: .6 })); let d = false;
      run(m, 1.8, idle, () => { d ||= !!g.act && g.act.name.startsWith('dive'); return m.state === 'goal'; }); dives += d;
      saves += m.said.some(s => s.startsWith(g.name) || s.includes('Glanzparade'));
    }
    check(dives >= 6 && saves >= 2, `Torwart hechtet bei ${dives} von 20 Schüssen, hält ${saves}`);
  }
  {
    const won = rate(40, nr => {
      const { m, me, him } = duel(nr); give(m, him); m.active = me; return run(m, .9, input({ pass: 1 }), () => m.ball.owner === me);
    });
    check(won > .6, `Tackling gewinnt zu ${pct(won)} den Ball`);
  }
  {
    // wer hämmert, behält den eroberten Ball; ein gewollter Pass kurz danach geht trotzdem hinaus
    const after = (nr, every, later) => {
      const { m, me, him } = duel(nr); give(m, him); m.active = me; let at = -1;
      for (let i = 0; i < 140; i++) {
        tick(m, input({ x: 1, pass: +(at < 0 || !later ? i % every === 0 : i === at + later) })); if (at < 0 && m.ball.owner === me) at = i;
        if (at >= 0 && i === at + 48) return m.ball.owner === me ? 1 : -1;
      }
      return 0;
    };
    let won = 0, kept = 0, tries = 0, passed = 0;
    for (const every of [9, 15, 20]) for (let i = 0; i < 20; i++) { const k = after(200 + i, every, 0); won += k !== 0; kept += k > 0; }
    for (let i = 0; i < 20; i++) { const k = after(200 + i, 999, 24); tries += k !== 0; passed += k < 0; }
    check(won > 40 && kept > won * .85, `Tackling gehämmert: ${won} von 60 gewonnen, ${kept} davon behalten`);
    check(tries > 10 && passed > tries * .85, `gewollter Pass 0,4 s nach dem Ballgewinn: ${passed} von ${tries}`);
  }
  {
    const early = (nr, kind) => {
      const m = game(nr); run(m, 2); m.setpiece(m.teams[0], kind === 'shootUp' ? 30 : 0, 0); let sent = false;
      run(m, 6, idle, () => m.stT > .6); if (kind === 'shootUp') run(m, .3, input({ x: 1, shootHeld: true }));
      if (m.state === 'set') { tick(m, input({ x: 1, [kind]: 1 })); sent = m.state === 'set'; }
      run(m, 6, idle, () => m.state === 'play'); run(m, .4); return sent && (kind === 'shootUp' ? m.teams[0].stats.shots > 0 : m.ball.owner !== m.kicker);
    };
    for (const [kind, name] of [['pass', 'Pass'], ['lob', 'Flanke'], ['shootUp', 'Schuss']]) { const k = rate(12, nr => early(nr, kind)); check(k > .9, `Freistoß: ${name} vor dem Pfiff gedrückt zählt (${pct(k)})`); }
    const m = game(5); run(m, .6); tick(m, input({ x: -1, pass: 1 })); const waiting = m.state === 'kickoff'; run(m, 1.2);
    const set = game(6); run(set, 2); set.setpiece(set.teams[0], 0, 0); const mine = set.context({}).own; set.setpiece(set.teams[1], 0, 0);
    check(mine && !set.context({}).own, 'context: beim eigenen Freistoß heißen die Knöpfe schon Pass und Schuss');
    check(waiting && m.ball.owner !== m.kicker, 'Anstoß: Pass vor dem Pfiff gedrückt zählt');
  }
  {
    const won = rate(20, nr => {
      const { m, me, him } = duel(nr, 6); give(m, him); him.think = 1e9; m.active = me;
      return run(m, 4, input({ passHeld: true }), () => m.ball.owner === me);
    });
    check(won > .6, `gehaltene Passtaste jagt den Ballführenden (${pct(won)})`);
  }
  {
    const fell = rate(30, nr => {
      const { m, me, him } = duel(nr, 3); m.active = me;
      return run(m, 1.2, input({ x: 1, slide: 1 }), () => him.state === 'rag' || him.act?.name === 'stagger');
    });
    check(fell > .85, `Grätsche trifft aus 3 m zu ${pct(fell)}`);
  }
  {
    const seen = new Set(); let hits = 0;
    for (let i = 0; i < 24; i++) {
      const { m, me, him } = duel(600 + i); m.active = me; tick(m, input({ elbow: 1 })); seen.add(me.act?.name);
      if (run(m, .7, idle, () => him.state === 'rag')) hits++;
    }
    check(seen.has('elbow') && seen.has('headbutt') && hits > 20, `Ellbogen und Kopfstoß treffen (${hits} von 24)`);
  }
  {
    const { m, me, him } = duel(4, 3.5); m.active = me; tick(m, input({ x: 1, fly: 1 }));
    const hit = run(m, 1, idle, () => him.state === 'rag'), land = run(m, 1, idle, () => me.state === 'rag');
    check(hit && land && me.stam < .75, 'Sprungtritt fällt den Gegner, der Springer landet auf dem Rücken'); me.reset(); me.stam = .1;
    tick(m, input({ fly: 1 })); check(m.said.at(-1).includes('keine Puste'), 'ohne Puste kein Sprungtritt');
  }
  {
    const { m, me, him } = duel(5, 1.2); m.active = me; tick(m, input({ elbow: 1 })); run(m, .6); const down = him.state === 'rag';
    run(m, 9, idle, () => him.free); check(down && him.free && him.health < 100, 'Gefällter steht wieder auf');
  }
  {
    const m = empty(6), list = []; for (let i = 0; i < 4; i++) { put(mates(m)[5 + i], -8 + i * 4, 6); } put(foes(m)[6], 0, 0); give(m, foes(m)[6]);
    freeze(m, foes(m)[6]); foes(m)[6].think = 1e9; m.active = mates(m)[5];
    for (let i = 0; i < 4; i++) { tick(m, input({ sw: 1 })); list.push(m.active.name); run(m, .2); } check(new Set(list).size >= 3, `Wechsel geht reihum: ${list.join(', ')}`);
  }
  {
    const { m, me } = duel(7, 8); give(m, me); tick(m, input({ slide: 1 })); const plain = m.said.at(-1); m.hintT = 0;
    m.keys = { slide: 'Leertaste', elbow: 'F', pass: 'J', shoot: 'K', bribe: 'B', threat: 'R' }; me.reset(); give(m, me);
    tick(m, input({ slide: 1 }));
    check(plain.startsWith('Gegrätscht wird ohne Ball') && !/\b[A-Z]\b|taste/.test(plain) && m.said.at(-1).includes('Pass: J'), 'Hinweise nennen Tasten nur, wenn es welche gibt');
    const all = ['foul', 'ball', 'referee']; m.keys = null;
    check(all.every(w => !/\b[A-Z]\b|taste/i.test(m.hint(w))), 'kein Hinweis ohne Namen nennt eine Taste');
  }
  {
    const { m, me, him } = duel(8, 5); let learnt = 0; m.rookie = 3; m.onLearnt = () => learnt++; m.time = 7; give(m, him); him.think = 1e9;
    m.active = me; run(m, .3); const hinted = m.said.some(s => s.startsWith('Hier wird selten')); put(him, me.pos.x + 1, me.pos.z);
    tick(m, input({ elbow: 1 })); run(m, 1); check(hinted && learnt === 1 && m.rookie === null, 'Neuling bekommt einen Hinweis bis zum ersten Foul');
  }
  {
    const { m, me, him } = duel(9, 1.2); const c = m.context({}); check(c.foulNear && !c.own && !c.theirs, 'context: Gegner in Reichweite');
    give(m, me); check(m.context({}).own && !m.context({}).foulNear, 'context: eigener Ball'); give(m, him);
    check(m.context({}).theirs, 'context: Ball beim Gegner');
  }
}
if (wants('eingaben')) inputs();

// ---------- Folgen ----------
function consequences() {
  const mates = m => m.teams[0].players, foes = m => m.teams[1].players, beside = (m, p, d = 1.4) => {
    const r = m.tr.ref; r.reset(); r.pos.set(p.pos.x + d, 0, p.pos.z);
  };
  const foul = (m, p, o, sev, ko = false) => m.tr.onHit(p, o, 'slide', sev, ko);
  {
    const m = empty(1, { season: { cash: 2 } }), me = mates(m)[9]; put(me, 0, 0); m.active = me; m.tr.cash = 20;
    for (let i = 0; i < 10 && m.tr.side !== 0; i++) { m.tr.side = -1; beside(m, me, 4); m.tr.bribeC = 0; tick(m, input({ bribe: 1 })); }
    const bills = m.tr.items.filter(i => i.kind === 'bill' && i.on).length;
    check(m.tr.side === 0 && m.tr.cash < 20 && bills >= 6 && m.tr.label().includes('gekauft'), `Umschlag kauft den Schiri (${bills} Scheine in der Luft)`);
    let called = 0;
    for (let i = 0; i < 100; i++) { m.tr.call = null; m.tr.judge(me, foes(m)[5], 1, false, 0); called += !!m.tr.call; } m.tr.side = -1;
    let normal = 0; for (let i = 0; i < 100; i++) { m.tr.call = null; m.tr.judge(me, foes(m)[5], 1, false, 0); normal += !!m.tr.call; }
    check(called < normal / 3, `gekauft pfeift er ${called}, sonst ${normal} von 100 Fouls`); m.tr.call = null;
    m.tr.side = 1; m.tr.bribeC = 0; beside(m, me, 4); tick(m, input({ bribe: 1 })); check(m.tr.side === -1, 'Gegengebot macht ihn neutral');
    m.tr.cash = 0; m.tr.bribeC = 0; beside(m, me, 4); tick(m, input({ bribe: 1 })); check(m.said.at(-1).includes('Kasse ist leer'), 'leere Kasse');
    m.tr.side = 0; m.tr.sideT = .1; run(m, .3); check(m.tr.side === -1, 'das Geld hält nicht ewig'); put(me, 0, 0); m.tr.ref.pos.set(30, 0, 0);
    m.tr.bribeC = 0; tick(m, input({ bribe: 1 })); check(m.said.at(-1).includes('näher an den Schiri'), 'Bestechen nur in der Nähe');
  }
  {
    const m = empty(2), me = mates(m)[9]; put(me, 0, 0); m.active = me;
    for (let i = 0; i < 6; i++) { if (me.out) break; me.yellow = 0; me.act = null; beside(m, me, 1.3); m.tr.threatC = 0; tick(m, input({ threat: 1 })); run(m, .5); } check(m.tr.fear[0] > .85 && m.tr.label().includes('Angst') && m.tr.covers(me), 'Drohen macht dem Schiri Angst');
  }
  {
    const m = empty(3), p = mates(m)[6]; put(p, 5, 5); m.active = p; m.tr.show(p, 1); const first = p.yellow && !p.leave; m.tr.show(p, 1);
    const red = p.leave && m.tr.cards[0][1] === 1 && m.count(m.teams[0]) === 10; tick(m); const other = m.active !== p;
    run(m, 40, idle, () => p.gone); check(first && red && other && p.gone, 'Gelb, Gelb-Rot, Abgang durch den Tunnel, zu zehnt weiter');
  }
  {
    let slow = 0, n = 0;
    for (let i = 0; i < 40; i++) {
      const m = empty(700 + i), p = m.teams[i % 2].players[2 + i % 8]; put(p, i * 37 % 100 - 50, i * 23 % 66 - 33); m.tr.show(p, 2); n++;
      if (!run(m, 45, idle, () => { m.time = 1; return p.gone; })) slow++;
    }
    check(!slow, `nach Rot verlassen alle den Platz, egal von wo (${n - slow} von ${n})`);
  }
  {
    const m = empty(4); for (let i = 1; i < 6; i++) m.tr.show(foes(m)[i], 2);
    check(m.count(m.teams[1]) === 7, 'Karten allein machen nie weniger als sieben');
  }
  {
    const m = empty(5), p = foes(m)[2], o = mates(m)[9]; put(o, 45, 3); put(p, 44, 3); m.ball.place(45, 5);
    m.tr.call = { t: .01, p, o, x: 45, z: 3, card: 1 }; tick(m);
    const set = m.state === 'set' && m.set.pen && Math.abs(m.ball.pos.x - 41.5) < .1, taker = m.active; let crowdOut = true;
    run(m, 6, idle, () => m.state === 'play');
    for (const q of m.all) if (q !== taker && !q.gk && q.up && Math.hypot(q.pos.x - 41.5, q.pos.z) < 6) crowdOut = false;
    check(set && m.state === 'play' && m.ball.owner === taker && crowdOut && m.tr.log.pens === 1, 'Strafstoß: Ball auf dem Punkt, alle anderen weg, der Schütze hat ihn');
    tick(m, input({ shootUp: 1, z: .6 }));
    check(run(m, 2, idle, () => m.state === 'goal' || m.teams[0].stats.shots > 0), 'Strafstoß wird geschossen');
  }
  {
    const from = (nr, x, z, pen) => {
      const m = game(nr, { club: 3 }); run(m, 2); m.setpiece(m.teams[1], x, z, pen); run(m, 6, idle, () => m.state === 'play'); const n = m.teams[1].stats.shots, k = m.kicker;
      run(m, 4, idle, () => m.teams[1].stats.shots > n || m.ball.owner && m.ball.owner !== k); return m.teams[1].stats.shots > n ? Math.hypot(m.ball.pos.x + F.hx, m.ball.pos.z) : -1;
    };
    const pens = [], frees = []; for (let i = 0; i < 12; i++) { pens.push(from(40 + i, -41.5, 0, true)); const d = from(40 + i, -32, 5, false); if (d > 0) frees.push(d); }
    check(Math.min(...pens) > 10.3, `Gegner schießt den Strafstoß vom Punkt (${Math.min(...pens).toFixed(1)} m)`);
    check(frees.length > 5 && Math.min(...frees) > 19, `und den Freistoß, wo der Ball liegt (${Math.min(...frees).toFixed(1)} m, ${frees.length} von 12 direkt)`);
  }
  {
    const loss = (half, gone, mine) => {
      const m = empty(21, { half, club: 5 }), [p, o] = mine ? [mates(m)[9], foes(m)[5]] : [foes(m)[5], mates(m)[9]]; let sum = 0; m.active = mates(m)[9];
      for (let i = 0; i < gone; i++) m.opp(p.team).players[1 + i].out = true;
      for (let i = 0; i < 60; i++) { put(p, 0, 0); put(o, 1, 0); o.health = 1000; m.hit(p, o, 'elbow'); sum += 1000 - o.health; } return sum / 60;
    };
    const long = loss(300, 0), usual = loss(150, 0), few = loss(150, 5), own = loss(300, 0, true), same = loss(150, 0, true);
    check(long < usual * .65 && few < usual * .5 && Math.abs(own - same) < same * .15, `Treffer der Gegner kosten ${usual.toFixed(0)}, in langen Halbzeiten ${long.toFixed(0)}, in Unterzahl ${few.toFixed(0)}, deine ${own.toFixed(0)}`);
  }
  {
    const m = empty(6), p = foes(m)[7], o = mates(m)[7]; put(o, -10, 5); put(p, -11, 5); m.ball.place(-30, 5);
    m.tr.call = { t: .01, p, o, x: -10, z: 5, card: 0 }; m.ball.owner = null; tick(m);
    check(m.state === 'set' && !m.set.pen && run(m, 6, idle, () => m.state === 'play'), 'Freistoß');
    m.tr.call = { t: .01, p, o, x: 0, z: 5, card: 0 }; tick(m);
    check(m.said.at(-1).startsWith('Vorteil') && m.state === 'play', 'Vorteil läuft weiter');
  }
  {
    const m = empty(7), r = m.tr.ref, me = mates(m)[9]; put(me, 0, 0); m.active = me; r.health = 5; beside(m, me, 1.1); tick(m, input({ elbow: 1 }));
    run(m, 5, idle, () => r.koed && m.tr.label() === 'Schiri k. o.');
    check(r.koed && !m.tr.law && m.said.some(s => s.startsWith('SCHIRI K.O.')), 'Schiri k. o., keiner pfeift mehr');
    run(m, 5); m.secondHalf();
    check(m.tr.ref !== r && m.cast.includes(m.tr.ref) && !m.cast.includes(r) && m.tr.law && m.tr.strict > .7, 'zur zweiten Halbzeit kommt ein strengerer');
    check(m.tr.men.length === m.cast.length - 22, 'Besetzung bleibt vollständig');
  }
  {
    const m = empty(8), me = mates(m)[9], r = m.tr.ref; put(me, 0, 0); m.active = me; r.health = 500; m.tr.strict = 1e-9; beside(m, me, 1.1);
    tick(m, input({ elbow: 1 })); run(m, 14, idle, () => me.red); check(me.red, 'wer den Schiri umhaut, sieht Rot, sobald der wieder steht');
  }
  {
    const m = empty(9, { aggr: .9 }); for (const p of m.all) if (!p.gk) put(p, (p.idx - 5) * 2 + p.team.id, p.team.id * 3 - 1);
    const a = mates(m)[5], o = foes(m)[5]; m.time = 20; m.clock = 40; m.tr.tension = 9; foul(m, a, o, .9); const pending = !!m.tr.riot;
    run(m, 1, idle, () => m.state === 'brawl'); const began = m.state === 'brawl' && m.brawl.x < 40;
    let fights = 0, before = m.teams[0].stats.fouls + m.teams[1].stats.fouls;
    const w = { x: 0, z: 0, t: 0, worst: 0, leave: [] }; run(m, 12, idle, () => { watch(m, w, DT); return m.state !== 'brawl'; });
    fights = m.teams[0].stats.fouls + m.teams[1].stats.fouls - before;
    check(pending && began && m.state === 'set' && fights > 3 && m.all.every(p => !p.br), `Rudelbildung: ${fights} Treffer, danach Freistoß`);
  }
  {
    const m = empty(10), q = mates(m)[9]; put(q, -20, 10); q.tough = 50; m.time = 20; m.clock = 60; m.tr.mad[1] = 0; m.tr.mad[0] = 0;
    const p = foes(m)[9]; put(p, 20, 10); p.tough = 50; m.tr.prey[0] = p; m.tr.mad[0] = 3; tick(m); const inv = m.tr.inv;
    check(!!inv && inv.men.length === 2 && inv.men.every(f => f.v && !f.gone), 'Platzsturm: zwei Fans springen über die Bande');
    let attacked = false, held = false; const w = { x: 0, z: 0, t: 0, worst: 0, leave: [] };
    const over = run(m, 70, idle, () => {
      watch(m, w, DT); w.t = 0; attacked ||= inv.men.some(f => f.fouls > 0); held ||= inv.men.some(f => f.job === 'held'); m.time = 20;
      return !m.tr.inv;
    });
    check(over && attacked && [...m.tr.fans, ...m.tr.guards].every(f => f.gone || f.koed), `Fans schlagen zu, Ordner ${held ? 'führen sie ab' : 'kommen'}, danach ist der Platz leer`);
  }
  {
    let thrown = 0, met = 0, said = 0, m = null; // drei Spiele: ein einzelnes schwankt, weil auch Tore und Rudel dazwischenkommen
    for (let nr = 11; nr < 14; nr++) {
      m = empty(nr); const q = mates(m)[9]; put(q, -20, 10); m.time = 0;
      for (let i = 0; i < 40; i++) { m.tr.mad[1] = 3; m.tr.prey[1] = q; m.tr.throwT[1] = 0; m.tr.invs = 1; q.health = 100; if (q.state === 'play') put(q, -20, 10); run(m, 1); }
      thrown += m.tr.log.thrown; met += m.tr.log.met; said += m.said.filter(s => /Flasche|Bier|Klopapier|Bengalo/.test(s)).length;
    }
    check(thrown >= 36 && met >= 4 && said > 0, `${thrown} Würfe, ${met} Treffer`);
    check(m.tr.items.length === 150 && m.tr.items.some(i => i.on === 2) && m.tr.items.filter(i => i.on).every(i => Number.isFinite(i.x + i.y + i.z + i.a) && i.y > 0), 'Geworfenes bleibt liegen');
  }
  {
    const m = empty(12), p = mates(m)[5], o = foes(m)[5]; put(p, 0, 0); put(o, 3, 0); o.grudge = p; o.grudgeT = 10; o.cool = 0; freeze(m, p);
    check(run(m, 3, idle, () => p.state === 'rag' || p.act?.name === 'stagger'), 'Rache am Foulenden');
  }
  {
    const m = empty(13); let shown = null; m.onBrutal = (a, v, s) => { shown = [a, v, s]; }; m.cfg.slowmo = true;
    const p = mates(m)[9], o = foes(m)[5]; m.active = p; put(p, 0, 0); put(o, 1, 0); o.health = 1; p.vel.set(9, 0, 0); m.hit(p, o, 'elbow');
    check(!!shown && o.koed && m.shake > 0 && m.hitstop > 0 && p.kos === 1, 'K.o. löst Zeitlupe, Wackeln und Treffpause aus');
    run(m, 6, idle, () => o.state === 'out'); check(o.state === 'out' && o.out, 'wer k. o. ist, bleibt liegen');
  }
  {
    const m = empty(14);
    for (let i = 0; i < 7; i++) { const o = foes(m)[10 - i]; o.koed = true; o.fall(o.vel, 1); } const ended = run(m, 8, idle, () => m.state === 'break');
    check(ended && m.koWin === m.teams[0] && m.result === 1, 'Sieg durch K.o. bei nur noch vier Gegnern');
  }
  {
    const m = empty(15), g = foes(m)[0]; g.koed = true; g.fall(g.vel, 1); run(m, 6, idle, () => g.out); const n = foes(m).filter(p => p.gk && !p.out);
    check(n.length === 1 && n[0].base === FORM[0] && m.said.some(s => s.includes('geht ins Tor')), `Torwart k. o., ${n[0]?.name} geht ins Tor`);
  }
  {
    const m = empty(16), me = mates(m)[9]; m.ball.place(51, 0); m.ball.last = me; m.ball.vel.set(20, 1, 0); foes(m)[0].pos.set(50, 0, 10);
    run(m, .5, idle, () => m.state === 'goal'); const goal = m.state === 'goal' && m.scorer === me && me.goals === 1; let cheered = false;
    run(m, 5.5, idle, () => { cheered ||= !!me.act && me.act.name.startsWith('cheer'); return m.state !== 'goal'; });
    check(goal && cheered && m.state === 'kickoff' && m.kickTeam === 1 && m.teams[0].score === 1, 'Tor, Jubel, Anstoß für den Gegner');
    check(m.teams[0].players.every(p => p.gk || Math.hypot(p.pos.x, p.pos.z) > 9.5), 'Abstand beim Anstoß');
  }
  {
    const m = empty(17), me = mates(m)[9]; m.ball.place(51, 5); m.ball.last = me; m.ball.lastTeam = m.teams[0]; m.ball.vel.set(24, 6, 0);
    check(run(m, 6, idle, () => m.ball.owner?.gk), 'Abstoß durch den Torwart') ; m.ball.place(0, 36); m.ball.pos.y = 1.5; m.ball.last = me;
    m.ball.lastTeam = m.teams[0]; m.ball.vel.set(0, 9, 14);
    check(run(m, 6, idle, () => m.ball.owner?.team.id === 1), 'über die Bande: der andere bekommt den Ball');
  }
  {
    const m = empty(18); m.ball.place(0, 0); m.ball.pos.set(54, .112, 4.3); m.ball.px = 54;
    check(run(m, 5, idle, () => !!m.ball.owner) && m.teams[0].score + m.teams[1].score === 0, 'Ball hinter dem Netz: kein Tor, Abstoß');
  }
  {
    const m = game(19, { bot: true, half: 20 }); run(m, 60, idle, () => m.state === 'break'); const h = mates(m)[5].health = 50; m.secondHalf();
    check(m.half === 2 && m.state === 'kickoff' && m.kickTeam === 1 && mates(m)[5].health === h + 20, 'zweite Halbzeit: Gegner stößt an, alle erholen sich etwas');
  }
  {
    clearGround(); const m = empty(20, { wet: 1 }), me = mates(m)[9]; put(me, 0, 0); m.active = me; me.vel.set(7, 0, 0);
    tick(m, input({ x: 1, slide: 1 })); run(m, 1.5);
    check(me.av.mud[0] > .1 && ground.data.some(v => v > 0), 'nasser Platz: Schlamm auf Hose und Rasen'); WX.wet = 0;
  }
}
if (wants('folgen')) consequences();

// ---------- Liga ----------
async function season() {
  const S = league.season, names = SQUAD[0], cleared = () => {
    Object.assign(S, { stage: 0, lost: 0, titles: 0, log: [], inj: {}, wear: {}, scars: {}, hurt: {}, heirs: {}, cash: 3, foe: [], feud: null });
  };
  const fresh = nr => import(`../src/sim/league.js?${nr}`); seed(1); cleared();
  let b = league.book(1, '3:1', { men: [], cash: 2, foe: [1], feud: null }, names);
  check(S.stage === 1 && S.cash === 3 && b.text.includes('Grobmotorik') && league.table()[0].state === 'won' && league.table()[0].result === '3:1' && league.table()[1].state === 'now', 'Sieg führt zum nächsten Verein');
  check((await fresh(1)).season.stage === 1, 'Spielstand übersteht das Neuladen');
  b = league.book(0, '1:1', { foe: [2, 3] }, names);
  check(S.stage === 1 && b.text.startsWith('Unentschieden') && S.foe.length === 2, 'Remis: noch einmal, angeschlagene Gegner fehlen');
  league.book(-1, '0:1', { feud: { i: 4, name: names[4] } }, names); check(S.lost === 1 && S.feud.i === 4, 'Niederlage zählt, die Fehde bleibt');
  league.book(-1, '0:1', {}, names); b = league.book(-1, '0:1', {}, names);
  check(S.stage === 0 && S.lost === 0 && b.title === 'Saison vorbei', 'dritte Niederlage beendet die Saison');
  cleared(); for (let i = 0; i < 6; i++) b = league.book(1, '1:0', {}, names);
  check(b.title === 'Meister!' && S.titles === 1 && S.stage === 0, 'sechs Siege: Meister');
  cleared();
  for (let i = 0; i < 40; i++) league.book(0, '0:0', { men: [{ i: 3, ko: true, sev: 1 }, { i: 4, red: true }, { i: 5, legs: .8 }] }, names);
  check(!!S.heirs[3] && league.roster(names)[3] !== names[3] && S.wear[5] > 0 && Object.keys(S.inj).length <= 5, `Karriereende: ${league.roster(names)[3]} kommt aus der Jugend`);
  check(league.brief(names).out.includes(4) && league.injured(names).some(t => t.includes('Rotsperre')), 'Rot sperrt für ein Spiel');
  cleared(); S.inj[2] = { n: 2, what: 'Rippenbruch' }; S.scars[1] = 2; S.wear[5] = .3; S.heirs[6] = 'Splitt'; S.foe = [3];
  S.feud = { i: 1, name: names[1] }; const m = game(1, { season: league.brief(names) }), p = m.teams[0].players;
  check(p[2].name === 'Zivi' && p[1].av.scars.length === 2 && p[5].legs === .3 && p[5].av.bandage && p[6].name === 'Splitt' && m.teams[1].players[3].name === 'Aushilfe' && p[1].hated === 3, 'Kader der Liga steht auf dem Platz');
  p[1].koed = true; p[1].koSev = 1; const r = m.report(league.roster(names));
  check(r.men.length === 10 && r.men.find(x => x.i === 1).ko && r.feud.i === 1 && r.cash === 3, 'Spielbericht für die Liga');
  for (const [text, what] of [['{kaputt', 'kaputtes JSON'], ['{"stage":99}', 'unmöglicher Spieltag'], ['{"stage":"2","lost":[]}', 'falsche Typen'], ['[]', 'falsche Form']]) {
    store.set('blutgraetsche_liga', text); check((await fresh('k' + what)).season.stage === 0, `Speicher mit ${what} stört nicht`);
  }
  store.set('blutgraetsche_liga', JSON.stringify({ stage: 2, lost: 1, titles: 'x', log: ['1:0', 5], inj: { 4: { n: 9, what: 'x' }, 77: { n: 1, what: 'x' }, 6: { n: 2, what: 'Kieferbruch' } }, wear: { 1: 'viel', 2: 7 }, cash: 99, foe: [1, 1, 50], feud: { i: 3, name: 5 } }));
  const odd = (await fresh('odd')).season;
  check(odd.stage === 2 && odd.titles === 0 && Object.keys(odd.inj).join() === '6' && odd.wear[2] === .4 && !odd.wear[1] && odd.cash === 9 && odd.foe.join() === '1' && odd.feud === null, 'nur glaubwürdige Werte werden übernommen');
  setStorage(new Proxy({}, { get() { throw new Error('gesperrt'); } })); const locked = await fresh('locked'); let threw = false;
  try { locked.book(1, '1:0', {}, names); } catch { threw = true; } check(!threw && locked.season.stage === 1, 'gesperrter Speicher: Liga läuft trotzdem');
  setStorage(fakeStorage);
}
if (wants('liga')) await season();

// ---------- Tempo ----------
if (wants('tempo')) {
  const m = game(3, { bot: true, half: 90 }), times = [], sim = [];
  for (let i = 0; i < 3000 && m.state !== 'break'; i++) {
    const a = performance.now(); m.update(DT, idle); const b = performance.now(); for (const p of m.cast) p.anim(DT, m.ball.pos, p.idx % 3);
    times.push(performance.now() - a); sim.push(b - a);
  }
  const cut = times.slice(600).sort((a, b) => a - b), rules = sim.slice(600).sort((a, b) => a - b), median = cut[cut.length >> 1];
  check(median < 1.5, `Takt mit ${m.cast.length} Figuren: Median ${median.toFixed(2)} ms, davon Regeln ${rules[rules.length >> 1].toFixed(2)} ms, 95 % unter ${cut[cut.length * .95 | 0].toFixed(2)} ms`);
}
console.log(failed ? `${failed} Fehler` : 'alles in Ordnung'); process.exit(failed ? 1 : 0);
