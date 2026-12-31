// Vektoren, Quaternionen und Matrizen ohne Fremdbibliothek. Längen in Metern, y zeigt nach oben, Winkel in Radiant.
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const angDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };

// Eine austauschbare Zufallsquelle: Tests setzen einen Startwert, das Spiel nimmt Math.random.
let random = Math.random;
export const seed = s => { if (s === undefined) { random = Math.random; return; } let a = s >>> 0; random = () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };
export const rand = () => random();
export const rnd = (a = 1, b) => b === undefined ? random() * a : a + random() * (b - a);
export const pick = l => l[random() * l.length | 0];

/** Spielfeldmaße: hx/hz halbes Feld, bx/bz Bande, Tor */
export const F = { hx: 52.5, hz: 34, bx: 56.6, bz: 37.6, goalW: 3.66, goalH: 2.44, goalD: 2.1, postR: .06 };

export class V3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  setY(y) { this.y = y; return this; }
  copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
  clone() { return new V3(this.x, this.y, this.z); }
  add(v) { this.x += v.x; this.y += v.y; this.z += v.z; return this; }
  sub(v) { this.x -= v.x; this.y -= v.y; this.z -= v.z; return this; }
  addVectors(a, b) { this.x = a.x + b.x; this.y = a.y + b.y; this.z = a.z + b.z; return this; }
  subVectors(a, b) { this.x = a.x - b.x; this.y = a.y - b.y; this.z = a.z - b.z; return this; }
  addScaledVector(v, s) { this.x += v.x * s; this.y += v.y * s; this.z += v.z * s; return this; }
  multiplyScalar(s) { this.x *= s; this.y *= s; this.z *= s; return this; }
  divideScalar(s) { return this.multiplyScalar(1 / s); }
  negate() { return this.multiplyScalar(-1); }
  dot(v) { return this.x * v.x + this.y * v.y + this.z * v.z; }
  crossVectors(a, b) { const { x: ax, y: ay, z: az } = a, { x: bx, y: by, z: bz } = b; return this.set(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx); }
  cross(v) { return this.crossVectors(this, v); }
  lengthSq() { return this.x * this.x + this.y * this.y + this.z * this.z; }
  length() { return Math.sqrt(this.lengthSq()); }
  normalize() { return this.multiplyScalar(1 / (this.length() || 1)); }
  setLength(l) { return this.normalize().multiplyScalar(l); }
  distanceToSquared(v) { const x = this.x - v.x, y = this.y - v.y, z = this.z - v.z; return x * x + y * y + z * z; }
  distanceTo(v) { return Math.sqrt(this.distanceToSquared(v)); }
  lerp(v, t) { this.x += (v.x - this.x) * t; this.y += (v.y - this.y) * t; this.z += (v.z - this.z) * t; return this; }
  lerpVectors(a, b, t) { return this.set(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t); }
  applyQuaternion(q) {
    const { x, y, z } = this, tx = 2 * (q.y * z - q.z * y), ty = 2 * (q.z * x - q.x * z), tz = 2 * (q.x * y - q.y * x);
    return this.set(x + q.w * tx + q.y * tz - q.z * ty, y + q.w * ty + q.z * tx - q.x * tz, z + q.w * tz + q.x * ty - q.y * tx);
  }
  applyAxisAngle(axis, a) { return this.applyQuaternion(tq.setFromAxisAngle(axis, a)); }
  fromArray(a, i = 0) { return this.set(a[i], a[i + 1], a[i + 2]); }
  toArray(a = [], i = 0) { a[i] = this.x; a[i + 1] = this.y; a[i + 2] = this.z; return a; }
}

