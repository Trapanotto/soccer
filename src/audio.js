// Everything is synthesised, no sound files needed.
import { rnd, clamp } from './util.js';
export class Sound {
  constructor() { this.on = true; this.vol = .8; this.rEnd = this.rK = 0; this.lx = this.lz = 0; this.rx = 1; this.rz = 0; this.foot = 0; this.next = 12; for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => { if (this.c && !this.asleep && this.c.state !== 'running') this.c.resume(); }); }
  get live() { return this.on && this.c?.state === 'running'; } // a clock that stands still would pile up nodes
  start() {
    this.asleep = false; if (this.c) return this.c.resume(); const c = this.c = new (window.AudioContext || window.webkitAudioContext)(); this.m = c.createGain(); this.m.gain.value = this.on ? this.vol : 0; const k = c.createDynamicsCompressor(); k.threshold.value = -9; k.knee.value = 6; k.ratio.value = 8; k.attack.value = .002; k.release.value = .14; // only a limiter, the default setting flattens hits and goals to one level
    this.m.connect(k).connect(c.destination);
    const n = this.nb = c.createBuffer(1, c.sampleRate * 4, c.sampleRate), d = n.getChannelData(0); let b = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b = b * .97 + w * .03; d[i] = w * .35 + b * 4; }
    this.rv = c.createConvolver(); const ir = c.createBuffer(2, c.sampleRate * 1.9, c.sampleRate); for (let ch = 0; ch < 2; ch++) { const q = ir.getChannelData(ch); for (let i = 0; i < q.length; i++) q[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / q.length, 3.2) * .5; } this.rv.buffer = ir; const rg = c.createGain(); rg.gain.value = .35; this.rv.connect(rg).connect(this.m);
    // crowd bed: several detuned "voices" bands with slow drift
    this.cr = c.createGain(); this.cr.gain.value = .1; const lp = this.lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 16000; this.duck = c.createGain(); this.cr.connect(lp).connect(this.duck).connect(this.m); this.bands = [[320, 1.2, .9], [620, 1.6, .8], [1050, 2, .5], [2300, 1.2, .16]].map(([f, q, g], i) => { const s = c.createBufferSource(); s.buffer = n; s.loop = true; s.playbackRate.value = .9 + i * .07; const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q; const gg = c.createGain(); gg.gain.value = g; s.connect(bp).connect(gg).connect(this.cr); s.start(0, i); const l = c.createOscillator(), lg = c.createGain(); l.frequency.value = .07 + i * .05; lg.gain.value = g * .3; l.connect(lg).connect(gg.gain); l.start(); return bp; });
  }
  // the same instrument played at a place on the pitch: left/right and quieter with distance from where the camera looks
  at(p) { if (!this.live || !p) return this; const c = this.c, o = Object.create(this), dx = p.x - this.lx, dz = p.z - this.lz, d = Math.hypot(dx, dz), s = c.createStereoPanner(), g = c.createGain(); s.pan.value = clamp((dx * this.rx + dz * this.rz) / 30, -.7, .7); g.gain.value = 1.4 * Math.max(.25, 1 / (1 + (d / 25) ** 2)); g.connect(s).connect(this.m); o.b = g; o.g = g; return o; }
  boost(k) { if (this.g) this.g.gain.value *= k; return this; } // level of a whole instrument
  ear(x, z, rx, rz) { if (!isFinite(x + z + rx + rz)) return; this.lx = x; this.lz = z; const l = Math.hypot(rx, rz) || 1; this.rx = rx / l; this.rz = rz / l; }
  slow(on) { if (!this.c || on === this.sl) return; this.sl = on; const t = this.t, k = on ? .03 : .15; this.lp.frequency.setTargetAtTime(on ? 700 : 16000, t, k); this.duck.gain.setTargetAtTime(on ? .35 : 1, t, k); }
  sleep(on) { this.asleep = on; if (this.c) on ? this.c.suspend() : this.c.resume(); }
  volume(v) { this.on = v > 0; this.vol = v || .8; if (this.m) this.m.gain.setTargetAtTime(v, this.c.currentTime, .05); }
  step(k) { this.noise(this.t, .055, 'lowpass', 320, 90, .12 + .2 * k, 1); }
  // supporters' drum and clapping in a corner of the stand, every now and then
  drums() { if (!this.live || this.t < this.next) return; const t0 = this.t + .1; this.next = t0 + rnd(28, 46); if (t0 < this.rEnd + 5) return; const beat = .31, P = [0, 2, 4, 5, 6, 8, 9, 10, 11, 13], me = Object.create(this), g = this.c.createGain(); g.connect(this.lp); me.b = g; for (let r = 0; r < 3; r++) for (const i of P) { const t = t0 + (r * 16 + i) * beat / 1.35, v = .5 + r * .2; me.tone(t, .22, 'sine', 105, 52, .16 * v, 1); for (let k = 0; k < 7; k++) me.noise(t + rnd(.045), .05, 'bandpass', rnd(900, 1900), 800, .05 * v, 1.4, .5); } }
  set(on) { this.on = on; if (this.m) this.m.gain.setTargetAtTime(on ? this.vol : 0, this.c.currentTime, .05); }
  noise(t, dur, type, f0, f1, g, q = 1, wet = 0) { t = Math.max(t, this.t); if (!this.live) return; const c = this.c, s = c.createBufferSource(); s.buffer = this.nb; const f = c.createBiquadFilter(); f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur); const a = c.createGain(); a.gain.setValueAtTime(g, t); a.gain.exponentialRampToValueAtTime(.0008, t + dur); s.connect(f).connect(a).connect(this.b || this.m); if (wet) a.connect(this.rv); s.start(t, rnd(3), dur + .05); }
  tone(t, dur, type, f0, f1, g, wet = 0) { if (!this.live) return; const c = this.c, o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t + dur); const a = c.createGain(); a.gain.setValueAtTime(g, t); a.gain.exponentialRampToValueAtTime(.0008, t + dur); o.connect(a).connect(this.b || this.m); if (wet) a.connect(this.rv); o.start(t); o.stop(t + dur + .02); }
  get t() { return this.c?.currentTime || 0; }
  kick(p) { this.boost(1.7); const t = this.t; this.tone(t, .11, 'sine', 190, 55, .25 + p * .5); this.noise(t, .05, 'bandpass', 1500, 500, .2 + p * .4, 1, .3); }
  touch() { this.boost(1.6); this.tone(this.t, .06, 'triangle', 210, 90, .28); }
  bounce(v) { this.tone(this.t, .08, 'sine', 130, 60, clamp(v / 14, .03, .3)); }
  post() { const t = this.t; for (const f of [410, 987, 1530, 2210]) this.tone(t, .9, 'sine', f, f * .995, .12, 1); this.noise(t, .05, 'highpass', 2000, 900, .4, 1, 1); }
  board(v) { this.noise(this.t, .16, 'lowpass', 900, 120, clamp(v / 14, .1, .6), 1, 1); this.tone(this.t, .14, 'triangle', 120, 50, clamp(v / 20, .05, .4)); }
  net() { this.boost(1.8); const t = this.t; this.noise(t, .35, 'bandpass', 3000, 1100, .9, .7, .4); this.tone(t, .14, 'sine', 95, 45, .3); }
  slide() { this.boost(1.7); this.noise(this.t, .55, 'bandpass', 1500, 350, .45, .6); }
  thud(v) { this.tone(this.t, .16, 'sine', 85, 34, clamp(v / 9, .1, .7)); this.noise(this.t, .09, 'lowpass', 500, 90, clamp(v / 12, .08, .5)); }
  whoosh() { this.boost(2.6); this.noise(this.t, .2, 'bandpass', 500, 1900, .35, 1.5); }
  crunch(sev) { this.boost(2.1); const t = this.t; this.tone(t, .17, 'sine', 120, 36, .8); this.noise(t, .1, 'lowpass', 1400, 160, .8, 1, .5); if (sev > .55) for (let i = 0; i < 3 + sev * 5; i++) this.noise(t + .012 + i * rnd(.008, .022), .022, 'bandpass', rnd(1200, 3600), 700, .55, 4, .6); this.noise(t + .03, .22, 'bandpass', 700, 240, .3, 3); }
  scream(sev) { this.boost(1.25);
    if (!this.live) return; const c = this.c, t = this.t + .06, d = .28 + sev * .6, o = c.createOscillator(); o.type = 'sawtooth'; const f = rnd(135, 200); o.frequency.setValueAtTime(f, t); o.frequency.linearRampToValueAtTime(f * (1.35 + sev * .5), t + .07); o.frequency.exponentialRampToValueAtTime(f * .7, t + d); const l = c.createOscillator(), lg = c.createGain(); l.frequency.value = rnd(6, 11); lg.gain.value = 8 + sev * 12; l.connect(lg).connect(o.frequency); l.start(t); l.stop(t + d);
    const g = c.createGain(); g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(.32, t + .03); g.gain.setTargetAtTime(.0001, t + d * .5, d * .2); for (const [F, q, a] of [[rnd(680, 820), 7, 1], [rnd(1080, 1300), 9, .6], [2600, 9, .22]]) { const b = c.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = F; b.Q.value = q; const h = c.createGain(); h.gain.value = a * 1.7; o.connect(b).connect(h).connect(g); } g.connect(this.b || this.m); g.connect(this.rv); o.start(t); o.stop(t + d + .2);
  }
  whistle(n = 1) { let t = this.t; for (let i = 0; i < n; i++) { const d = i === n - 1 ? .75 : .22; if (this.live) { const c = this.c, o = c.createOscillator(), l = c.createOscillator(), lg = c.createGain(), a = c.createGain(); o.type = 'square'; o.frequency.value = 2870; l.frequency.value = 37; lg.gain.value = 190; l.connect(lg).connect(o.frequency); a.gain.setValueAtTime(0, t); a.gain.linearRampToValueAtTime(.075, t + .02); a.gain.setValueAtTime(.075, t + d - .05); a.gain.linearRampToValueAtTime(0, t + d); o.connect(a); a.connect(this.m); a.connect(this.rv); o.start(t); l.start(t); o.stop(t + d); l.stop(t + d); } t += d + .12; } }
  // crowd: a louder reaction is never cut short by a quieter one. mood < 0: a groan instead of a cheer
  roar(k = 1, len = 3, wait = 0, mood = 1) {
    if (!this.c || k < .04) return; const g = this.cr.gain, t = this.t + wait; if (t < this.rEnd && k < this.rK) return; this.rEnd = t + len; this.rK = k; g.cancelScheduledValues(t); g.setTargetAtTime(.1 + .8 * k, t, .14); g.setTargetAtTime(.1, t + len, 1.3);
    this.bands.forEach((b, i) => { const f = [320, 620, 1050, 2300][i]; b.frequency.cancelScheduledValues(t); b.frequency.setTargetAtTime(f * (mood < 0 ? .78 : 1 + .3 * k * mood), t, .2); b.frequency.setTargetAtTime(f, t + len, 1.2); });
  }
  ooh() { this.roar(.42, .7, 0, .4); }
}
