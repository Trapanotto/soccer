// Skelettmaße aus core.bin, Löser für Posen (Rumpfdrehungen + Gliederrichtungen) und Mimik.
// Rechnet in cm im Modellraum: y oben, Füße bei y = 0, Blick nach +z.
import { V3, Quat } from '../core/math.js';

export const BODY = 21, BONES = 31;                    // 0..20 Körper, 21..30 Gesicht
const NAMES = ['Bip01', 'Pelvis', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head',
  'L_Clavicle', 'L_UpperArm', 'L_Forearm', 'L_Hand', 'L_Thigh', 'L_Calf', 'L_Foot',
  'R_Clavicle', 'R_UpperArm', 'R_Forearm', 'R_Hand', 'R_Thigh', 'R_Calf', 'R_Foot'];
/** Knochennummer nach Name, z. B. B.L_Foot */
export const B = Object.fromEntries(NAMES.map((n, i) => [n, i]));
// Diese Knochen bewegen auch ihren Ansatzpunkt: Oberschenkel hängen an der Wirbelsäule, Schlüsselbeine am Hals.
export const POS_BONES = [B.Bip01, B.Pelvis, B.L_Clavicle, B.L_Thigh, B.R_Clavicle, B.R_Thigh];

/** Daten der Bindung; gefüllt von initRig() */
export const rig = {
  parent: null, bindQ: null, bindP: null, invQ: null,  // Modellraum
  restQ: new Float32Array(BODY * 4), restP: new Float32Array(BODY * 3), // lokal
  clips: null,
};

const DIRS = {}, OFFSET = new Float32Array(BODY * 3), RELATIVE = new Int8Array(BODY);
const LIMBS = [['UpperArm', 'Forearm', 'ua'], ['Forearm', 'Hand', 'fa'], ['Thigh', 'Calf', 'th'], ['Calf', 'Foot', 'ca']];

export function initRig(core) {
  if (core.bones.length !== BONES || NAMES.some((n, i) => core.bones[i] !== n)) throw new Error('core.bin enthält ein unbekanntes Skelett.');
  rig.parent = core.parent; rig.bindQ = core.bindQ; rig.bindP = core.bindP; rig.clips = core.clips;
  rig.invQ = Float32Array.from(core.bindQ, (v, i) => i % 4 === 3 ? v : -v);
  const at = i => new V3().fromArray(core.bindP, i * 3), q = new Quat(), l = new Quat();
  for (let b = 0; b < BODY; b++) {
    const p = core.parent[b], side = b > 6;
    RELATIVE[b] = side && NAMES[b].endsWith('Clavicle') ? B.Spine2 : side && NAMES[b].endsWith('Thigh') ? B.Pelvis : p;
    if (p < 0) { l.fromArray(core.bindQ, b * 4).toArray(rig.restQ, b * 4); at(b).toArray(rig.restP, b * 3); continue; }
    q.fromArray(core.bindQ, p * 4).invert();
    l.fromArray(core.bindQ, b * 4).premultiply(q).toArray(rig.restQ, b * 4);
    at(b).sub(at(p)).applyQuaternion(q).toArray(rig.restP, b * 3);
    at(b).sub(at(RELATIVE[b])).toArray(OFFSET, b * 3);
  }
  for (const s of ['L_', 'R_']) for (const [a, b, k] of LIMBS) DIRS[s + k] = at(B[s + b]).sub(at(B[s + a])).normalize();
}
export const bindDistance = (a, b) => Math.hypot(rig.bindP[a * 3] - rig.bindP[b * 3], rig.bindP[a * 3 + 1] - rig.bindP[b * 3 + 1], rig.bindP[a * 3 + 2] - rig.bindP[b * 3 + 2]);

// ---------- Löser ----------
/** Eingabe für solve(): Drehungen des Rumpfs, Einheitsrichtungen der Glieder, Fußkippung in Radiant */
export const makeState = () => ({
  root: new V3(), pel: new Quat(), chest: new Quat(), head: new Quat(),
  L_ua: new V3(), L_fa: new V3(), R_ua: new V3(), R_fa: new V3(), L_th: new V3(), L_ca: new V3(), R_th: new V3(), R_ca: new V3(), L_ft: .5, R_ft: .5,
});
const turn = NAMES.map(() => new Quat()), world = NAMES.map(() => new Quat()), place = NAMES.map(() => new V3());
const dir = new V3(), q1 = new Quat(), X_AXIS = new V3(1, 0, 0);

