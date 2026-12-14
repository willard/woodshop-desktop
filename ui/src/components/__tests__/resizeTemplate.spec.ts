import { describe, it, expect } from 'vitest';
import { readSizes } from '../ResizeTemplateDialog';
import { wasm } from '@/domain';
import type { Spec } from '@/spec';
import bookshelf from '../../../../resources/templates/bookshelf.json';

const resize = { width: { at: [0], min: 20, max: 42 }, height: { at: [36], min: 36, max: 84 } };
const typed = { width: '36', depth: 'whatever', height: '48' };

describe('sizing a template', () => {
    it('reads only the sizes that can change, and asks for one left blank', () => {
        expect(readSizes(typed, resize, Number)).toEqual({ to: { width: 36, height: 48 } });
        expect(readSizes({ ...typed, height: ' ' }, resize, (s) => (s ? Number(s) : null))).toEqual({
            error: 'Give the height.',
        });
    });

    it('resizes the bookshelf through the core, every shelf the new width', () => {
        const spec = wasm.parseSpec(bookshelf) as Spec;
        const out = wasm.resizeSpec(spec, { width: 36, height: 48 }, 'fraction') as Spec;
        const shelves = out.parts.filter((p) => p.name.startsWith('Shelf'));
        expect(shelves.map((p) => p.size.l)).toEqual([34.5, 34.5, 34.5]);
        expect(() => wasm.resizeSpec(spec, { width: 60 }, 'fraction')).toThrow(
            'The width of Bookshelf can be 20" to 42".',
        );
    });
});
