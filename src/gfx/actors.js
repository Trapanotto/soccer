// Figuren: Spieler, Schiedsrichter, Fans und Ordner. Die Haut rechnet die Grafikkarte aus einer Fließkommatextur (eine Zeile je
// Figur: 31 Knochen zu drei Texeln, dahinter das Aussehen). Jedes Netz ist ein einziger instanzierter Aufruf.
//
// Aufbau dieser Datei: 1. Aussehen in Zahlen  2. Shader  3. Trikots und Texturen vorbereiten  4. Klasse Actors
//
// Trikots: je Trikot und Körper wird einmal eine Ebene in ein Texturfeld gezeichnet (Färbung, Muster, Sponsor, Wappen).
// Nummer, Name, Schuhe, Tape, Binde, Tätowierung, Narben und Haarfarbe setzt der Shader je Figur obendrauf.
import { B, BONES } from '../anim/rig.js';
import { clamp } from '../core/math.js';
import { STATE, UNIT, hexLinear } from './gl.js';
import { FULLSCREEN_VS } from './shaders.js';
import { MOBILE } from './quality.js';
import { Wounds, GROUND_GLSL } from './fx.js';

// ---------- 1. Aussehen in Zahlen ----------
const MAX = 32, LOOK = BONES * 3, WIDTH = LOOK + 11;     // Figuren, Spalte des ersten Aussehen-Texels, Breite der Datentextur
const TONES = [[1, 1, 1], [.9, .84, .78], [.7, .58, .5], [.57, .45, .38], [1.05, .98, .93]];
const HAIR = { black: [70, 64, 62], blond: [226, 186, 130], red: [205, 92, 38], grey: [190, 188, 184] };
const CURLS = { blond: [5, 3, 1.3], red: [3.4, 1.2, .5] };
const BOOTS = ['#ff5a1f', '#c8f000', '#f4f4f2', '#17181b', '#00b7e8', '#ff2f7d', '#e01226', '#f2c314'];
const FLAG = { whiteBoots: 1, civil: 2, captain: 4, tapeL: 8, tapeR: 16, tattooL: 32, tattooR: 64, bandL: 128, bandR: 256, long: 512, hoop: 1024 };
/** Narben im Gesicht: Anfang und Ende im Bindungsraum (cm) */
const SCARS = [
  [[-6.5, 169.5, 7.5], [-3.5, 173.5, 9]], [[5.5, 164, 8.5], [3, 158.5, 10]], [[-2, 167.5, 12], [2, 165.5, 12]],
  [[-5.5, 161, 8.5], [-3, 157, 9.5]], [[2.5, 175, 9], [6, 170.5, 7.5]],
];
const PATTERN = { stripes: 1, pin: 2, hoop: 3, sash: 4 };
const MESHES = ['body0', 'body1', 'head0', 'head1', 'head2', 'hair1'], KINDS = MESHES.length;
const FULL = 0, LOW = 1, TINY = 2, CAST = 3, LISTS = 4;  // Listen: volles Netz, einfaches Netz, ferne Figur, Schattenwurf
/** ab dieser Größe im Bild (Bildpunkte vom Scheitel bis zur Sohle) das volle Netz */
const DETAIL = [420, 260, 200, 150];
/** darunter das grobe Netz, dessen Dreiecke noch etwa einen Bildpunkt groß sind */
const SMALL = 85;
const TEX = { skin: UNIT.OWN, kits: 5, bodyN: 6, text: 7, wounds: 8, heads: 9, headN: 10, hair: 11, tattoo: 12 };
const SAMPLERS = {
  uSkin: TEX.skin, uKits: TEX.kits, uBodyN: TEX.bodyN, uText: TEX.text, uWounds: TEX.wounds, uHeads: TEX.heads, uHeadN: TEX.headN,
  uHair: TEX.hair, uTattoo: TEX.tattoo, uColor: TEX.kits, uMask: TEX.bodyN, uPrint: TEX.text,
};
// Nummern und Namen: 5 x 5 Felder, Maße in Einheiten des 700er Rasters
const CELL = { w: 200, h: 170, cols: 5, rows: 5, cx: 100, cy: 105 };

// ---------- 2. Shader ----------
const DATA_GLSL = `
uniform highp sampler2D uSkin;
vec4 look(int fig, int i) { return texelFetch(uSkin, ivec2(${LOOK} + i, fig), 0); }
`;
const SKIN_GLSL = DATA_GLSL + `
layout(location = 0) in vec4 aPos; layout(location = 1) in vec4 aNrm; layout(location = 2) in vec2 aUv;
layout(location = 3) in uvec4 aBone; layout(location = 4) in vec4 aWeight; layout(location = 5) in uint aFig;
void row3(int b, float w, inout vec4 x, inout vec4 y, inout vec4 z) {
  b *= 3; int f = int(aFig);
  x += texelFetch(uSkin, ivec2(b, f), 0) * w; y += texelFetch(uSkin, ivec2(b + 1, f), 0) * w; z += texelFetch(uSkin, ivec2(b + 2, f), 0) * w;
}
void skinned(out vec3 p, out vec3 n) {
  vec4 x = vec4(0.), y = vec4(0.), z = vec4(0.), v = vec4(aPos.xyz * .01, 1.);
#if TIER == 0
  // zwei Knochen genügen aus der Ferne und halbieren die Arbeit je Eckpunkt
  float w = aWeight.x + aWeight.y; row3(int(aBone.x), aWeight.x / w, x, y, z); if (aWeight.y > 0.) row3(int(aBone.y), aWeight.y / w, x, y, z);
#else
  row3(int(aBone.x), aWeight.x, x, y, z);
  if (aWeight.y > 0.) row3(int(aBone.y), aWeight.y, x, y, z);
  if (aWeight.z > 0.) row3(int(aBone.z), aWeight.z, x, y, z);
  if (aWeight.w > 0.) row3(int(aBone.w), aWeight.w, x, y, z);
#endif
  p = vec3(dot(x, v), dot(y, v), dot(z, v)); n = vec3(dot(x.xyz, aNrm.xyz), dot(y.xyz, aNrm.xyz), dot(z.xyz, aNrm.xyz)) * 100.;
}
`;
const FIGURE_VS = SKIN_GLSL + `
#ifdef BODY
uniform mediump sampler2DArray uKits;
#endif
out vec3 vP, vN; out vec4 vBind; out vec2 vUv; flat out int vFig;
void main() {
  skinned(vP, vN); vUv = aUv;
#ifdef BODY
  // der Hals gehört zum Kopfnetz: die Haut des Rumpfs darunter weicht nach innen, der Kragen bleibt
  if (aPos.y > 14300. && abs(aPos.x) < 1400.) vP -= normalize(vN) * .0025 * textureLod(uKits, vec3(aUv, look(int(aFig), 0).x), 1.).a;
#endif
 vBind = vec4(aPos.xyz * .01, aNrm.z); vFig = int(aFig);
  gl_Position = uViewProj * vec4(vP, 1.);
}`;
const SHADOW_VS = SKIN_GLSL + 'out vec2 vUv; void main() { vec3 p, n; skinned(p, n); vUv = aUv; gl_Position = uViewProj * vec4(p, 1.); }';
const SHADOW_FS = `
#ifdef HAIR
in vec2 vUv; uniform sampler2D uHair;
void main() { if (texture(uHair, vUv).a < .4) discard; }
#else
void main() {}
#endif`;

