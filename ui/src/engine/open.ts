/**
 * Open/close math for doors and drawers (§3.3, spec 1.12) — the sibling of `explode.ts`.
 *
 * Like the exploded view this is a *presentation* transform (hard rule 1 / §3.2): the spec stores
 * the CLOSED state, these poses are handed straight to the meshes, and a factor of 0 restores
 * every part to its authored transform exactly. Nothing here writes to the document.
 *
 * A door swings about its hinge's pin (`hingePin`), or about the front arris of its hinge edge when
 * the hinge has none in sight; a drawer slides along its front's face
 * normal. Both come from the annotation plus the parts' own transforms — no extra geometry is
 * stored, so a door that is dragged or resized keeps hinging correctly.
 */
import * as THREE from 'three';
import type { Spec, Part, Movable } from '../spec/types';
import type { Vec3 } from './snapping';
import { doorHingeItem, extentAlong, frontNormal, leafDrop, movableAnchorId } from '../spec/movables';
import { aabbFromPart } from './snapping';
import { DEFAULT_OPEN_CONFIG, type OpenConfig } from './config';
import { blumBoring } from './blumHinge';

/** Where a part sits while the assembly is open. `quat` is [x, y, z, w]. */
export interface OpenPose {
    pos: Vec3;
    quat: [number, number, number, number];
}

const DEG2RAD = Math.PI / 180;

/** The hinge line in the panel's LOCAL frame: a point on it and its direction (§3.3 table). */
export function hingeLineLocal(
    panel: Part,
    thickness: number,
    hingeEdge: 'l0' | 'l1' | 'w0' | 'w1',
): { point: Vec3; direction: Vec3 } {
    const halfL = panel.size.l / 2;
    const halfW = panel.size.w / 2;
    const front = thickness / 2; // the +Z arris — where a hinge barrel actually sits
    switch (hingeEdge) {
        case 'l0':
            return { point: [0, -halfW, front], direction: [1, 0, 0] };
        case 'l1':
            return { point: [0, halfW, front], direction: [1, 0, 0] };
        case 'w0':
            return { point: [-halfL, 0, front], direction: [0, 1, 0] };
        case 'w1':
            return { point: [halfL, 0, front], direction: [0, 1, 0] };
    }
}

/** The midpoint of the edge opposite the hinge, in the panel's local frame (the free edge). */
function freeEdgeLocal(panel: Part, hingeEdge: 'l0' | 'l1' | 'w0' | 'w1'): Vec3 {
    const halfL = panel.size.l / 2;
    const halfW = panel.size.w / 2;
    switch (hingeEdge) {
        case 'l0':
            return [0, halfW, 0];
        case 'l1':
            return [0, -halfW, 0];
        case 'w0':
            return [halfL, 0, 0];
        case 'w1':
            return [-halfL, 0, 0];
    }
}

function quatOf(part: Part): THREE.Quaternion {
    const [rx, ry, rz] = part.transform.rot ?? [0, 0, 0];
    return new THREE.Quaternion().setFromEuler(
        new THREE.Euler(rx * DEG2RAD, ry * DEG2RAD, rz * DEG2RAD, 'XYZ'),
    );
}

function posOf(part: Part): THREE.Vector3 {
    const [x, y, z] = part.transform.pos;
    return new THREE.Vector3(x, y, z);
}

/** From each hinge edge toward the middle of the panel. */
export const INWARD: Record<'l0' | 'l1' | 'w0' | 'w1', Vec3> = {
    l0: [0, 1, 0],
    l1: [0, -1, 0],
    w0: [1, 0, 0],
    w1: [-1, 0, 0],
};

/** A surface hinge's pin on a door, in the panel's local frame. */
export interface HingePin {
    /** A point on the pin's axis, level with the middle of the hinge edge. */
    point: Vec3;
    /** The barrel's radius. */
    radius: number;
    /**
     * How the leaves lie when the door is shut. An inset door's are flat on the two front faces,
     * the barrel standing in front of the gap. An overlay door covers the cabinet's edge, so its
     * leaves are folded together between the two, let into the wood, with the barrel outside.
     */
    folded: boolean;
}

/** Where the pin of a door's butt, piano or T-hinge is; null for a concealed hinge. */
export function hingePin(
    panel: Part,
    thickness: number,
    door: Pick<Extract<Movable, { kind: 'door' }>, 'hinge' | 'style' | 'hingeEdge'>,
): HingePin | null {
    const model = doorHingeItem(door)?.model;
    if (model === undefined || !['buttHinge', 'pianoHinge', 'teeHinge'].includes(model.shape)) return null;
    const radius = (typeof model.knuckle === 'number' ? model.knuckle : 0.22) / 2;
    const [x, y, front] = hingeLineLocal(panel, thickness, door.hingeEdge).point;
    if (door.style === 'inset') return { point: [x, y, front + radius], radius, folded: false };
    const inward = INWARD[door.hingeEdge as keyof typeof INWARD];
    return {
        point: [x - inward[0] * radius, y - inward[1] * radius, -front],
        radius,
        folded: true,
    };
}

