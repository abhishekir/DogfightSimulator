/**
 * Enemy direction indicators round the gun sight: places enemies at set geometries, draws
 * the HUD, checks what drawEnemyIndicators drew, and renders each case at three window
 * sizes for a person to look at.
 *
 *   node .github/tools/indicators.mjs [--page file.html] [--no-render] [--sizes 800x600,1366x625,1280x720]
 *
 * Nothing is simulated while the cases are drawn: enemies are put at offsets in the jet's
 * frame (ahead, right, up, in metres), the camera is snapped onto the jet, and drawHUD and
 * the composer are called directly, so every frame shows exactly the geometry asked for.
 * The game's own arrays (`_ind`: angle, range, radius, hollow, colour and placement state per
 * arc, and the ring's radius and centre) are read back after each draw. What the layout
 * checks test is what was drawn, recorded from the HUD's context during the draw: each
 * arc's dark band (the widest stroke: centre, radius, angles, width), the warnings' text
 * boxes (fillRect at their sizes) and the wave banner's text (fillText, measured with
 * measureText as drawn), so they do not depend on the game's own sums for any of these.
 *
 * Checks, at every window size:
 *  - every live enemy has an arc, except one in the sight (on screen inside the ring, or
 *    the one under the target box), and none is drawn twice;
 *  - each arc's bearing: an enemy on screen is pointed at its own screen point, as
 *    three.js projects it (a different path from the HUD's own maths); one beside, above,
 *    below or behind the jet within 35 degrees of the direction it is in, in the jet's
 *    frame (the camera looks about 6 degrees down, so one behind the jet points lower), and
 *    one behind the camera exactly along its direction in the camera's frame;
 *  - continuity: an enemy passing from just in front of the camera to just behind it, out
 *    to the side, keeps its arc's direction (a pointer that projected a point behind the
 *    camera as if it were in front would flip to the other side here);
 *  - colour by range (red under 1,000 m, yellow under LOCK_RANGE, grey beyond), arcs
 *    longer for nearer enemies, hollow exactly for enemies behind the jet;
 *  - the ring clears the gun ring and its ticks, at every range the sight can show, and every
 *    arc's band stays outside the ticks;
 *  - no arc's band, round caps included, touches a warning's text box or the wave banner's
 *    text, and no two arcs' bands touch, unless the game reports it found no room (`over`:
 *    1 on another arc, 2 on a box), and how many did is printed. Cases with both warnings up,
 *    INCOMING alone with an enemy low behind, the banner with an enemy above, eight enemies
 *    five of them within a few degrees, and six on one bearing; then a sweep: one enemy
 *    behind the camera at every 10 degrees from 100 to 260 at 300, 900 and 2,000 m, with no
 *    target ahead or one at 150, 400 or 1,000 m (which sets the gun ring's size), under each
 *    combination of the warnings, at every window size;
 *  - no allocation: a sampling heap profile over 20,000 calls of drawEnemyIndicators, once
 *    it is optimised, finds nothing allocated in it (and, as a check of the instrument, does
 *    find gunSight's; --self-test-leak plants one, and must fail).
 *
 * Renders go to .github/tools/out/indicators-<case>-<w>x<h>.png. Exits 1 on a failed
 * check or a page error.
 */
import { join } from 'node:path';
import { openGame, stepper, splice, arg, flag, outDir } from './lib.mjs';

const SIZES = arg('sizes', '800x600,1366x625,1280x720').split(',').map(s => s.split('x').map(Number));
const RENDER = !flag('no-render');
const OUT = await outDir();

