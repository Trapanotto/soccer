// Bauwerk: Ränge mit Treppen, Wandelgang, Dach mit Fachwerk und Flutlicht, Spielertunnel, Trainerbänke, Banden, Tore, Anzeigetafeln.
// Ein Puffer, ein Programm; die Materialnummer je Eckpunkt entscheidet über das Muster.
import { F } from '../core/math.js';
import { MeshBuilder } from './mesh.js';
import { ARENA, BLOCKS, BANKS, STRAIGHT, blockLength, blockPoint } from './arena.js';
import { ADS_GLSL } from './ads.js';
import { STATE, UNIT } from './gl.js';

const M = { PLAIN: 0, TREAD: 1, RISER: 2, GALLERY: 3, ROOF: 4, SOFFIT: 5, LAMP: 6, LED: 7, RIBBON: 8, SCREEN: 9, BANNER: 10, STEEL: 11, CONC: 12, GLASS: 13 };

const VS = `
layout(location = 0) in vec3 aPos; layout(location = 1) in vec4 aNrm; layout(location = 2) in vec4 aMat; layout(location = 3) in vec2 aUv;
out vec3 vP; out vec3 vN; out vec2 vUv; out vec3 vTint; flat out int vMat;
void main() {
  vP = aPos; vN = aNrm.xyz; vUv = aUv; vTint = aMat.gba / 255.; vMat = int(aMat.r + .5);
  gl_Position = uViewProj * vec4(aPos, 1.);
}`;

