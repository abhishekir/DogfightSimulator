/**
 * Audio check: renders the game's own SoundEngine offline and measures it. Ears and
 * headphones differ; these numbers do not.
 *
 *   node .github/tools/audio-check.mjs [--render] [--page file.html]
 *
 * Each scenario runs the real SoundEngine against an OfflineAudioContext, driving
 * snd.update() and snd.updateListener() every 16 ms of audio time exactly as the game
 * does, with every bus but the one under test silenced. It prints a level table
 * (A-weighted, relative to the engine at 70% throttle, which is the mix's reference) and
 * then asserts:
 *
 *  - the mix: each sound sits in a band relative to the engine, so one cannot drown the
 *    others again (the engine once did);
 *  - positional audio: left/right placement, arrival delay d/343, distance falloff,
 *    Doppler against the formula;
 *  - enemy engines: heard over the player's engine before an enemy can fire, a head-on
 *    pass sweeping across the stereo field with a Doppler drop, only the three loudest
 *    voiced (with hysteresis) and none out of earshot, an engine stopping when its blast
 *    is heard, the world bus ducked under a close blast, and eight enemies costing less to
 *    render than the player's engine (offline render time, medians of eleven);
 *  - strikes and enemy gunfire: a hit at 800 m against one at 100 m, metal against dirt
 *    against water, an enemy's guns heard over the engine from where it opens fire, the rate
 *    limit, one voice per thing struck, travel time to a moving listener, and render cost;
 *  - the limiter catches stacked peaks and is transparent below threshold; volume and mute;
 *  - the cockpit view: the engine, the cannon and a blast come through the canopy quieter and
 *    duller, the cannon still clear over the engine, the headset's tones unchanged, the change
 *    made in a tenth of a second or so without a click, and the camera's jump between the two
 *    views not heard as motion;
 *  - regressions this code has actually had: the cannon fusing into a 100 Hz tone (energy
 *    piled below 250 Hz, waveform periodic at the round spacing), the seeker as a pure
 *    tone, the baked filter helper giving low-pass coefficients for a high-pass, and a
 *    missile hit before its sound arrived silencing the launch.
 *
 * The bands are deliberately loose: they catch a broken mix, not a retune. If you retune
 * on purpose and a band no longer fits, move the band and say why in the commit.
 *
 * --render writes gun.wav, lock.wav and rack.wav to .github/tools/out/ for listening: a
 * 1.5 s burst with spin-up and release, the seeker going from seek tone through growl to
 * lock, and the empty-rack cue over the engine; flares.wav three flare salvos, warning.wav
 * the missile warning as a missile closes from the edge of its range, flyby.wav an enemy
 * passing head-on 30 m off, over the engine, and strikes.wav, in order, rounds hitting an
 * enemy at 100 m and at 800 m, the ground and the sea at 300 m, an enemy firing from 300 m,
 * and the player's jet being hit.
 * Exits 1 if any assertion fails or the page reports an error.
 */
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { openGame, exposeSound, stopLoop, flag, outDir } from './lib.mjs';

const RENDER = flag('render');
const game = await openGame({ transform: h => exposeSound(stopLoop(h)), viewport: { width: 200, height: 120 } });
const p = game.page;
await p.waitForFunction(() => window.__snd, null, { timeout: 90000 });

// Nothing is printed until every render is done, so a render that stops must not be waited for:
// fail once neither the render nor its audio clock has moved for STUCK_S seconds. Watched from
// here, not from the page, so it also catches a page that no longer answers.
const STUCK_S = 60;
let at = 'before the first render', moved = Date.now();
const watch = setInterval(() => {
  p.evaluate(() => window.__at?.()).then(now => { if (now && now !== at) { at = now; moved = Date.now(); } }, () => {});
  if (Date.now() - moved > STUCK_S * 1000) { console.error(`FAIL: nothing has moved for ${STUCK_S} s, last seen ${at}`); process.exit(1); }
}, 2000);

