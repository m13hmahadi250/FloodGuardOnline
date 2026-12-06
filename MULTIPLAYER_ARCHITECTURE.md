# Multiplayer architecture

Flood Guard now runs its existing expedition renderer against a dedicated authoritative Colyseus simulation for two to four players. The room creator moderates the lobby; the dedicated server owns movement, vehicle claims, cargo, rescue progress, timers and mission results.

The source project remains a Vite/TypeScript/React application with a Three.js expedition. The existing `src/relief.ts` scene, world geometry, vehicle and character models, camera, water, lighting, original assets and mission definitions remain in use. Online mode connects that renderer to shared simulation state. Version 1.1 adds mission-time environment and load/surface response, the original three truck/boat fleet choices, and synchronized on-foot jumping. The original single-player path remains available.

For installation and controls, see [MULTIPLAYER_SETUP.md](MULTIPLAYER_SETUP.md). For hosting, see [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md). [TEST_REPORT.md](TEST_REPORT.md) records verification and [KNOWN_ISSUES.md](KNOWN_ISSUES.md) records the remaining boundaries.

## 1. Code map

| Area                | Files                                                                                                                                                          | Responsibility                                                                                                                                                  |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Existing game       | `src/relief.ts`, `src/levels.ts`, existing world/vehicle modules and `public/assets/`                                                                          | Scene, assets, all six mission definitions, single-player behavior and the renderer reused by online mode.                                                      |
| Lobby               | `src/components/Multiplayer.tsx` and its stylesheet                                                                                                            | Profile, room creation/code join/public matching, readiness, host settings and connection feedback.                                                             |
| Connection          | `src/network/multiplayerClient.ts`                                                                                                                             | One SDK room connection across lobby and expedition, state decoding, events, heartbeat, reconnect and URL configuration.                                        |
| Renderer adapter    | `src/network/expeditionMultiplayer.ts`                                                                                                                         | Input collection, fixed-rate transmission, local prediction, acknowledgements, correction and snapshot presentation.                                            |
| Remote presentation | `src/network/networkInterpolation.ts`, `playerReplication.ts`, `multiplayerHUD.ts` and its stylesheet                                                          | Buffered movement, existing human rigs, distinct colors/nameplates, team state and coordination markers.                                                        |
| Shared simulation   | `shared/expeditionSimulation.ts`, `expeditionMap.ts`, `vehiclePhysics.ts`, `gameTypes.ts`                                                                      | Pure authoritative mission/world state, motion, collisions, seats, interactions and outcomes. The server does not construct Three.js scenes.                    |
| Shared realism      | `src/world/environment.ts`, `shared/vehicleDynamics.ts`                                                                                                        | Deterministic mission-time weather, load accounting, wet-surface traction, marine draft/current response, helicopter wind/load response and bounded crane sway. |
| Shared protocol     | `shared/networkTypes.ts`, `networkSchemas.ts`                                                                                                                  | Protocol version, role/color/chat enums and Colyseus schema definitions.                                                                                        |
| Room                | `server/rooms/FloodRoom.ts`                                                                                                                                    | Admission, lobby state, host permissions, fixed tick, state publication, reconnect and room lifecycle.                                                          |
| Server entry        | `server/index.ts`, `server/config/config.ts`                                                                                                                   | HTTP/WebSocket listener, health route, origins, transport guards, configuration and graceful shutdown.                                                          |
| Validation          | `server/validation/messages.ts`, `server/services/rateLimiter.ts`                                                                                              | Message validation and bounded request rates.                                                                                                                   |
| Verification        | `tests/gameplay.test.ts`, `tests/network.test.ts`, `tests/physics-realism.test.ts`, `tests/fleet-jump.test.ts`, browser tests and `tests/network-benchmark.ts` | Simulation checks, real HTTP/WebSocket integration, rendered browser checks and measured payload/tick costs.                                                    |

The dependency lockfile pins Colyseus core `0.18.30`, browser SDK `0.18.10`, schema `5.0.52` and WebSocket transport `0.18.5`. The room uses the current schema builders and Colyseus 0.18 server/reconnection APIs.

## 2. Authority and update flow

