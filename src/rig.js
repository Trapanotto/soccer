// Skeleton solver: turns torso rotations + limb directions into bone transforms.
// Used both to author animation clips from poses and to drive the ragdoll.
import * as THREE from 'three';

const B = n => 'Bip01_' + n;
export const PARENT = {
  Bip01: null, Bip01_Pelvis: 'Bip01', Bip01_Spine: 'Bip01_Pelvis', Bip01_Spine1: 'Bip01_Spine', Bip01_Spine2: 'Bip01_Spine1',
  Bip01_Neck: 'Bip01_Spine2', Bip01_Head: 'Bip01_Neck',
};
for (const s of ['L_', 'R_']) {
  PARENT[B(s + 'Clavicle')] = B('Neck'); PARENT[B(s + 'UpperArm')] = B(s + 'Clavicle');
  PARENT[B(s + 'Forearm')] = B(s + 'UpperArm'); PARENT[B(s + 'Hand')] = B(s + 'Forearm');
  PARENT[B(s + 'Thigh')] = B('Spine'); PARENT[B(s + 'Calf')] = B(s + 'Thigh'); PARENT[B(s + 'Foot')] = B(s + 'Calf');
}
export const ORDER = Object.keys(PARENT);
// Bones whose position also has to be animated (Biped hangs thighs off the spine and clavicles off the neck).
export const POS_BONES = new Set(['Bip01', 'Bip01_Pelvis', 'Bip01_L_Thigh', 'Bip01_R_Thigh', 'Bip01_L_Clavicle', 'Bip01_R_Clavicle']);

const bindQ = {}, bindP = {}, dir = {};
const off = {}, sole = {};
export const bind = { q: bindQ, p: bindP };

export function initRig(root) {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert(), m = new THREE.Matrix4(), s = new THREE.Vector3();
  root.traverse(o => {
    if (!(o.name in PARENT)) return;
    bindQ[o.name] = new THREE.Quaternion(); bindP[o.name] = new THREE.Vector3();
    m.multiplyMatrices(inv, o.matrixWorld).decompose(bindP[o.name], bindQ[o.name], s);
  });
  const sub = (a, b) => bindP[a].clone().sub(bindP[b]);
  for (const S of ['L_', 'R_']) {
    dir[S + 'ua'] = sub(B(S + 'Forearm'), B(S + 'UpperArm')).normalize();
    dir[S + 'fa'] = sub(B(S + 'Hand'), B(S + 'Forearm')).normalize();
    dir[S + 'th'] = sub(B(S + 'Calf'), B(S + 'Thigh')).normalize();
    dir[S + 'ca'] = sub(B(S + 'Foot'), B(S + 'Calf')).normalize();
    off[B(S + 'Clavicle')] = [sub(B(S + 'Clavicle'), B('Spine2')), B('Spine2')];
    off[B(S + 'Thigh')] = [sub(B(S + 'Thigh'), B('Pelvis')), B('Pelvis')];
    const f = bindP[B(S + 'Foot')], to = root.getObjectByName(B(S + 'Toe0')), tp = to ? to.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv) : f.clone().add(new THREE.Vector3(0, 0, 13)); // sole, seen from the ankle: heel and toe cap
    sole[S] = [new THREE.Vector3(0, -f.y, -4.5), new THREE.Vector3(tp.x - f.x, 1 - f.y, tp.z - f.z + 5)];
  }
  for (const n of ORDER) if (!off[n]) off[n] = PARENT[n] ? [sub(n, PARENT[n]), PARENT[n]] : [new THREE.Vector3(), null];
}

