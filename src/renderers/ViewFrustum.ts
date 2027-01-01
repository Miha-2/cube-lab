import { mat4, vec3, vec4 } from "gl-matrix";
import { floatsPerVertex, type Primitive } from "../data/Primitive.ts";

type MeshBounds = { center: vec3; halfSize: vec3 };

export function getMeshBounds(primitives: Primitive[]): MeshBounds | undefined {
    const min: vec3 = [Infinity, Infinity, Infinity];
    const max: vec3 = [-Infinity, -Infinity, -Infinity];
    for (const { vertices } of primitives) {
        for (let i = 0; i < vertices.length; i += floatsPerVertex) {
            for (let axis = 0; axis < 3; axis++) {
                min[axis] = Math.min(min[axis], vertices[i + axis]);
                max[axis] = Math.max(max[axis], vertices[i + axis]);
            }
        }
    }
    if (!Number.isFinite(min[0])) return;
    return {
        center: vec3.scale([0, 0, 0], vec3.add([0, 0, 0], min, max), 0.5),
        halfSize: vec3.scale([0, 0, 0], vec3.subtract([0, 0, 0], max, min), 0.5)
    };
}

export class ViewFrustum {
    private readonly clip = mat4.create();
    private readonly planes = Array.from({ length: 6 }, () => vec4.create());
    private readonly worldCenter = vec3.create();

    update(projection: mat4, view: mat4) {
        const clip = mat4.multiply(this.clip, projection, view);
        for (let column = 0; column < 4; column++) {
            const i = column * 4;
            const w = clip[i + 3];
            this.planes[0][column] = w + clip[i];
            this.planes[1][column] = w - clip[i];
            this.planes[2][column] = w + clip[i + 1];
            this.planes[3][column] = w - clip[i + 1];
            // WebGPU clips depth to [0, w].
            this.planes[4][column] = clip[i + 2];
            this.planes[5][column] = w - clip[i + 2];
        }
    }

    intersectsMesh({ center, halfSize }: MeshBounds, world: mat4, hidden?: (x: number, y: number, z: number, hx: number, hy: number, hz: number) => boolean) {
        const [x, y, z] = vec3.transformMat4(this.worldCenter, center, world);
        const [hx, hy, hz] = halfSize;
        const extentX = Math.abs(world[0]) * hx + Math.abs(world[4]) * hy + Math.abs(world[8]) * hz;
        const extentY = Math.abs(world[1]) * hx + Math.abs(world[5]) * hy + Math.abs(world[9]) * hz;
        const extentZ = Math.abs(world[2]) * hx + Math.abs(world[6]) * hy + Math.abs(world[10]) * hz;
        for (const [a, b, c, d] of this.planes) {
            const extent = Math.abs(a) * extentX + Math.abs(b) * extentY + Math.abs(c) * extentZ;
            if (a * x + b * y + c * z + d + extent < -0.0001) return false;
        }
        return !hidden?.(x, y, z, extentX, extentY, extentZ);
    }
}
