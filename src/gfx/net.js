// Tornetze. Stoß und Nachschwingen rechnet der Eckpunkt-Shader aus den letzten vier Stößen, die Maschen zeichnet der Fragment-Shader.
import { F } from '../core/math.js';
import { STATE } from './gl.js';

const HITS = 4;
const VS = `
layout(location = 0) in vec3 aPos; layout(location = 1) in vec4 aInfo;   // aInfo: Maschen u, v, Beweglichkeit, Fläche
uniform vec4 uHit[${HITS}], uKick[${HITS}];                              // Ort und Alter, Stoßrichtung
uniform float uSide;
out vec2 vUv; out vec3 vP; out vec3 vN;
void main() {
  vec3 p = aPos; p.x *= uSide; float loose = aInfo.z;
  // ruhig hängt das Netz etwas durch und atmet im Wind
  vec3 move = vec3(uSide * .1, -.05, 0.) * loose * loose + vec3(sin(uEye.w * 1.4 + p.z * 1.3 + p.y) * .018, 0., 0.) * loose;
  for (int i = 0; i < ${HITS}; i++) {
    float age = uHit[i].w; if (age > 2.6) continue;
    float d = distance(p, uHit[i].xyz), t = max(0., age - d * .055);
    float swing = exp(-t * 2.3) * (sin(min(t * 9., 1.5708)) * step(t, .3) + cos((t - .1745) * 8.5) * step(.3, t));
    move += uKick[i].xyz * exp(-d * d * mix(1.5, .35, sat(age * 2.))) * swing * min(1., loose * 1.6);
  }
  p += move; vUv = aInfo.xy; vP = p; vN = vec3(uSide, .3, 0.);
  gl_Position = uViewProj * vec4(p, 1.);
}`;
const FS = `
in vec2 vUv; in vec3 vP; in vec3 vN; out vec4 o;
float cord(float x) { float f = .5 * fwidth(x) + 1e-4, d = abs(fract(x - .5) - .5), w = .036; return sat((min(d + f, w) - max(d - f, -w)) / (2. * f)); }
void main() {
  float a = 1. - (1. - cord(vUv.x)) * (1. - cord(vUv.y)); if (a < .01) discard;
  vec3 c = vec3(.72, .74, .74) * (uAmbUp.rgb + uKeyCol.rgb * .5 + uFillCol.rgb * .3);
  o = finish(fogged(c, vP), a * .8);
}`;

export class Net {
  constructor(side) {
    this.side = side; this.hits = new Float32Array(HITS * 4).fill(99); this.kicks = new Float32Array(HITS * 4); this.next = 0; this.last = -1;
  }
  /** pos und vel als V3; mehrfaches Anstoßen desselben Balls verstärkt nur den laufenden Stoß */
  push(pos, vel) {
    const v = Math.hypot(vel.x, vel.y, vel.z); if (v < .4) return;
    let i = this.last; const amp = Math.min(.75, v * .05) / v;
    if (i < 0 || this.hits[i * 4 + 3] > .22) { i = this.next; this.next = (i + 1) % HITS; this.last = i; this.hits[i * 4 + 3] = 0; }
    else if (amp * v < Math.hypot(this.kicks[i * 4], this.kicks[i * 4 + 1], this.kicks[i * 4 + 2])) return;
    this.hits[i * 4] = pos.x; this.hits[i * 4 + 1] = pos.y; this.hits[i * 4 + 2] = pos.z;
    this.kicks[i * 4] = vel.x * amp; this.kicks[i * 4 + 1] = vel.y * amp * .6; this.kicks[i * 4 + 2] = vel.z * amp * .8;
  }
  update(dt) { for (let i = 3; i < HITS * 4; i += 4) if (this.hits[i] < 9) this.hits[i] += dt; }
}

export class Nets {
  constructor(ctx, nets) {
    this.ctx = ctx; this.nets = nets; const pos = [], idx = [], step = .12, X = F.hx + .06, D = F.hx + F.goalD, W = F.goalW + .06, H = F.goalH + .06, B = 1.9;
    let n = 0;
    const patch = (nu, nv, at) => {
      const base = n;
      for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { pos.push(...at(i / nu, j / nv)); n++; }
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = base + j * (nu + 1) + i; idx.push(a, a + 1, a + nu + 1, a + 1, a + nu + 2, a + nu + 1); }
    };
    const soft = (...k) => k.reduce((s, v) => s * Math.min(1, v * 3.2), 1), roof = Math.hypot(D - X, H - B);
    patch(26, 6, (u, v) => { const z = -W + 2 * W * u; return [X + (D - X) * v, H + (B - H) * v, z, z / step, v * roof / step, soft(v, .4 + Math.min(u, 1 - u)) * .8, 0]; });
    patch(26, 8, (u, v) => { const z = -W + 2 * W * u, y = B * (1 - v); return [D + Math.sin(v * Math.PI) * .1, y, z, z / step, (roof + v * B) / step, soft(1 - v + .02, .25 + Math.min(u, 1 - u)), 1]; });
    for (const s of [-1, 1]) patch(6, 8, (u, v) => { const x = X + (D - X) * u, y = (H + (B - H) * u) * (1 - v); return [x, y, s * W, x / step, y / step, soft(u, 1 - v, .2 + 1 - u) * .8, 2]; });
    const { glx } = ctx, buf = glx.buffer(new Float32Array(pos)); this.count = idx.length;
    this.vao = glx.vao([{ buf, loc: 0, size: 3, stride: 28 }, { buf, loc: 1, size: 4, stride: 28, offset: 12 }], glx.indexBuffer(new Uint16Array(idx)));
  }
  load(tier) { return this.ctx.glx.program('net', VS, FS, { tier, light: true }); }
  prepare(tier) { this.load(tier); }
  warm(tier) { return [[this.load(tier), STATE.alpha, this.vao, this.ctx.gl.UNSIGNED_SHORT]]; }
  setTier(tier) { this.prog = this.load(tier); }
  update(frame) { for (const n of this.nets) n.update(frame.dt); }
  drawTransparent() {
    if (!this.prog.use()) return; const { glx } = this.ctx, { gl } = glx, u = this.prog.u;
    glx.apply(STATE.alpha); glx.bindVao(this.vao);
    for (let i = 0; i < 2; i++) {
      const n = this.nets[i];
      gl.uniform1f(u.uSide, n.side); gl.uniform4fv(u.uHit, n.hits); gl.uniform4fv(u.uKick, n.kicks);
      glx.drawIndexed(this.count, gl.UNSIGNED_SHORT);
    }
  }
}
