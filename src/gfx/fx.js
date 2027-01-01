// Blut, Schlamm, Wasser, Funken: 1. gezeichnete Kleckse  2. Wunden auf den Figuren  3. Teilchen und Flecken auf dem Rasen
//
// fx.burst(pos, dir, n, speed)        Blutspritzer            fx.paint(av, region, size, drops, at)  Wunde auf Haut oder Trikot
// fx.pool(x, z, r)                    Lache, die wächst       fx.scuff(x, z, yaw, len)               aufgerissener Rasen
// fx.dirt(pos, dir, n, speed, mud)    Wasser, Erde, Halme     fx.mud(av, region, k)                  Gras- und Erdflecken auf der Figur
// fx.spray(pos, dir, n, color, life)  feiner Nebel; bei glühenden Farben Funken und Rauch
// fx.scale Blutmenge (0 aus, 1 normal, 1.7 viel), fx.litres Zähler, fx.clear() vor jedem Spiel
import { rnd, rand, clamp } from '../core/math.js';
import { soak, clearGround } from '../core/ground.js';
import { STATE, UNIT } from './gl.js';

/** Ort auf dem Rasen nach Bildkoordinaten. Die Tiefe rückt etwas zur Kamera, sonst verdecken die Halme alles, was flach liegt. */
export const GROUND_GLSL = `
vec4 groundClip(vec3 p) {
  vec4 c = uViewProj * vec4(p, 1.); vec3 e = uEye.xyz - p;
  vec4 n = uViewProj * vec4(p + e * min(.5, mix(.03, .075, uLens.w) / max(length(e), .1)), 1.);
  c.z = n.z / n.w * c.w; return c;
}
`;

// ---------- 1. Kleckse: weiche Höhenfelder, Rand bei .5 ----------
const CELL = 128, SHEET_W = CELL * 4, SHEET_H = CELL * 2;  // Felder 0..3 Spritzer, 4..5 Lachen, 6..7 Schleifspuren
/** Tropfen einrechnen: innen bis 1, am Rand .5, außen auslaufend; lang gezogen in Richtung angle */
function drop(d, ox, oy, x, y, r, angle = 0, long = 1, rough = .2) {
  const reach = r * long * 1.9 + 1, c = Math.cos(angle), s = Math.sin(angle), p1 = rnd(6.28), p2 = rnd(6.28);
  for (let j = Math.max(0, y - reach | 0); j <= Math.min(CELL - 1, y + reach); j++) for (let i = Math.max(0,
    x - reach | 0); i <= Math.min(CELL - 1, x + reach); i++) {
    const ux = i + .5 - x, uy = j + .5 - y, a = (ux * c + uy * s) / long, b = uy * c - ux * s, t = Math.atan2(b, a);
    const e = Math.sqrt(a * a + b * b) / (r * (1 + rough * (.5 * Math.sin(t * 3 + p1) + .35 * Math.sin(t * 5 + p2) + .25 * Math.sin(t * 9 + p1 * 2))));
    const v = e < 1 ? 1 - e * e * .5 : Math.max(0, 1 - e * .5), q = (oy + j) * SHEET_W + ox + i, h = v * 255; if (h > d[q]) d[q] = h;
  }
}
function drawSheet() {
  const d = new Uint8Array(SHEET_W * SHEET_H), m = CELL / 2;
  for (let c = 0; c < 6; c++) {
    const ox = c % 4 * CELL, oy = (c / 4 | 0) * CELL;
    if (c < 4) {
      drop(d, ox, oy, m, m, CELL * .17, 0, 1, .45);
      for (let i = 0; i < 34; i++) {
        const a = rnd(6.283), e = .16 + rand() ** 1.7 * .28, r = CELL * rnd(.007, .034) * (1.3 - e * 2);
        drop(d, ox, oy, m + Math.cos(a) * e * CELL, m + Math.sin(a) * e * CELL, Math.max(.8, r), a, rnd(1, 2.6));
      }
    } else {
      for (let i = 0; i < 9; i++) { const a = rnd(6.283), e = CELL * rnd(.05, .2);
        drop(d, ox, oy, m + Math.cos(a) * e, m + Math.sin(a) * e * .8, CELL * rnd(.1, .2)); }
      for (let i = 0; i < 22; i++) { const a = rnd(6.283), e = CELL * rnd(.3, .44);
        drop(d, ox, oy, m + Math.cos(a) * e, m + Math.sin(a) * e, CELL * rnd(.008, .022)); }
    }
  }
  for (let c = 6; c < 8; c++) for (let i = 0; i < 150; i++) {
    const y = clamp(m + (rand() + rand() + rand() - 1.5) * CELL * .24 | 0, 2, CELL - 3), x = rnd(CELL * .8), l = rnd(8, 50), v = rnd(90, 250);
    for (let k = 0; k < l && x + k < CELL - 3; k++) {
      const px = x + k | 0, e = Math.min(1, px / 18, (CELL - px) / 18), h = v * e * Math.sin((k + 1) / l * 3.1);
      for (let w = -2; w <= 2; w++) { const q = (CELL + y + w) * SHEET_W + (c - 4) * CELL + px; d[q] = Math.max(d[q], h * (1 - Math.abs(w) * .28)); }
    }
  }
  return d;
}
let sheet = null;
const splats = () => sheet ||= drawSheet();

