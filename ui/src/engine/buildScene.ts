/**
 * Pure spec → Three.js scene-graph mapping. No WebGL, no canvas, no Vue — safe to run
 * under Vitest/jsdom. The renderer is a pure function of the spec (CLAUDE.md hard rule 1).
 *
 * Local part frame (build-plan §3.1, LOCKED): length = +X, width = +Y, thickness = +Z,
 * origin at the part centre. transform.pos places that centre in world inches (y-up);
 * transform.rot is intrinsic XYZ Euler degrees applied about the centre before translation.
 */
import * as THREE from 'three';
import type { Spec, Part, Material, Vec3 } from '../spec/types';
import { createFlatWoodMaterial, finishedMaterial, shadeGrain, type MaterialProvider } from './materials';
import { buildPartGeometry } from './geometry/partGeometry';
import { withDisplayEase } from './ease';
import {
    pocketScrewGeometry,
    woodScrewGeometry,
    pocketMouthGeometry,
    countersinkGeometry,
    createScrewMaterial,
    createBoreMaterial,
    POCKET_BORE_RADIUS,
} from './geometry/screwGeometry';
import { fastenerSegments, partMatrix, type FastenerOp } from './fastenerPlacement';
import { hardwarePlacements } from './movablePlacement';
import {
    buildHardwareGeometry,
    hardwareHalves,
    linkGeometry,
    type HingeLink,
} from './geometry/hardwareModels';
import { aabbFromPart } from './snapping';
import { SHAPE_COLOURS, buildPropGeometry, buildShapeGeometry } from './geometry/propModels';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { findItem, mountFrame } from '@/hardware/catalog';
import { dressed, hingeGeometry, knobGeometry, hardwareMaterials } from './geometry/movableHardware';
import { slideMembers } from './geometry/slideModels';
import { POCKET_ANGLE, pocketFits } from '../spec/fasteners';
import { createDoorHinge, isBlumModel } from './blumHinge';
import { hingedDoorLimit } from './open';
import type { BlumClipHinge } from '../../../resources/js/hardware/blum-clip-hinge/blum-clip-hinge.js';

const DEG2RAD = Math.PI / 180;

/** Builds a single part mesh in world space. Thickness comes from the material (§3.1); dado /
 *  groove / rabbet ops are cut procedurally into the geometry (no CSG). */
export function buildPartMesh(
    part: Part,
    material: Material,
    materialProvider: MaterialProvider,
): THREE.Mesh {
    const round = material.type === 'round';
    const geometry = buildPartGeometry(
        withDisplayEase(part, material.thickness, round),
        material.thickness,
        round,
    );
    shadeGrain(geometry, part.grainAxis);
    const mesh = new THREE.Mesh(geometry, materialProvider(finishedMaterial(material, part), part));
    // Parts cast onto the floor and onto each other: the shadow inside a cabinet is most of what
    // makes it read as a box rather than a pile of panels.
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    const [px, py, pz] = part.transform.pos;
    mesh.position.set(px, py, pz);

    const [rx, ry, rz] = part.transform.rot ?? [0, 0, 0];
    mesh.rotation.set(rx * DEG2RAD, ry * DEG2RAD, rz * DEG2RAD, 'XYZ');

    mesh.name = part.id;
    mesh.userData = { partId: part.id, materialId: part.materialId, grainAxis: part.grainAxis };
    addFasteners(mesh, part, material.thickness);
    addEdgeBanding(mesh, part, material.thickness);
    return mesh;
}

/** Screw geometry is modelled head-at-origin running down local −Y (screwGeometry.ts). */
const SCREW_AXIS = new THREE.Vector3(0, -1, 0);

/** How far a head or a hole's mouth stands off the surface so it never z-fights the wood. */
const SURFACE_LIFT = 0.006;

/**
 * The mouth of the pocket hole this screw came out of — the long dark oval on the face, which on a
 * real piece is the only outward sign of a pocket screw (the head is down the hole). Marker-only
 * ops cut no geometry, so it is drawn as a disc lying on the surface, stretched the way a 15° bore
 * really opens up: as long as it is wide, divided by the sine of that angle.
 *
 * Returns null when the head has no wood behind it to bore through (a screw longer than the board).
 */
