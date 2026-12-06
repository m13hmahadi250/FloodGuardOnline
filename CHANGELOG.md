# Changelog

## 1.2.1 — co-op motion, rendering and pause maintenance — 6 December 2026

- Fix packet/frame phase errors in local prediction with a server-authored acknowledgement timestamp; smooth correction offsets without filtering all local movement. Preserve bounded authoritative reconciliation.
- Smooth adaptive snapshot playback, reset its clock after a whole-team outage, and keep passengers/cargo attached to the rendered carrier. Use a separate continuous clock for decorative online animation.
- Apply one coherent network view per rendered frame instead of resetting models to raw authority and then applying a second presentation pose.
- Budget full-world planar reflection refreshes independently of driving frame rate; skip redundant reverse-camera mirror work. Allocate AO, bloom and DOF passes only while enabled and release their resources when disabled.
- Reduce costly optional effects before image resolution, honor the actual display scale, preserve a 0.75 automatic clarity floor, and prevent isolated stalls or repeated old GPU samples from needlessly lowering quality.
- Implement Escape/P pause/resume, focused-menu keyboard navigation, controls release/braking, accessible graphics settings from pause, and clean co-op room exit. Online local pause continues the shared room.
- Add visible network timing instruments alongside rendering diagnostics. Approve the two exact locked dependency install scripts and remove only the obsolete Vercel npm cache variable.
- Bump project/protocol to 1.2.1; deploy both services from this package. Render remains Free, one room, with configurable endpoints/origins. All original assets and missions remain included.
- See [current verification](docs/SMOOTHNESS_VERIFICATION.md), [network measurements](docs/NETWORK_SMOOTHNESS_FIX.md), and [Bangla update instructions](UPDATE_BANGLA.md). No GitHub upload or live cloud deployment performed.

## 1.2.0 — Free-hosting configuration

- Change Render Blueprint from paid compute to Free, one instance and one 2–4-player room.
- Preconfigure the active HTTPS origin `https://floodguardonline.vercel.app` and update setup instructions, examples and free-tier caveats. Preserve Vercel hotfix, all source, assets, dependency lockfile and multiplayer protocol.
- See [Bangla quickstart](FREE_HOSTING_BANGLA.md) and [verification](docs/FREE_HOSTING_VERIFICATION.md). No cloud deployment performed.

## 1.2.0 — Vercel deployment hotfix

- Allow Vercel builds with no multiplayer endpoint; continue rejecting malformed, private, placeholder and insecure configured endpoints.
- Preserve missing-backend connection guidance and expose server settings when no endpoint is configured.
- Update deployment instructions and regression cases for single-player-first deployment. No dependency, protocol, physics, graphics or asset change.
- See [hotfix verification](docs/VERCEL_BUILD_HOTFIX.md) for the actual checks and limitations.

## 1.2.0 — Online cooperation and configurable production release — 6 December 2026

Protocol is now `1.2.0`; deploy matching frontend and backend together. This continues all completed 1.1/1.1.1 work and original assets/missions.

- Server-authored dynamic crew tasks for two, three or four players, flexible volunteering/assignment/acceptance and disconnected-player reassignment; completion is verified against actual mission state.
- Real passenger/nearby-crew supply and rescue interactions at safely stopped vehicles/landings, preserving capacity and duplicate prevention.
- Team communication with 19 validated quick commands, bounded text chat, expiring shared markers, task notifications and shared outcome report.
- Expandable map built on the actual existing survey, teammate/vehicle/objective tracking, headings, roles, distance, pan/zoom/follow and input-safe panel integration.
- Adaptive snapshot interpolation and jitter timing, monotonic playback, bounded input-duration replay and network diagnostics. Real-client tests exercise 50–300 ms simulated RTT, jitter, application-frame omission and reconnection.
- Optional measured-latency regional directory with automatic/manual choice, region-pinned invitations and room-code lookup across configured servers. Matchmaking HTTP attempts have bounded timeouts.
- Production website/backend/origin values are configurable. Invitations follow the current deployment or optional canonical URL; migration to the future website requires hosting environment changes only.
- Preserves the performance/resource fixes listed in 1.1.1 below, including lazy main-menu/legacy-world lifecycle cleanup, frame pacing, adaptive complexity and shared terrain tiles.
- Locked Node 24 deployment, persistent Render Blueprint, Vercel configuration, exact setup/migration instructions and verified complete source ZIP.

Actual checks, software-renderer limits and remaining external hosting/device requirements are recorded in [final verification](docs/FINAL_VERIFICATION.md). No GitHub upload or live deployment was performed.

## 1.1.1 — Production and performance fixes — 6 December 2026