/** Oberfläche: Relief, Schmutz, Blut und das Licht für Haut, Haar und Stoff */
const SURFACE_GLSL = DATA_GLSL + `
in vec3 vP, vN; in vec4 vBind; in vec2 vUv; flat in int vFig; out vec4 o;
uniform mediump sampler2DArray uWounds;
struct Surface { vec3 c; float rough, skin, cloth, hair, f0, sheen; vec3 N; };   // sheen: Anteil der Spiegelung (Haar: Strähnen)
float hell(vec3 g) { return dot(g, vec3(.3, .59, .11)); }
vec3 toGamma(vec3 c) { return pow(max(c, vec3(0.)), vec3(1. / 2.2)); }
vec3 toLinear(vec3 c) { return pow(max(c, vec3(0.)), vec3(2.2)); }

/** Tangenten aus den Ableitungen, damit das Netz keine mitbringen muss */
mat3 tangents(vec3 N) {
  vec3 p1 = dFdx(vP), p2 = dFdy(vP), a = cross(p2, N), b = cross(N, p1); vec2 u1 = dFdx(vUv), u2 = dFdy(vUv);
  vec3 T = a * u1.x + b * u2.x, S = a * u1.y + b * u2.y; float k = inversesqrt(max(max(dot(T, T), dot(S, S)), 1e-20));
  return mat3(T * k, S * k, N);
}

void dirty(inout Surface s, vec3 mud) {
  float legs = 1. - smoothstep(6., 104., vBind.y), back = smoothstep(.15, -.55, vBind.w), front = smoothstep(-.1, .6, vBind.w);
  float up = smoothstep(178., 120., vBind.y);
  float k = mud.x * legs * legs * 1.5 + mud.y * back * (.55 + .45 * up) + mud.z * front * (.6 + .4 * up);
  if (k < .01) return;
  vec2 q = vec2(vBind.x + vBind.z * .6, vBind.y - vBind.z * .5);
  float n = vnoise(q * .11) * .42 + vnoise(q * .37) * .3 + vnoise(q * 1.15) * .2 + vnoise(q * 3.1) * .08, e = .95 - min(k, 1.) * .36;
  float m = max(smoothstep(e - .05, e + .06, n + .12) * .95, min(k, 1.) * .16 * smoothstep(.35, .7, n));
  s.c = mix(s.c, mix(vec3(.098, .053, .02), vec3(.055, .029, .011), vnoise(q * .8)), m * .94);
  s.rough = mix(s.rough, mix(.85, .58, uWx.x), m); s.cloth *= 1. - m * .7;
}

/** Karte: R Blut als weiches Höhenfeld (Rand bei .5), G Gras- und Erdflecken; Feinheit und scharfer Rand entstehen hier */
void bloody(inout Surface s, float layer) {
  if (layer < 0.) return;
  vec2 w = texture(uWounds, vec3(vUv, layer)).rg; if (w.r + w.g < .02) return;
  float n = vnoise(vUv * 170.) * .6 + vnoise(vUv * 460.) * .4;
  s.c = mix(s.c, mix(vec3(.045, .07, .014), vec3(.075, .045, .018), step(.5, vnoise(vUv * 40.))), smoothstep(.12, .75, w.g + (n - .5) * .35) * .72);
  float halo = smoothstep(.08, .5, w.r) * mix(.3, .62, s.cloth);        // im Stoff zieht das Blut weit in die Fasern
  s.c *= mix(vec3(1.), vec3(.86, .3, .28), halo);
  float m = smoothstep(.43, .53, w.r + (n - .5) * .22), deep = smoothstep(.62, .95, w.r + (n - .5) * .12);
  vec3 red = mix(vec3(.17, .0055, .008), vec3(.08, .0025, .0035), deep);
  s.c = mix(s.c, red, m * mix(.93, .85, s.cloth * (1. - deep)));
  s.rough = mix(s.rough, mix(.2, .42, s.cloth), m); s.f0 = mix(s.f0, .045, m); s.cloth *= 1. - m * .8; s.skin *= 1. - m * .7;
}

vec3 lit(Surface s, vec3 Ng, vec3 V) {
  // nah am Boden kommt weniger Himmel an
  float ao = (.62 + .38 * smoothstep(-.05, .55, vP.y)) * (.55 + .45 * smoothstep(-.9, .5, s.N.y));   // und von unten keiner
#if TIER == 0
  return shade(vP, s.N, V, s.c, s.rough, s.f0, ao);
#else
  float sh = shadowAt(vP, Ng), nk = dot(s.N, uKeyDir.xyz), nv = clamp(dot(s.N, V), .02, 1.);
  // Haut: das Licht läuft rötlich über die Schattengrenze
  vec3 wrap = vec3(.24, .09, .05) * s.skin, soft = mix(vec3(sh), vec3(sqrt(sh), sh, sh), s.skin * .5);
  vec3 key = uKeyCol.rgb * max((nk + wrap) / (1. + wrap), 0.) * soft;
  vec3 amb = mix(uAmbDown.rgb, uAmbUp.rgb, s.N.y * .5 + .5) * ao;
  vec3 d = key + uFillCol.rgb * max(dot(s.N, uFillDir.xyz), 0.) + uRimCol.rgb * max(dot(s.N, uRimDir.xyz), 0.) + amb;
  vec3 c = s.c * d;
  float edge = 1. - nv; edge *= edge * edge;
  c += s.c * edge * s.cloth * (amb * 1.1 + d * .25);                    // Faserflaum am Rand des Stoffs
  float gloss = s.f0 * 4. * (1. - .5 * s.hair);
  c += uKeyCol.rgb * ggx(s.N, uKeyDir.xyz, V, s.rough) * sh * gloss;
#if TIER >= 2
  c += (uRimCol.rgb * ggx(s.N, uRimDir.xyz, V, s.rough) + uFillCol.rgb * ggx(s.N, uFillDir.xyz, V, s.rough)) * gloss;
#endif
  c += envLight(reflect(-V, s.N), s.rough) * envFresnel(vec3(s.f0), s.rough, nv) * ao * (1. - .55 * s.cloth) * s.sheen;
  return c;
#endif
}
`;

