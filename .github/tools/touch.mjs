/**
 * Flying on a phone: the tilt, the touch buttons, the phone's HUD, and the window's size through a
 * turn of the phone. In a page that says it is a phone (a touch screen, no mouse), with made-up
 * readings from the motion sensor and real touches through the browser's own hit testing.
 *
 *   node .github/tools/touch.mjs [--part steer|buttons|screen] [--no-render] [--page file.html]
 *
 * steer
 * 1. Gravity. The phone held at 15 to 140 degrees from flat and leant either way, in all four
 *    orientations of the screen, as the three angles a browser would give: `side` and `lift` come
 *    out as it was held.
 * 2. Steering. Leant right the jet turns right, lifted it climbs, and back where it was held at the
 *    start it flies straight on; the further the faster; the same at 60 and 30 fps; the nose keeps up
 *    with the aim; a shaking hand does not move it; it stays upright. Held at 40 degrees or lying on
 *    one's back is all the same, and LEVEL takes the present hold as straight ahead.
 * 3. Drag. The thumb does the same where there is no sensor or STEERING is THUMB, and INVERT inverts.
 * buttons
 * 4. Each button does what it says, pressed where it is drawn; two and three fingers at once; the
 *    slider; a tap that is over before the next frame; that a finger still down when the game pauses holds nothing after it; and that keys, pad and
 *    touch hand the stick over.
 * 5. Permission. Launched only once the player has answered; refused, the thumb steers. The screen is
 *    kept awake while flying and at no other time, however late the browser answers; and on a computer
 *    with a touch screen too, the first tap of a finger does what it was on.
 * screen
 * 6. The picture fills the window when the phone is turned, even where the browser sends its one
 *    `resize` with the old size in window.innerWidth, as an iPhone's does; upright the game waits, whatever
 *    is pressed, and goes on by itself when it is turned.
 * 7. At fourteen sizes, three with a notch, three with a bar over the top edge and five of a tablet upright: no button over another, over the HUD's readings or off the safe
 *    part of the screen, and none under 40 px. Frames of each to .github/tools/out/: look at them.
 *
 * It cannot show what a real phone's sensor, browser or GPU does. Exits 1 on a failed check.
 */
import { join } from 'node:path';
import { openGame, stepper, splice, arg, flag, outDir } from './lib.mjs';

