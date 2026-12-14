# Skills for AI agents

Instructions an AI agent can load to do a Woodshop job on its own. Each folder holds a `SKILL.md`
(the format Claude Code and other agents read as a skill) and any scripts it uses.

| Skill | What the agent does |
|---|---|
| [woodshop-design](woodshop-design/SKILL.md) | Designs furniture through Woodshop's MCP server, until the design checks as buildable. |
| [woodshop-prop-model](woodshop-prop-model/SKILL.md) | Makes a GLB or STL of a real object (a tote, a tool box) to import and show with a piece. |

Woodworking knowledge the design skill leans on. Each ends with how it maps onto Woodshop:

| Skill | What the agent knows |
|---|---|
| [woodworking-joinery](woodworking-joinery/SKILL.md) | Which joint to use where, and how to size dados, rabbets, tenons, dowels and pocket screws. |
| [woodworking-wood-movement](woodworking-wood-movement/SKILL.md) | How much solid wood moves across the grain, and how to attach tops, panels and cleats so they don't crack. |
| [woodworking-furniture-dimensions](woodworking-furniture-dimensions/SKILL.md) | Standard heights, depths and clearances for tables, seating, beds, casework, kitchen cabinets and shop furniture. |
| [woodworking-shelf-sag](woodworking-shelf-sag/SKILL.md) | Shelf deflection: loads, the beam formula, spans by material, and fixes. |
| [woodworking-lumber-and-sheet-goods](woodworking-lumber-and-sheet-goods/SKILL.md) | Stock choice, nominal vs actual sizes, board feet, waste, species and grain. |
| [woodworking-fasteners-and-glue](woodworking-fasteners-and-glue/SKILL.md) | Screw gauge, length, pilot and clearance holes, pocket screws, bolts and glue choice. |

To use one with Claude Code, copy or link its folder into `.claude/skills/` in your project, or
into `~/.claude/skills/` for every project:

```bash
ln -s "$PWD/skills/woodshop-design" ~/.claude/skills/woodshop-design
```

Other agents can be pointed at the `SKILL.md` file directly.
