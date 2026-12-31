import { mat4, vec4 } from "gl-matrix";
import { RenderState } from "./RenderState.ts";
import { updateBuffers } from "./systems/BufferUpdateSystem.ts";
import { prepareRendering } from "./systems/PrepareRenderSystem.ts";
import { render } from "./systems/RenderSystem.ts";
import { computeTransforms } from "./systems/TransformSystem.ts";
import { createBuffers } from "./systems/BufferInitSystem.ts";
import { Camera } from "./components/Camera.ts";
import { Transform } from "./components/Transform.ts";
import { computeSkins } from "./systems/SkinningSystem.ts";
import { createStarterScene } from "./StarterScene.ts";
import { getWorldBoxBounds } from "./systems/BoxCollisionSystem.ts";
import { initializeCameraControls, reachedExit, setGameInputPaused, setLookSettings, updateGame } from "./systems/GameSystem.ts";
import { getCubeInteractionTarget } from "./systems/CubeCarrySystem.ts";
import { getLeverInteractionTarget } from "./systems/LeverSystem.ts";
import { getKeypadInteractionTarget } from "./systems/HubSystem.ts";
import { createKeypadDialog } from "./KeypadDialog.ts";
import { createOverlay } from "./Overlay.ts";
import { loadBestTime, loadSettings, recordTime, saveSettings, type Settings } from "./Settings.ts";

setGameInputPaused(true);
// Create sample scene

const scene = await createStarterScene();


// Initalize GPU/Rendering specific interfaces

if (!navigator.gpu) {
    throw Error("WebGPU not supported in this browser!");
}
const gpuAdapter = await navigator.gpu.requestAdapter();
if (!gpuAdapter) {
    throw Error("Could not get WebGPU adapter!");
}
const gpuDevice = await gpuAdapter.requestDevice();
gpuDevice.addEventListener('uncapturederror', (e) => console.error(e.error.message));
gpuDevice.lost.then((v) => {
    console.error(`GPU device lost: ${v.message} (${v.reason})`);
});

const canvas = document.querySelector('canvas');
if (!canvas) {
    throw Error("Could not find a canvas!");
}
const renderState = new RenderState(gpuDevice, canvas);


// Create and write all buffers

computeTransforms(scene);
createBuffers(renderState, scene);


// Prepare pipelines

await prepareRendering(renderState, scene);


// Events

initializeCameraControls(canvas);
const keypad = createKeypadDialog(scene, canvas);

function resize() {
    if (!canvas) {
        return;
    }
    let width = canvas.clientWidth;
    let height = canvas.clientHeight;
    if (width === 0 || height === 0) {
        width = 1;
        height = 1;
    }

    let aspect = width / height;

    // Update the camera
    const cameraEntities = scene?.getEntitiesByComponent(Camera) ?? [];
    for (const cameraEntity of cameraEntities) {
        const camera = cameraEntity.getComponent(Camera)!;
        camera.aspect = aspect;
    }
    // Update the rendering textures
    renderState.updateRenderTextureSizes(width, height);
}

resize();


// Start game loop

const interactionHint = document.getElementById("interaction-hint");
const interactionAction = document.getElementById("interaction-action");

const postProcessingHint = document.getElementById("post-processing")!;
const fpsHint = document.getElementById("fps")!;
let sampleStart: number | undefined;
let frameCount = 0;

function resetFPS() {
    sampleStart = undefined;
    frameCount = 0;
    fpsHint.textContent = "– FPS";
}

function updateFPS(timestamp: number) {
    if (sampleStart === undefined) {
        sampleStart = timestamp;
        return;
    }
    frameCount++;
    const elapsed = timestamp - sampleStart;
    if (elapsed < 500) return;
    fpsHint.textContent = `${Math.round(frameCount * 1000 / elapsed)} FPS`;
    sampleStart = timestamp;
    frameCount = 0;
}

document.addEventListener("visibilitychange", resetFPS);

