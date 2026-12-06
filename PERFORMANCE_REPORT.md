# Flood Guard performance evidence — 1.1

> Historical v1.1 report. For current 1.2.1 movement, rendering and pause checks, read [docs/SMOOTHNESS_VERIFICATION.md](docs/SMOOTHNESS_VERIFICATION.md). The [1.2.0 verification](docs/FINAL_VERIFICATION.md) also remains historical. Prior observations below are not re-labelled as current benchmark results.

The upgrade has measured rendering, model-inventory and multiplayer-cost evidence. **It does not have a measured consumer-GPU 60 FPS result.** The available browser uses ANGLE/SwiftShader software rendering. Its short advanced-rendering samples were approximately 1–3 FPS, which establishes that the pipeline renders correctly in this environment, not that it meets the intended playability targets on real hardware.

The measurements below deliberately distinguish renderer counters, model construction counts and server/network timings. They are different workloads and cannot be combined into an inferred whole-game speedup.

## Evidence files

| File | What was measured |
| --- | --- |
| [docs/RENDER_BENCHMARK.json](docs/RENDER_BENCHMARK.json) | Final upgraded rendering integration run: six short frame windows, runtime/capability identity, options, frame intervals, draw/triangle counters, CPU submission time and available timer-query results. |
| [docs/MODEL_BUDGETS.json](docs/MODEL_BUDGETS.json) | Before/after constructor inventory for four original models, against `coop-v1-baseline` / `f4acf95b59196ce5b1585e6df2805f8f6ea25945`. |
| [docs/NETWORK_BENCHMARK.json](docs/NETWORK_BENCHMARK.json) | Four local SDK clients with the realism response/telemetry layer: payload bytes, patch frequency and server tick cost. |
| [docs/NETWORK_BENCHMARK_BASELINE.json](docs/NETWORK_BENCHMARK_BASELINE.json) | Earlier four-client payload/tick sample for the same idle/driving scenarios. |
| [docs/BROWSER_BENCHMARK.json](docs/BROWSER_BENCHMARK.json) | Retained earlier four-context co-op diagnostic. Its three-frame window is too small for a stable performance conclusion and is not the baseline for the new one-context measurements. |
| [docs/COOP_RENDER_BENCHMARK_V11.json](docs/COOP_RENDER_BENCHMARK_V11.json) | Current four-rendered-browser rescue verification: four frame intervals during real shared cargo/NPC gameplay. A functional stress diagnostic, not a stable benchmark. |

## 1. Actual rendering conditions

The final realism integration run passed **4/4 browser tests** with no captured page, shader/WebGL or asset-loading errors. Its recorded capture time is **6 December 2026, 02:53 Bangladesh time** (`2026-12-05T20:53:31.369Z` in the raw file).

| Condition | Recorded value |
| --- | --- |
| Browser | Headless Chromium 158.0.8127.0 |
| Graphics backend | ANGLE/SwiftShader software WebGL |
| OS/runtime | Linux x64, Node.js v24.22.3 |
| Host-reported CPU | AMD EPYC 7763 64-Core Processor; the report does not establish how much host capacity the execution container exclusively received |
| Browser work | One context, one page, one Playwright worker |
| Viewport | 640 × 480 CSS pixels, device scale factor 1 |
| Scene | Original single-player mission 1 spawn view, mission paused during the comparison |
| Sampling | Measurements reset after selecting each pipeline; at least eight rendered-frame intervals collected, with a 30-second wait bound |
| Other workloads | No parallel rendered browser or multiplayer load test during these samples |

Auto selected Low on the detected software renderer. The advanced samples used their named object/water/shadow presets with adaptive resolution disabled. AO was explicitly enabled for all three advanced checks, although it is normally off in the default High preset. Depth of field was explicitly enabled in the Cinematic check; it is normally off in every preset. These are integration configurations, not a ranking of untouched default presets.

The actual pixel ratio was 0.85 for Auto and 1 for the advanced samples. Presets permit a higher maximum ratio, but the test context's device ratio was 1. Full launch arguments and the exact resulting options are retained in the raw JSON.

## 2. Short rendering samples

| Integration profile | Frame intervals | Window | Observed FPS | p95 frame interval | Mean CPU render submission |
| --- | ---: | ---: | ---: | ---: | ---: |
| Auto → Low | 9 | 3.383 s | 2.660 | 1,166.6 ms | 8.84 ms |
| High, AO and reflections | 8 | 3.717 s | 2.153 | 916.7 ms | 23.24 ms |
| Ultra, AO and reflections | 8 | 3.700 s | 2.162 | 816.6 ms | 20.33 ms |
| Cinematic, AO/reflections/DOF | 8 | 7.433 s | 1.076 | 1,883.2 ms | 29.50 ms |