// ---------- 2. Wunden ----------
const MARK = 256, QUEUE = 160, RUNS = 48, UPLOADS = 3, NEAR = 34;
/** Je Figur zwei Karten (Körper, Gesicht) mit zwei Kanälen: Blut und Grasflecken. Sie liegen am Aussehen (av.marks) und überstehen Kontextverlust. */
export class Wounds {
  constructor(ctx, meshes, figures) {
    this.ctx = ctx; this.meshes = meshes; this.figures = figures; const { glx } = ctx, { gl } = glx;
    this.tex = gl.createTexture(); glx.editTexture(this.tex, gl.TEXTURE_2D_ARRAY);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RG8, MARK, MARK, figures * 2);
    glx.params(gl.TEXTURE_2D_ARRAY, {}); this.avs = new Array(figures).fill(null);
    this.dirty = new Int16Array(figures * 8); this.waiting = new Uint8Array(figures * 2); this.turn = 0; this.clean = null;
    this.queue = Array.from({ length: QUEUE }, () => ({ on: false, t: 0, av: null, region: '', size: 0, at: null, x: 0, y: 0, z: 0 })); this.q = 0;
    this.runs = Array.from({ length: RUNS }, () => ({ on: false, av: null, face: 0, x: 0, y: 0, dy: 1, w: 1, left: 0, v: 0, wait: 0 })); this.run = 0;
    this.best = new Float32Array(NEAR); this.pick = new Int32Array(NEAR); this.tick = 0;
  }
  reset() { this.avs.fill(null); this.waiting.fill(0); for (const q of this.queue) q.on = false; for (const r of this.runs) r.on = false; }
  /** Figur Nummer i bekommt ihre zwei Ebenen */
  enroll(av, i) {
    this.avs[i] = av; av.slot = i; const m = av.marks ||= [null, null];
    for (let f = 0; f < 2; f++) if (m[f]) this.touch(av, f, 0, 0, MARK - 1, MARK - 1);
  }
  layer(i, face) { const av = this.avs[i]; return av && av.marks[face] && av.marks[face].shown ? i * 2 + face : -1; }
  map(av, face) { const m = av.marks ||= [null, null]; if (!m[face]) { m[face] = { data: new Uint8Array(MARK * MARK * 2), shown: false };
      this.touch(av, face, 0, 0, MARK - 1, MARK - 1); } return m[face].data; }
  touch(av, face, x0, y0, x1, y1) {
    if (x1 < x0 || y1 < y0 || av.slot === undefined || this.avs[av.slot] !== av) return; const l = av.slot * 2 + face, o = l * 4, d = this.dirty;
    if (!this.waiting[l]) { this.waiting[l] = 1; d[o] = x0; d[o + 1] = y0; d[o + 2] = x1; d[o + 3] = y1; return; }
    d[o] = Math.min(d[o], x0); d[o + 1] = Math.min(d[o + 1], y0); d[o + 2] = Math.max(d[o + 2], x1); d[o + 3] = Math.max(d[o + 3], y1);
  }

  /** Bildpunkt (x, y in this) auf einer Region, möglichst nah am Treffer */
  spot(av, region, at) {
    const face = region === 'face', list = this.meshes[(face ? 'head' : 'body') + (face ? av.head : av.body)].uv?.[region]; if (!list) return false;
    let i;
    if (at) {
      const { best, pick } = this; best.fill(1e9); let worst = 1e9;
      for (let k = 0; k < list.length; k += 5) {
        const dx = list[k + 2] - at.x, dy = list[k + 3] - at.y, dz = list[k + 4] - at.z, d = dx * dx + dy * dy + dz * dz; if (d >= worst) continue;
        let j = NEAR - 1; while (j > 0 && best[j - 1] > d) { best[j] = best[j - 1]; pick[j] = pick[j - 1]; j--; } best[j] = d; pick[j] = k;
        worst = best[NEAR - 1];
      }
      i = pick[rand() * Math.min(NEAR, list.length / 5) | 0];
    } else i = (rand() * list.length / 5 | 0) * 5;
    this.x = clamp(list[i], 0, 1) * MARK; this.y = clamp(list[i + 1], 0, 1) * MARK; return true;
  }
  /** size in Bildpunkten einer 1024er Textur (Maß der ersten Version) */
  paint(av, region, size, drops, at) {
    const n = Math.max(1, Math.round(drops));
    for (let k = 0; k < n; k++) {
      const q = this.queue[this.q]; this.q = (this.q + 1) % QUEUE; q.on = true; q.t = k ? k * .07 + rnd(.03) : 0; q.av = av;
      q.region = region; q.size = size * (k ? .75 + .1 * k : .7);
      q.at = !!at; if (at) { q.x = at[0]; q.y = at[1]; q.z = at[2]; }
    }
  }
  stamp({ av, region, size, at }, spot) {
    if (!this.spot(av, region, at ? spot : null)) return;
    const face = region === 'face' ? 1 : 0, s = size * rnd(.6, 1.3) * .84 / 4, X = this.x, Y = this.y;
    this.splat(av, face, X, Y, Math.max(7, s), rand() * 4 | 0);
    if (!face && rand() > .5) return;
    // auf der Textur zeigt „unten“ nach v = 0, nur der Rücken steht kopf
    const down = !face && X > MARK * .32 && X < MARK * .68 && Y > MARK * .55 ? 1 : -1;
    for (let i = 0; i < 3; i++) {
      const r = this.runs[this.run]; this.run = (this.run + 1) % RUNS;
      r.on = true; r.av = av; r.face = face; r.x = X + rnd(-s, s) * .2; r.y = Y; r.dy = down; r.w = rnd(.8, 1.5); r.left = s * rnd(.25, .85);
      r.v = rnd(3, 11); r.wait = rnd(.3);
    }
  }
  splat(av, face, X, Y, s, cell) {
    const d = this.map(av, face), S = splats(), h = s / 2, a = rnd(6.28), c = Math.cos(a) * CELL / s, n = Math.sin(a) * CELL / s,
      ox = cell % 4 * CELL, oy = (cell / 4 | 0) * CELL, R = h * 1.2;
    const x0 = Math.max(0, X - R | 0), x1 = Math.min(MARK - 1, X + R | 0), y0 = Math.max(0, Y - R | 0), y1 = Math.min(MARK - 1, Y + R | 0);
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
      const px = i + .5 - X, py = j + .5 - Y, u = (px * c - py * n + CELL / 2) | 0, v = (px * n + py * c + CELL / 2) | 0;
      if (u < 0 || v < 0 || u >= CELL || v >= CELL) continue;
      const k = S[(oy + v) * SHEET_W + ox + u]; if (!k) continue; const q = (j * MARK + i) * 2, old = d[q];
      d[q] = Math.min(255, k > old ? k + old * .3 : old + k * .3);
    }
    if (x1 >= x0 && y1 >= y0) this.touch(av, face, x0, y0, x1, y1);
  }
  mud(av, region, n) {
    const d = this.map(av, 0);
    for (let k = 0; k < n * 9; k++) {
      if (!this.spot(av, region, null)) return;
      const w = rnd(1.5, 6), h = rnd(1, 3), X = this.x, Y = this.y, v = rnd(40, 130), x0 = Math.max(0, X - w | 0), x1 = Math.min(MARK - 1,
        X + w | 0), y0 = Math.max(0, Y - h | 0), y1 = Math.min(MARK - 1, Y + h | 0);
      for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) { const e = ((i + .5 - X) / w) ** 2 + ((j + .5 - Y) / h) ** 2,
        q = (j * MARK + i) * 2 + 1; if (e < 1) d[q] = Math.min(255, d[q] + v * (1 - e)); }
      this.touch(av, 0, x0, y0, x1, y1);
    }
  }
  flow(r, dt) {
    if ((r.wait -= dt) > 0) return; const step = Math.min(r.left, r.v * dt); r.left -= step; r.v *= Math.exp(-.8 * dt);
    if (r.left <= .05 || r.v < .5) r.on = false;
    const y = r.y + r.dy * step, d = this.map(r.av, r.face), w = r.w + .9, end = r.on ? 0 : .5, x0 = Math.max(0, r.x - w - 1 | 0),
      x1 = Math.min(MARK - 1, r.x + w + 1 | 0), y0 = Math.max(0, Math.min(r.y, y) - w | 0), y1 = Math.min(MARK - 1, Math.max(r.y, y) + w | 0);
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
      const py = j + .5, t = py < Math.min(r.y, y) ? Math.min(r.y, y) - py : py > Math.max(r.y, y) ? py - Math.max(r.y, y) : 0,
        e = Math.hypot(i + .5 - r.x, t) / (w + end), v = 225 * (1 - e * .62), q = (j * MARK + i) * 2; if (e < 1.5 && v > d[q]) d[q] = v;
    }
    r.y = y; this.touch(r.av, r.face, x0, y0, x1, y1);
  }
  update(dt) {
    let most = 3;                                        // höchstens drei neue Kleckse je Bild
    for (let i = 0; i < QUEUE; i++) { const q = this.queue[i]; if (!q.on || (q.t -= dt) > 0 || !most) continue; q.on = false; most--;
      this.stamp(q, q); }
    if ((this.tick += dt) > .05) { for (let i = 0; i < RUNS; i++) if (this.runs[i].on) this.flow(this.runs[i], this.tick); this.tick = 0; }
    this.send();
  }
  send() {
    const { glx } = this.ctx, { gl } = glx, n = this.waiting.length; let left = UPLOADS;
    for (let k = 0; k < n && left; k++) {
      const l = (this.turn + k) % n; if (!this.waiting[l]) continue; const av = this.avs[l >> 1], m = av && av.marks[l & 1];
      this.waiting[l] = 0; if (!m) continue;
      const o = l * 4, d = this.dirty, x = d[o], y = d[o + 1]; glx.editTexture(this.tex, gl.TEXTURE_2D_ARRAY);
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, MARK); gl.pixelStorei(gl.UNPACK_IMAGE_HEIGHT, MARK); gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, x);
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y);
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, x, y, l, d[o + 2] - x + 1, d[o + 3] - y + 1, 1, gl.RG, gl.UNSIGNED_BYTE, m.data);
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0); gl.pixelStorei(gl.UNPACK_IMAGE_HEIGHT, 0); gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0); m.shown = true; left--; this.turn = l + 1;
    }
  }
}

