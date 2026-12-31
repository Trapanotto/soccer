// Eine Figur auf dem Platz: Laufen, Aktionen, Mischung der Clips, Blick, Fuß-IK, Mimik, Fallen und Aufstehen.
import { V3, Quat, F, clamp, damp, angDiff, lerp, smooth, rnd, rand } from '../core/math.js';
import { WX } from '../core/ground.js';
import { rig, B, BODY, POS_BONES, makeFace } from '../anim/rig.js';
import { Pose } from '../anim/skeleton.js';
import { beginBlend, addClip, endBlend } from '../anim/clips.js';
import { Ragdoll } from '../anim/ragdoll.js';

/** Dauer der Aktionen in Sekunden */
export const ACT = {
  kick: .6, pass: .42, slide: 1.28, elbow: .58, headbutt: .55, flykick: 1, header: .8, diveL: 1.7, diveR: 1.7, getupBack: 1.65, getupFront: 1.65, stagger: .75,
  cheer: 6, cheer2: 4.2, cheerKnee: 3, cheerFist: 1.5, cheerUp: 1.7, sad: 3.8, bent: 3.5, roll: .95, shove: .62, card: 1.8, blow: 1.1,
};
/** Zahlen je Figur und Bild für record() und replay() */
export const POSE = 8 + BODY * 4 + POS_BONES.length * 3 + 4;

const LOCO = ['idle', 'walk', 'jog', 'run', 'sprint'], NATURAL = [0, 1.4, 2.4, 3.06, 5.83]; // Clips und ihr natürliches Tempo in m/s
const PHASE = [0, 0, -.503, .017, -.51], PHASE_LIMP = .034;   // die Clips beginnen auf verschiedenen Füßen
const GESTURES = ['shrug', 'wave', 'shrug', 'flex'];
const CAPSULES = [[B.Pelvis, 0, B.Neck, 1, .13], [B.Head, 2, B.Head, 2, .1], [B.L_Thigh, 9, B.L_Calf, 10, .08], [B.L_Calf, 10, B.L_Foot, 11, .06], [B.R_Thigh, 12, B.R_Calf, 13, .08], [B.R_Calf, 13, B.R_Foot, 14, .06]];
const Y = new V3(0, 1, 0), forward = new V3(), t1 = new V3(), axis = new V3(), turn = new Quat(), q1 = new Quat(), q2 = new Quat();
const hip = new V3(), knee = new V3(), ankle = new V3(), target = new V3(), reach = new V3(), w1 = new V3(), w2 = new V3(), newKnee = new V3();
const qThigh = new Quat(), qCalf = new Quat(), qFoot = new Quat(), qParent = new Quat(), bendHip = new Quat(), bendKnee = new Quat();

const isStrike = n => n === 'kick' || n === 'pass';
const isEffort = n => n === 'elbow' || n === 'headbutt' || n === 'flykick' || n === 'slide' || n === 'kick';

