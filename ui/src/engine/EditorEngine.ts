/**
 * EditorEngine — framework-agnostic Three.js editor core (CLAUDE.md §4.1). No Vue imports.
 * Owns the scene, camera, OrbitControls, lighting and ground grid, and renders a spec as
 * placed boxes. Rendering is on-demand (dirty flag), never a constant rAF loop, for phone
 * battery (CLAUDE.md). Phase 1a scope: render & orbit only — commands/snapping come later.
 */
import * as THREE from 'three';
import { buildHardwareGeometry, foldingBracketGeometry } from './geometry/hardwareModels';
import { findItem, mountFrame, sideExtent, type HardwareModel } from '@/hardware/catalog';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { applyFilmicLook, workshopEnvironmentMap } from './environment';
import type { Spec, Part, Material, Op, HardwareMount } from '../spec/types';
import { derivedHoleOps } from '../spec/movables';
import { buildPropsGroup, buildSpecGroup, openHingedDoors, updateHingeLinks } from './buildScene';
import { loadKeptModel } from './importedModels';
import { place, type PlacedSize, type SizeCandidate, type SizeGroup } from './sizeLabels';
import {
    woodMaterialProvider,
    createGrainTexture,
    disposeOwnMap,
    shadeGrain,
    type MaterialProvider,
} from './materials';
import { computeSnap, clampAnchorToWorkspace, aabbFromPart, type AABB, type Vec3 } from './snapping';
import { DEFAULT_SNAP_CONFIG, WORKSPACE_POS_BOUND, type SnapConfig } from './config';
import { explodedPositions } from './explode';
import { LEAF_FOLD_RAD, openedPoses } from './open';
import { faceHitToOpCoords, faceHitToEdge, hitToSide, type Edge, type Side } from './placement';
import { mountTargets, sideCoords, sidePlane, snapMount, type MountTargets } from './hardwareDrag';
import {
    heightDimension,
    gapDimension,
    sizeDimensions,
    pointDimension,
    midpoint,
    type Dimension,
} from './measure';
import { PartCsg, type CsgWorkerFactory } from './PartCsg';
import type { ChannelSpec, CutoutSpec, HoleSpec } from './geometry/subtract';
import { isChannel } from './geometry/partGeometry';
import { DARK_SCENE, type ScenePalette } from './theme';

/** Name on both halves of a selection outline, so they can be found and freed as a set. */
const SELECTION_OUTLINE = 'selection-outline';

export interface EditorEngineOptions {
    /** Override the material factory (tests inject a flat one). Defaults to textured grain. */
    materialProvider?: MaterialProvider;
    /** Scene colours (D74). Defaults to the dark theme; the Vue layer swaps it on theme change. */
    scenePalette?: ScenePalette;
    /**
     * How to spawn the CSG worker. Required, because the two hosts load it differently — the app
     * as a chunk (engine/csgWorker.ts), the exported plan viewer inlined (D85) — and defaulting
     * it here would drag one of those into both bundles.
     */
    csgWorkerFactory: CsgWorkerFactory;
}

/** Measurement sub-mode: measure between whole parts, or between two freeform surface points. */
export type MeasureMode = 'parts' | 'points';

/**
 * A ruler readout the UI positions over the canvas. `x`/`y` are canvas pixels (re-projected
 * each render as the camera moves); `distance` is inches; the UI formats it via lib/fraction.
 */
export interface MeasureLabel {
    x: number;
    y: number;
    distance: number;
    /** Short qualifier: 'L'/'W'/'T' for a size edge, '' for height/gap/point. */
    prefix: string;
    kind: 'height' | 'gap' | 'size' | 'point';
}

/** State emitted while dragging, for the UI to render dimension labels/hints. */
export interface DragInfo {
    partId: string;
    pos: Vec3;
    snapped: boolean;
    /** Signed gap to the nearest neighbour face on the drag axes, in inches (null if none). */
    nearestGap: number | null;
}

/** Live state of a hardware drag, for the UI's position label. */
export interface HardwareDragInfo {
    id: string;
    partId: string;
    /** Where the piece sits now, in its side's `(x, y)`. */
    x: number;
    y: number;
    /** The size of the side, so the label can say how far from each edge. */
    extent: [number, number];
    /** Which lines the piece has snapped onto, if any. */
    snaps: { axis: 'x' | 'y'; kind: 'centre' | 'hardware' }[];
}

/** A mounted piece being dragged along its side (spec 1.15). */
interface HardwareDragState {
    id: string;
    partId: string;
    side: HardwareMount['side'];
    piece: THREE.Object3D;
    /** The piece's local position before the drag, restored on cancel. */
    origin: THREE.Vector3;
    start: { x: number; y: number };
    current: { x: number; y: number };
    /** Pointer hit minus the mount point at grab time, so the piece doesn't jump to the cursor. */
    grab: { x: number; y: number } | null;
    extent: [number, number];
    targets: MountTargets;
}

/** What the user is placing in the 3D view (values come from the Inspector form). */
export type PlacementRequest =
    | {
          kind: 'hole';
          diameter: number;
          depth?: number;
          purpose: 'dowel' | 'shelfPin' | 'hardware' | 'other';
      }
    | { kind: 'dado'; axis: 'l' | 'w'; width: number; depth: number }
    | { kind: 'pocket'; count: number; face?: 'front' | 'back' }
    /** A piece of catalog hardware (spec 1.15), turned `rot` degrees about the face normal. */
    | { kind: 'hardware'; item: string; rot: 0 | 90 | 180 | 270 };

/** A live (or committed) placement position in §3.1 op coordinates. */
export interface PlacementPreview {
    partId: string;
    /** Which side the point is on. Cuts only go on a face; hardware also on an edge or an end. */
    side: Side;
    face: 'front' | 'back';
    x: number;
    y: number;
    /** Dado only: channel centreline from the low edge (y for axis l, x for axis w). */
    offset: number | null;
    /** Pocket only: the nearest edge the click resolved to. */
    edge: Edge | null;
}

interface DragState {
    partId: string;
    halfExtents: Vec3;
    others: AABB[];
    /** Horizontal grab offset (pointer hit − centre) on the X/Z axes. */
    grabX: number;
    grabZ: number;
    /** Vertical grab offset (pointer hit.y − centre.y); captured on entering lift mode. */
    grabY: number | null;
    /** Which plane the last move used, so we recapture the grab offset when it switches. */
    mode: 'horizontal' | 'vertical';
    /** Every part moving in this drag (the grabbed part first) — a group moves as a unit. */
    memberIds: string[];
    /** The grabbed part's world centre at drag start; commit reports the delta from here. */
    anchorStart: Vec3;
    /** Ghosts for the OTHER cohort members, each keeping a fixed offset from the anchor. */
    memberGhosts: { ghost: THREE.Mesh; offset: THREE.Vector3 }[];
    /** Per-axis extremes of member offsets from the anchor (zeros for a lone part), so the
     *  anchor can be clamped keeping every member's centre inside the workspace bound. */
    offsetMin: Vec3;
    offsetMax: Vec3;
}

/** Modifier state threaded from pointer events to the app's selection logic. */
export interface PickModifiers {
    /** Shift/Cmd/Ctrl was held — additive (toggle) selection. */
    additive: boolean;
    /** The pick came from a drag start, never a deliberate click (no drill-in). */
    fromDrag?: boolean;
    /** The click landed on a piece of mounted hardware (spec 1.15); `partId` is its part. */
    hardwareId?: string;
}

export class EditorEngine {
    readonly scene: THREE.Scene;
    readonly camera: THREE.PerspectiveCamera;

    private readonly canvas: HTMLCanvasElement;
    private readonly renderer: THREE.WebGLRenderer;
    private readonly controls: OrbitControls;
    private readonly materialProvider: MaterialProvider;
    private readonly grain: THREE.Texture | null;
    private readonly resizeObserver: ResizeObserver;

    private partsGroup: THREE.Group | null = null;
    /** Props (spec 1.22): shown with the piece, never picked, dragged or exploded as parts. */
    private propsGroup: THREE.Group | null = null;
    private propsVisible = true;
    /** Imported models (spec 1.22), loaded once each by hash and shared by every prop that shows one. */
    private readonly models = new Map<string, THREE.Object3D>();
    private readonly modelsLoading = new Set<string>();
    /** Fetches an imported model's GLB by hash: the library in the app, the page in a 3D plan. */
    modelSource: ((hash: string) => Promise<ArrayBuffer | null>) | null = null;
    private renderScheduled = false;
    private disposed = false;

    // Selection / picking. Multi-select (1.6): the app pushes the full selected id set for
    // highlighting; picks carry modifier state so the document can run its click state machine.
    private selectedIds = new Set<string>();
    private readonly raycaster = new THREE.Raycaster();
    /** Part ids hidden from view (presentation only — never written to the spec). */
    private hiddenIds = new Set<string>();
    private readonly pointer = new THREE.Vector2();
    private pointerDownAt: { x: number; y: number } | null = null;
    /** Called when the user clicks a part (id) or empty space (null). */
    pickHandler: ((partId: string | null, modifiers: PickModifiers) => void) | null = null;
    /** Called when the user clicks a prop (spec 1.22), such as a tote on a rack. */
    propPickHandler: ((propId: string) => void) | null = null;

    // Drag & snapping.
    snapConfig: SnapConfig = { ...DEFAULT_SNAP_CONFIG };
    /** Parts that move together when one of them is dragged (the selected group), or null. */
    private dragCohort: string[] | null = null;
    /** Called on drop with the moved ids + snapped delta; the app turns this into MoveParts. */
    dragCommitHandler: ((partIds: string[], delta: Vec3) => void) | null = null;
    /** Called each frame during a drag with live position/snap info for UI labels. */
    dragUpdateHandler: ((info: DragInfo | null) => void) | null = null;
    private armedDragId: string | null = null;
    /** Mounted hardware pressed in edit mode; becomes a drag once the pointer moves. */
    private armedHardware: { id: string; partId: string } | null = null;
    /** A prop pressed on, before the pointer has moved far enough to drag it. */
    private armedProp: string | null = null;
    private propDrag: {
        id: string;
        holder: THREE.Object3D;
        origin: THREE.Vector3;
        /** Where on the prop it was grabbed, from its bottom middle, while held level (Shift). */
        grab: { x: number; z: number } | null;
        startY: number;
        moved: boolean;
    } | null = null;
    /** Called on a prop's drop with where its bottom middle now stands (spec 1.22). */
    propDragCommitHandler: ((id: string, pos: [number, number, number]) => void) | null = null;
    private hardwareDrag: HardwareDragState | null = null;
    /** Called on drop with the piece's new `(x, y)`; the app turns this into UpdateHardware. */
    hardwareDragCommitHandler: ((id: string, pos: { x: number; y: number }) => void) | null = null;
    /** Called as a piece of hardware is dragged (null when the drag ends). */
    hardwareDragUpdateHandler: ((info: HardwareDragInfo | null) => void) | null = null;
    private drag: DragState | null = null;
    private ghost: THREE.Mesh | null = null;
    private readonly guides = new THREE.Group();

    // Amber outlines over parts an AI edit added/changed (§5 visual diff); cleared on interaction.
    private readonly highlights = new THREE.Group();
    private highlightIds: string[] = [];

    // Exploded view (presentation only, hard rule 1): meshes are offset radially from the
    // assembly centre; the spec is never touched and dragging is disabled while exploded so
    // a drop can't commit an exploded position as a MovePart.
    private explodeFactor = 0;

    /**
     * How far doors and drawers stand open (0 = shut, 1 = fully open). Like the exploded view
     * this is presentation only (§3.3): the spec keeps the closed transforms. Mutually exclusive
     * with explode — an exploded door has no hinge line to swing on.
     */
    private openFactor = 0;

    /** The spec the current meshes were built from; `openedPoses` needs the movables. */
    private currentSpec: Spec | null = null;

    // Click-to-place (build-plan: manual ops): while active, hovering a front/back face
    // previews the op as a translucent ghost and a tap commits it. Dragging never arms,
    // orbit stays available, and Esc (via cancelPlacement) exits. Blocked while exploded.
    private placement: PlacementRequest | null = null;
    private placementGhost: THREE.Mesh | null = null;
    /** The mounted piece shown as selected (spec 1.15), by hardware id. */
    private selectedHardwareId: string | null = null;
    /** Live preview for UI labels (null when the pointer is off any valid face). */
    placementUpdateHandler: ((preview: PlacementPreview | null) => void) | null = null;
    /** Called on a tap over a valid face; the app turns this into an AddOp. */
    placementCommitHandler: ((preview: PlacementPreview) => void) | null = null;
    /** Part dims (l/w/thickness) captured at loadSpec for placement math + ghost sizing. */
    private readonly partDims = new Map<string, { l: number; w: number; thickness: number }>();
    /** Authored parts by id, for measurement math that needs the full transform. */
    private readonly partById = new Map<string, Part>();

