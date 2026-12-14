/**
 * Wood materials for the renderer. Pure with respect to the spec: colour is a
 * deterministic function of the material id so a given design always looks the same.
 * A material's `appearance` (spec 1.20) turns it painted (flat colour, no grain), stained (the
 * grain under a tint), glass (clear) or metal.
 *
 * Grain is honoured via a procedural streak texture rotated to the part's grainAxis
 * (build-plan §3.1: grainAxis "l" runs along local +X). Texture generation needs a 2D
 * canvas context; when none is available (e.g. jsdom under Vitest) we fall back to a
 * flat colour, so the scene-graph builder stays testable without WebGL.
 */
import * as THREE from 'three';
import faceGrainUrl from './textures/face-grain.jpg?inline';
import type { Appearance, AppearanceKind, Material, Part, Species } from '../spec/types';

/** Warm shop-friendly wood tones (linear-ish sRGB hex). */
const WOOD_TONES = [0xb98a55, 0xc9a06a, 0xa9743f, 0xd8b483, 0x8a5a34, 0xcaa472] as const;

/** Species tints (spec 1.3): pale pine → dark walnut, reddish cherry. */
/** Per-species base tone. Exported so theming can assert wood stays legible (D74). */
export const SPECIES_TONES: Record<Species, number> = {
    pine: 0xdcb07a,
    oak: 0xc89a60,
    maple: 0xe8cd98,
    walnut: 0x7a5234,
    cherry: 0xa85d3a,
    cedar: 0xc07a52,
    // Pale and warm, a touch more yellow than maple: birch plywood's face.
    birch: 0xe2c28c,
};

/** A material factory the scene builder calls per part. */
export type MaterialProvider = (material: Material, part: Part) => THREE.Material;

function hashId(id: string): number {
    let h = 2166136261;
    for (let i = 0; i < id.length; i += 1) {
        h ^= id.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

/** Deterministic wood tone for a material: its species tint, else a stable id-hash tone. */
export function woodColorFor(material: Material): number {
    if (material.species !== undefined) {
        return SPECIES_TONES[material.species];
    }
    return WOOD_TONES[hashId(material.id) % WOOD_TONES.length];
}

export type { AppearanceKind };

function appearanceOf(material: Material): Appearance | undefined {
    return material.appearance as Appearance | undefined;
}

/**
 * The material as this part is finished: with the part's own appearance (spec 1.25) over the
 * material's, a door painted a different colour from its carcase. The same object when the part
 * has none, so everything keyed on the material still sees one material.
 */
export function finishedMaterial(material: Material, part: Pick<Part, 'appearance'>): Material {
    return part.appearance === undefined ? material : { ...material, appearance: part.appearance };
}

/** The colour each look takes when none is given. */
export const DEFAULT_LOOK_COLORS: Record<Exclude<AppearanceKind, 'wood'>, string> = {
    paint: '#f1ede4',
    stain: '#6b4423',
    glass: '#d8ebe6',
    metal: '#c9ccd1',
};

/** How much of the stain's colour covers the wood's own tone. */
export const STAIN_STRENGTH = 0.75;

/** How the material looks: its kind, bare wood when none is set. */
export function lookOf(material: Material): AppearanceKind {
    return appearanceOf(material)?.kind ?? 'wood';
}

function hexColor(value: string | undefined, fallback: string): number {
    const hex = value !== undefined && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
    return parseInt(hex.slice(1), 16);
}

/** The colour the part is drawn in: the wood's tone, the paint, the stained wood, the glass or metal. */
export function surfaceColorFor(material: Material): number {
    const look = appearanceOf(material);
    if (look === undefined || look.kind === 'wood') {
        return woodColorFor(material);
    }
    const color = hexColor(look.color, DEFAULT_LOOK_COLORS[look.kind]);
    if (look.kind !== 'stain') {
        return color;
    }
    return new THREE.Color(woodColorFor(material)).lerp(new THREE.Color(color), STAIN_STRENGTH).getHex();
}

/** Whether the grain texture shows: on bare and stained wood, not under paint, glass or metal. */
export function showsGrain(material: Material): boolean {
    const look = lookOf(material);
    return look === 'wood' || look === 'stain';
}

/** Flat-colour material — no canvas needed, used by tests and as a fallback. */
export function createFlatWoodMaterial(material: Material): THREE.MeshStandardMaterial {
    const color = surfaceColorFor(material);
    switch (lookOf(material)) {
        case 'paint':
            return new THREE.MeshStandardMaterial({
                color,
                roughness: 0.5,
                metalness: 0,
                vertexColors: true,
            });
        case 'glass':
            // Clear and see-through; it draws after the wood, and leaves no depth to hide what is behind.
            return new THREE.MeshPhysicalMaterial({
                color,
                roughness: 0.06,
                metalness: 0,
                transparent: true,
                opacity: 0.32,
                depthWrite: false,
                side: THREE.DoubleSide,
            });
        case 'metal':
            return new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.85 });
        default:
            return new THREE.MeshStandardMaterial({
                color,
                roughness: 0.68,
                metalness: 0,
                // Per-vertex shade from `shadeGrain`: end grain drinks light, so it reads darker.
                vertexColors: true,
            });
    }
}

