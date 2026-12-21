/**
 * Where a movable's hardware sits (§3.3, spec 1.12). Pure: it answers in each part's LOCAL frame
 * (§3.1), so the renderer can hang the metal off that part's mesh and have it ride every view
 * transform — drag, explode, and the door swing itself — for free, exactly as screws do.
 */
import type { Spec, Part, Movable, Vec3 } from '../spec/types';
import {
    doorHingeItem,
    hingeEdgeLength,
    hingeCountFor,
    hingeOffsets,
    leafDepth,
    leafDrop,
    leafSupportFor,
    movableAnchorId,
    slideLengthFor,
} from '../spec/movables';
import { localAxesWorld } from '../spec/geometry';
import { INWARD, hingeLineLocal, hingePin, leafHinge, type HingePin } from './open';
import { DEFAULT_SLIDE, findItem } from '@/hardware/catalog';

/** One piece of hardware, placed in the local frame of the part it mounts on. */
export interface HardwarePlacement {
    partId: string;
    kind: 'hinge' | 'knob' | 'slideRail' | 'support';
    pos: Vec3;
    /** Rotation about local Z, in radians — enough to lay a hinge barrel along the hinge line. */
    spinZ: number;
    /** Which side of the box a `slideRail` is on, along its thickness: the way to the cabinet. */
    side?: 1 | -1;
    /** Rail length (`slideRail`), or the hinge length for one cut to fit (a piano hinge). */
    length?: number;
    /** The catalog item to draw (spec 1.15). Absent: the plain default geometry for `kind`. */
    itemId?: string;
    /**
     * For a catalog item: where its long axis (`x`) and its outward direction (`z`) point in the
     * part's local frame. Replaces `spinZ`.
     */
    basis?: { x: Vec3; z: Vec3 };
    /**
     * For a hinge drawn in two halves: the thickness of the door or leaf it hangs, and which side
     * of the hinge line (the piece's local ±Y) that door or leaf is on. The other half belongs to
     * the cabinet and stays put when it opens.
     */
    thickness?: number;
    movingSide?: 1 | -1;
    /**
     * Where the cabinet's half goes when it is not in line with the door's: a hinge whose leaves
     * are folded together behind an overlay door.
     */
    folded?: { pos: Vec3; basis: { x: Vec3; z: Vec3 } };
}

const FRONT: Vec3 = [0, 0, 1];
const neg = (v: Vec3): Vec3 => [-v[0], -v[1], -v[2]];

/** Which side of a piece's local Y the door is on, for a piece laid along `x` facing `z`. */
function sideOf(x: Vec3, z: Vec3, inward: Vec3): 1 | -1 {
    const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
    return y[0] * inward[0] + y[1] * inward[1] + y[2] * inward[2] >= 0 ? 1 : -1;
}

/**
 * One surface hinge `offset` along the pin. Flat on two front faces, both halves share a frame; the
 * leaves lie on the wood and the barrel stands on them. Folded behind an overlay door, each leaf
 * has its own: back to back about the pin, one let into the door and one into the cabinet's edge.
 */
function surfaceHinge(
    pin: HingePin,
    offset: number,
    along: Vec3,
    inward: Vec3,
    tee: boolean,
): Pick<HardwarePlacement, 'pos' | 'basis' | 'movingSide' | 'folded'> {
    const at = (z: number): Vec3 => [
        pin.point[0] + along[0] * offset,
        pin.point[1] + along[1] * offset,
        pin.point[2] + z,
    ];
    const x = tee ? inward : along;
    if (!pin.folded) {
        return {
            pos: at(-pin.radius),
            basis: { x, z: FRONT },
            movingSide: sideOf(x, FRONT, inward),
        };
    }
    // A T-hinge's crossbar is on the far side of its pin from the strap, so its frame turns round.
    return {
        pos: at(pin.radius),
        basis: { x, z: neg(FRONT) },
        movingSide: sideOf(x, neg(FRONT), inward),
        folded: { pos: at(-pin.radius), basis: { x: tee ? neg(inward) : along, z: FRONT } },
    };
}