/**
 * The world hinge axis and pivot for a door, plus the direction its free edge travels when the
 * door opens. Exported for the renderer, which mounts the hinges on this same line.
 */
export function doorHinge(
    panel: Part,
    thickness: number,
    hingeEdge: 'l0' | 'l1' | 'w0' | 'w1',
    pin: HingePin | null = null,
): { pivot: THREE.Vector3; axis: THREE.Vector3; sign: number } {
    const quat = quatOf(panel);
    const local = hingeLineLocal(panel, thickness, hingeEdge);
    const pivot = new THREE.Vector3(...(pin?.point ?? local.point)).applyQuaternion(quat).add(posOf(panel));
    const axis = new THREE.Vector3(...local.direction).applyQuaternion(quat).normalize();

    // The door opens toward its show face: take the sign that sends the free edge that way.
    const normal = new THREE.Vector3(...frontNormal(panel));
    const free = new THREE.Vector3(...freeEdgeLocal(panel, hingeEdge))
        .applyQuaternion(quat)
        .add(posOf(panel));
    const velocity = new THREE.Vector3().crossVectors(axis, free.clone().sub(pivot));

    return { pivot, axis, sign: velocity.dot(normal) >= 0 ? 1 : -1 };
}

/** How far a leaf folds down when fully open: a quarter turn, hanging against the piece. */
export const LEAF_FOLD_RAD = Math.PI / 2;

/**
 * Where every movable part sits at `factor` open (0 = closed, 1 = fully open). Parts that belong
 * to no movable are absent from the map — the caller leaves them at their authored transform.
 */
export function openedPoses(
    spec: Spec,
    factor: number,
    config: OpenConfig = DEFAULT_OPEN_CONFIG,
): Map<string, OpenPose> {
    const poses = new Map<string, OpenPose>();
    const clamped = Math.min(1, Math.max(0, factor));
    const partsById = new Map<string, Part>(spec.parts.map((p) => [p.id, p]));
    const thicknessOf = (part: Part): number =>
        spec.materials.find((m) => m.id === part.materialId)?.thickness ?? 0;

    for (const movable of spec.movables ?? []) {
        const anchor = partsById.get(movableAnchorId(movable));
        if (anchor === undefined) {
            continue; // the linter reports the dangling ref; the view just leaves it closed
        }
        const members = movable.partIds
            .map((id: string) => partsById.get(id))
            .filter((part: Part | undefined): part is Part => part !== undefined);

        if (movable.kind === 'door') {
            applyDoor(spec, movable, anchor, members, thicknessOf(anchor), clamped, config, poses);
        } else if (movable.kind === 'leaf') {
            const { pivot, axis, sign } = leafHinge(
                anchor,
                thicknessOf(anchor),
                movable.hingeEdge,
                leafDrop(spec, movable),
            );
            swing(members, pivot, axis, sign * clamped * LEAF_FOLD_RAD, poses);
        } else {
            applyDrawer(anchor, members, thicknessOf, clamped, config, poses);
        }
    }

    return poses;
}

/**
 * A leaf's hinge line and fold: the hinge edge's LOWER arris (a leaf is stored raised, so its
 * underside is the face pointing down), and the sign that drops its free edge. `drop` lowers the
 * line below the underside, to the bottom of a box wing's aprons (see `leafDrop`).
 */
export function leafHinge(
    leaf: Part,
    thickness: number,
    hingeEdge: 'l0' | 'l1' | 'w0' | 'w1',
    drop = 0,
): { pivot: THREE.Vector3; axis: THREE.Vector3; sign: number; under: 1 | -1 } {
    const quat = quatOf(leaf);
    const up = new THREE.Vector3(0, 0, 1).applyQuaternion(quat).y;
    const under: 1 | -1 = up >= 0 ? -1 : 1;
    const local = hingeLineLocal(leaf, thickness, hingeEdge);
    const point = new THREE.Vector3(local.point[0], local.point[1], under * (thickness / 2 + drop));
    const pivot = point.applyQuaternion(quat).add(posOf(leaf));
    const axis = new THREE.Vector3(...local.direction).applyQuaternion(quat).normalize();
    const free = new THREE.Vector3(...freeEdgeLocal(leaf, hingeEdge)).applyQuaternion(quat).add(posOf(leaf));
    const velocity = new THREE.Vector3().crossVectors(axis, free.sub(pivot));
    return { pivot, axis, sign: velocity.y <= 0 ? 1 : -1, under };
}

