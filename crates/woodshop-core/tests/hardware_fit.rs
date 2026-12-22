//! Hardware that changes the woodwork: hinge cups need door thickness, slides need side clearance.

use serde_json::{Value, json};
use woodshop_core::lint::lint;
use woodshop_core::spec::{self, Spec};

fn build(parts: Value, movables: Value, thickness: f64) -> Spec {
    let raw = json!({
        "specVersion": spec::migrate::CURRENT_SPEC_VERSION, "name": "Cabinet", "units": "in",
        "materials": [{ "id": "ply", "name": "Plywood", "type": "sheet", "thickness": thickness }],
        "parts": parts,
        "movables": movables,
    });
    spec::from_value(spec::migrate_to_latest(raw).unwrap()).unwrap()
}

fn part(id: &str, l: f64, w: f64, pos: [f64; 3], rot: [f64; 3]) -> Value {
    json!({ "id": id, "name": id, "materialId": "ply", "size": { "l": l, "w": w },
        "transform": { "pos": pos, "rot": rot } })
}

fn messages(spec: &Spec, code: &str) -> Vec<String> {
    lint(spec)
        .into_iter()
        .filter(|i| i.code == code)
        .map(|i| i.message)
        .collect()
}

/// A cabinet 24" wide outside (22.5" opening between 3/4" sides) with a drawer whose box is
/// `box_width` wide, centred at `box_x`. The box is two sides, a back and a bottom.
fn drawer_cabinet(box_width: f64, box_x: f64, slide: Option<&str>) -> Spec {
    let t = 0.75;
    let half = box_width / 2.0;
    let mut drawer = json!({ "id": "dr", "kind": "drawer", "name": "Top drawer",
        "partIds": ["front", "box_l", "box_r", "box_back", "box_bottom"], "frontPartId": "front", "style": "overlay" });
    if let Some(s) = slide {
        drawer["slide"] = json!(s);
    }
    build(
        json!([
            // Cabinet sides: faces square to X, 16" deep, 24" tall.
            part("side_l", 16.0, 24.0, [-11.625, 12.0, 0.0], [0.0, 90.0, 0.0]),
            part("side_r", 16.0, 24.0, [11.625, 12.0, 0.0], [0.0, 90.0, 0.0]),
            // Drawer front faces +Z.
            part("front", 23.0, 6.0, [0.0, 4.0, 8.375], [0.0, 0.0, 0.0]),
            part("box_l", 14.0, 5.0, [box_x - half + t / 2.0, 4.0, 1.0], [0.0, 90.0, 0.0]),
            part("box_r", 14.0, 5.0, [box_x + half - t / 2.0, 4.0, 1.0], [0.0, 90.0, 0.0]),
            part(
                "box_back",
                box_width - 2.0 * t,
                5.0,
                [box_x, 4.0, -5.625],
                [0.0, 0.0, 0.0]
            ),
            part(
                "box_bottom",
                box_width - 2.0 * t,
                14.0,
                [box_x, 1.875, 1.0],
                [90.0, 0.0, 0.0]
            ),
        ]),
        json!([drawer]),
        t,
    )
}

#[test]
fn a_box_that_leaves_half_an_inch_each_side_is_quiet() {
    assert_eq!(
        messages(&drawer_cabinet(21.5, 0.0, None), "movable.slide-clearance"),
        Vec::<String>::new()
    );
}

#[test]
fn a_box_too_wide_for_its_slides_says_what_width_to_make_it() {
    let found = messages(&drawer_cabinet(22.0, 0.0, None), "movable.slide-clearance");
    assert_eq!(found.len(), 1, "{found:?}");
    assert!(found[0].contains("22\" wide box in a 22.5\" opening"), "{}", found[0]);
    assert!(found[0].contains("make the box 21.5\" wide"), "{}", found[0]);
}

