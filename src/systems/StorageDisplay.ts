import { Mesh } from "../components/Mesh.ts";
import { Transform, TransformType } from "../components/Transform.ts";
import { BasicMaterial } from "../data/Material.ts";
import { floatsPerVertex, Primitive } from "../data/Primitive.ts";
import { Entity } from "../Entity.ts";
import type { Scene } from "../Scene.ts";

// Seven segments in display-local coordinates, clockwise from the top, then the middle.
const segments: Record<string, [number, number]> = {
    a: [0, 0.26], b: [0.11, 0.13], c: [0.11, -0.13], d: [0, -0.26],
    e: [-0.11, -0.13], f: [-0.11, 0.13], g: [0, 0]
};
const glyphs = ["abcdef", "bc", "abdeg", "abcdg", "bcfg", "acdfg", "acdefg", "abc", "abcdefg", "abcdfg"];

export function createStorageDisplay(scene: Scene, clue: Entity, code: string) {
    const display = scene.getEntityByName("R06_StorageCodeDisplay");
    const material = clue.getComponent(Mesh)?.getPrimitivesByMaterial(BasicMaterial)?.[0].material;
    if (!display || !material) throw Error("Missing Storage display or digit material.");

    const vertices: number[] = [];
    const indices: number[] = [];
    for (const [i, digit] of Array.from(code).entries()) {
        for (const segment of glyphs[Number(digit)]) {
            const [x, y] = segments[segment];
            const center = x + (i - 0.5) * 0.4;
            const w = x === 0 ? 0.11 : 0.025;
            const h = x === 0 ? 0.025 : 0.13;
            const start = vertices.length / floatsPerVertex;
            for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
                vertices.push(center + u * w, y + v * h, 0.067, 0, 0, 1, 0, 0, 1, 0, 0);
            }
            indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
        }
    }

    const mesh = new Mesh();
    mesh.addPrimitive(new Primitive(new Float32Array(vertices), new Uint16Array(indices), material));
    const digits = new Entity();
    digits.name = "R06_StorageCodeDisplay__Digits";
    digits.parent = display;
    const transform = new Transform(TransformType.Free);
    transform.scale = [0, 0, 0];
    digits.addComponent(transform);
    digits.addComponent(mesh);
    scene.addEntity(digits);
    return transform;
}
