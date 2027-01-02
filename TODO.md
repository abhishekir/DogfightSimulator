# TODO

Open work on Sky Strike, written for whoever picks this up — human or agent.
Read "Orientation" first; a couple of the conventions are easy to break by
accident.

The tasks are sorted by priority, highest first. Each says what is there now,
what is missing, and what done looks like. A task's number is only its rank and
changes whenever a task is added or finished, so tasks refer to each other by
title. How finished systems work is under "Reference" at the end, so a task can
point there instead of repeating it.

| Priority | Meaning |
|---|---|
| **P1** | Something the player sees or hears is broken or degrading now. |
| **P2** | A gap in gameplay or readability, cheap relative to what it buys. |
| **P3** | A large feature. Worth doing; plan it first. |
| **P4** | Investigation, polish, or a decision to make. |

---

## Orientation

- **The whole game is `index.html`.** No build step, no package manager, no test
  suite. Open the file in a browser and it runs. Keep it that way: the
  single-file property is the reason this thing is easy to share and easy to
  bisect. If you need an asset, generate it procedurally at load (see
  `createPanelMaps`, `createVolume`, `treeTex`, `tileableFBM`) rather than adding
  binaries.
- **Three.js r163**, loaded from jsDelivr through an import map. WebGL2 only,
  so shaders are GLSL ES 3.00.
- **Line endings are LF**, declared in `.gitattributes`. Do not convert them by
  hand. If `git diff --stat` ever reports an insertion count equal to the
  file's line count, something has rewritten the file in the other convention
  and the diff is no longer reviewable.
- **Post chain** (`EffectComposer`): `ScenePass`, then the volumetric cloud
  pass, then `EffectsPass`, then `GlassPass` (only in the cockpit), then bloom, output,
  FXAA, and a grade pass that does
  lens falloff, lateral chromatic aberration, an S-curve and grain. The cloud
  pass is inserted at index 1 so sunlit cloud edges bloom with everything else.
  `ScenePass` draws the opaque world into `sceneRT`, a buffer of its own with
  4 samples (`GRAPHICS`), and the cloud pass reads its colour and depth from
  there; the composer's own two buffers are not multisampled. FXAA stays for
  what the cloud composite and the tone curve put back. Without the cloud pass
  (`USE_VOLUMETRIC_CLOUDS = false`) a `TexturePass` carries `sceneRT` into the
  composer instead.
  `EffectsPass` draws the effects layer (everything transparent that writes no
  depth) over the cloud composite, because the march cannot see what is not in
  the depth buffer.
- **Atmosphere is shared by every material.** `ShaderChunk` fog hooks are
  overridden globally and `THREE.Material.prototype.onBeforeCompile` injects the
  shared uniforms, so terrain, water, aircraft and clouds all use one aerial
  perspective model. Do not add a second one. The sky is where it comes from: one
  small table of the sky's colour by height and by angle from the sun (`skyLut`)
  is read by the dome, by `hazeColor` and so by everything that fades into
  haze, and the dome fades into that same haze at the horizon (`SKY_HAZE_BAND`).
- **An aircraft the player can fly is one row of `AIRCRAFT`** (`plane` is the one
  in use): how it is built, where its nozzles, wingtips, missile rail and
  cockpit are, its camera, its rates, speed and stores. Do not write any of
  those as a number elsewhere. "Reference: the aircraft" has the rest.
- **The hour is one row of `TIMES`**, applied by `setTime`. Sun, sky, haze,
  lamps, environment map, cloud shadows and the land's own shadows follow from
  it. Do not write a light's colour anywhere else: multiply by `uSunLight` or
  `uSkyLight`. "Reference: the world and the hour" has the rest.
- **The shape of the land is written twice**, as `terrainRaw` (what the jet hits)
  and `landGLSL` (what is drawn). Change both; `world.mjs` compares them.
- **One coverage field drives three things.** `cloudCoverAt` (in
  `CLOUD_SHADOW_GLSL`) is read by the volumetric march, by the ground and sea
  shadow term, and by the analytic cloud reflection in the water. Changing it
  changes all three together, which is deliberate: it is what keeps a cloud, its
  shadow and its reflection describing the same cloud.
- `USE_VOLUMETRIC_CLOUDS = false` swaps the raymarched layer back to the old
  billboard field. It exists for machines where the march is too expensive.
- **Smooth with `smoothT(k, dt)`, never `lerp(a, b, k * dt)`.** The latter is
  frame-rate dependent and diverges outright once `k * dt` exceeds 2, which one
  long frame is enough to trigger. Every instance in the code now uses `smoothT`.

Line numbers drift; search by symbol name.

### The game loop

Where the gameplay lives, for anyone changing how the game plays:

- **Two games.** `mission` is null in the endless waves and holds the mission being flown
  otherwise; `updateEnemies` runs one or the other (`runMission`). See "Reference:
  missions, enemy types and difficulty".
- **Waves** (`updateEnemies`, `getWaveConfig`). Wave *w* has `min(2 + w, 10)`
  enemies, at most 8 alive at once, spawned 0.8–1.2 s apart and 1,500–2,300 m
  out. Each wave adds 8 m/s of enemy speed and 5 HP to the base 40, and raises
  the floor of their aggression and skill by 0.1, up to 0.8. From wave 2 every
  third enemy is an interceptor, and every fifth wave brings an ace
  (`waveKind`). A 3 s intermission
  comes before each wave; clearing one restores 25 hull and refills the missile
  rack.
- **Enemy behaviour** (`updateEnemies`). A state machine built to avoid turn
  fights. *inbound* sets up ahead of the player. *attack* flies a committed pass
  at a fixed aim point, shooting inside 600 m (`ENEMY_GUN_RANGE`) when nearly
  facing the player.
  After the merge, *extend* runs straight, at least 140 m/s faster than the
  player (650 m/s at most), for 3–4 s and until it is 700 m away. *reposition*
  sets up the next pass in the player's forward view.
  A hit, a player round passing within 60 m or a missile within 250 m triggers
  *evade* (a roll, a split-S or a climb), with a 2.5 s cooldown.
  Each state only chooses a point to fly at, how keenly to turn for it and a
  speed (`speedCmd`); `flyEnemy` flies there. It rolls until its lift points
  where the turn needs it, then pulls with that lift, so turns start with a
  roll; the nose turns at most 45–57°/s and the roll at most 161–228°/s (both
  rising with skill, which starts at 0.2 on wave 1; under the player's 60°/s
  pitch and 270°/s), and the speed flown (`currentSpeed`) follows the command
  at up to 15 m/s² faster and 18 m/s² slower. It is integrated in substeps of
  at most 1/120 s, so it flies the same at 30 fps as at 60. For the ground 4 s
  ahead it blends a 35° climb into the direction it wants, starting at 220 m
  clear and completely by 60 m, continuously, so the aim never jumps (an
  earlier version switched to a climb below 150 m and chattered). Enemies
  spawn pointing at the player. The extend state's speed is therefore a
  command it seldom reaches in 3–4 s.
- **Where the fight is** (`enemyAltitudeBias`, `FIGHT_AGL`). Every height the
  AI picks is relative to the player, and climbing costs neither side any
  speed, so the two can lead each other upward. With enemies that turn within
  limits they did: the person-like pilot's fight drifted to 10–60 km. Above
  2,500 m over the ground the enemies now set up below the player instead, up
  to 800 m below, and extend level or downward. That was not enough: one that
  attacked from below went on upward after the pass at 400 m/s, the player
  followed, and a fight reached 32 km. `levelOff` now caps how steeply the way
  out of a pass or an evasion may climb: freely at `FIGHT_AGL`, level 1.5 km
  above it, downward beyond. When the gun's reach came down to 1,000 m, fights
  began to climb again: past it there is no lead marker, so a pilot chases the
  aircraft itself, and with one enemy left and no missiles a fight could last
  minutes and go up all the while (one run reached 11 km). An enemy leaving a
  pass had its nose up and brought it down so slowly (`turnRate` .35) that it climbed most
  of the way out. It now brings it down faster, only when the fight is above
  `FIGHT_AGL`: 48 fights of five minutes against one that could not be killed
  stayed under 5.2 km, where 3 of 36 had passed 8 km. `soak.mjs`
  reports the player's altitude, so drift shows in the figures.
- **Flares** (`dropFlares`, `updateFlares`). A salvo is two decoys that shed
  the aircraft's speed, fall and burn out in about 2.6 s. Every missile
  tracking the aircraft that dropped it, within 2 km and with a flare inside
  1 rad of its heading, is pulled onto a flare with a chance per salvo:
  `FLARE_DECOY_ENEMY` (0.35) for an enemy's against the player's missile,
  `FLARE_DECOY_PLAYER` (0.7) for the player's against an enemy's. A missile
  whose flare burns out flies on unguided, and is still hit-tested against
  every aircraft, so it can still hit the one it was pulled off: in
  `flares.mjs`'s tail chase about 40% of decoyed player missiles did, flying on
  along the enemy's straight track, so the 0.35 knob does less than it reads
  (a review measured it). A salvo the pool cannot supply is not spent. An enemy
  carries 3 salvos and drops
  one every 0.7 s once a player missile is tracking it inside 1,200 m, after a
  reaction time of 0.25–0.85 s that shortens with skill. The player has 8 on C,
  one every 0.6 s while it is held, reloaded when a wave is cleared; the
  flight-data panel shows them (`FLR`).
- **Missile warning** (`updateThreatDetection`, `missileThreat`). An enemy
  missile tracking the player inside 3 km puts MISSILE and its range below the
  centre, with "C — FLARES" and an arrow toward it on screen (`hudBearing`: the
  chase camera does not roll, so a bearing in the jet's own frame is wrong in a
  bank), and a square-wave beep in
  the headset, 5 a second at 3 km rising to 12 close in. It stops when the
  missile is decoyed. (Before it, nothing warned of a missile: INCOMING is
  enemy rounds within 120 m.) `.github/tools/flares.mjs` measures what flares
  do, both ways.
- **Damage.** The player has 100 HP. An enemy round costs 5, an enemy missile
  30 (both scaled by the difficulty), and touching the terrain is fatal in under half a second. A player round
  does 2.5 (`GUN_DAMAGE`), so a wave-1 enemy takes 16 hits; a missile does 50,
  which kills outright through wave 3. An aircraft trails smoke in proportion to
  the damage it has taken, readable from about 1 km ("Reference: enemy damage"), and
  is scarred and loses parts where it was hit ("Reference: battle damage").
- **Scoring and resupply** (`killEnemy`). A gun kill scores 100 and a missile
  kill 200, times the type's and the difficulty's `worth`. Every kill adds 2 missiles, up to the
  aircraft's own rack (12 for the F-22).
- **Flight and weapons** (`updatePlayer`). Roll, pitch and yaw are rates driven
  by `ctl`, which the keys, the mouse and the gamepad all fill ("Reference:
  controls and views"), and `.github/tools/handling.mjs` measures them in the
  game loop. Each approaches its rate exponentially, integrated exactly over
  each step (`axisStep`), so they are the same at any frame rate. The rates and
  the top speed are the aircraft's (`AIRCRAFT`); for the F-22, roll 210°/s at
  `ROLL_RESPONSE` (15/s), 90° from wings level in 0.5 s; pitch 60°/s and yaw
  33°/s at `STICK_RESPONSE` (5/s), the rates and lag the old per-frame update
  had at 60 fps. ↓ pulls the
  nose up and ↑ pushes it down, as in a flight sim, and the start and pause
  screens say so. Throttle sets the target
  speed directly, from 40 m/s to the aircraft's top speed (450 for the F-22). A missile locks after F is held for 1.5 s with a
  target within about 32° of the nose and 2,000 m (`LOCK_CONE`, `lockRange`;
  2,500 m for a bomber, 3,000 m for a ship, as far as the radar reaches: inside
  1,500 m a run on a ship had time for one missile),
  and leaves only on a lock: with nothing in the seeker no lock builds, and a
  lock lost before it completes starts again. (Holding F with nothing locked
  used to fire unguided every half second; a quarter of the person-like pilot's
  missiles went that way, 123 of 481 on `main`.) The flight-data panel, bottom left, shows the rack
  (`MSL`, a pip for each missile and the count) and at its foot the seeker's
  state (`SKR`, from `seekerState`): searching, out of range, locking,
  locked, or a prompt to hold F. An empty rack reads NO MISSILES, blinking, and
  sounds `snd.rackEmpty()`, when the last missile leaves and whenever F is
  pressed with none left. The two corner panels scale with the window (1.375x at
  720p, 1.65x at 1080p, 2.2x at 1440p, less in a window too narrow or short for
  that, so they never reach the radar); at their old size the text was 9-12 px,
  too small in the playtest, so nothing in them is under 12 units (16.5 px at
  720p).
- **Weapon ranges.** The gun reaches 1,000 m (`GUN_RANGE`) and a missile locks
  inside 2,000 m (`LOCK_RANGE`), twice that, and further off at something large
  (`lockRange`, a column of `ENEMY_TYPES`). The gun's is enforced in four
  places that all read the one constant: a round lives `GUN_RANGE /
  GUN_MUZZLE_SPEED` (1.54 s), so it burns out about 1,000 m ahead of a jet
  holding its speed; the lead marker, the cue, the round assist and the aim pull
  work only on a target inside it; a round does no harm to a target that was
  outside it when the round was fired; and the direction indicators turn red there.
  The third is because a target that is not running away meets a round from much
  further off, 1,500 m (at 70% throttle) to 1,700 m if it stands still and more if
  it is closing: the sight called it out of range and the rounds hit all the same
  (found in review). `inGunRange` is the one rule, by the distance the HUD reads
  out, and each round carries which enemies were inside it when it left. There are two
  other ways to make the sight and the rounds agree. Lighting the sight for
  whatever a round can reach would bring it on at about 1,800 m in a head-on pass,
  close to where a missile locks. Rounds that fly 1,000 m through the air were
  tried: the reach in a level chase fell to 680 m, and to 605 m at full throttle.
  Inside the range, an enemy running faster than the jet can still outrun the rounds
  (from about 800 m at the 140 m/s an *extend* has over the player); its marker
  is dim. A player's missile flies for 8 s (`MISSILE_LIFE`), which from lock
  range catches an enemy running at that speed 60 times in 60; at 7 s it was 10
  in 40. The HUD boxes the nearest enemy inside lock range. Enemy rounds and
  missiles have their own lives (`ENEMY_ROUND_LIFE`, `ENEMY_MISSILE_LIFE`).
  Until this, everything the player saw cut in at 1,500 m, the sight and the
  seeker alike, and rounds flew for 2.5 s, 1,640 m in a level chase and up to
  2,760 m at a standing target: further than a missile could lock.
- **HUD** (`drawHUD`). A 2D canvas over the 3D view, redrawn every frame. One
  type stack (`HUD_FACE`, system monospaced faces, with the font strings built
  once in `HF` and `HFB`) and one palette: `HUD_TXT` for readings, `HUD_DIM` for
  what names them, and green, amber and red only for state. Each reading is
  shown once: heading on the tape at the top, speed, altitude and stores bottom
  left, the wave and the hull bottom right. The radar is a plan view, nose up,
  placed by heading alone, with an N where north is. (It was placed along the
  jet's own right and forward axes, so in a 90° bank a contact level with the
  jet and off to its side was drawn on the centre line.) The
  gunsight is computed, not drawn at a fixed place (`gunSight`): the gun cross is
  the gun line projected through the camera at the range the rounds will meet
  the target, the lead marker is where the locked or nearest target will be when
  they get there (time of flight solved against its velocity, `e.velocity`), and
  the ring round the cross is the 14 m hit radius at that range, or the round
  assist's cone where that is wider (below). The cue (cross,
  marker and box turning red) is not read off the screen: `gunSolution` works
  out in world space how close a round fired now will pass the target, and
  `gunOnTarget` lights the cue when rounds from both muzzles will pass inside
  the hit radius within their life, if the target holds its velocity. That is
  cautious by the 2.5 m muzzle offset: a shot with the cue unlit can still hit,
  and the marker being inside the ring on screen is not the rule. The chase
  camera sits above and behind the jet and lags
  it, so the guns never pointed at the middle of the screen: the old fixed
  reticle was 3–5° off the gun line, and a target held in it was missed beyond
  about 250 m. `GUN_MUZZLE_SPEED`, `GUN_ROUND_LIFE`, `GUN_HIT_RADIUS` and
  `GUN_ORIGIN` are the ballistics the sight and the cannon share. All of this is
  the same from the cockpit (V), where part of it is drawn on the HUD's glass:
  see "Reference: the cockpit view".
  Round assist: a round fired while the lead point is within `GUN_ASSIST` (1.5°)
  of the nose leaves aimed at the lead point. The cannon and the cue go by one
  rule, `gunAssisted(gunSolution(target))`, and the sight's ring is the larger
  of the hit radius and that cone. The controls are never touched.
  Aim pull: while the trigger is held and the lead point is within
  `GUN_PULL_CONE` (5°) of the nose, the nose is turned onto it, closing the
  angle at `GUN_PULL_GAIN` (6) per second and at most `GUN_PULL_MAX` (15°/s).
  It does nothing with the trigger up or the marker further off, and never
  turns the nose down while the ground within 3 s along the path is closer than
  `GUN_PULL_GROUND` (150 m): a review found it could fly the jet into the hills
  firing at a low target in a shallow dive. See "Aim assist for the gun" for
  what each does.
  Round the gun cross, a ring of arcs, one for each live enemy not already in
  the sight, points at where it is (`drawEnemyIndicators`): red under 1,000 m,
  yellow inside lock range, grey beyond, longer as it closes, hollow when it is
  behind the jet. "Enemy direction indicators around the gun sight" has the
  detail.

