// Rasen: Farbe aus Grastextur, einmalig berechneter Zustandskarte (Abnutzung, Pfützen, Farbflecken), Mähmuster mit Blickrichtung,
// rechnerisch gezeichneten Linien sowie Blut und Schlamm aus der Bodenkarte. In Nahaufnahmen stehen echte Halme.
import { ground } from '../core/ground.js';
import { ADS_GLSL } from './ads.js';
import { FULLSCREEN_VS } from './shaders.js';
import { STATE, UNIT } from './gl.js';

const UV = '(w + vec2(57.5, 38.5)) / vec2(115., 77.)';
const TEX = { grass: UNIT.OWN, normal: UNIT.OWN + 1 };

const TURF_GLSL = `
/** Anteil einer Linie (halbe Breite w, Abstand d) an einem Bildpunkt mit halber Kantenlänge f */
float cov(float d, float w, float f) { return sat((min(d + f, w) - max(d - f, -w)) / (2. * f)); }
float upto(float v, float hi, float f) { return sat((hi - v) / (2. * f) + .5); }
float pitchLines(vec2 p, vec2 f) {
  const float w = .06; vec2 q = abs(p); float l;
  l = max(cov(q.x - 52.5, w, f.x) * upto(q.y, 34.06, f.y), cov(q.y - 34., w, f.y) * upto(q.x, 52.56, f.x));
  l = max(l, cov(p.x, w, f.x) * upto(q.y, 34., f.y));
  float c = length(p), fc = dot(q / max(c, .01), f);
  l = max(l, max(cov(c - 9.15, w, fc), cov(c, .13, fc)));
  if (q.x > 30.) {
    l = max(l, max(cov(q.x - 36., w, f.x) * upto(q.y, 20.22, f.y), cov(q.y - 20.16, w, f.y) * upto(-q.x, -35.94, f.x) * upto(q.x, 52.5, f.x)));
    l = max(l, max(cov(q.x - 47., w, f.x) * upto(q.y, 9.22, f.y), cov(q.y - 9.16, w, f.y) * upto(-q.x, -46.94, f.x) * upto(q.x, 52.5, f.x)));
    vec2 s = vec2(q.x - 41.5, p.y); float r = length(s), fr = dot(abs(s) / max(r, .01), f);
    l = max(l, max(cov(r, .12, fr), cov(r - 9.15, w, fr) * upto(q.x, 36., f.x)));
    vec2 k = q - vec2(52.5, 34.); float e = length(k), fe = dot(abs(k) / max(e, .01), f);
    l = max(l, cov(e - 1., w, fe) * step(k.x, 0.) * step(k.y, 0.));
  }
  return l;
}
/** Richtung, in die der Mäher die Halme gelegt hat: Bahnen quer zum Feld, schwächer auch längs */
vec2 mowLean(vec2 p, float f) {
  p += (vec2(vnoise(p.yx * .55), vnoise(p * .5 + 4.)) - .5) * .16;            // kein Platzwart fährt wie am Lineal
  float a = sin(p.x * PI / 5.25), b = sin((p.y + 34.) * PI / 6.8), k = .05 + f * .6;
  return vec2(.34 * smoothstep(-k, k, b) - .17, 2. * smoothstep(-k, k, a) - 1.);
}
vec3 turfBase(float tone) { return mix(vec3(.036, .074, .021), vec3(.064, .1, .034), tone); }
/** die Masten leuchten die Mitte heller aus als die Ränder, nachts deutlicher */
float poolLight(vec2 p) { p /= vec2(56., 38.); return mix(1.08, mix(.7, .52, uWx.y), smoothstep(.1, 1.3, dot(p, p))); }
const vec3 SOIL = vec3(.066, .05, .028);
`;

