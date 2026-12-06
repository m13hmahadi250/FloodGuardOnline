# Physics and authoritative environment

This upgrade extends the tested co-op simulation at Git checkpoint `f4acf95` / `coop-v1-baseline`. It retains the original mission, collision, boarding, vehicle and interaction architecture. It adds shared environmental sampling, surface/load response, physical telemetry, a safer crane pendulum, authoritative original fleet selection and on-foot jumping without introducing a new rigid-body engine.

The models are bounded, playable approximations calibrated around the original Flood Guard controls. They are not manufacturer-validated vehicle models, a fluid solver, a soft-body vehicle simulator or an aerodynamics certification model. [docs/PHYSICS_PARITY.md](docs/PHYSICS_PARITY.md) describes the preserved original systems and the earlier co-op differences; this document describes the subsequent realism layer.

## 1. Module responsibilities

| Module                                 | Responsibility                                                                                                                                                                |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/world/environment.ts`             | Pure mission-time weather, moisture, wind, current multiplier, lighting time, visibility and bounded wave sampling.                                                           |
| `shared/vehicleDynamics.ts`            | Cargo/crew mass accounting, ground-surface sampling, truck and marine response factors, helicopter weather/load wrapper, physical trim and crane pendulum.                    |
| `shared/vehiclePhysics.ts`             | Original indexed fleet coefficients, terrain/obstacle/collision survey, integration, jump/support motion and seat anchors, now using the shared response functions.           |
| `shared/expeditionSimulation.ts`       | Authoritative mission world, fixed substeps, vehicle ownership, seats, cargo, NPC manifests, interactions and results.                                                        |
| `shared/networkSchemas.ts`             | Numeric delta fields for physical telemetry and jumping, authoritative lobby fleet fields, and existing player/vehicle/cargo/crane/traffic maps.                              |
| `server/rooms/FloodRoom.ts`            | Room tick, input validation, state publication, reconnect and host permissions.                                                                                               |
| `src/network/expeditionMultiplayer.ts` | Owned-vehicle and on-foot prediction/replay with advancing mission time, server-selected fleet and interpolated remote trim.                                                  |
| `src/relief.ts`                        | Existing single-player simulation and shared renderer; its motion blocks use the scalar response adapters while retaining the original single-player fleet and recovery path. |

The existing custom physics remains appropriate because its routes, mooring geometry, cargo supports and interaction gates already have regression coverage. Replacing it with Rapier or another general engine would require rebuilding and retesting those interactions without a demonstrated benefit for this update. No new physics dependency was added.

## 2. Time, authority and reproducibility

The dedicated room still updates at **30 Hz**, the shared simulation integrates at **120 Hz**, state patches are sent at **20 Hz**, and controls are transmitted at **30 Hz**. Frame rate and graphics quality do not select the physics step size.

`WorldSnapshot.environment` contains a small stable configuration: version, mission ID, seed, weather preset, start hour, day-cycle duration, wind/rain/current multipliers and initial wetness. It is included in the discrete mission state. It does not change on every vehicle update.

The server and browser call:

```ts
const weather = sampleEnvironment(world.environment, world.elapsed, x, z);
```

The function uses only those arguments. It does not use `Date.now()`, `Math.random()`, graphics settings, a browser clock or a client's preferred weather. Sampling a serialized copy of the configuration at the same time/place returns the same values. Network clients cannot set the room's environment by adding fields to join/profile/input messages.

The reproducibility tests run on the recorded Node runtime. They do not establish bit-for-bit floating-point equivalence across every browser/CPU. Server correction remains necessary for transported float precision, packet timing and prediction differences.

Client input replay now advances a separate simulation-time cursor on every physics substep. Replaying all outstanding inputs at one packet timestamp would freeze gusts and wetness during that replay. The cursor advances in a shallow context object; the received authoritative snapshot is not mutated. Remote pitch, roll, heave, draft, RPM, traction and slip are interpolated from numeric schema state.

Protocol version is **`1.2.0`**. A client built for an earlier `1.0.0` or `1.1.0` physics/schema is rejected with a version error rather than being allowed to predict a different model.

## 3. Shared weather and water conditions

`environmentForMission()` provides these defaults:

| Mission | Weather  | Start solar hour | Initial surface wetness |
| ------- | -------- | ---------------: | ----------------------: |
| 1       | Clear    |              8.5 |                    0.08 |
| 2       | Cloudy   |             10.6 |                    0.26 |
| 3       | Overcast |              9.4 |                    0.40 |
| 4       | Monsoon  |             13.1 |                    0.62 |
| 5       | Cloudy   |             15.2 |                    0.30 |
| 6       | Storm    |             18.3 |                    0.76 |

The default full-day cycle takes 14,400 simulation seconds. Setting `dayLengthSeconds` to zero in the server-owned configuration holds the initial lighting time. The supplied lobby does not expose arbitrary client weather editing. Missions 1–5 retain their daytime identity and mission 6 starts at dusk.

`EnvironmentSample` returns:

- Rain, wetness, cloud cover, daylight and a visual lightning signal in `[0, 1]`.
- East/world-X and world-Z wind in metres per second.
- A multiplier for the original surveyed river current.
- A bounded wave amplitude in metres, visibility in metres, solar hour and normalized solar elevation.

The original storm-front corridor remains centred around the river at X≈280. Its movement uses mission time. Moisture blends a causal sample of recent rainfall with the initial wetness, so a passing band does not instantly turn a dry road fully wet. Wind extends the original bounded monsoon gust functions. Dock exposure still comes from the original water-zone survey, so sheltered landings have less chop than the exposed river.

The visual environment uses the same weather sample for wetness/rain/wind presentation. Decorative rain particles, vegetation motion, reflections and lightning presentation remain local rendering work. They cannot change collision geometry or interaction permissions.

## 4. Mass and loading

Existing cargo mass values are interpreted as tonnes and converted to kilograms for the response layer. The simulation uses a nominal **80 kg per person**; individual character body mass is not modelled.

| Vehicle        | Nominal base mass |
| -------------- | ----------------: |
| Truck          |          4,200 kg |
| Rescue launch  |          1,400 kg |
| Ferry          |         22,000 kg |
| Cargo ship     |         90,000 kg |
| Helicopter     |          2,100 kg |
| Crane          |         18,000 kg |
| Trailer helper |          1,200 kg |

These are game calibration values, not measured specifications of a named real-world vehicle. Original vehicle speed/steering tables remain in use.

`vehicleLoad()` counts authoritative crew, rescued NPCs and supported cargo. Cargo bundles represent their contained crates, so contained items are not added a second time. A truck parented to the ferry contributes its base mass, its cargo and its crew once. The helicopter patient is attributed to the aircraft during its rescue phase rather than also being counted in the boat.

The original single-player path uses `loadFromLegacy(kind, cargoTonnes, people, transportedKg)` to construct the same mass record from its existing scalar/item state. It does not create a second multiplayer world to drive single player.

## 5. Ground vehicles

The response model samples the same road curves, width, muddy strips, puddle footprints, embankment heights and apron geometry as the collision/map code. Left and right wheel-track samples provide a mud-contact fraction. The height difference between front/back and left/right samples gives a bounded longitudinal and cross-slope estimate.

The resulting surface record contains grip, loose-surface status, rolling resistance, shallow puddle depth, slope and roughness. Rain and accumulated wetness reduce grip; soft surfaces and puddles add resistance. The original mud damping and friction-circle steering remain.

The truck's original acceleration coefficient is multiplied by a load response:

```text
loadRatio = payloadKg / 4200
accelerationScale = 1 / (1 + 0.85 × loadRatio)
brakeScale = surfaceGrip / (1 + 0.45 × loadRatio)
```

Gravity acts along the sampled road grade while moving or applying throttle. Stationary assistance/braking prevents an unattended truck from creeping through a checkpoint. Surface resistance reduces speed without reversing the truck by itself. Payload and cross-slope reduce the lateral acceleration budget before the existing understeer/speed-scrub response.

Online throttle response has a short exponential engine-response lag. Six automatic forward ranges, reverse and an RPM estimate provide engine/gear feedback; the drivetrain is an approximation and does not simulate a clutch or individual gear teeth. Slip is a bounded demand-versus-traction indicator. Pitch/roll telemetry responds to grade, acceleration and lateral load, with bounded smoothing. It is not a full per-wheel suspension/contact solver or a rollover model.

The original single-player falling/splash recovery remains. Online unsupported-road recovery remains the earlier bounded authoritative recovery behavior; that animated fall sequence has not been converted into shared rigid-body dynamics.

## 6. Boats, ferries and ship

The original planing curve, throttle lag, ferry engine lever, yaw inertia, current survey, grounding/refloat logic, hull stations and pier contacts remain. Loading now changes acceleration, steering response, damping, achievable speed and draft.

The marine response is based on payload/base-mass ratio. The large ferry/ship retains its slower original acceleration and steering coefficients; payload further reduces its response. Cargo and people increase launch draft. Ferry draft includes a carried truck; the ship has its existing deep-water requirement plus a small load-dependent displacement term.

`environmentCurrent()` scales the original river current and adds shared wind drift. The original ferry/ship current coupling and beach/grounding checks remain. The same current function is available to single-player navigation.

Authoritative numeric trim estimates pitch, roll and heave from a bounded wave sample and vessel inertia, and draft from loading. **The collision/navigation mean waterline remains zero.** This avoids displacing dock supports, cargo anchors and seats inconsistently. The detailed renderer retains its existing water surface/boat presentation; visual integration must use one heave/trim path rather than stacking two full wave displacements.

This is a load-aware marine handling model, not computational fluid dynamics, a flooded-compartment model or a six-degree-of-freedom naval stability solver. Docking still uses assisted controls and the original interaction tolerances.

## 7. Helicopter

`stepHeliInEnvironment()` wraps the existing pure `src/heliSim.ts` function. Rotor spin-up/down, lift threshold, ground effect, assisted hover, translational lift, altitude ceiling, skid friction, landing contact and original pitch/roll response remain in that model.

Payload reduces commanded climb and horizontal control response. The wrapper removes the original baseline gust contribution and applies the shared environmental wind with load-dependent response. A zero-wind authoritative configuration therefore does not accidentally retain the old gust. Horizontal speed and world bounds remain capped.

The model remains flight-assisted. It does not simulate a full rotor blade element model, independently controlled collective/cyclic hardware, mechanical tail-rotor failure or detailed aerodynamic stall states.

The canonical human seat anchors were corrected from Y=0.6 to **Y=2.2 relative to the helicopter root**, matching the existing elevated cabin floor. Their existing X/Z layout was preserved. Returning reserved sessions still use the safe seat-restoration path, including an unattended airborne helicopter.

## 8. Crane and cargo

The original crane keeps its mass-dependent trolley/hoist rates, supported load positions, cable/hook alignment, collision clearance, held hook/release actions and two required physical lifts.

The sway integrator now uses a bounded variable-length pendulum in the gantry's travel plane:

```text
acceleration = −g × sin(offset / cableLength)
               −trolleyAcceleration + windAcceleration
