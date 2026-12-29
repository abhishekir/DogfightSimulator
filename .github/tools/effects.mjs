/**
 * Effects check: what a player has to be able to read from the smoke, contrails, impacts and
 * explosions, measured rather than judged from one screenshot.
 *
 *   node .github/tools/effects.mjs [--page file.html]
 *
 *  - damage: an enemy crossing 1 km off is rendered with and without its smoke at full, 60%,
 *    30% and 8% health; the pixels its smoke changes must be none when it is untouched and
 *    grow with every step of damage;
 *  - contrails: an enemy above 3,000 m, 2.5 km off, must be far easier to see by its trail
 *    than by its airframe; one at 800 m leaves none; trails outlast the aircraft and then go;
 *  - impacts: rounds fired at land and at sea leave a mark where they cross the surface, of
 *    the right kind, and call for the right sound;
 *  - explosions: the same size a second later at 30 and at 60 fps (they were not: drag used to
 *    be per frame), carried along by what blew up, thrown up as water over the sea, and every
 *    particle, piece of wreckage and plate gone within 20 s.
 *
 * Each measurement renders one frame twice with the clock stopped, once with the thing being
 * measured hidden, and counts the pixels that differ, so nothing else on screen counts.
 * Writes the frames to .github/tools/out/effects-*.png. Exits 1 if any check fails.
 */
import { join } from 'node:path';
import { openGame, stepper, splice, straightTargets, outDir } from './lib.mjs';

const OUT = await outDir();
// Seeded, so a run repeats; terrain built at once, so it is all there from the first frame.
const SEED = `{let a=7;Math.random=()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}\n`;
const game = await openGame({ viewport: { width: 1280, height: 720 }, transform: html => {
  html = straightTargets(stepper(html));
  // Straight targets skip the AI, and the smoke is emitted at the end of it.
  html = splice(html, 'e.mesh.position.addScaledVector(e.straight,dt);continue}', 'e.mesh.position.addScaledVector(e.straight,dt);emitWound(e,e.mesh,e.straight,1-e.hp/e.hpMax,dt,WOUND_ENEMY);continue}');
  html = splice(html, '<script type="module">', '<script type="module">\n' + SEED);
  html = splice(html, 'while (terrainQueue.length && performance.now() < deadline) {', 'while (terrainQueue.length) {');
  return splice(html, 'window.__g = {', `window.__x = {
    // Segments of contrail not yet spent.
    trails() { let n = 0; const d = contrailData.array; for (let i = 0; i < Math.min(contrailLaid, CONTRAIL_SEGMENTS); i++) { const o = i * 18; if (contrailNow - d[o + 11] < Math.max(d[o + 7], d[o + 15])) n++; } return n; },
    spawnExplosion, emitters, spawnEnemy, killEnemy, spawnBullet, contrailMesh, debrisPool, wreckPool,
    camReset() { camInit = false } };\nwindow.__g = {`);
} });
const p = game.page;
await p.waitForFunction(() => window.__g, null, { timeout: 90000 });
await p.evaluate(() => { const G = window.__g, X = window.__x, T = G.THREE;
  G.snd.init = () => {}; G.start(); document.getElementById('hud').style.display = 'none';
  X.run = (n, dt = 1 / 60) => { for (let i = 0; i < n; i++) { G.player.hp = 100; G.frame(dt, false); } };
  X.clear = () => { for (const e of [...G.enemies]) e.mesh.removeFromParent(); G.enemies.length = 0; };
  X.place = (x, y, z, yaw, pitch = 0) => { G.jet.position.set(x, y, z); G.jet.quaternion.setFromEuler(new T.Euler(pitch, yaw, 0, 'YXZ'));
    G.player.velocity.set(0, 0, -150).applyQuaternion(G.jet.quaternion); X.clear(); X.camReset(); for (let i = 0; i < 20; i++) G.frame(0, false); };
  // An enemy at (right, up, ahead) of the jet, flying straight at `speed` on a heading `yaw` off the jet's.
  X.foe = (r, u, a, yaw, speed, health) => { X.spawnEnemy({}); const e = G.enemies[G.enemies.length - 1];
    e.mesh.position.set(r, u, -a).applyQuaternion(G.jet.quaternion).add(G.jet.position);
    e.mesh.quaternion.copy(G.jet.quaternion).multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), yaw));
    e.straight = new T.Vector3(0, 0, -speed).applyQuaternion(e.mesh.quaternion); e.velocity.copy(e.straight); e.hp = e.hpMax * health;
    e.contrail.born = -100; e.contrail.next = 0; return e; };   // its trail starts here, not where it was spawned
  X.run(60); });

