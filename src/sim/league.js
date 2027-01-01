// Die Saison: sechs Vereine, jeder stärker und gemeiner als der vorige. Verletzungen dauern Spiele, Narben bleiben,
// und mancher kommt nie zurück.
import { clamp, pick, rand } from '../core/math.js';

const kit = (shirt, second, more = {}) => ({
  shirt, alt: second, trim: second, shorts: second, socks: shirt, ink: second, shortInk: shirt, pattern: '', ...more,
});
/** diff: Spielstärke 0..1, aggr: Härte, tough: Nehmerqualität, bent: Chance, dass der Schiri schon bezahlt ist */
export const CLUBS = [
  {
    name: 'TuS Blechschaden', short: 'TUS', wx: ['abend', 'klar'], diff: .26, aggr: .3, tough: .95,
    color: '#7fb2de', fans: ['#7fb2de', '#e8ecf0'], gk: '#e2561b',
    kit: kit('#7fb2de', '#f0f2f4', { pattern: 'stripes', ink: '#14283c', trim: '#14283c', shortInk: '#14283c',
      sponsor: 'BEULENDOKTOR' }),
    text: 'Thekenmannschaft. Treffen selten, dann aber das Schienbein.',
    squad: ['Kotflügel', 'Delle', 'Rost', 'Auspuff', 'Zündler', 'Keilriem', 'Kolben', 'Vergaser', 'Tacho', 'Hupe', 'Beule'],
  },
  {
    name: 'SpVgg Grobmotorik', short: 'GRO', wx: ['abend', 'regen'], diff: .38, aggr: .45, tough: 1,
    color: '#7d45b0', fans: ['#6a2f9c', '#e4dcc0'], gk: '#c9d3da',
    kit: kit('#5b2a86', '#e9e4d2', { sponsor: 'MUSKELKATER' }),
    text: 'Viel Kraft, wenig Gefühl. Kommen zu spät, aber sie kommen.',
    squad: ['Tapsig', 'Pranke', 'Rempler', 'Schubser', 'Trampel', 'Bolzer', 'Wucht', 'Stampfer', 'Holzfuß', 'Grobian', 'Rammbock'],
  },
  {
    name: 'FC Knochenbruch', short: 'FCK', wx: ['nacht', 'klar'], diff: .5, aggr: .55, tough: 1.05,
    color: '#f2c314', fans: ['#e0b414', '#12306e'], gk: '#e2561b',
    kit: kit('#f2c314', '#12306e', { pattern: 'sash', sponsor: 'PFLASTERKÖNIG' }),
    text: 'Der Erzrivale. Die Verbandskästen sind schon bestellt.',
    squad: ['Granit', 'Beißer', 'Säge', 'Klotz', 'Axthelm', 'Raufer', 'Splitter', 'Kante', 'Peitsch', 'Henker', 'Sturm'],
  },
  {
    name: 'Dynamo Prellung', short: 'DYN', wx: ['abend', 'klar'], diff: .68, aggr: .65, tough: 1.12,
    color: '#b3243a', fans: ['#8f1d2c', '#d9b64a'], bent: .25, gk: '#8a8f96',
    kit: kit('#8f1d2c', '#d9b64a', { pattern: 'hoop', sponsor: 'EISSPRAY 3000' }),
    text: 'Schnell, eingespielt und schlecht gelaunt.',
    squad: ['Bluterguss', 'Quetsch', 'Stauch', 'Zerrung', 'Hämatom', 'Veilchen', 'Krampf', 'Schwellung', 'Humpel', 'Wadenbeiß', 'Stich'],
  },
  {
    name: 'Lok Trümmerbruch', short: 'LOK', wx: ['nacht', 'regen'], diff: .85, aggr: .75, tough: 1.2,
    color: '#1d9c94', fans: ['#0f6b6b', '#101214'], bent: .5, gk: '#f2c314',
    kit: kit('#0f6b6b', '#101214', { pattern: 'stripes', ink: '#f2f2ee', shortInk: '#f2f2ee', sponsor: 'GIPSWERK OST' }),
    text: 'Fahren über alles, was auf dem Gleis steht.',
    squad: ['Prellbock', 'Weiche', 'Kessel', 'Schwelle', 'Amboss', 'Hammerl', 'Bremser', 'Dampf', 'Funke', 'Entgleis', 'Schiene'],
  },
  {
    name: 'Inter Exitus', short: 'EXI', wx: ['nacht', 'klar'], diff: .93, aggr: .85, tough: 1.3,
    color: '#d8dade', fans: ['#17181b', '#c8102e'], bent: .8, gk: '#c8e010',
    kit: kit('#17181b', '#c8102e', { pattern: 'sash', ink: '#f4f4f0', shorts: '#17181b', shortInk: '#f4f4f0',
      sponsor: 'BESTATTER MOOS' }),
    text: 'Meister der letzten neun Jahre. Niemand hat ein Rückspiel erlebt.',
    squad: ['Schnitter', 'Gruft', 'Sarg', 'Ruhe', 'Asche', 'Nachruf', 'Kranz', 'Totenstill', 'Urne', 'Finster', 'Exodus'],
  },
];
CLUBS.forEach((club, i) => {
  club.id = i; club.kit.id = 'c' + i; club.kit.crest = club.short;
  club.gkKit = {
    id: 'g' + i, long: true, glove: '#f4f4f0', glove2: '#15161a', crest: club.short, sponsor: club.kit.sponsor,
    shirt: club.gk, alt: '#1c1d20', trim: '#1c1d20', shorts: '#1c1d20', socks: club.gk, ink: '#15161a', shortInk: '#ffffff', pattern: '',
  };
});

