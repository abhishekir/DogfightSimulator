/**
 * The cockpit view: that V changes the view, that the canopy is clear glass drawn without
 * sorting, and that the HUD is on the combiner and its symbols on the world.
 *
 *   node .github/tools/cockpit.mjs [--page file.html] [--tag name]
 *
 * Checks:
 *  - V goes into the cockpit and back, does nothing while paused, and the view is chase for
 *    the death camera and the cockpit again after a restart;
 *  - the canopy: how much of what is behind each pixel comes through it, measured by drawing
 *    the cockpit over black and over white; that every pixel crosses it exactly once, wherever
 *    the pilot's head is; that drawing its triangles in the opposite order, and the
 *    transparent parts added in the opposite order, changes nothing; and that the whole
 *    windscreen bow is inside it;
 *  - nothing of the aircraft's own model is above the nose, and smoke at the pilot's eye is
 *    seen through the canopy but never over the frame round it;
 *  - the HUD: nothing that lies behind the glass is left on the overlay; what the combiner
 *    draws is where drawHUD put it on the screen, wherever the pilot's head is, though the
 *    glass itself moves; and the pitch ladder's rungs are on the real horizon and 5 degrees
 *    either side of it, in any attitude, by three.js's own projection;
 *  - the size on screen of the text on the glass and on the displays at 1366x625;
 *  - the pilot's head moves the same at 20, 60 and 120 frames a second, and one long frame
 *    does not throw it past where it is going.
 *
 * Writes frames to .github/tools/out/cockpit-<tag><case>.png: look at them after touching any of it.
 * Exits 1 on a failed check or a page error.
 */
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { openGame, stepper, splice, arg, outDir } from './lib.mjs';

