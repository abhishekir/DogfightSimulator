/**
 * The player's aircraft, measured from the triangles the game draws:
 *
 *  - The F-22 against its published figures (Lockheed's and the USAF's fact sheets; the wing from
 *    Virginia Tech's design notes; TODO.md, "Reference: the aircraft"): length, span, sweep of both
 *    edges of the wing, its area, the span over the stabilators, the cant of the fins.
 *  - The F-22's silhouette from above, the side and the front against outlines traced from the US Air
 *    Force's three-view drawing of the F-22A (11 April 2006, public domain:
 *    commons.wikimedia.org/wiki/File:Lockheed_Martin_F-22A_Raptor_3-view_line_drawing.jpg), with the
 *    undercarriage the drawing has down taken off. The outlines are below, in the drawing's units
 *    (27.8 for the aircraft's 62 ft 1 in). Fails unless the area both cover is nearly the area
 *    either does, and unless neither's edge strays far from the other's.
 *  - Every moving surface of every type goes the right way: stick back lifts the trailing edges
 *    behind the balance point and drops those ahead of it; left stick lifts the left ones and drops
 *    the right; left rudder puts the fins' trailing edges to the left, or opens the split
 *    surfaces on the left alone; pulling hard droops the leading edges; each stays inside its stop,
 *    is still when the stick is, and answers to something.
 *  - Every part's skin faces outward: neighbouring triangles are wound the same way round, and the volume
 *    they enclose is positive.
 *  - Every value in its meshes is a number: one that is not blacks out the frame once bloom has
 *    spread it.
 *  - The lamps are on the wingtips, the plumes in the nozzles, the missile rail outside the body, and
 *    the pilot's eye under the canopy's glass.
 *  - In the game loop each type reaches the rates and the speed its row says, carries its own
 *    stores, and takes its own share of a hit.
 *  - Flown with one key held at a time, each type's surfaces answer the same at 60 and 30 fps, are
 *    seen to move from the chase camera (the pixels that differ between that frame and the same one
 *    with only those surfaces put back), and are at rest again soon after the key is let go.
 *
 *   node .github/tools/airframe.mjs [--part shape|fly|surfaces] [--aircraft f22|j36|f47] [--no-render]
 *
 * All of it, or one part, so that they can be run side by side: `surfaces` is the slow one, and
 * takes the types one at a time when `--aircraft` names one.
 *
 * Renders each type from above, the side, the front and behind to out/airframe-<type>-<view>.png,
 * with the stick hard over in the last; the F-22 laid over the drawing to airframe-drawing.png (red is
 * only the drawing, blue only the model); and, for each type, the chase view with each key held to
 * airframe-<type>-keys.png and close up all round to airframe-<type>-near.png. Look at them after
 * touching a shape.
 */
import { join } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { openGame, stepper, splice, arg, flag, OUT } from './lib.mjs';

