import { mat4, vec3, vec4 } from "gl-matrix";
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
import { createHud, type Prompt } from "./Hud.ts";
import { enableSound, playSound } from "./Sound.ts";
import { initializeCameraControls, reachedExit, setGameInputPaused, setLookSettings, updateGame } from "./systems/GameSystem.ts";
import { getCubeInteractionTarget } from "./systems/CubeCarrySystem.ts";
import { getLeverInteractionTarget } from "./systems/LeverSystem.ts";
import { getKeypadInteractionTarget } from "./systems/HubSystem.ts";
import { createKeypadDialog } from "./KeypadDialog.ts";
import { createOverlay, PlayerFacingError } from "./Overlay.ts";
import { aaModes, loadSettings, recordTime, saveSettings } from "./Settings.ts";
import type { Scene } from "./Scene.ts";

const developerMode = import.meta.env.DEV && import.meta.env.MODE === "rooms";

// Longest simulated step. A longer gap (stalled tab, debugger) is not replayed,
// so the player cannot tunnel through floors or doors after a hitch.
const maxFrameTime = 0.1;

type GameState = "loading" | "menu" | "playing" | "escaping" | "ended" | "error";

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

let openDeveloperDoor: (() => void) | undefined;

async function start() {
    overlay.showLoading("Pripravljam grafiko …");
    // Check WebGPU first so an unsupported browser does not download the whole map.
    const device = await createDevice();
    if (state === "error") return;
    overlay.showLoading("Nalagam laboratorij …");
    const scene = await loadScene();
    if (developerMode) {
        const { enableDeveloperRooms } = await import("./DeveloperRooms.ts");
        openDeveloperDoor = enableDeveloperRooms(scene);
    }

    const canvas = document.querySelector<HTMLCanvasElement>("#canvas");
    if (!canvas) throw Error("Could not find a canvas!");
    overlay.showLoading("Pripravljam prizor …");
    const renderState = new RenderState(device, canvas);
    renderState.setEffects(settings);
    computeTransforms(scene);
    createBuffers(renderState, scene);
    await prepareRendering(renderState, scene);

    run(scene, renderState, canvas);
}