function pocketMouth(
    segment: { head: THREE.Vector3; direction: THREE.Vector3 },
    op: Extract<FastenerOp, { type: 'pocketHoles' }>,
    thickness: number,
    material: THREE.Material,
): THREE.Mesh | null {
    // Walk back down the screw's axis to the face it was drilled from (spec 1.9: `front` or the
    // default `back`); the screw climbs away from that face, so its z travel points at it.
    const fromFront = op.face === 'front';
    const facePlane = fromFront ? thickness / 2 : -thickness / 2;
    const toFace = (segment.head.z - facePlane) / segment.direction.z;
    if (!Number.isFinite(toFace) || toFace <= 0) {
        return null;
    }
    const centre = segment.head.clone().addScaledVector(segment.direction, -toFace);

    const mouth = new THREE.Mesh(pocketMouthGeometry(POCKET_BORE_RADIUS), material);
    mouth.userData = { fastener: 'pocketMouth' };
    mouth.position.set(centre.x, centre.y, facePlane + (fromFront ? SURFACE_LIFT : -SURFACE_LIFT));
    // Stretched along the direction the bore runs across the face.
    const stretch = 1 / Math.sin(POCKET_ANGLE);
    if (op.edge === 'l0' || op.edge === 'l1') {
        mouth.scale.y = stretch;
    } else {
        mouth.scale.x = stretch;
    }
    return mouth;
}

/**
 * Fasteners are annotations, not geometry (build-plan §3.1: pocketHoles and screws are marker-only
 * ops that cut nothing) — but they are drawn where the metal actually goes, because "is this
 * pocket-screwed or screwed through the face?" is a question you answer by looking. Where that is
 * comes from `fastenerSegments`, the same answer the planners check their work against.
 *
 * What you see from outside is what you would see in the shop: a wood screw shows its head, sitting
 * proud of the surface by a hair so it reads at a glance; a pocket screw shows the oval mouth of
 * its hole, because the head is buried at the bottom of it.
 */
function addFasteners(mesh: THREE.Mesh, part: Part, thickness: number): void {
    const fasteners = (part.ops ?? []).filter(
        (op): op is FastenerOp => op.type === 'pocketHoles' || op.type === 'screws',
    );
    if (fasteners.length === 0) {
        return;
    }
    const material = createScrewMaterial();
    let boreMaterial: THREE.Material | null = null;

    for (const op of fasteners) {
        const segments = fastenerSegments(part, thickness, op);
        const mouthFits = op.type !== 'pocketHoles' || pocketFits(part, thickness, op.edge);
        const geometry =
            op.type === 'pocketHoles'
                ? pocketScrewGeometry(segments[0]?.length ?? 0)
                : woodScrewGeometry(segments[0]?.length ?? 0, op.gauge);

        for (const segment of segments) {
            const screw = new THREE.Mesh(geometry, material);
            // Heads sit a hair proud of the face rather than exactly in it: coplanar surfaces
            // z-fight, and a head that flickers in and out is worse than no head at all.
            screw.position.copy(segment.head).addScaledVector(segment.direction, -SURFACE_LIFT);
            screw.quaternion.setFromUnitVectors(SCREW_AXIS, segment.direction);
            screw.userData = { fastener: op.type === 'screws' ? 'screw' : 'pocketScrew' };
            mesh.add(screw);

            boreMaterial = boreMaterial ?? createBoreMaterial();
            if (op.type === 'pocketHoles') {
                // A board too narrow for the pocket (a pocket across a leg) would put the mouth
                // in mid-air beside it. The linter says why (op.pocket-off-board); draw no hole.
                if (!mouthFits) {
                    continue;
                }
                const mouth = pocketMouth(segment, op, thickness, boreMaterial);
                if (mouth !== null) {
                    mesh.add(mouth);
                }
                continue;
            }
            // The countersink the head sits in: it is what makes a screwed face read as screwed
            // at model zoom, where 1/3" of steel is a couple of pixels.
            const sink = new THREE.Mesh(countersinkGeometry(op.gauge), boreMaterial);
            sink.position.copy(segment.head).addScaledVector(segment.direction, -SURFACE_LIFT / 2);
            sink.quaternion.setFromUnitVectors(
                new THREE.Vector3(0, 0, 1),
                segment.direction.clone().negate(),
            );
            sink.userData = { fastener: 'countersink' };
            mesh.add(sink);
        }
    }
}

