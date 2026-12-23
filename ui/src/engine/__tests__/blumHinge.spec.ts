/**
 * The Blum CLIP 100° asset: the acceptance checks of its HINGE_SPEC.md, on the model's own
 * cabinet and on a template hung on it, plus the one frame transform that places it.
 */
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
    BLUM_CLIP_100,
    createBlumClipHinge,
    linkPath,
    solveLinkage,
} from '../../../../resources/js/hardware/blum-clip-hinge/blum-clip-hinge.js';
import { createClipHinge } from '../../../../resources/js/hardware/blum-clip-hinge/clip-hinge-look.js';
import { buildSpecGroup, openHingedDoors } from '@/engine/buildScene';
import { openedPoses } from '@/engine/open';
import { BLUM_OVERLAY, blumGroupMatrix } from '@/engine/blumHinge';
import { derivedBorings } from '@/spec/movables';
import { parseSpec } from '@/spec';
import type { Part, Spec } from '@/spec/types';
import baseCabinet from '../../../../resources/templates/base-cabinet.json';

const BLUM = 'hinge.blum-clip-100-fo';

/** The Base Cabinet template with its door hung on Blum CLIP hinges. */
function blumCabinet(): Spec {
    const raw = structuredClone(baseCabinet) as { spec?: Spec } & Spec;
    const spec = parseSpec(raw.spec ?? raw);
    for (const m of spec.movables ?? []) if (m.kind === 'door') m.hinge = BLUM;
    return spec;
}

/** A part's authored rotation (intrinsic XYZ degrees, §3.1). */
function eulerOf(part: Part): THREE.Euler {
    const [x, y, z] = (part.transform.rot ?? [0, 0, 0]).map((d) => (d * Math.PI) / 180);
    return new THREE.Euler(x, y, z, 'XYZ');
}

/** A rectangle in the xz plane as its four corners. */
type Quad = THREE.Vector2[];

/** Whether two convex quads overlap by more than `slack` (separating axis test). */
function overlaps(a: Quad, b: Quad, slack = 1e-3): boolean {
    for (const quad of [a, b]) {
        for (let i = 0; i < 4; i += 1) {
            const edge = quad[(i + 1) % 4].clone().sub(quad[i]);
            const axis = new THREE.Vector2(-edge.y, edge.x).normalize();
            const span = (q: Quad) => q.map((p) => p.dot(axis));
            const [sa, sb] = [span(a), span(b)];
            if (Math.max(...sa) <= Math.min(...sb) + slack || Math.max(...sb) <= Math.min(...sa) + slack) {
                return false;
            }
        }
    }
    return true;
}

/** A box (centre, size) under `matrix`, seen from above: its footprint in xz. */
function footprint(matrix: THREE.Matrix4, centre: THREE.Vector3, size: THREE.Vector3): Quad {
    const corners: Quad = [];
    for (const [sx, sz] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
    ]) {
        const p = new THREE.Vector3(centre.x + (sx * size.x) / 2, centre.y, centre.z + (sz * size.z) / 2);
        p.applyMatrix4(matrix);
        corners.push(new THREE.Vector2(p.x, p.z));
    }
    return corners;
}

// The spec's cabinet: an 18 mm side, inner face at x = 0, front edge at z = -2; a 19 mm door
// 156 mm wide with its hinge edge at x = -16.
const side = footprint(new THREE.Matrix4(), new THREE.Vector3(-9, 0, -77), new THREE.Vector3(18, 150, 150));
const doorBox = { centre: new THREE.Vector3(-16 + 78, 0, 9.5), size: new THREE.Vector3(156, 150, 19) };

/** A hinge with the spec's door on its doorMount, opened to `deg`. */
function doorAt(
    deg: number,
    make: () => ReturnType<typeof createBlumClipHinge> = createBlumClipHinge,
): { hinge: ReturnType<typeof createBlumClipHinge>; door: THREE.Mesh } {
    const hinge = make();
    const door = new THREE.Mesh(new THREE.BoxGeometry(156, 150, 19));
    door.position.copy(doorBox.centre);
    hinge.doorMount.add(door);
    hinge.setOpen(deg);
    hinge.group.updateMatrixWorld(true);
    return { hinge, door };
}

/** How far (x, z) is outside the rectangle [x0, x1] x [z0, z1]; negative inside. */
function outside([x, z]: number[], [x0, x1, z0, z1]: number[]): number {
    const d = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));
    return d > 0 ? d : -Math.min(x - x0, x1 - x, z - z0, z1 - z);
}

