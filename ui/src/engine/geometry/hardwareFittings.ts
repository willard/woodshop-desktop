/**
 * Catalog shapes that are fixed as one piece: casters, plates, braces, catches, latches, lid stays,
 * handles and hooks. Same convention as hardwareModels.ts: z = 0 on the mounting surface, +Z away
 * from it, the long axis along +X, and nothing beyond the catalog's own dimensions.
 */
import * as THREE from 'three';
import type { HardwareModel } from '@/hardware/catalog';
import {
    PLATE,
    ball,
    box,
    circle,
    cyl,
    flatHead,
    made,
    num,
    plate,
    profile,
    rod,
    roundedRect,
    slotPath,
} from './hardwarePrimitives';

/** A hex bolt head or nut standing on a surface at `z`, or lying along Y. */
function hex(r: number, h: number, x: number, y: number, z: number, axis: 'y' | 'z' = 'z') {
    const g = new THREE.CylinderGeometry(r, r, h, 6);
    if (axis === 'z') g.rotateX(Math.PI / 2);
    return g.translate(x, y, z);
}

/** The band between two half ellipses standing on y = 0: `a` by `b` outside, `t` wide. */
function halfRing(a: number, b: number, t: number): THREE.Shape {
    const s = new THREE.Shape();
    s.absellipse(0, 0, a, b, 0, Math.PI, false, 0);
    s.lineTo(-a + t, 0);
    s.absellipse(0, 0, a - t, b - t, Math.PI, 0, true, 0);
    s.closePath();
    return s;
}

/** A wire loop standing off the surface: feet at y = ±`half`, its crown `height` out. */
function staple(x: number, half: number, height: number, r: number): THREE.BufferGeometry {
    const top = height - r;
    return rod(
        [
            [x, -half, 0],
            [x, -half, top * 0.55],
            [x, -half * 0.7, top * 0.88],
            [x, 0, top],
            [x, half * 0.7, top * 0.88],
            [x, half, top * 0.55],
            [x, half, 0],
        ],
        r,
    );
}

