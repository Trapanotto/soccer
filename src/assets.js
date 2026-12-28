import * as THREE from 'three';
import { WX } from './weather.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { initRig, initFace, curlFingers, cleanMocap } from './rig.js';
import { makeClips } from './clips.js';

export const A = { clips: {}, tex: {}, img: {}, heads: ['m301', 'm300', 'm026'] };
const MODELS = { m301: 'Sports_Male_02', m300: 'Sports_Male_03', m026: 'Sports_Male_04' };
const MOCAP = { idle: 'idle_neutral_01', idle2: 'idle_neutral_02', walk: 'walk_neutral', jog: 'run_slow_01', run: 'run_neutral', sprint: 'run_fast_01', limpRun: 'run_injured', limpWalk: 'walk_bruised', cheer: 'cheer_01', cheer2: 'cheer_03' };
const S = 1024;

export async function loadAll(onProgress) {
  let done = 0, total = 0;
  const track = p => { total++; return p.then(r => { onProgress(++done / total); return r; }); };
  // FBX textures are assigned by hand, so stop the loader from requesting the (absent) originals.
  const mgr = new THREE.LoadingManager(); mgr.setURLModifier(u => /\.(tga|png|jpe?g|bmp|tif)$/i.test(u) ? 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==' : u);
  const fbx = new FBXLoader(mgr), tl = new THREE.TextureLoader();
  const image = u => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('Bild fehlt: ' + u)); i.src = u; });
  const models = {}, jobs = [];
  for (const k in MODELS) {
    jobs.push(track(fbx.loadAsync(`assets/models/${MODELS[k]}.fbx`)).then(o => models[k] = o));
    for (const p of ['body', 'head']) {
      jobs.push(track(image(`assets/tex/${k}_${p}_color.jpg`)).then(i => A.img[`${k}_${p}`] = i));
      jobs.push(track(tl.loadAsync(`assets/tex/${k}_${p}_normal.jpg`)).then(t => { t.anisotropy = 4; t.wrapS = t.wrapT = THREE.RepeatWrapping; A.tex[`${k}_${p}_n`] = t; }));
    }
  }
  jobs.push(track(tl.loadAsync('assets/tex/m300_opacity_color.png')).then(t => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.wrapS = t.wrapT = THREE.RepeatWrapping; A.tex.hair = t; }));
  for (const [k, f] of [['grassC', 'Color'], ['grassN', 'NormalGL'], ['grassR', 'Roughness']])
    jobs.push(track(tl.loadAsync(`assets/tex/Grass004_1K-JPG_${f}.jpg`)).then(t => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 16; if (f === 'Color') t.colorSpace = THREE.SRGBColorSpace; A.tex[k] = t; }));
  jobs.push(track(new HDRLoader().loadAsync('assets/tex/stadium_01_2k.hdr')).then(t => { t.mapping = THREE.EquirectangularReflectionMapping; A.tex.hdr = t; }));
  for (const k in MOCAP) jobs.push(track(fbx.loadAsync(`assets/anim/m_${MOCAP[k]}.max.fbx`)).then(o => { A.clips[k] = cleanMocap(o.animations[0], k); }));
  await Promise.all(jobs);

  initRig(models.m301); initFace(models.m301); for (const k in models) curlFingers(models[k]);
  Object.assign(A.clips, makeClips());
  buildModels(models);
}

