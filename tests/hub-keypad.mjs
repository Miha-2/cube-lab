import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const events = new Map();
globalThis.window = { addEventListener(type, callback) { events.set(type, callback); } };
globalThis.ImageData = class { constructor(data, width, height) { Object.assign(this, { data, width, height }); } };
globalThis.createImageBitmap = async image => image;
globalThis.fetch = async () => new Response(await readFile(new URL('../data/map/map.glb', import.meta.url)));

const { createStarterScene } = await import('../dist/StarterScene.js');
const { Transform, TransformType } = await import('../dist/components/Transform.js');
const { Entity } = await import('../dist/Entity.js');
const { BoxCollider } = await import('../dist/components/BoxCollider.js');
const { Mesh } = await import('../dist/components/Mesh.js');
const { BasicMaterial } = await import('../dist/data/Material.js');
const { SignalIndicator } = await import('../dist/components/SignalIndicator.js');
const { SignalState } = await import('../dist/components/SignalState.js');
const { SlidingDoor } = await import('../dist/components/SlidingDoor.js');
const { Carryable } = await import('../dist/components/Carryable.js');
const { updateGame } = await import('../dist/systems/GameSystem.js');
const { updatePressurePlates } = await import('../dist/systems/PressurePlateSystem.js');
const { PressurePlate } = await import('../dist/components/PressurePlate.js');
const { getWorldBoxBounds, getBoxHitDistance, getPlayerBoxContacts, resolvePlayerBoxMovement } = await import('../dist/systems/BoxCollisionSystem.js');
const { submitKeypadCode, getKeypadInteractionTarget } = await import('../dist/systems/HubSystem.js');
const { createKeypadDialog } = await import('../dist/KeypadDialog.js');

const { createPuzzleCodes } = await import('../dist/PuzzleCodes.js');
const codes = createPuzzleCodes();
const { power, storageInput, storageOutput, exit } = codes;
assert.equal(new Set(power + storageInput + storageOutput).size, 6);
assert.equal(new Set(exit).size, 4);
const scene = await createStarterScene(undefined, codes);
const camera = scene.getEntityByName('PlayerCamera').getComponent(Transform);
const pad = scene.getEntityByName('R02_FourDigitKeypad').getComponent(SignalState);
const status = scene.entities.find(e => e.name?.startsWith('R02_FourDigitKeypad__') && e.name.endsWith('_Status'));
const led = status.getComponent(Mesh).getPrimitivesByMaterial(BasicMaterial)[0].material;
const gateLights = [
    'R02_CenterGate__Door_Outline',
    'R02_CenterGate__Door_Indicator_TopLeft',
    'R02_CenterGate__Door_Indicator_TopRight',
    'R02_CenterGate__LockBadge__Display_EmissiveBorder'
].map(name => scene.getEntityByName(name).getComponent(SignalIndicator));
const visible = name => scene.getEntityByName(name).getComponent(Transform).scale[0] > 0;
const hubDigits = 'R02_FourDigitKeypad__Keypad4_Display__Digits';
const powerDigits = 'R02_SecurityDisplay__Artwork__PowerDigits';
const storageRow = 'R02_SecurityDisplay__Artwork__StorageDigits';
function checkHubDisplay(unlocked) {
    assert(visible(powerDigits) && visible(hubDigits), 'Saved Power digits remain visible');
    assert(!visible('R02_FourDigitKeypad__Keypad4_Digit_1') && !visible('R02_SecurityDisplay__PowerSlot1'));
    for (const light of gateLights) assert.equal(light.lastActive, unlocked);
    for (const name of ['R02_CenterGate__LockBadge__Artwork', 'R02_SecurityDisplay__Instruction',
        'R02_SecurityDisplay__StorageSlot1']) {
        assert.equal(scene.getEntityByName(name).getComponent(Transform).scale[0] === 0, unlocked, name);
    }
    for (const name of ['R02_CenterGate__LockBadge__Check', 'R02_SecurityDisplay__Artwork__Check',
        storageRow]) {
        assert.equal(scene.getEntityByName(name).getComponent(Transform).scale[0] > 0, unlocked, name);
    }
}
const away = { min: [10, 0, -13], max: [10.6, 1.8, -12.4] };
const tick = () => updatePressurePlates(scene, away, 1);
const open = name => {
    const panels = scene.getEntitiesByComponent(SlidingDoor).filter(e => e.parent.name === name);
    assert.equal(panels.length, 2, name);
    return panels.every(e => Math.abs(e.getComponent(Transform).location[0] - e.getComponent(SlidingDoor).openX) < 0.0001);
};
const cross = (start, end) => {
    const next = [...end];
    resolvePlayerBoxMovement(getPlayerBoxContacts(scene, start, 1.7, 0.3, 0.1), start, next);
    return next;
};
const crossGate = () => cross([10, 1.7, -17], [10, 1.7, -19])[2];
const sideDoors = ['R02_PowerDoor', 'R02_StorageDoor'];
const moveTo = (x, z, y = 0) => updatePressurePlates(scene, {
    min: [x - 0.3, y, z - 0.3], max: [x + 0.3, y + 1.8, z + 0.3]
}, 1);
moveTo(1.6, -1.3);
moveTo(10, -9.9);
assert(sideDoors.every(name => !open(name)), 'Side doors stay closed in the entrance corridor');
assert(cross([7, 1.7, -15], [5, 1.7, -15])[0] > 6);
assert(cross([13, 1.7, -15], [15, 1.7, -15])[0] < 14);
moveTo(10, -15);
assert(sideDoors.every(name => !open(name)), 'Lobby center leaves both doors closed');
moveTo(8, -15);
assert(open(sideDoors[0]) && !open(sideDoors[1]));
assert.equal(cross([7, 1.7, -15], [5, 1.7, -15])[0], 5);
moveTo(2, -15);
assert(!open(sideDoors[0]));
moveTo(4, -15);
assert(open(sideDoors[0]), 'Power opens on return');
moveTo(12, -15);
assert(!open(sideDoors[0]) && open(sideDoors[1]));
assert.equal(cross([13, 1.7, -15], [15, 1.7, -15])[0], 15);
moveTo(18, -15);
assert(!open(sideDoors[1]));
moveTo(16, -15);
assert(open(sideDoors[1]), 'Storage opens on return');
assert(crossGate() > -18);

