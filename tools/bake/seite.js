// Browserteil des Backwerkzeugs. Läuft auf einer leeren Seite im Verzeichnis der alten Version,
// benutzt deren FBX-Lader und Geometrie-Code und schickt Rohdaten sowie fertige WebP-Bilder an bake.mjs.
import * as THREE from 'three';
import { A, loadAll } from '/src/assets.js';
import { ORDER } from '/src/rig.js';

const BODIES = ['m301', 'm300'], HEADS = ['m301', 'm300', 'm026'];
const CUT = { cheer: 6 };        // länger wird dieser Clip im Spiel nie abgespielt
const ID_STEP = 16;              // Abstand der Regionsnummern im Rotkanal

const post = (name, body) => fetch('/_ablage/' + name, { method: 'POST', body });

// ---------- Skelett ----------
const FACE_BONES = {
  MJaw: 'Jaw', MBottomLip: 'Jaw', MTongue: 'Jaw', LMouthBottom: 'Jaw', RMouthBottom: 'Jaw',
  LEyeBlinkTop: 'LidTop', REyeBlinkTop: 'LidTop', LEyeBlinkBottom: 'LidBottom', REyeBlinkBottom: 'LidBottom',
  LOuterEyebrow: 'BrowOuter', ROuterEyebrow: 'BrowOuter', LInnerEyebrow: 'L_BrowInner', RInnerEyebrow: 'R_BrowInner',
  LCheek: 'Cheek', RCheek: 'Cheek', MUpperLip: 'LipTop', LUpperlip: 'LipTop', RUpperlip: 'LipTop',
  LMouthCorner: 'L_MouthCorner', RMouthCorner: 'R_MouthCorner',
};
const short = name => name.replace('Bip01_', '');
const BONES = [...ORDER.map(short), ...new Set(Object.values(FACE_BONES))];

/** Knochen, die sich nie eigenständig bewegen, gehen in ihrem bewegten Vorfahren auf */
function targetBone(bone) {
  for (let b = bone; b; b = b.parent) {
    const n = short(b.name);
    if (FACE_BONES[n]) return BONES.indexOf(FACE_BONES[n]);
    if (BONES.includes(n)) return BONES.indexOf(n);
  }
  return 0;
}

const skinnedMesh = root => { let m; root.traverse(o => { if (o.isSkinnedMesh) m = o; }); return m; };

function skeletonData() {
  const { root } = A.templates.m301m301, node = {};
  root.updateMatrixWorld(true); root.traverse(o => { node[short(o.name)] ??= o; });
  const inv = root.matrixWorld.clone().invert(), at = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  const place = name => { new THREE.Matrix4().multiplyMatrices(inv, node[name].matrixWorld).decompose(at, q, s); return [at.toArray(), q.toArray()]; };
  const head = place('Head')[1], bindP = [], bindQ = [], parent = [];
  for (const n of ORDER.map(short)) {
    const [p, r] = place(n), up = node[n].parent;
    bindP.push(...p); bindQ.push(...r); parent.push(ORDER.indexOf(up?.name));
  }
  for (const n of BONES.slice(ORDER.length)) { // Gesicht: Lage aus den Quellknochen gemittelt, Achsen wie der Kopf
    const from = n === 'Jaw' ? ['MJaw'] : Object.keys(FACE_BONES).filter(k => FACE_BONES[k] === n), sum = [0, 0, 0];
    for (const f of from) place(f)[0].forEach((v, i) => { sum[i] += v / from.length; });
    bindP.push(...sum); bindQ.push(...head); parent.push(BONES.indexOf('Head'));
  }
  return { bones: BONES, parent, bindP, bindQ, toes: ['L_Toe0', 'R_Toe0'].map(n => place(n)[0]) };
}

