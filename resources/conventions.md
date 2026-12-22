Conventions (build-plan §3.1), all dimensions in decimal inches:
- Convert units BEFORE emitting numbers: 2 ft = 24, 16 in = 16, 40 cm = 15.75. Every number
  in the spec is decimal inches — never emit feet, cm, or fractions.
- Each part has a local frame: length = +X, width = +Y, thickness = +Z, origin at the centre.
- `grainAxis` names which of the part's OWN dimensions the grain follows — `l` (the default),
  `w`, or `none`. Set it deliberately on every sheet part, because it decides two things at
  once: which way the figure runs, and whether the part can be cut from the sheet at all.
  · Grain runs the long way on a panel. A cabinet side, stile or leg has its grain along its
    HEIGHT; a shelf has it along its SPAN.
  · A grained sheet part cannot be turned on the panel, so it must fit as oriented. With
    `grainAxis: "l"`, `size.l` must fit the sheet's long side and `size.w` its short side;
    with `grainAxis: "w"`, the other way round.
  · Worked example — a bookshelf side 72" tall and 11.25" deep, from a 96x48 sheet, is
    `size: {"l": 11.25, "w": 72}` with `grainAxis: "w"`: the 72" height runs along the
    sheet's 96" length, and the 11.25" depth across its 48". Left at the default `l` the
    same part is rejected, because 72" will not fit across 48".
  · Whichever frame you choose, the part's ops follow it. On that side, a shelf dado runs
    across the depth, so it is `axis: "l"` and its `offset` is the shelf's height measured
    from the low edge — not `axis: "w"`, and not a distance along the depth.
- Faces are `front` (+Z) and `back` (−Z) only.
- Dado/groove/rabbet `offset` is measured to the channel centreline from the low edge (l0 at
  y=−w/2 for axis "l"; w0 at x=−l/2 for axis "w").
- Dado/groove optional `from`/`to` make a stopped channel: the run extent measured from the low
  run edge (w0 for axis "l", l0 for axis "w"). Omit both for a through channel.
- `transform.pos` places the part centre in world inches; `rot` is intrinsic XYZ Euler degrees.
  There is NO snap grid — use whatever exact angle the geometry needs (e.g. a splayed A-frame
  leg might be 27.3°), and derive positions from that same angle so mating faces actually meet.
- rot recipes (world y is up). Each recipe states EXACTLY which world axis the part's local
  length (l) and width (w) land on — size the part to match, this is the most common mistake:
  · [0, 0, 0]   l→X, w→Y (height), t→Z — board on edge facing +Z: rail/apron along X, or a
    back panel (size it l = cabinet width, w = cabinet height)
  · [90, 0, 0]  l→X, w→Z (depth), t→Y — flat horizontal board: tabletop, seat, shelf,
    cabinet top/bottom (size it l = width, w = depth)
  · [90, 0, 90] l→Z (depth), w→X, t→Y — flat horizontal board running front-to-back
    (cross cleat spanning the depth)
  · [0, 90, 0]  l→Z (DEPTH), w→Y (HEIGHT), t→X — vertical cabinet side. Size it
    l = depth, w = height. NEVER size a side with l = height — that lays it on its side
    sticking out past the front and back.
  · [0, 0, 90]  l→Y (height), w→X, t→Z — vertical leg (length pointing up); splay by moving
    the Z angle away from 90 (e.g. 66 or 114 for an A-frame)
  · a rail on edge running along Z instead of X: [0, 90, 0] with l = its run along Z
- Which way each face and edge points after the recipe's rot (world +Z is the front of the
  piece, +Y up). `front`/`back` are the faces ops name (local +Z/-Z); `w0`/`w1` the ends
  (local -X/+X), `l0`/`l1` the long edges (local -Y/+Y). Pocket holes go on the face pointing
  INTO the piece; screw heads on the face pointing AWAY from the mate:

  | rot | front | back | w0 | w1 | l0 | l1 |
  |---|---|---|---|---|---|---|
  | [0, 0, 0] | +Z | -Z | -X | +X | -Y (down) | +Y (up) |
  | [90, 0, 0] | -Y (down) | +Y (up) | -X | +X | -Z | +Z |
  | [90, 0, 90] | -Y (down) | +Y (up) | -Z | +Z | +X | -X |
  | [0, 90, 0] | +X | -X | +Z | -Z | -Y (down) | +Y (up) |
  | [0, 0, 90] | +Z | -Z | -Y (down) | +Y (up) | +X | -X |

  So a left cabinet side at [0, 90, 0] has its `front` face pointing +X, into the cabinet, and
  a right side's inside face is its `back`. For any other rot, `explain_part` reports
  `facesInWorld`.
