// Kleine Helfer, die sich die Teile des Regelwerks teilen.
import { V3, clamp } from '../core/math.js';

/** Länge in der Ebene (Math.hypot ist in heißen Schleifen deutlich langsamer) */
export const hyp = (x, z) => Math.sqrt(x * x + z * z);
/** Abstand zweier Orte auf dem Rasen, Höhe zählt nicht */
export const flat = (a, b) => hyp(a.x - b.x, a.z - b.z);
/** Vorzeichen, nie 0 */
export const sideOf = v => v < 0 ? -1 : 1;

/** steht jemand auf? */
export const risen = p => p.up && !(p.act && p.act.getup);
/** Feldspieler, der mitspielen kann */
export const outfield = p => p.up && !p.gk;

/** Knochenpunkte der Stoffpuppe (siehe anim/ragdoll.js) */
export const RAG = { hip: 0, neck: 1, head: 2, armL: 3, armR: 6, kneeL: 10, footL: 11, kneeR: 13, footR: 14 };

// Nächste Punkte zweier Strecken; Ergebnis steht in onFirst und onSecond
export const onFirst = new V3(), onSecond = new V3();
const u = new V3(), v = new V3(), w = new V3();
export function segmentGap(p1, q1, p2, q2) {
  u.copy(q1).sub(p1); v.copy(q2).sub(p2); w.copy(p1).sub(p2);
  const a = u.lengthSq() || 1e-9, e = v.lengthSq() || 1e-9, f = v.dot(w), c = u.dot(w), b = u.dot(v), n = a * e - b * b;
  let s = n > 1e-9 ? clamp((b * f - c * e) / n, 0, 1) : 0, t = (b * s + f) / e;
  if (t < 0) { t = 0; s = clamp(-c / a, 0, 1); } else if (t > 1) { t = 1; s = clamp((b - c) / a, 0, 1); }
  onFirst.copy(p1).addScaledVector(u, s); onSecond.copy(p2).addScaledVector(v, t);
  return onFirst.distanceTo(onSecond);
}