const FS = ADS_GLSL + `
in vec3 vP; in vec3 vN; in vec2 vUv; in vec3 vTint; flat in int vMat;
uniform sampler2D uScreen;
out vec4 o;
float band(float x, float period, float w) {
  float f = abs(fract(x / period - .5) - .5) * period, a = fwidth(x) * .75 + 1e-4;
  return (1. - smoothstep(w - a, w + a, f)) * min(1., w / a);
}
/** Abstand zur nächsten Treppe */
float aisle(vec3 p) {
  float ax = abs(p.x) - ${STRAIGHT.x.toFixed(2)}, az = abs(p.z) - ${STRAIGHT.z.toFixed(2)};
  float px = ${(2 * STRAIGHT.x / STRAIGHT.nx).toFixed(4)}, pz = ${(2 * STRAIGHT.z / STRAIGHT.nz).toFixed(4)};
  if (ax < 0.) return abs(mod(ax + px * .5, px) - px * .5);
  if (az < 0.) return abs(mod(az + pz * .5, pz) - pz * .5);
  return min(ax, az);
}
void main() {
  vec3 N = normalize(vN), V = normalize(uEye.xyz - vP), c;
  float dim = uWx.z;
  if (vMat <= ${M.RISER}) {
    if (vMat == ${M.PLAIN}) c = shade(vP, N, V, vTint, .38, .045, 1.);
    else {
      // Ränge: rote Sitzschalen in Reihen, helle Treppen mit gelben Kanten
      float a = aisle(vP), w = fwidth(a) + .01, stair = 1. - smoothstep(${ARENA.aisle} - w, ${ARENA.aisle} + w, a);
      vec3 floorCol = vec3(.045, .047, .052);
      if (vMat == ${M.RISER}) {
        float seat = 1. - band(vUv.x, .56, .045);
        floorCol = mix(floorCol, vec3(.2, .012, .02), seat * smoothstep(.1, .3, vUv.y));
      } else floorCol *= .55 + .45 * vUv.y;
      vec3 step = vec3(.13, .132, .14) * (vMat == ${M.RISER} ? .7 : 1.);
      step = mix(step, vec3(.42, .33, .02), vMat == ${M.TREAD} ? smoothstep(.2, .1, vUv.y) : 0.);
      c = mix(floorCol, step, stair) * vTint.r * (.5 + .7 * max(N.y, .35)) * dim * 1.5;
    }
  } else if (vMat == ${M.LED} || vMat == ${M.RIBBON}) {
    c = adColor(vUv.x, vUv.y, -1.);
    // Leuchtpunkte der Bande, sobald die Kamera nah genug ist
    vec2 q = vec2(vUv.x, vUv.y * .95) / .02, f = abs(fract(q) - .5);
    float fine = 1. - smoothstep(.15, .5, fwidth(q.x) + fwidth(q.y));
    c *= mix(1., smoothstep(.62, .2, length(f)) * 1.75, fine);
    c *= vMat == ${M.LED} ? 1.25 : .8;
    c += .03;
  } else if (vMat == ${M.GALLERY}) {
    // verglaster Wandelgang: warm beleuchtete Felder zwischen Betonstützen, einzelne Schatten von Leuten
    float bay = floor(vUv.x / 4.6), r = hash11(bay + vTint.r * 40.);
    float col = band(vUv.x, 4.6, .3), mul = band(vUv.x + .3, 1.15, .035);
    float win = smoothstep(.12, .16, vUv.y) * (1. - smoothstep(.78, .82, vUv.y)) * (1. - col) * (1. - mul) * step(.16, r);
    float who = floor(vUv.x * 1.9), man = smoothstep(.46, .5, hash11(who + 3.)) * step(vUv.y, .42 + .1 * hash11(who));
    float lamp = exp(-pow((vUv.y - .7) * 7., 2.));
    vec3 warm = mix(vec3(1., .68, .36), vec3(.75, .9, 1.), step(.78, r));
    c = vec3(.055, .06, .07) * dim * (1. - .4 * col) + win * warm * (.16 + .6 * lamp) * (.5 + .6 * r) * (1. - .75 * man);
  } else if (vMat == ${M.LAMP}) c = vTint * uFlood.w;
  else if (vMat == ${M.SOFFIT}) {
    // Dachuntersicht: Trapezblech, Pfetten, Streulicht des Flutlichts an der Vorderkante, kleine Strahler
    float rib = .86 + .14 * sin(vUv.x * 12.57) * (1. - smoothstep(.12, .4, fwidth(vUv.x)));
    c = vec3(.2, .215, .235) * rib * (1. - .5 * band(vUv.y, 2.6, .11)) * (1. - .4 * band(vUv.x, 7.2, .09));
    c *= (exp(-vUv.y * .13) * .5 + .05) * vec3(.9, .97, 1.08);
    vec2 q = vec2(mod(vUv.x, 7.2) - 3.6, mod(vUv.y - 1.3, 6.5) - 3.25);
    float d2 = dot(q, q), row = step(5., vUv.y);
    c += row * (exp(-d2 * 18.) * 2.4 + exp(-d2 * .5) * .04) * vec3(1., .86, .62);
  } else if (vMat == ${M.SCREEN}) {
    c = texture(uScreen, vec2(vUv.x, 1. - vUv.y)).rgb * 1.5;
  } else if (vMat == ${M.BANNER}) {
    float fold = .82 + .18 * sin(vUv.x * 60. + sin(vUv.x * 17.) * 3.) * (1. - smoothstep(.02, .08, fwidth(vUv.x)));
    c = texture(uAds, vec2((vTint.r * 255. + vUv.x) * .25, (3.97 - .94 * vUv.y) * .25)).rgb * fold * (.35 + .75 * dim);
  } else if (vMat == ${M.STEEL}) c = vTint * (.35 + .4 * abs(N.y) + .5 * max(dot(N, V), 0.)) * (.18 + .5 * dim);
  else if (vMat == ${M.GLASS}) {
    float f = pow(1. - abs(dot(N, V)), 4.);
    vec3 r = envLight(reflect(-V, N), .1) * (.08 + .7 * f) + vec3(.02, .03, .035);
    o = finish(r, 1.); o.a = .16 + .5 * f; return;
  } else c = vTint * (.45 + .55 * abs(N.y)) * dim * .8;
  o = finish(fogged(c, vP), 1.);
}`;

const SHADOW_VS = 'layout(location = 0) in vec3 aPos; void main() { gl_Position = uViewProj * vec4(aPos, 1.); }';

/** Stützpunkte des ganzen Rings: [Block, u]; Ecken fein, Geraden grob, Tunnelkanten eigens */
const RING = [];
BLOCKS.forEach((b, i) => {
  const n = b.corner ? 8 : 1;
  for (let k = 0; k < n; k++) RING.push([b, k / n, i]);
  if (b.axis === 'z' && b.sign < 0 && b.a < 0 && b.b > 0) { const w = ARENA.tunnel / (b.b - b.a); RING.push([b, .5 - w, i], [b, .5 + w, i, true]); }
});
RING.push([BLOCKS[0], 0, 0]);
const GATE = RING.findIndex((r, i) => RING[i + 1]?.[3]);

