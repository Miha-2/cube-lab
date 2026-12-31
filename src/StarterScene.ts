import { Light, LightType } from "./components/Light.ts";
import { Mesh } from "./components/Mesh.ts";
import { BasicMaterial } from "./data/Material.ts";
import { floatsPerVertex } from "./data/Primitive.ts";
import { mat4, quat, vec3, vec4 } from "gl-matrix";
import { BoxCollider } from "./components/BoxCollider.ts";
import { Carryable } from "./components/Carryable.ts";
import { PressurePlate } from "./components/PressurePlate.ts";
import { Camera } from "./components/Camera.ts";
import { Transform, TransformType } from "./components/Transform.ts";
import { Entity } from "./Entity.ts";
import { GLTFParser } from "./parsers/GLTFParser.ts";
import { connectRoomWiring } from "./RoomWiring.ts";
import { initializeLasers } from "./systems/LaserSystem.ts";
import { addDoorLinings } from "./DoorLinings.ts";
import { addClueProps } from "./ClueProps.ts";
import type { Scene } from "./Scene.ts";
import { playerEyeHeight } from "./systems/GameSystem.ts";
import { computeTransforms } from "./systems/TransformSystem.ts";
import { syncBoxColliders } from "./systems/BoxCollisionSystem.ts";
import { updateSlidingDoors } from "./systems/PressurePlateSystem.ts";
import { initializeCubeCarry } from "./systems/CubeCarrySystem.ts";
import { connectHubLights } from "./systems/CodeDisplay.ts";
import { initializeBridges } from "./systems/BridgeSystem.ts";
import { initializeHub } from "./systems/HubSystem.ts";

function addOverheadLight(scene: Scene) {
    const source = new Entity();
    source.name = "Overhead fill";
    const light = new Light(LightType.Directional);
    light.color = [0.68, 0.84, 1];
    light.intensity = 0.44;
    const transform = new Transform(TransformType.Free);
    transform.rotation = quat.fromEuler(quat.create(), -55, 35, 0);
    source.addComponent(transform);
    source.addComponent(light);
    scene.addEntity(source);
}

async function textureMetal(scene: Scene) {
    const size = 128;
    const floorPixels = new Uint8ClampedArray(size * size * 4);
    const normals = new Uint8ClampedArray(floorPixels.length);
    const shell = new Uint8ClampedArray(floorPixels.length);
    // Each one-metre tile slopes gently down into its existing recessed seams.
    function bevel(pixel: number) {
        const edge = Math.min(pixel, size - 1 - pixel);
        return (pixel < size / 2 ? -1 : 1) * Math.max(0, 5 - edge) * 0.095;
    }
    let seed = 47;
    function grain() {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
    }
    for (let y = 0; y < size; y++) {
        const brush = 246 + 6 * grain();
        for (let x = 0; x < size; x++) {
            const i = (y * size + x) * 4;
            const nx = bevel(x), ny = bevel(y);
            const scale = 127 / Math.hypot(nx, ny, 1);
            // Pack tangent normal XY and tile height into RGB. Integrating the
            // linear bevel slope gives a quadratic drop towards the grout.
            const drop = Math.max(Math.abs(nx), Math.abs(ny)) / (5 * 0.095);
            normals.set([128 + nx * scale, 128 + ny * scale, 255 * (1 - drop * drop), 255], i);
            const tile = 244 + 8 * grain() - 34 * Math.max(Math.abs(nx), Math.abs(ny));
            floorPixels.set([tile - 3, tile, tile + 3, 255], i);
            const satin = brush + 3 * grain();
            shell.set([satin, satin, satin, 255], i);
        }
    }
    const [tileColor, tileNormal, satinColor] = await Promise.all(
        [floorPixels, normals, shell].map(data => createImageBitmap(new ImageData(data, size, size)))
    );
    for (const entity of scene.getEntitiesByComponent(Mesh)) {
        const parts = entity.getComponent(Mesh)!.getPrimitivesByMaterial(BasicMaterial);
        if (!parts?.length) continue;
        const cube = entity.getComponent(Carryable);
        const floor = /^R\d+_(Annex|Entry|Far|Landing|Pit)?Floor(_|$)/.test(entity.name ?? "");
        if (!cube && !floor) continue;
        // Only the first primitive of each floor module is the flat tile surface.
        for (const part of floor ? [parts[0]] : parts) {
            const original = part.material as BasicMaterial;
            const metal = floor ? tileColor : satinColor;
            if (original.baseTexture === metal || vec4.squaredLength(original.emission)) continue;
            // Keep the shared wall materials and emissive cube faces intact.
            const surface = new BasicMaterial(metal, original.baseColor);
            if (floor) surface.normalTexture = tileNormal;
            surface.environmentStrength = original.environmentStrength;
            part.material = surface;
            // Floors have no UVs and some cube panels have collapsed UVs.
            // Project along the dominant local normal so the pattern follows carried cubes.
            const v = part.vertices;

            for (let i = 0; i < v.length; i += floatsPerVertex) {
                if (floor) {
                    // U follows +X and V follows cross(+Y, +X) = -Z.
                    v[i + 6] = v[i];
                    v[i + 7] = -v[i + 2];
                    v.set([1, 0, 0], i + 8);
                    continue;
                }
                const nx = Math.abs(v[i + 3]), ny = Math.abs(v[i + 4]), nz = Math.abs(v[i + 5]);
                v[i + 6] = nx > Math.max(ny, nz) ? v[i + 2] : v[i];
                v[i + 7] = ny >= Math.max(nx, nz) ? v[i + 2] : v[i + 1];
            }
        }
    }
}

