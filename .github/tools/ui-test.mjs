/**
 * Real-time playtest through the real UI: overlays, keys, pause, focus loss, crash, game
 * over, restart, and settings that persist across a reload. Where the soak drives the game
 * through its internals at a fixed timestep, this drives it the way a player does, in real
 * time, so it is what catches a broken overlay, key binding or audio state transition.
 *
 *   node .github/tools/ui-test.mjs [--menus] [--page file.html]
 *
 * A second page beside the first goes through the screens with the keyboard alone, leaves
 * survival runs every way there is to see that the record is kept, and leaves a flight from the
 * cockpit. --menus runs only that.
 *
 * Software rendering runs at a frame or so a second, so game time is far slower than wall
 * time here: anything that depends on the simulation advancing is polled with a deadline
 * rather than awaited for a fixed time. Screenshots of the crash and game-over screen go to
 * .github/tools/out/. Exits 1 if any check fails or the page reports an error.
 */
import { join } from 'node:path';
import { openGame, exposeSound, splice, outDir, arg, flag } from './lib.mjs';

// The aircraft to fly, and the two to choose instead of it.
const flown = arg('aircraft', 'f22'), NAMES = { f22: 'F-22', j36: 'J-36', f47: 'F-47' }, RACKS = { f22: 12, j36: 16, f47: 8 }, FLARES = { f22: 8, j36: 10, f47: 8 }, [other, later] = ['j36', 'f47', 'f22'].filter(id => id !== flown);

const results = [];
const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${detail !== undefined ? '  ' + JSON.stringify(detail) : ''}`); };
function finish(errors) {
  const failed = results.filter(ok => !ok).length;
  for (const [k, n] of errors) console.error(`  ${k} x${n}`);
  if (failed || errors.length) { console.error(`\nFAIL: ${failed} of ${results.length} checks failed, ${errors.length} page errors`); process.exit(1); }
  console.log(`\nall ${results.length} checks passed`); process.exit(0);
}
if (flag('menus')) finish(await menus());
const beside = menus();

const game = await openGame({ transform: h => splice(exposeSound(h), 'function checkGameOver(){',
  'window.__pj=playerJet;window.__pl=player;window.__st=()=>({plane:plane.name,aircraft:settings.aircraft,rack:player.missileAmmo,gameOver,paused,gameStarted,score,by:ctl.by,targetCam,cockpit:settings.cockpit,level:settings.difficulty,sens:settings.sens,hour:timeNow,time:settings.time,graphics:settings.graphics,fast:sceneRT.samples===0,mission:mission&&mission.def.id,picked:!!pickedTarget(),foes:enemies.length});window.__cam=()=>camera.position.distanceTo(playerJet.position);' +
  'window.__view=()=>({inside:inCockpit&&glassPass.enabled,m:camera.position.distanceTo(playerJet.position),canopy:playerJet.userData.canopy[0].visible,ear:snd.inCabin});window.__mt=()=>missileThreat;window.__gt=()=>gameTime;window.__mp=missilePool;window.__aimMissile=d=>{const f=new THREE.Vector3(0,0,-1).applyQuaternion(playerJet.quaternion),' +
  'p=playerJet.position.clone().addScaledVector(f,d);return !!spawnMissile(p,f.clone().negate(),new THREE.Vector3(),{mesh:playerJet,alive:true},true)};' +
  'function checkGameOver(){') });
const p = game.page, out = await outDir();
const ev = fn => p.evaluate(fn);
const shown = id => p.evaluate(i => getComputedStyle(document.getElementById(i)).display !== 'none', id);
const until = async (fn, ms) => { for (const t = Date.now(); Date.now() - t < ms; await p.waitForTimeout(250)) if (await ev(fn)) return true; return false; };
const row = (id, name) => p.evaluate(([id, name]) => { for (const r of document.querySelectorAll(`#${id} .controls-box tr`)) if (r.cells[0].textContent.startsWith(name)) return [...r.cells].map(c => c.textContent); return null; }, [id, name]);

