# Flood Guard graphics architecture — 1.1

This release extends the existing React, TypeScript and Three.js project. The expedition still runs through `src/relief.ts`; the original map survey, six mission definitions, vehicle roots, boarding paths, cargo anchors and game route are retained. The separate original React village/menu scene is also retained. No alternative game engine or replacement map was introduced.

## Rendering and authority

The dedicated server determines shared weather configuration, mission time, motion, ownership, cargo, NPC facts and results. The browser uses those facts to position the original scene and draw local detail. A player selecting Low and another selecting Cinematic still use the same collision survey and simulation coefficients. Graphics options are explicitly normalized as presentation fields and never enter an input packet or room setting.

`src/graphics/presentationRenderer.ts` wraps the existing WebGL renderer. It maintains the optional post-processing pipeline, a rendering-only frame cap, capability detection and actual render measurements. Simulation and the independent network input timer continue when a display frame is skipped. The renderer retains the original ACES tone mapping and explicit sRGB output. `HDRLoader` replaces the deprecated `RGBELoader`; existing HDR and PBR asset files are unchanged.

The optional pipeline is loaded on demand from `postEffects.ts`:

1. Render the original scene in linear colour.
2. Apply optional half-resolution ground-truth ambient occlusion, with bounded radius and eight sampling directions.
3. Apply restrained, thresholded bloom to bright surfaces.
4. Apply optional depth of field with a user-controlled focus distance.
5. Apply a subtle colour balance and edge treatment.
6. Perform the renderer's output colour/tone conversion through `OutputPass`.
7. Apply the optional post-process edge antialiasing pass.

The AO pass allocates its actual working buffers at half resolution. It does not first allocate a full-size working set on each resize. The water mirror skips auxiliary normal/depth passes so AO and depth of field cannot overwrite its colour reflection. Optional passes have explicit disposal, including upstream materials not released by the installed add-on's own dispose method. GPU timer queries are closed and released on teardown or disjoint results.

Low and Medium use direct rendering by default. A device without floating-point render-target support also falls back to direct rendering. Failure to load the optional effects module leaves the direct renderer operational. This is a WebGL renderer, not a WebGPU implementation or ray tracer.

## Quality presets and real controls

`quality.ts` defines Low, Medium, High, Ultra, Cinematic, Auto and Custom. `graphicsPanel.ts` presents the controls in the existing expedition HUD, stores a validated `floodguard.graphics.v2` record and migrates the original display settings. Invalid stored values are clamped or replaced; unrelated gameplay fields are discarded.

| Default setting | Low | Medium | High | Ultra | Cinematic |
| --- | ---: | ---: | ---: | ---: | ---: |
| Maximum device pixel ratio | 0.85 | 1.1 | 1.35 | 1.65 | 2 |
| Shadow map side | Off | 1,024 | 1,024 | 2,048 | 2,048 |
| Planar water reflection | Off | Off | On | On | On |
| Water grid segments per side | 48 | 96 | 144 | 176 | 192 |
| View distance, metres | 420 | 540 | 680 | 850 | 1,000 |
| Vegetation multiplier | 0.35 | 0.55 | 0.8 | 1 | 1 |
| Post-processing / bloom | Off | Off | On | On | On |
| Ambient occlusion | Off | Off | Off | On | On |
| Frame cap | 30 | 60 | 60 | 60 | Unlimited |
| Adaptive resolution | On | On | On | On | Off |

Depth of field is optional and off in every default preset, including Cinematic, so rescue targets remain readable. Enabling AO, bloom or depth of field also enables their parent pipeline. Custom settings expose reflections, shadow size, water mesh detail, 1K/4K road material selection, particles, vegetation, camera shake, field of view, camera mode, frame cap and diagnostics. The antialiasing switch controls the post-process edge pass; it does not recreate the renderer's WebGL context.

Auto selects Low on detected software renderers, Medium on coarse-pointer devices and High otherwise. This is a capability-based starting choice, not a measured hardware ranking. Adaptive resolution then changes drawing-buffer scale within bounds using observed frame intervals. Pixel ratio is also capped against the maximum texture size. No preset alters boat draft, traction, weather intensity used by physics, collision envelopes or mission interaction ranges.

## World, architecture and water

`environmentRealism.ts` adds detail around the existing survey: feathered puddles, shoulder gravel, exposed bank sediment, reeds, flood-response sacks, sagging utility wires and shallow bank-edge driftwood. Driftwood excludes navigation and mission landing envelopes. Reeds exclude the paved road and optional bypass. Buildings retain their footprints and gain gutters, downpipes, porch seams, foundation bracing, shutters, door hardware, hanging fabric and water jars.

Cached materials carry fine metal oxidation, roof screws, woven fibre, plaster grain, damp marks and roughness variation. Moisture updates at 5 Hz. Wind bends foliage and loose cloth in shaders. Repeated decorations use instancing or fixed geometry batches. Road details are divided into 125-metre tiles with range-based visibility; fixed puddle and bank meshes are merged by material. There is no per-frame traversal of the whole scene to discover these materials or joints.

