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
            // Laser signals are registered by node name in initializeLasers.
            extras: { signal_id: name, signal_source: source.extras?.signal_id ?? source.name }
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

    // Keep the cable meshes as templates, removing the old plate-to-plate circuit.
    for (let i = roots.length - 1; i >= 0; i--) {
        const name = nodes[roots[i]].name ?? "";
        if (/^R0[34]_PlateCable_/.test(name) || name === "R07_Cube_01") roots.splice(i, 1);
    }

    // Each input lights its own run, even when the door needs a second input.
    const entrance = find("R03_D1");
    const firstDoor = entrance?.translation;
    const receiver1 = find("R03_LaserReceiver")?.translation;
    const laser1 = find("R03_LaserBeam");
    if (firstDoor && receiver1 && laser1) {
        cable("R03_LaserToDoor", laser1, "x", (receiver1[0] + firstDoor[0]) / 2, receiver1[2],
            receiver1[0] - firstDoor[0]);
    }

    // Return the latch to the back of D1 along the perimeter, clear of the plate.
    const lever = find("R04_FreestandingLever");
    if (firstDoor && lever?.translation) {
        const [x, , z] = lever.translation;
        const wallZ = -10.45;
        const turnX = firstDoor[0] - 1.15;
        const jambZ = firstDoor[2] + 1.2;
        cable("R04_LatchLead", lever, "z", x, (z + wallZ - 0.5) / 2, wallZ - z - 0.5);
        cable("R04_LatchTurn", lever, "corner", x, wallZ, 1, -Math.PI / 2);
        cable("R04_LatchWall", lever, "x", (x + turnX) / 2, wallZ, turnX - x - 1);
        cable("R04_LatchReturn", lever, "corner", turnX, wallZ, 1, 0);
        cable("R04_LatchFeed", lever, "z", turnX, (wallZ + jambZ) / 2, wallZ - jambZ - 1);
        cable("R04_LatchElbow", lever, "corner", turnX, jambZ, 1, Math.PI);
        cable("R04_LatchToDoor", lever, "x", (turnX + 0.5 + firstDoor[0]) / 2, jambZ, firstDoor[0] - turnX - 0.5);
    }

    // Feed opposite jambs of D2. Neither line passes through the beam or the other input.
    const door = find("R04_ExitDoor");
    const feedDoor = (name: string, source: Node | undefined, device: Node | undefined, side: 1 | -1) => {
        if (!door?.translation || !source || !device?.translation) return;
        const [x, , z] = device.translation;
        const [doorX, , doorZ] = door.translation;
        const jambZ = doorZ + side * 1.2;
        const endZ = jambZ + side * 0.5;
        cable(name + "Lead", source, "z", x, (z + endZ) / 2, Math.abs(z - endZ));
        cable(name + "Turn", source, "corner", x, jambZ, 1, side > 0 ? Math.PI / 2 : 0);
        cable(name + "ToDoor", source, "x", (x - 0.5 + doorX) / 2, jambZ, x - 0.5 - doorX);
    };
    const plate = find("R04_PressurePlate");
    feedDoor("R04_Plate", plate, plate, 1);
    feedDoor("R04_Laser", find("R04_LaserBeam"), find("R04_LaserReceiver"), -1);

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
        // End the lead inside the fixed socket on the near side of the floor channel.
        const length = z - (fence.translation[2] + 0.3);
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

    for (const gate of [entrance, door]) {
        for (const index of gate?.children ?? []) {
            const light = nodes[index];
            if (light.name?.includes("__Door_Indicator_")) {
                light.extras = { ...light.extras, state_indicator: "red" };
            }
        }
    }
}
