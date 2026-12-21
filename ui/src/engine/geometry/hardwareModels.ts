/**
 * Catalog hardware as geometry (spec 1.15). Every item in the hardware catalog carries a `model`:
 * a shape name plus that shape's real dimensions in inches. The geometry is generated here from
 * those numbers, so there are no mesh files to ship or license and a new size is one catalog row.
 *
 * Convention for every shape: the origin sits on the mounting surface, +Z points away from it,
 * and the piece's long axis runs along +X. Placement is the caller's job (buildScene.ts).
 *
 * These are meant to be recognised at furniture zoom — the right overall size and silhouette (a
 * caster has a plate, a fork and a wheel) — not to reproduce a manufacturer's casting.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { HardwareModel } from '@/hardware/catalog';

type Axis = 'x' | 'y' | 'z';

/** A box of the given size centred at (x, y, z). */
function box(sx: number, sy: number, sz: number, x = 0, y = 0, z = 0): THREE.BufferGeometry {
    return new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z);
}

/** A cylinder of radius `r` and length `len` along `axis`, centred at (x, y, z). */
function cyl(r: number, len: number, axis: Axis, x = 0, y = 0, z = 0, segments = 16): THREE.BufferGeometry {
    const g = new THREE.CylinderGeometry(r, r, len, segments);
    if (axis === 'x') g.rotateZ(Math.PI / 2);
    if (axis === 'z') g.rotateX(Math.PI / 2);
    return g.translate(x, y, z);
}

/** Half a torus standing on the surface: feet at x = ±radius, crown at z = `height`. */
function arch(radius: number, tube: number, height: number): THREE.BufferGeometry {
    const g = new THREE.TorusGeometry(radius, tube, 8, 20, Math.PI);
    g.rotateX(Math.PI / 2); // the arc now rises along +Z
    g.scale(1, 1, height / (radius + tube));
    return g;
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
    // Primitives differ in whether they are indexed; merging needs them alike.
    const flat = parts.map((p) => (p.index ? p.toNonIndexed() : p));
    const merged = mergeGeometries(flat, false) ?? new THREE.BoxGeometry(0.5, 0.5, 0.5);
    for (const p of parts) p.dispose();
    for (const f of flat) f.dispose();
    return merged;
}

const num = (model: HardwareModel, key: string, fallback: number): number => {
    const v = model[key];
    return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
};

/** Sheet-metal thickness for leaves, plates and brackets. */
const PLATE = 0.08;

/** A flat outline as sheet metal: extruded PLATE thick, from the surface out (+Z). */
function plate(shape: THREE.Shape): THREE.BufferGeometry {
    return new THREE.ExtrudeGeometry(shape, { depth: PLATE, bevelEnabled: false, curveSegments: 8 });
}

/** A rectangle from (x0, y0) to (x1, y1) with its corners rounded by `r`. */
function roundedRect(x0: number, y0: number, x1: number, y1: number, r: number): THREE.Shape {
    const s = new THREE.Shape();
    s.moveTo(x0 + r, y0);
    s.lineTo(x1 - r, y0);
    s.absarc(x1 - r, y0 + r, r, -Math.PI / 2, 0, false);
    s.lineTo(x1, y1 - r);
    s.absarc(x1 - r, y1 - r, r, 0, Math.PI / 2, false);
    s.lineTo(x0 + r, y1);
    s.absarc(x0 + r, y1 - r, r, Math.PI / 2, Math.PI, false);
    s.lineTo(x0, y0 + r);
    s.absarc(x0 + r, y0 + r, r, Math.PI, Math.PI * 1.5, false);
    return s;
}

/**
 * A countersunk flat-head screw, flush with the metal at `z`: the cone sits in its countersink, so
 * only a slightly domed disc shows. `facing` is the way the head looks out from the surface.
 */
function flatHead(x: number, y: number, z: number, facing: 'z' | '-x' = 'z', r = 0.1): THREE.BufferGeometry {
    const g = new THREE.CylinderGeometry(r * 0.8, r, 0.025, 16);
    if (facing === 'z') return g.rotateX(Math.PI / 2).translate(x, y, z + 0.0125);
    return g.rotateZ(Math.PI / 2).translate(x - 0.0125, y, z);
}

/** A round hole of radius `r` at (x, y), for an outline's `holes`. */
function circle(x: number, y: number, r: number): THREE.Path {
    const p = new THREE.Path();
    p.absarc(x, y, r, 0, Math.PI * 2, true);
    return p;
}

/** A rectangular hole from (x0, y0) to (x1, y1), for an outline's `holes`. */
function rectPath(x0: number, y0: number, x1: number, y1: number): THREE.Path {
    const p = new THREE.Path();
    p.moveTo(x0, y0);
    p.lineTo(x0, y1);
    p.lineTo(x1, y1);
    p.lineTo(x1, y0);
    p.closePath();
    return p;
}

