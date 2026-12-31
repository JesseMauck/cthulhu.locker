# CVN twin: high-definition layer, change log

Scope: the Bridge digital twin (`app/index.html`, `buildTwin`) plus the new `app/twin-hd.js`.
The HD layer upgrades the ship in place after the standard twin is on screen. If it fails to
load, the standard twin keeps working unchanged.

Units are metres at 1:1, +Y up, +X toward the bow. Flight deck surface at Y = 20.0 m.

## What stayed fixed

Nothing was moved or resized. Every outline, height and position below comes from the existing
twin: the deck polygon (`DK`), deck height (`DY`), island block sizes and positions, the hull loft,
catapult track lines, landing-area lines, arresting-wire positions, parking boxes and the bow
numeral. Camera waypoints, deck levels, ticket rooms and system anchors are unchanged.

## Meshes upgraded

| Area | Before | After | Confidence |
| --- | --- | --- | --- |
| Flight deck surface | One 2048 x 586 canvas over 350 m (17 cm per pixel) | Tiled non-skid PBR set, 3 m tile at 2048 px (1.5 mm per pixel), plus a whole-deck wear overlay | Shape from twin |
| Deck markings | Painted into the deck canvas | Separate flat geometry 3 to 5 mm above the deck with polygon offset (no z-fighting), taking the non-skid grain | Lines from twin |
| Deck-edge line | Painted | 0.3 m line inset 0.7 m from the edge | From twin |
| Catapult tracks | Grey painted bands | Dark recessed slot (0.26 m) with steel edge strips | Lines from twin |
| Bow numeral "78" | Painted | Decal mesh, same position and size | From twin |
| Tie-down fittings | None | Flush cloverleaf-style fittings: 20-segment lathe up close (instanced around the viewer), 8-segment merged mesh in the export | **Low: 3.05 m grid assumed** |
| Deck-edge lights | None | Flush domed lights every 12 m along the landing-area edge lines | Representative |
| Deck-edge catwalks | Instanced boxes | Bar grating floor (alpha-tested), support frame, stanchions every 1.5 m, rails at 0.5 m and 1.0 m, toe boards | Run from twin; fittings representative |
| Island blocks | Sharp boxes, flat colour | Same sizes with all edges beveled (0.12 m), haze-grey PBR paint with plate seams and weld beads | From twin |
| Island bridge windows | Flat dark material | Glass material with environment reflections | From twin |
| Island fittings | None | Four watertight doors with coamings, dogs and hinges; guard rails on three roof levels; inclined ladder; vertical ladder; cable conduits with brackets; three floodlights with live spot lights | **Representative, positions chosen** |
| Hull | Stretched 2048 x 512 canvas | Same loft and colour bands; tiled paint PBR set in world metres (8 m plates) | Shape from twin |
| Liferaft canisters | Flat white | Painted material | From twin |

Levels of detail:

- Near: island fittings (inside a `THREE.LOD`, hidden beyond 160 m), tie-down fittings (only
  within about 35 to 110 m of the viewer, and only below 70 m above the deck).
- Mid / far: deck, markings, catwalks and island blocks always shown; textures are mip-mapped
  with anisotropic filtering, and the whole-deck wear overlay breaks up tiling from a distance.

## Textures authored (PBR)

All generated in the browser from seeded, tileable noise, so nothing is downloaded. Each set is
base colour (sRGB), normal (from a height field) and ORM (R occlusion, G roughness, B metalness),
the packing glTF uses.

| Set | Size | Tile | Wear depicted |
| --- | --- | --- | --- |
| `deck_nonskid` | 2048 (1024 on small or low-memory devices) | 3 m | Aggregate grit, trowel undulation, traffic-polished areas with flattened grit, fore-aft tyre scuffs, fuel and hydraulic staining (darker, glossier), salt in the pores |
| `paint_steel` | 2048 (1024) | 4 m | Mottled haze-grey paint, butt welds with bead ripple, heat tint by welds, chips to red-oxide primer and bare steel, rust weeps below seams, salt deposits |
| `catwalk_grating` | 1024 | 1 m | Bearing and cross bars, rust patches |
| `deck_wear_overlay` | 2048 x 586 | whole deck | Tyre scuffs concentrated in the landing area, stains at catapult starts and parking rows, salt haze along the deck edge, coating patch repairs |