Protocol remains `1.1.0`; this patch continues the finished 1.1 game. See [final verification](docs/FINAL_VERIFICATION.md) for the checks actually executed on this release.

- Pace frames before expensive scene/UI work; preserve elapsed simulation time and independent online input. Stop hidden-tab rendering, neutralize controls, reduce static pause rendering and cap minimap redraws.
- Adapt resolution and optional effect/detail budgets to sustained CPU/GPU load, with delayed recovery and protection against oscillation. Persistent multi-second frames now trigger adaptation instead of repeatedly resetting it. Saved graphics preferences and authoritative physics stay separate.
- Frustum-cull terrain in shared-data tiles while retaining original terrain heights, normals, colours and UVs. Reuse detail index buffers and only draw active wake particles.
- Remove duplicate water normal sampling, cache static impact/debris queries, limit rain buffer uploads, and release reflection framebuffers, owned textures, instancing buffers and optional pass resources.
- Open the opaque main menu without an invisible village renderer or its asset downloads; lazily start the preserved legacy village only for a valid dispatch/checkpoint and dispose it on return. Keep controller menu navigation and recoverable loading errors.
- Pause offscreen/hidden lobby previews; cache preview rig joints. Safely parse malformed stored connection preferences, normalize reconnect endpoint URLs and reject mixed-content/credential URLs.
- Enforce secure public backend configuration on Vercel builds; cache hashed build chunks separately from original unhashed assets. Pin Node.js 24 and separate build dependencies from backend runtime dependencies.
- Add one-instance Render Blueprint, production environment examples and concise VS Code → Render → existing Vercel deployment instructions. No upload/deployment was performed.
- Apply consistent proxy-aware client addressing across HTTP, WebSocket and room limits; validate production origins and expose allowed-origin health responses. Correct backwards-clock rate refill.
- Reduce repeated stale-input work, unchanged room serialization and simulation scratch allocations without changing fixed simulation steps or mission outcomes.


## 1.1.0 — Realism and shared fleet upgrade — 6 December 2026

Application and multiplayer protocol version: `1.1.0`. This release builds on the `f4acf95` / `coop-v1-baseline` checkpoint. It preserves the original six missions, map, source architecture, single-player routes, vehicle families and cooperative simulation. Client and server must be updated together because the physics/schema protocol changed.

### Graphics and environment

- Added a capability-aware rendering layer with optional filmic post-processing, edge antialiasing, contact occlusion, bloom and depth of field, while retaining direct-render fallback.
- Added Low, Medium, High, Ultra, Cinematic, Auto and Custom settings, local persistence, render scale/adaptive resolution, frame limits, and live performance instruments.
- Added Chase, Operator and Overview camera choices, field of view and camera-motion controls.
- Extended the original weather/sky with shared mission-time cloud, wind, rainfall, moisture, lighting and fog response.
- Added pooled rain streaks/impact rings, water rain normals and sediment/foam response, with actual water-geometry and reflection settings.
- Added wet road and embankment detail, puddles, instanced aggregate/reeds, jute sacks, shallow bank driftwood and utility-wire detail while retaining the original route and landing geometry.
- Extended existing homesteads with weathered materials, gutter/downpipe, foundation and porch detail, shutters, hardware, hanging cloth and household objects. Vegetation and cloth respond to shared wind through local shader deformation.

### Vehicles, characters and sound

- Extended the existing truck and trailer with weathered paint, layered wheel/rim details, tread, mechanical fittings, furnished cab, instruments, steering animation, rain-driven wipers, rescue markings and flashing emergency bar.
- Added launch rescue/navigation equipment and maritime mooring/winch/safety fittings, plus a furnished glazed cargo-ship bridge.
- Opened and furnished the original helicopter cockpit/cabin, added mechanical rescue details and navigation lights, and linked main/tail rotor blur to the existing RPM control. Aligned the shared crew seating height with the original cabin floor.
- Improved the existing human rig's clothing, helmets, life jackets, radios, webbing and footwear. Added cached-joint distance-driven gait blending, knee/ankle and arm motion, seated/operator presentation, breathing, blinking and wet-clothing response; existing boarding/patient poses remain available.
- Batched fixed shell and anatomical pieces without merging moving wheel/rotor/joint controls. Low object detail can hide optional fittings. Shared procedural microtextures are protected from individual avatar/preview disposal.
- Added nearby operated-vehicle spatial engine mixing, smoothed RPM/load response, rain/wind mix, delayed thunder, surface footsteps and interface cues. Added an Interface channel alongside Vehicle, Environment, Effects and Music, with cleanup of audio loops and queued events.

### Shared simulation and original fleet choices