/** A slot `length` long and `width` wide, centred on (x, y) and running along y. */
function slotPath(x: number, y: number, length: number, width: number): THREE.Path {
    const r = width / 2;
    const half = length / 2 - r;
    const p = new THREE.Path();
    p.moveTo(x + r, y - half);
    p.absarc(x, y - half, r, 0, -Math.PI, true);
    p.lineTo(x - r, y + half);
    p.absarc(x, y + half, r, Math.PI, 0, true);
    p.closePath();
    return p;
}

/** A flat outline `depth` thick lying against a wall at x = `wall`, standing out toward −X. */
function wallPlate(shape: THREE.Shape, wall: number, depth: number): THREE.BufferGeometry {
    return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 8 })
        .rotateY(-Math.PI / 2) // the outline's x runs along +Z, its thickness toward −X
        .translate(wall, 0, 0);
}

/**
 * A hinge leaf from the knuckle line out to `w / 2`, on side `side` (±Y): sheet metal with its two
 * outer corners rounded by `r`, stopping a hair short of the knuckles, plus a tab under each of its
 * own knuckles where the metal rolls round the pin. `own` are those knuckles' [start, end] along X.
 */
function leaf(
    h: number,
    w: number,
    k: number,
    side: number,
    own: readonly [number, number][],
    r: number,
): THREE.BufferGeometry[] {
    const inner = k / 2 + 0.012;
    const outer = w / 2;
    const s = new THREE.Shape();
    const y = (v: number) => side * v;
    const rr = Math.min(r, (outer - inner) / 2, h / 4);
    s.moveTo(-h / 2, y(inner));
    s.lineTo(h / 2, y(inner));
    s.lineTo(h / 2, y(outer - rr));
    if (rr > 0) s.quadraticCurveTo(h / 2, y(outer), h / 2 - rr, y(outer));
    s.lineTo(-h / 2 + rr, y(outer));
    if (rr > 0) s.quadraticCurveTo(-h / 2, y(outer), -h / 2, y(outer - rr));
    s.closePath();
    const tabs = own.map(([x0, x1]) => box(x1 - x0, inner, PLATE, (x0 + x1) / 2, y(inner / 2), PLATE / 2));
    return [plate(s), ...tabs];
}

/**
 * The knuckles down a hinge `h` long: `n` of them (odd, so the outer two are on the same half) with
 * a hairline between. Returns each one's [start, end] along X.
 */
function knuckleRuns(h: number, n: number): [number, number][] {
    const gap = 0.012;
    const each = (h - (n - 1) * gap) / n;
    return Array.from({ length: n }, (_, i) => {
        const x0 = -h / 2 + i * (each + gap);
        return [x0, x0 + each] as [number, number];
    });
}

/** The nearest odd whole number to `x`, at least `min`. */
const odd = (x: number, min: number): number => Math.max(min, 2 * Math.round((x - 1) / 2) + 1);

/** A hinge drawn whole: both halves, and the link between them, as they sit closed. */
function wholeHinge(m: HardwareModel, length?: number): THREE.BufferGeometry[] {
    const parts = HALVES[m.shape](m, { length, thickness: 0.75, movingSide: 1 });
    const link = parts.link === undefined ? [] : [linkGeometry(parts.link, parts.link.from, parts.link.to)];
    return [...parts.moving, ...parts.fixed, ...link];
}

type Builder = (m: HardwareModel, length?: number) => THREE.BufferGeometry[];

