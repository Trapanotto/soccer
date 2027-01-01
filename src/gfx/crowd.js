// Publikum: gut 33 000 Plätze in gut 200 Abschnitten. Aus der Ferne je vier Leute auf einer Bildtafel, deren Bilder beim Start aus der
// kleinen 3D-Figur entstehen; auf starken Geräten in Kameranähe die Figur selbst. Alle Bewegung rechnet der Eckpunkt-Shader.
import { ARENA, BLOCKS, STRAIGHT, blockLength, blockPoint } from './arena.js';
import { buildFigure, PEOPLE_GLSL, POSE_GLSL } from './figure.js';
import { DUGOUT } from './stadium.js';
import { F } from '../core/math.js';
import { STATE, UNIT } from './gl.js';

const COLS = 8, POSES = 6, HIGH = 2.3;                  // Bildtafel: Spielarten, Haltungen, Höhe in Metern
const SEAT = .56, BAND = 6;                              // Sitzabstand; Reihen je Abschnitt

const BAKE_VS = POSE_GLSL + `
uniform vec4 uCell; uniform vec3 uView3;                 // uCell: Lage in der Tafel; uView3: Haltung, Drehung, Takt
out vec3 vN; flat out int vRegion; out float vY;
void main() {
  vec2 arms; float bend, spread, sit, scarf; posture(uView3.x, 1., uView3.z, arms, bend, spread, sit, scarf);
  vec3 p, n; posed(p, n, arms, bend, spread, sit, scarf);
  if (uView3.x != 3.) { p.xz = turn(p.xz, uView3.y); n.xz = turn(n.xz, uView3.y); }
  vN = n; vRegion = int(aInfo.x + .5); vY = p.y;
  gl_Position = vec4(uCell.xy + vec2(p.x / ${SEAT} * uCell.z, (p.y / ${HIGH.toFixed(1)} - .5) * uCell.w), -p.z * .5, 1.);
}`;
const SHADE_GLSL = 'float bodyLight(vec3 n, float y) { return (.34 + .5 * max(dot(n, normalize(vec3(.35, .75, .6))), 0.) + .3 * max(n.y, 0.)) * (.45 + .55 * smoothstep(.2, 1.25, y)); }\n';
const BAKE_FS = SHADE_GLSL + `
in vec3 vN; flat in int vRegion; in float vY; out vec4 o;
void main() {
  float l = bodyLight(normalize(vN), vY);
  o = vec4(vRegion == 0 ? l : vRegion == 4 ? l * 1.15 : 0., vRegion == 1 ? l : 0., vRegion == 2 || vRegion == 3 ? l : 0., 1.);
}`;

