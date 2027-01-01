import { Camera } from "../components/Camera.ts";
import { vec3 } from "gl-matrix";
import { Transform } from "../components/Transform.ts";
import type { Scene } from "../Scene.ts";
import { getPlayerBoxContacts, resolvePlayerBoxMovement, tryPlayerStep, syncBoxColliders } from "./BoxCollisionSystem.ts";
import type { BoxBounds } from "./BoxCollisionSystem.ts";
import { getHeldCubeCollider, releaseHeldCube, updateCubeCarry } from "./CubeCarrySystem.ts";
import { computeTransforms } from "./TransformSystem.ts";
import { updateSignalIndicators } from "./SignalSystem.ts";
import { updatePressurePlates } from "./PressurePlateSystem.ts";
import { updateCloth } from "./GeneratorCloth.ts";
import { updateLever } from "./LeverSystem.ts";
import { animate } from "./AnimationSystem.ts";
import { bridgeShift, pitRespawn, updateBridges } from "./BridgeSystem.ts";
import { updateKeypadTarget } from "./HubSystem.ts";

const cameraSpeed = 7;
const sprintSpeed = 10.5;
let maxZoom = 2.5;
const maxStepHeight = 0.12;
const maxWalkableSlope = Math.PI / 6;
const slideSpeed = 3;
export const playerEyeHeight = 1.7;
const playerHalfWidth = 0.3;
const headClearance = 0.1;
const gravity = 9.81;
const jumpSpeed = 6.3;
let mouseSensitivity = 0.002;

export function setLookSettings(sensitivity: number, zoom: number) {
    maxZoom = zoom;
    mouseSensitivity = 0.002 * sensitivity;
}

const pitchLimit = Math.PI / 2 - 0.01;
const heldKeys = new Set<string>();
let mouseX = 0;
let mouseY = 0;
let jumpRequested = false;
let interactRequested = false;
let verticalVelocity = 0;

export function reachedExit([x, y, z]: vec3, { min, max }: BoxBounds) {
    return x >= min[0] && x <= max[0]
        && y >= min[1] && y <= max[1]
        && z >= min[2] && z <= max[2];
}

function clearMouseMovement() {
    mouseX = 0;
    mouseY = 0;
}

let inputPaused = false;
export function setGameInputPaused(paused: boolean) {
    inputPaused = paused;
    resetInput();
}

window.addEventListener("keydown", (event) => {
    if (inputPaused) return;
    if (event.code === "KeyQ" && (event.repeat || event.metaKey || event.ctrlKey)) return;
    heldKeys.add(event.code);
    if (event.code === "Space" && !event.repeat) jumpRequested = true;
    if (event.code === "KeyE" && !event.repeat) interactRequested = true;
});
window.addEventListener("keyup", (event) => heldKeys.delete(event.code));
function resetInput() {
    heldKeys.clear();
    jumpRequested = false;
    interactRequested = false;
    clearMouseMovement();
}
window.addEventListener("blur", resetInput);

export function initializeCameraControls(canvas: HTMLCanvasElement) {
    canvas.addEventListener("click", async () => {
        if (document.pointerLockElement === canvas) return;

        try {
            await canvas.requestPointerLock();
        } catch (error) {
            console.warn("Could not capture the mouse:", error);
        }
    });

    document.addEventListener("pointerlockchange", clearMouseMovement);

    document.addEventListener("mousemove", (event) => {
        if (inputPaused || document.pointerLockElement !== canvas) return;

        // Collect mouse movement between frames.
        mouseX += event.movementX;
        mouseY += event.movementY;
    });
}

function updateCameraLook(transform: Transform, camera: Camera | undefined, dt: number) {
    if (camera) {
        const target = heldKeys.has("KeyQ") ? maxZoom : 1;
        const change = Math.min(Math.abs(target - camera.zoom), dt * 10);
        if (change > 0) camera.zoom += Math.sign(target - camera.zoom) * change;
    }
    if (mouseX === 0 && mouseY === 0) return;

    const [x, y, z] = vec3.subtract(vec3.create(), transform.target, transform.location);
    const sensitivity = mouseSensitivity / (camera?.zoom ?? 1);
    const yaw = Math.atan2(x, -z) + mouseX * sensitivity;
    const nextPitch = Math.atan2(y, Math.hypot(x, z)) - mouseY * sensitivity;
    // Keep the view direction from lining up with the up axis.
    const pitch = Math.max(-pitchLimit, Math.min(pitchLimit, nextPitch));
    clearMouseMovement();

    const forward: vec3 = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
    transform.target = vec3.add(vec3.create(), transform.location, forward);
}

