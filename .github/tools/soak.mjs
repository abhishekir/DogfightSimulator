/**
 * Soak playtest: a bot flies the real game at a fixed timestep, rendering only now and
 * then, auto-restarting on death, with a watchdog run after every step. It covers minutes
 * of game time in seconds of wall clock, and catches what a short session cannot: NaN,
 * pool leaks, voices that are never released, audio that falls out of step with the
 * game, and exceptions on rare paths (deaths, restarts, pauses mid-burst).
 *
 *   node .github/tools/soak.mjs [--minutes 10] [--pilot bot|person [--mouse|--touch]] [--level pilot] [--tag name] [--screens] [--page file.html]
 *
 * The bot pursues the nearest enemy with lead, fires guns and missiles, sometimes flies
 * erratically, sometimes dives into the ground on purpose, and pauses and resumes at
 * random. --screens saves one frame per game-minute to .github/tools/out/.
 *
 * --pilot person swaps the bot for a pilot that flies like a person (person.mjs): it
 * steers by what the HUD draws, with a reaction delay and aim noise, never crashes on
 * purpose and never flies erratically, at a 1280x720 window. That is the pilot to measure
 * difficulty with. For either pilot the soak reports, per life and in total: the time to
 * the first kill, kills per minute split into gun and missile kills, hits per round fired,
 * missiles fired without a lock, and deaths per wave other than forced crashes. --tag
 * writes those figures to .github/tools/out/soak-<tag>.json as well. --mouse has the person fly
 * with the mouse rather than the keys, --touch by tilting a phone, and --level plays at that difficulty.
 *
 * Exits 1 on any watchdog anomaly or page error, and on any particle refused to an emitter
 * that is not a trail: explosions, impacts and hit sparks above all, which can only go
 * missing when the pool is full and holds no trail particle to evict. Per emitter it reports
 * what was requested, dropped and evicted; trail drops are by design and not failed on.
 * See "Reference: the particle pool" in TODO.md.
 */
import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { openGame, stepper, gameStats, arg, flag, outDir } from './lib.mjs';
import { installPerson, PERSON } from './person.mjs';

const MINUTES = Number(arg('minutes', 10)), SCREENS = flag('screens'), PILOT = arg('pilot', 'bot'), TAG = arg('tag', null);
if (!['bot', 'person'].includes(PILOT)) throw new Error(`--pilot is bot or person, not ${PILOT}`);
const game = await openGame({ transform: h => gameStats(stepper(h)), args: ['--js-flags=--expose-gc', '--enable-precise-memory-info'],
  viewport: PILOT === 'person' ? { width: 1280, height: 720 } : undefined });
const p = game.page;
await p.waitForFunction(() => window.__g, null, { timeout: 90000 });
await p.mouse.click(5, 5);                     // a user gesture, so the AudioContext may start
await p.evaluate(level => { if (window.__g.settings) window.__g.settings.difficulty = level; window.__g.start(); }, arg('level', 'pilot'));
if (PILOT === 'person') { await p.evaluate(installPerson, PERSON); await p.evaluate(m => { window.__person.mouse = m; }, flag('mouse')); await p.evaluate(t => { window.__person.touch = t; }, flag('touch')); }