```mermaid
flowchart TD
  Input["Keyboard, touch and controller input"] --> Queue["30 Hz input sequence"]
  Queue --> Room["Dedicated room: 30 Hz"]
  Room --> Sim["Shared simulation: 120 Hz substeps"]
  Sim --> State["Authoritative state: 20 Hz delta patches"]
  State --> Render["Original renderer and remote interpolation"]
  Queue --> Predict["Local movement prediction"]
  Predict --> Render
  State --> Predict
```

The render loop runs independently of the network. A browser sends controls and contextual action requests. It cannot submit a new vehicle position, rescue total, timer, cargo manifest or success state. The shared simulation decides the result and the room distributes it to all participants.

| Work                        | Rate / bound                      | Implementation                          |
| --------------------------- | --------------------------------- | --------------------------------------- |
| Server room updates         | 30 Hz fixed timestep              | `FloodRoom.setFixedTimestep`            |
| Physics within each update  | 120 Hz substeps                   | Shared simulation and vehicle functions |
| State patches               | 20 Hz / 50 ms                     | Room `patchRate`                        |
| Client control transmission | 30 Hz                             | Expedition adapter                      |
| Remote presentation delay   | 100 ms                            | Snapshot interpolation buffer           |
| Snapshot buffer             | At most 40 snapshots              | Client adapter                          |
| Unacknowledged input queue  | At most 90 entries                | Client adapter                          |
| Browser heartbeat           | Every 2 seconds                   | Client connection                       |
| Transport ping              | Every 3 seconds, 2 missed replies | WebSocket transport                     |

Local movement prediction uses the same shared motion functions as the server. Received acknowledgements remove already-applied inputs; the client replays outstanding inputs from the authoritative position. Visible corrections are smoothed, with snaps for substantial discontinuities. Prediction stops when the authoritative buffer is stale. Rescue actions, equipment delivery, damage, ownership and mission progression are never predicted as completed.

Prediction advances its own mission-time cursor through each replay substep and reads the server's selected fleet and environment configuration. It does not mutate the received world. Graphics quality changes neither physics coefficients nor the deterministic weather sample. [PHYSICS_ARCHITECTURE.md](PHYSICS_ARCHITECTURE.md) documents the response models and their limits.

Other players, vehicles, cargo and harbour traffic are rendered from buffered snapshots. Angular interpolation handles heading wraparound. Crane motion is also interpolated. This avoids coupling graphics frame rate to the 20 Hz state stream, while the server remains the source of collision and interaction decisions.

## 3. State representation and bandwidth

`FloodRoomState` contains the lobby and world in one schema. Every room uses protocol version `1.2.0` and room type `floodguard`. Older clients are rejected before joining.

| State       | Contents                                                                                                                                                                 | Replication                                                                                     |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| Room fields | Room code, host, mission, truck/boat variants, capacity, visibility, phase, round and clocks                                                                             | Primitive schema fields                                                                         |
| `players`   | Profile, connection/ready status, position, animation, seat, vehicle, input acknowledgement, jump offset/velocity/held latch, support, interaction target and hold meter | Map of player schemas                                                                           |
| `vehicles`  | Transform, velocity, steering/throttle, health, active status, parent, driver owner and physical telemetry                                                               | Map of vehicle schemas; nested numeric dynamics and small optional helicopter/trailer extension |
| `items`     | Cargo identity, location, carrier and movement                                                                                                                           | Map of cargo schemas                                                                            |
| `crane`     | Operator, trolley, hoist, sway, attachment and hold progress                                                                                                             | Dedicated schema                                                                                |
| `traffic`   | Deterministic harbour traffic positions and motion                                                                                                                       | Map keyed `traffic:0`, `traffic:1`, etc.                                                        |
| `game`      | Discrete mission facts, objective stage, phase-specific flags, NPC manifests, outcome, selected fleet and environment config                                             | JSON string updated when those facts change                                                     |

The discrete JSON excludes continuous transforms, simulation time, revision, cargo motion, crane motion and traffic. Movement therefore uses Colyseus field deltas without resending the full mission document on every patch. The client only reparses the discrete JSON when it changes, then combines it with the schema maps into a `WorldSnapshot` for the renderer.

Geometry, textures, audio, meshes and animations are loaded from the shipped project. They are not sent over the multiplayer socket. Remote characters reuse the existing human model and animation functions. Nameplates and markers use text/canvas rendering, and rigs/materials are cleaned up when a player or scene leaves.

