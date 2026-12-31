// Maße und Grundriss des Stadions, gemeinsam für Bauwerk, Publikum und Licht. Der Ring besteht aus 26 Blöcken:
// 7 je Längsseite, 4 je Kopfseite, 4 abgerundete Ecken. Zwischen den Blöcken liegen die Treppen.
import { F } from '../core/math.js';

export const ARENA = {
  hx: F.bx + 3.2, hz: F.bz + 3.2, r: 9,                 // Vorderkante der Ränge und Eckradius
  low: { d: 0, h: 1.3, rows: 20, dd: .82, dh: .44 },    // Unterrang: Abstand, Höhe, Reihen, Tiefe und Höhe je Reihe
  up: { d: 14.2, h: 13.7, rows: 22, dd: .8, dh: .6 },   // Oberrang
  aisle: .62, tunnel: 2.6, tunnelH: 3.1,
};
ARENA.back = ARENA.up.d + ARENA.up.rows * ARENA.up.dd;
ARENA.top = ARENA.up.h + ARENA.up.rows * ARENA.up.dh;
ARENA.lampD = 5.9; ARENA.lampY = ARENA.top + 6.5;

const X = ARENA.hx - ARENA.r, Z = ARENA.hz - ARENA.r;
export const STRAIGHT = { x: X, z: Z, nx: 7, nz: 4 };

/** Blöcke in Umlaufrichtung, von +x über +z */
export const BLOCKS = [];
const corner = (q, sx, sz) => BLOCKS.push({ corner: true, q, sx, sz });
const side = (axis, sign, from, to, n) => { for (let i = 0; i < n; i++) BLOCKS.push({ corner: false, axis, sign, a: from + (to - from) * i / n, b: from + (to - from) * (i + 1) / n }); };
corner(0, 1, 1); side('z', 1, X, -X, 7); corner(1, -1, 1); side('x', -1, Z, -Z, 4);
corner(2, -1, -1); side('z', -1, -X, X, 7); corner(3, 1, -1); side('x', 1, -Z, Z, 4);

export const blockLength = (b, d) => b.corner ? (ARENA.r + d) * Math.PI / 2 : Math.abs(b.b - b.a);

/** Punkt im Block: u = 0..1 entlang, d = Abstand von der Vorderkante. out = [x, z, nx, nz], Normale zeigt zum Feld */
export function blockPoint(b, u, d, out) {
  if (b.corner) {
    const a = (b.q + u) * Math.PI / 2, c = Math.cos(a), s = Math.sin(a), r = ARENA.r + d;
    out[0] = b.sx * X + c * r; out[1] = b.sz * Z + s * r; out[2] = -c; out[3] = -s;
  } else {
    const v = b.a + (b.b - b.a) * u;
    if (b.axis === 'z') { out[0] = v; out[1] = b.sign * (ARENA.hz + d); out[2] = 0; out[3] = -b.sign; }
    else { out[0] = b.sign * (ARENA.hx + d); out[1] = v; out[2] = -b.sign; out[3] = 0; }
  }
  return out;
}

/** Flutlichtbänke: je Block eine, [x, y, z, nx, nz, Breite] */
export const BANKS = BLOCKS.map(b => {
  const p = blockPoint(b, .5, ARENA.lampD, []);
  return [p[0], ARENA.lampY, p[1], p[2], p[3], b.corner ? 7.4 : 9];
});
