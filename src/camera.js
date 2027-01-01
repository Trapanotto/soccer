// Kameraführung: Spielkameras (nah, TV, Verfolger), Menü, Einflug, Zeitlupe, Jubel und Wiederholung.
// Quer steht die Kamera an der Seitenlinie (Angriff nach rechts), hochkant hinter der eigenen Elf (Angriff nach oben).
import { V3, F, clamp, damp, lerp, rnd, smooth } from './core/math.js';

const DEG = Math.PI / 180, SIDE = Math.PI, BEHIND = Math.PI / 2;
/** Spielkameras quer: Höhe, Abstand, Bildwinkel; die Höhe des Bildausschnitts beim Ball folgt daraus */
const NEAR_CAM = { y: 10.6, z: 24, fov: 34 }, TV_CAM = { y: 22.5, z: 62, fov: 19 };
/** Hochkant: Bildwinkel, sichtbare Breite beim Ball in Metern (nah, TV; auf 390 Bildpunkten), Neigung und Höhe des Balls im Bild (0 oben).
 *  Flach geneigt werden die Figuren größer und das Bild reicht weiter nach vorn; steiler ist beides schlechter. */
const TALL = { fov: 54, width: [17.5, 24], angle: 34 * DEG, ball: .6 };
const TALL_GOAL = 11 * DEG;                              // vor dem gegnerischen Tor steiler, sonst füllt die Tribüne das halbe Bild
const TALL_BACK = -66;                                   // weiter hinten stünde die Kamera im Oberrang
const MAN = 1.8, MIN_MAN = 54, MIN_WIDTH = 24;           // Figurengröße (Meter, Bildpunkte) und Mindestbreite des Ausschnitts
const LENS_FAR = 1.75, LENS_NEAR = 1.5, LENS_LONG = 5;   // so nah an der Linse steht niemand; LONG: in der Wiederholung, wo die Kamera weit weg steht
const a1 = new V3(), a2 = new V3(), b1 = new V3(), spot = { x: 0, y: 0 };
const ease = (rate, real) => 1 - Math.exp(-rate * real);
/** wie weit etwas über den Bildrand (Hälfte l) hinausragt, höchstens l */
const overhang = (v, l) => Math.sign(v) * clamp(Math.abs(v) - l, 0, l);

export class Camera {
  constructor() {
    this.pos = new V3(0, 14, 40); this.at = new V3(); this.fov = 32; this.roll = 0;
    this.yaw = SIDE;                                     // Bezug für die Steuerung
    this.mode = 0; this.calm = false; this.touch = false; this.jump = true; this.shake = 0;
    this.focus = new V3(); this.ahead = new V3(); this.keep = new V3(); this.eye = new V3(); this.wide = 0; this.lift = 0;
    this.party = 0; this.partyAngle = 0;                 // Jubel: Beginn und Blickrichtung
    this.fit(1280, 720, false);
  }

  /** Ausschnitt an den Schirm anpassen; Maße in CSS-Bildpunkten */
  fit(width, height, touch) {
    this.width = width; this.height = height; this.aspect = width / height; this.touch = touch; this.tall = this.aspect < 1;
    const near = 2 * Math.hypot(NEAR_CAM.y, NEAR_CAM.z) * Math.tan(NEAR_CAM.fov / 2 * DEG);    // sichtbare Höhe in Metern
    const close = clamp(height * MAN / near / MIN_MAN, .78, 1);                               // kleine Schirme: näher heran
    this.zoom = clamp(Math.max(close, MIN_WIDTH / (near * this.aspect)), .78, 1.35);
    this.thumb = clamp(Math.min(width, height) / 390, .86, 1.35);
    this.jump = true;
  }
  cut() { this.jump = true; }
  /** nach einem Anstoß von vorn beginnen */
  center() { this.focus.set(0, 0, 0); this.ahead.set(0, 0, 0); this.keep.set(0, 0, 0); this.lift = 0; }

