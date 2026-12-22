/**
 * The hardware a door or drawer hangs on, as geometry (§3.3, spec 1.12) — hinges, knobs, and
 * slide rails. Small deliberately: at furniture zoom a hinge is a few pixels, so these read as
 * "there is metal here" rather than modelling a particular manufacturer's leaf pattern.
 *
 * Placement is the caller's job (movablePlacement.ts); everything here is centred on its own
 * origin, oriented for a mount whose outward direction is +Z.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Trim } from './hardwarePrimitives';

/** A butt hinge's barrel length — the visible bit down the edge of a door. */
export const HINGE_LENGTH = 2;

const BARREL_RADIUS = 0.15;
const LEAF_THICKNESS = 0.08;
const LEAF_REACH = 0.75;

/**
 * A hinge: the barrel plus one leaf. Built with the barrel on the origin running along local Y
 * (the hinge line) and the leaf reaching along −Z, so the caller only has to place and aim it.
 */
export function hingeGeometry(): THREE.BufferGeometry {
    const barrel = new THREE.CylinderGeometry(BARREL_RADIUS, BARREL_RADIUS, HINGE_LENGTH, 12);
    const leaf = new THREE.BoxGeometry(LEAF_THICKNESS, HINGE_LENGTH * 0.9, LEAF_REACH);
    leaf.translate(0, 0, -LEAF_REACH / 2 - BARREL_RADIUS / 2);

    const merged = mergeGeometries([barrel, leaf], false);
    barrel.dispose();
    leaf.dispose();
    return merged ?? new THREE.CylinderGeometry(BARREL_RADIUS, BARREL_RADIUS, HINGE_LENGTH, 12);
}

/** A knob: a short post with a round head, standing along +Z from the face it mounts on. */
export function knobGeometry(): THREE.BufferGeometry {
    const post = new THREE.CylinderGeometry(0.12, 0.12, 0.5, 12);
    post.rotateX(Math.PI / 2);
    post.translate(0, 0, 0.25);
    const head = new THREE.SphereGeometry(0.35, 14, 10);
    head.translate(0, 0, 0.6);

    const merged = mergeGeometries([post, head], false);
    post.dispose();
    head.dispose();
    return merged ?? new THREE.SphereGeometry(0.35, 14, 10);
}

/** A slide rail: a thin bar running the length of the drawer box along local Z. */
export function slideRailGeometry(length: number): THREE.BufferGeometry {
    return new THREE.BoxGeometry(0.1, 0.75, Math.max(length, 0.5));
}

/**
 * Brushed nickel. Kept light and only slightly metallic: the scene has no environment to reflect,
 * so a truly metallic surface renders near black and disappears against wood.
 */
export function createHardwareMaterial(finish?: Finish): THREE.MeshStandardMaterial {
    // Brushed steel: a metal needs something to reflect, which the scene's room light provides.
    const look = finish === undefined ? STEEL : FINISH_LOOKS[finish];
    return new THREE.MeshStandardMaterial(look);
}

/** A metal finish for visible hardware (spec 1.16); absent is plain steel. */
export type Finish = 'nickel' | 'black' | 'brass' | 'bronze';

const STEEL = { color: 0xd4d7dc, metalness: 0.85, roughness: 0.45 };
/** Each finish as the scene draws it: a tint, and how much it shines. */
export const FINISH_LOOKS: Record<Finish, { color: number; metalness: number; roughness: number }> = {
    nickel: { color: 0xc8c4ba, metalness: 0.85, roughness: 0.38 },
    black: { color: 0x26262a, metalness: 0.35, roughness: 0.62 },
    brass: { color: 0xd1a54a, metalness: 0.9, roughness: 0.32 },
    bronze: { color: 0x5a3e2b, metalness: 0.7, roughness: 0.5 },
};

/** What isn't metal on a piece of hardware: tyres and dampers, nylon rollers, a rope handle. */
const TRIM_LOOKS: Record<Trim, { color: number; metalness: number; roughness: number }> = {
    rubber: { color: 0x2a2a2d, metalness: 0, roughness: 0.75 },
    white: { color: 0xe9e6dd, metalness: 0, roughness: 0.55 },
    rope: { color: 0xb79a6b, metalness: 0, roughness: 0.95 },
};
const trimMaterials = new Map<Trim, THREE.MeshStandardMaterial>();

/**
 * The materials for a piece of hardware: its metal, or one material a group when some of it is
 * rubber, nylon or rope (`merge` in hardwarePrimitives.ts). The finish only changes the metal.
 */
export function dressed(
    geometry: THREE.BufferGeometry,
    metal: THREE.Material,
): THREE.Material | THREE.Material[] {
    const trims = geometry.userData.trims as (Trim | null)[] | undefined;
    if (trims === undefined) return metal;
    return trims.map((trim) => {
        if (trim === null) return metal;
        let material = trimMaterials.get(trim);
        if (material === undefined) {
            material = new THREE.MeshStandardMaterial(TRIM_LOOKS[trim]);
            trimMaterials.set(trim, material);
        }
        return material;
    });
}

/** One material per finish, shared by every piece in it. */
export function hardwareMaterials(): (finish?: Finish) => THREE.MeshStandardMaterial {
    const made = new Map<string, THREE.MeshStandardMaterial>();
    return (finish) => {
        const key = finish ?? 'steel';
        let material = made.get(key);
        if (material === undefined) {
            material = createHardwareMaterial(finish);
            made.set(key, material);
        }
        return material;
    };
}