- Added server-owned deterministic environment configuration and sampling, shared by prediction and presentation.
- Extended the original vehicle model with cargo/crew mass, wet and muddy surface response, payload-sensitive acceleration/braking, bounded grip/slip and gear/RPM telemetry, marine load/draft/trim response, and helicopter weather/load response.
- Improved the original gantry's variable-length pendulum damping and travel-bound stability while retaining its attachment, support and interaction rules.
- Added delta-encoded dynamics telemetry and time-advancing prediction/replay without mutating received authoritative snapshots.
- Added all original garage choices to online room creation and host settings: Riverline flatbed, Rapid-response carrier, Six-wheel heavy haul, Open rescue launch, Canopy ambulance and Inflatable patrol RIB.
- Made the selected fleet visible to guests and reset crew readiness when the host changes it. Partial settings updates preserve omitted values so rapid independent changes do not overwrite one another.
- Adjusted the added lightbar, fenders and labels around the original carrier roof and RIB pontoons without replacing original option groups or anchors.
- Added authoritative on-foot jump input/state replication. Keyboard Space and standard-gamepad B request a foot jump; braking, pause neutralization and helicopter climb remain separate contexts.
- Allowed host removal of an offline reserved player through the public reconnection cancellation API, retaining normal cleanup and authority checks.

### Release evidence and boundaries

The [comparison gallery](docs/visual-comparison/index.html) contains actual baseline/upgraded game captures. [docs/MODEL_BUDGETS.json](docs/MODEL_BUDGETS.json) records a scoped headless constructor inventory; it is not a GPU/FPS benchmark. Executed verification, fixtures, runtime qualifications and remaining issues are recorded separately in [TEST_REPORT.md](TEST_REPORT.md) and [KNOWN_ISSUES.md](KNOWN_ISSUES.md).

Original bundled assets and license notices are retained. New detail consists of locally authored procedural geometry, textures, shaders and synthesized sound/mixing; no additional external model or media collection was integrated. The existing Three.js/WebGL/custom-physics stack remains. This release does not claim motion capture, CFD/volumetric fluids, cloth or ragdoll simulation, WebGPU rendering, a full rigid-body wheel/suspension solver, or manufacturer-validated dynamics. It supplies source and deployment configuration; it does not provision a public server.

## 1.0.0 — Online co-op source release — 6 December 2026

The following entry records the earlier release. Its online fleet and foot-jump exclusions are superseded by version 1.1.0 above; its measurements and validation statements describe that earlier checkpoint.

Protocol version: `1.0.0`. This release extends the supplied Flood Guard project with a dedicated Colyseus server and shared two- to four-player expedition gameplay.

### Original project retained

The project remains TypeScript, Vite, React and Three.js. Its existing expedition scene, Bangladesh river/road environment, assets, vehicle meshes, character rigs, water/weather effects, camera systems and single-player entry points remain in use. Online play opens the existing expedition renderer through a network adapter.

All six original mission definitions remain in `src/levels.ts`, including their supplies, inspections, time limits, specialist vehicle requirements and objectives. The original three truck and three rescue-boat choices remain available in the single-player motor pool. Online rooms use the original default truck and open launch, with mission-dependent bed/axle/scale differences. Detailed parity and the remaining online differences are documented in [docs/PHYSICS_PARITY.md](docs/PHYSICS_PARITY.md).

### Added: multiplayer entry and lobby

- Online co-op entry from the original menu and the `#multiplayer` route.
- Private/public rooms for two, three or four players, with generated `FLOOD-XXXXXX` codes, invitation links and public quick matching.
- Guest nicknames, four appearances, distinct crew colors and preferred driver/ferry/crane/rescue/pilot roles.
- Shared roster, host indicator, selected mission briefing, ready checks, connection status and readable errors.
- Host mission/capacity/visibility settings, connected-player removal and start/restart controls.
- Start validation requiring at least two connected players and every roster member ready. Changing lobby settings clears readiness.
- Configurable server address, with a per-tab override for local/LAN testing.

### Added: authoritative cooperative expedition

- Dedicated Colyseus room authority independent of any player's browser.
- Renderer-independent world simulation for the six supplied missions, including the convoy, ferry gates and mooring, two-stage crane lifts, cargo/equipment delivery, rescue manifests, shelter/clinic handovers, ship and helicopter operations.
- Server-owned vehicle movement, collisions, traffic, cargo positions, damage, mission timer, stages and final outcome.
- Exclusive operator ownership, separate driver/passenger seats, vehicle transfers, on-foot crew movement and contextual held interactions.
- Server validation for proximity, stage, equipment, stopped/aligned state, ownership and capacity; duplicate-safe rescue progression.
- Coordinated player characters using the original rigs, with colors, nameplates, minimap markers, team HUD, vehicle/role information and quick-chat location markers.
- Local pause/input neutralization while the rest of the team continues. Multiplayer does not write into the original single-player checkpoint store.

