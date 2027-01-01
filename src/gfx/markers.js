// Die ganze Anzeige auf dem Rasen: Ring unter dem eigenen Mann (Bogen = Ausdauer, Farbe = Verletzung), Schusskraft als zweiter Bogen darum,
// kleine Ringe unter dem Passziel und dem nächsten Mann, Zielring im Tor, und ein Winkel über dem Kopf nur dann, wenn man ihn sonst nicht findet.
import { F, V3, M4, clamp } from '../core/math.js';
import { STATE } from './gl.js';
import { GROUND_GLSL } from './fx.js';

const KIND = { active: 0, ring: 1, goal: 2, chevron: 3, edge: 4 }, MOST = 10;
const VS = GROUND_GLSL + `
uniform vec4 uItem[${MOST * 3}];                          // Ort + Halbmesser | Farbe + Deckkraft | Bogen, Kraft, Richtung, Art
out vec2 vUv; flat out vec4 vCol; flat out vec4 vK; flat out float vR;
void main() {
  int i = gl_VertexID >> 2; vec4 A = uItem[i * 3]; vCol = uItem[i * 3 + 1]; vK = uItem[i * 3 + 2]; vR = A.w; int k = int(vK.w + .5);
  vec2 c = vec2(gl_VertexID & 1, (gl_VertexID >> 1) & 1) * 2. - 1.;
  if (k == ${KIND.goal}) { vUv = c * A.w * 1.2; gl_Position = uViewProj * vec4(A.x, A.y + vUv.y, A.z + vUv.x, 1.); return; }
  if (k >= ${KIND.chevron}) {                              // immer gleich groß auf dem Schirm
    vUv = c * 1.3; vec4 p = k == ${KIND.edge} ? vec4(A.xy, 0., 1.) : uViewProj * vec4(A.xyz, 1.); float s = sin(vK.z), o = cos(vK.z);
    vec2 q = vec2(c.x * o - c.y * s, c.x * s + c.y * o) * A.w * 1.3; p.xy += q * vec2(uRes.y * uRes.z, 1.) * p.w; gl_Position = p; return;
  }
  vUv = c * (A.w * 1.3 + .32); gl_Position = groundClip(vec3(A.x + vUv.x, .016, A.z + vUv.y));
}`;
const FS = `
in vec2 vUv; flat in vec4 vCol; flat in vec4 vK; flat in float vR; out vec4 o;
vec4 over(vec4 a, vec4 b) { return b + a * (1. - b.a); }   // b liegt auf a, beide vormultipliziert
float line(float d, float w, float f) { return smoothstep(w + f, w - f, abs(d)); }
void main() {
  int k = int(vK.w + .5); vec4 c = vec4(0.);
  float r = length(vUv), f = fwidth(r) * .7;                 // Breite quer zur Linie, in der Verkürzung also dünner als längs
  if (k >= ${KIND.chevron}) {
    // Winkel mit weicher dunkler Kante, zeigt nach unten (Rand: in Richtung vK.z)
    vec2 p = vec2(abs(vUv.x), vUv.y + .35); float d = abs(dot(p, vec2(-.64, .77)) ) - .13; d = max(d, p.x - .82);
    float w = fwidth(d) * .75; c = vec4(0., 0., 0., smoothstep(.22, 0., d) * .45); float a = smoothstep(w, -w, d); c = over(c, vec4(vCol.rgb * a, a));
  } else {
    float w = max(k == ${KIND.active} ? .026 : k == ${KIND.goal} ? .022 : .017, f * .95);
    float dark = smoothstep(w * 3.2 + .03, 0., abs(r - vR)) * .3; c = vec4(0., 0., 0., dark);
    if (k == ${KIND.active}) {
      // beide Bögen beginnen vorn (zur Kamera) und wachsen nach beiden Seiten
      float a = abs(atan(vUv.x * cos(vK.z) - vUv.y * sin(vK.z), vUv.y * cos(vK.z) + vUv.x * sin(vK.z))) / PI, e = f / max(r, .1) / PI * 1.5;
      float ring = line(r - vR, w, f), full = smoothstep(vK.x + e, vK.x - e, a); c = over(c, vec4(vCol.rgb, 1.) * ring * mix(.26, 1., full));
      if (vK.y > 0.) {
        float r2 = vR + w * 2.9 + .07, p = line(r - r2, w * 1.5, f);
        vec3 hot = vK.y > .88 ? vec3(2.4, .05, .02) : mix(vec3(1.5), vec3(2.2, .62, .01), smoothstep(.15, .7, vK.y));
        c = over(c, vec4(vec3(0.), 1.) * p * .35); float on = p * smoothstep(vK.y + e, vK.y - e, a); c = over(c, vec4(hot * on, on));
      }
    } else { float ring = line(r - vR, w, f); c = over(c, vec4(vCol.rgb * ring, ring));
    if (k == ${KIND.goal}) { float dot_ = smoothstep(.035 + f, .035 - f, r); c = over(c, vec4(vCol.rgb * dot_, dot_)); } }
  }
  if (c.a < .004) discard; vec4 t = finish(c.rgb / c.a, 1.); o = vec4(t.rgb, 1.) * c.a * vCol.a;
}`;

