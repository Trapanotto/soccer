// Dünne Schicht über WebGL2. Alles, was andere Grafikmodule brauchen, steht hier:
//
//   glx.gl                     der rohe WebGL2-Kontext
//   glx.caps                   { hdr, halfFloat, maxSamples, aniso, parallel, timer, renderer, software }
//
// Programme
//   glx.program(name, vs, fs, { tier, defines, samplers, light })
//       vs, fs ohne #version und ohne precision, der gemeinsame Kopf aus shaders.js kommt davor.
//       light: true stellt dem Fragment-Shader das Lichtmodell voran.
//       samplers: { uMap: 4 } feste Textureinheiten (0..3 sind vergeben, siehe UNIT).
//       Gleiche Angaben liefern dasselbe Programm (Zwischenspeicher). Übersetzt wird im Hintergrund.
//   prog.use()                 aktiviert; false, solange der Treiber noch übersetzt: dann Zeichnen überspringen
//   glx.warm(prog, state, vao, indexart)   erstes Zeichnen vorwegnehmen, siehe warm() der Module
//   prog.u.uName               Uniform-Adresse (undefined, wenn unbenutzt; gl.uniform* ignoriert das)
//
// Puffer
//   glx.buffer(daten, usage?)  ARRAY_BUFFER          glx.indexBuffer(daten)
//   glx.vao([{ buf, loc, size, type?, norm?, int?, stride?, offset?, div? }, ...], indexBuf?)
//   glx.bindVao(vao)
//   glx.quadIndex(), glx.drawQuads(first, n)          viele kleine Vierecke in einem Aufruf (statt winziger Instanzen)
//
// Texturen
//   glx.texture({ w, h, internal, format, type, data?, mips?, wrap?, filter?, aniso? })
//   glx.image(bild, { srgb?, mips?, wrap?, aniso? })   ImageBitmap, Bild oder Canvas.
//       Achtung: ImageBitmaps lassen sich beim Hochladen nicht spiegeln, das muss beim Dekodieren geschehen.
//   glx.imageArray(bilder, w, h, opts)                 TEXTURE_2D_ARRAY aus gleich großen Bildern
//   glx.bindTexture(einheit, textur, ziel?)
//
// Zustand
//   glx.apply(STATE.opaque | STATE.alpha | STATE.premul | STATE.add | STATE.cutout | STATE.shadow)
//       oder ein eigenes, einmal angelegtes Objekt { blend, depth, write, cull, a2c, offset }
//
// Zeichenziele
//   glx.target({ w, h, internal, depth?, samples?, filter? })  glx.bindTarget(ziel | null, w, h)
//   glx.resolve(ziel, mitTiefe)   glx.dispose(ziel)
//
// Zählwerk: glx.calls, glx.tris (je Bild, setzt der Renderer zurück) über glx.draw(...) und glx.drawInstanced(...)
import { HEAD, FRAME_GLSL, LIGHT_GLSL } from './shaders.js';

/** Von allen Programmen gleich belegte Textureinheiten. Eigene Texturen beginnen bei OWN. */
export const UNIT = { shadow: 0, ground: 1, ads: 2, turf: 3, OWN: 4 };
const SHARED_SAMPLERS = { uShadow: 0, uGround: 1, uAds: 2, uTurf: 3 };

export const STATE = {
  opaque: { blend: '', depth: true, write: true, cull: true, a2c: false, offset: 0 },
  double: { blend: '', depth: true, write: true, cull: false, a2c: false, offset: 0 },
  cutout: { blend: '', depth: true, write: true, cull: false, a2c: true, offset: 0 },
  shadow: { blend: '', depth: true, write: true, cull: false, a2c: false, offset: 2 },
  alpha: { blend: 'alpha', depth: true, write: false, cull: false, a2c: false, offset: 0 },
  premul: { blend: 'premul', depth: true, write: false, cull: false, a2c: false, offset: 0 },
  add: { blend: 'add', depth: true, write: false, cull: false, a2c: false, offset: 0 },
  decal: { blend: 'alpha', depth: true, write: false, cull: false, a2c: false, offset: -3 },
  sky: { blend: '', depth: true, write: false, cull: false, a2c: false, offset: 0 },
  screen: { blend: '', depth: false, write: false, cull: false, a2c: false, offset: 0 },
};

