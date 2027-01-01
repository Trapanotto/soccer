// Eingabe: Tastatur, Gamepad und Bildschirmgriffe ergeben denselben Datensatz. read() legt nichts neu an.
import { V3 } from '../core/math.js';
import { Touch } from './touch.js';

const KEYS = {
  KeyJ: 'pass', KeyK: 'shoot', KeyL: 'lob', Space: 'slide', KeyF: 'elbow', KeyE: 'fly', KeyQ: 'sw', KeyC: 'cam',
  KeyB: 'bribe', KeyR: 'threat', Escape: 'pause', KeyP: 'pause', KeyM: 'mute',
};
const PAD = ['pass', 'shoot', 'slide', 'lob', 'sw', 'elbow', 'fly', '', 'cam', 'pause', 'bribe', 'threat'];   // Stelle = Knopfnummer
const EDGES = ['pass', 'shoot', 'shootUp', 'lob', 'slide', 'elbow', 'fly', 'sw', 'bribe', 'threat', 'pause', 'cam', 'mute'];
const ALWAYS = { pause: 1, cam: 1, mute: 1 };                              // gilt auch, wenn ein Menü offen ist
const MOVE = { KeyW: 1, KeyA: 1, KeyS: 1, KeyD: 1, ShiftLeft: 1, ShiftRight: 1 }, PLAIN = { ...MOVE, Enter: 1, Tab: 1 };
const NAV = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const blank = () => { const o = {}; for (const n of EDGES) o[n] = 0; return o; };

export class Input {
  constructor() {
    this.keys = Object.create(null); this.held = Object.create(null); this.edge = blank();
    this.padWas = new Uint8Array(16); this.padNav = ''; this.pads = 0; this.playing = false;
    this.out = Object.assign(blank(), { dir: new V3(), mag: 0, sprint: false, shootHeld: false, passHeld: false, nav: null });
    this.touch = new Touch(this.edge, () => this.use('touch'));
    this.device = document.body.dataset.input = matchMedia('(pointer: coarse)').matches ? 'touch' : 'keys';   // 'touch' | 'keys' | 'pad'
    addEventListener('keydown', e => this.keyDown(e)); addEventListener('keyup', e => this.keyUp(e));
    addEventListener('blur', () => { this.forgetHeld(); this.release(); });
    addEventListener('pointerdown', e => { if (e.pointerType === 'touch') this.use('touch'); }, true);
    addEventListener('gamepadconnected', () => { this.pads++; }); addEventListener('gamepaddisconnected', () => { this.pads = Math.max(0, this.pads - 1); });
    document.addEventListener('click', e => { if (e.target.closest?.('#pause')) { this.edge.pause = 1; document.activeElement?.blur(); } });
    document.addEventListener('bg-screen', e => { this.playing = !e.detail; this.release(); if (this.playing) this.regrip(); if (e.detail === 'ende') this.touch.learnt(); });
    document.addEventListener('gesturestart', e => e.preventDefault());         // iOS: Zoomgeste
  }

  /** zuletzt benutztes Gerät; steuert, ob die Bildschirmgriffe zu sehen sind */
  use(device) {
    if (this.device === device && document.body.dataset.input === device) return;
    this.device = document.body.dataset.input = device;
  }

  /** { own, theirs, refNear, foulNear, canBribe }: bestimmt die Bedeutung der Knöpfe */
  setContext(context) { this.touch.setContext(context); }

  /** alles loslassen */
  release() {
    for (const k in this.keys) this.keys[k] = 0;
    for (const n of EDGES) this.edge[n] = 0;
    this.touch.reset();
  }

  /** was die Finger wirklich halten: überlebt release(), damit gehaltene Lauftasten nach Pause und Halbzeit weiter gelten */
  forgetHeld() { for (const k in this.held) this.held[k] = 0; }
  regrip() { for (const k in this.held) if (this.held[k]) this.keys[k] = 1; }

