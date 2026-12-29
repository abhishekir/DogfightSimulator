/**
 * The world: do the land, the sea, the sky and the clouds agree with each other and with the hour?
 *
 *   node .github/tools/world.mjs [--no-render]
 *
 *  - The shape of the land is written twice, as terrainRaw (what the jet hits) and as landGLSL
 *    (what is drawn): the maps the GPU draws are read back and set against terrainRaw.
 *  - The hill shadows in the maps against a ray marched through terrainRaw, with a high and a low sun.
 *  - Trees stand on the ground, and only where the maps paint woods; and those drawn near the jet
 *    cast a shadow, on either GRAPHICS setting.
 *  - At every hour, with the clouds taken away: the brightest thing in the sky is where the sun (or
 *    the moon) is, and the brightest water is where it would be mirrored; day is brighter than night,
 *    and night is bright enough to fly in.
 *  - A mission is flown at its own hour, unless one was chosen on the screens.
 *  - GRAPHICS changes every buffer it should, there and back, with the window resized in between.
 *  - The game still runs with USE_VOLUMETRIC_CLOUDS off.
 *
 * Writes a frame of each hour to .github/tools/out/world-<hour>.png: look at them after touching
 * the sky, the light, the land or the clouds.
 */
import { join } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { openGame, stepper, splice, flag, OUT } from './lib.mjs';

let failures = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok   ' : 'FAIL '} ${what}`); if (!ok) failures++; };
const hooks = h => splice(stepper(h), 'window.__g = {', `window.__x = { landMaps, terrainRaw, renderer, camera, composer, atmoUniforms, cloudShadowUniforms, sunDirection, TIMES, setTime, updateWorldAnchors,
  renderWaterReflection, updateTerrain, stepTerrainBuild, stepVegetationBuild, terrainQueue, vegQueue, vegSquares, canopyAmount, applyGraphics, sceneRT, reflectRT, volumetricClouds, sunLight, GRAPHICS, MISSIONS,
  LAND_N, LAND_LEVELS, LAND_TEXEL, settle(x, z) { do { updateTerrain(x, z); stepTerrainBuild(); } while (terrainQueue.length); while (vegQueue.length) stepVegetationBuild(); },
  get graphics() { return graphics }, get hour() { return timeNow } };\nwindow.__g = {`);
await mkdir(OUT, { recursive: true });
async function open() {
  const g = await openGame({ transform: hooks, viewport: { width: 640, height: 360 } });
  const p = g.page; await p.waitForFunction(() => window.__x, null, { timeout: 90000 });
  await p.evaluate(() => {
    window.__g.snd.init = () => {}; document.getElementById('blocker').style.display = 'none';
    const X = window.__x, G = window.__g, gl = X.renderer.getContext();
    // A picture from `eye` along `dir`: the light in it, bottom row first, and its mean brightness on screen, 0 to 255.
    X.shot = (eye, dir, fov = 60, el = 100) => {
      G.jet.visible = false; G.jet.position.copy(eye); X.settle(eye.x, eye.z);
      const c = X.camera; c.fov = fov; c.updateProjectionMatrix(); c.position.copy(eye); c.up.set(0, 1, 0); c.lookAt(eye.clone().add(dir)); c.updateMatrixWorld();
      for (let i = 0; i < 2; i++) { X.updateWorldAnchors(el); X.renderWaterReflection(); X.composer.render(); }
      const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, a = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, a);
      // And before the camera's tone curve, which has every bright thing the same white: linear light.
      const rt = X.sceneRT, half = new Uint16Array(rt.width * rt.height * 4), un = G.THREE.DataUtils.fromHalfFloat, light = new Float32Array(rt.width * rt.height); X.renderer.readRenderTargetPixels(rt, 0, 0, rt.width, rt.height, half);
      for (let i = 0; i < light.length; i++) light[i] = un(half[i * 4]) * .2126 + un(half[i * 4 + 1]) * .7152 + un(half[i * 4 + 2]) * .0722;
      const l = new Float32Array(w * h); let mean = 0; for (let i = 0; i < l.length; i++) mean += l[i] = a[i * 4] * .2126 + a[i * 4 + 1] * .7152 + a[i * 4 + 2] * .0722;
      return { w: rt.width, h: rt.height, l: light, mean: mean / l.length };
    };
    // Where in the picture its brightest blob is, as a direction. Averaged over squares of n pixels.
    X.brightest = (s, n = 6, keep = () => true) => {
      let best = -1, bx = 0, by = 0, sum = 0; const { w, h, l } = s, v = [];
      for (let y = 0; y + n <= h; y += n) for (let x = 0; x + n <= w; x += n) { let m = 0; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) m += l[(y + j) * w + x + i]; const d = new G.THREE.Vector3((x + n / 2) / w * 2 - 1, (y + n / 2) / h * 2 - 1, .5).unproject(X.camera).sub(X.camera.position).normalize(); if (keep(d)) { v.push([m / n / n, d]); best = Math.max(best, m / n / n); } }
      const out = new G.THREE.Vector3(); for (const [m, d] of v) if (m > best * .7) out.addScaledVector(d, m); return { dir: out.normalize(), best };
    };
  });

  return g;
}
const noErrors = (g, where) => check(!g.errors.size, `no errors on the page (${where})${g.errors.size ? ': ' + [...g.errors.keys()].join(' | ').slice(0, 600) : ''}`);