    // Measurement / ruler (presentation only, hard rule 1): draws dimension lines and emits
    // screen-space labels; never a Command, never touches the spec. `measuring` is the tool
    // toggle; auto height for the current selection shows even with the tool off.
    private measuring = false;
    private measureMode: MeasureMode = 'parts';
    /** The single selected part id (from the app) — drives the always-on height readout. */
    private autoMeasureId: string | null = null;
    /** First tap of a two-tap measurement: a part ('parts' mode) or a world point ('points'). */
    private measureAnchor: { partId: string } | { point: Vec3 } | null = null;
    /** The completed gap/point-to-point result of the last two-tap measurement, if any. */
    private measureResult: Dimension | null = null;
    private readonly measurements = new THREE.Group();
    /** The dimensions currently drawn, kept so their labels re-project as the camera moves. */
    private liveDimensions: { dim: Dimension; prefix: string; kind: MeasureLabel['kind'] }[] = [];
    /** Emits ruler label placements (canvas px) whenever the drawn dimensions or camera change. */
    measureUpdateHandler: ((labels: MeasureLabel[]) => void) | null = null;
    /** Sizes on the model: where each size label goes on screen, after every render. */
    sizeLabelHandler: ((labels: PlacedSize[]) => void) | null = null;
    private sizeGroupList: SizeGroup[] | null = null;

    // Interaction mode (build-plan §4.3). View: orbit/tap-select, no dragging. Edit: one
    // finger drags a part, two fingers orbit. Default edit so desktop mouse drag is unchanged.
    private mode: 'view' | 'edit' = 'edit';
    /** Long-press (or right-click) on a part opens a context menu at screen (x, y). */
    contextMenuHandler: ((partId: string, x: number, y: number) => void) | null = null;
    private longPressTimer: ReturnType<typeof setTimeout> | null = null;
    private suppressTap = false;

    // Part CSG (hard rule 11): lazily-created worker; `csgGeneration` invalidates in-flight
    // results after a reload so stale geometry is never swapped in.
    private partCsg: PartCsg | null = null;
    private readonly csgWorkerFactory: CsgWorkerFactory;
    private csgGeneration = 0;

    // Theme (D74). Held as data so `engine/` stays free of CSS/DOM knowledge. The grid and lights
    // are kept so `setScenePalette` can retint in place rather than rebuild the scene.
    private palette: ScenePalette;
    /** Edge geometries behind the selection outlines, held so disposal frees each exactly once. */
    private selectionOutlineGeometries: THREE.BufferGeometry[] = [];
    private grid: THREE.GridHelper | null = null;
    /** Catches the key light's shadow and draws nothing else: the model's contact with the floor. */
    private shadowFloor: THREE.Mesh | null = null;
    /** Room light and shadows on; off when WebGL is drawn in software (see the constructor). */
    private readonly rich: boolean;
    private hemiLight: THREE.HemisphereLight | null = null;
    private keyLight: THREE.DirectionalLight | null = null;
    private fillLight: THREE.DirectionalLight | null = null;

    constructor(canvas: HTMLCanvasElement, options: EditorEngineOptions) {
        this.canvas = canvas;
        this.palette = options.scenePalette ?? DARK_SCENE;
        // The grain photo decodes after the first frame: draw again once it has.
        this.grain = createGrainTexture(() => this.requestRender());
        this.materialProvider = options.materialProvider ?? woodMaterialProvider(this.grain);
        this.csgWorkerFactory = options.csgWorkerFactory;

        // preserveDrawingBuffer lets us grab a PNG thumbnail from the canvas reliably (§7.2).
        this.renderer = new THREE.WebGLRenderer({
            canvas,
            antialias: true,
            alpha: false,
            preserveDrawingBuffer: true,
        });
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        // Room light and soft shadows cost little on a GPU and a lot without one: WebGL drawn in
        // software (a VM, a machine with no usable GPU, CI) took four seconds to open a design.
        // There the view falls back to plain lights, which look flatter but stay quick.
        this.rich = !isSoftwareRenderer(this.renderer);
        this.renderer.shadowMap.enabled = this.rich;
        this.renderer.shadowMap.type = THREE.PCFShadowMap;
        applyFilmicLook(this.renderer, this.palette.lighting.exposure);

        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(this.palette.background);

        this.camera = new THREE.PerspectiveCamera(45, 1, 0.5, 4000);
        this.camera.position.set(48, 42, 64);

        this.controls = new OrbitControls(this.camera, canvas);
        this.controls.enableDamping = true;
        this.controls.dampingFactor = 0.08;
        this.controls.addEventListener('change', this.requestRender);

        this.addLighting();
        this.addGrid();
        this.addShadowFloor();
        this.guides.name = 'snap-guides';
        this.scene.add(this.guides);
        this.highlights.name = 'ai-highlights';
        this.scene.add(this.highlights);
        this.measurements.name = 'measurements';
        this.scene.add(this.measurements);

        // Capture phase: disable orbit before OrbitControls' own (bubble) handler runs, so
        // pressing a part drags it instead of orbiting.
        canvas.addEventListener('pointerdown', this.onPointerDown, true);
        canvas.addEventListener('pointermove', this.onPointerMove);
        canvas.addEventListener('pointerup', this.onPointerUp);
        canvas.addEventListener('pointercancel', this.onPointerUp);
        canvas.addEventListener('contextmenu', this.onContextMenu);

        this.applyTouchMapping();
        this.resizeObserver = new ResizeObserver(() => this.resize());
        this.resizeObserver.observe(canvas);
        this.resize();
    }

    /** Switches interaction mode and remaps touch gestures accordingly. */
    setMode(mode: 'view' | 'edit'): void {
        this.mode = mode;
        this.applyTouchMapping();
        this.cancelLongPress();
    }

    getMode(): 'view' | 'edit' {
        return this.mode;
    }

    /**
     * View: one finger orbits, two fingers pan/zoom. Edit: one finger drags a part (handled
     * by our pointer logic) or pans empty space, two fingers orbit/zoom (build-plan §4.3).
     */
    private applyTouchMapping(): void {
        if (this.mode === 'view') {
            this.controls.touches.ONE = THREE.TOUCH.ROTATE;
            this.controls.touches.TWO = THREE.TOUCH.DOLLY_PAN;
        } else {
            this.controls.touches.ONE = THREE.TOUCH.PAN;
            this.controls.touches.TWO = THREE.TOUCH.DOLLY_ROTATE;
        }
    }

    /** Right-click on a part opens the context menu (desktop parity with long-press). */
    private onContextMenu = (event: MouseEvent): void => {
        const id = this.pickAt(event);
        if (id !== null && this.contextMenuHandler !== null) {
            event.preventDefault();
            this.contextMenuHandler(id, event.clientX, event.clientY);
        }
    };

    private cancelLongPress(): void {
        if (this.longPressTimer !== null) {
            clearTimeout(this.longPressTimer);
            this.longPressTimer = null;
        }
    }

    /**
     * Edit mode: pressing a part arms a drag and suppresses orbit; empty space orbits/pans.
     * View mode: never arms a drag — a press orbits, and a tap (no move) selects on release.
     * Any press on a part starts a long-press timer that opens the context menu.
     */
    private onPointerDown = (event: PointerEvent): void => {
        this.pointerDownAt = { x: event.clientX, y: event.clientY };
        this.suppressTap = false;
        this.clearHighlight(); // dismiss the AI diff outlines once the user starts working
        const id = this.pickAt(event);

        if (id !== null) {
            this.longPressTimer = setTimeout(() => {
                this.longPressTimer = null;
                this.suppressTap = true;
                this.cancelDrag();
                this.contextMenuHandler?.(id, event.clientX, event.clientY);
            }, 500);
        }

        // Hardware under the pointer is grabbed in preference to the part it sits on. It lives in
        // its part's own frame, so it can be slid along the face even with doors standing open.
        this.armedHardware =
            this.mode === 'edit' && this.placement === null && !this.measuring && event.button === 0
                ? this.hardwareAt(event)
                : null;
        if (this.armedHardware !== null) {
            this.armedDragId = null;
            this.controls.enabled = false;
            return;
        }

        // A prop (a tote, a model) in front of the parts is grabbed before them.
        this.armedProp =
            this.mode === 'edit' && this.placement === null && !this.measuring && event.button === 0
                ? this.propAt(event)
                : null;
        if (this.armedProp !== null) {
            this.armedDragId = null;
            this.controls.enabled = false;
            return;
        }

        if (
            this.mode === 'edit' &&
            id !== null &&
            this.explodeFactor === 0 &&
            this.openFactor === 0 &&
            this.placement === null &&
            !this.measuring
        ) {
            this.armedDragId = id;
            this.controls.enabled = false; // don't orbit while dragging a part
        } else {
            this.armedDragId = null;
        }
    };

    /** Aborts an in-progress or armed drag (e.g. when a long-press wins). */
    private cancelDrag(): void {
        this.armedDragId = null;
        this.armedHardware = null;
        this.armedProp = null;
        this.clearPropDrag(true);
        this.clearHardwareDrag(true);
        if (this.drag !== null) {
            this.clearDrag();
        }
        this.controls.enabled = true;
    }

    /** Once the pointer moves past a small threshold on an armed part, start dragging it. */
    private onPointerMove = (event: PointerEvent): void => {
        if (this.pointerDownAt !== null) {
            const moved = Math.hypot(
                event.clientX - this.pointerDownAt.x,
                event.clientY - this.pointerDownAt.y,
            );
            if (moved > 4) {
                this.cancelLongPress(); // movement means it's a drag/orbit, not a long-press
            }
        }
        if (this.placement !== null) {
            this.updatePlacementPreview(event);
            return;
        }
        if (this.drag !== null) {
            this.updateDrag(event);
            return;
        }
        if (this.hardwareDrag !== null) {
            this.updateHardwareDrag(event);
            return;
        }
        if (this.propDrag !== null) {
            this.updatePropDrag(event);
            return;
        }
        if (this.armedProp !== null && this.pointerDownAt !== null) {
            if (Math.hypot(event.clientX - this.pointerDownAt.x, event.clientY - this.pointerDownAt.y) > 4) {
                this.startPropDrag(this.armedProp, event);
                this.armedProp = null;
            }
            return;
        }
        if (this.armedHardware !== null && this.pointerDownAt !== null) {
            const far = Math.hypot(
                event.clientX - this.pointerDownAt.x,
                event.clientY - this.pointerDownAt.y,
            );
            if (far > 4) {
                this.startHardwareDrag(this.armedHardware, event);
                this.armedHardware = null;
            }
            return;
        }
        if (this.armedDragId === null || this.pointerDownAt === null) {
            return;
        }
        const moved = Math.hypot(event.clientX - this.pointerDownAt.x, event.clientY - this.pointerDownAt.y);
        if (moved > 4) {
            this.startDrag(this.armedDragId, event);
        }
    };

    /** A drop commits the move; a press that never became a drag is a tap → select. */
    private onPointerUp = (event: PointerEvent): void => {
        const down = this.pointerDownAt;
        this.pointerDownAt = null;
        this.cancelLongPress();
        this.controls.enabled = true;

        if (this.drag !== null) {
            this.endDrag();
            this.armedDragId = null;
            return;
        }
        if (this.hardwareDrag !== null) {
            this.endHardwareDrag();
            return;
        }
        if (this.propDrag !== null) {
            this.endPropDrag();
            return;
        }

        this.armedDragId = null;
        this.armedHardware = null;
        this.armedProp = null;
        if (this.suppressTap) {
            this.suppressTap = false;
            return; // a long-press already handled this gesture
        }
        if (down === null) {
            return;
        }
        const moved = Math.hypot(event.clientX - down.x, event.clientY - down.y);
        if (moved > 5) {
            return; // an orbit, not a selection/placement
        }
        // A tap while placing commits the op (and stays in placement mode for the next one —
        // shelf-pin rows are drilled in runs). Touch has no hover, so the tap itself computes
        // the position. Taps on empty space or edge faces do nothing.
        if (this.placement !== null) {
            const preview = this.previewAt(event);
            if (preview !== null) {
                this.placementCommitHandler?.(preview);
            }
            return;
        }
        // A tap while measuring records a measurement point instead of selecting.
        if (this.measuring) {
            this.handleMeasureTap(event);
            return;
        }
        // Shift-click is additive selection; shift only means "lift" once a drag has actually
        // started (>4px of motion), so the two never collide on a clean tap.
        const additive = event.shiftKey || event.metaKey || event.ctrlKey;
        const prop = additive ? null : this.propAt(event);
        if (prop !== null && this.propPickHandler !== null) {
            this.propPickHandler(prop);
            return;
        }
        const hardware = additive ? null : this.hardwareAt(event);
        if (hardware !== null) {
            this.pickHandler?.(hardware.partId, { additive: false, hardwareId: hardware.id });
            return;
        }
        this.pickHandler?.(this.pickAt(event), { additive });
    };

    // --- click-to-place ---

    /** Enters placement mode. No-op while exploded (coords would mislead); cancels any drag. */
    startPlacement(request: PlacementRequest): boolean {
        if (this.explodeFactor > 0 || this.openFactor > 0) {
            return false;
        }
        this.cancelDrag();
        this.placement = request;
        return true;
    }