export class Quat {
  constructor(x = 0, y = 0, z = 0, w = 1) { this.x = x; this.y = y; this.z = z; this.w = w; }
  set(x, y, z, w) { this.x = x; this.y = y; this.z = z; this.w = w; return this; }
  copy(q) { return this.set(q.x, q.y, q.z, q.w); }
  clone() { return new Quat(this.x, this.y, this.z, this.w); }
  identity() { return this.set(0, 0, 0, 1); }
  invert() { this.x = -this.x; this.y = -this.y; this.z = -this.z; return this; }   // gilt für Einheitsquaternionen
  dot(q) { return this.x * q.x + this.y * q.y + this.z * q.z + this.w * q.w; }
  normalize() { const l = Math.sqrt(this.dot(this)); return l ? this.set(this.x / l, this.y / l, this.z / l, this.w / l) : this.identity(); }
  multiplyQuaternions(a, b) {
    const { x: ax, y: ay, z: az, w: aw } = a, { x: bx, y: by, z: bz, w: bw } = b;
    return this.set(ax * bw + aw * bx + ay * bz - az * by, ay * bw + aw * by + az * bx - ax * bz, az * bw + aw * bz + ax * by - ay * bx, aw * bw - ax * bx - ay * by - az * bz);
  }
  multiply(q) { return this.multiplyQuaternions(this, q); }
  premultiply(q) { return this.multiplyQuaternions(q, this); }
  setFromAxisAngle(v, a) { const s = Math.sin(a / 2); return this.set(v.x * s, v.y * s, v.z * s, Math.cos(a / 2)); }
  setFromUnitVectors(a, b) {
    let r = a.dot(b) + 1; if (r < 1e-6) { r = 0; if (Math.abs(a.x) > Math.abs(a.z)) this.set(-a.y, a.x, 0, r); else this.set(0, -a.z, a.y, r); } else this.set(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x, r);
    return this.normalize();
  }
  /** Drehung um y, dann x, dann z (Reihenfolge YXZ) */
  setYXZ(x, y, z) {
    const c1 = Math.cos(x / 2), c2 = Math.cos(y / 2), c3 = Math.cos(z / 2), s1 = Math.sin(x / 2), s2 = Math.sin(y / 2), s3 = Math.sin(z / 2);
    return this.set(s1 * c2 * c3 + c1 * s2 * s3, c1 * s2 * c3 - s1 * c2 * s3, c1 * c2 * s3 - s1 * s2 * c3, c1 * c2 * c3 + s1 * s2 * s3);
  }
  /** aus drei senkrechten Einheitsachsen (Spalten einer Drehmatrix) */
  setFromBasis(x, y, z) {
    const t = x.x + y.y + z.z; let s;
    if (t > 0) { s = .5 / Math.sqrt(t + 1); return this.set((y.z - z.y) * s, (z.x - x.z) * s, (x.y - y.x) * s, .25 / s); }
    if (x.x > y.y && x.x > z.z) { s = 2 * Math.sqrt(1 + x.x - y.y - z.z); return this.set(.25 * s, (y.x + x.y) / s, (z.x + x.z) / s, (y.z - z.y) / s); }
    if (y.y > z.z) { s = 2 * Math.sqrt(1 + y.y - x.x - z.z); return this.set((y.x + x.y) / s, .25 * s, (z.y + y.z) / s, (z.x - x.z) / s); }
    s = 2 * Math.sqrt(1 + z.z - x.x - y.y); return this.set((z.x + x.z) / s, (z.y + y.z) / s, .25 * s, (x.y - y.x) / s);
  }
  slerp(q, t) {
    if (t <= 0) return this; if (t >= 1) return this.copy(q); let { x, y, z, w } = q, c = this.dot(q); if (c < 0) { c = -c; x = -x; y = -y; z = -z; w = -w; }
    let a = 1 - t, b = t; if (c < .9995) { const o = Math.acos(c), s = Math.sin(o); a = Math.sin(a * o) / s; b = Math.sin(b * o) / s; }
    return this.set(this.x * a + x * b, this.y * a + y * b, this.z * a + z * b, this.w * a + w * b).normalize();
  }
  slerpQuaternions(a, b, t) { return this.copy(a).slerp(b, t); }
  fromArray(a, i = 0) { return this.set(a[i], a[i + 1], a[i + 2], a[i + 3]); }
  toArray(a = [], i = 0) { a[i] = this.x; a[i + 1] = this.y; a[i + 2] = this.z; a[i + 3] = this.w; return a; }
}
const tq = new Quat();