// ── The land, twice over, and the trees on it ──
async function theLand() {
  const g = await open(), p = g.page;
  const land = await p.evaluate(() => {
    const { landMaps: M, terrainRaw, camera, renderer, LAND_N: N, LAND_LEVELS: LV, LAND_TEXEL: T } = window.__x, gl = renderer.getContext(), fb = gl.createFramebuffer(), out = [];
    // Flown to in two steps, so that part of every map has been wrapped round and drawn again.
    camera.position.set(1234, 900, -2345); camera.updateMatrixWorld(); M.update(); camera.position.x += 900; camera.position.z -= 700; M.update();
    const X_read = (rt, l) => { gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, renderer.properties.get(rt.texture).__webglTexture, 0, l); const a = new Float32Array(N * N * 4); gl.readPixels(0, 0, N, N, gl.RGBA, gl.FLOAT, a); gl.bindFramebuffer(gl.FRAMEBUFFER, null); renderer.state.reset(); return a; };
    window.__x.read = X_read;
    window.__x.texel = (l, k) => { const s = T * 2 ** l, cx = Math.round(camera.position.x / s / 16) * 16 - N / 2, cz = Math.round(camera.position.z / s / 16) * 16 - N / 2, i = cx + 2 + Math.floor((k * .618034 % 1) * (N - 4)), j = cz + 2 + Math.floor((k * .754877 % 1) * (N - 4)); return { x: (i + .5) * s, z: (j + .5) * s, o: (((j % N) + N) % N * N + ((i % N) + N) % N) * 4 }; };
    for (let l = 0; l < LV; l++) { const H = X_read(M.H, l), A = X_read(M.A, l); let sum = 0, worst = 0, copy = 0, sea = 0;
      for (let k = 0; k < 3000; k++) { const t = window.__x.texel(l, k), y = Math.max(terrainRaw(t.x, t.z), -260), d = Math.abs(H[t.o] - y); sum += d; worst = Math.max(worst, d); if (y < 10) sea = Math.max(sea, d); copy = Math.max(copy, Math.abs(A[t.o + 3] - H[t.o])); }
      out.push({ l, mean: sum / 3000, worst, sea, copy }); }
    return out;
  });
  for (const { l, mean, worst, sea, copy } of land) {
    const limit = [.5, .5, .5, 1.5, 5, 5][l], most = [2.5, 2.5, 2.5, 8, 30, 30][l];
    check(mean < limit && worst < most && sea < .1, `map ${l} (${2.5 * 2 ** l} m a texel): heights ${mean.toFixed(2)} m from terrainRaw on average (limit ${limit}), ${worst.toFixed(1)} at worst (limit ${most}), ${sea.toFixed(3)} at the coast and under the sea (limit 0.1)`);
    check(copy < .6, `map ${l}: its height and its normals' copy of it are the same (${copy.toFixed(2)} m, limit 0.6 for half floats)`);
}

