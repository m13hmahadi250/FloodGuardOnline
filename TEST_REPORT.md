# Flood Guard 1.1 — implementation and verification report

> Historical v1.1 report. For the final 1.2.0 source and current checks, read [docs/FINAL_VERIFICATION.md](docs/FINAL_VERIFICATION.md). Prior observations below are not re-labelled as current benchmark results.

**Verification date: 6 December 2026, Asia/Dhaka.** This report covers the upgraded supplied project, not a replacement demo. It distinguishes automated simulation, actual network clients, rendered browsers, screenshots and external work that has not been performed. The earlier co-op report is retained separately in [docs/COOP_BASELINE_TEST_REPORT.md](docs/COOP_BASELINE_TEST_REPORT.md).

## Result summary

| Gate | Observed result | Scope |
| --- | --- | --- |
| Frontend and strict backend TypeScript | PASS | Both project configurations compile. |
| Production frontend and server build | PASS | Vite production output and compiled Node server entry point. |
| Project-wide Node tests | **90 passed, 0 failed, 0 skipped** | Gameplay, real HTTP/WebSocket networking, prediction/input, gamepad, physics/weather, fleet/jump, graphics budgets/world detail and human gait. |
| Graphics browser suite | **4/4 passed** | Actual Auto/High/Ultra/Cinematic rendering, AO/reflections/DOF, meaningful water LOD, settings migration/persistence, direct fallback and Operator camera. |
| Existing gameplay/lobby browser specifications | **7 distinct specifications passed across the final runs** | All six single-player missions, checkpoint/settings reload, lobby/mobile/fleet/host flows, two rendered clients driving/restarting with different presets, and four rendered clients delivering supplies/rescuing NPCs to shared victory. |
| Independent clean installation/build | PASS | Physical source copy, own dependencies, `npm ci --offline` installed 170 packages; both typechecks/builds passed. |
| Clean-copy compiled production server | PASS | Two real clients, protocol 1.1, origin checks, selected truck 2/boat 1, shared driving and stopping; 2.915161 m travelled and 0 m final client discrepancy. |
| Original mission/asset preservation | PASS | All 230 original source/asset/config files retained; 203 byte-identical, 27 intentionally modified; all 153 original raw asset/licence files and the six mission definitions byte-identical. |

There are **11 distinct browser specifications** in the delivered suite. The Node total includes parent and nested network cases as counted by Node; it does not represent 90 complete mission playthroughs. Browser results were collected in serial runs to avoid competing software-rendered worlds outside each test's intended workload.

## What changed in this release

The working 1.0 co-op checkpoint already had authoritative 2–4 player rooms and shared expedition gameplay. This release adds the actual graphics, materials, environment, vehicle, character, sound, camera and physics work described in [GRAPHICS_ARCHITECTURE.md](GRAPHICS_ARCHITECTURE.md), [PHYSICS_ARCHITECTURE.md](PHYSICS_ARCHITECTURE.md) and [CHANGELOG.md](CHANGELOG.md).

Online rooms now select every original truck/boat variant, including authoritative handling/draft and the ambulance stretcher bay. Explicit on-foot jump is replicated with support, headroom, landing and held-key checks. The host can also remove a disconnected reserved seat and invalidate its reconnect token. Weather/time and bounded vehicle-response telemetry are shared; visual preferences cannot change mission physics or permissions.

The graphics work is implemented in the existing Three.js renderer: optional AO/bloom/DOF/colour processing, genuine water/detail/resolution budgets, weather-linked materials and particles, new construction/roadside detail, vehicle interiors/fittings/wear, improved original human rigs and gait, Operator/Overview cameras, sound buses/spatial engines and actual loading/performance indicators. Added artwork is procedural source code and textures, not an unperformed external-model acquisition. [UPGRADE_STATUS.md](UPGRADE_STATUS.md) records the remaining fidelity boundaries.

## Repeatable commands and environment

From the extracted project root, with Node.js 24:

```sh
npm ci
npm run check
npx playwright install chromium
npm run test:browser
```

`check` type-checks both targets, builds frontend/server and runs the Node tests. Playwright starts the actual Vite frontend and Colyseus backend. Its default rescue scenario uses four independent rendered browser contexts; `FLOOD_TEST_RENDERED_CLIENTS=2` is an explicitly named constrained-CI alternative that was **not** used for the reported four-browser result.

The execution environment used Node.js 24.22.3, npm 11.19.1, Three.js 0.187.0, Vite 8.3.8 and Chromium 158.0.8127.0 with ANGLE/SwiftShader software WebGL. The ordinary Playwright browser download was unavailable through the environment's proxy, so verification used a temporary external Chromium runtime via the included executable/arguments overrides. That temporary browser and its dependencies are not included in the release ZIP. Normal installations should install Playwright's supported browser normally.

## Node test coverage

| File | Reported cases | Meaningful coverage |
| --- | ---: | --- |
| `tests/gameplay.test.ts` | 28 | Original road navigation, ferry walking/helm/gates/mooring, both physical crane lifts in all six missions, river navigation for each mission, original objective outcomes, exclusive controls/seats, capacity, interrupted actions, failures and specialist ship/helicopter paths. |
| `tests/network.test.ts` | 11 including parent | Actual health/matchmaking/WebSocket transport, protocol/origin/identity validation, 2/3/4 clients, public/private rooms, host permissions/readiness, 150 ms simulated RTT, motion, shared results/restart, disconnect/reconnect/token replay, expiry and shutdown. |
| `tests/prediction.test.ts` | 5 | Angle interpolation, bounded snapshot buffer, prediction retaining authoritative facts, current foot/interaction presentation, held controls and releases transmitted without render updates. |
| `tests/liveGamepad.test.ts` | 4 | Fresh continuous gamepad state, axis/button conventions, releases and safe polling behavior. |
| `tests/physics-realism.test.ts` | 14 including nested case | Deterministic weather/config serialization, bounded waves/moisture/wind, surface traction and stopping, payload/marine response, helicopter load/wind/zero-wind behavior, crane stability, advancing prediction time, cabin anchors, real-client telemetry and disconnected-seat removal. |
| `tests/fleet-jump.test.ts` | 10 | All original variant coefficients, draft/shoal differences, ambulance capacity, jump apex/landing/held latch, stair/roof/support safety, boarding/disconnect, immutable prediction, partial host settings, readiness and real two-client replication/restart. |
| `tests/graphicsQuality.test.ts` | 5 | Invalid settings, numeric limits, legacy Custom normalization, capability-aware budgets and stripping gameplay fields from presentation options. |
| `tests/worldVisuals.test.ts` | 10 | Real water geometry/disposal/reflection separation, auxiliary-pass mirror protection, road/bypass/debris exclusions in all six missions, actual population/material controls, deterministic rain/ripples and cleanup. |
| `tests/humanMotion.test.ts` | 3 | Distance/cadence stability at 30 versus 144 updates per second, smooth stopping and bounded invalid/stalled updates. |

### Mission fixture boundary

Selected objective tests place a **server-only test instance** at a checkpoint or destination to isolate a rule. Ship/heli objective tests place their specialist vehicle at an anchorage, roof or clinic before exercising the real timed interactions. Dedicated road, ferry, crane and boat-route cases drive their tested sections using actual inputs. No production multiplayer message accepts fixture positions, cargo grants or mission completion. These tests do not establish complete input-only human playthroughs of all six missions.

## Rendered browser coverage

### Lobby and shared fleet

The three lobby specifications passed: original-menu entry, nickname/code validation, 390-pixel layout without horizontal overflow, public matching that excludes private rooms, four independent identities, role/appearance/colour selection, all six missions, host migration/removal and readiness invalidation. New assertions verify exact original truck/boat names, selected variants at creation, authoritative guest values, disabled guest controls and readiness reset after a fleet change.