const transform = html => {
  html = stepper(html);
  html = splice(html, 'while (terrainQueue.length && performance.now() < deadline) {', 'while (terrainQueue.length) {');
  // For the allocation check: a copy of drawEnemyIndicators that stops before it draws, and
  // optionally a known leak planted in both, to show the check catches one.
  const END = '\n  hud.restore();\n}\n', f0 = html.indexOf('function drawEnemyIndicators('), f1 = html.indexOf(END, f0) + END.length;
  if (f0 < 0 || f1 < END.length) throw new Error('drawEnemyIndicators not found');
  let fn = html.slice(f0, f1);
  if (flag('self-test-leak')) fn = splice(fn, '  I.n=n;I.R=R;I.gx=gx;I.gy=gy;', '  I.n=n;I.R=R;I.gx=gx;I.gy=gy;window.__leak=new THREE.Vector3(n,R,gx);');
  const noDraw = splice(fn.replace('function drawEnemyIndicators(', 'function __indNoDraw('), "  hud.save();hud.lineCap='round';hud.shadowBlur=0;\n", '  return;\n');
  html = html.slice(0, f0) + fn + noDraw + html.slice(f1);
  return splice(html, 'window.__g = {', `window.__x = {
  ind: _ind, keep: typeof _indKeep!=='undefined'?_indKeep:null, IND_GUN_RANGE, LOCK_RANGE, IND_RADIUS, IND_GAP,
  spawn(){ spawnEnemy({}); return enemies[enemies.length-1]; },
  clear(){ for(const e of enemies){ e.alive=false; scene.remove(e.mesh); } enemies.length=0; lockTarget=null; },
  snapCam(){ camInit=false; updateCamera(1/60); camera.updateMatrixWorld(); },
  // Threats from world directions, for the warning arrows' check: an enemy round 100 m out
  // (INCOMING) and a missile 1,400 m out, along incDir and mslDir from the jet.
  threatWorld(incDir, mslDir){ incomingThreat=!!incDir; if(incDir) threatPos.set(...incDir).normalize().multiplyScalar(100).add(playerJet.position);
    missileThreat=mslDir?1400:0; if(mslDir) missileThreatDir.set(...mslDir).normalize(); },
  threat(inc, msl){ incomingThreat=!!inc; threatPos.set(.3,-.2,-1).normalize().applyQuaternion(playerJet.quaternion).multiplyScalar(100).add(playerJet.position);
    missileThreat=msl||0; missileThreatDir.set(-.6,-.3,.7).normalize().applyQuaternion(playerJet.quaternion); },
  // The wave banner, as startWave and the wave's end put it up (state 'active' or 'cleared').
  banner(text, state){ waveDisplayText=text||''; waveDisplayTimer=text?3:0; if(state) waveState=state; },
  draw(render){ drawHUD(); if(render) composer.render(); },
  sight: gunSight, nearest: findNearestEnemy,
  // For the allocation check, with two keep-out boxes set below the cross so that the
  // placement's box test runs too.
  keepBoxes(){ if(typeof _indKeep==='undefined') return; const K=_indKeep, cx=innerWidth/2, cy=innerHeight/2;
    K.set([cx-65,cy+58,cx+65,cy+86, cx-90,cy+94,cx+90,cy+138]); },
  drawInd(){ drawEnemyIndicators(gunSight(), findNearestEnemy(), 2); },
  noDraw(){ __indNoDraw(gunSight(), findNearestEnemy(), 2); },
  // The sight's inRange for a target sat still at d metres straight ahead.
  reachAt(d){ const e=enemies[0], p=e.mesh.position.clone(), v=e.velocity.clone();
    e.mesh.position.set(0,0,-d).applyQuaternion(playerJet.quaternion).add(playerJet.position); e.velocity.set(0,0,0);
    const r=gunSolution(e).reach; e.mesh.position.copy(p); e.velocity.copy(v); return r; },
};
window.__g = {`);
};

const [W0, H0] = SIZES[0];
const game = await openGame({ transform: h => transform(h), viewport: { width: W0, height: H0 } });
const p = game.page;
await p.waitForFunction(() => window.__g && window.__x, null, { timeout: 90000 });
await p.evaluate(() => { window.__g.snd.init = () => {}; window.__g.start(); });
await p.evaluate(() => { window.__g.jet.position.y += 900; });
for (let i = 0; i < 40; i++) await p.evaluate(() => window.__g.frame(0, false));
await p.evaluate(() => { for (let i = 0; i < 60; i++) window.__g.frame(1 / 60, false); });

