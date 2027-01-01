import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const events = new Map();
globalThis.window = { addEventListener(type, callback) { events.set(type, callback); } };
globalThis.ImageData = class { constructor(data, width, height) { Object.assign(this, { data, width, height }); } };
globalThis.createImageBitmap = async image => image;
globalThis.fetch = async () => new Response(await readFile(new URL('../data/map/map.glb', import.meta.url)));

const { createStarterScene } = await import('../dist/StarterScene.js');
const { Transform } = await import('../dist/components/Transform.js');
const { Carryable } = await import('../dist/components/Carryable.js');
const { updateGame } = await import('../dist/systems/GameSystem.js');

const scene = await createStarterScene();
const camera = scene.getEntityByName('PlayerCamera').getComponent(Transform);

const near = scene.getEntityByName('R08_MovingBridge').getComponent(Transform);
const far = scene.getEntityByName('R08_MovingBridgeFar').getComponent(Transform);
const cube = scene.getEntityByName('R07_Cube_02');
const carry = cube.getComponent(Carryable);
const body = cube.getComponent(Transform);
const tick = frames => {
    for (let i = 0; i < frames; i++) updateGame(scene, 1 / 20);
};
const close = (a, b) => assert(Math.abs(a - b) < 0.001, `${a} != ${b}`);

camera.location = [near.location[0], 1.7, near.location[2]];
camera.target = [near.location[0], 1.7, near.location[2] - 1];
body.location = [far.location[0], 0.5, far.location[2]];
for (let frame = 1; frame <= 165; frame++) {
    tick(1);
    close(camera.location[0], near.location[0]);
    close(carry.collider.location[0], far.location[0]);
    close(camera.location[1], 1.7);
    if (frame === 40) {
        close(near.location[0], 14.8);
        close(far.location[0], 5.2);
    }
    if (frame === 160) close(near.location[0], far.location[0]);
}

events.get('keydown')({ code: 'Space', repeat: false });
tick(1);
const takeoffX = camera.location[0];
tick(6);
assert(camera.location[1] > 2);
close(camera.location[0], takeoffX);

camera.location = [15, 1.7, -36];
camera.target = [15, 1.7, -37];
body.location = [5, 0.5, -36];
tick(55);
close(camera.location[2], scene.getEntityByName('R07_FinalRoom_Continuation').getComponent(Transform).location[2]);
close(camera.location[1], 1.7);
close(body.location[2], carry.spawn[2]);
// Each former ledge extended 30 cm beyond the floor. Clear the player's
// half-width by 10 cm so even partial support from a ledge would stop the fall.
for (const z of [-32.4, -39.6]) {
    camera.location = [6, 1.7, z];
    camera.target = [6, 1.7, z - 1];
    tick(10);
    assert(camera.location[1] < 1, 'Player caught on the pit rim');
    tick(45);
    close(camera.location[2], scene.getEntityByName('R07_FinalRoom_Continuation').getComponent(Transform).location[2]);
}
// Keep pressing into the shaft wall while falling past its three-metre seam.
for (const [z, code] of [[-32.31, 'KeyS'], [-39.69, 'KeyW']]) {
    camera.location = [5, 1.7, z];
    camera.target = [5, 1.7, z - 1];
    tick(2);
    events.get('keydown')({ code });
    let lowest = Infinity;
    for (let frame = 0; frame < 30 && camera.location[2] < -32; frame++) {
        tick(1);
        lowest = Math.min(lowest, camera.location[1]);
    }
    events.get('keyup')({ code });
    assert(lowest < -2, 'Shaft wall caught the player above the spikes');
    close(camera.location[2], scene.getEntityByName('R07_FinalRoom_Continuation').getComponent(Transform).location[2]);
}
console.log('PASS: both moving platforms, rider and cargo, jumping, spike recovery.');
