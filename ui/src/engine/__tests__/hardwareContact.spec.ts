/**
 * Door and drawer hardware against the wood it is screwed to: slides fill the gap between box and
 * cabinet, hinges lie on both parts and turn about their own pin, and no door swings into the
 * cabinet. Every template is held to it, and the mounts no template happens to use.
 */
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { buildSpecGroup, openHingedDoors, updateHingeLinks } from '@/engine/buildScene';
import { openedPoses } from '@/engine/open';
import { hardwarePlacements } from '@/engine/movablePlacement';
import { aabbFromPart } from '@/engine/snapping';
import { findItem } from '@/hardware/catalog';
import { derivedBorings } from '@/spec/movables';
import { computeHardware } from '@/cutlist/hardware';
import { parseSpec } from '@/spec';
import type { Movable, Spec } from '@/spec/types';

type Door = Extract<Movable, { kind: 'door' }>;

const templates: Record<string, unknown> = Object.fromEntries(
    Object.entries(import.meta.glob('../../../../resources/templates/*.json', { eager: true })).map(
        ([path, mod]) => [path.split('/').pop()!.replace('.json', ''), (mod as { default: unknown }).default],
    ),
);

const template = (id: string): Spec => parseSpec(structuredClone(templates[id]));

/** The Base Cabinet with its door covering the sides by `overlay`, hung on `hinge`. */
function overlayDoor(overlay: number, hinge?: string): Spec {
    const spec = template('base-cabinet');
    const door = spec.parts.find((p) => p.id === 'p_door')!;
    door.size.l = 2 * (8.25 + overlay);
    door.transform.pos = [0, door.transform.pos[1], 12.375];
    const movable = spec.movables!.find((m): m is Door => m.kind === 'door')!;
    movable.style = 'overlay';
    if (hinge === undefined) delete movable.hinge;
    else movable.hinge = hinge;
    return spec;
}

function insetDoor(hinge: string): Spec {
    const spec = template('base-cabinet');
    spec.movables!.find((m): m is Door => m.kind === 'door')!.hinge = hinge;
    return spec;
}

/** The Base Cabinet with its drawer front laid over the cabinet instead of inside it. */
function overlayDrawer(): Spec {
    const spec = template('base-cabinet');
    const front = spec.parts.find((p) => p.id === 'p_drawer_front')!;
    front.size.l = 17.5;
    front.transform.pos[2] = 12.375;
    spec.movables!.find((m) => m.kind === 'drawer')!.style = 'overlay';
    return spec;
}

/** The Base Cabinet with its drawer front cut the other way of the grain: length running up. */
function uprightFront(): Spec {
    const spec = template('base-cabinet');
    const front = spec.parts.find((p) => p.id === 'p_drawer_front')!;
    front.size = { ...front.size, l: front.size.w, w: front.size.l };
    front.transform.rot = [0, 0, 90];
    return spec;
}

function pose(group: THREE.Group, spec: Spec, factor: number): void {
    const poses = openedPoses(spec, factor);
    for (const child of group.children) {
        const at = poses.get(child.name);
        if (at === undefined) continue;
        child.position.set(...at.pos);
        child.quaternion.set(...at.quat);
    }
    openHingedDoors(group, factor, false);
    updateHingeLinks(group, false);
    group.updateMatrixWorld(true);
}

const thickness = (spec: Spec, id: string): number =>
    spec.materials.find((m) => m.id === spec.parts.find((p) => p.id === id)!.materialId)!.thickness;

function boxOf(spec: Spec, ids: readonly string[]): THREE.Box3 {
    const box = new THREE.Box3();
    for (const id of ids) {
        const { min, max } = aabbFromPart(
            spec.parts.find((p) => p.id === id)!,
            thickness(spec, id),
        );
        box.union(new THREE.Box3(new THREE.Vector3(...min), new THREE.Vector3(...max)));
    }
    return box;
}

/** Every mesh of a movable's hardware of one kind: the cabinet's halves and the moving ones. */
function halves(group: THREE.Group, movable: Movable, kind: string) {
    const found: THREE.Mesh[] = [];
    group.traverse((o) => {
        const d = o.userData;
        if (
            o instanceof THREE.Mesh &&
            d.movableId === movable.id &&
            d.hardware === kind &&
            !d.hingeLink &&
            !d.slideMiddle
        )
            found.push(o);
    });
    return {
        fixed: found.filter((o) => o.userData.cabinetHalf === true),
        moving: found.filter((o) => o.userData.cabinetHalf !== true),
    };
}

