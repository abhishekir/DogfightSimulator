/**
 * Can you tell how badly an enemy is hurt, from its looks alone, at the range it matters?
 *
 *   node .github/tools/damage.mjs [--page file.html] [--tag name] [--range 1000]
 *                                 [--enemy fighter|interceptor|ace|bomber]
 *
 * Flies one enemy on a straight line at each damage stage (fresh, hit, crippled, dying) and
 * renders it 1 km from the camera: crossing, running away, closing and from dead astern,
 * against the sky and against the land and sea. The same frame without the enemy is taken
 * away from it, and what is left is the mark the enemy makes on the screen: how many pixels
 * it changes and by how much in all. Fails unless a dying enemy marks several times what a
 * fresh one does in every view, and more than a crippled one.
 *
 * Then a tail chase at 150, 250 and 450 m, where the smoke lies between the camera and the
 * target: fails if it hides much of the aircraft you are shooting at.
 *
 * Also checks that the stage changes as the hit points cross each threshold, that
 * the enemy's own object is the same one throughout (sounds, missiles and the HUD hold it),
 * that a fresh enemy trails nothing, and that the smoke does not fade while paused.
 *
 * Writes to .github/tools/out/: damage-range-<tag>.png (1 km), damage-chase-<tag>.png and
 * damage-near-<tag>.png (the four stages close up). Look at them after touching an enemy's
 * model, its smoke or the particle shader.
 */
import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { openGame, stepper, straightTargets, splice, arg, outDir } from './lib.mjs';

const KIND = arg('enemy', 'fighter'), TAG = arg('tag', KIND === 'fighter' ? 'damage' : KIND), RANGE = Number(arg('range', 1000)), OUT = await outDir();
const STAGES = ['fresh', 'hit', 'crippled', 'dying'], FRACTION = [1, .7, .45, .2];
const SEED = `window.__seed=s=>{let a=s;Math.random=()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}};window.__seed(7);\n`;
const transform = html => {
  html = straightTargets(stepper(html));
  html = splice(html, '<script type="module">', '<script type="module">\n' + SEED);
  // The camera goes where the test puts it, not behind the jet.
  html = splice(html, 'function updateCamera(dt){', 'function updateCamera(dt){if(window.__cam){window.__cam(camera);camera.updateProjectionMatrix();return}');
  return splice(html, 'window.__g = {', 'window.__x={smoke:smokeParticleBatch,resetParticlePool,spawnEnemy,renderer,syncParticleBatches,debrisPool,shed:typeof partPool==="object"?partPool:wreckPool,noWaves(){waveState="active";waveSpawned=waveTotal=1e9;waveKilled=0}};window.__g = {');
};

async function open() {
  const game = await openGame({ transform, viewport: { width: 1280, height: 720 } }), p = game.page;
  await p.waitForFunction(() => window.__g, null, { timeout: 90000 });
  await p.evaluate(kind => {
    const G = window.__g, T = G.THREE, X = window.__x;
    G.snd.init = () => {}; G.start(); X.noWaves(); document.getElementById('hud').style.display = 'none'; G.jet.visible = false;
    const gl = X.renderer.domElement;
    const T0 = window.__t = {
      fwd: new T.Vector3(0, 0, -1),
      // The player's jet is held out of the picture, far off and unhurt.
      park() { G.jet.position.set(0, 900, 6000); G.player.velocity.set(0, 0, -200); G.player.throttle = .3; G.player.hp = 100; },
      // One enemy, alone, that ends at (0, 1200, 0) after `frames` on this course.
      fly(fraction, course, frames, speed = 250) {
        while (G.enemies.length) { G.enemies[0].mesh.removeFromParent(); G.enemies.shift(); }
        X.resetParticlePool(); [...X.debrisPool, ...X.shed].forEach(d => { d.userData.active = d.visible = false; }); X.spawnEnemy({}, kind); const e = G.enemies[0], dir = new T.Vector3(...course).normalize();
        e.hp = e.hpMax * fraction;
        e.straight = dir.clone().multiplyScalar(speed); e.mesh.quaternion.setFromUnitVectors(T0.fwd, dir);
        e.mesh.position.set(0, 1200, 0).addScaledVector(dir, -speed * frames / 60);
        // Hurt by rounds from astern and above, to the right of its middle, so that is where the scars are.
        const n = Math.ceil((1 - fraction) * 16), back = dir.clone().multiplyScalar(-60), right = new T.Vector3(1, 0, 0).applyQuaternion(e.mesh.quaternion);
        if (e.hurt) for (let i = 0; i < n; i++) e.hurt.hit(e.mesh.position.clone().add(back).addScaledVector(right, 2 + i * 7 % 11).add(new T.Vector3(0, 24, 0)), dir.clone().multiplyScalar(60).setY(-24), e.hpMax * (1 - fraction) / n);
        for (let i = 0; i < frames; i++) { T0.park(); G.frame(1 / 60, false); }
        return e; },
      // The frame as it stands, at a fixed time of day, cloud drift and film grain.
      shot() { T0.park(); window.__el = 30; window.__seed(5); G.frame(0, true);
        const c = document.createElement('canvas'); c.width = gl.width; c.height = gl.height;
        const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(gl, 0, 0); return x.getImageData(0, 0, c.width, c.height).data; },
      delta(a, b, i) { return Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i+1] - b[i+1]), Math.abs(a[i+2] - b[i+2])); },
      sheet(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.font = '13px sans-serif'; return x; },
      label(x, s, px, py) { x.fillStyle = '#000'; x.fillText(s, px + 1, py + 1); x.fillStyle = '#fff'; x.fillText(s, px, py); },
      gl };
    // Settle: the wave banner, the first waves' enemies, and the terrain round the test.
    window.__cam = c => { c.position.set(0, 1200, 0); };
    for (let i = 0; i < 300; i++) { T0.park(); G.frame(1 / 60, false); } T0.shot();
  }, KIND);
  return game;
}