const BODY_FS = SURFACE_GLSL + `
uniform mediump sampler2DArray uKits, uBodyN; uniform sampler2D uText, uTattoo; uniform float uKind;
const vec2 CELL = vec2(${CELL.w}., ${CELL.h}.), SHEET = vec2(${CELL.w * CELL.cols}., ${CELL.h * CELL.rows}.);
bool has(int flags, int f) { return (flags & f) != 0; }
bool inside(vec2 p, vec2 a, vec2 b) { return all(greaterThan(p, a)) && all(lessThan(p, b)); }
float ink(float cell, vec2 p, vec2 dx, vec2 dy) {
  vec2 at = vec2(mod(cell, ${CELL.cols}.), floor(cell / ${CELL.cols}.)) * CELL;
  return textureGrad(uText, (at + clamp(p, vec2(2.), CELL - 2.)) / SHEET, dx / SHEET, dy / SHEET).r;
}

void prints(inout vec3 c, vec2 Q, float cell, int flags) {
  vec2 dx = dFdx(Q), dy = dFdy(Q), mid = vec2(${CELL.cx}., ${CELL.cy}.);
  if (cell >= 0.) {
    vec2 back = vec2(350., 196.) - Q, chest = (Q - vec2(350., 482.)) * 3.47, leg = (Q - vec2(112., 106.)) * 3.93;
    if (inside(back, vec2(-96., -100.), vec2(96., 62.))) c = mix(c, look(vFig, 3).rgb, ink(cell, mid + back, -dx, -dy));
    else if (inside(chest, vec2(-90., -60.), vec2(90., 60.))) c = mix(c, look(vFig, has(flags, ${FLAG.hoop}) ? 4 : 3).rgb, ink(cell, mid + chest,
      dx * 3.47, dy * 3.47));
    else if (inside(leg, vec2(-90., -60.), vec2(90., 60.))) c = mix(c, look(vFig, 4).rgb, ink(cell, mid + leg, dx * 3.93, dy * 3.93));
  }
  if (flags < ${FLAG.captain}) return;
  if (has(flags, ${FLAG.captain}) && inside(Q, vec2(214., 216.), vec2(239., 430.))) {
    vec2 q = vec2(mod(Q.y - 232., 60.) - 30., -(Q.x - 226.5)) * 5.2;    // „C“ quer zur Binde, dreimal
    c = mix(vec3(.93, .6, .01), vec3(.008), ink(24., mid + q, dx.yx * vec2(5.2, -5.2), dy.yx * vec2(5.2, -5.2)));
  }
  for (int i = 0; i < 2; i++) {
    float x0 = i == 0 ? 12. : 512.; vec2 t = (Q - vec2(i == 0 ? 18. : 515., 424.)) / vec2(168., 148.);
    if (has(flags, i == 0 ? ${FLAG.tattooL} : ${FLAG.tattooR}) && inside(t, vec2(0.), vec2(1.)))
      c *= mix(vec3(1.), vec3(.07, .11, .13), textureGrad(uTattoo, t, dx / 168., dy / 148.).r * .62);
    if (has(flags, i == 0 ? ${FLAG.tapeL} : ${FLAG.tapeR}) && inside(Q, vec2(x0, 564.), vec2(x0 + 176., 581.)))
      c = vec3(.82, .8, .74) * (.86 + .14 * smoothstep(.1, .4, abs(fract(Q.y * .25) - .5)));
  }
}
#if TIER >= 2
float folds(vec2 u) {
  float a = vnoise(mat2(.86, .5, -.5, .86) * u * vec2(9., 30.) + vnoise(u * 14.) * 1.6) * 2. - 1.;
  float b = vnoise(mat2(.7, -.71, .71, .7) * u * vec2(14., 42.) + 7.) * 2. - 1.;
  return (1. - a * a) * .7 + (1. - b * b) * .4;
}
void weave(inout Surface s, mat3 T, float dist) {
  float k = s.cloth * (1. - smoothstep(13., 28., dist)); if (k < .01) return;
  float e = .0016, h = folds(vUv); vec2 g = vec2(folds(vUv + vec2(e, 0.)) - h, folds(vUv + vec2(0., e)) - h) / e * .0062;
  s.N = normalize(s.N - (T[0] * g.x + T[1] * g.y) * k); s.c *= 1. - .13 * k * (1. - smoothstep(.2, .9, h));
  vec2 q = vUv * 430.; float fw = max(fwidth(q.x), fwidth(q.y)), m = k * (1. - smoothstep(.25, .75, fw)); if (m < .01) return;
  vec2 f = fract(vec2(q.x + floor(q.y) * .5, q.y)) - .5; float hole = smoothstep(.34, .16, length(f));
  s.c *= 1. - .22 * m * hole; s.N = normalize(s.N + T * vec3(f * hole * 1.1 * m, 0.));
}
#endif

void main() {
  vec4 L = look(vFig, 0), tone = look(vFig, 1), boot = look(vFig, 2); int flags = int(L.w);
  vec2 Q = vec2(vUv.x, 1. - vUv.y) * 700.; vec3 V = uEye.xyz - vP; float dist = length(V); V /= dist;
  vec4 k = texture(uKits, vec3(vUv, L.x));
  Surface s; s.sheen = 1.; s.skin = smoothstep(.2, .8, k.a); s.hair = 0.; s.cloth = 1. - s.skin; s.f0 = mix(.024, .032, s.skin);
  s.c = k.rgb * mix(vec3(1.), tone.rgb, s.skin); s.rough = mix(.86, .56, s.skin); s.c = mix(s.c, vec3(luma(s.c)), .24 * s.skin);   // die Tonkurve sättigt nach, Haut würde orange
  bool foot = Q.y > 578. && vBind.y < 20. && k.a < .5;
  if (foot) {
    float l = max(k.r, max(k.g, k.b)); l = pow(l, 1. / 2.2); s.cloth = 0.; s.rough = .46; s.f0 = .035;
    if (!has(flags, ${FLAG.civil}) && l > .02) {
      if (has(flags, ${FLAG.whiteBoots})) s.c = boot.rgb * pow(.1 + l * .95, 2.2);
      else if (l < .72) s.c = boot.rgb * pow(.5 + l * 1.5, 2.2);
    }
  } else prints(s.c, Q, L.z, flags);
  // Verband nach einer Verletzung
  if (has(flags, vBind.x > 0. ? ${FLAG.bandL} : ${FLAG.bandR}) && abs(vBind.y - 50.5 + sin(vBind.x * 1.7 + vBind.z) * .5) < 5.6) {
    float wrap = fract(vBind.y * .42 + vBind.x * .05 * sign(vBind.z)); s.c = vec3(.78, .74, .65) * (.8 + .2 * smoothstep(0., .25, wrap));
    s.skin = 0.; s.cloth = .8; s.rough = .9;
  }
  float wet = uWx.x; s.c *= 1. - wet * .26 * s.cloth; s.rough = mix(s.rough, .5, wet * s.cloth * .75);
  vec3 Ng = normalize(vN);
#if TIER >= 1
  // durch den Kragen sieht man das dunkle Innere des Trikots
  if (!gl_FrontFacing) { Ng = -Ng; s.c *= .3; s.sheen = 0.; }
#endif
  s.N = Ng;
#if TIER >= 1
  s.rough = mix(s.rough, mix(.62, .44, tone.w * (.35 + .65 * vnoise(vUv * 46.))), s.skin);
  if (dist < 45.) {
    mat3 T = tangents(Ng); vec3 n = texture(uBodyN, vec3(vUv, uKind)).xyz * 2. - 1.;
    s.N = normalize(T * vec3(n.xy * (1. - smoothstep(20., 45., dist)), n.z));
#if TIER >= 2
    weave(s, T, dist);
#endif
  }
#endif
  dirty(s, vec3(boot.w, look(vFig, 3).w, look(vFig, 4).w)); bloody(s, L.y);
  o = finish(fogged(lit(s, Ng, V), vP), 1.);
}`;

const HEAD_FS = SURFACE_GLSL + `
uniform mediump sampler2DArray uHeads, uHeadN; uniform float uKind;
/** verheilte Platzwunde mit den Spuren der Naht; p und q im 700er Raster */
void scar(inout Surface s, vec2 Q, vec4 pq, float seed) {
  vec2 d = pq.zw - pq.xy; float l = length(d); if (l < 4.) return; d /= l;
  vec2 r = Q - pq.xy; float t = clamp(dot(r, d), 0., l), y = dot(r, vec2(-d.y, d.x)) - sin(t / l * 7. + seed) * 1.6; r = vec2(dot(r, d) - t, y);
  float e = length(r); if (e > 9.) return;
  s.c = mix(s.c, s.c * vec3(.62, .3, .3), smoothstep(6., 1.5, e) * .6); s.c = mix(s.c, vec3(.74, .36, .3), smoothstep(2.4, 1.2, e) * .8);
  s.c = mix(s.c, vec3(.09, .012, .012), smoothstep(1., .3, e) * .75);
  float st = abs(fract(t / 5.2) - .5) * 5.2;
  s.c = mix(s.c, vec3(.06, .014, .014), smoothstep(2.6 - .9, 2.6 - .3, st) * smoothstep(5.8, 4.8, abs(y)) * step(abs(r.x), .5) * .6);
}
void main() {
  vec4 L = look(vFig, 0), tone = look(vFig, 5), dye = look(vFig, 6);
  vec2 Q = vec2(vUv.x, 1. - vUv.y) * 700.; vec3 V = uEye.xyz - vP; float dist = length(V); V /= dist;
  vec3 raw = toGamma(texture(uHeads, vec3(vUv, uKind)).rgb), g = raw * tone.rgb; float h = hell(raw);
  bool extra = Q.y > 420. && Q.x < 250. && Q.y > 400. + Q.x * .75;     // Auge und Mundhöhle liegen unten links
  Surface s; s.sheen = 1.; s.hair = extra ? 0. : clamp((.3 - h) / .12, 0., 1.); s.skin = 1. - s.hair; s.cloth = 0.; s.f0 = .034;
  if (extra) g = raw;
  else {
    float lum = hell(g);
    if (tone.w > .5 && Q.y < 330. && !(Q.x > 285. && Q.x < 415. && Q.y > 178.)) {
      // Anteil Haar an diesem Punkt (dunkles Haar über heller Haut), nur dieser Anteil wird umgefärbt
      // das Ohr ist innen dunkel und trotzdem kein Haar
      float k = smoothstep(.47, .24, h) * smoothstep(.85, 1.15, length(vec2(abs(Q.x - 350.) - 177., Q.y - 250.) / vec2(30., 50.))), dark = min(lum, .3);
      if (tone.w < 1.5) g = mix(g, dye.rgb * lum * 1.1, k); else g = mix(g, g * .25 * (1. - k) + dye.rgb * min(1., .1 + dark * 2.9), k * .92);
    }
    if (dye.w > .5) {
      float ux = (Q.x - 350.) / 128., au = abs(ux), full = dye.w - 1., uy = (Q.y - 262.) / 104.;
      float mx = abs(Q.x - 350.), rag = (vnoise(vec2(Q.x * .7, Q.y * .25)) - .5) * 7., top = mix(262. + (1. - au) * 18., 215., smoothstep(.76,
        .92, au)) + rag, bow = 254. + mx * mx * .006;
      float lip = smoothstep(43., 33., mx + rag * .5) * smoothstep(bow - 3., bow + 3., Q.y + rag * .3) * step(Q.y, 272.);
      float area = max(smoothstep(top - 7., top + 7., Q.y), lip) * smoothstep(1.2, .86, ux * ux + uy * uy) * smoothstep(.85, 1.15,
        length((Q - vec2(350., 282.)) / vec2(36., 11.)));
      if (area > .01) {
        // Haar für Haar: gestreckte Körnung, von weitem ein gleichmäßiger Schatten
        float fw = fwidth(Q.x), grain = mix(vnoise(vec2(Q.x * 1.5 + Q.y * .25, Q.y * .36)) * .6 + vnoise(Q * vec2(2.6, .9) + 5.) * .4, .5, smoothstep(.4, 1.4, fw));
        vec3 hairs = tone.w > 1.5 ? dye.rgb * .5 : vec3(.13, .1, .08);
        g = mix(g, hairs * (.6 + .5 * grain), area * mix(.12 + .42 * smoothstep(.45, .75, grain), .5 + .48 * smoothstep(.25, .55, grain), full));
        s.hair = max(s.hair, area * full * .7); s.skin = 1. - s.hair;
      }
    }
  }
  s.c = toLinear(g); s.c = mix(s.c, vec3(luma(s.c)), .24 * s.skin); s.rough = mix(.5, .8, s.hair); vec3 Ng = normalize(vN); s.N = Ng;
  s.c *= 1. - uWx.x * .12 * s.hair; s.rough = mix(s.rough, .5, uWx.x * s.hair);
  // Haar spiegelt nur in Strähnen, sonst wird es zum Lackhelm
  s.f0 = mix(s.f0, .02, s.hair); s.sheen = mix(1., .1 + .6 * smoothstep(.05, .34, h), s.hair);
#if TIER >= 1
  float sweat = look(vFig, 1).w; s.rough = mix(s.rough, mix(.64, .5, sweat * (.35 + .65 * vnoise(vUv * 46.))), s.skin);
  if (extra) { bool eye = Q.x > 140.; s.rough = eye ? .16 : .3; s.f0 = .03; s.skin *= .4; s.c *= eye ? .42 : .3; s.sheen = eye ? 1. : .3; }
  else if (dist < 40.) {
    vec3 n = texture(uHeadN, vec3(vUv, uKind)).xyz * 2. - 1.; s.N = normalize(tangents(Ng) * vec3(n.xy * (1. - smoothstep(18., 40., dist)), n.z));
  }
  if (!extra && dist < 14.) for (int i = 7; i < 10; i++) scar(s, Q, look(vFig, i), float(i) * 2.1);
#endif
  if (!extra) { float layer = look(vFig, 10).w; bloody(s, layer); }
  o = finish(fogged(lit(s, Ng, V), vP), 1.);
}`;

