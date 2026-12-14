---
name: woodworking-wood-movement
description: Account for seasonal wood movement when designing solid-wood furniture — how much a board swells and shrinks across its grain, which joints fight it, and how to attach tops, panels, cleats and breadboard ends so they do not crack or bind. Use when a design has a solid-wood top, glued-up panel, frame-and-panel door, cross-grain cleat or breadboard end, or when asked why wood cracks, cups or splits, or how much a board will move.
---

# Wood movement

Wood takes on and gives off moisture with the seasons, and it changes size as it does. A
design that ignores this cracks tops, splits panels and pops joints within a year or two. The
rules below come from the U.S. Forest Products Laboratory's data (the *Wood Handbook*) and
standard furniture practice.

## 1. What moves, and which way

- **Along the grain** (a board's length): almost nothing, about 0.1–0.2% from green to dry.
  Ignore it for furniture.
- **Across the grain** (a board's width and thickness): a lot. Flatsawn faces move along the
  growth rings (*tangential*); quartersawn faces move across them (*radial*). Tangential
  movement is roughly 1.5–2.5 times radial. Quartersawn stock is the stable choice.
- **Plywood, MDF and particleboard barely move** in either direction: their layers cross. A
  plywood top can be screwed down solid. The rules below are for **solid wood**.
- Wood only moves between dry and its fibre saturation point (about 28–30% moisture content).
  Indoors it lives between about 6% and 12%, depending on climate and season; the drier the
  climate, the lower the end of that range.

## 2. How much: the estimate

Average shrinkage from green to oven-dry (% of the green size), from the Forest Products
Laboratory table:

| Species | Radial % | Tangential % |
|---|---|---|
| Red oak (northern) | 4.0 | 8.6 |
| White oak | 5.6 | 10.5 |
| Hard (sugar) maple | 4.8 | 9.9 |
| Black walnut | 5.5 | 7.8 |
| Black cherry | 3.7 | 7.1 |
| Eastern white pine | 2.1 | 6.1 |
| Ponderosa pine | 3.9 | 6.2 |
| Douglas-fir (coast) | 4.8 | 7.6 |
| Western red cedar | 2.4 | 5.0 |
| Yellow-poplar | 4.6 | 8.2 |
| White ash | 4.9 | 7.8 |
| Shagbark hickory | 7.0 | 10.5 |
| American beech | 5.5 | 11.9 |
| Yellow birch | 7.3 | 9.5 |

Since that shrinkage happens over about 30 points of moisture content, estimate:

```
change ≈ width × (shrinkage% / 100) × (ΔMC / 30)
```

Use the tangential figure for flatsawn boards (the usual case), radial for quartersawn. The
straight-line split slightly under-reads the true per-percent coefficient; round up.

Worked example: a 36" wide flatsawn red oak top, 6% → 12% MC between a dry winter and a humid
summer: 36 × 0.086 × 6/30 = **0.62"**. Plan for about 5/8" of total movement across the top,
and nothing along its length.

Quick rule when you have no species: **about 1/4" per foot of width** for flatsawn hardwood
across the seasons in a heated, unconditioned house; half that in a climate-controlled one.

## 3. Design rules

1. **Never fix solid wood rigidly across its grain** to something that does not move with it.
   A top glued or screwed solid to aprons all round, a cleat glued across a panel, a panel
   glued into its frame: each one splits.
2. **Tabletops** attach with fasteners that let the top slide across its width:
   - Figure-8 fasteners (Woodshop: `plate.figure-8`), one per 12–16" of apron, mortised into
     the apron's top edge.
   - Wooden buttons in a groove on the apron's inside face, with a gap at the bottom of the
     tongue so the top can pull them.
   - Screws through slotted or oversized holes in the apron or a cleat: slot runs across the
     top's grain; centre screws fixed, outer ones slotted.
   - Fix the top solid only along a line at its centre (or at the back of a desk, so the front
     overhang stays even) and let it float from there.
3. **Frame-and-panel**: the solid panel floats in a groove, unglued (a dot of glue at the
   centre of each end at most). Size it so it neither falls out in winter nor bursts the frame
   in summer: groove depth about 3/8", panel cut 1/16"–1/8" short of the groove bottom on each
   side, more for a wide panel made in a dry season, less in a humid one.
4. **Cleats and battens across a solid panel** (a breadboard end, a cleat under a shelf or
   seat): glue or screw only the centre; slot the other holes, or peg through elongated holes.
5. **Breadboard ends**: the tongue is glued only at the middle 2–3"; outer pegs go through
   elongated holes. Expect the top to be wider or narrower than the breadboard by season.
6. **Drawer and cabinet fronts in solid wood**: in a humid season allow a larger reveal; orient
   flatsawn fronts so their width is small, or use plywood or quartersawn stock.
7. **Grain direction in a joint**: a long-grain-to-long-grain glue joint (an edge glue-up,
   a face lamination) is stronger than the wood. End grain does not glue. Cross-grain
   long-grain joints wider than about 3" will fail as the wood moves.
8. **Wide flat parts that must stay flat** (case sides, doors, tops in a damp shop): prefer
   plywood with solid edging, quartersawn stock, or narrow boards glued up with alternating
   ring orientation.

## 4. In Woodshop

- Woodshop does not simulate movement; you design for it. When a design has a **solid-wood**
  top (a `lumber` material, or a sheet material standing in for a glue-up), show the
  figure-8s as mounts (`add_hardware`, `plate.figure-8`, on each apron's top `l1` edge, one
  per 12–16"). Mounts do not count as fastening for the linter, so also fasten the top:
  `screws` through a cleat or the aprons into the top, recorded as a `screw` joint. Tell the
  person that every screw except those on the centre line goes through a slotted hole across
  the top's grain, and that the figure-8s are the real attachment.
- A plywood top may be screwed or pocket-screwed straight down; no allowance needed.
- A solid panel in a frame: a `groove` in the frame members, the panel sized short of the
  groove bottoms per rule 3, and a `dado`/`groove` joint recorded with no glue claimed.
- Tell the person the movement you allowed for (inches, species, MC range) whenever a solid
  top or panel is wider than about 8".
