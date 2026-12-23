import { Fragment } from 'react';

/**
 * A size with its fractions set as fractions: `36 9/16"` keeps 36 as it is and draws 9/16
 * diagonally, close beside it so the two read as one number. The font feature goes on the fraction
 * alone; on a whole line some fonts turn every digit into a numerator.
 */
export function Fractions({ text }: { text: string }) {
    // Splitting on two captured groups gives: text, the space after a whole number, the fraction.
    const parts = text.split(/((?<=\d) )?(\d+\/\d+)/);
    return parts.map((part, i) => {
        if (i % 3 === 0) return <Fragment key={i}>{part}</Fragment>;
        if (part === undefined) return null;
        return (
            <span key={i} className={i % 3 === 1 ? '-mr-[0.14em]' : 'diagonal-fractions'}>
                {part}
            </span>
        );
    });
}