// ---------- 3. Teilchen und Flecken ----------
const KIND = { blood: 0, water: 1, mud: 2, grass: 3, mist: 4, spark: 5, smoke: 6 };
const CAPS = [200, 500, 1500, 3000], DECALS = [250, 500, 900, 1400], ROW = 128, DROW = 128;
const TEX = { parts: UNIT.OWN, sheet: UNIT.OWN + 1 }, SAMPLERS = { uParts: TEX.parts, uSheet: TEX.sheet };

const PART_VS = `
uniform highp sampler2D uParts;
out vec2 vUv; out vec3 vP; flat out vec4 vCol; flat out ivec2 vKind; flat out vec2 vLife; flat out vec3 vAlong;
void main() {
  int i = (gl_VertexID >> 2) * 3; vec2 c = vec2(gl_VertexID & 1, (gl_VertexID >> 1) & 1) * 2. - 1.;
  vec4 A = texelFetch(uParts, ivec2(i % ${ROW * 3}, i / ${ROW * 3}), 0), V = texelFetch(uParts, ivec2(i % ${ROW * 3} + 1, i / ${ROW * 3}), 0);
  vCol = texelFetch(uParts, ivec2(i % ${ROW * 3} + 2, i / ${ROW * 3}), 0); vKind = ivec2(int(V.w), i / 3); vLife = vec2(fract(V.w), 1.);
  vec3 E = uEye.xyz - A.xyz; float d = length(E); E /= d;
  vec3 up = vec3(uView[0].y, uView[1].y, uView[2].y), side = vec3(uView[0].x, uView[1].x, uView[2].x);
  float r = A.w, least = d * uLens.y * .8; int k = vKind.x;
  if (k < 4 || k == 5) {
    // Tropfen ziehen sich in Flugrichtung und bleiben auch aus der Ferne einen Bildpunkt groß
    float grown = max(r, least); vCol.a *= mix(1., .4 + .6 * r / grown, step(r, grown - 1e-6)); r = grown;
    vec3 v = V.xyz - E * dot(V.xyz, E); float s = length(v);
    if (s > .2) { up = v / s; side = cross(up, E); up *= 1. + min(k == 5 ? 5. : 1.4, s * .25); }
  } else { float a = A.x * 7. + A.z * 3. + vCol.a * 2.; vec3 u = up; up = u * cos(a) + side * sin(a); side = side * cos(a) - u * sin(a); }
  vUv = c; vAlong = up; vP = A.xyz + (side * c.x + up * c.y) * r; gl_Position = uViewProj * vec4(vP, 1.);
}`;
const PART_FS = `
in vec2 vUv; in vec3 vP; flat in vec4 vCol; flat in ivec2 vKind; flat in vec2 vLife; flat in vec3 vAlong; out vec4 o;
void main() {
  float r = dot(vUv, vUv), a; if (r > 1.) discard; int k = vKind.x; vec3 c, V = normalize(uEye.xyz - vP);
  vec3 light = uAmbUp.rgb + uKeyCol.rgb * .4 + uFillCol.rgb * .3;
  if (k == 5) { a = (1. - r) * (1. - r); o = finishAdd(vCol.rgb * a * vCol.a * 9.); return; }
  if (k >= 4) {
    float n = vnoise(vUv * 2.6 + float(vKind.y) * 3.7) * .6 + vnoise(vUv * 6.5 + float(vKind.y)) * .4;
    a = (1. - r) * smoothstep(.15, .75, n * (1.25 - r * .6)) * vCol.a; c = vCol.rgb * light * (k == 6 ? 1. : 1.15);
  } else {
    vec3 S = cross(normalize(vAlong), V), N = normalize(S * vUv.x + normalize(vAlong) * vUv.y + V * sqrt(max(1. - r, 0.)));
    a = vCol.a; c = shade(vP, N, V, vCol.rgb, k == 0 ? .42 : k == 1 ? .16 : .8, k == 0 ? .014 : k == 1 ? .05 : .02, 1.); if (k == 1) a *= .55;
    a *= smoothstep(1., .8, r);
  }
  o = finishPremul(fogged(c, vP), a);
}`;