/** How much darker end grain and long edges render than the faces. */
export const END_GRAIN_SHADE = 0.72;
export const EDGE_SHADE = 0.9;

/**
 * Shades a part's geometry by which way each face points relative to its grain: the faces stay
 * as they are, the long edges a touch darker, and the end grain clearly darker, the way a board
 * looks in the shop. Parts then separate from each other without outlines. Works on any part
 * geometry (boxes, extrusions, CSG output) because it reads only the normals.
 */
export function shadeGrain(geometry: THREE.BufferGeometry, grainAxis: Part['grainAxis']): void {
    const normals = geometry.getAttribute('normal');
    if (normals === undefined) {
        return;
    }
    // Local frame (§3.1): length along X, width along Y, thickness along Z.
    const along = grainAxis === 'w' ? 1 : 0;
    const across = along === 0 ? 1 : 0;
    const colors = new Float32Array(normals.count * 3);
    const sides = new Float32Array(normals.count);
    for (let i = 0; i < normals.count; i += 1) {
        const n = [normals.getX(i), normals.getY(i), normals.getZ(i)];
        const side =
            Math.abs(n[along]) > 0.6 ? GRAIN_END : Math.abs(n[across]) > 0.6 ? GRAIN_EDGE : GRAIN_FACE;
        const shade = side === GRAIN_END ? END_GRAIN_SHADE : side === GRAIN_EDGE ? EDGE_SHADE : 1;
        colors[i * 3] = shade;
        colors[i * 3 + 1] = shade;
        colors[i * 3 + 2] = shade;
        sides[i] = side;
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute(GRAIN_SIDE_ATTRIBUTE, new THREE.BufferAttribute(sides, 1));
}

/** Which side of the board a vertex is on, in `GRAIN_SIDE_ATTRIBUTE` (8.8). */
export const GRAIN_FACE = 0;
/** A long edge: along the grain, across the width. */
export const GRAIN_EDGE = 1;
/** The sawn end, across the grain. */
export const GRAIN_END = 2;
export const GRAIN_SIDE_ATTRIBUTE = 'grainSide';

/**
 * Draws what a saw reveals where the photo of the face grain would only smear (8.8): on lumber,
 * the growth rings across a sawn end, arcs round a pith below the board; on sheet goods, the
 * plies along every edge. Patched into the standard material so lights, shadows and the
 * environment stay as they are. `seed` moves the pith, so no two boards show the same rings.
 */
export function withSawnEnds(
    mat: THREE.MeshStandardMaterial,
    kind: 'lumber' | 'sheet',
    thickness: number,
    grainAlongWidth: boolean,
    seed: number,
): void {
    mat.onBeforeCompile = (shader) => {
        shader.uniforms.uThickness = { value: thickness };
        shader.uniforms.uSeed = { value: seed };
        shader.vertexShader = shader.vertexShader
            .replace(
                '#include <common>',
                `#include <common>\nattribute float ${GRAIN_SIDE_ATTRIBUTE};\nvarying float vGrainSide;\nvarying vec3 vLocal;`,
            )
            .replace(
                '#include <begin_vertex>',
                `#include <begin_vertex>\nvGrainSide = ${GRAIN_SIDE_ATTRIBUTE};\nvLocal = position;`,
            );
        const across = grainAlongWidth ? 'vLocal.x' : 'vLocal.y';
        const pattern =
            kind === 'sheet'
                ? `if (vGrainSide > 0.5) {
                    // Plies: thin layers through the thickness, every other one a shade darker, with a
                    // dark glue line between.
                    float plies = max(3.0, floor(uThickness / 0.11));
                    float at = (vLocal.z / uThickness + 0.5) * plies;
                    float layer = mod(floor(at), 2.0);
                    float glue = smoothstep(0.08, 0.0, abs(fract(at) - 0.5) - 0.42);
                    diffuseColor.rgb = diffuse * (0.92 + 0.08 * layer) * (1.0 - 0.35 * glue);
                }`
                : `if (vGrainSide > 1.5) {
                    // Rings round a pith a little below the board and off to one side.
                    vec2 pith = vec2((fract(uSeed * 0.137) - 0.5) * 4.0, -uThickness * (1.2 + fract(uSeed * 0.071) * 2.0));
                    float r = length(vec2(${across}, vLocal.z) - pith);
                    float ring = fract(r * 7.0 + sin(atan(vLocal.z - pith.y, ${across} - pith.x) * 9.0) * 0.04);
                    float late = smoothstep(0.55, 0.85, ring) * (1.0 - smoothstep(0.85, 1.0, ring));
                    diffuseColor.rgb = diffuse * (0.97 - 0.22 * late);
                }`;
        const along = grainAlongWidth ? 'vLocal.y' : 'vLocal.x';
        // The photo laid on by the part's own size, not its texture coordinates (which stretch one
        // copy over a whole face): GRAIN_TILE inches a copy, from a different spot on each board.
        const faceGrain = `#ifdef USE_MAP
                vec2 grainAt = vec2(${along}, vGrainSide < 0.5 ? ${across} : vLocal.z) / ${GRAIN_TILE.toFixed(1)};
                diffuseColor *= texture2D(map, grainAt + vec2(fract(uSeed * 0.618), fract(uSeed * 0.377)));
            #endif`;
        shader.fragmentShader = shader.fragmentShader
            .replace(
                '#include <common>',
                '#include <common>\nvarying float vGrainSide;\nvarying vec3 vLocal;\nuniform float uThickness;\nuniform float uSeed;',
            )
            .replace('#include <map_fragment>', `${faceGrain}\n${pattern}`);
    };
    // One program per pattern, shared by every part that draws it.
    mat.customProgramCacheKey = () => `sawn-${kind}-${grainAlongWidth ? 'w' : 'l'}`;
}

/**
 * The face grain (8.8): a photo of flat-sawn wood (ambientCG Wood048, CC0; see
 * `textures/README.md`), made grey and light so it adds figure without changing the wood's own
 * tone, which comes from the material. Inlined, so the 3D plan stays one file that works offline.
 * The grain runs along the image's width. Null where there is no DOM (tests); `onLoad` runs once
 * the image is decoded, for a view that draws only on request.
 */
export function createGrainTexture(onLoad?: () => void): THREE.Texture | null {
    if (typeof document === 'undefined') {
        return null;
    }
    // White until the photo has decoded: an image three cannot upload yet samples as black.
    const blank = document.createElement('canvas');
    blank.width = blank.height = 1;
    const ctx = blank.getContext('2d');
    if (ctx !== null) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, 1, 1);
    }
    const texture = new THREE.Texture<HTMLCanvasElement | HTMLImageElement>(blank);
    texture.needsUpdate = true;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.colorSpace = THREE.SRGBColorSpace;
    // Sharp at a glancing angle; three clamps this to what the GPU allows.
    texture.anisotropy = 8;
    texture.userData.shared = true;
    texture.userData.ready = new Promise<void>((resolve) => {
        const image = new Image();
        image.onload = () => {
            // Drop the 1 px GPU copy so the photo is uploaded at its own size.
            texture.dispose();
            texture.image = image;
            texture.needsUpdate = true;
            onLoad?.();
            resolve();
        };
        // Without the photo the wood is plain, never stuck: carry on.
        image.onerror = () => resolve();
        image.src = faceGrainUrl;
    });
    return texture;
}