    /** Leaves placement mode and removes the ghost. Safe to call when not placing. */
    cancelPlacement(): void {
        if (this.placement === null) {
            return;
        }
        this.placement = null;
        this.disposePlacementGhost();
        this.placementUpdateHandler?.(null);
        this.requestRender();
    }

    isPlacing(): boolean {
        return this.placement !== null;
    }

    /** Raycasts the pointer against the parts and maps the hit to op coords, or null. */
    private previewAt(event: MouseEvent): PlacementPreview | null {
        if (this.partsGroup === null || this.placement === null) {
            return null;
        }
        const rect = this.canvas.getBoundingClientRect();
        this.pointer.set(
            ((event.clientX - rect.left) / rect.width) * 2 - 1,
            -((event.clientY - rect.top) / rect.height) * 2 + 1,
        );
        this.raycaster.setFromCamera(this.pointer, this.camera);
        const hit = this.raycaster.intersectObjects(this.pickableParts(), false)[0];
        const partId = hit?.object.name ?? '';
        const dims = this.partDims.get(partId);
        if (hit?.face === undefined || hit.face === null || dims === undefined) {
            return null;
        }
        // Raycaster reports the point in world space but the face normal in object space.
        const local = (hit.object as THREE.Mesh).worldToLocal(hit.point.clone());
        const normal = hit.face.normal;
        if (this.placement.kind === 'hardware') {
            const at = hitToSide(
                dims,
                dims.thickness,
                [local.x, local.y, local.z],
                [normal.x, normal.y, normal.z],
                this.snapConfig.gridSize,
            );
            if (at === null) {
                return null;
            }
            const face = at.side === 'back' ? 'back' : 'front';
            return { partId, side: at.side, face, x: at.x, y: at.y, offset: null, edge: null };
        }
        const coords = faceHitToOpCoords(
            dims,
            [local.x, local.y, local.z],
            [normal.x, normal.y, normal.z],
            this.snapConfig.gridSize,
        );
        if (coords === null) {
            return null;
        }
        const offset =
            this.placement.kind === 'dado' ? (this.placement.axis === 'l' ? coords.y : coords.x) : null;
        const edge =
            this.placement.kind === 'pocket'
                ? faceHitToEdge(dims, [local.x, local.y, local.z], [normal.x, normal.y, normal.z])
                : null;
        return { partId, side: coords.face, face: coords.face, x: coords.x, y: coords.y, offset, edge };
    }

    /** Moves/rebuilds the translucent op ghost to follow the pointer. */
    private updatePlacementPreview(event: PointerEvent): void {
        const preview = this.previewAt(event);
        this.placementUpdateHandler?.(preview);
        if (preview === null) {
            this.disposePlacementGhost();
            this.requestRender();
            return;
        }
        const request = this.placement;
        const mesh = this.partsGroup?.getObjectByName(preview.partId) as THREE.Mesh | undefined;
        const dims = this.partDims.get(preview.partId);
        if (request === null || mesh === undefined || dims === undefined) {
            return;
        }

        this.disposePlacementGhost();
        const material = new THREE.MeshStandardMaterial({
            color: this.palette.snap,
            transparent: true,
            opacity: 0.45,
            depthWrite: false,
        });
        const front = preview.face === 'front';
        let geometry: THREE.BufferGeometry;
        const local = new THREE.Vector3();
        // The ghost's turn within the part's frame; only hardware has one.
        const turn = new THREE.Quaternion();
        if (request.kind === 'hardware') {
            // The piece itself, standing on the side where the pointer is, oriented as it will be
            // drawn once placed: origin on the surface, +Z out of it, then its quarter turns.
            geometry = buildHardwareGeometry(findItem(request.item)?.model);
            const frame = mountFrame({ size: { l: dims.l, w: dims.w } }, dims.thickness, preview);
            local.set(...frame.point);
            const vx = new THREE.Vector3(...frame.along);
            const vz = new THREE.Vector3(...frame.normal);
            turn.setFromRotationMatrix(
                new THREE.Matrix4().makeBasis(vx, new THREE.Vector3().crossVectors(vz, vx), vz),
            );
            turn.multiply(
                new THREE.Quaternion().setFromAxisAngle(
                    new THREE.Vector3(0, 0, 1),
                    (request.rot * Math.PI) / 180,
                ),
            );
            material.opacity = 0.8;
        } else if (request.kind === 'hole') {
            const depth = Math.min(request.depth ?? dims.thickness, dims.thickness);
            geometry = new THREE.CylinderGeometry(request.diameter / 2, request.diameter / 2, depth, 24);
            geometry.rotateX(Math.PI / 2); // cylinder axis Y → local Z (§3.1 thickness)
            local.set(
                preview.x - dims.l / 2,
                preview.y - dims.w / 2,
                front ? dims.thickness / 2 - depth / 2 : -dims.thickness / 2 + depth / 2,
            );
        } else if (request.kind === 'dado') {
            const depth = Math.min(request.depth, dims.thickness);
            const alongL = request.axis === 'l';
            geometry = new THREE.BoxGeometry(
                alongL ? dims.l : request.width,
                alongL ? request.width : dims.w,
                depth,
            );
            local.set(
                alongL ? 0 : preview.x - dims.l / 2,
                alongL ? preview.y - dims.w / 2 : 0,
                front ? dims.thickness / 2 - depth / 2 : -dims.thickness / 2 + depth / 2,
            );
        } else {
            // Pocket: highlight the resolved edge as a thin bar on the hit face (markers only).
            const BAR = 0.2;
            const onFace = front ? dims.thickness / 2 : -dims.thickness / 2;
            const edge = preview.edge ?? 'w1';
            if (edge === 'l0' || edge === 'l1') {
                geometry = new THREE.BoxGeometry(dims.l, BAR, BAR);
                local.set(0, edge === 'l0' ? -dims.w / 2 : dims.w / 2, onFace);
            } else {
                geometry = new THREE.BoxGeometry(BAR, dims.w, BAR);
                local.set(edge === 'w0' ? -dims.l / 2 : dims.l / 2, 0, onFace);
            }
        }

        const ghost = new THREE.Mesh(geometry, material);
        mesh.updateMatrixWorld(true);
        ghost.position.copy(mesh.localToWorld(local));
        ghost.quaternion.copy(mesh.quaternion).multiply(turn);
        ghost.name = 'placement-ghost';
        this.placementGhost = ghost;
        this.scene.add(ghost);
        this.requestRender();
    }

    private disposePlacementGhost(): void {
        if (this.placementGhost !== null) {
            this.scene.remove(this.placementGhost);
            this.placementGhost.geometry.dispose();
            (this.placementGhost.material as THREE.Material).dispose();
            this.placementGhost = null;
        }
    }

    /** Sets which parts move together when one of them is dragged (the selected group). */
    setDragCohort(ids: readonly string[] | null): void {
        this.dragCohort = ids === null ? null : [...ids];
    }

    /**
     * Begins dragging `partId`. Default motion is on a horizontal work plane at the part's
     * height; holding Shift switches to vertical (lift) motion on a camera-facing plane.
     * When the grabbed part belongs to the drag cohort (the selected group), every member
     * moves with it: the grabbed part's ghost is the snap anchor, the rest follow at fixed
     * offsets, and the commit reports one shared delta.
     */
    private startDrag(partId: string, event: PointerEvent): void {
        const mesh = this.partsGroup?.getObjectByName(partId) as THREE.Mesh | undefined;
        if (mesh === undefined || this.partsGroup === null) {
            return;
        }
        // fromDrag: grabbing a member of the selected group must select, never drill into it.
        this.pickHandler?.(partId, { additive: false, fromDrag: true });

        const cohort =
            this.dragCohort !== null && this.dragCohort.includes(partId)
                ? [partId, ...this.dragCohort.filter((id) => id !== partId)]
                : [partId];
        const memberSet = new Set(cohort);

        const box = new THREE.Box3().setFromObject(mesh);
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());

        const hit = this.raycastPlane(event, this.horizontalPlane(center.y));
        const grabX = hit === null ? 0 : hit.x - center.x;
        const grabZ = hit === null ? 0 : hit.z - center.z;

        // Snapshot the non-moving parts' world AABBs once. Every cohort member is excluded —
        // a group must not snap against itself mid-drag.
        const others: AABB[] = [];
        if (this.currentSpec !== null) {
            for (const part of this.currentSpec.parts) {
                if (memberSet.has(part.id)) {
                    continue;
                }
                const material = this.currentSpec.materials.find((m) => m.id === part.materialId);
                if (material !== undefined) {
                    others.push(aabbFromPart(part, material.thickness));
                }
            }
        }

        // Ghosts for the other members, keeping their offsets from the anchor.
        const memberGhosts: { ghost: THREE.Mesh; offset: THREE.Vector3 }[] = [];
        for (const id of cohort.slice(1)) {
            const memberMesh = this.partsGroup.getObjectByName(id) as THREE.Mesh | undefined;
            if (memberMesh === undefined) {
                continue;
            }
            const memberCenter = new THREE.Box3().setFromObject(memberMesh).getCenter(new THREE.Vector3());
            const ghost = this.buildGhost(memberMesh);
            ghost.position.copy(memberCenter);
            this.scene.add(ghost);
            memberMesh.visible = false;
            memberGhosts.push({ ghost, offset: memberCenter.clone().sub(center) });
        }

        const offsetMin: Vec3 = [0, 0, 0];
        const offsetMax: Vec3 = [0, 0, 0];
        for (const { offset } of memberGhosts) {
            const o = [offset.x, offset.y, offset.z];
            for (let axis = 0; axis < 3; axis += 1) {
                offsetMin[axis] = Math.min(offsetMin[axis], o[axis]);
                offsetMax[axis] = Math.max(offsetMax[axis], o[axis]);
            }
        }