const shade = await p.evaluate(() => {
  const X = window.__x, out = [];
  for (const hour of ['noon', 'golden']) { X.setTime(hour); X.landMaps.update(); const s = X.sunDirection;
    for (const l of [0, 2]) { const A = X.read(X.landMaps.A, l); let n = 0, ok = 0, lit = 0;
      for (let k = 0; k < 900; k++) { const t = X.texel(l, k), v = A[t.o + 2]; if (v > .05 && v < .95) continue;
        const y0 = Math.max(X.terrainRaw(t.x, t.z), 0) + 1.5 * 2 ** l; let hit = false;
        for (let d = 6 * 2 ** l; d < 12000; d += 6 + d * .01) { const y = y0 + s.y * d; if (y > 780) break; if (X.terrainRaw(t.x + s.x * d, t.z + s.z * d) > y) { hit = true; break; } }
        n++; if (hit === v < .5) ok++; if (!hit) lit++; }
      out.push({ hour, l, n, agree: ok / n, lit: lit / n }); } }
  return out;
});
for (const { hour, l, n, agree, lit } of shade) check(agree > .93, `hill shadows at ${hour}, map ${l}: agree with a ray through terrainRaw at ${(agree * 100).toFixed(1)}% of ${n} places (limit 93%; ${(lit * 100).toFixed(0)}% are in the sun)`);

// ── The trees ──
const trees = await p.evaluate(() => {
  const X = window.__x, G = window.__g, eye = new G.THREE.Vector3(3400, 200, -3200); X.settle(eye.x, eye.z); let n = 0, off = 0, bare = 0, worst = 0;
  for (const q of X.vegSquares.values()) { const m = q.mesh || q; if (!m.isInstancedMesh && !m.geometry) continue; const a = m.geometry.attributes.iTree, x0 = m.position.x, z0 = m.position.z, count = m.geometry.instanceCount;
    for (let i = 0; i < count; i += 7) { const x = a.getX(i) + x0, y = a.getY(i), z = a.getZ(i) + z0, h = G.ground(x, z); n++; worst = Math.max(worst, Math.abs(y - h)); if (Math.abs(y - h) > 3) off++; const e = 8, sl = Math.hypot(G.ground(x + e, z) - G.ground(x - e, z), G.ground(x, z + e) - G.ground(x, z - e)) / (2 * e); if (X.canopyAmount(h, sl, x, z) <= 0) bare++; } }
  return { n, off, bare, worst };
});
check(trees.n > 500, `${trees.n} trees looked at`);
check(trees.off / trees.n < .02, `trees stand on the ground: ${(trees.off / trees.n * 100).toFixed(1)}% more than 3 m off it (limit 2%), ${trees.worst.toFixed(1)} m at worst`);
check(trees.bare / trees.n < .05, `trees stand in the woods: ${(trees.bare / trees.n * 100).toFixed(1)}% where there are none (limit 5%)`);

noErrors(g, 'land'); await g.close();
}

