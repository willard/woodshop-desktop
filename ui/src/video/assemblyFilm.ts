/**
 * Renders the assembly video: the design drawn frame by frame in its own WebGL canvas, captioned
 * on a 2D canvas, encoded to H.264 with WebCodecs and wrapped as an MP4 (`mp4-muxer`).
 *
 * Frames are drawn and encoded one at a time, not recorded as they play, so the video comes out
 * smooth at its full frame rate however busy the design and however slow the machine, and the
 * same MP4 on every system that has an H.264 encoder (WebView2 on Windows, WebKit on macOS).
 * The scene is lit like the editor's (see `EditorEngine.addLighting`).
 */
import * as THREE from 'three';
import { applyFilmicLook, workshopEnvironmentMap } from '@/engine/environment';
import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type { Spec } from '@/spec';
import { assemblyOrder } from '@/cutlist';
import { buildPropsGroup, buildSpecGroup, openHingedDoors, updateHingeLinks } from '@/engine/buildScene';
import { openedPoses } from '@/engine/open';
import {
    createGrainTexture,
    disposeOwnMap,
    finishedMaterial,
    grainReady,
    woodMaterialProvider,
} from '@/engine/materials';
import { explodedPositions } from '@/engine/explode';
import { loadKeptModel } from '@/engine/importedModels';
import { isSoftwareRenderer } from '@/engine/EditorEngine';
import { scenePalette, type ThemeName } from '@/engine/theme';
import { lookOf } from '@/engine/materials';
import {
    BUILD_ORBITS,
    SHOWCASE_ORBITS,
    SWATCH_SECONDS,
    easeOutCubic,
    frameCount,
    paintAt,
    planFilm,
    planShowcase,
    poseAt,
    showcasePoseAt,
    randomPaints,
    swatchCount,
    type Caption,
    type FilmPreset,
} from './timeline';

export const FILM_FPS = 30;

export interface FilmOptions {
    width: number;
    height: number;
    seconds: number;
    theme: ThemeName;
    /** What the film shows; the assembly when not given. */
    preset?: FilmPreset['id'];
    /** The swatches film's colours, `#rrggbb`; random when not given. */
    paints?: readonly string[];
    /** The design's name, on the opening and closing cards. */
    title: string;
    /** Under the title: the overall size. */
    subtitle: string;
    /** Called with the share done, 0 to 1. */
    onProgress?: (done: number) => void;
    /** Fetches an imported model's GLB by hash (spec 1.22), so the film shows it. */
    loadModel?: (hash: string) => Promise<ArrayBuffer | null>;
    signal?: AbortSignal;
}

/** H.264 in the profiles a phone and every social site play, best first. Level 4.0 covers 1080p30. */
const CODECS = ['avc1.640028', 'avc1.4d0028', 'avc1.42e028'];

/** The first H.264 configuration this system can encode at `width` × `height`, or null. */
export async function videoConfig(width: number, height: number): Promise<VideoEncoderConfig | null> {
    if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return null;
    for (const codec of CODECS) {
        const config: VideoEncoderConfig = {
            codec,
            width,
            height,
            bitrate: Math.round(width * height * FILM_FPS * 0.12),
            framerate: FILM_FPS,
            avc: { format: 'avc' },
        };
        try {
            const support = await VideoEncoder.isConfigSupported(config);
            if (support.supported === true) return config;
        } catch {
            // An unknown codec string throws on some engines: try the next.
        }
    }
    return null;
}

/**
 * One picture per assembly step, for the PDF plan: the piece as it stands once the step is done,
 * with the parts the step adds lit in the accent colour. JPEG, base64, in step order.
 */
export async function renderStepPictures(
    spec: Spec,
    options: { width: number; height: number; theme: ThemeName },
): Promise<string[]> {
    const steps = assemblyOrder(spec);
    if (steps.length === 0) return [];
    const stage = new FilmStage(spec, options.width, options.height, options.theme);
    try {
        await stage.ready;
        const pictures: string[] = [];
        const placed = new Set<string>();
        for (const step of steps) {
            for (const id of step.partIds) placed.add(id);
            const arrival = new Map(spec.parts.map((p) => [p.id, placed.has(p.id) ? 1 : 0]));
            stage.draw(
                { arrival, explode: 0, props: 0, orbit: 0, framing: 0 },
                { added: new Set(step.partIds) },
            );
            const url = stage.canvas.toDataURL('image/jpeg', 0.85);
            pictures.push(url.slice(url.indexOf(',') + 1));
            // Let the page breathe between pictures.
            await new Promise((resolve) => setTimeout(resolve, 0));
        }
        return pictures;
    } finally {
        stage.dispose();
    }
}

