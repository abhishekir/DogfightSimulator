/**
 * Enemy direction indicators round the gun sight: places enemies at set geometries, draws
 * the HUD, checks what drawEnemyIndicators drew, and renders each case at three window
 * sizes for a person to look at.
 *
 *   node .github/tools/indicators.mjs [--page file.html] [--no-render] [--sizes 800x600,1366x625,1280x720]
 *     [--self-test-leak | --self-test-leak-top] [--view cockpit] [--phone [--top 24]]
 *
 * Nothing is simulated while the cases are drawn: enemies are put at offsets in the jet's
 * frame (ahead, right, up, in metres), the camera is snapped onto the jet, and drawHUD and
 * the composer are called directly, so every frame shows exactly the geometry asked for.
 * The game's own arrays (`_ind`: angle, range, radius, hollow, colour and placement state per
 * arc, the ring's radius and centre, and its keep-out rectangles, `_indKeep`) are read back
 * after each draw. What the layout checks test is what was drawn, recorded from the HUD's
 * context during the draw: every stroke with round caps as it reaches the canvas (the arcs in
 * the path when stroke() is called, with the width, colour and alpha in force), the warnings'
 * text boxes and the heading tape (fillRect at their sizes), the radar's disc (its fill), the
 * warnings' arrows, the text of the banner, the kill notifications and the radar's range label
 * (fillText, measured with measureText as drawn), the corner panels (fillRect at their sizes,
 * through the transform in force), the late texts (HULL CRITICAL, PULL UP, the volume toast)
 * and the count labels, so they do not depend on the game's own sums for any of these. And
 * every paint operation, with the
 * box in device space it can touch, strokes' pens, miters and caps through the transform in
 * force; one whose box it does not work out (a passed Path2D, arcTo, an image, reset(), a
 * shadow offset, a filter, a compositing mode that reaches outside the shape) as the whole
 * canvas.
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
 *  - colour by range (red under 1,000 m, yellow under LOCK_RANGE, grey beyond) and hollow
 *    exactly for enemies behind the jet, both from the strokes drawn; arcs longer for nearer
 *    enemies;
 *  - the ring clears the gun ring and its ticks, at every range the sight can show, and every
 *    arc's band stays outside the ticks, or, once the arc's first radius outside them is past
 *    the ring (a target within about 30 m), inside the gun ring's line;
 *  - the game's keep-out rectangles cover everything they stand for that was drawn on screen,
 *    and none reaches further past what it holds than its own padding (KEEP_PAD, measured
 *    against text's advance box and baseline, so the same on any platform's fonts), since a
 *    rectangle that did would let the game report no room it does not lack;
 *  - draw order: everything the HUD paints after the first arc, but the indicators, lies
 *    inside a keep-out rectangle; an arc the game reports on a box has nothing but indicators
 *    painted after it; every other arc is drawn whole before the first box; each count's
 *    outline and fill come after every other paint, the arcs included, the outline before
 *    the fill, which is opaque and in its arc's colour;
 *  - no arc's band, round caps included, touches a box (a warning's text box or arrow, a line
 *    of the banner or of a kill notification, the heading tape, the radar) or the screen's
 *    edge, and no two arcs' bands touch, unless the game reports it found no room (`over`
 *    bits: 1 on another arc, 2 on a box, 4 past the edge), and how many did is printed. A
 *    report of no room is checked against the radii the game may use and its own
 *    rectangles: no radius may surely do better than what the game reports, and where the arc
 *    was put it must be on what it says (see noRoom). Two layouts a review built, which an
 *    earlier version of that check passed, are run through it and must be caught;
 *  - arcs merged onto another are counted in the label beside it, and the label touches no
 *    arc, box, the gun sight (its ring and ticks), the screen's edge or a count placed before
 *    it unless the game says so, which it may only when none of the four places it documents
 *    is surely better;
 *  - cases with both warnings up, INCOMING alone with an enemy low behind, the banner with an
 *    enemy above, eight enemies five of them within a few degrees, six, seven and eight on one
 *    bearing, targets 12, 25, 32 and 45 m ahead (the gun ring past the indicators' ring and
 *    then the screen's edge), two, five and (on a 1280x1400 screen) thirteen kill
 *    notifications, two counts that came out on top of each other, HULL CRITICAL, PULL UP and
 *    the volume toast up together, the banner on the frame its second line goes, and (at 640x360) an arc
 *    that needs the inner radii because of its own width; then a sweep: one enemy behind the camera at every 10 degrees from 100 to
 *    260 at 300, 900 and 2,000 m, with no target ahead or one at 20, 30, 100, 150, 400 or
 *    1,000 m (which sets the gun ring's size), under each combination of the warnings, at
 *    every window size;
 *  - the pull-in inside the gun ring, on a layout of the game's own that play can reach and
 *    that needs it (checked), and it and the count's last fallback each on a forced placement
 *    whose premise is checked;
 *  - no allocation: a sampling heap profile over 20,000 calls of drawEnemyIndicators, once
 *    it is optimised, finds under 1 B a call in it, where one object made each call would be
 *    16 B or more (and, as a check of the instrument, does find gunSight's; --self-test-leak
 *    plants one, and must fail, and --self-test-leak-top plants one in the drawing of the
 *    arcs on top, which the third layout takes). One reading a layout, on the page as the
 *    layouts before it left it.
 *
 * With --view cockpit the same is done from the cockpit, whose keep-outs are the blocks of text
 * on the HUD's glass in place of the heading tape, the radar and the panels. Four cases written
 * for the chase view's layout (inner, fallback, pullin and the forced close0) are left out.
 * With --phone it is done on the HUD a phone has while touch has the stick, at phones' sizes,
 * without those four either. --top is a status bar's height over the top edge.
 *
 * Renders go to .github/tools/out/indicators-<case>-<w>x<h>.png (indicators-cockpit- for that view). Exits 1 on a failed
 * check or a page error.
 */
import { join } from 'node:path';
import { openGame, stepper, splice, arg, flag, outDir } from './lib.mjs';

// --cases a,b: these alone, without the sweep and the checks after it.
const ONLY = arg('cases', null);
const PHONE = flag('phone'), TOP = Number(arg('top', 0));
const SIZES = arg('sizes', PHONE ? '667x331,844x369,1024x768' : '800x600,1366x625,1280x720').split(',').map(s => s.split('x').map(Number));
const DEFAULT_SIZES = new Set(['800x600', '1366x625', '1280x720']);
const RENDER = !flag('no-render');
const COCKPIT = arg('view', '') === 'cockpit', PRE = COCKPIT ? 'indicators-cockpit-' : PHONE ? 'indicators-phone-' : 'indicators-', CHASE = !COCKPIT && !PHONE;
const OUT = await outDir();

const transform = html => {
  html = stepper(html);
  if (PHONE) html = splice(html, "const HANDHELD = matchMedia('(pointer: coarse)').matches;", 'const HANDHELD = true; window.__phone = true;');
  html = splice(html, 'while (terrainQueue.length && performance.now() < deadline) {', 'while (terrainQueue.length) {');
  // For the allocation check: a copy of drawEnemyIndicators that stops before it draws, and
  // optionally a known leak planted in both, to show the check catches one.
  const END = '\n  hud.restore();\n}\n', f0 = html.indexOf('function drawEnemyIndicators('), f1 = html.indexOf(END, f0) + END.length;
  if (f0 < 0 || f1 < END.length) throw new Error('drawEnemyIndicators not found');
  let fn = html.slice(f0, f1);
  if (flag('self-test-leak')) fn = splice(fn, '  I.n=n;I.R=R;I.gx=gx;I.gy=gy;', '  I.n=n;I.R=R;I.gx=gx;I.gy=gy;window.__leak=new THREE.Vector3(n,R,gx);');
  const noDraw = splice(fn.replace('function drawEnemyIndicators(', 'function __indNoDraw('), "  hud.save();hud.lineCap='round';hud.shadowBlur=0;\n", '  return;\n');
  html = html.slice(0, f0) + fn + noDraw + html.slice(f1);
  // --self-test-leak-top plants one in the drawing branch of the arcs drawn on top instead.
  if (flag('self-test-leak-top')) html = splice(html, '  if(!any)return;\n', '  if(!any)return;window.__leakTop=new THREE.Vector3(n,n,n);\n');
  // In the cockpit, moving the HUD onto its glass, the displays and the washes over the whole view
  // are not paints over the arcs. The glass's own text, from the heading on, is recorded as text
  // to keep clear of; the pitch ladder before it is not, as an arc may cross that.
  if (COCKPIT) { html = splice(html, 'if(inside){if(glassOn)hudToGlass();drawDisplays();drawVignettes(w,h)}', 'if(inside){const R=window.__rec;window.__rec=null;if(glassOn)hudToGlass();drawDisplays();drawVignettes(w,h);window.__rec=R}');
    html = splice(html, 'nk=drawGlass(nk,gf,hdg,pitch,gs);', 'nk=drawGlass(nk,gf,hdg,pitch,gs);window.__glassText=false;');
    html = splice(html, '  // Heading: 16 degrees either side.\n', '  window.__glassText=true;\n'); }
  return splice(html, 'window.__g = {', `window.__x = {
  ind: _ind, keep: typeof _indKeep!=='undefined'?_indKeep:null, IND_GUN_RANGE, LOCK_RANGE, IND_RADIUS, IND_GAP,
  spawn(){ spawnEnemy({}); return enemies[enemies.length-1]; },
  clear(){ for(const e of enemies){ e.alive=false; scene.remove(e.mesh); } enemies.length=0; lockTarget=null; },
  // The field of view eases towards its target in updateCamera, so it is set to the target
  // first: otherwise each case's would depend on the cases before it.
  snapCam(){ camInit=false; fovPulse=0; camera.fov=68+12*player.throttle; updateCamera(1/60); camera.updateMatrixWorld(); },
  // A pose flown into, for one case: half throttle, banked (degrees, right positive), the camera
  // snapped, then ArrowUp held for \`pull\` player and camera updates at 60 Hz, which leaves the
  // camera lagging as in play. unpose() puts the jet back as it was.
  pose(bank, pull){ const P={};for(const k in player){const v=player[k];if(typeof v==='number')P[k]=v;else if(v&&v.isVector3)P[k]=v.clone()}
    this.saved={P,p:playerJet.position.clone(),q:playerJet.quaternion.clone(),fov:camera.fov,fp:fovPulse,g:gForce};
    player.throttle=.5;playerJet.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,0,1),-bank*Math.PI/180));
    this.snapCam();keys['ArrowUp']=true;for(let k=0;k<pull;k++){updatePlayer(1/60);updateCamera(1/60)}keys['ArrowUp']=false;
    playerJet.updateMatrixWorld();camera.updateMatrixWorld(); },
  // Everything the pose changed that a later case would see: the player's numbers and vectors,
  // the jet, and the camera's field of view, which eases towards its target over time and so
  // would carry one case's pose into the next.
  unpose(){ const S=this.saved;for(const k in S.P){if(typeof S.P[k]==='number')player[k]=S.P[k];else player[k].copy(S.P[k])}
    playerJet.position.copy(S.p);playerJet.quaternion.copy(S.q);playerJet.updateMatrixWorld();
    camera.fov=S.fov;camera.updateProjectionMatrix();fovPulse=S.fp;gForce=S.g;this.snapCam(); },
  // For the count's placements that no layout of the game's own is known to reach: the
  // placement is replaced by a given one, an entry per arc in the order (nearest first) of its
  // radius and the entry it is merged into (-1 for none), and the last entry repeated.
  forcePlace(spec){ const orig=placeIndicators; this.unforce=()=>{ placeIndicators=orig; };
    placeIndicators=function(nk){ orig(nk); const I=_ind;
      for(let q=0;q<I.n;q++){ const i=I.order[q]; I.rr[i]=spec[Math.min(q,spec.length-1)][0]; I.host[i]=-1; I.cnt[i]=1; I.over[i]=0; }
      for(let q=0;q<I.n;q++){ const h=spec[Math.min(q,spec.length-1)][1]; if(h>=0){ const i=I.order[q]; I.host[i]=I.order[h]; I.over[i]=1; I.cnt[I.order[h]]++; } } }; },
  mslDir(v){ missileThreatDir.set(...v).normalize(); },
  // The texts drawn after the indicators that come and go, all up: the hull under 30 (HULL
  // CRITICAL), the jet under 60 m (PULL UP: the jet and the camera are moved down together, so
  // the pose is kept) and the volume toast. late(false) puts everything back.
  late(on){ if(on){ const dy=55-playerJet.position.y; this.lateSaved={dy,hp:player.hp,t:audioToastUntil};
      playerJet.position.y+=dy;camera.position.y+=dy;playerJet.updateMatrixWorld();camera.updateMatrixWorld();player.hp=25;audioToastUntil=performance.now()+1e6; }
    else if(this.lateSaved){ const S=this.lateSaved; playerJet.position.y-=S.dy;camera.position.y-=S.dy;playerJet.updateMatrixWorld();camera.updateMatrixWorld();
      player.hp=S.hp;audioToastUntil=S.t;this.lateSaved=null; } },
  // Threats from world directions, for the warning arrows' check: an enemy round 100 m out
  // (INCOMING) and a missile 1,400 m out, along incDir and mslDir from the jet.
  threatWorld(incDir, mslDir){ incomingThreat=!!incDir; if(incDir) threatPos.set(...incDir).normalize().multiplyScalar(100).add(playerJet.position);
    missileThreat=mslDir?1400:0; if(mslDir) missileThreatDir.set(...mslDir).normalize(); },
  threat(inc, msl){ incomingThreat=!!inc; threatPos.set(.3,-.2,-1).normalize().applyQuaternion(playerJet.quaternion).multiplyScalar(100).add(playerJet.position);
    missileThreat=msl||0; missileThreatDir.set(-.6,-.3,.7).normalize().applyQuaternion(playerJet.quaternion); },
  // The wave banner, as startWave and the wave's end put it up (state 'active' or 'cleared'),
  // or with t left on its timer. n kill notifications, fresh.
  kills(n){ killNotifications.length=0; for(let k=0;k<n;k++) addKillNotification(100*(k+1), 2); },
  banner(text, state, t){ waveDisplayText=text||''; waveDisplayTimer=text?t||3:0; if(state) waveState=state; },
  // A mission with a ship to guard, half way through its first phase: its panel, its banner's
  // second line and the ship's marks. mission(null) puts the endless game back.
  mission(i){ if(i===null||typeof MISSIONS==='undefined'){ if(typeof MISSIONS!=='undefined'){mission=null;bannerSub=''} return; }
    const mesh=new THREE.Group(); mesh.position.copy(playerJet.position).add(new THREE.Vector3(900,-800,-2500));
    mission={def:MISSIONS[i],phase:0,state:'fight',t:0,time:60,queue:[],delay:0,ally:{mesh,alive:true,hp:60,name:MISSIONS[i].ally,velocity:new THREE.Vector3()}}; bannerSub=MISSIONS[i].phases[1].say; },
  draw(render){ drawHUD(); if(render) composer.render(); },
  sight: gunSight, nearest: findNearestEnemy,
  // For the allocation check, with two keep-out boxes set below the cross so that the
  // placement's box test runs too.
  keepBoxes(){ if(typeof _indKeep==='undefined') return; const K=_indKeep, cx=innerWidth/2, cy=innerHeight/2;
    K.set([cx-65,cy+58,cx+65,cy+86, cx-90,cy+94,cx+90,cy+138]); },
  placeInd: typeof placeIndicators==='function'?placeIndicators:null,
  // The sight and the nearest enemy, worked out once, so that the profiled loops call nothing
  // but the indicators' own code (gunSight allocates).
  fixSight(){ this.gs=gunSight(); this.nn=findNearestEnemy(); },
  drawInd(){ drawEnemyIndicators(this.gs, this.nn, 2); if(typeof drawIndicatorsOnTop==='function') drawIndicatorsOnTop(); },
  noDraw(){ __indNoDraw(this.gs, this.nn, 2); },
  // The sight's inRange for a target sat still at d metres straight ahead.
  reachAt(d){ const e=enemies[0], p=e.mesh.position.clone(), v=e.velocity.clone();
    e.mesh.position.set(0,0,-d).applyQuaternion(playerJet.quaternion).add(playerJet.position); e.velocity.set(0,0,0);
    const r=gunSolution(e).reach; e.mesh.position.copy(p); e.velocity.copy(v); return r; },
};
window.__g = {`);
};

