import * as THREE from 'three';
import { A, makeAvatar } from './assets.js';
import { stain } from './blood.js';
import { WX, Rain } from './weather.js';
import { F, rnd, clamp } from './util.js';

const PITCH_GLSL = /* glsl */`
float ln(float d,float w,float a){return 1.-smoothstep(w-a,w+a,abs(d));}
float seg(float v,float lo,float hi,float a){return smoothstep(lo-a,lo+a,v)*(1.-smoothstep(hi-a,hi+a,v));}
float pitchLines(vec2 p,float a){
  float w=.06;vec2 q=abs(p);float l=0.;
  l=max(l,ln(q.x-52.5,w,a)*seg(q.y,-1.,34.06,a));l=max(l,ln(q.y-34.,w,a)*seg(q.x,-1.,52.56,a));
  l=max(l,ln(p.x,w,a)*seg(q.y,-1.,34.,a));
  float c=length(p);l=max(l,ln(c-9.15,w,a));l=max(l,1.-smoothstep(.13-a,.13+a,c));
  l=max(l,ln(q.x-36.,w,a)*seg(q.y,-1.,20.22,a));l=max(l,ln(q.y-20.16,w,a)*seg(q.x,36.,52.5,a));
  l=max(l,ln(q.x-47.,w,a)*seg(q.y,-1.,9.22,a));l=max(l,ln(q.y-9.16,w,a)*seg(q.x,47.,52.5,a));
  float s=length(vec2(q.x-41.5,p.y));l=max(l,1.-smoothstep(.12-a,.12+a,s));l=max(l,ln(s-9.15,w,a)*(1.-step(36.,q.x)));
  float k=length(q-vec2(52.5,34.));l=max(l,ln(k-1.,w,a)*step(q.x,52.5)*step(q.y,34.));
  return l;}
float hash2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float vnoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash2(i),hash2(i+vec2(1,0)),f.x),mix(hash2(i+vec2(0,1)),hash2(i+vec2(1,1)),f.x),f.y);}
float mow(vec2 p){float s=smoothstep(-.08,.08,sin(p.x*3.14159265/5.25));return mix(.86,1.1,s);}
float wear(vec2 p){vec2 q=abs(p);float g=exp(-dot((q-vec2(50.,0.))*vec2(.35,.22),(q-vec2(50.,0.))*vec2(.35,.22)));float c=exp(-dot(p,p)*.02)*.5;return clamp((g+c)*(.35+.9*vnoise(p*1.7))*vnoise(p*.6+9.)*1.35,0.,.75);}
`;

// where water stands (r) and where the turf is worn (g): worked out once instead of for every pixel
function wetMap() {
  const w = 575, h = 385, d = new Uint8Array(w * h * 2), fr = v => v - Math.floor(v), ha = (x, y) => fr(Math.sin(x * 127.1 + y * 311.7) * 43758.5453), sm = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const vn = (x, y) => { const i = Math.floor(x), j = Math.floor(y), f = sm(0, 1, x - i), g = sm(0, 1, y - j); return (ha(i, j) * (1 - f) + ha(i + 1, j) * f) * (1 - g) + (ha(i, j + 1) * (1 - f) + ha(i + 1, j + 1) * f) * g; };
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const x = (i + .5) / 5 - 57.5, z = (j + .5) / 5 - 38.5, gx = (Math.abs(x) - 50) * .35, gz = z * .22, W = Math.exp(-gx * gx - gz * gz) + .5 * Math.exp(-(x * x + z * z) * .02), k = (j * w + i) * 2, worn = clamp(W * (.35 + .9 * vn(x * 1.7, z * 1.7)) * vn(x * .6 + 9, z * .6 + 9) * 1.35, 0, .75); d[k] = 255 * sm(.58, .8, vn(x * .33 + 3.7, z * .33) * .52 + vn(x * .95, z * .95 + 5) * .34 + vn(x * 2.7, z * 2.7) * .14 + worn * .12); d[k + 1] = 255 * worn; }
  const t = new THREE.DataTexture(d, w, h, THREE.RGFormat); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}

