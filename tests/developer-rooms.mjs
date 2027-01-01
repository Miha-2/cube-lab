import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
globalThis.window = { addEventListener() {} };
globalThis.ImageData = class { constructor(data, width, height) { Object.assign(this, { data, width, height }); } };
globalThis.createImageBitmap = async image => image;
globalThis.fetch = async () => new Response(await readFile(new URL('../data/map/map.glb', import.meta.url)));

const { createStarterScene } = await import('../dist/StarterScene.js');
const { Transform } = await import('../dist/components/Transform.js');
const { updateGame } = await import('../dist/systems/GameSystem.js');

const scene = await createStarterScene();
const camera = scene.getEntityByName('PlayerCamera').getComponent(Transform);
const { enableDeveloperRooms } = await import('../dist/DeveloperRooms.js');
const { BoxCollider } = await import('../dist/components/BoxCollider.js');
const { getWorldBoxBounds } = await import('../dist/systems/BoxCollisionSystem.js');

const { getKeypadInteractionTarget } = await import('../dist/systems/HubSystem.js');
globalThis.location = { href: 'http://localhost/', replace(url) { this.href = url.href; } };
globalThis.Option = class { constructor(name, value) { this.value = value; } };
let select;
globalThis.document = {
    createElement: () => ({ options: [], add(option) { this.options.push(option.value); }, append(_, input) { select = input; } }),
    getElementById: () => ({ prepend() {} })
};

enableDeveloperRooms(scene);
assert.equal(new Set(select.options).size, select.options.length);
for (const id of select.options) {
    select.value = id;
    select.onchange();
    enableDeveloperRooms(scene);
    const [x, , z] = camera.location;
    if (id) assert.equal(select.value, id);
    if (id === 'b') assert(x > 22 && z < -9 && z > -13);
    for (let frame = 0; frame < 10; frame++) updateGame(scene, 1 / 30);
    assert(Math.abs(camera.location[1] - 1.7) < 0.001, id + ' needs a floor');
    if (id === 'keypad') assert.equal(getKeypadInteractionTarget(scene)?.locked, false);
    for (const entity of scene.getEntitiesByComponent(BoxCollider)) {
        const { min, max } = getWorldBoxBounds(entity.getComponent(Transform));
        if (min[1] >= 1.9 || max[1] < 0.001) continue;
        if (x + .3 > min[0] && x - .3 < max[0] && z + .3 > min[2] && z - .3 < max[2]) {
            assert.fail(id + " intersects " + entity.name);
        }
    }
}

// Aim at the seam between both leaves. Unsolved puzzles must not reclose the door.
const { SlidingDoor } = await import('../dist/components/SlidingDoor.js');
const { SignalState } = await import('../dist/components/SignalState.js');
const { updatePressurePlates } = await import('../dist/systems/PressurePlateSystem.js');
const openDoor = enableDeveloperRooms(scene);
const tick = () => updatePressurePlates(scene, { min: [1, 0, -1], max: [1.6, 1.8, -.4] }, 1);
const panels = scene.getEntitiesByComponent(SlidingDoor);
const doors = new Set(panels.map(panel => panel.parent));
assert.equal(doors.size, 13);
const open = panel => Math.abs(panel.getComponent(Transform).location[0] - panel.getComponent(SlidingDoor).openX) < .001;
for (const door of doors) {
    const selector = scene.getEntityByName('R06_FreestandingLever').getComponent(SignalState);
    selector.active = door.name === 'R06_StorageBDoor';
    tick();
    const leaves = panels.filter(panel => panel.parent === door);
    assert(!leaves.some(open), door.name + ' starts closed');
    const m = door.getComponent(Transform).worldMatrix;
    camera.target = [m[12], 1.7, m[14]];
    camera.location = [m[12] + 4 * m[8], 1.7, m[14] + 4 * m[10]];
    openDoor();
    tick();
    assert(!leaves.some(open), door.name + ' out of reach');
    camera.location = [m[12] + 2 * m[8], 1.7, m[14] + 2 * m[10]];
    openDoor();
    tick();
    assert(leaves.every(open), door.name);
}
camera.location = [10, 1.7, -28];
camera.target = [10, 1.7, -30];
openDoor();
tick();
tick();
assert(panels.every(open));
assert(scene.getEntityByName('R07_FenceGate').getComponent(Transform).location[1] <= -2);
assert(!scene.getEntityByName('R09_WallLever').getComponent(SignalState).active);