/** Folding brackets stand this far in from each end of the hinge edge, clear of the hinges. */
const BRACKET_INSET = 6;

/** How far the knob sits in from the free edge. */
const KNOB_INSET = 1.5;

/**
 * Every piece of hardware a movable carries. Hinges ride the hinge line, the knob sits near the
 * free edge of the anchor's show face, and a drawer's two rails run back from the front's ends —
 * which is where a side-mount slide actually lives.
 */
export function hardwarePlacements(spec: Spec, movable: Movable): HardwarePlacement[] {
    const partsById = new Map<string, Part>(spec.parts.map((p) => [p.id, p]));
    const anchor = partsById.get(movableAnchorId(movable));
    if (anchor === undefined) {
        return [];
    }
    const thicknessOf = (part: Part): number =>
        spec.materials.find((m) => m.id === part.materialId)?.thickness ?? 0;
    const thickness = thicknessOf(anchor);
    const placements: HardwarePlacement[] = [];

    if (movable.kind === 'leaf') {
        leafPlacements(anchor, thickness, movable, leafDrop(spec, movable), placements);
        return placements;
    }

    if (movable.kind === 'door') {
        const line = hingeLineLocal(anchor, thickness, movable.hingeEdge);
        const span = hingeEdgeLength(anchor, movable.hingeEdge);
        const alongX = line.direction[0] !== 0;
        // No hinge chosen: the style's default, which the hardware list names and the core bores
        // for, so the door hangs on the same metal everywhere.
        const hingeItem = doorHingeItem(movable);
        const shape = hingeItem?.model.shape;
        const inward = INWARD[movable.hingeEdge as keyof typeof INWARD];
        const pin = hingePin(anchor, thickness, movable);
        if (hingeItem !== undefined && pin !== null) {
            // A surface hinge, its barrel on the pin the door turns about. A piano hinge is one
            // continuous piece, cut to the edge; a T-hinge's strap reaches across the door.
            const piano = shape === 'pianoHinge';
            for (const offset of piano ? [0] : hingeOffsets(span)) {
                placements.push({
                    partId: anchor.id,
                    kind: 'hinge',
                    spinZ: 0,
                    ...(piano ? { length: Math.max(1, span - 1) } : {}),
                    itemId: hingeItem.id,
                    thickness,
                    ...surfaceHinge(pin, offset, line.direction, inward, shape === 'teeHinge'),
                });
            }
        } else {
            for (const offset of hingeOffsets(span)) {
                const onLine: Vec3 = alongX
                    ? [line.point[0] + offset, line.point[1], line.point[2]]
                    : [line.point[0], line.point[1] + offset, line.point[2]];
                if (hingeItem === undefined) {
                    placements.push({
                        partId: anchor.id,
                        kind: 'hinge',
                        pos: onLine,
                        // The barrel is modelled along local Y; an l-edge hinge line runs along X.
                        spinZ: alongX ? Math.PI / 2 : 0,
                    });
                } else {
                    // Concealed: the cup sits in the door's inside face, bored in from the edge,
                    // and the arm reaches back past that edge to the cabinet side.
                    const boring =
                        typeof hingeItem.model.boring === 'number' ? hingeItem.model.boring : 0.886;
                    placements.push({
                        partId: anchor.id,
                        kind: 'hinge',
                        pos: [onLine[0] + inward[0] * boring, onLine[1] + inward[1] * boring, -thickness / 2],
                        spinZ: 0,
                        itemId: hingeItem.id,
                        basis: { x: neg(inward), z: neg(FRONT) },
                        thickness,
                        movingSide: 1,
                    });
                }
            }
        }
        // A bar pull on a door stands parallel to the hinge edge.
        pushPull(placements, movable.pull, knobFor(anchor, thickness, movable.hingeEdge), line.direction);
        return placements;
    }

    // Drawer: the knob centred on the front, and a rail down each side of the box.
    pushPull(placements, movable.pull, knobFor(anchor, thickness, null), [1, 0, 0]);

    const members = movable.partIds
        .map((id: string) => partsById.get(id))
        .filter((part: Part | undefined): part is Part => part !== undefined);
    // The slides are screwed to the box, not to the front hung on it; a front alone stands in.
    const others = members.filter((part: Part) => part.id !== anchor.id);
    const bounds = localBounds(anchor, others.length > 0 ? others : [anchor], thicknessOf);
    const chosen = findItem(movable.slide);
    const slide = chosen?.role === 'slide' ? chosen : findItem(DEFAULT_SLIDE);
    if (slide === undefined) return placements;
    const t = typeof slide.model.thickness === 'number' ? slide.model.thickness : 0.5;
    const h = typeof slide.model.height === 'number' ? slide.model.height : 1.77;

    // Side to side is whichever of the front's own axes lies level: a front may be cut either way.
    const world = localAxesWorld(anchor);
    const turned = Math.abs(world[0][1]) > Math.abs(world[1][1]);
    const [across, upright] = turned ? [bounds[1], bounds[0]] : [bounds[0], bounds[1]];
    const up = world[turned ? 0 : 1][1] >= 0 ? 1 : -1;
    // As long as the slide the hardware list buys, running back from the front of the box.
    const depth = bounds[2].hi - bounds[2].lo;
    const length = Math.min(depth, slideLengthFor(depth));
    const under = slide.model.mount === 'under';
    // Side-mount: level with the front's middle, kept on the box. Undermount: in the recess below.
    const slack = Math.max(0, (upright.hi - upright.lo - h) / 2);
    const middle = (upright.lo + upright.hi) / 2;
    const height = under
        ? (up > 0 ? upright.lo : upright.hi) - (up * h) / 2
        : Math.min(middle + slack, Math.max(middle - slack, 0));
    for (const side of [-1, 1] as const) {
        const face = side < 0 ? across.lo : across.hi;
        const at = face + ((under ? -side : side) * t) / 2;
        placements.push({
            itemId: slide.id,
            partId: anchor.id,
            kind: 'slideRail',
            pos: turned ? [height, at, bounds[2].hi - length / 2] : [at, height, bounds[2].hi - length / 2],
            spinZ: turned ? Math.PI / 2 : 0,
            side,
            length,
        });
    }
    return placements;
}