  // ---------- Spiel ----------
  follow(match, dt, real) {
    this.track(match, dt || real); this.keepActive(match, real);
    if (this.mode === 2 && match.active) this.chase(match, real);
    else if (this.tall) this.behind(real);
    else this.sideline(real);
    if (this.touch) this.freeThumbs(match.ball.pos, real);
    this.jump = false; this.rattle(match, real);
  }
  /** Blickpunkt: der Ball, etwas voraus in Spielrichtung und Knüppelrichtung */
  track(match, dt) {
    const { ball } = match, at = match.brawl || ball.pos, stick = match.inp.dir, f = this.focus, ours = ball.owner || match.teams[0].recv;
    const way = ours ? (ball.owner && ball.owner.team.id ? -1 : 1) : 0;
    this.ahead.x = damp(this.ahead.x, way * 3.5 + stick.x * 3.5, 1.6, dt); this.ahead.z = damp(this.ahead.z, stick.z * 3, 1.6, dt);
    f.x = damp(f.x, clamp(at.x + ball.vel.x * .22 + this.ahead.x, -48, 48), 4.5, dt);
    f.z = damp(f.z, clamp(at.z + ball.vel.z * .1 + this.ahead.z, -29, 29), 4, dt);
  }
  /** der eigene Mann bleibt im Bild; vor dem Tor zeigt die nahe Kamera das Tor, bevor geschossen wird */
  keepActive(match, real) {
    const me = match.active, { ball } = match, k = this.keep, play = match.state === 'play', half = this.halfWidth();
    if (me && play && ball.owner !== me && this.mode < 2) {
      const at = match.brawl || ball.pos, dx = me.pos.x - at.x, dz = me.pos.z - at.z;
      k.x = damp(k.x, this.tall ? overhang(dx, 9) : overhang(dx, half - 2.5), 3.5, real);
      k.z = damp(k.z, this.tall ? overhang(dz, half - 1.5) : overhang(dz, 8), 3.5, real); return;
    }
    const go = this.mode === 0 && !this.tall && me && play && ball.owner === me ? smooth(20, 30, me.pos.x) : 0;
    this.wide = damp(this.wide, go * 6, 3, real); const seen = half * (1 + go * .18);
    k.x = damp(k.x, go * clamp(54.5 - seen - this.focus.x, 0, Math.max(0, seen - 3.5)), 3, real);
    k.z = damp(k.z, go * clamp(-this.focus.z * .35, -4, 4), 3, real);
  }
  /** halbe Bildbreite beim Ball in Metern */
  halfWidth() {
    if (this.tall) return TALL.width[this.mode & 1] / 2 * (this.width / 390) ** .4; // auf dem Tablet mehr Platz, auf kleinen Schirmen größere Figuren
    const tv = this.mode === 1, c = tv ? TV_CAM : NEAR_CAM, far = tv ? 64 : Math.hypot(c.y, c.z) * this.zoom;
    return Math.tan(c.fov / 2 * DEG) * (tv ? this.zoom : 1) * this.aspect * far;
  }
  sideline(real) {
    const tv = this.mode === 1, z = this.zoom, x = clamp(this.focus.x + this.keep.x, -50, 50), d = clamp(this.focus.z + this.keep.z, -31, 31);
    if (tv) { this.eye.set(x * .62, TV_CAM.y, TV_CAM.z); a1.set(x, .2, d * .82 - 1); this.fov = TV_CAM.fov * z; } else {
      this.eye.set(x * .96, NEAR_CAM.y * z, d + NEAR_CAM.z * z); a1.set(x, .2, d - (this.touch ? .4 : 2) * z); this.fov = NEAR_CAM.fov + this.wide;
    }
    this.glideTo(6, real); this.yaw = SIDE;
  }
  /** hochkant: hoch hinter dem Ball, viel Platz nach vorn; am Flügel rückt das Bild etwas zur Mitte, wo die anderen stehen */
  behind(real) {
    const half = this.halfWidth(), t = Math.tan(TALL.fov / 2 * DEG), below = Math.atan((2 * TALL.ball - 1) * t), reach = half / (t * this.aspect) / Math.cos(below);
    const x = clamp(this.focus.x + this.keep.x, -48, 47), side = clamp(this.focus.z + this.keep.z, -30, 30);
    const z = clamp(side - clamp(side * .3, -half * .25, half * .25), this.focus.z - half * .8, this.focus.z + half * .8), angle = TALL.angle + TALL_GOAL * smooth(8, 40, x);
    const back = Math.min(reach * Math.cos(angle), x - TALL_BACK), y = Math.sqrt(reach * reach - back * back);
    this.eye.set(x - back, y, z); a1.set(x - back + y / Math.tan(Math.atan2(y, back) - below), 0, z); this.fov = TALL.fov;
    this.glideTo(6, real); this.yaw = BEHIND;
  }
  chase(match, real) {
    const me = match.active.pos, far = this.tall ? 1.5 : 1;
    this.eye.set(me.x - 6.4 * far, 2.9 * far, me.z * .97); a1.set(me.x + 7, .6, lerp(me.z, match.ball.pos.z, .35));
    this.fov = this.tall ? 66 : 52; this.glideTo(7, real); this.yaw = BEHIND;
  }
  glideTo(rate, real) { const k = this.jump ? 1 : ease(rate, real); this.pos.lerp(this.eye, k); this.at.lerp(a1, k); }

