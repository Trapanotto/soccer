// Wer spielt: Namen, Nummern, Aussehen, Grundordnung und Trikots.
import { clamp, rnd } from '../core/math.js';
import { BENCH } from './league.js';

export const KITS = {
  home: {
    id: 'h', shirt: '#dcdcd6', alt: '#15161a', trim: '#b3122a', shorts: '#17181c', socks: '#dcdcd6',
    ink: '#15161a', shortInk: '#ffffff', pattern: 'pin',
  },
  gkH: {
    id: 'gh', long: true, glove: '#f4f4f0', glove2: '#15161a', shirt: '#2fbf5b', alt: '#0e3d20', trim: '#0e3d20', shorts: '#0e3d20',
    socks: '#2fbf5b', ink: '#07210f', shortInk: '#ffffff', pattern: '',
  },
  referee: {
    id: 'ref', shirt: '#ee5f8f', alt: '#ee5f8f', trim: '#15161a', shorts: '#15161a', socks: '#15161a',
    ink: '#15161a', shortInk: '#ffffff', pattern: '',
  },
  steward: {
    id: 'vest', civil: 1, shirt: '#c8e010', alt: '#c8e010', trim: '#9aa3a8', sleeve: '#1b1e24', jacket: '#1b1e24',
    shorts: '#1b1e24', socks: '#1b1e24', ink: '#111', pattern: 'hoop',
  },
};
export const fanKit = (id, color, second) => ({
  id, civil: 1, shirt: color, alt: second, trim: second, sleeve: color, shorts: '#2c3444', socks: '#2c3444', ink: second, pattern: 'hoop',
});

/** Grundordnung: [längs, quer] in -1..1; bei Unterzahl werden die Plätze in der Reihenfolge SLOTS besetzt */
export const FORM = [
  [-.97, 0], [-.56, -.72], [-.68, -.25], [-.68, .25], [-.56, .72], [-.22, -.42], [-.34, 0], [-.22, .42], [.24, -.7], [.32, 0], [.24, .7],
];
export const SLOTS = [2, 3, 6, 9, 1, 4, 5, 7, 8, 10];

/** die eigene Elf */
export const SQUAD = [
  ['Eisenmann', 'Knüppel', 'Hammer', 'Brecher', 'Sense', 'Wutke', 'Stahl', 'Kracher', 'Blitz', 'Reißer', 'Zorn'],
];
const FOE_BENCH = ['Ersatz-Ede', 'Notnagel', 'Lückenbüßer', 'Aushilfe', 'Leihgabe', 'Probespieler', 'Reservist', 'Vertretung', 'Joker', 'Bankdrücker', 'Zaunkönig'];

const NUMBERS = [1, 2, 4, 5, 3, 8, 6, 10, 7, 9, 11];
const PACE = [.9, 1.02, .95, .94, 1.03, 1, .97, 1.01, 1.08, 1.05, 1.07];
const SKILL = [.7, .72, .68, .7, .72, .8, .78, .88, .86, .9, .84];
const WIDTH = [1, 1.05, 1.03, 1.06, .97, 1, 1.02, .98, .96, 1.03, .97];
const TONES = [0, 1, 0, 2, 4, 3, 0, 1, 2, 0, 4];

// Schuhe, Haar, Bart (1 Stoppeln, 2 voll), tätowierter Arm (1 links, 2 rechts), Tape; elf für jede Seite
const LOOKS = [
  { boots: 3 }, { boots: 6, beard: 2, tattoo: 1 }, { boots: 3, hair: 'black', beard: 1 }, { boots: 2, tattoo: 2, tape: 1 },
  { boots: 1, beard: 1 }, { boots: 4, hair: 'blond' }, { boots: 0, beard: 2, tape: 2 }, { boots: 2, captain: 1, tattoo: 1 },
  { boots: 5, hair: 'red' }, { boots: 0, tattoo: 2 }, { boots: 1, hair: 'black', beard: 1 },
  { boots: 0 }, { boots: 3, tattoo: 2, beard: 1 }, { boots: 2, hair: 'blond', beard: 2 }, { boots: 6, tape: 2 },
  { boots: 4, hair: 'black' }, { boots: 5, beard: 2, tattoo: 1 }, { boots: 1, captain: 1 }, { boots: 0, hair: 'red', beard: 1 },
  { boots: 2, tattoo: 1, tape: 1 }, { boots: 3, beard: 1 }, { boots: 4, hair: 'blond', tattoo: 2 },
];

const kitOf = (away, keeper, club) => away ? (keeper ? club.gkKit : club.kit) : keeper ? KITS.gkH : KITS.home;

/**
 * Spieler i einer Elf. season: was die Liga über den Kader weiß (out, names, foe, wear, scars).
 * Liefert { info, av, scale, wear } für den Player.
 */
export function describe(away, i, club, cfg, season) {
  const own = season.names || SQUAD[0];
  const sub = !away && !!season.out?.includes(i);                 // für ihn spielt einer von der Bank
  const reserve = away && !!season.foe?.includes(i);              // den haben wir im letzten Spiel erledigt
  const heir = !away && !sub && own[i] !== SQUAD[0][i];           // Nachfolger nach einem Karriereende
  const lookNr = away ? (club.id * 5 + i) % 11 + 11 : sub ? (i * 7 + 3) % 22 : heir ? (i * 5 + 4) % 22 : i;
  const variant = away ? 11 + i + club.id * 3 : sub ? i + 5 : i;
  let skill = SKILL[i], pace = PACE[i];
  if (sub || reserve) { skill -= .14; pace *= .94; }
  if (heir) { skill -= .05; pace *= 1.01; }
  if (away) skill = clamp(skill + (cfg.diff - .5) * .22, .5, .98);
  const name = away ? (reserve ? FOE_BENCH[i] : club.squad[i]) : sub ? BENCH[i] : own[i];
  const num = sub || reserve ? 12 + i : heir ? 23 + i : NUMBERS[i];
  const tough = rnd(.8, 1.2) * (sub ? .9 : away ? cfg.tough ?? 1 : 1);
  const regular = !away && !sub, wear = regular && season.wear?.[i] || 0;
  const scars = []; if (regular) for (let k = 0; k < (season.scars?.[i] || 0); k++) scars.push(i * 3 + k);
  const size = rnd(.97, 1.045);
  return {
    info: { idx: i, gk: i === 0, name, num, base: FORM[i], pace, skill, tough, anger: rnd(.6, 1.4) },
    av: {
      body: variant % 2, head: (variant * 2 + (variant / 3 | 0)) % 3, tone: TONES[(i * 3 + (away ? 4 + club.id * 2 : 0) + (sub ? 5 : 0)) % 11],
      kit: kitOf(away, i === 0, club), number: String(num), name, look: LOOKS[lookNr], scars, bandage: wear ? (i % 2 ? 'l' : 'r') : '',
    },
    scale: [size * WIDTH[i], size, size * WIDTH[i]], wear,
  };
}
