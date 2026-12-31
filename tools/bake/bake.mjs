// Backt assets/core.bin und die WebP-Texturen aus den Originalquellen der alten Version (Commit fe82a6b).
// Aufruf: node tools/bake/bake.mjs [geo] [tex]     ohne Angabe beides. Dauert rund eine Minute.
import { execFileSync } from 'node:child_process';
import http from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { launch } from '../cdp.mjs';
import { packCore } from './pack.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)), REPO = join(HERE, '../..'), SOURCE = 'fe82a6b';
const what = process.argv.slice(2), want = k => !what.length || what.includes(k);
const QUALITY = {
  lo: { size: 512, mask: 512, normal: 512, hairSize: 512, grassSize: 512, body: .84, bodyN: .76, head: .78, headN: .74, hair: .5, grass: .46, grassN: .36 },
  hi: { size: 1024, mask: 1024, normal: 1024, hairSize: 1024, grassSize: 1024, body: .88, bodyN: .88, head: .9, headN: .88, hair: .8, grass: .72, grassN: .7 },
};
const PAGE = '<!doctype html><meta charset="utf-8"><script type="importmap">{"imports":{"three":"/vendor/three/three.module.js","three/addons/":"/vendor/three/jsm/"}}</script>';
const TYPES = { '.js': 'text/javascript', '.jpg': 'image/jpeg', '.png': 'image/png' };

const work = mkdtempSync(join(tmpdir(), 'backen-')), old = join(work, 'alt'); mkdirSync(old);
execFileSync('tar', ['-x', '-C', old], { input: execFileSync('git', ['-C', REPO, 'archive', SOURCE], { maxBuffer: 1 << 30 }) });

let raw = null; const report = [];
function store(name, data) {
  if (name === 'roh.json') { raw = JSON.parse(data); if (process.env.ROH) writeFileSync(process.env.ROH, data); return; }
  const file = join(REPO, 'assets', name); mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, data); report.push([name, data.length]);
}
const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (req.method === 'POST') { const parts = []; req.on('data', d => parts.push(d)); req.on('end', () => { store(url.replace('/_ablage/', ''), Buffer.concat(parts)); res.end(); }); return; }
  const file = url === '/_seite.js' ? join(HERE, 'seite.js') : join(old, url);
  if (url === '/_backen.html') { res.setHeader('content-type', 'text/html'); res.end(PAGE); return; }
  if (!existsSync(file) || url === '/') { res.statusCode = 404; res.end(); return; }
  res.setHeader('content-type', TYPES[extname(file)] || 'application/octet-stream'); res.end(readFileSync(file));
}).listen(0, '127.0.0.1');
await new Promise(r => server.once('listening', r)); const PORT = server.address().port;

const page = await launch();
try {
  await page.goto(`http://localhost:${PORT}/_backen.html`); await page.sleep(200);
  await page.eval(`(async()=>{window.S=await import('/_seite.js');await S.load();})()`);
  if (want('geo')) await page.eval('S.geometry()');
  if (want('tex')) await page.eval(`S.textures(${JSON.stringify(QUALITY)})`);
} catch (e) { console.error(page.logs.slice(-10).join('\n')); throw e; } finally { await page.close(); server.close(); rmSync(work, { recursive: true, force: true }); }

if (raw) {
  const { file, info } = packCore(raw); writeFileSync(join(REPO, 'assets/core.bin'), file); console.log(info.join('\n'));
  console.log(`core.bin ${file.length} Byte, gzip ${gzipSync(file, { level: 9 }).length}`);
}
for (const level of ['lo', 'hi']) { const l = report.filter(r => r[0].startsWith(level)); if (l.length) console.log(level, l.map(([n, b]) => `${n.slice(3, -5)} ${(b / 1024).toFixed(1)}`).join(', '), '| Summe KB', (l.reduce((s, r) => s + r[1], 0) / 1024).toFixed(0)); }
