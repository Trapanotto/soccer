// Ablauf: Start, Menü, Anpfiff, Spielbild, Zeitlupe, Wiederholung, Halbzeit, Ende. Regeln, Bild und Ton leben in ihren Modulen.
import { loadCore, loadTextures } from './core/assets.js';
import { initRig } from './anim/rig.js';
import { V3, F, clamp, damp } from './core/math.js';
import * as league from './sim/league.js';
import { Match, SQUAD } from './sim/match.js';
import { Ball } from './sim/ball.js';
import { Renderer } from './gfx/renderer.js';
import { MOBILE } from './gfx/quality.js';
import { Ui } from './ui/ui.js';
import { Input } from './ui/input.js';
import { Sound } from './audio/sound.js';
import { Camera, foulAngle } from './camera.js';
import { Replay } from './replay.js';

const query = new URLSearchParams(location.search), DEMO = query.has('demo');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const INTRO = 3.4, SLOW = 2.4, BREAK_WAIT = 1.6;         // Sekunden: Einflug, Zeitlupe, vom Pfiff bis zur Bilanz
const STEP = 1 / 30, MAX_STEPS = 3, MAX_GAP = .5;        // größter Rechenschritt; längere Lücken (Tabwechsel) zählen nicht
const CAMERAS = ['Kamera: nah', 'Kamera: TV', 'Kamera: Verfolger'];
const KEYS = {                                           // Tastennamen in Hinweisen; auf dem Bildschirm steht alles an den Knöpfen
  touch: null, keys: { slide: 'Leertaste', elbow: 'F', pass: 'J', shoot: 'K', bribe: 'B', threat: 'R' },
  pad: { slide: 'X', elbow: 'RB', pass: 'A', shoot: 'B', bribe: 'linkem Stick (drücken)', threat: 'rechtem Stick (drücken)' },
};
const LESSONS = {                                        // im ersten Spiel: beim Anstoß und wenn der Gegner zum ersten Mal den Ball hat
  keys: ['W A S D laufen, Shift sprinten, J passen, K halten: Schuss.', 'Ohne Ball: J Tackling, Leertaste Grätsche, Q Spieler wechseln.'],
  pad: ['Stick laufen, RT sprinten, A passen, B halten: Schuss.', 'Ohne Ball: A Tackling, X Grätsche, LB Spieler wechseln.'],
};
const LAW_TIME = 7, LAW_HOLD = 1.5, REF_CLOSE = 3;      // so lange nach einem Foul ist der Schiri ansprechbar (s), so lange bleiben seine Knöpfe mindestens; so nah will man zu ihm (m)

const names = SQUAD[0], ui = new Ui({ league, squad: names }), { hud, settings } = ui;
const input = new Input(), sound = new Sound(), camera = new Camera(), replay = new Replay(), canvas = document.getElementById('c');
let renderer = null, match = null, isLeague = false, stale = true;

/** Zustand des Ablaufs, für Tests unter window.G erreichbar. mode: load, menu, play, paused, break, end */
const G = window.G = {
  mode: 'load', ready: false, manual: false, ui, input, sound, camera, replay,
  slow: 0, slowT: 0, slowAngle: 0, attacker: null, victim: null,     // Zeitlupe
  pace: 1,                                               // Zeitmaß des Spiels
  phase: '', side: false,                                // Spielphase des letzten Bilds; zuletzt genannte Angriffsrichtung (true: nach oben)
  lesson: 0, lessonT: 0, ran: false, kicked: false,      // Tastenkunde: Schritt, Zeit, was schon benutzt wurde
  fouls: 0, lawT: 0, refT: 0,                            // Anlass für die Schiri-Knöpfe
  tier: -1, held: 0,                                     // Grafikstufe und wie lange sie schon hält, in Sekunden
  over: 0, tip: -1, tick: 0, foot: 0,                    // Zeit seit dem Schlusspfiff, bis zum nächsten Hinweis, Bildzähler, Schrittgeräusch
  perf: { sim: 0, anim: 0, draw: 0, frames: 0 },         // Rechenzeit in ms, aufsummiert (tools/messen.mjs)
  get match() { return match; }, get renderer() { return renderer; }, get league() { return isLeague; },
};
/** Bildbeschreibung für den Renderer, immer dasselbe Objekt */
const view = { match: null, camera, dt: 0, time: 0, dof: { focus: 5, amount: 0 }, hurt: 0, slow: 0, markers: false, ball: null };
const context = { own: false, theirs: false, refNear: false, foulNear: false, canBribe: false };
const heroLook = { pos: camera.pos, h: 1.5 };

