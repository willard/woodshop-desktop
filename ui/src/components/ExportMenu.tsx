/**
 * Export actions for the open project. Every export is produced from the spec on screen and
 * written to a path the user picks in a native save dialog. The editor's overflow menu lists them
 * all; the cut list header carries the ones a shop reaches for (plan, 3D, spreadsheet).
 */
import { ChevronDown } from 'lucide-react';
import { Popover } from './Popover';
import type { Spec } from '@/spec';
import type { CutList } from '@/cutlist/types';
import { cutListCsv } from '@/cutlist/csv';
import { computeCutList } from '@/cutlist';
import { api, failure } from '@/app/api';
import { chooseSavePath, fileStem } from '@/app/files';
import { wasm } from '@/domain';
import { getUnits } from '@/lib/display';
import { derivedHoleOps } from '@/spec/movables';
import { useToast } from './Toast';
import { LabelsDialog } from './LabelsDialog';
import { VideoDialog } from './VideoDialog';
import { overallSize } from '@/spec/geometry';
import { dims } from '@/lib/display';

export interface ExportTarget {
    projectId: number;
    projectName: string;
    getSpec(): Spec;
    kerf: number;
    /** Writes any pending autosave first, so the backend renders what is on screen. */
    flush(): Promise<void>;
    /** The assembly as glTF, from the 3D view (absent where there is no view). */
    getGltf?: (name: string) => Promise<string>;
    /** The assembly as STL bytes or OBJ text, in millimetres, from the 3D view. */
    getMesh?: (name: string, format: 'stl' | 'obj') => Promise<Uint8Array | string>;
    /** The assembly as USDZ for AR Quick Look, from the 3D view. */
    getUsdz?: (name: string) => Promise<Uint8Array>;
}

/** `/a/Bench.html` → `/a/Bench.usdz`: the AR model saved beside the 3D plan. */
export function usdzBeside(htmlPath: string): string {
    return htmlPath.replace(/\.html?$/i, '') + '.usdz';
}

/**
 * A picture per assembly step for the PDF plan, drawn offscreen (the editor's view is not
 * touched). Where WebGL is missing the plan still prints, with the steps as text alone.
 */
async function stepPictures(spec: Spec): Promise<string[]> {
    try {
        const { renderStepPictures } = await import('@/video/assemblyFilm');
        return await renderStepPictures(spec, { width: 640, height: 480, theme: 'light' });
    } catch {
        return [];
    }
}

