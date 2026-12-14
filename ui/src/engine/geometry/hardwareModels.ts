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

/** A pan screw head sitting on a plate at (x, y). */
function screwHead(x: number, y: number): THREE.BufferGeometry {
    return new THREE.SphereGeometry(0.09, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2)
        .rotateX(Math.PI / 2)
        .scale(1, 1, 0.45)
        .translate(x, y, PLATE);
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

    buttHinge: (m, length) => {
        const h = length ?? num(m, 'height', 2.5);
        const w = num(m, 'width', 1.75);
        const k = num(m, 'knuckle', 0.22);
        return [
            cyl(k / 2, h, 'x', 0, 0, k / 2),
            box(h, w / 2, PLATE, 0, w / 4, PLATE / 2),
            box(h, w / 2, PLATE, 0, -w / 4, PLATE / 2),
        ];
    },

    pianoHinge: (m, length) => BUILDERS.buttHinge(m, length ?? num(m, 'length', 12)),

    teeHinge: (m) => {
        const l = num(m, 'length', 6);
        const h = num(m, 'height', 3.25);
        const k = num(m, 'knuckle', 0.25);
        // The crossbar of the T is a leaf on the frame (−X); the strap runs out across the door
        // (+X), tapering to a rounded tip. Both are plate, joined by a knuckle along Y.
        const leafW = Math.max(0.8, h * 0.34);
        const leaf = plate(roundedRect(-leafW, -h / 2, 0, h / 2, 0.08));
        const root = h * 0.32;
        const tip = Math.max(h * 0.15, 0.3);
        const strap = new THREE.Shape();
        strap.moveTo(0, -root / 2);
        strap.lineTo(l - tip / 2, -tip / 2);
        strap.absarc(l - tip / 2, 0, tip / 2, -Math.PI / 2, Math.PI / 2, false);
        strap.lineTo(0, root / 2);
        strap.closePath();
        // Three barrels with a hairline between, and the pin's head and foot.
        const gap = 0.03;
        const barrel = (h * 0.9 - 2 * gap) / 3;
        const knuckle = [-1, 0, 1].map((i) => cyl(k / 2, barrel, 'y', 0, i * (barrel + gap), k / 2));
        const pinEnd = (y: number) => cyl(k * 0.3, 0.06, 'y', 0, y, k / 2, 10);
        const screws = [
            screwHead(-leafW / 2, h * 0.32),
            screwHead(-leafW / 2, -h * 0.32),
            ...[0.3, 0.6].map((f) => screwHead(l * f, 0)),
            screwHead(l - tip / 2, 0),
        ];
        return [leaf, plate(strap), ...knuckle, pinEnd(h * 0.45 + 0.03), pinEnd(-h * 0.45 - 0.03), ...screws];
    },

    euroHinge: (m) => {
        const cup = num(m, 'cup', 1.378);
        const boring = num(m, 'boring', 0.886);
        // Local +X runs from the cup toward the hinge edge, +Z back into the cabinet. The cabinet
        // side's inside face sits `boring - overlay` from the cup: past the door edge on an inset
        // door, under it on an overlay one. The arm crosses to that face and runs back along it
        // to the mounting plate, so nothing pokes out through the side.
        const wall = boring - num(m, 'overlay', 0.5);
        const back = Math.min(num(m, 'arm', 2.4), 1.6);
        return [
            cyl(cup / 2 + 0.1, 0.1, 'z', 0, 0, 0.05, 24),
            box(Math.max(wall, 0.2), 0.55, 0.3, wall / 2, 0, 0.25),
            box(0.4, 0.55, back, wall - 0.32, 0, 0.1 + back / 2),
            box(0.12, 1.5, 1.4, wall - 0.06, 0, 0.3 + 0.7),
        ];
    },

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
}

/** A link bar between two points in the same frame. */
export function linkGeometry(link: HingeLink, from: THREE.Vector3, to: THREE.Vector3): THREE.BufferGeometry {
    return bar(from, to, link.width, link.height);
}

