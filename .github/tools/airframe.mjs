/**
 * The player's aircraft, measured from the triangles the game draws:
 *
 *  - The F-22 against its published figures (Lockheed's and the USAF's fact sheets; the wing from
 *    Virginia Tech's design notes; TODO.md, "Reference: the aircraft"): length, span, sweep of both
 *    edges of the wing, its area, the span over the stabilators, the cant of the fins.
 *  - Every moving surface of every type goes the right way: stick back lifts the trailing edges
 *    behind the balance point and drops those ahead of it; left stick lifts the left ones and drops
 *    the right; left rudder puts the fins' trailing edges to the left, or opens the split
 *    surfaces on the left alone; pulling hard droops the leading edges; each stays inside its stop,
 *    is still when the stick is, and answers to something.
 *  - Every part's skin faces outward: neighbouring triangles are wound the same way round, and the volume
 *    they enclose is positive.
 *  - The lamps are on the wingtips, the plumes in the nozzles, the missile rail outside the body.
 *  - In the game loop each type reaches the rates and the speed its row says, carries its own
 *    stores, and takes its own share of a hit.
 *
 *   node .github/tools/airframe.mjs [--no-render]
 *
 * Renders each type from above, the side, the front and behind to out/airframe-<type>-<view>.png,
 * with the stick hard over in the last. Look at them after touching a shape.
 */
import { join } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { openGame, stepper, splice, flag, OUT } from './lib.mjs';

const g = await openGame({ transform: h => splice(stepper(h), 'window.__g = {', `window.__a = { AIRCRAFT, hangar, takeAircraft, poseSurfaces, AIR_M, JET_SCALE, lamp: _lampGeo, renderer, scene, setTime,
  inward: [intakeDuctMat, nozzleLinerMat, nozzleGlowMat, darkMat] };
window.__g = {`), viewport: { width: 720, height: 480 } });
const p = g.page; await p.waitForFunction(() => window.__g, null, { timeout: 90000 });
let bad = 0;
const check = (name, ok, said = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${said ? ': ' + said : ''}`); };
const near = (name, got, want, tol, unit = '') => check(name, Math.abs(got - want) <= tol, `${got.toFixed(2)}${unit}, published ${want}${unit}`);

const shapes = await p.evaluate(() => {
  const A = window.__a, T = window.__g.THREE, out = {}, v = new T.Vector3();
  for (const [id, def] of Object.entries(A.AIRCRAFT)) {
    A.takeAircraft(id); A.poseSurfaces(0, 0, 0, 0, 0);
    const air = A.hangar[id], r = out[id] = { surfaces: [], parts: 0, inside: [], tris: 0, draws: 0 }; air.updateMatrixWorld(true);
    const back = air.matrixWorld.clone().invert(), at = new T.Matrix4(), tris = [];
    // Every triangle, in the airframe's own metres: x aft of the nose, y right, z up.
    const metres = m => { at.multiplyMatrices(back, m.matrixWorld); const q = m.geometry.attributes.position, a = []; for (let i = 0; i < q.count; i++) { v.fromBufferAttribute(q, i).applyMatrix4(at); a.push([v.z / A.AIR_M + def.cg, v.x / A.AIR_M, v.y / A.AIR_M]); } return a; };
    air.traverse(m => {
      if (!m.isMesh || m.userData.fx || m.geometry === A.lamp) return;
      const P = metres(m), ix = m.geometry.index.array; r.draws++; r.tris += ix.length / 3;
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
      const deg = Math.atan2, D = 180 / Math.PI, le = (first(6) - first(3)) / 3, te = (last(6) - last(4.6)) / 1.4; r.le = deg(le, 1) * D; r.te = deg(te, 1) * D;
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
  check(`${N} missiles leave from under the body`, r.railUnder > 0 && r.railUnder < 1, `${r.railUnder.toFixed(2)} m under it`);
}

// In the game loop: what each row promises.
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

if (!flag('no-render')) {
  await mkdir(OUT, { recursive: true });
  const shots = await p.evaluate(() => { const A = window.__a, G = window.__g, T = G.THREE, R = A.renderer, J = G.jet, out = {}, w = 720, h = 480;
    A.setTime('morning'); const S = new T.Scene(); S.background = new T.Color(0x9fb4c8); S.environment = A.scene.environment; const sun = new T.DirectionalLight(0xfff1dc, 3.4); sun.position.set(40, 70, -30);
    S.add(sun, new T.HemisphereLight(0xb8d0ea, 0x60666a, 1.1), J); J.position.set(0, 0, 0); J.quaternion.identity(); J.visible = true; R.setRenderTarget(null); R.toneMapping = T.ACESFilmicToneMapping; R.toneMappingExposure = .85; R.setSize(w, h, false);
    for (const id of Object.keys(A.AIRCRAFT)) { A.takeAircraft(id); for (const m of J.userData.plumes) m.visible = false;
      for (const [view, dir, up] of [['top', [0, 1, 0], [0, 0, -1]], ['side', [1, 0, 0], [0, 1, 0]], ['front', [0, 0, -1], [0, 1, 0]], ['stick', [.55, .5, 1], [0, 1, 0]]]) {
        A.poseSurfaces(...(view === 'stick' ? [1, 1, 1, 1, 0] : [0, 0, 0, 0, 0])); const s = 35, cam = new T.OrthographicCamera(-s * w / h, s * w / h, s, -s, 1, 400); cam.position.fromArray(dir).normalize().multiplyScalar(150); cam.up.fromArray(up); cam.lookAt(0, 0, 0); R.render(S, cam); out[`${id}-${view}`] = R.domElement.toDataURL('image/png'); } }
    return out; });
  for (const [k, url] of Object.entries(shots)) await writeFile(join(OUT, `airframe-${k}.png`), Buffer.from(url.split(',')[1], 'base64'));
  console.log(`frames in ${OUT}airframe-*.png`);
}
for (const [e, n] of g.errors) check(`page: ${e.slice(0, 200)}`, false, `x${n}`);
await g.close(); console.log(bad ? `\n${bad} failed` : '\nall passed'); process.exit(bad ? 1 : 0);
