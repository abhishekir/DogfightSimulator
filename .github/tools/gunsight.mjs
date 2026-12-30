/**
 * Gunsight check: does putting the gun cross on the lead marker hit, does the cue mean what
 * it says, and does the cross stay on the gun line through turns? Reads the sight the HUD
 * draws (gunSight() in the page), so it tests what the player sees, not a copy of the maths.
 *
 *   node .github/tools/gunsight.mjs [--dt 0.0167] [--page file.html]
 *
 * A target is one enemy flying a straight line at constant velocity, its AI skipped, with
 * endless hit points. "Holding" means that every frame the jet is pointed so that the gun
 * cross lands on the lead marker as the HUD shows it (the marker's screen point is
 * unprojected, and the nose aimed at the point on that ray at the sight's range), or a set
 * distance off it. Every round fired is followed: whether the cue was lit when it left, and
 * how close its straight path passes the target, worked out from the round's and the
 * target's own positions and velocities, not from the sight.
 *
 * 1. On the marker. Trigger held for 1.5 s at 200-950 m, the target flying away, across
 *    the nose at up to 120 m/s, or climbing and closing. Fails if any case lands no hits, or
 *    the cue is not lit.
 * 2. The cue's edge. The cue is lit when rounds from both muzzles, 2.5 m either side of the
 *    gun line, will pass inside the hit radius. With the cross held 0.7 hit radii off the
 *    marker, in four directions, every round must leave with the cue lit and pass inside
 *    the radius, and some must hit; held 1.4 radii off, every round must leave unlit and
 *    pass outside it, and none hit. Then the cross sweeps across the marker and the cue is
 *    compared with each round's own path: no round that left lit may pass outside the
 *    radius (give or take the target's crossing speed times one frame, which is how stale
 *    the cue is when the round leaves), and every round passing well inside it, by twice
 *    the muzzle offset and that frame, must have left lit.
 * 3. High closure. A target flying at the jet, 600 m/s faster than level with it, from
 *    950 m: every round's path must pass inside the hit radius with the cue lit. How many
 *    of them the game counts as hits is reported, not checked: rounds are tested against
 *    the target once a frame, and at this closure and 30 fps a round can cross the whole
 *    hit radius between two frames ("Rounds can pass through a target between frames" in
 *    TODO.md). Run with --dt 0.0333 to see it.
 * 4. Round assist, when the page has one (GUN_ASSIST): rounds fired with the lead point
 *    inside the assist's cone are aimed at it, and the cue shows the same rule. At 900 m,
 *    where the cone is wider than the hit radius: held 0.9 of the cone's angle off the
 *    marker, in four directions, every round must leave lit and pass inside the hit radius,
 *    and most must hit; held 1.1 of it off, every round must leave unlit and pass outside,
 *    and none hit. A sweep through the cone: no round that left lit passes outside the
 *    radius. And a wave-1 enemy (40 HP) dies while the cross wanders round its marker
 *    inside the cone. (With an assist, check 2 runs at 300 m, where the hit radius is the
 *    wider of the two and so still the cue's edge.)
 * 5. The gun line through turns. The jet pulls and rolls at full rate with the trigger held
 *    and no target, so the chase camera lags; for every round fired, the gun cross's point
 *    (GUN_ORIGIN along the nose at the sight's range) must lie on the round's path, within
 *    the muzzles' 2.5 m offset either side, and the round must fly at the sight's speed.
 *    Reports how far the cross moved from the middle of the screen while it did.
 *
 * 6. Aim pull, when the page has one (GUN_PULL_CONE): with the trigger held and the lead
 *    point inside the pull's cone, the nose is turned onto it. The cross is put 3 degrees
 *    off the marker of a target crossing at 60 m/s at 600 m, and then left alone with the
 *    trigger held: the lead point must come inside the round assist's cone within 0.6 s and
 *    stay there, and the target must take hits. With the trigger up, or with the marker
 *    outside the pull's cone, the nose must not move. Firing at a low target in a shallow
 *    dive over hills, on a path that clears the ground without the pull, the pull must not
 *    take the jet into it (it turns the nose down only with 150 m clear ahead). (Sections 1-5 run with it held off:
 *    they put the cross exactly where they mean it to be.)
 * 7. The gun's reach, when the page names one (GUN_RANGE). Against targets level with the jet,
 *    running from it, standing still and closing, at three throttles, the furthest range the
 *    sight calls in range is found, which must be GUN_RANGE but for a runner. 30 m inside it the
 *    marker and the cue must be lit and rounds hit, and just beyond it there must be no cue and
 *    no hit, though the rounds get there. Then the trigger is held while a target 1,600 m off is
 *    met: only rounds that left with the sight saying in range may hurt it. Beyond the edge the
 *    nose is not pulled and rounds are not aimed; a target inside GUN_RANGE but running too fast
 *    to catch keeps its marker, out of reach, with no cue. Rounds burn out GUN_RANGE from the
 *    jet, whatever its speed, and a missile locks at a longer range.
 *
 * --dt runs the simulation at another frame time (1/30 for 30 fps). Exits 1 on a failed
 * check or a page error.
 */