/** The finished MP4, as bytes. Throws `AbortError` when `signal` aborts. */
export async function renderAssemblyFilm(spec: Spec, options: FilmOptions): Promise<Uint8Array> {
    const { width, height } = options;
    const config = await videoConfig(width, height);
    if (config === null) {
        throw new Error('This computer cannot encode H.264 video here.');
    }
    const models = await loadModels(spec, options.loadModel);
    const showcase = options.preset === 'showcase';
    const stage = new FilmStage(
        spec,
        width,
        height,
        options.theme,
        models,
        showcase ? { orbits: SHOWCASE_ORBITS, fitOpen: true, captions: false } : {},
    );
    await stage.ready;
    const card = new CaptionCard(width, height, options.theme, options.title, options.subtitle);

    let frames: number;
    let drawFrame: (t: number) => HTMLCanvasElement;
    if (options.preset === 'swatches') {
        // The finished piece, still, in one paint after another; no captions.
        const paints = options.paints ?? randomPaints(swatchCount(options.seconds));
        const whole = { arrival: new Map<string, number>(), explode: 0, props: 1, orbit: 0, framing: 0 };
        frames = Math.max(1, Math.round(paints.length * SWATCH_SECONDS * FILM_FPS));
        drawFrame = (t) => {
            const { from, to, mix } = paintAt(paints, t);
            stage.paint(new THREE.Color(from).lerp(new THREE.Color(to), mix));
            stage.draw(whole, {});
            return stage.canvas;
        };
    } else if (showcase) {
        // The finished piece turning, then opening up; only the title and closing cards.
        const plan = planShowcase(options.seconds, (spec.movables ?? []).length > 0);
        frames = Math.max(1, Math.round(plan.seconds * FILM_FPS));
        drawFrame = (t) => {
            const pose = showcasePoseAt(plan, t);
            stage.draw(pose);
            card.compose(stage.canvas, pose.caption, t, plan);
            return card.canvas;
        };
    } else {
        const plan = planFilm(assemblyOrder(spec), options.seconds, (spec.props ?? []).length > 0);
        frames = frameCount(plan, FILM_FPS);
        drawFrame = (t) => {
            const pose = poseAt(plan, t);
            stage.draw(pose);
            card.compose(stage.canvas, pose.caption, t, plan);
            return card.canvas;
        };
    }

    const target = new ArrayBufferTarget();
    const muxer = new Muxer({
        target,
        video: { codec: 'avc', width, height, frameRate: FILM_FPS },
        fastStart: 'in-memory',
    });
    let failure: unknown = null;
    const encoder = new VideoEncoder({
        output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
        error: (e) => {
            failure = e;
        },
    });
    encoder.configure(config);

    try {
        for (let i = 0; i < frames; i++) {
            if (options.signal?.aborted === true) throw new DOMException('Cancelled', 'AbortError');
            if (failure !== null) throw failure;
            const frame = new VideoFrame(drawFrame(i / FILM_FPS), {
                timestamp: Math.round((i * 1_000_000) / FILM_FPS),
                duration: Math.round(1_000_000 / FILM_FPS),
            });
            encoder.encode(frame, { keyFrame: i % (FILM_FPS * 2) === 0 });
            frame.close();
            // Let the encoder catch up rather than queue the whole film in memory.
            while (encoder.encodeQueueSize > 8) {
                await new Promise((resolve) => setTimeout(resolve, 4));
            }
            if (i % 5 === 0) {
                options.onProgress?.(i / frames);
                // Give the page a moment to paint the progress.
                await new Promise((resolve) => setTimeout(resolve, 0));
            }
        }
        await encoder.flush();
        if (failure !== null) throw failure;
        muxer.finalize();
        options.onProgress?.(1);
        return new Uint8Array(target.buffer);
    } finally {
        if (encoder.state !== 'closed') encoder.close();
        stage.dispose();
    }
}

