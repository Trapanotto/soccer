// Geworfenes aus dem Publikum (match.tr.items) und die Karte des Schiedsrichters (match.tr.card). Alles liegt in einem Netz, je Sorte ein Aufruf.
import { STATE } from './gl.js';
import { Quat } from '../core/math.js';

const KINDS = ['cup', 'bottle', 'roll', 'flare', 'bill', 'card'], MOST = 32, FLOATS = 11;   // je Stück: Ort 3, Drehung 4, Farbe 3, Glut 1
const LYING = 2;

const VS = `
layout(location = 0) in vec3 aPos; layout(location = 1) in vec3 aNrm; layout(location = 2) in vec4 aCol;
layout(location = 3) in vec3 iPos; layout(location = 4) in vec4 iTurn; layout(location = 5) in vec4 iCol;
out vec3 vP, vN; out vec4 vC; flat out float vGlow;
vec3 spin(vec3 v) { return v + 2. * cross(iTurn.xyz, cross(iTurn.xyz, v) + iTurn.w * v); }
void main() { vP = iPos + spin(aPos); vN = spin(aNrm); vC = vec4(aCol.rgb * iCol.rgb, aCol.a); vGlow = iCol.w;
  gl_Position = uViewProj * vec4(vP, 1.); }`;
const FS = `
in vec3 vP, vN; in vec4 vC; flat in float vGlow; out vec4 o;
void main() {
  vec3 V = normalize(uEye.xyz - vP), N = normalize(vN); if (dot(N, V) < 0.) N = -N;
  o = finish(fogged(shade(vP, N, V, vC.rgb, vC.a, .04, 1.) + vC.rgb * vGlow, vP), 1.);
}`;
const GLOW_VS = `
uniform vec4 uAt; out vec2 vUv;
void main() {
  vUv = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  vec3 r = vec3(uView[0].x, uView[1].x, uView[2].x), u = vec3(uView[0].y, uView[1].y, uView[2].y);
  gl_Position = uViewProj * vec4(uAt.xyz + (r * vUv.x + u * vUv.y) * uAt.w, 1.);
}`;
const GLOW_FS = 'in vec2 vUv; out vec4 o; void main() { float r = max(0., 1. - length(vUv)); o = finishAdd(vec3(1., .16, .06) * (r * r * .5 + pow(r, 9.) * 6.)); }';

