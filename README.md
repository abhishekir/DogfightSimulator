# Sky Strike

A fighter jet dogfight simulator that runs in a browser tab. One HTML file, no
build, no install — open it and you are airborne over an archipelago with
hostiles inbound.

The goal is a game that looks like a modern flight sim and plays like an arcade
one: **convincing enough to be worth looking at, immediate enough to be worth
playing.** Those two things pull against each other, and most decisions in this
codebase are a judgement about where the line sits.

---

## Play

Open `index.html` in any WebGL2 browser and pick a mission, or SURVIVAL. Fly
with the keyboard, the mouse, a gamepad or a phone: whichever you last touched has
the stick, and the prompts follow it.

| | Keyboard | Mouse | Gamepad |
|---|---|---|---|
| Nose down / up | `↑` / `↓`, as a stick: push forward to dive | Point where to fly | Left stick |
| Roll | `←` / `→` | (follows) | Left stick |
| Yaw | `A` / `D` | (follows) | `LB` / `RB` |
| Throttle | `W` / `S` | Wheel | `RT` / `LT` |
| Cannon | `Space` | Left button | `A` |
| Lock and fire a missile (hold) | `F` | Right button | `X` |
| Flares, against a missile | `C` | Middle button | `B` |
| Camera on the target | `T` | | `Y` |
| Next target | `Tab` | | D-pad right |
| Look round | | | Right stick |
| Cockpit / outside | `V` | | Right stick press |
| Volume, mute, pause | `−` / `+`, `M`, `Esc` | | Start |

**On a phone.** Hold it sideways, tap a mission and allow the motion sensor. Tilt
to steer, as if the phone were the wing: how you hold it as the flight starts is
straight ahead, and LEVEL sets that again. The slider on the left is the throttle
and the buttons on the right are the weapons. With no sensor, or STEERING on THUMB,
drag anywhere empty instead. Android goes full screen by itself. An iPhone's
browsers do not let a page do that: choose "Add to Home Screen" in the Share menu
and open it from there, and there are no browser bars.

The start and pause screens set the difficulty (Cadet, Pilot, Ace), the view,
mouse flying, its speed and which way is up, the time of day (each mission has
its own unless you pick one) and how much the picture costs (GRAPHICS: AUTO drops
to FAST if the first seconds of a flight run slowly); all of it is remembered.

**Missions.** Six, in any order: clear a patrol, keep bombers off a frigate,
meet interceptors, sink two enemy frigates, hold off a bomber stream, and fight
the black squadron. Each is flown in phases and earns bronze for
finishing it, and silver or gold for doing it in time and for the state you (or
the ship you guard) come back in.

**Survival.** Waves of hostiles, each larger and flown better than the last, up
to ten at a time. Clearing one restores 25 hull and refills the rack; each kill
returns two missiles, up to twelve.

**Who you meet.** *Fighters* turn and use the gun. *Interceptors* are faster,
turn badly, and fire missiles in pairs from long range. *Bombers* are big and
slow and shoot back. *Frigates* have a turret and missiles that cannot see you
under 40 m. *Aces* do everything better, in black.

Missile lock takes 1.5 s inside a forward cone, within 2,000 m (2,500 m for a
bomber, 3,000 m for a ship), twice as far as the cannon's 1,000 m; the seeker
growls as it acquires and settles into a steady tone on lock, and a missile leaves
only on a lock. The count and the seeker's state are in the flight-data panel,
bottom left, or on the glass in the cockpit.

---

## What this project is trying to be

### 1. It should look like a real aircraft over real terrain

Not photoreal — that is not available in a single file with no assets — but
**physically motivated**, so the eye accepts it. In practice that means
preferring a model with a reason behind it over a value that happened to look
fine in one screenshot:

- Ocean waves are Gerstner/trochoidal with deep-water dispersion, and whitecaps
  are driven by the wave Jacobian — foam appears where the surface actually
  compresses, not where a noise threshold says so.
- The sun's specular is normalised for a finite solar disc rather than a point,
  which is what stops a calm sea turning into a white hole.
- Clouds are raymarched and lit by the sun, the sky dome *and* bounce off the
  sunlit sea, because a cloud lit only by the sun has a black underside — and
  the underside is the side you fly under all day.
- Aerial perspective is one shared model injected into every material, so sea,
  land, aircraft and cloud all recede into the same atmosphere.

The same standard applies to the aircraft. They are continuous skins over fuselage
cross-sections and aerofoils rather than stacked primitives, and the parts are
meant to read as **one object**: wing roots pass through the fuselage, the canopy
fairs into a spine running aft, the nozzles sit between the tail booms. A fighter
that looks like a kit of parts flying in formation is a bug here, not a style.

### 2. It should be satisfying to fly and to fight

The flight model is deliberately not a study sim. Throttle sets speed directly,
there is no fuel, no trim, no departure from controlled flight. What it *does*
owe the player:

- **Weight.** Control inputs build rates and decay; the aircraft does not snap
  to a new attitude. G is computed and shown, and a damaged aircraft responds
  more sluggishly.
- **Readability.** You should always know where the enemy is, whether you are
  being shot at, and how close the lock is. The radar, threat warning and lock
  tone exist for that. How badly an enemy is hurt shows on the enemy: holes, then
  a lost wingtip, then a burning wreck trailing black smoke you can see from 1 km.
  Above the clouds, contrails give everyone away from beyond the radar's range.
- **Feedback.** Hits, kills, gunfire, damage and speed should be felt —
  screen shake, hit flash, FOV pulse with throttle, tracers that read at range.