/** Resolves once the grain photo is on the texture (or failed to load). */
export function grainReady(texture: THREE.Texture | null): Promise<void> {
    return (texture?.userData.ready as Promise<void> | undefined) ?? Promise.resolve();
}

/**
 * Frees a part material's texture unless it is the shared grain photo, which every part draws
 * with and its owner (the view, the film) disposes once at the end.
 */
export function disposeOwnMap(material: THREE.Material): void {
    const map = (material as THREE.MeshStandardMaterial).map;
    if (map && map.userData.shared !== true) {
        map.dispose();
    }
}

/** How many inches of board one copy of the grain photo covers, along and across the grain. */
export const GRAIN_TILE = 22;

/** How far a part's wood may drift from its material's tone (8.8), as HSL offsets. */
export const TINT_HUE = 0.008;
export const TINT_SATURATION = 0.05;
export const TINT_LIGHTNESS = 0.035;

/**
 * Each board a slightly different tone, as no two boards from a stack match: hue, saturation and
 * lightness offsets within ±TINT_*, from a hash of the part id, so the same part always gets the
 * same tint (in the editor, the 3D plan, the pictures and the video).
 */
export function partTint(id: string): { h: number; s: number; l: number } {
    // Three draws in [-1, 1) from the bytes of the id's hash.
    const hash = hashId(id);
    const draw = (shift: number): number => ((hash >>> shift) & 0xff) / 128 - 1;
    return { h: draw(0) * TINT_HUE, s: draw(8) * TINT_SATURATION, l: draw(16) * TINT_LIGHTNESS };
}