// ---------- geometry: any head on the kit body ----------
const REGION = [[/Head|Jaw|Eye|Brow|Lip|Mouth|Nose|Cheek|Masseter|Caninus|Tongue|Neck/i, 'head'], [/L_(UpperArm|Forearm|Hand|Finger|Clav)/, 'larm'], [/R_(UpperArm|Forearm|Hand|Finger|Clav)/, 'rarm'], [/L_(Calf|Foot|Toe)/, 'lshin'], [/R_(Calf|Foot|Toe)/, 'rshin'], [/L_Thigh/, 'lthigh'], [/R_Thigh/, 'rthigh'], [/./, 'torso']];
/** curved subdivision (Phong tessellation) of the kit body where its polygons show: want(position in cm, bone name) picks the vertices, only edges between picked ones are split, so no cracks open */
function refine(g, M, names, want, al = .3) {
  const at = g.attributes, P = at.position, n0 = g.groups[0].count, ix = g.index.array, v = new THREE.Vector3(), q = new THREE.Vector3(), key = [], on = [], N = {}, out = {}, mids = {}, idx = []; let n = P.count;
  for (let i = 0; i < n; i++) { v.fromBufferAttribute(P, i); const k = key[i] = v.toArray().map(c => Math.round(c * 50)).join(); (N[k] ??= new THREE.Vector3()).add(q.fromBufferAttribute(at.normal, i)); let b = 0, w = -1; for (let c = 0; c < 4; c++) if (at.skinWeight.getComponent(i, c) > w) { w = at.skinWeight.getComponent(i, c); b = at.skinIndex.getComponent(i, c); } on[i] = want(v.applyMatrix4(M), names[b]); }
  for (const k in N) N[k].normalize(); for (const k in at) out[k] = Array.from(at[k].array);
  const A3 = new THREE.Vector3(), B3 = new THREE.Vector3(), m3 = new THREE.Vector3(), mid = (a, b) => {
    const e = a < b ? a + '_' + b : b + '_' + a; if (mids[e] !== undefined) return mids[e]; A3.fromBufferAttribute(P, a); B3.fromBufferAttribute(P, b); m3.addVectors(A3, B3).multiplyScalar(.5); const na = N[key[a]], nb = N[key[b]], da = m3.clone().sub(A3).dot(na), db = m3.clone().sub(B3).dot(nb); m3.addScaledVector(na, -da * al).addScaledVector(nb, -db * al); out.position.push(m3.x, m3.y, m3.z);
    v.fromBufferAttribute(at.normal, a).add(q.fromBufferAttribute(at.normal, b)).normalize(); out.normal.push(v.x, v.y, v.z); out.uv.push((at.uv.getX(a) + at.uv.getX(b)) / 2, (at.uv.getY(a) + at.uv.getY(b)) / 2);
    const W = {}; for (const i of [a, b]) for (let c = 0; c < 4; c++) { const w = at.skinWeight.getComponent(i, c); if (w > 0) W[at.skinIndex.getComponent(i, c)] = (W[at.skinIndex.getComponent(i, c)] || 0) + w; } const L = Object.entries(W).sort((x, y) => y[1] - x[1]).slice(0, 4), s = L.reduce((x, y) => x + y[1], 0); for (let c = 0; c < 4; c++) { out.skinIndex.push(L[c] ? +L[c][0] : 0); out.skinWeight.push(L[c] ? L[c][1] / s : 0); } return mids[e] = n++; };
  for (let t = 0; t < n0; t += 3) { let a = ix[t], b = ix[t + 1], c = ix[t + 2]; for (let r = 0; r < 3 && !(on[a] && on[b]); r++) [a, b, c] = [b, c, a]; if (!(on[a] && on[b])) { idx.push(a, b, c); continue; } const ab = mid(a, b); if (!on[c]) { idx.push(a, ab, c, ab, b, c); continue; } const bc = mid(b, c), ca = mid(c, a); idx.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca); }
  const d = idx.length - n0, r = new THREE.BufferGeometry(); for (let i = n0; i < ix.length; i++) idx.push(ix[i]); for (const k in at) r.setAttribute(k, new THREE.BufferAttribute(new at[k].array.constructor(out[k]), at[k].itemSize)); r.setIndex(idx); r.groups = g.groups.map((o, i) => i ? { ...o, start: o.start + d } : { ...o, count: o.count + d }); return r;
}
const ROUND = (p, b) => /Clavicle|UpperArm/.test(b) || p.y > 118 || p.y > 36 && p.y < 52, RIM = (p, b) => p.y > 40.5 && p.y < 45.5 && /Calf|Thigh/.test(b); // shoulders, sleeves, collar, sock tops; the sock rim twice
// a small skin plug that closes the gap between collar and neck when head and body come from different models
function withNeck(part, bone, M) { // M: raw geometry space -> model space (cm, y up)
  const inv = M.clone().invert(), nm = new THREE.Matrix3().getNormalMatrix(inv), q = new THREE.Vector3();
  const g = new THREE.CylinderGeometry(5.1, 7, 9.5, 18, 1, false).toNonIndexed(), n = g.attributes.position.count, src = part.out, P = src.position; let best = 0, bd = 1e9;
  for (let i = 0; i < part.n; i++) { q.fromBufferAttribute(P, i).applyMatrix4(M); const d = Math.hypot(q.x - 4, q.y - 160, q.z - 9); if (d < bd) { bd = d; best = i; } }
  g.translate(0, 149.2, -.9); g.attributes.position.applyMatrix4(inv); g.attributes.normal.applyNormalMatrix(nm); const add = { position: g.attributes.position.array, normal: g.attributes.normal.array, uv: new Float32Array(n * 2), skinIndex: new Uint16Array(n * 4), skinWeight: new Float32Array(n * 4) };
  for (let i = 0; i < n; i++) { add.uv[i * 2] = src.uv.getX(best); add.uv[i * 2 + 1] = src.uv.getY(best); add.skinIndex[i * 4] = bone; add.skinWeight[i * 4] = 1; }
  const out = {}; for (const k in src) { const a = src[k].array, b = add[k], c = new a.constructor(a.length + b.length); c.set(a); c.set(b, a.length); out[k] = new THREE.BufferAttribute(c, src[k].itemSize); } return { out, n: part.n + n };
}
function buildModels(models) {
  A.templates = {};
  const mesh = {}; for (const k in models) models[k].traverse(o => { if (o.isSkinnedMesh) mesh[k] = o; });
  const pick = (k, mats, remap) => {
    const g = mesh[k].geometry, src = g.attributes, idx = [], out = {};
    for (const gr of g.groups) if (mats.includes(gr.materialIndex)) for (let i = gr.start; i < gr.start + gr.count; i++) idx.push(i);
    for (const n of ['position', 'normal', 'uv', 'skinIndex', 'skinWeight']) {
      const a = src[n], arr = n === 'skinIndex' ? new Uint16Array(idx.length * 4) : new Float32Array(idx.length * a.itemSize);
      idx.forEach((s, d) => { for (let c = 0; c < a.itemSize; c++) { let v = a.array[s * a.itemSize + c]; if (n === 'skinIndex') v = remap[v] ?? 0; arr[d * a.itemSize + c] = v; } });
      out[n] = new THREE.BufferAttribute(arr, a.itemSize);
    }
    return { out, n: idx.length };
  };
  for (const body of ['m301', 'm300']) for (const head of A.heads) {
    const names = mesh[body].skeleton.bones.map(b => b.name);
    const rm = k => mesh[k].skeleton.bones.map(b => Math.max(0, names.indexOf(b.name)));
    const parts = [pick(body, [0], rm(body)), pick(head, [1], rm(head))];
    if (head === 'm300') parts.push(pick(head, [2], rm(head)));
    models[body].updateMatrixWorld(true); const M = mesh[body].bindMatrix.clone(), Mh = mesh[head].bindMatrix; if (head !== body) for (let i = 1; i < parts.length; i++) parts[i].out.position.applyMatrix4(new THREE.Matrix4().multiplyMatrices(M.clone().invert(), Mh)); parts[1] = withNeck(parts[1], names.indexOf('Bip01_Neck'), M);
    let g = new THREE.BufferGeometry(), off = 0;
    for (const n in parts[0].out) {
      const it = parts[0].out[n].itemSize, tot = parts.reduce((s, p) => s + p.n, 0), arr = n === 'skinIndex' ? new Uint16Array(tot * it) : new Float32Array(tot * it);
      let o = 0; for (const p of parts) { arr.set(p.out[n].array, o); o += p.n * it; }
      g.setAttribute(n, new THREE.BufferAttribute(arr, it));
    }
    parts.forEach((p, i) => { g.addGroup(off, p.n, i); off += p.n; });
    const groups = g.groups.slice(); g = mergeVertices(g, 1e-4); g.groups = groups; g = refine(g, M, names, ROUND); g = refine(g, M, names, RIM, .5);
    // UV lookup per body region, for painting blood where the hit landed
    const uv = {}, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, U = g.attributes.uv, pos = g.attributes.position, headVerts = new Set(), mp = new THREE.Vector3();
    for (let i = g.groups[1].start; i < g.index.count; i++) headVerts.add(g.index.getX(i));
    for (let i = 0; i < U.count; i++) {
      mp.fromBufferAttribute(pos, i).applyMatrix4(M); let b = 0, w = -1; for (let c = 0; c < 4; c++) if (sw.getComponent(i, c) > w) { w = sw.getComponent(i, c); b = si.getComponent(i, c); }
      let r = REGION.find(([re]) => re.test(names[b]))[1];
      if (headVerts.has(i)) { if (mp.z < 6 || mp.y < 154 || mp.y > 175) continue; r = 'face'; } else if (r === 'head') r = 'torso';
      if (r === 'torso' && mp.y < 96) r = 'hips'; (uv[r] ??= []).push([U.getX(i), U.getY(i), mp.x, mp.y, mp.z]);
    }
    const root = cloneSkinned(models[body]); const kill = [];
    root.traverse(o => { if (o.isLight) kill.push(o); if (o.isSkinnedMesh) { o.geometry = g; o.castShadow = o.receiveShadow = true; o.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 80, 0), 220); o.boundingBox = new THREE.Box3(new THREE.Vector3(-220, -120, -220), new THREE.Vector3(220, 260, 220)); } });
    kill.forEach(o => o.removeFromParent());
    A.templates[body + head] = { root, uv, body, head };
  }
}

