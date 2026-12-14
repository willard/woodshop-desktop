---
name: woodworking-shelf-sag
description: Work out whether a shelf, tabletop span or bench seat will sag under its load, and fix it — span, thickness, material, front edging, supports. Use when designing bookshelves, cabinets with long shelves, garage shelving, wall shelves, long benches or desks, or when asked how wide a shelf can be, why a shelf sags, or what thickness a span needs.
---

# Shelf sag

Shelves almost never break; they **sag**, and the sag grows over months (creep). Design for
stiffness, not strength.

## 1. The target

- Aim for an initial sag of **0.02" per foot of span or less** (the Sagulator's target, about
  L/600). The eye notices about 1/32" per foot (L/384). Expect sag to grow by about half again
  over time under a permanent load, more for MDF and particleboard.
- Loads to design for (per running foot of a 10–12" deep shelf):

| Contents | lb/ft |
|---|---|
| Hardcover books, full | 20–40 (35 is a safe library figure) |
| Paperbacks | 15–20 |
| Dishes, canned food | 30–50 |
| Records, binders, paint cans | 40–60 |
| Tools, totes, garage storage | 40–80+ (work it out) |
| Display, decor | 5–10 |

## 2. The formula

A shelf resting on two supports with an even load:

```
sag = 5 · w · L⁴ / (384 · E · I)     with I = b · t³ / 12
    = 0.1563 · w · L⁴ / (E · b · t³)
```

w = load in lb per inch of span (lb/ft ÷ 12), L = clear span in inches, b = shelf depth in
inches, t = thickness in inches, E = stiffness (modulus of elasticity) in psi.

What follows from it:
- **Span is to the 4th power.** 20% shorter span ≈ half the sag; double the span, 16× the sag.
  Shortening the span (a divider, a middle support) is the strongest fix.
- **Thickness is to the 3rd power.** 3/4" → 1" is 2.4× stiffer; doubling the thickness is 8×.
- **Depth is linear** — but a deeper shelf usually carries more load too.
- A shelf fixed into dados or screwed to a back sags less than one on pins (closer to fixed
  ends, up to about 5× stiffer in theory, much less in practice). Assume simply supported.

E values (psi): eastern white pine 1.24M; southern yellow pine 1.79M; Douglas-fir about 1.9M;
red oak 1.82M; hard maple 1.83M; soft (red) maple 1.64M; walnut 1.68M; yellow-poplar 1.58M; yellow
birch 2.01M. Hardwood plywood is roughly 1.0–1.3M along its face grain; MDF about 0.4–0.5M;
particleboard about 0.3–0.4M (approximate; manufacturers vary).

## 3. Rules of thumb (35 lb/ft of books, 11-1/4" deep, 0.02"/ft)

Worked from the formula above; ends resting on pins or cleats:

| Shelf | Clear span at 0.02"/ft | At 1/32"/ft (just visible) |
|---|---|---|
| 3/4" particleboard or melamine | 18" | 21" |
| 3/4" MDF | 20" | 23" |
| 3/4" hardwood plywood (23/32") | 26" | 30" |
| 3/4" solid pine | 28" | 32" |
| 3/4" solid oak or maple | 32" | 36" |
| 3/4" plywood + 3/4 × 1-1/2" oak strip on edge at the front | 33" | 38" |
| 1" solid hardwood, or 1-1/8" plywood | 41" | 48" |
| 1-1/2" fir (a 2x shelf, a bench seat) | 64" | 74" |

Lighter loads go further: span scales with (1 / load)^(1/3), so half the load gives about
26% more span. For anything near the limit, compute it with the person's actual load, or use
the Sagulator (woodbin.com).

## 4. Fixes, best first

1. **Shorten the span**: a centre divider or upright, a middle bracket, a cleat on the back
   wall. Woodshop's own conventions flag bookcases over about 30" wide.
2. **Stiffen the front edge**: glue a solid strip on edge (a 3/4" × 1-1/2" "nosing" stands
   below the shelf like a little beam). This is far stiffer than the same wood laid flat.
3. **Fix the back edge**: screw the shelf to the case back or a back cleat every 8–12".
4. **Thicker or stiffer stock**: plywood over MDF/particleboard, 1" over 3/4", solid hardwood
   over softwood.
5. **Turn the grain to the span**: plywood face grain and solid wood grain run along the span,
   never across it (in Woodshop: `grainAxis` along the part's length when it spans in X).

## 5. In Woodshop

- Woodshop does not compute sag. For every shelf, top or seat that carries a real load, work
  the span from the parts' world boxes (`explain_part`: the clear distance between the
  supports' inner faces) and check it against section 3, or compute it.
- A front edge stiffener is its own lumber part on edge (rot `[0, 0, 0]`), butted to the shelf's
  front edge and fastened with `screws` or a `dowel` joint; it must touch the shelf.
- A divider is a vertical part dadoed into the top and bottom (rot `[0, 90, 0]`).
- Report the span, the load you assumed, and the expected sag in your summary when a span is
  over about 30".
