// Prüft core.bin, Skelett, Clips, Stoffpuppe und Player ohne Browser: node test/figuren.mjs
import { readFileSync } from 'node:fs';
import { parseCore } from '../src/core/assets.js';
import { V3, seed, rnd, rand } from '../src/core/math.js';
import { initRig, rig, B, BODY, BONES } from '../src/anim/rig.js';
import { Pose } from '../src/anim/skeleton.js';
import { poseClip } from '../src/anim/clips.js';
import { Player, ACT, POSE } from '../src/sim/player.js';

let failed = 0;
const check = (ok, text) => { if (!ok) failed++; console.log((ok ? 'ok      ' : 'FEHLER  ') + text); };
const file = readFileSync(new URL('../assets/core.bin', import.meta.url)), started = performance.now();
const core = parseCore(file.buffer.slice(file.byteOffset, file.byteOffset + file.length)); console.log(`core.bin entpackt in ${(performance.now() - started).toFixed(1)} ms`);
initRig(core); seed(7);

const DT = 1 / 60, ball = new V3(9, .2, 4), team = { id: 0 }, v = new V3();
const player = (more = {}) => new Player({ idx: 3, gk: false, pace: 1, name: 'Test', num: 7, ...more }, team, {});
const finite = a => a.every(Number.isFinite);
const LIMBS = ['L_', 'R_'].flatMap(s => [['UpperArm', 'Forearm'], ['Forearm', 'Hand'], ['Thigh', 'Calf'], ['Calf', 'Foot']].map(([a, b]) => [B[s + a], B[s + b]]));
const span = (p, a, b) => Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]);
/** größte Abweichung einer Gliedlänge von der Bindung, in cm */
const stretch = pose => Math.max(...LIMBS.map(([a, b]) => Math.abs(span(pose.mp, a, b) - span(rig.bindP, a, b))));
/** tiefster Punkt der Sohlen (Ferse, Spitze) in cm über dem Rasen */
function sole(skin) {
  let low = 99;
  ['L_Foot', 'R_Foot'].forEach((n, i) => {
    const f = B[n], [x, , z] = core.rig.toes[i], k = f * 12 + 4, fx = rig.bindP[f * 3], fz = rig.bindP[f * 3 + 2];
    for (const [px, py, pz] of [[fx, 0, fz - 4.5], [x, 1, z + 5]]) low = Math.min(low, (skin[k] * px + skin[k + 1] * py + skin[k + 2] * pz + skin[k + 3]) * 100);
  }); return low;
}

// ---------- Netze ----------
for (const [name, m] of Object.entries(core.meshes)) {
  let sum = true, bones = true; for (let i = 0; i < m.verts; i++) { let w = 0; for (let c = 0; c < 4; c++) { w += m.vtx[i * 24 + 20 + c]; bones &&= m.vtx[i * 24 + 16 + c] < BONES; } sum &&= w === 255; }
  if (!(sum && bones && m.idx.every(i => i < m.verts))) check(false, `Netz ${name}: Indizes oder Gewichte falsch`);
}
check(Object.keys(core.meshes).length === 12, `12 Netze, zusammen ${Object.values(core.meshes).reduce((s, m) => s + m.verts, 0)} Punkte`);
{ const p = player(); p.pose.rest(); p.pose.root.identity(); p.refresh(); let e = 0; for (let b = 0; b < BONES; b++) for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) e = Math.max(e, Math.abs(p.skin[b * 12 + r * 4 + c] - (r === c ? .01 : 0))); check(e < 1e-4, `Bindungslage ergibt Einheitsmatrizen (Abweichung ${e.toExponential(1)})`); }

// ---------- jeder Clip für sich ----------
{
  const pose = new Pose(), low = []; let ok = true, long = 0; pose.setRoot([1, 1, 1]); const face = { blink: 0, pain: 0, effort: 0, shout: 0 };
  for (const [name, c] of Object.entries(core.clips)) for (let i = 0; i <= 60; i++) {
    poseClip(pose, c, c.dur * i / 60); pose.finish(new V3(), face); ok &&= finite(pose.skin); long = Math.max(long, stretch(pose)); if (!c.only) low.push([sole(pose.skin), name]);
  }
  low.sort((a, b) => a[0] - b[0]); check(ok, `${Object.keys(core.clips).length} Clips ohne NaN`); check(long < .05, `Gliedlängen konstant (${long.toFixed(3)} cm)`); check(low[0][0] > -4, `Sohlen nie tief im Rasen (zwischen zwei Bildern höchstens ${low[0][0].toFixed(1)} cm bei ${low[0][1]})`);
}

// ---------- jede Aktion auf einer laufenden Figur ----------
{
  let ok = true, long = 0, jump = 0, where = ''; const last = new V3();
  for (const name in ACT) {
    if (name.startsWith('getup')) continue;          // beginnt im Liegen, siehe unten
    const p = player({ gk: name.startsWith('dive') || name === 'roll' }); p.want.set(4, 0, 2); for (let i = 0; i < 40; i++) { p.move(DT); p.anim(DT, ball, 2); }
    p.do(name); p.want.set(0, 0, 0); p.bonePos('Head', last);
    for (let i = 0; i < (ACT[name] + .6) * 60; i++) { p.move(DT); p.anim(DT, ball, 2); ok &&= finite(p.skin); long = Math.max(long, stretch(p.pose)); p.bonePos('Head', v); const d = v.distanceTo(last); if (d > jump) { jump = d; where = name; } last.copy(v); }
    ok &&= p.free;
  }
  check(ok, 'alle Aktionen laufen durch und enden'); check(long < .05, `Gliedlängen mit Fuß-IK konstant (${long.toFixed(3)} cm)`); check(jump < .3, `kein Sprung im Bild (Kopf höchstens ${(jump * 100).toFixed(0)} cm je Bild bei ${where})`);
}

