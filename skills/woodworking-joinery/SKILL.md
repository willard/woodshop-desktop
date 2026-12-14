---
name: woodworking-joinery
description: Choose and size woodworking joints — dado, rabbet, groove, pocket screw, screw, dowel, miter, mortise and tenon, dovetail — for a given piece, load and skill level, and map them onto Woodshop ops. Use when deciding how parts of a cabinet, table, bench, shelf or box join, how deep or wide a dado, rabbet or tenon should be, or how many fasteners a joint needs.
---

# Joinery: choosing and sizing joints

A joint has to do three things: locate the parts, carry the load, and survive wood movement
(see the `woodworking-wood-movement` skill). Pick the simplest joint that does all three with
the tools the person has.

## 1. Pick the joint

| Situation | First choice | Also good | Avoid |
|---|---|---|---|
| Shelf, top or bottom in a plywood case side | Dado, 1/3 of side thickness | Shelf pins (adjustable), dado + screws | Butt + glue only |
| Case back | Rabbet in the sides, back screwed in | Groove (captured back) | Back nailed to raw edges on show sides |
| Case corner (top to side) | Rabbet or dado + screws/glue | Pocket screws from the inside, dowels | Miter in plywood without spline |
| Face frame | Pocket screws | Dowels, mortise and tenon | Butt + nails |
| Table/bench apron to leg | Mortise and tenon | Dowels (2 per joint), pocket screws + corner block | Single screw |
| Rails in a 2x shop/garage frame | Screws through the face, pocket screws | Half laps + screws | Nails only |
| Drawer box | Rabbet or locking rabbet + glue + brads; dovetails | Pocket screws on sides (hidden by front) | Butt + glue |
| Drawer / cabinet bottom | Groove 1/4"–3/8" up from the bottom edge, bottom floating | Rabbet + screws | Bottom glued in a groove in solid wood |
| Frame-and-panel door | Stub tenon (tongue) in groove; cope and stick | Mortise and tenon | Panel glued in |
| Box corners, show work | Miter with spline/key, dovetails | Box (finger) joint | Plain glued miter on end grain |
| Top to aprons | Figure-8s, buttons, slotted screws (solid); screws/pocket screws (ply) | — | Screwed solid through solid wood |

Rules behind the table:
- **Glue needs long grain.** Long-grain to long-grain bonds are stronger than the wood; end
  grain barely holds. A joint whose glue faces are end grain needs metal, a dowel, a spline or
  a tenon.
- **Mechanical interlock beats glue area.** A dado or rabbet stops racking and carries a shelf
  load on its shoulder; screws then only keep it closed.
- **Racking** (the parallelogram failure of shelves and benches) is stopped by a fixed back, a
  diagonal brace, deep aprons, or wide shoulders — not by more screws in a butt joint.

## 2. Size it

**Dados and grooves (in 3/4" stock)**
- Depth: 1/4" to 3/8" — about **1/3 of the thickness** of the piece being cut, never past 1/2
  of it. 1/4" in 3/4" plywood is standard; 1/8"–3/16" in 1/2" stock.
- Width: exactly the mating part's **actual** thickness (23/32" for "3/4" plywood). Read it
  off the material, not the nominal size.
- Keep a dado at least 3/4" from the end of a side so the short grain past it does not break.
- A stopped dado (stop 3/8"–3/4" short of the front edge) hides the joint on a show face.

**Rabbets**
- Back rabbet: width = back thickness (plus 1/4" if the back must be scribed to a wall),
  depth about 1/2 the side thickness (3/8" in 3/4" stock).
- Case-corner rabbet: width = mating thickness, depth 1/2 to 2/3 of the rabbeted piece.

**Mortise and tenon**
- Tenon thickness about **1/3 of the rail thickness** (1/4" on 3/4" stock, 3/8"–1/2" on
  1-1/8"–1-1/2" stock); round to a chisel or bit size.
- Tenon width up to about 2/3 of the rail width; past about 6 × its thickness, split it into
  two tenons with a gap between, so the mortise walls do not weaken and the wood can move.
- Tenon length: at least 2–3 × its thickness; 1" to 1-1/4" for table aprons, longer for
  chairs and large tables (racking load). Mortise 1/16" deeper than the tenon is long.
- Leave at least 1/4" (better 3/8") of wall outside the mortise, and offset apron tenons toward
  the outside of the leg so tenons from two aprons do not collide; miter their ends where they
  meet.
- Shoulders 1/8"–1/4" on the faces; 1/4"–1/2" on the edges.

**Dowels**
- Diameter about 1/2 the stock thickness (3/8" in 3/4" stock), at least two per joint so it
  cannot spin, 2–3" apart, embedded about 1" each side (2" long total for 3/4" parts).

**Pocket screws**
- 3/4" stock: 1-1/4" screws; 1-1/2" stock: 2-1/2" screws. Coarse thread for softwood and
  plywood, fine thread for hardwood.
- Two per rail end on rails 2"–4" wide, one more per extra 1.5"–2" of width; every 6"–8" along
  a long joint. Drill on the hidden face.

**Screws through the face**
- Length: about 2 × the thickness of the piece being attached, but no more than leaves 1/8"
  of the receiving part beyond the tip. Spacing about every 6" on a panel edge, 2" in from ends.

**Dovetails**
- Slope 1:6 to 1:8 (1:6 softwood, 1:8 hardwood). Half pins at both ends. Pin and tail size is
  taste; machine dovetails have equal pins and tails.

## 3. In Woodshop

Woodshop's ops and joint types (`get_conventions` has the exact fields):

| Real joint | Woodshop |
|---|---|
| Dado / groove | `dado` / `groove` op on the host + a `dado` joint (`opRef` = that op's index) |
| Rabbet | `rabbet` op on the host + a `rabbet` joint |
| Pocket screws | `pocketHoles` op on the rail end/edge + a `pocketScrew` joint |
| Screws | `screws` op on the face holding the heads + a `screw` joint |
| Dowels | `dowel` joint between the two parts; if it names an `opRef`, that op must be a `hole` on the host (the dowel hole) |
| Miter | `miter` op on each mating edge; still needs a fastener (spline drawn as dowels/screws, or brads as `screws`) |
| Mortise and tenon, dovetail, half lap | Not drawn as geometry. Model the parts at their shoulder-to-shoulder size, butted, record a `dowel` joint between them (or a `screws` op + `screw` joint), and tell the person the real joint and its tenon length so they add it to the rail length when cutting |
| Shelf pins | `add_shelf_pin_holes` (32 mm system) |
| Figure-8 / corner brace / mending plate | `add_hardware` with `plate.figure-8`, `bracket.corner-*`, `plate.mending-*`. Hardware mounts do NOT count as fastening for the linter: the part still needs a joint or a fastener op |

- Glue alone is not a fastening in Woodshop; every joint needs a housing or metal.
- A dado's `width` must equal the seated part's material thickness; `set_material_thickness`
  to the real ply size and the dados follow.
- Explain every joint you chose and why in your summary, especially one the model can only
  approximate (a mortise and tenon recorded as dowels).
