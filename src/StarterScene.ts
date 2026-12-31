import { mat4, vec3 } from "gl-matrix";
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