const [W0, H0] = SIZES[0];
// The game, started and flown up clear of the ground.
let game, p;
async function boot() {
  game = await openGame({ transform: h => transform(h), viewport: { width: W0, height: H0 } });
  if (TOP) await (await game.page.context().newCDPSession(game.page)).send('Emulation.setSafeAreaInsetsOverride', { insets: { top: TOP, left: 0, right: 0, bottom: 0 } });
  p = game.page;
  await p.waitForFunction(() => window.__g && window.__x, null, { timeout: 90000 });
  await p.evaluate(() => { window.__g.snd.init = () => {}; window.__g.start(); });
  await p.evaluate(() => { window.__g.jet.position.y += 900; });
  for (let i = 0; i < 40; i++) await p.evaluate(() => window.__g.frame(0, false));
  await p.evaluate(() => { for (let i = 0; i < 60; i++) window.__g.frame(1 / 60, false); });
}
await boot();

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
  // The banner on the frame its second line goes: its timer 1.01, a frame's step from under 1.
  // Its keep-out kept room for that line one frame after it was last painted, and pushed an arc
  // out for it (a review); the keep-out's padding check sees the excess.
  bannerend: { banner: ['WAVE 9', 'active', 1.01], bannerLines: 1, list: [{ at: [30, 0, 1200], dir: 0 }, { cam: [305, 300] }, { cam: [20, 500] }] },
  // Eight on one bearing, 300-440 m from the camera, with both warnings and the banner up:
  // at 800x600 there is room for one, and the rest are merged into it with a count (review).
  stack: { warn: 'im', banner: ['WAVE 3', 'active'], list: [0, 1, 2, 3, 4, 5, 6, 7].map(k => ({ cam: [165, 300 + 20 * k] })) },
  // A target 32 m ahead: the gun ring passes the indicators' ring and every step out from it
  // (review), so the one arc must go outside the ticks. And one at 45 m, where it is closer.
  // (At 135 degrees: straight down, it would point at the radar, which is kept clear of.)
  close: { list: [{ at: [32, 0, 3] }, { cam: [135, 300] }] },
  near: { list: [{ at: [45, 0, 3] }, { cam: [135, 300] }] },
  // A target 32 m ahead and a contact at 150 degrees: at 800x600 the arc was placed on the
  // combat panel, which was not a keep-out, and its hull bar painted over it (review).
  panel: { list: [{ at: [32, 0, 3] }, { cam: [150, 300] }] },
  // Seven contacts at 135 degrees, banked 60 degrees, both warnings and the banner up: at
  // 800x600 six arcs are on the warnings' boxes and a count on MISSILE's, which was drawn under
  // it and could not be seen (review).
  countbox: { pose: { bank: -60, pull: 0 }, warn: 'im', banner: ['WAVE 9', 'active'], list: [0, 1, 2, 3, 4, 5, 6].map(k => ({ cam: [135, 300 + 20 * k] })) },
  // HULL CRITICAL, PULL UP and the volume toast all up, with contacts above, towards them: no
  // other case drew them, so their keep-outs went untested (a review removed one, and nothing
  // failed).
  late: { late: true, list: [-30, -15, 0, 15, 30].map((b, k) => ({ cam: [b < 0 ? b + 360 : b, 300 + 200 * k] })) },
  // Two kill notifications up, with enemies above to either side, where they sit (review).
  kills: { kills: 2, list: [-70, -60, -50, -40, 40, 50, 60, 70].map((b, k) => ({ cam: [b < 0 ? b + 360 : b, 300 + 200 * k] })) },
  // Five kill notifications, both warnings and the banner, and a target 34 m ahead, so the
  // ring reaches the top of the screen: the fifth notification once lost its keep-out (review).
  kills5: { warn: 'im', banner: ['WAVE 9', 'active'], kills: 5, list: [{ at: [34, 0, 3] }, { cam: [0, 900] }] },
  // Counts the review found unreadable: seven on one bearing behind a target 32 m ahead, whose
  // count was put off the bottom of the screen; and seven at 175 degrees with both warnings and
  // the banner up, whose count was put on the gun ring's ticks.
  stacklow: { list: [{ at: [32, 0, 3] }, ...[0, 1, 2, 3, 4, 5, 6].map(k => ({ cam: [180, 300 + 20 * k] }))] },
  stack175: { warn: 'im', banner: ['WAVE 3', 'active'], list: [0, 1, 2, 3, 4, 5, 6].map(k => ({ cam: [175, 300 + 20 * k] })) },
  // Targets close enough that the gun ring passes the screen's edge (review): every arc once
  // went off screen. Four enemies at the compass points behind the camera.
  t25: { list: [{ at: [25, 0, 3] }, { cam: [180, 300] }, { cam: [90, 500] }, { cam: [0, 700] }, { cam: [270, 900] }] },
  t12: { list: [{ at: [12, 0, 3] }, { cam: [180, 300] }, { cam: [90, 500] }, { cam: [0, 700] }, { cam: [270, 900] }] },
  // Four on one bearing behind a target 32 m ahead, below (onto the radar) and above (onto
  // the heading tape): the second arc out once stepped off the screen (review).
  close180: { list: [{ at: [32, 0, 3] }, ...[0, 1, 2, 3].map(k => ({ cam: [180, 300 + 20 * k] }))] },
  close0: { list: [{ at: [32, 0, 3] }, ...[0, 1, 2, 3].map(k => ({ cam: [0, 300 + 20 * k] }))] },
  // In a mission: its panel, top left, with contacts up and to the left, towards it, and the
  // banner with the phase's order under it.
  mission: { mission: 1, list: [285, 300, 315, 330, 345].map((b, k) => ({ cam: [b, 300 + 200 * k] })) },
  missionbanner: { mission: 1, banner: ['SHIELD', 'active'], list: [{ at: [30, 0, 1200], dir: 0 }, { at: [30, -300, 900] }, { cam: [8, 700] }] },
  // A count whose arc is on INCOMING's box, with a target at 100 m (review).
  labelbox: { warn: 'i', list: [{ at: [100, 0, 3] }, ...[0, 1, 2, 3].map(k => ({ cam: [150, 300 + 20 * k] }))] },
  // Two counts drawn on each other (review): level at half throttle, both warnings and the
  // banner, eight contacts on two bearings by turns, 300-440 m from the camera. Each group
  // draws a count, and they came out almost on top of each other, at the bearings for 800x600
  // (14 and 46 degrees), 1366x625 (18, 50) and 1280x720 (46, 74). Each count must keep off the
  // ones placed before it.
  ...Object.fromEntries([[14, 46], [18, 50], [46, 74]].map(([b0, b1]) => [`labels${b0}`, { pose: { bank: 0, pull: 0 }, warn: 'im',
    banner: ['WAVE 9', 'active'], list: [0, 1, 2, 3, 4, 5, 6, 7].map(k => ({ cam: [k % 2 ? b1 : b0, 300 + 20 * k] })) }])),
};
// The cases where no room is expected: every other case must place every arc clear. ('near'
// at 800x600 points its arc at the combat panel, a keep-out since a review.)
const CROWDED = new Set(['near', 'fallback', 'pullin', 'countbox', 'pile', 'stack', 'kills', 'kills5', 'kills13', 'stacklow', 'stack175', 't25', 't12', 'close180', 'close0', 'labelbox', 'labels14', 'labels18', 'labels46', ...(COCKPIT ? ['late'] : [])]);