export function buildStadium(scene, renderer) {
  const S = { update() {}, excite: 0 }, wm = { value: wetMap() };
  // ---- sky & light ----
  const skies = { abend: skyTex(false), nacht: skyTex(true) };
  scene.environment = nightEnv(renderer); scene.environmentIntensity = 1;
  scene.fog = new THREE.FogExp2(0x1a2430, .0016);
  const key = new THREE.DirectionalLight(0xf6f7ff, 4.1); key.position.set(-34, 46, 30); key.castShadow = true;
  key.shadow.mapSize.set(4096, 4096); const sc = key.shadow.camera; sc.left = -34; sc.right = 34; sc.top = 26; sc.bottom = -26; sc.near = 5; sc.far = 130;
  key.shadow.bias = -.0002; key.shadow.normalBias = .022; key.shadow.radius = 2.4; scene.add(key, key.target);
  const fill = new THREE.DirectionalLight(0xdfe8ff, 1.1); fill.position.set(40, 42, -36); scene.add(fill);
  const rim = new THREE.DirectionalLight(0xe8f0ff, .9); rim.position.set(38, 40, 34); scene.add(rim);
  S.key = key;
  S.focus = (x, z) => { // snap to texels so shadows do not shimmer
    const st = 68 / 4096 * 8; x = Math.round(x / st) * st; z = Math.round(z / st) * st;
    key.position.set(x - 34, 46, z + 30); key.target.position.set(x, 0, z);
  };

  // ---- pitch ----
  const gm = new THREE.MeshStandardMaterial({ map: A.tex.grassC, normalMap: A.tex.grassN, roughnessMap: A.tex.grassR, roughness: 1, envMapIntensity: .35, normalScale: new THREE.Vector2(.8, .8) });
  gm.onBeforeCompile = s => { Object.assign(s.uniforms, { uWet: WX.uWet, uT: WX.uT, uStain: { value: stain }, uWM: wm });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=(modelMatrix*vec4(position,1.)).xz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vW;uniform float uWet,uT;uniform sampler2D uStain,uWM;' + PITCH_GLSL + `
vec2 ripple(vec2 p){vec2 g=vec2(0.);for(int k=0;k<2;k++){vec2 q=p*(k==0?5.3:8.1)+float(k)*7.3,c=floor(q);float h=hash2(c),t=uT*1.7+h*9.,n=floor(t),f=t-n;vec2 o=q-c-.5-(vec2(hash2(c+n),hash2(c-n))-.5)*.4;float r=length(o),e=r-f*.5;g+=o/max(r,.01)*sin(e*40.)*exp(-e*e*150.)*(1.-f)*smoothstep(.5,.4,r);}return g;}`)
      .replace('#include <map_fragment>', `
      vec3 g1=texture2D(map,vW*.42).rgb, g2=texture2D(map,vW.yx*.11+.37).rgb, g3=texture2D(map,vW*.031).rgb;
      float dist=length(vViewPosition);
      vec3 g=mix(g1,g2,.35+.35*smoothstep(8.,50.,dist)); float lum=dot(g,vec3(.3,.59,.11));
      float mac=dot(g3,vec3(.33))*1.4+vnoise(vW*.12)*.35+.52;
      vec3 turf=vec3(.083,.178,.034)*(.45+lum*3.6);
      turf*=mow(vW)*mac; turf=mix(turf,vec3(.15,.15,.06)*(.5+lum*2.6),wear(vW)*.8);
      float aa=max(fwidth(vW.x),fwidth(vW.y))*.75+.004;
      float L=pitchLines(vW+(vnoise(vW*34.)-.5)*.022,aa)*(.74+.26*smoothstep(.02,.2,lum));
      turf=mix(turf,vec3(.60,.63,.59)*(.72+lum*1.2),clamp(L,0.,.94));
      turf*=.82+.36*texture2D(roughnessMap,vW*.42).g;
      float out1=max(abs(vW.x)-55.6,abs(vW.y)-36.6); turf=mix(turf,vec3(.022,.03,.036)*(1.+.3*vnoise(vW*40.)),smoothstep(-.02,.02,out1));
      float pud=0.,mudd=0.;if(uWet>.01){vec2 mu=(vW+vec2(57.5,38.5))/vec2(115.,77.),wm=texture2D(uWM,mu).rg;float cs=texture2D(uStain,mu).g,inn=(1.-smoothstep(-.02,.02,out1))*uWet,brk=clamp(lum*5.,0.,1.6);mudd=clamp((cs*1.1+wm.g*1.15)*(1.25-.55*brk),0.,1.)*inn;pud=smoothstep(.3,.8,wm.r*(1.35-.45*brk)+mudd*.15)*inn;
      turf*=1.-.26*uWet;turf=mix(turf,vec3(.066,.049,.027)*(.5+lum*2.6),smoothstep(.14,.6,mudd)*.92);turf*=1.-.34*pud;}
      diffuseColor.rgb=turf;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(mix(.96,.66-.12*lum,uWet),.44,smoothstep(.12,.6,mudd));roughnessFactor=mix(roughnessFactor,.13,pud*.9);')
      .replace('#include <normal_fragment_maps>', `
      vec3 mapN=texture2D(normalMap,vW*.42).xyz*2.-1.; mapN.xy*=normalScale*(1.-smoothstep(10.,60.,length(vViewPosition)));
      if(pud>.01){vec2 rp=dist<34.?ripple(vW)*(1.-smoothstep(16.,34.,dist)):vec2(0.);mapN=normalize(mix(mapN,vec3(rp.x*.3,-rp.y*.3,1.),pud));}
      normal=normalize(tbn*mapN);`)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nif(uWet>.01){vec3 sp=reflectedLight.indirectSpecular*(.5+.75*pud);reflectedLight.indirectSpecular=sp/(1.+sp*3.2);reflectedLight.directSpecular*=.75-.45*mudd;}');
  };
  const pg = new THREE.PlaneGeometry(150, 112, 1, 1); pg.rotateX(-Math.PI / 2); pg.attributes.uv.needsUpdate = true;
  const pitch = new THREE.Mesh(pg, gm); pitch.receiveShadow = true; scene.add(pitch);

  // ---- grass blades around the close-up camera ----
  const PATCH = 13, N = 120000, bg = new THREE.InstancedBufferGeometry();
  bg.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-.5, 0, 0, .5, 0, 0, -.32, .55, 0, .32, .55, 0, 0, 1, 0]), 3)); bg.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3)); bg.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4]);
  const ofs = new Float32Array(N * 4); for (let i = 0; i < N; i++) { ofs[i * 4] = Math.random() * PATCH; ofs[i * 4 + 1] = Math.random() * PATCH; ofs[i * 4 + 2] = Math.random() * 6.283; ofs[i * 4 + 3] = Math.random(); }
  bg.setAttribute('ofs', new THREE.InstancedBufferAttribute(ofs, 4)); bg.instanceCount = N;
  const bu = { uC: { value: new THREE.Vector2() }, uT: { value: 0 }, uFade: { value: 0 }, uStain: { value: stain }, uWet: WX.uWet, uWM: wm };
  const bm = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: .85, envMapIntensity: .22 });
  bm.onBeforeCompile = s => {
    Object.assign(s.uniforms, bu);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec4 ofs;uniform vec2 uC;uniform float uT,uFade,uWet;uniform sampler2D uStain,uWM;varying vec3 vCol;varying float vBl;` + PITCH_GLSL)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal=normalize(vec3(sin(ofs.z)*.25,1.,cos(ofs.z)*.25));')
      .replace('#include <begin_vertex>', `
      vec2 b=mod(ofs.xy-uC,${PATCH.toFixed(1)})-${(PATCH / 2).toFixed(2)}; vec2 w=uC+b; float r=length(b)/${(PATCH / 2).toFixed(2)};
      float h=(.020+.026*ofs.w)*uFade*(1.-smoothstep(.72,1.,r)); float wr=wear(w); h*=1.-wr*.9; vec2 st=texture2D(uStain,(w+vec2(57.5,38.5))/vec2(115.,77.)).rg; float wp=texture2D(uWM,(w+vec2(57.5,38.5))/vec2(115.,77.)).r,md=clamp((st.g*1.1+wr*1.15)*(.7+.6*fract(ofs.w*31.)),0.,1.)*uWet; h*=1.-.8*smoothstep(.2,.6,md); h*=1.-.4*smoothstep(.3,.8,wp)*uWet;
      float ca=cos(ofs.z),sa=sin(ofs.z); vec2 lean=vec2(sin(ofs.w*40.),cos(ofs.w*70.))*.55+vec2(.12*sin(uT*1.7+w.x*.6),0.); lean.x+=sin(w.x*3.14159/5.25)>0.?.35:-.35;
      vec3 transformed=vec3(w.x+position.x*.0075*ca+lean.x*h*position.y*position.y,h*position.y,w.y+position.x*.0075*sa+lean.y*h*position.y*position.y);
      float L=pitchLines(w,.01); vCol=mix(vec3(.078,.16,.032)*(.72+.62*position.y)*(.8+.45*ofs.w)*mow(w)*(.87+vnoise(w*.12)*.35),vec3(.55,.58,.54)*(.7+.4*position.y),L*.9); vCol=mix(vCol*(1.-.25*uWet),vec3(.066,.049,.027)*(.6+.7*position.y),smoothstep(.1,.5,md)*.8); vBl=st.r*step(.25,fract(ofs.w*17.)); vCol=mix(vCol,vec3(.10,.004,.006)*(.6+.7*position.y),vBl*.92);`)
      .replace('#include <project_vertex>', 'vec4 mvPosition=viewMatrix*vec4(transformed,1.);gl_Position=h<.004?vec4(2.,2.,2.,1.):projectionMatrix*mvPosition;')
      .replace('#include <worldpos_vertex>', '#if defined(USE_ENVMAP)||defined(USE_SHADOWMAP)\nvec4 worldPosition=vec4(transformed,1.);\n#endif');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vCol;varying float vBl;uniform float uWet;').replace('#include <color_fragment>', 'diffuseColor.rgb=vCol;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(mix(roughness,.6,uWet),.35,vBl);').replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular*=1.-.82*uWet*(1.-vBl);reflectedLight.indirectSpecular*=1.-.55*uWet;').replace('#include <normal_fragment_begin>', 'vec3 normal=normalize(vNormal);vec3 nonPerturbedNormal=normal;');
  };
  const blades = new THREE.Mesh(bg, bm); blades.frustumCulled = false; blades.receiveShadow = true; blades.visible = false; scene.add(blades);

  // ---- goals ----
  S.nets = []; const white = new THREE.MeshStandardMaterial({ color: 0xf4f6f6, roughness: .3, metalness: .1 }), grey = new THREE.MeshStandardMaterial({ color: 0x8b9094, roughness: .5, metalness: .6 });
  for (const sx of [-1, 1]) {
    const g = new THREE.Group(), post = (x1, y1, z1, x2, y2, z2, r, m) => {
      const a = new THREE.Vector3(x1, y1, z1), b = new THREE.Vector3(x2, y2, z2), l = a.distanceTo(b), c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, l, 14), m);
      c.position.copy(a).add(b).multiplyScalar(.5); c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.sub(a).normalize()); c.castShadow = true; g.add(c);
    };
    const X = sx * (F.hx + .06), W = F.goalW + .06, H = F.goalH + .06, D = sx * (F.hx + F.goalD);
    post(X, 0, -W, X, H + .06, -W, .06, white); post(X, 0, W, X, H + .06, W, .06, white); post(X, H, -W - .06, X, H, W + .06, .06, white);
    for (const z of [-W, W]) { post(D, 0, z, D, 1.9, z, .03, grey); post(D, 1.9, z, X, H, z, .025, grey); post(X, .03, z, D, .03, z, .025, grey); } post(D, .03, -W, D, .03, W, .025, grey); post(D, 1.9, -W, D, 1.9, W, .02, grey);
    scene.add(g); S.nets.push(new Net(scene, X, D, W, H, sx));
  }
  // corner flags
  const flags = []; for (const x of [-F.hx, F.hx]) for (const z of [-F.hz, F.hz]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(.018, .018, 1.5, 6), white); p.position.set(x, .75, z); p.castShadow = true; scene.add(p);
    const fg = new THREE.PlaneGeometry(.42, .3, 6, 1); fg.translate(.21, 0, 0); const f = new THREE.Mesh(fg, new THREE.MeshStandardMaterial({ color: 0xd3182c, side: THREE.DoubleSide, roughness: .8 })); f.position.set(x, 1.33, z); f.castShadow = true; scene.add(f); flags.push(f);
  }

  // ---- LED boards ----
  const lc = document.createElement('canvas'); lc.width = 4096; lc.height = 128; const lx = lc.getContext('2d');
  const ads = [['KNOCHEN & SÖHNE', '#0b1f4b', '#fff', 'ORTHOPÄDIE'], ['BRUTALA', '#c40f22', '#fff', 'DAS BIER DANACH'], ['PFLASTERKÖNIG', '#f4f4f4', '#c40f22', 'HÄLT.'], ['GRÄTSCHTEC', '#0a0a0a', '#e9ff2e', 'STOLLEN AUS STAHL'], ['ZAHNERSATZ24', '#0d6b57', '#fff', 'ÜBER NACHT'], ['AUA VERSICHERUNG', '#f3b700', '#111', 'ZAHLT NIE']];
  ads.forEach((a, i) => { const w = 4096 / ads.length, X = i * w; lx.fillStyle = a[1]; lx.fillRect(X, 0, w + 1, 128); lx.fillStyle = a[2]; lx.textBaseline = 'middle'; lx.textAlign = 'center'; lx.font = 'italic 900 66px "Arial Black", Arial, sans-serif'; lx.fillText(a[0], X + w / 2, 50, w - 40); lx.font = '700 26px Arial, sans-serif'; lx.fillText(a[3], X + w / 2, 102, w - 60); });
  const lt = new THREE.CanvasTexture(lc); lt.colorSpace = THREE.SRGBColorSpace; lt.wrapS = THREE.RepeatWrapping; lt.anisotropy = 16;
  const lm = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xffffff, emissiveMap: lt, emissiveIntensity: .8, roughness: .35 }), dark = new THREE.MeshStandardMaterial({ color: 0x14171b, roughness: .6, metalness: .3 });
  const board = (w, x, z, r) => { const g = new THREE.BoxGeometry(w, .95, .12), uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * w / 34); const m = new THREE.Mesh(g, [dark, dark, dark, dark, lm, dark]); m.position.set(x, .5, z); m.rotation.y = r; m.castShadow = true; m.receiveShadow = true; scene.add(m); };
  board(F.bx * 2, 0, -F.bz - .06, 0); board(F.bz * 2, -F.bx - .06, 0, Math.PI / 2); board(F.bz * 2, F.bx + .06, 0, -Math.PI / 2);
  board(F.bx * 2, 0, F.bz + .06, Math.PI);

  // ---- bowl ----
  const hx = F.bx + 3.2, hz = F.bz + 3.2, R0 = 9, CS = 14;
  const path = d => { const r = R0 + d, o = []; [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]].forEach(([sx, sz, q]) => { for (let i = 0; i <= CS; i++) { const a = (q + i / CS) * Math.PI / 2; o.push([sx * (hx - R0) + Math.cos(a) * r, sz * (hz - R0) + Math.sin(a) * r]); } }); o.push(o[0]); return o; };
  const sweep = (prof, mat, vs = 1) => {
    const P = [], U = [], I = []; let v = 0;
    for (let s = 0; s < prof.length - 1; s++) { // separate vertices per face for hard edges
      const [d0, h0] = prof[s], [d1, h1] = prof[s + 1], a = path(d0), b = path(d1), len = Math.hypot(d1 - d0, h1 - h0); let u = 0; const base = P.length / 3;
      a.forEach((p, i) => { if (i) u += Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]); P.push(p[0], h0, p[1], b[i][0], h1, b[i][1]); U.push(u * vs, v * vs, u * vs, (v + len) * vs); });
      for (let i = 0; i < a.length - 1; i++) { const k = base + i * 2; I.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); } v += len;
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat); scene.add(m); return m;
  };
  const conc = new THREE.MeshStandardMaterial({ color: 0x4d5258, roughness: .95, side: THREE.DoubleSide, envMapIntensity: .3 }), seat = new THREE.MeshStandardMaterial({ color: 0x31343b, roughness: .8, side: THREE.DoubleSide, envMapIntensity: .3 });
  const stand = (h0, dd, per) => { const m = seat.clone(); m.onBeforeCompile = s => { s.uniforms.uDim = WX.uDim; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vS;varying vec3 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvS=uv;vP=position;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uDim;varying vec2 vS;varying vec3 vP;').replace('#include <map_fragment>', `float q=mod(vS.y-${h0.toFixed(2)},${per.toFixed(2)}),s=-1.;if(abs(vP.x)<50.8)s=vP.z>0.?50.8-vP.x:vP.x+50.8;else if(abs(vP.z)<31.8)s=vP.x<0.?31.8-vP.z:vP.z+31.8;if(vS.y>${h0.toFixed(2)}){if(s>0.&&abs(mod(s,13.4)-6.7)<.62){diffuseColor.rgb=vec3(.16)+vec3(.35,.3,.0)*step(q,.07);}else{float f=abs(fract(vS.x/.56)-.5),a=fwidth(vS.x/.56);float k=(1.-smoothstep(.42-a,.42+a,f))*step(${dd.toFixed(2)},q)*(1.-smoothstep(${(dd+.36).toFixed(2)},${(dd+.4).toFixed(2)},q));diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.3,.018,.03),k);}}diffuseColor.rgb*=uDim;`); }; m.customProgramCacheKey = () => 'st' + per; return m; };
  const detail = (base, key, color, extra = {}) => { const m = new THREE.MeshStandardMaterial({ roughness: .9, side: THREE.DoubleSide, envMapIntensity: .3, ...extra }); m.onBeforeCompile = s => { s.uniforms.uDim = WX.uDim; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vS;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvS=uv;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uDim;varying vec2 vS;float h1(float n){return fract(sin(n*91.7)*43758.5);}float line1(float x,float p,float w){float f=abs(fract(x/p-.5)-.5)*p,a=fwidth(x)*.75;return (1.-smoothstep(w-a,w+a,f))*min(1.,w/max(a,1e-4));}`).replace('#include <map_fragment>', base + 'diffuseColor.rgb*=uDim;').replace('#include <emissivemap_fragment>', color); }; m.customProgramCacheKey = () => 'dt' + key; return m; };
  // glazed concourse: lit bays between concrete columns, dark mullions, some bays shuttered, cladding above
  const gallery = (h, top, glow) => detail(`float bay=floor(vS.x/4.6),r=h1(bay+${glow.toFixed(1)});float col=line1(vS.x,4.6,.34),mul=max(line1(vS.x,1.15,.035),line1(vS.y-1.05,20.,.05));float win=smoothstep(.0,.06,vS.y-.35)*(1.-smoothstep(${h.toFixed(2)}-.06,${h.toFixed(2)},vS.y))*(1.-col)*(1.-mul)*step(.16,r);float rib=.8+.2*sin(vS.x*20.9*(1.-smoothstep(.1,.3,fwidth(vS.x)))),up=smoothstep(${h.toFixed(2)},${top.toFixed(2)},vS.y);diffuseColor.rgb=mix(vec3(.085,.095,.108),vec3(.05,.056,.066)*rib,step(${h.toFixed(2)},vS.y));diffuseColor.rgb*=1.-.5*col*step(vS.y,${h.toFixed(2)});diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.012),win);`,
    'g' + h + top, `float lampY=exp(-pow((vS.y-${(h * .82).toFixed(2)})*2.2,2.));float ppl=smoothstep(.46,.5,h1(floor(vS.x*1.9)+3.))*(1.-smoothstep(1.25,1.5,vS.y+.3*h1(floor(vS.x*1.9))));vec3 warm=mix(vec3(1.,.72,.42),vec3(.8,.92,1.),step(.78,r));totalEmissiveRadiance+=win*warm*(.16+.5*lampY)*(.55+.6*r)*(1.-.75*ppl);totalEmissiveRadiance+=vec3(.012,.016,.022)*(1.-up);`);
  // roof underside: trapezoid sheeting, purlins, catwalk, spill from the floodlights at the front edge and small downlights
  const soffit = detail(`float fade=1.-smoothstep(.12,.4,fwidth(vS.x)),rib=.86+.14*sin(vS.x*12.57)*fade,pur=line1(vS.y,2.6,.11),seam=line1(vS.x,7.2,.09);diffuseColor.rgb=vec3(.21,.225,.245)*rib*(1.-.55*pur)*(1.-.4*seam);`,
    'soffit', `float v0=vS.y;float spill=exp(-v0*.16)*.34+exp(-pow((v0-15.)*.1,2.))*.05;vec2 q=vec2(mod(vS.x,7.2)-3.6,mod(v0-1.3,6.5)-3.25);float row=step(5.,v0)*step(v0,24.);float dn=exp(-dot(q,q)*18.)*2.6+exp(-dot(q,q)*.5)*.05;float cat=(1.-smoothstep(.35,.45,abs(v0-11.05)));totalEmissiveRadiance+=diffuseColor.rgb*vec3(.86,.95,1.1)*spill+row*dn*vec3(1.,.9,.72);totalEmissiveRadiance*=1.-.6*cat;`, { color: 0xffffff, metalness: .2, envMapIntensity: .25 });
  const rows = [], tier = (d0, h0, n, dd, dh) => { const p = [[d0, 0.0 + (h0 > 5 ? h0 - 1.6 : 0)], [d0, h0]]; for (let i = 0; i < n; i++) { const d = d0 + i * dd, h = h0 + i * dh; rows.push([d + dd * .55, h, 1 - .55 * i / n]); p.push([d + dd, h], [d + dd, h + dh]); } return p; };
  sweep(tier(0, 1.3, 20, .82, .44), stand(1.3, .82, 1.26));
  const t1d = 16.4, t1h = 10.1; sweep([[t1d, t1h], [t1d, t1h + 3.0]], gallery(2.5, 3, 1)); // concourse wall
  sweep(tier(t1d - 2.2, t1h + 3.6, 22, .8, .6), stand(1.6, .8, 1.4)); sweep([[t1d - 2.2, t1h + 2], [t1d, t1h + 2]], conc);
  const bd = t1d - 2.2 + 22 * .8, bh = t1h + 3.6 + 22 * .6; sweep([[bd, bh], [bd, bh + 5.5]], gallery(3, 5.5, 7));
  const roof = new THREE.MeshStandardMaterial({ color: 0x23282e, roughness: .55, metalness: .5, side: THREE.DoubleSide, envMapIntensity: .5 });
  sweep([[bd + 1, bh + 6.5], [6, bh + 9.2], [5.6, bh + 8.1]], roof); sweep([[5.6, bh + 8.1], [bd + 1, bh + 5.3]], soffit);
  sweep([[5.7, bh + 8.0], [7.2, bh + 7.93]], new THREE.MeshBasicMaterial({ color: new THREE.Color(1.1, 1.15, 1.25), side: THREE.DoubleSide }));
  sweep([[t1d - 2.24, t1h + 2.25], [t1d - 2.24, t1h + 3.4]], new THREE.MeshStandardMaterial({ color: 0, emissive: 0xffffff, emissiveMap: lt, emissiveIntensity: .5, side: THREE.DoubleSide }), 1 / 34).geometry.attributes.uv.array.forEach((v, i, a) => { if (i % 2) a[i] = i % 4 === 1 ? 0 : 1; });
  // roof: lattice girders hanging under the skin, ring beam, single floodlight heads
  { const seg = [], U = new THREE.Vector3(0, 0, 1), P = path(6.4), Q = path(bd), a = path(5.9), n = 52, per = P.length - 1, len = [0]; for (let i = 0; i < per; i++) len.push(len[i] + Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1])); const at = (p, t) => { const D = t * len[per]; let j = 0; while (j < per - 1 && len[j + 1] < D) j++; const f = (D - len[j]) / (len[j + 1] - len[j]); return [p[j][0] + (p[j + 1][0] - p[j][0]) * f, p[j][1] + (p[j + 1][1] - p[j][1]) * f]; }, v = (p, y) => new THREE.Vector3(p[0], y, p[1]);
    for (let i = 0; i < n; i++) { const p = at(P, i / n), q = at(Q, i / n), T0 = v(p, bh + 7.9), T1 = v(q, bh + 5.35), B0 = v(p, bh + 6.9), B1 = v(q, bh + 3.5), K = 9; seg.push([T0, T1, .2], [B0, B1, .2]); for (let k = 0; k <= K; k++) { const u = T0.clone().lerp(T1, k / K), l = B0.clone().lerp(B1, k / K); seg.push([u, l, .1]); if (k < K) seg.push(k % 2 ? [u, B0.clone().lerp(B1, (k + 1) / K), .1] : [l, T0.clone().lerp(T1, (k + 1) / K), .1]); } }
    for (const [y, w] of [[bh + 7.85, .28], [bh + 6.9, .22]]) for (let i = 0; i < per; i++) seg.push([v(P[i], y), v(P[i + 1], y), w]);
    const steel = new THREE.MeshStandardMaterial({ color: 0x8d949b, roughness: .5, metalness: .55, envMapIntensity: .7 }), tr = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), steel, seg.length), dm = new THREE.Object3D(); seg.forEach(([p, q, w], i) => { dm.position.copy(p).add(q).multiplyScalar(.5); dm.lookAt(q); dm.scale.set(w, w, p.distanceTo(q)); dm.updateMatrix(); tr.setMatrixAt(i, dm.matrix); }); scene.add(tr);
    const heads = []; for (let i = 0; i < a.length - 1; i++) { const p = v(a[i], bh + 6.55), q = v(a[i + 1], bh + 6.55), L = p.distanceTo(q), m = Math.max(1, Math.round(L / 1.5)); for (let k = 0; k < m; k++) heads.push(p.clone().lerp(q, (k + .5) / m)); }
    const on = heads.filter((_, i) => i % 9 < 7), lm = new THREE.InstancedMesh(new THREE.BoxGeometry(1.05, .62, .22), [0, 1, 2, 3, 4, 5].map(i => i === 4 ? new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 9.4, 10) }) : steel), on.length); dm.scale.setScalar(1); on.forEach((p, i) => { dm.position.copy(p); dm.lookAt(p.x * .35, 0, p.z * .2); dm.updateMatrix(); lm.setMatrixAt(i, dm.matrix); }); scene.add(lm);
    const hc = document.createElement('canvas'); hc.width = hc.height = 128; const hx2 = hc.getContext('2d'), hg = hx2.createRadialGradient(64, 64, 0, 64, 64, 64); hg.addColorStop(0, 'rgba(255,255,255,1)'); hg.addColorStop(.08, 'rgba(235,242,255,.5)'); hg.addColorStop(.3, 'rgba(200,218,255,.13)'); hg.addColorStop(1, 'rgba(180,205,255,0)'); hx2.fillStyle = hg; hx2.fillRect(0, 0, 128, 128);
    const pg2 = new THREE.BufferGeometry().setFromPoints(on.filter((_, i) => i % 3 === 1).map(p => p.clone().multiply(new THREE.Vector3(.985, 1, .985)))); S.halo = new THREE.Points(pg2, new THREE.PointsMaterial({ map: new THREE.CanvasTexture(hc), size: 13, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })); S.halo.frustumCulled = false; scene.add(S.halo); } // air glows around the lamps

  // ---- crowd: the real avatars, dressed as fans, rendered into an impostor atlas ----
  const COL = 16, POSE = 5, AW = 128, AH = 256, atlas = new THREE.WebGLRenderTarget(COL * AW, POSE * AH, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4 });
  {
    const cs = new THREE.Scene(); cs.environment = scene.environment; const l = new THREE.DirectionalLight(0xffffff, 1.9); l.position.set(1, 4, 2.4); cs.add(l);
    // [shirt, trousers, jacket?] - columns 0-3 home colours, 4-7 away colours, 8-15 everyday clothes
    const W = [['#dcdcd6', '#23262d'], ['#b3122a', '#2c3444', '#7c0f20'], ['#dcdcd6', '#3a4a66'], ['#16171b', '#2c3444', '#16171b'], ['#e0b414', '#23262d'], ['#12306e', '#2b2e35', '#12306e'], ['#e0b414', '#3a4a66'], ['#12306e', '#6b6455'], ['#2a2e36', '#2c3444', '#22262d'], ['#5b6470', '#23262d'], ['#3d4a3a', '#38352e', '#3d4a3a'], ['#8a8f96', '#2c3444'], ['#1c2638', '#4a5568', '#1c2638'], ['#6b3b32', '#23262d'], ['#474b52', '#1f2126', '#474b52'], ['#a9a69c', '#3a4a66']];
    const cam = new THREE.OrthographicCamera(-.56, .56, 1.12, -1.12, .1, 10), clips = ['idle', 'fanClap', 'fanUp', 'fanScarf', 'sit'];
    const scarfMat = [['#b3122a', '#e6e6e0'], ['#12306e', '#e0b414']].map(([p, q]) => { const c = document.createElement('canvas'); c.width = 160; c.height = 20; const x = c.getContext('2d'); for (let i = 0; i < 10; i++) { x.fillStyle = i % 2 ? p : q; x.fillRect(i * 16, 0, 16, 20); } const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return new THREE.MeshStandardMaterial({ map: t, roughness: 1, side: THREE.DoubleSide }); }), scarf = new THREE.Mesh(new THREE.PlaneGeometry(1.02, .17), scarfMat[0]);
    const old = renderer.getRenderTarget(), oc = renderer.getClearAlpha(), occ = renderer.getClearColor(new THREE.Color()); renderer.setRenderTarget(atlas); renderer.setClearColor(0, 0); renderer.clear();
    for (let i = 0; i < COL; i++) {
      const [c, tr2, jk] = W[i], av = makeAvatar({ body: i % 2 ? 'm300' : 'm301', head: A.heads[[0, 2, 1, 0, 2, 0, 0, 2, 0, 2, 0, 2, 1, 2, 0, 2][i]], tone: [0, 1, 0, 2, 4, 0, 3, 0, 1, 0, 2, 4, 0, 3, 4, 1][i], size: 512, kit: { id: 'fan' + i, civil: 1, jacket: jk, shirt: c, alt: c, trim: jk ? '#17191d' : c, shorts: tr2, socks: tr2, ink: c, pattern: '' } });
      cs.add(av.root); const mx = new THREE.AnimationMixer(av.root);
      for (let r = 0; r < POSE; r++) {
        mx.stopAllAction(); const a = mx.clipAction(A.clips[clips[r]]); a.play(); a.time = r ? .5 : i * .7; mx.update(0); av.root.rotation.y = rnd(-.35, .35) * (r === 3 ? .3 : 1); av.root.updateMatrixWorld(true);
        if (r === 3 && i < 8) { scarf.material = scarfMat[i < 4 ? 0 : 1]; scarf.position.set(0, 2.06, .16); cs.add(scarf); } else scarf.removeFromParent();
        cam.position.set(0, 1.1, 5); cam.lookAt(0, 1.1, 0); cam.updateMatrixWorld(); atlas.viewport.set(i * AW, r * AH, AW, AH); atlas.scissor.set(i * AW, r * AH, AW, AH); atlas.scissorTest = true; renderer.setRenderTarget(atlas); renderer.render(cs, cam);
      }
      cs.remove(av.root); av.bodyTex.dispose(); av.mesh.skeleton.dispose();
    }
    atlas.scissorTest = false; atlas.viewport.set(0, 0, COL * AW, POSE * AH); renderer.setRenderTarget(old); renderer.setClearColor(occ, oc);
  }
  const off = [], nor = [], seats = []; rows.forEach(([d, h, lit]) => { const p = path(d); let carry = rnd(.5); for (let i = 0; i < p.length - 1; i++) { const [x0, z0] = p[i], [x1, z1] = p[i + 1], L = Math.hypot(x1 - x0, z1 - z0); if (L < 1e-4) continue; let s = carry; for (; s < L; s += .56) { const x = x0 + (x1 - x0) * s / L, z = z0 + (z1 - z0) * s / L; if (L > 5 && Math.abs((s % 13.4) - 6.7) < .7) continue; let nx = -(z1 - z0) / L, nz = (x1 - x0) / L; if (nx * x + nz * z > 0) { nx = -nx; nz = -nz; } if (Math.abs(x) < 3.4 && z < 0 && h < 4.2) continue; if (Math.random() < .085) { seats.push(x, h, z, Math.atan2(nx, nz)); continue; } off.push(x + rnd(-.09, .09), h - .02, z + rnd(-.07, .07), Math.random()); nor.push(nx, nz, lit); } carry = s - L; } });
  const cg = new THREE.InstancedBufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute([-.5, 0, 0, .5, 0, 0, .5, 1, 0, -.5, 1, 0], 3)); cg.setIndex([0, 1, 2, 0, 2, 3]);
  cg.setAttribute('ofs', new THREE.InstancedBufferAttribute(new Float32Array(off), 4)); cg.setAttribute('nor', new THREE.InstancedBufferAttribute(new Float32Array(nor), 3)); cg.instanceCount = off.length / 4; S.crowdCount = cg.instanceCount;
  const cu = { uMap: { value: atlas.texture }, uT: { value: 0 }, uEx: { value: new THREE.Vector2() }, uA1: { value: new THREE.Color('#e0b414') }, uA2: { value: new THREE.Color('#12306e') }, uDim: WX.uDim }; S.away = (a, b) => { cu.uA1.value.set(a); cu.uA2.value.set(b); };
  const cm = new THREE.ShaderMaterial({
    uniforms: cu, side: THREE.DoubleSide, alphaToCoverage: true,
    vertexShader: `attribute vec4 ofs;attribute vec3 nor;uniform float uT;uniform vec2 uEx;varying vec2 vU;varying vec4 vB;varying vec3 vH;
    void main(){float s=ofs.w,h1=fract(s*91.7),h2=fract(s*317.3),h3=fract(s*713.9);
      float away=smoothstep(-6.,6.,ofs.x-8.+h3*4.)>.5?1.:0.; float ex=mix(uEx.x,uEx.y,away);
      float c=h1<.46?away*4.+floor(h2*4.):8.+floor(h2*8.);
      float beat=fract(h3+floor(uT*(.9+h1*1.3)+h2*7.)*.379), pose=0.;
      if(beat<ex*1.05)pose=1.+floor(fract(beat*17.3+h1)*2.99); if(c>7.5&&pose>2.5)pose=2.; else if(h2>.93&&c<7.5)pose=3.;
      float sit=step(.3,h1)*(1.-step(.5,pose))*step(ex,.35);pose=mix(pose,4.,sit);float mir=h3>.5?1.:-1.; vU=vec2((c+(position.x*mir*.97+.5))/16.,(pose+.01+position.y*.98)/5.);
      float hop=pose>1.5?abs(sin(uT*(5.+h1*2.)+s*40.))*.2*ex:0.; vec2 t=vec2(-nor.y,nor.x); float sc=.9+.16*h2;
      vec3 p=vec3(ofs.x,ofs.y+position.y*2.24*sc+hop,ofs.z);p.xz+=t*(position.x*1.12*sc+sin(uT*(.7+h1)+s*60.)*.035*position.y);
      float lum=nor.z*(.7+.42*fract(s*57.3))*(.2+.95*smoothstep(.02,.72,position.y+.12*sit)); vB=vec4(vec3(lum)*(vec3(1.)+(vec3(h1,h2,h3)-.5)*.24),step(.99975-.0012*ex,fract(s*4177.3+floor(uT*9.+h2*9.)*.6180339)));
      vec4 mv=viewMatrix*vec4(p,1.);float hz=1.-exp(-max(0.,-mv.z-14.)*.0062);vH=vec3(position.x*mir,position.y,hz);gl_Position=projectionMatrix*mv;}`,
    fragmentShader: `uniform sampler2D uMap;uniform float uDim;uniform vec3 uA1,uA2;varying vec2 vU;varying vec4 vB;varying vec3 vH;void main(){vec4 c=texture2D(uMap,vU);float al=clamp((c.a-.42)/max(fwidth(c.a),.06)+.5,0.,1.);if(al<.04)discard;vec3 k=c.rgb/max(c.a,.01);/* visiting fans are painted yellow and blue, recolour them for each club */if(vU.x>=.25&&vU.x<.5||vU.y>.6){float m=max(max(k.r,k.g),max(k.b,.001));vec3 n=k/m;k=mix(k,uA1*m*1.35,smoothstep(.3,.5,min(n.r,n.g)-n.b));k=mix(k,uA2*m*6.5,smoothstep(.55,.75,n.b-n.g));}float g=dot(k,vec3(.3,.59,.11));k=mix(vec3(g),k,.84)*vB.rgb*1.42;k=mix(k,vec3(.052,.062,.08),vH.z)*uDim;k+=vB.a*exp(-dot(vec2(vH.x-.1,vH.y-.7)*vec2(9.,18.),vec2(vH.x-.1,vH.y-.7)*vec2(9.,18.)))*vec3(3.6,3.8,4.);gl_FragColor=vec4(k,al);}`,
  });
  const crowd = new THREE.Mesh(cg, cm); crowd.frustumCulled = false; scene.add(crowd);
  { // empty seats
    const a = new THREE.BoxGeometry(.44, .05, .4), b = new THREE.BoxGeometry(.44, .44, .05); a.translate(0, .42, .02); b.translate(0, .64, -.19); const g = new THREE.BufferGeometry(), P = [...a.attributes.position.array, ...b.attributes.position.array], N = [...a.attributes.normal.array, ...b.attributes.normal.array], I = [...a.index.array, ...Array.from(b.index.array, i => i + a.attributes.position.count)]; g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setIndex(I);
    const m = new THREE.InstancedMesh(g, S.seats = new THREE.MeshLambertMaterial({ color: 0x5a0e18 }), seats.length / 4), o = new THREE.Object3D(); for (let i = 0; i < seats.length; i += 4) { o.position.set(seats[i], seats[i + 1], seats[i + 2]); o.rotation.y = seats[i + 3]; o.updateMatrix(); m.setMatrixAt(i / 4, o.matrix); } scene.add(m);
  }

  // ---- people around the pitch: baked avatar poses, instanced ----
  const crew = (o, clip, spots, time = .5) => {
    const av = makeAvatar({ size: 512, tone: 0, number: '', ...o }), mx = new THREE.AnimationMixer(av.root); mx.clipAction(A.clips[clip]).play(); mx.setTime(time); av.root.updateMatrixWorld(true); const m = av.mesh, g = m.geometry.clone(), p = g.attributes.position, v = new THREE.Vector3(); m.skeleton.update(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); m.applyBoneTransform(i, v); v.applyMatrix4(m.matrixWorld); p.setXYZ(i, v.x, v.y, v.z); } g.deleteAttribute('skinIndex'); g.deleteAttribute('skinWeight'); g.computeVertexNormals();
    const im = new THREE.InstancedMesh(g, m.material, spots.length), d = new THREE.Object3D(); spots.forEach(([x, z, r, y = 0], i) => { d.position.set(x, y, z); d.rotation.y = r; d.updateMatrix(); im.setMatrixAt(i, d.matrix); }); im.castShadow = true; im.receiveShadow = true; scene.add(im);
  };
  const vest = { id: 'vest', civil: 1, shirt: '#c8e010', alt: '#c8e010', trim: '#9aa3a8', sleeve: '#1b1e24', jacket: '#1b1e24', shorts: '#1b1e24', socks: '#1b1e24', ink: '#111', pattern: 'hoop' }, press = { ...vest, id: 'press', shirt: '#1f5fae', alt: '#1f5fae', pattern: '' }, Z = F.bz + 1.5, Xb = F.bx + 1.5;
  crew({ body: 'm301', head: 'm301', kit: vest }, 'idle', [[-40, -Z, Math.PI], [-24, -Z, Math.PI], [25, -Z, Math.PI], [41, -Z, Math.PI], [-Xb, 21, -Math.PI / 2], [Xb, -21, Math.PI / 2]], 2); crew({ body: 'm300', head: 'm026', kit: vest, tone: 4 }, 'idle2', [[-32, -Z, Math.PI], [33, -Z, Math.PI], [-Xb, -22, -Math.PI / 2], [Xb, 22, Math.PI / 2]], 4);
  crew({ body: 'm301', head: 'm026', kit: press }, 'crouch', [[-Xb, 8, Math.PI / 2], [-Xb, 11, 1.7], [-Xb, -9.5, 1.4], [Xb, 8.6, -Math.PI / 2], [Xb, -8, -1.5], [Xb, -12, -1.4]]);
  const subs = [['m301', 'm026', '#b3122a'], ['m300', 'm301', '#12306e']]; [-14, 14].forEach((x, i) => { const [bd2, hd, col] = subs[i], sp = []; for (let k = 0; k < 8; k++) if (k !== 5) sp.push([x - 3.9 + k * 1.1, -F.bz - 2.45, rnd(-.3, .3), .06]); crew({ body: bd2, head: hd, kit: { id: 'sub' + i, civil: 1, jacket: col, shirt: col, alt: col, trim: '#e6e6e0', shorts: '#17191d', socks: '#17191d', ink: col, pattern: '' } }, 'sit', sp); });
  // dugouts
  for (const x of [-14, 14]) {
    const g = new THREE.Group(), frame = new THREE.MeshStandardMaterial({ color: 0x2a2f35, metalness: .6, roughness: .4 }), glass = new THREE.MeshStandardMaterial({ color: 0x9fb4c0, transparent: true, opacity: .16, roughness: .08, side: THREE.DoubleSide, depthWrite: false }), box = (w, h, d, X, y, z, m, rx = 0) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(X, y, z); b.rotation.x = rx; g.add(b); return b; };
    box(9.4, .06, 1.6, 0, .03, 0, frame); box(9.4, 1.9, .05, 0, 1, -.85, frame); box(9.4, .05, 1.5, 0, 2.02, -.15, glass, .1); for (const s of [-4.7, 4.7]) box(.05, 1.9, 1.5, s, 1, -.1, glass); for (const s of [-4.7, 0, 4.7]) box(.07, .07, 1.6, s, 2.05, -.15, frame, .1);
    for (let i = 0; i < 8; i++) { box(.55, .12, .5, -3.9 + i * 1.1, .42, -.35, new THREE.MeshStandardMaterial({ color: x < 0 ? 0x8c1524 : 0x12306e, roughness: .5 })); box(.55, .8, .1, -3.9 + i * 1.1, .85, -.62, g.children.at(-1).material); } g.position.set(x, 0, -F.bz - 2.1); scene.add(g);
  }
  // tunnel
  { const m = new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: .7 }), lit = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.45, 1.3) }), b = (w, h, d, x, y, z, k) => { const q = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), k); q.position.set(x, y, z); scene.add(q); }; const z = -F.bz - 5.4; b(.4, 3, 5, -2.6, 1.5, z, m); b(.4, 3, 5, 2.6, 1.5, z, m); b(5.6, .4, 5, 0, 3.1, z, m); b(4.8, 2.9, .1, 0, 1.4, z - 2.3, m); b(3.6, .08, .16, 0, 2.86, z + .6, lit); b(3.6, .08, .16, 0, 2.86, z - 1, lit); }
  // video cubes under the roof
  const sc2 = document.createElement('canvas'); sc2.width = 512; sc2.height = 256; const st2 = new THREE.CanvasTexture(sc2); st2.colorSpace = THREE.SRGBColorSpace; S.screen = (a, b, clock, msg) => { const x = sc2.getContext('2d'), key = a + b + clock + msg; if (S.sk === key) return; S.sk = key; x.fillStyle = '#07090c'; x.fillRect(0, 0, 512, 256); x.textAlign = 'center'; x.fillStyle = '#d1121f'; x.fillRect(0, 0, 512, 52); x.fillStyle = '#fff'; x.font = '900 34px "Arial Narrow",Arial'; x.fillText('KNOCHENBRECHER-ARENA', 256, 39, 480); if (msg) { x.font = '900 150px "Arial Narrow",Arial'; x.fillText(msg, 256, 200, 490); } else { x.font = '900 122px "Arial Narrow",Arial'; x.fillText(`${a} : ${b}`, 256, 172); x.font = '700 40px Arial'; x.fillStyle = '#f2c314'; x.fillText(clock, 256, 232); } st2.needsUpdate = true; };
  S.screen(0, 0, '00:00'); for (const x of [-1, 1]) { const m = new THREE.Mesh(new THREE.BoxGeometry(15, 7.5, .6), [roof, roof, roof, roof, new THREE.MeshBasicMaterial({ map: st2, color: new THREE.Color(1.1, 1.1, 1.1) }), roof]); m.position.set(x * (hx + 8), bh + 2.6, 0); m.rotation.y = -x * Math.PI / 2; m.rotation.order = 'YXZ'; m.rotation.x = .16; scene.add(m); }

  // ---- time of day and weather ----
  const dimmed = [conc, roof, S.seats].map(m => [m, m.color.clone()]); S.rain = new Rain(scene);
  S.weather = (sky, rain) => {
    const n = sky === 'nacht'; S.night = n; S.rain.set(rain, n); WX.uDim.value = n ? .42 : rain ? .78 : 1; for (const [m, c] of dimmed) m.color.copy(c).multiplyScalar(n ? .5 : 1);
    scene.background = skies[n ? 'nacht' : 'abend']; scene.backgroundIntensity = n ? 1 : rain ? .5 : .85; scene.environmentIntensity = n ? .74 : .95; scene.fog.color.set(n ? 0x0a1018 : rain ? 0x27313b : 0x1f2a38); scene.fog.density = rain ? .0042 : n ? .0014 : .0016;
    key.color.set(n ? 0xeef3ff : rain ? 0xe6ecf4 : 0xfff3e2); key.intensity = n ? 3.7 : rain ? 3.1 : 4.1; key.shadow.intensity = n ? .8 : rain ? .72 : 1; fill.intensity = n ? 1.35 : 1.1; rim.intensity = n ? 1.35 : .9; S.halo.material.opacity = n ? rain ? .5 : .3 : rain ? .16 : 0; S.longK = n ? .5 : rain ? .2 : .3;
  };
  S.weather('abend', false);

  let t = 0; const ex = [.1, .1]; S.mask = [1, 1]; S.maskT = 0; S.goalFor = id => { S.mask = id ? [0, 1] : [1, 0]; S.maskT = 6; S.excite = 1.7; };
  S.update = (dt, cam, focus, close) => {
    t += dt; if ((S.maskT -= dt) < 0) S.mask = [1, 1]; for (const i of [0, 1]) ex[i] += ((S.excite > .02 ? .08 + Math.min(.92, S.excite) * S.mask[i] : .1) - ex[i]) * Math.min(1, dt * 4); S.excite = Math.max(0, S.excite - dt * .28);
    cu.uT.value = t; cu.uEx.value.set(ex[0], ex[1]); lt.offset.x = Math.floor(t / 7) * (1 / ads.length) + Math.min(1, (t % 7) / .7) ** 2 / ads.length;
    flags.forEach((f, i) => { const p = f.geometry.attributes.position; for (let k = 0; k < p.count; k++) p.setZ(k, Math.sin(t * 6 + p.getX(k) * 9 + i) * .06 * p.getX(k) / .42); p.needsUpdate = true; });
    const d = cam.position.distanceTo(focus), fade = clamp((19 - d) / 8, 0, 1); blades.visible = fade > .01; bu.uFade.value = fade; bu.uT.value = t; bu.uC.value.set(focus.x, focus.z);
    S.nets.forEach(n => n.update(dt));
  };
  return S;
}

