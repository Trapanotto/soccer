// Luft: Regen und Aufschläge, Blendung und Lichtkegel der Flutlichter, nach einem Heimtor Konfetti, Rauch und Bengalos.
// Alles rechnet die Grafikkarte aus Zeit und laufender Nummer, die CPU stellt nur Schalter.
import { BANKS } from './arena.js';
import { STATE } from './gl.js';

const RAIN_VS = `
uniform vec3 uBox, uMid; uniform float uGain;
out vec2 vUv; out float vA;
void main() {
  float id = float(gl_VertexID >> 2); vec3 r = vec3(hash22(vec2(id, 3.7)), hash11(id * .731 + .2));
  vec2 c = vec2(float(gl_VertexID & 1) * 2. - 1., (gl_VertexID >> 1) & 1);
  vec3 v = vec3(1.5 + .5 * sin(uEye.w * .31), -8.6 - 1.6 * r.z, .7);
  vec3 p = mod(r * uBox + v * uEye.w - uMid, uBox) - .5 * uBox + uMid, e = p - uMid;
  float edge = 1. - smoothstep(.36, .5, max(abs(e.x) / uBox.x, abs(e.z) / uBox.z));
  vec3 q = p - v * .024 * c.y; float d = distance(q, uEye.xyz); vec3 s = normalize(cross(v, q - uEye.xyz));
  float w = max(.0016, d * uLens.y * .7); q += s * w * c.x; vUv = c;
  vA = edge * uGain * clamp(.0016 / w * 2.4, .16, 1.) * smoothstep(1.3, 3.4, d) * (.55 + .45 * r.y);
  gl_Position = p.y < .02 ? vec4(2., 2., 2., 1.) : uViewProj * vec4(q, 1.);
}`;
const RAIN_FS = `
in vec2 vUv; in float vA; out vec4 o;
void main() { float a = vA * (1. - vUv.x * vUv.x) * (1. - .75 * vUv.y); o = finishAdd(vec3(.5, .56, .66) * uFlood.w * .038 * a); }`;

const SPLASH_VS = `
uniform vec4 uMid;                                        // xz Mitte, z Halbmesser, w Stärke
out vec2 vUv; flat out vec3 vK;
void main() {
  float id = float(gl_VertexID >> 3), crown = float((gl_VertexID >> 2) & 1), a = hash11(id * .37), t = uEye.w / .26 + a * 31., c = floor(t), f = t - c;
  vec2 r = hash22(vec2(id, c)), g = vec2(gl_VertexID & 1, (gl_VertexID >> 1) & 1) * 2. - 1., w = mod(r * 2. * uMid.z - uMid.xy, 2. * uMid.z) - uMid.z + uMid.xy;
  float s = .4 + .7 * hash11(id * .13 + c * .07); vec3 p = vec3(w.x, .014, w.y);
  if (crown < .5) p.xz += g * (.012 + .06 * f) * s;
  else { vec3 rt = normalize(cross(vec3(0., 1., 0.), uEye.xyz - p)); p += rt * g.x * .024 * s * (.4 + f); p.y += (g.y * .5 + .5) * .065 * s * sin(min(f * 1.5, 1.) * PI); }
  vUv = g; vK = vec3(crown, f, (1. - smoothstep(.75, 1., length(w - uMid.xy) / uMid.z)) * uMid.w);
  gl_Position = uViewProj * vec4(p, 1.);
}`;
const SPLASH_FS = `
in vec2 vUv; flat in vec3 vK; out vec4 o;
void main() {
  float a;
  if (vK.x < .5) { float r = length(vUv); a = smoothstep(.5, .8, r) * (1. - smoothstep(.85, 1., r)); }
  else { float y = vUv.y * .5 + .5; a = smoothstep(.34, 0., abs(abs(vUv.x) - (.25 + .55 * y))) * (1. - y); }
  o = finishAdd(vec3(.7, .78, .9) * a * (1. - vK.y) * vK.z * .22);
}`;

const banksGlsl = `const vec4 BANK[${BANKS.length}] = vec4[](${BANKS.map(b => `vec4(${b[0].toFixed(2)}, ${b[2].toFixed(2)}, ${b[3].toFixed(4)}, ${b[4].toFixed(4)})`).join(', ')});\nconst float LAMP_Y = ${BANKS[0][1].toFixed(2)};\n`;