/** wer für Verletzte einspringt */
export const BENCH = ['Azubi', 'Praktikant', 'Zivi', 'Neffe', 'Platzwart', 'Busfahrer', 'Zeugwart', 'Schwager', 'Hausmeister', 'Nachbar', 'Lehrling'];
/** so viele Niederlagen beenden die Saison */
export const LIVES = 3;

const HEIRS = [
  'Knochen jr.', 'Splitt', 'Zement', 'Wühler', 'Pfosten', 'Bagger', 'Wilde', 'Riegel',
  'Dachlatte', 'Kantholz', 'Schotter', 'Presslufth.', 'Mörtel', 'Brocken', 'Stemmeisen', 'Kuhfuß',
];
const DIAGNOSES = [
  null,
  ['Platzwunde', 'Gehirnerschütterung', 'Schulter ausgekugelt'],
  ['Rippenbruch', 'Kieferbruch', 'Bänderriss'],
  ['Schienbeinbruch', 'Trümmerbruch', 'Kniescheibe weg'],
];
const JOBS = [
  'macht jetzt eine Würstchenbude auf', 'wird Fernsehexperte', 'züchtet ab sofort Brieftauben',
  'verkauft künftig Versicherungen', 'eröffnet ein Sanitätshaus', 'schreibt seine Memoiren, diktiert sie aber',
];
const BAN = 'Rotsperre', MAX_MISSING = 5, MAX_CASH = 9;
const games = n => n === 1 ? '1 Spiel' : n + ' Spiele';

// ---------- Spielstand ----------
const KEY = 'blutgraetsche_liga';
/**
 * stage: nächster Gegner, lost: Niederlagen, log: Ergebnisse, inj: { Spieler: { n, what } }, wear: angeschlagene Beine,
 * scars, hurt: wie oft schon k. o., heirs: Nachfolger, cash: Umschläge, foe: im letzten Spiel erledigte Gegner, feud: wen sie hassen
 */
const fresh = () => ({ stage: 0, lost: 0, titles: 0, log: [], inj: {}, wear: {}, scars: {}, hurt: {}, heirs: {}, cash: 3, foe: [], feud: null });
export const season = fresh();
restore();

/** nur glaubwürdige Werte kommen hinein, der Speicher kann kaputt oder gesperrt sein */
function restore() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!s || !Number.isInteger(s.stage) || !CLUBS[s.stage] || !(s.lost >= 0 && s.lost < LIVES)) return;
    Object.assign(season, {
      stage: s.stage, lost: s.lost | 0, titles: Number.isFinite(s.titles) ? Math.max(0, Math.floor(s.titles)) : 0,
      log: Array.isArray(s.log) ? s.log.slice(0, 6).map(t => word(t)) : [],
      inj: perPlayer(s.inj, injury), wear: perPlayer(s.wear, v => finite(v, 0, .4)), scars: perPlayer(s.scars, v => finite(v, 0, 4) | 0),
      hurt: perPlayer(s.hurt, v => finite(v, 0, 99) | 0), heirs: perPlayer(s.heirs, word),
      cash: Number.isInteger(s.cash) ? clamp(s.cash, 0, MAX_CASH) : 3,
      foe: Array.isArray(s.foe) ? [...new Set(s.foe)].filter(isPlayer).slice(0, 5) : [],
      feud: s.feud && isPlayer(s.feud.i) && word(s.feud.name) ? { i: s.feud.i, name: s.feud.name } : null,
    });
    if (!s.inj && Array.isArray(s.out)) for (const i of s.out) if (isPlayer(i)) season.inj[i] = { n: 1, what: DIAGNOSES[1][0] }; // sehr alte Spielstände
  } catch { /* dann eben eine neue Saison */ }
}
function finite(v, lo, hi) { return Number.isFinite(v) ? clamp(v, lo, hi) : 0; }
function word(v) { return typeof v === 'string' && v.length < 24 ? v : null; }
function isPlayer(i) { return Number.isInteger(i) && i >= 0 && i < 11; }
function injury(v) { return v && v.n >= 1 && v.n <= 3 && word(v.what) ? { n: v.n | 0, what: v.what } : null; }
function perPlayer(from, check) {
  const out = {}; if (!from || typeof from !== 'object') return out;
  for (const k in from) { const v = /^(\d|10)$/.test(k) && check(from[k]); if (v) out[k] = v; }
  return out;
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(season)); } catch { /* privates Fenster: gilt nur bis zum Neuladen */ } }