/** How deep the door goes into any fixed part anywhere in its swing, sampled over its panel. */
function deepestInCabinet(spec: Spec, door: Door): number {
    const group = buildSpecGroup(spec);
    const panel = group.children.find((c) => c.name === door.panelPartId)!;
    const part = spec.parts.find((p) => p.id === door.panelPartId)!;
    const size = [part.size.l, part.size.w, thickness(spec, part.id)];
    const fixed = spec.parts
        .filter((p) => !door.partIds.includes(p.id))
        .map((p) => aabbFromPart(p, thickness(spec, p.id)));
    const along = [-0.5, -0.499, -0.49, -0.47, -0.4, 0, 0.4, 0.47, 0.49, 0.499, 0.5];
    let deepest = 0;
    for (let step = 0; step <= 30; step += 1) {
        pose(group, spec, step / 30);
        for (const x of along)
            for (const y of along)
                for (const z of [-0.5, -0.25, 0, 0.25, 0.5]) {
                    const p = new THREE.Vector3(x * size[0], y * size[1], z * size[2])
                        .applyMatrix4(panel.matrixWorld)
                        .toArray();
                    for (const { min, max } of fixed)
                        deepest = Math.max(
                            deepest,
                            Math.min(...p.map((v, i) => Math.min(v - min[i], max[i] - v))),
                        );
                }
    }
    return deepest;
}

const doorCases: [string, () => Spec][] = [
    ...Object.keys(templates)
        .filter((id) => template(id).movables?.some((m) => m.kind === 'door'))
        .map((id): [string, () => Spec] => [id, () => template(id)]),
    ...(['butt-2-5in', 'butt-4in', 'piano-24in', 'tee-6in'] as const).flatMap((h): [string, () => Spec][] => [
        [`inset door, ${h}`, () => insetDoor(`hinge.${h}`)],
        [`full overlay door, ${h}`, () => overlayDoor(0.75, `hinge.${h}`)],
        [`half overlay door, ${h}`, () => overlayDoor(0.5, `hinge.${h}`)],
        [`quarter overlay door, ${h}`, () => overlayDoor(0.25, `hinge.${h}`)],
    ]),
    ['inset door, concealed', () => insetDoor('hinge.euro-inset')],
    ['overlay door, concealed', () => overlayDoor(0.5, 'hinge.euro-full-overlay')],
    ['overlay door, no hinge named', () => overlayDoor(0.5)],
    ['eighth overlay door, butt-2-5in', () => overlayDoor(0.125, 'hinge.butt-2-5in')],
];

