// Nachbearbeitung für Stufe 2 und 3: Überstrahlen, Umgebungsverdeckung (nur 3), Tiefenschärfe, Tonwertkurve, Farbstimmung, Schärfen beim Hochrechnen.
// Stufe 0 und 1 zeichnen direkt auf die Leinwand; dort gibt es nur overlay() für Verletzung und Zeitlupe.
import { STATE, UNIT } from './gl.js';
import { MOBILE } from './quality.js';
import { FULLSCREEN_VS, TONE_GLSL } from './shaders.js';

const SRC = UNIT.OWN, LEVELS = 6;

// Verkleinern mit fünf Griffen; die erste Stufe dämpft einzelne grelle Punkte, damit nichts flimmert
const DOWN_FS = `
in vec2 vUv; out vec4 o; uniform sampler2D uSrc; uniform vec3 uStep;       // z: erste Stufe
vec3 pick(vec2 d) {
  vec3 c = texture(uSrc, vUv + d * uStep.xy).rgb;
  if (uStep.z > .5) { float l = max(c.r, max(c.g, c.b)), k = max(l - .85, 0.); c *= k * k / (k + .6) / max(l, 1e-3); c /= 1. + l * .12; }
  return c;
}
void main() { o = vec4(pick(vec2(0.)) * .25 + (pick(vec2(-1., -1.)) + pick(vec2(1., -1.)) + pick(vec2(-1., 1.)) + pick(vec2(1., 1.))) * .1875, 1.); }`;
const UP_FS = `
in vec2 vUv; out vec4 o; uniform sampler2D uSrc; uniform vec3 uStep;       // z: Gewicht
void main() {
  vec2 s = uStep.xy; vec3 c = texture(uSrc, vUv).rgb * 4.;
  c += (texture(uSrc, vUv + vec2(-s.x, 0.)).rgb + texture(uSrc, vUv + vec2(s.x, 0.)).rgb + texture(uSrc, vUv + vec2(0., s.y)).rgb + texture(uSrc, vUv - vec2(0., s.y)).rgb) * 2.;
  c += texture(uSrc, vUv + s).rgb + texture(uSrc, vUv - s).rgb + texture(uSrc, vUv + vec2(s.x, -s.y)).rgb + texture(uSrc, vUv + vec2(-s.x, s.y)).rgb;
  o = vec4(c / 16. * uStep.z, 0.);
}`;

const COC_GLSL = `
uniform sampler2D uDepth; uniform vec3 uDof;                               // Abstand der Schärfe, Stärke, größter Radius (Anteil der Höhe)
float depthAt(vec2 uv) { float z = textureLod(uDepth, uv, 0.).r * 2. - 1.; return uProj[3][2] / (z + uProj[2][2]); }
float spin(vec2 p) { return 6.2832 * fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
float coc(float z) { float c = (z - uDof.x) / z; return clamp(sign(c) * max(0., abs(c) - .05) * 1.7, -1., 1.) * uDof.y; }
`;
const DOF_FS = COC_GLSL + `
in vec2 vUv; out vec4 o; uniform sampler2D uSrc;
void main() {
  // jeder Bildpunkt dreht die Spirale anders; das Mischbild mittelt je 4 x 4 davon, sonst sieht man in Lichtern die einzelnen Griffe
  float z0 = depthAt(vUv), c0 = abs(coc(z0)), R = uDof.z, sum = 1., near = 0., turn = spin(gl_FragCoord.xy); vec3 col = min(textureLod(uSrc, vUv, 0.).rgb, vec3(9.));
  vec2 asp = vec2(uRes.y * uRes.z, 1.);
  for (int i = 1; i <= TAPS; i++) {
    float r = sqrt(float(i) / float(TAPS)), a = float(i) * 2.39996 + turn; vec2 uv = vUv + vec2(cos(a), sin(a)) * r * R * asp;
    float z = depthAt(uv), s = coc(z), c = abs(s); if (z > z0 + .15) c = min(c, c0);
    float w = smoothstep(r - .12, r + .12, c); if (z < z0 - .15) w *= sat(c * 6.);   // scharfe Figuren bluten nicht in den Hintergrund
    col += min(textureLod(uSrc, uv, 0.).rgb, vec3(9.)) * w; sum += w; if (s < 0.) near += w;
  }
  o = vec4(col / sum, sat(near / float(TAPS) * 3.));       // Alpha: nur was von vorn über den Rand läuft, die eigene Unschärfe kennt das Mischbild
}`;