// image-based light of a floodlit arena: dark sky, bright roof ring, green bounce from the pitch
function nightEnv(renderer) {
  const s = new THREE.Scene(), add = (g, c, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide })); m.position.set(x, y, z); s.add(m); return m; };
  add(new THREE.SphereGeometry(90, 24, 16), new THREE.Color(.035, .05, .085)); add(new THREE.CircleGeometry(60, 32), new THREE.Color(.05, .13, .03), 0, -2).rotation.x = -Math.PI / 2;
  add(new THREE.CylinderGeometry(52, 44, 16, 40, 1, true), new THREE.Color(.14, .14, .16), 0, 7); for (let i = 0; i < 28; i++) { const a = i / 28 * 6.283; add(new THREE.BoxGeometry(6, 1.6, .5), new THREE.Color(17, 17.6, 19), Math.cos(a) * 46, 27, Math.sin(a) * 46).lookAt(0, 0, 0); }
  const p = new THREE.PMREMGenerator(renderer), t = p.fromScene(s, .02, .1, 200).texture; p.dispose(); return t;
}
function skyTex(night) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 512), stops = night ? [[0, '#020409'], [.32, '#050a14'], [.5, '#121a27'], [.52, '#070a0f'], [1, '#030405']] : [[0, '#1b2f52'], [.25, '#34507c'], [.4, '#7f86a0'], [.47, '#d79a78'], [.505, '#e8a468'], [.52, '#1a1d24'], [1, '#08090b']]; for (const [k, q] of stops) g.addColorStop(k, q); x.fillStyle = g; x.fillRect(0, 0, 1024, 512);
  const col = night ? '70,84,108' : '236,190,170'; for (let i = 0; i < 60; i++) { const px = rnd(1024), py = rnd(90, 240), r = rnd(40, 150), q = x.createRadialGradient(0, 0, 0, 0, 0, r); q.addColorStop(0, `rgba(${col},${rnd(.04, night ? .13 : .24)})`); q.addColorStop(1, `rgba(${col},0)`); x.save(); x.translate(px, py); x.scale(1, .22); x.fillStyle = q; x.fillRect(-r, -r, 2 * r, 2 * r); x.restore(); }
  if (night) for (let i = 0; i < 260; i++) { x.fillStyle = `rgba(210,220,255,${rnd(.1, .6)})`; x.fillRect(rnd(1024), rnd(0, 180), 1, 1); } const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.mapping = THREE.EquirectangularReflectionMapping; return t;
}
// Spring-mesh goal net (roof, back and sides) that bulges where the ball hits it.
class Net {
  constructor(scene, X, D, W, H, sx) {
    this.sx = sx; const nz = 30, n1 = 8, n2 = 8, pts = [], uv = [], idx = [], step = .13;
    const prof = []; for (let i = 0; i <= n1; i++) { const k = i / n1; prof.push([X + (D - X) * k, H + (1.9 - H) * k]); } for (let i = 1; i <= n2; i++) { const k = i / n2; prof.push([D + sx * Math.sin(k * Math.PI) * .12, 1.9 * (1 - k)]); }
    let v = 0; prof.forEach((p, i) => { if (i) v += Math.hypot(p[0] - prof[i - 1][0], p[1] - prof[i - 1][1]); for (let j = 0; j <= nz; j++) { const z = -W + 2 * W * j / nz; pts.push(p[0], p[1], z); uv.push(z / step, v / step); } });
    const w = nz + 1; for (let i = 0; i < prof.length - 1; i++) for (let j = 0; j < nz; j++) { const a = i * w + j; idx.push(a, a + 1, a + w, a + 1, a + w + 1, a + w); }
    this.main = pts.length / 3; const side = z => { const m = 8, q = 8, b = pts.length / 3; for (let i = 0; i <= m; i++) for (let j = 0; j <= q; j++) { const k = i / m, top = H + (1.9 - H) * k, x = X + (D - X) * k, y = top * j / q; pts.push(x, y, z); uv.push(x / step, y / step); } for (let i = 0; i < m; i++) for (let j = 0; j < q; j++) { const a = b + i * (q + 1) + j; idx.push(a, a + 1, a + q + 1, a + 1, a + q + 2, a + q + 1); } }; side(-W); side(W);
    this.rest = new Float32Array(pts); this.vel = new Float32Array(pts.length); this.active = 0;
    this.pin = new Uint8Array(pts.length / 3); for (let i = 0; i < this.pin.length; i++) { const x = pts[i * 3], y = pts[i * 3 + 1]; if (Math.abs(x - X) < .01 || y < .01) this.pin[i] = 1; }
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); x.strokeStyle = '#fff'; x.lineWidth = 3.4; x.strokeRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 16;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); this.g = g;
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: t, alphaMap: t, transparent: true, side: THREE.DoubleSide, roughness: .8, depthWrite: false, opacity: .85 })); m.frustumCulled = false; m.renderOrder = 3; scene.add(m);
  }
  push(p, vel) { this.active = 2.5; const a = this.g.attributes.position.array; for (let i = 0; i < a.length; i += 3) { const dx = a[i] - p.x, dy = a[i + 1] - p.y, dz = a[i + 2] - p.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz), k = Math.exp(-d * d * 1.8); this.vel[i] += vel.x * k * .5; this.vel[i + 1] += vel.y * k * .25; this.vel[i + 2] += vel.z * k * .4; } }
  update(dt) {
    if (this.active <= 0) return; this.active -= dt; const a = this.g.attributes.position.array, v = this.vel, r = this.rest, e = Math.exp(-dt * 5);
    for (let i = 0; i < a.length; i++) { if (this.pin[i / 3 | 0]) { v[i] = 0; continue; } v[i] = (v[i] + (r[i] - a[i]) * 60 * dt) * e; a[i] += v[i] * dt; const d = a[i] - r[i]; if (d > .75) a[i] = r[i] + .75; else if (d < -.75) a[i] = r[i] - .75; } this.g.attributes.position.needsUpdate = true;
  }
}
