import type { vec3 } from "gl-matrix";
import { BoxCollider } from "../components/BoxCollider.ts";
import { Transform } from "../components/Transform.ts";
import type { Scene } from "../Scene.ts";
import { getWorldBoxBounds } from "../systems/BoxCollisionSystem.ts";

// Full-height, solid wall sections only. Never span a doorway or a moving panel.
export function labWalls(scene: Scene) {
    const walls = [];
    for (const entity of scene.getEntitiesByComponent(BoxCollider)) {
        if (!/^COL_.*Wall.* physics$/.test(entity.name ?? "")) continue;
        const { min, max } = getWorldBoxBounds(entity.getComponent(Transform)!);
        if (min[1] > .001 || max[1] < 2.999) continue;
        const axis = max[0] - min[0] < .21 ? 0 : 2;
        const side = 2 - axis;
        if (max[axis] - min[axis] > .21 || max[side] - min[side] < .9) continue;
        walls.push({ axis, plane: (max[axis] + min[axis]) / 2, left: min[side], right: max[side] });
    }
    walls.sort((a, b) => a.axis - b.axis || a.plane - b.plane || a.left - b.left);
    const spans: typeof walls = [];
    for (const wall of walls) {
        const last = spans[spans.length - 1];
        if (last && last.axis === wall.axis && last.plane === wall.plane && wall.left <= last.right + .001) {
            last.right = Math.max(last.right, wall.right);
        } else spans.push(wall);
    }
    return spans;
}

// Project each nearby wall's edges away from the eye. Cull only boxes
// entirely inside that volume, including both their nearest and farthest corners.
export function wallTest(walls: ReturnType<typeof labWalls>, eye: vec3) {
    const shadows: { axis: number; distance: number; sign: number; lo: number; hi: number; top: number; bottom: number }[] = [];
    if (eye[1] <= .02 || eye[1] >= 2.98) return;
    for (const { axis, plane, left, right } of walls) {
        const delta = plane - eye[axis];
        const distance = Math.abs(delta);
        const offset = eye[2 - axis];
        if (distance < .15 || distance > 10 || left > offset + 10 || right < offset - 10) continue;
        shadows.push({ axis, distance, sign: Math.sign(delta),
            lo: (left + .02 - offset) / distance, hi: (right - .02 - offset) / distance,
            bottom: (.02 - eye[1]) / distance, top: (2.98 - eye[1]) / distance });
    }
    return (x: number, y: number, z: number, hx: number, hy: number, hz: number) => {
        x -= eye[0];
        y -= eye[1];
        z -= eye[2];
        for (const wall of shadows) {
            const depth = wall.sign * (wall.axis ? z : x);
            const radius = wall.axis ? hz : hx;
            const near = depth - radius;
            if (near <= wall.distance || y - hy <= near * wall.bottom || y + hy >= near * wall.top) continue;
            const side = wall.axis ? x : z;
            const half = wall.axis ? hx : hz;
            if (side - half > depth * wall.lo + radius * Math.abs(wall.lo) &&
                side + half < depth * wall.hi - radius * Math.abs(wall.hi)) return true;
        }
        return false;
    };
}
