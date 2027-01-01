// Gemeinsames GLSL: Uniform-Block, Rauschen, Lichtmodell, Nebel, Tonwertkurve. Kulisse und Figuren benutzen dasselbe.
//
// In jedem Shader verfügbar (FRAME_GLSL):
//   uViewProj, uView, uProj, uShadowMat    Matrizen (uShadowMat: Welt nach 0..1 in der Schattenkarte)
//   uEye.xyz, uEye.w = Zeit in s           uLook.xyz = Blickpunkt, uLook.w = Abstand dorthin
//   uWx = (nass 0..1, Nacht 0..1, Helligkeit der Ränge, Belichtung)
//   uRes = (Breite, Höhe, 1/Breite, 1/Höhe) uMood = (Stimmung Heim, Stimmung Gast, s seit Heimtor, s seit irgendeinem Tor)
//   uFans1, uFans2 Farben der Gäste        uLens = (Zeitlupe 0..1, Meter je Bildpunkt in 1 m Abstand, dt, Schärfe der Halme)
//   hash11, hash12, hash22, vnoise(vec2)
// Zusätzlich in Fragment-Shadern mit light: true (LIGHT_GLSL):
//   float shadowAt(vec3 P, vec3 N)         1 = im Licht
//   vec3  shade(P, N, V, albedo, rough, f0, ao)   fertig beleuchtet, linear; V zeigt zur Kamera
//   vec3  envLight(vec3 r, float rough)    Spiegelbild des Stadions
//   vec3  fogged(vec3 c, vec3 P)
//   vec4  finish(vec3 c, float a)          letzter Schritt JEDES Farb-Shaders: Stufe 0/1 Tonwertkurve, Stufe 2/3 lineares HDR
//   vec4  finishPremul(vec3 c, float a)    dasselbe mit vormultipliziertem Alpha
//   vec4  finishAdd(vec3 c)                für additive Lichter
// Farben sind immer linear. Weiße Trikots liegen bei etwa .75, Leuchtendes darf bis etwa 12 gehen.

export const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2DShadow;
precision highp sampler2DArray;
`;

/** Größe des Uniform-Blocks in Float32 und Lage der Felder; der Renderer füllt ihn */
export const FRAME = {
  viewProj: 0, view: 16, proj: 32, shadow: 48, eye: 64, look: 68, keyDir: 72, keyCol: 76, fillDir: 80, fillCol: 84,
  rimDir: 88, rimCol: 92, up: 96, down: 100, zenith: 104, horizon: 108, flood: 112, fog: 116, wx: 120, res: 124,
  mood: 128, fans1: 132, fans2: 136, lens: 140, SIZE: 144,
};

export const FRAME_GLSL = `
layout(std140) uniform Frame {
  mat4 uViewProj, uView, uProj, uShadowMat;
  vec4 uEye, uLook, uKeyDir, uKeyCol, uFillDir, uFillCol, uRimDir, uRimCol, uAmbUp, uAmbDown;
  vec4 uZenith, uHorizon, uFlood, uFog, uWx, uRes, uMood, uFans1, uFans2, uLens;
};
#define PI 3.14159265
#define sat(x) clamp(x, 0., 1.)
float hash11(float p) { p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash12(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 hash22(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y);
}
float luma(vec3 c) { return dot(c, vec3(.2126, .7152, .0722)); }
`;

export const TONE_GLSL = `
vec3 tonemap(vec3 x) {
  // gefilmte Kurve: weiche Schulter für Flutlicht und LED, Schatten behalten Zeichnung
  x *= uWx.w;
  return sat((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14));
}
vec3 grade(vec3 c) {
  float l = luma(c);
  c = mix(vec3(l), c, 1.02);
  c += (vec3(-.006, .0, .012) * (1. - l) + vec3(.012, .004, -.012) * l) * (1. - abs(2. * l - 1.));
  return sat(c);
}
vec3 encode(vec3 c) { c = max(c, vec3(0.)); return mix(1.055 * pow(c, vec3(1. / 2.4)) - .055, c * 12.92, step(c, vec3(.0031308))); }
`;

export const LIGHT_GLSL = TONE_GLSL + `
uniform sampler2DShadow uShadow;
float shadowTap(vec3 s, mat2 m, vec2 px, float i) {
  float t = i * 2.39996; return texture(uShadow, vec3(s.xy + m * vec2(cos(t), sin(t)) * sqrt((i + .5) / 12.) * px * 2.6, s.z));
}
float shadowAt(vec3 P, vec3 N) {
#if TIER == 0
  return 1.;
#else
  vec3 s = (uShadowMat * vec4(P + N * .025, 1.)).xyz;
  vec2 e = min(s.xy, 1. - s.xy);
  if (min(e.x, e.y) <= 0. || s.z >= 1.) return 1.;
  float lit = 0.;
  vec2 px = 1. / vec2(textureSize(uShadow, 0));
#if TIER == 1
  lit = texture(uShadow, vec3(s.xy + px * vec2(-.25, .75), s.z)) + texture(uShadow, vec3(s.xy + px * vec2(.75, .25), s.z))
      + texture(uShadow, vec3(s.xy + px * vec2(.25, -.75), s.z)) + texture(uShadow, vec3(s.xy + px * vec2(-.75, -.25), s.z));
  lit *= .25;
#elif TIER == 2
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) lit += texture(uShadow, vec3(s.xy + px * vec2(i, j) * 1.4, s.z));
  lit /= 9.;
#else
  // gedrehte Scheibe: weicher Rand ohne sichtbare Stufen
  float a = 6.2832 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
  mat2 m = mat2(cos(a), sin(a), -sin(a), cos(a));
  // erst vier Griffe am Rand der Scheibe; sind sie sich einig, genügt das
  for (int i = 8; i < 12; i++) lit += shadowTap(s, m, px, float(i));
  if (lit < .01 || lit > 3.99) lit *= .25;
  else { for (int i = 0; i < 8; i++) lit += shadowTap(s, m, px, float(i)); lit /= 12.; }
#endif
  float fade = smoothstep(0., .06, min(e.x, e.y));
  return 1. - (1. - lit) * fade * uKeyDir.w;
#endif
}