function build() {
  const m = new MeshBuilder(52000), p = [0, 0, 0, 0], q = [0, 0, 0, 0];

  /** zieht das Profilstück (d0, h0) nach (d1, h1) einmal um den Ring */
  const sweep = (d0, h0, d1, h1, v0, v1, gate = false) => {
    let u = 0, a = -1, b = -1;
    let nd = h1 - h0, ny = d1 - d0; const l = Math.hypot(nd, ny) || 1; nd /= l; ny /= l;     // nach innen und oben
    const flip = ny < 0 || (ny === 0 && nd < 0) ? -1 : 1;
    for (let i = 0; i < RING.length; i++) {
      const [bl, t] = RING[i]; blockPoint(bl, t, d0, p); blockPoint(bl, t, d1, q);
      if (i) { const [pb, pt] = RING[i - 1]; blockPoint(pb, pt, d0, prev); u += Math.hypot(p[0] - prev[0], p[1] - prev[1]); }
      const nx = p[2] * nd * flip, nz = p[3] * nd * flip, a2 = m.vert(p[0], h0, p[1], nx, ny * flip, nz, u, v0), b2 = m.vert(q[0], h1, q[1], nx, ny * flip, nz, u, v1);
      if (i && !(gate && i - 1 === GATE)) { m.tri(a, a2, b); m.tri(b, a2, b2); }
      a = a2; b = b2;
    }
  };
  const prev = [0, 0, 0, 0];

  const tier = ({ d, h, rows, dd, dh }) => {
    for (let i = 0; i < rows; i++) {
      const di = d + i * dd, hi = h + i * dh, light = 1 - .55 * i / rows, gate = hi < ARENA.tunnelH;
      m.paint(M.TREAD, light); sweep(di, hi, di + dd, hi, 0, 1, gate);
      m.paint(M.RISER, light); sweep(di + dd, hi, di + dd, hi + dh, 0, 1, gate);
    }
  };
  const { low, up } = ARENA, back = ARENA.back, top = ARENA.top;
  m.paint(M.CONC, .1, .105, .115); sweep(low.d, 0, low.d, low.h, 0, 1, true);
  tier(low);
  const ld = low.d + low.rows * low.dd, lh = low.h + low.rows * low.dh;
  m.paint(M.GALLERY, .1); sweep(ld, lh, ld, up.h - 1.2, 0, 1);
  m.paint(M.CONC, .09); sweep(up.d, up.h - 1.6, ld, up.h - 1.2, 0, 1);
  tier(up);
  m.paint(M.RIBBON); sweep(up.d - .05, up.h - 1.5, up.d - .05, up.h - .35, 0, 1);
  m.paint(M.CONC, .2, .21, .23); sweep(up.d - .05, up.h - .35, up.d - .05, up.h + .1, 0, 1);
  m.paint(M.GALLERY, .7); sweep(back, top, back, top + 5.3, 0, 1);

  // ---- alles darunter wirft Schatten aufs Feld ----
  const casters = m.k;
  goals(m); boards(m); dugouts(m); cornerPoles(m);
  const castEnd = m.k;
  tunnel(m); banners(m, p);

  // ---- Dach: eigener Bereich, wird nur gezeichnet, wenn die Kamera hoch genug schaut ----
  const roof = m.k;
  m.paint(M.SOFFIT); sweep(5.6, top + 8.1, back + 1, top + 5.3, 0, 26);
  m.paint(M.ROOF, .05, .056, .066); sweep(5.3, top + 9.1, 5.6, top + 7.9, 0, 1); sweep(5.3, top + 9.1, back + 1, top + 6.8, 0, 1);
  m.paint(M.LAMP, .12, .13, .15); sweep(5.62, top + 7.98, 6.5, top + 7.9, 0, 1);
  trusses(m, p, q); floodlights(m); screens(m);
  const glass = m.k;
  dugoutGlass(m);
  return { m, ranges: { all: [0, roof], cast: [casters, castEnd - casters], roof: [roof, glass - roof], glass: [glass, m.k - glass] } };
}

