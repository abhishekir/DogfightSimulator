/**
 * Does an aircraft show its damage where it was hit, and is what falls off it what it then lacks?
 *
 *   node .github/tools/battle-damage.mjs [--page file.html] [--tag name]
 *
 * For the player's jet and for an enemy, side by side in two pages:
 *  - real rounds are fired at it from all round, and each must leave its scar on the skin close
 *    to where a ray along the round's path meets the model, or passes it nearest;
 *  - one hit on a wing must blacken pixels there and nowhere else (the paint is mirrored left
 *    to right, so a scar painted into it would show on both wings);
 *  - hits on one side must cost parts on that side, one stage at a time, and with each part's
 *    falling piece put back where it left from, the aircraft must look whole again;
 *  - any missile it survives must knock something off;
 *  - its engine: the player's dies on the side that was hit, goes dark and burns there; a dying
 *    enemy burns from its one engine too;
 *  - repaired, restarted, or flown again by the next enemy, it must look exactly like new;
 *  - nothing may be left to compile when the shooting starts.
 *
 * Writes .github/tools/out/battle-damage-{jet,enemy}-<tag>.png: each at five states from four
 * sides. Look at them after touching either model or the damage code.
 */
import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { openGame, stepper, straightTargets, splice, arg, outDir } from './lib.mjs';

const TAG = arg('tag', 'battle-damage'), OUT = await outDir(), W = 640, H = 400;
const SEED = `window.__seed=s=>{let a=s;Math.random=()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}};window.__seed(7);\n`;
const transform = html => {
  html = straightTargets(stepper(html));
  html = splice(html, '<script type="module">', '<script type="module">\n' + SEED);
  html = splice(html, 'while (terrainQueue.length && performance.now() < deadline) {', 'while (terrainQueue.length) {');
  html = splice(html, 'function updateCamera(dt){', 'function updateCamera(dt){if(window.__cam){window.__cam(camera);camera.updateProjectionMatrix();return}');
  return splice(html, 'window.__g = {', `window.__x={jetHurt,spawnEnemy,killEnemy,spawnBullet,spawnMissile,resetParticlePool,renderer,debrisPool,craft,nozzleDeadMat,scene,
    noWaves(){waveState='intermission';waveTimer=1e9},endWave(){waveState='active';waveKilled=0;waveTotal=1}};window.__g = {`);
};

