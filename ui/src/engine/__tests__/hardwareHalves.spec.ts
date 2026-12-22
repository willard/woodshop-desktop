/**
 * Hinges and slides in two halves, as the real ones are: the half on the door, lid or drawer
 * moves with it, the half screwed to the cabinet stays put when it opens.
 */
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { buildSpecGroup, updateHingeLinks } from '@/engine/buildScene';
import { openedPoses } from '@/engine/open';
import { parseSpec } from '@/spec';
import type { Spec } from '@/spec/types';

const templates: Record<string, unknown> = Object.fromEntries(
    Object.entries(import.meta.glob('../../../../resources/templates/*.json', { eager: true })).map(
        ([path, mod]) => [path.split('/').pop()!.replace('.json', ''), (mod as { default: unknown }).default],
    ),
);

/** A template, its concealed hinges the generic ones: a Blum hinge has a model of its own
 *  (blumHinge.spec.ts, blumInsetHinge.spec.ts). */
function template(id: string): Spec {
    const raw = structuredClone(templates[id]) as { spec?: Spec } & Spec;
    const spec = parseSpec(raw.spec ?? raw);
    for (const m of spec.movables ?? [])
        if (m.kind === 'door' && m.hinge === 'hinge.blum-clip-100-inset') m.hinge = 'hinge.euro-inset';
    return spec;
}

/** Every piece of movable hardware in the scene, with where it sits in the world. */
function pieces(group: THREE.Group): { object: THREE.Mesh; world: THREE.Vector3; part: string }[] {
    group.updateMatrixWorld(true);
    const found: { object: THREE.Mesh; world: THREE.Vector3; part: string }[] = [];
    group.traverse((o) => {
        if (!(o instanceof THREE.Mesh) || o.userData.movableId === undefined) return;
        o.geometry.computeBoundingBox();
        const world = o.geometry.boundingBox!.getCenter(new THREE.Vector3()).applyMatrix4(o.matrixWorld);
        found.push({ object: o, world, part: o.parent?.name ?? '' });
    });
    return found;
}

/** Puts the parts where the Open view puts them, as the editor does. */
function open(group: THREE.Group, spec: Spec, factor: number): void {
    const poses = openedPoses(spec, factor);
    for (const child of group.children) {
        const pose = poses.get(child.name);
        if (pose === undefined) continue;
        child.position.set(...pose.pos);
        child.quaternion.set(...pose.quat);
    }
    updateHingeLinks(group, false);
    group.updateMatrixWorld(true);
}