const BUILDERS: Record<string, Builder> = {
    knob: (m) => {
        const d = num(m, 'diameter', 1.25);
        const p = num(m, 'projection', 1.1);
        const post = cyl(d * 0.18, p * 0.55, 'z', 0, 0, p * 0.275);
        if (m.square === true) {
            return [post, box(d, d, p * 0.45, 0, 0, p * 0.775)];
        }
        const head = new THREE.SphereGeometry(d / 2, 16, 12)
            .scale(1, 1, (p * 0.5) / d)
            .translate(0, 0, p * 0.75);
        return [post, head];
    },

    barPull: (m) => {
        const c = num(m, 'centers', 3);
        const l = num(m, 'length', c + 0.75);
        const d = num(m, 'diameter', 0.47);
        const p = num(m, 'projection', 1.3);
        const post = (x: number) => cyl(d * 0.38, p - d / 2, 'z', x, 0, (p - d / 2) / 2);
        return [cyl(d / 2, l, 'x', 0, 0, p - d / 2), post(-c / 2), post(c / 2)];
    },

    archPull: (m) => {
        const c = num(m, 'centers', 3);
        const d = num(m, 'diameter', 0.4);
        return [arch(c / 2, d / 2, num(m, 'projection', 1.2))];
    },

    cupPull: (m) => {
        const w = num(m, 'width', 3.75);
        const h = num(m, 'height', 1.4);
        const p = num(m, 'projection', 0.9);
        // A quarter-sphere hood: domed at the top and front, open underneath for fingers and
        // at the back where it meets the wood. (theta 0..90° keeps y >= 0; phi 0..180° keeps z >= 0.)
        const hood = new THREE.SphereGeometry(1, 24, 12, 0, Math.PI, 0, Math.PI / 2).scale(w / 2, h, p);
        return [hood.translate(0, -h / 2, 0), box(w + 0.3, 0.22, PLATE, 0, h / 2, PLATE / 2)];
    },

    // Hinges are drawn from their two halves (below), so the one-piece and the opening drawings
    // can never disagree.
    buttHinge: (m, length) => wholeHinge(m, length),
    pianoHinge: (m, length) => wholeHinge(m, length),
    teeHinge: (m) => wholeHinge(m),
    euroHinge: (m) => wholeHinge(m),

    slide: (m, length) => {
        const l = length ?? 12;
        return [box(l, num(m, 'height', 1.77), num(m, 'thickness', 0.5), 0, 0, num(m, 'thickness', 0.5) / 2)];
    },

    caster: (m) => {
        const wheel = num(m, 'wheel', 2);
        const height = num(m, 'height', wheel * 1.3);
        const plate = num(m, 'plate', wheel * 1.25);
        const tread = wheel * 0.3;
        const axleZ = height - wheel / 2;
        // A swivel caster trails its wheel behind the kingpin.
        const offset = m.swivel === true ? wheel * 0.28 : 0;
        const cheek = (y: number) =>
            box(wheel * 0.5, PLATE, axleZ + wheel * 0.12, offset, y, (axleZ + wheel * 0.12) / 2);
        const parts = [
            box(plate, plate * 0.8, 0.12, 0, 0, 0.06),
            cheek(tread / 2 + PLATE),
            cheek(-tread / 2 - PLATE),
            cyl(wheel / 2, tread, 'y', offset, 0, axleZ, 24),
        ];
        if (m.swivel === true) parts.push(cyl(plate * 0.3, 0.3, 'z', 0, 0, 0.27, 20));
        if (m.brake === true)
            parts.push(box(wheel * 0.45, tread * 0.9, 0.12, offset + wheel * 0.55, 0, axleZ - wheel * 0.25));
        return parts;
    },

    leveler: (m) => {
        const base = num(m, 'base', 1.5);
        const height = num(m, 'height', 1);
        const stem = num(m, 'stem', 0.3125);
        const pad = Math.min(0.3, height);
        const parts = [cyl(base / 2, pad, 'z', 0, 0, height - pad / 2, 24)];
        if (stem > 0 && height > pad) parts.push(cyl(stem / 2, height - pad, 'z', 0, 0, (height - pad) / 2));
        return parts;
    },

    cornerBracket: (m) => {
        const leg = num(m, 'leg', 2);
        const w = num(m, 'width', 0.75);
        const t = num(m, 'thickness', PLATE);
        return [box(leg, w, t, leg / 2, 0, t / 2), box(t, w, leg, t / 2, 0, leg / 2)];
    },

    foldingBracket: (m) => foldingBracketParts(m, 0),

    flatPlate: (m) => {
        const t = num(m, 'thickness', PLATE);
        return [box(num(m, 'length', 2), num(m, 'width', 0.75), t, 0, 0, t / 2)];
    },

    shelfPin: (m) => {
        const d = num(m, 'diameter', 0.25);
        // The shank is in its hole; what shows is a collar against the wood and the spoon the
        // shelf rests on, flat on top (+Y), reaching out about as far as the shank goes in.
        const reach = num(m, 'length', 0.6) * 0.6;
        const collar = 0.04;
        const w = d * 1.4;
        const spoon = new THREE.Shape();
        spoon.moveTo(-w / 2, 0);
        spoon.lineTo(w / 2, 0);
        spoon.lineTo(w / 2, reach - w / 2);
        spoon.absarc(0, reach - w / 2, w / 2, 0, Math.PI, false);
        spoon.closePath();
        const t = d * 0.28;
        // Drawn in X/out, extruded down: rotateX(90°) turns the shape's y into +Z (out of the wall).
        const pad = new THREE.ExtrudeGeometry(spoon, { depth: t, bevelEnabled: false })
            .rotateX(Math.PI / 2)
            .translate(0, d * 0.2, 0);
        return [
            cyl(d * 0.8, collar, 'z', 0, 0, collar / 2, 16),
            cyl(d / 2, d * 0.5, 'z', 0, 0, d * 0.25, 12),
            pad,
        ];
    },

    barrelBolt: (m) => {
        const l = num(m, 'length', 3);
        const w = num(m, 'width', 1.1);
        const p = num(m, 'projection', 0.55);
        return [
            box(l, w, PLATE, 0, 0, PLATE / 2),
            cyl(p * 0.32, l * 1.15, 'x', l * 0.1, 0, p * 0.6),
            cyl(p * 0.22, p * 0.9, 'z', -l * 0.15, 0, p * 0.75, 10),
        ];
    },

    hasp: (m) => {
        const l = num(m, 'length', 3);
        const w = num(m, 'width', 1.25);
        const p = num(m, 'projection', 0.35);
        const staple = arch(w * 0.22, 0.06, p + 0.25)
            .rotateZ(Math.PI / 2)
            .translate(l * 0.3, 0, 0);
        return [
            box(l * 0.4, w, PLATE, -l * 0.3, 0, PLATE / 2),
            box(l * 0.62, w * 0.62, PLATE, l * 0.16, 0, PLATE * 1.5),
            cyl(0.1, w, 'y', -l * 0.1, 0, 0.1, 10),
            staple,
        ];
    },

    toggleLatch: (m) => {
        // Closed, across the joint: the base and its lever folded flat from the -X end, the wire
        // loop running from the lever's pivot over the hook of the keeper, which sits in the last
        // quarter (+X), on the other part.
        const l = num(m, 'length', 3);
        const w = num(m, 'width', 1.25);
        const p = num(m, 'projection', 0.6);
        const wire = (y: number) => cyl(0.04, l * 0.45, 'x', l * 0.175, y, p * 0.4, 8);
        return [
            box(l * 0.45, w, PLATE, -l * 0.275, 0, PLATE / 2),
            box(l * 0.55, w * 0.55, p * 0.3, -l * 0.2, 0, p * 0.75),
            cyl(p * 0.25, w * 0.8, 'y', -l * 0.05, 0, p * 0.45, 12),
            wire(w * 0.3),
            wire(-w * 0.3),
            box(l * 0.2, w * 0.8, PLATE, l * 0.4, 0, PLATE / 2),
            box(l * 0.06, w * 0.7, p * 0.5, l * 0.42, 0, p * 0.25),
        ];
    },

    block: (m) => {
        const p = num(m, 'projection', 0.55);
        return [box(num(m, 'length', 1.8), num(m, 'width', 0.6), p, 0, 0, p / 2)];
    },

    lidStay: (m) => {
        const l = num(m, 'length', 9);
        const w = num(m, 'width', 0.9);
        const p = num(m, 'projection', 0.7);
        const end = (x: number) => box(w, w, p, x, 0, p / 2);
        return [end(-l / 2 + w / 2), end(l / 2 - w / 2), box(l - w, w * 0.35, p * 0.4, 0, 0, p * 0.7)];
    },

    chestHandle: (m) => {
        const w = num(m, 'width', 4);
        const h = num(m, 'height', 2.2);
        const p = num(m, 'projection', 1);
        // A drop bail hanging below its pivots.
        const bail = new THREE.TorusGeometry(w * 0.36, 0.11, 8, 20, Math.PI).rotateZ(Math.PI);
        bail.scale(1, (h * 0.55) / (w * 0.36), 1).translate(0, h * 0.2, p * 0.55);
        const lug = (x: number) => box(0.3, 0.3, p * 0.6, x, h * 0.2, p * 0.3);
        return [box(w, h, PLATE, 0, 0, PLATE / 2), bail, lug(-w * 0.36), lug(w * 0.36)];
    },

    hook: (m) => {
        const h = num(m, 'height', 3.2);
        const w = num(m, 'width', 0.9);
        const p = num(m, 'projection', 1.9);
        const r = Math.min(w, 0.5) * 0.3;
        const prong = (x: number, reach: number, lip: number) => [
            cyl(r, reach, 'z', x, 0, reach / 2, 10),
            cyl(r, lip, 'x', x + lip / 2, 0, reach, 10),
        ];
        const parts = [box(h, w, 0.12, 0, 0, 0.06), ...prong(-h * 0.3, p, h * 0.3)];
        if (m.double === true) parts.push(...prong(h * 0.1, p * 0.55, h * 0.18));
        return parts;
    },
};