await p.waitForFunction(() => window.__snd, null, { timeout: 90000 });
await p.waitForTimeout(3000);

// Both screens list the controls, written once: the pitch keys as they work (↑ nose down, ↓ nose
// up), the flares on C, and how the missile rack works.
const both = async (name, test) => { const r = [await row('blocker', name), await row('pause', name)]; return [r.every(c => c && test(c)), r[0]]; };
check('start and pause screens say ↑ / ↓ is nose down / up', ...await both('Nose down / up', c => c[1] === '↑ / ↓'));
check('start and pause screens list C for flares', ...await both('Flares', c => c[1] === 'C' && c[3] === 'B'));
const title = await ev(() => document.getElementById('blocker').innerText);
check('start screen explains the missile rack', /A kill puts 2 missiles back in the rack/.test(title) && /when a wave or a phase is cleared/.test(title));

// The options: a click on one sets it, is shown on both screens, and does not launch the game.
const option = (key, to) => p.click(`#blocker [data-set="${key}"][data-to='${JSON.stringify(to)}']`);
await option('difficulty', 'cadet'); await option('cockpit', true); await p.click('#blocker [data-sens="1"]');
check('options set difficulty, view and mouse speed without launching', await ev(() => { const s = window.__st(); return !s.gameStarted && s.level === 'cadet' && s.cockpit && s.sens === 1.1; }), await ev(() => window.__st()));
check('and both screens show them', await ev(() => [...document.querySelectorAll('.options')].every(o => o.querySelector('[data-to=\'"cadet"\']').className === 'on' && /1\.1/.test(o.innerText)) || [...document.querySelectorAll('.options')].map(o => o.innerHTML.length)));
await option('time', 'night'); await option('graphics', 'fast');
check('the time of day and the graphics change behind the menu', await ev(() => { const s = window.__st(); return s.hour === 'night' && s.fast; }), await ev(() => window.__st()));
// The aircraft: a card each with its picture, the one chosen lit on both screens and flying behind them.
const chosen = () => ev(() => [...document.querySelectorAll('.planes')].map(o => [...o.querySelectorAll('.next h3')].map(h => h.textContent).join()));
check('each aircraft has a card with its picture', await ev(() => { const c = [...document.querySelectorAll('#blocker .plane')]; return c.length === 3 && c.every(b => b.querySelector('img').naturalWidth === 300) && new Set(c.map(b => b.querySelector('img').src)).size === 3; }));
await option('aircraft', other);
check('choosing one changes the jet behind the menu without launching', await ev(() => window.__st().plane) === NAMES[other] && !(await ev(() => window.__st().gameStarted)) && (await chosen()).every(n => n === NAMES[other]), await chosen());
await p.reload(); await p.waitForFunction(() => window.__snd && document.querySelector('#missions .card'), null, { timeout: 90000 });
check('and it survives a reload', await ev(() => window.__st().plane) === NAMES[other] && (await chosen()).every(n => n === NAMES[other]), await chosen());
await option('aircraft', flown);
check('and they survive a reload', await ev(() => { const s = window.__st(); return s.level === 'cadet' && s.cockpit && s.sens === 1.1 && s.time === 'night' && s.hour === 'night' && s.graphics === 'fast' && s.fast; }), await ev(() => window.__st()));
await option('time', 'auto'); await option('graphics', 'high');
check('AUTO is the hour of the mission offered, and HIGH puts the picture back', await ev(() => { const s = window.__st(); return s.hour === 'morning' && !s.fast; }), await ev(() => window.__st()));
await option('difficulty', 'pilot'); await option('cockpit', false); await p.click('#blocker [data-sens="-1"]');
check('the start screen offers the missions and survival', await ev(() => document.querySelectorAll('#missions .card').length) === 7);