/** How far a band stands proud of the edge it covers: thicker than real 0.5 mm veneer, so it reads. */
export const BAND_THICKNESS = 0.03;

let bandMaterial: THREE.MeshStandardMaterial | null = null;

/**
 * Edge banding (spec 1.16) as a thin pale strip over each banded edge, so the covered edges show
 * without opening the Inspector. Only straight edges: a curve, notch or miter changes the edge's
 * shape, and a flat strip laid over it would float in the air.
 */
function addEdgeBanding(mesh: THREE.Mesh, part: Part, thickness: number): void {
    const edges = part.edgeBand ?? [];
    if (edges.length === 0) return;
    const shaped = new Set(
        (part.ops ?? [])
            .filter((op) => op.type === 'curve' || op.type === 'notch' || op.type === 'miter')
            .map((op) => (op as { edge: string }).edge),
    );
    bandMaterial ??= new THREE.MeshStandardMaterial({ color: 0xf1e2c2, roughness: 0.75 });
    const { l, w } = part.size;
    const lift = BAND_THICKNESS / 2 + SURFACE_LIFT;
    for (const edge of edges) {
        if (shaped.has(edge)) continue;
        const along = edge === 'l0' || edge === 'l1';
        const strip = new THREE.Mesh(
            along
                ? new THREE.BoxGeometry(l, BAND_THICKNESS, thickness)
                : new THREE.BoxGeometry(BAND_THICKNESS, w, thickness),
            bandMaterial,
        );
        const sign = edge.endsWith('0') ? -1 : 1;
        if (along) strip.position.set(0, sign * (w / 2 + lift), 0);
        else strip.position.set(sign * (l / 2 + lift), 0, 0);
        strip.name = 'Edge banding';
        strip.userData = { edgeBand: edge };
        strip.castShadow = false;
        mesh.add(strip);
    }
}

/**
 * Builds a Group containing one mesh per part entry. Throws if a part references a
 * material the spec doesn't declare (a structural error the linter also catches in 1b).
 */
export function buildSpecGroup(
    spec: Spec,
    materialProvider: MaterialProvider = (material) => createFlatWoodMaterial(material),
): THREE.Group {
    const materialsById = new Map<string, Material>(spec.materials.map((m) => [m.id, m]));
    const group = new THREE.Group();
    group.name = 'spec-parts';

    const meshesById = new Map<string, THREE.Mesh>();
    for (const part of spec.parts) {
        const material = materialsById.get(part.materialId);
        if (material === undefined) {
            throw new Error(`Part "${part.id}" references unknown material "${part.materialId}".`);
        }
        const mesh = buildPartMesh(part, material, materialProvider);
        meshesById.set(part.id, mesh);
        group.add(mesh);
    }

    addMovableHardware(spec, meshesById);
    addMountedHardware(spec, meshesById, materialsById);

    return group;
}

/**
 * Props (spec 1.22): the things a piece holds but you don't build, such as the totes on a tote
 * rack, in their own group so nothing that walks the parts (picking, dragging, the exploded view,
 * hiding, build steps) ever meets them. Each is a group named by its id, standing at its `pos`
 * (the middle of its bottom) and turned `rot` degrees about the vertical.
 *
 * An imported model (spec 1.22) is drawn from `models`, its loaded GLB by hash; one not loaded yet
 * is a plain box of its size, so the layout is right while the file comes in.
 */
