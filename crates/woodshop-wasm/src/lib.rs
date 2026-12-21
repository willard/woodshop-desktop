//! WebAssembly facade over `woodshop-core`, so the webview runs the exact domain code the native
//! side does — synchronously, with no IPC hop in the editor's per-edit loop.
//!
//! Every value crosses as plain JSON-compatible JS (objects, not `Map`s). Names are camelCase to
//! match the TypeScript modules they replace.

use serde::Serialize;
use serde::de::DeserializeOwned;
use wasm_bindgen::prelude::*;
use woodshop_core::cutlist::{self, CutList, CutListConfig};
use woodshop_core::geometry::{self, outline};
use woodshop_core::spec::{self, Curve, Notch, Op, Part, Spec};
use woodshop_core::{fasteners, hardware, lint, units};

type JsResult<T> = Result<T, JsError>;

fn to_js<T: Serialize>(value: &T) -> JsResult<JsValue> {
    value
        .serialize(&serde_wasm_bindgen::Serializer::json_compatible())
        .map_err(|e| JsError::new(&e.to_string()))
}

fn from_js<T: DeserializeOwned>(value: JsValue) -> JsResult<T> {
    serde_wasm_bindgen::from_value(value).map_err(|e| JsError::new(&e.to_string()))
}

fn json_from_js(value: JsValue) -> JsResult<serde_json::Value> {
    from_js(value)
}

/// A spec already parsed by [`parse_spec`] — trusted, so only typed, not re-validated.
fn spec_from_js(value: JsValue) -> JsResult<Spec> {
    from_js(value)
}

// ---------------------------------------------------------------------------------------------
// Spec layer

#[wasm_bindgen(js_name = currentSpecVersion)]
pub fn current_spec_version() -> String {
    spec::CURRENT_SPEC_VERSION.into()
}

#[cfg(feature = "validate")]
#[wasm_bindgen(js_name = specSchemaJson)]
pub fn spec_schema_json() -> String {
    spec::validate::SCHEMA_JSON.into()
}