function weightPlate(room, name = room + '_PressurePlate', cubeRoom = room) {
    const plate = scene.getEntitiesByComponent(PressurePlate).find(e => e.parent.name === name);
    const surface = getWorldBoxBounds(plate.getComponent(PressurePlate).collider);
    const cube = scene.getEntitiesByComponent(Carryable).find(e => e.name === cubeRoom || e.name.startsWith(cubeRoom + '_'));
    const bounds = getWorldBoxBounds(cube.getComponent(Carryable).collider);
    const offset = [0, 1, 2].map(i => (surface.min[i] + surface.max[i] - bounds.min[i] - bounds.max[i]) / 2);
    offset[1] = surface.max[1] - bounds.min[1];
    const transform = cube.getComponent(Transform);
    transform.location = transform.location.map((value, i) => value + offset[i]);
    tick();
}
assert(scene.getEntityByName('R07_Cube_02').getComponent(Carryable).collider);
const sideRoom = 'R07_SideRoomDoor';
assert(!open(sideRoom));
moveTo(10.7, -27.61);
assert(!open(sideRoom), 'Walking through the beam does not trigger the switch');
assert(!scene.getEntityByName('R07_Cube_01'));
const blocker = scene.getEntityByName('R07_Cube_02').getComponent(Transform);
const spawn = [...blocker.location];
blocker.location = [10.7, .5, -27.61];
for (let i = 0; i < 5; i++) tick();
assert(open(sideRoom), 'The cube holds the door open without a timer');
moveTo(17, -26);
blocker.location = spawn;
tick();
assert(!open(sideRoom), 'Clearing the beam closes the door');

