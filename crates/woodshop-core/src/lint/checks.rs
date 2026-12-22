//! Cross-part rules: material fit, joints, groups, movables, floating, piercing and fastening.

use std::collections::{HashMap, HashSet};

use super::{EPS, LintIssue, Severity, len};
use crate::cutlist::DEFAULT_STOCK_LENGTH;
use crate::fasteners::{POCKET_BITE_FRACTION, pocket_segments, screw_segments, wood_screw_length};
use crate::geometry::{
    Aabb, TOUCH_TOL, local_axes_world, obb_penetration, php_float as f, round_to, separation, world_aabb,
};
use crate::movables::{HARDWARE_REACH, OVERLAY_ALLOWANCE};
use crate::spec::{Cutout, Edge, GrainAxis, JointType, Material, MaterialType, Movable, Op, Part, Spec, Vec3};

fn r3(v: f64) -> String {
    f(round_to(v, 3))
}

fn thickness(spec: &Spec, part: &Part) -> f64 {
    spec.thickness_of(part).unwrap_or(0.0)
}

fn aabb(spec: &Spec, part: &Part) -> Aabb {
    world_aabb(part, thickness(spec, part))
}

pub(super) fn part_fits_material(part: &Part, material: &Material, issues: &mut Vec<LintIssue>) {
    let (l, w) = (part.size.l, part.size.w);
    let name = &part.name;

    match material.kind {
        MaterialType::Sheet => {
            let Some(sheet) = material.sheet_size else { return };
            let (sl, sw) = (sheet.l, sheet.w);
            let grain_axis = part.grain_axis();
            let grain_locked = material.has_grain() && grain_axis != GrainAxis::None;
            let fits = if grain_locked {
                if grain_axis == GrainAxis::L {
                    l <= sl + EPS && w <= sw + EPS
                } else {
                    w <= sl + EPS && l <= sw + EPS
                }
            } else {
                (l <= sl + EPS && w <= sw + EPS) || (l <= sw + EPS && w <= sl + EPS)
            };
            if !fits {
                issues.push(LintIssue::part(
                    Severity::Error,
                    "part.oversized",
                    format!(
                        "Part \"{name}\" ({}×{}) does not fit {} sheet ({}×{}).",
                        f(l),
                        len(w),
                        material.name,
                        f(sl),
                        len(sw)
                    ),
                    &part.id,
                ));
            }
        }
        MaterialType::Round => {
            // A dowel's blank is diameter × diameter × length; the diameter is the thickness.
            if (w - material.thickness).abs() > EPS {
                issues.push(LintIssue::part(
                    Severity::Error,
                    "part.round-width",
                    format!(
                        "Part \"{name}\" is on round stock {} ({} diameter), so its width must be {}, not {}.",
                        material.name,
                        len(material.thickness),
                        len(material.thickness),
                        len(w)
                    ),
                    &part.id,
                ));
            }
            // Every op is defined against faces and edges of a rectangular blank.
            if !part.ops().is_empty() {
                issues.push(LintIssue::part(
                    Severity::Error,
                    "part.round-ops",
                    format!(
                        "Part \"{name}\" is round stock, so it can't take cuts or holes: those need the flat faces and square edges of a rectangular blank."
                    ),
                    &part.id,
                ));
            }
            fits_stock_length(part, material, issues);
        }
        MaterialType::Lumber => {
            if let Some(sw) = material.stock_width
                && w > sw + EPS
            {
                issues.push(LintIssue::part(
                    Severity::Error,
                    "part.oversized",
                    format!(
                        "Part \"{name}\" width {} exceeds {} stock width {}.",
                        len(w),
                        material.name,
                        len(sw)
                    ),
                    &part.id,
                ));
            }
            fits_stock_length(part, material, issues);
        }
    }
}

/// A stick-stock part must be no longer than its stock; with no `stockLengths` the linter judges
/// against the same default the cut list packs against.
fn fits_stock_length(part: &Part, material: &Material, issues: &mut Vec<LintIssue>) {
    let listed = material.stock_lengths.as_deref().filter(|l| !l.is_empty());
    let longest = listed.map_or(DEFAULT_STOCK_LENGTH, |l| {
        l.iter().copied().fold(f64::NEG_INFINITY, f64::max)
    });
    if part.size.l <= longest + EPS {
        return;
    }
    let (name, length, mat) = (&part.name, len(part.size.l), &material.name);
    issues.push(LintIssue::part(
        Severity::Error,
        "part.oversized",
        if listed.is_some() {
            format!("Part \"{name}\" length {length} exceeds longest {mat} stock {}.", len(longest))
        } else {
            format!(
                "Part \"{name}\" length {length} exceeds the {} stock assumed for {mat} — list the lengths it is sold in on the material (stockLengths), or shorten the part.",
                len(longest))
        },
        &part.id,
    ));
}

pub(super) fn joints(spec: &Spec, issues: &mut Vec<LintIssue>) {
    for (index, joint) in spec.joints().iter().enumerate() {
        let id = joint.id.as_deref();
        let label = match id {
            None => format!("Joint {index}"),
            Some(id) => format!("Joint \"{id}\" (index {index})"),
        };
        let issue =
            |code: &str, severity: Severity, message: String| LintIssue::joint(code, severity, message, index, id);

        let (Some(host), Some(insert)) = (spec.part(&joint.host_part_id), spec.part(&joint.insert_part_id)) else {
            issues.push(issue(
                "joint.ref-missing",
                Severity::Error,
                format!("{label} references a part that doesn't exist."),
            ));
            continue;
        };

        let Some(op_ref) = joint.op_ref else {
            // A butt joint with no op behind it is glue on end grain: looks joined, isn't.
            if joint.kind == JointType::Butt {
                issues.push(issue(
                    "joint.glue-only",
                    Severity::Warn,
                    format!(
                        "\"{}\" is butted to \"{}\" with nothing but glue — end-grain glue joints fail. Add screws, pocket screws, or dowels.",
                        insert.name, host.name
                    ),
                ));
            }
            continue;
        };
        let Some(op) = host.ops().get(op_ref) else {
            issues.push(issue(
                "joint.op-missing",
                Severity::Error,
                format!(
                    "{label} points at cut #{op_ref} on \"{}\", which has no such cut.",
                    host.name
                ),
            ));
            continue;
        };

        // A fastener joint must point at the fastener that makes it.
        let expected_ok = match joint.kind {
            JointType::PocketScrew => Some(matches!(op, Op::PocketHoles(_))),
            JointType::Screw => Some(matches!(op, Op::Screws(_))),
            JointType::Dowel => Some(matches!(op, Op::Hole(_))),
            JointType::Dado => Some(matches!(op, Op::Dado(_) | Op::Groove(_))),
            JointType::Rabbet => Some(matches!(op, Op::Rabbet(_))),
            JointType::Butt => None,
        };
        if expected_ok == Some(false) {
            issues.push(issue(
                "joint.op-mismatch",
                Severity::Error,
                format!(
                    "{label} is a {} joint, but cut #{op_ref} on \"{}\" is a {}.",
                    joint.kind.as_str(),
                    host.name,
                    op.type_name()
                ),
            ));
            continue;
        }

        if joint.kind == JointType::Dado
            && let Op::Dado(c) | Op::Groove(c) = op
        {
            let mate_thickness = spec.thickness_of(insert);
            if let Some(mt) = mate_thickness
                && (c.width - mt).abs() > EPS
            {
                issues.push(issue(
                    "joint.dado-width-mismatch",
                    Severity::Error,
                    format!(
                        "Dado on \"{}\" is {} wide but mate \"{}\" is {} thick.",
                        host.name,
                        len(c.width),
                        insert.name,
                        len(mt)
                    ),
                ));
            }
            // The joint is an annotation, not a constraint: verify the insert really reaches
            // the bottom of the channel it claims to sit in.
            let host_box = aabb(spec, host);
            let insert_box = world_aabb(insert, mate_thickness.unwrap_or(0.0));
            let penetration = -separation(&host_box, &insert_box);
            if penetration < c.depth - TOUCH_TOL {
                let detail = if penetration > TOUCH_TOL {
                    format!("only overlaps it by {} — seat it the full dado depth", len(penetration))
                } else {
                    format!(
                        "sits {} away — move or extend it so it bottoms in the dado",
                        len((-penetration).max(0.0))
                    )
                };
                issues.push(issue(
                    "joint.mate-not-seated",
                    Severity::Error,
                    format!(
                        "{label}: \"{}\" should seat {} into the dado on \"{}\" but {detail}.",
                        insert.name,
                        len(c.depth),
                        host.name
                    ),
                ));
            }
        }
    }
}