const GLARE_VS = banksGlsl + `
out vec2 vUv; flat out float vK;
void main() {
  vec4 b = BANK[gl_InstanceID]; vec2 g = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  vec3 c = vec3(b.x + b.z * .7, LAMP_Y, b.y + b.w * .7), to = uEye.xyz - c; float d = length(to); to /= d;
  float face = smoothstep(-.1, .7, dot(to, normalize(vec3(b.z, -.62, b.w))));
  vec3 rt = vec3(uView[0][0], uView[1][0], uView[2][0]), up = vec3(uView[0][1], uView[1][1], uView[2][1]);
  float size = (9. + d * .05) * (1. + .35 * uWx.x);
  vUv = g; vK = face * (.55 + .5 * uWx.y + .5 * uWx.x);
  gl_Position = uViewProj * vec4(c + to * 1.5 + (rt * g.x * 1.5 + up * g.y) * size, 1.);
}`;
const GLARE_FS = `
in vec2 vUv; flat in float vK; out vec4 o;
void main() {
  vec2 q = vUv; float r = length(q), edge = sat(1. - r); edge *= edge;
  float core = exp(-dot(q * vec2(4.2, 7.), q * vec2(4.2, 7.))) * .8, halo = exp(-r * 4.5) * .35;
  float ray = exp(-abs(q.y) * 38.) * exp(-abs(q.x) * 3.4) * .5 + exp(-abs(q.x * .8 + q.y) * 34. - r * 5.) * .22 + exp(-abs(q.x * .8 - q.y) * 34. - r * 5.) * .22;
  o = finishAdd(uFlood.rgb * (core + halo + ray) * edge * vK * GLARE);
}`;

const CONE_VS = banksGlsl + `
out vec2 vUv; out vec3 vP; flat out float vK;
void main() {
  vec4 b = BANK[gl_InstanceID >> 1]; float two = float(gl_InstanceID & 1), side = two * 2. - 1.; vec2 g = vec2(float(gl_VertexID & 1) * 2. - 1., gl_VertexID >> 1);
  vec3 A = vec3(b.x, LAMP_Y - .3, b.y), n = vec3(b.z, 0., b.w), t = vec3(b.w, 0., -b.z), B = A + n * (30. + 14. * two) + t * side * 11.; B.y = 1.;
  vec3 axis = B - A, p = A + t * side * 2. + axis * g.y, across = normalize(cross(axis, uEye.xyz - p));
  p += across * g.x * mix(2.4, 8.5, g.y);
  vUv = g; vP = p; vK = smoothstep(4., 16., distance(uEye.xyz, A + axis * .4));
  gl_Position = uViewProj * vec4(p, 1.);
}`;
const CONE_FS = `
in vec2 vUv; in vec3 vP; flat in float vK; out vec4 o;
void main() {
  float x = 1. - vUv.x * vUv.x, fall = exp(-vUv.y * 2.6) * smoothstep(.9, .3, vUv.y) * smoothstep(0., .05, vUv.y);
  float dust = .55 + .5 * vnoise(vP.xy * .16 + uEye.w * vec2(.12, .05)) + .25 * vnoise(vP.zy * .5 - uEye.w * .1);
  o = vec4(uFlood.rgb * x * x * fall * dust * vK * (.006 + .008 * uWx.y + .02 * uWx.x), 0.);
}`;