// ---------- Auskunft ----------
export const nextClub = () => CLUBS[season.stage];
export const outList = () => Object.keys(season.inj).map(Number);
/** Namen der eigenen Elf, Nachfolger eingerechnet */
export const roster = names => names.map((n, i) => season.heirs[i] || n);
/** was das Spiel über den Kader wissen muss */
export const brief = names => ({
  out: outList(), names: roster(names), wear: season.wear, scars: season.scars, foe: season.foe, feud: season.feud, cash: season.cash, bent: nextClub().bent || 0,
});
export function injured(names) {
  const own = roster(names); return outList().map(i => `${own[i]} (${season.inj[i].what}, ${games(season.inj[i].n)})`);
}
/** die Leiter fürs Menü; state: 'won' | 'now' | 'todo' */
export const table = () => CLUBS.map((c, i) => ({
  name: c.name, short: c.short, colors: [c.kit.shirt, c.kit.alt], text: c.text,
  state: i < season.stage ? 'won' : i === season.stage ? 'now' : 'todo', result: i < season.stage ? season.log[i] || 'besiegt' : '',
}));

// ---------- nach dem Spiel ----------
/** ein Spiel abgesessen: Beine erholen sich, Sperren und Verletzungen laufen ab */
function recover(news, own) {
  const { wear, inj } = season;
  for (const i in wear) if ((wear[i] -= .12) <= .02) delete wear[i];
  for (const i in inj) {
    if (--inj[i].n > 0) continue;
    if (inj[i].what === BAN) delete wear[i]; else wear[i] = .24;
    delete inj[i]; news.push(`${own[i]} ist wieder dabei.`);
  }
}
function retire(i, name, news) {
  const used = Object.values(season.heirs), heir = pick(HEIRS.filter(n => !used.includes(n)));
  for (const list of [season.hurt, season.scars, season.wear, season.inj]) delete list[i];
  season.heirs[i] = heir; news.unshift(`Karriereende: ${name} ${pick(JOBS)}. Für ihn kommt ${heir} aus der Jugend.`);
}
/** man: { i, ko, red, sev, legs } */
function admit(man, name, news) {
  const { i, ko, red, sev = .7, legs = 0 } = man, { inj, wear, scars, hurt } = season, full = Object.keys(inj).length >= MAX_MISSING;
  if (!ko) {
    if (red && !full) inj[i] = { n: 1, what: BAN }; else if (legs > .5) wear[i] = Math.max(wear[i] || 0, .14);
    return;
  }
  hurt[i] = (hurt[i] || 0) + 1;
  if (rand() < .04 + .16 * (hurt[i] - 1)) { retire(i, name, news); return; }
  scars[i] = Math.min(4, (scars[i] || 0) + 1); if (full) { wear[i] = .3; return; }
  const r = rand() - sev * .12, n = r < .18 ? 3 : r < .45 ? 2 : 1; inj[i] = { n, what: pick(DIAGNOSES[n]) };
}
function champion() {
  Object.assign(season, { titles: season.titles + 1, stage: 0, lost: 0, log: [], inj: {}, wear: {} });
  return { title: 'Meister!', text: 'Alle sechs Vereine geschlagen. Der Pokal ist verbeult, passt also. Die nächste Saison beginnt von vorn.' };
}
function won(score) {
  season.cash = Math.min(MAX_CASH, season.cash + 1); season.log[season.stage] = score; season.stage++;
  return season.stage === CLUBS.length ? champion() : { title: null, text: `Weiter geht es gegen ${nextClub().name}.` };
}
function defeated(club) {
  season.lost++;
  if (season.lost < LIVES) return { title: null, text: `Niederlage ${season.lost} von ${LIVES}. Noch ein Versuch gegen ${club.name}.` };
  Object.assign(season, { ...fresh(), titles: season.titles });
  return { title: 'Saison vorbei', text: 'Dritte Niederlage. Der Vorstand hat den Kader und den Bus verkauft. Neuer Anlauf ab Spieltag 1.' };
}
/**
 * Bucht ein Ligaspiel. result: 1 Sieg, 0 Remis, -1 Niederlage; o: { men, cash, foe, feud } wie von match.report().
 * Liefert { title, text, news } für die Anzeige.
 */
export function book(result, score, o, names) {
  const club = nextClub(), own = roster(names), news = [];
  recover(news, own); for (const man of o.men || []) admit(man, own[man.i], news);
  season.cash = clamp(o.cash ?? season.cash, 0, MAX_CASH);
  season.foe = result > 0 ? [] : (o.foe || []).slice(0, 5); season.feud = result > 0 ? null : o.feud || null;
  const said = result > 0 ? won(score) : result < 0 ? defeated(club) : { title: null, text: `Unentschieden. ${club.name} will es noch einmal wissen.` };
  if (result < 0 && said.title) news.length = 0;
  save(); return { ...said, news };
}
