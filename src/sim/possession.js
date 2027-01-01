// Wer hat den Ball: führen, annehmen, wegspitzeln, fangen, abwehren, köpfen.
import { V3, F, clamp, smooth, rnd, rand, angDiff } from '../core/math.js';
import { hyp, flat } from './common.js';

const handL = new V3(), handR = new V3(), chest = new V3(), hips = new V3(), arm = new V3(), grip = new V3(), boot = new V3(), brow = new V3(), gap = new V3(), v = new V3();
const isStrike = a => a.name === 'kick' || a.name === 'pass';
const isDive = a => a.name === 'diveL' || a.name === 'diveR';

export const possession = {
  possess(dt) {
    const b = this.ball; if (b.owner) { this.dribble(b.owner, dt); return; }
    b.held = false; if (b.out > 0 || this.state !== 'play') return;
    let best = null, least = 9;
    for (const p of this.all) {
      if (!p.up || p.act && !isDive(p.act) || p === b.last && b.free > 0) continue;
      const d = flat(p.pos, b.pos), speed = hyp(b.vel.x - p.vel.x, b.vel.z - p.vel.z);
      if (p.act) { if (this.diveMeetsBall(p, speed)) return; continue; }
      const box = p.gk && Math.abs(p.pos.x) > 34 && Math.abs(p.pos.z) < 21 && Math.sign(p.pos.x) === -p.team.dir && b.lastTeam !== p.team;
      if (box && d < 1 && b.pos.y < 2.35) { if (speed < 21 + p.skill * 6) this.catchBall(p, speed > 9); else this.parry(p, speed, true); return; }
      const expects = p.team.recv === p, reach = expects || this.isUser(p) ? .95 : .78;
      if (d < reach && b.pos.y < (expects ? 1.95 : 1.3) && d < least) {
        if (speed > 17 && b.lastTeam !== p.team && rand() < .5) { this.blockShot(p); return; }
        least = d; best = p;
      } else if (!box && d < 5 && p.free && p.cool <= 0) this.maybeHead(p, d, expects);
    }
    if (best) this.receive(best);
  },
  /** ein harter Schuss prallt vom Körper ab */
  blockShot(p) {
    const b = this.ball; b.vel.set(b.vel.x * -.25, rnd(1, 4), b.vel.z * .5 + rnd(-4, 4)); b.free = .2; b.shot = null; b.last = p;
    this.sound.at(b.pos).touch(); this.stagger(p);
  },
  receive(p) {
    const b = this.ball, t = p.team; b.owner = p; b.shot = null; b.lastTeam = t; b.pos.y = Math.min(b.pos.y, .4); t.recv = null;
    this.sound.at(b.pos).touch(); p.think = rnd(.1, .4) + (1 - this.skillOf(t)) * .35;
    const q = p.queued;
    if (q && this.clock - q.at < .9) { p.queued = null; if (this.isUser(p) && p.free) this.perform(p, q); } // schon vor der Annahme gedrückt
  },
  /** der Ball klebt nicht: er läuft je Schritt ein Stück voraus und kommt zurück */
  dribble(o, dt) {
    const b = this.ball;
    if (!o.up || o.act && !isStrike(o.act) && !b.held) {
      b.owner = null; b.held = false; o.holding = false; b.vel.copy(o.vel).multiplyScalar(.8); return;
    }
    if (b.held) return;
    const speed = hyp(o.vel.x, o.vel.z), step = (o.phase + .22) % 1, ahead = o.act ? .42 : .5 + (.04 + .03 * speed) * 4 * step * (1 - step), side = .13;
    const s = Math.sin(o.yaw), c = Math.cos(o.yaw), dx = o.pos.x + s * ahead - c * side - b.pos.x, dz = o.pos.z + c * ahead + s * side - b.pos.z;
    if (hyp(dx, dz) > 2) { b.owner = null; return; }
    b.vel.x = o.vel.x + dx * 20; b.vel.z = o.vel.z + dz * 20; b.last = o; b.lastTeam = o.team;
    if (this.state === 'play' && this.clock > b.safe) this.poke(o, dt);
  },
  /** Gegner spitzeln den Ball weg */
  poke(o, dt) {
    const b = this.ball;
    for (const q of this.opp(o.team).players) {
      if (!q.free || !q.up || q.cool > 0 || flat(q.pos, b.pos) >= .75) continue;
      if (Math.abs(angDiff(q.yaw, Math.atan2(b.pos.x - q.pos.x, b.pos.z - q.pos.z))) >= 1.3) continue;
      if (rand() >= dt * (this.isUser(q) ? 4 : 1.9 + 1.7 * this.skillOf(q.team)) * (1.5 - o.skill)) continue;
      b.owner = q; b.lastTeam = q.team; o.cool = .5; if (this.isUser(q)) { this.wonAt = this.clock; q.queued = null; } q.team.recv = null; this.sound.at(b.pos).touch(); return;
    }
  },

  // ---------- Torwart ----------
  /** ein hechtender Torwart hält mit Händen und Körper */
  diveMeetsBall(p, speed) {
    const at = this.ball.pos; p.bonePos('L_Hand', handL); p.bonePos('R_Hand', handR); p.bonePos('Spine2', chest); p.bonePos('Pelvis', hips);
    const hands = Math.min(handL.distanceTo(at), handR.distanceTo(at)) < (at.y > 1.6 ? .55 : .36);
    if (!hands && Math.min(chest.distanceTo(at), hips.distanceTo(at)) >= .4) return false;
    this.parry(p, speed, hands); return true;
  },
  catchBall(p, wow = false) {
    const b = this.ball; b.owner = b.last = p; b.held = true; b.shot = null; b.lastTeam = p.team; b.vel.set(0, 0, 0); p.holding = true;
    p.hold = rnd(1.1, 1.8);
    if (wow) { this.sound.ooh(); this.stage.excite = .4; this.hud.feed(`${p.name} hält!`); }
  },
  parry(p, speed, hands) {
    const b = this.ball; if (hands && speed < 17 + p.skill * 6 && rand() < .5) { this.catchBall(p, true); return; }
    b.vel.set(b.vel.x * -.12, rnd(1, 5), b.vel.z * .3 + (Math.sign(b.pos.z - p.pos.z) || 1) * rnd(5, 9));
    b.free = .25; b.last = p; b.lastTeam = p.team; b.shot = null;
    this.sound.at(b.pos).touch(); this.sound.at(b.pos).kick(.1); this.sound.ooh(); this.stage.excite = .6;
    this.hud.feed(`Glanzparade von ${p.name}!`);
  },
  /** der Ball in den Händen, beim Abrollen am Unterarm, beim Abschlag auf dem Weg zum Fuß */
  holdBall(p) {
    const a = p.act, s = Math.sin(p.yaw), c = Math.cos(p.yaw), b = this.ball; p.bonePos('L_Hand', grip); p.bonePos('R_Hand', handR);
    if (a && a.name === 'roll') {
      p.bonePos('R_Forearm', arm); const k = smooth(0, .14, a.t); grip.lerp(handR, .5 + .5 * k);
      grip.add(arm.subVectors(handR, arm).setLength(.13 * k)); grip.y = Math.max(.115, grip.y);
    } else grip.lerp(handR, .5);
    grip.x += s * .08; grip.z += c * .08;
    if (a && isStrike(a)) {
      const k = clamp(a.t / a.fire, 0, 1);
      if (!a.done.drop) { a.done.drop = true; this.drop.copy(grip); } // einmal je Abschlag, auch bei großen Zeitschritten
      boot.set(p.pos.x + s * .5, .32, p.pos.z + c * .5); grip.lerpVectors(this.drop, boot, k * k);
    }
    b.pos.copy(grip); b.vel.set(0, 0, 0);
  },

  // ---------- Kopfball ----------
  maybeHead(p, d, expects) {
    const y = this.ball.pos.y; if (d < 1 && y >= 1.3 && y < 2.55) { this.head(p, true); return; }
    const n = this.path[2]; if (n.y <= (expects ? 1.9 : 1.62) || n.y >= 2.45) return;
    if (hyp(n.x - p.pos.x - p.vel.x * .19, n.z - p.pos.z - p.vel.z * .19) < .62) this.head(p, false);
  },
  /** erst springen, dann den Ball oben treffen: er ändert die Richtung, wenn die Stirn da ist */
  head(p, late) {
    p.cool = .9;
    p.do('header', { any: 1, fire: .2, t: late ? .13 : 0, fn: () => {
      const b = this.ball; p.bonePos('Head', brow);
      if (this.state !== 'play' || b.owner || b.held || b.out > 0 || brow.distanceTo(b.pos) >= 1.05) return;
      gap.set(brow.x + Math.sin(p.yaw) * .2, brow.y + .04, brow.z + Math.cos(p.yaw) * .2).sub(b.pos);
      b.pos.addScaledVector(gap, Math.min(1, .35 / (gap.length() || 1)));
      this.headBall(p); // die letzten Zentimeter überbrückt das Bild des Aufpralls
    } });
  },
  headBall(p) {
    const b = this.ball, t = p.team, gx = t.dir * F.hx, d = hyp(gx - p.pos.x, p.pos.z), dir = this.inp.dir, steered = this.isUser(p) && dir.lengthSq() > .1;
    if (d < 17 && (!steered || dir.x * t.dir > .25)) {  // gegen die Laufrichtung des Torwarts; Entfernung und Bewacher kosten Genauigkeit
      const keeper = this.keeperOf(this.opp(t)), away = keeper ? keeper.vel.z || keeper.pos.z || rnd(-1, 1) : 1;
      const z = steered && Math.abs(dir.z) > .3 ? Math.sign(dir.z) * rnd(1.4, 3.2) : -Math.sign(away) * rnd(1.2, 3.2), e = d * .15 * (this.near(p, this.opp(t), 1.5) ? 1.7 : 1);
      v.set(gx - b.pos.x, 0, z + rnd(-e, e) - b.pos.z).setLength(17.2 - e * 1.1).setY(rnd(-1.5, .8) + rnd(e * .35));
    } else if (steered) v.copy(dir).multiplyScalar(13).setY(1.5);
    else if (d < 15) v.set(gx - b.pos.x, 0, rnd(-3, 3) - b.pos.z).setLength(15).setY(-.5);
    else {
      const m = this.bestPass(p)?.mate;
      if (m) v.set(m.pos.x - b.pos.x, 0, m.pos.z - b.pos.z).setLength(11).setY(2.5); else v.set(t.dir * 12, 4, rnd(-4, 4));
    }
    b.kick(v, null, p); this.sound.at(b.pos).kick(.2);
    if (d < 17) { b.shot = { team: t, p, head: true }; this.shotBy = { p, at: this.clock }; t.stats.shots++; }
  },
};
