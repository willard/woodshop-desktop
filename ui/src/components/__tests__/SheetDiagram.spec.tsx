import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { SheetDiagram } from '../CutLayouts';
import type { CutList } from '@/cutlist/types';

const plan = {
    materialId: 'ply',
    materialName: 'Plywood',
    sheetSize: { l: 96, w: 48 },
    sheetCount: 1,
    placements: [],
    leftovers: [{ sheet: 0, x: 0, y: 0, l: 40, w: 20 }],
    waste: 0.5,
} as unknown as CutList['sheets'][number];

/** Every colour written straight onto the drawing, which no theme can change. */
const fixed = (el: Element) =>
    [...el.querySelectorAll('rect, text')].flatMap((e) =>
        ['fill', 'stroke'].map((a) => e.getAttribute(a)).filter((v) => v?.startsWith('#')),
    );

describe('SheetDiagram colours', () => {
    it('takes them from the theme on screen', () => {
        const { container } = render(<SheetDiagram plan={plan} sheet={0} />);
        expect(fixed(container)).toEqual([]);
    });

    it('keeps its own light ones on paper', () => {
        const { container } = render(<SheetDiagram plan={plan} sheet={0} paper />);
        expect(fixed(container)).toContain('#fafaf9');
    });
});
