import { mat3, mat4, vec3 } from "gl-matrix";
import { BoxCollider } from "../components/BoxCollider.ts";
import { Carryable } from "../components/Carryable.ts";
import { Mesh } from "../components/Mesh.ts";
import { BasicMaterial } from "../data/Material.ts";
import { floatsPerVertex } from "../data/Primitive.ts";
import type { GlTF } from "../parsers/GLTFData.ts";
import { Transform } from "../components/Transform.ts";
import type { Entity } from "../Entity.ts";
import type { Scene } from "../Scene.ts";
import { clipMovingBox, getBoxHitDistance, getWorldBoxBounds, getMovingBoxContact, type BoxBounds } from "./BoxCollisionSystem.ts";

const pickupReach = 3;
const carryDistance = 1.9;
const gravity = 9.81;
type CarryState = {
    held?: Entity;
    target?: Entity;
    lasers: BoxBounds[];
    impacts: Map<Entity, { position: vec3; progress: number }>;
};
const carryStates = new WeakMap<Scene, CarryState>();
const impactDuration = 0.32;

export function getLaserImpacts(scene: Scene) {
    return carryStates.get(scene)?.impacts;
}

export function initializeCubeCarry(scene: Scene, map: GlTF) {
    for (const entity of scene.getEntitiesByComponent(Carryable)) {
        const cube = entity.getComponent(Carryable)!;
        if (cube.collider) cube.spawn = vec3.clone(cube.collider.location);
    }

    // Static beams use the visible mesh, including its Blender rotation and scale.
    const lasers: BoxBounds[] = [];
    for (const node of map.nodes ?? []) {
        if (node.extras?.source_asset !== "LaserBeam" || !node.name) continue;
        const beam = scene.getEntityByName(node.name);
        const world = beam?.getComponent(Transform)?.worldMatrix;
        const primitives = beam?.getComponent(Mesh)?.getPrimitivesByMaterial(BasicMaterial);
        if (!world || !primitives?.length) continue;
        const min: vec3 = [Infinity, Infinity, Infinity];
        const max: vec3 = [-Infinity, -Infinity, -Infinity];
        const point = vec3.create();
        for (const { vertices } of primitives) {
            for (let i = 0; i < vertices.length; i += floatsPerVertex) {
                vec3.set(point, vertices[i], vertices[i + 1], vertices[i + 2]);
                vec3.transformMat4(point, point, world);
                vec3.min(min, min, point);
                vec3.max(max, max, point);
            }
        }
        lasers.push({ min, max });
    }
    carryStates.set(scene, { lasers, impacts: new Map() });
}

export function getHeldCubeCollider(scene: Scene) {
    return carryStates.get(scene)?.held?.getComponent(Carryable)?.collider;
}

export function getCubeInteractionTarget(scene: Scene) {
    return carryStates.get(scene)?.target?.getComponent(Carryable)?.collider;
}

