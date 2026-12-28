// The season: six clubs, each stronger and nastier than the one before. Injuries last for matches, scars for good, and some men never come back.
const kit = (shirt, second, o = {}) => ({ shirt, alt: second, trim: second, shorts: second, socks: shirt, ink: second, shortInk: shirt, pattern: '', ...o });
export const CLUBS = [
  { name: 'TuS Blechschaden', short: 'TUS', wx: ['abend', 'klar'], diff: .06, aggr: .3, tough: .95, color: '#7fb2de', fans: ['#7fb2de', '#e8ecf0'], gk: '#e2561b', kit: kit('#7fb2de', '#f0f2f4', { pattern: 'stripes', ink: '#14283c', trim: '#14283c', shortInk: '#14283c', sponsor: 'BEULENDOKTOR' }), text: 'Thekenmannschaft. Treffen selten, dann aber das Schienbein.',
    squad: ['Kotflügel', 'Delle', 'Rost', 'Auspuff', 'Zündler', 'Keilriem', 'Kolben', 'Vergaser', 'Tacho', 'Hupe', 'Beule'] },
  { name: 'SpVgg Grobmotorik', short: 'GRO', wx: ['abend', 'regen'], diff: .24, aggr: .45, tough: 1, color: '#7d45b0', fans: ['#6a2f9c', '#e4dcc0'], gk: '#c9d3da', kit: kit('#5b2a86', '#e9e4d2', { sponsor: 'MUSKELKATER' }), text: 'Viel Kraft, wenig Gefühl. Kommen zu spät, aber sie kommen.',
    squad: ['Tapsig', 'Pranke', 'Rempler', 'Schubser', 'Trampel', 'Bolzer', 'Wucht', 'Stampfer', 'Holzfuß', 'Grobian', 'Rammbock'] },
  { name: 'FC Knochenbruch', short: 'FCK', wx: ['nacht', 'klar'], diff: .42, aggr: .55, tough: 1.05, color: '#f2c314', fans: ['#e0b414', '#12306e'], gk: '#e2561b', kit: kit('#f2c314', '#12306e', { pattern: 'sash', sponsor: 'PFLASTERKÖNIG' }), text: 'Der Erzrivale. Die Verbandskästen sind schon bestellt.',
    squad: ['Granit', 'Beißer', 'Säge', 'Klotz', 'Axthelm', 'Raufer', 'Splitter', 'Kante', 'Peitsch', 'Henker', 'Sturm'] },
  { name: 'Dynamo Prellung', short: 'DYN', wx: ['abend', 'klar'], diff: .68, aggr: .65, tough: 1.12, color: '#b3243a', fans: ['#8f1d2c', '#d9b64a'], bent: .25, gk: '#8a8f96', kit: kit('#8f1d2c', '#d9b64a', { pattern: 'hoop', sponsor: 'EISSPRAY 3000' }), text: 'Schnell, eingespielt und schlecht gelaunt.',
    squad: ['Bluterguss', 'Quetsch', 'Stauch', 'Zerrung', 'Hämatom', 'Veilchen', 'Krampf', 'Schwellung', 'Humpel', 'Wadenbeiß', 'Stich'] },
  { name: 'Lok Trümmerbruch', short: 'LOK', wx: ['nacht', 'regen'], diff: .9, aggr: .75, tough: 1.2, color: '#1d9c94', fans: ['#0f6b6b', '#101214'], bent: .5, gk: '#f2c314', kit: kit('#0f6b6b', '#101214', { pattern: 'stripes', ink: '#f2f2ee', shortInk: '#f2f2ee', sponsor: 'GIPSWERK OST' }), text: 'Fahren über alles, was auf dem Gleis steht.',
    squad: ['Prellbock', 'Weiche', 'Kessel', 'Schwelle', 'Amboss', 'Hammerl', 'Bremser', 'Dampf', 'Funke', 'Entgleis', 'Schiene'] },
  { name: 'Inter Exitus', short: 'EXI', wx: ['nacht', 'klar'], diff: 1, aggr: .85, tough: 1.3, color: '#d8dade', fans: ['#17181b', '#c8102e'], bent: .8, gk: '#c8e010', kit: kit('#17181b', '#c8102e', { pattern: 'sash', ink: '#f4f4f0', shorts: '#17181b', shortInk: '#f4f4f0', sponsor: 'BESTATTER MOOS' }), text: 'Meister der letzten neun Jahre. Niemand hat ein Rückspiel erlebt.',
    squad: ['Schnitter', 'Gruft', 'Sarg', 'Ruhe', 'Asche', 'Nachruf', 'Kranz', 'Totenstill', 'Urne', 'Finster', 'Exodus'] },
];
CLUBS.forEach((c, i) => { c.id = i; c.kit.id = 'c' + i; c.kit.crest = c.short; c.gkKit = { long: true, glove: '#f4f4f0', glove2: '#15161a', id: 'g' + i, crest: c.short, shirt: c.gk, alt: '#1c1d20', trim: '#1c1d20', shorts: '#1c1d20', socks: c.gk, ink: '#15161a', shortInk: '#ffffff', pattern: '', sponsor: c.kit.sponsor }; });
export const BENCH = ['Azubi', 'Praktikant', 'Zivi', 'Neffe', 'Platzwart', 'Busfahrer', 'Zeugwart', 'Schwager', 'Hausmeister', 'Nachbar', 'Lehrling'];
export const LIVES = 3;
const KEY = 'blutgraetsche_liga', fresh = () => ({ stage: 0, lost: 0, titles: 0, log: [], inj: {}, wear: {}, scars: {}, hurt: {}, heirs: {}, cash: 3, foe: [], feud: null });
const HEIRS = ['Knochen jr.', 'Splitt', 'Zement', 'Wühler', 'Pfosten', 'Bagger', 'Wilde', 'Riegel', 'Dachlatte', 'Kantholz', 'Schotter', 'Presslufth.', 'Mörtel', 'Brocken', 'Stemmeisen', 'Kuhfuß'];
const DIAG = [, ['Platzwunde', 'Gehirnerschütterung', 'Schulter ausgekugelt'], ['Rippenbruch', 'Kieferbruch', 'Bänderriss'], ['Schienbeinbruch', 'Trümmerbruch', 'Kniescheibe weg']];
const JOBS = ['macht jetzt eine Würstchenbude auf', 'wird Fernsehexperte', 'züchtet ab sofort Brieftauben', 'verkauft künftig Versicherungen', 'eröffnet ein Sanitätshaus', 'schreibt seine Memoiren, diktiert sie aber'];
const rnd = () => Math.random(), pick = l => l[rnd() * l.length | 0], games = n => n === 1 ? '1 Spiel' : n + ' Spiele';
export const season = fresh();
export const outList = () => Object.keys(season.inj).map(Number);
export const roster = names => names.map((n, i) => season.heirs[i] || n);
/** what the match has to know about the squad */
export const brief = names => ({ out: outList(), names: roster(names), wear: season.wear, scars: season.scars, foe: season.foe, feud: season.feud, cash: season.cash, bent: nextClub().bent || 0 });
export const injured = names => { const l = roster(names); return outList().map(i => `${l[i]} (${season.inj[i].what}, ${games(season.inj[i].n)})`); };
try { const s = JSON.parse(localStorage[KEY] || 'null'); if (s && Number.isInteger(s.stage) && s.stage >= 0 && s.stage < CLUBS.length && s.lost >= 0 && s.lost < LIVES) Object.assign(season, load(s), { stage: s.stage, lost: s.lost | 0, titles: Math.max(0, s.titles | 0), log: Array.isArray(s.log) ? s.log.filter(t => typeof t === 'string').slice(0, 6) : [] }); } catch { }
function load(s) { // only plausible values get in; older saves only had a list of who misses the next match
  const by = (o, f) => { const r = {}; if (o && typeof o === 'object') for (const k in o) if (/^(\d|10)$/.test(k)) { const v = f(o[k]); if (v) r[k] = v; } return r; }, num = (a, b) => v => Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : 0, text = v => typeof v === 'string' && v.length < 24 ? v : null;
  const inj = by(s.inj, v => v && v.n >= 1 && v.n <= 3 && text(v.what) ? { n: v.n | 0, what: v.what } : null); if (!s.inj && Array.isArray(s.out)) for (const i of s.out) if (Number.isInteger(i) && i >= 0 && i < 11) inj[i] = { n: 1, what: DIAG[1][0] };
  return { inj, wear: by(s.wear, num(0, .4)), scars: by(s.scars, v => num(0, 4)(v) | 0), hurt: by(s.hurt, v => num(0, 99)(v) | 0), heirs: by(s.heirs, text), cash: Number.isInteger(s.cash) ? Math.min(9, Math.max(0, s.cash)) : 3, foe: Array.isArray(s.foe) ? [...new Set(s.foe)].filter(i => Number.isInteger(i) && i >= 0 && i < 11).slice(0, 5) : [], feud: s.feud && Number.isInteger(s.feud.i) && text(s.feud.name) ? { i: s.feud.i, name: s.feud.name } : null };
}
const save = () => { try { localStorage[KEY] = JSON.stringify(season); } catch { } };
export const nextClub = () => CLUBS[season.stage];
/** One match served, the new casualties are booked. o.men: [{ i, ko, red, legs }] of the own squad. Returns lines for the result screen. */
function hospital(o, names) {
  const S = season, news = []; for (const i in S.wear) if ((S.wear[i] -= .12) <= .02) delete S.wear[i]; for (const i in S.inj) if (--S.inj[i].n <= 0) { S.wear[i] = /sperre/.test(S.inj[i].what) ? 0 : .24; if (!S.wear[i]) delete S.wear[i]; delete S.inj[i]; news.push(`${roster(names)[i]} ist wieder dabei.`); }
  for (const { i, ko, red, sev = .7, legs = 0 } of o.men || []) {
    const n = roster(names)[i]; if (!ko) { if (red && Object.keys(S.inj).length < 5) S.inj[i] = { n: 1, what: 'Rotsperre' }; else if (legs > .5) S.wear[i] = Math.max(S.wear[i] || 0, .14); continue; }
    const h = S.hurt[i] = (S.hurt[i] || 0) + 1; if (rnd() < .04 + .16 * (h - 1)) { const used = Object.values(S.heirs), free = HEIRS.filter(x => !used.includes(x)); S.heirs[i] = pick(free); delete S.hurt[i]; delete S.scars[i]; delete S.wear[i]; delete S.inj[i]; news.unshift(`Karriereende: ${n} ${pick(JOBS)}. Für ihn kommt ${S.heirs[i]} aus der Jugend.`); continue; }
    S.scars[i] = Math.min(4, (S.scars[i] || 0) + 1); if (Object.keys(S.inj).length >= 5) { S.wear[i] = .3; continue; } const r = rnd() - sev * .12, d = r < .18 ? 3 : r < .45 ? 2 : 1; S.inj[i] = { n: d, what: pick(DIAG[d]) };
  }
  return news;
}
/** books a league match; result: 1 win, 0 draw, -1 defeat; o: { men, cash, foe, feud }. Returns what to tell the player. */
export function book(result, score, o, names) {
  const club = nextClub(), news = hospital(o, names); season.cash = Math.min(9, o.cash ?? season.cash); let title = null, text; season.foe = result > 0 ? [] : (o.foe || []).slice(0, 5); season.feud = result > 0 ? null : o.feud || null; if (result > 0) season.cash = Math.min(9, season.cash + 1);
  if (result > 0) { season.log[season.stage] = score; season.stage++; if (season.stage === CLUBS.length) { season.titles++; season.stage = 0; season.lost = 0; season.log = []; season.inj = {}; season.wear = {}; title = 'Meister!'; text = 'Alle sechs Vereine geschlagen. Der Pokal ist verbeult, passt also. Die nächste Saison beginnt von vorn.'; } else text = `Weiter geht es gegen ${nextClub().name}.`; }
  else if (result === 0) text = `Unentschieden. ${club.name} will es noch einmal wissen.`;
  else { season.lost++; if (season.lost >= LIVES) { season.stage = 0; season.lost = 0; Object.assign(season, { ...fresh(), titles: season.titles }); news.length = 0; title = 'Saison vorbei'; text = 'Dritte Niederlage. Der Vorstand hat den Kader und den Bus verkauft. Neuer Anlauf ab Spieltag 1.'; } else text = `Niederlage ${season.lost} von ${LIVES}. Noch ein Versuch gegen ${club.name}.`; }
  save(); return { title, text, news };
}
/** the ladder in the menu */
export function table(el, names) {
  el.innerHTML = ''; const ol = document.createElement('ol'); CLUBS.forEach((c, i) => { const li = document.createElement('li'), s = i < season.stage ? 'won' : i === season.stage ? 'now' : 'todo'; li.className = s; const f = document.createElement('i'), b = document.createElement('b'), t = document.createElement('span'); f.style.background = `linear-gradient(90deg,${c.kit.shirt} 50%,${c.kit.alt} 50%)`; b.textContent = c.name; t.textContent = s === 'won' ? season.log[i] || 'besiegt' : s === 'now' ? 'nächster Gegner' : ''; li.append(f, b, t); ol.append(li); });
  const p = document.createElement('p'), n = injured(names); p.textContent = nextClub().text + (n.length ? ` Es fehlen: ${n.join(', ')}.` : '') + ` Niederlagen: ${season.lost} von ${LIVES}. Umschläge für den Schiri: ${season.cash}.` + (season.titles ? ` Titel: ${season.titles}.` : ''); el.append(ol, p);
}
