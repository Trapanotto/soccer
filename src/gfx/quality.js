// Hält die Bildrate: zuerst Auflösung, dann Stufe. Hochgestuft wird nur mit deutlicher Reserve und nie zweimal vergeblich kurz nacheinander.

/** Obergrenzen je Stufe: Pixeldichte, Bildpunkte, kleinste Auflösung */
export const LIMITS = [
  { dpr: 1, pixels: .52e6, min: .5 }, { dpr: 1.6, pixels: 1.25e6, min: .6 },
  { dpr: 2, pixels: 2.4e6, min: .6 }, { dpr: 2, pixels: 5.6e6, min: .6 },
];

/** Startstufe aus dem, was der Browser verrät. info: { renderer, software, mobile, cores, memory, dpr } */
export function guessTier(info = {}) {
  const r = String(info.renderer || ''), nav = globalThis.navigator || {}, ua = nav.userAgent || '';
  const mobile = info.mobile ?? (/Android|iPhone|iPad|Mobile/i.test(ua) || (/Mac/.test(ua) && nav.maxTouchPoints > 1));
  const cores = info.cores ?? nav.hardwareConcurrency ?? 4, memory = info.memory ?? nav.deviceMemory ?? 8, dpr = info.dpr ?? globalThis.devicePixelRatio ?? 1;
  if (info.software || /swiftshader|llvmpipe|software|basic render/i.test(r)) return 0;
  let t;
  if (mobile) {
    const adreno = +(r.match(/Adreno[^\d]*(\d+)/i)?.[1] || 0), mali = +(r.match(/Mali-G(\d+)/i)?.[1] || 0);
    if (/Apple/i.test(r)) t = dpr >= 2 ? 2 : 1;
    else if (adreno) t = adreno >= 730 ? 2 : adreno >= 610 ? 1 : 0;
    else if (mali) t = mali >= 710 || mali === 78 ? 2 : mali >= 68 && mali < 100 || mali >= 600 ? 1 : cores >= 8 && mali >= 57 ? 1 : 0;
    else t = /Immortalis|Xclipse/i.test(r) ? 2 : /PowerVR|Mali-[T4]/i.test(r) ? 0 : 1;
    if (memory <= 2) t = 0; else if (memory <= 4) t = Math.min(t, 1);
    return t;
  }
  if (/Apple M\d|Apple GPU|RTX|Arc\(TM\) [AB]|Radeon (RX|Pro)/i.test(r)) t = 3;
  else if (/GTX (9[5-9]|1[0-9])/i.test(r)) t = 3;
  else if (/Iris|Vega|Radeon|GeForce|NVIDIA|Quadro|AMD|Apple/i.test(r)) t = 2;
  else if (/Intel|HD Graphics|Mesa/i.test(r)) t = 1;
  else t = cores >= 8 ? 2 : 1;
  if (cores <= 2 || memory <= 2) t = Math.min(t, 1);
  return t;
}

const WINDOW = 45, RATES = [240, 165, 144, 120, 90, 75, 60];

export class Quality {
  constructor(renderer, mode = 'auto') {
    this.r = renderer; this.scale = 1; this.pending = null; this.urgent = false; this.mode = mode;
    this.times = new Float32Array(WINDOW); this.sorted = new Float32Array(WINDOW); this.n = 0; this.count = 0; this.span = 0; this.gpu = 0; this.gpuN = 0;
    this.hz = 60; this.goal = 0; this.rest = 1500; this.hot = 0; this.cool = 0; this.bar = 1; this.barFor = 0; this.tierBar = 3; this.tierBarFor = 0; this.tierWait = 180000; this.raised = 0; this.before = 0; this.barWait = 45000; this.best = 1e3;
  }
  /** 'auto' oder feste Stufe 0 bis 3. Die Auflösung regelt sich in beiden Fällen. */
  set(mode) {
    this.mode = mode; this.pending = null;
    if (mode !== 'auto' && mode !== this.r.tier) this.pending = mode;
    this.urgent = mode !== 'auto'; this.calm();
  }
  calm(ms = 1200) { this.rest = ms; this.n = 0; this.span = 0; this.gpu = this.gpuN = 0; this.hot = this.cool = 0; }

