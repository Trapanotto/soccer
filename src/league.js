// The season: six clubs, each stronger and nastier than the one before. Whoever is knocked out misses the next match.
const kit = (shirt, second, o = {}) => ({ shirt, alt: second, trim: second, shorts: second, socks: shirt, ink: second, shortInk: shirt, pattern: '', ...o });
export const CLUBS = [
  { name: 'TuS Blechschaden', short: 'TUS', wx: ['abend', 'klar'], diff: .02, aggr: .3, tough: .95, color: '#7fb2de', fans: ['#7fb2de', '#e8ecf0'], gk: '#e2561b', kit: kit('#7fb2de', '#f0f2f4', { pattern: 'stripes', ink: '#14283c', trim: '#14283c', shortInk: '#14283c', sponsor: 'BEULENDOKTOR' }), text: 'Thekenmannschaft. Treffen selten, dann aber das Schienbein.',
    squad: ['Kotflügel', 'Delle', 'Rost', 'Auspuff', 'Zündler', 'Keilriem', 'Kolben', 'Vergaser', 'Tacho', 'Hupe', 'Beule'] },
  { name: 'SpVgg Grobmotorik', short: 'GRO', wx: ['abend', 'regen'], diff: .16, aggr: .45, tough: 1, color: '#7d45b0', fans: ['#6a2f9c', '#e4dcc0'], gk: '#c9d3da', kit: kit('#5b2a86', '#e9e4d2', { sponsor: 'MUSKELKATER' }), text: 'Viel Kraft, wenig Gefühl. Kommen zu spät, aber sie kommen.',
    squad: ['Tapsig', 'Pranke', 'Rempler', 'Schubser', 'Trampel', 'Bolzer', 'Wucht', 'Stampfer', 'Holzfuß', 'Grobian', 'Rammbock'] },
  { name: 'FC Knochenbruch', short: 'FCK', wx: ['nacht', 'klar'], diff: .3, aggr: .55, tough: 1.05, color: '#f2c314', fans: ['#e0b414', '#12306e'], gk: '#e2561b', kit: kit('#f2c314', '#12306e', { pattern: 'sash', sponsor: 'PFLASTERKÖNIG' }), text: 'Der Erzrivale. Die Verbandskästen sind schon bestellt.',
    squad: ['Granit', 'Beißer', 'Säge', 'Klotz', 'Axthelm', 'Raufer', 'Splitter', 'Kante', 'Peitsch', 'Henker', 'Sturm'] },
  { name: 'Dynamo Prellung', short: 'DYN', wx: ['abend', 'klar'], diff: .44, aggr: .65, tough: 1.12, color: '#b3243a', fans: ['#8f1d2c', '#d9b64a'], gk: '#8a8f96', kit: kit('#8f1d2c', '#d9b64a', { pattern: 'hoop', sponsor: 'EISSPRAY 3000' }), text: 'Schnell, eingespielt und schlecht gelaunt.',
    squad: ['Bluterguss', 'Quetsch', 'Stauch', 'Zerrung', 'Hämatom', 'Veilchen', 'Krampf', 'Schwellung', 'Humpel', 'Wadenbeiß', 'Stich'] },
  { name: 'Lok Trümmerbruch', short: 'LOK', wx: ['nacht', 'regen'], diff: .58, aggr: .75, tough: 1.2, color: '#1d9c94', fans: ['#0f6b6b', '#101214'], gk: '#f2c314', kit: kit('#0f6b6b', '#101214', { pattern: 'stripes', ink: '#f2f2ee', shortInk: '#f2f2ee', sponsor: 'GIPSWERK OST' }), text: 'Fahren über alles, was auf dem Gleis steht.',
    squad: ['Prellbock', 'Weiche', 'Kessel', 'Schwelle', 'Amboss', 'Hammerl', 'Bremser', 'Dampf', 'Funke', 'Entgleis', 'Schiene'] },
  { name: 'Inter Exitus', short: 'EXI', wx: ['nacht', 'klar'], diff: .74, aggr: .85, tough: 1.3, color: '#d8dade', fans: ['#17181b', '#c8102e'], gk: '#c8e010', kit: kit('#17181b', '#c8102e', { pattern: 'sash', ink: '#f4f4f0', shorts: '#17181b', shortInk: '#f4f4f0', sponsor: 'BESTATTER MOOS' }), text: 'Meister der letzten neun Jahre. Niemand hat ein Rückspiel erlebt.',
    squad: ['Schnitter', 'Gruft', 'Sarg', 'Ruhe', 'Asche', 'Nachruf', 'Kranz', 'Totenstill', 'Urne', 'Finster', 'Exodus'] },
];
CLUBS.forEach((c, i) => { c.id = i; c.kit.id = 'c' + i; c.kit.crest = c.short; c.gkKit = { long: true, glove: '#f4f4f0', glove2: '#15161a', id: 'g' + i, crest: c.short, shirt: c.gk, alt: '#1c1d20', trim: '#1c1d20', shorts: '#1c1d20', socks: c.gk, ink: '#15161a', shortInk: '#ffffff', pattern: '', sponsor: c.kit.sponsor }; });
export const BENCH = ['Azubi', 'Praktikant', 'Zivi', 'Neffe', 'Platzwart', 'Busfahrer', 'Zeugwart', 'Schwager', 'Hausmeister', 'Nachbar', 'Lehrling'];
export const LIVES = 3;
const KEY = 'blutgraetsche_liga', fresh = () => ({ stage: 0, lost: 0, out: [], titles: 0, log: [] });
export const season = fresh();
try { const s = JSON.parse(localStorage[KEY] || 'null'); if (s && Number.isInteger(s.stage) && s.stage >= 0 && s.stage < CLUBS.length && s.lost >= 0 && s.lost < LIVES && Array.isArray(s.out)) Object.assign(season, { stage: s.stage, lost: s.lost | 0, out: [...new Set(s.out)].filter(i => Number.isInteger(i) && i >= 0 && i < 11).slice(0, 9), titles: Math.max(0, s.titles | 0), log: Array.isArray(s.log) ? s.log.filter(t => typeof t === 'string').slice(0, 6) : [] }); } catch { }
const save = () => { try { localStorage[KEY] = JSON.stringify(season); } catch { } };
export const nextClub = () => CLUBS[season.stage];
/** books a league match; result: 1 win, 0 draw, -1 defeat; injured: squad indices. Returns what to tell the player. */
export function book(result, score, injured) {
  const club = nextClub(); season.out = injured.slice(0, 9); let title = null, text;
  if (result > 0) { season.log[season.stage] = score; season.stage++; if (season.stage === CLUBS.length) { season.titles++; season.stage = 0; season.lost = 0; season.log = []; season.out = []; title = 'Meister!'; text = 'Alle sechs Vereine geschlagen. Der Pokal ist verbeult, passt also. Die nächste Saison beginnt von vorn.'; } else text = `Weiter geht es gegen ${nextClub().name}.`; }
  else if (result === 0) text = `Unentschieden. ${club.name} will es noch einmal wissen.`;
  else { season.lost++; if (season.lost >= LIVES) { season.stage = 0; season.lost = 0; season.log = []; season.out = []; title = 'Saison vorbei'; text = 'Dritte Niederlage. Der Vorstand hat den Kader und den Bus verkauft. Neuer Anlauf ab Spieltag 1.'; } else text = `Niederlage ${season.lost} von ${LIVES}. Noch ein Versuch gegen ${club.name}.`; }
  save(); return { title, text };
}
/** the ladder in the menu */
export function table(el, names) {
  el.innerHTML = ''; const ol = document.createElement('ol'); CLUBS.forEach((c, i) => { const li = document.createElement('li'), s = i < season.stage ? 'won' : i === season.stage ? 'now' : 'todo'; li.className = s; const f = document.createElement('i'), b = document.createElement('b'), t = document.createElement('span'); f.style.background = `linear-gradient(90deg,${c.kit.shirt} 50%,${c.kit.alt} 50%)`; b.textContent = c.name; t.textContent = s === 'won' ? season.log[i] || 'besiegt' : s === 'now' ? 'nächster Gegner' : ''; li.append(f, b, t); ol.append(li); });
  const p = document.createElement('p'), n = season.out.map(i => names[i]); p.textContent = nextClub().text + (n.length ? ` Verletzt: ${n.join(', ')}.` : '') + ` Niederlagen: ${season.lost} von ${LIVES}.` + (season.titles ? ` Titel: ${season.titles}.` : ''); el.append(ol, p);
}