describe('the Blum CLIP asset on its own cabinet (HINGE_SPEC.md)', () => {
    it('setOpen(0) leaves the door flush on the cabinet front with a 2 mm gap', () => {
        const { door, hinge } = doorAt(0);
        const box = new THREE.Box3().setFromObject(door);
        expect(box.min.z).toBeCloseTo(0, 9); // the back face on the front plane
        expect(box.min.x).toBeCloseTo(-16, 9); // 16 mm overlay
        expect(box.min.z - -2).toBeCloseTo(2, 9); // the side's front edge is 2 mm behind
        const rest = new THREE.Matrix4().elements;
        hinge.doorMount.matrixWorld.elements.forEach((v, i) => expect(v).toBeCloseTo(rest[i], 12));
        hinge.dispose();
    });

    it('scrubs from 0 to maxDeg smoothly: the pose table is monotonic and nothing jumps', () => {
        const kin = solveLinkage(BLUM_CLIP_100);
        expect(kin.maxDeg).toBeCloseTo(100, 6);
        let last = kin.pose(0);
        for (let deg = 0.25; deg <= kin.maxDeg + 1e-9; deg += 0.25) {
            const pose = kin.pose(deg);
            expect(pose.th).toBeGreaterThan(last.th);
            // Rigid links: every pin keeps its distance.
            const { A1, A2, B1, B2 } = BLUM_CLIP_100;
            const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
            expect(dist(pose.a1, B1)).toBeCloseTo(dist(A1, B1), 9);
            expect(dist(pose.a2, B2)).toBeCloseTo(dist(A2, B2), 9);
            expect(dist(pose.a1, pose.a2)).toBeCloseTo(dist(A1, A2), 9);
            expect(THREE.MathUtils.radToDeg(pose.th)).toBeCloseTo(deg, 6);
            // A quarter degree moves the pins a fraction of a millimetre, never a leap.
            expect(Math.hypot(pose.a1[0] - last.a1[0], pose.a1[1] - last.a1[1])).toBeLessThan(0.5);
            expect(Math.hypot(pose.a2[0] - last.a2[0], pose.a2[1] - last.a2[1])).toBeLessThan(0.5);
            last = pose;
        }
        // Past the end it clamps.
        expect(kin.pose(150)).toEqual(kin.pose(kin.maxDeg));
    });

    it('never swings the door into the side panel', () => {
        const { door, hinge } = doorAt(0);
        for (let deg = 0; deg <= 100; deg += 0.5) {
            hinge.setOpen(deg);
            hinge.group.updateMatrixWorld(true);
            const quad = footprint(door.matrixWorld, new THREE.Vector3(), doorBox.size);
            expect(overlaps(quad, side), `at ${deg}°`).toBe(false);
        }
        hinge.dispose();
    });

    it('dispose() frees every geometry it made', () => {
        for (let i = 0; i < 50; i += 1) {
            const hinge = createBlumClipHinge();
            const made = new Set<THREE.BufferGeometry>();
            hinge.group.traverse((o) => {
                if (o instanceof THREE.Mesh) made.add(o.geometry);
            });
            const freed = new Set<THREE.BufferGeometry>();
            for (const g of made) g.addEventListener('dispose', () => freed.add(g));
            hinge.dispose();
            expect(freed.size).toBe(made.size);
        }
    });
});

