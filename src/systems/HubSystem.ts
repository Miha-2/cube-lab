import { vec3 } from "gl-matrix";
import { BoxCollider } from "../components/BoxCollider.ts";
import { SignalState } from "../components/SignalState.ts";
import { Transform } from "../components/Transform.ts";
import type { GlTF } from "../parsers/GLTFData.ts";
import type { Scene } from "../Scene.ts";
import { getBoxHitDistance, getWorldBoxBounds, type BoxBounds } from "./BoxCollisionSystem.ts";
import { getHeldCubeCollider } from "./CubeCarrySystem.ts";
import { setSignalActive } from "./SignalSystem.ts";
import { createExitDisplay, createHubDisplay, createStorageDisplay } from "./CodeDisplay.ts";

type Keypad = {
    kind: "hub" | "storage" | "exit";
    symbols?: string[];
    terminal: SignalState;
    code: string;
    showInput: (digits: string) => void;
    showResult?: () => void;
    bounds: BoxBounds;
    pedestal: Transform;
};

type Hub = {
    sideDoors: { door: SignalState; position: vec3 }[];
    central: Keypad;
    storage: Keypad;
    target?: Keypad;
    plateB: SignalState;
    clueB: Transform;
    firstLaser: SignalState;
    firstDoor: SignalState;
    secondLaser: SignalState;
    secondPlate: SignalState;
    lever: SignalState;
    generatorDoor: SignalState;
    fence: Transform;
    fenceBounds: BoxBounds;
    fencePlate: SignalState;
    fenceLatch: SignalState;
    exit: Keypad;
    exitPlate: SignalState;
};

// The exported display is blank. Its reward is separate from the A/B clues.
const storageOutput = "36";
const hubs = new WeakMap<Scene, Hub>();

function mapCollider(scene: Scene, name: string) {
    const proxy = scene.getEntityByName(name)?.getComponent(Transform);
    const collider = proxy && scene.getEntitiesByComponent(BoxCollider)
        .find(entity => entity.getComponent(BoxCollider)?.source === proxy)?.getComponent(Transform);
    if (!collider) throw Error(`Missing hub collider: ${name}`);
    return collider;
}

function createKeypad(scene: Scene, terminal: SignalState, code: string, kind: Keypad["kind"],
    display: Pick<Keypad, "showInput" | "showResult">): Keypad {
    const pedestal = mapCollider(scene, `COL_${terminal.id}`);
    const bounds = getWorldBoxBounds(pedestal);
    if (kind === "exit") return { terminal, code, pedestal, bounds, kind, ...display };
    // The player collider ends at the pedestal. Include the tilted screen in the E target.
    bounds.max[1] += 0.45;
    for (const axis of [0, 2]) {
        bounds.min[axis] -= 0.12;
        bounds.max[axis] += 0.12;
    }
    return { terminal, code, pedestal, bounds, kind, ...display };
}

