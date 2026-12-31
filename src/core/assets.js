// Lädt und entpackt assets/*: core.bin (Skelett, Clips, Netze) und die WebP-Texturen.
// parseCore() kommt ohne Browser aus und läuft auch unter Node.
const BASE = new URL('../../assets/', import.meta.url);
const NAMES = ['body0', 'body1', 'body0_m', 'body1_m', 'body0_n', 'body1_n', 'head0', 'head1', 'head2', 'head0_n', 'head1_n', 'head2_n', 'hair1', 'grass', 'grass_n'];
const STRIDE = 24;                                     // Byte je Eckpunkt, Aufbau siehe docs/ARCHITEKTUR.md

// ---------- Umkehrung der Vorfilter aus tools/bake/pack.mjs ----------
/** Spalten aus Zickzack-Differenzen, untere und obere Bytes getrennt; schreibt out[i * stride + c + first] * scale */
function readDelta(bytes, at, count, comps, out, stride = comps, first = 0, scale = 1) {
  const high = at + count * comps;
  for (let c = 0, o = 0; c < comps; c++) {
    for (let i = 0, value = 0, w = first + c; i < count; i++, o++, w += stride) {
      const z = bytes[at + o] | bytes[high + o] << 8;
      value += z & 1 ? -(z + 1 >> 1) : z >> 1;
      out[w] = value * scale;
    }
  }
  return out;
}
/** Byte-Spalten, Differenzen modulo 256 */
function readBytes(bytes, at, count, comps, out, stride, first) {
  for (let c = 0, o = at; c < comps; c++) {
    for (let i = 0, value = 0, w = first + c; i < count; i++, w += stride) { value = value + bytes[o++] & 255; out[w] = value; }
  }
}
function readIndices(bytes, at, count) {
  const out = new Uint16Array(count);
  for (let i = 0, top = 0; i < count; i++) {
    const d = bytes[at + i] | bytes[at + count + i] << 8;
    out[i] = top - d; if (d === 0) top++;
  }
  return out;
}

// ---------- Netze ----------
function readMesh(bytes, m, uvMax) {
  const n = m.verts, vtx = new Uint8Array(n * STRIDE), i16 = new Int16Array(vtx.buffer), u16 = new Uint16Array(vtx.buffer), uv = new Uint16Array(n * 2);
  readDelta(bytes, m.pos, n, 3, i16, STRIDE / 2, 0, m.step);
  readBytes(bytes, m.nor, n, 3, vtx, STRIDE, 8);
  readDelta(bytes, m.uv, n, 2, uv);
  for (let i = 0; i < n; i++) for (let c = 0; c < 2; c++) u16[i * STRIDE / 2 + 6 + c] = Math.round(uv[i * 2 + c] * 65535 / uvMax);
  readBytes(bytes, m.bone, n, 4, vtx, STRIDE, 16);
  readBytes(bytes, m.weight, n, 4, vtx, STRIDE, 20);
  return { verts: n, indices: m.indices, vtx, idx: readIndices(bytes, m.idx, m.indices) };
}
/** vereinfachte Stufe: eine Auswahl von Eckpunkten des vollen Netzes */
function readReduced(bytes, m, full) {
  const list = readDelta(bytes, m.list, m.verts, 1, new Uint16Array(m.verts)), vtx = new Uint8Array(m.verts * STRIDE);
  for (let i = 0; i < m.verts; i++) vtx.set(full.vtx.subarray(list[i] * STRIDE, (list[i] + 1) * STRIDE), i * STRIDE);
  return { verts: m.verts, indices: m.indices, vtx, idx: readIndices(bytes, m.idx, m.indices) };
}

const REGIONS = ['face', 'torso', 'hips', 'larm', 'rarm', 'lthigh', 'rthigh', 'lshin', 'rshin'];
const boneRegion = name => /^[LR]_(Clav|Upper|Fore|Hand)/.test(name) ? name[0].toLowerCase() + 'arm'
  : /^[LR]_(Calf|Foot)/.test(name) ? name[0].toLowerCase() + 'shin' : /^[LR]_Thigh/.test(name) ? name[0].toLowerCase() + 'thigh' : 'torso';
