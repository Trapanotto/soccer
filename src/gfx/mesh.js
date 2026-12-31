// Sammelbecken für feste Geometrie: alles landet in einem Puffer mit Materialnummer und Farbton je Eckpunkt.
// Aufbau je Eckpunkt (28 Byte): Position f32x3, Normale i8x4, [Material, r, g, b] u8x4, UV f32x2.
export const STRIDE = 28;

export class MeshBuilder {
  constructor(maxVerts) {
    this.f = new Float32Array(maxVerts * 7); this.i8 = new Int8Array(this.f.buffer); this.u8 = new Uint8Array(this.f.buffer);
    this.idx = new Uint32Array(maxVerts * 2); this.n = 0; this.k = 0; this.max = maxVerts;
    this.mat = 0; this.r = this.g = this.b = 255;
  }
  paint(mat, r = 1, g = r, b = r) { this.mat = mat; this.r = r * 255; this.g = g * 255; this.b = b * 255; return this; }
  vert(x, y, z, nx, ny, nz, u, v) {
    if (this.n >= this.max) throw new Error('MeshBuilder: zu viele Eckpunkte');
    const o = this.n * 7, c = o * 4, f = this.f;
    f[o] = x; f[o + 1] = y; f[o + 2] = z; f[o + 5] = u; f[o + 6] = v;
    this.i8[c + 12] = nx * 127; this.i8[c + 13] = ny * 127; this.i8[c + 14] = nz * 127;
    this.u8[c + 16] = this.mat; this.u8[c + 17] = this.r; this.u8[c + 18] = this.g; this.u8[c + 19] = this.b;
    return this.n++;
  }
  tri(a, b, c) { const i = this.idx; i[this.k++] = a; i[this.k++] = b; i[this.k++] = c; }
  /** Viereck a b c d (umlaufend), Normale aus den Kanten, UV von (u0, v0) bis (u1, v1) */
  quad(a, b, c, d, u0 = 0, v0 = 0, u1 = 1, v1 = 1) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = 1 / (Math.hypot(nx, ny, nz) || 1);
    nx *= l; ny *= l; nz *= l;
    const p = this.vert(a[0], a[1], a[2], nx, ny, nz, u0, v0), q = this.vert(b[0], b[1], b[2], nx, ny, nz, u1, v0);
    const r = this.vert(c[0], c[1], c[2], nx, ny, nz, u1, v1), s = this.vert(d[0], d[1], d[2], nx, ny, nz, u0, v1);
    this.tri(p, q, r); this.tri(p, r, s);
  }
  /** Quader: Mitte, Maße, Drehung um y, Neigung um die eigene x-Achse */
  box(x, y, z, w, h, d, yaw = 0, tilt = 0) {
    const cy = Math.cos(yaw), sy = Math.sin(yaw), ct = Math.cos(tilt), st = Math.sin(tilt), P = [];
    for (let i = 0; i < 8; i++) {
      const lx = (i & 1 ? .5 : -.5) * w, ly = (i & 2 ? .5 : -.5) * h, lz = (i & 4 ? .5 : -.5) * d;
      const ty = ly * ct - lz * st, tz = ly * st + lz * ct;
      P.push([x + lx * cy + tz * sy, y + ty, z - lx * sy + tz * cy]);
    }
    this.quad(P[4], P[5], P[7], P[6]); this.quad(P[1], P[0], P[2], P[3]); this.quad(P[5], P[1], P[3], P[7]);
    this.quad(P[0], P[4], P[6], P[2]); this.quad(P[6], P[7], P[3], P[2]); this.quad(P[0], P[1], P[5], P[4]);
  }
  /** runder oder kantiger Stab von a nach b */
  rod(a, b, r, sides = 4) {
    let dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2]; const len = Math.hypot(dx, dy, dz); dx /= len; dy /= len; dz /= len;
    let ux, uy, uz; if (Math.abs(dy) < .9) { ux = -dz; uy = 0; uz = dx; } else { ux = 1; uy = 0; uz = 0; const k = ux * dx; ux -= dx * k; uy -= dy * k; uz -= dz * k; }
    const l = 1 / Math.hypot(ux, uy, uz); ux *= l; uy *= l; uz *= l;
    const wx = dy * uz - dz * uy, wy = dz * ux - dx * uz, wz = dx * uy - dy * ux, base = this.n;
    for (let i = 0; i <= sides; i++) {
      const t = (i + .5) / sides * Math.PI * 2, c = Math.cos(t), s = Math.sin(t), nx = ux * c + wx * s, ny = uy * c + wy * s, nz = uz * c + wz * s;
      this.vert(a[0] + nx * r, a[1] + ny * r, a[2] + nz * r, nx, ny, nz, i / sides, 0);
      this.vert(b[0] + nx * r, b[1] + ny * r, b[2] + nz * r, nx, ny, nz, i / sides, len);
    }
    for (let i = 0; i < sides; i++) { const q = base + i * 2; this.tri(q, q + 2, q + 1); this.tri(q + 1, q + 2, q + 3); }
  }
  upload(glx) {
    const buf = glx.buffer(this.f.subarray(0, this.n * 7)), ib = glx.indexBuffer(this.idx.subarray(0, this.k)), { gl } = glx;
    return glx.vao([
      { buf, loc: 0, size: 3, stride: STRIDE }, { buf, loc: 1, size: 4, type: gl.BYTE, norm: true, stride: STRIDE, offset: 12 },
      { buf, loc: 2, size: 4, type: gl.UNSIGNED_BYTE, stride: STRIDE, offset: 16 }, { buf, loc: 3, size: 2, stride: STRIDE, offset: 20 },
    ], ib);
  }
}