/** Every imported model the spec shows, loaded once by hash; one that fails stays a plain box. */
async function loadModels(
    spec: Spec,
    load: ((hash: string) => Promise<ArrayBuffer | null>) | undefined,
): Promise<Map<string, THREE.Object3D>> {
    const models = new Map<string, THREE.Object3D>();
    if (load === undefined) return models;
    for (const { hash } of spec.models ?? []) {
        if (models.has(hash)) continue;
        try {
            const bytes = await load(hash);
            if (bytes !== null) models.set(hash, await loadKeptModel(bytes));
        } catch {
            // drawn as a box of its size
        }
    }
    return models;
}

interface Band {
    /** Half-width the piece may take, and the top and bottom it must stay between (NDC). */
    x: number;
    top: number;
    bottom: number;
}

/** The clear part of the frame: below the title card, or above the step caption. */
function safeBand(width: number, height: number, clear: 'title' | 'caption' | 'none'): Band {
    const tall = height > width;
    const unit = Math.min(width, height) / 1080;
    const edge = 0.06;
    if (clear === 'none') return { x: 0.9, top: 1 - 2 * edge, bottom: -1 + 2 * edge };
    if (clear === 'title') {
        const title = (tall ? 0.14 : 0.12) + (110 * unit) / height;
        return { x: 0.88, top: 1 - 2 * title, bottom: -1 + 2 * edge };
    }
    // The caption box is about 270 px on a 1080 short side, plus its gap to the bottom edge.
    const caption = (270 * unit) / height + (tall ? 0.09 : 0.05);
    return { x: 0.88, top: 1 - 2 * edge, bottom: -1 + 2 * caption };
}

/** The 3D half: the design, lit, with a camera that circles it. */
class FilmStage {
    readonly canvas: HTMLCanvasElement;
    private readonly renderer: THREE.WebGLRenderer;
    private readonly scene = new THREE.Scene();
    private readonly camera: THREE.PerspectiveCamera;
    private readonly parts: THREE.Group;
    /** Each part's place and turn, and where it flies in from. */
    private readonly paths = new Map<
        string,
        { home: THREE.Vector3; turn: THREE.Quaternion; from: THREE.Vector3; exploded: THREE.Vector3 }
    >();
    private readonly spec: Spec;
    /** The orbit angles the camera passes through, which the piece is fitted to. */
    private readonly orbits: readonly number[];
    private readonly centre: THREE.Vector3;
    private readonly box: THREE.Box3;
    /**
     * The camera's distance, and how far the picture moves up to centre the piece in the clear
     * band (NDC): clear of the title card, then clear of the step captions (or of nothing, for a
     * film without them), then the whole frame.
     */
    private readonly fits: { distance: number; shift: number }[];
    private readonly grain: THREE.Texture | null;
    /** Resolves once the grain photo is on the wood: draw nothing to keep before then. */
    readonly ready: Promise<void>;
    /** The props (spec 1.22), such as totes: where each stands, and where it slides in from. */
    private readonly props: THREE.Group;
    private readonly propPaths: { holder: THREE.Object3D; home: THREE.Vector3; from: THREE.Vector3 }[] = [];
    /** The parts' own materials that take paint: wood, stained or painted, not glass or metal. */
    private readonly paintable: THREE.MeshStandardMaterial[] = [];
    private painted = false;