export interface HalvesOptions {
    /** A piano hinge cut to fit. */
    length?: number;
    /** The door or leaf's thickness: a concealed hinge reaches round it to the hinge line. */
    thickness: number;
    /** Which side of the hinge line (local ±Y) the moving part is on, for a butt hinge. */
    movingSide: 1 | -1;
}

interface HalvesParts {
    moving: THREE.BufferGeometry[];
    fixed: THREE.BufferGeometry[];
    link?: HingeLink;
}

const HALVES: Record<string, (m: HardwareModel, o: HalvesOptions) => HalvesParts> = {
    // Two leaves either side of the knuckle: the one on the door or leaf swings with it, the one
    // on the cabinet stays. The knuckle turns about its own pin, so it goes with the door.
    buttHinge: (m, o) => {
        const h = o.length ?? num(m, 'height', 2.5);
        const w = num(m, 'width', 1.75);
        const k = num(m, 'knuckle', 0.22);
        const leaf = (side: number) => box(h, w / 2 - k / 2, PLATE, 0, side * (w / 4 + k / 4), PLATE / 2);
        // Screws every 3" or so down a long hinge, two to a leaf on a short one.
        const count = Math.max(2, Math.round(h / 3));
        const at = Array.from({ length: count }, (_, i) => -h / 2 + (h * (i + 0.5)) / count);
        const screws = (side: number) => at.map((x) => screwHead(x, side * (w / 4 + k / 4)));
        const pin = (x: number) => cyl(k * 0.3, 0.06, 'x', x, 0, k / 2, 10);
        return {
            // A butt hinge shows its pin's head and foot; a piano hinge is cut flush at each end.
            moving: [
                cyl(k / 2, h, 'x', 0, 0, k / 2),
                ...(m.shape === 'buttHinge' ? [pin(h / 2 + 0.03), pin(-h / 2 - 0.03)] : []),
                leaf(o.movingSide),
                ...screws(o.movingSide),
            ],
            fixed: [leaf(-o.movingSide), ...screws(-o.movingSide)],
        };
    },

    pianoHinge: (m, o) => HALVES.buttHinge(m, { ...o, length: o.length ?? num(m, 'length', 12) }),

    // The strap is on the door (+X); the crossbar of the T stays on the frame (−X).
    teeHinge: (m) => {
        const [leaf, strap, ...rest] = BUILDERS.teeHinge(m);
        // `rest` is the three barrels, the two pin ends, then the screws: two on the crossbar first.
        const hardware = rest.slice(0, 5);
        const screws = rest.slice(5);
        return { moving: [strap, ...hardware, ...screws.slice(2)], fixed: [leaf, ...screws.slice(0, 2)] };
    },

    // A concealed hinge: the cup and its boss are in the door, the mounting plate and arm on the
    // cabinet side. A short link joins the boss to the end of the arm; it is redrawn as the door
    // turns (see `HardwareHalves.link`), the way the real hinge's linkage opens out. +X runs from
    // the cup toward the hinge edge, +Z back into the cabinet. The cabinet side's inside face sits
    // `boring - overlay` from the cup: past the door edge on an inset door, under it on an overlay
    // one, so the arm runs back along that face and nothing pokes out through the side.
    euroHinge: (m) => {
        const cup = num(m, 'cup', 1.378);
        const boring = num(m, 'boring', 0.886);
        const wall = boring - num(m, 'overlay', 0.5);
        const back = Math.min(num(m, 'arm', 2.4), 1.6);
        return {
            moving: [cyl(cup / 2 + 0.1, 0.1, 'z', 0, 0, 0.05, 24), box(0.7, 0.55, 0.3, 0.15, 0, 0.25)],
            fixed: [
                box(0.4, 0.55, back, wall - 0.32, 0, 0.1 + back / 2),
                box(0.12, 1.5, 1.4, wall - 0.06, 0, 0.3 + 0.7),
            ],
            link: {
                from: new THREE.Vector3(0.45, 0, 0.25),
                to: new THREE.Vector3(wall - 0.32, 0, 0.3),
                width: 0.45,
                height: 0.2,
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
