import { Camera } from "../components/Camera.ts";
import { Transform } from "../components/Transform.ts";
import { mat4, vec3 } from "gl-matrix";
import { captureEnvironment, createEnvironmentMap } from "../renderers/EnvironmentMap.ts";
import { createReflectionScene, getRoomProbes } from "../MapReflections.ts";
import { _writeCameraBuffer } from "./BufferUpdateSystem.ts";
import { Mesh } from "../components/Mesh.ts";
import { BasicMaterial } from "../data/Material.ts";
import { LitRenderer } from "../renderers/LitRenderer.ts";
import type { RenderState } from "../RenderState.ts";
import type { Scene } from "../Scene.ts";


// A system that prepares the render state for rendering.
// Prepares textures and renderers.
// state: render state
// scene: current scene
export async function prepareRendering(state: RenderState, scene: Scene) {
    console.log("Preparing textures...");

    for (const entity of scene.entities) {
        const mesh = entity.getComponent(Mesh);
        if (mesh) {
            const primitives = mesh.getPrimitivesByMaterial(BasicMaterial) ?? [];
            for (const primitive of primitives) {
                const material = primitive.material as BasicMaterial;
                const image = material.baseTexture;
                state.createImageTexture(image);
                // Normal components are linear data, not sRGB colours.
                if (material.normalTexture) state.createImageTexture(material.normalTexture, 'rgba8unorm');
            }
        }
    }


    console.log("Preparing renderers...");
    
    const camera = scene.getEntitiesByComponent(Camera)[0];
    const view = camera?.getComponent(Transform)?.viewMatrix;
    const cameraBuffer = camera?.getComponent(Camera)?.cameraBuffer;
    const inverseView = mat4.create();
    if (!cameraBuffer || !view || !mat4.invert(inverseView, view)) {
        throw Error("Environment capture requires a valid camera.");
    }
    const probes = getRoomProbes(scene);
    if (probes.length === 0) {
        const position = mat4.getTranslation(vec3.create(), inverseView);
        probes.push({ min: position, max: position });
    }
    const environment = createEnvironmentMap(state, probes);
    const renderer = new LitRenderer(
        scene,
        camera,
        state.sceneDepthTexture.texture.format,
        state.bloom.format,
        state,
        environment.view,
        environment.bounds
    );
    const reflectionScene = createReflectionScene(scene);
    // Initialise depth before the reflection probes sample the overhead light.
    const encoder = state.device.createCommandEncoder();
    renderer.shadows.render(encoder);
    state.device.queue.submit([encoder.finish()]);
    captureEnvironment(state, environment, cameraBuffer, (pass, projection, faceView) => {
        renderer.render(pass, reflectionScene, "hdr", projection, faceView);
    });
    _writeCameraBuffer(state, camera);
    state.litRenderer = renderer;
}