| Integration profile | Last-frame draws | Last-frame triangles | Geometry objects | Texture objects | Latest completed timer query |
| --- | ---: | ---: | ---: | ---: | ---: |
| Auto → Low | 179 | 156,796 | 182 | 45 | 320.18 ms |
| High, AO and reflections | 598 | 1,118,196 | 253 | 79 | 636.47 ms |
| Ultra, AO and reflections | 785 | 1,772,376 | 253 | 79 | 437.44 ms |
| Cinematic, AO/reflections/DOF | 887 | 2,136,961 | 253 | 80 | 452.36 ms |

The FPS value is the number of collected frame intervals divided by their accumulated duration. CPU render submission is the mean synchronous JavaScript duration around rendering; it is not total process CPU utilization. The timer-query result is the latest completed asynchronous query, not a window mean. On SwiftShader that result describes the software graphics pipeline, not a physical GPU.

Draw and triangle counts cover the complete enabled rendering pipeline, including reflected and auxiliary passes. A static water view can reuse its previous mirror image, so these **last-frame counters can alternate**. Geometry and texture numbers count renderer-managed objects, not bytes of VRAM or total memory.

The windows have no extended thermal or steady-state warm-up. Recent texture uploads, shader compilation, scheduling and the shared execution environment can influence them. The slightly higher Ultra FPS than High in this short run is not evidence that Ultra is faster. There is no controlled baseline-frame-time comparison from which to claim an FPS improvement.

### Four rendered co-op clients

The final four-browser mission-2 rescue test passed with four complete rendered views at 640 × 480, Custom low budgets, 0.75 pixel ratio and shadows/reflections disabled. During that test, one observed page recorded **4 frame intervals in 6.0084 seconds: 0.666 FPS**, with an 800 ms median and a 4,049.8 ms p95 interval. The raw sample is `docs/COOP_RENDER_BENCHMARK_V11.json`. The four browsers were sharing the same software-rendering host; these tiny measurements include scheduling/compilation stalls and do not represent four hardware-accelerated computers. This is poor rendering performance on that setup. It demonstrates why control transmission must be independent of rendering and is not presented as a speedup over the earlier, differently sampled diagnostic.

## 3. Controlled water geometry result

The integration test separately held the camera, mission, AO and depth-of-field configuration fixed, disabled reflections for **both** samples to eliminate mirror reuse, and changed only water tessellation.

| Controlled configuration | Water grid | Visible triangles per water surface | Last-frame pipeline triangles | Draws |
| --- | ---: | ---: | ---: | ---: |
| Cinematic pipeline, fine water, reflections off | 192 × 192 segments | 73,728 | 2,136,961 | 887 |
| Same pipeline, Low water, reflections off | 48 × 48 segments | 4,608 | 1,929,601 | 887 |

The measured pipeline triangle count fell by **207,360 triangles**, or **9.70%** of this particular full-frame count. The reduction equals the 69,120-triangle surface difference across the three enabled scene passes. The unchanged draw count is expected: tessellation changes geometry size, not the number of objects drawn. The test also confirmed that the paused mission state did not change.

The short frame windows were 1.197 and 1.798 FPS respectively. Those values are retained as raw observations; this report claims the controlled geometry reduction, not a stable percentage FPS gain.

Water quality has real budgets of 48, 96, 144, 176 and 192 segments per side. Replacing the budget disposes the old geometry. Selecting the same budget reuses existing buffers. Reflection visibility is independent of that setting.

## 4. Model detail and batching inventory

The model inventory constructs the actual model functions in Node using Three.js geometry and a stubbed Canvas2D context. It has no WebGL renderer. It counts visible mesh objects and triangles, including the instance multiplier, before frustum culling or animation-driven changes.

| Original constructor | Baseline mesh objects | Upgraded mesh objects | Mesh-object change | Baseline visible triangles | Upgraded visible triangles |
| --- | ---: | ---: | ---: | ---: | ---: |
| Relief truck, `createTruck(false)` | 127 | 57 | −55.1% | 29,950 | 58,656 |
| Rescue helicopter | 48 | 38 | −20.8% | 13,258 | 38,482 |
| Cargo ship | 54 | 38 | −29.6% | 13,568 | 36,244 |
| Uniformed rescuer with life jacket and helmet | 42 | 41 | −2.4% | 10,570 | 18,248 |

Fixed parts were batched while the detailed models gained geometry. Triangle counts increased by approximately 95.8%, 190.3%, 167.1% and 72.6% respectively. The inventory demonstrates that added detail did not require a separate mesh object for every fitting. It does **not** demonstrate a measured reduction in renderer draw calls or an FPS gain: material groups, shadows, transparency and post-processing affect actual draw work.

The truck measurement excludes the original garage overlay and keeps its constructor-hidden third axle hidden. Only these four constructors are included; the inventory does not represent the boat, ferry, crane, trailer, scenery or a complete mission. Transparent meshes may be counted when their visibility flag is true. Exact options, source paths and these limitations are in the JSON.

## 5. World/detail budgets and implementation savings