/// An edge that goes INTO a dado or rabbet must stay square, or it no longer seats.
pub(super) fn eased_joint_edges(spec: &Spec, issues: &mut Vec<LintIssue>) {
    for joint in spec.joints() {
        if !matches!(joint.kind, JointType::Dado | JointType::Rabbet) {
            continue;
        }
        let (Some(host), Some(insert)) = (spec.part(&joint.host_part_id), spec.part(&joint.insert_part_id)) else {
            continue;
        };
        // The edge whose outward direction points at the host is the one buried in the channel.
        let [ax, ay, _] = local_axes_world(insert);
        let to_host: Vec3 = std::array::from_fn(|i| host.transform.pos[i] - insert.transform.pos[i]);
        let length = (to_host[0].powi(2) + to_host[1].powi(2) + to_host[2].powi(2)).sqrt();
        if length < EPS {
            continue;
        }
        let dot = |a: Vec3| (a[0] * to_host[0] + a[1] * to_host[1] + a[2] * to_host[2]) / length;
        let facing = |edge: crate::spec::Edge| match edge {
            crate::spec::Edge::W1 => dot(ax),
            crate::spec::Edge::W0 => -dot(ax),
            crate::spec::Edge::L1 => dot(ay),
            crate::spec::Edge::L0 => -dot(ay),
        };
        for (i, op) in insert.ops().iter().enumerate() {
            let Op::Ease(e) = op else { continue };
            if facing(e.edge()) < 0.7 {
                continue;
            }
            issues.push(LintIssue::op(
                Severity::Warn,
                "op.ease-seated-edge",
                format!(
                    "\"{}\" eases edge {}, the edge housed in the {} on \"{}\" — a softened edge can't seat in the channel. Leave that edge square and ease the show edges instead.",
                    insert.name,
                    e.edge().as_str(),
                    joint.kind.as_str(),
                    host.name
                ),
                &insert.id,
                i,
            ));
        }
    }
}

/// Groups: every membership names a real part, and a part belongs to at most one group.
/// Your own build steps (1.18) name each part exactly once, and only parts that exist. Warnings:
/// the plan still prints, but a part in no step is never shown going in.
pub(super) fn build_steps(spec: &Spec, issues: &mut Vec<LintIssue>) {
    let Some(steps) = spec.meta.as_ref().and_then(|m| m.build_steps.as_deref()) else {
        return;
    };
    if steps.is_empty() {
        return;
    }
    let mut step_of: HashMap<&str, usize> = HashMap::new();
    for (i, step) in steps.iter().enumerate() {
        for id in &step.part_ids {
            if spec.part(id).is_none() {
                issues.push(LintIssue::part(
                    Severity::Warn,
                    "meta.build-step-parts",
                    format!(
                        "Build step {} (\"{}\") names part \"{id}\", which isn't in the design. Remove it from the step.",
                        i + 1,
                        step.heading
                    ),
                    id,
                ));
            } else if let Some(first) = step_of.insert(id.as_str(), i) {
                issues.push(LintIssue::part(
                    Severity::Warn,
                    "meta.build-step-parts",
                    format!(
                        "\"{}\" is in build steps {} and {}. Keep it in the step where it goes in.",
                        spec.part(id).map_or(id.as_str(), |p| p.name.as_str()),
                        first + 1,
                        i + 1
                    ),
                    id,
                ));
            }
        }
    }
    for part in &spec.parts {
        if !step_of.contains_key(part.id.as_str()) {
            issues.push(LintIssue::part(
                Severity::Warn,
                "meta.build-step-parts",
                format!(
                    "\"{}\" is in none of your build steps, so the plan never shows it going in. Add it to a step.",
                    part.name
                ),
                &part.id,
            ));
        }
    }
}

pub(super) fn groups(spec: &Spec, issues: &mut Vec<LintIssue>) {
    let mut member_of: HashMap<&str, &str> = HashMap::new();
    for group in spec.groups() {
        let label = group.name.as_deref().unwrap_or(&group.id);
        for part_id in &group.part_ids {
            if spec.part(part_id).is_none() {
                issues.push(LintIssue::part(
                    Severity::Error,
                    "group.ref-missing",
                    format!("Group \"{label}\" references part \"{part_id}\" which doesn't exist."),
                    part_id,
                ));
            }
            match member_of.get(part_id.as_str()) {
                Some(first) => issues.push(LintIssue::part(
                    Severity::Error,
                    "group.member-overlap",
                    format!(
                        "Part \"{part_id}\" belongs to both group \"{first}\" and group \"{}\" — groups are flat.",
                        group.id
                    ),
                    part_id,
                )),
                None => {
                    member_of.insert(part_id, &group.id);
                }
            }
        }
    }
}

/// Doors and drawers: refs resolve, the anchor is a member, movables are flat; plus the shop
/// checks — hardware has something to mount on, a drawer opens outward, a front doesn't overhang.
pub(super) fn movables(spec: &Spec, issues: &mut Vec<LintIssue>) {
    let mut member_of: HashMap<&str, &str> = HashMap::new();

    for movable in spec.movables() {
        let is_drawer = matches!(movable, Movable::Drawer { .. });
        let is_leaf = matches!(movable, Movable::Leaf { .. });
        let kind_label = match movable {
            Movable::Door { .. } => "Door",
            Movable::Drawer { .. } => "Drawer",
            Movable::Leaf { .. } => "Leaf",
        };
        let label = movable.name().unwrap_or(movable.id());
        let part_ids = movable.part_ids();

        for part_id in part_ids {
            if spec.part(part_id).is_none() {
                issues.push(LintIssue::part(
                    Severity::Error,
                    "movable.ref-missing",
                    format!("{kind_label} \"{label}\" references part \"{part_id}\" which doesn't exist."),
                    part_id,
                ));
            }
            match member_of.get(part_id.as_str()) {
                Some(first) => issues.push(LintIssue::part(
                    Severity::Error,
                    "movable.member-overlap",
                    format!(
                        "Part \"{part_id}\" belongs to both \"{first}\" and \"{}\" — movables are flat.",
                        movable.id()
                    ),
                    part_id,
                )),
                None => {
                    member_of.insert(part_id, movable.id());
                }
            }
        }

        let anchor_id = movable.anchor_part_id();
        if !part_ids.iter().any(|p| p == anchor_id) {
            let field = match movable {
                Movable::Door { .. } => "panel",
                Movable::Drawer { .. } => "front",
                Movable::Leaf { .. } => "leaf",
            };
            issues.push(LintIssue::part(
                Severity::Error,
                "movable.anchor-missing",
                format!(
                    "{kind_label} \"{label}\" names {field} \"{anchor_id}\" but doesn't list it in partIds — the anchor must be a member."
                ),
                anchor_id,
            ));
            continue;
        }
        let Some(anchor) = spec.part(anchor_id) else { continue };

        let members: Vec<&Part> = part_ids.iter().filter_map(|id| spec.part(id)).collect();
        let rest: Vec<&Part> = spec.parts.iter().filter(|p| !part_ids.contains(&p.id)).collect();
        if rest.is_empty() {
            continue;
        }

        // Nothing to screw the hinges or slides to.
        let reachable = members.iter().any(|m| {
            let b = aabb(spec, m);
            rest.iter().any(|o| separation(&b, &aabb(spec, o)) <= HARDWARE_REACH)
        });
        if !reachable {
            let hardware = if is_drawer { "slides" } else { "hinges" };
            issues.push(LintIssue::part(
                Severity::Warn,
                "movable.adrift",
                format!(
                    "Nothing to mount \"{label}\"'s {hardware} on — no member comes within {} of the rest of the build.",
                    len(HARDWARE_REACH)),
                anchor_id,
            ));
        }

        let normal = local_axes_world(anchor)[2];

        // A drawer whose front's show face points at the build opens into the cabinet.
        if is_drawer {
            let n = rest.len() as f64;
            let mut centroid = [0.0; 3];
            for p in &rest {
                for (axis, c) in centroid.iter_mut().enumerate() {
                    *c += p.transform.pos[axis] / n;
                }
            }
            let outward: f64 = (0..3)
                .map(|i| (anchor.transform.pos[i] - centroid[i]) * normal[i])
                .sum();
            if outward < 0.0 {
                issues.push(LintIssue::part(
                    Severity::Warn,
                    "movable.drawer-inverted",
                    format!(
                        "Drawer \"{label}\" opens into the cabinet — its front's show face points at the rest of the build. Rotate the front or pick the other face."
                    ),
                    anchor_id,
                ));
            }
        }

        // A leaf is meant to stand out past the piece: that is what it is for.
        if is_leaf {
            continue;
        }

        // A front larger than the face it covers, judged across the front plane only.
        let anchor_box = aabb(spec, anchor);
        let mut rest_box = Aabb::EMPTY;
        for p in &rest {
            rest_box.union(&aabb(spec, p));
        }
        let mut depth_axis = 0;
        for axis in 1..3 {
            if normal[axis].abs() > normal[depth_axis].abs() {
                depth_axis = axis;
            }
        }
        let overhang = (0..3).filter(|&a| a != depth_axis).any(|a| {
            anchor_box.min[a] < rest_box.min[a] - OVERLAY_ALLOWANCE - TOUCH_TOL
                || anchor_box.max[a] > rest_box.max[a] + OVERLAY_ALLOWANCE + TOUCH_TOL
        });
        if overhang {
            issues.push(LintIssue::part(
                Severity::Warn,
                "movable.oversize",
                format!(
                    "{kind_label} \"{label}\" front is bigger than the face it covers — it overhangs the build by more than the 0.5\" overlay allowance."
                ),
                anchor_id,
            ));
        }
    }
}