  /** der Ball verschwindet nie unter den Daumen: liegt er in einer unteren Ecke, neigt sich die Kamera */
  freeThumbs(ball, real) {
    this.project(ball); const top = -1 + 2 * 185 * this.thumb / this.height, edge = 1 - 2 * 200 * this.thumb / this.width;
    const under = this.tall ? spot.y < top + .5 : Math.abs(spot.x) > edge - .12;
    const want = under ? clamp((this.tall ? -1 + 2 * 255 * this.thumb / this.height : top) + .08 - spot.y + this.lift, 0, .8) : 0;
    this.lift = damp(this.lift, want, 5, real); if (this.lift < .004) return;
    const angle = Math.atan(this.lift * Math.tan(this.fov / 2 * DEG)); this.tilt(-angle);
  }
  /** Blick um einen Winkel heben oder senken */
  tilt(angle) {
    a1.copy(this.at).sub(this.pos); a2.set(-a1.z, 0, a1.x).normalize(); this.at.copy(this.pos).add(a1.applyAxisAngle(a2, angle));
  }
  /** Punkt auf dem Schirm (-1..1) nach spot */
  project(p) {
    a1.copy(this.at).sub(this.pos).normalize(); a2.set(-a1.z, 0, a1.x).normalize(); b1.crossVectors(a2, a1);
    const dx = p.x - this.pos.x, dy = p.y - this.pos.y, dz = p.z - this.pos.z, depth = Math.max(.1, dx * a1.x + dy * a1.y + dz * a1.z);
    const t = Math.tan(this.fov / 2 * DEG) * depth; spot.x = (dx * a2.x + dz * a2.z) / t / this.aspect; spot.y = (dx * b1.x + dy * b1.y + dz * b1.z) / t;
    return spot;
  }
  rattle(match, real) {
    this.shake = Math.max(this.shake * Math.exp(-7 * real), match.shake); match.shake = 0; if (this.calm || this.shake < .01) return;
    const s = this.shake * .16; this.pos.x += rnd(-s, s); this.pos.y += rnd(-s, s);
  }

  // ---------- besondere Einstellungen ----------
  /** Nahaufnahme im Menü: quer steht der Mann rechts neben der Schrift, hochkant zwischen Titel und Knopf */
  portrait(man, time) {
    const x = man ? man.pos.x : 0, z = man ? man.pos.z : 0, t = time * .06, angle = (man ? man.yaw : 0) + .35 + Math.sin(t * 2.2) * .75;
    const d = this.tall ? 6.2 : 4.7, side = this.tall ? 0 : Math.tan(Math.min(.24, .15 * this.aspect)) * d, sx = Math.sin(angle), cz = Math.cos(angle);
    this.pos.set(x + sx * d, 1.25 + Math.sin(t * 1.7) * .3, z + cz * d); this.at.set(x - cz * side, this.tall ? 1 : 1.08, z + sx * side);
    this.fov = this.tall ? 34 : 30; this.yaw = this.tall ? BEHIND : SIDE; this.center(); this.jump = true;
  }
  /** Flug durchs Stadion vor dem Anpfiff, k = 0..1; endet genau in der Spielkamera */
  flight(k, match) {
    this.jump = true; this.center(); this.follow(match, 0, 0); this.jump = true;
    const e = k * k * (3 - 2 * k), angle = this.tall ? -2.9 + e * 1.3 : -2.5 + e * 1.05, r = lerp(46, 24, e), { pos, at } = this;
    b1.set(Math.sin(angle) * r * 1.15, 17, Math.cos(angle) * r); pos.lerpVectors(b1, pos, e * e);
    b1.set(0, 9, -6); at.lerpVectors(b1, at, Math.min(1, e * 1.5)); this.fov = lerp(this.tall ? 70 : 52, this.fov, e);
  }
  /** das Foul aus nächster Nähe; t = Sekunden seit dem Treffer */
  brutal(attacker, victim, angle, t, real) {
    victim.bonePos('Head', a1); victim.bonePos('Pelvis', a2); a1.add(a2).multiplyScalar(.5); attacker.bonePos('Spine2', a2);
    const share = .42 * Math.max(0, 1 - t / 1.1), gap = Math.min(2.2, a1.distanceTo(a2)); a1.lerp(a2, share);
    const turn = angle + (t - .6) * .2, d = (3.05 + gap * .6 + Math.max(0, a1.y - .8) * .5 * (share > 0 ? 1 : .3) - t * .18) * (this.tall ? 1.35 : 1);
    if (t <= real * 1.5) this.eye.copy(a1); const e = this.eye; e.lerp(a1, ease(9, real));      // eye dient hier als träger Blickpunkt
    this.pos.set(e.x + Math.sin(turn) * d, .75 + Math.max(0, e.y - .4) * .5, e.z + Math.cos(turn) * d);
    this.at.set(e.x, Math.max(.35, e.y * .85), e.z); this.fov = this.tall ? 50 : 42; this.jump = true;
  }
  /** Jubel um den Schützen */
  celebrate(match, man, real) {
    man.bonePos('Spine2', a1); const t = match.stT, fresh = !this.party || t < this.party || t > 2 && this.party < 2;
    if (fresh) { this.party = t; this.partyAngle = foulAngle(match.cast, man, man, a1.x, a1.z); }
    const turn = this.partyAngle + (t - this.party) * .12, d = this.tall ? 5.6 : 4.6;
    this.eye.set(a1.x + Math.sin(turn) * d, 1.5, a1.z + Math.cos(turn) * d);
    this.pos.lerp(this.eye, fresh ? 1 : ease(6, real)); this.at.lerp(a1, fresh ? 1 : ease(13, real)); this.fov = this.tall ? 44 : 36; this.jump = true;
  }
  /** Torwiederholung: flach von der Seite ('side') oder aus dem Tor ('net'); end: Torseite, side: Seitenlinie */
  replay(shot, ball, end, side, cut, real) {
    const k = cut ? 1 : ease(7, real); this.at.lerp(a1.set(ball.x, Math.max(.7, ball.y * .8), ball.z), k); this.jump = true;
    if (shot === 'side') {
      this.pos.set(end * (F.hx - 17), 2, side * 21); const d = this.pos.distanceTo(this.at), half = 3.1 * Math.max(1, 1 / this.aspect);
      this.fov = clamp(2 * Math.atan(half / d) / DEG, 12, 46); return;
    }
    this.pos.set(end * (F.hx + F.goalD - .22), 1.5, clamp(ball.z * .3, -2, 2) - side * 1.4); this.fov = this.tall ? 74 : 58;
    if (this.at.x * end > F.hx + .6) this.at.x = end * (F.hx + .6);
  }