### Verifying a change

There is no test suite, and graphics work cannot be verified by reading the
diff. What worked during the rendering overhaul:

- Headless Chromium with SwiftShader (`--use-angle=swiftshader`), a generated
  copy of `index.html` with the spawn point and camera overridden, and a
  screenshot after a fixed settle time. Software rendering is slow (seconds per
  frame), and it does surface shader compile errors.
- A frame renders the same way every time, but two runs of the game do not
  reach the same frame, even with `Math.random` seeded, because three things
  follow the wall clock. three.js takes a random number for every UUID, inside
  a terrain build budgeted at 4 ms a frame (`stepTerrainBuild`), so the random
  stream shifts by however many chunks the clock allowed. The sound engine draws
  random numbers on the audio clock. The HUD's radar sweep and warning blinks
  follow `Date.now()`. For a before/after comparison, seed `Math.random`, build
  the terrain queue without the budget, never start the `AudioContext`, and
  hide the HUD. `.github/tools/scene.mjs` does all four in a scripted fight
  (level flight, then a kill with the particle pool under heavy-fight
  pressure), and two runs of it give byte-identical frames.
- For anything with a numeric knob — cloud coverage, density, wave amplitude —
  port the function to a small CPU script and measure the distribution before
  touching the shader. Several rounds were wasted guessing at values that a
  thirty-second measurement settled.
- Isolate one variable per render. Three "fixes" for an artefact turned out to
  address three real but unrelated bugs, because the isolation test that would
  have identified the actual cause was not run first.
- For simulation changes, `.github/tools/soak.mjs`: a bot flies the game at a
  fixed timestep (lead pursuit, guns and missiles, forced crashes, random
  pauses) with a watchdog after every step, and catches NaN, pool and voice
  leaks, audio out of step with the game, and exceptions on rare paths. Ten
  game-minutes take about a minute.
- For anything a player touches, `.github/tools/ui-test.mjs`, which plays
  through the real overlays and keys in real time.
- For anything that changes how the game plays, the person-like pilot in
  "Reference: the person-like pilot and the difficulty figures": eight tagged
  15-minute runs of `soak.mjs --pilot person` on the old copy (`--page`) and
  eight on the new, then `.github/tools/figures.mjs` on the two tags. That
  section says why eight.
- For how the enemies fly, `.github/tools/enemy-flight.mjs`: turn rate, roll
  rate, speed changes and terrain hops of every live enemy, every frame, at 60
  and at 30 fps.
- For smoke, contrails, impacts and explosions, `.github/tools/effects.mjs`:
  it renders one frame with and without the effect and counts the pixels that
  differ, so it measures what can be seen rather than what was spawned.
- For the sky, the light, the land, the sea or the clouds,
  `.github/tools/world.mjs`: the GPU's land against `terrainRaw`, the hill
  shadows against a ray through it, the sun, its glint and the brightness at
  every hour, the graphics setting. It writes a frame of each hour; look at them.
- For the player's aircraft, `.github/tools/airframe.mjs`: the F-22 against its
  published figures and its outline against the Air Force's drawing from three
  sides, every moving surface of every type and that it is seen to move from the
  chase camera, which way the skins face, and the rates, speed and stores each row
  promises. Every other tool takes `--aircraft f22|j36|f47` to fly another of them.
- For how damage shows on any aircraft or ship, `.github/tools/battle-damage.mjs`: that
  a scar is where the round struck, that what falls off is what is missing, and that a
  repair or a restart leaves no trace.
- For an enemy's model or its damage smoke, `.github/tools/damage.mjs`: how
  large a mark each damage stage makes on the screen at 1 km, and how much of
  the target its smoke hides in a tail chase.
- For contrails, `.github/tools/contrails.mjs`: from how far a trail is seen
  against how far the aircraft is, and that it hides no target in a tail chase.
- For the cockpit view, `.github/tools/cockpit.mjs`: that the canopy is clear
  and needs no sorting, and that the HUD's symbols stay on the world. Every other
  tool takes `--view cockpit` to do its checks from inside.
- For audio, `.github/tools/audio-check.mjs`: it renders the SoundEngine
  offline, each bus soloed, measured A-weighted, and checks the mix and the
  regressions listed in it. Ears and headphones differ; its numbers do not.
  `--render` writes WAVs to listen to as well.

See CLAUDE.md for how to run them.

---

## Tasks


### 1. Enemies fly twitchily — P1

The first playtest found enemy movement unnatural and twitchy.
`.github/tools/enemy-flight.mjs` measures it: the person-like pilot fights for
five game-minutes while every live enemy is sampled every frame.

**Done: they fly on a flight model with limits** (`flyEnemy`; "The game loop"
above says how). Before, each frame slerped the nose toward the target point by
`smoothT(turnRate, dt)` of the angle left, with no limit (evade's `turnRate`
reached 3.2, so a point behind swung the nose at hundreds of degrees a second);
multiplied in a bank of 0.6 rad × (direction to the point · right wing) once a
frame, with no `dt`; set the speed outright each frame; and lifted the enemy
off the ground with a clamp, and by 80 m/s below 80 m. Three runs at each frame
rate, as ranges over the runs, before (`main` before `flyEnemy`) and after:

| | fps | median | 95th percentile | 99th | peak |
|---|---|---|---|---|---|
| turn rate of the nose, °/s, before | 60 | 16 | 106–110 | 151–156 | 469–520 |
| after | 60 | 12–13 | 53–55 | 56 | 56 |
| before | 30 | 13–18 | 98–114 | 144–159 | 352–529 |
| after | 30 | 10–11 | 53–54 | 56–57 | 56–57 |
| roll rate, °/s, before | 60 | 16–17 | 161–169 | 542–635 | 2,094–2,293 |
| after | 60 | 17–23 | 190–194 | 211–217 | 223–227 |
| before | 30 | 14–16 | 143–161 | 461–566 | 1,162–1,195 |
| after | 30 | 17–23 | 189–197 | 211–218 | 224–226 |
| change of speed, g, before | 60 / 30 | 2.6–3.6 | 10–14 | 35–53 | a step of up to 452 m/s |
| after | 60 / 30 | 1.5 | 1.8 | 1.8 | 1.8 |

Moved by the ground rules: 1.7–4.5% of enemy-frames before, none after. The
figures now agree between 60 and 30 fps. `enemy-flight.mjs --check` passes at
both.

The roll's median rose a little, because a turn now starts with a roll where
before the wings followed the target point. The speed figures are at the
limits most of the time: the states' speed commands still move faster than an
aircraft can follow (extend asks for the player's speed plus 140 m/s), so the
enemies are nearly always accelerating or braking. Smoothing the commands
themselves would leave the speed changing less often.

In a low fight (`enemy-flight.mjs --low`) the terrain code runs on about a
quarter of enemy-frames. A review found that the first version of it, which
switched to a climb below 150 m, chattered, and that the roll then differed
between frame rates. Measured as rocks (a roll reversal within 0.5 s of the one
before) and snaps (a reversal between two frames), per enemy-minute, two runs
each:

| | rocks, 60 fps | rocks, 30 fps | snaps, 30 fps |
|---|---|---|---|
| switched climb, low fight | 14–18 | 27–37 | 16–26 |
| blended climb and 1/120 s substeps, low fight | 9–11 | 9–13 | 3 |
| either, at altitude (no terrain code) | 4–8 | 3–7 | under 1 |

Snaps at 60 fps are 0 throughout. `--check` holds rocks under 18 and snaps
under 5. One low run over 18 is not a finding: eleven five-minute ones of the same game gave
9–19, and eleven after the damage and the ranges came in 10–21 (means 12.9 ± 0.9 and
14.0 ± 1.1). Repeat it before believing it. (The rock counts first quoted for this, 13–37, were miscounted: the
tool compared the nose's turn rate where it meant the time since the last
reversal. A third review found it.)

**The game is much easier with all of it.** The first measurements (0.91 to
2.10 kills a minute for the flight model, back to 1.37 with flares, and the
runs isolating the turn and speed limits below) were taken with the fight
drifted to 10–60 km, where nothing can hit the ground; a review replicated them
there and found the drift ("Where the fight is", in "The game loop"). Re-taken
with the fight held down, the person-like pilot, 15-minute runs, mean of runs ±
standard error:

| | `main` | all of it | all, aim pull off | all, enemy flares off |
|---|---|---|---|---|
| runs | 16 | 16 | 16 | 8 |
| fight altitude, median of runs | 1.4–5.9 km | 2.9–5.2 km | 3.1–12.2 km | 3.0–8.3 km |
| kills per minute | 0.85 ± 0.08 | 1.48 ± 0.11 | 1.08 ± 0.07 | 1.96 ± 0.21 |
| gun kills per minute | 0.03 ± 0.01 | 0.14 ± 0.03 | 0.05 ± 0.01 | 0.15 ± 0.04 |
| missiles that killed | 22% | 29% | 28% | 35% |
| deaths (on the ground) | 31 (8) in 4 h | 5 (0) in 4 h | 1 in 4 h | 2 in 2 h |
| lives reaching wave 4 | 1 of 47 | 17 of 21 | 15 of 17 | 7 of 10 |
| *a review's campaign, 16 runs each:* | | | | |
| fight altitude, median of runs | 1.2–5.3 km | 3.1–5.7 km | 3.0–4.7 km | |
| kills per minute | 1.02 ± 0.10 | 1.22 ± 0.11 | 1.25 ± 0.06 | |
| gun kills per minute | 0.02 ± 0.01 | 0.13 ± 0.02 | 0.06 ± 0.02 | |
| deaths (on the ground) | 34 (8) | 2 (0) | 5 (1) | |
| lives reaching wave 4 | 2 of 50 | 14 of 18 | 16 of 21 | |

- **The game is much easier**: deaths fall from 31–34 to 2–5 in four hours,
  and most lives now reach wave 4 (31 of 39), where on `main` almost none
  did (3 of 97).
- **Kills rise by roughly 1.2–1.7×; the two campaigns disagree on the size.**
  Ours put it at 0.85 to 1.48, the review's at 1.02 to 1.22 (not resolved on
  its own); pooled it is about 1.4×. The same build differs between the two by
  1.3–1.8 standard errors each time, always the way that widens our effects,
  so the per-run standard error understates the noise: one sixteen-run
  campaign should not be quoted at "4.6" or "about three" standard errors.