/** Something to show for an item this version does not know: a small plain block. */
function placeholder(): THREE.BufferGeometry {
    return box(1, 1, 0.5, 0, 0, 0.25);
}

/**
 * The geometry for a catalog model. `length` overrides the model's own for pieces cut or chosen
 * to fit (a slide as deep as its drawer, a piano hinge as long as its lid). A new geometry each
 * call: the caller owns it and disposes of it with the scene.
 */
/**
 * The knuckle a folding bracket folds on, in its own frame: the top of the leg, where the arm
 * meets it. The leg lies along X (its top at +X) and the arm stands out along +Z.
 */
function bracketKnuckle(m: HardwareModel): THREE.Vector3 {
    return new THREE.Vector3(num(m, 'leg', 9) / 2, 0, 0);
}

/**
 * Where a folding bracket's leg goes when the arm has folded `fold` radians down toward it, in a
 * frame that rides the ARM (the arm is screwed under the leaf and folds with it; the leg stays on
 * the post). 0 is locked out; π/2 is folded flat, the leg lying along the arm.
 */
export function bracketLegMatrix(m: HardwareModel, fold: number): THREE.Matrix4 {
    const k = bracketKnuckle(m);
    return new THREE.Matrix4()
        .makeTranslation(k.x, k.y, k.z)
        .multiply(new THREE.Matrix4().makeRotationY(fold))
        .multiply(new THREE.Matrix4().makeTranslation(-k.x, -k.y, -k.z));
}