vec3 envLight(vec3 r, float rough) {
  // Himmel, dunkle Ränge, heller Kranz aus Flutlichtbänken unter dem Dach, grüner Rasen
  float y = r.y, soft = .04 + rough * .5;
  vec3 c = mix(uHorizon.rgb, uZenith.rgb, smoothstep(.45, 1., y));
  c = mix(vec3(.05, .052, .06) * uWx.z, c, smoothstep(.58 - soft, .58 + soft, y));
  c = mix(uAmbDown.rgb * .6, c, smoothstep(-soft, soft, y));
  float e = (y - .53) / (.035 + rough * .3), ring = exp(-e * e);
#if TIER >= 2
  float bank = smoothstep(-.35 - rough * 2., .35 + rough * .6, sin(atan(r.z, r.x) * 10. + .8));
  ring *= bank;
#else
  ring *= .55;
#endif
  return c + uFlood.rgb * ring * (.05 / (.035 + rough * .3));
}

vec3 envFresnel(vec3 f0, float rough, float nv) {
  vec4 r = rough * vec4(-1., -.0275, -.572, .022) + vec4(1., .0425, 1.04, -.04);
  float a = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
  vec2 ab = vec2(-1.04, 1.04) * a + r.zw;
  return f0 * ab.x + ab.y * sat(18. * f0.g);                // fast schwarze Stoffe spiegeln auch am Rand kaum
}

float ggx(vec3 N, vec3 L, vec3 V, float rough) {
  vec3 H = normalize(L + V);
  float nl = max(dot(N, L), 0.), nh = max(dot(N, H), 0.), lh = max(dot(L, H), .1);
  float a2 = rough * rough; a2 *= a2;
  float d = nh * nh * (a2 - 1.) + 1.;
  return nl * a2 / (d * d * max(lh * lh, .1) * (rough * 4. + 2.)) ;
}

vec3 shade(vec3 P, vec3 N, vec3 V, vec3 albedo, float rough, float f0, float ao) {
  float sh = shadowAt(P, N);
  vec3 d = uKeyCol.rgb * (max(dot(N, uKeyDir.xyz), 0.) * sh)
         + uFillCol.rgb * max(dot(N, uFillDir.xyz), 0.)
         + uRimCol.rgb * max(dot(N, uRimDir.xyz), 0.)
         + mix(uAmbDown.rgb, uAmbUp.rgb, N.y * .5 + .5) * ao;
  vec3 c = albedo * d;
#if TIER >= 1
  float nv = max(dot(N, V), .02);
  float sp = ggx(N, uKeyDir.xyz, V, rough) * sh;
  c += uKeyCol.rgb * sp * f0 * 4.;
#if TIER >= 2
  c += (uRimCol.rgb * ggx(N, uRimDir.xyz, V, rough) + uFillCol.rgb * ggx(N, uFillDir.xyz, V, rough)) * f0 * 4.;
#endif
  c += envLight(reflect(-V, N), rough) * envFresnel(vec3(f0), rough, nv) * ao;
#endif
  return c;
}

vec3 fogged(vec3 c, vec3 P) {
  float d = distance(P, uEye.xyz);
  return mix(uFog.rgb, c, exp(-d * uFog.w));
}

vec4 finish(vec3 c, float a) {
#ifdef HDR_OUT
  return vec4(min(c, vec3(24.)), a);
#else
  return vec4(encode(grade(tonemap(c))), a);
#endif
}
vec4 finishPremul(vec3 c, float a) { vec4 o = finish(c, a); return vec4(o.rgb * a, a); }
vec4 finishAdd(vec3 c) {
#ifdef HDR_OUT
  return vec4(c, 0.);
#else
  return vec4(sat(pow(max(c, vec3(0.)) * uWx.w, vec3(.72))), 0.);
#endif
}
`;

/** bildfüllendes Dreieck, vUv 0..1; z = 1 liegt ganz hinten */
export const FULLSCREEN_VS = `
out vec2 vUv;
void main() {
  vUv = vec2(gl_VertexID == 1 ? 2. : 0., gl_VertexID == 2 ? 2. : 0.);
  gl_Position = vec4(vUv * 2. - 1., 1., 1.);
}`;
