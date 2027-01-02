/**
 * Shared harness for the local test tools in this directory: load a generated copy of
 * the game in headless Chromium, with hooks spliced into the source, and collect
 * everything that says it is broken.
 *
 * Same environment as .github/smoke-test.mjs:
 *   SMOKE_PLAYWRIGHT  a playwright install not resolvable from here (path to its index.mjs)
 *   SMOKE_VENDOR_DIR  a local three.js package directory, to serve the CDN imports from
 *                     disk instead of the network (for working offline)
 *
 * Every tool takes `--page <file>` to test another copy of the game instead of
 * index.html, which is how a before/after comparison is done: check out the old file
 * somewhere and point a run at it.
 *
 * Every tool also takes `--aircraft f22|j36|f47` to fly another of the player's types, and
 * `--view cockpit` to start in the cockpit view instead of behind the jet.
 */
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export const ROOT = new URL('../../', import.meta.url).pathname;
export const OUT = new URL('out/', import.meta.url).pathname;
const VENDOR = process.env.SMOKE_VENDOR_DIR || null;

/** `--name value` from argv, or the fallback. */
export function arg(name, fallback) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : fallback;
}
export const flag = name => process.argv.includes('--' + name);

/** Replace exactly one occurrence of `from`, or fail: a hook that silently stops matching
 *  after the game changes would make a tool test nothing. */
export function splice(html, from, to) {
  const n = html.split(from).length - 1;
  if (n !== 1) throw new Error(`hook point found ${n} times, expected 1: ${from.slice(0, 80)}`);
  return html.replace(from, to);
}

/** Expose the sound engine and three.js on window. */
export const exposeSound = html => splice(html, 'const snd = new SoundEngine();',
  'const snd = new SoundEngine(); window.__snd = snd; window.__THREE = THREE;');

/** Stop the render loop, for tools that only need the module's definitions. */
export const stopLoop = html => splice(html, 'function animate(){requestAnimationFrame(animate);', 'function animate(){return;');

/**
 * Turn animate() into a stepper, window.__g.frame(dt, render), that runs one frame of
 * simulation at a fixed dt and only renders when asked, and expose the game state the
 * soak bot reads. This is what lets the soak cover minutes of game time in seconds.
 */
