# Asset and dependency credits

## Original game assets retained

Version 1.1 reuses the supplied game's original public assets, source assets and license notices, and extends its procedural model source. The original `public/assets/asset-manifest.json` remains the source-level attribution inventory. No new third-party 3D model, texture, voice or music collection was integrated for the multiplayer or realism upgrade.

The bundled original asset and license files are carried forward. Their preservation is distinct from the source-code changes that improve the procedural vehicles, characters, buildings, materials and renderer. Existing attribution is preserved rather than replaced by a new license for the game.

The original credits include Poly Haven CC0 foliage, rock and material resources and the Kloppenheim sky; Three.js MIT examples/resources; the supplied dock-lantern attribution; and the project's existing procedural Bangladesh environment, vehicles, characters, water, voices and effects. The exact creator/source/license text supplied with the game is preserved in:

- `public/assets/asset-manifest.json`
- `licenses/Poly-Haven-Landing.txt`
- `licenses/Asphalt.txt`
- `licenses/Dock-Lantern.md`
- `licenses/three.txt`, `react.txt`, `react-dom.txt`, `lucide-react.txt`, `scheduler.txt`
- `docs/REFERENCES.md`

## Multiplayer presentation

The playable crew and lobby preview use `src/graphics/humanFigure.ts`, the original articulated procedural rig extended with local clothing/equipment details, matching team palettes and blended motion. Vehicle and cargo presentation continues to use the original scene constructors and anchors. Nameplates, team rings, coordination markers and the shared pallet are generated in code. HUD and lobby icons use the already installed Lucide React package.

## Version 1.1 procedural additions

- `src/graphics/vehicleSurfaces.ts` creates local normal/roughness texture data and painted wear maps. `vehicleRealism.ts` extends the existing vehicle constructors with cab/deck equipment, safety markings, mechanical fittings and their animation controls.
- `src/graphics/humanFigure.ts` and `humanMotion.ts` add clothing, helmets, life-jacket details and procedural joint animation to the existing character rig. There are no newly imported character meshes, mocap clips or third-party animation packs.
- `src/graphics/environmentRealism.ts` and the extended architecture/water/atmosphere modules generate local geometry, instance data, weather-responsive textures and shader effects around the existing map. Existing photographed materials and HDR lighting resources retain their original attribution.
- `src/audio/spatialFleet.ts` reuses the game's existing procedural engine loops. The additions in `src/expeditionSound.ts` synthesize interface, footstep and thunder transients and mix existing engine/environment audio; they do not introduce external recordings or a proprietary sound pack.
- Post-processing uses the installed Three.js add-ons, including its composer, antialiasing, occlusion, bloom and depth-of-field passes. The original Three.js MIT notice remains applicable.

These additions are authored source and procedural output inside the project. They do not constitute photogrammetry, motion capture, CFD, WebGPU assets or a new rigid-body simulation package. The [vehicle/character upgrade note](docs/VEHICLE_CHARACTER_UPGRADE.md) and [environment note](GRAPHICS_WORLD_NOTES.md) identify their implementation and practical limits. The [comparison gallery](docs/visual-comparison/index.html) is documentation captured from the game, not a replacement art asset pack.

The multiplayer addition does not grant a new license to the original game. Retain the original project's terms and notices when distributing it.

## Added packages and runtime transport

The versions below are read from the installed packages corresponding to `package-lock.json`. Their unmodified license/notice texts are copied into `licenses/multiplayer/`. Dependency installation also includes each package's own notices; transitive dependencies retain their individual licenses. The full dependency graph is reproducible through `npm ci`.

| Package                  | Installed version | Package license | Purpose                                   |
| ------------------------ | ----------------- | --------------- | ----------------------------------------- |
| `@colyseus/core`         | 0.18.30           | MIT             | Authoritative room server                 |
| `@colyseus/sdk`          | 0.18.10           | MIT             | Browser and test networking client        |
| `@colyseus/schema`       | 5.0.52            | MIT             | Delta-encoded shared state                |
| `@colyseus/ws-transport` | 0.18.5            | MIT             | WebSocket transport                       |
| `dotenv`                 | 17.4.2            | BSD-2-Clause    | Server environment loading                |
| `ws`                     | 8.23.1            | MIT             | Underlying WebSocket implementation       |
| `tsx`                    | 4.23.15           | MIT             | TypeScript server development/test loader |
| `esbuild`                | 0.28.2            | MIT             | Server bundler                            |
| `@playwright/test`       | 1.65.2            | Apache-2.0      | Actual browser test runner                |
| `concurrently`           | 10.1.0            | MIT             | Run frontend and backend together         |
| `prettier`               | 3.10.2            | MIT             | Formatting multiplayer source             |

License metadata and full text are supplied as an inventory; the license files themselves control. The test-only Chromium workaround used in the development environment is **not bundled**. End users install an ordinary Playwright browser with `npx playwright install chromium`, or run the game in their existing supported browser.