#[test]
fn a_box_too_narrow_is_flagged_too() {
    // Slides can't span a gap any more than they can squeeze into one.
    assert_eq!(
        messages(&drawer_cabinet(20.0, 0.0, None), "movable.slide-clearance").len(),
        1
    );
}

#[test]
fn the_right_width_off_centre_is_flagged() {
    let found = messages(&drawer_cabinet(21.5, 0.25, None), "movable.slide-clearance");
    assert_eq!(found.len(), 1, "{found:?}");
    assert!(found[0].contains("off-centre"), "{}", found[0]);
}

#[test]
fn undermount_slides_take_no_side_clearance() {
    assert!(
        messages(
            &drawer_cabinet(22.0, 0.0, Some("slide.undermount")),
            "movable.slide-clearance"
        )
        .is_empty()
    );
}

/// The drawer cabinet with a shelf under the drawer: its top `gap` below the box, whose lowest
/// parts, the sides, end 1 1/2" up.
fn drawer_over_shelf(gap: f64) -> Spec {
    let mut spec = drawer_cabinet(21.5, 0.0, None);
    let mut shelf = spec.parts[0].clone();
    shelf.id = "shelf".into();
    shelf.name = "shelf".into();
    shelf.size.l = 22.5;
    shelf.size.w = 16.0;
    shelf.transform.rot = Some([90.0, 0.0, 0.0]);
    shelf.transform.pos = [0.0, 1.5 - gap - 0.375, 0.0];
    spec.parts.push(shelf);
    spec
}

#[test]
fn a_drawer_resting_on_the_shelf_below_rubs() {
    let found = messages(&drawer_over_shelf(0.0), "movable.drawer-rub");
    assert_eq!(found.len(), 1, "{found:?}");
    assert!(
        found[0].contains("no room under its box, against \"shelf\""),
        "{}",
        found[0]
    );
    let found = messages(&drawer_over_shelf(0.0625), "movable.drawer-rub");
    assert!(found[0].contains("only 0.062\" under"), "{}", found[0]);
}

#[test]
fn a_drawer_with_room_under_it_is_quiet() {
    assert!(messages(&drawer_over_shelf(0.25), "movable.drawer-rub").is_empty());
}

/// Two shelves pocket-screwed at the same spots into either side of one 3/4" divider, the second
/// row `shift` along from the first.
fn shared_divider(shift: f64) -> Spec {
    let mut parts = json!([
        part("divider", 12.0, 24.0, [0.0, 12.0, 0.0], [0.0, 90.0, 0.0]),
        part("left", 20.0, 12.0, [-10.375, 12.0, 0.0], [90.0, 0.0, 0.0]),
        part("right", 20.0, 12.0, [10.375, 12.0, 0.0], [90.0, 0.0, 0.0]),
    ]);
    parts[1]["ops"] = json!([{ "type": "pocketHoles", "face": "front", "edge": "w1", "count": 2,
        "from": 2.0, "to": 8.0, "length": 1.25 }]);
    parts[2]["ops"] = json!([{ "type": "pocketHoles", "face": "front", "edge": "w0", "count": 2,
        "from": 2.0 + shift, "to": 8.0 + shift, "length": 1.25 }]);
    build(parts, json!([]), 0.75)
}

#[test]
fn screws_meeting_in_one_divider_are_flagged_once() {
    let found = messages(&shared_divider(0.0), "op.screws-collide");
    assert_eq!(found.len(), 1, "{found:?}");
    assert!(
        found[0].contains("2 of 2 screws on \"left\" run into those on \"right\""),
        "{}",
        found[0]
    );
    assert!(messages(&shared_divider(1.0), "op.screws-collide").is_empty());
}