const { getMeshBounds } = await import('../dist/systems/BoxCollisionSystem.js');
const crown = scene.getEntityByName('R07_Detail_FenceCrown');
const crossFence = () => cross([10, 1.7, -29], [10, 1.7, -31])[2];
assert(crossFence() > -30);
const hubPlate = scene.getEntitiesByComponent(PressurePlate).find(e => e.parent.name === 'R07_PressurePlate');
const button = getWorldBoxBounds(hubPlate.getComponent(PressurePlate).collider);
moveTo(5.32, -26.82, button.max[1]);
assert.equal(crossFence(), -31);
const crownTop = getMeshBounds(crown).max[1];
assert(crownTop > .01 && crownTop < .05, 'A low strip of the lowered gate remains visible');
moveTo(10, -30);
assert.equal(crossFence(), -31, 'The fence waits until the passage is clear');
tick();
assert(crossFence() > -30);
const { updateLever } = await import('../dist/systems/LeverSystem.js');
const lit = name => scene.getEntityByName(name).getComponent(SignalIndicator).lastActive;
assert(!scene.entities.some(e => /^R0[34]_PlateCable_/.test(e.name)));
assert(!scene.getEntityByName('R04_PlateToLever'));
const firstLight = 'R03_D1__Door_Indicator_SideLeft';
const doorLight = 'R04_ExitDoor__Door_Indicator_SideLeft';
const powerLines = () => ['R03_Laser', 'R04_Latch', 'R04_Plate', 'R04_Laser']
    .map(name => lit(name + 'ToDoor__Cable_Straight_Emissive'));
const firstCube = scene.getEntityByName('R03_Cube_01').getComponent(Transform);
const secondCube = scene.getEntityByName('R04_Cube_01').getComponent(Transform);
assert(!open('R03_D1') && !lit(firstLight) && !open('R04_ExitDoor'));
weightPlate('R03');
assert(!open('R03_D1'), 'Decoy does not open D1');
assert.deepEqual(powerLines(), [false, false, false, false], 'Decoy powers no door cables');
firstCube.location = [-2.6, .5, -12.27];
tick();
assert(open('R03_D1') && lit(firstLight) && !open('R04_ExitDoor'));
assert.deepEqual(powerLines(), [true, false, false, false]);
camera.location = [-11, 1.7, -12.15];
camera.target = [-12.4, .65, -12.15];
updateLever(scene, camera, true);
assert(scene.getEntityByName('R04_FreestandingLever').getComponent(SignalState).active);
assert.equal(updateLever(scene, camera, true), 'leverOn');
assert.equal(updateLever(scene, camera, true), 'leverOff');
weightPlate('R04', 'R04_PressurePlate', 'R03');
assert(open('R03_D1'), 'Lever keeps D1 open after moving the first cube');
assert(!open('R04_ExitDoor'), 'P1 alone is insufficient');
assert.deepEqual(powerLines(), [false, true, true, false], 'The latch replaces the laser and P1 lights one side of D2');
secondCube.location = [-11.435, .5, -17.08];
tick();
assert(open('R04_ExitDoor') && lit(doorLight));
assert.deepEqual(powerLines(), [false, true, true, true]);
const onPlate = firstCube.location;
firstCube.location = [-10, .5, -13.5];
tick();
assert(!open('R04_ExitDoor') && !lit(doorLight), 'L2 alone is insufficient');
assert.deepEqual(powerLines(), [false, true, false, true], 'L2 stays lit when P1 is released');
firstCube.location = onPlate;
tick();
assert(open('R04_ExitDoor'));

const clueB = scene.getEntityByName('R06_StorageBClue__Digit').getComponent(Transform);
const display = scene.getEntityByName('R06_StorageCodeDisplay__Digits').getComponent(Transform);
const plateB = scene.getEntitiesByComponent(PressurePlate).find(e => e.parent.name === 'R06_StorageBPlate');
const surfaceB = getWorldBoxBounds(plateB.getComponent(PressurePlate).collider);
assert.equal(clueB.scale[0], 0);
const divider = ['10', '12'].map(id =>
    getWorldBoxBounds(scene.getEntityByName(`COL_R06_WingFront_${id} physics`).getComponent(Transform)));