        this.drag = {
            partId,
            halfExtents: [size.x / 2, size.y / 2, size.z / 2],
            others,
            grabX,
            grabZ,
            grabY: null,
            mode: 'horizontal',
            memberIds: cohort,
            anchorStart: [center.x, center.y, center.z],
            memberGhosts,
            offsetMin,
            offsetMax,
        };
        this.ghost = this.buildGhost(mesh);
        this.ghost.position.copy(center);
        this.scene.add(this.ghost);
        mesh.visible = false;
        this.updateDrag(event);
    }

    /** A horizontal plane (normal +Y) at height `y`. */
    private horizontalPlane(y: number): THREE.Plane {
        return new THREE.Plane(new THREE.Vector3(0, 1, 0), -y);
    }

    /** Moves the ghost to the snapped position and refreshes guides + drag info. */
    private updateDrag(event: PointerEvent): void {
        const drag = this.drag;
        if (drag === null || this.ghost === null) {
            return;
        }
        const ghost = this.ghost;
        const vertical = event.shiftKey;

        let candidate: Vec3;
        let dragAxes: readonly number[];

        if (vertical) {
            // Vertical plane through the ghost, facing the camera, so pointer Y maps to world Y.
            const normal = new THREE.Vector3().subVectors(this.camera.position, ghost.position).setY(0);
            if (normal.lengthSq() < 1e-6) {
                normal.set(0, 0, 1);
            }
            normal.normalize();
            const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, ghost.position);
            const hit = this.raycastPlane(event, plane);
            if (hit === null) {
                return;
            }
            if (drag.mode !== 'vertical' || drag.grabY === null) {
                drag.grabY = hit.y - ghost.position.y; // recapture so the part doesn't jump
                drag.mode = 'vertical';
            }
            candidate = [ghost.position.x, hit.y - drag.grabY, ghost.position.z];
            dragAxes = [1];
        } else {
            const hit = this.raycastPlane(event, this.horizontalPlane(ghost.position.y));
            if (hit === null) {
                return;
            }
            if (drag.mode !== 'horizontal') {
                drag.grabX = hit.x - ghost.position.x; // recapture on switching back
                drag.grabZ = hit.z - ghost.position.z;
                drag.mode = 'horizontal';
            }
            candidate = [hit.x - drag.grabX, ghost.position.y, hit.z - drag.grabZ];
            dragAxes = [0, 2];
        }

        // Clamp before snapping (a near-horizon raycast can land the plane hit hundreds of
        // inches out) and again after (grid rounding at the boundary can overshoot) — the
        // committed spec pos must stay within schema bounds for every cohort member.
        candidate = clampAnchorToWorkspace(candidate, drag.offsetMin, drag.offsetMax, WORKSPACE_POS_BOUND);
        const result = computeSnap(candidate, drag.halfExtents, drag.others, this.snapConfig, dragAxes);
        result.center = clampAnchorToWorkspace(
            result.center,
            drag.offsetMin,
            drag.offsetMax,
            WORKSPACE_POS_BOUND,
        );
        ghost.position.set(result.center[0], result.center[1], result.center[2]);
        const snapped = result.snaps.length > 0;
        (ghost.material as THREE.MeshStandardMaterial).color.setHex(
            snapped ? this.palette.snap : this.palette.ghost,
        );
        // Cohort members ride along at their fixed offsets from the anchor.
        for (const { ghost: member, offset } of drag.memberGhosts) {
            member.position.copy(ghost.position).add(offset);
            (member.material as THREE.MeshStandardMaterial).color.setHex(
                snapped ? this.palette.snap : this.palette.ghost,
            );
        }
        this.drawGuides(result.snaps.map((s) => ({ axis: s.axis, at: s.at })));

        this.dragUpdateHandler?.({
            partId: drag.partId,
            pos: result.center,
            snapped,
            nearestGap: this.nearestGap(result.center, drag),
        });
        this.requestRender();
    }

    /** Commits the drag as one shared delta over every moved part, and tears down visuals. */
    private endDrag(): void {
        const drag = this.drag;
        const ghost = this.ghost;
        try {
            if (drag !== null && ghost !== null) {
                const delta: Vec3 = [
                    ghost.position.x - drag.anchorStart[0],
                    ghost.position.y - drag.anchorStart[1],
                    ghost.position.z - drag.anchorStart[2],
                ];
                this.dragCommitHandler?.([...drag.memberIds], delta);
            }
        } finally {
            // A commit rejected by spec validation must still tear the drag visuals down,
            // or the ghost sticks and the real mesh stays hidden.
            this.clearDrag();
            this.dragUpdateHandler?.(null);
        }
    }

    private clearDrag(): void {
        if (this.ghost !== null) {
            this.scene.remove(this.ghost);
            this.ghost.geometry.dispose();
            (this.ghost.material as THREE.Material).dispose();
            this.ghost = null;
        }
        if (this.drag !== null) {
            for (const { ghost: member } of this.drag.memberGhosts) {
                this.scene.remove(member);
                // buildGhost shares the mesh geometry — dispose only the ghost's material.
                (member.material as THREE.Material).dispose();
            }
            for (const id of this.drag.memberIds) {
                const mesh = this.partsGroup?.getObjectByName(id) as THREE.Mesh | undefined;
                if (mesh !== undefined) {
                    mesh.visible = true;
                }
            }
        }
        this.clearGuides();
        this.drag = null;
        this.requestRender();
    }

    // --- dragging props (spec 1.22) ---

    /** Abandons a prop drag, putting it back where it was. Returns whether one was on. */
    cancelPropDrag(): boolean {
        if (this.propDrag === null) return false;
        this.clearPropDrag(true);
        return true;
    }

    private startPropDrag(id: string, event: PointerEvent): void {
        const holder = this.propsGroup?.getObjectByName(id);
        if (holder === undefined) {
            this.controls.enabled = true;
            return;
        }
        this.propDrag = {
            id,
            holder,
            origin: holder.position.clone(),
            grab: null,
            startY: holder.position.y,
            moved: false,
        };
        this.updatePropDrag(event);
    }

    /**
     * Slides the prop with the pointer: onto the top of whatever part is under it, or the floor.
     * Shift keeps it at the height it started at (a tote hung on runners); Alt leaves the grid.
     */
    private updatePropDrag(event: PointerEvent): void {
        const drag = this.propDrag;
        if (drag === null) return;
        let height = drag.startY;
        let hit: THREE.Vector3 | null;
        if (event.shiftKey) {
            hit = this.raycastPlane(event, this.horizontalPlane(drag.startY));
        } else {
            const rect = this.canvas.getBoundingClientRect();
            this.pointer.set(
                ((event.clientX - rect.left) / rect.width) * 2 - 1,
                -((event.clientY - rect.top) / rect.height) * 2 + 1,
            );
            this.raycaster.setFromCamera(this.pointer, this.camera);
            // Only the nearest part counts, and only where its face looks up: a side or an
            // underside in front is not somewhere to stand it.
            const nearest = this.raycaster.intersectObjects(this.pickableParts(), false)[0];
            const top =
                nearest?.face !== undefined &&
                nearest.face !== null &&
                nearest.face.normal.clone().transformDirection(nearest.object.matrixWorld).y > 0.7
                    ? nearest
                    : undefined;
            if (top !== undefined) {
                hit = top.point.clone();
                height = top.point.y;
            } else {
                hit = this.raycastPlane(event, this.horizontalPlane(0));
                height = 0;
            }
        }
        if (hit === null) return;
        // Held level (Shift), it keeps its place under the pointer from where it was grabbed. Set
        // on a surface, its middle goes where the pointer is: a grab point measured on one surface
        // means nothing on another.
        if (drag.grab === null && event.shiftKey) {
            drag.grab = { x: hit.x - drag.origin.x, z: hit.z - drag.origin.z };
        }
        const grab = event.shiftKey && drag.grab !== null ? drag.grab : { x: 0, z: 0 };
        let x = hit.x - grab.x;
        let z = hit.z - grab.z;
        const grid = event.altKey || !this.snapConfig.gridSnap ? 0 : this.snapConfig.gridSize;
        if (grid > 0) {
            x = Math.round(x / grid) * grid;
            z = Math.round(z / grid) * grid;
        }
        drag.holder.position.set(x, height, z);
        drag.moved = true;
        this.requestRender();
    }

    private endPropDrag(): void {
        const drag = this.propDrag;
        if (drag === null) return;
        const at = drag.holder.position;
        const moved = drag.moved && at.distanceTo(drag.origin) > 1e-6;
        let committed = false;
        try {
            if (moved && this.propDragCommitHandler !== null) {
                const round = (n: number) => Math.round(n * 1000) / 1000;
                this.propDragCommitHandler(drag.id, [round(at.x), round(at.y), round(at.z)]);
                committed = true;
            }
        } finally {
            this.clearPropDrag(!committed);
        }
    }

    private clearPropDrag(restore: boolean): void {
        const drag = this.propDrag;
        if (drag === null) return;
        this.propDrag = null;
        if (restore) drag.holder.position.copy(drag.origin);
        this.controls.enabled = true;
        this.requestRender();
    }

    // --- dragging mounted hardware ---

    /** True while a piece of hardware is being dragged. */
    isDraggingHardware(): boolean {
        return this.hardwareDrag !== null;
    }

    /** Abandons a hardware drag, putting the piece back where it was. Returns whether one was on. */
    cancelHardwareDrag(): boolean {
        if (this.hardwareDrag === null) {
            return false;
        }
        this.armedHardware = null;
        this.clearHardwareDrag(true);
        return true;
    }

    private startHardwareDrag(target: { id: string; partId: string }, event: PointerEvent): void {
        const mount = (this.currentSpec?.hardware ?? []).find((h) => h.id === target.id);
        const part = this.partById.get(target.partId);
        const dims = this.partDims.get(target.partId);
        const mesh = this.partsGroup?.getObjectByName(target.partId);
        const piece = mesh?.children.find((child) => child.userData.hardwareId === target.id);
        if (
            this.currentSpec === null ||
            mount === undefined ||
            part === undefined ||
            dims === undefined ||
            piece === undefined
        ) {
            this.controls.enabled = true;
            return;
        }
        // Dragging a piece selects it, exactly as clicking it does.
        this.pickHandler?.(target.partId, { additive: false, hardwareId: target.id });
        this.hardwareDrag = {
            id: target.id,
            partId: target.partId,
            side: mount.side,
            piece,
            origin: piece.position.clone(),
            start: { x: mount.x, y: mount.y },
            current: { x: mount.x, y: mount.y },
            grab: null,
            extent: sideExtent(part, dims.thickness, mount.side),
            targets: mountTargets(this.currentSpec, target.id),
        };
        this.updateHardwareDrag(event);
    }

    /** Where the pointer's ray meets the plane of the dragged piece's side, as that side's (x, y). */
    private pointerOnSide(event: PointerEvent, drag: HardwareDragState): { x: number; y: number } | null {
        const mesh = this.partsGroup?.getObjectByName(drag.partId);
        const dims = this.partDims.get(drag.partId);
        if (mesh === undefined || dims === undefined) {
            return null;
        }
        mesh.updateMatrixWorld(true);
        const local = sidePlane(dims, dims.thickness, drag.side);
        const point = mesh.localToWorld(new THREE.Vector3(...local.point));
        const normal = new THREE.Vector3(...local.normal).transformDirection(mesh.matrixWorld);
        const hit = this.raycastPlane(event, new THREE.Plane().setFromNormalAndCoplanarPoint(normal, point));
        if (hit === null) {
            return null;
        }
        mesh.worldToLocal(hit);
        return sideCoords(dims, dims.thickness, drag.side, [hit.x, hit.y, hit.z]);
    }

    private updateHardwareDrag(event: PointerEvent): void {
        const drag = this.hardwareDrag;
        if (drag === null) {
            return;
        }
        const part = this.partById.get(drag.partId);
        const dims = this.partDims.get(drag.partId);
        const at = this.pointerOnSide(event, drag);
        if (at === null || part === undefined || dims === undefined) {
            return;
        }
        if (drag.grab === null) {
            drag.grab = { x: at.x - drag.start.x, y: at.y - drag.start.y };
        }
        // Alt drags freely: no lines, no grid (the piece still stays on its side).
        const free = event.altKey;
        const snap = snapMount(
            { x: at.x - drag.grab.x, y: at.y - drag.grab.y },
            drag.extent,
            free ? { x: [], y: [] } : drag.targets,
            {
                gridSize: free || !this.snapConfig.gridSnap ? 0 : this.snapConfig.gridSize,
                tolerance: free ? -1 : this.snapConfig.alignThreshold,
            },
        );
        drag.current = { x: snap.x, y: snap.y };
        const frame = mountFrame(part, dims.thickness, { side: drag.side, x: snap.x, y: snap.y });
        drag.piece.position.set(frame.point[0], frame.point[1], frame.point[2]);

        // A guide line across the side for each line the piece is sitting on.
        this.clearGuides();
        const mesh = drag.piece.parent;
        if (mesh !== null) {
            const material = () =>
                new THREE.LineBasicMaterial({ color: this.palette.snap, depthTest: false });
            for (const guide of snap.guides) {
                const ends = [0, guide.axis === 'x' ? drag.extent[1] : drag.extent[0]].map((across) => {
                    const end = mountFrame(part, dims.thickness, {
                        side: drag.side,
                        x: guide.axis === 'x' ? guide.at : across,
                        y: guide.axis === 'x' ? across : guide.at,
                    });
                    const lifted = new THREE.Vector3(...end.point).addScaledVector(
                        new THREE.Vector3(...end.normal),
                        0.02,
                    );
                    return mesh.localToWorld(lifted);
                });
                const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(ends), material());
                line.renderOrder = 10;
                this.guides.add(line);
            }
        }
        this.hardwareDragUpdateHandler?.({
            id: drag.id,
            partId: drag.partId,
            x: snap.x,
            y: snap.y,
            extent: drag.extent,
            snaps: snap.guides.map((g) => ({ axis: g.axis, kind: g.kind })),
        });
        this.requestRender();
    }

    /** Commits the drop as one edit; a piece dropped where it started changes nothing. */
    private endHardwareDrag(): void {
        const drag = this.hardwareDrag;
        if (drag === null) {
            return;
        }
        const moved =
            Math.abs(drag.current.x - drag.start.x) > 1e-9 || Math.abs(drag.current.y - drag.start.y) > 1e-9;
        let committed = false;
        try {
            if (moved && this.hardwareDragCommitHandler !== null) {
                this.hardwareDragCommitHandler(drag.id, { ...drag.current });
                committed = true;
            }
        } finally {
            // A commit the spec rejects leaves the old scene standing: put the piece back.
            this.clearHardwareDrag(!committed);
        }
    }

    private clearHardwareDrag(restore: boolean): void {
        const drag = this.hardwareDrag;
        if (drag === null) {
            return;
        }
        this.hardwareDrag = null;
        if (restore) {
            drag.piece.position.copy(drag.origin);
        }
        this.clearGuides();
        this.controls.enabled = true;
        this.hardwareDragUpdateHandler?.(null);
        this.requestRender();
    }

    /** Translucent copy of the dragged mesh that follows the pointer. */
    private buildGhost(mesh: THREE.Mesh): THREE.Mesh {
        const material = new THREE.MeshStandardMaterial({
            color: this.palette.ghost,
            transparent: true,
            opacity: 0.45,
            depthWrite: false,
        });
        const ghost = new THREE.Mesh(mesh.geometry, material);
        ghost.quaternion.copy(mesh.quaternion);
        ghost.name = 'drag-ghost';
        return ghost;
    }

    /** Light guide lines through each engaged snap plane (X/Z on the ground, Y as a height line). */
    private drawGuides(lines: { axis: number; at: number }[]): void {
        this.clearGuides();
        const span = 120;
        const ghostZ = this.ghost?.position.z ?? 0;
        for (const { axis, at } of lines) {
            const a = new THREE.Vector3();
            const b = new THREE.Vector3();
            if (axis === 0) {
                a.set(at, 0.02, -span);
                b.set(at, 0.02, span);
            } else if (axis === 2) {
                a.set(-span, 0.02, at);
                b.set(span, 0.02, at);
            } else {
                // Y snap: a horizontal height line at the ghost's depth.
                a.set(-span, at, ghostZ);
                b.set(span, at, ghostZ);
            }
            const geometry = new THREE.BufferGeometry().setFromPoints([a, b]);
            const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: this.palette.snap }));
            this.guides.add(line);
        }
    }

    private clearGuides(): void {
        for (const child of this.guides.children) {
            (child as THREE.Line).geometry.dispose();
            ((child as THREE.Line).material as THREE.Material).dispose();
        }
        this.guides.clear();
    }

    // --- measurement / ruler (presentation only) ---

    /** Toggles the measure tool. No-op enter while exploded (offset positions would mislead). */
    setMeasuring(on: boolean): boolean {
        if (on && (this.explodeFactor > 0 || this.openFactor > 0)) {
            return false;
        }
        this.measuring = on;
        if (on) {
            this.cancelPlacement();
            this.cancelDrag();
        }
        this.measureAnchor = null;
        this.measureResult = null;
        this.refreshMeasurements();
        return true;
    }

    isMeasuring(): boolean {
        return this.measuring;
    }

    /** Switches between whole-part and freeform-point measuring; resets the in-progress tap. */
    setMeasureMode(mode: MeasureMode): void {
        this.measureMode = mode;
        this.measureAnchor = null;
        this.measureResult = null;
        this.refreshMeasurements();
    }

    /** The app's current single selection — drives the always-on height readout (tool off too). */
    setAutoMeasure(partId: string | null): void {
        if (partId === this.autoMeasureId) {
            return;
        }
        this.autoMeasureId = partId;
        this.refreshMeasurements();
    }

    /** World AABB (min/max arrays) of a live part mesh, or null if it isn't in the scene. */
    private partBox(id: string): { min: Vec3; max: Vec3 } | null {
        const mesh = this.partsGroup?.getObjectByName(id) as THREE.Mesh | undefined;
        if (mesh === undefined) {
            return null;
        }
        const b = new THREE.Box3().setFromObject(mesh);
        return { min: [b.min.x, b.min.y, b.min.z], max: [b.max.x, b.max.y, b.max.z] };
    }

    /** Projects a world point to canvas pixels; null when it sits behind the camera. */
    private worldToScreen(v: Vec3): { x: number; y: number } | null {
        const ndc = new THREE.Vector3(v[0], v[1], v[2]).project(this.camera);
        if (ndc.z > 1) {
            return null; // behind the camera
        }
        const rect = this.canvas.getBoundingClientRect();
        return {
            x: (ndc.x * 0.5 + 0.5) * rect.width,
            y: (-ndc.y * 0.5 + 0.5) * rect.height,
        };
    }

    /**
     * Rebuilds the set of dimensions to show from the current selection + tool state, redraws
     * the 3D lines, and re-emits the labels. Presentation only — never touches the spec.
     */
    private refreshMeasurements(): void {
        const dims: { dim: Dimension; prefix: string; kind: MeasureLabel['kind'] }[] = [];

        // The focused part: the tool's anchor while measuring, else the app's selection.
        const focusId =
            this.measuring && this.measureAnchor !== null && 'partId' in this.measureAnchor
                ? this.measureAnchor.partId
                : this.autoMeasureId;
        if (focusId !== null) {
            const box = this.partBox(focusId);
            if (box !== null) {
                dims.push({ dim: heightDimension(box), prefix: '', kind: 'height' });
            }
            // Size (L×W×T) shows only inside the measure tool, to keep plain selection uncluttered.
            const part = this.partById.get(focusId);
            if (this.measuring && part !== undefined) {
                const t = this.partDims.get(focusId)?.thickness ?? 0;
                const size = sizeDimensions(part, t);
                dims.push({ dim: size.length, prefix: 'L', kind: 'size' });
                dims.push({ dim: size.width, prefix: 'W', kind: 'size' });
                dims.push({ dim: size.thickness, prefix: 'T', kind: 'size' });
            }
        }

        if (this.measureResult !== null) {
            const kind: MeasureLabel['kind'] = this.measureMode === 'points' ? 'point' : 'gap';
            dims.push({ dim: this.measureResult, prefix: '', kind });
        }

        this.liveDimensions = dims;
        this.drawDimensionObjects();
        this.emitMeasureLabels();
        this.requestRender();
    }

    /** Draws each live dimension as a line (with end caps) into the measurements group. */
    private drawDimensionObjects(): void {
        this.clearDimensionObjects();
        for (const { dim, kind } of this.liveDimensions) {
            const color =
                kind === 'gap'
                    ? this.palette.ghost
                    : kind === 'size'
                      ? this.palette.dimensionSize
                      : this.palette.dimensionPoint;
            const a = new THREE.Vector3(dim.a[0], dim.a[1], dim.a[2]);
            const b = new THREE.Vector3(dim.b[0], dim.b[1], dim.b[2]);
            const geometry = new THREE.BufferGeometry().setFromPoints([a, b]);
            const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color }));
            line.renderOrder = 999; // draw over parts so a dimension is never hidden inside a body
            (line.material as THREE.LineBasicMaterial).depthTest = false;
            this.measurements.add(line);
        }
    }

    private clearDimensionObjects(): void {
        for (const child of this.measurements.children) {
            (child as THREE.Line).geometry.dispose();
            ((child as THREE.Line).material as THREE.Material).dispose();
        }
        this.measurements.clear();
    }

    /** Projects each live dimension's midpoint to canvas pixels and emits the label set. */
    /** Shows each part's cut size on the model (`null` hides them). See `sizeLabels.ts`. */
    setSizeLabels(groups: SizeGroup[] | null): void {
        this.sizeGroupList = groups;
        if (groups === null) this.sizeLabelHandler?.([]);
        this.requestRender();
    }

    private emitSizeLabels(): void {
        const groups = this.sizeGroupList;
        if (groups === null || this.sizeLabelHandler === null || this.partsGroup === null) return;
        const candidates: SizeCandidate[] = [];
        const world = new THREE.Vector3();
        for (const group of groups) {
            let best: SizeCandidate | null = null;
            for (const anchor of group.anchors) {
                const mesh = this.partsGroup.getObjectByName(anchor.partId);
                // A hidden part has no label; an exploded or opened one is labelled where it is.
                if (mesh === undefined || !mesh.visible) continue;
                mesh.getWorldPosition(world);
                const screen = this.worldToScreen([world.x, world.y, world.z]);
                if (screen === null) continue;
                const depth = world.distanceTo(this.camera.position);
                if (best === null || depth < best.depth) best = { text: group.text, ...screen, depth };
            }
            if (best !== null) candidates.push(best);
        }
        this.sizeLabelHandler(place(candidates));
    }

    private emitMeasureLabels(): void {
        if (this.measureUpdateHandler === null) {
            return;
        }
        const labels: MeasureLabel[] = [];
        for (const { dim, prefix, kind } of this.liveDimensions) {
            const screen = this.worldToScreen(midpoint(dim));
            if (screen !== null) {
                labels.push({ x: screen.x, y: screen.y, distance: dim.distance, prefix, kind });
            }
        }
        this.measureUpdateHandler(labels);
    }

    /** Resolves a tap to a world point on a part surface, or on the ground plane (y=0). */
    private measureWorldPoint(event: PointerEvent): Vec3 | null {
        if (this.partsGroup !== null) {
            const rect = this.canvas.getBoundingClientRect();
            this.pointer.set(
                ((event.clientX - rect.left) / rect.width) * 2 - 1,
                -((event.clientY - rect.top) / rect.height) * 2 + 1,
            );
            this.raycaster.setFromCamera(this.pointer, this.camera);
            const hit = this.raycaster.intersectObjects(this.pickableParts(), false)[0];
            if (hit !== undefined) {
                return [hit.point.x, hit.point.y, hit.point.z];
            }
        }
        const ground = this.raycastPlane(event, this.horizontalPlane(0));
        return ground === null ? null : [ground.x, ground.y, ground.z];
    }

    /** Handles one tap of the two-tap measurement gesture (called from onPointerUp). */
    private handleMeasureTap(event: PointerEvent): void {
        if (this.measureMode === 'parts') {
            const id = this.pickAt(event);
            if (id === null) {
                this.measureAnchor = null; // tapping empty space clears the in-progress measurement
                this.measureResult = null;
            } else if (this.measureAnchor !== null && 'partId' in this.measureAnchor) {
                const a = this.partBox(this.measureAnchor.partId);
                const b = this.partBox(id);
                this.measureResult =
                    a !== null && b !== null && id !== this.measureAnchor.partId ? gapDimension(a, b) : null;
                this.measureAnchor = { partId: id }; // chain: the tapped part anchors the next gap
            } else {
                this.measureAnchor = { partId: id };
                this.measureResult = null;
            }
        } else {
            const point = this.measureWorldPoint(event);
            if (point === null) {
                return;
            }
            if (this.measureAnchor !== null && 'point' in this.measureAnchor) {
                this.measureResult = pointDimension(this.measureAnchor.point, point);
                this.measureAnchor = { point };
            } else {
                this.measureAnchor = { point };
                this.measureResult = null;
            }
        }
        this.refreshMeasurements();
    }

    /** Smallest signed gap from the moving part's faces to any neighbour, over all axes. */
    private nearestGap(center: Vec3, drag: DragState): number | null {
        let best: number | null = null;
        for (const axis of [0, 1, 2]) {
            const half = drag.halfExtents[axis];
            const min = center[axis] - half;
            const max = center[axis] + half;
            for (const other of drag.others) {
                for (const gap of [other.min[axis] - max, min - other.max[axis]]) {
                    if (best === null || Math.abs(gap) < Math.abs(best)) {
                        best = gap;
                    }
                }
            }
        }
        return best;
    }

    /** Raycasts the pointer against a plane, returning the world hit point or null. */
    private raycastPlane(event: PointerEvent, plane: THREE.Plane): THREE.Vector3 | null {
        const rect = this.canvas.getBoundingClientRect();
        this.pointer.set(
            ((event.clientX - rect.left) / rect.width) * 2 - 1,
            -((event.clientY - rect.top) / rect.height) * 2 + 1,
        );
        this.raycaster.setFromCamera(this.pointer, this.camera);
        const hit = new THREE.Vector3();
        return this.raycaster.ray.intersectPlane(plane, hit) === null ? null : hit;
    }

    /**
     * The mounted hardware under the pointer, if a piece of it is the nearest thing hit. Hardware
     * hangs off its part's mesh, so it is found by walking the visible parts' children.
     */
    private hardwareAt(event: MouseEvent): { id: string; partId: string } | null {
        const parts = this.pickableParts();
        const pieces: THREE.Object3D[] = [];
        for (const part of parts) {
            for (const child of part.children) {
                if (child.userData.hardwareId !== undefined) pieces.push(child);
            }
        }
        if (pieces.length === 0) {
            return null;
        }
        const rect = this.canvas.getBoundingClientRect();
        this.pointer.set(
            ((event.clientX - rect.left) / rect.width) * 2 - 1,
            -((event.clientY - rect.top) / rect.height) * 2 + 1,
        );
        this.raycaster.setFromCamera(this.pointer, this.camera);
        const piece = this.raycaster.intersectObjects(pieces, false)[0];
        if (piece === undefined) {
            return null;
        }
        // Behind a part (the far side of a panel) does not count.
        const part = this.raycaster.intersectObjects(parts, false)[0];
        if (part !== undefined && part.distance < piece.distance - 1e-3) {
            return null;
        }
        return { id: piece.object.userData.hardwareId as string, partId: piece.object.parent?.name ?? '' };
    }

    /** Tints one mounted piece as selected (or none). Survives rebuilds, like the hidden set. */
    setSelectedHardware(id: string | null): void {
        if (id === this.selectedHardwareId) {
            return;
        }
        this.selectedHardwareId = id;
        this.applyHardwareSelection();
        this.requestRender();
    }

    private applyHardwareSelection(): void {
        this.partsGroup?.traverse((object) => {
            const mesh = object as THREE.Mesh;
            if (mesh.userData.hardwareId === undefined) return;
            const selected = mesh.userData.hardwareId === this.selectedHardwareId;
            if (selected && mesh.userData.baseMaterial === undefined) {
                mesh.userData.baseMaterial = mesh.material;
                mesh.material = new THREE.MeshStandardMaterial({
                    color: this.palette.snap,
                    emissive: this.palette.snap,
                    emissiveIntensity: 0.35,
                    roughness: 0.5,
                });
            } else if (!selected && mesh.userData.baseMaterial !== undefined) {
                (mesh.material as THREE.Material).dispose();
                mesh.material = mesh.userData.baseMaterial as THREE.Material;
                delete mesh.userData.baseMaterial;
            }
        });
    }

    /** Returns the id of the front-most part under the pointer, or null. */
    private pickAt(event: MouseEvent): string | null {
        if (this.partsGroup === null) {
            return null;
        }
        const rect = this.canvas.getBoundingClientRect();
        this.pointer.set(
            ((event.clientX - rect.left) / rect.width) * 2 - 1,
            -((event.clientY - rect.top) / rect.height) * 2 + 1,
        );
        this.raycaster.setFromCamera(this.pointer, this.camera);
        const hits = this.raycaster.intersectObjects(this.partsGroup.children, false);
        return hits.length > 0 ? hits[0].object.name || null : null;
    }

    /** Amber-keyed workshop lighting. Colours and intensities come from the theme (D74). */
    private addLighting(): void {
        const light = this.palette.lighting;
        // A soft room all round (image-based light): faces turned different ways separate, and
        // metal has something to reflect. Built once; the palette only scales it.
        if (this.rich) {
            this.scene.environment = workshopEnvironmentMap(this.renderer);
            this.scene.environmentIntensity = light.environmentIntensity;
        }

        this.hemiLight = new THREE.HemisphereLight(light.hemiSky, light.hemiGround, this.ambientOf(light));
        this.scene.add(this.hemiLight);

        this.keyLight = new THREE.DirectionalLight(light.keyColor, light.keyIntensity);
        this.keyLight.position.set(60, 90, 40);
        this.keyLight.castShadow = this.rich;
        this.keyLight.shadow.mapSize.set(2048, 2048);
        this.keyLight.shadow.radius = 4;
        this.keyLight.shadow.bias = -0.0004;
        this.keyLight.shadow.normalBias = 0.04;
        this.scene.add(this.keyLight);
        this.scene.add(this.keyLight.target);

        this.fillLight = new THREE.DirectionalLight(light.fillColor, light.fillIntensity);
        this.fillLight.position.set(-50, 30, -40);
        this.scene.add(this.fillLight);
    }

    /** Without the room light, the ambient light carries its share so the model is as bright. */
    private ambientOf(light: ScenePalette['lighting']): number {
        return this.rich ? light.hemiIntensity : light.hemiIntensity + light.environmentIntensity;
    }

    /** An invisible floor that only shows the shadow falling on it. */
    private addShadowFloor(): void {
        if (!this.rich) {
            return;
        }
        this.shadowFloor = new THREE.Mesh(
            new THREE.PlaneGeometry(1000, 1000),
            new THREE.ShadowMaterial({ opacity: this.palette.lighting.shadowOpacity }),
        );
        this.shadowFloor.rotation.x = -Math.PI / 2;
        // A hair above the grid so the shadow is not cut by it.
        this.shadowFloor.position.y = 0.01;
        this.shadowFloor.receiveShadow = true;
        this.shadowFloor.name = 'shadow-floor';
        this.scene.add(this.shadowFloor);
    }

    /**
     * Aims the key light's shadow at the model: its shadow camera has to cover the whole design
     * and no more, or the shadow comes out either clipped or blurred into nothing.
     */
    private fitShadow(): void {
        if (this.keyLight === null || this.partsGroup === null || this.partsGroup.children.length === 0) {
            return;
        }
        const box = new THREE.Box3().setFromObject(this.partsGroup);
        const centre = box.getCenter(new THREE.Vector3());
        const radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 12);
        const direction = new THREE.Vector3(60, 90, 40).normalize();
        this.keyLight.position.copy(centre).addScaledVector(direction, radius * 3);
        this.keyLight.target.position.copy(centre);
        const camera = this.keyLight.shadow.camera;
        camera.left = -radius * 1.3;
        camera.right = radius * 1.3;
        camera.top = radius * 1.3;
        camera.bottom = -radius * 1.3;
        camera.near = radius * 0.5;
        camera.far = radius * 6;
        camera.updateProjectionMatrix();
        this.keyLight.target.updateMatrixWorld();
    }

    /** Ground grid in inches, muted so parts read as the focus. */
    private addGrid(): void {
        this.grid = new THREE.GridHelper(240, 40, this.palette.gridMajor, this.palette.gridMinor);
        (this.grid.material as THREE.Material).transparent = true;
        (this.grid.material as THREE.Material).opacity = 0.5;
        this.grid.name = 'ground-grid';
        this.scene.add(this.grid);
    }

    /**
     * Swaps the scene's theme colours in place (D74). Retints rather than rebuilds, so a theme
     * flip never moves the camera or re-runs CSG. Transient objects (drag ghost, snap guides,
     * placement preview) are not touched: they are rebuilt from the palette on the next pointer
     * move, and none of them outlive the gesture that drew them.
     */
    setScenePalette(palette: ScenePalette): void {
        this.palette = palette;
        (this.scene.background as THREE.Color).setHex(palette.background);
        this.renderer.toneMappingExposure = palette.lighting.exposure;

        if (this.grid !== null) {
            // GridHelper bakes its two colours into vertex colours, so retinting means rebuilding
            // its geometry — cheap, and it owns no state worth preserving.
            this.scene.remove(this.grid);
            this.grid.geometry.dispose();
            (this.grid.material as THREE.Material).dispose();
            this.grid = null;
            this.addGrid();
        }

        const light = palette.lighting;
        if (this.hemiLight !== null) {
            this.hemiLight.color.setHex(light.hemiSky);
            this.hemiLight.groundColor.setHex(light.hemiGround);
            this.hemiLight.intensity = this.ambientOf(light);
        }
        if (this.keyLight !== null) {
            this.keyLight.color.setHex(light.keyColor);
            this.keyLight.intensity = light.keyIntensity;
        }
        this.scene.environmentIntensity = light.environmentIntensity;
        if (this.shadowFloor !== null) {
            (this.shadowFloor.material as THREE.ShadowMaterial).opacity = light.shadowOpacity;
        }
        if (this.fillLight !== null) {
            this.fillLight.color.setHex(light.fillColor);
            this.fillLight.intensity = light.fillIntensity;
        }

        // The persistent, palette-coloured overlays have to be redrawn from current state.
        this.applyHighlight();
        this.applyAiHighlights();
        this.drawDimensionObjects();
        this.requestRender();
    }

    /**
     * Replaces the rendered design. Disposes the previous parts first. Framing is opt-in
     * (frame on first load / fixture switch, not on every property edit — that would jerk
     * the camera). Re-applies the current selection highlight after rebuilding.
     */
    loadSpec(spec: Spec, options: { frame?: boolean } = {}): void {
        // The dragged piece is about to be rebuilt; a drag can't outlive it.
        this.propDrag = null;
        this.armedProp = null;
        if (this.hardwareDrag !== null) {
            this.hardwareDrag = null;
            this.clearGuides();
            this.hardwareDragUpdateHandler?.(null);
        }
        this.clearParts();
        this.partDims.clear();
        this.partById.clear();
        const thicknessById = new Map(spec.materials.map((m) => [m.id, m.thickness]));
        for (const part of spec.parts) {
            this.partDims.set(part.id, {
                l: part.size.l,
                w: part.size.w,
                thickness: thicknessById.get(part.materialId) ?? 0.75,
            });
            this.partById.set(part.id, part);
        }
        // A spec reload can drop/rename measured parts — rebuild the ruler against the new scene.
        this.refreshMeasurements();
        this.partsGroup = buildSpecGroup(spec, this.materialProvider);
        // Meshes are built at their authored (spec) pose; remember it so the view transforms
        // (explode, open) can offset from — and return exactly to — it.
        for (const child of this.partsGroup.children) {
            child.userData.basePos = [child.position.x, child.position.y, child.position.z];
            const q = child.quaternion;
            child.userData.baseQuat = [q.x, q.y, q.z, q.w];
        }
        this.scene.add(this.partsGroup);
        this.propsGroup = buildPropsGroup(spec, this.models);
        this.propsGroup.visible = this.propsVisible;
        this.scene.add(this.propsGroup);
        this.currentSpec = spec;
        this.loadMissingModels(spec);
        // Hardware casts too (a caster's shadow is what puts it on the floor); fastener marks don't.
        this.partsGroup.traverse((object) => {
            if (object.userData.hardware !== undefined) object.castShadow = true;
        });
        this.fitShadow();
        this.applyPose();
        this.applyVisibility(); // hidden ids are keyed by part id, so they outlive a rebuild
        this.applyHardwareSelection();
        if (options.frame === true) {
            this.frameToParts();
        }
        this.applyHighlight();
        this.applyAiHighlights(); // re-outline diffed parts after a rebuild (ids persist)
        this.requestRender();
        this.applyCsgOps(spec);
    }

    /**
     * Sets the exploded-view factor (0 = assembled, 1 = fully exploded). Presentation only:
     * meshes translate away from the assembly centre; the spec keeps its authored transforms.
     */
    setExplode(factor: number): void {
        const clamped = Math.min(1, Math.max(0, factor));
        if (clamped === this.explodeFactor) {
            return;
        }
        this.explodeFactor = clamped;
        this.cancelDrag(); // a live drag would otherwise commit an exploded position
        if (clamped > 0) {
            this.openFactor = 0; // an exploded door has no hinge line to swing on
            this.cancelPlacement(); // placement coords through separated parts would mislead
            if (this.measuring) {
                this.setMeasuring(false); // measured distances through separated parts would mislead
            }
        }
        this.applyPose();
        this.applyAiHighlights(); // BoxHelpers wrap moved meshes — rebuild so they follow
        this.requestRender();
    }

    getExplode(): number {
        return this.explodeFactor;
    }

    /**
     * Swings doors and slides drawers open (0 = shut, 1 = fully open). Presentation only (§3.3):
     * the spec keeps the closed transforms, so a design is never saved mid-swing.
     */
    setOpen(factor: number): void {
        const clamped = Math.min(1, Math.max(0, factor));
        if (clamped === this.openFactor) {
            return;
        }
        this.openFactor = clamped;
        this.cancelDrag(); // a drop mid-swing would commit the opened position
        if (clamped > 0) {
            this.explodeFactor = 0; // the two views are mutually exclusive
            this.cancelPlacement(); // an op placed on a swung door would land at the wrong spot
            if (this.measuring) {
                this.setMeasuring(false);
            }
        }
        this.applyPose();
        this.applyAiHighlights();
        this.requestRender();
    }

    getOpen(): number {
        return this.openFactor;
    }

    /**
     * Hides part meshes so the user can see past them — a back panel out of the way of the shelf
     * behind it. Presentation only, and the strictest sense of it: hiding changes what is drawn
     * and nothing else. The spec is untouched, so the cut list still lists a hidden part, the
     * linter still judges it, and it is still built. Ids that are not in the spec are kept
     * anyway — a part hidden before an AI edit that briefly drops it comes back hidden.
     */
    setHidden(ids: Iterable<string>): void {
        const next = new Set(ids);
        const same = next.size === this.hiddenIds.size && [...next].every((id) => this.hiddenIds.has(id));
        if (same) {
            return;
        }
        this.hiddenIds = next;
        this.cancelDrag(); // dragging something invisible is how a part ends up somewhere absurd
        this.applyVisibility();
        this.applyAiHighlights(); // a BoxHelper around a hidden mesh would outline nothing
        this.requestRender();
    }

    /** The ids currently hidden (a copy — callers must not reach into the engine's state). */
    getHidden(): Set<string> {
        return new Set(this.hiddenIds);
    }

    /** Hides these on top of whatever is already hidden. */
    hide(ids: Iterable<string>): void {
        this.setHidden([...this.hiddenIds, ...ids]);
    }

    /** Shows only these: everything else in the spec goes away (the "look at this one" gesture). */
    isolate(ids: Iterable<string>): void {
        const keep = new Set(ids);
        if (keep.size === 0 || this.currentSpec === null) {
            return;
        }
        this.setHidden(this.currentSpec.parts.map((p) => p.id).filter((id) => !keep.has(id)));
    }

    showAll(): void {
        this.setHidden([]);
    }

    /**
     * The meshes a click may land on. A hidden part is not merely undrawn — it is out of the way,
     * so a click reaches whatever stands behind it, which is the entire point of hiding it.
     */
    private pickableParts(): THREE.Object3D[] {
        return this.partsGroup === null
            ? []
            : this.partsGroup.children.filter((child) => !this.hiddenIds.has(child.name));
    }

    /** Applies the hidden set to the meshes. Called on every rebuild so it survives a spec change. */
    private applyVisibility(): void {
        if (this.partsGroup === null) {
            return;
        }
        for (const child of this.partsGroup.children) {
            child.visible = !this.hiddenIds.has(child.name);
        }
    }

    /**
     * Puts every part mesh where the active view says it goes: back at its authored pose first,
     * then exploded or opened. Resetting first is what makes both views exactly reversible and
     * lets one replace the other without the offsets compounding.
     */
    private applyPose(): void {
        if (this.partsGroup === null) {
            return;
        }
        for (const child of this.partsGroup.children) {
            const basePos = child.userData.basePos as Vec3 | undefined;
            if (basePos !== undefined) {
                child.position.set(basePos[0], basePos[1], basePos[2]);
            }
            const baseQuat = child.userData.baseQuat as [number, number, number, number] | undefined;
            if (baseQuat !== undefined) {
                child.quaternion.set(baseQuat[0], baseQuat[1], baseQuat[2], baseQuat[3]);
            }
        }

        if (this.explodeFactor > 0) {
            const sources = this.partsGroup.children.map((child) => ({
                id: child.name,
                pos: (child.userData.basePos ?? [
                    child.position.x,
                    child.position.y,
                    child.position.z,
                ]) as Vec3,
            }));
            const positions = explodedPositions(sources, this.explodeFactor);
            for (const child of this.partsGroup.children) {
                const pos = positions.get(child.name);
                if (pos !== undefined) {
                    child.position.set(pos[0], pos[1], pos[2]);
                }
            }
            openHingedDoors(this.partsGroup, 0, true);
            updateHingeLinks(this.partsGroup, true);
            return;
        }

        if (this.openFactor > 0 && this.currentSpec !== null) {
            const poses = openedPoses(this.currentSpec, this.openFactor);
            for (const child of this.partsGroup.children) {
                const pose = poses.get(child.name);
                if (pose !== undefined) {
                    child.position.set(pose.pos[0], pose.pos[1], pose.pos[2]);
                    child.quaternion.set(pose.quat[0], pose.quat[1], pose.quat[2], pose.quat[3]);
                }
            }
        }
        // Doors on Blum hinges are opened by the hinge itself.
        openHingedDoors(this.partsGroup, this.currentSpec === null ? 0 : this.openFactor, false);
        this.foldLeafBrackets(this.explodeFactor > 0 ? 0 : this.openFactor);
        updateHingeLinks(this.partsGroup, false);
    }

    /**
     * A leaf's folding brackets fold with it: the arm is under the leaf and turns with it, while
     * the leg stays screwed to the post. Rebuilt only when the angle changes.
     */
    private foldLeafBrackets(factor: number): void {
        const fold = factor * LEAF_FOLD_RAD;
        this.partsGroup?.traverse((object) => {
            const model = object.userData.bracketModel as HardwareModel | undefined;
            if (model === undefined || object.userData.fold === fold || !(object instanceof THREE.Mesh)) {
                return;
            }
            object.geometry.dispose();
            object.geometry = foldingBracketGeometry(model, fold);
            object.userData.fold = fold;
        });
    }

    /**
     * Cuts the boolean ops asynchronously via the CSG worker (never on the main thread), swapping
     * in the cut geometry when it returns. Results after a newer loadSpec are discarded.
     *
     * That is every part's holes, plus the channels of a shaped part — whose mesh came off the
     * outline-extrude path as a full-thickness blank (D72). A rectangular part's channels are
     * already in its mesh, cut procedurally, and must not be sent here.
     */
    private applyCsgOps(spec: Spec): void {
        const generation = (this.csgGeneration += 1);
        const materials = new Map<string, Material>(spec.materials.map((m) => [m.id, m]));

        // Holes the door hardware needs (concealed-hinge cups): cut like authored ones, but
        // derived from the movables, never stored in the spec.
        const derived = derivedHoleOps(spec);

        for (const part of spec.parts) {
            const bored = derived.get(part.id) ?? [];
            const holes = holeSpecsOf(part.ops ?? []).concat(holeSpecsOf(bored));
            const channels = csgChannelsOf(part);
            const cutouts = cutoutSpecsOf(part.ops ?? []);
            const material = materials.get(part.materialId);
            const mesh = this.partsGroup?.getObjectByName(part.id) as THREE.Mesh | undefined;
            if (
                (holes.length === 0 && channels.length === 0 && cutouts.length === 0) ||
                material === undefined ||
                mesh === undefined
            ) {
                continue;
            }
            const dims = { l: part.size.l, w: part.size.w, thickness: material.thickness };
            // The cut geometry is a pure function of the blank and every op on it, so the whole
            // ops array goes into the key — channels included, and in their authored order.
            const key = `${part.id}|${material.thickness}|${part.size.l}x${part.size.w}|${JSON.stringify(part.ops)}|${JSON.stringify(bored)}`;
            void (this.partCsg ??= new PartCsg(this.csgWorkerFactory))
                .subtract(key, mesh.geometry, holes, channels, dims, cutouts)
                .then((geometry) => {
                    const current = this.partsGroup?.getObjectByName(part.id) as THREE.Mesh | undefined;
                    if (this.disposed || generation !== this.csgGeneration || current === undefined) {
                        geometry.dispose();
                        return;
                    }
                    shadeGrain(geometry, part.grainAxis);
                    current.geometry.dispose();
                    current.geometry = geometry;
                    this.requestRender();
                });
        }
    }

    /**
     * The assembly as a glTF 2.0 file (JSON, buffers embedded), for other 3D software. Every part
     * as built: holes cut, hardware on, in its assembled pose (never exploded, doors shut), hidden
     * parts included. glTF counts in metres with +Y up, so the inch scene is scaled to suit.
     */
    async exportGltf(name: string): Promise<string> {
        const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
        const root = this.exportRoot(name);
        root.scale.setScalar(0.0254);
        const gltf = await new GLTFExporter().parseAsync(root, { binary: false, onlyVisible: true });
        return JSON.stringify(gltf);
    }

    /**
     * The assembly as USDZ for AR Quick Look on iPhone and iPad: the same parts as glTF, in metres
     * with +Y up, set on the floor (horizontal plane anchoring) at its real size.
     */
    async exportUsdz(name: string): Promise<Uint8Array> {
        const { USDZExporter } = await import('three/addons/exporters/USDZExporter.js');
        const root = this.exportRoot(name);
        root.scale.setScalar(0.0254);
        root.updateMatrixWorld(true);
        return new USDZExporter().parseAsync(root, { quickLookCompatible: true, onlyVisible: true });
    }

    /**
     * The assembly as a mesh file, in millimetres. STL (binary) is for a slicer, which wants +Z
     * up, so the model is turned upright for it; OBJ keeps +Y up, as Blender and most modelling
     * software read it. Built from the same parts as glTF.
     */
    async exportMesh(name: string, format: 'stl' | 'obj'): Promise<Uint8Array | string> {
        // A mesh file is for printing or modelling the piece itself: the props stay out.
        const root = this.exportRoot(name, false);
        root.scale.setScalar(25.4);
        if (format === 'stl') root.rotation.x = Math.PI / 2;
        root.updateMatrixWorld(true);
        if (format === 'stl') {
            const { STLExporter } = await import('three/addons/exporters/STLExporter.js');
            const view = new STLExporter().parse(root, { binary: true }) as DataView;
            return new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
        }
        const { OBJExporter } = await import('three/addons/exporters/OBJExporter.js');
        return new OBJExporter().parse(root);
    }

    /** Every part as built, in its assembled pose, without the editor's line work and marks. */
    private exportRoot(name: string, withProps = true): THREE.Group {
        if (this.partsGroup === null) {
            throw new Error('Nothing to export yet.');
        }
        const root = new THREE.Group();
        root.name = name;
        for (const child of this.partsGroup.children) {
            const copy = child.clone(true);
            const pos = child.userData.basePos as Vec3 | undefined;
            const quat = child.userData.baseQuat as [number, number, number, number] | undefined;
            if (pos !== undefined) copy.position.set(pos[0], pos[1], pos[2]);
            if (quat !== undefined) copy.quaternion.set(quat[0], quat[1], quat[2], quat[3]);
            copy.visible = true;
            const lines: THREE.Object3D[] = [];
            copy.traverse((object) => {
                // Selection outlines, other line work, and the marks painted on a face where a
                // pocket hole or countersink goes are editor chrome, not the model.
                const fastener = object.userData.fastener as string | undefined;
                if (
                    (object as THREE.Line).isLine === true ||
                    (object as THREE.Points).isPoints === true ||
                    fastener === 'pocketMouth' ||
                    fastener === 'countersink'
                ) {
                    lines.push(object);
                    return;
                }
                if (fastener !== undefined) object.name = fastener === 'screw' ? 'Screw' : 'Pocket screw';
                // A selected hardware piece wears a highlight; export what it is made of.
                const base = object.userData.baseMaterial as THREE.Material | undefined;
                if (base !== undefined) (object as THREE.Mesh).material = base;
                const item = object.userData.itemId as string | undefined;
                if (object !== copy && item !== undefined) object.name = findItem(item)?.name ?? item;
                object.userData = {};
            });
            for (const line of lines) line.removeFromParent();
            const part = this.partById.get(child.name);
            copy.name = part?.name ?? child.name;
            copy.userData = { partId: child.name };
            root.add(copy);
        }
        if (withProps && this.propsGroup !== null) {
            const names = new Map(
                (this.currentSpec?.props ?? []).map((p) => [p.id, p.name ?? findItem(p.item)?.name]),
            );
            for (const holder of this.propsGroup.children) {
                const copy = holder.clone(true);
                copy.name = names.get(holder.name) ?? holder.name;
                copy.traverse((object) => (object.userData = {}));
                root.add(copy);
            }
        }
        return root;
    }

    /** Captures the current 3D view as a downscaled PNG for the project thumbnail (§7.2). */
    async snapshot(maxSize = 512, type: 'image/png' | 'image/jpeg' = 'image/png'): Promise<Blob | null> {
        if (this.disposed) {
            return null;
        }
        this.renderer.render(this.scene, this.camera); // ensure the buffer holds the latest frame
        const src = this.canvas;
        if (src.width === 0 || src.height === 0) {
            return null;
        }
        const scale = Math.min(1, maxSize / Math.max(src.width, src.height));
        const target = document.createElement('canvas');
        target.width = Math.max(1, Math.round(src.width * scale));
        target.height = Math.max(1, Math.round(src.height * scale));
        const ctx = target.getContext('2d');
        if (ctx === null) {
            return null;
        }
        if (type === 'image/jpeg') {
            // JPEG has no transparency: put the view on the scene's own background colour.
            ctx.fillStyle = `#${this.palette.background.toString(16).padStart(6, '0')}`;
            ctx.fillRect(0, 0, target.width, target.height);
        }
        ctx.drawImage(src, 0, 0, target.width, target.height);
        return new Promise<Blob | null>((resolve) => target.toBlob(resolve, type, 0.85));
    }

    /** Sets which parts are highlighted as selected (a group highlights all its members). */
    setSelected(ids: readonly string[]): void {
        this.selectedIds = new Set(ids);
        this.applyHighlight();
        this.requestRender();
    }

    /** Re-centers and re-frames the camera on the current parts (explicit). */
    frame(): void {
        this.frameToParts();
        this.requestRender();
    }

    /** Outlines the given parts to show what an AI edit changed (§5). Pass [] to clear. */
    setHighlight(ids: string[]): void {
        this.highlightIds = [...ids];
        this.applyAiHighlights();
        this.requestRender();
    }

    private applyAiHighlights(): void {
        this.disposeHighlights();
        if (this.partsGroup === null) {
            return;
        }
        for (const id of this.highlightIds) {
            const mesh = this.partsGroup.getObjectByName(id);
            if (mesh !== undefined) {
                const helper = new THREE.BoxHelper(mesh, this.palette.selection);
                (helper.material as THREE.LineBasicMaterial).depthTest = false;
                this.highlights.add(helper);
            }
        }
    }

    private disposeHighlights(): void {
        for (const child of this.highlights.children) {
            const helper = child as THREE.BoxHelper;
            helper.geometry.dispose();
            (helper.material as THREE.Material).dispose();
        }
        this.highlights.clear();
    }

    /** Dismisses the AI diff outlines (called when the user next interacts). */
    private clearHighlight(): void {
        if (this.highlightIds.length === 0) {
            return;
        }
        this.highlightIds = [];
        this.disposeHighlights();
        this.requestRender();
    }

    /**
     * Marks the selected meshes: an emissive tint plus a two-tone outline (D75).
     *
     * The emissive alone was never a sufficient signal — added to a mid-tone wood it lands around
     * 1.4:1 against the unselected surface, well under the 3:1 WCAG asks of a UI state, and it is
     * weakest on the palest species. The outline carries the signal instead; the tint stays
     * because it still reads at a glance on a part turned away from the light.
     */
    private applyHighlight(): void {
        if (this.partsGroup === null) {
            return;
        }
        for (const child of this.partsGroup.children) {
            const material = (child as THREE.Mesh).material;
            if (Array.isArray(material) || material === undefined) {
                continue;
            }
            const standard = material as THREE.MeshStandardMaterial;
            if (standard.emissive === undefined) {
                continue;
            }
            const selected = this.selectedIds.has(child.name);
            standard.emissive.setHex(selected ? this.palette.selection : 0x000000);
            standard.emissiveIntensity = selected ? 0.4 : 0;
        }
        this.applySelectionOutlines();
    }

    /**
     * Rebuilds the selection outlines. Each is two `LineSegments` over the part's own edges — a
     * casing scaled a hair proud of the core — parented to the mesh so they inherit its transform
     * and follow a drag or a rotation without any per-frame work. Built from the live geometry, so
     * a notch or a curve is outlined as cut rather than boxed.
     */
    private applySelectionOutlines(): void {
        this.disposeSelectionOutlines();
        if (this.partsGroup === null) {
            return;
        }
        for (const child of this.partsGroup.children) {
            const mesh = child as THREE.Mesh;
            if (!this.selectedIds.has(mesh.name) || mesh.geometry === undefined) {
                continue;
            }
            const edges = new THREE.EdgesGeometry(mesh.geometry, 20);
            for (const [color, scale] of [
                [this.palette.selectionCasing, 1.012],
                [this.palette.selectionCore, 1.0],
            ] as const) {
                const line = new THREE.LineSegments(
                    edges,
                    new THREE.LineBasicMaterial({ color, depthTest: true }),
                );
                line.scale.setScalar(scale);
                line.name = SELECTION_OUTLINE;
                // Draw after the parts so the core wins the z-fight with its own casing.
                line.renderOrder = 1;
                mesh.add(line);
            }
            // Both lines share the geometry; tag it so disposal frees it exactly once.
            this.selectionOutlineGeometries.push(edges);
        }
    }

    private disposeSelectionOutlines(): void {
        this.partsGroup?.children.forEach((child) => {
            const outlines = child.children.filter((c) => c.name === SELECTION_OUTLINE);
            for (const outline of outlines) {
                child.remove(outline);
                ((outline as THREE.LineSegments).material as THREE.Material).dispose();
            }
        });
        for (const geometry of this.selectionOutlineGeometries) {
            geometry.dispose();
        }
        this.selectionOutlineGeometries = [];
    }

    /** Positions the camera + orbit target to frame the current parts. */
    private frameToParts(): void {
        if (this.partsGroup === null || this.partsGroup.children.length === 0) {
            return;
        }
        this.viewFrom('three-quarter');
    }

    /**
     * Looks at the whole design from a preset direction, filling about 60% of the view: from the
     * front, the side (+X), straight down, or the three-quarter view a new design opens in.
     */
    viewFrom(view: 'front' | 'side' | 'top' | 'three-quarter' | 'fit'): void {
        if (this.partsGroup === null || this.partsGroup.children.length === 0) {
            return;
        }
        const box = new THREE.Box3().setFromObject(this.partsGroup);
        const center = box.getCenter(new THREE.Vector3());
        let direction: THREE.Vector3;
        switch (view) {
            case 'front':
                direction = new THREE.Vector3(0, 0, 1);
                break;
            case 'side':
                direction = new THREE.Vector3(1, 0, 0);
                break;
            case 'top':
                // A hair off vertical, so the orbit controls keep a sensible "up".
                direction = new THREE.Vector3(0, 1, 0.001);
                break;
            case 'fit':
                direction = this.camera.position.clone().sub(this.controls.target);
                if (direction.lengthSq() < 1e-9) direction.set(1, 0.85, 1);
                break;
            default:
                direction = new THREE.Vector3(1, 0.85, 1);
        }
        direction.normalize();
        const distance = fitDistance(box, center, direction, this.camera.fov, this.camera.aspect, 0.6);
        this.aim(center, direction, distance, distance * 20);
    }

    /**
     * Zooms in on some parts from the current direction, filling about half the view, so a hinge
     * or a shelf can be seen up close. Returns false (and leaves the camera) when none is in the
     * scene.
     */
    frameParts(ids: readonly string[]): boolean {
        if (this.partsGroup === null) return false;
        const box = new THREE.Box3();
        for (const id of ids) {
            const mesh = this.partsGroup.getObjectByName(id);
            if (mesh !== undefined) box.expandByObject(mesh);
        }
        if (box.isEmpty()) return false;
        const center = box.getCenter(new THREE.Vector3());
        const direction = this.camera.position.clone().sub(this.controls.target);
        if (direction.lengthSq() < 1e-9) direction.set(1, 0.85, 1);
        direction.normalize();
        const distance = fitDistance(box, center, direction, this.camera.fov, this.camera.aspect, 0.5);
        // Far enough to keep the whole design in view when zooming back out from up close.
        const whole = new THREE.Box3().setFromObject(this.partsGroup);
        const reach = distance + whole.getSize(new THREE.Vector3()).length();
        this.aim(center, direction, distance, Math.max(distance * 20, reach * 20));
        return true;
    }

    private aim(center: THREE.Vector3, direction: THREE.Vector3, distance: number, far: number): void {
        this.controls.target.copy(center);
        this.camera.position.copy(center).addScaledVector(direction, distance);
        this.camera.near = Math.max(distance / 200, 0.1);
        this.camera.far = far;
        this.camera.updateProjectionMatrix();
        this.controls.update();
        this.requestRender();
    }

    /** Schedules a single render on the next frame (dirty flag). */
    requestRender = (): void => {
        if (this.renderScheduled || this.disposed) {
            return;
        }
        this.renderScheduled = true;
        requestAnimationFrame(() => {
            this.renderScheduled = false;
            if (this.disposed) {
                return;
            }
            this.controls.update();
            this.renderer.render(this.scene, this.camera);
            // Re-project ruler labels so they stay pinned to their 3D points as the camera moves.
            if (this.liveDimensions.length > 0) {
                this.emitMeasureLabels();
            }
            if (this.sizeGroupList !== null) this.emitSizeLabels();
        });
    };

    /** Matches the drawing buffer to the canvas's CSS size. */
    resize(): void {
        const width = this.canvas.clientWidth || 1;
        const height = this.canvas.clientHeight || 1;
        this.renderer.setSize(width, height, false);
        this.camera.aspect = width / height;
        this.camera.updateProjectionMatrix();
        this.requestRender();
    }

    private clearParts(): void {
        if (this.partsGroup === null) {
            return;
        }
        // Before the group goes: `disposeObject` would free the outlines' geometry as it recurses,
        // but the bookkeeping array would keep pointing at it.
        this.disposeSelectionOutlines();
        this.scene.remove(this.partsGroup);
        disposeObject(this.partsGroup);
        this.partsGroup = null;
        if (this.propsGroup !== null) {
            this.scene.remove(this.propsGroup);
            disposeObject(this.propsGroup);
            this.propsGroup = null;
        }
    }

    /** Loads the imported models the spec shows that aren't loaded yet, then redraws the props. */
    private loadMissingModels(spec: Spec): void {
        const source = this.modelSource;
        if (source === null) return;
        for (const model of spec.models ?? []) {
            const hash = model.hash;
            if (this.models.has(hash) || this.modelsLoading.has(hash)) continue;
            this.modelsLoading.add(hash);
            source(hash)
                .then((bytes) => (bytes === null ? null : loadKeptModel(bytes)))
                .then((object) => {
                    if (object === null || this.disposed) return;
                    this.models.set(hash, object);
                    this.rebuildProps();
                })
                .catch(() => {
                    // Missing or unreadable: it stays a box of its size.
                })
                .finally(() => this.modelsLoading.delete(hash));
        }
    }

    /** A model the editor already holds (just imported), so it is drawn without fetching it back. */
    addLoadedModel(hash: string, object: THREE.Object3D): void {
        this.models.set(hash, object);
        this.rebuildProps();
    }

    /** The imported models loaded so far, by hash: the video draws the same ones. */
    loadedModels(): ReadonlyMap<string, THREE.Object3D> {
        return this.models;
    }

    private rebuildProps(): void {
        if (this.currentSpec === null || this.partsGroup === null) return;
        if (this.propsGroup !== null) {
            this.scene.remove(this.propsGroup);
            disposeObject(this.propsGroup);
        }
        this.propsGroup = buildPropsGroup(this.currentSpec, this.models);
        this.propsGroup.visible = this.propsVisible;
        this.scene.add(this.propsGroup);
        this.requestRender();
    }

    /** Shows or hides the props (spec 1.22), such as the totes on a rack, to see the woodwork. */
    setPropsVisible(visible: boolean): void {
        this.propsVisible = visible;
        if (this.propsGroup !== null) this.propsGroup.visible = visible;
        this.requestRender();
    }

    /** The prop under the pointer, unless a part stands in front of it. */
    private propAt(event: MouseEvent): string | null {
        if (this.propsGroup === null || !this.propsGroup.visible || this.propsGroup.children.length === 0) {
            return null;
        }
        const rect = this.canvas.getBoundingClientRect();
        this.pointer.set(
            ((event.clientX - rect.left) / rect.width) * 2 - 1,
            -((event.clientY - rect.top) / rect.height) * 2 + 1,
        );
        this.raycaster.setFromCamera(this.pointer, this.camera);
        const prop = this.raycaster.intersectObjects(this.propsGroup.children, true)[0];
        if (prop === undefined) {
            return null;
        }
        const part = this.raycaster.intersectObjects(this.pickableParts(), false)[0];
        if (part !== undefined && part.distance < prop.distance - 1e-3) {
            return null;
        }
        return (prop.object.userData.propId as string | undefined) ?? null;
    }

    /** Releases all GPU/DOM resources. Safe to call once. */
    dispose(): void {
        if (this.disposed) {
            return;
        }
        this.disposed = true;
        this.scene.environment?.dispose();
        this.cancelLongPress();
        this.clearDrag();
        this.placement = null;
        this.disposePlacementGhost();
        this.canvas.removeEventListener('pointerdown', this.onPointerDown, true);
        this.canvas.removeEventListener('pointermove', this.onPointerMove);
        this.canvas.removeEventListener('pointerup', this.onPointerUp);
        this.canvas.removeEventListener('pointercancel', this.onPointerUp);
        this.canvas.removeEventListener('contextmenu', this.onContextMenu);
        this.resizeObserver.disconnect();
        this.controls.removeEventListener('change', this.requestRender);
        this.controls.dispose();
        this.disposeHighlights();
        this.clearDimensionObjects();
        this.clearParts();
        this.grain?.dispose();
        this.partCsg?.dispose();
        this.renderer.dispose();
    }
}

