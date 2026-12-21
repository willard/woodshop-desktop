/**
 * Screw heads face out of the wood: a lathe traced the wrong way winds every face inward, and the
 * head's top is culled from outside, leaving only the dark countersink ring round nothing.
 */
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { pocketScrewGeometry, woodScrewGeometry } from '@/engine/geometry/screwGeometry';

/** The geometric normal of every triangle lying flat in the head's top plane (y = 0). */
function headTopNormals(geometry: THREE.BufferGeometry): THREE.Vector3[] {
    const g = geometry.index === null ? geometry : geometry.toNonIndexed();
    const pos = g.getAttribute('position');
    const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const out: THREE.Vector3[] = [];
    for (let i = 0; i < pos.count; i += 3) {
        a.fromBufferAttribute(pos, i);
        b.fromBufferAttribute(pos, i + 1);
        c.fromBufferAttribute(pos, i + 2);
        if ([a, b, c].every((p) => Math.abs(p.y) < 1e-9)) {
            const n = b.clone().sub(a).cross(c.clone().sub(a));
            if (n.lengthSq() > 1e-18) out.push(n.normalize());
        }
    }
    return out;
}

describe('screw heads', () => {
    it.each([
        ['a wood screw', woodScrewGeometry(1.25, '#8')],
        ['a pocket screw', pocketScrewGeometry(1.25)],
    ])('%s: the top of the head faces out, away from the shank', (_, geometry) => {
        const normals = headTopNormals(geometry);
        expect(normals.length).toBeGreaterThan(0);
        // The shank runs down -Y from the head, so out of the wood is +Y.
        for (const n of normals) expect(n.y).toBeGreaterThan(0.99);
    });
});