function run(scene: Scene, renderState: RenderState, canvas: HTMLCanvasElement) {
    initializeCameraControls(canvas);
    // Escape may not grant the user activation needed to lock the mouse again.
    // Stay in gameplay until capture succeeds or the player explicitly pauses.
    let keypadReturn: "escapeHeld" | "capturing" | undefined;
    function recaptureMouse() {
        keypadReturn = "capturing";
        try {
            canvas.requestPointerLock()?.catch(() => canvas.focus());
        } catch {
            canvas.focus();
        }
    }
    const keypad = createKeypadDialog(scene, canvas, escapeHeld => {
        // The browser can release pointer lock for the same Escape that closed
        // the dialog. Let that press finish before requesting the mouse again.
        if (escapeHeld) keypadReturn = "escapeHeld";
        else recaptureMouse();
    });
    window.addEventListener("keyup", event => {
        if (keypadReturn !== "escapeHeld" || event.key !== "Escape") return;
        keypadReturn = undefined;
        if (state === "playing" && !keypad.isOpen) recaptureMouse();
    });
    window.addEventListener("blur", () => {
        // A tab switch can swallow the matching keyup.
        if (keypadReturn === "escapeHeld") keypadReturn = "capturing";
    });

    const cameraEntity = scene.getEntitiesByComponent(Camera)[0];
    const camera = cameraEntity?.getComponent(Camera);
    const cameraTransform = cameraEntity?.getComponent(Transform);
    if (!camera || !cameraTransform) throw Error("The scene has no camera.");

    const drawHud = createHud(document.querySelector<HTMLCanvasElement>("#hud")!);
    let fps = "– FPS";
    let prompt: Prompt | undefined;

    let redraw = true;
    applySettings = () => {
        redraw = true;
        setLookSettings(settings.sensitivity, settings.zoom);
        camera.fovy = settings.fov * Math.PI / 180;
        camera.sprintFov = settings.sprintFov;
        renderState.setEffects(settings);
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
        fps = "– FPS";
    }

    function updateFPS(timestamp: number) {
        if (sampleStart === undefined) {
            sampleStart = timestamp;
            return;
        }
        frameCount++;
        const elapsed = timestamp - sampleStart;
        if (elapsed < 500) return;
        fps = `${Math.round(frameCount * 1000 / elapsed)} FPS`;
        sampleStart = timestamp;
        frameCount = 0;
    }

    applySettings();

    window.addEventListener("keydown", event => {
        if (state !== "playing" || keypad.isOpen || keypadReturn === "escapeHeld") return;
        if (event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
        if (event.code === "Escape") {
            pause();
            return;
        }
        if (keypadReturn === "capturing" && /^(Key[WASD]|Space)$/.test(event.code)) {
            recaptureMouse();
        }
        if (developerMode && event.code === "KeyO") {
            openDeveloperDoor?.();
            return;
        }
        if (event.code === "KeyP") {
            overlay.updateSettings({ postProcessing: !settings.postProcessing });
        } else if (event.code === "KeyF" && settings.postProcessing) {
            const next = (aaModes.indexOf(settings.antiAliasing) + 1) % aaModes.length;
            overlay.updateSettings({ antiAliasing: aaModes[next] });
        } else {
            return;
        }
        resetFPS();
    });

    // Menu, pause and pointer capture.
    let elapsed = 0;

    function capturePointer() {
        enableSound(settings.sound);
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
        keypadReturn = undefined;
        state = "menu";
        camera!.zoom = 1;
        camera!.sprint = 0;
        setGameInputPaused(true);
        overlay.showMenu(mode, elapsed, capturePointer);
    }

    function pause() {
        if (state !== "playing" || keypad.isOpen) return;
        showMenu("pause");
        if (document.pointerLockElement === canvas) document.exitPointerLock();
    }

    document.addEventListener("pointerlockchange", () => {
        if (keypadReturn === "escapeHeld") return;
        if (document.pointerLockElement === canvas) keypadReturn = undefined;
        else if (!keypadReturn) pause();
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
    let escapeTime = 0;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    function finish() {
        state = "escaping";
        document.getElementById("hud")!.hidden = true;
        playSound("finish");
        setGameInputPaused(true);
        if (document.pointerLockElement) document.exitPointerLock();
        if (!developerMode) recordTime(elapsed);
    }

    function advanceEscape(dt: number) {
        const duration = reducedMotion ? 0.3 : 1.15;
        const before = Math.min(1, escapeTime / duration);
        escapeTime += dt;
        const progress = Math.min(1, escapeTime / duration);
        if (!reducedMotion) {
            // Coast down the exit corridor without changing the direction of view.
            const shift: vec3 = [0, 0, -1.35 * (progress - before)];
            const view = cameraTransform!;
            view.location = vec3.add(vec3.create(), view.location, shift);
            view.target = vec3.add(vec3.create(), view.target, shift);
        }
        canvas.style.opacity = String(1 - progress * progress * (3 - 2 * progress));
        if (escapeTime >= duration + 0.25) {
            state = "ended";
            overlay.showEnding(elapsed);
        }
    }

    // Interaction prompt above the targeted object.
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

    function getInteractionPrompt(action: ReturnType<typeof updateGame>) {
        if (action === "cloth" || action === "hangCloth") {
            return { x: canvas.clientWidth / 2, y: canvas.clientHeight / 2 - 18, text: action === "cloth" ? "Potegni ponjavo" : "Obesi ponjavo" };
        }
        const collider = getLeverInteractionTarget(scene) ?? getCubeInteractionTarget(scene);
        const bounds = action === "keypad" ? getKeypadInteractionTarget(scene)?.bounds : collider && getWorldBoxBounds(collider);
        const view = cameraTransform!.viewMatrix;
        if (!action || action === "openKeypad" || !bounds || !view) {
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
            return;
        }

        return {
            x: Math.round((center + 1) * canvas.clientWidth / 2),
            y: Math.round((1 - top) * canvas.clientHeight / 2),
            text: actionLabels[action]
        };
    }

    function step(dt: number) {
        if (state === "escaping") return advanceEscape(dt);
        if (state !== "playing") {
            return;
        }
        elapsed += dt;
        if (keypad.isOpen) return;

        const action = updateGame(scene, Math.min(maxFrameTime, dt));
        if (action === "openKeypad") {
            camera!.zoom = 1;
            camera!.sprint = 0;
            keypad.open();
        }
        if (reachedExit(cameraTransform!.location, exitBounds!)) {
            finish();
            return;
        }
        prompt = getInteractionPrompt(action);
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
            if (state !== "playing" && state !== "escaping" && !redraw) {
                requestAnimationFrame(frame);
                return;
            }
            step(dt);
            redraw = false;
            // The keypad edits model transforms while the simulation is paused.
            computeTransforms(scene);
            computeSkins(scene);
            updateBuffers(renderState, scene, elapsed);
            render(renderState, scene, camera!);
            if (state === "playing" && !keypad.isOpen) {
                updateFPS(timestamp);
                drawHud(settings.timer ? elapsed : undefined, camera!.zoom, prompt, settings.showStats ? fps : "");
            }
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