damping = max(0.3, 0.9 − 2 × hoistVelocity / cableLength)
```

Wind force is scaled by cargo mass. Damping dissipates unforced energy. At the travel bound, outward velocity is removed instead of allowing a clamped position to accumulate hidden energy. This prevents a stored-velocity explosion when the hook moves away from a limit. The original support and attachment checks still decide whether a load can be released.

This remains a one-plane gantry pendulum. It is not a deformable cable, articulated mobile crane or free six-axis suspended rigid body.

## 9. Original fleet choices and on-foot jumping

The lobby exposes the existing three trucks and three rescue boats. `truckVariant` and `boatVariant` are host-only lobby settings, each an integer from zero to two. The simulation stores the selected pair in `WorldSnapshot.fleet`. Default zero preserves the former co-op choice. Partial settings preserve omitted fields, every setting change clears readiness, and an expedition restart keeps the selected fleet. No input packet can change the fleet during a mission.

The shared motion function uses the same original indexed coefficients as the renderer's single-player path:

| Variant index | Truck                  | Top-speed coefficient | Acceleration coefficient | Steering coefficient |
| ------------- | ---------------------- | --------------------: | -----------------------: | -------------------: |
| 0             | Riverline flatbed      |                    27 |                      6.8 |                 0.55 |
| 1             | Rapid-response carrier |                    29 |                      7.8 |                 0.50 |
| 2             | Six-wheel heavy haul   |                    26 |                      5.4 |                 0.45 |

| Variant index | Boat                  | Top-speed coefficient | Acceleration coefficient | Turn coefficient | Unloaded base draft |
| ------------- | --------------------- | --------------------: | -----------------------: | ---------------: | ------------------: |
| 0             | Open rescue launch    |                    21 |                      4.4 |             1.00 |              0.36 m |
| 1             | Canopy ambulance      |                    18 |                      3.9 |             0.82 |              0.52 m |
| 2             | Inflatable patrol RIB |                    26 |                      5.2 |             1.18 |              0.24 m |

These are original game calibration values. Load, health, throttle response and water/surface conditions modify the achieved motion. The marine response uses the selected base draft before adding people/cargo displacement, so shallow-water navigation changes with the fleet. The ambulance's original dedicated stretcher bay leaves its crew seats available; the other variants reserve two positions when loading a stretcher. The existing variants do not introduce separate per-vehicle hull mass or collision meshes.

On foot, the original takeoff speed **4.8 m/s** and gravity **9.81 m/s²** are integrated in the same 120 Hz loop. `jumpOffset`, `verticalVelocity` and `jumpHeld` are authoritative player fields. The approximately 1.16 m fixed-step apex is bounded by supporting geometry and headroom. A press is accepted only on a supported walking surface; holding it through landing does not cause another launch.

Supporting floor queries use `player.y - jumpOffset`. Jumping on the ferry stairs therefore cannot promote a character onto a higher deck or cause a false unsupported fall. The wheelhouse roof caps head clearance. Existing water edges, vehicle footprints and dock obstacles continue to constrain horizontal movement. Airborne boarding is rejected, and held mission interactions do not complete while the player is airborne.

`GameInput.jump` is separate from `brake`: Space/B is mapped explicitly while on foot, and pause/stale/disconnect safety braking has no jump side effect. Disconnect resets vertical motion. A player on foot on a ferry stores a local support anchor and resumes grounded relative to the ferry's current pose on authenticated reconnect. Network prediction uses the same jump function and never mutates the received snapshot.

## 10. Replication and server changes

The new `VehicleDynamicsSchema` stores mass, payload, traction, slip, gear, RPM, pitch, roll, draft and heave as numeric fields. Changed fields use normal Colyseus deltas. Jump offset/velocity and the held latch are player-schema fields. Environment configuration and the selected fleet remain in the stable discrete mission JSON. The real-client regression verifies that accelerating a truck does not churn that JSON.

Host moderation can now remove an offline reserved seat. The server rejects the public Colyseus reconnection Deferred, which invalidates the old token and runs normal leave/seat cleanup. It does not modify framework-private reservation structures. This removes the prior wait-for-timeout limitation. The [official Colyseus reconnect API](https://docs.colyseus.io/room/reconnection) documents this cancellation path.

Guest identities, exact browser-origin checks, fixed input validation and one-process/in-memory room boundaries remain as documented in [MULTIPLAYER_ARCHITECTURE.md](MULTIPLAYER_ARCHITECTURE.md). This upgrade does not create durable room storage or deploy a public server.

## 11. Verification

Run the targeted suite with:

```sh
node --import tsx --test tests/physics-realism.test.ts tests/fleet-jump.test.ts
```

The realism file reports **14 passing tests**, including the nested real-socket offline-seat regression. Coverage includes deterministic weather after serialization, bounded weather/waves, gradual wetness, held lighting time, wet/mud traction and braking distance, payload acceleration, transported-mass counting, boat draft/inertia, sheltered currents, loaded helicopter response, true zero-wind hover, crane energy/stability, deterministic motion, advancing-time prediction without snapshot mutation, cabin anchor alignment and actual two-client environment/telemetry replication.

The fleet/jump file adds **10 passing tests**. It checks all variant acceleration/steering/draft values, shallow shoal clearance, stretcher/crew capacity, jump apex/landing/held-key behavior, stairs/roof clearance, invalid and safety inputs, airborne boarding denial, moving-ferry reconnect, prediction without snapshot mutation, partial setting validation, and real two-client fleet/jump/restart replication. The socket test also verifies host-only changes, readiness invalidation, invalid variants, in-mission setting denial and ignored client-supplied jump height/velocity/fleet fields.

The existing **28 gameplay cases** passed after the response integration and fleet/jump completion, including input-driven original road navigation, all six physical crane sequences, all six original river routes, complete ferry gate/mooring navigation, mission outcomes and airborne reconnect. The combined run of gameplay, network, prediction, realism and fleet/jump files reported **68/68 passing tests**, zero failures. The network and realism totals include their nested parent/subtest counts as reported by Node. Strict server TypeScript checks also passed. Final project-wide build/browser/test results are recorded in [TEST_REPORT.md](TEST_REPORT.md).

Some mission tests use clearly identified server-side checkpoint fixtures to isolate interactions. The route-specific road/ferry/crane/boat tests use controls for their tested segments. These results are not claims that four humans manually completed every mission or that the update has been validated on a public WAN.

### Measured network/tick cost

The existing four-client local benchmark was rerun after the response/telemetry upgrade, before the final fleet/jump completion. The previous output is retained as `docs/NETWORK_BENCHMARK_BASELINE.json`; the new sample is `docs/NETWORK_BENCHMARK.json`. It does not measure an actively jumping crew.

| Scenario                          | Prior payload/client/s | Upgrade payload/client/s | Upgrade tick p50 / p95 |
| --------------------------------- | ---------------------: | -----------------------: | ---------------------: |
| Idle, with moving harbour traffic |                4,062 B |                  4,189 B |         0.43 / 1.78 ms |
| Truck driving, four crew          |                5,196 B |                  5,744 B |         0.36 / 0.74 ms |

State delivery remained approximately 20 updates/second and the room approximately 30 ticks/second. Neither movement-only sample changed the discrete mission JSON. The additional telemetry increased this sample's payload by about 3% while idle and 11% while driving.

These are roughly three-second local samples with one Node.js 24.22.3 process hosting the server and four SDK clients. They exclude initial full state and TCP/TLS overhead, and can vary with the shared test environment's CPU/garbage-collection load. They establish measured cost for this run, not production concurrency capacity, GPU performance or internet latency. No performance improvement is claimed from these added physics calculations.

## 12. Remaining limits

The response model deliberately keeps the original collision/mission framework. It does not add deformable vehicles, persistent terrain ruts, per-wheel tyre contact dynamics, a full suspension solver, volumetric water, hydrostatic flooding, multi-axis crane cable physics or a detailed unassisted flight simulator. The original online truck-fall animation remains outside this change; single-player retains it. The online fleet and jump gaps are now implemented and covered by the tests above.

All six supplied missions have `trailer: false`; the existing articulation helper remains, but a new trailer-enabled online mission still needs its attachment/route regression work. Graphics settings never change these physics rules. Browser/GPU, mobile/gamepad hardware, long soak and public-host verification limits are listed in [KNOWN_ISSUES.md](KNOWN_ISSUES.md) and the final test report.
