// Stoffpuppe: 15 Punkte, Abstandsbedingungen, weiche Gelenkgrenzen, Bodenreibung. Verhalten wie Version 1.
import { V3, Quat, F, clamp, rand } from '../core/math.js';
import { B, bindDistance, makeState, solve } from './rig.js';

// Punkte: 0 Becken, 1 Hals, 2 Kopf, 3-5 linker Arm, 6-8 rechter Arm, 9-11 linkes Bein, 12-14 rechtes Bein
const JOINTS = [B.Pelvis, B.Neck, B.Head, B.L_UpperArm, B.L_Forearm, B.L_Hand, B.R_UpperArm, B.R_Forearm, B.R_Hand, B.L_Thigh, B.L_Calf, B.L_Foot, B.R_Thigh, B.R_Calf, B.R_Foot];
const N = JOINTS.length, STEP = 1 / 120;               // fester Schritt: Gelenkkorrekturen gelten je Schritt, kürzere würden zu Tritten
const RADIUS = [.12, .1, .11, .09, .045, .04, .09, .045, .04, .11, .06, .055, .11, .06, .055];
const INV_MASS = [3, 3, 1.2, 1.5, .8, .5, 1.5, .8, .5, 2, 1.2, .7, 2, 1.2, .7].map(m => 1 / m);
const LINKS = [[0, 1], [1, 2], [1, 3], [1, 6], [3, 6], [2, 3, .7], [2, 6, .7], [3, 4], [4, 5], [6, 7], [7, 8], [0, 9], [0, 12], [9, 12], [9, 1, .8], [12, 1, .8],
  [3, 9, .55], [6, 12, .55], [3, 12, .55], [6, 9, .55], [9, 10], [10, 11], [12, 13], [13, 14]];
// womit andere Körper berührt werden: Punkt oder Mitte zweier Punkte, mit Dicke
const TOUCH = [[0, 0, .13], [1, 1, .13], [2, 2, .11], [0, 1, .14], [9, 10, .085], [10, 10, .065], [10, 11, .06], [11, 11, .055], [12, 13, .085], [13, 13, .065], [13, 14, .06], [14, 14, .055], [4, 4, .045], [7, 7, .045]];
const MIN_HEAD = .66, MIN_ARM = .2, OUTSIDE = [[4, .15], [7, .15], [5, .13], [8, .13]], MAX_CONTACTS = 256;

const a = new V3(), b = new V3(), c = new V3(), up = new V3(), right = new V3(), pelvisFwd = new V3(), chestFwd = new V3(), hitN = new V3(), hitP = new V3(), Y = new V3(0, 1, 0), back = new Quat();
const points = () => JOINTS.map(() => new V3());

/** Blickrichtung (und Drehung) eines Rumpfteils aus zwei seitlichen Punkten und der Wirbelsäule */
function trunkFrame(p, left, rightPoint, out, quat) {
  up.copy(p[1]).sub(p[0]).normalize(); right.copy(p[left]).sub(p[rightPoint]).normalize();
  out.crossVectors(right, up).normalize(); right.crossVectors(up, out);
  if (quat) quat.setFromBasis(right, up, out);
}
function limbDir(p, i, j, turn, out) { out.copy(p[j]).sub(p[i]).normalize().applyQuaternion(turn); }

export class Ragdoll {
  constructor() {
    this.p = points(); this.v = points();              // Ort und Geschwindigkeit
    this.o = points(); this.q = points();              // Ort zu Schrittbeginn, Ort einen Schritt zuvor
    this.r = points();                                 // gezeichneter Zwischenstand
    this.s = makeState(); this.acc = 0; this.t = 0; this.still = 0; this.tone = 0; this.guard = 0; this.rest = 0; this.dead = false; this.knee = [0, 0];
    this.obs = []; this.onHit = null; this.length = null;
    this.contacts = 0; this.conPoint = new Uint8Array(MAX_CONTACTS); this.conN = new Float32Array(MAX_CONTACTS * 3); this.conVel = new Array(MAX_CONTACTS).fill(null);
  }
  /** Start aus der aktuellen Pose einer Figur */
  start(player, vel) {
    this.length ??= LINKS.map(([i, j]) => bindDistance(JOINTS[i], JOINTS[j]) / 100);
    for (let i = 0; i < N; i++) { player.jointPos(JOINTS[i], this.p[i]); this.v[i].copy(vel); this.q[i].copy(this.p[i]); this.r[i].copy(this.p[i]); }
    this.acc = 0; this.obs.length = 0; this.contacts = 0; this.t = 0; this.still = 0; this.tone = 1; this.guard = 0;
    this.rest = .14 + rand() * .24; this.knee[0] = .04 + rand() * .1; this.knee[1] = .04 + rand() * .1;
  }
  impulse(i, v, k = 1) { this.v[i].addScaledVector(v, k); }