  /** je Bild: Abstand zum vorigen Bild und, falls messbar, reine Grafikzeit (sonst 0), jeweils in ms */
  frame(interval, gpuMs = 0) {
    if (!(interval > 0) || interval > 400) return this.calm(600);
    if (this.rest > 0) { this.rest -= interval; return; }
    this.barFor -= interval; this.tierBarFor -= interval;
    this.times[this.n++] = interval; if (gpuMs > 0) { this.gpu += gpuMs; this.gpuN++; }
    // auf langsamen Geräten nicht auf viele Bilder warten: nach zwei Sekunden reicht ein Dutzend
    this.span += interval; if (this.n < WINDOW && (this.n < 12 || this.span < 2000)) return;
    const n = this.count = this.n, sorted = this.sorted.subarray(0, n); sorted.set(this.times.subarray(0, n)); sorted.sort(); this.n = 0; this.span = 0;
    const quick = sorted[n * .2 | 0], median = sorted[n >> 1], gpu = this.gpuN > 4 ? this.gpu / this.gpuN : 0;
    this.gpu = this.gpuN = 0; this.judge(quick, median, gpu);
  }
  judge(quick, median, gpu) {
    // Bildrate des Schirms: das Schnellste, was je zu sehen war
    this.best = Math.min(this.best, quick); let hz = 60; for (const v of RATES) if (1000 / this.best > v * .93) { hz = v; break; }
    this.hz = hz; const goal = this.goal || Math.min(hz, 120), slot = 1000 / goal;
    let late = 0; for (let i = 0; i < this.count; i++) if (this.times[i] > slot * 1.4) late++;
    const load = gpu ? Math.max(gpu / slot, median > slot * 1.3 && gpu > slot * .6 ? median / slot : 0) : median / slot, missed = late / this.count;
    // Die gemessene Grafikzeit enthält auf manchen Systemen Wartezeit (Metal, gedrosselter Takt): zu langsam ist erst, was auch Bilder verpasst
    const over = missed > .3 || median > slot * 1.25 || gpu > 0 && load > .92 && missed > .12, cpuBound = gpu > 0 && gpu < slot * .5 && missed > .5;
    const span = median * this.count;
    if (over || cpuBound) { this.cool = 0; this.hot++; if (this.hot >= (this.raised > 0 ? 1 : 2)) this.lower(load, gpu > 0, cpuBound, goal, median); return; }
    this.hot = 0; if (this.raised > 0) this.raised -= span;
    // Reserve: mit Messung ab halber Last, ohne Messung erst nach längerer Zeit ganz ohne Aussetzer
    const roomy = gpu > 0 && load < .6; if (roomy || missed < .04) this.cool += span; else this.cool = 0;
    const L = LIMITS[this.r.tier];
    if (this.scale < 1 && this.cool > (roomy ? 2500 : 7000)) {
      const to = Math.min(1, this.scale + .1); if (this.barFor > 0 && to >= this.bar) return;
      this.before = this.scale; this.scale = to; this.raised = 5000; this.calm(400); this.r.resize(); return;
    }
    if (this.mode === 'auto' && this.scale === 1 && this.r.tier < 3 && L && gpu && load < .3 && this.cool > 8000) {
      if (this.tierBarFor > 0 && this.r.tier + 1 >= this.tierBar) return;
      this.pending = this.r.tier + 1; this.urgent = false; this.cool = 0; this.raised = 0;
    }
  }
  lower(load, measured, cpuBound, goal, median) {
    this.hot = 0; const L = LIMITS[this.r.tier];
    if (this.raised > 0 && this.scale < 1.01 && this.before) {
      // der letzte Schritt nach oben war zu viel: genau dorthin zurück und vor jedem neuen Versuch doppelt so lange warten
      this.bar = this.scale; this.barWait = Math.min(this.barWait * 2, 960000); this.barFor = this.barWait; this.raised = 0;
      this.scale = this.before; this.before = 0; this.calm(300); this.r.resize(); return;
    }
    if (!cpuBound && this.scale > L.min + .01) {
      this.scale = Math.max(L.min, Math.round(this.scale * (measured ? Math.min(.93, Math.max(.7, Math.sqrt(.8 / load))) : .85) * 20) / 20);
      this.calm(300); this.r.resize(); return;
    }
    if (this.mode === 'auto' && this.r.tier > 0) {
      this.tierBar = this.r.tier; this.tierBarFor = this.tierWait; this.tierWait *= 3; this.pending = this.r.tier - 1; this.urgent = median > 30; this.calm(1500); return;
    }
    if (goal > 60) { this.goal = 60; this.calm(300); } else if (this.r.tier === 0 && goal > 30 && median > 26) { this.goal = 30; this.calm(300); }
  }
  /** nach einem Stufenwechsel: mit der vollen Auflösung der neuen Stufe beginnen, beim Abstieg etwas vorsichtiger */
  tierChanged(from, to) { this.scale = to > from ? .85 : 1; this.goal = 0; this.pending = null; this.before = 0; this.bar = 1.1; this.barFor = 0; this.calm(1500); }
}
