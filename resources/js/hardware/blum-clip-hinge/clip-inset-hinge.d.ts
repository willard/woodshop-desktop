import type { BlumClipHinge, BlumClipMaterials, LinkagePose } from './blum-clip-hinge.js';

/** The inset CLIP hinge's sizes and pins, millimetres, in the asset frame (x, z). */
export interface BlumInsetConfig {
    model: string;
    gap: number;
    door: number;
    B1: [number, number];
    B2: [number, number];
    A1: [number, number];
    A2: [number, number];
    cupX: number;
    cupR: number;
    cupDepth: number;
    flange: [number, number];
    flangeHalf: number;
    flangeHeight: number;
    rim: number;
    notch: number;
    mouth: number;
    plateScrew: number;
    maxDeg: number;
    top: [number, number][];
    under: [number, number][];
}

export const BLUM_CLIP_100_INSET: BlumInsetConfig;

export function solveInsetLinkage(cfg?: BlumInsetConfig): {
    maxDeg: number;
    pose(deg: number): LinkagePose;
    L1: number;
    L2: number;
};

/** The inset CLIP hinge; same contract as createBlumClipHinge. */
export function createClipInsetHinge(cfg?: BlumInsetConfig, materials?: BlumClipMaterials): BlumClipHinge;
