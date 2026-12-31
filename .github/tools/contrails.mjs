/**
 * Does a contrail give an enemy away before the aircraft itself can be made out?
 *
 *   node .github/tools/contrails.mjs [--page file.html] [--tag name] [--altitude 3000]
 *
 * Flies one enemy at 3,000 m on three courses (crossing, going away at an angle, closing at
 * an angle) and renders it from 1.5 to 15 km, level with the sky behind and from above with
 * the sea and islands behind. The aircraft and its trail are each rendered without the other,
 * and what each changes on the screen is counted. An aircraft or a trail counts as seen at
 * 12 pixels. Fails unless the trail is seen from further than the aircraft in every view.
 *
 * Then the way enemies really arrive, spawned pointing at the player: fails unless the trail
 * shows several times what the aircraft does two seconds later. And that a trail lasts longer
 * the higher it is laid and there is none below 900 m; that in a tail chase it does not hide the
 * target; that a burning enemy leaves none, a killed one's stays and tapers off where it blew
 * up, and a restart clears all;
 * and that with eight enemies and the player at the top of the range no trail still showing
 * is overwritten.
 *
 * Writes contrails-crossing-<tag>.png and contrails-angled-<tag>.png to .github/tools/out/.
 * Look at them after touching the contrails.
 */
import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { openGame, stepper, straightTargets, splice, arg, outDir } from './lib.mjs';

const TAG = arg('tag', 'contrails'), ALT = Number(arg('altitude', 3000)), OUT = await outDir(), SEEN = 12;
const RANGES = [1500, 3000, 6000, 10000, 15000];
const SEED = `window.__seed=s=>{let a=s;Math.random=()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}};window.__seed(7);\n`;
const transform = html => {
  html = straightTargets(stepper(html));
  html = splice(html, '<script type="module">', '<script type="module">\n' + SEED);
  html = splice(html, 'while (terrainQueue.length && performance.now() < deadline) {', 'while (terrainQueue.length) {');
  html = splice(html, 'function updateCamera(dt){', 'function updateCamera(dt){if(window.__cam){window.__cam(camera);camera.updateProjectionMatrix();return}');
  return splice(html, 'window.__g = {', `window.__x={spawnEnemy,killEnemy,resetContrails,renderer,resetParticlePool,contrailMesh,contrailLife,data:contrailData.array,stride:contrailData.stride,
    get now(){return contrailNow},get laid(){return contrailLaid},segments:CONTRAIL_SEGMENTS};window.__g = {`);
};

async function open() {
  const game = await openGame({ transform, viewport: { width: 1280, height: 720 } }), p = game.page;
  await p.waitForFunction(() => window.__g, null, { timeout: 90000 });
  await p.evaluate(() => {
    const G = window.__g, T = G.THREE, X = window.__x, gl = X.renderer.domElement;
    G.snd.init = () => {}; G.start(); document.getElementById('hud').style.display = 'none'; G.jet.visible = false;
    const t = window.__t = { gl, fwd: new T.Vector3(0, 0, -1),
      park() { G.jet.position.set(0, 900, 9000); G.player.velocity.set(0, 0, -200); G.player.throttle = .3; G.player.hp = 100; },
      clear() { while (G.enemies.length) { G.enemies[0].mesh.removeFromParent(); G.enemies.shift(); } X.resetParticlePool(); },
      /** An enemy on a straight line that reaches `end` after `seconds`, with no trail from before. */
      fly(end, course, seconds, speed = 200, dt = 1 / 60) {
        t.clear(); X.resetContrails(); X.spawnEnemy({}); const e = G.enemies[0], dir = new T.Vector3(...course).normalize();
        e.straight = dir.clone().multiplyScalar(speed); e.mesh.quaternion.setFromUnitVectors(t.fwd, dir);
        e.mesh.position.copy(end).addScaledVector(dir, -speed * seconds); e.contrail.born = -100; e.contrail.next = 0;
        for (let i = 0; i < seconds / dt; i++) { t.park(); G.frame(dt, false); while (G.enemies.length > 1) { G.enemies[1].mesh.removeFromParent(); G.enemies.splice(1, 1); } }
        return e; },
      shot(cam) { window.__cam = c => { c.position.copy(cam.at); c.up.set(0, 1, 0); c.lookAt(cam.to); c.fov = 76; };
        X.resetParticlePool(); t.park(); window.__el = 30; window.__seed(5); G.frame(0, true);
        const c = document.createElement('canvas'); c.width = gl.width; c.height = gl.height;
        const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(gl, 0, 0); return x.getImageData(0, 0, c.width, c.height).data; },
      delta(a, b, i) { return Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i+1] - b[i+1]), Math.abs(a[i+2] - b[i+2])); },
      count(a, b) { let n = 0; for (let i = 0; i < a.length; i += 4) if (t.delta(a, b, i) > 16) n++; return n; },
      /** Pixels the aircraft changes alone, and its trail alone, seen from `cam`. */
      marks(e, cam) { e.mesh.visible = false; X.contrailMesh.visible = false; const empty = t.shot(cam);
        e.mesh.visible = true; const body = t.count(t.shot(cam), empty);
        e.mesh.visible = false; X.contrailMesh.visible = true; const trail = t.count(t.shot(cam), empty);
        e.mesh.visible = true; return { body, trail }; } };
    window.__cam = c => { c.position.set(0, 1200, 0); };
    for (let i = 0; i < 300; i++) { t.park(); G.frame(1 / 60, false); }
    t.shot({ at: new T.Vector3(0, 1200, 0), to: new T.Vector3(0, 1200, -100) });
  });
  return game;
}