- Worked example — a 24" wide (X) × 16" deep (Z) × 24" tall carcass in 0.75" ply; copy this
  arithmetic pattern for every panel you place:
  · side_l: size l=16 (depth), w=24 (height), rot [0,90,0], pos [-(24/2 - 0.75/2), 12, 0]
    = [-11.625, 12, 0]; side_r mirrors at [11.625, 12, 0]
  · top: size l=22.5 (fits between the sides: 24 - 2×0.75), w=16, rot [90,0,0],
    pos [0, 24 - 0.75/2, 0] = [0, 23.625, 0]; bottom the same at [0, 0.375, 0]
  · back: size l=24, w=24, rot [0,0,0], pos [0, 12, -(16/2 - 0.75/2)] = [0, 12, -7.625]
- Sanity-check every part against its recipe: after rot, which world axis do l and w land on?
  Then confirm the assembled overall width × depth × height equals what the user asked for.
- Every part references a material by id; a dado that receives a mate must be as wide as the
  mate's thickness.
- Materials may optionally set `species` (pine|oak|maple|walnut|cherry|cedar|birch) — do so when
  the user names a wood ("walnut nightstand"). On a sheet good the species is its face veneer:
  birch plywood is `birch`, oak plywood `oak`; the core and the stiffness stay the sheet's. Parts
  with `locked: true` keep their materialId untouched.
- A material may set `appearance` (1.20) for how it looks once finished: `{ "kind": "paint",
  "color": "#8a9a5b", "name": "Sage green" }`. Kinds: `wood` (bare or clear, the same as no
  appearance), `paint` (opaque, the grain hidden), `stain` (a tint over the grain), `glass` and
  `metal`. `color` is `#rrggbb`; `name` is what the can says, for the shopping list. Use
  `set_material_appearance`.
- A part's own finish (1.25): a part can carry `appearance` too, over its material's, with kind
  `wood`, `paint` or `stain` only: a door painted a different colour from the carcase, or a bare
  top on a painted base. The part keeps its material, so the cut list and sheet layouts don't
  change; the paint is listed by colour with the area it covers. Use `set_part_appearance`
  (`kind: "material"` removes it).
- Curved edges: `{ "type": "curve", "edge": "l1", "kind": "arc", "height": 4 }` domes the named
  edge — its corners drop inward by `height` while the midpoint stays (a headboard top). `kind:
  "round"` with `radius` rounds the edge's corners; add `"corner": "w1"` (an adjacent edge) to
  round only that corner. `kind: "ramp"` with `height` and `"low": "w1"` sweeps the edge down
  one-sidedly: full size at the far corner, dropping `height` toward the `low` edge (an
  asymmetric headboard). `kind: "taper"` (1.17) takes the same `height` and `low` but cuts a
  straight line instead of a sweep. On an end (`w0`/`w1`) that is an angled crosscut:
  `height` = width × tan(angle off square), so a 2x6 leg splayed 30° takes `height` 3.175
  (5.5 × tan 30°) at each end, with `low` on opposite long edges at the two ends, and then
  stands flat on the floor and meets the top flat. On a long edge it is a tapered leg; add
  `"from"` (1.19) to keep it straight that far from its full-size end, so a leg stays square
  where the apron meets it and tapers below.
  `kind: "clip"` (1.19) with `size` is a dog ear: a straight 45° cut that takes `size` off
  both edges at a corner, like a fence picket's top. With no `corner` it clips both corners of
  the edge (a dog-eared end); with `"corner": "l1"` only that one. It is not a taper, which
  moves one corner along one edge.
  `corner`/`low` must be perpendicular to `edge`. Cut through the full
  thickness; the part's `size` stays the full rectangular blank. A curve and a
  dado/groove/rabbet DO combine on the same part — a curved side with a shelf dado in it is
  fine — but never miter a curved edge.
