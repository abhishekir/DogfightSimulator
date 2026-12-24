/**
 * Does the player's jet have the F-22's shape, and do its control surfaces move?
 *
 *   node .github/tools/airframe.mjs [--page file.html] [--tag name]
 *
 * Shape: the model's silhouette from above, from the side and from the front, against outlines
 * traced from the US Air Force's three-view drawing of the F-22A (11 April 2006, public domain:
 * commons.wikimedia.org/wiki/File:Lockheed_Martin_F-22A_Raptor_3-view_line_drawing.jpg). The
 * outlines are below, in the model's units (27.8 for the aircraft's 62 ft 1 in), with the
 * undercarriage the drawing has down taken off. Fails unless model and drawing overlap (the area
 * both cover over the area either does) and unless neither's edge strays far from the other's.
 *
 * Control surfaces: flies the game with one key held at a time and checks that each surface
 * moves the way it should (the trailing edge of a stabilator up to raise the nose, and so on),
 * the same at 60 and 30 fps, and comes back to rest when the key is let go. Then renders that
 * frame from the chase camera twice, as it is and with only that surface put back to neutral, and
 * counts the pixels that differ: what the player can see of it moving.
 *
 * Also that the definition's points are on the model (wingtips, exhausts, the pilot's eye) and that
 * every number in its meshes is one.
 *
 * Writes to .github/tools/out/: airframe-shape-<tag>.png (drawing, model and the two laid over
 * each other: red is only the drawing, blue only the model), airframe-surfaces-<tag>.png (the
 * chase view at rest and with each key held) and airframe-views-<tag>.png (close up, all round).
 * Run it, and look at them, after touching the player's jet.
 */
import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { openGame, stepper, splice, arg, outDir } from './lib.mjs';

const TAG = arg('tag', 'airframe'), OUT = await outDir();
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
const transform = html => {
  html = stepper(html);
  html = splice(html, '<script type="module">', '<script type="module">\n' + SEED);
  html = splice(html, 'while (terrainQueue.length && performance.now() < deadline) {', 'while (terrainQueue.length) {');
  html = splice(html, 'function updateCamera(dt){', 'function updateCamera(dt){if(window.__cam){window.__cam(camera);camera.updateProjectionMatrix();return}');
  return splice(html, 'window.__g = {', 'window.__x={renderer,craft,resetParticlePool,resetContrails,view:setCockpitView};window.__g = {');
};

const failures = [], fail = m => { failures.push(m); console.log('FAIL  ' + m); }, pass = m => console.log('ok    ' + m);
const check = (ok, m) => ok ? pass(m) : fail(m);
const game = await openGame({ transform, viewport: { width: 1366, height: 625 } }), p = game.page;
await p.waitForFunction(() => window.__g, null, { timeout: 90000 });
const png = async (name, url) => { await writeFile(join(OUT, `airframe-${name}-${TAG}.png`), Buffer.from(url.split(',')[1], 'base64')); };

