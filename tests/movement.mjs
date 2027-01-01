import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const events = new Map();
globalThis.window = { addEventListener(type, callback) { events.set(type, callback); } };
globalThis.ImageData = class { constructor(data, width, height) { Object.assign(this, { data, width, height }); } };
globalThis.createImageBitmap = async image => image;
globalThis.fetch = async () => new Response(await readFile(new URL('../data/map/map.glb', import.meta.url)));

const { createStarterScene } = await import('../dist/StarterScene.js');
const { Transform } = await import('../dist/components/Transform.js');
const { Camera } = await import('../dist/components/Camera.js');
const { updateGame, setGameInputPaused, setLookSettings } = await import('../dist/systems/GameSystem.js');
const scene = await createStarterScene();
const camera = scene.getEntityByName('PlayerCamera').getComponent(Transform);
const key = (code, down = true) => events.get(down ? 'keydown' : 'keyup')({ code, repeat: false });
const place = x => {
    camera.location = [x, 1.7, -4];
    camera.target = [x + 1, 1.7, -4];
};
const close = (x, expected) => assert(Math.abs(x - expected) < 0.001, x + ' != ' + expected);
const lens = scene.getEntityByName('PlayerCamera').getComponent(Camera);
lens.fovy = 80 * Math.PI / 180;
const scale = lens.perspectiveProjection[5];
place(3);
key('ShiftLeft');
updateGame(scene, 0.1);
close(lens.sprint, 0);
key('KeyW');
updateGame(scene, 0.1);
close(camera.location[0], 4.05);
key('KeyW', false);
key('ShiftLeft', false);
close(lens.sprint, 0.5);
assert(lens.perspectiveProjection[5] < scale);
key('KeyQ');
updateGame(scene, 0.1);
assert(lens.zoom > 1 && lens.zoom < 2.5);
updateGame(scene, 0.05);
close(lens.perspectiveProjection[5], scale * 2.5);
close(camera.location[0], 4.05);
key('KeyQ', false);
for (let frame = 0; frame < 18; frame++) updateGame(scene, 1 / 120);
close(lens.perspectiveProjection[5], scale);
close(lens.fovy, 80 * Math.PI / 180);

place(6);
key('KeyW');
key('ShiftLeft');
updateGame(scene, 0.1);
updateGame(scene, 0.1);
assert(camera.location[0] > 7 && camera.location[0] < 8, 'Closed first door blocks sprint');
place(3);
key('Space');
updateGame(scene, 0.1);
updateGame(scene, 0.1);
close(camera.location[0], 4.4);
assert(camera.location[1] > 1.7);
setGameInputPaused(true);
setGameInputPaused(false);
for (let i = 0; i < 16; i++) updateGame(scene, 0.1);
close(camera.location[0], 4.4);
place(3);
key('KeyW');
key('KeyD');
key('ShiftRight');
updateGame(scene, 0.1);
close(Math.hypot(camera.location[0] - 3, camera.location[2] + 4), 1.05);

updateGame(scene, 0.1);
close(lens.sprint, 1);
close(lens.perspectiveProjection[5], 1 / Math.tan(90 * Math.PI / 360));
key('ShiftRight', false);
updateGame(scene, 0.1);
updateGame(scene, 0.1);
close(lens.sprint, 0);
close(lens.perspectiveProjection[5], scale);

// Comfort settings must leave movement speed and base FOV intact.
lens.sprintFov = 0;
key('ShiftRight');
place(3);
updateGame(scene, 0.1);
close(lens.perspectiveProjection[5], scale);
close(Math.hypot(camera.location[0] - 3, camera.location[2] + 4), 1.05);
setLookSettings(1, 3);
key('KeyQ');
updateGame(scene, 0.1);
updateGame(scene, 0.1);
close(lens.perspectiveProjection[5], scale * 3);

// A single 30 Hz walk used to cross both the 4 cm rim and the 12 cm button.
setGameInputPaused(false);
key('KeyW');
const { SignalState } = await import('../dist/components/SignalState.js');
for (const [name, x, z] of [
    ['R07_PressurePlate', 5.32, -26.82],
    ['R08_PressurePlate', 14.2, -42.75],
    ['R09_ExitPressurePlate', 4.83, -48.48],
]) {
    for (const fps of [15, 30, 60, 120]) {
        camera.location = [x + 1.11, 1.7, z];
        camera.target = [x, 1.7, z];
        const frames = Math.ceil(.14 * fps);
        for (let i = 0; i < frames; i++) updateGame(scene, 1 / fps);
        close(camera.location[0], x + 1.11 - 7 * frames / fps);
        close(camera.location[1], 1.86);
        assert(scene.getEntityByName(name).getComponent(SignalState).active, name);
    }
}

// Approach the corner of the exit plate diagonally after a long frame.
camera.location = [5.94, 1.7, -49.59];
camera.target = [4.83, 1.7, -48.48];
updateGame(scene, .1);
close(camera.location[0], 5.94 - .7 / Math.sqrt(2));
close(camera.location[1], 1.86);

// Sprint into a jump across the clear strip in front of the gate.
for (const fps of [30, 60, 120]) {
    camera.location = [4.5, 1.7, -28.7];
    camera.target = [6, 1.7, -28.7];
    key('ShiftLeft');
    for (let i = 0; i < fps / 5; i++) updateGame(scene, 1 / fps);
    close(lens.sprint, 1);
    key('Space');
    for (let i = 0; i < fps * .4; i++) updateGame(scene, 1 / fps);
    assert(camera.location[1] > 1.7);
    close(lens.sprint, Math.exp(-.2));
    for (let i = 0; i < fps * .6; i++) {
        const previous = lens.sprint;
        updateGame(scene, 1 / fps);
        assert(lens.sprint > .6 && Math.abs(lens.sprint - previous) <= 5 / fps + 1e-6);
    }
    close(camera.location[1], 1.7);
    close(lens.sprint, 1);
    key('Space', false);
    key('ShiftLeft', false);
}
