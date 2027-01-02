# CLAUDE.md

Sky Strike — a browser flight-combat game. **`TODO.md` has the roadmap and the
detail behind everything below; read it before starting work.**

## Hard constraints

- **The whole game is `index.html`.** No build step, no package manager, no test
  suite, no assets. Open the file in a browser and it runs. Keep it that way: if
  you need a texture or a sound, generate it procedurally at load, as
  `createPanelMaps`, `createVolume`, `treeTex` and `class SoundEngine` already do.
- **Line endings are LF**, declared in `.gitattributes` (`* text=auto eol=lf`)
  so git enforces it rather than it depending on whichever tool last wrote the
  file. Do not convert anything by hand. The repo was briefly a mix of LF and
  CRLF, which turned one routine change into a whole-file diff and made it
  unreviewable; if you ever see `git diff --stat` report an insertion count
  equal to the file's line count, that is what has happened.

- **Three.js r163**, via import map from jsDelivr. WebGL2 only, so shaders are
  GLSL ES 3.00.

## Invariants that are easy to break

- **One atmosphere model, shared by everything.** `ShaderChunk` fog hooks are
  overridden globally and `THREE.Material.prototype.onBeforeCompile` injects the
  shared uniforms, so terrain, water, aircraft and clouds all use one aerial
  perspective. Do not add a second.
- **One cloud coverage field, shared by three systems.** `cloudCoverAt` (in
  `CLOUD_SHADOW_GLSL`) is read by the volumetric march, by the ground and sea
  shadow term, and by the water's analytic cloud reflection. Changing it changes
  all three together — that is what keeps a cloud, its shadow and its reflection
  describing the same cloud.
  The sky is part of it: its shader fades into the same `hazeColor` at the
  horizon that the sea and land fade into. Leave that out and the world ends in
  a hard line against a sky of another colour.
- **The hour is one row of `TIMES`, applied by `setTime`.** Light anything by
  hand and it will be wrong at five hours out of six: multiply by `uSunLight`
  and `uSkyLight`. Anything baked from the sun must be made again when
  `skyVersion` changes, as `landMaps` is.
- **The shape of the land is written twice**: `terrainRaw`, which the jet hits,
  and `landGLSL`, which is drawn. Change both together; `world.mjs` compares
  them.
- **r163 ignores `format` and `type` on `WebGLArrayRenderTarget` and
  `WebGL3DRenderTarget`.** Set them on `.texture` after making it, or it is
  silently 8-bit.
- **Skins face outward.** `loftSkin` and `loftAerofoil` must emit their triangles
  counter-clockwise seen from outside. For a long time most of both aircraft was
  inside out, and nothing failed: it just looked hollow and lit from the wrong
  side. Look at a close render of a new part from several sides.
- **Transparent effects go on the effects layer.** The cloud march stops at the
  depth buffer, so anything drawn with `depthWrite: false` — smoke, fire,
  afterburner plumes, trails — is invisible to it, and left on layer 0 it
  gets cloud composited over it however near it is. Put the object on
  `FX_LAYER` with `asEffect()` and dim its material by the cloud in front of it
  with `fxCloudFront()` (`fxCloudAware()` does that for built-in additive
  materials); `EffectsPass` then draws it after the clouds. `asEffect`'s second
  argument is its place in the drawing order, since none of them writes depth:
  contrails, then smoke, then whatever adds light (the default). Smoke drawn
  after a flame would cover it even where the flame is the nearer of the two.
- **The cockpit is drawn in two parts.** Everything opaque goes into the first sliver of the
  world's own depth buffer, before the world (`ScenePass`, `COCKPIT_DEPTH`): nothing outside
  is then ever in front of it, and the clouds and the smoke stop at it. The glass goes last,
  in `GlassPass`, over the clouds and the effects, and its canopy must stay one convex shell
  (`canopyInner`) outside everything else in the cockpit: that is what makes it transparent
  without sorting. The jet's own `canopyMat` stays opaque.
- **Use `smoothT(k, dt)` for smoothing, never `lerp(a, b, k * dt)`.** The latter
  is frame-rate dependent and diverges outright once `k * dt` exceeds 2, which a
  single long frame is enough to trigger.
- **One stick.** Keys, mouse, gamepad and touch all fill `ctl`, and `updatePlayer` flies
  from that and nothing else. Read a new control there, never `keys` further
  down, and give it a row in `CONTROLS`, which draws the table on the start and
  pause screens.
