// Einstellungen: erlaubte Werte, Beschriftung und Ablage im Browser. Schlüssel wie in Version 1, neu sind gfx und cam.
const KEY = 'blutgraetsche';

/** je Schlüssel: Beschriftung, Vorgabe und die wählbaren Werte mit Text */
export const OPTIONS = {
  half: { label: 'Halbzeitlänge', std: 150, values: [[90, '1:30 min'], [150, '2:30 min'], [300, '5 min']] },
  aggr: { label: 'Brutalität', note: 'Freundschaft', std: .6, values: [[.25, 'ruppig'], [.6, 'brutal'], [1.2, 'Gemetzel']] },
  ref: { label: 'Schiedsrichter', note: 'Freundschaft', std: .5, values: [[0, 'keiner'], [.5, 'kurzsichtig'], [1, 'pingelig']] },
  blood: { label: 'Blut', std: 1, values: [[1, 'normal'], [1.7, 'viel'], [0, 'aus']] },
  vol: { label: 'Ton', std: .8, values: [[.8, 'normal'], [.3, 'leise'], [0, 'aus']] },
  gfx: { label: 'Grafik', std: 'auto', values: [['auto', 'Automatisch'], [0, 'Sparsam'], [1, 'Mittel'], [2, 'Hoch'], [3, 'Pracht']] },
  cam: { label: 'Kamera', std: 0, values: [[0, 'nah'], [1, 'TV'], [2, 'Verfolger']] },
  diff: { label: 'Gegner', std: .55, values: [[.25, 'Kreisliga'], [.55, 'Profi'], [.95, 'Weltklasse']] },
  sky: { label: 'Anstoß', std: 'abend', values: [['abend', 'Abend'], ['nacht', 'Nacht']] },
  wx: { label: 'Wetter', std: 'klar', values: [['klar', 'trocken'], ['regen', 'Regen']] },
  mode: { label: 'Spielart', std: 'liga', values: [['liga', 'Liga'], ['frei', 'Freundschaft']] },
};

export const allowed = (key, value) => !!OPTIONS[key]?.values.some(v => v[0] === value);

const stored = () => {
  try { const s = JSON.parse(localStorage.getItem(KEY)); return s && typeof s === 'object' ? s : {}; } catch { return {}; }
};

export function loadSettings() {
  const old = stored(), settings = {};
  for (const key in OPTIONS) settings[key] = allowed(key, old[key]) ? old[key] : OPTIONS[key].std;
  return settings;
}

/** unbekannte Schlüssel anderer Versionen bleiben erhalten */
export function saveSettings(settings) {
  try { localStorage.setItem(KEY, JSON.stringify({ ...stored(), ...settings })); } catch { /* privater Modus: gilt nur für diesen Besuch */ }
}