const WAITING = 2;                                       // Zustände: 2 wartet, 0 wird übersetzt, 1 fertig, -1 fehlerhaft
/** Reihenfolge, wenn der Browser nicht nebenher übersetzen kann: erst Rasen, Spieler und Ball, dann das Stadion, zuletzt die Effekte */
const FIRST = ['turf-map', 'pitch', 'kit', 'figure-body', 'figure-head', 'figure-hair', 'figure-blob', 'ball', 'ball-flat', 'markers', 'stadium', 'people-bake', 'crowd-groups', 'sky', 'net', 'crowd-figures'];
class Program {
  constructor(glx, name, vs, fs, samplers) {
    this.glx = glx; this.name = name; this.u = {}; this.state = WAITING; this.samplers = samplers;
    this.vsText = vs; this.fsText = fs; this.handle = null; this.rank = (FIRST.indexOf(name) + 99) % 99;
    if (!glx.patient) this.start();
  }
  start() {
    const { gl } = this.glx; this.state = 0;
    this.vs = compile(gl, gl.VERTEX_SHADER, this.vsText); this.fs = compile(gl, gl.FRAGMENT_SHADER, this.fsText);
    this.handle = gl.createProgram();
    gl.attachShader(this.handle, this.vs); gl.attachShader(this.handle, this.fs); gl.linkProgram(this.handle);
  }
  /** fertig übersetzt? blockiert nie, wenn der Treiber die Auskunft unterstützt */
  get ready() {
    if (this.state) return this.state === 1;             // auch WAITING heißt: noch nicht
    const { gl, caps } = this.glx;
    if (caps.parallel && !gl.getProgramParameter(this.handle, caps.parallel.COMPLETION_STATUS_KHR)) return false;
    this.finish(); return this.state === 1;
  }
  finish() {
    const { gl } = this.glx, p = this.handle;
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      this.state = -1; if (gl.isContextLost()) return;
      const why = explain(gl, this.vs, this.vsText) + explain(gl, this.fs, this.fsText) || gl.getProgramInfoLog(p);
      throw new Error(`Shader "${this.name}" lässt sich nicht übersetzen:\n${why}`);
    }
    this.state = 1; gl.useProgram(p); this.glx.current = this;
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(p, i), name = info.name.replace(/\[0\]$/, ''), loc = gl.getUniformLocation(p, info.name);
      if (!loc) continue;                                  // gehört zum Uniform-Block
      this.u[name] = loc;
      const unit = this.samplers[name] ?? SHARED_SAMPLERS[name];
      if (unit !== undefined) gl.uniform1i(loc, unit);
    }
    const block = gl.getUniformBlockIndex(p, 'Frame');
    if (block !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, block, 0);
    gl.deleteShader(this.vs); gl.deleteShader(this.fs); this.vsText = this.fsText = '';
  }
  use() {
    if (this.state !== 1 && !this.ready) return false;
    if (this.glx.current !== this) { this.glx.gl.useProgram(this.handle); this.glx.current = this; }
    return true;
  }
}

function compile(gl, type, text) { const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s); return s; }

function explain(gl, shader, text) {
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return '';
  const log = gl.getShaderInfoLog(shader) || '', lines = text.split('\n');
  return log.split('\n').map(l => { const m = l.match(/ERROR: \d+:(\d+)/); return m ? `${l}\n    > ${lines[m[1] - 1]}` : l; }).join('\n');
}

export class GLX {
  constructor(canvas, { antialias = false } = {}) {
    const gl = canvas.getContext('webgl2', {
      alpha: false, depth: true, stencil: false, antialias, powerPreference: 'high-performance', preserveDrawingBuffer: false,
    });
    if (!gl) throw new Error('Dieser Browser kann kein WebGL2.');
    this.gl = gl; this.canvas = canvas; this.antialias = antialias;
    this.calls = 0; this.tris = 0;
    this.reset();
  }