describe('doors', () => {
    it.each(doorCases)('%s: swings clear of the cabinet', (_, make) => {
        const spec = make();
        for (const door of spec.movables!.filter((m): m is Door => m.kind === 'door'))
            expect(deepestInCabinet(spec, door)).toBeLessThan(0.005);
    });

    it.each(doorCases)('%s: each half of each hinge meets the part it is screwed to', (_, make) => {
        const spec = make();
        const group = buildSpecGroup(spec);
        group.updateMatrixWorld(true);
        for (const door of spec.movables!.filter((m): m is Door => m.kind === 'door')) {
            if (door.hinge?.startsWith('hinge.blum-')) {
                // One model, hung on the side: its plate lies on the side, its cup is let into the door.
                const hinges: THREE.Object3D[] = [];
                group.traverse((o) => {
                    if (o.name === 'BlumClipHinge' && o.userData.movableId === door.id) hinges.push(o);
                });
                expect(hinges.length).toBeGreaterThan(1);
                for (const hinge of hinges) {
                    const touches = (name: string, host: string, gap: number) =>
                        new THREE.Box3()
                            .setFromObject(hinge.getObjectByName(name)!)
                            .expandByScalar(gap)
                            .intersectsBox(boxOf(spec, [host]));
                    expect(door.partIds).not.toContain(hinge.parent!.name);
                    expect(touches('mountingPlate', hinge.parent!.name, 0.005)).toBe(true);
                    expect(touches('cup', door.panelPartId, 0)).toBe(true);
                }
                continue;
            }
            const { fixed, moving } = halves(group, door, 'hinge');
            expect(fixed.length).toBeGreaterThan(0);
            for (const mesh of [...fixed, ...moving]) {
                let host = mesh.parent!;
                while (!spec.parts.some((p) => p.id === host.name)) host = host.parent!;
                expect(door.partIds.includes(host.name)).toBe(moving.includes(mesh));
                const wood = boxOf(spec, [host.name]);
                // An inset door stands its reveal off the side, and so does its hinge.
                const gap = door.style === 'inset' ? 0.0626 : 0.001;
                // Sheet metal has vertices only at its corners, which may all be past the wood.
                const metal = new THREE.Box3().setFromObject(mesh).expandByScalar(gap);
                expect(metal.intersectsBox(wood), `${host.name}`).toBe(true);
            }
        }
    });

    const pinned = doorCases.filter(([name]) => /butt|piano|tee|toy/.test(name));
    it.each(pinned)('%s: the two halves of the barrel stay on one pin all the way open', (_, make) => {
        const spec = make();
        const door = spec.movables!.find((m): m is Door => m.kind === 'door')!;
        const radius = (findItem(door.hinge)!.model.knuckle as number) / 2;
        const group = buildSpecGroup(spec);
        const { fixed, moving } = halves(group, door, 'hinge');
        expect(fixed).toHaveLength(moving.length);
        for (const factor of [0, 0.3, 0.7, 1]) {
            pose(group, spec, factor);
            fixed.forEach((half, i) => {
                const pin = (o: THREE.Object3D) =>
                    new THREE.Vector3(0, 0, radius).applyMatrix4(o.matrixWorld);
                expect(pin(half).distanceTo(pin(moving[i])), `open ${factor}`).toBeLessThan(1e-6);
            });
        }
    });

    it('a door on folded leaves opens square where the cabinet runs on past it, further where not', () => {
        const swing = (spec: Spec) => {
            const { quat } = openedPoses(spec, 1).get('p_door')!;
            return THREE.MathUtils.radToDeg(2 * Math.acos(Math.abs(quat[3])));
        };
        expect(swing(overlayDoor(0.125, 'hinge.butt-2-5in'))).toBeCloseTo(90, 6);
        expect(swing(overlayDoor(0.75, 'hinge.butt-2-5in'))).toBeCloseTo(105, 6);
        // Set back between its sides, any door stops square.
        const recessed = insetDoor('hinge.euro-inset');
        recessed.parts.find((p) => p.id === 'p_door')!.transform.pos[2] -= 0.75;
        expect(swing(recessed)).toBeCloseTo(90, 6);
        expect(swing(insetDoor('hinge.euro-inset'))).toBeCloseTo(105, 6);
    });

    it.each([4, 5, 6, 7, 30, 48, 84])(
        'a %s" hinge edge is drawn, bored and bought the same number of hinges, apart',
        (height) => {
            const spec = overlayDoor(0.5);
            spec.parts.find((p) => p.id === 'p_door')!.size.w = height;
            const door = spec.movables!.find((m): m is Door => m.kind === 'door')!;
            const drawn = hardwarePlacements(spec, door)
                .filter((p) => p.kind === 'hinge')
                .map((p) => p.pos[1]);
            const bored = derivedBorings(spec).map((b) => b.hole.y - height / 2);
            expect(new Set(drawn).size).toBe(drawn.length);
            expect(drawn).toEqual(bored.map((y) => expect.closeTo(y, 9)));
            expect(computeHardware(spec).find((r) => r.kind === 'hinge')!.qty).toBe(drawn.length);
        },
    );
});

const drawerCases: [string, () => Spec][] = [
    ...Object.keys(templates)
        .filter((id) => template(id).movables?.some((m) => m.kind === 'drawer'))
        .map((id): [string, () => Spec] => [id, () => template(id)]),
    ['overlay drawer front', overlayDrawer],
    ['drawer front with upright grain', uprightFront],
];