/** 4x4-Matrizen als Float32Array(16), spaltenweise wie in WebGL */
export const M4 = {
  create: () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
  multiply(o, a, b) { for (let c = 0; c < 16; c += 4) { const x = b[c], y = b[c + 1], z = b[c + 2], w = b[c + 3]; for (let r = 0; r < 4; r++) tmp[c + r] = a[r] * x + a[r + 4] * y + a[r + 8] * z + a[r + 12] * w; } o.set(tmp); return o; },
  perspective(o, fovY, aspect, near, far) { const f = 1 / Math.tan(fovY / 2); o.fill(0); o[0] = f / aspect; o[5] = f; o[10] = (far + near) / (near - far); o[11] = -1; o[14] = 2 * far * near / (near - far); return o; },
  ortho(o, l, r, b, t, n, f) { o.fill(0); o[0] = 2 / (r - l); o[5] = 2 / (t - b); o[10] = -2 / (f - n); o[12] = -(r + l) / (r - l); o[13] = -(t + b) / (t - b); o[14] = -(f + n) / (f - n); o[15] = 1; return o; },
  /** Blickmatrix (Welt nach Kamera) */
  lookAt(o, eye, at, up) {
    let zx = eye.x - at.x, zy = eye.y - at.y, zz = eye.z - at.z, l = 1 / (Math.hypot(zx, zy, zz) || 1); zx *= l; zy *= l; zz *= l;
    let xx = up.y * zz - up.z * zy, xy = up.z * zx - up.x * zz, xz = up.x * zy - up.y * zx; l = 1 / (Math.hypot(xx, xy, xz) || 1); xx *= l; xy *= l; xz *= l;
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    o[0] = xx; o[1] = yx; o[2] = zx; o[3] = 0; o[4] = xy; o[5] = yy; o[6] = zy; o[7] = 0; o[8] = xz; o[9] = yz; o[10] = zz; o[11] = 0;
    o[12] = -(xx * eye.x + xy * eye.y + xz * eye.z); o[13] = -(yx * eye.x + yy * eye.y + yz * eye.z); o[14] = -(zx * eye.x + zy * eye.y + zz * eye.z); o[15] = 1; return o;
  },
  invert(o, m) {
    const [a, b, c, d, e, f, g, h, i, j, k, l, p, q, r, s] = m, A = a * f - b * e, B = a * g - c * e, C = a * h - d * e, D = b * g - c * f, E = b * h - d * f, G = c * h - d * g, H = i * q - j * p, I = i * r - k * p, J = i * s - l * p, K = j * r - k * q, L = j * s - l * q, M = k * s - l * r;
    let t = A * M - B * L + C * K + D * J - E * I + G * H; if (!t) return null; t = 1 / t;
    o[0] = (f * M - g * L + h * K) * t; o[1] = (c * L - b * M - d * K) * t; o[2] = (q * G - r * E + s * D) * t; o[3] = (k * E - j * G - l * D) * t; o[4] = (g * J - e * M - h * I) * t; o[5] = (a * M - c * J + d * I) * t; o[6] = (r * C - p * G - s * B) * t; o[7] = (i * G - k * C + l * B) * t;
    o[8] = (e * L - f * J + h * H) * t; o[9] = (b * J - a * L - d * H) * t; o[10] = (p * E - q * C + s * A) * t; o[11] = (j * C - i * E - l * A) * t; o[12] = (f * I - e * K - g * H) * t; o[13] = (a * K - b * I + c * H) * t; o[14] = (q * B - p * D - r * A) * t; o[15] = (i * D - j * B + k * A) * t; return o;
  },
  /** Punkt durch eine Projektionsmatrix, Ergebnis in -1..1; out.w ist die Tiefe (negativ: hinter der Kamera) */
  project(out, m, x, y, z) { const w = m[3] * x + m[7] * y + m[11] * z + m[15]; out.x = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w; out.y = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w; out.z = (m[2] * x + m[6] * y + m[10] * z + m[14]) / w; out.w = w; return out; },
};
const tmp = new Float32Array(16);
