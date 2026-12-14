//! Resize a design by its stretch planes (`meta.resize`, 1.23): three sizes in, the whole plan
//! follows. A template names, for its width (world x), depth (z) and height (y), the planes where
//! it may stretch and the overall size it may take. A change in size is shared equally between
//! an axis's planes; at each plane, a part crossing it grows and a part past it moves.
//!
//! A growing part's ops and hardware past the plane move with their end of the part, so a dado
//! for a shelf above the plane follows the shelf. Only a part square to the axis can grow, and
//! only along its length or width: one at an angle, one the plane cuts through its thickness, or
//! a board that would get wider than it is sold, is refused in words, naming the part.
//!
//! The piece stays centred where it was across its width and depth, and on the floor. The planes
//! move into the middle of what grew, so the result can be resized again. Sizes are inches.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};

use crate::geometry::{corners, local_axes_world, overall_size};
use crate::spec::{Axis, Curve, Ease, Edge, Id, MaterialType, Op, Part, Resize, Side, Spec, Stretch};
use crate::units::{Units, format_length};

/// The overall sizes asked for; `None` leaves that size as it is.
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ResizeTo {
    #[serde(default)]
    pub width: Option<f64>,
    #[serde(default)]
    pub depth: Option<f64>,
    #[serde(default)]
    pub height: Option<f64>,
}

const EPS: f64 = 1e-6;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Dim {
    Width,
    Depth,
    Height,
}

impl Dim {
    /// The world axis: x, y (up) or z.
    fn axis(self) -> usize {
        match self {
            Dim::Width => 0,
            Dim::Height => 1,
            Dim::Depth => 2,
        }
    }

    fn word(self) -> &'static str {
        match self {
            Dim::Width => "width",
            Dim::Depth => "depth",
            Dim::Height => "height",
        }
    }

    fn of(self, resize: &Resize) -> Option<&Stretch> {
        match self {
            Dim::Width => resize.width.as_ref(),
            Dim::Depth => resize.depth.as_ref(),
            Dim::Height => resize.height.as_ref(),
        }
    }

    fn of_mut(self, resize: &mut Resize) -> Option<&mut Stretch> {
        match self {
            Dim::Width => resize.width.as_mut(),
            Dim::Depth => resize.depth.as_mut(),
            Dim::Height => resize.height.as_mut(),
        }
    }
}

/// The design at the sizes asked for, or what stops it, in words.
pub fn resize(spec: &Spec, to: &ResizeTo, units: Units) -> Result<Spec, String> {
    let Some(planes) = spec.meta.as_ref().and_then(|m| m.resize.clone()) else {
        return Err(format!("{} has no stretch planes, so its size is fixed.", spec.name));
    };
    let Some(base) = overall_size(spec) else {
        return Err("There are no parts to resize.".into());
    };
    let len = |inches: f64| format_length(inches, units);
    let mut out = spec.clone();
    let mut moved = planes.clone();
    for (dim, target, now) in [
        (Dim::Width, to.width, base.width),
        (Dim::Depth, to.depth, base.depth),
        (Dim::Height, to.height, base.height),
    ] {
        let Some(target) = target else { continue };
        let Some(stretch) = dim.of(&planes) else {
            if (target - now).abs() > 1e-3 {
                return Err(format!("The {} of {} is fixed at {}.", dim.word(), spec.name, len(now)));
            }
            continue;
        };
        if !target.is_finite() || target < stretch.min - 1e-3 || target > stretch.max + 1e-3 {
            return Err(format!(
                "The {} of {} can be {} to {}.",
                dim.word(),
                spec.name,
                len(stretch.min),
                len(stretch.max)
            ));
        }
        if stretch.at.is_empty() {
            return Err(format!(
                "{} names no plane to stretch its {} at.",
                spec.name,
                dim.word()
            ));
        }
        let delta = target - now;
        if delta.abs() < EPS {
            continue;
        }
        stretch_axis(&mut out, dim, &stretch.at, delta)?;
        if let Some(s) = dim.of_mut(&mut moved) {
            s.at = moved_planes(&stretch.at, delta, dim != Dim::Height);
        }
    }
    if let Some(meta) = out.meta.as_mut() {
        meta.resize = Some(moved);
    }
    Ok(out)
}

/// Each plane moves into the middle of the stretch it made: past the planes below it, half its
/// own share, then back by half the whole when the piece is kept centred.
fn moved_planes(at: &[f64], delta: f64, centred: bool) -> Vec<f64> {
    let each = delta / at.len() as f64;
    let recentre = if centred { delta / 2.0 } else { 0.0 };
    at.iter()
        .map(|&c| {
            let below = at.iter().filter(|&&o| o < c - EPS).count() as f64;
            c + (below + 0.5) * each - recentre
        })
        .collect()
}

