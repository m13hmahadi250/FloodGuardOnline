# Flood Guard 1.2.0 — final verification and deployment requirements

Verification date: **6 December 2026, Asia/Dhaka**. Application and multiplayer protocol version `1.2.0`. This release extends the completed 1.1.0 multiplayer/graphics project. It is a deployment-ready source release, not a claim of universal bug freedom, guaranteed FPS or an already-hosted multiplayer service.

## Implementation completed

- Frame deadlines now gate expensive scene/UI work early, retain accumulated single-player time and keep independent co-op input transmission. Hidden tabs stop RAF and send neutral controls. Static single-player pause/results views use a 10 Hz render cap; the minimap updates at 10 Hz. Online teams continue simulating on the server.
- Runtime adaptation lowers resolution first and then optional reflections, AO/DOF, shadows and detail budgets under sustained load. Restoration is deliberately slower. Startup/resume and isolated stalls do not cause repeated quality oscillation; persistent multi-second frames still trigger adaptation. Requested/saved settings do not change authoritative physics.
- Terrain tiles share the original height/normal/colour/UV buffers and allow frustum culling. Detail switches reuse one index allocation. Active wake particles alone are submitted. Static debris/rain-impact terrain queries are cached, rain uploads are bounded, and duplicated water-normal sampling is removed.
- Water reflection targets, owned textures, instancing buffers, optional effects and page lifecycle resources have explicit cleanup. WebGL context restoration rebuilds the optional pipeline.
- The opaque main menu no longer creates an invisible village renderer or loads its world assets. Original legacy village dispatch and checkpoint Continue are loaded on demand, with cancellation, controller navigation and cleanup preserved. Lobby previews pause while hidden or outside the viewport.
- Connection preferences are validated, equivalent server URLs are canonicalized, stale room callbacks are ignored and HTTPS pages reject insecure multiplayer URLs. Vercel builds validate that a public secure backend endpoint is configured.
- Backend proxy addressing is consistent across HTTP, WebSocket and room checks. Production origins and proxy configuration are validated; allowed health/error responses carry CORS. Backwards-clock rate refill, repeated stale-input submissions, idle/completed serialization and simulation scratch allocation were corrected.
- Node 24 is pinned; build tooling is separated from runtime dependencies. Hashed frontend chunks use their own immutable cache path. Render/Docker/Compose, environment examples and the concise README describe deployment into the existing website.
- Dynamic server-authored crew plans cover the real mission stage and available 2/3/4 crew; assignment, acceptance, optional preparation/reporting and disconnect reassignment never grant physical mission progress. Real stopped-truck and launch passengers/nearby crew can perform supported cargo/NPC work with original proximity and capacity rules.
- Team tasks, 19 validated commands, bounded text chat, expiring server-confirmed markers and shared reports are integrated. The expanded map uses actual survey/world/task coordinates and displays crew roles, headings, operators, distance and objectives. Dialog focus neutralizes gameplay controls.
- Motion interpolation adapts within 70–240 ms with jitter tracking and monotonic playback; input-duration replay is capped at 500 ms. Current ownership/cargo/mission facts remain authoritative. Optional configurable regional health probes select a nearby available server; invitations pin the room's region and code lookup can search the directory.
- Website/endpoint/origin settings are environment-driven. Production endpoints never depend on localhost or a fixed Vercel hostname. The new-domain transition and optional canonical invitation URL require no source edits.

## Builds and Node verification

The environment used **Node.js 24.22.3** and **npm 11.19.1**. A new working copy installed its own **170 locked packages** with `npm ci --offline --no-audit --no-fund`; offline availability came from the pre-existing package cache and is not required for the user's normal `npm ci`.

The integrated `npm run check` gate passed frontend TypeScript, strict backend TypeScript, the Vite production frontend, the esbuild backend and 131 Node cases. After the final UI corrections and four map-model cases, `npm run build:all` passed again and the complete `npm test` suite passed **135 Node cases: 135 passed, 0 failed, 0 skipped** (21.9 seconds). The final map presentation correction also passed both TypeScript checks and a fresh Vite production build. The server bundle's external package imports were all confirmed to be production dependencies. All locked download URLs use the public npm registry; no private package credentials are required.

Node coverage includes all six original mission rules and physical road/ferry/crane/river segments; exclusive control ownership; fleet variants; on-foot jump and supports; cargo, NPC capacity and duplicate-safe rescue; shared success/restart; prediction and input refresh; weather/physics parity; graphics budgets and resource ownership; secure endpoint validation and server production configuration.

The real HTTP/WebSocket suite connected **2, 3 and 4 actual Colyseus clients**. It checked ownership/motion/restart, host migration, temporary disconnect/reconnect, token rejection, reservation expiry, invalid origins/payloads/protocols and cleanup. The original three-client case used 150 ms simulated round-trip latency. The new four-client ordered relay matrix below covers five different latency conditions; none is a real WAN measurement.