- **Pace.** Waves ramp; the loop is engage, kill, breathe, repeat. Downtime is
  the enemy of the loop.

### 3. It should stay one file

No build step, no package manager, no binary assets. Every texture, noise field
and sound is generated procedurally at load. This is a hard constraint, not a
preference — it is why the whole thing can be opened, read, bisected and shared
as a single artefact.

---

## What is built

| System | State |
|---|---|
| Ocean | Gerstner waves, Jacobian whitecaps, sphere-light specular, planar reflections, shoreline surf |
| Atmosphere | One scattering model for the sky, the haze and the light, at six hours from dawn to moonlit night |
| Terrain | Procedural archipelago with eroded gullies and ridges, drawn to 40 km, hill shadows, per-pixel grass, rock, scree, snow and sand, woods of lit trees |
| Clouds | Raymarched cumulus from 1,500 to at most 3,000 m built up over several frames, high cirrus, one field driving clouds, ground shadows and sea reflections |
| Aircraft and ships | Three to fly — an F-22 with its outline measured off a US Air Force drawing and its published dimensions, and the J-36 and F-47 as far as they are known — each with control surfaces that move and its own handling; against them a hostile tailless canard delta, twin-engined interceptor, four-engined bomber — and a frigate; raymarched afterburner plumes with shock diamonds. All of them are scarred where they are hit, and lose wingtips, fins, engines, masts and guns as it gets worse |
| Views | Chase, a camera that holds a target, and a cockpit you can look round in: clear canopy, flight symbols on its glass that stay on the world behind it, working displays, everything outside heard muffled |
| Missions | Six, in phases, with medals, beside the endless waves; three difficulties |
| Combat | M61-style rotary cannon (100 rounds/s), lock-on missiles, five kinds of enemy, 8 at once, radar, threat warning |
| Effects | Lit smoke, fireballs that cool into their own soot, aircraft that come apart, smoke graded by damage and drawn from where the craft is broken, contrails that are longer the higher they are laid, dust and splashes where rounds land |
| Audio | Procedural Web Audio — positional (HRTF, distance, Doppler), mixed through buses and a limiter: jet engine, rotary cannon, infrared seeker tones, missile motors, enemy engines and gunfire, rounds striking metal, earth and water when they would be heard, explosions with terrain echo |

The sound levels were set by offline measurement, not by ear; `TODO.md` has
the numbers and how to re-measure them.

---

## Reviewing this project

If you are reviewing a change here — human or agent — this is what matters, in
roughly this order.

### Does it break the illusion?

Rendering bugs in this project have almost never been crashes. They have been
things that quietly say "computer graphics": aliasing that flickers as you
move, banding across a gradient, a seam where two surfaces meet, a shape that
is subtly axis-aligned, a sky that washes to flat grey at altitude, a cloud
that reads as a cotton ball or a flat-topped slab. **Look at the output, not
just the diff.** A change that compiles and reads correctly can still be wrong
in a way only a screenshot reveals.

### Is the value justified, or did someone guess?

Numeric constants in shaders are where this codebase has wasted the most time.
The standard is: if a knob controls something measurable — cloud coverage,
wave amplitude, density, a threshold — it should have been measured, not
eyeballed. Porting the function to a CPU script and sampling its distribution
takes a minute and settles arguments that screenshots cannot.

### Physically motivated, or a fudge that happens to look right?

A fudge is acceptable when it is labelled as one and the reason is given. What
is not acceptable is a magic multiplier with no comment, because the next
person cannot tell whether it is load-bearing.

### Correctness traps this codebase has actually hit

These are real defects that shipped here, and they are worth checking for
specifically:

- **Shared mutable state across entities.** A glow material written each frame
  from the player's throttle was also assigned to every enemy — so all of them
  pulsed in time with the player's engine. Materials, geometries and vectors
  that look like constants are often shared.
- **Frame-rate dependence.** `lerp(a, b, k * dt)` is not frame-rate
  independent, and diverges outright once `k * dt` exceeds 2 — which one slow
  frame is enough to trigger. Use `smoothT(k, dt)`.
- **Resolution and pixel ratio.** Post-process buffers, FXAA's resolution
  uniform and any screen-space LOD term all have to agree, at startup *and*
  after a resize, at every device pixel ratio. One of these was silently
  squared on HiDPI displays and self-corrected on the first resize.
- **Implicit derivatives inside a loop.** Sampling a texture with implicit LOD
  from a raymarch loop variable gives a meaningless mip level that jumps
  between quads. Use `textureLod`.
- **Geometry that is open where it should be closed.** Lofted surfaces are
  tubes; an uncapped end is a hole straight through the model under back-face
  culling.

### Performance claims

Be sceptical of any performance number in this repository. **None of them come
from real GPU hardware** — they are all software-rasteriser measurements, which
do not predict GPU cost for ALU-heavy work like the cloud raymarch. A change
justified on performance grounds should say how it was measured.

### Scope

Does the change respect the single-file constraint? Does it add a second
atmosphere model, a second cloud field, a second particle pool, where one
already exists? Duplicated systems drift apart and the scene stops agreeing
with itself.

---

## Where to go next

- **`CLAUDE.md`** — constraints, invariants that are easy to break by accident,
  and how to verify a change without a test suite.
- **`TODO.md`** — the roadmap as ranked tasks (P1–P4), each saying what
  already exists, what is actually missing, and what done looks like; then a
  reference section on how the sound engine, the effects and the particle pool
  work.

Built with [Three.js](https://threejs.org) r163.
