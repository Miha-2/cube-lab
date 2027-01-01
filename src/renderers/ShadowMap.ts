import { mat4, vec3 } from "gl-matrix";
import { Carryable } from "../components/Carryable.ts";
import { Light, LightType } from "../components/Light.ts";
import { Mesh } from "../components/Mesh.ts";
import { Transform } from "../components/Transform.ts";
import { BasicMaterial } from "../data/Material.ts";
import type { Entity } from "../Entity.ts";
import type { Scene } from "../Scene.ts";

// The overhead fill is inside the lab. Only room props should occlude it,
// otherwise the building's roof would put every room in shadow.
export class ShadowMap {
    readonly depth: GPUTextureView;
    readonly sampler: GPUSampler;
    readonly matrix: GPUBuffer;
    private readonly pipeline: GPURenderPipeline;
    private readonly group: GPUBindGroup;
    private readonly casters;

    constructor(device: GPUDevice, scene: Scene, module: GPUShaderModule,
        modelLayout: GPUBindGroupLayout, vertices: GPUVertexBufferLayout, models: Map<Entity, GPUBindGroup>) {
        this.depth = device.createTexture({
            label: "Overhead shadow depth", size: [2048, 2048], format: "depth24plus",
            usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
        }).createView();
        this.sampler = device.createSampler({ compare: "less-equal", minFilter: "linear", magFilter: "linear" });
        this.matrix = device.createBuffer({ size: 64, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
        const layout = device.createBindGroupLayout({ entries: [
            { binding: 5, visibility: GPUShaderStage.VERTEX, buffer: { type: "uniform" } }
        ] });
        this.group = device.createBindGroup({ layout, entries: [{ binding: 5, resource: this.matrix }] });
        this.pipeline = device.createRenderPipeline({
            label: "Overhead shadow pass",
            layout: device.createPipelineLayout({ bindGroupLayouts: [layout, modelLayout] }),
            vertex: { module, entryPoint: "shadowVertex", buffers: [vertices] },
            depthStencil: { format: "depth24plus", depthCompare: "less", depthWriteEnabled: true,
                depthBias: 2, depthBiasSlopeScale: 1.5 }
        });

        const light = scene.getEntitiesByComponent(Light)
            .find(entity => entity.getComponent(Light)?.type === LightType.Directional);
        const world = light?.getComponent(Transform)?.worldMatrix;
        if (world) {
            // Fixed light space covers the whole lab without shimmering as the camera moves.
            const center: vec3 = [2, 0, -27];
            const eye = vec3.scaleAndAdd(vec3.create(), center, [world[8], world[9], world[10]], 50);
            const view = mat4.lookAt(mat4.create(), eye, center, [0, 0, -1]);
            const projection = mat4.orthoZO(mat4.create(), -36, 36, -36, 36, 1, 100);
            device.queue.writeBuffer(this.matrix, 0, new Float32Array(mat4.multiply(projection, projection, view)));
        }
        this.casters = scene.getEntitiesByComponent(Mesh)
            .filter(entity => entity.getComponent(Carryable) ||
                /_(FreestandingLever|PressurePlate|ExitPressurePlate|LaserEmitter|LaserReceiver|MovingBridge|ExitKeypad|GeneratorCloth|Capacitors)/.test(entity.name ?? ""))
            .map(entity => ({
                model: models.get(entity)!,
                parts: entity.getComponent(Mesh)!.getPrimitivesByMaterial(BasicMaterial) ?? []
            }));
    }

    render(encoder: GPUCommandEncoder) {
        const pass = encoder.beginRenderPass({
            colorAttachments: [],
            depthStencilAttachment: { view: this.depth, depthLoadOp: "clear", depthClearValue: 1, depthStoreOp: "store" }
        });
        pass.setPipeline(this.pipeline);
        pass.setBindGroup(0, this.group);
        for (const { model, parts } of this.casters) {
            pass.setBindGroup(1, model);
            for (const part of parts) {
                pass.setVertexBuffer(0, part.vertexBuffer!);
                pass.setIndexBuffer(part.indexBuffer!, part.indices instanceof Uint16Array ? "uint16" : "uint32");
                pass.drawIndexed(part.indices.length);
            }
        }
        pass.end();
    }
}
