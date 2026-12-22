/**
 * The Blum CLIP 100° inset hinge (71M2750): its four-bar linkage on its own cabinet, and the
 * Base Cabinet's inset door hung on it.
 */
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
    BLUM_CLIP_100_INSET as CFG,
    createClipInsetHinge,
    solveInsetLinkage,
} from '../../../../resources/js/hardware/blum-clip-hinge/clip-inset-hinge.js';
import { buildSpecGroup, openHingedDoors } from '@/engine/buildScene';
import { derivedBorings } from '@/spec/movables';
import { lintSpec } from '@/spec/linter';
import { parseSpec } from '@/spec';
import type { Spec } from '@/spec/types';
import { aabbFromPart } from '@/engine/snapping';
import baseCabinet from '../../../../resources/templates/base-cabinet.json';

type P = [number, number];

/** How far (x, z) is outside the rectangle [x0, x1] x [z0, z1]; negative inside. */
function outside([x, z]: P, [x0, x1, z0, z1]: number[]): number {
    const d = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));
    return d > 0 ? d : -Math.min(x - x0, x1 - x, z - z0, z1 - z);
}

/** The least any of `points` is outside any of `solids`. */
function closest(points: P[], solids: number[][]): number {
    let least = Infinity;
    for (const p of points) for (const solid of solids) least = Math.min(least, outside(p, solid));
    return least;
}

/** Points every half millimetre or so along a run of corners. */
function along(corners: P[]): P[] {
    return corners.slice(1).flatMap((q, i) => {
        const p = corners[i];
        const n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) * 2);
        return Array.from({ length: n + 1 }, (_, k): P => [
            p[0] + ((q[0] - p[0]) * k) / n,
            p[1] + ((q[1] - p[1]) * k) / n,
        ]);
    });
}

const { gap, door: T, cupX, cupR, cupDepth } = CFG;
const SIDE = [-400, 0, -400, T];
/** The door's solid parts at `y` off the hinge's centre line: wood round the bore, and the flange. */
const doorSolids = (y: number) => {
    const half = Math.sqrt(cupR * cupR - y * y);
    expect(y).toBeLessThan(CFG.notch); // through the gap in the cup's rim
    return [
        [gap, cupX - half, 0, T],
        [cupX + half, 500, 0, T],
        [gap, 500, cupDepth, T],
        [CFG.mouth, CFG.flange[1], -CFG.flangeHeight, 0],
    ];
};
const angles = Array.from({ length: 201 }, (_, i) => i / 2);

/** The door's turn at `deg`, and maps between its closed frame and the cabinet's. */
function posed(deg: number) {
    const pose = solveInsetLinkage().pose(deg);
    const [c, s] = [Math.cos(pose.th), Math.sin(pose.th)];
    const toWorld = ([x, z]: P): P => [
        pose.a1[0] + (x - CFG.A1[0]) * c - (z - CFG.A1[1]) * s,
        pose.a1[1] + (x - CFG.A1[0]) * s + (z - CFG.A1[1]) * c,
    ];
    const toDoor = ([x, z]: P): P => [
        CFG.A1[0] + (x - pose.a1[0]) * c + (z - pose.a1[1]) * s,
        CFG.A1[1] - (x - pose.a1[0]) * s + (z - pose.a1[1]) * c,
    ];
    return { pose, toWorld, toDoor };
}