const CYAN = [.02, .62, 1.05], AMBER = [2, .62, .02], RED = [2.4, .06, .02], spot = { x: 0, y: 0, z: 0, w: 0 };

export class Markers {
  constructor(ctx) { this.ctx = ctx; this.items = new Float32Array(MOST * 12); this.n = 0; this.goalR = 1; this.fade = 0; this.color = new Float32Array(3); this.seek = 0;
    this.vao = ctx.glx.vao([], ctx.glx.quadIndex()); this.head = new V3(); this.last = null; this.pulse = 0; }
  load(tier) { return this.ctx.glx.program('markers', VS, FS, { tier, light: true }); }
  prepare(tier) { this.load(tier); }
  warm(tier) { return [[this.load(tier), ABOVE, this.vao, this.ctx.gl.UNSIGNED_SHORT], [this.load(tier), STATE.premul, this.vao, this.ctx.gl.UNSIGNED_SHORT]]; }
  setTier(tier) { this.prog = this.load(tier); }

  put(kind, x, y, z, r, cr, cg, cb, a, arc = 1, pow = 0, turn = 0) {
    if (this.n >= MOST) return; const o = this.n++ * 12, d = this.items;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = r; d[o + 4] = cr; d[o + 5] = cg; d[o + 6] = cb; d[o + 7] = a; d[o + 8] = arc;
    d[o + 9] = pow; d[o + 10] = turn; d[o + 11] = kind;
  }
  /** frame.markers === false schaltet alles ab (Menü, Wiederholung) */
  update(frame) {
    this.n = 0; const m = frame.match, a = m && m.active, v = frame.view, dt = frame.dt || 0;
    const on = frame.markers !== false && !!a && a.up && !(frame.slow > .3) && !m.bot && m.state !== 'break' && !(m.state === 'goal' && m.stT > 1.1);
    this.fade = clamp(this.fade + (on ? dt * 6 : -dt * 9), 0, 1); if (!on && this.fade <= 0 || !a) return;
    const face = Math.atan2(v.eye.x - a.pos.x, v.eye.z - a.pos.z), lens = 2 * Math.tan(v.fov * Math.PI / 360) / v.height,
      dist = v.eye.distanceTo(a.pos), tall = 1.8 / (dist * lens), live = m.state === 'play' || !!m.taker();   // auch vor dem Pfiff, wenn er selbst ausführt
    // auf kleinen Bildern etwas größer, damit der Ring lesbar bleibt
    const grow = clamp(70 / tall, 1, 1.45), hurt = clamp((78 - a.health) / 60, 0, 1), k = this.fade;
    if (a !== this.last) { this.last = a; this.pulse = 1; } this.pulse = Math.max(0, this.pulse - dt * 4);
    if (live && m.nextMate && m.nextMate.up && m.nextMate !== a) this.put(KIND.ring, m.nextMate.pos.x, 0, m.nextMate.pos.z, .42 * grow, .8, .85, .9, .34 * k);
    if (live && m.aimMate && m.aimMate.up) this.put(KIND.ring, m.aimMate.pos.x, 0, m.aimMate.pos.z, .46 * grow, 1.25, 1.25, 1.25, .92 * k);
    const c = this.tint(hurt);
    this.put(KIND.active, a.pos.x, 0, a.pos.z, (.5 + this.pulse * .3) * grow, c[0], c[1], c[2], k * (1 - this.pulse * .4), a.stam, live ? m.pow : 0, face);
    if (live && m.aimShot) this.goal(m, a, dt);
    this.find(m, a, v, tall, dt, k); if (live && m.aimMate) this.edge(m.aimMate, v, 1.2, 1.2, 1.2, k);
  }
  /** Farbe des Rings: gesund Türkis, angeschlagen Orange, schwer verletzt Rot */
  tint(hurt) {
    const low = hurt < .5, from = low ? CYAN : AMBER, to = low ? AMBER : RED, t = low ? hurt * 2 : hurt * 2 - 1, c = this.color;
    for (let i = 0; i < 3; i++) c[i] = from[i] + (to[i] - from[i]) * t;
    return c;
  }
  /** wohin der Schuss soll; je weiter der Ring, desto ungewisser */
  goal(m, a, dt) {
    const s = m.aimShot, d = Math.hypot(F.hx - Math.abs(a.pos.x), s.z - a.pos.z), over = s.pow > .88, r = clamp(.22 + m.spread(a, s.pow,
      d) * 1.5 + Math.max(0, s.pow - .88) * 9, .25, 2.6);
    this.goalR += (r - this.goalR) * Math.min(1, dt * 14);
    this.put(KIND.goal, F.hx * m.teams[0].dir, .25 + s.pow * 1.75 + d * d * .0005, s.z, this.goalR, over ? 1.6 : 1.3, over ? .1 : 1.3, over ? .06 : 1.3, .85);
  }
  /** Winkel über dem Kopf, wenn er verdeckt, sehr klein oder gerade erst gewählt ist; außerhalb des Bilds am Rand */
  find(m, a, v, tall, dt, k) {
    let hidden = tall < 34 || this.pulse > 0; const d = v.eye.distanceTo(a.pos);
    if (!hidden) for (const p of m.cast) {
      if (p === a || p.gone) continue; const e = v.eye.distanceTo(p.pos); if (e >= d) continue;
      const t = d / e; // Verdeckung: auf die Tiefe des eigenen Mannes gestreckt
      if (Math.hypot(v.eye.x + (p.pos.x - v.eye.x) * t - a.pos.x, v.eye.z + (p.pos.z - v.eye.z) * t - a.pos.z) < .5) { hidden = true; break; }
    }
    this.seek = clamp(this.seek + (hidden ? dt * 8 : -dt * 2.2), 0, 1); if (this.edge(a, v, CYAN[0], CYAN[1], CYAN[2], k) || this.seek <= 0) return;
    this.put(KIND.chevron, a.pos.x, a.pos.y + 2.12, a.pos.z, this.unit(v) * .8, CYAN[0], CYAN[1] * 1.2, CYAN[2] * 1.2, this.seek * k);
  }
  /** halbe Größe der Winkel, als Anteil der halben Bildhöhe */
  unit(v) { return clamp(9 * Math.max(1, v.height / 720) / v.height * 2, .02, .045); }
  edge(p, v, r, g, b, k) {
    M4.project(spot, v.viewProj, p.pos.x, 1, p.pos.z); let { x, y } = spot; const behind = spot.w < 0; if (behind) { x = -x;
      y = -Math.max(.2, Math.abs(y)); }
    if (!behind && Math.abs(x) < .98 && Math.abs(y) < .98) return false;
    const s = Math.max(Math.abs(x) / .95, Math.abs(y) / .9); x /= s; y /= s;
    this.put(KIND.edge, x, y, 0, this.unit(v) * 1.25, r, g, b, k, 1, 0, Math.atan2(y, x * v.width / v.height) + Math.PI / 2); return true;
  }
  draw(from, n) { if (n > 0) this.ctx.glx.drawQuads(from, n); }
  drawTransparent() {
    if (!this.n || !this.prog.use()) return; const { glx } = this.ctx; glx.apply(STATE.premul); glx.bindVao(this.vao);
    glx.gl.uniform4fv(this.prog.u.uItem, this.items);
    let ground = 0; while (ground < this.n && this.items[ground * 12 + 11] < KIND.goal) ground++; this.draw(0, ground);
    glx.apply(ABOVE); this.draw(ground, this.n - ground);
  }
}
const ABOVE = { ...STATE.premul, depth: false };
