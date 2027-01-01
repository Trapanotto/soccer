// Menüs über dem laufenden Bild. Ein einziger Bereich, dessen Inhalt je Bildschirm neu geschrieben wird.
import { Hud } from './hud.js';
import { goFullscreen } from './touch.js';
import { OPTIONS, allowed, loadSettings, saveSettings } from './settings.js';

const $ = s => document.querySelector(s);
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ESC[c]);
const main = (act, text) => `<button type="button" class="haupt" data-act="${act}">${esc(text)}</button>`;
const link = (act, text) => `<button type="button" class="leise" data-act="${act}">${esc(text)}</button>`;
const weather = ([sky, wx]) => (sky === 'nacht' ? 'Nachtspiel' : 'Abendspiel') + (wx === 'regen' ? ' im Regen' : '');

const SETTINGS = ['half', 'aggr', 'blood', 'ref', 'vol', 'gfx', 'cam'];
const CONTROLS = {
  touch: [['Links', 'Laufen, über den Rand hinaus Sprint'], ['Pass', 'ohne Ball Tackling, gehalten: Gegner stellen'], ['Schuss', 'halten zum Aufladen, dabei hoch oder runter schieben wählt die Ecke. Ohne Ball Grätsche'], ['Flanke', 'ohne Ball Spieler wechseln'], ['Ellbogen', 'nach oben wischen: Sprungtritt'], ['Beim Schiri', 'Bestechen, Drohen']],
  keys: [['W A S D', 'Laufen'], ['Shift', 'Sprint'], ['J', 'Pass, ohne Ball Tackling, gehalten: Gegner stellen'], ['K halten', 'Schuss, W oder S wählt die Ecke'], ['L', 'Flanke'], ['Q', 'Spieler wechseln'], ['Leertaste', 'Grätsche (ohne Ball)'], ['F', 'Ellbogen, Kopfstoß'], ['E', 'Sprungtritt'], ['B, R', 'Schiri bestechen, bedrohen'], ['C, M, Esc', 'Kamera, Ton, Pause']],
  pad: [['Stick', 'Laufen'], ['RT', 'Sprint'], ['A', 'Pass, ohne Ball Tackling, gehalten: Gegner stellen'], ['B halten', 'Schuss, hoch oder runter wählt die Ecke'], ['Y', 'Flanke'], ['LB', 'Spieler wechseln'], ['X', 'Grätsche (ohne Ball)'], ['RB', 'Ellbogen, Kopfstoß'], ['LT', 'Sprungtritt'], ['Sticks drücken', 'Schiri bestechen, bedrohen'], ['Back, Start', 'Kamera, Pause']],
};

/** Sperre nach dem Einblenden, damit ein hektischer Tastendruck kein Ergebnis wegklickt */
const HOLD = { halbzeit: 800, ende: 800, pause: 250, start: 150 };

export class Ui {
  /** league: Modul src/sim/league.js (CLUBS, LIVES, season, nextClub, table, injured); squad: Namen der eigenen elf */
  constructor({ league = null, squad = [] } = {}) {
    this.league = league; this.squad = squad; this.settings = loadSettings();
    this.hud = new Hud(); this.listeners = Object.create(null); this.screen = 'laden'; this.data = {}; this.armedAt = 0;
    this.box = document.createElement('main'); this.box.id = 'menue'; document.body.append(this.box);
    this.box.addEventListener('click', e => { const b = e.target.closest('button'); if (b) this.click(b); });
    this.box.addEventListener('scroll', () => this.hintMore(), true); addEventListener('resize', () => this.hintMore());
    addEventListener('keydown', e => this.key(e));
    document.addEventListener('bg-nav', e => this.nav(e.detail));
  }

  on(event, fn) { (this.listeners[event] ||= []).push(fn); return this; }
  emit(event, ...args) { for (const fn of this.listeners[event] || []) fn(...args); }

  progress(share, text = '') {
    const bar = $('#linie'), p = Math.round(Math.min(1, Math.max(0, share)) * 100);
    bar.firstElementChild.style.transform = `scaleX(${p / 100})`;
    bar.setAttribute('aria-valuenow', p); if (text) bar.setAttribute('aria-valuetext', text);
  }

  /** Meldung, nach der nur noch Neuladen hilft */
  error(text) {
    this.show('laden'); const f = $('#fehler'); f.hidden = false;
    f.innerHTML = `${esc(text)}<br><a href="">Neu laden</a>`; $('#linie').hidden = true; f.querySelector('a').focus();
  }