const GROUP_VS = PEOPLE_GLSL + `
layout(location = 4) in vec4 aSpot; layout(location = 5) in vec4 aDir; layout(location = 6) in float aWide;
out vec2 vUv; flat out vec4 vPose, vHop, vInfo; flat out vec3 vMeta; out vec3 vP;
uniform sampler2D uPeople;
void main() {
  vec2 c = vec2(gl_VertexID & 1, (gl_VertexID >> 1) & 1);
  float away = aDir.w < 0. ? 1. : 0., mood = mix(uMood.x, uMood.y, away);
  float top = .82;                                        // ohne erhobene Arme reicht eine niedrigere Tafel
  vec4 who = fract(aSpot.w + vec4(0., .2137, .4274, .6411)), hop;
  for (int i = 0; i < 4; i++) {
    vec2 b = behave(who[i], mood); vPose[i] = b.y > .35 ? b.x : 0.;
    if (b.x == 1. && fract(uEye.w * 2.6 + who[i] * 9.) > .5) vPose[i] = 5.;
    hop[i] = jumping(who[i], mood, aSpot.x + aSpot.z);
    if (vPose[i] == 2. || vPose[i] == 3. || vPose[i] == 5. || hop[i] > .02) top = 1.;
  }
  c.y *= top; vHop = hop / ${HIGH.toFixed(1)}; vInfo = vec4(aSpot.w, away, abs(aDir.w), aDir.z);
  vec2 along = vec2(aDir.y, -aDir.x);
  vec3 p = aSpot.xyz; p.xz += along * (c.x - .5) * aWide + along * sin(uEye.w * .8 + aSpot.w * 60.) * .03 * c.y; p.y += c.y * ${HIGH.toFixed(1)};
  float d = distance(p, uEye.xyz);
  vMeta = vec3(max(0., log2(d * uLens.y * float(textureSize(uPeople, 0).y) / ${(HIGH * POSES).toFixed(2)}) - .5), d, 0.);
  vUv = vec2(c.x * 4., c.y); vP = p;
  gl_Position = d < 13. && uEye.y > 6. ? vec4(2., 2., 2., 1.) : uViewProj * vec4(p, 1.);
}`;
const GROUP_FS = PEOPLE_GLSL + `
in vec2 vUv; flat in vec4 vPose, vHop, vInfo; flat in vec3 vMeta; in vec3 vP; out vec4 o;
uniform sampler2D uPeople;
void main() {
  int i = clamp(int(vUv.x), 0, 3); float s = fract(vInfo.x + float(i) * .2137), y = vUv.y - vHop[i];
  float kind = floor(hash11(s * 631.) * ${COLS}.);
  if (y < 0. || hash11(s * 443.) < .05) discard;
  vec4 t = textureLod(uPeople, (vec2(kind, vPose[i]) + vec2(fract(vUv.x), y)) / vec2(${COLS}., ${POSES}.), min(vMeta.x, 3.));
#ifdef HDR_OUT
  float a = sat((t.a - .4) / max(fwidth(t.a), .08) + .5); if (a < .05) discard;
#else
  float a = 1.; if (t.a < .42) discard;
#endif
  vec3 shirt, skin, dark, hair; outfit(s, vInfo.y, vInfo.z, shirt, skin, dark, hair);
  vec3 c = (shirt * t.r + skin * t.g + (y > .55 ? hair : dark) * t.b) / max(t.a, .3) * vInfo.w * CROWD_LIGHT;
#if TIER >= 1
  float flash = step(.9992 - .0022 * mix(uMood.x, uMood.y, vInfo.y), hash11(floor(uEye.w * 9. + s * 9.) + s * 4177.));
  vec2 q = (vec2(fract(vUv.x), y) - vec2(.55, .62)) * vec2(5., 18.); c += flash * exp(-dot(q, q)) * 5.;
#endif
  c = mix(vec3(luma(c)), c, .78); o = finish(fogged(c, vP), a);
}`;

