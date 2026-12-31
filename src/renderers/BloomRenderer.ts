import type { Settings } from "../Settings.ts";
import type { Camera } from "../components/Camera.ts";
import shaderCode from "../shaders/Bloom.wgsl?raw";

// Keep scene lighting in linear HDR until the final canvas pass.
export class BloomRenderer {
    readonly format = 'rgba16float';
    private readonly horizontal: GPURenderPipeline;
    private readonly vertical: GPURenderPipeline;
    private readonly composite: GPURenderPipeline;
    private readonly compositeFXAA: GPURenderPipeline;
    private readonly occlusion: GPURenderPipeline;
    private readonly viewBuffer: GPUBuffer;
    private readonly viewData = new Float32Array(8);
    private readonly sampler: GPUSampler;
    private targets: ReturnType<BloomRenderer["createTargets"]>;

    constructor(private readonly device: GPUDevice, canvasFormat: GPUTextureFormat, width: number, height: number) {
        const module = device.createShaderModule({ label: 'Bloom', code: shaderCode });
        const pipeline = (entryPoint: string, format: GPUTextureFormat) => device.createRenderPipeline({
            label: entryPoint,
            layout: 'auto',
            vertex: { module, entryPoint: 'fullscreen' },
            fragment: { module, entryPoint, targets: [{ format }] }
        });
        this.horizontal = pipeline('blurHorizontal', this.format);
        this.vertical = pipeline('blurVertical', this.format);
        this.composite = pipeline('composite', canvasFormat);
        this.compositeFXAA = pipeline('compositeFXAA', canvasFormat);
        this.occlusion = pipeline('occlusion', 'r8unorm');
        this.viewBuffer = device.createBuffer({
            size: this.viewData.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
        });
        this.sampler = device.createSampler({ minFilter: 'linear', magFilter: 'linear' });
        this.targets = this.createTargets(width, height);
    }

    private createTargets(width: number, height: number) {
        const texture = (label: string, w: number, h: number, format: GPUTextureFormat = this.format) => this.device.createTexture({
            label, size: [w, h], format,
            usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
        });
        const scene = texture('Scene HDR', width, height);
        const emission = texture('Visible emission', width, height);
        const halfWidth = Math.ceil(width / 2);
        const halfHeight = Math.ceil(height / 2);
        const horizontal = texture('Horizontal bloom', halfWidth, halfHeight);
        const vertical = texture('Vertical bloom', halfWidth, halfHeight);
        const ao = texture('Half-size ambient occlusion', halfWidth, halfHeight, 'r8unorm');
        const aoView = ao.createView();
        const sceneView = scene.createView();
        const aoGroup = this.device.createBindGroup({
            layout: this.occlusion.getBindGroupLayout(0),
            entries: [
                { binding: 2, resource: sceneView },
                { binding: 3, resource: { buffer: this.viewBuffer } }
            ]
        });
        const emissionView = emission.createView();
        const horizontalView = horizontal.createView();
        const verticalView = vertical.createView();

        const bind = (pipeline: GPURenderPipeline, source: GPUTextureView, sceneColor?: GPUTextureView) => {
            const entries: GPUBindGroupEntry[] = [
                { binding: 0, resource: this.sampler },
                { binding: 1, resource: source }
            ];
            if (sceneColor) entries.push(
                { binding: 2, resource: sceneColor },
                { binding: 3, resource: { buffer: this.viewBuffer } },
                { binding: 4, resource: aoView }
            );
            return this.device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries });
        };
        return {
            sceneView, emissionView, horizontalView, verticalView,
            aoView, aoGroup, textures: [scene, emission, horizontal, vertical, ao],
            horizontalGroup: bind(this.horizontal, emissionView),
            verticalGroup: bind(this.vertical, horizontalView),
            compositeGroup: bind(this.composite, verticalView, sceneView),
            fxaaGroup: bind(this.compositeFXAA, verticalView, sceneView)
        };
    }

    get sceneView() { return this.targets.sceneView; }
    get emissionView() { return this.targets.emissionView; }

    resize(width: number, height: number) {
        if (this.targets.textures[0].width === width && this.targets.textures[0].height === height) return;
        for (const texture of this.targets.textures) texture.destroy();
        this.targets = this.createTargets(width, height);
    }

    render(encoder: GPUCommandEncoder, canvas: GPUTextureView, settings: Readonly<Settings>, camera: Camera) {
        const projection = camera.perspectiveProjection;
        this.viewData[0] = 1 / projection[0];
        this.viewData[1] = 1 / projection[5];
        this.viewData[2] = camera.sprint * settings.motionBlur / 100;
        this.viewData[3] = Number(settings.ssao);
        this.viewData[4] = Number(settings.bloom);
        this.viewData[5] = Number(settings.vignette);
        this.device.queue.writeBuffer(this.viewBuffer, 0, this.viewData);
        const draw = (pipeline: GPURenderPipeline, group: GPUBindGroup, view: GPUTextureView) => {
            const pass = encoder.beginRenderPass({
                label: pipeline.label,
                colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store' }]
            });
            pass.setPipeline(pipeline);
            pass.setBindGroup(0, group);
            pass.draw(3);
            pass.end();
        };
        const targets = this.targets;
        if (settings.ssao) draw(this.occlusion, targets.aoGroup, targets.aoView);
        if (settings.bloom) {
            draw(this.horizontal, targets.horizontalGroup, targets.horizontalView);
            draw(this.vertical, targets.verticalGroup, targets.verticalView);
        }
        if (settings.antiAliasing === "FXAA") draw(this.compositeFXAA, targets.fxaaGroup, canvas);
        else draw(this.composite, targets.compositeGroup, canvas);
    }
}
