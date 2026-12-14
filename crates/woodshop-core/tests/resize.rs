//! Resizing a template by its stretch planes (spec 1.23): every resizable template, across a grid
//! of sizes in its range, comes out at the size asked for, as sound as it started, and back.

use std::collections::BTreeSet;

use woodshop_core::geometry::{obb_penetration, overall_size};
use woodshop_core::lint::lint;
use woodshop_core::resize::{ResizeTo, resize};
use woodshop_core::spec::{Spec, Stretch};
use woodshop_core::templates;
use woodshop_core::units::Units;

/// The issues worth comparing: code and part, so a resize that breaks a different part shows.
fn issues(spec: &Spec) -> BTreeSet<String> {
    lint(spec)
        .into_iter()
        .map(|i| format!("{} {}", i.code, i.part_id.unwrap_or_default()))
        .collect()
}

/// Pairs of parts that overlap.
fn overlaps(spec: &Spec) -> BTreeSet<(String, String)> {
    let mut out = BTreeSet::new();
    for (i, a) in spec.parts.iter().enumerate() {
        for b in &spec.parts[i + 1..] {
            let depth = obb_penetration(a, spec.thickness_of(a).unwrap(), b, spec.thickness_of(b).unwrap());
            if depth > 0.03 {
                out.insert((a.id.clone(), b.id.clone()));
            }
        }
    }
    out
}

/// The smallest, the start, the largest and two between.
fn grid(s: Option<&Stretch>, now: f64) -> Vec<Option<f64>> {
    match s {
        None => vec![None],
        Some(s) => vec![
            Some(s.min),
            Some((s.min + now) / 2.0),
            None,
            Some((now + s.max) / 2.0),
            Some(s.max),
        ],
    }
}

fn resizable() -> Vec<(&'static str, Spec)> {
    templates::all()
        .into_iter()
        .filter(|t| t.resize.is_some())
        .map(|t| (t.id, templates::find(t.id).unwrap()))
        .collect()
}

#[test]
fn the_bookshelf_bookcase_and_workbench_resize() {
    let ids: Vec<&str> = resizable().iter().map(|(id, _)| *id).collect();
    for id in ["bookshelf", "bookcase-doors", "workbench"] {
        assert!(ids.contains(&id), "{id} has no stretch planes: {ids:?}");
    }
}

#[test]
fn every_resizable_template_is_sound_across_its_range() {
    for (id, base) in resizable() {
        let planes = base.meta.as_ref().unwrap().resize.clone().unwrap();
        let start = overall_size(&base).unwrap();
        for (name, s, now) in [
            ("width", &planes.width, start.width),
            ("depth", &planes.depth, start.depth),
            ("height", &planes.height, start.height),
        ] {
            if let Some(s) = s {
                assert!(
                    s.min <= now && now <= s.max,
                    "{id}: its {name} {now} is outside {}..{}",
                    s.min,
                    s.max
                );
            }
        }
        let (base_issues, base_overlaps) = (issues(&base), overlaps(&base));
        for width in grid(planes.width.as_ref(), start.width) {
            for depth in grid(planes.depth.as_ref(), start.depth) {
                for height in grid(planes.height.as_ref(), start.height) {
                    let to = ResizeTo { width, depth, height };
                    let spec = resize(&base, &to, Units::Fraction).unwrap_or_else(|e| panic!("{id} {to:?}: {e}"));
                    let size = overall_size(&spec).unwrap();
                    for (want, got) in [(width, size.width), (depth, size.depth), (height, size.height)] {
                        if let Some(want) = want {
                            assert!((want - got).abs() < 1e-3, "{id} {to:?}: came out {size:?}");
                        }
                    }
                    let new: Vec<_> = issues(&spec).difference(&base_issues).cloned().collect();
                    assert!(new.is_empty(), "{id} {to:?}: {new:#?}");
                    let new: Vec<_> = overlaps(&spec).difference(&base_overlaps).cloned().collect();
                    assert!(new.is_empty(), "{id} {to:?}: parts overlap {new:?}");

                    // And back to where it started.
                    let back = ResizeTo {
                        width: Some(start.width),
                        depth: Some(start.depth),
                        height: Some(start.height),
                    };
                    let back = resize(&spec, &back, Units::Fraction).unwrap();
                    for (a, b) in base.parts.iter().zip(&back.parts) {
                        let moved = (0..3).any(|i| (a.transform.pos[i] - b.transform.pos[i]).abs() > 1e-6);
                        let grew = (a.size.l - b.size.l).abs() > 1e-6 || (a.size.w - b.size.w).abs() > 1e-6;
                        assert!(
                            !moved && !grew && a.ops == b.ops,
                            "{id} {to:?}: {} did not come back",
                            a.name
                        );
                    }
                }
            }
        }
    }
}