// ---------- kits ----------
const cv = (w, h = w) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
export const TONES = [[1, 1, 1], [.9, .84, .78], [.7, .58, .5], [.57, .45, .38], [1.05, .98, .93]];
const cache = {};
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
// average skin colour (linear) of a head's cheeks / a body's bare skin, so any combination matches
const lin = v => (v / 255) ** 2.2, skin = {};
function skinMean(k, isHead) {
  const key = k + isHead; if (skin[key]) return skin[key]; const n = 256, c = cv(n), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(A.img[k + (isHead ? '_head' : '_body')], 0, 0, n, n); const d = x.getImageData(0, 0, n, n).data, L = [];
  const add = (i, j) => { const p = (j * n + i) * 4, r = d[p], g = d[p + 1], b = d[p + 2]; if (r > 50 && r > g && g > b * .8 && (r - b) / r > .15 && (r - b) / r < .75) L.push([lin(r), lin(g), lin(b)]); };
  if (isHead) { const uv = A.templates['m301' + k].uv.face; for (const [u, v, X, y, z] of uv) if (y > 157 && y < 167 && Math.abs(X) > 1.5 && Math.abs(X) < 6 && z > 7) add(Math.min(n - 1, ((u % 1 + 1) % 1) * n | 0), Math.min(n - 1, (1 - (v % 1 + 1) % 1) * n | 0)); }
  else for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const X = i / n * 700, Y = j / n * 700; if ((X < 195 || X > 505) && ((Y > 145 && Y < 215) || (Y > 420 && Y < 560))) add(i, j); }
  L.sort((a, b) => a[0] - b[0]); const M = L.slice(L.length * .2 | 0, Math.max(1, L.length * .9 | 0)), m = [0, 1, 2].map(q => M.reduce((s, v) => s + v[q], 0) / M.length); return skin[key] = m;
}
const kitOf = {};
/** forget the painted kits of clubs that are not playing */
export function dropKits(keep) { for (const k in kitOf) if (/^[cg]\d/.test(kitOf[k]) && !keep.includes(kitOf[k])) { delete cache[k]; delete kitOf[k]; } }
function kitBase(body, kit, tone, head, S) {
  const key = body + kit.id + tone + head + S; kitOf[key] = kit.id; if (cache[key]) return cache[key]; const hm = skinMean(head, true), bm = skinMean(body, false), K = [0, 1, 2].map(i => Math.min(1.7, Math.max(.3, (hm[i] / bm[i]) ** (1 / 2.2))));
  const c = cv(S), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(A.img[body + '_body'], 0, 0, S, S);
  const im = x.getImageData(0, 0, S, S), d = im.data, k = 700 / S, T = TONES[tone].map((v, i) => v * K[i]), jacket = kit.civil && hex(kit.jacket || kit.shirt);
  const shirt = hex(kit.shirt), alt = hex(kit.alt), sleeve = hex(kit.sleeve || kit.shirt), trim = hex(kit.trim), shorts = hex(kit.shorts), socks = hex(kit.socks), yMax = body === 'm301' ? 592 : 642;
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const p = (j * S + i) * 4, X = i * k, Y = j * k, r = d[p], g = d[p + 1], b = d[p + 2], mx = Math.max(r, g, b), sat = mx ? (mx - Math.min(r, g, b)) / mx : 0, lum = (r * .3 + g * .59 + b * .11) / 255;
    const side = X < 205 || X > 495;
    const isSkin = (side && ((Y > 138 && Y < 224) || Y > 398) || X < 180 && Y > 398) && sat > .2 && sat < .8 && r > 45 && r > b;
    if (kit.civil && side) { const leg = Y < 404, boot = Y > 600 && X > 150 && X < 550; if (leg || (kit.jacket && Y < 585) || boot) { const q = boot ? [26, 24, 24] : leg ? shorts : jacket, sh = .8 + lum * .3; d[p] = q[0] * sh; d[p + 1] = q[1] * sh; d[p + 2] = q[2] * sh; continue; } }
    if (isSkin && kit.long && Y > 398) { const gl = Y > 583, q = gl ? hex((X * 1.3 + Y) % 46 < 9 || Y > 668 ? kit.glove2 : kit.glove) : (Y > 572 ? trim : sleeve), z = .62 + lum * .62; d[p] = Math.min(255, q[0] * z); d[p + 1] = Math.min(255, q[1] * z); d[p + 2] = Math.min(255, q[2] * z); continue; } // keepers: long sleeves and gloves
    if (isSkin) { d[p] = Math.min(255, r * T[0]); d[p + 1] = Math.min(255, g * T[1]); d[p + 2] = Math.min(255, b * T[2]); continue; }
    const wipe = X > 278 && X < 422 && ((Y > 385 && Y < 478) || (Y > 125 && Y < 292)); let col = null, isTrim = !wipe && sat > .72 && r > 90; const dx = Math.abs(X - 350), shoulder = Y > 205 && Y < 440 && dx > (Y > 313 ? 26 + (Y - 311) * .59 : 32 + (315 - Y) * .67); if ((shoulder && dx > 86 || Y > 205 && Y < 250 && dx > 76) && dx < 150) isTrim = false; // the pattern ends at the yoke, no loose scraps under the arm
    if (X > (Y > 590 ? 242 : 226) && X < (Y > 590 ? 458 : 474) && Y < yMax && !(X < 262 && Y > 205 && Y < 440 && isTrim)) {
      const s = kit.pattern === 'stripes' ? Math.floor((X - 350 + 12) / 24) % 2 !== 0 : kit.pattern === 'pin' ? Math.abs(((X - 350) % 30 + 30) % 30 - 15) < 1.3 : kit.pattern === 'hoop' ? (Y > 470 && Y < 520) || (Y > 130 && Y < 175 && 0) : kit.pattern === 'sash' ? Math.abs((X - 350) + (Y - 480) * .8) < 26 && Y > 340 : false;
      col = s ? alt : shirt; if (isTrim) col = trim; if (Y > 205 && Y < 440 && (shoulder || X < 262 || X > 438)) col = isTrim ? trim : sleeve;
    } else if (X > 180 && X < 520 && Y > 200 && Y < 442) col = isTrim ? trim : sleeve;
    else if (side && Y < 148) col = isTrim ? trim : shorts;
    else if (side && Y > 214 && Y < 404) col = (Y > 238 && Y < 262) ? trim : isTrim ? sleeve : socks;
    if (!col) continue;
    let sh = lum > .62 ? .5 + lum * .58 : lum < .24 ? .82 + lum * 1.1 : .97; sh = Math.min(1.08, sh);
    if (mx < 3) sh = .9;
    if (wipe) sh = .97; // wipe the original sponsor and number
    d[p] = col[0] * sh; d[p + 1] = col[1] * sh; d[p + 2] = col[2] * sh;
  }
  x.putImageData(im, 0, 0); if (S <= 1024) return cache[key] = c;
  const o = cv(1024), y = o.getContext('2d'); y.imageSmoothingQuality = 'high'; y.drawImage(c, 0, 0, 1024, 1024); return cache[key] = o; // painted at 2048, kept at the size it is used
}
const HAIR = { black: [70, 64, 62], blond: [255, 205, 118], red: [205, 92, 38], grey: [190, 188, 184] };
function headBase(head, tone, hair = '', beard = 0) {
  const key = 'h' + head + tone + hair + beard; if (cache[key]) return cache[key];
  const c = cv(S), x = c.getContext('2d'); x.drawImage(A.img[head + '_head'], 0, 0, S, S);
  const T = TONES[tone]; x.globalCompositeOperation = 'multiply'; x.fillStyle = `rgb(${T.map(v => Math.min(255, v * 255) | 0)})`; x.fillRect(0, 0, S, S); x.globalCompositeOperation = 'source-over'; const k = S / 700, H = HAIR[hair];
  if (H) { const im = x.getImageData(0, 0, S, 420 * k | 0), d = im.data, w = S; for (let p = 0; p < d.length; p += 4) { const i = (p >> 2) % w / k, j = ((p >> 2) / w | 0) / k; if (i > 285 && i < 415 && j > 178 && j < 330) continue; const l = (d[p] * .3 + d[p + 1] * .59 + d[p + 2] * .11) / 255, sat = (d[p] - d[p + 2]) / (d[p] || 1), h = Math.max(0, Math.min(1, (.34 - l) / .1)) * (j < 330 ? 1 : 0); if (h <= 0 || sat > .75) continue; const g = hair === 'black' ? l * 1.1 : Math.min(1, .1 + l * 2.7); for (let q = 0; q < 3; q++) d[p + q] += (H[q] * g - d[p + q]) * h; } x.putImageData(im, 0, 0); }
  if (beard) { // stubble (1) or full beard (2), hair by hair
    const col = H && hair !== 'black' ? H.map(v => v * .5 | 0) : [34, 25, 20]; x.lineCap = 'round'; for (let i = 0; i < (beard > 1 ? 15000 : 7000); i++) { const px = 215 + Math.random() * 270, py = 246 + Math.random() * 118, ux = (px - 350) / 128, edge = Math.abs(ux) > .82 ? 215 : 262 + (1 - Math.abs(ux)) * 18, mouth = Math.hypot((px - 350) / 36, (py - 282) / 11) < 1, lip = Math.abs(px - 350) < 40 && py > 252 && py < 271; if ((py < edge && !lip) || mouth || ux * ux + ((py - 262) / 104) ** 2 > 1) continue; x.strokeStyle = `rgba(${col},${beard > 1 ? .5 : .2})`; x.lineWidth = beard > 1 ? 1.1 : .8; const L = (beard > 1 ? 7 : 2.2) * k; x.beginPath(); x.moveTo(px * k, py * k); x.lineTo(px * k + (Math.random() - .5) * L * .7, py * k + L * (.5 + Math.random() * .5)); x.stroke(); } }
  return cache[key] = c;
}
const ctex = c => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
const headTex = {};
const sharedHead = (...k) => headTex[k.join()] ??= ctex(headBase(...k));

