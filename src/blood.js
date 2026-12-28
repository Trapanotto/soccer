import * as THREE from 'three';
import { rnd, clamp } from './util.js';
import { ownHead } from './assets.js';
const S = 1024, RED = new THREE.Color(0x7a0408), MUD = new THREE.Color(0x3a2616), WATER = new THREE.Color(0x8b98a4);
// coarse map of all blood on the pitch, read by the close-up grass blades (8 px per metre)
const MW = 920, MH = 616; export const stain = new THREE.DataTexture(new Uint8Array(MW * MH * 2), MW, MH, THREE.RGFormat); stain.magFilter = stain.minFilter = THREE.LinearFilter; stain.needsUpdate = true;
export function soak(x, z, r, ch = 0, add = 0) { const X = (x + 57.5) * 8, Y = (z + 38.5) * 8, R = r * 8, d = stain.image.data; for (let j = Math.max(0, Math.floor(Y - R - 1)); j <= Math.min(MH - 1, Y + R + 1); j++) for (let i = Math.max(0, Math.floor(X - R - 1)); i <= Math.min(MW - 1, X + R + 1); i++) { const v = 255 * clamp(R + .7 - Math.hypot(i + .5 - X, j + .5 - Y), 0, 1); const q = (j * MW + i) * 2 + ch; if (add) d[q] = Math.min(255, d[q] + v * add); else if (v > d[q]) d[q] = v; } if (add) stain.soft = true; else stain.dirty = true; } // ch 1: churned mud, it adds up
export const mudAt = (x, z) => stain.image.data[(clamp((z + 38.5) * 8 | 0, 0, MH - 1) * MW + clamp((x + 57.5) * 8 | 0, 0, MW - 1)) * 2 + 1] / 255;
function splat(size, kind, clean) {
  const c = document.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d'), m = size / 2;
  const blob = (px, py, r, n = 14, j = .35) => { x.beginPath(); for (let i = 0; i <= n; i++) { const a = i / n * 6.283, q = r * (1 - j / 2 + Math.random() * j); x[i ? 'lineTo' : 'moveTo'](px + Math.cos(a) * q, py + Math.sin(a) * q); } x.fill(); };
  if (kind === 'scuff') { for (let i = 0; i < 260; i++) { x.fillStyle = `rgba(${rnd(60, 105) | 0},${rnd(42, 70) | 0},${rnd(20, 36) | 0},${rnd(.15, .5)})`; const px = rnd(size), py = m + (Math.random() + Math.random() + Math.random() - 1.5) * size * .28; x.fillRect(px, py, rnd(6, 60), rnd(1, 4)); } const g = x.createLinearGradient(0, 0, size, 0); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(.15, '#000'); g.addColorStop(.85, '#000'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.globalCompositeOperation = 'destination-in'; x.fillStyle = g; x.fillRect(0, 0, size, size); return c; }
  x.fillStyle = '#5c0206'; const R = kind === 'pool' ? .4 : .2; if (kind === 'pool') { for (let i = 0; i < 9; i++) { const a = rnd(6.283), d = size * rnd(.05, .2); blob(m + Math.cos(a) * d, m + Math.sin(a) * d * .8, size * rnd(.12, .24), 22, .3); } for (let i = 0; i < 26; i++) { const a = rnd(6.283), d = size * rnd(.3, .46); blob(m + Math.cos(a) * d, m + Math.sin(a) * d, size * rnd(.006, .022), 8, .4); } } else blob(m, m, size * R, 26, .5);
  if (kind !== 'pool') for (let i = 0; i < 34; i++) { const a = rnd(6.283), d = size * (R * .8 + Math.random() ** 1.7 * (.46 - R * .8)), r = size * rnd(.006, .034) * (1.3 - d / size); const px = m + Math.cos(a) * d, py = m + Math.sin(a) * d; x.save(); x.translate(px, py); x.rotate(a); x.scale(rnd(1, 2.6), 1); blob(0, 0, r, 9, .3); x.restore(); }
  x.globalCompositeOperation = 'source-atop'; const g = x.createRadialGradient(m, m, 0, m, m, size * .46); g.addColorStop(0, 'rgba(52,0,3,.75)'); g.addColorStop(.5, 'rgba(110,4,10,.4)'); g.addColorStop(1, 'rgba(140,8,14,.55)'); x.fillStyle = g; x.fillRect(0, 0, size, size);
  if (clean) return c;
  x.globalCompositeOperation = 'destination-out'; for (let i = 0; i < size * 3; i++) { const px = rnd(size), py = rnd(size), e = Math.hypot(px - m, py - m) / m; if (Math.random() > e * 1.1) continue; x.strokeStyle = `rgba(0,0,0,${rnd(.2, .7)})`; x.lineWidth = rnd(.6, 1.8); x.beginPath(); x.moveTo(px, py); x.lineTo(px + rnd(-7, 7), py + rnd(-9, 9)); x.stroke(); } return c; // grass blades poke through
}
export class Blood {
  constructor(scene) {
    this.scale = 1; this.soakQ = []; this.stamps = Array.from({ length: 6 }, () => splat(256, 'splat', true)); this.litres = 0;
    // droplets
    const N = this.N = 2200; this.p = Array.from({ length: N }, () => ({ on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, r: .01, t: 0 })); this.i = 0;
    this.mat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: .2, clearcoat: 1, envMapIntensity: 1.2 });
    this.mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), this.mat, N); this.mesh.frustumCulled = false; this.initMist(scene); this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.mesh.castShadow = false; scene.add(this.mesh);
    for (let i = 0; i < N; i++) this.mesh.setColorAt(i, RED);
    // ground decals: 4 splats, 2 pools, 2 scuffs in one atlas
    const at = document.createElement('canvas'); at.width = 2048; at.height = 1024; const x = at.getContext('2d'); for (let i = 0; i < 8; i++) x.drawImage(splat(512, i < 4 ? 'splat' : i < 6 ? 'pool' : 'scuff'), i % 4 * 512, (i / 4 | 0) * 512);
    const t = new THREE.CanvasTexture(at); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const M = this.M = 1200, g = new THREE.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2); this.cell = new THREE.InstancedBufferAttribute(new Float32Array(M * 3), 3); g.setAttribute('cell', this.cell);
    const dm = new THREE.MeshStandardMaterial({ map: t, color: new THREE.Color(.62, .25, .25), transparent: true, depthWrite: false, roughness: .5, envMapIntensity: .18, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    dm.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 cell;varying float vA;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv=(uv+cell.xy)*vec2(.25,.5);vA=cell.z;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vA;').replace('#include <map_fragment>', '#include <map_fragment>\n{vec2 b=vMapUv*vec2(4.,2.)*46.;float n=fract(sin(dot(floor(b*vec2(1.,.35)),vec2(12.9,78.2)))*43758.5);float pool=step(vMapUv.y,.5)*step(vMapUv.x,.5),a0=diffuseColor.a*smoothstep(.12,.5,diffuseColor.a-n*.3);if(pool>.5){vec2 tx=vMapUv*vec2(2048.,1024.);float ld=.5*log2(max(max(dot(dFdx(tx),dFdx(tx)),dot(dFdy(tx),dFdy(tx))),1e-6)),A=textureLod(map,vMapUv,max(4.5,ld)).a,deep=smoothstep(.5,.93,A);a0=max(smoothstep(.34,.6,A+(n-.5)*.36),a0*.55*step(A,.4));diffuseColor.rgb=mix(vec3(.115,.002,.005),vec3(.066,.001,.002),deep);}diffuseColor.a=min(1.,vA*1.07)*a0;}').replace('#include <roughnessmap_fragment>', 'float roughnessFactor=vMapUv.y<.5&&vMapUv.x>.5?.95:mix(roughness,.3,smoothstep(.8,1.,diffuseColor.a)*step(vMapUv.y,.5));').replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif(vMapUv.y<.5&&vMapUv.x<.5){vec2 g=vMapUv*vec2(4.,2.)*24.,c=floor(g),f=smoothstep(0.,1.,fract(g));\n#define BH(o) fract(sin(dot(c+o,vec2(41.3,289.1)))*vec2(43758.5,22578.1))\nvec2 w=mix(mix(BH(vec2(0.)),BH(vec2(1.,0.)),f.x),mix(BH(vec2(0.,1.)),BH(vec2(1.)),f.x),f.y)-.5;normal=normalize(normal+vec3(w*.3,0.));}').replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nif(vMapUv.y<.5&&vMapUv.x<.5){float l=dot(reflectedLight.directSpecular,vec3(.33));reflectedLight.directSpecular*=vec3(1.,.62,.6)*smoothstep(.02,.3,l)*.6;reflectedLight.indirectSpecular*=vec3(.55,.3,.3);}'); };
    this.dec = new THREE.InstancedMesh(g, dm, M); this.dec.frustumCulled = false; this.dec.receiveShadow = true; this.dec.renderOrder = 1; this.d = 0; scene.add(this.dec); this.grow = [];
    this.o = new THREE.Object3D(); this.o.scale.setScalar(0); this.o.updateMatrix(); for (let i = 0; i < N; i++) this.mesh.setMatrixAt(i, this.o.matrix); for (let i = 0; i < M; i++) this.dec.setMatrixAt(i, this.o.matrix); this.zero = this.o.matrix.clone();
  }
  clear() { this.soakQ.length = 0; stain.image.data.fill(0); stain.needsUpdate = true; for (let i = 0; i < this.M; i++) this.dec.setMatrixAt(i, this.zero); this.dec.instanceMatrix.needsUpdate = true; this.p.forEach(p => p.on = false); this.grow.length = 0; }
  decal(x, z, s, cell, rot = rnd(6.28), alpha = .92, sx = 1) {
    const i = this.d; this.d = (this.d + 1) % this.M; this.grow = this.grow.filter(g => g.i !== i); this.cell.setXYZ(i, cell % 4, cell < 4 ? 1 : 0, alpha); this.cell.needsUpdate = true; this.setD(i, x, z, s, rot, sx); if (cell < 6 && s > .12) soak(x, z, s * .24); return { i, x, z, rot };
  }
  setD(i, x, z, s, rot, sx = 1) { const o = this.o; o.position.set(x, .008 + (i % 50) * .00012, z); o.rotation.set(0, rot, 0); o.scale.set(s * sx, 1, s); o.updateMatrix(); this.dec.setMatrixAt(i, o.matrix); this.dec.instanceMatrix.needsUpdate = true; o.rotation.set(0, 0, 0); }
  scuff(x, z, yaw, len) { this.decal(x, z, .5, 6 + (Math.random() * 2 | 0), yaw - Math.PI / 2, .75, len / .5); }
  pool(x, z, size) { if (!this.scale) return; const d = this.decal(x, z, .05, 4 + (Math.random() * 2 | 0)); this.grow.push({ ...d, s: .05, to: size * this.scale }); }
  burst(pos, dir, n, spd = 4) {
    if (n > 8) this.spray(pos, dir, 5 + n * .12);
    n = Math.round(n * 1.7 * this.scale); this.litres += n * .0009;
    for (let k = 0; k < n; k++) { const p = this.p[this.i]; this.i = (this.i + 1) % this.N; const f = Math.random() ** 1.4 * spd; if (p.dirt) { p.dirt = false; this.mesh.setColorAt(this.i ? this.i - 1 : this.N - 1, RED); this.mesh.instanceColor.needsUpdate = true; } p.on = true; p.t = 0; p.x = pos.x + rnd(-.05, .05); p.y = pos.y + rnd(-.05, .05); p.z = pos.z + rnd(-.05, .05); p.vx = dir.x * f + rnd(-1.3, 1.3); p.vy = dir.y * f + rnd(-.2, 2.4); p.vz = dir.z * f + rnd(-1.3, 1.3); p.r = .0022 + Math.random() ** 4 * .0095; }
  }
  initMist(scene) { // short-lived soft spray
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'); for (let i = 0; i < 420; i++) { const a = rnd(6.283), d = Math.random() ** .8 * 58, r = rnd(.5, 5) * (1 - d / 75); x.fillStyle = `rgba(255,255,255,${rnd(.05, .4) * (1 - d / 62)})`; x.beginPath(); x.arc(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, r, 0, 7); x.fill(); }
    const t = new THREE.CanvasTexture(c); this.mist = Array.from({ length: 48 }, () => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, color: 0x5a0408, transparent: true, depthWrite: false, opacity: 0 })); s.visible = false; s.v = new THREE.Vector3(); scene.add(s); return s; }); this.mi = 0;
  }
  /** water and mud thrown up by boots and bodies */
  dirt(pos, dir, n, spd = 2.5, mud = .5) {
    for (let k = 0; k < n; k++) { const i = this.i, p = this.p[i]; this.i = (i + 1) % this.N; const f = Math.random() ** 1.3 * spd, m = Math.random() < mud; p.on = true; p.t = 0; p.dirt = true; p.x = pos.x + rnd(-.12, .12); p.y = Math.max(.03, pos.y); p.z = pos.z + rnd(-.12, .12); p.vx = dir.x * f + rnd(-.9, .9); p.vy = rnd(.5, 1) * f * .9 + .3; p.vz = dir.z * f + rnd(-.9, .9); p.r = .003 + Math.random() ** 3 * .011; this.mesh.setColorAt(i, m ? MUD : WATER); this.mesh.instanceColor.needsUpdate = true; }
    if (n > 5) this.spray(pos, dir, Math.min(12, n * .3), mud > .6 ? 0x5a4a36 : 0xc4ced8, 1.5);
  }
  spray(pos, dir, n, col = 0x5a0408, op = .5) { if (col !== 0x5a0408) n = Math.max(1, n); else n = Math.round(n * Math.min(1.4, this.scale)); for (let k = 0; k < n; k++) { const s = this.mist[this.mi]; this.mi = (this.mi + 1) % this.mist.length; s.visible = true; s.material.color.set(col); s.op = op; s.t = 0; s.life = rnd(.22, .45); s.position.set(pos.x + rnd(-.05, .05), pos.y + rnd(-.04, .06), pos.z + rnd(-.05, .05)); const f = rnd(.6, 3.6); s.v.set(dir.x * f + rnd(-.6, .6), dir.y * f + rnd(0, .9), dir.z * f + rnd(-.6, .6)); s.r = rnd(.12, .3); s.material.rotation = rnd(6.28); } }
  /** paint wounds straight into the player's own textures */
  paint(av, region, size, n = 1, at, now) {
    if (!now) { for (let k = 0; k < n; k++) k ? this.soakQ.push({ t: k * .07 + rnd(.03), a: [av, region, size * (.75 + .1 * k), 1, at, true] }) : this.paint(av, region, size * .7, 1, at, true); return; } // stains spread over the first moments // at: hit point in bind pose (cm); splats go to the vertices around it
    if (!this.scale) return; const face = region === 'face'; let list = av.uv[region]; if (!list) return; const c = face ? ownHead(av) : av.bodyCanvas, x = c.getContext('2d'), S = c.width;
    if (at) { const d = list.map(v => [(v[2] - at[0]) ** 2 + (v[3] - at[1]) ** 2 + (v[4] - at[2]) ** 2, v]).sort((p, q) => p[0] - q[0]); list = d.slice(0, 34).map(v => v[1]); }
    for (let k = 0; k < n; k++) {
      const v = list[Math.random() * list.length | 0], X = (((v[0] % 1) + 1) % 1) * S, Y = (1 - ((v[1] % 1) + 1) % 1) * S, s = size * rnd(.6, 1.3) * this.scale, st = this.stamps[Math.random() * 6 | 0]; x.save(); x.translate(X, Y); x.rotate(rnd(6.28));
      x.globalCompositeOperation = 'multiply'; x.globalAlpha = .55; x.filter = 'blur(5px)'; x.drawImage(st, -s * .6, -s * .6, s * 1.2, s * 1.2); x.filter = 'none'; x.globalCompositeOperation = 'source-over'; x.globalAlpha = rnd(.7, .92); x.drawImage(st, -s * .42, -s * .42, s * .84, s * .84); x.restore();
      if (face || Math.random() < .5) { x.save(); x.fillStyle = 'rgba(84,3,8,.85)'; for (let i = 0; i < 3; i++) { const w = rnd(1.5, 4), l = s * rnd(.25, .8), dx = X + rnd(-s, s) * .18; x.beginPath(); x.roundRect(dx, Y, w, l, w / 2); x.arc(dx + w / 2, Y + l, w * .8, 0, 7); x.fill(); } x.restore(); }
    }
    (face ? av.headMat.map : av.bodyTex).needsUpdate = true;
  }
  mud(av, region, n = 3) { const list = av.uv[region]; if (!list) return; const x = av.bodyCanvas.getContext('2d'); for (let k = 0; k < n * 14; k++) { const [u, v] = list[Math.random() * list.length | 0]; x.fillStyle = Math.random() < .5 ? `rgba(58,78,24,${rnd(.08, .3)})` : `rgba(74,50,26,${rnd(.1, .35)})`; x.beginPath(); x.ellipse(u * S, (1 - v) * S, rnd(2, 15), rnd(1, 6), rnd(3), 0, 7); x.fill(); } av.bodyTex.needsUpdate = true; }
  update(dt) {
    if (this.soakQ.length) { for (const q of this.soakQ) q.t -= dt; const i = this.soakQ.findIndex(q => q.t <= 0); if (i >= 0) this.paint(...this.soakQ.splice(i, 1)[0].a); }
    for (const s of this.mist) if (s.visible) { s.t += dt; const k = s.t / s.life; if (k >= 1) { s.visible = false; continue; } s.v.multiplyScalar(Math.exp(-5 * dt)); s.v.y -= 2.4 * dt; s.position.addScaledVector(s.v, dt); s.scale.setScalar(s.r * (.6 + k * 1.5)); s.material.opacity = Math.min(1, s.op * (1 - k) ** 1.4); }
    const o = this.o; let any = false;
    this.p.forEach((p, i) => {
      if (!p.on) { if (p.was) { this.mesh.setMatrixAt(i, this.zero); p.was = false; any = true; } return; } any = true; p.was = true; p.t += dt; p.vy -= 9.81 * dt; const e = Math.exp(-1.1 * dt); p.vx *= e; p.vz *= e; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < .015) { p.on = false; if (p.dirt) return; if (p.r > .006 || Math.random() < .14) this.decal(p.x, p.z, p.r * rnd(12, 28), Math.random() * 4 | 0, rnd(6.28), .9); return; }
      const v = Math.hypot(p.vx, p.vy, p.vz); o.position.set(p.x, p.y, p.z); o.lookAt(p.x + p.vx, p.y + p.vy, p.z + p.vz); const st = 1 + Math.min(1.1, v * .2); o.scale.set(p.r / Math.sqrt(st), p.r / Math.sqrt(st), p.r * st); o.updateMatrix(); this.mesh.setMatrixAt(i, o.matrix);
    }); if (any) this.mesh.instanceMatrix.needsUpdate = true; o.rotation.set(0, 0, 0);
    for (const g of this.grow) { g.s += (g.to - g.s) * Math.min(1, dt * .35); this.setD(g.i, g.x, g.z, g.s, g.rot); if (g.s > (g.k || .2)) { g.k = g.s + .06; soak(g.x, g.z, g.s * .33); } } this.st = (this.st || 0) + dt; if (this.st > (stain.dirty ? .15 : 1.2) && (stain.dirty || stain.soft)) { this.st = 0; stain.dirty = stain.soft = false; stain.needsUpdate = true; } this.grow = this.grow.filter(g => g.to - g.s > .01);
  }
}