  /** nach dem Start und nach jedem Kontextverlust */
  reset() {
    const { gl } = this, dbg = gl.getExtension('WEBGL_debug_renderer_info');
    this.quadIdx = null;
    const renderer = String(gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    const fullFloat = gl.getExtension('EXT_color_buffer_float'), half = gl.getExtension('EXT_color_buffer_half_float');
    const an = gl.getExtension('EXT_texture_filter_anisotropic');
    this.caps = {
      hdr: !!fullFloat, halfFloat: !!(fullFloat || half), renderer,
      software: /swiftshader|llvmpipe|software|basic render/i.test(renderer),
      maxSamples: gl.getParameter(gl.MAX_SAMPLES),
      aniso: an ? gl.getParameter(an.MAX_TEXTURE_MAX_ANISOTROPY_EXT) : 1,
      parallel: gl.getExtension('KHR_parallel_shader_compile'),
      timer: gl.getExtension('EXT_disjoint_timer_query_webgl2'),
    };
    gl.getExtension('OES_texture_float_linear'); this.patient = !this.caps.parallel || this.caps.software;
    this.programs = new Map(); this.units = new Array(16).fill(null); this.unit = -1; this.vaoNow = null; this.current = null; this.empty = null;
    this.st = { blend: '', depth: false, write: true, cull: false, a2c: false, offset: 0 };
    gl.frontFace(gl.CCW); gl.cullFace(gl.BACK); gl.depthFunc(gl.LEQUAL); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  }

  program(name, vs, fs, { tier = 0, defines = {}, samplers = {}, light = false } = {}) {
    let def = `#define TIER ${tier}\n`;
    if (tier >= 2 && this.caps.halfFloat) def += '#define HDR_OUT\n';
    for (const k in defines) def += `#define ${k} ${defines[k]}\n`;
    const key = name + def;
    let p = this.programs.get(key);
    if (!p) {
      p = new Program(this, name, HEAD + def + FRAME_GLSL + vs, HEAD + def + FRAME_GLSL + (light ? LIGHT_GLSL : '') + fs, samplers);
      this.programs.set(key, p);
    }
    return p;
  }
  /** Ohne Übersetzung im Hintergrund kommt je Bild ein Programm dran: das Menü steht sofort, die Szene baut sich dahinter auf. */
  pump() {
    if (!this.patient) return; let next = null;
    for (const p of this.programs.values()) if (p.state === WAITING && (!next || p.rank < next.rank)) next = p;
    if (next) { next.start(); next.finish(); }
  }
  /** Fertig übersetzt heißt nur geprüft: den eigentlichen Bauplan legt der Treiber beim ersten Zeichnen an, abhängig von Eckpunktformat, Mischung
      und Zielformat. Ein winziges Dreieck mit genau diesen Angaben nimmt das Stocken vorweg. type: 0 ohne Index, sonst Indexart */
  warm(prog, state, vao, type) {
    if (!prog.use()) return; this.apply(state); this.bindVao(vao || (this.empty ||= this.gl.createVertexArray()));
    if (type) this.gl.drawElementsInstanced(this.gl.TRIANGLES, 3, type, 0, 1); else this.gl.drawArraysInstanced(this.gl.TRIANGLES, 0, 3, 1);
  }
  /** sind alle bisher angeforderten Programme einsatzbereit? */
  allReady() { for (const p of this.programs.values()) if (p.state !== 1 && !p.ready) return false; return true; }

  buffer(data, usage = this.gl.STATIC_DRAW) { return this.upload(this.gl.ARRAY_BUFFER, data, usage); }
  indexBuffer(data) { this.bindVao(null); return this.upload(this.gl.ELEMENT_ARRAY_BUFFER, data, this.gl.STATIC_DRAW); }
  upload(target, data, usage) { const b = this.gl.createBuffer(); this.gl.bindBuffer(target, b); this.gl.bufferData(target, data, usage); return b; }

  vao(attribs, index) {
    const { gl } = this, v = gl.createVertexArray();
    this.bindVao(v);
    for (const a of attribs) this.pointer(a);
    if (index) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, index);
    this.bindVao(null); return v;
  }
  /** ein Eckpunktmerkmal im gerade gebundenen VAO setzen (auch zum Verschieben des Instanz-Anfangs) */
  pointer({ buf, loc, size, type = this.gl.FLOAT, norm = false, int = false, stride = 0, offset = 0, div = 0 }) {
    const { gl } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.enableVertexAttribArray(loc);
    if (int) gl.vertexAttribIPointer(loc, size, type, stride, offset); else gl.vertexAttribPointer(loc, size, type, norm, stride, offset);
    gl.vertexAttribDivisor(loc, div);
  }
  bindVao(v) { if (v !== this.vaoNow) { this.gl.bindVertexArray(v); this.vaoNow = v; } }

