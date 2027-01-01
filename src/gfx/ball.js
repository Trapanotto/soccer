// Der Ball: Kugel mit 12 Fünfecken und 20 Sechsecken, die der Shader aus der Richtung berechnet (keine Textur), dazu Bodenschatten und Schweif.
import { STATE } from './gl.js';
import { GROUND_GLSL } from './fx.js';

const R = .112, TRAIL = 14, FAST = 15;                   // Punkte des Schweifs; ab diesem Tempo (m/s) ist er zu sehen
const VS = `
layout(location = 0) in vec3 aPos; uniform vec4 uAt, uTurn;
out vec3 vP, vN, vD;
vec3 spin(vec3 v) { return v + 2. * cross(uTurn.xyz, cross(uTurn.xyz, v) + uTurn.w * v); }
void main() { vD = aPos; vN = spin(aPos); vP = uAt.xyz + vN * uAt.w; gl_Position = uViewProj * vec4(vP, 1.); }`;
const FS = `
in vec3 vP, vN, vD; out vec4 o;
const float G = 1.618034;
/** nächstes und zweitnächstes Feld, Abstand als Winkel */
void panel(vec3 v, float bias, float kind, vec3 d, inout vec4 best) {
  float a = acos(clamp(dot(normalize(v), d), -1., 1.)) * bias;
  if (a < best.x) { best.y = best.x; best.x = a; best.z = kind; best.w = dot(v, vec3(1.7, 3.1, 5.3)); } else if (a < best.y) best.y = a;
}
void main() {
  vec3 d = normalize(vD), s = sign(d + 1e-6), q = abs(d), N = normalize(vN), V = normalize(uEye.xyz - vP); vec4 b = vec4(9., 9., 0., 0.);
  // wegen der Spiegelgleichheit genügt der eigene Oktant samt den Nachbarn über seine Grenzen
  panel(vec3(0., 1., G) * s, 1.13, 1., d, b); panel(vec3(1., G, 0.) * s, 1.13, 1., d, b); panel(vec3(G, 0., 1.) * s, 1.13, 1., d, b);
  panel(vec3(1., 1., 1.) * s, 1., 0., d, b); panel(vec3(1. / G, 0., G) * s, 1., 0., d, b);
  panel(vec3(0., G, 1. / G) * s, 1., 0., d, b); panel(vec3(G, 1. / G, 0.) * s, 1., 0., d, b);
  if (q.x < .5) { panel(vec3(-1., G, 0.) * s, 1.13, 1., d, b); panel(vec3(-1. / G, 0., G) * s, 1., 0., d, b);
    panel(vec3(-1., 1., 1.) * s, 1., 0., d, b); }
  if (q.y < .5) { panel(vec3(0., -1., G) * s, 1.13, 1., d, b); panel(vec3(G, -1. / G, 0.) * s, 1., 0., d, b);
    panel(vec3(1., -1., 1.) * s, 1., 0., d, b); }
  if (q.z < .5) { panel(vec3(G, 0., -1.) * s, 1.13, 1., d, b); panel(vec3(0., G, -1. / G) * s, 1., 0., d, b);
    panel(vec3(1., 1., -1.) * s, 1., 0., d, b); }
  float e = b.y - b.x, f = fwidth(e) + .004, seam = smoothstep(.012 - f * .5, .028 + f, e);
  vec3 c = b.z > .5 ? (fract(b.w * .37) < .34 ? vec3(.45, .006, .018) : vec3(.0085, .0095, .013)) : vec3(.8, .8, .77);
  c *= mix(.3, 1., mix(seam, .9, smoothstep(.06, .2, f)));
#if TIER >= 2
  float grain = vnoise(d.xy * 190. + d.z * 77.) - .5; N = normalize(N + (grain * .05 - (1. - seam) * .25) * (d - N * dot(N, d)));
#endif
  o = finish(fogged(shade(vP, N, V, c * (1. - .15 * uWx.x), mix(.34, .2, uWx.x), .04, .65 + .35 * sat(N.y * .5 + .5 + vP.y)), vP), 1.);
}`;
const SHADOW_FS = 'void main() {}';

const FLAT_VS = GROUND_GLSL + `
uniform vec4 uAt; uniform vec4 uKind; out vec2 vUv; flat out float vA;       // uKind: Versatz x, z, Größe, Stärke
void main() {
  vUv = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.; float h = max(uAt.y - uAt.w, 0.); vA = uKind.w * exp(-h * (uKind.x == 0. ? 2.2 : .12));
  gl_Position = groundClip(vec3(uAt.x + uKind.x * h + vUv.x * uKind.z, .013, uAt.z + uKind.y * h + vUv.y * uKind.z));
}`;
const FLAT_FS = 'in vec2 vUv; flat in float vA; out vec4 o; void main() { float r = max(0., 1. - dot(vUv, vUv)); o = vec4(0., 0., 0., r * r * vA); }';

const TRAIL_VS = `
uniform vec4 uPoint[${TRAIL}]; uniform float uSize; out float vU; out float vA;
void main() {
  int i = gl_VertexID >> 1; float s = float(gl_VertexID & 1) * 2. - 1.;
  vec3 p = uPoint[i].xyz, a = uPoint[max(i - 1, 0)].xyz, b = uPoint[min(i + 1, ${TRAIL - 1})].xyz;
  vec3 d = a - b, side = cross(d, uEye.xyz - p); float l = length(side), t = float(i) / ${TRAIL - 1}.; side = l > 1e-5 ? side / l : vec3(0.);
  vU = s; vA = uPoint[i].w * (1. - t) * (1. - t); gl_Position = uViewProj * vec4(p + side * s * uSize * (1. - t * .75), 1.);
}`;
const TRAIL_FS = 'in float vU; in float vA; out vec4 o; void main() { float a = vA * (1. - vU * vU); o = finishPremul(vec3(.75, .8, .85), a * .3); }';