const COURSES = [['crossing', [1, 0, 0]], ['away', [.12, 0, -1]], ['closing', [.12, 0, 1]], ['dead astern', [0, 0, -1]]];
/** The 1 km views against one background: the camera looks up (sky) or down (land) at the enemy. */
const atRange = async (game, background, elevation) => game.page.evaluate(([bg, el, courses, stages, fractions, range]) => {
  const G = window.__g, t = window.__t, W = 400, H = 180, x = t.sheet(W * 4, H * courses.length), marks = {}, a = el * Math.PI / 180;
  window.__cam = q => { q.position.set(0, 1200 - Math.sin(a) * range, Math.cos(a) * range); q.up.set(0, 1, 0); q.lookAt(0, 1200, 0); q.fov = 76; };
  t.fly(1, [1, 0, 0], 1).mesh.visible = false; window.__x.resetParticlePool(); const empty = t.shot();
  courses.forEach(([name, course], c) => { marks[`${bg}, ${name}`] = stages.map((stage, s) => {
    t.fly(fractions[s], course, 220); const d = t.shot(); let px = 0, sum = 0;
    for (let i = 0; i < d.length; i += 4) { const v = t.delta(d, empty, i); if (v > 16) px++; if (v > 6) sum += v; }
    x.drawImage(t.gl, 640 - W / 2, 360 - H / 2, W, H, s * W, c * H, W, H); t.label(x, `${bg}, ${name}: ${stage}, ${px} px`, s * W + 6, c * H + 16);
    return { px, sum }; }); });
  return { marks, png: x.canvas.toDataURL('image/png') };
}, [background, elevation, COURSES, STAGES, FRACTION, RANGE]);

/** How much of the aircraft its own smoke hides, chased from dead astern; and the models close up. */
const chaseAndNear = async game => game.page.evaluate(([stages, fractions]) => {
  const G = window.__g, T = G.THREE, t = window.__t, x = t.sheet(1600, 1200), hidden = {};
  const place = (e, v, fov) => { window.__cam = c => { c.position.copy(e.mesh.position).add(v); c.up.set(0, 1, 0); c.lookAt(e.mesh.position); c.fov = fov; }; };
  [150, 250, 450].forEach((D, k) => { hidden[D] = stages.map((stage, s) => {
    const e = t.fly(fractions[s], [0, 0, -1], 220); place(e, new T.Vector3(0, 8, D), 76);
    const both = t.shot(); x.drawImage(t.gl, 640 - 178, 260, 356, 200, k * 533, s * 300, 533, 300); t.label(x, `${stage}, ${D} m`, k * 533 + 6, s * 300 + 16);
    window.__x.resetParticlePool(); const bare = t.shot(); e.mesh.visible = false; const empty = t.shot();
    let body = 0, lost = 0;
    for (let i = 0; i < bare.length; i += 4) if (t.delta(bare, empty, i) > 40) { body++; if (t.delta(both, bare, i) > 40) lost++; }
    return +(lost / body).toFixed(2); }); });
  const near = t.sheet(1280, 1440), views = [new T.Vector3(40, 22, 42), new T.Vector3(44, 10, -30)];
  stages.forEach((stage, s) => { const e = t.fly(fractions[s], [0, 0, -1], 220);
    views.forEach((v, k) => { place(e, v, 60); t.shot(); near.drawImage(t.gl, 0, 0, 1280, 720, k * 640, s * 360, 640, 360); }); t.label(near, stage, 6, s * 360 + 16); });
  return { hidden, chase: x.canvas.toDataURL('image/png'), near: near.canvas.toDataURL('image/png') };
}, [STAGES, FRACTION]);