const m = await p.evaluate(async (clips) => {
  const THREE = window.__THREE, S = window.__snd.constructor, SR = 48000, Q = 768, FR = Q / SR, C = 343;
  try { localStorage.removeItem('skystrike.audio'); } catch {}
  // ---- analysis ----
  const fft = (re, im) => { const n = re.length;
    for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
    for (let len = 2; len <= n; len <<= 1) { const a = -2 * Math.PI / len;
      for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) { const c = Math.cos(a * k), s = Math.sin(a * k), h = len / 2;
        const vr = re[i + k + h] * c - im[i + k + h] * s, vi = re[i + k + h] * s + im[i + k + h] * c;
        re[i + k + h] = re[i + k] - vr; im[i + k + h] = im[i + k] - vi; re[i + k] += vr; im[i + k] += vi; } } };
  // A-weighting magnitude, IEC 61672.
  const aw = f => { const f2 = f * f; return 1.2589 * (12194 ** 2 * f2 * f2) / ((f2 + 20.6 ** 2) * Math.sqrt((f2 + 107.7 ** 2) * (f2 + 737.9 ** 2)) * (f2 + 12194 ** 2)); };
  const N = 4096, W = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)), wn = W.reduce((a, w) => a + w * w, 0);
  const AW = Float32Array.from({ length: N / 2 }, (_, k) => aw(Math.max(k, 1) * SR / N) ** 2);
  const BANDS = [[20, 250], [250, 1000], [1000, 4000], [4000, 16000]];
  const db = x => +(10 * Math.log10(x + 1e-20)).toFixed(1);
  // Level (A-weighted and unweighted), peak, and share of energy per band over [t0, t1).
  function measure(buf, t0, t1) {
    let pa = 0, pz = 0, blocks = 0, pk = 0; const band = [0, 0, 0, 0];
    for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c);
      for (let i = Math.floor(t0 * SR); i < t1 * SR; i++) pk = Math.max(pk, Math.abs(d[i]));
      for (let s = Math.floor(t0 * SR); s + N <= t1 * SR; s += N / 2, blocks++) {
        const re = new Float32Array(N), im = new Float32Array(N); for (let i = 0; i < N; i++) re[i] = d[s + i] * W[i]; fft(re, im);
        for (let k = 1; k < N / 2; k++) { const pw = 2 * (re[k] ** 2 + im[k] ** 2) / (wn * N), f = k * SR / N; pz += pw; pa += pw * AW[k];
          for (let b = 0; b < 4; b++) if (f >= BANDS[b][0] && f < BANDS[b][1]) band[b] += pw; } } }
    const tot = band.reduce((a, v) => a + v, 0) || 1;
    return { dBA: db(pa / blocks), dBZ: db(pz / blocks), peak: +(20 * Math.log10(pk + 1e-12)).toFixed(1), bands: band.map(v => +(100 * v / tot).toFixed(1)) };
  }
  // Spectral flatness over 200 Hz-6 kHz: 0 is a pure tone, 1 white noise.
  function flatness(buf, t0) { const d = buf.getChannelData(0), a = Math.floor(t0 * SR), n = 8192, re = new Float32Array(n), im = new Float32Array(n);
    for (let i = 0; i < n; i++) re[i] = d[a + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / n)); fft(re, im);
    let lg = 0, ar = 0, c = 0; for (let k = Math.floor(200 * n / SR); k < 6000 * n / SR; k++) { const pw = re[k] ** 2 + im[k] ** 2 + 1e-20; lg += Math.log(pw); ar += pw; c++; }
    return +(Math.exp(lg / c) / (ar / c)).toFixed(3); }
  const autocorr = (x, ms) => { const L = Math.round(ms * SR / 1000); let c = 0, z = 0; for (let i = 0; i + L < x.length; i++) { c += x[i] * x[i + L]; z += x[i] * x[i]; } return +(c / z).toFixed(2); };
  const onset = buf => { const d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) if (Math.abs(d[i]) > 1e-4) return i / SR; return -1; };
  const energy = (buf, ch) => buf.getChannelData(ch).reduce((a, v) => a + v * v, 0);

  // ---- scenario runner ----
  // Chromium loads its HRTF database on a thread of its own when the first HRTF panner appears,
  // and drops it when no context holds one. An offline render that reaches a panner before that
  // thread has begun deadlocks with it: the render takes the lock the loader needs, then waits
  // for the loader. About half the runs of this tool used to hang that way. So load it before
  // anything renders (a 10 ms start was enough in 195 loads of 195), and hold it to the end.
  window.__hrtf = new OfflineAudioContext(2, SR, SR).createPanner(); window.__hrtf.panningModel = 'HRTF';
  await new Promise(res => setTimeout(res, 1500));
  // Every render starts here, so the watch outside can tell which one is running and how far it is.
  let renders = 0;
  const start = (ctx, name) => { const n = ++renders;
    window.__at = () => `render ${n} (${name}, ${ctx.length / SR} s long) at ${ctx.currentTime.toFixed(3)} s`; return ctx.startRendering(); };
  // Render `secs` with only `bus` audible, calling drive(s, t, cam) every 16 ms of audio time;
  // drive may move the camera, which the listener follows.
  // Math.random is seeded for the whole render, so every scenario is deterministic: the
  // engine's noise, an explosion's debris and the gun's per-round variation come out the
  // same on every run, and two renders differ only in what a check changes between them.
  const seeded = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const realRandom = Math.random;
  async function run(bus, secs, drive, opts = {}) {
    Math.random = seeded(opts.seed || 1);
    try { return await render(bus, secs, drive, opts); } finally { Math.random = realRandom; }
  }
  async function render(bus, secs, drive, { setup, cam } = {}) {
    const saved = window.AudioContext;
    window.AudioContext = function () { return new OfflineAudioContext(2, SR * secs, SR); };
    const s = new S(); if (setup) setup(s); s.init(); window.AudioContext = saved;
    for (const k in s.buses) if (bus && k !== bus) s.buses[k].gain.value = 0;
    cam ||= { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
    let f = 0, err = null;
    const step = () => { try { drive(s, f++ * FR, cam); s.updateListener(cam, FR); } catch (e) { err ||= e.stack; } };
    for (let t = Q; t < SR * secs - Q; t += Q) s.ctx.suspend(t / SR).then(() => { step(); s.ctx.resume(); });
    s.updateListener(cam, FR); step();
    const buf = await start(s.ctx, bus || 'every bus');
    if (err) throw new Error(err);
    return { s, buf };
  }
  const idle = (s) => s.update(0.7, 300, false, 0, false, FR, -1, 0);
  const fake = (x, y, z, vx = 0, vy = 0, vz = 0) => ({ position: new THREE.Vector3(x, y, z), userData: { active: true, vel: new THREE.Vector3(vx, vy, vz) } });
  const r = { levels: {} }, L = r.levels;

  // ---- the cockpit view ----
  { // The cabin's own hush is taken out, except where it is what is measured.
    const inside = { setup: s => { s.inCabin = true; } }, cut = b => 100 - b.bands[0] - b.bands[1], c = r.cabin = {};
    const quiet = drive => (s, t) => { if (!s.__quiet) { s.__quiet = true; s.hush.disconnect(); } drive(s, t); };
    const burst = (s, t) => { const on = t >= 0.2 && t < 1.8; s.update(0.7, 300, on, 0, false, FR, -1, on ? 1 : 0); };
    const blast = (s, t) => { idle(s); if (Math.abs(t - 0.1) < FR / 2) s.explosion(new THREE.Vector3(0, 0, -300), 1); };
    const lock = s => s.update(0.7, 300, false, 1, false, FR, 0.8, 0), eng = s => idle(s);
    for (const [name, bus, secs, drive, t0, t1] of [['engine', 'engines', 3, eng, 1, 3], ['cannon', 'weapons', 2.4, burst, 0.6, 1.7], ['blast', 'world', 4, blast, 0.9, 2.5], ['headset', 'cockpit', 2, lock, 0.6, 2]]) {
      const o = measure((await run(bus, secs, drive)).buf, t0, t1), i = measure((await run(bus, secs, quiet(drive), inside)).buf, t0, t1);
      c[name] = { outside: o.dBA, inside: i.dBA, drop: +(o.dBA - i.dBA).toFixed(1), above1k: [cut(o), cut(i)].map(v => +v.toFixed(1)) }; }
    // The hush alone, against the engine heard inside.
    c.hush = +(measure((await run('none', 3, eng, inside)).buf, 1, 3).dBA - c.engine.inside).toFixed(1);
    // V at 1 s: how much of the engine's drop is there 0.15-0.35 s after it, against the same
    // render without V (the engine's own noise wobbles by 2 dB), and the largest step between
    // neighbouring samples in the change against the largest before it.
    const press = on => run('engines', 1.6, quiet((s, t) => { if (on && t >= 1 && !s.inCabin) s.setCabin(true); idle(s); })), { buf } = await press(true), without = (await press(false)).buf, d = buf.getChannelData(0);
    const step = (a, b) => { let m = 0; for (let i = Math.floor(a * SR); i < b * SR; i++) m = Math.max(m, Math.abs(d[i] - d[i - 1])); return m; };
    c.at200ms = +((measure(without, 1.15, 1.35).dBA - measure(buf, 1.15, 1.35).dBA) / c.engine.drop).toFixed(2); c.click = +(step(0.98, 1.3) / step(0.5, 0.98)).toFixed(2);
    // Going in and out again leaves the sound as it was.
    const visit = on => (s, t) => { if (on && t >= 0.3 && t < 0.3 + FR) s.setCabin(true); if (on && t >= 0.8 && t < 0.8 + FR) s.setCabin(false); idle(s); };
    c.back = +(measure((await run('engines', 3, visit(true))).buf, 1.8, 3).dBA - measure((await run('engines', 3, visit(false))).buf, 1.8, 3).dBA).toFixed(2);
    // The camera goes from 46 m behind the jet to its cockpit as the view changes, at 300 m/s.
    const v = []; await run('world', 1, (s, t, cam) => { idle(s); cam.position.z -= 300 * FR; if (Math.abs(t - 0.5) < FR / 2) { cam.position.z -= 46; s.setCabin(true); } v.push(s.listenerVel.length()); }); c.listenerSpeed = +Math.max(...v).toFixed(0); }

  // ---- levels ----
  for (const thr of [0.3, 0.7, 1]) L[`engine ${thr * 100}%`] = measure((await run('engines', 4, s => s.update(thr, 150 + thr * 300, false, 0, false, FR))).buf, 1, 4);
  for (const [name, lock, sig] of [['seek tone', 0.2, 0], ['growl, weak', 0.3, 0.3], ['growl, strong', 0.8, 0.8], ['lock tone', 1, 0.8]]) {
    const { buf } = await run('cockpit', 3, s => s.update(0.7, 300, false, lock, false, FR, sig, 0));
    L[name] = measure(buf, 1, 3);
    if (name === 'seek tone' || name === 'growl, strong') r[`flatness ${name}`] = flatness(buf, 1.5);
  }
  { // Cannon: trigger held 0.25-2.25 s, barrels spun as the game spins them.
    let spin = 0;
    const { buf } = await run('weapons', 3.5, (s, t) => { const on = t >= 0.25 && t < 2.25;
      spin = on ? Math.min(spin + FR / 0.3, 1) : Math.max(spin - FR / 0.5, 0); s.update(0.7, 300, on, 0, false, FR, -1, spin); });
    L['gun burst'] = measure(buf, 0.6, 2.2);
    const d = buf.getChannelData(0), a = SR, n = SR;
    r.gunWaveformPeriodicity = autocorr(d.subarray(a, a + n), 10);
    const e = new Float32Array(n); let y = 0; for (let i = 0; i < n; i++) { y += (Math.abs(d[a + i]) - y) * 0.02; e[i] = y; }
    const mean = e.reduce((s, v) => s + v, 0) / n; for (let i = 0; i < n; i++) e[i] -= mean;
    r.gunEnvelope = { at5: autocorr(e, 5), at10: autocorr(e, 10), at15: autocorr(e, 15) };
  }
  { // Missile launched from under the player, 46 m ahead of the chase camera, pulling away.
    const mi = fake(0, -8, -46, 0, 0, -100);
    const { buf } = await run('weapons', 6, (s, t) => { idle(s); if (Math.abs(t - 0.1) < FR / 2) s.missileLaunch(mi);
      if (t > 0.1) { mi.userData.vel.set(0, 0, -(100 + Math.min((t - 0.1) / 0.45, 1) * 310)); mi.position.addScaledVector(mi.userData.vel, FR); } });
    L['missile launch'] = measure(buf, 0.2, 0.7); L['missile at 3-5 s'] = measure(buf, 3.2, 5.2);
  }
  for (const [name, d, sc] of [['explosion, 300 m', 300, 1], ['explosion, 1500 m', 1500, 1], ['own crash, 80 m', 80, 2]]) {
    const { buf } = await run('world', 6, (s, t) => { idle(s); if (Math.abs(t - FR) < FR / 2) s.explosion(new THREE.Vector3(0, 0, -d), sc); });
    L[name] = measure(buf, d / C, d / C + 0.5);
  }
  { // The empty-rack cue, pressed twice 0.1 s apart: the second press must not stack a second cue.
    const once = (await run('cockpit', 1, (s, t) => { idle(s); if (Math.abs(t - 0.1) < FR / 2) s.rackEmpty(); })).buf;
    const twice = (await run('cockpit', 1, (s, t) => { idle(s); if (Math.abs(t - 0.1) < FR / 2 || Math.abs(t - 0.2) < FR / 2) s.rackEmpty(); })).buf;
    L['rack empty'] = measure(once, 0.1, 0.33);
    r.rackEmptyTwice = +(measure(twice, 0, 1).dBA - measure(once, 0, 1).dBA).toFixed(2);
  }
  { // Flares leaving the dispenser, and the two warnings: rounds close by, and a missile tracking
    // the player at the edge of the warning range and close in. The missile warning's beep rate
    // is counted from the rising edges of its envelope.
    L['flares'] = measure((await run('cockpit', 1, (s, t) => { idle(s); if (Math.abs(t - 0.1) < FR / 2) s.flares(); })).buf, 0.1, 0.4);
    L['round warning'] = measure((await run('cockpit', 3, s => s.update(0.7, 300, false, 0, true, FR, -1, 0))).buf, 1, 3);
    const beeps = buf => { const d = buf.getChannelData(0), n = Math.floor(SR / 1000); let edges = 0, was = false;
      for (let i = SR; i + n < 3 * SR; i += n) { let e = 0; for (let j = 0; j < n; j++) e += d[i + j] * d[i + j]; const on = e / n > 1e-6; if (on && !was) edges++; was = on; }
      return edges / 2; };
    for (const [name, close] of [['missile warning, far', 0.05], ['missile warning, close', 1]]) {
      const { buf } = await run('cockpit', 3, s => s.update(0.7, 300, false, 0, false, FR, -1, 0, close));
      L[name] = measure(buf, 1, 3); r[`beeps/s ${name}`] = beeps(buf);
    }
    r.quietWithoutMissile = measure((await run('cockpit', 3, s => s.update(0.7, 300, false, 0, false, FR, -1, 0, 0))).buf, 1, 3).peak;
  }
  L['ground impact, 60 m'] = measure((await run('world', 2, (s, t) => { idle(s); if (Math.abs(t - FR) < FR / 2) s.impact(new THREE.Vector3(0, 0, -60)); })).buf, 0.1, 0.8);

  // ---- positional ----
  const launchAt = async (pos, yaw = 0) => { const cam = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw) };
    const mi = fake(...pos); const { buf } = await run('weapons', 2, (s, t) => { idle(s); if (t === 0) s.missileLaunch(mi); }, { cam });
    return db(energy(buf, 0)) - db(energy(buf, 1)); };
  r.leftRight = { left: +(await launchAt([-300, 0, 0])).toFixed(1), right: +(await launchAt([300, 0, 0])).toFixed(1),
    yawedLeftSourceBehindLeft: +(await launchAt([0, 0, 300], Math.PI / 2)).toFixed(1), yawedLeftSourceAhead: +(await launchAt([-300, 0, 0], Math.PI / 2)).toFixed(1) };
  r.arrival = {};
  for (const d of [100, 500, 2000]) { const { buf } = await run('world', 7, (s, t) => { idle(s); if (t === 0) s.explosion(new THREE.Vector3(0, 0, -d)); });
    r.arrival[d] = { onset: +onset(buf).toFixed(3), expected: +(d / C).toFixed(3), dBA: measure(buf, d / C, d / C + 0.5).dBA }; }
  { const { s } = await run(null, 0.1, () => {});
    const mi = fake(0, 0, -500, 0, 0, 100); s.missileLaunch(mi); const v = s.voices[0], cents = () => +v.detune[0].value.toFixed(1);
    const at = (vs, vl) => { v.vel.set(0, 0, vs); s.listenerVel.set(0, 0, vl); s._place(v); return cents(); };
    r.doppler = { approach100: [at(100, 0), 1200 * Math.log2(C / (C - 100))], recede100: [at(-100, 0), 1200 * Math.log2(C / (C + 100))],
                  listenerToward100: [at(0, -100), 1200 * Math.log2((C + 100) / C)], approach200Clamped: [at(200, 0), 1200] }; }

  // ---- enemy engines ----
  // A fake enemy, as enemyEngines reads one: nose along `fwd`, moving at `vel`, cruising.
  const enemy = (pos, fwd, vel, speed = 250) => ({ alive: true, currentSpeed: speed, speedCmd: speed, velocity: new THREE.Vector3(...vel),
    mesh: { position: new THREE.Vector3(...pos), quaternion: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), new THREE.Vector3(...fwd).normalize()) } });
  // Power per third-octave band, 100 Hz-10 kHz, in dB, averaged over the channels.
  const THIRDS = Array.from({ length: 21 }, (_, k) => 200 * 2 ** ((k - 3) / 3));
  function thirds(buf, t0, t1) {
    const tb = new Float64Array(THIRDS.length); let blocks = 0;
    for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c);
      for (let s = Math.floor(t0 * SR); s + N <= t1 * SR; s += N / 2, blocks++) {
        const re = new Float32Array(N), im = new Float32Array(N); for (let i = 0; i < N; i++) re[i] = d[s + i] * W[i]; fft(re, im);
        for (let k = 1; k < N / 2; k++) { const f = k * SR / N, pw = 2 * (re[k] ** 2 + im[k] ** 2) / (wn * N);
          for (let b = 0; b < THIRDS.length; b++) if (f >= THIRDS[b] * 2 ** (-1 / 6) && f < THIRDS[b] * 2 ** (1 / 6)) tb[b] += pw; } } }
    return Array.from(tb, v => db(v / blocks));
  }
  // The frequency of the strongest spectral line between f0 and f1 over [t0, t1), channel 0.
  function peakHz(buf, t0, t1, f0, f1) {
    const d = buf.getChannelData(0), sp = new Float64Array(N / 2);
    for (let s = Math.floor(t0 * SR); s + N <= t1 * SR; s += N / 2) { const re = new Float32Array(N), im = new Float32Array(N);
      for (let i = 0; i < N; i++) re[i] = d[s + i] * W[i]; fft(re, im); for (let k = 1; k < N / 2; k++) sp[k] += re[k] ** 2 + im[k] ** 2; }
    let best = 0, at = 0; for (let k = Math.ceil(f0 * N / SR); k < f1 * N / SR; k++) if (sp[k] > best) { best = sp[k]; at = k; }
    return Math.round(at * SR / N);
  }
  const lr = (buf, t0, t1) => { const e = c => buf.getChannelData(c).subarray(Math.floor(t0 * SR), Math.floor(t1 * SR)).reduce((a, v) => a + v * v, 0); return +(db(e(0)) - db(e(1))).toFixed(1); };
  { // Levels: an enemy seen from 140° (where its roar peaks) 100 m off, and one closing head-on.
    for (const [name, pos, fwd, vel] of [['enemy, 100 m off its tail quarter', [0, 0, -100], [0.64, 0, -0.77], [160, 0, -192]],
                                         ['enemy head-on, 500 m', [0, 0, -500], [0, 0, 1], [0, 0, 250]]]) {
      const e = enemy(pos, fwd, vel);
      L[name] = measure((await run('world', 3, s => { idle(s); s.enemyEngines([e], FR); })).buf, 1, 3);
    }
    // Heard over the player's engine and the wind: the best third-octave band of a lone enemy
    // closing head-on against the same band of the engines bus at 70% throttle and 300 m/s.
    // The mean of six seeds: the whine wanders, and two seconds of one seed reads anywhere
    // within a couple of dB.
    const seeds = [1, 2, 3, 4, 5, 6], masker = [];
    for (const seed of seeds) masker.push(thirds((await run('engines', 4, idle, { seed })).buf, 1, 4));
    r.enemyAudible = {};
    for (const d of [500, 1000, 1500]) { const e = enemy([0, 0, -d], [0, 0, 1], [0, 0, 250]), diff = new Array(THIRDS.length).fill(0);
      for (const [k, seed] of seeds.entries()) thirds((await run('world', 3, s => { idle(s); s.enemyEngines([e], FR); }, { seed })).buf, 1, 3).forEach((v, i) => { diff[i] += (v - masker[k][i]) / seeds.length; });
      const best = Math.max(...diff); r.enemyAudible[d] = { bestBandVsEngine: +best.toFixed(1), atHz: Math.round(THIRDS[diff.indexOf(best)]) }; }
  }
  { // A head-on pass: the listener flies -Z at 300 m/s, the enemy +Z at 250 m/s, 30 m to the left
    // and 10 m up, from 2,200 m ahead, so they pass at 4 s.
    const e = enemy([-30, 10, -2200], [0, 0, 1], [0, 0, 250]), pass = 2200 / 550;
    const { buf } = await run('world', 7, (s, t, cam) => { idle(s); cam.position.z = -300 * t; e.mesh.position.z = -2200 + 250 * t; s.enemyEngines([e], FR); });
    r.enemyPass = { lrAhead: lr(buf, pass - 1.6, pass - 1.4), lrAtPass: lr(buf, pass - 0.1, pass + 0.1), lrBehind: lr(buf, pass + 1.4, pass + 1.6),
      whineBeforeHz: peakHz(buf, pass - 1, pass - 0.3, 600, 4500), whineAfterHz: peakHz(buf, pass + 0.4, pass + 1.2, 600, 4500),
      atPass: measure(buf, pass - 0.1, pass + 0.15).dBA };
  }
  { // Which enemies get a voice. No rendering: the audio clock stays at 0 and every call is direct.
    const { s } = await run(null, 0.1, () => {});
    const cam = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
    const tick = list => { s.enemyEngines(list, FR); s.updateListener(cam, FR); };
    const voiced = list => list.map(e => s._engines.some(v => v.enemy === e && !v.released));
    // Eight closing head-on from 300 m to 1,700 m: only the three nearest are voiced.
    const eight = Array.from({ length: 8 }, (_, i) => enemy([0, 0, -(300 + 200 * i)], [0, 0, 1], [0, 0, 250]));
    tick(eight);
    r.enemyVoices = { eight: voiced(eight).map(Number).join(''), live: s.voices.filter(v => v.enemy && !v.released).length };
    for (const e of eight) e.alive = false; tick(eight);
    r.enemyVoices.afterAllDied = s._engines.length;
    // Out of earshot: none at 3.2 km; one flying away from 2.9 km keeps its voice to 3.3 km.
    const far = enemy([0, 0, -3200], [0, 0, 1], [0, 0, 250]); tick([far]); r.enemyVoices.at3200 = s._engines.length;
    const away = enemy([0, 0, -2900], [0, 0, -1], [0, 0, -250]); tick([away]); const had = s._engines.length; let lostAt = null;
    for (let i = 0; i < 200 && lostAt === null; i++) { away.mesh.position.z -= 5; tick([away]); if (!s._engines.length) lostAt = -away.mesh.position.z; }
    r.enemyVoices.leaving = { had, lostAt }; away.alive = false; tick([away]);
    // Hysteresis: a fourth enemy wavering about as loud as three voiced ones takes no voice;
    // once clearly louder it takes the quietest one's.
    const three = [0, 1, 2].map(i => enemy([100 * i - 100, 0, -500], [0, 0, 1], [0, 0, 250])), fourth = enemy([0, 100, -505], [0, 0, 1], [0, 0, 250]);
    const made = () => s.voices.filter(v => v.enemy).length;
    tick(three); const before = made();
    for (let i = 0; i < 120; i++) { fourth.mesh.position.z = -505 + 25 * Math.sin(i / 5); three[2].mesh.position.z = -500 - 25 * Math.sin(i / 7); tick([...three, fourth]); }
    r.enemyVoices.wavering = { voicesMade: made() - before, fourthVoiced: voiced([fourth])[0] };
    fourth.mesh.position.z = -150; tick([...three, fourth]);
    r.enemyVoices.clearlyLouder = { voicesMade: made() - before, fourthVoiced: voiced([fourth])[0], voiced: s._engines.filter(v => !v.released).length };
  }
  { // Killed 1,029 m away (3 s of sound travel) at 0.5 s: its engine is heard until its end is, at 3.5 s.
    // Its Doppler shift (closing at 250 m/s) must hold until then: all that sound was sent in flight.
    const e = enemy([0, 0, -1029], [0, 0, 1], [0, 0, 250]); let removedAt = null; const cents = {};
    // Killed after enemyEngines has run, as the game kills them, so updateListener releases it.
    const { buf } = await run('world', 5, (s, t) => { idle(s); s.enemyEngines([e], FR); if (t >= 0.5) e.alive = false;
      if (s.voices.length && (Math.abs(t - 0.4) < FR / 2 || Math.abs(t - 2) < FR / 2)) cents[t < 1 ? 'alive' : 'dead'] = +s.voices[0].detune[2].value.toFixed(0);
      if (t > 0.5 && !s.voices.length && removedAt === null) removedAt = +t.toFixed(2); });
    r.enemyKilled = { heardUntilBlast: measure(buf, 2.9, 3.4).dBA, afterBlast: measure(buf, 3.7, 4.5).peak, voiceRemovedAt: removedAt, whineCents: cents };
  }
  { // A blast ducks the world bus's continuous sounds, the enemy engines, as it arrives.
    const duck = async d => { let min = 1; await run('world', 2 + d / C, (s, t) => { idle(s); if (t === 0) s.explosion(new THREE.Vector3(0, 0, -d));
      min = Math.min(min, s.worldDuck.gain.value); }); return +min.toFixed(2); };
    r.worldDuck = { at100: await duck(100), at2000: await duck(2000) };
  }
  { // Cost: offline render time of 20 s of eight enemies (three voiced) and of the player's engine,
    // each alone: wired straight to the output with the rest unplugged, as a node nothing pulls on
    // is not rendered (with nothing wired up, a render takes about 16 ms). Interleaved and repeated,
    // medians compared. Taking each as the difference it makes to the whole mix gives the same
    // ratio, 0.72, but a difference of two large noisy times: with four copies of this tool on four
    // cores its standard deviation over seven rounds was 0.20, against 0.09 this way, and it failed
    // by chance. The HRTF database is already loaded, as a running game's is: loading it competes
    // for the CPU.
    const PRO = S.prototype, layers = s => [s.roarGain, s.rumbleGain, s.whineGain, s.abGain, s.crackleGain];
    async function renderMs(prep) {
      Math.random = seeded(1);
      const saved = window.AudioContext; window.AudioContext = function () { return new OfflineAudioContext(2, SR * 20, SR); };
      const s = new S(); s.init(); window.AudioContext = saved; Math.random = realRandom;
      const cam = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
      s.updateListener(cam, FR); idle(s); prep(s); s.updateListener(cam, FR);
      const t0 = performance.now(); await start(s.ctx, 'cost'); return performance.now() - t0;
    }
    const fleet = () => Array.from({ length: 8 }, (_, i) => enemy([Math.cos(i) * 400, 40 * i, Math.sin(i) * 400], [Math.sin(i), 0, Math.cos(i)], [250 * Math.sin(i), 0, 250 * Math.cos(i)]));
    const only = (s, nodes) => { s.output.disconnect(); for (const n of nodes) { n.disconnect(); n.connect(s.ctx.destination); } };
    const T = { engine: [], eight: [] };
    for (let k = 0; k < 11; k++) {
      T.engine.push(await renderMs(s => only(s, layers(s))));
      T.eight.push(await renderMs(s => { s.enemyEngines(fleet(), FR); only(s, [s.worldDuck]); }));
    }
    const med = a => a.sort((x, y) => x - y)[a.length >> 1];
    r.enemyCost = { engineMs: Math.round(med(T.engine)), eightEnemiesMs: Math.round(med(T.eight)) };
  }

  // ---- strikes and enemy gunfire ----
  {
    const V3 = (...a) => new THREE.Vector3(...a), H = r.strikes = {};
    // Energy-weighted mean frequency over [t0, t1): how bright a sound is.
    const centroid = (buf, t0, t1) => { let num = 0, den = 0;
      for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); for (let s = Math.floor(t0 * SR); s + N <= t1 * SR; s += N / 2) { const re = new Float32Array(N), im = new Float32Array(N);
        for (let i = 0; i < N; i++) re[i] = d[s + i] * W[i]; fft(re, im); for (let k = 2; k < N / 2; k++) { const pw = re[k] ** 2 + im[k] ** 2; num += pw * k * SR / N; den += pw; } } }
      return Math.round(num / den); };
    // What each has to be heard over: the engine and wind, and those with the cannon firing.
    const engine = thirds((await run('engines', 4, idle)).buf, 1, 4);
    let spin = 0; const firing = thirds((await run(null, 3, s => { spin = Math.min(spin + FR / 0.3, 1); s.update(0.7, 300, true, 0, false, FR, -1, spin); })).buf, 1, 3);
    const over = (tb, mask) => +Math.max(...tb.map((v, i) => v - mask[i])).toFixed(1);
    // 100 rounds a second landing on one thing for 1.5 s, `d` metres ahead of a still listener.
    const e0 = {}, stream = (kind, d) => run('world', 2 + d / C, (s, t) => { idle(s); if (t < 1.5) for (let k = 0; k < 1.6; k++) s.roundHit(kind, V3(0, 0, -d), null, e0[kind + d] ||= {}); });
    for (const [name, kind, d] of [['hits on an enemy, 100 m', 'metal', 100], ['hits on an enemy, 800 m', 'metal', 800], ['rounds in the ground, 300 m', 'dirt', 300], ['rounds in the sea, 300 m', 'water', 300]]) {
      const { buf } = await stream(kind, d), t0 = d / C + 0.2, t1 = d / C + 1.5, tb = thirds(buf, t0, t1);
      L[name] = measure(buf, t0, t1);
      H[name] = { onset: +onset(buf).toFixed(2), expected: +(d / C).toFixed(2), centroidHz: centroid(buf, t0, t1), overEngine: over(tb, engine), overFiring: over(tb, firing), flatness: flatness(buf, t0 + 0.3) };
    }
    // An enemy's volley: five rounds 0.15 s apart, as one looses them; and five striking the player.
    const shooter = {};
    for (const d of [300, 500]) { const { buf } = await run('world', 3 + d / C, (s, t) => { idle(s); for (let k = 0; k < 5; k++) if (Math.abs(t - 0.15 * k) < FR / 2) s.enemyGun(shooter, V3(0, 0, -d), null); });
      const name = `enemy gun, ${d} m`, t0 = d / C, t1 = d / C + 0.75; L[name] = measure(buf, t0, t1);
      const x = new Float32Array(Math.round(0.6 * SR)), a = Math.round((t0 + 0.05) * SR), b = buf.getChannelData(0); for (let i = 0; i < x.length; i++) x[i] = b[a + i];
      H[name] = { onset: +onset(buf).toFixed(2), expected: +(d / C).toFixed(2), overEngine: over(thirds(buf, t0, t1), engine), overFiring: over(thirds(buf, t0, t1), firing), waveformPeriodicity: autocorr(x, 1000 / 27) }; }
    L['own airframe hit'] = measure((await run('world', 2, (s, t) => { idle(s); for (let k = 0; k < 5; k++) if (Math.abs(t - 0.15 * k) < FR / 2) s.airframeHit(); })).buf, 0, 0.8);
    // How many are voiced: one target, two at once, and a lone round.
    const voices = async fn => { let made = 0, live = 0; const { s } = await run('world', 5, (s, t) => { idle(s); if (t < 2) fn(s, t); live = Math.max(live, s.voices.length); },
      { setup: s => { const shot = s._shot; s._shot = function (...a) { made++; return shot.apply(this, a); }; } }); return { soundsPerSecond: made / 2, voices: live, left: s.voices.length }; };
    const A = {}, B = {}, hose = (s, t, e, x) => { for (let k = 0; k < 1.6; k++) s.roundHit('metal', V3(x, 0, -300), null, e); };
    H.voices = { one: await voices((s, t) => hose(s, t, A, 0)), two: await voices((s, t) => { hose(s, t, A, 0); hose(s, t, B, 200); }),
      outOfEarshot: await voices(s => s.roundHit('water', V3(0, 0, -3000))) };
    // Travel time from a moving listener, against the formula: flying at 300 m/s toward a sound
    // made 500 m ahead, it is met after 500 / (343 + 300) s; flying away, held at 500 / 343.
    H.moving = {};
    for (const [name, v] of [['toward', -300], ['away', 300]]) { let f = 0; const { buf } = await run('world', 3, (s, t, cam) => { idle(s); cam.position.z = v * t; if (f++ === 12) s.roundHit('metal', V3(0, 0, v * t - 500), null, {}); });
      H.moving[name] = [+(onset(buf) - 12 * FR).toFixed(3), +(500 / (C + Math.max(-v, 0))).toFixed(3)]; }
    // One voice carries every strike on its way from a target, and must be where each came
    // from as it arrives: two rounds 0.3 s apart, the first to the left and the second right.
    { let f = 0; const e = {}, { buf } = await run('world', 2, s => { idle(s); if (f === 0) s.roundHit('dirt', V3(-300, 0, 0), null, e); if (f === 19) s.roundHit('dirt', V3(300, 0, 0), null, e); f++; });
      const t0 = 300 / C; H.sharedVoice = { first: lr(buf, t0, t0 + 0.09), second: lr(buf, t0 + 19 * FR, t0 + 19 * FR + 0.09) }; }
    // Cost: 20 s with 100 rounds a second landing on each of two enemies and two more firing
    // throughout, against without, stepped as the game steps it. Interleaved, the fastest of each.
    const step = async busy => { const ta = performance.now(); let f = 0; const g = [{}, {}];
      await run(null, 8, (s, t) => { idle(s); f++; if (!busy) return; hose(s, t, A, 0); hose(s, t, B, 200); if (f % 9 === 0) g.forEach((e, i) => s.enemyGun(e, V3(100 * i, 0, -400), null)); });
      return performance.now() - ta; };
    const quiet = [], busy = []; for (let k = 0; k < 5; k++) { quiet.push(await step(false)); busy.push(await step(true)); }
    H.costMsPer20s = Math.round((Math.min(...busy) - Math.min(...quiet)) * 20 / 8);
  }

  // ---- limiter, volume, mute ----
  { const { buf } = await run('world', 2, (s, t) => { idle(s); if (t === 0) for (let i = 0; i < 20; i++) s.explosion(new THREE.Vector3(0, 0, -1)); });
    r.twentyStackedPeak = measure(buf, 0, 2).peak; }
  { const one = async setup => (await run('world', 2, (s, t) => { idle(s); if (t === 0) s.explosion(new THREE.Vector3(0, 0, -100)); }, { setup })).buf;
    const bypass = s => { const init = s.init.bind(s); s.init = () => { init(); s.master.disconnect(); s.master.connect(s.output); }; };
    r.limiterTransparency = +(measure(await one(), 0, 2).dBA - measure(await one(bypass), 0, 2).dBA).toFixed(2);
    r.halfVolume = +(measure(await one(s => { s.volume = 0.5; }), 0, 2).dBA - measure(await one(), 0, 2).dBA).toFixed(2);
    r.mutedPeak = measure(await one(s => { s.muted = true; }), 0, 2).peak; }

  // ---- regressions ----
  { const resp = (type, fc, f) => { const h = S._biquad(type, fc, 0.7, SR); let pk = 0;
      for (let i = 0; i < SR; i++) { const y = h(Math.sin(2 * Math.PI * f * i / SR)); if (i > SR / 2) pk = Math.max(pk, Math.abs(y)); } return +(20 * Math.log10(pk)).toFixed(1); };
    r.biquad = { hp500at100: resp('highpass', 500, 100), hp500at5k: resp('highpass', 500, 5000), lp500at100: resp('lowpass', 500, 100),
                 lp500at5k: resp('lowpass', 500, 5000), bp2kAt2k: resp('bandpass', 2000, 2000) }; }
  { // An enemy missile 700 m away (2 s of sound travel) that hits at 1.07 s, before its launch is heard.
    const mi = fake(0, 0, -700, 0, 0, 400); let removedAt = null;
    const { buf } = await run('weapons', 4, (s, t) => { idle(s); if (t === 0) s.missileLaunch(mi);
      if (mi.userData.active) { mi.position.addScaledVector(mi.userData.vel, FR); if (t >= 1.07) mi.userData.active = false; }
      if (t > 0 && !s.voices.length && removedAt === null) removedAt = +t.toFixed(2); });
    r.earlyHitMissile = { ignition: measure(buf, 700 / C, 700 / C + 0.5).dBA, voiceRemovedAt: removedAt }; }

  // ---- renders for listening ----
  if (clips) {
    const enc = buf => { const n = buf.length, ch = [buf.getChannelData(0), buf.getChannelData(1)]; let pk = 0; for (const c of ch) for (const v of c) pk = Math.max(pk, Math.abs(v));
      const g = 0.9 / (pk || 1), i16 = new Int16Array(n * 2); for (let i = 0; i < n; i++) { i16[2 * i] = ch[0][i] * g * 32767; i16[2 * i + 1] = ch[1][i] * g * 32767; }
      let s = ''; const u8 = new Uint8Array(i16.buffer); for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
    let spin = 0;
    r.wav = { gun: enc((await run('weapons', 2.6, (s, t) => { const on = t >= 0.2 && t < 1.7; spin = on ? Math.min(spin + FR / 0.3, 1) : Math.max(spin - FR / 0.5, 0);
                s.update(0.7, 300, on, 0, false, FR, -1, spin); })).buf),
              lock: enc((await run('cockpit', 5, (s, t) => { let lp = 0, sig = -1;
                if (t < 1) sig = 0; else if (t < 4) { lp = Math.min((t - 1) / 1.5, 1); sig = 0.35 + 0.45 * lp; }
                s.update(0.7, 300, false, lp, false, FR, sig, 0); })).buf),
              rack: enc((await run(null, 1.5, (s, t) => { idle(s); if (Math.abs(t - 0.5) < FR / 2) s.rackEmpty(); })).buf),
              flares: enc((await run(null, 3, (s, t) => { idle(s); for (const at of [0.5, 1.1, 1.7]) if (Math.abs(t - at) < FR / 2) s.flares(); })).buf),
              warning: enc((await run(null, 5, (s, t) => s.update(0.7, 300, false, 0, false, FR, -1, 0, t < 0.5 ? 0 : Math.min((t - 0.5) / 4, 1)))).buf) };
    // The head-on pass of the enemy-engine checks, heard over the player's engine.
    const e = enemy([-30, 10, -2200], [0, 0, 1], [0, 0, 250]);
    r.wav.flyby = enc((await run(null, 7, (s, t, cam) => { idle(s); cam.position.z = -300 * t; e.mesh.position.z = -2200 + 250 * t; s.enemyEngines([e], FR); })).buf);
    // Rounds arriving 100 a second for 0.8 s, each set started so that it is heard on its cue.
    const V3 = (...a) => new THREE.Vector3(...a), T = [{}, {}, {}, {}], set = (s, t, cue, d, fn) => { const at = t - (cue - d / C); if (at >= 0 && at < 0.8) for (let k = 0; k < 1.6; k++) fn(V3(0, 0, -d)); };
    let shots = 0;
    r.wav.strikes = enc((await run(null, 12, (s, t) => { idle(s);
      set(s, t, 1, 100, q => s.roundHit('metal', q, null, T[0])); set(s, t, 3, 800, q => s.roundHit('metal', q, null, T[1]));
      set(s, t, 5, 300, q => s.roundHit('dirt', q)); set(s, t, 7, 300, q => s.roundHit('water', q));
      if (t > 9 - 300 / C + shots * 0.15 && shots < 5) { shots++; s.enemyGun(T[3], V3(0, 0, -300), null); }
      for (const at of [10.5, 10.8, 11.1]) if (Math.abs(t - at) < FR / 2) s.airframeHit(); })).buf);
  }
  return r;
}, RENDER);
await game.close();
clearInterval(watch);