/** Trefferzonen für Blut und Schlamm: je Region fortlaufend u, v, x, y, z (cm im Bindungsraum) */
function regionLookup(mesh, bones, isHead) {
  const i16 = new Int16Array(mesh.vtx.buffer), u16 = new Uint16Array(mesh.vtx.buffer), kind = bones.map(boneRegion), lists = {};
  for (let i = 0, o = 0; i < mesh.verts; i++, o += STRIDE / 2) {
    const x = i16[o] / 100, y = i16[o + 1] / 100, z = i16[o + 2] / 100;
    let region = isHead ? 'face' : kind[mesh.vtx[i * STRIDE + 16]];
    if (isHead && (z < 6 || y < 154 || y > 175)) continue;
    if (region === 'torso' && y < 96) region = 'hips';
    (lists[region] ||= []).push(u16[o + 6] / 65535, u16[o + 7] / 65535, x, y, z);
  }
  const uv = {}; for (const r of REGIONS) if (lists[r]) uv[r] = new Float32Array(lists[r]);
  return uv;
}

// ---------- Skelett und Clips ----------
/** inverse Bindungsmatrizen, drei Zeilen je Knochen; die Bindung ist starr, also genügt das Transponieren */
function inverseBind(q, p, n) {
  const out = new Float32Array(n * 12);
  for (let b = 0; b < n; b++) {
    const x = q[b * 4], y = q[b * 4 + 1], z = q[b * 4 + 2], w = q[b * 4 + 3], o = b * 12, px = p[b * 3], py = p[b * 3 + 1], pz = p[b * 3 + 2];
    out[o] = 1 - 2 * (y * y + z * z); out[o + 1] = 2 * (x * y + z * w); out[o + 2] = 2 * (x * z - y * w);
    out[o + 4] = 2 * (x * y - z * w); out[o + 5] = 1 - 2 * (x * x + z * z); out[o + 6] = 2 * (y * z + x * w);
    out[o + 8] = 2 * (x * z + y * w); out[o + 9] = 2 * (y * z - x * w); out[o + 10] = 1 - 2 * (x * x + y * y);
    for (let r = 0; r < 12; r += 4) out[o + r + 3] = -(out[o + r] * px + out[o + r + 1] * py + out[o + r + 2] * pz);
  }
  return out;
}
function readClip(bytes, c, steps, bodyBones) {
  const bones = Uint8Array.from(c.only || Array.from({ length: bodyBones }, (_, i) => i)), pos = Uint8Array.from(c.pos), Q = bones.length * 4, P = pos.length * 3;
  return {
    dur: c.dur, n: c.n, stride: c.stride || 0, only: c.only || null, bones, posBones: pos,
    q: readDelta(bytes, c.q, c.n, Q, new Int16Array(c.n * Q), Q, 0, steps.q),
    p: readDelta(bytes, c.p, c.n, P, new Int16Array(c.n * P), P, 0, steps.p),
  };
}

/** macht aus dem Inhalt von core.bin die Laufzeitdaten */
export function parseCore(buffer) {
  const bytes = new Uint8Array(buffer);
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'BG01') throw new Error('core.bin ist beschädigt (falsche Kennung).');
  const size = new DataView(buffer).getUint32(4, true), head = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + size))), data = bytes.subarray(8 + size);
  if (head.version !== 2) throw new Error('core.bin passt nicht zu dieser Programmversion. Bitte die Seite neu laden.');
  const bindQ = Float32Array.from(head.bindQ), bindP = Float32Array.from(head.bindP), n = head.bones.length, clips = {}, meshes = {};
  for (const name in head.clips) clips[name] = readClip(data, head.clips[name], head.steps, 21);
  for (const name in head.meshes) {
    const m = head.meshes[name], isHead = name.startsWith('head');
    meshes[name] = m.of ? readReduced(data, m, meshes[m.of]) : readMesh(data, m, head.steps.uv);
    if (!m.of && !name.startsWith('hair')) meshes[name].uv = regionLookup(meshes[name], head.bones, isHead);
  }
  meshes.hair1_l = meshes.hair1;
  return { bones: head.bones, parent: Int8Array.from(head.parent), bindQ, bindP, inv: inverseBind(bindQ, bindP, n), rig: head.rig, clips, meshes };
}