/// Migrate → validate → fill defaults. Throws with every validation message joined.
#[wasm_bindgen(js_name = parseSpec)]
pub fn parse_spec(input: JsValue) -> JsResult<JsValue> {
    let spec = spec::parse(json_from_js(input)?).map_err(|e| JsError::new(&e.to_string()))?;
    to_js(&spec::to_value(&spec))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase", tag = "status")]
enum SafeParse {
    Ok { data: serde_json::Value },
    Err { messages: Vec<String> },
}

/// Non-throwing [`parse_spec`]: `{status: "ok", data}` or `{status: "err", messages}`.
#[wasm_bindgen(js_name = safeParseSpec)]
pub fn safe_parse_spec(input: JsValue) -> JsResult<JsValue> {
    let result = match json_from_js(input).map_err(|e| vec![format!("{e:?}")]) {
        Err(messages) => SafeParse::Err { messages },
        Ok(raw) => match spec::parse(raw) {
            Ok(s) => SafeParse::Ok {
                data: spec::to_value(&s),
            },
            Err(e) => SafeParse::Err { messages: e.messages() },
        },
    };
    to_js(&result)
}

#[wasm_bindgen(js_name = migrateToLatest)]
pub fn migrate_to_latest(input: JsValue) -> JsResult<JsValue> {
    let migrated = spec::migrate_to_latest(json_from_js(input)?).map_err(|e| JsError::new(&e.to_string()))?;
    to_js(&migrated)
}

/// Schema errors as readable messages; empty when valid.
#[cfg(feature = "validate")]
#[wasm_bindgen(js_name = validateSpec)]
pub fn validate_spec(input: JsValue) -> JsResult<Vec<String>> {
    Ok(spec::validate::validate(&json_from_js(input)?)
        .err()
        .unwrap_or_default())
}

#[wasm_bindgen(js_name = starterSpec)]
pub fn starter_spec(name: &str, options: JsValue) -> JsResult<JsValue> {
    let opts: spec::starter::StarterOptions = if options.is_undefined() || options.is_null() {
        Default::default()
    } else {
        from_js(options)?
    };
    let mut s = spec::starter::minimal(name, &opts);
    spec::fill_defaults(&mut s);
    to_js(&spec::to_value(&s))
}

/// The design checks. `units` ("fraction", "decimal" or "metric") sets how lengths in the
/// messages are written; without it they are decimal inches.
#[wasm_bindgen(js_name = lintSpec)]
pub fn lint_spec(spec: JsValue, units: Option<String>) -> JsResult<JsValue> {
    let spec = spec_from_js(spec)?;
    to_js(&match units {
        Some(u) => lint::lint_in(&spec, units_of(&u)),
        None => lint::lint(&spec),
    })
}

#[wasm_bindgen(js_name = duplicatePlacements)]
pub fn duplicate_placements(spec: JsValue) -> JsResult<JsValue> {
    to_js(&lint::duplicate_placements(&spec_from_js(spec)?))
}

// ---------------------------------------------------------------------------------------------
// Geometry

#[wasm_bindgen(js_name = overallSize)]
pub fn overall_size(spec: JsValue) -> JsResult<JsValue> {
    to_js(&geometry::overall_size(&spec_from_js(spec)?))
}

#[wasm_bindgen(js_name = buildOutline)]
pub fn build_outline(l: f64, w: f64, curves: JsValue, notches: JsValue) -> JsResult<JsValue> {
    // The editor passes whole ops; accept them as ops and keep the curve/notch payloads.
    let curves: Vec<Op> = from_js(curves)?;
    let notches: Vec<Op> = if notches.is_undefined() {
        Vec::new()
    } else {
        from_js(notches)?
    };
    let curves: Vec<Curve> = curves
        .into_iter()
        .filter_map(|o| if let Op::Curve(c) = o { Some(c) } else { None })
        .collect();
    let notches: Vec<Notch> = notches
        .into_iter()
        .filter_map(|o| if let Op::Notch(n) = o { Some(n) } else { None })
        .collect();
    to_js(&outline::build(l, w, &curves, &notches))
}

#[wasm_bindgen(js_name = outlineForPart)]
pub fn outline_for_part(part: JsValue) -> JsResult<JsValue> {
    let part: Part = from_js(part)?;
    to_js(&outline::for_part(&part))
}

#[wasm_bindgen(js_name = outlineSvg)]
pub fn outline_svg(
    part: JsValue,
    thickness: f64,
    material_name: &str,
    notes: Vec<String>,
    units: Option<String>,
) -> JsResult<String> {
    let part: Part = from_js(part)?;
    let units = units_of(units.as_deref().unwrap_or("fraction"));
    Ok(geometry::outline_svg::render_in(
        &part,
        thickness,
        material_name,
        &notes,
        units,
    ))
}

/// A part's world box as cut (`geometry::world_aabb`): a tapered, curved or notched part's box
/// is what is left once it is cut, as the design checks measure it. `[min, max]`.
#[wasm_bindgen(js_name = worldAabb)]
pub fn world_aabb(part: JsValue, thickness: f64) -> JsResult<Vec<f64>> {
    let part: Part = from_js(part)?;
    let b = geometry::world_aabb(&part, thickness);
    Ok(vec![b.min[0], b.min[1], b.min[2], b.max[0], b.max[1], b.max[2]])
}

/// A new design from a few sizes (`woodshop-core::quickbuild`): `{ kind, width, height, depth,
/// shelves?, back?, apron? }`. Throws what is wrong with the sizes, in words.
#[wasm_bindgen(js_name = quickBuild)]
pub fn quick_build(input: JsValue, name: &str) -> JsResult<JsValue> {
    let build: woodshop_core::quickbuild::QuickBuild = from_js(input)?;
    let spec = build.build(name).map_err(|e| JsError::new(&e))?;
    to_js(&spec)
}

/// The design at new overall sizes by its stretch planes (`woodshop-core::resize`): `{ width?,
/// depth?, height? }` in inches. Throws what stops it, in words, with lengths in `units`.
#[wasm_bindgen(js_name = resizeSpec)]
pub fn resize_spec(spec: JsValue, to: JsValue, units: Option<String>) -> JsResult<JsValue> {
    let spec = spec_from_js(spec)?;
    let to: woodshop_core::resize::ResizeTo = from_js(to)?;
    let units = units_of(units.as_deref().unwrap_or("fraction"));
    let resized = woodshop_core::resize::resize(&spec, &to, units).map_err(|e| JsError::new(&e))?;
    to_js(&resized)
}

/// The whole piece from the front, side or top as an SVG drawing with its sizes, in `units`.
#[wasm_bindgen(js_name = elevationSvg)]
pub fn elevation_svg(spec: JsValue, view: &str, units: Option<String>) -> JsResult<String> {
    let spec = spec_from_js(spec)?;
    let view = geometry::elevation::View::parse(view)
        .ok_or_else(|| JsError::new(&format!("No \"{view}\" view: front, side or top.")))?;
    let units = units_of(units.as_deref().unwrap_or("fraction"));
    Ok(geometry::elevation::elevation_svg(&spec, view, units))
}

/// Every part laid flat as an R12 DXF for CNC: outlines, holes and channels on layers named by
/// operation and depth. Millimetres for `metric`, inches otherwise.
#[wasm_bindgen(js_name = specDxf)]
pub fn spec_dxf(spec: JsValue, units: Option<String>) -> JsResult<String> {
    let spec = spec_from_js(spec)?;
    let units = units_of(units.as_deref().unwrap_or("fraction"));
    Ok(geometry::dxf::spec_dxf(&spec, units))
}

#[wasm_bindgen(js_name = fastenerSegments)]
pub fn fastener_segments(part: JsValue, thickness: f64, op: JsValue) -> JsResult<JsValue> {
    let part: Part = from_js(part)?;
    let segments = match from_js::<Op>(op)? {
        Op::PocketHoles(p) => fasteners::pocket_segments(&part, thickness, &p),
        Op::Screws(s) => fasteners::screw_segments(&part, thickness, &s),
        _ => Vec::new(),
    };
    to_js(&segments)
}

// ---------------------------------------------------------------------------------------------
// Fastener tables

/// Whether a board `span` across the drilled edge has room for a pocket in `thickness` stock.
#[wasm_bindgen(js_name = pocketFits)]
pub fn pocket_fits(span: f64, thickness: f64) -> bool {
    fasteners::pocket_fits(span, thickness)
}

#[wasm_bindgen(js_name = woodScrewLength)]
pub fn wood_screw_length(host: f64, mate: f64) -> f64 {
    fasteners::wood_screw_length(host, mate)
}

#[wasm_bindgen(js_name = pocketScrewLength)]
pub fn pocket_screw_length(host: f64, mate: Option<f64>) -> f64 {
    fasteners::pocket_screw_length(host, mate)
}

#[wasm_bindgen(js_name = pocketScrewThread)]
pub fn pocket_screw_thread(mate: JsValue) -> JsResult<String> {
    let mate: Option<spec::Material> = if mate.is_undefined() || mate.is_null() {
        None
    } else {
        Some(from_js(mate)?)
    };
    Ok(match fasteners::pocket_screw_thread(mate.as_ref()) {
        spec::Thread::Coarse => "coarse".into(),
        spec::Thread::Fine => "fine".into(),
    })
}

#[wasm_bindgen(js_name = screwGauge)]
pub fn screw_gauge(mate_thickness: f64) -> String {
    fasteners::screw_gauge(mate_thickness).as_str().into()
}

// ---------------------------------------------------------------------------------------------
// Cut list

#[wasm_bindgen(js_name = computeCutList)]
pub fn compute_cut_list(spec: JsValue, config: JsValue) -> JsResult<JsValue> {
    let config: CutListConfig = if config.is_undefined() || config.is_null() {
        CutListConfig::default()
    } else {
        from_js(config)?
    };
    to_js(&cutlist::compute_cut_list(&spec_from_js(spec)?, config))
}

/// One shopping list for several designs (specs already parsed by [`parse_spec`]); `have`, when
/// given, is what each design already has (`[{ materials, hardware }]`), left off the list.
#[wasm_bindgen(js_name = shoppingList)]
pub fn shopping_list(specs: JsValue, config: JsValue, have: JsValue) -> JsResult<JsValue> {
    let config: CutListConfig = if config.is_undefined() || config.is_null() {
        CutListConfig::default()
    } else {
        from_js(config)?
    };
    let specs: Vec<Spec> = from_js(specs)?;
    let refs: Vec<&Spec> = specs.iter().collect();
    let have: Vec<cutlist::Have> = if have.is_undefined() || have.is_null() {
        Vec::new()
    } else {
        from_js(have)?
    };
    to_js(&cutlist::shopping_list_having(&refs, &config, &have))
}

#[wasm_bindgen(js_name = groupCutList)]
pub fn group_cut_list(cut_list: JsValue) -> JsResult<JsValue> {
    let cut_list: CutList = from_js(cut_list)?;
    to_js(&cutlist::group_cut_list(&cut_list))
}

#[wasm_bindgen(js_name = groupLabel)]
pub fn group_label(names: Vec<String>) -> String {
    let refs: Vec<&str> = names.iter().map(String::as_str).collect();
    if refs.is_empty() {
        String::new()
    } else {
        cutlist::grouping::group_label(&refs)
    }
}

#[wasm_bindgen(js_name = computeHardware)]
pub fn compute_hardware(spec: JsValue) -> JsResult<JsValue> {
    to_js(&cutlist::compute_hardware(&spec_from_js(spec)?))
}

/// The hardware catalog: categories and every item with its dimensions and 3D model parameters.
#[wasm_bindgen(js_name = hardwareCatalog)]
pub fn hardware_catalog() -> JsResult<JsValue> {
    to_js(hardware::catalog())
}

/// Where a mounted piece sits in its part's local frame: point, outward normal, long-axis direction.
#[wasm_bindgen(js_name = hardwareMountFrame)]
pub fn hardware_mount_frame(part: JsValue, thickness: f64, mount: JsValue) -> JsResult<JsValue> {
    let part: Part = from_js(part)?;
    let mount: spec::HardwareMount = from_js(mount)?;
    to_js(&hardware::mount_frame(&part, thickness, &mount))
}

/// Where each hinge sits along a hinge edge this long, from the edge's middle, in inches.
#[wasm_bindgen(js_name = hingeOffsets)]
pub fn hinge_offsets(hinge_edge_length: f64) -> Vec<f64> {
    woodshop_core::movables::hinge_offsets(hinge_edge_length)
}

/// Holes the chosen door hardware needs (concealed-hinge cups), derived from the movables and
/// never stored in `part.ops`: `[{ partId, movableId, item, hole }]`.
#[wasm_bindgen(js_name = derivedBorings)]
pub fn derived_borings(spec: JsValue) -> JsResult<JsValue> {
    to_js(&woodshop_core::movables::derived_borings(&spec_from_js(spec)?))
}

#[wasm_bindgen(js_name = stockAdvice)]
pub fn stock_advice(cut_list: JsValue, spec: JsValue) -> JsResult<JsValue> {
    let cut_list: CutList = from_js(cut_list)?;
    to_js(&cutlist::stock_advice(&cut_list, &spec_from_js(spec)?))
}

/// The order to put the design together, as printed on the PDF plan: `[{ heading, lines,
/// partIds, pieces, hardware, check? }]`, sized in `units` (inches when left out).
#[wasm_bindgen(js_name = assemblyOrder)]
pub fn assembly_order(spec: JsValue, units: Option<String>) -> JsResult<JsValue> {
    let units = units_of(units.as_deref().unwrap_or("fraction"));
    to_js(&woodshop_core::assembly::assembly_order_in(&spec_from_js(spec)?, units))
}

/// Each joint a part takes part in, in the assembly steps' words: `string[]`.
#[wasm_bindgen(js_name = partJoints)]
pub fn part_joints(spec: JsValue, part_id: &str) -> JsResult<JsValue> {
    to_js(&woodshop_core::assembly::part_joints(&spec_from_js(spec)?, part_id))
}

/// The tools the design needs, required ones first: `[{ name, required, usedFor, detail? }]`.
#[wasm_bindgen(js_name = tools)]
pub fn tools(spec: JsValue, units: &str) -> JsResult<JsValue> {
    to_js(&woodshop_core::tools::tools(&spec_from_js(spec)?, units_of(units)))
}

/// The required tools named on a template card: all but the tape measure and clamps.
#[wasm_bindgen(js_name = cardTools)]
pub fn card_tools(spec: JsValue) -> JsResult<JsValue> {
    to_js(&woodshop_core::tools::card_tools(&spec_from_js(spec)?))
}

/// What the build takes: `{ hours, cuts, joints, toolCount, needsRouter }`.
#[wasm_bindgen(js_name = effort)]
pub fn effort(spec: JsValue) -> JsResult<JsValue> {
    to_js(&woodshop_core::effort::effort(&spec_from_js(spec)?))
}

/// The design's joinery in shop words, as printed on the PDF plan: `{ setups, parts }`.
#[wasm_bindgen(js_name = joinery)]
pub fn joinery(spec: JsValue, units: &str) -> JsResult<JsValue> {
    to_js(&woodshop_core::joinery::joinery(&spec_from_js(spec)?, units_of(units)))
}

#[derive(serde::Deserialize)]
struct SheetDims {
    l: f64,
    w: f64,
}

/// Guillotine-pack loose items onto sheets (the Stock calculator, outside any spec).
#[wasm_bindgen(js_name = packGuillotine)]
pub fn pack_guillotine(items: JsValue, sheet: JsValue, kerf: f64) -> JsResult<JsValue> {
    let items: Vec<cutlist::pack::SheetItem> = from_js(items)?;
    let sheet: SheetDims = from_js(sheet)?;
    to_js(&cutlist::pack::pack_guillotine(items, sheet.l, sheet.w, kerf))
}

/// First-fit-decreasing stick cutting for loose items.
#[wasm_bindgen(js_name = packLumber)]
pub fn pack_lumber(items: JsValue, stock_length: f64, kerf: f64) -> JsResult<JsValue> {
    let items: Vec<cutlist::pack::LumberItem> = from_js(items)?;
    to_js(&cutlist::pack::pack_lumber(items, stock_length, kerf))
}

// ---------------------------------------------------------------------------------------------
// Units

#[wasm_bindgen(js_name = formatFraction)]
pub fn format_fraction(value: f64, denominator: Option<u32>) -> String {
    units::format_fraction(value, denominator.unwrap_or(units::fraction::DEFAULT_DENOMINATOR))
}

#[wasm_bindgen(js_name = parseFraction)]
pub fn parse_fraction(input: &str) -> Option<f64> {
    units::parse_fraction(input)
}

#[wasm_bindgen(js_name = parseSignedFraction)]
pub fn parse_signed_fraction(input: &str) -> Option<f64> {
    units::parse_signed_fraction(input)
}

// ---------------------------------------------------------------------------------------------
// Display units: how lengths are shown and read (fractions, decimal inches or millimetres)

fn units_of(units: &str) -> units::Units {
    match units {
        "decimal" => units::Units::Decimal,
        "metric" => units::Units::Metric,
        _ => units::Units::Fraction,
    }
}

/// One part operation in shop words (`spec::describe`), with sizes in `units`.
#[wasm_bindgen(js_name = opSummary)]
pub fn op_summary(op: JsValue, units: &str) -> JsResult<String> {
    let op: Op = from_js(op)?;
    Ok(spec::op_summary(&op, units_of(units)))
}

#[wasm_bindgen(js_name = formatLength)]
pub fn format_length(inches: f64, units: &str) -> String {
    units::format_length(inches, units_of(units))
}

#[wasm_bindgen(js_name = formatWeight)]
pub fn format_weight(pounds: f64, units: &str) -> String {
    units::format_weight(pounds, units_of(units))
}

#[wasm_bindgen(js_name = formatFinish)]
pub fn format_finish(square_feet: f64, units: &str) -> String {
    units::format_finish(square_feet, units_of(units))
}

#[wasm_bindgen(js_name = formatLengthValue)]
pub fn format_length_value(inches: f64, units: &str) -> String {
    units::format_length_value(inches, units_of(units))
}

#[wasm_bindgen(js_name = parseLength)]
pub fn parse_length(input: &str, units: &str) -> Option<f64> {
    units::parse_length(input, units_of(units))
}

#[wasm_bindgen(js_name = parseSignedLength)]
pub fn parse_signed_length(input: &str, units: &str) -> Option<f64> {
    units::parse_signed_length(input, units_of(units))
}