/** Extracts a part's hole ops as worker-serializable hole specs (§3.1). */
function holeSpecsOf(ops: Op[]): HoleSpec[] {
    return ops
        .filter((op): op is Extract<typeof op, { type: 'hole' }> => op.type === 'hole')
        .map((op) => ({ face: op.face, x: op.x, y: op.y, diameter: op.diameter, depth: op.depth }));
}

/** A part's cutouts (spec 1.22), as the worker takes them. */
function cutoutSpecsOf(ops: Op[]): CutoutSpec[] {
    return ops
        .filter((op): op is Extract<typeof op, { type: 'cutout' }> => op.type === 'cutout')
        .map(({ face, x, y, length, width, depth, radius }) => ({
            face,
            x,
            y,
            length,
            width,
            depth,
            radius,
        }));
}

/**
 * The channel ops the CSG worker has to cut (D72). Only a shaped part — one carrying a curve or a
 * notch — reaches the renderer as a full-thickness extruded blank; every other part had its
 * channels slabbed procedurally by `buildPartGeometry`, and cutting them a second time would just
 * burn a boolean on material that is already gone.
 */
function csgChannelsOf(part: Part): ChannelSpec[] {
    const ops = part.ops ?? [];
    if (!ops.some((op) => op.type === 'curve' || op.type === 'notch')) {
        return [];
    }
    return ops.filter(isChannel);
}