export function useProjectExports(target: ExportTarget) {
    const toast = useToast();
    const stem = fileStem(target.projectName);

    async function exportTo(
        ext: string,
        filterName: string,
        write: (path: string) => Promise<void>,
        done: string,
    ): Promise<void> {
        await target.flush();
        const path = await chooseSavePath(`${stem}.${ext}`, { name: filterName, extensions: [ext] });
        if (path === null) return;
        try {
            await write(path);
            toast.success(done);
        } catch (e) {
            toast.error(failure(`save the ${filterName.replace(/^[A-Z][a-z]/, (c) => c.toLowerCase())}`, e));
        }
    }

    return {
        pdf: () =>
            exportTo(
                'pdf',
                'PDF plan',
                async (path) =>
                    api.exportPdf(target.projectId, path, target.kerf, await stepPictures(target.getSpec())),
                'PDF plan saved.',
            ),
        /** `skip`: labels already used on the first sheet. */
        labels: (skip = 0) =>
            exportTo(
                'pdf',
                'Part labels (PDF)',
                (path) => api.exportLabels(target.projectId, path, target.kerf, skip),
                'Part labels saved.',
            ),
        viewer: () =>
            exportTo(
                'html',
                '3D plan (HTML)',
                async (path) => {
                    // The AR model goes beside the page, which links to it by name: AR Quick Look
                    // wants a real file, not a blob made inside the page. Without a 3D view (or if
                    // the model cannot be made) the plan is saved without the link.
                    let arModel: string | undefined;
                    if (target.getUsdz !== undefined) {
                        try {
                            const usdzPath = usdzBeside(path);
                            await api.writeBinaryFile(usdzPath, await target.getUsdz(target.projectName));
                            arModel = usdzPath.split(/[\\/]/).pop();
                        } catch {
                            arModel = undefined;
                        }
                    }
                    await api.exportViewer(target.projectId, path, target.kerf, arModel);
                },
                'Interactive 3D plan saved.',
            ),
        /** The cut list as shown (same kerf, same grouping), for a spreadsheet. */
        cutListCsv: (cutList?: CutList) =>
            exportTo(
                'csv',
                'Cut list (CSV)',
                (path) =>
                    api.writeTextFile(
                        path,
                        cutListCsv(cutList ?? computeCutList(target.getSpec(), { kerf: target.kerf })),
                    ),
                'Cut list saved.',
            ),
        spec: () =>
            exportTo(
                'json',
                'Design data (JSON)',
                (path) => api.writeTextFile(path, JSON.stringify(target.getSpec(), null, 2)),
                'Design data saved.',
            ),
        /** Every part laid flat for a CNC router: outlines, holes and channels by layer. */
        dxf: () =>
            exportTo(
                'dxf',
                'DXF for CNC',
                (path) => api.writeTextFile(path, wasm.specDxf(target.getSpec(), getUnits())),
                'DXF saved.',
            ),
        /** The assembled model for other 3D software. */
        gltf: () =>
            exportTo(
                'gltf',
                '3D model (glTF)',
                async (path) => {
                    if (target.getGltf === undefined) throw new Error('The 3D view is not ready.');
                    await api.writeTextFile(path, await target.getGltf(target.projectName));
                },
                '3D model saved.',
            ),
        /** The assembled model for AR Quick Look: open it on an iPhone or iPad to place it in a room. */
        usdz: () =>
            exportTo(
                'usdz',
                'AR model (USDZ)',
                async (path) => {
                    if (target.getUsdz === undefined) throw new Error('The 3D view is not ready.');
                    await api.writeBinaryFile(path, await target.getUsdz(target.projectName));
                },
                'AR model saved.',
            ),
        /** The assembled model for a 3D printer's slicer: binary STL in millimetres, Z up. */
        stl: () =>
            exportTo(
                'stl',
                '3D print model (STL)',
                async (path) => {
                    if (target.getMesh === undefined) throw new Error('The 3D view is not ready.');
                    const bytes = await target.getMesh(target.projectName, 'stl');
                    if (typeof bytes === 'string') throw new Error('The STL came out as text.');
                    await api.writeBinaryFile(path, bytes);
                },
                'STL model saved.',
            ),
        /** The assembled model as OBJ, in millimetres, for modelling software. */
        obj: () =>
            exportTo(
                'obj',
                '3D model (OBJ)',
                async (path) => {
                    if (target.getMesh === undefined) throw new Error('The 3D view is not ready.');
                    const text = await target.getMesh(target.projectName, 'obj');
                    if (typeof text !== 'string') throw new Error('The OBJ came out as bytes.');
                    await api.writeTextFile(path, text);
                },
                'OBJ model saved.',
            ),
        /** Every shaped or drilled part as a 1:1 printable SVG template, in one file per part. */
        templates: () =>
            exportTo(
                'svg',
                'SVG shop templates',
                async (path) => {
                    const spec = target.getSpec();
                    const materials = new Map(spec.materials.map((m) => [m.id, m]));
                    // A door on concealed hinges gets its cup holes on the template too.
                    const bored = derivedHoleOps(spec);
                    const all = spec.parts.map((p) => {
                        const cups = bored.get(p.id);
                        return cups === undefined ? p : { ...p, ops: [...(p.ops ?? []), ...cups] };
                    });
                    const parts = all.filter((p) => (p.ops ?? []).length > 0);
                    const targets = parts.length > 0 ? parts : all;
                    const base = path.replace(/\.svg$/i, '');
                    for (const [i, part] of targets.entries()) {
                        const m = materials.get(part.materialId);
                        const svg = wasm.outlineSvg(
                            part,
                            m?.thickness ?? 0.75,
                            m?.name ?? '',
                            [],
                            getUnits(),
                        );
                        await api.writeTextFile(
                            targets.length === 1
                                ? path
                                : `${base}-${String(i + 1).padStart(2, '0')}-${fileStem(part.name)}.svg`,
                            svg,
                        );
                    }
                },
                'Shop templates saved.',
            ),
    };
}

