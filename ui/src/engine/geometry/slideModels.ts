/**
 * Drawer slides, as the members that pull out of one another. Drawn closed in the shape frame:
 * X along the slide with the front of the drawer at +X, z = 0 on the cabinet's side and the
 * drawer box at z = the item's `thickness`. `up` is which way (±Y) is up, for the slides whose
 * section is not the same both ways.
 */
import * as THREE from 'three';
import type { HardwareModel } from '@/hardware/catalog';
import {
    box,
    circle,
    cyl,
    flatHead,
    made,
    merge,
    num,
    plate,
    roundedRect,
    section,
    slotPath,
} from './hardwarePrimitives';

/** The steel these are rolled from. */
const STEEL = 0.05;

export interface SlideParts {
    /** Screwed to the cabinet. */
    fixed: THREE.BufferGeometry[];
    /** Runs between the two, pulled half as far as the drawer; empty on a slide with none. */
    middle: THREE.BufferGeometry[];
    /** Screwed to the drawer box. */
    moving: THREE.BufferGeometry[];
}

export function slideParts(m: HardwareModel, length: number, up: 1 | -1): SlideParts {
    if (m.mount === 'under') return undermount(m, length, up);
    return m.roller === true ? rollerSlide(m, length, up) : ballBearing(m, length);
}

/** The members of a slide, each one geometry. */
export function slideMembers(
    m: HardwareModel,
    length: number,
    up: 1 | -1,
): { fixed: THREE.BufferGeometry; middle: THREE.BufferGeometry | null; moving: THREE.BufferGeometry } {
    const { fixed, middle, moving } = slideParts(m, length, up);
    return {
        fixed: merge(fixed),
        middle: middle.length > 0 ? merge(middle) : null,
        moving: merge(moving),
    };
}

/** Where the screws go along a slide: near each end on the 32 mm grid, and in the middle. */
function screwsAlong(l: number): number[] {
    const end = l / 2 - 1.46; // 37 mm back from the front, as slides are punched
    return end > 1.5 ? [-end, 0, end] : [0];
}

/**
 * A rolled C: its web flat at `web`, the two edges turned over by `depth` toward `dir` and their
 * lips turned in, so the next member's balls run inside it. The web is punched for screws.
 */
function rolledC(l: number, half: number, web: number, dir: 1 | -1, depth: number, lip: number) {
    const shape = roundedRect(-l / 2, -half, l / 2, half, 0.04);
    for (const x of screwsAlong(l)) {
        shape.holes.push(circle(x, 0, 0.09));
        if (x !== 0) shape.holes.push(slotPath(x - Math.sign(x) * 0.6, 0, 0.34, 0.16));
    }
    const at = (from: number, to: number) => web + (dir * (from + to)) / 2;
    const parts = [plate(shape, STEEL, dir > 0 ? web : web - STEEL)];
    for (const side of [-1, 1]) {
        parts.push(box(l, STEEL, depth, 0, side * (half - STEEL / 2), at(0, depth)));
        parts.push(box(l, lip, STEEL, 0, side * (half - lip / 2), at(depth - STEEL, depth)));
    }
    return parts;
}

/** Three nested members on ball bearings: the usual side-mount slide, 45 mm tall in a 1/2" gap. */
function ballBearing(m: HardwareModel, l: number): SlideParts {
    const t = num(m, 'thickness', 0.5);
    const h = num(m, 'height', 1.77);
    const fixed = [
        ...rolledC(l, h / 2, 0, 1, t * 0.8, h * 0.09),
        ...screwsAlong(l).map((x) => flatHead(x, 0, STEEL, 'z', 0.13)),
    ];
    const middle = rolledC(l, h * 0.385, t * 0.2, 1, t * 0.52, h * 0.07);
    const moving = [
        ...rolledC(l, h * 0.29, t, -1, t * 0.6, h * 0.05),
        ...screwsAlong(l).map((x) => flatHead(x, 0, t - STEEL, '-z', 0.13)),
        // The release lever, on the drawer member near its front.
        ...made('rubber', box(1.4, 0.16, 0.05, Math.max(0, l / 2 - 3), h * 0.17, t * 0.82)),
    ];
    if (m.softClose === true) {
        // The damper that catches the drawer over its last inch or two, in the back of the cabinet member.
        const run = Math.min(3.5, l * 0.3);
        fixed.push(...made('rubber', box(run, h * 0.3, t * 0.12, -l / 2 + run / 2 + 0.1, 0, t * 0.13)));
    }
    return { fixed, middle, moving };
}