### Measured local sample

The reproducible script `tests/network-benchmark.ts` ran one real server and four SDK clients with synchronized harbour traffic and the version 1.1 physical telemetry. Each sample lasted about three seconds after initial state delivery:

| Scenario                      | Payload per second per client | State updates / second | Simulation tick p95 |
| ----------------------------- | ----------------------------: | ---------------------: | ------------------: |
| Idle crew with moving traffic |                   4,189 bytes |                  19.76 |             1.78 ms |
| Driving with moving traffic   |                   5,744 bytes |                  19.86 |             0.74 ms |

The idle sample advanced 3.00 simulation seconds in 3.037 wall seconds with 90 ticks; driving advanced 3.033 simulation seconds in 3.021 wall seconds with 91 ticks. The discrete `game` JSON changed zero times during these movement-only samples. Exact observations are saved in [docs/NETWORK_BENCHMARK.json](docs/NETWORK_BENCHMARK.json), and the prior co-op sample in [docs/NETWORK_BENCHMARK_BASELINE.json](docs/NETWORK_BENCHMARK_BASELINE.json). These samples preceded the final fleet/jump completion and do not measure an actively jumping crew.

These are short measurements from the local implementation environment. They exclude initial schema/full-state delivery, TCP/TLS overhead and internet conditions. They establish that the expected tick/patch rates and delta separation were working in that run; they do not establish browser frame rates or a production room-capacity limit. `MAX_ROOMS=100` is a configurable admission ceiling, not a measured capacity promise.

## 4. Rooms and team identity

Room creation generates a random `FLOOD-XXXXXX` code with cryptographic randomness and checks process-local uniqueness. Private rooms are excluded from public matchmaking but can be joined with their code. Public quick matching joins an available public lobby; the UI presents room creation when none is available.

Each lobby has two to four seats. Players choose a 2–24 character nickname, one of four appearances, a palette color and a preferred role. Colors are unique within a room: joining with an occupied color assigns an available palette color, while a conflicting later color change is rejected. Nicknames identify guests; they are not account identities.

The host may change the mission, original truck/boat variants, capacity and visibility, remove a connected player or reserved offline seat, start the expedition and restart the shared mission. Settings changes clear readiness. Starting requires at least two connected players and every roster member connected and ready. A fresh player cannot join a running mission; existing reserved sessions may reconnect.

`truckVariant` and `boatVariant` are validated integers from zero to two. Defaults select the original flatbed and open launch. Lobby settings accept partial patches, preserving omitted authoritative fields; rapid edits to separate selectors cannot overwrite each other with stale client values. Starting freezes the chosen pair in `WorldSnapshot.fleet`, and restarting retains that pair. Fleet selection changes original indexed acceleration, speed, steering and boat draft rather than only changing appearance. The canopy ambulance retains its original separate stretcher bay.

Roles describe a preference—driver, ferry, crane, rescue or pilot. They do not lock a player permanently into an ability. Actual control depends on server-validated access to a vehicle or operator position. Host migration changes the moderator badge and permissions; it does not transfer simulation authority away from the server.

## 5. Vehicles, players and mission interactions

The authoritative world has stable IDs for players, vehicles, cargo and mission entities. Driver ownership and passenger seats are separate fields. A player cannot drive another player's claimed vehicle, occupy two seats or claim a vehicle merely by supplying its ID. The simulation checks the current stage, proximity and boarding conditions before changing occupancy.

Inputs are attached to the sending session. The server applies vehicle motion only to that vehicle's owner. Held contextual actions check conditions throughout their progress, including location, stopped/aligned state, equipment, capacity and mission stage. NPC rescue manifests and delivered cargo are separate from the human player roster. Two teammates interacting with the same rescue target cannot independently create duplicate rescued people.

The same authoritative mission state drives the truck convoy, ferry crossing, crane launch, rescue boat, helicopter and ship sequences where those vehicles are used by the selected original mission. Harbour traffic and collisions also run on the server. Success, failure, checkpoints and countdowns are distributed together, so clients cannot independently advance to another stage.

