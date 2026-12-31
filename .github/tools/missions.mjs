/**
 * The missions: that each can be won and lost, and how hard each is.
 *
 *   node .github/tools/missions.mjs [--fly id,id --runs 6 [--level pilot] [--mouse] [--tag name]] [--page file]
 *
 * With no arguments it checks the rules, three missions at a time, and exits 1 if any fails. For every
 * mission: the enemies its phases list all arrive; destroying them clears each phase, resupplies
 * the jet and wins at the last; the end screen says so, the medal is stored, and a click goes on
 * to the next mission. Being shot down, and having the ship sunk where there is one, each lose it
 * and store nothing. Bombers left alone reach the ship and fire, three hits sink her, and a
 * bomber that has fired goes home and does not hold the phase up. Frigates are on open water,
 * even when there is none near the player. And an interceptor whose pass was broken off between
 * its two missiles fires both on the next.
 *
 * --fly has the person-like pilot (person.mjs) fly each mission named, `runs` times over, and
 * reports how often it wins, how long it takes, the hull left, and what lost it. It fails only
 * on page errors: how hard a mission should be is a judgement, recorded in TODO.md.
 */
import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { openGame, stepper, splice, arg, flag, outDir } from './lib.mjs';
import { installPerson, PERSON } from './person.mjs';

const FLY = arg('fly', null), RUNS = Number(arg('runs', 6)), LEVEL = arg('level', 'pilot'), TAG = arg('tag', null);
// With __dry set there is no open water near the player, as far inland.
const SEA = 'function findSea(x0,z0,r0,r1=9000){';
async function open() {
  const g = await openGame({ transform: h => stepper(splice(h, SEA, SEA + 'if(window.__dry&&r0===0)return null;')), viewport: { width: 1280, height: 720 } });
  await g.page.waitForFunction(() => window.__g, null, { timeout: 90000 });
  await g.page.evaluate(level => { window.__g.snd.init = () => {}; window.__g.settings.difficulty = level; }, LEVEL);
  return g; }