// ---------- Ablage ----------
const read = key => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key, value) => { try { localStorage.setItem(key, value); } catch { /* privater Modus */ } };
const forget = key => { try { localStorage.removeItem(key); } catch { /* privater Modus */ } };
const RECORD = 'blutgraetsche_rec', LEARNT = 'blutgraetsche_foul', TIER = 'blutgraetsche_stufe', TAUGHT = 'blutgraetsche_tasten', OPEN = 'blutgraetsche_laufend';
/** Bilanz über alle Spiele: Siege, Remis, Niederlagen, Serie, beste Serie */
function record() {
  const r = { w: 0, d: 0, l: 0, s: 0, b: 0 };
  try { const old = JSON.parse(read(RECORD)) || {}; for (const k in r) if (old[k] >= 0) r[k] = old[k] | 0; } catch { /* beschädigt: von vorn */ }
  return r;
}
function tally(result) {
  const r = record(); if (result > 0) { r.w++; r.s++; } else { r.s = 0; if (result) r.l++; else r.d++; }
  r.b = Math.max(r.b, r.s); write(RECORD, JSON.stringify(r));
}
const recordLine = () => { const r = record(); return `Bilanz: Siege ${r.w}, Remis ${r.d}, Niederlagen ${r.l}. Siegesserie ${r.s}, Rekord ${r.b}.`; };

// ---------- verlassene Ligaspiele ----------
/** Seite neu geladen oder geschlossen: Stand merken. Räumt das Handy den Tab im Hintergrund ab, kommt dieses Ereignis nicht, und das Spiel zählt nicht. */
function park() {
  if (!isLeague || !report().begun || G.mode !== 'play' && G.mode !== 'paused' && G.mode !== 'break') return;
  const [a, b] = match.teams; write(OPEN, JSON.stringify({ stage: league.season.stage, result: match.result, score: `${a.score}:${b.score}`, report: match.report(league.roster(names)) }));
}
/** beim nächsten Besuch: Wer im Rückstand gegangen ist, hat verloren. Liefert die Zeile fürs Menü */
function settle() {
  const text = read(OPEN); if (!text) return ''; forget(OPEN);
  try {
    const { stage, result, score, report } = JSON.parse(text); if (stage !== league.season.stage) return '';
    if (!(result < 0)) return 'Das letzte Ligaspiel wurde abgebrochen und zählt nicht.';
    const book = league.book(-1, String(score), report, names); tally(-1); return `Beim Stand von ${score} davongelaufen. ${book.text}`;
  } catch { return ''; }
}

// ---------- Start ----------
/** 'auto' oder feste Stufe; ?gfx=0..3 geht vor */
const wantedTier = () => /^[0-3]$/.test(query.get('gfx') || '') ? +query.get('gfx') : settings.gfx;
/** einen Tag lang mit der bewährten Stufe beginnen; jeder dritte Start versucht es eine höher, falls nur ein schlechter Moment schuld war */
function knownTier() {
  const [tier, day, starts = 0] = (read(TIER) || '').split('@').map(Number); if (!(tier >= 0 && tier <= 3 && Date.now() / 864e5 - day < 1)) return undefined;
  write(TIER, `${tier}@${day}@${starts + 1}`); return Math.min(MOBILE ? 2 : 3, tier + (starts % 3 === 2 ? 1 : 0));
}
/** nur merken, was sich eine Minute gehalten hat, und nie im Stromsparmodus mit 30 Bildern */
function rememberTier() {
  if (settings.gfx !== 'auto' || query.has('gfx') || !renderer || G.held < 60 || renderer.quality.goal === 30) return;
  write(TIER, `${renderer.tier}@${(Date.now() / 864e5).toFixed(2)}@0`);
}

