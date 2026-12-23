# Changelog

All notable changes to Woodshop are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Changed

- A new look, after a shop drawing: white panels and ink, chalk-line blue for links and
  selection, tape-measure yellow for the main button and the sizes on the model, and headings in
  sentence case. The app is set in Source Sans 3, bundled with it (SIL Open Font License).
- The cut list has one Export button, and its totals take less room.
- Checkboxes are drawn by the app, square with a clear tick, on screen and on paper.
- The cut list draws fractions of an inch as fractions, and sets each part's size larger.
- The CLIP 100° full-overlay hinge (`hinge.blum-clip-100-fo`) moves on a real four-bar linkage with
  two cranked links, like the inset one, instead of a drawn motion with a link that stretched. The
  door's hinge edge no longer swings out past the cabinet's side, where a door beside it would be.

### Fixed

- In the dark theme, checkboxes and scrollbars are dark instead of white.
- A part's name on a sheet layout fits its piece: it shrinks, or turns to run up a tall narrow
  one, instead of running off both ends.
- In the light theme, sheet layouts are drawn light instead of dark.

## [0.1.6] — 2026-12-21

### Added

- Two linter checks: a drawer with no room above or below its box (`movable.drawer-rub`), and
  screws that run into each other inside the wood (`op.screws-collide`).
- A CLIP 100° inset hinge (`hinge.blum-clip-100-inset`, Blum 71M2750), for a door that sits inside
  the opening: a cranked arm, a plate with slotted wings, and a flanged cup. Its door rides a real
  four-bar linkage, clear of the side and the arm all the way to 100°, and is bored for you. The
  linter says so when the gap beside the door doesn't suit it.
- A 3" locking stem caster (`caster.stem-locking-3in`), for legs too narrow for a plate.
- A CLIP 100° full-overlay hinge (`hinge.blum-clip-100-fo`), drawn like a common clip-on
  concealed hinge (a cross-shaped plate with four screws, a box arm with two adjusting screws and
  a square window, a U-channel link with a bar sliding in it, a flange beside the cup). The
  hinge's own model drives the door: in the Open view the door rides the hinge's cup as it turns
  100°, clear of the side and of the hinge's arm, and the link runs from the arm's nose into the
  cup without passing through the door. The motion is drawn, not engineered: Blum's published
  four-bar would swing the door through its own arm, so the door turns about one hidden point
  just inside its back edge. Its door is bored for you, with the
  35 mm cup 11 mm deep and 5 mm from the edge and two screw pilot holes on Blum's 45/9.5 pattern;
  the plan's drilling notes, the DXF and `explain_part` list them. The linter warns when the door
  is under 16 mm thick (`movable.hinge-door-thin`) and when a cup or screw hole is outside the
  hinge's boring distance or too near the door's edge (`movable.hinge-bore-edge`), and when the
  door doesn't cover 16 mm of the side, give or take the hinge's 2 mm of adjustment
  (`movable.hinge-overlay`).
- An open concealed hinge's link no longer cuts through the door's edge: it bends round it.

### Changed

- The editor fits a narrow window better: Undo and Redo stay on the toolbar, Parts and the view tools
  move into its overflow menu, and the side panel is narrower.
- The export menu is grouped, and the HTML export is called "3D plan". The cut list always
  says "Offcut" where it sometimes said "Waste".
- "Start from a template" is the main button on the projects page once you have projects.
- Drawer slides, casters, catches, lid stays, plates, braces, latches and hooks are modelled
  properly instead of as plain blocks:
  - Side-mount and undermount slides are three nested members, and the middle one pulls out half
    as far as the drawer. Bottom-mount slides run on two nylon rollers.
  - Casters have a rubber tyre, a hub on an axle, a tapered fork, a ball race on swivel ones and a
    brake pedal on locking ones.
  - Lid stays are a damped strut or two arms on a friction knuckle, and a lid chain is links.
  - Magnetic and roller catches, the rope cleat, the figure-8 fastener, the angled leg plate and
    the slotted shelf standard each have a shape of their own.
  - Cup pulls are a hollow hood; square knobs, corner braces, mending plates, barrel bolts, hasps,
    chest handles and hooks have rounded edges, screws and the depth the catalog gives.
  Rubber, nylon and rope keep their own colour whatever finish the metal has.
- The linter checks every concealed hinge against how far its door covers the side
  (`movable.hinge-overlay`), not only the Blum CLIP: a full-overlay hinge on an inset door, or
  an inset one on an overlay door, now warns.
- The room the 3D view and the build video reflect is three's RoomEnvironment, so metal
  hardware shows highlights instead of rendering flat grey. It is dimmed so the wood keeps its
  colour.
