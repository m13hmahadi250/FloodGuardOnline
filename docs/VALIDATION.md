> Historical report supplied with the original project. These measurements are not the 1.1 release results; see [TEST_REPORT.md](../TEST_REPORT.md) and [PERFORMANCE_REPORT.md](../PERFORMANCE_REPORT.md) for current verification.

# First rescue mission · browser validation

Base release: Floodguard Rescue HUD, commit 11bfbb18. The existing React, TypeScript, Vite and Three.js campaign is the test subject. No standalone demo was substituted.

## Results

| Check | Observed result |
| --- | --- |
| Type checking and production build | TypeScript completed without errors. Vite produced the static site in dist. |
| Mission entry and progress | All six existing missions opened and deployed in the production browser build. Mission 1 saved at the river, then resumed at stage 5 after a fresh navigation. Missions 2–6 were startup checks. |
| Brake and simulation rate | From 10 m/s, the unloaded truck stopped after 4.343 m. Drivers stepping the same simulation at 30, 60 and 120 Hz ended at z = 973.657 m with zero speed. These are simulated rates. |
| Roadside wall and wet turn | The truck stopped at z = 703.775 m against the visible wall with zero speed. From 6 m/s, 0.5 s of equal steering produced 0.289 rad heading change on dry road and 0.282 rad in the wet patch. |
| Road, ramp and ferry | Drove to the depot, loaded supplies and drove the approximately 731 m approach. The truck drove aboard and passed deck parking checks. The ferry traversed both buoy gates under throttle and steering, and entered the transfer berth facing east at 0.23 m/s. The normal mooring action succeeded. |
| Crane | The crane picked up, raised, traversed, lowered and released both the launch and its supplies. The test aligned the initial hook before applying the hoist and trolley controls. |
| Hull response | At closed throttle the launch drifted about 0.90 m in 3.33 simulated seconds, with measurable pitch and roll. Bow-first under throttle, the launch centre stopped at z = −348.34 by the family jetty. At the concrete apron in front of the crane it stopped at z = −102.76: the bow met the z = −100 face. |
| Rescue at a moving berth | Holding E brought both villagers aboard. At school the normal handoff registered both villagers as sheltered and completed mission 1. The production build independently rendered boarding and completed the pickup/drop-off under E input. |
| Browser errors | No uncaught page exceptions or shader compile errors were reported in the production capture or six startup checks. |

Both river legs were subsequently traversed by steering and throttle, reaching the family and school interaction radii and returning two passengers without a position reset along the two river routes.

The longer simulation used a browser test copy with manual time stepping and rendering suppressed during accelerated runs. It used the game's control, collision and objective logic. Setups positioned the player for precise parking, helm interactions, the crane bay and the independent collision probes. The unmodified production capture used the existing debug camera and stage positioning. The checks establish playable transitions and the rescue outcome. A single unaided real-time drive from the menu through every precision manoeuvre remains to be tested.

## Performance at the family landing

Linux x86_64, AMD EPYC 9V45 host, headless Chromium 158.0.8127.0, ANGLE/Vulkan SwiftShader software renderer. Browser viewport 800 × 520, device pixel ratio 1. Low uses a 0.85 render ratio and a coarser terrain index. High renders at the device ratio with live water reflections and shadows. Adaptive resolution was off. Each preset started in a new browser process on localhost.

| Preset | Navigation to campaign initialisation | Average rendered FPS over 48 animation intervals |
| --- | ---: | ---: |
| Low | 3.44 s | 4.34 |
| High | 7.61 s | 2.53 |

The load timer ends when the mission controller becomes available. Streaming of optional textures and audio can continue. Frame sampling began after positioning the camera and discarding 12 initial frames. These are short local samples on a CPU renderer. Both fell below real-time playability on this host. Download time over a public Vercel connection, mobile battery use, and hardware-GPU performance were not benchmarked.

## Screenshots and remaining coverage

[Before](before.jpg) · [After](after.jpg) · [Boarding in progress](boarding.jpg). Before and after use High, mission 1, fixed camera (−144, 4.8, −338), looking at (−154, 1, −352). River time advances during both captures.

Field and animation references are in [REFERENCES.md](REFERENCES.md). The rig uses procedural joint targeting. Per-joint slip in centimetres, human gait against motion capture, device/gamepad play, and complete playthroughs of the remaining missions were not measured. Shared materials, household variants, hull contacts and boarding code apply wherever the campaign uses them. Location-specific dressing was concentrated around the first rescue and related landings.