  step(dt) {
    this.tone = this.dead ? Math.max(0, this.tone - dt * 1.6) : this.t > 2.4 ? Math.max(.25, this.tone - dt) : 1;
    this.t += dt; this.acc = Math.min(this.acc + dt, .1);
    while (this.acc >= STEP) { this.acc -= STEP; for (let i = 0; i < N; i++) this.q[i].copy(this.p[i]); this.sub(STEP); }
    for (let i = 0; i < N; i++) this.r[i].lerpVectors(this.q[i], this.p[i], this.acc / STEP);
  }
  sub(h) {
    const { p, o, v } = this, drag = Math.exp(-.25 * h); let top = 0;
    for (let i = 0; i < N; i++) { o[i].copy(p[i]); v[i].y -= 9.81 * h; v[i].multiplyScalar(drag); p[i].addScaledVector(v[i], h); top = Math.max(top, v[i].length()); }
    // Gelenke dürfen einen Körper beugen, nie antreiben: kein Glied wird schneller als das schnellste vor dem Lösen
    top = Math.min(16, p[1].y < .42 && p[0].y < .34 ? top * .88 : top);
    if (this.tone > 0) this.reflexes(h);
    for (let it = 0; it < 9; it++) { this.solveLinks(); if (it % 3 === 0) this.limits(); this.bounds(); }
    if (this.obs.length) this.touch(); else this.contacts = 0;
    this.velocities(h, top);
  }
  /** beim Fallen greifen die Arme nach dem Boden, danach schützen sie die Wunde */
  reflexes(h) {
    const { p, v } = this, k = this.tone * Math.min(1, h * 9), low = p[1].y < .42; trunkFrame(p, 3, 6, chestFwd, null);
    for (let side = 0; side < 2; side++) {
      const hand = side ? 8 : 5, sg = side ? -1 : 1; c.copy(p[3]).sub(p[6]).normalize();
      if (!low) {
        a.copy(v[1]).setY(0); if (a.lengthSq() > 1) a.normalize();
        a.multiplyScalar(.3).addScaledVector(c, sg * .26).add(p[1]); a.y = Math.max(.05, p[1].y - .42);
      } else if (chestFwd.y < -.2) { // Gesicht nach unten: Ellbogen zur Seite, Hände neben den Kopf
        a.copy(p[hand - 2]).addScaledVector(c, sg * .2); a.y = .06; p[hand - 1].lerp(a, k * .5);
        a.copy(p[2]).addScaledVector(c, sg * .2); a.y = .05;
      } else if (this.guard) { // Hand und Wunde ziehen einander an, sonst hebt der Griff den ganzen Körper vom Rasen
        const g = this.guard, w = INV_MASS[hand] / (INV_MASS[hand] + INV_MASS[g]);
        a.copy(p[g]).addScaledVector(c, sg * .07); a.y += .06; a.sub(p[hand]).multiplyScalar(k * .35);
        p[hand].addScaledVector(a, w); p[g].addScaledVector(a, w - 1); continue;
      } else continue;
      p[hand].lerp(a, k * (low ? .35 : 1));
    }
    if (low && this.guard > 9 && this.rest) p[this.guard - 1].y += (this.rest - p[this.guard - 1].y) * k * .4;
  }
  solveLinks() {
    const p = this.p;
    for (let l = 0; l < LINKS.length; l++) {
      const L = LINKS[l], i = L[0], j = L[1], P = p[i], Q = p[j], x = Q.x - P.x, y = Q.y - P.y, z = Q.z - P.z, d = Math.sqrt(x * x + y * y + z * z) || 1e-5;
      const wi = INV_MASS[i], wj = INV_MASS[j], m = (d - this.length[l]) / d / (wi + wj) * (L.length > 2 ? L[2] : 1);
      P.x += x * m * wi; P.y += y * m * wi; P.z += z * m * wi; Q.x -= x * m * wj; Q.y -= y * m * wj; Q.z -= z * m * wj;
    }
  }
  /** Rasen und Bande */
  bounds() {
    const p = this.p;
    for (let i = 0; i < N; i++) {
      const P = p[i], r = RADIUS[i], over = P.y >= 1.05, X = over ? F.bx + .3 : F.bx - r, Z = over ? F.bz + .3 : F.bz - r;
      if (P.y < r) P.y = r; P.x = clamp(P.x, -X, X); P.z = clamp(P.z, -Z, Z);
    }
  }
  /** Körper im Weg (Kapseln a-b mit Radius r und Geschwindigkeit vel) schieben beiseite, treten aber nie */
  touch() {
    const { p, o } = this, K = Math.min(1, this.t / .18); this.contacts = 0;
    for (let s = 0; s < this.obs.length; s++) for (let t = 0; t < TOUCH.length; t++) {
      const cap = this.obs[s], i = TOUCH[t][0], j = TOUCH[t][1], n = hitN;
      hitP.copy(p[i]).add(p[j]).multiplyScalar(.5); a.copy(cap.b).sub(cap.a); const L = a.lengthSq();
      const k = L > 1e-6 ? clamp(n.copy(hitP).sub(cap.a).dot(a) / L, 0, 1) : 0; n.copy(hitP).sub(cap.a).addScaledVector(a, -k);
      if (n.y < 0) n.y = 0;                            // wer unten liegt, kann nicht ausweichen
      const d = n.length(), R = TOUCH[t][2] + cap.r; if (d >= R) continue;
      if (d < .01) n.set(0, 1, 0); else n.divideScalar(d);
      const m = Math.min((R - d) * .3, .022) * K * (i === j ? 1 : .8);
      this.push(i, n, m, cap.vel, p, o); if (i !== j) this.push(j, n, m, cap.vel, p, o);
    }
  }
  push(i, n, m, vel, p, o) {
    p[i].addScaledVector(n, m); o[i].addScaledVector(n, m); if (this.contacts >= MAX_CONTACTS) return;
    const k = this.contacts++; this.conPoint[k] = i; this.conVel[k] = vel; this.conN[k * 3] = n.x; this.conN[k * 3 + 1] = n.y; this.conN[k * 3 + 2] = n.z;
  }
  velocities(h, top) {
    const { p, o, v } = this; let energy = 0;
    for (let i = 0; i < N; i++) {
      const V = v[i], vy = V.y; V.copy(p[i]).sub(o[i]).divideScalar(h); const s = V.length(); if (s > top) V.multiplyScalar(top / s);
      if (p[i].y <= RADIUS[i] + .003) {
        if (vy < -2.5 && i < 3) this.onHit?.(i, -vy);
        const f = Math.exp(-(i === 2 ? 5 : 6.5) * h); V.x *= f; V.z *= f;
        const sp = Math.hypot(V.x, V.z); if (sp > 0) { const k = Math.max(0, sp - 3.4 * h) / sp; V.x *= k; V.z *= k; }
        if (V.y > 0) V.y *= .5;
      }
      energy += V.lengthSq();
    }
    for (let k = 0; k < this.contacts; k++) {
      const u = v[this.conPoint[k]], w = this.conVel[k], x = this.conN[k * 3], y = this.conN[k * 3 + 1], z = this.conN[k * 3 + 2], n = (u.x - w.x) * x + (u.y - w.y) * y + (u.z - w.z) * z;
      if (n < 0) { const m = -n * .45; u.x += x * m; u.y += y * m; u.z += z * m; }
    }
    this.still = energy < .5 ? this.still + h : 0;
  }