  /** in Nahaufnahmen darf niemand in der Linse oder direkt vor dem Motiv stehen; a und b bleiben immer sichtbar.
   *  line: auch die Sicht aufs Motiv freihalten, bis 3 m vor der Linse; far: bis kurz vor das Motiv (Wiederholung) */
  clearLens(cast, on, a, b, line, far = false) {
    a1.copy(this.at).sub(this.pos); const D = a1.length() || 1; a1.divideScalar(D);
    for (let i = 0; i < cast.length; i++) {
      const p = cast[i]; if (p.gone) continue;
      const hide = on && p !== a && p !== b && this.blocks(p, a1, D, line, far);
      if (hide !== !!p.lensHid) { p.lensHid = hide; p.visible = !hide; } else if (hide) p.visible = false;
    }
  }
  blocks(p, way, D, line, far) {
    p.bonePos('Spine2', b1); b1.sub(this.pos); const along = b1.dot(way), d = b1.length(), off = Math.sqrt(Math.max(0, d * d - along * along));
    return d < (far && D > 12 ? LENS_LONG : LENS_NEAR) * (p.lensHid ? LENS_FAR / LENS_NEAR : 1) || line && along > 0 && (far ? along < D - 3.5 && off < (p.lensHid ? .8 : .55) + along / D * .5 : along < Math.min(3, D * .75) && off < .32 + along * .1);
  }
}

const inside = (x, z) => Math.abs(x) < F.bx - .4 && Math.abs(z) < F.bz - .4;
/** beste von zwölf Blickrichtungen auf Täter und Opfer: Gesichter sichtbar, von der Seite, niemand im Weg */
export function foulAngle(cast, a, v, x, z) {
  let best = 0, most = -1e9;
  for (let i = 0; i < 12; i++) {
    const angle = i / 12 * Math.PI * 2, dx = Math.sin(angle), dz = Math.cos(angle);
    let s = 1.1 * (dx * Math.sin(v.yaw) + dz * Math.cos(v.yaw)) + 1.6 * Math.abs(dx * Math.cos(a.yaw) - dz * Math.sin(a.yaw));
    s += .5 * (dx * Math.sin(a.yaw) + dz * Math.cos(a.yaw)) + rnd(.3); if (!inside(x + dx * 3.6, z + dz * 3.6)) s -= 4;
    for (const p of cast) {
      if (p === a || p === v || p.gone) continue;
      const rx = p.pos.x - x, rz = p.pos.z - z, along = rx * dx + rz * dz; if (along > .4 && along < 4.4 && Math.abs(rx * dz - rz * dx) < .8) s -= 3;
    }
    if (s > most) { most = s; best = angle; }
  }
  return best;
}
