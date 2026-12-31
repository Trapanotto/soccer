// Der Ball: Flug mit Luftwiderstand und Effet, Aufprall, Rollen, Pfosten, Netz und Bande.
import { V3, Quat, F, clamp } from '../core/math.js';
import { WX } from '../core/ground.js';
import { hyp } from './common.js';

export const RADIUS = .112;
const GRAVITY = 9.81, DRAG = .0125;
const NO_SPIN = new V3(), a = new V3(), q = new Quat();

/** Tempo nach dem Rollen über dt Sekunden (auch die Vorausberechnung der KI benutzt es) */
export const rolled = (speed, dt) => Math.max(0, speed - (WX.wet ? 1.35 + speed * .13 : 1.9 + speed * .16) * dt);
export const bounciness = () => WX.wet ? -.5 : -.58;

export class Ball {
  constructor() {
    this.pos = new V3(0, RADIUS, 0); this.vel = new V3(); this.spin = new V3();
    this.quat = new Quat();              // sichtbare Drehung
    this.owner = null;                   // wer ihn führt
    this.last = null; this.lastTeam = null; // wer ihn zuletzt berührte
    this.shot = null;                    // laufender Torschuss { team, p, ... }
    this.held = false;                   // in den Händen des Torwarts
    this.free = 0;                       // so lange darf der Schütze ihn nicht wieder annehmen
    this.out = 0;                        // Sekunden seit dem Aus
    this.safe = 0;                       // bis zu dieser Spieluhr kann ihn niemand wegspitzeln
    this.inGoal = false; this.px = 0;
  }
  get r() { return RADIUS; }

  place(x, z) {
    this.pos.set(x, RADIUS, z); this.vel.set(0, 0, 0); this.spin.set(0, 0, 0);
    this.owner = null; this.shot = null; this.held = false; this.out = 0; this.inGoal = false; this.px = x;
  }
  kick(v, spin, by) {
    this.vel.copy(v); this.spin.copy(spin || NO_SPIN);
    this.owner = null; this.held = false; this.last = by; this.lastTeam = by ? by.team : null; this.free = .28;
    this.pos.y = Math.max(this.pos.y, RADIUS + .01);
  }

  /** ev: nets und Rückrufe bounce, post, board, net, goal, out */
  step(dt, ev) {
    this.free -= dt;
    if (this.held) { this.px = this.pos.x; this.inGoal = false; return; }
    this.move(dt, ev); this.collide(ev); this.roll(dt);
  }
  move(dt, ev) {
    const p = this.pos, v = this.vel, speed = v.length();
    v.y -= GRAVITY * dt;
    if (p.y > RADIUS + .02) {
      v.multiplyScalar(Math.exp(-DRAG * speed * dt));
      v.add(a.crossVectors(this.spin, v).multiplyScalar(.0048 * dt)); this.spin.multiplyScalar(Math.exp(-.35 * dt));
    }
    p.addScaledVector(v, dt);
    if (p.y >= RADIUS) return;
    p.y = RADIUS;
    if (v.y < -1.1) { ev.bounce?.(-v.y); v.y *= bounciness(); v.x *= .84; v.z *= .84; } else {
      v.y = 0; const h = hyp(v.x, v.z); if (h > 0) { const k = rolled(h, dt) / h; v.x *= k; v.z *= k; }
    }
    this.spin.set(v.z / RADIUS, 0, -v.x / RADIUS).multiplyScalar(.12);
  }
  /** nur fürs Auge */
  roll(dt) {
    const v = this.vel, speed = hyp(v.x, v.z); if (speed < .02) return;
    q.setFromAxisAngle(a.set(v.z / speed, 0, -v.x / speed), speed / RADIUS * dt * (this.pos.y > RADIUS + .05 ? .45 : 1));
    this.quat.premultiply(q).normalize();
  }