const part = arg('part', ''), out = await outDir(), want = p => !part || part === p;
const results = [], errors = [], check = (name, ok, detail) => { results.push(!!ok); console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${detail !== undefined ? '  ' + JSON.stringify(detail) : ''}`); };
const X = `window.__x = { hud: drawHUD, tilt, touch, view, launch, spawnEnemy, addKillNotification, hudLayout, hudCanvas, get keep(){return _indKeep}, objectiveBox, sizes(){return [renderer.domElement.clientWidth,renderer.domElement.clientHeight,hudCanvas.clientWidth,hudCanvas.clientHeight,Math.round(camera.aspect*1000)]},
  get targetCam(){return targetCam}, get chosen(){return chosenTarget}, hold(){waveState='hold'}, threat(v){missileThreat=v}, get wingT(){return wingman.attackT+wingman.queued}, rest(){wingman.cd=wingman.attackT=wingman.queued=0}, endGame, toMenu };\nwindow.__g = {`;
// `answer`: what the player says when the page asks for the sensor, or null for a browser that has none to ask.
async function phone(w, h, answer = 'granted', transform = x => splice(stepper(x), 'window.__g = {', X), isMobile = true) {
  const g = await openGame({ viewport: { width: w, height: h }, context: { hasTouch: true, isMobile }, transform: html => transform(html).replace('<script type="module">', `<script>
    if (!${isMobile}) { const M = window.matchMedia.bind(window); window.matchMedia = q => q === '(pointer: coarse)' ? { matches: false } : M(q); }   // Chrome calls any page with touch a coarse one
    window.__asked = 0; window.__turn = 90; Object.defineProperty(window, 'orientation', { get: () => window.__turn }); HTMLElement.prototype.requestFullscreen = undefined;
    window.__locks = { held: 0, asks: [], answer() { for (const a of this.asks.splice(0)) a(); } };   // a wake lock that is given when the check says
    Object.defineProperty(navigator, 'wakeLock', { value: { request: () => new Promise(r => window.__locks.asks.push(() => { const L = window.__locks; L.held++; r({ released: false, release() { if (!this.released) { this.released = true; L.held--; } return Promise.resolve(); } }); })) } });
    DeviceOrientationEvent.requestPermission = ${answer === null ? 'undefined' : `() => { window.__asked++; return new Promise(r => { window.__answer = () => r('${answer}'); }); }`};
  </script>\n<script type="module">`) });
  const p = g.page; await p.waitForFunction(() => window.__g || window.__live, null, { timeout: 90000 });
  // A phone held so, as the browser gives it: alpha, beta and gamma from the direction of up.
  await p.evaluate(() => { const D = 180 / Math.PI;
    window.hold = (side, lift, turn = 90, send = true) => { const s = side / D, l = lift / D, a = turn / D;
      const sx = -Math.sin(s), sy = Math.cos(s) * Math.sin(l), z = Math.cos(s) * Math.cos(l), x = sx * Math.cos(a) + sy * Math.sin(a), y = -sx * Math.sin(a) + sy * Math.cos(a);
      let b = Math.asin(Math.max(-1, Math.min(1, y))) * D, g = Math.atan2(-x, z) * D; if (Math.abs(g) > 90) { b = 180 - b; if (b > 180) b -= 360; g -= 180 * Math.sign(g); }
      window.__turn = turn; if (send) window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 77, beta: b, gamma: g })); return [b, g]; }; });
  g.fly = async i => { await p.evaluate(i => { const G = window.__g; G.snd.init = () => {}; window.__x.launch(i); window.__answer && window.__answer(); }, i); await p.evaluate(() => new Promise(r => setTimeout(r, 30))); };
  g.done = async () => { errors.push(...g.errors.keys()); await g.close(); };
  return g;
}

async function steer() {
  const g = await phone(844, 390), p = g.page; await g.fly(-1);
  const R = await p.evaluate(() => {
    const G = window.__g, T = G.THREE, x = window.__x, deg = 180 / Math.PI, o = {}, f = new T.Vector3(), u = new T.Vector3();
    o.worst = 0; for (const turn of [0, 90, -90, 180]) for (const lift of [15, 45, 89, 91, 140]) for (const side of [-30, -5, 0, 12, 40]) { window.hold(side, lift, turn); o.worst = Math.max(o.worst, Math.abs(x.tilt.side * deg - side), Math.abs(x.tilt.lift * deg - lift)); }
    window.dispatchEvent(new DeviceOrientationEvent('deviceorientation')); o.emptyIgnored = Number.isFinite(x.tilt.side);
    const nose = () => f.set(0, 0, -1).applyQuaternion(G.jet.quaternion), head = () => Math.atan2(nose().x, -f.z) * deg, climb = () => Math.asin(nose().y) * deg, wrap = a => ((a + 540) % 360) - 180;
    const frame = dt => { G.frame(dt, false); if (G.jet.position.y < 900 || G.jet.position.y > 4000) G.jet.position.y = 1500; };
    const reset = (side = 0, lift = 40, turn = 90, dt = 1 / 60) => { for (const k in G.keys) G.keys[k] = false; G.restart(); x.hold(); G.settings.sens = 1; G.settings.invert = false; G.jet.position.set(0, 1500, 0); window.hold(side, lift, turn); for (let t = 0; t < .9; t += dt) frame(dt); };
    // Held over for 3 s after half a second to get there: how fast it turned, and how far behind the aim the nose was.
    const fly = (ds, dl, { dt = 1 / 60, side = 0, lift = 40, turn = 90 } = {}) => { reset(side, lift, turn, dt); window.hold(side + ds, lift + dl, turn); let lag = 0, tip = 1; for (let t = 0; t < 2; t += dt) frame(dt); const h0 = head(), c0 = climb(); let t = 0;
      for (; t < 1 - 1e-6; t += dt) { frame(dt); lag = Math.max(lag, nose().angleTo(G.mouse.aim) * deg); tip = Math.min(tip, u.set(0, 1, 0).applyQuaternion(G.jet.quaternion).y); }
      const r = { turn: wrap(head() - h0) / t, climb: (climb() - c0) / t, lag, tip }; window.hold(side, lift, turn); for (let s = 0; s < 1.5; s += dt) frame(dt); const a = nose().clone(); for (let s = 0; s < 3; s += dt) frame(dt); r.drift = a.angleTo(nose()) * deg;
      r.bank = Math.abs(Math.asin(u.set(1, 0, 0).applyQuaternion(G.jet.quaternion).y)) * deg; for (const k in r) r[k] = +r[k].toFixed(2); return r; };
    o.right = fly(25, 0); o.left = fly(-25, 0); o.half = fly(12, 0); o.right30 = fly(25, 0, { dt: 1 / 30 }); o.up = fly(0, 6); o.down = fly(0, -6); o.up30 = fly(0, 6, { dt: 1 / 30 });
    o.other = fly(25, 0, { turn: -90 }); o.bed = fly(25, 0, { lift: 135 }); o.bedUp = fly(0, 6, { lift: 135 }); o.leant = fly(25, 0, { side: 8 }); o.corner = fly(18, 6);
    reset(); const s0 = nose().clone(); let seed = 1; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647 - .5; for (let i = 0; i < 600; i++) { window.hold(rnd() * 3, 40 + rnd() * 3); frame(1 / 60); } o.shake = +(s0.angleTo(nose()) * deg).toFixed(2);
    reset(); window.hold(20, 55); for (let i = 0; i < 60; i++) frame(1 / 60); x.tilt.settle = .6; for (let i = 0; i < 120; i++) frame(1 / 60); const l0 = nose().clone(); for (let i = 0; i < 120; i++) frame(1 / 60); o.level = +(l0.angleTo(nose()) * deg).toFixed(2);
    // A flick of 12 or 20 degrees in a tenth of a second, held, then level again: how far the nose has gone a quarter and half
    // a second after the hand began, how far it goes on once the phone is levelled, and how far it then comes back.
    const flick = (side, up, dt = 1 / 60) => { reset(); window.hold(0, 40); for (let t = 0; t < 1; t += dt) frame(dt); const at = k => window.hold(side * k, 40 + up * k), ang = a => a.angleTo(nose()) * deg, n0 = nose().clone(), r = {};
      for (let i = 1, N = Math.round(1 / dt); i <= N; i++) { at(Math.min(1, i * dt / .1)); frame(dt); if (i === Math.round(.25 / dt)) r.quarter = +ang(n0).toFixed(1); if (i === Math.round(.5 / dt)) r.half = +ang(n0).toFixed(1); }
      const n1 = nose().clone(); let far = 0; for (let i = 1, N = Math.round(1.5 / dt); i <= N; i++) { at(Math.max(0, 1 - i * dt / .1)); frame(dt); far = Math.max(far, ang(n1)); } r.on = +far.toFixed(1); r.back = +(far - ang(n1)).toFixed(1); return r; };
    // Tilted hard up and across for six seconds: the steepest the nose gets (the aim stops at 78).
    reset(); window.hold(18, 52); o.steep = 0; for (let i = 0; i < 360; i++) { frame(1 / 60); o.steep = Math.max(o.steep, Math.abs(climb())); } o.steep = +o.steep.toFixed(1);
    window.hold(0, 40); for (let i = 0; i < 180; i++) frame(1 / 60); o.steepBank = +(Math.abs(Math.asin(u.set(1, 0, 0).applyQuaternion(G.jet.quaternion).y)) * deg).toFixed(1); o.steepUp = u.set(0, 1, 0).applyQuaternion(G.jet.quaternion).y;
    reset(); window.hold(10, 45); frame(0); frame(1 / 60); frame(0); for (let i = 0; i < 30; i++) frame(1 / 60); o.still = [+x.touch.x.toFixed(2), +x.touch.y.toFixed(2)];
    o.flicks = [[12, 0], [20, 0], [0, 12], [0, 20]].map(([a, b]) => flick(a, b)); o.flicks30 = [[12, 0], [0, 12]].map(([a, b]) => flick(a, b, 1 / 30));
    G.settings.steer = 'thumb'; const drag = (dx, dy, inv = false) => { reset(); G.settings.invert = inv; window.hold(25, 40); x.touch.held = { steer: { k: 'steer', x0: 200, y0: 200, x: 200 + dx, y: 200 + dy } }; for (let i = 0; i < 60; i++) frame(1 / 60); const h0 = head(), c0 = climb(); for (let i = 0; i < 60; i++) frame(1 / 60); const r = [+wrap(head() - h0).toFixed(1), +(climb() - c0).toFixed(1)]; x.touch.held = {}; return r; };
    o.dragRight = drag(60, 0); o.dragUp = drag(0, -25); o.dragInv = drag(0, -25, true); o.noDrag = drag(0, 0); G.settings.steer = 'tilt';
    return o; });
  check('gravity: how it is held comes out right in every orientation (within 0.01 degrees), and an empty reading is ignored', R.worst < .01 && R.emptyIgnored, +R.worst.toFixed(5));
  const near = (a, b, e) => Math.abs(a - b) <= e;
  check('leant right it turns right, left left, at 54 to 61 degrees a second', R.right.turn > 54 && R.right.turn < 61 && near(R.left.turn, -R.right.turn, 1), [R.right, R.left]);
  check('leant half as far it turns half to three quarters as fast', R.half.turn > R.right.turn * .5 && R.half.turn < R.right.turn * .75, R.half.turn);
  check('lifted it climbs, lowered it dives', R.up.climb > 5 && near(R.down.climb, -R.up.climb, 1), [R.up.climb, R.down.climb]);
  check('the same at 30 fps', near(R.right30.turn, R.right.turn, 1.5) && near(R.up30.climb, R.up.climb, 1), [R.right30.turn, R.up30.climb]);
  const all = [R.right, R.left, R.half, R.up, R.down, R.other, R.bed, R.leant, R.corner];
  check('the nose keeps within 8 degrees of the aim, and the jet the right way up', all.every(r => r.lag < 8 && r.tip > 0), [Math.max(...all.map(r => r.lag)), Math.min(...all.map(r => r.tip))]);
  check('held level again it flies straight on, wings level', all.every(r => r.drift < .5 && r.bank < 3), [Math.max(...all.map(r => r.drift)), Math.max(...all.map(r => r.bank))]);
  check('the other way up, on one\'s back, or held a little crooked is the same', near(R.other.turn, R.right.turn, 1) && near(R.bed.turn, R.right.turn, 1) && near(R.leant.turn, R.right.turn, 1) && near(R.bedUp.climb, R.up.climb, 1), [R.other.turn, R.bed.turn, R.leant.turn, R.bedUp.climb]);
  check('a hand shaking by 1.5 degrees does not move it', R.shake < .5, R.shake);
  const fl = [...R.flicks, ...R.flicks30];
  check('a flick of the wrists is answered at once: 4 degrees in 0.25 s and 14 in 0.5 s from when the hand begins', fl.every(f => f.quarter >= 4 && f.half >= 14), fl.map(f => [f.quarter, f.half]));
  check('levelled again the nose stops: 7 degrees on at most, and no more than 3.5 back', fl.every(f => f.on <= 7 && f.back <= 3.5), fl.map(f => [f.on, f.back]));
  check('held hard up and across, the nose stays within 2 degrees of the steepest climb and never goes over the top, and levelled again it is upright', R.steep < 80 && R.steepBank < 3 && R.steepUp > 0, [R.steep, R.steepBank, R.steepUp]);
  check('it still steers after a frame that took no time', R.still[0] > .3 && R.still[1] > .1, R.still);
  check('LEVEL takes the present hold as straight ahead', R.level < .5, R.level);
  check('the thumb steers the same way with STEERING on THUMB, and INVERT inverts', R.dragRight[0] > 40 && R.dragUp[1] > 3 && R.dragInv[1] < -3 && near(R.noDrag[0], 0, .5), [R.dragRight, R.dragUp, R.dragInv, R.noDrag]);
  await g.done();
}

async function buttons() {
  let g = await phone(844, 390), p = g.page; const cdp = await p.context().newCDPSession(p);
  const fingers = new Map(), send = type => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...fingers].map(([id, [x, y]]) => ({ x, y, id })) });
  const down = async (id, x, y) => { fingers.set(id, [x, y]); await send('touchStart'); }, move = async (id, x, y) => { fingers.set(id, [x, y]); await send('touchMove'); }, 
    up = async id => { const [x, y] = fingers.get(id); fingers.delete(id); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ x, y, id }] }); };   // the fingers lifted, not those left: and Chrome takes one such a sequence, so the rest go together
  const lift = async () => { fingers.clear(); await send('touchEnd'); };
  const at = k => p.evaluate(k => { const r = document.querySelector(`#touch [data-t="${k}"]`).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, k);
  const frames = (n = 2) => p.evaluate(n => { for (let i = 0; i < n; i++) window.__g.frame(1 / 60, false); const G = window.__g, x = window.__x, c = G.ctl; return { by: c.by, fire: c.fire, lock: c.lock, flare: c.flare, flares: G.player.flares, special: G.player.specialT, wing: x.wingT, thr: +G.player.throttle.toFixed(2), paused: G.paused, pit: G.settings.cockpit, tcam: x.targetCam, chosen: !!x.chosen, yaw: c.yaw, settle: x.tilt.settle, held: Object.keys(x.touch.held) }; }, n);

  // Through the page's own screen: a real tap on a mission's card.
  await p.evaluate(() => { window.__g.snd.init = () => {}; });
  await p.locator('#missions [data-fly="0"]').tap(); const asked = await p.evaluate(() => [window.__asked, window.__g.gameStarted]);
  await p.locator('#missions [data-fly="0"]').tap(); const twice = await p.evaluate(() => [window.__asked, window.__g.gameStarted]);
  await p.evaluate(() => { window.__answer(); return new Promise(r => setTimeout(r, 30)); });
  check('asked for the sensor once, and launched only when the player has answered', asked[0] === 1 && !asked[1] && twice[0] === 1 && !twice[1] && await p.evaluate(() => window.__g.gameStarted), [asked, twice]);
  await p.evaluate(() => { const x = window.__x; window.hold(0, 40); window.__g.player.hp = 1e9; x.spawnEnemy({}); x.spawnEnemy({}); });
  let s = await frames(60); check('touch has the stick from the start, and the controls are up', s.by === 'touch' && await p.locator('#touch').isVisible(), s.by);
  await down(1, ...await at('fire')); s = await frames(); const a = s.fire; await down(2, ...await at('lock')); await down(3, ...await at('flare')); s = await frames(); const b = [s.fire, s.lock, s.flare, s.flares];
  await up(1); s = await frames(); const c = [s.fire, s.lock]; await lift(); s = await frames();
  check('GUN, MISSILE and FLARES, alone, all three at once, and GUN let go before the others', a && b[0] && b[1] && b[2] && b[3] === 7 && !c[0] && c[1] && !s.fire && !s.lock && !s.flare, [a, b, c, s.held]);
  const tap = async k => { await down(9, ...await at(k)); await up(9); return frames(); };
  const press = async k => { await down(9, ...await at(k)); const r = await frames(); await up(9); await frames(); return r; };
  const quick = []; for (const k of ['flare', 'special', 'wingman', 'fire']) { await p.evaluate(() => { const P = window.__g.player; P.specialCd = P.specialT = P.flareCooldown = 0; window.__x.rest(); });
    const was = await frames(1); await down(8, ...await at(k)); await up(8); const r = await frames(1), after = await frames(1); quick.push(k === 'flare' ? was.flares - after.flares === 1 : k === 'special' ? r.special > 0 : k === 'wingman' ? r.wing > 0 : r.fire && !after.fire); await frames(3); }
  await p.evaluate(() => { const P = window.__g.player; P.specialCd = P.specialT = 0; window.__x.rest(); });
  check('a tap that is over before the next frame still counts, once', quick.every(Boolean), quick);
  check('the jet\'s ability and the wingman', (await press('special')).special > 0 && (await press('wingman')).wing > 0);
  const n = await tap('next'), t1 = await tap('tcam'), t2 = await tap('tcam'), v1 = await tap('view'), v2 = await tap('view');
  check('NEXT, TARGET and VIEW', n.chosen && t1.tcam && !t2.tcam && v1.pit && !v2.pit, [n.chosen, t1.tcam, t2.tcam, v1.pit, v2.pit]);
  check('LEVEL', (await tap('level')).settle > 0);
  const r = await p.evaluate(() => { const r = document.querySelector('#t-thr').getBoundingClientRect(); return { x: r.x + r.width / 2, top: r.top, bottom: r.bottom }; });
  await down(4, r.x, r.top + 2); const full = (await frames()).thr; await move(4, r.x + 60, (r.top + r.bottom) / 2); const half = (await frames()).thr; await move(4, r.x, r.bottom + 30); const none = (await frames()).thr; await up(4); await frames(30);
  check('the throttle goes where the slider is put, follows the finger off it, and stays', full === 1 && Math.abs(half - .5) < .02 && none === 0 && (await frames()).thr === 0, [full, half, none]);
  await down(5, ...await at('fire')); await frames(); await tap('pause'); const off = await p.evaluate(() => [window.__g.paused, document.getElementById('touch').style.display]);
  fingers.clear(); await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  await p.locator('#pause .controls-box').first().tap({ position: { x: 5, y: 5 } }); const still = await p.evaluate(() => window.__g.paused);
  await p.locator('#resume').tap(); s = await frames();
  check('PAUSE takes the controls away, a tap among the options does not resume, a tap above does, and nothing is held', off[0] && off[1] === 'none' && still && !s.paused && !s.fire && !s.held.length, [off, still, s.paused, s.held]);
  await p.evaluate(() => { window.__g.keys.ArrowLeft = true; }); const k = await frames(); await p.evaluate(() => { window.__g.keys.ArrowLeft = false; window.hold(20, 40); }); const k2 = await frames(30), hidden = !await p.locator('#touch').isVisible(); await p.touchscreen.tap(300, 200); const back = await frames();
  check('a key takes the stick and puts the touch controls away; the tilt alone does not take it back; a touch does', k.by === 'keys' && k2.by === 'keys' && hidden && back.by === 'touch', [k.by, k2.by, hidden, back.by]);
  await p.evaluate(() => { const o = [...document.querySelectorAll('#pause .options [data-vol], #pause .options [data-mute]')]; window.__rows = []; for (const b of o) { document.querySelector('#pause .options ' + (b.dataset.mute ? '[data-mute]' : `[data-vol="${b.dataset.vol}"]`)).click(); window.__rows.push([...document.querySelectorAll('#pause .options>div')].at(-1).textContent); } });
  const rows = await p.evaluate(() => window.__rows); check('SOUND on the screens turns it down, up and off', /\d+%/.test(rows[0]) && rows[0] !== rows[1] && /MUTED/.test(rows[2]), rows);
  await g.done();

  // Kept awake in flight and only then.
  g = await phone(844, 390); p = g.page; await g.fly(-1);
  const wake = await p.evaluate(async () => { const G = window.__g, x = window.__x, L = window.__locks, o = {}, settle = () => new Promise(r => setTimeout(r, 5)), look = async k => { await settle(); o[k] = L.held; };
    L.answer(); await look('flying'); G.togglePause(); await look('paused'); G.togglePause(); G.togglePause(); L.answer(); await look('late, paused'); G.togglePause(); L.answer(); await look('again');
    x.endGame('dead'); await look('over'); x.launch(-1); x.toMenu(); L.answer(); await look('late, menu'); x.launch(-1); x.endGame('dead'); x.launch(-1); L.answer(); await look('third'); G.togglePause(); G.togglePause(); L.answer(); await look('resumed'); x.toMenu(); await look('menu'); return o; });
  check('the screen is kept awake by one lock in flight, and by none at any other time', JSON.stringify(Object.values(wake)) === '[1,0,0,1,0,0,1,1,0]', wake); await g.done();

  // A computer with a mouse and a touch screen: nothing says a finger is coming until it is there.
  g = await phone(1280, 720, null, undefined, false); p = g.page; const mouse = await p.evaluate(() => !document.body.classList.contains('by-touch'));
  await p.locator('#blocker .options [data-set="difficulty"]:text("CADET")').tap(); const first = await p.evaluate(() => window.__g.settings.difficulty); await p.waitForTimeout(600);
  const now = await p.evaluate(() => [document.body.classList.contains('by-touch'), /TAP/.test(document.getElementById('resume').textContent), /TOUCH/.test(document.querySelector('.controls-box').textContent)]);
  check('the first tap of a finger works, and the screens are for touch after it', mouse && first === 'cadet' && now.every(Boolean), [mouse, first, now]); await g.done();

  // Refused, and a browser that has no sensor and so nothing to ask.
  for (const [name, answer] of [['refused', 'denied'], ['no sensor', null]]) { g = await phone(844, 390, answer); p = g.page; await g.fly(-1);
    const o = await p.evaluate(() => { const G = window.__g, x = window.__x; x.hold(); window.dispatchEvent(new DeviceOrientationEvent('deviceorientation')); for (let i = 0; i < 5; i++) G.frame(1 / 60, false); return { started: G.gameStarted, ok: x.tilt.ok, hint: document.getElementById('t-hint').textContent, level: getComputedStyle(document.querySelector('[data-t=level]')).display, says: /refused/.test(document.querySelector('.options').textContent) }; });
    const c2 = await p.context().newCDPSession(p), pt = (x, y) => [{ x, y, id: 1 }]; await c2.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(250, 250) }); await c2.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(310, 250) });
    const yaw = await p.evaluate(() => { const G = window.__g, f = new G.THREE.Vector3(), h = () => { f.set(0, 0, -1).applyQuaternion(G.jet.quaternion); return Math.atan2(f.x, -f.z); }, a = h(); for (let i = 0; i < 60; i++) G.frame(1 / 60, false); return (h() - a) * 180 / Math.PI; });
    check(`${name}: it launches all the same, says DRAG TO STEER, and a dragged thumb steers`, o.started && !o.ok && /DRAG/.test(o.hint) && o.level === 'none' && o.says === (answer === 'denied') && yaw > 15, [o, +yaw.toFixed(1)]); await g.done(); }
}

