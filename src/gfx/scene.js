// Ablauf eines Bildes. renderer.js ergänzt Figuren, Ball und Effekte; diese Datei kennt nur die Kulisse und die Schnittstelle.
//
// Zusatzmodule (Actors, Fx, BallView, Props, Markers): constructor(ctx, core, textures) und, alle freiwillig,
//   prepare(tier)       Programme der Stufe vorab anfordern (glx.program), damit der Stufenwechsel nicht ruckelt
//   warm(tier)          Liste [Programm, STATE, VAO, Indexart oder 0, Ziel = 'scene' | 'shadow' | 'half' | 'soft' | 'canvas'] aller Zeichenarten
//   setTier(tier)       auf die Stufe umschalten; wird auch direkt nach dem Bauen gerufen
//   setMatch(match), setTextures(textures)
//   update(frame)       vor dem Zeichnen; frame.dt, frame.time, frame.match, frame.view (siehe unten)
//   drawShadow(lightViewProj)  Schattenkarte ist gebunden; uViewProj im Uniform-Block IST hier bereits die Lichtmatrix
//   drawOpaque(view), drawTransparent(view)
// Vor jedem Zeichnen glx.apply(STATE...) und glx.bindVao(...) aufrufen, nichts zurücksetzen.
// Nach einem Kontextverlust wird das Modul neu gebaut und sein Zustand in das alte Objekt kopiert: keine #privaten Felder,
// im Konstruktor kein this in Rückruffunktionen festhalten.
//
// ctx = { glx, gl, tier, UNIT, STATE, groundTex, adsTex, canvas, quality }
// view = { eye, dir, look, dist, fov, view, proj, viewProj, lightViewProj, planes(24, innen positiv), grass 0..1 (Sichtbarkeit der Halme),
//          roof, sky, wet, night, goalAge, width, height, tier }
import { M4, V3, clamp } from '../core/math.js';
import { WX } from '../core/ground.js';
import { GLX, STATE, UNIT, hexLinear } from './gl.js';
import { FRAME } from './shaders.js';
import { adsTexture } from './ads.js';
import { Pitch, GroundMap } from './pitch.js';
import { Stadium } from './stadium.js';
import { Crowd } from './crowd.js';
import { Sky } from './sky.js';
import { Net, Nets } from './net.js';
import { Weather } from './weather.js';
import { Post } from './post.js';
import { Quality, LIMITS, guessTier } from './quality.js';
import { loadTextures } from '../core/assets.js';

const NEAR = .12, FAR = 420, SHADOW = [0, 1024, 2048, 4096], REACH = [0, 55, 75, 95];
const UP = new V3(0, 1, 0);

/** Lichtstimmungen: Haupt-, Aufhell-, Kantenlicht, Umgebung oben/unten, Himmel, Horizont, Flutlicht, Nebel, Ränge, Belichtung */
const MOOD = {
  evening: { key: [2.45, 2.3, 2.08], fill: [.42, .48, .6], rim: [.5, .47, .46], up: [.5, .56, .68], down: [.16, .2, .11], zenith: [.01, .046, .16], horizon: [.07, .15, .3], flood: [7, 7.1, 7.3], lamp: 9, fog: [.045, .058, .085], density: .0016, dim: .82, shadow: .9 },
  night: { key: [2.55, 2.62, 2.75], fill: [.5, .55, .64], rim: [.62, .66, .74], up: [.3, .34, .42], down: [.1, .13, .08], zenith: [.0035, .0055, .012], horizon: [.014, .019, .032], flood: [8, 8.4, 9], lamp: 12, fog: [.013, .018, .028], density: .0015, dim: .44, shadow: .86 },
  eveningWet: { key: [1.95, 1.98, 2.02], fill: [.5, .55, .62], rim: [.5, .52, .56], up: [.5, .56, .64], down: [.13, .16, .11], zenith: [.03, .04, .058], horizon: [.075, .085, .105], flood: [6.6, 6.9, 7.3], lamp: 10, fog: [.05, .06, .075], density: .0042, dim: .66, shadow: .74 },
  nightWet: { key: [2.3, 2.38, 2.52], fill: [.52, .57, .66], rim: [.6, .64, .72], up: [.29, .33, .4], down: [.09, .11, .08], zenith: [.006, .008, .013], horizon: [.018, .023, .034], flood: [7.6, 8.1, 8.8], lamp: 12, fog: [.019, .025, .036], density: .0042, dim: .42, shadow: .78 },
};