const COURSES = [['crossing', [1, 0, 0]], ['going away', [.6, 0, -1]], ['closing', [.6, 0, 1]]];
const atRange = (game, courses) => game.page.evaluate(([courses, ranges, alt]) => {
  const G = window.__g, T = G.THREE, t = window.__t, W = 640, H = 200, out = {}, c = document.createElement('canvas');
  c.width = W * 2; c.height = H * courses.length * 2; const x = c.getContext('2d'); x.font = '13px sans-serif'; let row = 0;
  for (const [name, course] of courses) { const end = new T.Vector3(0, alt, 0), e = t.fly(end, course, Math.min(window.__x.contrailLife(alt), 12));
    for (const [bg, el] of [['sky', 0], ['sea', 15]]) { const a = el * Math.PI / 180;
      out[`${name}, ${bg} behind`] = ranges.map((R, k) => { const cam = { at: new T.Vector3(0, alt + Math.sin(a) * R, Math.cos(a) * R), to: end }, m = t.marks(e, cam);
        if (k === 1 || k === 2) { t.shot(cam); x.drawImage(t.gl, 640 - W / 2, 360 - H / 2, W, H, (k - 1) * W, row * H, W, H);
          for (const [d, f] of [[1, '#000'], [0, '#fff']]) { x.fillStyle = f; x.fillText(`${name}, ${bg} behind, ${R} m: aircraft ${m.body} px, trail ${m.trail} px`, (k - 1) * W + 8 + d, row * H + 18 + d); } }
        return m; }); row++; } }
  return { out, png: c.toDataURL('image/png') };
}, [courses, RANGES, ALT]);

const arrivals = game => game.page.evaluate(() => {
  const G = window.__g, T = G.THREE, X = window.__x, t = window.__t, out = [];
  for (let seed = 1; seed <= 6; seed++) { t.clear(); window.__seed(seed * 101); const me = new T.Vector3(0, 3000, 0);
    const hold = () => { G.jet.position.copy(me); G.player.velocity.set(0, 0, 0); G.player.hp = 100; };
    hold(); window.__x.spawnEnemy({}); const e = G.enemies[0]; let d = e.mesh.position.distanceTo(me);
    e.straight = t.fwd.clone().applyQuaternion(e.mesh.quaternion).multiplyScalar(e.baseSpeed);
    for (let i = 0; i < 120; i++) { hold(); G.frame(1 / 60, false); while (G.enemies.length > 1) { G.enemies[1].mesh.removeFromParent(); G.enemies.splice(1, 1); } }
    out.push({ from: Math.round(d), ...t.marks(e, { at: me.clone(), to: e.mesh.position.clone() }) });
    X.resetContrails(); }
  return out;
});

