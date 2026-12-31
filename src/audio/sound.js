// Der ganze Ton wird im Browser erzeugt, es wird nichts geladen. Vor der ersten Berührung passiert gar nichts.
import { rnd, clamp } from '../core/math.js';

const VOICES = 40, SOFT_VOICES = 24;   // Obergrenze gleichzeitiger Klänge; leise werden schon früher weggelassen
const PLACES = 12;                     // Klangorte auf dem Platz, reihum benutzt
const BED = .1;                        // Grundpegel des Publikums
const GESTURES = ['pointerdown', 'pointerup', 'touchend', 'keydown'];

/** Instrumente an einem Ausgang. Der Klang selbst gehört dem Sound, der Ort bestimmt nur Pegel und Seite. */
class Instruments {
  constructor(sound) { this.s = sound; this.out = null; this.level = 1; this.gain = null; }
  noise(delay, dur, type, f0, f1, g, q = 1, wet = 0) { this.s.playNoise(this.out, delay, dur, type, f0, f1, g, q, wet); }
  tone(delay, dur, type, f0, f1, g, wet = 0) { this.s.playTone(this.out, delay, dur, type, f0, f1, g, wet); }
  /** Pegel des ganzen Instruments, nur an einem Ort wirksam */
  boost(k) { if (this.gain) this.gain.gain.setValueAtTime(this.level * k, this.s.t); return this; }

  kick(p) { this.boost(1.7); this.tone(0, .11, 'sine', 190, 55, .25 + p * .5); this.noise(0, .05, 'bandpass', 1500, 500, .2 + p * .4, 1, .3); }
  touch() { this.boost(1.6); this.tone(0, .06, 'triangle', 210, 90, .28); }
  bounce(v) { this.tone(0, .08, 'sine', 130, 60, clamp(v / 14, .03, .3)); }
  post() { for (const f of [410, 987, 1530, 2210]) this.tone(0, .9, 'sine', f, f * .995, .12, 1); this.noise(0, .05, 'highpass', 2000, 900, .4, 1, 1); }
  board(v) { this.noise(0, .16, 'lowpass', 900, 120, clamp(v / 14, .1, .6), 1, 1); this.tone(0, .14, 'triangle', 120, 50, clamp(v / 20, .05, .4)); }
  net() { this.boost(1.8); this.noise(0, .35, 'bandpass', 3000, 1100, .9, .7, .4); this.tone(0, .14, 'sine', 95, 45, .3); }
  slide() { this.boost(1.7); this.noise(0, .55, 'bandpass', 1500, 350, .45, .6); }
  thud(v) { this.tone(0, .16, 'sine', 85, 34, clamp(v / 9, .1, .7)); this.noise(0, .09, 'lowpass', 500, 90, clamp(v / 12, .08, .5)); }
  whoosh() { this.boost(2.6); this.noise(0, .2, 'bandpass', 500, 1900, .35, 1.5); }
  splash(k) { this.boost(1.4); this.noise(0, .22 + .25 * k, 'bandpass', 2600, 700, .2 + .25 * k, .7, .1); this.noise(.05, .3 * k + .05, 'highpass', 4200, 2200, .08 + .1 * k); }
  step(k) { if (this.s.wet) this.noise(0, .07, 'bandpass', 2400, 900, .05 + .07 * k, .8); this.noise(0, .055, 'lowpass', 320, 90, .12 + .2 * k); }
  crunch(sev) {
    this.boost(2.1); this.tone(0, .17, 'sine', 120, 36, .8); this.noise(0, .1, 'lowpass', 1400, 160, .8, 1, .5);
    if (sev > .55) for (let i = 0; i < 3 + sev * 5; i++) this.noise(.012 + i * rnd(.008, .022), .022, 'bandpass', rnd(1200, 3600), 700, .55, 4, .6);
    this.noise(.03, .22, 'bandpass', 700, 240, .3, 3);
  }
  scream(sev) { this.boost(1.25); this.s.playScream(this.out, sev); }
  whistle(n = 1) { if (this.gain) this.boost(Math.max(1, .8 / this.level)); this.s.playWhistle(this.out, n); }   // der Pfiff ist überall zu hören
}