export function ExportMenuItems(
    props: ExportTarget & {
        close(): void;
        /** Opens the labels dialog (where to start on the sheet); without it, labels print from the first. */
        onLabels?: () => void;
        /** Opens the video dialog. */
        onVideo?: () => void;
    },
) {
    const exports = useProjectExports(props);
    const item = 'enabled:hover:bg-fg/[0.07] rounded-md px-2.5 py-2 text-left text-[13px]';
    const run = (action: () => Promise<void>) => () => {
        props.close();
        void action();
    };

    return (
        <>
            <div className="text-muted px-2.5 pt-2 pb-0.5 text-[11px] font-semibold">Plans</div>
            <button className={item} data-testid="export-pdf" onClick={run(exports.pdf)}>
                Export PDF plan…
            </button>
            <button
                className={item}
                data-testid="export-html"
                title="An interactive, view-only 3D copy of this plan that opens in any browser"
                onClick={run(exports.viewer)}
            >
                Export 3D plan (HTML)…
            </button>
            {props.onVideo && (
                <button
                    className={item}
                    data-testid="export-video"
                    title="The piece built step by step with captions, as an MP4 to post"
                    onClick={run(async () => props.onVideo?.())}
                >
                    Export video (MP4)…
                </button>
            )}
            <div className="text-muted px-2.5 pt-2 pb-0.5 text-[11px] font-semibold">Shop</div>
            <button
                className={item}
                data-testid="export-labels"
                title="One sticky label per piece, in cutting order: 30 to a Letter sheet (Avery 5160), or 21 to A4 (L7160) in millimetres"
                onClick={run(async () => (props.onLabels ? props.onLabels() : exports.labels()))}
            >
                Print part labels (PDF)…
            </button>
            <button
                className={item}
                data-testid="export-csv"
                title="The cut list for a spreadsheet: one row per blank, sizes in your units"
                onClick={run(() => exports.cutListCsv())}
            >
                Export cut list (CSV)…
            </button>
            <button
                className={item}
                data-testid="export-svg"
                title="Full-size printable patterns for shaped and drilled parts"
                onClick={run(exports.templates)}
            >
                Export shop templates (SVG)…
            </button>
            <button
                className={item}
                data-testid="export-dxf"
                title="Every part laid flat for a CNC router: outlines, holes and dados on layers named by depth"
                onClick={run(exports.dxf)}
            >
                Export parts for CNC (DXF)…
            </button>
            <div className="text-muted px-2.5 pt-2 pb-0.5 text-[11px] font-semibold">3D models</div>
            <button
                className={item}
                data-testid="export-gltf"
                title="The assembled model for Blender, SketchUp, Fusion and other 3D software"
                onClick={run(exports.gltf)}
            >
                Export 3D model (glTF)…
            </button>
            {props.getUsdz && (
                <button
                    className={item}
                    data-testid="export-usdz"
                    title="The assembled model at full size for iPhone and iPad: open it to see the piece in your room"
                    onClick={run(exports.usdz)}
                >
                    Export AR model (USDZ)…
                </button>
            )}
            <button
                className={item}
                data-testid="export-stl"
                title="The assembled model for a 3D printer's slicer, in millimetres: print it to scale"
                onClick={run(exports.stl)}
            >
                Export 3D print model (STL)…
            </button>
            <button
                className={item}
                data-testid="export-obj"
                title="The assembled model as OBJ, in millimetres, for modelling software"
                onClick={run(exports.obj)}
            >
                Export 3D model (OBJ)…
            </button>
            <div className="text-muted px-2.5 pt-2 pb-0.5 text-[11px] font-semibold">Data</div>
            <button className={item} onClick={run(exports.spec)}>
                Export design data (JSON)…
            </button>
        </>
    );
}