  /** 'laden' | 'start' | 'freundschaft' | 'mehr' | 'pause' | 'halbzeit' | 'ende' | null (Spiel) */
  show(screen, data = {}) {
    this.screen = screen; this.data = data; this.asked = 0;
    document.body.dataset.screen = screen || 'spiel';
    if (screen !== null && screen !== 'pause') this.hud.reset();
    this.box.innerHTML = VIEWS[screen]?.(this, data) || ''; this.hintMore();
    const wait = HOLD[screen] || 0, first = (data.focus && this.box.querySelector(`[data-act="${data.focus}"]`)) || this.primary();
    this.armedAt = performance.now() + wait;
    if (first) first.focus({ preventScroll: true }); else document.activeElement?.blur();
    if (wait > 500 && first) { first.setAttribute('aria-disabled', 'true'); setTimeout(() => first.removeAttribute('aria-disabled'), wait); }
    document.dispatchEvent(new CustomEvent('bg-screen', { detail: screen }));
  }

  /** unten ausblenden, solange beim Rollen noch etwas kommt */
  hintMore() { const r = this.box.querySelector('.rolle'); r?.classList.toggle('weiter', r.scrollHeight - r.scrollTop - r.clientHeight > 12); }

  primary() { return this.box.querySelector('.haupt') || this.box.querySelector('button'); }

  /** setzt eine Einstellung, speichert und meldet sie; ungültige Werte werden ignoriert */
  set(key, value) {
    if (!allowed(key, value) || this.settings[key] === value) return;
    this.settings[key] = value; saveSettings(this.settings); this.emit('setting', key, value);
  }

  click(b) {
    if (performance.now() < this.armedAt) return;
    const { act, key, value } = b.dataset;
    if (act) { this.act(act, b); return; }
    if (value === undefined) { this.cycle(b, 1); return; }
    this.set(key, OPTIONS[key].values[value][0]);
    for (const o of b.parentNode.children) o.setAttribute('aria-pressed', o === b);
  }

  /** nächster Wert in der Reihe */
  cycle(b, step) {
    const { key } = b.dataset, list = OPTIONS[key].values, i = list.findIndex(v => v[0] === this.settings[key]);
    const next = list[(i + step + list.length) % list.length];
    this.set(key, next[0]); b.querySelector('b').textContent = next[1];
  }

  act(act, button) {
    if (act === 'mehr') this.show('mehr');
    else if (act === 'freundschaft') { this.set('mode', 'frei'); this.show('freundschaft'); }
    else if (act === 'start') { const from = this.screen; this.set('mode', 'liga'); this.show('start', { focus: from }); }
    else if (act === 'resume') this.emit('resume');
    else if (act === 'quit') this.quit(button);
    else { if (document.body.dataset.input === 'touch') goFullscreen(); this.set('mode', act); this.emit('start', act); }  // 'liga' | 'frei'
  }

  /** Aufgeben fragt nach; ein Doppelklick ist keine Antwort */
  quit(button) {
    if (this.screen === 'ende') { this.emit('quit'); return; }
    const now = performance.now();
    if (this.asked && now - this.asked > 400) { this.emit('quit'); return; }
    this.asked ||= now;
    button.textContent = this.data.league && this.data.begun !== false ? 'Aufgeben? Zählt als Niederlage' : 'Spiel wirklich beenden?';
  }

  key(e) {
    if (!this.screen || this.screen === 'laden' || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code.startsWith('Arrow')) { e.preventDefault(); this.nav(e.code.slice(5).toLowerCase()); }
    else if (e.code === 'Escape' && this.screen !== 'pause') this.nav('back');      // in der Pause meldet die Eingabe Escape selbst
    else if ((e.code === 'Enter' || e.code === 'Space') && e.repeat) e.preventDefault();
  }

  /** Fokus mit Pfeiltasten oder Gamepad bewegen */
  nav(to) {
    if (!this.screen) return;
    const at = this.box.contains(document.activeElement) ? document.activeElement : null;
    if (to === 'ok') { (at || this.primary())?.click(); return; }
    if (to === 'back') { if (this.screen === 'pause') this.act('resume'); else if (this.screen === 'mehr' || this.screen === 'freundschaft') this.act('start'); return; }
    if (at?.classList.contains('regler') && (to === 'left' || to === 'right')) { this.cycle(at, to === 'left' ? -1 : 1); return; }
    const next = at ? nearest(at, this.box.querySelectorAll('button,a'), to) : this.primary();
    if (next) { next.focus(); next.scrollIntoView?.({ block: 'nearest' }); }
    else if (to === 'down') this.box.querySelector('.rolle')?.scrollBy(0, 120);
  }
}