  collide(ev) {
    if (this.out > 0) return;
    const p = this.pos, side = Math.sign(p.x), W = F.goalW + .06, H = F.goalH + .06, x = p.x - side * (F.hx + .06);
    if (p.y < H + .1) { this.woodwork(x, 0, p.z - W, ev); this.woodwork(x, 0, p.z + W, ev); }
    if (Math.abs(p.z) < W + .1) this.woodwork(x, p.y - H, 0, ev);
    const depth = Math.abs(p.x);
    if (depth > F.hx + .2 && depth < F.hx + F.goalD + .4 && Math.abs(p.z) < W + .3 && p.y < H + .3) {
      const net = ev.nets[side < 0 ? 0 : 1];
      if (this.inGoal) this.insideNet(net, side, depth, W, H, ev); else if (depth > F.hx + .3) this.outsideNet(net, side, depth, W, H);
    }
    // ein Tor zählt nur, wenn der Ball zwischen den Pfosten über die Linie geht, nicht irgendwo im Netz
    const inside = depth > F.hx + RADIUS && depth < F.hx + F.goalD + .1 && Math.abs(p.z) < W && p.y < H, was = this.inGoal;
    this.inGoal = inside && (was || Math.abs(this.px) <= F.hx + RADIUS); this.px = p.x;
    if (this.inGoal && !was) ev.goal?.(side);
    if (!this.inGoal) this.boards(ev);
  }
  /** Pfosten oder Latte: Abstand (dx, dy, dz) zur Achse */
  woodwork(dx, dy, dz, ev) {
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz), reach = RADIUS + .06; if (d > reach || d < 1e-5) return;
    a.set(dx / d, dy / d, dz / d); const n = this.vel.dot(a); this.pos.addScaledVector(a, reach - d);
    if (n < 0) { this.vel.addScaledVector(a, -n * 1.62); ev.post?.(-n); }
  }
  insideNet(net, side, depth, W, H, ev) {
    const p = this.pos, v = this.vel, back = F.hx + F.goalD - .1 + .35 * clamp(Math.abs(v.x) / 25, 0, 1); let hit = false;
    if (depth > back) {
      p.x = side * back; hit = Math.abs(v.x) > 2; if (hit) net.push(p, v);
      v.x *= -.12; v.z *= .4; v.y *= .5;
    }
    if (Math.abs(p.z) > W - RADIUS) {
      p.z = Math.sign(p.z) * (W - RADIUS); if (Math.abs(v.z) > 2) { net.push(p, v); hit = true; }
      v.z *= -.15; v.x *= .5;
    }
    const roof = H - (depth - F.hx) / F.goalD * .55 - RADIUS;
    if (p.y > roof) { p.y = roof; if (v.y > 1) { net.push(p, v); hit = true; } v.y *= -.1; }
    if (hit) ev.net?.();
  }
  outsideNet(net, side, depth, W, H) {
    const p = this.pos, v = this.vel, atSide = Math.abs(p.z) > W - .15, roof = H - (depth - F.hx) / F.goalD * .55 - .1; net.push(p, v);
    if (p.y > roof && !atSide) { p.y = roof; v.y = Math.abs(v.y) * .25; v.x = side * Math.max(Math.abs(v.x) * .8, 1.2); return; }
    if (atSide) { p.z = Math.sign(p.z) * (W + RADIUS + .06); v.z *= -.2; } else { p.x = side * (F.hx + F.goalD + RADIUS + .06); v.x *= -.2; }
  }
  /** Bande; wer darüber schießt, verschenkt den Ball */
  boards(ev) {
    const p = this.pos, v = this.vel, bx = F.bx - RADIUS, bz = F.bz - RADIUS;
    if (Math.abs(p.x) > bx) {
      if (p.y < 1.05) { p.x = Math.sign(p.x) * bx; if (Math.abs(v.x) > 1) ev.board?.(Math.abs(v.x)); v.x *= -.62; v.z *= .9; } else if (Math.abs(p.x) > F.bx + .5) this.leave(ev);
    }
    if (Math.abs(p.z) > bz) {
      if (p.y < 1.05) { p.z = Math.sign(p.z) * bz; if (Math.abs(v.z) > 1) ev.board?.(Math.abs(v.z)); v.z *= -.62; v.x *= .9; } else if (Math.abs(p.z) > F.bz + .5) this.leave(ev);
    }
  }
  leave(ev) { if (this.out > 0) return; this.out = .01; ev.out?.(); }
}