  // ---------- Gelenkgrenzen ----------
  /** Gelenk j bleibt auf einer Seite der Linie i-k */
  bend(i, j, k, axis, sign, min) {
    const p = this.p; a.copy(p[i]).add(p[k]).multiplyScalar(.5); b.copy(p[j]).sub(a); const d = b.dot(axis) * sign;
    if (d < min) { const m = (min - d) * .45; p[j].addScaledVector(axis, sign * m); p[i].addScaledVector(axis, -sign * m * .4); p[k].addScaledVector(axis, -sign * m * .5); }
    a.copy(p[k]).sub(p[i]); const l = a.length(); if (l < .3) { a.multiplyScalar((.3 - l) / (l || 1) * .5); p[k].add(a); p[i].addScaledVector(a, -.5); }
  }
  hip(h, k) {
    const p = this.p; a.copy(p[k]).sub(p[h]); let d = a.dot(pelvisFwd); if (d < -.16) p[k].addScaledVector(pelvisFwd, (-.16 - d) * .5);
    up.copy(p[1]).sub(p[0]).normalize(); d = a.dot(up); if (d > .12) p[k].addScaledVector(up, (.12 - d) * .5);
  }
  keepAway(i, from, min) { const p = this.p; a.copy(p[i]).sub(p[from]); const l = a.length(); if (l < min) p[i].addScaledVector(a, (min - l) / (l || 1) * .5); }
  limits() {
    const p = this.p; trunkFrame(p, 9, 12, pelvisFwd, null); trunkFrame(p, 3, 6, chestFwd, null);
    // die Knie geben nach, niemand kippt um wie ein Brett
    const g = this.dead && this.t > .5 ? 0 : clamp(this.t / .22, 0, 1) * (1 - clamp((this.t - .45) / .35, 0, 1));
    this.bend(9, 10, 11, pelvisFwd, 1, .012 + this.knee[0] * g); this.bend(12, 13, 14, pelvisFwd, 1, .012 + this.knee[1] * g);
    if (chestFwd.y > -.2 || p[1].y > .42) { this.bend(3, 4, 5, chestFwd, -1, 0); this.bend(6, 7, 8, chestFwd, -1, 0); }
    this.hip(9, 10); this.hip(12, 13);
    a.copy(p[10]).sub(p[13]); const l = a.length();   // Knie weder ineinander noch im Spagat
    if (l < .17) { a.multiplyScalar((.17 - l) / (l || 1) * .5); p[10].add(a); p[13].sub(a); } else if (l > .72) { a.multiplyScalar((.72 - l) / l * .3); p[10].add(a); p[13].sub(a); }
    this.keepAway(2, 0, MIN_HEAD); this.keepAway(5, 1, MIN_ARM); this.keepAway(8, 1, MIN_ARM); this.keepAway(4, 1, MIN_ARM); this.keepAway(7, 1, MIN_ARM);
    for (let n = 0; n < OUTSIDE.length; n++) {         // Unterarme bleiben außerhalb des Rumpfs
      const i = OUTSIDE[n][0], m = OUTSIDE[n][1]; up.copy(p[1]).sub(p[0]); a.copy(p[i]).sub(p[0]);
      const t = clamp(a.dot(up) / up.lengthSq(), 0, 1); a.addScaledVector(up, -t); const d = a.length(); if (d < m) p[i].addScaledVector(a, (m - d) / (d || 1) * .6);
    }
    if (pelvisFwd.dot(chestFwd) < .35) { a.copy(pelvisFwd).multiplyScalar(.02); p[3].add(a); p[6].add(a); p[9].sub(a); p[12].sub(a); } // Hüfte und Brust verdrehen sich nur begrenzt
  }