- **The window's size is `view`**, never `window.innerWidth`: an iPhone reports the old one while it
  turns. `view.l/r/t/b` are the edges under a notch or home bar. Where the HUD's pieces go is
  `hudLayout`, which has a phone's arrangement too: move a piece there and both must be looked at.
- **A touch button's label takes no touches** (`pointer-events:none`). It is replaced while the finger
  is down, and the lift of a finger whose element has gone is told to nobody: the button stuck.
- **The player's aircraft is one row of `AIRCRAFT`** (`plane` is the one flying):
  its builder, its hard points, camera, rates, speed and stores. Never write a
  wingtip, a rate or a missile count as a number elsewhere. Shapes are built in
  metres of the real aircraft, and the F-22's are published figures and the Air Force's
  own drawing: `airframe.mjs` measures them, so correct the shape and not the figure.
- **Damage is points and cuts, not paint and not other models.** A hit is a point in the
  craft's own space that its skin's shader reads (`Hurt`, `SCAR_GLSL`), because one texture
  covers both wings and one skin is shared by every craft of a type. What can come off is
  cut out of the model once (`breakUp`) by its `breaks`, so a new aircraft or enemy
  needs those rows, its paint through `paint()` and its skins closed. Everything a hit can
  show is compiled at load.
- **Never hide an object that holds a light.** Three.js compiles the number of lights into
  every lit shader, so hiding one recompiled all of them at the moment the player died.
  Hide the model beside it, as the crash does.
- **An enemy's numbers come from `ENEMY_TYPES`**, scaled by `DIFF()`. Do not
  test for a type by name in the combat code: add a column. A ship or a bomber
  is long, so hits go through `touches`, and the seeker's reach through
  `lockRange`.
- **In the shadow pass `cameraPosition` is the lamp**, 1,500 m off, and three.js
  draws back faces unless a material's `shadowSide` says otherwise. Fade by the
  viewer with `uCamPos`, and give a card that faces the lamp
  `shadowSide = THREE.FrontSide`. The trees had neither and cast no shadow at
  all, and nothing failed; `world.mjs --trees` looks for them in the map.
- **A buffer that is resized by hand must take its depth texture with it**
  (`ScenePass.setSize`). It once kept the old size, and the world went black on
  the first resize with nothing but a WebGL warning to say why.
- `USE_VOLUMETRIC_CLOUDS = false` swaps the raymarched cloud layer for the older
  billboard field, for machines where the march is too expensive.

## Verifying changes

There is one automated check. `node .github/smoke-test.mjs` loads the game in a
headless browser, starts it, and fails on an uncaught exception, a console
error (which is how a shader that will not compile shows up), a WebGL error
(which Chrome logs as a warning, and which is how a draw call the GPU refused
shows up — a feedback loop, say), a failed request (which is how a dead CDN URL
shows up), an overlay that never dismisses (meaning the module did not run to
the end), or a frame too flat or too dark to be the rendered world. It runs on
every push and pull request. Offline, set `SMOKE_VENDOR_DIR` to a local three.js
package directory and `SMOKE_PLAYWRIGHT` to a playwright install; in CI both are
left unset, because fetching the pinned CDN URLs for real is part of what is
being tested.

It is a smoke test, not a test suite. It proves the game still starts and draws.
Twenty more tools in `.github/tools/` go further. They run locally, not in CI,
take the same two environment variables, and exit non-zero on failure; each
takes `--page <file>` to test another copy of the game, which is how a
before/after comparison is done, `--aircraft f22|j36|f47` to fly another of the
player's aircraft (the F-22 is the default), and `--view cockpit` to run from the
cockpit instead of the chase view (`ui-test.mjs`, `views.mjs` and `cockpit.mjs` see to
the view themselves).

- `soak.mjs [--minutes 10] [--pilot bot|person] [--tag name] [--screens]` — a
  bot flies the game at a fixed timestep (lead pursuit, guns, missiles, forced
  crashes, random pauses) with a watchdog after every step: non-finite values,
  pool and voice leaks, audio out of step with the trigger, page errors, and an
  explosion, impact or hit spark refused a particle. Ten game-minutes take
  about a minute. It also reports how close the particle pool came to empty
  and, per emitter, how many particles were requested, dropped and evicted.
  `--mouse` has the person-like pilot fly with the mouse, `--touch` by tilting a phone, and `--level
  cadet|pilot|ace` sets the difficulty.
  `--pilot person` flies the person-like pilot (`person.mjs`: steers by the
  HUD, with a reaction delay and aim noise) instead, and for either pilot it
  reports how hard the game was: time to first kill, gun and missile kills per
  minute, hits per round, missiles fired without a lock, deaths per wave, and
  where the fight was (the jet's altitude: median, 90th percentile, highest,
  time above 5 and 10 km). A fight that has drifted out of the world changes
  every other figure, so look at that row first.
  `--tag` saves those figures; `figures.mjs <tag> <tag>` pools tagged runs and
  sets them side by side with their standard errors, and `track.mjs` checks
  the pilot's tracking against a target flying a straight line.