describe('the inset CLIP hinge on its own cabinet', () => {
    it('is a true four-bar: closed at rest, every pin distance kept, no jump on the way to 100°', () => {
        const kin = solveInsetLinkage();
        expect(kin.maxDeg).toBe(100);
        const closed = kin.pose(0);
        [...closed.a1, ...closed.a2].forEach((v, i) => expect(v).toBeCloseTo([...CFG.A1, ...CFG.A2][i], 9));
        const dist = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]);
        let last = closed;
        for (const deg of angles) {
            const p = kin.pose(deg);
            expect(dist(p.a1, CFG.B1)).toBeCloseTo(dist(CFG.A1, CFG.B1), 9);
            expect(dist(p.a2, CFG.B2)).toBeCloseTo(dist(CFG.A2, CFG.B2), 9);
            expect(dist(p.a1, last.a1), `at ${deg}°`).toBeLessThan(0.6);
            last = p;
        }
        expect(kin.pose(150)).toEqual(kin.pose(100));
    });

    it('moves the drawn cup and links with the linkage', () => {
        const hinge = createClipInsetHinge();
        for (const deg of [0, 35, 70, 100]) {
            hinge.setOpen(deg);
            hinge.group.updateMatrixWorld(true);
            const { toWorld, pose } = posed(deg);
            const drawn = new THREE.Vector3(120, 0, 9).applyMatrix4(hinge.doorMount.matrixWorld);
            const [x, z] = toWorld([120, 9]);
            expect(drawn.distanceTo(new THREE.Vector3(x, 0, z))).toBeLessThan(1e-9);
            for (const [name, pin, length] of [
                ['outerLink', pose.a1, solveInsetLinkage().L1],
                ['innerLink', pose.a2, solveInsetLinkage().L2],
            ] as const) {
                const end = hinge.parts.links
                    .getObjectByName(name)!
                    .localToWorld(new THREE.Vector3(length, 0, 0));
                expect(end.distanceTo(new THREE.Vector3(pin[0], 0, pin[1])), name).toBeLessThan(1e-9);
            }
        }
        hinge.dispose();
    });

    it('swings a 19 mm door clear of the side and of the arm', () => {
        const edge = along([
            [120, T],
            [gap, T],
            [gap, 0],
            [cupX - cupR, 0],
        ]);
        const arm = along([...CFG.top, ...CFG.under]);
        for (const deg of angles) {
            const { toWorld, toDoor } = posed(deg);
            expect(closest(edge.map(toWorld), [SIDE]), `side at ${deg}°`).toBeGreaterThan(0.5);
            expect(closest([toDoor([0, T])], [[gap, 500, 0, T]]), `side at ${deg}°`).toBeGreaterThan(0.5);
            expect(closest(arm.map(toDoor), doorSolids(9.5)), `arm at ${deg}°`).toBeGreaterThan(0.4);
        }
    });

    it("keeps both links out of the door's wood, the flange and the side", () => {
        for (const deg of angles) {
            const { pose, toDoor } = posed(deg);
            for (const [b, a, y] of [
                [CFG.B1, pose.a1, 7.3],
                [CFG.B2, pose.a2, 4.4],
            ] as [P, P, number][]) {
                const link = along([b, a]);
                // 1.7 is half a link's width, bevel and all.
                expect(closest(link, [SIDE]), `side at ${deg}°`).toBeGreaterThan(1.7);
                expect(closest(link.map(toDoor), doorSolids(y)), `door at ${deg}°`).toBeGreaterThan(1.7);
            }
        }
    });

    it("never runs the inner link through the outer link's web", () => {
        const { L1 } = solveInsetLinkage();
        for (const deg of angles) {
            const { pose } = posed(deg);
            const u = [(pose.a1[0] - CFG.B1[0]) / L1, (pose.a1[1] - CFG.B1[1]) / L1];
            for (const [x, z] of along([CFG.B2, pose.a2])) {
                const [dx, dz] = [x - CFG.B1[0], z - CFG.B1[1]];
                const local: P = [dx * u[0] + dz * u[1], -dx * u[1] + dz * u[0]];
                expect(outside(local, [1.6, L1 * 0.4, -1.8, -0.8]), `at ${deg}°`).toBeGreaterThan(1.7);
            }
        }
    });

    it("has Blum's sizes: flange, screws, cup and an 18 mm crank 38 mm high", () => {
        const hinge = createClipInsetHinge();
        hinge.group.updateMatrixWorld(true);
        const cup = new THREE.Box3().setFromObject(hinge.parts.cup);
        expect(cup.max.y - cup.min.y).toBeCloseTo(57, 6);
        expect(cup.max.z).toBeCloseTo(10.5, 6);
        const arm = new THREE.Box3().setFromObject(hinge.parts.arm);
        expect(arm.max.x).toBeCloseTo(38, 1);
        const screws: THREE.Vector3[] = [];
        hinge.parts.cup.traverse((o) => {
            if (o.name === 'screw') screws.push(o.getWorldPosition(new THREE.Vector3()));
        });
        expect(screws.map((s) => [+(s.x - cupX).toFixed(6), s.y])).toEqual([
            [9.5, 22.5],
            [9.5, -22.5],
        ]);
        // The plate lies on the side, not in it.
        expect(new THREE.Box3().setFromObject(hinge.parts.mountingPlate).min.x).toBeGreaterThanOrEqual(0);
        hinge.dispose();
    });
});

