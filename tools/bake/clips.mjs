// Clips ausdünnen: so wenige gleichmäßig verteilte Bilder wie möglich, solange kein Gelenk mehr als `limit` cm abweicht.
const qmul = (a, b) => [a[0] * b[3] + a[3] * b[0] + a[1] * b[2] - a[2] * b[1], a[1] * b[3] + a[3] * b[1] + a[2] * b[0] - a[0] * b[2], a[2] * b[3] + a[3] * b[2] + a[0] * b[1] - a[1] * b[0], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const qrot = (q, v) => { const tx = 2 * (q[1] * v[2] - q[2] * v[1]), ty = 2 * (q[2] * v[0] - q[0] * v[2]), tz = 2 * (q[0] * v[1] - q[1] * v[0]); return [v[0] + q[3] * tx + q[1] * tz - q[2] * ty, v[1] + q[3] * ty + q[2] * tx - q[0] * tz, v[2] + q[3] * tz + q[0] * ty - q[1] * tx]; };
const TIP = 14; // cm, Messpunkte jenseits des Gelenks, damit auch Hand-, Fuß- und Kopfdrehung zählt

export function restLocal(sk) { // lokale Lage jedes Knochens in der Bindung
  const n = sk.parent.length, q = [], p = [];
  for (let i = 0; i < n; i++) {
    const Q = sk.bindQ.slice(i * 4, i * 4 + 4), P = sk.bindP.slice(i * 3, i * 3 + 3), a = sk.parent[i]; if (a < 0) { q.push(Q); p.push(P); continue; }
    const A = sk.bindQ.slice(a * 4, a * 4 + 4), inv = [-A[0], -A[1], -A[2], A[3]], B = sk.bindP.slice(a * 3, a * 3 + 3); q.push(qmul(inv, Q)); p.push(qrot(inv, P.map((v, k) => v - B[k])));
  } return { q, p };
}
/** Bild an der Stelle f (gebrochen) als Liste lokaler Drehungen und Lagen */
function poseAt(tr, bones, rest, f, n) {
  const i = Math.min(n - 2, Math.floor(f)), u = f - i, q = [], p = [];
  bones.forEach((name, b) => {
    const t = tr[name]; if (!t?.q) { q.push(rest.q[b]); p.push(rest.p[b]); return; }
    let s = 0; for (let c = 0; c < 4; c++) s += t.q[i * 4 + c] * t.q[i * 4 + 4 + c]; s = s < 0 ? -1 : 1; const r = [0, 1, 2, 3].map(c => t.q[i * 4 + c] * (1 - u) + t.q[i * 4 + 4 + c] * u * s), l = Math.hypot(...r); q.push(r.map(v => v / l));
    p.push(t.p ? [0, 1, 2].map(c => t.p[i * 3 + c] * (1 - u) + t.p[i * 3 + 3 + c] * u) : rest.p[b]);
  }); return { q, p };
}
function joints(pose, parent) {
  const W = [], P = [], out = [];
  for (let b = 0; b < pose.q.length; b++) { const a = parent[b]; if (a < 0) { W.push(pose.q[b]); P.push(pose.p[b]); } else { W.push(qmul(W[a], pose.q[b])); P.push(qrot(W[a], pose.p[b]).map((v, k) => v + P[a][k])); } const t = qrot(W[b], [TIP, 0, 0]), s = qrot(W[b], [0, TIP, 0]); out.push(P[b], P[b].map((v, k) => v + t[k]), P[b].map((v, k) => v + s[k])); } return out;
}
export function thin(clip, sk, bones, limit = .45) {
  const rest = restLocal(sk), only = Object.keys(clip.tracks).length < bones.length ? bones.filter(b => clip.tracks[b]?.q) : undefined, dense = clip.n, source = (dense + 1) / 2; // jedes zweite dichte Bild stammt aus der Quelle, mehr bringt nichts
  const resample = n => { const o = {}; for (const b of Object.keys(clip.tracks)) o[b] = { q: [], p: clip.tracks[b].p ? [] : undefined }; for (let i = 0; i < n; i++) { const s = poseAt(clip.tracks, bones, rest, i * (dense - 1) / (n - 1), dense); bones.forEach((b, k) => { if (o[b]) { o[b].q.push(...s.q[k]); o[b].p?.push(...s.p[k]); } }); } return o; };
  if (dense === 2) return { ...clip, only, error: 0 };
  const truth = Array.from({ length: dense }, (_, i) => joints(poseAt(clip.tracks, bones, rest, i, dense), sk.parent));
  const error = (t, n) => { let e = 0; for (let i = 0; i < dense && (e < limit || n >= source); i++) joints(poseAt(t, bones, rest, i * (n - 1) / (dense - 1), n), sk.parent).forEach((p, k) => { e = Math.max(e, Math.hypot(p[0] - truth[i][k][0], p[1] - truth[i][k][1], p[2] - truth[i][k][2])); }); return e; };
  for (let n = Math.min(source, Math.max(3, Math.ceil(clip.dur * 4))); ; n = Math.min(source, n + Math.max(1, n >> 5))) { const t = resample(n), e = error(t, n); if (e < limit || n >= source) return { dur: clip.dur, stride: clip.stride, n, only, tracks: t, error: e }; }
}