In online mode, the renderer's local mission and physics mutation branches are bypassed by the multiplayer adapter. Multiplayer state is not written into the original single-player checkpoint store. Opening a local pause menu neutralizes that client's controls while the shared mission and other players continue. A host restart creates a fresh shared simulation and round for the whole room.

On foot, jumping uses the original 4.8 m/s takeoff impulse and 9.81 m/s² gravity. The server tracks height offset, vertical velocity and a held-button latch. Holding the button through landing cannot trigger repeated jumps. Supporting stair/deck queries use the ground-relative foot position, and the ferry wheelhouse roof limits head clearance. Jumping does not bypass water boundaries or interaction proximity; the player must land before boarding. Vehicle braking is a separate input from jumping so paused/stale safety controls cannot launch an actor.

## 6. Protocol surface

| Browser message | Purpose                                                       | Server restrictions                                                                    |
| --------------- | ------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `profile`       | Nickname, appearance, color or preferred role                 | Validated values, available color; a lobby change clears readiness                     |
| `ready`         | Ready/unready                                                 | Lobby only                                                                             |
| `settings`      | Partial mission, fleet, capacity and visibility patch         | Host, lobby only; bounded variants; cannot remove occupied seats by shrinking capacity |
| `start`         | Begin selected mission                                        | Host and readiness requirements                                                        |
| `restart`       | Restart shared mission                                        | Host, at least two connected players                                                   |
| `kick`          | Remove connected session or offline reserved seat             | Host; cannot remove self; reserved reconnect token is invalidated                      |
| `input`         | Sequenced movement, brake, jump and held interaction controls | Finite bounded axes, valid booleans and monotonically increasing sequence              |
| `action`        | Enter, exit, passenger, interact or refloat                   | Allowed action enum plus simulation validation                                         |
| `chat`          | Predefined coordination phrase                                | Allowed key and chat rate limit                                                        |
| `ping`          | Application heartbeat / latency sample                        | Valid timestamp and management rate limit                                              |

Responses include schema patches and `error`, `notice`, `chat`, `pong` messages. The server never accepts arbitrary chat HTML or arbitrary map coordinates. Coordination locations come from the sender's authoritative position. Error codes are distinct from readable messages so client flows can present actionable feedback.

`GameInput` includes `seq`, `throttle`, `turn`, `brake`, `interact`, `run`, `climb`, and optional `jump`/`strafe`/`heading`. An omitted `jump` is false. Sequence numbers are bounded integers. Axes are finite numbers in `[-1, 1]`; heading is finite and bounded. Old and duplicate input sequences are ignored by the room. The simulation's own neutral-input safety path can reuse its last sequence when braking a stale actor. Inputs cannot set fleet, position, jump height or vertical velocity.

## 7. Disconnects, reconnects and cleanup

The Colyseus transport detects dead sockets independently of the application heartbeat. On transport loss, the room marks the player disconnected, clears readiness, neutralizes their input, releases their operator claim and reserves the session for `RECONNECT_SECONDS`—30 seconds by default. A connected teammate becomes host when necessary.

The browser uses the SDK's reconnect lifecycle, with up to 12 retry attempts and bounded delays. A same-tab reload can also use the saved reconnection token. The token and preferences are kept in session storage; invite links do not contain the token. The server's reservation, rather than the browser's stored expiry, decides whether recovery is permitted. Tokens rotate and previously used tokens are rejected.

An authenticated returning session resumes the existing actor and authoritative mission state with neutral input. Its previous vehicle may be restored safely if the simulation permits it; another connected player's control is not stolen. See the reconnect implementation and regression tests for airborne pilot recovery. A disconnected seat that expires is removed from the simulation. Policy violations, deliberate leave, host kick, idle expiry and server shutdown are terminal rather than reconnectable transport drops.

A walking player disconnecting during a jump is grounded and neutralized. A ferry-supported actor stores a local support anchor so an authenticated return follows the ferry's current position and heading. A host removing an offline reserved session rejects its Colyseus reconnection Deferred and immediately runs normal seat cleanup, rather than waiting for the grace period.

If the entire team is temporarily disconnected, the room pauses simulation and mission time during the reconnect grace period. An unattended lobby expires after `LOBBY_IDLE_MINUTES` of inactivity. Heartbeat replies confirm connectivity but do not reset that inactivity timer. Empty rooms are disposed and their codes released.