export function buildPropsGroup(spec: Spec, models?: ReadonlyMap<string, THREE.Object3D>): THREE.Group {
    const group = new THREE.Group();
    group.name = 'spec-props';
    const materials = new Map<string, THREE.MeshStandardMaterial>();
    const plastic = (color: string): THREE.MeshStandardMaterial => {
        let material = materials.get(color);
        if (material === undefined) {
            // Two-sided, so an open bin or pail shows its inside.
            material = new THREE.MeshStandardMaterial({
                color,
                roughness: 0.55,
                metalness: 0,
                side: THREE.DoubleSide,
            });
            materials.set(color, material);
        }
        return material;
    };
    for (const prop of spec.props ?? []) {
        if (prop.model !== undefined) {
            const holder = importedModel(spec, prop, models);
            if (holder !== null) group.add(holder);
            continue;
        }
        let geometry: ReturnType<typeof buildPropGeometry>;
        let colourOf: { color: string; accent: string };
        if (prop.shape !== undefined) {
            const { kind, l, w, d } = prop.shape;
            const sized = kind === 'round' ? d !== undefined : l !== undefined && w !== undefined;
            if (!sized) continue; // the linter says which size is missing
            geometry = buildShapeGeometry(prop.shape);
            colourOf = SHAPE_COLOURS[kind];
        } else {
            const item = findItem(prop.item);
            if (item?.prop !== true) {
                continue; // the linter names a prop that isn't one
            }
            geometry = buildPropGeometry(item.model);
            colourOf = {
                color: String(item.model.color ?? '#3a3a3c'),
                accent: String(item.model.accent ?? '#8e8e93'),
            };
        }
        const holder = new THREE.Group();
        holder.name = prop.id;
        holder.userData = { propId: prop.id, itemId: prop.item };
        const colours: [THREE.BufferGeometry[], string][] = [
            [geometry.body, prop.color ?? colourOf.color],
            [geometry.accent, prop.accent ?? colourOf.accent],
        ];
        for (const [pieces, colour] of colours) {
            if (pieces.length === 0) continue;
            const merged = mergeGeometries(pieces, false);
            for (const piece of pieces) piece.dispose();
            if (merged === null) continue;
            // Drawn with +Z up; stand it on the floor (+Z to world +Y, its length still along X).
            merged.rotateX(-Math.PI / 2);
            const mesh = new THREE.Mesh(merged, plastic(colour));
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            mesh.userData = { propId: prop.id };
            holder.add(mesh);
        }
        holder.position.set(prop.pos[0], prop.pos[1], prop.pos[2]);
        holder.rotation.y = (prop.rot ?? 0) * DEG2RAD;
        group.add(holder);
    }
    return group;
}

/** A prop that shows one of the design's imported models, or null when the model is missing. */
function importedModel(
    spec: Spec,
    prop: NonNullable<Spec['props']>[number],
    models: ReadonlyMap<string, THREE.Object3D> | undefined,
): THREE.Group | null {
    const entry = (spec.models ?? []).find((m) => m.id === prop.model);
    if (entry === undefined) {
        return null; // the linter names it
    }
    const holder = new THREE.Group();
    holder.name = prop.id;
    holder.userData = { propId: prop.id, modelHash: entry.hash };
    const loaded = models?.get(entry.hash);
    if (loaded !== undefined) {
        const copy = loaded.clone(true);
        copy.traverse((object) => {
            object.userData = { propId: prop.id };
            object.castShadow = true;
            object.receiveShadow = true;
        });
        holder.add(copy);
    } else {
        const { l, w, h } = entry.size;
        const box = new THREE.Mesh(
            new THREE.BoxGeometry(l, h, w).translate(0, h / 2, 0),
            new THREE.MeshStandardMaterial({ color: '#8e8e93', transparent: true, opacity: 0.35 }),
        );
        box.userData = { propId: prop.id, placeholder: true };
        holder.add(box);
        holder.userData.placeholder = true;
    }
    holder.position.set(prop.pos[0], prop.pos[1], prop.pos[2]);
    holder.rotation.y = (prop.rot ?? 0) * DEG2RAD;
    return holder;
}