const HAIR_FS = SURFACE_GLSL + `
uniform sampler2D uHair;
void main() {
  vec4 t = texture(uHair, vUv); float a = clamp((t.a - .4) / max(fwidth(t.a), .08) + .5, 0., 1.);
#ifdef HDR_OUT
  if (a < .06) discard;
#else
  if (a < .5) discard;
#endif
  vec3 V = uEye.xyz - vP; float dist = length(V); V /= dist; vec3 Ng = normalize(vN); if (dot(Ng, V) < 0.) Ng = -Ng;
  Surface s; s.sheen = .15 + .5 * smoothstep(.02, .25, hell(t.rgb)); s.c = min(t.rgb * (.06 / (.05 + hell(t.rgb))) * look(vFig, 10).rgb, vec3(.8)) * (1. - .12 * uWx.x);
  s.rough = mix(.72, .5, uWx.x); s.skin = 0.; s.cloth = 0.; s.hair = 1.; s.f0 = .025; s.N = Ng;
  o = finish(fogged(lit(s, Ng, V), vP), a);
}`;

// ---- Schatten auf dem Rasen: unter den Füßen (oder unter dem liegenden Körper) und je Flutlichtmast ein langer, blasser ----
const PARTS = 8;
const BLOB_VS = DATA_GLSL + GROUND_GLSL + `
uniform vec3 uBone[5]; uniform vec4 uLamp[4];             // Lampe: Versatz je Meter Höhe (x, z), Stärke, Unschärfe
out vec2 vUv; flat out vec4 vK;                           // Länge, Halbmesser, Stärke, Unschärfe
const int BONE[5] = int[5](${B.L_Foot}, ${B.R_Foot}, ${B.Pelvis}, ${B.Spine2}, ${B.Head});
vec3 spot(int f, int i) {
  int b = BONE[i] * 3; vec4 p = vec4(uBone[i], 1.);
  return vec3(dot(texelFetch(uSkin, ivec2(b, f), 0), p), dot(texelFetch(uSkin, ivec2(b + 1, f), 0), p), dot(texelFetch(uSkin, ivec2(b + 2, f), 0), p));
}
void main() {
  int quad = gl_VertexID >> 2, f = quad / ${PARTS}, part = quad % ${PARTS}; vec2 c = vec2(gl_VertexID & 1, (gl_VertexID >> 1) & 1) * 2. - 1.;
  gl_Position = vec4(2., 2., 2., 1.); vUv = c; vK = vec4(0.);
  if (look(f, 0).x < 0.) return;
  if (part < 4) {
    vec3 p = spot(f, part); float body = float(part > 1), k = clamp(1. - max(p.y - body * .12, 0.) / mix(.55, .75, body), 0., 1.);
    if (k <= 0.) return;
    float r = mix(.17, .5, body) * (1.5 - .5 * k) * (1. + .35 * body * smoothstep(.55, .25, p.y)); vUv = c; vK = vec4(0., 1., k * k * mix(.62, .5 + .22 * smoothstep(.55, .25, p.y), body), 1.);
    gl_Position = groundClip(vec3(p.x + c.x * r, .012, p.z + c.y * r)); return;
  }
  vec4 lamp = uLamp[part - 4]; if (lamp.z <= 0.) return;
  vec3 a = (spot(f, 0) + spot(f, 1)) * .5, b = spot(f, 4); vec2 A = a.xz + lamp.xy * a.y, E = b.xz + lamp.xy * b.y, d = E - A;
  float l = max(length(d), .01), r = .3 + lamp.w * .2; d /= l; vUv = vec2(c.x > 0. ? l + r : -r, c.y * r); vK = vec4(l, r, lamp.z, lamp.w);
  vec2 w = A + d * vUv.x + vec2(-d.y, d.x) * vUv.y; gl_Position = groundClip(vec3(w.x, .01, w.y));
}`;
const BLOB_FS = `
in vec2 vUv; flat in vec4 vK; out vec4 o;
void main() {
  float a;
  if (vK.x == 0.) { float r = dot(vUv, vUv); a = max(0., 1. - r); a *= a; }
  else {
    // Beine schmal, Schultern breit, Kopf rund; zum Kopf hin weicher
    float t = clamp(vUv.x / vK.x, 0., 1.), w = mix(.1, .21, smoothstep(.1, .55, t)) * mix(1., .55, smoothstep(.8, .92, t)), e = abs(vUv.y),
      soft = .05 + vK.w * (.05 + .13 * t);
    float over = max(max(-vUv.x, vUv.x - vK.x), 0.); a = smoothstep(w + soft, w - soft, length(vec2(over, e))) * mix(1., .72, t * vK.w);
  }
  a *= vK.z; if (a < .004) discard; o = vec4(0., 0., 0., a);
}`;

