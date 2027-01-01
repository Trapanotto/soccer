// Pose einer Figur: lokale Drehungen -> Modellraum -> Hautmatrizen (3x4, Welt in Metern mal inverse Bindung).
import { Quat } from '../core/math.js';
import { rig, B, BODY, BONES, JAW, FACE_FIRST, applyFace, jawAngle } from './rig.js';

/** r[ro..] = a[ao..] * b[bo..] für Quaternionen in Feldern; r darf a oder b sein */
export function mulQ(r, ro, a, ao, b, bo) {
  const ax = a[ao], ay = a[ao + 1], az = a[ao + 2], aw = a[ao + 3], bx = b[bo], by = b[bo + 1], bz = b[bo + 2], bw = b[bo + 3];
  r[ro] = ax * bw + aw * bx + ay * bz - az * by;
  r[ro + 1] = ay * bw + aw * by + az * bx - ax * bz;
  r[ro + 2] = az * bw + aw * bz + ax * by - ay * bx;
  r[ro + 3] = aw * bw - ax * bx - ay * by - az * bz;
}
const move = new Float32Array(3);                        // Verschiebung für write(): als Feld, sonst wird jede Zahl einzeln angelegt
const shift = new Float32Array(27), turnQ = new Float32Array(4), jawQ = new Float32Array(4);

export class Pose {
  constructor() {
    this.q = new Float32Array(BODY * 4); this.p = new Float32Array(BODY * 3);   // lokal
    this.mq = new Float32Array(BODY * 4); this.mp = new Float32Array(BODY * 3); // Modellraum, cm
    this.root = new Quat();                                                     // Drehung der Figur in der Welt
    this.basis = new Float32Array(9);                                           // Drehung mal Größe mal 0,01 (zeilenweise)
    this.skin = new Float32Array(BONES * 12);
    this.at = new Float32Array(3);                                              // Standort, für den skin gilt
    this.rest();
  }
  rest() { this.q.set(rig.restQ); this.p.set(rig.restP); }