describe('hinges in two halves', () => {
    for (const id of ['base-cabinet', 'record-stand-dado', 'toy-chest']) {
        it(`${id}: the cabinet half of each hinge stays put as the door opens`, () => {
            const spec = template(id);
            const door = spec.movables!.find((m) => m.kind === 'door')!;
            const group = buildSpecGroup(spec);
            const closed = pieces(group).filter((p) => p.object.userData.hardware === 'hinge');
            const fixed = closed.filter((p) => p.object.userData.cabinetHalf === true);
            const moving = closed.filter(
                (p) => p.object.userData.cabinetHalf !== true && p.object.userData.hingeLink !== true,
            );
            expect(fixed.length).toBeGreaterThanOrEqual(2);
            expect(fixed).toHaveLength(moving.length);
            // Hung on the cabinet, not on the door.
            for (const half of fixed) expect(door.partIds).not.toContain(half.part);
            for (const half of moving) expect(door.partIds).toContain(half.part);

            open(group, spec, 1);
            const opened = pieces(group);
            for (const half of fixed) {
                const now = opened.find((p) => p.object === half.object)!;
                expect(now.world.distanceTo(half.world)).toBeLessThan(1e-6);
            }
            for (const half of moving) {
                const now = opened.find((p) => p.object === half.object)!;
                expect(now.world.distanceTo(half.world)).toBeGreaterThan(0.1);
            }
        });
    }

    it("a concealed hinge's link still joins the cup to the arm when the door is open", () => {
        const spec = template('base-cabinet');
        const group = buildSpecGroup(spec);
        open(group, spec, 1);
        const links = pieces(group).filter((p) => p.object.userData.hingeLink === true);
        expect(links.length).toBeGreaterThanOrEqual(2);
        for (const link of links) {
            // The link hangs off the cup's half; its far end reaches the arm on the cabinet half.
            const box = new THREE.Box3().setFromObject(link.object);
            const arms = pieces(group).filter(
                (p) =>
                    p.object.userData.cabinetHalf === true &&
                    p.object.userData.hardware === 'hinge' &&
                    new THREE.Box3().setFromObject(p.object).intersectsBox(box.clone().expandByScalar(0.05)),
            );
            expect(arms.length).toBeGreaterThanOrEqual(1);
        }
    });

    for (const id of ['base-cabinet', 'record-stand-dado']) {
        it(`${id}: a concealed hinge's link bends round the door's edge rather than through it`, () => {
            const spec = template(id);
            const group = buildSpecGroup(spec);
            // The cup is bored this far in from the door's edge (the catalog's euro hinges share it).
            const boring = 0.8858;
            let bent = 0;
            for (const factor of [0.1, 0.25, 0.4, 0.55, 0.7, 0.85, 1]) {
                open(group, spec, factor);
                const links = pieces(group).filter((p) => p.object.userData.hingeLink === true);
                expect(links.length).toBeGreaterThan(0);
                for (const { object } of links) {
                    // In the link's own frame, the cup's: the door is x < boring, z < 0. A bar's
                    // vertices are only at its ends, so walk along every triangle's edges.
                    const g = object.geometry.index ? object.geometry.toNonIndexed() : object.geometry;
                    const position = g.getAttribute('position');
                    const a = new THREE.Vector3();
                    const b = new THREE.Vector3();
                    const p = new THREE.Vector3();
                    let inside = 0;
                    for (let t = 0; t < position.count; t += 3) {
                        for (let e = 0; e < 3; e += 1) {
                            a.fromBufferAttribute(position, t + e);
                            b.fromBufferAttribute(position, t + ((e + 1) % 3));
                            for (let k = 0; k <= 20; k += 1) {
                                p.lerpVectors(a, b, k / 20);
                                if (p.x < boring - 0.01 && p.z < -0.01) inside += 1;
                            }
                        }
                    }
                    expect(inside, `${id} open ${factor}`).toBe(0);
                    if (position.count > 500) bent += 1; // two bars and three knuckles
                }
            }
            // Wide open, it has to bend.
            expect(bent).toBeGreaterThan(0);
        });
    }

    it('hides the links in the exploded view instead of stretching them', () => {
        const spec = template('base-cabinet');
        const group = buildSpecGroup(spec);
        updateHingeLinks(group, true);
        const links = pieces(group).filter((p) => p.object.userData.hingeLink === true);
        expect(links.length).toBeGreaterThan(0);
        for (const link of links) expect(link.object.visible).toBe(false);
    });

    it('lays a butt hinge on an inset door with one leaf on each side of the hinge line', () => {
        const spec = template('base-cabinet');
        for (const m of spec.movables!) if (m.kind === 'door') m.hinge = 'hinge.butt-2-5in';
        const group = buildSpecGroup(spec);
        const hinges = pieces(group).filter((p) => p.object.userData.hardware === 'hinge');
        const fixed = hinges.filter((p) => p.object.userData.cabinetHalf === true);
        const moving = hinges.filter((p) => p.object.userData.cabinetHalf !== true);
        // Pair each door half with the nearest cabinet half: they meet at the knuckle, apart.
        for (const half of moving) {
            const mate = fixed.reduce((a, b) =>
                a.world.distanceTo(half.world) < b.world.distanceTo(half.world) ? a : b,
            );
            const gap = mate.world.distanceTo(half.world);
            expect(gap).toBeGreaterThan(0.5);
            expect(gap).toBeLessThan(2);
        }
    });
});

describe('drawer slides in two members', () => {
    it('leaves the cabinet member on the cabinet while the drawer member rides out', () => {
        const spec = template('nightstand');
        const drawer = spec.movables![0];
        const group = buildSpecGroup(spec);
        const rails = pieces(group).filter(
            (p) => p.object.userData.hardware === 'slideRail' && !p.object.userData.slideMiddle,
        );
        const fixed = rails.filter((p) => p.object.userData.cabinetHalf === true);
        const moving = rails.filter((p) => p.object.userData.cabinetHalf !== true);
        expect(fixed).toHaveLength(2);
        expect(moving).toHaveLength(2);
        for (const rail of fixed) expect(drawer.partIds).not.toContain(rail.part);

        open(group, spec, 1);
        const opened = pieces(group);
        for (const rail of fixed) {
            expect(opened.find((p) => p.object === rail.object)!.world.distanceTo(rail.world)).toBeLessThan(
                1e-6,
            );
        }
        for (const rail of moving) {
            expect(
                opened.find((p) => p.object === rail.object)!.world.distanceTo(rail.world),
            ).toBeGreaterThan(1);
        }
    });
});