// Cases: [ahead, right, up] in the jet's frame, or `cam: [bearing, metres]`, a point behind
// the camera at that bearing on screen (degrees clockwise from up). `onScreen` marks enemies
// the case expects to be in the sight and so to have no arc; `dir` is the screen direction
// (degrees clockwise from up, in the jet's frame) an off-screen enemy's arc must point within
// 35 degrees of. `warn`: which warnings are up ('i' INCOMING, 'm' MISSILE); `banner`: the
// wave banner's text and the wave's state.
const CASES = {
  ahead:  { list: [{ at: [1400, 520, 260] }, { at: [900, -380, -60] }, { at: [700, 0, 25], inSight: true }] },
  beside: { list: [{ at: [30, 800, 0], dir: 90 }, { at: [30, -2500, 0], dir: -90 }, { at: [30, 0, 1200], dir: 0 }, { at: [30, 0, -900], dir: 180 }] },
  behind: { list: [{ at: [-1500, 300, 0], dir: 90 }, { at: [-2000, -600, 100], dir: -90 }, { at: [-1200, 0, 0], dir: 180 }, { at: [-1000, 0, 500], dir: 0 }] },
  range:  { list: [{ at: [30, 300, 0], dir: 90 }, { at: [30, 0, 1300], dir: 0 }, { at: [30, -2600, 0], dir: -90 }, { at: [30, 0, -4000], dir: 180 }] },
  eight:  { list: [{ at: [0, -400, 0] }, { at: [-60, -900, 20] }, { at: [40, -1400, 60] }, { at: [-30, -2100, -40] }, { at: [0, -2800, 120] },
           { at: [-1500, 600, 200] }, { at: [200, 1100, -300] }, { at: [0, 0, 1800] }] },
  // Six enemies on one bearing, below and to the left, with both warnings up.
  pile:   { warn: 'im', list: [300, 500, 800, 1200, 1700, 2400].map((d, k) => ({ cam: [215 + k * .7, d] })) },
  warnings: { warn: 'im', list: [{ at: [-1500, 0, 0], dir: 180 }, { at: [0, 0, -600], dir: 180 }, { at: [0, 700, -200] }, { at: [-200, -1100, 300] }] },
  // Two arcs a reviewer found merged once the earlier layout pulled them in off the boxes.
  warnpair: { warn: 'im', list: [{ at: [-200, 100, -420] }, { at: [-210, -100, -420] }] },
  // INCOMING alone, an enemy low behind at 140 degrees: the box's corner.
  warnoblique: { warn: 'i', list: [{ cam: [140, 300] }, { cam: [128, 900] }] },
  banner: { banner: ['WAVE 3', 'active'], list: [{ at: [30, 0, 1200], dir: 0 }, { at: [30, -300, 900] }, { cam: [8, 700] }] },
  cleared: { banner: ['WAVE 3 CLEARED', 'cleared'], list: [{ at: [30, 0, 1200], dir: 0 }, { at: [30, 500, 700] }] },
};

