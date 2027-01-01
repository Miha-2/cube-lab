import { labWalls, wallTest } from "./WallOcclusion.ts";
import { ShadowMap } from "./ShadowMap.ts";
import { LaserSparks } from "./LaserSparks.ts";
import { Carryable } from "../components/Carryable.ts";
import { getCubeImpacts } from "../systems/CubeCarrySystem.ts";
import { Camera } from "../components/Camera.ts";
import { Light, LightType } from "../components/Light.ts";
import { Mesh } from "../components/Mesh.ts";
import { SlidingDoor } from "../components/SlidingDoor.ts";
import { ProceduralAnimation } from "../components/ProceduralAnimation.ts";
import { Skin } from "../components/Skin.ts";
import { Transform } from "../components/Transform.ts";
import { BasicMaterial, Material } from "../data/Material.ts";
import type { Entity } from "../Entity.ts";
import type { RenderState } from "../RenderState.ts";
import type { Scene } from "../Scene.ts";
import shaderCode from "../shaders/Lit.wgsl?raw";
import { floatsPerVertex } from "../data/Primitive.ts";
import { getMeshBounds, ViewFrustum } from "./ViewFrustum.ts";
import type { mat4 } from "gl-matrix";

const lightFloatCount = 8;
type Pipelines = { regular: GPURenderPipeline; panel: GPURenderPipeline; skinned: GPURenderPipeline; impact: GPURenderPipeline };

// Renders textured objects with ambient and point lighting.
export class LitRenderer {
    private readonly device: GPUDevice;
    private readonly effects: GPUBuffer;
    private readonly cameraBuffer: GPUBuffer;
    private readonly camera: Entity;
    private readonly environmentSampler: GPUSampler;
    private readonly walls;
    private readonly frustum = new ViewFrustum();
    private readonly meshBounds = new Map<Mesh, ReturnType<typeof getMeshBounds>>();
    private readonly frameBindGroupLayout: GPUBindGroupLayout;
    private frameLighting?: { buffer: GPUBuffer; data: Float32Array<ArrayBuffer>; bindGroup: GPUBindGroup };
    private readonly hdr: Pipelines;
    private readonly msaa: Pipelines;
    private readonly direct: Pipelines;
    readonly shadows: ShadowMap;
    readonly sparks: LaserSparks;
    private readonly impactBuffer: GPUBuffer;
    private readonly impactData: Float32Array<ArrayBuffer>;

    // Bind groups are constructed based on the level of change
    // during the render pass execution: frame bind group is set
    // once per render invocation, model bind group is set once for each
    // entity, and material bind group is set for each material
    // (pipeline). Skin bind group binds skeleton data.
    modelBindGroups: Map<Entity, GPUBindGroup> = new Map();
    materialBindGroups: Map<Material, GPUBindGroup> = new Map();
    skinBindGroups: Map<Entity, GPUBindGroup> = new Map();

    constructor(
        scene: Scene,
        camera: Entity,
        depthTextureFormat: GPUTextureFormat,
        outputTextureFormat: GPUTextureFormat,
        renderState: RenderState,
        private readonly environmentView: GPUTextureView,
        private readonly roomBounds: GPUBuffer
    ) {
        if (!camera) {
            throw Error("No camera provided to LitRenderer!");
        }
        this.device = renderState.device;
        this.camera = camera;
        this.walls = labWalls(scene);
        this.effects = renderState.effects;
        this.environmentSampler = this.device.createSampler({ minFilter: 'linear', magFilter: 'linear' });

        // Bind Group Layouts

        this.frameBindGroupLayout = renderState.device.createBindGroupLayout({
            label: 'LitFrameLayout',
            entries: [{
                binding: 0,  // View, projection and camera position
                visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
                buffer: { type: 'uniform' }
            }, {
                binding: 1,  // Point light array
                visibility: GPUShaderStage.FRAGMENT,
                buffer: { type: 'read-only-storage' }
            }, {
                binding: 2,
                visibility: GPUShaderStage.FRAGMENT,
                texture: { viewDimension: 'cube-array' }
            }, {
                binding: 3,
                visibility: GPUShaderStage.FRAGMENT,
                sampler: { type: 'filtering' }
            }, {
                binding: 4,
                visibility: GPUShaderStage.FRAGMENT,
                buffer: { type: 'read-only-storage' }
            }, {
                binding: 5, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' }
            }, {
                binding: 6, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth' }
            }, {
                binding: 7, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'comparison' }
            }, {
                binding: 8, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' }
            }]
        });

        const modelBindGroupLayout = renderState.device.createBindGroupLayout({
            label: 'LitModelLayout',
            entries: [{
                binding: 0, // Model and normal matrices
                visibility: GPUShaderStage.VERTEX,
                buffer: { type: 'uniform' }
            }]
        });