assert(surfaceB.max[0] < divider[0].min[0], 'Storage B plate is outside the room');
const xB = (surfaceB.min[0] + surfaceB.max[0]) / 2;
const zB = (surfaceB.min[2] + surfaceB.max[2]) / 2;
updatePressurePlates(scene, { min: [xB - .3, surfaceB.max[1], zB - .3], max: [xB + .3, 1.96, zB + .3] }, 1);
assert.equal(clueB.scale[0], 1);
assert(lit('R06_Cable_Plate_Lead__Cable_Straight_Emissive'));
const digit = clueB.worldMatrix.slice(12, 15);
// Include the player's half-width: one foot on the edge still counts as a press.
for (const x of [surfaceB.min[0] - .3, surfaceB.max[0] + .3]) {
    for (const z of [surfaceB.min[2] - .3, surfaceB.max[2] + .3]) {
        const eye = [x, surfaceB.max[1] + 1.7, z];
        const ray = eye.map((v, i) => digit[i] - v);
        const length = Math.hypot(...ray);
        const direction = ray.map(v => v / length);
        assert(divider.some(wall => getBoxHitDistance(eye, direction, wall, length) !== undefined),
            'Divider blocks the Storage B digit from the entire plate');
    }
}
tick();
assert.equal(clueB.scale[0], 0, 'Stepping off hides the clue');
weightPlate('R06', 'R06_StorageBPlate');
assert.equal(clueB.scale[0], 1, 'The Storage A cube keeps the clue visible inside B');
assert.equal(display.scale[0], 0);

camera.location = [12.37, 1.7, -13];
camera.target = [12.37, 0.92, -17.2];
assert.equal(updateGame(scene, 0), undefined, 'Out of reach');
camera.location = [12.37, 1.7, -15.5];
assert.equal(updateGame(scene, 0), 'keypad');
const wall = new Entity();
const obstacle = new Transform(TransformType.Free);
obstacle.location = [12.37, 1.2, -16.3];
obstacle.scale = [0.6, 1.2, 0.1];
wall.addComponent(obstacle);
wall.addComponent(new BoxCollider());
scene.addEntity(wall);
assert.equal(updateGame(scene, 0), undefined, 'A wall blocks keypad interaction');
scene.removeEntity(wall);
events.get('keydown')({ code: 'KeyE', repeat: false });
assert.equal(updateGame(scene, 0), 'openKeypad');
assert.equal(updateGame(scene, 0), 'keypad');
assert(getKeypadInteractionTarget(scene).locked);
// Exercise keyboard entry across separate visits, including a different terminal.
const handlers = {};
const field = () => ({ classList: { toggle(name, active) { this[name] = active; } } });
const slots = Array.from({ length: 4 }, field);
const labels = slots.map(field);
const parts = slots.map(field);
const confirm = {};
const dialog = {
    ...field(),
    querySelector: key => key === '[data-key=confirm]' ? confirm : field(),
    querySelectorAll: key => key.endsWith('span') ? slots : key.endsWith('small') ? labels : parts,
    addEventListener: (key, fn) => { handlers[key] = fn; },
    showModal() { this.open = true; },
    close() { this.open = false; }
};
globalThis.document = { querySelector: () => dialog };
const keypadClosures = [];
const keypad = createKeypadDialog(scene, {}, held => keypadClosures.push(held));
const press = key => handlers.keydown({ key, preventDefault() {}, stopPropagation() {} });
keypad.open();
handlers.click({ target: { closest: () => ({ dataset: { key: 'part1' } }) } });
press(storageOutput[0]);
assert(parts[1].classList.incomplete, 'The two-digit field still needs a digit');
assert(visible(hubDigits) && visible(storageRow) && !visible(powerDigits));
assert(!visible('R02_FourDigitKeypad__Keypad4_Digit_3'));
assert(visible('R02_FourDigitKeypad__Keypad4_Digit_4'));
press(storageOutput[1]);
assert(!parts[1].classList.incomplete && parts[0].classList.incomplete);
let consumed = false;
handlers.keydown({ key: 'Escape', preventDefault() {}, stopPropagation() { consumed = true; } });
assert(consumed && !keypad.isOpen, 'Escape closes the keypad without reaching the pause shortcut');
handlers.cancel({ preventDefault() {} });
assert.deepEqual(keypadClosures, [true], 'Escape defers mouse capture and a duplicate cancel cannot close twice');
keypad.open();
assert.equal(slots[1].textContent, storageOutput, 'Storage can be filled first');
press(power[0]);
press(power[1]);
assert.equal(slots[0].textContent, power);
assert(confirm.disabled);
press('Enter');
assert(keypad.isOpen && !pad.active, 'Saving all digits cannot bypass Storage');
handlers.click({ target: { closest: () => ({ dataset: { key: 'part1' } }) } });
press('Backspace');
press('Backspace');
press('Escape');
assert(!keypad.isOpen);
assert(!submitKeypadCode(scene, power + storageOutput), 'Cannot bypass the Storage terminal');
assert(!submitKeypadCode(scene, power + storageInput), 'Clue digits are not the Storage output');
assert(!submitKeypadCode(scene, '0000'));
assert(!pad.active);
checkHubDisplay(false);
assert(led.emission[0] > 0 && led.emission[1] === 0, 'Wrong code keeps the red LED');
assert(crossGate() > -18);
camera.location = [17.65, 1.7, -15];
camera.target = [19.55, 0.92, -15];
assert.equal(updateGame(scene, 0), 'keypad');
assert.equal(getKeypadInteractionTarget(scene).kind, 'storage');
const storageDigits = scene.getEntityByName('R06_TwoDigitKeypad__Keypad_Display__Digits');
const storageLED = scene.getEntityByName('R06_TwoDigitKeypad__Keypad_Status')
    .getComponent(Mesh).getPrimitivesByMaterial(BasicMaterial)[0].material;
