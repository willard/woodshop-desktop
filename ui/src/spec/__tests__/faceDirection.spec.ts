import { describe, expect, it } from 'vitest';
import type { Part } from '@/spec';
import { faceDirection } from '../geometry';

const part = (rot: [number, number, number]): Part =>
    ({
        id: 'p',
        name: 'Panel',
        materialId: 'm',
        size: { l: 30, w: 12 },
        grainAxis: 'l',
        transform: { pos: [0, 0, 0], rot },
        ops: [],
        qty: 1,
        locked: false,
    }) satisfies Part;

describe('faceDirection', () => {
    it('names which way a standing panel faces', () => {
        expect(faceDirection(part([0, 0, 0]), 'front')).toBe('forward');
        expect(faceDirection(part([0, 0, 0]), 'back')).toBe('back');
    });

    it('says up or down for a part lying flat, so a shelf’s holes can go underneath', () => {
        const shelf = part([-90, 0, 0]);
        expect(faceDirection(shelf, 'front')).toBe('up');
        expect(faceDirection(shelf, 'back')).toBe('down');
        const flipped = part([90, 0, 0]);
        expect(faceDirection(flipped, 'front')).toBe('down');
    });

    it('says left or right for a side panel', () => {
        expect(faceDirection(part([0, 90, 0]), 'front')).toBe('right');
        expect(faceDirection(part([0, -90, 0]), 'front')).toBe('left');
    });
});