    constructor(
        spec: Spec,
        width: number,
        height: number,
        theme: ThemeName,
        models?: ReadonlyMap<string, THREE.Object3D>,
        options: {
            /** The camera's path; the build film's when not given. */
            orbits?: readonly number[];
            /** Keep the doors and drawers in frame when open, too. */
            fitOpen?: boolean;
            /** Leave room at the bottom for step captions while the film runs; true by default. */
            captions?: boolean;
        } = {},
    ) {
        this.spec = spec;
        this.orbits = options.orbits ?? BUILD_ORBITS;
        const palette = scenePalette(theme);
        this.canvas = document.createElement('canvas');
        this.canvas.width = width;
        this.canvas.height = height;
        this.renderer = new THREE.WebGLRenderer({
            canvas: this.canvas,
            antialias: true,
            preserveDrawingBuffer: true,
        });
        this.renderer.setPixelRatio(1);
        this.renderer.setSize(width, height, false);
        const rich = !isSoftwareRenderer(this.renderer);
        this.renderer.shadowMap.enabled = rich;
        this.renderer.shadowMap.type = THREE.PCFShadowMap;
        applyFilmicLook(this.renderer, palette.lighting.exposure);
        this.scene.background = new THREE.Color(palette.background);

        const light = palette.lighting;
        if (rich) {
            this.scene.environment = workshopEnvironmentMap(this.renderer);
            this.scene.environmentIntensity = light.environmentIntensity;
        }
        this.scene.add(
            new THREE.HemisphereLight(
                light.hemiSky,
                light.hemiGround,
                rich ? light.hemiIntensity : light.hemiIntensity + light.environmentIntensity,
            ),
        );
        const fill = new THREE.DirectionalLight(light.fillColor, light.fillIntensity);
        fill.position.set(-50, 30, -40);
        this.scene.add(fill);

        this.grain = createGrainTexture();
        this.ready = grainReady(this.grain);
        this.parts = buildSpecGroup(spec, woodMaterialProvider(this.grain));
        this.scene.add(this.parts);
        const lookOfPart = new Map(
            spec.parts.map((p) => {
                const material = spec.materials.find((m) => m.id === p.materialId);
                return [p.id, material === undefined ? 'wood' : lookOf(finishedMaterial(material, p))];
            }),
        );
        for (const child of this.parts.children) {
            const material = (child as THREE.Mesh).material;
            const look = lookOfPart.get(child.name);
            if (material instanceof THREE.MeshStandardMaterial && look !== 'glass' && look !== 'metal') {
                this.paintable.push(material);
            }
        }
        this.props = buildPropsGroup(spec, models);
        this.scene.add(this.props);

        const box = new THREE.Box3().setFromObject(this.parts);
        this.centre = box.getCenter(new THREE.Vector3());
        if (options.fitOpen === true) {
            // The doors swing out past the closed piece: frame the piece open as well as shut.
            const poses = openedPoses(spec, 1);
            const saved = this.parts.children.map((c) => [c.position.clone(), c.quaternion.clone()] as const);
            for (const child of this.parts.children) {
                const pose = poses.get(child.name);
                if (pose === undefined) continue;
                child.position.set(...pose.pos);
                child.quaternion.set(...pose.quat);
            }
            openHingedDoors(this.parts, 1, false);
            box.union(new THREE.Box3().setFromObject(this.parts));
            this.parts.children.forEach((c, i) => {
                c.position.copy(saved[i][0]);
                c.quaternion.copy(saved[i][1]);
            });
            openHingedDoors(this.parts, 0, false);
        }
        const radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 6);

        const key = new THREE.DirectionalLight(light.keyColor, light.keyIntensity);
        const towardKey = new THREE.Vector3(60, 90, 40).normalize();
        key.position.copy(this.centre).addScaledVector(towardKey, radius * 3);
        key.target.position.copy(this.centre);
        key.castShadow = rich;
        key.shadow.mapSize.set(2048, 2048);
        key.shadow.radius = 4;
        key.shadow.bias = -0.0004;
        key.shadow.normalBias = 0.04;
        const shadowCam = key.shadow.camera;
        shadowCam.left = shadowCam.bottom = -radius * 2.2;
        shadowCam.right = shadowCam.top = radius * 2.2;
        shadowCam.near = radius * 0.5;
        shadowCam.far = radius * 6;
        this.scene.add(key, key.target);

        if (rich) {
            const floor = new THREE.Mesh(
                new THREE.PlaneGeometry(2000, 2000),
                new THREE.ShadowMaterial({ opacity: light.shadowOpacity }),
            );
            floor.rotation.x = -Math.PI / 2;
            floor.position.y = 0.01;
            floor.receiveShadow = true;
            this.scene.add(floor);
        }
        const grid = new THREE.GridHelper(480, 80, palette.gridMajor, palette.gridMinor);
        (grid.material as THREE.Material).transparent = true;
        (grid.material as THREE.Material).opacity = 0.35;
        this.scene.add(grid);

        // Parts fly in along the same line the exploded view pushes them out on, and from above.
        const exploded = explodedPositions(
            spec.parts.map((p) => ({ id: p.id, pos: p.transform.pos as [number, number, number] })),
            1,
        );
        const lift = radius * 0.9;
        for (const child of this.parts.children) {
            const home = child.position.clone();
            const out = exploded.get(child.name);
            const away = out === undefined ? new THREE.Vector3() : new THREE.Vector3(...out).sub(home);
            if (away.lengthSq() < 1e-6) away.set(0, 1, 0);
            const from = home
                .clone()
                .addScaledVector(away.normalize(), radius * 0.6)
                .add(new THREE.Vector3(0, lift, 0));
            this.paths.set(child.name, {
                home,
                turn: child.quaternion.clone(),
                from,
                exploded: out === undefined ? home.clone() : new THREE.Vector3(...out),
            });
        }

