// Himmel: tiefblauer Abend mit letztem Orange über den Dächern oder Nacht mit Sternen und angestrahlter Bewölkung.
import { STATE } from './gl.js';

const VS = `
out vec3 vRay;
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.);
  vRay = transpose(mat3(uView)) * vec3(p.x / uProj[0][0], p.y / uProj[1][1], -1.);
  gl_Position = vec4(p, 1., 1.);
}`;
const FS = `
in vec3 vRay; out vec4 o;
void main() {
  vec3 r = normalize(vRay); float y = max(r.y, 0.), night = uWx.y, wet = uWx.x;
  // Abendrot steht hinter der Gegengeraden links
  float west = .5 + .5 * dot(normalize(r.xz + 1e-4), normalize(vec2(-.75, -.66)));
  vec3 dusk = mix(uHorizon.rgb, uZenith.rgb, smoothstep(.0, .85, pow(y, .62)));
  float low = max(y - .16, 0.);                          // darunter verdecken Dach und Ränge den Himmel
  float day = (1. - night) * (1. - .85 * wet);
  // Blau, blasses Türkisgelb, Orange: ohne den Zwischenton kippt der Übergang ins Violette
  vec3 c = mix(dusk, vec3(.12, .24, .34), exp(-low * 4.) * (.2 + .6 * west) * day);
  c = mix(c, vec3(.95, .4, .09), exp(-low * 10.) * (.8 * west * west * west) * day);
#if TIER >= 1
  vec2 q = r.xz / (y + .22) * 1.6 + vec2(uEye.w * .004, 0.);
  float cl = vnoise(q * vec2(1., 2.6)) * .5 + vnoise(q * vec2(2.3, 5.4) + 7.) * .3 + vnoise(q * vec2(5., 11.) + 3.) * .2;
  float cover = smoothstep(.68 - .4 * wet, 1. - .25 * wet, cl) * smoothstep(.02, .22, y);
  vec3 lit = mix(vec3(.5, .27, .12) * (.02 + west * west) * exp(-low * 2.5) + uZenith.rgb, vec3(.028, .033, .045), max(night, wet * .8));
  c = mix(c, lit, cover * mix(.55, .8, max(night, wet)));
  if (night > .5 && wet < .5) {
    vec3 s = floor(r * 190.); float h = hash12(s.xy + s.z * 17.3);
    vec3 f = fract(r * 190.) - .5; c += step(.9955, h) * smoothstep(.45, .0, length(f)) * (h - .9955) * 160. * smoothstep(.1, .5, y) * (1. - cover);
  }
#endif
  c += (hash12(gl_FragCoord.xy) - .5) * .003;
  o = finish(max(mix(uFog.rgb, c, smoothstep(0., .08, y)), 0.), 1.);
}`;

export class Sky {
  constructor(ctx) { this.ctx = ctx; }
  load(tier) { return this.ctx.glx.program('sky', VS, FS, { tier, light: true }); }
  prepare(tier) { this.load(tier); }
  warm(tier) { return [[this.load(tier), STATE.sky, null, 0]]; }
  setTier(tier) { this.prog = this.load(tier); }
  drawSky(view) {
    if (!view.sky || !this.prog.use()) return;
    this.ctx.glx.apply(STATE.sky); this.ctx.glx.fullscreen();
  }
}
