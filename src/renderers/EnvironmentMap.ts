import { mat4, vec3 } from "gl-matrix";
import type { RenderState } from "../RenderState.ts";

const faceSize = 128;
// WebGPU cube layers are ordered +X, -X, +Y, -Y, +Z, -Z.
const faces: { direction: vec3; up: vec3 }[] = [
    { direction: [1, 0, 0], up: [0, 1, 0] },
    { direction: [-1, 0, 0], up: [0, 1, 0] },
    { direction: [0, 1, 0], up: [0, 0, -1] },
    { direction: [0, -1, 0], up: [0, 0, 1] },
    { direction: [0, 0, 1], up: [0, 1, 0] },
    { direction: [0, 0, -1], up: [0, 1, 0] }
];

export type ReflectionProbe = { min: vec3; max: vec3 };

export function createEnvironmentMap(state: RenderState, probes: ReflectionProbe[]) {
    const texture = state.device.createTexture({
        label: 'Static room reflections',
        size: [faceSize, faceSize, faces.length * probes.length],
        format: state.bloom.format,
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
    });
    const bounds = state.device.createBuffer({
        label: 'Reflection room bounds',
        size: probes.length * 8 * Float32Array.BYTES_PER_ELEMENT,
        usage: GPUBufferUsage.STORAGE,
        mappedAtCreation: true
    });
    const data = new Float32Array(bounds.getMappedRange());
    // Each vec3 in the shader's RoomBounds struct starts on a 16-byte boundary.
    probes.forEach(({ min, max }, i) => {
        data.set(min, i * 8);
        data.set(max, i * 8 + 4);
    });
    bounds.unmap();
    return { texture, view: texture.createView({ dimension: 'cube-array' }), bounds, probes };
}

export function captureEnvironment(
    state: RenderState, environment: ReturnType<typeof createEnvironmentMap>, cameraBuffer: GPUBuffer,
    draw: (pass: GPURenderPassEncoder, projection: mat4, view: mat4) => void
) {
    const device = state.device;
    // Keep the sampled array empty until every room is captured to avoid recursive reflections.
    const size = [faceSize, faceSize, environment.texture.depthOrArrayLayers];
    const capture = device.createTexture({
        size,
        format: environment.texture.format,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC
    });
    const depth = device.createTexture({
        size: [faceSize, faceSize],
        format: state.sceneDepthTexture.texture.format,
        usage: GPUTextureUsage.RENDER_ATTACHMENT
    });
    const depthView = depth.createView();
    // The lit pipeline also writes emission. Only the scene color is kept for reflections.
    const emission = device.createTexture({
        size: [faceSize, faceSize],
        format: environment.texture.format,
        usage: GPUTextureUsage.RENDER_ATTACHMENT
    });
    const emissionView = emission.createView();
    const projection = mat4.perspectiveZO(mat4.create(), Math.PI / 2, 1, 0.05, 100);
    // Cube sampling uses the opposite horizontal axis to a right-handed lookAt view.
    projection[0] *= -1;
    const camera = new Float32Array(36);
    camera.set(projection, 16);
    camera[35] = 1;
    for (let layer = 0; layer < environment.texture.depthOrArrayLayers; layer++) {
        const { min, max } = environment.probes[Math.floor(layer / faces.length)];
        const position = vec3.lerp(vec3.create(), min, max, 0.5);
        const { direction, up } = faces[layer % faces.length];
        camera.set(position, 32);
        const target = vec3.add(vec3.create(), position, direction);
        const view = mat4.lookAt(mat4.create(), position, target, up);
        camera.set(view);
        device.queue.writeBuffer(cameraBuffer, 0, camera);
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginRenderPass({
            colorAttachments: [{
                view: capture.createView({ dimension: '2d', baseArrayLayer: layer, arrayLayerCount: 1 }),
                loadOp: 'clear', storeOp: 'store', clearValue: [0.003, 0.005, 0.009, 1]
            }, {
                view: emissionView, loadOp: 'clear', storeOp: 'discard'
            }],
            depthStencilAttachment: {
                view: depthView, depthLoadOp: 'clear', depthStoreOp: 'discard', depthClearValue: 1
            }
        });
        draw(pass, projection, view);
        pass.end();
        device.queue.submit([encoder.finish()]);
    }
    const encoder = device.createCommandEncoder();
    encoder.copyTextureToTexture({ texture: capture }, { texture: environment.texture }, size);
    device.queue.submit([encoder.finish()]);
    capture.destroy();
    emission.destroy();
    depth.destroy();
}