const FAB = `float kh(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}float kn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);return mix(mix(kh(i),kh(i+vec2(1,0)),f.x),mix(kh(i+vec2(0,1)),kh(i+vec2(1,1)),f.x),f.y);}
float folds(vec2 u){float a=kn(mat2(.86,.5,-.5,.86)*u*vec2(9.,30.)+kn(u*14.)*1.6),b=kn(mat2(.7,-.71,.71,.7)*u*vec2(14.,42.)+7.);a=1.-(a*2.-1.)*(a*2.-1.);b=1.-(b*2.-1.)*(b*2.-1.);return a*.7+b*.4;}`;
const BOOTS = ['#ff5a1f', '#c8f000', '#f4f4f2', '#17181b', '#00b7e8', '#ff2f7d', '#e01226', '#f2c314'];
function personal(x, size, look) { // boots, tattoos, tape, captain's armband
  const k = size / 700; if (look.boots !== undefined) { const C = hex(BOOTS[look.boots]), y0 = 578 * k | 0; for (const x0 of [142, 426]) { const im = x.getImageData(x0 * k | 0, y0, 152 * k | 0, size - y0), d = im.data; for (let p = 0; p < d.length; p += 4) { const mx = Math.max(d[p], d[p + 1], d[p + 2]), mn = Math.min(d[p], d[p + 1], d[p + 2]); if (mx < 5 || (mx - mn) / mx > .2) continue; const l = mx / 255, white = look.white, g = white ? .1 + l * .95 : l > .72 ? 1.05 : .5 + l * 1.5, own = !white && l > .72; for (let q = 0; q < 3; q++) d[p + q] = Math.min(255, own ? d[p + q] : C[q] * g); } x.putImageData(im, x0 * k | 0, y0); } }
  if (look.tattoo) { const X0 = look.tattoo > 1 ? 515 : 18; x.save(); x.beginPath(); x.rect(X0 * k, 424 * k, 168 * k, 148 * k); x.clip(); x.globalCompositeOperation = 'multiply'; x.globalAlpha = .62; x.strokeStyle = x.fillStyle = '#26343c'; x.filter = `blur(${.5 * k}px)`; const R = Math.random;
    for (let i = 0; i < 15; i++) { const px = (X0 + R() * 168) * k, py = (430 + R() * 136) * k, r = (7 + R() * 17) * k, t = R() * 4 | 0; x.lineWidth = (1.4 + R() * 2.6) * k; x.beginPath(); if (t === 0) for (let j = 0; j < 11; j++) { const a = j * Math.PI / 5 - 1.57, q = j % 2 ? r * .42 : r; x.lineTo(px + Math.cos(a) * q, py + Math.sin(a) * q); } else if (t === 1) for (let a = 0; a < 11; a += .3) x.lineTo(px + Math.cos(a) * r * a / 11, py + Math.sin(a) * r * a / 11); else if (t === 2) { x.moveTo(px - r, py); x.bezierCurveTo(px - r * .3, py - r * 1.6, px + r * .3, py + r * 1.6, px + r, py); x.quadraticCurveTo(px, py + r * .4, px - r, py); x.fill(); } else for (let j = 0; j < 3; j++) { x.moveTo(px - r, py + j * 5 * k); x.lineTo(px + r, py + j * 5 * k - 4 * k); } x.stroke(); }
    x.lineWidth = 6 * k; x.beginPath(); x.moveTo(X0 * k, 548 * k); x.lineTo((X0 + 168) * k, 548 * k); x.stroke(); x.restore(); }
  if (look.tape) for (const X0 of look.tape > 1 ? [12, 512] : [512]) { x.fillStyle = 'rgba(236,234,226,.94)'; x.fillRect(X0 * k, 564 * k, 176 * k, 17 * k); x.fillStyle = 'rgba(120,118,110,.35)'; for (let i = 0; i < 4; i++) x.fillRect(X0 * k, (566 + i * 4) * k, 176 * k, .8 * k); }
  if (look.captain) { x.fillStyle = '#ffd21a'; x.fillRect(214 * k, 216 * k, 25 * k, 214 * k); x.fillStyle = '#111'; x.font = `900 ${21 * k}px Arial`; x.textAlign = 'center'; for (const y of [262, 322, 382]) { x.save(); x.translate(226 * k, y * k); x.rotate(Math.PI / 2); x.fillText('C', 0, 7 * k); x.restore(); } }
}
export function makeAvatar({ body, head, tone, kit, number, name, size = S, look = {} }) {
  const T = A.templates[body + head], root = cloneSkinned(T.root);
  const c = cv(size), x = c.getContext('2d'), k = size / 700; x.imageSmoothingQuality = 'high'; x.drawImage(kitBase(body, kit, tone, head, size === S ? 2048 : size), 0, 0, size, size);
  if (number) {
    x.fillStyle = kit.ink; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.save(); x.translate(350 * k, 196 * k); x.rotate(Math.PI); x.font = `900 ${118 * k}px "Arial Narrow", Impact, sans-serif`; x.scale(.86, 1); x.fillText(number, 0, 0);
    x.scale(1 / .86, 1); x.font = `800 ${25 * k}px "Arial Narrow", Arial, sans-serif`; x.fillText(name.toUpperCase(), 0, -78 * k, 170 * k); x.restore();
    x.font = `900 ${34 * k}px "Arial Narrow", Impact, sans-serif`; x.fillText(number, 350 * k, 482 * k); x.font = `italic 900 ${23 * k}px "Arial Black", Arial, sans-serif`; x.lineWidth = 5 * k; x.lineJoin = 'round'; x.strokeStyle = kit.shirt; x.strokeText(kit.sponsor || 'BRUTALA', 350 * k, 442 * k, 106 * k); x.fillText(kit.sponsor || 'BRUTALA', 350 * k, 442 * k, 106 * k); { const cx = 388 * k, cy = 402 * k, r = 11 * k; x.save(); x.fillStyle = kit.trim; x.beginPath(); x.moveTo(cx - r, cy - r); x.lineTo(cx + r, cy - r); x.lineTo(cx + r, cy + r * .2); x.quadraticCurveTo(cx + r * .8, cy + r, cx, cy + r * 1.35); x.quadraticCurveTo(cx - r * .8, cy + r, cx - r, cy + r * .2); x.fill(); x.strokeStyle = '#e9e4d2'; x.lineWidth = 1.6 * k; x.stroke(); x.fillStyle = '#e9e4d2'; x.font = `900 ${10 * k}px Arial`; x.fillText(kit.crest || 'SVE', cx, cy + r * .1, r * 1.7); x.restore(); }
    x.fillStyle = kit.shortInk || kit.ink; x.font = `900 ${30 * k}px "Arial Narrow", Impact, sans-serif`; x.fillText(number, 112 * k, 106 * k);
  }
  if (number) personal(x, size, { ...look, white: body === 'm301' });
  const map = ctex(c), n = (t) => A.tex[t];
  const mb = new THREE.MeshStandardMaterial({ map, normalMap: n(body + '_body_n'), roughness: .78, envMapIntensity: 1.3 });
  const sweat = { value: .2 }, mud = { value: new THREE.Vector3() }; /* legs, back, front */ surface(mb, bodyMask(body, kit), sweat, mud);
  const mh = new THREE.MeshStandardMaterial({ map: sharedHead(head, tone, look.hair, look.beard), normalMap: n(head + '_head_n'), roughness: .52, envMapIntensity: 1.3 });
  surface(mh, headMask(head), sweat, mud);
  const mats = [mb, mh]; if (head === 'm300') mats.push(new THREE.MeshStandardMaterial({ map: A.tex.hair, alphaTest: .4, side: THREE.DoubleSide, roughness: .8, color: look.hair === 'blond' ? new THREE.Color(5, 3, 1.3) : look.hair === 'red' ? new THREE.Color(3.4, 1.2, .5) : 0xffffff }));
  let mesh; root.traverse(o => { if (o.isSkinnedMesh) mesh = o; }); mesh.material = mats;
  root.scale.setScalar(.01);
  return { root, mesh, uv: T.uv, bodyCanvas: c, bodyTex: map, headKey: [head, tone, look.hair, look.beard], headMat: mh, headCanvas: null, sweat, mud };
}
// masks: red = bare skin, green = hair, everything else is cloth
const maskTex = c => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t; }, masks = {};
function bodyMask(body, kit) {
  const key = body + !!kit.civil + !!kit.long; if (masks[key]) return masks[key]; const n = 512, c = cv(n), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(A.img[body + '_body'], 0, 0, n, n); const im = x.getImageData(0, 0, n, n), d = im.data;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const p = (j * n + i) * 4, X = i / n * 700, Y = j / n * 700, r = d[p], g = d[p + 1], b = d[p + 2], mx = Math.max(r, g, b), sat = mx ? (mx - Math.min(r, g, b)) / mx : 0, side = X < 205 || X > 495; const s = !kit.civil && (side && ((Y > 138 && Y < 224) || Y > 398) || X < 180 && Y > 398) && sat > .2 && sat < .8 && r > 45 && r > b && !(kit.long && Y > 398); d[p] = s ? 255 : 0; d[p + 1] = d[p + 2] = 0; }
  x.putImageData(im, 0, 0); return masks[key] = maskTex(c);
}
function headMask(head) {
  const key = 'h' + head; if (masks[key]) return masks[key]; const n = 512, c = cv(n), x = c.getContext('2d', { willReadFrequently: true }); x.filter = 'blur(1px)'; x.drawImage(A.img[head + '_head'], 0, 0, n, n); const im = x.getImageData(0, 0, n, n), d = im.data;
  for (let p = 0; p < d.length; p += 4) { const l = (d[p] * .3 + d[p + 1] * .59 + d[p + 2] * .11) / 255, h = Math.max(0, Math.min(1, (.3 - l) / .12)); d[p] = 255 * (1 - h); d[p + 1] = 255 * h; d[p + 2] = 0; }
  x.putImageData(im, 0, 0); return masks[key] = maskTex(c);
}
/** one shader for skin, hair and cloth: knit pattern and fuzz on fabric, warm shadow edge and sweat on skin, wet blood on both */
function surface(m, mask, sweat, mud) {
  m.customProgramCacheKey = () => 'player'; m.onBeforeCompile = s => {
    s.uniforms.uMask = { value: mask }; s.uniforms.uSweat = sweat; s.uniforms.uMud = mud; s.uniforms.uWet = WX.uWet;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec4 vBP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBP=vec4(position,normal.z);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
uniform sampler2D uMask;uniform float uSweat,uWet;uniform vec3 uMud;varying vec4 vBP;float mSkin,mHair,mCloth;
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
${FAB}`)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
vec2 mk=texture2D(uMask,vMapUv).rg;mSkin=mk.r;mHair=mk.g;mCloth=1.-clamp(mSkin+mHair,0.,1.);
roughnessFactor=mix(mix(.86,.8,mHair),mix(.56,.36,uSweat*(.35+.65*vn(vMapUv*46.)))+.1*(h21(floor(vMapUv*1400.))-.5),mSkin);
{ vec3 bc = diffuseColor.rgb; float wet = smoothstep(.012,.03,bc.r)*(1.-smoothstep(.2,.34,bc.r))*(1.-smoothstep(.1,.24,max(bc.g,bc.b)/max(bc.r,.001)))*(1.-mHair); roughnessFactor = mix(roughnessFactor,mix(.24,.45,mCloth),wet); mCloth*=1.-wet*.8; }
{ diffuseColor.rgb*=1.-uWet*(.24*mCloth+.12*mHair);roughnessFactor=mix(roughnessFactor,.5,uWet*mCloth*.75);roughnessFactor=mix(roughnessFactor,.42,uWet*mHair);
vec3 bp=vBP.xyz;float lg=1.-smoothstep(6.,104.,bp.y),bk=smoothstep(.15,-.55,vBP.w),fr=smoothstep(-.1,.6,vBP.w),up=smoothstep(178.,120.,bp.y);
float am=uMud.x*lg*lg*1.5+uMud.y*bk*(.55+.45*up)+uMud.z*fr*(.6+.4*up);if(am>.01){vec2 q=vec2(bp.x+bp.z*.6,bp.y-bp.z*.5);float n=vn(q*.11)*.42+vn(q*.37)*.3+vn(q*1.15)*.2+vn(q*3.1)*.08;float e=.95-min(am,1.)*.36,mm=smoothstep(e-.05,e+.06,n+.12);mm=max(mm*.95,min(am,1.)*.16*smoothstep(.35,.7,n));
diffuseColor.rgb=mix(diffuseColor.rgb,mix(vec3(.088,.057,.031),vec3(.05,.031,.017),vn(q*.8)),mm*.94);roughnessFactor=mix(roughnessFactor,mix(.85,.58,uWet),mm);mCloth*=1.-mm*.7;} }`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{float k=mCloth*(1.-smoothstep(13.,28.,length(vViewPosition)));if(k>.01){float e=.0016,h=folds(vMapUv);vec2 g=vec2(folds(vMapUv+vec2(e,0.))-h,folds(vMapUv+vec2(0.,e))-h)/e*.0062;normal=normalize(normal-(tbn[0]*g.x+tbn[1]*g.y)*k);diffuseColor.rgb*=1.-.13*k*(1.-smoothstep(.2,.9,h));}}
{ vec2 q=vMapUv*430.;float fw=max(fwidth(q.x),fwidth(q.y)),k=mCloth*(1.-smoothstep(.25,.75,fw));if(k>.01){vec2 a=vec2(q.x+floor(q.y)*.5,q.y);vec2 f=fract(a)-.5;float hole=smoothstep(.34,.16,length(f));diffuseColor.rgb*=1.-.22*k*hole;normal=normalize(normal+tbn*vec3(f*hole*1.1*k,0.));} }`)
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
{float n0=dot(normal,directionalLights[0].direction);reflectedLight.directDiffuse+=diffuseColor.rgb*vec3(1.,.32,.16)*directionalLights[0].color*.04*smoothstep(-.6,.1,n0)*(1.-smoothstep(.1,.8,n0))*mSkin;reflectedLight.directSpecular*=1.-.5*mHair;reflectedLight.indirectSpecular*=1.-.45*mHair;}`)
    .replace('#include <opaque_fragment>', `
{ vec3 vd=normalize(vViewPosition);float fr=pow(1.-clamp(dot(normal,vd),0.,1.),3.);
vec3 dl=reflectedLight.directDiffuse/max(diffuseColor.rgb,vec3(.004));float lit=dot(dl,vec3(.33));
outgoingLight+=diffuseColor.rgb*fr*mCloth*(reflectedLight.indirectDiffuse/max(diffuseColor.rgb,vec3(.004))*1.1+dl*.25);
}
#include <opaque_fragment>`); };
}
/** gives the avatar its own head texture as soon as it is needed (first facial wound) */
export function ownHead(av) {
  if (av.headCanvas) return av.headCanvas;
  const c = cv(S); c.getContext('2d').drawImage(headBase(...av.headKey), 0, 0);
  av.headCanvas = c; av.headMat.map = ctex(c); av.headMat.needsUpdate = true; return c;
}
const near3 = (av, part, x, y, z) => av.uv[part].reduce((b, v) => { const d = (v[2] - x) ** 2 + (v[3] - y) ** 2 + (v[4] - z) ** 2; return d < b[0] ? [d, v] : b; }, [1e9])[1], px = v => [((v[0] % 1) + 1) % 1 * S, (1 - ((v[1] % 1) + 1) % 1) * S];
/** a healed wound across brow, cheek, nose or chin, with the marks of the stitches; k picks which one */
const SCARS = [[[-6.5, 169.5, 7.5], [-3.5, 173.5, 9]], [[5.5, 164, 8.5], [3, 158.5, 10]], [[-2, 167.5, 12], [2, 165.5, 12]], [[-5.5, 161, 8.5], [-3, 157, 9.5]], [[2.5, 175, 9], [6, 170.5, 7.5]]];
export function scar(av, k) {
  const c = ownHead(av), x = c.getContext('2d'), [a, b] = SCARS[k % SCARS.length], p = px(near3(av, 'face', ...a)), q = px(near3(av, 'face', ...b)), dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy); if (l < 6 || l > 260) return; const nx = -dy / l, ny = dx / l, at = t => { const w = Math.sin(t * 7 + k) * 2.4; return [p[0] + dx * t + nx * w, p[1] + dy * t + ny * w]; };
  const line = (w, s) => { x.strokeStyle = s; x.lineWidth = w; x.beginPath(); for (let i = 0; i <= 14; i++) x.lineTo(...at(i / 14)); x.stroke(); }; x.save(); x.lineCap = x.lineJoin = 'round'; x.filter = 'blur(2px)'; line(12, 'rgba(120,34,34,.5)'); x.filter = 'blur(.7px)'; line(4.6, 'rgba(238,176,164,.95)'); line(1.5, 'rgba(92,22,24,.75)');
  for (let i = 1; i < 8; i++) { const [X, Y] = at(i / 8), h = 7 + i % 2 * 2; x.strokeStyle = 'rgba(70,24,24,.6)'; x.lineWidth = 1.7; x.beginPath(); x.moveTo(X - nx * h, Y - ny * h); x.lineTo(X + nx * h, Y + ny * h); x.stroke(); } x.restore(); av.headMat.map.needsUpdate = true;
}
/** back from injury: a white dressing round the knee */
export function bandage(av, side) {
  const x = av.bodyCanvas.getContext('2d'), k = av.bodyCanvas.width / S, list = [...av.uv[side + 'thigh'], ...av.uv[side + 'shin']].filter(v => v[3] > 45 && v[3] < 56); x.save(); for (const v of list) { const [X, Y] = px(v); x.fillStyle = '#e9e5da'; x.beginPath(); x.arc(X * k, Y * k, 12 * k, 0, 7); x.fill(); } x.strokeStyle = 'rgba(120,112,98,.4)'; x.lineWidth = 1.4 * k; for (const v of list) { if (Math.random() > .4) continue; const [X, Y] = px(v); x.beginPath(); x.moveTo((X - 13) * k, (Y - 4) * k); x.lineTo((X + 13) * k, (Y + 4) * k); x.stroke(); } x.restore(); av.bodyTex.needsUpdate = true;
}
export function resetAvatar() {}