function addMapColliders(scene: Scene) {
    const proxies = scene.getEntitiesByComponent(BoxCollider);
    if (proxies.length === 0) {
        throw Error("The map has no collision boxes. Re-export map.blend with Custom Properties enabled.");
    }
    for (const proxy of proxies) {
        // Keep the authored transform in the Blender hierarchy and resolve physics in world space.
        const box = proxy.getComponent(BoxCollider)!;
        box.source = proxy.getComponent(Transform)!;
        proxy.removeComponent(BoxCollider);
        const collider = new Entity();
        collider.name = `${proxy.name} physics`;
        const transform = new Transform(TransformType.Free);
        collider.addComponent(transform);
        collider.addComponent(box);
        scene.addEntity(collider);
        // A collision proxy follows the visual part it is parented to in Blender.
        for (let owner = proxy.parent; owner; owner = owner.parent) {
            const plate = owner.getComponent(PressurePlate);
            if (plate) plate.collider = transform;
            const carryable = owner.getComponent(Carryable);
            if (carryable) {
                carryable.collider = transform;
                break;
            }
        }
    }
    syncBoxColliders(scene);
}

// Downloads the map, reporting the received fraction when the server sends its size.
async function downloadMap(url: string, onProgress?: (fraction: number) => void) {
    const response = await fetch(url);
    if (!response.ok) {
        throw Error(`Could not load map: ${response.status} ${response.statusText}`);
    }
    const total = Number(response.headers.get("Content-Length"));
    const reader = response.body?.getReader();
    // Compressed responses report the compressed size, so only trust it for identity encoding.
    const encoded = (response.headers.get("Content-Encoding") ?? "identity") !== "identity";
    if (!onProgress || !reader || !(total > 0) || encoded) {
        reader?.releaseLock();
        return new Uint8Array(await response.arrayBuffer());
    }
    const data = new Uint8Array(total);
    let received = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (received + value.length > total) throw Error("The map download is larger than announced.");
        data.set(value, received);
        received += value.length;
        onProgress(received / total);
    }
    if (received !== total) throw Error("The map download ended early.");
    return data;
}

export async function createStarterScene(onProgress?: (fraction: number) => void) {
    const parser = new GLTFParser();
    await parser.setBinary(await downloadMap("data/map/map.glb", onProgress));
    connectRoomWiring(parser.data);
    connectHubLights(parser.data);
    const scene = await parser.parseScene(parser.data.scene ?? 0);
    if (!scene) {
        throw Error("The exported map does not contain a playable scene.");
    }
    addOverheadLight(scene);
    await textureMetal(scene);
    addDoorLinings(scene);
    addClueProps(scene);
    computeTransforms(scene);
    addMapColliders(scene);
    initializeBridges(scene);
    initializeCubeCarry(scene);
    initializeLasers(scene, parser.data);
    initializeHub(scene, parser.data);
    updateSlidingDoors(scene);

    const spawn = scene.getEntityByName("R01_PlayerSpawn")?.getComponent(Transform);
    if (!spawn) throw Error("The map is missing its R01_PlayerSpawn marker.");
    // The spawn marker sits at foot level.
    const spawnPosition = mat4.getTranslation(vec3.create(), spawn.worldMatrix);
    spawnPosition[1] += playerEyeHeight;
    const camera = new Entity();
    camera.name = "PlayerCamera";
    const cameraTransform = new Transform(TransformType.LookAt);
    cameraTransform.location = spawnPosition;
    cameraTransform.target = vec3.add(vec3.create(), spawnPosition, [0, 0, -1]);
    cameraTransform.up = [0, 1, 0];
    camera.addComponent(cameraTransform);
    const verticalFov = 65 * Math.PI / 180;
    camera.addComponent(new Camera(1, verticalFov, 0.1, 100));
    scene.addEntity(camera);

    return scene;
}