describe('the Base Cabinet door on inset CLIP hinges', () => {
    function cabinet(): Spec {
        const raw = structuredClone(baseCabinet) as { spec?: Spec } & Spec;
        const spec = parseSpec(raw.spec ?? raw);
        for (const m of spec.movables ?? []) if (m.kind === 'door') m.hinge = 'hinge.blum-clip-100-inset';
        return spec;
    }
    const doorOf = (group: THREE.Object3D) => group.children.find((c) => c.name === 'p_door')!;
    const turned = (group: THREE.Object3D) => {
        const rest = doorOf(group).quaternion.clone();
        openHingedDoors(group, 1, false);
        return THREE.MathUtils.radToDeg(rest.angleTo(doorOf(group).quaternion));
    };

    it('suits the hinge, and each cup and screw is drawn in its own hole', () => {
        const spec = cabinet();
        expect(lintSpec(spec).filter((i) => i.code.startsWith('movable.'))).toEqual([]);
        const group = buildSpecGroup(spec);
        group.updateMatrixWorld(true);
        const hinges: THREE.Object3D[] = [];
        group.traverse((o) => {
            if (o.name === 'BlumClipHinge') hinges.push(o);
        });
        const borings = derivedBorings(spec);
        expect(hinges).toHaveLength(2);
        expect(borings).toHaveLength(6);
        expect(hinges.every((h) => h.parent?.name === 'p_side_l')).toBe(true);
        const door = spec.parts.find((p) => p.id === 'p_door')!;
        for (const b of borings) {
            const hole = new THREE.Vector3(
                b.hole.x - door.size.l / 2,
                b.hole.y - door.size.w / 2,
                -0.375,
            ).applyMatrix4(doorOf(group).matrixWorld);
            const spots = b.kind === 'cup' ? [[cupX, 0]] : [[cupX + 9.5, 22.5], [cupX + 9.5, -22.5]]; // prettier-ignore
            const near = hinges.flatMap((h) =>
                spots.map(([x, y]) =>
                    new THREE.Vector3(x, y, 0).applyMatrix4(h.matrixWorld).distanceTo(hole),
                ),
            );
            expect(Math.min(...near), b.kind).toBeLessThan(1e-4);
        }
    });

    it('opens the full 100°, or square where the sides run on past the door', () => {
        expect(turned(buildSpecGroup(cabinet()))).toBeCloseTo(100, 6);
        const recessed = cabinet();
        recessed.parts.find((p) => p.id === 'p_door')!.transform.pos[2] -= 0.75;
        expect(turned(buildSpecGroup(recessed))).toBeCloseTo(90, 6);
    });
});

