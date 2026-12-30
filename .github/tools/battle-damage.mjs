/**
 * Does a craft show its damage where it was hit, and is what falls off it what it then lacks?
 *
 *   node .github/tools/battle-damage.mjs [--craft f22,j36,f47,fighter,interceptor,ace,bomber,frigate]
 *                                        [--page file.html] [--tag name]
 *
 * For each of the player's aircraft and each type of enemy, all of them unless --craft picks
 * some, four pages at a time:
 *  - real rounds are fired at it from all round, and each must leave its scar on the skin close
 *    to where a ray along the round's path meets the model, or passes it nearest;
 *  - one hit on a wing must blacken pixels there and nowhere else (the player's paint is mirrored
 *    left to right, so a scar painted into it would show on both wings);
 *  - hits on one side must cost parts on that side, one stage at a time, and with each part's
 *    falling piece put back where it left from, the craft must look whole again;
 *  - hit on one side and then harder on the other, it must lose what is on the other;
 *  - when three are shot down at once, every falling piece must keep the scars it fell with;
 *  - no skin may be seen from behind, whole or broken;
 *  - any missile it survives must knock something off;
 *  - its engine: the player's dies on the side that was hit, goes dark and burns there; a dying
 *    enemy burns from one too, and from its breaks;
 *  - repaired, restarted, or flown again by the next of its type, it must look exactly like new;
 *  - when it blows up, what flies out is what was left of it;
 *  - the player's picture on the menu shows it whole;
 *  - nothing may be left to compile when the shooting starts.
 * With the frigate comes the friendly one of a mission: a strike marks it, costs it parts and
 * sets it smoking, and the one that sinks it leaves it burning.
 *
 * Writes .github/tools/out/battle-damage-<craft>-<tag>.png: each at five states from four
 * sides. Look at them after touching a model or the damage code.
 */
import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { openGame, stepper, straightTargets, splice, arg, outDir } from './lib.mjs';

const TAG = arg('tag', 'battle-damage'), OUT = await outDir(), W = 640, H = 400, PLAYERS = ['f22', 'j36', 'f47'];
const KINDS = arg('craft', 'f22,j36,f47,fighter,interceptor,ace,bomber,frigate').split(',');
const SEED = `window.__seed=s=>{let a=s;Math.random=()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}};window.__seed(7);\n`;
const transform = html => {
  html = straightTargets(stepper(html));
  html = splice(html, '<script type="module">', '<script type="module">\n' + SEED);
  html = splice(html, 'function updateCamera(dt){', 'function updateCamera(dt){if(window.__cam){window.__cam(camera);camera.updateProjectionMatrix();return}');
  return splice(html, 'window.__g = {', `window.__x={get jetHurt(){return jetHurt},spawnEnemy,killEnemy,spawnBullet,spawnMissile,hitAlly,hulks,resetParticlePool,renderer,debrisPool,partPool,nozzleDeadMat,scene,hangar,drawAircraft,sea:WATER_LEVEL,
    noWaves(){waveState='intermission';waveTimer=1e9},endWave(){waveState='active';waveKilled=0;waveTotal=1}};window.__g = {`);
};

