/**
 * Convenience types derived from the generated Zod schema (types only — validation runs in the
 * Rust core). `Spec` is the parsed shape, with schema defaults filled; these are indexed views.
 */
import type { Spec } from './schema.generated';

export type { Spec };

export type Material = Spec['materials'][number];
export type Part = Spec['parts'][number];
/** A part's own finish over its material's (1.25): wood, paint or stain. */
export type PartAppearance = NonNullable<Part['appearance']>;
export type Joint = NonNullable<Spec['joints']>[number];
export type Group = NonNullable<Spec['groups']>[number];
export type Movable = NonNullable<Spec['movables']>[number];
/** One piece of catalog hardware mounted on a part (spec 1.15). */
export type HardwareMount = NonNullable<Spec['hardware']>[number];
/** Something shown with the piece but not built, such as a tote on a tote rack (spec 1.22). */
export type Prop = NonNullable<Spec['props']>[number];
/** A 3D model imported from a file for props to show (spec 1.22); its GLB is kept by hash. */
export type ImportedModel = NonNullable<Spec['models']>[number];
/** A side of a part hardware can mount on: a face or an edge, in the local frame. */
export type Side = HardwareMount['side'];
export type Op = Part['ops'] extends readonly (infer O)[] | undefined ? O : never;

/** How a material looks once finished (spec 1.20). */
export type AppearanceKind = 'wood' | 'paint' | 'stain' | 'glass' | 'metal';
export interface Appearance {
    kind: AppearanceKind;
    /** `#rrggbb`. */
    color?: string;
    /** What the colour is called on the can. */
    name?: string;
}

/** Wood species preset (spec 1.3) — drives renderer tint and cut-list labels. */
export type Species = NonNullable<Material['species']>;

/** Local-frame axis label (build-plan §3.1). */
export type Axis = 'l' | 'w';

/** Local-frame edge label (build-plan §3.1): l0/l1 run along the length, w0/w1 along the width. */
export type Edge = 'l0' | 'l1' | 'w0' | 'w1';

/** A 3-tuple of inches, [x, y, z], y-up in world space. */
export type Vec3 = readonly [number, number, number];