const D = {}, W = {}, P = {}, L = {}, LP = {};
for (const n of ORDER) { D[n] = new THREE.Quaternion(); W[n] = new THREE.Quaternion(); P[n] = new THREE.Vector3(); L[n] = new THREE.Quaternion(); LP[n] = new THREE.Vector3(); }
const t1 = new THREE.Vector3(), tq = new THREE.Quaternion();
function limb(name, parentD, bd, target) {
  t1.copy(bd).applyQuaternion(parentD);
  tq.setFromUnitVectors(t1, target);
  D[name].multiplyQuaternions(tq, parentD);
}
/** s: {root:Vector3(cm), pel,chest,head:Quaternion, and unit Vector3s L_ua L_fa L_th L_ca R_..., L_ft R_ft: foot pitch rad} */
export function solve(s) {
  D.Bip01.copy(s.pel); D[B('Pelvis')].copy(s.pel);
  D[B('Spine')].slerpQuaternions(s.pel, s.chest, 0.25);
  D[B('Spine1')].slerpQuaternions(s.pel, s.chest, 0.62);
  D[B('Spine2')].copy(s.chest);
  D[B('Neck')].slerpQuaternions(s.chest, s.head, 0.5);
  D[B('Head')].copy(s.head);
  for (const S of ['L_', 'R_']) {
    D[B(S + 'Clavicle')].copy(s.chest);
    limb(B(S + 'UpperArm'), s.chest, dir[S + 'ua'], s[S + 'ua']);
    limb(B(S + 'Forearm'), D[B(S + 'UpperArm')], dir[S + 'fa'], s[S + 'fa']);
    D[B(S + 'Hand')].copy(D[B(S + 'Forearm')]);
    limb(B(S + 'Thigh'), s.pel, dir[S + 'th'], s[S + 'th']);
    limb(B(S + 'Calf'), D[B(S + 'Thigh')], dir[S + 'ca'], s[S + 'ca']);
    const f = D[B(S + 'Foot')].copy(D[B(S + 'Calf')]);
    const a = s[S + 'ft'] || 0;
    if (a) f.multiply(tq.setFromAxisAngle(t1.set(1, 0, 0), a));
  }
  for (const n of ORDER) {
    W[n].multiplyQuaternions(D[n], bindQ[n]);
    const [o, rel] = off[n];
    if (rel) P[n].copy(o).applyQuaternion(D[rel]).add(P[rel]); else P[n].copy(s.root);
    const p = PARENT[n];
    if (p) {
      tq.copy(W[p]).invert();
      L[n].multiplyQuaternions(tq, W[n]);
      LP[n].copy(P[n]).sub(P[p]).applyQuaternion(tq);
    } else { L[n].copy(W[n]); LP[n].copy(P[n]); }
  }
  return { q: L, p: LP };
}

/** lowest point of soles and knees of the pose solved last (cm, 0 = turf) */
function lowest() { let y = 99; for (const S of ['L_', 'R_']) { y = Math.min(y, P[B(S + 'Calf')].y - 5); for (const o of sole[S]) y = Math.min(y, P[B(S + 'Foot')].y + t1.copy(o).applyQuaternion(D[B(S + 'Foot')]).y); } return y; }