function limb(bone, parentTurn, bindDir, target) {
  dir.copy(bindDir).applyQuaternion(parentTurn);
  turn[bone].multiplyQuaternions(q1.setFromUnitVectors(dir, target), parentTurn);
}
function solveSide(s, first, ua, fa, th, ca, dua, dfa, dth, dca, foot) { // first: Nummer des Schlüsselbeins
  turn[first].copy(s.chest);
  limb(first + 1, s.chest, dua, ua); limb(first + 2, turn[first + 1], dfa, fa);
  turn[first + 3].copy(turn[first + 2]);
  limb(first + 4, s.pel, dth, th); limb(first + 5, turn[first + 4], dca, ca);
  turn[first + 6].copy(turn[first + 5]);
  if (foot) turn[first + 6].multiply(q1.setFromAxisAngle(X_AXIS, foot));
}
/** schreibt die lokale Pose nach pose.q und pose.p */
export function solve(s, pose) {
  turn[B.Bip01].copy(s.pel); turn[B.Pelvis].copy(s.pel);
  turn[B.Spine].slerpQuaternions(s.pel, s.chest, .25);
  turn[B.Spine1].slerpQuaternions(s.pel, s.chest, .62);
  turn[B.Spine2].copy(s.chest);
  turn[B.Neck].slerpQuaternions(s.chest, s.head, .5);
  turn[B.Head].copy(s.head);
  solveSide(s, B.L_Clavicle, s.L_ua, s.L_fa, s.L_th, s.L_ca, DIRS.L_ua, DIRS.L_fa, DIRS.L_th, DIRS.L_ca, s.L_ft);
  solveSide(s, B.R_Clavicle, s.R_ua, s.R_fa, s.R_th, s.R_ca, DIRS.R_ua, DIRS.R_fa, DIRS.R_th, DIRS.R_ca, s.R_ft);
  for (let b = 0; b < BODY; b++) {
    const p = rig.parent[b], r = RELATIVE[b], W = world[b].fromArray(rig.bindQ, b * 4).premultiply(turn[b]), P = place[b];
    if (p < 0) { P.copy(s.root); W.toArray(pose.q, b * 4); P.toArray(pose.p, b * 3); continue; }
    P.fromArray(OFFSET, b * 3).applyQuaternion(turn[r]).add(place[r]);
    q1.copy(world[p]).invert();
    dir.copy(P).sub(place[p]).applyQuaternion(q1).toArray(pose.p, b * 3);
    q1.multiply(W).toArray(pose.q, b * 4);
  }
}

// ---------- Mimik ----------
/** Ausdruck einer Figur, jeweils 0..1 */
export const makeFace = () => ({ blink: 0, pain: 0, effort: 0, shout: 0 });
export const JAW = 21, FACE_FIRST = 22;
const JAW_DEG = { pain: 15, shout: 20, effort: 5 };
// Verschiebung in cm im Kopf (blink, pain, effort, shout) für die Knochen 22..30:
// LidTop, LidBottom, BrowOuter, L_BrowInner, R_BrowInner, Cheek, LipTop, L_MouthCorner, R_MouthCorner
const MOVE = [
  [[0, -1.25, .12], 0, 0, 0],
  [[0, .22, 0], [0, .25, 0], 0, 0],
  [0, [0, -.45, 0], [0, -.1, 0], [0, .35, 0]],
  [0, [-.25, .35, .1], [-.3, -.5, .1], [0, .35, 0]],
  [0, [.25, .35, .1], [.3, -.5, .1], [0, .35, 0]],
  [0, [0, .5, .2], [0, .3, .15], 0],
  [0, [0, .4, 0], [0, .25, 0], [0, .25, 0]],
  [0, [.55, -.15, -.35], [.4, .05, -.3], [.1, .1, 0]],
  [0, [-.55, -.15, -.35], [-.4, .05, -.3], [-.1, .1, 0]],
];
const SHIFT = new Float32Array(MOVE.length * 12);
MOVE.forEach((bone, i) => bone.forEach((v, e) => { if (v) SHIFT.set(v, i * 12 + e * 3); }));

export const jawAngle = f => (f.pain * JAW_DEG.pain + f.shout * JAW_DEG.shout + f.effort * JAW_DEG.effort) * Math.PI / 180;
/** Verschiebungen der Knochen 22..30 in cm, Achsen des Kopfs in Bindungslage */
export function applyFace(f, out) {
  for (let i = 0, o = 0; i < MOVE.length; i++) for (let c = 0; c < 3; c++, o++) {
    const s = i * 12 + c; out[o] = SHIFT[s] * f.blink + SHIFT[s + 3] * f.pain + SHIFT[s + 6] * f.effort + SHIFT[s + 9] * f.shout;
  }
}
