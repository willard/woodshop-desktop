# Blum CLIP 100° hinge — handoff for Woodshop Studio

A procedural Three.js model of the Blum CLIP 100° spring-closing full-overlay hinge for frameless cabinets (Home Depot model # BP71M25521180), with working four-bar kinematics. Use it as a hardware asset in the Woodshop 3D viewer.

## Files

| File | What it is |
|---|---|
| `blum-clip-hinge.js` | ES module. `import * as THREE from 'three'`. No DOM, lights or renderer. |
| `example.html` | Minimal scene showing the API, the door attachment and the environment map. |
| `clip-hinge-look.js` | Woodshop's drawing of the full-overlay hinge, which the app uses. |
| `clip-inset-hinge.js` | The inset hinge, with its own linkage. |
| `HINGE_SPEC.md` | This file. |

Tested on three r128 and r170.

## API

```js
import { createBlumClipHinge, BLUM_CLIP_100, solveLinkage } from './blum-clip-hinge.js';

const hinge = createBlumClipHinge();      // optional args: (cfg = BLUM_CLIP_100, materials)
cabinetSideFrame.add(hinge.group);        // fixed parts: mounting plate, arm, arm pins, spring
hinge.doorMount.add(doorMesh);            // door in CLOSED-pose coordinates; follows the cup
hinge.setOpen(75);                        // degrees, clamped to [0, hinge.maxDeg]
hinge.openDeg; hinge.maxDeg;              // read-only state
hinge.parts.mountingPlate / .arm / .cup / .links   // named groups, for highlight or explode
hinge.dispose();                          // frees geometries
```

`materials` is `{ metal, cup, dark, link }`. `cup` must be `DoubleSide` (the cup is an open lathe shell). The default materials are high-metalness, so the scene needs `scene.environment` set (for example `PMREMGenerator` + `RoomEnvironment`). Without it the parts render near-black.

## Coordinate frame (local to `hinge.group`)

Units: millimetres. Right-handed, Y up.

- **x**: across the cabinet. `x = 0` is the inner face of the cabinet side; `+x` points into the box.
- **y**: vertical. `y = 0` is the hinge centre line (the cup centre height).
- **z**: depth. `z = 0` is the door's back face when closed; `-z` goes back into the cabinet.
- Assumed cabinet side: 18 mm thick (`x ∈ [-18, 0]`), front edge at `z = -2` (2 mm door gap).
- Assumed door: hinge edge at `x = -16` (16 mm overlay), 19 mm thick (`z ∈ [0, 19]`).
- Door opening rotates the door about +Y with its free edge swinging toward `+z`.

Map this frame onto the Woodshop locked coordinate/op contract with one transform on `hinge.group`. For a hinge on a left side panel, mirror the group across x (`scale.x = -1`) and flip the face winding, or rotate it 180° about Y, depending on the contract.

## Mounting and drilling data (model values)

| Item | Value in model | Notes |
|---|---|---|
| Cup bore | Ø35 mm, cup depth 11.5 mm | Blum specifies its own bore depth. Use the Blum sheet for drilling ops. |
| Cup centre from door hinge edge | 22.5 mm (16 overlay + 6.5) | Equals a 5 mm boring distance (edge of bore to door edge). |
| Cup flange screws | 2 holes, 45 mm apart (y = ±22.5), 9.5 mm from the cup centre toward the door's interior | Standard Blum 45/9.5 pattern. |
| Mounting plate screws | 2 slotted holes at y = ±15, z = −50 | **Approximate**, drawn from a photo. Blum plates are usually set 37 mm back from the front edge; confirm before generating side-panel ops. |
| Opening angle | 100° | `hinge.maxDeg` |

Use the bore and flange pattern for the door ops and the plate holes for the side-panel ops. A hardware entry in the spec JSON could hold `{ type: "blum_clip_100_fo", door_bore: { d: 35, boring_distance: 5 }, flange_holes: [[9.5, 22.5], [9.5, -22.5]], plate_holes: [...] }`, with SpecLinter checks for door thickness ≥ 16 mm and bore-to-edge clearance.

## The inset hinge (`clip-inset-hinge.js`)

`createClipInsetHinge()` is the Blum CLIP 100° **inset** hinge, 71M2750 (Home Depot model # BP71M27521180), in the same frame and with the same API. What differs:

- The door sits inside the opening: hinge edge at `x = 1.5` (the gap), back face at `z = 0`, front face flush with the side's front edge at `z = 19`. Cup centre at `x = 24`, 22.5 mm from the door's edge.
- From Blum's data sheet: 18 mm cranked arm, 38 mm high; flange 57 × 20 × 3.2 mm; cup 35 mm, bored 10.5 mm; 45/9.5 screw pattern; boring distance 3–6 mm; side adjustment ±2 mm; opens 100°. The maker lists it for 16 and 19 mm doors.
- The plate's screws are 37 mm plus the door's thickness plus 1.5 mm back from the side's front edge, `z = -38.5`.
- The motion is a true four-bar linkage (`solveInsetLinkage`). Blum doesn't publish the pins, so these were searched for. With a 19 mm door, from 0 to 100°, the door clears the side by 0.88 mm and the arm's nose by 0.7 mm, and each link keeps 0.35 mm from the door's wood and 1.4 mm from the flange (whose rim is notched on the door-edge side to let them out). The inner link crosses between the outer's two plates, so the outer's web stops short of the crossing. Open, the door's edge sits 11 mm behind its closed back face, as an inset hinge's does.
- The arm, plate and stampings were drawn from the product photo; everything not listed above is approximate.

## Known issues

1. **Linkage passes through the door edge past ~70°.** The pin positions in `BLUM_CLIP_100.B1/B2/A1/A2` were tuned to reach 100° without the door hitting the side panel, but between ~70° and 100° the links cut through the door's hinge-side edge. The fix is a new set of four pins, found by searching for positions where both links stay inside the cup (crossing the door back plane within the cup circle) for the whole swing, with no door/panel collision. Keep every link length ≥ 7 mm and the cup pins at z ∈ [0.5, 10.5].

   *Woodshop:* the viewer draws `createClipHinge` (`clip-hinge-look.js`), which fakes the motion instead: the door turns about one hidden pivot (`CLIP_LOOK.pivot`, just inside its back edge), and one link telescopes, a U channel on a cup pin and a bar on an arm pin sliding inside it. A search found no four pins that fit inside the arm and cup and keep the door clear; the fake's pivot and pins keep the door 1.76 mm clear of the side and the arm and the link's centre line 1.9 mm clear of the door's wood, the flange and the side, from 0 to 100°. `createBlumClipHinge` itself is unchanged and still has this issue.
2. **Shapes are approximate.** Everything except the 35 mm cup and the 45/9.5 flange pattern was drawn from a product photo, not Blum CAD.
3. The cup wall has a window on the door-edge side (`windowHalf`) so the links pass through it instead of the wall.

## Acceptance checks for the integration

- `hinge.setOpen(0)` leaves the door flush on the cabinet front with a 2 mm gap.
- Scrubbing 0 → `maxDeg` is smooth with no jumps (the pose table is monotonic).
- With the door attached, no door geometry intersects the side panel at any angle.
- Disposing and re-creating 50 hinges leaks no geometries (check `renderer.info.memory.geometries`).