- Hinges look like the real ones up close. A butt or piano hinge has separate knuckles that
  alternate between its two leaves, each leaf rolled round its own; big door hinges have round
  corners, the pin has button tips, and the screws are countersunk flat heads in a staggered
  pattern. A T-hinge's knuckles alternate between strap and crossbar. A concealed (euro) hinge
  looks like the clip-on hinges sold for frameless cabinets: the cup's lip and a long flange with
  a screw hole at each end, a raised collar round the cup with the pin inside; and on the
  cabinet side a pressed arm, narrow at the neck and wider over the plate, with its depth-cam
  window and two adjusting screws, clipped onto a mounting plate screwed through two slots.
- Changing pocket screws in the Inspector no longer drops what the form doesn't show: the screw
  thread and length, and the run along the edge, are kept.
- Wood that looks like wood: the 3D view, the 3D plan, the template pictures and the build video
  draw the face grain from a photo of real wood, the growth rings on sawn ends of boards and the
  plies along plywood edges, a slightly different tone for each board, and a soft round on every
  edge that catches the light. The wood is lit by a warm workshop with filmic tone mapping. Only
  the look changes: sizes, the cut list and the drawings stay exact.
- The Cedar Bench Planter has room for plants: its seat used to cover both planter tops, and now
  it bridges the gap between them and lifts off, held in place by a 2x2 cleat under each end that
  drops inside the planter. The seat is a 2x6 (it sagged about 1/4" under two adults on 5/4
  decking), with a 1/4" gap between the boards and 2 1/2" pocket screws in the 2x2 frame.
- Plywood and other sheet goods offer a "Face veneer" (birch, oak, maple, walnut, cherry or pine)
  instead of a "Wood species", because on a sheet only the thin face is that wood. Birch is new
  (format 1.24): the birch plywood templates now look like birch instead of maple, and a design
  saved with "Birch Plywood" marked maple opens as birch. Changing the veneer renames the material
  sensibly ("Birch Plywood" becomes "Oak Plywood", not "Oak — Birch Plywood").
- Paint or stain a single part (format 1.25): the Inspector has a Finish section where a part can
  be painted or stained its own colour, or left bare on a painted piece, instead of taking its
  material's look. Select several parts to finish them all at once. The part keeps its material,
  so the cut list and sheet layouts don't change, and the shopping list names each paint with the
  area it covers. The assistant can do the same with `set_part_appearance`.
- Hinges and drawer slides move like the real ones when you open a door, lid or drawer. Each comes
  in two halves: the half on the door or drawer moves with it, and the half screwed to the cabinet
  stays put. A concealed hinge keeps its mounting plate and arm on the cabinet side, with a link to
  the cup that opens out as the door swings. Butt and piano hinges have a leaf on each side of the
  knuckle, with screw heads; a T-hinge's crossbar stays on the frame. A slide's cabinet member
  stays in the cabinet as the drawer pulls out. A door with no hinge chosen now shows the hinge
  the cut list names for it.

### Fixed

- Dialogs take the keyboard focus when they open, keep Tab inside, and give the focus back when they
  close; screen readers announce them by their heading. The design check panel closes on Escape or a
  click elsewhere, and small text links are easier to hit.
- Shortcuts are written with Ctrl, Shift and Alt on Windows and Linux.
- **Make a drawer** left no room under the box, so the drawer rubbed on the case. It now leaves 1/4"
  under the bottom and 1/2" over the sides, and its bottom screws bite 3/4" of the sides.
- The templates, after checking every one for fit. The four with drawers no longer rub. The bed
  frame takes a 60 × 80 mattress inside its rails, on twelve slats. The planter box's corners meet
  and are screwed. The workbench's aprons carry its top. The nightstand's drawer box and slides are
  fastened to something. Screws that met inside the wood, or ran through air, are moved in the bench
  planter, picket planter, media console, desk, desk with drawers, dado record stand, side table,
  sawhorse, picnic table, garage shelving and mobile workbench. Several descriptions gave the wrong
  size or named joints the design doesn't have.
- The linter no longer calls a screw too long because the board it is driven into is thin the other
  way (`op.screw-blowout`), and a screw running down the seam between two parts now counts as
  holding nothing.
- Side-mount drawer slides are drawn against the drawer box, filling the gap to the cabinet.
  They were placed from the front's width, so they cut into the cabinet side or were buried in it.
- The slide length on the hardware list comes from the drawer box alone. It counted the front's
  thickness too, and could list slides longer than the box.
- Butt, piano and T-hinges on an overlay door or lid are folded into the joint between door and
  cabinet, instead of one leaf sticking out into the air behind it.
- A door on butt, piano or T-hinges turns about the hinge's pin, so the two halves of the barrel
  stay together as it opens. Any door set back between the sides, or on such hinges and only just
  covering the side, stops at 90° rather than swinging into the cabinet.