        // A 1x1 binding marks materials without a normal map.
        const noNormalMap = renderState.device.createTexture({
            size: [1, 1], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING
        }).createView();
        const materialBindGroupLayout = renderState.device.createBindGroupLayout({
            label: 'LitMaterialLayout',
            entries: [
                {
                    binding: 0,  // Material uniforms
                    visibility: GPUShaderStage.FRAGMENT,
                    buffer: { type: 'uniform' }
                },
                {
                    binding: 1,
                    visibility: GPUShaderStage.FRAGMENT,
                    texture: {
                        sampleType: 'float',
                        viewDimension: '2d',
                        multisampled: false
                    }
                },
                {
                    binding: 2,
                    visibility: GPUShaderStage.FRAGMENT,
                    sampler: {
                        type: 'filtering'
                    }
                },
                {
                    binding: 3,
                    visibility: GPUShaderStage.FRAGMENT,
                    texture: { sampleType: 'float' }
                }
            ]
        });

        const skinBindGroupLayout = renderState.device.createBindGroupLayout({
            label: 'LitSkinLayout',
            entries: [{
                binding: 0, // Joint matrices
                visibility: GPUShaderStage.VERTEX,
                buffer: { type: 'read-only-storage' }
            }]
        });

        // Pipeline

        const pipelineLayout = renderState.device.createPipelineLayout({
            bindGroupLayouts: [
                this.frameBindGroupLayout,
                modelBindGroupLayout,
                materialBindGroupLayout
            ]
        });

        const skinnedPipelineLayout = renderState.device.createPipelineLayout({
            bindGroupLayouts: [
                this.frameBindGroupLayout,
                modelBindGroupLayout,
                materialBindGroupLayout,
                skinBindGroupLayout
            ]
        });

        const shaderModule = renderState.device.createShaderModule({
            label: 'LitShader',
            code: shaderCode
        });
        const vertexLayout: GPUVertexBufferLayout = {
            arrayStride: floatsPerVertex * Float32Array.BYTES_PER_ELEMENT,
            attributes: [
                {
                    shaderLocation: 0,  // Position
                    format: 'float32x3',
                    offset: 0,
                },
                {
                    shaderLocation: 1,  // Normal
                    format: 'float32x3',
                    offset: 12,
                },
                {
                    shaderLocation: 2,  // Texture coordinates
                    format: 'float32x2',
                    offset: 24,
                },
                {
                    shaderLocation: 3,  // Tangent
                    format: 'float32x3',
                    offset: 32,
                },
            ],
        };
        const skinLayout: GPUVertexBufferLayout = {
            arrayStride: 32,
            attributes: [
                { shaderLocation: 4, format: 'uint32x4', offset: 0 },
                { shaderLocation: 5, format: 'float32x4', offset: 16 },
            ]
        };
        // One position and animation progress per cube. Reuse the buffer across hits.
        this.sparks = new LaserSparks(this.device, scene);
        this.impactData = new Float32Array(4 * Math.max(1, scene.getEntitiesByComponent(Carryable).length));
        this.impactBuffer = this.device.createBuffer({
            size: this.impactData.byteLength,
            usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST
        });
        const impactLayout = this.device.createPipelineLayout({ bindGroupLayouts: [this.frameBindGroupLayout] });
        const createPipelines = (entryPoint: string, targets: GPUColorTargetState[], count = 1) => {
            const create = (skinned: boolean, clipPanel = false) => this.device.createRenderPipeline({
                label: skinned ? 'LitSkinnedPipeline' : 'LitPipeline',
                multisample: { count },
                layout: skinned ? skinnedPipelineLayout : pipelineLayout,
                vertex: {
                    module: shaderModule,
                    entryPoint: skinned ? 'vertexSkinned' : 'vertex',
                    buffers: skinned ? [vertexLayout, skinLayout] : [vertexLayout]
                },
                fragment: { module: shaderModule, entryPoint, targets, constants: { clipPanel: Number(clipPanel) } },
                depthStencil: {
                    format: depthTextureFormat,
                    depthWriteEnabled: true,
                    depthCompare: 'less'
                }
            });
            const impact = this.device.createRenderPipeline({
                label: 'CubeImpact',
                multisample: { count },
                layout: impactLayout,
                vertex: {
                    module: shaderModule, entryPoint: 'impactVertex',
                    buffers: [{ arrayStride: 16, stepMode: 'instance',
                        attributes: [{ shaderLocation: 0, format: 'float32x4', offset: 0 }] }]
                },
                fragment: {
                    module: shaderModule,
                    entryPoint: targets.length === 2 ? 'impactHDR' : 'impactDirect',
                    targets: targets.map(({ format }) => ({
                        format, blend: { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { dstFactor: 'one', srcFactor: 'zero' } }
                    }))
                },
                depthStencil: { format: depthTextureFormat, depthWriteEnabled: false, depthCompare: 'less-equal' }
            });
            return { regular: create(false), panel: create(false, true), skinned: create(true), impact };
        };
        const hdrTargets = [{ format: outputTextureFormat }, { format: outputTextureFormat }];
        this.hdr = createPipelines('fragment', hdrTargets);
        this.msaa = createPipelines('fragment', hdrTargets, 4);
        this.direct = createPipelines('fragmentDirect', [{ format: renderState.canvasViewFormat }]);

