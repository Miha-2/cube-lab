import { quat, type vec3 } from "gl-matrix";
import { BoxCollider } from "./components/BoxCollider.ts";
import { Mesh } from "./components/Mesh.ts";
import { Transform, TransformType } from "./components/Transform.ts";
import { BasicMaterial, type Material } from "./data/Material.ts";
import { floatsPerVertex, Primitive } from "./data/Primitive.ts";
import { Entity } from "./Entity.ts";
import type { Scene } from "./Scene.ts";
import { createCubeGeometry } from "./Utils.ts";

type Part = [material: Material, center: vec3, size: vec3];

// Batch the panels by material. The mesh and its collision box share the same half-extents.
function makeProp(half: vec3, parts: Part[]) {
    const cube = createCubeGeometry();
    const mesh = new Mesh();
    for (const material of new Set(parts.map(part => part[0]))) {
        const vertices: number[] = [];
        const indices: number[] = [];
        for (const [surface, center, size] of parts) {
            if (surface !== material) continue;
            const start = vertices.length / floatsPerVertex;
            for (const index of cube.indices) indices.push(start + index);
            for (let i = 0; i < cube.vertices.length; i += floatsPerVertex) {
                for (let axis = 0; axis < 3; axis++) {
                    const position = center[axis] + cube.vertices[i + axis] * size[axis] / 2;
                    vertices.push(position / half[axis]);
                }
                vertices.push(...cube.vertices.subarray(i + 3, i + floatsPerVertex));
            }
        }
        mesh.addPrimitive(new Primitive(new Float32Array(vertices), new Uint16Array(indices), material));
    }
    return { mesh, half };
}

export function addClueProps(scene: Scene) {
    const display = (part: string) => scene.getEntityByName("R05_GeneratorCodeSign__Display_" + part)
        ?.getComponent(Mesh)?.getPrimitivesByMaterial(BasicMaterial);
    const frame = display("Frame");
    const amber = display("EmissiveBorder")?.[0]?.material;
    if (!frame || frame.length < 3 || !amber) return;
    const [dark, steel, casing] = frame.map(primitive => primitive.material);

    function place(name: string, prop: ReturnType<typeof makeProp>, x: number, z: number, yaw: number) {
        const entity = new Entity();
        entity.name = name;
        const transform = new Transform(TransformType.Free);
        transform.location = [x, prop.half[1], z];
        transform.rotation = quat.fromEuler(quat.create(), 0, yaw, 0);
        transform.scale = prop.half;
        entity.addComponent(transform);
        entity.addComponent(prop.mesh);
        entity.addComponent(new BoxCollider());
        scene.addEntity(entity);
    }

    // Two vented transformer bays between the Power entrance and the code display.
    const transformer: Part[] = [
        [dark, [0, 0, 0], [3.26, 2.26, 1.38]],
        [steel, [0, -1.14, 0], [3.4, 0.18, 1.56]],
        [steel, [0, 1.14, 0], [3.4, 0.18, 1.56]]
    ];
    for (const side of [-1, 1]) {
        transformer.push([casing, [side * 1.62, 0, 0], [0.16, 2.1, 1.48]]);
        for (const x of [-0.8, 0.8]) {
            transformer.push(
                [casing, [x, 0, side * 0.71], [1.46, 1.99, 0.06]],
                [dark, [x, 0.1, side * 0.75], [1.16, 1.42, 0.04]],
                [amber, [x, -0.8, side * 0.75], [0.42, 0.045, 0.03]]
            );
            for (let i = 0; i < 10; i++) {
                transformer.push([steel, [x, -0.48 + i * 0.13, side * 0.78], [1.04, 0.055, 0.04]]);
            }
        }
    }
    place("R05_Transformer", makeProp([1.7, 1.23, 0.8], transformer), -18.2, -15, 90);

    // Fixed cargo stacks leave the loose puzzle cubes on the right accessible.
    const cargo: Part[] = [];
    for (const y of [-0.8, 0, 0.8]) {
        cargo.push([casing, [0, y, 0], [1.62, 0.76, 0.64]]);
        for (const side of [-1, 1]) {
            cargo.push(
                [dark, [0, y + side * 0.32, 0], [1.66, 0.16, 0.68]],
                [steel, [side * 0.58, y, 0], [0.1, 0.8, 0.7]],
                [dark, [0, y + 0.12, side * 0.33], [0.38, 0.09, 0.02]]
            );
        }
    }
    const stack = makeProp([0.83, 1.2, 0.35], cargo);
    place("R06_StorageA_Cargo", stack, 24.9, -19.56, 0);
    place("R07_SideRoom_Cargo", stack, 20.25, -26.2, -90);
}