- An overlay door that names no hinge is bored for the full-overlay concealed hinge the 3D view
  always drew on it, and the hardware list names that hinge. Existing designs with such a door
  gain its cup holes.
- A door too short for two hinges is drawn with one and lists one.
- The inset doors in the Base Cabinet, Bookcase with Doors, Media Console, Record Stand (dado) and
  Wall Cabinet hang on the new CLIP inset hinge. The Wall Cabinet's shelf sits 1/2" back from its
  doors, which swing a little into the cabinet as they open.
- The Entry Shelf's coat hooks were mounted sideways, being taller than their rail. They now hang
  upright on a rail cut from the same 1x8 as the shelf.
- The Kitchen Cart rolls on stem casters, since a caster plate is wider than its 1 1/2" legs and
  the screws would have missed them.
- The Mobile Workbench has a 2x4 block inside the foot of each leg, so its caster plates bear on
  wood all over instead of overhanging a 1 1/2" edge.
- The Record Stand (dado) template's door sits inside its opening, so it has inset hinges and a
  1/16" gap each side.
- Screws driven through a face showed as an empty black ring: the screw head's faces pointed
  into the wood and were hidden. The head now shows in its countersink.
- Pocket holes no longer float in the air beside a board too narrow to drill them, such as a
  1 1/2" leg. The design check now warns about such pockets ("Drill the pockets in the part it
  meets instead"), and adding pocket screws from a narrow part drills the part it meets. The
  Writing Desk now pocket-screws its front and back aprons into the legs, and the Record Stand
  (dado build) screws its tray rails up through the tray base.
- A shelf sitting in a dado, rabbet or groove is no longer listed under "Overlapping parts" for
  the panel it is let into. Only an overlap deeper than the cut, or one with no joint to explain
  it, is listed.
- The sag check judges plywood by the panel's stiffness whatever its face veneer, instead of as
  solid maple or walnut when a veneer was set.

## [0.1.5] — 2026-12-13

### Added

- Choose which face pocket holes are drilled from: the pocket-screw form has a "Drill from"
  choice, Back face or Front face, each saying which way it faces (up, down, forward...), so the
  holes can go on the side nobody sees.
- A "Showcase the finished piece" video preset: the piece, with its props, under its name and
  size; a slow turn all the way round, full frame with no captions; then, facing the front, its
  doors and drawers swing open, hold and shut (a piece with nothing to open pulls half apart and
  back instead); and the closing card. A longer film turns round more than once rather than hold
  the doors open.
- A web page per template: the website has a Plans page and a page for each template with its
  picture, size, what it takes, the front and side drawings, what to buy, the cut list, the tools
  and a 3D plan to turn around, worked out by the same core as the app, so the site and the app
  never disagree. A Download Woodshop button on every one.
- Choose a size: the bookshelf, the bookcase with doors and the workbench open with their width,
  depth and height to type, each within a range, and every part follows. Shelves stay evenly
  spaced, doors grow with their opening, cuts and hardware move with their end of a part, and the
  drawing and what to buy change as you type. A template says where it may stretch (format 1.23),
  so a design made from it can be resized again, and agents can do it with `resize_design` or by
  giving the sizes to `start_from_template`.
- What it takes: each template card says roughly how many hours it takes in the shop, the kinds
  of cut ("straight cuts, dados") and joint ("screwed joints, pocket holes") and how many tools,
  and the templates filter by time (an afternoon, a day, a weekend) and by no router. The same
  line heads the PDF plan, and agents get it in the cut list.
- Have it, need it: tick what you already have (a material, a box of screws, a tool) in a
  design's new Shopping list in the cut list or on the Shopping list page, and it comes off the
  list, with a count of what is left to get and Print list to print only that. The shopping page
  adds up only what the designs still need, the CSV follows, and a tool you have counts for every
  design.
- Tools for the build: each design lists the tools it needs, from its materials and its cuts
  (a track or table saw for the sheets, a router or dado stack for the dados, a drill and the
  bit sizes for the holes, a pocket-hole jig, clamps long enough for the piece), each needed or
  nice to have and what it is for. On the template cards, under Tools in the cut list, on the PDF
  plan, and for agents in the cut list.
- Tick off the cuts on the layouts: click a piece on a sheet or board layout once it is cut
  (again to undo), and each sheet and board says how many of its pieces are cut. The leftovers
  are labelled with their sizes. A Checklist view lists the same pieces to tick, sheet by sheet,
  and Print cut list prints the layouts and the checklist alone. Ticks stay on the same pieces
  when the layout changes, and are remembered on this device for each design.