const fails = [];
const check = (ok, what) => { if (!ok) fails.push(what); return ok; };
const angDiff = (a, b) => { let d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

// Puts the enemies in `list` round the jet, sets the warnings and banner, draws the HUD with
// the recorder on, and returns what was drawn and the game's state. Runs in the page, so the
// sweep below can make hundreds of these in one call.
await p.evaluate(() => { window.__x.snap = (list, warn, banner, render) => {
  const X = window.__x, G = window.__g, T = G.THREE, j = G.jet, cam = G.camera, I = X.ind;
  X.clear(); X.snapCam();
  for (const c of list) { const e = X.spawn();
    if (c.cam) { const b = c.cam[0] * Math.PI / 180;
      e.mesh.position.copy(cam.localToWorld(new T.Vector3(Math.sin(b), Math.cos(b), .5).normalize().multiplyScalar(c.cam[1]))); }
    else e.mesh.position.set(c.at[1], c.at[2], -c.at[0]).applyQuaternion(j.quaternion).add(j.position);
    e.velocity.set(0, 0, -150).applyQuaternion(j.quaternion); e.mesh.quaternion.copy(j.quaternion); e.mesh.updateMatrixWorld(); }
  X.snapCam();
  X.threat((warn || '').includes('i'), (warn || '').includes('m') ? 1400 : 0);
  X.banner(...(banner || []));
  window.__rec = { bands: [], boxes: [] }; X.draw(render); const rec = window.__rec; window.__rec = null;
  X.threat(false, 0); X.banner('');
  const w = innerWidth, h = innerHeight, gs = X.sight(), nearest = X.nearest();
  const arcs = [];
  for (let i = 0; i < I.n; i++) arcs.push({ a: I.a[i] * 180 / Math.PI, d: I.d[i], len: I.len[i], th: I.th[i], rr: I.rr[i], over: I.over ? I.over[i] : 0, behind: I.behind[i], col: I.col[i] });
  // Each enemy's screen point by three.js's own projection, and whether it is behind the jet.
  const fwd = new T.Vector3(0, 0, -1).applyQuaternion(j.quaternion);
  // Behind the camera, the direction in its frame, by worldToLocal (which inverts matrixWorld
  // afresh, where the HUD uses the cached matrixWorldInverse).
  const en = G.enemies.map(e => { const v = e.mesh.position.clone().project(cam), rel = e.mesh.position.clone().sub(j.position);
    const loc = cam.worldToLocal(e.mesh.position.clone());
    return { d: rel.length(), front: loc.z < -1, sx: (v.x * .5 + .5) * w, sy: (-v.y * .5 + .5) * h, camDir: Math.atan2(loc.x, loc.y) * 180 / Math.PI,
      behindJet: rel.dot(fwd) < 0, nearest: e === nearest }; });
  return { arcs, en, bands: rec.bands, boxes: rec.boxes, R: I.R, gx: I.gx, gy: I.gy, ring: gs.ring, w, h, IND_GUN_RANGE: X.IND_GUN_RANGE, LOCK_RANGE: X.LOCK_RANGE };
}; });
const snap = (c, render = false) => p.evaluate(([l, w, b, r]) => window.__x.snap(l, w, b, r), [c.list, c.warn, c.banner, render]);
async function place(list) { await snap({ list }); }
async function read() { return p.evaluate(() => { const X = window.__x, I = X.ind, gs = X.sight();
  const arcs = []; for (let i = 0; i < I.n; i++) arcs.push({ a: I.a[i] * 180 / Math.PI, rr: I.rr[i] });
  return { arcs, R: I.R, ring: gs.ring, h: innerHeight }; }); }

// No allocation in drawEnemyIndicators: a sampling heap profile over 20,000 calls with
// eight enemies placed, garbage included, after 20,000 calls to warm it up (until it is
// optimised, every number in it is boxed on the heap, which says nothing about play). It
// fails over 1 B a call on average, against 24 B or more for any object made each call. It
// profiles the whole function and a copy that stops before it draws, with two keep-out boxes
// set so that the placement tests them, and is checked on gunSight, which builds objects
// every call; --self-test-leak plants a Vector3 a call in both, which must fail.
// It runs first, before the recorder below wraps the HUD's context: a call through a wrapper
// boxes its numbers, and a call site that has seen one stays slow after it is removed (478 B
// a call, measured).
async function profile(page, fn) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('HeapProfiler.enable');
  await cdp.send('HeapProfiler.collectGarbage');
  // Garbage included: by default the profile keeps only what is still alive at the end.
  await cdp.send('HeapProfiler.startSampling', { samplingInterval: 32, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
  await page.evaluate(fn);
  const { profile } = await cdp.send('HeapProfiler.stopSampling');
  await cdp.detach();
  const by = {};
  (function walk(n) { const f = n.callFrame.functionName || '(anon)'; by[f] = (by[f] || 0) + n.selfSize; n.children.forEach(walk); })(profile.head);
  return by;
}
// Each profiled after 20,000 unprofiled calls, so that it runs optimised: before that every
// number in it is boxed, which says nothing about the game in play.
const many = name => p.evaluate(n => { const X = window.__x; for (let i = 0; i < 20000; i++) { X[n](); X.sight(); } }, name);
await place(CASES.eight.list);
await p.evaluate(() => window.__x.keepBoxes());
for (const n of ['drawInd', 'noDraw']) await many(n);
const real = await profile(p, () => { const X = window.__x; for (let i = 0; i < 20000; i++) { X.drawInd(); X.sight(); } });
const nd = await profile(p, () => { const X = window.__x; for (let i = 0; i < 20000; i++) { X.noDraw(); X.sight(); } });
// Everything drawEnemyIndicators calls of its own, as well as itself.
const HELPERS = ['indicatorColour', 'hudBearing', 'placeIndicators', 'indOnKeep', 'indClash', 'indHalfWidth'];
const sum = (by, f) => [f, ...HELPERS].reduce((t, k) => t + (by[k] || 0), 0);
{ const own = sum(nd, '__indNoDraw'), sight = nd.gunSight || 0, drawn = sum(real, 'drawEnemyIndicators');
  console.log(`sampled allocations, 20,000 calls with eight enemies: drawEnemyIndicators ${drawn} B, up to its drawing ${own} B; ` +
    `gunSight ${sight} B (instrument check)`);
  check(sight > 100000, 'the heap profile found little or no allocation in gunSight: the instrument does not work');
  check(own < 20000, `drawEnemyIndicators allocates before it draws: ${(own / 20000).toFixed(1)} B a call`);
  check(drawn < 20000, `drawEnemyIndicators allocates: ${(drawn / 20000).toFixed(1)} B a call`); }

// What the HUD draws, recorded from its context while window.__rec is set (see the header),
// and the warning arrows (see their check, below).
await p.evaluate(() => { const c = document.getElementById('hud-canvas').getContext('2d'); let T = [0, 0], A = 0;
  window.__arrows = {}; window.__rec = null;
  const tr = c.translate.bind(c), ro = c.rotate.bind(c), mv = c.moveTo.bind(c), arc = c.arc.bind(c), fr = c.fillRect.bind(c), ft = c.fillText.bind(c);
  // The arrows are drawn as translate(cx,cy); rotate(a); moveTo(0,-tip), with the tip at
  // -78 for the missile arrow and -55 for INCOMING's chevron; what is recorded is the
  // rotation in force and the point it turns about when that moveTo is made. A change to how
  // the HUD draws them (a different tip, a rotation folded into the coordinates) shows up
  // here as "no arrow drawn", not as a pass.
  c.translate = (x, y) => { T = [x, y]; tr(x, y); }; c.rotate = a => { A = a; ro(a); };
  c.moveTo = (x, y) => { if (x === 0 && (y === -78 || y === -55)) window.__arrows[y] = { a: A * 180 / Math.PI, ox: T[0], oy: T[1] }; mv(x, y); };
  // Each indicator's dark band: the only stroke with round caps in that colour.
  c.arc = (x, y, r, a0, a1, ccw) => { const R = window.__rec;
    if (R && c.lineCap === 'round' && c.strokeStyle === '#001018') R.bands.push({ x, y, r, a0, a1, lw: c.lineWidth });
    arc(x, y, r, a0, a1, ccw); };
  // The warnings' boxes: INCOMING 130x28, MISSILE 180x44.
  c.fillRect = (x, y, w, h) => { const R = window.__rec;
    if (R && ((w === 130 && h === 28) || (w === 180 && h === 44))) R.boxes.push({ x0: x, y0: y, x1: x + w, y1: y + h, what: w === 130 ? 'INCOMING' : 'MISSILE' });
    fr(x, y, w, h); };
  // The wave banner's lines, by their font (its title is the HUD's only 36 px text) or their
  // text, as measured in the font they are drawn in.
  c.fillText = (t, x, y, mw) => { const R = window.__rec;
    if (R && (/\b36px/.test(c.font) || /HOSTILES INBOUND|HULL REPAIRED/.test(t))) { const m = c.measureText(t);
      R.boxes.push({ x0: x - m.actualBoundingBoxLeft, y0: y - m.actualBoundingBoxAscent, x1: x + m.actualBoundingBoxRight, y1: y + m.actualBoundingBoxDescent, what: `"${t}"` }); }
    ft(t, x, y, mw); }; });

// Geometry of a band: its centre line is an arc of a circle, and the stroke with round caps
// covers every point within lw/2 of it. Distance from a point to that centre line:
function toArc(B, x, y) {
  const dx = x - B.x, dy = y - B.y, t = Math.atan2(dy, dx);
  let u = t - B.a0; u -= Math.floor(u / (2 * Math.PI)) * 2 * Math.PI;
  if (u <= B.a1 - B.a0) return Math.abs(Math.hypot(dx, dy) - B.r);
  return Math.min(Math.hypot(x - B.x - B.r * Math.cos(B.a0), y - B.y - B.r * Math.sin(B.a0)),
                  Math.hypot(x - B.x - B.r * Math.cos(B.a1), y - B.y - B.r * Math.sin(B.a1)));
}
// Points along a band's centre line, every half pixel.
function* along(B) { const n = Math.max(2, Math.ceil((B.a1 - B.a0) * B.r * 2));
  for (let k = 0; k <= n; k++) { const t = B.a0 + (B.a1 - B.a0) * k / n; yield [B.x + B.r * Math.cos(t), B.y + B.r * Math.sin(t)]; } }
const toRect = (b, x, y) => Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.y0 - y, 0, y - b.y1));