#[test]
fn screws_down_the_seam_between_two_parts_hold_nothing() {
    // The side stops at the front's back corner: they touch along a line, with nothing to screw.
    let corner = |x: f64| {
        let mut parts = json!([
            part("front", 18.0, 10.0, [0.0, 5.0, 6.0], [0.0, 0.0, 0.0]),
            part("side", 11.25, 10.0, [x, 5.0, 0.0], [0.0, 90.0, 0.0]),
        ]);
        parts[0]["ops"] = json!([{ "type": "screws", "face": "front", "axis": "w", "offset": 0.0,
            "count": 2, "from": 1.0, "to": 9.0, "length": 2.0 }]);
        build(parts, json!([]), 0.75)
    };
    assert_eq!(messages(&corner(-9.375), "op.fastener-no-mate").len(), 1);
    assert!(messages(&corner(-9.0), "op.fastener-no-mate").is_empty());
}

#[test]
fn a_long_screw_into_the_height_of_a_board_does_not_come_out() {
    let base = |rot: [f64; 3], y: f64| {
        let mut parts = json!([
            part("top", 24.0, 6.0, [0.0, 12.375, 0.0], [90.0, 0.0, 0.0]),
            part("mate", 24.0, 6.0, [0.0, y, 0.0], rot),
        ]);
        parts[0]["ops"] = json!([{ "type": "screws", "face": "back", "axis": "l", "offset": 3.0,
            "count": 3, "from": 2.0, "to": 22.0, "length": 2.0 }]);
        build(parts, json!([]), 0.75)
    };
    // On edge there are 6" of wood under the top; lying flat, 3/4".
    assert!(messages(&base([0.0, 0.0, 0.0], 9.0), "op.screw-blowout").is_empty());
    let found = messages(&base([90.0, 0.0, 0.0], 11.625), "op.screw-blowout");
    assert_eq!(found.len(), 1, "{found:?}");
    assert!(found[0].contains("go right through \"mate\""), "{}", found[0]);
}

fn door(thickness: f64, hinge: &str) -> Spec {
    build(
        json!([part("door", 30.0, 18.0, [0.0, 15.0, 0.0], [0.0, 0.0, 90.0])]),
        json!([{ "id": "d", "kind": "door", "partIds": ["door"], "panelPartId": "door",
            "hingeEdge": "l0", "style": "overlay", "hinge": hinge }]),
        thickness,
    )
}

#[test]
fn a_half_inch_door_is_too_thin_for_a_euro_cup() {
    let found = messages(&door(0.5, "hinge.euro-full-overlay"), "movable.hinge-cup-deep");
    assert_eq!(found.len(), 1, "one finding per door, not per hinge: {found:?}");
    assert!(found[0].contains("0.5\" thick"), "{}", found[0]);
}

#[test]
fn a_three_quarter_door_takes_the_cup_and_a_butt_hinge_needs_none() {
    assert!(messages(&door(0.75, "hinge.euro-full-overlay"), "movable.hinge-cup-deep").is_empty());
    assert!(messages(&door(0.5, "hinge.butt-2-5in"), "movable.hinge-cup-deep").is_empty());
}

#[test]
fn a_blum_clip_hinge_wants_a_sixteen_millimetre_door() {
    // 1/2" (12.7 mm) is too thin for it, and is said once, as the thin door, not again as a deep cup.
    let thin = door(0.5, "hinge.blum-clip-100-fo");
    let found = messages(&thin, "movable.hinge-door-thin");
    assert_eq!(found.len(), 1, "{found:?}");
    assert!(found[0].contains("16 mm"), "{}", found[0]);
    assert!(messages(&thin, "movable.hinge-cup-deep").is_empty());
    // 5/8" is 15.9 mm, just under.
    assert_eq!(
        messages(&door(0.625, "hinge.blum-clip-100-fo"), "movable.hinge-door-thin").len(),
        1
    );
    assert!(messages(&door(0.75, "hinge.blum-clip-100-fo"), "movable.hinge-door-thin").is_empty());
    // The generic concealed hinge names no minimum.
    assert!(messages(&door(0.5, "hinge.euro-full-overlay"), "movable.hinge-door-thin").is_empty());
}

