import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { Fractions } from '../Fractions';

describe('Fractions', () => {
    it('sets only the fractions as fractions, and keeps the text as it was', () => {
        const text = '36 9/16" × 19" × 11/16"';
        const { container } = render(<Fractions text={text} />);
        expect(container.textContent).toBe(text);
        expect([...container.querySelectorAll('.diagonal-fractions')].map((e) => e.textContent)).toEqual([
            '9/16',
            '11/16',
        ]);
    });

    it('draws a fraction close to its whole number, and only then', () => {
        const { container } = render(<Fractions text={'36 9/16" × 11/16"'} />);
        const tight = [...container.querySelectorAll('span')].filter((e) => e.textContent === ' ');
        expect(tight).toHaveLength(1);
        expect(tight[0].nextElementSibling?.textContent).toBe('9/16');
    });

    it('leaves a size with no fraction alone', () => {
        const { container } = render(<Fractions text="450 mm" />);
        expect(container.innerHTML).toBe('450 mm');
    });
});