// Layout totals across every case and the sweep: arcs drawn, and of them how many the game
// said had no room (on another arc, on a box) and how many were found touching.
const tot = { arcs: 0, over1: 0, over2: 0, onBox: 0, onArc: 0 };

function verify(name, list, r, size) {
  const tag = `${name} ${size}`;
  check(r.R >= Math.min(r.ring + 16 + 6, r.h * .42), `${tag}: ring ${r.R.toFixed(0)} px is not clear of the gun ring's ticks (${(r.ring + 16).toFixed(0)} px)`);
  const used = new Set();
  r.en.forEach((e, k) => {
    const c = list[k];
    // The arc for this enemy: matched by range, which is unique within each case.
    const ai = r.arcs.findIndex((a, i) => !used.has(i) && Math.abs(a.d - e.d) < 0.5);
    const onScreen = e.front && e.sx >= 0 && e.sx <= r.w && e.sy >= 0 && e.sy <= r.h;
    const inRing = e.front && Math.hypot(e.sx - r.gx, e.sy - r.gy) < r.R;
    const inSight = inRing || (onScreen && e.nearest);
    if (c.inSight) check(inSight, `${tag}: enemy ${k} was meant to be in the sight and is not`);
    if (inSight) { check(ai < 0, `${tag}: enemy ${k} is in the sight but has an arc`); return; }
    if (!check(ai >= 0, `${tag}: enemy ${k} at ${e.d.toFixed(0)} m has no arc`)) return;
    used.add(ai); const a = r.arcs[ai];
    if (e.front) { const want = Math.atan2(e.sx - r.gx, -(e.sy - r.gy)) * 180 / Math.PI;
      check(angDiff(a.a, want) < 1, `${tag}: enemy ${k} on screen: arc at ${a.a.toFixed(1)}°, its screen point is at ${want.toFixed(1)}°`); }
    else check(angDiff(a.a, e.camDir) < 1, `${tag}: enemy ${k} behind the camera: arc at ${a.a.toFixed(1)}°, its direction in the camera's frame ${e.camDir.toFixed(1)}°`);
    if (c.dir !== undefined) check(angDiff(a.a, c.dir) < 35, `${tag}: enemy ${k}: arc at ${a.a.toFixed(1)}°, expected about ${c.dir}°`);
    if (c.cam) check(angDiff(a.a, c.cam[0]) < 1, `${tag}: enemy ${k}: arc at ${a.a.toFixed(1)}°, placed at ${c.cam[0]}° behind the camera`);
    const col = e.d < r.IND_GUN_RANGE ? '#ff3b30' : e.d < r.LOCK_RANGE ? '#ffd21f' : '#d2d8de';
    check(a.col === col, `${tag}: enemy ${k} at ${e.d.toFixed(0)} m drawn ${a.col}, expected ${col}`);
    check(!!a.behind === e.behindJet, `${tag}: enemy ${k}: hollow ${!!a.behind}, behind the jet ${e.behindJet}`);
  });
  check(used.size === r.arcs.length, `${tag}: ${r.arcs.length} arcs drawn for ${used.size} enemies`);
  const byD = [...r.arcs].sort((x, y) => x.d - y.d);
  for (let i = 1; i < byD.length; i++) check(byD[i].len <= byD[i - 1].len, `${tag}: a farther enemy has a longer arc`);

  // The layout, from what was drawn. Each band is tied to its arc by angle and radius, for
  // the game's `over`.
  if (!check(r.bands.length === r.arcs.length, `${tag}: ${r.bands.length} bands drawn for ${r.arcs.length} arcs`)) return;
  const B = r.bands.map(b => { const mid = ((b.a0 + b.a1) / 2 + Math.PI / 2) * 180 / Math.PI;
    const a = r.arcs.find(a => angDiff(a.a, mid) < .01 && Math.abs(a.rr - b.r) < .01);
    check(!!a, `${tag}: a band at ${mid.toFixed(1)}°, ${b.r.toFixed(1)} px matches no arc`);
    return { ...b, mid, over: a ? a.over : 0 }; });
  tot.arcs += B.length; for (const b of B) { if (b.over === 1) tot.over1++; if (b.over === 2) tot.over2++; }
  for (const b of B) {
    // Outside the gun ring's ticks, which end 16 px out (the ring is drawn at least 3 px).
    check(b.r - b.lw / 2 > Math.max(r.ring, 3) + 16, `${tag}: the arc at ${b.mid.toFixed(0)}° (${(b.r - b.lw / 2).toFixed(1)} px inner edge) reaches the gun ring's ticks (${(Math.max(r.ring, 3) + 16).toFixed(1)} px)`);
    let on = false;
    for (const x of r.boxes) { let m = Infinity; for (const [px, py] of along(b)) m = Math.min(m, toRect(x, px, py));
      if (m < b.lw / 2) { on = true;
        check(b.over === 2, `${tag}: the arc at ${b.mid.toFixed(0)}°, ${b.r.toFixed(0)} px is on ${x.what}'s box (${(b.lw / 2 - m).toFixed(1)} px in)`); } }
    if (on) tot.onBox++; }
  for (let i = 0; i < B.length; i++) for (let j = i + 1; j < B.length; j++) {
    let m = Infinity; for (const [px, py] of along(B[i])) m = Math.min(m, toArc(B[j], px, py));
    if (m < (B[i].lw + B[j].lw) / 2) { tot.onArc++;
      check(B[i].over || B[j].over, `${tag}: arcs at ${B[i].mid.toFixed(0)}° and ${B[j].mid.toFixed(0)}° touch (${((B[i].lw + B[j].lw) / 2 - m).toFixed(1)} px)`); } }
}

