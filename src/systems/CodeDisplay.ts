import type { vec3 } from "gl-matrix";
import { Mesh } from "../components/Mesh.ts";
import { Transform, TransformType } from "../components/Transform.ts";
import { BasicMaterial, type Material } from "../data/Material.ts";
import { floatsPerVertex, Primitive } from "../data/Primitive.ts";
import { Entity } from "../Entity.ts";
import type { GlTF } from "../parsers/GLTFData.ts";
import type { Scene } from "../Scene.ts";

// Seven segments in display-local coordinates, clockwise from the top, then the middle.
const segments: Record<string, [number, number]> = {
    a: [0, 0.26], b: [0.11, 0.13], c: [0.11, -0.13], d: [0, -0.26],
    e: [-0.11, -0.13], f: [-0.11, 0.13], g: [0, 0]
};
const glyphs = ["abcdef", "bc", "abdeg", "abcdg", "bcfg", "acdfg", "acdefg", "abc", "abcdefg", "abcdfg"];

export function connectHubLights(map: GlTF) {
    // Isolate the indicator materials before the renderer uploads them.
    for (const node of map.nodes ?? []) {
        if (node.name?.startsWith("R09_ExitKeypad__Display_Emissive")) {
            node.extras = { ...node.extras, signal_id: node.name, signal_source: "R09_ExitPressurePlate", state_indicator: "red" };
        }
        if (/^R09_(LeftDoor|ExitDoor)__Door_Indicator_/.test(node.name ?? "")) {
            node.extras = { ...node.extras, state_indicator: "red" };
        }
        if (node.name?.startsWith("R02_CenterGate__") &&
            (node.extras?.emission_material === "Keypad_Status_Red" || node.name.endsWith("LockBadge__Display_EmissiveBorder"))) {
            node.extras = { ...node.extras, state_indicator: "red" };
        }
    }
}

function materialOf(entity: Entity) {
    const material = entity.getComponent(Mesh)?.getPrimitivesByMaterial(BasicMaterial)?.[0].material;
    if (!material) throw Error(`Missing display material: ${entity.name}`);
    return material;
}

function geometry(code: string, pitch: number, beveled: boolean) {
    const vertices: number[] = [];
    const indices: number[] = [];
    function polygon(points: number[][]) {
        const start = vertices.length / floatsPerVertex;
        for (const [x, y] of points) vertices.push(x, y, 0, 0, 0, 1, 0, 0, 1, 0, 0);
        for (let i = 2; i < points.length; i++) indices.push(start, start + i - 1, start + i);
    }

    for (const [i, digit] of Array.from(code).entries()) {
        if (digit === "✓") {
            polygon([[-0.32, 0], [-0.09, -0.23], [-0.09, -0.07], [-0.24, 0.08]]);
            polygon([[-0.09, -0.23], [0.30, 0.16], [0.22, 0.24], [-0.09, -0.07]]);
            continue;
        }
        if (digit === " ") continue;
        for (const segment of glyphs[Number(digit)]) {
            const [x, y] = segments[segment];
            const center = (i - (code.length - 1) / 2) * pitch + (beveled && digit === "1" ? 0 : x);
            if (beveled) {
                // Inset the beveled ends so neighboring illuminated segments stay distinct.
                const r = x === 0 ? 0.10 : 0.12;
                const t = 0.022;
                polygon([[-r, 0], [t-r, -t], [r-t, -t], [r, 0], [r-t, t], [t-r, t]]
                    .map(([u, v]) => x === 0 ? [center + u, y + v] : [center - v, y + u]));
                continue;
            }
            const w = x === 0 ? 0.11 : 0.025;
            const h = x === 0 ? 0.025 : 0.13;
            polygon([[center - w, y - h], [center + w, y - h], [center + w, y + h], [center - w, y + h]]);
        }
    }

    return { vertices, indices };
}

// Replace baked digits before GPU upload. Keep the material and transform
// of the original sign, including Storage B's initially hidden scale.
export function setClueDigits(scene: Scene, name: string, value: string, origin: vec3,
    scale: [number, number], keepSymbol = false) {
    const parts = displayPart(scene, name).getComponent(Mesh)?.getPrimitivesByMaterial(BasicMaterial);
    if (!parts?.length) throw Error("Missing clue geometry: " + name);
    const original = parts[0];
    const { vertices, indices } = geometry(value, 0.4, true);
    for (let i = 0; i < vertices.length; i += floatsPerVertex) {
        vertices[i] = vertices[i] * scale[0] + origin[0];
        vertices[i + 1] = vertices[i + 1] * scale[1] + origin[1];
        vertices[i + 2] = origin[2];
    }
    if (keepSymbol) {
        // The GLB combines the outline and digit. Only the digit lies entirely
        // inside the central 20 cm radius of the sign in local coordinates.
        const v = original.vertices;
        const remap = new Map<number, number>();
        for (let i = 0; i < original.indices.length; i += 3) {
            const tri = original.indices.subarray(i, i + 3);
            if (tri.every(j => Math.hypot(v[j * floatsPerVertex], v[j * floatsPerVertex + 1]) < 0.2)) continue;
            for (const j of tri) {
                if (!remap.has(j)) {
                    remap.set(j, vertices.length / floatsPerVertex);
                    vertices.push(...v.subarray(j * floatsPerVertex, (j + 1) * floatsPerVertex));
                }
                indices.push(remap.get(j)!);
            }
        }
    }
    parts[0] = new Primitive(new Float32Array(vertices), new Uint16Array(indices), original.material);
}