function checkStorageKeypad(solved) {
    for (const side of ['Left', 'Right']) {
        const slot = scene.getEntityByName(`R06_TwoDigitKeypad__Keypad_Digit_${side}`);
        assert.equal(slot.getComponent(Transform).scale[0] === 0, solved);
    }
    assert.equal(storageDigits.getComponent(Transform).scale[0] > 0, solved);
    assert.equal(storageLED.emission[1] > 0, solved);
}
assert(!submitKeypadCode(scene, storageInput[1] + storageInput[0]));
checkStorageKeypad(false);
assert.equal(display.scale[0], 0);
keypad.open();
assert.equal(slots[0].textContent, '–');
press(storageInput[0]);
assert(storageDigits.getComponent(Transform).scale[0] > 0 && display.scale[0] === 0, 'Input is visible before the reward');
assert(!parts[0].classList.incomplete);
press('Backspace');
assert(parts[0].classList.incomplete);
checkStorageKeypad(false);
press(storageInput[0]);
press(storageInput[1]);
press('Enter');
assert(!keypad.isOpen);
checkStorageKeypad(true);
assert.equal(display.scale[0], 1);
assert.equal(updateGame(scene, 0), 'keypad');
camera.location = [12.37, 1.7, -15.5];
camera.target = [12.37, 0.92, -17.2];
assert.equal(updateGame(scene, 0), 'keypad');
assert(!getKeypadInteractionTarget(scene).locked);
assert(!submitKeypadCode(scene, power + storageInput));
keypad.open();
assert.equal(slots[0].textContent, power);
press(storageOutput[0]);
press('Escape');
keypad.open();
assert.equal(slots[1].textContent, storageOutput[0] + '–');
press(storageOutput[1]);
press('Enter');
assert(!keypad.isOpen);
assert(pad.active);
checkHubDisplay(true);
checkStorageKeypad(true);
assert.equal(led.emission[1], 2, 'The keypad turns green');
tick();
assert(open('R02_CenterGate'));
assert.equal(crossGate(), -19);
assert.equal(updateGame(scene, 0), 'keypad', 'Solved keypad remains interactive');
keypad.open();
assert(keypad.isOpen);
press('Enter');
assert(!keypad.isOpen && pad.active);
assert(open('R02_CenterGate'));