  // ---------- Ausgabe ----------
  /** lokale Pose für eine Figur, die bei (Becken.x, 0, Becken.z) steht und nach yaw blickt */
  pose(yaw, out) {
    const p = this.r, s = this.s; trunkFrame(p, 9, 12, pelvisFwd, s.pel); trunkFrame(p, 3, 6, chestFwd, s.chest); back.setFromAxisAngle(Y, -yaw);
    s.pel.premultiply(back); s.chest.premultiply(back); limbDir(p, 1, 2, back, c); up.copy(Y).applyQuaternion(s.chest); s.head.setFromUnitVectors(up, c).multiply(s.chest);
    s.root.set(0, p[0].y * 100, 0);
    limbDir(p, 3, 4, back, s.L_ua); limbDir(p, 4, 5, back, s.L_fa); limbDir(p, 6, 7, back, s.R_ua); limbDir(p, 7, 8, back, s.R_fa);
    limbDir(p, 9, 10, back, s.L_th); limbDir(p, 10, 11, back, s.L_ca); limbDir(p, 12, 13, back, s.R_th); limbDir(p, 13, 14, back, s.R_ca);
    solve(s, out);
  }
  get faceUp() { trunkFrame(this.p, 3, 6, chestFwd, null); return chestFwd.y > 0; }
  get headDir() { return Math.atan2(this.p[1].x - this.p[0].x, this.p[1].z - this.p[0].z); }
}