function readout(scene: Scene, parent: Entity, material: Material, code: string,
    location: vec3, scale: vec3, label = code === "✓" ? "Check" : "Digits", slots?: Transform[], slotSpacing?: number) {
    const pitch = slotSpacing ? slotSpacing / scale[0] : 0.4;
    // Reserve all seven segments for each digit. Edits reuse the same WebGPU buffers.
    const { vertices, indices } = geometry(slots ? "8".repeat(code.length) : code, pitch, !!slotSpacing);
    const originalScales = slots?.map(slot => slot.scale);
    const mesh = new Mesh();
    const primitive = new Primitive(new Float32Array(vertices), new Uint16Array(indices), material);
    mesh.addPrimitive(primitive);
    const digits = new Entity();
    digits.name = `${parent.name}__${label}`;
    digits.parent = parent;
    const transform = new Transform(TransformType.Free);
    transform.location = location;
    transform.scale = [0, 0, 0];
    digits.addComponent(transform);
    digits.addComponent(mesh);
    scene.addEntity(digits);
    let previous: string | undefined;
    return (value = code) => {
        if (value === previous) return;
        previous = value;
        if (slots && originalScales) {
            slots.forEach((slot, i) => { slot.scale = value[i] === " " ? originalScales[i] : [0, 0, 0]; });
            const next = geometry(value, pitch, !!slotSpacing);
            primitive.vertices.set(next.vertices);
            // Collapse unused triangles so no strokes survive a backspace.
            primitive.vertices.fill(0, next.vertices.length);
            mesh.verticesDirty = true;
        }
        transform.scale = value.trim() ? scale : [0, 0, 0];
    };
}

function displayPart(scene: Scene, name: string) {
    const entity = scene.getEntityByName(name);
    if (!entity) throw Error(`Missing display part: ${name}`);
    return entity;
}

export function createStorageDisplay(scene: Scene, clue: Entity, input: string, output: string) {
    const screen = displayPart(scene, "R06_StorageCodeDisplay");
    const pad = displayPart(scene, "R06_TwoDigitKeypad__Keypad_Display");
    const status = materialOf(displayPart(scene, "R06_TwoDigitKeypad__Keypad_Status"));
    const slots = ["Left", "Right"].map(side =>
        displayPart(scene, `R06_TwoDigitKeypad__Keypad_Digit_${side}`).getComponent(Transform)!);

    // The terminal confirms A/B. The wall shows the separate reward for the hub.
    const showInput = readout(scene, pad, status, input, [0, -0.06, 0.062], [0.375, 0.24, 1], "Digits", slots);
    const showOutput = readout(scene, screen, materialOf(clue), output, [0, 0, 0.067], [1, 1, 1]);
    return { showInput, showResult: showOutput };
}

export function createHubDisplay(scene: Scene, code: string) {
    const part = (name: string) => displayPart(scene, name);
    const screen = part("R02_SecurityDisplay__Artwork");
    const pad = part("R02_FourDigitKeypad__Keypad4_Display");
    const badge = part("R02_CenterGate__LockBadge");
    const badgeFace = part("R02_CenterGate__LockBadge__Display_Screen");
    const unlockedFace = part("R02_SecurityDisplay__Display_Screen").getComponent(Mesh)!;
    const status = materialOf(part("R02_FourDigitKeypad__Keypad4_Status"));
    const placeholders = [
        part("R02_CenterGate__LockBadge__Artwork"),
        part("R02_SecurityDisplay__Instruction")
    ];
    // Match the existing slot centres in each model's local coordinate system.
    const slots = [1, 2, 3, 4].map(i => part(`R02_FourDigitKeypad__Keypad4_Digit_${i}`).getComponent(Transform)!);
    const showPad = readout(scene, pad, status, code, [0, -0.055, 0.062], [0.25, 0.24, 1], "Digits", slots);
    function row(name: string, value: string, y: number) {
        const cells = [1, 2].map(i => part(`R02_SecurityDisplay__${name}Slot${i}`));
        return readout(scene, screen, materialOf(cells[0]), value, [0.438, y, 0.073], [0.365, 0.215, 1],
            name + "Digits", cells.map(cell => cell.getComponent(Transform)!));
    }
    const showPower = row("Power", code.slice(0, 2), 0.10);
    const showStorage = row("Storage", code.slice(2), -0.078);
    function showInput(value: string) {
        showPad(value);
        showPower(value.slice(0, 2));
        showStorage(value.slice(2));
    }
    const reveal = [
        readout(scene, badge, status, "✓", [0, 0, 0.094], [1.12, 0.91, 1]),
        readout(scene, screen, status, "✓", [0, -0.316, 0.073], [0.32, 0.32, 1])
    ];
    function showResult() {
        // Both displays use the same panel geometry. Swap the red backing for the neutral screen.
        badgeFace.addComponent(unlockedFace);
        for (const entity of placeholders) entity.getComponent(Transform)!.scale = [0, 0, 0];
        for (const show of reveal) show();
    }
    return { showInput, showResult };
}

export function createExitDisplay(scene: Scene, code: string) {
    const screen = displayPart(scene, "R09_ExitKeypad");
    const cyan = materialOf(displayPart(scene, "R09_ExitKeypad__Icon_Circle"));
    // The four slots are 0.28 m apart in the wall display's local coordinates.
    const showInput = readout(scene, screen, cyan, code, [0, -0.1865, 0.078], [0.29, 0.235, 1], "Digits", [], 0.28);
    return { showInput };
}