const run = async who => {
  const game = await openGame({ transform, viewport: { width: W, height: H } }), p = game.page;
  await p.waitForFunction(() => window.__g, null, { timeout: 90000 });
  const r = await p.evaluate(async ([who, W, H, player]) => {
    const G = window.__g, T = G.THREE, X = window.__x, J = G.jet, out = {}, ship = who === 'frigate';
    // Its card on the menu: the torn ends waiting out of sight on a whole model are not in the picture.
    if (player) { const air = X.hangar[who], now = X.drawAircraft(air), ends = []; air.traverse(m => { if (m.userData.stub) ends.push([m, m.parent]); });
      for (const [m] of ends) m.removeFromParent(); out.picture = { ends: ends.length, same: now === X.drawAircraft(air) }; for (const [m, on] of ends) on.add(m); }
    G.snd.init = () => {}; if (player) G.settings.aircraft = who; G.start(); document.getElementById('hud').style.display = 'none'; X.noWaves();
    const gl = X.renderer.domElement, v3 = (...a) => new T.Vector3(...a);
    // The craft under test, held straight and level here; anything else out of the way. A ship lies
    // in the first stretch of open water.
    const at = v3(0, 1200, 0); let e = null;
    if (ship) search: for (let q = 0; q < 9000; q += 300) for (let a = 0; a < 6.28; a += .4) { const x = q * Math.cos(a), z = q * Math.sin(a); let open = true;
      for (let i = 0; i < 24 && open; i++) for (const r of [700, 300]) open = open && G.ground(x + r * Math.cos(i * .262), z + r * Math.sin(i * .262)) <= X.sea + .01;
      if (open) { at.set(x, X.sea, z); break search; } }
    const body = () => player ? J : e.mesh, hurt = () => player ? X.jetHurt : e.hurt;
    const hold = () => { J.position.copy(player ? at : v3(at.x, 1200, at.z + 4000)); J.quaternion.identity(); G.player.velocity.set(0, 0, -200); G.player.throttle = .4;
      if (e) { e.mesh.position.copy(player ? v3(at.x, 1200, at.z - 5000) : at); e.mesh.quaternion.identity(); e.straight = v3(0, 0, -.001); } };
    const step = (n = 1, dt = 1 / 60) => { for (let i = 0; i < n; i++) { hold(); G.frame(dt, false); } hold(); };
    const pools = [X.partPool, X.debrisPool], pieces = () => X.partPool.filter(d => d.userData.active), clear = () => pools.flat().forEach(d => { d.userData.active = d.visible = false; });
    const fresh = restart => { while (G.enemies.length) { G.enemies[0].mesh.removeFromParent(); G.enemies.shift(); }
      if (restart) G.start(); else { G.player.hp = 100; X.jetHurt.reset(); clear(); }
      X.noWaves(); e = X.spawnEnemy({}, player ? 'fighter' : who); e.hpMax = e.hp = 100; X.resetParticlePool(); hold(); };
    const hp = () => player ? G.player.hp : e.hp, set = f => { if (player) G.player.hp = f; else e.hp = f; };
    step(60); fresh(true); step(2);
    const shape = hurt().shape, parts = shape.parts, scale = hurt().scale, L = { bomber: 1.9, frigate: 4.2 }[who] || 1, up = ship ? 4 : 0;
    const view = (p, t, fov = 42) => { window.__cam = c => { c.fov = fov; c.position.copy(p).multiplyScalar(scale).add(at); c.up.set(0, 1, 0); c.lookAt(t.clone().multiplyScalar(scale).add(at)); }; };
    // The frame as it stands, with the particles out of it, at a fixed time and film grain.
    const shot = (bare = true) => { hold(); if (bare) X.resetParticlePool(); window.__el = 30; window.__seed(5); G.frame(0, true);
      const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(gl, 0, 0, W, H); return x.getImageData(0, 0, W, H).data; };
    const diff = (a, b, by = 24) => { const s = []; for (let i = 0; i < a.length; i += 4) if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i+1] - b[i+1]), Math.abs(a[i+2] - b[i+2])) > by) s.push([(i / 4) % W, (i / 4 / W) | 0]); return s; };
    // Of those, the ones that belong to a patch at least two pixels across: where two surfaces that
    // meet trade a line of pixels along the edge, there are few (up to 87).
    const patches = s => { const on = new Set(s.map(([x, y]) => y * W + x)); return s.filter(([x, y]) => { const i = y * W + x; return on.has(i + 1) && on.has(i + W) && on.has(i + W + 1); }).length; };
    const local = p => p.clone().sub(at).divideScalar(scale);
    // A real round, that passes `through` (craft units) flying along `dir` past the craft, which is
    // left to fly meanwhile. Slow, so that none steps over the edge of the hit sphere.
    const far = ship || who === 'bomber' ? 120 : 40;
    const shoot = (through, dir) => { const before = hp(), was = body().position.clone(); G.frame(1 / 60, false); const v = body().position.clone().sub(was).multiplyScalar(60); dir = dir.clone().normalize();
      const b = X.spawnBullet(through.clone().multiplyScalar(scale).add(body().position).addScaledVector(dir, -far), dir, 240, player); b.userData.vel.add(v); b.userData.near = -1;   // fired in range of everyone: the jet is parked far off
      for (let i = 0; i < far / 4 + 20 && hp() === before; i++) G.frame(1 / 60, false);
      b.userData.active = b.visible = false; hold(); return before - hp(); };
    let q = 9; const rnd = () => (q = (q * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    // The place on its upper skin, on side `s`, that never comes off and is nearest to where its wing
    // does, of what a round straight down onto it is close enough to its middle to count for.
    const counts = q => player ? q.length() < 8 : e.type.half ? Math.hypot(q.x, q.y) < e.type.hit - 2 && Math.abs(q.z) < e.type.half : q.length() < e.type.hit - 2;
    const spot = s => { const w = (parts.wingR || parts.launcherR).at; let best = null, d = Infinity;
      for (const h of shape.hull) { if (h.part || h.n.y < .7 || h.at.x * s < 1.5 || !counts(h.at.clone().multiplyScalar(scale))) continue; const k = Math.hypot(h.at.x * s - w.x, h.at.z - w.z); if (k < d) { d = k; best = h.at; } } return best.clone(); };
    const above = s => { const p = spot(s); p.y += .5; return p; }, down = v3(0, -1, 0);

    // ── Every round's scar, against a ray through the model ──
    const ray = new T.Raycaster(), off = [], gone = []; let missed = 0;
    for (let i = 0; i < 60; i++) { fresh(); step(1);
      const dir = v3(rnd() - .5, (rnd() - .5) * .8, rnd() - .5).normalize(), through = v3((rnd() - .5) * 8, (rnd() - .5) * 2, (rnd() - .5) * 8);
      if (ship) { dir.y = -.2 - Math.abs(dir.y); dir.normalize(); through.set((rnd() - .5) * 6, 2 + rnd() * 6, (rnd() - .5) * 40); }
      if (!shoot(through, dir)) { missed++; continue; }
      const h = hurt().hits; if (h.length !== 1) { gone.push(h.length); continue; }
      body().updateMatrixWorld(true); ray.set(through.clone().multiplyScalar(scale).add(at).addScaledVector(dir, -120), dir); ray.far = 1000;
      const meshes = []; body().traverse(m => { if (m.isMesh && m.material.scars && m.visible) meshes.push(m); });
      const first = ray.intersectObjects(meshes, false)[0];
      if (first) off.push(+local(first.point).distanceTo(h[0].at).toFixed(2)); }
    off.sort((a, b) => a - b); out.scar = { missed, wrong: gone.length, onModel: off.length, median: off[off.length >> 1], p90: off[Math.floor(off.length * .9)], worst: off[off.length - 1] };

    // ── One hit on the right wing: what changes on the screen ──
    const high = ship ? 1.6 : 1;
    fresh(); step(300); view(v3(0, 34 * high, ship ? 12 : 6), v3(0, 0, ship ? 11 : 0)); const clean = shot();
    for (let i = 0; i < 2; i++) shoot(above(1).add(v3(i * .3, 0, 0)), down); step(300); const marked = shot(), ch = diff(clean, marked), seen = hurt().hits[0].at.clone().multiplyScalar(scale).add(at).project(G.camera);
    const sx = (seen.x * .5 + .5) * W, sy = (-seen.y * .5 + .5) * H; let near = 0; for (const [x, y] of ch) if (Math.hypot(x - sx, y - sy) < 60) near++;
    out.mark = { changed: ch.length, near: +(near / Math.max(ch.length, 1)).toFixed(3), farSide: ch.filter(([x]) => x < W / 2 - 20).length };

    // ── Parts, by stage, from hits on either side ──
    const lost = () => [...hurt().lost.keys()]; out.groups = shape.stages; out.stages = [];
    for (const s of [1, -1]) { fresh(); step(20); let had = 0;
      for (const [k, to] of [[1, 70], [2, 45], [3, 20]]) { shoot(above(s), down); shoot(above(s).add(v3(-s * .3, 0, .4)), down); set(to); step(1);
        const all = lost(); out.stages.push({ side: s > 0 ? 'R' : 'L', stage: k, lost: all.slice(had) }); had = all.length; } }
    // Hit on the left, and then harder on the right: what that costs comes off the right. The first from
    // one blow, then deeper, then from as many small ones as a craft keeps scars. Then half repaired.
    const port = []; for (const q of shape.hull) if (q.at.x < -1 && port.length < 9 && port.every(o => o.distanceTo(q.at) > 2.5)) port.push(q.at);
    // A blow from above on one side; on a ship that would be the middle of its bow, so its side is struck.
    const blow = (s, hp) => ship ? hurt().mark(shape.hull.reduce((a, q) => q.at.x * s > a.at.x * s ? q : a).at, hp) : hurt().hit(above(s), down, hp);
    // Last, from a missile, which knocks something off whether or not it costs a stage.
    out.turn = [[1, 25, 50], [1, 40, 45], [9, 25, 50], [1, 24, 51, true]].map(([n, a, b, missile]) => { fresh(); step(20); if (n === 1) blow(-1, a); else for (const q of port) hurt().mark(q, a / port.length);
      const scars = hurt().hits.length; hurt().blown = !!missile; set(100 - a); step(1); const first = lost(); blow(1, b); set(100 - a - b); step(1);
      const then = lost().filter(p => !first.includes(p)), k = hurt().engineOut, engine = shape.engines.length > 1 && k >= 0 ? Math.sign(shape.engines[k].x) : 1; set(100 - a); step(1); return { scars, first, then, engine, repaired: lost() }; });

    // ── Three shot down at once: what falls keeps the look it fell with ──
    if (!player && !ship) { fresh(); step(20); clear(); const fell = [], look = d => { const s = d.material.scars; return JSON.stringify([s.uChar.value, s.uScarCount.value, ...s.uScars.value.slice(0, s.uScarCount.value).map(q => q.toArray())]); };
      for (let i = 0; i < 3; i++) { const q = i ? X.spawnEnemy({}, who) : e; for (let k = 0; k <= i; k++) q.hurt.hit(q.mesh.position.clone().add(v3(3 - k * 2, 6, k)), v3(0, -100, 0), 4 + 3 * i); X.killEnemy(q, 100);
        for (const d of pieces()) if (!fell.some(f => f.d === d)) fell.push({ d, look: look(d) }); }
      out.fell = { pieces: fell.length, skins: new Set(fell.map(f => f.d.material)).size, changed: fell.filter(f => look(f.d) !== f.look).length }; e = null; while (G.enemies.length) { G.enemies[0].mesh.removeFromParent(); G.enemies.shift(); } fresh(); }

    // Each part by itself: the craft without it and the piece where it left from, against it whole.
    // A piece casts no shadow, and the seam would show; and it falls with its hinge at rest.
    const back = {}, hinges = J.userData.surfaces.map(s => [s, s.max]); body().traverse(m => { m.castShadow = false; }); hinges.forEach(([s]) => { s.max = 0; });
    for (const name in parts) { const P = parts[name], c = P.at; let nan = 0; for (const a of ['position', 'normal', 'uv', 'craftPos']) for (const n of P.whole.attributes[a].array) if (!Number.isFinite(n)) nan++;
      if (P.wreck) { back[name] = { part: P.whole.index.count, left: 0, nan }; continue; }
      fresh(); step(20); view(v3(c.x + (P.side || 1) * 9, c.y + 11, c.z + 13), c, 50);
      const whole = shot(), h = hurt(); h.lost.set(name, 1); for (const k in parts) if (parts[k].inside === name) h.lost.set(k, 1); h.show(); const without = shot();
      const g = new T.Mesh(P.whole, body().getObjectByProperty('isMesh', true).material); body().traverse(m => { if (m.isMesh && m.material.scars && m.userData.part === name) g.material = m.material; });
      g.position.copy(P.at).multiplyScalar(scale).add(at); g.scale.setScalar(scale); g.receiveShadow = true; X.scene.add(g);
      body().traverse(o => { if (o.userData.stub) o.visible = false; else if (o.isLight) o.intensity = 2; else if (o.userData.part && !o.material.scars) o.visible = true; });
      const again = shot(); X.scene.remove(g); back[name] = { part: diff(whole, without).length, left: diff(whole, again).length, nan }; }
    out.back = back; body().traverse(m => { m.castShadow = !!m.isMesh; }); hinges.forEach(([s, max]) => { s.max = max; });

    // ── The skin faces outwards: drawn from both sides, it looks no different. Whole, then broken ──
    // The ship goes up in the air for it, where the sea does not show its open bottom.
    const sides = [[14, 9, 14], [-14, 9, -14], [10, -9, -16], [-10, -9, 14], [0, 1, -24], [0, 26, 2]], skins = new Set(), turned = [], sea = at.y; if (ship) at.y = 1200;
    body().traverse(m => { m.castShadow = false; if (!m.isMesh || m.material.side !== T.FrontSide || m.material.transparent) return;
      if (m.userData.stub) { const c = m.material.clone(); c.scars = m.material.scars; c.onBeforeCompile = m.material.onBeforeCompile; m.material = c; }   // torn ends have both sides already
      else skins.add(m.material); });
    for (const broken of [false, true]) { fresh(); step(20); if (broken) { const h = hurt(); for (const k in parts) if (!parts[k].wreck) h.lost.set(k, 1); h.show(); }
      turned.push(sides.map(q => { view(v3(...q).multiplyScalar(L).setY(Math.max(q[1] * L, ship ? 6 : -1e9)), v3(0, up, 2)); const one = shot(); skins.forEach(m => { m.side = T.DoubleSide; m.needsUpdate = true; }); const both = shot(); skins.forEach(m => { m.side = T.FrontSide; m.needsUpdate = true; }); return patches(diff(one, both)); })); }
    at.y = sea; out.turned = turned; body().traverse(m => { m.castShadow = !!m.isMesh; });

    // ── A piece in the game: starts where the part was, and falls away behind and down ──
    fresh(); step(20); for (let i = 0; i < 4; i++) shoot(above(1), down); clear(); set(45); G.frame(1 / 60, false);
    const end = shape.stages[2].flat()[0], P = parts[end + 'R'] || parts[end], tip = pieces().find(d => d.geometry === P.whole || d.geometry === P.piece);
    out.piece = tip ? { of: end, at: +(tip.position.clone().sub(body().position).divideScalar(scale).distanceTo(P.at) * scale).toFixed(2), scars: tip.material.scars.uScarCount.value } : null;
    if (tip) { const y = tip.position.y, was = X.partPool.indexOf(tip); if (!ship) tip.userData.vel.set(0, 0, -200); step(60); out.piece.drop = +(y - tip.position.y).toFixed(0); if (!ship) out.piece.behind = +(tip.position.z - (at.z - 200)).toFixed(0);
      step(60 * 9); out.piece.active = X.partPool[was].userData.active; }

    // ── Missiles it survives ──
    out.missiles = [];
    for (let from = 100; from > (player ? 45 : 50); from -= 5) { fresh(); step(5); set(from); step(2); const had = lost().length, before = hp();
      X.spawnMissile(at.clone().add(v3(30, ship ? 60 : 20, 140)), v3(-30, ship ? -45 : -20, -140).normalize(), v3(0, 0, 0), { mesh: body(), alive: true }, player);
      for (let i = 0; i < 120 && hp() === before; i++) step(); step(1); out.missiles.push([from, Math.round(before - hp()), lost().length - had]); }

    // ── The engine, and the fires ──
    out.engine = [];
    for (const s of [1, -1]) { fresh(); step(20); for (let i = 0; i < 3; i++) shoot(above(s).add(v3(0, 0, i * .3)), down);
      const fires = () => G.particles.filter(p => p.emitter === G.emitters.wound && p.type === 'fire'), h = hurt();
      set(player ? 50 : 30); clear(); X.resetParticlePool(); step(30); const early = fires().length; set(20); clear(); X.resetParticlePool(); step(1); clear();
      const born = []; for (let i = 0; i < 90; i++) { const seen = new Set(fires()); step(1); for (const p of fires()) if (!seen.has(p)) born.push(local(p.position)); }
      const k = h.engineOut, n = shape.engines[k], by = q => born.filter(p => p.distanceTo(q) < 4).length / Math.max(born.length, 1);
      out.engine.push({ side: s > 0 ? 'R' : 'L', early, flames: born.length, engine: k, of: shape.engines.length, on: n ? Math.sign(Math.round(n.x * 10)) : 0, atNozzle: n ? +by(n).toFixed(2) : 0, atBreaks: +h.breaks.reduce((a, b) => a + by(b.at), 0).toFixed(2),
        dark: h.hot.length ? h.hot.every(q => (q.mesh.material === X.nozzleDeadMat) === (q.engine === k)) : null }); }

    // ── As new again ──
    const pose = () => view(v3(9, 8, 24).multiplyScalar(L), v3(0, .5 + up, 4)), wreck = () => { for (let i = 0; i < 6; i++) shoot(above(i % 2 ? -1 : 1).add(v3(0, 0, i * .4)), v3(0, -1, .1)); set(20); step(40); };
    pose(); fresh(); step(400); clear(); const born = shot(); out.asNew = {};
    wreck(); clear(); out.asNew.wrecked = diff(born, shot(), 8).length;
    if (player) { // the wave's end gives 25 back at a time; the scars must stand for no more than what is still missing
      const sums = []; for (let k = 0; k < 4; k++) { X.endWave(); X.killEnemy(e, 100); X.noWaves(); e = X.spawnEnemy({}); step(200); sums.push([G.player.hp, +hurt().hits.reduce((a, h) => a + h.hp, 0).toFixed(1), lost().length]); }
      out.repairs = sums; step(100); clear(); out.asNew.repaired = diff(born, shot(), 8).length; wreck(); }
    else { const model = e.hurt.model; X.killEnemy(e, 100); e = null; for (let i = 0; i < 6000 && (!i || X.hulks.length); i++) { X.noWaves(); G.frame(1 / 60, false); } e = X.spawnEnemy({}, who); e.hpMax = e.hp = 100; out.sameModel = e.hurt.model === model; step(400); clear(); out.asNew.nextEnemy = diff(born, shot(), 8).length; wreck(); }
    fresh(true); step(400); clear(); out.asNew.restarted = diff(born, shot(), 8).length;

    // ── Everything at once, to the end: nothing compiled on the way, and it comes apart ──
    fresh(); pose(); step(20); shot(false); const programs = X.renderer.info.programs.length, textures = X.renderer.info.memory.textures;
    for (const to of [80, 70, 45, 20]) { shoot(above(1), down); set(to); step(3); shot(false); }
    clear(); const left = shape.big.filter(k => !hurt().lost.has(k) && !(parts[k].inside && !hurt().lost.has(parts[k].inside))).length;
    if (player) G.player.hp = 0; else { X.killEnemy(e, 100); e = null; } window.__seed(3); G.frame(1 / 60, false); const flew = pieces(); out.burst = [flew.length, left, flew.filter(d => d.userData.engine).length];
    for (let i = 0; i < 20; i++) G.frame(1 / 60, i % 5 === 0); if (!player) { e = X.spawnEnemy({}, who); e.hpMax = e.hp = 100; step(3); } shot(false);
    out.compiled = [X.renderer.info.programs.length - programs, X.renderer.info.memory.textures - textures];
    out.gl = X.renderer.getContext().getError();

    // ── The sheet, in flight: it ends where the last one did, so the frames can be compared ──
    const views = { aft: [v3(9, 8, 24), v3(0, .5 + up, 4)], top: [v3(-6, 30, 8), v3(0, 0, 0)], fore: [v3(-14, 6, -22), v3(0, up, -2)], near: [v3(7, 5, 14), v3(2.5, up, 6)] };
    const blows = [[v3(4, 0, 3), v3(0, -1, 0)], [v3(1.4, .5, 0), v3(0, 0, -1)], [v3(6.5, 0, 5), v3(0, -1, -.2)], [v3(-1, .5, -3), v3(1, -.2, 0)], [v3(3, 0, 1), v3(0, -1, 0)], [v3(2, 0, 9), v3(0, -.4, -1)]];
    const c = document.createElement('canvas'); c.width = W * 4; c.height = H * 5; const x = c.getContext('2d'); x.font = '14px sans-serif';
    fresh(true); out.sheet = {}; const whole = {}, z0 = at.z, fly = n => { for (let i = 0; i < n; i++) { step(); if (!ship) at.z -= 200 / 60; } hold(); };
    for (const [row, [name, to, n]] of [['fresh', 100, 0], ['two hits', 90, 2], ['hit', 65, 4], ['crippled', 45, 8], ['dying', 20, 12]].entries()) { if (!ship) at.z = z0 + (45 + n) * 200 / 60; fresh(); fly(20);
      for (let i = 0; i < n; i++) { const b = blows[i % 6]; hurt().hit(b[0].clone().multiplyScalar(ship ? 3 : L).addScaledVector(b[1], -30).multiplyScalar(scale).add(at), b[1], (100 - to) / n); set(100 - (100 - to) * (i + 1) / n); fly(1); } set(to); fly(25); at.z = z0;
      Object.entries(views).forEach(([k, [p, t]], col) => { view(p.clone().multiplyScalar(L), t.clone().multiplyScalar(L > 2 ? 1.5 : 1));
        const hull = pools.flat().filter(d => d.visible); if (!row) { body().visible = false; const none = shot(false); body().visible = true; whole[k] = shot(false); (out.sheet.craft ||= []).push(diff(none, whole[k]).length); }
        else { const px = shot(false); (out.sheet[name] ||= []).push(diff(whole[k], px).length); }
        x.drawImage(gl, col * W, row * H, W, H);
        const s = `${name}, ${k}: ${lost().join(' ') || 'whole'}`; x.fillStyle = '#000'; x.fillText(s, col * W + 7, row * H + 17); x.fillStyle = '#fff'; x.fillText(s, col * W + 6, row * H + 16); }); }
    out.png = c.toDataURL('image/png');

    // ── The friendly ship of a mission ──
    if (ship) { const n = G.missions.findIndex(m => m.ally); G.launch(n); for (let i = 0; i < 1200 && !(G.mission && G.mission.ally); i++) G.frame(1 / 60, false);
      const s = G.mission.ally, q = [], hit = () => s.mesh.position.clone().add(v3(6, 14, 20)), wounds = () => G.particles.filter(p => p.emitter === G.emitters.wound && p.type === 'smoke').length;
      for (let i = 0; i < 3; i++) { X.hitAlly(hit(), v3(-60, -40, 0)); X.resetParticlePool(); for (let k = 0; k < 60; k++) G.frame(1 / 60, false); q.push([s.hp, s.hurt.hits.length, s.hurt.lost.size, wounds()]); }
      out.ally = { hits: q, sinking: X.hulks.length, charred: +s.hurt.uniforms.uChar.value.toFixed(2) }; }
    return out;
  }, [who, W, H, PLAYERS.includes(who)]);
  await writeFile(join(OUT, `battle-damage-${who}-${TAG}.png`), Buffer.from(r.png.split(',')[1], 'base64')); delete r.png;
  r.errors = [...game.errors]; await game.close(); return r;
};