const shots = [];
for (const [w, h] of SIZES) {
  await p.setViewportSize({ width: w, height: h });
  await p.waitForTimeout(200);
  for (const [name, c] of Object.entries(CASES)) {
    const r = await snap(c, RENDER);
    verify(name, c.list, r, `${w}x${h}`);
    if (name === 'eight') check(r.arcs.some(a => Math.abs(a.rr - r.R) > .5), `${w}x${h}: the eight-enemy case moved no arc off the ring`);
    if (c.warn) check(r.boxes.length === c.warn.length, `${name} ${w}x${h}: ${r.boxes.length} warning boxes recorded, expected ${c.warn.length}: ${r.boxes.map(b => b.what).join(', ')}`);
    if (c.banner) check(r.boxes.length === 2, `${name} ${w}x${h}: ${r.boxes.length} lines of the banner recorded, expected 2: ${r.boxes.map(b => b.what).join(', ')}`);
    if (RENDER) { const f = join(OUT, `indicators-${name}-${w}x${h}.png`); await p.screenshot({ path: f }); shots.push(f); }
    console.log(`${w}x${h} ${name.padEnd(11)} ring ${r.R.toFixed(0)} px about (${r.gx.toFixed(0)}, ${r.gy.toFixed(0)}), centre (${w / 2}, ${h / 2}): ` +
      r.arcs.map(a => `${a.a.toFixed(0)}°/${a.d.toFixed(0)}m${a.behind ? 'h' : ''}${Math.abs(a.rr - r.R) > .5 ? '@' + a.rr.toFixed(0) : ''}${a.over ? '!' + a.over : ''}`).join(' '));
  }
  // The sweep: one enemy behind the camera, every 10° from 100° to 260°, at 300, 900 and
  // 2,000 m; no target ahead, or one at 150, 400 or 1,000 m; each combination of warnings.
  let n = 0; const before = fails.length, noRoom = new Map();
  for (const warn of ['i', 'm', 'im']) for (const ahead of [0, 150, 400, 1000]) for (const d of [300, 900, 2000]) for (let b = 100; b <= 260; b += 10) {
    const list = [{ cam: [b, d] }]; if (ahead) list.push({ at: [ahead, 0, 3] });
    const r = await snap({ list, warn });
    const tag = `sweep ${b}°/${d}m warn ${warn} ahead ${ahead || 'none'}`;
    verify(tag, list, r, `${w}x${h}`); n++;
    check(r.boxes.length === warn.length, `${tag} ${w}x${h}: ${r.boxes.length} warning boxes recorded, expected ${warn.length}`);
    for (const a of r.arcs) if (a.over) { const k = `${a.over === 2 ? 'on a box' : 'on an arc'} with warnings ${warn}, ${ahead ? `a target at ${ahead} m` : 'no target'}`;
      const g = noRoom.get(k) || { n: 0, lo: 360, hi: -360, d: new Set() }; g.n++; g.lo = Math.min(g.lo, b); g.hi = Math.max(g.hi, b); g.d.add(d); noRoom.set(k, g); }
  }
  console.log(`${w}x${h} sweep: ${n} layouts, ${fails.length - before} failed checks; no room for ` + (noRoom.size ? [...noRoom].map(([k, g]) =>
    `${g.n} arcs ${k} (${g.lo}-${g.hi}°, ${[...g.d].join('/')} m)`).join('; ') : 'none'));
}
console.log(`layout: ${tot.arcs} arcs drawn; the game found no room for ${tot.over1} (on another arc) and ${tot.over2} (on a box); ` +
  `found touching: ${tot.onArc} pairs of arcs, ${tot.onBox} arcs on a box`);

