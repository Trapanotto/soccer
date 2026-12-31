// Kleiner Browser-Treiber für Messungen und Screenshots: startet das lokal vorhandene Chromium ohne Zusatzpakete.
import { spawn } from 'node:child_process';
import { readdirSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';

function findChromium() {
  if (process.env.CHROMIUM) return process.env.CHROMIUM;
  const root = join(homedir(), 'Library/Caches/ms-playwright');
  const dirs = existsSync(root) ? readdirSync(root).filter(d => d.startsWith('chromium')).sort().reverse() : [];
  for (const d of dirs) for (const sub of readdirSync(join(root, d))) for (const exe of ['chrome-headless-shell', 'headless_shell']) {
    const p = join(root, d, sub, exe); if (existsSync(p)) return p;
  }
  throw new Error('Kein Chromium gefunden. Pfad über CHROMIUM=... setzen.');
}

/** gpu: 'metal' (echte Grafikkarte) oder 'swiftshader' (reine Software, steht für ein sehr schwaches Gerät) */
export async function launch({ gpu = 'metal', width = 1280, height = 720, dpr = 1, mobile = false } = {}) {
  const profile = mkdtempSync(join(tmpdir(), 'cdp-'));
  const proc = spawn(findChromium(), ['--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--mute-audio', '--ignore-gpu-blocklist', '--enable-gpu',
    ...(gpu === 'swiftshader' ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=metal']), 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  // kein verwaister Browser, auch wenn das aufrufende Skript abbricht
  const reap = () => { try { proc.kill('SIGKILL'); } catch { /* schon weg */ } };
  process.once('exit', reap); for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(sig, () => { reap(); process.exit(1); });
  const ws = await new Promise((ok, no) => { let s = ''; proc.stderr.on('data', d => { s += d; const m = s.match(/ws:\/\/\S+/); if (m) ok(m[0]); }); proc.on('exit', c => no(new Error('Chromium beendet: ' + c + s))); });
  const { host } = new URL(ws), list = await (await fetch(`http://${host}/json/list`)).json();
  const sock = new WebSocket(list.find(t => t.type === 'page').webSocketDebuggerUrl); await new Promise(r => { sock.onopen = r; });
  let id = 0; const wait = new Map(), logs = [], net = new Map(), handlers = [];
  sock.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id) { const w = wait.get(m.id); wait.delete(m.id); m.error ? w.no(new Error(m.error.message)) : w.ok(m.result); return; }
    if (m.method === 'Runtime.consoleAPICalled') logs.push(`[${m.params.type}] ` + m.params.args.map(a => a.value ?? a.description ?? '').join(' '));
    if (m.method === 'Runtime.exceptionThrown') logs.push('[exception] ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    if (m.method === 'Log.entryAdded') logs.push(`[${m.params.entry.level}] ${m.params.entry.text} ${m.params.entry.url || ''}`);
    if (m.method === 'Network.responseReceived') net.set(m.params.requestId, { url: m.params.response.url, status: m.params.response.status, bytes: 0 });
    if (m.method === 'Network.loadingFinished' && net.has(m.params.requestId)) net.get(m.params.requestId).bytes = m.params.encodedDataLength;
    handlers.forEach(h => h(m));
  };
  const send = (method, params = {}) => new Promise((ok, no) => { wait.set(++id, { ok, no }); sock.send(JSON.stringify({ id, method, params })); });
  await Promise.all(['Page', 'Runtime', 'Network', 'Log'].map(d => send(d + '.enable')));
  const size = (w, h, r = dpr, m = mobile) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: r, mobile: m });
  await size(width, height); if (mobile) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const page = {
    send, logs, net, size, sleep, on: h => handlers.push(h),
    cpu: rate => send('Emulation.setCPUThrottlingRate', { rate }),
    /** Netz drosseln, Angaben in Mbit/s und ms */
    network: (mbit, latency) => send('Network.emulateNetworkConditions', { offline: false, latency, downloadThroughput: mbit * 125000, uploadThroughput: mbit * 60000 }),
    goto: url => send('Page.navigate', { url }),
    eval: async expression => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; },
    until: async (expr, ms = 60000) => { const t = Date.now(); for (;;) { if (await page.eval(`!!(${expr})`).catch(() => false)) return Date.now() - t; if (Date.now() - t > ms) throw new Error('Zeit abgelaufen: ' + expr + '\n' + logs.slice(-10).join('\n')); await sleep(30); } },
    shot: async file => { const { data } = await send('Page.captureScreenshot', { format: file.endsWith('.jpg') ? 'jpeg' : 'png', ...(file.endsWith('.jpg') ? { quality: 88 } : {}) }); (await import('node:fs')).writeFileSync(file, Buffer.from(data, 'base64')); },
    key: async (code, ms = 60) => { const key = code.replace(/^Key/, '').toLowerCase(); await send('Input.dispatchKeyEvent', { type: 'keyDown', code, key }); await sleep(ms); await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key }); },
    touch: (type, points) => send('Input.dispatchTouchEvent', { type, touchPoints: points }),
    bytes: () => [...net.values()].reduce((s, r) => s + r.bytes, 0),
    close: async () => { sock.close(); const gone = new Promise(r => proc.once('exit', r)); proc.kill(); await gone; try { rmSync(profile, { recursive: true, force: true }); } catch { } },
  };
  return page;
}