async function boot() {
  let bytes = 0, images = 0; const progress = () => ui.progress((bytes * .55 + images * .45) * .92, 'Spieler ziehen sich um');
  const [core, textures] = await Promise.all([loadCore(p => { bytes = p; progress(); }), loadTextures('lo', p => { images = p; progress(); })]);
  initRig(core);
  try { renderer = new Renderer(canvas, core, textures, wantedTier(), { firstTier: knownTier() }); } catch (e) {
    ui.error('Dieses Spiel braucht WebGL 2. Bitte den Browser aktualisieren oder die Hardwarebeschleunigung einschalten.'); throw e;
  }
  sound.volume(settings.vol); camera.mode = settings.cam; camera.calm = calm; const note = DEMO ? '' : settle(); newMatch(); fit(); listen(); G.ready = true;
  ui.progress(1);
  if (DEMO) kickOff(); else { G.mode = 'menu'; ui.show('start', { note }); }
  requestAnimationFrame(() => setTimeout(requestAnimationFrame, 40, loop)); refineLater(); // erst das Menü zeigen, dann rechnen
}
/** scharfe Texturen erst, wenn das Menü steht, und nur, wo sie sich lohnen */
function refineLater() {
  const net = navigator.connection; if (net && (net.saveData || /2g|3g/.test(net.effectiveType || ''))) return;
  let asked = false;
  const check = () => {
    if (renderer.tier < 2 || !renderer.ready) { setTimeout(check, 1000); return; }
    if (asked) return; asked = true;
    loadTextures('hi').then(t => { renderer.setTextures(t); G.sharp = true; }, () => { /* bleibt bei den kleinen */ });
  };
  setTimeout(check, 600);
}

function listen() {
  ui.on('start', kickOff).on('resume', resume).on('quit', quit).on('setting', changed);
  addEventListener('resize', () => { stale = true; });
  addEventListener('blur', () => { if (G.mode === 'play' && !G.manual) pause(); });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { awake = false; if (G.mode !== 'paused') sound.sleep(false); return; }
    if (G.mode === 'play' && !G.manual) pause(); sound.sleep(true); rememberTier();
  });
  addEventListener('pagehide', park); addEventListener('pageshow', e => { if (e.persisted) forget(OPEN); });
  canvas.addEventListener('webglcontextlost', () => {
    if (G.mode === 'play') pause();
    setTimeout(() => { if (renderer.lost) ui.error('Die Grafik wurde zurückgesetzt. Bitte die Seite neu laden.'); }, 6000);
  });
}
function fit() {
  stale = false; const w = canvas.clientWidth || innerWidth || 1280, h = canvas.clientHeight || innerHeight || 720;
  camera.fit(w, h, input.device === 'touch'); renderer.resize();
  if (G.mode === 'play' && camera.tall !== G.side && !match.bot && !G.manual) pause(); // gedreht: der Angriff läuft jetzt anders herum, das braucht einen Moment
}
/** Bildschirm wach halten, solange gespielt wird: Einflug und Wiederholung laufen ohne Berührung */
let awake = false, lock = null;
async function stayAwake(on) {
  awake = on;
  try {
    if (on && navigator.wakeLock && (!lock || lock.released)) lock = await navigator.wakeLock.request('screen');
    if (!awake && lock) { const old = lock; lock = null; await old.release(); }
  } catch { /* Akku schwach oder nicht erlaubt */ }
}

// ---------- Einstellungen ----------
let rebuild = 0;
function changed(key, value) {
  if (key === 'vol') sound.volume(value);
  else if (key === 'cam') { camera.mode = value; camera.cut(); }
  else if (key === 'gfx') renderer.setQuality(value);
  else if (key === 'blood') renderer.fx.scale = value;
  else if (G.mode === 'menu') { G.dirty = true; clearTimeout(rebuild); rebuild = setTimeout(() => { if (G.mode === 'menu' && G.dirty) newMatch(); }, 180); }
}
let lastVolume = settings.vol || .8;
function toggleSound() {
  if (settings.vol) lastVolume = settings.vol; ui.set('vol', settings.vol ? 0 : lastVolume); hud.feed(settings.vol ? 'Ton an' : 'Ton aus');
}

