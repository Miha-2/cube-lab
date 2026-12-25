import { Mesh } from "./components/Mesh.ts";
import { BasicMaterial } from "./data/Material.ts";
import { floatsPerVertex, Primitive } from "./data/Primitive.ts";
import type { Scene } from "./Scene.ts";

// Inner edge of the exported frame, from the right post across the bevels to the left post.
const opening = [[1, 0], [1, 2.24], [0.84, 2.4], [-0.84, 2.4], [-1, 2.24], [-1, 0]];

export function addDoorLinings(scene: Scene) {
    const vertices: number[] = [];
    const indices: number[] = [];
    for (let i = 1; i < opening.length; i++) {
        const [x, y] = opening[i - 1];
        const [endX, endY] = opening[i];
        const length = Math.hypot(endX - x, endY - y);
        const nx = (y - endY) / length;
        const ny = (endX - x) / length;
        const start = vertices.length / floatsPerVertex;

        // Join the rear and front trims with a single inward-facing quad per edge.
        for (const [px, py] of [opening[i - 1], opening[i]]) {
            for (const z of [0.015, 0.155]) {
                vertices.push(px, py, z, nx, ny, 0, 0, 0, 0, 0, 1);
            }
        }
        indices.push(start, start + 1, start + 3, start, start + 3, start + 2);
    }

    const positions = new Float32Array(vertices);
    const triangles = new Uint16Array(indices);
    const lined = new Set<Mesh>();
    for (const entity of scene.getEntitiesByComponent(Mesh)) {
        if (!entity.name?.endsWith("__Door_Frame")) continue;
        const frame = entity.getComponent(Mesh)!;
        if (lined.has(frame)) continue;
        const trim = frame.getPrimitivesByMaterial(BasicMaterial)?.[1];
        if (!trim) continue;
        frame.addPrimitive(new Primitive(positions, triangles, trim.material));
        lined.add(frame);
    }
}