/// The local axis (0 = length, 1 = width) a growing part stretches along, its direction in the
/// world, and the planes where it does, measured from the part's low end.
struct Growth {
    k: usize,
    local: Vec<f64>,
}

fn stretch_axis(spec: &mut Spec, dim: Dim, at: &[f64], delta: f64) -> Result<(), String> {
    let a = dim.axis();
    let each = delta / at.len() as f64;
    let mut refused = Vec::new();
    let mut grown: HashMap<Id, Growth> = HashMap::new();
    let materials: HashMap<Id, MaterialType> = spec.materials.iter().map(|m| (m.id.clone(), m.kind)).collect();
    let thickness: Vec<f64> = spec.parts.iter().map(|p| spec.thickness_of(p).unwrap_or(0.0)).collect();

    for (part, &t) in spec.parts.iter_mut().zip(&thickness) {
        let (lo, hi) = corners(part, t)
            .iter()
            .fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), c| {
                (lo.min(c[a]), hi.max(c[a]))
            });
        let below = at.iter().filter(|&&c| c <= lo + EPS).count() as f64;
        let crossing: Vec<f64> = at.iter().copied().filter(|&c| c > lo + EPS && c < hi - EPS).collect();
        if !crossing.is_empty() {
            match growth(part, materials.get(&part.material_id).copied(), a, &crossing) {
                Ok(g) => {
                    let grow = crossing.len() as f64 * each;
                    let map = |p: f64| p + each * g.local.iter().filter(|&&c| c < p - EPS).count() as f64;
                    for op in part.ops.iter_mut().flatten() {
                        remap_op(op, g.k, &map);
                    }
                    if g.k == 0 {
                        part.size.l += grow;
                    } else {
                        part.size.w += grow;
                    }
                    grown.insert(part.id.clone(), g);
                }
                Err(why) => {
                    refused.push(format!("{} {why}", part.name));
                    continue;
                }
            }
        }
        part.transform.pos[a] += (below + crossing.len() as f64 / 2.0) * each;
    }
    if !refused.is_empty() {
        return Err(format!("The {} can't stretch: {}.", dim.word(), refused.join("; ")));
    }

    for mount in spec.hardware.iter_mut().flatten() {
        let Some(g) = grown.get(&mount.part_id) else { continue };
        let map = |p: f64| p + each * g.local.iter().filter(|&&c| c < p - EPS).count() as f64;
        match (mount.side, g.k) {
            (Side::Front | Side::Back | Side::L0 | Side::L1, 0) => mount.x = map(mount.x),
            (Side::Front | Side::Back, 1) => mount.y = map(mount.y),
            (Side::W0 | Side::W1, 1) => mount.x = map(mount.x),
            _ => {}
        }
    }
    for prop in spec.props.iter_mut().flatten() {
        prop.pos[a] += at.iter().filter(|&&c| c < prop.pos[a] - EPS).count() as f64 * each;
    }

    // Kept centred across its width and depth; on the floor, it grows up.
    if dim != Dim::Height {
        for part in &mut spec.parts {
            part.transform.pos[a] -= delta / 2.0;
        }
        for prop in spec.props.iter_mut().flatten() {
            prop.pos[a] -= delta / 2.0;
        }
    }
    Ok(())
}

/// How a part crossing the planes grows, or why it can't.
fn growth(part: &Part, material: Option<MaterialType>, a: usize, crossing: &[f64]) -> Result<Growth, &'static str> {
    let axes = local_axes_world(part);
    let Some(k) = (0..3).find(|&k| axes[k][a].abs() > 1.0 - 1e-6) else {
        return Err("is at an angle to it");
    };
    if k == 2 {
        return Err("would get thicker");
    }
    if k == 1 && material != Some(MaterialType::Sheet) {
        return Err("would get wider than the board is sold");
    }
    let sign = axes[k][a].signum();
    let size = if k == 0 { part.size.l } else { part.size.w };
    let centre = part.transform.pos[a];
    let local = crossing.iter().map(|&c| (c - centre) * sign + size / 2.0).collect();
    Ok(Growth { k, local })
}

/// The local axis an edge runs along: an l edge along the length (0), a w edge across (1).
fn chord(edge: Edge) -> usize {
    if edge.is_l_edge() { 0 } else { 1 }
}