// ---------- Spiel ansetzen ----------
function newMatch() {
  isLeague = settings.mode === 'liga' && !DEMO; const { diff } = settings;
  const club = isLeague ? league.nextClub() : league.CLUBS[diff < .4 ? 0 : diff < .8 ? 2 : 5];
  const cfg = { half: settings.half, diff, aggr: settings.aggr, ref: settings.ref, slowmo: true, crowd: true };
  if (isLeague) Object.assign(cfg, { diff: club.diff, aggr: club.aggr, tough: club.tough, ref: .5 });
  const [sky, wx] = isLeague ? club.wx : [settings.sky, settings.wx], night = sky === 'nacht', wet = wx === 'regen', { fx, stage } = renderer;
  G.weather = (night ? 'Nachtspiel' : 'Abendspiel') + (wet ? ' im Regen' : ''); renderer.weather({ night, wet, fans: club.fans }); sound.rain(wet);
  fx.clear(); fx.litres = 0; fx.scale = settings.blood; stage.excite = 0;
  match = new Match({ ball: new Ball(), sound, hud, fx, stage }, cfg, club, isLeague ? league.brief(names) : { bent: diff > .8 ? .4 : 0 });
  match.bot = DEMO; match.onBrutal = brutal; if (!DEMO && !read(LEARNT)) teach();
  renderer.setMatch(match); hud.names(match); hud.score(match); replay.reset(match); view.match = match;
  G.dirty = false; G.used = false; G.slow = 0; G.pace = 1; G.over = 0; G.tip = -1; G.attacker = G.victim = null; camera.party = 0; camera.center();
  G.phase = ''; G.lesson = DEMO || read(TAUGHT) ? 0 : 1; G.lessonT = 0; G.ran = G.kicked = false; G.fouls = G.lawT = G.refT = 0;
}
/** Hinweise für Neulinge, nach dem ersten Foul nie wieder */
function teach() { match.rookie = 3; match.onLearnt = () => { write(LEARNT, '1'); G.tip = 2.6; }; }
function brutal(attacker, victim) {
  G.slow = 1; G.slowT = 0; G.attacker = attacker; G.victim = victim;
  G.slowAngle = foulAngle(match.cast, attacker, victim, (attacker.pos.x + victim.pos.x) / 2, (attacker.pos.z + victim.pos.z) / 2);
}

function kickOff() {
  sound.start(); sound.sleep(false); if (G.used || G.dirty) newMatch();
  G.used = true; G.mode = 'play'; ui.show(null); camera.cut(); sound.roar(.5, 2);
  if (!calm) { match.stT = -INTRO; hud.big(match.teams[0].name, `gegen ${match.teams[1].name} · ${G.weather}`, INTRO - .5); }
  G.side = camera.tall; hud.feed(`Du spielst SV Eisenbein in Weiß und greifst nach ${way()} an.`);
}
const way = () => camera.tall ? 'oben' : 'rechts';
const report = () => ({ match, league: isLeague, begun: match.half > 1 || match.time > 0, litres: renderer.fx.litres });
function pause() { G.mode = 'paused'; ui.show('pause', report()); sound.sleep(true); }
function resume() {
  if (stale) fit(); if (G.mode === 'break') match.secondHalf();
  G.mode = 'play'; ui.show(null); sound.start(); sound.sleep(false);
  if (camera.tall !== G.side) { G.side = camera.tall; hud.feed(`Angriff jetzt nach ${way()}.`, 1); }
}
const decided = () => match.state === 'break' && (match.half === 2 || !!match.koWin);
function halfTime() {
  endCloseUp(); if (DEMO) { match.secondHalf(); return; }
  G.mode = 'break'; ui.show('halbzeit', report());
}
const bookMatch = result => { const [a, b] = match.teams; return league.book(result, `${a.score}:${b.score}`, match.report(league.roster(names)), names); };
function finish() {
  forget(OPEN); endCloseUp(); G.mode = 'end'; if (!DEMO) tally(match.result);
  const book = isLeague ? bookMatch(match.result) : null; ui.show('ende', { ...report(), book, note: DEMO ? '' : recordLine() }); sound.roar(.7, 3); rememberTier();
}
/** Ausstieg; ein begonnenes Ligaspiel zählt dann als Niederlage, ein entschiedenes nach seinem Stand */
function quit() {
  sound.sleep(false); if (G.mode === 'paused' && decided()) { finish(); return; }
  if (G.mode !== 'end' && isLeague && report().begun) { tally(-1); bookMatch(-1); }
  forget(OPEN); newMatch(); G.mode = 'menu'; ui.show('start');
}
function endCloseUp() { G.slow = 0; camera.cut(); }