import { openGame, stepper, splice, arg } from './lib.mjs';

const DT = Number(arg('dt', 1 / 60));
const transform = html => {
  html = stepper(html);
  // A target that flies a straight line: an enemy given `straight` skips its AI.
  html = splice(html, "for(let i=enemies.length-1;i>=0;i--){const e=enemies[i];if(!e.alive)continue;e.prevPosition.copy(e.mesh.position);",
    "for(let i=enemies.length-1;i>=0;i--){const e=enemies[i];if(!e.alive)continue;e.prevPosition.copy(e.mesh.position);if(e.straight){e.mesh.position.addScaledVector(e.straight,dt);continue}");
  html = splice(html, 'e.hp-=GUN_DAMAGE;e.wasHit=true;', 'e.hp-=GUN_DAMAGE;e.wasHit=true;b.userData.hitIt=true;window.__hits=(window.__hits||0)+1;');
  // The aim pull, when the page has one, is held off (window.__noPull) except in section 6:
  // the other sections put the cross exactly where they mean it to be.
  for (const fire of ["ctl.fire", "keys['Space']"]) { const PULL = `if(${fire}&&GUN_PULL_MAX>0){`;   // the second: before ctl
    if (html.includes(PULL)) html = splice(html, PULL, `if(${fire}&&GUN_PULL_MAX>0&&!window.__noPull){`); }
  if (html.includes('playerClearanceAhead()<GUN_PULL_GROUND')) html = splice(html, 'playerClearanceAhead()<GUN_PULL_GROUND', 'playerClearanceAhead()<(window.__noGuard?-1e9:GUN_PULL_GROUND)');
  return splice(html, 'window.__g = {', `window.__x = { gunSight, GUN_ORIGIN, commandedSpeed, GUN_MUZZLE_SPEED, GUN_HIT_RADIUS, GUN_MUZZLE_OFFSET,
  assist: typeof GUN_ASSIST === 'number' ? GUN_ASSIST : 0, gunSolution: typeof gunSolution === 'function' ? gunSolution : null,
  pull: typeof GUN_PULL_CONE === 'number' && GUN_PULL_MAX > 0 ? { cone: GUN_PULL_CONE, gain: GUN_PULL_GAIN, max: GUN_PULL_MAX } : null,
  updatePlayer, updateParticles, GUN_RANGE: typeof GUN_RANGE === 'number' ? GUN_RANGE : null };\nwindow.__g = {`);
};
const game = await openGame({ transform, viewport: { width: 1280, height: 720 } });
const p = game.page;
await p.waitForFunction(() => window.__g, null, { timeout: 90000 });
await p.evaluate(() => { window.__noPull = true; window.__g.snd.init = () => {}; window.__g.start(); });