const DECAL_VS = GROUND_GLSL + `
uniform highp sampler2D uParts; out vec2 vUv; out vec3 vP; flat out vec3 vK; flat out vec2 vTurn;
void main() {
  int i = (gl_VertexID >> 2) * 2; vec2 c = vec2(gl_VertexID & 1, (gl_VertexID >> 1) & 1) * 2. - 1.;
  vec4 A = texelFetch(uParts, ivec2(i % ${DROW}, i / ${DROW}), 0), B = texelFetch(uParts, ivec2(i % ${DROW} + 1, i / ${DROW}), 0);
  vec2 q = c * A.z * .5 * vec2(B.z, 1.); float s = sin(A.w), k = cos(A.w); vTurn = vec2(k, s);
  vP = vec3(A.x + q.x * k + q.y * s, .008, A.y - q.x * s + q.y * k); vK = B.xyw; vUv = (c * .5 + .5) * .984 + .008;
  gl_Position = A.z <= 0. ? vec4(2., 2., 2., 1.) : groundClip(vP);
}`;
const DECAL_FS = `
in vec2 vUv; in vec3 vP; flat in vec3 vK; flat in vec2 vTurn; out vec4 o; uniform sampler2D uSheet;
void main() {
  float cell = vK.x; vec2 uv = (vec2(mod(cell, 4.), floor(cell * .25)) + vUv) * vec2(.25, .5); float h = texture(uSheet, uv).r, a;
  if (h < .1) discard;
  vec3 V = normalize(uEye.xyz - vP), N = vec3(0., 1., 0.), c;
  float n = vnoise(vP.xz * vec2(190., 150.)) * .6 + vnoise(vP.xz * 70.) * .4, fw = fwidth(h) * .7, far = smoothstep(.02, .3, fw);
  n = mix(n, .5, far);
  if (cell > 5.5) {                                       // aufgerissener Rasen: Erde und platt gedrückte Halme
    a = smoothstep(.18, .55, h + (n - .5) * .4) * .92; c = shade(vP, N, V, mix(vec3(.085, .05, .022), vec3(.035, .03, .01), n), .9, .02, 1.);
  } else {
    bool pool = cell > 3.5; float t = .5 + (n - .5) * (pool ? .22 : .42), deep = smoothstep(.62, .92, h);
    a = smoothstep(t - .06 - fw, t + .06 + fw, h) * mix(.82, .97, deep);
    vec3 thin = vec3(.13, .003, .005), thick = pool ? vec3(.04, .0012, .002) : vec3(.075, .0018, .003);
    vec3 dry = mix(thin, thick, deep) * (uKeyCol.rgb * uKeyDir.y * shadowAt(vP, N) + uAmbUp.rgb);
#if TIER >= 1
    vec2 g = vec2(vnoise(vP.xz * 21.) - .5, vnoise(vP.xz * 21. + 9.) - .5) * (pool ? .07 : .25); N = normalize(vec3(g.x, 1., g.y));
#endif
    c = shade(vP, N, V, mix(thin, thick, deep), pool ? mix(.4, .13, deep) : .36, .035, 1.) * vec3(1., .82, .82);
    c = mix(c, dry, max(far, smoothstep(6., 16., distance(uEye.xyz, vP))));   // von weitem zählt die Farbe, nicht der Glanz
  }
  o = finishPremul(fogged(c, vP), a * vK.y);
}`;