/** Two steel sections on nylon rollers: one at the front of the cabinet's, one at the back of the drawer's. */
function rollerSlide(m: HardwareModel, l: number, up: 1 | -1): SlideParts {
    const t = num(m, 'thickness', 0.5);
    const h = num(m, 'height', 1);
    const y = (f: number) => up * f * h;
    const r = h * 0.2;
    const roller = (x: number, at: number) => [
        ...made('white', cyl(r, t * 0.4, 'z', x, y(at), t * 0.5, 20)),
        cyl(r * 0.4, t * 0.5, 'z', x, y(at), t * 0.5, 12),
    ];
    const x1 = l / 2;
    return {
        fixed: [
            // Flat to the side, with a track turned out along the bottom and its edge turned up.
            ...made(
                'white',
                section(
                    [
                        [y(0.3), 0],
                        [y(0.3), STEEL],
                        [y(-0.5) + up * STEEL, STEEL],
                        [y(-0.5) + up * STEEL, t * 0.7],
                        [y(-0.38), t * 0.7],
                        [y(-0.38), t * 0.7 + STEEL],
                        [y(-0.5), t * 0.7 + STEEL],
                        [y(-0.5), 0],
                    ],
                    -x1,
                    x1,
                ),
            ),
            ...screwsAlong(l).map((x) => flatHead(x, y(0.12), STEEL, 'z', 0.1)),
            ...roller(x1 - r - 0.08, -0.2),
        ],
        middle: [],
        moving: [
            // Flat to the box, its top edge turned over to ride on the cabinet's roller.
            ...made(
                'white',
                section(
                    [
                        [y(-0.3), t],
                        [y(-0.3), t - STEEL],
                        [y(0.5) - up * STEEL, t - STEEL],
                        [y(0.5) - up * STEEL, t * 0.3],
                        [y(0.38), t * 0.3],
                        [y(0.38), t * 0.3 - STEEL],
                        [y(0.5), t * 0.3 - STEEL],
                        [y(0.5), t],
                    ],
                    -x1,
                    x1,
                ),
            ),
            ...screwsAlong(l).map((x) => flatHead(x, y(0.12), t - STEEL, '-z', 0.1)),
            ...roller(-x1 + r + 0.08, 0.2),
        ],
    };
}

/** A concealed slide in the recess under the drawer: a trough on the cabinet's side, a cap under the box. */
function undermount(m: HardwareModel, l: number, up: 1 | -1): SlideParts {
    const t = num(m, 'thickness', 1.2);
    const h = num(m, 'height', 0.5);
    const y = (f: number) => up * f * h;
    const s = up * STEEL;
    const x1 = l / 2;
    /** An open trough from z0 to z1, its floor at `floor` and its walls reaching `rise`. */
    const trough = (z0: number, z1: number, floor: number, rise: number, dir: 1 | -1) =>
        section(
            [
                [floor, z0],
                [floor, z1],
                [rise, z1],
                [rise, z1 - STEEL],
                [floor + dir * s, z1 - STEEL],
                [floor + dir * s, z0 + STEEL],
                [rise, z0 + STEEL],
                [rise, z0],
            ],
            -x1,
            x1,
        );
    return {
        fixed: [
            trough(0, t * 0.86, y(-0.5), y(0.18), 1),
            // The wall against the cabinet's side is taller, for its screws.
            box(l, h * 0.32, STEEL, 0, y(0.34), STEEL / 2),
            ...screwsAlong(l).map((x) => flatHead(x, y(0.3), STEEL, 'z', 0.07)),
        ],
        middle: [trough(t * 0.16, t * 0.72, y(-0.34), y(0.2), 1)],
        moving: [
            trough(t * 0.26, t, y(0.5), y(-0.18), -1),
            // The locking clip under the front of the drawer that lets it lift off.
            ...made('rubber', box(Math.min(1.8, l / 4), h * 0.4, t * 0.34, x1 - 1, y(0.1), t * 0.5)),
        ],
    };
}