const fails = [];
const check = (ok, what) => { if (!ok) fails.push(what); return ok; };
const angDiff = (a, b) => { let d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

// Puts the enemies in `list` round the jet, sets the warnings and banner, draws the HUD with
// the recorder on, and returns what was drawn and the game's state. Runs in the page, so the
// sweep below can make hundreds of these in one call.
const installSnap = () => p.evaluate(() => { window.__x.snap = (list, warn, banner, render, kills, pose, late) => {
  const X = window.__x, G = window.__g, T = G.THREE, j = G.jet, cam = G.camera, I = X.ind;
  X.clear(); if (pose) X.pose(pose.bank, pose.pull); else X.snapCam();
  if (late) X.late(true);
  for (const c of list) { const e = X.spawn();
    if (c.cam) { const b = c.cam[0] * Math.PI / 180;
      e.mesh.position.copy(cam.localToWorld(new T.Vector3(Math.sin(b), Math.cos(b), .5).normalize().multiplyScalar(c.cam[1]))); }
    else e.mesh.position.set(c.at[1], c.at[2], -c.at[0]).applyQuaternion(j.quaternion).add(j.position);
    e.velocity.set(0, 0, -150).applyQuaternion(j.quaternion); e.mesh.quaternion.copy(j.quaternion); e.mesh.updateMatrixWorld(); }
  if (!pose) X.snapCam();
  X.threat((warn || '').includes('i'), (warn || '').includes('m') ? 1400 : 0); if (pose && pose.msl) X.mslDir(pose.msl);
  X.banner(...(banner || [])); X.kills(kills || 0); if (window.__mission != null) X.mission(window.__mission);
  window.__rec = { strokes: [], boxes: [], labels: [], paints: [] }; X.draw(render); const rec = window.__rec; window.__rec = null;
  // The game's own keep-out rectangles from that frame.
  const keeps = []; for (let b = 0; b < (I.nk || 0); b++) keeps.push({ x0: X.keep[4 * b], y0: X.keep[4 * b + 1], x1: X.keep[4 * b + 2], y1: X.keep[4 * b + 3] });
  X.threat(false, 0); X.banner(''); X.kills(0); X.mission(null);
  const w = innerWidth, h = innerHeight, gs = X.sight(), nearest = X.nearest();
  const arcs = [];
  // ord: the arc's place in the game's placement order (nearest first, stable among equals).
  const ord = []; for (let q = 0; q < I.n; q++) ord[I.order[q]] = q;
  for (let i = 0; i < I.n; i++) arcs.push({ ord: ord[i], a: I.a[i] * 180 / Math.PI, d: I.d[i], len: I.len[i], th: I.th[i], rr: I.rr[i], over: I.over ? I.over[i] : 0,
    host: I.host ? I.host[i] : -1, cnt: I.cnt ? I.cnt[i] : 1, behind: I.behind[i], col: I.col[i],
    lbl: I.lbl ? I.lbl[i] : 0, lx: I.lx ? I.lx[i] : NaN, ly: I.ly ? I.ly[i] : NaN });
  // Each enemy's screen point by three.js's own projection, and whether it is behind the jet.
  const fwd = new T.Vector3(0, 0, -1).applyQuaternion(j.quaternion);
  // Behind the camera, the direction in its frame, by worldToLocal (which inverts matrixWorld
  // afresh, where the HUD uses the cached matrixWorldInverse).
  const en = G.enemies.map(e => { const v = e.mesh.position.clone().project(cam), rel = e.mesh.position.clone().sub(j.position);
    const loc = cam.worldToLocal(e.mesh.position.clone());
    return { d: rel.length(), front: loc.z < -1, sx: (v.x * .5 + .5) * w, sy: (-v.y * .5 + .5) * h, camDir: Math.atan2(loc.x, loc.y) * 180 / Math.PI,
      behindJet: rel.dot(fwd) < 0, nearest: e === nearest }; });
  if (late) X.late(false);
  if (pose) X.unpose();
  return { arcs, en, strokes: rec.strokes, boxes: rec.boxes, labels: rec.labels, paints: rec.paints, keeps, R: I.R, gx: I.gx, gy: I.gy, ring: gs.ring, w, h, IND_GUN_RANGE: X.IND_GUN_RANGE, LOCK_RANGE: X.LOCK_RANGE };
}; });
await installSnap();
const snap = (c, render = false) => p.evaluate(([l, w, b, r, k, o, t, m]) => { window.__mission = m; try { return window.__x.snap(l, w, b, r, k, o, t); } finally { window.__mission = null; } }, [c.list, c.warn, c.banner, render, c.kills, c.pose || null, !!c.late, c.mission ?? null]);
async function place(list) { await snap({ list }); }
async function read() { return p.evaluate(() => { const X = window.__x, I = X.ind, gs = X.sight();
  const arcs = []; for (let i = 0; i < I.n; i++) arcs.push({ a: I.a[i] * 180 / Math.PI, rr: I.rr[i] });
  return { arcs, R: I.R, ring: gs.ring, h: innerHeight }; }); }

// No allocation in drawEnemyIndicators: a sampling heap profile over 20,000 calls with
// eight enemies placed, garbage included, after 20,000 calls to warm it up (until it is
// optimised, every number in it is boxed on the heap, which says nothing about play). It
// fails over 1 B a call on average, against 24 B or more for any object made each call. It
// profiles the whole function (and the arcs drawn on top) and a copy that stops before it
// draws, with two keep-out boxes set so that the placement tests them, each in a loop that
// calls nothing else, and counts everything in the profile; the instrument is checked on
// gunSight, which builds objects every call, in a profile of its own. --self-test-leak plants
// a Vector3 a call in both, and --self-test-leak-top one in the arcs drawn on top: each must
// fail.
// It runs first, before the recorder below wraps the HUD's context: with the recorder in
// place the indicators measured 25 B a call, and about 470 B a call once it had been removed
// again (measured; probably the call sites' feedback left megamorphic, which a review found
// was not dictionary mode or the context's shape alone, but has not shown directly).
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
const many = name => p.evaluate(n => { const X = window.__x; for (let i = 0; i < 20000; i++) X[n](); }, name);
// Everything in the profile, whichever function it is charged to: the loop calls only the
// indicators' code, and V8 charges what an inlined function allocates to the function it was
// inlined into (a leak planted in drawIndicatorsOnTop was charged to the loop itself, so a sum
// over the indicators' own functions missed most of it). The pseudo-entries, in parentheses,
// are not code, except "(anon)".
const sum = by => Object.entries(by).reduce((t, [k, v]) => t + (k[0] !== '(' || k === '(anon)' ? v : 0), 0);
// Three layouts: the eight-enemy case; eight on one bearing below the two boxes, which takes
// the fallbacks and draws a count; and four on a box (below).
// At 800x600 whatever sizes are asked for, so that the layouts are the same (at 640x360 the
// third has no arc on a box).
async function measure(list) {
  await p.setViewportSize({ width: 800, height: 600 }); await p.waitForTimeout(200);
  await place(list);
  await p.evaluate(() => window.__x.keepBoxes());
  await p.evaluate(() => window.__x.fixSight());
  for (const n of ['drawInd', 'noDraw', 'sight']) await many(n);
  const real = await profile(p, () => { const X = window.__x; for (let i = 0; i < 20000; i++) X.drawInd(); });
  const nd = await profile(p, () => { const X = window.__x; for (let i = 0; i < 20000; i++) X.noDraw(); });
  // The instrument check, on its own: gunSight builds objects every call.
  const sg = await profile(p, () => { const X = window.__x; for (let i = 0; i < 20000; i++) X.sight(); });
  return { own: sum(nd), sight: sg.gunSight || 0, drawn: sum(real) };
}
// One reading each, on the page as the layouts before it left it: no second look on a fresh
// page, which would lose an allocation that the page's history brings on (a review planted
// one). Some runs once read 12.5 B a call in the second layout, steady within the page, charged
// to indHalfWidth: a double returned from a call that is not inlined, boxed. The half-widths
// are an array now (TODO.md).
// The third layout is the labelbox case's contacts, four arcs with no room clear of the boxes,
// so that the arcs drawn on top are drawn and profiled (a review found the first two never
// took that branch); --self-test-leak-top plants a leak there, which it must catch.
const MEASURED = [['eight enemies', CASES.eight.list], ['eight on one bearing', CASES.stack.list], ['four on a box', CASES.labelbox.list]];
for (const [lname, list] of MEASURED) {
  const m = await measure(list);
  console.log(`sampled allocations, 20,000 calls, ${lname}: drawEnemyIndicators ${m.drawn} B, up to its drawing ${m.own} B; ` +
    `gunSight ${m.sight} B (instrument check)`);
  check(m.sight > 100000, 'the heap profile found little or no allocation in gunSight: the instrument does not work');
  check(m.own < 20000, `${lname}: drawEnemyIndicators allocates before it draws: ${(m.own / 20000).toFixed(1)} B a call`);
  check(m.drawn < 20000, `${lname}: drawEnemyIndicators allocates: ${(m.drawn / 20000).toFixed(1)} B a call`);
  if (lname === 'eight on one bearing') { const merged = await p.evaluate(() => { const I = window.__x.ind; let m = 0; for (let i = 0; i < I.n; i++) if (I.host && I.host[i] >= 0) m++; return m; });
    check(merged > 0, 'the allocation check\'s second layout merged no arcs, so it did not exercise the count'); }
  if (lname === 'four on a box') { const top = await p.evaluate(() => { const I = window.__x.ind; let m = 0; for (let i = 0; i < I.n; i++) if (I.over[i] & 2) m++; return m; });
    check(top > 0, 'the allocation check\'s third layout has no arc on a box, so it did not profile the arcs drawn on top'); }
}

// What the HUD draws, recorded from its context while window.__rec is set (see the header),
// and the warning arrows (see their check, below).
await p.evaluate(() => { const c = document.getElementById('hud-canvas').getContext('2d'); let T = [0, 0], A = 0, path = [], pb = null, nonArc = false, unb = false,
    subs = [], cur = null, home = null;
  window.__arrows = {}; window.__rec = null;
  const tr = c.translate.bind(c), ro = c.rotate.bind(c), mv = c.moveTo.bind(c), arc = c.arc.bind(c), fr = c.fillRect.bind(c), ft = c.fillText.bind(c),
    bp = c.beginPath.bind(c), st = c.stroke.bind(c), lt = c.lineTo.bind(c), rc = c.rect.bind(c), sr = c.strokeRect.bind(c), stx = c.strokeText.bind(c),
    cp = c.closePath.bind(c);
  // Every paint operation while recording, as the device-space box it can touch: its path's
  // points (an arc by its whole circle's box) or its rectangle or its text's ink, through the
  // transform in force, and a stroke's pen (see strokeBox). `ind` marks the indicators' own
  // strokes (round caps on a path of arcs alone) and count labels.
  // Shadows' blur is not counted (a review measured the HUD's glows as a faint tint past their
  // keep-outs, not cover); a shadow offset, a filter, or a compositing mode that changes pixels
  // outside the shape counts as the whole canvas.
  const ALL = { x0: -1e9, y0: -1e9, x1: 1e9, y1: 1e9 };
  const WIDE = new Set(['copy', 'source-in', 'source-out', 'destination-in', 'destination-atop']);
  const wide = () => WIDE.has(c.globalCompositeOperation) || (c.filter && c.filter !== 'none') || ((c.shadowOffsetX || c.shadowOffsetY) && c.shadowColor !== 'rgba(0, 0, 0, 0)');
  const dev = (x, y) => { const m = c.getTransform(); return [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]; };
  const grow = (b, x, y) => { const [X, Y] = dev(x, y); if (!b) return { x0: X, y0: Y, x1: X, y1: Y };
    b.x0 = Math.min(b.x0, X); b.y0 = Math.min(b.y0, Y); b.x1 = Math.max(b.x1, X); b.y1 = Math.max(b.y1, Y); return b; };
  // How far a pen of radius r in user space reaches in device space, across and down: a circle
  // through the transform is an ellipse, whose extents are these (a review found the root of
  // the determinant, the mean stretch, short under a non-uniform scale).
  const reach = r => { const m = c.getTransform(); return [r * Math.hypot(m.a, m.c), r * Math.hypot(m.b, m.d)]; };
  const paint = (what, b, e, ind) => { const R = window.__rec; if (!R || !b) return; if (wide()) b = ALL;
    const [ex, ey] = Array.isArray(e) ? e : [e, e];
    R.paints.push({ seq: R.seq = (R.seq || 0) + 1, what, x0: b.x0 - ex, y0: b.y0 - ey, x1: b.x1 + ex, y1: b.y1 + ey, ind: !!ind }); };
  const rectBox = (x, y, w, h) => { let b = null; for (const [px, py] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]) b = grow(b, px, py); return b; };
  // A text's ink, and its reference box: the ink and the advance box together across, and down
  // to the baseline at least. The game builds some keep-outs from advance widths and some from
  // fixed lines below a baseline, so a keep-out's padding is measured against this, which does
  // not depend on the font's side bearings or descents (they differ by platform; a review saw
  // the padding caps fail on macOS). With a maxWidth narrower than the text, the canvas
  // squeezes it towards x: the box is the text's both squeezed and not (a review drew text
  // squeezed out of its unsqueezed box). A maxWidth of 0 or less draws nothing.
  const textBox = (t, x, y, mw) => { const m = c.measureText(t), al = c.textAlign, ax = al === 'center' ? x - m.width / 2 : al === 'right' || al === 'end' ? x - m.width : x;
    if (mw !== undefined && !(mw > 0)) return null;
    const k = mw !== undefined && mw < m.width ? mw / m.width : 1, sq = v => [v, x + k * (v - x)];
    const ix = [...sq(x - m.actualBoundingBoxLeft), ...sq(x + m.actualBoundingBoxRight)], axs = [...sq(ax), ...sq(ax + m.width)];
    const ink = rectBox(Math.min(...ix), y - m.actualBoundingBoxAscent, Math.max(...ix) - Math.min(...ix), m.actualBoundingBoxAscent + m.actualBoundingBoxDescent);
    const adv = rectBox(Math.min(...axs), y, Math.max(...axs) - Math.min(...axs), 0);
    return { ...ink, rx0: Math.min(ink.x0, adv.x0), rx1: Math.max(ink.x1, adv.x1), ry1: Math.max(ink.y1, adv.y1), base: adv.y1 }; };
  // The path's subpaths, kept in device space as they are built: each straight part's
  // vertices, whether it is closed, and whether a curve joins it (then its joins are not worked
  // out). A stroke's box is the path's box grown by the pen, plus each miter's tip and each
  // square cap's corners, worked out in the space of the transform in force at the stroke, as
  // the canvas does. (A full width for any path with corners, as before, is short of a miter
  // at angles under 60 degrees.) A curved subpath with any join (a curve after another
  // segment, or closed) has its miters taken at their limit.
  const sub = (X, Y) => { cur = { pts: [[X, Y]], closed: false, curved: false, straight: false }; subs.push(cur); };
  const at = (x, y) => { const [X, Y] = dev(x, y); if (!cur) sub(...(home || [X, Y])); return [X, Y]; };
  // A curve; an arc or ellipse begins with a line from the point before it, if there is one.
  // A curve that follows a segment of any kind meets it at a join, which a miter can spike as
  // sharply as two lines' (a review drew a V of two quadratic curves), so its subpath is marked
  // as joined (`straight`) whether or not a line comes between them.
  const curve = (x, y, line) => { const had = !!cur, seg = had && (cur.curved || cur.pts.length > 1); at(x, y);
    if ((had && line) || seg) cur.straight = true; cur.curved = true; nonArc = true; };
  const strokeBox = (b, list) => { if (!b) return null; const m = c.getTransform(), hw = c.lineWidth / 2, [ex, ey] = reach(hw);
    const o = { x0: b.x0 - ex, y0: b.y0 - ey, x1: b.x1 + ex, y1: b.y1 + ey }, add = (x, y) => { const X = m.a * x + m.c * y + m.e, Y = m.b * x + m.d * y + m.f;
      o.x0 = Math.min(o.x0, X); o.y0 = Math.min(o.y0, Y); o.x1 = Math.max(o.x1, X); o.y1 = Math.max(o.y1, Y); };
    const inv = m.inverse(), miter = c.lineJoin === 'miter', lim = c.miterLimit, square = c.lineCap === 'square';
    for (const s of list) {
      if (s.curved) { const k = Math.max(s.straight && miter ? lim : 1, square ? Math.SQRT2 : 1);
        if (k > 1) { o.x0 = Math.min(o.x0, b.x0 - k * ex); o.y0 = Math.min(o.y0, b.y0 - k * ey); o.x1 = Math.max(o.x1, b.x1 + k * ex); o.y1 = Math.max(o.y1, b.y1 + k * ey); }
        continue; }
      const U = []; for (const [X, Y] of s.pts) { const u = [inv.a * X + inv.c * Y + inv.e, inv.b * X + inv.d * Y + inv.f];
        if (!U.length || Math.hypot(u[0] - U[U.length - 1][0], u[1] - U[U.length - 1][1]) > 1e-9) U.push(u); }
      if (s.closed && U.length > 2 && Math.hypot(U[0][0] - U[U.length - 1][0], U[0][1] - U[U.length - 1][1]) <= 1e-9) U.pop();
      const n = U.length;
      if (n < 2) { if (square && s.straight) for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) add(U[0][0] + dx * hw, U[0][1] + dy * hw); continue; }
      const nv = (p, q) => { const dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy); return [dx / l, dy / l]; };
      if (miter) for (let i = 0; i < n; i++) { if (!s.closed && (i === 0 || i === n - 1)) continue;
        if (n === 2 && s.closed) continue;
        const V = U[i], u = nv(V, U[(i - 1 + n) % n]), v = nv(V, U[(i + 1) % n]), dot = Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1]));
        const th = Math.acos(dot); if (th > Math.PI - 1e-9 || th < 1e-9) continue;
        const ratio = 1 / Math.sin(th / 2); if (ratio > lim) continue;
        const bx = -(u[0] + v[0]), by = -(u[1] + v[1]), bl = Math.hypot(bx, by); add(V[0] + bx / bl * hw * ratio, V[1] + by / bl * hw * ratio); }
      if (square && !s.closed) for (const [E, F] of [[U[0], U[1]], [U[n - 1], U[n - 2]]]) { const d = nv(F, E);
        for (const sg of [1, -1]) add(E[0] + d[0] * hw - sg * d[1] * hw, E[1] + d[1] * hw + sg * d[0] * hw); }
    }
    return o; };
  c.lineTo = (x, y) => { if (window.__rec) { pb = grow(pb, x, y); const P = at(x, y); cur.pts.push(P); cur.straight = true; nonArc = true; } lt(x, y); };
  // Closing a curved subpath joins its end to its start, by a line if they differ and at the
  // start point either way: two joins a miter can spike (a review closed one curve this way).
  c.closePath = () => { if (window.__rec && cur) { cur.closed = true; if (cur.curved) cur.straight = true; home = cur.pts[0]; cur = null; } cp(); };
  // The other path operations, so that no part of a path is left out of its box: the curves by
  // their control points (a curve lies inside them), an ellipse by the square round its larger
  // radius (all four corners, so that a turn of the transform cannot flatten it, as a review
  // found with two), a rounded rectangle by its rectangle. arcTo, a passed Path2D, an image,
  // pixels put directly and reset() are not worked out: each is recorded as covering the whole
  // canvas, so one painted after the arcs fails the containment check rather than going unseen
  // (a review filled a Path2D over the arcs, which the recorder did not see). clearRect erases
  // what is under it, an arc included, so it counts as a paint; reset() clears everything.
  const wrap = (name, f) => { if (!c[name]) return; const o = c[name].bind(c); c[name] = (...a) => { if (window.__rec) f(...a); return o(...a); }; };
  wrap('ellipse', (x, y, rx, ry) => { const m = Math.max(Math.abs(rx), Math.abs(ry)); pb = grow(grow(grow(grow(pb, x - m, y - m), x + m, y - m), x - m, y + m), x + m, y + m); curve(x, y, true); });
  wrap('quadraticCurveTo', (a, b, x, y) => { pb = grow(grow(pb, a, b), x, y); curve(x, y); });
  wrap('bezierCurveTo', (a, b, d, e, x, y) => { pb = grow(grow(grow(pb, a, b), d, e), x, y); curve(x, y); });
  wrap('roundRect', (x, y, w, h) => { pb = grow(grow(grow(grow(pb, x, y), x + w, y), x, y + h), x + w, y + h); cur = null; home = null; sub(...dev(x, y)); cur.curved = cur.straight = true; cur = null; home = dev(x, y); nonArc = true; });
  wrap('arcTo', () => { unb = true; nonArc = true; });
  wrap('clearRect', (x, y, w, h) => paint('clearRect', rectBox(x, y, w, h), 0));
  wrap('drawImage', () => paint('drawImage', ALL, 0));
  wrap('putImageData', () => paint('putImageData', ALL, 0));
  wrap('drawFocusIfNeeded', () => paint('drawFocusIfNeeded', ALL, 0));
  wrap('reset', () => { path = []; pb = null; nonArc = false; unb = false; subs = []; cur = null; home = null; paint('reset', ALL, 0); });
  c.rect = (x, y, w, h) => { if (window.__rec) { pb = grow(grow(grow(grow(pb, x, y), x + w, y), x, y + h), x + w, y + h);
      cur = null; home = null; sub(...dev(x, y)); for (const [px, py] of [[x + w, y], [x + w, y + h], [x, y + h]]) cur.pts.push(dev(px, py));
      cur.closed = cur.straight = true; cur = null; home = dev(x, y); nonArc = true; } rc(x, y, w, h); };
  c.strokeRect = (x, y, w, h) => { const R = window.__rec;
    if (R) { const one = { pts: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([px, py]) => dev(px, py)), closed: true, curved: false, straight: true };
      const b = strokeBox(rectBox(x, y, w, h), [one]); paint('strokeRect', b, 0); }
    sr(x, y, w, h); };
  // Text's outline: its glyphs have corners, so with a miter join it is taken at the limit.
  // A count's outline is kept, with its style, to be matched with its fill (see c.fillText).
  c.strokeText = (t, x, y, mw) => { const R = window.__rec;
    if (R) { const b = textBox(t, x, y, mw), e = reach(c.lineWidth / 2 * (c.lineJoin === 'miter' ? Math.max(1, c.miterLimit) : 1)), cnt = /^×\d+$/.test(t);
      paint('strokeText ' + t, b, e, cnt);
      if (cnt && b) (R.outlines ||= []).push({ seq: R.seq, t, x, y, col: c.strokeStyle, alpha: c.globalAlpha, lw: c.lineWidth, x0: b.x0 - e[0], y0: b.y0 - e[1], x1: b.x1 + e[0], y1: b.y1 + e[1] }); }
    stx(t, x, y, mw); };
  // The arrows are drawn as translate(cx,cy); rotate(a); moveTo(0,-tip), with the tip at
  // -78 for the missile arrow and -55 for INCOMING's chevron; what is recorded is the
  // rotation in force and the point it turns about when that moveTo is made. A change to how
  // the HUD draws them (a different tip, a rotation folded into the coordinates) shows up
  // here as "no arrow drawn", not as a pass.
  c.translate = (x, y) => { T = [x, y]; tr(x, y); }; c.rotate = a => { A = a; ro(a); };
  c.moveTo = (x, y) => { if (x === 0 && (y === -78 || y === -55)) { window.__arrows[y] = { a: A * 180 / Math.PI, ox: T[0], oy: T[1] };
      // Each arrow's box, for the layout checks: its three corners (the missile arrow is a
      // filled triangle to (+-9,-62), the chevron two 3 px strokes to (+-6,-43)) turned by A
      // about T, and the stroke's half-width.
      const R = window.__rec, what = y === -78 ? 'the missile arrow' : "INCOMING's chevron";
      // (The chevron's two strokes each start at its tip: one box.)
      if (R && !R.boxes.some(b => b.what === what)) { const [half, base, pad] = y === -78 ? [9, 62, 0] : [6, 43, 1.5], sn = Math.sin(A), cs = Math.cos(A);
        const xs = [], ys = []; for (const [px, py] of [[0, y], [-half, -base], [half, -base]]) { xs.push(T[0] + px * cs - py * sn); ys.push(T[1] + px * sn + py * cs); }
        R.boxes.push({ seq: R.seq = (R.seq || 0) + 1, x0: Math.min(...xs) - pad, y0: Math.min(...ys) - pad, x1: Math.max(...xs) + pad, y1: Math.max(...ys) + pad, what }); } }
    if (window.__rec) { pb = grow(pb, x, y); cur = null; home = null; sub(...dev(x, y)); nonArc = true; }
    mv(x, y); };
  // Strokes as they reach the canvas: the arcs in the path when stroke() is called, with the
  // style then in force. Only the indicators stroke with round caps; each is a dark band
  // (#001018, the widest stroke) followed by its arc in colour, one solid or two thin lines.
  // A stroke is the indicators' only if it has round caps and its path is arcs alone: a
  // round-capped line was let through the checks on the HUD's own paints (a review).
  c.beginPath = () => { path = []; pb = null; nonArc = false; unb = false; subs = []; cur = null; home = null; bp(); };
  c.arc = (x, y, r, a0, a1, ccw) => { path.push({ x, y, r, a0, a1 });
    if (window.__rec) { pb = grow(grow(grow(grow(pb, x - r, y - r), x + r, y - r), x - r, y + r), x + r, y + r);
      if (cur) { cur.curved = cur.straight = true; nonArc = true; } else { sub(...dev(x + r * Math.cos(a0), y + r * Math.sin(a0))); cur.curved = true; } }
    arc(x, y, r, a0, a1, ccw); };
  c.stroke = (...a) => { const R = window.__rec, P = a[0] instanceof Path2D;
    if (R && P) paint('stroke(Path2D)', ALL, 0);
    else if (R && unb) paint('stroke with arcTo', ALL, 0);
    else if (R) { const ind = c.lineCap === 'round' && path.length > 0 && !nonArc;
      if (ind) for (const q of path) R.strokes.push({ seq: R.seq = (R.seq || 0) + 1, ...q, lw: c.lineWidth, col: c.strokeStyle, alpha: c.globalAlpha });
      paint('stroke', strokeBox(pb, subs), 0, ind); }
    st(...a); };
  // The warnings' boxes: INCOMING 130x28, MISSILE 180x44.
  // (On a phone the second is 26 tall, the tape narrower, the panels 150x56 and 150x36.)
  // The heading tape, 300x24, and the caret below it to 6 px under its box. The corner panels'
  // backgrounds, 190x140 and 190x106 in their own units, through the transform in force.
  c.fillRect = (x, y, w, h) => { const R = window.__rec;
    if (R) paint('fillRect', rectBox(x, y, w, h), 0);
    if (R && ((w === 130 && h === 28) || (w === 180 && h === (window.__phone ? 26 : 44)))) R.boxes.push({ seq: R.seq = (R.seq || 0) + 1, x0: x, y0: y, x1: x + w, y1: y + h, what: w === 130 ? 'INCOMING' : 'MISSILE' });
    if (R && h === 24 && (w === 300 || (window.__phone && y === 8 + (parseFloat(getComputedStyle(document.getElementById('touch')).paddingTop) || 0)))) R.boxes.push({ seq: R.seq = (R.seq || 0) + 1, x0: x, y0: y, x1: x + w, y1: y + h + 6, what: 'heading tape' });
    const panel = { '190x140': 'flight panel', '190x106': 'combat panel', '262x82': 'mission panel', '262x44': 'mission panel', ...(window.__phone && { '150x56': 'flight panel', '150x36': 'combat panel', '262x94': 'mission panel', '262x56': 'mission panel' }) }[`${w}x${h}`];
    if (R && panel) { const b = rectBox(x, y, w, h); R.boxes.push({ seq: R.seq = (R.seq || 0) + 1, x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1, what: panel }); }
    fr(x, y, w, h); };
  // The radar's disc: the HUD's only filled circle of radius 87.
  const fl = c.fill.bind(c);
  c.fill = (...a) => { const R = window.__rec, P = a[0] instanceof Path2D;
    if (R) paint(P ? 'fill(Path2D)' : unb ? 'fill with arcTo' : 'fill', P || unb ? ALL : pb, 0);
    if (R && !P) for (const q of path) if ((window.__phone ? q.r > 30 && q.r < 50 : q.r === 87) && q.a1 - q.a0 >= 2 * Math.PI - 1e-9) R.boxes.push({ seq: R.seq = (R.seq || 0) + 1, x0: q.x - q.r, y0: q.y - q.r, x1: q.x + q.r, y1: q.y + q.r, what: 'radar' });
    fl(...a); };
  // Text to keep clear of, as measured in the font it is drawn in and where it is drawn.
  c.fillText = (t, x, y, mw) => { const R = window.__rec, b = R ? textBox(t, x, y, mw) : null;
    if (R) paint('fillText ' + t, b, 0, /^×\d+$/.test(t));
    // The count beside an arc that stands for more than one contact: its fill, with its colour
    // and alpha, and its extent, the fill's ink and the outline stroked round it before (as
    // recorded, so a miter's spikes are in it), to be checked against the arc it counts.
    if (R && b && /^×\d+$/.test(t)) { const O = (R.outlines || []).filter(o => o.t === t && o.x === x && o.y === y).pop();
      R.labels.push({ seq: R.seq, n: +t.slice(1), x, y, col: c.fillStyle, alpha: c.globalAlpha, outline: O || null,
        x0: Math.min(b.x0, O ? O.x0 : Infinity), y0: Math.min(b.y0, O ? O.y0 : Infinity), x1: Math.max(b.x1, O ? O.x1 : -Infinity), y1: Math.max(b.y1, O ? O.y1 : -Infinity) }); }
    if (R && b && window.__glassText) R.boxes.push({ seq: R.seq = (R.seq || 0) + 1, ...b, what: `glass "${t}"`, glass: true });
    // The banner's lines, by their font (its title is the HUD's only 36 px text) or their
    // text, and the kill notifications' (ENEMY DESTROYED, then the score and the rack).
    // And the texts drawn after the indicators that come and go: HULL CRITICAL, PULL UP and
    // the volume toast.
    if (R && ((window.__phone ? /\b22px/ : /\b36px/).test(c.font) || /HOSTILES INBOUND|^MORE BOMBERS, WITH ESCORT$|HULL REPAIRED|^ENEMY DESTROYED$|^\+\d+( MSL)?$|^RACK FULL$|^WARNING: HULL CRITICAL$|^PULL UP$|^AUDIO MUTED$|^VOLUME \[|^2 km$/.test(t)))
      R.boxes.push({ seq: R.seq = (R.seq || 0) + 1, ...textBox(t, x, y), what: `"${t}"` });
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
// How far a band's edge is from the nearest of some rectangles (negative: inside one). Its
// centre line is sampled every half pixel, so this reads at most 0.25 px over the truth.
const rectGap = (P, rects) => { let m = Infinity; for (const x of rects) for (const [px, py] of along(P)) m = Math.min(m, toRect(x, px, py)); return m - P.lw / 2; };

// The game's clash rule, as a contract on what was drawn: two bands clash only if they are
// closer across the ring than their half-widths plus 1 px, and closer along it, at the
// smaller radius, than their half-widths plus 2 px between their ends. `slack` widens it, so
// that rounding cannot tip a comparison either way.
function clashes(P, Q, slack) {
  const S = P.lw / 2 + Q.lw / 2;
  if (Math.abs(P.r - Q.r) >= S + 1 + slack) return false;
  let da = Math.abs((P.a0 + P.a1) / 2 - (Q.a0 + Q.a1) / 2) % (2 * Math.PI); if (da > Math.PI) da = 2 * Math.PI - da;
  return (da - (P.a1 - P.a0) / 2 - (Q.a1 - Q.a0) / 2) * Math.min(P.r, Q.r) < S + 2 + slack;
}

// How far a band is inside the w by h screen (negative: past its edge), by the same sampling.
const edgeGap = (P, w, h) => { let m = Infinity; for (const [px, py] of along(P)) m = Math.min(m, px, py, w - px, h - py); return m - P.lw / 2; };

// A report of no room, checked against the radii the game may use: outside the gun ring of
// radius gr and its ticks, the ring or the ticks' edge, three steps out 7 px apart, then in
// 2 px steps to the ticks; and when the ticks' edge has grown past R, just inside its line and
// three steps in 7 px apart, down to 40 px. The game takes the first on the screen and clear
// of the boxes and the nearer arcs (which are placed first); failing that, the first on the
// screen and clear of the boxes; then the first on the screen and clear of the arcs; then the
// first on the screen; then the ring. So no radius may be surely in a better tier than the
// one the game reports. Surely, by these margins: a band 2 px clear of every one of the game's
// own keep-out rectangles, which its box test must accept (it asks for 1 px plus at most
// 0.75 px for its sampling, and this measure errs by at most 0.25 px); no clash with a nearer
// arc under the rule above by 0.01 px; 0.25 px inside the screen. And the other way: where the
// arc was put, it must be on what it says by the same margins. Returns what is wrong.
function noRoom(b, B, keeps, gr, R, w, h) {
  const out = [], W = b.lw / 2, lo = gr + 17 + W, base = Math.max(R, lo), cands = [];
  for (let k = 0; k < 4; k++) cands.push(base + 7 * k); for (let m = 1; m <= Math.floor((base - lo) / 2); m++) cands.push(base - 2 * m);
  // Inside the gun ring, every 7 px down to 40 px: the radii the game is documented to try, so
  // a game that stops short of them is caught here (one did, a review found).
  if (lo > R) { const top = Math.min(R, gr - 4 - W); for (let k = 0; top - 7 * k >= 40; k++) cands.push(top - 7 * k); }
  const half = (b.a1 - b.a0) / 2, mid = (b.a0 + b.a1) / 2, at = rc => ({ ...b, r: rc, a0: mid - half * b.r / rc, a1: mid + half * b.r / rc });
  // The arcs placed before this one, in the game's order (by distance, and among equal
  // distances the order they were found in: a review found three at one range judged wrongly).
  const nearer = B.filter(o => o.ord < b.ord);
  const tier = P => { const onS = edgeGap(P, w, h) >= .25, boxF = rectGap(P, keeps) >= 2, arcF = nearer.every(o => !clashes(P, o, .01));
    return onS && boxF && arcF ? 0 : onS && boxF ? 1 : onS && arcF ? 2 : onS ? 3 : 4; };
  const told = b.over & 4 ? 4 : b.over;
  const better = cands.find(rc => tier(at(rc)) < told);
  if (better !== undefined) out.push(`reports ${['', 'no room clear of the arcs', 'no room clear of the boxes', 'no room clear of either', 'no room on the screen'][told]}, but ${better.toFixed(1)} px is surely ${['clear of everything', 'on the screen and clear of the boxes', 'on the screen and clear of the arcs', 'on the screen'][tier(at(better))]}`);
  if ((b.over & 2) && !(rectGap(b, keeps) < 2)) out.push(`says it is on a box, but is ${rectGap(b, keeps).toFixed(2)} px from the nearest`);
  if ((b.over & 1) && !nearer.some(o => clashes(b, o, .01))) out.push('says it is on another arc, but clashes with none placed before it');
  if ((b.over & 4) && !(edgeGap(b, w, h) < .25)) out.push(`says it reaches past the screen's edge, but is ${edgeGap(b, w, h).toFixed(2)} px inside it`);
  return out;
}

// What a count label's rectangle L is on, as the game's bits: 1 an arc's band (within arcM
// px), 2 one of rects (closer than rectM px both ways), 4 the gun sight (closer than ringM to
// its ring of radius gr about (cx,cy), or inside it unless `inner`, when its arc is drawn
// inside it; or closer than tickM to one of its four ticks, which run from gr+4 to gr+16 px
// out at the compass points), 8 the edge of the w by h screen.
function labelOn(L, B, rects, rectM, arcM, gr, ringM, tickM, cx, cy, w, h, inner, prior, labelM) {
  let m = 0;
  if (B.some(b => { for (const [px, py] of along(b)) if (toRect(L, px, py) < b.lw / 2 + arcM) return true; return false; })) m |= 1;
  if (rects.some(k => L.x1 > k.x0 - rectM && L.x0 < k.x1 + rectM && L.y1 > k.y0 - rectM && L.y0 < k.y1 + rectM)) m |= 2;
  const ticks = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => { const a = gr + 4, b = gr + 16;
    return { x0: cx + Math.min(dx * a, dx * b), x1: cx + Math.max(dx * a, dx * b), y0: cy + Math.min(dy * a, dy * b), y1: cy + Math.max(dy * a, dy * b) }; });
  // The gap between two rectangles, the larger of the two axes' (as the game tests a tick: a
  // segment, as a flat rectangle, grown by the margin each way).
  const rr = (P, Q) => Math.max(P.x0 - Q.x1, 0, Q.x0 - P.x1, P.y0 - Q.y1, Q.y0 - P.y1);
  const far = Math.hypot(Math.max(Math.abs(L.x0 - cx), Math.abs(L.x1 - cx)), Math.max(Math.abs(L.y0 - cy), Math.abs(L.y1 - cy)));
  if ((toRect(L, cx, cy) < gr + ringM && (!inner || far > gr - ringM)) || ticks.some(t => rr(L, t) < tickM)) m |= 4;
  if (L.x0 < 0 || L.y0 < 0 || L.x1 > w || L.y1 > h) m |= 8;
  if (prior.some(k => L.x1 > k.x0 - labelM && L.x0 < k.x1 + labelM && L.y1 > k.y0 - labelM && L.y0 < k.y1 + labelM)) m |= 16;
  return m;
}
const ON = m => ['an arc', 'a box', 'the gun sight', 'the screen edge', 'another count'].filter((_, k) => m & (1 << k)).join(' and ');

// Layout totals across every case and the sweep: arcs drawn, and of them how many the game
// said had no room (on another arc, on a box) and how many were found touching.
const tot = { arcs: 0, over1: 0, over2: 0, onBox: 0, onArc: 0 };
// What a keep-out rectangle stands for, from the kinds of thing it holds, and how far past
// their bounding box each kind's rectangle may reach (left, top, right, bottom, in px).
const keepKind = held => [...new Set(held.map(x => /^(INCOMING|MISSILE)$/.test(x.what) ? 'warning' : /arrow|chevron/.test(x.what) ? 'arrow'
  : /^"(WAVE|\d+ HOSTILES|\+25 HULL|SHIELD|MORE BOMBERS)/.test(x.what) ? 'banner' : /^"(ENEMY|\+\d+( MSL)?"$|RACK)/.test(x.what) ? 'notification'
  : x.what === 'heading tape' ? 'tape' : /^radar$|^"2 km"$/.test(x.what) ? 'radar'
  : x.glass ? (/^glass "\d\d"$/.test(x.what) ? 'heading' : 'glass') : / panel$/.test(x.what) ? 'panel' : /^"(WARNING: HULL|PULL UP|AUDIO MUTED|VOLUME \[)/.test(x.what) ? 'text' : 'other: ' + x.what))].sort().join('+');
// The game's padding, plus 0.5 px: the warnings' boxes are their fillRects; the arrows' boxes
// are padded 1 px; the tape's rectangle is 1 px round the tape and its caret; the radar's is
// 3 px round its disc, which everything it draws is inside;
// the banner's lines are padded 3 px, the notifications' 2 px, and the late texts' 2 px; the
// panels' rectangles are the panels. Text is measured by its reference box (the recorder's
// textBox), and the banner's and notifications' rectangles, which the game centres, about the
// screen's centre: so none of these depends on the font's side bearings or descents, which
// differ by platform (a review saw macOS fail the caps measured here on Linux).
const KEEP_PAD = { warning: [.5, .5, .5, .5], arrow: [1.5, 1.5, 1.5, 1.5], tape: [1.5, 1.5, 1.5, 1.5], radar: [3.5, 3.5, 3.5, 3.5],
  banner: [3.5, 3.5, 3.5, 3.5], notification: [2.5, 2.5, 2.5, 2.5], 'banner+notification': [3.5, 3.5, 3.5, 3.5], panel: [.5, .5, .5, .5], text: [2.5, 2.5, 2.5, 2.5] };
// The blocks on the cockpit's glass, which grow with the window, in the glass's own units (a
// 514th of the screen's pixels per unit of tangent): the heading's, to the end of its ticks and
// under its caret, and the rest, to the boxes round the speed and altitude and a longer number.
const GLASS_PAD = { heading: [40, 4, 40, 24], glass: [8, 4, 9, 6] };
const CENTRED = new Set(['banner', 'notification', 'banner+notification']);
const keepSeen = {};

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
  // the game's `over`, and to the strokes drawn over it, which must be its arc in colour.
  const bands = [];
  for (const st of r.strokes) { if (st.col === '#001018') bands.push({ ...st, fg: [] }); else if (bands.length) bands[bands.length - 1].fg.push(st); }
  if (!check(bands.length === r.arcs.length, `${tag}: ${bands.length} bands drawn for ${r.arcs.length} arcs`)) return;
  // One to one: arcs merged onto another share its angle and radius, so also by the band's
  // width, which grows as the enemy closes, and never an arc already taken.
  const taken = new Set();
  const B = bands.map(b => { const mid = ((b.a0 + b.a1) / 2 + Math.PI / 2) * 180 / Math.PI;
    const k = r.arcs.findIndex((a, i) => !taken.has(i) && angDiff(a.a, mid) < .01 && Math.abs(a.rr - b.r) < .01 && Math.abs(a.th + (a.behind ? 4.5 : 3) - b.lw) < .01), a = r.arcs[k];
    if (k >= 0) taken.add(k);
    check(!!a, `${tag}: a band at ${mid.toFixed(1)}°, ${b.r.toFixed(1)} px matches no arc`);
    return { ...b, mid, k, d: a ? a.d : 0, ord: a ? a.ord : -1, over: a ? a.over : 0, host: a ? a.host : -1, cnt: a ? a.cnt : 1 }; });
  // Draw order, from every paint operation the HUD made. An arc the game reports on a box is
  // drawn on top (the owner's choice; under the box it was hidden or faint): nothing but the
  // indicators' own strokes may be painted after its first stroke, however the box is drawn
  // (a review redrew one in two halves after it, which a check on the boxes alone missed).
  // Every other arc is drawn whole before the first box. And everything painted after the
  // first arc, other than the indicators, must lie inside one of the game's keep-out
  // rectangles, so that an arc clear of them is clear of all of it (a review found the
  // combat panel's hull bar painted over an arc, the panel not being one).
  // (The text on the cockpit's glass is under the arcs, so it is not counted here.)
  { const firstBox = Math.min(Infinity, ...r.boxes.filter(x => !x.glass).map(x => x.seq));
    for (const b of B) { const first = Math.min(b.seq, ...b.fg.map(f => f.seq)), last = Math.max(b.seq, ...b.fg.map(f => f.seq));
      if (b.over & 2) { const after = r.paints.filter(o => o.seq > first && !o.ind);
        check(!after.length, `${tag}: the arc at ${b.mid.toFixed(0)}°, ${b.r.toFixed(0)} px is on a box, and ${after.length} paint operations come after it (${after.slice(0, 3).map(o => o.what).join(', ')})`); }
      else check(last < firstBox, `${tag}: the arc at ${b.mid.toFixed(0)}°, ${b.r.toFixed(0)} px is clear of the boxes but drawn (in part) after one`); }
    // The count labels are drawn last of all, over their arcs and over a box they could not
    // keep off (a review found one under MISSILE's box, invisible, while its arcs were on top):
    // both parts of each, its outline and its fill, after every other paint, the arcs' strokes
    // included (a review drew the counts before the arcs on top, and the outline alone early,
    // and the check, on the fill against the HUD's other paints, passed both).
    const isCount = o => /^(strokeText|fillText) \u00d7\d+$/.test(o.what), others = r.paints.filter(o => !isCount(o));
    const lastOther = others.reduce((m, o) => o.seq > m.seq ? o : m, { seq: 0, what: 'nothing' });
    for (const o of r.paints) if (isCount(o)) check(o.seq > lastOther.seq, `${tag}: ${o.what} at (${((o.x0 + o.x1) / 2).toFixed(0)}, ${((o.y0 + o.y1) / 2).toFixed(0)}) is painted before ${lastOther.what}, so under it`);
    const start = Math.min(Infinity, ...r.strokes.map(x => x.seq));
    for (const o of r.paints) { if (o.seq < start || o.ind || o.x1 < 0 || o.y1 < 0 || o.x0 > r.w || o.y0 > r.h) continue;
      check(r.keeps.some(k => o.x0 >= k.x0 - .5 && o.y0 >= k.y0 - .5 && o.x1 <= k.x1 + .5 && o.y1 <= k.y1 + .5),
        `${tag}: ${o.what} at (${o.x0.toFixed(1)}, ${o.y0.toFixed(1)})-(${o.x1.toFixed(1)}, ${o.y1.toFixed(1)}) is painted after the arcs and is in no keep-out rectangle`); } }
  // Colour and hollowness from the strokes, for each enemy's arc.
  r.en.forEach((e, k) => { const ai = r.arcs.findIndex(a => Math.abs(a.d - e.d) < 0.5); if (ai < 0) return;
    const b = B.find(b => b.k === ai); if (!b) return;
    const col = e.d < r.IND_GUN_RANGE ? '#ff3b30' : e.d < r.LOCK_RANGE ? '#ffd21f' : '#d2d8de';
    check(b.fg.length > 0 && b.fg.every(f => f.col === col && f.alpha > .5), `${tag}: enemy ${k} at ${e.d.toFixed(0)} m: strokes over its band ${b.fg.map(f => f.col + '@' + f.alpha).join(' ') || 'none'}, expected ${col}`);
    const same = f => Math.abs(f.a0 - b.a0) < 1e-6 && Math.abs(f.a1 - b.a1) < 1e-6 && f.x === b.x && f.y === b.y;
    if (e.behindJet) check(b.fg.length === 2 && b.fg.every(same) && Math.abs(b.fg[0].r - b.fg[1].r) > b.fg[0].lw + 1 && b.fg.every(f => Math.abs(f.r - b.r) + f.lw / 2 <= b.lw / 2),
      `${tag}: enemy ${k} is behind the jet but its arc is not two thin lines inside its band`);
    else check(b.fg.length === 1 && same(b.fg[0]) && Math.abs(b.fg[0].r - b.r) < 1e-6 && b.fg[0].lw >= 2 && b.fg[0].lw < b.lw,
      `${tag}: enemy ${k} is in front of the jet but its arc is not one solid line on its band`); });
  tot.arcs += B.length; for (const b of B) { if (b.over & 1) tot.over1++; if (b.over & 2) tot.over2++; }
  // (Only at the three default sizes, which the cases were written for: on a smaller screen,
  // 640x360 above all, most of them run out of room, and noRoom judges those reports as it
  // does any other.)
  if (!CROWDED.has(name.split(' ')[0]) && !name.startsWith('sweep') && DEFAULT_SIZES.has(size)) check(B.every(b => !b.over), `${tag}: an arc reports no room in a case with room for all: ${B.filter(b => b.over).map(b => b.mid.toFixed(0) + '°!' + b.over).join(' ')}`);
  const ticks = Math.max(r.ring, 3) + 16;
  const dist = (P, Q) => { let m = Infinity; for (const [px, py] of along(P)) m = Math.min(m, toArc(Q, px, py)); return m; };
  for (const b of B) {
    // Outside the gun ring's ticks, which end 16 px out (the ring is drawn at least 3 px); or,
    // once the gun ring has grown past the indicators' ring, inside its line (1.25 px wide).
    const gr = Math.max(r.ring, 3), inside = b.r + b.lw / 2 < gr - 1.25 && gr + 17 + b.lw / 2 > r.R;
    check(b.r - b.lw / 2 > ticks || inside, `${tag}: the arc at ${b.mid.toFixed(0)}° (${(b.r - b.lw / 2).toFixed(1)} to ${(b.r + b.lw / 2).toFixed(1)} px) reaches the gun ring or its ticks (${gr.toFixed(1)} to ${ticks.toFixed(1)} px)`);
    // On the screen, unless the game says it is not.
    if (edgeGap(b, r.w, r.h) < 0) check(b.over & 4, `${tag}: the arc at ${b.mid.toFixed(0)}°, ${b.r.toFixed(0)} px reaches past the screen's edge (${(-edgeGap(b, r.w, r.h)).toFixed(1)} px)`);
    let on = false;
    for (const x of r.boxes) { let m = Infinity; for (const [px, py] of along(b)) m = Math.min(m, toRect(x, px, py));
      if (m < b.lw / 2) { on = true;
        check(b.over & 2, `${tag}: the arc at ${b.mid.toFixed(0)}°, ${b.r.toFixed(0)} px is on ${x.what}'s box (${(b.lw / 2 - m).toFixed(1)} px in)`); } }
    if (on) tot.onBox++;
    if (b.over) for (const f of noRoom(b, B, r.keeps, Math.max(r.ring, 3), r.R, r.w, r.h)) check(false, `${tag}: the arc at ${b.mid.toFixed(0)}°, ${b.r.toFixed(0)} px ${f}`);
  }
  // The game's keep-out rectangles must cover what they stand for: every warning box, arrow
  // and line of text drawn on screen, as recorded.
  for (const x of r.boxes) { if (x.y1 < 0 || x.y0 > r.h || x.x1 < 0 || x.x0 > r.w) continue;
    check(r.keeps.some(k => x.x0 >= k.x0 - .5 && x.y0 >= k.y0 - .5 && x.x1 <= k.x1 + .5 && x.y1 <= k.y1 + .5),
      `${tag}: ${x.what} at (${x.x0.toFixed(0)}, ${x.y0.toFixed(0)})-(${x.x1.toFixed(0)}, ${x.y1.toFixed(0)}) is in no keep-out rectangle`); }
  // And no bigger than what they stand for: a rectangle the game made too large would let it
  // report no room where there is some, and noRoom above takes the game's rectangles as given.
  // Each must hold something drawn, and reach past the bounding box of what it holds by no more
  // than the padding the game gives that kind of thing (KEEP_PAD, measured).
  for (const k of r.keeps) { const held = r.boxes.filter(x => x.x0 >= k.x0 - .5 && x.y0 >= k.y0 - .5 && x.x1 <= k.x1 + .5 && x.y1 <= k.y1 + .5);
    if (!check(held.length, `${tag}: the keep-out rectangle (${k.x0.toFixed(0)}, ${k.y0.toFixed(0)})-(${k.x1.toFixed(0)}, ${k.y1.toFixed(0)}) holds nothing drawn`)) continue;
    // A rectangle holding things of several kinds (at 640x360 the radar's takes in the
    // warnings' boxes and arrows) may reach as far as the most generous of them, side by side
    // (a review found every such rectangle failing with no excess at all).
    const kind = keepKind(held), kinds = kind.split('+'), gk = Math.max(r.h / 2 / Math.tan(35 * Math.PI / 180), 0) / 514,
      pad = kinds.some(k => GLASS_PAD[k]) ? [0, 1, 2, 3].map(i => Math.max(...kinds.map(k => (GLASS_PAD[k] || KEEP_PAD[k])[i] * (GLASS_PAD[k] ? gk : 1)))) : KEEP_PAD[kind] || (kinds.every(k => KEEP_PAD[k]) ? [0, 1, 2, 3].map(i => Math.max(...kinds.map(k => KEEP_PAD[k][i]))) : null);
    const below = x => x.ry1 ?? x.y1;
    const bb = { x0: Math.min(...held.map(x => x.rx0 ?? x.x0)), y0: Math.min(...held.map(x => x.y0)), x1: Math.max(...held.map(x => x.rx1 ?? x.x1)), y1: Math.max(...held.map(below)) };
    if (kinds.every(k => CENTRED.has(k))) { const cx = r.w / 2, hw = Math.max(cx - bb.x0, bb.x1 - cx); bb.x0 = cx - hw; bb.x1 = cx + hw; }
    const ex = [bb.x0 - k.x0, bb.y0 - k.y0, k.x1 - bb.x1, k.y1 - bb.y1];
    keepSeen[kind] = ex.map(e => GLASS_PAD[kind] ? e / gk : e).map((e, i) => Math.max(e, (keepSeen[kind] || [-1e9, -1e9, -1e9, -1e9])[i]));
    check(pad && ex.every((e, i) => e <= pad[i]), `${tag}: the keep-out rectangle for ${kind} reaches past what it holds by ${ex.map(e => e.toFixed(1)).join(', ')} px (left, top, right, bottom), more than ${pad ? pad.join(', ') : 'any'}`);
  }
  for (let i = 0; i < B.length; i++) for (let j = i + 1; j < B.length; j++) {
    const m = dist(B[i], B[j]);
    if (m < (B[i].lw + B[j].lw) / 2) { tot.onArc++;
      check((B[i].over & 1) || (B[j].over & 1), `${tag}: arcs at ${B[i].mid.toFixed(0)}° and ${B[j].mid.toFixed(0)}° touch (${((B[i].lw + B[j].lw) / 2 - m).toFixed(1)} px)`); } }
  // Merged arcs: each arc on another is counted on one arc (its host), whose label gives the
  // number of contacts it stands for. The label, as drawn, may touch an arc, a box, the gun
  // ring's ticks, the screen's edge or a count drawn before it only where the game says so
  // (its lbl bits); and the game may say so only if none of the four places it documents for
  // a label (outside the arc, inside it, past either end along the ring, each 3 px clear) is
  // clear of all five; where it puts the label in the sight, on another count or off the
  // screen, only if none is on the screen and clear of the sight and the other counts; and
  // where it puts it off the screen, only if none is on the screen.
  for (const b of B) if (b.over & 1) check(b.host >= 0 && B.some(o => o.k === b.host), `${tag}: the arc at ${b.mid.toFixed(0)}° is on another arc but counted on none`);
  const hosts = B.filter(b => B.some(o => o.host === b.k));
  check(r.labels.length === hosts.length, `${tag}: ${r.labels.length} count labels for ${hosts.length} arcs with others counted on them`);
  for (const hb of hosts) { const a = r.arcs[hb.k], n = 1 + B.filter(o => o.host === hb.k).length, L = r.labels.find(L => L.x === a.lx && L.y === a.ly);
    if (!check(L, `${tag}: the arc at ${hb.mid.toFixed(0)}° stands for ${n} contacts, and no label is drawn where the game put it`)) continue;
    check(L.n === n, `${tag}: the arc at ${hb.mid.toFixed(0)}° stands for ${n} contacts, labelled ×${L.n}`);
    // Seen: its dark outline stroked first, then its fill in its arc's colour, both opaque (a
    // review swapped the two, which hides the fill under the outline, and drew the count
    // transparent, and both passed the order check alone).
    const O = L.outline;
    check(O && O.seq < L.seq, `${tag}: the count ×${L.n} at (${L.x}, ${L.y}) has no outline stroked before its fill`);
    if (O) check(O.col === '#001018' && O.alpha > .5 && O.lw >= 2, `${tag}: the count ×${L.n} at (${L.x}, ${L.y}) is outlined ${O.col}@${O.alpha}, ${O.lw} px, not in the dark 3 px band`);
    check(L.col === a.col && L.alpha > .5, `${tag}: the count ×${L.n} at (${L.x}, ${L.y}) is filled ${L.col}@${L.alpha}, not in its arc's colour ${a.col}`);
    check(toArc(hb, L.x, L.y) - hb.lw / 2 < 30, `${tag}: the count ×${L.n} is not beside its arc`);
    // The labels drawn before this one: the game places them nearest arc first, and each must
    // keep off those already placed (bit 16), so any two that touch are reported by the later.
    const prior = hosts.filter(o => o.ord < hb.ord).map(o => r.labels.find(P => P.x === r.arcs[o.k].lx && P.y === r.arcs[o.k].ly)).filter(Boolean);
    const gr = Math.max(r.ring, 3), inner = hb.r < gr, drawn = labelOn(L, B, r.boxes, 0, 0, gr, 1.25, 1.25, r.gx, r.gy, r.w, r.h, inner, prior, 0);
    check(!(drawn & ~a.lbl), `${tag}: the count ×${L.n} at (${L.x}, ${L.y}) is on ${ON(drawn & ~a.lbl)}, and the game does not say so`);
    const contract = Q => labelOn(Q, B, r.keeps, 1.01, 2, gr, 3.01, 2.51, r.gx, r.gy, r.w, r.h, inner, prior, 1.01);
    check(!(a.lbl & ~contract(L)), `${tag}: the count ×${L.n} says it is on ${ON(a.lbl & ~contract(L))}, and is not`);
    const hw = Math.max(L.x - L.x0, L.x1 - L.x), up = L.y - L.y0, dn = L.y1 - L.y, hv = Math.max(up, dn), W = hb.lw / 2, rr = hb.r, ab = hb.mid * Math.PI / 180,
      sn = Math.sin(ab), cs = Math.cos(ab), er = Math.abs(sn) * hw + Math.abs(cs) * hv, et = Math.abs(cs) * hw + Math.abs(sn) * hv, halfA = (hb.a1 - hb.a0) / 2;
    const ringPlace = (sg, pull) => { const u = ab + sg * (halfA + (W + 3 + et) / rr), su = Math.sin(u), cu = Math.cos(u); let lr = rr;
        // Inside the gun ring, pulled in until the far corner is 4 px inside its line, as the game does.
        if (pull && inner) for (let z = 0; z < 3; z++) { const fr = Math.hypot(Math.abs(lr * su) + hw, Math.abs(lr * cu) + hv) - (gr - 4); if (fr <= 0) break; lr -= fr; }
        return [r.gx + lr * su, r.gy - lr * cu]; },
      box = ([x, y]) => { x = Math.round(x); y = Math.round(y); return { x, y, x0: x - hw, y0: y - up, x1: x + hw, y1: y + dn }; };
    const spots = [rr + W + 3 + er, rr - W - 3 - er].map(lr => [r.gx + lr * sn, r.gy - lr * cs]).concat([1, -1].map(sg => ringPlace(sg, true))).map(box);
    // The four places, and the two along the ring not pulled in, with what each is surely on by
    // the game's own test (margins a hair inside its own), for the pull-in's case below.
    const surely = Q => labelOn(Q, B, r.keeps, .99, .99, gr, 2.99, 2.49, r.gx, r.gy, r.w, r.h, inner, prior, .99);
    (r.countPlaces ||= []).push({ k: hb.k, inner, at: spots.findIndex(Q => Q.x === L.x && Q.y === L.y), places: spots.map(surely),
      unpulled: [1, -1].map(sg => surely(box(ringPlace(sg, false)))) });
    if (!a.lbl) continue;
    const free = spots.find(Q => !contract(Q));
    check(!free, `${tag}: the count ×${L.n} is on ${ON(a.lbl)}, but (${free?.x}, ${free?.y}) is clear`);
    const clearOfSight = spots.find(Q => !(contract(Q) & 28)), onScreen = spots.find(Q => !(contract(Q) & 8));
    check(!(a.lbl & 28) || !clearOfSight, `${tag}: the count ×${L.n} is on ${ON(a.lbl)}, but (${clearOfSight?.x}, ${clearOfSight?.y}) is on the screen and clear of the sight and the other counts`);
    check(!(a.lbl & 8) || !onScreen, `${tag}: the count ×${L.n} is off the screen, but (${onScreen?.x}, ${onScreen?.y}) is on it`); }
}

const shots = [];
for (const [w, h] of SIZES) {
  await p.setViewportSize({ width: w, height: h });
  await p.waitForTimeout(200);
  for (const [name, c] of Object.entries(CASES)) {
    if (ONLY && !ONLY.split(',').includes(name)) continue;
    const r = await snap(c, RENDER);
    verify(name, c.list, r, `${w}x${h}`);
    if (name === 'eight') check(r.arcs.some(a => Math.abs(a.rr - r.R) > .5), `${w}x${h}: the eight-enemy case moved no arc off the ring`);
    { const kinds = { warnings: [/^(INCOMING|MISSILE)$/, (c.warn || '').length], arrows: [/arrow|chevron/, (c.warn || '').length ? 1 : 0],
        'banner lines': [/^"(WAVE|\d+ HOSTILES|\+25 HULL|SHIELD|MORE BOMBERS)/, c.bannerLines ?? (c.banner ? 2 : 0)], 'kill notification lines': [/^"(ENEMY|\+\d+( MSL)?"$|RACK)/, 3 * (PHONE ? Math.min(c.kills || 0, 1 + Math.max(0, Math.floor((Math.round(h * .37) - TOP - 134) / 46))) : c.kills || 0)],   // a phone shows the latest that fit

        'heading tapes': [/^heading tape$/, COCKPIT ? 0 : 1], 'radar discs': [/^radar$/, COCKPIT ? 0 : 1],
        'corner panels': [/ panel$/, (COCKPIT ? 0 : 2) + (c.mission != null ? 1 : 0)], 'radar range labels': [/^"2 km"$/, COCKPIT ? 0 : 1],
        'late texts': [/^"(WARNING: HULL CRITICAL|PULL UP|AUDIO MUTED|VOLUME \[.*)"$/, c.late ? 3 : 0] };
      for (const [k, [re, want]] of Object.entries(kinds)) { const n = r.boxes.filter(b => re.test(b.what)).length;
        check(n === want, `${name} ${w}x${h}: ${n} ${k} recorded, expected ${want}: ${r.boxes.map(b => b.what).join(', ')}`); }
      // Each late text in a rectangle of its own, its ink and 2 px (to 0.5 px), not covered by
      // chance by another's: the volume toast lies inside HULL CRITICAL's, and a game without
      // the toast's own passed a check for any rectangle holding it (a plant).
      if (c.late) for (const x of r.boxes.filter(b => kinds['late texts'][0].test(b.what)))
        check(r.keeps.some(k => Math.abs(k.x0 - (x.x0 - 2)) <= .5 && Math.abs(k.y0 - (x.y0 - 2)) <= .5 && Math.abs(k.x1 - (x.x1 + 2)) <= .5 && Math.abs(k.y1 - (x.y1 + 2)) <= .5),
          `${name} ${w}x${h}: ${x.what} has no keep-out rectangle of its own (its ink and 2 px)`); }
    if (RENDER) { const f = join(OUT, `${PRE}${name}-${w}x${h}.png`); await p.screenshot({ path: f }); shots.push(f); }
    console.log(`${w}x${h} ${name.padEnd(11)} ring ${r.R.toFixed(0)} px about (${r.gx.toFixed(0)}, ${r.gy.toFixed(0)}), centre (${w / 2}, ${h / 2}): ` +
      r.arcs.map(a => `${a.a.toFixed(0)}°/${a.d.toFixed(0)}m${a.behind ? 'h' : ''}${Math.abs(a.rr - r.R) > .5 ? '@' + a.rr.toFixed(0) : ''}${a.over ? '!' + a.over : ''}${a.cnt > 1 ? '×' + a.cnt + ` at (${a.lx}, ${a.ly})` + (a.lbl ? '?' + a.lbl : '') : ''}`).join(' ') +
      (name === 'close' || name === 'near' ? `; gun ring ${r.ring.toFixed(0)} px, ticks end ${(Math.max(r.ring, 3) + 16).toFixed(0)}, the ring's last step out ${(r.R + 21).toFixed(0)}` : ''));
    if (name === 'stack') check(r.labels.length > 0 || r.arcs.every(a => !a.over), `${w}x${h}: the stacked case merged arcs without a count`);
    { const at = { labels14: '800x600', labels18: '1366x625', labels46: '1280x720' }[name];
      if (at === `${w}x${h}` && !COCKPIT) check(r.labels.length >= 2, `${at}: the ${name} case draws ${r.labels.length} counts, so it no longer tests two counts against each other`); }
    // The count of an arc inside the gun ring once went onto the next arc, its places along the
    // ring refused for grazing the ring's line (review).
    if (name === 'close0') check(r.arcs.every(a => a.cnt < 2 || !(a.lbl & 1)), `close0 ${w}x${h}: a count is on an arc: ${r.arcs.filter(a => a.cnt > 1).map(a => '×' + a.cnt + '?' + a.lbl).join(' ')}`);
  }
  if (ONLY) continue;
  // The sweep: one enemy behind the camera, every 10° from 100° to 260°, at 300, 900 and
  // 2,000 m; no target ahead, or one at 20, 30, 100, 150, 400 or 1,000 m (at 30 m the gun
  // ring passes the indicators' ring, and at 20 m the screen's edge); each combination of
  // warnings.
  let n = 0; const before = fails.length, noRoom = new Map();
  for (const warn of ['i', 'm', 'im']) for (const ahead of [0, 20, 30, 100, 150, 400, 1000]) for (const d of [300, 900, 2000]) for (let b = 100; b <= 260; b += 10) {
    const list = [{ cam: [b, d] }]; if (ahead) list.push({ at: [ahead, 0, 3] });
    const r = await snap({ list, warn });
    const tag = `sweep ${b}°/${d}m warn ${warn} ahead ${ahead || 'none'}`;
    verify(tag, list, r, `${w}x${h}`); n++;
    check(r.boxes.filter(b => /^(INCOMING|MISSILE)$/.test(b.what)).length === warn.length && r.boxes.some(b => /arrow|chevron/.test(b.what)),
      `${tag} ${w}x${h}: the warnings' boxes and arrow were not all recorded: ${r.boxes.map(b => b.what).join(', ')}`);
    for (const a of r.arcs) if (a.over) { const k = `${['on an arc', 'on a box', 'past the edge'].filter((_, k) => a.over >> k & 1).join(' and ')} with warnings ${warn}, ${ahead ? `a target at ${ahead} m` : 'no target'}`;
      const g = noRoom.get(k) || { n: 0, lo: 360, hi: -360, d: new Set() }; g.n++; g.lo = Math.min(g.lo, b); g.hi = Math.max(g.hi, b); g.d.add(d); noRoom.set(k, g); }
  }
  console.log(`${w}x${h} sweep: ${n} layouts, ${fails.length - before} failed checks; no room for ` + (noRoom.size ? [...noRoom].map(([k, g]) =>
    `${g.n} arcs ${k} (${g.lo}-${g.hi}°, ${[...g.d].join('/')} m)`).join('; ') : 'none'));
}
if (ONLY) { for (const f of fails) console.log(`FAIL ${f}`); console.log(fails.length ? `${fails.length} failed` : 'passed'); await game.close(); process.exit(fails.length ? 1 : 0); }
// Thirteen kill notifications on a screen tall enough to show them all, with both warnings and
// the banner up: 34 rectangles (eight others and two a notification) where the game has 32
// slots, so the last notification is folded into the rectangle before it, which must still
// cover them all (checked in verify).
{ await p.setViewportSize({ width: 1280, height: 1400 }); await p.waitForTimeout(200);
  const c = { warn: 'im', banner: ['WAVE 9', 'active'], kills: 13, list: [{ at: [34, 0, 3] }, { cam: [0, 900] }, { cam: [20, 1200] }, { cam: [-20, 1500] }] };
  const r = await snap(c, RENDER); verify('kills13', c.list, r, '1280x1400');
  const lines = r.boxes.filter(b => /^"(ENEMY|\+\d+( MSL)?"$|RACK)/.test(b.what) && b.y1 >= 0).length;
  console.log(`1280x1400 kills13: ${lines} notification lines on screen, ${r.keeps.length} keep-out rectangles`);
  if (CHASE) check(lines === 39 && r.keeps.length === 32, `1280x1400 kills13: expected 39 notification lines on screen and all 32 keep-out slots in use, got ${lines} and ${r.keeps.length}`);
  if (RENDER) { const f = join(OUT, PRE + 'kills13-1280x1400.png'); await p.screenshot({ path: f }); shots.push(f); } }

// The inner radii when the band's width alone puts the ring's first radius past the screen
// (review): at 640x360, pulled up for 95 frames, a target 35 m ahead and one contact at 5
// degrees behind the camera. The gun ring is just inside the indicators' ring, every radius
// outside it clips the top of the screen, and one inside the gun ring is clear.
if (CHASE) { await p.setViewportSize({ width: 640, height: 360 }); await p.waitForTimeout(200);
  const c = { pose: { bank: 0, pull: 95 }, list: [{ at: [35, 0, 3] }, { cam: [5, 900] }] };
  const r = await snap(c, RENDER); verify('inner', c.list, r, '640x360');
  console.log(`640x360 inner: ring ${r.R.toFixed(1)} px, gun ring ${r.ring.toFixed(1)} px, the arc at ${r.arcs.map(a => a.rr.toFixed(1) + ' px over ' + a.over).join(', ')}`);
  check(r.arcs.length === 1 && !r.arcs[0].over && r.arcs[0].rr < r.ring, `640x360 inner: the arc should be inside the gun ring and clear: ${r.arcs.map(a => a.rr.toFixed(1) + ' px over ' + a.over).join(', ')}`);
  if (RENDER) { const f = join(OUT, PRE + 'inner-640x360.png'); await p.screenshot({ path: f }); shots.push(f); } }

// The count's last fallback: a place on the screen when every place clear of the sight is off
// it. With the corner panels at their old size (up to 327 px tall at 800x600) the game's own
// placement reached it at a target 26 m ahead, so a gun ring of about 373 px, seven contacts at
// -90 degrees, both warnings, pulled up for 30 frames. The panels are now 140 units tall, not
// 238, the arcs find room inside the gun ring, and none of 7,903 layouts searched reaches it
// (800x600 and 640x360; targets 22-40 m ahead, four or seven contacts every 10 degrees, each
// set of warnings, pulled up for 0, 30 and 95 frames). So it is reached here by forcing, in that
// same layout, the seven arcs onto one at 395 px, just past the gun ring's ticks: only the count
// is checked, since the placement is not the game's.
if (CHASE) { await p.setViewportSize({ width: 800, height: 600 }); await p.waitForTimeout(200);
  const c = { pose: { bank: 0, pull: 30 }, warn: 'im',
    list: [{ at: [26, 0, 3] }, ...[0, 1, 2, 3, 4, 5, 6].map(k => ({ cam: [-90, 300 + 20 * k] }))] };
  await p.evaluate(() => window.__x.forcePlace([[395, -1], [395, 0]]));
  const r = await snap(c, RENDER);
  await p.evaluate(() => window.__x.unforce());
  const a = r.arcs.find(a => a.cnt > 1), L = a && r.labels.find(L => L.x === a.lx && L.y === a.ly);
  console.log(`800x600 forced fallback: ${a ? `×${a.cnt} at (${a.lx}, ${a.ly}) on ${a.lbl}` : 'no count'}, gun ring ${r.ring.toFixed(0)} px`);
  check(a && a.cnt === 7 && L && (a.lbl & 4) && !(a.lbl & 8) && L.x0 >= 0 && L.y0 >= 0 && L.x1 <= 800 && L.y1 <= 600,
    `800x600 forced fallback: the count should be on the screen, on the sight: ${a ? `×${a.cnt} at (${a.lx}, ${a.ly}) on ${a.lbl}` : 'no count'}`);
  // It is the last fallback only if the place the game tries first, outside the arc, is off
  // the screen; a wider gun ring or screen would make this pass without it.
  if (a && L) check(r.gx - 395 - (a.th + (a.behind ? 4.5 : 3)) / 2 - 3 - (L.x1 - L.x0) < 0, '800x600 forced fallback: its premise no longer holds: the place outside the arc is on the screen');
  if (RENDER) { const f = join(OUT, PRE + 'forced-fallback-800x600.png'); await p.screenshot({ path: f }); shots.push(f); } }

// The pull-in on the game's own placement, in a layout play reaches: level at 640x360, a
// missile warning, a target 32 m ahead and five contacts at 35 degrees, 300-380 m behind the
// camera (a search of 2,304 layouts without the banner found 22 that need it, all with the
// missile warning up). The count goes past the arc's end along the ring, pulled in clear of the
// gun ring's line. The case is checked to need it: the places outside and inside the arc, and
// both along the ring not pulled in, are each surely on something by the game's own test, so a
// game without the pull-in cannot put the count clear. (It was a layout with the banner's
// second line and a missile up together, which play does not reach, and which needed the
// pull-in only for a banner reading "0 HOSTILES INBOUND": a review.)
if (CHASE) { await p.setViewportSize({ width: 640, height: 360 }); await p.waitForTimeout(200);
  const c = { warn: 'm', list: [{ at: [32, 0, 3] }, ...[0, 1, 2, 3, 4].map(k => ({ cam: [35, 300 + 20 * k] }))] };
  const r = await snap(c, RENDER); verify('pullin', c.list, r, '640x360');
  const a = r.arcs.find(a => a.cnt > 1), ai = r.arcs.indexOf(a), cp = (r.countPlaces || []).find(x => x.k === ai);
  console.log(`640x360 pullin: ${a ? `×${a.cnt} at (${a.lx}, ${a.ly}) on ${a.lbl}, its arc at ${a.rr.toFixed(1)} px` : 'no count'}, gun ring ${r.ring.toFixed(1)} px` +
    (cp ? `; places (outside, inside, along each way) surely on ${cp.places.join(', ')}, along the ring not pulled in ${cp.unpulled.join(', ')}; taken: ${cp.at}` : ''));
  check(a && a.rr < Math.max(r.ring, 3) && a.lbl === 0, `640x360 pullin: a count for an arc inside the gun ring should be clear: ${a ? `×${a.cnt} at (${a.lx}, ${a.ly}) on ${a.lbl}, its arc at ${a.rr.toFixed(1)} px` : 'no count'}`);
  check(cp && cp.at >= 2 && cp.places[0] && cp.places[1] && cp.unpulled.every(m => m),
    `640x360 pullin: the case no longer needs the pull-in: ${cp ? `places surely on ${cp.places.join(', ')}, not pulled in ${cp.unpulled.join(', ')}, taken ${cp.at}` : 'no count'}`);
  if (RENDER) { const f = join(OUT, PRE + 'pullin-640x360.png'); await p.screenshot({ path: f }); shots.push(f); } }

// A count for an arc inside the gun ring, when its places along the ring would graze the
// ring's line at the arc's own radius and the place inside it is on the next arc: the review's
// close0 layout as the game placed it before the inner radii went down to IND_IN_MIN (four
// contacts dead ahead behind a target 32 m away, three merged at 251.8 px and one at 237.8,
// inside a gun ring of 260 px, at 800x600). The count went onto the arc at 237.8 px; pulled in
// clear of the line, it must take a place along the ring.
if (CHASE) { await p.setViewportSize({ width: 800, height: 600 }); await p.waitForTimeout(200);
  const c = { list: [{ at: [32, 0, 3] }, ...[0, 1, 2, 3].map(k => ({ cam: [0, 300 + 20 * k] }))] };
  await p.evaluate(() => window.__x.forcePlace([[251.8, -1], [237.8, -1], [251.8, 0]]));
  const r = await snap(c, RENDER);
  await p.evaluate(() => window.__x.unforce());
  const a = r.arcs.find(a => a.cnt > 1);
  console.log(`800x600 forced close0: ${a ? `×${a.cnt} at (${a.lx}, ${a.ly}) on ${a.lbl}` : 'no count'}, gun ring ${r.ring.toFixed(1)} px`);
  check(a && a.cnt === 3 && a.lbl === 0, `800x600 forced close0: the count should be clear: ${a ? `×${a.cnt} at (${a.lx}, ${a.ly}) on ${a.lbl}` : 'no count'}`);
  // The case tests the pull-in only while its premise holds: at the forced radius, both places
  // along the ring, not pulled in, would come within 3 px of the gun ring's line. A change to
  // the sight's geometry could make it pass without the pull-in (a review grew the gun ring 3%
  // and removed the pull-in, and it passed), so the premise is checked too.
  { const L = a && r.labels.find(L => L.x === a.lx && L.y === a.ly), gr = Math.max(r.ring, 3);
    if (check(L, '800x600 forced close0: no count drawn to check the premise against')) {
      const hw = Math.max(L.x - L.x0, L.x1 - L.x), hv = Math.max(L.y - L.y0, L.y1 - L.y), W = (a.th + (a.behind ? 4.5 : 3)) / 2, rr = a.rr,
        ab = a.a * Math.PI / 180, sn = Math.sin(ab), cs = Math.cos(ab), et = Math.abs(cs) * hw + Math.abs(sn) * hv;
      const far = [1, -1].map(sg => { const u = ab + sg * (a.len / (2 * rr) + (W + 3 + et) / rr); return Math.hypot(Math.abs(rr * Math.sin(u)) + hw, Math.abs(rr * Math.cos(u)) + hv); });
      console.log(`800x600 forced close0 premise: places along the ring, unpulled, reach ${far.map(f => f.toFixed(1)).join(' and ')} px from the cross; the gun ring's line less 3 px is ${(gr - 3).toFixed(1)}`);
      check(far.every(f => f > gr - 3), `800x600 forced close0: its premise no longer holds: the places along the ring, not pulled in, reach ${far.map(f => f.toFixed(1)).join(' and ')} px, inside ${(gr - 3).toFixed(1)}; the case no longer tests the pull-in`); } }
  if (RENDER) { const f = join(OUT, PRE + 'forced-close0-800x600.png'); await p.screenshot({ path: f }); shots.push(f); } }

// Placement next to a box's corner, off the centred layouts above: the review's fixture
// (an arc at -135 degrees by INCOMING's corner, which the game once placed 0.3 px onto it;
// its cross moved 3 px right and up, away from the corner, so that there is room and it must
// be placed),
// then 3,000 seeded random arcs, crosses and gun rings beside the two warning boxes.
// placeIndicators is called directly, and every arc it says is clear (over 0) must clear
// both boxes by 1 px less this tool's sampling error (0.25 px).
{ const res = await p.evaluate(() => { const X = window.__x, I = X.ind, K = X.keep; if (!X.placeInd) return null;
    const rects = [335, 328, 465, 356, 310, 362, 490, 406], out = [];
    const run = (gx, gy, rMin, a, len, th, behind) => { K.fill(0); K.set(rects); I.n = 1; I.order[0] = 0; I.a[0] = a; I.len[0] = len; I.th[0] = th;
      I.behind[0] = behind; I.d[0] = 500; I.R = 100; I.rMin = rMin; I.gx = gx; I.gy = gy; I.w = 800; I.h = 600; X.placeInd(2);
      out.push({ gx, gy, a, len, th, behind, rr: I.rr[0], over: I.over[0] }); };
    run(490.2886954 + 3, 302.7113046 - 3, 27, -135 * Math.PI / 180, 24.625, 3.627232, 1);
    let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    for (let k = 0; k < 3000; k++) run(330 + rnd() * 140, 250 + rnd() * 80, 20 + rnd() * 20, (rnd() * 2 - 1) * Math.PI, 12 + rnd() * 28, 2.5 + rnd() * 2.5, rnd() < .5 ? 1 : 0);
    return { out, rects }; });
  if (check(res, 'placeIndicators is not reachable for the corner check')) {
    const boxes = [0, 1].map(k => ({ x0: res.rects[4 * k], y0: res.rects[4 * k + 1], x1: res.rects[4 * k + 2], y1: res.rects[4 * k + 3] }));
    let bad = 0, worst = Infinity, first = null, clear = 0;
    res.out.forEach((f, k) => { if (f.over) return; clear++;
      const W = (f.th + (f.behind ? 4.5 : 3)) / 2, mid = f.a - Math.PI / 2, half = f.len / (2 * f.rr), b = { x: f.gx, y: f.gy, r: f.rr, a0: mid - half, a1: mid + half };
      let m = Infinity; for (const x of boxes) for (const [px, py] of along(b)) m = Math.min(m, toRect(x, px, py));
      const g = m - W; if (k === 0) first = g; worst = Math.min(worst, g); if (g < .75) bad++; });
    console.log(`beside the boxes: the review's fixture placed at ${res.out[0].rr.toFixed(0)} px, ${first === null ? 'reported no room' : `clear by ${first.toFixed(2)} px`}; ` +
      `${clear} of 3,001 placed clear, the closest ${worst.toFixed(2)} px from a box`);
    check(first !== null && first >= .75, `the review's corner fixture is ${first === null ? 'not placed' : `placed ${first.toFixed(2)} px from INCOMING's box`}`);
    check(!bad, `${bad} arcs placed beside the boxes and reported clear are within 0.75 px of one`); } }

// The no-room checks themselves, on two layouts a review built that an earlier version of
// them passed: the game's own placement of each (run here, so the fixture is the game's), and
// a false report of no room made from it, which noRoom must catch. One arc at 180 degrees
// above INCOMING's box: the game puts it at 98 px; reported on the box at 100 px, 96 px is
// clear. Two at 180 degrees above a box: the game puts them at 100 and 114 px; the second
// reported on the first at 100 px, 114 px is clear of both.
{ const band = (x, y, r, bearing, len, th, behind, d, over) => { const m = (bearing - 90) * Math.PI / 180, half = len / (2 * r);
    return { x, y, r, a0: m - half, a1: m + half, lw: th + (behind ? 4.5 : 3), d, over, mid: bearing }; };
  const fx = [
    { g: [400, 253.75], ring: 73, keep: [335, 358, 465, 386], arcs: [[34.4, 4.5]], want: [98], lie: [100, 2] },
    { g: [400, 250], ring: 74, keep: [335, 377.5, 465, 405.5], arcs: [[39, 4.9], [35, 4.55]], want: [100, 114], lie: [100, 1] },
    // Three contacts at one range, bearing -1 rad (about -57 degrees), no box near: the game
    // places the first and second at 100 and 114 px and merges the third into the first, the
    // second having taken 114. Judged by distance alone, none was placed before the third, so
    // its report was called false; judged in the game's order it is true (review).
    { g: [400, 300], ring: 78, keep: [0, 0, 1, 1], arcs: [[37.01, 4.733], [37.01, 4.733], [37.01, 4.733]], same: true, bearing: -1 * 180 / Math.PI, want: [100, 114, 100], over: [0, 0, 1] }];
  for (const [k, f] of fx.entries()) {
    const got = await p.evaluate(f => { const X = window.__x, I = X.ind, K = X.keep; if (!X.placeInd) return null;
      K.fill(0); K.set(f.keep); I.n = f.arcs.length; I.R = 100; I.w = 800; I.h = 600; I.rMin = Math.max(f.ring, 3) + 17; I.gx = f.g[0]; I.gy = f.g[1];
      f.arcs.forEach(([len, th], i) => { I.order[i] = i; I.a[i] = (f.bearing ?? 180) * Math.PI / 180; I.len[i] = len; I.th[i] = th; I.behind[i] = 1; I.d[i] = f.same ? 320 : 300 + 20 * i; });
      X.placeInd(1); return f.arcs.map((_, i) => [I.rr[i], I.over[i]]); }, f);
    if (!check(got, 'placeIndicators is not reachable for the no-room fixtures')) break;
    const keeps = [{ x0: f.keep[0], y0: f.keep[1], x1: f.keep[2], y1: f.keep[3] }];
    const brg = f.bearing ?? 180, dd = i => f.same ? 320 : 300 + 20 * i;
    const B = got.map(([rr, over], i) => ({ ...band(...f.g, rr, brg, ...f.arcs[i], 1, dd(i), over), ord: i }));
    check(got.every(([rr, over], i) => Math.abs(rr - f.want[i]) < .01 && over === (f.over ? f.over[i] : 0)), `no-room fixture ${k + 1}: the game placed ${got.map(g => g[0].toFixed(1) + (g[1] ? '!' + g[1] : '')).join(', ')} px, expected ${f.want.map((v, i) => v + (f.over && f.over[i] ? '!' + f.over[i] : '')).join(', ')}`);
    const stock = B.flatMap(b => b.over ? noRoom(b, B, keeps, Math.max(f.ring, 3), 100, 800, 600) : []);
    if (!f.lie) { console.log(`no-room fixture ${k + 1}: the game places ${got.map(g => g[0].toFixed(0) + (g[1] ? '!' + g[1] : '')).join(', ')} px; ${stock.length ? 'its report is called false: ' + stock[0] : 'its report is upheld'}`);
      check(!stock.length, `no-room fixture ${k + 1}: the game's own placement fails the check: ${stock.join('; ')}`); continue; }
    const last = B.length - 1, L = B.map((b, i) => i === last ? { ...band(...f.g, f.lie[0], brg, ...f.arcs[i], 1, b.d, f.lie[1]), ord: i } : b);
    const lie = noRoom(L[last], L, keeps, Math.max(f.ring, 3), 100, 800, 600);
    console.log(`no-room fixture ${k + 1}: the game places ${got.map(g => g[0].toFixed(0)).join(' and ')} px; reported at ${f.lie[0]} px with over ${f.lie[1]}: ${lie[0] || 'not caught'}`);
    check(!stock.length, `no-room fixture ${k + 1}: the game's own placement fails the check: ${stock.join('; ')}`);
    check(lie.length > 0, `no-room fixture ${k + 1}: a false report of no room at ${f.lie[0]} px is not caught`); } }

console.log('keep-out rectangles past what they hold, worst (left, top, right, bottom): ' + Object.entries(keepSeen).map(([k, e]) => `${k} ${e.map(v => v.toFixed(2)).join('/')}`).join('; '));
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
    const f = join(OUT, `${PRE}banked-${name}-1280x720.png`); await p.screenshot({ path: f });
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