#[test]
fn a_blum_clip_hinge_needs_room_round_its_borings() {
    // The standard 30 x 18 door: cup 5 mm from the hinge edge, in Blum's 3-6 mm, and all clear.
    assert!(messages(&door(0.75, "hinge.blum-clip-100-fo"), "movable.hinge-bore-edge").is_empty());

    // A 1 1/4" (32 mm) wide door strip: the cup's rim, 40 mm in, runs off its far edge.
    let narrow = build(
        json!([part("door", 30.0, 1.25, [0.0, 15.0, 0.0], [0.0, 0.0, 90.0])]),
        json!([{ "id": "d", "kind": "door", "partIds": ["door"], "panelPartId": "door",
            "hingeEdge": "l0", "style": "overlay", "hinge": "hinge.blum-clip-100-fo" }]),
        0.75,
    );
    let found = messages(&narrow, "movable.hinge-bore-edge");
    assert_eq!(found.len(), 1, "one finding per door: {found:?}");
    assert!(
        found[0].contains("hinge cup") && found[0].contains("l1 edge"),
        "{}",
        found[0]
    );

    // A 2" tall door: one hinge in the middle, and its screw holes 22.5 mm either side of the cup
    // leave under 3 mm to each end.
    let short = build(
        json!([part("door", 2.0, 18.0, [0.0, 1.0, 0.0], [0.0, 0.0, 90.0])]),
        json!([{ "id": "d", "kind": "door", "partIds": ["door"], "panelPartId": "door",
            "hingeEdge": "l0", "style": "overlay", "hinge": "hinge.blum-clip-100-fo" }]),
        0.75,
    );
    let found = messages(&short, "movable.hinge-bore-edge");
    assert_eq!(found.len(), 1, "{found:?}");
    assert!(found[0].contains("screw hole"), "{}", found[0]);
}

/// A 30" tall left side, 16" deep, inner face at x = -8.25, front edge at z = 8, and a door
/// hinged on its left edge `overlay` past that inner face (negative: inside the opening).
fn side_and_door(overlay: f64, hinge: &str) -> Spec {
    let edge = -8.25 - overlay;
    let width = 2.0 * -edge;
    // Overlay doors stand 2 mm proud of the front edge; inset ones sit in the opening.
    let back = if overlay > 0.0 { 8.0 + 2.0 / 25.4 } else { 7.25 };
    build(
        json!([
            part("side", 16.0, 30.0, [-8.625, 15.0, 0.0], [0.0, 90.0, 0.0]),
            part("door", width, 30.0, [0.0, 15.0, back + 0.375], [0.0, 0.0, 0.0]),
        ]),
        json!([{ "id": "d", "kind": "door", "partIds": ["door"], "panelPartId": "door",
            "hingeEdge": "w0", "style": if overlay > 0.0 { "overlay" } else { "inset" }, "hinge": hinge }]),
        0.75,
    )
}

#[test]
fn a_blum_clip_hinge_wants_a_sixteen_millimetre_overlay() {
    let mm = |v: f64| v / 25.4;
    // 16 mm, and anywhere in its 2 mm of adjustment, is fine.
    for overlay in [16.0, 14.5, 17.5] {
        let found = messages(
            &side_and_door(mm(overlay), "hinge.blum-clip-100-fo"),
            "movable.hinge-overlay",
        );
        assert!(found.is_empty(), "{overlay} mm: {found:?}");
    }
    // 1/2" (12.7 mm) is too little.
    let found = messages(&side_and_door(0.5, "hinge.blum-clip-100-fo"), "movable.hinge-overlay");
    assert_eq!(found.len(), 1, "{found:?}");
    assert!(
        found[0].contains("covers 0.5\" of it") && found[0].contains("16 mm"),
        "{}",
        found[0]
    );
    // An inset door can't take a full-overlay hinge.
    let found = messages(
        &side_and_door(-0.0625, "hinge.blum-clip-100-fo"),
        "movable.hinge-overlay",
    );
    assert_eq!(found.len(), 1, "{found:?}");
    assert!(found[0].contains("sits inside the opening"), "{}", found[0]);
}

