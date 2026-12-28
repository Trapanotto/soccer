import * as THREE from 'three';
const MAP = { KeyJ: 'pass', KeyK: 'shoot', KeyL: 'lob', Space: 'slide', KeyF: 'elbow', KeyE: 'fly', KeyQ: 'sw', KeyC: 'cam', KeyB: 'bribe', KeyR: 'threat', Escape: 'pause', KeyP: 'pause', KeyM: 'mute' };
export class Input {
  constructor() {
    this.k = {}; this.edge = {}; this.dir = new THREE.Vector3(); this.pad = {};
    addEventListener('keydown', e => { if (e.metaKey || e.ctrlKey || e.altKey) return; if (e.repeat) { if (MAP[e.code] || e.code.startsWith('Arrow')) e.preventDefault(); return; } this.k[e.code] = 1; if (MAP[e.code]) { this.edge[MAP[e.code]] = 1; if (document.activeElement?.tagName !== 'BUTTON' || e.code !== 'Space') e.preventDefault(); } if (e.code.startsWith('Arrow')) e.preventDefault(); });
    addEventListener('keyup', e => { if (e.key === 'Meta') this.k = {}; /* macOS sends no keyup while Cmd is down */ this.k[e.code] = 0; if (e.code === 'KeyK') this.edge.shootUp = 1; }); addEventListener('blur', () => { this.k = {}; });
  }
  read(camYaw) {
    const k = this.k, o = { ...this.edge }; this.edge = {}; let x = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0), y = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0), sprint = !!(k.ShiftLeft || k.ShiftRight), held = !!k.KeyK;
    const g = [...(navigator.getGamepads?.() || [])].find(p => p && p.connected); if (g) {
      const b = i => g.buttons[i]?.pressed, B = { pass: 0, shoot: 1, slide: 2, lob: 3, sw: 4, elbow: 5, fly: 6, pause: 9, cam: 8, bribe: 10, threat: 11 }; for (const n in B) { const d = b(B[n]); if (d && !this.pad[n]) o[n] = 1; if (!d && this.pad[n] && n === 'shoot') o.shootUp = 1; this.pad[n] = d; }
      held ||= b(1); sprint ||= b(7); if (Math.hypot(g.axes[0], g.axes[1]) > .22) { x = g.axes[0]; y = -g.axes[1]; } if (b(12)) y = 1; if (b(13)) y = -1; if (b(14)) x = -1; if (b(15)) x = 1;
    }
    if (g) { const b = i => g.buttons[i]?.pressed, n = b(12) ? [0, -1] : b(13) ? [0, 1] : b(14) ? [-1, 0] : b(15) ? [1, 0] : null; if (n && !this.pad.nav) o.nav = n; this.pad.nav = !!n; }
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } const s = Math.sin(camYaw), c = Math.cos(camYaw); // camYaw: heading the camera looks along
    this.dir.set(s * y - c * x, 0, c * y + s * x); return Object.assign(o, { dir: this.dir, sprint, shootHeld: held, passHeld: !!(k.KeyJ || g?.buttons[0]?.pressed) });
  }
}