describe('the clip-on look of the CLIP hinge', () => {
    it("has the photo hinge's parts where its holes are", () => {
        const hinge = createClipHinge();
        hinge.group.updateMatrixWorld(true);
        const screws = (o: THREE.Object3D) => {
            const found: THREE.Vector3[] = [];
            o.traverse((c) => {
                if (c.name === 'screw') found.push(new THREE.Vector3().setFromMatrixPosition(c.matrixWorld));
            });
            return found;
        };
        // Four screws in the cross-shaped plate, two adjusting screws on the arm, two in the flange.
        expect(screws(hinge.parts.mountingPlate)).toHaveLength(4);
        expect(
            ['overlayAdjustScrew', 'depthAdjustScrew'].map((n) => hinge.parts.arm.getObjectByName(n)),
        ).not.toContain(undefined);
        const flange = screws(hinge.parts.cup);
        expect(flange).toHaveLength(2);
        for (const y of [22.5, -22.5]) {
            expect(
                flange.some(
                    (p) => Math.abs(p.x - (BLUM_CLIP_100.cupX + 9.5)) < 1e-6 && Math.abs(p.y - y) < 1e-6,
                ),
            ).toBe(true);
        }
        hinge.dispose();
    });

    it('closes exactly like the Blum model and turns the door its full 100°', () => {
        const hinge = createClipHinge();
        const blum = createBlumClipHinge();
        hinge.group.updateMatrixWorld(true);
        blum.group.updateMatrixWorld(true);
        hinge.doorMount.matrixWorld.elements.forEach((v, i) =>
            expect(v).toBeCloseTo(blum.doorMount.matrixWorld.elements[i], 12),
        );
        expect(hinge.maxDeg).toBe(blum.maxDeg);
        for (const deg of [30, 65, 100, 150]) {
            hinge.setOpen(deg);
            hinge.group.updateMatrixWorld(true);
            const q = new THREE.Quaternion().setFromRotationMatrix(hinge.doorMount.matrixWorld);
            const turned = THREE.MathUtils.radToDeg(2 * Math.acos(Math.min(1, Math.abs(q.w))));
            expect(turned).toBeCloseTo(Math.min(deg, 100), 9);
            // The free end swings out toward the room (+z).
            expect(new THREE.Vector3(100, 0, 0).applyMatrix4(hinge.doorMount.matrixWorld).z).toBeGreaterThan(
                0,
            );
        }
        hinge.dispose();
        blum.dispose();
    });
});

