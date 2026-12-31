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
import { createOverlay, PlayerFacingError } from "./Overlay.ts";
import { loadBestTime, loadSettings, recordTime, saveSettings } from "./Settings.ts";
import type { Scene } from "./Scene.ts";

// Longest simulated step. A longer gap (stalled tab, debugger) is not replayed,
// so the player cannot tunnel through floors or doors after a hitch.
const maxFrameTime = 0.1;
// After the keypad closes, give the browser time to recapture the mouse before pausing.
const pointerLockGrace = 400;

type GameState = "loading" | "menu" | "playing" | "ended" | "error";

let state: GameState = "loading";
let settings = loadSettings();
const overlay = createOverlay(settings, next => {
    settings = next;
    saveSettings(settings);
    applySettings();
});
let applySettings = () => {};
setGameInputPaused(true);

function fail(error: unknown) {
    if (state === "error") return;
    state = "error";
    console.error(error);
    setGameInputPaused(true);
    if (document.pointerLockElement) document.exitPointerLock();
    document.querySelector<HTMLDialogElement>("#keypad[open]")?.close();
    overlay.showError(error);
}
window.addEventListener("unhandledrejection", event => fail(event.reason));

async function createDevice() {
    if (!navigator.gpu) {
        throw new PlayerFacingError(
            "Tvoj brskalnik ne podpira WebGPU. Igro odpri v najnovejšem brskalniku Chrome ali Edge na računalniku.",
            "navigator.gpu is undefined"
        );
    }
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
    if (!adapter) {
        throw new PlayerFacingError(
            "Brskalnik ni našel grafične kartice za WebGPU. Posodobi gonilnike ali v nastavitvah brskalnika vklopi strojno pospeševanje.",
            "requestAdapter() returned null"
        );
    }
    const device = await adapter.requestDevice();
    device.addEventListener("uncapturederror", event => fail(new PlayerFacingError("Napaka pri izrisu igre.", event.error.message)));
    device.lost.then(info => {
        if (info.reason === "destroyed") return;
        fail(new PlayerFacingError(
            "Povezava z grafično kartico je bila prekinjena. Osveži stran, da nadaljuješ.",
            `GPU device lost: ${info.message} (${info.reason})`
        ));
    });
    return device;
}

async function loadScene() {
    try {
        return await createStarterScene(fraction => {
            overlay.showLoading(`Nalagam laboratorij … ${Math.round(fraction * 100)} %`, fraction);
        });
    } catch (error) {
        throw new PlayerFacingError(
            "Laboratorija ni bilo mogoče naložiti. Preveri povezavo in poskusi znova.",
            error instanceof Error ? error.message : String(error)
        );
    }
}

async function start() {
    overlay.showLoading("Pripravljam grafiko …");
    // Check WebGPU first so an unsupported browser does not download the whole map.
    const device = await createDevice();
    if (state === "error") return;
    overlay.showLoading("Nalagam laboratorij …");
    const scene = await loadScene();

    const canvas = document.querySelector("canvas");
    if (!canvas) throw Error("Could not find a canvas!");
    overlay.showLoading("Pripravljam prizor …");
    const renderState = new RenderState(device, canvas);
    computeTransforms(scene);
    createBuffers(renderState, scene);
    await prepareRendering(renderState, scene);

    run(scene, renderState, canvas);
}