- `ui-test.mjs [--menus]` — plays through the real UI in real time: overlays,
  keys, pause, focus loss, crash, game over, restart, settings across a reload.
  `--menus` runs only its second page: the screens by keyboard alone, the
  survival record kept however a run is left, and leaving from the cockpit.
- `audio-check.mjs [--render]` — renders the SoundEngine offline and checks the
  mix against the engine, positional audio, Doppler, the enemy engines (heard
  over the player's, a head-on pass, which three are voiced, and their render
  cost against the player's engine), how the cockpit view muffles all but the
  headset, rounds striking metal, earth and water and the enemies' guns (told apart, near
  from far, heard when the sound would arrive, and how many voices a stream of hits
  makes), the limiter, volume, and regressions the audio has actually had.
  `--render` writes WAVs to listen to.
- `gunsight.mjs [--dt 0.0333]` — holds the gun cross on the HUD's lead marker
  against targets flying straight lines at 200–950 m and checks the rounds
  hit; follows every round to check that no round which left with the cue lit
  passes outside the hit radius (the cue is cautious: an unlit shot near the
  edge can still hit), at the cue's edge, at the edge of the round assist's
  cone and against a target flying at the jet; checks every round fired
  through a hard turn passes through the gun cross's point; and checks the aim
  pull brings the cross onto the marker while firing and does nothing with the
  trigger up or the marker outside its cone; and checks the gun's reach
  (`GUN_RANGE`): marker, cue, assist and pull work inside it and stop outside
  it, a round fired from outside it does no harm even to a target closing head-on, rounds
  burn out there, and a missile locks from further. Run it after touching the
  gunsight, the camera or the guns.
- `controls.mjs` — flies the jet with a made-up mouse and gamepad through the
  game loop at 60 and 30 fps: how fast and how cleanly the nose goes to the aim,
  that it holds, stays upright and inside its limits, which device has the stick
  and when it changes hands, every pad and mouse button, the wheel in pixels and
  lines and from a trackpad, and that the keys fly the same with a pad plugged in. Run it after touching the controls.
- `touch.mjs [--part steer|buttons|screen] [--no-render]` — a page that believes it is a phone: the
  tilt worked out from made-up sensor readings in every orientation, what the jet does with it at 60
  and 30 fps, how soon it answers a flick of the wrists and how cleanly it stops, every touch button pressed where it is drawn, the sensor allowed, refused and absent,
  the picture filling the window after a turn that reports the old size, and at fourteen sizes nothing
  over anything else or under a notch. Run it after touching the controls, the HUD's layout or the
  screens, and look at its frames. It knows nothing of a real phone's sensor, browser or GPU.
- `views.mjs [--no-render]` — the cockpit glass's symbols lie on what they stand
  for; the target camera holds the target from every side, never goes through
  the jet or the ground, and moves on when the target dies; the cockpit is seen
  only from inside. Run it after touching the camera or the cockpit, and look at
  its frames.
