import shader from "../shaders/LaserSparks.wgsl?raw";
import { getLaserBeams } from "../systems/LaserSystem.ts";
import type { Scene } from "../Scene.ts";

export class LaserSparks {
    private readonly data: Float32Array<ArrayBuffer>;
    private readonly contacts: GPUBuffer;
    private readonly pipeline: GPUComputePipeline;
    private readonly group: GPUBindGroup;
    readonly particles: GPUBuffer;
    count = 0;

    constructor(private device: GPUDevice, scene: Scene) {
        const capacity = Math.max(1, getLaserBeams(scene).length);
        this.data = new Float32Array(capacity * 8);
        this.contacts = device.createBuffer({
            size: this.data.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
        });
        this.particles = device.createBuffer({
            size: capacity * 8 * 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.VERTEX
        });
        this.pipeline = device.createComputePipeline({
            layout: "auto", compute: { module: device.createShaderModule({ code: shader }), entryPoint: "sparks" }
        });
        this.group = device.createBindGroup({
            layout: this.pipeline.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: this.contacts } },
                { binding: 1, resource: { buffer: this.particles } }
            ]
        });
    }

    update(encoder: GPUCommandEncoder, scene: Scene) {
        let hits = 0;
        for (const beam of getLaserBeams(scene)) {
            if (!beam.signal.active || beam.visible <= 0) continue;
            const offset = hits++ * 8;
            this.data.set(beam.contact, offset);
            this.data[offset + 3] = beam.hitTime;
            for (let i = 0; i < 3; i++) this.data[offset + 4 + i] = -beam.direction[i];
        }
        this.count = hits * 8; // One workgroup of eight particles per contact.
        if (!hits) return;
        this.device.queue.writeBuffer(this.contacts, 0, this.data, 0, hits * 8);
        const pass = encoder.beginComputePass();
        pass.setPipeline(this.pipeline);
        pass.setBindGroup(0, this.group);
        pass.dispatchWorkgroups(hits);
        pass.end();
    }
}