export class Sound extends Instruments {
  constructor() {
    super(null); this.s = this;
    this.vol = .8; this.on = true; this.wet = false; this.asleep = false; this.wanted = false; this.slowed = false;
    this.lx = this.lz = 0; this.rx = 1; this.rz = 0;                       // Ohr: Blickpunkt und Rechtsrichtung der Kamera
    this.roarEnd = this.roarPower = 0; this.mood = 0; this.nextDrums = 12;
    this.busy = new Float64Array(VOICES); this.places = []; this.placeAt = 0;
    const wake = () => this.wake();
    for (const e of GESTURES) addEventListener(e, wake, { passive: true, capture: true });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.wake(true); });
  }

  /** eine stehende Uhr würde Klänge anstauen, deshalb nur bei laufendem Ton */
  get live() { return this.on && this.c?.state === 'running'; }
  get t() { return this.c ? this.c.currentTime : 0; }

  /** Aufruf aus einer Bedienung heraus; ohne Bedienung wird bis zur ersten gewartet */
  start() {
    this.asleep = false; this.wanted = true;
    if (this.c) this.resume(); else if (navigator.userActivation?.hasBeenActive ?? true) this.build();
  }

  wake(check = false) {
    if (this.asleep || !this.wanted || document.hidden) return;
    if (!this.c) { this.build(); return; }
    if (this.c.state !== 'running') this.resume();                         // auch 'interrupted' nach einem Anruf (iOS)
    else if (check) this.checkClock();
  }
  resume() { this.c.resume().catch(() => { }); }
  /** iOS meldet nach einer Unterbrechung manchmal 'running', obwohl die Uhr steht */
  checkClock() {
    const c = this.c, before = c.currentTime;
    setTimeout(() => { if (!this.asleep && !document.hidden && c.state === 'running' && c.currentTime === before) c.suspend().then(() => this.resume(), () => { }); }, 400);
  }

  build() {
    const Context = window.AudioContext || window.webkitAudioContext; if (!Context) return;
    try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch { /* nur Safari */ }
    const c = this.c = new Context({ latencyHint: 'interactive' });
    const master = this.out = c.createGain(); master.gain.value = this.on ? this.vol : 0;
    const limit = c.createDynamicsCompressor();                            // nur als Begrenzer
    limit.threshold.value = -9; limit.knee.value = 6; limit.ratio.value = 8; limit.attack.value = .002; limit.release.value = .14;
    master.connect(limit).connect(c.destination);
    this.noiseBuffer = makeNoise(c, 2);
    this.buildEcho(); this.buildPlaces(); this.buildCrowd();
    if (this.wet) this.rain(true);
    if (c.state !== 'running') this.resume();
    setTimeout(() => this.renderVoices(), 600);                            // die Stimmen kommen nach, ohne das Spiel aufzuhalten
  }

  /** Stadionhall aus zwei Rückwürfen, viel billiger als eine Faltung */
  buildEcho() {
    const c = this.c; this.echo = c.createGain(); this.echo.gain.value = .3;
    for (const [time, side] of [[.113, -.6], [.171, .6]]) {
      const d = c.createDelay(.5), back = c.createGain(), dull = c.createBiquadFilter(), pan = c.createStereoPanner();
      d.delayTime.value = time; back.gain.value = .42; dull.type = 'lowpass'; dull.frequency.value = 2600; pan.pan.value = side;
      this.echo.connect(d); d.connect(dull); dull.connect(back).connect(d); dull.connect(pan).connect(this.out);
    }
  }

  buildPlaces() {
    for (let i = 0; i < PLACES; i++) {
      const p = new Instruments(this); p.gain = this.c.createGain(); p.pan = this.c.createStereoPanner();
      p.gain.connect(p.pan).connect(this.out); p.out = p.gain; this.places.push(p);
    }
  }

  /** Publikum: Rauschen für Weite und Applaus, darüber später das Stimmengewirr */
  buildCrowd() {
    const c = this.c; this.crowd = c.createGain(); this.crowd.gain.value = BED;
    this.dull = c.createBiquadFilter(); this.dull.type = 'lowpass'; this.dull.frequency.value = 16000;
    this.duck = c.createGain(); this.crowd.connect(this.dull).connect(this.duck).connect(this.out);
    this.bands = [[430, 1.1, .8], [1050, 1.6, .5], [2300, 1.1, .16]].map(([f, q, g], i) => {
      const src = this.loop(this.noiseBuffer, .9 + i * .08), band = c.createBiquadFilter(), gain = c.createGain();
      band.type = 'bandpass'; band.frequency.value = f; band.Q.value = q; gain.gain.value = g;
      src.connect(band).connect(gain).connect(this.crowd);
      return { param: band.frequency, base: f, gain, g };
    });
  }

  loop(buffer, rate) { const s = this.c.createBufferSource(); s.buffer = buffer; s.loop = true; s.playbackRate.value = rate; s.start(0, rnd(buffer.duration)); return s; }

  /** Stimmengewirr und Trommeln werden einmal im Hintergrund gerechnet und danach nur noch abgespielt */
  async renderVoices() {
    try {
      const voices = await renderMurmur(); if (!this.c) return;
      for (const [rate, side] of [[.94, -.7], [1.07, .7]]) {
        const src = this.loop(voices, rate), pan = this.c.createStereoPanner(), gain = this.c.createGain();
        pan.pan.value = side; gain.gain.setValueAtTime(0, this.t); gain.gain.linearRampToValueAtTime(1.1, this.t + 2);
        src.connect(gain).connect(pan).connect(this.crowd); this.bands.push({ param: src.playbackRate, base: rate, gain, g: 1.1 });
      }
      this.bands[0].gain.gain.setTargetAtTime(.35, this.t, 1); this.bands[1].gain.gain.setTargetAtTime(.3, this.t, 1);
      this.drumBuffer = await renderDrums();
    } catch { /* sehr alter Browser: dann bleibt es beim Rauschen */ }
  }

  // ---- Raum, Pegel, Zustand ----
  /** dasselbe Instrument an einem Ort: Seite und Lautstärke vom Blickpunkt der Kamera aus */
  at(pos) {
    if (!pos || !this.places.length) return this;
    const p = this.places[this.placeAt = (this.placeAt + 1) % PLACES], dx = pos.x - this.lx, dz = pos.z - this.lz, d2 = (dx * dx + dz * dz) / 625;
    p.level = 1.4 * Math.max(.25, 1 / (1 + d2));
    p.gain.gain.setValueAtTime(p.level, this.t); p.pan.pan.setValueAtTime(clamp((dx * this.rx + dz * this.rz) / 30, -.7, .7), this.t);
    return p;
  }
  ear(x, z, rx, rz) {
    if (!Number.isFinite(x + z + rx + rz)) return;
    const l = Math.hypot(rx, rz) || 1; this.lx = x; this.lz = z; this.rx = rx / l; this.rz = rz / l;
  }
  slow(on) {
    if (!this.c || on === this.slowed) return;
    this.slowed = on; const k = on ? .03 : .15;
    this.dull.frequency.setTargetAtTime(on ? 700 : 16000, this.t, k); this.duck.gain.setTargetAtTime(on ? .35 : 1, this.t, k);
  }
  sleep(on) { this.asleep = on; if (!this.c) return; if (on) this.c.suspend().catch(() => { }); else this.resume(); }
  volume(v) { this.on = v > 0; if (v > 0) this.vol = v; if (this.c) this.out.gain.setTargetAtTime(v, this.t, .05); }

  rain(on) {
    this.wet = on; if (!this.c) return;
    if (!this.rainGain) {
      if (!on) return;
      const g = this.rainGain = this.c.createGain(); g.gain.value = 0; g.connect(this.dull);
      for (const [f, q, v, rate] of [[5200, .5, .5, 1], [1300, .6, .35, .83]]) {
        const b = this.c.createBiquadFilter(), a = this.c.createGain(); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q; a.gain.value = v;
        this.loop(this.noiseBuffer, rate).connect(b).connect(a).connect(g);
      }
    }
    this.rainGain.gain.setTargetAtTime(on ? .5 : 0, this.t, .6);
  }

  // ---- Publikum ----
  /** Stimmung 0..1 (stage.excite), darf jedes Bild gerufen werden */
  excite(v) {
    if (!this.c) return; v = clamp(v, 0, 1);
    if (Math.abs(v - this.mood) < .05) return;
    this.mood = v; if (this.t > this.roarEnd + 2) this.crowd.gain.setTargetAtTime(this.bed, this.t, .8);
  }
  get bed() { return BED * (1 + 1.6 * this.mood); }

  /** eine lautere Reaktion wird nie von einer leiseren abgeschnitten; mood < 0: Stöhnen statt Jubel */
  roar(k = 1, len = 3, wait = 0, mood = 1) {
    if (!this.c || k < .04) return;
    const t = this.t + wait, g = this.crowd.gain; if (t < this.roarEnd && k < this.roarPower) return;
    this.roarEnd = t + len; this.roarPower = k;
    g.cancelScheduledValues(t); g.setTargetAtTime(BED + .8 * k, t, .14); g.setTargetAtTime(this.bed, t + len, 1.3);
    for (const { param, base } of this.bands) {
      param.cancelScheduledValues(t); param.setTargetAtTime(base * (mood < 0 ? .78 : 1 + .3 * k * mood), t, .2); param.setTargetAtTime(base, t + len, 1.2);
    }
  }
  ooh() { this.roar(.42, .7, 0, .4); }

  /** Trommel und Klatschen in einer Ecke der Kurve, ab und zu */
  drums() {
    if (!this.live || !this.drumBuffer || this.t < this.nextDrums) return;
    this.nextDrums = this.t + rnd(28, 46); if (this.t < this.roarEnd + 5) return;
    const s = this.c.createBufferSource(); s.buffer = this.drumBuffer; s.connect(this.dull); s.start();
  }

  // ---- Klangerzeugung ----
  /** freie Stimme bis zum Zeitpunkt end belegen; false, wenn es zu voll ist */
  claim(end, loud) {
    const now = this.t, busy = this.busy, limit = loud < .15 ? SOFT_VOICES : VOICES;
    for (let i = 0; i < limit; i++) if (busy[i] <= now) { busy[i] = end; return true; }
    return false;
  }
  envelope(t, dur, g) { const a = this.c.createGain(); a.gain.setValueAtTime(g, t); a.gain.exponentialRampToValueAtTime(.0008, t + dur); return a; }

  playNoise(out, delay, dur, type, f0, f1, g, q, wet) {
    if (!this.live) return; const t = this.t + delay; if (!this.claim(t + dur, g)) return;
    const s = this.c.createBufferSource(), f = this.c.createBiquadFilter(), a = this.envelope(t, dur, g);
    s.buffer = this.noiseBuffer; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    s.connect(f).connect(a).connect(out); if (wet) a.connect(this.echo);
    s.start(t, rnd(1.3), dur + .05);
  }
  playTone(out, delay, dur, type, f0, f1, g, wet) {
    if (!this.live) return; const t = this.t + delay; if (!this.claim(t + dur, g)) return;
    const o = this.c.createOscillator(), a = this.envelope(t, dur, g);
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t + dur);
    o.connect(a).connect(out); if (wet) a.connect(this.echo);
    o.start(t); o.stop(t + dur + .02);
  }
  playScream(out, sev) {
    if (!this.live) return; const c = this.c, t = this.t + .06, d = .28 + sev * .6; if (!this.claim(t + d, 1)) return;
    const o = c.createOscillator(), f = rnd(135, 200), shake = c.createOscillator(), depth = c.createGain(), g = c.createGain();
    o.type = 'sawtooth'; o.frequency.setValueAtTime(f, t); o.frequency.linearRampToValueAtTime(f * (1.35 + sev * .5), t + .07); o.frequency.exponentialRampToValueAtTime(f * .7, t + d);
    shake.frequency.value = rnd(6, 11); depth.gain.value = 8 + sev * 12; shake.connect(depth).connect(o.frequency);
    g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(.32, t + .03); g.gain.setTargetAtTime(.0001, t + d * .5, d * .2);
    for (const [formant, q, a] of [[rnd(680, 820), 7, 1], [rnd(1080, 1300), 9, .6], [2600, 9, .22]]) {
      const b = c.createBiquadFilter(), h = c.createGain(); b.type = 'bandpass'; b.frequency.value = formant; b.Q.value = q; h.gain.value = a * 1.7; o.connect(b).connect(h).connect(g);
    }
    g.connect(out); g.connect(this.echo); o.start(t); shake.start(t); o.stop(t + d + .2); shake.stop(t + d + .2);
  }
  playWhistle(out, n) {
    if (!this.live) return; const c = this.c; let t = this.t;
    for (let i = 0; i < n; i++) {
      const d = i === n - 1 ? .75 : .22, o = c.createOscillator(), pea = c.createOscillator(), depth = c.createGain(), a = c.createGain();
      o.type = 'square'; o.frequency.value = 2870; pea.frequency.value = 37; depth.gain.value = 190; pea.connect(depth).connect(o.frequency);
      a.gain.setValueAtTime(0, t); a.gain.linearRampToValueAtTime(.075, t + .02); a.gain.setValueAtTime(.075, t + d - .05); a.gain.linearRampToValueAtTime(0, t + d);
      o.connect(a); a.connect(out); a.connect(this.echo); o.start(t); pea.start(t); o.stop(t + d); pea.stop(t + d); t += d + .12;
    }
  }
}