// ---- Zustandskarte: R Helligkeitsflecken, G Abnutzung, B stehendes Wasser, A Farbton ----
const MAP_FS = `
in vec2 vUv; out vec4 o;
void main() {
  vec2 w = vUv * vec2(115., 77.) - vec2(57.5, 38.5), q = abs(w);
  vec2 g = (q - vec2(50., 0.)) * vec2(.35, .22), pen = (q - vec2(41.5, 0.)) * .8;
  float zone = exp(-dot(g, g)) + .5 * exp(-dot(w, w) * .02) + .35 * exp(-dot(pen, pen)) + .22 * exp(-pow((q.y - 34.6) * 1.4, 2.));
  float worn = clamp(zone * (.35 + .9 * vnoise(w * 1.7)) * vnoise(w * .6 + 9.) * 1.35, 0., .75);
  worn *= .55 + .9 * vnoise(w * 5.1);
  float pud = vnoise(w * .33 + 3.7) * .52 + vnoise(w * .95 + 5.) * .34 + vnoise(w * 2.7) * .14 + worn * .12;
  float mac = vnoise(w * .12) * .34 + vnoise(w * .45 + 7.) * .22 + vnoise(w * 1.6 + 2.) * .16 + vnoise(w * 4.3 + 5.) * .14 + vnoise(w * 9.7 + 8.) * .14;
  float tone = vnoise(w * .22 + 31.) * .6 + vnoise(w * 1.1 + 13.) * .4;
  o = vec4(mac, worn, smoothstep(.69, .9, pud), tone);
}`;

// ---- Ersatz für die Grastextur: aus einigen tausend gezeichneten Halmen, kachelbar ----
const SPLAT_VS = `
uniform vec2 uShift; out vec3 vCol; out vec3 vNrm; out float vEdge;
void main() {
  float id = float(gl_InstanceID), h = hash11(id * 1.31 + .7), k = id / 16000.;
  vec2 p = hash22(vec2(id, 7.3)); float a = 6.2832 * hash11(id * .77 + 3.1), len = .014 + .026 * h, wd = .0013 + .0012 * hash11(id + 9.);
  vec2 d = vec2(cos(a), sin(a)), s = vec2(-d.y, d.x);
  float t = gl_VertexID == 2 ? 1. : 0., e = gl_VertexID == 0 ? -1. : gl_VertexID == 1 ? 1. : 0.;
  p += d * t * len + s * e * wd;
  float shade = mix(.35, 1.1, k) * (.72 + .5 * h);
  vCol = mix(vec3(.17, .33, .075), vec3(.32, .42, .13), hash11(id * 3.7)) * shade * (.75 + .5 * t);
  vNrm = normalize(vec3(s * (h - .5) * 1.6 + d * .35, 1.)); vEdge = e;
  gl_Position = vec4((p + uShift) * 2. - 1., 0., 1.);
}`;
const SPLAT_FS = `
in vec3 vCol; in vec3 vNrm; in float vEdge;
layout(location = 0) out vec4 a; layout(location = 1) out vec4 b;
void main() { a = vec4(vCol * (1. - .3 * abs(vEdge)), 1.); b = vec4(vNrm * .5 + .5, 1.); }`;

const PITCH_VS = `
uniform sampler2D uGrass; out vec3 vP; flat out vec3 vMean;
void main() {
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  vP = vec3(c.x * 61., 0., c.y * 42.); vMean = max(textureLod(uGrass, vec2(.5), 12.).rgb, .01);
  gl_Position = uViewProj * vec4(vP, 1.);
}`;