// ---------- Eingaben des Ablaufs ----------
const anyButton = i => i.pass || i.shootUp || i.slide || i.lob || i.elbow || i.fly || i.sw;
/** ein Druck, der etwas überspringt, soll nicht auch noch im Spiel ankommen */
function swallow(i) { i.pass = i.shootUp = i.slide = i.lob = i.elbow = i.fly = i.sw = i.shoot = 0; }
function commands(inp) {
  if (inp.cam) { ui.set('cam', (settings.cam + 1) % 3); hud.feed(CAMERAS[settings.cam]); }
  if (inp.mute) toggleSound();
  if (inp.pause) { if (G.mode === 'play') pause(); else if (G.mode === 'paused') resume(); }
  if (input.device !== G.device) { G.device = input.device; stale = true; }
  match.keys = KEYS[input.device];
}
/** Tastenkunde im ersten Spiel, je eine Zeile, weg nach der ersten Benutzung. Auf dem Bildschirm sind die Knöpfe beschriftet */
function lesson(inp, real) {
  const lines = LESSONS[input.device]; if (!G.lesson || !lines || match.state !== 'play' || G.slow > 0) return; G.lessonT += real;
  if (G.lesson === 1) { G.lesson = 2; G.lessonT = 0; hud.feed(lines[0], 1, 8); return; }
  if (G.lesson === 2) {
    G.ran ||= inp.mag > .1; G.kicked ||= !!(inp.pass || inp.shootUp); if (G.ran && G.kicked && G.lessonT > 2) hud.drop(lines[0]);
    if (G.lessonT > 4 && match.mine === false) { G.lesson = 3; hud.feed(lines[1], 1, 7); match.rookT = match.clock + 10; write(TAUGHT, '1'); }
  } else if (inp.pass || inp.slide || inp.sw) { G.lesson = 0; hud.drop(lines[1]); }
}
const celebrating = () => match.state === 'goal' && match.stT > 1.1 && !!match.scorer && match.scorer.up;
/** Einflug, Zeitlupe und Jubel lassen sich mit jeder Aktionstaste überspringen */
function skips(inp) {
  if (!anyButton(inp)) return;
  const flying = match.state === 'kickoff' && match.stT < -.15, goal = match.state === 'goal' && match.stT > 1 && !match.bot;
  if (flying) { if (match.stT < .4 - INTRO) return; match.stT = 0; hud.hideWord(); camera.cut(); }
  else if (G.slow > 0) { if (G.slowT < .3) return; endCloseUp(); }
  else if (goal) { match.stT = 99; hud.hideWord(); camera.cut(); }
  else return;
  swallow(inp);
}