- Build mode, step by step: each build step (Build in the 3D plan, Show on a step in the cut list)
  now lists what you need for it, the pieces with their sizes and the screws and hardware it
  uses, and where it matters a check to make before you move on (the diagonals before the back
  goes on, the legs one length, a drawer that runs smoothly). Tick a step off with Done, next step;
  the steps done are remembered on this device for each design, and Start over clears them. The
  PDF plan prints the same list and check under each step, and agents read them in the cut list's
  assembly order.
- Video presets: the video dialog (Video in the cut list) now asks what to show. Build it, step by
  step is the assembly video as before; Colour swatches holds the finished piece still and paints
  it a new colour about every second, the way a maker shows a client the colours it comes in.
  The colours are picked at random each time, mostly muted paint colours with now and then a
  black, a warm white or a greige; things to show keep their own colours. The ⋯ menu entry is now
  Export video (MP4).
- Folding shelf brackets, 10" to 20", in Hardware ▸ Brackets & plates: steel brackets that lock
  out level under a drop-down wing or shelf and fold flat, with a typical load rating for a pair.
- Things to show (format 1.22): what a piece holds but you don't build, such as the totes on a
  tote rack, so a client sees it in use. Add ▸ Things to show adds one from the catalog (to start
  with, the HDX 27 gal Tough Storage Tote, black with a yellow lid); Rest it on two parts hangs a
  tote by its rim on a pair of runners and says whether it fits between them; you can also type
  where it stands, turn it and recolour the base and lid. Click one in the view to edit it. They
  show in the 3D view, the 3D plan and the glTF and AR exports, and never in the cut list, the
  hardware list, the cost, the overall size or the drawings. The assembly video opens with them in
  place, builds the piece without them, and ends with them sliding in, one after another, so it
  closes on the piece in use. Agents use `add_prop`,
  `update_prop` and `delete_prop`.
- Drag things to show in the 3D view: a tote, a model or a shape of your own slides with the pointer
  onto the top of whatever part is under it, or the floor, on the grid (Alt for off it). Hold Shift
  to keep it at its height, such as a tote hung on its runners; Esc puts it back; each drop is one
  undo step. A click still opens it in Things to show.
- Make your own things to show (format 1.22): Things to show ▸ Make your own adds a box, an open
  bin, a can, a pail or a tote at a usual size (a 5-gallon bucket, a gallon of paint); then type
  its length, width and height (a can or pail: across at the bottom and the top), open or close
  its top, and colour it and its lid. A hand-sized tote hangs by its rim like the HDX one. Agents
  use `add_prop` with `shape`.
- Import a 3D model to show with a piece (format 1.22): Things to show ▸ Import a 3D model reads a
  GLB or STL file, such as a tool box or a bin from its maker's site. Check its real size (type
  its length if the file's scale is wrong) and stand it up, name it, and say where it is from and
  its licence. It is kept once in your library, carried in the `.woodshop` file, the 3D plan
  (offline, with its credit) and backups, and shown in the 3D view, the 3D exports and the video
  like a tote, never in the cut list. Rest it on two parts says if it would drop between them. A
  GLB must hold everything in one file (no textures beside it, no Draco compression); a model
  can be 12 MB, and a design should carry 25 MB at most. Agents can place more of a model the
  design already has (`add_prop` with `model`).
- Toggle latches, 3" and 4", in Hardware ▸ Latches & catches: a draw latch and its keeper, drawn
  closed across the joint. On a cart's front leg, one holds a folded wing tight so it can't swing
  out while the cart rolls.
- Cutouts (format 1.22): an opening or a recess in a part's face, away from its edges, such as
  a saw well in a cart top or a hand hole. Add a cut ▸ Cutout sets its size, centre, depth (empty
  cuts right through) and corner radius. It is cut in the 3D view, drawn on the shop template and
  the top view, exported to DXF (`CUT_INSIDE` for a through cut) and listed in the joinery with
  how to cut it. A part may stand in a through opening without the checks calling it a collision.
- Drop leaves and fold-down wings (format 1.22): Door, drawer or leaf ▸ Make a leaf turns a panel
  into a leaf hinged on one edge and held level by folding brackets. It is modelled raised; Open
  folds it down. The hardware list gets its hinges and a pair of brackets (the longest that stops
  short of the edge unless you pick one), a leaf may overhang the piece without a warning, and the
  checks say when its brackets are too short or are not folding brackets. A wing can also go
  without hinges (Hinge ▸ None), screwed to the bracket arms as on a miter-saw cart: the brackets
  sit at the ends of the edge, on the corner legs, and under the aprons of a box wing. When the leaf
  folds, the bracket legs stay on the post and the arms fold down with it. Agents make one with
  `add_movable` and `kind: "leaf"`.

### Changed

- Designs are saved in format 1.22 (for cutouts and leaves). This version opens every older
  design, but one saved now needs it or later to open.
