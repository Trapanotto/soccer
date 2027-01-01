// Spielt das ganze Spiel im Browser durch: node test/spiel.mjs [tastatur|finger|alles]
// Menü, Anpfiff, Tasten und Finger, Tor, Zeitlupe, Wiederholung, Halbzeit, Ende, Liga, Pause, Grafikverlust. Jede Meldung in der Konsole ist ein Fehler.
import { readFileSync, readdirSync } from 'node:fs';
import { launch } from '../tools/cdp.mjs';
import { serve } from '../tools/messen.mjs';

const which = process.argv[2] || 'alles', server = await serve(0), { url } = server;
const HARMLESS = /GPU stall due to ReadPixels|CONTEXT_LOST_WEBGL|context (was )?lost/i;
let failed = 0;
const check = (ok, text, more = '') => { if (!ok) failed++; console.log((ok ? 'ok      ' : 'FEHLER  ') + text + (ok || more === '' ? '' : ': ' + JSON.stringify(more))); };

/** Seite öffnen und warten, bis das Menü bedienbar ist */
async function open(options, query = '') {
  const page = await launch(options);
  page.menu = async (q = query) => {
    await page.goto(url + q); await page.until("window.G && G.ready && G.mode === 'menu' && G.renderer.ready", 40000); await page.sleep(250);
  };
  /** eine Aufgabe von Hand weiterschalten: ohne Bilder rechnen, dann eins zeichnen */
  page.skip = (n, dt = 1 / 60) => page.eval(`G.manual = true; G.step(${dt}, ${n})`);
  page.go = () => page.eval('G.manual = false');
  page.enter = async () => { for (const type of ['keyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' ? { text: '\r' } : {}) }); };
  page.click = selector => page.eval(`document.querySelector(${JSON.stringify(selector)}).click()`);
  page.text = () => page.eval("document.getElementById('menue').innerText");
  page.quiet = name => { const bad = page.logs.filter(l => !HARMLESS.test(l)); check(!bad.length, `${name}: keine Meldung in der Konsole`, bad.slice(0, 5));
    const missing = [...page.net.values()].filter(r => r.status >= 400).map(r => r.url); check(!missing.length, `${name}: keine fehlende Datei`, missing); };
  await page.menu(); return page;
}

const HELPERS = `
  /** Ball vors leere Tor legen und einschieben */
  window.forceGoal = team => { const m = G.match, t = m.teams[team], p = t.players[9], keeper = m.teams[1 - team].players[0], side = team ? -1 : 1;
    m.state = 'play'; m.set = null; m.brawl = null; keeper.pos.z = -12; p.pos.set(side * 44, 0, 2); m.ball.place(side * 45, 1); m.ball.owner = null; m.ball.last = p; m.ball.lastTeam = t;
    m.ball.free = 1; m.ball.vel.set(side * 24, 1, 0); for (let i = 0; i < 90 && m.state !== 'goal'; i++) G.sim(1); return m.state; };
  /** der eigene Mann trifft den Gegner von der Seite */
  window.forceFoul = () => { const m = G.match, a = m.active, o = m.teams[1].players[7]; m.state = 'play'; m.set = null; m.slowCool = 0; o.pos.set(3, 0, 4); a.pos.set(1.8, 0, 4); a.yaw = Math.PI / 2;
    a.vel.set(8, 0, 0); m.ball.place(3.5, 4); m.ball.owner = o; for (let i = 0; i < 12 && !G.slow; i++) { m.slowCool = 0; m.hit(a, o, 'slide'); } return G.slow; };`;