function updatePostProcessingHint() {
    const aa = renderState.antiAliasing === "MSAA" ? "4× MSAA" : renderState.antiAliasing;
    postProcessingHint.textContent = renderState.postProcessing
        ? `[P] Post-processing: ON   [F] AA: ${aa}`
        : "[P] Post-processing: OFF";
}
updatePostProcessingHint();
window.addEventListener("keydown", event => {
    if (event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
    if (keypad.isOpen || overlay.visible) return;
    if (event.code === "KeyP") {
        renderState.postProcessing = !renderState.postProcessing;
    } else if (event.code === "KeyF" && renderState.postProcessing) {
        const modes = ["OFF", "FXAA", "MSAA"] as const;
        const next = (modes.indexOf(renderState.antiAliasing) + 1) % modes.length;
        renderState.antiAliasing = modes[next];
    } else {
        return;
    }
    resetFPS();
    updatePostProcessingHint();
});

const exitTrigger = scene.getEntityByName("R09_ExitTrigger")?.getComponent(Transform);
const exitBounds = exitTrigger && getWorldBoxBounds(exitTrigger);
const renderCameraEntity = scene.getEntitiesByComponent(Camera)[0];
const renderCamera = renderCameraEntity?.getComponent(Camera);
const renderCameraTransform = renderCameraEntity?.getComponent(Transform);
const viewProjection = mat4.create();
const clipPoint = vec4.create();
const actionLabels = {
    pickup: "Poberi", drop: "Odloži", leverOn: "Vklopi ročico", leverOff: "Izklopi ročico",
    leverLeft: "Preklopi levo", leverRight: "Preklopi desno",
    keypad: "Vnesi kodo"
};

function updateInteractionHint(action: ReturnType<typeof updateGame>) {
    if (!interactionHint || !interactionAction) return;
    const collider = getLeverInteractionTarget(scene) ?? getCubeInteractionTarget(scene);
    const bounds = action === "keypad" ? getKeypadInteractionTarget(scene)?.bounds : collider && getWorldBoxBounds(collider);
    const view = renderCameraTransform?.viewMatrix;
    if (!action || action === "openKeypad" || !bounds || !renderCamera || !view) {
        interactionHint.hidden = true;
        return;
    }

    const { min, max } = bounds;
    mat4.multiply(viewProjection, renderCamera.perspectiveProjection, view);
    let left = Infinity;
    let right = -Infinity;
    let top = -Infinity;

    // Project the corners so the label clears the cube even when viewed at an angle.
    for (const x of [min[0], max[0]]) {
        for (const y of [min[1], max[1]]) {
            for (const z of [min[2], max[2]]) {
                vec4.set(clipPoint, x, y, z, 1);
                vec4.transformMat4(clipPoint, clipPoint, viewProjection);
                const [clipX, clipY, depth, w] = clipPoint;
                if (w <= 0 || depth < 0 || depth > w) continue;
                left = Math.min(left, clipX / w);
                right = Math.max(right, clipX / w);
                top = Math.max(top, clipY / w);
            }
        }
    }

    const center = (left + right) / 2;
    if (!Number.isFinite(center) || Math.abs(center) > 1 || Math.abs(top) > 1) {
        interactionHint.hidden = true;
        return;
    }

    const rect = renderState.canvas.getBoundingClientRect();
    interactionHint.style.left = `${rect.left + (center + 1) * rect.width / 2}px`;
    interactionHint.style.top = `${rect.top + (1 - top) * rect.height / 2}px`;
    if (interactionAction.textContent !== actionLabels[action]) interactionAction.textContent = actionLabels[action];
    interactionHint.hidden = false;
}

function applySettings(settings: Settings) {
    setLookSettings(settings.sensitivity, settings.invertY);
    if (renderCamera) renderCamera.fovy = settings.fov * Math.PI / 180;
    document.getElementById("render-stats")!.hidden = !settings.showStats;
}

const settings = loadSettings();
applySettings(settings);
const overlay = createOverlay(settings, next => {
    applySettings(next);
    saveSettings(next);
});

let lastTime = 0;
let started = 0;
function update(timestamp: number) {
    if (!scene) {
        return;
    }

    const dt = (timestamp - lastTime) / 1000;
    lastTime = timestamp;

    if (keypad.isOpen && sampleStart !== undefined) resetFPS();

    const action = keypad.isOpen ? undefined : updateGame(scene, dt);
    if (action === "openKeypad") keypad.open();
    if (exitBounds && renderCameraTransform && reachedExit(renderCameraTransform.location, exitBounds)) {
        if (document.pointerLockElement === canvas) document.exitPointerLock();
        setGameInputPaused(true);
        const elapsed = (timestamp - started) / 1000;
        overlay.showEnding(elapsed, loadBestTime(), recordTime(elapsed));
        return;
    }
    computeTransforms(scene);
    updateInteractionHint(action);
    computeSkins(scene);
    updateBuffers(renderState, scene);

    render(renderState, scene);
    if (!keypad.isOpen) updateFPS(timestamp);

    requestAnimationFrame(update);
}

// Render the scene behind the menu without advancing the simulation.
function renderMenuBackground() {
    updateBuffers(renderState, scene);
    render(renderState, scene);
}
renderMenuBackground();
new ResizeObserver(() => {
    if (canvas.width === canvas.clientWidth && canvas.height === canvas.clientHeight) return;
    resize();
    if (overlay.visible) renderMenuBackground();
}).observe(canvas);

overlay.showMenu(() => {
    setGameInputPaused(false);
    canvas.requestPointerLock?.()?.catch(() => canvas.focus());
    started = lastTime = performance.now();
    requestAnimationFrame(update);
});