// ---- Trikot in seine Ebene zeichnen ----
const KIT_FS = `
in vec2 vUv; out vec4 o;
uniform sampler2D uColor, uMask, uPrint; uniform vec3 uShirt, uAlt, uSleeve, uTrim, uShorts, uSocks, uGlove, uGlove2, uJacket;
uniform ivec4 uMode; // Muster, lang, zivil, Jacke
float pattern(vec2 P, float w) {
  float x = P.x - 350.;
  if (uMode.x == 1) { float s = abs(mod(x + 36., 48.) - 24.); return smoothstep(12. + w, 12. - w, s); }
  if (uMode.x == 2) return smoothstep(1.3 + w, 1.3 - w, abs(mod(x, 30.) - 15.));
  if (uMode.x == 3) return smoothstep(25. + w, 25. - w, abs(P.y - 495.));
  if (uMode.x == 4) return smoothstep(26. + w, 26. - w, abs(x + (P.y - 480.) * .8)) * step(340., P.y);
  return 0.;
}
/** Farbe einer Region; a = 1 heißt Haut (den Ton setzt der Figuren-Shader) */
vec4 dye(int id, vec3 t, float l, vec2 P) {
  vec3 cloth = t * 2.81; bool leg = id >= 4 && id <= 8 || id == 10 || id == 14, arm = id == 11 || id == 12 || id == 15;
  if (uMode.z == 1) {
    float s = pow(.8 + .3 * l, 2.2);
    if (id == 9) return vec4(vec3(.0085, .0075, .0075) * s, 0.);
    if (leg) return vec4(uShorts * s, 0.);
    if (arm && uMode.w == 1) return vec4(uJacket * s, 0.);
  }
  if (uMode.y == 1 && id >= 11 && id <= 13) {
    vec3 c = id == 11 ? uSleeve : id == 12 ? uTrim : mod(P.x * 1.3 + P.y, 46.) < 9. || P.y > 668. ? uGlove2 : uGlove;
    return vec4(c * pow(.62 + .62 * l, 2.2), 0.);
  }
  if (id >= 10 && id <= 13) return vec4(t, 1.);
  if (id == 1) return vec4(cloth * mix(uShirt, uAlt, pattern(P, .8)), 0.);
  if (id == 2 || id == 8) return vec4(cloth * uSleeve, 0.);
  if (id == 3 || id == 5 || id == 7) return vec4(cloth * uTrim, 0.);
  if (id == 4) return vec4(cloth * uShorts, 0.);
  if (id == 6) return vec4(cloth * uSocks, 0.);
  return vec4(t, 0.);
}
void main() {
  vec2 P = vec2(vUv.x, 1. - vUv.y) * 700.; vec3 t = texture(uColor, vUv).rgb; float l = pow(dot(t, vec3(.3, .59, .11)), 1. / 2.2);
  ivec2 n = textureSize(uMask, 0); vec2 q = vUv * vec2(n) - .5; ivec2 c = ivec2(floor(q + .5)); vec4 sum = vec4(0.); float total = 0.;
  // die Regionen sind Nummern: jede Nachbarnummer für sich färben, dann mischen, das glättet die Kanten
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec2 p = c + ivec2(i, j); vec2 d = 1.5 - abs(vec2(p) - q); float w = max(d.x, 0.) * max(d.y, 0.); if (w <= 0.) continue;
    sum += dye(int(texelFetch(uMask, clamp(p, ivec2(0), n - 1), 0).r * 255. + .5) >> 4, t, l, P) * w; total += w;
  }
  o = sum / total;
  vec2 s = (P - vec2(290., 382.)) / vec2(120., 80.);
  if (all(greaterThan(s, vec2(0.))) && all(lessThan(s, vec2(1.)))) { vec4 p = texture(uPrint, s);
    o.rgb = mix(o.rgb, p.rgb * 2.81 * dot(t, vec3(.333)), p.a); }
}`;

// ---------- 3. Texturen vorbereiten ----------
const makeCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

/** Sponsor und Wappen auf durchsichtigem Grund, Ausschnitt 120 x 80 ab (290, 382) */
function drawPrint(x, kit) {
  const k = 4; x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, 480, 320); if (kit.civil || kit.id === 'ref') return;
  x.setTransform(k, 0, 0, k, -290 * k, -382 * k); x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
  const text = kit.sponsor || 'BRUTALA';
  x.font = 'italic 900 23px "Arial Black", Arial, sans-serif'; x.lineWidth = 5; x.strokeStyle = kit.shirt; x.strokeText(text, 350, 442, 106);
  x.fillStyle = kit.ink; x.fillText(text, 350, 442, 106);
  const cx = 388, cy = 402, r = 11; x.fillStyle = kit.trim; x.beginPath(); x.moveTo(cx - r, cy - r); x.lineTo(cx + r, cy - r);
  x.lineTo(cx + r, cy + r * .2);
  x.quadraticCurveTo(cx + r * .8, cy + r, cx, cy + r * 1.35); x.quadraticCurveTo(cx - r * .8, cy + r, cx - r, cy + r * .2); x.closePath(); x.fill();
  x.strokeStyle = '#e9e4d2'; x.lineWidth = 1.6; x.stroke(); x.fillStyle = '#e9e4d2'; x.font = '900 10px Arial, sans-serif';
  x.fillText(kit.crest || 'SVE', cx, cy + r * .1, r * 1.7);
}

/** Tätowierung: ein dichtes Blatt aus Sternen, Spiralen, Flammen und Balken, für alle dasselbe */
function drawTattoo() {
  const c = makeCanvas(256, 256), x = c.getContext('2d'), k = 256 / 158, R = Math.random; x.fillStyle = '#000'; x.fillRect(0, 0, 256, 256);
  x.strokeStyle = x.fillStyle = '#fff';
  for (let i = 0; i < 16; i++) {
    const px = R() * 256, py = (6 + R() * 126) * k, r = (8 + R() * 16) * k; x.lineWidth = (1.4 + R() * 2.4) * k; x.beginPath();
    if (i % 4 === 0) for (let j = 0; j < 11; j++) { const a = j * Math.PI / 5 - 1.57, q = j % 2 ? r * .42 : r;
      x.lineTo(px + Math.cos(a) * q, py + Math.sin(a) * q); }
    else if (i % 4 === 1) for (let a = 0; a < 11; a += .3) x.lineTo(px + Math.cos(a) * r * a / 11, py + Math.sin(a) * r * a / 11);
    else if (i % 4 === 2) { x.moveTo(px - r, py); x.bezierCurveTo(px - r * .3, py - r * 1.6, px + r * .3, py + r * 1.6, px + r, py);
      x.quadraticCurveTo(px, py + r * .4, px - r, py); x.fill(); }
    else for (let j = 0; j < 3; j++) { x.moveTo(px - r, py + j * 5 * k); x.lineTo(px + r, py + (j * 5 - 4) * k); }
    x.stroke();
  }
  x.lineWidth = 6 * k; x.beginPath(); x.moveTo(0, 226); x.lineTo(256, 226); x.stroke(); return c;
}

/** Bilder in der Reihenfolge, in der sie hochgeladen werden */
const ORDER = ['body0', 'body1', 'body0_m', 'body1_m', 'head0', 'head1', 'head2', 'head0_n', 'head1_n', 'head2_n', 'body0_n', 'body1_n', 'hair1'];
const SPARE = 2;                                         // freie Trikotebenen für Leute, die erst im Spiel dazukommen