const results = [];
const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${detail !== undefined ? '  ' + JSON.stringify(detail) : ''}`); };

// Page helpers: a target on a straight line, and holding the gun cross on (or off) its marker.
await p.evaluate(() => {
  const G = window.__g, T = G.THREE, X = window.__x;
  G.player.throttle = 0.7; const SPEED = X.commandedSpeed();   // the aircraft's own, or its rounds would gain on it at another rate
  const m = new T.Matrix4(), up = new T.Vector3(0, 1, 0), M = new T.Vector3(), P = new T.Vector3(), ray = new T.Vector3(), d = new T.Vector3(), q = new T.Quaternion();
  window.__t = {
    SPEED,
    // An enemy flying a straight line `range` ahead, at the jet's speed plus [right, up, away].
    target(range, [vr, vu, vf], hp = Infinity) {
      G.restart();
      for (let i = 0; i < 420; i++) { G.jet.position.set(0, 1500, 0); G.jet.quaternion.identity(); G.player.velocity.set(0, 0, -SPEED); G.player.throttle = 0.7; G.frame(1 / 60, false); }
      if (G.gameOver || !G.enemies.length) throw new Error('no wave to borrow a target from');
      const e = G.enemies[0]; for (const x of G.enemies.slice(1)) x.alive = false;
      e.hp = hp; e.straight = new T.Vector3(vr, vu, -SPEED - vf);
      e.mesh.position.set(0, 1500, -range); e.prevPosition.copy(e.mesh.position);
      e.mesh.quaternion.setFromUnitVectors(new T.Vector3(0, 0, -1), e.straight.clone().normalize());
      return e;
    },
    // Aim the nose so that the gun cross falls on the HUD's lead marker, or off it in the
    // direction `dir` (radians round the nose, 0 = above) by `off` radians, or by `metres` at
    // the sight's range.
    hold(off = 0, dir = 0, metres = 0) {
      const s = X.gunSight(); if (!s.lead) return false;
      if (metres) off = Math.atan(metres / s.range);
      const cam = G.camera, C = cam.position;
      ray.set(s.lead.x / innerWidth * 2 - 1, 1 - s.lead.y / innerHeight * 2, 0.5).unproject(cam).sub(C).normalize();
      for (let k = 0; k < 3; k++) {        // the muzzle point moves with the nose, so settle it
        M.copy(X.GUN_ORIGIN).applyQuaternion(G.jet.quaternion).add(G.jet.position);
        const oc = C.clone().sub(M), b = oc.dot(ray), c = oc.lengthSq() - s.range * s.range;
        P.copy(C).addScaledVector(ray, -b + Math.sqrt(b * b - c));
        if (off) { d.subVectors(P, M); const side = new T.Vector3().crossVectors(d, up).normalize(), lift = new T.Vector3().crossVectors(side, d).normalize();
          d.applyQuaternion(q.setFromAxisAngle(side.multiplyScalar(Math.cos(dir)).addScaledVector(lift, -Math.sin(dir)).normalize(), off)); P.copy(M).add(d); }
        G.jet.quaternion.setFromRotationMatrix(m.lookAt(M, P, up));
      }
      G.player.pitchRate = G.player.yawRate = G.player.rollRate = 0;
      return true;
    },
    // Hold the trigger for `secs`, calling aim(time) before every frame, then let the rounds
    // in flight land. For every round: whether the cue was lit as it left, and how close its
    // own straight path passes the target `e`, from the two positions and velocities. The
    // HUD draws the cue a frame before the cannon acts on it, so a round fired within a
    // frame of the cue changing is set aside: `cue` is lit and steady, `dark` unlit and
    // steady, and such a round is neither.
    shoot(e, secs, dt, aim = () => window.__t.hold()) {
      const live = new Set(G.bullets.filter(b => b.userData.active)), rounds = [], D = new T.Vector3(), rel = new T.Vector3();
      window.__hits = 0; let lit = 0, n = 0; const seen = [];
      for (let i = 0; i < Math.round(secs / dt); i++) {
        aim(i * dt); const cue = X.gunSight().cue; seen.push(cue); if (cue) lit++; n++;
        G.keys.Space = true; G.frame(dt, false);
        for (const b of G.bullets) { if (!b.userData.active || b.userData.isEnemy || live.has(b)) continue; live.add(b);
          D.subVectors(e.mesh.position, b.position); rel.copy(b.userData.vel).sub(e.straight);
          const tca = D.dot(rel) / rel.lengthSq();
          rounds.push({ frame: i, miss: tca > 0 ? D.addScaledVector(rel, -tca).length() : D.length() }); }
        for (const b of [...live]) if (!b.userData.active) live.delete(b);
      }
      G.keys.Space = false;
      for (const r of rounds) { const c = seen[r.frame], steady = (seen[r.frame - 1] ?? c) === c && (seen[r.frame + 1] ?? c) === c;
        r.cue = c && steady; r.dark = !c && steady; }
      for (let i = 0; i < Math.round(2.6 / dt); i++) { aim(secs); G.frame(dt, false); }
      return { rounds, hits: window.__hits, cueLit: +(lit / n).toFixed(2), endRange: Math.round(e.mesh.position.distanceTo(G.jet.position)) };
    },
  };
});

// [start range m, target velocity relative to the jet's line of flight: right, up, forward m/s]
const CASES = [];
for (const r of [200, 400, 600, 800, 950]) for (const v of [[0, 0, 0], [60, 0, 0], [120, 0, 0], [80, 40, -60]]) CASES.push([r, v]);
const rows = await p.evaluate(([cases, dt]) => {
  const G = window.__g, t = window.__t, out = [];
  for (const [range, vel] of cases) {
    const e = t.target(range, vel);
    G.frame(dt, false);                     // one frame for the game to see its velocity
    const r = t.shoot(e, 1.5, dt);
    out.push({ range, vel, rounds: r.rounds.length, hits: r.hits, cueLit: r.cueLit });
  }
  return out;
}, [CASES, DT]);
console.log(`holding the gun cross on the lead marker for 1.5 s at ${(1 / DT).toFixed(0)} fps (target velocity relative to the jet's: right, up, away m/s)`);
const line = r => `  ${String(r.range).padStart(5)} m  [${r.vel.map(v => String(v).padStart(4)).join(',')}]  ${String(r.hits).padStart(4)} hits of ${String(r.rounds).padStart(3)} rounds  ${String(Math.round(100 * r.hits / Math.max(r.rounds, 1))).padStart(3)}%   cue lit ${String(Math.round(100 * r.cueLit)).padStart(3)}%`;
for (const r of rows) console.log(line(r));
for (const r of [200, 400, 600, 800, 950]) { const at = rows.filter(x => x.range === r);
  check(`hits at ${r} m in every case`, at.every(x => x.hits > 0), at.map(x => `${x.hits}/${x.rounds}`)); }
check('the cue is lit while the cross is held on the marker (over 90% of the time)', rows.every(x => x.cueLit > 0.9), rows.map(x => x.cueLit));

// 2. The cue's edge: lit means the rounds pass inside the hit radius, unlit means they do not.
const ASSIST = await p.evaluate(() => window.__x.assist), EDGE_RANGE = ASSIST > 0 ? 300 : 800;
const edge = await p.evaluate(([dt, RANGE]) => {
  const G = window.__g, t = window.__t, R = window.__x.GUN_HIT_RADIUS, out = { inside: [], outside: [], R };
  for (const [name, k] of [['inside', 0.7], ['outside', 1.4]]) for (const dir of [0, Math.PI / 2, Math.PI, 3 * Math.PI / 2]) {
    const e = t.target(RANGE, [60, 0, 0]); G.frame(dt, false);
    const r = t.shoot(e, 1, dt, () => t.hold(0, dir, k * R));
    out[name].push({ dir: Math.round(dir * 180 / Math.PI), rounds: r.rounds.length, lit: r.rounds.filter(x => x.cue).length,
      dark: r.rounds.filter(x => x.dark).length, within: r.rounds.filter(x => x.miss < R).length, hits: r.hits });
  }
  // A slow sweep of the cross through the marker, 2.2 radii either side.
  const e = t.target(RANGE, [60, 0, 0]); G.frame(dt, false);
  const r = t.shoot(e, 4, dt, time => { const m = (time / 4 * 2 - 1) * 2.2 * R; t.hold(0, m < 0 ? 3 * Math.PI / 2 : Math.PI / 2, Math.abs(m) || 1e-6); });
  const stale = 60 * dt, lit = r.rounds.filter(x => x.cue), well = r.rounds.filter(x => x.miss < R - 2 * window.__x.GUN_MUZZLE_OFFSET - stale);
  out.sweep = { rounds: r.rounds.length, lit: lit.length, litPassingOutside: lit.filter(x => x.miss > R + stale).length,
    worstLitMiss: +Math.max(...lit.map(x => x.miss)).toFixed(1), wellInside: well.length, wellInsideLit: well.filter(x => !x.dark).length,
    firedAsTheCueChanged: r.rounds.filter(x => !x.cue && !x.dark).length, hits: r.hits };
  return out;
}, [DT, EDGE_RANGE]);
console.log(`\nthe cue's edge at ${EDGE_RANGE} m, target crossing at 60 m/s (hit radius ${edge.R} m)`);
check('held 0.7 radii off the marker: every round leaves lit and passes inside the radius, and some hit',
  edge.inside.every(x => x.rounds > 50 && x.lit === x.rounds && x.within === x.rounds && x.hits > 0), edge.inside);
check('held 1.4 radii off the marker: every round leaves unlit and passes outside the radius, and none hit',
  edge.outside.every(x => x.rounds > 50 && x.dark === x.rounds && x.within === 0 && x.hits === 0), edge.outside);
check('sweeping the cross through the marker: no round that left lit passes outside the radius, and every round well inside left lit',
  edge.sweep.lit > 20 && edge.sweep.wellInside > 20 && edge.sweep.litPassingOutside === 0 && edge.sweep.wellInsideLit === edge.sweep.wellInside, edge.sweep);

// 3. High closure: the solution holds; what the once-a-frame hit test makes of it is reported.
const fast = await p.evaluate(dt => {
  const G = window.__g, t = window.__t, R = window.__x.GUN_HIT_RADIUS, out = [];
  for (const vel of [[0, 0, -600], [80, 0, -600], [0, 60, -600]]) {
    const e = t.target(950, vel); G.frame(dt, false);
    const r = t.shoot(e, 1.2, dt);
    out.push({ range: 950, vel, rounds: r.rounds.length, within: r.rounds.filter(x => x.miss < R).length, lit: r.rounds.filter(x => x.cue).length,
      hits: r.hits, cueLit: r.cueLit, endRange: r.endRange });
  }
  return out;
}, DT);
console.log(`\nhigh closure: a target flying at the jet from 950 m, on the marker for 1.2 s at ${(1 / DT).toFixed(0)} fps`);
for (const r of fast) console.log(line(r) + `   paths inside the radius ${r.within}/${r.rounds}`);
check('at high closure every round leaves lit and its path passes inside the hit radius',
  fast.every(x => x.rounds > 50 && x.within === x.rounds && x.lit === x.rounds), fast.map(x => `${x.within}/${x.rounds}`));
const counted = fast.reduce((n, x) => n + x.hits, 0), fired = fast.reduce((n, x) => n + x.rounds, 0);
console.log(`      the game counted ${counted} of those ${fired} rounds as hits (${Math.round(100 * counted / fired)}%)` +
  (counted < fired ? ': the rest crossed the hit radius between two frames' : ''));

// 4. Round assist, when the page has one.
if (ASSIST > 0) {
  const a = await p.evaluate(([dt, A]) => {
    const G = window.__g, t = window.__t, R = window.__x.GUN_HIT_RADIUS, out = { inside: [], outside: [] };
    for (const [name, k] of [['inside', 0.9], ['outside', 1.1]]) for (const dir of [0, Math.PI / 2, Math.PI, 3 * Math.PI / 2]) {
      const e = t.target(900, [60, 0, 0]); G.frame(dt, false);
      const r = t.shoot(e, 1, dt, () => t.hold(k * A, dir));
      out[name].push({ dir: Math.round(dir * 180 / Math.PI), rounds: r.rounds.length, lit: r.rounds.filter(x => x.cue).length,
        dark: r.rounds.filter(x => x.dark).length, within: r.rounds.filter(x => x.miss < R).length, hits: r.hits });
    }
    let e = t.target(900, [60, 0, 0]); G.frame(dt, false);
    const r = t.shoot(e, 4, dt, time => { const k = (time / 4 * 2 - 1) * 1.6; t.hold(Math.abs(k) * A || 1e-6, k < 0 ? 3 * Math.PI / 2 : Math.PI / 2); });
    const lit = r.rounds.filter(x => x.cue);
    out.sweep = { rounds: r.rounds.length, lit: lit.length, litPassingOutside: lit.filter(x => x.miss > R + 60 * dt).length,
      firedAsTheCueChanged: r.rounds.filter(x => !x.cue && !x.dark).length, hits: r.hits };
    e = t.target(900, [80, 0, 0], 40); G.frame(dt, false); out.wave1KilledAfterS = null;
    for (let i = 0; i < Math.round(4 / dt) && out.wave1KilledAfterS === null; i++) {
      t.hold(0.8 * A * (0.5 + 0.5 * Math.abs(Math.sin(i * dt * 2.3))), i * dt * 3.1); G.keys.Space = true; G.frame(dt, false);
      if (!e.alive) out.wave1KilledAfterS = +(i * dt).toFixed(2);
    }
    G.keys.Space = false; return out;
  }, [DT, ASSIST]);
  console.log(`\nround assist ${(ASSIST * 180 / Math.PI).toFixed(2)} deg, at 900 m against a target crossing at 60 m/s`);
  check('held 0.9 of the cone off the marker: every round leaves lit and passes inside the hit radius, and most hit',
    a.inside.every(x => x.rounds > 50 && x.lit === x.rounds && x.within === x.rounds && x.hits > x.rounds / 2), a.inside);
  check('held 1.1 of the cone off the marker: every round leaves unlit and passes outside the hit radius, and none hit',
    a.outside.every(x => x.rounds > 50 && x.dark === x.rounds && x.within === 0 && x.hits === 0), a.outside);
  check('sweeping the cross through the cone: no round that left lit passes outside the hit radius',
    a.sweep.lit > 50 && a.sweep.litPassingOutside === 0, a.sweep);
  check('a wave-1 enemy dies while the cross wanders round its marker inside the cone', a.wave1KilledAfterS !== null, a.wave1KilledAfterS);
} else console.log('\nno round assist in this page (GUN_ASSIST): its checks skipped');

// 5. The gun line through turns.
const turn = await p.evaluate(dt => {
  const G = window.__g, T = G.THREE, X = window.__x;
  G.restart();
  for (let i = 0; i < 420; i++) { G.jet.position.set(0, 1500, 0); G.jet.quaternion.identity(); G.player.velocity.set(0, 0, -327); G.player.throttle = 0.7; G.frame(1 / 60, false); }
  for (const e of G.enemies) e.alive = false;
  const live = new Set(G.bullets.filter(b => b.userData.active)), M = new T.Vector3(), F = new T.Vector3();
  let worst = 0, speedErr = 0, checked = 0, maxOff = 0;
  G.keys.ArrowDown = G.keys.ArrowRight = G.keys.Space = true;
  for (let i = 0; i < Math.round(3 / dt); i++) {
    G.frame(dt, false);
    const s = X.gunSight();
    maxOff = Math.max(maxOff, Math.hypot(s.cross.x - innerWidth / 2, s.cross.y - innerHeight / 2));
    M.copy(X.GUN_ORIGIN).applyQuaternion(G.jet.quaternion).add(G.jet.position); F.set(0, 0, -1).applyQuaternion(G.jet.quaternion);
    const cross = M.clone().addScaledVector(F, s.range), speed = X.commandedSpeed() + X.GUN_MUZZLE_SPEED;
    for (const b of G.bullets) { if (!b.userData.active || b.userData.isEnemy || live.has(b)) continue; live.add(b);
      // This frame's round: how close its straight path passes the cross's point.
      const d = b.userData.vel.clone().normalize(), w = cross.clone().sub(b.position);
      worst = Math.max(worst, w.sub(d.multiplyScalar(w.dot(d))).length());
      speedErr = Math.max(speedErr, Math.abs(b.userData.vel.length() - speed)); checked++; }
    for (const b of [...live]) if (!b.userData.active) live.delete(b);
  }
  for (const k of ['ArrowDown', 'ArrowRight', 'Space']) G.keys[k] = false;
  return { checked, worstMiss: +worst.toFixed(2), speedErr: +speedErr.toFixed(3), crossFromCentrePx: Math.round(maxOff) };
}, DT);
console.log(`\nthrough a full-rate pull and roll: ${turn.checked} rounds; the cross moved up to ${turn.crossFromCentrePx} px from the middle of the screen`);
check('every round passes the gun cross\'s point within the muzzle offset (2.5 m)', turn.checked > 50 && turn.worstMiss <= 2.6, turn);
check('every round flies at the sight\'s round speed', turn.speedErr < 0.01, turn.speedErr);

// 6. Aim pull, when the page has one.
const PULL = await p.evaluate(() => window.__x.pull);
if (PULL) {
  const pull = await p.evaluate(([dt, A]) => {
    const G = window.__g, T = G.THREE, t = window.__t, X = window.__x, deg = 180 / Math.PI, F0 = new T.Vector3(), F = new T.Vector3();
    window.__noPull = false;
    // Start `off` radians off the marker, then fly hands off for `secs` with the trigger as given.
    const run = (off, trigger, secs) => {
      const e = t.target(600, [60, 0, 0]); G.frame(dt, false); t.hold(off, 0);
      F0.set(0, 0, -1).applyQuaternion(G.jet.quaternion); window.__hits = 0;
      const offs = [];
      for (let i = 0; i < Math.round(secs / dt); i++) { G.keys.Space = trigger; G.frame(dt, false); offs.push(X.gunSolution(e).off); }
      G.keys.Space = false;
      const settle = offs.findIndex((o, i) => offs.slice(i).every(x => x <= A));
      return { settledAfterS: settle < 0 ? null : +((settle + 1) * dt).toFixed(3), hits: window.__hits,
        turnedDeg: +(Math.acos(Math.min(1, F.set(0, 0, -1).applyQuaternion(G.jet.quaternion).dot(F0))) * deg).toFixed(3),
        endOffDeg: +(offs[offs.length - 1] * deg).toFixed(2) };
    };
    const out = { firing: run(3 / deg, true, 1.5), triggerUp: run(3 / deg, false, 0.5), outsideCone: run(X.pull.cone * 1.6, true, 0.5) };
    // Low over hills: a target 200 m/s ahead and below, the jet in a 1-degree dive 53 m above
    // it, trigger held 8 s. Only the jet is stepped (updatePlayer), and the target moved by
    // hand, so nothing but the pull can differ. The hills are looked over for a path that clears
    // the ground by 9.5 m without the pull and into which the pull, with its guard near the ground
    // taken out, puts the jet: the case a review once found.
    const low = (at, noPull, noGuard) => {
      const e = t.target(600, [0, 0, 0]); window.__noPull = noPull; window.__noGuard = noGuard;
      e.velocity.set(0, 0, -200); e.mesh.position.set(at[0], at[1] - 52.76, at[2] - 600);
      G.jet.position.set(...at); G.jet.quaternion.setFromAxisAngle(new T.Vector3(1, 0, 0), -Math.PI / 180);
      G.player.hp = 100; G.player.throttle = 0.7; G.player.velocity.set(0, 0, -327).applyQuaternion(G.jet.quaternion);
      G.player.pitchRate = G.player.yawRate = G.player.rollRate = 0; G.keys.Space = true;
      let minAGL = Infinity, contactAt = null;
      for (let i = 0; i < Math.round(8 / dt) && contactAt === null; i++) { X.updatePlayer(dt); X.updateParticles(dt); e.mesh.position.addScaledVector(e.velocity, dt);
        const p = G.jet.position; minAGL = Math.min(minAGL, p.y - G.ground(p.x, p.z)); if (G.player.onGround) contactAt = +(i * dt).toFixed(3); }
      G.keys.Space = false; window.__noGuard = false; return { minAGL: +minAGL.toFixed(2), contactAt, hp: +G.player.hp.toFixed(1) };
    };
    out.low = [];
    for (let k = 0; k < 400 && out.low.length < 5; k++) {
      const x = -12000 + (k * .618034 % 1) * 24000, z = -12000 + (k * .754877 % 1) * 24000, at = [x, G.ground(x, z) + 900, z]; if (G.ground(x, z) < 40) continue;
      at[1] -= low(at, true).minAGL - 9.5; const clear = low(at, true); if (clear.contactAt !== null) continue;
      const without = low(at, false, true); if (without.contactAt === null) continue;
      out.low.push({ at: at.map(v => +v.toFixed(1)), without: clear, unguarded: without, with: low(at, false) });
    }
    window.__noPull = true; return out;
  }, [DT, ASSIST]);
  console.log(`\naim pull: cone ${(PULL.cone * 180 / Math.PI).toFixed(1)} deg, ${PULL.gain}/s, at most ${(PULL.max * 180 / Math.PI).toFixed(0)} deg/s; started 3 deg off the marker at 600 m, target crossing at 60 m/s`);
  check('firing, the lead point is inside the round assist\'s cone within 0.6 s and stays there, and the target is hit',
    pull.firing.settledAfterS !== null && pull.firing.settledAfterS <= 0.6 && pull.firing.hits > 20, pull.firing);
  check('with the trigger up the pull does nothing', pull.triggerUp.turnedDeg < 0.01, pull.triggerUp);
  check('with the marker outside the pull\'s cone it does nothing', pull.outsideCone.turnedDeg < 0.01, pull.outsideCone);
  check('firing at a low target in a shallow dive, the pull never takes the jet into the ground (five paths that clear it without the pull, and that the pull would end without its guard)',
    pull.low.length === 5 && pull.low.every(l => l.with.contactAt === null), pull.low);
} else console.log('\nno aim pull in this page (GUN_PULL_CONE): its checks skipped');

// 7. The gun's reach, when the page names one.
const RANGE = await p.evaluate(() => window.__x.GUN_RANGE);
if (RANGE) {
  const reach = await p.evaluate(([dt, RANGE, A]) => {
    const G = window.__g, T = G.THREE, t = window.__t, X = window.__x, out = { cases: [] };
    const m = new T.Matrix4(), up = new T.Vector3(0, 1, 0), F = new T.Vector3(), side = new T.Quaternion();
    // The jet at a throttle and the target `range` ahead, `i` frames in, flying away at `run` m/s
    // (towards the jet if negative). The nose goes `off` radians beside the lead point itself:
    // beyond the range the sight has no marker to hold.
    let e, V; const pose = (thr, run, range, i = 0, off = 0) => { G.player.throttle = thr; V = X.commandedSpeed(); G.jet.position.set(0, 1500, -V * i * dt); G.player.velocity.set(0, 0, -V);
      e.mesh.position.set(0, 1500, -range - run * i * dt); e.straight.set(0, 0, -run); e.velocity.copy(e.straight);
      const s = X.gunSolution(e); G.jet.quaternion.setFromRotationMatrix(m.lookAt(s.muzzle, s.lead, up));
      if (off) G.jet.quaternion.multiply(side.setFromAxisAngle(up, off)); G.player.pitchRate = G.player.yawRate = G.player.rollRate = 0; };
    const target = () => { e = t.target(500, [0, 0, 0]); };
    // The furthest the sight says a target flying that way is in range.
    const edge = (thr, run) => { let a = 50, b = 6000; while (b - a > .5) { const c = (a + b) / 2; pose(thr, run, c); if (X.gunSolution(e).reach) a = c; else b = c; } return a; };
    // `frames` of fire at it from there, then nothing until the last round is spent.
    const at = (thr, run, range, frames = 3, off = 0, pull = false, stray = () => 0) => {
      target(); window.__noPull = !pull; window.__hits = 0; G.player.gunSpin = 1;
      const live = new Set(G.bullets.filter(b => b.userData.active)), r = { range: Math.round(range), rounds: 0, marker: 0, inRange: 0, cue: 0, frames, worstOffNoseDeg: 0, nosePulledDeg: 0 };
      for (let i = 0; i < frames + Math.round(2.6 / dt); i++) { const firing = i < frames; pose(thr, run, range + stray(i), i, off); F.set(0, 0, -1).applyQuaternion(G.jet.quaternion);
        if (firing) { const s = X.gunSight(); if (s.lead) r.marker++; if (s.inRange) r.inRange++; if (s.cue) r.cue++; }
        G.keys.Space = firing; G.frame(dt, false);
        if (firing) r.nosePulledDeg = Math.max(r.nosePulledDeg, F.angleTo(new T.Vector3(0, 0, -1).applyQuaternion(G.jet.quaternion)) * 180 / Math.PI);
        for (const b of G.bullets) { if (!b.userData.active || b.userData.isEnemy || live.has(b)) continue; live.add(b); r.rounds++;
          r.worstOffNoseDeg = Math.max(r.worstOffNoseDeg, F.angleTo(b.userData.vel) * 180 / Math.PI); }
        for (const b of [...live]) if (!b.userData.active) live.delete(b); }
      G.keys.Space = false; r.hits = window.__hits; window.__noPull = true;
      r.worstOffNoseDeg = +r.worstOffNoseDeg.toFixed(3); r.nosePulledDeg = +r.nosePulledDeg.toFixed(3); return r; };
    // Outside is clear of the hit radius, and of what the two close and a round flies in those frames.
    const clear = run => 40 + 1100 * dt + Math.max(0, V - run) * 4 * dt;
    target();
    for (const thr of [0, .7, 1]) for (const [name, run] of [['level with the jet', null], ['running 140 m/s faster', 'fast'], ['standing still', 0], ['closing at 200 m/s', -200], ['closing at 400 m/s', -400]]) {
      target(); pose(thr, 0, 500); const v = run === null ? V : run === 'fast' ? V + 140 : run, far = edge(thr, v);
      out.cases.push({ name: `${name}, jet at ${Math.round(V)}`, run: v, edge: Math.round(far), inside: at(thr, v, far - 30), outside: at(thr, v, far + clear(v)) }); }
    // Rounds on their way while it goes over the edge and back, both ways round.
    out.over = [[RANGE - 20, 60], [RANGE + 40, -60]].map(([range, by]) => at(0, 0, range, 3, 0, false, i => i > 6 && i < 12 ? by : 0).hits);
    // Trigger held from 1,600 m until it is 600 m off: did each round hit, and did it leave with the sight saying in range?
    // (The jet flies on for a frame between the sight's reading and the round, so that much further does not count.)
    const run = (thr, v) => { target(); window.__noPull = true; G.player.gunSpin = 1; const live = new Map(), r = { rounds: 0, early: 0, earlyHits: 0, inRange: 0, inRangeHits: 0, firstHitFrom: 0 };
      for (let i = 0; i < Math.round(12 / dt); i++) { const gap = 1600 - (V - v) * i * dt; if (i && gap < 100) break; pose(thr, v, 1600, i); if (!i) r.start = Math.round(e.mesh.position.distanceTo(G.jet.position));
        const s = X.gunSight(), d = e.mesh.position.distanceTo(G.jet.position); G.keys.Space = d > 600; G.frame(dt, false);
        for (const b of G.bullets) if (b.userData.active && !b.userData.isEnemy && !live.has(b)) { live.set(b, { on: s.inRange, d }); b.userData.hitIt = false; r.rounds++; if (s.inRange) r.inRange++; else r.early++; }
        for (const [b, q] of live) if (!b.userData.active) { live.delete(b); if (b.userData.hitIt) { if (q.on) r.inRangeHits++; else if (q.d > RANGE + V * dt + 1) r.earlyHits++; r.firstHitFrom = Math.max(r.firstHitFrom, Math.round(q.d)); } } }
      G.keys.Space = false; return r; };
    out.runs = [[1, 0], [.7, 0], [.7, -200], [1, -400], [.7, 200]].map(q => run(...q));
    pose(.7, 0, 500); const level = V, far = edge(.7, level);
    out.outsideAssist = at(.7, level, far + clear(level), Math.round(1 / dt), A * 0.6, true);
    out.runner = at(.7, level + 140, RANGE - 60);
    // How far from the jet a round gets, the jet holding its speed, at several throttles.
    out.burnout = [0, 0.7, 1].map(thr => { target(); for (const q of G.enemies) q.alive = false; let far = 0, dist = 0; G.player.throttle = thr; const v = X.commandedSpeed();
      for (let i = 0; i < Math.round(4 / dt); i++) { dist += v * dt; G.jet.position.set(0, 1500, -dist); G.jet.quaternion.identity(); G.player.velocity.set(0, 0, -v); G.player.throttle = thr;
        G.keys.Space = i < Math.round(1 / dt); G.frame(dt, false);
        for (const b of G.bullets) if (b.userData.active && !b.userData.isEnemy) far = Math.max(far, b.position.distanceTo(G.jet.position)); }
      G.keys.Space = false; return Math.round(far); });
    out.lockRange = G.lockRange;
    return out;
  }, [DT, RANGE, ASSIST || Math.PI / 180]);
  const all = (r, k) => r[k] === r.frames, none = (r, k) => r[k] === 0, on = r => all(r, 'marker') && all(r, 'inRange') && all(r, 'cue') && r.hits > 0, off = r => none(r, 'inRange') && none(r, 'cue') && r.rounds > 2 && r.hits === 0;
  console.log(`\nthe gun's reach: ${RANGE} m; a missile locks inside ${reach.lockRange} m`);
  console.log('  a target                                    the sight\'s edge   hits of rounds 30 m inside it, and beyond it');
  for (const c of reach.cases) console.log(`  ${c.name.padEnd(42)} ${String(c.edge).padStart(6)} m           ${c.inside.hits} of ${c.inside.rounds}, ${c.outside.hits} of ${c.outside.rounds}`);
  check('the sight and the cannon agree on what is in range, however the target flies: inside the sight\'s edge the marker and the cue are lit and rounds hit, beyond it no cue and none do',
    reach.cases.every(c => on(c.inside) && off(c.outside)), reach.cases.filter(c => !on(c.inside) || !off(c.outside)).map(c => [c.name, c.inside, c.outside]));
  check('a target that goes over the edge and back while rounds are on their way is hurt by those fired in range, and not by those fired out of it', reach.over[0] > 2 && reach.over[1] === 0, reach.over);
  check('that is GUN_RANGE on the range readout, unless the target runs too fast for a round to reach', reach.cases.every(c => /140/.test(c.name) ? c.edge < RANGE : Math.abs(c.edge - RANGE) <= 2), reach.cases.map(c => c.edge));
  // At 30 fps a round can cross a closing target between two frames (section 3).
  check('a target met from 1,600 m with the trigger held is hurt only by rounds that left with the sight saying in range, and by nearly all of those',
    reach.runs.every(r => r.early > 20 && r.earlyHits === 0 && r.inRange > 20 && r.inRangeHits >= (DT > .02 ? .5 : .9) * r.inRange), reach.runs);
  check('beyond the edge neither the round assist nor the aim pull acts',
    reach.outsideAssist.rounds > 50 && reach.outsideAssist.worstOffNoseDeg < 0.01 && reach.outsideAssist.nosePulledDeg < 0.01, reach.outsideAssist);
  check('a target nearer than GUN_RANGE but running too fast to catch keeps its marker, out of reach, with no cue', all(reach.runner, 'marker') && off(reach.runner), reach.runner);
  check('rounds burn out at that distance from the jet at any throttle (give or take the muzzle\'s 15 m and a frame of the round\'s flight and the jet\'s)', reach.burnout.every(d => Math.abs(d - RANGE) <= 15 + (1100 + 450) * DT), reach.burnout);
  check('a missile locks from further than the gun reaches', reach.lockRange > RANGE, [reach.lockRange, RANGE]);
} else console.log('\nno GUN_RANGE in this page: the checks of the gun\'s reach skipped');

await game.close();
const failed = results.filter(ok => !ok).length, errors = [...game.errors];
for (const [k, n] of errors) console.error(`  ${k} x${n}`);
if (failed || errors.length) { console.error(`\nFAIL: ${failed} of ${results.length} checks failed, ${errors.length} page errors`); process.exit(1); }
console.log(`\nall ${results.length} checks passed`);
