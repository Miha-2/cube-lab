import { quat, vec3, vec4 } from "gl-matrix";
import { BoxCollider } from "../components/BoxCollider.ts";
import { Mesh } from "../components/Mesh.ts";
import { ProceduralAnimation, ProceduralAnimationChannel } from "../components/ProceduralAnimation.ts";
import { Transform, TransformType } from "../components/Transform.ts";
import { BasicMaterial } from "../data/Material.ts";
import { floatsPerVertex as stride, Primitive } from "../data/Primitive.ts";
import { Entity } from "../Entity.ts";
import type { Scene } from "../Scene.ts";
import { playSound } from "../Sound.ts";
import { getBoxHitDistance, getWorldBoxBounds, type BoxBounds } from "./BoxCollisionSystem.ts";
import { getHeldCubeCollider } from "./CubeCarrySystem.ts";

const columns = 80, rows = 56;
const covers = [
    { name: "R05_GeneratorCloth", x: -21.829, z: -15.96, yaw: 0, width: 2.72, top: 2.25, slitX: 32, slitY: 28 },
    { name: "R06_StorageACloth", x: 25, z: -20.829, yaw: -90, width: 1.632, top: 2.35, slitX: 40, slitY: 18 }
];
type Cover = typeof covers[number];

async function canvasMaterial() {
    // Woven canvas, double-stitched edges and a worn safety stripe along the hem.
    const width = 512, height = 320;
    const pixels = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const edge = Math.min(x, width - x, y, height - y);
            const stitch = (edge === 5 || edge === 10) && (x + y) % 7 < 5;
            const stripe = y > 267 && y < 289 && (x + y) % 42 < 21;
            const weave = ((x * 17 + y * 31 + x * y) % 19) + ((x ^ y) & 1) * 9;
            const color = stitch ? [230, 202, 143] : stripe || edge < 13 ? [32, 38, 42] : [163, 91, 24];
            pixels.set([color[0] + weave, color[1] + weave, color[2] + weave, 255], (y * width + x) * 4);
        }
    }
    return new BasicMaterial(await createImageBitmap(new ImageData(pixels, width, height)), vec4.fromValues(1, 1, 1, 1));
}

function drape(vertices: Float32Array, time: number, cover: Cover) {
    for (let i = 0; i < vertices.length; i += stride) {
        const u = vertices[i + 6], v = vertices[i + 7];
        // The left clip pulls free first. The loose edge billows out as the other clips release.
        const t = Math.max(0, time - .15 * u);
        const release = Math.min(1, t / .86);
        const sag = Math.sin(4 * Math.PI * u) ** 2;
        const fold = Math.sin(43 * u + 2 * v) + .45 * Math.sin(77 * u - 3 * v);
        const length = 1.74 + .055 * Math.sin(22 * u) + .024 * Math.sin(113 * u);
        const top = cover.top - .09 * sag;
        // Ease the last part of the drop as the hem drags across the floor.
        const remaining = top - .5 * 9.81 * t * t;
        const lift = remaining > .45 ? remaining : Math.max(0, remaining + .45) ** 2 / 1.8;
        const height = lift - length * v;
        const pull = Math.sin(Math.PI * Math.min(1, t / .78));
        const wave = .22 + .075 * Math.sin(17 * u + 7 * v - 14 * t);

        // A rounded bend turns the falling sheet out onto the floor. The bend
        // relaxes after impact, leaving a few uneven diagonal creases.
        const settle = Math.min(1, Math.max(0, (t - .66) / .34));
        const radius = .22 * (1 - settle) ** 2;
        const bend = Math.sqrt(height * height + radius * radius);
        const laid = (bend - height) / 2;
        const contact = Math.min(1, laid * 4 + settle);
        const skew = v + .17 * Math.sin(5 * u + 2 * v) - .22 * u;
        const ridge = Math.exp(-65 * (skew - .48) ** 2);
        const wrinkles = .018 * (1 + Math.sin(18 * u + 8 * v)) + .07 * ridge + .012 * (1 + fold * .6);
        vertices[i] = .041 * fold + pull * wave + (.68 + .065 * Math.sin(7 * u)) * laid
            + release * (.12 + .06 * Math.sin(8 * u + 3 * v));
        vertices[i + 1] = .016 + (bend + height) / 2 + contact * wrinkles;
        vertices[i + 2] = cover.width * (.5 - u) + .035 * v * Math.sin(12 * u + 5 * v) + .1 * pull
            + release * (.11 * Math.sin(6 * u + 2 * v) + .028 * Math.cos(20 * u + 6 * v));
    }
    // Surface derivatives follow the folds as the same sheet turns from vertical to horizontal.
    const across: vec3 = [0, 0, 0], down: vec3 = [0, 0, 0], normal: vec3 = [0, 0, 0];
    const row = (columns + 1) * stride;
    for (let i = 0; i < vertices.length; i += stride) {
        const left = i % row === 0 ? i : i - stride;
        const right = i % row === row - stride ? i : i + stride;
        const up = i < row ? i : i - row;
        const below = i + row >= vertices.length ? i : i + row;
        for (let axis = 0; axis < 3; axis++) {
            across[axis] = vertices[right + axis] - vertices[left + axis];
            down[axis] = vertices[below + axis] - vertices[up + axis];
        }
        vec3.cross(normal, down, across);
        vec3.normalize(normal, normal);
        vertices.set(normal, i + 3);
    }
}