// Match the order on the wall to the four symbol/number signs exported with the rooms.
function exitCombination(map: GlTF, order: string) {
    const icons: Record<string, string> = { triangle: "△", diamond: "◇", circle: "○", square: "□" };
    const clues = new Map<string, string>();
    for (const node of map.nodes ?? []) {
        const pair = String(node.extras?.symbol_number_pair ?? "").match(/_([a-z]+)_(\d)$/i);
        if (pair) clues.set(pair[1].toLowerCase(), pair[2]);
    }
    const names = order.toLowerCase().split(/\s*,\s*/);
    if (names.length !== 4 || names.some(name => !icons[name] || !clues.has(name))) {
        throw Error("Missing exit symbols or matching clues.");
    }
    return { code: names.map(name => clues.get(name)).join(""), symbols: names.map(name => icons[name]) };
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

    const sideDoors = ["R02_PowerDoor", "R02_StorageDoor"].map(name => {
        const door = signal(name);
        door.active = false;
        return { door, position: scene.getEntityByName(name)!.getComponent(Transform)!.location };
    });
    // From the entrance, the exported -35° pose points right (B). Switching on selects left (A).
    const selector = signal("R06_FreestandingLever");
    selector.active = false;
    for (const side of ["A", "B"]) {
        const door = signal(`R06_Storage${side}Door`);
        door.source = selector.id;
        door.invertSource = side === "B";
        for (const segment of ["Lead", "Coupler", "Door"]) {
            signal(`R06_Cable_Lever${side}_${segment}`).source = door.id;
        }
    }

    const fence = scene.getEntityByName("R07_FenceGate")?.getComponent(Transform);
    if (!fence) throw Error("Missing Central Hub gate.");
    signal("R07_SideRoomDoor").source = signal("R07_LaserBeam").id;
    signal("R09_LeftDoor").source = signal("R08_LaserBeam").id;
    const exit = signal("R09_ExitKeypad");
    const combination = exitCombination(map, String(extras(exit.id)?.symbol_order));
    const code = power + storageOutput;
    hubs.set(scene, {
        sideDoors,
        central: createKeypad(scene, terminal, code, "hub", createHubDisplay(scene, code)),
        storage: createKeypad(scene, signal("R06_TwoDigitKeypad"), input, "storage",
            createStorageDisplay(scene, clue, input, storageOutput)),
        plateB: signal("R06_StorageBPlate"),
        clueB,
        firstLaser: signal("R03_LaserBeam"),
        firstDoor: signal("R03_D1"),
        secondLaser: signal("R04_LaserBeam"),
        secondPlate: signal("R04_PressurePlate"),
        lever: signal("R04_FreestandingLever"),
        generatorDoor: signal("R04_ExitDoor"),
        fence,
        fenceBounds: getWorldBoxBounds(mapCollider(scene, "COL_R07_FenceGate")),
        fencePlate: signal("R07_PressurePlate"),
        fenceLatch: signal("R09_WallLever"),
        exit: {
            ...createKeypad(scene, exit, combination.code, "exit", createExitDisplay(scene, combination.code)),
            symbols: combination.symbols
        },
        exitPlate: signal("R09_ExitPressurePlate")
    });
}

function overlaps(a: BoxBounds, b: BoxBounds) {
    return a.min[0] < b.max[0] && a.max[0] > b.min[0] &&
        a.min[1] < b.max[1] && a.max[1] > b.min[1] &&
        a.min[2] < b.max[2] && a.max[2] > b.min[2];
}

function updateCentralRoom(hub: Hub, bodies: BoxBounds[], dt: number) {
    const [x, y, z] = hub.fence.location;
    const target = hub.fencePlate.active || hub.fenceLatch.active ? -hub.fenceBounds.max[1] - 0.05 : 0;
    if (y === target || (y < target && bodies.some(box => overlaps(box, hub.fenceBounds)))) return false;
    const step = 3 * dt;
    hub.fence.location = [x, y + Math.max(-step, Math.min(step, target - y)), z];
    return true;
}

export function updatePuzzleSignals(scene: Scene, player: BoxBounds, bodies: BoxBounds[], dt: number) {
    const hub = hubs.get(scene);
    if (!hub) return false;
    const center = vec3.lerp(vec3.create(), player.min, player.max, 0.5);
    for (const { door, position } of hub.sideDoors) {
        door.active = Math.hypot(center[0] - position[0], center[2] - position[2]) <= 3;
    }
    if (Boolean(hub.clueB.scale[0]) !== hub.plateB.active) {
        hub.clueB.scale = hub.plateB.active ? [1, 1, 1] : [0, 0, 0];
    }
    hub.firstDoor.active = hub.firstLaser.active || hub.lever.active;
    hub.generatorDoor.active = hub.secondPlate.active && hub.secondLaser.active;
    return updateCentralRoom(hub, bodies, dt);
}

export function getKeypadInteractionTarget(scene: Scene) {
    const hub = hubs.get(scene);
    if (!hub?.target) return;
    const { bounds, kind } = hub.target;
    const locked = (kind === "hub" && !hub.storage.terminal.active) || (kind === "exit" && !hub.exitPlate.active);
    return { bounds, kind, locked, symbols: hub.target.symbols, showInput: hub.target.showInput };
}

export function updateKeypadTarget(scene: Scene, camera: Transform) {
    const hub = hubs.get(scene);
    if (!hub) return;
    hub.target = undefined;
    if (getHeldCubeCollider(scene)) return;
    const forward = vec3.normalize(vec3.create(), vec3.subtract(vec3.create(), camera.target, camera.location));
    for (const keypad of [hub.central, hub.storage, hub.exit]) {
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
    keypad.showInput(digits);
    keypad.showResult?.();
    return true;
}