        // A prop slides in along its length, the way a tote goes onto its runners: toward the
        // front when it lies front to back, else in from the nearer end. Lowest first, left to right.
        const holders = [...this.props.children].sort(
            (a, b) => a.position.y - b.position.y || a.position.x - b.position.x,
        );
        for (const holder of holders) {
            const home = holder.position.clone();
            const length = new THREE.Box3().setFromObject(holder).getSize(new THREE.Vector3());
            const along = new THREE.Vector3(1, 0, 0).applyQuaternion(holder.quaternion);
            const frontToBack = Math.abs(along.z) > Math.abs(along.x);
            const out = frontToBack
                ? new THREE.Vector3(0, 0, 1)
                : new THREE.Vector3(home.x >= this.centre.x ? 1 : -1, 0, 0);
            const reach = (frontToBack ? length.z : length.x) * 0.9;
            this.propPaths.push({ holder, home, from: home.clone().addScaledVector(out, reach) });
        }

        // Back far enough that the piece stays between the title and the caption all the way round,
        // then shift the picture so it sits in the middle of that band.
        this.camera = new THREE.PerspectiveCamera(35, width / height, 0.5, 8000);
        this.box = box;
        const lower = options.captions === false ? 'none' : 'caption';
        this.fits = (['title', lower, 'none'] as const).map((clear) => {
            const band = safeBand(width, height, clear);
            const distance = this.fitDistance(radius, band);
            return { distance, shift: this.bandShift(distance, band) };
        });
    }

    /** Three-quarter view from above the front-right, turned `orbit` degrees to the left. */
    private aim(orbit: number, distance: number): void {
        const angle = THREE.MathUtils.degToRad(35 - orbit);
        const up = THREE.MathUtils.degToRad(24);
        this.camera.position.set(
            this.centre.x + distance * Math.cos(up) * Math.sin(angle),
            this.centre.y + distance * Math.sin(up),
            this.centre.z + distance * Math.cos(up) * Math.cos(angle),
        );
        this.camera.lookAt(this.centre);
        this.camera.updateMatrixWorld();
    }

    /** The piece's on-screen extent (NDC) over the camera's whole path at `distance`. */
    private extent(distance: number): { x: number; yMin: number; yMax: number } {
        const out = { x: 0, yMin: Infinity, yMax: -Infinity };
        const corner = new THREE.Vector3();
        for (const orbit of this.orbits) {
            this.aim(orbit, distance);
            for (let k = 0; k < 8; k++) {
                corner
                    .set(
                        k & 1 ? this.box.max.x : this.box.min.x,
                        k & 2 ? this.box.max.y : this.box.min.y,
                        k & 4 ? this.box.max.z : this.box.min.z,
                    )
                    .project(this.camera);
                out.x = Math.max(out.x, Math.abs(corner.x));
                out.yMin = Math.min(out.yMin, corner.y);
                out.yMax = Math.max(out.yMax, corner.y);
            }
        }
        return out;
    }

    private fitDistance(radius: number, band: Band): number {
        const fits = (d: number) => {
            const e = this.extent(d);
            return e.x <= band.x && e.yMax - e.yMin <= band.top - band.bottom;
        };
        let near = radius;
        let far = radius * 40;
        for (let i = 0; i < 30; i++) {
            const mid = (near + far) / 2;
            if (fits(mid)) far = mid;
            else near = mid;
        }
        return far;
    }

    private bandShift(distance: number, band: Band): number {
        const e = this.extent(distance);
        return (band.top + band.bottom) / 2 - (e.yMin + e.yMax) / 2;
    }

    /**
     * Draws a frame. `still` frames it for no captions, so the whole frame is the piece's: a
     * picture, or a swatches frame. Its `added` parts are lit in the accent colour: the parts a
     * build step adds.
     */
    draw(
        pose: {
            arrival: Map<string, number>;
            explode: number;
            props: number;
            orbit: number;
            framing: number;
            open?: number;
        },
        still?: { added?: ReadonlySet<string> },
    ): void {
        if (still?.added !== undefined) this.tint(still.added);
        for (const child of this.parts.children) {
            const path = this.paths.get(child.name);
            if (path === undefined) continue;
            const arrived = pose.arrival.get(child.name) ?? 1;
            child.visible = arrived > 0;
            child.quaternion.copy(path.turn);
            if (pose.explode > 0) {
                child.position.lerpVectors(path.home, path.exploded, pose.explode);
            } else {
                child.position.lerpVectors(path.from, path.home, arrived);
            }
        }
        const open = pose.explode > 0 ? 0 : (pose.open ?? 0);
        if (open > 0) {
            const poses = openedPoses(this.spec, open);
            for (const child of this.parts.children) {
                const place = poses.get(child.name);
                if (place === undefined) continue;
                child.position.set(...place.pos);
                child.quaternion.set(...place.quat);
            }
        }
        openHingedDoors(this.parts, open, pose.explode > 0);
        this.parts.updateMatrixWorld(true);
        updateHingeLinks(this.parts, pose.explode > 0);
        // Each prop in turn: they overlap, so the last lands as the fill ends.
        const count = this.propPaths.length;
        const each = count > 1 ? 0.45 : 1;
        const gap = count > 1 ? (1 - each) / (count - 1) : 0;
        this.propPaths.forEach((path, i) => {
            const arrived = pose.props >= 1 ? 1 : easeOutCubic((pose.props - i * gap) / each);
            path.holder.visible = arrived > 0;
            path.holder.position.lerpVectors(path.from, path.home, arrived);
        });
        const [title, caption, plain] = this.fits;
        const distance =
            still !== undefined
                ? plain.distance
                : THREE.MathUtils.lerp(title.distance, caption.distance, pose.framing);
        const shift =
            still !== undefined
                ? plain.shift
                : THREE.MathUtils.lerp(title.shift, caption.shift, pose.framing);
        this.aim(pose.orbit, distance);
        // The view window moves up by half the frame per unit of shift, so the picture moves down.
        const { width, height } = this.canvas;
        this.camera.setViewOffset(width, height, 0, (shift * height) / 2, width, height);
        this.renderer.render(this.scene, this.camera);
    }

    /** Paints every part that takes paint in `colour`: flat, no grain, a satin sheen. */
    paint(colour: THREE.Color): void {
        for (const material of this.paintable) {
            if (!this.painted) {
                disposeOwnMap(material);
                material.map = null;
                material.roughness = 0.5;
                material.metalness = 0;
                material.needsUpdate = true;
            }
            material.color.copy(colour);
        }
        this.painted = true;
    }

    /** Lights the given parts' own wood (not their hardware) in the accent colour; clears the rest. */
    private tint(added: ReadonlySet<string>): void {
        for (const child of this.parts.children) {
            const material = (child as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
            if (material?.emissive === undefined) continue;
            material.emissive.setHex(added.has(child.name) ? 0xea580c : 0x000000);
            material.emissiveIntensity = added.has(child.name) ? 0.75 : 0;
        }
    }

    dispose(): void {
        for (const group of [this.parts, this.props])
            group.traverse((object) => {
                const mesh = object as THREE.Mesh;
                mesh.geometry?.dispose();
                const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
                for (const m of Array.isArray(material) ? material : material ? [material] : []) {
                    disposeOwnMap(m);
                    m.dispose();
                }
            });
        this.grain?.dispose();
        this.scene.environment?.dispose();
        this.renderer.dispose();
        this.renderer.forceContextLoss();
    }
}

