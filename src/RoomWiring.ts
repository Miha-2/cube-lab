import type { GlTF, Node } from "./parsers/GLTFData.ts";

export function connectRoomWiring(map: GlTF) {
    const nodes = map.nodes;
    const roots = map.scenes?.[map.scene ?? 0]?.nodes;
    if (!nodes || !roots) return;
    const find = (name: string) => nodes.find(node => node.name === name);
    const segment = (name: string, source: Node, template: Node | undefined, translation: Node["translation"],
        rotation: Node["rotation"], scale?: Node["scale"]) => {
        if (!template?.children) throw Error(`Missing cable template for ${name}`);
        const children = template.children.map(index => {
            const part = nodes[index];
            return nodes.push({ ...part, name: part.name?.replace(template.name!, name) }) - 1;
        });
        roots.push(nodes.push({
            name, children, translation, rotation, scale,
            extras: { signal_id: name, signal_source: source.extras?.signal_id }
        }) - 1);
    };

    const cable = (name: string, source: Node, shape: "x" | "z" | "corner", x: number, z: number, length: number,
        turn = Math.PI / 2) => {
        const corner = shape === "corner";
        const template = find(corner ? "R04_PlateCable_PlateTurn" : "R04_PlateCable_PlateLead");
        const angle = shape === "x" ? 0 : turn;
        segment(name, source, template, [x, 0.002, z], [0, Math.sin(angle / 2), 0, Math.cos(angle / 2)],
            [length, 1, corner ? length : 1]);
    };

    // Keep the cable meshes as templates for other rooms, but omit their Power instances.
    for (let i = roots.length - 1; i >= 0; i--) {
        const name = nodes[roots[i]].name ?? "";
        if (/^R0[34]_PlateCable_/.test(name) || name === "R07_Cube_01") roots.splice(i, 1);
    }

    // The wall lever lacks the housing proxy used for E interaction on floor levers.
    const wallLever = find("R09_WallLever");
    if (wallLever?.children && !find("COL_R09_WallLever")) {
        wallLever.children.push(nodes.push({
            name: "COL_R09_WallLever",
            extras: { collision_type: "box" },
            translation: [0, 0, 0.1],
            scale: [0.3, 0.32, 0.1]
        }) - 1);
    }

    const elbow = 0.25;
    const display = find("R09_ExitKeypad");
    const exitPlate = find("R09_ExitPressurePlate");
    if (display?.children && display.translation && exitPlate?.translation) {
        display.children.push(nodes.push({
            name: "COL_R09_ExitKeypad",
            extras: { collision_type: "box" },
            translation: [0, 0, 0.05],
            scale: [0.8, 0.5, 0.05]
        }) - 1);

        const riser = find("R09_Cable_Keypad_Riser");
        const wall = find("R09_Cable_Keypad_Wall");
        // Feed the display at its near edge, separate from the existing output to the exit.
        const [px, , pz] = exitPlate.translation;
        const [kx, , kz] = display.translation;
        const inputZ = kz + 0.8;
        cable("R09_PlateLead", exitPlate, "z", px, (pz + inputZ + elbow) / 2, pz - inputZ - elbow);
        cable("R09_PlateTurn", exitPlate, "corner", px, inputZ, 2 * elbow, Math.PI);
        cable("R09_PlateFeed", exitPlate, "x", (px + elbow + kx - 0.55) / 2, inputZ, kx - 0.55 - px - elbow);
        segment("R09_PlateRiser", exitPlate, riser, [kx - 0.05, 0, inputZ], [0, 0, 0, 1]);
        segment("R09_PlateWall", exitPlate, wall, [kx - 0.01, 0.8, inputZ], [0, 0, Math.SQRT1_2, Math.SQRT1_2], [0.53, 1, 1]);
    }

    // Trace both Central Hub circuits on the floor using the existing signal lights.
    const hubPlate = find("R07_PressurePlate");
    const fence = find("R07_FenceGate");
    if (hubPlate?.translation && fence?.translation) {
        const [x, , z] = hubPlate.translation;
        const length = z - fence.translation[2];
        cable("R07_PlateToFence", hubPlate, "z", x, z - length / 2, length);
    }
    const receiver = find("R07_LaserReceiver");
    const sideDoor = find("R07_SideRoomDoor");
    if (receiver?.translation && sideDoor?.translation) {
        const [x, , z] = receiver.translation;
        const [doorX, , doorZ] = sideDoor.translation;
        const endX = doorX - 0.12;
        const endZ = doorZ - 1.2;
        cable("R07_ReceiverLead", sideDoor, "x", (x + endX - elbow) / 2, z, endX - elbow - x);
        cable("R07_ReceiverTurn", sideDoor, "corner", endX, z, 2 * elbow);
        cable("R07_ReceiverDoor", sideDoor, "z", endX, (z + elbow + endZ) / 2, endZ - z - elbow);
    }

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

    const door = find("R04_ExitDoor");
    for (const index of door?.children ?? []) {
        const light = nodes[index];
        if (light.name?.includes("__Door_Indicator_")) {
            light.extras = { ...light.extras, state_indicator: "red" };
        }
    }
}
