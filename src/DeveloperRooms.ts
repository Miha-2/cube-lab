import { vec3 } from "gl-matrix";
import { BoxCollider } from "./components/BoxCollider.ts";
import { SlidingDoor } from "./components/SlidingDoor.ts";
import { getBoxHitDistance, getWorldBoxBounds } from "./systems/BoxCollisionSystem.ts";
import { heldOpen } from "./systems/HubSystem.ts";
import type { Scene } from "./Scene.ts";
import { Transform } from "./components/Transform.ts";
import { playerEyeHeight } from "./systems/GameSystem.ts";

// Start inside each puzzle, including rooms behind doors that close on reset.
const rooms: [id: string, name: string, x: number, z: number, lookX: number, lookZ: number][] = [
    ["lever", "01 · Ročica", 8.7, -3.9, 9.92, -2.2],
    ["hub", "02 · Osrednja vrata", 12.37, -15.5, 12.37, -17.2],
    ["laser", "03 · Laser", 1, -15, -3, -15],
    ["power", "04 · Napajanje", -6.9, -15, -11, -15],
    ["generator", "05 · Generator", -15.3, -15, -21, -15],
    ["storage", "06 · Skladišče", 17.65, -15, 19.55, -15],
    ["a", "06 · Skladišče A", 25, -17.7, 25, -21],
    ["b", "06 · Skladišče B", 25, -12.4, 26, -9.5],
    ["gate", "07 · Ograja", 10, -23.3, 10, -29],
    ["side", "07 · Stranska soba", 18.3, -26, 22, -26],
    ["bridge", "08 · Most", 10, -31, 10, -38],
    ["landing", "08 · Za mostom", 10, -41, 10, -46],
    ["wall", "09 · Stenska ročica", 13, -47, 14.65, -54],
    ["exit", "09 · Izhod", 7, -47, 7, -54],
    ["keypad", "09 · Tipkovnica", 9.5, -50.79, 11, -50.79],
];

export function enableDeveloperRooms(scene: Scene) {
    const camera = scene.getEntityByName("PlayerCamera")!.getComponent(Transform)!;
    const url = new URL(location.href);
    const select = document.createElement("select");
    select.add(new Option("01 · Začetek", ""));
    for (const [id, name, x, z, lookX, lookZ] of rooms) {
        select.add(new Option(name, id));
        if (url.searchParams.get("room") !== id) continue;
        select.value = id;
        camera.location = [x, playerEyeHeight, z];
        camera.target = [lookX, id === "keypad" ? 1.64 : 1.15, lookZ];
        if (id === "keypad") {
            // Power the terminal through its real plate so typing and validation still work.
            const plate = scene.getEntityByName("R09_ExitPressurePlate")!.getComponent(Transform)!;
            scene.getEntityByName("R07_Cube_03")!.getComponent(Transform)!.location =
                [plate.location[0], 0.7, plate.location[2]];
        }
    }
    const label = document.createElement("label");
    label.append("DEV · Nov začetek", select);
    const hint = document.createElement("small");
    hint.textContent = "DEV · Poglej proti vratom ali ograji in pritisni O za odpiranje.";
    document.getElementById("settings-game")!.prepend(label, hint);
    select.onchange = () => {
        if (select.value) url.searchParams.set("room", select.value);
        else url.searchParams.delete("room");
        location.replace(url);
    };

    // Match the live physics boxes to their door roots, including the separate lowering fence.
    const owners = new Map<Transform, Transform>();
    for (const entity of scene.getEntitiesByComponent(Transform)) {
        const panel = entity.parent;
        if (panel?.getComponent(SlidingDoor)) {
            owners.set(entity.getComponent(Transform)!, panel.parent!.getComponent(Transform)!);
        }
    }
    owners.set(scene.getEntityByName("COL_R07_FenceGate")!.getComponent(Transform)!,
        scene.getEntityByName("R07_FenceGate")!.getComponent(Transform)!);
    const targets = new Map<Transform, Transform>();
    for (const box of scene.getEntitiesByComponent(BoxCollider)) {
        const owner = owners.get(box.getComponent(BoxCollider)!.source!);
        if (owner) targets.set(box.getComponent(Transform)!, owner);
    }

    return () => {
        const forward = vec3.subtract(vec3.create(), camera.target, camera.location);
        vec3.normalize(forward, forward);
        let nearest = 3;
        let door: Transform | undefined;
        for (const [collider, owner] of targets) {
            if (heldOpen.has(owner)) continue;
            const bounds = getWorldBoxBounds(collider);
            // The crosshair can land in the gap between closed leaves.
            for (const axis of [0, 2]) {
                bounds.min[axis] -= .015;
                bounds.max[axis] += .015;
            }
            const hit = getBoxHitDistance(camera.location, forward, bounds, nearest);
            if (hit === undefined) continue;
            nearest = hit;
            door = owner;
        }
        if (door) heldOpen.add(door);
    };
}