        // Bind Groups

        const cameraComponent = camera.getComponent(Camera);
        if (!cameraComponent || !cameraComponent.cameraBuffer) {
            throw Error("Provided entity is not a valid camera!");
        }
        this.cameraBuffer = cameraComponent.cameraBuffer;

        for (const entity of scene.entities) {
            const transform = entity.getComponent(Transform);
            if (transform && transform.uniformBuffer) {
                const modelBuffer = transform.uniformBuffer;
                const modelBindGroup = renderState.device.createBindGroup({
                    layout: modelBindGroupLayout,
                    entries: [{
                        binding: 0,
                        resource: modelBuffer
                    }]
                });
                this.modelBindGroups.set(entity, modelBindGroup);
            }

            const mesh = entity.getComponent(Mesh);
            if (mesh) {
                const primitives = mesh.getPrimitivesByMaterial(BasicMaterial) ?? [];
                // Procedural meshes can deform beyond their initial bounds.
                if (!this.meshBounds.has(mesh) && !entity.getComponent(ProceduralAnimation)) {
                    this.meshBounds.set(mesh, getMeshBounds(primitives));
                }

                for (const primitive of primitives) {
                    const material = primitive.material as BasicMaterial;
                    if (this.materialBindGroups.has(material)) {
                        continue;
                    }

                    const materialBuffer = material.uniformBuffer;
                    const texture = renderState.getMaterialTexture(material.baseTexture);
                    if (!texture) {
                        throw Error("Material texture not initialized!");
                    }
                    const normal = material.normalTexture && renderState.getMaterialTexture(material.normalTexture);
                    const materialBindGroup = renderState.device.createBindGroup({
                        layout: materialBindGroupLayout,
                        entries: [
                            { binding: 0, resource: materialBuffer! },
                            { binding: 1, resource: texture.view },
                            { binding: 2, resource: renderState.sampler },
                            { binding: 3, resource: normal?.view ?? noNormalMap }
                        ]
                    });

                    this.materialBindGroups.set(material, materialBindGroup);
                }
            }

            const skin = entity.getComponent(Skin);
            if (skin) {
                this.skinBindGroups.set(entity, renderState.device.createBindGroup({
                    layout: skinBindGroupLayout,
                    entries: [{ binding: 0, resource: skin.jointMatricesBuffer! }]
                }));
            }
        }
        this.shadows = new ShadowMap(this.device, scene, shaderModule, modelBindGroupLayout, vertexLayout, this.modelBindGroups);
    }

    private updateLights(scene: Scene) {
        const lights: { light: Light; transform: Transform }[] = [];
        for (const entity of scene.getEntitiesByComponent(Light)) {
            const light = entity.getComponent(Light);
            const transform = entity.getComponent(Transform);
            if (light && transform && light.type !== LightType.Spot) lights.push({ light, transform });
        }

        // Keep one zero-intensity entry when the scene has no lights.
        const floatCount = Math.max(1, lights.length) * lightFloatCount;
        if (!this.frameLighting || this.frameLighting.data.length !== floatCount) {
            const data = new Float32Array(floatCount);
            const buffer = this.device.createBuffer({
                label: 'Lights',
                size: data.byteLength,
                usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
            });
            const bindGroup = this.device.createBindGroup({
                layout: this.frameBindGroupLayout,
                entries: [
                    { binding: 0, resource: this.cameraBuffer },
                    { binding: 1, resource: buffer },
                    { binding: 2, resource: this.environmentView },
                    { binding: 3, resource: this.environmentSampler },
                    { binding: 4, resource: this.roomBounds },
                    { binding: 5, resource: this.shadows.matrix },
                    { binding: 6, resource: this.shadows.depth },
                    { binding: 7, resource: this.shadows.sampler },
                    { binding: 8, resource: { buffer: this.effects } }
                ]
            });
            this.frameLighting?.buffer.destroy();
            this.frameLighting = { buffer, data, bindGroup };
        }

        const { buffer, data, bindGroup } = this.frameLighting;
        if (lights.length === 0) data[3] = 0;
        for (let i = 0; i < lights.length; i++) {
            const { light, transform } = lights[i];
            const offset = i * lightFloatCount;
            const worldMatrix = transform.worldMatrix;
            // glTF lights shine along local -Z, so +Z points toward the source.
            const directional = light.type === LightType.Directional;
            const start = directional ? 8 : 12;
            data[offset] = worldMatrix[start];
            data[offset + 1] = worldMatrix[start + 1];
            data[offset + 2] = worldMatrix[start + 2];
            data[offset + 3] = light.intensity;
            data.set(light.color, offset + 4);
            data[offset + 7] = directional ? -1 : 1 / (light.range * light.range);
        }
        this.device.queue.writeBuffer(buffer, 0, data);
        return bindGroup;
    }

    // Renders the scene in the given render pass
    // pass: render pass to draw in
    // scene: the scene to render
    render(pass: GPURenderPassEncoder, scene: Scene, target: "hdr" | "msaa" | "direct",
        projection: mat4 | undefined = this.camera.getComponent(Camera)?.perspectiveProjection,
        view?: mat4 | null
    ) {
        // Reflection captures supply their own view, unrelated to the player's eye.
        const camera = this.camera.getComponent(Transform);
        const hidden = camera && view === undefined ? wallTest(this.walls, camera.location) : undefined;
        view ??= camera?.viewMatrix;
        const pipelines = this[target];
        if (projection && view) this.frustum.update(projection, view);

        const frame = this.updateLights(scene);
        pass.setBindGroup(0, frame);
        let activePipeline: GPURenderPipeline | undefined;
        for (const entity of scene.getEntitiesByComponent(Mesh)) {
            const mesh = entity.getComponent(Mesh);
            if (!mesh) {
                continue;
            }

            const skin = entity.getComponent(Skin);
            const world = entity.getComponent(Transform)?.worldMatrix;
            const bounds = this.meshBounds.get(mesh);
            // Skinning can move vertices outside the bind-pose bounds.
            if (projection && view && world && bounds && !skin && !this.frustum.intersectsMesh(bounds, world, hidden)) continue;

            const panel = entity.getComponent(SlidingDoor);
            if (panel && entity.getComponent(Transform)?.location[0] === panel.openX) continue;
            const modelBindGroup = this.modelBindGroups.get(entity);

            const primitives = mesh.getPrimitivesByMaterial(BasicMaterial) ?? [];

            for (const primitive of primitives) {
                const material = primitive.material as BasicMaterial;

                const materialBindGroup = this.materialBindGroups.get(material);
                const vertexBuffer = primitive.vertexBuffer;
                const indexBuffer = primitive.indexBuffer;

                if (!modelBindGroup || !materialBindGroup || !vertexBuffer || !indexBuffer) {
                    continue;
                }

                const skinBindGroup = this.skinBindGroups.get(entity);
                if (!skin || !skinBindGroup || !primitive.skinVertexBuffer) {
                    const pipeline = panel ? pipelines.panel : pipelines.regular;
                    if (pipeline !== activePipeline) pass.setPipeline(pipeline);
                    activePipeline = pipeline;
                } else {
                    activePipeline = pipelines.skinned;
                    pass.setPipeline(pipelines.skinned);
                    pass.setBindGroup(3, this.skinBindGroups.get(entity));
                    pass.setVertexBuffer(1, primitive.skinVertexBuffer);
                }

                pass.setBindGroup(1, modelBindGroup);
                pass.setBindGroup(2, materialBindGroup);
                pass.setVertexBuffer(0, vertexBuffer);
                if (primitive.indices instanceof Uint16Array) {
                    pass.setIndexBuffer(indexBuffer, 'uint16');
                } else {
                    pass.setIndexBuffer(indexBuffer, 'uint32');
                }
                pass.drawIndexed(primitive.indices.length);
            }
        }

        if (this.sparks.count) {
            pass.setPipeline(pipelines.impact);
            pass.setBindGroup(0, frame);
            pass.setVertexBuffer(0, this.sparks.particles);
            pass.draw(6, this.sparks.count);
        }
        const impacts = getCubeImpacts(scene);
        if (!impacts?.size) return;
        let offset = 0;
        for (const { position, progress } of impacts.values()) {
            this.impactData.set(position, offset);
            this.impactData[offset + 3] = progress;
            offset += 4;
        }
        this.device.queue.writeBuffer(this.impactBuffer, 0, this.impactData, 0, offset);
        pass.setPipeline(pipelines.impact);
        pass.setBindGroup(0, frame);
        pass.setVertexBuffer(0, this.impactBuffer);
        pass.draw(6 * 13, impacts.size); // One flash and twelve sparks per hit.
    }
}
