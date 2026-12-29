/**
 * The views: the cockpit's glass, the target camera, and going between them.
 *
 *   node .github/tools/views.mjs [--no-render] [--page file]
 *
 * 1. The symbols on the cockpit's combining glass lie on what they stand for. The gun cross and
 *    the direction of flight, put on the glass by the game and carried back through the glass's
 *    own place in the world, land within a pixel and a half of where those points really are on
 *    screen, over thirty attitudes flown into with the stick, the head moving and shaking.
 * 2. The camera on the target, from outside: with the target at each of 26 bearings round the
 *    jet, both are in the picture once the camera has settled, and on the way there it is never
 *    within 35 m of the jet nor under the ground. The same low down, with the target above.
 * 3. From the cockpit it turns the pilot's head: the target is in the picture at every one of
 *    those bearings that a head can turn to.
 * 4. When the target dies the camera stays a moment, goes on to the next, and lets go when there
 *    is none. The cockpit is only ever drawn from inside, and the jet's own canopy from outside.
 *
 * Frames of each go to .github/tools/out/views-*.png: look at them.
 */
import { join } from 'node:path';
import { openGame, stepper, splice, flag, outDir } from './lib.mjs';

const g = await openGame({ transform: h => splice(stepper(h), 'window.__g = {', `window.__x = { glassPoint, glassDir, P: _glP, cross: _gunCrossAt, W: glassCv.width, H: glassCv.height, GLASS_W, GLASS_H, GLASS_TILT, GLASS_AT, JET_SCALE,
  spawnEnemy, toggleTargetCam, toggleCockpit, get targetCam(){return targetCam}, get camTarget(){return camTarget}, cockpit, set shake(v){screenShake=v}, hold(){waveState='hold';mission=null} };\nwindow.__g = {`), viewport: { width: 1280, height: 720 } }), p = g.page;