const PITCH_FS = ADS_GLSL + TURF_GLSL + `
in vec3 vP; flat in vec3 vMean; out vec4 o;
uniform sampler2D uTurf, uGround, uGrass, uGrassN;

#if TIER >= 1
vec2 ripple(vec2 p) {
  vec2 g = vec2(0.);
  for (int k = 0; k < 2; k++) {
    vec2 q = p * (k == 0 ? 5.3 : 8.1) + float(k) * 7.3, c = floor(q);
    float h = hash12(c), t = uEye.w * 1.7 + h * 9., n = floor(t), f = t - n;
    vec2 e = q - c - .5 - (hash22(c + n) - .5) * .4; float r = length(e), d = r - f * .5;
    g += e / max(r, .01) * sin(d * 40.) * exp(-d * d * 150.) * (1. - f) * smoothstep(.5, .4, r);
  }
  return g;
}
/** nie null, Vorzeichen bleibt */
float apart(float v) { return abs(v) < 1e-3 ? (v < 0. ? -1e-3 : 1e-3) : v; }
/** Spiegelbild der LED-Banden: Strahl bis zur nächsten Bandenebene verfolgen, nach oben auslaufend */
vec3 boardGlow(vec3 P, vec3 R, float rough) {
  float tz = ((R.z < 0. ? -37.6 : 37.6) - P.z) / apart(R.z), tx = ((R.x < 0. ? -56.6 : 56.6) - P.x) / apart(R.x);
  float t = min(tz, tx); vec3 h = P + R * t; float spread = .2 + rough * t * .42;
  float fall = smoothstep(1. + spread, .6, h.y) / (1. + spread * .55);
  float m = tz < tx ? (R.z < 0. ? h.x + 56.6 : 245. - h.x) : (R.x > 0. ? 151. + h.z : 339. - h.z);
  return adColor(m, .5, 3.5 + rough * 4.) * fall;
}
/** Flutlichtbänke im nassen Gras: senkrecht lang gezogene Lichtbahnen, jede unter ihrer Bank */
vec3 lampStreaks(vec3 P, vec3 R, float rough) {
  float tz = ((R.z < 0. ? -46.7 : 46.7) - P.z) / apart(R.z), tx = ((R.x < 0. ? -65.7 : 65.7) - P.x) / apart(R.x);
  bool z = tz < tx; float t = min(tz, tx); vec3 h = P + R * t;
  float a = z ? h.x / 14.514 : h.z / 15.9 + .5, d = abs(fract(a + .5) - .5) * 15., soft = .5 + rough * 6.;
  float tall = (h.y - 33.4) / (1.4 + rough * 46.);
  return uFlood.rgb * (1. - smoothstep(4.4 - soft, 4.4 + soft, d)) * exp(-tall * tall) / (1. + rough * 7.);
}
/** Farbe der Ränge im Wasser: Heimfarben links, Gästefarben rechts */
vec3 crowdMirror(vec3 P, vec3 R) {
  vec3 far = P + R * 45.; vec3 c = mix(vec3(.2, .09, .09), uFans1.rgb * .4 + uFans2.rgb * .3, smoothstep(0., 16., far.x));
  return c * uWx.z * .5 * smoothstep(.62, .45, R.y) * (.6 + .4 * vnoise(vec2(atan(R.z, R.x) * 60., R.y * 40.)));
}
#endif

#define PUD_DARK (TIER < 1 ? .2 : .5)
void main() {
  vec2 w = vP.xz, muv = ${UV}; vec3 V = uEye.xyz - vP; float dist = length(V); V /= dist;
  vec2 foot = .5 * (abs(dFdx(w)) + abs(dFdy(w))) + .002; float px = max(foot.x, foot.y);
  float wet = uWx.x;
  vec4 map = texture(uTurf, muv); vec2 st = texture(uGround, muv).rg;
  vec3 g1 = texture(uGrass, w * .42).rgb / vMean;
#if TIER >= 1
  vec3 g2 = texture(uGrass, vec2(w.y - w.x * .3, w.x + w.y * .3) * .137 + .37).rgb / vMean;
  vec3 g = mix(g1, g2, .3 + .3 * smoothstep(8., 45., dist));
#else
  vec3 g = g1;
#endif
  float lum = luma(g), brk = clamp(lum, .2, 1.8), inside = 1. - smoothstep(-.02, .02, max(abs(w.x) - 55.6, abs(w.y) - 36.6));

  // Halme, die vom Betrachter weg liegen, glänzen hell; die anderen zeigen ihre dunkle Unterseite
  vec2 lean = mowLean(w, px);
  float sheen = -dot(lean, V.xz);
  vec3 turf = turfBase(sat(map.a * 1.1 - .1 + sheen * .22)) * (.55 + .9 * map.r) * (1. + .2 * sheen) * mix(vec3(lum), g, .55);
  turf = mix(turf, SOIL * (.55 + .5 * lum), sat(map.g * 1.15 * (1.5 - .5 * brk)));

  float line = pitchLines(w + (vnoise(w * 34.) - .5) * .013 * step(px, .03), foot) * inside;
  turf = mix(turf, vec3(.6, .63, .6) * (.62 + .38 * min(lum, 1.5)), line * .93 * smoothstep(-.1, .5, lum));
  float mud = 0., pud = 0., blood = 0.;
  if (st.g + wet > .01) {
    float edge = 1.3 - .5 * brk;
    mud = sat((st.g * 1.1 + map.g * 1.15 * wet) * edge) * inside * mix(.55, 1., wet);
    // aus der Ferne laufen die Pfützen weich aus, nah stehen sie zwischen den Halmen
    float far = smoothstep(10., 45., dist);
    pud = smoothstep(.36, .95 + .25 * far, map.b * (1.3 - .35 * brk * (1. - far)) + mud * .12) * inside * wet * (1. - .3 * far);
    turf *= 1. - .3 * wet;
    turf = mix(turf, vec3(.058, .043, .022) * (.55 + .5 * lum), smoothstep(.14, .6, mud) * .92) * (1. - PUD_DARK * pud);   // unter Wasser ist alles dunkel, ohne Spiegelung (Stufe 0) nur wenig
  }
  if (st.r > .01) {
    // unregelmäßiger Rand: zwischen den Halmen sickert es zuerst ein
    float n = vnoise(w * 23.) * .6 + vnoise(w * 71.) * .4;
    blood = smoothstep(.28, .62, st.r * (1.25 - .3 * brk) - (n - .5) * .55);
    turf = mix(turf, vec3(.075, .0022, .003) * (.5 + .4 * lum), blood * .92);
  }
  // Kunststoffstreifen zwischen Rasen und Bande
  turf = mix(vec3(.022, .042, .03) * (.85 + .3 * vnoise(w * 9.)), turf, inside);

  float rough = mix(mix(.92, .8, wet), mix(.55, .34, blood), max(smoothstep(.12, .6, mud) * wet, blood));   // die Spiegelung der Pfützen kommt weiter unten dazu
  vec3 N = vec3(0., 1., 0.);
#if TIER >= 1
  vec2 n = texture(uGrassN, w * .42).xy * 2. - 1.;
  n *= (1. - smoothstep(8., 45., dist)) * .8 * inside * (1. - .6 * line);
  if (pud > .01) n = mix(n, dist < 34. ? ripple(w) * .16 * (1. - smoothstep(14., 34., dist)) : vec2(0.), pud);
  N = normalize(vec3(n.x, 1., -n.y));
#endif
  vec3 c = shade(vP, N, V, turf, rough, mix(.01, .018, max(wet, blood)), 1.);
#if TIER >= 1
  // Nässe: lang gezogene Spiegelungen von Flutlicht und Banden
  if (wet > .01) {
    vec3 R = reflect(-V, normalize(mix(N, vec3(0., 1., 0.), .55))); float fr = .05 + .95 * pow(1. - max(V.y, 0.), 4.);
    float gloss = mix(.1 * inside + .05, .85, pud) * (1. - .7 * mud * (1. - pud)) * wet;
    float glitter = .35 + 1.3 * vnoise(vec2(w.x * 17., w.y * 6.)) * mix(1., lum, .7), r2 = mix(.42, .1, pud);
    vec3 mirror = boardGlow(vP, R, r2) * .95 + crowdMirror(vP, R) + mix(uHorizon.rgb, uZenith.rgb, .5) * smoothstep(.55, .8, R.y) + uAmbUp.rgb * .5 * pud;   // Wasser fängt auch das Streulicht
    c = c * (1. - fr * gloss * .5) + (mirror * mix(glitter, 1., pud) * fr + min(lampStreaks(vP, R, r2) * mix(glitter * .42, 1., pud) * (.3 + .7 * fr), vec3(mix(.5, .9, pud)))) * gloss;
  }
#if TIER >= 2
  else { vec3 R = reflect(-V, vec3(0., 1., 0.)); float fr = pow(1. - max(V.y, 0.), 5.); c += boardGlow(vP, R, .5) * fr * .1; }
#endif
#endif
  c *= poolLight(w); o = finish(fogged(c, vP), 1.);
}`;

