# Historical 1.0 co-op verification

This is the report delivered before the 1.1 graphics/physics upgrade. Its counts and measurements are historical; use ../TEST_REPORT.md for the current release.

# Flood Guard online co-op — verification report

**Release date:** 6 December 2026 (Asia/Dhaka). This report separates simulation tests, real transport tests, rendered browser tests and deployment evidence. No public deployment or consumer-GPU performance result is claimed.

## Release gates

| Check                                    | Result                                     | Evidence and scope                                                                                                                                          |
| ---------------------------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend TypeScript                      | PASS                                       | `tsc --noEmit`, including existing game, multiplayer integration and tests                                                                                  |
| Strict server TypeScript                 | PASS                                       | `tsc --noEmit -p server/tsconfig.json`                                                                                                                      |
| Production frontend build                | PASS                                       | Vite production build; original assets copied through the existing build pipeline                                                                           |
| Production server build                  | PASS                                       | ESM server bundle produced by esbuild; packages resolved from the lockfile                                                                                  |
| Clean archive installation/build         | PASS                                       | Source ZIP extracted into a fresh directory; `npm ci` and `npm run build:all` completed successfully                                                        |
| Archive integrity                        | PASS                                       | ZIP CRC check, safe relative paths, required files and preserved original asset bytes verified                                                              |
| Automated Node tests                     | **48 passed, 0 failed**                    | 28 gameplay cases, 10 real-network subtests plus their parent test, 5 prediction/interpolation/input-timer cases and 4 live-gamepad cases                   |
| Browser lobby/regression suite           | **5 passed** in the recorded initial suite | Actual Chromium/WebGL; two-client expedition, six single-player route smoke checks and three lobby tests                                                    |
| Four rendered-client rescue              | **PASS**                                   | Four separate Chromium contexts; cargo delivery, original NPC mesh boarding and shared victory, using an explicit server-side landing fixture               |
| Single-player checkpoint/settings reload | **PASS**                                   | Saved mission checkpoint and custom graphics selection restored after a full page reload                                                                    |
| Asset/source preservation                | PASS                                       | 230 original checkpointed files retained; 223 byte-identical and 7 deliberately modified. All 153 original public/source-asset/license files byte-identical |
| Public internet deployment               | Not performed                              | Deployment configuration and instructions supplied; no account credentials or live service provisioned                                                      |

The Node test count includes the parent real-network test, as reported by Node's test runner. It is not 48 separate full mission playthroughs.

The release contains the complete source project, original assets, dedicated server, pinned dependency manifest/lockfile, configuration, tests and documentation. Generated build output, installed `node_modules`, local environment secrets and temporary test artifacts are excluded. The archive was extracted and built independently of the working project. `RELEASE_MANIFEST.json` records SHA-256 checksums for the packaged files other than the manifest itself.

## Environment and reproducibility

The checked implementation runs on Node.js **24.22.3** with npm **11.19.1**. The installed Colyseus packages are pinned to core **0.18.30**, SDK **0.18.10**, schema **5.0.52** and WebSocket transport **0.18.5**. The complete dependency graph is in `package-lock.json`.

Run the release gates from the extracted project:

```sh
npm ci
npm run check
npx playwright install chromium
npm run test:browser
```

`npm run check` runs both type checks, both production builds and the Node tests. Playwright starts the frontend and authoritative server using its `webServer` configuration, then runs browser scenarios serially to reduce GPU contention. Reuse of an existing development server is allowed outside CI; for a reproducible clean run, stop other servers on ports 3000 and 2567 first.

The development environment's system Chromium launcher was unavailable and the standard Playwright browser download was denied by its network proxy. Browser verification therefore used a temporary Chromium **158.0.8127.0** runtime outside this project, with ANGLE/SwiftShader software rendering. That workaround is not bundled in the ZIP. The included Playwright configuration also accepts `PLAYWRIGHT_CHROMIUM_EXECUTABLE` and a JSON-array `PLAYWRIGHT_CHROMIUM_ARGS` override for such environments. Ordinary users should install the supported Playwright browser normally.

## Authoritative gameplay coverage

`tests/gameplay.test.ts` exercises the real renderer-independent `ExpeditionSimulation` and shared motion code. The original six mission definitions, original river survey and pure helicopter/trailer/geometry helpers are imported directly.

