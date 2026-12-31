import { quat, vec3 } from "gl-matrix";
import { BoxCollider } from "../components/BoxCollider.ts";
import { Lever } from "../components/Lever.ts";
import { SignalState } from "../components/SignalState.ts";
import { Transform } from "../components/Transform.ts";
import type { Scene } from "../Scene.ts";
import { getBoxHitDistance, getWorldBoxBounds } from "./BoxCollisionSystem.ts";
import { getHeldCubeCollider } from "./CubeCarrySystem.ts";
import { setSignalActive } from "./SignalSystem.ts";

const targets = new WeakMap<Scene, Transform>();
export function getLeverInteractionTarget(scene: Scene) { return targets.get(scene); }

export function updateLever(scene: Scene, camera: Transform, interact: boolean) {
    targets.delete(scene);
    if (getHeldCubeCollider(scene)) return;
    const forward = vec3.normalize(vec3.create(), vec3.subtract(vec3.create(), camera.target, camera.location));
    const boxes = scene.getEntitiesByComponent(BoxCollider);
    const owners = new Map(scene.entities.map(entity => [entity.getComponent(Transform), entity.parent]));
    let nearest = 3;
    let selected: SignalState | undefined;
    for (const entity of scene.getEntitiesByComponent(Lever)) {
        const signal = entity.parent?.getComponent(SignalState);
        if (!signal || signal.source) continue;
        // The Power bypass locks on permanently once used.
        if (signal.id === "R04_FreestandingLever" && signal.active) continue;
        const lever = entity.getComponent(Lever)!;
        const handle = entity.getComponent(Transform)!;
        lever.offRotation ??= quat.clone(handle.rotation);
        for (const box of boxes) {
            const source = box.getComponent(BoxCollider)!.source;
            // Use the lever's exported housing/base proxies for reach and the prompt.
            if (!source || owners.get(source) !== entity.parent) continue;
            const transform = box.getComponent(Transform)!;
            const hit = getBoxHitDistance(camera.location, forward, getWorldBoxBounds(transform), nearest);
            if (hit === undefined || boxes.some(other => other !== box &&
                getBoxHitDistance(camera.location, forward, getWorldBoxBounds(other.getComponent(Transform)!), hit) !== undefined)) continue;
            nearest = hit;
            selected = signal;
            targets.set(scene, transform);
        }
    }
    if (selected && interact) setSignalActive(scene, selected.id, !selected.active);
    for (const entity of scene.getEntitiesByComponent(Lever)) {
        const signal = entity.parent?.getComponent(SignalState);
        const lever = entity.getComponent(Lever)!;
        if (!signal || !lever.offRotation) continue;
        const handle = entity.getComponent(Transform)!;
        // glTF converts this asset's Blender Y hinge to local Z (-35° to +35°).
        handle.rotation = quat.rotateZ(quat.create(), lever.offRotation, signal.active ? 70 * Math.PI / 180 : 0);
    }
    if (!selected || (selected.id === "R04_FreestandingLever" && selected.active)) return;
    if (selected.id === "R06_FreestandingLever") return selected.active ? "leverRight" : "leverLeft";
    return selected.active ? "leverOff" : "leverOn";
}