- **The aim pull raises gun kills** (0.05 to 0.14 here, 0.06 to 0.13 in the
  review's; replicated in three campaigns). Its effect on all kills is not
  resolved (1.08 to 1.48 here, 1.25 against 1.22 in the review's).
- Enemy flares take back part of the kill rate (1.96 to 1.48, eight runs
  against sixteen, about two standard errors; not re-run by the review).
- What cut the deaths is not separated at this altitude. At 10–60 km, the
  speed limit did (16 deaths against 3, with speed made instant again, in a
  review's runs); the player's flares and the missile warning are new since.
- At altitude, the turn limit doubled missile kills: about two-thirds of the
  player's missiles had lost lock against an enemy in *evade*, which could snap
  its nose more than the missile's 69° lock limit off in a few frames, and a
  quarter did after. Warning enemies of a missile at 1,000 m instead of 250 m
  did not help. These were not re-taken low.

**Still open:**

- **Difficulty.** The first playtest of all of it found the game plays a lot
  better, and the person-like pilot found it much easier. It has since been
  made harder and given three levels ("Reference: missions, enemy types and
  difficulty" has the figures); whether that is right is for play to say. The
  knobs are `ENEMY_LEAD`, `ENEMY_GUN_RANGE`, the rounds' spread, each type's
  `msl` and `flares`, the wave ramp (`getWaveConfig`) and `DIFFICULTY`.
- **A playtest** that no longer finds the enemies twitchy.

**Done when:** the playtest agrees, on both.

### 2. Aim assist for the gun — P2

Even with a correct lead marker, holding the gun cross on it while the target
manoeuvres is hard with keyboard controls. The options, in order of how much
control they take from the player:

- **Round assist.** Rounds fired with the gun cross within a degree or two of
  the lead marker are aimed at it. The controls are untouched, so it never
  fights the player.
- **Hit tolerance.** The 14 m hit radius grows with range, so the same angular
  error counts at 1,000 m as at 300 m.
- **Steering assist.** The nose is pulled gently toward the lead marker while
  the trigger is held and the gun cross is close to it. It is the strongest
  option and the one most likely to feel like losing control.

**Done so far:**

- **Round assist**, at `GUN_ASSIST` = 1.5° (0 turns it off). Against a target
  flying a straight line, `track.mjs` has the person-like pilot landing 31–69%
  of its rounds with it, firing 19–39% of the time, where without it it fires
  4–9% of the time. Gun kills in play did not move measurably: 5 without
  against 13 with in sixteen runs a side, 10 against 8 in a reviewer's eight.
- **Aim pull** (`GUN_PULL_CONE` 5°, `GUN_PULL_GAIN` 6/s, `GUN_PULL_MAX`
  15°/s), after the first playtests found it hard to keep the cross on the
  marker. `gunsight.mjs` checks it: from 3° off, the lead point is inside the
  round assist's cone in 0.13 s at 60 and 30 fps and stays there, and with the
  trigger up or the marker outside the cone the nose does not move; and firing
  at a low target in a shallow dive over hills, on a path that clears the
  ground by 9.5 m without the pull, the jet still clears it with the pull (it
  struck the ground at 1.4 s before the terrain guard). In
  `track.mjs` (with flares and the enemy flight model in the game), the pilot's
  median error from the marker fell from 1.6–2.5° to 0.7–1.1° in four of five
  cases and its hits rose from 20–256 to 833–1,439 in 20 s; a target crossing
  at 200 m/s at 600 m leaves the cone and gains nothing. In play, sixteen
  15-minute runs a side with the fight at a sane altitude: gun kills
  0.05 ± 0.01 a minute without it and 0.14 ± 0.03 with (11 against 33 kills),
  and hits per round fired 5.0% against 8.2%. Two independent campaigns by a
  review agree on the gun kills: 0.06 ± 0.02 against 0.20 ± 0.04 with the
  fight at altitude, and 0.06 ± 0.02 against 0.13 ± 0.02 at a sane one. Its
  effect on all kills is not resolved: 1.08 ± 0.07 against 1.48 ± 0.11 here,
  1.25 ± 0.06 against 1.22 ± 0.11 in the review's.

Gun kills are still a small share: the person-like pilot fires only with the
cue lit and the marker in the ring, under 1,000 m, and most of its kills are
missiles. A person holding the trigger earlier gets more from the pull than
this pilot does. With hits concentrated, the cannon's hit sparks could empty
the particle pool; they are now left out while fewer than 200 particles are
free (`HIT_SPARK_FLOOR`).

What is left:

- **The strength, by play.** The values are a first choice. Make the pull's
  rate and cone, and the round assist's cone, a setting ("More settings"),
  from off to strong, and keep what a person can feel without the gun aiming
  itself.
- **Hit tolerance** growing with range, the third option above, is not done.

**Done when:** the strength has been chosen by playtest. (The measured part is
done: the aim pull made the person-like pilot's gun kills measurably more
frequent, sixteen runs a side, and a review's independent campaign agreed.)

### 3. Enemy direction indicators around the gun sight — P2

From the playtest after the enemy flight model, flares and aim pull. The radar
(bottom centre, 3 km) is the only place that shows where every enemy is, and
it means looking away from the sight. Put a pointer for each live enemy on a
ring round the gun cross, at the enemy's bearing, so the player can see where
they all are without leaving the sight.

- **Far:** small and grey, a direction only.
- **Closer:** larger, and grey to yellow to red as the enemy approaches. One
  way to pick the steps is by weapon: red inside the gun's reach (the sight's
  `inRange`, about 1,000 m), yellow inside missile lock range (`LOCK_RANGE`,
  1,500 m then), grey beyond, up to the radar's 3 km. Size can grow continuously
  with closeness. Fix these by play.
- **Bearing:** the direction from the jet to the enemy, projected into the
  screen about the gun cross (behind the jet it must still point the right
  way, not mirror). Whether an enemy already on screen (its target box shown)
  keeps a pointer is a design call; dropping it inside the box keeps the sight
  clear.
- **Room on the ring:** the missile warning's arrow sits 78 px from the screen
  centre and INCOMING's 55 px; give the indicators their own radius, outside
  the gun ring at its widest, and a shape that cannot be mistaken for either
  warning. With eight enemies, pointers in nearly the same direction should
  not hide each other (offset or merge them).
- `drawHUD` redraws every frame: no per-frame allocations, and nothing that
  needs `Date.now()` beyond what the HUD's other blinks already use.

**Done when:** a pointer is drawn for every live enemy at its bearing, sized and
coloured by range, checked by a headless render at a few set geometries
(ahead, beside, behind, near and far, one with eight enemies, and one with
both INCOMING and the missile warning up, at 800×600 and at 1366×625 as well as
1280×720), `ui-test.mjs`
still passes, and a playtest finds it useful rather than cluttered.

**Done so far** (`drawEnemyIndicators`, called from `drawHUD`):

- **An arc per live enemy** on a ring round the gun cross, 100 px out
  (`IND_RADIUS`), or 26 px outside the gun ring where that is wider (with a
  target at 60 m the gun ring is 124 px and the indicators' ring 150 px). Arcs,
  not triangles or chevrons, so they cannot be read as either warning's arrow.
- **Colour by weapon:** red under 1,000 m (`GUN_RANGE`), yellow under
  `LOCK_RANGE` (2,000 m), light grey beyond. When this was written the gun
  reached past lock range and red was only a label; the gun now stops where red
  does ("Weapon ranges" under "The game loop").
- **Size:** each arc grows from 12 to 40 px long and from 2.5 to 5 px thick as
  its enemy closes from 3 km; beyond 3 km it stays at the smallest and dims.
  Every arc has a dark band under it: without one, grey arcs vanished against
  cloud and against the jet's own fins in the first renders.
- **Bearing:** an enemy in front of the camera is pointed at where it is on
  screen, from the gun cross; one behind the camera by its direction in the
  camera's frame, which is the limit of the on-screen direction as the enemy
  passes the edge of the screen, so the arc neither jumps nor mirrors as it
  goes behind. The camera looks about 6° down past the jet, so an enemy behind
  the jet points somewhat lower than its bearing in the jet's own frame (one
  1,500 m astern and 300 m to the right points at about 4 o'clock, not 3), and
  one dead astern points straight down. An enemy behind the jet gets a hollow
  arc (two thin lines) instead of a solid one.
- **No arc for an enemy already in the sight:** on screen inside the ring, the
  one with the target box (the nearest, on screen) and the one under the lock
  diamond.
- **Crowding and keep-out (`placeIndicators`):** each arc, nearest first,
  takes the first radius on the screen and clear of every arc already placed
  and of the keep-out rectangles: the warnings' text boxes and their arrows,
  the wave banner for the 3 s it is up, the heading tape, the radar, and each
  kill notification's two lines for the 2.5 s they are up. It tries the ring,
  then three steps outward 7 px apart, then inward in 2 px steps to just
  outside the gun ring's ticks. The bearing never moves. The ring is `R`, or
  the ticks' edge when the gun ring has grown past it (a target within about
  30 m). Once an arc's first radius outside the ticks, which allows for the
  arc's own half-width, is past `R`, the radii outside the ticks can all be
  off the screen (with a target 25 m ahead the gun ring is 415–497
  px at the three sizes tested, more than half the screen's height), so it
  then also tries just inside the gun ring's line and every 7 px inward
  from there, down to 40 px. (It once stopped after three steps, about 21 px
  in, which left every arc pointing at the radar with a target that close on
  the radar, with 50–130 px below the cross clear; a review found it. Such
  arcs are now drawn between the cross and the radar, over the player's own
  jet.) (That guard once tested the ticks' edge
  alone, without the arc's width; a review found a frame at 640×360 where
  every outer radius clipped the top and the inner ones were never tried.) A
  rectangle is tested against the arc's
  whole band, round caps included: centre-line samples at most 1.5 px apart,
  each at least the half-width plus 1 px plus half the spacing from the
  rectangle, which proves the band clear by 1 px between samples too. The
  screen's edge is tested the same way. The banner and the kill notifications
  are measured with `measureText` in the fonts they are drawn in, once when
  their text changes, so whichever face `HUD_FACE` finds on a system does not
  leave them short. The banner's timer steps once a frame, before its
  rectangle is made, and whether its second line shows is decided once from
  it for the rectangle and the painting alike: stepped at the painting, the
  rectangle kept room for that line one frame after it went, and pushed an arc
  out for it (a review); the step also no longer paints the banner on a last
  frame at a negative alpha, which the canvas ignores. There are 32 rectangles: both warnings and an arrow, the
  banner, the tape, the radar's disc, the two corner panels (scaled as
  they are drawn), HULL CRITICAL, PULL UP and the
  volume toast while they are up (measured once each time their text
  changes), and two for each kill notification. Everything the HUD paints
  after the arcs is in one of them: a review found the combat panel's
  hull bar painted over an arc when the panels were not. Notifications past
  the last slot, which needs a screen over about 1,000 px tall, are folded into
  the last rectangle,
  which grows to cover them, so none is left out.
- **When there is no room:** an arc that finds no clear radius takes the first
  one on the screen and clear of the boxes, over another arc; failing that,
  the first on the screen and clear of other arcs, on a box; failing that, the
  first on the screen; failing all three, the ring. `_ind.over` records what it
  lands on, as bits (1 on an arc, 2 on a box, 4 past the screen's edge). An arc
  on another arc is merged into it: the arc it lands on shows a count (×2,
  ×3, …) beside it, so contacts sharing a radius are counted, not hidden. No
  room happens when the gun ring is wide enough and an arc points at a box: in
  the sweep below, 405 of 3,213 layouts, all on a box, at every window size
  and with INCOMING alone as well as with both warnings. 171 of them have a
  target at 100 m and 49 at 150 m; the other 185, with a target at 20 or 30 m,
  point down at INCOMING's box, the radar and, at 800×600 and 1366×625, the
  corner panels (249 with the panels at their old height, 160 before the panels
  were keep-outs, 270 before the inner radii went down to 40 px). Such an arc is drawn last in `drawHUD`
  (`drawIndicatorsOnTop`), on top of the boxes: under them it was hidden or
  faint. It crosses a few letters of a warning, which stay readable, except
  where several merge on one box: in the `labelbox` case at 800×600 four
  cover the last two letters of INCOMING, and in `countbox` (banked 60°, seven
  contacts at 135°, both warnings and the banner) six cover INCOMING's "ING"
  and part of MISSILE's range, the worst seen. The repository owner chose this
  over moving the arc beyond the box, which was prototyped: it helped at
  1280×720 but at 800×600 usually found no room on the screen past the box
  either. Two kill
  notifications up at once leave no room for most arcs above the sight. Six
  enemies on one bearing with both warnings up merge four into one arc at
  800×600 and three at the other sizes; eight on one bearing with the banner
  up as well merge seven, six and four.
- **The count's label** is tried in four places, each 3 px clear of its arc:
  outside it, inside it, and past either end along the ring (for an arc inside
  the gun ring, pulled in until the label is 4 px inside the ring's line: at
  the arc's own radius it grazed the line by about 1 px, and the count went
  onto the next arc instead, a review found). It takes the first
  that touches no arc, keep-out rectangle, the gun sight (its ring and its four
  ticks; once arcs may be inside the gun ring, only its ring's line), the
  screen's edge or a count already placed (the counts are placed nearest arc
  first); failing that, the first on the screen and clear of the sight and the
  other counts; failing that, the first on the screen; failing all, outside.
  `_ind.lbl` records what it touches, with the same bits plus 4 for the sight,
  8 for the edge and 16 for another count. (Two counts once came out on top of
  each other, which a review found with eight contacts on two bearings by
  turns.) Its extent is measured with `measureText` the first time each count
  is drawn: the ink and 1.5 px, half its 3 px outline. The outline has round
  joins: with the default miter join it spiked past that at sharp corners,
  6.3 px above the 4 of "×4" (measured in Chromium; found by making the
  tool's recorder bound miters, after the eighth review). The counts are drawn last of all, in `drawIndicatorsOnTop` after
  the arcs on top: drawn with the arcs, a count on a box (bit 2) was painted
  over by it while the arcs it counted were on top, and under MISSILE's box
  it could not be seen at all (a review; in its search of 8,640 layouts,
  1,015 of 3,492 counts were on a box).
- **No allocation:** no objects; everything is in preallocated arrays, the
  count labels' strings are made once, and the radius each test tries is
  passed through a `Float64Array`, not as an argument (as an argument it was
  boxed, 1.2–5.5 KB a call, once the screen test stopped the tests being
  inlined), and each arc's half-width is kept in an array, `_ind.hw`, not
  returned from a function (the double it returned was boxed whenever V8 did
  not inline the call: 12 B a frame for each count, on some page loads; see
  the allocation check below).

`.github/tools/indicators.mjs` checks all of it at 800×600, 1366×625 and
1280×720, against enemies placed at set offsets in the jet's frame (ahead,
beside, behind, near and far, eight with five in nearly one direction, six,
seven and eight on one bearing, two the review found merging, one low behind
with INCOMING up, the wave banner with enemies above, two and five kill
notifications, a target 12, 25, 32 and 45 m ahead, a pile low behind and one
dead ahead with the gun ring past the screen's edge, both warnings up, two
counts the review found on top of each other, HULL CRITICAL, PULL UP and the
volume toast up together, the banner on the frame its second line goes, and a
banked, pulled pose whose count takes its last fallback), plus twelve kill notifications on a 1280×1400
screen for the fold and, at 640×360, an arc that needs the inner radii
because of its own width, and
renders each case to `.github/tools/out/` to look at. Then it sweeps one enemy
behind the camera every 10° from 100° to 260° at 300, 900 and 2,000 m, with no
target ahead or one at 20, 30, 100, 150, 400 or 1,000 m, under each
combination of the warnings, at each size (1,071 layouts a size). It checks
each on-screen arc against the enemy's screen point as three.js projects it,
each behind-the-camera arc against the camera's frame from `worldToLocal`,
every off-screen bearing within 35° of its direction in the jet's frame, size
order, and that an enemy passing from in front of the camera to behind it
keeps its arc's direction. Everything else is checked against what was drawn,
recorded from the HUD's context: every round-capped stroke as it reaches the
canvas, the warning boxes' and the heading tape's `fillRect`s, the radar's
disc, the corner panels' `fillRect`s, the arrows' triangles, the text of the
banner, the notifications and the radar's range label measured as drawn, and
the count labels.

- Colour and hollowness come from the strokes, not the game's arrays.
- The game's keep-out rectangles must cover every box drawn on the screen, and
  each must hold something drawn and reach past it by no more than its own
  padding (`KEEP_PAD`, per kind: 0.5 px for a warning's box, 3.5 px round the
  radar's disc, which everything it draws is inside; a rectangle holding
  several kinds, as the radar's does at 640×360 where it takes in the
  warnings, may reach as far as the most generous of them on each side). Covering is not enough on its own: a review grew
  INCOMING's rectangle to the whole screen, and the run passed, because the
  no-room check takes the game's rectangles as given.
- No band may touch another, a box, an arrow, the banner, a notification, the
  tape, the radar, the gun ring's ticks or the screen's edge unless the game
  reports no room. A report of no room is checked both ways: no radius the game
  may use can be surely in a better tier than the one reported (clear of the
  screen's edge by 0.25 px and of its own rectangles by 2 px, and of other arcs
  by a margin), and where the arc was put it must be near what it says it is
  on. Two layouts a review built, which an earlier version of this check
  passed, must be caught.
- Draw order, from every paint operation the HUD makes, each recorded with
  the box in device space it can touch (through the transform in force):
  everything painted after the first arc, other than the indicators, must lie
  inside one of the game's keep-out rectangles, so a HUD element added after
  the arcs fails until it is one; nothing but indicators may be painted after
  an arc the game reports on a box; every other arc is drawn whole before
  the first box; and each count's outline and fill come after every other
  paint, the arcs on top included (a review drew the counts before those arcs,
  and the outline alone early, and the check, on the fill against the HUD's
  other paints, passed both). Each count must also have its dark outline
  stroked before its fill, and its fill opaque and in its arc's colour: a
  review swapped the two, which hides the fill under the outline, and drew a
  count transparent, and the order check alone passed both. Only a stroke
  with round caps on a path of arcs alone is the indicators': a round-capped
  line was let through the HUD's checks (a review).

  The recorder's boxes are meant to be sound, not close. Paths are bounded by
  every path operation (curves by their control points, an ellipse by the
  square round its larger radius, all four corners). A stroke's pen reaches,
  across and down, half its width times the length of each row of the
  transform, so a non-uniform scale or a `setTransform` before the stroke is
  counted (the root of the determinant, used before, is a mean and fell
  short). Each miter's tip and each square cap's corner is worked out from
  the path's vertices in the space of the transform at the stroke, as the
  canvas does; on a curved subpath with any join (a curve after another
  segment of any kind, or a curved subpath closed) and on text's outline,
  with a miter join, the miter is taken at its limit. (Two curves meeting,
  or one closed, were let through at the pen's width alone: a review's V of
  two quadratic curves under the heading tape, its tip 10 rows past the
  tape's rectangle.) A single open arc has no join, and is not grown: the
  radar's arcs are stroked under the default miter join. Text
  drawn with a `maxWidth` narrower than itself is boxed both squeezed and not.
  A paint the recorder does not bound (a passed `Path2D`, `arcTo`, an image,
  pixels put directly, `reset()`, a shadow offset, a filter, a compositing
  mode that changes pixels outside the shape) counts as the whole canvas, so
  one after the arcs fails rather than going unseen, as a review's `Path2D`
  fill over the arcs did. `clearRect` counts as a paint. Shadows' blur is
  not counted: a review measured the HUD's glows past their keep-outs as a
  faint tint (0.16 alpha at most, 1 px out), not cover.
- The keep-outs' padding is measured against a text's advance box and
  baseline as well as its ink, the banner's and notifications' about the
  screen's centre (the game centres them), so the caps hold whatever face the
  system supplies: a review saw them fail on macOS, and they passed here, when
  the HUD asked for Courier New, with it mapped to FreeMono and to DejaVu Sans
  Mono. The current stack has been checked only with DejaVu Sans Mono, the face
  it finds here.
- Every arc merged into another must be counted in the label beside that one,
  and the label must touch nothing the game does not report, the counts placed
  before it included, and only where none of its four places is surely
  better.
- 3,001 placements beside the boxes (the review's corner case, then seeded
  random ones) must clear them by 0.75 px; the corner case clears by 1.94 px,
  the closest random one by 1.71 px.

Each check has been seen to fail on a planted breakage in the code as of
6569c30. The counts are failed checks over a whole run: the three window
sizes, the 1280×1400 case and the fixtures. (An earlier version of this
paragraph quoted runs at 800×600 alone without saying so.)

- Drawing: no strokes (3,283), the arcs all red (1,154), hollow arcs solid
  (3,441), no count label or no count (45 each).
- Placement: the placement skipped with every arc flagged on a box
  (6,167), every placement flagged on an arc (8,683), the box test
  disabled with its results flagged (4,924), the ring not moved past a wide
  gun ring (25), the old box sampling (5, among them the corner case).
- No-room oracle: the box test asking 3 px instead of 1 (33), the clash test
  3 px wider (15).
- Screen and keep-outs: no screen-edge test (647), no radii inside the gun
  ring (653), no tape and radar keep-outs (16,721), no fold of the extra
  notifications (9).
- Labels: always outside and reported clear (21), always outside and
  reported as what it is on (27), the ticks ignored (2).

The label's last fallback (any place on the screen once all four touch the
sight or the edge) was untested until the fourth review: no case reached it,
nor a probe of 1,296 piled layouts at each size in level flight. Searches
then found two layouts that did (a banked, pulled pose with seven contacts
on one bearing; a pile in the top-right corner at 1280×720), but both merged
only because the inner radii stopped short; with them going down to 40 px,
seven contacts on a bearing (the game has at most eight enemies) find room,
and no layout searched reaches the fallback: 1,296 level ones (every 10°,
targets 20–30 m, with and without both warnings and the banner) and 3,456
banked and pulled ones, at the three sizes. So the tool reaches it by
forcing the placement the game made before, in that pose, and checks only
the count. Believed unreachable in play then; once the corner panels were
keep-outs, the next review found 8 of 8,640 layouts at 800×600 that reach
it (a target 26 m ahead, five or seven contacts at -90°, both warnings and
the banner: the count lands on the FLIGHT DATA panel and the gun ring's
line). The tool now tests it on one of those, the `fallback` case, in place
of the forced placement, without the banner: with a missile up the banner is
not reached in play (the seventh review: a wave's banner shows its second
line for at most six seconds even at the 50 ms step cap, a new enemy cannot
launch for eight seconds after it spawns, and the last wave's missiles, with
seven seconds' life, are spent in the seven seconds between waves). It still
takes the last fallback without it.

Then the HUD's panels were made shorter (140 and 106 units tall, from 238 and
125), and that layout finds room again. A search of 7,903 layouts at 800×600
and 640×360 found none that reaches the fallback, so the tool is back to
forcing it: the same layout with the seven arcs put on one at 395 px, checking
only the count and that the place outside the arc is off the screen. The plants
below are from before the HUD was redrawn. Three were run again after it, at
800×600 alone, and are still caught: the radar's rectangle 1 px wider on the
right (1,104), the flight panel's keep-out removed (35,683), and the label's
last fallback removed (1, the forced case's count off the screen).

The tool's poses are undone after each case, field of view included, and the
field of view is set to its target before each draw: it eases towards it in
`updateCamera`, and before that a case gave another result after other cases
than alone.

Plants for the fourth review's findings, in the code of the commit that
fixed them, counted over whole runs like those above, not counting the
allocation check (all but the last run before the forced `close0` case was
added, which none of the others touches):
- the last fallback removed (1);
- INCOMING's keep-out grown to cover the screen (2,188); every
  keep-out grown by 1, 3 and 8 px (14,264, 14,265 and
  14,270; the review's plants, which the checks before the keep-outs'
  upper bound let through but for 1 and 5 room-for-all failures);
- the test against earlier counts removed (4);
- the inner radii's guard back to the ticks' edge alone (5), and
  the inner radii stopping after three steps again (150);
- the count not pulled in inside the gun ring (1). The tool then forced the
  review's `close0` placement from before the inner radii changed, at
  800×600, believing no layout of the game's own needed the pull-in; the next
  review found 7 of 8,640 at 640×360 that do, and the tool had one as the
  `pullin` case; the review after found that it needed the pull-in only with
  the banner's second line and a missile up together, which play does not
  reach (above), and with the banner reading "0 HOSTILES INBOUND". The case
  is now one play reaches: level at 640×360, the missile warning, a target
  32 m ahead and five contacts at 35°, 300–380 m behind the camera (a search
  of 2,304 layouts without the banner, every 5° with targets 28–34 m, three or
  five contacts, each set of warnings, none or two kill notifications and the
  late texts or not, found 22 that need it, every one with the missile
  warning up). The tool checks that it needs it: the places outside and
  inside the arc, and both along the ring without the pull-in, are each
  surely on something by the game's own test. It keeps the forced case, and
  checks its premise (both places along the ring, not pulled in, would come
  within 3 px of the gun ring's line), since a 3% larger gun ring made it
  pass without the pull-in.
- Arcs on a box drawn in the first pass, under the boxes (417, one for each
  arc the game reports on a box), and every arc drawn last (3,154).

Plants for the fifth review's findings, in f75e102's code (whole runs, three
sizes, no renders):
- bb2d925's game, before the panels and late texts were keep-outs (115,598;
  among them the review's case, an arc at 150° placed 4.6 px into the COMBAT
  DATA panel at 800×600, now placed at 76 px inside the gun ring), and
  today's game with only the two panels' keep-outs removed (85,346);
- INCOMING redrawn after the arcs on top, as two 65×28 halves and its text
  (387), the review's plant; arcs on a box drawn under the boxes again (507,
  one per arc on a box, now that the panels are boxes too); every arc drawn
  last (3,067); a clear arc's band drawn in the first pass and its colour at
  the end (3,407);
- the banner's, the notifications' and the radar's keep-outs each 1 px
  larger (25, 64 and 3,296), on the font-proof caps. The radar's was let
  through when its bottom was measured from the caption's ink, whose
  descent here is 1 px;
- `--self-test-leak-top` (60.6 B a call, in the third layout only) and
  `--self-test-leak` (about 60.5 B a call in every layout, both readings);
- the no-room oracle judging earlier arcs by distance again (the review's
  fixture of three contacts at one range, 1).

Plants for the sixth review's findings, in d64cb89's code (whole runs, three
sizes, no renders):
- 51ef8ae's game, with the counts drawn with the arcs (35: each count drawn
  before something else the HUD paints);
- the pull-in removed (4: the `pullin` case's count on a box where a place is
  clear, and the forced `close0` case's count on an arc);
- the label's last fallback removed (2, the `fallback` case's count off the
  screen);
- the review's plant, a 3% larger gun ring with the pull-in removed (2: the
  forced case's premise no longer holds, and the fallback case changes). It
  passed before the premise was checked.

Plants for the seventh review's findings, in b408f3f's game (whole runs,
three sizes, no renders; the toast's with the late texts' check as
tightened after it):
- c3bb296's game, whose banner rectangle kept room for its second line a
  frame after it went (3: the `bannerend` case's rectangle past what it
  holds, at each size);
- an opaque `Path2D` filled over INCOMING's box after the arcs, the review's
  plant (3,897: the fill painted after the arcs in no keep-out);
- the counts drawn before the arcs on top (8), and each count's outline drawn
  in the first pass with its fill at the end (38), the review's two plants;
- the radar's rectangle 1 px wider on the right, the review's plant (3,307);
- HULL CRITICAL's, PULL UP's and the volume toast's rectangles each removed
  (9, 9 and 3: the toast lies inside HULL CRITICAL's rectangle, and passed
  until each text had to have one of its own);
- the pull-in removed (4: the `pullin` case's count on an arc where a place is
  clear, and the case no longer needing the pull-in);
- a Vector3 allocated in each draw of eight on one bearing, once the page has
  drawn eight spread, the review's plant (2: 1.2 MB over 20,000 calls; with
  the fresh-page retry it passed).

Plants for the eighth review's findings, in 6f5ddb4's game (whole runs, no
renders). Each paints something over the HUD after the arcs that the
recorder, before this round, did not see or under-measured:
- a round-capped line stroked after the arcs (2,829: before, only `arc`
  paths counted as strokes, and a round cap reaches lw/2 past the end);
- a stroke under a non-uniform scale, and one after a `setTransform` (2,829
  each: the pen's reach is now worked out per axis in the stroke's own
  transform);
- a miter V under the heading tape, inside the tape's rectangle but for its
  tip (lw 2, `miterLimit` 50; its tip paints to row 47, the rectangle ends
  at 39), which the old recorder passed and which fails 2,829 now, the box
  reaching row 48: miter tips are bounded exactly, square caps by their
  corners (an earlier miter plant, lw 8, failed 2,829 on the old recorder
  too, its whole box past the tape's rectangle, so it isolated nothing);
- a rotated `ellipse` (2,829: all four corners of its box);
- text squeezed by `maxWidth` (2,829: the box is the union of the squeezed
  and unsqueezed ink);
- a `reset`, a `copy` composite and a shadow offset (2,829 each: these, a
  `filter`, `drawImage` and `putImageData` count as the whole canvas);
- the count's outline with a miter join, the game as it was (39; the old
  recorder passed it: its tips rose 6.3 px above the rest; the game now
  strokes it with a round join);
- the count's outline and fill swapped (43), its outline removed (43) and
  its fill transparent (38), the review's plants on the count.

Plants for the ninth review's finding, in c88e4eb's game (whole runs, no
renders): the heading tape's miter V (lw 2, `miterLimit` 50) built of two
quadratic curves, of two cubic curves, and of one quadratic curve closed by
`closePath`. Each paints to row 49, ten past the tape's rectangle. The
previous recorder passed all three; each fails 2,829 checks now, as the same
V of lines does on both. The miter is taken at its limit (50 here), so the
box reaches far past the tip: sound, not close.

With `--sizes 640x360,1024x576` the tool failed 1,453 checks at 51ef8ae,
1,441 of them rectangles holding several kinds; it passes now, the cases'
expectation of room for every arc being held at the three default sizes only.

9bf396d, 3ff5bf8 and
43dc9bd all fail (25,349, 26,865 and 26,395 checks), but most of that comes
from checks that read the keep-out rectangles through fields those versions
do not have, so the counts do not compare with the figures above. 9bf396d's
failures include 620 arcs reaching past the screen's edge. A copy that
projects points behind the camera as if in front fails 6,886.

The allocation check is a sampling heap profile of 20,000 calls after
20,000 to warm up, in three layouts: eight enemies spread; eight on one
bearing, which takes the fallbacks and draws a count; and the `labelbox`
contacts, four arcs on a box, drawn on top. Each loop calls nothing but the
indicators (the sight is worked out once beforehand), and everything in its
profile is counted, whichever function V8 charges it to: a leak planted in
`drawIndicatorsOnTop` was charged to the loop it had been inlined into, and a
sum over the indicators' own functions read 1.8–4.5 B a call of its 60 (a
review). With a Vector3 planted in the function it measures 60 B a call
(`--self-test-leak`), and in the arcs drawn on top 60 B a call too
(`--self-test-leak-top`). Most runs sample about 0.24 B a call, the
evaluation's own overhead.

Some runs used to measure 12.5 B a call in the second layout: about
250 KB, steady within the page, in 10 of 52 runs in the fourth review's
round and 25 of 61 in the sixth's. Its cause (the seventh review, and
confirmed here): one heap number a call, returned by `indHalfWidth`. That
function returned an arc's half-width, a double, and a double returned from
a call V8 does not inline is boxed on the heap (12 B with pointer
compression). The label loop calls it once a frame for the count's arc, and
whether V8 inlines that call into the large `drawEnemyIndicators` is decided
each time the function is compiled, from its inlining budget and the
feedback gathered: so it differed from page to page and held within one. A
player's browser compiles it the same way, so some page loads allocated
12 B a frame for each count. The profile charged 240–245 KB of the 250 KB to
`indHalfWidth`, and the copy that stops before drawing read the harness's
floor. (An earlier test of the same change, with Turbofan's inlining
switched off, was misread as making no difference.)

The half-widths are now an array, `_ind.hw`, filled by `placeIndicators`.
Run 20 times each, interleaved, three at a time, the allocation section
alone went over on c3bb296's page in 7 runs (12.3–12.6 B a call, all in that
layout) and on today's in none, the highest reading 6,008 B of the 20,000
limit (were today's still over at c3bb296's rate, 0 of 20 would come about
twice in 10,000 sets). The fresh-page retry, which took an over-limit
reading again on a newly loaded page and failed only if both were over, is
gone: it hid this allocation, and a review planted one that only a page's
history brings on, which it hid too. Each layout is read once, on the page as
the layouts before it left it. The layouts are drawn at 800×600 whatever
`--sizes` asks for.