// ---------- Stoffpuppe und Aufstehen ----------
{
  let rest = 0, slow = 0, deep = 9, ok = true, up = 0, jerk = 0; const RUNS = 40, last = new V3();
  for (let n = 0; n < RUNS; n++) {
    const p = player(); p.yaw = rnd(6); p.reset(); for (let i = 0; i < 30; i++) { p.want.set(rnd(-7, 7), 0, rnd(-7, 7)); p.move(DT); p.anim(DT, ball, 1); }
    p.fall(v.set(rnd(-6, 6), rnd(0, 3), rnd(-6, 6)), 1); p.rag.v[n % 15].x += rnd(-5, 5); p.rag.v[1].y += rnd(3); let i = 0;
    for (; i < 480 && p.rag.still < .3; i++) { p.anim(DT, ball, 1); ok &&= finite(p.skin); }
    if (p.rag.still >= .3) rest++; slow = Math.max(slow, i / 60); for (const q of p.rag.p) deep = Math.min(deep, q.y);
    p.bonePos('Pelvis', last); p.getUp(); p.want.set(0, 0, 0); for (let k = 0; k < 150; k++) { p.move(DT); p.anim(DT, ball, 2); ok &&= finite(p.skin); p.bonePos('Pelvis', v); jerk = Math.max(jerk, v.distanceTo(last)); last.copy(v); }
    if (p.free && p.bonePos('Head', v).y > 1.45) up++;
  }
  check(ok, 'Stoffpuppe ohne NaN'); check(rest === RUNS, `${rest} von ${RUNS} kommen zur Ruhe (spätestens nach ${slow.toFixed(1)} s)`); check(deep > .03, `alle Punkte über dem Rasen (${(deep * 100).toFixed(1)} cm)`); check(up === RUNS, `${up} von ${RUNS} stehen wieder`); check(jerk < .12, `Aufstehen ohne Ruck (Becken höchstens ${(jerk * 100).toFixed(0)} cm je Bild)`);
}

// ---------- halbe Rate, Aufzeichnung ----------
{
  const p = player(); p.want.set(6, 0, 0); for (let i = 0; i < 90; i++) { p.move(DT); p.anim(DT, ball, 0); } const x = p.skin[3], at = p.pos.x; p.move(DT); p.glide(); check(Math.abs(p.skin[3] - x - (p.pos.x - at)) < 1e-4, 'glide() schiebt die Figur mit');
  p.anim(DT, ball, 2); const D = new Float32Array(POSE * 2), before = Float32Array.from(p.skin); p.record(D, 0); for (let i = 0; i < 20; i++) { p.move(DT); p.anim(DT, ball, 2); } p.record(D, POSE); p.replay(D, 0, POSE, 0); let e = 0; before.forEach((s, i) => { e = Math.max(e, Math.abs(s - p.skin[i])); }); check(e < 1e-4, `Aufzeichnung stimmt (${e.toExponential(1)})`); p.replay(D, 0, POSE, .5); check(finite(p.skin), 'Zwischenbild der Aufzeichnung gültig');
}

// ---------- Tempo ----------
{
  const squad = Array.from({ length: 26 }, (_, i) => player({ idx: i, gk: i % 13 === 0 })); squad.forEach(p => p.pos.set(rnd(-40, 40), 0, rnd(-25, 25)));
  const NAMES = Object.keys(ACT).filter(n => !n.startsWith('getup')), frame = near => { for (let i = 0; i < squad.length; i++) { const p = squad[i]; if (p.free && rand() < .008) p.do(NAMES[rand() * NAMES.length | 0]); if (rand() < .02) p.want.set(rnd(-7, 7), 0, rnd(-7, 7)); p.move(DT); p.anim(DT, ball, near); } };
  for (let i = 0; i < 600; i++) frame(2);
  const measure = (near, rag) => { if (rag) for (let i = 0; i < 4; i++) squad[i].fall(v.set(rnd(-5, 5), 2, rnd(-5, 5)), 9); const list = []; for (let i = 0; i < 400; i++) { const t = performance.now(); frame(near); list.push(performance.now() - t); } list.sort((a, b) => a - b); return list[200]; };
  const full = measure(2), cheap = measure(0), rag = measure(2, true); console.log(`26 Figuren je Bild (Median): near 2 ${full.toFixed(3)} ms, near 0 ${cheap.toFixed(3)} ms, near 2 mit 4 Stürzen ${rag.toFixed(3)} ms`); check(full < 1.2, 'unter 1,2 ms');
  if (globalThis.gc) { const run = squad.slice(4); run.forEach(p => { p.act = null; p.want.set(5, 0, 1); }); gc(); const m = process.memoryUsage().heapUsed; for (let i = 0; i < 600; i++) for (let k = 0; k < run.length; k++) { run[k].move(DT); run[k].anim(DT, ball, 2); } console.log(`Neuanlagen: ${((process.memoryUsage().heapUsed - m) / 600 / 1024).toFixed(2)} KB je Bild`); }
}
console.log(failed ? `${failed} Prüfungen fehlgeschlagen` : 'alles in Ordnung'); process.exit(failed ? 1 : 0);
