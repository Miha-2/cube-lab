import { playSound } from "../Sound.ts";
import { quat, vec3 } from "gl-matrix";
import { BoxCollider } from "../components/BoxCollider.ts";
import { Lever } from "../components/Lever.ts";
import { SignalState } from "../components/SignalState.ts";
import { Transform } from "../components/Transform.ts";
import { getStructureVersion, type Entity } from "../Entity.ts";
import type { Scene } from "../Scene.ts";
import { getBoxHitDistance, getWorldBoxBounds } from "./BoxCollisionSystem.ts";
import { getHeldCubeCollider } from "./CubeCarrySystem.ts";
import { setSignalActive } from "./SignalSystem.ts";

const targets = new WeakMap<Scene, Transform>();
export function getLeverInteractionTarget(scene: Scene) { return targets.get(scene); }

function isLatched(signal: SignalState) {
    return signal.active && (signal.id === "R04_FreestandingLever" || signal.id === "R09_WallLever");
}

type LeverHousing = { version: number; boxes: Map<Entity, Transform[]> };
const housings = new WeakMap<Scene, LeverHousing>();

// Physics boxes whose Blender proxy sits directly under each lever's root, found once per map change.
function getLeverHousings(scene: Scene) {
    const version = getStructureVersion();
    const cached = housings.get(scene);
    if (cached?.version === version) return cached.boxes;
    const owners = new Map<Transform, Entity | null>();
    for (const entity of scene.getEntitiesByComponent(Transform)) owners.set(entity.getComponent(Transform)!, entity.parent);
    const boxes = new Map<Entity, Transform[]>();
    for (const entity of scene.getEntitiesByComponent(Lever)) {
        const root = entity.parent;
        boxes.set(entity, scene.getEntitiesByComponent(BoxCollider)
            .filter(box => {
                const source = box.getComponent(BoxCollider)!.source;
                return root && source && owners.get(source) === root;
            })
            .map(box => box.getComponent(Transform)!));
    }
    housings.set(scene, { version, boxes });
    return boxes;
}

export function updateLever(scene: Scene, camera: Transform, interact: boolean) {
    targets.delete(scene);
    if (getHeldCubeCollider(scene)) return;
    const forward = vec3.normalize(vec3.create(), vec3.subtract(vec3.create(), camera.target, camera.location));
    const boxes = scene.getEntitiesByComponent(BoxCollider);
    const leverHousings = getLeverHousings(scene);
    let nearest = 3;
    let selected: SignalState | undefined;
    for (const entity of scene.getEntitiesByComponent(Lever)) {
        const signal = entity.parent?.getComponent(SignalState);
        if (!signal || signal.source || isLatched(signal)) continue;
        const lever = entity.getComponent(Lever)!;
        const handle = entity.getComponent(Transform)!;
        lever.offRotation ??= quat.clone(handle.rotation);
        // Use the lever's exported housing/base proxies for reach and the prompt.
        for (const transform of leverHousings.get(entity) ?? []) {
            const hit = getBoxHitDistance(camera.location, forward, getWorldBoxBounds(transform), nearest);
            if (hit === undefined || boxes.some(other => other.getComponent(Transform) !== transform &&
                getBoxHitDistance(camera.location, forward, getWorldBoxBounds(other.getComponent(Transform)!), hit) !== undefined)) continue;
            nearest = hit;
            selected = signal;
            targets.set(scene, transform);
        }
    }
    if (selected && interact) {
        setSignalActive(scene, selected.id, !selected.active);
        playSound(selected.active ? "leverOn" : "leverOff");
    }
    for (const entity of scene.getEntitiesByComponent(Lever)) {
        const signal = entity.parent?.getComponent(SignalState);
        const lever = entity.getComponent(Lever)!;
        if (!signal || !lever.offRotation) continue;
        const handle = entity.getComponent(Transform)!;
        // glTF converts this asset's Blender Y hinge to local Z (-35° to +35°).
        // Only rotate on a change so the lever does not dirty its transform every frame.
        if (lever.shownActive === signal.active) continue;
        lever.shownActive = signal.active;
        handle.rotation = quat.rotateZ(quat.create(), lever.offRotation, signal.active ? 70 * Math.PI / 180 : 0);
    }
    if (!selected || isLatched(selected)) return;
    if (selected.id === "R06_FreestandingLever") return selected.active ? "leverRight" : "leverLeft";
    return selected.active ? "leverOff" : "leverOn";
}