const toLinear = v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;

export class Fx {
  constructor(ctx) {
    this.ctx = ctx; this.scale = 1; this.litres = 0; const { glx } = ctx, { gl } = glx, N = CAPS[3], M = DECALS[3];
    // Teilchen: x y z Größe | vx vy vz Dämpfung | r g b Deckkraft
    this.p = new Float32Array(N * 12); this.kind = new Uint8Array(N); this.age = new Float32Array(N); this.life = new Float32Array(N);
    this.live = new Uint8Array(N); this.i = 0; this.alive = 0;
    this.out = new Float32Array(Math.ceil(N / ROW) * ROW * 12);   // volle Zeilen, so wird hochgeladen
    this.partTex = glx.texture({ w: ROW * 3, h: Math.ceil(N / ROW), internal: gl.RGBA32F, filter: false });
    this.d = new Float32Array(Math.ceil(M * 2 / DROW) * DROW * 4);
    this.decalTex = glx.texture({ w: DROW, h: Math.ceil(M * 2 / DROW), internal: gl.RGBA32F, filter: false });
    this.next = 0; this.used = 0; this.row0 = 1e9; this.row1 = -1;
    this.pools = Array.from({ length: 24 }, () => ({ on: false, i: 0, x: 0, z: 0, s: 0, to: 0, soaked: 0 })); this.pl = 0;
    this.sheetTex = glx.texture({ w: SHEET_W, h: SHEET_H, internal: gl.R8, format: gl.RED, type: gl.UNSIGNED_BYTE, data: splats(), mips: true, aniso: 4 });
    this.quads = glx.vao([], glx.quadIndex()); this.cap = CAPS[ctx.tier]; this.decals = DECALS[ctx.tier];
  }
  load(tier) {
    const { glx } = this.ctx, o = { tier, light: true, samplers: SAMPLERS };
    return { part: glx.program('particles', PART_VS, PART_FS, o), decal: glx.program('decals', DECAL_VS, DECAL_FS, o) };
  }
  prepare(tier) { this.load(tier); }
  warm(tier) { const P = this.load(tier), S = this.ctx.gl.UNSIGNED_SHORT; return [[P.part, STATE.premul, this.quads, S], [P.decal, STATE.premul, this.quads, S]]; }
  setTier(tier) { this.prog = this.load(tier); this.cap = CAPS[tier]; this.decals = DECALS[tier];
    for (let i = this.cap; i < CAPS[3]; i++) this.live[i] = 0; this.i %= this.cap; this.next %= this.decals; }