/** Places `piece` at `pos` with its long axis along `x` and its outward direction along `z`. */
function orient(piece: THREE.Object3D, pos: Vec3, x: Vec3, z: Vec3): void {
    const vx = new THREE.Vector3(...x).normalize();
    const vz = new THREE.Vector3(...z).normalize();
    const vy = new THREE.Vector3().crossVectors(vz, vx);
    piece.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(vx, vy, vz));
    piece.position.set(pos[0], pos[1], pos[2]);
}

/**
 * Catalog hardware mounted on parts (spec 1.15): pulls, casters, brackets, latches. Children of
 * the part's mesh, like the fasteners and a movable's hardware, so each piece rides a drag, the
 * exploded view and a door swing with the part it is screwed to.
 */
function addMountedHardware(
    spec: Spec,
    meshesById: Map<string, THREE.Mesh>,
    materialsById: Map<string, Material>,
): void {
    const mounts = spec.hardware ?? [];
    if (mounts.length === 0) {
        return;
    }
    const materialFor = hardwareMaterials();
    const partsById = new Map(spec.parts.map((p) => [p.id, p]));

    for (const mount of mounts) {
        const part = partsById.get(mount.partId);
        const mesh = meshesById.get(mount.partId);
        if (part === undefined || mesh === undefined) {
            continue; // the linter reports the dangling reference
        }
        const thickness = materialsById.get(part.materialId)?.thickness ?? 0.75;
        const frame = mountFrame(part, thickness, mount);
        const geometry = buildHardwareGeometry(findItem(mount.item)?.model);
        const piece = new THREE.Mesh(geometry, dressed(geometry, materialFor(mount.finish)));
        orient(piece, frame.point, frame.along, frame.normal);
        // Quarter turns about the outward normal, which is the piece's own +Z.
        piece.rotateZ(((mount.rot ?? 0) * Math.PI) / 180);
        piece.userData = { hardware: 'mount', hardwareId: mount.id, itemId: mount.item };
        mesh.add(piece);
    }
}

/**
 * Hangs each movable's hardware off the part it mounts on (§3.3). Children in the part's local
 * frame, like the fasteners above: the metal then rides every view transform — a drag, the
 * exploded view, and the door swing itself — without anyone having to move it.
 *
 * Hinges and slides come in two halves, as the real ones do. The half on the door, leaf or drawer
 * rides it; the half screwed to the cabinet is hung on the cabinet part it meets, so it stays put
 * when the door opens and the hinge folds or the slide extends between them.
 */