const rules = game => game.page.evaluate(() => {
  const G = window.__g, T = G.THREE, X = window.__x, t = window.__t, out = {}, live = () => { let n = 0, bad = 0, long = 0; const d = X.data, s = X.stride;
    for (let i = 0; i < Math.min(X.laid, X.segments); i++) { const o = i * s; for (let k = 0; k < s; k++) if (!Number.isFinite(d[o + k])) bad++; if (X.now - d[o + 11] < Math.max(d[o + 7], d[o + 15])) { n++; long += Math.hypot(d[o + 8] - d[o], d[o + 9] - d[o + 1], d[o + 10] - d[o + 2]); } } return { n, bad, long }; };
  out.length = [600, 880, 2000, 2700, 3400, 5000, 6500, 9000].map(alt => { t.fly(new T.Vector3(0, alt, 0), [1, 0, 0], 26, 200, .05); return [alt, Math.round(live().long)]; });
  // Straight, from this many metres behind and 8 above it, beside it or wider; then in a turn of 0.5 rad/s, from where a pursuer on
  // the same circle would be, this many seconds behind.
  out.hidden = {}; for (const [name, D, right, up] of [['150 m, above', 150, 0, 8], ['450 m, above', 450, 0, 8], ['150 m, beside', 150, 8, 0], ['450 m, beside', 450, 8, 0], ['450 m, wide', 450, 25, 8], ['turning, 1 s', 1, 0, 8], ['turning, 2 s', 2, 0, 8]]) {
    const e = t.fly(new T.Vector3(0, 4500, 0), [0, 0, -1], 14, 200, 1 / 30), cam = { at: new T.Vector3(right, 4500 + up, D), to: e.mesh.position };
    if (D < 10) for (let i = 0; i < 360; i++) { if (i === 360 - D * 60) cam.at.copy(e.mesh.position); e.straight.applyAxisAngle(new T.Vector3(0, 1, 0), .5 / 60);
      e.mesh.quaternion.setFromUnitVectors(t.fwd, e.straight.clone().normalize()); t.park(); G.frame(1 / 60, false); while (G.enemies.length > 1) { G.enemies[1].mesh.removeFromParent(); G.enemies.splice(1, 1); } }
    const both = t.shot(cam); X.contrailMesh.visible = false; const bare = t.shot(cam); e.mesh.visible = false; const empty = t.shot(cam); X.contrailMesh.visible = true;
    let body = 0, lost = 0; for (let i = 0; i < bare.length; i += 4) if (t.delta(bare, empty, i) > 40) { body++; if (t.delta(both, bare, i) > 40) lost++; }
    out.hidden[name] = +(lost / body).toFixed(2); }
  { const e = t.fly(new T.Vector3(0, 5000, 0), [1, 0, 0], 4), before = live().n; e.hp = e.hpMax * .2; for (let i = 0; i < 30; i++) { t.park(); G.frame(1 / 60, false); } const a = X.laid;
    for (let i = 0; i < 120; i++) { t.park(); G.frame(1 / 60, false); } out.burning = X.laid - a; X.killEnemy(e, 100); const k = live().n; for (let i = 0; i < 30; i++) { t.park(); G.frame(1 / 60, false); } out.afterKill = [before, k, live().n]; }
  // Killed and left for 3 s, seen from the side: how much of the light it adds goes in the steepest 6 m along it.
  { const e = t.fly(new T.Vector3(0, 4500, 0), [1, 0, 0], 8), at = e.mesh.position.clone(), D = 400, cam = { at: at.clone().add(new T.Vector3(0, 0, D)), to: at }; X.killEnemy(e, 100);
    for (let i = 0; i < 180; i++) { t.park(); G.frame(1 / 60, false); while (G.enemies.length) { G.enemies[0].mesh.removeFromParent(); G.enemies.shift(); } }
    const a = t.shot(cam); X.contrailMesh.visible = false; const b = t.shot(cam); X.contrailMesh.visible = true; const W = t.gl.width, col = new Float64Array(W);
    for (let i = 0; i < a.length; i += 4) col[(i / 4) % W] += Math.max(0, a[i] - b[i] + a[i+1] - b[i+1] + a[i+2] - b[i+2]);
    const near = col.map((_, x) => { let s = 0; for (let k = -2; k <= 2; k++) s += col[x + k] || 0; return s; }), full = [...near.slice(W * .2, W * .4)].sort((p, q) => p - q)[W * .1 | 0], six = Math.round(6 * t.gl.height / (2 * D * Math.tan(38 * Math.PI / 180)));
    out.end = { light: Math.round(full), drop: +Math.max(...near.slice(0, -six).map((s, x) => (s - near[x + six]) / full)).toFixed(2) }; }
  { t.clear(); let early = 0; const born = new Float64Array(X.segments).fill(-1e9), life = new Float64Array(X.segments); let seen = X.laid;
    const spawn = () => { while (G.enemies.length < 8) { const n = G.enemies.length; X.spawnEnemy({}); if (G.enemies.length === n) break; const e = G.enemies[n]; e.straight = new T.Vector3(150, 0, 0); } };
    for (let i = 0; i < 60 * 40; i++) { G.jet.position.set(0, 7000, 0); G.player.velocity.set(0, 0, -200); G.player.hp = 100; spawn(); if (i === 60 * 30) for (const e of [...G.enemies]) { e.mesh.removeFromParent(); G.enemies.shift(); }   // a whole new wave at once
      G.frame(1 / 60, false);
      for (; seen < X.laid; seen++) { const o = seen % X.segments; if (X.now - born[o] < life[o] * .97) early++; const q = o * X.stride; born[o] = X.data[q + 11]; life[o] = Math.max(X.data[q + 7], X.data[q + 15]); } }
    const { n, bad } = live(); out.ring = { early, bad, live: n, segments: X.segments }; }
  G.restart(); G.frame(1 / 60, false); out.restart = live().n;
  return out;
});