const sideCube = scene.getEntityByName('R07_Cube_03').getComponent(Transform);
blocker.location = [10.7, .5, -27.61];
tick();
assert(open(sideRoom));
sideCube.location = [13, .5, -26];
weightPlate('R07', 'R07_PressurePlate', 'R07_Cube_02');
assert(!open(sideRoom));
assert.equal(crossFence(), -31);
weightPlate('R08', 'R08_PressurePlate', 'R07_Cube_03');
assert(open('R08_PlateDoor') && !open('R09_LeftDoor'));
camera.location = [14.65, 1.7, -52.5];
camera.target = [14.65, 1.37, -53.99];
updateLever(scene, camera, true);
tick();
assert(!open('R09_LeftDoor'), 'Wall lever only controls the fence');
assert(scene.getEntityByName('R09_WallLever').getComponent(SignalState).active);
assert.equal(updateLever(scene, camera, true), 'leverOn');
assert(!scene.getEntityByName('R09_WallLever').getComponent(SignalState).active);
const housing = getMeshBounds(scene.getEntityByName('R09_WallLever__WallLever_Housing'));
assert(housing.max[0] - housing.min[0] > .8);
assert.equal(updateLever(scene, camera, true), 'leverOff');
blocker.location = [5.525, .5, -42.52];
tick();
assert.equal(crossFence(), -31, 'Fence stays down after retrieving the first cube');
assert.equal(updateLever(scene, camera, true), 'leverOn');
tick();
assert(crossFence() > -30, 'Switching off the lever raises the fence when the plate is clear');
assert.equal(updateLever(scene, camera, true), 'leverOff');
tick();
assert.equal(crossFence(), -31, 'Switching the lever back on lowers the fence again');
assert(!open(sideRoom) && open('R09_LeftDoor'));
blocker.location = [5.525, .5, -41];
tick();
assert(!open('R09_LeftDoor'), 'D3 closes when the second laser clears');
blocker.location = [5.525, .5, -42.52];
tick();

camera.location = [9.5, 1.7, -50.79];
camera.target = [11, 1.64, -50.79];
assert.equal(updateGame(scene, 0), 'keypad');
assert(getKeypadInteractionTarget(scene).locked);
assert(!submitKeypadCode(scene, exit), 'The code alone cannot power the screen');
weightPlate('R09', 'R09_ExitPressurePlate', 'R07_Cube_03');
assert(!open('R08_PlateDoor') && open('R09_LeftDoor'));
assert(lit('R09_PlateFeed__Cable_Straight_Emissive'));
assert(!lit('R09_Cable_Keypad_ToExit__Cable_Straight_Emissive'));
assert.equal(updateGame(scene, 0), 'keypad');
assert(!getKeypadInteractionTarget(scene).locked);
assert(!submitKeypadCode(scene, exit.split('').reverse().join('')));
assert(!open('R09_ExitDoor'));
keypad.open();
assert.deepEqual(labels.map(label => label.textContent), ['△', '◇', '○', '□']);
for (const digit of '8888') press(digit);
assert(visible('R09_ExitKeypad__Digits') && !open('R09_ExitDoor'));
press('Enter');
assert(!visible('R09_ExitKeypad__Digits'), 'Invalid code clears the model');
for (const digit of exit) press(digit);
assert.deepEqual(slots.map(slot => slot.textContent), [...exit]);
press('Enter');
assert(!keypad.isOpen);
tick();
assert(open('R09_ExitDoor'));

const readout = getMeshBounds(scene.getEntityByName('R09_ExitKeypad__Digits'));
const firstSlot = getMeshBounds(scene.getEntityByName('R09_ExitKeypad__Slot_1'));
const lastSlot = getMeshBounds(scene.getEntityByName('R09_ExitKeypad__Slot_4'));
assert(readout.min[1] > firstSlot.min[1] && readout.max[1] < firstSlot.max[1]);
assert(readout.min[2] > Math.min(firstSlot.min[2], lastSlot.min[2]) &&
    readout.max[2] < Math.max(firstSlot.max[2], lastSlot.max[2]), 'Digits fit inside the wall display');
assert(lit('R09_Cable_Keypad_ToExit__Cable_Straight_Emissive'));
assert.equal(updateGame(scene, 0), 'keypad');
console.log('PASS: hub routes, Power, Storage, Central Hub, fence lever, exit plate, code and door.');
