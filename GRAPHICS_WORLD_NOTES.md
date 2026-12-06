# Environment and water upgrade

This work extends the existing Three.js expedition renderer. It does not replace the map, mission definitions, physics geometry, original models, boat seats, or renderer-independent multiplayer simulation. The original `coop-v1-baseline` checkpoint remains the comparison point.

## Implemented

- `src/graphics/environmentRealism.ts` adds locally rendered detail over the original road and river survey: deformed, feathered puddles, instanced shoulder aggregate, wind-responsive reed clumps, exposed embankment sediment, flood-response jute sacks, sagging utility wires, and small bank-edge driftwood. Reeds remain outside both the paved road and the optional bypass. Driftwood excludes the channel and all mission landing/helipad envelopes.
- Architectural materials now carry deterministic fine oxidation, screw heads, rust drips, woven fibre, damp marks, plaster grain and hairline cracks. Corrugated roofs add filtered normal detail while retaining the same roof geometry and silhouette. Homesteads retain their existing walls, verandas, stairs and roofs, with added gutter/downpipe, foundation bracing, porch board seams, shutter boards, door hardware, hanging fabric and a terracotta water jar. These objects remain within the original building footprint.
- A one-time material cache applies moisture to tagged architectural/terrain materials and the supplied road material. Moisture changes colour, roughness and environment response at 5 Hz. Leaf crowns and loose cloth bend in GPU vertex shaders. There is no full-scene traversal in the frame update.
- Rain uses one recycled line batch with wind in both horizontal axes. Local impact rings use an instanced pool. Both use the authoritative mission time and sampled shared weather. They add no network entities or messages.
- Both water quality paths now have analytic rain-ring normals, a more reflective grazing response, rain-dependent distortion, and a broken sediment/foam wash based on the unchanged surveyed depth chart. The original long-wave hull sampler is preserved. Online hull presentation uses replicated trim without adding a second full heave displacement.
- The sky has a second moving monsoon cloud layer, rain haze, bounded storm illumination, and weather/daylight-dependent lighting and fog. The existing day/dusk selection and story twilight remain available. HDR environment lighting is preserved; the procedural cloudy sky appears when weather warrants it.
- River soil uses photographed grain together with bank-height-dependent damp colour and roughness. Rice is denser at close range and its bend follows shared wind direction. Landing sedge participates in the same wind/density controls.

All additional assets here are authored procedural geometry, texture data and shaders. No externally acquired assets or third-party licences were added by this environment work. Existing asset licences remain applicable to the original bundled materials and HDR environment.

## Integration API

```ts
const environment = new EnvironmentRealism(scene, {
  missionId, quality, roadX, roadHalf, startZ, roadMaterial,
  bypassX: level.bypass ? bypassX : undefined,
});

environment.update(dt, missionElapsed, camera, environmentSample);
environment.setQuality('High');
environment.setEffects({ weather: true, particles: 1, vegetation: 1 });
// Optional, after later architectural assets have been added:
environment.refreshMaterials();

water.setDetail('High');       // Real geometry budget.
water.setQuality('High');      // Reflection enabled; 'Low' disables reflection.
water.setWeather(environmentSample);
water.setTime(missionElapsed); // Multiplayer authoritative wave phase.
landscape.setWeather(environmentSample);
landscape.wind(missionElapsed, environmentSample.rain);
atmosphere.setWeather(environmentSample);

// At teardown:
environment.dispose();
```

`EnvironmentSample` comes from `src/world/environment.ts`. Its weather configuration and time are gameplay state; graphics quality only changes presentation. Disable the old separate `RainFront` update when the environment module owns rain. Disabling weather effects may pass a copy with `rain: 0` to the water renderer; keep the original sample for physics, surface moisture and mission state.

## Explicit budgets

| Setting | Low | Medium | High | Ultra | Cinematic |
| --- | ---: | ---: | ---: | ---: | ---: |
| Water grid segments per side | 48 | 96 | 144 | 176 | 192 |
| Maximum rain streaks | 96 | 240 | 420 | 600 | 720 |
| Maximum nearby impact rings | 20 | 50 | 90 | 125 | 160 |
| Road detail tile range, metres | 85 | 145 | 210 | 270 | 330 |
| Bank driftwood fraction | 22% | 50% | 75% | 100% | 100% |