/// Moves an op's positions along local axis `k` with the stretch. Sizes across the op (a
/// channel's width, a hole's diameter) stay; a cutout spanning a plane grows with it.
fn remap_op(op: &mut Op, k: usize, map: &dyn Fn(f64) -> f64) {
    let run = |r: &mut Option<f64>| {
        if let Some(v) = r {
            *v = map(*v);
        }
    };
    match op {
        Op::Dado(c) | Op::Groove(c) => {
            if k == if c.axis == Axis::L { 0 } else { 1 } {
                run(&mut c.from);
                run(&mut c.to);
            } else {
                c.offset = map(c.offset);
            }
        }
        Op::Screws(s) => {
            if k == if s.axis == Axis::L { 0 } else { 1 } {
                run(&mut s.from);
                run(&mut s.to);
            } else {
                s.offset = map(s.offset);
            }
        }
        Op::Hole(h) => {
            if k == 0 {
                h.x = map(h.x);
            } else {
                h.y = map(h.y);
            }
        }
        Op::Cutout(c) => {
            let (centre, size) = if k == 0 {
                (&mut c.x, &mut c.length)
            } else {
                (&mut c.y, &mut c.width)
            };
            let (lo, hi) = (map(*centre - *size / 2.0), map(*centre + *size / 2.0));
            *centre = (lo + hi) / 2.0;
            *size = hi - lo;
        }
        Op::Notch(n) if chord(n.edge) == k => {
            n.from = map(n.from);
            n.to = map(n.to);
        }
        Op::PocketHoles(p) if chord(p.edge) == k => {
            run(&mut p.from);
            run(&mut p.to);
        }
        Op::Curve(Curve::Arc { edge, from, to, .. }) if chord(*edge) == k => {
            run(from);
            run(to);
        }
        Op::Ease(
            Ease::Roundover { edge, from, to, .. }
            | Ease::Chamfer { edge, from, to, .. }
            | Ease::Bullnose { edge, from, to },
        ) if chord(*edge) == k => {
            run(from);
            run(to);
        }
        // Edge cuts measured from their own edge (rabbets, miters, rounds, clips, ramps, and a
        // taper's straight run from its full-size end) need nothing.
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;
    use crate::spec;

    fn spec_of(v: serde_json::Value) -> Spec {
        spec::parse(v).unwrap()
    }

    /// A 30" wide box of three 3/4" plywood parts: two sides and a shelf in their dados, with a
    /// width plane down the middle and a height plane under the shelf.
    fn shelf() -> Spec {
        spec_of(json!({
            "specVersion": spec::CURRENT_SPEC_VERSION, "units": "in", "name": "Shelf",
            "materials": [{"id": "ply", "type": "sheet", "name": "Ply", "thickness": 0.75, "sheetSize": {"l": 96, "w": 48}}],
            "parts": [
                {"id": "p_l", "name": "Left Side", "materialId": "ply", "size": {"l": 30, "w": 12},
                 "transform": {"pos": [-14.625, 15, 0], "rot": [0, 90, 90]},
                 "ops": [{"type": "dado", "face": "front", "axis": "w", "offset": 20, "width": 0.75, "depth": 0.25}]},
                {"id": "p_r", "name": "Right Side", "materialId": "ply", "size": {"l": 30, "w": 12},
                 "transform": {"pos": [14.625, 15, 0], "rot": [0, 90, 90]}},
                {"id": "p_s", "name": "Shelf", "materialId": "ply", "size": {"l": 28.5, "w": 12},
                 "transform": {"pos": [0, 20, 0], "rot": [90, 0, 0]},
                 "ops": [{"type": "hole", "face": "front", "x": 20, "y": 6, "diameter": 0.25}]}
            ],
            "meta": {"resize": {
                "width": {"at": [0], "min": 20, "max": 40},
                "height": {"at": [10], "min": 24, "max": 48}
            }}
        }))
    }

    fn part<'a>(s: &'a Spec, id: &str) -> &'a Part {
        s.part(id).unwrap()
    }

    #[test]
    fn a_wider_piece_grows_what_crosses_and_moves_what_is_past() {
        let s = resize(
            &shelf(),
            &ResizeTo {
                width: Some(36.0),
                ..Default::default()
            },
            Units::Fraction,
        )
        .unwrap();
        let size = overall_size(&s).unwrap();
        assert!((size.width - 36.0).abs() < 1e-6, "{size:?}");
        assert!((part(&s, "p_s").size.l - 34.5).abs() < 1e-9);
        // Centred: the sides move out by 3" each.
        assert!((part(&s, "p_l").transform.pos[0] + 17.625).abs() < 1e-9);
        assert!((part(&s, "p_r").transform.pos[0] - 17.625).abs() < 1e-9);
        assert!((part(&s, "p_s").transform.pos[0]).abs() < 1e-9);
        // The hole past the plane moves with its end of the shelf.
        let Op::Hole(h) = &part(&s, "p_s").ops()[0] else {
            panic!()
        };
        assert!((h.x - 26.0).abs() < 1e-9, "{}", h.x);
        // The plane moves into the middle of the stretch.
        let at = &s
            .meta
            .as_ref()
            .unwrap()
            .resize
            .as_ref()
            .unwrap()
            .width
            .as_ref()
            .unwrap()
            .at;
        assert_eq!(at, &vec![0.0]);
    }

    /// Where a side's dado runs, as a world height.
    fn dado_height(s: &Spec, id: &str) -> f64 {
        let side = part(s, id);
        let Op::Dado(d) = &side.ops()[0] else { panic!() };
        crate::geometry::local_to_world(side, [-side.size.l / 2.0 + d.offset, 0.0, 0.0])[1]
    }

    #[test]
    fn a_taller_piece_carries_the_shelf_and_its_dado_up() {
        assert!(
            (dado_height(&shelf(), "p_l") - 20.0).abs() < 1e-9,
            "the fixture's dado holds the shelf"
        );
        let s = resize(
            &shelf(),
            &ResizeTo {
                height: Some(36.0),
                ..Default::default()
            },
            Units::Fraction,
        )
        .unwrap();
        assert!((overall_size(&s).unwrap().height - 36.0).abs() < 1e-6);
        assert!((part(&s, "p_l").size.l - 36.0).abs() < 1e-9);
        assert!((part(&s, "p_l").transform.pos[1] - 18.0).abs() < 1e-9, "on the floor");
        assert!((part(&s, "p_s").transform.pos[1] - 26.0).abs() < 1e-9);
        assert!(
            (dado_height(&s, "p_l") - 26.0).abs() < 1e-9,
            "{}",
            dado_height(&s, "p_l")
        );
        let at = &s
            .meta
            .as_ref()
            .unwrap()
            .resize
            .as_ref()
            .unwrap()
            .height
            .as_ref()
            .unwrap()
            .at;
        assert_eq!(at, &vec![13.0]);
    }

    #[test]
    fn resizing_back_returns_the_same_design() {
        let base = shelf();
        let big = resize(
            &base,
            &ResizeTo {
                width: Some(38.0),
                depth: None,
                height: Some(40.0),
            },
            Units::Fraction,
        )
        .unwrap();
        let back = resize(
            &big,
            &ResizeTo {
                width: Some(30.0),
                depth: None,
                height: Some(30.0),
            },
            Units::Fraction,
        )
        .unwrap();
        for (a, b) in base.parts.iter().zip(&back.parts) {
            assert!(
                (a.size.l - b.size.l).abs() < 1e-9 && (a.size.w - b.size.w).abs() < 1e-9,
                "{}",
                a.name
            );
            for i in 0..3 {
                assert!((a.transform.pos[i] - b.transform.pos[i]).abs() < 1e-9, "{}", a.name);
            }
        }
        assert_eq!(base.meta, back.meta);
    }

    #[test]
    fn out_of_range_and_fixed_sizes_are_refused_in_words() {
        let s = shelf();
        let err = resize(
            &s,
            &ResizeTo {
                width: Some(60.0),
                ..Default::default()
            },
            Units::Fraction,
        )
        .unwrap_err();
        assert_eq!(err, "The width of Shelf can be 20\" to 40\".");
        let err = resize(
            &s,
            &ResizeTo {
                depth: Some(16.0),
                ..Default::default()
            },
            Units::Fraction,
        )
        .unwrap_err();
        assert_eq!(err, "The depth of Shelf is fixed at 12\".");
        let mut fixed = s.clone();
        fixed.meta = None;
        assert!(
            resize(&fixed, &ResizeTo::default(), Units::Fraction)
                .unwrap_err()
                .contains("size is fixed")
        );
    }

    #[test]
    fn a_board_that_would_get_wider_is_named() {
        let mut s = shelf();
        s.materials.push(
            serde_json::from_value(json!({"id": "pine", "type": "lumber", "name": "Pine 1x12", "thickness": 0.75}))
                .unwrap(),
        );
        s.parts[2].material_id = "pine".into();
        s.meta.as_mut().unwrap().resize.as_mut().unwrap().depth = Some(Stretch {
            at: vec![0.0],
            min: 8.0,
            max: 24.0,
        });
        let err = resize(
            &s,
            &ResizeTo {
                depth: Some(16.0),
                ..Default::default()
            },
            Units::Fraction,
        )
        .unwrap_err();
        assert_eq!(
            err,
            "The depth can't stretch: Shelf would get wider than the board is sold."
        );
    }
}