const PARTY_VS = `
out vec3 vC; out vec3 vP;
void main() {
  float id = float(gl_VertexID >> 2), a = hash11(id * .73 + 1.), b = hash11(id * .39 + 5.), c = hash11(id * .57 + 9.), T = uMood.z - .25 - a * 1.1;
  vec2 g = vec2(gl_VertexID & 1, (gl_VertexID >> 1) & 1) - .5;
  float lane = floor(b * 12.), u = fract(b * 12.);                 // zwölf Kanonen hinter der Bande
  vec3 p0 = lane < 8. ? vec3(-46. + lane * 12.2, 1., -38.4) : vec3(-57.4, 1., -26. + (lane - 8.) * 17.);
  vec3 v = lane < 8. ? vec3((u - .5) * 14., 4. + 13. * c * c, 3. + 11. * a) : vec3(3. + 11. * a, 4. + 13. * c * c, (u - .5) * 14.);
  float t = max(T, 0.), k = (1. - exp(-1.5 * t)) / 1.5, sink = 1.1 + .8 * a; vec3 p = p0 + v * k - vec3(0., sink * (t - k), 0.);
  p.xz += vec2(sin(t * 2.1 + id), cos(t * 1.7 + id * 1.3)) * .4 * min(t, 1.);
  float rest = step(p.y, .02); p.y = max(p.y, .02);
  float spin = (t * (4. + 7. * c)) * (1. - rest) + id; vec3 ax = normalize(vec3(sin(id), cos(id * 1.7), sin(id * 2.3))), s = normalize(cross(ax, vec3(0., 1., .01)));
  vec3 w = cross(ax, s), d = rest > .5 ? vec3(cos(id), 0., sin(id)) : s * cos(spin) + w * sin(spin), e = rest > .5 ? vec3(-sin(id), 0., cos(id)) : ax;
  float size = T < 0. || uMood.z > 14. ? 0. : max(1., distance(p, uEye.xyz) * uLens.y * 22.) * (1. - smoothstep(11., 14., uMood.z));
  p += (d * g.x * .065 + e * g.y * .11) * min(size, 2.2); float lit = .55 + .7 * abs(dot(normalize(cross(d, e)), uKeyDir.xyz));
  vC = (c < .42 ? vec3(.75, .012, .03) : c < .78 ? vec3(.8) : vec3(.85, .5, .06)) * lit; vP = p;
  gl_Position = size <= 0. ? vec4(2., 2., 2., 1.) : uViewProj * vec4(p, 1.);
}`;
const PARTY_FS = 'in vec3 vC; in vec3 vP; out vec4 o; void main() { o = finish(fogged(vC, vP), 1.); }';

const SMOKE_VS = `
out vec2 vUv; flat out vec4 vC; flat out vec2 vK;
void main() {
  float id = float(gl_InstanceID), flare = step(gl_InstanceID % 7 == 0 ? 0. : 1., 0.), src = mod(id, 9.), a = hash11(id * .61 + 2.), b = hash11(id * .47 + 6.);
  float T = uMood.z - .5 - src * .17, life = 3.4 + 2.5 * a, t = mod(max(T, 0.) + a * life, life), k = t / life, go = smoothstep(0., .6, T) * (1. - smoothstep(9., 13., T + a));
  if (T < a * life * .3) go = 0.;
  vec2 g = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  vec3 p = src < 6. ? vec3(-49. + src * 8.6 + hash11(src) * 4., 3.2 + mod(src, 3.) * 1.9, -43.5 - mod(src, 3.) * 3.4) : vec3(-63.5 - mod(src, 2.) * 3., 3.4 + mod(src, 2.) * 2., -22. + (src - 6.) * 21.);
  float size;
  if (flare > .5) { size = 1.5 * (.8 + .4 * hash11(floor(uEye.w * 24.) + id)); vC = vec4(vec3(1., .16, .1) * 7., 1.); go = step(0., T) * (1. - step(9. + a * 2., T)); }
  else { p += vec3(2.4 * k + (a - .5) * 2.5 * k, 7.5 * k * (.6 + .5 * b), 3. * k); size = 1. + 4.6 * sqrt(k); vC = vec4(mix(vec3(.55, .03, .04), vec3(.42), step(.55, hash11(src * 3.1))), .3 * (1. - k) * smoothstep(0., .1, k)); }
  vec3 rt = vec3(uView[0][0], uView[1][0], uView[2][0]), up = vec3(uView[0][1], uView[1][1], uView[2][1]); float r = b * 6.28 + t * .4;
  vec2 q = flare > .5 ? g : vec2(g.x * cos(r) - g.y * sin(r), g.x * sin(r) + g.y * cos(r));
  vUv = g; vK = vec2(flare, b * 40.); gl_Position = go <= 0. || uMood.z > 16. ? vec4(2., 2., 2., 1.) : uViewProj * vec4(p + (rt * q.x + up * q.y) * size, 1.); vC.a *= go;
}`;
const SMOKE_FS = `
in vec2 vUv; flat in vec4 vC; flat in vec2 vK; out vec4 o;
void main() {
  float r = length(vUv); if (r > 1.) discard;
  if (vK.x > .5) { o = finishAdd(vC.rgb * (exp(-r * r * 60.) * 1.6 + exp(-r * 4.) * .3) * (1. - r)); return; }
  float n = vnoise(vUv * 2.4 + vK.y) * .6 + vnoise(vUv * 6. + vK.y) * .4, a = vC.a * smoothstep(1., .25, r + (n - .5) * .7);
  o = finishPremul(vC.rgb * (.5 + .6 * n) * (.5 + .6 * uWx.z), a);
}`;