### Simulated network conditions

| Target round trip | Jitter per direction | Measured ping samples | Maximum stopped position difference |
| --- | --- | --- | --- |
| 50 ms | ±6 ms | 58.1, 57.6 ms | 0.0056 m |
| 100 ms | ±12 ms | 80.7, 104.6 ms | 0.0139 m |
| 150 ms | ±18 ms | 135.5, 137.6 ms | 0.0745 m |
| 200 ms | ±24 ms | 229.6, 190.6 ms | 0.0354 m |
| 300 ms | ±36 ms | 293.6, 324.4 ms | 0.0705 m |

The final run withheld 79 of 810 complete presentation snapshots and 91 of 1213 complete application inputs. Reconnect at 150 ms target RTT retained the same session and four-player membership, restored ownership and resumed with neutral throttle. The position column measures stopped server/client convergence in this short run, not an error guarantee for all movement.

These tests use four actual Colyseus clients through an ordered bidirectional local WebSocket relay. Delay/jitter affects the connection; complete application inputs and decoded presentation snapshots are selectively withheld. **No WebSocket state-patch or transport frame is dropped**, because dropping arbitrary reliable schema deltas would corrupt state rather than model TCP recovery. This is application-update loss simulation, not a real packet-loss/retransmission or congestion benchmark.

The test exercises original truck throttle/braking, bounded prediction, shared mission facts and same-session restoration. It does not claim rendered FPS, every mission completed under each latency, public-hosting coverage or cross-country routing. Raw values and limitations: [NETWORK_CONDITIONS_REPORT.json](NETWORK_CONDITIONS_REPORT.json).

### Fixture boundary

Selected cargo/rescue outcome tests use a **server-only checkpoint fixture** to isolate delivery, NPC boarding and shared results. No production client message permits teleporting, setting mission completion or creating cargo. Separate gameplay tests exercise original road, ferry, crane and river routes with actual inputs. This is not a claim that four humans completed every mission end to end.

## Secure WSS verification

The final compiled `server-dist/index.mjs`, protocol 1.2.0, in production mode was exercised through an HTTPS reverse proxy with a temporary localhost certificate explicitly trusted through `NODE_EXTRA_CA_CERTS`; TLS verification was **not** disabled.

- Two actual clients connected over WSS.
- Three secure WebSocket upgrades occurred, including reconnection.
- Normal authoritative truck controls moved the vehicle **1.48291015625 m**.
- Final client position discrepancy was **0 m**.
- Reconnection restored the same player identity; the allowed frontend could read the health response.

Raw evidence: [LOCAL_WSS_VERIFICATION.json](LOCAL_WSS_VERIFICATION.json). Temporary certificates/private keys are outside this project and are not shipped. This local test does not prove Render account configuration, public DNS/TLS or real internet reachability.

## Production browser results

| Engine / scope | Executed result | What it establishes |
| --- | --- | --- |
| Chromium 158, final production critical scenarios | **8 distinct specifications passed**, no unresolved failures | Two rendered clients driving/restarting; six single-player briefings/fleet/motion; saved checkpoints/settings; three menu/legacy lifecycle cases; four rendered clients doing cargo/NPC rescue/shared victory; two rendered clients doing tasks/commands/chat/map and 390 px layout |
| Firefox 159 | **2 passed; 3 explicitly skipped** | Main menu/controller behavior and actual cross-origin room creation/leaving passed. WebGL2 was unavailable in this host, so three 3D cases remain unverified. |
| Playwright WebKit 27.2 | **2 passed** | Actual menu/room connection and WebGL2 production expedition loading/driving, with asset checks. This is a Linux engine test, not macOS/iOS Safari hardware. |
| Earlier graphics gate during this same performance update | **4 graphics specifications passed** | Auto/High/Ultra/Cinematic, real water/effects/detail switches, fallback, persistence and operator camera. These unchanged rendering components were checked before the 1.2 coordination expansion; this is not presented as a new full graphics rerun. |

The initial eight-spec Chromium batch passed seven and exposed a test-selector error: an exact `Mark ready` selector did not include the button's live player-count suffix. Correcting the selector allowed the complete team flow to pass. A final desktop/mobile screenshot review then identified the route caption covering bottom markers and tight mobile contact rows. The narrow layout correction passed a fresh production build and the full team scenario again, including assertions that the caption is outside the canvas and contact detail text fits its row. No gameplay assertion was weakened to obtain these passes.

The final team scenario confirms host assignment/guest acceptance, all 19 command controls present, a targeted command, server-confirmed text chat, typing without vehicle movement, role updates, a replicated pickup marker and responsive map layout. The final four-client rescue test rendered **all four browser sessions**; no SDK-only stand-ins were substituted. See [FINAL_BROWSER_VERIFICATION.json](FINAL_BROWSER_VERIFICATION.json) for run-level counts and scope.