// ---- report ----
const E = m.levels['engine 70%'].dBA, rel = name => +(m.levels[name].dBA - E).toFixed(1);
console.log('level (dBA)   vs engine 70%   band share % (<250 / 250-1k / 1-4k / >4k)   sound');
for (const [name, v] of Object.entries(m.levels))
  console.log(`${String(v.dBA).padStart(6)}       ${(rel(name) >= 0 ? '+' : '') + rel(name)}`.padEnd(30) + `${v.bands.join(' / ')}`.padEnd(42) + name);

const results = [];
const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${detail !== undefined ? '  ' + JSON.stringify(detail) : ''}`); };
const within = (x, lo, hi) => x >= lo && x <= hi;
console.log('\nmix (dB relative to the engine at 70%)');
check('seek tone sits near the engine (-8..+4)', within(rel('seek tone'), -8, 4), rel('seek tone'));
check('growl rises with lock quality', rel('growl, strong') > rel('growl, weak'), [rel('growl, weak'), rel('growl, strong')]);
check('growl is above the engine', rel('growl, weak') > 0, rel('growl, weak'));
check('lock tone 6..16 dB above the engine', within(rel('lock tone'), 6, 16), rel('lock tone'));
check('gun burst 7..17 dB above the engine', within(rel('gun burst'), 7, 17), rel('gun burst'));
check('missile launch 6..16 dB above the engine', within(rel('missile launch'), 6, 16), rel('missile launch'));
check('a missile pulling away fades by more than 12 dB', rel('missile launch') - rel('missile at 3-5 s') > 12, [rel('missile launch'), rel('missile at 3-5 s')]);
check('rack-empty cue 4..14 dB above the engine', within(rel('rack empty'), 4, 14), rel('rack empty'));
check('rack-empty cue pressed twice in 0.1 s plays once', Math.abs(m.rackEmptyTwice) < 0.2, m.rackEmptyTwice);
check('flares 4..14 dB above the engine', within(rel('flares'), 4, 14), rel('flares'));
check('missile warning 4..14 dB above the engine', within(rel('missile warning, far'), 4, 14), rel('missile warning, far'));
check('the round warning sounds (so the next check compares two sounds)', m.levels['round warning'].dBA > -60, m.levels['round warning'].dBA);
check('missile warning above the round warning (it is the bigger threat)', rel('missile warning, far') > rel('round warning'), [rel('round warning'), rel('missile warning, far')]);
check('missile warning beeps about 5/s far out and 12/s close in', within(m['beeps/s missile warning, far'], 4, 6.5) && within(m['beeps/s missile warning, close'], 10, 13),
      [m['beeps/s missile warning, far'], m['beeps/s missile warning, close']]);
check('no missile warning without a missile', m.quietWithoutMissile < -100, m.quietWithoutMissile);
check('the engine gets louder with throttle', m.levels['engine 30%'].dBA < E && E < m.levels['engine 100%'].dBA);
check('own crash is the loudest event', rel('own crash, 80 m') > Math.max(rel('explosion, 300 m'), rel('gun burst'), rel('lock tone')), rel('own crash, 80 m'));
console.log('\npositional');
check('a source to the left is louder on the left (>3 dB)', m.leftRight.left > 3, m.leftRight.left);
check('a source to the right is louder on the right (>3 dB)', m.leftRight.right < -3, m.leftRight.right);
check('placement follows the camera\'s orientation', m.leftRight.yawedLeftSourceBehindLeft > 3 && Math.abs(m.leftRight.yawedLeftSourceAhead) < 1.5, m.leftRight);
for (const [d, a] of Object.entries(m.arrival)) check(`a blast ${d} m away arrives after d/343 (within 30 ms)`, Math.abs(a.onset - a.expected) < 0.03, a);
// The terrain echo falls off at 3 dB a doubling against the direct sound's 6, so a distant
// blast is mostly echo; the direct sound alone is about 22 dB down at 2 km.
check('a blast at 2 km is >10 dB below one at 100 m', m.arrival[100].dBA - m.arrival[2000].dBA > 10, [m.arrival[100].dBA, m.arrival[2000].dBA]);
for (const [k, [got, want]] of Object.entries(m.doppler)) check(`Doppler ${k} matches the formula (within 2 cents)`, Math.abs(got - want) < 2, [got, +want.toFixed(1)]);
console.log('\nenemy engines');
const ev = m.enemyVoices;
check('an enemy 100 m off, seen from its tail quarter, is about as loud as the engine (-6..+6)', within(rel('enemy, 100 m off its tail quarter'), -6, 6), rel('enemy, 100 m off its tail quarter'));
// It opens fire inside 500 m. A third-octave band within 5 dB of the masker's is a rough
// threshold for a tone in noise; HRTF placement against the dry engine only helps.
check('a head-on enemy is heard over the engine and wind from 1 km, twice the range it fires at (a third-octave band within 5 dB of theirs)',
      m.enemyAudible[1000].bestBandVsEngine > -5, m.enemyAudible);
check('a head-on pass sweeps the stereo field: centred while ahead, over 3 dB left as it passes on the left',
      Math.abs(m.enemyPass.lrAhead) < 1.5 && m.enemyPass.lrAtPass > 3, m.enemyPass);
check('and its whine drops by over an octave and a half as it passes (Doppler, an octave either way at most)',
      m.enemyPass.whineBeforeHz / m.enemyPass.whineAfterHz > 2.8, [m.enemyPass.whineBeforeHz, m.enemyPass.whineAfterHz]);
check('of eight enemies in earshot only the three loudest have a voice', ev.eight === '11100000' && ev.live === 3, ev);
check('their voices are released when they die', ev.afterAllDied === 0, ev.afterAllDied);
check('no voice past 3 km, and one flying away keeps its voice to 3.3 km', ev.at3200 === 0 && ev.leaving.had === 1 && within(ev.leaving.lostAt, 3300, 3310), [ev.at3200, ev.leaving]);
check('an enemy about as loud as a voiced one takes no voice (no trading one back and forth)', ev.wavering.voicesMade === 0 && !ev.wavering.fourthVoiced, ev.wavering);
check('one clearly louder takes the quietest one\'s voice', ev.clearlyLouder.voicesMade === 1 && ev.clearlyLouder.fourthVoiced && ev.clearlyLouder.voiced === 3, ev.clearlyLouder);
check('a killed enemy\'s engine is heard until the sound of its end arrives (3 s at 1 km), then stops',
      m.enemyKilled.heardUntilBlast > -80 && m.enemyKilled.afterBlast < -100 && m.enemyKilled.voiceRemovedAt > 3.5, m.enemyKilled);
check('and keeps the Doppler shift it had in flight until then', m.enemyKilled.whineCents.alive > 1000 && m.enemyKilled.whineCents.dead === m.enemyKilled.whineCents.alive, m.enemyKilled.whineCents);
check('a blast 100 m off ducks the world bus\'s engines by over 4 dB, one 2 km off barely', m.worldDuck.at100 < 0.63 && m.worldDuck.at2000 > 0.9, m.worldDuck);
check('eight enemies cost less to render than the player\'s engine', m.enemyCost.eightEnemiesMs < m.enemyCost.engineMs, m.enemyCost);
console.log('\nstrikes and enemy gunfire');
const H = m.strikes, NEAR = 'hits on an enemy, 100 m', FAR = 'hits on an enemy, 800 m', DIRT = 'rounds in the ground, 300 m', SEA = 'rounds in the sea, 300 m', GUN = 'enemy gun, 500 m';
check('hits on an enemy at 100 m 4..16 dB above the engine', within(rel(NEAR), 4, 16), rel(NEAR));
check('hits at 800 m are over 10 dB quieter and duller than at 100 m, arrive 2 s later, and are still heard over the engine',
      rel(NEAR) - rel(FAR) > 10 && H[FAR].centroidHz < 0.9 * H[NEAR].centroidHz && Math.abs(H[FAR].onset - H[NEAR].onset - 700 / 343) < 0.05 && H[FAR].overEngine > 0,
      { dB: [rel(NEAR), rel(FAR)], centroidHz: [H[NEAR].centroidHz, H[FAR].centroidHz], overEngine: H[FAR].overEngine });
const top = name => m.levels[name].bands[2] + m.levels[name].bands[3];
check('and lose what they had above 4 kHz first', m.levels[FAR].bands[3] < 0.5 * m.levels[NEAR].bands[3], [m.levels[NEAR].bands, m.levels[FAR].bands]);
check('hits on an enemy stay under the player\'s own gun', rel(NEAR) < rel('gun burst'), [rel(NEAR), rel('gun burst')]);
check('metal is mostly above 1 kHz, earth mostly below it, and water between the two', top(NEAR) > 60 && top(DIRT) < 40 && within(top(SEA), top(DIRT) + 10, 90), [top(NEAR), top(SEA), top(DIRT)].map(v => +v.toFixed(1)));
check('rounds in the ground and in the sea 0..12 dB above the engine', within(rel(DIRT), 0, 12) && within(rel(SEA), 0, 12), [rel(DIRT), rel(SEA)]);
const apart = (a, b) => Math.max(...m.levels[a].bands.map((v, i) => Math.abs(v - m.levels[b].bands[i])));
check('metal, dirt and water are different sounds (over 20 points of the energy in different bands)',
      Math.min(apart(NEAR, DIRT), apart(NEAR, SEA), apart(DIRT, SEA)) > 20, [apart(NEAR, DIRT), apart(NEAR, SEA), apart(DIRT, SEA)].map(v => +v.toFixed(1)));
check('an enemy\'s guns are heard over the engine from 500 m, where it opens fire', H[GUN].overEngine > 3 && within(rel(GUN), -4, 8), [H[GUN].overEngine, rel(GUN)]);
check('and do not fuse into a tone at their firing rate', H[GUN].waveformPeriodicity < 0.3, H[GUN].waveformPeriodicity);
check('a round striking the player 0..12 dB above the engine', within(rel('own airframe hit'), 0, 12), rel('own airframe hit'));
check('100 rounds a second on one enemy play 8..15 strikes a second through one voice; on two, twice that through two; none is left after',
      within(H.voices.one.soundsPerSecond, 8, 15) && H.voices.one.voices === 1 && within(H.voices.two.soundsPerSecond, 16, 30) && H.voices.two.voices === 2 && H.voices.one.left + H.voices.two.left === 0, H.voices);
check('a strike 3 km off takes no voice', H.voices.outOfEarshot.soundsPerSecond === 0, H.voices.outOfEarshot);
check('a sound made 500 m ahead of a listener flying at it at 300 m/s arrives after 500/(343+300) s; flying away, 500/343 (within 30 ms)',
      Object.values(H.moving).every(([got, want]) => Math.abs(got - want) < 0.03), H.moving);
check('strikes sharing a voice are each heard from where they landed (left, then right)', H.sharedVoice.first > 3 && H.sharedVoice.second < -3, H.sharedVoice);
check('two enemies under fire and two firing cost under a tenth of real time to render, stepping included', H.costMsPer20s < 2000, H.costMsPer20s);
console.log('\nlimiter and volume');
// The limiter's 3 ms attack lets about 1.7 dB through on a transient; what matters is no clipping.
check('20 stacked point-blank blasts do not clip (peak under -0.5 dBFS)', m.twentyStackedPeak < -0.5, m.twentyStackedPeak);
check('the limiter is transparent below threshold (within 0.5 dB)', Math.abs(m.limiterTransparency) < 0.5, m.limiterTransparency);
check('half volume is about -12 dB (applied squared)', within(m.halfVolume, -13.5, -10.5), m.halfVolume);
check('mute is silent', m.mutedPeak < -100, m.mutedPeak);
console.log('\nthe cockpit view');
const cab = m.cabin;
check('inside, the engine is 6..12 dB quieter and has lost most of what it had above 1 kHz', within(cab.engine.drop, 6, 12) && cab.engine.above1k[1] < cab.engine.above1k[0] * 0.4, cab.engine);
check('the cannon and a blast are muffled too, less than the engine, and the cannon stays over it', within(cab.cannon.drop, 2, cab.engine.drop) && within(cab.blast.drop, 1.5, cab.engine.drop) && cab.cannon.above1k[1] < cab.cannon.above1k[0] * 0.8 && cab.cannon.inside > cab.engine.inside + 4, { cannon: cab.cannon, blast: cab.blast });
check('the headset is as loud as outside (within 0.5 dB)', Math.abs(cab.headset.drop) < 0.5, cab.headset);
check('leaving the cockpit puts the sound back', Math.abs(cab.back) < 0.3, cab.back);
check('the cabin\'s own hush is 2..12 dB under the engine heard there', within(-cab.hush, 2, 12), cab.hush);
check('most of the change is made 0.2 s after V, with no click in it', cab.at200ms > 0.7 && cab.click < 1.3, [cab.at200ms, cab.click]);
check('the camera\'s jump into the cockpit is not heard as motion (the listener never passes its 300 m/s)', cab.listenerSpeed < 310, cab.listenerSpeed);
console.log('\nregressions');
check('gun: under 15% of its energy below 250 Hz (was 80% when it sounded like a fart)', m.levels['gun burst'].bands[0] < 15, m.levels['gun burst'].bands);
check('gun: waveform not periodic at the round spacing (was 0.78)', Math.abs(m.gunWaveformPeriodicity) < 0.3, m.gunWaveformPeriodicity);
check('gun: envelope repeats every 10 ms, i.e. 100 rounds/s', m.gunEnvelope.at10 > 0.3 && m.gunEnvelope.at5 < 0 && m.gunEnvelope.at15 < 0, m.gunEnvelope);
check('seeker: growl is not a pure tone (flatness was 0)', m['flatness growl, strong'] > 0.005, m['flatness growl, strong']);
check('filter helper: high-pass passes highs and cuts lows', m.biquad.hp500at5k > -1 && m.biquad.hp500at100 < -20, m.biquad);
check('filter helper: low-pass and band-pass shapes', m.biquad.lp500at100 > -1 && m.biquad.lp500at5k < -30 && m.biquad.bp2kAt2k > -3.5);
check('a missile hit before its sound arrives still plays its ignition', m.earlyHitMissile.ignition > -60 && m.earlyHitMissile.voiceRemovedAt > 700 / 343, m.earlyHitMissile);

if (RENDER) {
  const out = await outDir();
  const wav = b64 => { const pcm = Buffer.from(b64, 'base64'), h = Buffer.alloc(44);
    h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22);
    h.writeUInt32LE(48000, 24); h.writeUInt32LE(48000 * 4, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
    return Buffer.concat([h, pcm]); };
  for (const k of ['gun', 'lock', 'rack', 'flares', 'warning', 'flyby', 'strikes']) await writeFile(join(out, `${k}.wav`), wav(m.wav[k]));
  console.log(`\nwrote gun.wav, lock.wav, rack.wav, flares.wav, warning.wav, flyby.wav and strikes.wav to ${out} (each normalised to the same peak)`);
}
const failed = results.filter(ok => !ok).length, errors = [...game.errors.entries()];
for (const [k, n] of errors) console.error(`  ${k} x${n}`);
if (failed || errors.length) { console.error(`\nFAIL: ${failed} of ${results.length} checks failed, ${errors.length} page errors`); process.exit(1); }
console.log(`\nall ${results.length} checks passed`);
