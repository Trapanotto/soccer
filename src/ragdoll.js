// Position-based ragdoll: 15 particles, distance constraints, soft joint limits, ground friction.
import * as THREE from 'three';
import { solve, bind } from './rig.js';
import { F, clamp } from './util.js';
const J = ['Pelvis', 'Neck', 'Head', 'L_UpperArm', 'L_Forearm', 'L_Hand', 'R_UpperArm', 'R_Forearm', 'R_Hand', 'L_Thigh', 'L_Calf', 'L_Foot', 'R_Thigh', 'R_Calf', 'R_Foot'].map(n => 'Bip01_' + n);
const RAD = [.12, .1, .11, .09, .045, .04, .09, .045, .04, .11, .06, .055, .11, .06, .055], MASS = [3, 3, 1.2, 1.5, .8, .5, 1.5, .8, .5, 2, 1.2, .7, 2, 1.2, .7];
const LINK = [[0, 1], [1, 2], [1, 3], [1, 6], [3, 6], [2, 3, .7], [2, 6, .7], [3, 4], [4, 5], [6, 7], [7, 8], [0, 9], [0, 12], [9, 12], [9, 1, .8], [12, 1, .8], [3, 9, .55], [6, 12, .55], [3, 12, .55], [6, 9, .55], [9, 10], [10, 11], [12, 13], [13, 14]];
const V = () => new THREE.Vector3(), a = V(), b = V(), c = V(), fP = V(), fC = V(), up = V(), rt = V(), m4 = new THREE.Matrix4();
// other bodies: which particles (or midpoints between two) can touch them, with their thickness
const TOUCH = [[0, 0, .13], [1, 1, .13], [2, 2, .11], [0, 1, .14], [9, 10, .085], [10, 10, .065], [10, 11, .06], [11, 11, .055], [12, 13, .085], [13, 13, .065], [13, 14, .06], [14, 14, .055], [4, 4, .045], [7, 7, .045]], n3 = V(), c3 = V();
const IW = MASS.map(m => 1 / m), H = 1 / 120; // fixed step: joint corrections are per step, so a shorter step (slow motion) would turn them into kicks
export class Ragdoll {
  constructor() {
    this.p = J.map(V); this.o = J.map(V); this.v = J.map(V); this.q = J.map(V); this.r = J.map(V); this.acc = 0; /* q: one step back, r: drawn pose in between */ this.s = { root: V(), pel: new THREE.Quaternion(), chest: new THREE.Quaternion(), head: new THREE.Quaternion(), L_ua: V(), L_fa: V(), R_ua: V(), R_fa: V(), L_th: V(), L_ca: V(), R_th: V(), R_ca: V(), L_ft: .5, R_ft: .5 };
    this.link = null; this.obs = []; this.con = []; this.hits = 0; this.onHit = null; this.tone = 0;
  }
  start(bones, vel) {
    this.link ??= LINK.map(([i, j, k = 1]) => [i, j, bind.p[J[i]].distanceTo(bind.p[J[j]]) / 100, k]);
    J.forEach((n, i) => { bones[n].getWorldPosition(this.p[i]); this.v[i].copy(vel); this.q[i].copy(this.p[i]); this.r[i].copy(this.p[i]); }); this.acc = 0; this.obs.length = 0; this.t = 0; this.still = 0; this.tone = 1; this.guard = 0; this.rest = .14 + Math.random() * .24; this.knee = [.04 + Math.random() * .1, .04 + Math.random() * .1];
  }
  impulse(i, v, k = 1) { this.v[i].addScaledVector(v, k); }
  frames(p = this.p) { // orientation of pelvis and chest
    const f = (l, r, u0, u1, out, q) => { up.copy(p[u1]).sub(p[u0]).normalize(); rt.copy(p[l]).sub(p[r]).normalize(); out.crossVectors(rt, up).normalize(); rt.crossVectors(up, out); if (q) q.setFromRotationMatrix(m4.makeBasis(rt, up, out)); };
    f(9, 12, 0, 1, fP, this.s.pel); f(3, 6, 0, 1, fC, this.s.chest);
  }
  /** bodies in the way (capsules a-b with radius r, moving with vel): they push this one aside, but never kick it */
  touch(h) {
    const p = this.p, o = this.o, K = Math.min(1, this.t / .18); this.con.length = 0;
    for (const s of this.obs) for (const [i, j, r] of TOUCH) {
      c3.copy(p[i]).add(p[j]).multiplyScalar(.5); a.copy(s.b).sub(s.a); const L = a.lengthSq(), k = L > 1e-6 ? clamp(n3.copy(c3).sub(s.a).dot(a) / L, 0, 1) : 0; n3.copy(c3).sub(s.a).addScaledVector(a, -k); if (n3.y < 0) n3.y = 0; // whoever lies below cannot give way
      const d = n3.length(), R = r + s.r; if (d >= R) continue; if (d < .01) n3.set(0, 1, 0); else n3.divideScalar(d); const m = Math.min((R - d) * .3, .022) * K, w = i === j ? 1 : .8;
      for (const q of i === j ? [i] : [i, j]) { p[q].addScaledVector(n3, m * w); o[q].addScaledVector(n3, m * w); this.con.push(q, n3.x, n3.y, n3.z, s.vel); }
    }
  }
  step(dt) {
    this.tone = this.dead ? Math.max(0, this.tone - dt * 1.6) : this.t > 2.4 ? Math.max(.25, this.tone - dt) : 1;
    this.t += dt; this.acc = Math.min(this.acc + dt, .1); while (this.acc >= H) { this.acc -= H; for (let i = 0; i < 15; i++) this.q[i].copy(this.p[i]); this.sub(H); } for (let i = 0; i < 15; i++) this.r[i].lerpVectors(this.q[i], this.p[i], this.acc / H);
  }
  sub(h) {
    if (h <= 0) return; const p = this.p, o = this.o, v = this.v; let e = 0;
    for (let i = 0; i < 15; i++) { o[i].copy(p[i]); v[i].y -= 9.81 * h; v[i].multiplyScalar(Math.exp(-.25 * h)); p[i].addScaledVector(v[i], h); }
    let top = 0; for (let i = 0; i < 15; i++) top = Math.max(top, v[i].length()); top = Math.min(16, p[1].y < .42 && p[0].y < .34 ? top * .88 : top); // joints and limits may bend a body, they never drive it: no limb gets faster than the fastest one was before solving
    // reflexes: the arms reach for the ground while falling, then guard the wound
    if (this.tone > 0) { const k = this.tone * Math.min(1, h * 9); const low = p[1].y < .42; for (const [i, sg] of [[5, 1], [8, -1]]) { c.copy(p[3]).sub(p[6]).normalize(); if (!low) { a.copy(v[1]).setY(0); if (a.lengthSq() > 1) a.normalize(); a.multiplyScalar(.3).addScaledVector(c, sg * .26).add(p[1]); a.y = Math.max(.05, p[1].y - .42); } else if (fC.y < -.2) { // face down: elbows out to the side, hands beside the head
        const el = i - 1, sh = i - 2; a.copy(p[sh]).addScaledVector(c, sg * .2); a.y = .06; p[el].lerp(a, k * .5); a.copy(p[2]).addScaledVector(c, sg * .2); a.y = .05; } else if (this.guard) { const g = this.guard, w = IW[i] / (IW[i] + IW[g]); a.copy(p[g]).addScaledVector(c, sg * .07); a.y += .06; a.sub(p[i]).multiplyScalar(k * .35); p[i].addScaledVector(a, w); p[g].addScaledVector(a, w - 1); continue; } /* hand and wound pull each other, otherwise the grip lifts the whole body off the turf */ else continue; p[i].lerp(a, k * (low ? .35 : 1)); } if (low && this.guard > 9 && this.rest) p[this.guard - 1].y += (this.rest - p[this.guard - 1].y) * k * .4; }
    for (let it = 0; it < 9; it++) {
      for (const [i, j, r, k] of this.link) { a.copy(p[j]).sub(p[i]); const d = a.length() || 1e-5, w = IW[i] + IW[j]; a.multiplyScalar((d - r) / d / w * k); p[i].addScaledVector(a, IW[i]); p[j].addScaledVector(a, -IW[j]); }
      if (it % 3 === 0) this.limits();
      for (let i = 0; i < 15; i++) { if (p[i].y < RAD[i]) p[i].y = RAD[i]; if (p[i].y < 1.05) { p[i].x = clamp(p[i].x, -F.bx + RAD[i], F.bx - RAD[i]); p[i].z = clamp(p[i].z, -F.bz + RAD[i], F.bz - RAD[i]); } else { p[i].x = clamp(p[i].x, -F.bx - .3, F.bx + .3); p[i].z = clamp(p[i].z, -F.bz - .3, F.bz + .3); } }
    }
    if (this.obs.length) this.touch(h);
    for (let i = 0; i < 15; i++) {
      const vy = v[i].y; v[i].copy(p[i]).sub(o[i]).divideScalar(h); const s = v[i].length(); if (s > top) v[i].multiplyScalar(top / s);
      if (p[i].y <= RAD[i] + .003) { if (vy < -2.5 && (i === 1 || i === 2 || i === 0)) this.onHit?.(i, -vy); const f = Math.exp(-(i === 2 ? 5 : 6.5) * h); v[i].x *= f; v[i].z *= f; const sp = Math.hypot(v[i].x, v[i].z), dec = 3.4 * h; if (sp > 0) { const k = Math.max(0, sp - dec) / sp; v[i].x *= k; v[i].z *= k; } if (v[i].y > 0) v[i].y *= .5; }
      e += v[i].lengthSq();
    }
    for (let i = 0, C = this.con; i < C.length; i += 5) { const u = v[C[i]], w = C[i + 4], x = C[i + 1], y = C[i + 2], z = C[i + 3], n = (u.x - w.x) * x + (u.y - w.y) * y + (u.z - w.z) * z; if (n < 0) { const k = -n * .45; u.x += x * k; u.y += y * k; u.z += z * k; } } if (!this.obs.length) this.con.length = 0;
    this.still = e < .5 ? this.still + h : 0;
  }
  limits() {
    const p = this.p; this.frames();
    const bend = (i, j, k, axis, sgn, min) => { // joint j must stay on one side of the line i-k
      a.copy(p[i]).add(p[k]).multiplyScalar(.5); b.copy(p[j]).sub(a); const d = b.dot(axis) * sgn; if (d < min) { const m = (min - d) * .45; p[j].addScaledVector(axis, sgn * m); p[i].addScaledVector(axis, -sgn * m * .4); p[k].addScaledVector(axis, -sgn * m * .5); }
      a.copy(p[k]).sub(p[i]); const l = a.length(); if (l < .3) { a.multiplyScalar((.3 - l) / (l || 1) * .5); p[k].add(a); p[i].addScaledVector(a, -.5); }
    };
    const g = this.dead && this.t > .5 ? 0 : clamp(this.t / .22, 0, 1) * (1 - clamp((this.t - .45) / .35, 0, 1)); /* the knees give way, nobody topples like a plank */ bend(9, 10, 11, fP, 1, .012 + this.knee[0] * g); bend(12, 13, 14, fP, 1, .012 + this.knee[1] * g); if (fC.y > -.2 || p[1].y > .42) { bend(3, 4, 5, fC, -1, 0); bend(6, 7, 8, fC, -1, 0); }
    for (const [h, k] of [[9, 10], [12, 13]]) { a.copy(p[k]).sub(p[h]); let d = a.dot(fP); if (d < -.16) p[k].addScaledVector(fP, (-.16 - d) * .5); up.copy(p[1]).sub(p[0]).normalize(); d = a.dot(up); if (d > .12) p[k].addScaledVector(up, (.12 - d) * .5); }
    a.copy(p[10]).sub(p[13]); let l = a.length(); if (l < .17) { a.multiplyScalar((.17 - l) / (l || 1) * .5); p[10].add(a); p[13].sub(a); } else if (l > .72) { a.multiplyScalar((.72 - l) / l * .3); p[10].add(a); p[13].sub(a); }
    for (const i of [2, 5, 8, 4, 7]) { a.copy(p[i]).sub(p[i === 2 ? 0 : 1]); l = a.length(); const m = i === 2 ? .66 : .2; if (l < m) p[i].addScaledVector(a, (m - l) / (l || 1) * .5); }
    for (const [i, m] of [[4, .15], [7, .15], [5, .13], [8, .13]]) { // forearms stay outside the torso
      up.copy(p[1]).sub(p[0]); const T = Math.max(0, Math.min(1, a.copy(p[i]).sub(p[0]).dot(up) / up.lengthSq())); a.sub(up.multiplyScalar(T)); l = a.length(); if (l < m) p[i].addScaledVector(a, (m - l) / (l || 1) * .6); }
    // hips and chest may twist only so far
    if (fP.dot(fC) < .35) { a.copy(fP).multiplyScalar(.02); p[3].add(a); p[6].add(a); p[9].sub(a); p[12].sub(a); }
  }
  /** local bone transforms with the group at (pelvis.x, 0, pelvis.z) and yaw */
  pose(yaw) {
    const p = this.r, s = this.s; this.frames(p); const q = new THREE.Quaternion().setFromAxisAngle(a.set(0, 1, 0), -yaw);
    const d = (i, j, out) => out.copy(p[j]).sub(p[i]).normalize().applyQuaternion(q);
    d(1, 2, c); up.set(0, 1, 0).applyQuaternion(s.chest).applyQuaternion(q); s.pel.premultiply(q); s.chest.premultiply(q); s.head.setFromUnitVectors(up, c).multiply(s.chest);
    s.root.set(0, p[0].y * 100, 0); d(3, 4, s.L_ua); d(4, 5, s.L_fa); d(6, 7, s.R_ua); d(7, 8, s.R_fa); d(9, 10, s.L_th); d(10, 11, s.L_ca); d(12, 13, s.R_th); d(13, 14, s.R_ca); return solve(s);
  }
  get faceUp() { this.frames(); return fC.y > 0; }
  get headDir() { return Math.atan2(this.p[1].x - this.p[0].x, this.p[1].z - this.p[0].z); }
}