export async function addCloths(scene: Scene) {
    const canvas = await canvasMaterial();
    for (const cover of covers) addCloth(scene, cover, canvas);
}

function addCloth(scene: Scene, cover: Cover, canvas: BasicMaterial) {
    const entity = new Entity();
    entity.name = cover.name;
    const mesh = new Mesh();
    const vertices = new Float32Array((columns + 1) * (rows + 1) * stride);
    const indices: number[] = [];
    for (let y = 0; y <= rows; y++) {
        for (let x = 0; x <= columns; x++) {
            const a = y * (columns + 1) + x;
            vertices.set([x / columns, y / rows, 0, 0, -1], a * stride + 6);
            if (x === columns || y === rows) continue;
            // Cut a jagged slit across part of the first digit and fray the lower edge.
            const slit = Math.abs(y - cover.slitY + .42 * (x - cover.slitX) + .5 * Math.sin(x));
            if (slit < 2.3 - .34 * Math.abs(x - cover.slitX)) continue;
            if (y > rows - 11 + 3 * Math.abs(x - 11) || y > rows - 8 + 2 * Math.abs(x - 61)) continue;
            const b = a + columns + 1;
            indices.push(a, b, a + 1, a + 1, b, b + 1);
        }
    }
    drape(vertices, 0, cover);
    mesh.addPrimitive(new Primitive(vertices, new Uint16Array(indices), canvas));
    const transform = new Transform(TransformType.Free);
    transform.location = [cover.x, 0, cover.z];
    transform.rotation = quat.fromEuler(quat.create(), 0, cover.yaw, 0);
    const target = new Transform(TransformType.Free);
    target.rotation = transform.rotation;
    target.scale = [.09, .88, cover.width / 2];
    target.location = [cover.x, cover.top - .88, cover.z];
    entity.addComponent(new ClothTarget(getWorldBoxBounds(target)));
    const motion = new ProceduralAnimationChannel((_, dt, time, duration) => {
        const elapsed = Math.min(time + dt, duration);
        drape(vertices, elapsed, cover);
        mesh.verticesDirty = true;
        if (elapsed === duration) motion.pause();
    }, 1.16, false);
    entity.addComponent(new ProceduralAnimation([motion], entity));
    entity.addComponent(transform);
    entity.addComponent(mesh);
    scene.addEntity(entity);
}

class ClothTarget {
    constructor(readonly bounds: BoxBounds) {}
}

export function updateCloth(scene: Scene, camera: Transform, interact: boolean) {
    if (getHeldCubeCollider(scene)) return;
    for (const entity of scene.getEntitiesByComponent(ClothTarget)) {
        const { bounds } = entity.getComponent(ClothTarget)!;
        if (camera.location[0] > bounds.max[0] + 3 || camera.location[0] < bounds.min[0] - 3) continue;
        const forward = vec3.subtract(vec3.create(), camera.target, camera.location);
        vec3.normalize(forward, forward);
        const hit = getBoxHitDistance(camera.location, forward, bounds, 3);
        if (hit === undefined || scene.getEntitiesByComponent(BoxCollider).some(box =>
            getBoxHitDistance(camera.location, forward, getWorldBoxBounds(box.getComponent(Transform)!), hit) !== undefined)) continue;
        if (interact) {
            entity.removeComponent(ClothTarget);
            entity.getComponent(ProceduralAnimation)!.playAll();
            playSound("cloth");
        }
        return "cloth";
    }
}