/// Parts placed at the exact same position with identical size and orientation. Reported by
/// the MCP `check_design` tool; not part of [`super::lint`].
pub fn duplicate_placements(spec: &Spec) -> Vec<LintIssue> {
    let mut issues = Vec::new();
    let parts = &spec.parts;
    for i in 0..parts.len() {
        for b in &parts[i + 1..] {
            let a = &parts[i];
            let (pa, pb) = (a.transform.pos, b.transform.pos);
            let dist_sq: f64 = (0..3).map(|k| (pa[k] - pb[k]).powi(2)).sum();
            if dist_sq > EPS {
                continue;
            }
            let (ra, rb) = (a.transform.rot(), b.transform.rot());
            if (0..3).map(|k| (ra[k] - rb[k]).abs()).sum::<f64>() > EPS {
                continue;
            }
            if (a.size.l - b.size.l).abs() + (a.size.w - b.size.w).abs() > EPS {
                continue;
            }
            issues.push(LintIssue::part(
                Severity::Error,
                "part.duplicate-placement",
                format!(
                    "Part \"{}\" is placed at the exact same position as \"{}\" — one is redundant.",
                    b.name, a.name
                ),
                &b.id,
            ));
        }
    }
    issues
}

/// No part floats free of the assembly (movable members excepted — their hardware carries them).
pub(super) fn floating_parts(spec: &Spec, member_of: &HashMap<&str, &Movable>, issues: &mut Vec<LintIssue>) {
    if spec.parts.len() < 2 {
        return;
    }
    let boxes: Vec<(&Part, Aabb)> = spec.parts.iter().map(|p| (p, aabb(spec, p))).collect();
    for (part, b) in &boxes {
        if member_of.contains_key(part.id.as_str()) {
            continue;
        }
        let mut connected = false;
        let mut nearest: Option<(&Part, Aabb)> = None;
        let mut nearest_sep = f64::INFINITY;
        for (other, ob) in &boxes {
            if other.id == part.id {
                continue;
            }
            let sep = separation(b, ob);
            if sep <= TOUCH_TOL {
                connected = true;
                break;
            }
            if sep < nearest_sep {
                nearest = Some((other, *ob));
                nearest_sep = sep;
            }
        }
        if connected {
            continue;
        }
        // Include the exact translation that would seat it.
        let hint = nearest
            .map(|(other, ob)| {
                let shift: Vec<String> = ["x", "y", "z"]
                    .iter()
                    .enumerate()
                    .filter_map(|(axis, label)| {
                        let d = if b.min[axis] > ob.max[axis] {
                            ob.max[axis] - b.min[axis]
                        } else if ob.min[axis] > b.max[axis] {
                            ob.min[axis] - b.max[axis]
                        } else {
                            0.0
                        };
                        (d.abs() > EPS).then(|| format!("{label} {}", r3(d)))
                    })
                    .collect();
                format!(
                    " Nearest part is \"{}\" — shift pos by [{}] to touch it.",
                    other.name,
                    shift.join(", ")
                )
            })
            .unwrap_or_default();
        issues.push(LintIssue::part(
            Severity::Error,
            "part.floating",
            format!(
                "Part \"{}\" floats free — it doesn't touch any other part.{hint}",
                part.name
            ),
            &part.id,
        ));
    }
}

/// One part passing clean through the body of another. An AABB pre-filter (intruder spans the
/// pierced part on one axis, overlap strictly interior on the others) is confirmed by an oriented
/// box test, since AABBs inflate tilted parts. Notched parts, and parts with a cutout right
/// through them, are exempt: what passes through may pass through the opening.
pub(super) fn pierced_parts(spec: &Spec, issues: &mut Vec<LintIssue>) {
    const LABELS: [&str; 3] = ["x", "y", "z"];
    let boxes: Vec<(&Part, f64, Aabb, bool)> = spec
        .parts
        .iter()
        .map(|p| {
            let t = thickness(spec, p);
            let notched = p
                .ops()
                .iter()
                .any(|o| matches!(o, Op::Notch(_) | Op::Cutout(Cutout { depth: None, .. })));
            (p, t, world_aabb(p, t), notched)
        })
        .collect();

    for (pierced, pt, pb, notched) in &boxes {
        if *notched {
            continue;
        }
        for (intruder, it, ib, _) in &boxes {
            if intruder.id == pierced.id {
                continue;
            }
            let overlap: [(f64, f64); 3] =
                std::array::from_fn(|i| (pb.min[i].max(ib.min[i]), pb.max[i].min(ib.max[i])));
            if overlap.iter().any(|(lo, hi)| hi - lo <= EPS) {
                continue;
            }
            for axis in 0..3 {
                let extent = pb.max[axis] - pb.min[axis];
                let spans_through = overlap[axis].1 - overlap[axis].0 >= extent - TOUCH_TOL;
                let interior = (0..3)
                    .filter(|&i| i != axis)
                    .all(|i| overlap[i].0 > pb.min[i] + TOUCH_TOL && overlap[i].1 < pb.max[i] - TOUCH_TOL);
                if !(spans_through && interior) {
                    continue;
                }
                if obb_penetration(pierced, *pt, intruder, *it) <= TOUCH_TOL {
                    break;
                }
                // Suggest ending the intruder at the pierced face nearest its own bulk.
                let intruder_centre = (ib.min[axis] + ib.max[axis]) / 2.0;
                let pierced_centre = (pb.min[axis] + pb.max[axis]) / 2.0;
                let plane = if intruder_centre < pierced_centre {
                    pb.min[axis]
                } else {
                    pb.max[axis]
                };
                issues.push(LintIssue::part(
                    Severity::Error,
                    "part.pierce",
                    format!(
                        "Part \"{}\" passes completely through \"{}\" ({} thick along {}) — parts cannot occupy the same space. End it at {} = {} or move it clear.",
                        intruder.name,
                        pierced.name,
                        len(extent),
                        LABELS[axis],
                        LABELS[axis],
                        len(plane)
                    ),
                    &intruder.id,
                ));
                break;
            }
        }
    }
}

/// How far inside a part a screw's tip has to be to hold: one running along the part's face, or
/// down the seam between two parts, has no wood round it.
const TIP_GRAZE: f64 = 1.0 / 32.0;

/// Where each screw of a fastener op ends up.
pub struct FastenerLandings<'a> {
    /// Parts a screw tip lands inside.
    pub mates: Vec<&'a Part>,
    /// Per screw: did it land in any part?
    pub landed: Vec<bool>,
    /// Per screw: position along its run, on the from/to datum.
    pub datums: Vec<f64>,
}

pub fn fastener_landings<'a>(spec: &'a Spec, host: &Part, op: &Op) -> FastenerLandings<'a> {
    let t = thickness(spec, host);
    let (segments, along_length) = match op {
        Op::PocketHoles(p) => (pocket_segments(host, t, p), p.edge.is_l_edge()),
        Op::Screws(s) => (screw_segments(host, t, s), s.axis == crate::spec::Axis::L),
        _ => {
            return FastenerLandings {
                mates: vec![],
                landed: vec![],
                datums: vec![],
            };
        }
    };

    let tips: Vec<Vec3> = segments
        .iter()
        .map(|s| crate::geometry::local_to_world(host, s.tip))
        .collect();
    // The head sits on the run line for every op shape, so this datum is exact.
    let datums = segments
        .iter()
        .map(|s| {
            if along_length {
                s.head[0] + host.size.l / 2.0
            } else {
                s.head[1] + host.size.w / 2.0
            }
        })
        .collect();

    let boxes: Vec<(&Part, Aabb)> = spec
        .parts
        .iter()
        .filter(|o| o.id != host.id)
        .map(|o| (o, aabb(spec, o)))
        .collect();
    let inside =
        |tip: &Vec3, b: &Aabb| (0..3).all(|i| tip[i] >= b.min[i] + TIP_GRAZE && tip[i] <= b.max[i] - TIP_GRAZE);

    let mates = boxes
        .iter()
        .filter(|(_, b)| tips.iter().any(|t| inside(t, b)))
        .map(|(p, _)| *p)
        .collect();
    let landed = tips.iter().map(|t| boxes.iter().any(|(_, b)| inside(t, b))).collect();
    FastenerLandings { mates, landed, datums }
}