const AMOUNT = [
  { near: 900, far: 1100, splash: 240, party: 260, smoke: 24 }, { near: 2000, far: 3000, splash: 600, party: 700, smoke: 40 },
  { near: 5000, far: 8000, splash: 1500, party: 1600, smoke: 64 }, { near: 7000, far: 14000, splash: 2600, party: 3200, smoke: 90 },
];

export class Weather {
  constructor(ctx) { this.ctx = ctx; this.vao = ctx.glx.vao([]); this.quads = ctx.glx.vao([], ctx.glx.quadIndex()); }
  load(tier) {
    const { glx } = this.ctx, o = { tier, light: true, defines: { GLARE: tier >= 2 ? '.55' : '.4' } };
    return {
      glare: glx.program('glare', GLARE_VS, GLARE_FS, o), rain: glx.program('rain', RAIN_VS, RAIN_FS, o), splash: glx.program('splash', SPLASH_VS, SPLASH_FS, o),
      party: glx.program('party', PARTY_VS, PARTY_FS, o), smoke: glx.program('smoke', SMOKE_VS, SMOKE_FS, o), cone: tier >= 3 ? glx.program('cone', CONE_VS, CONE_FS, o) : null,
    };
  }
  prepare(tier) { this.load(tier); }
  warm(tier) {
    const P = this.load(tier), { vao, quads } = this, S = this.ctx.gl.UNSIGNED_SHORT, list = [[P.glare, STATE.add, vao, 0], [P.rain, STATE.add, quads, S],
      [P.splash, STATE.add, quads, S], [P.party, STATE.double, quads, S], [P.smoke, STATE.premul, vao, 0]];
    if (P.cone) list.push([P.cone, STATE.add, vao, 0]); return list;
  }
  setTier(tier) { this.prog = this.load(tier); this.amount = AMOUNT[tier]; }
  strip(n) { const { glx } = this.ctx; glx.drawArraysInstanced(glx.gl.TRIANGLE_STRIP, 4, n); }

  drawOpaque(view) {
    if (view.goalAge > 14 || !this.prog.party.use()) return;
    this.ctx.glx.apply(STATE.double); this.ctx.glx.bindVao(this.quads); this.ctx.glx.drawQuads(0, this.amount.party);
  }
  drawTransparent(view) {
    const { glx } = this.ctx, { gl } = glx, P = this.prog, A = this.amount;
    glx.bindVao(this.vao);
    if (P.cone && view.roofish && P.cone.use()) { glx.apply(STATE.add); this.strip(BANKS.length * 2); }
    if (view.goalAge < 16 && P.smoke.use()) { glx.apply(STATE.premul); this.strip(A.smoke); }
    if (view.roof && P.glare.use()) { glx.apply(STATE.add); this.strip(BANKS.length); }
    if (view.wet < .5) return;
    glx.bindVao(this.quads);
    const { eye, dir, look, dist } = view;
    if (dist < 40 && P.splash.use()) {
      glx.apply(STATE.add); gl.uniform4f(P.splash.u.uMid, look.x, look.z, dist < 9 ? 6.5 : 13, 1 - Math.min(1, Math.max(0, (dist - 20) / 20))); glx.drawQuads(0, A.splash * 2);
    }
    if (!P.rain.use()) return; const u = P.rain.u;
    glx.apply(STATE.add);
    gl.uniform3f(u.uBox, 20, 11, 20); gl.uniform3f(u.uMid, eye.x + dir.x * 8, Math.max(5.5, eye.y + dir.y * 8), eye.z + dir.z * 8); gl.uniform1f(u.uGain, 1.5); glx.drawQuads(0, A.near);
    gl.uniform3f(u.uBox, 74, 26, 74); gl.uniform3f(u.uMid, look.x, 13, look.z); gl.uniform1f(u.uGain, .8); glx.drawQuads(0, A.far);
  }
}
