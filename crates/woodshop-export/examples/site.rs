//! What the website's template pages show (Phase 8.7), worked out by the core so the site says
//! what the app says: `cargo run -p woodshop-export --example site -- <dir>`. For each template it
//! writes `<dir>/<id>.json` (the facts, sizes already in shop notation) and `<dir>/<id>.html` (the
//! 3D plan the app exports, linking `viewer.css` and `viewer.js` beside it rather than inlining
//! them). `scripts/site/build.mjs` runs it and copies the bundle from `viewer/dist`.
use serde::Serialize;
use woodshop_core::cutlist::{CutListConfig, compute_cut_list, group_cut_list};
use woodshop_core::geometry::elevation::{View, elevation_svg};
use woodshop_core::spec::{self, Author, Difficulty};
use woodshop_core::units::{Units, format_length};

const UNITS: Units = Units::Fraction;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Page {
    id: &'static str,
    name: String,
    summary: Option<String>,
    difficulty: Option<Difficulty>,
    tags: Vec<String>,
    author: Option<Author>,
    /// "32\" × 11 1/4\" × 72\"" (width × depth × height).
    overall: Option<String>,
    /// "About 5.5 hours · straight cuts · screwed joints, pocket holes · 5 tools".
    takes: String,
    /// "Width 20\" to 42\"", one per size that can change.
    resize: Vec<String>,
    notes: Option<String>,
    /// What to buy: "2 sheets of Birch Plywood 3/4\" (96\" × 48\")".
    buy: Vec<String>,
    parts: Vec<PartLine>,
    hardware: Vec<HardwareLine>,
    tools: Vec<woodshop_core::tools::Tool>,
    /// The front and side drawings with their sizes, as SVG.
    front: String,
    side: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PartLine {
    name: String,
    qty: u32,
    /// "38 1/2\" × 10 1/2\" × 3/4\"", length × width × thickness.
    size: String,
    material: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct HardwareLine {
    description: String,
    qty: u32,
}

fn len(inches: f64) -> String {
    format_length(inches, UNITS)
}

fn plural(n: usize, one: &str, many: &str) -> String {
    format!("{n} {}", if n == 1 { one } else { many })
}

fn page(summary: woodshop_core::templates::TemplateSummary) -> (Page, String) {
    let spec = woodshop_core::templates::find(summary.id).expect("a listed template opens");
    let cut = compute_cut_list(
        &spec,
        CutListConfig {
            units: UNITS,
            ..CutListConfig::default()
        },
    );
    let mut buy: Vec<String> = cut
        .sheets
        .iter()
        .filter(|s| s.sheet_count > 0)
        .map(|s| {
            format!(
                "{} of {} ({} × {})",
                plural(s.sheet_count, "sheet", "sheets"),
                s.material_name,
                len(s.sheet_size.l),
                len(s.sheet_size.w)
            )
        })
        .collect();
    for board in &cut.lumber {
        for (length, count) in board.bought() {
            buy.push(format!(
                "{} of {}, {} long",
                plural(count, "board", "boards"),
                board.material_name,
                len(length)
            ));
        }
    }
    let resize = summary
        .resize
        .as_ref()
        .map(|r| {
            [("Width", &r.width), ("Depth", &r.depth), ("Height", &r.height)]
                .into_iter()
                .filter_map(|(label, s)| s.as_ref().map(|s| format!("{label} {} to {}", len(s.min), len(s.max))))
                .collect()
        })
        .unwrap_or_default();
    let plan = woodshop_export::render_viewer_html_linked(
        &woodshop_export::ViewerInput {
            title: &spec.name,
            spec: spec::to_value(&spec),
            kerf: CutListConfig::default().kerf,
            theme: "light",
            exported_at: "",
            notes: Vec::new(),
            units: UNITS,
            ar_model: None,
            models: Vec::new(),
        },
        "viewer.css",
        "viewer.js",
    );
    let page = Page {
        id: summary.id,
        name: summary.name,
        summary: summary.summary,
        difficulty: summary.difficulty,
        tags: summary.tags,
        author: summary.author,
        overall: summary
            .overall
            .map(|o| format!("{} × {} × {}", len(o.width), len(o.depth), len(o.height))),
        takes: summary.effort.line(),
        resize,
        notes: summary.notes,
        buy,
        parts: group_cut_list(&cut)
            .into_iter()
            .flat_map(|section| {
                section.groups.into_iter().map(move |g| PartLine {
                    name: g.label,
                    qty: g.qty,
                    size: format!("{} × {} × {}", len(g.length), len(g.width), len(g.thickness)),
                    material: section.material_name.clone(),
                })
            })
            .collect(),
        hardware: cut
            .hardware
            .iter()
            .map(|h| HardwareLine {
                description: h.description.clone(),
                qty: h.qty,
            })
            .collect(),
        tools: woodshop_core::tools::tools(&spec, UNITS),
        front: elevation_svg(&spec, View::Front, UNITS),
        side: elevation_svg(&spec, View::Side, UNITS),
    };
    (page, plan)
}

fn main() {
    let dir = std::env::args().nth(1).expect("usage: site <dir>");
    std::fs::create_dir_all(&dir).expect("the folder can be made");
    let all = woodshop_core::templates::all();
    let count = all.len();
    for summary in all {
        let (page, plan) = page(summary);
        let json = serde_json::to_string(&page).expect("a page serializes");
        std::fs::write(format!("{dir}/{}.json", page.id), json).expect("writable");
        std::fs::write(format!("{dir}/{}.html", page.id), plan).expect("writable");
    }
    eprintln!("Wrote {count} template pages' facts and 3D plans to {dir}.");
}