/// Touching is not holding: a part that no joint names and no fastener reaches is resting in
/// place — it renders, it cuts, and it falls over in the shop.
pub(super) fn fastening(spec: &Spec, member_of: &HashMap<&str, &Movable>, issues: &mut Vec<LintIssue>) {
    if spec.parts.len() < 2 {
        return;
    }
    let mut held: HashSet<&str> = HashSet::new();
    for joint in spec.joints() {
        held.insert(&joint.host_part_id);
        held.insert(&joint.insert_part_id);
    }
    for part in &spec.parts {
        for op in part.ops() {
            if !matches!(op, Op::PocketHoles(_) | Op::Screws(_)) {
                continue;
            }
            let mates = fastener_landings(spec, part, op).mates;
            if mates.is_empty() {
                continue;
            }
            held.insert(&part.id);
            held.extend(mates.iter().map(|m| m.id.as_str()));
        }
    }
    let floating: HashSet<String> = issues
        .iter()
        .filter(|i| i.code == "part.floating")
        .filter_map(|i| i.part_id.clone())
        .collect();

    for part in &spec.parts {
        if held.contains(part.id.as_str()) || floating.contains(&part.id) {
            continue;
        }
        // Movables: hinges hold a door's panel outright; every other member must still be
        // fastened to the movable itself, but the miss is a warn — the hardware carries it.
        if let Some(movable) = member_of.get(part.id.as_str()) {
            let kind = match movable {
                Movable::Door { panel_part_id, .. } if *panel_part_id == part.id => continue,
                Movable::Leaf { leaf_part_id, .. } if *leaf_part_id == part.id => continue,
                Movable::Door { .. } => "door",
                Movable::Drawer { .. } => "drawer",
                Movable::Leaf { .. } => "leaf",
            };
            issues.push(LintIssue::part(
                Severity::Warn,
                "movable.member-loose",
                format!(
                    "\"{}\" rides on the {kind} hardware alone — fasten it to the rest of the {kind}.",
                    part.name
                ),
                &part.id,
            ));
            continue;
        }
        // Name a neighbour it merely rests against — that contact is where the joinery goes.
        let b = aabb(spec, part);
        let against = spec
            .parts
            .iter()
            .find(|o| o.id != part.id && separation(&b, &aabb(spec, o)) <= TOUCH_TOL)
            .map(|o| format!(" It only rests against \"{}\".", o.name))
            .unwrap_or_default();
        issues.push(LintIssue::part(
            Severity::Error,
            "part.unfastened",
            format!(
                "Nothing fastens \"{}\" to the build.{against} House it in a dado or rabbet, or add pocket screws, screws, or dowels at the joint.",
                part.name
            ),
            &part.id,
        ));
    }
}

/// A fastener op is metal aimed at a mate; if nothing is on the receiving side it holds air.
pub(super) fn fastener_ops(spec: &Spec, issues: &mut Vec<LintIssue>) {
    for part in &spec.parts {
        for (op_index, op) in part.ops().iter().enumerate() {
            let (is_screws, where_, length) = match op {
                Op::Screws(s) => (true, format!("the {} face", face_name(s.face)), s.length),
                Op::PocketHoles(p) => (false, format!("edge {}", p.edge.as_str()), p.length),
                _ => continue,
            };
            let FastenerLandings { mates, landed, datums } = fastener_landings(spec, part, op);
            let metal = if is_screws { "screws" } else { "pocket screws" };

            // Screws that cross a part and end past it are too long, not badly aimed.
            if let (true, Op::Screws(screws), Some(through)) = (mates.is_empty(), op, crossed_by(spec, part, op)) {
                let length = screws
                    .length
                    .unwrap_or_else(|| wood_screw_length(thickness(spec, part), thickness(spec, part)));
                issues.push(LintIssue::op(
                    Severity::Warn,
                    "op.screw-blowout",
                    format!(
                        "{} screws on \"{}\" go right through \"{}\" — the tips come out the far side. Use shorter screws.",
                        len(length),
                        part.name,
                        through.name
                    ),
                    &part.id,
                    op_index,
                ));
                continue;
            }

            if mates.is_empty() {
                let label = if is_screws { "Screws" } else { "Pocket screws" };
                issues.push(LintIssue::op(
                    Severity::Warn,
                    "op.fastener-no-mate",
                    format!(
                        "{label} on \"{}\" ({where_}) reach no other part — they fasten nothing.",
                        part.name
                    ),
                    &part.id,
                    op_index,
                ));
                continue;
            }

            // Some landed, some did not: the run that DID land is the from/to that fixes it.
            let missed = landed.iter().filter(|hit| !**hit).count();
            if missed > 0 {
                let held: Vec<f64> = landed
                    .iter()
                    .zip(&datums)
                    .filter(|(hit, _)| **hit)
                    .map(|(_, d)| *d)
                    .collect();
                let lo = round_to(held.iter().copied().fold(f64::INFINITY, f64::min), 3);
                let hi = round_to(held.iter().copied().fold(f64::NEG_INFINITY, f64::max), 3);
                let fix = if lo == hi {
                    format!(
                        "only reaches it at {} along the run. Move the mate under the row, or lengthen it, so every screw bites.",
                        len(lo)
                    )
                } else {
                    format!(
                        "only reaches it between {} and {} along the run. Bound the row with from: {}, to: {}, or lengthen the mate, so every screw bites.",
                        len(lo),
                        len(hi),
                        f(lo),
                        f(hi)
                    )
                };
                issues.push(LintIssue::op(
                    Severity::Warn,
                    "op.fastener-partial-miss",
                    format!(
                        "{missed} of {} {metal} on \"{}\" ({where_}) land in no part — the row {fix}",
                        landed.len(),
                        part.name
                    ),
                    &part.id,
                    op_index,
                ));
            }

            // Pocket screws longer than the wood they run into come out the far side. Only checked
            // when the spec names a length — derived lengths are already clamped. A straight screw
            // whose tip is in a mate has not come out of it, however thin the mate is elsewhere.
            if let Some(length) = length.filter(|_| !is_screws) {
                let limit = mates.iter().map(|m| thickness(spec, m)).fold(0.0, f64::max);
                let travel = length * POCKET_BITE_FRACTION;
                if travel > limit + EPS {
                    issues.push(LintIssue::op(
                        Severity::Warn,
                        "op.screw-blowout",
                        format!(
                            "{} pocket screws on \"{}\" bite {} into {} of wood — the tips come out the far side.",
                            len(length),
                            part.name,
                            len(travel),
                            len(limit)
                        ),
                        &part.id,
                        op_index,
                    ));
                }
            }
        }
    }
}

/// The first part a row's screws pass through on the way to where they end.
fn crossed_by<'a>(spec: &'a Spec, host: &Part, op: &Op) -> Option<&'a Part> {
    const STEPS: usize = 32;
    let Op::Screws(screws) = op else { return None };
    let segments = screw_segments(host, thickness(spec, host), screws);
    spec.parts.iter().filter(|p| p.id != host.id).find(|p| {
        let b = aabb(spec, p);
        segments.iter().any(|s| {
            (0..STEPS).any(|step| {
                let at = step as f64 / STEPS as f64;
                let local = std::array::from_fn(|i| s.head[i] + (s.tip[i] - s.head[i]) * at);
                let q = crate::geometry::local_to_world(host, local);
                (0..3).all(|i| q[i] >= b.min[i] + TIP_GRAZE && q[i] <= b.max[i] - TIP_GRAZE)
            })
        })
    })
}

/// Two screws whose centrelines pass closer than this run into each other: a #8's shank is a
/// little over 5/32" across.
const SCREW_CLEARANCE: f64 = 0.15;

