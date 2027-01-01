import { LaserBeam } from "./LaserSystem.ts";
import { mat4 } from "gl-matrix";
import { Camera } from "../components/Camera.ts";
import { Transform } from "../components/Transform.ts";
import type { RenderState } from "../RenderState.ts";
import type { Scene } from "../Scene.ts";
import { Mesh } from "../components/Mesh.ts";
import type { Entity } from "../Entity.ts";
import { BasicMaterial } from "../data/Material.ts";
import { Skin } from "../components/Skin.ts";
import { SlidingDoor } from "../components/SlidingDoor.ts";
import { SignalIndicator } from "../components/SignalIndicator.ts";

const normalMatrix = mat4.create();
const inverseView = new Float32Array(16);
const cameraPosition = inverseView.subarray(12, 15);
const cameraData = new Float32Array(2 * 16 + 4);
const materialEffects = new Float32Array(5);
const uploadedTransforms = new WeakMap<GPUBuffer, mat4>();

export function _writeCameraBuffer(state: RenderState, entity: Entity, seconds = 0) {
    const camera = entity.getComponent(Camera);
    const transform = entity.getComponent(Transform);

    if (!camera) {
        return;
    }
    if (!transform) {
        console.warn("Error while writing buffers: Active camera does not have a transform! Ignoring...");
        return;
    }
    if (camera.cameraBuffer) {
        const viewMatrix = transform.viewMatrix;
        // The inverse view transforms the camera origin into world space.
        if (!viewMatrix || !mat4.invert(inverseView, viewMatrix)) return;
        cameraData.set(viewMatrix, 0);
        cameraData.set(camera.perspectiveProjection, 16);
        cameraData.set(cameraPosition, 32);
        cameraData[35] = seconds;
        state.device.queue.writeBuffer(camera.cameraBuffer, 0, cameraData);
    } else {
        console.warn("Camera buffer was not initialized! Ignoring...");
    }
}

export function _writeTransformBuffer(state: RenderState, entity: Entity) {
    const transform = entity.getComponent(Transform);
    if (!transform) {
        return;
    }

    const buffer = transform.uniformBuffer;
    if (buffer) {
        const modelMatrix = transform.worldMatrix;
        const uploaded = uploadedTransforms.get(buffer);
        if (uploaded && mat4.exactEquals(uploaded, modelMatrix)) return;

        if (mat4.invert(normalMatrix, modelMatrix)) {
            mat4.transpose(normalMatrix, normalMatrix);
        } else {
            mat4.identity(normalMatrix);
        }
        state.device.queue.writeBuffer(buffer, 0, modelMatrix);
        state.device.queue.writeBuffer(buffer, 64, normalMatrix);
        const beam = entity.getComponent(LaserBeam);
        if (beam && !uploaded) state.device.queue.writeBuffer(buffer, 144, new Float32Array([beam.halfLength]));
        const fadeFromZ = entity.getComponent(Mesh)?.fadeFromZ;
        if (!uploaded && fadeFromZ !== undefined) {
            state.device.queue.writeBuffer(buffer, 148, new Float32Array([fadeFromZ, 1]));
        }
        const panel = entity.getComponent(SlidingDoor);
        if (panel) state.device.queue.writeBuffer(buffer, 128, panel.clipPlane(transform.location[0]));
        if (uploaded) mat4.copy(uploaded, modelMatrix);
        else uploadedTransforms.set(buffer, mat4.clone(modelMatrix));
    } else {
        console.warn("Transform buffer was not initialized! Ignoring...");
    }
}

export function _writeMeshBuffers(state: RenderState, entity: Entity) {
    const mesh = entity.getComponent(Mesh);
    if (!mesh) {
        return;
    }

    for (const primitives of mesh.primitives.values()) {
        for (const primitive of primitives) {
            if (primitive.vertexBuffer) {
                state.device.queue.writeBuffer(primitive.vertexBuffer, 0, primitive.vertices);
            } else {
                console.warn("Vertex buffer not initialized!");
            }

        
            if (primitive.skinVertexBuffer) {
                state.device.queue.writeBuffer(primitive.skinVertexBuffer, 0, primitive.skinVertices);
            }
        }
    }

}

export function _writeSkinBuffer(state: RenderState, entity: Entity) {
    const skin = entity.getComponent(Skin);
    if (!skin) {
        return;
    }

    if (skin.jointMatricesBuffer) {
        state.device.queue.writeBuffer(skin.jointMatricesBuffer, 0, skin.jointMatrices);
    } else {
        console.warn("Joint matrix buffer not initialized!");
    }
}

export function _writeMaterialBuffer(state: RenderState, entity: Entity) {
    const mesh = entity.getComponent(Mesh);
    if (!mesh) {
        return;
    }

    const primitives = mesh.getPrimitivesByMaterial(BasicMaterial) ?? [];
    for (const primitive of primitives) {
        const material = primitive.material as BasicMaterial;
        if (!material.uniformBuffer) {
            console.warn("Material buffer not initialized!");
            continue;
        }

        state.device.queue.writeBuffer(material.uniformBuffer, 0, material.baseColor);
        materialEffects.set(material.emission);
        materialEffects[3] = material.environmentStrength;
        materialEffects[4] = Number(material.texturedEmission);
        state.device.queue.writeBuffer(material.uniformBuffer, 16, materialEffects);
    }
}

// The system that writes the data to the GPU buffers of the scene.
// Only camera buffers, transform buffers, and skin buffers are
// written by default.
// state: the render state
// scene: the current scene
export function updateBuffers(state: RenderState, scene: Scene, seconds = 0) {
    for (const entity of scene.getEntitiesByComponent(Mesh)) {
        const mesh = entity.getComponent(Mesh)!;
        if (mesh.verticesDirty) {
            _writeMeshBuffers(state, entity);
            mesh.verticesDirty = false;
        }
    }
    for (const entity of scene.getEntitiesByComponent(SignalIndicator)) {
        const indicator = entity.getComponent(SignalIndicator)!;
        if (indicator.dirty) {
            _writeMaterialBuffer(state, entity);
            indicator.dirty = false;
        }
    }
    for (const entity of scene.getEntitiesByComponent(Camera)) _writeCameraBuffer(state, entity, seconds);
    for (const entity of scene.getEntitiesByComponent(Transform)) _writeTransformBuffer(state, entity);
    for (const entity of scene.getEntitiesByComponent(Skin)) _writeSkinBuffer(state, entity);
}
