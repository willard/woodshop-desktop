// Types for the vendored procedural Blum CLIP 100° hinge (blum-clip-hinge.js). See HINGE_SPEC.md.
import type * as THREE from 'three';

/** A cubic link's two handles: [along, off, along, off] (fractions of its length, mm). */
export type LinkCurve = [number, number, number, number];

export interface BlumClipConfig {
    model: string;
    B1: [number, number];
    B2: [number, number];
    A1: [number, number];
    A2: [number, number];
    /** The links' curves, for `linkPath`. */
    outer: LinkCurve;
    inner: LinkCurve;
    /** Half a link's width. */
    linkHalf: number;
    /** The arm's side walls round the front pin, (x, z). */
    nose: [number, number][];
    cupX: number;
    cupR: number;
    cupDepth: number;
    windowHalf: number;
    maxDeg: number;
}

export const BLUM_CLIP_100: BlumClipConfig;

export interface LinkagePose {
    a1: [number, number];
    a2: [number, number];
    th: number;
}

export function solveLinkage(cfg?: BlumClipConfig): {
    maxDeg: number;
    pose(deg: number): LinkagePose;
    L1: number;
    L2: number;
};

/** A link's centre line in its own frame: arm pin at (0, 0), cup pin at (length, 0). */
export function linkPath(length: number, curve: LinkCurve, n?: number): [number, number][];

export interface BlumClipMaterials {
    metal: THREE.Material;
    cup: THREE.Material;
    dark: THREE.Material;
    link: THREE.Material;
}

export interface BlumClipHinge {
    group: THREE.Group;
    doorMount: THREE.Group;
    setOpen(deg: number): void;
    readonly openDeg: number;
    maxDeg: number;
    parts: {
        mountingPlate: THREE.Group;
        arm: THREE.Group;
        cup: THREE.Group;
        links: THREE.Group;
    };
    dispose(): void;
}

export function createBlumClipHinge(cfg?: BlumClipConfig, materials?: BlumClipMaterials): BlumClipHinge;

/** A curved link plate between heights y0..y1, with an eye round each pin. */
export function curvedLink(
    materials: BlumClipMaterials,
    length: number,
    curve: LinkCurve,
    half: number,
    y0: number,
    y1: number,
): THREE.Group;