/** The default hinge for a leaf that names none: the core's "inset butt hinges". */
const LEAF_HINGE = 'hinge.butt-2-5in';

/**
 * A leaf's metal, in its own frame: hinges along the hinge edge's lower arris, and the folding
 * brackets under it, each leg down the piece's face and its arm out under the leaf.
 */
function leafPlacements(
    leaf: Part,
    thickness: number,
    movable: Extract<Movable, { kind: 'leaf' }>,
    drop: number,
    placements: HardwarePlacement[],
): void {
    const edge = movable.hingeEdge as keyof typeof INWARD;
    const { under } = leafHinge(leaf, thickness, edge);
    const line = hingeLineLocal(leaf, thickness, edge);
    // Hinges on the panel's underside; brackets alone under the whole wing, aprons and all.
    const point: Vec3 = [line.point[0], line.point[1], under * (thickness / 2 + drop)];
    const span = hingeEdgeLength(leaf, edge);
    const alongX = line.direction[0] !== 0;
    const at = (offset: number): Vec3 =>
        alongX ? [point[0] + offset, point[1], point[2]] : [point[0], point[1] + offset, point[2]];
    const spread = (inset: number): number[] => {
        const count = hingeCountFor(span);
        const reach = Math.max(0, span / 2 - inset);
        return Array.from({ length: count }, (_, i) =>
            count === 1 ? 0 : (-1 + (2 * i) / (count - 1)) * reach,
        );
    };
    const down: Vec3 = [0, 0, under];

    // "none": the leaf is screwed to its brackets, which pivot on their own knuckles.
    const hung = movable.hinge === 'none';
    const hinge = hung ? undefined : findItem(movable.hinge ?? LEAF_HINGE);
    if (hinge?.model.shape === 'pianoHinge') {
        placements.push({
            partId: leaf.id,
            kind: 'hinge',
            pos: point,
            spinZ: 0,
            length: Math.max(1, span - 1),
            itemId: hinge.id,
            basis: { x: line.direction, z: down },
            thickness,
            movingSide: sideOf(line.direction, down, INWARD[edge]),
        });
    } else if (hinge !== undefined) {
        for (const offset of hingeOffsets(span)) {
            placements.push({
                partId: leaf.id,
                kind: 'hinge',
                pos: at(offset),
                spinZ: 0,
                itemId: hinge.id,
                basis: { x: line.direction, z: down },
                thickness,
                movingSide: sideOf(line.direction, down, INWARD[edge]),
            });
        }
    }

    const bracket =
        movable.support === undefined ? leafSupportFor(leafDepth(leaf, edge)) : findItem(movable.support);
    if (bracket?.model.shape !== 'foldingBracket') return;
    const leg = typeof bracket.model.leg === 'number' ? bracket.model.leg : 9;
    const width = typeof bracket.model.width === 'number' ? bracket.model.width : 1.5;
    const up = neg(down);
    // Brackets stand in from the hinges, so the two never share a spot. With no hinges they are
    // the pivot, at the very ends of the edge: on the corner posts, where a saw-cart wing has them.
    for (const offset of spread(hung ? width / 2 : BRACKET_INSET)) {
        const top = at(offset);
        placements.push({
            partId: leaf.id,
            kind: 'support',
            pos: [top[0] - (up[0] * leg) / 2, top[1] - (up[1] * leg) / 2, top[2] - (up[2] * leg) / 2],
            spinZ: 0,
            itemId: bracket.id,
            basis: { x: up, z: INWARD[edge] },
        });
    }
}