The profile runs before the recorder wraps the context. With the recorder
installed the function measured 25 B a call, and about 470 B once it was
removed, probably from call-site feedback left megamorphic (not shown
directly). Without the warm-up, the same profile charges the function with
boxed numbers from its unoptimised runs, which say nothing about play; it was
first misread that way.

Four allocations were found and removed this way:
- the ring's numbers passed as arguments to `placeIndicators` (37 B a call;
  a review confirmed it is the boxing of non-integer arguments);
- the count label drawn at fractional coordinates (25 B a call);
- the radius each placement test tries, passed as an argument (1.2–5.5 KB a
  call once the screen test stopped those tests being inlined);
- the arc's half-width returned from `indHalfWidth` (12 B a call on some
  page loads, above).

**The warning arrows point at the threat on screen now.** The missile
warning's arrow and INCOMING's chevron took their angle from the jet's own
right and up, but the chase camera keeps world up and does not roll with the
jet, so the screen's axes are not the jet's. In a bank the arrows pointed up to
180° wrong: banked 90° right, a missile straight below pointed right. INCOMING's
chevron had its up and down flipped as well, in level flight too: a burst from
below pointed up, one from the right pointed right. Both now use `hudBearing`,
the same rule as the direction indicators, about the screen centre as before,
and the chevron aims at the round's position (`threatPos`) rather than a bare
direction. `indicators.mjs` checks both arrows, by recording what the HUD
draws, against the threat's screen point at five banks (level, 45°, 90° either
way, inverted) and five world directions: the code before this fails 45 of the
50 cases, by up to 180°; now the worst is under 0.1°. The attitude indicator
still rotates by the jet's roll: it shows the jet's bank, and is not an overlay
on the world's horizon, which in this view stays level.

**What is left:** the playtest: whether the ring's radius, the arcs' sizes and
the colour steps are useful rather than cluttered, and whether a hollow arc
reads as "behind", and whether arcs drawn over the player's own jet (a target
within about 30 m and contacts below) read better than faint under the radar.
None of it has been seen by a person yet.

### 4. GPU cost is unmeasured — P2 (needs real hardware)

Every performance figure in the commit history comes from a software
rasteriser, which does not predict GPU cost for an ALU-heavy raymarch. The
volumetric cloud pass measured around 6% of frame time under SwiftShader; what
it costs on real hardware is unknown. If it is heavy, `USE_VOLUMETRIC_CLOUDS =
false` is the fallback. This cannot be done in a headless container.