// ---------- faces and hands ----------
const FACE = {}, headInv = new THREE.Quaternion(), headBind = new THREE.Quaternion();
const FMOVE = { // offsets in cm (x mirrored for the left side), per expression
  EyeBlinkTop: { blink: [0, -1.25, .12] }, EyeBlinkBottom: { blink: [0, .22, 0], pain: [0, .25, 0] },
  InnerEyebrow: { pain: [.25, .35, .1], effort: [.3, -.5, .1], shout: [0, .35, 0] }, OuterEyebrow: { pain: [0, -.45, 0], effort: [0, -.1, 0], shout: [0, .35, 0] },
  MouthCorner: { pain: [-.55, -.15, -.35], effort: [-.4, .05, -.3], shout: [-.1, .1, 0] }, Cheek: { pain: [0, .5, .2], effort: [0, .3, .15] },
  MUpperLip: { pain: [0, .4, 0], effort: [0, .25, 0], shout: [0, .25, 0] }, Upperlip: { pain: [0, .4, 0], effort: [0, .25, 0], shout: [0, .25, 0] },
};
const JAW = { pain: 15, shout: 20, effort: 5 };
export function initFace(root) {
  headBind.copy(bindQ.Bip01_Head); headInv.copy(headBind).invert();
  root.traverse(o => { if (!o.isBone) return; const n = o.name.replace('Bip01_', ''), side = n[0], k = FMOVE[n] ? n : n.slice(1); if (n === 'MJaw') FACE[o.name] = { p: o.position.clone(), q: o.quaternion.clone(), jaw: true }; else if (FMOVE[k]) FACE[o.name] = { p: o.position.clone(), m: Object.entries(FMOVE[k]).map(([e, v]) => [e, new THREE.Vector3(v[0] * (side === 'L' ? -1 : 1), v[1], v[2]).applyQuaternion(headInv)]) }; });
}
const jq = new THREE.Quaternion(), XA = new THREE.Vector3(1, 0, 0);
export function applyFace(b, e) { // e: {blink, pain, effort, shout}
  for (const n in FACE) { const f = FACE[n], o = b[n]; if (!o) continue; if (f.jaw) { jq.setFromAxisAngle(XA, (e.pain * JAW.pain + e.shout * JAW.shout + e.effort * JAW.effort) * Math.PI / 180); o.quaternion.copy(headInv).multiply(jq).multiply(headBind).multiply(f.q); } else { o.position.copy(f.p); for (const [k, v] of f.m) o.position.addScaledVector(v, e[k]); } }
}
export function curlFingers(root) { // relaxed hands instead of flat paddles
  root.updateMatrixWorld(true); const g = n => root.getObjectByName('Bip01_' + n), P = n => g(n).getWorldPosition(new THREE.Vector3());
  for (const S of ['L_', 'R_']) {
    const f = P(S + 'Finger22').sub(P(S + 'Finger2')).normalize(), p = P(S + 'Finger4').sub(P(S + 'Finger1')).normalize(), n = f.clone().cross(p).multiplyScalar(S === 'L_' ? -1 : 1), ax = f.clone().cross(n).normalize();
    for (const [i, a] of [[1, 20], [2, 25], [3, 29], [4, 33]]) for (const j of ['', '1', '2']) { const o = g(S + 'Finger' + i + j), pw = o.parent.getWorldQuaternion(new THREE.Quaternion()), r = new THREE.Quaternion().setFromAxisAngle(ax, a * Math.PI / 180); o.quaternion.premultiply(pw.clone().invert().multiply(r).multiply(pw)); o.updateMatrixWorld(true); }
  }
}

