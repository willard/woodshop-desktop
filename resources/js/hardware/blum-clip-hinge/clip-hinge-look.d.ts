import type { BlumClipConfig, BlumClipHinge, BlumClipMaterials } from './blum-clip-hinge.js';

/** The faked motion of the clip-on look, in the asset frame (x, z), millimetres. */
export const CLIP_LOOK: {
    /** The hidden point the door turns about. */
    pivot: [number, number];
    /** The link's pin in the arm's nose. */
    armPin: [number, number];
    /** The link's pin in the cup, in closed-pose (door) coordinates. */
    cupPin: [number, number];
    /** The U channel's length from the cup pin. */
    channel: number;
    /** The sliding bar's length from the arm pin. */
    slide: number;
    /** Half the channel's width. */
    linkHalf: number;
};

/** The CLIP hinge drawn like a common clip-on concealed hinge; same contract as createBlumClipHinge. */
export function createClipHinge(cfg?: BlumClipConfig, materials?: BlumClipMaterials): BlumClipHinge;
