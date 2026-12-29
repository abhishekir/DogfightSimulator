/**
 * Controls: does the mouse fly the jet where it is pointed, does the gamepad do what its
 * buttons say, and do the three devices hand over to each other? Drives the real input paths
 * (mouse deltas as the mousemove handler leaves them, a stand-in navigator.getGamepads) in the
 * real game loop at 60 and 30 fps, at about 1,500 m and 70% throttle.
 *
 *   node .github/tools/controls.mjs [--page file.html]
 *
 * 1. Mouse steps. The aim marker is moved 5, 15 and 28 degrees at once, in eight directions,
 *    and left there: the nose must come within 1 degree of it, fast enough (a limit by size),
 *    not swing past it by more than 1.5 degrees, and stay; the wings must come level. The same
 *    at 60 and 30 fps, to within 0.12 s.
 * 2. Holding. With the mouse left alone for 10 s the course must not drift.
 * 3. A sweep. The mouse moved steadily sideways for 4 s, at 10, 20 and 30 degrees a second: the
 *    nose must keep up, within 4 degrees of the aim.
 * 4. Limits. However far the mouse is thrown, the aim stays within 30 degrees of the nose and
 *    78 of the horizon (give or take the degree the nose can turn in the frame after the aim is
 *    held to it), and the jet stays the right way up.
 * 5. Hand-over. An arrow key takes the stick from the mouse at once; a nudge of the mouse under
 *    the threshold does not take it back and a real movement does; the pad takes it by its
 *    stick and an idle pad never does. With no mouse and no pad the keys give the same flight
 *    whether or not a pad is plugged in.
 * 6. Gamepad. Full stick gives the same rates as the keys, the dead zone gives none, and each
 *    button does what the start screen says.
 *
 * Exits 1 on a failed check or a page error.
 */
import { openGame, stepper, splice } from './lib.mjs';

const game = await openGame({ viewport: { width: 1280, height: 720 }, transform: h => splice(stepper(h), 'window.__g = {',
  `window.__x = { get targetCam(){return targetCam}, get chosen(){return chosenTarget}, spawnEnemy, hold(){waveState='hold'} };\nwindow.__g = {`) });