// ---------- Laden ----------
const CORE_SIZE = 945e3;                               // ungefähr, nur für den Ladebalken
async function download(url, onProgress) {
  let res; try { res = await fetch(url); } catch { throw new Error('Keine Verbindung. Bitte Netz prüfen und neu laden.'); }
  if (!res.ok) throw new Error(`Datei fehlt auf dem Server: ${url.pathname.split('/').pop()} (${res.status})`);
  if (!res.body || !onProgress) return res.arrayBuffer();
  // Gepackt übertragen (GitHub Pages) nennt der Server nur die gepackte Größe, dann zählt die bekannte entpackte.
  const packed = res.headers.get('content-encoding'), total = !packed && +res.headers.get('content-length') || CORE_SIZE;
  const reader = res.body.getReader(), parts = []; let size = 0;
  for (;;) {
    let step; try { step = await reader.read(); } catch { throw new Error('Übertragung abgebrochen. Bitte neu laden.'); }
    if (step.done) break;
    parts.push(step.value); size += step.value.length; onProgress(Math.min(.99, size / total));
  }
  const out = new Uint8Array(size); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; }
  onProgress(1); return out.buffer;
}
/** @param {(anteil: number) => void} [onProgress] */
export const loadCore = async onProgress => parseCore(await download(new URL('core.bin', BASE), onProgress));

/** Ausweg für alte Browser: über ein <img>, von Hand gespiegelt */
const viaImage = url => new Promise((ok, no) => {
  const i = new Image();
  i.onload = () => {
    const c = document.createElement('canvas'); c.width = i.width; c.height = i.height;
    const x = c.getContext('2d'); x.scale(1, -1); x.drawImage(i, 0, -i.height); ok(c);
  };
  i.onerror = () => no(new Error('Bild lässt sich nicht lesen: ' + url.pathname.split('/').pop())); i.src = url.href;
});
// Erste Zeile = v 0: WebGL beachtet UNPACK_FLIP_Y bei ImageBitmap nicht, also hier spiegeln.
const BITMAP = { colorSpaceConversion: 'none', premultiplyAlpha: 'none', imageOrientation: 'flipY' };
/** Probe mit zwei Bildpunkten: ältere Browser übergehen imageOrientation stillschweigend */
async function bitmapFlips() {
  try {
    const two = new ImageData(new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 0, 255]), 1, 2), b = await createImageBitmap(two, BITMAP);
    const c = document.createElement('canvas'); c.width = 1; c.height = 2; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(b, 0, 0);
    return x.getImageData(0, 1, 1, 1).data[0] > 128;
  } catch { return false; }
}
let flips = null;
async function loadBitmap(url) {
  if (!await (flips ||= bitmapFlips())) return viaImage(url);
  const blob = new Blob([await download(url)], { type: 'image/webp' });
  try { return await createImageBitmap(blob, BITMAP); } catch { return viaImage(url); } // altes Safari
}
/** alle Texturen einer Stufe ('lo' | 'hi') als { name: ImageBitmap | HTMLCanvasElement }, schon gespiegelt: ohne UNPACK_FLIP_Y hochladen */
export async function loadTextures(level = 'lo', onProgress) {
  let done = 0; const out = {};
  await Promise.all(NAMES.map(async name => { out[name] = await loadBitmap(new URL(`${level}/${name}.webp`, BASE)); onProgress?.(++done / NAMES.length); }));
  return out;
}
