import type { GlTF, Node } from "./parsers/GLTFData.ts";

// Floor coordinates in metres. The span runs from pillar centre to pillar centre.
const barriers: [name: string, axis: "x" | "z", x: number, z: number, span: number, height: number][] = [
    // Introduce the beam between the first cube and its plate.
    ["R01_Training", "x", 2.45, -3.65, 3.4, 0.75],

    // Power: cross the existing beam, then lift the cube before approaching the plate.
    ["R03_Approach", "x", 0, -13.75, 3, 0.9],
    ["R03_PlateGuard", "x", -1.25, -16.35, 4.4, 1.45],
    ["R04_Generator", "x", -11.2, -14.2, 4.4, 1.55],

    // Storage: clear the low beam in A, then turn into the lobby past a higher beam.
    ["R06_StorageA", "x", 25.55, -18.25, 4, 0.9],
    ["R06_StorageLobby", "z", 21.3, -15, 3.1, 1.55],

    // Separate the main cube supply, side room and bridge landing from their targets.
    ["R07_PlateApproach", "x", 5.85, -25.52, 4.3, 1.35],
    ["R07_SideRoute", "z", 14.3, -26, 4.2, 1.55],
    ["R08_Landing", "x", 9.95, -41.25, 3.7, 1.6],
    ["R08_PlateApproach", "z", 12.65, -42.85, 3.5, 1.2],
    ["R09_ExitPlate", "z", 6.35, -48.75, 3.7, 1.6]
];

export function addLaserBarriers(map: GlTF) {
    const nodes = map.nodes;
    const roots = map.scenes?.[map.scene ?? 0]?.nodes;
    if (!nodes || !roots) return;
    const emitter = nodes.find(node => node.name === "R04_LaserEmitter");
    const receiver = nodes.find(node => node.name === "R04_LaserReceiver");
    const beam = nodes.find(node => node.name === "R04_LaserBeam");
    if (!emitter || !receiver || !beam) return;

    // The exported beam spans the sockets of two pillars spaced three metres apart.
    const socket = 0.2445;
    const beamLength = 3 - 2 * socket;
    for (const [name, axis, x, z, span, height] of barriers) {
        const rotation: Node["rotation"] = axis === "z" ? [0, Math.SQRT1_2, 0, Math.SQRT1_2] : [0, 0, 0, 1];
        const dx = axis === "x" ? span / 2 : 0;
        const dz = axis === "z" ? -span / 2 : 0;
        const pillar = (template: Node, side: number) => {
            const id = name + "_" + template.extras?.source_asset;
            // Each pillar needs its own collision proxy parented to the scaled mesh.
            const children = template.children?.map(index => {
                const proxy = nodes[index];
                return nodes.push({ ...proxy, name: "COL_" + id }) - 1;
            });
            roots.push(nodes.length);
            nodes.push({
                ...template, name: id, children, rotation,
                translation: [x + side * dx, 0, z + side * dz],
                scale: [1, height / 0.75, 1]
            });
        };
        pillar(emitter, -1);
        pillar(receiver, 1);
        roots.push(nodes.length);
        nodes.push({
            ...beam, name: name + "_LaserBeam", rotation,
            translation: [x, height, z],
            scale: [(span - 2 * socket) / beamLength, 1, 1]
        });
    }
}
