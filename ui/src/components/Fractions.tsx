/**
 * A size with its fractions set as fractions: `36 9/16"` keeps 36 as it is and draws 9/16
 * diagonally. The font feature goes on the fraction alone; on a whole line some fonts turn every
 * digit into a numerator.
 */
export function Fractions({ text }: { text: string }) {
    // Splitting on a captured group leaves the fractions at the odd places.
    return text.split(/(\d+\/\d+)/).map((part, i) =>
        i % 2 ? (
            <span key={i} className="diagonal-fractions">
                {part}
            </span>
        ) : (
            part
        ),
    );
}