#[test]
fn a_blum_inset_hinge_wants_a_door_just_inside_the_opening() {
    let found = |overlay: f64| {
        messages(
            &side_and_door(overlay, "hinge.blum-clip-100-inset"),
            "movable.hinge-overlay",
        )
    };
    // 1.5 mm from the side, and the 1/16" and 1/8" gaps in its 2 mm of adjustment, are fine.
    for gap in [1.5 / 25.4, 0.0625, 0.125] {
        assert!(found(-gap).is_empty(), "{gap}: {:?}", found(-gap));
    }
    let wide = found(-0.25);
    assert_eq!(wide.len(), 1, "{wide:?}");
    assert!(
        wide[0].contains("leaves a 0.25\" gap") && wide[0].contains("1.5 mm"),
        "{}",
        wide[0]
    );
    let over = found(0.5);
    assert_eq!(over.len(), 1, "{over:?}");
    assert!(over[0].contains("made for a door inside the opening"), "{}", over[0]);
}

#[test]
fn a_generic_concealed_hinge_must_suit_the_door_too() {
    let found = |overlay, hinge| messages(&side_and_door(overlay, hinge), "movable.hinge-overlay");
    // Each on the door it is made for, and within an eighth of it.
    assert!(found(0.5, "hinge.euro-full-overlay").is_empty());
    assert!(found(0.625, "hinge.euro-full-overlay").is_empty());
    assert!(found(0.25, "hinge.euro-half-overlay").is_empty());
    assert!(found(-0.0625, "hinge.euro-inset").is_empty());
    // A full-overlay hinge on an inset door, and an inset one on an overlay door.
    assert!(found(-0.0625, "hinge.euro-full-overlay")[0].contains("sits inside the opening"));
    assert!(found(0.5, "hinge.euro-inset")[0].contains("made for a door inside the opening"));
}

#[test]
fn slides_are_as_long_as_the_box_not_the_box_and_its_front() {
    use woodshop_core::cutlist::{HardwareKind, compute_hardware_in};
    use woodshop_core::units::Units;
    // Sides 15.5" deep behind a 3/4" front: 16 1/4" overall, but only a 14" slide fits the box.
    let mut spec = drawer_cabinet(21.5, 0.0, None);
    for part in &mut spec.parts {
        if part.id == "box_l" || part.id == "box_r" {
            part.size.l = 15.5;
            part.transform.pos[2] = 0.25;
        }
    }
    let rows = compute_hardware_in(&spec, Units::Fraction);
    let slides = rows.iter().find(|r| r.kind == HardwareKind::DrawerSlide).unwrap();
    assert!(slides.description.starts_with("14"), "{}", slides.description);
}

#[test]
fn a_door_too_short_for_two_hinges_buys_the_one_it_is_bored_for() {
    use woodshop_core::cutlist::{HardwareKind, compute_hardware_in};
    use woodshop_core::movables::derived_borings;
    use woodshop_core::units::Units;
    let spec = build(
        json!([part("door", 5.0, 18.0, [0.0, 2.5, 0.0], [0.0, 0.0, 90.0])]),
        json!([{ "id": "d", "kind": "door", "partIds": ["door"], "panelPartId": "door",
            "hingeEdge": "l0", "style": "overlay" }]),
        0.75,
    );
    let rows = compute_hardware_in(&spec, Units::Fraction);
    let hinges = rows.iter().find(|r| r.kind == HardwareKind::Hinge).unwrap();
    assert_eq!((hinges.qty, derived_borings(&spec).len()), (1, 1));
}

