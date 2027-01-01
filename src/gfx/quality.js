// Hält die Bildrate: zuerst das Ziel (120 Hz ist Zugabe), dann Auflösung, dann Stufe. Gesenkt wird nur, was hilft: bremst der Prozessor, ein
// anderes Programm oder der Stromsparmodus, bleibt das Bild, wie es ist. Hochgestuft wird nie zweimal vergeblich kurz nacheinander.

/** Obergrenzen je Stufe: Pixeldichte, Bildpunkte, kleinste Auflösung */
export const LIMITS = [
  { dpr: 1, pixels: .52e6, min: .5 }, { dpr: 1.6, pixels: 1.25e6, min: .6 },
  { dpr: 2, pixels: 2.4e6, min: .6 }, { dpr: 2, pixels: 5.6e6, min: .6 },
];

const isMobile = () => { const nav = globalThis.navigator || {}, ua = nav.userAgent || ''; return /Android|iPhone|iPad|Mobile/i.test(ua) || (/Mac/.test(ua) && nav.maxTouchPoints > 1); };
export const MOBILE = isMobile();

/** Startstufe aus dem, was der Browser verrät. info: { renderer, software, mobile, cores, memory } */
export function guessTier(info = {}) {
  const r = String(info.renderer || ''), nav = globalThis.navigator || {}, mobile = info.mobile ?? MOBILE;
  const cores = info.cores ?? nav.hardwareConcurrency ?? 4, memory = info.memory ?? nav.deviceMemory ?? 8;
  if (info.software || /swiftshader|llvmpipe|software|basic render/i.test(r)) return 0;
  let t;
  if (mobile) {
    const adreno = +(r.match(/Adreno[^\d]*(\d+)/i)?.[1] || 0), mali = +(r.match(/Mali-G(\d+)/i)?.[1] || 0);
    // Safari nennt weder Chip noch Speicher: in der Mitte beginnen, bei Reserve steigt die Stufe von selbst
    if (/Apple/i.test(r)) t = 1;
    else if (adreno) t = adreno >= 730 ? 2 : adreno >= 610 ? 1 : 0;
    else if (mali) t = mali >= 710 || mali === 78 ? 2 : mali >= 68 && mali < 100 || mali >= 600 ? 1 : cores >= 8 && mali >= 57 ? 1 : 0;
    else t = /Immortalis|Xclipse/i.test(r) ? 2 : /PowerVR|Mali-[T4]/i.test(r) ? 0 : 1;
    if (memory <= 2) t = 0; else if (memory <= 4) t = Math.min(t, 1);
    return t;
  }
  if (/Arc\(TM\) Graphics|Radeon Pro [45]\d\d\b/i.test(r)) t = 2;
  else if (/Radeon (HD|R[2-7]\b)/i.test(r)) t = 1;
  else if (/Apple M\d|Apple GPU|RTX|Arc\(TM\) [AB]|Radeon (RX|Pro)/i.test(r)) t = 3;
  else if (/GTX (9[5-9]|1[0-9])/i.test(r)) t = 3;
  else if (/Iris|Vega|Radeon|GeForce|NVIDIA|Quadro|AMD|Apple/i.test(r)) t = 2;
  else if (/Intel|HD Graphics|Mesa/i.test(r)) t = 1;
  else t = cores >= 8 ? 2 : 1;
  if (cores <= 2 || memory <= 2) t = Math.min(t, 1);
  return t;
}

const WINDOW = 45, RATES = [240, 165, 144, 120, 90, 75, 60], FRAME = 1000 / 60, HALF = 1000 / 30, RECENT = 5;