// Umgebungsverdeckung in halber Auflösung: Falten, Achseln, Fugen, Füße im Gras. Rot Helligkeit, Grün Tiefe für das Mischen
const AO_FS = COC_GLSL + `
in vec2 vUv; out vec4 o;
vec3 place(vec2 uv) { float z = depthAt(uv); return vec3((uv * 2. - 1.) * z / vec2(uProj[0][0], uProj[1][1]), -z); }
void main() {
  vec3 p = place(vUv); float z = -p.z; if (z > 120.) { o = vec4(1., z, 0., 1.); return; }
  // Ableitungen von der Seite mit dem kleineren Sprung, damit Umrisse sauber bleiben
  vec2 px = uRes.zw * 1.5; vec3 r = place(vUv + vec2(px.x, 0.)) - p, l = p - place(vUv - vec2(px.x, 0.)), u = place(vUv + vec2(0., px.y)) - p, d = p - place(vUv - vec2(0., px.y));
  vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
  float R = min(.16, .4 * uProj[1][1] * .5 / z), turn = spin(gl_FragCoord.xy), sum = 0.; vec2 asp = vec2(uRes.y * uRes.z, 1.);
  for (int i = 0; i < 10; i++) {
    float k = (float(i) + .5) / 10., a = float(i) * 2.39996 + turn; vec3 v = place(vUv + vec2(cos(a), sin(a)) * k * R * asp) - p; float dd = dot(v, v);
    sum += max(0., dot(v, n) - .004 - z * .0012) / (dd + .012) * smoothstep(.36, .04, dd);
  }
  o = vec4(max(0., 1. - sum * .105), z, 0., 1.);
}`;

const FINAL_FS = TONE_GLSL + COC_GLSL + `
in vec2 vUv; out vec4 o; uniform sampler2D uSrc, uBloom, uSoft, uAo; uniform vec4 uEnd;     // Verletzung, Zeitlupe, Schärfen, Überstrahlen
void main() {
  vec2 px = uRes.zw, q = vUv - .5; vec3 c = textureLod(uSrc, vUv, 0.).rgb;
  // leichtes Nachschärfen, begrenzt durch die Nachbarn: gleicht kleinere Auflösung aus
  vec3 a = textureLod(uSrc, vUv + vec2(px.x, 0.), 0.).rgb, b = textureLod(uSrc, vUv - vec2(px.x, 0.), 0.).rgb;
  vec3 d = textureLod(uSrc, vUv + vec2(0., px.y), 0.).rgb, e = textureLod(uSrc, vUv - vec2(0., px.y), 0.).rgb;
  vec3 lo = min(c, min(min(a, b), min(d, e))), hi = max(c, max(max(a, b), max(d, e)));
  c = clamp(c + (c - (a + b + d + e) * .25) * uEnd.z, lo, hi);
  if (uEnd.y > .01) {
    vec2 sh = q * dot(q, q) * .012 * uEnd.y; c.r = mix(c.r, textureLod(uSrc, vUv - sh, 0.).r, .8 * uEnd.y); c.b = mix(c.b, textureLod(uSrc, vUv + sh, 0.).b, .8 * uEnd.y);
  }
#if TIER >= 3
  {
    float z = depthAt(vUv), sum = 0., all = 1e-4;
    for (int i = 0; i < 4; i++) { vec2 s = textureLod(uAo, vUv + px * 2. * (vec2(i & 1, i >> 1) * 2. - 1.), 0.).rg; float w = 1. / (.02 + abs(s.g - z) / z); sum += s.r * w; all += w; }
    c *= sum / all;
  }
#endif
  if (uDof.y > .01) {
    vec4 s = vec4(0.); for (int i = 0; i < 4; i++) s += texture(uSoft, vUv + px * 2. * (vec2(i & 1, i >> 1) * 2. - 1.)) * .25;
    c = mix(c, s.rgb, max(s.a, sat(abs(coc(depthAt(vUv))) * 3.)));
  }
  c += texture(uBloom, vUv).rgb * uEnd.w;
  c = grade(tonemap(c));
  float v = dot(q * vec2(1., .9), q); c *= 1. - v * (.42 + .3 * uEnd.y);
  c = mix(c, c * vec3(1., .3, .26) + vec3(.16, 0., 0.), sat(uEnd.x * smoothstep(.1, .55, v * 1.6)));
  c = encode(c);
  float n = hash12(gl_FragCoord.xy + fract(uEye.w) * 311.) - .5; c += n * (.006 + .016 * uEnd.y);
  o = vec4(c, 1.);
}`;