/// Screws driven from different sides that meet inside the wood: the second one stops against the
/// first, or splits the board. One finding per pair of rows.
pub(super) fn screw_collisions(spec: &Spec, issues: &mut Vec<LintIssue>) {
    struct Row<'a> {
        part: &'a Part,
        op_index: usize,
        screws: Vec<(Vec3, Vec3)>,
        bounds: Aabb,
    }
    let mut rows: Vec<Row> = Vec::new();
    for part in &spec.parts {
        let t = thickness(spec, part);
        for (op_index, op) in part.ops().iter().enumerate() {
            let segments = match op {
                Op::PocketHoles(p) => pocket_segments(part, t, p),
                Op::Screws(s) => screw_segments(part, t, s),
                _ => continue,
            };
            let screws: Vec<(Vec3, Vec3)> = segments
                .iter()
                .map(|s| {
                    (
                        crate::geometry::local_to_world(part, s.head),
                        crate::geometry::local_to_world(part, s.tip),
                    )
                })
                .collect();
            let mut bounds = Aabb::EMPTY;
            for (a, b) in &screws {
                bounds.union(&Aabb {
                    min: std::array::from_fn(|i| a[i].min(b[i])),
                    max: std::array::from_fn(|i| a[i].max(b[i])),
                });
            }
            rows.push(Row {
                part,
                op_index,
                screws,
                bounds,
            });
        }
    }

    for (i, a) in rows.iter().enumerate() {
        for b in &rows[i + 1..] {
            if separation(&a.bounds, &b.bounds) >= SCREW_CLEARANCE {
                continue;
            }
            let meeting = a
                .screws
                .iter()
                .filter(|p| b.screws.iter().any(|q| segment_distance(p, q) < SCREW_CLEARANCE))
                .count();
            if meeting == 0 {
                continue;
            }
            let other = if a.part.id == b.part.id {
                "another row on the same part".to_string()
            } else {
                format!("those on \"{}\"", b.part.name)
            };
            issues.push(LintIssue::op(
                Severity::Warn,
                "op.screws-collide",
                format!(
                    "{meeting} of {} screws on \"{}\" run into {other}. Move one row along or across so the screws pass at least {} apart.",
                    a.screws.len(),
                    a.part.name,
                    len(0.25)
                ),
                &a.part.id,
                a.op_index,
            ));
        }
    }
}

/// The shortest distance between two line segments.
fn segment_distance(a: &(Vec3, Vec3), b: &(Vec3, Vec3)) -> f64 {
    let sub = |p: Vec3, q: Vec3| -> Vec3 { std::array::from_fn(|i| p[i] - q[i]) };
    let dot = |p: Vec3, q: Vec3| -> f64 { (0..3).map(|i| p[i] * q[i]).sum() };
    let (d1, d2, r) = (sub(a.1, a.0), sub(b.1, b.0), sub(a.0, b.0));
    let (aa, ee) = (dot(d1, d1), dot(d2, d2));
    let (bb, c, ff) = (dot(d1, d2), dot(d1, r), dot(d2, r));
    if aa < EPS || ee < EPS {
        return dot(r, r).sqrt();
    }
    let denominator = aa * ee - bb * bb;
    let mut s = if denominator > EPS {
        ((bb * ff - c * ee) / denominator).clamp(0.0, 1.0)
    } else {
        0.0
    };
    let mut t = (bb * s + ff) / ee;
    if !(0.0..=1.0).contains(&t) {
        t = t.clamp(0.0, 1.0);
        s = ((bb * t - c) / aa).clamp(0.0, 1.0);
    }
    let gap: Vec3 = std::array::from_fn(|i| r[i] + d1[i] * s - d2[i] * t);
    dot(gap, gap).sqrt()
}

fn face_name(face: crate::spec::Face) -> &'static str {
    match face {
        crate::spec::Face::Front => "front",
        crate::spec::Face::Back => "back",
    }
}

/// Catalog hardware (1.15): every mount names a real part and sits on it; ids a movable or a
/// mount names exist in the catalog and suit the job.
pub(super) fn hardware(spec: &Spec, issues: &mut Vec<LintIssue>) {
    use crate::hardware::{Role, find, side_extent};

    let mut seen = std::collections::HashSet::new();
    for mount in spec.hardware() {
        if !seen.insert(mount.id.as_str()) {
            issues.push(LintIssue::part(
                Severity::Error,
                "hardware.duplicate-id",
                format!(
                    "Duplicate hardware id \"{}\". Every piece of hardware must have a unique id.",
                    mount.id
                ),
                &mount.part_id,
            ));
        }
        let Some(part) = spec.part(&mount.part_id) else {
            issues.push(LintIssue::part(
                Severity::Error,
                "hardware.part-missing",
                format!(
                    "Hardware \"{}\" is mounted on part \"{}\" which doesn't exist.",
                    mount.id, mount.part_id
                ),
                &mount.part_id,
            ));
            continue;
        };
        let name = match find(&mount.item) {
            Some(item) if item.prop => {
                issues.push(LintIssue::part(
                    Severity::Warn,
                    "hardware.is-prop",
                    format!(
                        "{} on \"{}\" is something to show, not hardware — place it as a prop instead.",
                        item.name, part.name
                    ),
                    &part.id,
                ));
                item.name.as_str()
            }
            Some(item) => {
                if !item.placeable {
                    issues.push(LintIssue::part(
                        Severity::Warn,
                        "hardware.not-placeable",
                        format!(
                            "{} on \"{}\" belong to a drawer, not a part — make the drawer a movable and choose them there.",
                            item.name, part.name
                        ),
                        &part.id,
                    ));
                }
                item.name.as_str()
            }
            None => {
                issues.push(LintIssue::part(
                    Severity::Warn,
                    "hardware.unknown-item",
                    format!(
                        "Hardware \"{}\" on \"{}\" isn't in this version's catalog, so it is drawn as a placeholder.",
                        mount.item, part.name
                    ),
                    &part.id,
                ));
                mount.item.as_str()
            }
        };
        let thickness = spec.material(&part.material_id).map(|m| m.thickness).unwrap_or(0.0);
        let (a, b) = side_extent(part, thickness, mount.side);
        if mount.x > a + EPS || mount.y > b + EPS {
            issues.push(LintIssue::part(
                Severity::Warn,
                "hardware.off-part",
                format!(
                    "{name} on \"{}\" sits off the part: that side is {} × {}, and it is placed {} across and {} up.",
                    part.name,
                    len(a),
                    len(b),
                    len(mount.x),
                    len(mount.y)
                ),
                &part.id,
            ));
        }
    }

    for movable in spec.movables() {
        let label = movable.name().unwrap_or(movable.id());
        let (fitting, role, field) = match movable {
            Movable::Door { hinge, .. } | Movable::Leaf { hinge, .. } => {
                (hinge.as_deref().filter(|h| *h != "none"), Role::Hinge, "hinge")
            }
            Movable::Drawer { slide, .. } => (slide.as_deref(), Role::Slide, "slide"),
        };
        let pull = movable.pull().filter(|p| *p != "none");
        for (id, role, field) in [(fitting, role, field), (pull, Role::Pull, "pull")] {
            let Some(id) = id else { continue };
            let problem = match find(id) {
                None => Some(format!(
                    "isn't in this version's catalog, so the default {field} is used"
                )),
                Some(item) if item.role != Some(role) => Some(format!("is not a {field}")),
                Some(_) => None,
            };
            if let Some(problem) = problem {
                issues.push(LintIssue::part(
                    Severity::Warn,
                    "movable.hardware-unknown",
                    format!("\"{label}\" names \"{id}\" as its {field}, which {problem}."),
                    movable.anchor_part_id(),
                ));
            }
        }
    }
}

/// Props (1.22) are only drawn, so nothing about them stops a build: ids must still be unique,
/// and the item must be a catalog prop for it to be drawn at all.
pub(super) fn props(spec: &Spec, issues: &mut Vec<LintIssue>) {
    let mut model_ids = std::collections::HashSet::new();
    let mut total_bytes = 0u64;
    for model in spec.models() {
        total_bytes += model.bytes;
        if !model_ids.insert(model.id.as_str()) {
            issues.push(LintIssue::general(
                Severity::Error,
                "model.duplicate-id",
                format!(
                    "Duplicate model id \"{}\". Every imported model must have a unique id.",
                    model.id
                ),
            ));
        }
    }
    if total_bytes > MODELS_MAX_BYTES {
        issues.push(LintIssue::general(
            Severity::Warn,
            "model.too-large",
            format!(
                "The imported models come to {} MB, over the {} MB a design should carry: the .woodshop file and the 3D plan get slow to open. Remove one, or import a simpler model.",
                total_bytes.div_ceil(1_000_000),
                MODELS_MAX_BYTES / 1_000_000
            ),
        ));
    }

    let mut seen = std::collections::HashSet::new();
    for prop in spec.props() {
        let label = prop.name.as_deref().unwrap_or(prop.id.as_str());
        if !seen.insert(prop.id.as_str()) {
            issues.push(LintIssue::general(
                Severity::Error,
                "prop.duplicate-id",
                format!("Duplicate prop id \"{}\". Every prop must have a unique id.", prop.id),
            ));
        }
        let sources = [prop.item.is_some(), prop.model.is_some(), prop.shape.is_some()]
            .iter()
            .filter(|s| **s)
            .count();
        let problem = if sources > 1 {
            Some((
                Severity::Error,
                "prop.item-and-model",
                format!("\"{label}\" names more than one of a catalog item, an imported model and a shape. Keep one."),
            ))
        } else if sources == 0 {
            Some((
                Severity::Error,
                "prop.no-item",
                format!("\"{label}\" names no catalog item, imported model or shape, so there is nothing to draw."),
            ))
        } else if let Some(shape) = &prop.shape {
            use crate::spec::PropShapeKind;
            let missing: Vec<&str> = match shape.kind {
                PropShapeKind::Box | PropShapeKind::Tote => [("l", shape.l), ("w", shape.w)]
                    .iter()
                    .filter(|(_, v)| v.is_none())
                    .map(|(k, _)| *k)
                    .collect(),
                PropShapeKind::Round => shape.d.is_none().then_some("d").into_iter().collect(),
            };
            (!missing.is_empty()).then(|| {
                (
                    Severity::Warn,
                    "prop.shape-size",
                    format!(
                        "\"{label}\" has no {} for its shape, so it isn't drawn.",
                        missing.join(" or ")
                    ),
                )
            })
        } else {
            match (prop.item.as_deref(), prop.model.as_deref()) {
                (None, Some(model)) => (spec.models().iter().all(|m| m.id != model)).then(|| {
                    (
                        Severity::Warn,
                        "prop.unknown-model",
                        format!("\"{label}\" shows the model \"{model}\", which isn't in the design's models, so it isn't drawn."),
                    )
                }),
                (Some(id), _) => match crate::hardware::find(id) {
                    Some(item) if item.prop => None,
                    Some(item) => Some((
                        Severity::Warn,
                        "prop.not-a-prop",
                        format!(
                            "\"{label}\" is {}, which is hardware: mount it on a part instead. It isn't drawn as a prop.",
                            item.name
                        ),
                    )),
                    None => Some((
                        Severity::Warn,
                        "prop.unknown-item",
                        format!("\"{label}\" is \"{id}\", which isn't in this version's catalog, so it isn't drawn."),
                    )),
                },
                (None, None) => None,
            }
        };
        if let Some((severity, code, message)) = problem {
            issues.push(LintIssue::general(severity, code, message));
        }
    }
}