const run = async who => {
  const game = await openGame({ transform, viewport: { width: W, height: H } }), p = game.page;
  await p.waitForFunction(() => window.__g, null, { timeout: 90000 });
  const r = await p.evaluate(async ([who, W, H]) => {
    const G = window.__g, T = G.THREE, X = window.__x, J = G.jet, out = {}, player = who === 'jet';
    G.snd.init = () => {}; G.start(); document.getElementById('hud').style.display = 'none';
    const gl = X.renderer.domElement, v3 = (...a) => new T.Vector3(...a), scale = player ? X.craft.scale : 2;
    let e = null;
    // The aircraft under test, straight and level at (0, 1200, 0); the other one out of the way.
    const at = v3(0, 1200, 0), body = () => player ? J : e.mesh, hurt = () => player ? X.jetHurt : e.hurt;
    const hold = () => { J.position.copy(player ? at : v3(0, 1200, 4000)); J.quaternion.identity(); G.player.velocity.set(0, 0, -200); G.player.throttle = .4;
      if (e) { e.mesh.position.copy(player ? v3(0, 1200, -5000) : at); e.mesh.quaternion.identity(); e.straight = v3(0, 0, -.001); } };
    const step = (n = 1, dt = 1 / 60) => { for (let i = 0; i < n; i++) { hold(); G.frame(dt, false); } hold(); };
    const fresh = restart => { while (G.enemies.length) { G.enemies[0].mesh.removeFromParent(); G.enemies.shift(); }
      if (restart) G.start(); else { G.player.hp = 100; X.jetHurt.reset(); X.debrisPool.forEach(d => { d.userData.active = d.visible = false; }); }
      X.noWaves(); X.spawnEnemy({}); e = G.enemies[0]; e.maxHp = e.hp = 100; X.resetParticlePool(); hold(); };
    const hp = () => player ? G.player.hp : e.hp;
    const view = (p, t, fov = 42) => { window.__cam = c => { c.fov = fov; c.position.copy(p).multiplyScalar(scale).add(at); c.up.set(0, 1, 0); c.lookAt(t.clone().multiplyScalar(scale).add(at)); }; };
    // The frame as it stands, with the particles out of it, at a fixed time and film grain.
    const shot = (bare = true) => { hold(); if (bare) X.resetParticlePool(); window.__el = 30; window.__seed(5); G.frame(0, true);
      const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(gl, 0, 0, W, H); return x.getImageData(0, 0, W, H).data; };
    const diff = (a, b, by = 24) => { const s = []; for (let i = 0; i < a.length; i += 4) if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i+1] - b[i+1]), Math.abs(a[i+2] - b[i+2])) > by) s.push([(i / 4) % W, (i / 4 / W) | 0]); return s; };
    const local = p => p.clone().sub(at).divideScalar(scale);
    // A real round, that passes `through` (model units) flying along `dir` past the aircraft, which
    // is left to fly meanwhile. Slow, so that none steps over the edge of the hit sphere.
    const shoot = (through, dir) => { const before = hp(), was = body().position.clone(); G.frame(1 / 60, false); const v = body().position.clone().sub(was).multiplyScalar(60); dir = dir.clone().normalize();
      const b = X.spawnBullet(through.clone().multiplyScalar(scale).add(body().position).addScaledVector(dir, -40), dir, 240, player); b.userData.vel.add(v);
      for (let i = 0; i < 30 && hp() === before; i++) G.frame(1 / 60, false);
      b.userData.active = b.visible = false; hold(); return before - hp(); };
    let q = 9; const rnd = () => (q = (q * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    step(60); fresh(true); step(2);

    // ── Every round's scar, against a ray through the model ──
    const ray = new T.Raycaster(), off = [], gone = []; let missed = 0;
    for (let i = 0; i < 60; i++) { fresh(); step(1);
      const dir = v3(rnd() - .5, (rnd() - .5) * .8, rnd() - .5).normalize(), through = v3((rnd() - .5) * 8, (rnd() - .5) * 2, (rnd() - .5) * 8);
      if (!shoot(through, dir)) { missed++; continue; }
      const h = hurt().hits; if (h.length !== 1) { gone.push(h.length); continue; }
      body().updateMatrixWorld(true); ray.set(through.clone().multiplyScalar(scale).add(at).addScaledVector(dir, -120), dir); ray.far = 1000;
      const meshes = []; body().traverse(m => { if (m.isMesh && m.material.scars && m.visible) meshes.push(m); });
      const first = ray.intersectObjects(meshes, false)[0];
      if (first) off.push(+local(first.point).distanceTo(h[0].at).toFixed(2)); }
    off.sort((a, b) => a - b); out.scar = { missed, wrong: gone.length, onModel: off.length, median: off[off.length >> 1], p90: off[Math.floor(off.length * .9)], worst: off[off.length - 1] };

    // ── One hit on the right wing: what changes on the screen ──
    fresh(); step(30); view(v3(0, 34, 6), v3(0, 0, 0)); const clean = shot();
    for (const x of [4.4, 4.7]) shoot(v3(x, .5, 2.5), v3(0, -1, 0)); step(300); const marked = shot(), ch = diff(clean, marked), cam = G.camera, spot = hurt().hits[0].at.clone().multiplyScalar(scale).add(at).project(cam);
    const sx = (spot.x * .5 + .5) * W, sy = (-spot.y * .5 + .5) * H; let near = 0; for (const [x, y] of ch) if (Math.hypot(x - sx, y - sy) < 60) near++;
    out.mark = { changed: ch.length, near: +(near / Math.max(ch.length, 1)).toFixed(3), farSide: ch.filter(([x]) => x < W / 2 - 20).length };

    // ── Parts, by stage, from hits on the left; each piece put back where it was ──
    const lost = () => [...hurt().lost.keys()]; out.stages = [];
    const set = f => { if (player) G.player.hp = f; else e.hp = f; };
    for (const s of [1, -1]) { fresh(); step(20); let had = 0;
      for (const [k, to] of [[1, 70], [2, 45], [3, 20]]) { shoot(v3(s * 4.2, .5, 2.5), v3(0, -1, 0)); shoot(v3(s * 4, .5, 3), v3(0, -1, 0)); set(to); step(1);
        const all = lost(); out.stages.push({ side: s > 0 ? 'R' : 'L', stage: k, lost: all.slice(had) }); had = all.length; } }
    // Each part by itself: the aircraft without it and the piece where it left from, against it whole.
    const parts = hurt().shape.parts, back = {}; body().traverse(m => { m.castShadow = false; });   // a piece casts none, and the seam would show
    for (const name in parts) { fresh(); step(20); const P = parts[name], c = P.at; view(v3(c.x + (P.side || 1) * 9, c.y + 11, c.z + 13), c, 50);
      const whole = shot(), h = hurt(); h.lost.set(name, 1); for (const k in parts) if (parts[k].inside === name) h.lost.set(k, 1); h.show(); const without = shot();
      const g = new T.Mesh(P.whole, body().getObjectByProperty('isMesh', true).material); body().traverse(m => { if (m.isMesh && m.material.scars && m.userData.part === name) g.material = m.material; });
      g.position.copy(P.at).multiplyScalar(scale).add(at); g.scale.setScalar(scale); g.receiveShadow = true; X.scene.add(g);
      body().traverse(o => { if (o.userData.stub) o.visible = false; else if (o.isLight) o.intensity = 2; else if (o.userData.part && !o.material.scars) o.visible = true; });
      const again = shot(); X.scene.remove(g); let nan = 0; for (const a of ['position', 'normal', 'uv', 'craftPos']) for (const n of P.whole.attributes[a].array) if (!Number.isFinite(n)) nan++;
      back[name] = { part: diff(whole, without).length, left: diff(whole, again).length, nan }; }
    out.back = back; body().traverse(m => { m.castShadow = !!m.isMesh; });

    // ── The skin faces outwards: drawn from both sides, it looks no different. Whole, then broken ──
    // Close surfaces trade a pixel along their edges (up to 260). A slit along one leading edge is 890.
    const sides = [[14, 9, 14], [-14, 9, -14], [10, -9, -16], [-10, -9, 14], [0, 1, -24], [0, 26, 2]], skins = new Set(), turned = [];
    body().traverse(m => { m.castShadow = false; if (!m.isMesh || m.material.side !== T.FrontSide) return;
      if (m.userData.stub) { const c = m.material.clone(); c.scars = m.material.scars; c.onBeforeCompile = m.material.onBeforeCompile; m.material = c; }   // torn ends have both sides already
      else skins.add(m.material); });
    for (const broken of [false, true]) { fresh(); step(20); if (broken) { const h = hurt(); for (const k in parts) h.lost.set(k, 1); h.show(); }
      turned.push(sides.map(q => { view(v3(...q), v3(0, 0, 2)); const one = shot(); skins.forEach(m => { m.side = T.DoubleSide; m.needsUpdate = true; }); const both = shot(); skins.forEach(m => { m.side = T.FrontSide; m.needsUpdate = true; }); return diff(one, both).length; })); }
    out.turned = turned; body().traverse(m => { m.castShadow = !!m.isMesh; });

    // ── A piece in the game: starts where the part was, and falls away behind and down ──
    fresh(); step(20); for (let i = 0; i < 4; i++) shoot(v3(4.4, .5, 2.5), v3(0, -1, 0)); X.debrisPool.forEach(d => { d.userData.active = d.visible = false; }); set(45); G.frame(1 / 60, false);
    const tip = X.debrisPool.find(d => d.userData.active && d.userData.part && (d.geometry === parts.tipR.whole || d.geometry === parts.tipR.piece)), vel = player ? G.player.velocity : e.velocity;
    out.piece = tip ? { at: +(tip.position.clone().sub(body().position).divideScalar(scale).distanceTo(parts.tipR.at) * scale).toFixed(2), speed: +(tip.userData.vel.length()).toFixed(0), scars: tip.material.scars.uScarCount.value } : null;
    if (tip) { const y = tip.position.y, was = X.debrisPool.indexOf(tip); tip.userData.vel.set(0, 0, -200); step(60); out.piece.drop = +(y - tip.position.y).toFixed(0); out.piece.behind = +(tip.position.z - (at.z - 200)).toFixed(0);
      step(60 * 9); out.piece.active = X.debrisPool[was].userData.active; }

    // ── Missiles it survives ──
    out.missiles = [];
    for (let from = 100; from > (player ? 30 : 50); from -= 5) { fresh(); step(5); if (player) G.player.hp = from; else e.hp = from; step(2); const had = lost().length, before = hp();
      X.spawnMissile(at.clone().add(v3(30, 20, 140)), v3(-30, -20, -140).normalize(), v3(0, 0, 0), { mesh: body(), alive: true }, player);
      for (let i = 0; i < 120 && hp() === before; i++) step(); step(1); out.missiles.push([from, Math.round(before - hp()), lost().length - had]); }

    // ── The engine ──
    out.engine = [];
    for (const s of [1, -1]) { fresh(); step(20); for (let i = 0; i < 3; i++) shoot(v3(s * 3.8, .5, 3.4), v3(0, -1, 0));
      const em = player ? G.emitters.damage : G.emitters.enemyDamage, fires = () => G.particles.filter(p => p.emitter === em && p.type === 'fire');
      set(player ? 50 : 30); X.resetParticlePool(); step(30); const early = fires().length; set(20); X.resetParticlePool(); step(1);
      const born = []; for (let i = 0; i < 90; i++) { const seen = new Set(fires()); step(1); for (const p of fires()) if (!seen.has(p)) born.push(local(p.position)); }
      const nozzle = player ? v3(s * 1.03, 0, 10.7) : v3(0, 0, 12), close = born.filter(p => p.distanceTo(nozzle) < 4).length;
      out.engine.push({ side: s > 0 ? 'R' : 'L', early, flames: born.length, atNozzle: +(close / Math.max(born.length, 1)).toFixed(2),
        dark: player ? J.userData.engines.map(n => n.core.material === X.nozzleDeadMat) : e.hurt.glow.every(g => !g.visible) }); }

    // ── As new again ──
    const pose = () => view(v3(9, 8, 24), v3(0, .5, 4)), wreck = () => { for (let i = 0; i < 6; i++) shoot(v3(4 - i * 1.6, .5, 3), v3(0, -1, .1)); set(20); step(40); }, clear = () => X.debrisPool.forEach(d => { d.userData.active = d.visible = false; });
    pose(); fresh(); step(400); clear(); const born = shot(); out.asNew = {};
    wreck(); clear(); out.asNew.wrecked = diff(born, shot(), 8).length;
    if (player) { // the wave's end gives 25 back at a time; the scars must stand for no more than what is still missing
      const sums = []; for (let k = 0; k < 4; k++) { X.endWave(); X.killEnemy(e, 100); X.noWaves(); X.spawnEnemy({}); e = G.enemies[0]; step(200); sums.push([G.player.hp, +hurt().hits.reduce((a, h) => a + h.hp, 0).toFixed(1), lost().length]); }
      out.repairs = sums; step(100); clear(); out.asNew.repaired = diff(born, shot(), 8).length; wreck(); }
    else { const model = e.hurt.model; X.killEnemy(e, 100); e = null; X.spawnEnemy({}); e = G.enemies[0]; out.sameModel = e.hurt.model === model; step(400); clear(); out.asNew.nextEnemy = diff(born, shot(), 8).length; wreck(); }
    fresh(true); step(400); clear(); out.asNew.restarted = diff(born, shot(), 8).length;

    // ── Everything at once, to the end: nothing compiled on the way ──
    fresh(); pose(); step(20); shot(false); const programs = X.renderer.info.programs.length, textures = X.renderer.info.memory.textures;
    for (const to of [80, 70, 45, 20]) { shoot(v3(4.2, .5, 3), v3(0, -1, 0)); set(to); step(3); shot(false); }
    if (!player) { X.killEnemy(e, 100); e = null; X.spawnEnemy({}); e = G.enemies[0]; } step(3); shot(false);
    out.compiled = [X.renderer.info.programs.length - programs, X.renderer.info.memory.textures - textures];
    if (player) { G.player.hp = 0; G.frame(1 / 60, false); out.burst = X.debrisPool.filter(d => d.userData.active && d.userData.part).length; }
    out.gl = X.renderer.getContext().getError();

    // ── The sheet ──
    const views = { aft: [v3(9, 8, 24), v3(0, .5, 4)], top: [v3(-6, 30, 8), v3(0, 0, 0)], fore: [v3(-14, 6, -22), v3(0, 0, -2)], near: [v3(7, 5, 14), v3(2.5, 0, 6)] };
    const blows = [[v3(4, 0, 3), v3(0, -1, 0)], [v3(1.4, .5, 0), v3(0, 0, -1)], [v3(6.5, 0, 5), v3(0, -1, -.2)], [v3(-1, .5, -3), v3(1, -.2, 0)], [v3(3, 0, 1), v3(0, -1, 0)], [v3(2, 0, 9), v3(0, -.4, -1)]];
    const c = document.createElement('canvas'); c.width = W * 4; c.height = H * 5; const x = c.getContext('2d'); x.font = '14px sans-serif';
    fresh(true); out.sheet = {}; const clear4 = {};
    [['fresh', 100, 0], ['two hits', 90, 2], ['hit', 65, 4], ['crippled', 45, 8], ['dying', 20, 12]].forEach(([name, to, n], row) => { fresh(); step(20);
      for (let i = 0; i < n; i++) { const b = blows[i % 6]; hurt().hit(b[0].clone().addScaledVector(b[1], -20).multiplyScalar(scale).add(at), b[1], (100 - to) / n); set(100 - (100 - to) * (i + 1) / n); step(1); } set(to); step(25);
      Object.entries(views).forEach(([k, [p, t]], col) => { view(p, t);
        if (!row) { body().visible = false; const none = shot(); body().visible = true; clear4[k] = shot(); (out.sheet.aircraft ||= []).push(diff(none, clear4[k]).length); }
        else (out.sheet[name] ||= []).push(diff(clear4[k], shot(false)).length);
        hold(); window.__el = 30; window.__seed(5); G.frame(0, true); x.drawImage(gl, col * W, row * H, W, H);
        const s = `${name}, ${k}: ${lost().join(' ') || 'whole'}`; x.fillStyle = '#000'; x.fillText(s, col * W + 7, row * H + 17); x.fillStyle = '#fff'; x.fillText(s, col * W + 6, row * H + 16); }); });
    out.png = c.toDataURL('image/png'); return out;
  }, [who, W, H]);
  await writeFile(join(OUT, `battle-damage-${who}-${TAG}.png`), Buffer.from(r.png.split(',')[1], 'base64')); delete r.png;
  r.errors = [...game.errors]; await game.close(); return r;
};