  /** Drehung des Elternknochens in der Welt, aus den lokalen Drehungen */
  parentTurn(bone, out) {
    let b = rig.parent[bone]; out.identity();
    for (; b >= 0; b = rig.parent[b]) {
      const i = b * 4, q = this.q, { x, y, z, w } = out, ax = q[i], ay = q[i + 1], az = q[i + 2], aw = q[i + 3];
      out.x = ax * w + aw * x + ay * z - az * y; out.y = ay * w + aw * y + az * x - ax * z;
      out.z = az * w + aw * z + ax * y - ay * x; out.w = aw * w - ax * x - ay * y - az * z;
    }
    return out.premultiply(this.root);
  }
  /** lokale Pose in den Modellraum rechnen, ab Knochen `first` */
  forward(first = 0, last = BODY) {
    const { q, p, mq, mp } = this, parent = rig.parent;
    for (let b = first; b < last; b++) {
      const a = parent[b], i = b * 4, k = b * 3;
      if (a < 0) { mq[i] = q[i]; mq[i + 1] = q[i + 1]; mq[i + 2] = q[i + 2]; mq[i + 3] = q[i + 3]; mp[k] = p[k]; mp[k + 1] = p[k + 1]; mp[k + 2] = p[k + 2]; continue; }
      const j = a * 4, m = a * 3, x = mq[j], y = mq[j + 1], z = mq[j + 2], w = mq[j + 3], vx = p[k], vy = p[k + 1], vz = p[k + 2];
      mulQ(mq, i, mq, j, q, i);
      const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
      mp[k] = mp[m] + vx + w * tx + y * tz - z * ty; mp[k + 1] = mp[m + 1] + vy + w * ty + z * tx - x * tz; mp[k + 2] = mp[m + 2] + vz + w * tz + x * ty - y * tx;
    }
  }
  /** Drehung und Größe der Figur festlegen; vor worldOf() und finish() */
  setRoot(scale) {
    const { x, y, z, w } = this.root, o = this.basis, sx = scale[0] * .01, sy = scale[1] * .01, sz = scale[2] * .01;
    o[0] = (1 - 2 * (y * y + z * z)) * sx; o[1] = 2 * (x * y - z * w) * sy; o[2] = 2 * (x * z + y * w) * sz;
    o[3] = 2 * (x * y + z * w) * sx; o[4] = (1 - 2 * (x * x + z * z)) * sy; o[5] = 2 * (y * z - x * w) * sz;
    o[6] = 2 * (x * z - y * w) * sx; o[7] = 2 * (y * z + x * w) * sy; o[8] = (1 - 2 * (x * x + y * y)) * sz;
  }
  /** Gelenk in der Welt */
  worldOf(bone, pos, out) {
    const k = bone * 3, x = this.mp[k], y = this.mp[k + 1], z = this.mp[k + 2], o = this.basis;
    out.x = pos.x + o[0] * x + o[1] * y + o[2] * z; out.y = pos.y + o[3] * x + o[4] * y + o[5] * z; out.z = pos.z + o[6] * x + o[7] * y + o[8] * z;
    return out;
  }
  /** eine Hautmatrix aus Drehung d (Modellraum, gegenüber der Bindung) und Verschiebung move */
  write(bone, d, pos) {
    const x = d[0], y = d[1], z = d[2], w = d[3], o = this.basis, s = this.skin, tx = move[0], ty = move[1], tz = move[2];
    const a = 1 - 2 * (y * y + z * z), b = 2 * (x * y - z * w), c = 2 * (x * z + y * w), e = 2 * (x * y + z * w), f = 1 - 2 * (x * x + z * z), g = 2 * (y * z - x * w), h = 2 * (x * z - y * w), i = 2 * (y * z + x * w), j = 1 - 2 * (x * x + y * y);
    let k = bone * 12;
    for (let r = 0; r < 9; r += 3, k += 4) {
      const A = o[r], B_ = o[r + 1], C = o[r + 2];
      s[k] = A * a + B_ * e + C * h; s[k + 1] = A * b + B_ * f + C * i; s[k + 2] = A * c + B_ * g + C * j;
      s[k + 3] = A * tx + B_ * ty + C * tz + (r === 0 ? pos.x : r === 3 ? pos.y : pos.z);
    }
  }
  /** Hautmatrizen aller Knochen; face steuert die Gesichtsknochen */
  finish(pos, face) {
    const { mq, mp } = this, P = rig.bindP, d = turnQ; let hx = 0, hy = 0, hz = 0;
    for (let b = 0; b < BODY; b++) {
      const k = b * 3, px = P[k], py = P[k + 1], pz = P[k + 2]; mulQ(d, 0, mq, b * 4, rig.invQ, b * 4);
      const x = d[0], y = d[1], z = d[2], w = d[3], ux = 2 * (y * pz - z * py), uy = 2 * (z * px - x * pz), uz = 2 * (x * py - y * px);
      move[0] = mp[k] - (px + w * ux + y * uz - z * uy); move[1] = mp[k + 1] - (py + w * uy + z * ux - x * uz); move[2] = mp[k + 2] - (pz + w * uz + x * uy - y * ux);
      this.write(b, d, pos);
      if (b === B.Head) { hx = move[0]; hy = move[1]; hz = move[2]; this.jaw(d, face, pos); }
    }
    applyFace(face, shift); mulQ(d, 0, mq, B.Head * 4, rig.invQ, B.Head * 4);
    for (let i = 0; i < 9; i++) { // reine Verschiebungen im Kopf
      const vx = shift[i * 3], vy = shift[i * 3 + 1], vz = shift[i * 3 + 2], x = d[0], y = d[1], z = d[2], w = d[3], ux = 2 * (y * vz - z * vy), uy = 2 * (z * vx - x * vz), uz = 2 * (x * vy - y * vx);
      move[0] = hx + vx + w * ux + y * uz - z * uy; move[1] = hy + vy + w * uy + z * ux - x * uz; move[2] = hz + vz + w * uz + x * uy - y * ux; this.write(FACE_FIRST + i, d, pos);
    }
    this.at[0] = pos.x; this.at[1] = pos.y; this.at[2] = pos.z;
  }
  jaw(d, face, pos) { // der Kiefer dreht sich um sein Gelenk: v -> Kopf(Gelenk + Drehung(v - Gelenk))
    const a = jawAngle(face) / 2, P = rig.bindP, k = JAW * 3, py = P[k + 1], pz = P[k + 2], s = Math.sin(a), c = Math.cos(a);
    const vy = py - (py * (1 - 2 * s * s) - pz * 2 * s * c), vz = pz - (pz * (1 - 2 * s * s) + py * 2 * s * c);
    const x = d[0], y = d[1], z = d[2], w = d[3], ux = 2 * (y * vz - z * vy), uy = -2 * x * vz, uz = 2 * x * vy;
    jawQ[0] = x * c + w * s; jawQ[1] = y * c + z * s; jawQ[2] = z * c - y * s; jawQ[3] = w * c - x * s;
    move[0] += w * ux + y * uz - z * uy; move[1] += vy + w * uy + z * ux - x * uz; move[2] += vz + w * uz + x * uy - y * ux; this.write(JAW, jawQ, pos);
  }
  /** Figur ohne neue Pose weiterschieben (halbe Rate für ferne Spieler) */
  glide(pos) {
    const dx = pos.x - this.at[0], dy = pos.y - this.at[1], dz = pos.z - this.at[2], s = this.skin; if (!dx && !dy && !dz) return;
    for (let k = 3; k < s.length; k += 12) { s[k] += dx; s[k + 4] += dy; s[k + 8] += dz; }
    this.at[0] = pos.x; this.at[1] = pos.y; this.at[2] = pos.z;
  }
}

/** Netz in einer festen Pose ausrechnen (Zuschauer, Ersatzbank): Ort in Metern und Normale, je 3 Zahlen je Punkt */
export function poseMesh(mesh, skin) {
  const { vtx, verts } = mesh, i16 = new Int16Array(vtx.buffer, vtx.byteOffset), i8 = new Int8Array(vtx.buffer, vtx.byteOffset), pos = new Float32Array(verts * 3), nor = new Float32Array(verts * 3);
  for (let i = 0; i < verts; i++) {
    const o = i * 24, x = i16[o / 2] / 100, y = i16[o / 2 + 1] / 100, z = i16[o / 2 + 2] / 100, nx = i8[o + 8], ny = i8[o + 9], nz = i8[o + 10];
    for (let c = 0; c < 4; c++) {
      const w = vtx[o + 20 + c] / 255, k = vtx[o + 16 + c] * 12; if (!w) continue;
      for (let r = 0; r < 3; r++) { const s = k + r * 4; pos[i * 3 + r] += w * (skin[s] * x + skin[s + 1] * y + skin[s + 2] * z + skin[s + 3]); nor[i * 3 + r] += w * (skin[s] * nx + skin[s + 1] * ny + skin[s + 2] * nz); }
    }
    const l = Math.hypot(nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]) || 1; for (let r = 0; r < 3; r++) nor[i * 3 + r] /= l;
  }
  return { pos, nor };
}
