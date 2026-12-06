# Flood Guard 1.2.1 — current verification

Verified on 6 December 2026. This release continues the complete `FloodGuard_Online_Coop_Free_Hosting.zip`, SHA-256 `83347442a2229f62162032811b355610be1fa8f6984e51696d19306f9ded64ec`. It retains all 376 incoming file paths, all supplied assets/licences and both original mission definition files. See `SOURCE_PRESERVATION_1_2_1.json` for the final file audit.

**Result:** frontend/backend type checking, production builds, all 150 Node tests and two critical rendered-browser scenarios passed. The code fixes are verified within the scopes below. No public hosting deployment, user-device performance result or guaranteed 60 FPS is claimed.

## Changes tied to the reported problems

| Reported problem | Verified implementation |
| --- | --- |
| Local driving repeatedly jumps/corrects | Server-authored `ackSince`; monotonic input replay, each interval integrated once, bounded correction-only smoothing, no new-input backdating after a stalled frame |
| Teammates slow down and jump forward | Gradual interpolation-buffer adjustment; clock reset after a genuine paused-server reconnect gap; common carrier/passenger/cargo transform |
| Water and animations step at snapshot rate | Separate smoothed presentation clock; authoritative mission time remains unchanged |
| Excess rendering work while driving | Full-world mirror refresh budget at 20/24/30 Hz for High/Ultra/Cinematic; main view/waves retain their normal rate; reverse camera does not repaint the shared reflection |
| Graphics becomes blurry too early | Expensive optional effects reduced before resolution; actual display scale used; automatic 0.75 floor; saved texture setting preserved; isolated stalls and old GPU samples no longer repeatedly lower quality |
| Optional effect memory retained | AO, bloom and depth-of-field targets are created only while enabled and disposed when disabled |
| Escape does not pause/resume | Explicit Escape/P handling, focused-menu keyboard navigation, neutral/braked online controls, graphics settings in pause, clean Main menu room exit |
| npm installation warnings | Exact reviewed script approvals and targeted removal of obsolete `cache-dir` environment keys from Vercel commands |

## Executed checks

Runtime: Node **24.22.3**, npm **11.19.1**, Linux. Browser: Chromium **158.0.8127.0**, ANGLE/Vulkan **SwiftShader software WebGL2**. The test browser was an external development tool and is not part of game dependencies or the ZIP.

| Check | Outcome and scope |
| --- | --- |
| `npm ci --no-audit --no-fund` | Installed the 170 locked packages successfully. The original unreviewed-script warnings were reproduced before the approvals were added. |
| `npm install-scripts ls` | After the policy fix: no packages with unreviewed install scripts. An unrelated development-host `http-proxy` environment warning was left intact. |
| `npm run build:all` | Frontend and backend TypeScript checks, Vite production build and esbuild Node backend compilation all passed. |
| `npm test` | **150 passed, 0 failed, 0 skipped**, approximately 23.75 seconds. Includes real 2/3/4-client rooms, ownership/reconnect, rescue/cargo/ferry/crane/helicopter/mission regressions, production origin/input checks and graphics-resource tests. |
| New prediction/interpolation regressions | Fifteen combinations of 15/30/60 Hz synthetic rendering and 50/100/150/200/300 ms RTT; jitter, turning/braking after a 250 ms rendering stall, input chronology, attached cargo/passengers and ten-second paused-clock recovery passed. |
| Real local WebSocket latency matrix | Four real SDK clients through an ordered HTTP/WS relay passed all five RTT conditions, jitter, omitted complete application inputs/presentation snapshots, braking convergence and same-session reconnection. `NETWORK_CONDITIONS_REPORT.json` contains the actual results. No transport delta patches were dropped. |
| Compiled production, two rendered browser sessions | Passed. Different graphics settings; shared original fleet; real truck controls and teammate observation; Escape/P from focused menu buttons; local braking while the guest's mission time continues; team restart and restored HUD input. About 96.3 seconds. |
| Compiled production, single-player graphics/pause | Passed. Escape open/resume/reopen; High and Ultra pipelines each rendered two measured frame intervals with no captured page/shader or asset errors; settings did not advance paused mission facts; Escape closed settings; Main menu returned to the original menu. About 51.3 seconds. |

The browser run used `playwright.production.config.ts`, which serves the actual compiled frontend and backend. It did not merely exercise a mock lobby or development-only simulation. Existing fixture-based objective tests isolate physical interactions; they are not all full human input-only campaign playthroughs.

## What the measurements establish

The deterministic straight-driving comparison reduced per-snapshot p95 prediction correction from **0.667–0.923 metres to 0.013–0.036 metres** over the five RTT cases at a synthetic 60 Hz rendering clock. No backward presentation frames occurred in any of the fifteen updated straight-driving cases. See `NETWORK_SMOOTHNESS_FIX.md` for the complete before/after table and methodology. A synthetic render clock is not a measured browser frame rate.

The local four-SDK-client benchmark ran about three seconds stationary and three seconds driving. Driving advanced 3.033 simulated seconds over 3.043 wall seconds, delivered about **19.72 incoming messages/second and 8,890 payload bytes/second per client**, and measured a **1.3824 ms p95 simulation tick** on this development host. This excludes TLS/TCP overhead and does not establish Render Free capacity; the clients/server ran locally in one process. The exact record is in `SMOOTHNESS_RESULTS.json`.

The graphics host is severely limited software rendering. The unchanged Medium baseline at 800×600 measured 8 intervals at approximately **0.47 FPS**. The new High/Ultra functional smoke used a different 640×400 paused scene and only 2 intervals per preset: approximately **0.69/1.22 FPS**, respectively. These are too short and different to compare as a speedup, and they do not establish smooth play on this host or consumer hardware. The repeatable graphics evidence is the bounded reflection cadence, disabled-pass allocation/disposal, adaptive-budget tests and successful actual shader/pass rendering. Raw current smoke measurements are retained in `SMOOTHNESS_RESULTS.json`.

## Deployment requirements

- Deploy **both frontend and backend at 1.2.1**, because the new acknowledgement field changes the protocol. The backend `/health` must report `protocolVersion: "1.2.1"`.
- Render auto-deployment remains off. Use **Manual Deploy → Deploy latest commit** between games, then deploy the same release on Vercel. Restarts end existing in-memory rooms; create a new room afterwards.
- Keep the existing real `VITE_MULTIPLAYER_URL` when the backend host has not changed, and keep the exact current website origin in backend `ALLOWED_ORIGINS`.
- The supplied service remains **Free**, one instance, one 2–4-player room. Current official Render specs list **0.1 CPU / 512 MB**; free service sleep, restarts and usage limits remain. No paid resource or account change was made.
- `UPDATE_BANGLA.md` explains the exact VS Code, Render and Vercel update steps. `docs/BUILD_WARNINGS.md` explains the warning fixes and project override behavior.

## Not verified by this release

Actual public Render/Vercel deployment, real public WSS gameplay from separate countries, consumer GPUs, actual Microsoft Edge/macOS Safari/iOS/Android devices, fresh Firefox/WebKit runs, a Docker image execution, multi-hour soak/capacity tests and every mission completed manually by four humans remain unverified. Earlier reports retain their original historical scopes. No GitHub push or live cloud mutation was performed.

Official hosting limits: <https://render.com/docs/free> and <https://render.com/docs/compute-plans>, checked 6 December 2026. A resource-limited free service and arbitrary internet links cannot be promised competitive-game latency or zero stutter.