// ---------- pose authoring ----------
const rad = Math.PI / 180, E = new THREE.Euler();
const Q = a => new THREE.Quaternion().setFromEuler(E.set((a[0] || 0) * rad, (a[1] || 0) * rad, (a[2] || 0) * rad, 'YXZ'));
const V = a => new THREE.Vector3(...a).normalize();
const BASE = {
  y: 87, x: 0, z: 0, pel: [4, 0, 0], chest: [8, 0, 0], head: [2, 0, 0],
  lu: [.35, -1, .02], lf: [.12, -.9, .45], ru: [-.35, -1, .02], rf: [-.12, -.9, .45],
  lt: [.12, -1, .12], lc: [.06, -1, -.16], rt: [-.12, -1, .12], rc: [-.06, -1, -.16], lft: 0, rft: 0,
};
export function mirror(p) {
  const v = a => a && [-a[0], a[1], a[2]], r = a => a && [a[0], -(a[1] || 0), -(a[2] || 0)], o = {};
  const put = (k, x) => { if (x !== undefined) o[k] = x; };
  put('t', p.t); put('y', p.y); put('z', p.z); if (p.x !== undefined) o.x = -p.x;
  for (const k of ['pel', 'chest', 'head']) put(k, r(p[k]));
  put('lu', v(p.ru)); put('ru', v(p.lu)); put('lf', v(p.rf)); put('rf', v(p.lf));
  put('lt', v(p.rt)); put('rt', v(p.lt)); put('lc', v(p.rc)); put('rc', v(p.lc)); put('lft', p.rft); put('rft', p.lft);
  return o;
}
const toState = p => ({
  root: new THREE.Vector3(p.x, p.y, p.z), pel: Q(p.pel), chest: Q(p.chest), head: Q(p.head),
  L_ua: V(p.lu), L_fa: V(p.lf), R_ua: V(p.ru), R_fa: V(p.rf), L_th: V(p.lt), L_ca: V(p.lc), R_th: V(p.rt), R_ca: V(p.rc),
  L_ft: p.lft * rad, R_ft: p.rft * rad,
});
// Monotone cubic through the keys: movement carries through a pose instead of stopping at every key, holds stay holds, nothing overshoots.
function spline(ts, vs) {
  const n = ts.length, d = [], m = []; for (let i = 0; i < n - 1; i++) d.push((vs[i + 1] - vs[i]) / (ts[i + 1] - ts[i]));
  for (let i = 0; i < n; i++) { if (i === 0) m.push(d[0]); else if (i === n - 1) m.push(0); else { const a = d[i - 1], b = d[i], h0 = ts[i] - ts[i - 1], h1 = ts[i + 1] - ts[i]; m.push(a * b <= 0 ? 0 : 3 * (h0 + h1) / ((2 * h1 + h0) / a + (h1 + 2 * h0) / b)); } }
  return (k, u) => { const h = ts[k + 1] - ts[k], u2 = u * u, u3 = u2 * u; return (2 * u3 - 3 * u2 + 1) * vs[k] + (u3 - 2 * u2 + u) * h * m[k] + (3 * u2 - 2 * u3) * vs[k + 1] + (u3 - u2) * h * m[k + 1]; };
}
/** keys: sparse poses with t (s). Missing fields inherit from BASE. */
export function buildClip(name, keys, only) {
  const st = keys.map(k => toState({ ...BASE, ...k }));
  const T = keys.at(-1).t, n = Math.max(2, Math.ceil(T * 30) + 1), times = [], q = {}, p = {};
  for (const b of ORDER) { q[b] = []; if (POS_BONES.has(b)) p[b] = []; }
  const cur = toState(BASE), ts = keys.map(k => k.t), C = {};
  for (const f in st[0]) { const v = st.map(s => s[f]); if (typeof v[0] === 'number') { C[f] = [spline(ts, v)]; continue; } if (v[0].isQuaternion) for (let i = 1; i < v.length; i++) if (v[i].dot(v[i - 1]) < 0) v[i].set(-v[i].x, -v[i].y, -v[i].z, -v[i].w); C[f] = (v[0].isQuaternion ? ['x', 'y', 'z', 'w'] : ['x', 'y', 'z']).map(c => spline(ts, v.map(q => q[c]))); }
  for (let i = 0; i < n; i++) {
    const t = T * i / (n - 1); times.push(t);
    let k = 0; while (k < keys.length - 2 && t > keys[k + 1].t) k++;
    const a = THREE.MathUtils.clamp((t - keys[k].t) / (keys[k + 1].t - keys[k].t), 0, 1), A = st[k], Z = st[k + 1];
    for (const f in A) {
      const c = C[f]; if (c.length === 1) cur[f] = c[0](k, a);
      else if (c.length === 4) cur[f].set(c[0](k, a), c[1](k, a), c[2](k, a), c[3](k, a)).normalize();
      else { cur[f].set(c[0](k, a), c[1](k, a), c[2](k, a)); if (f !== 'root') { if (cur[f].lengthSq() < 1e-4) cur[f].copy(Z[f]); cur[f].normalize(); } }
    }
    const r = solve(cur); if (!only) r.p.Bip01.y += Math.max(0, -lowest()); // shoes and knees never sink into the turf
    for (const b of ORDER) { q[b].push(...r.q[b].toArray()); if (p[b]) p[b].push(...r.p[b].toArray()); }
  }
  const tracks = [];
  for (const b of ORDER) {
    if (only && !only.test(b)) continue;
    tracks.push(new THREE.QuaternionKeyframeTrack(b + '.quaternion', times, q[b]));
    if (p[b]) tracks.push(new THREE.VectorKeyframeTrack(b + '.position', times, p[b]));
  }
  return new THREE.AnimationClip(name, T, tracks);
}
export function cleanMocap(clip, name) {
  // drop faces/fingers/scale, make the root stay in place; returns stride length in metres
  const keep = clip.tracks.filter(t => {
    const [b, prop] = t.name.split('.');
    return b in PARENT && (prop === 'quaternion' || (prop === 'position' && POS_BONES.has(b)));
  }).map(t => t.clone());
  const root = keep.find(t => t.name === 'Bip01.position'), v = root.values;
  const dist = Math.hypot(v[v.length - 3] - v[0], v[v.length - 1] - v[2]) / 100;
  for (let i = 0; i < v.length; i += 3) { v[i] = 0; v[i + 2] = 0; }
  const c = new THREE.AnimationClip(name, clip.duration, keep); c.stride = dist;
  return c;
}