export class Player {
  constructor(info, team, av = {}) {
    Object.assign(this, info); this.team = team; this.av = av; av.sweat ??= .2; av.mud ??= [0, 0, 0];
    this.pos = new V3(); this.vel = new V3(); this.want = new V3(); this.scale = [1, 1, 1]; this.visible = true; this.yaw ??= 0;
    this.pose = new Pose(); this.skin = this.pose.skin; this.rag = new Ragdoll();
    this.savedQ = new Float32Array(BODY * 4); this.savedP = new Float32Array(BODY * 3);
    this.face3 = makeFace(); this.nextBlink = rnd(4);
    this.lock = [0, 1].map(() => ({ on: 0, held: false, st: 0, yaw: 0, fy: 0, p: new V3(), f: new V3() }));
    this.caps = CAPSULES.map(c => ({ a: new V3(), b: new V3(), r: c[4], vel: null })); this.dragged = new V3();
    this.phase = rand(); this.lastPhase = 0; this.half = false; this.idleT = rnd(10); this.idleV = rnd(.82, 1.18); this.alert = rnd(.6, 1); this.w = [1, 0, 0, 0, 0];
    this.jx = this.jz = this.tx = this.tz = 0;         // Rempler: Schwung und Auslenkung des Oberkörpers
    this.lead = this.brake = this.rdy = this.tired = this.wg = this.headYaw = this.headPit = 0; this.way = 0; this.lastAct = null; this.lastT = 0; this.blendRate = 9;
    this.settled = false;                              // liegt still, die Hautmatrizen gelten weiter
    this.fullReset(); this.refresh();
  }
  fullReset() { this.health = 100; this.legs = 0; this.bleed = 0; this.out = false; this.gone = false; this.visible = true; this.stam = 1; this.reset(); }
  reset() {
    this.act = null; this.state = 'play'; this.vel.set(0, 0, 0); this.want.set(0, 0, 0); this.blend = 0; this.actW = 0; this.lean = 0; this.pitch = 0;
    this.grudge = null; this.grudgeT = 0; this.queued = null; this.ge = null; this.lookT = 0; this.cool = 0; this.hold = 0; this.think = rand() * .3; this.run = null; this.charge = 0;
    this.settled = false; this.pose.root.setFromAxisAngle(Y, this.yaw || 0);
  }
  get free() { return this.state === 'play' && !this.act; }
  /** steht und spielt mit (leave: vom Platz gestellt, auf dem Weg nach draußen) */
  get up() { return this.state === 'play' && !this.gone && !this.leave; }
  get fwd() { return forward.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)); }

  do(name, data) {
    this.save(); this.blend = 1; this.blendRate = isStrike(name) ? 12 : 9; this.actW = 1;
    this.act = { name, t: 0, dur: ACT[name], rate: 1, ...data, done: {} };
  }
  maxSpeed(sprint) {
    const legs = 1 - .55 * clamp(this.legs, 0, 1), top = sprint ? lerp(6.6, 8.4 * this.pace, smooth(0, .35, this.stam)) : 5.1;
    return (this.fast || 1) * top * legs * (.85 + .15 * this.health / 100);
  }
  fall(vel, time) {
    this.save(); this.rag.start(this, vel || this.vel); this.state = 'rag'; this.act = null; this.downT = time; this.blend = 1; this.blendRate = 9; this.settled = false;
  }
  getUp() {
    const r = this.rag, back = r.faceUp; this.yaw = back ? r.headDir + Math.PI : r.headDir; this.settled = false;
    this.pose.root.setFromAxisAngle(Y, this.yaw); r.pose(this.yaw, this.pose); this.refresh();
    this.state = 'play'; this.vel.set(0, 0, 0); this.do(back ? 'getupBack' : 'getupFront', { rate: 1 - .3 * clamp(this.legs, 0, 1), getup: true });
    this.blendRate = 3.2;
  }
  /** ein Stoß: der Oberkörper gibt nach und schwingt zurück */
  jolt(x, z) { this.jx = clamp(this.jx + x, -7, 7); this.jz = clamp(this.jz + z, -7, 7); }
  /** der Körper als Kapseln für alle, die gegen ihn fallen (wiederverwendetes Feld) */
  capsules() {
    const n = this.act ? this.act.name : '', rag = this.state === 'play' ? null : this.rag;
    const vel = n === 'slide' || n === 'flykick' ? this.vel : this.dragged.copy(this.vel).multiplyScalar(.12); // ein Standbein steht, es pflügt nicht
    for (let k = 0; k < CAPSULES.length; k++) {
      const c = this.caps[k], d = CAPSULES[k];
      if (rag) { c.a.copy(rag.p[d[1]]); c.b.copy(rag.p[d[3]]); c.vel = rag.v[d[1]]; } else { this.jointPos(d[0], c.a); this.jointPos(d[2], c.b); c.vel = vel; }
    }
    return this.caps;
  }

  // ---------- Bewegung ----------
  move(dt) {
    if (this.gone) return;
    this.cool -= dt; this.grudgeT -= dt; if (this.grudgeT < 0) this.grudge = null;
    if (this.state !== 'play') return;
    if (this.act) this.moveActing(dt, this.act); else this.moveFree(dt);
    this.pos.x = clamp(this.pos.x + this.vel.x * dt, -F.bx + .45, F.bx - .45); this.pos.z = clamp(this.pos.z + this.vel.z * dt, -F.bz + .45, F.bz - .45);
    this.avoidNet();
  }
  moveActing(dt, a) {
    a.t += dt * a.rate; const n = a.name, t = a.t; let brake = 2.6;
    if (n === 'slide') brake = t < .75 ? .75 - .3 * WX.wet : 5 - 1.6 * WX.wet; // auf nassem Rasen rutscht es sich weiter
    else if (n === 'flykick') brake = t > .55 ? 4 : 0;
    else if (n === 'cheerKnee') brake = t > .2 ? 1.5 : .2;
    else if (n[0] === 'd') brake = t > .6 ? 6 : 0;     // Hechtsprünge
    else if (a.getup) this.vel.set(0, 0, 0);
    else if (isStrike(n) || n === 'header') brake = 1.6;
    if (brake) this.vel.multiplyScalar(Math.exp(-brake * dt));
    if (t >= a.dur) { this.act = null; if (a.done.any && this.lookT > 0 && !this.gk) this.ge = { n: GESTURES[rand() * 4 | 0], t: 0, w: 0 }; }
    this.lean = damp(this.lean, 0, 8, dt); this.pitch = damp(this.pitch, 0, 8, dt);
  }
  moveFree(dt) {
    const { vel, want } = this, px = vel.x, pz = vel.z, still = want.lengthSq() < .05;
    const acc = (still ? 22 : want.dot(vel) < 0 ? 27 : 15) * (.75 + .25 * this.pace) * (this.ctl ? 1.5 : 1), l = t1.copy(want).sub(vel).length(), most = acc * dt;
    if (l > most) t1.multiplyScalar(most / l); vel.add(t1);
    const sp = Math.hypot(vel.x, vel.z); this.steer(dt, sp);
    const ax = (vel.x - px) / (dt || 1), az = (vel.z - pz) / (dt || 1), fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), along = ax * fx + az * fz;
    const dec = clamp(-along / 20 - .25, 0, 1) * smooth(1, 4.5, Math.hypot(px, pz)); this.brake = damp(this.brake, dec, dec > this.brake ? 16 : 4.5, dt);
    this.lean = damp(this.lean, clamp((ax * -fz + az * fx) * .018, -.28, .28), 7, dt); this.pitch = damp(this.pitch, clamp(along * .012, -.21, .16), 7, dt);
    this.stam = clamp(this.stam + (sp > 6.2 ? -dt * .055 : dt * (sp < 3 ? .09 : .045)), 0, 1);
  }
  steer(dt, sp) {
    const { vel, want } = this; let to = sp > .7 ? Math.atan2(vel.x, vel.z) : this.yaw;
    if (this.face !== undefined && (sp < 2.2 || this.strafe)) to = this.face;
    else if (sp < 4.2 && want.lengthSq() > 1 && want.dot(vel) < 0) to = Math.atan2(want.x, want.z); // dreht schon, während die Füße noch bremsen
    let d = angDiff(this.yaw, to); // eine begonnene Kehrtwende behält ihre Richtung
    if (Math.abs(d) > 2.5) { this.way ||= Math.sign(d); if (Math.sign(d) !== this.way) d += this.way * Math.PI * 2; } else this.way = 0;
    const most = (sp > 5 ? 9.5 : 11.5) * (this.ctl ? 1.3 : 1) * dt;
    this.yaw += clamp(d * Math.min(1, dt * (sp > 5 ? 10 : 13)), -most, most); this.lead = damp(this.lead, clamp(d * .5, -.75, .75), 14, dt);
  }
  /** außerhalb des Netzes bleiben */
  avoidNet() {
    const { pos } = this, ax = Math.abs(pos.x), az = Math.abs(pos.z), W = F.goalW + .35, sx = Math.sign(pos.x); if (az >= W || ax <= F.hx + .3) return;
    if (this.gk) { pos.x = sx * (F.hx + .3); return; }
    const front = ax - (F.hx - .1), rear = F.hx + F.goalD + .4 - ax, side = W - az; if (rear <= 0) return;
    if (front < rear && front < side) pos.x = sx * (F.hx + .3); else if (side < rear) pos.z = Math.sign(pos.z) * W; else pos.x = sx * (F.hx + F.goalD + .4);
  }

  // ---------- Darstellung ----------
  /** @param near 0 Grundbewegung, 1 dazu Blick, Schultern und Mimik, 2 dazu Fuß-IK */
  anim(dt, ball, near) {
    if (this.gone || dt <= 0) return;
    if (near) { this.mimic(dt); this.av.sweat = damp(this.av.sweat, clamp(.2 + (1 - this.stam) * .9 + WX.wet, 0, 1), .3, dt); }
    const { pose } = this;
    if (this.state !== 'play') { this.animFallen(dt); return; }
    const speed = Math.hypot(this.vel.x, this.vel.z), free = this.blendClips(dt, ball, speed), hasLook = near && free > .5 && ball;
    pose.root.setYXZ(this.pitch * free, this.yaw, this.lean * free);
    if (hasLook) this.lookAtBall(dt, ball, free);
    if (near && Math.abs(this.lead) > .02) {           // die Schultern gehen voran, die Hüfte folgt
      this.twist(B.Spine, turn.setFromAxisAngle(Y, this.lead * .3 * free)); this.twist(B.Spine2, turn.setFromAxisAngle(Y, this.lead * .5 * free));
    }
    if (this.jx || this.jz || this.tx || this.tz) this.sway(dt, near);
    this.mix(dt); pose.forward(); pose.setRoot(this.scale);
    if (near === 2) this.feet(dt, speed, free); else this.releaseFeet();
    pose.finish(this.pos, this.face3);
  }
  animFallen(dt) {
    const r = this.rag, moving = r.still < 1.2 || this.state === 'rag'; if (!moving && this.settled && this.blend <= 0) return;
    if (moving) r.step(dt);
    this.pos.set(r.r[0].x, 0, r.r[0].z); this.pose.root.setFromAxisAngle(Y, this.yaw); r.pose(this.yaw, this.pose); this.mix(dt); this.refresh(); this.settled = !moving;
  }
  /** Hautmatrizen aus der lokalen Pose neu rechnen */
  refresh() { this.pose.forward(); this.pose.setRoot(this.scale); this.pose.finish(this.pos, this.face3); }
  /** halbe Rate für ferne Figuren: im ausgelassenen Bild nur mit pos weiterschieben */
  glide() { if (!this.gone) this.pose.glide(this.pos); }

  /** mischt alle laufenden Clips in die Pose; liefert den Anteil, den keine Aktion belegt (0..1) */
  blendClips(dt, ball, speed) {
    const { act: a, w } = this, clips = rig.clips, limp = clamp(this.legs * 1.25, 0, 1), sound = 1 - limp; let i = 0; while (i < 3 && speed > NATURAL[i + 1]) i++;
    const f = clamp((speed - NATURAL[i]) / (NATURAL[i + 1] - NATURAL[i]), 0, 1); let sum = 0, stride = 0, moving = 0;
    for (let k = 0; k < 5; k++) { w[k] = damp(w[k], k === i ? 1 - f : k === i + 1 ? f : 0, 11, dt); sum += w[k]; if (k) { stride += w[k] * clips[LOCO[k]].stride; moving += w[k]; } }
    this.actW = damp(this.actW, a ? 1 : 0, a ? (a.getup ? 60 : 26) : 9, dt); if (this.actW < .004) this.actW = 0;
    stride = moving > .01 ? stride / moving : 1.5; const back = this.vel.x * Math.sin(this.yaw) + this.vel.z * Math.cos(this.yaw) < -.3 ? -1 : 1;
    this.phase = (this.phase + back * speed / Math.max(stride, 1.2) * dt + 1) % 1; this.idleT += dt * this.idleV;
    const free = 1 - this.actW, share = free / (sum || 1), idle = w[0] * share;
    beginBlend();
    this.blendIdle(dt, ball, a, idle * (1 - limp * .6), sound, free);
    if (limp > 0) this.loop(clips.idle2, idle * limp * .6);
    for (let k = 1; k < 5; k++) addClip(clips[LOCO[k]], (this.phase + PHASE[k] + 1) % 1 * clips[LOCO[k]].dur, w[k] * share * sound);
    if (limp > 0) this.blendLimp(share * limp);
    if (a) { this.lastAct = a.name; this.lastT = Math.min(a.t + (a.off || 0), clips[a.name].dur - .001); }
    if (this.actW > 0 && this.lastAct) addClip(clips[this.lastAct], this.lastT, this.actW);
    this.blendArms(dt, a, speed);
    endBlend(this.pose); return free;
  }
  loop(clip, weight) { addClip(clip, this.idleT % clip.dur, weight); }
  blendLimp(k) {
    const { w } = this, clips = rig.clips; if (this.phase < this.lastPhase) this.half = !this.half; this.lastPhase = this.phase; // ein Humpelclip enthält zwei Schrittfolgen
    addClip(clips.limpWalk, (this.phase + (this.half ? 1 : 0)) / 2 * clips.limpWalk.dur, w[1] * k); addClip(clips.limpRun, (this.phase + PHASE_LIMP) % 1 * clips.limpRun.dur, (w[2] + w[3] + w[4]) * k);
  }
  /** Stehen: nahe am Spiel wachsam, weit weg oder außer Atem die Hände in die Hüften, jeder in seinem Takt */
  blendIdle(dt, ball, a, weight, sound, free) {
    const clips = rig.clips;
    if (this.gk) {
      const r = this.rdy = damp(this.rdy, ball && !this.holding && !a && Math.abs(ball.x - this.pos.x) < 34 ? 1 : 0, 6, dt);
      this.loop(clips.idle, weight * (1 - r)); addClip(clips.ready, 0, weight * r); return;
    }
    if (!ball) { this.loop(clips.idle, weight); return; }
    const far = Math.hypot(ball.x - this.pos.x, ball.z - this.pos.z), lazy = far > 32 && (this.idx * 7 + this.team.id) % 3 < 1 || far > 14 && this.stam < .35;
    this.rdy = damp(this.rdy, this.alert * smooth(40, 24, far), 3, dt); this.tired = damp(this.tired, lazy ? 1 : 0, 2.5, dt);
    const h = this.tired * sound, r = this.rdy * (1 - h) * sound;
    this.loop(clips.idle, weight * (1 - r - h)); this.loop(clips.alert, weight * r); this.loop(clips.hips, weight * h);
    if (this.brake > .02) addClip(clips.ready, 0, this.brake * 1.1 * free * sound); // Bremsen aus dem Sprint: Hüfte tief, Füße breit
  }
  /** reine Arm-Clips mit hohem Gewicht, die Beine bleiben frei */
  blendArms(dt, a, speed) {
    const clips = rig.clips, g = this.ge;
    if (g) {                                           // was er von dem Foul hält, das er gerade begangen hat
      const clip = clips[g.n]; g.t += dt; g.w = damp(g.w, a || speed > 5.2 || g.t > clip.dur - .3 ? 0 : 1, a ? 14 : 7, dt);
      if (g.t > clip.dur || g.t > .3 && g.w < .02) this.ge = null; else addClip(clip, g.t, g.w * 6);
    }
    this.wg = damp(this.wg, this.wing ? 1 : 0, 7, dt); if (this.wg > .02) addClip(clips.wings, 0, this.wg * 6);
    if (this.holding) addClip(clips.hold, 0, 8);
  }

  /** dreht einen Knochen samt allem, was daran hängt, um eine Drehung in Weltachsen */
  twist(bone, worldTurn) {
    const { pose } = this, q = pose.q, o = bone * 4; pose.parentTurn(bone, q1); q2.copy(q1).invert();
    q2.multiply(worldTurn).multiply(q1); q1.fromArray(q, o).premultiply(q2).toArray(q, o);
  }
  lookAtBall(dt, ball, free) {
    if (this.lookT > 0) { this.lookT -= dt; if (this.look.pos.distanceToSquared(this.pos) > 30) this.lookT = 0; }
    const other = this.lookT > 0, at = other ? this.look.pos : ball, height = other ? this.look.h ?? .3 : ball.y, dx = at.x - this.pos.x, dz = at.z - this.pos.z;
    const d = clamp(angDiff(this.yaw, Math.atan2(dx, dz)), -1.1, 1.1), down = clamp(Math.atan2(1.55 - height, Math.hypot(dx, dz) + .3) - .12, -.4, .75);
    this.headYaw = damp(this.headYaw, d * .75, 6, dt); this.headPit = damp(this.headPit, down * .6 * (1 - Math.abs(d) * .35), 5, dt);
    const side = this.yaw + this.headYaw; turn.setFromAxisAngle(axis.set(Math.cos(side), 0, -Math.sin(side)), this.headPit * free);
    this.twist(B.Head, turn.multiply(bendHip.setFromAxisAngle(Y, this.headYaw * free)));
  }
  /** Feder um die Hüfte nach einem Rempler */
  sway(dt, near) {
    this.jx += (-this.tx * 130 - this.jx * 13) * dt; this.jz += (-this.tz * 130 - this.jz * 13) * dt; this.tx = clamp(this.tx + this.jx * dt, -.45, .45); this.tz = clamp(this.tz + this.jz * dt, -.45, .45);
    const m = Math.hypot(this.tx, this.tz); if (m < .002 && Math.hypot(this.jx, this.jz) < .02) { this.jx = this.jz = this.tx = this.tz = 0; return; }
    if (!near) return; axis.set(this.tz / (m || 1), 0, -this.tx / (m || 1));
    this.twist(B.Spine, turn.setFromAxisAngle(axis, m * .55)); this.twist(B.Spine2, turn.setFromAxisAngle(axis, m * .6)); this.twist(B.Head, turn.setFromAxisAngle(axis, m * -.45));
  }

  save() { this.savedQ.set(this.pose.q); this.savedP.set(this.pose.p); }
  /** aus der gemerkten Pose herausblenden */
  mix(dt) {
    if (this.blend <= 0) return; this.blend = Math.max(0, this.blend - dt * this.blendRate); const k = smooth(0, 1, this.blend); if (k <= 0) return;
    const { q, p } = this.pose; for (let b = 0; b < BODY; b++) q1.fromArray(q, b * 4).slerp(q2.fromArray(this.savedQ, b * 4), k).toArray(q, b * 4);
    for (let i = 0; i < p.length; i++) p[i] += (this.savedP[i] - p[i]) * k;
  }
  mimic(dt) {
    const f = this.face3, n = this.act ? this.act.name : '', rag = this.state === 'rag', dead = this.state === 'out' || this.koed && rag, hurt = rag || n === 'stagger' || !!this.act?.getup, speed = Math.hypot(this.vel.x, this.vel.z);
    this.nextBlink -= dt; if (this.nextBlink < -.13) this.nextBlink = rnd(1.8, 5); const lid = this.nextBlink < 0 ? 1 : 0;
    f.blink = damp(f.blink, dead ? 1 : Math.max(lid, hurt ? .78 : 0, this.act && !hurt ? .15 : 0), 26, dt);
    f.pain = damp(f.pain, dead ? .15 : hurt ? 1 : this.health < 40 ? .3 : 0, 14, dt);
    f.effort = damp(f.effort, hurt || dead ? 0 : isEffort(n) ? 1 : smooth(4.5, 8, speed) * .8, 10, dt);
    f.shout = damp(f.shout, n.startsWith('cheer') ? 1 : 0, 9, dt);
  }

  // ---------- Füße ----------
  releaseFeet() { for (let i = 0; i < 2; i++) { this.lock[i].on = 0; this.lock[i].held = false; } }
  /** hält aufgesetzte Füße fest; bei Schuss und Pass nur das Standbein */
  feet(dt, speed, free) {
    const a = this.act, strike = a ? a.name === 'kick' ? .27 : a.name === 'pass' ? .22 : 0 : 0;
    if (!strike && !(a && a.name === 'stagger') && (free < .7 || this.blend > .2)) { this.releaseFeet(); return; }
    for (let i = 0; i < 2; i++) {
      const first = i ? B.R_Thigh : B.L_Thigh, k = this.lock[i]; this.jointPos(first, hip); this.jointPos(first + 1, knee); this.jointPos(first + 2, ankle);
      const down = strike ? !i && a.t > .08 && a.t < strike : ankle.y < (speed > 3 ? .15 : .125);
      if (down && !k.held) { k.held = true; k.p.copy(ankle); k.yaw = this.yaw; k.st = 0; } if (!down) { k.held = false; k.st = 0; }
      if (k.held) this.holdFoot(k, this.lock[1 - i], dt, speed, strike);
      k.on = damp(k.on, k.held ? 1 : 0, k.held ? (strike ? 32 : 90) : 16, dt); if (k.on < .02) continue;
      const lift = k.st ? Math.sin(Math.min(1, k.st) * Math.PI) * .07 : 0, twist = k.held ? clamp(angDiff(this.yaw, k.yaw), -.7, .7) * k.on : 0;
      target.set(lerp(ankle.x, k.p.x, k.on), strike && !i ? lerp(ankle.y, .09, k.on) : Math.max(ankle.y, .085) + lift, lerp(ankle.z, k.p.z, k.on));
      if (target.distanceToSquared(ankle) >= 4e-6 || Math.abs(twist) >= .01) this.solveLeg(first, twist);
    }
  }
  /** Fußpunkt außer Reichweite: anheben und neu aufsetzen, sonst nachziehen */
  holdFoot(k, other, dt, speed, strike) {
    const d = Math.hypot(k.p.x - ankle.x, k.p.z - ankle.z), most = strike ? .44 : speed < 1.5 ? .2 : .34;
    if (!strike && !k.st && !other.st && (d > most * .75 || Math.abs(angDiff(k.yaw, this.yaw)) > .55)) { k.st = dt; k.f.copy(k.p); k.fy = k.yaw; }
    if (k.st) {
      k.st += dt / (speed > 2 ? .13 : .2); const e = smooth(0, 1, k.st); k.p.lerpVectors(k.f, ankle, e); k.p.x += this.vel.x * .05 * e; k.p.z += this.vel.z * .05 * e;
      k.yaw = k.fy + angDiff(k.fy, this.yaw) * e; if (k.st >= 1) k.st = 0;
    } else if (d > most) k.p.lerp(ankle, 1 - most / d);
  }
  /** Zwei-Knochen-IK von hip/knee/ankle nach target, danach stimmen lokale Pose und Modellraum */
  solveLeg(first, twist) {
    const { pose } = this, { mq, q } = pose, root = pose.root, l1 = hip.distanceTo(knee), l2 = knee.distanceTo(ankle);
    reach.copy(target).sub(hip); const d = Math.min(reach.length(), l1 + l2 - .002); reach.normalize();
    const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d), out = Math.sqrt(Math.max(0, l1 * l1 - along * along));
    w1.copy(knee).sub(hip); w2.copy(w1).addScaledVector(reach, -w1.dot(reach)); if (w2.lengthSq() < 1e-6) return; w2.normalize();
    newKnee.copy(hip).addScaledVector(reach, along).addScaledVector(w2, out);
    qThigh.fromArray(mq, first * 4).premultiply(root); qCalf.fromArray(mq, first * 4 + 4).premultiply(root); qFoot.fromArray(mq, first * 4 + 8).premultiply(root);
    if (twist) qFoot.premultiply(turn.setFromAxisAngle(Y, twist));
    bendHip.setFromUnitVectors(w1.normalize(), w2.copy(newKnee).sub(hip).normalize()); w1.copy(ankle).sub(knee).applyQuaternion(bendHip).normalize();
    bendKnee.setFromUnitVectors(w1, w2.copy(hip).addScaledVector(reach, d).sub(newKnee).normalize());
    qThigh.premultiply(bendHip); qCalf.premultiply(bendHip).premultiply(bendKnee);
    qParent.fromArray(mq, rig.parent[first] * 4).premultiply(root).invert().multiply(qThigh).toArray(q, first * 4);
    qThigh.invert().multiply(qCalf).toArray(q, first * 4 + 4); qCalf.invert().multiply(qFoot).toArray(q, first * 4 + 8);
    pose.forward(first, first + 3);
  }

  // ---------- Auskunft und Aufzeichnung ----------
  /** Gelenk in der Welt nach Nummer (B.*) */
  jointPos(bone, out) { return this.pose.worldOf(bone, this.pos, out); }
  /** Gelenk in der Welt nach Name ohne Bip01_, z. B. 'L_Foot' */
  bonePos(name, out) { return this.pose.worldOf(B[name], this.pos, out); }

  /** schreibt POSE Zahlen: Standort, Drehung, Sichtbarkeit, lokale Pose, Mimik */
  record(D, o) {
    const { pose, pos, face3: f } = this; pos.toArray(D, o); pose.root.toArray(D, o + 3); D[o + 7] = this.gone ? 0 : 1; D.set(pose.q, o + 8); o += 8 + BODY * 4;
    for (let k = 0; k < POS_BONES.length; k++, o += 3) for (let c = 0; c < 3; c++) D[o + c] = pose.p[POS_BONES[k] * 3 + c];
    D[o] = f.blink; D[o + 1] = f.pain; D[o + 2] = f.effort; D[o + 3] = f.shout;
  }
  /** zeigt den Zwischenstand k (0..1) zweier Aufnahmen bei a und b */
  replay(D, a, b, k) {
    const { pose, pos, face3: f } = this; this.settled = false; this.visible = !!D[a + 7];
    pos.set(lerp(D[a], D[b], k), lerp(D[a + 1], D[b + 1], k), lerp(D[a + 2], D[b + 2], k)); pose.root.fromArray(D, a + 3).slerp(q1.fromArray(D, b + 3), k); a += 8; b += 8;
    blendRotations(pose.q, D, a, b, k); a += BODY * 4; b += BODY * 4;
    for (let n = 0; n < POS_BONES.length; n++, a += 3, b += 3) for (let c = 0; c < 3; c++) pose.p[POS_BONES[n] * 3 + c] = lerp(D[a + c], D[b + c], k);
    f.blink = lerp(D[a], D[b], k); f.pain = lerp(D[a + 1], D[b + 1], k); f.effort = lerp(D[a + 2], D[b + 2], k); f.shout = lerp(D[a + 3], D[b + 3], k);
    this.refresh();
  }
}
function blendRotations(out, D, a, b, k) {
  for (let i = 0; i < BODY * 4; i += 4) {
    const s = D[a + i] * D[b + i] + D[a + i + 1] * D[b + i + 1] + D[a + i + 2] * D[b + i + 2] + D[a + i + 3] * D[b + i + 3] < 0 ? -k : k, r = 1 - k;
    const x = D[a + i] * r + D[b + i] * s, y = D[a + i + 1] * r + D[b + i + 1] * s, z = D[a + i + 2] * r + D[b + i + 2] * s, w = D[a + i + 3] * r + D[b + i + 3] * s, l = 1 / Math.sqrt(x * x + y * y + z * z + w * w);
    out[i] = x * l; out[i + 1] = y * l; out[i + 2] = z * l; out[i + 3] = w * l;
  }
}