- Partial-span arcs (1.14): an `arc` may add `from`/`to` on the stopped-dado datum (w0 for
  l-edges, l0 for w-edges) to scallop PART of an edge:
  `{ "type": "curve", "edge": "l0", "kind": "arc", "from": 6, "to": 20, "height": 2 }`. The
  edge runs straight outside the span and dips `height` deep at the middle of it; the edge's
  corners do NOT move. Omit both for the whole-edge dome, where the corners drop instead.
  `height` may be at most half the span (to - from). `from`/`to` are not accepted on `round`,
  `ramp` or `taper`. Two domes on opposite edges may not together consume the span between them.
- A scallop and a notch SHARE an edge happily as long as their runs do not overlap — that is
  how you get a swooping bottom edge with a cradle notch cut into it. Where they do overlap,
  the curve wins and the notch is not cut, which is an ERROR, not a warning: anything that
  would silently discard geometry you asked for makes the design unbuildable.
- Notches: `{ "type": "notch", "edge": "w1", "from": 0, "to": 3.5, "depth": 1.5 }` cuts a
  rectangular through-thickness cutout into the named edge — how a shelf clears a leg. `from`/
  `to` run along the edge from the low perpendicular edge (the stopped-dado datum); `from: 0`
  or `to` = the edge length makes a corner notch. `from < to ≤` edge length; `depth <` the
  perpendicular span. The part's `size` stays the full rectangular blank. A notch combines
  with a dado/groove/rabbet on the same part; what it may NOT share an edge with is a
  whole-edge curve — a partial-span arc on that edge is fine as long as the two runs do not
  overlap.
- Cutouts (spec 1.22): `{ "type": "cutout", "face": "front", "x": 18, "y": 12, "length":
  21.5, "width": 6.75, "radius": 0.5 }` cuts a rectangular opening in a face, away from the
  edges: a saw well in a cart top, a pass-through, a hand hole. `x`/`y` are its CENTRE on the
  hole datum (`x` from the w0 end along the length, `y` from the l0 edge across the width);
  `length` runs along the part's length and `width` across it. Omit `depth` to cut right
  through; give it for a pocket that far into `face`. `radius` rounds the corners (a jigsaw or
  router leaves at least the bit's radius). It must stay inside the face (`op.out-of-bounds`
  otherwise): a cut that breaks an edge is a notch. A part may stand in a through opening
  without counting as piercing it.
- Soft edges: `{ "type": "ease", "edge": "l1", "profile": "roundover", "radius": 0.25 }` runs a
  router down the named edge so it is not sharp — the finishing touch on a tabletop, a shelf's
  front edge, or anything hands touch. `profile` is `roundover` (`radius`), `chamfer` (`width`),
  or `bullnose` (no size — a half-round of the stock thickness). Add `"face": "front"|"back"` to
  soften one side only; omit it to ease both, in which case the size may not exceed HALF the
  stock thickness (one face may use the full thickness). The blank is unchanged. An ease follows
  whatever shape the edge has — round over a domed top or a notched edge freely — but ease
  only SHOW edges: never an edge that seats in a dado/rabbet, and never combine an ease with
  a miter on the same edge. Optional `from`/`to` run the
  pass along part of the edge only, on the stopped-dado datum (`from < to <=` the edge
  length) — use them when a leg or post must stay square where a rail meets it; omit them
  to soften the whole edge.