// And the view key.
check('start and pause screens list V for the cockpit view', ...await both('Cockpit or chase view', c => c[1] === 'V' && c[3] === 'Press right stick'));

// Volume keys on the title screen, before the audio context exists.
for (let i = 0; i < 3; i++) await p.keyboard.press('Minus');
check('volume keys work before start', await ev(() => window.__snd.volume) === 0.7, await ev(() => window.__snd.volume));
await p.click('#missions [data-fly="-1"]');
await until(() => window.__st().gameStarted && window.__snd.ctx, 10000);
check('clicking the SURVIVAL card starts the endless waves', !(await shown('blocker')) && await ev(() => window.__st().gameStarted && window.__st().mission === null));
check('audio running at start', await until(() => window.__snd.ctx.state === 'running', 5000));
check('output level is volume squared', await until(() => Math.abs(window.__snd.output.gain.value - 0.49) < 0.01, 5000),
      await ev(() => window.__snd.output.gain.value));

// With no input the jet glides from the spawn into the sea about 38 s of game time in (it
// used to hit a ridge 3 s in, before the spawn heading was chosen from the terrain), the pitch
// checks below leave it pointing anywhere, and how much game time the checks take depends on
// the machine. Put it at 1,500 m, level, so they test the game rather than a crash, and again
// before anything that needs a live player.
const clearOfGround = () => ev(() => { const j = window.__pj, pl = window.__pl; j.position.y = 1500; j.quaternion.identity();
  pl.velocity.set(0, 0, -327); pl.pitchRate = pl.yawRate = pl.rollRate = 0; });
await clearOfGround();

// The pitch keys do what the screens say.
const noseY = () => ev(() => new window.__THREE.Vector3(0, 0, -1).applyQuaternion(window.__pj.quaternion).y);
const pitchKey = async key => { const y0 = await noseY(); await p.keyboard.down(key);
  const sign = key === 'ArrowUp' ? -1 : 1, moved = await until(`(${sign}) * (new window.__THREE.Vector3(0, 0, -1).applyQuaternion(window.__pj.quaternion).y - (${y0})) > 0.05`, 15000);
  await p.keyboard.up(key); return moved; };
check('↑ pushes the nose down', await pitchKey('ArrowUp'));
check('↓ pulls the nose up', await pitchKey('ArrowDown'));

// The mouse takes the stick when it is moved, and the arrow keys take it back.
await p.mouse.move(200, 150); await p.mouse.move(330, 180, { steps: 6 });
check('moving the mouse takes the stick', await until(() => window.__st().by === 'mouse', 10000), await ev(() => window.__st().by));
await p.keyboard.down('ArrowLeft');
check('an arrow key takes it back', await until(() => window.__st().by === 'keys', 10000)); await p.keyboard.up('ArrowLeft');

// The views: V is further down; T puts the camera on the target.
await clearOfGround();
await until(() => window.__st().foes > 0, 60000); await p.keyboard.press('Tab');
check('TAB picks a target', await until(() => window.__st().picked, 5000));
await p.keyboard.press('KeyT');
check('T puts the camera on the target', await until(() => window.__st().targetCam, 5000)); await p.keyboard.press('KeyT');
check('and off it', await until(() => !window.__st().targetCam, 5000));

// The window changes size: the picture must survive it (a depth buffer once kept its old size,
// and the world went black). A framebuffer the GPU refuses is a page error, counted at the end.
await p.setViewportSize({ width: 720, height: 400 }); await p.waitForTimeout(2500);
const lit = async () => { const b = (await p.screenshot({ type: 'png' })).toString('base64'); return p.evaluate(async b => { const i = new Image(); i.src = 'data:image/png;base64,' + b; await i.decode();
  const c = document.createElement('canvas'); c.width = 32; c.height = 18; const x = c.getContext('2d'); x.drawImage(i, 0, 0, 32, 18); const d = x.getImageData(0, 0, 32, 8).data; let t = 0; for (let k = 0; k < d.length; k += 4) t += d[k] + d[k + 1] + d[k + 2]; return Math.round(t / d.length * 4 / 3); }, b); };