- For agents: `delete_hardware` takes a `part_id` to remove everything on a part at once,
  `get_cut_list` takes `detail: "summary"` for the totals, what to cut and buy, and the
  hardware alone, and `add_parts` with `replace_parts` now removes the hardware, doors, drawers
  and groups of the parts it drops (those on a part whose id comes back stay). The conventions
  say what a pocket-hole row's `from`/`to` measure and which way each face and edge points after
  each rotation recipe, and the instructions point to `render_drawing` for the whole piece.

### Fixed

- A project card's ⋯ menu was cut off at the bottom of the card. Menus now open over the page,
  and above their button when there is no room below.
- In a short window the editor's ⋯ menu ran off the bottom with no way to reach its last items; a
  menu taller than the room now scrolls. A part's right-click menu near the bottom or right edge
  opens up and in instead of off the window.

## [0.1.4] — 2026-11-23

### Added

- Share to the gallery, in the editor's ⋯ menu: Woodshop saves a zip with the design and its 3D
  plan (without its saved versions or notes) and a picture of it, then opens a new post in the
  Gallery on GitHub Discussions with the size and materials filled in.
- See it in your room (trial): the 3D plan is saved with an AR model (`.usdz`) beside it, and on
  an iPhone or iPad, in Safari, View in your room places the piece in the room at full size with
  AR Quick Look. The AR model can also be exported on its own.
- Credit for a plan's maker (format 1.21): a design can name who drew the plan it comes from,
  with a link and the licence. The PDF plan prints "Plan by …" under its title, the template card
  shows it, and a gallery post carries it. `resources/DATA.md` says how to contribute a maker's
  plan as a template.

### Changed