function addMovableHardware(spec: Spec, meshesById: Map<string, THREE.Mesh>): void {
    const movables = spec.movables ?? [];
    if (movables.length === 0) {
        return;
    }
    const materialFor = hardwareMaterials();
    const hinge = hingeGeometry();
    const partsById = new Map(spec.parts.map((p) => [p.id, p]));

    for (const movable of movables) {
        const cabinet = cabinetPartFinder(spec, new Set(movable.partIds));
        const doorHinges: { hinge: BlumClipHinge; target: Part | null }[] = [];
        for (const placement of hardwarePlacements(spec, movable)) {
            // The finish is on the pull and the hinges; slides stay steel.
            const material = materialFor(placement.kind === 'slideRail' ? undefined : movable.finish);
            const mesh = meshesById.get(placement.partId);
            const part = partsById.get(placement.partId);
            if (mesh === undefined || part === undefined) {
                continue;
            }
            const item = findItem(placement.itemId);
            const userData = { hardware: placement.kind, movableId: movable.id, itemId: placement.itemId };
            let piece: THREE.Object3D;
            let fixed: THREE.Object3D | null = null;

            if (placement.kind === 'slideRail' && item !== undefined) {
                // The drawer member rides the box; the cabinet member stays on the cabinet as the
                // drawer pulls out of it, and the one between goes half way (`updateHingeLinks`).
                const t = typeof item.model.thickness === 'number' ? item.model.thickness : 0.5;
                const side = placement.side ?? 1;
                const out: Vec3 = [Math.cos(placement.spinZ) * side, Math.sin(placement.spinZ) * side, 0];
                // Off the cabinet's face, pointing at the box: on an undermount slide `side` is
                // still which side of the drawer it is on, so this holds for both.
                const face: Vec3 = [
                    placement.pos[0] + (out[0] * t) / 2,
                    placement.pos[1] + (out[1] * t) / 2,
                    placement.pos[2],
                ];
                // The slide's own +Y is its frame's (out of the cabinet) × (toward the front).
                const y = new THREE.Vector3(...neg(out)).cross(new THREE.Vector3(0, 0, 1));
                const upright = y.applyQuaternion(mesh.quaternion).y >= 0 ? 1 : -1;
                const members = slideMembers(item.model, Math.max(placement.length ?? 1, 0.5), upright);
                const place = (geometry: THREE.BufferGeometry): THREE.Mesh => {
                    const member = new THREE.Mesh(geometry, dressed(geometry, material));
                    orient(member, face, [0, 0, 1], neg(out));
                    return member;
                };
                piece = place(members.moving);
                fixed = place(members.fixed);
                if (members.middle !== null) {
                    const middle = new THREE.Mesh(members.middle, dressed(members.middle, material));
                    middle.userData = { ...userData, slideMiddle: true };
                    SLIDE_MIDDLES.set(middle, fixed);
                    piece.add(middle);
                }
            } else if (item !== undefined && placement.basis !== undefined && isBlumModel(item.model)) {
                // The vendored Blum CLIP model, whole: its group hangs on the cabinet side, its cup
                // rides its own door pivot, and the door follows the hinge (`openHingedDoors`).
                const inward = neg(placement.basis.x);
                const front = neg(placement.basis.z);
                const boring = typeof item.model.boring === 'number' ? item.model.boring : 0.8858;
                const edge: Vec3 = [
                    placement.pos[0] - inward[0] * boring,
                    placement.pos[1] - inward[1] * boring,
                    placement.pos[2] - inward[2] * boring,
                ];
                // Placed from the door's own bore: the cup sits in the hole drilled for it, 22.5 mm
                // in from the edge, and with the overlay (or inset gap) the hinge is made for, x = 0
                // lands on the side's inner face. A door hung any other way can't take this hinge
                // (`movable.hinge-overlay`), and its plate shows by how much.
                const hinge = createDoorHinge(item.model, edge, inward, front, material);
                tag(hinge.group, { ...userData, cabinetHalf: true });
                tag(hinge.parts.cup, userData);
                tag(hinge.parts.links, { ...userData, hingeLink: true });
                const target = hangOnCabinet(hinge.group, part, mesh, cabinet, meshesById);
                doorHinges.push({ hinge, target });
                continue;
            } else if (item !== undefined && placement.basis !== undefined) {
                const halves = hardwareHalves(item.model, {
                    length: placement.length,
                    thickness: placement.thickness ?? 0.75,
                    movingSide: placement.movingSide ?? 1,
                    folded: placement.folded !== undefined,
                });
                piece = new THREE.Mesh(halves.moving, material);
                orient(piece, placement.pos, placement.basis.x, placement.basis.z);
                if (halves.fixed !== null) {
                    fixed = new THREE.Mesh(halves.fixed, material);
                    const { pos, basis } = placement.folded ?? { pos: placement.pos, basis: placement.basis };
                    orient(fixed, pos, basis.x, basis.z);
                    if (halves.link !== undefined) {
                        const bar = new THREE.Mesh(
                            linkGeometry(halves.link, halves.link.from, halves.link.to),
                            material,
                        );
                        bar.userData = { ...userData, hingeLink: true };
                        HINGE_LINKS.set(bar, { link: halves.link, fixed });
                        piece.add(bar);
                    }
                }
            } else {
                const geometry = placement.kind === 'hinge' ? hinge : knobGeometry();
                piece = new THREE.Mesh(geometry, material);
                piece.position.set(placement.pos[0], placement.pos[1], placement.pos[2]);
                piece.rotation.z = placement.spinZ;
            }
            piece.userData = { ...userData };
            if (movable.kind === 'leaf' && item?.model.shape === 'foldingBracket') {
                // The arm rides the leaf; the Open view folds the leg back onto the post.
                piece.userData.bracketModel = item.model;
                piece.userData.fold = 0;
            }
            mesh.add(piece);
            if (fixed !== null) {
                fixed.userData = { ...userData, cabinetHalf: true };
                hangOnCabinet(fixed, part, mesh, cabinet, meshesById);
            }
        }
        const limit = movable.kind === 'door' ? hingedDoorLimit(spec, movable) : Infinity;
        followHinges(movable.partIds, doorHinges, partsById, meshesById, limit);
    }
}