/** nächstes Element in einer Richtung; seitlicher Versatz zählt stärker als Abstand */
function nearest(from, list, to) {
  const a = from.getBoundingClientRect(), vertical = to === 'up' || to === 'down', sign = to === 'up' || to === 'left' ? -1 : 1;
  let best = null, least = 1e9;
  for (const el of list) {
    if (el === from) continue;
    const b = el.getBoundingClientRect(), mx = (b.left + b.right - a.left - a.right) / 2, my = (b.top + b.bottom - a.top - a.bottom) / 2;
    const along = (vertical ? my : mx) * sign;
    const gap = vertical ? Math.max(0, b.left - a.right, a.left - b.right) : Math.abs(my);
    if (along < 6 || !vertical && gap > a.height * .6) continue;
    const cost = along + gap * 2 + (vertical ? Math.abs(b.left - a.left) * .1 : 0);
    if (cost < least) { least = cost; best = el; }
  }
  return best;
}

// ---- Inhalte ----
const VIEWS = {
  start(ui, d) {
    const club = ui.league?.nextClub();
    const next = club ? `<p><b>gegen ${esc(club.name)}</b><br>${d.note ? esc(d.note) : `${esc(club.text)} ${weather(club.wx)}.`}</p>` : '';
    return `<section class="start">${main('liga', 'Anpfiff')}${next}<div class="zeile">${link('freundschaft', 'Freundschaft')}${link('mehr', 'Mehr')}</div></section>`;
  },

  freundschaft(ui) {
    return `<section class="wahl"><h2>Freundschaft</h2>${choice(ui, 'diff')}${choice(ui, 'sky')}${choice(ui, 'wx')}
      <div class="zeile">${main('frei', 'Anpfiff')}${link('start', 'Zurück')}</div></section>`;
  },

  mehr(ui) {
    const device = CONTROLS[document.body.dataset.input] ? document.body.dataset.input : matchMedia('(pointer: coarse)').matches ? 'touch' : 'keys';
    return `<div>${link('start', 'Zurück')}</div><div class="rolle"><div class="mehr"><section><h3>Steuerung</h3><dl>${CONTROLS[device].map(([k, t]) => `<dt>${k}</dt><dd>${t}</dd>`).join('')}</dl></section>
      <section><h3>Einstellungen</h3>${SETTINGS.map(k => slider(ui, k)).join('')}</section>
      <section><h3>Liga</h3>${ladder(ui)}</section>
      <section><h3>Nachweise</h3><p>Spielermodelle und Laufanimationen: Microsoft Rocketbox, <a href="assets/LICENSE-rocketbox.txt" target="_blank" rel="noopener">MIT-Lizenz</a>, © 2020 Microsoft.</p><p>Rasen: ambientCG Grass004, CC0.</p></section></div></div>`;
  },

  pause: (ui, d) => result(ui, d, d.title || 'Pause', main('resume', 'Weiter'), link('quit', d.league ? 'Aufgeben' : 'Beenden'), `<div class="zeile">${quick(ui, 'vol')}${quick(ui, 'cam')}</div>`),
  halbzeit: (ui, d) => result(ui, d, d.title || 'Halbzeit', main('resume', 'Zweite Halbzeit'), link('quit', d.league ? 'Aufgeben' : 'Beenden')),
  ende: (ui, d) => result(ui, d, d.title || d.book?.title || outcome(d.match), main(d.league ? 'liga' : 'frei', d.league ? 'Nächstes Spiel' : 'Revanche'), link('quit', 'Hauptmenü')),
};

function choice(ui, key) {
  const o = OPTIONS[key];
  return `<div role="group" aria-label="${o.label}">${o.values.map(([v, text], i) => `<button type="button" data-key="${key}" data-value="${i}" aria-pressed="${ui.settings[key] === v}">${text}</button>`).join('')}</div>`;
}

/** Einstellung als leiser Link, schaltet reihum weiter */
function quick(ui, key) {
  const o = OPTIONS[key]; return `<button type="button" class="leise" data-key="${key}">${o.label}: <b>${o.values.find(v => v[0] === ui.settings[key])[1]}</b></button>`;
}