/** Recursively disposes geometries, materials and their maps under an object. */
function disposeObject(root: THREE.Object3D): void {
    root.traverse((obj) => {
        const mesh = obj as Partial<THREE.Mesh>;
        mesh.geometry?.dispose();
        const material = mesh.material;
        if (Array.isArray(material)) {
            material.forEach(disposeMaterial);
        } else if (material) {
            disposeMaterial(material);
        }
    });
}

function disposeMaterial(material: THREE.Material): void {
    disposeOwnMap(material);
    material.dispose();
}

/**
 * How far back the camera stands so the box fills `fill` of the view: every corner, projected
 * along the view direction, must land inside that share of both the vertical and the horizontal
 * field of view. Exact for a box, so a long low console fills the view as well as a tall cabinet.
 */
export function fitDistance(
    box: THREE.Box3,
    center: THREE.Vector3,
    direction: THREE.Vector3,
    fovDegrees: number,
    aspect: number,
    fill: number,
): number {
    const back = direction.clone().normalize();
    const worldUp = Math.abs(back.y) > 0.99 ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(0, 1, 0);
    const right = new THREE.Vector3().crossVectors(worldUp, back).normalize();
    const up = new THREE.Vector3().crossVectors(back, right);
    const tanV = Math.tan(THREE.MathUtils.degToRad(fovDegrees / 2)) * fill;
    const tanH = tanV * aspect;
    let distance = 1;
    for (const x of [box.min.x, box.max.x]) {
        for (const y of [box.min.y, box.max.y]) {
            for (const z of [box.min.z, box.max.z]) {
                const corner = new THREE.Vector3(x, y, z).sub(center);
                // A corner toward the camera (positive along `back`) is that much closer to it.
                const toward = corner.dot(back);
                distance = Math.max(
                    distance,
                    Math.abs(corner.dot(right)) / tanH + toward,
                    Math.abs(corner.dot(up)) / tanV + toward,
                );
            }
        }
    }
    return distance;
}

/**
 * Whether WebGL is being drawn on the CPU (SwiftShader, llvmpipe, Microsoft Basic Render): a VM, a
 * machine with no usable GPU driver, or CI. Browsers may hide the renderer's name; then assume a GPU.
 */
export function isSoftwareRenderer(renderer: THREE.WebGLRenderer): boolean {
    try {
        const gl = renderer.getContext();
        const info = gl.getExtension('WEBGL_debug_renderer_info');
        const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
        return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
    } catch {
        return false;
    }
}