async function keyboard() {
  const page = await open({ width: 1280, height: 720 }), { eval: run } = page;
  await run(HELPERS + '0');

  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const loaded = await run("performance.getEntriesByType('resource').map(r => new URL(r.name).pathname.slice(1)).filter(p => /^(src|assets.(lo|core))/.test(p))");
  const forgotten = [...new Set(loaded)].filter(p => !html.includes(`href="${p}"`)); check(!forgotten.length, 'index.html fordert alle Dateien des Starts vorab an', forgotten);
  const listed = [...html.matchAll(/href="((?:src|assets)\/[^"]+)"/g)].map(m => m[1]), useless = listed.filter(p => !loaded.includes(p)); check(!useless.length, 'index.html fordert nichts Überflüssiges an', useless);
  check(/Anpfiff/.test(await page.text()), 'Menü zeigt Anpfiff');

  // Mit der Eingabetaste los, Einflug überspringen, laufen
  await page.enter(); await page.until("G.mode === 'play'", 5000); check(true, 'Eingabetaste pfeift an');
  await page.sleep(700); check(await run('G.match.stT < 0'), 'Einflug läuft'); await page.key('KeyJ'); await page.until("G.match.stT >= 0", 3000); check(true, 'Einflug lässt sich überspringen');
  await page.until("G.match.state === 'play'", 6000); await page.sleep(100); check(/W A S D/.test(await run("document.getElementById('zeile').textContent")), 'im ersten Spiel stehen die Tasten da');
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyD', key: 'd' }); await page.sleep(900);
  const speed = await run('G.match.active.vel.x'); await page.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyD', key: 'd' }); check(speed > 2, 'D läuft nach rechts', speed);
  const owner = await run("(() => { const m = G.match, p = m.teams[0].players[6]; m.state = 'play'; m.set = null; m.active = p; p.state = 'play'; m.ball.place(p.pos.x + .4, p.pos.z); m.ball.owner = p; return p.idx })()");
  await page.key('KeyJ', 90); await page.sleep(350); check(await run(`G.match.ball.owner !== G.match.teams[0].players[${owner}]`), 'J spielt einen Pass');

  // Pause und Fokusverlust
  await page.key('Escape'); await page.until("G.mode === 'paused'", 2000); const time = await run('G.match.time'); await page.sleep(400);
  check(await run(`G.match.time === ${time}`), 'Pause hält die Uhr an'); await page.key('Escape'); await page.until("G.mode === 'play'", 2000); check(true, 'Escape setzt fort');
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyD', key: 'd' }); await run('G.pause(); G.resume()'); await page.sleep(150); check(await run('G.input.out.dir.x > .9'), 'eine gehaltene Lauftaste gilt nach der Pause weiter'); await page.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyD', key: 'd' });
  await run("dispatchEvent(new Event('blur'))"); check(await run("G.mode === 'paused'"), 'Fokusverlust pausiert'); await run('G.resume()');
  await page.key('KeyC'); await page.sleep(100); check(await run('G.camera.mode === 1'), 'C wechselt die Kamera');

  // Zeitlupe, Tor, Wiederholung
  await run('G.manual = true'); check(await run('forceFoul()') === 1, 'hartes Foul löst die Zeitlupe aus'); await page.skip(30);
  check(await run("document.body.dataset.cine === 'nah'"), 'Zeitlupe blendet die Anzeige aus'); await page.go(); await page.until('G.slow === 0', 6000); check(true, 'Zeitlupe endet');
  await run('G.manual = true'); check(await run('forceGoal(0)') === 'goal', 'Tor zählt'); check(await run('G.match.teams[0].score') === 1, 'Spielstand 1:0');
  await page.go(); await page.until('G.replay.on', 8000); check(true, 'Wiederholung startet'); await page.sleep(500); await page.key('KeyJ'); await page.until('!G.replay.on', 2000); check(true, 'Wiederholung lässt sich überspringen');
  await page.until("G.match.state !== 'goal'", 4000); await run('G.manual = true; forceGoal(1)'); await page.go(); await page.until('G.replay.on', 8000); await page.until('!G.replay.on', 20000); check(true, 'zweite Wiederholung läuft bis zum Ende');

  // Nach dem Tor beginnt der Anstoß mit dem Ball im Bild
  await run("G.manual = true; G.match.state === 'goal' || forceGoal(0); for (let i = 0; i < 2000 && G.match.state !== 'kickoff'; i++) G.sim(1); G.sim(1)");
  check(await run('(() => { const s = G.camera.project(G.match.ball.pos); return Math.abs(s.x) < .5 && Math.abs(s.y) < .5 })()'), 'beim Anstoß ist der Ball sofort im Bild'); await page.go();

  // Halbzeit, Ende, Liga
  const whistle = async (mode, name) => { await run("G.manual = true; G.match.state = 'play'; G.match.set = null; G.match.brawl = null; G.match.ball.place(0, 0); G.match.time = G.match.cfg.half + 30");
    await page.skip(200); await page.until(`G.mode === '${mode}'`, 3000); await page.go(); await page.sleep(1000); check(true, name); };
  await whistle('break', 'Halbzeit'); check(/Zweite Halbzeit/.test(await page.text()), 'Halbzeitbilanz'); await page.enter(); await page.until("G.mode === 'play' && G.match.half === 2", 3000); check(true, 'zweite Halbzeit');
  await run('G.manual = true; forceGoal(0)'); await page.skip(1); await run("G.match.stT = 99"); await page.skip(5); await whistle('end', 'Spielende'); check(/Sieg/.test(await page.text()), 'Endstand zeigt den Sieg', await page.text());
  const saved = await run("JSON.parse(localStorage.blutgraetsche_liga)"); check(saved.stage === 1 && saved.log.length === 1, 'Liga ist gespeichert', saved); check(await run("JSON.parse(localStorage.blutgraetsche_rec).w") === 1, 'Bilanz ist gespeichert');
  await page.menu(); check(await run('G.match.teams[1].name === G.ui.league.nextClub().name && G.ui.league.season.stage === 1'), 'nach dem Neuladen wartet der nächste Verein');

  // Aufgeben zählt als Niederlage
  await run(HELPERS + 'G.kickOff(); G.manual = true; G.match.stT = 1; G.step(1 / 60, 200)'); check(await run('G.match.time > 0'), 'Ligaspiel läuft'); await run('G.pause()'); await page.sleep(350);
  await page.click('[data-act=quit]'); await page.sleep(500); check(/Niederlage/.test(await page.text()), 'Aufgeben fragt nach'); await page.click('[data-act=quit]'); await page.go();
  check(await run("G.mode === 'menu' && JSON.parse(localStorage.blutgraetsche_liga).lost === 1"), 'Aufgeben zählt als Niederlage');

  // Im Rückstand neu laden ebenso, bei Gleichstand zählt das Spiel nicht
  for (const [conceded, lost, line] of [[0, 1, /zählt nicht/], [1, 2, /davongelaufen/]]) {
    await run(`G.kickOff(); G.manual = true; G.match.stT = 1; G.step(1 / 60, 200); G.match.teams[1].score = ${conceded}`); await page.menu();
    check(await run('JSON.parse(localStorage.blutgraetsche_liga).lost') === lost && line.test(await page.text()), conceded ? 'Neuladen im Rückstand zählt als Niederlage' : 'Neuladen bei Gleichstand zählt nicht', await page.text());
  }

  // Freundschaftsspiel und Einstellungen
  await page.sleep(300); await page.click('[data-act=freundschaft]'); await page.sleep(200); await run("G.ui.set('sky', 'nacht'); G.ui.set('wx', 'regen')"); await page.sleep(400); check(await run('G.weather') === 'Nachtspiel im Regen', 'Wetterwahl baut die Partie im Menü um');
  await page.click('[data-act=frei]'); await page.until("G.mode === 'play' && !G.league", 3000); check(true, 'Freundschaftsspiel'); await run('G.pause()');
  for (const tier of [0, 1, 2, 3]) { await run(`G.ui.set('gfx', ${tier})`); await page.until(`G.renderer.tier === ${tier} && G.renderer.ready`, 20000); } check(true, 'alle vier Grafikstufen lassen sich umschalten');
  await run("G.ui.set('gfx', 'auto'); G.ui.set('blood', 0); G.ui.set('vol', 0)"); check(await run('G.renderer.fx.scale === 0'), 'Blut aus');

  // Grafikverlust
  await run("G.resume(); window.loss = G.renderer.glx.gl.getExtension('WEBGL_lose_context'); loss.loseContext()"); await page.until("G.renderer.lost && G.mode === 'paused'", 3000); check(true, 'Grafikverlust pausiert das Spiel');
  await run('loss.restoreContext()'); await page.until('!G.renderer.lost && G.renderer.ready', 15000); await run('G.resume()'); const frames = await run('G.perf.frames'); await page.sleep(500);
  check(await run(`G.perf.frames > ${frames} && G.renderer.glx.gl.getError() === 0`), 'Grafik kommt zurück');
  page.quiet('Tastatur'); await page.close();
}