function goals(m) {
  for (const s of [-1, 1]) {
    const X = s * (F.hx + .06), W = F.goalW + .06, H = F.goalH + .06, D = s * (F.hx + F.goalD);
    m.paint(M.PLAIN, .86, .88, .88);
    m.rod([X, 0, -W], [X, H + .05, -W], .06, 10); m.rod([X, 0, W], [X, H + .05, W], .06, 10); m.rod([X, H, -W - .06], [X, H, W + .06], .06, 10);
    m.paint(M.PLAIN, .28, .3, .32);
    for (const z of [-W, W]) { m.rod([D, 0, z], [D, 1.9, z], .028, 6); m.rod([D, 1.9, z], [X, H, z], .022, 5); m.rod([X, .03, z], [D, .03, z], .025, 5); }
    m.rod([D, .03, -W], [D, .03, W], .025, 5); m.rod([D, 1.9, -W], [D, 1.9, W], .02, 5);
  }
}

function boards(m) {
  const y0 = .05, y1 = .98, led = (ax, az, bx, bz, nx, nz, u0) => {
    const len = Math.hypot(bx - ax, bz - az), t = .14;
    m.paint(M.LED); m.quad([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], u0, 0, u0 + len, 1);
    m.paint(M.PLAIN, .02, .022, .026);
    const c = [ax - nx * t, az - nz * t], d = [bx - nx * t, bz - nz * t];
    m.quad([d[0], 0, d[1]], [c[0], 0, c[1]], [c[0], y1, c[1]], [d[0], y1, d[1]]);
    m.quad([ax, y1, az], [bx, y1, bz], [d[0], y1, d[1]], [c[0], y1, c[1]]);
    m.quad([ax, 0, az], [bx, 0, bz], [bx, y0, bz], [ax, y0, az]);
  };
  const x = F.bx, z = F.bz;
  led(-x, -z, x, -z, 0, 1, 0); led(x, -z, x, z, -1, 0, 2 * x); led(x, z, -x, z, 0, -1, 2 * x + 2 * z); led(-x, z, -x, -z, 1, 0, 4 * x + 2 * z);
}

function cornerPoles(m) { m.paint(M.PLAIN, .8, .82, .3); for (const x of [-F.hx, F.hx]) for (const z of [-F.hz, F.hz]) m.rod([x, 0, z], [x, 1.52, z], .018, 5); }

export const DUGOUT = { x: 14, z: -F.bz - 2.1, seats: 8, pitch: 1.1 };
function dugouts(m) {
  for (const s of [-1, 1]) {
    const X = s * DUGOUT.x, Z = DUGOUT.z;
    m.paint(M.PLAIN, .05, .056, .066); m.box(X, .03, Z, 9.4, .06, 1.7); m.box(X, 1, Z - .85, 9.4, 1.95, .06);
    m.paint(M.PLAIN, .3, .32, .35);
    for (const k of [-4.7, 0, 4.7]) { m.box(X + k, 2.06, Z - .1, .07, .07, 1.7, 0, .1); m.box(X + k, 1, Z - .82, .07, 2, .07); }
    m.box(X, 2.0, Z + .74, 9.5, .07, .07); for (const k of [-4.7, 4.7]) m.box(X + k, 1, Z + .72, .06, 2, .06);
    m.paint(M.PLAIN, ...(s < 0 ? [.32, .012, .025] : [.02, .05, .2]));
    for (let i = 0; i < DUGOUT.seats; i++) { const px = X - 3.85 + i * DUGOUT.pitch; m.box(px, .42, Z - .35, .56, .12, .5); m.box(px, .88, Z - .62, .56, .82, .1); }
  }
}
function dugoutGlass(m) {
  m.paint(M.GLASS);
  for (const s of [-1, 1]) {
    const X = s * DUGOUT.x, Z = DUGOUT.z, a = X - 4.7, b = X + 4.7;
    m.quad([a, 1.98, Z + .74], [b, 1.98, Z + .74], [b, 2.14, Z - .9], [a, 2.14, Z - .9]);
    for (const x of [a, b]) m.quad([x, .06, Z + .72], [x, .06, Z - .85], [x, 2.05, Z - .85], [x, 2, Z + .72]);
  }
}

