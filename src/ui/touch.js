// Bildschirmgriffe: ein Stick, der unter dem Daumen erscheint, und runde Knöpfe rechts, deren Bedeutung der Spielstand bestimmt.
const ICONS = {
  pass: '<circle cx="5" cy="17" r="3"/><path d="M11 17h10m-4-4 4 4-4 4"/>',
  shoot: '<path d="M3 21V4h18v17"/><circle cx="12" cy="13" r="3.2"/><path d="M12 21v-1.5"/>',
  lob: '<circle cx="4" cy="19" r="2.5"/><path d="M6 14C8 4 17 4 20 16m-4.5-2.5L20 17l2.5-5"/>',
  tackle: '<path d="M8 2v10l-4 5v3h13c3 0 4-2 2-4l-5-3V2"/><path d="M8 7h6"/>',
  slide: '<circle cx="6" cy="6" r="2.5"/><path d="m7 11 4 5 10 1M11 16l-7 2M3 21h18"/>',
  sw: '<path d="M4 9h14m-4-5 5 5M20 15H6m4 5-5-5"/>',
  elbow: '<path d="M4 4h9l2 9-10 7"/><path d="m18 9 4-2m-3.500 6H23m-5 4 3 2.5"/>',
  bribe: '<rect x="3" y="6" width="18" height="13"/><path d="m3 7 9 7 9-7"/>',
  threat: '<path d="M12 3v11"/><circle cx="12" cy="20" r=".8"/>',
};
/** Knopf: Mitte vom rechten und unteren Rand, Durchmesser, Bedeutung [mit Ball, ohne Ball] */
const BUTTONS = [
  { id: 'kPass', x: 62, y: 60, d: 78, acts: ['pass', 'tackle'] },
  { id: 'kShoot', x: 146, y: 54, d: 68, acts: ['shoot', 'slide'] },
  { id: 'kLob', x: 58, y: 146, d: 62, acts: ['lob', 'sw'] },
  { id: 'kElbow', x: 136, y: 134, d: 56, acts: ['elbow', 'elbow'] },
  { id: 'kBribe', x: 56, y: 220, d: 56, acts: ['bribe', 'bribe'], extra: true },
  { id: 'kThreat', x: 126, y: 204, d: 56, acts: ['threat', 'threat'], extra: true },
];
const LABELS = { pass: 'Pass', shoot: 'Schuss halten', lob: 'Flanke', tackle: 'Tackling', slide: 'Grätsche', sw: 'Wechsel', elbow: 'Ellbogen', bribe: 'Bestechen', threat: 'Drohen' };
const FOUL = { slide: 1, elbow: 1 };
const LEARNT = 'blutgraetsche_griffe', STEERED = 'blutgraetsche_stick';
const PRACTICE = 2.5;        // s: nach so viel Lenken braucht es den ruhenden Stick nicht mehr
const TAP = 250;             // ms: kürzer ist auch links ein Tipp, der überspringt
const STICK_ZONE = .45, STICK_R = 56, DEAD = .16;
const GRACE = 200;           // ms: so lange gilt nach einem Ballwechsel noch die alte Bedeutung, falls der Daumen schon unterwegs war
const ELBOW_WAIT = 110;      // ms: so lange kann aus dem Ellbogen noch ein Sprungtritt werden
const SWIPE = 18;            // px nach oben für den Sprungtritt
const NONE = -1;

const buzz = ms => { try { if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(ms); } catch { /* nicht erlaubt: dann eben still */ } };

let leftFullscreen = false;
/** Vollbild, wo es geht (Android), so herum, wie das Gerät gerade gehalten wird. Wer das Vollbild verlässt, wird nicht wieder hineingezwungen. */
export async function goFullscreen() {
  if (leftFullscreen || document.fullscreenElement || !document.fullscreenEnabled) return;
  try {
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    document.addEventListener('fullscreenchange', () => { leftFullscreen = !document.fullscreenElement; }, { once: true });
  } catch { /* geht auch ohne */ }
}

export class Touch {
  /** edge: Sammelstelle für einmalige Tastendrücke; onUse: wird bei jeder Berührung gerufen */
  constructor(edge, onUse) {
    this.edge = edge; this.onUse = onUse;
    this.x = 0; this.y = 0; this.sprint = false; this.active = false;      // Stick: -1..1, y nach oben
    this.aimX = 0; this.aimY = 0; this.aiming = false;                     // Ecke, mit dem Schussfinger gewählt
    this.ball = 0; this.ballBefore = 0; this.changed = -1e9;
    this.stickId = NONE; this.dirty = true; this.radius = STICK_R; this.tapAt = -1e9; this.last = 0;
    this.build();
    addEventListener('resize', () => requestAnimationFrame(() => this.scale())); this.scale();
  }

  get passHeld() { return this.buttons[0].id !== NONE; }
  get shootHeld() { return this.buttons[1].id !== NONE && this.buttons[1].act === 'shoot'; }