const neg = (v: Vec3): Vec3 => [-v[0], -v[1], -v[2]];

/** Each door part hung on Blum hinges: the hinges, the one it follows, and where it sits on it. */
const DOOR_ON_HINGES = new WeakMap<
    THREE.Object3D,
    { hinges: BlumClipHinge[]; lead: BlumClipHinge; rel: THREE.Matrix4; limit: number }
>();

/**
 * Hangs a door's parts on its first hinge's `doorMount`, in closed-pose coordinates: the door is
 * then moved only by `setOpen` (see `openHingedDoors`), as far as `limit` degrees. A hinge with no cabinet part to hang on
 * stays on the door, and the door keeps still.
 */
function followHinges(
    partIds: readonly string[],
    hinges: { hinge: BlumClipHinge; target: Part | null }[],
    partsById: Map<string, Part>,
    meshesById: Map<string, THREE.Mesh>,
    limit: number,
): void {
    const lead = hinges[0];
    if (lead === undefined || lead.target === null) return;
    lead.hinge.group.updateMatrix();
    // Closed, the door mount is the hinge group's own frame.
    const mount = partMatrix(lead.target).multiply(lead.hinge.group.matrix);
    const inverse = mount.invert();
    for (const id of partIds) {
        const part = partsById.get(id);
        const mesh = meshesById.get(id);
        if (part === undefined || mesh === undefined) continue;
        DOOR_ON_HINGES.set(mesh, {
            hinges: hinges.map((h) => h.hinge),
            lead: lead.hinge,
            limit,
            rel: inverse.clone().multiply(partMatrix(part)),
        });
    }
}

/**
 * Opens every door hung on Blum CLIP hinges to `factor` (0 closed, 1 the hinge's 100°) by calling
 * `hinge.setOpen(deg)` and placing each door part where the lead hinge's `doorMount` now carries
 * it. Closed or exploded, only the hinges are folded shut: the caller has put the parts where they
 * belong. Call after the parts' other poses are set.
 */
export function openHingedDoors(root: THREE.Object3D, factor: number, exploded: boolean): void {
    root.updateMatrixWorld(true);
    const moving = !exploded && factor > 0;
    const set = new Set<BlumClipHinge>();
    const toRoot = root.matrixWorld.clone().invert();
    const scale = new THREE.Vector3();
    for (const child of root.children) {
        const entry = DOOR_ON_HINGES.get(child);
        if (entry === undefined) continue;
        const deg = moving ? factor * Math.min(entry.lead.maxDeg, entry.limit) : 0;
        for (const hinge of entry.hinges) {
            if (set.has(hinge)) continue;
            hinge.setOpen(deg);
            hinge.group.updateMatrixWorld(true);
            set.add(hinge);
        }
        if (!moving) continue;
        toRoot
            .clone()
            .multiply(entry.lead.doorMount.matrixWorld)
            .multiply(entry.rel)
            .decompose(child.position, child.quaternion, scale);
    }
    root.updateMatrixWorld(true);
}

/** Sets the same userData on an object and every mesh under it, for picking and the tests. */
function tag(root: THREE.Object3D, data: Record<string, unknown>): void {
    root.traverse((o) => {
        o.userData = { ...data };
    });
}

/** Each hinge link bar (a child of its moving half) and the fixed half it reaches to. */
const HINGE_LINKS = new WeakMap<THREE.Object3D, { link: HingeLink; fixed: THREE.Object3D }>();