// Continuity across the camera's plane: the camera sits 46 m behind the jet, so an enemy
// 600 m out to the side moves from in front of it to behind it between 30 and 60 m astern.
await p.setViewportSize({ width: 1280, height: 720 });
for (const side of [600, -600]) {
  const angs = [];
  for (const ahead of [-20, -40, -45, -47, -50, -70, -120]) {
    await place([{ at: [ahead, side, 30] }]);
    await p.evaluate(() => window.__x.draw(false));
    const r = await read(); angs.push(r.arcs.length ? r.arcs[0].a : NaN);
  }
  console.log(`across the camera plane, ${side > 0 ? 'right' : 'left'}: ${angs.map(a => a.toFixed(1) + '°').join(' ')}`);
  for (let i = 1; i < angs.length; i++) check(angDiff(angs[i], angs[i - 1]) < 10, `continuity, side ${side}: arc jumps from ${angs[i - 1].toFixed(1)}° to ${angs[i].toFixed(1)}°`);
  check(angs.every(a => angDiff(a, side > 0 ? 90 : -90) < 30), `continuity, side ${side}: arc not at the ${side > 0 ? 'right' : 'left'} throughout`);
}

// The warning arrows: the missile warning's arrow and INCOMING's chevron must point at the
// threat as it is on screen, with the jet banked or inverted (the chase camera keeps world
// up, so the screen does not roll with the jet). What the HUD draws is recorded by the
// wrapped context installed above: the rotation in force when each arrow's tip is drawn (moveTo(0,-78) for the
// missile arrow, moveTo(0,-55) for the chevron) and the point it turns about. The threat is
// put at 1,400 m (a missile) or 100 m (a round) along a world direction from the jet; the
// expected angle is from that turning point to the threat's screen point as three.js
// projects it, or, behind the camera, its direction in the camera's frame. The chevron is
// only drawn with no missile warning up, so each arrow is checked on its own.
{ const WORLD = { below: [0, -1, 0], above: [0, 1, 0], north: [0, 0, -1], east: [1, 0, 0], 'south-west, low': [-1, -.5, 1] };
  let worst = 0;
  for (const bank of [0, 45, 90, -90, 180]) for (const [wn, wd] of Object.entries(WORLD)) for (const kind of ['missile', 'incoming']) {
    const r = await p.evaluate(([bank, wd, kind]) => { const X = window.__x, G = window.__g, T = G.THREE, j = G.jet, cam = G.camera;
      X.clear();
      // Level, heading east (the spawn's heading varies), then rolled about the nose.
      j.quaternion.setFromEuler(new T.Euler(0, -Math.PI / 2, 0, 'YXZ')).multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 0, 1), -bank * Math.PI / 180));
      j.updateMatrixWorld(); X.snapCam();
      X.threatWorld(kind === 'incoming' ? wd : null, kind === 'missile' ? wd : null);
      window.__arrows = {}; X.draw(false);
      const rec = window.__arrows[kind === 'missile' ? -78 : -55]; if (!rec) return null;
      const pt = new T.Vector3(...wd).normalize().multiplyScalar(kind === 'missile' ? 1400 : 100).add(j.position);
      const loc = cam.worldToLocal(pt.clone());
      let want;
      if (loc.z < -1) { const v = pt.clone().project(cam), sx = (v.x * .5 + .5) * innerWidth, sy = (-v.y * .5 + .5) * innerHeight;
        want = Math.atan2(sx - rec.ox, -(sy - rec.oy)) * 180 / Math.PI; }
      else want = Math.atan2(loc.x, loc.y) * 180 / Math.PI;
      X.threatWorld(null, null);
      return { got: rec.a, want }; }, [bank, wd, kind]);
    const tag = `${kind} arrow, banked ${bank}°, threat ${wn}`;
    if (!check(r, `${tag}: no arrow drawn`)) continue;
    const e = angDiff(r.got, r.want); worst = Math.max(worst, e);
    check(e < 3, `${tag}: arrow at ${r.got.toFixed(0)}°, the threat is at ${r.want.toFixed(0)}° on screen (${e.toFixed(0)}° off)`);
  }
  console.log(`warning arrows: worst error ${worst.toFixed(1)}° over 5 banks x 5 world directions x 2 arrows`);
  // Two to look at, banked 90° right at 1280x720: a missile from straight below in the world,
  // and a round from straight above. On screen the arrows must point down and up; the jet's own
  // axes would have put them to the sides.
  if (RENDER) for (const [name, kind, wd] of [['missile-below', 'missile', [0, -1, 0]], ['incoming-above', 'incoming', [0, 1, 0]]]) {
    await p.evaluate(([kind, wd]) => { const X = window.__x, G = window.__g, T = G.THREE, j = G.jet; X.clear();
      j.quaternion.setFromEuler(new T.Euler(0, -Math.PI / 2, 0, 'YXZ')).multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 0, 1), -Math.PI / 2));
      j.updateMatrixWorld(); X.snapCam(); X.threatWorld(kind === 'incoming' ? wd : null, kind === 'missile' ? wd : null); X.draw(true); }, [kind, wd]);
    const f = join(OUT, `indicators-banked-${name}-1280x720.png`); await p.screenshot({ path: f });
    await p.evaluate(() => window.__x.threatWorld(null, null)); } }