/** The 2D half: the 3D frame with its title, step caption or closing card on top. */
class CaptionCard {
    readonly canvas: HTMLCanvasElement;
    private readonly ctx: CanvasRenderingContext2D;
    /** Type scale: 1 on a 1080-pixel short side. */
    private readonly unit: number;
    private readonly ink: string;
    private readonly panel: string;
    private readonly accent = '#d97706';

    constructor(
        private readonly width: number,
        private readonly height: number,
        theme: ThemeName,
        private readonly title: string,
        private readonly subtitle: string,
    ) {
        this.canvas = document.createElement('canvas');
        this.canvas.width = width;
        this.canvas.height = height;
        this.ctx = this.canvas.getContext('2d')!;
        this.unit = Math.min(width, height) / 1080;
        this.ink = theme === 'dark' ? '#f5f0e8' : '#1c1917';
        this.panel = theme === 'dark' ? 'rgba(12, 10, 9, 0.78)' : 'rgba(255, 252, 247, 0.9)';
    }

    /** `plan` gives when the title goes and the closing card comes in. */
    compose(
        scene: HTMLCanvasElement,
        caption: Caption,
        t: number,
        plan: { intro: number; finale: number },
    ): void {
        const { ctx, unit } = this;
        ctx.drawImage(scene, 0, 0);
        if (caption.kind === 'none') return;
        const font = '-apple-system, "Segoe UI", system-ui, Roboto, Helvetica, Arial, sans-serif';
        ctx.textBaseline = 'alphabetic';
        if (caption.kind === 'title' || caption.kind === 'end') {
            // The title is there from the first frame (a site's preview picture) and fades as the
            // build starts; the closing card fades in and stays.
            const alpha = caption.kind === 'title' ? (plan.intro - t) / 0.4 : (t - plan.finale) / 0.4;
            ctx.globalAlpha = Math.min(1, Math.max(0, alpha));
            ctx.textAlign = 'center';
            const top = this.height * (this.height > this.width ? 0.14 : 0.12);
            ctx.fillStyle = this.ink;
            ctx.font = `700 ${Math.round(68 * unit)}px ${font}`;
            const titleLines = this.wrap(this.title, this.width / 2, top, this.width * 0.86, 78 * unit, 2);
            ctx.font = `500 ${Math.round(36 * unit)}px ${font}`;
            ctx.fillStyle = this.accent;
            const second = caption.kind === 'title' ? this.subtitle : 'Made with Woodshop';
            ctx.fillText(second, this.width / 2, top + (titleLines - 1) * 78 * unit + 64 * unit);
            ctx.globalAlpha = 1;
            return;
        }

        const { step } = caption;
        const pad = 36 * unit;
        const boxWidth = Math.min(this.width - 2 * pad, 980 * unit);
        const x = (this.width - boxWidth) / 2;
        ctx.textAlign = 'left';
        ctx.font = `700 ${Math.round(46 * unit)}px ${font}`;
        const headingLines = this.lines(step.heading, boxWidth - 2 * pad, 2);
        ctx.font = `400 ${Math.round(32 * unit)}px ${font}`;
        const detailLines = step.detail === null ? [] : this.lines(step.detail, boxWidth - 2 * pad, 2);
        const boxHeight =
            pad * 2 + 30 * unit + headingLines.length * 56 * unit + detailLines.length * 42 * unit + 8 * unit;
        const y = this.height - boxHeight - this.height * (this.height > this.width ? 0.09 : 0.05);

        ctx.globalAlpha = Math.min(1, (t - plan.intro) / 0.3);
        ctx.fillStyle = this.panel;
        ctx.beginPath();
        ctx.roundRect(x, y, boxWidth, boxHeight, 28 * unit);
        ctx.fill();

        let line = y + pad + 26 * unit;
        ctx.fillStyle = this.accent;
        ctx.font = `700 ${Math.round(26 * unit)}px ${font}`;
        ctx.fillText(step.counter.toUpperCase(), x + pad, line);
        line += 14 * unit;
        ctx.fillStyle = this.ink;
        ctx.font = `700 ${Math.round(46 * unit)}px ${font}`;
        for (const text of headingLines) {
            line += 56 * unit;
            ctx.fillText(text, x + pad, line);
        }
        ctx.font = `400 ${Math.round(32 * unit)}px ${font}`;
        ctx.globalAlpha *= 0.8;
        for (const text of detailLines) {
            line += 42 * unit;
            ctx.fillText(text, x + pad, line);
        }
        ctx.globalAlpha = 1;
    }

    /** Breaks `text` into at most `max` lines that fit `width` in the current font. */
    private lines(text: string, width: number, max: number): string[] {
        const words = text.split(/\s+/);
        const out: string[] = [];
        let current = '';
        for (const word of words) {
            const next = current === '' ? word : `${current} ${word}`;
            if (this.ctx.measureText(next).width > width && current !== '') {
                out.push(current);
                current = word;
            } else {
                current = next;
            }
        }
        if (current !== '') out.push(current);
        if (out.length > max) {
            const kept = out.slice(0, max);
            kept[max - 1] = `${kept[max - 1]}…`;
            return kept;
        }
        return out;
    }

    /** Draws `text` wrapped, centred on `x`; returns how many lines it took. */
    private wrap(text: string, x: number, y: number, width: number, leading: number, max: number): number {
        const lines = this.lines(text, width, max);
        lines.forEach((l, i) => this.ctx.fillText(l, x, y + i * leading));
        return lines.length;
    }
}