// ---------- ein Bild ----------
/** real: vergangene Zeit in Sekunden */
function update(real) {
  const inp = input.read(camera.yaw); commands(inp); if (stale) fit();
  listenIn(); G.tick++; if (renderer.tier === G.tier) G.held += real; else { G.tier = renderer.tier; G.held = 0; } if (awake !== (G.mode === 'play')) stayAwake(!awake);
  if (replay.on && G.mode === 'play') { watchReplay(inp, real); return; }
  if (G.mode === 'play') {
    skips(inp); lesson(inp, real);
    if (match.state === 'goal' && match.stT > 3.1 && match.stT < 5 && G.slow <= 0 && replay.start(-match.conceded.dir)) { hud.hideWord(); watchReplay(inp, 0); return; }
  }
  const dt = G.mode === 'paused' ? 0 : real * tempo(real); if (dt > 0) advance(dt, inp);
  if (G.mode === 'play') whistleCheck(real);
  film(dt, real); describe(dt, real);
}
/** Zeitlupe und das kurze Stocken beim Treffer */
function tempo(real) {
  if (G.slow > 0) {
    if (G.mode === 'play') G.slowT += real; if (G.slowT > SLOW || match.state === 'kickoff') endCloseUp();
  }
  G.pace = G.slow > 0 ? (G.slowT < .12 ? .5 : .16 + .5 * clamp((G.slowT - .6) / .6, 0, 1)) : damp(G.pace, 1, 5, real);
  if (match.hitstop > 0) { match.hitstop -= real; return G.pace * .08; } return G.pace;
}
/** Langsame Geräte rechnen in bis zu drei Schritten je Bild, damit das Spiel in echter Zeit läuft */
function advance(dt, inp) {
  const n = Math.min(MAX_STEPS, Math.max(1, Math.ceil(dt / STEP - .01))), step = Math.min(STEP, dt / n), { perf } = G;
  for (let i = 0; i < n; i++) {
    const t0 = performance.now();
    if (G.mode === 'play') { match.update(step, inp); if (i < n - 1) swallow(inp); } else idle(step, G.mode !== 'menu');
    const t1 = performance.now(); animate(step, dt); perf.sim += t1 - t0; perf.anim += performance.now() - t1;
    if (G.mode === 'play') replay.record(step);
  }
}
/** ohne laufendes Spiel: im Menü stehen alle, nach dem Pfiff trotten sie in Richtung Kabine */
function idle(dt, leaving) {
  const { cast } = match;
  for (let i = 0; i < cast.length; i++) {
    const p = cast[i]; if (p.v) { match.tr.hide(p); continue; } p.face = undefined;
    if (leaving && p.free && !p.gone) {
      const x = (p.idx % 5 - 2 || 0) * .7 - p.pos.x, z = -F.hz - 1.6 - p.pos.z, l = Math.hypot(x, z), k = l > 1 ? (1.2 + (p.idx % 4 || 0) * .12) / l : 0;
      p.holding = false; p.want.set(x * k, 0, z * k);
    }
    p.move(dt);
  }
  if (leaving) match.separate(dt); match.ball.step(dt, match.ev);
}
/** ferne Figuren bekommen auf schwachen Stufen nur jedes zweite Mal eine neue Pose; wer am Ball ist, nie */
function animate(dt, frame) {
  const { cast, ball } = match, eye = camera.pos, thrift = renderer.tier < 2 && frame < .026, lens = (camera.fov / 34) ** 2;
  for (let i = 0; i < cast.length; i++) {
    const p = cast[i]; if (p.gone) continue;
    const d = eye.distanceToSquared(p.pos) * lens, near = d < 700 ? 2 : d < 2000 ? 1 : 0;
    if (thrift && near < 2 && p.state !== 'rag' && !p.act && p !== match.active && p.pos.distanceToSquared(ball.pos) > 80) {
      p.owed = (p.owed || 0) + dt; if (G.tick + i & 1) { p.glide(); continue; }
      p.anim(p.owed, ball.pos, 0); p.owed = 0; continue;
    }
    p.owed = 0; p.anim(dt, ball.pos, near);
  }
}
function whistleCheck(real) {
  if (G.tip > 0 && (G.tip -= real) <= 0) hud.feed(match.hint('referee'), 1);
  if (match.state !== 'goal') camera.party = 0;
  if (match.state !== 'break') { G.over = 0; return; }
  if ((G.over += real) < BREAK_WAIT) return; G.over = 0; if (decided()) finish(); else halfTime();
}