/** Stimmung im Stadion; das Regelwerk schreibt excite und ruft goalFor und nets[i].push */
class Stage {
  constructor() { this.excite = 0; this.nets = [new Net(-1), new Net(1)]; this.home = .1; this.away = .1; this.side = -1; this.sideT = 0; this.homeGoal = 999; this.anyGoal = 999; }
  goalFor(team) { this.side = team; this.sideT = 6; this.excite = 1.7; this.anyGoal = 0; if (!team) this.homeGoal = 0; }
  update(dt) {
    this.homeGoal += dt; this.anyGoal += dt; this.sideT -= dt; if (this.sideT < 0) this.side = -1;
    const e = this.excite > .02 ? .08 + Math.min(.92, this.excite) : 0, k = Math.min(1, dt * 4);
    this.home += ((this.side === 1 ? .06 : e || .1) - this.home) * k; this.away += ((this.side === 0 ? .06 : e || .1) - this.away) * k;
    this.excite = Math.max(0, this.excite - dt * .28);
  }
}

export class SceneRenderer {
  /** extras: { Actors, Fx, BallView, Props, Markers }, jedes darf fehlen. tier: 0..3 oder 'auto'; dann beginnt extras.firstTier (auf diesem Gerät bewährt) */
  constructor(canvas, core, textures, tier = 'auto', extras = {}) {
    this.canvas = canvas; this.core = core; this.textures = textures; this.extras = extras; this.match = null;
    this.stage = new Stage(); this.look = { night: 0, wet: 0, fans: ['#e0b414', '#12306e'] };
    // Kantenglättung der Leinwand kostet nur Stufe 1 etwas; Stufe 2 und 3 glätten im eigenen Zeichenziel
    const hint = tier === 'auto' ? -1 : tier;
    this.glx = new GLX(canvas, { antialias: hint === 1 || hint < 0 && /Android|iPhone|Mobile/i.test(navigator.userAgent) });
    this.tier = tier === 'auto' ? extras.firstTier ?? guessTier(this.glx.caps) : tier; this.wanted = this.tier;
    if (!this.glx.caps.halfFloat) this.tier = this.wanted = Math.min(this.tier, 1);
    this.quality = new Quality(this, tier); if (this.glx.caps.software) this.quality.scale = .7;
    this.lost = false; this.size = { w: 1, h: 1 }; this.stats = { gpu: 0, cpu: 0, calls: 0, tris: 0 };
    this.view = {
      eye: new V3(), dir: new V3(), look: new V3(), dist: 1, fov: 34, view: M4.create(), proj: M4.create(), viewProj: M4.create(), lightViewProj: M4.create(),
      planes: new Float32Array(24), grass: 0, roof: true, sky: true, wet: 0, night: 0, goalAge: 999, width: 1, height: 1, tier: this.tier,
    };
    this.block = new Float32Array(FRAME.SIZE); this.shadowBlock = new Float32Array(FRAME.SIZE); this.shadowMat = M4.create(); this.lightView = M4.create(); this.lightProj = M4.create();
    this.fit = { w: 0, h: 0 }; this.tick = 0; this.busy = 0; this.up = new V3(); this.origin = new V3(); this.key = new V3(-34, 46, 30).normalize(); this.last = 0;
    M4.lookAt(this.lightView, this.key, this.origin, UP);
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; });
    canvas.addEventListener('webglcontextrestored', async () => {
      // die Bilder sind nach dem Hochladen freigegeben und kommen aus dem Zwischenspeicher des Browsers neu
      if (this.textures.body0) this.textures = await loadTextures(this.sharp ? 'hi' : 'lo');
      this.glx.reset(); this.build(); this.lost = false;
    });
    this.build(); this.resize();
  }

  build() {
    const { glx } = this, { gl } = glx, old = this.modules;
    this.groundMap = new GroundMap(glx);
    const ctx = this.ctx = Object.assign(this.ctx || {}, {
      glx, gl, tier: this.tier, UNIT, STATE, canvas: this.canvas, quality: this.quality, groundTex: this.groundMap.tex, adsTex: adsTexture(glx),
    });
    this.ubo = gl.createBuffer(); this.shadowUbo = gl.createBuffer();
    for (const b of [this.ubo, this.shadowUbo]) { gl.bindBuffer(gl.UNIFORM_BUFFER, b); gl.bufferData(gl.UNIFORM_BUFFER, FRAME.SIZE * 4, gl.DYNAMIC_DRAW); }
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this.ubo);   // auch die Rechenläufe beim Bauen brauchen einen gebundenen Block
    const make = (C, ...a) => C ? new C(ctx, ...a) : null, X = this.extras;
    this.pitch = new Pitch(ctx, this.core, this.textures); this.stadium = new Stadium(ctx); this.crowd = new Crowd(ctx); this.sky = new Sky(ctx);
    this.nets = new Nets(ctx, this.stage.nets); this.air = new Weather(ctx); this.post = new Post(ctx);
    const fresh = {}; for (const k of ['Actors', 'BallView', 'Props', 'Markers', 'Fx']) fresh[k] = make(X[k], this.core, this.textures);
    if (old) for (const k in fresh) if (fresh[k]) fresh[k] = Object.assign(old[k], fresh[k]);
    this.modules = fresh; this.fx = fresh.Fx;
    const { Actors, BallView, Props, Markers, Fx } = fresh, list = (...l) => l.filter(Boolean);
    this.casters = list(Actors, BallView, Props, Fx).filter(m => m.drawShadow).concat(this.stadium);
    // von vorn nach hinten, damit verdeckte Bildpunkte gar nicht erst gerechnet werden
    this.solids = list(Actors, BallView, Props, Fx, Markers, this.air, this.pitch, this.crowd, this.stadium).filter(m => m.drawOpaque);
    this.clear = list(this.stadium, Markers, Fx, this.nets, Actors, BallView, Props, this.air).filter(m => m.drawTransparent);
    this.all = list(this.pitch, this.stadium, this.crowd, this.sky, this.nets, this.air, this.post, Actors, BallView, Props, Markers, Fx);
    this.queries = []; this.asked = []; this.shadowMap = null; this.cold = []; this.small = {};
    this.commitTier(); this.chill(this.tier); if (this.match) this.setMatch(this.match); this.weather(this.look);
  }

  setMatch(match) { this.match = match; for (const k in this.modules) this.modules[k]?.setMatch?.(match); }
  setTextures(textures) { this.sharp = true; this.textures = { ...this.textures, ...textures }; for (const m of this.all) m.setTextures?.(this.textures); }

  /** night, wet: 0..1 oder true/false; fans: zwei Farben der Gäste als #rrggbb */
  weather({ night = 0, wet = 0, fans } = {}) {
    this.look = { night: +night, wet: +wet, fans: fans || this.look.fans }; WX.night = +night; WX.wet = +wet;
    const m = MOOD[(night ? 'night' : 'evening') + (wet ? 'Wet' : '')], b = this.block, set = (o, c, w = 0) => { b[o] = c[0]; b[o + 1] = c[1]; b[o + 2] = c[2]; b[o + 3] = w; };
    set(FRAME.keyDir, [this.key.x, this.key.y, this.key.z], m.shadow); set(FRAME.keyCol, m.key);
    const fill = new V3(40, 42, -36).normalize(), rim = new V3(38, 40, 34).normalize();
    set(FRAME.fillDir, [fill.x, fill.y, fill.z]); set(FRAME.fillCol, m.fill); set(FRAME.rimDir, [rim.x, rim.y, rim.z]); set(FRAME.rimCol, m.rim);
    set(FRAME.up, m.up); set(FRAME.down, m.down); set(FRAME.zenith, m.zenith); set(FRAME.horizon, m.horizon); set(FRAME.flood, m.flood, m.lamp); set(FRAME.fog, m.fog, m.density);
    b[FRAME.wx] = +wet; b[FRAME.wx + 1] = +night; b[FRAME.wx + 2] = m.dim; b[FRAME.wx + 3] = m.exposure || .58;
    hexLinear(this.look.fans[0], b, FRAME.fans1); hexLinear(this.look.fans[1], b, FRAME.fans2);
    this.view.night = +night; this.view.wet = +wet; this.fog = m.fog;
  }

  // ---- Stufen ----
  /** 'auto' oder 0..3 aus den Einstellungen */
  setQuality(mode) { this.quality.set(mode); if (mode !== 'auto') this.setTier(mode); }
  /** wechselt, sobald alle Programme der neuen Stufe übersetzt sind; bis dahin läuft die alte weiter */
  setTier(tier) {
    if (!this.glx.caps.halfFloat) tier = Math.min(tier, 1);
    this.wanted = tier; if (tier === this.tier) return;
    for (const m of this.all) m.prepare?.(tier); this.chill(tier);
  }
  commitTier() {
    const from = this.tier, { glx } = this; this.tier = this.ctx.tier = this.view.tier = this.wanted;
    const size = SHADOW[this.tier];
    if (this.shadowMap && this.shadowMap.w !== size) { glx.dispose(this.shadowMap); this.shadowMap = null; }
    if (size && !this.shadowMap) this.shadowMap = this.makeShadowMap(size);
    this.fit.w = 0;
    for (const m of this.all) m.setTier?.(this.tier);
    if (from !== this.tier) { this.quality.tierChanged(from, this.tier); this.resize(); }
  }
  /** alle Zeichenarten einer Stufe zum Aufwärmen vormerken, Effekte zuerst: die Kulisse zeichnet sich ohnehin gleich selbst */
  chill(tier) { this.cold = this.all.flatMap(m => m.warm?.(tier) || []); this.coldTier = tier; }
  warmUp() {
    const { glx, cold, small } = this, { gl } = glx; if (!cold.length) { for (const k in small) { glx.dispose(small[k]); delete small[k]; } return; }
    if (this.tick++ & 1 || !glx.allReady()) return;
    const [prog, state, vao, type, where = 'scene'] = cold.pop(), direct = where === 'canvas' || where === 'scene' && this.coldTier < 2;
    glx.bindTarget(direct ? null : small[where] ||= where === 'shadow' ? this.makeShadowMap(8) : this.post.sample(where, 8), 8, 8);
    gl.enable(gl.SCISSOR_TEST); gl.scissor(0, 0, 1, 1); glx.warm(prog, state, vao, type); gl.disable(gl.SCISSOR_TEST);
  }
  makeShadowMap(size) {
    const { glx } = this, { gl } = glx, t = glx.target({ w: size, h: size, color: false, depth: true, internal: 0 });
    glx.editTexture(t.depthTex);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); return t;
  }
  /** sind alle Programme der aktuellen Stufe übersetzt? Bis dahin fehlen einzelne Teile im Bild. */
  get ready() { return this.glx.allReady(); }

  resize() { this.stale = true; }
  /** Leinwand und Zeichenziel anpassen, unmittelbar vor dem Zeichnen (Größenänderung leert die Leinwand) */
  applySize() {
    this.stale = false; const c = this.canvas, L = LIMITS[this.tier], cw = c.clientWidth || 1280, ch = c.clientHeight || 720;
    let k = Math.min(globalThis.devicePixelRatio || 1, L.dpr); k = Math.min(k, Math.sqrt(L.pixels / (cw * ch)));
    const own = this.tier >= 2, s = this.quality.scale, w = Math.round(cw * k), h = Math.round(ch * k), even = v => Math.max(2, Math.round(v * s / 2) * 2);
    this.size.w = even(w); this.size.h = even(h); const W = own ? w : this.size.w, H = own ? h : this.size.h;
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  }

  // ---- Bild ----
  /** frame: { match, camera: { pos, at, fov, roll }, dt, time, dof: { focus, amount }, hurt, slow, markers } */
  frame(f) {
    if (this.lost) return;
    // Zeitstempel des Bildtakts: die eigene Uhr schwankt mit der Rechenzeit davor und täuscht dem Regler einen anderen Schirm vor
    const t0 = performance.now(), at = document.timeline?.currentTime ?? t0, gap = at - this.last; this.last = at;
    const { glx, quality } = this, { gl } = glx; glx.pump();
    this.readTimers(); quality.frame(gap, this.stats.gpuFresh, this.busy); this.stats.gpuFresh = 0;
    if (quality.pending !== null && (quality.urgent || f.match?.state !== 'play')) { this.setTier(quality.pending); quality.pending = null; }
    if (this.wanted !== this.tier && !this.cold.length && glx.allReady()) this.commitTier();
    if (this.stale) this.applySize();
    const v = this.view, dt = Math.min(f.dt || 0, .1), { w, h } = this.size;
    f.view = v; this.stage.update(dt); this.camera(f.camera, w, h); this.fillBlock(f, dt, w, h);
    this.groundMap.update(f.time);
    if (f.match) this.score(f.match);
    for (const m of this.all) m.update?.(f);

    glx.calls = glx.tris = 0; const timing = this.startTimer();
    glx.bindTexture(UNIT.ads, this.ctx.adsTex); glx.bindTexture(UNIT.ground, this.groundMap.tex);
    this.warmUp(); if (this.shadowMap) this.drawShadows();
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this.ubo);
    const own = this.tier >= 2; glx.bindTarget(own ? this.post.target(w, h) : null, w, h);
    if (this.shadowMap) glx.bindTexture(UNIT.shadow, this.shadowMap.depthTex);
    glx.apply(STATE.opaque); gl.clearColor(this.fog[0], this.fog[1], this.fog[2], 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    for (const m of this.solids) m.drawOpaque(v);
    this.sky.drawSky(v);
    for (const m of this.clear) m.drawTransparent(v);
    if (own) this.post.run(f, this.canvas.width, this.canvas.height, quality.scale < 1 ? .75 : .4); else if (f.hurt > .01 || f.slow > .01) this.post.overlay(f);
    if (timing) gl.endQuery(glx.caps.timer.TIME_ELAPSED_EXT);
    this.stats.calls = glx.calls; this.stats.tris = glx.tris; const now = performance.now(); this.stats.cpu = now - t0; this.busy = now - at;
  }

  camera(cam, w, h) {
    const v = this.view, { eye, dir, look } = v; eye.copy(cam.pos); look.copy(cam.at); dir.subVectors(look, eye); v.dist = dir.length() || 1; dir.multiplyScalar(1 / v.dist);
    this.up.copy(UP); if (cam.roll) this.up.applyAxisAngle(dir, cam.roll);
    v.fov = cam.fov; v.width = w; v.height = h;
    M4.lookAt(v.view, eye, look, this.up); M4.perspective(v.proj, cam.fov * Math.PI / 180, w / h, NEAR, FAR); M4.multiply(v.viewProj, v.proj, v.view);
    const m = v.viewProj, P = v.planes;
    for (let i = 0; i < 6; i++) {                          // links, rechts, unten, oben, nah, fern
      const r = i >> 1, s = i & 1 ? -1 : 1, o = i * 4; let a = m[3] + s * m[r], b = m[7] + s * m[r + 4], c = m[11] + s * m[r + 8], d = m[15] + s * m[r + 12]; const l = 1 / Math.hypot(a, b, c);
      P[o] = a * l; P[o + 1] = b * l; P[o + 2] = c * l; P[o + 3] = d * l;
    }
    // steilster Blickstrahl nach oben entscheidet über Dach und Himmel
    const half = Math.tan(cam.fov * Math.PI / 360), side = half * w / h, rise = Math.abs(cam.roll || 0) > .01 ? 1 : 0;
    const uy = v.view[5], ux = v.view[1], top = dir.y + uy * half + Math.abs(v.view[4]) * side * rise, flat = Math.max(.05, Math.hypot(dir.x + ux * half, dir.z + v.view[9] * half));
    const slope = top / flat; v.roof = eye.y + slope * 112 > 19; v.sky = eye.y + slope * 95 > 30; v.roofish = true;
    v.grass = this.tier >= 2 ? clamp((19 - v.dist) / 8, 0, 1) * clamp((5.5 - eye.y) / 2.5, 0, 1) : 0;
    v.goalAge = this.stage.homeGoal;
  }

  fillBlock(f, dt, w, h) {
    const b = this.block, v = this.view, s = this.stage;
    b.set(v.viewProj, FRAME.viewProj); b.set(v.view, FRAME.view); b.set(v.proj, FRAME.proj);
    b[FRAME.eye] = v.eye.x; b[FRAME.eye + 1] = v.eye.y; b[FRAME.eye + 2] = v.eye.z; b[FRAME.eye + 3] = f.time % 3600;
    b[FRAME.look] = v.look.x; b[FRAME.look + 1] = v.look.y; b[FRAME.look + 2] = v.look.z; b[FRAME.look + 3] = v.dist;
    b[FRAME.res] = w; b[FRAME.res + 1] = h; b[FRAME.res + 2] = 1 / w; b[FRAME.res + 3] = 1 / h;
    b[FRAME.mood] = s.home; b[FRAME.mood + 1] = s.away; b[FRAME.mood + 2] = s.homeGoal; b[FRAME.mood + 3] = s.anyGoal;
    b[FRAME.lens] = f.slow || 0; b[FRAME.lens + 1] = 2 * Math.tan(v.fov * Math.PI / 360) / h; b[FRAME.lens + 2] = dt; b[FRAME.lens + 3] = v.grass;
    if (this.shadowMap) this.fitShadow();
    const { gl } = this; b.set(this.shadowMat, FRAME.shadow);
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo); gl.bufferSubData(gl.UNIFORM_BUFFER, 0, b);
    if (!this.shadowMap) return;
    const sb = this.shadowBlock; sb.set(b); sb.set(v.lightViewProj, FRAME.viewProj);
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.shadowUbo); gl.bufferSubData(gl.UNIFORM_BUFFER, 0, sb);
  }
  get gl() { return this.glx.gl; }

  /** Schattenkarte auf das legen, was die Kamera vom Rasen sieht; Größe in Stufen, Lage auf Texel gerastet */
  fitShadow() {
    const v = this.view, L = this.lightView, half = Math.tan(v.fov * Math.PI / 360), wide = half * v.width / v.height, reach = Math.min(REACH[this.tier], v.dist * 3 + 14), V = v.view;
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (let c = 0; c < 4; c++) {
      const sx = c & 1 ? wide : -wide, sy = c & 2 ? half : -half;
      const rx = V[0] * sx + V[1] * sy - V[2], ry = V[4] * sx + V[5] * sy - V[6], rz = V[8] * sx + V[9] * sy - V[10];
      for (let k = 0; k < 2; k++) {                        // Schnitt mit Kopfhöhe und Rasen
        const y = k ? 0 : 2.4; let t = ry < -1e-3 ? (y - v.eye.y) / ry : reach; t = clamp(t, 0, reach);
        const px = clamp(v.eye.x + rx * t, -59, 59), pz = clamp(v.eye.z + rz * t, -40, 40);
        const lx = L[0] * px + L[4] * y + L[8] * pz, ly = L[1] * px + L[5] * y + L[9] * pz;
        x0 = Math.min(x0, lx); x1 = Math.max(x1, lx); y0 = Math.min(y0, ly); y1 = Math.max(y1, ly);
      }
    }
    const F = this.fit, size = this.shadowMap.w, step = s => 2 ** (Math.ceil(Math.log2(Math.max(4, s)) * 4) / 4);
    const nw = x1 - x0 + 2.5, nh = y1 - y0 + 2.5; if (nw > F.w || nw < F.w * .6) F.w = step(nw * 1.04); if (nh > F.h || nh < F.h * .6) F.h = step(nh * 1.04);
    const tx = F.w / size, ty = F.h / size, cx = Math.round((x0 + x1) / 2 / tx) * tx, cy = Math.round((y0 + y1) / 2 / ty) * ty;
    M4.ortho(this.lightProj, cx - F.w / 2, cx + F.w / 2, cy - F.h / 2, cy + F.h / 2, -90, 90); M4.multiply(v.lightViewProj, this.lightProj, L);
    const s = this.shadowMat, l = v.lightViewProj; for (let i = 0; i < 16; i += 4) { const w = l[i + 3]; for (let k = 0; k < 3; k++) s[i + k] = (l[i + k] + w) * .5; s[i + 3] = w; }
  }
  drawShadows() {
    const { glx } = this, { gl } = glx; gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this.shadowUbo);
    glx.bindTexture(UNIT.shadow, null); glx.bindTarget(this.shadowMap); glx.apply(STATE.shadow); gl.clear(gl.DEPTH_BUFFER_BIT);
    for (const m of this.casters) m.drawShadow(this.view.lightViewProj);
  }

  score(m) {
    const t = m.teams; if (!t) return; const s = Math.max(0, m.clock | 0), msg = this.stage.anyGoal < 6 ? 'TOR!' : '';
    if (s === this.scoreAt && msg === this.scoreMsg) return; this.scoreAt = s; this.scoreMsg = msg;
    const a = t[0].goals ?? t[0].score ?? 0, b = t[1].goals ?? t[1].score ?? 0;
    this.stadium.showScore(a, b, `${String(s / 60 | 0).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`, msg);
  }

  // ---- Grafikzeit messen, wenn der Browser es erlaubt ----
  startTimer() {
    const { gl } = this, T = this.glx.caps.timer; if (!T || this.asked.length > 3) return false;
    const q = this.queries.pop() || gl.createQuery(); gl.beginQuery(T.TIME_ELAPSED_EXT, q); this.asked.push(q); return true;
  }
  readTimers() {
    const { gl } = this, T = this.glx.caps.timer; if (!T || !this.asked.length) return;
    const q = this.asked[0]; if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) return;
    this.asked.shift(); this.queries.push(q);
    if (gl.getParameter(T.GPU_DISJOINT_EXT)) return;
    this.stats.gpuFresh = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; this.stats.gpu = this.stats.gpuFresh;
  }
}