/** alle Sorten in einem Puffer; Eckpunkt: Ort 3, Normale 3, Farbe 3, Rauheit */
function build() {
  const v = [], idx = [], ranges = [];
  /** Drehkörper aus [Radius, Höhe], jede Zone mit eigener Normale */
  const lathe = (rings, sides, color, rough) => {
    for (let j = 0; j + 1 < rings.length; j++) {
      const [r0, y0] = rings[j], [r1, y1] = rings[j + 1], l = Math.hypot(r1 - r0, y1 - y0) || 1, nr = (y1 - y0) / l, ny = (r0 - r1) / l, base = v.length / 10;
      for (let i = 0; i <= sides; i++) { const a = i / sides * 6.28319, c = Math.cos(a), s = Math.sin(a);
        v.push(c * r0, y0, s * r0, c * nr, ny, s * nr, ...color, rough, c * r1, y1, s * r1, c * nr, ny, s * nr, ...color, rough); }
      for (let i = 0; i < sides; i++) { const q = base + i * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
    }
  };
  const sheet = (w, h, color, rough, upright) => {
    const base = v.length / 10; for (let i = 0; i < 4; i++) { const x = (i & 1 ? .5 : -.5) * w, y = (i & 2 ? .5 : -.5) * h;
      v.push(x, upright ? y : 0, upright ? 0 : y, 0, upright ? 0 : 1, upright ? 1 : 0, ...color, rough); }
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  };
  const kinds = {
    cup() { lathe([[0, -.065], [.033, -.065], [.047, .065], [.044, .06], [.031, -.055], [0, -.055]], 12, [.86, .84, .76], .45);
      lathe([[.0375, -.025], [.0435, .03]], 12, [.6, .02, .03], .45); },
    bottle() { lathe([[0, -.11], [.034, -.11], [.036, -.09], [.036, .02], [.014, .08], [.013, .14], [0, .14]], 12, [.028, .14, .036], .14);
      lathe([[.0365, -.075], [.0365, .005]], 12, [.7, .62, .4], .6); },
    roll() { lathe([[.02, -.05], [.06, -.05], [.06, .05], [.02, .05], [.02, -.05]], 14, [.9, .9, .86], .95); },
    flare() { lathe([[0, -.12], [.018, -.12], [.018, .12], [0, .12]], 8, [.64, .02, .01], .6); },
    bill() { sheet(.15, .08, [.21, .42, .2], .9, false); },
    card() { sheet(.085, .12, [1, 1, 1], .6, true); },
  };
  for (const k of KINDS) { const from = idx.length; kinds[k](); ranges.push({ first: from, count: idx.length - from }); }
  return { v: new Float32Array(v), idx: new Uint16Array(idx), ranges };
}

export class Props {
  constructor(ctx) {
    this.ctx = ctx; const { glx } = ctx, { gl } = glx, g = build(), buf = glx.buffer(g.v), idx = glx.indexBuffer(g.idx); this.ranges = g.ranges;
    this.data = new Float32Array(KINDS.length * MOST * FLOATS); this.counts = new Uint8Array(KINDS.length);
    this.live = glx.buffer(this.data, gl.DYNAMIC_DRAW); this.any = false; this.q = new Quat();
    this.vaos = KINDS.map((_, k) => {
      const at = n => (k * MOST * FLOATS + n) * 4, inst = (loc, size, n) => ({ buf: this.live, loc, size, stride: FLOATS * 4, offset: at(n), div: 1 });
      return glx.vao([{ buf, loc: 0, size: 3, stride: 40 }, { buf, loc: 1, size: 3, stride: 40, offset: 12 }, { buf, loc: 2, size: 4, stride: 40,
        offset: 24 }, inst(3, 3, 0), inst(4, 4, 3), inst(5, 4, 7)], idx);
    });
    this.none = glx.vao([]);
  }
  load(tier) {
    const { glx } = this.ctx;
    return { solid: glx.program('props', VS, FS, { tier, light: true }), shadow: tier ? glx.program('props-shadow', VS, 'void main() {}',
      { tier: 1 }) : null, glow: glx.program('props-glow', GLOW_VS, GLOW_FS, { tier, light: true }) };
  }
  prepare(tier) { this.load(tier); }
  warm(tier) {
    const P = this.load(tier), S = this.ctx.gl.UNSIGNED_SHORT, list = [[P.solid, STATE.double, this.vaos[0], S], [P.glow, STATE.add, this.none, 0]];
    if (P.shadow) list.push([P.shadow, STATE.shadow, this.vaos[0], S, 'shadow']); return list;
  }
  setTier(tier) { this.prog = this.load(tier); }

  update(frame) {
    this.counts.fill(0); this.any = false; const tr = frame.match?.tr; if (!tr) return; const { q } = this;
    if (tr.items) for (let i = 0; i < tr.items.length; i++) {
      const p = tr.items[i]; if (!p.on) continue;
      if (p.on === LYING) q.setYXZ(p.kind === 'bill' ? 0 : Math.PI / 2, p.kind === 'bill' ? p.b : 0, p.kind === 'bill' ? 0 : p.b);
      else q.setYXZ(p.a, p.b, p.a * .4);
      this.put(KINDS.indexOf(p.kind), p, 1, 1, 1, p.kind === 'flare' ? 7 : 0);
    }
    const c = tr.card; if (c && c.visible) { q.setYXZ(0, c.yaw, 0); if (c.color === 0xffd21a) this.put(5, c.pos, .95, .56, .01, .12);
      else this.put(5, c.pos, .72, .012, .02, .12); }
    if (!this.any) return; const { gl } = this.ctx.glx; gl.bindBuffer(gl.ARRAY_BUFFER, this.live); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data);
  }
  put(k, p, r, g, b, glow) {
    if (this.counts[k] >= MOST) return; const o = (k * MOST + this.counts[k]++) * FLOATS, d = this.data, { q } = this; this.any = true;
    d[o] = p.x; d[o + 1] = p.y; d[o + 2] = p.z; d[o + 3] = q.x; d[o + 4] = q.y; d[o + 5] = q.z; d[o + 6] = q.w; d[o + 7] = r; d[o + 8] = g;
    d[o + 9] = b; d[o + 10] = glow;
  }
  draw() {
    const { glx } = this.ctx; for (let k = 0; k < KINDS.length; k++) if (this.counts[k]) { glx.bindVao(this.vaos[k]);
      glx.drawInstanced(this.ranges[k].count, glx.gl.UNSIGNED_SHORT, this.ranges[k].first * 2, this.counts[k]); }
  }
  drawShadow() { if (this.any && this.prog.shadow.use()) { this.ctx.glx.apply(STATE.shadow); this.draw(); } }
  drawOpaque() { if (this.any && this.prog.solid.use()) { this.ctx.glx.apply(STATE.double); this.draw(); } }
  /** Feuerschein der Bengalos */
  drawTransparent({ eye }) {
    const n = this.counts[3]; if (!n || !this.prog.glow.use()) return; const { glx } = this.ctx, { gl } = glx; glx.apply(STATE.add);
    glx.bindVao(this.none);
    for (let i = 0; i < n; i++) { const o = (3 * MOST + i) * FLOATS, d = this.data, near = Math.min(1, Math.hypot(d[o] - eye.x, d[o + 1] - eye.y,
      d[o + 2] - eye.z) * .12); gl.uniform4f(this.prog.glow.u.uAt, d[o], d[o + 1] + .06, d[o + 2],
      near * (.75 + .15 * Math.sin(performance.now() * .031 + i * 2))); glx.draw(gl.TRIANGLE_STRIP, 4); }
  }
}