const sky = await lit(); check('the world is still drawn after a resize', sky > 60, sky);
await p.setViewportSize({ width: 640, height: 360 });

// The cannon.
await p.keyboard.down('Space');
check('gun audio on while trigger held', await until(() => !!window.__snd._gun && window.__pl.gunSpin > 0, 10000),
      await ev(() => ({ gun: !!window.__snd._gun, spin: window.__pl.gunSpin })));
await p.keyboard.up('Space');
check('gun audio off after release', await until(() => !window.__snd._gun, 10000));

// Focus loss mid-burst: the key-up never arrives, so blur has to release the key.
await p.keyboard.down('Space');
await until(() => !!window.__snd._gun, 10000);
await ev(() => window.dispatchEvent(new Event('blur')));
check('blur releases held keys', await until(() => !window.__snd._gun, 10000));
await ev(() => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
  document.dispatchEvent(new Event('visibilitychange'));
});
check('hidden tab pauses the game and audio', await until(() => window.__st().paused && window.__snd.ctx.state === 'suspended', 5000));
await ev(() => { delete document.hidden; delete document.visibilityState; });
await p.keyboard.up('Space');
if (await ev(() => window.__st().paused)) { await p.click('#pause h1'); await until(() => !window.__st().paused, 5000); }

// Pause with the trigger held, release it while paused, resume by clicking the overlay.
await p.keyboard.down('Space');
await until(() => !!window.__snd._gun, 10000);
await p.keyboard.press('Escape');
check('Esc shows the pause overlay', await until(() => window.__st().paused, 5000) && await shown('pause'));
check('audio suspended while paused', await until(() => window.__snd.ctx.state === 'suspended', 5000));
await p.keyboard.up('Space');
await p.keyboard.press('KeyM');
check('M mutes while paused', await ev(() => window.__snd.muted));
await p.keyboard.press('KeyM');
await p.click('#pause [data-set="invert"][data-to="false"]');
await p.click('#pause [data-set="time"][data-to=\'"dusk"\']'); await p.waitForTimeout(600);
check('the time of day changes while paused, and the game stays paused', await ev(() => { const s = window.__st(); return s.hour === 'dusk' && s.paused; }));
await p.click('#pause [data-set="time"][data-to=\'"auto"\']');
await p.click(`#pause [data-set="aircraft"][data-to='"${later}"']`);
check('an aircraft chosen while paused waits for the next flight, and says so', await ev(() => window.__st().plane) === NAMES[flown] && await ev(() => window.__st().aircraft) === later && (await ev(() => document.getElementById('pause').innerText)).includes('FROM YOUR NEXT FLIGHT'), await ev(() => window.__st().plane));
check('an option on the pause screen does not resume', await ev(() => window.__st().paused));
await p.click('#pause h1');
check('clicking the overlay resumes', await until(() => !window.__st().paused, 5000) && !(await shown('pause')));
check('audio running after resume', await until(() => window.__snd.ctx.state === 'running', 5000));
check('gun stopped after trigger released during pause', await until(() => !window.__snd._gun, 10000));

// The seeker.
await p.keyboard.down('KeyF');
check('seeker audible while F held', await until(() => window.__snd.seekGain.gain.value > 0.02, 15000),
      await ev(() => window.__snd.seekGain.gain.value));
await p.keyboard.up('KeyF');
check('seeker fades out after F released', await until(() => window.__snd.seekGain.gain.value < 0.01, 20000),
      await ev(() => window.__snd.seekGain.gain.value));