| Area                          | Verified behavior                                                                                                                                               |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Original road convoy          | Actual throttle/steering/brake inputs follow mission 1's curved road from spawn to the first depot, then load its equipment                                     |
| Ferry crossing                | Walking reaches the helm; actual ferry input crosses the full river through the buoy gates and moors at the correctly aligned east berth                        |
| All six crane stages          | Each mission performs both physical lifts using trolley, hoist and held hook/release controls; the test does not directly assign crane trolley/hoist positions  |
| All six rescue routes         | Actual boat inputs navigate the original river survey to a rescue destination in every mission                                                                  |
| All six mission objectives    | Original NPC sets, cargo counts, shelter/clinic destinations and specialist prerequisites reach server-validated final success                                  |
| Cargo ship                    | Heavy supplies transfer to the ship; anchoring, launch release and char supplies follow the original mission requirements                                       |
| Helicopter                    | Original rotor spin-up, takeoff, altitude, hover/winch timing and clinic handover execute in the authoritative simulation                                       |
| Control ownership             | Four distinct crew seats, exclusive operators, rejected remote/out-of-range actions and passenger takeover                                                      |
| Interruption handling         | Stale input braking, released controls on disconnect and recovery of an authenticated returning airborne pilot                                                  |
| Interaction integrity         | Held actions cancel outside their valid conditions; NPC/cargo counts cannot duplicate; deadlines cause shared failure                                           |
| Scene integration regressions | Passenger-first truck boarding after mooring preserves world coordinates and does not grant control; launch/cab crew positions match the original model anchors |

**Fixture boundary:** some connecting journeys are shortened by placing the server-only test instance at a checkpoint or destination. In particular, specialist objective tests place the ship at the anchorage and position the helicopter above the roof/at the clinic before exercising the real timed interactions. This is not a complete input-only end-to-end playthrough of each mission. The dedicated road, ferry, crane and boat-navigation cases identify the sections driven by actual simulation inputs. No production client message accepts those fixture state assignments.

See `docs/PHYSICS_PARITY.md` for exact original-source mappings and online behavior differences.

## Real HTTP/WebSocket coverage

`tests/network.test.ts` starts the actual server and connects real Colyseus SDK clients through its HTTP matchmaking and WebSocket transport. It verifies:

- Health endpoint; denied browser origins; oversized payload rejection; nickname validation; incompatible protocol rejection.
- Private room-code joining, public matching, host-only settings and readiness requirements.
- **Two, three and four clients** with matching identities, exclusive truck ownership, motion from normal input messages and shared restart.
- **150 ms simulated round-trip delay** in the three-client case.
- A mission 2 checkpoint fixture followed by normal held interaction messages to deliver lifejackets, board the family once, deliver dry food and show the same success to both clients.
- Disconnect notification, immediate control release, host migration, reserved-session reconnection, neutral restored input, rejected token replay, host removal and empty-room cleanup.
- Reconnection grace expiry and rejection of expired reservations.
- Inactive lobby expiry even while heartbeats are answered.
- Graceful server shutdown notification and terminal connection closure.

The mission checkpoint and inactivity-clock adjustments exist only in the test process. Neither is an exposed client capability. Expected console messages about rejected expired/replayed reconnection tokens are assertions in passing negative tests.

## Rendered browser evidence

`tests/browser/lobby.spec.ts` verifies the actual UI, including original-menu navigation to co-op, identity/code validation, a 390-pixel mobile layout without horizontal overflow, all six mission choices, four independent roster identities, unique colors, role/appearance changes, authoritative mission settings, readiness invalidation after a mission change, host removal/migration, and public matching that excludes private rooms.

`tests/browser/expedition.spec.ts` verifies that two independent browsers enter the **original Three.js expedition**, display the two crew members, receive the same mission facts, move the same truck from keyboard input and restart into the same round. The observer's authoritative and rendered truck positions are checked against the driver's state. The multiplayer debug surface is read-only; the original mutable single-player debug interface is absent online.

The same file opens all six original single-player missions, checks their briefing and three truck/three boat options, and steps the original vehicle physics. It also contains a checkpoint/settings reload regression.

`tests/browser/rescue.spec.ts` uses a server-side mission 2 landing fixture to isolate actual rendered supply delivery, NPC boarding and shared victory. The fixture is clearly labelled in the test. Normal keyboard held interaction/brake inputs perform the actions; the test inspects the original NPC mesh parenting on each observing client. It does not use a client-side teleport or completion command.

**Final targeted results:** both additional browser scenarios passed. The checkpoint/settings test completed in 35.9 seconds; the four-browser rescue test completed in approximately 1.7 minutes. Together with the five earlier browser scenarios, **seven distinct browser specifications passed** across the recorded runs. All four rescue clients were rendered browsers in the final successful run; no SDK-only substitute was used for that result. No browser `pageerror` events were recorded by the passing scenarios that collect them.

