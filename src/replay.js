import * as THREE from 'three';
import { ORDER, POS_BONES } from './rig.js';
import { F, clamp, damp } from './util.js';
// Records every pose of the last seconds and plays goals back from two other cameras.
const N = 420, PB = [...POS_BONES], S = 8 + ORDER.length * 4 + PB.length * 3, qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), T = new THREE.Vector3();
export class Replay {
  constructor() { this.t = new Float64Array(N); this.ball = new Float32Array(N * 10); this.n = 0; this.on = false; this.clock = 0; this.acc = 0; }
  reset(match) { this.match = match; this.data = match.cast.map((_, i) => this.data?.[i] || new Float32Array((N + 1) * S)); this.n = 0; this.on = false; this.goalT = null; this.clock = 0; }
  write(p, D, o) { const r = p.root; r.position.toArray(D, o); r.quaternion.toArray(D, o + 3); D[o + 7] = p.gone ? 0 : 1; o += 8; for (const n of ORDER) { p.b[n].quaternion.toArray(D, o); o += 4; } for (const n of PB) { p.b[n].position.toArray(D, o); o += 3; } }
  read(p, D, a, b, k) {
    const r = p.root; r.position.fromArray(D, a).lerp(T.fromArray(D, b), k); r.quaternion.copy(qa.fromArray(D, a + 3).slerp(qb.fromArray(D, b + 3), k)); r.visible = !!D[a + 7]; a += 8; b += 8;
    for (const n of ORDER) { p.b[n].quaternion.copy(qa.fromArray(D, a).slerp(qb.fromArray(D, b), k)); a += 4; b += 4; } for (const n of PB) { p.b[n].position.fromArray(D, a).lerp(T.fromArray(D, b), k); a += 3; b += 3; }
  }
  rec(dt) {
    const m = this.match; this.clock += dt; this.acc += dt; if (m.state === 'goal') { this.goalT ??= this.clock; if (m.stT > 1.1) return; } else this.goalT = null; if (this.acc < .0165) return; this.acc = 0;
    const i = this.n++ % N, b = m.ball; this.t[i] = this.clock; b.pos.toArray(this.ball, i * 10); b.vel.toArray(this.ball, i * 10 + 3); b.mesh.quaternion.toArray(this.ball, i * 10 + 6); m.cast.forEach((p, k) => this.write(p, this.data[k], i * S));
  }
  start(sx) {
    if (this.goalT === null || this.n < 90) return false; const m = this.match; m.cast.forEach((p, k) => this.write(p, this.data[k], N * S)); const first = this.t[Math.max(0, this.n - N) % N], g = this.goalT;
    const b = this.at(Math.max(first, g - 1.8)), z = this.ball[b.i * 10 + 2]; this.sx = sx; this.side = Math.sign(z || 1);
    this.shots = [{ a: Math.max(first, g - 1.8), b: g + .35, v: .8, cam: 'side' }, { a: Math.max(first, g - .65), b: g + .55, v: .42, cam: 'net' }]; if (m.teams[0].score + m.teams[1].score > 1) this.shots.length = 1; /* both angles only for the first goal */ this.k = -1; this.next(); this.on = true; return true;
  }
  next() { this.k++; this.s = this.shots[this.k]; if (!this.s) return false; this.now = this.s.a; this.cut = true; this.hit = false; return true; }
  at(t) { let lo = Math.max(0, this.n - N), hi = this.n - 1; while (hi - lo > 1) { const mid = lo + hi >> 1; if (this.t[mid % N] <= t) lo = mid; else hi = mid; } const i = lo % N, j = hi % N; return { i, j, k: clamp((t - this.t[i]) / (this.t[j] - this.t[i] || 1), 0, 1) }; }
  /** returns false when the replay is over */
  tick(real, camera, look, fov) {
    this.now += real * this.s.v; if (this.now > this.s.b && !this.next()) { this.stop(); return false; }
    const { i, j, k } = this.at(this.now), m = this.match, B = this.ball, b = m.ball.mesh; m.cast.forEach((p, n) => this.read(p, this.data[n], i * S, j * S, k)); b.position.fromArray(B, i * 10).lerp(T.fromArray(B, j * 10), k); b.quaternion.fromArray(B, i * 10 + 6).slerp(qb.fromArray(B, j * 10 + 6), k);
    if (!this.hit && Math.abs(b.position.x) > F.hx + F.goalD - .35) { this.hit = true; m.ev.nets[this.sx < 0 ? 0 : 1].push(b.position, T.fromArray(B, i * 10 + 3).multiplyScalar(.8)); m.sound.net(); }
    const x = b.position, e = this.cut ? 1 : 1 - Math.exp(-7 * real); T.set(x.x, Math.max(.7, x.y * .8), x.z); look.lerp(T, e);
    if (this.s.cam === 'side') { camera.position.set(this.sx * (F.hx - 17), 2, this.side * 21); const d = camera.position.distanceTo(look); fov(clamp(2 * Math.atan(3.1 / d) * 57.3, 12, 40)); }
    else { camera.position.set(this.sx * (F.hx + F.goalD - .22), 1.5, clamp(x.z * .3, -2, 2) - this.side * 1.4); if (look.x * this.sx > F.hx + .6) look.x = this.sx * (F.hx + .6); fov(58); } camera.lookAt(look); this.cut = false; return true;
  }
  stop() { this.on = false; this.match.cast.forEach((p, k) => this.read(p, this.data[k], N * S, N * S, 0)); this.match.ball.mesh.position.copy(this.match.ball.pos); this.goalT = null; }
}