/** Ein Satz Figurentexturen in einer Auflösung. step() erledigt jeweils eine kleine Arbeit und liefert false, wenn alles fertig ist. */
class TextureSet {
  /** from: ein fertiger Satz, von dem alles außer den Trikots übernommen wird (die Bilder selbst sind dann schon freigegeben) */
  constructor(ctx, images, kitSize, from = null) {
    this.ctx = ctx; this.images = images; this.from = from; this.kitSize = kitSize; this.done = !!from; this.at = 0; this.kits = null; this.room = 0;
    if (from) { for (const k of ['size', 'fbo', 'color', 'mask', 'heads', 'headN', 'bodyN', 'hair', 'field']) this[k] = from[k]; return; }
    this.size = images.body0.width; const { glx, tier } = ctx, { gl } = glx, S = this.size, aniso = tier >= 2 ? 8 : tier ? 2 : 1; this.fbo = gl.createFramebuffer();
    const field = (srgb, layers, size = S) => {
      const t = gl.createTexture(); glx.editTexture(t, gl.TEXTURE_2D_ARRAY);
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.log2(size) + 1, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, size, size, layers);
      glx.params(gl.TEXTURE_2D_ARRAY, { mips: true, wrap: false, aniso }); return t;
    };
    this.color = []; this.mask = []; this.heads = field(true, 3); this.headN = field(false, 3); this.bodyN = field(false, 2); this.hair = null;
    this.field = field;
  }
  /** Platz für n Trikots schaffen; was schon gezeichnet war, ist danach weg */
  open(n) { if (n <= this.room) return; if (this.kits) this.ctx.glx.freeTexture(this.kits); this.room = n;
    this.kits = this.field(true, n, this.kitSize); }
  resize(kitSize) { this.kitSize = kitSize; if (this.kits) this.ctx.glx.freeTexture(this.kits); this.kits = null; this.room = 0; }
  put(field, layer, img, last) {
    const { glx } = this.ctx, { gl } = glx, T = gl.TEXTURE_2D_ARRAY; glx.editTexture(field, T);
    gl.texSubImage3D(T, 0, 0, 0, layer, this.size, this.size, 1, gl.RGBA, gl.UNSIGNED_BYTE, img); if (last) gl.generateMipmap(T);
  }
  step() {
    const i = this.at++, { glx } = this.ctx, { gl } = glx, I = this.images;
    const name = ORDER[i], img = I[name];
    if (i < 2) this.color[i] = glx.image(img, { srgb: true, mips: false });
    else if (i < 4) {
      const t = this.mask[i - 2] = gl.createTexture(); glx.editTexture(t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img); glx.params(gl.TEXTURE_2D, { filter: false });
    } else if (i < 7) this.put(this.heads, i - 4, img, i === 6);
    else if (i < 10) this.put(this.headN, i - 7, img, i === 9);
    else if (i < 12) this.put(this.bodyN, i - 10, img, i === 11);
    else this.hair = glx.image(img, { srgb: true, aniso: 2 });
    img.close?.();                                       // sonst bleiben 40 bis 80 MB entpackte Bilder liegen
    this.done = i >= 12; return !this.done;
  }
  /** Trikot in Ebene layer zeichnen; danach mips() rufen */
  bake(layer, kit, body, prog, print) {
    const { glx } = this.ctx, { gl } = glx, u = prog.u, set = (loc, hex) => { hexLinear(/^#[0-9a-f]{6}$/i.test(hex || '') ? hex : '#111111',
      rgb); gl.uniform3f(loc, rgb[0], rgb[1], rgb[2]); };
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo); gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, this.kits, 0, layer);
    gl.viewport(0, 0, this.kitSize, this.kitSize);
    if (!prog.use()) return; glx.apply(STATE.screen);
    set(u.uShirt, kit.shirt); set(u.uAlt, kit.alt); set(u.uSleeve, kit.sleeve || kit.shirt); set(u.uTrim, kit.trim);
    set(u.uShorts, kit.shorts); set(u.uSocks, kit.socks);
    set(u.uGlove, kit.glove); set(u.uGlove2, kit.glove2); set(u.uJacket, kit.jacket || kit.shirt);
    gl.uniform4i(u.uMode, PATTERN[kit.pattern] || 0, kit.long ? 1 : 0, kit.civil ? 1 : 0, kit.jacket ? 1 : 0);
    glx.bindTexture(TEX.kits, this.color[body]); glx.bindTexture(TEX.bodyN, this.mask[body]); glx.bindTexture(TEX.text, print); glx.fullscreen();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  mips() { const { glx } = this.ctx, { gl } = glx; glx.editTexture(this.kits, gl.TEXTURE_2D_ARRAY); gl.generateMipmap(gl.TEXTURE_2D_ARRAY); }
  /** onlyKits: der Nachfolger benutzt den Rest weiter */
  free(onlyKits = !!this.from) {
    const { glx } = this.ctx; if (this.kits) glx.freeTexture(this.kits); if (onlyKits) return;
    for (const t of [...this.color, ...this.mask, this.heads, this.headN, this.bodyN, this.hair]) if (t) glx.freeTexture(t);
    glx.gl.deleteFramebuffer(this.fbo);
  }
}
const rgb = new Float32Array(3);

// ---------- 4. Actors ----------
export class Actors {
  constructor(ctx, core, textures) {
    this.ctx = ctx; this.core = core; const { glx } = ctx, { gl } = glx;
    this.data = new Float32Array(MAX * WIDTH * 4); this.lists = new Uint8Array(LISTS * KINDS * MAX); this.counts = new Uint8Array(LISTS * KINDS);
    this.skinTex = glx.texture({ w: WIDTH, h: MAX, internal: gl.RGBA32F, filter: false });
    this.listBuf = glx.buffer(this.lists, gl.DYNAMIC_DRAW); this.meshes = []; this.makeMeshes();
    this.empty = glx.vao([], glx.quadIndex());
    this.tattoo = this.image8(drawTattoo(), null); this.text = null; this.textScale = 0;
    this.print = makeCanvas(480, 320); this.printTex = null;
    this.wounds = ctx.wounds = new Wounds(ctx, core.meshes, MAX);
    this.men = new Array(MAX).fill(null); this.n = 0; this.now = null; this.next = null; this.layers = new Map(); this.fresh = [];
    this.redraw = false;
    this.bind = this.shadowPoints(core); this.lamps = new Float32Array(16); this.setTextures(textures);
  }
  makeMeshes() {
    const { glx } = this.ctx, { gl } = glx, { meshes } = this.core, make = (m, buf, idx, list) => glx.vao([
      { buf, loc: 0, size: 4, type: gl.SHORT, stride: 24 }, { buf, loc: 1, size: 4, type: gl.BYTE, norm: true, stride: 24, offset: 8 },
      { buf, loc: 2, size: 2, type: gl.UNSIGNED_SHORT, norm: true, stride: 24, offset: 12 }, { buf, loc: 3, size: 4, type: gl.UNSIGNED_BYTE,
        int: true, stride: 24, offset: 16 },
      { buf, loc: 4, size: 4, type: gl.UNSIGNED_BYTE, norm: true, stride: 24, offset: 20 }, { buf: this.listBuf, loc: 5, size: 1,
        type: gl.UNSIGNED_BYTE, int: true, stride: 1, offset: list * MAX, div: 1 },
    ], idx);
    const loaded = new Map(), get = name => {
      const m = meshes[name]; if (!loaded.has(m)) loaded.set(m, { m, buf: glx.buffer(m.vtx), idx: glx.indexBuffer(m.idx) }); return loaded.get(m);
    };
    const tiny = MESHES.map(n => { const g = n === 'hair1' ? null : coarse(meshes[n + '_l'], n[0] === 'b' ? 560 : 380); return g ? { m: g,
      buf: glx.buffer(g.vtx), idx: glx.indexBuffer(g.idx) } : get(n + '_l'); });
    for (let l = 0; l < LISTS; l++) for (let k = 0; k < KINDS; k++) {
      const { m, buf, idx } = l === TINY ? tiny[k] : get(MESHES[k] + (l === FULL ? '' : '_l'));
      this.meshes.push({ vao: make(m, buf, idx, l * KINDS + k), count: m.indices });
    }
  }
  /** Messpunkte für die Schatten am Boden, im Bindungsraum (cm): Sohlenmitte, Becken, Brust, Scheitel */
  shadowPoints({ bindP: P }) {
    const at = (b, x, y, z) => [P[b * 3] + x, y ?? P[b * 3 + 1], P[b * 3 + 2] + z];
    return new Float32Array([...at(B.L_Foot, 0, 1, 7), ...at(B.R_Foot, 0, 1, 7), ...at(B.Pelvis, 0, null, 0), ...at(B.Spine2, 0, null, 4),
      ...at(B.Head, 0, 176, 2)]);
  }
  /** einkanaliges Bild (weiß auf schwarz) */
  image8(canvas, old) {
    const { glx } = this.ctx, { gl } = glx, t = old || gl.createTexture(); glx.editTexture(t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, canvas); gl.generateMipmap(gl.TEXTURE_2D);
    glx.params(gl.TEXTURE_2D, { mips: true, aniso: 4 }); return t;
  }