  clear() {
    this.live.fill(0); this.alive = 0; this.d.fill(0); this.next = this.used = 0; this.row0 = 0; this.row1 = this.d.length / 4 / DROW - 1;
    for (const p of this.pools) p.on = false; clearGround();
  }

  // ---- Teilchen ----
  add(kind, x, y, z, vx, vy, vz, r, life, cr, cg, cb, ca) {
    const i = this.i, o = i * 12, p = this.p; this.i = (i + 1) % this.cap; this.live[i] = 1; this.kind[i] = kind; this.age[i] = 0;
    this.life[i] = life;
    p[o] = x; p[o + 1] = y; p[o + 2] = z; p[o + 3] = r; p[o + 4] = vx; p[o + 5] = vy; p[o + 6] = vz; p[o + 7] = r; p[o + 8] = cr;
    p[o + 9] = cg; p[o + 10] = cb; p[o + 11] = ca;
  }
  burst(pos, dir, n, speed = 4) {
    if (n > 8) this.mist(pos, dir, (5 + n * .12) * Math.min(1.4, this.scale), .13, .003, .005, .5);
    n = Math.round(n * 1.7 * this.scale); this.litres += n * .0009; n = Math.min(n, this.cap >> 1);
    for (let k = 0; k < n; k++) {
      const f = rand() ** 1.4 * speed;
      this.add(KIND.blood, pos.x + rnd(-.05, .05), pos.y + rnd(-.05, .05), pos.z + rnd(-.05, .05), dir.x * f + rnd(-1.3, 1.3),
        dir.y * f + rnd(-.2, 2.4), dir.z * f + rnd(-1.3, 1.3), .003 + rand() ** 3 * .013, 4, .2, .004, .006, 1);
    }
  }
  /** Wasser, Erde und auf trockenem Rasen ein paar Halme */
  dirt(pos, dir, n, speed = 2.5, mud = .5) {
    n = Math.min(Math.ceil(n), this.cap >> 2);
    for (let k = 0; k < n; k++) {
      const f = rand() ** 1.3 * speed, earth = rand() < mud, blade = earth && rand() < .45, x = pos.x + rnd(-.12, .12), y = Math.max(.03, pos.y),
        z = pos.z + rnd(-.12, .12), vx = dir.x * f + rnd(-.9, .9), vy = rnd(.5, 1) * f * .9 + .3, vz = dir.z * f + rnd(-.9, .9), r = .003 + rand() ** 3 * .011;
      if (blade) this.add(KIND.grass, x, y, z, vx, vy, vz, r * .8 + .002, 3, .05, .11, .022, 1);
      else if (earth) this.add(KIND.mud, x, y, z, vx, vy, vz, r, 3, .042, .02, .008, 1);
      else this.add(KIND.water, x, y, z, vx, vy, vz, r, 3, .3, .34, .4, .8);
    }
    if (n > 5) { const k = Math.min(12, n * .3); if (mud > .6) this.mist(pos, dir, k, .1, .07, .037, .3);
      else this.mist(pos, dir, k, .5, .56, .62, .28); }
  }
  /** color als 0xrrggbb; life: Deckkraft und Dauer (Maß der ersten Version) */
  spray(pos, dir, n, color = 0x5a0408, life = .5) {
    const r = toLinear((color >> 16 & 255) / 255), g = toLinear((color >> 8 & 255) / 255), b = toLinear((color & 255) / 255);
    if (r < .7 || g > .5) { this.mist(pos, dir, color === 0x5a0408 ? n * Math.min(1.4, this.scale) : Math.max(1, n), r, g, b, life); return; }
    for (let k = 0; k < Math.max(1, n); k++) {
      this.add(KIND.spark, pos.x, pos.y, pos.z, dir.x + rnd(-1.1, 1.1), dir.y + rnd(.2, 1.9), dir.z + rnd(-1.1, 1.1), rnd(.004, .009), rnd(.25, .6), 1, .25, .06, 1);
      if (rand() < .5) this.add(KIND.smoke, pos.x + rnd(-.03, .03), pos.y + .05, pos.z + rnd(-.03, .03), rnd(-.15, .15) + .25, rnd(.5, .9),
        rnd(-.15, .15), rnd(.1, .18), rnd(1.6, 2.8), .42, .2, .17, .3 * life);
    }
  }
  mist(pos, dir, n, r, g, b, a) {
    n = Math.round(n); for (let k = 0; k < n; k++) { const f = rnd(.6, 3.6);
      this.add(KIND.mist, pos.x + rnd(-.05, .05), pos.y + rnd(-.04, .06), pos.z + rnd(-.05, .05), dir.x * f + rnd(-.6, .6), dir.y * f + rnd(0,
        .9), dir.z * f + rnd(-.6, .6), rnd(.07, .22), rnd(.22, .45), r, g, b, a); }
  }