function slider(ui, key) {
  const o = OPTIONS[key], now = o.values.find(v => v[0] === ui.settings[key])[1];
  return `<button type="button" class="regler" data-key="${key}"><span>${o.label}${o.note ? ` <small>(${o.note})</small>` : ''}</span><b aria-live="polite">${now}</b></button>`;
}

function ladder(ui) {
  const L = ui.league; if (!L) return '';
  const rows = L.table().map(c => {
    const note = c.state === 'won' ? c.result || 'besiegt' : c.state === 'now' ? 'nächster' : '';
    return `<li class="${c.state}"><i style="border-left-color:${esc(c.colors[0])};border-right-color:${esc(c.colors[1])}"></i><b>${esc(c.name)}</b><span>${esc(note)}</span></li>`;
  });
  const s = L.season, out = L.injured(ui.squad);
  return `<ol>${rows.join('')}</ol><p>Niederlagen: ${s.lost} von ${L.LIVES}. Umschläge für den Schiri: ${s.cash}.${s.titles ? ` Titel: ${s.titles}.` : ''}</p>
    <p>${out.length ? `Es fehlen: ${esc(out.join(', '))}.` : 'Alle Mann an Bord.'}</p>`;
}

function outcome(m) {
  const [a, b] = m.teams;
  if (m.koWin) return `${m.koWin.name} gewinnt durch K.o.`;
  return a.score === b.score ? 'Unentschieden' : a.score > b.score ? 'Sieg!' : 'Niederlage';
}

function result(ui, d, title, primary, quiet, more = '') {
  const m = d.match, [a, b] = m.teams;
  return `<section class="bilanz"><div class="rolle"><div><h2>${esc(title)}</h2>
    <p class="stand"><span>${esc(a.name)}</span> <b>${a.score}:${b.score}</b> <span>${esc(b.name)}</span></p>${aftermath(ui, d)}</div>
    ${statistics(m, d.litres, ui.screen === 'ende')}</div><div class="zeile">${primary}${quiet}</div>${more}</section>`;
}

/** was das Spiel in der Liga bedeutet: d.book ist die Antwort von league.book(), d.note eine freie Zeile */
function aftermath(ui, d) {
  const lines = [];
  if (d.book) {
    lines.push(d.book.text, ...(d.book.news || []).slice(0, 4));
    const out = ui.league?.injured(ui.squad) || []; if (out.length) lines.push(`Es fehlen: ${out.join(', ')}.`);
  }
  if (d.note) lines.push(d.note);
  return lines.length ? `<p class="folgen">${esc(lines.join(' '))}</p>` : '';
}

function statistics(m, litres, final) {
  const [a, b] = m.teams, share = Math.round(m.poss[0] / (m.poss[0] + m.poss[1] || 1) * 100);
  const rows = [['Schüsse', a.stats.shots, b.stats.shots], ['Ballbesitz', share + ' %', 100 - share + ' %'], ['Fouls', a.stats.fouls, b.stats.fouls], ['K.o. verteilt', a.stats.ko, b.stats.ko]];
  if (m.tr?.on) rows.push(['Gelb / Rot', ...m.tr.cards.map(c => c.join(' / '))]);
  const men = [...(m.all || [])], worst = men.filter(p => p.fouls || p.kos).sort((p, q) => (q.kos || 0) * 5 + (q.fouls || 0) - (p.kos || 0) * 5 - (p.fouls || 0))[0];
  const scorers = men.filter(p => p.goals).sort((p, q) => q.goals - p.goals).slice(0, 4).map(p => p.name + (p.goals > 1 ? ` (${p.goals})` : ''));
  const more = [];
  if (scorers.length) more.push(`Tore: ${scorers.join(', ')}.`);
  if (final && worst) more.push(`Schlächter des Tages: ${worst.name}, ${worst.fouls || 0} Fouls, ${worst.kos || 0} K.o.`);
  if (litres > .05) more.push(`${litres.toFixed(1).replace('.', ',')} Liter Blut auf dem Rasen.`);
  return `<div><table>${rows.map(r => `<tr><td>${r[1]}</td><td>${r[0]}</td><td>${r[2]}</td></tr>`).join('')}</table>${more.length ? `<p class="folgen">${esc(more.join(' '))}</p>` : ''}</div>`;
}