No shadows are baked into colour; occlusion is in the ORM map and contact shadows come from the
live sun shadow.

## Lighting and atmosphere

- Physically based sky (`THREE.Sky`, Preetham model) with the existing sun direction.
- Image-based light: a PMREM environment baked from that sky lights and reflects on every
  physically based material in the scene.
- Sun shadow: the original wide shadow for the whole yard; when the viewer is close (or walking)
  it tightens to a 110 m square around them (about 5 cm per shadow texel), snapped to texels so
  edges do not crawl.
- Practical fixtures: three island floodlights (spot lights) and flush deck-edge lights.
- Exponential sea haze, and faint salt-spray motes drifting around a viewer on deck.
- ACES tone mapping at exposure 0.92; the sky is scaled down so highlights do not clip.

## View modes

Each mode now has its own colour on its button, on the frame of the twin and in a caption that
says what you are looking at. In the 3D view:

- Physical: full daylight, sky and haze.
- Cutaway: cooler, darker background; lit geometry at 72%.
- X-ray: lit geometry fades to 10% against a navy background so the frames, compartments,
  piping and cabling glow.
- Thermal and stress: near-black background, heat map at full strength, colour scale in the caption.
- Logistics flow: scene at 30% and the flow arrows drawn without tone mapping so they stand out.

## First-person walk

"Walk aboard · first person" in the Tour panel puts you on the flight deck at eye height
(1.7 m). W A S D or arrow keys walk (1.6 m/s, Shift 4.2 m/s), Q E or left/right turn, drag
to look, click the deck to walk to that spot, Esc to leave. The near clip drops to 5 cm. You
stay on the deck at least 0.9 m from its edge and cannot walk through the island, aircraft, tugs or
blast deflectors (0.35 m body radius).

## 3D export

"Export 3D (.glb)" in the Tour panel saves `cvn78-twin-hd.glb`: hull, flight deck, island with
its fittings, deck details (markings, tracks, lights, all tie-downs) and catwalks, with PBR
materials and embedded textures. Node `extras` carry `confidence` and notes. About 45 MB at
2048 px maps. It passes the Khronos glTF validator with 0 errors (warnings: tangents not stored,
unused objects).

## Left as placeholders (low confidence or not upgraded)

- Radar faces, antennas and dome on the island: unchanged on purpose. No sensor or
  weapon detail is modelled. The mast is now a generic Blender lattice (see below).
- Point-defence mounts and arresting wires: unchanged.
- Sponsons, elevator platforms and hangar interior: unchanged.
- Hull draft marks and port shapes that were painted in the old hull canvas are gone; the hull
  now shows plate seams instead. Draft marks could come back as decals.
- Tie-down grid spacing (3.05 m) and the island door, ladder, rail and light positions are
  representative, not from drawings.
- Shipyard cranes and other yard assets: unchanged apart from the yard concrete (see below).

## Blender pass (December 28)

Built with Blender 5.3 (the `bpy` Python module, Cycles on CPU). Scripts are in `tools/blender/`.

- `build_assets.py` builds generic, unmarked models with baked ambient occlusion and procedural wear
  (chipped paint, grime, scuffs) into `app/models/`: a strike fighter (spread and folded wings), a tow
  tractor, a jet blast deflector and a lattice mast. None is a real type; no markings or numbers.
- App twin: aircraft, tugs, blast deflectors and mast swap to these models once loaded (the old proxies
  stay if loading fails). Yard concrete has slab joints, aggregate, oil stains, patches and cracks. Labels
  that overlap a nearer one collapse to their ring. Tour cameras were re-aimed so nothing blocks the ship.
- Website 3D journey: same models; hull gets weld seams, rust weeps and salt streaks; the deck gets
  grain, scuffs and stains up close. Journey stills and the homepage twin screenshots were re-captured.
- `render_deck.py` renders the deck's pictures: slide 14 pier and carrier (hull number removed), slide 32
  uncrewed vessel cooling cutaway, slide 1 generic submarine cutaway. Outputs go to the project's
  `SBIR-submission/deck-assets/blender/`.
- Low confidence: model proportions are generic, not measured. Everything was checked only in headless
  browsers (SwiftShader), not on a real GPU or phone.

## Rendering contract (December 30)

Both 3D scenes (the app twin and the website journey) now share `app/render-core.js`.

