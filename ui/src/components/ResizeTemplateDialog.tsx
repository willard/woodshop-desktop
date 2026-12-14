/**
 * Resize a template (Phase 8.6): its width, depth and height within the ranges its stretch planes
 * allow (`meta.resize`, spec 1.23), the drawing and what to buy following as you type, then made a
 * project like any other. The stretching lives in the core (`woodshop-core::resize`).
 */
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, type SpecResize, type TemplateSummary } from '@/app/api';
import { plural } from '@/app/format';
import { computeCutList } from '@/cutlist';
import { wasm } from '@/domain';
import type { Spec } from '@/spec';
import { len, lenValue, parseLen, unitSuffix, useUnits } from '@/lib/display';
import { Modal } from './Modal';
import { Field, TextInput } from './form';

type Dim = 'width' | 'depth' | 'height';
const DIMS: { key: Dim; label: string }[] = [
    { key: 'width', label: 'Width' },
    { key: 'depth', label: 'Depth' },
    { key: 'height', label: 'Height' },
];

/** The sizes asked for, in inches, for the ones that can change; or what to fix, in words. */
export function readSizes(
    typed: Record<Dim, string>,
    resize: SpecResize,
    parse: (s: string) => number | null = parseLen,
): { to: Partial<Record<Dim, number>> } | { error: string } {
    const to: Partial<Record<Dim, number>> = {};
    for (const { key, label } of DIMS) {
        if (!resize[key]) continue;
        const value = parse(typed[key].trim());
        if (value === null) return { error: `Give the ${label.toLowerCase()}.` };
        to[key] = value;
    }
    return { to };
}

export function ResizeTemplateDialog({
    template,
    onCreate,
    onClose,
}: {
    template: TemplateSummary & { resize: SpecResize; overall: NonNullable<TemplateSummary['overall']> };
    onCreate: (name: string, spec: Spec) => void;
    onClose: () => void;
}) {
    const units = useUnits();
    const base = useQuery({
        queryKey: ['template', template.id],
        queryFn: () => api.getTemplate(template.id),
        staleTime: Infinity,
    });
    const start = (): Record<Dim, string> => ({
        width: lenValue(template.overall.width),
        depth: lenValue(template.overall.depth),
        height: lenValue(template.overall.height),
    });
    const [typed, setTyped] = useState(start);
    const [view, setView] = useState<'front' | 'side'>('front');

    const result = useMemo((): { spec: Spec; svg: string; buy: string } | { error: string } | null => {
        if (!base.data) return null;
        const sizes = readSizes(typed, template.resize);
        if ('error' in sizes) return sizes;
        try {
            const spec = wasm.resizeSpec(base.data, sizes.to, units) as Spec;
            const totals = computeCutList(spec).totals;
            const buy = [
                plural(spec.parts.length, 'part'),
                totals.sheetCount > 0 ? plural(totals.sheetCount, 'sheet') : null,
                totals.sheetCount === 0 && totals.boardFeet > 0
                    ? `${totals.boardFeet.toFixed(1)} bd ft`
                    : null,
                totals.estimatedCost === null ? null : `about $${Math.round(totals.estimatedCost)}`,
            ]
                .filter(Boolean)
                .join(' · ');
            return { spec, svg: wasm.elevationSvg(spec, view, units), buy };
        } catch (e) {
            return { error: e instanceof Error ? e.message : String(e) };
        }
    }, [base.data, typed, template.resize, view, units]);

    return (
        <Modal onClose={onClose} testId="resize-template" className="max-w-2xl">
            <h2 className="mb-1 text-[15px] font-semibold">Size the {template.name.toLowerCase()}</h2>
            <p className="text-muted mb-3 text-[13px]">
                Every part, cut and shelf follows the sizes. It opens as your own copy, to change like any
                other.
            </p>
            <div className="grid gap-4 sm:grid-cols-[1fr_1.3fr]">
                <div className="grid content-start gap-2">
                    {DIMS.map(({ key, label }) => {
                        const range = template.resize[key];
                        return (
                            <Field key={key} label={`${label} (${unitSuffix()})`}>
                                {range ? (
                                    <>
                                        <TextInput
                                            value={typed[key]}
                                            inputMode="decimal"
                                            data-testid={`resize-${key}`}
                                            onChange={(e) => setTyped({ ...typed, [key]: e.target.value })}
                                        />
                                        <span
                                            className="text-faint mt-0.5 block text-xs"
                                            data-testid={`resize-${key}-range`}
                                        >
                                            {len(range.min, units)} to {len(range.max, units)}
                                        </span>
                                    </>
                                ) : (
                                    <span className="text-muted block py-1.5 text-[13px]">
                                        {len(template.overall[key], units)}, fixed
                                    </span>
                                )}
                            </Field>
                        );
                    })}
                    <button
                        className="text-accent justify-self-start text-xs hover:underline"
                        onClick={() => setTyped(start())}
                        data-testid="resize-reset"
                    >
                        Back to {len(template.overall.width, units)} × {len(template.overall.depth, units)} ×{' '}
                        {len(template.overall.height, units)}
                    </button>
                </div>
                <div className="flex min-h-64 flex-col">
                    {result === null ? (
                        <p className="bg-surface-2 text-muted flex flex-1 items-center justify-center rounded-xl text-[13px]">
                            {base.isError ? 'Couldn’t open the template.' : 'Opening…'}
                        </p>
                    ) : 'error' in result ? (
                        <p
                            className="bg-surface-2 text-muted flex flex-1 items-center justify-center rounded-xl p-4 text-center text-[13px]"
                            data-testid="resize-problem"
                        >
                            {result.error}
                        </p>
                    ) : (
                        <>
                            <div
                                className="flex flex-1 items-center justify-center overflow-hidden rounded-xl bg-white p-3 [&>svg]:h-full [&>svg]:max-h-72 [&>svg]:w-full"
                                data-testid="resize-preview"
                                // The core's drawing; part names in it are escaped there.
                                dangerouslySetInnerHTML={{ __html: result.svg }}
                            />
                            <div className="mt-1.5 flex items-center justify-between gap-2 text-xs">
                                <span className="text-muted" data-testid="resize-summary">
                                    {result.buy}
                                </span>
                                <span role="group" aria-label="Drawing" className="flex gap-1">
                                    {(['front', 'side'] as const).map((v) => (
                                        <button
                                            key={v}
                                            aria-pressed={view === v}
                                            className={`rounded-md px-2 py-0.5 capitalize ${view === v ? 'bg-fg/10 text-fg' : 'text-muted hover:text-fg'}`}
                                            onClick={() => setView(v)}
                                        >
                                            {v}
                                        </button>
                                    ))}
                                </span>
                            </div>
                        </>
                    )}
                </div>
            </div>
            <div className="mt-4 flex justify-end gap-2">
                <button className="hover:bg-fg/[0.07] rounded-lg px-3 py-1.5 text-sm" onClick={onClose}>
                    Cancel
                </button>
                <button
                    className="bg-accent text-accent-ink hover:bg-accent-strong rounded-lg px-3 py-1.5 text-sm font-semibold disabled:opacity-50"
                    data-testid="resize-create"
                    disabled={result === null || 'error' in result}
                    onClick={() => result && 'spec' in result && onCreate(template.name, result.spec)}
                >
                    Use this size
                </button>
            </div>
        </Modal>
    );
}