export class Quality {
  constructor(renderer, mode = 'auto') {
    this.r = renderer; this.mode = mode; this.scale = 1; this.pending = null; this.urgent = false; this.most = MOBILE ? 2 : 3;
    this.times = new Float32Array(WINDOW); this.sorted = new Float32Array(WINDOW); this.n = this.count = 0; this.span = this.gpu = this.gpuN = this.busy = 0;
    this.seen = new Float32Array(RECENT).fill(FRAME); this.turn = 0;             // schnellste Abstände der letzten Messungen
    this.hz = 60; this.goal = 0; this.eager = 0; this.goalWait = 8000;           // goal 0: so schnell wie der Schirm, höchstens 120
    this.rest = 1500; this.hot = this.hotFor = this.cool = 0;
    this.before = 0; this.raised = 0; this.bar = 1.1; this.barFor = 0; this.barWait = 45000;       // letzter Schritt der Auflösung nach oben
    this.trial = 0; this.tierBar = 4; this.tierBarFor = 0; this.tierWait = 120000;                 // Stufe auf Probe, Sperre nach einem Fehlversuch
    this.probe = null;                                   // Stand vor dem Absenken: hat es überhaupt geholfen?
  }
  /** 'auto' oder feste Stufe 0 bis 3. Die Auflösung regelt sich in beiden Fällen. */
  set(mode) {
    this.mode = mode; this.pending = null;
    if (mode !== 'auto' && mode !== this.r.tier) this.pending = mode;
    this.urgent = mode !== 'auto'; this.calm();
  }
  calm(ms = 1200) { this.rest = ms; this.n = this.span = this.gpu = this.gpuN = this.busy = this.hot = this.hotFor = this.cool = 0; }

  /** je Bild, alles in ms: Abstand der Bildtakte (Zeitstempel des Browsers, nicht der eigenen Rechnung), Grafikzeit (0 = nicht messbar), Rechenzeit */
  frame(interval, gpuMs = 0, busyMs = 0) {
    if (!(interval > 0) || interval > 400) return this.calm(600);
    if (this.rest > 0) { this.rest -= interval; return; }
    this.barFor -= interval; this.tierBarFor -= interval; this.raised -= interval; this.trial -= interval;
    this.times[this.n++] = interval; this.busy += busyMs; if (gpuMs > 0) { this.gpu += gpuMs; this.gpuN++; }
    // auf langsamen Geräten nicht auf viele Bilder warten: nach zwei Sekunden reicht ein Dutzend
    this.span += interval; if (this.n < WINDOW && (this.n < 12 || this.span < 2000)) return;
    const n = this.count = this.n, sorted = this.sorted.subarray(0, n); sorted.set(this.times.subarray(0, n)); sorted.sort();
    const gpu = this.gpuN > 4 ? this.gpu / this.gpuN : 0, busy = this.busy / n, span = this.span; this.n = this.span = this.gpu = this.gpuN = this.busy = 0;
    this.judge(sorted[n * .2 | 0], sorted[n >> 1], gpu, busy, span);
  }
  /** Anteil der Bilder, die ihren Takt verpasst haben */
  missed(slot) { let late = 0; for (let i = 0; i < this.count; i++) if (this.times[i] > slot * 1.4) late++; return late / this.count; }

  judge(quick, median, gpu, busy, span) {
    this.seen[this.turn++ % RECENT] = quick; let best = 1e3; for (const v of this.seen) best = Math.min(best, v);
    let hz = 60; for (const v of RATES) if (1000 / best > v * .93) { hz = v; break; } this.hz = hz;
    const full = 1000 / Math.min(hz, 120);
    // ein gesenktes Ziel wieder anheben, sobald der volle Takt von allein gehalten wird
    if (this.goal && 1000 / this.goal > full + 1 && this.missed(full) < .04 && gpu < full * .45) {
      if ((this.eager += span) > (this.goal > 30 ? this.goalWait : 4000)) { this.goal = 0; this.eager = 0; }
    } else this.eager = 0;
    const goal = this.goal || Math.min(hz, 120), slot = 1000 / goal, missed = this.missed(slot), load = (gpu || median) / slot;
    // Die gemessene Grafikzeit enthält auf manchen Systemen Wartezeit (Metal, gedrosselter Takt): zu langsam ist erst, was auch Bilder verpasst
    if (missed > .3 || median > slot * 1.35 || gpu > 0 && load > .92 && missed > .12) { this.cool = 0; this.hot++; this.hotFor += span; this.lower(slot, median, gpu, busy); return; }
    this.hot = this.hotFor = 0; if (missed < .04 || gpu > 0 && load < .6) this.cool += span; else this.cool = 0;
    if (this.cool > 5000) this.probe = null;
    this.raise(slot, missed, gpu, busy);
  }