// ---------- Kamera und Bildbeschreibung ----------
const hero = () => match.active || match.all[9];
function film(dt, real) {
  const { cast } = match, playing = G.mode === 'play';
  if (match.state !== G.phase) { G.phase = match.state; if (G.phase === 'kickoff') { camera.center(); camera.cut(); view.dof.amount = 0; } } // sonst hinge der Blick noch am Tor und das Bild wäre unscharf
  if (G.mode === 'menu') {
    const man = hero(); man.look = heroLook; man.lookT = .2; // er mustert, wer da auswählt
    camera.portrait(man, view.time); camera.clearLens(cast, true, man, null, true); return;
  }
  if (playing && match.state === 'kickoff' && match.stT < 0) { camera.flight(clamp(1 + match.stT / INTRO, 0, 1), match); camera.clearLens(cast, false); return; }
  if (G.slow > 0) { camera.brutal(G.attacker, G.victim, G.slowAngle, G.slowT, playing ? real : 0); camera.clearLens(cast, true, G.victim, G.attacker, true); return; }
  if (celebrating()) { camera.celebrate(match, match.scorer, real); camera.clearLens(cast, playing, match.scorer, null, true); return; }
  camera.follow(match, dt, real); camera.clearLens(cast, false);
}
function describe(dt, real) {
  const playing = G.mode === 'play', flying = playing && match.state === 'kickoff' && match.stT < 0, close = G.slow > 0 || G.mode !== 'play' || match.state === 'goal' && match.stT > 1.3, { dof } = view, me = match.active;
  view.dt = dt; view.time += playing ? dt : real; view.ball = null; view.markers = playing && !flying;
  dof.amount = damp(dof.amount, close ? 1 : 0, 9, real); dof.focus = playing || G.mode === 'menu' ? camera.pos.distanceTo(camera.at) : .1; // hinter Pause und Bilanz ist alles weich
  view.hurt = damp(view.hurt, me && G.mode !== 'menu' ? me.state === 'rag' ? .5 : me.health < 35 ? .2 : 0 : 0, 4, real);
  view.slow = damp(view.slow, G.slow > 0 ? 1 : 0, 8, real);
  if (!playing) return;
  const [a, b] = match.teams;
  const party = celebrating(); hud.cine(G.slow > 0 || flying ? '' : party ? `${a.short} ${a.score}:${b.score} ${b.short}` : null, G.slow > 0 || party);
  hud.tick(match); match.context(context); context.refNear = refMatters(context.refNear, real); input.setContext(context);
}
/** Bestechen und Drohen erscheinen nur mit Anlass: nach einem Foul oder Pfiff, wenn er gekauft oder wütend ist, oder wenn man eigens zu ihm geht */
function refMatters(near, real) {
  const { tr, teams: [a, b], active: me } = match, n = a.stats.fouls + b.stats.fouls + tr.log.calls[0] + tr.log.calls[1];
  if (n !== G.fouls) { G.fouls = n; G.lawT = LAW_TIME; } else G.lawT -= real;
  if (match.state === 'kickoff') { G.lawT = G.refT = 0; return false; }
  const visit = near && !context.own && me.pos.distanceTo(tr.ref.pos) < REF_CLOSE && me.pos.distanceTo(match.ball.pos) > REF_CLOSE * 2;
  if (near && (G.lawT > 0 || visit || match.time > 3 && (tr.side === 1 || tr.angry === me))) G.refT = LAW_HOLD; else G.refT -= real;
  return G.refT > 0 && tr.law;
}
function watchReplay(inp, real) {
  if (anyButton(inp)) { replay.stop(); swallow(inp); }
  if (!replay.on || !replay.tick(real, camera)) { match.stT = 99; camera.cut(); hud.cine(null); return; } // nächstes Bild: Anstoß
  camera.clearLens(match.cast, true, match.scorer, match.keeperOf(match.conceded), true, true); hud.cine('Wiederholung', true);
  view.dt = real * .6; view.time += real * .6; view.ball = replay.ball; view.markers = false; view.slow = 0; view.hurt = 0;
  view.dof.amount = .7; view.dof.focus = camera.pos.distanceTo(camera.at);
}

// ---------- Ton ----------
function listenIn() {
  const { pos, at } = camera, x = at.x - pos.x, z = at.z - pos.z, l = Math.hypot(x, z) || 1;
  sound.ear(at.x, at.z, -z / l, x / l); sound.slow(G.slow > 0 && G.mode === 'play'); sound.excite(Math.min(1, renderer.stage.excite));
  if (G.mode !== 'play' || match.state !== 'play' || G.slow > 0) return;
  sound.drums(); const me = match.active; if (!me || !me.free) return;
  const half = me.phase * 2 | 0; if (half === G.foot) return; G.foot = half;
  const speed = Math.hypot(me.vel.x, me.vel.z); if (speed > 2) sound.step(Math.min(1, speed / 8));
}

// ---------- Bildschleife ----------
let last = 0;
function draw() { const t = performance.now(); renderer.frame(view); G.perf.draw += performance.now() - t; G.perf.frames++; }
function loop(now) {
  requestAnimationFrame(loop); const gap = last ? (now - last) / 1000 : 0; last = now; if (G.manual) return;
  update(gap < 0 || gap > MAX_GAP ? 1 / 60 : Math.min(gap, STEP * MAX_STEPS));
  // in der Pause genügt jedes vierte Bild; das schont den Akku
  if (G.mode === 'paused' && G.tick & 3 && view.dof.amount > .98) { renderer.quality.calm(600); return; }
  draw();
}
/** Tests: n Schritte rechnen, ohne oder mit anschließendem Bild (vorher G.manual = true) */
G.sim = (n = 1, dt = 1 / 60) => { for (let i = 0; i < n; i++) update(dt); };
G.step = (dt = 1 / 60, n = 1) => { G.sim(n, dt); draw(); };
Object.assign(G, { kickOff, pause, resume, quit, newMatch });

boot();