// F with an empty rack sounds the empty cue and fires nothing.
await ev(() => { window.__pl.missileAmmo = 0; });
const before = await ev(() => window.__snd._lastRackEmpty);
await p.keyboard.down('KeyF');
check('F with an empty rack sounds the empty cue', await until(() => window.__snd._lastRackEmpty > 0, 10000), await ev(() => window.__snd._lastRackEmpty));
await p.keyboard.up('KeyF');
check('an empty rack stays empty', await ev(() => window.__pl.missileAmmo) === 0 && before < 0);
await ev(() => { window.__pl.missileAmmo = 12; });

await clearOfGround();
check('the player is alive and clear of the ground for the flares and missile checks',
      await ev(() => !window.__st().gameOver && window.__pl.hp > 0 && window.__pj.position.y > 1000));

// V: into the cockpit (up to 31 m ahead of the jet's middle, in the J-36), not while paused, and back.
const inside = () => { const v = window.__view(); return v.inside && !v.canopy && v.ear && v.m < 32; }, outside = () => { const v = window.__view(); return !v.inside && v.canopy && !v.ear && v.m > 25; };
check('until then the view is from behind the jet', await until(outside, 15000), await ev(() => window.__view()));
await p.keyboard.press('KeyV');
check('V goes into the cockpit', await until(inside, 15000), await ev(() => window.__view()));
await p.waitForTimeout(1500);
await p.screenshot({ path: join(out, 'ui-cockpit.png') });
await p.keyboard.press('Escape'); await until(() => window.__st().paused, 5000);
await p.keyboard.press('KeyV');
check('V does nothing while paused', await ev(inside));
await p.click('#pause h1'); await until(() => !window.__st().paused, 5000);
await p.keyboard.press('KeyV');
check('V again goes back behind the jet', await until(outside, 15000), await ev(() => window.__view()));
await p.keyboard.press('KeyV'); await until(inside, 15000);
await clearOfGround();

// Flares: one press of C drops one salvo, with its sound. Hold it until the salvo has gone,
// let go, and wait past the 0.6 s cooldown in game time: exactly one salvo spent.
const flares0 = await ev(() => { window.__gt0 = window.__gt(); return window.__fl0 = window.__pl.flares; });
await p.keyboard.down('KeyC');
await until(() => window.__pl.flares < window.__fl0, 10000);
await p.keyboard.up('KeyC');
await until(() => window.__gt() > window.__gt0 + 1.5, 30000);
check('one press of C drops one salvo', flares0 === FLARES[flown] && await ev(() => window.__pl.flares) === flares0 - 1, [flares0, await ev(() => window.__pl.flares)]);
check('the flares sound', await ev(() => window.__snd._lastFlares > 0), await ev(() => window.__snd._lastFlares));

// A missile tracking the player raises the warning, and its tone beeps: sampled once a game
// frame over a game-second (about five beeps; software rendering runs the game far slower
// than the wall clock), it must be seen both on and off. When the missile is gone (here
// taken out of play, as one that hits, expires or is decoyed is), the warning and tone stop.
check('still alive before the missile checks (a dead player raises no warning and would pass them trivially)',
      await ev(() => !window.__st().gameOver), await ev(() => ({ hp: window.__pl.hp, y: Math.round(window.__pj.position.y) })));
await ev(() => window.__aimMissile(1500));
check('a missile tracking the player raises the warning', await until(() => window.__mt() > 0, 15000), await ev(() => window.__mt()));
const tone = { on: 0, off: 0 };
for (const [t0, wall] = [await ev(() => window.__gt()), Date.now()]; Date.now() - wall < 90000;) {
  const s = await ev(() => ({ t: window.__gt(), on: window.__snd.mslGain.gain.value > 0 }));
  if (s.t !== tone.last) { tone.last = s.t; s.on ? tone.on++ : tone.off++; }
  if (s.t > t0 + 1) break; await p.waitForTimeout(50);
}
delete tone.last;
check('the missile warning tone beeps (heard on and off)', tone.on > 0 && tone.off > 0, tone);
await ev(() => { for (const m of window.__mp) if (m.userData.active && m.userData.isEnemy) { m.userData.active = false; m.visible = false; } });
check('the warning clears when the missile is gone', await until(() => window.__mt() === 0, 15000), await ev(() => window.__mt()));
check('and its tone stops', await until(() => window.__snd.mslGain.gain.value === 0, 15000), await ev(() => window.__snd.mslGain.gain.value));