export const FITTINGS: Record<string, (m: HardwareModel) => THREE.BufferGeometry[]> = {
    cupPull: (m) => {
        const h = num(m, 'height', 1.4);
        const p = num(m, 'projection', 0.9);
        const rim = 0.1; // the flange lying on the wood round the hood
        const a = num(m, 'width', 3.75) / 2 - rim;
        const b = h - rim;
        const t = 0.07;
        // A quarter-sphere hood, open underneath for fingers: an outer skin, an inner one and the
        // rolled lip between them. (theta 0..90° keeps y >= 0; phi 0..180° keeps z >= 0.)
        const skin = (inset: number) =>
            new THREE.SphereGeometry(1, 32, 14, 0, Math.PI, 0, Math.PI / 2).scale(
                a - inset,
                b - inset,
                p - inset,
            );
        const inner = skin(t).toNonIndexed();
        // Seen from inside: turn its faces round.
        for (const name of ['position', 'normal', 'uv']) {
            const attribute = inner.getAttribute(name) as THREE.BufferAttribute;
            const { array, itemSize } = attribute;
            for (let v = 0; v < attribute.count; v += 3)
                for (let i = 0; i < itemSize; i += 1) {
                    const second = (v + 1) * itemSize + i;
                    const third = (v + 2) * itemSize + i;
                    [array[second], array[third]] = [array[third], array[second]];
                }
            if (name === 'normal') for (let i = 0; i < array.length; i += 1) array[i] = -array[i];
        }
        const lip = profile(halfRing(a, p, t), 0.03, 0.015);
        return [skin(0), inner, lip, plate(halfRing(a + rim, h, rim + t), 0.05, 0, 24)].map((g) =>
            g.translate(0, -h / 2, 0),
        );
    },

    // Standing on its plate, wheel out: a rubber tyre on a steel hub, on an axle through a pressed
    // fork. A swivel caster's fork turns on a ball race under the plate and trails its wheel; a
    // fixed one's comes straight off the plate.
    caster: (m) => {
        const wheel = num(m, 'wheel', 2);
        const height = num(m, 'height', wheel * 1.3);
        const top = num(m, 'plate', wheel * 1.25);
        const swivel = m.swivel === true;
        const tread = wheel * 0.3;
        const axleZ = height - wheel / 2;
        const x = swivel ? wheel * 0.28 : 0;
        const plateT = 0.12;
        const steel = 0.09;

        // A stem is out of sight up the leg: only the washer it sits on shows.
        const stem = num(m, 'stem', 0) > 0;
        const across = top * 0.8;
        const parts: THREE.BufferGeometry[] = [];
        if (stem) {
            parts.push(cyl(wheel * 0.2, plateT, 'z', 0, 0, plateT / 2, 32));
        } else {
            const mount = roundedRect(-top / 2, -across / 2, top / 2, across / 2, 0.18);
            const bolt = Math.min(0.2, top * 0.065);
            parts.push(plate(mount, plateT));
            for (const sx of [-1, 1])
                for (const sy of [-1, 1])
                    parts.push(
                        hex(bolt, 0.1, sx * (top / 2 - 0.32), sy * (across / 2 - 0.32), plateT + 0.05),
                    );
        }

        // The gap between plate and tyre holds the race and the fork's crown.
        const gap = height - wheel;
        const race = stem ? wheel * 0.24 : Math.min(top * 0.3, across / 2 - 0.55);
        const crown = swivel ? plateT + (gap - plateT) * 0.62 : plateT;
        if (swivel) {
            const step = (crown - plateT) / 2;
            parts.push(cyl(race, step, 'z', 0, 0, plateT + step / 2, 32));
            parts.push(cyl(race * 0.86, step, 'z', 0, 0, plateT + step * 1.5, 32));
            parts.push(hex(race * 0.35, 0.08, 0, 0, crown + steel + 0.04));
        }
        const half = tread / 2 + 0.06; // inside of each cheek
        const shoulder = swivel ? race : wheel * 0.3;
        parts.push(plate(roundedRect(-shoulder, -half - steel, shoulder, half + steel, 0.08), steel, crown));
        // Each cheek tapers from the crown to a round boss at the axle.
        const boss = Math.max(0.2, wheel * 0.12);
        const cheek = new THREE.Shape();
        cheek.moveTo(-shoulder, crown);
        cheek.lineTo(shoulder, crown);
        cheek.lineTo(Math.max(shoulder, x + boss), crown + steel);
        cheek.lineTo(x + boss, axleZ);
        cheek.absarc(x, axleZ, boss, 0, Math.PI, false);
        cheek.lineTo(-shoulder, crown + steel);
        cheek.closePath();
        for (const side of [-1, 1]) {
            parts.push(profile(cheek, steel, side * (half + steel / 2)));
            parts.push(hex(boss * 0.62, 0.09, x, side * (half + steel + 0.045), axleZ, 'y'));
        }
        parts.push(cyl(boss * 0.4, 2 * half, 'y', x, 0, axleZ, 12));

        // The tyre is turned: flat on the floor, its shoulders rounded, down to the hub's rim.
        const R = wheel / 2;
        const rim = R * 0.68;
        const w = tread / 2;
        const round = tread * 0.22;
        const arc = [0, 0.25, 0.5, 0.75, 1].map((f) => (f * Math.PI) / 2);
        const tyre = new THREE.LatheGeometry(
            [
                new THREE.Vector2(rim, -w),
                ...arc.map(
                    (q) =>
                        new THREE.Vector2(R - round + round * Math.sin(q), -w + round - round * Math.cos(q)),
                ),
                ...arc.map(
                    (q) =>
                        new THREE.Vector2(R - round + round * Math.cos(q), w - round + round * Math.sin(q)),
                ),
                new THREE.Vector2(rim, w),
                new THREE.Vector2(rim, -w),
            ],
            40,
        ).translate(x, 0, axleZ);
        parts.push(...made('rubber', tyre));
        parts.push(cyl(rim, tread * 0.8, 'y', x, 0, axleZ, 32));
        parts.push(cyl(boss * 1.1, 2 * half - 0.02, 'y', x, 0, axleZ, 20));

        if (m.brake === true) {
            // A pedal behind the wheel, pivoting between the cheeks, its tread bent down to step on.
            const px = x + R * 0.72;
            const pz = Math.max(crown + 0.14, axleZ - R * 0.95);
            const reach = R * 0.62;
            const pedal = box(reach, tread + 0.2, 0.09)
                .rotateY(0.32)
                .translate(px + reach / 2, 0, pz + 0.1);
            const link = new THREE.Shape();
            link.moveTo(x, crown + steel);
            link.lineTo(px + 0.2, pz);
            link.lineTo(px + 0.2, pz + 0.2);
            link.lineTo(x, crown + steel + 0.3);
            link.closePath();
            for (const side of [-1, 1]) parts.push(profile(link, 0.06, side * (half + steel + 0.03)));
            parts.push(...made('rubber', pedal));
        }
        return parts;
    },

    // One strip of steel bent square, ends rounded, two screws a leg.
    cornerBracket: (m) => {
        const leg = num(m, 'leg', 2);
        const w = num(m, 'width', 0.75);
        const t = num(m, 'thickness', PLATE);
        const r = w * 0.3;
        const strip = new THREE.Shape();
        strip.moveTo(0, -w / 2);
        strip.lineTo(leg - r, -w / 2);
        strip.quadraticCurveTo(leg, -w / 2, leg, -w / 2 + r);
        strip.lineTo(leg, w / 2 - r);
        strip.quadraticCurveTo(leg, w / 2, leg - r, w / 2);
        strip.lineTo(0, w / 2);
        strip.closePath();
        const at = [0.42, 0.82].map((f) => leg * f);
        // The upright leg is the same strip turned about the bend: its x runs up Z.
        const upright = plate(strip, t).applyMatrix4(
            new THREE.Matrix4().makeBasis(
                new THREE.Vector3(0, 0, 1),
                new THREE.Vector3(0, -1, 0),
                new THREE.Vector3(1, 0, 0),
            ),
        );
        const head = Math.min(0.13, w * 0.19);
        return [
            plate(strip, t),
            upright,
            ...at.map((d) => flatHead(d, 0, t, 'z', head)),
            ...at.map((d) => flatHead(t, 0, d, 'x', head)),
        ];
    },

    // A mending plate: rounded ends, and screws in pairs either side of the joint.
    flatPlate: (m) => {
        const l = num(m, 'length', 2);
        const w = num(m, 'width', 0.75);
        const t = num(m, 'thickness', PLATE);
        const pairs = l < 2.5 ? [0.32] : [0.18, 0.38];
        return [
            plate(roundedRect(-l / 2, -w / 2, l / 2, w / 2, w * 0.35), t),
            ...pairs.flatMap((f) =>
                [-1, 1].map((side) => flatHead(side * f * l, 0, t, 'z', Math.min(0.14, w * 0.19))),
            ),
        ];
    },

    // Two discs in one: the larger screwed down into the apron, the smaller up into the top.
    figureEight: (m) => {
        const l = num(m, 'length', 1.3125);
        const R = num(m, 'width', 0.75) / 2;
        const r = num(m, 'smallEnd', 0.625) / 2;
        const t = num(m, 'thickness', 0.125);
        const x0 = -l / 2 + R;
        const x1 = l / 2 - r;
        // Where the two circles cross, seen from each centre.
        const d = x1 - x0;
        const a = Math.acos(Math.min(1, (d * d + R * R - r * r) / (2 * d * R)));
        const b = Math.acos(Math.min(1, (d * d + r * r - R * R) / (2 * d * r)));
        const s = new THREE.Shape();
        s.absarc(x0, 0, R, a, 2 * Math.PI - a, false);
        s.absarc(x1, 0, r, Math.PI + b, 3 * Math.PI - b, false);
        s.closePath();
        s.holes.push(circle(x1, 0, 0.1));
        return [plate(s, t, 0, 32), flatHead(x0, 0, t, 'z', 0.15)];
    },

    // A flange screwed under the table with a raised pad, tilted to splay the leg, and the
    // threaded socket its hanger bolt turns into.
    legPlate: (m) => {
        const l = num(m, 'length', 2.5);
        const w = num(m, 'width', 2.5);
        const t = num(m, 'thickness', 0.1);
        const tilt = (num(m, 'angle', 11) * Math.PI) / 180;
        const pad = Math.min(l, w) * 0.54;
        const rise = pad * Math.sin(tilt);
        // The pad rises from the flange along its -X edge, a wedge with its top at the angle.
        const wedge = new THREE.Shape();
        wedge.moveTo(-pad / 2, t);
        wedge.lineTo(pad / 2, t);
        wedge.lineTo(pad / 2, t + rise + 0.04);
        wedge.lineTo(-pad / 2, t + 0.04);
        wedge.closePath();
        const tilted = (g: THREE.BufferGeometry) => g.rotateY(-tilt).translate(0, 0, t + 0.04 + rise / 2);
        const collar = tilted(new THREE.TorusGeometry(0.21, 0.05, 10, 28));
        const socket = tilted(cyl(0.17, 0.02, 'z', 0, 0, 0.01, 24));
        const inset = 0.32;
        return [
            plate(roundedRect(-l / 2, -w / 2, l / 2, w / 2, 0.3), t),
            profile(wedge, pad),
            collar,
            ...made('rubber', socket), // the dark of the threaded hole
            ...[-1, 1].flatMap((sx) =>
                [-1, 1].map((sy) => flatHead(sx * (l / 2 - inset), sy * (w / 2 - inset), t, 'z', 0.14)),
            ),
        ];
    },

    // A shallow channel, its face slotted every half inch for the shelf clips.
    shelfStandard: (m) => {
        const l = num(m, 'length', 24);
        const w = num(m, 'width', 0.625);
        const t = num(m, 'thickness', 0.1875);
        const steel = 0.04;
        const face = new THREE.Shape();
        face.moveTo(-l / 2, -w / 2);
        face.lineTo(l / 2, -w / 2);
        face.lineTo(l / 2, w / 2);
        face.lineTo(-l / 2, w / 2);
        face.closePath();
        const slots = Math.floor((l - 0.5) / 0.5);
        for (let i = 0; i < slots; i += 1) {
            const x = (i - (slots - 1) / 2) * 0.5;
            face.holes.push(slotPath(x, 0, w * 0.55, 0.1));
        }
        // Screwed between slots, near each end and about every 8".
        const spans = Math.max(1, Math.round((l - 2) / 8));
        const first = ((slots - 1) / 2) * 0.5 - 0.75;
        const screws = Array.from({ length: spans + 1 }, (_, i) => {
            const x = -first + (2 * first * i) / spans;
            const slot = x / 0.5 + (slots - 1) / 2;
            return (Math.floor(slot) + 0.5 - (slots - 1) / 2) * 0.5;
        });
        return [
            plate(face, steel, t - steel),
            box(l, steel, t, 0, -w / 2 + steel / 2, t / 2),
            box(l, steel, t, 0, w / 2 - steel / 2, t / 2),
            ...screws.map((x) => flatHead(x, 0, t, 'z', 0.11)),
        ];
    },

    // Shot across the joint: the plate with its bolt from the -X end, the keeper it slides into in
    // the last quarter (+X), on the other part.
    barrelBolt: (m) => {
        const l = num(m, 'length', 3);
        const w = num(m, 'width', 1.1);
        const p = num(m, 'projection', 0.55);
        const r = (p - PLATE - 0.1) / 2; // the guides over it stand out to `projection`
        const z = PLATE + r + 0.03;
        const wide = l * 0.72;
        const keeper = l * 0.2;
        /** A strap pressed up over the bolt, its feet on the plate. */
        const guide = (x: number, long: number) => {
            const outer = r + 0.07;
            const strap = new THREE.Shape();
            strap.absarc(0, z, outer, 0, Math.PI, false);
            strap.lineTo(-outer, PLATE);
            strap.lineTo(-r - 0.01, PLATE);
            strap.lineTo(-r - 0.01, z);
            strap.absarc(0, z, r + 0.01, Math.PI, 0, true);
            strap.lineTo(r + 0.01, PLATE);
            strap.lineTo(outer, PLATE);
            strap.closePath();
            return profile(strap, long)
                .rotateZ(Math.PI / 2)
                .translate(x, 0, 0);
        };
        const head = Math.min(0.11, w * 0.1);
        const corners = [-l / 2 + 0.22, -l / 2 + wide - 0.22].flatMap((x) =>
            [-1, 1].map((side) => flatHead(x, side * (w / 2 - 0.18), PLATE, 'z', head)),
        );
        const knobX = -l / 2 + wide * 0.42;
        return [
            plate(roundedRect(-l / 2, -w / 2, -l / 2 + wide, w / 2, 0.08)),
            guide(-l / 2 + wide * 0.16, 0.26),
            guide(-l / 2 + wide * 0.84, 0.26),
            cyl(r, l * 0.9, 'x', -l * 0.04, 0, z, 20),
            ball(r, l * 0.41, 0, z),
            // The knob the bolt is slid by, leaning over as it does when the bolt is locked.
            cyl(r * 0.5, w * 0.24, 'y', knobX, w * 0.2, z, 12),
            ball(r * 0.95, knobX, w * 0.34, z),
            plate(roundedRect(l / 2 - keeper, -w / 2, l / 2, w / 2, 0.08)),
            guide(l / 2 - keeper / 2, 0.2),
            ...[-1, 1].map((side) => flatHead(l / 2 - keeper / 2, side * (w / 2 - 0.16), PLATE, 'z', head)),
            ...corners,
        ];
    },

    // Closed over its staple: the leaf screwed on at the -X end, the slotted strap across the joint
    // and the staple through it in the last quarter (+X), on the other part.
    hasp: (m) => {
        const l = num(m, 'length', 3);
        const w = num(m, 'width', 1.25);
        const p = num(m, 'projection', 0.35);
        const k = 0.09; // the knuckle's radius
        const hinge = -l * 0.2;
        const x0 = hinge + 0.02;
        const strapW = w * 0.62;
        const stapleX = l * 0.32;
        const strap = new THREE.Shape();
        strap.moveTo(x0, -w * 0.42);
        strap.lineTo(hinge + l * 0.14, -strapW / 2);
        strap.lineTo(l / 2 - strapW / 2, -strapW / 2);
        strap.absarc(l / 2 - strapW / 2, 0, strapW / 2, -Math.PI / 2, Math.PI / 2, false);
        strap.lineTo(hinge + l * 0.14, strapW / 2);
        strap.lineTo(x0, w * 0.42);
        strap.closePath();
        strap.holes.push(slotPath(stapleX, 0, strapW * 0.72, 0.18));
        const ring = (from: number, to: number) => cyl(k, to - from, 'y', hinge, (from + to) / 2, k, 16);
        const third = w / 3;
        return [
            plate(roundedRect(-l / 2, -w / 2, hinge - 0.02, w / 2, 0.08)),
            ...[-1, 1].map((side) => flatHead((-l / 2 + hinge) / 2, side * w * 0.3, PLATE, 'z', 0.12)),
            ring(-w / 2, -w / 2 + third - 0.01),
            ring(-third / 2, third / 2),
            ring(w / 2 - third + 0.01, w / 2),
            plate(strap, PLATE * 0.8, PLATE + 0.01),
            plate(roundedRect(stapleX - 0.2, -w * 0.46, stapleX + 0.2, w * 0.46, 0.08), PLATE),
            staple(stapleX, strapW * 0.24, p, 0.055),
        ];
    },

    // A magnet between two steel poles in a plastic body, screwed on through an ear at each end.
    // The poles face -Y, toward the closed door.
    magneticCatch: (m) => {
        const l = num(m, 'length', 1.8);
        const w = num(m, 'width', 0.6);
        const p = num(m, 'projection', 0.55);
        const body = l * 0.6;
        const ears = roundedRect(-l / 2, -w * 0.3, l / 2, w * 0.3, w * 0.28);
        const pole = (z: number) => box(body * 0.86, w - 0.02, 0.07, 0, -0.01, z);
        return [
            ...made(
                'white',
                plate(ears, 0.12),
                box(body, w - 0.06, p * 0.24, 0, 0.03, p * 0.12),
                box(body, w - 0.06, p * 0.24, 0, 0.03, p * 0.88),
                box(body * 0.94, w - 0.14, p * 0.6, 0, 0.05, p * 0.5),
            ),
            pole(p * 0.3),
            pole(p * 0.7),
            ...[-1, 1].map((side) => flatHead(side * (body / 2 + (l - body) / 4), 0, 0.12, 'z', 0.12)),
        ];
    },

    // Two sprung arms on a plate, each with a nylon roller, that part for the door's spear.
    rollerCatch: (m) => {
        const l = num(m, 'length', 1.4);
        const w = num(m, 'width', 0.75);
        const p = num(m, 'projection', 0.6);
        const r = p * 0.24;
        const x = r + 0.05; // rollers a spear's neck apart
        const z = p - r;
        const parts = [plate(roundedRect(-l / 2, -w / 2, l / 2, w / 2, 0.1), 0.06)];
        for (const side of [-1, 1]) {
            const arm = new THREE.Shape();
            arm.moveTo(side * (x + r + 0.1), 0.06);
            arm.lineTo(side * (x + r + 0.15), 0.06);
            arm.lineTo(side * (x + r + 0.05), z);
            arm.lineTo(side * (x + 0.05), z + r * 0.75);
            arm.lineTo(side * x, z + r * 0.7);
            arm.lineTo(side * (x + r), z - 0.02);
            arm.closePath();
            for (const y of [-1, 1]) parts.push(profile(arm, 0.05, y * w * 0.3));
            parts.push(cyl(r * 0.3, w * 0.66, 'y', side * x, 0, z, 10));
            parts.push(...made('white', cyl(r, w * 0.52, 'y', side * x, 0, z, 20)));
            parts.push(flatHead(side * (l / 2 - 0.16), 0, 0.06, 'z', 0.09));
        }
        return parts;
    },

    // Down on its lid. A friction support is two flat arms on a stiff knuckle; `piston` is a
    // damped strut, a rod sliding in a tube; `chain` is links. Each ends in a bracket for two
    // screws, one on the lid and one on the side.
    lidStay: (m) => {
        const l = num(m, 'length', 9);
        const w = num(m, 'width', 0.9);
        const p = num(m, 'projection', 0.7);
        if (m.chain === true) {
            const wire = w * 0.12;
            const eye = w * 1.2;
            const pitch = w * 1.35;
            const run = l - 1.4 * eye;
            const count = Math.max(2, Math.round(run / pitch));
            const step = run / count;
            const half = step / 2 + wire * 1.3;
            const parts: THREE.BufferGeometry[] = [];
            for (let i = 0; i < count; i += 1) {
                const flat = i % 2 === 0;
                // Every other link stands on edge through its neighbours.
                const across = (flat ? w / 2 : p / 2) - wire;
                const link = new THREE.TorusGeometry(1, 1, 6, 16);
                const position = link.getAttribute('position');
                for (let v = 0; v < position.count; v += 1) {
                    const u = Math.floor(v % 17) * ((Math.PI * 2) / 16);
                    const q = Math.floor(v / 17) * ((Math.PI * 2) / 6);
                    const out = wire * Math.cos(q);
                    position.setXYZ(
                        v,
                        Math.cos(u) * (half - wire + out),
                        Math.sin(u) * (across + out),
                        wire * Math.sin(q),
                    );
                }
                link.computeVertexNormals();
                if (!flat) link.rotateX(Math.PI / 2);
                parts.push(link.translate(-run / 2 + step * (i + 0.5), 0, p / 2));
            }
            for (const side of [-1, 1]) {
                const x = side * (l / 2 - eye * 0.4);
                parts.push(plate(roundedRect(x - eye * 0.4, -w / 2, x + eye * 0.4, w / 2, w * 0.3), 0.05));
                parts.push(flatHead(x, 0, 0.05, 'z', w * 0.36));
                parts.push(cyl(wire * 1.4, p / 2, 'z', side * (run / 2), 0, p / 4, 10));
            }
            return parts;
        }

        const foot = Math.min(1.3, l * 0.18);
        const pivot = l / 2 - foot / 2;
        const feet = [-1, 1].flatMap((side) => [
            plate(roundedRect(side * pivot - foot / 2, -w / 2, side * pivot + foot / 2, w / 2, w * 0.25)),
            ...[-1, 1].map((end) => flatHead(side * pivot + end * foot * 0.32, 0, PLATE, 'z', w * 0.14)),
        ]);
        if (m.piston === true) {
            const r = Math.min(w, p) * 0.24;
            const z = p - r * 1.03;
            const seam = l * 0.12;
            return [
                ...feet,
                ...[-1, 1].flatMap((side) => [
                    cyl(r * 0.45, z, 'z', side * pivot, 0, z / 2, 12),
                    ball(r * 0.85, side * pivot, 0, z),
                ]),
                ...made('rubber', cyl(r, pivot + seam - 0.2, 'x', (seam - pivot + 0.2) / 2, 0, z, 24)),
                cyl(r * 1.03, 0.12, 'x', seam, 0, z, 24),
                cyl(r * 0.42, pivot - seam, 'x', (pivot + seam) / 2, 0, z, 14),
            ];
        }
        // The arms meet a little off the line between the feet, as they do short of straight.
        const arm = w * 0.3;
        const drop = w / 2 - arm / 2 - 0.06;
        const t = p * 0.18;
        const strap = (from: [number, number], to: [number, number], z: number) => {
            const long = Math.hypot(to[0] - from[0], to[1] - from[1]);
            return plate(
                roundedRect(-long / 2 - arm / 2, -arm / 2, long / 2 + arm / 2, arm / 2, arm * 0.49),
                t,
                z,
            )
                .rotateZ(Math.atan2(to[1] - from[1], to[0] - from[0]))
                .translate((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, 0);
        };
        const low = p - 0.06 - 2 * t;
        return [
            ...feet,
            strap([-pivot, 0], [0, -drop], low),
            strap([0, -drop], [pivot, 0], low + t),
            cyl(arm * 0.34, low + t + 0.04, 'z', -pivot, 0, (low + t + 0.04) / 2, 14),
            cyl(arm * 0.34, p - 0.02, 'z', pivot, 0, (p - 0.02) / 2, 14),
            // The knuckle that grips, with the screw that sets how hard.
            cyl(arm * 0.62, 2 * t + 0.04, 'z', 0, -drop + 0.02, low + t, 20),
            hex(arm * 0.34, 0.04, 0, -drop + 0.02, p - 0.02),
        ];
    },

    chestHandle: (m) => {
        const w = num(m, 'width', 4);
        const h = num(m, 'height', 2.2);
        const p = num(m, 'projection', 1);
        const r = 0.11;
        const x = w * 0.34;
        const y = h * 0.22;
        const out = p - r;
        // The bail hangs from its two lugs, its grip bowed out where the hand goes round it.
        const bail = rod(
            [
                [-x, y, PLATE + 0.16],
                [-x, -h * 0.02, out * 0.72],
                [-x * 0.72, -h * 0.26, out * 0.96],
                [0, -h * 0.32, out],
                [x * 0.72, -h * 0.26, out * 0.96],
                [x, -h * 0.02, out * 0.72],
                [x, y, PLATE + 0.16],
            ],
            r,
            48,
        );
        const lug = (at: number) => cyl(0.17, 0.42, 'x', at, y, PLATE + 0.16, 20);
        return [
            plate(roundedRect(-w / 2, -h / 2, w / 2, h / 2, 0.2)),
            bail,
            lug(-x),
            lug(x),
            ...[-1, 1].flatMap((sx) =>
                [-1, 1].map((sy) => flatHead(sx * (w / 2 - 0.24), sy * (h / 2 - 0.24), PLATE, 'z', 0.13)),
            ),
        ];
    },

    // A block screwed on at each end, with the handle's rope through the hole in its middle.
    ropeCleat: (m) => {
        const l = num(m, 'length', 3);
        const w = num(m, 'width', 1);
        const p = num(m, 'projection', 0.75);
        const r = p * 0.27;
        const ear = p * 0.42;
        const hump = l * 0.27;
        const body = new THREE.Shape();
        body.moveTo(-l / 2, 0);
        body.lineTo(l / 2, 0);
        body.lineTo(l / 2, ear * 0.7);
        body.quadraticCurveTo(l / 2, ear, l / 2 - ear * 0.3, ear);
        body.lineTo(hump, ear);
        body.quadraticCurveTo(hump * 0.7, p, 0, p);
        body.quadraticCurveTo(-hump * 0.7, p, -hump, ear);
        body.lineTo(-l / 2 + ear * 0.3, ear);
        body.quadraticCurveTo(-l / 2, ear, -l / 2, ear * 0.7);
        body.closePath();
        body.holes.push(circle(0, p * 0.45, r));
        // A knot below keeps the rope from pulling through; above, it goes off to make the handle.
        return [
            profile(body, w * 0.8),
            ...made(
                'rope',
                cyl(r * 0.94, w * 0.96, 'y', 0, 0.01 * w, p * 0.45, 16),
                new THREE.SphereGeometry(r * 1.45, 16, 12)
                    .scale(1, 0.55, 1)
                    .translate(0, -w / 2 + r * 1.45 * 0.55, p * 0.45),
            ),
            ...[-1, 1].map((side) => flatHead(side * l * 0.385, 0, ear, 'z', 0.13)),
        ];
    },

    // +X is up. A coat hook's prongs sweep out and up from its plate to a ball that is kind to
    // cloth; a double has a long one above for hats and a short one below. `screwIn` is a bent
    // wire with its own thread and a collar against the wood.
    hook: (m) => {
        const h = num(m, 'height', 3.2);
        const w = num(m, 'width', 0.9);
        const p = num(m, 'projection', 1.9);
        if (m.screwIn === true) {
            const r = w * 0.2;
            const low = -h / 2 + r;
            const out = p - r;
            return [
                cyl(w / 2, 0.08, 'z', h * 0.22, 0, 0.04, 20),
                rod(
                    [
                        [h * 0.22, 0, 0],
                        [h * 0.22, 0, p * 0.2],
                        [h * 0.08, 0, p * 0.34],
                        [low * 0.72, 0, p * 0.42],
                        [low, 0, p * 0.68],
                        [low * 0.6, 0, out * 0.98],
                        [0, 0, out],
                        [h / 2 - r, 0, out],
                    ],
                    r,
                    48,
                ),
                ball(r, h / 2 - r, 0, out),
            ];
        }
        const thick = 0.12;
        const r = Math.min(w, 0.9) * 0.17;
        const tip = r * 1.6;
        /** A prong from `from` up the plate, dipping, then out to `reach` and up to `to`. */
        const prong = (from: number, to: number, reach: number) => {
            const out = reach - tip;
            const dip = from - (to - from) * 0.22;
            return [
                rod(
                    [
                        [from, 0, thick * 0.5],
                        [(from + dip) / 2, 0, out * 0.3],
                        [dip, 0, out * 0.62],
                        [(dip + to) / 2, 0, out * 0.93],
                        [to, 0, out],
                    ],
                    r,
                ),
                ball(tip, to, 0, out),
                // The boss where it grows out of the plate.
                cyl(r * 1.5, 0.08, 'z', from, 0, thick + 0.03, 20),
            ];
        };
        const parts = [plate(roundedRect(-h / 2, -w / 2, h / 2, w / 2, w * 0.45), thick)];
        const top = h / 2 - tip;
        if (m.double === true) {
            parts.push(...prong(h * 0.14, top, p), ...prong(-h * 0.3, -h * 0.13, p * 0.5));
        } else {
            parts.push(...prong(-h * 0.16, h * 0.26, p));
        }
        const head = Math.min(0.13, w * 0.16);
        parts.push(flatHead(h / 2 - w * 0.24, 0, thick, 'z', head));
        parts.push(flatHead(-h / 2 + w * 0.24, 0, thick, 'z', head));
        return parts;
    },
};