/// The least wood a hinge boring may leave between its rim and an edge of the door it does not
/// hinge on: 3 mm, or a screw splits the edge and a cup breaks out.
const BORE_EDGE_MIN: f64 = 3.0 / 25.4;

/// A door thinner than its hinge is made for (the catalog's `minDoor`, 16 mm for a Blum CLIP).
/// Doors found here are added to `flagged` so the cup-depth check doesn't repeat the finding.
fn hinge_door_thin<'a>(spec: &'a Spec, flagged: &mut HashSet<&'a str>, issues: &mut Vec<LintIssue>) {
    for movable in spec.movables() {
        let Movable::Door {
            id,
            panel_part_id,
            hinge: Some(hinge),
            ..
        } = movable
        else {
            continue;
        };
        let Some(item) = crate::hardware::find(hinge) else {
            continue;
        };
        let Some(min) = item.model.get("minDoor").and_then(serde_json::Value::as_f64) else {
            continue;
        };
        let Some(panel) = spec.part(panel_part_id) else {
            continue;
        };
        let t = thickness(spec, panel);
        if t < min - EPS {
            flagged.insert(id.as_str());
            issues.push(LintIssue::part(
                Severity::Warn,
                "movable.hinge-door-thin",
                format!(
                    "\"{}\" is {} thick, thinner than the {} is made for: it needs a door at least {} ({} mm) thick. Use thicker stock or another hinge.",
                    panel.name,
                    len(t),
                    item.name,
                    len(min),
                    (min * 25.4).round()
                ),
                &panel.id,
            ));
        }
    }
}

/// Hinge borings too close to the door's edges: a cup whose rim is outside the boring distance the
/// hinge allows (`boringMin`..`boringMax` from the hinge edge), or any cup or screw pilot that
/// comes within `BORE_EDGE_MIN` of another edge (a door too short or too narrow for the hinge).
fn hinge_bore_edge(spec: &Spec, borings: &[crate::movables::Boring], issues: &mut Vec<LintIssue>) {
    use crate::movables::BoringKind;
    let mut flagged: HashSet<&str> = HashSet::new();
    for boring in borings {
        if flagged.contains(boring.movable_id.as_str()) {
            continue;
        }
        let Some(panel) = spec.part(&boring.part_id) else {
            continue;
        };
        let Some(Movable::Door { hinge_edge, .. }) = spec.movables().iter().find(|m| m.id() == boring.movable_id)
        else {
            continue;
        };
        let item = crate::hardware::find(&boring.item);
        let num = |key: &str| item.and_then(|i| i.model.get(key)).and_then(serde_json::Value::as_f64);
        let (h, r) = (&boring.hole, boring.hole.diameter / 2.0);
        // Rim to each edge of the panel, named as the spec names them.
        let edges = [
            (Edge::W0, h.x - r),
            (Edge::W1, panel.size.l - h.x - r),
            (Edge::L0, h.y - r),
            (Edge::L1, panel.size.w - h.y - r),
        ];
        let what = match boring.kind {
            BoringKind::Cup => "hinge cup",
            BoringKind::Pilot => "hinge screw hole",
        };
        let mut problem = None;
        for (edge, gap) in edges {
            if edge == *hinge_edge {
                if boring.kind != BoringKind::Cup {
                    continue;
                }
                let (Some(lo), Some(hi)) = (num("boringMin"), num("boringMax")) else {
                    continue;
                };
                if gap < lo - EPS || gap > hi + EPS {
                    problem = Some(format!(
                        "its {what} rim is {} from the hinge edge, but the {} needs {} to {}",
                        len(gap.max(0.0)),
                        item.map_or("hinge", |i| i.name.as_str()),
                        len(lo),
                        len(hi)
                    ));
                    break;
                }
            } else if gap < BORE_EDGE_MIN - EPS {
                problem = Some(format!(
                    "a {what} comes {} from its {} edge, and needs at least {}. The door is too small for this hinge",
                    len(gap.max(0.0)),
                    edge.as_str(),
                    len(BORE_EDGE_MIN)
                ));
                break;
            }
        }
        if let Some(problem) = problem {
            flagged.insert(boring.movable_id.as_str());
            issues.push(LintIssue::part(
                Severity::Warn,
                "movable.hinge-bore-edge",
                format!("\"{}\": {problem}.", panel.name),
                &panel.id,
            ));
        }
    }
}

/// How far a Blum CLIP hinge's overlay screw moves the door either way: 2 mm.
const OVERLAY_ADJUST: f64 = 2.0 / 25.4;

/// The same for a generic concealed hinge, whose overlay is a nominal size: 1/8".
const OVERLAY_NOMINAL: f64 = 0.125;