  build() {
    const layer = this.layer = document.createElement('div'); layer.id = 'griffe'; layer.setAttribute('aria-hidden', 'true');
    this.base = layer.appendChild(document.createElement('div')); this.base.id = 'stick';
    this.knob = layer.appendChild(document.createElement('div')); this.knob.id = 'daumen';
    this.rest = layer.appendChild(document.createElement('div')); this.rest.id = 'ruhe'; this.rest.innerHTML = '<small>Laufen, weiter: Sprint</small>';
    this.buttons = BUTTONS.map(def => {
      const el = layer.appendChild(document.createElement('div')); el.id = def.id;
      el.className = def.extra ? 'knopf nebenbei' : 'knopf';
      el.style.cssText = `--x:${def.x};--y:${def.y};--d:${def.d}`;
      return { el, def, id: NONE, act: '', shown: !def.extra, cx: 0, cy: 0, r: 0, x0: 0, y0: 0, at: 0, done: false };
    });
    this.label();
    try { if (localStorage.getItem(LEARNT)) layer.classList.add('gelernt'); } catch { /* egal */ }
    this.practice = 0; try { if (localStorage.getItem(STEERED)) this.practised(); } catch { /* egal */ }
    document.body.append(layer);
    const on = (type, fn) => layer.addEventListener(type, fn, { passive: false });
    on('pointerdown', e => this.down(e)); on('pointermove', e => this.move(e));
    on('lostpointercapture', e => this.up(e, true));
    addEventListener('pointerup', e => this.up(e, false), true); addEventListener('pointercancel', e => this.up(e, true), true);  // am Fenster: auch wenn der Finger woanders endet
    for (const type of ['touchstart', 'touchmove', 'touchend', 'contextmenu']) on(type, e => e.cancelable && e.preventDefault());  // kein Zoom, keine Lupe, kein nachgereichter Klick
  }

  /** nach dem ersten Spiel verschwinden die Beschriftungen */
  learnt() { this.layer.classList.add('gelernt'); try { localStorage.setItem(LEARNT, '1'); } catch { /* egal */ } }

  /** wer lenken kann, sieht den Stick nur noch unter dem Daumen */
  practised() { this.practice = PRACTICE; this.rest.remove(); }

  label() {
    for (const b of this.buttons) {
      const act = b.def.acts[this.ball ? 0 : 1];
      if (b.face === act) continue;
      b.face = act; b.el.innerHTML = `<svg viewBox="0 0 24 24">${ICONS[act]}</svg><small>${LABELS[act]}</small>`;
      b.el.classList.toggle('rot', !!FOUL[act]);
    }
  }

  /** Spielstand; ist der Ball frei, bleibt die letzte Bedeutung stehen */
  setContext(c) {
    const ball = c.own ? 1 : c.theirs ? 0 : this.ball;
    if (ball !== this.ball) { this.ballBefore = this.ball; this.ball = ball; this.changed = performance.now(); this.label(); }
    this.reveal(this.buttons[4], !!(c.refNear && c.canBribe)); this.reveal(this.buttons[5], !!c.refNear);
    if (this.foulNear !== !!c.foulNear) { this.foulNear = !!c.foulNear; this.buttons[3].el.classList.toggle('nah', this.foulNear); }
  }
  reveal(b, on) { if (b.shown !== on) { b.shown = on; b.el.classList.toggle('an', on); } }

  /** Größe der Griffe für diesen Schirm; sofort, damit nichts springt, wenn der erste Finger kommt */
  scale() {
    const k = Math.min(1.35, Math.max(.86, Math.min(innerWidth, innerHeight) / 390)); this.dirty = true;
    document.documentElement.style.setProperty('--k', k); this.radius = STICK_R * k;
  }
  /** wo die Knöpfe liegen, wird erst beim ersten Finger gemessen */
  layout() {
    this.dirty = false;
    for (const b of this.buttons) {
      const box = b.el.getBoundingClientRect();
      b.cx = box.left + box.width / 2; b.cy = box.top + box.height / 2; b.r = box.width / 2;
    }
  }

  down(e) {
    if (e.pointerType === 'mouse') return;
    e.preventDefault(); this.onUse();
    if (this.dirty) this.layout();
    try { this.layer.setPointerCapture(e.pointerId); } catch { /* Finger schon wieder weg */ }
    const cine = this.cine; this.tapAt = cine ? performance.now() : -1e9;
    if (cine && e.clientX >= innerWidth * STICK_ZONE) { this.edge.pass = 1; return; }
    const b = cine ? null : this.hit(e.clientX, e.clientY);
    if (b) this.press(b, e); else this.grab(e);
  }
  get cine() { return 'cine' in document.body.dataset; }

  /** der linke Daumen wird zum Stick, auch schon während einer Zeitlupe: dann lenkt er vom ersten Bild an */
  grab(e) {
    if (this.stickId !== NONE || e.clientX >= innerWidth * STICK_ZONE || e.clientY <= 56) return;
    this.stickId = e.pointerId; this.ox = e.clientX; this.oy = e.clientY; this.active = true;
    this.base.classList.add('an'); this.knob.classList.add('an'); this.rest.classList.add('weg'); this.steer(e.clientX, e.clientY);
  }

