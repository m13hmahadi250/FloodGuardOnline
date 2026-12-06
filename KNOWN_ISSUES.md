# Release 1.2.1 update

The current movement/graphics/pause verification is [SMOOTHNESS_VERIFICATION.md](docs/SMOOTHNESS_VERIFICATION.md). The previous 1.2.0 reports remain historical. Protocol 1.2.1 requires deploying both frontend and backend. Real Render Free performance and the user’s own GPU/network have not been measured here; local simulated latency and software-rendered browser checks are identified separately.

# Known issues and implementation boundaries — 1.2

The release contains actual single-player and 2–4 player shared expedition gameplay. These tables state the remaining differences and limits. See [UPGRADE_STATUS.md](UPGRADE_STATUS.md) for the complete scope and [docs/FINAL_VERIFICATION.md](docs/FINAL_VERIFICATION.md) for current executed evidence.

## Gameplay and physics

| Area | Current behavior and remaining boundary |
| --- | --- |
| Truck falls/recovery | Online west-embankment falls recover immediately onto the road; at an unsupported east-apron edge the truck stops at its previous supported position. The original approximately 3.2-second fall/splash/recovery animation remains single-player presentation. |
| Unattended ferry | Releasing online ferry controls stops the vessel. A crew member must remain at the helm while teammates walk on its moving deck; the single-player latched throttle is not used online. |
| Rescue-launch capacity | Human passengers, villagers and cargo share the original four rescue/cargo places, with the driver separate. A full crew may need another trip or leave crew at a landing to board a family. The original canopy ambulance retains its dedicated stretcher bay. |
| Helicopter transition | The original clinic-to-launch mission transition returns the crew to the embarkation point. This remains a scripted transition rather than a newly continuous walk back from the clinic. |
| Water/support | The server uses mean-waterline navigation and cargo-support geometry with bounded physical trim. Analytic waves and extra rain/foam remain presentation. No volumetric flood, breaking-wave or underwater solver is implemented. |
| Vehicle dynamics | Load, wind, wetness, draft, throttle inertia, traction and sling response extend the existing custom physics. They are bounded playable approximations, not manufacturer-calibrated vehicles, independent suspension rigid bodies, deformable tyres, blade-element aerodynamics or a general rope solver. |
| Trailer missions | Every supplied mission has `trailer: false`. The original trailer artwork, single-player path and articulation helpers are retained. A new trailer-enabled online mission still requires its dock/cargo/embarkation integration and regression coverage; it is not claimed tested. |

The former online default-fleet restriction, missing foot jump and inability to remove a disconnected reserved seat are resolved in 1.1. All three original truck/boat variants are host-selectable, jump is authoritative, and removing a reserved seat cancels its reconnect token. The new behaviors have dedicated regression cases.

## Visual and audio fidelity

The upgrade adds substantial real model, material, weather, water, camera, sound and interface work around the original assets. New artwork is procedural geometry/textures and synthesized sound, not a downloaded photogrammetry collection. It does not claim AAA photorealism, a motion-capture animation pack, clothing simulation or full-body ragdolls. Existing boarding IK is preserved; a new whole-body terrain IK solver is not implemented.

WebGL rendering includes optional AO, bloom and depth of field. There is no WebGPU path, ray tracing, screen-space reflection pass, temporal upscaler or motion-blur post-process. Water uses the retained planar reflection technique. Small wind-driven leaf/cloth deformations keep approximate static shadow geometry. Puddles and added bank details do not introduce collision planes.

Low hides optional vehicle fittings but does not decimate the core vehicle meshes. Detailed models have more triangles than the baseline despite fewer fixed mesh objects. Advanced effects can be expensive; use Auto/Low on limited devices and compare the actual performance panel. A graphical preset is a collection of budgets, not a guaranteed frame rate. Disabling post-processing also disables its dependent AO/bloom/DOF effects.

The spatial engine mixer uses distance attenuation and panning with a capped voice pool. It does not implement acoustic occlusion, Doppler or recorded manufacturer-specific engines. Browser audio starts only after permitted user interaction. Physical audio-output and gamepad/touch-device checks were not performed in this environment.

## Sessions and hosting