// ---------- Netze ----------
/** eine Materialgruppe als eigenes Netz, Finger gekrümmt, Knochen zusammengefasst, Bindungsraum in cm */
function part(template, group) {
  const { root } = template, mesh = skinnedMesh(root), g = mesh.geometry, at = g.attributes, { start, count } = g.groups[group];
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert(), bones = mesh.skeleton.bones;
  const pose = bones.map((b, i) => new THREE.Matrix4().multiplyMatrices(inv, b.matrixWorld).multiply(mesh.skeleton.boneInverses[i]));
  const target = bones.map(targetBone), seen = new Map(), out = { pos: [], nor: [], uv: [], bone: [], weight: [], idx: [] };
  const v = new THREE.Vector3(), n = new THREE.Vector3(), t = new THREE.Vector3(), P = new THREE.Vector3(), N = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(mesh.bindMatrix);
  for (let i = start; i < start + count; i++) {
    const s = g.index.getX(i);
    if (!seen.has(s)) {
      seen.set(s, seen.size);
      v.fromBufferAttribute(at.position, s).applyMatrix4(mesh.bindMatrix); n.fromBufferAttribute(at.normal, s).applyMatrix3(nm);
      P.set(0, 0, 0); N.set(0, 0, 0); const sum = {}; let total = 0;
      for (let c = 0; c < 4; c++) {
        const w = at.skinWeight.getComponent(s, c), b = at.skinIndex.getComponent(s, c); if (w <= 0) continue;
        P.addScaledVector(t.copy(v).applyMatrix4(pose[b]), w); N.addScaledVector(t.copy(n).transformDirection(pose[b]), w);
        sum[target[b]] = (sum[target[b]] || 0) + w; total += w;
      }
      P.divideScalar(total); N.normalize();
      const list = Object.entries(sum).sort((a, b) => b[1] - a[1]);
      out.pos.push(P.x, P.y, P.z); out.nor.push(N.x, N.y, N.z); out.uv.push(at.uv.getX(s), at.uv.getY(s));
      for (let c = 0; c < 4; c++) { out.bone.push(list[c] ? +list[c][0] : 0); out.weight.push(list[c] ? list[c][1] / total : 0); }
    }
    out.idx.push(seen.get(s));
  }
  return out;
}

// ---------- Clips ----------
/** jedes Quellbild und die Mitte dazwischen; clips.mjs dünnt danach aus */
function sampleClip(clip, dur) {
  const keys = clip.tracks[0].times.length, n = Math.round((keys - 1) * dur / clip.duration) * 2 + 1, tracks = {}, still = clip.tracks.every(t => { const s = t.getValueSize(); return t.values.every((x, i) => Math.abs(x - t.values[i % s]) < 1e-5); });
  for (const t of clip.tracks) {
    const f = t.createInterpolant(new Float32Array(t.getValueSize())), list = [];
    for (let i = 0; i < (still ? 2 : n); i++) list.push(...f.evaluate(Math.min(dur, dur * i / ((still ? 2 : n) - 1))));
    const [bone, prop] = t.name.split('.'); (tracks[short(bone)] ??= {})[prop === 'position' ? 'p' : 'q'] = list;
  }
  return { dur, n: still ? 2 : n, stride: clip.stride || undefined, tracks };
}

// ---------- Texturen ----------
const canvas = (w, h = w) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d', { willReadFrequently: true })]; };
const loadImage = u => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = u; });
const pixels = (img, S) => { const [c, x] = canvas(S); x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, S, S); return [c, x, x.getImageData(0, 0, S, S)]; };

export const ID = { rest: 0, shirt: 1, sleeve: 2, trim: 3, shorts: 4, shortsTrim: 5, socks: 6, sockTop: 7, sockStripe: 8, boot: 9, skinLeg: 10, skinArm: 11, cuff: 12, glove: 13, restLeg: 14, restArm: 15 };
const GREY = 1.6;                // hellster Stoffwert, auf 255 abgebildet

/** Region eines Bildpunkts und seine Stoffhelligkeit; Koordinaten im 700er Raster, Regeln aus kitBase() der Version 1 */
function region(X, Y, r, g, b, yMax, white, out) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), sat = mx ? (mx - mn) / mx : 0, lum = (r * .3 + g * .59 + b * .11) / 255, side = X < 205 || X > 495;
  const skin = (side && ((Y > 138 && Y < 224) || Y > 398) || X < 180 && Y > 398) && sat > .2 && sat < .8 && r > 45 && r > b;
  out.sh = -1;
  if (skin) { out.id = Y < 300 ? ID.skinLeg : Y > 583 ? ID.glove : Y > 572 ? ID.cuff : ID.skinArm; return; }
  const wipe = X > 278 && X < 422 && ((Y > 385 && Y < 478) || (Y > 125 && Y < 292)), label = (X > 100 && X < 136 && Y > 98 && Y < 136) || (X > 566 && X < 596 && Y > 126 && Y < 135);
  const dx = Math.abs(X - 350), shoulder = Y > 205 && Y < 440 && dx > (Y > 313 ? 26 + (Y - 311) * .59 : 32 + (315 - Y) * .67);
  let trim = !wipe && sat > .72 && r > 90, id = 0;
  if ((shoulder && dx > 86 || Y > 205 && Y < 250 && dx > 76) && dx < 150) trim = false;
  if (X > (Y > 590 ? 242 : 226) && X < (Y > 590 ? 458 : 474) && Y < yMax && !(X < 262 && Y > 205 && Y < 440 && trim)) {
    id = trim ? ID.trim : Y > 205 && Y < 440 && (shoulder || X < 262 || X > 438) ? ID.sleeve : ID.shirt;
  } else if (X > 180 && X < 520 && Y > 200 && Y < 442) id = trim ? ID.trim : ID.sleeve;
  else if (side && Y < 148) id = trim ? ID.shortsTrim : ID.shorts;
  else if (side && Y > 214 && Y < 404) id = Y > 238 && Y < 262 ? ID.sockTop : trim ? ID.sockStripe : ID.socks;
  if (id) {
    let sh = lum > .62 ? .5 + lum * .58 : lum < .24 ? .82 + lum * 1.1 : .97; sh = Math.min(1.08, sh);
    if (mx < 3) sh = .9; if (wipe) sh = .97; if (label) sh = .95;
    out.id = id; out.sh = sh; return;
  }
  const boot = Y > 578 && (X > 142 && X < 294 || X > 426 && X < 578);
  if (boot && mx >= 5 && sat <= .2 && (white || lum <= .72)) { out.id = ID.boot; out.sh = white ? .1 + mx / 255 * .95 : .5 + mx / 255 * 1.5; return; }
  out.id = side && Y < 404 ? ID.restLeg : side && Y < 600 ? ID.restArm : ID.rest;
}

