/**
 * A part's own finish over its material's (spec 1.25): a door painted a different colour from the
 * carcase, a bare top on a painted base.
 */
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { buildSpecGroup } from '@/engine/buildScene';
import { SetPartAppearance } from '@/engine/commands';
import { finishedMaterial, surfaceColorFor, woodColorFor, createFlatWoodMaterial } from '@/engine/materials';
import { parseSpec } from '@/spec';
import type { Spec } from '@/spec/types';

function cabinet(): Spec {
    return parseSpec({
        specVersion: '1.25',
        units: 'in',
        name: 'Cabinet',
        materials: [
            {
                id: 'ply',
                type: 'sheet',
                name: 'Ply',
                thickness: 0.75,
                sheetSize: { l: 96, w: 48 },
                appearance: { kind: 'paint', color: '#f1ede4', name: 'Warm white' },
            },
        ],
        parts: [
            {
                id: 'p_side',
                name: 'Side',
                materialId: 'ply',
                size: { l: 24, w: 12 },
                transform: { pos: [0, 12, 0] },
            },
            {
                id: 'p_door',
                name: 'Door',
                materialId: 'ply',
                size: { l: 24, w: 12 },
                transform: { pos: [8, 12, 6] },
            },
            {
                id: 'p_top',
                name: 'Top',
                materialId: 'ply',
                size: { l: 24, w: 12 },
                transform: { pos: [0, 24, 0] },
            },
        ],
    });
}

const colourOf = (group: THREE.Group, id: string): number =>
    ((group.getObjectByName(id) as THREE.Mesh).material as THREE.MeshStandardMaterial).color.getHex();

describe('a part finished on its own (spec 1.25)', () => {
    it('keeps the material when the part has no finish of its own', () => {
        const material = cabinet().materials[0];
        expect(finishedMaterial(material, {})).toBe(material);
    });

    it('draws a painted door in its own colour and the rest in the material’s', () => {
        const spec = cabinet();
        const painted = new SetPartAppearance(['p_door'], {
            kind: 'paint',
            color: '#2b3a55',
            name: 'Navy',
        }).do(spec);
        const group = buildSpecGroup(painted);
        expect(colourOf(group, 'p_door')).toBe(0x2b3a55);
        expect(colourOf(group, 'p_side')).toBe(0xf1ede4);
    });

    it('shows bare wood on a part left unpainted on a painted material', () => {
        const spec = cabinet();
        const bare = new SetPartAppearance(['p_top'], { kind: 'wood' }).do(spec);
        const material = finishedMaterial(
            bare.materials[0],
            bare.parts.find((p) => p.id === 'p_top')!,
        );
        expect(surfaceColorFor(material)).toBe(woodColorFor(bare.materials[0]));
        expect(createFlatWoodMaterial(material).vertexColors).toBe(true);
    });

    it('finishes several parts in one step and undoes back to each one’s own', () => {
        const spec = cabinet();
        const first = new SetPartAppearance(['p_top'], { kind: 'stain', color: '#6b4423' }).do(spec);
        const both = new SetPartAppearance(['p_door', 'p_top'], { kind: 'paint', color: '#7c2a25' });
        const done = both.do(first);
        expect(done.parts.filter((p) => p.appearance?.color === '#7c2a25').map((p) => p.id)).toEqual([
            'p_door',
            'p_top',
        ]);
        const undone = both.undo(done);
        expect(undone.parts.find((p) => p.id === 'p_door')!.appearance).toBeUndefined();
        expect(undone.parts.find((p) => p.id === 'p_top')!.appearance).toEqual({
            kind: 'stain',
            color: '#6b4423',
        });
    });

    it('goes back to the material’s look', () => {
        const spec = new SetPartAppearance(['p_door'], { kind: 'paint', color: '#262626' }).do(cabinet());
        const back = new SetPartAppearance(['p_door'], undefined).do(spec);
        expect('appearance' in back.parts.find((p) => p.id === 'p_door')!).toBe(false);
    });

    it('refuses glass or metal on a part: those belong to a material', () => {
        const raw = structuredClone(cabinet()) as unknown as { parts: Record<string, unknown>[] };
        raw.parts[1].appearance = { kind: 'glass' };
        expect(() => parseSpec(raw as unknown as Spec)).toThrow();
    });
});