  bindTexture(unit, tex, target = this.gl.TEXTURE_2D) {
    if (this.units[unit] === tex) return;
    if (this.unit !== unit) { this.gl.activeTexture(this.gl.TEXTURE0 + unit); this.unit = unit; }
    this.gl.bindTexture(target, tex); this.units[unit] = tex;
  }
  /** zum Bearbeiten binden: Einheit 15 bleibt dafür frei */
  editTexture(tex, target = this.gl.TEXTURE_2D) {
    this.gl.activeTexture(this.gl.TEXTURE15); this.unit = 15; this.gl.bindTexture(target, tex); this.units[15] = tex;
  }
  params(target, { mips = false, wrap = false, filter = true, aniso = 1 }) {
    const { gl } = this, w = wrap ? gl.REPEAT : gl.CLAMP_TO_EDGE, mag = filter ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, w); gl.texParameteri(target, gl.TEXTURE_WRAP_T, w);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, mag);
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : mag);
    if (aniso > 1 && this.caps.aniso > 1) gl.texParameterf(target, 0x84FE, Math.min(aniso, this.caps.aniso));
  }
  texture({ w, h, internal, format, type, data = null, ...opts }) {
    const { gl } = this, t = gl.createTexture();
    this.editTexture(t);
    const levels = opts.mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1;
    gl.texStorage2D(gl.TEXTURE_2D, levels, internal, w, h);
    if (data) { gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, format, type, data); if (opts.mips) gl.generateMipmap(gl.TEXTURE_2D); }
    this.params(gl.TEXTURE_2D, opts); return t;
  }
  image(img, { srgb = true, mips = true, wrap = false, aniso = 1 } = {}) {
    const { gl } = this, t = gl.createTexture();
    this.editTexture(t);
    gl.texImage2D(gl.TEXTURE_2D, 0, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
    if (mips) gl.generateMipmap(gl.TEXTURE_2D);
    this.params(gl.TEXTURE_2D, { mips, wrap, aniso }); return t;
  }
  imageArray(imgs, w, h, { srgb = true, mips = true, wrap = false, aniso = 1 } = {}) {
    const { gl } = this, t = gl.createTexture(), T = gl.TEXTURE_2D_ARRAY;
    this.editTexture(t, T);
    gl.texStorage3D(T, mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, w, h, imgs.length);
    imgs.forEach((img, i) => { if (img) gl.texSubImage3D(T, 0, 0, 0, i, w, h, 1, gl.RGBA, gl.UNSIGNED_BYTE, img); });
    if (mips) gl.generateMipmap(T);
    this.params(T, { mips, wrap, aniso });
    this.gl.bindTexture(T, null); this.units[15] = null; return t;
  }
  freeTexture(t) { if (!t) return; this.units.fill(null); this.unit = -1; this.gl.deleteTexture(t); }

  apply(s) {
    const { gl, st } = this;
    if (s.blend !== st.blend) {
      if (!s.blend) gl.disable(gl.BLEND); else {
        if (!st.blend) gl.enable(gl.BLEND);
        if (s.blend === 'add') gl.blendFunc(gl.ONE, gl.ONE);
        else if (s.blend === 'premul') gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        else gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      }
      st.blend = s.blend;
    }
    if (s.depth !== st.depth) { s.depth ? gl.enable(gl.DEPTH_TEST) : gl.disable(gl.DEPTH_TEST); st.depth = s.depth; }
    if (s.write !== st.write) { gl.depthMask(s.write); st.write = s.write; }
    if (s.cull !== st.cull) { s.cull ? gl.enable(gl.CULL_FACE) : gl.disable(gl.CULL_FACE); st.cull = s.cull; }
    const a2c = s.a2c && this.multisampled;
    if (a2c !== st.a2c) { a2c ? gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE) : gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE); st.a2c = a2c; }
    if (s.offset !== st.offset) {
      if (s.offset) { gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(s.offset, s.offset); } else gl.disable(gl.POLYGON_OFFSET_FILL);
      st.offset = s.offset;
    }
  }

  draw(mode, count, first = 0) { this.gl.drawArrays(mode, first, count); this.count(count, 1); }
  drawIndexed(count, type, offset = 0) { this.gl.drawElements(this.gl.TRIANGLES, count, type, offset); this.count(count, 1); }
  drawInstanced(count, type, offset, n) { this.gl.drawElementsInstanced(this.gl.TRIANGLES, count, type, offset, n); this.count(count, n); }
  drawArraysInstanced(mode, count, n) { this.gl.drawArraysInstanced(mode, 0, count, n); this.count(count, n); }
  /** Indizes für bis zu 16383 Vierecke. gl_VertexID läuft dabei je Viereck über vier Ecken, die Nummer ist gl_VertexID >> 2.
      Viele winzige Instanzen sind auf Handys und beim Software-Rendern um ein Vielfaches langsamer als ein großer Aufruf. */
  quadIndex() {
    if (this.quadIdx) return this.quadIdx;
    const n = 16383, d = new Uint16Array(n * 6);
    for (let i = 0, o = 0, v = 0; i < n; i++, v += 4) { d[o++] = v; d[o++] = v + 1; d[o++] = v + 2; d[o++] = v + 2; d[o++] = v + 1; d[o++] = v + 3; }
    return this.quadIdx = this.indexBuffer(d);
  }
  /** n Vierecke ab Nummer first; das gebundene VAO muss quadIndex() tragen */
  drawQuads(first, n) { this.gl.drawElements(this.gl.TRIANGLES, n * 6, this.gl.UNSIGNED_SHORT, first * 12); this.count(6, n); }
  count(c, n) { this.calls++; this.tris += c * n / 3 | 0; }
  /** ein bildfüllendes Dreieck; der Eckpunkt-Shader nimmt gl_VertexID (FULLSCREEN_VS) */
  fullscreen() { this.bindVao(this.empty ||= this.gl.createVertexArray()); this.draw(this.gl.TRIANGLES, 3); }

  target({ w, h, internal, depth = false, samples = 0, filter = true, color = true }) {
    const { gl } = this, t = { w, h, internal, samples, tex: null, depthTex: null, fbo: gl.createFramebuffer(), ms: null, bufs: [] };
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
    if (color) {
      t.tex = this.texture({ w, h, internal, filter });
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0);
    }
    if (depth) {
      t.depthTex = this.texture({ w, h, internal: gl.DEPTH_COMPONENT24, filter: false });
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t.depthTex, 0);
    }
    if (samples > 1) {
      t.ms = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, t.ms);
      const attach = (fmt, slot) => {
        const r = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, r);
        gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, fmt, w, h);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, slot, gl.RENDERBUFFER, r); t.bufs.push(r);
      };
      attach(internal, gl.COLOR_ATTACHMENT0); attach(gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT);
    }
    t.ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); return t;
  }
  bindTarget(t, w = t.w, h = t.h) {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.ms || t.fbo : null); gl.viewport(0, 0, w, h);
    this.multisampled = t ? t.samples > 1 : this.antialias;
  }
  /** Mehrfachabtastung zusammenfassen; danach steht das Bild in t.tex (und t.depthTex) */
  resolve(t, withDepth) {
    const { gl } = this; if (!t.ms) return;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, t.ms); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, t.fbo);
    gl.blitFramebuffer(0, 0, t.w, t.h, 0, 0, t.w, t.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    if (withDepth && t.depthTex) gl.blitFramebuffer(0, 0, t.w, t.h, 0, 0, t.w, t.h, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, MS_ATTACH);
  }
  dispose(t) {
    if (!t) return; const { gl } = this;
    this.freeTexture(t.tex); this.freeTexture(t.depthTex);
    t.bufs.forEach(b => gl.deleteRenderbuffer(b)); gl.deleteFramebuffer(t.fbo); if (t.ms) gl.deleteFramebuffer(t.ms);
  }
}
const MS_ATTACH = [0x8CE0, 0x8D00];   // COLOR_ATTACHMENT0, DEPTH_ATTACHMENT

/** '#rrggbb' in lineares Licht, schreibt nach out[i..i+2] */
export function hexLinear(hex, out = new Float32Array(3), i = 0) {
  const n = parseInt(hex.slice(1), 16);
  for (let k = 0; k < 3; k++) { const c = (n >> (16 - 8 * k) & 255) / 255; out[i + k] = c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; }
  return out;
}