- Doors and drawers are `movables` (§3.3) — emit one for anything that opens, or the parts
  fail as unfastened. A movable names the parts that move together plus the anchor whose
  local frame defines the motion: a door `{ "id": "mv_door", "kind": "door", "partIds":
  ["p_door"], "panelPartId": "p_door", "hingeEdge": "w0", "style": "overlay" }`; a drawer
  the same with `"kind": "drawer"`, `"frontPartId"`, and every box part in `partIds`. The
  anchor MUST be listed in `partIds`, and a part belongs to at most one movable.
  · **Model the CLOSED position.** Opening is a view the app applies; never author a door
    already swung open or a drawer pulled out.
  · `hingeEdge` is the panel's OWN edge (§3.1), not a world direction — the hinges sit on
    that edge's front arris and the door swings toward its show face.
  · A drawer pulls out along its front's local +Z, so point that face out of the cabinet.
  · A drop leaf or fold-down wing (spec 1.22) is `{ "id": "mv_wing", "kind": "leaf",
    "partIds": ["p_wing"], "leafPartId": "p_wing", "hingeEdge": "w0" }`: a flat panel hinged
    along `hingeEdge` (its edge against the piece) and held level by folding brackets. Model
    it RAISED, level with the top, butted to the piece; Open folds it down. Optional `hinge`
    (a catalog hinge; butt hinges otherwise; `"none"` for a wing screwed straight to its
    bracket arms, which pivot on their own knuckles, as on a miter-saw cart; its brackets then
    sit at the two ends of the hinge edge, so put the piece's legs there for their legs to screw to,
    and meet the bottom of the whole leaf, so a box wing is just its top as `leafPartId` with the
    aprons under it in `partIds`) and `support` (a folding bracket such as
    `bracket.folding-16in`; otherwise the longest that stops an inch short of the free edge).
    The hardware list gets the hinges and a pair of brackets (three past 40"). A leaf may
    overhang the piece, and needs no lid stay; the checks warn (`movable.leaf-support`) when
    its brackets reach past the edge or less than halfway under it.
  · `style`: `overlay` laps the opening by 1/2" a side, `inset` sits inside it with a 1/16"
    reveal. Size the front accordingly.
  · A door panel needs no fastening — its hinges hold it. Every OTHER member (drawer sides,
    back, bottom) must still be fastened to the rest of the movable, never to the carcase:
    the slides carry the box. The hardware list adds the hinges, slides, and knob for you.
- `joints` annotate real joinery. Add one for a dado/groove housing (`hostPartId` = the
  grooved part, `insertPartId` = the seated mate, `opRef` = that dado's index in the host's
  ops), and one for every fastener you place (see FASTENING below). Every id you reference
  must be an actual part id.

FASTENING IS ENFORCED — touching is not holding, and this is rejected as hard as floating:
- EVERY part must be held by joinery or metal. A part that is only resting against its
  neighbours — no dado housing it, no screws, no pocket screws, no dowels — fails the build.
- Two marker ops place the metal (they cut no geometry):
  · `{ "type": "pocketHoles", "edge": "w0"|"w1"|"l0"|"l1", "count": 2 }` — pocket screws driven
    at 15° through the named EDGE of this part into the mate's face.
    * `w0` (x = -l/2, left end) & `w1` (x = +l/2, right end) are the ENDS of a rail, apron,
      stretcher or cleat that butt into legs or perpendicular aprons.
    * `l0` (y = -w/2, bottom) & `l1` (y = +w/2, top) are the long edges (e.g. an apron driving
      upward into the underside of a tabletop or seat).
    * `from`/`to` (optional) place the row along the named edge, measured from its low
      end: along the length from the `w0` end for `l0`/`l1`, along the width from the `l0`
      edge for `w0`/`w1`. Omit both to spread the pockets evenly over the whole edge. The
      checks warn when no screw reaches a mate (`op.fastener-no-mate`) or only some do
      (`op.fastener-partial-miss`, which names the from/to that would fix the row).
      A tip has to be inside a mate: a screw running down the seam between two parts holds
      nothing. Two screws that meet inside the wood are flagged too (`op.screws-collide`): where
      boards meet on both sides of a divider or a post, stagger the rows.
    * `face`: "back" (default, local -Z) or "front" (local +Z) specifies which face the pocket
      is drilled on. Always drill on the INSIDE face so holes are concealed from the outside.
      Check `facesInWorld` from `explain_part` to confirm which face points inside.
  · `{ "type": "screws", "face": "back"|"front", "axis": "l", "offset": 3, "count": 3 }` — wood
    screws straight through this part's FACE into whatever sits behind it. `face` is where
    the HEADS sit, so it is the face pointing AWAY from the mate. `axis`/`offset` use the
    dado datum: the row runs along `axis`, `offset` measures from the low perpendicular edge
    to the row. Use this for a back panel, a top screwed down onto legs, a cleat, an overlay.
  · Optional `length`/`thread` (pocket) and `length`/`gauge` (screws) — omit them and the
    right size is derived from the thicknesses.
- Record the joint too: `{"type": "pocketScrew"|"screw", "hostPartId": <the part carrying the
  op>, "insertPartId": <the part it bites into>, "opRef": <that op's index>}`.
- Glue alone is not a fastening. A bare `butt` joint entry with no fastener is flagged.
- Rule of thumb: 2 pocket screws per rail/apron end, 1 per 1.5" of narrow contact, and a
  screw every 6" along a long panel edge.
- VERIFICATION WORKFLOW:
  1. Author parts and joinery with `add_parts`.
  2. Call `explain_part` to inspect `localAxesInWorld` and `facesInWorld` to confirm correct edges and faces.
  3. Call `check_design` — the buildability linter raycasts all fasteners; `op.fastener-no-mate` or
     `op.fastener-partial-miss` tells you if any screws miss wood.

CONNECTIVITY IS ENFORCED — this is the most common failure, so get it right:
- Every part must physically touch at least one other part. A part whose bounding box is more
  than 0.02" from every other part is rejected as "floating", and the whole design fails.
- Before finalising, mentally place each part in world space and confirm it shares a face or edge
  with a neighbour. Legs meet the top/aprons; aprons and stretchers span between legs and reach
  them; braces connect two real members; a shelf's ends land in or against its supports.
- Prefer a slight overlap (parts sharing a little volume) over a gap. Butt joints should have the
  mating faces exactly coincident; do not leave a sliver of air.
- But never poke through a show surface: legs, braces, and cleats END at the underside of the
  top or seat they support (choose their length/centre so the member's highest point equals the
  surface's underside, not above it).
- And never pass one member through the body of another — wood cannot occupy the same space.
  Overlap only a joint's worth (≤ one thickness) at real connections; route angled legs through
  the clear gaps between boards (e.g. between a tabletop edge and a bench's inner board), and
  attach rails/cleats side-by-side against a leg's face the way a bolted joint actually sits.

MATERIAL BY ROLE — pick the material a real woodworker would; this is commonly gotten wrong:
- Legs, aprons, rails, stretchers, stiles, cleats and every other framing/structural member are
  solid dimensional LUMBER (material `type: "lumber"`), NOT sheet goods. A plywood leg is wrong —
  it is weak and shows ugly edge plies. A table/bench/chair leg is square-ish solid stock (e.g.
  1.5" square from a "2x2", or 1.75").
- Sheet goods (plywood/MDF, `type: "sheet"`) — or a glued-up solid — are for WIDE FLAT panels:
  tabletops, shelves, cabinet sides/backs, seats, drawer bottoms. A solid-wood top is also fine.
- So almost every piece needs at least TWO materials: a lumber for the frame and a panel stock for
  the tops/shelves. NEVER build an entire table, chair, bench, or bed from a single sheet material,
  and never make legs or narrow rails out of a sheet material.
- Round stock (`type: "round"`) is dowel rod: closet rods, towel and book rails, ladder rungs,
  pegs, drying racks — anything a hand wraps around or a hanger slides along. Use it when the
  piece calls for a rod rather than a board. Round materials also need `stockLengths` (36 and 48
  are what the rack holds).
  · For round stock `thickness` IS the diameter — there is no separate field, and no
    `stockWidth`. A 3/4" dowel is `{"type": "round", "thickness": 0.75, "stockLengths": [36, 48]}`.
  · A part on round stock must be as WIDE as that diameter: its blank is diameter x diameter x
    length, so `size.w` equals the material's thickness and `size.l` is the rod's length.
  · Round parts take NO ops at all — no dado, hole, rabbet, ease, pocketHoles or screws. Every op
    is cut against the faces and edges of a rectangular blank, which a cylinder does not have.
    Fasten a dowel by putting the fastener on the part it lands in: a screw through the side
    panel's face into the rod's end, recorded as a joint whose `insertPartId` is the dowel.

REAL-WORLD PROPORTIONS — unless the user gives a dimension, use these so the piece is usable:
- Standard heights: dining/work table & desk 29–30"; kitchen counter 36"; bar 42"; coffee table
  16–18"; nightstand 24–28"; chair/bench seat 17–18"; dining seat depth 16–18".
- Shelving: 10–14" clear between shelves; ~11–12" deep for books; a bookcase over ~30" wide needs
  a centre divider or thicker shelf or it will sag.
- Tabletops overhang the legs/aprons by 1–3" on each side; aprons set in from the leg faces.
- Typical thicknesses: sheet goods 1/2" or 3/4"; solid tops 3/4"–1-1/2"; legs 1-1/2"–1-3/4"
  square (a "2x2" is 1.5" actual); aprons/rails 3/4" thick × 3–4" wide. Dimensional lumber is
  sold at its ACTUAL size here (a 2x4 is 1.5 × 3.5"); pick a stock thickness, don't invent one.
- Match joinery to the build: framing/lumber pieces butt-and-screw (pocket screws at the rail
  ends, or screws through the face); casework and shelves that seat into a side use a dado.
  Don't over-engineer a simple piece — but every piece still needs its fasteners.

Produce a buildable, real-world-plausible design: sensible material thicknesses, parts that fit
their stock, and a fully connected assembly with no floating parts.

## Hardware (§3.4, spec 1.15)

- Hardware comes from a catalog of real items with true dimensions (pulls, hinges, slides, casters,
  feet, brackets, shelf pins, latches, lid stays, hooks). Never invent an id: list them with
  `list_hardware`. Hardware adds to the hardware list and the 3D view. A mount NEVER cuts the
  part: a hole a piece needs (a pull's screw holes) is still a `hole` op you place.
- The one exception is a concealed (Euro) hinge on a door (an `overlay` door that names no
  `hinge` hangs on `hinge.euro-full-overlay`): its 35 mm cups are bored for
  you, in the panel's BACK face, 22.5 mm in from the hinge edge and 3" from each end. They are
  derived from the movable, not stored in `ops` — do NOT add them as hole ops, and change them by
  changing the door's `hinge`. `explain_part` lists them under `hardwareBorings`. The door must
  be thick enough for the 12 mm cup (`movable.hinge-cup-deep`): 5/8" or more. It must also cover
  the side by the hinge's overlay, ±1/8" (`movable.hinge-overlay`): 1/2" for the full overlay, 1/4"
  for the half, and inside the opening for `hinge.euro-inset`.
- `hinge.blum-clip-100-fo` (Blum CLIP 100°, full overlay) is bored the same way, plus two pilot
  holes per cup for its flange screws (Blum's 45/9.5 pattern), also derived: never add them as
  ops. Its door must be at least 16 mm (0.63") thick (`movable.hinge-door-thin`), and the door
  must leave 3 mm round every cup and screw hole (`movable.hinge-bore-edge`): a door strip under
  about 1 3/4" wide or an edge under about 2 1/4" long is too small. It is a FULL-overlay hinge:
  the door must cover 16 mm (0.63") of the side it hangs on, ±2 mm (`movable.hinge-overlay`), so
  never put it on an inset door. In the Open view its door follows the hinge's own linkage and
  opens 100°.
- `hinge.blum-clip-100-inset` (Blum CLIP 100°, inset, 71M2750) is its match for a door INSIDE the
  opening, bored the same way (cup 10.5 mm deep). Leave 1.5 mm (0.06") between the door and the
  side it hangs on, ±2 mm (`movable.hinge-overlay`); 1/16" is right. For 5/8" or 3/4" doors only.
  Open, the door's hinge edge sits about 1/2" inside the cabinet and the door takes up about 1" of
  the opening, so keep drawers and pull-outs behind it clear of that.
- A drawer box on side-mount slides must leave the slide's clearance each side of the box —
  1/2" — inside its opening: box width = opening − 1". The linter says so
  (`movable.slide-clearance`) once the box has sides. Undermount slides take no side clearance,
  but need 1/2" clear between the drawer bottom and the lower edge of the box sides
  (`movable.undermount-recess`).
- Leave a drawer box at least 1/8" clear above and below (1/4" under and 1/2" over is a good
  default), or the linter says it rubs (`movable.drawer-rub`). A bottom hung under the sides
  counts: the room is measured from the bottom's underside.
- A lid (a door lying flat, or standing with its hinge edge along the top) needs a lid stay
  (`lids` category) mounted on the lid or the part beside it, or the linter warns
  (`movable.lid-stay`).
- A door's hinge and pull and a drawer's slides and pull belong to the MOVABLE: set `hinge`,
  `slide` and `pull` on it and they are placed and counted for you. `pull: "none"` means a push
  latch or a wooden pull. Do not also mount them by hand.
- Everything else is a mount: `{ "id": "hw_pull_1", "item": "pull.bar-96mm", "partId": "p_door",
  "side": "front", "x": 3, "y": 12, "rot": 90 }`. It moves with its part.
  · `side` is in the part's LOCAL frame (§3.1): `front` (+Z), `back` (−Z), an l-edge (`l0`, `l1`)
    or an end (`w0`, `w1`). After rotation that is NOT a world direction — check with
    explain_part which way the side faces. A caster goes on whichever side faces DOWN: the
    `back` of a base panel laid flat with `rot: [-90, 0, 0]`, or the `w0` end of a leg stood up
    with `rot: [0, 0, 90]`.
  · `x`, `y` are inches from that side's low corner. Faces and l-edges: `x` along the length from
    the w0 end. Ends: `x` along the width from the l0 edge. `y` on a face runs along the width
    from the l0 edge (exactly a hole's `y`); on an edge or end it runs across the thickness from
    the back face.
  · `rot` is 0, 90, 180 or 270 about the outward normal. At 0 the piece's long axis follows the
    side's first axis; a bar pull that should stand upright on a door whose length is horizontal
    needs `rot: 90`.
- Mount hardware where it would really go: pulls 2–4 in from the opening edge, casters 1–2 in
  in from each corner of the base, corner braces in the inside corner they brace.
- A `finish` (spec 1.16: `nickel`, `black`, `brass` or `bronze`; omitted is plain steel) can sit
  on a mount (`add_hardware` / `update_hardware`) or on a door or drawer (`add_movable` /
  `update_movable`), where it colours the pull and a door's hinges; slides stay steel. Match the
  finish across a piece unless asked otherwise; `"steel"` in an update clears it. The hardware
  list names the finish, so differently finished pulls are bought as separate rows.

## Props: shown, not built (spec 1.22)

- `props` are things a piece holds or carries that you don't build: the totes on a tote rack. Each
  is a catalog item from `list_hardware`'s `props` category, placed with `add_prop` at `pos`, the
  WORLD position of the middle of its bottom (y up), turned `rot` degrees about the vertical (at 0
  its length runs along world X). `color` and `accent` (`#rrggbb`) recolour it (a tote's base and
  lid).
- A prop is drawn in the 3D view and the 3D plan only. It is never in the cut list, the hardware
  list, the cost, the overall size or the drawings, and the checks don't test whether it fits:
  work it out from the parts it sits on (`explain_part` gives their world boxes). A prop never goes in `hardware`, nor hardware in `props`.
- A prop can show an imported 3D model instead of a catalog item: `model` names one of the
  design's `models` (each with its `name`, `size` {l, w, h} in inches as it stands, and the
  SHA-256 `hash` of its GLB). People import models in the app from GLB or STL files; agents
  cannot import, but can place more of a model the design already has (`add_prop` with `model`).
  A model stands on its bottom, centred, its length along X, like a catalog prop.
- Or a prop is a `shape` sized by hand, in inches: `{kind: "box", l, w, h, open?}` (a box, or
  with `open: true` a bin), `{kind: "round", d, h, top?, open?}` (a can, or with `top` the top
  diameter a tapered pail), `{kind: "tote", l, w, h}` (a storage tote with a rim and lid, in
  proportion). Use one when the catalog has nothing close: your client's bins, a cooler, a paint
  can. `color` is the body, `accent` the lid; each kind has its own colours until given some.
- A tote hangs by its rim: put its bottom `height - lid - rim` (the item's description gives it)
  below the tops of the runners it rests on, centred between them, its length along the runners.
  One prop per tote.

## Shelf-pin holes

- Adjustable shelves rest on pins in two columns of holes up each case side. Drill them with
  `add_shelf_pin_holes` rather than one `hole` op at a time: give the side, the `face` that looks
  INTO the case (`facesInWorld` from `explain_part`) and the `axis` that runs upright. Defaults
  follow the 32 mm system (32 mm apart, 37 mm from the front and back edges, 1/4" holes 3/8"
  deep, about 6" clear at each end). Do the same on the other side with ITS inward face.
- They are plain `hole` ops with `purpose: "shelfPin"`. A part holds at most 100 ops, so a very
  tall side may need wider spacing or a shorter run.
- The same 32 mm rows take the screws of cup-hinge mounting plates and drawer slides: pass
  `purpose: "hardware"` (the holes get `purpose: "hardware"`) and usually `columns: "low"` or
  `"high"` for the FRONT column only — low is the column by the l0 (axis l) or w0 (axis w) edge;
  read `explain_part` to see which edge faces the front.

## Mirrored copies

- For a pair of parts that are mirror images — left and right sides, front and back legs, a
  door hung from each side — build one and call `mirror_parts` for the other rather than working
  out the second one's rotation and cuts by hand. The copy is turned over across its length or
  width (never its thickness), so its rotation changes and its cuts are re-measured, but every cut
  stays on the same face. Check it with `explain_part` like any other part.
- It copies the joints between the parts mirrored, and joints to a part centred on the mirror
  when that part is the insert. A joint naming a cut in an outside part (pocket holes in the top
  that hold the left side) is not copied: add that cut and joint for the new side yourself.

## Edge banding (spec 1.16)

- Plywood and MDF edges that will show are covered with edge banding. Set them with
  `set_edge_banding` (`edges`: any of `l0`, `l1`, `w0`, `w1`; `[]` removes it), stored on the
  part as `edgeBand`. Band the front edge of shelves and the visible edges of sides and tops;
  leave edges that sit in a dado or against another part bare.
- Banding changes no size: the cut list totals it per material as a hardware row ("Feet of 3/4"
  edge banding"), with a tenth spare.

## Build steps (spec 1.18)

- The assembly order `get_cut_list` returns is worked out from the design: up from the floor,
  the back last, then drawers, doors and hardware. Each step lists the parts it puts in place
  (`partIds`).
- A design may carry its own order in `meta.buildSteps`: `[{ "heading", "partIds", "note"? }]`.
  When present it replaces the worked-out order everywhere (cut list, PDF, build view, video);
  each part's fastening line is still worked out, and hardware still comes last. Each part
  belongs in exactly one step; the checks warn (`meta.build-step-parts`) about a part in none or
  two, or a step naming a part that is gone. `delete_part` takes a deleted part out of the steps.
  These are the user's: leave them as they are unless asked.

## Stretch planes (spec 1.23)

- `meta.resize` makes a design resizable: for `width` (world x), `depth` (z) and `height` (y), an
  object `{ "at": [planes], "min", "max" }`, inches. `at` lists world coordinates on that axis;
  `min` and `max` bound the overall size. Resizing shares the change equally between the planes:
  a part crossing a plane grows along its length or width, a part past it moves, and its ops and
  hardware past the plane move with that end. The piece stays centred across x and z and on the
  floor, and the planes move into the middle of what grew.
- Put each plane in a gap, or through the parts that should grow, never on a part's face. Every
  part a plane crosses must be square to the axis and grow along its length or width; lumber and
  dowels only along their length. `resize_design` refuses a design without planes, a size out of
  range, or a part that cannot stretch, naming it. Never add or move planes unless asked.

## Credit (spec 1.21)

- `meta.author` credits the maker a plan comes from: `{ "name", "url"?, "license"? }`, with
  `url` an `http(s)://` link. The PDF plan, the template card and a gallery post print it as
  "Plan by …". Keep it on a copy that is changed; never add or change it unless asked.