export function stepper(html) {
  // Nothing here moves a real mouse, and headless Chromium runs this page about four times slower
  // while it holds the pointer (measured), so the game does not take it.
  html = html.replace('function lockMouse() {', 'function lockMouse() { return;');
  const a0 = html.indexOf('function animate(){requestAnimationFrame(animate);');
  const a1 = html.indexOf('animate();\n</script>');
  if (a0 < 0 || a1 < 0) throw new Error('animate() not found');
  let body = html.slice(a0, a1);
  body = splice(body, 'function animate(){requestAnimationFrame(animate);', 'function __frame(__dt,__render){');
  body = splice(body, 'if (paused) { updateWorldAnchors(clock.getElapsedTime()); drawHUD(); composer.render(); return; }',
                'if (paused) { if(__render){drawHUD();composer.render();} return; }');
  body = splice(body, 'const dt=Math.min(clock.getDelta(),.05);const elapsed=clock.getElapsedTime();',
                'const dt=__dt;const elapsed=(window.__el=(window.__el||0)+__dt);');
  body = splice(body, 'renderWaterReflection();\n  drawHUD();composer.render();}',
                'if(__render){renderWaterReflection();drawHUD();composer.render();}}');
  const api = `
window.__g = {
  frame: __frame, THREE,
  get player(){return player}, get jet(){return playerJet}, get enemies(){return enemies}, keys,
  get bullets(){return bulletPool}, get missiles(){return missilePool}, get particles(){return activeParticles}, get freeParticles(){return freeParticles},
  get emitters(){return emitters},
  get snd(){return snd}, get gameOver(){return gameOver}, get gameStarted(){return gameStarted}, get paused(){return paused},
  get wave(){return waveNumber}, get waveState(){return waveState}, get score(){return score}, get kills(){return kills},
  get lockProgress(){return lockProgress}, get lockTarget(){return lockTarget}, get deathCamTimer(){return deathCamTimer},
  get terrainQueue(){return terrainQueue.length}, get camera(){return camera},
  ground: getGroundHeight, togglePause,
  // A phone's tilt and touch, or null on a copy of the game from before them.
  get touch(){return typeof touch==='undefined'?null:touch}, get tilt(){return typeof tilt==='undefined'?null:tilt},
  // What leaning it asks for: degrees of slack and to full, the curve between, and the full turn and climb in radians a second.
  get lean(){return typeof easeTilt==='function'?{dead:TILT_DEAD*57.29578,full:TILT_FULL*57.29578,ease:easeTilt,turn:TOUCH_TURN*plane.pitch,climb:TOUCH_CLIMB*plane.pitch}:{dead:2,full:23,ease:a=>.45*a+.55*a*a*a,turn:.8727,climb:.6981}},
  // The missions (null on a copy of the game from before them): the one being flown, how to
  // launch one by its index, and picking a target as TAB does, pressed until it is this one.
  get mission(){return typeof mission==='undefined'?null:mission}, get endKind(){return typeof endKind==='undefined'?'dead':endKind},
  missions: typeof MISSIONS==='undefined'?null:MISSIONS, launch: typeof launch==='function'?launch:null, choose(e){chosenTarget=e},
  // What the HUD's sight is built from, for the person-like pilot. Looked up with typeof so
  // a copy of the game that has replaced one of them still loads.
  nearest: typeof findNearestEnemy === 'function' ? findNearestEnemy : null,
  inCrosshair: typeof isEnemyInCrosshair === 'function' ? isEnemyInCrosshair : null,
  sight: typeof gunSight === 'function' ? gunSight : null,
  // The missile warning: the range of the nearest enemy missile tracking the player, 0 for
  // none (and always 0 on a copy of the game from before the warning), and the flare pool.
  get missileThreat(){return typeof missileThreat === 'number' ? missileThreat : 0},
  get flarePool(){return typeof flarePool === 'object' ? flarePool : []},
  // How many enemy engines may be voiced at once (0 on a copy of the game without them).
  engineVoices: typeof ENEMY_ENGINE_VOICES === 'number' ? ENEMY_ENGINE_VOICES : 0,
  spawnMissile: typeof spawnMissile === 'function' ? spawnMissile : null,
  // How far out a missile locks, and how far onto this enemy (1,500 m on a copy of the game from
  // before that had a name).
  lockRange: typeof LOCK_RANGE === 'number' ? LOCK_RANGE : 1500,
  lockRangeOf(e){return typeof lockRange==='function'?lockRange(e):this.lockRange},
  start(){document.getElementById('blocker').style.display='none';gameStarted=true;if(typeof selected!=='undefined')selected=-1;startGame()},   // the endless waves, not a mission
  restart(){startGame()},
  MAX_BULLETS, MAX_PLAYER_HP, MAX_PARTICLES,
  // The player's aircraft: its row, the table (null on a copy of the game from before it), and a full rack.
  get plane(){return typeof plane==='object'?plane:null}, AIRCRAFT: typeof AIRCRAFT==='object'?AIRCRAFT:null,
  get fullRack(){return typeof plane==='object'?plane.missiles:MAX_MISSILE_AMMO},
  // The controls, the views and the settings (absent on a copy of the game from before them).
  ctl: typeof ctl === 'object' ? ctl : null, mouse: typeof mouse === 'object' ? mouse : null,
  settings: typeof settings === 'object' ? settings : null, pollPad: typeof pollPad === 'function' ? pollPad : null,
};
`;
  return html.slice(0, a0) + body + api + splice(html.slice(a1), 'animate();\n</script>', '</script>');
}