describe('mounted hardware', () => {
    const mounted = Object.keys(templates).filter((id) => (template(id).hardware ?? []).length > 0);

    it.each(mounted)('%s: everything lies wholly on the wood it is screwed to', (id) => {
        const spec = template(id);
        const group = buildSpecGroup(spec);
        group.updateMatrixWorld(true);
        // A plate may bridge two parts that are flush, as a caster does a leg and its block.
        const wood = spec.parts.map((p) => boxOf(spec, [p.id]).expandByScalar(1e-4));
        for (const mount of spec.hardware!) {
            const mesh = group.children.find((c) => c.name === mount.partId)!;
            const piece = mesh.children.find((c) => c.userData.hardwareId === mount.id) as THREE.Mesh;
            const position = piece.geometry.getAttribute('position');
            for (let v = 0; v < position.count; v += 1) {
                const at = new THREE.Vector3().fromBufferAttribute(position, v);
                if (at.z > 1e-4) continue; // off the surface, where it may reach past the edge
                at.applyMatrix4(piece.matrixWorld);
                expect(
                    wood.some((box) => box.containsPoint(at)),
                    `${mount.id} at ${at.toArray().map((c) => c.toFixed(2))}`,
                ).toBe(true);
            }
        }
    });

    it('hangs the entry shelf hooks with their prongs pointing up', () => {
        const spec = template('entry-shelf');
        const group = buildSpecGroup(spec);
        group.updateMatrixWorld(true);
        let hooks = 0;
        group.traverse((o) => {
            if (o.userData.itemId !== 'hook.coat-double') return;
            hooks += 1;
            const up = new THREE.Vector3(1, 0, 0).applyQuaternion(
                o.getWorldQuaternion(new THREE.Quaternion()),
            );
            expect(up.y).toBeCloseTo(1, 6);
        });
        expect(hooks).toBe(3);
    });

    it('stands the kitchen cart on the floor at counter height', () => {
        const spec = template('kitchen-cart');
        const box = new THREE.Box3().setFromObject(buildSpecGroup(spec));
        expect(box.min.y).toBeCloseTo(0, 3);
        expect(box.max.y).toBeCloseTo(36, 3);
    });
});

describe('drawer slides', () => {
    it.each(['slide.side-mount', 'slide.side-mount-soft-close', 'slide.undermount'])(
        '%s: the middle member goes half as far as the drawer, and nests again when shut',
        (id) => {
            const spec = template('base-cabinet');
            const drawer = spec.movables!.find((m) => m.kind === 'drawer')!;
            (drawer as { slide?: string }).slide = id;
            const group = buildSpecGroup(spec);
            const { fixed, moving } = halves(group, drawer, 'slideRail');
            const middles = moving.map((m) => m.children.find((c) => c.userData.slideMiddle === true)!);
            const z = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3()).z;
            const home = z(fixed[0]);
            for (const factor of [0, 0.5, 1, 0]) {
                pose(group, spec, factor);
                moving.forEach((rail, i) => {
                    expect(z(middles[i]) - home).toBeCloseTo((z(rail) - home) / 2, 6);
                    if (factor > 0) expect(z(rail) - home).toBeGreaterThan(1);
                    else expect(z(rail)).toBeCloseTo(home, 6);
                });
            }
        },
    );

    it.each(drawerCases)(
        '%s: fill the gap from the box to the cabinet, no longer than the box',
        (_, make) => {
            const spec = make();
            const group = buildSpecGroup(spec);
            group.updateMatrixWorld(true);
            for (const drawer of spec.movables!) {
                if (drawer.kind !== 'drawer') continue;
                const box = boxOf(
                    spec,
                    drawer.partIds.filter((id: string) => id !== drawer.frontPartId),
                );
                const { fixed, moving } = halves(group, drawer, 'slideRail');
                expect([fixed.length, moving.length]).toEqual([2, 2]);
                for (const rail of moving) {
                    const at = new THREE.Box3().setFromObject(rail);
                    const left = at.min.x < (box.min.x + box.max.x) / 2;
                    expect(left ? at.max.x : at.min.x).toBeCloseTo(left ? box.min.x : box.max.x, 6);
                    expect(at.min.z).toBeGreaterThan(box.min.z - 1e-6);
                    expect(at.max.z).toBeLessThan(box.max.z + 1e-6);
                    expect(at.min.y).toBeGreaterThan(box.min.y - 1e-6);
                    expect(at.max.y).toBeLessThan(box.max.y + 1e-6);
                }
                for (const rail of fixed) {
                    const at = new THREE.Box3().setFromObject(rail);
                    expect(drawer.partIds).not.toContain(rail.parent!.name);
                    const left = at.min.x < (box.min.x + box.max.x) / 2;
                    // Against the nearest wood beside it (a side, or the legs that stand proud of one): neither short of it nor in it.
                    const gaps = spec.parts
                        .filter((p) => !drawer.partIds.includes(p.id))
                        .map((p) => boxOf(spec, [p.id]))
                        .filter((w) => w.max.y > at.min.y && w.min.y < at.max.y)
                        .filter((w) => w.max.z > at.min.z + 1e-6 && w.min.z < at.max.z - 1e-6)
                        .filter((w) => (left ? w.max.x < box.min.x : w.min.x > box.max.x))
                        .map((w) => (left ? at.min.x - w.max.x : w.min.x - at.max.x));
                    expect(Math.min(...gaps)).toBeCloseTo(0, 6);
                }
            }
        },
    );
});