const p = game.page;
await p.waitForFunction(() => window.__g, null, { timeout: 90000 });
await p.evaluate(() => { window.__g.snd.init = () => {}; window.__g.start(); });
const R = await p.evaluate(() => {
  const G = window.__g, T = G.THREE, M = G.mouse, C = G.ctl, K = G.keys, X = window.__x, deg = 180 / Math.PI, out = {};
  const f = new T.Vector3(), v = new T.Vector3();
  let pads = []; navigator.getGamepads = () => pads;
  const nose = () => f.set(0, 0, -1).applyQuaternion(G.jet.quaternion);
  const off = () => nose().angleTo(M.aim) * deg;
  const roll = () => { v.set(1, 0, 0).applyQuaternion(G.jet.quaternion); const up = new T.Vector3(0, 1, 0).applyQuaternion(G.jet.quaternion); return Math.atan2(v.y, up.y) * deg; };
  const frame = dt => { G.pollPad(); G.frame(dt, false); if (G.jet.position.y < 900) G.jet.position.y = 1500; };
  const reset = (by = 'mouse') => { for (const k in K) K[k] = false; pads = []; G.restart(); X.hold(); G.settings.mouse = true; G.settings.sens = 1; G.settings.invert = false;
    G.jet.position.set(0, 1500, 0); G.jet.quaternion.identity(); G.player.velocity.set(0, 0, -327); G.player.throttle = .7;
    C.by = by; M.aim.set(0, 0, -1); M.rate.set(0, 0, 0); M.dx = M.dy = M.wake = 0;
    for (let i = 0; i < 90; i++) { G.jet.quaternion.identity(); G.player.rollRate = G.player.pitchRate = G.player.yawRate = 0; M.aim.set(0, 0, -1); frame(1 / 60); G.jet.position.y = 1500; } };
  // The pixels that move the aim by an angle, at this field of view.
  const px = a => a / deg * (innerHeight / 2) / Math.tan(G.camera.fov * Math.PI / 360);

  out.steps = [];
  for (const fps of [60, 30]) for (const size of [5, 15, 28]) for (let d = 0; d < 8; d++) {
    reset(); const a = d * Math.PI / 4, dt = 1 / fps, start = nose().clone();
    M.dx = px(size) * Math.sin(a); M.dy = -px(size) * Math.cos(a); frame(dt); const aim = M.aim.clone(), n0 = nose().clone();
    let t = dt, t1 = null, past = 0, worstAfter = 0; const line = aim.clone().sub(n0).normalize();
    while (t < 5) { frame(dt); t += dt; const o = off(); if (o < 1 && t1 === null) t1 = t;
      if (t1 !== null) { past = Math.max(past, v.subVectors(nose(), aim).dot(line) * deg); if (t > t1 + .8) worstAfter = Math.max(worstAfter, o); } }
    out.steps.push({ fps, size, dir: d * 45, moved: +(start.angleTo(aim) * deg).toFixed(1), t1: t1 && +t1.toFixed(2), past: +past.toFixed(2), after: +worstAfter.toFixed(2), roll: +Math.abs(roll()).toFixed(1) });
  }

  reset(); M.dx = px(12); M.dy = -px(6); frame(1 / 60); for (let i = 0; i < 180; i++) frame(1 / 60);
  const held = nose().clone(); for (let i = 0; i < 600; i++) frame(1 / 60);
  out.drift = +(held.angleTo(nose()) * deg).toFixed(2);

  out.sweeps = [];
  for (const rate of [10, 20, 30]) { reset(); let worst = 0; const h0 = nose().clone();
    for (let i = 0; i < 240; i++) { M.dx = px(rate) / 60; frame(1 / 60); if (i > 60) worst = Math.max(worst, off()); }
    out.sweeps.push({ rate, worst: +worst.toFixed(2), turned: +(Math.atan2(h0.x * nose().z - h0.z * f.x, h0.x * f.x + h0.z * f.z) * deg).toFixed(0) }); }

  // Thrown about at random, hard.
  reset(); let maxOff = 0, maxSteep = 0, inverted = 0; let s = 1; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 1800; i++) { if (i % 20 === 0) { M.dx = (rnd() - .5) * 1600; M.dy = (rnd() - .5) * 1600; } frame(1 / 60);
    maxOff = Math.max(maxOff, off()); maxSteep = Math.max(maxSteep, Math.abs(Math.asin(M.aim.y)) * deg);
    if (new T.Vector3(0, 1, 0).applyQuaternion(G.jet.quaternion).y < -.17) inverted++; }
  out.limits = { maxOff: +maxOff.toFixed(1), maxSteep: +maxSteep.toFixed(1), invertedS: +(inverted / 60).toFixed(2) };

  // Hand-over.
  reset(); M.dx = px(20); frame(1 / 60); K.ArrowLeft = true; frame(1 / 60); const byKeys = C.by, rollCmd = C.roll; K.ArrowLeft = false; frame(1 / 60); const stays = C.by, centred = [C.pitch, C.yaw, C.roll];
  const move = (dx, dy) => window.dispatchEvent(new MouseEvent('mousemove', { movementX: dx, movementY: dy }));
  move(3, 0); frame(1 / 60); const nudge = C.by; move(30, -10); frame(1 / 60); const back = C.by, aimNear = off();
  const pad = (axes = [0, 0, 0, 0], held = []) => ({ connected: true, mapping: 'standard', axes, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: held.includes(i), value: held.includes(i) ? 1 : 0 })) });
  pads = [pad([.05, -.05, 0, 0])]; frame(1 / 60); const idlePad = C.by;
  pads = [pad([.6, 0, 0, 0])]; frame(1 / 60); const byPad = C.by;
  out.handover = { byKeys, rollCmd, stays, centred, nudge, back, aimNear: +aimNear.toFixed(1), idlePad, byPad };
  // The keys fly the same with an idle pad plugged in as with none.
  const flight = withPad => { reset('keys'); if (withPad) pads = [pad([.08, -.1, .02, 0])]; for (let i = 0; i < 300; i++) { K.ArrowDown = i < 100; K.ArrowRight = i > 60 && i < 140; K.KeyA = i > 150 && i < 220; K.KeyW = i > 200; frame(1 / 60); } return G.jet.quaternion.toArray().concat(G.jet.position.toArray()); };
  const a = flight(false), b = flight(true); out.idlePadDiff = Math.max(...a.map((x, i) => Math.abs(x - b[i])));

  // The pad's sticks and buttons.
  const rate = (set, read) => { reset('keys'); for (let i = 0; i < 90; i++) { set(); frame(1 / 60); } return read(); };
  out.pad = {};
  for (const [name, axes, key, read] of [['roll', [-1, 0, 0, 0], 'ArrowLeft', () => G.player.rollRate], ['roll right', [1, 0, 0, 0], 'ArrowRight', () => G.player.rollRate],
    ['pitch back', [0, 1, 0, 0], 'ArrowDown', () => G.player.pitchRate], ['pitch forward', [0, -1, 0, 0], 'ArrowUp', () => G.player.pitchRate]])
    out.pad[name] = [rate(() => { pads = [pad(axes)]; }, read), rate(() => { K[key] = true; }, read)].map(r => +(r * deg).toFixed(1));
  for (const [name, b2, key] of [['yaw left', 4, 'KeyA'], ['yaw right', 5, 'KeyD']]) out.pad[name] = [rate(() => { pads = [pad(undefined, [b2])]; }, () => G.player.yawRate), rate(() => { K[key] = true; }, () => G.player.yawRate)].map(r => +(r * deg).toFixed(1));
  const press = b2 => { pads = [pad()]; frame(1 / 60); pads = [pad(undefined, [b2])]; frame(1 / 60); };
  const thr = b2 => { reset('keys'); const t0 = G.player.throttle; for (let i = 0; i < 30; i++) { pads = [pad(undefined, [b2])]; frame(1 / 60); } return +(G.player.throttle - t0).toFixed(3); };
  const B = out.buttons = { RT: thr(7), LT: thr(6) };
  reset('keys'); press(0); B.gun = C.fire; reset('keys'); press(2); B.lock = C.lock; reset('keys'); press(1); B.flares = (G.plane ? G.plane.flares : 8) - G.player.flares;
  reset('keys'); X.spawnEnemy({}); X.spawnEnemy({}); press(3); B.target = X.targetCam; press(3); B.targetOff = X.targetCam; press(15); const c1 = X.chosen; press(15); B.next = !!c1 && !!X.chosen && X.chosen !== c1;
  const c0 = G.settings.cockpit; press(11); B.cockpit = G.settings.cockpit !== c0; press(11); B.held = (() => { pads = [pad(undefined, [11])]; const c = G.settings.cockpit; for (let i = 0; i < 30; i++) frame(1 / 60); return G.settings.cockpit === c; })();
  press(9); B.pause = G.paused; press(9); B.resume = !G.paused;
  // Mouse buttons and wheel.
  reset('keys'); const btn = (type, button) => window.dispatchEvent(new MouseEvent(type, { button })), Q = out.mouseButtons = {};
  for (const [name, b2, read] of [['gun', 0, () => C.fire], ['lock', 2, () => C.lock], ['flares', 1, () => C.flare]]) { btn('mousedown', b2); frame(1 / 60); Q[name] = read(); btn('mouseup', b2); frame(1 / 60); Q[name + ' up'] = read(); }
  const rest = ms => { for (const t = performance.now(); performance.now() - t < ms;); };
  const wheel = (n, deltaY, deltaMode = 0, gap = 0) => { reset('keys'); rest(130); const t0 = G.player.throttle; for (let i = 0; i < n; i++) { if (i && gap) rest(gap); window.dispatchEvent(new WheelEvent('wheel', { deltaY, deltaMode })); if (i % 2) frame(1 / 60); } frame(1 / 60); return +(G.player.throttle - t0).toFixed(3); };
  // A notch in pixels and in lines, up and down; two fingers drawn 120 px across a trackpad in 40 small steps;
  // a Mac's wheel turned slowly, 4 px a notch; a sideways stroke; and one absurd step.
  out.wheel = { notch: wheel(1, -100), down: wheel(1, 100), lines: wheel(1, -3, 1), trackpad: wheel(40, -3), mac: wheel(3, -4, 0, 130), sideways: wheel(5, 0), huge: wheel(1, -20000) };
  // Mouse flight off in the settings: the mouse does nothing at all.
  reset('keys'); G.settings.mouse = false; move(80, 40); btn('mousedown', 0); frame(1 / 60); Q.offBy = C.by; Q.offFire = C.fire; G.settings.mouse = true; btn('mouseup', 0);
  // Inverted: the mouse pulled back raises the aim.
  reset(); G.settings.invert = true; M.dy = px(10); frame(1 / 60); Q.invertRaises = M.aim.y > .1; G.settings.invert = false;
  return out;
});
const results = [], check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${detail !== undefined ? '  ' + JSON.stringify(detail) : ''}`); };
const LIMIT = { 5: .75, 15: 1.05, 28: 1.5 };
console.log('mouse steps: size, fps, slowest to within 1 degree, furthest past, furthest off after, most bank left');
for (const size of [5, 15, 28]) for (const fps of [60, 30]) { const s = R.steps.filter(x => x.size === size && x.fps === fps), mx = k => Math.max(...s.map(x => x[k] ?? Infinity));
  console.log(`  ${size} deg  ${fps} fps  ${mx('t1')} s  ${mx('past')} deg  ${mx('after')} deg  ${mx('roll')} deg`);
  check(`${size} degrees at ${fps} fps: there in ${LIMIT[size]} s, no more than 1.5 degrees past, and it stays, wings level`, mx('t1') <= LIMIT[size] && mx('past') < 1.5 && mx('after') < 1 && mx('roll') < 3); }
check('the same at 60 and 30 fps (within 0.12 s)', R.steps.filter(x => x.fps === 60).every(x => { const y = R.steps.find(z => z.fps === 30 && z.size === x.size && z.dir === x.dir); return Math.abs(x.t1 - y.t1) <= .12; }));
check('left alone for 10 s the course holds within 0.5 degrees', R.drift < .5, R.drift);
check('sweeping at 10, 20 and 30 degrees a second, the nose keeps within 4 degrees', R.sweeps.every(s => s.worst < 4), R.sweeps);
check('the aim stays within 30 degrees of the nose and 78 of the horizon, and the jet upright', R.limits.maxOff <= 31.1 && R.limits.maxSteep <= 78.5 && R.limits.invertedS < .5, R.limits);
const H = R.handover;
check('an arrow key takes the stick from the mouse, and keeps it centred when let go', H.byKeys === 'keys' && H.rollCmd === 1 && H.stays === 'keys' && H.centred.every(x => !x), H);
check('a nudge does not take it back; a real movement does, from where the nose points', H.nudge === 'keys' && H.back === 'mouse' && H.aimNear < 5, [H.nudge, H.back, H.aimNear]);
check('an idle pad never takes it; its stick does', H.idlePad === 'mouse' && H.byPad === 'pad', [H.idlePad, H.byPad]);
check('the keys fly the same with an idle pad plugged in', R.idlePadDiff === 0, R.idlePadDiff);
check('full stick on the pad gives the keys\' rates', Object.values(R.pad).every(([a, b]) => Math.abs(a - b) < .5 && Math.abs(b) > 20), R.pad);
const B = R.buttons;
check('pad buttons', B.RT > .2 && B.LT < -.2 && B.gun && B.lock && B.flares === 1 && B.target && !B.targetOff && B.next && B.cockpit && B.held && B.pause && B.resume, B);
const Q = R.mouseButtons;
check('mouse buttons', Q.gun && !Q['gun up'] && Q.lock && !Q['lock up'] && Q.flares && !Q['flares up'], Q);
const W = R.wheel, near = (a, b) => Math.abs(a - b) < .006;
check('a notch of the wheel is 6% of throttle, in pixels or lines; a trackpad moves it by the distance, not the number of its events', near(W.notch, .06) && near(W.down, -.06) && near(W.lines, .06) && near(W.trackpad, .1) && near(W.mac, .09) && W.sideways === 0 && W.huge < .3, W);
check('mouse flight switched off leaves the mouse dead; inverted, pulling back raises the aim', Q.offBy === 'keys' && !Q.offFire && Q.invertRaises);
const errors = [...game.errors]; await game.close();
for (const [k, n] of errors) console.error(`  ${k} x${n}`);
const failed = results.filter(ok => !ok).length;
if (failed || errors.length) { console.error(`\nFAIL: ${failed} of ${results.length} checks failed, ${errors.length} page errors`); process.exit(1); }
console.log(`\nall ${results.length} checks passed`);
