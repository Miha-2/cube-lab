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
    const leftDoor = find("R09_LeftDoor");
    const display = find("R09_ExitKeypad");
    const exitPlate = find("R09_ExitPressurePlate");
    if (wallLever?.translation && leftDoor?.translation && display?.children && display.translation && exitPlate?.translation) {
        // Replace the exported return wire to R07 with a local route outside both doorways.
        for (let i = roots.length - 1; i >= 0; i--) {
            if (nodes[roots[i]].name?.startsWith("R09_Cable_Lever_")) roots.splice(i, 1);
        }
        leftDoor.extras = { ...leftDoor.extras, signal_source: wallLever.extras?.signal_id };
        const bottom = find("R09_WallLever__WallLever_Cable_Bottom");
        const right = find("R09_WallLever__WallLever_Cable_Right");
        if (bottom && right) {
            bottom.extras = right.extras;
            right.extras = undefined;
        }
        wallLever.extras = { ...wallLever.extras, intended_target: leftDoor.name };
        display.children.push(nodes.push({
            name: "COL_R09_ExitKeypad",
            extras: { collision_type: "box" },
            translation: [0, 0, 0.05],
            scale: [0.8, 0.5, 0.05]
        }) - 1);

        const riser = find("R09_Cable_Keypad_Riser");
        const wall = find("R09_Cable_Keypad_Wall");
        const [x, , z] = wallLever.translation;
        const doorX = leftDoor.translation[0] + 1.2;
        const row = leftDoor.translation[2] + 0.42;
        // Rotate the straight section up the wall with its light facing into the room.
        segment("R09_LeverWall", wallLever, wall, [x, 0.82, z], [0.5, 0.5, 0.5, 0.5], [0.6, 1, 1]);
        segment("R09_LeverRiser", wallLever, riser, [x, 0, z + 0.04], [0, Math.SQRT1_2, 0, Math.SQRT1_2]);
        cable("R09_LeverLead", wallLever, "z", x, (z + 0.54 + row - elbow) / 2, row - elbow - z - 0.54);
        cable("R09_LeverTurn", wallLever, "corner", x, row, 2 * elbow, 0);
        cable("R09_LeverCross", wallLever, "x", (doorX + x) / 2, row, x - doorX - 2 * elbow);
        cable("R09_LeverDoorTurn", wallLever, "corner", doorX, row, 2 * elbow, -Math.PI / 2);
        cable("R09_LeverDoor", wallLever, "z", doorX, row - 0.4, 0.3);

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

    // Keep one cube for the fence and make the laser room the source of the crossing cube.
    const spareCube = roots.findIndex(index => nodes[index].name === "R07_Cube_02");
    if (spareCube >= 0) roots.splice(spareCube, 1);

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