const OUT = await outDir(), TAG = arg('tag', '') && arg('tag', '') + '-';
let bad = 0;
const check = (ok, what, detail = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${detail ? ': ' + detail : ''}`); };

const transform = html => {
  html = splice(stepper(html), 'while (terrainQueue.length && performance.now() < deadline) {', 'while (terrainQueue.length) {');
  // The same world on every run.
  html = splice(html, '<script type="module">', `<script type="module">
{let a=11;Math.random=()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
`);
  return splice(html, 'window.__g = {', `window.__x = {
  scene, camera, renderer, composer, player, playerJet, hud, hudCanvas, mfd, mfdCanvas, glassCanvas, glassTex, glassEdge, combinerUniforms,
  cockpitScene, cockpitCam, cockpitMesh, canopyInner, combinerMesh, glassPass, head: _head, turn: head, get eye(){return plane.eye.clone().multiplyScalar(JET_SCALE)}, spawnEnemy, MFD_PX, MFD_SIZE, MFD_Y, panelZ,
  get view(){return inCockpit}, sync: syncCockpit, move(dt){cockpitCamera(dt,null)}, drawHUD, lamps: cockpitLight.uLamp.value, redraw(){_mfdAt=-1}, get displays(){return mfdSeen},
  hold(){waveState='hold';mission=null}, ctl, glassT: _gT,
  draw(){drawHUD();composer.render()}, die(){player.hp=0;checkGameOver()}, smoke(p){spawnP(emitters.damageSmoke||emitters.explosion,p,new THREE.Vector3(),2,0x202020,6,'smoke')},
  clearSmoke(){resetParticlePool()}, warn(){missileThreat=900;missileThreatDir.set(1,.3,.5).normalize()}, stopWarn(){missileThreat=0},
}; window.__g = {`);
};
const game = await openGame({ transform, viewport: { width: 1280, height: 720 } });
const p = game.page;
await p.waitForFunction(() => window.__g && window.__x, null, { timeout: 90000 });

await p.evaluate(() => {
  const G = window.__g, X = window.__x, T = G.THREE; G.snd.init = () => {}; G.start(); X.hold();
  const t = window.__t = {};
  t.key = c => window.dispatchEvent(new KeyboardEvent('keydown', { code: c, key: c }));
  // Holds the jet at an altitude and attitude (radians), flying at 200 m/s, for n frames.
  t.hold = (c, n = 1, render = false) => { const q = new T.Quaternion().setFromEuler(new T.Euler(c.pitch || 0, (c.yaw || 0) * Math.PI / 180, c.roll || 0, 'YXZ'));
    const put = () => { X.playerJet.position.set(0, c.alt || 4200, 0); X.playerJet.quaternion.copy(q); X.player.velocity.set(0, 0, -200).applyQuaternion(q); if (X.player.prevVelocity) X.player.prevVelocity.copy(X.player.velocity); X.player.hp = 100; X.player.throttle = .55; };
    for (let i = 0; i < n; i++) { put(); G.frame(1 / 60, false); }
    put(); G.frame(0, false); if (X.view) { X.head.set(0, 0, 0); X.move(0); } X.playerJet.updateMatrixWorld(); X.camera.updateMatrixWorld();
    if (render) X.draw(); };
  // The cockpit alone over a flat grey, in linear light, as [r,g,b,a...] rows from the bottom.
  const W = 640, H = 360, rt = new T.WebGLRenderTarget(W, H, { type: T.FloatType });
  t.W = W; t.H = H;
  t.over = (grey, only) => { const vis = X.cockpitScene.children.map(m => m.visible); if (only) X.cockpitScene.children.forEach(m => { m.visible = only.includes(m); });
    const r = X.renderer, ac = r.autoClear, cc = r.getClearColor(new T.Color()), ca = r.getClearAlpha(); r.autoClear = false;
    r.setRenderTarget(rt); r.setClearColor(new T.Color(grey, grey, grey), 1); r.clear(); r.render(X.cockpitScene, X.cockpitCam);
    const b = new Float32Array(W * H * 4); r.readRenderTargetPixels(rt, 0, 0, W, H, b); r.setRenderTarget(null); r.setClearColor(cc, ca); r.autoClear = ac;
    X.cockpitScene.children.forEach((m, i) => { m.visible = vis[i]; }); return b; };
  // The part of what is behind that comes through each pixel.
  t.through = only => { const a = t.over(0, only), b = t.over(1, only), o = new Float32Array(W * H); for (let i = 0; i < o.length; i++) o[i] = b[i * 4 + 1] - a[i * 4 + 1]; return o; };
  // With the HUD's canvas blank, so the glass is only glass.
  t.blank = () => { X.glassCanvas.getContext('2d').clearRect(0, 0, 1e5, 1e5); X.glassTex.needsUpdate = true; };
  t.shot = () => { const d = document.createElement('canvas'); d.width = innerWidth; d.height = innerHeight; const x = d.getContext('2d');
    x.drawImage(X.renderer.domElement, 0, 0, innerWidth, innerHeight); x.drawImage(X.hudCanvas, 0, 0); return d.toDataURL('image/png'); };
  t.frame = () => { const d = document.createElement('canvas'); d.width = innerWidth; d.height = innerHeight; const x = d.getContext('2d', { willReadFrequently: true });
    x.drawImage(X.renderer.domElement, 0, 0, innerWidth, innerHeight); return x.getImageData(0, 0, d.width, d.height).data; };
});
// The pilot's head at rest, and as far as the load moves it.
const HEADS = [[0, 0, 0], [.01, -.012, .02], [-.01, .012, -.02], [.01, .012, .02], [-.01, -.012, .02]];

/* The key. */
{
  const r = await p.evaluate(() => { const X = window.__x, G = window.__g, t = window.__t, o = {}; const inside = () => [X.view, X.glassPass.enabled, !X.playerJet.userData.canopy.some(m => m.visible)].join();
    t.hold({}, 5); o.start = inside(); t.key('KeyV'); t.hold({}, 1); o.on = inside();
    o.eye = X.camera.position.distanceTo(X.eye.clone().applyQuaternion(X.playerJet.quaternion).add(X.playerJet.position));
    G.togglePause(); t.key('KeyV'); o.paused = inside(); G.togglePause();
    X.die(); o.dead = [X.glassPass.enabled, X.playerJet.userData.canopy.every(m => m.visible)].join(); G.restart(); X.hold(); t.hold({}, 1); o.again = inside();
    t.key('KeyV'); t.hold({}, 1); o.off = inside(); o.behind = X.camera.position.distanceTo(X.playerJet.position); t.key('KeyV'); return o; });
  check(r.start === 'false,false,false' && r.on === 'true,true,true' && r.off === 'false,false,false', 'V goes into the cockpit and back', JSON.stringify(r));
  check(r.eye < .05 && r.behind > 15, 'the camera is at the pilot\'s eye, and behind the jet again', `${(r.eye * 100).toFixed(1)} cm from it; ${r.behind.toFixed(0)} m away`);
  check(r.paused === r.on, 'V does nothing while paused');
  check(r.dead === 'false,true' && r.again === 'true,true,true', 'outside for the death camera, inside again after a restart');
}

/* The canopy. */
{
  const r = await p.evaluate(heads => { const X = window.__x, t = window.__t, T = window.__g.THREE, o = { layers: {}, order: 0, add: 0 }; t.hold({ roll: .4, yaw: 60 }, 3); t.blank();
    const n = t.W * t.H, q = (a, f) => { a = [...a].sort((x, y) => x - y); return a[Math.floor(f * (a.length - 1))]; };
    for (const h of heads) { X.head.set(...h); X.sync();
      const solid = t.through([X.cockpitMesh]), can = t.through([X.cockpitMesh, X.canopyInner]), all = t.through(), sky = [], glass = [];
      for (let i = 0; i < n; i++) if (solid[i] > .99) (all[i] < can[i] - .05 ? glass : sky).push(i);
      const s = sky.map(i => all[i]), g = glass.map(i => all[i]);
      if (!o.sky) { o.sky = [q(s, .01), q(s, .5)]; o.glass = [q(g, .1), q(g, .5)]; o.area = [sky.length / n, glass.length / n]; }
      // Every pixel crosses it once.
      const keep = X.canopyInner.material; X.canopyInner.material = new T.MeshBasicMaterial({ side: T.BackSide, transparent: true, depthTest: false, depthWrite: false, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor, color: new T.Color(1, 1, 1), toneMapped: false });
      const c = t.over(0, [X.canopyInner]); X.canopyInner.material = keep; for (let i = 0; i < n; i++) { const k = Math.round(c[i * 4 + 1]); o.layers[k] = (o.layers[k] || 0) + 1; }
      // In the opposite order.
      const a = t.over(.5), ix = X.canopyInner.geometry.index, was = ix.array.slice(), m = ix.count / 3; for (let k = 0; k < m; k++) for (let j = 0; j < 3; j++) ix.array[k * 3 + j] = was[(m - 1 - k) * 3 + j]; ix.needsUpdate = true;
      const b = t.over(.5); ix.array.set(was); ix.needsUpdate = true;
      X.cockpitScene.children.reverse(); const d = t.over(.5); X.cockpitScene.children.reverse();
      for (let i = 0; i < a.length; i++) { o.order = Math.max(o.order, Math.abs(a[i] - b[i])); o.add = Math.max(o.add, Math.abs(a[i] - d[i])); } }
    // The bow, and the rest of the cockpit from the glareshield back and above the sills, inside the canopy.
    const v = new T.Vector3(), P = X.cockpitMesh.geometry.attributes.position; X.canopyInner.updateMatrixWorld(); o.out = 0; const inv = X.canopyInner.matrixWorld.clone().invert();
    for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i); if (v.y < -.2) continue; o.out = Math.max(o.out, v.applyMatrix4(inv).length()); } return o; }, HEADS);
  check(r.sky[0] > .8 && r.sky[1] > .93 && r.area[0] > .35, 'the canopy is clear', `it lets ${(r.sky[1] * 100).toFixed(1)}% through in the middle of the range, ${(r.sky[0] * 100).toFixed(1)}% at worst, over ${(r.area[0] * 100).toFixed(0)}% of the frame`);
  check(r.glass[0] > .65 && r.glass[1] > .7, 'and so is the HUD\'s glass', `${(r.glass[1] * 100).toFixed(1)}%, over ${(r.area[1] * 100).toFixed(0)}% of the frame`);
  check(Object.keys(r.layers).join() === '1', 'every pixel crosses the canopy exactly once, wherever the head is', JSON.stringify(r.layers));
  check(r.order === 0 && r.add === 0, 'the order its triangles, or the transparent parts, are given in changes nothing', `${r.order}, ${r.add}`);
  check(r.out < 1, 'the canopy is outside everything in it', `furthest part at ${(r.out * 100).toFixed(0)}% of the way to it`);
}

/* What is outside. */
{
  const r = await p.evaluate(() => { const X = window.__x, t = window.__t, T = window.__g.THREE, o = {}; t.hold({ yaw: 120 }, 3); const W = 320, H = 180, rt = new T.WebGLRenderTarget(W, H), a = new Uint8Array(W * H * 4), b = new Uint8Array(W * H * 4);
    const grab = d => { X.renderer.setRenderTarget(rt); X.renderer.clear(); X.renderer.render(X.scene, X.camera); X.renderer.readRenderTargetPixels(rt, 0, 0, W, H, d); X.renderer.setRenderTarget(null); };
    grab(a); X.playerJet.visible = false; grab(b); X.playerJet.visible = true; o.above = 0; o.nose = 0;
    for (let i = 0; i < W * H; i++) if (Math.abs(a[i * 4] - b[i * 4]) + Math.abs(a[i * 4 + 1] - b[i * 4 + 1]) + Math.abs(a[i * 4 + 2] - b[i * 4 + 2]) > 6) { if (i >= W * H / 2) o.above++; else o.nose++; }
    // Smoke round the eye.
    X.clearSmoke(); X.sync(); t.blank(); const solid = t.through([X.cockpitMesh]); X.draw(); const c = t.frame();
    for (let a = -44; a <= 44; a += 11) for (let k = 0; k < 6; k++) X.smoke(new T.Vector3(Math.sin(a * Math.PI / 180), .02, -Math.cos(a * Math.PI / 180)).multiplyScalar(6 + k * 3).applyQuaternion(X.playerJet.quaternion).add(X.camera.position));
    window.__g.frame(0, false); X.draw(); const d = t.frame(); X.clearSmoke(); let s = 0, sn = 0, w = 0, wn = 0;
    for (let y = 0; y < t.H; y++) for (let x = 0; x < t.W; x++) { const k = ((innerHeight - 1 - y * 2) * innerWidth + x * 2) * 4, dd = Math.abs(c[k] - d[k]) + Math.abs(c[k + 1] - d[k + 1]) + Math.abs(c[k + 2] - d[k + 2]);
      if (solid[y * t.W + x] < .01 && y > t.H * .4 && y < t.H * .8) { s += dd / 3; sn++; } else if (solid[y * t.W + x] > .99 && Math.hypot(x - t.W / 2, y - t.H / 2) < 90) { w += dd / 3; wn++; } }
    o.panel = s / sn; o.world = w / wn; return o; });
  check(r.above === 0 && r.nose > 50, 'the aircraft\'s own model is never above the nose', `${r.above} pixels; the nose itself is ${r.nose}`);
  check(r.world > 25 && r.panel < 6, 'smoke at the eye is seen through the canopy and not over the frame round it', `it changes the view by ${r.world.toFixed(0)} levels and the frame by ${r.panel.toFixed(1)}`);
}

/* The HUD on the glass. */
{
  const r = await p.evaluate(heads => { const X = window.__x, G = window.__g, t = window.__t, T = G.THREE, o = { left: 0, drawn: 0, spill: 0, cut: [], shift: [], glass: [], ladder: [], between: [] };
    t.hold({ yaw: 60 }, 60); while (G.enemies.length < 2) X.spawnEnemy({});
    const w = innerWidth, h = innerHeight, ctx = X.glassCanvas.getContext('2d'), rows = X.combinerUniforms;
    const inside = (x, y) => { let c = false; const E = X.glassEdge, n = E.length / 2; for (let i = 0, j = n - 1; i < n; j = i++) { const yi = E[i * 2 + 1], yj = E[j * 2 + 1]; if ((yi > y) !== (yj > y) && x < (E[j * 2] - E[i * 2]) * (y - yi) / (yj - yi) + E[i * 2]) c = !c; } return c; };
    // An enemy ahead inside the glass, and a warning, at each head position. The overlay's
    // canvas is recorded as drawHUD leaves it.
    let ref = null; for (const hd of heads) { t.hold({ yaw: 60 }); const q = X.playerJet.quaternion; G.enemies[0].mesh.position.set(70, 60, -700).applyQuaternion(q).add(X.playerJet.position); G.enemies[1].mesh.position.set(-900, 200, 300).applyQuaternion(q).add(X.playerJet.position);
      X.warn(); X.drawHUD(); const at0 = rows.uRect.value.clone();                      // drawn with the head at rest, so the symbols are the same
      const E0 = X.glassEdge.slice(); X.head.set(...hd); X.drawHUD(); o.glass.push(Math.abs(X.glassEdge[0] - E0[0]) + Math.abs(X.glassEdge[1] - E0[1]));
      const im = X.hud.getImageData(0, 0, w, h).data; for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) if (im[(y * w + x) * 4 + 3] > 8 && inside(x - 1.5, y + .5) && inside(x + 2.5, y + .5) && inside(x + .5, y - 1.5) && inside(x + .5, y + 2.5)) o.left++;
      // Every readout is on the glass, whole.
      const texts = [], ft = X.hud.fillText; X.hud.fillText = function (s, x, y) { const m = X.hud.measureText(s); texts.push([s, x - m.actualBoundingBoxLeft, y - m.actualBoundingBoxAscent, x + m.actualBoundingBoxRight, y + m.actualBoundingBoxDescent]); ft.call(X.hud, s, x, y); }; X.drawHUD(); delete X.hud.fillText;
      const want = [/^KTS$/, /^ALT m$/, /^ *\d+$/, /^M\d/, /^G-?\d/, /^THR/, /^MSL \d/, /^FLR/]; for (const re of want) { const l = texts.filter(v => re.test(v[0]) && (v[0].length > 2)); if (!l.length) o.cut.push('no ' + re); for (const v of l) if (![[1, 2], [3, 2], [1, 4], [3, 4]].every(([a, b]) => inside(v[a], v[b]))) o.cut.push(v[0].trim()); }
      // What the combiner puts on the screen: with the symbols less without them, at 640x360.
      const W = t.W, H = t.H; X.combinerUniforms.uScreen.value.set(w / W, h / H, w, h); const a = t.over(0, [X.combinerMesh]); const R = rows.uRect.value, gd = ctx.getImageData(0, 0, X.glassCanvas.width, X.glassCanvas.height).data, gw = X.glassCanvas.width; t.blank(); const b = t.over(0, [X.combinerMesh]);
      let sx = 0, sy = 0, sn = 0; const seen = new Uint8Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const k = ((H - 1 - y) * W + x) * 4, dd = Math.abs(a[k] - b[k]) + Math.abs(a[k + 1] - b[k + 1]) + Math.abs(a[k + 2] - b[k + 2]); if (dd > .05) { seen[y * W + x] = 1; sx += x; sy += y; sn++; } }
      o.drawn = Math.max(o.drawn, sn);
      // Each such pixel has ink at that place in what drawHUD drew.
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (seen[y * W + x]) { const gx = Math.round((x + .5) * w / W - R.x), gy = Math.round((y + .5) * h / H - R.y); let ink = false; for (let j = -2; j <= 2 && !ink; j++) for (let i = -2; i <= 2; i++) if ((gd[((gy + j) * gw + gx + i) * 4 + 3] || 0) > 4) { ink = true; break; } if (!ink) o.spill++; }
      // And the symbols did not move with the glass: the pixels seen in both head positions' glass agree.
      if (!ref) ref = seen; else { let same = 0, all = 0; for (let y = 122; y < H - 125; y++) for (let x = W / 2 - 90; x < W / 2 + 90; x++) if (ref[y * W + x]) { all++; if (seen[y * W + x]) same++; } o.shift.push(same / all); } }
    X.stopWarn();
    // The ladder, by three.js's own projection of points a long way off at each elevation.
    for (const c of [{}, { roll: .6, pitch: .15 }, { roll: -2.4, pitch: -.3, yaw: 200 }, { roll: 1.5, pitch: .5, yaw: 100 }]) { t.hold(c); X.playerJet.updateMatrixWorld(); for (const e of G.enemies) e.mesh.position.set(0, -3000, 9000).applyQuaternion(X.playerJet.quaternion).add(X.playerJet.position);
      X.drawHUD(); const f = new T.Vector3(0, 0, -1).applyQuaternion(X.playerJet.quaternion), az = Math.atan2(f.x, -f.z), pd = Math.asin(f.y) * 180 / Math.PI, gd = ctx.getImageData(0, 0, X.glassCanvas.width, X.glassCanvas.height).data, gw = X.glassCanvas.width, R = rows.uRect.value;
      const ink = (el, a) => { const e = el * Math.PI / 180, v = new T.Vector3(Math.cos(e) * Math.sin(az + a), Math.sin(e), -Math.cos(e) * Math.cos(az + a)).multiplyScalar(3e4).add(X.camera.position).project(X.camera), x = (v.x * .5 + .5) * w, y = (-v.y * .5 + .5) * h;
        if (!inside(x, y) || Math.abs(x - w / 2) > 150 || Math.abs(y - h / 2) > 100 || y > h / 2 + 80) return null; const gx = Math.round(x - R.x - .5), gy = Math.round(y - R.y - .5); let m = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) m = Math.max(m, gd[((gy + j) * gw + gx + i) * 4 + 3] || 0); return m > 40 ? 1 : 0; };
      for (let el = Math.ceil((pd - 11) / 5) * 5; el <= pd + 11; el += 5) for (const s of [-1, 1]) for (let k = 0; k < 6; k++) { const cs = Math.cos(el * Math.PI / 180), a = s * (4.4 + k * .35) * Math.PI / 180 / cs; if (el < 0) { const near = [-.4, -.2, 0, .2, .4].map(d => ink(el, a + s * d * Math.PI / 180 / cs)).filter(v => v !== null); if (near.length) o.ladder.push(Math.max(...near)); } else { const v = ink(el, a); if (v !== null) o.ladder.push(v); }
        const b = ink(el + 2.5, a); if (b !== null) o.between.push(b); } }
    const mean = a => a.reduce((x, y) => x + y, 0) / a.length; o.points = o.ladder.length; o.ladder = mean(o.ladder); o.between = mean(o.between); return o; }, HEADS);
  check(r.left === 0 && r.drawn > 800, 'everything behind the glass is on it, and nothing of it left on the overlay', `${r.left} pixels left; ${r.drawn} on the glass at 640x360`);
  check(r.spill <= r.drawn * .005, 'the glass shows each symbol where drawHUD put it on the screen', `${r.spill} pixels elsewhere`);
  check(Math.min(...r.shift) > .97 && Math.max(...r.glass) > 8, 'a moving head moves the glass and not the symbols', `glass by up to ${Math.max(...r.glass).toFixed(0)} px, ${r.shift.map(s => (s * 100).toFixed(1) + '%').join(' and ')} of the symbols' pixels where they were`);
  check(!r.cut.length, 'and every readout stays whole on it', r.cut.join(', '));
  check(r.ladder > .97 && r.between < .25, 'the ladder is on the horizon and every 5 degrees, in four attitudes', `${(r.ladder * 100).toFixed(1)}% of ${r.points} points on a rung; ${(r.between * 100).toFixed(0)}% halfway between`);
}

/* The head. */
{
  const r = await p.evaluate(() => { const X = window.__x, T = window.__g.THREE, o = { at: {}, }; const pull = (fps, secs) => { X.head.set(0, 0, 0); X.playerJet.quaternion.identity(); let v = new T.Vector3(0, 0, -200); const n = Math.round(secs * fps);
      for (let i = 0; i < n; i++) { X.player.prevVelocity.copy(v); v.y += 80 / fps; X.player.velocity.copy(v); X.move(1 / fps); } return X.head.clone(); };
    for (const s of [.1, .5]) o.at[s] = [20, 60, 120].map(f => pull(f, s).y * 100); X.head.set(0, 0, 0); X.player.prevVelocity.set(0, 0, -200); X.player.velocity.set(0, 160, -200); X.move(2); o.long = X.head.y * 100; X.head.set(0, 0, 0); X.player.velocity.set(0, 0, -200); return o; });
  const spread = Object.values(r.at).map(a => Math.max(...a) - Math.min(...a));
  check(Math.max(...spread) < .02 && r.at[.5][0] < -.7, 'the head moves the same at 20, 60 and 120 fps', Object.entries(r.at).map(([s, a]) => `${s} s: ${a.map(v => v.toFixed(2)).join(', ')} cm`).join('; '));
  check(r.long < -.7 && r.long >= -1.2, 'one two-second frame does not throw it past its place', `${r.long.toFixed(2)} cm`);
}

/* The text. */
await p.setViewportSize({ width: 1366, height: 625 }); await p.waitForTimeout(300);
{
  const r = await p.evaluate(() => { const X = window.__x, t = window.__t; t.hold({ yaw: 60 }, 2); const px = (c, s) => { const m = c.getTransform(); return parseFloat(/([\d.]+)px/.exec(c.font)[1]) * Math.hypot(m.a, m.b) * s; };
    const glass = [], disp = [], f = innerHeight / 2 / Math.tan(X.camera.fov * Math.PI / 360), a = X.hud.fillText, b = X.mfd.fillText, per = X.MFD_SIZE / X.MFD_PX * f / -X.panelZ(X.MFD_Y);
    X.hud.fillText = function (s, x, y) { glass.push([px(X.hud, 1), s]); a.call(X.hud, s, x, y); }; X.mfd.fillText = function (s, x, y) { disp.push([px(X.mfd, per), s]); b.call(X.mfd, s, x, y); };
    X.redraw(); X.drawHUD(); delete X.hud.fillText; delete X.mfd.fillText; const min = l => l.reduce((m, v) => v[0] < m[0] ? v : m); return { glass: min(glass), disp: min(disp), n: [glass.length, disp.length] }; });
  check(r.glass[0] >= 11 && r.disp[0] >= 14.5, 'the text can be read in a 1366x625 window', `smallest on the glass ${r.glass[0].toFixed(1)} px ("${r.glass[1]}"), on the displays ${r.disp[0].toFixed(1)} px ("${r.disp[1]}")`);
}

/* The head turned: what the glass and the displays showed is still somewhere on the screen. */
{
  const r = await p.evaluate(() => { const X = window.__x, t = window.__t, o = { seen: {}, m: X.player.missileAmmo, f: X.player.flares }; t.hold({ yaw: 60 }, 2);
    for (const [name, yaw, pitch] of [['ahead', 0, 0], ['a little left', .35, 0], ['left', 1.2, 0], ['right', -1.2, 0], ['back left', 2.5, 0], ['back right', -2.5, .3], ['down', 0, -.5], ['up', 0, .9]]) {
      t.hold({ yaw: 60 }); X.turn.yaw = yaw; X.turn.pitch = pitch; X.sync(); X.redraw(); X.warn(); const l = [], a = X.hud.fillText, b = X.mfd.fillText;
      X.hud.fillText = function (s, x, y) { const m = X.hud.getTransform(), u = m.a * x + m.c * y + m.e, v = m.b * x + m.d * y + m.f; if (u >= 0 && v >= 0 && u <= innerWidth && v <= innerHeight) l.push(s.trim()); a.call(X.hud, s, x, y); };
      X.mfd.fillText = function (s, x, y) { const m = X.mfd.getTransform(); if (X.displays >> Math.floor((m.a * x + m.e) / X.MFD_PX) & 1) l.push('D ' + s.trim()); b.call(X.mfd, s, x, y); };
      X.drawHUD(); delete X.hud.fillText; delete X.mfd.fillText; X.stopWarn(); o.seen[name] = l; }
    return o; });
  // Each of these, in one of its forms: on the glass, on the overlay, or on a display in view.
  const want = { speed: /^389( kt)?$/, altitude: /^4200( m)?$/, throttle: /55%?$/, missiles: new RegExp(`^(MSL ${r.m}|${r.m}|D ${r.m}/${r.m})$`), flares: new RegExp(`^(FLR ${r.f}|${r.f}|D ${r.f}/${r.f})$`), hull: /^(D )?100%$/, radar: /^(D )?2 km$/, wave: /^(WAVE 1|D WAVE)$/, warning: /^MISSILE 900m$/ };
  const lost = [], twice = []; for (const [dir, l] of Object.entries(r.seen)) { for (const [k, re] of Object.entries(want)) if (!l.some(s => re.test(s))) lost.push(`${k}, looking ${dir}`); if (l.filter(s => /^(D )?2 km$/.test(s)).length > 1) twice.push(dir); }
  check(!lost.length && !twice.length, 'wherever the head is turned, the speed, altitude, stores, hull and radar are on the screen', [...lost, ...twice.map(d => 'two radars, looking ' + d)].join('; ') || `${Object.keys(r.seen).length} directions`);
}

/* The warning lamps. */
{
  // The pixels the lamps brighten, against the same picture with both out; the most over half a second, as they blink.
  const r = await p.evaluate(() => { const X = window.__x, t = window.__t;
    const best = f => { let m = 0; for (let i = 0; i < 15; i++) { t.hold({ yaw: 60 }, 2); f(); X.drawHUD(); const on = t.over(.2, [X.cockpitMesh]); X.lamps.set(0, 0); const off = t.over(.2, [X.cockpitMesh]); let n = 0; for (let k = 0; k < on.length; k += 4) if (on[k] > off[k] + .5) n++; m = Math.max(m, n); } return m; };
    const o = { none: best(() => {}), missile: best(() => X.warn()) }; X.stopWarn(); o.hull = best(() => { X.player.hp = 20; }); X.player.hp = 100; return o; });
  check(r.none === 0 && r.missile > 30 && r.hull > 30, 'the glareshield\'s lamps light for a missile and for a failing hull, and only then', JSON.stringify(r));
}

/* Frames to look at. */
const shots = [['level', [1366, 625], { alt: 4200 }], ['bank', [1280, 720], { alt: 2600, yaw: 90, roll: -1.2, pitch: -.2 }], ['low', [1280, 720], { alt: 1300, yaw: 200, roll: .4, pitch: -.05 }], ['square', [800, 600], { alt: 3000, yaw: 180, pitch: .1 }], ['tall', [600, 900], { alt: 3000, yaw: 60 }]];
for (const [name, [width, height], c] of shots) { await p.setViewportSize({ width, height }); await p.waitForTimeout(250);
  const u = await p.evaluate(c => { const t = window.__t, G = window.__g; t.hold(c, 90); for (let i = 0; i < 3; i++) window.__x.draw(); return t.shot(); }, c);
  await writeFile(join(OUT, `cockpit-${TAG}${name}.png`), Buffer.from(u.split(',')[1], 'base64')); }

/* High-DPI (DPR 2) cockpit HUD and combiner glass alignment. */
{
  const g2 = await openGame({ transform, viewport: { width: 1366, height: 768 }, scale: 2 });
  const p2 = g2.page;
  await p2.waitForFunction(() => window.__g && window.__x, null, { timeout: 90000 });
  const r = await p2.evaluate(() => {
    const G = window.__g, X = window.__x, T = G.THREE; G.snd.init = () => {}; G.start(); X.hold();
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyV', key: 'KeyV' }));
    const hold = (c = {}) => {
      const q = new T.Quaternion().setFromEuler(new T.Euler(c.pitch || 0, (c.yaw || 0) * Math.PI / 180, c.roll || 0, 'YXZ'));
      const put = () => { X.playerJet.position.set(0, c.alt || 4200, 0); X.playerJet.quaternion.copy(q); X.player.velocity.set(0, 0, -200).applyQuaternion(q); if (X.player.prevVelocity) X.player.prevVelocity.copy(X.player.velocity); X.player.hp = 100; X.player.throttle = .55; };
      for (let i = 0; i < 3; i++) { put(); G.frame(1 / 60, false); }
      put(); G.frame(0, false); X.head.set(0, 0, 0); X.move(0); X.playerJet.updateMatrixWorld(); X.camera.updateMatrixWorld();
    };
    hold({ yaw: 60 });
    const dpr = window.devicePixelRatio, w = innerWidth, h = innerHeight, ctx = X.glassCanvas.getContext('2d');
    const inside = (x, y) => { let c = false; const E = X.glassEdge, n = E.length / 2; for (let i = 0, j = n - 1; i < n; j = i++) { const yi = E[i * 2 + 1], yj = E[j * 2 + 1]; if ((yi > y) !== (yj > y) && x < (E[j * 2] - E[i * 2]) * (y - yi) / (yj - yi) + E[i * 2]) c = !c; } return c; };
    const pt = (m, x, y) => [(m.a * x + m.c * y + m.e) / dpr, (m.b * x + m.d * y + m.f) / dpr];
    const texts = [], ft = X.hud.fillText;
    X.hud.fillText = function (s, x, y) {
      const m = X.hud.getTransform(), bb = X.hud.measureText(s);
      const corners = [[x - bb.actualBoundingBoxLeft, y - bb.actualBoundingBoxAscent], [x + bb.actualBoundingBoxRight, y - bb.actualBoundingBoxAscent], [x - bb.actualBoundingBoxLeft, y + bb.actualBoundingBoxDescent], [x + bb.actualBoundingBoxRight, y + bb.actualBoundingBoxDescent]].map(([u, v]) => pt(m, u, v));
      texts.push([s, pt(m, x, y), corners]); ft.call(X.hud, s, x, y);
    };
    X.drawHUD(); delete X.hud.fillText;
    const cut = [], want = [/^KTS$/, /^ALT m$/, /^ *\d+$/, /^M\d/, /^G-?\d/, /^THR/, /^MSL \d/, /^FLR/];
    for (const re of want) { const l = texts.filter(v => re.test(v[0]) && v[0].length > 2); if (!l.length) cut.push('no ' + re); for (const v of l) if (!v[2].every(([x, y]) => inside(x, y))) cut.push(`${v[0].trim()}@${v[1][1].toFixed(0)}`); }
    const gTScale = Math.hypot(X.glassT[0], X.glassT[1]);
    // Overlay cleared behind glass at full DPR backing resolution.
    const bw = X.hudCanvas.width, bh = X.hudCanvas.height, im = X.hud.getImageData(0, 0, bw, bh).data;
    let left = 0; for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) if (im[(y * bw + x) * 4 + 3] > 8) { const cx = (x + .5) / dpr, cy = (y + .5) / dpr; if (inside(cx - 2, cy) && inside(cx + 2, cy) && inside(cx, cy - 2) && inside(cx, cy + 2)) left++; }
    // Combiner glass shows the HUD where drawHUD put it, and the pitch ladder sits on the horizon.
    const W = 640, H = 360, rt = new T.WebGLRenderTarget(W, H, { type: T.FloatType });
    const over = (grey, only) => { const vis = X.cockpitScene.children.map(m => m.visible); X.cockpitScene.children.forEach(m => { m.visible = only.includes(m); });
      const rd = X.renderer, ac = rd.autoClear, cc = rd.getClearColor(new T.Color()), ca = rd.getClearAlpha(); rd.autoClear = false;
      rd.setRenderTarget(rt); rd.setClearColor(new T.Color(grey, grey, grey), 1); rd.clear(); rd.render(X.cockpitScene, X.cockpitCam);
      const b = new Float32Array(W * H * 4); rd.readRenderTargetPixels(rt, 0, 0, W, H, b); rd.setRenderTarget(null); rd.setClearColor(cc, ca); rd.autoClear = ac;
      X.cockpitScene.children.forEach((m, i) => { m.visible = vis[i]; }); return b; };
    X.combinerUniforms.uScreen.value.set(w / W, h / H, w, h);
    const R = X.combinerUniforms.uRect.value, gw = X.glassCanvas.width, gd = ctx.getImageData(0, 0, gw, X.glassCanvas.height).data;
    const a = over(0, [X.combinerMesh]); ctx.clearRect(0, 0, 1e5, 1e5); X.glassTex.needsUpdate = true; const b = over(0, [X.combinerMesh]);
    let drawn = 0, spill = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const k = ((H - 1 - y) * W + x) * 4;
      if (Math.abs(a[k] - b[k]) + Math.abs(a[k + 1] - b[k + 1]) + Math.abs(a[k + 2] - b[k + 2]) > .05) {
        drawn++; const gx = Math.round(((x + .5) * w / W - R.x) * dpr), gy = Math.round(((y + .5) * h / H - R.y) * dpr);
        let ink = false; for (let j = -4; j <= 4 && !ink; j++) for (let i = -4; i <= 4; i++) if ((gd[((gy + j) * gw + gx + i) * 4 + 3] || 0) > 4) { ink = true; break; }
        if (!ink) spill++;
      }
    }
    // Pitch ladder at DPR 2 on the horizon.
    X.drawHUD(); const gd2 = ctx.getImageData(0, 0, gw, X.glassCanvas.height).data;
    const f = new T.Vector3(0, 0, -1).applyQuaternion(X.playerJet.quaternion), az = Math.atan2(f.x, -f.z), ladder = [];
    for (const s of [-1, 1]) for (let k = 0; k < 6; k++) {
      const ang = s * (4.4 + k * .35) * Math.PI / 180, v = new T.Vector3(Math.sin(az + ang), 0, -Math.cos(az + ang)).multiplyScalar(3e4).add(X.camera.position).project(X.camera);
      const sx = (v.x * .5 + .5) * w, sy = (-v.y * .5 + .5) * h;
      if (!inside(sx, sy)) continue;
      const gx = Math.round((sx - R.x) * dpr), gy = Math.round((sy - R.y) * dpr);
      let m = 0; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) m = Math.max(m, gd2[((gy + j) * gw + gx + i) * 4 + 3] || 0);
      ladder.push(m > 40 ? 1 : 0);
    }
    return { dpr, bw, bh, w, h, cut, gTScale, left, drawn, spill, ladder: ladder.reduce((s, v) => s + v, 0) / ladder.length, ktsY: texts.find(v => v[0] === 'KTS')?.[1][1] };
  });
  for (const [e, n] of g2.errors) { bad++; console.log(`FAIL page (dpr2): ${e} (x${n})`); }
  await g2.close();
  check(r.dpr === 2 && r.bw === r.w * 2 && r.bh === r.h * 2 && !r.cut.length && Math.abs(r.gTScale - 1) < .01 && r.left === 0 && r.drawn > 800 && r.spill <= r.drawn * .005 && r.ladder > .95,
    'at DPR 2 every glass readout, keep-out transform, combiner capture and horizon rung stays aligned',
    `ktsY=${r.ktsY?.toFixed(0)} gT=${r.gTScale.toFixed(2)} left=${r.left} drawn=${r.drawn} spill=${r.spill} ladder=${(r.ladder * 100).toFixed(0)}%${r.cut.length ? ' cut=' + r.cut.join(',') : ''}`);
}

for (const [e, n] of game.errors) { bad++; console.log(`FAIL page: ${e} (x${n})`); }
await game.close();
console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
