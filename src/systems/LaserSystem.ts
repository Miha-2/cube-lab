import { playSound } from "../Sound.ts";
import { vec3 } from "gl-matrix";
import { SignalState } from "../components/SignalState.ts";
import { Transform } from "../components/Transform.ts";
import type { GlTF } from "../parsers/GLTFData.ts";
import type { Scene } from "../Scene.ts";
import { getBoxHitDistance, getMeshBounds, type BoxBounds } from "./BoxCollisionSystem.ts";

// Local half-length stays constant while the beam transform shrinks at a hit.
export class LaserBeam {
    constructor(readonly halfLength: number) {}
}

type Laser = {
    transform: Transform;
    signal: SignalState;
    center: vec3;
    direction: vec3;
    start: vec3;
    length: number;
    scale: number;
    visible: number;
    contact: vec3;
    hitTime: number;
};
const lasers = new WeakMap<Scene, Laser[]>();

export function getLaserBeams(scene: Scene): readonly Laser[] {
    return lasers.get(scene) ?? [];
}

export function initializeLasers(scene: Scene, map: GlTF) {
    const beams: Laser[] = [];
    for (const node of map.nodes ?? []) {
        if (node.extras?.source_asset !== "LaserBeam" || !node.name) continue;
        const beam = scene.getEntityByName(node.name);
        const transform = beam?.getComponent(Transform);
        const bounds = beam && getMeshBounds(beam);
        if (!beam || !transform || !bounds) continue;
        const signal = beam.getComponent(SignalState) ?? new SignalState(node.name);
        beam.addComponent(signal);
        // The map's beams are centered on local X, pointing from emitter to receiver.
        const center = vec3.clone(transform.location);
        const direction = vec3.transformQuat(vec3.create(), [1, 0, 0], transform.rotation);
        const size = vec3.subtract(vec3.create(), bounds.max, bounds.min);
        const length = Math.max(size[0], size[2]);
        beam.addComponent(new LaserBeam(length / (2 * transform.scale[0])));
        const start = vec3.scaleAndAdd(vec3.create(), center, direction, -length / 2);
        beams.push({ transform, signal, center, direction, start, length, scale: transform.scale[0], visible: length,
            contact: vec3.create(), hitTime: 0 });
    }
    lasers.set(scene, beams);
}

export function updateLasers(scene: Scene, cubes: BoxBounds[], dt: number) {
    let changed = false;
    for (const beam of lasers.get(scene) ?? []) {
        const { transform, signal, center, direction, start, length, scale } = beam;
        let visible = length;
        for (const cube of cubes) {
            // A cube flush against the pillar can cover the beam's origin.
            if ([0, 1, 2].every(i => start[i] > cube.min[i] && start[i] < cube.max[i])) {
                visible = 0;
                break;
            }
            visible = getBoxHitDistance(start, direction, cube, visible) ?? visible;
        }
        const blocked = visible < length;
        if (signal.active !== blocked) playSound(blocked ? "interrupt" : "restore");
        beam.hitTime = blocked && signal.active ? beam.hitTime + dt : 0;
        signal.active = blocked;
        if (blocked) vec3.scaleAndAdd(beam.contact, start, direction, visible);
        if (visible === beam.visible) continue;
        beam.visible = visible;
        transform.scale = [scale * visible / length, transform.scale[1], transform.scale[2]];
        transform.location = vec3.scaleAndAdd(vec3.create(), center, direction, (visible - length) / 2);
        changed = true;
    }
    return changed;
}