/**
 * Count what the soak's figures need and the game does not keep: every player round that
 * hits an enemy, and every kill with its score (100 for the gun, 200 for a missile). Calls
 * window.__stats.hit(enemy) and window.__stats.kill(enemy, score) when they are defined.
 */
export function gameStats(html) {
  html = splice(html, 'e.hp-=GUN_DAMAGE;e.wasHit=true;', 'e.hp-=GUN_DAMAGE;e.wasHit=true;window.__stats&&window.__stats.hit(e);');
  return splice(html, 'function killEnemy(e,sv){', 'function killEnemy(e,sv){window.__stats&&window.__stats.kill(e,sv);');
}

/**
 * Targets that fly a straight line: an enemy given `straight` (a velocity, a Vector3) is
 * moved along it each frame and skips its AI altogether, so it does not steer, evade, shoot
 * or get lifted off the terrain, and what the game records of its motion (the position it
 * tests rounds against, the velocity a gunsight leads by) is the straight line itself.
 * Moving it from outside the frame and undoing the AI afterwards is not the same: rounds
 * are tested against wherever the AI put it that frame.
 */
export const straightTargets = html => splice(html,
  "for(let i=enemies.length-1;i>=0;i--){const e=enemies[i];if(!e.alive)continue;e.prevPosition.copy(e.mesh.position);",
  "for(let i=enemies.length-1;i>=0;i--){const e=enemies[i];if(!e.alive)continue;e.prevPosition.copy(e.mesh.position);if(e.straight){e.mesh.position.addScaledVector(e.straight,dt);continue}");

/**
 * Load the game with `transform` applied to its source. Returns the browser, the page and
 * `errors`, a Map of everything the page reported as broken (uncaught exceptions, console
 * errors, WebGL errors, failed requests) with a count for each.
 * `context` is anything else for the browser's context, such as a phone's touch screen.
 */
export async function openGame({ transform = h => h, viewport = { width: 640, height: 360 }, scale = 1, args = [], context: more = {} } = {}) {
  const page = arg('page', join(ROOT, 'index.html'));
  let source = await readFile(page, 'utf8');
  const aircraft = arg('aircraft', '');
  if (aircraft) source = splice(source, "aircraft: 'f22' };", `aircraft: '${aircraft}' };`);
  if (arg('view', '') === 'cockpit') source = splice(source, 'cockpit: false, time:', 'cockpit: true, time:');
  const html = transform(source);
  const { chromium } = await import(process.env.SMOKE_PLAYWRIGHT || 'playwright');
  const server = createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/html' }); r.end(html); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist', '--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required', ...args] });
  const context = await browser.newContext({ viewport, deviceScaleFactor: scale, ...more });
  if (VENDOR) {
    if (!existsSync(VENDOR)) throw new Error(`SMOKE_VENDOR_DIR does not exist: ${VENDOR}`);
    await context.route('https://cdn.jsdelivr.net/npm/three@*/**', route => {
      const rel = new URL(route.request().url()).pathname.replace(/^\/npm\/three@[^/]+\//, '');
      route.fulfill({ path: join(VENDOR, rel), headers: { 'Content-Type': 'application/javascript' } });
    });
  }
  const p = await context.newPage();
  const errors = new Map(), note = k => errors.set(k, (errors.get(k) || 0) + 1);
  p.on('pageerror', e => note('uncaught: ' + e.message));
  p.on('console', m => { const t = m.text();
    if (m.type() === 'error') note('console.error: ' + t);
    else if (/GL_INVALID_\w+|WebGL: INVALID_\w+|GL_OUT_OF_MEMORY|CONTEXT_LOST/.test(t)) note('webgl: ' + t); });
  p.on('requestfailed', r => note(`request failed: ${r.url()} (${r.failure()?.errorText})`));
  await p.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'load', timeout: 90000 });
  return { browser, page: p, errors, async close() { await browser.close(); server.close(); } };
}

export async function outDir() { await mkdir(OUT, { recursive: true }); return OUT; }
