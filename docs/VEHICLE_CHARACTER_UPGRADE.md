# Vehicle, character, and audio upgrade

This upgrade extends the existing Flood Guard models and rigs. The original missions, truck cargo beds, lifting points, vehicle roots, wheel controls, helicopter winch, boarding paths, and character joint names remain the integration points. The artwork added here is authored procedural geometry and texture work; no external model or sound pack has been downloaded.

## Vehicle artwork

The truck has layered metal wheel rims, hub fasteners, ventilation holes, denser staggered tyre tread, suspension and driveshaft details, serrated cab steps, mirror faces, door seams, cream rescue markings, and lower-body mud spatter. Its painted surfaces now use desaturated colour, roughness and normal maps, subtle clearcoat, chipped edges, and grime. The cab has seats, headrests, restraints, a dashboard, illuminated instruments, a gear lever, and a steering wheel linked to steering input. The windscreen wipers sweep with rain, and the roof emergency bar flashes through its own material references. Trailer additions include ratchets, tie rings, service hoses, suspension details, and leg pads.

The original launch receives foredeck rails, hanging fenders, a boathook, throw bag, extinguisher, fuel line, throttle quadrant, radio, compass, rescue markings, and navigation lamps. The ferry and cargo ship receive mooring coils, winch drums, chain guides, liferings, safety plates, radar and aerial details. The ship's plate bands and rubbing rail follow the existing hull sections. Its upper bridge is glazed around a furnished helm instead of being a solid obstruction. These details leave the working cargo lane and rescue places available.

The helicopter retains its original envelope, rotor, winch and hook control points. Its cockpit and cabin now have visible glazing, frames, seats, restraints, instruments and controls. Engine intake grilles, rotor-hub links, navigation lamps, rescue markings, a hoist drum, fairlead and curved hook add mechanical detail. Main and tail rotors have transparent blur surfaces and blade fading controlled by the existing RPM update. Crew seating height was aligned with the existing cabin floor in the shared simulation; its horizontal seat locations are unchanged.

### Original garage variants

All original names and indices are preserved:

| Index | Truck                  | Rescue boat           |
| ----- | ---------------------- | --------------------- |
| 0     | Riverline flatbed      | Open rescue launch    |
| 1     | Rapid-response carrier | Canopy ambulance      |
| 2     | Six-wheel heavy haul   | Inflatable patrol RIB |

The online create-room and host lobby settings expose these same choices. Guests see the host's selections, and the server clears readiness after a setting changes. `setVehicleVariantDetails(root, index)` fits the added details around the original options: the rapid-response roof raises the lightbar by 0.34 m; the RIB hides the launch's hanging fenders and moves its side rescue labels to the pontoon outer faces. The canopy clears the added foredeck and stern fittings. The original variant groups, third axle, collision envelopes and seat anchors are not replaced by this fitting adjustment.

## Characters and motion

The existing human rig receives woven cloth normal and roughness detail, tailored collars and seams, pockets, belts, radios, helmet rims and vents, chin straps, life-jacket foam panels and webbing, reflective strips, and more detailed footwear. Uniformed female crew use uniform trousers while civilian clothing options remain available. Eye groups blink independently. Static clothing and anatomical pieces are batched within their original moving joints rather than baking the joints together.

`updateHumanRealism` uses travelled distance for stride phase, blends walking and running, articulates knees and ankles, coordinates arm swing, and adds restrained breathing, gaze and wet-clothing response. Its cache resolves joints once per rig. It changes local skeletal presentation, never the actor's authoritative world transform. Seated and operator poses use the same rig, and `preservePose` keeps the existing boarding IK and mission-specific patient poses intact.

This remains a procedural animation system. It is not motion capture, full-body ragdoll simulation, or a replacement terrain-aware foot IK solver. The clothing and equipment are rigid mesh details attached to existing joints, not cloth simulation.

## Audio

The existing expedition audio gains a separate interface volume bus, short UI cues, weather-linked rain and wind levels, delayed thunder on lightning onset, and surface-dependent walking sounds. The spatial fleet mixer reuses the original generated engine loops for up to four nearby operated trucks, launches, ferries or ships. It smooths RPM-based playback rate, adjusts the engine filter with load and distance, and uses Web Audio panning and distance attenuation. It excludes the local vehicle from the remote engine pool; helicopter audio continues through the existing rotor channel and distance control.

The mixer does not claim physical acoustic simulation, recorded manufacturer-specific engines, or Doppler modelling. Disposal stops the remote voice pool, cancels queued thunder timers, and closes the expedition's AudioContext, including its persistent loops.

## Integration and performance

The presentation hooks are in [vehicleRealism.ts](../src/graphics/vehicleRealism.ts), [humanMotion.ts](../src/graphics/humanMotion.ts), and [expeditionSound.ts](../src/expeditionSound.ts). Vehicle animation uses registered callbacks, and human animation uses cached joints and materials; neither traverses the whole game scene each frame. Shared microtexture maps are reused, with ownership flags preventing individual roster or avatar disposal from destroying maps still used by other characters.

Fixed shell parts are merged by material while wheel pivots, steering, rotors, option groups, named control points and animated lamp materials remain independent. Low detail hides optional fitting groups; it does not decimate core vehicle geometry or alter gameplay. The additional geometry increases triangle counts, so fewer mesh objects must not be read as a measured frame-rate improvement.

The constructor inventory in [MODEL_BUDGETS.json](MODEL_BUDGETS.json) compares the `f4acf95` co-op baseline with this upgrade. It records truck mesh objects at 127 → 57, helicopter 48 → 38, cargo ship 54 → 38, and the configured rescuer 42 → 41, while also recording their higher triangle counts. All four constructors executed successfully in that check. These are headless geometry counts with a Canvas2D stub, not GPU draw calls, memory measurements, screenshots, or an FPS benchmark. Browser gameplay, graphics and network results belong in the project's separate test report.

The focused gait tests cover distance/cadence stability at 30 versus 144 updates per second, smooth stopping, and bounded invalid or stalled updates. They run with `node --import tsx --test tests/humanMotion.test.ts`. The final lobby browser suite passed its original fleet-name, creation-selection, authoritative guest-value, guest-restriction and readiness-reset checks. The two-rendered-expedition test also passed with truck 2/boat 1 and different Low/Medium presets, verifying the corresponding original body groups and third axle. Complete execution conditions are in [TEST_REPORT.md](../TEST_REPORT.md).