// The shadow map with the trees and without them: is there a crown in it where each tree that is drawn stands?
async function theTreeShadows() {
  const g = await open(), p = g.page;
  const r = await p.evaluate(() => {
    const X = window.__x, G = window.__g, V = G.THREE.Vector3, out = []; G.jet.visible = false; X.settle(3400, -3200);
    const all = []; for (const m of X.vegSquares.values()) { const a = m.geometry.attributes.iTree, k = m.geometry.attributes.iLook; for (let i = 0; i < m.geometry.instanceCount; i++) all.push([a.getX(i) + m.position.x, a.getY(i), a.getZ(i) + m.position.z, a.getW(i), k.getZ(i)]); }
    // Over the thickest of the woods.
    let at = all[0], most = 0; for (let i = 0; i < all.length; i += 997) { let n = 0; for (let j = 0; j < all.length; j += 7) if (Math.hypot(all[j][0] - all[i][0], all[j][2] - all[i][2]) < 400) n++; if (n > most) { most = n; at = all[i]; } }
    const eye = new V(at[0], at[1] + 150, at[2]); G.jet.position.copy(eye); X.settle(eye.x, eye.z); X.camera.position.copy(eye).add(new V(0, 15, 46)); X.camera.lookAt(eye); X.camera.updateMatrixWorld();
    const depths = on => { for (const m of X.vegSquares.values()) m.castShadow = on; for (let i = 0; i < 2; i++) { X.updateWorldAnchors(100); X.composer.render(); } const t = X.sunLight.shadow.map, a = new Uint8Array(t.width * t.height * 4); X.renderer.readRenderTargetPixels(t, 0, 0, t.width, t.height, a);
      const d = new Float32Array(t.width * t.height); for (let i = 0; i < d.length; i++) d[i] = (((a[i * 4] / 256 + a[i * 4 + 1]) / 256 + a[i * 4 + 2]) / 256 + a[i * 4 + 3]) / 256; return { d, n: t.width }; };
    for (const set of ['high', 'fast']) { G.settings.graphics = set; X.applyGraphics();
      for (const hour of ['morning', 'noon']) { X.setTime(hour); const bare = depths(false), w = depths(true), c = X.sunLight.shadow.camera, span = c.far - c.near, q = new V(); let n = 0, own = 0, covered = 0, trees = 0;
        for (const [x, y, z, h, rank] of all) { if (Math.hypot(x - X.camera.position.x, y - X.camera.position.y, z - X.camera.position.z) > 480 || rank > X.graphics.trees - .02) continue; trees++;
          q.set(x, y + h * .55, z).applyMatrix4(X.sunLight.shadow.matrix); const i = Math.floor(q.y * w.n) * w.n + Math.floor(q.x * w.n), off = (w.d[i] - q.z) * span; if (bare.d[i] < q.z - 3 / span) continue;   // behind a hill
          if (off < -h * .6) { covered++; continue; }          // under another crown
          n++; if (off < h * .6 && w.d[i] < bare.d[i]) own++; }
        let texels = 0; for (let i = 0; i < w.d.length; i++) if (w.d[i] < bare.d[i] - .0002) texels++;
        out.push({ set, hour, trees, n, covered, share: own / n, map: texels / w.d.length }); } }
    G.settings.graphics = 'auto'; X.applyGraphics(); return out;
  });
  for (const { set, hour, trees, n, covered, share, map } of r) check(n > 200 && share > .9, `tree shadows, ${set.toUpperCase()} at ${hour}: of ${trees} trees drawn within 480 m, ${covered} are under another; ${(share * 100).toFixed(0)}% of the other ${n} cast their own (limit 90%); trees cover ${(map * 100).toFixed(0)}% of the shadow map`);
  noErrors(g, 'tree shadows'); await g.close();
}

