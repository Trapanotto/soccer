// Misst Laden und Bildrate, ein Geräteprofil je Aufruf, jeweils unter einer Minute:
//   node tools/messen.mjs desktop|gross|handy|hoch|schwach [Sekunden=12] [regen] [gfx=0..3] [cpu=N] [bild=datei.png]
// desktop: 1920x1080, gross: 2560x1440, handy: 844x390 mit dreifacher Dichte und vierfach gebremstem Prozessor, hoch: dasselbe hochkant,
// schwach: reine Software-Grafik. Der eingebaute Server packt wie GitHub Pages (js, css, html, json und bin).
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cpus, loadavg } from 'node:os';
import { launch } from './cdp.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.bin': 'application/octet-stream', '.webp': 'image/webp',
  '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain',
};
const PACKED = new Set(['.html', '.js', '.css', '.bin', '.webmanifest', '.txt']);
const PROFILES = {
  desktop: { width: 1920, height: 1080 }, gross: { width: 2560, height: 1440 },
  handy: { width: 844, height: 390, dpr: 3, mobile: true, cpu: 4 }, hoch: { width: 390, height: 844, dpr: 3, mobile: true, cpu: 4 },
  schwach: { gpu: 'swiftshader', width: 844, height: 390, mobile: true },
};
const MBIT = 10, LATENCY = 40;

export async function serve(port = 0) {
  const cache = new Map();
  const server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^\/$/, '/index.html'), type = extname(path);
    try {
      if (path.includes('/.')) throw new Error('verborgen');
      let body = cache.get(path); if (!body) { body = await readFile(join(ROOT, path)); if (PACKED.has(type)) body = gzipSync(body); cache.set(path, body); }
      res.writeHead(200, { 'content-type': TYPES[type] || 'application/octet-stream', 'content-length': body.length, ...(PACKED.has(type) ? { 'content-encoding': 'gzip' } : {}) });
      res.end(body);
    } catch { res.writeHead(404); res.end(); }
  });
  await new Promise(ok => server.listen(port, '127.0.0.1', ok));
  return { url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() };
}

const menu = "document.body.dataset.screen === 'start'", round = (v, n = 0) => +v.toFixed(n);

/** Laden bis zum Menü, sofort Anpfiff. Zeiten in ms ab Aufruf der Seite */
async function load(page, url) {
  await page.send('Network.setCacheDisabled', { cacheDisabled: true });
  await page.goto(url); await page.until(menu, 40000);
  const out = { mb: round(page.bytes() / 1e6, 2), menue: round(await page.eval('performance.now()')) };
  await page.eval("G.ui.armedAt = 0; document.querySelector('.haupt').click()");
  await page.until("G.mode === 'play' && G.renderer.modules.Actors.shown", 40000); out.anpfiff = round(await page.eval('performance.now()'));
  await page.until('G.renderer.ready', 40000); out.fertig = round(await page.eval('performance.now()'));
  out.ersteFarbe = round(await page.eval("performance.getEntriesByName('first-contentful-paint')[0]?.startTime || 0")); return out;
}

/** Bildabstände während die KI spielt */
const watch = seconds => `new Promise(done => {
  const list = [], perf = G.perf; for (const k in perf) perf[k] = 0; G.match.bot = true; G.match.stT = Math.max(G.match.stT, 0);
  let last = 0, end = performance.now() + ${seconds * 1000};
  requestAnimationFrame(function step(t) {
    if (last) list.push(t - last); last = t; if (t < end) { requestAnimationFrame(step); return; }
    const total = list.reduce((a, b) => a + b, 0), longest = Math.max(...list), s = list.sort((a, b) => b - a), worst = s.slice(0, Math.max(1, s.length / 100 | 0)), r = G.renderer, n = perf.frames || 1;
    done({ fps: 1000 * list.length / total, low: 1000 / (worst.reduce((a, b) => a + b, 0) / worst.length), longest, median: s[s.length >> 1],
      sim: perf.sim / n, anim: perf.anim / n, draw: perf.draw / n, gpu: r.stats.gpu, tier: r.tier, scale: r.quality.scale, w: r.size.w, h: r.size.h, calls: r.stats.calls, tris: r.stats.tris, time: G.match.time });
  });
})`;

async function main() {
  const [name = 'desktop', ...rest] = process.argv.slice(2), p = PROFILES[name]; if (!p) { console.error('Profile: ' + Object.keys(PROFILES).join(', ')); process.exit(1); }
  const opt = Object.fromEntries(rest.filter(a => a.includes('=')).map(a => a.split('='))), seconds = +(rest.find(a => /^\d+$/.test(a)) || 12);
  const server = await serve(), url = server.url + (opt.gfx ? `?gfx=${opt.gfx}` : ''), cpu = +(opt.cpu || p.cpu || 1);
  console.log(`${name}: ${p.width}x${p.height}, Dichte ${p.dpr || 1}, ${p.gpu || 'metal'}, Prozessor 1/${cpu}, Last der Maschine ${loadavg()[0].toFixed(0)} auf ${cpus().length} Kernen`);
  for (const slow of [true, false]) {
    const page = await launch(p);
    try {
      if (cpu > 1) await page.cpu(cpu); if (slow) await page.network(MBIT, LATENCY);
      if (rest.includes('regen')) await page.send('Page.addScriptToEvaluateOnNewDocument', { source: "localStorage.blutgraetsche_liga = JSON.stringify({ stage: 4, lost: 0, cash: 3 })" });
      const t = await load(page, url);
      console.log(`  ${slow ? `${MBIT} Mbit/s, ${LATENCY} ms` : 'ohne Bremse'}: ${t.mb} MB, erste Farbe ${t.ersteFarbe} ms, Menü ${t.menue} ms, Anpfiff ${t.anpfiff} ms, alle Effekte ${t.fertig} ms`);
      if (slow) continue;
      await page.sleep(2500); const m = await page.eval(watch(seconds));
      console.log(`  Bilder: ${round(m.fps, 1)}/s, 1-%-Tief ${round(m.low, 1)}/s, längstes ${round(m.longest)} ms, Median ${round(m.median, 1)} ms`);
      console.log(`  Rechenzeit je Bild: Regeln ${round(m.sim, 2)}, Skelette ${round(m.anim, 2)}, Zeichnen ${round(m.draw, 2)} ms, Grafikkarte ${round(m.gpu, 1)} ms`);
      console.log(`  Stufe ${m.tier}, ${m.w}x${m.h} (Maßstab ${round(m.scale, 2)}), ${m.calls} Aufrufe, ${round(m.tris / 1000)} Tsd. Dreiecke`);
      if (opt.bild) await page.shot(opt.bild);
    } finally { const bad = page.logs.filter(l => /^\[(error|exception)/.test(l)); if (bad.length) console.log('  Fehler:\n  ' + bad.slice(0, 5).join('\n  ')); await page.close(); }
  }
  server.close();
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