export function updateCubeCarry(scene: Scene, camera: Transform, playerBounds: BoxBounds, interact: boolean, dt: number): "pickup" | "drop" | undefined {
    let state = carryStates.get(scene);
    if (!state) {
        state = { lasers: [], impacts: new Map() };
        carryStates.set(scene, state);
    }
    for (const [cube, impact] of state.impacts) {
        impact.progress += dt / impactDuration;
        if (impact.progress >= 1) state.impacts.delete(cube);
    }
    const cubes = scene.getEntitiesByComponent(Carryable);
    const colliders = scene.getEntitiesByComponent(BoxCollider)
        .map(entity => entity.getComponent(Transform)!)
        .filter(Boolean);
    const forward = vec3.subtract(vec3.create(), camera.target, camera.location);
    vec3.normalize(forward, forward);

    // Pick the closest cube hit by the reticle ray, with solid boxes blocking that ray.
    let candidate: Entity | undefined;
    let nearest = pickupReach;
    if (!state.held) {
        for (const entity of cubes) {
            const collider = entity.getComponent(Carryable)!.collider;
            if (!collider) continue;
            const hit = getBoxHitDistance(camera.location, forward, getWorldBoxBounds(collider), nearest);
            if (hit === undefined || colliders.some(other => other !== collider &&
                getBoxHitDistance(camera.location, forward, getWorldBoxBounds(other), hit) !== undefined)) continue;
            candidate = entity;
            nearest = hit;
        }
    }
    if (interact) {
        state.held = state.held ? undefined : candidate;
        if (state.held) state.held.getComponent(Carryable)!.fallSpeed = 0;
    }
    state.target = state.held ?? candidate;
    const hint = () => state.held ? "drop" : state.target ? "pickup" : undefined;
    if (dt <= 0) return hint();

    const colliderBounds = new Map(colliders.map(collider => [collider, getWorldBoxBounds(collider)]));
    // Each cube falls independently; only the selected cube follows the camera.
    for (const entity of cubes) {
        const carryable = entity.getComponent(Carryable)!;
        const collider = carryable.collider;
        const cube = entity.getComponent(Transform);
        if (!collider || !cube) continue;
        const held = state.held === entity;
        const location = collider.location;
        const bounds = getWorldBoxBounds(collider);
        const halfSize = vec3.subtract(vec3.create(), bounds.max, bounds.min);
        vec3.scale(halfSize, halfSize, 0.5);
        const target = held
            ? vec3.scaleAndAdd(vec3.create(), camera.location, forward, carryDistance)
            : vec3.clone(location);
        if (held) {
            const clearanceX = (playerBounds.max[0] - playerBounds.min[0]) / 2 + halfSize[0];
            const clearanceZ = (playerBounds.max[2] - playerBounds.min[2]) / 2 + halfSize[2];
            const clearance = Math.hypot(clearanceX, clearanceZ) + 0.01;
            const horizontal = Math.hypot(forward[0], forward[2]);
            if (horizontal * carryDistance < clearance) {
                // A steep look angle must leave room between the cube and the player's feet.
                const directionX = horizontal > 0 ? forward[0] / horizontal : 1;
                const directionZ = horizontal > 0 ? forward[2] / horizontal : 0;
                target[0] = camera.location[0] + directionX * clearance;
                target[2] = camera.location[2] + directionZ * clearance;
                target[1] = camera.location[1] + Math.sign(forward[1]) *
                    Math.sqrt(Math.max(0, carryDistance ** 2 - clearance ** 2));
            }
        } else {
            target[1] -= carryable.fallSpeed * dt + 0.5 * gravity * dt ** 2;
            carryable.fallSpeed += gravity * dt;
        }
        const obstacles = [playerBounds];
        const minX = Math.min(location[0], target[0]) - halfSize[0];
        const minY = Math.min(location[1], target[1]) - halfSize[1];
        const minZ = Math.min(location[2], target[2]) - halfSize[2];
        const maxX = Math.max(location[0], target[0]) + halfSize[0];
        const maxY = Math.max(location[1], target[1]) + halfSize[1];
        const maxZ = Math.max(location[2], target[2]) + halfSize[2];
        for (const [other, bounds] of colliderBounds) {
            if (other !== collider && bounds.min[0] <= maxX && bounds.max[0] >= minX &&
                bounds.min[1] <= maxY && bounds.max[1] >= minY &&
                bounds.min[2] <= maxZ && bounds.max[2] >= minZ) obstacles.push(bounds);
        }
        let next = clipMovingBox(location, target, halfSize, obstacles);
        let contact: vec3 | undefined;
        for (const beam of state.lasers) {
            contact = getMovingBoxContact(beam, location, next, halfSize);
            if (contact) break;
        }
        if (carryable.spawn && contact) {
            state.impacts.set(entity, { position: contact, progress: 0 });
            next = vec3.clone(carryable.spawn);
            carryable.fallSpeed = 0;
            if (held) state.held = undefined;
            if (state.target === entity) state.target = undefined;
        } else if (!held && next[1] > target[1]) {
            carryable.fallSpeed = 0;
        }
        const offset = vec3.subtract(vec3.create(), next, location);
        if (vec3.squaredLength(offset) === 0) continue;
        collider.location = next;
        if (colliderBounds.has(collider)) colliderBounds.set(collider, getWorldBoxBounds(collider));
        const parent = entity.parent?.getComponent(Transform);
        if (parent) {
            // Convert the world-space collider displacement to the mesh parent's local space.
            const inverse = mat4.invert(mat4.create(), parent.worldMatrix);
            if (inverse) vec3.transformMat3(offset, offset, mat3.fromMat4(mat3.create(), inverse));
        }
        cube.location = vec3.add(vec3.create(), cube.location, offset);
    }
    return hint();
}
