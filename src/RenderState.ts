import { defaultSettings, type Settings } from "./Settings.ts";
import type { LitRenderer } from "./renderers/LitRenderer.ts";
import { BloomRenderer } from "./renderers/BloomRenderer.ts";


// A bundle of render texture and its view, used for texture storage.
export interface RenderTexture {
    texture: GPUTexture;
    view: GPUTextureView;
}


// A structure that stores rendering data and interfaces.
export class RenderState {
    device: GPUDevice;

    // Canvas
    
    canvas: HTMLCanvasElement;
    context: GPUCanvasContext;
    canvasFormat: GPUTextureFormat;
    canvasViewFormat: GPUTextureFormat;

    // Textures

    sceneDepthTexture: RenderTexture;
    readonly bloom: BloomRenderer;
    settings: Readonly<Settings> = defaultSettings;
    readonly effects: GPUBuffer;
    private multisample?: { scene: RenderTexture; emission: RenderTexture; depth: RenderTexture };
    imageTextures: Map<ImageBitmap, RenderTexture> = new Map();
    // NOTE: Only a single default sampler is used!
    // You will need to modify this if you want to use a different sampler for some textures.
    sampler: GPUSampler;

    // Renderers

    litRenderer: LitRenderer | null = null;


    constructor(device: GPUDevice, canvas: HTMLCanvasElement) {
        this.device = device;
        this.canvas = canvas;
        this.effects = device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });

        // Configure context

        const context = this.canvas.getContext('webgpu');
        if (!context) {
            throw Error("Could not get WebGPU context!");
        }

        this.context = context;
        this.canvasFormat = navigator.gpu.getPreferredCanvasFormat();
        this.canvasViewFormat = this.canvasFormat === 'bgra8unorm' ? 'bgra8unorm-srgb' : 'rgba8unorm-srgb';
        this.configureCanvas();
        this.bloom = new BloomRenderer(device, this.canvasViewFormat, canvas.width, canvas.height);

        // Initialize textures

        this.sceneDepthTexture = this.createAttachment('Scene depth', 'depth24plus', 1);

        this.sampler = this.device.createSampler({
            addressModeU: 'repeat',
            addressModeV: 'repeat',
            minFilter: 'linear',
            magFilter: 'linear'
        });
    }

    setEffects(settings: Settings) {
        this.settings = settings;
        const { shadows, fog, reflections, normalMapping, parallax, laserEffects } = settings;
        // Match the Effects uniform in Lit.wgsl.
        this.device.queue.writeBuffer(this.effects, 0, new Uint32Array(
            [shadows, fog, reflections, normalMapping, parallax, laserEffects].map(Number)
        ));
    }

    private createAttachment(label: string, format: GPUTextureFormat, sampleCount: number): RenderTexture {
        const texture = this.device.createTexture({
            label, format, sampleCount,
            size: [this.canvas.width, this.canvas.height],
            usage: GPUTextureUsage.RENDER_ATTACHMENT
        });
        return { texture, view: texture.createView() };
    }

    private releaseMultisampleTargets() {
        if (!this.multisample) return;
        this.multisample.scene.texture.destroy();
        this.multisample.emission.texture.destroy();
        this.multisample.depth.texture.destroy();
        this.multisample = undefined;
    }

    // Allocate the full-resolution 4x attachments only while MSAA is in use.
    getMultisampleTargets() {
        if (!this.settings.postProcessing || this.settings.antiAliasing !== "MSAA") {
            this.releaseMultisampleTargets();
            return;
        }
        this.multisample ??= {
            scene: this.createAttachment('MSAA scene', this.bloom.format, 4),
            emission: this.createAttachment('MSAA emission', this.bloom.format, 4),
            depth: this.createAttachment('MSAA depth', this.sceneDepthTexture.texture.format, 4)
        };
        return this.multisample;
    }

    private configureCanvas() {
        this.context.configure({
            device: this.device,
            format: this.canvasFormat,
            viewFormats: [this.canvasViewFormat]
        });
    }

    // Creates and stores a new texture from existing image.
    // Also creates the corresponding texture view.
    // image: An image to store into texture
    createImageTexture(image: ImageBitmap, format: GPUTextureFormat = 'rgba8unorm-srgb') {
        if (this.imageTextures.has(image)) {
            return;
        }
        
        const texture = this.device.createTexture({
            format,
            size: [image.width, image.height],
            usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT
        });
        const view = texture.createView();
        this.imageTextures.set(image, { texture, view });
        this.device.queue.copyExternalImageToTexture(
            { source: image },
            { texture },
            [image.width, image.height]
        );
    }

    // Retrieves the GPU texture that holds the provided image.
    // The function may return `undefined` if the texture
    // was not yet created for the provided image.
    // image: An image to find the GPU texture for
    // Returns Texture and its view, if they exist for the image (of type RenderTexture)
    getMaterialTexture(image: ImageBitmap): RenderTexture | undefined {
        return this.imageTextures.get(image);
    }

    // Updates the canvas specific textures (e.g., canvas texture,
    // depth texture), and reconfigures the canvas context.
    // width: Canvas width
    // height: Canvas height
    updateRenderTextureSizes(width: number, height: number) {
        this.bloom.resize(width, height);
        this.releaseMultisampleTargets();
        this.sceneDepthTexture.texture.destroy();
        this.canvas.width = width;
        this.canvas.height = height;
        this.sceneDepthTexture = this.createAttachment('Scene depth', 'depth24plus', 1);

        this.configureCanvas();
    }
}