### Added: synchronization and connection recovery

- Fixed 30 Hz room updates, 120 Hz internal physics substeps, 20 Hz state patches and 30 Hz control transmission.
- Shared movement functions for local prediction, authoritative acknowledgements, pending-input replay and smoothed corrections.
- Buffered remote interpolation for players, vehicles, cargo, crane and harbour traffic.
- Separate schema maps for moving entities and a discrete mission JSON document, avoiding retransmission of that document on movement-only updates.
- Application latency/heartbeat reporting and transport liveness checks.
- Default 30-second reconnect reservations, SDK retry handling and same-tab session restoration.
- Input clearing and ownership release on drop; safe prior-seat recovery for the returning reserved session, including an airborne helicopter pilot. A teammate's claimed controls are not taken away.
- Host migration, expired-seat cleanup, inactive-lobby expiry and graceful server restart notification.

### Added: server configuration and deployment files

- Current Colyseus core `0.18.30`, SDK `0.18.10`, schema `5.0.52` and WebSocket transport `0.18.5`, with locked npm dependencies.
- HTTP/WebSocket entry point, `/health`, exact browser-origin checks, request/payload limits, per-client action/chat limits and strict message validation.
- Environment-based addresses, room limits and reconnection/idle timing.
- Server build/start/dev scripts, combined frontend/backend development startup, Node.js 24 engine requirement and Windows co-op launcher.
- Multi-stage Dockerfile, unprivileged runtime user, Compose service, healthchecks, graceful stop and restart-on-exit configuration.
- Local/LAN playing instructions, architecture documentation and deployment instructions for a static Vercel frontend plus a dedicated Docker/Railway server.

### Fixes found during implementation

- Enforced HTTP origin and payload guards around the complete Colyseus matchmaking handler.
- Prevented conflicting driver claims, stale input reuse and duplicate mission interactions.
- Assigned distinct colors when joining clients requested the same palette color.
- Kept movement, cargo, crane and traffic out of the discrete mission JSON to reduce repeated payloads.
- Ensured periodic heartbeats do not keep an otherwise inactive lobby alive forever.
- Restored a reconnecting pilot's safe vehicle seat so an unattended airborne helicopter does not become permanently inaccessible.
- Kept online rendered truck/launch selection consistent with the authoritative default fleet while retaining the single-player motor pool.
- Separated single-player save behavior and local debug mutation paths from online authority.

### Verification added

The repository includes automated simulation, real HTTP/WebSocket and rendered-browser tests. The simulation checks original mission rules and input-driven road, ferry, crane and river segments. Real network cases cover two, three and four clients, ownership, movement, restart, 150 ms simulated round-trip delay, reconnection, host migration, validation, cleanup and shared cargo/rescue completion.

Browser checks verified the lobby flows, six original single-player mission loading/briefing/fleet/driving smoke paths, and a real two-browser expedition with synchronized driving and restart. The four-rendered-client rescue scenario has its own verification result in the final [TEST_REPORT.md](TEST_REPORT.md); it must not be inferred from the separate four-SDK-client network test.

Some interaction tests use explicitly identified server-side checkpoint fixtures. They do not add teleport or mission-completion commands to the production protocol. The test report distinguishes input-driven segments, checkpoint fixtures and rendered-browser evidence.

The measured four-client local bandwidth/tick sample is retained in [docs/NETWORK_BENCHMARK_BASELINE.json](docs/NETWORK_BENCHMARK_BASELINE.json). It reports approximately 4.1 KB/s per client while idle with moving traffic and 5.2 KB/s while driving, excluding initial state and transport overhead. It is a short local sample, not a production load or graphics benchmark.

### Release boundaries

This is a source release with setup and deployment configuration. No public server, hosting account or domain has been provisioned. Rooms are in memory in one server process. Online fleet selection, networked foot-jump and the original animated truck-fall sequence are not implemented; the original single-player versions remain. See [KNOWN_ISSUES.md](KNOWN_ISSUES.md) for specific behavior and verification limits.

### Final input and rendering verification fixes

- Moved control refresh to a render-independent timer with live key/HUD state and fresh continuous gamepad sampling; slow graphics no longer interrupt a held action.
- Prevented overlapping nearby nameplates while retaining all crew models, colors and roster entries.
- Passed the final four-rendered-browser supply/rescue/victory scenario and the original single-player checkpoint/settings reload regression. Detailed fixture and software-rendering limits are in `TEST_REPORT.md`.