function tunnel(m) {
  const z = -ARENA.hz, w = ARENA.tunnel, h = ARENA.tunnelH, deep = 9;
  m.paint(M.CONC, .16, .17, .19); m.box(-w - .17, h / 2, z - 2, .3, h, 4.3); m.box(w + .17, h / 2, z - 2, .3, h, 4.3); m.box(0, h + .22, z - 2, 2 * w + .6, .4, 4.3);
  m.paint(M.CONC, .075, .08, .095);
  m.quad([-w, 0, z - deep], [-w, 0, z], [-w, h, z], [-w, h, z - deep]); m.quad([w, 0, z], [w, 0, z - deep], [w, h, z - deep], [w, h, z]);
  m.quad([-w, 0, z - deep], [w, 0, z - deep], [w, h, z - deep], [-w, h, z - deep]); m.quad([-w, h, z], [w, h, z], [w, h, z - deep], [-w, h, z - deep]);
  m.quad([-w, .01, z], [w, .01, z], [w, .01, z - deep], [-w, .01, z - deep]);
  m.paint(M.LAMP, .3, .27, .22); for (let i = 0; i < 4; i++) m.box(0, h - .05, z - .8 - i * 2.2, 3.4, .05, .12);
  m.paint(M.CONC, .2, .014, .024); for (const k of [-1, 1]) m.box(k * (w - .02), 1.1, z - 3.4, .04, 1.5, 6);
  m.paint(M.BANNER, 1 / 255); m.quad([-w, h + .02, z + .16], [w, h + .02, z + .16], [w, h + 1.1, z + .16], [-w, h + 1.1, z + .16]);
}

function banners(m, p) {
  // Fanbanner an der Brüstung hinter den Banden und am Wandelgang
  const hang = (block, u, d, y, w, h, k) => {
    const b = BLOCKS[block]; blockPoint(b, u, d, p);
    const tx = p[3] * w / 2, tz = -p[2] * w / 2, x = p[0] + p[2] * .06, z = p[1] + p[3] * .06;
    m.paint(M.BANNER, k / 255); m.quad([x - tx, y, z - tz], [x + tx, y, z + tz], [x + tx, y + h, z + tz], [x - tx, y + h, z - tz]);
  };
  BLOCKS.forEach((b, i) => {
    if (b.corner) return;
    const far = b.axis === 'z' && b.sign < 0;
    if (far && Math.abs(b.a + b.b) < 30) { if (Math.abs(b.a + b.b) < 1) return; hang(i, b.a < 0 ? .16 : .84, 0, .5, 4.2, .85, i % 4); return; }
    hang(i, .27, 0, .5, 5.4, 1, i % 4); hang(i, .74, 0, .5, 5.4, 1, (i * 3 + 1) % 4);
    if (i % 2) hang(i, .5, ARENA.low.d + ARENA.low.rows * ARENA.low.dd - .1, ARENA.low.h + ARENA.low.rows * ARENA.low.dh + .3, 9, 1.7, (i + 2) % 4);
  });
}

function trusses(m, p, q) {
  const { top, back } = ARENA; m.paint(M.STEEL, .5, .54, .58);
  for (const b of BLOCKS) {
    const n = b.corner ? 2 : 2, K = 6;
    for (let g = 0; g < n; g++) {
      blockPoint(b, (g + .02) / n, 6.4, p); blockPoint(b, (g + .02) / n, back, q);
      const at = (k, low) => [p[0] + (q[0] - p[0]) * k, top + (low ? 6.9 - 3.4 * k : 7.9 - 2.55 * k), p[1] + (q[1] - p[1]) * k];
      m.rod(at(0, 1), at(1, 1), .14); m.rod(at(0, 0), at(1, 0), .12);
      for (let k = 0; k < K; k++) { m.rod(at(k / K, k % 2), at((k + 1) / K, (k + 1) % 2), .06, 3); if (k % 2) m.rod(at(k / K, 0), at(k / K, 1), .05, 3); }
    }
  }
  for (let i = 0; i < RING.length - 1; i++) {
    blockPoint(RING[i][0], RING[i][1], 6.2, p); blockPoint(RING[i + 1][0], RING[i + 1][1], 6.2, q);
    if (Math.hypot(p[0] - q[0], p[1] - q[1]) < .1) continue;
    m.rod([p[0], top + 7.8, p[1]], [q[0], top + 7.8, q[1]], .16); m.rod([p[0], top + 6.2, p[1]], [q[0], top + 6.2, q[1]], .12);
  }
}

function floodlights(m) {
  for (const [x, y, z, nx, nz, w] of BANKS) {
    const yaw = Math.atan2(nx, nz), rx = Math.cos(yaw), rz = -Math.sin(yaw), n = Math.round(w / 1.1);
    m.paint(M.STEEL, .12, .13, .15); m.box(x - nx * .25, y, z - nz * .25, w + .4, 1.9, .18, yaw, .55);
    for (let r = 0; r < 2; r++) for (let i = 0; i < n; i++) {
      const k = (i + .5) / n * w - w / 2, h = r ? .46 : -.46, bright = .8 + .2 * ((i * 7 + r * 3) % 5) / 4;
      m.paint(M.LAMP, bright * .95, bright * .98, bright);
      m.box(x + rx * k + nx * (.1 - h * .5), y + h, z + rz * k + nz * (.1 - h * .5), w / n - .16, .72, .1, yaw, .55);
    }
  }
}