- **A dedicated backend is required.** A static frontend or Vercel deployment alone does not create the room simulation. Configure the public WebSocket endpoint and exact origin allowlist in [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md). The existing public website has not been redeployed by this release.
- **Rooms are held in memory.** A temporary client drop can reconnect within the configured reservation. A server restart/redeploy ends its rooms; container health/restart handling restores service, not mission progress.
- **One server process/replica is supplied.** There is no durable checkpoint database, shared room registry or cross-instance routing setup. The supplied Render Free `MAX_ROOMS=1` is an admission limit (one 2–4-player room), not a verified capacity target. Free-host cold starts, restarts, and resource/usage limits apply; no free-tier performance guarantee is made.
- **Fresh joins stop when the mission starts.** Reserved sessions can reconnect. New players or expired reservations need a new lobby. Host moderation transfers to a connected teammate when required.
- **Guest identities are not accounts.** Private codes invite players; they are not account passwords or persistent bans. Origin restrictions do not authenticate native clients. Keep reconnect tokens private.
- **Proxy rate limits require correct ingress configuration.** HTTP, WebSocket and room checks share normalized client addressing. The supplied Render configuration trusts one ingress hop; direct hosting ignores forwarded headers. Verify the proxy topology before adding another CDN/proxy.
- **Endpoint settings are embedded at frontend build time.** Rebuild after changing `VITE_MULTIPLAYER_URL`, `VITE_MULTIPLAYER_SERVERS` or an explicit `VITE_PUBLIC_APP_URL`. Public play uses a common secure internet endpoint and never requires a shared LAN.
- **Protocol versions must match.** Release 1.2.1 adds authoritative input timing and requires the 1.2.1 frontend and backend. Deploy them together between sessions.

## Verification and performance

The automated checks separate pure simulation, real HTTP/WebSocket clients, rendered browsers and screenshots. They do not all establish the same thing. The 50/100/150/200/300 ms matrix uses a controlled local WebSocket delay/jitter relay. Application inputs and complete decoded snapshots are deliberately omitted; transport/state-patch bytes are not dropped. This does not reproduce TCP packet retransmission or establish public internet performance. Selected mission tests use explicit server-side checkpoint/destination fixtures to isolate interactions. Dedicated road, ferry, crane and rescue-navigation cases exercise real controls; fixture-based objective checks are not full input-only playthroughs from each mission's beginning.

The graphics test host uses Chromium/ANGLE/SwiftShader software rendering. Its short samples are slow and do not establish playable performance on that host or performance on consumer GPU hardware. Several simultaneous full scenes can saturate the software renderer even though server simulation and input transmission continue. The new measurement panel records actual render intervals; [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md) publishes the measured limits without claiming 60 FPS.

No manual completion of all six missions by four human players, real WAN deployment, multi-hour soak, consumer-GPU benchmark, physical mobile/controller test, Safari/Firefox device matrix, Docker image execution or provisioned cloud deployment has been performed here. Do not infer those results from passing local Chromium, Node or build tests. Original supplied assets and mission definitions are audited separately in the release preservation report.

## Cooperation and regional scope

The original mission outcomes now have a server-authored crew task plan, flexible assignment/acceptance, disconnect reassignment, optional preparation/navigation/spotting work and verified completion. Stopped vehicle passengers and nearby landing crew can perform supported real supply/NPC interactions, allowing parallel duties. This preserves the original mission requirements and single-player definitions; it does not create a wholly new campaign or guarantee that every route has four simultaneous vehicle jobs.

Text chat, 19 quick commands, bounded shared markers, task updates, a live expandable map and team report are included. Voice chat, video, persistent social accounts and a separate moderation service are not included. Mission rewards remain the original shared outcome/report, not a persistent economy. Some tasks are advisory/optional; they cannot unlock or manufacture physical mission progress.

Optional region selection probes real health-request latency and pins invitations to the room's host. Each region is an independently deployed process; there is no cross-region replicated registry, automatic migration or recovery after regional server failure. Binary schema changes prioritize high-frequency poses and lower-frequency mission/coordination facts, but there is no new general spatial interest server or per-client entity-visibility filtering. Global teammates/objectives remain visible to the small 2–4 crew.

Chrome/Edge share Chromium technology, but a Chromium automation result is not a separate Microsoft Edge installation test. Linux Playwright WebKit checks do not certify macOS/iOS Safari hardware. Firefox UI/network and any unavailable WebGL coverage are separately identified in the final report. These limits are not claims of browser-wide failure; real-device checks are still needed.