describe.each([
    ['the Blum model', createBlumClipHinge],
    ['the clip-on look', createClipHinge],
])('the linkage as %s draws it', (_, make) => {
    const { cupX, cupR, cupDepth, A1, linkHalf, nose, outer, inner } = BLUM_CLIP_100;
    const SIDE = [-18, 0, -400, -2];
    /** The door's solid parts at `y` off the hinge's centre line: wood round the bore, and the flange. */
    const doorSolids = (y: number) => {
        const half = Math.sqrt(cupR * cupR - y * y);
        return [
            [-16, cupX - half, 0, 19],
            [cupX + half, 400, 0, 19],
            [-16, 400, cupDepth, 19],
            [cupX + 3.5, cupX + 15.5, -3.4, 0],
        ];
    };
    const closest = (points: number[][], solids: number[][]) =>
        Math.min(...points.flatMap((p) => solids.map((solid) => outside(p, solid))));
    /** Every half degree: the hinge's own matrices, with maps from the cabinet to the door and back. */
    function swing(
        check: (deg: number, toDoor: (p: number[]) => number[], link: (name: string) => number[][]) => void,
    ) {
        const hinge = make();
        const kin = solveLinkage();
        for (let deg = 0; deg <= 100; deg += 0.5) {
            hinge.setOpen(deg);
            hinge.group.updateMatrixWorld(true);
            const inv = hinge.doorMount.matrixWorld.clone().invert();
            const map =
                (m: THREE.Matrix4) =>
                ([x, z]: number[]) => {
                    const p = new THREE.Vector3(x, 0, z).applyMatrix4(m);
                    return [p.x, p.z];
                };
            const pose = kin.pose(deg);
            check(deg, map(inv), (name) => {
                const [b, a, length, curve] =
                    name === 'outer'
                        ? [BLUM_CLIP_100.B1, pose.a1, kin.L1, outer]
                        : [BLUM_CLIP_100.B2, pose.a2, kin.L2, inner];
                const [ux, uz] = [(a[0] - b[0]) / length, (a[1] - b[1]) / length];
                return linkPath(length, curve).map(([s, o]) => [
                    b[0] + s * ux - o * uz,
                    b[1] + s * uz + o * ux,
                ]);
            });
        }
        hinge.dispose();
    }

    it('swings the door clear of the side and the arm, and never out past its closed edge', () => {
        const arm = [...nose, [14.5, -30], [14.95, -60]].flatMap((p, i, all) => {
            const q = all[(i + 1) % all.length];
            return Array.from({ length: 20 }, (__, k) => [p[0] + ((q[0] - p[0]) * k) / 20, p[1] + ((q[1] - p[1]) * k) / 20]);
        }); // prettier-ignore
        const { door, hinge } = doorAt(0, make);
        swing((deg, toDoor) => {
            hinge.setOpen(deg);
            hinge.group.updateMatrixWorld(true);
            const quad = footprint(door.matrixWorld, new THREE.Vector3(), doorBox.size).map((p) => [
                p.x,
                p.y,
            ]);
            expect(closest(quad, [SIDE]), `side at ${deg}°`).toBeGreaterThan(1);
            expect(closest([toDoor([0, -2]), toDoor([-18, -2])], [[-16, 400, 0, 19]])).toBeGreaterThan(1);
            expect(Math.min(quad[0][0], quad[3][0]), `edge at ${deg}°`).toBeGreaterThan(-16.001);
            expect(closest(arm.map(toDoor), doorSolids(9.5)), `arm at ${deg}°`).toBeGreaterThan(0.9);
        });
        hinge.dispose();
    });

    it("keeps both links out of the door's wood, the flange and the side", () => {
        swing((deg, toDoor, link) => {
            for (const [name, y] of [
                ['outer', 7.1],
                ['inner', 4.2],
            ] as const) {
                const path = link(name);
                const room = linkHalf + 0.5;
                // The eye round the cup's pin is wider than the link.
                expect(
                    closest([toDoor(path[path.length - 1])], doorSolids(y)),
                    `${name} eye at ${deg}°`,
                ).toBeGreaterThan(1.8);
                expect(closest(path, [SIDE]), `${name}, side at ${deg}°`).toBeGreaterThan(room);
                expect(closest(path.map(toDoor), doorSolids(y)), `${name}, door at ${deg}°`).toBeGreaterThan(
                    room,
                );
            }
        });
    });

    it("runs each link past the other's pins", () => {
        swing((deg, _toDoor, link) => {
            const [o, i] = [link('outer'), link('inner')];
            for (const [path, other] of [
                [o, i],
                [i, o],
            ]) {
                for (const pin of [other[0], other[other.length - 1]]) {
                    // The thickest thing on a pin is the spring roller (or coil), 1.45 mm in radius.
                    const gap = Math.min(...path.map((p) => Math.hypot(p[0] - pin[0], p[1] - pin[1])));
                    expect(gap, `at ${deg}°`).toBeGreaterThan(linkHalf + 1.45 + 0.1);
                }
            }
        });
    });

    it('draws the links on their pins and on the path checked here', () => {
        const hinge = make();
        const kin = solveLinkage();
        hinge.setOpen(65);
        hinge.group.updateMatrixWorld(true);
        const { a1, a2 } = kin.pose(65);
        const drawn = new THREE.Vector3(A1[0], 0, A1[1]).applyMatrix4(hinge.doorMount.matrixWorld);
        expect(drawn.distanceTo(new THREE.Vector3(a1[0], 0, a1[1]))).toBeLessThan(1e-9);
        const seen = new THREE.Box3().setFromObject(hinge.parts.links, true);
        const [b1, b2] = [BLUM_CLIP_100.B1, BLUM_CLIP_100.B2];
        const points = [
            [b1, a1, kin.L1, outer] as const,
            [b2, a2, kin.L2, inner] as const,
        ].flatMap(([b, a, length, curve]) => {
            const [ux, uz] = [(a[0] - b[0]) / length, (a[1] - b[1]) / length];
            return linkPath(length, curve).map(([s, o]) => [b[0] + s * ux - o * uz, b[1] + s * uz + o * ux]);
        }); // prettier-ignore
        // The metal reaches half a link's width (an eye, 1.8 mm) past the centre lines and no more.
        for (const [axis, at] of [['x', 0], ['z', 1]] as const) {
            const span = points.map((p) => p[at]);
            for (const [edge, line] of [
                [seen.max[axis], Math.max(...span)],
                [-seen.min[axis], -Math.min(...span)],
            ]) {
                expect(edge - line).toBeGreaterThan(linkHalf - 0.05);
                expect(edge - line).toBeLessThan(1.85);
            }
        } // prettier-ignore
        hinge.dispose();
    });
});

