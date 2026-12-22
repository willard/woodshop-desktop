/**
 * The Blum CLIP 100° hinge as a hardware asset: the vendored procedural model in
 * `resources/js/hardware/blum-clip-hinge/` (see its HINGE_SPEC.md), placed with ONE transform and
 * swung by its own four-bar linkage instead of a pivot of ours.
 *
 * The asset's frame (millimetres): x from the cabinet side's inner face into the box, y along the
 * hinge edge, z out of the door's back face through the door; the door's hinge edge is at
 * x = -16 and the cup centre at x = `cupX`. `blumGroupMatrix` maps that onto the locked part frame
 * (§3.1, inches), and it is the only place the two frames meet. The door is driven only by the
 * hinge: `setOpen(deg)`, with the door following `hinge.doorMount` (see `openHingedDoors`).
 */
import * as THREE from 'three';
import {
    BLUM_CLIP_100,
    type BlumClipHinge,
    type BlumClipMaterials,
} from '../../../resources/js/hardware/blum-clip-hinge/blum-clip-hinge.js';
// Drawn like a common clip-on concealed hinge (cross plate, box arm, U-channel link, flange with
// an octagonal opening), on the Blum model's linkage and frame.
import { createClipHinge } from '../../../resources/js/hardware/blum-clip-hinge/clip-hinge-look.js';
import { createClipInsetHinge } from '../../../resources/js/hardware/blum-clip-hinge/clip-inset-hinge.js';
import catalog from '../../../resources/hardware.json';
import type { Vec3 } from '../spec/types';

const MM = 1 / 25.4;

/** The overlay HINGE_SPEC.md assumes: the door's hinge edge 16 mm past the side's inner face. */
export const BLUM_OVERLAY = 16 * MM;

/** The gap the inset hinge assumes: the door's hinge edge 1.5 mm inside the side's inner face. */
export const BLUM_INSET_GAP = 1.5 * MM;

/** What a catalog `model.asset` draws, and how far the side's inner face is in from the door's edge. */
const ASSETS: Record<
    string,
    { toInnerFace: number; create: (materials: BlumClipMaterials) => BlumClipHinge }
> = {
    blumClip100: {
        toInnerFace: BLUM_OVERLAY,
        create: (materials) => createClipHinge(BLUM_CLIP_100, materials),
    },
    blumClip100Inset: {
        toInnerFace: -BLUM_INSET_GAP,
        create: (materials) => createClipInsetHinge(undefined, materials),
    },
};

function assetOf(model: object | undefined) {
    const asset = (model as { asset?: unknown } | undefined)?.asset;
    return typeof asset === 'string' ? ASSETS[asset] : undefined;
}

/** True when a catalog model asks for one of the Blum assets. */
export function isBlumModel(model: object | undefined): boolean {
    return assetOf(model) !== undefined;
}

/** The catalog items drawn with the asset, by id, with their cup's boring (inches). */
const BLUM_ITEMS = new Map<string, number>(
    (catalog.items as { id: string; model: { asset?: string; boring?: number } }[])
        .filter((item) => isBlumModel(item.model))
        .map((item) => [item.id, item.model.boring ?? 22.5 * MM]),
);

/** The cup's boring for a hinge id drawn with the asset, or undefined for any other hinge. */
export function blumBoring(hingeId: string | undefined): number | undefined {
    return hingeId === undefined ? undefined : BLUM_ITEMS.get(hingeId);
}

/**
 * THE one transform on `hinge.group`, mapping the asset's frame (HINGE_SPEC.md) onto a door panel's
 * local frame (§3.1): millimetres to inches; x = 0 on the cabinet side's inner face and +x into the
 * box; z = 0 on the door's back face when closed and +z out through the door; y along the hinge
 * edge, 0 at the hinge's centre height.
 *
 * `edge` is the point on the hinge edge at the back face and the hinge's height, `inward` points
 * from the hinge edge toward the free edge, `front` is the show face's normal, and `toInnerFace` is
 * how far along `inward` from `edge` the side's inner face is (the overlay; an inset door's gap,
 * negative). It is a
 * proper rotation: a hinge on the opposite edge is the same hinge turned over, never mirrored.
 */
export function blumGroupMatrix(edge: Vec3, inward: Vec3, front: Vec3, toInnerFace: number): THREE.Matrix4 {
    const x = new THREE.Vector3(...inward).normalize();
    const z = new THREE.Vector3(...front).normalize();
    const y = new THREE.Vector3().crossVectors(z, x);
    const origin = new THREE.Vector3(...edge).addScaledVector(x, toInnerFace);
    return new THREE.Matrix4()
        .makeBasis(x, y, z)
        .scale(new THREE.Vector3(MM, MM, MM))
        .setPosition(origin);
}

/** The asset's four materials from our hardware finish: the cup shell is open, so double-sided. */
const DERIVED = new WeakMap<THREE.Material, BlumClipMaterials>();
function blumMaterials(base: THREE.MeshStandardMaterial): BlumClipMaterials {
    let made = DERIVED.get(base);
    if (made === undefined) {
        const cup = base.clone();
        cup.side = THREE.DoubleSide;
        const dark = base.clone();
        dark.color.multiplyScalar(0.62);
        dark.roughness = Math.min(1, base.roughness + 0.12);
        made = { metal: base, cup, dark, link: base };
        DERIVED.set(base, made);
    }
    return made;
}

/**
 * One hinge for a catalog `model`, closed, on the door whose hinge edge is at `edge` (see
 * `blumGroupMatrix`).
 */
export function createDoorHinge(
    model: object,
    edge: Vec3,
    inward: Vec3,
    front: Vec3,
    base: THREE.MeshStandardMaterial,
): BlumClipHinge {
    const { toInnerFace, create } = assetOf(model)!;
    const hinge = create(blumMaterials(base));
    hinge.setOpen(0);
    blumGroupMatrix(edge, inward, front, toInnerFace).decompose(
        hinge.group.position,
        hinge.group.quaternion,
        hinge.group.scale,
    );
    return hinge;
}
