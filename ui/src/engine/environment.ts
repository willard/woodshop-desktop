/**
 * The light the wood is seen in (Phase 8.8): a room for it and the hardware to reflect, and filmic tone
 * mapping so bright tops roll off gently instead of clipping to flat colour. Shared by the editor
 * (and so the 3D plan and the template pictures) and the build video, so they match.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

/**
 * How bright the room is, as a share of three's own. At full strength it washes the wood out; this
 * keeps the wood's colour and leaves metal the same contrast to reflect.
 */
const ROOM_BRIGHTNESS = 0.3;

/** Scales every light in the room: its lamp, and the panels that glow. */
function dim(room: THREE.Scene, share: number): void {
    room.traverse((o) => {
        if (o instanceof THREE.Light) o.intensity *= share;
        if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshLambertMaterial)
            o.material.emissiveIntensity *= share;
    });
}

/**
 * The room the scene reflects: three's RoomEnvironment (a softly lit studio box) baked into an
 * environment map for `scene.environment`. Metal needs a room with some contrast to reflect, or it
 * renders as flat grey; the wood picks up its soft light from every side.
 */
export function workshopEnvironmentMap(renderer: THREE.WebGLRenderer): THREE.Texture {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    dim(room, ROOM_BRIGHTNESS);
    const map = pmrem.fromScene(room, 0.04).texture;
    pmrem.dispose();
    room.dispose();
    return map;
}

/** Filmic tone mapping at the theme's exposure. */
export function applyFilmicLook(renderer: THREE.WebGLRenderer, exposure: number): void {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = exposure;
}