const results = {}, queue = [...KINDS];
await Promise.all([0, 1, 2, 3].map(async () => { while (queue.length) { const who = queue.shift(); results[who] = await run(who); } }));
let failed = 0, n = 0; const check = (name, ok, detail) => { n++; if (!ok) failed++; console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${detail !== undefined ? '  ' + JSON.stringify(detail) : ''}`); };
for (const who of KINDS) { const r = results[who], player = PLAYERS.includes(who), ship = who === 'frigate'; console.log(`\n${who}`);
  check('every round that strikes leaves one scar', !r.scar.wrong && r.scar.missed < (ship ? 25 : 6) && r.scar.onModel > (ship ? 12 : 20), r.scar);
  check('it is where the round met the skin (craft units: an aircraft spans about 20)', r.scar.median < 1.2 && r.scar.p90 < 3, [r.scar.median, r.scar.p90]);
  check('a hit on one side shows there and not on the other', r.mark.changed > ({ frigate: 60, ace: 30 /* soot on black paint: only the torn metal shows from above */ }[who] || 100) && r.mark.near > .97 && r.mark.farSide < .005 * r.mark.changed, r.mark);
  check('each stage costs one part from each of its groups, on the side that was hit', r.stages.every(s => { const g = r.groups[s.stage], bare = s.lost.map(p => p.replace(/[RL]$/, ''));
    return s.lost.length === g.length && g.every(names => names.some(k => bare.includes(k))) && s.lost.every(p => !/[RL]$/.test(p) || p.endsWith(s.side)); }), r.stages.map(s => s.side + s.stage + ':' + s.lost.join('+')));
  const sided = q => !/[RL]$/.test(q) || q.endsWith('R');
  check('hit on one side and then harder on the other, it loses what is on the other, and gets those back first', r.turn.some(q => q.first.some(p => p.endsWith('L')) || q.first.includes('gun')) && r.turn.every(q => q.then.length > 0 && q.then.every(sided) && q.engine === 1 && JSON.stringify(q.repaired) === JSON.stringify(q.first)), r.turn);
  if (r.fell) check('three shot down at once: every piece falls in a skin of its own, which does not change', r.fell.pieces > 12 && r.fell.skins === r.fell.pieces && r.fell.changed === 0, r.fell);
  const b = Object.entries(r.back); check('put back, each piece makes the craft whole', b.every(([, q]) => q.part > 60 && q.left < .05 * q.part + 60 && !q.nan), Object.fromEntries(b.map(([k, q]) => [k, `${q.left}/${q.part}`])));
  check('no skin is seen from behind, whole or with every part gone (pixels, six views each)', r.turned.every(v => v.every(k => k < 150)), r.turned);
  check('the piece leaves from where the part was, marked as it was, and falls behind', r.piece && r.piece.at < 8 && r.piece.scars > 0 && r.piece.drop > (ship ? 2 : 5) && (ship || r.piece.behind > 40) && !r.piece.active, r.piece);
  check('a missile it survives always knocks something off', r.missiles.length > 5 && r.missiles.every(m => m[1] > 0 && m[2] > 0), r.missiles.map(m => m.join('/')).join(' '));
  check(player ? 'the engine on the side that was hit dies and burns, below 45 HP' : ship ? 'a dying one burns where its parts were' : 'a dying one burns from its breaks and from one engine, which has gone dark',
    r.engine.every(q => q.early === 0 && q.flames > 20 && (ship ? q.atBreaks > .5 : q.dark && (q.of < 2 || q.on === (q.side === 'R' ? 1 : -1)) && (player ? q.atNozzle > .95 : q.atNozzle > .2 && q.atBreaks > .4))), r.engine);
  if (player) check('its picture on the menu shows none of the torn ends', r.picture.ends > 0 && r.picture.same, r.picture);
  if (player) check('repairs take scars and restore parts as the hit points come back', r.repairs.every(([hp, scars]) => scars <= 100 - hp + .1) && r.repairs.at(-1)[2] === 0 && r.repairs.every((q, k) => !k || q[2] <= r.repairs[k-1][2]), r.repairs);
  else check('the next of its type flew the same model', r.sameModel);
  check('as new afterwards', r.asNew.wrecked > 1000 && Object.entries(r.asNew).every(([k, v]) => k === 'wrecked' || v < 40), r.asNew);
  check('nothing is compiled or loaded in the middle of a fight', r.compiled.every(k => k <= 0) && !r.gl, r.compiled);
  check('what was left of it flies out when it blows up (pieces, big parts it had, with an engine)', r.burst[0] >= r.burst[1] && r.burst[1] >= 3 && r.burst[2] === (ship ? 0 : 1), r.burst);
  const { craft, ...hurts } = r.sheet; check('the sheet has the craft in every view, and its damage shows from some side at every state', craft.every(k => k > 5000) && Object.values(hurts).every(v => Math.max(...v) > 300), r.sheet);
  if (ship) check('the friendly ship shows each strike, smokes, and burns as it sinks', r.ally.hits.every(([, h, lost, smoke], i) => h > 0 && lost > (i ? r.ally.hits[i-1][2] : 0) && smoke > 5) && r.ally.sinking === 1 && r.ally.charred > .01, r.ally);
  for (const [k, c] of r.errors) check('page error: ' + k, false, c); }
if (failed) { console.error(`\nFAIL: ${failed} of ${n} checks failed`); process.exit(1); }
console.log(`\nall ${n} checks passed`);
