import * as THREE from 'three';
import { A } from './assets.js';
import { ORDER, POS_BONES, applyFace } from './rig.js';
import { Ragdoll } from './ragdoll.js';
import { WX } from './weather.js';
import { F, clamp, damp, angDiff, lerp, smooth, rnd } from './util.js';
const LOCO = ['idle', 'walk', 'jog', 'run', 'sprint'], NAT = [0, 1.4, 2.4, 3.06, 5.83], POFF = { walk: 0, jog: -.503, run: .017, sprint: -.51, limpRun: .034 }; // clips start on different feet
const q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), v = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
const nv = () => new THREE.Vector3(), nq = () => new THREE.Quaternion(), H = nv(), K = nv(), An = nv(), Tg = nv(), U = nv(), W1 = nv(), W2 = nv(), N = nv(), qa = nq(), qb = nq(), qf = nq(), qp = nq(), r1 = nq(), r2 = nq();
export const ACT = { kick: .6, pass: .42, slide: 1.28, elbow: .58, headbutt: .55, flykick: 1, header: .8, diveL: 1.7, diveR: 1.7, getupBack: 1.65, getupFront: 1.65, stagger: .75, cheer: 6, cheer2: 4.2, cheerKnee: 3, cheerFist: 1.5, cheerUp: 1.7, sad: 3.8, bent: 3.5, roll: .95, shove: .62, card: 1.8, blow: 1.1 };

