// Time of day and rain: shared shader switches, falling streaks and splashes on the turf.
import * as THREE from 'three';
export const WX = { wet: 0, uWet: { value: 0 }, uT: { value: 0 }, uDim: { value: 1 } };
const HASH = 'float hs(float n){return fract(sin(n*127.1)*43758.5453);}';
export class Rain {
  constructor(scene) {
    this.g = new THREE.Group(); this.g.visible = false; scene.add(this.g); this.u = { uT: WX.uT, uPix: { value: .001 }, uLit: { value: 1 } };
    this.near = this.layer(5200, 20, 11, 1.7); this.far = this.layer(9000, 74, 26, .75); this.splash = this.splashes(1100);
  }
  layer(n, w, h, k) {
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3)); g.setIndex([0, 1, 2, 2, 1, 3]);
    const o = new Float32Array(n * 4).map(() => Math.random()); g.setAttribute('ofs', new THREE.InstancedBufferAttribute(o, 4)); g.instanceCount = n;
    const u = { ...this.u, uC: { value: new THREE.Vector3() }, uB: { value: new THREE.Vector3(w, h, w) }, uK: { value: k } };
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: `attribute vec4 ofs;uniform float uT,uPix,uK;uniform vec3 uC,uB;varying float vA;varying vec2 vU;
      void main(){vec3 v=vec3(1.5+.5*sin(uT*.31),-8.2-1.6*ofs.w,.7);vec3 p=mod(ofs.xyz*uB+v*uT-uC,uB)-.5*uB+uC;vec3 e=p-uC;float edge=1.-smoothstep(.36,.5,max(abs(e.x)/uB.x,abs(e.z)/uB.z));
      vec3 q=p-v*.021*position.y;float d=distance(q,cameraPosition);vec3 s=normalize(cross(v,q-cameraPosition));float w=max(.0016,d*uPix*.62);q+=s*w*position.x;vU=vec2(position.x,position.y);
      vA=edge*uK*clamp(.0016/w*2.2,.16,1.)*smoothstep(1.3,3.4,d)*(.55+.45*ofs.w);gl_Position=p.y<.02?vec4(2.,2.,2.,1.):projectionMatrix*viewMatrix*vec4(q,1.);}`,
      fragmentShader: 'uniform float uLit;varying float vA;varying vec2 vU;void main(){float a=vA*(1.-vU.x*vU.x)*(1.-.75*vU.y);gl_FragColor=vec4(vec3(.72,.79,.9)*uLit,min(a*.62,.6));}' })); m.frustumCulled = false; m.renderOrder = 5; m.u = u; this.g.add(m); return m;
  }
  splashes(n) { // a flat ring and an upright crown for every drop, each cycle somewhere else
    const g = new THREE.InstancedBufferGeometry(), P = [], K = []; for (const k of [0, 1]) for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { P.push(x, y, 0); K.push(k); } g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('kind', new THREE.Float32BufferAttribute(K, 1)); g.setIndex([0, 1, 2, 2, 1, 3, 4, 5, 6, 6, 5, 7]);
    g.setAttribute('ofs', new THREE.InstancedBufferAttribute(new Float32Array(n * 2).map(() => Math.random()), 2)); g.instanceCount = n; const u = { ...this.u, uC: { value: new THREE.Vector3() }, uR: { value: 13 }, uK: { value: 1 } };
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3,
      vertexShader: `attribute float kind;attribute vec2 ofs;uniform float uT,uR,uK;uniform vec3 uC;varying vec2 vU;varying float vL,vKd,vF;${HASH}
      void main(){float t=uT/.26+ofs.x*31.,c=floor(t),f=t-c;vec2 r=vec2(hs(c*.137+ofs.x*91.),hs(c*.291+ofs.y*57.));vec2 w=mod(r*2.*uR-uC.xz,2.*uR)-uR+uC.xz;float s=.35+.65*hs(ofs.y*13.+c*.07);vU=position.xy;vL=f;vKd=kind;
      vec3 p=vec3(w.x,.012,w.y);vF=(1.-smoothstep(.75,1.,length(w-uC.xz)/uR))*uK;if(kind<.5)p.xz+=position.xy*(.012+.055*f)*s;else{vec3 rt=normalize(cross(vec3(0.,1.,0.),cameraPosition-p));p+=rt*position.x*.022*s*(.4+f);p.y+=(position.y*.5+.5)*.06*s*sin(min(f*1.5,1.)*3.1416);}
      gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
      fragmentShader: `uniform float uLit;varying vec2 vU;varying float vL,vKd,vF;void main(){float a;if(vKd<.5){float r=length(vU);a=smoothstep(.55,.8,r)*(1.-smoothstep(.85,1.,r))*(1.-vL)*.24;}else{float y=vU.y*.5+.5,x=abs(vU.x);a=smoothstep(.34,.0,abs(x-(.25+.55*y)))*(1.-y)*(1.-vL)*.24;}gl_FragColor=vec4(vec3(.8,.87,.96)*uLit,a*vF);}` })); m.frustumCulled = false; m.renderOrder = 4; m.u = u; this.g.add(m); return m;
  }
  set(on, night) { this.g.visible = on; WX.wet = on ? 1 : 0; WX.uWet.value = WX.wet; this.u.uLit.value = night ? .82 : 1; }
  /** t: match seconds, so slow motion slows the drops too */
  update(dt, cam, look, h) {
    WX.uT.value = (WX.uT.value + dt) % 3600; if (!this.g.visible) return; this.u.uPix.value = 2 * Math.tan(cam.fov * Math.PI / 360) / h; const e = cam.matrixWorld.elements, d = cam.position.distanceTo(look);
    this.near.u.uC.value.set(cam.position.x - e[8] * 8, Math.max(5.5, cam.position.y - e[9] * 8), cam.position.z - e[10] * 8); this.far.u.uC.value.set(look.x, 13, look.z); this.splash.u.uC.value.set(look.x, 0, look.z); this.splash.u.uR.value = d < 9 ? 6.5 : 13; this.splash.u.uK.value = 1 - Math.min(1, Math.max(0, (d - 20) / 20)); this.splash.visible = d < 40;
  }
}
