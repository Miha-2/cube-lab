import type { GlTF, Node } from "./parsers/GLTFData.ts";

export function connectRoomWiring(map: GlTF) {
    const nodes = map.nodes;
    const roots = map.scenes?.[map.scene ?? 0]?.nodes;
    if (!nodes || !roots) return;
    const find = (name: string) => nodes.find(node => node.name === name);
    const cable = (name: string, source: Node, shape: "x" | "z" | "corner", x: number, z: number, length: number) => {
        const corner = shape === "corner";
        const template = find(corner ? "R04_PlateCable_PlateTurn" : "R04_PlateCable_PlateLead");
        if (!template?.children) throw Error(`Missing floor cable template for ${name}`);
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

    const elbow = 0.25;
    // Keep the Storage B clue behind the partition while its plate sits in the lobby.
    const storagePlate = find("R06_StorageBPlate");
    const floor = find("R06_Cable_Plate_Floor");
    const divider = find("R06_WingFront_10");
    if (storagePlate?.translation && floor?.translation && floor.scale && divider?.translation) {
        const [screenX, , z] = storagePlate.translation;
        const x = divider.translation[0] - 1.2;
        storagePlate.translation[0] = x;

        // Follow the floor through the wall, then turn into the original display riser.
        const endZ = floor.translation[2] + floor.scale[0] / 2;
        const length = screenX - elbow - x;
        cable("R06_Cable_Plate_Lead", storagePlate, "x", x + length / 2, z, length);
        cable("R06_Cable_Plate_Turn", storagePlate, "corner", screenX, z, 2 * elbow);
        floor.translation[2] = (endZ + z + elbow) / 2;
        floor.scale[0] = endZ - z - elbow;
    }

    // The exported Power cable ends at the second plate. Reuse its meshes for the two outputs.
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

    const [plateX] = plate.translation;
    const [leverX, , leverZ] = lever.translation;
    const [doorX, , doorZ] = door.translation;
    // Align the elbow with the near door light and tuck the ends under the device bases.
    const endZ = doorZ + 1.2;
    cable("R04_PlateToLever", plate, "x", (plateX + leverX) / 2, leverZ, plateX - leverX);
    cable("R04_LeverToDoor", door, "z", leverX, (leverZ + endZ + elbow) / 2, leverZ - endZ - elbow);
    cable("R04_DoorTurn", door, "corner", leverX, endZ, 2 * elbow);
    cable("R04_DoorLead", door, "x", (leverX - elbow + doorX) / 2, endZ, leverX - elbow - doorX);
}