  keyDown(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const act = KEYS[e.code], arrow = e.code.startsWith('Arrow');
    if (this.playing && (act || arrow)) e.preventDefault();
    if (arrow || MOVE[e.code]) this.held[e.code] = 1;
    if (e.repeat) return;
    if (act || arrow || PLAIN[e.code]) this.use('keys');                         // Lautstärketasten am Handy zählen nicht
    this.keys[e.code] = 1;
    if (act && (this.playing || ALWAYS[act])) this.edge[act] = 1;
  }

  keyUp(e) {
    if (e.key === 'Meta') { this.forgetHeld(); for (const k in this.keys) this.keys[k] = 0; return; }  // macOS meldet kein keyup, solange Cmd gedrückt ist
    if (e.code === 'KeyK' && this.keys.KeyK && this.playing) this.edge.shootUp = 1;
    this.keys[e.code] = this.held[e.code] = 0;
  }

  /** camYaw: Blickrichtung der Kamera. Liefert immer dasselbe Objekt; die Kanten gelten genau einen Aufruf lang. */
  read(camYaw) {
    const k = this.keys, t = this.touch, o = this.out, edge = this.edge;
    t.tick();
    let x = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0), y = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0);
    o.sprint = !!(k.ShiftLeft || k.ShiftRight || t.sprint); o.shootHeld = !!k.KeyK || t.shootHeld; o.passHeld = !!k.KeyJ || t.passHeld; o.nav = null;
    const pad = this.pads ? this.findPad() : null;
    if (pad) {
      this.readPad(pad);
      const b = pad.buttons; o.sprint ||= !!b[7]?.pressed; o.shootHeld ||= !!b[1]?.pressed; o.passHeld ||= !!b[0]?.pressed;
      if (Math.hypot(pad.axes[0], pad.axes[1]) > .22) { x = pad.axes[0]; y = -pad.axes[1]; }
      if (b[12]?.pressed) y = 1; if (b[13]?.pressed) y = -1; if (b[14]?.pressed) x = -1; if (b[15]?.pressed) x = 1;
    }
    if (t.active) { x = t.x; y = t.y; }
    const s = Math.sin(camYaw), c = Math.cos(camYaw);
    let dx = s * y - c * x, dz = c * y + s * x;
    if (t.aiming && (t.shootHeld || edge.shootUp)) dz = c * t.aimY + s * t.aimX; // der Schussfinger wählt die Ecke
    const l = Math.hypot(dx, dz); if (l > 1) { dx /= l; dz /= l; }
    o.dir.set(dx, 0, dz); o.mag = Math.min(1, l);
    if (edge.shootUp) t.aiming = false;
    for (let i = 0; i < EDGES.length; i++) { const n = EDGES[i]; o[n] = edge[n]; edge[n] = 0; }
    return o;
  }

  findPad() {
    const list = navigator.getGamepads?.(); if (!list) return null;
    for (let i = 0; i < list.length; i++) if (list[i]?.connected) return list[i];
    return null;
  }

  readPad(pad) {
    const was = this.padWas, b = pad.buttons;
    for (let i = 0; i < PAD.length; i++) {
      const down = b[i]?.pressed ? 1 : 0, act = PAD[i];
      if (down === was[i]) continue;
      was[i] = down; if (down) this.use('pad');
      if (this.playing) { if (down && act) this.edge[act] = 1; else if (!down && act === 'shoot') this.edge.shootUp = 1; }
      else if (down) this.padMenu(i, act);
    }
    const ax = pad.axes[0], ay = pad.axes[1], n = b[12]?.pressed || ay < -.6 ? 'up' : b[13]?.pressed || ay > .6 ? 'down' : b[14]?.pressed || ax < -.6 ? 'left' : b[15]?.pressed || ax > .6 ? 'right' : '';
    if (n === this.padNav) return;
    this.padNav = n; if (!n) return;
    this.use('pad'); this.out.nav = NAV[n]; if (!this.playing) menu(n);
  }

  /** im Menü: A bestätigt, B geht zurück, Start setzt fort */
  padMenu(i, act) {
    if (i === 0) menu('ok'); else if (i === 1) menu('back');
    else if (i === 9 && document.body.dataset.screen !== 'pause') menu('ok');
    else if (ALWAYS[act]) this.edge[act] = 1;
  }
}

const menu = detail => document.dispatchEvent(new CustomEvent('bg-nav', { detail }));
