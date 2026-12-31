import { Transform } from "./components/Transform.ts";
import { SlidingDoor } from "./components/SlidingDoor.ts";
import { Mesh } from "./components/Mesh.ts";
import { BasicMaterial } from "./data/Material.ts";
import { floatsPerVertex, Primitive } from "./data/Primitive.ts";
import type { Scene } from "./Scene.ts";

// Inner edge of the exported frame, from the right post across the bevels to the left post.
const opening = [[1, 0], [1, 2.24], [0.84, 2.4], [-0.84, 2.4], [-1, 2.24], [-1, 0]];

// Mirror the authored detail in the same primitive so both sides share the material,
// door animation, clipping plane and indicator state without extra draw calls.
function mirrorTrim(part: Primitive, plane: number, panel: boolean) {
    const { vertices, indices } = part;
    const count = vertices.length / floatsPerVertex;
    const both = new Float32Array(vertices.length * 2);
    both.set(vertices);
    both.set(vertices, vertices.length);
    for (let i = vertices.length; i < both.length; i += floatsPerVertex) {
        both[i + 2] = 2 * plane - both[i + 2];
        both[i + 5] *= -1; // normal Z
        both[i + 10] *= -1; // tangent Z
    }
    const faces: number[] = [];
    for (let i = 0; i < indices.length; i += 3) {
        const a = indices[i], b = indices[i + 1], c = indices[i + 2];
        if (panel) {
            const za = vertices[a * floatsPerVertex + 2];
            const zb = vertices[b * floatsPerVertex + 2];
            const zc = vertices[c * floatsPerVertex + 2];
            // Replace the flat rear cap, keeping the connecting side walls only once.
            if (Math.max(za, zb, zc) < 0) continue;
            faces.push(a, b, c);
            if (Math.min(za, zb, zc) < 0) continue;
        } else {
            faces.push(a, b, c);
        }
        faces.push(a + count, c + count, b + count);
    }
    part.vertices = both;
    part.indices = count * 2 > 65536 ? new Uint32Array(faces) : new Uint16Array(faces);
}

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
        const panel = entity.getComponent(SlidingDoor);
        const frame = entity.name?.endsWith("__Door_Frame");
        if (!panel && !frame && !/__Door_(Outline|Indicator_.*)$/.test(entity.name ?? "")) continue;
        const mesh = entity.getComponent(Mesh)!;
        if (lined.has(mesh)) continue;
        lined.add(mesh);
        const parts = mesh.getPrimitivesByMaterial(BasicMaterial) ?? [];
        // Panels are centred on their own origin. Frame lights are offset from the wall.
        const plane = panel ? 0 : -entity.getComponent(Transform)!.location[2];
        for (const part of parts) mirrorTrim(part, plane, !!panel);
        if (frame && parts[1]) {
            const lining = new Primitive(positions, triangles, parts[1].material);
            mirrorTrim(lining, 0, false);
            mesh.addPrimitive(lining);
        }
    }
}