// Closed outlines, "a,b a,b ...": x,z from above, z,y from the side, x,y from the front.
const DRAWING = {
  plan: '-10.08,4.49 -10.08,6.21 -8.84,7.34 -4.59,8.77 -4.51,8.85 -4.52,9.19 -6.62,11.1 -6.62,13.05 -4.34,13.75 -4.15,13.78 ' +
    '-1.74,11.62 -1.71,11.47 -1.72,10.32 -1.67,10.26 -1.09,10.78 -1.02,10.78 -0.29,10.26 -0.23,10.33 -0.23,11.77 ' +
    '-0.04,12.02 0.04,12.02 0.23,11.77 0.23,10.33 0.29,10.26 1.02,10.78 1.09,10.78 1.67,10.26 1.72,10.32 1.71,11.47 ' +
    '1.74,11.62 4.15,13.78 4.34,13.75 6.62,13.05 6.62,11.1 4.52,9.19 4.51,8.85 4.59,8.77 8.84,7.34 10.08,6.21 10.08,4.49 ' +
    '3.3,-1.55 2.87,-5.73 1.4,-7.14 1.36,-8.15 1.23,-10.05 1.19,-10.09 1.1,-11.02 0.97,-11.72 0.62,-12.97 0.31,-13.67 ' +
    '0.09,-14 -0.09,-14 -0.12,-13.97 -0.45,-13.39 -0.75,-12.58 -0.97,-11.72 -1.1,-11.02 -1.19,-10.09 -1.23,-10.05 ' +
    '-1.36,-8.15 -1.4,-7.14 -2.87,-5.73 -3.3,-1.55',
  side: '7.81,4.67 8.97,4.66 11.05,0.79 11.2,0.57 13.49,0.42 13.59,0.39 13.58,0.29 12.62,0.29 10.74,-0.12 10.67,-0.19 ' +
    '10.83,-0.31 10.78,-0.35 8.19,-0.81 7.66,-0.85 6.93,-0.97 5.86,-1.04 5.8,-1.07 2.6,-1.18 2.42,-1.18 2.37,-1.13 ' +
    '2.09,-1.19 -2.99,-1.25 -3.04,-1.28 -4.06,-1.28 -4.35,-1.33 -4.36,-1.3 -7.28,-1.17 -7.31,-1.18 -7.31,-1.24 -7.4,-1.17 ' +
    '-8.26,-1.15 -9,-1.1 -12.05,-0.81 -13.21,-0.55 -13.91,-0.29 -14,-0.19 -13.97,-0.12 -13.72,0.04 -13.24,0.26 -12.51,0.47 ' +
    '-11.09,0.78 -10.45,0.99 -10.2,1.12 -10.15,1.1 -9.62,1.42 -8.7,1.9 -8.35,2.03 -8.01,2.09 -7.51,2.09 -6.91,2.03 ' +
    '-6.11,1.9 -6.08,1.87 -5.14,1.77 -5.08,1.74 -4.72,1.77 -4.05,1.55 -2.79,1.42 -2.28,1.34 -1.06,1.26 5.31,1.23 5.44,1.41 ' +
    '6.99,4.62 7.04,4.66',
  front: '-4.32,4.72 -4.26,4.67 -2.57,1.68 -2.46,1.55 -2.27,1.45 -2.19,1.34 -2.19,1.16 -2.08,1.04 -1.19,1.32 -0.84,1.36 ' +
    '-0.77,1.43 -0.73,1.65 -0.64,1.84 -0.42,2.16 -0.15,2.33 0.06,2.34 0.35,2.21 0.5,2.05 0.66,1.8 0.76,1.47 0.88,1.33 ' +
    '1.17,1.31 1.76,1.14 2.09,1.01 2.16,1.08 2.16,1.21 2.21,1.34 2.32,1.45 2.45,1.49 2.52,1.56 4.23,4.6 4.3,4.66 4.31,4.57 ' +
    '2.69,1.26 2.56,0.89 2.63,0.81 2.75,0.77 4.17,0.61 6.84,0.57 6.92,0.54 8.26,0.44 9.74,0.22 9.84,0.16 10,-0.07 9.1,-0.03 ' +
    '9.02,0 7.45,0.1 7.39,0.13 7,0.12 5.5,0.2 4.6,0.18 4.59,0.24 3.26,0.26 2.78,0.1 2.41,-0.3 1.78,-1.12 -1.78,-1.12 ' +
    '-2.41,-0.3 -2.78,0.1 -3.26,0.26 -4.59,0.24 -4.6,0.19 -5.35,0.2 -7.08,0.14 -9.97,-0.09 -10,-0.05 -9.85,0.16 -9.76,0.22 ' +
    '-8.45,0.42 -7.04,0.54 -6.98,0.57 -4.09,0.64 -3.7,0.7 -2.86,0.77 -2.64,0.82 -2.57,0.92 -2.76,1.44 -4.28,4.55',
};
const LIMITS = { plan: { overlap: .98, stray: .2 }, side: { overlap: .97, stray: .25 }, front: { overlap: .82, stray: .3 } };
const SEED = `window.__seed=s=>{let a=s;Math.random=()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}};window.__seed(7);\n`;
const PART = arg('part', ''), part = n => !PART || PART === n, ONE = arg('aircraft', '');
const transform = h => {
  h = splice(stepper(h), '<script type="module">', '<script type="module">\n' + SEED);
  h = splice(h, 'while (terrainQueue.length && performance.now() < deadline) {', 'while (terrainQueue.length) {');
  h = splice(h, 'function updateCamera(dt){', 'function updateCamera(dt){if(window.__cam){window.__cam(camera);camera.updateProjectionMatrix();return}');
  return splice(h, 'window.__g = {', `window.__a = { AIRCRAFT, hangar, takeAircraft, poseSurfaces, AIR_M, JET_SCALE, F22_M, F22_X, lamp: _lampGeo, renderer, scene, setTime, resetParticlePool, resetContrails, showCockpit, behind() { camInit = false; },
  inward: [intakeDuctMat, nozzleLinerMat, nozzleGlowMat, darkMat] };
window.__g = {`); };
const g = await openGame({ transform, viewport: { width: 1366, height: 625 } });
const p = g.page; await p.waitForFunction(() => window.__g, null, { timeout: 90000 });
const png = async (name, url) => { await mkdir(OUT, { recursive: true }); await writeFile(join(OUT, `airframe-${name}.png`), Buffer.from(url.split(',')[1], 'base64')); };
let bad = 0;
const check = (name, ok, said = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${said ? ': ' + said : ''}`); };
const near = (name, got, want, tol, unit = '') => check(name, Math.abs(got - want) <= tol, `${got.toFixed(2)}${unit}, published ${want}${unit}`);

if (part('shape')) {
const shapes = await p.evaluate(() => {
  const A = window.__a, T = window.__g.THREE, out = {}, v = new T.Vector3();
  for (const [id, def] of Object.entries(A.AIRCRAFT)) {
    A.takeAircraft(id); A.poseSurfaces(0, 0, 0, 0, 0);
    const air = A.hangar[id], r = out[id] = { surfaces: [], parts: 0, inside: [], tris: 0, draws: 0 }; air.updateMatrixWorld(true);
    const back = air.matrixWorld.clone().invert(), at = new T.Matrix4(), tris = [];
    // Every triangle, in the airframe's own metres: x aft of the nose, y right, z up.
    const metres = m => { at.multiplyMatrices(back, m.matrixWorld); const q = m.geometry.attributes.position, a = []; for (let i = 0; i < q.count; i++) { v.fromBufferAttribute(q, i).applyMatrix4(at); a.push([v.z / A.AIR_M + def.cg, v.x / A.AIR_M, v.y / A.AIR_M]); } return a; };
    air.traverse(m => {
      // What battle damage has cut loose is a mesh inside the one it was cut from, and closed only with
      // it; the torn end that shows once it has gone (a stub) is no part of the shape.
      if (!m.isMesh || m.userData.fx || m.userData.stub || m.geometry === A.lamp) return; r.draws++; if (m.parent.isMesh) return;
      const P = [], ix = []; m.traverse(c => { if (!c.isMesh || c.userData.stub) return; const n = P.length; P.push(...metres(c)); for (const i of c.geometry.index.array) ix.push(n + i); }); r.tris += ix.length / 3;
      for (let i = 0; i < ix.length; i += 3) tris.push([P[ix[i]], P[ix[i + 1]], P[ix[i + 2]]]);
      if (A.inward.includes(m.material)) return;
      // Parts are the pieces joined by touching vertices. The volume each encloses, about its middle.
      const key = new Map(), root = [], id = P.map(c => { const k = c.map(n => Math.round(n * 2000)).join(); if (!key.has(k)) { key.set(k, root.length); root.push(root.length); } return key.get(k); });
      const find = a => { while (root[a] !== a) a = root[a] = root[root[a]]; return a; };
      for (let i = 0; i < ix.length; i += 3) { root[find(id[ix[i]])] = find(id[ix[i + 1]]); root[find(id[ix[i + 1]])] = find(id[ix[i + 2]]); }
      const part = new Map(); for (let i = 0; i < ix.length; i += 3) { const k = find(id[ix[i]]); if (!part.has(k)) part.set(k, []); part.get(k).push(i); }
      for (const list of part.values()) {
        const mid = [0, 0, 0]; for (const i of list) for (let j = 0; j < 3; j++) for (let c = 0; c < 3; c++) mid[c] += P[ix[i + j]][c] / list.length / 3;
        let vol = 0, clash = 0; const edges = new Map(); for (const i of list) { const [a, b, c] = [0, 1, 2].map(j => P[ix[i + j]].map((n, k) => n - mid[k]));
          const cr = [b[1] * c[2] - b[2] * c[1], b[2] * c[0] - b[0] * c[2], b[0] * c[1] - b[1] * c[0]], w = (a[0] * cr[0] + a[1] * cr[1] + a[2] * cr[2]) / 6; vol += w; const e = [0, 1, 2].map(j => id[ix[i + j]]); for (let j = 0; j < 3; j++) if (e[j] !== e[(j + 1) % 3]) { const [a, b] = [e[j], e[(j + 1) % 3]], k = Math.min(a, b) + '_' + Math.max(a, b), t = edges.get(k) || [0, 0]; t[a < b ? 0 : 1]++; edges.set(k, t); } }
        for (const [a, b] of edges.values()) if (a + b === 2 && a !== b) clash++;
        r.parts++; if (vol <= 0 || clash) r.inside.push(`${mid.map(n => n.toFixed(1))} (${list.length} triangles, ${vol.toFixed(3)} m³, ${clash} edges between triangles wound opposite ways)`); }
    });
    // Where the plane "axis = at" cuts the airframe.
    const cut = (axis, where, keep = () => true) => { const pts = []; for (const t of tris) for (let k = 0; k < 3; k++) { const a = t[k], b = t[(k + 1) % 3]; if ((a[axis] - where) * (b[axis] - where) < 0) { const f = (where - a[axis]) / (b[axis] - a[axis]), q = a.map((n, i) => n + (b[i] - n) * f); if (keep(q)) pts.push(q); } } return pts; };
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const t of tris) for (const c of t) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], c[i]); hi[i] = Math.max(hi[i], c[i]); }
    r.length = hi[0] - lo[0]; r.nose = lo[0]; r.span = hi[1] - lo[1]; r.half = def.half; r.said = def.length;
    const first = y => Math.min(...cut(1, y).map(q => q[0])), last = y => Math.max(...cut(1, y).map(q => q[0]));
    if (id === 'f22') {
      const deg = Math.atan2, D = 180 / Math.PI, le = (first(6) - first(3)) / 3, te = (last(5.8) - last(4.6)) / 1.2 /* short of the corner where the tip is cut */; r.le = deg(le, 1) * D; r.te = deg(te, 1) * D;
      // The reference wing: its edges carried straight on to the centre line and out to the tip.
      const h = r.span / 2, root = (last(4.6) - 4.6 * te) - (first(3) - 3 * le); r.area = 2 * h * (root + root + (te - le) * h) / 2;
      r.tail = 2 * Math.max(...cut(0, 17.8).map(q => q[1]));
      const mid = z => { const c = cut(2, z, q => q[1] > 0 && q[0] > 12).map(q => q[1]); return (Math.min(...c) + Math.max(...c)) / 2; }; r.cant = Math.atan2(mid(2.6) - mid(1.2), 1.4) * D;
    }
    // Surfaces: how the trailing edge moves for each input, or, of one wholly ahead of its hinge, the leading edge.
    const S = air.userData.surfaces;
    const edge = s => { const m = s.node.children[0], q = m.geometry.attributes.position; let fore = 0, aft = 0; for (let i = 0; i < q.count; i++) { if (q.getZ(i) < q.getZ(fore)) fore = i; if (q.getZ(i) > q.getZ(aft)) aft = i; } s.leads = q.getZ(aft) < -.1 * q.getZ(fore); const best = s.leads ? fore : aft; air.updateMatrixWorld(true); return v.fromBufferAttribute(q, best).applyMatrix4(at.multiplyMatrices(back, m.matrixWorld)).divideScalar(A.AIR_M).toArray(); };
    const rest = S.map(edge), move = (...a) => { A.poseSurfaces(...a); const e = S.map((s, i) => { const q = edge(s); return [q[0] - rest[i][0], q[1] - rest[i][1], s.angle]; }); A.poseSurfaces(0, 0, 0, 0, 0); return e; };
    const M = { none: move(0, 0, 0, 0, 0), pitch: move(1, 0, 0, 0, 0), roll: move(0, 1, 0, 0, 0), yaw: move(0, 0, 1, 0, 0), pull: move(0, 0, 0, 1, 0), brake: move(0, 0, 0, 0, 1), all: move(1, 1, 1, 1, 1) };
    S.forEach((s, i) => { s.node.updateMatrixWorld(true); const h = s.node.position; r.surfaces.push({ x: h.z / A.AIR_M + def.cg, y: h.x / A.AIR_M, side: s.side, fin: Math.abs(new T.Vector3(1, 0, 0).applyQuaternion(s.rest).y) > .5, leads: s.leads, split: s.split || 0, max: s.max, ...Object.fromEntries(Object.entries(M).map(([k, m]) => [k, m[i]])) }); });
    // Lamps, plumes and rail.
    const tipY = cut(0, def.tip.z / A.AIR_M + def.cg).map(q => q[1]); r.tipOff = def.tip.x / A.AIR_M - Math.max(...tipY);
    r.plumes = air.userData.nozzles.map((n, i) => { const m = air.userData.plumes[i], q = cut(0, m.position.z / A.AIR_M + def.cg, c => Math.abs(c[1] - m.position.x / A.AIR_M) < .7); const ys = q.map(c => c[1]), zs = q.map(c => c[2]), Y = m.position.x / A.AIR_M, Z = m.position.y / A.AIR_M; return Math.min(...ys) < Y && Math.max(...ys) > Y && Math.min(...zs) < Z && Math.max(...zs) > Z; });
    const rail = def.rail, belly = cut(0, rail.z / A.JET_SCALE / A.AIR_M + def.cg).map(q => q[2]); r.railUnder = Math.min(...belly) - rail.y / A.JET_SCALE / A.AIR_M;
    r.broken = []; air.traverse(m => { if (m.isMesh) for (const [n, a] of Object.entries(m.geometry.attributes)) if (!a.array.every(Number.isFinite)) r.broken.push(`${m.geometry.type} ${n}`); });
    // The eye: glass above it and either side of it, and none of the body's.
    const eye = def.eye, glass = new T.Box3().setFromObject(air.userData.canopy[0]).applyMatrix4(back); r.eye = glass.containsPoint(eye); r.over = (glass.max.y - eye.y) / A.AIR_M;
  }
  A.takeAircraft('f22'); return out;
});

{ const f = shapes.f22;
  near('F-22 length', f.length, 18.9, .15, ' m'); near('F-22 span', f.span, 13.56, .1, ' m'); near('F-22 leading edge sweep', f.le, 42, .7, '°');
  near('F-22 trailing edge sweep', f.te, -17, 1, '°'); near('F-22 wing area', f.area, 78.04, 1.6, ' m²'); near('F-22 span over the stabilators', f.tail, 8.84, .1, ' m'); near('F-22 cant of the fins', f.cant, 28, .7, '°'); }
for (const [id, r] of Object.entries(shapes)) {
  const N = id.toUpperCase(), S = r.surfaces, all = (list, f) => list.length > 0 && list.every(f), wrong = (list, f) => list.filter(s => !f(s)).map(s => `x ${s.x.toFixed(1)} y ${s.y.toFixed(1)}`).join('; ');
  const say = (name, list, f) => check(`${N} ${name}`, all(list, f), list.length ? wrong(list, f) || `${list.length} surfaces` : 'none');
  check(`${N} is as long and as wide as its row says`, Math.abs(r.length - r.said) < .15 && Math.abs(r.span / 2 - r.half) < .06 && Math.abs(r.nose) < .02, `${r.length.toFixed(2)} m by ${r.span.toFixed(2)} m; ${r.draws} meshes, ${r.tris} triangles, ${r.parts} parts`);
  check(`${N} skins face outward`, r.inside.length === 0, r.inside.join('; '));
  say('surfaces are still when the stick is', S, s => Math.abs(s.none[2]) < 1e-6 && Math.hypot(s.none[0], s.none[1]) < 1e-6);
  const trail = S.filter(s => !s.fin && !s.leads && !s.split), flips = trail.filter(s => Math.abs(s.pitch[2]) > .02), rolls = trail.filter(s => Math.abs(s.roll[2]) > .02);
  say('stick back: trailing edges up behind the balance point, down ahead of it', flips, s => s.x > r.length * .5 ? s.pitch[1] > .01 : s.pitch[1] < -.01);
  say('left stick: trailing edges up on the left, down on the right', rolls, s => s.side < 0 ? s.roll[1] > .01 : s.roll[1] < -.01);
  const fins = S.filter(s => s.fin), split = S.filter(s => s.split);
  if (fins.length) say('left rudder: trailing edges to the left', fins, s => s.yaw[0] < -.05);
  if (split.length) { say('left rudder: the split surfaces open on the left alone', split, s => s.side < 0 ? Math.abs(s.yaw[2]) > .3 : Math.abs(s.yaw[2]) < .01); const L = split.filter(s => s.side < 0); check(`${N} split surfaces open both up and down`, L.some(s => s.yaw[1] > .1) && L.some(s => s.yaw[1] < -.1)); }
  check(`${N} steers with something`, fins.length + split.length >= 2);
  say('pulling hard: leading edges down', S.filter(s => s.leads && !s.split && Math.abs(s.pull[2]) > .02), s => s.pull[1] < -.02);
  say('every surface answers to something and stops at its stop', S, s => Math.abs(s.all[2]) <= s.max + 1e-6 && Math.max(...['pitch', 'roll', 'yaw', 'pull', 'brake'].map(k => Math.abs(s[k][2]))) > .1);
  check(`${N} lamps on the wingtips`, Math.abs(r.tipOff) < .12, `${(r.tipOff * 100).toFixed(0)} cm outside`);
  check(`${N} plumes start inside the nozzles`, r.plumes.every(Boolean), `${r.plumes.length}`);
  check(`${N} every value in its meshes is a number`, r.broken.length === 0, r.broken.join(', '));
  check(`${N} pilot's eye is under the glass`, r.eye, `${(r.over * 100).toFixed(0)} cm below its top`);
  check(`${N} missiles leave from under the body`, r.railUnder > 0 && r.railUnder < 1, `${r.railUnder.toFixed(2)} m under it`);
}