await p.waitForFunction(() => window.__g, null, { timeout: 90000 });
let bad = 0; const check = (name, ok, d) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${d === undefined ? '' : ': ' + JSON.stringify(d)}`); };
const OUT = await outDir();
const shot = async name => { if (flag('no-render')) return; await p.evaluate(() => window.__g.frame(1 / 60, true)); await p.screenshot({ path: join(OUT, `views-${name}.png`) }); };

await p.evaluate(() => { const G = window.__g, X = window.__x, T = G.THREE; G.snd.init = () => {}; G.start(); X.hold();
  window.__D = [];                                          // the 26 bearings: a cube's faces, edges and corners
  for (let x = -1; x < 2; x++) for (let y = -1; y < 2; y++) for (let z = -1; z < 2; z++) if (x || y || z) window.__D.push(new T.Vector3(x, y, z).normalize());
  window.__at = (y = 3000) => { G.jet.position.set(0, y, 0); G.jet.quaternion.identity(); G.player.velocity.set(0, 0, -250); G.player.pitchRate = G.player.yawRate = G.player.rollRate = 0; G.player.hp = 100; };
  // An enemy that keeps station at d from the jet, its own flying skipped.
  window.__foe = () => { for (const e of [...G.enemies]) { e.alive = false; e.mesh.parent.remove(e.mesh); } G.enemies.length = 0; const e = X.spawnEnemy({}); e.hp = 1e6; return e; };
  window.__keep = (e, d, r) => { e.mesh.position.copy(d).multiplyScalar(r).add(G.jet.position); e.velocity.copy(G.player.velocity); };
  window.__ndc = v => { G.camera.updateMatrixWorld(); const q = v.clone().project(G.camera); return q.z < 1 ? q : null; };
  for (let k = 0; k < 10; k++) G.frame(1 / 60, false); });

// 1.
const glass = await p.evaluate(() => { const G = window.__g, X = window.__x, T = G.THREE; let worst = 0, seen = 0; const keys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD'];
  G.settings.cockpit = true; window.__foe();
  // From a pixel of the glass to the world, through the glass's own transform.
  const back = () => { const q = new T.Vector3((X.P.x / X.W - .5) * X.GLASS_W, (.5 - X.P.y / X.H) * X.GLASS_H, 0).applyAxisAngle(new T.Vector3(1, 0, 0), X.GLASS_TILT).add(X.GLASS_AT).add(G.plane ? G.plane.seat : new T.Vector3());
    return q.multiplyScalar(X.JET_SCALE).applyQuaternion(G.jet.quaternion).add(G.jet.position); };
  for (let n = 0; n < 30; n++) { window.__at(); for (const k of keys) G.keys[k] = Math.random() < .4; X.shake = n % 3 ? 0 : 1;
    for (let k = 0; k < 40; k++) G.frame(1 / 60, false); G.frame(0, true);
    G.camera.updateMatrixWorld();
    const cross = X.cross.clone(), far = G.player.velocity.clone().normalize().multiplyScalar(2000).add(G.camera.position);
    for (const [put, w] of [[() => X.glassPoint(cross), cross], [() => X.glassDir(G.player.velocity), far]]) { if (!put()) continue;
      const a = window.__ndc(back()), b = window.__ndc(w); if (!a || !b) continue;
      seen++; worst = Math.max(worst, Math.hypot((a.x - b.x) * 640, (a.y - b.y) * 360)); } }
  for (const k of keys) G.keys[k] = false; X.shake = 0; return { worstPx: +worst.toFixed(2), seen }; });
check('the glass\'s symbols lie on what they stand for', glass.worstPx < 1.5 && glass.seen > 40, glass);
await shot('cockpit');

// 2 and 3.
const circle = (cockpit, y) => p.evaluate(([cockpit, y]) => { const G = window.__g, X = window.__x; G.settings.cockpit = cockpit; const r = { out: [], near: Infinity, clear: Infinity, n: 0 };
  const e = window.__foe(); window.__at(y); if (!X.targetCam) X.toggleTargetCam();
  for (const d of window.__D) { if (y < 1000 && d.y < .5) continue; if (cockpit && d.y < -.5) continue; r.n++;
    for (let k = 0; k < 110; k++) { window.__at(y); window.__keep(e, d, 700); G.frame(1 / 60, false); window.__at(y);
      if (!cockpit) { r.near = Math.min(r.near, G.camera.position.distanceTo(G.jet.position)); r.clear = Math.min(r.clear, G.camera.position.y - G.ground(G.camera.position.x, G.camera.position.z)); } }
    window.__keep(e, d, 700); const a = window.__ndc(e.mesh.position), b = cockpit ? { x: 0, y: 0 } : window.__ndc(G.jet.position);
    if (!a || Math.abs(a.x) > 1 || Math.abs(a.y) > 1 || !b || Math.abs(b.x) > 1 || Math.abs(b.y) > 1) r.out.push(d.toArray().map(v => +v.toFixed(1)).join(',') + ` target ${a ? a.x.toFixed(2) + ' ' + a.y.toFixed(2) : 'behind'}, jet ${b ? b.x.toFixed(2) + ' ' + b.y.toFixed(2) : 'behind'}, camera ${Math.round(G.camera.position.y - G.jet.position.y)} m above it`); }
  r.near = Math.round(r.near); r.clear = Math.round(r.clear); r.on = X.targetCam; return r; }, [cockpit, y]);
const high = await circle(false, 3000);
check('the target camera holds the target and the jet in the picture', high.on && !high.out.length && high.n === 26, { bearings: high.n, missed: high.out });
check('and never comes near the jet on its way round', high.near >= 35, `${high.near} m`);
await shot('target');
const ground = await p.evaluate(() => Math.max(0, window.__g.ground(0, 0)));
const mid = await circle(false, ground + 180);
check('180 m above a hillside, with the target above, it holds both and stays out of the ground', mid.on && mid.clear >= 3 && !mid.out.length && mid.n === 9, { clearance: mid.clear, missed: mid.out });
// At 25 m the hill stands higher than the jet all round, and the camera is lifted over it: then it
// is the target that must stay in the picture.
const low = await circle(false, ground + 25), lost = low.out.filter(o => !/target -?0\.\d\d -?0\.\d\d/.test(o));
check('25 m above it, it keeps the target, and stays out of the ground', low.on && low.clear >= 3 && !lost.length && low.n === 9, { clearance: low.clear, missed: lost });
const head = await circle(true, 3000);
check('in the cockpit the head turns to the target', head.on && !head.out.length && head.n === 17, { bearings: head.n, missed: head.out });
await shot('padlock');

// 4.
const next = await p.evaluate(() => { const G = window.__g, X = window.__x, r = {}; G.settings.cockpit = false; window.__at(); const a = window.__foe(), b = X.spawnEnemy({}); b.hp = 1e6;
  window.__keep(a, window.__D[0], 500); window.__keep(b, window.__D[20], 900); if (X.targetCam) X.toggleTargetCam(); X.toggleTargetCam(); G.frame(1 / 60, false); r.first = X.camTarget === a;
  a.alive = false; a.mesh.parent.remove(a.mesh); G.enemies.splice(G.enemies.indexOf(a), 1); let t = 0;
  while (X.camTarget !== b && t < 5) { window.__at(); G.frame(1 / 60, false); t += 1 / 60; } r.nextAfter = +t.toFixed(2);
  b.alive = false; b.mesh.parent.remove(b.mesh); G.enemies.length = 0; t = 0; while (X.targetCam && t < 5) { window.__at(); G.frame(1 / 60, false); t += 1 / 60; } r.offAfter = +t.toFixed(2);
  const canopy = G.jet.userData.canopy; r.outside = !X.cockpit.visible && canopy.every(m => m.visible); G.settings.cockpit = true; G.frame(1 / 60, false); r.inside = X.cockpit.visible && canopy.every(m => !m.visible); G.settings.cockpit = false; G.frame(1 / 60, false); return r; });
check('when the target dies it waits, goes on to the next, and lets go with none left', next.first && next.nextAfter > .5 && next.nextAfter < 2 && next.offAfter > .5 && next.offAfter < 2, next);
check('the cockpit is drawn from inside and the canopy from outside', next.outside && next.inside);
if (g.errors.size) { bad++; console.log('page errors', [...g.errors]); }
await g.close(); console.log(bad ? `\n${bad} failed` : '\nall passed'); process.exit(bad ? 1 : 0);
