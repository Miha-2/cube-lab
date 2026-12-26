import { vec3 } from "gl-matrix";
import { BoxCollider } from "../components/BoxCollider.ts";
import { KeyframeAnimations } from "../components/KeyframeAnimation.ts";
import { Transform } from "../components/Transform.ts";
import type { Scene } from "../Scene.ts";
import { getMeshBounds, getWorldBoxBounds, type BoxBounds } from "./BoxCollisionSystem.ts";

type Deck = {
    collider: Transform;
    bounds: BoxBounds;
    shiftX: number;
};

type Crossing = {
    decks: Deck[];
    spikes: BoxBounds;
    checkpoint: vec3;
};

const crossings = new WeakMap<Scene, Crossing>();

export function initializeBridges(scene: Scene) {
    const pit = scene.getEntityByName("R08_PitSpikes");
    if (!pit) return;
    const spikes = getMeshBounds(pit);
    const checkpoint = scene.getEntityByName("R07_FinalRoom_Continuation")?.getComponent(Transform);
    if (!spikes || !checkpoint) throw Error("Missing bridge hazard or landing marker.");

    const decks: Deck[] = [];
    const boxes = scene.getEntitiesByComponent(BoxCollider);
    for (const name of ["R08_MovingBridge", "R08_MovingBridgeFar"]) {
        const animations = scene.getEntityByName(name)?.getComponent(KeyframeAnimations);
        const proxy = scene.getEntityByName("COL_" + name)?.getComponent(Transform);
        const collider = proxy && boxes
            .find(entity => entity.getComponent(BoxCollider)?.source === proxy)?.getComponent(Transform);
        if (!collider || !animations?.animations.size) throw Error(`Missing bridge collider or animation: ${name}`);
        for (const clip of animations.animations.values()) clip.play();
        decks.push({ collider, bounds: getWorldBoxBounds(collider), shiftX: 0 });
    }
    crossings.set(scene, { decks, spikes, checkpoint: checkpoint.location });
}

// Keep the old deck footprint for riders, including those standing on a moving edge.
export function updateBridges(scene: Scene) {
    const crossing = crossings.get(scene);
    if (!crossing) return;
    for (const deck of crossing.decks) {
        const current = getWorldBoxBounds(deck.collider);
        deck.shiftX = current.min[0] - deck.bounds.min[0];
        deck.bounds = current;
    }
}

export function bridgeShift(scene: Scene, center: vec3, halfWidth: number, halfHeight: number, halfDepth: number) {
    const crossing = crossings.get(scene);
    if (!crossing) return 0;
    for (const { bounds: { min, max }, shiftX } of crossing.decks) {
        const x = center[0] + shiftX;
        if (Math.abs(center[1] - halfHeight - max[1]) < 0.0001 &&
            x + halfWidth > min[0] && x - halfWidth < max[0] &&
            center[2] + halfDepth > min[2] && center[2] - halfDepth < max[2]) return shiftX;
    }
    return 0;
}

export function getPitSpikes(scene: Scene) {
    return crossings.get(scene)?.spikes;
}

export function pitRespawn(scene: Scene, feet: vec3) {
    const crossing = crossings.get(scene);
    if (!crossing) return;
    const { spikes, checkpoint } = crossing;
    if (feet[1] <= spikes.max[1] && feet[0] >= spikes.min[0] && feet[0] <= spikes.max[0] &&
        feet[2] >= spikes.min[2] && feet[2] <= spikes.max[2]) return checkpoint;
}