describe('the Blum CLIP hinge on a door', () => {
    /** The Base Cabinet with its door made full overlay (16 mm past the sides' inner faces, 2 mm
     *  proud of their front edges) and hung on Blum CLIP hinges. */
    function overlayCabinet(): Spec {
        const spec = blumCabinet();
        const door = spec.parts.find((p) => p.id === 'p_door')!;
        door.size.l = 2 * (8.25 + 16 / 25.4);
        door.transform.pos = [0, door.transform.pos[1], 12 + 2 / 25.4 + 0.375];
        const movable = spec.movables!.find((m) => m.kind === 'door')!;
        if (movable.kind === 'door') movable.style = 'overlay';
        return spec;
    }

    function hinges(group: THREE.Object3D): THREE.Object3D[] {
        const found: THREE.Object3D[] = [];
        group.traverse((o) => {
            if (o.name === 'BlumClipHinge') found.push(o);
        });
        return found;
    }

    it('maps the asset frame onto the part frame with one proper rotation, in inches', () => {
        // Hinged on w0 (inward +X), show face +Z, side's inner face 16 mm in from the edge.
        const m = blumGroupMatrix([0, 3, -0.375], [1, 0, 0], [0, 0, 1], BLUM_OVERLAY);
        expect(m.determinant()).toBeGreaterThan(0);
        const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyMatrix4(m);
        expect(at(0, 0, 0).distanceTo(new THREE.Vector3(16 / 25.4, 3, -0.375))).toBeLessThan(1e-9);
        expect(at(-16, 0, 0).distanceTo(new THREE.Vector3(0, 3, -0.375))).toBeLessThan(1e-9); // the door edge
        expect(at(25.4, 0, 0).x - at(0, 0, 0).x).toBeCloseTo(1, 9);
        // On the opposite edge it is the same hinge turned over, not mirrored.
        expect(blumGroupMatrix([0, 0, 0], [-1, 0, 0], [0, 0, 1], 0).determinant()).toBeGreaterThan(0);
    });

    it("puts x = 0 on the side's inner face, z = 0 on the door's back face, y at each hinge", () => {
        const spec = overlayCabinet();
        const group = buildSpecGroup(spec);
        group.updateMatrixWorld(true);
        const found = hinges(group);
        const cups = derivedBorings(spec).filter((b) => b.kind === 'cup');
        expect(found).toHaveLength(cups.length);
        const door = spec.parts.find((p) => p.id === 'p_door')!;
        const heights = cups.map((c) => door.transform.pos[1] - door.size.w / 2 + c.hole.y).sort();
        const origins = found.map((h) => new THREE.Vector3().applyMatrix4(h.matrixWorld));
        for (const origin of origins) {
            expect(origin.x).toBeCloseTo(-8.25, 6); // the left side's inner face
            expect(origin.z).toBeCloseTo(12 + 2 / 25.4, 6); // the door's back face, closed
        }
        expect(origins.map((o) => o.y).sort()).toEqual(heights.map((h) => expect.closeTo(h, 6)));
        // Hung on the side, so it stays with the cabinet.
        expect(found.every((h) => h.parent?.name === 'p_side_l')).toBe(true);
        // And the cup lands in its bore: 22.5 mm in from the door's edge.
        for (const h of found) {
            const cup = new THREE.Vector3(BLUM_CLIP_100.cupX, 0, 0).applyMatrix4(h.matrixWorld);
            expect(cup.x - (door.transform.pos[0] - door.size.l / 2)).toBeCloseTo(22.5 / 25.4, 6);
        }
    });

    it('keeps the cups and screws on their holes even on a door overlaid the wrong way', () => {
        // The Base Cabinet's door is inset: wrong for a full-overlay hinge (the linter says so),
        // but the cup must still be drawn in the bore drilled for it, the screws on their pilots.
        const spec = blumCabinet();
        const group = buildSpecGroup(spec);
        group.updateMatrixWorld(true);
        const door = spec.parts.find((p) => p.id === 'p_door')!;
        const t = spec.materials.find((m) => m.id === door.materialId)!.thickness;
        const onDoor = (x: number, y: number) =>
            new THREE.Vector3(x - door.size.l / 2, y - door.size.w / 2, -t / 2).applyMatrix4(
                new THREE.Matrix4().compose(
                    new THREE.Vector3(...door.transform.pos),
                    new THREE.Quaternion().setFromEuler(eulerOf(door)),
                    new THREE.Vector3(1, 1, 1),
                ),
            );
        const found = hinges(group);
        const at = (x: number, y: number) =>
            found.map((h) => new THREE.Vector3(x, y, 0).applyMatrix4(h.matrixWorld));
        const cups = [...at(BLUM_CLIP_100.cupX, 0)];
        const screws = [...at(BLUM_CLIP_100.cupX + 9.5, 22.5), ...at(BLUM_CLIP_100.cupX + 9.5, -22.5)];
        for (const b of derivedBorings(spec)) {
            const hole = onDoor(b.hole.x, b.hole.y);
            const drawn = b.kind === 'cup' ? cups : screws;
            // To the catalog's rounding of 22.5 mm (0.8858").
            expect(Math.min(...drawn.map((p) => p.distanceTo(hole))), b.kind).toBeLessThan(1e-4);
        }
    });

    it('opens the door only through setOpen, the door riding the cup', () => {
        const spec = overlayCabinet();
        const group = buildSpecGroup(spec);
        // No pivot of ours: the Open view has no pose for the door.
        expect(openedPoses(spec, 1).has('p_door')).toBe(false);
        const door = group.children.find((c) => c.name === 'p_door')!;
        group.updateMatrixWorld(true);
        const closed = door.matrixWorld.clone();
        const [lead] = hinges(group);
        const cupGroup = lead.getObjectByName('cup')!;
        const cupInDoor = () => door.matrixWorld.clone().invert().multiply(cupGroup.matrixWorld);
        const rest = cupInDoor();

        openHingedDoors(group, 0, false);
        door.matrixWorld.elements.forEach((v, i) => expect(v).toBeCloseTo(closed.elements[i], 9));

        let last = door.position.clone();
        for (let factor = 0.05; factor <= 1 + 1e-9; factor += 0.05) {
            openHingedDoors(group, factor, false);
            // Every hinge is set to the same angle by setOpen, and the door hasn't moved apart from
            // its cups: nothing stretches between them.
            for (const h of hinges(group)) {
                const cup = h.getObjectByName('cup')!;
                const offset = door.matrixWorld.clone().invert().multiply(cup.matrixWorld);
                const ref = h === lead ? rest : offset;
                offset.elements.forEach((v, i) => expect(v).toBeCloseTo(ref.elements[i], 6));
            }
            cupInDoor().elements.forEach((v, i) => expect(v).toBeCloseTo(rest.elements[i], 6));
            expect(door.position.distanceTo(last)).toBeLessThan(2); // smooth
            last = door.position.clone();
        }
        // Fully open, the door has turned the hinge's 100°.
        const turned = new THREE.Quaternion()
            .setFromRotationMatrix(closed)
            .invert()
            .multiply(door.quaternion);
        expect(THREE.MathUtils.radToDeg(2 * Math.acos(Math.min(1, Math.abs(turned.w))))).toBeCloseTo(100, 3);

        // Exploded: the hinges fold shut and the door is left where the explode put it.
        door.position.set(0, 0, 40);
        openHingedDoors(group, 1, true);
        expect(door.position.z).toBe(40);
    });

    it('swings the door clear of the side it hangs on', () => {
        const spec = overlayCabinet();
        const group = buildSpecGroup(spec);
        const side = spec.parts.find((p) => p.id === 'p_side_l')!;
        const sideQuad = footprint(
            new THREE.Matrix4().compose(
                new THREE.Vector3(...side.transform.pos),
                new THREE.Quaternion().setFromEuler(eulerOf(side)),
                new THREE.Vector3(1, 1, 1),
            ),
            new THREE.Vector3(),
            new THREE.Vector3(side.size.l, side.size.w, 0.75),
        );
        const door = group.children.find((c) => c.name === 'p_door')!;
        const part = spec.parts.find((p) => p.id === 'p_door')!;
        for (let factor = 0; factor <= 1 + 1e-9; factor += 0.01) {
            openHingedDoors(group, factor, false);
            const quad = footprint(
                door.matrixWorld,
                new THREE.Vector3(),
                new THREE.Vector3(part.size.l, part.size.w, 0.75),
            );
            expect(overlaps(quad, sideQuad), `at ${factor}`).toBe(false);
        }
    });

    it('draws the ring on the cabinet bottom: a countersunk screw head over the toe kick', () => {
        const spec = blumCabinet();
        const group = buildSpecGroup(spec);
        group.updateMatrixWorld(true);
        const bottom = group.children.find((c) => c.name === 'p_bottom')!;
        const sinks: THREE.Vector3[] = [];
        bottom.traverse((o) => {
            if (o.userData.fastener === 'countersink') {
                sinks.push(new THREE.Vector3().applyMatrix4(o.matrixWorld));
            }
        });
        // The template's three #8 screws down through the bottom into the toe kick's top edge.
        expect(sinks).toHaveLength(3);
        const kick = spec.parts.find((p) => p.id === 'p_toe_kick')!;
        for (const sink of sinks) {
            expect(sink.y).toBeCloseTo(4.75, 2); // on the bottom's top face
            expect(sink.z).toBeCloseTo(kick.transform.pos[2], 2); // centred on the kick's thickness
            expect(Math.abs(sink.x)).toBeLessThan(kick.size.l / 2);
        }
    });
});