/** The pull a movable opens with: its chosen catalog item, the plain knob, or nothing. */
function pushPull(
    placements: HardwarePlacement[],
    pull: string | undefined,
    at: HardwarePlacement,
    along: Vec3,
): void {
    if (pull === 'none') {
        return;
    }
    const item = findItem(pull);
    if (item?.role === 'pull') {
        placements.push({ ...at, itemId: item.id, basis: { x: along, z: FRONT } });
    } else {
        placements.push(at);
    }
}

/** The knob: on the show face, in from the edge opposite the hinge (or centred on a drawer). */
function knobFor(
    anchor: Part,
    thickness: number,
    hingeEdge: 'l0' | 'l1' | 'w0' | 'w1' | null,
): HardwarePlacement {
    const halfL = anchor.size.l / 2;
    const halfW = anchor.size.w / 2;
    let x = 0;
    let y = 0;
    if (hingeEdge === 'w0') {
        x = halfL - KNOB_INSET;
    } else if (hingeEdge === 'w1') {
        x = -halfL + KNOB_INSET;
    } else if (hingeEdge === 'l0') {
        y = halfW - KNOB_INSET;
    } else if (hingeEdge === 'l1') {
        y = -halfW + KNOB_INSET;
    }

    return { partId: anchor.id, kind: 'knob', pos: [x, y, thickness / 2], spinZ: 0 };
}

/**
 * How far some parts reach along the anchor's local X, Y and Z, measured from the anchor's centre:
 * the drawer box as the front sees it, whatever way the front is turned.
 */
function localBounds(
    anchor: Part,
    parts: readonly Part[],
    thicknessOf: (part: Part) => number,
): { lo: number; hi: number }[] {
    const axes = localAxesWorld(anchor);
    const origin = anchor.transform.pos;
    return axes.map((axis) => {
        let lo = Infinity;
        let hi = -Infinity;
        for (const part of parts) {
            const [ax, ay, az] = localAxesWorld(part);
            const half = [part.size.l / 2, part.size.w / 2, thicknessOf(part) / 2];
            const dot = (v: readonly number[]) => v[0] * axis[0] + v[1] * axis[1] + v[2] * axis[2];
            const centre = dot(part.transform.pos.map((c, i) => c - origin[i]));
            const reach =
                Math.abs(dot(ax) * half[0]) + Math.abs(dot(ay) * half[1]) + Math.abs(dot(az) * half[2]);
            lo = Math.min(lo, centre - reach);
            hi = Math.max(hi, centre + reach);
        }
        return { lo, hi };
    });
}