/** A part's own tint, and its sawn ends drawn (8.8), on bare and stained wood. */
function tinted(mat: THREE.MeshStandardMaterial, material: Material, part: Part): THREE.MeshStandardMaterial {
    if (showsGrain(material)) {
        const t = partTint(part.id);
        mat.color.offsetHSL(t.h, t.s, t.l);
        if (material.type === 'lumber' || material.type === 'sheet') {
            withSawnEnds(
                mat,
                material.type,
                material.thickness,
                part.grainAxis === 'w',
                hashId(part.id) % 1000,
            );
        }
    }
    return mat;
}

/**
 * Returns a MaterialProvider that applies wood colour plus, when supplied, the shared grain
 * texture, laid on by each part's size and grainAxis. Pass `grain: null` for the flat fallback.
 */
export function woodMaterialProvider(grain: THREE.Texture | null): MaterialProvider {
    return (material, part) => {
        if (grain === null || !showsGrain(material)) {
            return tinted(createFlatWoodMaterial(material), material, part);
        }
        const mat = tinted(createFlatWoodMaterial(material), material, part);
        // One shared photo: the shader lays it on by each part's size and grain direction
        // (`withSawnEnds`). Round stock has no faces to lay it on, so a dowel stays plain.
        if (material.type !== 'round') {
            mat.map = grain;
        }
        return mat;
    };
}