  raise(slot, missed, gpu, busy) {
    const load = gpu / Math.min(slot, FRAME), L = LIMITS[this.r.tier];
    // Reserve: mit Messung ab gut halber Last, ohne Messung erst nach längerer Zeit ganz ohne Aussetzer
    if (this.scale < 1) {
      if (this.cool < (gpu && load < .6 ? 2500 : 7000)) return;
      const to = Math.min(1, this.scale + .1); if (this.barFor > 0 && to >= this.bar) return;
      this.before = this.scale; this.scale = to; this.calm(400); this.raised = 5000; this.r.resize(); return;
    }
    const next = this.r.tier + 1; if (this.mode !== 'auto' || next > this.most || !L || this.tierBarFor > 0 && next >= this.tierBar) return;
    // ohne messbare Grafikzeit (Safari) auf Probe: hält die höhere Stufe den Takt nicht, geht es sofort zurück
    if (gpu ? load < .3 && this.cool > 8000 : missed < .02 && slot < HALF * .9 && busy < slot * .6 && this.cool > 30000) { this.pending = next; this.urgent = false; this.cool = 0; }
  }

  lower(slot, median, gpu, busy) {
    const { tier } = this.r, L = LIMITS[tier], auto = this.mode === 'auto';
    if (this.hot < (this.raised > 0 || this.trial > 0 ? 1 : 2)) return;
    if (this.trial > 0 && auto && tier > 0) { this.trial = 0; this.dropTier(true); return; }
    if (this.raised > 0 && this.before) {
      // der letzte Schritt nach oben war zu viel: genau dorthin zurück und vor jedem neuen Versuch doppelt so lange warten
      this.bar = this.scale; this.barWait = Math.min(this.barWait * 2, 960000); this.barFor = this.barWait; this.raised = 0; this.resizeTo(this.before); this.before = 0; return;
    }
    // mehr als 60 Bilder sind Zugabe und nie einen Verlust an Schönheit wert
    if (slot < FRAME * .9) { this.goalWait = Math.min(this.goalWait * 2, 300000); this.settle(60); return; }
    // Der Grafik geht es gut, die Zeit geht woanders verloren: das Bild behalten. Nur der Sprung auf Stufe 1 entlastet auch den Prozessor.
    if (gpu > 0 && gpu < slot * (busy > slot * .9 ? .75 : .45) && median < HALF * 2) {
      if (auto && tier === 2 && busy > slot * .85) { if (this.hotFor > 12000) this.dropTier(false); } else if (this.hotFor > 3000 && slot < HALF * .9) this.settle(30);
      return;
    }
    if (this.scale > L.min + .01) {
      this.probe ||= { median, scale: this.scale };
      // mit Messung zielgenau; sonst bei halber Bildrate gleich ganz hinunter, denn kleine Schritte verschluckt der Bildtakt
      const k = gpu > slot * .85 ? Math.min(.93, Math.max(.7, Math.sqrt(.8 * slot / gpu))) : median > slot * 1.7 ? 0 : .85;
      this.resizeTo(Math.max(L.min, Math.round(this.scale * k * 20) / 20)); return;
    }
    const { probe } = this; this.probe = null;
    if (probe && median > probe.median * .92 && slot < HALF * .9) {
      // kleinere Bilder haben nichts gebracht: Stromsparmodus oder Prozessor. Schärfe zurück, 30 Bilder in Ruhe.
      if (auto && tier >= 2 && busy > slot * .85) { this.scale = probe.scale; this.dropTier(false); return; }
      if (median < HALF * 1.15) { this.resizeTo(probe.scale); this.goal = 30; return; }
    }
    if (auto && tier > 0) { this.dropTier(true, median > 30); return; }
    if (slot < HALF * .9 && median > 26) this.settle(30);
  }
  resizeTo(scale) { this.scale = scale; this.calm(300); this.r.resize(); }
  settle(goal) { this.goal = goal; this.calm(300); }
  /** eine Stufe hinunter; grafisch: die Stufe selbst war zu schwer, dann lange nicht wieder versuchen */
  dropTier(heavy, urgent = false) {
    this.tierBar = this.r.tier; this.tierBarFor = heavy ? this.tierWait : 60000; if (heavy) this.tierWait = Math.min(this.tierWait * 2, 1.8e6);
    this.pending = this.r.tier - 1; this.urgent = urgent; this.calm(1500);
  }
  /** nach einem Stufenwechsel: mit der vollen Auflösung der neuen Stufe beginnen, beim Aufstieg etwas vorsichtiger */
  tierChanged(from, to) {
    this.scale = to > from ? .85 : 1; this.goal = 0; this.pending = this.probe = null; this.before = 0; this.bar = 1.1; this.barFor = 0; this.calm(1500);
    this.trial = to > from && this.mode === 'auto' ? 12000 : 0;
  }
}
