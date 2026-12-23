/** The size labels the engine placed (see `engine/sizeLabels.ts`), drawn over the 3D view. */
import type { PlacedSize } from '@/engine/sizeLabels';

export function SizeLabels({ labels }: { labels: readonly PlacedSize[] }) {
    return (
        <>
            {labels.map((label, i) => (
                <div
                    key={i}
                    className="bg-tape text-tape-ink border-tape-ink/30 pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-1/2 rounded-md border px-1.5 py-0.5 text-[13px] font-semibold whitespace-nowrap tabular-nums shadow-sm"
                    style={{ left: `${label.x}px`, top: `${label.y}px` }}
                    data-testid="size-label"
                >
                    {label.text}
                </div>
            ))}
        </>
    );
}
