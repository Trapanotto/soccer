// Anzeige während des Spiels: eine Zeile oben, höchstens eine Meldung unten, ab und zu ein großes Wort.
const el = (tag, id, parent) => { const e = document.createElement(tag); e.id = id; parent.append(e); return e; };
const text = (tag, parent) => parent.appendChild(document.createElement(tag));

const LINE_TIME = 4200;      // so lange steht eine Meldung
const HOT_GUARD = 1600;      // so lange verdrängt nur Wichtiges eine wichtige Meldung

export class Hud {
  constructor() {
    const root = el('div', 'hud', document.body);
    const bar = this.bar = el('div', 'stand', root);
    this.home = text('span', bar); this.goals = text('b', bar); this.guest = text('span', bar); this.clock = text('time', bar);
    this.goals.textContent = '0:0'; this.clock.textContent = "1'";
    this.ref = el('div', 'schiri', root); this.ref.setAttribute('role', 'status');
    this.band = el('div', 'band', root);
    const big = this.word = el('div', 'gross', root); big.setAttribute('role', 'status');
    this.wordTop = text('b', big); this.wordSub = text('span', big);
    this.line = el('div', 'zeile', root); this.line.setAttribute('aria-live', 'polite');
    const pause = el('button', 'pause', root); pause.type = 'button'; pause.setAttribute('aria-label', 'Pause'); pause.append(document.createElement('i'));
    this.hideLine = () => this.line.classList.remove('an');
    this.hideWord = () => this.word.classList.remove('an');
    this.hideRef = () => this.ref.classList.remove('an');
    this.reset();
  }

  /** neues Spiel: nichts Altes stehen lassen */
  reset() {
    this.hideLine(); this.hideWord(); this.hideRef(); this.cine(null);
    this.minute = -1; this.refKey = ''; this.refWait = 0; this.hotUntil = 0;
  }

  /** eine Zeile Kommentar; hot = wichtig */
  feed(message, hot = 0) {
    const now = performance.now();
    if (!hot && now < this.hotUntil) return;
    this.hotUntil = hot ? now + HOT_GUARD : 0;
    this.line.textContent = message;
    this.line.className = hot ? 'an heiss' : 'an';
    clearTimeout(this.lineTimer); this.lineTimer = setTimeout(this.hideLine, LINE_TIME);
  }

  big(title, sub = '', seconds = 2) {
    this.wordTop.textContent = title; this.wordSub.textContent = sub || '';
    this.word.classList.remove('an'); void this.word.offsetWidth; this.word.classList.add('an');
    clearTimeout(this.wordTimer); this.wordTimer = setTimeout(this.hideWord, seconds * 1000);
  }

  score(match) {
    const [a, b] = match.teams, now = `${a.score}:${b.score}`, goal = a.score + b.score > 0;
    if (this.goals.textContent === now) return;
    this.goals.textContent = now; this.bar.classList.remove('tor');
    if (goal) { void this.bar.offsetWidth; this.bar.classList.add('tor'); }
  }

  names(match) { this.home.textContent = match.teams[0].short; this.guest.textContent = match.teams[1].short; }

  /** jedes Bild; fasst das Dokument nur an, wenn sich Text ändert */
  tick(match) {
    const played = Math.min(44, match.time / match.cfg.half * 45 | 0), minute = (match.half - 1) * 45 + played + 1;
    if (minute !== this.minute) { this.minute = minute; this.clock.textContent = minute + "'"; }
    if (--this.refWait > 0) return;
    this.refWait = 15; this.showRef(match.tr?.label?.() || '');
  }

  /** Zustand des Schiedsrichters, kurz und nur bei einer Änderung (der Sekundenzähler allein ist keine) */
  showRef(label) {
    const key = label.replace(/ \(.*?\)/, ''), first = !this.refKey;
    if (key === this.refKey) return;
    this.refKey = key; this.refLabel = label;
    if (first || !label) return;
    this.ref.textContent = key; this.ref.classList.add('an');
    clearTimeout(this.refTimer); this.refTimer = setTimeout(this.hideRef, 3200);
  }

  /** Zeitlupe oder Wiederholung: blendet Zeile und Griffe aus, ein Tipp irgendwo überspringt. null beendet. */
  cine(label) {
    if (label === this.cineLabel) return;
    const on = label !== null; this.cineLabel = label; this.band.textContent = label || '';
    if (on) document.body.dataset.cine = ''; else delete document.body.dataset.cine;
  }
}