// The ring against the gun ring at its widest: the sight's ring grows as the range falls.
{ await place([{ at: [60, 0, 0] }]); await p.evaluate(() => window.__x.draw(false));
  const r = await read();
  console.log(`target at 60 m: gun ring ${r.ring.toFixed(0)} px, indicator ring ${r.R.toFixed(0)} px`);
  check(r.R >= Math.min(r.ring + 16 + 6, r.h * .42), `at 60 m the indicator ring (${r.R.toFixed(0)}) does not clear the gun ring (${r.ring.toFixed(0)})`); }

// What the sight's inRange means in metres, against a target sat still ahead, at full and no throttle.
{ await place([{ at: [800, 300, 0] }]);
  const reach = await p.evaluate(() => { const G = window.__g, X = window.__x, out = {};
    for (const thr of [0, 1]) { G.player.throttle = thr; let d = 100; while (d < 5000 && X.reachAt(d)) d += 50; out[thr] = d; }
    G.player.throttle = .5; return out; });
  console.log(`the sight's inRange against a still target ends at ${reach[0]} m at no throttle, ${reach[1]} m at full`); }

const errors = [...game.errors];
await game.close();
if (RENDER) console.log(`renders in ${OUT}`);
for (const [k, n] of errors) fails.push(`page: ${k} x${n}`);
if (fails.length) { console.error(`FAIL (${fails.length})`); for (const f of fails) console.error('  ' + f); process.exit(1); }
console.log('PASS');