// ── Shape ──────────────────────────────────────────────────────────────────────────────────
const shape = await p.evaluate(drawing => {
  const G = window.__g, A = window.__a, T = G.THREE, { renderer } = A, def = A.AIRCRAFT.f22, jet = A.hangar.f22, FRONT_DY = -.07, W = 1200, H = 1200, PX = 40;   // 40 pixels to a unit
  const at = { plan: { from: [0, 60, 0], up: [0, 0, -1], mid: [0, 0], put: (x, z) => [600 + x * PX, 600 + z * PX] },
    side: { from: [-60, 0, 0], up: [0, 1, 0], put: (z, y) => [600 + z * PX, 600 - y * PX] },
    front: { from: [0, 0, 60], up: [0, 1, 0], put: (x, y) => [600 + x * PX, 600 - (y + FRONT_DY) * PX] } };
  // A copy of the aircraft on its own, white on black, without its lights and flames.
  A.takeAircraft('f22'); A.poseSurfaces(0, 0, 0, 0, 0); for (const n of jet.userData.nozzles) { n.node.rotation.x = 0; for (const [f, s] of n.flaps) f.rotation.x = s * .24; }
  const stage = new T.Scene(), copy = jet.clone(true), u = 1 / (A.AIR_M * A.F22_M); copy.position.set(0, 0, def.cg / A.F22_M - 14); copy.quaternion.identity(); copy.scale.set(u / A.F22_X, u, u); copy.visible = true;
  const white = new T.MeshBasicMaterial({ color: 0xffffff, side: T.DoubleSide, fog: false }); white.toneMapped = false;
  const drop = []; copy.traverse(o => { if (o.isLight || o.userData.stub || (o.isMesh && (o.userData.fx || o.geometry === A.lamp))) drop.push(o); else if (o.isMesh) { o.material = white; o.visible = true; } });
  drop.forEach(o => o.removeFromParent()); stage.add(copy);
  const rt = new T.WebGLRenderTarget(W, H), half = 600 / PX, out = {}, sheet = document.createElement('canvas'); sheet.width = 1800; sheet.height = 1060;
  const s = sheet.getContext('2d'); s.fillStyle = '#fff'; s.fillRect(0, 0, 1800, 1060); let row = 0;
  for (const view of ['plan', 'side', 'front']) {
    const v = at[view], cam = new T.OrthographicCamera(-half, half, half, -half, 1, 200); cam.position.set(...v.from); cam.up.set(...v.up); cam.lookAt(0, 0, 0);
    // From behind is the front view with the same left and right as the drawing's outline, which is symmetrical.
    const was = renderer.getRenderTarget(); renderer.setRenderTarget(rt); renderer.setClearColor(0, 1); renderer.clear(); renderer.render(stage, cam);
    const px = new Uint8Array(W * H * 4); renderer.readRenderTargetPixels(rt, 0, 0, W, H, px); renderer.setRenderTarget(was);
    const model = new Uint8Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { model[y * W + x] = px[((H - 1 - y) * W + x) * 4] > 127 ? 1 : 0; }
    const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', { willReadFrequently: true });
    g.beginPath(); drawing[view].split(' ').forEach((q, i) => { const [a, b] = q.split(',').map(Number), t = v.put(a, b); i ? g.lineTo(...t) : g.moveTo(...t); }); g.closePath(); g.fill();
    const d = g.getImageData(0, 0, W, H).data, drawn = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) drawn[i] = d[i * 4 + 3] > 127 ? 1 : 0;
    // Distance to the nearest covered pixel (two-pass chamfer), for how far one's edge strays from the other's.
    const reach = m => { const f = new Float32Array(W * H).fill(1e6), R = Math.SQRT2; for (let i = 0; i < W * H; i++) if (m[i]) f[i] = 0;
      for (let y = 1; y < H; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; f[i] = Math.min(f[i], f[i - 1] + 1, f[i - W] + 1, f[i - W - 1] + R, f[i - W + 1] + R); }
      for (let y = H - 2; y >= 0; y--) for (let x = W - 2; x > 0; x--) { const i = y * W + x; f[i] = Math.min(f[i], f[i + 1] + 1, f[i + W] + 1, f[i + W + 1] + R, f[i + W - 1] + R); } return f; };
    const toDrawn = reach(drawn), toModel = reach(model); let both = 0, either = 0, stray = 0, where = null;
    for (let i = 0; i < W * H; i++) { if (model[i] && drawn[i]) both++; if (model[i] || drawn[i]) either++;
      const e = model[i] ? toDrawn[i] : drawn[i] ? toModel[i] : 0; if (e > stray && e < W) { stray = e; where = [(i % W - 600) / PX, ((i / W | 0) - 600) / PX, model[i] ? 'model' : 'drawing']; } }
    out[view] = { overlap: +(both / either).toFixed(3), stray: +(stray / PX).toFixed(2), where };
    // Drawing, model, both.
    const im = f => { const o = new ImageData(W, H); for (let i = 0; i < W * H; i++) { const q = f(i); o.data[i * 4] = q[0]; o.data[i * 4 + 1] = q[1]; o.data[i * 4 + 2] = q[2]; o.data[i * 4 + 3] = 255; } g.clearRect(0, 0, W, H); g.putImageData(o, 0, 0); return c; };
    const grey = [70, 76, 84], bg = [255, 255, 255], top = view === 'plan' ? 0 : 340, tall = view === 'plan' ? 1200 : 420;
    [i => drawn[i] ? grey : bg, i => model[i] ? grey : bg, i => model[i] && drawn[i] ? [205, 209, 214] : drawn[i] ? [214, 40, 40] : model[i] ? [30, 90, 220] : bg]
      .forEach((f, k) => { im(f); s.drawImage(c, 0, top, W, tall, k * 600, row, 600, tall / 2); });
    row += tall / 2 + (view === 'plan' ? 0 : 40);
  }
  s.fillStyle = '#222'; s.font = '20px sans-serif'; ['US Air Force drawing', 'model', 'red: drawing only, blue: model only'].forEach((t, k) => s.fillText(t, k * 600 + 14, 26));
  out.png = sheet.toDataURL('image/png'); return out;
}, DRAWING);
await png('drawing', shape.png);
for (const v of ['plan', 'side', 'front']) { const { overlap, stray, where } = shape[v], l = LIMITS[v];
  check(`F-22 against the drawing, ${v}`, overlap >= l.overlap && stray <= l.stray, `overlap ${overlap} (at least ${l.overlap}), furthest edge ${stray} units out (at most ${l.stray}), the ${where ? `${where[2]}'s at ${where[0].toFixed(1)}, ${where[1].toFixed(1)}` : ''}`); }
}

// In the game loop: what each row promises.
if (part('fly')) {
const flown = await p.evaluate(() => { const G = window.__g, A = window.__a, out = {}; G.snd.init = () => {};
  for (const [id, def] of Object.entries(A.AIRCRAFT)) {
    G.settings.aircraft = id; G.start(); const r = out[id] = { chosen: A.AIRCRAFT[id] === G.plane, rack: G.player.missileAmmo, flares: G.player.flares, def: { roll: def.roll, pitch: def.pitch, yaw: def.yaw, speed: def.speed, missiles: def.missiles, flares: def.flares, harm: def.harm } };
    const up = () => { G.jet.position.set(0, 6000, 0); G.jet.quaternion.identity(); for (const k in G.keys) G.keys[k] = false; G.player.hp = 100; };
    const hold = (key, n) => { up(); G.keys[key] = true; for (let i = 0; i < n; i++) { G.frame(1 / 60, false); if (i % 30 === 0) G.player.hp = 100; } };
    hold('ArrowLeft', 90); r.roll = Math.abs(G.player.rollRate); hold('ArrowDown', 90); r.pitch = Math.abs(G.player.pitchRate); hold('KeyA', 90); r.yaw = Math.abs(G.player.yawRate); hold('KeyW', 1500); r.speed = G.player.velocity.length();
    // One enemy round through the jet, for the share of its damage the type takes.
    up(); G.enemies.length = 0; for (const b of G.bullets) { b.userData.active = false; b.visible = false; } const b = G.bullets[0], hp = G.player.hp;
    Object.assign(b.userData, { active: true, isEnemy: true, life: 1 }); b.userData.vel.copy(G.player.velocity); b.position.copy(G.jet.position); G.frame(1 / 60, false); r.lost = hp - G.player.hp; }
  return out; });
for (const [id, r] of Object.entries(flown)) { const d = r.def, N = id.toUpperCase(), D = 180 / Math.PI;
  check(`${N} is what flies when it is chosen, with its own stores`, r.chosen && r.rack === d.missiles && r.flares === d.flares, `${r.rack} missiles, ${r.flares} flares`);
  check(`${N} reaches its rates`, ['roll', 'pitch', 'yaw'].every(k => Math.abs(r[k] / d[k] - 1) < .03), ['roll', 'pitch', 'yaw'].map(k => `${k} ${(r[k] * D).toFixed(0)}/${(d[k] * D).toFixed(0)}°/s`).join(', '));
  check(`${N} takes its share of a hit`, Math.abs(r.lost / flown.f22.lost - d.harm) < .01, `${r.lost.toFixed(2)} for the F-22's ${flown.f22.lost.toFixed(2)}`);
  check(`${N} reaches its speed`, Math.abs(r.speed / d.speed - 1) < .03, `${r.speed.toFixed(0)}/${d.speed} m/s`); }
}

// ── The surfaces in flight, from the chase camera ──────────────────────────────────────────
// Each key is held for .3 s, but the leading edges wait for the load to build.
const KEYS = { ArrowDown: ['nose up', .9], ArrowUp: ['nose down', .3], ArrowLeft: ['roll left', .3], ArrowRight: ['roll right', .3], KeyA: ['yaw left', .3], KeyD: ['yaw right', .3] };
const PIXELS = 100;                                      // the least that a surface must change in the chase view to be seen to move
if (part('surfaces')) for (const id of ONE ? [ONE] : ['f22', 'j36', 'f47']) {
  const moved = await p.evaluate(([id, keyList]) => {
    const G = window.__g, T = G.THREE, A = window.__a, gl = A.renderer.domElement, out = {};
    G.snd.init = () => {}; G.settings.cockpit = false; G.settings.aircraft = id; G.start(); document.getElementById('hud').style.display = 'none'; A.showCockpit(false); const S = G.jet.userData.surfaces, names = [...new Set(S.map(s => s.name))];
    const hold = () => { while (G.enemies.length) { G.enemies[0].mesh.removeFromParent(); G.enemies.shift(); } G.player.hp = 100; };
    // Straight and level at one place, the camera put back behind the jet and not left to catch up.
    const level = () => { A.behind(); for (const k in G.keys) G.keys[k] = false; G.jet.position.set(0, 1200, 0); G.jet.quaternion.setFromEuler(new T.Euler(0, 2.4, 0)); G.player.velocity.set(0, 0, -220).applyQuaternion(G.jet.quaternion);
      G.player.throttle = .55; G.player.pitchRate = G.player.rollRate = G.player.yawRate = 0; };
    const run = (s, fps) => { for (let i = 0; i < Math.round(s * fps); i++) { hold(); G.frame(1 / fps, false); } };
    const D = 180 / Math.PI, angles = n => S.filter(s => s.name === n).map(s => s.angle * D), worst = n => Math.max(...angles(n).map(Math.abs));
    const shot = () => { A.resetParticlePool(); A.resetContrails(); window.__el = 30; window.__seed(5); G.frame(0, true); const c = document.createElement('canvas'); c.width = gl.width; c.height = gl.height;
      const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(gl, 0, 0); return x.getImageData(0, 0, c.width, c.height).data; };
    const differ = (a, b) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) > 24) n++; return n; };
    const sheet = document.createElement('canvas'), W = 683, H = 460; sheet.width = W * 3; sheet.height = H * 3; const x = sheet.getContext('2d'); x.font = '18px sans-serif';
    const keep = (k, t) => { const px = k % 3 * W, py = (k / 3 | 0) * H; x.drawImage(gl, 683 - 260, 300 - 175, 520, 350, px, py, W, H); x.fillStyle = '#000'; x.fillText(t, px + 11, py + 23); x.fillStyle = '#fff'; x.fillText(t, px + 10, py + 22); };
    level(); run(3.5, 60); level(); run(1.5, 60); shot(); const a = shot(), b = shot(); out.noise = differ(a, b); keep(0, 'at rest'); out.still = Object.fromEntries(names.map(n => [n, worst(n)])); out.keys = {};
    keyList.forEach(([key, label, held], k) => { const r = out.keys[key] = { moves: [], angle: {}, angle30: {}, back: {}, pixels: {} };
      level(); run(1.5, 60); level(); G.keys[key] = true; run(held, 30); for (const n of names) r.angle30[n] = angles(n);
      level(); run(1.5, 60); level(); G.keys[key] = true; run(held, 60); for (const n of names) r.angle[n] = angles(n); r.nozzle = G.jet.userData.nozzles.map(n => -n.node.rotation.x * D);
      // Those the row says this key works, and what of them is seen.
      const by = /Up|Down/.test(key) ? ['pitch', 'pull'] : /Left|Right/.test(key) ? ['roll'] : ['yaw', 'split']; r.moves = names.filter(n => S.some(s => s.name === n && by.some(q => s[q] && (q !== 'pull' || key === 'ArrowDown')) && Math.abs(s.angle) * D > 4));
      const with_ = shot(); keep(k + 1, label);
      for (const n of r.moves) { const mine = S.filter(s => s.name === n), max = mine.map(s => s.max); for (const s of mine) s.max = 0; r.pixels[n] = differ(with_, shot()); mine.forEach((s, i) => { s.max = max[i]; }); }
      G.keys[key] = false; run(1.2, 60); for (const n of r.moves) if (n !== 'slat') r.back[n] = worst(n); });
    // Close up, all round, with every surface over: pulling, rolling left and yawing left.
    const near = document.createElement('canvas'); near.width = 1366 * 2; near.height = 625 * 4; const y = near.getContext('2d');
    level(); run(1.5, 60); level(); for (const k of ['ArrowDown', 'ArrowLeft', 'KeyA']) G.keys[k] = true; run(.3, 60);
    [[[9, 7, 24], [0, .5, 4], 34], [[-9, 7, 24], [0, .5, 4], 34], [[-13, 5, -24], [0, 0, -2], 34], [[3, -1, -25], [0, 0, 0], 34], [[0, 40, 1], [0, 0, 0], 40], [[-12, -16, -14], [0, 0, 0], 48], [[40, 1, 0], [0, 1, 0], 26], [[2.6, 5, 0], [0, 1.2, -7], 40]].forEach(([from, to, fov], k) => {
      window.__cam = c => { c.up.set(0, 1, k === 4 ? -1 : 0).normalize().applyQuaternion(G.jet.quaternion); c.position.copy(G.jet.localToWorld(new T.Vector3(...from))); c.lookAt(G.jet.localToWorld(new T.Vector3(...to))); c.up.set(0, 1, 0); c.fov = fov; };
      shot(); y.drawImage(gl, k % 2 * 1366, (k / 2 | 0) * 625); });
    window.__cam = null; out.sheet = sheet.toDataURL('image/png'); out.near = near.toDataURL('image/png'); return out;
  }, [id, Object.entries(KEYS).map(([k, [label, held]]) => [k, label, held])]);
  if (!flag('no-render')) { await png(`${id}-keys`, moved.sheet); await png(`${id}-near`, moved.near); }
  // Leading edges and flaperons droop a little with whatever load the jet is under.
  const limit = n => /slat|flaperon|elevon/.test(n) ? 5 : 1;
  const N = id.toUpperCase(), deg = l => l.map(v => v.toFixed(0) + '°').join(' ');
  check(`${N} the same frame drawn twice is the same`, moved.noise === 0, `${moved.noise} pixels differ`);
  check(`${N} flying level, every surface is at rest`, Object.entries(moved.still).every(([n, d]) => d < limit(n)), Object.entries(moved.still).map(([n, d]) => `${n} ${d.toFixed(1)}°`).join(', '));
  for (const [key, [label]] of Object.entries(KEYS)) { const r = moved.keys[key];
    check(`${N} ${label}: something answers`, r.moves.length > 0, r.moves.join(', '));
    for (const n of r.moves) {
      check(`${N} ${label}: ${n} the same at 30 fps`, r.angle[n].every((v, i) => Math.abs(v - r.angle30[n][i]) < (key === 'ArrowDown' ? 5 : 1)), deg(r.angle30[n]));
      if (n in r.back) check(`${N} ${label}: ${n} back at rest 1.2 s after the key is let go`, r.back[n] < limit(n), `${r.back[n].toFixed(2)}°`);
    }
    check(`${N} ${label}: seen from the chase camera`, Object.values(r.pixels).some(n => n >= PIXELS), Object.entries(r.pixels).map(([n, d]) => `${n} ${d} pixels at ${deg(r.angle[n])}`).join(', '));
    if (/^Arrow(Up|Down)$/.test(key)) check(`${N} ${label}: the nozzles tilt with it`, r.nozzle.every(v => v * (key === 'ArrowDown' ? 1 : -1) > 5), deg(r.nozzle));
  }
  // One surface may hide another for one key, but not for all. Leading edges face away from the camera.
  for (const n of Object.keys(moved.still)) { const best = Math.max(0, ...Object.values(moved.keys).map(r => r.pixels[n] || 0)); check(`${N} ${n} is seen to move with some key`, best >= (n === 'slat' ? 20 : PIXELS), `${best} pixels`); }
}