/**
 * A folding bracket's leg, arm and brace, `fold` radians folded. The brace runs from the foot of
 * the leg to a point up the arm, so it lies down between them as the bracket closes.
 */
function foldingBracketParts(m: HardwareModel, fold: number): THREE.BufferGeometry[] {
    const arm = num(m, 'arm', 12);
    const leg = num(m, 'leg', 9);
    const w = num(m, 'width', 1.5);
    const t = num(m, 'thickness', 0.12);
    const legMatrix = bracketLegMatrix(m, fold);
    const legPlate = box(leg, w, t, 0, 0, t / 2).applyMatrix4(legMatrix);
    const foot = new THREE.Vector3(-leg / 2 + t / 2, 0, t).applyMatrix4(legMatrix);
    const top = new THREE.Vector3(leg / 2 - t / 2, 0, arm * 0.6 + t);
    const run = top.clone().sub(foot);
    const brace = box(Math.max(run.length(), t), w * 0.6, t)
        .rotateY(Math.atan2(-run.z, run.x))
        .translate((foot.x + top.x) / 2, 0, (foot.z + top.z) / 2);
    return [legPlate, box(t, w, arm, leg / 2 - t / 2, 0, arm / 2), brace];
}

/** A folding bracket `fold` radians folded (0 = locked out), for the Open view of a leaf. */
export function foldingBracketGeometry(m: HardwareModel, fold: number): THREE.BufferGeometry {
    return merge(foldingBracketParts(m, fold));
}

/** A bar `w` wide (along Y) and `h` thick from point `a` to point `b`. */
function bar(a: THREE.Vector3, b: THREE.Vector3, w: number, h: number): THREE.BufferGeometry {
    const run = b.clone().sub(a);
    const length = Math.max(run.length(), 0.01);
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), run.normalize());
    return new THREE.BoxGeometry(length, w, h)
        .applyQuaternion(turn)
        .translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}

/**
 * A two-part piece of hardware: the half that moves with the door, leaf or drawer, and the half
 * screwed to the cabinet that stays put when it opens. Both are in the same frame as the shape's
 * own geometry, so they line up exactly when closed.
 */
export interface HardwareHalves {
    moving: THREE.BufferGeometry;
    /** Null for a shape with nothing on the cabinet side. */
    fixed: THREE.BufferGeometry | null;
    /** A bar between the two halves that changes shape as the door opens. */
    link?: HingeLink;
}

/**
 * A bar joining a point on the moving half (`from`, in its frame) to one on the fixed half (`to`,
 * in the fixed half's frame), both as placed when closed. Its geometry is `linkGeometry`.
 */
export interface HingeLink {
    from: THREE.Vector3;
    to: THREE.Vector3;
    width: number;
    height: number;
    /**
     * A corner of the moving part the link must not pass through, in the moving half's frame (x
     * and z; the link runs at one height along y): the door's edge, where its back face meets it.
     * Once the door has swung far enough that a straight link would cut that corner, the link
     * bends round it there, the way the real hinge's knuckle wraps round the door's edge.
     */
    corner?: { x: number; z: number };
}

/** A link bar between two points in the same frame, `from` on the moving half. */
export function linkGeometry(link: HingeLink, from: THREE.Vector3, to: THREE.Vector3): THREE.BufferGeometry {
    // A pressed-steel link with a rounded knuckle round each pin, so it reads as part of the arm
    // rather than a strip laid across the gap.
    const r = link.height * 0.7;
    const pin = (at: THREE.Vector3) => cyl(r, link.width + 0.06, 'y', at.x, at.y, at.z, 16);
    const elbow = linkElbow(link, from, to);
    if (elbow === null) return merge([bar(from, to, link.width, link.height), pin(from), pin(to)]);
    return merge([
        bar(from, elbow, link.width, link.height),
        bar(elbow, to, link.width, link.height),
        pin(from),
        pin(elbow),
        pin(to),
    ]);
}

/**
 * Where the link bends to clear the door's edge, or null while a straight link clears it. The bend
 * sits just outside the corner by the link's own thickness; it appears exactly when the straight
 * link would first touch that point, so the link never jumps as the door opens.
 */
export function linkElbow(link: HingeLink, from: THREE.Vector3, to: THREE.Vector3): THREE.Vector3 | null {
    if (link.corner === undefined) return null;
    const clear = link.height * 0.7 + 0.02;
    const bend = new THREE.Vector3(link.corner.x + clear, from.y, link.corner.z + clear);
    const run = to.x - from.x;
    if (run <= 1e-6 || bend.x <= from.x || bend.x >= to.x) return null;
    const at = from.z + ((bend.x - from.x) / run) * (to.z - from.z);
    return at < bend.z ? bend : null;
}