/** Turns every member rigidly by `angle` about the line through `pivot` along `axis`. */
function swing(
    members: readonly Part[],
    pivot: THREE.Vector3,
    axis: THREE.Vector3,
    angle: number,
    poses: Map<string, OpenPose>,
): void {
    const rotation = new THREE.Quaternion().setFromAxisAngle(axis, angle);
    for (const member of members) {
        const centre = posOf(member).sub(pivot).applyQuaternion(rotation).add(pivot);
        const quat = rotation.clone().multiply(quatOf(member));
        poses.set(member.id, {
            pos: [centre.x, centre.y, centre.z],
            quat: [quat.x, quat.y, quat.z, quat.w],
        });
    }
}

/** How far a door opens when something stands beside its hinge edge: any further and it binds. */
const SQUARE_OPEN_DEG = 90;

/**
 * Whether opening a door to `swingDeg` runs it into the cabinet. Past square, the door crosses to
 * the far side of its pin, so it binds on wood standing there: a side it is set back behind, or,
 * for a door on folded leaves, a side it only partly covers.
 */
function bindsPastSquare(
    spec: Spec,
    panel: Part,
    thickness: number,
    door: Extract<Movable, { kind: 'door' }>,
    pin: HingePin | null,
    swingDeg: number,
): boolean {
    if (swingDeg <= SQUARE_OPEN_DEG) return false;
    const inward = INWARD[door.hingeEdge as keyof typeof INWARD];
    const [x, y, z] = pin?.point ?? hingeLineLocal(panel, thickness, door.hingeEdge).point;
    // Folded, the door's back passes behind the pin's plane this far beyond it; else at once.
    const past = Math.sin((swingDeg - SQUARE_OPEN_DEG) * DEG2RAD);
    const [out, depth] = pin?.folded === true ? [pin.radius / past + 0.01, -0.02] : [0.1, 0.1];
    const probe = new THREE.Vector3(x - inward[0] * out, y - inward[1] * out, z + depth)
        .applyQuaternion(quatOf(panel))
        .add(posOf(panel))
        .toArray();
    return spec.parts.some((part) => {
        if (door.partIds.includes(part.id)) return false;
        const { min, max } = aabbFromPart(
            part,
            spec.materials.find((m) => m.id === part.materialId)?.thickness ?? 0.75,
        );
        return probe.every((v, i) => v > min[i] && v < max[i]);
    });
}

/** How far a door on Blum hinges may open: square where the cabinet runs on past its front. */
export function hingedDoorLimit(spec: Spec, door: Extract<Movable, { kind: 'door' }>): number {
    const panel = spec.parts.find((p) => p.id === door.panelPartId);
    if (panel === undefined) return Infinity;
    const t = spec.materials.find((m) => m.id === panel.materialId)?.thickness ?? 0.75;
    return bindsPastSquare(spec, panel, t, door, null, 100) ? SQUARE_OPEN_DEG : Infinity;
}

function applyDoor(
    spec: Spec,
    movable: Extract<Movable, { kind: 'door' }>,
    panel: Part,
    members: readonly Part[],
    thickness: number,
    factor: number,
    config: OpenConfig,
    poses: Map<string, OpenPose>,
): void {
    if (blumBoring(movable.hinge) !== undefined) {
        // A door on Blum CLIP hinges has no pivot of ours: the hinge's own linkage moves it
        // (`openHingedDoors` in buildScene), so it gets no pose here.
        return;
    }
    const pin = hingePin(panel, thickness, movable);
    const { pivot, axis, sign } = doorHinge(panel, thickness, movable.hingeEdge, pin);
    const swing = bindsPastSquare(spec, panel, thickness, movable, pin, config.doorSwingDeg)
        ? SQUARE_OPEN_DEG
        : config.doorSwingDeg;
    const angle = sign * factor * swing * DEG2RAD;
    const rotation = new THREE.Quaternion().setFromAxisAngle(axis, angle);

    for (const member of members) {
        // Rigid: swing the member's centre about the hinge line and turn it by the same amount.
        const centre = posOf(member).sub(pivot).applyQuaternion(rotation).add(pivot);
        const quat = rotation.clone().multiply(quatOf(member));
        poses.set(member.id, {
            pos: [centre.x, centre.y, centre.z],
            quat: [quat.x, quat.y, quat.z, quat.w],
        });
    }
}

function applyDrawer(
    front: Part,
    members: readonly Part[],
    thicknessOf: (part: Part) => number,
    factor: number,
    config: OpenConfig,
    poses: Map<string, OpenPose>,
): void {
    const normal = frontNormal(front);
    // Travel a fraction of the box's own depth, so a full-open drawer stays engaged in its
    // slides the way a real stop holds it.
    const depth = extentAlong(members, thicknessOf, normal);
    const travel = factor * config.drawerTravelFraction * depth;

    for (const member of members) {
        const quat = quatOf(member);
        poses.set(member.id, {
            pos: [
                member.transform.pos[0] + normal[0] * travel,
                member.transform.pos[1] + normal[1] * travel,
                member.transform.pos[2] + normal[2] * travel,
            ],
            quat: [quat.x, quat.y, quat.z, quat.w],
        });
    }
}