/** Each slide's middle member (a child of the drawer's) and the cabinet member it runs in. */
const SLIDE_MIDDLES = new WeakMap<THREE.Object3D, THREE.Object3D>();

/**
 * Pulls each slide's middle member half as far as its drawer, and redraws every hinge link under `root` between its two halves as they now stand: called after
 * the Open view has turned the doors. In the exploded view the halves fly apart, so the links
 * are hidden there rather than stretched across the gap.
 */
export function updateHingeLinks(root: THREE.Object3D, exploded: boolean): void {
    root.updateMatrixWorld(true);
    root.traverse((object) => {
        const cabinetMember = SLIDE_MIDDLES.get(object);
        if (cabinetMember !== undefined && object.parent !== null) {
            // Half way from the drawer's member back to the cabinet's; exploded, it stays nested.
            object.position.set(0, 0, 0);
            if (!exploded)
                object.parent
                    .worldToLocal(cabinetMember.getWorldPosition(object.position))
                    .multiplyScalar(0.5);
            return;
        }
        const entry = HINGE_LINKS.get(object);
        if (entry === undefined || !(object instanceof THREE.Mesh) || object.parent === null) return;
        object.visible = !exploded;
        if (exploded) return;
        const { link, fixed } = entry;
        // The fixed end, carried from the fixed half's frame into the moving half's.
        const to = link.to
            .clone()
            .applyMatrix4(fixed.matrixWorld)
            .applyMatrix4(object.parent.matrixWorld.clone().invert());
        object.geometry.dispose();
        object.geometry = linkGeometry(link, link.from, to);
    });
}

/** How far a hinge or slide may sit from the cabinet part it is screwed to. */
const CABINET_REACH = 1.5;

/**
 * The part a movable's hardware is screwed to on the cabinet side: the nearest part not in the
 * movable, within reach of a point (in world inches). Null when nothing is close, a door drawn on
 * its own for instance.
 */
function cabinetPartFinder(spec: Spec, members: Set<string>): (world: THREE.Vector3) => Part | null {
    const thicknessOf = new Map(spec.materials.map((m) => [m.id, m.thickness]));
    const boxes = spec.parts
        .filter((p) => !members.has(p.id))
        .map((p) => ({ part: p, box: aabbFromPart(p, thicknessOf.get(p.materialId) ?? 0.75) }));
    return (world) => {
        let best: Part | null = null;
        let bestDistance = CABINET_REACH;
        for (const { part, box } of boxes) {
            const gap = [0, 1, 2].map((i) =>
                Math.max(box.min[i] - world.getComponent(i), 0, world.getComponent(i) - box.max[i]),
            );
            const distance = Math.hypot(gap[0], gap[1], gap[2]);
            if (distance <= bestDistance) {
                best = part;
                bestDistance = distance;
            }
        }
        return best;
    };
}

/**
 * Moves a cabinet half, placed in the moving part's frame as it is when closed, onto the cabinet
 * part it meets, keeping where it is in the world. With no cabinet part near, it stays on the
 * moving part, drawn as one piece the way it was before.
 */
function hangOnCabinet(
    fixed: THREE.Object3D,
    moving: Part,
    movingMesh: THREE.Mesh,
    cabinet: (world: THREE.Vector3) => Part | null,
    meshesById: Map<string, THREE.Mesh>,
): Part | null {
    fixed.updateMatrixWorld(true);
    const world = partMatrix(moving).multiply(fixed.matrix);
    // Probe from the middle of the half itself, which sits against the cabinet part. Not yet in
    // the scene, its box comes out in the moving part's frame.
    const middle = new THREE.Box3().setFromObject(fixed).getCenter(new THREE.Vector3());
    const target = cabinet(middle.applyMatrix4(partMatrix(moving)));
    const targetMesh = target === null ? undefined : meshesById.get(target.id);
    if (target === null || targetMesh === undefined) {
        movingMesh.add(fixed);
        return null;
    }
    const local = partMatrix(target).invert().multiply(world);
    local.decompose(fixed.position, fixed.quaternion, fixed.scale);
    targetMesh.add(fixed);
    return target;
}