export class Player {
  constructor(info, team, scene, av) {
    Object.assign(this, info); this.team = team; this.av = av; this.root = av.root; this.root.rotation.order = 'YXZ'; scene.add(this.root);
    this.b = {}; this.root.traverse(o => { if (o.isBone) this.b[o.name] = o; });
    this.mixer = new THREE.AnimationMixer(this.root); this.ac = {};
    for (const k in A.clips) { if (k.startsWith('fan') || k === 'sit' || k === 'crouch') continue; const a = this.mixer.clipAction(A.clips[k]); a.play(); a.enabled = true; a.setEffectiveWeight(0); a.paused = true; this.ac[k] = a; }
    this.pos = this.root.position; this.vel = new THREE.Vector3(); this.want = new THREE.Vector3(); this.rag = new Ragdoll(); this.saved = {}; for (const n of ORDER) this.saved[n] = { q: new THREE.Quaternion(), p: new THREE.Vector3() };
    this.clean = {}; for (const n of ORDER) this.clean[n] = { q: this.b[n].quaternion.clone(), p: this.b[n].position.clone() };
    this.face3 = { blink: 0, pain: 0, effort: 0, shout: 0 }; this.nextBlink = rnd(4); this.lock = [0, 1].map(() => ({ on: 0, st: 0, yaw: 0, fy: 0, p: new THREE.Vector3(), f: new THREE.Vector3() }));
    this.phase = Math.random(); this.idleT = rnd(10); this.w = [1, 0, 0, 0, 0]; this.lookAt = null; this.fullReset();
  }
  fullReset() { this.health = 100; this.legs = 0; this.bleed = 0; this.out = false; this.gone = false; this.root.visible = true; this.stam = 1; this.reset(); }
  reset() { this.act = null; this.state = 'play'; this.vel.set(0, 0, 0); this.want.set(0, 0, 0); this.blend = 0; this.actW = 0; this.lean = 0; this.pitch = 0; this.grudge = null; this.grudgeT = 0; this.queued = null; this.ge = null; this.lookT = 0; this.cool = 0; this.hold = 0; this.think = Math.random() * .3; this.run = null; this.charge = 0; this.root.rotation.set(0, this.yaw || 0, 0); }
  get free() { return this.state === 'play' && !this.act; }
  get up() { return this.state === 'play' && !this.gone && !this.leave; } // leave: sent off, on his way out
  get fwd() { return v.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)); }
  do(name, data = {}) { this.save(); this.blend = 1; this.blendRate = name === 'kick' || name === 'pass' ? 12 : 9; this.actW = 1; this.act = { name, t: 0, dur: ACT[name], rate: 1, ...data, done: {} }; }
  maxSpeed(sprint) { const l = 1 - .55 * clamp(this.legs, 0, 1); return (this.fast || 1) * (sprint ? lerp(6.6, 8.4 * this.pace, smooth(0, .35, this.stam)) : 5.1) * l * (.85 + .15 * this.health / 100); }
  fall(vel, time) {
    this.save(); this.rag.start(this.b, vel || this.vel); this.state = 'rag'; this.act = null; this.downT = time; this.blend = 1; this.blendRate = 9; this.root.rotation.x = this.root.rotation.z = 0;
  }
  save() { for (const n of ORDER) { this.saved[n].q.copy(this.b[n].quaternion); this.saved[n].p.copy(this.b[n].position); } }
  getUp() {
    const r = this.rag, back = r.faceUp; this.yaw = back ? r.headDir + Math.PI : r.headDir; this.root.rotation.set(0, this.yaw, 0); this.place(r.pose(this.yaw)); this.save();
    this.state = 'play'; this.vel.set(0, 0, 0); this.do(back ? 'getupBack' : 'getupFront', { rate: 1 - .3 * clamp(this.legs, 0, 1), getup: true }); this.blend = 1; this.blendRate = 3.2; this.actW = 1;
  }
  /** the body as capsules, for whoever falls against it */
  capsules() {
    const n0 = this.act?.name, low = n0 === 'slide' || n0 === 'flykick' ? this.vel : (this.vLow ??= new THREE.Vector3()).copy(this.vel).multiplyScalar(.12); /* a runner's leg stands on the turf, it does not plough */ const C = this.caps ??= Array.from({ length: 6 }, () => ({ a: new THREE.Vector3(), b: new THREE.Vector3(), r: 0, vel: null })), g = this.state === 'play' ? null : this.rag.p, at = (n, i, out) => g ? out.copy(g[i]) : this.bonePos(n, out);
    [['Pelvis', 0, 'Neck', 1, .13], ['Head', 2, 'Head', 2, .1], ['L_Thigh', 9, 'L_Calf', 10, .08], ['L_Calf', 10, 'L_Foot', 11, .06], ['R_Thigh', 12, 'R_Calf', 13, .08], ['R_Calf', 13, 'R_Foot', 14, .06]].forEach(([n, i, m, j, r], k) => { const c = C[k]; at(n, i, c.a); at(m, j, c.b); c.r = r; c.vel = g ? this.rag.v[i] : low; }); return C;
  }
  /** a shove: the upper body gives way and swings back */
  jolt(x, z) { this.jx = clamp((this.jx || 0) + x, -7, 7); this.jz = clamp((this.jz || 0) + z, -7, 7); }
  place(p) { for (const n of ORDER) { this.b[n].quaternion.copy(p.q[n]); if (POS_BONES.has(n)) this.b[n].position.copy(p.p[n]); } }
  move(dt) {
    if (this.gone) return; this.cool -= dt; this.grudgeT -= dt; if (this.grudgeT < 0) this.grudge = null;
    if (this.state === 'rag' || this.state === 'out') return;
    const a = this.act, vl = this.vel;
    if (a) {
      a.t += dt * a.rate; const n = a.name;
      if (n === 'slide') { const k = a.t < .75 ? .75 - .3 * WX.wet : 5 - 1.6 * WX.wet; /* wet turf lets you slide further */ vl.multiplyScalar(Math.exp(-k * dt)); }
      else if (n === 'flykick') { if (a.t > .55) vl.multiplyScalar(Math.exp(-4 * dt)); }
      else if (n === 'cheerKnee') vl.multiplyScalar(Math.exp(-(a.t > .2 ? 1.5 : .2) * dt)); else if (n[0] === 'd') { if (a.t > .6) vl.multiplyScalar(Math.exp(-6 * dt)); }
      else if (a.getup) vl.set(0, 0, 0); else if (n === 'kick' || n === 'pass' || n === 'header') vl.multiplyScalar(Math.exp(-1.6 * dt)); else vl.multiplyScalar(Math.exp(-2.6 * dt));
      if (a.t >= a.dur) { this.act = null; if (a.done.any && this.lookT > 0 && !this.gk) this.ge = { n: ['shrug', 'wave', 'shrug', 'flex'][Math.random() * 4 | 0], t: 0, w: 0 }; }
    } else {
      const acc = (this.want.lengthSq() < .05 ? 22 : this.want.dot(vl) < 0 ? 27 : 15) * (.75 + .25 * this.pace) * (this.ctl ? 1.5 : 1); v.copy(this.want).sub(vl); const l = v.length(), m = acc * dt; if (l > m) v.multiplyScalar(m / l); const px = vl.x, pz = vl.z; vl.add(v);
      const sp = Math.hypot(vl.x, vl.z); let ty = this.yaw; if (sp > .7) ty = Math.atan2(vl.x, vl.z); if (this.face !== undefined && (sp < 2.2 || this.strafe)) ty = this.face; else if (sp < 4.2 && this.want.lengthSq() > 1 && this.want.dot(vl) < 0) ty = Math.atan2(this.want.x, this.want.z); // turns while the feet still brake
      let d = angDiff(this.yaw, ty); if (Math.abs(d) > 2.5) { this.way ||= Math.sign(d); if (Math.sign(d) !== this.way) d += this.way * Math.PI * 2; } else this.way = 0;
      const mx = (sp > 5 ? 9.5 : 11.5) * (this.ctl ? 1.3 : 1) * dt, tr = clamp(d * Math.min(1, dt * (sp > 5 ? 10 : 13)), -mx, mx); this.yaw += tr; this.lead = damp(this.lead || 0, clamp(d * .5, -.75, .75), 14, dt);
      const ax = (vl.x - px) / (dt || 1), az = (vl.z - pz) / (dt || 1), fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), dec = clamp(-(ax * fx + az * fz) / 20 - .25, 0, 1) * smooth(1, 4.5, Math.hypot(px, pz)); this.brake = damp(this.brake || 0, dec, dec > (this.brake || 0) ? 16 : 4.5, dt); this.lean = damp(this.lean, clamp((ax * -fz + az * fx) * .018, -.28, .28), 7, dt); this.pitch = damp(this.pitch, clamp((ax * fx + az * fz) * .012, -.21, .16), 7, dt);
      this.stam = clamp(this.stam + (sp > 6.2 ? -dt * .055 : dt * (sp < 3 ? .09 : .045)), 0, 1);
    }
    if (a) { this.lean = damp(this.lean, 0, 8, dt); this.pitch = damp(this.pitch, 0, 8, dt); }
    this.pos.x = clamp(this.pos.x + vl.x * dt, -F.bx + .45, F.bx - .45); this.pos.z = clamp(this.pos.z + vl.z * dt, -F.bz + .45, F.bz - .45);
    // stay outside the net
    const px = this.pos.x, pz = this.pos.z, ax = Math.abs(px), az = Math.abs(pz), W = F.goalW + .35, sx = Math.sign(px);
    if (az < W && ax > F.hx + .3) { if (this.gk) this.pos.x = sx * (F.hx + .3); else { const front = ax - (F.hx - .1), rear = F.hx + F.goalD + .4 - ax, side = W - az; if (rear > 0) { if (front < rear && front < side) this.pos.x = sx * (F.hx + .3); else if (side < rear) this.pos.z = Math.sign(pz) * W; else this.pos.x = sx * (F.hx + F.goalD + .4); } } }
  }
  anim(dt, ball, near) {
    if (this.gone || dt <= 0) return; const ac = this.ac; if (near) { this.mimic(dt); this.av.sweat.value = damp(this.av.sweat.value, clamp(.2 + (1 - this.stam) * .9 + WX.wet, 0, 1), .3, dt); }
    if (this.state === 'rag' || this.state === 'out') {
      const r = this.rag; if (r.still < 1.2 || this.state === 'rag') r.step(dt); this.pos.set(r.r[0].x, 0, r.r[0].z); this.root.rotation.set(0, this.yaw, 0); this.place(r.pose(this.yaw)); this.mix(dt); return;
    }
    const sp = Math.hypot(this.vel.x, this.vel.z), a = this.act, inj = clamp(this.legs * 1.25, 0, 1); let i = 0; while (i < 3 && sp > NAT[i + 1]) i++; const f = clamp((sp - NAT[i]) / (NAT[i + 1] - NAT[i]), 0, 1);
    for (let k = 0; k < 5; k++) this.w[k] = damp(this.w[k], k === i ? 1 - f : k === i + 1 ? f : 0, 11, dt); const s = this.w.reduce((x, y) => x + y, 0) || 1;
    this.actW = damp(this.actW, a ? 1 : 0, a ? (a.getup ? 60 : 26) : 9, dt); if (this.actW < .004) this.actW = 0;
    let stride = 0, sw = 0; for (let k = 1; k < 5; k++) { stride += this.w[k] * A.clips[LOCO[k]].stride; sw += this.w[k]; }
    stride = sw > .01 ? stride / sw : 1.5; const back = this.vel.x * Math.sin(this.yaw) + this.vel.z * Math.cos(this.yaw) < -.3 ? -1 : 1; this.phase = (this.phase + back * sp / Math.max(stride, 1.2) * dt + 1) % 1; this.idleT += dt * (this.idleV ??= rnd(.82, 1.18));
    for (const k in ac) ac[k].weight = 0;
    const L = 1 - this.actW, cl = A.clips; ac.idle.weight = this.w[0] / s * L * (1 - inj * .6); ac.idle.time = this.idleT % cl.idle.duration; ac.idle2.weight = this.w[0] / s * L * inj * .6; ac.idle2.time = this.idleT % cl.idle2.duration;
    for (let k = 1; k < 5; k++) { ac[LOCO[k]].weight = this.w[k] / s * L * (1 - inj); ac[LOCO[k]].time = (this.phase + POFF[LOCO[k]] + 1) % 1 * cl[LOCO[k]].duration; }
    if (inj > 0) { ac.limpWalk.weight = (this.w[1]) / s * L * inj; ac.limpRun.weight = (this.w[2] + this.w[3] + this.w[4]) / s * L * inj; this.half = this.phase < this.lp ? !this.half : this.half; this.lp = this.phase; ac.limpWalk.time = (this.phase + (this.half ? 1 : 0)) / 2 * cl.limpWalk.duration; ac.limpRun.time = (this.phase + POFF.limpRun) % 1 * cl.limpRun.duration; }
    if (a) { this.lastAct = a.name; this.lastT = Math.min(a.t + (a.off || 0), cl[a.name].duration - .001); } if (this.actW > 0 && this.lastAct) { ac[this.lastAct].weight = this.actW; ac[this.lastAct].time = this.lastT; }
    if (this.gk) { const r = this.rdy = damp(this.rdy || 0, ball && !this.holding && !a && Math.abs(ball.x - this.pos.x) < 34 ? 1 : 0, 6, dt); ac.ready.weight = ac.idle.weight * r; ac.ready.time = 0; ac.idle.weight *= 1 - r; } else if (ball) { // off the ball: alert near play, hands on the hips when it is far away or the lungs burn, everybody in his own rhythm
      const w0 = ac.idle.weight, D = Math.hypot(ball.x - this.pos.x, ball.z - this.pos.z), c = 1 - inj; this.rdy = damp(this.rdy || 0, (this.alert ??= rnd(.6, 1)) * smooth(40, 24, D), 3, dt); this.tired = damp(this.tired || 0, D > 32 && (this.idx * 7 + this.team.id) % 3 < 1 || D > 14 && this.stam < .35 ? 1 : 0, 2.5, dt); const h = this.tired * c, r = this.rdy * (1 - h) * c;
      if (this.brake > .02) { ac.ready.weight = this.brake * 1.1 * L * c; ac.ready.time = 0; } // braking from a sprint: hips drop, feet go wide, the trunk catches up afterwards
      ac.alert.weight = w0 * r; ac.alert.time = this.idleT % cl.alert.duration; ac.hips.weight = w0 * h; ac.hips.time = this.idleT % cl.hips.duration; ac.idle.weight = w0 * (1 - r - h);
    } if (this.ge) { const g = this.ge, D = cl[g.n].duration; g.t += dt; g.w = damp(g.w, a || sp > 5.2 || g.t > D - .3 ? 0 : 1, a ? 14 : 7, dt); if (g.t > D || g.t > .3 && g.w < .02) this.ge = null; else { ac[g.n].weight = g.w * 6; ac[g.n].time = g.t; } } /* what he thinks of the foul he just did: arms only, the legs stay free */
    this.wg = damp(this.wg || 0, this.wing ? 1 : 0, 7, dt); if (this.wg > .02) { ac.wings.weight = this.wg * 6; ac.wings.time = 0; } if (this.holding) { ac.hold.weight = 8; ac.hold.time = 0; }
    // the mixer skips unchanged values, so hand it back the untouched pose first
    for (const n of ORDER) { this.b[n].quaternion.copy(this.clean[n].q); if (POS_BONES.has(n)) this.b[n].position.copy(this.clean[n].p); }
    this.mixer.update(0); for (const n of ORDER) { this.clean[n].q.copy(this.b[n].quaternion); if (POS_BONES.has(n)) this.clean[n].p.copy(this.b[n].position); }
    this.root.rotation.set(this.pitch * L, this.yaw, this.lean * L);
    if (near && L > .5 && ball) { // eyes on the ball
      if (this.lookT > 0) { this.lookT -= dt; if (this.look.pos.distanceToSquared(this.pos) > 30) this.lookT = 0; } const E = this.lookT > 0 ? this.look.pos : ball, dx = E.x - this.pos.x, dz = E.z - this.pos.z, d = clamp(angDiff(this.yaw, Math.atan2(dx, dz)), -1.1, 1.1); this.headYaw = damp(this.headYaw || 0, d * .75, 6, dt); this.headPit = damp(this.headPit || 0, clamp(Math.atan2(1.55 - (E === ball ? ball.y : this.look.h ?? .3), Math.hypot(dx, dz) + .3) - .12, -.4, .75) * .6 * (1 - Math.abs(d) * .35), 5, dt); const h = this.b.Bip01_Head; h.parent.getWorldQuaternion(q); q2.copy(q).invert(); r1.setFromAxisAngle(Y, this.headYaw * L); r2.setFromAxisAngle(U.set(Math.cos(this.yaw + this.headYaw), 0, -Math.sin(this.yaw + this.headYaw)), this.headPit * L); q2.multiply(r2).multiply(r1).multiply(q); h.quaternion.premultiply(q2);
    }
    if (near && Math.abs(this.lead || 0) > .02) for (const [n, k] of [['Spine', .3], ['Spine2', .5]]) { const b = this.b['Bip01_' + n]; b.parent.getWorldQuaternion(q); q2.copy(q).invert(); r1.setFromAxisAngle(Y, this.lead * k * L); q2.multiply(r1).multiply(q); b.quaternion.premultiply(q2); } // the shoulders go first, the hips follow
    if (this.jx || this.jz || this.tx || this.tz) { // spring around the hips
      this.jx += (-(this.tx || 0) * 130 - this.jx * 13) * dt; this.jz += (-(this.tz || 0) * 130 - this.jz * 13) * dt; this.tx = clamp((this.tx || 0) + this.jx * dt, -.45, .45); this.tz = clamp((this.tz || 0) + this.jz * dt, -.45, .45); const m = Math.hypot(this.tx, this.tz); if (m < .002 && Math.hypot(this.jx, this.jz) < .02) this.jx = this.jz = this.tx = this.tz = 0;
      else if (near) for (const [n, k] of [['Spine', .55], ['Spine2', .6], ['Head', -.45]]) { const b = this.b['Bip01_' + n]; if (!b) continue; b.parent.getWorldQuaternion(q); q2.copy(q).invert(); r1.setFromAxisAngle(U.set(this.tz / (m || 1), 0, -this.tx / (m || 1)), m * k); q2.multiply(r1).multiply(q); b.quaternion.premultiply(q2); }
    }
    this.mix(dt); if (near === 2) this.feet(dt, sp, L); else for (const k of this.lock) k.on = 0, k.held = false;
  }
  mix(dt) { if (this.blend <= 0) return; this.blend = Math.max(0, this.blend - dt * this.blendRate); const k = smooth(0, 1, this.blend); for (const n of ORDER) { this.b[n].quaternion.slerp(this.saved[n].q, k); if (POS_BONES.has(n)) this.b[n].position.lerp(this.saved[n].p, k); } }
  mimic(dt) {
    const f = this.face3, dead = this.state === 'out' || this.koed && this.state === 'rag', rag = this.state === 'rag', hurt = rag || this.act?.name === 'stagger' || this.act?.getup, sp = Math.hypot(this.vel.x, this.vel.z), n = this.act?.name || '';
    this.nextBlink -= dt; if (this.nextBlink < -.13) this.nextBlink = rnd(1.8, 5); const bl = this.nextBlink < 0 ? 1 : 0;
    f.blink = damp(f.blink, dead ? 1 : Math.max(bl, hurt ? .78 : 0, this.act && !hurt ? .15 : 0), 26, dt); f.pain = damp(f.pain, dead ? .15 : hurt ? 1 : this.health < 40 ? .3 : 0, 14, dt);
    f.effort = damp(f.effort, hurt || dead ? 0 : n === 'elbow' || n === 'headbutt' || n === 'flykick' || n === 'slide' || n === 'kick' ? 1 : smooth(4.5, 8, sp) * .8, 10, dt); f.shout = damp(f.shout, n.startsWith('cheer') ? 1 : 0, 9, dt); applyFace(this.b, f);
  }
  /** keep planted feet planted (two-bone IK) */
  feet(dt, sp, L) {
    const st = this.act && (this.act.name === 'kick' ? .27 : this.act.name === 'pass' ? .22 : 0), sT = st && this.act.t; // strikes: only the standing foot is pinned
    if (!st && this.act?.name !== 'stagger' && (L < .7 || this.blend > .2)) { for (const k of this.lock) k.on = 0, k.held = false; return; } this.root.updateMatrixWorld(true);
    for (let i = 0; i < 2; i++) {
      const S = i ? 'R_' : 'L_', th = this.b['Bip01_' + S + 'Thigh'], ca = this.b['Bip01_' + S + 'Calf'], ft = this.b['Bip01_' + S + 'Foot'], k = this.lock[i]; H.setFromMatrixPosition(th.matrixWorld); K.setFromMatrixPosition(ca.matrixWorld); An.setFromMatrixPosition(ft.matrixWorld);
      const down = st ? !i && sT > .08 && sT < st : An.y < (sp > 3 ? .15 : .125); if (down && !k.held) { k.held = true; k.p.copy(An); k.yaw = this.yaw; k.st = 0; } if (!down) k.held = false, k.st = 0;
      if (k.held) { const d = Math.hypot(k.p.x - An.x, k.p.z - An.z); const m = st ? .44 : sp < 1.5 ? .2 : .34, tw = Math.abs(angDiff(k.yaw, this.yaw)); if (!st && !k.st && !this.lock[1 - i].st && (d > m * .75 || tw > .55)) { k.st = dt; k.f.copy(k.p); k.fy = k.yaw; } // out of reach: lift it and set it down again
        if (k.st) { k.st += dt / (sp > 2 ? .13 : .2); const e = smooth(0, 1, k.st); k.p.lerpVectors(k.f, An, e); k.p.x += this.vel.x * .05 * e; k.p.z += this.vel.z * .05 * e; k.yaw = k.fy + angDiff(k.fy, this.yaw) * e; if (k.st >= 1) k.st = 0; } else if (d > m) k.p.lerp(An, 1 - m / d); }
      k.on = damp(k.on, k.held ? 1 : 0, k.held ? st ? 32 : 90 : 16, dt); if (k.on < .02) continue; Tg.set(lerp(An.x, k.p.x, k.on), st && !i ? lerp(An.y, .09, k.on) : Math.max(An.y, .085) + (k.st ? Math.sin(Math.min(1, k.st) * Math.PI) * .07 : 0), lerp(An.z, k.p.z, k.on)); const ty = k.held ? clamp(angDiff(this.yaw, k.yaw), -.7, .7) * k.on : 0; if (Tg.distanceToSquared(An) < 4e-6 && Math.abs(ty) < .01) continue;
      const l1 = H.distanceTo(K), l2 = K.distanceTo(An); U.copy(Tg).sub(H); const d = Math.min(U.length(), l1 + l2 - .002); U.normalize(); const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - a * a)); W1.copy(K).sub(H); W2.copy(W1).addScaledVector(U, -W1.dot(U)); if (W2.lengthSq() < 1e-6) continue; W2.normalize();
      N.copy(H).addScaledVector(U, a).addScaledVector(W2, h); th.getWorldQuaternion(qa); ca.getWorldQuaternion(qb); ft.getWorldQuaternion(qf); if (ty) qf.premultiply(r1.setFromAxisAngle(Y, ty)); th.parent.getWorldQuaternion(qp).invert();
      r1.setFromUnitVectors(W1.normalize(), W2.copy(N).sub(H).normalize()); W1.copy(An).sub(K).applyQuaternion(r1).normalize(); W2.copy(H).addScaledVector(U, d).sub(N).normalize(); r2.setFromUnitVectors(W1, W2);
      qa.premultiply(r1); qb.premultiply(r1).premultiply(r2); th.quaternion.copy(qp).multiply(qa); ca.quaternion.copy(qa.invert()).multiply(qb); ft.quaternion.copy(qb.invert()).multiply(qf);
    }
  }
  bonePos(n, out) { return this.b['Bip01_' + n].getWorldPosition(out); }
}
