import { mat4 } from "gl-matrix";
import { Transform } from "../components/Transform.ts";
import type { Entity } from "../Entity.ts";
import type { Scene } from "../Scene.ts";

let pass = 0;

// Returns whether the entity's world matrix changed during this pass.
function computeTransformForEntity(entity: Entity, transform: Transform): boolean {
    if (transform.worldPass === pass) return transform.worldChanged;

    // Here we assume that a parent without a transform does not have a parent with one.
    const parent = entity.parent;
    const parentTransform = parent?.getComponent(Transform) ?? null;
    const parentChanged = parent && parentTransform ? computeTransformForEntity(parent, parentTransform) : false;
    const changed = transform.isDirty || parentChanged || transform.worldParent !== parentTransform;

    if (changed) {
        if (parentTransform) {
            mat4.multiply(transform.worldMatrix, parentTransform.worldMatrix, transform.localMatrix);
        } else {
            mat4.copy(transform.worldMatrix, transform.localMatrix);
        }
        transform.worldParent = parentTransform;
    }
    transform.worldPass = pass;
    transform.worldChanged = changed;
    return changed;
}


// A system that computes all global transformations in the scene.
// Only transforms whose local matrix or ancestors changed are recomputed,
// so it is cheap to call several times per frame.
// scene: the scene
export function computeTransforms(scene: Scene) {
    pass++;
    for (const entity of scene.getEntitiesByComponent(Transform)) {
        computeTransformForEntity(entity, entity.getComponent(Transform)!);
    }
}
