// Werbebanden und Fanbanner in einer kleinen Textur: Zeile 0 und 1 sechs Anzeigen, Zeile 2 Torjubel, Zeile 3 Banner.
const W = 2048, ROW = 128;
const ADS = [
  ['KNOCHEN & SÖHNE', '#0b1f4b', '#fff', 'ORTHOPÄDIE'], ['BRUTALA', '#c40f22', '#fff', 'DAS BIER DANACH'],
  ['PFLASTERKÖNIG', '#f4f4f4', '#c40f22', 'HÄLT.'], ['GRÄTSCHTEC', '#0a0a0a', '#e9ff2e', 'STOLLEN AUS STAHL'],
  ['ZAHNERSATZ24', '#0d6b57', '#fff', 'ÜBER NACHT'], ['AUA VERSICHERUNG', '#f3b700', '#111', 'ZAHLT NIE'],
];
const BANNERS = [['KNIE? NIE!', '#b3122a', '#fff'], ['BEINHART SEIT 1904', '#16171b', '#fff'], ['BLOCK SCHIENBEIN', '#e9e9e4', '#b3122a'], ['ULTRAS OHNE SCHONER', '#b3122a', '#f4d35e']];

export function adsTexture(glx) {
  const c = document.createElement('canvas'); c.width = W; c.height = ROW * 4;
  const x = c.getContext('2d'); x.textBaseline = 'middle'; x.textAlign = 'center';
  const box = (px, py, w, bg) => { x.fillStyle = bg; x.fillRect(px, py, w + 1, ROW); };
  ADS.forEach(([name, bg, ink, sub], i) => {
    const w = W / 3, px = i % 3 * w, py = (i / 3 | 0) * ROW;
    box(px, py, w, bg); x.fillStyle = ink;
    x.font = 'italic 900 66px "Arial Black", Arial, sans-serif'; x.fillText(name, px + w / 2, py + 50, w - 50);
    x.font = '700 27px Arial, sans-serif'; x.fillText(sub, px + w / 2, py + 103, w - 70);
  });
  for (let i = 0; i < 4; i++) {
    const w = W / 4; box(i * w, 2 * ROW, w, i % 2 ? '#f4f4f4' : '#d1121f'); x.fillStyle = i % 2 ? '#d1121f' : '#fff';
    x.font = 'italic 900 104px "Arial Black", Arial, sans-serif'; x.fillText('TOR!', i * w + w / 2, 2 * ROW + 68, w - 60);
    const [text, bg, ink] = BANNERS[i]; box(i * w, 3 * ROW, w, bg); x.fillStyle = ink;
    x.font = '900 60px Impact, "Arial Black", Arial, sans-serif'; x.fillText(text, i * w + w / 2, 3 * ROW + 68, w - 60);
  }
  return glx.image(c, { srgb: true, mips: true, wrap: true, aniso: 8 });
}

/** adColor(m, v, lod): m = Meter entlang der Bande, v = 0 unten bis 1 oben; lod < 0: Schärfe automatisch */
export const ADS_GLSL = `
uniform sampler2D uAds;
vec3 adColor(float m, float v, float lod) {
  float step7 = floor(uEye.w / 7.), run = min(1., (uEye.w - step7 * 7.) / .7);
  float s = m / 5.67, w = 3.;
  float row, u; vec2 dx, dy;
  bool goal = uMood.z < 7.;
  if (goal) { s = m / 4.25; w = 4.; }
  dx = vec2(dFdx(s) / w, dFdx(v) * .25); dy = vec2(dFdy(s) / w, dFdy(v) * .25);
  if (goal) { u = fract(s / 4. + floor(uEye.w * 4.) * .25); row = 2.; }
  else {
    s += step7 + run * run * (3. - 2. * run);
    float k = mod(floor(s), 6.);
    row = floor(k / 3.); u = (mod(k, 3.) + fract(s)) / 3.;
  }
  vec2 uv = vec2(u, (row + 1. - clamp(v, .03, .97)) * .25);
  return lod < 0. ? textureGrad(uAds, uv, dx, dy).rgb : textureLod(uAds, uv, lod).rgb;
}
`;