Added since, and just as unmeasured: 4x MSAA on the scene pass, which is mostly
memory bandwidth and so may matter on integrated graphics; the afterburner
plumes, an 18-step march per pixel they cover while the burner is lit; the
rebuilt clouds (up to 96 steps, 5 more towards the sun at each step inside a
cloud, and a pass that blends them into the last frames'); a land material that
reads up to 18 textures a pixel, on rock; the land's maps, drawn as the camera moves
(a few thousand texels at a time, but six million at the start and at every
change of hour); and the trees, which also cast shadows (37,000 planted at once
over a wooded coast).
The smoke shader is heavier than it was too (two textures, lit by its own
relief) but covers about as much of the screen: "Reference: explosions and
smoke" has the overdraw.
Also: the damage scars, a loop over up to 13 points at each pixel of a craft; the
cockpit, one draw of its own and a pass for the glass; and the contrails, 3,200
segments aged in the shader.

Until it is measured there is a guard. GRAPHICS on the start and pause screens
has HIGH and FAST (`GRAPHICS`: no MSAA, fewer pixels, coarser clouds, mirror and
shadow map, half the trees), and AUTO, the default, which starts on HIGH and
goes to FAST for good if the first few seconds of a flight average under 42
frames a second (`watchFrameRate`). FAST's figures are guesses too. Those seconds
are counted in frames, 240 of them, so a machine that draws ten a second takes 24 s
to get there and one that draws one every few seconds takes many minutes. Ten in a row slower than
20 a second could settle it, if real hardware shows no such run while a flight loads.

In software (SwiftShader, 1280×720, one process) a frame of the start screen takes 1.3–2.0 s
where it took 1.0–1.5 before the world was rebuilt, and the first one 7.2 s
where it took 5.8. That says nothing about a GPU.
The three aircraft (12,500 triangles in 44 meshes for the F-22 now, 18,000 in 54 as it
was then, where the old jet was 9,500 in 84) added 0.2 s to the load, 1.56 to 1.76 s, and perhaps a tenth to a
960×540 frame in flight (1.48 to 1.63 s, three runs each, ranges that overlap);
the jet also fills more of the screen now that the camera stays close.
The trees' shadows, which were missing until the pull request's review, take a
960×540 frame 90 m over woods from 0.65 to 0.73 s (three runs each, no overlap).

**Done when:** frame time, and the share of it per pass, is recorded on at least
one integrated and one discrete GPU, on HIGH and on FAST, and both rows of
`GRAPHICS`, the 42 and the default for `USE_VOLUMETRIC_CLOUDS` are chosen from
it.

### 5. Wingtip vortices and contrail polish — P3

**Wingtip vapour** (`updatePlayer`, `// Wing vapor`) streams from both of the
player's wingtips above 3 G, thicker, larger and longer-lived up to 7 G. Every
aircraft draws one contrail, from its centreline. Remaining:

- Emit contrails from each wingtip rather than the centreline, so a roll
  visibly twists the pair. The ribbons already share one mesh with room for 16
  (`MAX_CONTRAILS`); two for each of nine aircraft needs 18.
- Make the vapour read as a vortex — a ribbon or tapered core with a lifetime —
  rather than drawn-out puffs. The gaps between the puffs show more now that the
  chase camera stays close, and drawing each out further (tried, 3.4 steps
  instead of 2) does not close them. Enemies have none.
The player's wingtips are a column of `AIRCRAFT` (`tip`), which `airframe.mjs`
checks against the wing; an enemy's would have to be added to `ENEMY_TYPES`.

**Done when:** a roll visibly twists the pair of wingtip contrails, and the vapour
still grows with G.

### 6. The flight model allows 30+ G — P4 (decision)

The HUD's G readout regularly shows 30–37 G in hard turns. Steady pitch rate
reaches about 1.05 rad/s (60°/s, `.github/tools/handling.mjs`),
which at 300 m/s is about 32 G. That is the arcade
handling working as built, not a bug, but it sits oddly next to realistic
airspeed, cannon and missile cues. Decide whether to cap turn rate by speed (a
real fighter manages about 9 G) or to leave it and stop showing the number.
The knob is `pitch` in `AIRCRAFT`. Also open with it: whether roll should slow with
airspeed.

**The roll rate itself is not settled.** 210°/s meets "90° in half a second",
but two things suggest it is too quick:

- The first playtest found it a bit too twitchy.
- The person-like pilot's results suggest it costs kills once the gunsight is
  in; how much is uncertain. The same game (gunsight, round assist, lock-only
  missiles) at four roll rates, sixteen 15-minute runs each, kills per minute
  as the mean of the runs ± standard error, in two independent campaigns:

  | roll rate | 90° from wings level | author's campaign | reviewer's campaign |
  |---|---|---|---|
  | 82°/s (the old code) | 1.32 s | 1.19 ± 0.09 | 1.06 ± 0.10 |
  | 120°/s | 0.82 s | 1.09 ± 0.09 | not run |
  | 150°/s | 0.67 s | 1.14 ± 0.07 | 1.05 ± 0.09 |
  | 210°/s | 0.50 s | 0.93 ± 0.09 | 0.83 ± 0.13 |

  210°/s is lowest in both, by about 0.25 kills per minute against the old
  roll: about two standard errors in the first campaign, and a 95% interval of
  −0.57 to +0.09 in the second, which does not exclude no effect. No difference
  was detected between 150°/s and the old roll in either (−0.01, interval −0.29
  to +0.26, in the second), which is not the same as showing there is none.
  Several rates were compared, so read all of this as exploratory. Without the
  gunsight the pilot showed no difference at 210°/s (0.67 ± 0.09 against
  0.75 ± 0.08, eight runs a side).
- For scale: a tap of the roll key cannot be shorter than about 80 ms, and at
  210°/s an 80 ms tap from rest turns the jet about 17° in all (7° while the
  key is down and 10° after it is let go). Whether that is why the pilot does
  worse has not been isolated.

So choose the F-22's `roll` (in `AIRCRAFT`) and `ROLL_RESPONSE` by play, with a roll sensitivity
setting ("More settings"). The measurements support trying a lower rate such
as 150°/s; they do not say what a person will prefer.
`.github/tools/handling.mjs` says what any pair of values gives.

### 7. More settings — P4

The start and pause screens set the aircraft, the difficulty, the view, mouse flight, its
speed and which way is up, on a phone tilt or thumb and full screen, the time of day,
the graphics and the sound (`settings`, `drawOptions`; the sound's are `snd`'s own), kept
across a reload. Still wanted:

- **Pitch keys.** ↑ pushes the nose down and ↓ pulls it up, as a stick does
  (`updatePlayer`, the `pI` line), and the start and pause screens say so. Offer
  the other convention, ↑ for nose up, as an option (the one there now inverts
  the mouse and the stick only), and have both screens describe whichever is
  chosen. `ui-test.mjs` checks that the keys do what the
  screens say ("↑ pushes the nose down"); it will need to follow the option.
- **Roll sensitivity**, a slider, reachable from the pause menu. The first
  playtest found the 210°/s roll a bit too twitchy, and the person-like pilot's
  results point the same way ("The flight model allows 30+ G"). The slider scales `plane.roll`; its
  default should come from playtesting it.
- **Aim assist strength.** The first playtest wanted a strong assist. Offer
  levels from off, through the round assist (`GUN_ASSIST`), to the stronger
  options in "Aim assist for the gun": a hit radius that grows with range, and
  a steering pull toward the lead marker.

**Done when:** the two screens set volume, mute and
whichever of those other settings exist; they persist across a reload, and
`ui-test.mjs` covers them.

### 8. Cloud and water quality — P4

- Clouds are one deck of cumulus and a painted sheet of cirrus above it. There is
  no overcast, no rain and no other kind of cloud, and the deck repeats every
  30 km.
- A cloud's shadow is the shape of the cloud seen from above, moved downsun. With
  a low sun a real one is longer.
- Whitecaps come in patches of specks along a swell; close to, on a calm sea, they
  read as noise rather than as foam.
- Water reflections are a half-resolution planar pass and only cover what the
  mirrored camera can see, a little more than the screen (`REFLECT_ZOOM`). The
  volumetric clouds are not in it; the water puts them back from the field.

### 9. Small things to keep in mind — P4

- **Not tried by hand:** a real gamepad (the checks feed the game a made-up one),
  its rumble, the mouse in Firefox and Safari, and what the new sounds are like
  to hear.
- **Bombers and frigates only appear in missions.** The endless waves have
  fighters, interceptors and aces.

- **Below 20 fps, game time runs slow but audio does not.** `dt` is clamped to
  0.05 s, so the simulation slows while the audio clock keeps real time; the
  cannon's sound reaches full rate in 0.3 s of real time while the barrels in
  the game take longer.
- **Terrain streaming** is budgeted at about 4 ms per frame, and a square of the
  mesh takes about 1.2 (`terrainRaw` costs 1.1 µs a call, six times what it did
  before the gullies). Trees are planted a fixed 12 rows a frame, 21 frames to a
  square kilometre. If you make the aircraft faster, re-check both.
- **Rounds can pass through a target between frames.** `updateBullets` tests a
  round against each enemy once a frame, at the round's position that frame, so
  a round that crosses the 28 m hit sphere between two frames is not counted.
  Chasing a target at 60 fps a round moves about 11 m a frame relative to it and
  none are lost. Head-on at 600 m/s of closure it moves 21 m a frame at 60 fps
  (still none lost, measured) and 42 m at 30 fps, where
  `.github/tools/gunsight.mjs --dt 0.0333` counts 66% of rounds whose paths pass
  inside the radius. It predates the gunsight, which only makes it visible: the
  cue is right and the hit test drops the round. Fix it with a swept test, as
  missiles already have (`movingSphereHitTime`); it will raise the hit rate of
  head-on passes at low frame rates, so measure with the person-like pilot.
- **Missile motors never burn out** (`motor` ramps to 1 and stays), so the
  motor sound runs for the missile's whole life. If burnout is modelled, cut
  the roar to a tail there.

---

## Reference: the world and the hour

**The land** (`terrainRaw`). Four sizes of noise, as it always was, and above the
beach (`SHORE_Y`) gullies cut into it: stripes laid along the slope in cells of
640 m, then again in cells .42 as wide, each following the slope the last left,
which is what makes them branch (after the erosion noises of Clay John and Rune
Skovbo Johansen). Four sizes are in the shape; two more, under two metres deep,
are only drawn. Below the beach the land is exactly what it was, so the coast
has not moved. Nothing is higher than about 660 m.

- **Mesh.** Squares of 32×32 quads, 250 m across underfoot and doubling with
  distance out to 40 km, each with a skirt to hide the join between two sizes.
  Underfoot it lies .23 m from `terrainRaw` on average and 1.8 m at the 99th
  percentile (it was 1.02 and 3.7), so what you see is what you hit.
- **Maps** (`landMaps`). What the ground looks like is not on the mesh but in six
  square maps round the camera, 2.5 m to 80 m a texel: the way it faces, how much
  of the sun it sees past the hills, height, woods, open sky, hollows. The sea
  reads its depth from them. As the camera moves only the strip coming into view
  is drawn; a change of hour draws all of them again.
  three.js r163 ignores the `format` and `type` given to an array or 3D render
  target and makes it 8-bit; set them on its `texture`.
- **Ground** (`terrainMaterial`). Grass, dry grass, woods, rock, scree, snow,
  sand, by height, slope, hollow and noise, per pixel.
- **Trees** (`treeMaterial`, `plantRows`). Four kinds, modelled as solids in a
  shader at load and drawn from four heights into one 640² picture (`treeTex`)
  with the way each leaf faces, so a card is lit as a tree. They are planted where
  the maps paint woods, within 2 km, and hand over to a painted canopy
  (`crownTex`) beyond. They write depth, so they are on the ordinary layer, not
  the effects'.

**The clouds.** One picture of where the cumulus are (`createCloudField`: 560 heaps
of domes on a flat base, 30 km square, repeating) is read by the march, by the
shadows on land and sea and by the sea's reflection. The march walks it in long
strides, steps back when one lands in a cloud, and carves the dome with two
volumes of noise. Each frame's march starts a little further along than the last
and is blended into the ones before (`cloudResolveShader`), carried to where
the cloud has gone on screen.

**The hour** (`TIMES`, `setTime`). Dawn, morning, noon, golden hour, dusk and night;
each mission has its own, the waves take the next one round each launch, and
TIME OF DAY on the screens overrides both. A row says where the sun (or moon) is
and how the picture is exposed; colours come out of the sky's own scattering sums
(`skyRadiance`, the same on the CPU as in the shader). Real light falls ten
thousandfold from noon to dusk, so the exposures are set by eye, and three things
are fudges, labelled where they are: the sun's colour through the multiple
scattering (`SKY_TINT`), a night sky darker than the land under it (`dome`), and
the strength of a high sun's glint.

Measured (`world.mjs`): the land the GPU draws is .22 m from `terrainRaw` on
average at 2.5 m a texel, all of it the two sizes that are only drawn; the hill
shadows agree with a ray through `terrainRaw` at 97–99.9% of places; of the trees
drawn within 480 m of the jet, 99–100% cast a shadow, on HIGH and on FAST (none did
until the review of the pull request: their cards were culled from the shadow map,
and thinned by the distance to the lamp); the brightest
of the sky is within .6° of the sun or moon at every hour, and the glint within 4°
of its bearing. Average brightness on screen from 1,300 m runs from 46 of 255 at
night to 127 at noon.

---

## Reference: controls and views

**One stick, four devices.** Keys, mouse, gamepad and touch fill `ctl` (pitch, yaw,
roll, throttle, the held buttons), and `updatePlayer` flies from that alone.
Whichever device last moved the stick has it (`ctl.by`), so there is no mode to
choose; an idle pad or mouse changes nothing, and the keys fly exactly as they
did before there was anything else (`controls.mjs` checks it).

- **Mouse** (`moveAim`, `flyToAim`). The mouse moves an aim point in the world,
  drawn as a ring, and the game flies the jet to it: pitch and yaw close the
  angle, the bank follows the turn, and the wings come level when it is there. It uses the keys' own rates and no
  others, so it turns no faster than a perfect hand on the keys. The aim stays
  within 30° of the nose. 15° takes 0.87 s and 28° 1.08 s, at 60 and 30 fps
  alike, with no overshoot past 1°.
- **The browser holds the pointer** (pointer lock) while a game runs. Esc is
  the browser's own way out and the page never sees the key, so losing the
  pointer pauses the game. The event that says so arrives late, sometimes after
  the game has run on and asked for it back, so only a pointer that was held
  (`mouse.held`) and that the game did not let go of itself (`mouse.letGo`)
  counts. Two earlier versions got this wrong, and a quick pause and resume left
  the game paused. Headless Chromium runs the page about four times slower while
  it holds the pointer, so `lib.mjs` stops the stepper from taking it.
- **Gamepad** (`pollPad`, the standard mapping), read every frame, paused or
  not, with rumble on hits. Not tried on a real pad: the checks feed the game a
  made-up one.
- **Touch** (`touch`, `tilt`, `readTouch`, `syncTouch`). Tilting the phone moves the mouse's aim point
  at a rate, up to nearly the jet's own pitch rate (`TOUCH_TURN`, `TOUCH_CLIMB`), always along the
  horizon, and `flyToAim` does the rest. Full rate is at 16° of lean, with 1.5° of slack and a nearly
  straight curve between (`easeTilt`). How it
  is held is worked out from gravity (`onTilt`), not from the browser's beta and gamma, which jump
  with the phone upright in landscape; straight ahead is how it was held in the first 0.6 s of a flight,
  after a pause, or since LEVEL. An iPhone gives the sensor only after a tap and a question
  (`askTilt`), so a flight launches once that is answered; refused, or with no sensor, a dragged thumb
  does the same job. `touch.mjs` checks it with made-up readings.
  The first report from a real phone (Android, Chrome) was that the directions were right and the
  steering sluggish. Measured, a flick of 20° in 0.1 s had turned the nose 1.2–1.4° after 0.25 s, where
  holding a key gives 6.5° in pitch. Six things each added to it: 23° to full and the pad's curve, a
  smoothing of 55 ms, the sweep smoothed again in `moveAim`, an aim free to run 30° ahead of the nose
  (so it went on turning once level), the stick's own 0.2 s (`STICK_TOUCH`), and the chase camera's
  (`CHASE_TURN_TOUCH`). It is now 5.7° across and 8.4° up. `TILT_AHEAD` reads the phone a little ahead by how fast it
  is turning. The mouse, the keys and the pad fly as they did. The person-like pilot tilting
  (`soak.mjs --touch`) went from 2.44 ± 0.10 kills a minute to 2.77 ± 0.13 in eight 15-minute runs each;
  with the mouse it made 3.7 in two earlier runs. What the checks cannot see is the phone's own delay: its
  sensor, its frame rate and its screen. The new feel has **not been tried on a real phone** yet.
- **The whole screen.** Android goes full screen and is held in landscape by `fillScreen`. An
  iPhone has no full screen for a page, so there the page fills what the browser leaves
  (`viewport-fit=cover`, `fitView`), and everything when opened from the home screen. The first
  report from an iPhone was Chrome using part of the screen after a turn. Two causes fit, and both
  are dealt with, but neither was seen on the phone itself: WebKit sends `resize` with the old
  size (WebKit bugs 170595 and 267545), and without `viewport-fit=cover` it keeps a page clear of
  the notch.

**Views.** V swaps the chase camera for the cockpit, T puts either on the
target (`targetView`), Tab picks the next target, and the pad's right stick
looks round. `.github/tools/views.mjs` checks all of it.

- **Cockpit**: "Reference: the cockpit view". The jet's own canopy is hidden there,
  and nothing in the simulation depends on the view.
- **Target camera**: behind the jet as seen from the target. It turns at most
  200°/s, goes round the jet and never nearer than 40 m, moves in before it is
  lifted over a hill, and when the target dies waits 1.1 s, then goes on to the
  next. In the cockpit it turns the pilot's head instead, which leans to see
  past the seat.
- **Sound in the cockpit**: "Reference: the sound engine".

---

## Reference: the aircraft

Three, chosen on the start or the pause screen (`settings.aircraft`, a card each
with a picture drawn at load). On the start screen the choice applies at once;
in a flight it waits for the next one. All three are built once, at load
(100–260 ms each in software, the F-22 longest), and kept in `hangar`; `takeAircraft`
swaps them.

| | roll, pitch, yaw (°/s) | top speed | missiles, flares | share of a hit |
|---|---|---|---|---|
| F-22 | 210, 60, 33 | 450 m/s | 12, 8 | 1 |
| J-36 | 150, 50, 26 | 500 m/s | 16, 10 | 0.9 |
| F-47 | 240, 66, 36 | 470 m/s | 8, 8 | 1.25 |

The F-22 is the aircraft every measurement made before there was a choice
belongs to. The guns, their muzzles, the hit sphere and the missile lock are the
same for all three, because the gunsight's numbers rest on them.

**How one is built** (`buildF22` and the two after it). In metres of the real
aircraft, x aft of the nose, y to the right, z up; `airframe` turns that into
model units (`AIR_M` to the metre) and the jet is drawn at `JET_SCALE`, so
everything in the game is 2.6 times life size, as the old jet was.

- `hull` skins a body between sections, each a few corners from the top round to
  the bottom. A corner stays sharp unless it is given a radius, which is how a
  chine and a flat underside are had.
- `Skin` takes sheets, grids of points turned into a smooth surface. Two sheets that
  share an edge meet in a hard one, which is how the F-22's body, measured off a
  drawing, keeps its chines.
- `wing` is a planform (leading and trailing edge as lines), a thickness and a
  dihedral; `panelOf` cuts a piece of it between two spans and two shares of the
  chord. The fixed wing is made of such pieces (`rigid`) and so is every control
  surface (`flap`), so they fit. Neighbours overlap by a centimetre and by
  `HINGE_LAP`, or daylight shows along the hinges.
- `paintAirframe` is one picture per aircraft, drawn in metres over its plan and
  laid on from above: camouflage, doors, panel lines, and the fins' markings
  along its foot. An aircraft with `under` in its row has a second picture beside it
  for its underside, as the F-22 does. It is on the second set of texture coordinates (`uv1`); the
  panel relief stays on the first.

**The moving surfaces** (`poseSurfaces`) each have a row of shares: of pitch,
roll and yaw on the stick, of how hard the jet is pulling, and of slowing down.
They follow `ctl` with `smoothT(14, dt)`, ahead of the jet, as real ones are.
The F-22 has stabilators, flaperons, ailerons, leading-edge flaps and rudders,
and as it has no airbrake, it slows by spreading all of them. The two without
fins yaw with split surfaces at the wingtips, which open on the side the nose is
to go to. Angles are the largest that look right from the chase camera and are
not from any source.

**What the shapes rest on.**

- **F-22**: published figures, and the US Air Force's three-view drawing of the F-22A
  (11 April 2006, public domain:
  [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Lockheed_Martin_F-22A_Raptor_3-view_line_drawing.jpg)).
  18.9 m long, 13.56 m span, 8.84 m over the stabilators (Lockheed Martin's and the
  USAF's fact sheets); a wing of 78 m² swept 42° in front and 17° forward behind
  (Virginia Tech's
  [2011](https://archive.aoe.vt.edu/mason/Mason_f/F22Spr11.pdf) and
  [2005](https://archive.aoe.vt.edu/mason/Mason_f/F22S05.pdf) design notes); fins
  canted 28°. `airframe.mjs` measures all of them from the triangles drawn, and lays
  the silhouette over outlines traced from the drawing with the wheels taken off: the
  area both cover, over the area either does, is 99.4% from above, 98.6% from the
  side and 85.8% from the front, and no edge strays further than 0.10, 0.16 and 0.20
  units, of 27.8 to the length. The front is lower because most of it is thin edges.
  The drawing's own views disagree by about 0.2 units on the height of the canopy,
  and the model follows the side view. The paint is an impression of the two-grey
  scheme, and the doors, vents and panel lines are placed by eye; so is the shape
  inside the silhouettes (the curve of the back, the ducts).
- **J-36**: estimates made from photographs, which put it at around 22 m long
  and 20 m across and disagree by several metres; a tailless double delta with
  three engines, one of its three intakes on the back
  ([ASPI](https://www.aspistrategist.org.au/chinas-big-new-combat-aircraft-a-technical-assessment/),
  [TWZ](https://www.twz.com/air/what-chinas-next-generation-stealth-jet-reveal-really-means)).
  An interpretation, drawn 21.65 m long and 20 m across.
- **F-47**: the US Air Force's concept art, which shows a nose, foreplanes and
  upswept wings and may not show the real aircraft
  ([TWZ](https://www.twz.com/air/what-the-f-47s-canards-say-about-the-rest-of-its-design)).
  Mostly invention. Its foreplanes make it the nearest of the three to the enemy
  delta; its two engines, blunt nose and pale paint keep them apart.

**The chase camera** keeps up with `CHASE_HOLD` (80%) of the jet's speed and
smooths the rest. It used to smooth all of it, and so hung back in proportion to
speed: 46 m at rest, 122 m at Mach 1.07, where the jet was a speck.

**To add one**, write a builder and a row, then run `airframe.mjs` (which takes
every row), `battle-damage.mjs --craft`, the UI test, and the soak and the gunsight
with `--aircraft`. Its `breaks` say what can be shot off it ("Reference: battle
damage"), and `eye` where its pilot sits in the cockpit all of them share.

---

## Reference: missions, enemy types and difficulty

**Enemy types** (`ENEMY_TYPES`) are rows of one table: what each adds to the
wave's hull, speed and skill, how hard it turns, its missiles, flares, size and
worth. `spawnEnemy(config, kind)` makes one.

- *Fighter*: the enemy there always was.
- *Interceptor*: 60 m/s faster, three quarters of the turn, attacks from 2,100 m
  with pairs of missiles 0.9 s apart, so that one salvo of flares does not
  answer both, and breaks away at 420 m.
- *Ace*: a hull of 90 where a fighter's is 40 (before what the wave adds), 12%
  more turn, pairs of missiles, six salvos of flares.
- *Bomber* (`flyBomber`): 110 m long, flies straight for the ship, releases one
  missile and leaves; a tail turret inside 550 m, 2.8 s or more between bursts.
- *Frigate* (`sailShip`): 190 m, under way at 6 m/s in water checked to be deep
  enough; a turret inside 1,200 m and a missile every 8–13 s at a player above
  40 m. Flying into it is fatal. It burns and sinks over half a minute.

A hit on a big one is tested against a line along its length (`touches`).

**Missions** (`MISSIONS`) are a brief and a list of phases, each an order and
what to spawn; `runMission` moves on when a phase's enemies are gone (and no
missile is still on its way to the ship being guarded). A cleared phase
resupplies. A rack with fewer than two missiles gets one back every 14 s
(`REARM`), because a last phase could otherwise leave the player with the gun
alone for good. Medals: bronze for winning, one more for the time (`par`), one
more for an unhurt ship or 60% hull. They are kept in `localStorage`
(`skystrike.progress`) with the best survival score. Adding a mission is adding
a row; `missions.mjs` picks it up.

**Difficulty** (`DIFFICULTY`) scales four things: damage taken, how well enemies
lead, the pauses between their bursts and missiles, and score.

**What it measured**, flown by the person-like pilot (see the next section for
what that is worth). Survival, 15-minute runs, forced crashes left out:

| level, controls | runs | game-minutes per death | wave reached at death (median, range) | kills per minute | gun kills per minute |
|---|---|---|---|---|---|
| before this (f8b8066), keys | 16 | 34 | 4 (1–5) | 1.46 ± 0.11 | 0.14 ± 0.02 |
| PILOT, keys | 16 | 14 | 5 (3–6) | 2.11 ± 0.10 | 0.13 ± 0.03 |
| PILOT, mouse | 8 | 12 | 6 (4–7) | 2.75 ± 0.13 | 0.90 ± 0.07 |
| CADET, mouse | 4 | none in 60 | – | 2.17 ± 0.13 | 0.73 ± 0.07 |
| ACE, mouse | 4 | 3.9 | 2 (1–6) | 3.43 ± 0.27 | 1.11 ± 0.15 |

The first row is not quite like for like: those fights climbed without limit
(27% of the time above 5 km, 31 km at the highest), and now they stay under
6.2 km (`levelOff`). CADET and ACE are four runs each: enough to say the three
levels are far apart, not by how much.

The new land and clouds left survival alone. PILOT, keys, eight 15-minute runs a
side: 2.27 ± 0.08 kills per minute before (8141d73) and 2.23 ± 0.14
after, gun kills 0.18 ± 0.04 and 0.20 ± 0.06, a death every 10.8 minutes and
every 9.9 (11 and 12 deaths), and none into the ground in either.

The aircraft, the same way (PILOT, keys, eight 15-minute runs each, about 119
minutes alive a group):

| | kills per minute | gun kills per minute | deaths |
|---|---|---|---|
| the old jet (41d1009) | 1.81 ± 0.19 | 0.11 ± 0.03 | 5 |
| F-22 | 2.08 ± 0.17 | 0.18 ± 0.05 | 11 |
| J-36 | 1.76 ± 0.16 | 0.14 ± 0.04 | 4 |
| F-47 | 1.72 ± 0.20 | 0.19 ± 0.04 | 11 |

The new shape and the closer camera made no difference that eight runs can show:
the old jet flew 12 deaths and 2.23 ± 0.14 in the runs above, so 5 and 1.81 here
are the same game again, and say how far two groups of one game can differ. The
J-36 first took 0.75 of a hit's damage and carried 18 missiles, and died once in
two hours (1.48 ± 0.05 kills a minute); it takes 0.9 and carries 16 now. What the
F-47 has over the F-22 is its turn, and this pilot, which steers with a delay and
rarely kills with the gun, makes little of it: a person may do better.

Missions, at PILOT, won of flown:

| mission | keys | mouse | median time to win, keys / mouse |
|---|---|---|---|
| First Contact | 8 of 8 | 8 of 8 | 86 s / 59 s |
| Shield | 12 of 12 | 12 of 12 | 118 s / 104 s |
| Fast Movers | 8 of 8 | 7 of 8 | 100 s / 68 s |
| Sea Strike | 10 of 12 | 11 of 12 | 167 s / 150 s |
| The Stream | 6 of 12 | 11 of 12 | 132 s / 119 s |
| Black Squadron | 6 of 8 | 5 of 8 | 357 s / 133 s |

Flown again over the new land (keys, then mouse, of 8): First Contact 8 and 8,
Shield 8 and 8, Fast Movers 8 and 7, Sea Strike 7 and 6, The Stream 6 and 6,
Black Squadron 2 and 7. That 2 was flown 40 more times on each version: 26 won
on the old land, 20 on the new (p = .26), and 16 of 24 on the new with enemies
looking at the ground in four places again. So Black Squadron with the keys may
be a little harder and is not shown to be; batches of eight ran from 2 to 7 won
on one and the same game, so do not judge it by one. About a third of the
flights not won were the tool stopping at 480 s, not a defeat.

Until the pull request's review an interceptor or ace whose pass was broken off
between the two missiles of a pair fired only one on the next (17 of 152 passes in
Fast Movers). With that fixed, keys, 30 flights a side: Fast Movers 30 won against
29, Black Squadron 19 against 17; endless waves, eight runs a side, 2.13 ± 0.11
kills a minute against 2.08 ± 0.17. No difference shown.

Two lessons from getting there. **When a mission looks too hard, see what kills
the pilot first**: Sea Strike read 1 win in 8 with the keys, and all seven losses
were into the ground. In the two traced, the test pilot had rolled on its back at
400 m to turn round and pulled into the sea; once it turned back level it won 10
of 12 with nothing about the ship changed. **And count the damage by who did
it**: The Stream was won 1 time in 16, and in the flights lost that were counted
the bombers' tail guns had taken 25 to 90 of the hull and the escort's missiles
30 to 60, so those two were what changed.

---

## Reference: the person-like pilot and the difficulty figures

The soak bot plays far better than a person can: it leads its target using the
target's exact velocity, aims along the true gun line, and reacts within a
frame. So `soak.mjs --pilot person` flies a pilot built to play like one
(`.github/tools/person.mjs`; its header has the details), and every change to
how the game plays is measured with it:

- It steers by what the HUD draws, read off the screen: it puts the mark it is
  steering for on the aim point and turns the screen-space error into a
  direction through the camera. It reads the sight from the game's `gunSight()`
  (`cross`, `box`, `lead`, `target`, `cue` and `ring`, in HUD pixels): the lead
  marker onto the gun cross. On a copy of the game from before the gunsight it
  reads the old HUD instead: the target box onto a fixed reticle at the centre
  of the screen.
- It sees 150–250 ms late (drawn per life) and aims with 1.5° of correlated
  noise per axis (about 2° in all); whether the mark is in the ring it judges
  from the symbols as drawn. An enemy off the screen it knows to about 8°.
- It presses keys like a person, with an 80 ms minimum hold, tapping each axis
  for a turn rate proportional to the error, with lead and, near the mark, an
  integral term; more than 10° off it rolls the mark above the canopy and
  pulls. It learns the jet's turn rates by watching it turn.
- It fires the gun while the HUD's shoot cue is lit and the mark is inside the
  ring, under 1,000 m on the range readout. It holds F when the target box (the
  aircraft itself, not a lead marker) is near the aim point inside the game's
  lock range, keeps holding while the lock diamond shows, and lets go when it
  sees none or sees the launch.
- With `--mouse` it moves the game's mouse aim instead, with the same delay and
  noise, no faster than a hand does.
- In a mission it picks its target from the markers, as with TAB: a fighter close
  by, then the bomber nearest the ship it is guarding, then a ship. It attacks a
  ship in runs, in from 2.6 km and out again, and turns back level, not over the
  top, when it is low.

`.github/tools/track.mjs` calibrates it against one target flying a straight
line, its AI skipped altogether (`straightTargets` in `lib.mjs`; moving a
target from outside and undoing its AI afterwards is not the same, because
rounds are tested against wherever the AI put it that frame): it holds the box
a median 2.3–2.9° from the reticle, and 1.0–1.3° with the aim noise turned off.

For either pilot the soak reports time to the first kill, kills per minute
split into gun and missile kills, hits per round fired, missiles fired without a
lock and deaths per wave other than forced crashes, and `--tag` writes them to
`.github/tools/out/soak-<tag>.json`. `.github/tools/figures.mjs` pools several
tagged runs and sets groups side by side, with the mean of the runs and its
standard error.

**Runs vary a lot, and four a side is not enough.** Kills per minute ranged
0.40–1.28 over eight runs of the same game, and the standard error of an
eight-run mean is about 0.1. Two eight-run groups less than about 0.3 kills per
minute apart have not been told apart. The first comparisons made with this
pilot used four runs a side and read noise as results (two four-run pools of
one game gave 0.75 and 0.95). Use eight 15-minute runs a side at least, sixteen
for anything rare such as gun kills, and say what the standard error is. A
15-minute run takes about 70 s, and four run side by side on four cores.

**It is a synthetic benchmark, not a person.** Nothing here has been checked
against people playing. It says how one fixed, HUD-following pilot does, which
is enough to compare two versions of the game and not enough to say how hard
either is for a player. Its trigger rule also follows whatever ring the HUD
draws, so hits per round reflects how choosy the sight makes it as well as how
well it aims.

**What each playability change measured.** The pilot as corrected after
review, 15-minute runs; kills per minute is the mean of the runs with its
standard error. "All" is the game after the first five playability changes;
the two rows after that are `main` after them and the game after the next three
("Enemies fly twitchily", "Aim assist for the gun", with the fight held at a
sane altitude: see "Where the fight is"); the next two are before and after the
new explosions, smoke, contrails and impact sounds; the two after them are survival
with the enemy types and the harder waves ("Reference: missions, enemy types and
difficulty"); the last two are before and after the weapon ranges, the battle damage and the
quicker way down from a high pass were put on top of it. The first figure is the
author's campaign; where a reviewer re-ran a variant independently, theirs
follows after a slash.

| game | runs | kills per minute | gun kills | hits per round | missiles without a lock | first kill (median, or lives with one inside 10 s) |
|---|---|---|---|---|---|---|
| before any of it (56841cd) | 8 | 0.67 ± 0.09 / 0.50 ± 0.12 | 3 in 2 h | 1.06% | 26% | 68.8 s |
| lock-only missiles alone | 8 | 0.57 ± 0.09 | 4 in 2 h | 0.59% | 0 | 41.1 s |
| 210°/s roll alone | 8 | 0.75 ± 0.08 | 3 in 2 h | 0.79% | 28% | 36.6 s |
| gunsight alone | 16 | 0.99 ± 0.10 | 5 in 4 h | 6.96% | 8% | 8.1 s |
| gunsight and round assist | 16 | 1.26 ± 0.12 | 13 in 4 h | 5.83% | 8% | 14.3 s |
| all | 16 | 0.93 ± 0.09 / 0.83 ± 0.13 | 10 in 4 h | 5.62% | 0 | 20.4 s |
| all, with the old 82°/s roll | 16 | 1.19 ± 0.09 / 1.06 ± 0.10 | 15 in 4 h | 5.59% | 0 | 15.7 s |
| all, at 120°/s | 16 | 1.09 ± 0.09 | 9 in 4 h | 5.08% | 0 | 8.4 s |
| all, at 150°/s | 16 | 1.14 ± 0.07 / 1.05 ± 0.09 | 11 in 4 h | 4.21% | 0 | 14.9 s |
| all, with unguided fire put back | 16 | 0.92 ± 0.08 / 1.10 ± 0.08 | 10 in 4 h | 4.92% | 9% | 27.1 s |
| `main` after all of it (170dbe1), re-run | 16 | 0.85 ± 0.08 | 7 in 4 h | 5.35% | 0 | 13 of 47 lives inside 10 s |
| then the enemy flight model, flares and aim pull | 16 | 1.48 ± 0.11 | 33 in 4 h | 8.23% | 0 | 7 of 21 inside 10 s |
| the same rules with the rendering fixed (d3f8e1d), re-run | 16 | 1.27 ± 0.13 | 27 in 4 h | 7.84% | 0 | 14 of 18 inside 10 s |
| then the new explosions, smoke, contrails and impact sounds | 16 | 1.46 ± 0.11 | 33 in 4 h | 9.16% | 0 | 13 of 23 inside 10 s |
| then enemy types, new waves and a harder PILOT | 16 | 2.11 ± 0.10 | 32 in 4 h | 7.37% | 0 | 12 of 33 inside 10 s |
| the same, flown with the mouse | 8 | 2.75 ± 0.13 | 107 in 2 h | 12.55% | 0 | 15 of 18 inside 10 s |
| the game with three aircraft (d4d54c0), by keys again | 8 | 2.22 ± 0.08 | 25 in 2 h | 9.85% | 0 | 7 of 20 inside 10 s |
| then the weapon ranges, battle damage and the way down | 8 | 2.13 ± 0.16 | 22 in 2 h | 11.05% | 0 | 7 of 18 inside 10 s |

The two campaigns agree in direction more often than in size, and the same
game differs between them by up to 0.2 kills a minute. Read accordingly:

- **The gunsight put the rounds where the sight says.** Hits per round went
  from 1% to 6–7%, the first kill of a life from over a minute to seconds, and
  kills from 0.67 to 0.99 a minute (2.4 standard errors). An earlier eight-run
  comparison by the reviewer found the same direction (0.56 to 0.95).
- **The gun rarely kills**: 1.5 to 4 gun kills an hour in every row before the
  aim pull, and 8 an hour with it. Missiles make nearly every kill. The round
  assist alone did not measurably help; the aim pull did ("Aim assist for the
  gun").
- **The enemy flight model, flares and aim pull together made the game much
  easier**: deaths fell from 31–34 to 2–5 in four hours (two campaigns), and
  kills rose by roughly 1.2–1.7× (0.85 to 1.48 in one, 1.02 to 1.22 in the
  other).
  Which part does what is in "Enemies fly twitchily".
- **The new effects changed no rule, and no effect was resolved**: 1.27 against
  1.46 is 1.1 standard errors. The first eight runs a side read 1.14 against
  1.48, two standard errors, which eight more took away. The pilot steers by the
  HUD and cannot see smoke or contrails; what they do for a person is unmeasured.
- **Lock-only missiles: no effect on the kill rate was resolved.** The author's
  campaign found none (0.93 against 0.92 with unguided fire put back). The
  reviewer's favoured unguided fire (0.83 against 1.10; difference −0.27, 95%
  interval −0.58 to +0.04) and was inconclusive. What is certain is the
  behaviour: a quarter of the old game's missiles left without a lock, and none
  do now.
- **Weapon ranges (gun cut to 1,000 m, missile lock raised from 1,500 to
  2,000 m): no change in difficulty was resolved**, then or again in the last two rows of the
  table (10 deaths in two hours, 12 before). Eight runs each of the game
  before (4201ab6), with the gun cut alone, and with both: 1.23 ± 0.14,
  1.28 ± 0.10 and 1.34 ± 0.09 kills a minute, 18, 15 and 21 gun kills, and 0, 3
  and 2 deaths, all in two hours. The difference with both, +0.11, has a 95%
  interval of about −0.2 to +0.4, so a modest easing is not excluded. This
  pilot never fired past 1,000 m, so it cannot say what the shorter gun costs a
  player who did.
- **The 210°/s roll: the pilot's results suggest a cost once the gunsight is
  in; its size is uncertain.** Both campaigns put it lowest, about 0.25 kills a
  minute under the old roll, and no difference was detected at 150°/s. The
  playtest found 210°/s a bit twitchy. "The flight model allows 30+ G" has the
  detail.
- **On `main` this pilot rarely gets past wave 3**: 10 of 47 lives reached
  wave 3 and 1 reached wave 4. With the enemy flight model, flares and aim
  pull, 17 of 21 reached wave 4 and 2 reached wave 6. The soak bot,
  on the game before any of this, reached wave 4 in 9 of 20 lives and killed
  3.6 enemies a minute, 2.4 of them with the gun.

## Reference: the sound engine

`class SoundEngine` is entirely procedural Web Audio — no sample files, which is
worth preserving.

**Measure levels before changing them.** Every level in the class was set
against A-weighted loudness measured offline. At 70% throttle the engine bus is
about -38 dBA. The seek tone is 2 dB below it; the growl 5–10 dB above, rising
with lock quality; the track tone 11 dB above; the empty-rack cue 8 dB above; a
sustained gun burst about 12 dB above; a missile launch about 11 dB above. An
enemy blowing up 300 m away is about 5 dB above in its first half second, the
player's crash 15 dB above, peaking into the limiter. An enemy's engine 100 m
off, seen from its tail quarter where the roar peaks, is level with the engine;
one closing head-on is 14 dB below it at 500 m in A-weighted terms, but its
whine, raised an octave by the Doppler shift to 3 kHz where the engine is weak,
is well clear of it there. Cannon hits on an enemy 100 m off are 8 dB above the
engine while they last and 10 dB below it at 800 m; rounds landing 300 m off are
2 dB below, on earth or water; an enemy's volley at 300 m is 2 dB above. Judging by ear on one pair of headphones is how the
engine once came to drown out everything else.

**Mix.** Four buses (`this.buses.engines`, `.weapons`, `.world`, `.cockpit`)
into the 0.45 mix level, then a limiter (`DynamicsCompressorNode`, -3 dB, 20:1,
3 ms attack), then a trim, then the player's volume. The trim exists because
Chromium's compressor applies its own makeup gain — measured at +1.71 dB below
threshold at these settings — and the limiter should only turn peaks down. If
you change the threshold or ratio, re-measure it and update
`LIMITER_MAKEUP_TRIM`. The engine bus sits at 0.7, the others at 1.0. Nearby
blasts dip the engine bus on arrival (`blastDuck`), and the enemy engines on
the world bus with it (`worldDuck`, which only they pass through: a blast
ducked with them would duck itself), and held fire pulls the engine bus to
0.75 (`fireDuck`). Volume is `-`/`+` (tenths, applied squared), mute is `M`,
both persisted in `localStorage`. Hiding the tab pauses the game, which
suspends the audio clock.

**In the cockpit view** every bus but the headset's goes through the canopy
(`setCabin`, `CABIN`): a shelf above 500 Hz and a level, for the engine, the
cannon and the world each their own. Measured, the engine drops 8 dBA and loses
nearly all it had above 1 kHz, the cannon drops 7.5 and a blast 4.7, so the cannon
and the enemies stand further clear of the engine than outside. (A gentle
low-pass, the first guess, took under 3 dB off the engine: most of its energy is
below 250 Hz.) `_setupHush` adds a quiet hush 3 dB under the engine, heard only
inside. The change takes about 0.2 s, and outside the mix is what it was.

**Positional audio.** `snd.updateListener(camera, dt)` runs once per frame after
the camera moves. A world-space sound is built in three steps:

1. `const v = this._voice(pos, bus, refDistance, follow)` — an HRTF
   `PannerNode` with the inverse distance model, behind a lowpass that stands in
   for air absorption (`22000 / (1 + d / 600)` Hz). `v.delay` is the travel
   time from `pos` (`_travel`, below); start the sources at `currentTime + v.delay` and
   connect
   them to `v.input`.
2. Push the sources' `detune` params (oscillator or `BiquadFilter`) onto
   `v.detune`. Doppler is computed from closing speed every frame and written to
   them in cents, capped at an octave either way, with both speeds held below
   0.6 c (the formula breaks at Mach 1, and at full throttle the player is
   doing about Mach 1.3).
3. `this._track(v, duration)` registers the voice; it is re-placed every frame
   and disconnected once finished. A looping voice passes `Infinity` and sets
   `v.release`, which `updateListener` calls the first frame its `follow` pool
   entry is inactive (pool entries are reused, so it never follows past that).

`refDistance` is the distance inside which the sound plays at full level, so it
doubles as the source-loudness knob. The player's engine, wind, cannon and the
cockpit tones stay dry. Measured: a source 90° left is about 4 dB louder in the
left channel (HRTF, not hard panning); onsets land within about 12 ms of
`d / 343`; a blast at 2 km is about 14 dB below one at 100 m over its first
half second. The direct sound alone is about 22 dB down; the terrain echo falls
off more slowly, so a distant blast is mostly echo.

**Engine.** Turbulent pink-noise roar, brown-noise rumble, a turbine whine of
two partials beating a few cents apart, and reheat crackle, every layer
modulated by `_wobble` (a looping slow random curve fed into an AudioParam) so
nothing sits still. A steady filtered noise plus a clean sine is what a fan
sounds like.

**Cannon.** Modelled on the M61: `GUN_RATE` 100 rounds a second, `GUN_SPINUP`
0.3 s, `GUN_SPINDOWN` 0.5 s, fired from an accumulator so rate and spacing do
not depend on the frame rate. Every third round is a tracer; `GUN_DAMAGE` 2.5
keeps damage per second where the old 12-volley gun had it. The sound is baked
by `_bakeRounds` into a spin-up buffer and a seamless one-second loop, because a
node graph per round would be thousands of nodes a burst. Each round is noise —
crack, mid blast, feed tick, a short noise punch — never a tone: an earlier
version gave each round a pitched sine thump, and 100 identical thumps a second
fused into a 100 Hz tone with 80% of its energy under 250 Hz, which sounded like
a fart. Measured now: 4% under 250 Hz, no waveform periodicity at 10 ms, but
the envelope still repeats every 10 ms, so the rate is heard as rhythm.

**Seeker.** Infrared-missile cues: a quiet seek tone with nothing in the
seeker, a chopped growl rising with lock quality (the target's alignment and
range blended with lock progress), a steady high tone on track. It is a
band-limited sawtooth mixed with narrow-band noise at the same pitch, chopped,
then put through a headset chain (300–3400 Hz, soft saturation, faint line
hiss). A square wave with nothing else, which an earlier version used, measured
spectral flatness 0 and sounded like a toy.

**Missiles and explosions.** `missileLaunch(missile)` plays an ignition and a
looping motor that follows the missile, released with its pool entry; player
and enemy missiles both have one. `explosion(pos, scale)` layers a blast front,
a soft-clipped boom, a sub thud, a churning fireball, crackle and debris, with a
send into one shared terrain-echo convolver that falls off more slowly with
distance than the direct sound; level scales with `scale` (1 an enemy, 2 the
player's crash). `impact(pos)` is the airframe striking the ground.

**Rounds striking things, and enemy guns.** `hitMarker()` is a tone on the
headset, at once, limited to one per 80 ms, and only says that a round hit. The
blow itself is `snd.roundHit(kind, pos, vel, target)`: `metal` for an enemy,
`dirt` or `water` for the ground (`landRound`, which also throws up the
dust or the splash). `snd.enemyGun(enemy, pos, vel)` is called for every round an
enemy fires, and `snd.airframeHit()` for each that hits the player, dry, since
it is heard through the airframe.

- All of them are baked at load (`_bakeStrikes`, `_bakeEnemyGun`), four or five
  of each, clusters and volleys mixed from single ones to keep that short. Metal
  is a 1 ms crack, a crunch and a ring of seven inharmonic modes dying in 20–50
  ms: longer or fewer modes make it a bell. Dirt is a low thud with grit
  pattering after it, water a slap and a wash of spray. A low-pass closes on a hit
  with distance much faster than air does (a fudge: with the air's alone a hit at
  800 m was a quieter copy of one at 100 m; with it the ring goes and the knock
  stays). An enemy's round plays four reports at 27 a second, about as long as the gap to its next round
  (0.12–0.2 s), so a volley runs together into one burst.
- **Rate limit.** Each enemy, the ground and the sea play one strike every
  70–105 ms (`STRIKE_GAP`), about 11 a second under a full burst. Strikes left
  out are heard as a cluster of four in the next one. Past `STRIKES[kind].range`
  there is no sound.
- **One voice per source.** Sounds from one source on their way together share a
  voice (`_shot`), and `updateListener` moves it to where each came from 60 ms
  before it arrives. A voice each cost four times as much: one enemy under fire
  and one firing cost 1,500–1,800 ms per 20 s of offline render, nearly all of
  it in making panners, against about 430 ms shared.
- **Travel time** (`_travel`, for every world sound): a listener flying at 300
  m/s toward a sound made 500 m ahead meets it after 500 / (343 + 300) s, not
  500 / 343. Without that, a head-on enemy's guns were heard after it had
  passed. Flying away the time is held at d / 343, since a jet faster than sound
  would otherwise never hear what is behind it.

Measured against the engine at 70%: hits on an enemy 100 m off 10 dB above, 800
m off 8 dB below, duller, and arriving 2 s later (listener still); rounds in the
ground at 300 m 5 dB above and in the sea 7 dB above; an enemy firing 5 dB above
at 300 m and 1 dB above at 500 m, where it opens fire; a round hitting the
player 5 dB above. Under the player's own cannon, hits are heard only to about
200 m; from further off they come through when the trigger is released, and
`hitMarker` covers the rest. Nobody has judged these by ear yet:
`audio-check.mjs --render` writes `strikes.wav`.

**Enemy engines.** `snd.enemyEngines(enemies, dt)` runs at the end of
`updateEnemies`. A voice (`_enemyEngine`) is two layers, against the player's
five: a pink-noise roar through a low-pass, its churn baked into `jetRoarBuffer`
so it needs no wobble source, and the fan's whine, one triangle oscillator. It
follows the enemy (`e.velocity` is its Doppler), has no air filter of its own
(the roar's low-pass takes the air's curve as well), and starts at once rather
than after the travel time, since the engine has been running all along.
`_steerEngine` sets it every frame from the enemy's power, read off its speed
and whether it is speeding up, and from the aspect: the whine comes forward out
of the intake and the roar peaks 40° off the tail (`_whineLobe`, `_roarLobe`),
so a head-on enemy is a whine over a thin hiss and the roar arrives as it
passes. A killed enemy's engine is heard until the sound of its end arrives,
with its blast, keeping the Doppler shift it had.

Measured (audio-check, "enemy engines"): head-on at 70% throttle, its best
third-octave band is 3 dB above the engine and wind's at 500 m, 3 dB below at 1
km and 7 dB below at 1.5 km (one seed; it reads within about 2 dB of the mean of
six), so it is heard
from about 1 km, twice the range at which it opens fire. (The task asked for it
to be heard "before the radar warning"; the game has none, and the radar shows
every enemy inside 3 km, which covers the spawn ring, so the firing range stood
in.) A 30 m head-on pass peaks 3–4 dB above the engine and is 4–5 dB louder in
the left ear as it passes on the left, and the whine drops two octaves across it
(3,047 Hz to 762 Hz: the octave cap either way). Receding, the whine sits under
the player's own roar in the full mix; what is heard after the pass is the roar,
an octave down.

Cost, measured as offline render time of 20 s with everything else in the engine
present: the player's engine 200–260 ms, one enemy voice about 60 ms, of which
about 20 ms is its HRTF panner (equal-power panning would save that and lose
front and back). Eight voices would cost twice the player's engine, so at most
`ENEMY_ENGINE_VOICES` (3) enemies have one, the loudest at the listener by lobe
over distance, and a voice is only handed to an enemy `ENEMY_ENGINE_KEEP` (1.5×,
3.5 dB) louder than the quietest voiced one, so two about as loud do not trade
it. None has one past `ENEMY_ENGINE_RANGE` (3 km), and one loses it past 3.3 km.
Eight enemies, three voiced, came to 0.3–0.7 of the player's engine over five
runs (70–170 ms). Their per-frame script is about 17 µs in `enemyEngines` with
three voiced (the player's `update` is 25 µs), and the soak creates about 13
voices a minute. Their parameters are `k-rate`, as they are only set once a
frame; offline, that made no difference that stood out of the noise. Two things
made the cost hard to measure. Offline render times vary by ±20% run to run, so
compare medians of interleaved runs, and of each sound rendered alone: as the
difference it makes to the whole mix, the same ratio (0.72) came out with twice
the spread, and the check failed now and then by chance. And Chromium loads its
HRTF database on a background thread when an HRTF panner first appears, and
drops it when no context holds one: timed renders that created a context's first
HRTF panners ran about twice as slow, apparently while it loaded, until
audio-check held a panner alive in another context.

That load can also deadlock an *offline* render, and it hung about half the runs
of audio-check until it loaded the database before its first render. It needs no
suspend and no game: on a blank page, 11 of 250 renders that brought the database
in themselves never finished, against none of 503 that gave it 10 ms or more
first. In the hung process the loader thread waits for a lock while the render
thread, which has it, waits for the loader. Every later render with an HRTF
panner at that sample rate hangs too, so trying again in the same page is no
use. Anything else that renders offline must load the database first, as
audio-check does.

---

## Reference: explosions and smoke

**Puffs.** Smoke is a camera-facing quad with one of four baked puffs
(`createPuffAtlas`: a heap of balls, its normal, height and thickness), lit by
the sun through its own relief. Three per-particle attributes do the rest.
`iStreak` draws it out along a world-space length: trails set it to a little
more than the gap to the next puff, so a jet at 250 m/s leaves a stream and not
a string of beads. (The length is projected with perspective; its sideways part
alone went wrong for every trail coming back past the camera.) `iLook.x` is
heat: a hot puff glows, hottest in its creases, and cools into the soot it is
made of. `iLook.y` is erosion: the thin parts go first. Smoke fades where it
meets the scene's depth, and near the camera in proportion to its size, which
also bounds what a fireball costs to fly through.

**Explosions** (`spawnExplosion(pos, count, emitter, carry)`). `count` is the
size: 55 a missile kill, 45 a gun kill, 18 a missile on a hillside. It is a flash, a
glow, burning puffs that drag stops and that cool into the cloud they leave,
sparks, and torn plates from anything of 30 or more. `carry` is the velocity of
what blew up, and everything inherits it. Near the surface it adds a fountain
of earth or water (`groundBurst`). A kill also throws what was left of the craft:
nose, wings, tail and all (`burstApart`), some burning, and the piece with the
engine in it blows up where it lands. Drag and lift are per second; they were
per frame, and explosions spread further at 30 fps than at 60 (40% further in
`effects.mjs` with that put back).

**Damage smoke** is under "Reference: enemy damage", and what falls off under
"Reference: battle damage". **Contrails** have a section of their own.

**Rounds landing** (`landRound`). The point where a round crossed the surface is
found by halving its last step, within 1 m, and only within 2 km of the camera.
Dust takes the terrain's colour by height; water is white.

**Overdraw.** Counted on a person-like fight at 1280×720 as the area of every
particle quad on screen, two four-minute runs a side: 0.17 and 0.28 screens on average,
0.8 and 1.2 at the 99th percentile. Before this work it was 0.12 and 0.33, and
0.8 and 1.7. So the bigger effects cost about the same area, with a heavier
shader; the time either takes on a GPU is unmeasured.

With `USE_VOLUMETRIC_CLOUDS = false` the billboard clouds are drawn over the
effects whatever their distance, so a kill in front of a cloud is partly hidden.
It was so before.

---

## Reference: battle damage

Every craft shows damage the same way, the player's three aircraft, the enemies and the
ships, with the code under "BATTLE DAMAGE". It is only seen: nothing about it changes how
anything flies, and a dead engine gives as much thrust as a live one.

- **Scars.** Each hit leaves a point in the craft's own axes, and the skin's shader
  (`scarsAt`) draws soot, a hole and bare metal round it, with an edge that glows for a
  few seconds. Points rather than paint, because the paint is mirrored left to right
  and a mark in it would show on both wings. `Hurt.hit` picks the first skin on the
  round's path, or the nearest to it: hits are a sphere round the craft (or a line of
  them, `touches`), so many a round that counts never touches the metal. There is room for
  nine scars (`MAX_HITS`); after that the nearest grows.
- **Pieces.** `breakUp` cuts each model once, along the lines its `breaks` give, ragged by
  `RAG`. Losing a part hides those triangles and shows a torn end with its spars, and the
  piece that falls (`throwPart`, from `partPool`) is the same triangles with the same
  scars. Each piece in the pool has a skin of its own of every kind (`fallenSkin`): when
  twelve of a kind were worn by turns, three kills in quick succession changed the scars
  on pieces that were still falling. The torn ends are in every model from the start, hidden, so whatever walks a
  model's meshes has to skip those that are not `visible`: the menu's pictures once did not.
- **What each stage costs** is in `breaks.losses` for the player's aircraft and in
  `stages` where an enemy is built: one part from each group, the one nearest the hits, on
  the side that has taken the most by then. A craft hit on the left and then harder on the
  right loses the right wing and the engine on the right, and the left stays as it was. (The
  first stage used to settle the side for good.) A missile that costs no stage still knocks
  something off (`loose`).

| hit points | F-22 | J-36, F-47 | fighter, ace | interceptor, bomber | ships |
|---|---|---|---|---|---|
| over 75% | scars | scars | scars | scars | scars |
| to 50% | a flaperon, rudder or stabilator | an elevon, elevator or canard | scars | scars | a dome or launcher |
| to 25% | a wingtip | a wingtip | a wingtip and a canard | a wingtip and a stabilator | the mast |
| the rest | most of that wing and a fin | most of that wing and another surface | most of that wing and the fin's top | the same | the gun and the funnel |

- **The engine.** Below 45 HP (`ENGINE_DEAD_HP`) the player's outermost engine on that side
  goes dark and trails flame. A dying enemy loses one the same way.
- **Repairs.** Clearing a wave gives back 25 HP. The scars never stand for more hit points
  than are missing, oldest gone first, and parts return as the stage falls.
- **Lights.** A lamp on a lost part goes to no intensity rather than out of sight, and on
  death only the model is hidden (`jetHurt.model`), not the jet: the number of lights is
  compiled into every lit shader. Hiding the jet took its two lamps with it, and every lit
  shader was compiled again at the moment of the crash.
- **Models are lent.** Each craft's paint and geometry are made once and its parts cut
  once; `craft(name)` lends a model to each enemy that spawns, one that is free or a new
  clone, in a group (`e.mesh`) that stays the same object for the enemy's life, because
  sounds, missiles and the HUD hold it. `readyCraft` builds a mission's types before it
  starts. Built on first use, it fell on the first good burst, in the middle of a fight.
- `hurtRnd` is the damage's own random numbers, so that being hit does not shift the ones
  the game flies by.
- From the cockpit view none of it can be seen on your own jet.

`.github/tools/battle-damage.mjs` fires 60 rounds from all round at each. From the scar to
where a ray along the round's path first meets the model the median is 0.35 to 0.61 craft
units, where an aircraft spans about 20. It also draws every craft one-sided and
two-sided, which has to look the same: the interceptor's intakes were open at the back,
and its fins stood clear of its body.

**What it costs.** Main took 2.6 s to run the page's script and 1.5 s to draw the first
frame; this takes 3.8 and 1.1 (medians of five, SwiftShader). A profile puts 0.3 s of it
in cutting the models and 0.25 s in painting the F-22; most of the rest is compiling at
load what used to be compiled in the first frame. A frame's script costs the same
(median 0.1 ms, 99th percentile 5.4 ms against 5.3).

---

## Reference: enemy damage

An enemy's damage shows twice: on its airframe ("Reference: battle damage"), which says it
up close, and in what it trails, which says it at range. An enemy at 1 km is under 20
pixels across at 1280x720, too few to show a missing wing, so the airframe alone would
not do.

**Smoke** (`emitWound`) is graded, not staged: from 10% damage a thin pale streak that
widens and blackens to the end, with flame at its root for the last third. `WOUND_ENEMY`,
`WOUND_BIG`, `WOUND_SHIP` and `WOUND_PLAYER` hold the figures. `swell` widens the last 40%
of it, so that dying cannot be taken for crippled.

- **It leaves from where the craft is broken** (`Hurt.source`): the biggest break, or the
  worst scar. A ship smokes from all of them. The player's leaves the dead engine; it
  starts at 70 HP and is smaller and shorter-lived, because the chase camera flies
  through it.
- **It must not hide the target in a tail chase**, which is where most kills are made.
  `drift` carries it out past the broken wing, and `puffAside` leaves out the puffs that
  lie between the camera and the enemy that left them. With main's smoke, from the
  tail, up to 88% of a crippled enemy and 98% of a dying one was hidden.
- **Fire** (`emitFlame`) burns at the breaks and at the dead engine from 25%.

`.github/tools/damage.mjs` measures it. Pixels changed on a 1280x720 screen by
one enemy at 1 km, least and most over eight views (crossing, running away,
closing, dead astern; sky and land behind):

| | fresh | hit | crippled | dying | of it hidden in a tail chase |
|---|---|---|---|---|---|
| fighter | 39-87 | 122-299 | 258-2,338 | 492-4,776 | 24% at most |
| with main's smoke | 39-87 | 48-121 | 96-261 | 159-986 | 98% |

Nobody has judged by eye yet how early they can tell.

---

## Reference: contrails

Every aircraft leaves one above `CONTRAIL_FLOOR` (900 m). How long it lasts grows with the
height it was laid at (`contrailLife`): about 6 s at 2,000 m, 12 s from 3,400 m and 24 s from
6,500 m up. (A fudge: real ones need about 8 km, and the fight is lower.)

- They are not particles. `layContrail` writes straight segments into one ring
  shared by all aircraft (`contrailData`, `CONTRAIL_SEGMENTS`); each carries the
  time it was laid and how long it lasts, and the shader ages it against
  `contrailNow`. So a trail outlives its aircraft, a pause freezes it, and only
  new segments are uploaded. Eight enemies and the player at the top of the range, with a
  whole wave replaced at once, keep about 2,000 of the 3,200 showing.
- **They are white throughout.** Shading them, darker from below, showed less against
  the sky at all six hours.
- **An enemy arrives with its trail already laid** (`layApproach`), curving
  away behind it to one side. Enemies spawn in mid-air pointing at the player,
  so one laid only from then on is hidden behind the aircraft.
- It is never drawn narrower than a pixel and a half; below that it gets fainter
  instead, or it breaks into dashes. It fades close by, where the camera would fly inside
  the player's own, and where it is seen end on, or it would hide the target in a tail
  chase.
- An enemy on fire (damage stage 3) lays none; its black smoke takes over.

`.github/tools/contrails.mjs` measures it. Pixels changed on a 1280x720 screen
by an enemy at 3,000 m, aircraft / trail, least and most over six views
(crossing, going away, closing; sky and sea behind):

| 1.5 km | 3 km | 6 km | 10 km | 15 km |
|---|---|---|---|---|
| 21-42 / 546-9,906 | 7-14 / 218-1,906 | 0-5 / 112-350 | 0-1 / 72-225 | 0 / 48-146 |

Two seconds after a real spawn, 1.7-2.1 km out: 6-16 / 440-611. "Changed" means by
over 16 of 255 in some channel; nobody has judged by eye how early they notice
one. The cost on a real GPU is unmeasured.

---

## Reference: the cockpit view

V changes between the chase view and the cockpit, and so does pressing the pad's right
stick, except while paused; the choice is a setting and is kept. A crash is always seen
from outside, and a restart goes back to the view the player chose. Nothing in the
simulation depends on the view. One cockpit serves all three aircraft, each with its own
pilot's eye (`eye` in its row).

- **The camera** is the pilot's eye, fixed to the jet and rolling with it. The load
  moves the head up to 1 cm sideways, 1.2 cm down and 2 cm back, through `smoothT`; more
  than that took readouts off the glass. The right stick and the target camera (T) turn
  the head (`head`), which leans out to see past the seat.
- **The cockpit is a scene of its own** (`cockpitScene`), in metres from the eye, drawn in
  two parts. What is opaque goes in before the world, in the first 0.01% of the same
  depth buffer (`ScenePass`, `COCKPIT_DEPTH`): it has the world's anti-aliasing, nothing
  outside is in front of it, the clouds and the smoke stop at it, and what it hides is not
  shaded. The glass goes last (`GlassPass`), over the clouds and the effects.
- **The canopy needs no sorting** because there is one layer of it.
  `canopyInner` is a convex shell seen only from inside, so each pixel crosses it
  once; then comes the combiner, always nearer. The jet's own canopy (`canopyMat`)
  is still opaque, for the chase view, and is hidden from inside. The shell must
  stay outside the windscreen bow, or it cuts through it.
- **The HUD is still drawn by `drawHUD`** on its canvas, so the sight, the
  indicators and the warnings are the same code in both views. `hudToGlass` then
  takes the part that lies behind the glass off the canvas and gives it to the
  combiner's shader, which reads it at the pixel's place on the *screen*. The
  symbols therefore stay on the world, focused at infinity as a real HUD's are,
  while the glass moves under them with the pilot's head and its edge cuts them
  off. What lies outside the glass (a far target's box, the wave banner, the kill
  notifications) stays an overlay, as a helmet sight would show it.
- **Flight symbols** (`drawGlass`) replace the heading tape, the attitude indicator
  and the corner panels: a pitch ladder on the real horizon, the flight-path marker,
  heading, speed, altitude, throttle, missiles and flares. Each text is a keep-out for the
  direction indicators. The radar, the stores and the fight's figures are on three
  displays in the panel (`drawDisplays`). With the head turned, whatever it has left behind
  comes back on the overlay, speed and height beside the heading tape. Two lamps on the
  glareshield light for a missile and for a failing hull.
- Text is sized for a 1366x625 window: at least 12 px on the glass and about 15 px
  on the displays. The corner panels were found too small at 9-12 px.
- Its light is the hour's (`cockpitLight`), as everything's is.

`.github/tools/cockpit.mjs` checks it: the canopy lets 98.7% of the light through
and the HUD's glass 77%, every pixel crosses the canopy once wherever the head is,
drawing its triangles in the opposite order changes nothing, and a head movement
that moves the glass 31 px leaves the symbols where they were. `views.mjs` checks that
they lie on what they stand for, and `indicators.mjs --view cockpit` the text on the glass.

Not settled: nobody has flown it yet, and its cost on a real GPU is unmeasured.

---

## Reference: the particle pool

`spawnP(emitter, ...)` takes from a fixed pool of `MAX_PARTICLES` (720). Every
request names an entry in `emitters`, which counts what it requested, what was
dropped and how many of its particles were evicted. The soak prints that table
and fails if any emitter not flagged as a trail is refused a particle.

- **Trail emitters** (`missileTrail`, `wound`, `debris`, `strike` and
  `flareSmoke`) share a cap of `MAX_TRAIL_PARTICLES` (460) and may not take the
  last `PARTICLE_EFFECT_RESERVE` (160) free entries. They are refused some of
  their requests in a heavy fight, by design: over eight 15-minute runs of the
  person-like pilot, 3.0% of `wound`'s (6.7% in the worst run; the smoke that tells an
  enemy's state at range asks for three times what main's did), 1.8% of `flareSmoke`'s
  (5.0%), 0.4% of `missileTrail`'s (0.6%) and 0.1% of `debris`'s. The fewest particles free
  was 125, and nothing outside the trails was refused.
- **Every other emitter** takes from the whole pool, and if it finds the pool
  empty it evicts the most faded trail particle (lowest `life / maxLife`)
  rather than being dropped. It can still be dropped if the pool is full and
  holds no trail particle, which no soak has produced.

Why it is built this way, measured with two 15-minute soaks per variant when the
pool was 600 and `missileTrail` the only trail. Before
eviction the pool's lowest free count was 6 and 16, and one run lost 49
explosion particles over three kills, 14–20 of each kill's 84–108. At each loss
the pool held 243–298 missile-trail particles, 142–215 cannon hit sparks, 69–80
from the previous explosion, and 56–95 from the continuous emitters not flagged
as trails. The reserve could not help: hit sparks are one-off effects and use it
up legitimately. With eviction (four soaks) nothing outside the trails was
dropped, though the pool still ran as low as 2 free; the trails gave up 41–69
particles per 15 minutes to eviction.

Flagging exhaust (the player's as well then; now only the enemies' is
particles), wing vapour, muzzle flash, damage smoke and debris smoke as
trails as well was measured too, and rejected. They share the trail cap with
the missile trails and run earlier in each frame, and missile-trail drops
doubled to 13–18%. They also began dropping 0.2–2.5% of their own requests.
That bought nothing, since eviction alone already stopped every one-off drop.

The smoke from damaged aircraft, burning wreckage and flares, and the dust where
rounds land, are trails all the same: a damaged enemy holds up to 50 or so
puffs, and untagged they could not be evicted and would starve explosions.
Sharing the old cap they cost the missile trails, as before (6% of
`missileTrail`'s requests refused and 19% of `flareSmoke`'s in a 3-minute bot
soak), so the pool and the cap were raised, from 600 and 360. Exhaust, vapour
and muzzle flash stay untagged.

What the particle batches cost on a GPU is unmeasured ("GPU cost is
unmeasured"); "Overdraw" above counts the area they cover.
