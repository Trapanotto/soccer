// Kleine Figur aus rund 120 Eckpunkten für Publikum, Ordner, Fotografen und Ersatzspieler. Haltung und Farben rechnet
// der Eckpunkt-Shader aus einer Zufallszahl je Person; dieselben Formeln gelten für Figuren und Bildtafeln.
const REGION = { shirt: 0, skin: 1, dark: 2, hair: 3, scarf: 4 };
const LIMB = { body: 0, upper: 1, fore: 2, thigh: 3, shin: 4, scarf: 5 };

/** Eckpunkt: Position f32x3, Normale i8x4, [Region, Glied, Seite, 0] u8x4 = 20 Byte */
export function buildFigure() {
  const f = new Float32Array(400 * 5), i8 = new Int8Array(f.buffer), u8 = new Uint8Array(f.buffer), idx = []; let n = 0;
  const vert = (x, y, z, nx, ny, nz, region, limb, side) => {
    const o = n * 5, c = o * 4; f[o] = x; f[o + 1] = y; f[o + 2] = z;
    i8[c + 12] = nx * 127; i8[c + 13] = ny * 127; i8[c + 14] = nz * 127; u8[c + 16] = region; u8[c + 17] = limb; u8[c + 18] = side; return n++;
  };
  /** Schlauch aus Ringen [x, y, z, rx, rz], unten nach oben, oben geschlossen */
  const tube = (rings, sides, region, limb, side = 0) => {
    const start = n;
    rings.forEach(([x, y, z, rx, rz], j) => {
      const a = rings[Math.max(0, j - 1)], b = rings[Math.min(rings.length - 1, j + 1)], up = (a[3] - b[3]) / Math.max(.05, b[1] - a[1]) * .8;
      for (let i = 0; i < sides; i++) {
        const t = (i + .5) / sides * Math.PI * 2, c = Math.cos(t), s = Math.sin(t), l = 1 / Math.hypot(1, up);
        vert(x + c * rx, y, z + s * rz, c * l, Math.max(-1, Math.min(1, up * l)), s * l, region, limb, side);
      }
    });
    for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < sides; i++) {
      const p = start + j * sides + i, q = start + j * sides + (i + 1) % sides; idx.push(p, p + sides, q, q, p + sides, q + sides);
    }
    const last = rings[rings.length - 1], top = vert(last[0], last[1] + Math.min(last[3], last[4]) * .35, last[2], 0, 1, 0, region, limb, side), e = start + (rings.length - 1) * sides;
    for (let i = 0; i < sides; i++) idx.push(e + i, top, e + (i + 1) % sides);
  };
  tube([[0, .84, 0, .165, .115], [0, 1.02, 0, .155, .11], [0, 1.28, .01, .2, .125], [0, 1.42, 0, .185, .1], [0, 1.49, -.01, .085, .07]], 7, REGION.shirt, LIMB.body);
  tube([[0, 1.46, 0, .05, .05], [0, 1.555, .015, .066, .075], [0, 1.63, .012, .083, .098], [0, 1.7, .006, .08, .094], [0, 1.755, 0, .05, .06]], 7, REGION.skin, LIMB.body);
  tube([[0, 1.58, -.035, .084, .082], [0, 1.68, -.016, .1, .108], [0, 1.765, -.004, .078, .088]], 7, REGION.hair, LIMB.body);
  for (const s of [-1, 1]) {
    const k = s > 0 ? 1 : 0;
    tube([[s * .235, 1.13, 0, .043, .046], [s * .222, 1.3, 0, .055, .058], [s * .195, 1.435, 0, .058, .062]], 5, REGION.shirt, LIMB.upper, k);
    tube([[s * .24, .885, 0, .026, .032], [s * .24, .96, 0, .036, .042]], 5, REGION.skin, LIMB.fore, k);
    tube([[s * .24, .95, 0, .035, .038], [s * .237, 1.15, 0, .044, .047]], 5, REGION.shirt, LIMB.fore, k);
    tube([[s * .09, .46, 0, .06, .066], [s * .088, .9, 0, .083, .092]], 5, REGION.dark, LIMB.thigh, k);
    tube([[s * .095, .02, .03, .05, .1], [s * .093, .1, 0, .045, .055], [s * .09, .47, 0, .058, .064]], 5, REGION.dark, LIMB.shin, k);
  }
  // Schal zwischen den Händen; außerhalb der Haltung "Schal hoch" fällt er zu einem Punkt zusammen
  const base = n; for (let i = 0; i <= 4; i++) for (let j = 0; j < 2; j++) vert((i / 4 - .5) * .86, j * .17, 0, 0, 0, 1, REGION.scarf, LIMB.scarf, 0);
  for (let i = 0; i < 4; i++) { const a = base + i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  return { data: f.subarray(0, n * 5), index: new Uint16Array(idx), verts: n };
}