async function fingers() {
  const page = await open({ width: 844, height: 390, dpr: 2, mobile: true }), { eval: run } = page;
  const at = selector => run(`(() => { const r = document.querySelector('${selector}').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`);
  const tap = async (point, ms = 60) => { await page.touch('touchStart', [{ ...point, id: 7 }]); await page.sleep(ms); await page.touch('touchEnd', []); };
  const places = () => run("[...document.querySelectorAll('.knopf')].map(k => { const r = k.getBoundingClientRect(); return [r.x, r.y, r.width] }).join()");
  await tap(await at('.haupt')); await page.until("G.mode === 'play'", 3000); check(true, 'Tippen auf Anpfiff startet');
  const before = await places(); await page.sleep(900); await page.touch('touchStart', [{ x: 150, y: 300, id: 3 }]); await page.touch('touchMove', [{ x: 210, y: 300, id: 3 }]); await page.sleep(350); check(await run('G.match.stT < 0'), 'ein aufgelegter Daumen überspringt den Einflug nicht');
  check(before === await places(), 'die Knöpfe springen beim ersten Finger nicht'); await run('G.match.stT = 1'); await page.until("G.match.state === 'play'", 4000); await page.sleep(100); check(await run('G.input.out.mag > .9'), 'er lenkt vom ersten Bild an'); await page.touch('touchEnd', []);
  await run('G.match.stT = 1'); await page.until("G.match.state === 'play'", 4000); check(await run("G.input.device === 'touch' && getComputedStyle(document.getElementById('griffe')).display !== 'none'"), 'Griffe sind sichtbar');
  await page.touch('touchStart', [{ x: 120, y: 280, id: 1 }]); for (let x = 130; x <= 180; x += 10) { await page.touch('touchMove', [{ x, y: 280, id: 1 }]); await page.sleep(20); } await page.sleep(700);
  const speed = await run('G.match.active.vel.x'); check(speed > 2, 'Stick nach rechts läuft nach rechts', speed); await page.touch('touchEnd', []);
  await run("(() => { const m = G.match, p = m.teams[0].players[6]; m.state = 'play'; m.set = null; m.active = p; p.state = 'play'; m.ball.place(p.pos.x + .4, p.pos.z); m.ball.owner = p; window.who = p })()"); await page.sleep(260);
  await run('G.match.ball.owner = who; G.match.ball.place(who.pos.x + .4, who.pos.z)'); await tap(await at('#kPass'), 90); await page.sleep(350); check(await run('G.match.ball.owner !== who'), 'Knopf Pass spielt ab');
  // Der Ball bleibt frei von Daumen: nirgends auf dem Platz liegt er unter den Knöpfen
  const hidden = () => run(`(() => { G.manual = true; const m = G.match, bad = []; m.state = 'play'; for (const x of [-50, -25, 0, 25, 50]) for (const z of [-31, 0, 31]) { m.ball.place(x, z); m.active.pos.set(x, 0, z); G.camera.cut(); for (let i = 0; i < 90; i++) { m.ball.place(x, z); m.active.pos.set(x, 0, z); G.camera.follow(m, 1 / 60, 1 / 60); }
    const s = G.camera.project(m.ball.pos), px = (s.x + 1) / 2 * innerWidth, py = (1 - s.y) / 2 * innerHeight; for (const b of document.querySelectorAll('.knopf:not(.nebenbei)')) { const r = b.getBoundingClientRect(); if (Math.hypot(px - r.x - r.width / 2, py - r.y - r.height / 2) < r.width / 2) bad.push([x, z, b.id]); } if (px < 0 || py < 0 || px > innerWidth || py > innerHeight) bad.push([x, z, 'außerhalb', px | 0, py | 0]); } G.manual = false; return bad })()`);
  let covered = await hidden(); check(!covered.length, 'der Ball liegt nie unter einem Knopf', covered);
  await page.size(390, 844); await page.sleep(500); check(await run("G.mode === 'paused'"), 'Drehen pausiert'); await run('G.resume()'); check(/nach oben/.test(await run("document.getElementById('zeile').textContent")), 'danach steht da, wohin der Angriff geht');
  covered = await hidden(); check(!covered.length, 'auch hochkant liegt der Ball nie unter einem Knopf', covered); check(await run('G.camera.tall && G.renderer.glx.gl.canvas.height > G.renderer.glx.gl.canvas.width'), 'Hochformat stellt die Kamera um'); await page.size(844, 390); await page.sleep(400); check(await run('!G.camera.tall'), 'zurück ins Querformat');
  await run('G.pause()'); await page.sleep(400); await tap(await at('[data-key=vol]')); await tap(await at('[data-key=cam]')); check(await run('G.ui.settings.vol === .3 && G.camera.mode === 1'), 'Ton und Kamera lassen sich in der Pause umstellen'); await tap(await at('.haupt')); await page.until("G.mode === 'play'", 3000); check(true, 'Weiter per Finger');
  page.quiet('Finger'); await page.close();
}

async function demo() {
  const page = await launch({ width: 960, height: 540 }); await page.goto(url + '?demo'); await page.until("window.G && G.mode === 'play' && G.match.bot", 30000); await page.sleep(500); await page.eval('G.manual = true; G.step(1 / 60, 1800)');
  check(await page.eval('G.match.time > 5'), '?demo spielt von selbst'); const bad = page.logs.filter(l => !HARMLESS.test(l)); check(!bad.length, 'Demo: keine Meldung in der Konsole', bad.slice(0, 5)); await page.close();
}

const PARTS = { tastatur: keyboard, finger: fingers, demo };
for (const name in PARTS) if (which === 'alles' || which === name) { try { await PARTS[name](); } catch (e) { check(false, name, String(e.message).slice(0, 700)); } }
server.close(); console.log(failed ? `${failed} Fehler` : 'alles bestanden'); process.exit(failed ? 1 : 0);
