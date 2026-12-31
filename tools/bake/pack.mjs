// Schreibt assets/core.bin. Alles wird so vorgefiltert (Differenzen, Bytes nach Stellen getrennt), dass gzip
// auf dem Server viel findet; src/core/assets.js macht daraus beim Laden wieder die Felder für die Grafikkarte.
import { fillCollar, simplify, orderTriangles, renumber } from './netz.mjs';
import { thin } from './clips.mjs';

export const Q_STEP = 8, P_STEP = 4, UV_MAX = 8191, Q_MAX = Math.floor(32767 / Q_STEP);
const LOD = { _l: .33 };                // Anteil der Dreiecke für Schatten, Ferne und schwache Geräte

class Block {
  constructor() { this.parts = []; this.size = 0; }
  add(bytes) { const at = this.size; this.parts.push(bytes); this.size += bytes.length; return at; }
  /** Spalten nacheinander, je Spalte Differenzen im Zickzack, erst alle unteren, dann alle oberen Bytes */
  delta(values, comps) {
    const n = values.length / comps, lo = new Uint8Array(values.length), hi = new Uint8Array(values.length); let o = 0;
    for (let c = 0; c < comps; c++) for (let i = 0, last = 0; i < n; i++, o++) { const v = values[i * comps + c], d = v - last; last = v; const z = d < 0 ? -d * 2 - 1 : d * 2; if (z > 65535) throw new Error('Differenz zu groß'); lo[o] = z; hi[o] = z >> 8; }
    const at = this.add(lo); this.add(hi); return at;
  }
  /** Bytes, je Spalte als Differenz modulo 256 */
  bytes(values, comps) { const n = values.length / comps, out = new Uint8Array(values.length); let o = 0; for (let c = 0; c < comps; c++) for (let i = 0, last = 0; i < n; i++, o++) { const v = values[i * comps + c] & 255; out[o] = v - last; last = v; } return this.add(out); }
  /** Indizes als Abstand zum bisher höchsten Eckpunkt (neue Punkte ergeben 0) */
  indices(idx) { const lo = new Uint8Array(idx.length), hi = new Uint8Array(idx.length); let top = 0; idx.forEach((v, i) => { const d = top - v; lo[i] = d; hi[i] = d >> 8; if (d === 0) top++; }); const at = this.add(lo); this.add(hi); return at; }
}

function packMesh(name, m, block, meshes, info) {
  const posStep = name.startsWith('body') ? 4 : 2, base = renumber(orderTriangles(m.idx)), n = base.list.length, take = (a, c, f) => base.list.flatMap(v => Array.from({ length: c }, (_, k) => f(a[v * c + k])));
  const pos = take(m.pos, 3, v => Math.round(v * 100 / posStep)), nor = take(m.nor, 3, v => Math.round(v * 127)), uv = take(m.uv, 2, v => Math.round(Math.min(1, Math.max(0, v)) * UV_MAX)), bone = [], weight = [];
  for (const v of base.list) {
    let w = m.weight.slice(v * 4, v * 4 + 4).map(x => Math.round(x * 51) * 5), b = m.bone.slice(v * 4, v * 4 + 4); w[0] += 255 - w.reduce((x, y) => x + y, 0); b = b.map((x, i) => w[i] ? x : 0); bone.push(...b); weight.push(...w);
  }
  meshes[name] = { verts: n, indices: base.idx.length, step: posStep, pos: block.delta(pos, 3), nor: block.bytes(nor, 3), uv: block.delta(uv, 2), bone: block.bytes(bone, 4), weight: block.bytes(weight, 4), idx: block.indices(base.idx) };
  info.push(`${name}: ${n} Punkte, ${base.idx.length / 3} Dreiecke`);
  if (name.startsWith('hair')) return;   // lose Strähnen lassen sich nicht sinnvoll vereinfachen
  const part = new Map(base.list.map((v, i) => [v, i])); let idx = m.idx;
  for (const [suffix, share] of Object.entries(LOD)) {
    idx = simplify(m, idx, Math.round(m.idx.length / 3 * share)); const r = renumber(orderTriangles(idx.map(v => part.get(v))));
    meshes[name + suffix] = { verts: r.list.length, indices: r.idx.length, of: name, list: block.delta(r.list, 1), idx: block.indices(r.idx) }; info.push(`  ${suffix}: ${r.list.length} Punkte, ${r.idx.length / 3} Dreiecke`);
  }
}

export function packCore(raw) {
  const block = new Block(), meshes = {}, clips = {}, info = [], sk = raw.skeleton, bones = sk.bones.slice(0, 21), r = (a, k = 1e6) => a.map(v => Math.round(v * k) / k);
  for (const k of ['body0', 'body1']) fillCollar(raw.meshes[k], bones.indexOf('Neck'));
  for (const [k, m] of Object.entries(raw.meshes)) packMesh(k, m, block, meshes, info);
  const meshBytes = block.size; let frames = 0;
  for (const k of Object.keys(raw.clips).sort()) {
    const c = raw.clips[k];
    const t = thin(c, sk, bones), list = t.only || bones, posBones = list.filter(b => t.tracks[b].p), q = [], p = [];
    for (let i = 0; i < t.n; i++) {
      for (const b of list) { const a = t.tracks[b].q, s = i ? sign(a, i) : 1; for (let c = 0; c < 4; c++) { a[i * 4 + c] *= s; q.push(Math.max(-Q_MAX, Math.min(Q_MAX, Math.round(a[i * 4 + c] * 32767 / Q_STEP)))); } }
      for (const b of posBones) for (let c = 0; c < 3; c++) p.push(Math.round(t.tracks[b].p[i * 3 + c] * 100 / P_STEP));
    }
    clips[k] = { dur: +t.dur.toFixed(5), n: t.n, stride: t.stride > .1 ? +t.stride.toFixed(5) : undefined, only: t.only?.map(b => bones.indexOf(b)), pos: posBones.map(b => bones.indexOf(b)), q: block.delta(q, list.length * 4), p: block.delta(p, posBones.length * 3) };
    frames += t.n; info.push(`Clip ${k}: ${t.n} Bilder in ${t.dur.toFixed(2)} s, Fehler ${t.error.toFixed(2)} cm`);
  }
  const head = { version: 2, bones: sk.bones, parent: sk.parent, bindQ: r(sk.bindQ, 1e7), bindP: r(sk.bindP, 1e4), rig: { toes: sk.toes.map(t => r(t, 1e3)), skin: { body: raw.skin.body.map(v => r(v, 1e4)), head: raw.skin.head.map(v => r(v, 1e4)) } }, steps: { q: Q_STEP, p: P_STEP, uv: UV_MAX }, clips, meshes };
  let json = Buffer.from(JSON.stringify(head)); json = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 32)]); const pre = Buffer.alloc(8); pre.write('BG01'); pre.writeUInt32LE(json.length, 4);
  info.push(`JSON ${json.length}, Netze ${meshBytes}, Clips ${block.size - meshBytes} Byte, ${frames} Bilder`);
  return { file: Buffer.concat([pre, json, ...block.parts]), info };
}
const sign = (a, i) => a[i * 4] * a[i * 4 - 4] + a[i * 4 + 1] * a[i * 4 - 3] + a[i * 4 + 2] * a[i * 4 - 2] + a[i * 4 + 3] * a[i * 4 - 1] < 0 ? -1 : 1;