const FIG_VS = PEOPLE_GLSL + POSE_GLSL + SHADE_GLSL + `
layout(location = 4) in vec4 aSpot; layout(location = 5) in vec4 aDir; layout(location = 6) in float aKind;
out vec3 vCol; out vec3 vP; out vec3 vBody; flat out vec4 vWear; flat out vec3 vTrim;
void main() {
  float s = aSpot.w, away = aDir.w < 0. ? 1. : 0., mood = mix(uMood.x, uMood.y, away); int region = int(aInfo.x + .5), kind = int(aKind + .5);
  float d = distance(aSpot.xyz, uEye.xyz);
  if (kind == 0 && (hash11(s * 443.) < .05 || d < 13. && uEye.y > 6.)) { gl_Position = vec4(2., 2., 2., 1.); return; }
  vec2 b = behave(s, kind == 0 ? mood : kind == 3 ? uMood.y * .7 : kind == 2 ? uMood.x * .7 : 0.); float beat = .5 + .5 * sin(uEye.w * (11. + 5. * hash11(s * 77.)) + s * 50.);
  if (kind == 1 || kind == 5) b = vec2(0., 1.); if ((kind == 2 || kind == 3) && b.x != 2.) b = vec2(4., 1.);
  vec2 arms; float bend, spread, sit, scarf; posture(b.x, b.y, beat, arms, bend, spread, sit, scarf);
  if (kind == 1) { arms = vec2(.12); bend = 1.9; spread = -.25; }
  if (kind == 4) { arms = vec2(1.25, 1.3); bend = 1.1; spread = -.1; sit = .8; }
  vec3 p, n; posed(p, n, arms, bend, spread, sit, scarf); if (kind == 2 || kind == 3) p.y += sit * .06;
  float light = bodyLight(n, p.y), size = .93 + .13 * hash11(s * 39.);
  vec3 shirt, skin, dark, hair; outfit(s, away, abs(aDir.w), shirt, skin, dark, hair);
  if (kind == 1) { shirt = aInfo.y > .5 ? vec3(.02) : abs(p.y - 1.12) < .06 ? vec3(.75) : vec3(.55, .85, .02); dark = vec3(.015); }
  if (kind == 2) { shirt = vec3(.5, .01, .025); dark = vec3(.012); } if (kind == 3) { shirt = uFans2.rgb * .9 + .01; dark = vec3(.012); }
  if (kind == 4) { shirt = aInfo.y > .5 ? vec3(.03) : vec3(.02, .14, .5); } if (kind == 5) { shirt = vec3(.75, .3, .02); dark = vec3(.02); }
  vec3 c = region == 0 ? shirt : region == 1 ? skin : region == 2 ? dark : region == 3 ? hair : fract(aPos.x * 4.65) > .5 ? mix(vec3(.62, .008, .02), uFans1.rgb, away) : mix(vec3(.72, .72, .69), uFans2.rgb, away);
  float look = (hash11(s * 19.) - .5) * .7 + sin(uEye.w * .3 + s * 60.) * .15;
  p.xz = turn(p.xz, look); p *= size; p.x += sin(uEye.w * (.7 + s) + s * 60.) * .03 * p.y; p.y += jumping(s, kind == 0 ? mood : 0., aSpot.x + aSpot.z);
  vec2 f = aDir.xy, r = vec2(f.y, -f.x); vec3 w = aSpot.xyz + vec3(r.x * p.x + f.x * p.z, p.y, r.y * p.x + f.y * p.z);
  // Einzelheiten malt der Fragment-Shader: Bereich, Musterwahl, Schalfarbe
  vBody = aPos; vWear = vec4(float(region) + (aInfo.y > .5 ? 10. : 0.), hash11(s * 61.), hash11(s * 83.), float(kind));
  vTrim = mix(mix(vec3(.62, .008, .02), uFans1.rgb, away), mix(vec3(.72, .72, .69), uFans2.rgb, away), step(.6, hash11(s * 29.))) * light * aDir.z * CROWD_LIGHT;
  vCol = c * light * aDir.z * CROWD_LIGHT; vP = w; gl_Position = uViewProj * vec4(w, 1.);
}`;
const FIG_FS = `
in vec3 vCol; in vec3 vP; in vec3 vBody; flat in vec4 vWear; flat in vec3 vTrim; out vec4 o;
void main() {
  vec3 c = vCol, b = vBody; float r = vWear.x, ax = abs(b.x);
  if (r < .5) {
    if (vWear.w > .5) c *= b.z > 0. && ax < .01 ? .5 : 1.;                                                             // Ordner und Ersatzleute
    else if (vWear.y < .45 && b.y > 1.38) c = vTrim * (fract(b.x * 9. + b.z * 9.) > .5 ? 1. : .55);          // Schal um den Hals
    else if (vWear.z < .16) c *= fract(b.y * 7.) > .5 ? 1. : .35;                                                     // Ringel
    else if (vWear.z < .34 && b.z > 0.) c *= 1. - .6 * step(ax, .012);                                                // Reißverschluss
    else if (vWear.z < .5 && b.z > 0.) c = mix(c, vTrim, step(max(abs(b.x), abs(b.y - 1.22) * 2.2), .085));            // Aufdruck
  } else if (r > .5 && r < 1.5 && b.z > .04) {
    float eye = step(length(vec2(ax - .032, (b.y - 1.655) * 1.4)), .014), mouth = step(max(ax * .4, abs(b.y - 1.585)), .009);
    float brow = step(max(abs(ax - .034) * .45, abs(b.y - 1.683)), .0075); c *= 1. - .75 * max(eye, max(mouth * .7, brow * .8));
  }
  c = mix(vec3(luma(c)), c, .78); o = finish(fogged(c, vP), 1.);          // blasser als die Spieler, damit die sich abheben
}`;