  // ---- Flecken ----
  decal(x, z, s, cell, rot, alpha, stretch = 1) { const i = this.next; this.next = (i + 1) % this.decals;
    this.used = Math.max(this.used, i + 1); for (const p of this.pools) if (p.i === i) p.on = false;
    this.set(i, x, z, s, cell, rot, alpha, stretch); if (cell < 6 && s > .12) soak(x, z, s * .24); return i; }
  set(i, x, z, s, cell, rot, alpha, stretch) {
    const d = this.d, o = i * 8, row = i * 2 / DROW | 0; d[o] = x; d[o + 1] = z; d[o + 2] = s; d[o + 3] = rot; d[o + 4] = cell;
    d[o + 5] = alpha; d[o + 6] = stretch; this.row0 = Math.min(this.row0, row); this.row1 = Math.max(this.row1, row);
  }
  scuff(x, z, yaw, len) { this.decal(x, z, .5, 6 + (rand() * 2 | 0), yaw - Math.PI / 2, .85, len / .5); }
  pool(x, z, size) {
    if (!this.scale) return; const i = this.decal(x, z, .05, 4 + (rand() * 2 | 0), rnd(6.28), .97), p = this.pools[this.pl];
    this.pl = (this.pl + 1) % this.pools.length;
    p.on = true; p.i = i; p.x = x; p.z = z; p.s = .05; p.to = size * this.scale; p.soaked = .2;
  }
  paint(av, region, size, drops = 1, at) { if (this.scale) this.ctx.wounds?.paint(av, region, size * Math.min(1.5, this.scale), drops, at); }
  mud(av, region, k = 3) { this.ctx.wounds?.mud(av, region, k); }