Initial rescue attempts exposed a real input-timing defect: refreshing held controls only from `requestAnimationFrame` let a very slow graphics frame trigger the server's stale-input brake/cancel behavior. The client now refreshes controls independently at approximately 30 Hz, reads current keyboard/HUD state and samples continuous gamepad state without consuming the original controller's discrete edge history. The new unit regression sends held controls and key releases with **no render updates at all**. The subsequent four-browser rescue completed under the same software graphics constraints.

The rescue test defaults to four rendered browsers. `FLOOD_TEST_RENDERED_CLIENTS=2` is an optional constrained-CI setting that replaces two views with real SDK clients while preserving four connected crew; that alternative is explicitly named in test output. The final reported pass above used the default value of four.

## Built-server runtime smoke check

The compiled `server-dist/index.mjs` was also imported and run in production mode with an explicit allowed origin, without the TypeScript development loader. Two real SDK clients created/joined a private room, became ready, started the mission and observed the same truck move **1.718 metres** from ordinary throttle messages. The health endpoint and shared playing phase passed. This validates the compiled server entry point; it is not a Docker image or cloud deployment test.

## Measured network/server performance

The measured raw data is retained in `docs/NETWORK_BENCHMARK.json`. Run `node --import tsx tests/network-benchmark.ts` to repeat it. This was a short local four-client sample with the original moving road traffic synchronized throughout.

| Scenario                      | Wall time | Incoming WebSocket payload/client | State updates/client | Simulation ticks | Tick p50 / p95 / max        |
| ----------------------------- | --------- | --------------------------------- | -------------------- | ---------------- | --------------------------- |
| Mission 2, stationary convoy  | 3.023 s   | 4,062 bytes/s                     | 19.85/s              | 91               | 0.3068 / 0.8585 / 0.9742 ms |
| Mission 2, accelerating truck | 3.020 s   | 5,196 bytes/s                     | 19.87/s              | 91               | 0.2359 / 0.3762 / 0.8406 ms |

The discrete mission JSON changed **zero times** in both samples; dynamic entity state was transmitted as schema deltas. Measurements exclude the initial full state, TCP/TLS framing, hosting proxies and real public-network variation. They are not a room-capacity or server-hardware sizing guarantee. They do not measure browser rendering and do not establish a 60 FPS claim.

## Browser rendering diagnostic

`docs/BROWSER_BENCHMARK.json` records a short sample during the successful four-browser rescue. Chromium 158 with ANGLE/SwiftShader rendered all four worlds in the same CPU-only test environment, each at a 640×480 viewport with 0.75 pixel ratio and shadows/reflections disabled through the existing graphics settings. One observed view delivered **3 frames in 2.625 seconds**, approximately **1.14 FPS**, with an 883 ms median interval over that tiny sample.

That is a poor rendering result for this software-only multi-view setup, not evidence of playable graphics performance on it. It explains why separating input transmission from rendered frames mattered. Three frames are too few for a stable benchmark, and the setup does not represent four hardware-accelerated computers. No 60 FPS result on consumer GPU hardware is claimed. Original graphics were retained; the runtime includes the original graphics presets/adaptive resolution for actual hardware testing.

## Regression fixes made during verification

Checks led to fixes for server API compatibility, late-stage cargo replication, traffic authority, empty-driver control release, authenticated helicopter reconnection, inactive-lobby expiry, seat ownership/restart cleanup, stale walking/interaction presentation, render-independent input refresh and fresh gamepad releases, crane and helicopter controller conventions, original fleet-body visibility, shared seat positions, passenger-first truck detachment after mooring, passenger brake/propeller visuals, NPC standing posture on restart, local completion of final disembark animation, and overlap between the original HUD styles and the co-op header.

The existing `RGBELoader` emits a deprecation warning under the installed Three.js release. It still loads the supplied HDR environment. No graphics loader migration was required to implement networking; the warning is recorded in `KNOWN_ISSUES.md`.

## Verification limits

No public cloud deployment, real cross-country/WAN session, four-human completion of all six missions, consumer-GPU 60 FPS benchmark, multi-hour soak or physical mobile/gamepad validation has been performed here. No multiplayer trailer mission is claimed: every supplied mission has `trailer: false`.

Docker/Compose and Vercel/Railway instructions are supplied. They have not been validated by provisioning live cloud infrastructure. Online room state lives in one long-running server process and does not survive that process restarting. Online mode uses the original default truck/open launch; on-foot jumping and the original truck fall animation remain single-player-only. These boundaries are also recorded in `KNOWN_ISSUES.md` rather than hidden behind the passing automated checks.