function sphere(across, down) {
  const pos = [], idx = [], row = across + 1;
  for (let j = 0; j <= down; j++) for (let i = 0; i <= across; i++) { const t = j / down * Math.PI, f = i / across * Math.PI * 2;
    pos.push(Math.sin(t) * Math.cos(f), Math.cos(t), Math.sin(t) * Math.sin(f)); }
  for (let j = 0; j < down; j++) for (let i = 0; i < across; i++) { const a = j * row + i; idx.push(a, a + 1, a + row, a + 1, a + row + 1, a + row); }
  return { pos: new Float32Array(pos), idx: new Uint16Array(idx) };
}

export class BallView {
  constructor(ctx) {
    this.ctx = ctx; const { glx } = ctx, { gl } = glx, make = (a, b) => { const s = sphere(a, b);
      return { vao: glx.vao([{ buf: glx.buffer(s.pos), loc: 0, size: 3, type: gl.FLOAT }], glx.indexBuffer(s.idx)), n: s.idx.length }; };
    this.fine = make(44, 28); this.plain = make(16, 10); this.none = glx.vao([]);
    this.at = new Float32Array(4); this.points = new Float32Array(TRAIL * 4); this.on = false; this.hot = 0; this.step = 0; this.mesh = this.plain;
  }
  load(tier) {
    const { glx } = this.ctx;
    return {
      ball: glx.program('ball', VS, FS, { tier, light: true }), shadow: tier ? glx.program('ball-shadow', VS, SHADOW_FS, { tier: 1 }) : null,
      flat: glx.program('ball-flat', FLAT_VS, FLAT_FS), trail: glx.program('ball-trail', TRAIL_VS, TRAIL_FS, { tier, light: true }),
    };
  }
  prepare(tier) { this.load(tier); }
  warm(tier) {
    const P = this.load(tier), S = this.ctx.gl.UNSIGNED_SHORT, { vao } = this.plain;
    const list = [[P.ball, STATE.opaque, vao, S], [P.flat, STATE.premul, this.none, 0], [P.trail, STATE.premul, this.none, 0]];
    if (P.shadow) list.push([P.shadow, STATE.shadow, vao, S, 'shadow']); return list;
  }
  setTier(tier) { this.prog = this.load(tier); }
  setMatch() { this.points.fill(0); this.hot = 0; }

  update(frame) {
    const b = frame.ball || frame.match?.ball; this.on = !!b; if (!b) return;
    const { eye } = frame.view, { pos, quat } = b, P = this.points, dt = frame.dt;
    this.at[0] = pos.x; this.at[1] = pos.y; this.at[2] = pos.z; this.at[3] = R; this.quat = quat;
    this.mesh = Math.hypot(pos.x - eye.x, pos.y - eye.y, pos.z - eye.z) * frame.view.fov < 260 ? this.fine : this.plain;
    // Schweif: alle 1/60 s ein Punkt; das Tempo zählt aus der Bewegung, so stimmt er auch in der Wiederholung
    const gap = Math.hypot(pos.x - P[0], pos.y - P[1], pos.z - P[2]), speed = dt > 0 ? gap / dt : 0; if (dt <= 0) return;
    if (gap > 4) { for (let i = 0; i < TRAIL; i++) { P[i * 4] = pos.x; P[i * 4 + 1] = pos.y; P[i * 4 + 2] = pos.z; P[i * 4 + 3] = 0;
        } this.hot = 0; return; }
    const want = speed > FAST ? Math.min(1, (speed - FAST) / 11) : 0; this.hot += (want - this.hot) * Math.min(1, dt * 12); this.step += dt;
    if (this.step > 1 / 75) { this.step = 0; P.copyWithin(4, 0, (TRAIL - 1) * 4); }
    P[0] = pos.x; P[1] = pos.y; P[2] = pos.z; P[3] = this.hot;
  }
  draw(prog) {
    const { glx } = this.ctx, { gl } = glx, q = this.quat; gl.uniform4fv(prog.u.uAt, this.at); gl.uniform4f(prog.u.uTurn, q.x, q.y, q.z, q.w);
    glx.bindVao(this.mesh.vao); glx.drawIndexed(this.mesh.n, gl.UNSIGNED_SHORT);
  }
  drawShadow() { if (this.on && this.prog.shadow.use()) { this.ctx.glx.apply(STATE.shadow); this.draw(this.prog.shadow); } }
  drawOpaque() { if (this.on && this.prog.ball.use()) { this.ctx.glx.apply(STATE.opaque); this.draw(this.prog.ball); } }
  drawTransparent(view) {
    if (!this.on) return; const { glx } = this.ctx, { gl } = glx, { flat, trail } = this.prog; glx.apply(STATE.premul); glx.bindVao(this.none);
    if (flat.use()) {
      gl.uniform4fv(flat.u.uAt, this.at); gl.uniform4f(flat.u.uKind, 0, 0, .19, .75); glx.draw(gl.TRIANGLE_STRIP, 4);
      if (!view.tier) { gl.uniform4f(flat.u.uKind, .739, -.652, .16, .6); glx.draw(gl.TRIANGLE_STRIP, 4); }
    }
    if (this.hot > .03 && trail.use()) { gl.uniform4fv(trail.u.uPoint, this.points);
      gl.uniform1f(trail.u.uSize, Math.max(R * .8, view.dist * 1.4 / view.height * .5)); glx.draw(gl.TRIANGLE_STRIP, TRAIL * 2); }
  }
}