describe('the template doors on inset CLIP hinges', () => {
    const files = import.meta.glob<{ spec?: Spec } & Spec>('../../../../resources/templates/*.json', {
        eager: true,
        import: 'default',
    });
    const hung = Object.entries(files)
        .map(([path, raw]) => [path.split('/').pop()!, parseSpec(raw.spec ?? raw)] as const)
        .filter(([, spec]) =>
            (spec.movables ?? []).some((m) => m.kind === 'door' && m.hinge === 'hinge.blum-clip-100-inset'),
        );

    it('are every inset door in the gallery', () => {
        expect(hung.map(([name]) => name).sort()).toEqual([
            'base-cabinet.json',
            'bookcase-doors.json',
            'media-console.json',
            'record-stand-dado.json',
            'wall-cabinet.json',
        ]);
    });

    it.each(hung)('%s: the doors and hinges clear everything as they open', (_, spec) => {
        const group = buildSpecGroup(spec);
        const thick = (id: string) => spec.materials.find((m) => m.id === id)!.thickness;
        const doors = spec.movables!.flatMap((m) => (m.kind === 'door' ? [m.panelPartId] : []));
        const boxes = spec.parts
            .filter((p) => !doors.includes(p.id))
            .map((p) => {
                const { min, max } = aabbFromPart(p, thick(p.materialId));
                return {
                    id: p.id,
                    box: new THREE.Box3(new THREE.Vector3(...min), new THREE.Vector3(...max)),
                };
            });
        // The hinges are fixed: each arm and plate is on its side and in nothing.
        group.updateMatrixWorld(true);
        group.traverse((o) => {
            if (o.name !== 'arm' && o.name !== 'mountingPlate') return;
            const own = new THREE.Box3().setFromObject(o).expandByScalar(-0.005);
            for (const { id, box } of boxes) expect(box.intersectsBox(own), `${o.name} in ${id}`).toBe(false);
        });
        /** A door seen from above, its corners in order. */
        const footprint = (id: string): P[] => {
            const { size, materialId } = spec.parts.find((p) => p.id === id)!;
            const mesh = group.children.find((c) => c.name === id)!;
            const [x, z] = [size.l / 2, thick(materialId) / 2];
            return [[-x, -z], [x, -z], [x, z], [-x, z]].map(([a, b]): P => {
                const p = new THREE.Vector3(a, 0, b).applyMatrix4(mesh.matrixWorld);
                return [p.x, p.z];
            }); // prettier-ignore
        };
        /** How far apart two convex outlines are, along the edge normal that parts them best. */
        const apart = (a: P[], b: P[]): number =>
            Math.max(
                ...[a, b].flatMap((quad) =>
                    quad.map((p, i) => {
                        const q = quad[(i + 1) % 4];
                        const n = Math.hypot(q[0] - p[0], q[1] - p[1]);
                        const span = (c: P[]) =>
                            c.map((v) => (v[0] * (q[1] - p[1]) - v[1] * (q[0] - p[0])) / n);
                        const [sa, sb] = [span(a), span(b)];
                        return Math.max(Math.min(...sa) - Math.max(...sb), Math.min(...sb) - Math.max(...sa));
                    }),
                ),
            );
        for (let factor = 0; factor <= 1.0001; factor += 0.01) {
            openHingedDoors(group, factor, false);
            const open = doors.map(footprint);
            if (open.length === 2) expect(apart(open[0], open[1]), `pair at ${factor}`).toBeGreaterThan(0);
            doors.forEach((id, i) => {
                const { size, transform } = spec.parts.find((p) => p.id === id)!;
                const [low, high] = [transform.pos[1] - size.w / 2, transform.pos[1] + size.w / 2];
                for (const { id: other, box } of boxes) {
                    if (box.max.y <= low || box.min.y >= high) continue; // above or below the door
                    const { min, max } = box;
                    const quad: P[] = [[min.x, min.z], [max.x, min.z], [max.x, max.z], [min.x, max.z]]; // prettier-ignore
                    expect(apart(open[i], quad), `${id} v ${other} at ${factor}`).toBeGreaterThan(0.01);
                }
            });
        }
    });
});