The environment module uses seven or eight 125-metre road tiles across the supplied missions. Five puddle meshes and two shoulder strips within each tile were merged into two material batches. Together with instanced aggregate and reeds, each tile has **four potential detail draws instead of nine** before frustum/range culling. This is an actual batching change in the added geometry, not a before/after whole-game draw-call benchmark.

Other bounded work includes:

- Rain: one recycled line batch, capped at 96/240/420/600/720 streaks from Low through Cinematic, before user multipliers.
- Nearby rain impacts: one instanced pool, capped at 20/50/90/125/160 rings.
- Tagged material moisture and tile-range checks: cached references updated at 5 Hz; no per-frame full-scene discovery traversal.
- Bank driftwood: shared geometry and instancing, transforms updated at 10 Hz, with lower-quality count limits.
- Vegetation and cloth wind: vertex-shader deformation; no individual plant network entities.
- GTAO: actual half-resolution working buffers, bounded radius and eight samples; optional and disabled in default Low/Medium/High presets.
- Optional post-processing: loaded on demand; direct rendering remains available when disabled or unsupported.
- Water mirrors: skip auxiliary AO/DOF override passes so those passes neither recursively render a mirror nor replace its colour texture with normals/depth.
- Repeated quality changes: explicit render-target/material/geometry disposal, including resources omitted by the installed add-ons' disposal methods; timer queries are closed and released.
- Quality controls: render-only frame caps, bounded adaptive resolution, texture-size-aware pixel ratio and capability-based Auto selection. These do not select a different authoritative physics model.

These choices bound work and eliminate specific repeated operations. No isolated timing experiment was run for each one, so they are architecture/resource improvements, not individually measured frame-rate gains.

## 6. Multiplayer payload and server ticks

The local network sample used Node.js v24.22.3, one server process and four SDK clients. Each scenario lasted approximately three seconds. The server synchronized the existing moving road traffic in both scenarios and the new response telemetry. Initial full state and TCP/TLS overhead were excluded; the bytes below are WebSocket message payload received by each client.

| Scenario | Baseline B/s/client | Realism sample B/s/client | Change | Messages/s/client |
| --- | ---: | ---: | ---: | ---: |
| Four seated crew, truck stationary | 4,062 | 4,189 | +3.13% | 19.76 |
| Four crew, authoritative truck acceleration | 5,196 | 5,744 | +10.55% | 19.86 |

| Scenario | Simulation ticks | Simulation duration | Tick p50 | Tick p95 | Maximum observed tick |
| --- | ---: | ---: | ---: | ---: | ---: |
| Stationary truck | 90 | 3.000 s | 0.4278 ms | 1.7786 ms | 7.4543 ms |
| Accelerating truck | 91 | 3.033 s | 0.3635 ms | 0.7383 ms | 3.0586 ms |

Both movement-only scenarios recorded **zero changes to the discrete mission JSON**. Position, traffic, player, cargo and physical-telemetry fields use schema deltas, while the shared environment configuration remains stable. Rain particles, reflections, foliage and skeletal poses are not streamed individually.

The measured additional response/telemetry work increased payload and tick cost; this report does not describe it as a networking performance gain. These short same-process measurements do not establish WAN latency, TLS cost, production concurrency, many-room capacity or long-run memory behavior.

This benchmark was captured after the response/telemetry layer and **before the later fleet-selection/authoritative-jump additions**. It is a preserved measurement of the supplied idle/driving scenarios, not an active-jump traffic benchmark or a fresh capacity measurement of every final feature. The implementation still targets a 30 Hz room update, 120 Hz integration substeps, 20 Hz patches and 30 Hz input transmission; those rates are architecture settings, not capacity guarantees.

## 7. Reproduction and outstanding measurements

The browser check is in `tests/browser/realism.spec.ts`; it writes the rendering JSON after its serial run. Use one worker and a software Chromium configuration for the same Auto-detection assertion. The exact executable identity and launch flags from this environment are recorded in the JSON; the `/tmp/chromium` location is environment-specific, not a project dependency.

```sh
npm ci
npx playwright install chromium
PLAYWRIGHT_CHROMIUM_ARGS='["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]' npx playwright test tests/browser/realism.spec.ts --workers=1
node --import tsx tests/network-benchmark.ts
```

The Playwright configuration starts the local frontend and backend. Do not run other rendered browsers or a network load test simultaneously when comparing the short renderer windows. Changing browser version, host allocation, viewport, cache state, driver or flags changes the experiment. The normal project tests do not require the environment-specific Chromium binary used here.

Still unmeasured: representative consumer-GPU sustained FPS/frame pacing; Safari/Firefox/mobile GPU performance; peak memory/VRAM bytes; CPU utilization; cold-cache loading time; production internet latency and bandwidth; long soaks; and realistic multi-room capacity. Hardware targets remain engineering goals. Final functional coverage and remaining feature limitations are recorded separately in [TEST_REPORT.md](TEST_REPORT.md) and [KNOWN_ISSUES.md](KNOWN_ISSUES.md).