A graceful process shutdown broadcasts a server restart error and closes rooms. Room state lives in memory; process termination loses active missions. Reconnection does not restore a mission after the dedicated server has restarted.

## 8. Security controls and boundaries

Implemented controls include exact browser-origin checks on HTTP matchmaking and WebSocket upgrades, protocol-version checks, nickname/profile validation, room capacity limits, host permission checks, finite input validation, server-owned world state, proximity/ownership checks and stale input braking. Server configuration rejects a missing production origin allowlist, wildcard origins and malformed origin values.

| Limit                      |                                                                   Value |
| -------------------------- | ----------------------------------------------------------------------: |
| HTTP matchmaking body      |                                                             4,096 bytes |
| WebSocket frame payload    |                                                             4,096 bytes |
| Room messages per client   |                                                             90 / second |
| Management bucket          |                                             Burst 10, refill 3 / second |
| Gameplay action bucket     |                                             Burst 12, refill 8 / second |
| Quick-chat bucket          |                                            Burst 3, refill 0.5 / second |
| Join-auth bucket           |                                          Burst 40, refill 0.75 / second |
| HTTP matchmaking bucket    |                                            Burst 100, refill 2 / second |
| WebSocket-upgrade bucket   |                                             Burst 24, refill 1 / second |
| Stale input neutralization | Simulation timeout 0.55 seconds; room wall-clock safeguard 0.75 seconds |

HTTP matchmaking and WebSocket-upgrade limits use the TCP socket's remote address. A reverse proxy can make multiple users share that address and therefore share those burst limits. The implementation does not trust arbitrary `X-Forwarded-For` headers. A higher-volume deployment should configure a verified trusted-proxy/rate-limit strategy before broadening access; four-player functionality does not require that extension.

The origin allowlist is a browser access policy, not account authentication. Native SDK clients without an `Origin` header are accepted. Guests do not have passwords, durable accounts or persistent bans, and a private room code is an invitation capability rather than a password-protected identity system. Possession of a valid reserved-session token authorizes its short-lived reconnection.

This configuration is one long-running server process. It has no database, persistent room checkpoint, shared presence/driver or multi-instance routing layer. Deploying identical processes behind an arbitrary load balancer would split room discovery and state. Keep one replica unless those facilities are deliberately added and tested.

## 9. Verification approach

The network suite uses real Colyseus HTTP and WebSocket clients, rather than mocking the transport. It checks two-, three- and four-client authority, exclusive vehicle control, synchronized movement, host/readiness rules, protocol/origin/payload validation, reconnect/token rejection, host migration, grace expiry, idle lobby cleanup and graceful shutdown. One three-client case adds 150 ms simulated round-trip delay.

The rescue/cargo network case explicitly positions a server-side mission checkpoint fixture, then sends normal client inputs and held interactions through real sockets. It checks equipment delivery, duplicate-safe rescue and the same success state in both clients. There is no client teleport or fixture command in the shipped protocol. This fixture proves networked interaction behavior from that checkpoint; it is not represented as a full human-driven route from the initial convoy.

Simulation tests exercise mission mechanics directly. Browser tests exercise the actual lobby and original renderer with multiple contexts. Consult the final test report for the completed counts, rendered scenarios, environmental limitations and any route segments that use fixtures.

## References

- [Colyseus server](https://docs.colyseus.io/server), [rooms](https://docs.colyseus.io/room), [state synchronization](https://docs.colyseus.io/state)
- [Colyseus reconnection](https://docs.colyseus.io/room/reconnection) and [WebSocket transport](https://docs.colyseus.io/server/transport/ws)
- [Custom room IDs](https://docs.colyseus.io/recipes/custom-room-id)

Source files and the lockfile are the authority for this project's exact configuration. The framework links explain the corresponding supported APIs.

## Input refresh between graphics frames

Client input refresh runs on a timer separate from `requestAnimationFrame`. Each send reads current keyboard/touch state, pause state and a fresh continuous gamepad snapshot. It preserves the original render-driven controller edge history for discrete actions. Slow drawing therefore does not by itself cancel a held rescue interaction, while key releases, controller disconnection and local pause still neutralize controls.