const [one, two] = await Promise.all([open(), open()]);
const [[a, r], [b, arr]] = await Promise.all([
  (async () => [await atRange(one, COURSES.slice(0, 1)), await rules(one)])(), (async () => [await atRange(two, COURSES.slice(1)), await arrivals(two)])()]);
await Promise.all([[a, 'crossing'], [b, 'angled']].map(([q, n]) => writeFile(join(OUT, `contrails-${n}-${TAG}.png`), Buffer.from(q.png.split(',')[1], 'base64'))));
await Promise.all([one.close(), two.close()]);

const table = { ...a.out, ...b.out }, results = [], check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${detail !== undefined ? '  ' + JSON.stringify(detail) : ''}`); };
console.log(`An enemy at ${ALT} m on a 1280x720 screen: pixels changed by the aircraft / by its trail`);
console.log('                              ' + RANGES.map(q => `${q / 1000} km`.padStart(13)).join(''));
for (const [k, m] of Object.entries(table)) console.log('  ' + k.padEnd(28) + m.map(q => `${q.body} / ${q.trail}`.padStart(13)).join(''));
console.log('Arriving at 3,000 m, two seconds after it appears: ' + arr.map(q => `${q.from} m: ${q.body} / ${q.trail}`).join(', '));
console.log('Length of trail behind an enemy at 200 m/s: ' + r.length.map(([h, l]) => `${h} m: ${l} m`).join(', ') + '\n');
const reach = key => Object.fromEntries(Object.entries(table).map(([k, m]) => [k, Math.max(0, ...m.map((q, i) => q[key] >= SEEN ? RANGES[i] : 0))]));
const body = reach('body'), trail = reach('trail');
check(`the trail is seen from further than the aircraft in every view (${SEEN} px)`, Object.keys(table).every(k => trail[k] > body[k]), Object.keys(table).map(k => [body[k], trail[k]]));
check('at 3 km, the edge of the radar, the trail marks at least 5 times what the aircraft does', Object.values(table).every(m => m[1].trail >= 5 * m[1].body), Object.values(table).map(m => [m[1].body, m[1].trail]));
check('an arriving enemy\'s trail marks at least 3 times what the aircraft does', arr.every(q => q.trail >= 3 * q.body), arr.map(q => [q.body, q.trail]));
check('no trail below the floor, and a longer one the higher it is laid', r.length[0][1] === 0 && r.length[1][1] === 0 && r.length.slice(2, 7).every(([, l], i) => l > r.length[i + 1][1]), r.length.map(q => q[1]));
// At 450 m the aircraft is 65 pixels, so one pixel is 1.5% of it: a tenth was passed or failed by one.
check('in a tail chase the trail hides under an eighth of the aircraft', Math.max(...Object.values(r.hidden)) < .125, r.hidden);
check('a burning enemy leaves no trail', r.burning <= 1, r.burning);
check('a killed enemy\'s trail stays to fade', r.afterKill[1] > 0 && r.afterKill[2] > .7 * r.afterKill[1], r.afterKill);
check('and tapers off where it blew up: no 6 m of it lose a third of its light, as a square end does', r.end.light > 500 && r.end.drop < .34, r.end);
check('no trail still showing is overwritten, and every value is a number', r.ring.early === 0 && r.ring.bad === 0, r.ring);
check('a restart clears every trail', r.restart === 0, r.restart);
const errors = [...one.errors, ...two.errors], failed = results.filter(ok => !ok).length;
for (const [k, n] of errors) console.error(`  ${k} x${n}`);
if (failed || errors.length) { console.error(`\nFAIL: ${failed} of ${results.length} checks failed, ${errors.length} page errors`); process.exit(1); }
console.log(`\nall ${results.length} checks passed`);