const results = [];
const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${detail !== undefined ? '  ' + JSON.stringify(detail) : ''}`); };
const frame = () => p.evaluate(() => window.__g.frame(0, true)).then(() => p.screenshot());
/** Pixels that differ between two screenshots by more than 12 levels in any channel. */
const differ = (a, b) => p.evaluate(async ([a, b]) => { const px = async s => { const i = new Image(); i.src = 'data:image/png;base64,' + s; await i.decode();
    const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d'); x.drawImage(i, 0, 0); return x.getImageData(0, 0, c.width, c.height).data; };
  const A = await px(a), B = await px(b); let n = 0;
  for (let i = 0; i < A.length; i += 4) if (Math.max(Math.abs(A[i] - B[i]), Math.abs(A[i + 1] - B[i + 1]), Math.abs(A[i + 2] - B[i + 2])) > 12) n++; return n; }, [a.toString('base64'), b.toString('base64')]);
const save = async (name, buf) => (await import('node:fs/promises')).writeFile(join(OUT, `effects-${name}.png`), buf);

// ---- damage at 1 km ----
const smoke = {};
for (const health of [1, .6, .3, .08]) {
  // It starts further off, as the jet closes for the 2.5 s its smoke takes to form.
  await p.evaluate(h => { const X = window.__x; X.place(0, 800, 0, 2); X.run(90); X.place(0, 800, 0, 2); X.foe(-250, 60, 1250, -1.35, 220, h); X.run(150); }, health);
  const dist = await p.evaluate(() => Math.round(window.__g.enemies[0].mesh.position.distanceTo(window.__g.camera.position)));
  const all = await frame(); await save(`damage-${Math.round(health * 100)}`, all);
  await p.evaluate(() => { const X = window.__x; for (const q of window.__g.particles) if (q.emitter === X.emitters.wound) { q.alpha = q.opacity = 0; } });
  smoke[health] = { px: await differ(all, await frame()), dist };
}
check('an untouched enemy leaves no smoke', smoke[1].px === 0, smoke[1]);
check('its smoke grows with every step of damage, seen from about 1 km', smoke[.6].px > 20 && smoke[.3].px > 1.5 * smoke[.6].px && smoke[.08].px > 1.5 * smoke[.3].px, smoke);

// ---- contrails ----
await p.evaluate(() => { const X = window.__x; X.place(0, 3300, 0, 2); X.foe(-900, 250, 2600, -1.2, 260, 1); X.run(420); });
{ const all = await frame(); await save('contrail', all);
  await p.evaluate(() => { window.__g.enemies[0].mesh.visible = false; }); const noJet = await frame();
  await p.evaluate(() => { window.__g.enemies[0].mesh.visible = true; window.__x.contrailMesh.material.visible = false; }); const noTrail = await frame();
  await p.evaluate(() => { window.__x.contrailMesh.material.visible = true; });
  const d = await p.evaluate(() => Math.round(window.__g.enemies[0].mesh.position.distanceTo(window.__g.camera.position)));
  const px = { trail: await differ(all, noTrail), aircraft: await differ(all, noJet), dist: d };
  check('above 3,000 m an enemy shows by its contrail: over ten times the pixels of its airframe', px.trail > 200 && px.trail > 10 * px.aircraft, px); }
{ const r = await p.evaluate(() => { const X = window.__x, G = window.__g, live = X.trails, e = G.enemies[0], before = live();
    X.killEnemy(e, 100); X.run(30); const after = live(); G.jet.position.y = 800; X.run(20); const kept = live(); X.run(1430); const gone = live();
    X.place(0, 800, 0, 2); X.foe(-250, 60, 1000, -1.35, 220, 1); X.run(180); return { before, after, kept, gone, low: live() }; });
  check('a trail outlasts the aircraft that drew it, then fades away', r.after > r.before / 2 && r.kept > r.before / 2 && r.gone === 0, r);
  check('and at 800 m there is none', r.low === 0, r.low); }

// ---- impacts ----
{ const r = await p.evaluate(() => { const G = window.__g, X = window.__x, T = G.THREE, out = {};
    const find = ok => { for (let x = -6000; x < 6000; x += 100) for (let z = -6000; z < 6000; z += 100) if (ok(x, z)) return [x, z]; };
    const flat = (f) => (x, z) => [-300, 0, 300].every(a => [-300, 0, 300].every(b => f(G.ground(x + a, z + b))));
    const calls = [], roundHit = G.snd.roundHit; G.snd.roundHit = (kind, pos) => calls.push([pos.clone(), kind === 'water']);
    for (const [kind, at] of [['land', find(flat(h => h > 20 && h < 300))], ['sea', find(flat(h => h <= 0))]]) {
      const [x, z] = at, g = G.ground(x, z), E = X.emitters.strike; X.run(120); X.place(x, g + 400, z + 600, 0); calls.length = 0;   // the last kind's puffs gone first
      const asked = E.requested;
      const from = new T.Vector3(x, g + 200, z + 200), dir = new T.Vector3(0, -.7, -.7).normalize(); for (let i = 0; i < 10; i++) X.spawnBullet(from.clone().setX(x + i * 4), dir, 950, false, true);
      X.run(40);
      const puffs = G.particles.filter(q => q.emitter === E);
      out[kind] = { rounds: calls.length, water: calls.every(c => c[1]) ? 'all' : calls.some(c => c[1]) ? 'some' : 'none', worstMiss: +Math.max(...calls.map(([v]) => Math.abs(v.y - G.ground(v.x, v.z)))).toFixed(2),
        particles: E.requested - asked, palest: +Math.min(...puffs.map(q => q.color.b)).toFixed(2) }; }
    G.snd.roundHit = roundHit; return out; });
  check('every round that lands leaves a mark and a sound of its own kind', r.land.rounds === 10 && r.sea.rounds === 10 && r.land.particles === 20 && r.sea.particles === 20 && r.land.water === 'none' && r.sea.water === 'all', r);
  check('where it crossed the surface, to within 1.5 m', r.land.worstMiss < 1.5 && r.sea.worstMiss < 1.5, [r.land.worstMiss, r.sea.worstMiss]);
  check('spray is white and earth is not', r.sea.palest > .8 && r.land.palest < .5, [r.sea.palest, r.land.palest]); }

// ---- explosions ----
{ const r = await p.evaluate(() => { const G = window.__g, X = window.__x, T = G.THREE, E = X.emitters.explosion;
    const sizeAfter = (dt, carry) => { X.place(0, 2500, 0, 2); X.run(600, 1 / 30); let sum = 0, n = 0, drift = 0;
      const at = G.jet.position.clone().add(new T.Vector3(0, 400, 0)); for (let k = 0; k < 6; k++) { X.spawnExplosion(at, 28, E, carry); }
      X.run(Math.round(1 / dt), dt); const c = new T.Vector3(), smoke = G.particles.filter(q => q.emitter === E && q.type === 'smoke');
      for (const q of smoke) c.add(q.position); c.divideScalar(smoke.length); for (const q of smoke) { sum += q.position.distanceToSquared(c); n++; }
      return { spread: +Math.sqrt(sum / n).toFixed(1), drift: +c.distanceTo(at).toFixed(1) }; };
    const r = { at60: sizeAfter(1 / 60), at30: sizeAfter(1 / 30), moving: sizeAfter(1 / 60, new T.Vector3(250, 0, 0)) };
    // Over the sea, and what is left 20 s after a kill.
    let sea; for (let x = -6000; x < 6000 && !sea; x += 100) for (let z = -6000; z < 6000; z += 100) if (G.ground(x, z) <= 0 && G.ground(x + 200, z) <= 0) { sea = [x, z]; break; }
    X.place(sea[0], 300, sea[1] + 400, 0); X.run(300); const I = X.emitters.impact; X.spawnExplosion(new T.Vector3(sea[0], 0, sea[1]), 18, I);
    r.white = G.particles.filter(q => q.emitter === I && q.type === 'smoke' && q.color.b > .8).length;
    X.place(0, 1500, 0, 2); const e = X.foe(0, 0, 400, .5, 240, 1); X.killEnemy(e, 100);
    r.pieces = [...X.debrisPool, ...X.wreckPool].filter(d => d.userData.active).length; X.run(10);
    r.burning = G.particles.filter(q => q.heat > .2).length;
    for (let i = 0; i < 1200; i++) { X.clear(); G.player.hp = 100; G.jet.position.y = 1500; G.frame(1 / 60, false); }
    r.left = { pieces: [...X.debrisPool, ...X.wreckPool].filter(d => d.userData.active).length, particles: G.particles.filter(q => [E, X.emitters.debris].includes(q.emitter)).length };
    return r; });
  check('an explosion is the same size after 1 s at 30 and 60 fps (within 10%)', Math.abs(r.at30.spread / r.at60.spread - 1) < .1, [r.at60, r.at30]);
  check('and is carried along by what blew up', r.moving.drift > 60 && r.moving.drift < 200 && r.at60.drift < 30, r.moving);
  check('one on the sea throws up water', r.white >= 10, r.white);
  check('a kill leaves wreckage and fire', r.pieces >= 7 && r.burning >= 10, { pieces: r.pieces, burning: r.burning });
  check('and nothing is left of it 20 s later', r.left.pieces === 0 && r.left.particles === 0, r.left); }

const failed = results.filter(ok => !ok).length, errors = [...game.errors];
await game.close();
for (const [k, n] of errors) console.error(`  ${k} x${n}`);
console.log(`frames in ${OUT}`);
if (failed || errors.length) { console.error(`\nFAIL: ${failed} of ${results.length} checks failed, ${errors.length} page errors`); process.exit(1); }
console.log(`all ${results.length} checks passed`);