/** The stage rules, one hit at a time. */
const rules = async game => game.page.evaluate(() => {
  const G = window.__g, t = window.__t, em = G.emitters.wound, count = () => em.requested, stage = () => e.hurt ? e.hurt.stage : 0, out = {};
  const e = t.fly(1, [0, 0, -1], 60), mesh = e.mesh, shape = () => { let n = 0; mesh.traverseVisible(o => { if (o.isMesh) n += o.geometry.attributes.position.count; }); return n; };
  const before = count(); for (let i = 0; i < 120; i++) { t.park(); G.frame(1 / 60, false); } out.freshPuffs = count() - before;
  out.steps = []; out.fresh = shape(); let last = 0;
  while (e.hp > 2.5) { e.hp -= 2.5; t.park(); G.frame(1 / 60, false);
    if (stage() !== last) { last = stage(); out.steps.push([+(e.hp / e.hpMax).toFixed(3), last, shape()]); } }
  out.sameObject = e.mesh === mesh && mesh.parent !== null;
  for (let i = 0; i < 60; i++) { t.park(); G.frame(1 / 60, false); }
  window.__cam = c => { c.position.set(400, 1200, 0); };
  const sum = () => { const b = window.__x.smoke; window.__x.syncParticleBatches(); let s = 0; for (let i = 0; i < b.mesh.count; i++) s += b.opacities.array[i]; return s; };
  const first = sum(); for (let i = 0; i < 200; i++) sum(); out.paused = [+first.toFixed(4), +sum().toFixed(4)];
  e.hp = 1e9; t.park(); G.frame(1 / 60, false); out.over = stage();
  return out;
});

const [sky, land] = await Promise.all([open(), open()]);
const [a, [b, c, r]] = await Promise.all([atRange(sky, 'sky', 10), (async () => [await atRange(land, 'land', -14), await chaseAndNear(land), await rules(land)])()]);
const save = (name, url) => writeFile(join(OUT, `damage-${name}-${TAG}.png`), Buffer.from(url.split(',')[1], 'base64'));
await Promise.all([save('range-sky', a.png), save('range-land', b.png), save('chase', c.chase), save('near', c.near)]);
await Promise.all([sky.close(), land.close()]);

const marks = { ...a.marks, ...b.marks };
console.log(`The mark on a 1280x720 screen at ${RANGE} m: pixels changed (and total change)`);
console.log('                      ' + STAGES.map(s => s.padStart(16)).join(''));
for (const [k, m] of Object.entries(marks)) console.log('  ' + k.padEnd(20) + m.map(q => `${q.px} (${(q.sum / 1000).toFixed(1)}k)`.padStart(16)).join(''));
console.log('Share of the aircraft its smoke and fire hide in a tail chase');
for (const [d, h] of Object.entries(c.hidden)) console.log('  ' + `${d} m`.padEnd(20) + h.map(q => `${Math.round(q * 100)}%`.padStart(16)).join(''));

const results = [], check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${detail !== undefined ? '  ' + JSON.stringify(detail) : ''}`); };
console.log('');
const least = (i, j, key) => +Math.min(...Object.values(marks).map(m => m[i][key] / m[j][key])).toFixed(2);
check('a dying enemy marks at least 3 times the pixels of a fresh one in every view', least(3, 0, 'px') >= 3, least(3, 0, 'px'));
check('and at least 1.3 times those of a crippled one', least(3, 2, 'px') >= 1.3, least(3, 2, 'px'));
check('a crippled enemy marks at least 1.5 times the pixels of a fresh one', least(2, 0, 'px') >= 1.5, least(2, 0, 'px'));
check('in a tail chase the smoke hides under a third of the aircraft', Math.max(...Object.values(c.hidden).flat()) < .34, c.hidden);
check('the stage changes at 75%, 50% and 25%, and parts of the model go at the last two', r.steps.length === 3 && r.steps.every(([f, stage], i) => stage === i + 1 && f <= [.75, .5, .25][i] && f > [.75, .5, .25][i] - .07)
  && r.steps[0][2] === r.fresh && new Set(r.steps.map(s => s[2])).size === 3, [r.fresh, r.steps]);
check('the enemy stays the same object through it', r.sameObject);
check('a fresh enemy trails nothing', r.freshPuffs === 0, r.freshPuffs);
check('smoke does not fade while paused', r.paused[0] > 0 && Math.abs(r.paused[0] - r.paused[1]) < 1e-3, r.paused);
check('hit points above the maximum read as fresh', r.over === 0, r.over);
const errors = [...sky.errors, ...land.errors], failed = results.filter(ok => !ok).length;
for (const [k, n] of errors) console.error(`  ${k} x${n}`);
if (failed || errors.length) { console.error(`\nFAIL: ${failed} of ${results.length} checks failed, ${errors.length} page errors`); process.exit(1); }
console.log(`\nall ${results.length} checks passed`);