function screens(m) {
  for (const s of [-1, 1]) {
    const x = s * (ARENA.hx + 8), y = ARENA.top + 2.6, w = 7.5, h = 3.75, lean = .6;
    m.paint(M.ROOF, .03); m.box(x + s * .4, y, 0, 15.6, 8.1, .5, -s * Math.PI / 2, .16);
    m.paint(M.SCREEN); m.quad([x + s * lean, y - h, -s * w], [x + s * lean, y - h, s * w], [x - s * lean, y + h, s * w], [x - s * lean, y + h, -s * w]);
  }
}

export class Stadium {
  constructor(ctx) {
    this.ctx = ctx; const { glx } = ctx, { m, ranges } = build();
    this.vao = m.upload(glx); this.ranges = ranges; this.verts = m.n;
    this.canvas = document.createElement('canvas'); this.canvas.width = 512; this.canvas.height = 256; this.key = '';
    this.screenTex = null; this.showScore(0, 0, '00:00', '');
  }
  programs(tier) {
    const { glx } = this.ctx;
    return [glx.program('stadium', VS, FS, { tier, light: true, samplers: { uScreen: UNIT.OWN } }), tier ? glx.program('stadium-shadow', SHADOW_VS, 'void main() {}', { tier: 1 }) : null];
  }
  prepare(tier) { this.programs(tier); }
  warm(tier) {
    const [prog, shadow] = this.programs(tier), S = this.ctx.gl.UNSIGNED_INT, list = [[prog, STATE.double, this.vao, S], [prog, STATE.alpha, this.vao, S]];
    if (shadow) list.push([shadow, STATE.shadow, this.vao, S, 'shadow']); return list;
  }
  setTier(tier) { [this.prog, this.shadowProg] = this.programs(tier); }
  /** Anzeigetafel; zeichnet nur bei Änderung neu */
  showScore(a, b, clock, msg) {
    const key = `${a}:${b}|${clock}|${msg}`; if (key === this.key) return; this.key = key;
    const x = this.canvas.getContext('2d'), { glx } = this.ctx, { gl } = glx;
    x.fillStyle = '#07090c'; x.fillRect(0, 0, 512, 256); x.textAlign = 'center'; x.textBaseline = 'alphabetic';
    x.fillStyle = '#d1121f'; x.fillRect(0, 0, 512, 52); x.fillStyle = '#fff';
    x.font = '900 34px "Arial Narrow", Arial'; x.fillText('KNOCHENBRECHER-ARENA', 256, 39, 480);
    if (msg) { x.font = '900 150px "Arial Narrow", Arial'; x.fillText(msg, 256, 200, 490); }
    else {
      x.font = '900 122px "Arial Narrow", Arial'; x.fillText(`${a} : ${b}`, 256, 172);
      x.font = '700 40px Arial'; x.fillStyle = '#f2c314'; x.fillText(clock, 256, 232);
    }
    if (!this.screenTex) { this.screenTex = glx.image(this.canvas, { mips: true, aniso: 4 }); return; }
    glx.editTexture(this.screenTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.canvas); gl.generateMipmap(gl.TEXTURE_2D);
  }
  range([first, count]) { const { glx } = this.ctx; glx.drawIndexed(count, glx.gl.UNSIGNED_INT, first * 4); }
  drawShadow() {
    if (!this.shadowProg?.use()) return;
    this.ctx.glx.bindVao(this.vao); this.range(this.ranges.cast);
  }
  drawOpaque(view) {
    if (!this.prog.use()) return; const { glx } = this.ctx;
    glx.apply(STATE.double); glx.bindTexture(UNIT.OWN, this.screenTex); glx.bindVao(this.vao);
    this.range(this.ranges.all);
    if (view.roof) this.range(this.ranges.roof);
  }
  drawTransparent() {
    if (!this.prog.use()) return; const { glx } = this.ctx;
    glx.apply(STATE.alpha); glx.bindTexture(UNIT.OWN, this.screenTex); glx.bindVao(this.vao); this.range(this.ranges.glass);
  }
}