  // ---- Stufen und Programme ----
  load(tier) {
    const { glx } = this.ctx, o = (more = {}) => ({ tier, light: true, samplers: SAMPLERS, ...more });
    return {
      body: glx.program('figure-body', FIGURE_VS, BODY_FS, o({ defines: { BODY: 1 } })), head: glx.program('figure-head', FIGURE_VS, HEAD_FS,
        o()), hair: glx.program('figure-hair', FIGURE_VS, HAIR_FS, o()),
      shadow: tier ? glx.program('figure-shadow', SHADOW_VS, SHADOW_FS, { tier: 1, samplers: SAMPLERS }) : null,
      shadowHair: tier ? glx.program('figure-shadow-hair', SHADOW_VS, SHADOW_FS, { tier: 1, samplers: SAMPLERS, defines: { HAIR: 1 } }) : null,
      blob: glx.program('figure-blob', BLOB_VS, BLOB_FS, { samplers: SAMPLERS }), kit: glx.program('kit', FULLSCREEN_VS, KIT_FS, { samplers: SAMPLERS }),
    };
  }
  prepare(tier) { this.load(tier); }
  warm(tier) {
    const P = this.load(tier), S = this.ctx.gl.UNSIGNED_SHORT, { vao } = this.meshes[0];
    const list = [[P.head, STATE.opaque, vao, S], [P.body, STATE.opaque, vao, S], [P.hair, STATE.cutout, vao, S], [P.blob, STATE.premul, this.empty, S]];
    if (P.shadow) list.push([P.shadow, STATE.shadow, vao, S, 'shadow'], [P.shadowHair, STATE.shadow, vao, S, 'shadow']); return list;
  }
  setTier(tier) {
    this.tier = tier; this.prog = this.load(tier); const scale = tier >= 2 ? 2 : 1;
    if (scale !== this.textScale) { this.textScale = scale; this.sheet = makeCanvas(CELL.w * CELL.cols * scale, CELL.h * CELL.rows * scale);
      this.redraw = true; }
    if (this.images && this.now && this.now.kitSize !== this.kitSize()) this.renew();
  }
  /** auf Handys genügen 512: dort ist kaum eine Figur höher als 400 Bildpunkte, und 1024 kosten 78 MB */
  kitSize() { return Math.min(this.width, this.ctx.tier ? MOBILE ? 512 : 1024 : 256); }
  setTextures(textures) {
    if (!textures || ORDER.some(n => !textures[n]) || this.images && textures.body0 === this.images.body0) return;
    this.images = textures; this.width = textures.body0.width; this.next?.free(); this.next = new TextureSet(this.ctx, textures, this.kitSize()); this.nextKits = null;
  }
  /** Trikots neu zeichnen: andere Größe oder zu wenig Platz */
  renew() {
    this.nextKits = null; if (this.next && !this.next.from) { this.next.resize(this.kitSize()); return; }
    this.next?.free(); this.next = this.now ? new TextureSet(this.ctx, null, this.kitSize(), this.now) : null;
  }

