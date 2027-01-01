import { playSound } from "../Sound.ts";
import { Carryable } from "../components/Carryable.ts";
import { PressurePlate } from "../components/PressurePlate.ts";
import { SlidingDoor } from "../components/SlidingDoor.ts";
import { SignalState } from "../components/SignalState.ts";
import { Transform } from "../components/Transform.ts";
import type { Entity } from "../Entity.ts";
import type { Scene } from "../Scene.ts";
import { getWorldBoxBounds, syncBoxColliders, type BoxBounds } from "./BoxCollisionSystem.ts";
import { getHeldCubeCollider } from "./CubeCarrySystem.ts";
import { updateSignalIndicators } from "./SignalSystem.ts";
import { updateLasers } from "./LaserSystem.ts";
import { heldOpen, updatePuzzleSignals } from "./HubSystem.ts";
import { computeTransforms } from "./TransformSystem.ts";

// Weight must rest on the button, rather than merely pass above it.
export function updatePressurePlates(scene: Scene, player: BoxBounds, dt: number) {
    computeTransforms(scene);
    syncBoxColliders(scene);
    const weights = [player];
    const held = getHeldCubeCollider(scene);
    for (const entity of scene.getEntitiesByComponent(Carryable)) {
        const collider = entity.getComponent(Carryable)!.collider;
        if (collider && collider !== held) weights.push(getWorldBoxBounds(collider));
    }
    for (const entity of scene.getEntitiesByComponent(PressurePlate)) {
        const collider = entity.getComponent(PressurePlate)!.collider;
        if (!collider) continue;
        const surface = getWorldBoxBounds(collider);
        const active = weights.some(box =>
            box.max[0] > surface.min[0] + 0.001 && box.min[0] < surface.max[0] - 0.001 &&
            box.max[2] > surface.min[2] + 0.001 && box.min[2] < surface.max[2] - 0.001 &&
            Math.abs(box.min[1] - surface.max[1]) <= 0.03);
        for (let owner = entity.parent; owner; owner = owner.parent) {
            const signal = owner.getComponent(SignalState);
            if (signal) {
                if (signal.source) throw Error(`Pressure plate ${signal.id} must be a signal source`);
                if (active !== signal.active) playSound(active ? "press" : "release");
                signal.active = active;
                break;
            }
        }
    }
    // Resolve the changed signals before moving the door panels that follow them.
    if (held) weights.push(getWorldBoxBounds(held));
    const laserMoved = updateLasers(scene, weights.slice(1), dt);
    const fenceMoved = updatePuzzleSignals(scene, player, weights, dt);
    updateSlidingDoors(scene, dt, fenceMoved || laserMoved);
}

// Both sliding panels share the same door and motor.
const motors = new WeakMap<Entity, boolean>();

// At scene load, place panels directly at their starting targets.
export function updateSlidingDoors(scene: Scene, dt?: number, geometryMoved = false) {
    const getEntitySignal = updateSignalIndicators(scene);
    for (const entity of scene.getEntitiesByComponent(SlidingDoor)) {
        const panel = entity.getComponent(SlidingDoor)!;
        const transform = entity.getComponent(Transform)!;
        const door = entity.parent ?? entity;
        const active = heldOpen.has(door.getComponent(Transform)!) || getEntitySignal(entity);
        const target = active ? panel.openX : panel.closedX;
        const duration = active ? 0.6 : 0.12;
        const step = dt === undefined ? Infinity : Math.abs(panel.openX - panel.closedX) * Math.max(0, dt) / duration;
        const [x, y, z] = transform.location;
        const nextX = Math.abs(target - x) <= step ? target : x + Math.sign(target - x) * step;
        if (nextX !== x) {
            if (dt === undefined) {
                motors.delete(door);
            } else if (motors.get(door) !== active) {
                motors.set(door, active);
                playSound(active ? "doorOpen" : "doorClose");
            }
            transform.location = [nextX, y, z];
            geometryMoved = true;
        }
    }
    // Move the panel colliders too, so the passage opens with the visible door.
    if (geometryMoved) {
        computeTransforms(scene);
        syncBoxColliders(scene);
    }
}