const results = await Promise.all(['jet', 'enemy'].map(run));
let failed = 0, n = 0; const check = (name, ok, detail) => { n++; if (!ok) failed++; console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${detail !== undefined ? '  ' + JSON.stringify(detail) : ''}`); };
results.forEach((r, i) => { const player = !i, who = player ? "the player's jet" : 'an enemy'; console.log(`\n${who}`);
  check('every round that strikes leaves one scar', !r.scar.wrong && r.scar.missed < 6 && r.scar.onModel > 20, r.scar);
  check('it is where the round met the skin (model units, of a span of 20)', r.scar.median < 1.2 && r.scar.p90 < 3, [r.scar.median, r.scar.p90]);
  check('a hit on one wing shows there and not on the other', r.mark.changed > 150 && r.mark.near > .97 && r.mark.farSide < .005 * r.mark.changed, r.mark);
  const want = player ? [1, 1, 2] : [0, 2, 2], group = player ? [['flaperon', 'rudder', 'stab'], ['tip'], ['wing', 'fin']] : [[], ['tip', 'canard'], ['wing', 'fin']];
  check('each stage costs its parts, on the side that was hit', r.stages.every(s => s.lost.length === want[s.stage - 1] && s.lost.every(p => (p === 'fin' || p.endsWith(s.side)) && group[s.stage - 1].includes(p.replace(/[RL]$/, '')))), r.stages.map(s => s.side + s.stage + ':' + s.lost.join('+')));
  const b = Object.entries(r.back); check('put back, each piece makes the aircraft whole', b.every(([, q]) => q.part > 60 && q.left < .05 * q.part + 60 && !q.nan), Object.fromEntries(b.map(([k, q]) => [k, `${q.left}/${q.part}`])));
  check('no skin is seen from behind, whole or with every part gone (pixels, six views each)', r.turned.every(v => v.every(k => k < 300)), r.turned);
  check('the piece leaves from where the part was, marked as it was, and falls behind', r.piece && r.piece.at < 8 && r.piece.scars > 0 && r.piece.drop > 5 && r.piece.behind > 40 && !r.piece.active, r.piece);
  check('a missile it survives always knocks something off', r.missiles.length > 5 && r.missiles.every(m => m[1] > 0 && m[2] > 0), r.missiles.map(m => m.join('/')).join(' '));
  check(player ? 'the engine on the side that was hit dies and burns, below 45 HP' : 'a dying one burns from its engine as well, which has gone dark',
    r.engine.every(q => q.early === 0 && q.flames > 20 && (player ? q.atNozzle > .95 && q.dark[0] === (q.side === 'R') && q.dark[1] === (q.side === 'L') : q.atNozzle > .3 && q.dark)), r.engine);
  if (player) check('repairs take scars and restore parts as the hit points come back', r.repairs.every(([hp, scars]) => scars <= 100 - hp + .1) && r.repairs.at(-1)[2] === 0 && r.repairs.every((q, k) => !k || q[2] <= r.repairs[k-1][2]), r.repairs);
  else check('the next enemy flew the same model', r.sameModel);
  check('as new afterwards', r.asNew.wrecked > 1000 && Object.entries(r.asNew).every(([k, v]) => k === 'wrecked' || v < 40), r.asNew);
  check('nothing is compiled or loaded in the middle of a fight', r.compiled.every(k => k <= 0) && !r.gl, r.compiled);
  if (player) check('it comes apart when it dies', r.burst >= 5, r.burst);
  const { aircraft, ...hurts } = r.sheet; check('the sheet has the aircraft in every view, and its damage shows from some side at every state', aircraft.every(k => k > 5000) && Object.values(hurts).every(v => Math.max(...v) > 300), r.sheet);
  for (const [k, c] of r.errors) check('page error: ' + k, false, c); });
if (failed) { console.error(`\nFAIL: ${failed} of ${n} checks failed`); process.exit(1); }
console.log(`\nall ${n} checks passed`);
