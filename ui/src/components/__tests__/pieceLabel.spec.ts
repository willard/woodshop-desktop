import { describe, it, expect } from 'vitest';
import { pieceLabel } from '../CutLayouts';

/** The width a label takes, by the same glyph estimate the diagram sizes with. */
const width = (name: string, font: number) => name.length * 0.62 * font;

describe('pieceLabel', () => {
    it('keeps a short name at the size the short side suggests', () => {
        expect(pieceLabel('Top', 36, 19)).toEqual({ font: 19 * 0.22, turned: false });
    });

    it('turns a long name up a tall, narrow piece and keeps it inside', () => {
        const { font, turned } = pieceLabel('Back Panel', 34, 38);
        expect(turned).toBe(true);
        expect(width('Back Panel', font)).toBeLessThanOrEqual(38);
    });

    it('shrinks a name too long for either side', () => {
        const name = 'Left drawer front, upper';
        const { font } = pieceLabel(name, 12, 12);
        expect(width(name, font)).toBeLessThanOrEqual(12);
    });
});