/** gemeinsame Formeln: Farben und Verhalten einer Person aus ihrer Zufallszahl */
export const PEOPLE_GLSL = `
/** r: 0 Heim, 1 Gast; share: Anteil in Vereinsfarben */
void outfit(float s, float away, float share, out vec3 shirt, out vec3 skin, out vec3 dark, out vec3 hair) {
  float a = hash11(s * 917.3), b = hash11(s * 331.7 + 4.), c = hash11(s * 713.9 + 9.);
  vec3 one = mix(vec3(.62, .008, .02), uFans1.rgb, away), two = mix(vec3(.72, .72, .69), uFans2.rgb, away);
  if (a < share) shirt = b < .55 ? one : b < .85 ? two : one * .35;
  else {
    float k = floor(b * 7.);
    shirt = k < 1. ? vec3(.022, .026, .036) : k < 2. ? vec3(.1, .12, .15) : k < 3. ? vec3(.045, .065, .04) : k < 4. ? vec3(.26, .27, .29)
          : k < 5. ? vec3(.02, .04, .1) : k < 6. ? vec3(.14, .05, .035) : vec3(.4, .37, .3);
  }
  shirt *= .75 + .5 * c;
  float t = c * c; skin = mix(vec3(.62, .36, .25), vec3(.11, .05, .028), smoothstep(.45, 1., t));
  dark = b < .5 ? vec3(.018, .022, .034) : a < .6 ? vec3(.03, .05, .1) : vec3(.07, .062, .05);
  float h = fract(a * 7.3 + c);
  hair = h < .45 ? vec3(.014, .01, .008) : h < .65 ? vec3(.05, .026, .013) : h < .78 ? vec3(.24, .15, .06) : h < .86 ? vec3(.24, .24, .25) : one * .8;
}
/** Haltung: x = Nummer (0 steht, 1 klatscht, 2 Arme hoch, 3 Schal, 4 sitzt, 5 Faust), y = Ausprägung 0..1 */
vec2 behave(float s, float mood) {
  float a = hash11(s * 517.1), b = hash11(s * 283.3 + 2.), rate = .5 + a * .9, clock = uEye.w * rate + b * 37.;
  float beat = hash11(floor(clock) + floor(s * 977.)), f = fract(clock);
  float amp = smoothstep(0., .22, f) * smoothstep(1., .78, f);
  if (beat < mood * 1.05) { float k = floor(fract(beat * 17.3 + a) * 4.); return vec2(k < 1. ? 1. : k < 2.6 ? 2. : k < 3. ? 3. : 5., amp); }
  if (b > .95) return vec2(3., amp);
  return a > .35 && mood < .4 ? vec2(4., 1.) : vec2(0., 1.);
}
/** Hüpfen: ganze Blöcke im selben Takt, jeder ein wenig versetzt */
float jumping(float s, float mood, float place) {
  float a = hash11(s * 151.7), go = smoothstep(.45, .8, mood) * step(a, .25 + mood * .6);
  return abs(sin(uEye.w * 6.6 + place * .05 + a * 1.2)) * .24 * go;
}
`;

/** Glieder bewegen. arms = Hebung links/rechts, bend = Ellenbogen, spread = nach außen, sit, scarf 0..1 */
export const POSE_GLSL = `
layout(location = 0) in vec3 aPos; layout(location = 1) in vec4 aNrm; layout(location = 2) in vec4 aInfo;
vec2 turn(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(v.x * c + v.y * s, v.y * c - v.x * s); }
void posed(out vec3 p, out vec3 n, vec2 arms, float bend, float spread, float sit, float scarf) {
  p = aPos; n = aNrm.xyz; int limb = int(aInfo.y + .5); float s = aInfo.z * 2. - 1.;
  if (limb == 1 || limb == 2) {
    float raise = aInfo.z > .5 ? arms.y : arms.x; vec3 sh = vec3(s * .195, 1.42, 0.), v = p - sh;
    if (limb == 2) { v.y += .28; v.yz = turn(v.yz, bend); n.yz = turn(n.yz, bend); v.y -= .28; }
    v.yz = turn(v.yz, raise); n.yz = turn(n.yz, raise);
    float o = -s * spread * cos(raise); v.xy = turn(v.xy, o); n.xy = turn(n.xy, o); p = sh + v;
  } else if (limb == 3) { vec3 hip = vec3(p.x, .9, 0.); p -= hip; p.yz = turn(p.yz, 1.5 * sit); n.yz = turn(n.yz, 1.5 * sit); p += hip; }
  else if (limb == 4) p.yz += vec2(.41, .43) * sit;
  else if (limb == 5) p = scarf > .3 ? vec3(p.x, 1.93 + p.y * scarf - .1 * sin((p.x + .5) * PI), .2) : vec3(0., 1.2, 0.);
  p.y -= .45 * sit;
}
void posture(float k, float amp, float beat, out vec2 arms, out float bend, out float spread, out float sit, out float scarf) {
  arms = vec2(.08); bend = .25; spread = .1; sit = 0.; scarf = 0.;
  if (k == 1.) { arms = mix(arms, vec2(.95), amp); bend = mix(bend, 1., amp); spread = mix(spread, -.16 - .16 * beat, amp); }
  else if (k == 2.) { arms = mix(arms, vec2(2.75 + .25 * beat), amp); bend = mix(bend, .15 + .3 * beat, amp); spread = .3; }
  else if (k == 3.) { arms = mix(arms, vec2(2.7), amp); bend = .1; spread = .38; scarf = smoothstep(.5, 1., amp); }
  else if (k == 4.) { arms = vec2(.55); bend = .75; sit = 1.; }
  else if (k == 5.) { arms = mix(arms, vec2(.3, 2.6 + .4 * beat), amp); bend = mix(bend, .5, amp); }
}
`;