The main Chromium suite used the actual `dist/` production frontend and the compiled `server-dist/index.mjs` production backend with an explicit loopback frontend origin. The four-browser rescue scenario deliberately uses an in-process server-only checkpoint fixture; it is labelled separately from ordinary compiled-backend tests. Browser security was enabled; no disable-web-security or allow-running-insecure-content flags were used.

Graphics integration includes actual High/Ultra/Cinematic rendering, AO/reflections/optional DOF, direct-render fallback, real water detail changes, settings persistence and the operator camera. Raw short samples are in [RENDER_BENCHMARK.json](RENDER_BENCHMARK.json). Paused single-player samples now intentionally use a **10 Hz idle cap**; they must not be described as maximum-throughput measurements.

## What performance evidence does and does not establish

Implementation and regression tests establish reduced unnecessary rendering/updates, actual detail budgets/culling, bounded adaptive controls and explicit resource disposal. A controlled CPU frustum calculation reduced submitted terrain from 118,656 to 67,200 triangles for one close camera while preserving the original mesh data; this is a geometry calculation, not an FPS benchmark.

The available Chromium 3D runtime uses **SwiftShader software rendering**. The final four-browser 640×480 rescue sample recorded 5 frames over 2.6662 seconds (about 1.88 FPS); it is not playable-hardware evidence or a target-FPS claim. Short frame-time samples, multi-browser automation and startup shader work in this host do not establish consumer GPU FPS, thermal stability or memory behavior over long sessions. This release does not claim 60 FPS, zero stutter, zero possible leaks, universal browser performance or a measured maximum room capacity. Adaptive resolution cannot compensate for hardware below the game's minimum rendering requirements.

## Preservation and package checks

All original raw assets and licences and both original mission-definition files are checked against the latest completed baseline. The complete file list and SHA-256 values are in `RELEASE_MANIFEST.json`; details are in [FINAL_SOURCE_PRESERVATION.json](FINAL_SOURCE_PRESERVATION.json). The raw asset inventory contains no byte-identical duplicate groups.

The ZIP excludes dependencies, generated builds, caches, browser runtimes, test traces/screenshots, temporary files, real environment files, Git metadata and private credentials. Original licence/asset attribution files remain included. Existing source-generated geometry, textures, shaders and synthesized sound remain source assets; no unlicensed commercial/photogrammetry pack or fabricated new mocap collection is claimed. A final archive read verifies every manifest file's byte size/hash and checks for missing, unexpected or duplicate members.

## Remaining external requirements

1. Upload the extracted source yourself through VS Code. This release performed no GitHub writes.
2. Create one persistent Render backend from `render.yaml`; review the **paid always-on** compute plan. Keep one instance. `MAX_ROOMS=12` is an admission limit, not a proven throughput guarantee.
3. Confirm its actual HTTPS `/health` URL and protocol 1.2.0, then set Vercel Production `VITE_MULTIPLAYER_URL` to the real secure backend (or configure `VITE_MULTIPLAYER_SERVERS`) and redeploy your existing Vercel project.
4. Set backend `ALLOWED_ORIGINS` to the exact current website origins. During migration include both `https://floodguardbd.vercel.app` and `https://floodguardonline.vercel.app`. Invitations follow the current domain unless you configure `VITE_PUBLIC_APP_URL`; changing domains requires environment/hosting settings only. Render uses `TRUST_PROXY_HOPS=1`; direct hosting uses `0`.
5. Perform the README's final two-device internet check. Rooms live in one process: deployments/restarts end missions, and fresh joins are limited to the lobby. The usual reconnect reservation is 30 seconds.

The requested AAA-inspired scope is bounded by the original browser game and this update: no newly acquired photorealistic model library, calibrated full rigid-body vehicle/rope solver, voice service, durable cross-process rooms or general server spatial interest filter is claimed. See [Known issues](../KNOWN_ISSUES.md) and [Upgrade status](../UPGRADE_STATUS.md) for exact shipped behavior.

Docker image execution, an actual Render/Vercel deployment, public DNS/TLS, WAN gameplay, a multi-hour memory/thermal soak, physical mobile/gamepad/audio hardware and a real consumer-device browser matrix remain unverified. Playwright WebKit is a browser-engine test, not physical macOS/iOS Safari certification. The existing site's live deployment was not changed.

Platform references checked for deployment choices: [Render Blueprint](https://render.com/docs/blueprint-spec), [Render WebSockets](https://render.com/docs/websocket), [Render Free limitations](https://render.com/docs/free), [Vercel Vite](https://vercel.com/docs/frameworks/frontend/vite), [Vercel Node versions](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions), and [Vercel WebSocket lifecycle](https://vercel.com/kb/guide/do-vercel-serverless-functions-support-websocket-connections). Vercel supports WebSocket functions; this release retains a dedicated process because its continuously ticking in-memory rooms need stable instance affinity.