/// A door on concealed hinges that does not cover the cabinet side by the overlay the hinge is
/// made for (`overlay`: 16 mm for the Blum CLIP full overlay, 0 for an inset hinge, less the
/// `gap` an inset one leaves between door and side), within its
/// adjustment: the hinge's plate and the door's cups cannot both line up.
fn hinge_overlay(spec: &Spec, issues: &mut Vec<LintIssue>) {
    for movable in spec.movables() {
        let Movable::Door {
            panel_part_id,
            hinge_edge,
            hinge,
            style,
            part_ids,
            ..
        } = movable
        else {
            continue;
        };
        let Some(item) = crate::movables::door_hinge(hinge.as_deref(), *style) else {
            continue;
        };
        let give = if item.model.contains_key("asset") {
            OVERLAY_ADJUST
        } else {
            OVERLAY_NOMINAL
        };
        let size = |key: &str| item.model.get(key).and_then(serde_json::Value::as_f64);
        let Some(want) = size("overlay").map(|o| o - size("gap").unwrap_or(0.0)) else {
            continue;
        };
        let Some(panel) = spec.part(panel_part_id) else {
            continue;
        };
        let t = thickness(spec, panel);
        let [ax, ay, az] = local_axes_world(panel);
        let (l, w) = (panel.size.l, panel.size.w);
        // The middle of the hinge edge on the back face, and the way into the door from it.
        let (local, inward_local) = match hinge_edge {
            Edge::W0 => ([-l / 2.0, 0.0, -t / 2.0], [1.0, 0.0, 0.0]),
            Edge::W1 => ([l / 2.0, 0.0, -t / 2.0], [-1.0, 0.0, 0.0]),
            Edge::L0 => ([0.0, -w / 2.0, -t / 2.0], [0.0, 1.0, 0.0]),
            Edge::L1 => ([0.0, w / 2.0, -t / 2.0], [0.0, -1.0, 0.0]),
        };
        let world = |v: [f64; 3], origin: bool| -> Vec3 {
            let mut out = if origin { panel.transform.pos } else { [0.0; 3] };
            for (i, o) in out.iter_mut().enumerate() {
                *o += ax[i] * v[0] + ay[i] * v[1] + az[i] * v[2];
            }
            out
        };
        let edge = world(local, true);
        let inward = world(inward_local, false);
        // Just behind the back face at the hinge edge: the side the hinge's plate screws to.
        let probe: Vec3 = std::array::from_fn(|i| edge[i] - az[i] * 0.1);
        let side = spec
            .parts
            .iter()
            .filter(|p| !part_ids.contains(&p.id))
            .map(|p| (p, aabb(spec, p)))
            // A panel whose face the plate can screw to, not a shelf or a rail ending at the door.
            .filter(|(_, b)| {
                let across = |axis: Vec3| (0..3).map(|i| (b.max[i] - b.min[i]) * axis[i].abs()).sum::<f64>();
                let along: Vec3 = std::array::from_fn(|i| {
                    az[(i + 1) % 3] * inward[(i + 2) % 3] - az[(i + 2) % 3] * inward[(i + 1) % 3]
                });
                across(inward) < across(az) && across(inward) < across(along)
            })
            .map(|(p, b)| {
                let gap: f64 = (0..3)
                    .map(|i| (b.min[i] - probe[i]).max(0.0).max(probe[i] - b.max[i]).powi(2))
                    .sum::<f64>()
                    .sqrt();
                (p, b, gap)
            })
            .filter(|(_, _, gap)| *gap <= HARDWARE_REACH)
            .min_by(|a, b| a.2.total_cmp(&b.2));
        let Some((side, b, _)) = side else { continue };
        // Its face toward the box, measured from the door's hinge edge along the way in.
        let mut overlay = f64::NEG_INFINITY;
        for corner in 0..8 {
            let c = [
                if corner & 1 == 0 { b.min[0] } else { b.max[0] },
                if corner & 2 == 0 { b.min[1] } else { b.max[1] },
                if corner & 4 == 0 { b.min[2] } else { b.max[2] },
            ];
            overlay = overlay.max((0..3).map(|i| (c[i] - edge[i]) * inward[i]).sum());
        }
        if (overlay - want).abs() <= give + EPS {
            continue;
        }
        // Both inside the opening: what is wrong is the gap.
        let gap_off = overlay <= 0.0 && want < 0.0;
        let covers = if gap_off {
            format!("leaves a {} gap", len(-overlay))
        } else if overlay <= 0.0 {
            "sits inside the opening".to_owned()
        } else {
            format!("covers {} of it", len(overlay))
        };
        let made_for = if gap_off {
            format!(
                "a gap of {} ({:.1} mm), give or take {} mm",
                len(-want),
                -want * 25.4,
                (give * 25.4).round()
            )
        } else if want <= 0.0 {
            "a door inside the opening".to_owned()
        } else {
            format!(
                "a door covering {} ({} mm) of the side, give or take {} mm",
                len(want),
                (want * 25.4).round(),
                (give * 25.4).round()
            )
        };
        issues.push(LintIssue::part(
            Severity::Warn,
            "movable.hinge-overlay",
            format!(
                "\"{}\" {covers} beside \"{}\", but the {} is made for {made_for}: its cups and plate won't line up. Size the door to suit or pick another hinge.",
                panel.name, side.name, item.name,
            ),
            &panel.id,
        ));
    }
}

/// What the imported models of one design should come to at most, in bytes.
pub const MODELS_MAX_BYTES: u64 = 25_000_000;

/// How closely a drawer box has to match the width its slides call for.
const SLIDE_FIT_TOL: f64 = 1.0 / 32.0;

/// Hardware that changes the woodwork: a concealed hinge's cup has to fit in the door's
/// thickness, and a drawer box has to leave its slides exactly their clearance each side.
pub(super) fn hardware_fit(spec: &Spec, issues: &mut Vec<LintIssue>) {
    use crate::movables::{BoringKind, CUP_FLOOR, derived_borings};

    // One finding per door, however many hinges it carries.
    let mut bored: HashSet<&str> = HashSet::new();
    let borings = derived_borings(spec);
    hinge_door_thin(spec, &mut bored, issues);
    hinge_bore_edge(spec, &borings, issues);
    hinge_overlay(spec, issues);
    for boring in &borings {
        if boring.kind != BoringKind::Cup {
            continue;
        }
        let Some(panel) = spec.part(&boring.part_id) else {
            continue;
        };
        let Some(depth) = boring.hole.depth else { continue };
        let panel_thickness = thickness(spec, panel);
        if panel_thickness - depth < CUP_FLOOR - EPS && bored.insert(boring.movable_id.as_str()) {
            let hinge = crate::hardware::find(&boring.item).map_or("Its hinge", |i| i.name.as_str());
            issues.push(LintIssue::part(
                Severity::Warn,
                "movable.hinge-cup-deep",
                format!(
                    "\"{}\" is {} thick, too thin for its hinge cups: {hinge} bores {} deep and needs at least {} of door. Use thicker stock or a surface-mounted hinge.",
                    panel.name,
                    len(panel_thickness),
                    len(depth),
                    len(depth + CUP_FLOOR)),
                &panel.id,
            ));
        }
    }

    for movable in spec.movables() {
        let Movable::Drawer {
            part_ids,
            front_part_id,
            slide,
            ..
        } = movable
        else {
            continue;
        };
        let item = crate::hardware::find(slide.as_deref().unwrap_or(crate::hardware::DEFAULT_SLIDE));
        let Some(item) = item else { continue };
        // Only side-mount slides take their room beside the box.
        if item.model.get("mount").and_then(|m| m.as_str()) != Some("side") {
            continue;
        }
        let Some(clearance) = item.model.get("thickness").and_then(serde_json::Value::as_f64) else {
            continue;
        };
        let Some(front) = spec.part(front_part_id) else {
            continue;
        };

        // The drawer runs along its front's normal; its slides sit either side of the box, on
        // the horizontal axis square to that. A tilted or upward-opening front has no such axis.
        let normal = local_axes_world(front)[2];
        let depth_axis = if normal[0].abs() > 0.999 {
            0
        } else if normal[2].abs() > 0.999 {
            2
        } else {
            continue;
        };
        let side_axis = 2 - depth_axis;

        // A front with a bottom hung behind it is a sketch, not a box: there are no sides for
        // slides to mount on yet, so there is nothing to measure.
        let box_parts: Vec<&Part> = part_ids
            .iter()
            .filter(|id| *id != front_part_id)
            .filter_map(|id| spec.part(id))
            .collect();
        if box_parts.len() < 3 {
            continue;
        }
        let mut box_bounds = Aabb::EMPTY;
        for part in &box_parts {
            box_bounds.union(&aabb(spec, part));
        }

        // The opening's walls: the nearest fixed parts beside the box that overlap it in height
        // and depth.
        let (mut left, mut right) = (f64::NEG_INFINITY, f64::INFINITY);
        for other in spec.parts.iter().filter(|p| !part_ids.contains(&p.id)) {
            let b = aabb(spec, other);
            let overlaps = |axis: usize| {
                b.min[axis] < box_bounds.max[axis] - TOUCH_TOL && b.max[axis] > box_bounds.min[axis] + TOUCH_TOL
            };
            if !overlaps(1) || !overlaps(depth_axis) {
                continue;
            }
            let mid = (box_bounds.min[side_axis] + box_bounds.max[side_axis]) / 2.0;
            if b.max[side_axis] <= mid {
                left = left.max(b.max[side_axis]);
            } else if b.min[side_axis] >= mid {
                right = right.min(b.min[side_axis]);
            }
        }
        if !left.is_finite() || !right.is_finite() {
            continue;
        }

        let label = movable.name().unwrap_or(movable.id());
        let opening = right - left;
        let width = box_bounds.max[side_axis] - box_bounds.min[side_axis];
        let wanted = opening - 2.0 * clearance;
        let (gap_a, gap_b) = (box_bounds.min[side_axis] - left, right - box_bounds.max[side_axis]);
        let message = if (width - wanted).abs() > SLIDE_FIT_TOL {
            let fix = if wanted > 0.0 {
                format!("make the box {} wide", len(wanted))
            } else {
                "the opening is too narrow for these slides".to_string()
            };
            Some(format!(
                "Drawer \"{label}\" has a {} wide box in a {} opening. {} need {} each side: {fix}.",
                len(width),
                len(opening),
                item.name,
                len(clearance)
            ))
        } else if (gap_a - clearance).abs() > SLIDE_FIT_TOL || (gap_b - clearance).abs() > SLIDE_FIT_TOL {
            Some(format!(
                "Drawer \"{label}\" is off-centre in its opening: {} on one side and {} on the other. {} need {} each side.",
                len(gap_a),
                len(gap_b),
                item.name,
                len(clearance)
            ))
        } else {
            None
        };
        if let Some(message) = message {
            issues.push(LintIssue::part(
                Severity::Warn,
                "movable.slide-clearance",
                message,
                front_part_id,
            ));
        }
    }
}

/// How much room a drawer box needs over and under it to slide without rubbing.
const DRAWER_RUB_CLEARANCE: f64 = 1.0 / 8.0;