// ── Shape ──────────────────────────────────────────────────────────────────────────────────
const shape = await p.evaluate(drawing => {
  const G = window.__g, T = G.THREE, { renderer, craft } = window.__x, jet = G.jet, FRONT_DY = -.07, W = 1200, H = 1200, PX = 40;   // 40 pixels to a unit
  const at = { plan: { from: [0, 60, 0], up: [0, 0, -1], mid: [0, 0], put: (x, z) => [600 + x * PX, 600 + z * PX] },
    side: { from: [-60, 0, 0], up: [0, 1, 0], put: (z, y) => [600 + z * PX, 600 - y * PX] },
    front: { from: [0, 0, 60], up: [0, 1, 0], put: (x, y) => [600 + x * PX, 600 - (y + FRONT_DY) * PX] } };
  // A copy of the aircraft on its own, white on black, without its lights and flames.
  const stage = new T.Scene(), copy = jet.clone(true); copy.position.set(0, 0, 0); copy.quaternion.identity(); copy.scale.setScalar(1); copy.visible = true;
  const white = new T.MeshBasicMaterial({ color: 0xffffff, side: T.DoubleSide, fog: false }); white.toneMapped = false;
  const drop = []; copy.traverse(o => { if (o.isLight || o.userData.stub || (o.isMesh && (o.material.transparent || o.geometry.type === 'SphereGeometry'))) drop.push(o); else if (o.isMesh) { o.material = white; o.visible = true; } });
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
await png('shape', shape.png);
for (const v of ['plan', 'side', 'front']) { const { overlap, stray, where } = shape[v], l = LIMITS[v];
  check(overlap >= l.overlap && stray <= l.stray, `${v}: overlap ${overlap} (at least ${l.overlap}), furthest edge ${stray} units out (at most ${l.stray}), the ${where[2]}'s at ${where[0].toFixed(1)}, ${where[1].toFixed(1)}`); }

// ── The definition's points ────────────────────────────────────────────────────────────────
const points = await p.evaluate(() => {
  const T = window.__g.THREE, { craft } = window.__x, jet = window.__g.jet, u = jet.userData, box = (os, skip) => {
    const b = new T.Box3(), v = new T.Vector3(), inv = new T.Matrix4().copy(jet.matrixWorld).invert(), m = new T.Matrix4(); jet.updateMatrixWorld(true); inv.copy(jet.matrixWorld).invert();
    os.forEach(o => o.traverse(q => { if (!q.isMesh || (skip && skip(q))) return; m.multiplyMatrices(inv, q.matrixWorld); const a = q.geometry.attributes.position; for (let i = 0; i < a.count; i++) b.expandByPoint(v.fromBufferAttribute(a, i).applyMatrix4(m)); }));
    b.min.multiplyScalar(craft.scale); b.max.multiplyScalar(craft.scale); return b; };
  const all = box([jet], q => q.material.transparent), glass = box(u.canopy), out = {};
  out.tips = craft.tips.map(t => Math.abs(Math.abs(t.x) - all.max.x)); out.eye = glass.containsPoint(craft.eye);
  out.exhausts = craft.exhausts.map((e, i) => { const b = box([u.engines[i].nozzle]); return { inside: e.x > b.min.x && e.x < b.max.x && e.y > b.min.y && e.y < b.max.y, aft: e.z - b.max.z }; });
  // A single value that is not a number in a mesh blacks out the frame once bloom has spread it.
  out.broken = []; out.triangles = out.meshes = 0; jet.traverse(o => { if (!o.isMesh) return; out.meshes++; out.triangles += (o.geometry.index || o.geometry.attributes.position).count / 3;
    for (const [n, a] of Object.entries(o.geometry.attributes)) if (!a.array.every(Number.isFinite)) out.broken.push(`${o.geometry.type} ${n}`); });
  return out;
});
check(!points.broken.length, `every value in the model's ${points.meshes} meshes (${points.triangles} triangles) is a number${points.broken.length ? ': not ' + points.broken.join(', ') : ''}`);
check(points.tips.every(d => d < .6), `the wingtips' vapour leaves within ${Math.max(...points.tips).toFixed(2)} m of the wingtips`);
check(points.eye, `the pilot's eye is under the canopy glass`);
check(points.exhausts.every(e => e.inside && Math.abs(e.aft) < 1), `each exhaust leaves its own nozzle, at its end (${points.exhausts.map(e => e.aft.toFixed(2)).join(' and ')} m aft)`);

// ── Control surfaces ───────────────────────────────────────────────────────────────────────
// What each key should do, by surface, right then left: +1 is trailing edge up (leading edge
// down for `slat`), or trailing edge to the left for `rudder`.
// Each is held for .3 s, but the leading-edge flaps wait for the angle of attack to build.
const KEYS = { ArrowDown: ['nose up', { stab: [1, 1], slat: [1, 1] }, .9], ArrowUp: ['nose down', { stab: [-1, -1] }],
  ArrowLeft: ['roll left', { aileron: [-1, 1], flaperon: [-1, 1], stab: [-1, 1] }], ArrowRight: ['roll right', { aileron: [1, -1], flaperon: [1, -1], stab: [1, -1] }],
  KeyA: ['yaw left', { rudder: [1, 1] }], KeyD: ['yaw right', { rudder: [-1, -1] }] };
const PIXELS = 100;                                      // the least that a pair of moved surfaces may change in the chase view
const has = await p.evaluate(() => !!window.__g.jet.userData.surfaces);
if (!has) fail('the model has no control surfaces');
else {
  const moved = await p.evaluate(keyList => {
    const G = window.__g, T = G.THREE, X = window.__x, S = G.jet.userData.surfaces, gl = X.renderer.domElement, out = {};
    G.snd.init = () => {}; G.start(); document.getElementById('hud').style.display = 'none'; X.view(false);
    const hold = () => { while (G.enemies.length) { G.enemies[0].mesh.removeFromParent(); G.enemies.shift(); } G.player.hp = 100; };
    // Straight and level at one place, the camera put back behind the jet and not left to catch up.
    const level = () => { X.view(false); for (const k in G.keys) G.keys[k] = false; G.jet.position.set(0, 1200, 0); G.jet.quaternion.setFromEuler(new T.Euler(0, 2.4, 0)); G.player.velocity.set(0, 0, -220).applyQuaternion(G.jet.quaternion);
      G.player.throttle = .55; G.player.pitchRate = G.player.rollRate = G.player.yawRate = 0; };
    const run = (s, fps) => { for (let i = 0; i < Math.round(s * fps); i++) { hold(); G.frame(1 / fps, false); } };
    // Where the edge that swings is, in the jet's axes: the vertex furthest from the hinge.
    const rest = {}, edge = name => S[name].map((m, i) => { m.updateMatrix(); m.parent.updateMatrix(); const a = m.geometry.attributes.position, v = new T.Vector3(); let k = 0;
      for (let q = 0; q < a.count; q++) if (name === 'slat' ? a.getZ(q) < a.getZ(k) : a.getZ(q) > a.getZ(k)) k = q; return v.fromBufferAttribute(a, k).applyMatrix4(m.matrix).applyMatrix4(m.parent.matrix); });
    const swing = (name, now = edge(name)) => now.map((v, i) => name === 'rudder' ? rest[name][i].x - v.x : name === 'slat' ? rest[name][i].y - v.y : v.y - rest[name][i].y);
    const angle = name => S[name].map(m => 2 * Math.acos(Math.min(1, Math.abs(m.quaternion.w))) * 180 / Math.PI);
    for (const n in S) { S[n].forEach((m, i) => S[n].turn(i, 0)); rest[n] = edge(n); }
    const shot = () => { X.resetParticlePool(); X.resetContrails(); window.__el = 30; window.__seed(5); G.frame(0, true); const c = document.createElement('canvas'); c.width = gl.width; c.height = gl.height;
      const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(gl, 0, 0); return x.getImageData(0, 0, c.width, c.height).data; };
    const differ = (a, b) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) > 24) n++; return n; };
    const sheet = document.createElement('canvas'), W = 683, H = 460; sheet.width = W * 3; sheet.height = H * 3; const x = sheet.getContext('2d'); x.font = '18px sans-serif';
    const keep = (k, t) => { const px = k % 3 * W, py = (k / 3 | 0) * H; x.drawImage(gl, 683 - 260, 300 - 175, 520, 350, px, py, W, H); x.fillStyle = '#000'; x.fillText(t, px + 11, py + 23); x.fillStyle = '#fff'; x.fillText(t, px + 10, py + 22); };
    level(); run(3.5, 60); level(); run(1.5, 60); shot(); const a = shot(), b = shot(); out.noise = differ(a, b); keep(0, 'at rest');
    out.still = Object.fromEntries(Object.keys(S).map(n => [n, Math.max(...angle(n))])); out.keys = {};
    keyList.forEach(([key, label, names, held], k) => { const r = out.keys[key] = { swing: {}, angle: {}, angle30: {}, back: {}, pixels: {}, nozzle: 0 };
      level(); run(1.5, 60); level(); G.keys[key] = true; run(held, 30); for (const n of names) r.angle30[n] = angle(n);
      level(); run(1.5, 60); level(); G.keys[key] = true; run(held, 60);
      for (const n in S) { r.swing[n] = swing(n); r.angle[n] = angle(n); } r.nozzle = G.jet.userData.engines.map(e => -e.nozzle.rotation.x * 180 / Math.PI);
      const with_ = shot(); keep(k + 1, label);
      for (const n of names) r.pixels[n] = [0, 1].map(i => { const turn = S[n].turn; S[n].turn = (j, q) => turn(j, j === i ? 0 : q); const d = differ(with_, shot()); S[n].turn = turn; return d; });
      G.keys[key] = false; run(1.2, 60); for (const n of names) if (n !== 'slat') r.back[n] = Math.max(...angle(n)); });
    // Close up, all round, with every surface over: pulling, rolling left and yawing left.
    const near = document.createElement('canvas'); near.width = 1366 * 2; near.height = 625 * 4; const y = near.getContext('2d');
    level(); run(1.5, 60); level(); for (const k of ['ArrowDown', 'ArrowLeft', 'KeyA']) G.keys[k] = true; run(.3, 60);
    [[[9, 7, 24], [0, .5, 4], 34], [[-9, 7, 24], [0, .5, 4], 34], [[-13, 5, -24], [0, 0, -2], 34], [[3, -1, -25], [0, 0, 0], 34], [[0, 40, 1], [0, 0, 0], 40], [[-12, -16, -14], [0, 0, 0], 48], [[40, 1, 0], [0, 1, 0], 26], [[2.6, 5, 0], [0, 1.2, -7], 40]].forEach(([from, to, fov], k) => {
      window.__cam = c => { c.up.set(0, 1, k === 4 ? -1 : 0).normalize().applyQuaternion(G.jet.quaternion); c.position.copy(G.jet.localToWorld(new T.Vector3(...from))); c.lookAt(G.jet.localToWorld(new T.Vector3(...to))); c.up.set(0, 1, 0); c.fov = fov; };
      shot(); y.drawImage(gl, k % 2 * 1366, (k / 2 | 0) * 625); });
    window.__cam = null; out.sheet = sheet.toDataURL('image/png'); out.near = near.toDataURL('image/png'); return out;
  }, Object.entries(KEYS).map(([k, [label, want, held = .3]]) => [k, label, Object.keys(want), held]));
  await png('surfaces', moved.sheet); await png('views', moved.near);
  check(moved.noise === 0, `the same frame drawn twice is the same (${moved.noise} pixels differ)`);
  check(Object.entries(moved.still).every(([n, d]) => d < (n === 'slat' || n === 'flaperon' ? 12 : 1)), `flying level, every surface is at rest (${Object.entries(moved.still).map(([n, d]) => `${n} ${d.toFixed(1)}°`).join(', ')})`);
  for (const [key, [label, want]] of Object.entries(KEYS)) { const r = moved.keys[key];
    for (const [n, dir] of Object.entries(want)) {
      const right = r.swing[n].every((v, i) => v * dir[i] > .1);
      check(right, `${label}: ${n} swings the right way, right and left (${r.swing[n].map(v => (v * 1.8).toFixed(2)).join(' and ')} m at the edge, ${r.angle[n].map(v => v.toFixed(0)).join('° and ')}°)`);
      check(r.pixels[n][0] + r.pixels[n][1] >= PIXELS, `${label}: ${n} is seen to move from the chase camera (${r.pixels[n].join(' and ')} pixels, at least ${PIXELS} in all)`);
      check(r.angle[n].every((v, i) => Math.abs(v - r.angle30[n][i]) < (n === 'slat' ? 5 : 1)), `${label}: ${n} the same at 30 fps (${r.angle30[n].map(v => v.toFixed(0)).join('° and ')}°)`);
      if (n in r.back) check(r.back[n] < 1, `${label}: ${n} back at rest 1.2 s after the key is let go (${r.back[n].toFixed(2)}°)`);
    }
    if (/^Arrow(Up|Down)$/.test(key)) check(r.nozzle.every(v => v * (key === 'ArrowDown' ? 1 : -1) > 5), `${label}: both nozzles tilt with it (${r.nozzle.map(v => v.toFixed(0)).join('° and ')}°)`);
    if (/^Key/.test(key)) check(['aileron', 'stab'].every(n => Math.max(...r.angle[n]) < 1), `${label}: the ailerons and stabilators stay put`);
  }
}
for (const [e, n] of game.errors) fail(`page error (${n}×): ${e}`);
await game.close();
console.log(failures.length ? `\n${failures.length} failed` : '\nall passed');
process.exit(failures.length ? 1 : 0);