const OVER_FS = `
in vec2 vUv; out vec4 o; uniform vec4 uEnd;
void main() {
  vec2 q = vUv - .5; float v = dot(q * vec2(1., .9), q), h = sat(uEnd.x * smoothstep(.1, .55, v * 1.6)) * .75, d = sat(v * (.4 + .6 * uEnd.y));
  float a = h + d * (1. - h); o = vec4(vec3(.3, 0., 0.) * h / max(a, .001), a);
}`;

export class Post {
  constructor(ctx) { this.ctx = ctx; this.scene = null; this.chain = []; this.soft = this.half = this.shade = null; }
  load(tier) {
    const { glx } = this.ctx, o = (more = {}) => ({ tier, samplers: { uSrc: SRC, uBloom: SRC + 1, uSoft: SRC + 2, uDepth: SRC + 3, uAo: SRC + 4 }, ...more });
    if (tier < 2) return { over: glx.program('overlay', FULLSCREEN_VS, OVER_FS, o()) };
    return {
      down: glx.program('bloom-down', FULLSCREEN_VS, DOWN_FS, o()), up: glx.program('bloom-up', FULLSCREEN_VS, UP_FS, o()),
      dof: glx.program('dof', FULLSCREEN_VS, DOF_FS, o({ defines: { TAPS: tier >= 3 ? 40 : 18 } })), ao: tier >= 3 ? glx.program('ao', FULLSCREEN_VS, AO_FS, o()) : null, final: glx.program('final', FULLSCREEN_VS, FINAL_FS, o()),
    };
  }
  prepare(tier) { this.load(tier); }
  warm(tier) {
    const P = this.load(tier), S = STATE.screen; if (tier < 2) return [[P.over, OVER, null, 0]];
    return [[P.down, S, null, 0, 'half'], [P.up, ADD, null, 0, 'half'], [P.dof, S, null, 0, 'soft'], [P.final, S, null, 0, 'canvas'], ...(P.ao ? [[P.ao, S, null, 0, 'soft']] : [])];
  }
  /** Formate der Zeichenziele: scene mit Mehrfachabtastung, half (auch Überstrahlen), soft (Tiefenschärfe) */
  sample(kind, w, h = w) {
    const { glx } = this.ctx, { gl } = glx, fmt = glx.caps.hdr ? gl.R11F_G11F_B10F : gl.RGBA16F;
    if (kind !== 'scene') return glx.target({ w, h, internal: kind === 'soft' ? gl.RGBA16F : fmt });
    const most = gl.getInternalformatParameter(gl.RENDERBUFFER, fmt, gl.SAMPLES)?.[0] ?? 0;
    return glx.target({ w, h, internal: fmt, depth: true, samples: Math.min(MOBILE ? 2 : 4, most) });
  }
  setTier(tier) { this.prog = this.load(tier); this.tier = tier; if (tier < 2 || !this.ctx.glx.caps.halfFloat) this.free(); else this.w = 0; }
  free() { const { glx } = this.ctx; glx.dispose(this.scene); this.chain.forEach(t => glx.dispose(t)); glx.dispose(this.soft); glx.dispose(this.half); glx.dispose(this.shade); this.scene = this.soft = this.half = this.shade = null; this.chain = []; this.w = 0; }