if (part('shape') && !flag('no-render')) {
  const shots = await p.evaluate(() => { const A = window.__a, G = window.__g, T = G.THREE, R = A.renderer, J = G.jet, out = {}, w = 720, h = 480;
    A.setTime('morning'); const S = new T.Scene(); S.background = new T.Color(0x9fb4c8); S.environment = A.scene.environment; const sun = new T.DirectionalLight(0xfff1dc, 3.4); sun.position.set(40, 70, -30);
    S.add(sun, new T.HemisphereLight(0xb8d0ea, 0x60666a, 1.1), J); J.position.set(0, 0, 0); J.quaternion.identity(); J.visible = true; R.setRenderTarget(null); R.toneMapping = T.ACESFilmicToneMapping; R.toneMappingExposure = .85; R.setSize(w, h, false);
    for (const id of Object.keys(A.AIRCRAFT)) { A.takeAircraft(id); for (const m of J.userData.plumes) m.visible = false;
      for (const [view, dir, up] of [['top', [0, 1, 0], [0, 0, -1]], ['side', [1, 0, 0], [0, 1, 0]], ['front', [0, 0, -1], [0, 1, 0]], ['stick', [.55, .5, 1], [0, 1, 0]]]) {
        A.poseSurfaces(...(view === 'stick' ? [1, 1, 1, 1, 0] : [0, 0, 0, 0, 0])); const s = 35, cam = new T.OrthographicCamera(-s * w / h, s * w / h, s, -s, 1, 400); cam.position.fromArray(dir).normalize().multiplyScalar(150); cam.up.fromArray(up); cam.lookAt(0, 0, 0); R.render(S, cam); out[`${id}-${view}`] = R.domElement.toDataURL('image/png'); } }
    return out; });
  for (const [k, url] of Object.entries(shots)) await png(k, url);
  console.log(`frames in ${OUT}airframe-*.png`);
}
for (const [e, n] of g.errors) check(`page: ${e.slice(0, 200)}`, false, `x${n}`);
await g.close(); console.log(bad ? `\n${bad} failed` : '\nall passed'); process.exit(bad ? 1 : 0);
