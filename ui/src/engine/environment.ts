/**
 * The light the wood is seen in (Phase 8.8): a warm workshop for it to reflect, and filmic tone
 * mapping so bright tops roll off gently instead of clipping to flat colour. Shared by the editor
 * (and so the 3D plan and the template pictures) and the build video, so they match.
 */
import * as THREE from 'three';

/**
 * A room made of a few glowing panels, to bake into an environment map: bright overhead, warm
 * from the left like a window, a cooler bounce from the right, dim behind and below. Faces turned
 * different ways pick up different light, so the parts of a piece read apart without outlines.
 */
export function workshopEnvironment(): THREE.Scene {
    const room = new THREE.Scene();
    room.background = new THREE.Color(0.2, 0.18, 0.16);
    const panel = (color: [number, number, number], size: [number, number], at: [number, number, number]) => {
        const mesh = new THREE.Mesh(
            new THREE.PlaneGeometry(size[0], size[1]),
            new THREE.MeshBasicMaterial({ color: new THREE.Color(...color), side: THREE.DoubleSide }),
        );
        mesh.position.set(...at);
        mesh.lookAt(0, 0, 0);
        room.add(mesh);
    };
    panel([1.7, 1.65, 1.55], [8, 8], [0, 6, 0.5]); // overhead
    panel([1.35, 1.02, 0.68], [5, 4], [-6, 2.4, 2.4]); // warm window, left front
    panel([0.36, 0.42, 0.5], [6, 4], [6, 2, -2]); // cool bounce, right back
    panel([0.12, 0.1, 0.08], [12, 12], [0, -4, 0]); // the floor, barely lit
    return room;
}

/** Bakes the workshop into an environment map for `scene.environment`. */
export function workshopEnvironmentMap(renderer: THREE.WebGLRenderer): THREE.Texture {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = workshopEnvironment();
    const map = pmrem.fromScene(room, 0.04).texture;
    pmrem.dispose();
    room.traverse((o) => {
        if (o instanceof THREE.Mesh) {
            o.geometry.dispose();
            (o.material as THREE.Material).dispose();
        }
    });
    return map;
}

/** Filmic tone mapping at the theme's exposure. */
export function applyFilmicLook(renderer: THREE.WebGLRenderer, exposure: number): void {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = exposure;
}