function updateVerticalPosition(
    cameraY: number,
    grounded: boolean,
    { groundEyeY, ceilingEyeY, followsSurface }: ReturnType<typeof resolvePlayerBoxMovement>,
    dt: number
) {
    const isJumping = jumpRequested && grounded && verticalVelocity === 0;
    jumpRequested = false;
    if (isJumping) {
        verticalVelocity = jumpSpeed;
    } else if (followsSurface && verticalVelocity === 0) {
        return groundEyeY;
    }

    let startY = cameraY;
    let remainingTime = dt;
    if (verticalVelocity > 0) {
        const timeAscending = Math.min(dt, verticalVelocity / gravity);
        const ascent = verticalVelocity * timeAscending - 0.5 * gravity * timeAscending ** 2;
        const distanceToCeiling = Math.max(0, ceilingEyeY - cameraY);
        if (ascent >= distanceToCeiling) {
            // Stop at impact, then fall for the rest of the frame.
            const impactSpeed = Math.sqrt(Math.max(0, verticalVelocity ** 2 - 2 * gravity * distanceToCeiling));
            const timeToImpact = 2 * distanceToCeiling / (verticalVelocity + impactSpeed);
            startY = ceilingEyeY;
            remainingTime = Math.max(0, dt - timeToImpact);
            verticalVelocity = 0;
        }
    }

    const nextY = startY + verticalVelocity * remainingTime - 0.5 * gravity * remainingTime ** 2;
    verticalVelocity -= gravity * remainingTime;

    // Stop falling when the player's feet reach a surface.
    if (nextY <= groundEyeY) {
        verticalVelocity = 0;
        return groundEyeY;
    }
    return nextY;
}

function updateCameraMovement(scene: Scene, transform: Transform, camera: Camera | undefined, dt: number) {
    if (dt <= 0) return;

    const forwardInput = Number(heldKeys.has("KeyW")) - Number(heldKeys.has("KeyS"));
    const rightInput = Number(heldKeys.has("KeyD")) - Number(heldKeys.has("KeyA"));

    // Project the view direction onto the horizontal plane for WASD.
    const forward = vec3.subtract([0, 0, 0], transform.target, transform.location);
    forward[1] = 0;
    vec3.normalize(forward, forward);
    const right: vec3 = [-forward[2], 0, forward[0]];

    const direction = vec3.scale(vec3.create(), forward, forwardInput);
    vec3.scaleAndAdd(direction, direction, right, rightInput);
    vec3.normalize(direction, direction);
    const sprint = heldKeys.has("ShiftLeft") || heldKeys.has("ShiftRight");
    // Stay below the 20 cm rim so a long frame cannot skip the plate's first step.
    const travel = (sprint ? sprintSpeed : cameraSpeed) * dt;
    const count = forwardInput || rightInput ? Math.ceil(travel / .18) : 1;
    const start = transform.location;
    const wasAirborne = verticalVelocity !== 0;
    const shift = bridgeShift(scene, start, playerHalfWidth, playerEyeHeight, playerHalfWidth);
    for (let i = 0; i < count; i++) {
        const respawned = movePlayer(scene, transform, dt / count, direction, sprint, i === 0 ? shift : 0);
        if (respawned) {
            if (camera) camera.sprint = 0;
            return;
        }
    }
    if (camera) {
        // Ignore platform travel and pushing against a wall. Zoom takes priority.
        const dx = transform.location[0] - start[0] - shift;
        const dz = transform.location[2] - start[2];
        const speed = Math.hypot(dx, dz) / dt;
        const canSprint = sprint && !heldKeys.has("KeyQ") && camera.zoom === 1;
        // Air movement uses walking speed. Carry existing blur and FOV through
        // the jump without starting a sprint in midair or changing jump distance.
        if (canSprint && (wasAirborne || verticalVelocity !== 0) && speed >= cameraSpeed * .99) {
            camera.sprint *= Math.exp(-.5 * dt);
            return;
        }
        const running = canSprint && speed > cameraSpeed * 1.01;
        const target = running ? 1 : 0;
        const rate = running ? 5 : 7;
        camera.sprint += Math.sign(target - camera.sprint) * Math.min(Math.abs(target - camera.sprint), rate * dt);
    }
}