// ── The hours ──
const means = {};
async function theHours(names) {
  const g = await open(), p = g.page;
  for (const hour of names) {
    const r = await p.evaluate(hour => {
      const X = window.__x, V = window.__g.THREE.Vector3; X.setTime(hour); const s = X.sunDirection, deg = 180 / Math.PI, cut = X.cloudShadowUniforms.uCloudCut.value;
      X.cloudShadowUniforms.uCloudCut.value = 9;      // no clouds
      const side = Math.atan2(s.x, s.z) + .14, el = Math.asin(s.y), aim = (a, e) => new V(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
      const up = X.shot(new V(0, 1500, 0), aim(side, el + .08)), b = X.brightest(up, 6, d => d.y > .005), out = { sky: b.dir.angleTo(s) * deg, turn: null };
      // The sea, from 80 m over some where the light gets in past the hills, looking only at what is
      // deep enough to have no surf. With the sun nearly down there is no such place to be found.
      const l = Math.hypot(s.x, s.z), reach = 80 / Math.tan(el); let sea = null;
      if (el > .06) for (let k = 0; k < 6000 && !sea; k++) { const a = k * 2.4, d = 90 * Math.sqrt(k), x = Math.cos(a) * d, z = Math.sin(a) * d; let ok = true;
        for (let t = 0; t < reach * 1.6 + 200 && ok; t += 60) if (X.terrainRaw(x + s.x / l * t, z + s.z / l * t) > -45) ok = false;
        for (let t = 100; t * s.y < 760 && ok; t += 80) for (const o of [-60, 60]) if (X.terrainRaw(x + s.x / l * reach + s.x * t + s.z / l * o, z + s.z / l * reach + s.z * t - s.x / l * o) > s.y * t - 30) ok = false;
        if (ok) sea = [x, z]; }
      if (sea) { const eye = new V(sea[0], 80, sea[1]), down = X.shot(eye, aim(side, -Math.max(el, .05) - .05)), mirror = new V(s.x, -s.y, s.z), az = v => Math.atan2(v.x, v.z);
        const w = X.brightest(down, 4, d => { if (d.y > -.02) return false; const t = -80 / d.y; return X.terrainRaw(eye.x + d.x * t, eye.z + d.z * t) < -40; });
        out.turn = Math.abs(((az(w.dir) - az(mirror)) * deg + 540) % 360 - 180); out.dip = (Math.asin(w.dir.y) - Math.asin(mirror.y)) * deg; }
      X.cloudShadowUniforms.uCloudCut.value = cut; return out;
    }, hour);
    check(r.sky < 2.5, `${hour}: the brightest of the sky is ${r.sky.toFixed(1)}° from where the light comes from (limit 2.5°)`);
    // Waves throw the glint towards the horizon, the more so the higher the sun, so only its bearing is held to.
    if (r.turn === null) console.log(`      ${hour}: no open sea with the light on it to look at`);
    else check(r.turn < 6, `${hour}: the brightest of the sea is ${r.turn.toFixed(1)}° round from under it (limit 6°; ${r.dip.toFixed(1)}° nearer the horizon than in still water)`);
    means[hour] = await p.evaluate(hour => { const X = window.__x, V = window.__g.THREE.Vector3; X.setTime(hour); return [X.shot(new V(0, 1300, 0), new V(.34, -.1, .93)).mean, X.shot(new V(3400, 200, -3200), new V(-.34, -.17, -.92)).mean]; }, hour);
    await p.screenshot({ path: join(OUT, `world-${hour}.png`) });
  }
  noErrors(g, 'hours'); await g.close();
}
function compareHours() {
  const names = Object.keys(means), line = names.map(n => `${n} ${means[n].map(v => v.toFixed(0)).join('/')}`).join(', ');
  check(['dawn', 'morning', 'noon', 'golden', 'dusk'].every(n => means[n][0] > means.night[0] * 1.25), `night is the darkest (mean luminance of 255, high up/over land: ${line})`);
  check(names.every(n => means[n][0] > 18 && means[n][1] > 9), 'no hour is too dark to fly in (over 18 high up, over 9 low over land)');
}

// ── The settings ──
async function theSettings() {
  const g = await open(), p = g.page;
  const hours = await p.evaluate(() => { const X = window.__x, G = window.__g, out = {}; G.settings.time = 'auto'; out.own = X.MISSIONS.map((m, i) => { G.launch(i); return [m.time, X.hour]; }); G.launch(-1); const a = X.hour; G.launch(-1); out.waves = [a, X.hour]; G.settings.time = 'dusk'; G.launch(0); out.chosen = X.hour; G.settings.time = 'auto'; return out; });
  check(hours.own.every(([a, b]) => a && a === b), `each mission is flown at its own hour (${hours.own.map(o => o[1]).join(', ')})`);
  check(hours.waves[0] !== hours.waves[1], `the waves are at another hour each time (${hours.waves.join(', then ')})`);
  check(hours.chosen === 'dusk', 'an hour chosen on the screens wins over the mission\'s');

  const sizes = () => p.evaluate(() => { const X = window.__x, G = window.__g; X.shot(new G.THREE.Vector3(0, 900, 0), new G.THREE.Vector3(0, -.1, 1)); const c = X.volumetricClouds.cloudRT; return { samples: X.sceneRT.samples, scene: [X.sceneRT.width, X.sceneRT.height], depth: [X.sceneRT.depthTexture.image.width, X.sceneRT.depthTexture.image.height], cloud: c.width / X.sceneRT.width, mirror: X.reflectRT.width / window.innerWidth, shadow: X.sunLight.shadow.map ? X.sunLight.shadow.map.width : 0, trees: X.graphics.trees, mean: X.shot(new G.THREE.Vector3(0, 900, 0), new G.THREE.Vector3(0, -.1, 1)).mean }; });
  const pick = v => p.evaluate(v => { window.__g.settings.graphics = v; window.__x.applyGraphics(); }, v);
  await pick('high'); const high = await sizes(); await pick('fast'); const fast = await sizes(); await p.setViewportSize({ width: 800, height: 300 }); const wide = await sizes(); await pick('high'); const back = await sizes(); await pick('auto');
  check(high.samples === 4 && fast.samples === 0 && fast.cloud < high.cloud && fast.mirror < high.mirror && fast.shadow < high.shadow, `GRAPHICS: FAST draws less (samples ${high.samples} to ${fast.samples}, clouds ${high.cloud.toFixed(2)} to ${fast.cloud.toFixed(2)}, mirror ${high.mirror.toFixed(2)} to ${fast.mirror.toFixed(2)}, shadow ${high.shadow} to ${fast.shadow})`);
  check([high, fast, wide, back].every(s => s.scene[0] === s.depth[0] && s.scene[1] === s.depth[1] && s.mean > 20), `every buffer follows the setting and the window (${[high, fast, wide, back].map(s => `${s.scene.join('×')} mean ${s.mean.toFixed(0)}`).join(', ')})`);
  check(back.samples === 4 && back.cloud > .49 && back.shadow === high.shadow, 'and HIGH puts it all back');
  noErrors(g, 'settings'); await g.close();
}

// ── The older clouds ──
async function theOldClouds() {
  const g = await openGame({ transform: h => splice(hooks(h), 'const USE_VOLUMETRIC_CLOUDS = true;', 'const USE_VOLUMETRIC_CLOUDS = false;'), viewport: { width: 640, height: 360 } });
  await g.page.waitForFunction(() => window.__g, null, { timeout: 90000 });
  const stats = await g.page.evaluate(() => { const G = window.__g, X = window.__x; G.snd.init = () => {}; G.start(); for (let i = 0; i < 60; i++) G.frame(1 / 60, i > 56); const gl = X.renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, a = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, a); let m = 0; for (let i = 0; i < a.length; i += 4) m += a[i + 1]; return m / (a.length / 4); });
  await g.page.screenshot({ path: join(OUT, 'world-billboards.png') });
  check(stats > 20 && !g.errors.size, `with USE_VOLUMETRIC_CLOUDS off it flies and draws (mean green ${stats.toFixed(0)})${g.errors.size ? ': ' + [...g.errors.keys()].join(' | ').slice(0, 600) : ''}`);
  await g.close();
}
if (flag('trees')) { await theTreeShadows(); process.exit(failures ? 1 : 0); }
await Promise.all([theLand(), theTreeShadows(), theSettings(), theOldClouds(), ...(flag('no-render') ? [] : [theHours(['dawn', 'morning', 'noon']), theHours(['golden', 'dusk', 'night'])])]);
if (!flag('no-render')) compareHours();
console.log(failures ? `${failures} FAILED` : 'all ok');
process.exit(failures ? 1 : 0);