### Two rendered expeditions with different quality settings

Two real browser contexts entered the original expedition with **truck 2 / boat 1**, one using Low and the other Medium. Both selected the correct mutually exclusive original body groups and heavy-truck third axle. Keyboard input moved one authoritative truck; host/guest mission facts and positions agreed; the observer's displayed mesh converged within the unchanged one-metre tolerance; both restarted into the same round. The multiplayer debug interface remained read-only and the original mutable single-player debug API was absent.

The first run found a test-observation race: it compared a newly received stopped truck snapshot with a stale software-rendered mesh. The trace showed identical host/guest authority while the guest display was still behind. The corrected assertion reads authority and mesh together and waits, for at most 30 seconds, for an actual stopped rendered frame. It retains the original **1 m render tolerance** and separate **0.5 m host/guest tolerance**; it never calls the adapter or applies state itself. The targeted rerun passed in approximately one minute. The other six browser specifications also passed, giving seven distinct passing gameplay/lobby specifications across those runs.

### Four rendered clients, cargo, NPCs and victory

The default four-browser rescue scenario passed in approximately **1.6 minutes**. All four crew were rendered browser contexts, not SDK-only substitutes. A labelled server-side mission 2 landing fixture established the checkpoint, then normal held interaction/brake inputs delivered lifejackets, boarded the original family meshes, delivered dry food and produced the same successful result in all four browsers. The test checked original NPC parenting and the same sheltered IDs on every observer. No page-error events were recorded.

Actual images are retained as `docs/visual-comparison/shared-loaded-launch.png` and `shared-rescue-victory.png`. The run's tiny software-render sample is in [docs/COOP_RENDER_BENCHMARK_V11.json](docs/COOP_RENDER_BENCHMARK_V11.json): **4 intervals in 6.0084 seconds, about 0.666 FPS** on one observed view while all four scenes shared the host. This is poor software-renderer performance, not a consumer-device playability claim. Network input refresh remains independent of rendered frames.

### Single player

All six original missions passed browser smoke checks for briefing, three truck/three boat options and deterministic vehicle stepping. The original checkpoint restored mission stage and cargo/NPC state after a page reload; the selected Custom graphics setting survived. These are loading/motion/save regressions, not manual completion of all six expeditions.

### New graphics integration

The four graphics specifications passed serially in a single 640 × 480 browser context:

- Auto detected software graphics, selected Low and loaded the expedition assets.
- High, Ultra and Cinematic compiled and rendered the AO/reflection paths; Cinematic was also tested with optional depth of field enabled. No shader, WebGL, page or captured asset errors were recorded.
- A controlled comparison disabled reflections for both samples and changed water tessellation. Total pipeline triangles fell by **207,360**, while the paused mission state stayed identical. This verifies an actual geometry change, not only a changed setting label.
- Custom settings persisted, direct rendering remained operational, Operator view entered the truck cab, and malformed legacy/v2 records recovered to bounded valid settings.

Raw 8–9-frame windows, renderer identity, exact options, counters and limitations are in [docs/RENDER_BENCHMARK.json](docs/RENDER_BENCHMARK.json). The short advanced software-renderer samples were about 1–3 FPS. They establish functioning rendering paths and bounded controls; they do not establish a stable hardware FPS improvement.

## Clean installation and compiled production server

An independent physical source copy started without `node_modules`, build outputs, dependency symlinks, Git metadata or a real `.env`. `npm ci --offline` installed its own 170 locked packages. Its frontend and strict server typechecks, Vite build and server bundle passed. The final presentation CSS was synchronized and its build was repeated. Active source/config files were compared with the validated copy.

The copy's compiled `server-dist/index.mjs` was then imported directly under `NODE_ENV=production`, without a TypeScript loader, with an explicit allowed origin. Health reported protocol **1.1.0**; an unlisted origin received HTTP **403**. Two real SDK clients created/joined a private room with **truck 2 / boat 1**, readied and started. Ordinary sequenced throttle/brake input moved the truck **2.915161 m**, stopped it and left both clients at exactly the same final coordinates. No server errors were recorded; clients and server were closed cleanly. See [docs/COMPILED_SERVER_SMOKE.json](docs/COMPILED_SERVER_SMOKE.json).

