import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
    GRAIN_EDGE,
    GRAIN_END,
    GRAIN_FACE,
    GRAIN_SIDE_ATTRIBUTE,
    TINT_HUE,
    TINT_LIGHTNESS,
    TINT_SATURATION,
    partTint,
    shadeGrain,
    surfaceColorFor,
    woodMaterialProvider,
} from '@/engine/materials';
import { DISPLAY_EASE, withDisplayEase } from '@/engine/ease';
import type { Material, Op, Part } from '@/spec/types';

const ply: Material = {
    id: 'mat_ply34',
    type: 'sheet',
    name: 'Birch Plywood 3/4"',
    thickness: 0.75,
    sheetSize: { l: 96, w: 48 },
    grain: true,
};

const part = (id: string, ops: Op[] = []): Part =>
    ({
        id,
        name: id,
        materialId: ply.id,
        size: { l: 30, w: 12 },
        grainAxis: 'l',
        transform: { pos: [0, 0, 0] },
        ops,
    }) as Part;

describe('the wood look (8.8)', () => {
    it('tints each part a little, the same way every time', () => {
        const a = partTint('p_side');
        expect(partTint('p_side')).toEqual(a);
        expect(partTint('p_top')).not.toEqual(a);
        for (const id of ['p_side', 'p_top', 'p_shelf_1', 'x', '']) {
            const t = partTint(id);
            expect(Math.abs(t.h)).toBeLessThanOrEqual(TINT_HUE);
            expect(Math.abs(t.s)).toBeLessThanOrEqual(TINT_SATURATION);
            expect(Math.abs(t.l)).toBeLessThanOrEqual(TINT_LIGHTNESS);
        }
    });

    it('draws a part in its own tint and with its sawn ends, but leaves paint alone', () => {
        const provide = woodMaterialProvider(null);
        const wood = provide(ply, part('p_side')) as THREE.MeshStandardMaterial;
        expect(wood.color.getHex()).not.toBe(surfaceColorFor(ply));
        expect(wood.customProgramCacheKey()).toBe('sawn-sheet-l');

        const painted = { ...ply, appearance: { kind: 'paint', color: '#336699' } } as Material;
        const paint = provide(painted, part('p_side')) as THREE.MeshStandardMaterial;
        expect(paint.color.getHex()).toBe(0x336699);
        expect(paint.onBeforeCompile.toString()).not.toContain('vGrainSide');
    });

    it('marks the faces, the long edges and the sawn ends of a board', () => {
        const box = new THREE.BoxGeometry(30, 12, 0.75); // length along x, width along y
        shadeGrain(box, 'l');
        const sides = box.getAttribute(GRAIN_SIDE_ATTRIBUTE);
        const normals = box.getAttribute('normal');
        for (let i = 0; i < normals.count; i += 1) {
            const expected =
                Math.abs(normals.getX(i)) > 0.5
                    ? GRAIN_END
                    : Math.abs(normals.getY(i)) > 0.5
                      ? GRAIN_EDGE
                      : GRAIN_FACE;
            expect(sides.getX(i)).toBe(expected);
        }
    });

    it('softens the four edges a part does not already ease, and only in the view', () => {
        const eased = withDisplayEase(part('p_top'), 0.75, false);
        const eases = (eased.ops ?? []).filter((op) => op.type === 'ease');
        expect(eases.map((op) => op.edge).sort()).toEqual(['l0', 'l1', 'w0', 'w1']);
        expect(
            eases.every(
                (op) => op.type === 'ease' && op.profile === 'roundover' && op.radius === DISPLAY_EASE,
            ),
        ).toBe(true);

        const own = part('p_top', [{ type: 'ease', edge: 'l0', profile: 'roundover', radius: 0.25 } as Op]);
        const kept = withDisplayEase(own, 0.75, false).ops ?? [];
        expect(kept.filter((op) => op.type === 'ease' && op.edge === 'l0')).toHaveLength(1);
        expect(own.ops).toHaveLength(1); // the part itself is untouched

        const shaped = part('p_apron', [
            { type: 'curve', kind: 'arc', edge: 'l0', depth: 2 } as unknown as Op,
        ]);
        expect(withDisplayEase(shaped, 0.75, false)).toBe(shaped);
        expect(withDisplayEase(part('p_dowel'), 0.375, true).ops).toEqual([]);
        // Thin stock is softened less, so the roundover never eats the board.
        const thin = withDisplayEase(part('p_back'), 0.125, false).ops ?? [];
        expect(
            thin.every((op) => op.type === 'ease' && op.profile === 'roundover' && op.radius <= 0.125 / 4),
        ).toBe(true);
    });
});