const BLADE_VS = TURF_GLSL + `
layout(location = 0) in vec4 aBlade;
uniform vec3 uPatch; uniform vec2 uSize; uniform sampler2D uTurf, uGround;
out vec3 vCol; flat out vec3 vBase; out vec3 vN; flat out float vGloss;
void main() {
  float S = uPatch.z, r = aBlade.w, turn = aBlade.z * 6.2832;
  vec2 off = mod(aBlade.xy * S - uPatch.xy, S) - S * .5, w = uPatch.xy + off;
  float t = float(gl_VertexID >> 1) * .5, sideK = gl_VertexID == 4 ? 0. : float(gl_VertexID & 1) * 2. - 1.;
  float rim = length(off) / (S * .5), h = (.02 + .024 * r) * uLens.w * uSize.y;
  vec2 muv = ${UV}; vec4 map = textureLod(uTurf, muv, 0.); vec2 st = textureLod(uGround, muv, 0.).rg;
  float inside = step(max(abs(w.x) - 55.6, abs(w.y) - 36.6), 0.);
  float worn = map.g, mud = sat((st.g * 1.1 + worn * 1.15 * uWx.x) * (.7 + .6 * fract(r * 31.)));
  h *= (1. - smoothstep(.5, 1., rim)) * (1. - worn * .9) * (1. - .8 * smoothstep(.2, .6, mud)) * inside;
  vec2 lean = mowLean(w, 0.);
  float gust = sin(uEye.w * 1.7 + w.x * .6 + w.y * .35) * .1 + sin(uEye.w * 4.3 + w.x * 2.1 + r * 6.) * .05;
  vec2 bend = vec2(sin(r * 40.), cos(r * 70.)) * .5 + lean * vec2(1., .42) + gust;
  vec2 across = vec2(cos(turn), sin(turn));
  vec3 p = vec3(w.x, 0., w.y);
  p.xz += across * sideK * uSize.x * (1. - t * .45) + bend * h * t * t; p.y = h * t;
  float sheen = -dot(lean, normalize(uEye.xyz - p).xz), line = pitchLines(w, vec2(.012));
  vec3 c = turfBase(sat(map.a * 1.1 - .1 + sheen * .22 + (fract(r * 13.) - .5) * .5)) * (.55 + .9 * map.r) * (1. + .2 * sheen);
  c = mix(c, vec3(.17, .16, .06), step(.93, fract(r * 57.)) * .7);
  c = mix(c, vec3(.56, .6, .56), line * .92 * step(.12, fract(r * 91.)));
  c = mix(c * (1. - .3 * uWx.x), vec3(.054, .045, .027), smoothstep(.1, .5, mud) * .8);
  float blood = step(.22 + .3 * fract(r * 17.), st.r); c = mix(c, vec3(.075, .0022, .003), blood * .9);
  vCol = c * poolLight(w) * (.4 + 1.05 * t) * (.8 + .4 * fract(r * 7.)); vGloss = max(blood, uWx.x * .6);
  vBase = vec3(w.x, h * .5, w.y); vN = normalize(vec3(across.y * .35 * sideK + bend.x * .3, 1., -across.x * .35 * sideK + bend.y * .3));
  gl_Position = h < .003 ? vec4(2., 2., 2., 1.) : uViewProj * vec4(p, 1.);
}`;
const BLADE_FS = `
in vec3 vCol; flat in vec3 vBase; in vec3 vN; flat in float vGloss; out vec4 o;
void main() {
  vec3 V = normalize(uEye.xyz - vBase);
  o = finish(fogged(shade(vBase, normalize(vN), V, vCol, mix(.9, .5, vGloss), .006, .8), vBase), 1.);
}`;

