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

function template(id: string): Spec {
    const raw = structuredClone(templates[id]) as { spec?: Spec } & Spec;
    return parseSpec(raw.spec ?? raw);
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

    it('hides the links in the exploded view instead of stretching them', () => {
        const spec = template('base-cabinet');
        const group = buildSpecGroup(spec);
        updateHingeLinks(group, true);
        const links = pieces(group).filter((p) => p.object.userData.hingeLink === true);
        expect(links.length).toBeGreaterThan(0);
        for (const link of links) expect(link.object.visible).toBe(false);
    });

    it('lays a butt hinge with one leaf on each side of the hinge line', () => {
        const spec = template('toy-chest');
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
        const rails = pieces(group).filter((p) => p.object.userData.hardware === 'slideRail');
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