/** Farbtextur (Haut natürlich, Stoff grau) und Maske in voller Quellauflösung */
function paintBody(k) {
  const S = 2048, [c, x, im] = pixels(A.img[k + '_body'], S), d = im.data, [m, y] = canvas(S), mask = y.createImageData(S, S), M = mask.data, o = { id: 0, sh: 0 }, f = 700 / S;
  for (let j = 0, p = 0; j < S; j++) for (let i = 0; i < S; i++, p += 4) {
    region(i * f, j * f, d[p], d[p + 1], d[p + 2], k === 'm301' ? 592 : 642, k === 'm301', o);
    if (o.sh >= 0) d[p] = d[p + 1] = d[p + 2] = o.sh / GREY * 255;
    M[p] = o.id; M[p + 1] = o.id >= ID.skinLeg && o.id <= ID.glove ? 255 : 0; M[p + 3] = 255;
  }
  x.putImageData(im, 0, 0); y.putImageData(mask, 0, 0); return { color: c, mask: M, S };
}

/** Maske verkleinern: je Block gewinnt die häufigste Region, danach verschwinden einzelne Fehlpunkte */
function shrinkMask({ mask, S }, T) {
  const k = S / T, count = new Uint16Array(16), ids = new Uint8Array(T * T), vote = () => { let b = 0; for (let i = 1; i < 16; i++) if (count[i] > count[b]) b = i; return b; };
  for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) {
    count.fill(0); for (let y = 0; y < k; y++) for (let x = 0; x < k; x++) count[mask[((j * k + y) * S + i * k + x) * 4]]++;
    ids[j * T + i] = vote();
  }
  const clean = new Uint8Array(ids);
  for (let j = 1; j < T - 1; j++) for (let i = 1; i < T - 1; i++) {
    count.fill(0); for (let y = -1; y < 2; y++) for (let x = -1; x < 2; x++) count[ids[(j + y) * T + i + x]]++;
    if (count[ids[j * T + i]] < 3) clean[j * T + i] = vote();
  }
  const [c, x] = canvas(T), im = x.createImageData(T, T);
  clean.forEach((id, i) => { im.data.set([id * ID_STEP + 8, id >= ID.skinLeg && id <= ID.glove ? 255 : 0, 0, 255], i * 4); });
  x.putImageData(im, 0, 0); return c;
}

const scaled = (img, T) => { // schrittweise halbieren, damit nichts flimmert
  let S = img.width, src = img; while (S > T) { S = Math.max(T, S >> 1); const [c, x] = canvas(S); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, S, S); src = c; }
  if (src === img) { const [c, x] = canvas(T); x.drawImage(img, 0, 0, T, T); return c; } return src;
};

