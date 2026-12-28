import * as THREE from 'three';
import { F, clamp } from './util.js';
import { WX } from './weather.js';
const R = .112, g = 9.81;
function ballMaps() {
  const W = 1024, H = 512, c = document.createElement('canvas'), b = document.createElement('canvas'); c.width = b.width = W; c.height = b.height = H;
  const x = c.getContext('2d'), y = b.getContext('2d'), I = x.createImageData(W, H), J = y.createImageData(W, H), ph = (1 + Math.sqrt(5)) / 2, P = [], X = [];
  for (const s of [-1, 1]) for (const t of [-1, 1]) P.push([0, s, t * ph], [s, t * ph, 0], [t * ph, 0, s]);
  const n = v => { const l = Math.hypot(...v); return v.map(k => k / l); }, V = P.map(n);
  for (let i = 0; i < 12; i++) for (let j = i + 1; j < 12; j++) for (let k = j + 1; k < 12; k++) { const d = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; if (d(V[i], V[j]) > .4 && d(V[j], V[k]) > .4 && d(V[i], V[k]) > .4) X.push(n([0, 1, 2].map(m => V[i][m] + V[j][m] + V[k][m]))); }
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const th = j / H * Math.PI, f = i / W * 2 * Math.PI, d = [-Math.cos(f) * Math.sin(th), Math.cos(th), Math.sin(f) * Math.sin(th)]; let a = -9, a2 = -9, pent = false, id = 0;
    V.forEach((v, k) => { const s = Math.acos(clamp(v[0] * d[0] + v[1] * d[1] + v[2] * d[2], -1, 1)), q = -s * 1.13; if (q > a) { a2 = a; a = q; pent = true; id = k; } else if (q > a2) a2 = q; });
    X.forEach((v, k) => { const q = -Math.acos(clamp(v[0] * d[0] + v[1] * d[1] + v[2] * d[2], -1, 1)); if (q > a) { a2 = a; a = q; pent = false; id = k; } else if (q > a2) a2 = q; });
    const e = clamp((a - a2) / .035, 0, 1), k = (j * W + i) * 4, col = pent ? (id % 3 ? [18, 20, 26] : [186, 16, 34]) : [240, 240, 236], s = .45 + .55 * e;
    I.data[k] = col[0] * s; I.data[k + 1] = col[1] * s; I.data[k + 2] = col[2] * s; I.data[k + 3] = 255; const h = 255 * Math.pow(e, .5) * (.94 + .06 * Math.random()); J.data[k] = J.data[k + 1] = J.data[k + 2] = h; J.data[k + 3] = 255;
  }
  x.putImageData(I, 0, 0); y.putImageData(J, 0, 0); const m = new THREE.CanvasTexture(c), bm = new THREE.CanvasTexture(b); m.colorSpace = THREE.SRGBColorSpace; m.anisotropy = bm.anisotropy = 8; return [m, bm, c];
}
export class Ball {
  constructor(scene) {
    const [map, bump, cv] = ballMaps(); this.canvas = cv; this.map = map;
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(R, 40, 28), new THREE.MeshPhysicalMaterial({ map, bumpMap: bump, bumpScale: 1.2, roughness: .38, clearcoat: .35, clearcoatRoughness: .3 })); this.mesh.castShadow = true; this.mesh.receiveShadow = true; scene.add(this.mesh);
    this.pos = new THREE.Vector3(0, R, 0); this.vel = new THREE.Vector3(); this.spin = new THREE.Vector3(); this.owner = null; this.last = null; this.lastTeam = null; this.shot = null; this.free = 0; this.held = false; this.out = 0; this.bounced = 0; this.netT = 0;
  }
  get r() { return R; }
  place(x, z) { this.pos.set(x, R, z); this.vel.set(0, 0, 0); this.spin.set(0, 0, 0); this.owner = null; this.shot = null; this.held = false; this.out = 0; this.netT = 0; this.inGoal = false; this.px = x; }
  kick(v, spin, by) { this.vel.copy(v); this.spin.copy(spin || v0); this.owner = null; this.held = false; this.last = by; this.lastTeam = by?.team; this.free = .28; this.pos.y = Math.max(this.pos.y, R + .01); }
  step(dt, ev) {
    const p = this.pos, v = this.vel;
    if (!this.held) {
      const sp = v.length(); v.y -= g * dt;
      const air = p.y > R + .02; if (air) { v.multiplyScalar(Math.exp(-.0125 * sp * dt)); a.crossVectors(this.spin, v).multiplyScalar(.0048 * dt); v.add(a); this.spin.multiplyScalar(Math.exp(-.35 * dt)); }
      p.addScaledVector(v, dt);
      if (p.y < R) { p.y = R; if (v.y < -1.1) { ev.bounce?.(-v.y); v.y *= WX.wet ? -.5 : -.58; v.x *= .84; v.z *= .84; this.bounced++; } else { v.y = 0; const h = Math.hypot(v.x, v.z), nh = Math.max(0, h - (WX.wet ? 1.35 + h * .13 : 1.9 + h * .16) * dt); if (h > 0) { v.x *= nh / h; v.z *= nh / h; } } this.spin.set(v.z / R, 0, -v.x / R).multiplyScalar(.12); }
      this.collide(ev);
    }
    if (this.held) { this.px = p.x; this.inGoal = false; }
    // visual rotation
    const w = Math.hypot(v.x, v.z); if (!this.held && w > .02) { q.setFromAxisAngle(a.set(v.z, 0, -v.x).normalize(), w / R * dt * (p.y > R + .05 ? .45 : 1)); this.mesh.quaternion.premultiply(q); }
    this.mesh.position.copy(p); this.free -= dt;
  }
  collide(ev) {
    const p = this.pos, v = this.vel, sx = Math.sign(p.x), X = F.hx + .06, W = F.goalW + .06, H = F.goalH + .06, rr = R + .06; if (this.out > 0) return;
    // woodwork
    const cyl = (dx, dy, dz, len) => { const d = Math.hypot(dx, dy, dz); if (d > rr || d < 1e-5) return; a.set(dx / d, dy / d, dz / d); const n = v.dot(a); p.addScaledVector(a, rr - d); if (n < 0) { v.addScaledVector(a, -n * 1.62); ev.post?.(-n); } };
    if (p.y < H + .1) { cyl(p.x - sx * X, 0, p.z - W); cyl(p.x - sx * X, 0, p.z + W); } if (Math.abs(p.z) < W + .1) cyl(p.x - sx * X, p.y - H, 0);
    // net
    const inX = Math.abs(p.x); if (inX > F.hx + .2 && inX < F.hx + F.goalD + .4 && Math.abs(p.z) < W + .3 && p.y < H + .3) {
      const net = ev.nets[sx < 0 ? 0 : 1];
      if (this.inGoal) { const back = F.hx + F.goalD - .1 + .35 * clamp(Math.abs(v.x) / 25, 0, 1); let hit = false; if (inX > back) { p.x = sx * back; hit = Math.abs(v.x) > 2; if (hit) net.push(p, v); v.x *= -.12; v.z *= .4; v.y *= .5; } if (Math.abs(p.z) > W - R) { p.z = Math.sign(p.z) * (W - R); if (Math.abs(v.z) > 2) { net.push(p, v); hit = true; } v.z *= -.15; v.x *= .5; } const roof = H - (inX - F.hx) / F.goalD * .55 - R; if (p.y > roof) { p.y = roof; if (v.y > 1) { net.push(p, v); hit = true; } v.y *= -.1; } if (hit) ev.net?.(); }
      else if (inX > F.hx + .3) { const side = Math.abs(p.z) > W - .15, top = p.y > H - (inX - F.hx) / F.goalD * .55 - .1; if (top && !side) { net.push(p, v); p.y = H - (inX - F.hx) / F.goalD * .55 - .1; v.y = Math.abs(v.y) * .25; v.x = sx * Math.max(Math.abs(v.x) * .8, 1.2); } else { net.push(p, v); if (side) { p.z = Math.sign(p.z) * (W + R + .06); v.z *= -.2; } else { p.x = sx * (F.hx + F.goalD + R + .06); v.x *= -.2; } } }
    }
    // a goal needs the ball to cross the line between the posts, not just to be somewhere in the net
    const inside = inX > F.hx + R && inX < F.hx + F.goalD + .1 && Math.abs(p.z) < W && p.y < H, was = this.inGoal;
    this.inGoal = inside && (was || Math.abs(this.px ?? 0) <= F.hx + R); this.px = p.x; if (this.inGoal && !was) ev.goal?.(sx);
    // boards
    if (this.inGoal) return; const bx = F.bx - R, bz = F.bz - R;
    if (inX > bx) { if (p.y < 1.05) { p.x = sx * bx; if (Math.abs(v.x) > 1) ev.board?.(Math.abs(v.x)); v.x *= -.62; v.z *= .9; } else if (inX > F.bx + .5) { this.out = .01; ev.out?.(); } }
    if (Math.abs(p.z) > bz) { if (p.y < 1.05) { p.z = Math.sign(p.z) * bz; if (Math.abs(v.z) > 1) ev.board?.(Math.abs(v.z)); v.z *= -.62; v.x *= .9; } else if (Math.abs(p.z) > F.bz + .5) { this.out = .01; ev.out?.(); } }
  }
}
const v0 = new THREE.Vector3(), a = new THREE.Vector3(), q = new THREE.Quaternion();