This validates the compiled source release. It is not a Docker image execution, deployed cloud service, public DNS/TLS or internet reachability test.

## Visual comparison and preservation

The [before/after gallery](docs/visual-comparison/index.html) pairs actual baseline and upgraded captures of the truck/road, village waterfront, ferry/crane, rescue launch and helicopter. Both sides use 1280 × 800, High quality, device scale 1 and matching fixed cameras. HUD overlays are hidden for artwork inspection. The captures occur in separate runs, so loading, animation and weather phase can differ. The launch view uses the original single-player stage debug fixture. None of these images is generated concept art or proof of a complete mission playthrough.

The baseline is `f4acf95` / `coop-v1-baseline`. Original-project preservation was compared independently against `ee9ec6e`: all **230** original source/asset/config files remain; **203** are byte-identical and **27** contain deliberate launcher, material/model, renderer, sound, save/settings, dependency, documentation or deployment changes. All **153** original raw assets/licences remain byte-identical, as does `src/levels.ts` with all six mission definitions. The original ZIP also included generated `dist` output; source builds replace that generated output rather than duplicating it in the source archive. File-level evidence is in [docs/SOURCE_PRESERVATION.json](docs/SOURCE_PRESERVATION.json).

## Fixes identified during integration

- Corrected shared prediction time progression and prevented prediction from mutating authoritative snapshots.
- Preserved partial host fleet settings during rapid changes, synchronized original option groups and variant fittings, and used the selected boat's draft for crew/vehicle presentation.
- Kept foot jump distinct from brake/pause/stale safety input and enforced support/headroom/landing/reconnect constraints.
- Cancelled reserved reconnect sessions when removed by the host.
- Protected planar water colour reflection during AO/DOF normal/depth passes and reduced AO buffer allocation to actual half resolution.
- Fixed a black-sky region found in the real mission-4 comparison capture: the procedural sky now ignores camera translation, so a distant camera, inset or reflection cannot leave its finite helper sphere. The affected rainy scene captures were repeated after the fix.
- Migrated deprecated HDR/shadow APIs, bounded render dimensions, disposed optional pass resources and closed GPU timer queries.
- Preserved shared procedural textures when removing a preview/avatar.
- Aligned Operator view with the rendered vehicle/seat, including trim and the helicopter's moving body; retained original player movement and look controls.
- Cancelled old loading-indicator hide timers on a new asset batch and reload a BFCache-restored document whose rendering/audio/network resources were released.
- Avoided overlap of the new weather widget with compact co-op controls. Restored graphics preference ownership when an explicit main-menu preset is selected.

The lifecycle, camera and UI fixes also received source review and a clean final build. They are not presented as a comprehensive BFCache, device or audio-hardware certification.

## Performance and remaining verification limits

[PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md) contains the actual renderer windows, controlled geometry reduction, before/after model inventory and local network/tick sample. The vehicle batch inventory shows fewer fixed mesh objects but more triangles; it does not prove an FPS gain. The preserved network sample was taken after the realism layer and before final fleet/jump completion and is explicitly labelled as such. No 60 FPS, capacity, WAN latency or hardware-memory result is invented.

No public deployment, real WAN session, four-human completion of all six missions, multi-hour soak, consumer-GPU benchmark, physical mobile/gamepad/audio-output check, Safari/Firefox hardware matrix or cloud/Docker provisioning has been performed. Rooms remain in memory in one server process. Every supplied mission has trailers disabled. Fidelity and gameplay differences are fully recorded in [KNOWN_ISSUES.md](KNOWN_ISSUES.md) and [UPGRADE_STATUS.md](UPGRADE_STATUS.md).