const CLOTH_VS = `
layout(location = 0) in vec3 aGrid; layout(location = 4) in vec4 aSpot; layout(location = 5) in vec4 aFlag; layout(location = 6) in vec4 aDress;
out vec2 vUv; out vec3 vP; flat out vec3 vStyle; out float vFold; flat out float vPole;
void main() {
  float w = aFlag.x, h = aFlag.y, L = aFlag.z, s = aSpot.w, t = uEye.w, big = step(2., L);
  float away = aDress.x, mood = mix(uMood.x, uMood.y, away), wind = big > .5 ? .5 + mood : .75 + .5 * uWx.x;
  float swing = sin(t * (1.3 + s * .7) * (.7 + .5 * mood) + s * 40.) * big, a = swing * (.35 + .5 * min(mood, 1.));
  vec3 axis = vec3(sin(a), cos(a), 0.), along = vec3(cos(a), -sin(a), 0.) * (big > .5 ? -cos(t * (1.3 + s * .7) * (.7 + .5 * mood) + s * 40.) * .75 : 1.);
  if (big > .5) along = normalize(along + vec3(0., -.35, .55));
  float x = aGrid.x, wave = sin(x * 6.5 - t * (big > .5 ? 7. : 10.) + s * 30. + aGrid.y * 1.2) * x;
  vec3 p;
  if (aGrid.z > .5) p = axis * L * aGrid.y + vec3((aGrid.x - .5) * (big > .5 ? .05 : .03), 0., 0.);
  else { p = axis * (L - h * (1. - aGrid.y)) + along * w * x * .95; p.z += wave * .13 * wind * w; p.y -= x * x * h * .14 * (1.4 - wind); }
  vec2 f = aDress.zw, r = vec2(f.y, -f.x);
  p = aSpot.xyz + vec3(r.x * p.x + f.x * p.z, p.y, r.y * p.x + f.y * p.z);
  vUv = aGrid.xy; vP = p; vStyle = vec3(aDress.y, away, big); vFold = cos(x * 6.5 - t * (big > .5 ? 7. : 10.) + s * 30.) * x * wind; vPole = aGrid.z;
  gl_Position = big > .5 && distance(p, uEye.xyz) < 13. ? vec4(2., 2., 2., 1.) : uViewProj * vec4(p, 1.);
}`;
const CLOTH_FS = `
in vec2 vUv; in vec3 vP; flat in vec3 vStyle; in float vFold; flat in float vPole; out vec4 o;
void main() {
  vec3 one = mix(vec3(.6, .008, .02), uFans1.rgb, vStyle.y), two = mix(vec3(.72, .72, .69), uFans2.rgb, vStyle.y), c; float k = vStyle.x;
  vec2 q = vUv - .5;
  if (k < 1.) c = mix(one, two, step(.5, vUv.y));
  else if (k < 2.) c = mix(one, two, step(.5, fract(vUv.y * 2.5)));
  else if (k < 3.) c = mix(one, two, step(.5, fract(floor(vUv.x * 5.) * .5 + floor(vUv.y * 3.) * .5 + .25)));
  else if (k < 4.) c = mix(one, two, step(min(abs(q.x + .1), abs(q.y) * .7), .07));
  else if (k < 5.) {
    // gekreuzte Knochen auf Schwarz
    vec2 p = vec2(abs(q.x) * 1.5, q.y); float b = min(abs(q.x * 1.5 - q.y), abs(q.x * 1.5 + q.y)) * .7, e = length(p - vec2(.3, .3 * sign(q.y))) ;
    c = mix(vec3(.012), vec3(.75), max(step(b, .045) * step(length(p), .42), step(e, .085)));
  } else c = vec3(.72, .02, .03);
  float light = vStyle.z > .5 ? (.5 + .25 * vFold) * CROWD_LIGHT : 1.1 + .35 * vFold;
  if (vPole > .5) c = vec3(.35);
  o = finish(fogged(c * light, vP), 1.);
}`;