  /** Zeichenziel für die Szene in der gewünschten Auflösung */
  target(w, h) {
    if (this.scene && this.w === w && this.h === h) return this.scene;
    this.free(); this.w = w; this.h = h;
    this.scene = this.sample('scene', w, h);
    for (let i = 1; i <= LEVELS; i++) this.chain.push(this.sample('half', Math.max(2, w >> i), Math.max(2, h >> i)));
    this.half = this.sample('half', w >> 1, h >> 1); this.soft = this.sample('soft', w >> 1, h >> 1); if (this.tier >= 3) this.shade = this.sample('soft', w >> 1, h >> 1);
    return this.scene;
  }

  bloom() {
    const { glx } = this.ctx, { gl } = glx, { down, up } = this.prog, C = this.chain;
    if (!down.use()) return; glx.apply(STATE.screen);
    for (let i = 0; i < C.length; i++) {
      const s = i ? C[i - 1] : this.scene; glx.bindTarget(C[i]); glx.bindTexture(SRC, s.tex);
      gl.uniform3f(down.u.uStep, 1.2 / s.w, 1.2 / s.h, i ? 0 : 1); glx.fullscreen();
    }
    if (!up.use()) return; glx.apply(ADD);
    for (let i = C.length - 2; i >= 0; i--) { const s = C[i + 1]; glx.bindTarget(C[i]); glx.bindTexture(SRC, s.tex); gl.uniform3f(up.u.uStep, 1 / s.w, 1 / s.h, .82); glx.fullscreen(); }
  }

  /** width, height: Leinwand */
  run(frame, width, height, sharpen) {
    const { glx } = this.ctx, { gl } = glx, { dof, ao, final } = this.prog, amount = frame.dof ? frame.dof.amount : 0, soft = amount > .01 && dof.ready;
    glx.resolve(this.scene, soft || !!ao); this.bloom(); glx.apply(STATE.screen);
    if (ao?.use()) { glx.bindTarget(this.shade); glx.bindTexture(SRC + 3, this.scene.depthTex); glx.fullscreen(); }
    if (soft && dof.use()) {
      if (this.prog.down.use()) {                           // erst verkleinern, dann streuen: keine Muster in feinen Linien
        glx.bindTarget(this.half); glx.bindTexture(SRC, this.scene.tex); gl.uniform3f(this.prog.down.u.uStep, .75 / this.w, .75 / this.h, 0); glx.fullscreen();
      }
      dof.use(); glx.bindTarget(this.soft); glx.bindTexture(SRC, this.half.tex); glx.bindTexture(SRC + 3, this.scene.depthTex);
      gl.uniform3f(dof.u.uDof, frame.dof.focus, amount, this.tier >= 3 ? .016 : .012); glx.fullscreen();
    }
    glx.bindTarget(null, width, height);
    if (!final.use()) return;
    glx.bindTexture(SRC, this.scene.tex); glx.bindTexture(SRC + 1, this.chain[0].tex); glx.bindTexture(SRC + 2, this.soft.tex);
    glx.bindTexture(SRC + 3, this.scene.depthTex); if (ao) glx.bindTexture(SRC + 4, this.shade.tex);
    gl.uniform3f(final.u.uDof, frame.dof ? frame.dof.focus : 1, soft ? amount : 0, 0);
    gl.uniform4f(final.u.uEnd, frame.hurt || 0, frame.slow || 0, sharpen, .13); glx.fullscreen();
  }
  overlay(frame) {
    const { over } = this.prog; if (!over?.use()) return; const { glx } = this.ctx;
    glx.apply(OVER); glx.gl.uniform4f(over.u.uEnd, frame.hurt || 0, frame.slow || 0, 0, 0); glx.fullscreen();
  }
}
const ADD = { ...STATE.screen, blend: 'add' }, OVER = { ...STATE.screen, blend: 'alpha' };