Water retains the original long-wave height sampler and river depth chart. Added rain normals, broken sediment/foam wash, grazing response and weather-dependent distortion use the shared mission clock. Water tessellation is a real geometry replacement; changing it disposes the old geometry, and repeating the same setting reuses buffers. Reflection quality is controlled independently. The scene also has moving monsoon cloud layers, weather-dependent haze and lighting, bounded storm illumination, and wind-responsive rice and landing vegetation.

The procedural sky vertex transform ignores camera translation and stays at the far plane. Its finite helper sphere therefore cannot expose a black background when a debug camera moves over a kilometre, or when a reflection/inset uses a different camera. This was corrected after inspecting the actual rainy-mission comparison images.

Rain streaks and impact rings use recycled batches with explicit populations. At Cinematic their ceilings are 720 streaks and 160 nearby rings; Low ceilings are 96 and 20 before user multipliers. Driftwood transforms update at 10 Hz. Rain, foam, foliage and cloth need no individual network entities. Detailed APIs, budgets, exclusions and disposal behavior are in [GRAPHICS_WORLD_NOTES.md](GRAPHICS_WORLD_NOTES.md).

## Vehicles, characters and animation

`vehicleSurfaces.ts` provides shared procedural material microdetail. `vehicleRealism.ts` adds fittings around the existing model and maintains one cached update callback per vehicle. Original wheel pivots, rotors, option groups, lifting eyes and named attachment points remain independent. Fixed shell pieces are batched by material. Low detail hides optional fittings while leaving all functional vehicle geometry and interactions intact.

Visible additions include truck cab furnishings and instruments, rescue markings, layered rims and tread, wipers, an emergency bar, steps, suspension detail and mud; rescue-launch safety equipment, fenders and controls; ferry and ship deck/nav equipment; crane fittings; and a glazed helicopter cabin, rotor links and RPM-controlled blur. The ship bridge and helicopter cabin are furnished interiors. Operator view uses these existing vehicle/crew anchors. Original garage variants are synchronized in online rooms and their decorative fittings are adjusted around the chosen bodies.

`humanMotion.ts` uses distance-driven gait, eased transitions, articulated knees/ankles, arm motion, breathing and gaze. Original human joint names and boarding IK remain. `preservePose` protects patient and scripted boarding poses. Uniform materials, vests, radios, helmet details, footwear, face details and blinking extend the original rigs. Multiplayer avatars use authoritative positions and shared seats, with bounded trim applied once. The locally controlled body is hidden in Operator view to avoid rendering the inside of its own head.

See [docs/VEHICLE_CHARACTER_UPGRADE.md](docs/VEHICLE_CHARACTER_UPGRADE.md) and [docs/MODEL_BUDGETS.json](docs/MODEL_BUDGETS.json). Fewer mesh objects do not imply fewer triangles or a measured FPS gain: the detailed models contain more triangles, and the inventory states both counts.

## Camera, sound and interface

Chase preserves the original controls. Operator places the camera at the controlled crew/vehicle eye position, while Overview uses a higher, wider working view. Field of view and camera shake are local settings. The original crane/heli camera controls remain. The field-conditions HUD exposes weather and vehicle response, and the optional performance panel shows actual measured frame and renderer counters.

The existing audio graph gains an interface bus, short UI cues, weather-linked rain/wind/thunder, surface footsteps and up to four nearby remote engine voices with pan, distance attenuation and smoothed rate/filter changes. Vehicle, environment, effects, music and interface levels have separate controls. The existing local rotor/engine channels remain. Audio is generated locally, not streamed as network state; it requires normal browser user activation. Teardown stops voices and pending thunder timers and closes the audio context.

The asset indicator reports the actual Three.js loading manager's item counts and failures. It is not a fabricated percentage. Shared procedural textures have ownership tags so removing one lobby preview/avatar cannot dispose a map used by another rig.

## Diagnostics and evidence

With `?debug=1`, `window.__floodGraphics.get()` returns presentation options, sampled weather, loading failures, renderer/capability identity, rendered-frame intervals, synchronous render CPU duration, optional GPU timer duration, draw calls, triangles and geometry/texture object counts. `resetMeasurements()` starts a new sampling window. Object counts are not GPU memory bytes. These diagnostics cannot move a player, grant cargo or complete a multiplayer mission.

Real screenshots from the retained co-op baseline and this release are paired in [docs/visual-comparison/index.html](docs/visual-comparison/index.html). [TEST_REPORT.md](TEST_REPORT.md) identifies executed tests; [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md) identifies measured results and their limits. No hardware 60 FPS, commercial photorealism, motion-capture, deformable-vehicle or fluid-simulation claim is made.

Implementation references: installed Three.js 0.187 source and its [official documentation](https://threejs.org/docs/), including [GTAOPass](https://threejs.org/docs/pages/GTAOPass.html). Existing bundled asset licences remain in [ASSET_CREDITS.md](ASSET_CREDITS.md).