const LIGHT = { CROWD_LIGHT: '(uWx.z * 1.15)' };

export class Crowd {
  constructor(ctx) {
    this.ctx = ctx; const { glx } = ctx, { gl } = glx, fig = buildFigure();
    this.figure = { buf: glx.buffer(fig.data), idx: glx.indexBuffer(fig.index), count: fig.index.length };
    this.quads = glx.vao([]); this.sectors = []; this.people = 0;
    this.seats(); this.atlas = null; this.bakeProg = glx.program('people-bake', BAKE_VS, BAKE_FS, {}); this.makeCrew(); this.makeFlags();
    this.figVao = null; this.gl = gl;
  }
  figAttribs() {
    const { gl } = this.ctx.glx, { buf } = this.figure;
    return [{ buf, loc: 0, size: 3, stride: 20 }, { buf, loc: 1, size: 4, type: gl.BYTE, norm: true, stride: 20, offset: 12 },
      { buf, loc: 2, size: 4, type: gl.UNSIGNED_BYTE, stride: 20, offset: 16 }];
  }

  /** Plätze verteilen: Abschnitt für Abschnitt, damit sichtbare Bereiche zusammenhängen */
  seats() {
    const data = new Float32Array(12000 * 6), i8 = new Int8Array(data.buffer), p = [0, 0, 0, 0]; let n = 0;
    for (const ring of [ARENA.low, ARENA.up]) for (let from = 0; from < ring.rows; from += BAND) for (const b of BLOCKS) for (let part = 0; part < (b.corner ? 2 : 1); part++) {
      const start = n, to = Math.min(ring.rows, from + BAND);
      for (let r = from; r < to; r++) {
        const d = ring.d + r * ring.dd + (r ? .45 : .75), y = ring.h + r * ring.dh - .02, len = blockLength(b, d), room = len - 2 * ARENA.aisle, g = Math.max(1, Math.round(room / (4 * SEAT))), w = room / g;
        for (let i = 0; i < g; i++) {
          if (b.corner && (i < g / 2) === !!part) continue;       // Ecken in zwei Hälften
          blockPoint(b, (ARENA.aisle + (i + .5) * w) / len, d, p); const [x, z, nx, nz] = p;
          if (ring === ARENA.low && z < 0 && Math.abs(x) < 3.9 && y < ARENA.tunnelH + 1.4) continue;
          const o = n * 6, c = o * 4, away = x > 8, curve = Math.abs(x) > STRAIGHT.x - 2;
          data[o] = x; data[o + 1] = y; data[o + 2] = z; data[o + 3] = Math.random();
          i8[c + 16] = nx * 127; i8[c + 17] = nz * 127; i8[c + 18] = 127 * (1 - .5 * r / ring.rows);
          i8[c + 19] = 127 * (curve ? .88 : away ? .5 : .58) * (away ? -1 : 1); data[o + 5] = w; n++;
        }
      }
      const mid = (from + to) / 2, span = to - from; blockPoint(b, b.corner ? .25 + part * .5 : .5, ring.d + mid * ring.dd, p);
      this.sectors.push({
        start, count: n - start, x: p[0], y: ring.h + mid * ring.dh + 1, z: p[1],
        r: Math.hypot(blockLength(b, ring.d + to * ring.dd) / (b.corner ? 2 : 1), span * ring.dd, span * ring.dh + 2.4) / 2,
      });
    }
    this.groups = data.subarray(0, n * 6); this.groupCount = n; this.people = n * 4;
    // jede Tafel vierfach ablegen und als ein großes Netz zeichnen: deutlich schneller als tausende winzige Instanzen
    const { glx } = this.ctx, { gl } = glx, bits = new Uint32Array(data.buffer), quads = new Uint32Array(n * 24), stride = 24;
    for (let i = 0; i < n * 4; i++) for (let k = 0, from = (i >> 2) * 6; k < 6; k++) quads[i * 6 + k] = bits[from + k];
    const buf = glx.buffer(quads);
    this.groupVao = glx.vao([{ buf, loc: 4, size: 4, stride }, { buf, loc: 5, size: 4, type: gl.BYTE, norm: true, stride, offset: 16 }, { buf, loc: 6, size: 1, stride, offset: 20 }], glx.quadIndex());
  }
  /** Einzelplätze für die 3D-Figuren, dieselben Leute wie auf den Tafeln (nur ab Stufe 2) */
  makeSingles() {
    const n = this.groupCount, src = this.groups, s8 = new Int8Array(src.buffer), out = new Float32Array(n * 20), o8 = new Int8Array(out.buffer);
    for (let g = 0; g < n; g++) {
      const a = g * 6, nx = s8[a * 4 + 16] / 127, nz = s8[a * 4 + 17] / 127, w = src[a + 5];
      for (let i = 0; i < 4; i++) {
        const o = (g * 4 + i) * 5, k = ((i + .5) / 4 - .5) * w;
        out[o] = src[a] + nz * k; out[o + 1] = src[a + 1]; out[o + 2] = src[a + 2] - nx * k; out[o + 3] = (src[a + 3] + i * .2137) % 1;
        for (let j = 0; j < 4; j++) o8[o * 4 + 16 + j] = s8[a * 4 + 16 + j];
      }
    }
    const { glx } = this.ctx, { gl } = glx, buf = this.singleBuf = glx.buffer(out);
    this.figVao = glx.vao([...this.figAttribs(), { buf, loc: 4, size: 4, stride: 20, div: 1 }, { buf, loc: 5, size: 4, type: gl.BYTE, norm: true, stride: 20, offset: 16, div: 1 }], this.figure.idx);
  }

