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

    // A shallow backing keeps the camera clear of the screen and supports the cloth rail.
    const rail: Part[] = [
        [dark, [0, 1.09, 0], [2.94, .08, .16]],
        [steel, [0, 1.14, 0], [2.98, .02, .17]]
    ];
    for (let i = 0; i <= 4; i++) {
        const x = (i - 2) * .68;
        rail.push([steel, [x, 1.04, .08], [.095, .16, .08]], [amber, [x, 1.06, .124], [.045, .023, .008]]);
    }
    place("R05_CurtainRail", makeProp([1.49, 1.15, .12], rail), -21.88, -15.96, 90);

    const narrowRail: Part[] = rail.map(([material, [x, y, z], [w, h, d]]) =>
        [material, [x * .6, y + .05, z], [w * .6, h, d]]);
    place("R06_CurtainRail", makeProp([.9, 1.2, .12], narrowRail), 25, -20.88, 0);

    // Low capacitor bank on the side wall leaves a clear aisle to the display.
    const bank: Part[] = [
        [dark, [0, -.45, 0], [2.54, .16, .84]],
        [steel, [0, -.35, 0], [2.48, .04, .8]]
    ];
    for (const x of [-.9, -.3, .3, .9]) {
        bank.push([casing, [x, .045, 0], [.48, .75, .6]],
            [steel, [x, .45, 0], [.52, .06, .66]],
            [dark, [x, .04, .31], [.34, .54, .04]],
            [amber, [x, .23, .334], [.22, .04, .01]]);
        for (let i = 0; i < 5; i++) bank.push([steel, [x, -.14 + i * .065, .34], [.28, .024, .045]]);
    }
    place("R05_Capacitors", makeProp([1.27, .53, .42], bank), -19.58, -10.73, 0);

    // The remaining cargo stack sits in the side room.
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
    place("R07_SideRoom_Cargo", makeProp([0.83, 1.2, 0.35], cargo), 20.25, -26.2, -90);
}
