/**
 * The pieces catalog hardware is made of: boxes, bars, sheet metal and screw heads, merged into one
 * geometry per item. Inches; the mounting surface is z = 0 and +Z points away from it.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { HardwareModel } from '@/hardware/catalog';

type Axis = 'x' | 'y' | 'z';

/** A box of the given size centred at (x, y, z). */
export function box(sx: number, sy: number, sz: number, x = 0, y = 0, z = 0): THREE.BufferGeometry {
    return new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z);
}

/** A cylinder of radius `r` and length `len` along `axis`, centred at (x, y, z). */
export function cyl(
    r: number,
    len: number,
    axis: Axis,
    x = 0,
    y = 0,
    z = 0,
    segments = 16,
): THREE.BufferGeometry {
    const g = new THREE.CylinderGeometry(r, r, len, segments);
    if (axis === 'x') g.rotateZ(Math.PI / 2);
    if (axis === 'z') g.rotateX(Math.PI / 2);
    return g.translate(x, y, z);
}

/** Half a torus standing on the surface: feet at x = ±radius, crown at z = `height`. */
export function arch(radius: number, tube: number, height: number): THREE.BufferGeometry {
    const g = new THREE.TorusGeometry(radius, tube, 8, 20, Math.PI);
    g.rotateX(Math.PI / 2); // the arc now rises along +Z
    g.scale(1, 1, height / (radius + tube));
    return g;
}

/** What a piece is made of when it isn't the item's own metal. */
export type Trim = 'rubber' | 'white' | 'rope';

/** Marks pieces as made of `trim`; `merge` keeps them apart from the metal. */
export function made(trim: Trim, ...parts: THREE.BufferGeometry[]): THREE.BufferGeometry[] {
    for (const p of parts) p.userData.trim = trim;
    return parts;
}

/**
 * One geometry from many. Pieces of another material (`made`) become groups after the metal, and
 * `userData.trims` names each group's trim (null for the metal), for `dressed` to give materials
 * to. Drawn with a single material, such as a placement ghost, the groups change nothing.
 */
export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
    const trimOf = (p: THREE.BufferGeometry) => (p.userData.trim as Trim | undefined) ?? null;
    const trims = [...new Set(parts.map(trimOf))].sort((a, b) => Number(a !== null) - Number(b !== null));
    const ordered = trims.flatMap((trim) => parts.filter((p) => trimOf(p) === trim));
    // Primitives differ in whether they are indexed; merging needs them alike.
    const flat = ordered.map((p) => (p.index ? p.toNonIndexed() : p));
    const merged = mergeGeometries(flat, false) ?? new THREE.BoxGeometry(0.5, 0.5, 0.5);
    if (trims.some((trim) => trim !== null)) {
        let start = 0;
        trims.forEach((trim, group) => {
            const count = flat.reduce(
                (sum, g, i) => sum + (trimOf(ordered[i]) === trim ? g.getAttribute('position').count : 0),
                0,
            );
            merged.addGroup(start, count, group);
            start += count;
        });
        merged.userData = { trims };
    } else {
        merged.userData = {};
    }
    for (const p of parts) p.dispose();
    for (const f of flat) f.dispose();
    return merged;
}

export const num = (model: HardwareModel, key: string, fallback: number): number => {
    const v = model[key];
    return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
};

/** Sheet-metal thickness for leaves, plates and brackets. */
export const PLATE = 0.08;

/** A flat outline as sheet metal: extruded `depth` thick, from `z0` out (+Z). */
export function plate(shape: THREE.Shape, depth = PLATE, z0 = 0, curveSegments = 8): THREE.BufferGeometry {
    return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments }).translate(
        0,
        0,
        z0,
    );
}

/** A rectangle from (x0, y0) to (x1, y1) with its corners rounded by `r`. */
export function roundedRect(x0: number, y0: number, x1: number, y1: number, r: number): THREE.Shape {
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
export function flatHead(
    x: number,
    y: number,
    z: number,
    facing: 'z' | '-z' | 'x' | '-x' = 'z',
    r = 0.1,
): THREE.BufferGeometry {
    const g = new THREE.CylinderGeometry(r * 0.8, r, 0.025, 16).translate(0, 0.0125, 0);
    if (facing === 'z') g.rotateX(Math.PI / 2);
    if (facing === '-z') g.rotateX(-Math.PI / 2);
    if (facing === 'x') g.rotateZ(-Math.PI / 2);
    if (facing === '-x') g.rotateZ(Math.PI / 2);
    return g.translate(x, y, z);
}

/** A round hole of radius `r` at (x, y), for an outline's `holes`. */
export function circle(x: number, y: number, r: number): THREE.Path {
    const p = new THREE.Path();
    p.absarc(x, y, r, 0, Math.PI * 2, true);
    return p;
}

/** A rectangular hole from (x0, y0) to (x1, y1), for an outline's `holes`. */
export function rectPath(x0: number, y0: number, x1: number, y1: number): THREE.Path {
    const p = new THREE.Path();
    p.moveTo(x0, y0);
    p.lineTo(x0, y1);
    p.lineTo(x1, y1);
    p.lineTo(x1, y0);
    p.closePath();
    return p;
}

/** A slot `length` long and `width` wide, centred on (x, y) and running along y. */
export function slotPath(x: number, y: number, length: number, width: number): THREE.Path {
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

/** An outline drawn in (y, z), extruded along X from `x0` to `x1`: a rolled section. */
export function section(points: [number, number][], x0: number, x1: number): THREE.BufferGeometry {
    const shape = new THREE.Shape(points.map(([y, z]) => new THREE.Vector2(y, z)));
    return new THREE.ExtrudeGeometry(shape, { depth: x1 - x0, bevelEnabled: false, curveSegments: 8 })
        .applyMatrix4(
            new THREE.Matrix4().makeBasis(
                new THREE.Vector3(0, 1, 0),
                new THREE.Vector3(0, 0, 1),
                new THREE.Vector3(1, 0, 0),
            ),
        )
        .translate(x0, 0, 0);
}

/** An outline drawn in (x, z), `width` thick along Y and centred on `y`. */
export function profile(shape: THREE.Shape, width: number, y = 0): THREE.BufferGeometry {
    return new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false, curveSegments: 10 })
        .rotateX(Math.PI / 2)
        .translate(0, y + width / 2, 0);
}

/** Round bar of radius `r` bent smoothly through the points given. */
export function rod(points: [number, number, number][], r: number, segments = 32): THREE.BufferGeometry {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    return new THREE.TubeGeometry(curve, segments, r, 10, false);
}

export function ball(r: number, x: number, y: number, z: number): THREE.BufferGeometry {
    return new THREE.SphereGeometry(r, 16, 12).translate(x, y, z);
}
