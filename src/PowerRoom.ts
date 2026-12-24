import type { GlTF, Node } from "./parsers/GLTFData.ts";

// The exported cable ends at the second plate. Reuse its meshes for the two outputs.
export function connectPowerRoom(map: GlTF) {
    const nodes = map.nodes;
    const roots = map.scenes?.[map.scene ?? 0]?.nodes;
    if (!nodes || !roots) return;
    const find = (name: string) => nodes.find(node => node.name === name);
    const plate = find("R04_PressurePlate");
    const lever = find("R04_FreestandingLever");
    const door = find("R04_ExitDoor");
    if (!plate?.translation || !lever?.translation || !door?.translation) return;

    for (const index of door.children ?? []) {
        const light = nodes[index];
        if (light.name?.includes("__Door_Indicator_")) {
            light.extras = { ...light.extras, state_indicator: "red" };
        }
    }

    const cable = (name: string, source: Node, shape: "x" | "z" | "corner", x: number, z: number, length: number) => {
        const corner = shape === "corner";
        const template = find(corner ? "R04_PlateCable_PlateTurn" : "R04_PlateCable_PlateLead");
        if (!template?.children) throw Error(`Missing Power cable template for ${name}`);
        const children = template.children.map(index => {
            const part = nodes[index];
            return nodes.push({ ...part, name: part.name?.replace(template.name!, name) }) - 1;
        });
        const index = nodes.length;
        nodes.push({
            name, children,
            translation: [x, 0.002, z],
            rotation: shape !== "x" ? [0, Math.SQRT1_2, 0, Math.SQRT1_2] : [0, 0, 0, 1],
            scale: [length, 1, corner ? length : 1],
            extras: { signal_id: name, signal_source: source.extras?.signal_id }
        });
        roots.push(index);
    };

    const [plateX] = plate.translation;
    const [leverX, , leverZ] = lever.translation;
    const [doorX, , doorZ] = door.translation;
    // Align the elbow with the near door light and tuck the ends under the device bases.
    const elbow = 0.25;
    const endZ = doorZ + 1.2;
    cable("R04_PlateToLever", plate, "x", (plateX + leverX) / 2, leverZ, plateX - leverX);
    cable("R04_LeverToDoor", door, "z", leverX, (leverZ + endZ + elbow) / 2, leverZ - endZ - elbow);
    cable("R04_DoorTurn", door, "corner", leverX, endZ, 2 * elbow);
    cable("R04_DoorLead", door, "x", (leverX - elbow + doorX) / 2, endZ, leverX - elbow - doorX);
}