/** Haarstreifen: Farbe über den Rand hinaus verlängern, Deckkraft nie 0 (sonst löscht die Leinwand die Farbe) */
function hairTexture(img, T) {
  const [, , im] = pixels(img, T), d = im.data, [c, x] = canvas(T); let known = new Uint8Array(T * T);
  for (let i = 0; i < T * T; i++) known[i] = d[i * 4 + 3] > 90 ? 1 : 0;
  for (let pass = 0; pass < 24; pass++) {
    const next = new Uint8Array(known);
    for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) {
      const p = j * T + i; if (known[p]) continue; let r = 0, g = 0, b = 0, n = 0;
      for (let y = -1; y < 2; y++) for (let q = -1; q < 2; q++) { const s = ((j + y + T) % T) * T + (i + q + T) % T; if (known[s]) { r += d[s * 4]; g += d[s * 4 + 1]; b += d[s * 4 + 2]; n++; } }
      if (n) { d[p * 4] = r / n; d[p * 4 + 1] = g / n; d[p * 4 + 2] = b / n; next[p] = 1; }
    } known = next;
  }
  for (let i = 0; i < T * T; i++) { if (!known[i]) d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 24; d[i * 4 + 3] = Math.max(24, d[i * 4 + 3]); }
  x.putImageData(im, 0, 0); return c;
}

const lin = v => (v / 255) ** 2.2;
/** mittlere Hautfarbe (linear), damit jeder Kopf zu jedem Körper passt; Auswahl wie skinMean() der Version 1 */
function skinMean(k, isHead) {
  const n = 256, [, , im] = pixels(A.img[k + (isHead ? '_head' : '_body')], n), d = im.data, L = [];
  const add = (i, j) => { const p = (j * n + i) * 4, r = d[p], g = d[p + 1], b = d[p + 2]; if (r > 50 && r > g && g > b * .8 && (r - b) / r > .15 && (r - b) / r < .75) L.push([lin(r), lin(g), lin(b)]); };
  if (isHead) { for (const [u, v, X, y, z] of A.templates['m301' + k].uv.face) if (y > 157 && y < 167 && Math.abs(X) > 1.5 && Math.abs(X) < 6 && z > 7) add(Math.min(n - 1, u * n | 0), Math.min(n - 1, (1 - v) * n | 0)); }
  else for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const X = i / n * 700, Y = j / n * 700; if ((X < 195 || X > 505) && ((Y > 145 && Y < 215) || (Y > 420 && Y < 560))) add(i, j); }
  L.sort((a, b) => a[0] - b[0]); const M = L.slice(L.length * .2 | 0, Math.max(1, L.length * .9 | 0)); return [0, 1, 2].map(q => M.reduce((s, v) => s + v[q], 0) / M.length);
}

async function save(level, name, c, quality) {
  const blob = await new Promise(r => c.toBlob(r, 'image/webp', quality)); if (blob.type !== 'image/webp') throw new Error('Dieser Browser schreibt kein WebP');
  await post(`${level}/${name}.webp`, blob);
}

export async function textures(Q) {
  const normal = {}; for (const k of HEADS) for (const p of ['body', 'head']) if (p === 'head' || BODIES.includes(k)) normal[k + p] = await loadImage(`/assets/tex/${k}_${p}_normal.jpg`);
  const hair = await loadImage('/assets/tex/m300_opacity_color.png'), grass = await loadImage('/assets/tex/Grass004_1K-JPG_Color.jpg'), grassN = await loadImage('/assets/tex/Grass004_1K-JPG_NormalGL.jpg'), body = BODIES.map(paintBody);
  for (const [level, q] of Object.entries(Q)) {
    for (let i = 0; i < 2; i++) {
      await save(level, 'body' + i, scaled(body[i].color, q.size), q.body); await save(level, `body${i}_m`, shrinkMask(body[i], q.mask), 1);
      await save(level, `body${i}_n`, scaled(normal[BODIES[i] + 'body'], q.normal), q.bodyN);
    }
    for (let i = 0; i < 3; i++) { await save(level, 'head' + i, scaled(A.img[HEADS[i] + '_head'], q.size), q.head); await save(level, `head${i}_n`, scaled(normal[HEADS[i] + 'head'], q.normal), q.headN); }
    await save(level, 'hair1', hairTexture(hair, q.hairSize), q.hair);
    await save(level, 'grass', scaled(grass, q.grassSize), q.grass); await save(level, 'grass_n', scaled(grassN, q.grassSize), q.grassN);
  }
}

export async function geometry() {
  const T = A.templates, clips = {};
  for (const k in A.clips) clips[k] = sampleClip(A.clips[k], Math.min(A.clips[k].duration, CUT[k] || 1e9));
  const data = {
    skeleton: skeletonData(), clips,
    meshes: { body0: part(T.m301m301, 0), body1: part(T.m300m300, 0), head0: part(T.m301m301, 1), head1: part(T.m301m300, 1), head2: part(T.m301m026, 1), hair1: part(T.m301m300, 2) },
    skin: { body: BODIES.map(k => skinMean(k, false)), head: HEADS.map(k => skinMean(k, true)) },
  };
  await post('roh.json', JSON.stringify(data));
}

export const load = () => loadAll(() => { });