// The bot and the watchdog live in the page.
await p.evaluate(() => {
  const G = window.__g, T = G.THREE, K = G.keys;
  const S = window.__soak = { t: 0, steps: 0, deaths: 0, crashesForced: 0, pauses: 0, maxWave: 1, totalKills: 0, lives: 1,
    maxBullets: 0, bulletsFull: 0, maxParticles: 0, minFree: Infinity, under20: 0, lowFree: null, maxVoices: 0, maxMissiles: 0,
    gunToggles: 0, launches: 0, impacts: 0, anomalies: {}, events: [], mode: 'hunt', modeT: 0, lifeT: 0,
    watched: 0, stuck: 0, still: 0, live: {}, starvedSteps: 0, starvedBy: {}, episodes: [] };
  const A = (k, detail) => { (S.anomalies[k] ||= { n: 0, firstAt: +S.t.toFixed(2), detail }).n++; };
  const fin = v => Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
  const _to = new T.Vector3(), _loc = new T.Vector3(), _q = new T.Quaternion();
  // Count calls through the sound API, to prove those paths ran.
  const snd = G.snd, count = (name, key) => { const f = snd[name].bind(snd); snd[name] = (...a) => { S[key]++; return f(...a); }; };
  count('impact', 'impacts');
  // Rounds striking things and enemies firing (absent on a copy of the game from before them).
  S.strikes = null;
  if (snd.roundHit) {
    S.strikes = { metal: 0, dirt: 0, water: 0, enemyRounds: 0, ownHits: 0, hits: 0 };
    const hit = snd.roundHit.bind(snd); snd.roundHit = (kind, pos, ...a) => { S.strikes[kind]++;
      if (!fin(pos) || (kind !== 'metal' && Math.abs(pos.y - G.ground(pos.x, pos.z)) > 0.01)) A('a round struck the ground somewhere other than its surface', [pos.x, pos.y, pos.z]);
      return hit(kind, pos, ...a); };
    for (const [name, key] of [['enemyGun', 'enemyRounds'], ['airframeHit', 'ownHits']]) { const f = snd[name].bind(snd); snd[name] = (...a) => { S.strikes[key]++; return f(...a); }; }
  }
  // The figures that say how hard the game is, kept per life.
  const person = window.__person || null;
  let life = null, lastRound = 0;
  const newLife = () => { life = { alive: 0, firstKill: null, gun: 0, missile: 0, rounds: 0, hits: 0, launches: 0, unguided: 0, wave: 1, died: null };
    S.lifeLog.push(life); lastRound = 0; if (person) person.reset(); };
  S.lifeLog = []; newLife();
  window.__stats = { hit() { life.hits++; if (S.strikes) S.strikes.hits++; },
    kill(e, sv) { if (sv > 100) life.missile++; else life.gun++; if (life.firstKill === null) life.firstKill = +life.alive.toFixed(2); } };
  const launch = snd.missileLaunch.bind(snd);
  snd.missileLaunch = m => { S.launches++;
    if (!m.userData.isEnemy) { life.launches++; if (!m.userData.target) life.unguided++; if (person) person.launches++; }
    return launch(m); };
  // The game counts requests and drops per particle emitter (a page from before it did has no
  // counters, and gets the old by-type breakdown). Whenever a non-trail request is refused,
  // note what was holding the pool, and group refusals less than half a second apart.
  let E = null; try { E = Object.values(G.emitters); } catch {}
  const seen = E ? E.map(e => e.dropped) : [], holder = q => q.emitter ? q.emitter.name : q.type + (q.isTrail ? '/trail' : '');
  function drops() {
    let fresh = null;
    E.forEach((e, i) => { if (e.dropped > seen[i]) { if (!e.trail) (fresh ||= {})[e.name] = e.dropped - seen[i]; seen[i] = e.dropped; } });
    if (!fresh) return;
    const using = {}; for (const q of G.particles) using[holder(q)] = (using[holder(q)] || 0) + 1;
    S.starvedSteps++; for (const k in using) S.starvedBy[k] = (S.starvedBy[k] || 0) + using[k];
    const last = S.episodes[S.episodes.length - 1];
    if (last && S.t - last.end < 0.5) { last.end = S.t; for (const k in fresh) last.dropped[k] = (last.dropped[k] || 0) + fresh[k]; return; }
    S.episodes.push({ t: +S.t.toFixed(1), end: S.t, mode: G.gameOver ? 'dead' : S.mode, firing: !!K.Space,
      missiles: G.missiles.filter(m => m.userData.active).length, dropped: fresh, using });
  }

  function bot(dt) {
    if (person) return person.step(dt);
    for (const k of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD', 'KeyW', 'KeyS', 'Space', 'KeyF']) K[k] = false;
    if (G.gameOver || !G.gameStarted || G.paused) return;
    const jet = G.jet, pl = G.player;
    if ((S.modeT -= dt) <= 0) {                // pick a behaviour for the next stretch
      const r = Math.random();
      S.mode = S.lifeT > 150 && r < 0.25 ? 'crash' : r < 0.12 ? 'wild' : 'hunt';
      S.modeT = S.mode === 'crash' ? 25 : 4 + Math.random() * 8;
      if (S.mode === 'crash') S.crashesForced++;
    }
    let target = null, best = Infinity;
    for (const e of G.enemies) { if (!e.alive) continue; const d = e.mesh.position.distanceTo(jet.position); if (d < best) { best = d; target = e; } }
    const agl = jet.position.y - G.ground(jet.position.x, jet.position.z);
    _q.copy(jet.quaternion).invert();
    if (S.mode === 'crash') _to.set(0, -1, 0).add(_loc.set(0, 0, -1).applyQuaternion(jet.quaternion).multiplyScalar(0.3));
    else if (agl < 350 || (pl.velocity.y < 0 && agl < -pl.velocity.y * 5)) _to.set(0, 0, -1).applyQuaternion(jet.quaternion).setY(0).normalize().setY(1.2);
    else if (S.mode === 'wild') _to.set(Math.sin(S.t * 0.7), Math.sin(S.t * 1.3) * 0.5, Math.cos(S.t * 0.7));
    else if (target) {                         // lead pursuit: aim where the target will be when the rounds arrive
      const tof = best / (pl.velocity.length() + 650);
      _to.subVectors(target.mesh.position, target.prevPosition).divideScalar(dt).multiplyScalar(tof).add(target.mesh.position).sub(jet.position);
    } else _to.set(0, 0, -1).applyQuaternion(jet.quaternion).setY(0.05);
    _loc.copy(_to).normalize().applyQuaternion(_q);   // desired direction in the jet's frame
    const bank = Math.atan2(_loc.x, Math.max(_loc.y, 0.05) + (_loc.z > 0 ? 0.5 : 0));
    if (bank > 0.15) K.ArrowRight = true; else if (bank < -0.15) K.ArrowLeft = true;
    if (_loc.y > 0.03 || _loc.z > 0) K.ArrowDown = true; else if (_loc.y < -0.08) K.ArrowUp = true;   // ArrowDown pulls the nose up
    if (_loc.x > 0.05) K.KeyD = true; else if (_loc.x < -0.05) K.KeyA = true;
    const wantThr = S.mode === 'wild' ? 1 : target && best > 1500 ? 0.95 : 0.7;
    if (pl.throttle < wantThr - 0.03) K.KeyW = true; else if (pl.throttle > wantThr + 0.03) K.KeyS = true;
    const aim = -_loc.z;
    if ((target && aim > 0.97 && best < 1200) || (S.mode === 'wild' && Math.random() < 0.02)) K.Space = true;
    if ((target && aim > 0.8 && best < G.lockRangeOf(target) + 100) || (S.mode === 'wild' && Math.sin(S.t * 0.4) > 0.6)) K.KeyF = true;
  }

  function watch() {
    const pl = G.player, jet = G.jet;
    // The game must still be running: nothing below notices a game that has stopped.
    if (S.wasAt && S.wasAt.equals(jet.position)) { if (++S.still === 60) A('the jet has not moved for a second', { paused: G.paused }); } else S.still = 0;
    (S.wasAt ||= new T.Vector3()).copy(jet.position);
    if (!fin(jet.position) || !fin(pl.velocity) || !Number.isFinite(jet.quaternion.w)) A('player non-finite', jet.position.toArray());
    if (pl.hp > G.MAX_PLAYER_HP + 1e-6) A('player hp over max', pl.hp);
    if (pl.missileAmmo < 0 || pl.missileAmmo > G.fullRack) A('missile ammo out of range', pl.missileAmmo);
    if (!(pl.gunSpin >= 0 && pl.gunSpin <= 1)) A('gunSpin out of range', pl.gunSpin);
    if (!(G.lockProgress >= 0 && G.lockProgress <= 1)) A('lockProgress out of range', G.lockProgress);
    if (!fin(G.camera.position)) A('camera non-finite');
    for (const e of G.enemies) {
      if (!fin(e.mesh.position) || !Number.isFinite(e.mesh.quaternion.w)) A('enemy non-finite');
      if (e.alive && e.mesh.position.y < G.ground(e.mesh.position.x, e.mesh.position.z) - 1) A('enemy below ground', e.mesh.position.y);
    }
    let nb = 0; for (const b of G.bullets) if (b.userData.active) { nb++; if (!fin(b.position)) A('bullet non-finite'); }
    let nm = 0; for (const m of G.missiles) if (m.userData.active) { nm++; if (!fin(m.position) || !fin(m.userData.vel)) A('missile non-finite'); }
    for (const q of G.particles) if (!fin(q.position)) { A('particle non-finite'); break; }
    S.watched++; for (const q of G.particles) S.live[holder(q)] = (S.live[holder(q)] || 0) + 1;
    S.maxBullets = Math.max(S.maxBullets, nb); if (nb >= G.MAX_BULLETS) S.bulletsFull++;
    S.maxMissiles = Math.max(S.maxMissiles, nm);
    S.maxParticles = Math.max(S.maxParticles, G.particles.length);
    const free = G.freeParticles.length;
    // Running low is pressure, reported below; losing entries is a leak. Every entry is
    // either active or free, so the two always sum to the pool's capacity.
    if (G.particles.length + free !== G.MAX_PARTICLES)
      A('particle pool entries lost or duplicated', { active: G.particles.length, free, capacity: G.MAX_PARTICLES });
    if (free < 20) S.under20++;
    if (free < S.minFree) {
      S.minFree = free;
      const using = {};
      for (const q of G.particles) using[holder(q)] = (using[holder(q)] || 0) + 1;
      S.lowFree = { t: +S.t.toFixed(1), free, firing: !!K.Space, missiles: nm, enemies: G.enemies.length, using };
    }
    const s = G.snd;
    if (!s.ctx) return;
    S.maxVoices = Math.max(S.maxVoices, s.voices.length);
    if (!fin(s.listenerVel) || !fin(s.listenerPos)) A('listener non-finite');
    for (const v of s.voices) { if (!fin(v.pos)) A('voice non-finite'); for (const d of v.detune) if (!Number.isFinite(d.value)) A('detune non-finite'); }
    // Strikes share a voice per thing struck, and every hit has one.
    const sources = s.voices.filter(v => v.source && v.end > s.ctx.currentTime).map(v => v.source);
    if (new Set(sources).size !== sources.length) A('two voices for the strikes of one source', sources.length);
    if (S.strikes && S.strikes.metal !== S.strikes.hits) A('gun hits without a strike', { ...S.strikes });
    const motors = s.voices.filter(v => v.follow && v.release && !v.enemy).length;
    if (motors > nm) A('missile motor voice following no live missile', { motors, nm });
    // Enemy engines: no more voiced than the cap, each one an enemy alive in the game, and
    // none still sounding (unreleased) outside the engines the sound engine is steering.
    if (s._engines) {
      const live = s.voices.filter(v => v.enemy && !v.released);
      S.maxEngines = Math.max(S.maxEngines || 0, live.length);
      if (live.length > G.engineVoices) A('more enemy engines voiced than the cap', { n: live.length, cap: G.engineVoices });
      for (const v of live) {
        if (!v.enemy.alive || !G.enemies.includes(v.enemy)) A('enemy engine voice for an enemy not alive in the game');
        if (!s._engines.includes(v)) A('enemy engine voice sounding but not steered');
      }
    }
    for (const [k, g] of [['roar', s.roarGain], ['seek', s.seekGain], ['fireDuck', s.fireDuck], ['blastDuck', s.blastDuck], ['output', s.output]])
      if (!Number.isFinite(g.gain.value)) A(k + ' gain non-finite');
    if (!!s._gun !== !!K.Space) A('gun audio out of step with trigger', { gun: !!s._gun, trigger: !!K.Space });
  }

  let wasGun = false, wasOver = false;
  window.__run = (n, dt, renderLast) => {
    for (let i = 0; i < n; i++) {
      bot(dt);
      try { G.frame(dt, renderLast && i === n - 1); }
      catch (e) { A('exception in frame: ' + e.message, (e.stack || '').split('\n').slice(0, 3).join(' | ')); }
      S.t += dt; S.steps++; S.lifeT += dt;
      // Where the fight is: the jet's altitude above sea level, sampled every half second.
      if (!G.gameOver && (S.altT = (S.altT || 0) + dt) >= 0.5) { S.altT = 0; (S.alt ||= []).push(G.jet.position.y); }
      if (!G.gameOver) { life.alive += dt; life.wave = Math.max(life.wave, G.wave);
        const r = G.player.gunRound; life.rounds += r >= lastRound ? r - lastRound : r; lastRound = r; }
      if (E) drops();
      if (!G.gameOver && G.paused && ++S.stuck === 60) A('still paused a second after the soak resumed it'); if (!G.paused) S.stuck = 0;
      if (!G.gameOver && !G.paused) watch();
      const gun = !!G.snd._gun; if (gun !== wasGun) { S.gunToggles++; wasGun = gun; }
      S.maxWave = Math.max(S.maxWave, G.wave);
      if (G.gameOver && !wasOver) { S.deaths++; S.totalKills += G.kills; S.events.push(`t=${S.t.toFixed(0)}s died (${S.mode}) on wave ${G.wave} with ${G.kills} kills`);
        life.died = { wave: G.wave, cause: G.player.onGround ? 'ground' : 'shot', forced: S.mode === 'crash' }; }
      wasOver = G.gameOver;
      if (G.gameOver && G.deathCamTimer <= 0) { G.restart(); S.lives++; S.lifeT = 0; S.mode = 'hunt'; S.modeT = 5; newLife(); }
      // Pause and resume now and then, sometimes with the trigger held.
      if (!G.gameOver && Math.random() < dt / 40) { G.togglePause(); S.pauses++; for (let k = 0; k < 30; k++) G.frame(dt, false); G.togglePause(); }
    }
    return { t: Math.round(S.t), wave: G.wave, kills: G.kills, hp: Math.round(G.player.hp), enemies: G.enemies.length,
      bullets: G.bullets.filter(b => b.userData.active).length, particles: G.particles.length, voices: G.snd.voices.length, mode: S.mode };
  };
});

const DT = 1 / 60, CHUNK = 600;                // 10 s of game time per call
const out = SCREENS ? await outDir() : null, heap = [], t0 = Date.now();
for (let gameT = 0, shot = 0; gameT < MINUTES * 60; gameT += CHUNK * DT) {
  const render = SCREENS && Math.floor(gameT / 60) !== Math.floor((gameT + CHUNK * DT) / 60);
  const st = await p.evaluate(([n, dt, r]) => {
    const o = window.__run(n, dt, r);
    if (window.gc) { window.gc(); o.heapMB = +(performance.memory.usedJSHeapSize / 1048576).toFixed(1); }
    return o;
  }, [CHUNK, DT, render]);
  heap.push(st.heapMB);
  if (render) await p.screenshot({ path: join(out, `soak-${String(++shot).padStart(2, '0')}.png`) });
  console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s] ${JSON.stringify(st)}`);
}
// Voices expire on the audio clock, which runs in real time while the soak runs much
// faster, so many are legitimately alive at the end. Let real time pass (up to 15 s) for
// them to finish, then judge each remaining voice against its own deadline: one whose
// deadline is still ahead is fine (a blast 10 km away is not heard for 29 s, and the
// frame that triggers the cleanup can start new sounds); one that can never end, whose
// deadline has passed, or whose deadline is implausibly far off is a leak. Live missile
// motors are the exception: they end when their missile does.
const wait = await p.evaluate(() => { const s = window.__g.snd, ends = s.voices.map(v => v.end).filter(Number.isFinite);
  return Math.min(15, Math.max(0, ...ends.map(e => e - s.ctx.currentTime))); });
await p.waitForTimeout(wait * 1000 + 500);
const altitude = await p.evaluate(() => { const a = [...(window.__soak.alt || [])].sort((x, y) => x - y), n = a.length;
  const at = q => n ? Math.round(a[Math.min(n - 1, Math.floor(n * q))]) : null;
  return { samples: n, p50: at(0.5), p90: at(0.9), max: n ? Math.round(a[n - 1]) : null,
    over5km: n ? +(a.filter(y => y > 5000).length / n).toFixed(3) : 0, over10km: n ? +(a.filter(y => y > 10000).length / n).toFixed(3) : 0 }; });
const leftover = await p.evaluate(() => { const G = window.__g; G.keys.Space = false; G.frame(1 / 60, false);
  const now = G.snd.ctx.currentTime;
  return G.snd.voices.filter(v => !(v.follow && v.release))
    // A second's grace: the audio clock runs on after that last frame, so a voice that ended
    // since it is not overdue.
    .filter(v => !Number.isFinite(v.end) || v.end < now - 1 || v.end - now > 120)
    .map(v => Number.isFinite(v.end) ? +(v.end - now).toFixed(1) : 'never'); });
const S = await p.evaluate(() => { let emitters = null; try { emitters = Object.values(window.__g.emitters); } catch {}
  return { ...window.__soak, lastKills: window.__g.kills, emitters }; });
if (leftover.length) S.anomalies['voices that will never be released'] = { n: leftover.length, firstAt: +S.t.toFixed(2), detail: { secondsUntilDeadline: leftover } };
const refused = (S.emitters || []).filter(e => !e.trail && e.dropped);
if (refused.length) S.anomalies['particles refused to non-trail emitters'] = { n: refused.reduce((n, e) => n + e.dropped, 0),
  firstAt: S.episodes[0]?.t, detail: Object.fromEntries(refused.map(e => [e.name, e.dropped])) };
await game.close();

const anomalies = Object.entries(S.anomalies), errors = [...game.errors.entries()];
console.log(`
${(S.t / 60).toFixed(1)} game-minutes, ${S.steps} steps, ${S.lives} lives (${S.crashesForced} forced crashes), ${S.pauses} pauses
waves reached ${S.maxWave}, kills ${S.totalKills + S.lastKills}, missile launches ${S.launches}, ground impacts ${S.impacts}, gun start/stops ${S.gunToggles}${S.strikes ? `
rounds striking: ${S.strikes.metal} an enemy, ${S.strikes.dirt} the ground, ${S.strikes.water} the sea, ${S.strikes.ownHits} the player; enemy rounds fired ${S.strikes.enemyRounds}` : ''}
peaks: bullets ${S.maxBullets} (pool full ${S.bulletsFull} steps), missiles ${S.maxMissiles}, voices ${S.maxVoices} (enemy engines ${S.maxEngines ?? 0}), particles ${S.maxParticles}
particle pool: lowest free ${S.minFree}, steps under 20 free ${S.under20}${S.lowFree ? `, at the low point ${JSON.stringify(S.lowFree)}` : ''}
heap MB per game-minute: ${heap.filter((_, i) => i % 6 === 5).join(' ')}`);
for (const e of S.events.slice(-10)) console.log('  ' + e);
if (S.emitters) {
  const mean = k => ((S.live[k] || 0) / Math.max(S.watched, 1)).toFixed(1), at = k => ((S.starvedBy[k] || 0) / Math.max(S.starvedSteps, 1)).toFixed(0);
  console.log(`\nparticle emitters: requested, dropped, evicted, mean live${S.starvedSteps ? ', mean held while a non-trail request was refused' : ''}`);
  for (const e of [...S.emitters].sort((a, b) => b.dropped - a.dropped || b.requested - a.requested))
    console.log(`  ${(e.name + (e.trail ? ' (trail)' : '')).padEnd(22)} ${String(e.requested).padStart(9)} ${String(e.dropped).padStart(8)}` +
      ` ${(e.requested ? (100 * e.dropped / e.requested).toFixed(1) : '0.0').padStart(5)}% ${String(e.evicted ?? '-').padStart(7)}` +
      `  ${mean(e.name).padStart(6)}${S.starvedSteps ? at(e.name).padStart(6) : ''}`);
  console.log(`non-trail requests refused on ${S.starvedSteps} steps in ${S.episodes.length} episodes`);
  for (const ep of S.episodes.slice(0, 12)) console.log('  ' + JSON.stringify({ ...ep, end: +ep.end.toFixed(1) }));
}

// How hard the game is, for this pilot.
const L = S.lifeLog.filter(l => l.alive > 1), sum = k => L.reduce((n, l) => n + l[k], 0);
const minutes = sum('alive') / 60, kills = sum('gun') + sum('missile'), rounds = sum('rounds'), hits = sum('hits');
const firsts = L.map(l => l.firstKill).filter(t => t !== null).sort((a, b) => a - b);
const median = a => a.length ? (a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2) : null;
const maxWave = Math.max(...L.map(l => l.wave)), perWave = [];
for (let w = 1; w <= maxWave; w++) perWave.push({ wave: w, reached: L.filter(l => l.wave >= w).length,
  died: L.filter(l => l.died && !l.died.forced && l.died.wave === w).length,
  ground: L.filter(l => l.died && !l.died.forced && l.died.wave === w && l.died.cause === 'ground').length });
const figures = { pilot: PILOT, page: arg('page', 'index.html'), gameMinutes: +minutes.toFixed(1), lives: L.length,
  firstKillMedianS: firsts.length ? +median(firsts).toFixed(1) : null, firstKillS: firsts, livesWithoutAKill: L.length - firsts.length,
  killsPerMin: +(kills / minutes).toFixed(2), gunKillsPerMin: +(sum('gun') / minutes).toFixed(2), missileKillsPerMin: +(sum('missile') / minutes).toFixed(2),
  rounds, hits, hitsPerRound: +(hits / Math.max(rounds, 1)).toFixed(4),
  missiles: sum('launches'), missilesWithoutLock: sum('unguided'),
  forcedCrashes: L.filter(l => l.died && l.died.forced).length, deathsPerWave: perWave, altitudeM: altitude,
  lifeDetail: L.map(l => ({ min: +(l.alive / 60).toFixed(1), wave: l.wave, gun: l.gun, missile: l.missile, firstKill: l.firstKill,
    hitsPerRound: +(l.hits / Math.max(l.rounds, 1)).toFixed(3), missiles: l.launches, unguided: l.unguided, died: l.died })) };
console.log(`
difficulty (${PILOT} pilot): ${figures.lives} lives, ${figures.gameMinutes} game-minutes alive
  time to first kill: median ${figures.firstKillMedianS ?? '-'} s, per life ${JSON.stringify(firsts)}, ${figures.livesWithoutAKill} lives without one
  kills per minute ${figures.killsPerMin} (gun ${figures.gunKillsPerMin}, missile ${figures.missileKillsPerMin}), ${kills} kills
  hits per round fired ${(100 * figures.hitsPerRound).toFixed(2)}% (${hits} of ${rounds})
  missiles fired ${figures.missiles}, without a lock ${figures.missilesWithoutLock}
  altitude, m: median ${altitude.p50}, 90th percentile ${altitude.p90}, highest ${altitude.max}; above 5 km ${(100 * altitude.over5km).toFixed(0)}% of the time, above 10 km ${(100 * altitude.over10km).toFixed(0)}%
  deaths per wave, not counting ${figures.forcedCrashes} forced crashes: ${perWave.map(w => `w${w.wave} ${w.died}/${w.reached}${w.ground ? ` (${w.ground} ground)` : ''}`).join(', ')}`);
for (const l of figures.lifeDetail) console.log('  life ' + JSON.stringify(l));
if (TAG) { const f = join(await outDir(), `soak-${TAG}.json`); await writeFile(f, JSON.stringify(figures, null, 1)); console.log(`figures written to ${f}`); }

if (anomalies.length || errors.length) {
  console.error('\nFAIL');
  for (const [k, v] of anomalies) console.error(`  anomaly: ${k} x${v.n}, first at ${v.firstAt}s ${v.detail !== undefined ? JSON.stringify(v.detail) : ''}`);
  for (const [k, n] of errors) console.error(`  ${k} x${n}`);
  process.exit(1);
}
console.log('\nsoak passed');