  makeAtlas() {
    const { glx } = this.ctx, { gl } = glx, cw = this.ctx.tier >= 2 ? 64 : 32, ch = cw * 4, W = cw * COLS, H = ch * POSES;
    const p = this.bakeProg;
    this.atlas = glx.texture({ w: W, h: H, internal: gl.RGBA8, mips: true, aniso: 1 });
    const t = glx.target({ w: W, h: H, internal: gl.RGBA8, samples: Math.min(4, glx.caps.maxSamples) });
    glx.bindTarget(t); gl.clearColor(0, 0, 0, 0); glx.apply(STATE.double); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); p.use();
    const vao = glx.vao(this.figAttribs(), this.figure.idx); glx.bindVao(vao);
    for (let r = 0; r < POSES; r++) for (let c = 0; c < COLS; c++) {
      gl.uniform4f(p.u.uCell, (c + .5) / COLS * 2 - 1, (r + .5) / POSES * 2 - 1, 2 / COLS, 2 / POSES * .98);
      gl.uniform3f(p.u.uView3, r, (c - 3.5) * .17, c % 2);
      gl.enable(gl.SCISSOR_TEST); gl.scissor(c * cw, r * ch, cw, ch);
      gl.drawElements(gl.TRIANGLES, this.figure.count, gl.UNSIGNED_SHORT, 0);
    }
    gl.disable(gl.SCISSOR_TEST);
    glx.resolve(t); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, t.fbo);
    glx.editTexture(this.atlas); gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, W, H); gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); glx.bindVao(null); gl.deleteVertexArray(vao); glx.dispose(t);
  }

  /** Ordner, Ersatzbänke, Fotografen, Balljungen: [x, z, Blickrichtung, Art] */
  makeCrew() {
    const Z = F.bz + 1.5, X = F.bx + 1.5, list = [], add = (x, z, yaw, kind) => list.push([x, z, yaw, kind]);
    for (const x of [-43, -34, -25, 25, 34, 43]) add(x, -Z, Math.PI, 1);
    for (const s of [-1, 1]) {
      for (const z of [-22, 21]) add(s * X, z, s * Math.PI / 2, 1);
      for (const z of [-12, -9.4, 8.2, 10.6, 13]) add(s * X, z, -s * Math.PI / 2 + z * .02, 4);
      for (let i = 0; i < DUGOUT.seats; i++) if (i !== 5) add(s * DUGOUT.x - 3.85 + i * DUGOUT.pitch, DUGOUT.z - .3, 0, s < 0 ? 2 : 3);
      add(s * 30, -F.bz + .75, 0, 5); add(s * (F.bx - .7), 19, -s * Math.PI / 2, 5);
    }
    const d = new Float32Array(list.length * 6), i8 = new Int8Array(d.buffer);
    list.forEach(([x, z, yaw, kind], i) => {
      const o = i * 6; d[o] = x; d[o + 2] = z; d[o + 3] = (i * .377 + .11) % 1; d[o + 5] = kind;
      i8[o * 4 + 16] = Math.sin(yaw) * 127; i8[o * 4 + 17] = Math.cos(yaw) * 127; i8[o * 4 + 18] = 127; i8[o * 4 + 19] = 60 * (kind === 3 ? -1 : 1);
    });
    const { glx } = this.ctx, { gl } = glx, buf = glx.buffer(d); this.crewCount = list.length;
    this.crewVao = glx.vao([...this.figAttribs(), { buf, loc: 4, size: 4, stride: 24, div: 1 }, { buf, loc: 5, size: 4, type: gl.BYTE, norm: true, stride: 24, offset: 16, div: 1 }, { buf, loc: 6, size: 1, stride: 24, offset: 20, div: 1 }], this.figure.idx);
  }

  makeFlags() {
    const grid = [], idx = [], N = 8, K = 4, list = [], p = [0, 0, 0, 0];
    for (let j = 0; j <= K; j++) for (let i = 0; i <= N; i++) grid.push(i / N, j / K, 0);
    for (let j = 0; j < K; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i; idx.push(a, a + 1, a + N + 1, a + 1, a + N + 2, a + N + 1); }
    const q = grid.length / 3; grid.push(0, 0, 1, 1, 0, 1, 0, 1, 1, 1, 1, 1); idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
    for (const x of [-F.hx, F.hx]) for (const z of [-F.hz, F.hz]) list.push([x, 0, z, list.length * .23, .44, .32, 1.52, 0, 0, 5, 0, 1]);
    const { low } = ARENA;
    BLOCKS.forEach((b, i) => {
      const curve = b.corner || b.axis === 'x', away = blockPoint(b, .5, 0, p)[0] > 8, n = curve ? 5 : i % 7 < 3 ? 2 : 1;
      if (!curve && b.sign > 0 && Math.abs(b.a) < 30) return;
      for (let k = 0; k < n; k++) {
        const row = 2 + (k * 5 + i * 3) % 13; blockPoint(b, (k + .5) / n, low.d + row * low.dd + .5, p);
        list.push([p[0], low.h + row * low.dh + 1.1, p[1], (i * .37 + k * .61) % 1, 1.9 + k % 2 * .6, 1.25 + k % 2 * .4, 3.1, 0, away ? 1 : 0, (i + k * 2) % (away ? 4 : 5), p[2], p[3]]);
      }
    });
    const { glx } = this.ctx, buf = glx.buffer(new Float32Array(list.flat())), g = glx.buffer(new Float32Array(grid));
    this.flagCount = list.length; this.flagIndex = idx.length;
    this.flagVao = glx.vao([{ buf: g, loc: 0, size: 3 }, { buf, loc: 4, size: 4, stride: 48, div: 1 }, { buf, loc: 5, size: 4, stride: 48, offset: 16, div: 1 }, { buf, loc: 6, size: 4, stride: 48, offset: 32, div: 1 }], glx.indexBuffer(new Uint16Array(idx)));
  }

  update(frame) {
    // im unscharfen Hintergrund einer Nahaufnahme genügen Tafeln
    this.reach = frame.dof && frame.dof.amount > .3 ? Math.min(this.near, 34) : this.near;
    if (!this.atlas && this.bakeProg.ready) this.makeAtlas();
  }

  load(tier) {
    const { glx } = this.ctx, spec = { tier, light: true, defines: LIGHT, samplers: { uPeople: UNIT.OWN } };
    return [glx.program('crowd-groups', GROUP_VS, GROUP_FS, spec), glx.program('crowd-figures', FIG_VS, FIG_FS, spec), glx.program('cloth', CLOTH_VS, CLOTH_FS, spec)];
  }
  prepare(tier) { this.load(tier); }
  warm(tier) {
    const [group, fig, cloth] = this.load(tier), S = this.ctx.gl.UNSIGNED_SHORT; if (tier >= 2 && !this.figVao) this.makeSingles();
    const list = [[group, STATE.cutout, this.groupVao, S], [fig, STATE.double, this.crewVao, S], [cloth, STATE.double, this.flagVao, S]];
    if (tier >= 2) list.push([fig, STATE.double, this.figVao, S]); return list;
  }
  setTier(tier) {
    [this.groupProg, this.figProg, this.clothProg] = this.load(tier);
    this.near = this.reach = tier >= 3 ? 88 : tier === 2 ? 34 : 0;
    if (this.near && !this.figVao) this.makeSingles();
  }

  /** zeichnet alle sichtbaren Abschnitte einer Darstellung, benachbarte in einem Aufruf */
  sweepSectors(view, figures) {
    let from = -1, to = -1; const S = this.sectors, P = view.planes, { x, y, z } = view.eye;
    for (let i = 0; i <= S.length; i++) {
      let on = false;
      if (i < S.length) {
        const s = S[i], dx = s.x - x, dy = s.y - y, dz = s.z - z, r = this.reach + s.r * .5;   // Quadrate statt Math.hypot: das legt jedes Mal Müll an
        on = dx * dx + dy * dy + dz * dz < r * r === figures;
        for (let k = 0; on && k < 20; k += 4) if (P[k] * s.x + P[k + 1] * s.y + P[k + 2] * s.z + P[k + 3] < -s.r) on = false;
      }
      if (on) { if (from < 0) from = S[i].start; to = S[i].start + S[i].count; } else if (from >= 0) { this.drawRange(from, to - from, figures); from = -1; }
    }
  }
  drawRange(first, count, figures) {
    const { glx } = this.ctx, { gl } = glx;
    if (figures) {
      const o = first * 4 * 20; gl.bindBuffer(gl.ARRAY_BUFFER, this.singleBuf);
      gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 20, o); gl.vertexAttribPointer(5, 4, gl.BYTE, true, 20, o + 16);
      glx.drawInstanced(this.figure.count, gl.UNSIGNED_SHORT, 0, count * 4);
    } else glx.drawQuads(first, count);
  }
  drawOpaque(view) {
    const { glx } = this.ctx, { gl } = glx;
    if (this.figProg.use()) {
      glx.apply(STATE.double); glx.bindVao(this.crewVao); glx.drawInstanced(this.figure.count, gl.UNSIGNED_SHORT, 0, this.crewCount);
      if (this.near) { glx.bindVao(this.figVao); gl.vertexAttrib1f(6, 0); this.sweepSectors(view, true); }
    }
    if (this.clothProg.use()) { glx.apply(STATE.double); glx.bindVao(this.flagVao); glx.drawInstanced(this.flagIndex, gl.UNSIGNED_SHORT, 0, this.flagCount); }
    if (this.atlas && this.groupProg.use()) { glx.apply(STATE.cutout); glx.bindTexture(UNIT.OWN, this.atlas); glx.bindVao(this.groupVao); this.sweepSectors(view, false); }
  }
}