#[test]
fn undermount_slides_need_a_recess_under_the_bottom() {
    // The bottom sits flush with the lower edge of the sides: nowhere for the slides.
    let flush = drawer_cabinet(22.0, 0.0, Some("slide.undermount"));
    let found = messages(&flush, "movable.undermount-recess");
    assert_eq!(found.len(), 1, "{found:?}");
    assert!(found[0].contains("has 0\" under its bottom"), "{}", found[0]);
    assert!(found[0].contains("raise the bottom 0.5\""), "{}", found[0]);

    // Raised half an inch, it clears.
    let mut raised = flush;
    let bottom = raised.parts.iter_mut().find(|p| p.id == "box_bottom").unwrap();
    bottom.transform.pos[1] += 0.5;
    assert!(messages(&raised, "movable.undermount-recess").is_empty());

    // Side-mount slides don't care where the bottom is.
    assert!(messages(&drawer_cabinet(21.5, 0.0, None), "movable.undermount-recess").is_empty());
}

/// A 30 × 16 lid lying flat on top of a 16" tall end, hinged along its back edge, with or
/// without a lid stay on the end.
fn chest(stay: Option<&str>) -> Spec {
    let mut spec = build(
        json!([
            part("end", 16.0, 16.0, [-14.625, 8.0, 0.0], [0.0, 90.0, 0.0]),
            part("lid", 30.0, 16.0, [0.0, 16.375, 0.0], [-90.0, 0.0, 0.0]),
        ]),
        json!([{ "id": "mv_lid", "kind": "door", "name": "Lid", "partIds": ["lid"],
            "panelPartId": "lid", "hingeEdge": "l1", "style": "overlay", "hinge": "hinge.butt-3in", "pull": "none" }]),
        0.75,
    );
    if let Some(item) = stay {
        let raw = json!([{ "id": "hw", "item": item, "partId": "end", "side": "front", "x": 8.0, "y": 12.0 }]);
        spec.hardware = Some(serde_json::from_value(raw).unwrap());
    }
    spec
}

#[test]
fn a_lid_without_a_stay_is_flagged() {
    let found = messages(&chest(None), "movable.lid-stay");
    assert_eq!(found.len(), 1, "{found:?}");
    assert!(found[0].starts_with("\"Lid\" opens upward"), "{}", found[0]);
}

#[test]
fn a_lid_stay_beside_the_lid_quiets_it() {
    assert!(messages(&chest(Some("lid.stay-soft-close")), "movable.lid-stay").is_empty());
    // A pull is not a stay.
    assert_eq!(messages(&chest(Some("pull.bar-3in")), "movable.lid-stay").len(), 1);
}

#[test]
fn a_side_hung_door_needs_no_stay() {
    assert!(messages(&door(0.75, "hinge.butt-2-5in"), "movable.lid-stay").is_empty());
}

#[test]
fn messages_follow_the_units_they_are_asked_in() {
    use woodshop_core::lint::lint_in;
    use woodshop_core::units::Units;
    let spec = drawer_cabinet(22.0, 0.0, None);
    let say = |units| {
        lint_in(&spec, units)
            .into_iter()
            .find(|i| i.code == "movable.slide-clearance")
            .map(|i| i.message)
            .unwrap()
    };
    let fraction = say(Units::Fraction);
    assert!(fraction.contains("22\" wide box in a 22 1/2\" opening"), "{fraction}");
    assert!(fraction.contains("make the box 21 1/2\" wide"), "{fraction}");
    let metric = say(Units::Metric);
    assert!(metric.contains("559 mm wide box in a 572 mm opening"), "{metric}");
    assert!(metric.contains("13 mm each side"), "{metric}");
    assert!(
        !metric.contains('"') || metric.matches('"').count() == 2,
        "only the drawer's name is quoted: {metric}"
    );
    // Without units, agents and tests keep decimal inches.
    assert_eq!(say(Units::Decimal), messages(&spec, "movable.slide-clearance")[0]);
}
