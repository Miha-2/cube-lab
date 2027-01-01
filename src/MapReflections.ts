import { mat4, vec3 } from "gl-matrix";
import { Carryable } from "./components/Carryable.ts";
import { KeyframeAnimations } from "./components/KeyframeAnimation.ts";
import { Lever } from "./components/Lever.ts";
import { PressurePlate } from "./components/PressurePlate.ts";
import { ProceduralAnimation } from "./components/ProceduralAnimation.ts";
import { Skin } from "./components/Skin.ts";
import { SlidingDoor } from "./components/SlidingDoor.ts";
import { Transform } from "./components/Transform.ts";
import type { Entity } from "./Entity.ts";
import { Scene } from "./Scene.ts";
import type { ReflectionProbe } from "./renderers/EnvironmentMap.ts";

function excludeFromReflection(entity: Entity) {
    for (let node: Entity | null = entity; node; node = node.parent) {
        // Static probes cannot follow the gate or the covers hiding these digits.
        if (node.name === "R07_FenceGate" || node.name === "R05_GeneratorCodeSign__Digits" ||
            node.name === "R06_StorageAClue__Digit") return true;
        if (node.getComponent(Carryable) || node.getComponent(SlidingDoor) ||
            node.getComponent(Lever) || node.getComponent(PressurePlate) ||
            node.getComponent(KeyframeAnimations) || node.getComponent(ProceduralAnimation) ||
            node.getComponent(Skin)) return true;
    }
    return false;
}

// Share the original GPU resources across all capture passes, excluding moving subtrees.
export function createReflectionScene(scene: Scene) {
    const snapshot = new Scene();
    for (const entity of scene.entities) {
        if (!excludeFromReflection(entity)) snapshot.addEntity(entity);
    }
    return snapshot;
}

// Each main ceiling proxy spans the footprint of its room in the Blender map.
export function getRoomProbes(scene: Scene): ReflectionProbe[] {
    const probes: ReflectionProbe[] = [];
    for (const entity of scene.entities) {
        if (!/^COL_R\d+_(Main|Side)?Ceiling$/.test(entity.name ?? "")) continue;
        const matrix = entity.getComponent(Transform)?.worldMatrix;
        if (!matrix) continue;
        const [x, y, z] = mat4.getTranslation(vec3.create(), matrix);
        const [halfX, halfY, halfZ] = mat4.getScaling(vec3.create(), matrix);
        const addRoom = (left: number, right: number) => {
            probes.push({
                min: [left, 0, z - halfZ],
                max: [right, y - halfY, z + halfZ]
            });
        };

        // Two ceiling proxies each span a pair of rooms separated by a wall.
        const divider = entity.name === "COL_R01_Ceiling" ? "R01_Door01_ToLeverRoom"
            : entity.name === "COL_R09_Ceiling" ? "R09_DividerWall_49" : undefined;
        const split = divider && scene.getEntityByName(divider)?.getComponent(Transform)?.worldMatrix[12];
        if (typeof split === "number" && split > x - halfX && split < x + halfX) {
            addRoom(x - halfX, split);
            addRoom(split, x + halfX);
        } else {
            addRoom(x - halfX, x + halfX);
        }
    }
    return probes;
}
