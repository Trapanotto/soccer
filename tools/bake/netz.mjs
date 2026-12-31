// Netze vereinfachen (Kantenkollaps mit Fehlerquadriken) und für den Grafikspeicher sortieren.
// Ein Punkt rutscht immer auf einen vorhandenen Nachbarn, dadurch teilen sich alle Stufen dieselben Eckpunkte.

const key3 = (p, i) => `${Math.round(p[i * 3] * 200)},${Math.round(p[i * 3 + 1] * 200)},${Math.round(p[i * 3 + 2] * 200)}`;

/** Eckpunkte gleicher Lage bekommen dieselbe Nummer (Nähte trennen nur UV und Normale) */
function weld(pos) {
  const ids = new Map(), of = new Int32Array(pos.length / 3), at = [];
  for (let i = 0; i < of.length; i++) { const k = key3(pos, i); if (!ids.has(k)) { ids.set(k, at.length); at.push([pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]); } of[i] = ids.get(k); }
  return { of, at };
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

function addPlane(Q, n, d, w) { // symmetrische 4x4-Matrix, 10 Werte
  const [a, b, c] = n; [a * a, a * b, a * c, a * d, b * b, b * c, b * d, c * c, c * d, d * d].forEach((v, i) => { Q[i] += v * w; });
}
const quadric = (Q, [x, y, z]) => Q[0] * x * x + 2 * Q[1] * x * y + 2 * Q[2] * x * z + 2 * Q[3] * x + Q[4] * y * y + 2 * Q[5] * y * z + 2 * Q[6] * y + Q[7] * z * z + 2 * Q[8] * z + Q[9];

function skinDistance(m, a, b) { // Unterschied der Knochengewichte, 0..1
  let d = 0; for (const [p, q] of [[a, b], [b, a]]) for (let c = 0; c < 4; c++) {
    const w = m.weight[p * 4 + c]; if (!w) continue; let o = 0; for (let e = 0; e < 4; e++) if (m.weight[q * 4 + e] && m.bone[q * 4 + e] === m.bone[p * 4 + c]) o = m.weight[q * 4 + e];
    d += Math.max(0, w - o);
  } return d / 2;
}

/** Nachbarschaft des aktuellen Netzes: Rand- und Nahtkanten, Eckpunkte je Lage */
function topology(tris, of, count) {
  const edges = new Map(), wedges = Array.from({ length: count }, () => new Set()), faces = Array.from({ length: count }, () => []), E = 1 << 15; // Schlüssel bleiben kleine Ganzzahlen
  tris.forEach((t, i) => { for (let c = 0; c < 3; c++) { const a = t[c], b = t[(c + 1) % 3]; edges.set(of[a] * E + of[b], [a, b]); wedges[of[a]].add(a); faces[of[a]].push(i); } });
  const border = Array.from({ length: count }, () => new Set()), seam = Array.from({ length: count }, () => new Set());
  for (const [k, [a, b]] of edges) {
    const p = k >> 15, q = k & E - 1, back = edges.get(q * E + p);
    if (!back) { border[p].add(q); border[q].add(p); } else if (back[0] !== b || back[1] !== a) { seam[p].add(q); seam[q].add(p); }
  }
  return { wedges, faces, border, seam };
}
function mayCollapse(T, a, b) {
  const w = T.wedges[a].size;
  if (T.border[a].size) return w === 1 && T.border[a].size === 2 && T.border[a].has(b);
  if (T.seam[a].size) return w === 2 && T.seam[a].size === 2 && T.seam[a].has(b);
  return w === 1;
}

/** liefert eine neue Dreiecksliste mit höchstens `target` Dreiecken (oder so nah, wie es ohne sichtbaren Bruch geht) */
export function simplify(mesh, idx, target, maxError = 1e9) {
  const { of, at } = weld(mesh.pos), Q = at.map(() => new Float64Array(10)); let tris = [];
  for (let i = 0; i < idx.length; i += 3) { const t = [idx[i], idx[i + 1], idx[i + 2]]; if (new Set(t.map(v => of[v])).size === 3) tris.push(t); }
  for (const t of tris) {
    const [a, b, c] = t.map(v => at[of[v]]), n = cross(sub(b, a), sub(c, a)), l = Math.hypot(...n); if (l < 1e-9) continue; const u = n.map(v => v / l);
    for (const v of t) addPlane(Q[of[v]], u, -dot(u, a), l / 6);
  }
  const first = topology(tris, of, at.length); // Ränder und Nähte halten ihre Form durch senkrechte Hilfsebenen
  for (const t of tris) for (let c = 0; c < 3; c++) {
    const p = of[t[c]], q = of[t[(c + 1) % 3]], hard = first.border[p].has(q) ? 4 : first.seam[p].has(q) ? 1.5 : 0; if (!hard) continue;
    const [A, B, C] = t.map(v => at[of[v]]), fn = cross(sub(B, A), sub(C, A)), e = sub(at[q], at[p]), n = cross(e, fn), l = Math.hypot(...n); if (l < 1e-9) continue; const u = n.map(v => v / l), w = hard * dot(e, e);
    addPlane(Q[p], u, -dot(u, at[p]), w); addPlane(Q[q], u, -dot(u, at[p]), w);
  }
  while (tris.length > target) {
    const T = topology(tris, of, at.length), list = [];
    for (const t of tris) for (let c = 0; c < 6; c++) { // jede Kante in beide Richtungen; innen liefert das Nachbardreieck die Gegenrichtung
      const a = t[c % 3], b = t[(c + (c < 3 ? 1 : 2)) % 3], p = of[a], q = of[b]; if (c > 2 && !T.border[p].has(q) || !mayCollapse(T, p, q)) continue;
      const e = sub(at[p], at[q]), len = dot(e, e), s = skinDistance(mesh, a, b), nd = 1 - (mesh.nor[a * 3] * mesh.nor[b * 3] + mesh.nor[a * 3 + 1] * mesh.nor[b * 3 + 1] + mesh.nor[a * 3 + 2] * mesh.nor[b * 3 + 2]);
      const cost = Math.max(0, quadric(Q[p], at[q]) + quadric(Q[q], at[q])) + len * (len * .002 + s * s * .5 + nd * .05); list.push([cost, p, q]);
    }
    list.sort((x, y) => x[0] - y[0]); const busy = new Uint8Array(at.length), dead = new Set(); let done = 0; const want = Math.max(1, (tris.length - target) / 2), cap = list[Math.min(list.length - 1, Math.floor(want * 3))]?.[0];
    for (const [cost, p, q] of list) {
      if (done >= want || cost > maxError || cost > cap && done > want * .2) break; if (busy[p] || busy[q]) continue; if (!collapse(mesh, tris, T, of, at, p, q, dead)) continue;
      for (let i = 0; i < 10; i++) Q[q][i] += Q[p][i];
      for (const f of T.faces[p]) for (const v of tris[f]) busy[of[v]] = 1; for (const f of T.faces[q]) for (const v of tris[f]) busy[of[v]] = 1; busy[p] = busy[q] = 1; done++;
    }
    if (!done) break; tris = tris.filter((t, i) => !dead.has(i));
  }
  return tris.flat();
}
function collapse(mesh, tris, T, of, at, p, q, dead) {
  const near = i => { const s = new Set(); for (const f of T.faces[i]) for (const v of tris[f]) s.add(of[v]); return s; }, A = near(p), B = near(q); let shared = 0; for (const v of A) if (v !== p && v !== q && B.has(v)) shared++;
  const gone = T.faces[p].filter(f => tris[f].some(v => of[v] === q)); if (shared !== gone.length) return false; // sonst entstünde eine Falte
  const to = new Map(); for (const f of gone) { let a, b; for (const v of tris[f]) { if (of[v] === p) a = v; if (of[v] === q) b = v; } to.set(a, b); }
  if (to.size !== T.wedges[p].size) return false;
  const next = [];
  for (const f of T.faces[p]) {
    if (gone.includes(f)) continue; const t = tris[f], u = t.map(v => to.get(v) ?? v), [a, b, c] = t.map(v => at[of[v]]), [x, y, z] = u.map(v => at[of[v]]), n = cross(sub(b, a), sub(c, a)), m = cross(sub(y, x), sub(z, x)), ln = Math.hypot(...n), lm = Math.hypot(...m);
    if (lm < 1e-6 || dot(n, m) < .25 * ln * lm) return false;
    const area = k => (mesh.uv[k[1] * 2] - mesh.uv[k[0] * 2]) * (mesh.uv[k[2] * 2 + 1] - mesh.uv[k[0] * 2 + 1]) - (mesh.uv[k[2] * 2] - mesh.uv[k[0] * 2]) * (mesh.uv[k[1] * 2 + 1] - mesh.uv[k[0] * 2 + 1]), s = area(t);
    if (Math.abs(s) > 1e-9 && area(u) * s < 0) return false; next.push([f, u]);
  }
  for (const [f, u] of next) tris[f] = u; for (const f of gone) dead.add(f); return true;
}

/** Schließt den Halsausschnitt mit einem Hautring bis unter den Hals, damit jeder Kopf ohne Spalt auf jeden Körper passt.
 *  neck: Knochennummer des Halses. Die UV liegen auf einem Fleck nackter Haut am linken Arm. */
export function fillCollar(m, neck) {
  const { of, at } = weld(m.pos), edges = new Map(), E = 1 << 15, next = new Map(), wedge = new Map();
  for (let i = 0; i < m.idx.length; i += 3) for (let c = 0; c < 3; c++) { const a = m.idx[i + c], b = m.idx[i + (c + 1) % 3]; edges.set(of[a] * E + of[b], a); wedge.set(of[a], a); }
  for (const k of edges.keys()) { const a = k >> 15, b = k & E - 1; if (!edges.has(b * E + a) && at[a][1] > 140 && Math.abs(at[a][0]) < 10) next.set(a, b); }
  const loop = []; for (let v = next.keys().next().value; v !== undefined && !loop.includes(v); v = next.get(v)) loop.push(v);
  if (loop.length < 20) throw new Error('Halsausschnitt nicht gefunden');
  const base = m.pos.length / 3, n = loop.length;
  for (const [shrink, lift, r, bone] of [[1, 0, .035, false], [.42, 4, .015, true]]) for (const v of loop) {
    const [x, y, z] = at[v], w = wedge.get(v), a = Math.atan2(z + .5, x);
    m.pos.push(x * shrink, y + lift, (z + .5) * shrink - .5); m.nor.push(Math.cos(a) * .45, .89, Math.sin(a) * .45); m.uv.push(.1 + Math.cos(a) * r, .3 + Math.sin(a) * r);
    if (bone) { m.bone.push(neck, 0, 0, 0); m.weight.push(1, 0, 0, 0); } else { m.bone.push(...m.bone.slice(w * 4, w * 4 + 4)); m.weight.push(...m.weight.slice(w * 4, w * 4 + 4)); }
  }
  for (let i = 0; i < n; i++) { const a = base + i, b = base + (i + 1) % n; m.idx.push(b, a, a + n, b, a + n, b + n); }
}

/** Dreiecke so ordnen, dass der Eckpunktspeicher der Grafikkarte trifft (Verfahren nach Forsyth, vereinfacht) */
export function orderTriangles(idx) {
  const n = idx.length / 3, uses = new Map(), live = new Map(), out = [], used = new Uint8Array(n); let cache = [];
  for (let i = 0; i < idx.length; i++) { if (!uses.has(idx[i])) uses.set(idx[i], []); uses.get(idx[i]).push(i / 3 | 0); } for (const [v, l] of uses) live.set(v, l.length);
  const score = v => { const l = live.get(v); if (!l) return 0; const p = cache.indexOf(v); return (p < 0 ? 0 : p < 3 ? .75 : ((32 - p) / 29) ** 1.5) + 2 / Math.sqrt(l); }; let scan = 0;
  for (let k = 0; k < n; k++) {
    let best = -1, bs = -1; const seen = new Set(); for (const v of cache) for (const t of uses.get(v)) { if (used[t] || seen.has(t)) continue; seen.add(t); const s = score(idx[t * 3]) + score(idx[t * 3 + 1]) + score(idx[t * 3 + 2]); if (s > bs) { bs = s; best = t; } }
    if (best < 0) { while (used[scan]) scan++; best = scan; } used[best] = 1; const t = [idx[best * 3], idx[best * 3 + 1], idx[best * 3 + 2]]; out.push(...t);
    for (const v of t) live.set(v, live.get(v) - 1); cache = [...t, ...cache.filter(v => !t.includes(v))].slice(0, 32);
  }
  return out;
}

/** Eckpunkte nach erster Benutzung nummerieren; `list[neu] = alt` */
export function renumber(idx) {
  const map = new Map(), list = []; const out = idx.map(v => { if (!map.has(v)) { map.set(v, list.length); list.push(v); } return map.get(v); }); return { idx: out, list };
}
