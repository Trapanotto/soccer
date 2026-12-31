// Spielbalance KI gegen KI: node test/balance.mjs [von] [bis] [diff] [aggr] [Sekunden]
// Jede Nummer ist ein Startwert, mehrere Aufrufe mit verschiedenen Bereichen laufen nebeneinander.
import { readFileSync } from 'node:fs';
import { parseCore } from '../src/core/assets.js';
import { seed } from '../src/core/math.js';
import { WX } from '../src/core/ground.js';
import { initRig } from '../src/anim/rig.js';
import { silentEnv } from '../src/sim/silent.js';
import { Match } from '../src/sim/match.js';
import { CLUBS } from '../src/sim/league.js';

const [from = 1, to = 4, diff = .55, aggr = .6, half = 300] = process.argv.slice(2).map(Number);
const file = readFileSync(new URL('../assets/core.bin', import.meta.url));
initRig(parseCore(file.buffer.slice(file.byteOffset, file.byteOffset + file.length)));

const names = ['Tore', 'Schüsse', 'Fouls', 'K.o.', 'Pässe', 'angekommen', 'geführt', 'Drittel', 'Pfiffe', 'Karten', 'Elfmeter', 'Rudel', 'Platzsturm', 'Würfe', 'ms/Takt'];
const rows = [];
for (let s = from; s <= to; s++) {
  seed(s); WX.wet = 0;
  const m = new Match(silentEnv(), { half, diff, aggr, ref: .5, crowd: true, slowmo: false }, CLUBS[diff < .4 ? 0 : diff < .8 ? 2 : 5], {});
  m.bot = true;
  let passes = 0, arrived = 0, pending = null, owned = 0, wide = 0, n = 0, last = null; const pass = m.pass.bind(m);
  m.pass = (p, ...rest) => { passes++; pending = p; pass(p, ...rest); };
  const t0 = process.cpuUsage();
  while (m.state !== 'break' && n < half * 90) {
    m.update(1 / 60); for (const p of m.cast) p.anim(1 / 60, m.ball.pos, 1); n++;
    const o = m.ball.owner; if (o) owned++; if (Math.abs(m.ball.pos.x) > 34) wide++;
    if (o && o !== last) { if (pending && o !== pending) { if (o.team === pending.team) arrived++; pending = null; } last = o; }
  }
  const [a, b] = m.teams, sum = k => a.stats[k] + b.stats[k], L = m.tr.log;
  const row = [a.score + b.score, sum('shots'), sum('fouls'), sum('ko'), passes, arrived / passes, owned / n, wide / n, L.calls[0] + L.calls[1], m.tr.cards.flat().reduce((x, y) => x + y), L.pens, L.brawl, L.inv, L.thrown, process.cpuUsage(t0).user / 1000 / n];
  rows.push(row);
  console.log(`${s}: ${a.score}:${b.score} Schüsse ${a.stats.shots}/${b.stats.shots} Fouls ${a.stats.fouls}/${b.stats.fouls} K.o. ${a.stats.ko}/${b.stats.ko} Mann ${m.count(a)}/${m.count(b)} Zeit ${m.time | 0}${m.koWin ? ' K.o.-Sieg ' + m.koWin.short : ''}`);
}
console.log('Mittel aus ' + rows.length + ': ' + names.map((name, i) => `${name} ${(rows.reduce((x, r) => x + r[i], 0) / rows.length).toFixed(2)}`).join(', '));