Particle and vegetation controls multiply their corresponding instance populations. Weather visibility can be disabled independently. A water-quality change releases the old geometry before replacing it; unchanged settings reuse the existing buffers. The largest grid has 37,249 vertices and 73,728 triangles per surface; only the selected reflective or standard surface is visible.

Road details are grouped into 125-metre tiles. Each tile merges its five puddles and two bank strips into two geometry batches and instances its gravel and reeds, for four potential detail draws before frustum culling. The six-mission map has seven or eight tiles. Repeated stones, reeds, sacks and driftwood share geometry/materials. Additional root-level objects are rain, impact rings, driftwood, two sack batches, and utility wires where the original road has poles.

Decoration never performs a navigation query per rendered vertex. Driftwood transforms update at 10 Hz; moisture and tile-range checks update at 5 Hz. Local rain/ripple updates reuse arrays and matrices. Disposal releases owned geometry/materials/textures, removes the rain/root groups, restores modified shared material values/shader hooks and original instance counts, and is safe to call twice.

These are bounded resource counts and implementation choices, **not measured FPS, GPU time, internet latency or a hardware performance guarantee**. The complete game's renderer statistics and actual browser captures are reported separately by the integration test work.

## Executed verification

`node --import tsx --test tests/worldVisuals.test.ts` passed **10/10 tests**:

1. Actual water geometry changes, independent reflection toggle, repeated-setting buffer reuse, old-geometry disposal and unchanged original hull-height sampling.
2. Six separate mission tests validate that new reeds stay outside paved roads and bypasses, and that driftwood remains at shallow bank edges.
3. Weather, particle and vegetation settings change actual visible populations; moisture changes cached material response; teardown restores original shared materials.
4. Identical mission time, camera and weather produce identical local rain and ripple transforms.
5. Auxiliary AO/DOF normal/depth passes cannot invoke nested water-mirror rendering and overwrite the main colour reflection.

`tests/graphicsQuality.test.ts` adds **5 passing tests** for malformed settings, safe numeric bounds, legacy-shaped Custom normalization, capability-dependent Auto/preset budgets, and stripping authoritative gameplay fields from visual settings. The combined command `node --import tsx --test tests/graphicsQuality.test.ts tests/worldVisuals.test.ts` passed **15/15**.

`npx tsc --noEmit --pretty false` also passed after these changes. The above automated tests run without a WebGL renderer.

The separate serial `tests/browser/realism.spec.ts` run passed **4/4 browser tests** in Chromium with SwiftShader at 640 × 480. It exercised Auto on a software renderer; High, Ultra and Cinematic pipelines with AO/reflections and optional DOF; persisted and malformed graphics settings; the Operator camera; and an actual geometry reduction from independently lowering water detail while retaining mission state. No page/shader/WebGL errors or asset failures were captured. The short measurement windows and their limitations are retained in [docs/RENDER_BENCHMARK.json](docs/RENDER_BENCHMARK.json) and explained in [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md). This is software-renderer integration evidence, not a consumer-GPU frame-rate result.

## Practical limits and preserved choices

- Water is the original height-field/normal/reflection renderer with additional presentation effects. This upgrade does not implement a volumetric fluid solver, screen-space refraction, breaking waves or underwater navigation.
- Puddles use PBR environment response and a feathered alpha mask. They are shallow visual surface films, not additional collision planes or individually simulated water volumes.
- Small reed/cloth/crown motion is local shader deformation; it does not create new colliders or transmit individual leaves over the network. Shadow geometry remains the stable original mesh, so small leaf-tip shadow motion is approximate.
- This world-decoration module preserves the existing collision dimensions, mission interactions, route survey and original long-wave hull sampler. The separate vehicle/character and authoritative movement changes are documented in the graphics and physics architecture reports. Rain and surface moisture are sampled from shared authoritative weather; quality settings cannot alter gameplay weather or traction.
- New architectural detail remains procedural. It improves the existing assets rather than claiming photogrammetry, a replacement asset collection or commercial AAA parity.

## Implementation references

The code follows the installed Three.js source for `InstancedMesh`, `BufferGeometry`, `MeshStandardMaterial.onBeforeCompile`, `Material.customProgramCacheKey`, and the bundled `Water` example. Official API reference: <https://threejs.org/docs/>. Geometry merging uses the installed `three/addons/utils/BufferGeometryUtils.js`; no new rendering engine or dependency is required for this module.