export class Pitch {
  constructor(ctx, core, textures) {
    this.ctx = ctx; const { glx } = ctx;
    this.grass = this.normal = this.fake = null; this.hasImage = false;
    this.map = null; this.mapProg = glx.program('turf-map', FULLSCREEN_VS, MAP_FS, {});
    this.setTextures(textures);
    this.blades = null; this.corners = glx.vao([]);
  }
  spec(tier) { return { tier, light: true, samplers: { uGrass: TEX.grass, uGrassN: TEX.normal } }; }
  prepare(tier) {
    const { glx } = this.ctx; glx.program('pitch', PITCH_VS, PITCH_FS, this.spec(tier));
    if (tier >= 2) glx.program('blades', BLADE_VS, BLADE_FS, this.spec(tier));
  }
  warm(tier) {
    const { glx } = this.ctx, list = [[glx.program('pitch', PITCH_VS, PITCH_FS, this.spec(tier)), STATE.double, this.corners, 0]];
    if (tier >= 2) { if (!this.blades) this.makeBlades(90000); list.push([glx.program('blades', BLADE_VS, BLADE_FS, this.spec(tier)), STATE.double, this.blades, 0]); }
    return list;
  }
  setTier(tier) {
    const { glx } = this.ctx;
    this.prog = glx.program('pitch', PITCH_VS, PITCH_FS, this.spec(tier)); this.bladeProg = null;
    if (tier < 2) return;
    this.bladeProg = glx.program('blades', BLADE_VS, BLADE_FS, this.spec(tier));
    this.layers = tier === 2 ? [[4.4, .0036, 1, 26000], [12, .0075, .95, 34000]] : [[4.4, .0027, 1, 64000], [13, .0055, .95, 90000]];
    if (!this.blades) this.makeBlades(90000);
  }
  setTextures(t) {
    const { glx } = this.ctx, aniso = this.ctx.tier >= 2 ? 8 : 4;
    if (t?.grass && t.grass_n) {
      if (this.hasImage) { glx.freeTexture(this.grass); glx.freeTexture(this.normal); }
      this.grass = glx.image(t.grass, { srgb: true, wrap: true, aniso }); this.normal = glx.image(t.grass_n, { srgb: false, wrap: true, aniso });
      this.hasImage = true; t.grass.close?.(); t.grass_n.close?.();
    } else if (!this.hasImage && !this.fake) this.splatProg = glx.program('grass-splat', SPLAT_VS, SPLAT_FS, {});
  }