export interface HalvesOptions {
    /** A piano hinge cut to fit. */
    length?: number;
    /** The door or leaf's thickness: a concealed hinge reaches round it to the hinge line. */
    thickness: number;
    /** Which side of the hinge line (local ±Y) the moving part is on, for a butt hinge. */
    movingSide: 1 | -1;
    /**
     * Folded shut behind an overlay door: the leaves are stepped up to meet at the pin, so each
     * shows flush in its mortise when the door opens, rather than lying at the barrel's edge.
     */
    folded?: boolean;
}

/** How far a folded hinge's leaf stands proud of the wood it is let into. */
const LEAF_PROUD = 0.01;

/** Moves a folded hinge's sheet metal (not its barrel, `k` across) up to the pin's plane. */
function stepLeaves(
    parts: THREE.BufferGeometry[],
    k: number,
    folded: boolean | undefined,
): THREE.BufferGeometry[] {
    if (folded === true) for (const g of parts) g.translate(0, 0, k / 2 + LEAF_PROUD - PLATE);
    return parts;
}

/** The same for its screws, sunk so the heads sit in the leaf instead of on it. */
function sinkHeads(parts: THREE.BufferGeometry[], folded: boolean | undefined): THREE.BufferGeometry[] {
    if (folded === true) for (const g of parts) g.translate(0, 0, -0.02);
    return parts;
}

interface HalvesParts {
    moving: THREE.BufferGeometry[];
    fixed: THREE.BufferGeometry[];
    link?: HingeLink;
}