function run(scene: Scene, renderState: RenderState, canvas: HTMLCanvasElement) {
    initializeCameraControls(canvas);
    const keypad = createKeypadDialog(scene, canvas);

    const cameraEntity = scene.getEntitiesByComponent(Camera)[0];
    const camera = cameraEntity?.getComponent(Camera);
    const cameraTransform = cameraEntity?.getComponent(Transform);
    if (!camera || !cameraTransform) throw Error("The scene has no camera.");

    const renderStats = document.getElementById("render-stats")!;
    const postProcessingHint = document.getElementById("post-processing")!;
    const fpsHint = document.getElementById("fps")!;

    let redraw = true;
    applySettings = () => {
        redraw = true;
        setLookSettings(settings.sensitivity);
        camera.fovy = settings.fov * Math.PI / 180;
        renderStats.hidden = !settings.showStats;
    };

    function resize() {
        const width = Math.max(1, canvas.clientWidth);
        const height = Math.max(1, canvas.clientHeight);
        for (const entity of scene.getEntitiesByComponent(Camera)) {
            entity.getComponent(Camera)!.aspect = width / height;
        }
        renderState.updateRenderTextureSizes(width, height);
        redraw = true;
    }
    new ResizeObserver(() => {
        if (canvas.width !== canvas.clientWidth || canvas.height !== canvas.clientHeight) resize();
    }).observe(canvas);
    resize();

    // Frame-rate readout and render toggles.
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

    function updatePostProcessingHint() {
        const aa = renderState.antiAliasing === "MSAA" ? "4× MSAA" : renderState.antiAliasing;
        postProcessingHint.textContent = renderState.postProcessing
            ? `[P] Post-processing: ON   [F] AA: ${aa}`
            : "[P] Post-processing: OFF";
    }
    updatePostProcessingHint();
    applySettings();

    window.addEventListener("keydown", event => {
        if (state !== "playing" || keypad.isOpen) return;
        if (event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
        if (event.code === "Escape") {
            pause();
            return;
        }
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

    // Menu, pause and pointer capture.
    let elapsed = 0;
    let lastKeypadOpen = -Infinity;

    function capturePointer() {
        // Requesting the lock must happen inside the click; the change event then resumes play.
        try {
            const request = canvas.requestPointerLock();
            request?.catch(() => overlay.showPointerNote());
        } catch {
            overlay.showPointerNote();
        }
    }

    function showMenu(mode: "start" | "pause") {
        if (state === "error") return;
        state = "menu";
        setGameInputPaused(true);
        overlay.showMenu(mode, elapsed, capturePointer);
    }

    function pause() {
        if (state !== "playing" || keypad.isOpen) return;
        showMenu("pause");
        if (document.pointerLockElement === canvas) document.exitPointerLock();
    }

    document.addEventListener("pointerlockchange", () => {
        if (!document.pointerLockElement && !keypad.isOpen && performance.now() - lastKeypadOpen > pointerLockGrace) pause();
        if (document.pointerLockElement === canvas && state === "menu") {
            state = "playing";
            lastTime = undefined;
            overlay.hide();
            setGameInputPaused(false);
            resetFPS();
        }
    });
    document.addEventListener("pointerlockerror", () => {
        if (state === "menu") overlay.showPointerNote();
    });
    function finish() {
        state = "ended";
        setGameInputPaused(true);
        if (document.pointerLockElement) document.exitPointerLock();
        const previousBest = loadBestTime();
        const isRecord = recordTime(elapsed);
        overlay.showEnding(elapsed, previousBest, isRecord);
    }

    // Interaction prompt above the targeted object.
    const interactionHint = document.getElementById("interaction-hint")!;
    const interactionAction = document.getElementById("interaction-action")!;
    const exitTrigger = scene.getEntityByName("R09_ExitTrigger")?.getComponent(Transform);
    const exitBounds = exitTrigger && getWorldBoxBounds(exitTrigger);
    if (!exitBounds) throw Error("The map is missing its R09_ExitTrigger.");
    const viewProjection = mat4.create();
    const clipPoint = vec4.create();
    const actionLabels = {
        pickup: "Poberi", drop: "Odloži", leverOn: "Vklopi ročico", leverOff: "Izklopi ročico",
        leverLeft: "Preklopi levo", leverRight: "Preklopi desno",
        keypad: "Vnesi kodo"
    };

    function updateInteractionHint(action: ReturnType<typeof updateGame>) {
        const collider = getLeverInteractionTarget(scene) ?? getCubeInteractionTarget(scene);
        const bounds = action === "keypad" ? getKeypadInteractionTarget(scene)?.bounds : collider && getWorldBoxBounds(collider);
        const view = cameraTransform!.viewMatrix;
        if (!action || action === "openKeypad" || !bounds || !view) {
            interactionHint.hidden = true;
            return;
        }

        const { min, max } = bounds;
        mat4.multiply(viewProjection, camera!.perspectiveProjection, view);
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

    function step(dt: number, now: number) {
        if (state !== "playing") {
            interactionHint.hidden = true;
            return;
        }
        elapsed += dt;
        if (keypad.isOpen) {
            lastKeypadOpen = now;
            return;
        }
        // Esc, a lost tab or a refused recapture releases the mouse: pause instead of playing blind.
        if (document.pointerLockElement !== canvas && now - lastKeypadOpen > pointerLockGrace) {
            showMenu("pause");
            return;
        }

        const action = updateGame(scene, Math.min(maxFrameTime, dt));
        if (action === "openKeypad") {
            lastKeypadOpen = now;
            keypad.open();
        }
        if (reachedExit(cameraTransform!.location, exitBounds!)) {
            finish();
            return;
        }
        updateInteractionHint(action);
    }

    document.addEventListener("visibilitychange", () => {
        resetFPS();
        // Pause when the tab is hidden, even if the browser kept the pointer lock.
        if (document.hidden) pause();
    });

    let lastTime: number | undefined;
    function frame(timestamp: number) {
        if (state === "error") return;
        try {
            const dt = lastTime === undefined ? 0 : Math.max(0, (timestamp - lastTime) / 1000);
            lastTime = timestamp;
            if (state !== "playing" && !redraw) {
                requestAnimationFrame(frame);
                return;
            }
            step(dt, timestamp);
            redraw = false;
            // The keypad edits model transforms while the simulation is paused.
            computeTransforms(scene);
            computeSkins(scene);
            updateBuffers(renderState, scene);
            render(renderState, scene);
            if (state === "playing" && !keypad.isOpen) updateFPS(timestamp);
        } catch (error) {
            fail(error);
            return;
        }
        requestAnimationFrame(frame);
    }

    showMenu("start");
    requestAnimationFrame(frame);
}

start().catch(fail);
