// Torwiederholung: zeichnet die letzten Sekunden aller Figuren auf und zeigt sie aus einer oder zwei Kameras.
import { V3, Quat, F, clamp, lerp } from './core/math.js';
import { POSE } from './sim/player.js';

const FRAMES = 240, RATE = .0165, BALL = 10;             // vier Sekunden bei 60 Bildern; Ball: Ort, Tempo, Drehung
const q = new Quat(), v = new V3();

export class Replay {
  constructor() {
    this.time = new Float64Array(FRAMES); this.balls = new Float32Array(FRAMES * BALL); this.men = null;
    this.ball = { pos: new V3(), quat: new Quat() };     // Ball der Wiederholung, der echte bleibt liegen
    this.shots = [{ from: 0, to: 0, speed: .8, view: 'side' }, { from: 0, to: 0, speed: .42, view: 'net' }];
    this.on = false; this.reset(null);
  }
  /** neues Spiel; der Speicher (3 MB) bleibt */
  reset(match) { this.match = match; this.n = 0; this.on = false; this.goalAt = -1; this.clock = 0; this.wait = 0; }

  /** nach jedem Takt des Spiels */
  record(dt) {
    const m = this.match; this.clock += dt; this.wait += dt;
    if (m.state === 'goal') { if (this.goalAt < 0) this.goalAt = this.clock; if (m.stT > 1.1) return; } else this.goalAt = -1;
    if (this.wait < RATE) return;
    this.wait = 0; this.make(m.cast.length); const i = this.n++ % FRAMES, b = m.ball, o = i * BALL, D = this.balls; this.time[i] = this.clock;
    b.pos.toArray(D, o); b.vel.toArray(D, o + 3); b.quat.toArray(D, o + 6); this.store(i);
  }
  make(men) { if (!this.men || this.width !== men) { this.width = men; this.men = new Float32Array((FRAMES + 1) * men * POSE); this.n = 0; } }
  store(i) { const { cast } = this.match, o = i * this.width * POSE; for (let k = 0; k < cast.length; k++) cast[k].record(this.men, o + k * POSE); }

  /** end: Torseite (-1 oder 1). false, wenn es nichts zu zeigen gibt */
  start(end) {
    const m = this.match, g = this.goalAt; if (g < 0 || this.n < 60) return false;
    this.store(FRAMES);                                  // so stehen gerade alle; danach geht es genau hier weiter
    const oldest = this.time[Math.max(0, this.n - FRAMES) % FRAMES], [side, net] = this.shots;
    side.from = Math.max(oldest, g - 1.8); side.to = g + .35; net.from = Math.max(oldest, g - .65); net.to = g + .55;
    this.count = m.teams[0].score + m.teams[1].score > 1 ? 1 : 2; // beide Blickwinkel nur beim ersten Tor
    this.find(side.from); this.end = end; this.side = this.balls[this.i * BALL + 2] < 0 ? -1 : 1;
    this.shot = -1; this.on = true; this.next(); return true;
  }
  next() { if (++this.shot >= this.count) return false; this.now = this.shots[this.shot].from; this.cut = true; this.hit = false; return true; }
  /** Aufnahmen vor und nach dem Zeitpunkt t: i, j und Anteil k */
  find(t) {
    let lo = Math.max(0, this.n - FRAMES), hi = this.n - 1; while (hi - lo > 1) { const mid = lo + hi >> 1; if (this.time[mid % FRAMES] <= t) lo = mid; else hi = mid; }
    this.i = lo % FRAMES; this.j = hi % FRAMES; const a = this.time[this.i]; this.k = clamp((t - a) / (this.time[this.j] - a || 1), 0, 1);
  }
  /** ein Bild; false, wenn die Wiederholung vorbei ist */
  tick(real, camera) {
    this.now += real * this.shots[this.shot].speed; if (this.now > this.shots[this.shot].to && !this.next()) { this.stop(); return false; }
    this.find(this.now); this.show(this.i, this.j, this.k); this.moveBall(this.i * BALL, this.j * BALL, this.k);
    camera.replay(this.shots[this.shot].view, this.ball.pos, this.end, this.side, this.cut, real); this.cut = false; return true;
  }
  show(i, j, k) {
    const { cast } = this.match, line = this.width * POSE;
    for (let n = 0; n < cast.length; n++) { const o = n * POSE; cast[n].replay(this.men, i * line + o, j * line + o, k); }
  }
  moveBall(a, b, k) {
    const D = this.balls, { pos, quat } = this.ball, m = this.match; pos.set(lerp(D[a], D[b], k), lerp(D[a + 1], D[b + 1], k), lerp(D[a + 2], D[b + 2], k));
    quat.fromArray(D, a + 6).slerp(q.fromArray(D, b + 6), k);
    if (this.hit || Math.abs(pos.x) < F.hx + F.goalD - .35) return;
    this.hit = true; m.ev.nets[this.end < 0 ? 0 : 1].push(pos, v.fromArray(D, a + 3).multiplyScalar(.8)); m.sound.net();
  }
  /** abbrechen oder fertig: alle zurück an ihren Platz */
  stop() { if (!this.on) return; this.on = false; this.show(FRAMES, FRAMES, 0); this.goalAt = -1; }
}