  // ---- Einkleiden ----
  setMatch(match) {
    this.men.fill(null); this.n = 0; this.layers.clear(); this.fresh.length = 0; this.wounds.reset(); if (match) this.enlist(match.cast);
  }
  /** neue Leute einkleiden; ein ausgewechselter Schiedsrichter kommt mitten im Spiel */
  enlist(cast) {
    const n = Math.min(cast.length, MAX);
    for (let i = 0; i < n; i++) if (this.men[i] !== cast[i]) { this.men[i] = cast[i]; this.dress(i, cast[i]); }
    for (let i = n; i < this.n; i++) this.men[i] = null;
    this.n = n;
  }
  /** Ebene eines Trikots; neue werden im nächsten Bild gezeichnet */
  layerOf(kit, body) {
    const key = kit.id + '/' + body; let l = this.layers.get(key); if (l) return l.layer;
    l = { layer: this.layers.size, kit, body }; this.layers.set(key, l); this.fresh.push(l); this.nextKits = null;
    if (this.now && l.layer >= this.now.room && !this.next) this.renew();
    return l.layer;
  }
  dress(i, p) {
    const { av } = p, { kit, look = {}, body, head } = av, D = this.data, o = (i * WIDTH + LOOK) * 4, skin = this.core.rig.skin,
      tone = TONES[av.tone || 0], F = FLAG;
    const set = (k, r, g, b, a) => { const q = o + k * 4; D[q] = r; D[q + 1] = g; D[q + 2] = b; if (a !== undefined) D[q + 3] = a;
      }, color = (k, hex) => { hexLinear(/^#[0-9a-f]{6}$/i.test(hex || '') ? hex : '#111111', rgb); set(k, rgb[0], rgb[1], rgb[2]); };
    const own = !!av.number && !kit.civil; let flags = body === 0 ? F.whiteBoots : 0;
    if (kit.civil) flags |= F.civil; if (kit.long) flags |= F.long;
    if (kit.pattern === 'hoop') flags |= F.hoop; // die Brustnummer steht auf dem Streifen
    if (look.captain) flags |= F.captain;
    if (look.tape) flags |= look.tape > 1 ? F.tapeL | F.tapeR : F.tapeR; if (look.tattoo) flags |= look.tattoo > 1 ? F.tattooR : F.tattooL;
    if (av.bandage) flags |= av.bandage === 'l' ? F.bandL : F.bandR;
    set(0, this.layerOf(kit, body), -1, own ? i : -1, flags);
    const shade = c => (tone[c] * clamp((skin.head[head][c] / skin.body[body][c]) ** (1 / 2.2), .3, 1.7)) ** 2.2;
    set(1, shade(0), shade(1), shade(2));
    color(2, look.boots === undefined ? (kit.id === 'ref' ? '#f4f4f2' : '#17181b') : BOOTS[look.boots]); color(3, kit.ink);
    color(4, kit.shortInk || kit.ink);
    const hair = HAIR[look.hair]; set(5, tone[0], tone[1], tone[2], hair ? look.hair === 'black' ? 1 : 2 : 0);
    set(6, ...(hair || [0, 0, 0]).map(v => v / 255), look.beard || 0); set(10, ...(CURLS[look.hair] || [1, 1, 1]), -1);
    for (let k = 0; k < 3; k++) { const s = av.scars?.[k]; if (s === undefined) set(7 + k, 0, 0, 0, 0); else set(7 + k, ...this.scarAt(head, s)); }
    this.wounds.enroll(av, i); if (own) this.redraw = true;
  }
  scarAt(head, k) {
    const uv = this.core.meshes['head' + head].uv.face, out = [];
    for (const [x, y, z] of SCARS[k % SCARS.length]) {
      let best = 0, least = 1e9; for (let i = 0; i < uv.length; i += 5) { const d = (uv[i + 2] - x) ** 2 + (uv[i + 3] - y) ** 2 + (uv[i + 4] - z) ** 2; if (d < least) { least = d; best = i; } }
      out.push(uv[best] * 700, (1 - uv[best + 1]) * 700);
    }
    return Math.hypot(out[2] - out[0], out[3] - out[1]) > 180 ? [0, 0, 0, 0] : out;
  }
  drawText(i, av) {
    const x = this.sheet.getContext('2d'), k = this.textScale; this.cell(x, i, k);
    x.font = '900 118px "Arial Narrow", Impact, sans-serif'; x.save(); x.translate(CELL.cx, CELL.cy); x.scale(.86, 1);
    x.fillText(av.number, 0, 0, 200); x.restore();
    x.font = '800 25px "Arial Narrow", Arial, sans-serif'; x.fillText(String(av.name || '').toUpperCase(), CELL.cx, CELL.cy - 78, 170);
  }
  cell(x, i, k) {
    const px = i % CELL.cols * CELL.w, py = (i / CELL.cols | 0) * CELL.h; x.setTransform(k, 0, 0, k, px * k, py * k); x.fillStyle = '#000';
    x.fillRect(0, 0, CELL.w, CELL.h);
    x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
  }
  drawSheet() {
    const x = this.sheet.getContext('2d'); this.redraw = false;
    for (let i = 0; i < this.n; i++) { const p = this.men[i]; if (p && p.av.number && !p.av.kit.civil && i < 24) this.drawText(i, p.av); }
    this.cell(x, 24, this.textScale); x.font = '900 100px Arial, sans-serif'; x.fillText('C', CELL.cx, CELL.cy);
    this.text = this.image8(this.sheet, this.text);
  }

  // ---- Vorbereitende Arbeit, über Bilder verteilt ----
  work() {
    const { next, now } = this; if (this.redraw) this.drawSheet();
    if (now && this.fresh.length && this.prog.kit.ready) { for (const l of this.fresh) if (l.layer < now.room) this.paint(now, l);
      this.fresh.length = 0; now.mips(); return; }
    if (!next) return;
    if (!next.done) { if (now) { next.step(); return; } while (next.step()); }
    if (!this.prog.kit.ready) return;
    // alle Trikots im neuen Satz zeichnen, dann erst umschalten; beim Start in einem Zug, später eins je Bild
    if (!this.nextKits) { this.nextKits = [...this.layers.values()]; next.open(this.nextKits.length + SPARE); }
    let n = now ? 1 : MAX;
    while (n-- && this.nextKits.length) this.paint(next, this.nextKits.pop());
    if (this.nextKits.length) return;
    next.mips(); now?.free(next.from === now); next.from = null; this.now = next; this.next = this.nextKits = null; this.fresh.length = 0;
  }
  paint(set, { layer, kit, body }) {
    const { glx } = this.ctx, { gl } = glx; drawPrint(this.print.getContext('2d'), kit);
    const t = this.printTex ||= gl.createTexture(); glx.editTexture(t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, this.print); gl.generateMipmap(gl.TEXTURE_2D);
    glx.params(gl.TEXTURE_2D, { mips: true });
    set.bake(layer, kit, body, this.prog.kit, t);
  }

  // ---- je Bild ----
  update(frame) {
    const cast = frame.cast || frame.match?.cast; this.counts.fill(0); this.shown = false; if (cast) this.enlist(cast);
    this.work(); this.wounds.update(frame.dt); if (!cast || !this.now) return;
    const { view } = frame, { eye, planes } = view, D = this.data, lens = 2 * Math.tan(view.fov * Math.PI / 360) / view.height; let top = 0;
    for (let i = 0; i < this.n; i++) {
      const p = this.men[i], o = (i * WIDTH + LOOK) * 4, { pos, av } = p, layers = this.layers; D[o] = -1; if (!p.visible || p.gone) continue;
      const y = p.state === 'play' ? pos.y + .9 : .5, seen = inView(planes, pos.x, y, pos.z, 1.5),
        casts = view.tier > 0 && inLight(view.lightViewProj, pos.x, y, pos.z);
      if (!seen && !casts) continue;
      D.set(p.skin, i * WIDTH * 4); D[o] = layers.get(av.kit.id + '/' + av.body).layer; D[o + 1] = this.wounds.layer(i, 0);
      D[o + 43] = this.wounds.layer(i, 1);
      D[o + 7] = av.sweat; D[o + 11] = av.mud[0]; D[o + 15] = av.mud[1]; D[o + 19] = av.mud[2]; top = i + 1;
      if (casts) this.list(CAST, i, av);
      if (!seen) continue; const px = 1.8 / (Math.hypot(pos.x - eye.x, y - eye.y, pos.z - eye.z) * lens);
      this.list(px > DETAIL[view.tier] ? FULL : px > SMALL ? LOW : TINY, i, av);
    }
    if (!top) return; this.shown = true; const { glx } = this.ctx, { gl } = glx;
    glx.editTexture(this.skinTex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, WIDTH, top, gl.RGBA, gl.FLOAT, D);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.listBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.lists); this.top = top;
  }
  list(kind, i, av) { this.add(kind * KINDS + av.body, i); this.add(kind * KINDS + 2 + av.head, i);
    if (av.head === 1) this.add(kind * KINDS + 5, i); }
  add(l, i) { this.lists[l * MAX + this.counts[l]++] = i; }

  drawGroup(list, k, prog) {
    const l = list * KINDS + k, n = this.counts[l]; if (!n) return; const { glx } = this.ctx, { vao, count } = this.meshes[l];
    glx.gl.uniform1f(prog.u.uKind, k < 2 ? k : k - 2); glx.bindVao(vao); glx.drawInstanced(count, glx.gl.UNSIGNED_SHORT, 0, n);
  }
  drawShadow() {
    if (!this.shown) return; const { glx } = this.ctx, P = this.prog; glx.apply(STATE.shadow); glx.bindTexture(TEX.skin, this.skinTex);
    if (P.shadow.use()) for (let k = 0; k < 5; k++) this.drawGroup(CAST, k, P.shadow);
    if (P.shadowHair.use()) { glx.bindTexture(TEX.hair, this.now.hair); this.drawGroup(CAST, 5, P.shadowHair); }
  }
  bindAll() {
    const { glx } = this.ctx, A = glx.gl.TEXTURE_2D_ARRAY, S = this.now; glx.bindTexture(TEX.skin, this.skinTex);
    glx.bindTexture(TEX.kits, S.kits, A); glx.bindTexture(TEX.bodyN, S.bodyN, A);
    glx.bindTexture(TEX.text, this.text); glx.bindTexture(TEX.wounds, this.wounds.tex, A); glx.bindTexture(TEX.heads, S.heads, A);
    glx.bindTexture(TEX.headN, S.headN, A);
    glx.bindTexture(TEX.hair, S.hair); glx.bindTexture(TEX.tattoo, this.tattoo);
  }
  drawOpaque() {
    if (!this.shown) return; const { glx } = this.ctx, P = this.prog; this.bindAll(); glx.apply(STATE.opaque);
    if (P.head.use()) for (let l = 0; l < CAST; l++) for (let k = 2; k < 5; k++) this.drawGroup(l, k, P.head);
    if (P.body.use()) for (let l = 0; l < CAST; l++) { glx.apply(l === FULL && this.tier ? STATE.double : STATE.opaque); for (let k = 0; k < 2; k++) this.drawGroup(l, k, P.body); }
    if (this.counts[5] + this.counts[KINDS + 5] + this.counts[2 * KINDS + 5] && P.hair.use()) { glx.apply(STATE.cutout);
      for (let l = 0; l < CAST; l++) this.drawGroup(l, 5, P.hair); }
  }
  drawTransparent(view) {
    if (!this.shown || !this.prog.blob.use()) return; const { glx } = this.ctx, { gl } = glx, u = this.prog.blob.u, L = this.lamps;
    // Versatz des Schattens je Meter Höhe; ohne Schattenkarte zeichnet der erste Platz das Hauptlicht
    const k = view.tier ? (view.night ? .17 : .1) * (view.wet ? .7 : 1) : 0;
    L.set([.739, -.652, view.tier ? 0 : .52, .15, -.78, -.62, k, 1, -.66, .74, k * .9, 1, .8, .6, k * .8, 1]);
    glx.bindTexture(TEX.skin, this.skinTex); glx.apply(STATE.premul); glx.bindVao(this.empty); gl.uniform3fv(u.uBone, this.bind);
    gl.uniform4fv(u.uLamp, L);
    glx.drawQuads(0, this.top * PARTS);
  }
}

/** Netz vergröbern: Ecken einer Zelle (Kante in 1/100 cm) fallen auf einen Ort zusammen; wo die Textur springt, bleiben sie getrennt */
function coarse(mesh, cell) {
  const n = mesh.verts, stride = 24, bytes = new Uint8Array(mesh.vtx.buffer, mesh.vtx.byteOffset, n * stride),
    short = new Int16Array(mesh.vtx.buffer, mesh.vtx.byteOffset, n * 12), uv = new Uint16Array(short.buffer, short.byteOffset, n * 12);
  const place = new Map(), corner = new Map(), to = new Uint16Array(n), used = [], out = new Uint8Array(n * stride), idx = [];
  for (let i = 0; i < n; i++) {
    const s = i * 12, key = [0, 1, 2].map(k => Math.round(short[s + k] / cell)).join(), own = key + '/' + (uv[s + 6] >> 13) + '/' + (uv[s + 7] >> 13);
    if (!place.has(key)) place.set(key, i); if (!corner.has(own)) { corner.set(own, used.length); used.push([i, place.get(key)]);
      } to[i] = corner.get(own);
  }
  used.forEach(([i, at], j) => { out.set(bytes.subarray(i * stride, (i + 1) * stride), j * stride); out.set(bytes.subarray(at * stride,
    at * stride + 6), j * stride); });
  const home = j => used[j][1];
  for (let t = 0; t < mesh.indices; t += 3) { const a = to[mesh.idx[t]], b = to[mesh.idx[t + 1]], c = to[mesh.idx[t + 2]];
    if (home(a) !== home(b) && home(b) !== home(c) && home(a) !== home(c)) idx.push(a, b, c); }
  return { verts: used.length, indices: idx.length, vtx: out.slice(0, used.length * stride), idx: new Uint16Array(idx) };
}

function inView(P, x, y, z, r) { for (let i = 0; i < 24; i += 4) if (P[i] * x + P[i + 1] * y + P[i + 2] * z + P[i + 3] < -r) return false;
  return true; }
function inLight(m, x, y, z) {
  const kx = 1 + Math.hypot(m[0], m[4], m[8]) * 1.2, ky = 1 + Math.hypot(m[1], m[5], m[9]) * 1.2;
  return Math.abs(m[0] * x + m[4] * y + m[8] * z + m[12]) < kx && Math.abs(m[1] * x + m[5] * y + m[9] * z + m[13]) < ky;
}