  // ---- je Bild ----
  update(frame) {
    const dt = frame.dt || 0; if (dt > 0) { this.fly(dt); this.grow(dt); }
    const { glx } = this.ctx, { gl } = glx;
    if (this.alive) { glx.editTexture(this.partTex);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, ROW * 3, Math.ceil(this.alive / ROW), gl.RGBA, gl.FLOAT, this.out); }
    if (this.row1 < this.row0) return; glx.editTexture(this.decalTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, this.row0, DROW, this.row1 - this.row0 + 1, gl.RGBA, gl.FLOAT, this.d, this.row0 * DROW * 4);
    this.row0 = 1e9; this.row1 = -1;
  }
  fly(dt) {
    const { p, out, kind, age, life, live } = this, drag = Math.exp(-1.1 * dt), thick = Math.exp(-5 * dt), slow = Math.exp(-.9 * dt); let n = 0;
    for (let i = 0; i < this.cap; i++) {
      if (!live[i]) continue; const o = i * 12, k = kind[i], t = age[i] += dt, u = t / life[i]; if (u >= 1) { live[i] = 0; continue; }
      let r = p[o + 7], a = p[o + 11];
      if (k < 4) { p[o + 5] -= (k === 3 ? 6 : 9.81) * dt; p[o + 4] *= drag; p[o + 6] *= drag; if (k === 3) p[o + 5] *= Math.exp(-2 * dt);
        } else if (k === 4) { p[o + 4] *= thick; p[o + 5] = p[o + 5] * thick - 2.4 * dt; p[o + 6] *= thick; r *= .6 + u * 1.5; a *= (1 - u) ** 1.4; }
      else if (k === 5) { p[o + 5] -= 4 * dt; a *= 1 - u; } else { p[o + 5] *= slow; r *= .5 + u * 3.5; a *= Math.min(1, u * 6) * (1 - u); }
      p[o] += p[o + 4] * dt; p[o + 1] += p[o + 5] * dt; p[o + 2] += p[o + 6] * dt;
      if (k < 4 && p[o + 1] < .015) { live[i] = 0;
        if (!k && (r > .006 || rand() < .14)) this.decal(p[o], p[o + 2], r * rnd(12, 28), rand() * 4 | 0, rnd(6.28), .95); continue; }
      const q = n++ * 12; out[q] = p[o]; out[q + 1] = p[o + 1]; out[q + 2] = p[o + 2]; out[q + 3] = r; out[q + 4] = p[o + 4];
      out[q + 5] = p[o + 5]; out[q + 6] = p[o + 6]; out[q + 7] = k + Math.min(.99, u);
      out[q + 8] = p[o + 8]; out[q + 9] = p[o + 9]; out[q + 10] = p[o + 10]; out[q + 11] = a;
    }
    this.alive = n;
  }
  grow(dt) {
    for (const g of this.pools) {
      if (!g.on) continue; g.s += (g.to - g.s) * Math.min(1, dt * .35); const o = g.i * 8, d = this.d;
      this.set(g.i, g.x, g.z, g.s, d[o + 4], d[o + 3], d[o + 5], 1);
      if (g.s > g.soaked) { g.soaked = g.s + .06; soak(g.x, g.z, g.s * .33); } if (g.to - g.s < .01) g.on = false;
    }
  }
  drawTransparent() {
    const { glx } = this.ctx, { decal, part } = this.prog; if (!this.used && !this.alive) return;
    glx.apply(STATE.premul); glx.bindVao(this.quads);
    if (this.used && decal.use()) { glx.bindTexture(TEX.parts, this.decalTex); glx.bindTexture(TEX.sheet, this.sheetTex);
      glx.drawQuads(0, this.used); }
    if (this.alive && part.use()) { glx.bindTexture(TEX.parts, this.partTex); glx.drawQuads(0, this.alive); }
  }
}
