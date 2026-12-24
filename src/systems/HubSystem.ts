import { vec3 } from "gl-matrix";
import { BoxCollider } from "../components/BoxCollider.ts";
import { SignalState } from "../components/SignalState.ts";
import { Transform } from "../components/Transform.ts";
import type { GlTF } from "../parsers/GLTFData.ts";
import type { Scene } from "../Scene.ts";
import { getBoxHitDistance, getWorldBoxBounds, type BoxBounds } from "./BoxCollisionSystem.ts";
import { getHeldCubeCollider } from "./CubeCarrySystem.ts";
import { setSignalActive } from "./SignalSystem.ts";

type Hub = {
    terminal: SignalState;
    code: string;
    bounds: BoxBounds;
    pedestal: Transform;
    powerPlate: SignalState;
    secondPlate: SignalState;
    lever: SignalState;
    generatorDoor: SignalState;
};

const hubs = new WeakMap<Scene, Hub>();

export function initializeHub(scene: Scene, map: GlTF) {
    const terminal = scene.getEntityByName("R02_FourDigitKeypad")?.getComponent(SignalState);
    if (!terminal) return;
    function signal(name: string) {
        const state = scene.getEntityByName(name)?.getComponent(SignalState);
        if (!state) throw Error(`Missing hub signal: ${name}`);
        return state;
    }

    // The security display orders the generator sign first, then Storage A and B.
    const extras = (name: string) => map.nodes?.find(node => node.name === name)?.extras;
    const sign = map.nodes?.find(node => /^R05_.*CodeSign$/.test(node.name ?? ""));
    const power = String(sign?.extras?.display_text).match(/\d{2}$/)?.[0];
    const storageA = extras("R06_StorageAClue")?.clue_value;
    const storageB = extras("R06_StorageBClue")?.clue_value;
    const code = `${power}${storageA}${storageB}`;
    if (!/^\d{4}$/.test(code)) throw Error("The hub requires a generator code and two storage clues.");

    const proxy = scene.getEntityByName("COL_R02_FourDigitKeypad")?.getComponent(Transform);
    const pedestal = proxy && scene.getEntitiesByComponent(BoxCollider)
        .find(entity => entity.getComponent(BoxCollider)?.source === proxy)?.getComponent(Transform);
    if (!pedestal) throw Error("The hub keypad needs a collision proxy.");
    const bounds = getWorldBoxBounds(pedestal);
    // The player collider ends at the pedestal. Include the tilted screen in the E target.
    bounds.max[1] += 0.45;
    bounds.max[2] += 0.12;

    for (const id of ["R02_PowerDoor", "R02_StorageDoor"]) {
        const door = signal(id);
        if (!door.source) door.active = true;
    }
    const powerPlate = signal("R03_PressurePlate");
    const firstDoor = signal("R03_D1");
    if (!firstDoor.source) firstDoor.source = powerPlate.id;
    const lever = scene.getEntitiesByComponent(SignalState)
        .find(entity => /^R04_.*Lever$/.test(entity.name ?? ""))?.getComponent(SignalState);
    if (!lever) throw Error("Missing generator room lever.");
    hubs.set(scene, {
        terminal, code, pedestal, bounds, powerPlate,
        secondPlate: signal("R04_PressurePlate"),
        lever,
        generatorDoor: signal("R04_ExitDoor")
    });
}

// The cable from the first plate powers the second room's circuit.
export function updatePowerRoute(scene: Scene) {
    const hub = hubs.get(scene);
    if (hub && !hub.generatorDoor.source) {
        hub.generatorDoor.active = hub.powerPlate.active && hub.secondPlate.active && hub.lever.active;
    }
}

export function getKeypadInteractionTarget(scene: Scene) {
    return hubs.get(scene)?.bounds;
}

export function canUseKeypad(scene: Scene, camera: Transform) {
    const hub = hubs.get(scene);
    if (!hub || hub.terminal.active || getHeldCubeCollider(scene)) return false;
    const forward = vec3.normalize(vec3.create(), vec3.subtract(vec3.create(), camera.target, camera.location));
    const hit = getBoxHitDistance(camera.location, forward, hub.bounds, 3);
    if (hit === undefined) return false;
    return !scene.getEntitiesByComponent(BoxCollider).some(entity => {
        const box = entity.getComponent(Transform)!;
        return box !== hub.pedestal && getBoxHitDistance(camera.location, forward, getWorldBoxBounds(box), hit) !== undefined;
    });
}

export function submitHubCode(scene: Scene, digits: string) {
    const hub = hubs.get(scene);
    if (!hub || digits !== hub.code) return false;
    setSignalActive(scene, hub.terminal.id, true);
    return true;
}