function movePlayer(scene: Scene, transform: Transform, dt: number, direction: vec3, sprint: boolean, shift: number) {
    const location = transform.location;
    const heldCollider = getHeldCubeCollider(scene);
    const reach = sprintSpeed * dt + Math.abs(shift) + 1.5;
    const boxes = getPlayerBoxContacts(scene, location, playerEyeHeight, playerHalfWidth, headClearance, heldCollider, reach);
    const slopeLimit = maxWalkableSlope + 1e-6;
    const grounded = boxes.some(({ supportSlope }) => supportSlope !== undefined && Math.abs(supportSlope) <= slopeLimit);
    const canBoost = grounded && verticalVelocity === 0 && !jumpRequested;
    const speed = canBoost && sprint ? sprintSpeed : cameraSpeed;
    const next = vec3.scaleAndAdd([0, 0, 0], location, direction, dt * speed);
    next[0] += shift;
    const steepBox = boxes.find(({ supportSlope }) => supportSlope !== undefined && Math.abs(supportSlope) > slopeLimit);
    if (!grounded && steepBox?.supportSlope !== undefined) {
        // Follow the steep face downhill using its local Z direction in world space.
        const sign = Math.sign(steepBox.supportSlope);
        const downhill: vec3 = [Math.sin(steepBox.yaw) * sign, 0, Math.cos(steepBox.yaw) * sign];
        vec3.scaleAndAdd(next, location, downhill, slideSpeed * dt);
    }

    // Keep the original destination so a blocked walk can be retried from a higher position.
    const desired = grounded && verticalVelocity === 0 && !jumpRequested ? vec3.copy([0, 0, 0], next) : null;
    const surfaces = resolvePlayerBoxMovement(boxes, location, next);
    const stepped = desired && (desired[0] !== next[0] || desired[2] !== next[2])
        ? tryPlayerStep(boxes, location, desired, maxStepHeight, slopeLimit)
        : undefined;
    if (stepped) {
        vec3.copy(next, stepped);
    } else {
        next[1] = updateVerticalPosition(location[1], grounded, surfaces, dt);
    }
    const checkpoint = pitRespawn(scene, [next[0], next[1] - playerEyeHeight, next[2]]);
    if (checkpoint) {
        releaseHeldCube(scene);
        vec3.copy(next, checkpoint);
        next[1] += playerEyeHeight;
        verticalVelocity = 0;
    }
    const offset = vec3.subtract([0, 0, 0], next, location);
    if (offset[0] === 0 && offset[1] === 0 && offset[2] === 0) return;

    // Move the look target with the camera to preserve its direction.
    transform.location = next;
    transform.target = vec3.add([0, 0, 0], transform.target, offset);
    return !!checkpoint;
}

// Updates game logic once per frame. Delta time is in seconds.
export function updateGame(scene: Scene, dt: number) {
    animate(scene, dt);
    updateSignalIndicators(scene);
    computeTransforms(scene);
    syncBoxColliders(scene);
    updateBridges(scene);
    const player = scene.getEntityByName("PlayerCamera");
    const transform = player?.getComponent(Transform);
    if (!transform) return;

    const camera = player?.getComponent(Camera);
    updateCameraLook(transform, camera, dt);
    updateCameraMovement(scene, transform, camera, dt);

    const [x, y, z] = transform.location;
    // A single E press can only activate one target.
    const keypad = updateKeypadTarget(scene, transform);
    const interact = interactRequested;
    interactRequested = false;
    const cloth = !keypad && updateCloth(scene, transform, interact);
    const leverAction = updateLever(scene, transform, interact && !keypad && !cloth);
    const cubeAction = updateCubeCarry(scene, transform, {
        min: [x - playerHalfWidth, y - playerEyeHeight, z - playerHalfWidth],
        max: [x + playerHalfWidth, y + headClearance, z + playerHalfWidth],
    }, interact && !keypad && !cloth && !leverAction, dt);
    updatePressurePlates(scene, {
        min: [x - playerHalfWidth, y - playerEyeHeight, z - playerHalfWidth],
        max: [x + playerHalfWidth, y + headClearance, z + playerHalfWidth],
    }, dt);
    if (keypad) return interact ? "openKeypad" : "keypad";
    if (cloth) return interact ? undefined : cloth;
    return leverAction ?? cubeAction;
}
