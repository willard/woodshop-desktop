---
name: woodworking-lumber-and-sheet-goods
description: Choose and buy wood for a project — species for the job, dimensional lumber versus hardwood boards versus plywood/MDF, nominal versus actual sizes, board feet, sheet layout and waste allowance, grain direction and appearance. Use when picking materials for a design, converting a cut list into a shopping list, estimating cost or board feet, or answering what wood or plywood to use for a piece.
---

# Lumber and sheet goods

## 1. Which kind of stock

| Use | Stock | Why |
|---|---|---|
| Legs, aprons, rails, stiles, frames | Solid lumber | Strong along the grain; edges look clean; takes joinery |
| Wide panels: case sides, shelves, backs, cabinet tops, drawer bottoms | Plywood (or MDF if painted) | Flat, stable, cheap per sq ft, no movement |
| Painted cabinets, doors, cut-outs | MDF | Flat, smooth, no grain; heavy, weak screw-holding on edges, swells if wet |
| Show tops on furniture | Solid glue-up, or hardwood plywood edged in solid | Solid is repairable and looks best; plywood is stable |
| Shop furniture, garage racks | Construction lumber (2x) + 3/4" plywood or OSB | Cheap, stiff, easy to get |
| Outdoor | Cedar, redwood, white oak, teak, pressure-treated pine (not for food or skin contact) | Decay resistance |
| Rods, rungs, pegs | Hardwood dowel | Round, strong along grain |

Never make legs or narrow rails from plywood: weak, and the edge plies show.

## 2. Sizes: nominal is not actual

**Construction / softwood lumber** is sold by nominal size, surfaced smaller:

| Nominal | Actual |
|---|---|
| 1x2, 1x3, 1x4, 1x6, 1x8, 1x10, 1x12 | 3/4 × 1-1/2, 2-1/2, 3-1/2, 5-1/2, 7-1/4, 9-1/4, 11-1/4 |
| 2x2, 2x3, 2x4, 2x6, 2x8, 2x10, 2x12 | 1-1/2 × 1-1/2, 2-1/2, 3-1/2, 5-1/2, 7-1/4, 9-1/4, 11-1/4 |
| 4x4, 6x6 | 3-1/2 × 3-1/2, 5-1/2 × 5-1/2 |

Lengths: 8, 10, 12, 16 ft (studs 92-5/8 and 104-5/8).

**Hardwood** is sold rough by thickness in quarters (4/4 = 1", 5/4, 6/4, 8/4) in random widths
and lengths, by the board foot. Surfaced on two sides (S2S), 4/4 ends up 13/16"–3/4", 5/4
about 1", 6/4 about 1-1/4"–1-3/8", 8/4 about 1-3/4". Plan 3/4" parts from 4/4.

**Sheet goods**: 4 × 8 ft (48 × 96"; some 49 × 97 with factory edges to trim). Actual
thickness runs under nominal: "3/4" plywood is 23/32" (0.719) or less, imported often 18 mm
(0.709); "1/2" is 15/32"; "1/4" is 7/32"–5.2 mm. Baltic birch comes metric (12, 15, 18 mm)
in 5 × 5 ft sheets. Measure before cutting dados, and set it in the design
(`set_material_thickness`).

## 3. Board feet and buying

- One board foot = 144 cubic inches: `BF = thickness(in, nominal quarters) × width(in) ×
  length(in) / 144`, or `T × W × L(ft) / 12`. A 4/4 board 6" wide and 8 ft long is 4 BF.
- Add **waste**: 20–30% for straight-grained furniture work; 40–50% when matching figure or
  using rough random-width stock; 10–15% for construction lumber.
- Sheets: lay the parts out on a 48 × 96 grid with a 1/8" kerf between them; grained parts
  cannot turn. Buy an extra sheet when the layout is over about 85% full.
- Cut list order: long parts first from the straightest boards; small parts from the
  offcuts.

## 4. Species, briefly

| Species | Character | Good for |
|---|---|---|
| Pine (eastern white, ponderosa) | Soft, light, cheap, dents | Paint-grade, rustic, shop, kids' furniture |
| Douglas-fir / SYP (2x lumber) | Stiff, strong, splintery | Benches, shop frames, structure |
| Poplar | Even, soft-ish hardwood, greenish | Painted furniture, drawer sides, secondary wood |
| Red oak | Hard, open grain, moves a lot | Tables, chairs, trim; not outdoors |
| White oak | Hard, closed pores, rot resistant, quartersawn rays | Mission/Arts-and-Crafts, outdoor, tables |
| Hard maple | Very hard, pale, blotches with stain | Workbench tops, cutting boards, drawers |
| Cherry | Medium-hard, darkens with light | Fine furniture |
| Walnut | Medium-hard, dark, stable | Show pieces, tops |
| Cedar | Soft, aromatic, rot resistant | Outdoor, chests, closet linings |
| Ash | Hard, tough, flexible | Chairs, tool handles |

Woodshop's `species` field takes pine, oak, maple, walnut, cherry or cedar; pick the nearest
and say which real species you meant.

## 5. Grain and appearance

- Grain runs the **long way** of a part: legs up, rails across, shelves along the span, case
  sides vertical. On plywood set `grainAxis` deliberately on every part.
- On a show top, alternate the growth-ring arcs of glued-up boards, match colour, and avoid
  putting the sapwood edge at the front.
- Plywood edges that show get edge banding or a solid edge (`set_edge_banding`).
- Plywood face grades: A (paint or clear), B (minor repairs), C/D (hidden). Hardwood ply
  "A1" = good face, good-ish back. Use a good-both-sides sheet where both faces show
  (shelves, open case sides).

## 6. In Woodshop

- Almost every piece needs at least two materials: a `lumber` for the frame, a `sheet` (or
  glue-up) for the panels. An all-plywood case can use one. Round stock is `type: "round"`.
- Use the **actual** sizes above for lumber thickness and width; the cut list counts boards
  and sheets from them.
- After building, read `get_cut_list`: confirm the board feet and sheet count look right and
  that no grained part failed to fit a sheet.