- Designs are saved in format 1.21 (for the maker's credit). Woodshop 0.1.4 opens every older
  design, but a design saved in 0.1.4 needs 0.1.4 or later to open: update on every computer you
  share designs between.

## [0.1.3] — 2026-11-22

### Added

- Paint, stain and glass (format 1.20): a material's Look, in the cut list's Materials, can be
  bare wood, paint, stain, glass or metal, with its colour and the name on the can. Painted parts
  are drawn flat in the colour, stain tints the grain, and glass is see-through, in the editor,
  the 3D plan, the exports and the video. The cut list and the shopping list name each paint and
  stain with the surface it covers, and the clear finish counts only bare and stained wood. Agents
  can set it with `set_material_appearance`.
- The design checks warn about angles a saw does not reach: a bevel past 45° (most blades tilt
  no further) and an angled end more than 50° off square (most miter saws turn no further), with
  what to use instead. The picnic table's braces are a degree steeper so both their cuts are
  within a miter saw's reach.
- The PDF plan opens with drawings of the whole piece from the front, the side and the top, with
  its overall sizes and, from the front, the clear height of each opening between shelves. Parts
  are drawn as cut, so an angled leg shows its angle, and a part in front hides what is behind
  it. The same drawings are under Drawing at the top right of the 3D view, in your units, and
  agents can draw them with `render_drawing`.
- The PDF plan's assembly steps each have a picture of the piece once the step is done, with
  the parts it adds in orange, and the design's build notes now print near the top.
- Step through the build in 3D: Show beside a step in the cut list's Assembly order shows the
  piece as it stands after that step, its new parts outlined, with Previous and Next. The exported
  3D plan has the same under Build, with buttons sized for a tablet.
- Your own build steps (format 1.18): Edit steps in the cut list's Assembly order lets you
  rename and reorder steps, add notes, move parts between steps, and add or remove steps, with
  Reset to suggested. Your order is used in the PDF, the 3D plan, the build view and the video;
  each part's fastening is still worked out for you. The design checks warn about a part in no
  step or in two.
- Sizes on the model: Sizes beside the view buttons (and in the exported 3D plan) labels each
  part with the size it is cut to, each size once on the nearest part, and an angled end with
  the angle to set the saw to. Labels never cover one another as the view turns.
- Quick build: Quick build… on Your projects makes a shelf unit, a box, a table or an open 2x4
  frame from a few sizes, previewed from the front as you type, with every part placed and
  fastened so it passes the design checks. A size that cannot work is refused in words. Agents
  can do the same with `quick_build`.
- STL and OBJ export: the assembled design in millimetres, as a binary STL standing upright for
  a 3D printer's slicer, or as OBJ for modelling software.

- A taper can run straight first (format 1.19): Straight for in the taper form keeps a leg square
  where the apron meets it and tapers it below. The dining table's and side table's legs now
  taper on their inside faces below the apron.

- Dog ears (format 1.19): Curve or angle offers a dog ear, a straight 45° cut off one corner
  or both corners of an end, as on a fence picket. The cut list says "Dog-ear the right end,
  3/4" in", the joinery setups say "Miter saw at 45°", and the shop templates and DXF draw it.

- Outdoor stock and templates: Western red cedar joins the species (format 1.19), and the
  lumber sizes gain a dog-eared fence picket (5/8" × 5 1/2", 6') and 5/4x6 decking. Three new
  templates use them: a Cedar Picket Planter, a Cedar Bench Planter and a Cedar Birdhouse,
  whose gable is dog-eared to a 45° peak.
- Feedback from the editor: the ⋯ menu's Feedback section opens the GitHub form for a problem
  or an idea, with your version filled in, and can copy a picture of the design to paste into
  it. Nothing is sent unless you send it.
- What's new: after an update, the new version's notes show once, and Help has a What's new
  button for them any time.

### Changed

- Designs are saved in format 1.20 (for paint, stain and glass, tapers that start partway and
  dog ears). Woodshop 0.1.3 opens every older design, but a design saved in 0.1.3 needs 0.1.3 or
  later to open: update on every computer you share designs between.

### Fixed

- Snapping and the joints the editor finds now measure a curved, tapered or angled part as cut,
  like the design checks: a part no longer snaps to, or seems joined at, a corner that was cut
  away.

## [0.1.2] — 2026-11-20

### Added

- Assembly videos to post: Video in the cut list (or Export assembly video in the ⋯ menu) renders
  the piece being built step by step, in the order the plan gives, each step's parts flying into
  place under a caption saying what goes where, opening on its name and size and closing with the
  piece pulled apart and put back together. Tall for Reels, TikTok and Shorts, square, or wide;
  about 15 s, 30 s or a minute; light or dark. It renders in seconds and saves as an H.264 MP4.
- Set a material's real thickness in the cut list: 3/4" plywood that measures 23/32", or 18 mm
  Baltic birch at 0.71". Every dado, groove and rabbet a part of it sits in is resized to match, and a
  note says how many; one undo puts it all back. Parts stay centred where they were, so a small
  correction keeps the design buildable, and the design checks flag anything a large change
  leaves apart.
- AI agents can set a material's real thickness too (`set_material_thickness`). Its dados, grooves
  and rabbets follow, a change that would leave parts apart is refused, and parts you locked are
  left alone.
- Straight tapers and angled ends (spec 1.17): Curve or angle in the Add a cut menu cuts an edge
  straight from one corner to a point you choose, so a splayed leg can stand flat on the floor
  and meet the top flat, and a leg can taper. Type how far the corner moves in and the form shows
  the angle it makes. Agents add one as a `taper` curve.

### Changed

- Designs are saved in format 1.17 (for tapers and angled ends). Woodshop 0.1.2 opens every
  older design, but a design saved in 0.1.2 needs 0.1.2 or later to open: update on every
  computer you share designs between.
- The design checks, the overall size and the agent tools measure a curved, tapered or angled
  part by what is left once it is cut, not by its uncut board, so a corner cut away no longer
  counts as running into the part beside it.

- Fractions show 32nds and 64ths when a length is exactly one (23/32", 15/32", 1 7/64"), as sheet
  goods are sold; everything else still reads to the nearest 16th.

### Fixed

- Several templates had parts running into each other, which no saw can make: the bookshelf's
  and record stand's backs overlapped the case, aprons and rails ran through the legs of the
  workbench and mobile workbench, lower shelves ran through the coffee and side table legs, the
  tool tote's sides ran into its ends, a drawer box hit the workbench's back rail (and was screwed
  to it, so it could not open), and the nightstand's legs ran through its top and its aprons
  through its side and back panels. Each now fits together as built; the nightstand has panels in
  place of side and back aprons and a front rail above the drawer.
- The picnic table's legs were turned on edge and square-ended, so each foot stood on a corner.
  They now form a proper A with their wide faces outward, cut at 30° top and bottom to stand flat,
  and the braces are cut to sit square against the bench supports and flat under the top
  instead of running into them. The sawhorse's legs splay 15° the same way, where they stood
  straight up.
- The coffee table's and side table's tops sat only on the ends of their legs, with nothing to
  stop the legs racking. Each now has a 1x3 apron frame between the legs, pocket-screwed to the
  legs and up into the top.

## [0.1.1] — 2026-11-19

### Added

- The interactive 3D plan suits a tablet in the shop: Keep screen on stops it dimming and locking
  between cuts, controls and tick boxes are bigger on a touch screen, and a portrait tablet stacks
  the cut list under the model instead of squeezing both side by side. A part's joinery reads in
  shop words ("2 pocket screws from Drawer Box Left Side") instead of "pocketScrew · seats into".
- Parts you adjust by hand are kept as they are: the design assistant and MCP agents can no longer
  move, resize, re-cut, rename or delete a locked part (one you resized, re-materialled or cut),
  and are told to ask you instead. A lock beside the part's name in the Inspector and in the parts
  list shows which parts are locked, and unlocks one or locks any other.
- Price boards and dowels in the cut list, by the board foot as a hardwood dealer does or by the
  board as a home centre does ("$4.48 a 96" board"); until now only sheets had a price box there.
  The lengths a board or dowel is sold in ("96, 120") and a board's width are typed there too, as
  a sheet's size is: each board is bought at the shortest length its cuts fit.
- About what a design weighs: the cut list's overall size says "About 87 lb of wood", and the PDF
  summary shows it too, for hanging a wall cabinet, choosing casters or moving the piece. It is
  the wood alone, at a typical density for each material, read from its name (MDF, Baltic birch,
  cedar, oak…) or species; in kilograms when working in millimetres.
- How much finish to buy: the cut list and the PDF summary give the surface to finish (both faces
  and every edge of each part) and about how much a coat takes, at 100 sq ft a quart, as a brushed
  polyurethane or paint is labelled: "Finish: 83 sq ft, about 0.8 qt a coat". In m² and litres in
  metric. The shopping list ends with the finish for all the designs it covers, in the CSV too.
- The PDF plan lists each part's joinery and shaping: dados, grooves, rabbets, holes, miters,
  notches, curves and eased edges, with sizes and positions, in the same words as the editor's
  Inspector. Parts cut alike are listed together, and a run of like holes (shelf pins, say) is
  one line. A table of tool setups comes first: each dado stack width and depth, rabbet, drill
  bit, miter angle and router bit the design needs, with how many cuts are made at it and on
  which parts, so each is set once. The same list folds out under Joinery in the cut list (and
  in the 3D plan), and agents read it from the cut list.
- Trim sheet edges and board ends: under the cut list's Stock & kerf, choose 1/8" to 1/2" to
  take off every edge of a bought sheet, or 1/2" to 2" off each end of a bought board, before
  cutting the parts: for factory edges that are dinged or out of square, and board ends that are
  checked or sniped. Layouts mark what is trimmed, and each sheet's or board's cut steps start
  with the trim and measure from the trimmed edge. The PDF plan, labels and agents use the same
  settings.
- Tick off parts as you cut them: each row of the cut list has a box to tick, the layouts fade
  what is cut, and a line says how many pieces are done. Ticks are remembered per design on this
  computer (and in the 3D plan, in its browser), and Clear starts again.
- Cut order for sheet goods: tick Show the cut order under the cut list's sheets to number the
  saw cuts on each layout, edge to edge, in the order to make them: rip each sheet into strips,
  then crosscut the strips. The PDF plan always shows them. Each cut is listed with its fence
  setting: the width of the piece it takes off. Boards get the same, crosscut to rough length
  first and then ripped, with each cut's stop or fence setting.
- Boards are bought at the shortest length on sale that their cuts fit. A material sold at 96"
  and 120" no longer buys every board at 120": the picnic table's 2x6s are now four 120" and five
  96" boards, and its 2x4s three 96" boards (waste down from 29% and 31% to 20% and 14%).
- Board layouts: the cut list draws each board with the parts cut from it, as it does sheets.
  Where the material gives a board width, narrow parts are ripped side by side when that buys
  fewer boards (the kitchen cart's four legs now come from one board).
- The PDF plan draws the boards too, with ripped parts side by side. Lumber is counted in boards
  everywhere (dowels stay sticks).
- Stock on hand: list the part sheets and short boards you already have, and the cut list cuts
  from them before it has you buy anything. Used pieces show in the layouts, PDF and labels.
  Leftovers worth keeping are outlined on the layouts, and Keep the leftovers adds them to the
  list once a design is cut.
- Shopping list: one list to buy for several designs, from the projects page. Shared material is
  bought once and packed together, hardware is added up, and it saves as CSV.
- Part labels: print a sticky label for every piece (name, size, material, which sheet or board),
  in cutting order, on Avery 5160 (Letter) or L7160 (A4) sheets, starting at any label of a
  partly used sheet. In the editor's ⋯ menu.
- Hardware prices: price pulls, hinges, slides, screws and edge banding once, in one list for
  every design. The estimated cost includes them, and the PDF plan and CSV show each line's cost.
- A design assistant in the editor's Assistant tab: ask for changes in plain words and it makes
  them with the same checked tools as an MCP agent. Bring your own API key for Claude or an
  OpenAI-compatible server (Settings ▸ AI agents); the key is kept in the system keychain.
  A reply that changed the design can be undone in one click.
- Settings ▸ About: the version, the licence, links to the source and privacy note, and the
  licenses of the open-source software inside the app.
- Report a problem opens the bug form with your version and system filled in.
- Working in millimetres, hardware is named the way a metric shop sells it: 64 mm butt hinges,
  75 mm casters, 4 × 40 mm wood screws, 300 mm drawer slides.
- Export parts for a CNC router as DXF (outlines, holes and dados on layers named by depth), and
  the assembled model as glTF for other 3D software.
- A first run starts with a welcome: open a sample nightstand and take a five-step tour of the
  editor (look around, select, move, the cut list, export). Run it again from Help.
- Fourteen new templates (25 in all): step stool, entry shelf with hooks, shoe rack, raised
  garden bed, sawhorse, entry bench, dining table, kitchen cart, tool tote, toy chest, wall
  cabinet, base cabinet, three-drawer dresser and media console.
- Drag hardware along its face in the 3D view. It snaps to the face's centre lines and lines up
  with matching hardware on the next drawer front or door; Alt drags freely, Esc puts it back.
- Concealed (Euro) hinges bore their 35 mm cups in the door: shown in 3D, on the shop template
  and in the plan's Drilling section.
- Warnings for a door too thin for its hinge cups and for a drawer box that doesn't leave its
  side-mount slides their clearance.

### Changed

- Sheet layouts pack tighter: when another way of fitting the pieces saves a sheet, the cut list
  uses it. Across the templates that is 39 sheets instead of 44 (the nightstand, wall cabinet,
  bookcase with doors, record stand and desk with drawers each need one fewer).
- Larger, higher-contrast text throughout; Settings is split into sections; icons replace text
  symbols; on macOS the window's own header sits beside the traffic lights, with no separate
  title bar.
- The inspector describes each cut in plain words with an icon, adds cuts from one menu, names
  rotations by what they do (tip, turn, roll), and lets you fold away the sections you don't use.
- The cut list shows what to cut first and the hardware after it, with screws and dowels folded
  into one "Fasteners" line. A sheet much bigger than the job reads as offcut, with the advice
  beside it, and the cost tile says how to add prices. Internal terms ("op", "spec") are gone from
  the screen.
- The editor has a parts list on the left: select, hide or rename any part, including one hidden
  inside the design. Edit and View are a two-way switch, the main tools have icons and labels, and
  new single keys (E, O, M, F, V, P) and a "?" list every shortcut.
- The template gallery shows a picture of every design, a short description of what it is, and
  its size and the sheets or board feet it needs.
- The projects page uses the whole window, five cards across; each card opens its project, with
  Rename, Duplicate, Save and Move to trash in a ⋯ menu. Search and sort appear once there are
  more than a dozen projects, and a new project shows a drawing until it has a picture.
- Moving between screens no longer flashes a blank window: the current screen stays up until the
  next one is ready, and a project opens already drawn.
- The 3D view looks like a shop photo rather than a diagram: soft room light and floor shadows,
  warmer wood with darker end grain, steel-looking hardware, a blue selection tint that shows on
  any wood, and the design framed to fill the view. Fit, Front, Side, Top and 3D buttons sit over
  the view.
- Concealed (Euro) hinges are drawn with their arm and mounting plate inside the cabinet; before,
  the plate stuck out through the cabinet side.
- Woodshop is now free and open-source software under GPL-3.0-or-later.

### Fixed

- Leaving a project (for Settings, or the project list) and opening it again showed the design as
  it was when first opened, not the latest edits. The edits were saved; the editor now reloads
  them, after waiting for the last save to finish.

### Security

- The bundled SQLite is updated to 3.54 (CVE-2026-119375), and `.woodshop` archives are read
  with zip 9.

## [0.1.0] — first build, not published

The first release build, for macOS (universal), Windows and Linux.

- Design furniture in 3D from parts, joints, doors, drawers and catalog hardware (hinges, slides,
  pulls, casters), or start from a template.
- A buildability linter, a cut list with sheet layouts and stock advice, and a hardware list.
- Exports: PDF plan, interactive 3D plan (HTML), cut list (CSV), shop templates (SVG), spec
  (JSON) and `.woodshop` project files.
- Inches (fractions or decimals) or millimetres, everywhere.
- Version history, notes, trash, and daily backups of the library with per-project restore.
- A local MCP server (`woodshop --mcp`) so AI agents can read and edit designs.
- Signed in-app updates from GitHub Releases.

[Unreleased]: https://github.com/willard/woodshop-desktop/compare/v0.1.6...HEAD
[0.1.6]: https://github.com/willard/woodshop-desktop/compare/v0.1.5...v0.1.6
[0.1.5]: https://github.com/willard/woodshop-desktop/compare/v0.1.4...v0.1.5
[0.1.4]: https://github.com/willard/woodshop-desktop/compare/v0.1.3...v0.1.4
[0.1.3]: https://github.com/willard/woodshop-desktop/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/willard/woodshop-desktop/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/willard/woodshop-desktop/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/willard/woodshop-desktop/releases/tag/v0.1.0
