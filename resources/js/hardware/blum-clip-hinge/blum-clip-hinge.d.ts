// Types for the vendored procedural Blum CLIP 100° hinge (blum-clip-hinge.js). See HINGE_SPEC.md.
import type * as THREE from 'three';

export interface BlumClipConfig {
    model: string;
    B1: [number, number];
    B2: [number, number];
    A1: [number, number];
    A2: [number, number];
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
