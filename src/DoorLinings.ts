import type { GlTF } from "./parsers/GLTFData.ts";

// The frame has two separate trims. Close the exposed slide pocket between them.
export function addDoorLinings(map: GlTF) {
    const { nodes, meshes } = map;
    if (!nodes || !meshes) return;

    let liningMesh: number | undefined;
    for (const door of nodes) {
        if (door.extras?.source_asset !== "SlidingDoor_Root" || !door.children) continue;
        const parts = door.children.map(index => nodes[index]);
        const frame = parts.find(part => part.name?.endsWith("__Door_Frame"));
        if (frame?.mesh === undefined) continue;

        // The posts and header already have box proxies in door-local coordinates.
        for (const part of parts) {
            if (part.extras?.collision_type !== "box" || !part.scale || !part.translation) continue;
            if (liningMesh === undefined) {
                if (part.mesh === undefined) continue;
                const material = meshes[frame.mesh].primitives[1]?.material;
                const box = meshes[part.mesh].primitives[0];
                liningMesh = meshes.length;
                meshes.push({ primitives: [{ ...box, material }] });
            }
            const [x, y] = part.translation;
            const [width, height] = part.scale;
            // The rear trim ends at 15 mm and the front trim starts at 155 mm.
            door.children.push(nodes.length);
            nodes.push({
                name: `${part.name}__Lining`,
                mesh: liningMesh,
                translation: [x, y, 0.085],
                scale: [width, height, 0.07]
            });
        }
    }
}