/** The cut list header's one button: the shop plan, the 3D viewer, the film and the spreadsheet. */
export function CutListExportButtons(props: ExportTarget & { cutList: CutList; onVideo?: () => void }) {
    const exports = useProjectExports(props);
    const item = 'hover:bg-fg/[0.07] rounded-md px-2.5 py-2 text-left text-[13px] whitespace-nowrap';
    return (
        <Popover
            panelClassName="flex w-52 flex-col p-1"
            trigger={({ open, toggle }) => (
                <button
                    className="border-fg/15 text-fg-strong hover:bg-fg/5 flex h-7 items-center gap-1 rounded border px-2.5 text-xs font-semibold"
                    data-testid="cutlist-export"
                    aria-expanded={open}
                    onClick={toggle}
                >
                    Export
                    <ChevronDown size={14} aria-hidden="true" />
                </button>
            )}
        >
            {(close) => {
                const run = (action: () => void) => () => {
                    close();
                    action();
                };
                return (
                    <>
                        <button
                            className={item}
                            data-testid="cutlist-export-pdf"
                            onClick={run(() => void exports.pdf())}
                        >
                            PDF plan…
                        </button>
                        <button
                            className={item}
                            data-testid="cutlist-export-html"
                            title="An interactive, view-only 3D copy of this plan that opens in any browser"
                            onClick={run(() => void exports.viewer())}
                        >
                            3D plan (HTML)…
                        </button>
                        {props.onVideo && (
                            <button
                                className={item}
                                data-testid="cutlist-export-video"
                                title="The piece built step by step with captions, as an MP4 to post"
                                onClick={run(() => props.onVideo?.())}
                            >
                                Video (MP4)…
                            </button>
                        )}
                        <button
                            className={item}
                            data-testid="cutlist-export-csv"
                            title="The cut list for a spreadsheet: one row per blank, sizes in your units"
                            onClick={run(() => void exports.cutListCsv(props.cutList))}
                        >
                            Spreadsheet (CSV)…
                        </button>
                    </>
                );
            }}
        </Popover>
    );
}

/** The labels dialog for the open project: choose where to start on the sheet, then save. */
export function LabelsExport(props: ExportTarget & { onClose(): void }) {
    const exports = useProjectExports(props);
    const pieces = computeCutList(props.getSpec(), { kerf: props.kerf }).parts.reduce((n, r) => n + r.qty, 0);
    return (
        <LabelsDialog
            pieces={pieces}
            onClose={props.onClose}
            onPrint={(skip) => {
                props.onClose();
                void exports.labels(skip);
            }}
        />
    );
}

/** The video dialog for the open project: choose the preset, shape and length, render, save. */
export function VideoExport(props: ExportTarget & { onClose(): void }) {
    const toast = useToast();
    return (
        <VideoDialog
            onClose={props.onClose}
            onMake={async (choice, onProgress, signal) => {
                await props.flush();
                const path = await chooseSavePath(`${fileStem(props.projectName)}.mp4`, {
                    name: 'Video (MP4)',
                    extensions: ['mp4'],
                });
                if (path === null) return;
                const spec = props.getSpec();
                const size = overallSize(spec);
                try {
                    const { renderAssemblyFilm } = await import('@/video/assemblyFilm');
                    const bytes = await renderAssemblyFilm(spec, {
                        ...choice,
                        title: props.projectName,
                        subtitle: size === null ? '' : dims(size.width, size.depth, size.height),
                        onProgress,
                        signal,
                        loadModel: (hash) => api.getModel(hash),
                    });
                    await api.writeBinaryFile(path, bytes);
                    toast.success('Video saved.');
                    props.onClose();
                } catch (e) {
                    if (e instanceof DOMException && e.name === 'AbortError') return;
                    toast.error(failure('make the video', e));
                }
            }}
        />
    );
}