- `missions.mjs` — flies every mission's rules through the game loop: phases,
  resupply, the guarded ship, winning, losing, medals kept across a reload, a
  retry, the way back to the menu; and an interceptor's missiles in pairs. With `--fly id,id|all --runs 4 [--level ace]
  [--mouse]` the person-like pilot flies them instead, and it reports how often
  they are won, how long they take and what is left. Run the first after
  touching missions, and the second after changing an enemy.
- `airframe.mjs [--part shape|fly|surfaces] [--no-render]` — measures the player's aircraft
  from the triangles drawn: the F-22 against its published length, spans, sweeps, wing
  area and fin cant, and its silhouette from above, the side and the front against
  outlines traced from the US Air Force's three-view drawing; and for every type, that each
  moving surface goes the right way and stays inside its stop, that skins face outward
  (neighbouring triangles wound the same way, a positive volume), that no vertex value is
  NaN (one blacks out the frame), that lamps, plumes, the missile rail and the pilot's eye
  are where the shape is, that it reaches the rates, speed and stores of its row, and that
  each surface answers its key the same at 60 and 30 fps, comes back to rest and is seen to
  move from the chase camera. `surfaces` is the slow part; run it an aircraft at a time.
  Run it after touching a shape or `AIRCRAFT`, and look at its frames.
- `handling.mjs` — holds each control key from rest in the game loop at 60 and
  30 fps and reports the steady rate, the time to 63% of it and to 90°, and the
  overrun after release; fails if the roll is not 90° in about 0.5 s at both.
- `enemy-flight.mjs [--minutes 5] [--fps 60] [--low] [--check]` — samples every
  live enemy every frame while the person-like pilot fights, and reports how
  fast their noses turn, how fast they roll, how hard their speed changes, how
  often their roll reverses (snaps between frames, rocks within 0.5 s), how
  often they avoid terrain and how often the ground rules move them. `--low`
  holds the player within 400 m of the ground, which is the only way the
  terrain code runs. `--check` fails outside the limits in TODO.md's "Enemies
  fly twitchily". Run it at 30 as well as 60 fps, with and without `--low`.
- `flares.mjs [--trials 60] [--fps 60]` — fires missiles both ways, with
  flares and without, and reports how often they hit: an enemy missile at the
  player, who taps C inside 700 m, and the player's at an enemy held flying
  away (evading off, so flares are its only defence). Fails unless flares cut
  the hits and missiles without them mostly hit, and unless a missile fired
  from lock range catches an enemy running at top speed. Run it after touching flares
  or missile guidance.
- `effects.mjs` — renders a frame with and without an effect and counts the
  pixels that differ: smoke from an enemy 1 km off grows with its damage and is
  absent without any; above 3,000 m an enemy shows by its contrail, below 900 m
  it has none, and trails outlast the aircraft and then go; rounds mark land and
  sea where they cross the surface, with the right sound; an explosion is the
  same size at 30 and 60 fps, moves with what blew up, and leaves nothing after
  20 s. Run it after touching the particles, the debris or the contrails, and
  look at its frames.
- `world.mjs [--no-render|--trees]` — the land the GPU draws against
  `terrainRaw`; the hill shadows against a ray through it; trees on the ground
  and in the woods, and a shadow in the shadow map for each one drawn near the
  jet (`--trees` runs only that);
  at every hour the brightest of the sky where the sun or moon is, its glint
  under it, and no hour too dark to fly in; missions flown at their own hour;
  GRAPHICS changing every buffer, across a resize; and the game with
  `USE_VOLUMETRIC_CLOUDS` off. Run it after touching the sky, the light, the
  land, the sea or the clouds, and look at its frame of each hour.
- `battle-damage.mjs [--craft f22,j36,f47,fighter,interceptor,ace,bomber,frigate]` — hits
  each of the player's aircraft and each type of enemy, or those named, with real rounds
  and missiles, and checks that each round's scar is where it met the skin and on that
  side only; that each stage costs parts on the side that has been hit hardest by then, that a falling piece
  put back makes the craft whole, that three shot down at once each keep their own scars, and that a missile always knocks something off; that an
  engine dies and burns; that repairs, a restart and the next enemy to fly the same model
  leave no trace; that no skin is seen from behind, whole or broken; that nothing is
  compiled in mid-fight; and, with the frigate, that a mission's friendly ship shows its
  own. Writes each at five states from four sides to `.github/tools/out/`. All eight take
  about five minutes; run those you touched, and look at them, after touching a model,
  the hit code or the damage code.
- `damage.mjs [--range 1000] [--enemy fighter|interceptor|ace|bomber]` — renders one enemy
  at each damage stage 1 km away in eight views and counts the pixels it changes: fails
  unless a dying enemy marks several times what a fresh one does, and more than a
  crippled one. Then a tail chase at 150–450 m, failing if the smoke hides much
  of the target; and that the stages change where they should and cost parts, a
  fresh enemy trails nothing and smoke does not fade while paused. Writes the
  frames and the four stages close up to `.github/tools/out/`. Run it, and look at them,
  after touching an enemy's model, its smoke or the particle shader.
- `contrails.mjs [--altitude 3000] [--tag name]` — renders an enemy at 3,000 m
  from 1.5 to 15 km, crossing, going away and closing, with sky and with sea
  behind, and counts the pixels the aircraft and its trail each change: fails
  unless the trail is seen from further in every view, and unless an enemy
  that has just spawned shows its trail too. Also that a trail lasts longer the
  higher it is laid and there is none below the floor, that it does not hide
  the target in a tail chase, that a burning enemy leaves none and a killed
  one's stays and tapers off, that no trail still showing is overwritten, and that a restart
  clears them. Run it, and look at its frames, after touching the contrails,
  the sky or where enemies spawn.
- `cockpit.mjs [--tag name]` — checks the cockpit view (V): the toggle, through
  pause, death and restart; that the canopy is clear, crossed once by every pixel
  and drawn the same in any order; that smoke never covers the cockpit's frame;
  that everything behind the HUD's glass is on it and nowhere else, that its
  symbols stay on the world when the pilot's head moves, and the ladder on the
  horizon; that the head moves the same at any frame rate; and how large the text
  is at 1366×625. Run it, and look at its frames, after touching the cockpit, the
  HUD or the order of the post passes.
- `scene.mjs [--tag name]` — a scripted, seeded fight that renders the same
  frames on every run: level flight, then a kill with the particle pool under
  heavy-fight pressure. Run it on two copies of the game with different tags
  and compare the frames in `.github/tools/out/`; they match until the copies
  behave differently. No enemy flies in it, so it shows nothing of how they
  fly: render a real fight for that.
- `indicators.mjs [--no-render]` — places enemies at set offsets from the jet
  (ahead, beside, behind, near and far, eight at once, piles on one bearing,
  both warnings up, the gun ring past the screen's edge) and checks the
  direction indicators round the gun sight: one arc per enemy not already in
  the sight, at its bearing on screen and without mirroring behind the camera,
  coloured and sized by range, and, from what the HUD drew, none touching
  another, a warning's text box or arrow, the wave banner, a kill
  notification, the heading tape, the radar, the corner panels, the gun
  ring's ticks or the screen's edge unless the game reports no room (an arc
  reported on a box, and every count, is drawn after everything else, on
  top). Everything the
  HUD paints after the arcs must lie inside one of the game's keep-out
  rectangles, so a new HUD element drawn after them fails until it is one.
  Each report of no room is checked
  against the radii it could have used, the game's keep-out rectangles must
  cover what they stand for and reach no further past it than their padding,
  and arcs merged into another are counted in a label that is itself checked
  clear of arcs, boxes, the sight, the edge and the other labels (a sweep of bearings behind the camera, ranges, target distances and
  warnings counts how often there is no room); no allocation in the function
  (a heap profile; `--self-test-leak` plants one to prove it is caught, and
  `--self-test-leak-top` one in the drawing of the arcs on top); and
  that the missile warning's arrow and INCOMING's chevron point at the threat
  on screen with the jet banked or inverted. Renders every case at 800×600,
  1366×625 and 1280×720 (and two at 1280×1400 and 640×360) to
  `.github/tools/out/`; look at them after touching the HUD. Its heap check
  reads each layout once, on the page as the cases before it left it: a
  reading over the limit is a real allocation, however intermittent (the
  12.5 B a call some runs once read was a double boxed on return from a
  function V8 sometimes did not inline; TODO.md). With `--view cockpit` it checks
  the same against the text on the HUD's glass, and with `--phone` against a phone's HUD (`--top 24` puts
  a status bar over its top edge); run all three.

Everything below is still on you.

- Drive it headless: Chromium with `--use-angle=swiftshader`, a generated copy
  of `index.html` with the spawn point and camera overridden, screenshot after a
  fixed settle time. It is slow, and it surfaces shader compile errors. A frame
  renders the same every time, but two runs do not reach the same frame unless
  you remove the wall-clock dependencies `scene.mjs` removes (TODO.md,
  "Verifying a change", lists them).
- For any numeric knob — coverage, density, wave amplitude — port the function
  to a CPU script and measure before touching the shader. Guessing at these has
  cost more time than measuring ever has.
- Change one variable per render. An artefact that looks obvious usually is not;
  run the isolation test before the fix, not after the third one fails.
- For simulation changes run `soak.mjs`; for anything a player touches,
  `ui-test.mjs`; for any sound, `audio-check.mjs`, and listen to its renders.
  Set audio levels by measurement, not by ear on one pair of headphones.
- For anything that changes how the game plays, measure it with the
  person-like pilot: eight 15-minute runs before and eight after, compared with
  `figures.mjs`, which gives each group's standard error. Single runs vary too
  much to compare, and four a side has already been misread as a result.

## Notes

- Line numbers drift; search by symbol name.
- No performance figure anywhere in this repo's history comes from real GPU
  hardware. They are all software-rasteriser numbers and do not predict GPU cost.