// Crash into the ground while firing, with a missile warning sounding: at game over the
// warning tone must stop with everything else.
await ev(() => window.__aimMissile(2500));
await until(() => window.__mt() > 0, 15000);
await p.keyboard.down('Space');
// One frame of ground contact costs 12.5 HP and puts the jet back on the surface, so hold it
// under the ground until the game ends. (This once passed with a single push only because
// the jet was already dying on a ridge by the spawn.)
check('ground crash ends the game', await until(() => { if (!window.__st().gameOver) window.__pj.position.y = -50; return window.__st().gameOver; }, 120000));
check('from the cockpit, the crash is seen from outside', await until(() => { const v = window.__view(); return !v.inside && v.canopy && !v.ear; }, 15000), await ev(() => window.__view()));
await p.screenshot({ path: join(out, 'ui-crash.png') });
check('gun audio stopped at game over', await until(() => !window.__snd._gun, 5000));
check('missile warning tone stopped at game over', await until(() => window.__snd.mslGain.gain.value === 0, 5000), await ev(() => window.__snd.mslGain.gain.value));
await p.keyboard.up('Space');
check('game-over screen appears', await until(() => getComputedStyle(document.getElementById('game-over')).display !== 'none', 120000));
await p.screenshot({ path: join(out, 'ui-gameover.png') });
await p.click('#end-go');
await until(() => !window.__st().gameOver, 10000);
const st = await ev(() => ({ ...window.__st(), hp: window.__pl.hp, ctx: window.__snd.ctx.state, motors: window.__snd.voices.filter(v => v.follow && v.release && !v.enemy).length }));
check('restart from the game-over screen', !st.gameOver && st.hp === 100 && st.score === 0 && !(await shown('game-over')), st);
check('audio running after restart', st.ctx === 'running');
check('and the new game starts in the cockpit', await until(inside, 15000), await ev(() => window.__view()));
await p.keyboard.down('Space');
check('gun works after restart', await until(() => !!window.__snd._gun, 10000));
await p.keyboard.up('Space');

// Back to the start screen from the pause screen, and into a mission with Enter.
await p.keyboard.press('Escape'); await until(() => window.__st().paused, 5000);
await p.click('#pause [data-go="menu"]');
check('ALL MISSIONS goes back to the start screen', await until(() => !window.__st().gameStarted && !window.__st().paused, 5000) && await shown('blocker') && !(await shown('pause')));
await p.waitForTimeout(500); await p.keyboard.press('Enter');
check('Enter launches the next mission', await until(() => window.__st().gameStarted && window.__st().mission === 'contact', 10000) && !(await shown('blocker')), await ev(() => window.__st().mission));

check('in the aircraft chosen while paused, with its own rack', await ev(() => window.__st().plane) === NAMES[later] && await ev(() => window.__st().rack) === RACKS[later], await ev(() => window.__st().plane));

// Reload: volume and the view persist.
await p.reload();
await p.waitForFunction(() => window.__snd, null, { timeout: 90000 });
check('volume persists across reload', await ev(() => window.__snd.volume) === 0.7, await ev(() => window.__snd.volume));
for (let i = 0; i < 3; i++) await p.keyboard.press('Equal');
check('+ raises the volume', await ev(() => window.__snd.volume) === 1);
await p.click('#missions [data-fly="-1"]');
check('the view persists across reload', await until(() => window.__st().gameStarted, 10000) && await until(inside, 15000), await ev(() => window.__view()));

await game.close();
finish([...game.errors.entries(), ...await beside]);