**Conventions.** Metres, 1:1. +Y up, right-handed, +X toward the bow, +Z to starboard. Every procedural
texture and scatter is seeded (`RenderCore.rng`), so each visit builds the same scene.

**Lighting rig (twin).** PBR materials with albedo, normal, roughness, metalness and baked AO maps (2K–4K
near the eye). Physical sky, with an image-based environment baked from it (PMREM). A sun directional
light with PCF soft shadows that tighten around the viewer. Hemisphere ambient, a fill light, and a new cool
rim light opposite the sun. ACES Filmic tone mapping in sRGB output. The journey uses the same tone mapping,
a sky-baked environment, rim, key and fill lights, deck floodlights and baked contact shadows.

**Simulation and rendering are separate.** A fixed-step loop runs the simulation at 120 Hz, with the frame
delta clamped to 250 ms and at most 24 steps per frame. That covers waves, cranes, vehicles, spray, walking,
camera flights and orbit damping. Drawing happens once per display frame and changes no state. Orbit damping
now feels the same at 60 and 144 Hz. The journey's scroll and pointer easing moved into the same fixed step.

**Hot paths do not allocate.** The fixed-step update, label placement, walking look-at and the journey's
marker projection all reuse scratch objects. Wake foam is one instanced draw call instead of 40 meshes with
40 materials. Sea normals come from the wave derivatives instead of `computeVertexNormals()` over 14k
vertices.

**Contracts.**
- The camera has three modes, orbit, fly and walk, and switches between them through a state machine.
  The machine refuses and logs a transition it does not list.
- Quality tiers, the frame budget and the loop limits are a data table (`RenderCore.CONFIG`).
- A NaN guard puts the camera back to its last good pose.
- `dispose()` on either scene releases every geometry, material, texture and the context.

**Budget.**
- The target is 60 FPS, a 16.7 ms frame.
- A governor moves down a tier after 2 s over budget and back up after 12 s well under it. There are three
  tiers, high, medium and low, which change pixel ratio, shadow map size, wave update rate, spark count and
  the rim light.
- Add `?quality=high|medium|low` to the address to pin a tier.
- Add `?stats` to the address for FPS, worst frame, draw calls, triangles and tier.

**What does not apply here, and why.**
- Projectile pooling: there are no projectiles. Sparks, spray and foam already use fixed, preallocated buffers.
- Spatial partitioning: walking checks about 40 boxes and decluttering about 20 labels, so a grid would
  cost more than it saves.
- Screen-space AO: AO is baked into the models and textures instead. SSAO in this three.js version needs a
  post-processing chain and costs about 3–5 ms on mid-range GPUs, a third of the budget.
- Journey sun shadows: tested and removed. In this night scene they changed almost no pixels and doubled
  the draw calls.

**Known gap.** The twin draws 270–620 calls depending on the view. That is under the 900-call warning in every view
tested, but high for phones. The next step would be merging static yard geometry.

**Low confidence.** Everything was checked in headless Chromium with SwiftShader (about 4 FPS, software
rendering, so the governor drops to low tier there). Frame times on a real GPU have not been measured.

## Realism pass (December 31)

Before and after pictures from matching camera angles are in the project's `twin-hd/realism/` folder.

- **Hull paint.** The paint is now drawn per pixel, not from the loft's vertex colours. Those vertex rows were
  metres apart, so the boot-top used to smear into a pink gradient. The hull now has red-oxide anti-fouling
  below −1.2 m, a crisp black boot-top from −1.2 to +1.0 m, and haze grey above. On top of that are runoff
  streaks under the deck edge, broad tonal weathering and a faint scum line. The heights are representative.
- **Deck.** The non-skid is darker, as the real coating is. Fuel stains are satin rather than mirror-like,
  so they no longer flash white at eye level. The salt crust is quieter, so the 3 m tile doesn't repeat visibly.
- **Paint texture.** The salt blotches were toned down, so they no longer read as white camouflage.
- **Colour management.** Container instance colours and loft vertex colours are now converted from sRGB to
  linear. Unconverted, they had read as pastel. Containers also got corrugated steel sides from a bump map.
- **Sea.** Dark water with wind ripples from a seeded, tileable normal map that drifts slowly. Reflections and
  fresnel come from the sky environment. Wake foam was re-balanced for additive blending.
- **Cost.** No new meshes or draw calls (625 against 624 at the aerial overview). One small canvas texture each
  for the sea and the container ribs.