/** Rauschen mit etwas mehr Tiefe als reines weißes */
function makeNoise(c, seconds) {
  const b = c.createBuffer(1, c.sampleRate * seconds, c.sampleRate), d = b.getChannelData(0); let low = 0;
  for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; low = low * .97 + w * .03; d[i] = w * .35 + low * 4; }
  return b;
}

const offline = (seconds, rate) => new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, seconds * rate, rate);

/** Viele Männer, die durcheinanderreden: Sägezahn durch zwei Formanten, in Silben zerhackt. Ein- und Ausblendung überlappen, damit die Schleife nicht knackt. */
async function renderMurmur() {
  const len = 6, fade = 1, c = offline(len + fade, 24000);
  for (let i = 0; i < 36; i++) {
    const o = c.createOscillator(), g = c.createGain(), pitch = rnd(95, 240); o.type = 'sawtooth'; g.gain.value = 0;
    for (const [f, a] of [[rnd(380, 820), 1], [rnd(950, 1900), .5]]) {
      const b = c.createBiquadFilter(), h = c.createGain(); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = 5; h.gain.value = a; o.connect(b).connect(h).connect(g);
    }
    for (let t = rnd(.4); t < len + fade; t += rnd(.16, .5)) {
      o.frequency.setTargetAtTime(pitch * rnd(.85, 1.3), t, .04); g.gain.setTargetAtTime(rnd(.03, .14), t, .03); g.gain.setTargetAtTime(.004, t + rnd(.08, .2), .06);
    }
    g.connect(c.destination); o.start(); o.stop(len + fade);
  }
  const raw = await c.startRendering(), src = raw.getChannelData(0), n = len * raw.sampleRate, m = fade * raw.sampleRate;
  const out = c.createBuffer(1, n, raw.sampleRate), d = out.getChannelData(0); d.set(src.subarray(0, n));
  let peak = .01;
  for (let i = 0; i < m; i++) { const k = i / m; d[i] = src[i] * Math.sqrt(k) + src[n + i] * Math.sqrt(1 - k); }
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(d[i]));
  for (let i = 0; i < n; i++) d[i] *= .8 / peak;
  return out;
}

function renderDrums() {
  const pattern = [0, 2, 4, 5, 6, 8, 9, 10, 11, 13], beat = .31 / 1.35, c = offline(49 * beat, 24000), hiss = makeNoise(c, 1);
  for (let r = 0; r < 3; r++) for (const i of pattern) {
    const t = .02 + (r * 16 + i) * beat, v = .5 + r * .2, o = c.createOscillator(), a = c.createGain();
    o.frequency.setValueAtTime(105, t); o.frequency.exponentialRampToValueAtTime(52, t + .22); a.gain.setValueAtTime(.2 * v, t); a.gain.exponentialRampToValueAtTime(.0008, t + .22);
    o.connect(a).connect(c.destination); o.start(t); o.stop(t + .24);
    for (let k = 0; k < 7; k++) {
      const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), at = t + rnd(.045);
      s.buffer = hiss; f.type = 'bandpass'; f.frequency.value = rnd(900, 1900); f.Q.value = 1.4; g.gain.setValueAtTime(.05 * v, at); g.gain.exponentialRampToValueAtTime(.0008, at + .05);
      s.connect(f).connect(g).connect(c.destination); s.start(at, rnd(.9), .08);
    }
  }
  return c.startRendering();
}