// The screens by keyboard, and what leaving a flight keeps. Returns the page's errors.
async function menus() {
  // Small and plain, and without taking the pointer, which slows a headless browser about four times.
  const g = await openGame({ viewport: { width: 320, height: 180 }, transform: h => splice(splice(splice(h, 'function lockMouse() {', 'function lockMouse() { return;'), "graphics: 'auto'", "graphics: 'fast'"), 'function checkGameOver(){',
    'window.__m={set(w,s){waveNumber=w;score=s},get(){return{flying:gameStarted&&!paused&&!gameOver,paused,gameStarted,mission:mission&&mission.def.id,level:settings.difficulty,sens:settings.sens,cockpit:inCockpit,' +
    'canopy:playerJet.userData.canopy.length>0&&playerJet.userData.canopy.every(m=>m.visible),best:progress.best,wave:progress.wave,plane:plane.name,over:gameOver&&document.getElementById("game-over").style.display!=="none",' +
    'drawn:(()=>{let n=0;playerJet.traverseVisible(m=>{if(m.isMesh)n++});return n})()}},die(){player.hp=0},ids:()=>MISSIONS.map(m=>m.id),take:id=>{settings.aircraft=id}};function checkGameOver(){') });
  const p = g.page, get = () => p.evaluate(() => window.__m.get());
  const until = async (test, ms = 15000) => { let s; for (const t = Date.now(); Date.now() - t < ms; await p.waitForTimeout(150)) if (test(s = await get())) return s; return false; };
  // The button that has the keyboard's place, as the page would say which it is.
  const focus = sel => p.focus(sel), focused = () => p.evaluate(() => { const b = document.activeElement; return b && b.tagName === 'BUTTON' ? JSON.stringify({ ...b.dataset }) : null; });
  const key = k => p.keyboard.press(k), up = () => p.evaluate(() => ['blocker', 'pause', 'game-over'].find(id => getComputedStyle(document.getElementById(id)).display !== 'none') || null);
  await p.waitForFunction(() => window.__m && document.querySelector('#missions .card'), null, { timeout: 90000 });
  const ids = await p.evaluate(() => window.__m.ids()), start = { mission: 2, other: 3 };

  await focus('#blocker [data-set="difficulty"][data-to=\'"ace"\']'); await key('Space'); let s = await get();
  check('by keyboard: Space on an option sets it, and does not launch', s.level === 'ace' && !s.gameStarted, s.level);
  check('and the option keeps the keyboard\'s place', /ace/.test(await focused() || ''), await focused());
  await focus('#blocker [data-set="difficulty"][data-to=\'"cadet"\']'); await key('Enter'); s = await get();
  check('so does Enter', s.level === 'cadet' && !s.gameStarted && /cadet/.test(await focused() || ''), [s.level, s.gameStarted, await focused()]);
  if ((await get()).gameStarted) { await p.reload(); await p.waitForFunction(() => window.__m && document.querySelector('#missions .card'), null, { timeout: 90000 }); }
  await focus('#blocker [data-sens="1"]'); await key('Space'); await key('Space'); s = await get();
  check('and pressing one twice over presses it twice', s.sens === 1.2, s.sens);

  const leave = async () => { await key('Escape'); await until(s => s.paused); await p.click('#pause [data-go="menu"]'); return until(s => !s.gameStarted); };
  for (const [k, i] of [['Space', start.mission], ['Enter', start.other]]) {
    await focus(`#missions [data-fly="${i}"]`); await key(k); const f = await until(s => s.flying, 5000);
    check(`by keyboard: ${k} on a mission's card flies that mission`, f && f.mission === ids[i], f ? f.mission : await up());
    if (!f) await p.click(`#missions [data-fly="${i}"]`).catch(() => {}); await until(s => s.flying);
    if (k === 'Enter') continue;
    await key('Space'); await p.waitForTimeout(300); s = await get(); check('and Space in flight is the gun, not the card again', s.flying && await focused() === null, await focused());
    await leave(); }
  await key('Escape'); await until(s => s.paused); await focus('#pause [data-go="menu"]'); await key('Enter');
  check('by keyboard: Enter on MAIN MENU goes there', await until(s => !s.gameStarted && !s.paused, 5000) && await up() === 'blocker', await up());
  if ((await get()).gameStarted) await leave();
  await key('Tab'); if (!await focused()) await key('Tab');      // off the end of the page and round to its start
  check('Tab moves between the buttons on the screens', await focused() !== null, await focused());

  // A survival run counts however it is left.
  const survive = async (w, n) => { await p.click('#missions [data-fly="-1"]'); await until(s => s.flying); await p.evaluate(([w, n]) => window.__m.set(w, n), [w, n]); };
  s = await get(); check('missions leave no survival record', s.best === 0 && s.wave === 0, [s.wave, s.best]);
  await survive(9, 5000); await leave(); s = await get();
  check('leaving a survival run for the menu keeps its record', s.best === 5000 && s.wave === 9, [s.wave, s.best]);
  check('and the card shows it', /WAVE 9, 5000/.test(await p.evaluate(() => document.querySelector('#missions [data-fly="-1"]').innerText)));
  await survive(11, 6000); await key('Escape'); await until(s => s.paused); await p.click('#pause [data-go="retry"]'); await until(s => s.flying); s = await get();
  check('so does RETRY', s.best === 6000 && s.wave === 11, [s.wave, s.best]);
  await p.evaluate(() => window.__m.set(3, 100)); await leave(); s = await get();
  check('and a shorter run does not lower it', s.best === 6000 && s.wave === 11, [s.wave, s.best]);
  check('it is stored', await p.evaluate(() => { const o = JSON.parse(localStorage.getItem('skystrike.progress') || '{}'); return o.best === 6000 && o.wave === 11; }));

  // Left from the cockpit, the jet behind the menu is seen from outside, with its canopy; also the
  // one that was flown when another has been chosen meanwhile.
  await p.click('#blocker [data-set="cockpit"][data-to="true"]'); await survive(1, 0);
  check('a flight in the cockpit', await until(s => s.cockpit && !s.canopy)); await leave(); s = await get();
  check('leaving it from the cockpit puts the jet behind the menu back together', !s.cockpit && s.canopy, [s.cockpit, s.canopy]);
  const [mine, next] = [arg('aircraft', 'f22'), arg('aircraft', 'f22') === 'j36' ? 'f47' : 'j36'];
  await survive(1, 0); await until(s => s.cockpit); await key('Escape'); await until(s => s.paused); await p.click(`#pause [data-set="aircraft"][data-to='"${next}"']`); await p.click('#pause [data-go="menu"]'); await until(s => !s.gameStarted);
  const a = await get(); await p.click(`#blocker [data-set="aircraft"][data-to='"${mine}"']`); const b = await get();
  check('and both aircraft, after changing to another', a.canopy && b.canopy && a.plane !== b.plane, [a.plane, a.canopy, b.plane, b.canopy]);
  // The one shot down is hidden while its wreck falls: it has to be there again when it is picked
  // after another, which was chosen in the flight it was lost in.
  await survive(1, 0); await key('Escape'); await until(s => s.paused); await p.click(`#pause [data-set="aircraft"][data-to='"${next}"']`); await key('Escape'); await until(s => s.flying);
  await p.evaluate(() => window.__m.die()); const lost = await until(s => s.over, 60000);
  await p.click('#game-over [data-go="menu"]'); await until(s => !s.gameStarted); const other = await get();
  await p.click(`#blocker [data-set="aircraft"][data-to='"${mine}"']`); const again = await get();
  check('so is the one just shot down, picked again after another', lost && other.plane === a.plane && again.plane === b.plane && other.drawn === a.drawn && again.drawn === b.drawn, [other.plane, other.drawn, a.drawn, again.plane, again.drawn, b.drawn]);
  await g.close(); return [...g.errors.entries()];
}