const HALVES: Record<string, (m: HardwareModel, o: HalvesOptions) => HalvesParts> = {
    // Two leaves either side of the pin, each rolled round its own knuckles: the outer knuckles
    // and the pin's button tips are on the cabinet's leaf, the ones between on the door's, so the
    // barrel splits into rings as the door swings. Countersunk screws, staggered across each leaf.
    buttHinge: (m, o) => {
        const piano = m.shape === 'pianoHinge';
        const h = o.length ?? num(m, 'height', 2.5);
        const w = num(m, 'width', 1.75);
        const k = num(m, 'knuckle', 0.22);
        // A butt hinge has five knuckles; a piano hinge one about every inch of its length.
        const runs = knuckleRuns(h, piano ? odd(h, 3) : 5);
        const knuckle = ([x0, x1]: [number, number]) => cyl(k / 2, x1 - x0, 'x', (x0 + x1) / 2, 0, k / 2, 20);
        const fixedRuns = runs.filter((_, i) => i % 2 === 0);
        const movingRuns = runs.filter((_, i) => i % 2 === 1);
        // Big door hinges have round corners; cabinet and piano hinges are square.
        const corner = !piano && w >= 3 ? 0.25 : 0.02;
        const inner = k / 2 + 0.012;
        const across = (side: number, f: number) => side * (inner + (w / 2 - inner) * f);
        const screws = (side: number, shift: number): THREE.BufferGeometry[] => {
            if (piano) {
                // One every 2" or so, the two leaves' rows offset so the screws don't meet.
                const count = Math.max(2, Math.round(h / 2));
                return Array.from({ length: count }, (_, i) =>
                    flatHead(-h / 2 + (h * (i + 0.5 + shift)) / count, across(side, 0.55), PLATE, 'z', 0.08),
                );
            }
            // Two on a small hinge, three staggered on a bigger one.
            const count = h < 2.25 ? 2 : 3;
            return Array.from({ length: count }, (_, i) =>
                flatHead(
                    -h / 2 + (h * (i + 0.5)) / count,
                    across(side, count === 3 && i === 1 ? 0.62 : 0.42),
                    PLATE,
                ),
            );
        };
        // A butt hinge shows its pin's button tips; a piano hinge is cut flush at each end.
        const tip = (x: number, dir: number) => [
            cyl(k * 0.44, 0.03, 'x', x + dir * 0.015, 0, k / 2, 16),
            new THREE.SphereGeometry(k * 0.44, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2)
                .scale(0.35, 1, 1)
                .rotateZ((-dir * Math.PI) / 2)
                .translate(x + dir * 0.03, 0, k / 2),
        ];
        const tips = piano ? [] : [...tip(h / 2, 1), ...tip(-h / 2, -1)];
        return {
            moving: [
                ...movingRuns.map(knuckle),
                ...stepLeaves(
                    [
                        ...leaf(h, w, k, o.movingSide, movingRuns, corner),
                        ...sinkHeads(screws(o.movingSide, -0.25), o.folded),
                    ],
                    k,
                    o.folded,
                ),
            ],
            fixed: [
                ...fixedRuns.map(knuckle),
                ...tips,
                ...stepLeaves(
                    [
                        ...leaf(h, w, k, -o.movingSide, fixedRuns, corner),
                        ...sinkHeads(screws(-o.movingSide, 0.25), o.folded),
                    ],
                    k,
                    o.folded,
                ),
            ],
        };
    },

    pianoHinge: (m, o) => HALVES.buttHinge(m, { ...o, length: o.length ?? num(m, 'length', 12) }),

    // The strap is on the door (+X); the crossbar of the T stays on the frame (−X). The knuckle
    // along Y is three rings: the outer two rolled from the strap, the middle from the crossbar.
    teeHinge: (m, o) => {
        const l = num(m, 'length', 6);
        const h = num(m, 'height', 3.25);
        const k = num(m, 'knuckle', 0.25);
        const leafW = Math.max(0.8, h * 0.34);
        const crossbar = plate(roundedRect(-leafW, -h / 2, 0, h / 2, 0.08));
        const root = h * 0.32;
        const tip = Math.max(h * 0.15, 0.3);
        const strap = new THREE.Shape();
        strap.moveTo(0, -root / 2);
        strap.lineTo(l - tip / 2, -tip / 2);
        strap.absarc(l - tip / 2, 0, tip / 2, -Math.PI / 2, Math.PI / 2, false);
        strap.lineTo(0, root / 2);
        strap.closePath();
        const runs = knuckleRuns(h * 0.9, 3);
        const ring = ([y0, y1]: [number, number]) => cyl(k / 2, y1 - y0, 'y', 0, (y0 + y1) / 2, k / 2, 20);
        // The strap is narrower than the T is tall: its outer knuckles reach out on short arms.
        const arm = ([y0, y1]: [number, number]) => box(0.3, y1 - y0, PLATE, 0.15, (y0 + y1) / 2, PLATE / 2);
        const pinEnd = (y: number) => cyl(k * 0.3, 0.06, 'y', 0, y, k / 2, 10);
        return {
            moving: [
                ring(runs[0]),
                ring(runs[2]),
                ...stepLeaves(
                    [
                        plate(strap),
                        arm(runs[0]),
                        arm(runs[2]),
                        ...sinkHeads(
                            [
                                ...[0.3, 0.6].map((f) => flatHead(l * f, 0, PLATE)),
                                flatHead(l - tip / 2, 0, PLATE, 'z', 0.08),
                            ],
                            o.folded,
                        ),
                    ],
                    k,
                    o.folded,
                ),
            ],
            fixed: [
                ring(runs[1]),
                pinEnd(h * 0.45 + 0.03),
                pinEnd(-h * 0.45 - 0.03),
                ...stepLeaves(
                    [
                        crossbar,
                        ...sinkHeads(
                            [h * 0.32, -h * 0.32].map((y) => flatHead(-leafW / 2, y, PLATE)),
                            o.folded,
                        ),
                    ],
                    k,
                    o.folded,
                ),
            ],
        };
    },

    // A concealed hinge. +X runs from the cup toward the hinge edge, +Z back into the cabinet;
    // the cabinet side's inside face is at x = `boring - overlay`: past the door edge on an inset
    // door, under it on an overlay one.
    //
    // On the door: the cup's flange round its bore, with a screw wing either side, and the
    // knuckle housing rising out of the cup. On the cabinet side: the mounting plate screwed flat
    // to the side, and the arm clipped onto it, a stamped channel standing off the side with its
    // two adjusting screws on top. A short link joins the housing to the nose of the arm; it is
    // redrawn as the door turns (see `HardwareHalves.link`), the way the real linkage opens out.
    euroHinge: (m) => {
        const cup = num(m, 'cup', 1.378);
        const boring = num(m, 'boring', 0.886);
        const wall = boring - num(m, 'overlay', 0.5);
        const reach = Math.min(num(m, 'arm', 2.4), 1.65);

        // On the door: the cup's round lip, and a long flange beside it with a screw hole at each
        // end, set back from the hinge edge.
        const flange = 0.05;
        const flangeShape = roundedRect(-0.62, -1.1, -0.02, 1.1, 0.16);
        flangeShape.holes.push(circle(-0.32, 0.86, 0.12), circle(-0.32, -0.86, 0.12));
        const cupFlange = plate(flangeShape).scale(1, 1, flange / PLATE);
        // A raised rectangular collar round the cup's opening, and the pin the arm turns on inside
        // it. All of it stays inside the side's face, whatever the overlay.
        const housingEnd = Math.min(0.42, wall - 0.06);
        const x0 = -0.22;
        const collarH = 0.14;
        const collar = [
            box(housingEnd - x0, 0.06, collarH, (x0 + housingEnd) / 2, 0.29, collarH / 2),
            box(housingEnd - x0, 0.06, collarH, (x0 + housingEnd) / 2, -0.29, collarH / 2),
            box(0.06, 0.52, collarH, x0 + 0.03, 0, collarH / 2),
            box(0.06, 0.52, collarH, housingEnd - 0.03, 0, collarH / 2),
        ];
        const pin = cyl(0.08, 0.58, 'y', housingEnd - 0.12, 0, 0.12, 16);

        // On the cabinet side: the arm, pressed from one piece of steel, tapering from 0.62" wide
        // at the plate to 0.48" at its nose, its top 0.5" off the side and its sides turned down to
        // it, with the square window for the depth cam and two adjusting screws on top.
        const top = wall - 0.5;
        const z0 = 0.1;
        const z1 = reach;
        // A narrow neck from the nose back to the plate, then the wider body over the plate.
        const neck = 0.2;
        const body = 0.31;
        const plateZ = Math.max(0.6, z1 - 0.75);
        const step = Math.max(z0 + 0.15, plateZ - 0.45);
        const web = new THREE.Shape();
        web.moveTo(z0, -neck);
        web.lineTo(step, -neck);
        web.lineTo(step + 0.15, -body);
        web.lineTo(z1 - 0.12, -body);
        web.quadraticCurveTo(z1, -body, z1, -body + 0.12);
        web.lineTo(z1, body - 0.12);
        web.quadraticCurveTo(z1, body, z1 - 0.12, body);
        web.lineTo(step + 0.15, body);
        web.lineTo(step, neck);
        web.lineTo(z0, neck);
        web.closePath();
        const screwAt = [Math.min(step + 0.35, z1 - 0.9), z1 - 0.3];
        const windowZ = (screwAt[0] + screwAt[1]) / 2;
        web.holes.push(rectPath(windowZ - 0.13, -0.1, windowZ + 0.13, 0.1));
        const armTop = wallPlate(web, top + 0.06, 0.06);
        // The sides are turned down to the plate along the body, short of its rounded end.
        const sides = [-1, 1].map((sy) =>
            box(
                0.3,
                0.04,
                z1 - 0.12 - (step + 0.15),
                top + 0.21,
                sy * (body - 0.02),
                (z1 - 0.12 + step + 0.15) / 2,
            ),
        );
        const cap = box(0.3, 2 * body - 0.24, 0.04, top + 0.21, 0, z1 - 0.02);
        // The nose turns down toward the door, where the link meets it.
        const nose = new THREE.CylinderGeometry(neck, neck, 0.06, 20)
            .rotateZ(Math.PI / 2)
            .scale(1, 1, 0.45)
            .translate(top + 0.03, 0, z0 + 0.04);
        // The front screw sets the overlay; the back one, in its collar, clamps the arm to the
        // plate.
        const adjusters = [
            flatHead(top, 0, screwAt[0], '-x', 0.1),
            flatHead(top, 0, screwAt[1], '-x', 0.12),
            new THREE.TorusGeometry(0.15, 0.025, 8, 24)
                .rotateY(Math.PI / 2)
                .translate(top - 0.01, 0, screwAt[1]),
        ];

        // The mounting plate: a raised boss the arm clips onto, and a wing screwed to the side
        // through two slots, so the door can be set up or down.
        const boss = box(0.36, 0.5, 0.7, wall - 0.06 - 0.18, 0, plateZ);
        const wing = roundedRect(plateZ - 0.28, -0.88, plateZ + 0.28, 0.88, 0.2);
        wing.holes.push(slotPath(plateZ, 0.62, 0.3, 0.14), slotPath(plateZ, -0.62, 0.3, 0.14));
        const plateWing = wallPlate(wing, wall, 0.06);
        return {
            moving: [
                cyl(cup / 2 + 0.06, flange, 'z', 0, 0, flange / 2, 32),
                cupFlange,
                ...collar,
                pin,
                flatHead(-0.32, 0.86, 0, 'z', 0.1),
                flatHead(-0.32, -0.86, 0, 'z', 0.1),
            ],
            fixed: [
                armTop,
                ...sides,
                cap,
                nose,
                ...adjusters,
                boss,
                plateWing,
                flatHead(wall, 0.62, plateZ, '-x', 0.09),
                flatHead(wall, -0.62, plateZ, '-x', 0.09),
            ],
            link: {
                from: new THREE.Vector3(housingEnd - 0.12, 0, 0.12),
                to: new THREE.Vector3(top + 0.03, 0, z0 + 0.04),
                // As wide as the arm's neck, and as stout.
                width: 0.4,
                height: 0.16,
                // The door's edge is `boring` from the cup, its back face at z = 0.
                corner: { x: boring, z: 0 },
            },
        };
    },
};

/**
 * A hinge as its two halves, for shapes that have them; any other shape is all `moving`, which is
 * how it was drawn before: one piece riding the part it is mounted on.
 */
export function hardwareHalves(model: HardwareModel | undefined, options: HalvesOptions): HardwareHalves {
    const split = model === undefined ? undefined : HALVES[model.shape];
    if (model === undefined || split === undefined) {
        return { moving: buildHardwareGeometry(model, options.length), fixed: null };
    }
    const { moving, fixed, link } = split(model, options);
    return {
        moving: merge(moving),
        fixed: fixed.length > 0 ? merge(fixed) : null,
        ...(link ? { link } : {}),
    };
}

export function buildHardwareGeometry(
    model: HardwareModel | undefined,
    length?: number,
): THREE.BufferGeometry {
    const build = model === undefined ? undefined : BUILDERS[model.shape];
    if (model === undefined || build === undefined) {
        return placeholder();
    }
    return merge(build(model, length));
}

/** Whether this version can draw the shape (else it is drawn as a placeholder block). */
export function knowsShape(shape: string): boolean {
    return shape in BUILDERS;
}