let bad = 0;
async function close(g) { if (g.errors.size) { bad++; console.log('page errors', [...g.errors]); } await g.close(); }
const check = (name, ok, detail = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ': ' + detail : ''}`); };

if (FLY) {
  const g = await open(), p = g.page, N = await p.evaluate(() => window.__g.missions.map(m => m.id));
  await p.evaluate(installPerson, PERSON); await p.evaluate(m => { window.__person.mouse = m; }, flag('mouse'));
  // What was fired at it and what hit: missiles told from rounds by how much of the hull each takes.
  await p.evaluate(() => { const G = window.__g, T = window.__took = { fired: 0, hit: 0, rounds: 0 }, l = G.snd.missileLaunch.bind(G.snd);
    G.snd.missileLaunch = m => { if (m.userData.isEnemy && m.userData.target.mesh === G.jet) T.fired++; return l(m); }; });
  const out = {};
  for (const id of FLY === 'all' ? N : FLY.split(',')) {
    const runs = out[id] = [];
    for (let r = 0; r < RUNS; r++) {
      await p.evaluate(i => { window.__person.reset(); Object.assign(window.__took, { fired: 0, hit: 0, rounds: 0 }); window.__g.launch(i); }, N.indexOf(id));
      let s;
      do s = await p.evaluate(() => { const G = window.__g, D = 1 / 60;
        for (let i = 0; i < 1200 && !G.gameOver && G.mission.time < 480; i++) { const hp = G.player.hp; window.__person.step(D); G.frame(D, false); const d = hp - G.player.hp; if (d > 14) window.__took.hit++; else if (d > 0) window.__took.rounds++; }
        const m = G.mission; return { over: G.gameOver || m.time >= 480, end: G.gameOver ? G.endKind : 'time', phase: m.phase + 1, time: Math.round(m.time), hull: Math.round(G.player.hp), ship: m.ally ? m.ally.hp : null, medal: m.medal || 0,
          ...window.__took, ground: G.player.onGround, left: G.enemies.map(e => e.type.name).join(' ') }; });
      while (!s.over);
      runs.push(s); }
    const won = runs.filter(r => r.end === 'won'), med = a => a.length ? a.sort((x, y) => x - y)[a.length >> 1] : '-';
    console.log(`${id}: won ${won.length} of ${RUNS}; median time ${med(won.map(r => r.time))} s, hull ${med(won.map(r => r.hull))}; medals ${won.map(r => r.medal).join(' ')}; per flight ${(['fired', 'hit', 'rounds'].map(k => (runs.reduce((t, r) => t + r[k], 0) / RUNS).toFixed(1))).join(' / ')} missiles fired at it / hits / rounds taken`);
    for (const r of runs) if (r.end !== 'won') console.log(`    ${r.end}${r.ground ? ' (hit the ground)' : ''} in phase ${r.phase} at ${r.time} s, hull ${r.hull}, ship ${r.ship}, left: ${r.left}`);
  }
  if (TAG) await writeFile(join(await outDir(), `missions-${TAG}.json`), JSON.stringify(out, null, 1));
  await close(g);
} else {
  const games = await Promise.all([open(), open(), open()]);
  await Promise.all(games.map((g, k) => rules(g.page, i => i % 3 === k)));
  await thePair(games[0].page);
  for (const g of games) await close(g);
}
console.log(bad ? `\n${bad} failed` : '\nall passed'); process.exit(bad ? 1 : 0);

// Two passes by one interceptor from 1,500 m ahead, the first cut short as soon as it has fired.
async function thePair(p) {
  const r = await p.evaluate(() => { const G = window.__g, D = 1 / 60, shots = [], out = []; let t = 0;
    G.launch(G.missions.findIndex(m => m.phases[0].foes.interceptor)); const l = G.snd.missileLaunch; G.snd.missileLaunch = function (m) { if (m.userData.isEnemy) shots.push(t); return l.call(this, m); };
    const step = () => { G.player.hp = 100; const e = G.enemies[0]; for (const o of G.enemies) if (o !== e) { o.mesh.position.set(9000, 3000, 9000); o.missileCooldown = 9; } G.frame(D, false); t += D; };
    while (!G.enemies.length) step(); const e = G.enemies[0];
    const pass = whole => { const f = new G.THREE.Vector3(0, 0, -1).applyQuaternion(G.jet.quaternion); shots.length = 0;
      e.mesh.position.copy(G.jet.position).addScaledVector(f, 1700); e.mesh.quaternion.setFromRotationMatrix(new G.THREE.Matrix4().lookAt(e.mesh.position, G.jet.position, new G.THREE.Vector3(0, 1, 0)));
      e.prevPosition.copy(e.mesh.position); e.state = 'inbound'; e.stateTimer = 0; e.wasHit = false; e.missileCooldown = .1; e.fireCooldown = 9;
      for (let i = 0; i < 180 && !(shots.length && !whole); i++) step(); out.push(shots.length > 1 ? +(shots[1] - shots[0]).toFixed(2) : shots.length ? 'one' : 'none'); };
    pass(true); for (let i = 0; i < 60; i++) step(); pass(false); pass(true); G.snd.missileLaunch = l; return out; });
  check('an interceptor fires a pair, and again after a pass broken off between the two', typeof r[0] === 'number' && r[0] < 1.1 && r[1] === 'one' && typeof r[2] === 'number' && r[2] < 1.1, JSON.stringify(r));
}

async function rules(p, mine) {
  const step = (s, god = true) => p.evaluate(([s, god]) => { const G = window.__g; for (let t = 0; t < s && !(G.gameOver && G.deathCamTimer <= 0); t += 1 / 30) { if (god && !G.gameOver) G.player.hp = Math.max(G.player.hp, 60); G.frame(1 / 30, false); } }, [s, god]);
  const state = () => p.evaluate(() => { const G = window.__g, m = G.mission, vis = id => getComputedStyle(document.getElementById(id)).display !== 'none';
    return { over: G.gameOver, end: G.endKind, state: m && m.state, phase: m && m.phase, queue: m && m.queue.length, foes: G.enemies.map(e => e.type.name.toLowerCase()).sort().join(' '), hp: G.player.hp, rack: G.plane ? [G.plane.missiles, G.plane.flares] : [12, 8], ammo: G.player.missileAmmo, flares: G.player.flares,
      wet: G.enemies.filter(e => e.type.ship).every(e => { const q = e.mesh.position, f = new G.THREE.Vector3(0, 0, -1).applyQuaternion(e.mesh.quaternion); return [-90, -45, 0, 45, 90].every(d => G.ground(q.x + f.x * d, q.z + f.z * d) <= 0); }),
      ship: m && m.ally ? m.ally.hp : null, screen: vis('game-over'), title: document.getElementById('end-title').textContent, menu: vis('blocker'),
      medals: JSON.parse(localStorage.getItem('skystrike.progress') || '{"medals":{}}').medals, name: m && m.def.id }; });
  // Kill what is up, by the game's own route: a missile's worth of damage at a time.
  const wipe = () => p.evaluate(() => { const G = window.__g; for (const e of [...G.enemies]) { const b = G.bullets.find(b => !b.userData.active); e.hp = 1; b.userData.active = true; b.userData.isEnemy = false; b.userData.near = -1; b.userData.life = 1; b.userData.vel.set(0, 0, 0); b.position.copy(e.mesh.position); b.position.y += 3; } G.frame(1 / 60, false); });
  const defs = await p.evaluate(() => window.__g.missions.map(m => ({ id: m.id, ally: !!m.ally, phases: m.phases.map(q => Object.entries(q.foes).flatMap(([k, n]) => Array(n).fill(k)).sort().join(' ')) })));
  for (const [i, d] of defs.entries()) {
    if (!mine(i)) continue;
    await p.evaluate(() => localStorage.removeItem('skystrike.progress'));
    // Won.
    await p.evaluate(i => window.__g.launch(i), i); await step(3.4);
    let fine = true, why = '';
    for (const [k, want] of d.phases.entries()) {
      await step(4); let s = await state();
      if (s.foes !== want || s.phase !== k || !s.wet) { fine = false; why += ` phase ${k + 1}: wanted ${want}, got ${s.foes || 'nothing'} (phase ${s.phase + 1}, on water ${s.wet});`; }
      await p.evaluate(() => { window.__g.player.missileAmmo = 2; window.__g.player.flares = 1; });
      await wipe(); await step(.2); s = await state();
      const last = k === d.phases.length - 1;
      if (s.state !== (last ? 'won' : 'rest') || !last && (s.ammo < s.rack[0] || s.flares < s.rack[1])) { fine = false; why += ` after phase ${k + 1}: ${s.state}, ${s.ammo} missiles, ${s.flares} flares;`; }
      if (!last) await step(4);
    }
    await step(7); let s = await state();
    if (s.end !== 'won' || !s.screen || s.title !== 'MISSION COMPLETE' || !(s.medals[d.id] >= 1)) { fine = false; why += ` end: ${s.end}, screen ${s.screen} "${s.title}", medals ${JSON.stringify(s.medals)}`; }
    check(`${d.id}: won by clearing its ${d.phases.length} phases`, fine, why);
    await p.evaluate(() => document.getElementById('game-over').click()); s = await state();
    const nx = i + 1 < defs.length ? defs[i + 1].id : null;
    check(`${d.id}: a click goes on to ${nx || 'survival'}`, s.name === nx && !s.over && !s.screen, `flying ${s.name}`);
    // Shot down.
    await p.evaluate(i => { window.__g.launch(i); localStorage.removeItem('skystrike.progress'); }, i); await step(4);     // leaving the last flight may have stored something
    await p.evaluate(() => { window.__g.player.hp = 0; }); await step(4, false); s = await state();
    check(`${d.id}: being shot down loses it`, s.end === 'dead' && s.screen && s.title === 'AIRCRAFT DESTROYED' && !Object.keys(s.medals).length, `${s.end}, "${s.title}"`);
    await p.evaluate(() => document.getElementById('game-over').click()); s = await state();
    check(`${d.id}: and a click flies it again`, s.name === d.id && !s.over && !s.screen, `flying ${s.name}`);
    if (/frigate/.test(d.phases[0])) { await p.evaluate(i => { window.__dry = true; window.__g.launch(i); }, i); await step(6);
      const a = await state(); await p.evaluate(() => { window.__dry = false; });
      check(`${d.id}: far inland, the ship is put to sea all the same`, a.foes === d.phases[0] && a.wet, a.foes); }
    if (!d.ally) continue;
    // Left alone, the bombers get there. The player waits out of the way.
    const wait = () => p.evaluate(() => { const G = window.__g, seen = []; let t = 0, hp = 100;
      for (; t < 260 && !G.gameOver; t += 1 / 30) { G.player.hp = 100; G.jet.position.set(0, 9000, 0); G.frame(1 / 30, false); if (G.mission.ally.hp !== hp) { hp = G.mission.ally.hp; seen.push(`${hp} at ${Math.round(t)} s`); } }
      return { t: Math.round(t), seen, end: G.endKind, over: G.gameOver, state: G.mission.state, phase: G.mission.phase, foes: G.enemies.map(e => e.type.name).join(' ') }; });
    const w = await wait();
    check(`${d.id}: bombers left alone sink the ship`, w.over && w.end === 'lost', JSON.stringify(w));
    await step(4, false); s = await state();
    check(`${d.id}: and the end screen says so`, s.screen && / LOST$/.test(s.title) && !Object.keys(s.medals).length, s.title);
  }
}
