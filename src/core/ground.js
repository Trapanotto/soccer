// Zustand des Rasens, den sich Regelwerk und Grafik teilen: Wetter sowie eine grobe Karte für Blut (Kanal 0) und Schlamm (Kanal 1).
import { clamp } from './math.js';
/** wet: 0 trocken, 1 nass; night: 0 Abend, 1 Nacht */
export const WX = { wet: 0, night: 0 };
const K = 8, X0 = 57.5, Z0 = 38.5;                       // Bildpunkte je Meter, halbe Kartengröße in Metern
export const ground = { w: 920, h: 616, data: new Uint8Array(920 * 616 * 2), dirty: null };  // dirty: [x0, y0, x1, y1] seit dem letzten Hochladen
const touch = (x0, y0, x1, y1) => { const d = ground.dirty; if (!d) ground.dirty = [x0, y0, x1, y1]; else { d[0] = Math.min(d[0], x0); d[1] = Math.min(d[1], y0); d[2] = Math.max(d[2], x1); d[3] = Math.max(d[3], y1); } };
export function clearGround() { ground.data.fill(0); ground.dirty = [0, 0, ground.w - 1, ground.h - 1]; }
/** färbt einen Kreis ein; add > 0 summiert auf (Schlamm), sonst zählt der höhere Wert */
export function soak(x, z, r, ch = 0, add = 0) {
  const { w, h, data } = ground, X = (x + X0) * K, Y = (z + Z0) * K, R = r * K, x0 = Math.max(0, Math.floor(X - R - 1)), x1 = Math.min(w - 1, Math.ceil(X + R + 1)), y0 = Math.max(0, Math.floor(Y - R - 1)), y1 = Math.min(h - 1, Math.ceil(Y + R + 1));
  if (x1 < x0 || y1 < y0) return;
  for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) { const v = 255 * clamp(R + .7 - Math.hypot(i + .5 - X, j + .5 - Y), 0, 1), q = (j * w + i) * 2 + ch; if (add) data[q] = Math.min(255, data[q] + v * add); else if (v > data[q]) data[q] = v; }
  touch(x0, y0, x1, y1);
}
export const mudAt = (x, z) => ground.data[(clamp((z + Z0) * K | 0, 0, ground.h - 1) * ground.w + clamp((x + X0) * K | 0, 0, ground.w - 1)) * 2 + 1] / 255;