  /** Einmaliges Rechnen auf der Grafikkarte, sobald das Programm im Hintergrund übersetzt ist */
  update() {
    if (!this.map && this.mapProg.ready) this.bakeMap(this.ctx.tier ? 2048 : 1024);
    if (!this.grass && this.splatProg.ready) { this.fake = this.splatGrass(this.ctx.gl, 512, 8); [this.grass, this.normal] = this.fake; }
  }
  bakeMap(width) {
    const { glx } = this.ctx, { gl } = glx, h = Math.round(width * 77 / 115);
    this.map = glx.texture({ w: width, h, internal: gl.RGBA8, mips: true, aniso: 4 });
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.map, 0); gl.viewport(0, 0, width, h);
    this.mapProg.use(); glx.apply(STATE.screen); glx.fullscreen();
    glx.editTexture(this.map); gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(fb);
  }
  splatGrass(gl, size, aniso) {
    const { glx } = this.ctx, fb = gl.createFramebuffer();
    const color = glx.texture({ w: size, h: size, internal: gl.SRGB8_ALPHA8, mips: true, wrap: true, aniso });
    const normal = glx.texture({ w: size, h: size, internal: gl.RGBA8, mips: true, wrap: true, aniso });
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, color, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, normal, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]); gl.viewport(0, 0, size, size);
    gl.clearBufferfv(gl.COLOR, 0, [.03, .055, .015, 1]); gl.clearBufferfv(gl.COLOR, 1, [.5, .5, 1, 1]);
    const p = this.splatProg; p.use(); glx.apply(STATE.screen); glx.bindVao(glx.empty ||= gl.createVertexArray());
    for (let y = -1; y <= 0; y++) for (let x = -1; x <= 1; x++) { gl.uniform2f(p.u.uShift, x, y); gl.drawArraysInstanced(gl.TRIANGLES, 0, 3, 16000); }
    for (let x = -1; x <= 1; x++) { gl.uniform2f(p.u.uShift, x, 1); gl.drawArraysInstanced(gl.TRIANGLES, 0, 3, 16000); }
    for (const t of [color, normal]) { glx.editTexture(t); gl.generateMipmap(gl.TEXTURE_2D); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(fb); return [color, normal];
  }
  makeBlades(n) {
    const { glx } = this.ctx, { gl } = glx, d = new Uint16Array(n * 4);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 65536;
    this.blades = glx.vao([{ buf: glx.buffer(d), loc: 0, size: 4, type: gl.UNSIGNED_SHORT, norm: true, div: 1 }]);
  }

  bind() {
    const { glx } = this.ctx;
    glx.bindTexture(UNIT.turf, this.map); glx.bindTexture(TEX.grass, this.grass); glx.bindTexture(TEX.normal, this.normal);
  }
  drawOpaque(view) {
    const { glx } = this.ctx, { gl } = glx;
    if (!this.map || !this.grass) return;
    this.bind();
    if (this.bladeProg && view.grass > .01 && this.bladeProg.use()) {
      const u = this.bladeProg.u, dir = view.dir, l = Math.hypot(dir.x, dir.z) || 1;
      glx.apply(STATE.double); glx.bindVao(this.blades);
      for (const [size, width, height, n] of this.layers) {
        gl.uniform3f(u.uPatch, view.eye.x + dir.x / l * size * .4, view.eye.z + dir.z / l * size * .4, size); gl.uniform2f(u.uSize, width, height);
        glx.drawArraysInstanced(gl.TRIANGLE_STRIP, 5, n);
      }
    }
    if (!this.prog.use()) return;
    glx.apply(STATE.double); glx.bindVao(this.corners); glx.draw(gl.TRIANGLE_STRIP, 4);
  }
}

/** Blut- und Schlammkarte auf der Grafikkarte; lädt nur den geänderten Ausschnitt nach, höchstens zehnmal je Sekunde */
export class GroundMap {
  constructor(glx) {
    this.glx = glx; const { gl } = glx;
    this.tex = glx.texture({ w: ground.w, h: ground.h, internal: gl.RG8, format: gl.RG, type: gl.UNSIGNED_BYTE, data: ground.data });
    this.next = 0;
  }
  update(time) {
    const d = ground.dirty; if (!d || time < this.next && time > this.next - 1) return;
    this.next = time + .1; const { glx } = this, { gl } = glx, [x0, y0, x1, y1] = d;
    glx.editTexture(this.tex);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, ground.w); gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, x0); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y0);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1, gl.RG, gl.UNSIGNED_BYTE, ground.data);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0); gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
    ground.dirty = null;
  }
}
