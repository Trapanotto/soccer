// Clips abtasten und mischen, direkt aus den gepackten Feldern. Nur Clips mit Gewicht kosten etwas.
// Mischregel wie three.js' AnimationMixer: gewichtetes Mittel je Knochen. Ein reiner Arm-Clip mit Gewicht 8
// verdrängt die Grundbewegung also nur in den Armen (8 von 9 Teilen).
import { rig, BODY } from './rig.js';

const sumQ = new Float32Array(BODY * 4), sumP = new Float32Array(BODY * 3), weightQ = new Float32Array(BODY), weightP = new Float32Array(BODY);

export function beginBlend() { sumQ.fill(0); sumP.fill(0); weightQ.fill(0); weightP.fill(0); }

/** @param clip Eintrag aus core.clips @param time Sekunden, wird auf die Cliplänge begrenzt */
export function addClip(clip, time, weight) {
  if (!(weight > 0)) return;
  const last = clip.n - 1, f = Math.min(last, Math.max(0, time / clip.dur * last)), i = Math.min(last - 1, f | 0), u = f - i;
  const { q, p, bones, posBones } = clip, step = bones.length * 4, a = weight * (1 - u) / 32767, b = weight * u / 32767;
  for (let k = 0, s = i * step; k < bones.length; k++, s += 4) {
    const bone = bones[k], o = bone * 4, t = s + step;
    const x = q[s] * a + q[t] * b, y = q[s + 1] * a + q[t + 1] * b, z = q[s + 2] * a + q[t + 2] * b, w = q[s + 3] * a + q[t + 3] * b;
    const sign = sumQ[o] * x + sumQ[o + 1] * y + sumQ[o + 2] * z + sumQ[o + 3] * w < 0 ? -1 : 1;
    sumQ[o] += x * sign; sumQ[o + 1] += y * sign; sumQ[o + 2] += z * sign; sumQ[o + 3] += w * sign; weightQ[bone] += weight;
  }
  const stepP = posBones.length * 3, c = weight * (1 - u) / 100, d = weight * u / 100;
  for (let k = 0, s = i * stepP; k < posBones.length; k++, s += 3) {
    const bone = posBones[k], o = bone * 3, t = s + stepP;
    sumP[o] += p[s] * c + p[t] * d; sumP[o + 1] += p[s + 1] * c + p[t + 1] * d; sumP[o + 2] += p[s + 2] * c + p[t + 2] * d; weightP[bone] += weight;
  }
}

/** Ergebnis nach pose.q und pose.p; fehlt Gewicht bis 1, füllt die Ruhelage auf */
export function endBlend(pose) {
  const { q, p } = pose, { restQ, restP } = rig;
  for (let b = 0; b < BODY; b++) {
    const o = b * 4, k = b * 3, miss = 1 - weightQ[b]; let x = sumQ[o], y = sumQ[o + 1], z = sumQ[o + 2], w = sumQ[o + 3];
    if (miss > .001) { const m = x * restQ[o] + y * restQ[o + 1] + z * restQ[o + 2] + w * restQ[o + 3] < 0 ? -miss : miss; x += restQ[o] * m; y += restQ[o + 1] * m; z += restQ[o + 2] * m; w += restQ[o + 3] * m; }
    const l = 1 / Math.sqrt(x * x + y * y + z * z + w * w); q[o] = x * l; q[o + 1] = y * l; q[o + 2] = z * l; q[o + 3] = w * l;
    const W = weightP[b], r = W < 1 ? 1 - W : 0, n = 1 / (W + r);
    p[k] = (sumP[k] + restP[k] * r) * n; p[k + 1] = (sumP[k + 1] + restP[k + 1] * r) * n; p[k + 2] = (sumP[k + 2] + restP[k + 2] * r) * n;
  }
}

/** eine Pose ganz ohne Spieler, z. B. für Zuschauer: poseClip(pose, core.clips.sit, 0) */
export function poseClip(pose, clip, time) { beginBlend(); addClip(clip, time, 1); endBlend(pose); pose.forward(); }