async function screen() {
  // The game in real time here, as its own loop runs it: what is tested is what the browser tells it.
  const live = h => splice(h, 'const snd = new SoundEngine();', 'const snd = new SoundEngine(); window.__live = { get size(){const c=renderer.domElement;return [c.clientWidth,c.clientHeight,hudCanvas.clientWidth,hudCanvas.clientHeight,+camera.aspect.toFixed(2)]}, get paused(){return paused}, get started(){return gameStarted}, get t(){return playerJet.position.toArray().join()}, menuGo };').replace("graphics: 'auto'", "graphics: 'fast'").replace('const USE_VOLUMETRIC_CLOUDS = true;', 'const USE_VOLUMETRIC_CLOUDS = false;');
  const turning = async () => { const g = await phone(390, 760, null, live), p = g.page;
    await p.evaluate(() => { let old = [innerWidth, innerHeight]; Object.defineProperty(window, 'innerWidth', { get: () => old[0], configurable: true }); Object.defineProperty(window, 'innerHeight', { get: () => old[1], configurable: true }); });
    await p.evaluate(() => document.getElementById('blocker').click());
    const waits = await p.waitForFunction(() => window.__live.paused, null, { timeout: 20000 }).then(() => true, () => false), says = await p.locator('.turn').isVisible().catch(() => false);
    const stays = []; const held = async () => stays.push(await p.evaluate(() => window.__live.paused && window.__live.t));
    await held(); await p.locator('.turn').tap(); await held(); await p.keyboard.press('Escape'); await held(); await p.evaluate(() => window.__live.menuGo()); await held();
    await p.setViewportSize({ width: 844, height: 330 }); await p.waitForTimeout(2500);
    const size = await p.evaluate(() => window.__live.size), goes = await p.evaluate(() => window.__live.started && !window.__live.paused); await g.done(); return { waits, says, stays, size, goes }; };
  const T = await turning();
  check('turned, the picture and the HUD fill the window though innerWidth is still the old one', JSON.stringify(T.size) === JSON.stringify([844, 330, 844, 330, 2.56]), T.size);
  check('upright the game waits and says why, whatever is pressed; turned it goes on', T.waits && T.says && T.goes && T.stays.every(t => t && t === T.stays[0]), T);
  if (!part && arg('page', '')) return;
  const g = await phone(844, 390), p = g.page, cdp = await p.context().newCDPSession(p); await g.fly(1); const bad = [];
  // The boxes at the top as the HUD draws them, not as its layout says.
  await p.evaluate(() => { const c = window.__x.hudCanvas.getContext('2d'), f = c.fillRect.bind(c); window.__boxes = {}; c.fillRect = (x, y, w, h) => { const k = w === 150 && h === 36 ? 'phase' : h === 24 ? 'tape' : ''; if (k) window.__boxes[k] = [k, x, y, x + w, y + h + (k === 'tape' ? 6 : 0)]; f(x, y, w, h); }; });
  for (const [w, h, side, bottom, top = 0] of [[667, 331, 0, 0], [740, 340, 0, 0], [863, 360, 0, 0], [844, 369, 47, 21], [932, 430, 59, 21], [1024, 768, 0, 20], [1366, 1024, 0, 20], [600, 960, 0, 0], [744, 1133, 0, 20], [768, 1024, 0, 0], [820, 1180, 0, 20],
    [768, 1024, 0, 20, 24], [1024, 768, 0, 20, 24], [932, 430, 59, 21, 24]]) {
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: side, right: side, bottom, top } }); await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(150);
    const r = await p.evaluate(render => { const G = window.__g, x = window.__x; x.tilt.ok = true; G.player.hp = 64; G.jet.position.y = 1500; if (!G.enemies.length) x.spawnEnemy({}, 'bomber'); for (let i = 0; i < 3; i++) G.frame(1 / 30, false); x.addKillNotification(200, 2, { name: 'INTERCEPTOR' }); x.addKillNotification(200, 2, { name: 'INTERCEPTOR' }); window.__boxes = {}; G.frame(1 / 30, render); if (!render) x.hud();
      const L = x.hudLayout(innerWidth, innerHeight), o = x.objectiveBox(innerWidth, innerHeight), ry = L.ry + L.rr, rx = L.rx - L.rr - 14;
      const rects = [...document.querySelectorAll('#touch [data-t]')].map(e => { const b = e.getBoundingClientRect(); return [e.dataset.t, b.left, b.top, b.right, b.bottom, e.classList.contains('tb') && !e.classList.contains('top')]; });
      return { rects, boxes: [['objective', o.x, o.y, o.x + o.w, o.y + o.h], ['radar', L.rx - L.rr, L.ry - L.rr, L.rx + L.rr, L.ry + L.rr], ['data', rx - L.kw, ry - 56, rx, ry], ...Object.values(window.__boxes)], keep: [...x.keep], view: { ...x.view } }; }, !flag('no-render'));
    const hit = (a, b) => { // round buttons by their circles
      const A = [(a[1] + a[3]) / 2, (a[2] + a[4]) / 2, (a[3] - a[1]) / 2], B = [(b[1] + b[3]) / 2, (b[2] + b[4]) / 2, (b[3] - b[1]) / 2];
      if (a[5] && b[5]) return Math.hypot(A[0] - B[0], A[1] - B[1]) < A[2] + B[2] + 3; if (b[5]) return hit(b, a);
      if (a[5]) { const x = Math.max(b[1], Math.min(A[0], b[3])), y = Math.max(b[2], Math.min(A[1], b[4])); return Math.hypot(A[0] - x, A[1] - y) < A[2] + 1; } return a[1] < b[3] && a[3] > b[1] && a[2] < b[4] && a[4] > b[2]; };
    const list = [...r.rects, ...r.boxes];
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) if (hit(list[i], list[j])) bad.push(`${w}x${h}: ${list[i][0]} on ${list[j][0]}`);
    for (const q of list) if (q[1] < side || q[2] < top || q[3] > w - side || q[4] > h - bottom) bad.push(`${w}x${h}: ${q[0]} off the safe area`);
    for (const q of r.rects) if (q[3] - q[1] < 40 || q[4] - q[2] < 40) bad.push(`${w}x${h}: ${q[0]} is ${(q[3] - q[1]).toFixed(0)}x${(q[4] - q[2]).toFixed(0)} px`);
    if (r.view.l !== side || r.view.b !== bottom || r.view.t !== top) bad.push(`${w}x${h}: insets read as ${JSON.stringify(r.view)}`);
    for (const k of ['phase', 'tape', 'objective']) { const q = r.boxes.find(b => b[0] === k); let held = false;
      for (let i = 0; q && i < r.keep.length; i += 4) held ||= r.keep[i] <= q[1] && r.keep[i + 1] <= q[2] && r.keep[i + 2] >= q[3] && r.keep[i + 3] >= q[4]; if (!held) bad.push(`${w}x${h}+${top}: ${k} ${q ? 'is in no keep-out' : 'was not drawn'}`); }
    if (!flag('no-render')) await p.screenshot({ path: join(out, `touch-${w}x${h}${top ? '-top' + top : ''}.png`) });
  }
  check('at fourteen sizes nothing is on anything else, off the safe area or too small to press', !bad.length, bad);
  await g.done();
}

await Promise.all([want('steer') && steer(), want('buttons') && buttons(), want('screen') && screen()]);
const failed = results.filter(ok => !ok).length;
for (const e of errors) console.error('  ' + e);
if (failed || errors.length) { console.error(`\nFAIL: ${failed} of ${results.length} checks failed, ${errors.length} page errors`); process.exit(1); }
console.log(`\nall ${results.length} checks passed`);