  /** nächstgelegener freier Knopf, mit großzügigem Rand */
  hit(x, y) {
    let best = null, least = 1e9;
    for (const b of this.buttons) {
      if (!b.shown || b.id !== NONE) continue;
      const d = Math.hypot(x - b.cx, y - b.cy) - b.r;
      if (d < 10 && d < least) { least = d; best = b; }
    }
    return best;
  }

  press(b, e) {
    const now = performance.now(), ball = now - this.changed < GRACE ? this.ballBefore : this.ball;
    b.act = b.def.acts[ball ? 0 : 1]; b.id = e.pointerId; b.x0 = e.clientX; b.y0 = e.clientY; b.at = now; b.done = false;
    b.el.classList.add('gedrueckt'); buzz(b.act === 'elbow' ? 14 : 8);
    if (b.act === 'elbow') return;                                         // entscheidet sich erst: tippen oder nach oben wischen
    if (b.act === 'shoot') { this.aiming = false; this.aimX = this.aimY = 0; }
    this.edge[b.act === 'tackle' ? 'pass' : b.act] = 1;
  }

  move(e) {
    if (e.pointerId === this.stickId) { this.steer(e.clientX, e.clientY); return; }
    for (const b of this.buttons) {
      if (b.id !== e.pointerId) continue;
      const dx = e.clientX - b.x0, dy = b.y0 - e.clientY;
      if (b.act === 'elbow' && !b.done && dy > SWIPE) { b.done = true; this.edge.fly = 1; buzz(18); }
      if (b.act === 'shoot') { this.aimX = aim(dx); this.aimY = aim(dy); this.aiming = this.aimX !== 0 || this.aimY !== 0; }
      return;
    }
    if (e.buttons && e.pointerType !== 'mouse' && document.body.dataset.screen === 'spiel') this.grab(e); // lag schon da, etwa seit der Pause
  }

  up(e, cancelled) {
    if (e.pointerId === this.stickId) {
      if (!cancelled && this.cine && performance.now() - this.tapAt < TAP) this.edge.pass = 1;
      this.releaseStick(); return;
    }
    for (const b of this.buttons) {
      if (b.id !== e.pointerId) continue;
      b.id = NONE; b.el.classList.remove('gedrueckt');
      if (b.act === 'shoot') { if (cancelled) this.aiming = false; else this.edge.shootUp = 1; }
      if (b.act === 'elbow' && !b.done && !cancelled) this.edge.elbow = 1;
      return;
    }
  }

  steer(px, py) {
    const R = this.radius; let dx = px - this.ox, dy = py - this.oy, d = Math.hypot(dx, dy) / R;
    if (d > 1.9) { const k = 1 - 1.9 / d; this.ox += dx * k; this.oy += dy * k; dx = px - this.ox; dy = py - this.oy; d = 1.9; }  // der Stick kommt mit
    const sprint = d > (this.sprint ? 1.05 : 1.3);
    if (sprint !== this.sprint) { this.sprint = sprint; this.base.classList.toggle('sprint', sprint); if (sprint) buzz(6); }
    const m = d < DEAD ? 0 : Math.min(1, (d - DEAD) / (.92 - DEAD)), len = d * R || 1, rim = Math.min(1, 1 / (d || 1));
    this.x = dx / len * m; this.y = -dy / len * m;
    this.base.style.transform = `translate(${this.ox}px,${this.oy}px)`;
    this.knob.style.transform = `translate(${this.ox + dx * rim}px,${this.oy + dy * rim}px)`;
  }

  releaseStick() {
    this.stickId = NONE; this.active = this.sprint = false; this.x = this.y = 0;
    this.base.classList.remove('an', 'sprint'); this.knob.classList.remove('an'); this.rest.classList.remove('weg');
  }

  /** je Bild: ein gehaltener Ellbogen löst auch ohne Loslassen aus */
  tick() {
    const now = performance.now(), gap = Math.min(.1, (now - this.last) / 1000); this.last = now;
    if (this.practice < PRACTICE && (this.x || this.y) && !this.cine && (this.practice += gap) >= PRACTICE) {
      this.practised(); try { localStorage.setItem(STEERED, '1'); } catch { /* egal */ }
    }
    const b = this.buttons[3];
    if (b.id !== NONE && !b.done && performance.now() - b.at > ELBOW_WAIT) { b.done = true; this.edge.elbow = 1; }
  }

  /** alles loslassen, etwa beim Wechsel ins Menü */
  reset() {
    this.releaseStick(); this.aiming = false; this.dirty = true;
    for (const b of this.buttons) { b.id = NONE; b.el.classList.remove('gedrueckt'); }
  }
}

const aim = px => Math.abs(px) < 12 ? 0 : Math.max(-1, Math.min(1, px / 44));