/// A drawer box that touches the case above or below it rubs every time it opens.
pub(super) fn drawer_rub(spec: &Spec, issues: &mut Vec<LintIssue>) {
    for movable in spec.movables() {
        let Movable::Drawer {
            part_ids,
            front_part_id,
            ..
        } = movable
        else {
            continue;
        };
        let box_parts: Vec<Aabb> = part_ids
            .iter()
            .filter(|id| *id != front_part_id)
            .filter_map(|id| spec.part(id))
            .map(|p| aabb(spec, p))
            .collect();
        // A front with a bottom hung behind it is a sketch, not a box.
        if box_parts.len() < 3 {
            continue;
        }
        // The tightest gap under the box and over it, with the part that makes it. A part that
        // reaches into the box is a pierce, reported as one.
        let mut tightest: [Option<(f64, &Part)>; 2] = [None, None];
        for other in spec.parts.iter().filter(|p| !part_ids.contains(&p.id)) {
            let b = aabb(spec, other);
            for a in &box_parts {
                let beside =
                    |axis: usize| b.min[axis] < a.max[axis] - TOUCH_TOL && b.max[axis] > a.min[axis] + TOUCH_TOL;
                if !beside(0) || !beside(2) {
                    continue;
                }
                for (side, gap) in [a.min[1] - b.max[1], b.min[1] - a.max[1]].into_iter().enumerate() {
                    if gap >= -TOUCH_TOL && tightest[side].is_none_or(|(least, _)| gap < least) {
                        tightest[side] = Some((gap, other));
                    }
                }
            }
        }
        for (side, found) in ["under", "over"].into_iter().zip(tightest) {
            let Some((gap, other)) = found else { continue };
            if gap >= DRAWER_RUB_CLEARANCE - EPS {
                continue;
            }
            issues.push(LintIssue::part(
                Severity::Warn,
                "movable.drawer-rub",
                format!(
                    "Drawer \"{}\" has {} {side} its box, against \"{}\", so it rubs. Leave at least {}.",
                    movable.name().unwrap_or(movable.id()),
                    if gap < 1.0 / 64.0 {
                        "no room".to_string()
                    } else {
                        format!("only {}", len(gap))
                    },
                    other.name,
                    len(DRAWER_RUB_CLEARANCE)
                ),
                front_part_id,
            ));
        }
    }
}

/// A lid with nothing to hold it open falls shut on whoever is reaching in. A door is a lid when
/// its panel lies flat, or stands up with its hinge edge along the top (a flip-up door). Any lid
/// stay mounted on the lid or on a part within the stay's reach of it counts.
pub(super) fn lid_stays(spec: &Spec, issues: &mut Vec<LintIssue>) {
    let stays: Vec<(&Part, f64)> = spec
        .hardware
        .iter()
        .flatten()
        .filter_map(|mount| {
            let item = crate::hardware::find(&mount.item)?;
            if item.model.get("shape").and_then(|s| s.as_str()) != Some("lidStay") {
                return None;
            }
            let reach = item
                .model
                .get("length")
                .and_then(serde_json::Value::as_f64)
                .unwrap_or(0.0);
            Some((spec.part(&mount.part_id)?, reach))
        })
        .collect();

    for movable in spec.movables() {
        let Movable::Door {
            panel_part_id,
            hinge_edge,
            ..
        } = movable
        else {
            continue;
        };
        let Some(panel) = spec.part(panel_part_id) else {
            continue;
        };
        let [ax, ay, az] = local_axes_world(panel);
        let toward_hinge = match hinge_edge {
            crate::spec::Edge::L0 => ay.map(|v| -v),
            crate::spec::Edge::L1 => ay,
            crate::spec::Edge::W0 => ax.map(|v| -v),
            crate::spec::Edge::W1 => ax,
        };
        let lies_flat = az[1].abs() > 0.999;
        let hinged_at_top = toward_hinge[1] > 0.999;
        if !lies_flat && !hinged_at_top {
            continue;
        }

        let lid = aabb(spec, panel);
        let held = stays.iter().any(|(host, reach)| {
            if host.id == panel.id {
                return true;
            }
            let b = aabb(spec, host);
            (0..3).all(|axis| b.min[axis] <= lid.max[axis] + reach && b.max[axis] >= lid.min[axis] - reach)
        });
        if !held {
            let label = movable.name().unwrap_or(movable.id());
            issues.push(LintIssue::part(
                Severity::Warn,
                "movable.lid-stay",
                format!(
                    "\"{label}\" opens upward with nothing to hold it open, so it can drop shut on someone's hands. Add a lid stay (Hardware, Lids) on the side beside it."
                ),
                &panel.id,
            ));
        }
    }
}

/// A leaf's folding brackets: a named one has to be a folding bracket, and its arm has to carry
/// most of the leaf without poking out past the free edge.
pub(super) fn leaf_supports(spec: &Spec, issues: &mut Vec<LintIssue>) {
    use crate::movables::{leaf_depth, leaf_support_for};
    for movable in spec.movables() {
        let Movable::Leaf {
            leaf_part_id,
            hinge_edge,
            support,
            ..
        } = movable
        else {
            continue;
        };
        let Some(leaf) = spec.part(leaf_part_id) else { continue };
        let label = movable.name().unwrap_or(movable.id());
        let depth = leaf_depth(leaf, *hinge_edge);
        let item = match support.as_deref() {
            Some(id) => match crate::hardware::find(id) {
                Some(item) if item.model.get("shape").and_then(|s| s.as_str()) == Some("foldingBracket") => item,
                _ => {
                    issues.push(LintIssue::part(
                        Severity::Warn,
                        "movable.leaf-support",
                        format!(
                            "\"{label}\" is held up by \"{id}\", which is not a folding bracket. Pick one from Hardware, Brackets & plates."
                        ),
                        &leaf.id,
                    ));
                    continue;
                }
            },
            None => match leaf_support_for(depth) {
                Some(item) => item,
                None => continue,
            },
        };
        let Some(arm) = item.model.get("arm").and_then(serde_json::Value::as_f64) else {
            continue;
        };
        let problem = if arm > depth + TOUCH_TOL {
            Some(format!(
                "its {} brackets reach past the {}-deep leaf's edge. Use a shorter bracket or a deeper leaf.",
                len(arm),
                len(depth)
            ))
        } else if arm < depth * 0.5 {
            Some(format!(
                "its {} brackets reach less than halfway under the {}-deep leaf, so the outer edge will sag. Use a longer bracket.",
                len(arm),
                len(depth)
            ))
        } else {
            None
        };
        if let Some(problem) = problem {
            issues.push(LintIssue::part(
                Severity::Warn,
                "movable.leaf-support",
                format!("\"{label}\": {problem}"),
                &leaf.id,
            ));
        }
    }
}

/// Undermount slides run under the drawer box, in a recess between the bottom and the lower
/// edges of the sides. A bottom set lower than the slide's height leaves them nowhere to go.
pub(super) fn undermount_recess(spec: &Spec, issues: &mut Vec<LintIssue>) {
    for movable in spec.movables() {
        let Movable::Drawer {
            part_ids,
            front_part_id,
            slide,
            ..
        } = movable
        else {
            continue;
        };
        let Some(item) = slide.as_deref().and_then(crate::hardware::find) else {
            continue;
        };
        if item.model.get("mount").and_then(|m| m.as_str()) != Some("under") {
            continue;
        }
        let Some(recess) = item.model.get("height").and_then(serde_json::Value::as_f64) else {
            continue;
        };
        let box_parts: Vec<&Part> = part_ids
            .iter()
            .filter(|id| *id != front_part_id)
            .filter_map(|id| spec.part(id))
            .collect();
        if box_parts.len() < 3 {
            continue;
        }
        // The bottom is the box part lying flat; everything else stands up around it.
        let (flat, standing): (Vec<&Part>, Vec<&Part>) = box_parts
            .into_iter()
            .partition(|p| local_axes_world(p)[2][1].abs() > 0.999);
        let [bottom] = flat.as_slice() else { continue };
        if standing.is_empty() {
            continue;
        }
        let lowest_side = standing
            .iter()
            .map(|p| aabb(spec, p).min[1])
            .fold(f64::INFINITY, f64::min);
        let clear = aabb(spec, bottom).min[1] - lowest_side;
        if clear < recess - SLIDE_FIT_TOL {
            let label = movable.name().unwrap_or(movable.id());
            issues.push(LintIssue::part(
                Severity::Warn,
                "movable.undermount-recess",
                format!(
                    "Drawer \"{label}\" has {} under its bottom. {} need {} clear between the bottom and the lower edge of the sides: raise the bottom {}.",
                    len(clear.max(0.0)),
                    item.name,
                    len(recess),
                    len(recess - clear.max(0.0))),
                &bottom.id,
            ));
        }
    }
}
