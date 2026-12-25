import { vec3 } from "gl-matrix";
import { BoxCollider } from "../components/BoxCollider.ts";
import { SignalState } from "../components/SignalState.ts";
import { Transform } from "../components/Transform.ts";
import type { GlTF } from "../parsers/GLTFData.ts";
import type { Scene } from "../Scene.ts";
import { getBoxHitDistance, getWorldBoxBounds, type BoxBounds } from "./BoxCollisionSystem.ts";
import { getHeldCubeCollider } from "./CubeCarrySystem.ts";
import { setSignalActive } from "./SignalSystem.ts";
import { createHubDisplay, createStorageDisplay } from "./CodeDisplay.ts";

type Keypad = {
    kind: "hub" | "storage";
    terminal: SignalState;
    code: string;
    showResult: () => void;
    bounds: BoxBounds;
    pedestal: Transform;
};

type Hub = {
    central: Keypad;
    storage: Keypad;
    target?: Keypad;
    plateB: SignalState;
    clueB: Transform;
    powerPlate: SignalState;
    secondPlate: SignalState;
    lever: SignalState;
    generatorDoor: SignalState;
};

// The exported display is blank. Its reward is separate from the A/B clues.
const storageOutput = "36";
const hubs = new WeakMap<Scene, Hub>();

function createKeypad(scene: Scene, terminal: SignalState, code: string, kind: Keypad["kind"],
    showResult: () => void): Keypad {
    const proxy = scene.getEntityByName(`COL_${terminal.id}`)?.getComponent(Transform);
    const pedestal = proxy && scene.getEntitiesByComponent(BoxCollider)
        .find(entity => entity.getComponent(BoxCollider)?.source === proxy)?.getComponent(Transform);
    if (!pedestal) throw Error(`Missing keypad collision proxy: ${terminal.id}`);
    const bounds = getWorldBoxBounds(pedestal);
    // The player collider ends at the pedestal. Include the tilted screen in the E target.
    bounds.max[1] += 0.45;
    for (const axis of [0, 2]) {
        bounds.min[axis] -= 0.12;
        bounds.max[axis] += 0.12;
    }
    return { terminal, code, pedestal, bounds, kind, showResult };
}

export function initializeHub(scene: Scene, map: GlTF) {
    const terminal = scene.getEntityByName("R02_FourDigitKeypad")?.getComponent(SignalState);
    if (!terminal) return;
    function signal(name: string) {
        const state = scene.getEntityByName(name)?.getComponent(SignalState);
        if (!state) throw Error(`Missing hub signal: ${name}`);
        return state;
    }

    const extras = (name: string) => map.nodes?.find(node => node.name === name)?.extras;
    const sign = map.nodes?.find(node => /^R05_.*CodeSign$/.test(node.name ?? ""));
    const power = String(sign?.extras?.display_text).match(/\d{2}$/)?.[0];
    const storageA = extras("R06_StorageAClue")?.clue_value;
    const storageB = extras("R06_StorageBClue")?.clue_value;
    const input = `${storageA}${storageB}`;
    if (!power || !/^\d{2}$/.test(input) || input === storageOutput) {
        throw Error("The hub requires a generator code and two storage clues distinct from the output.");
    }
    const clue = scene.getEntityByName("R06_StorageBClue__Digit");
    const clueB = clue?.getComponent(Transform);
    if (!clue || !clueB) throw Error("Missing Storage B digit.");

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
    const code = power + storageOutput;
    hubs.set(scene, {
        central: createKeypad(scene, terminal, code, "hub", createHubDisplay(scene, code)),
        storage: createKeypad(scene, signal("R06_TwoDigitKeypad"), input, "storage",
            createStorageDisplay(scene, clue, input, storageOutput)),
        plateB: signal("R06_StorageBPlate"),
        clueB,
        powerPlate,
        secondPlate: signal("R04_PressurePlate"),
        lever,
        generatorDoor: signal("R04_ExitDoor")
    });
}

export function updatePuzzleSignals(scene: Scene) {
    const hub = hubs.get(scene);
    if (!hub) return;
    if (Boolean(hub.clueB.scale[0]) !== hub.plateB.active) {
        hub.clueB.scale = hub.plateB.active ? [1, 1, 1] : [0, 0, 0];
    }
    // The first plate powers the second room's circuit.
    if (!hub.generatorDoor.source) {
        hub.generatorDoor.active = hub.powerPlate.active && hub.secondPlate.active && hub.lever.active;
    }
}

export function getKeypadInteractionTarget(scene: Scene) {
    const hub = hubs.get(scene);
    if (!hub?.target) return;
    const { bounds, kind } = hub.target;
    return { bounds, kind, locked: kind === "hub" && !hub.storage.terminal.active };
}

export function updateKeypadTarget(scene: Scene, camera: Transform) {
    const hub = hubs.get(scene);
    if (!hub) return;
    hub.target = undefined;
    if (getHeldCubeCollider(scene)) return;
    const forward = vec3.normalize(vec3.create(), vec3.subtract(vec3.create(), camera.target, camera.location));
    for (const keypad of [hub.central, hub.storage]) {
        if (keypad.terminal.active) continue;
        const hit = getBoxHitDistance(camera.location, forward, keypad.bounds, 3);
        if (hit === undefined) continue;
        const blocked = scene.getEntitiesByComponent(BoxCollider).some(entity => {
            const box = entity.getComponent(Transform)!;
            return box !== keypad.pedestal && getBoxHitDistance(camera.location, forward, getWorldBoxBounds(box), hit) !== undefined;
        });
        if (!blocked) {
            hub.target = keypad;
            return keypad;
        }
    }
}

export function submitKeypadCode(scene: Scene, digits: string) {
    const hub = hubs.get(scene);
    const keypad = hub?.target;
    if (!hub || !keypad || keypad.terminal.active || getKeypadInteractionTarget(scene)?.locked) return false;
    if (digits !== keypad.code) return false;
    setSignalActive(scene, keypad.terminal.id, true);
    keypad.showResult();
    return true;
}
