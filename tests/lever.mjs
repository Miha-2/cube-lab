import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const events = new Map();
globalThis.window = { addEventListener(type, callback) { events.set(type, callback); } };
globalThis.ImageData = class { constructor(data, width, height) { Object.assign(this, { data, width, height }); } };
globalThis.createImageBitmap = async image => image;
globalThis.fetch = async () => new Response(await readFile(new URL('../data/map/map.glb', import.meta.url)));
const { createStarterScene } = await import('../dist/StarterScene.js');
const { Transform, TransformType } = await import('../dist/components/Transform.js');
const { SignalState } = await import('../dist/components/SignalState.js');
const { SlidingDoor } = await import('../dist/components/SlidingDoor.js');
const { Lever } = await import('../dist/components/Lever.js');
const { Carryable } = await import('../dist/components/Carryable.js');
const { Mesh } = await import('../dist/components/Mesh.js');
const { BoxCollider } = await import('../dist/components/BoxCollider.js');
const { Entity } = await import('../dist/Entity.js');
const { BasicMaterial } = await import('../dist/data/Material.js');
const { updateGame } = await import('../dist/systems/GameSystem.js');
const { updateLever } = await import('../dist/systems/LeverSystem.js');
const { updatePressurePlates } = await import('../dist/systems/PressurePlateSystem.js');
const { updateCubeCarry, getHeldCubeCollider } = await import('../dist/systems/CubeCarrySystem.js');
const scene = await createStarterScene();
const camera = scene.getEntityByName('PlayerCamera').getComponent(Transform);
const root = scene.getEntityByName('R01_FreestandingLever');
const signal = root.getComponent(SignalState);
const handle = scene.getEntitiesByComponent(Lever)[0].getComponent(Transform);
const off = [...handle.rotation];
const position = root.getComponent(Transform).location;
const status = scene.getEntityByName('R01_FreestandingLever__FreestandingLever_Status').getComponent(Transform);
assert(status.worldMatrix[12] < position[0] - .1, 'Indicator faces the first doorway on the west side');
camera.location = [position[0], 1.7, position[2]+1.5];
camera.target = [position[0], .8, position[2]];
assert.equal(updateGame(scene, 0), 'leverOn', 'Looking at housing offers E interaction');
events.get('keydown')({ code: 'KeyE', repeat: false });
assert.equal(updateGame(scene, 0), 'leverOff');
assert.equal(signal.active, true);
assert.notDeepEqual([...handle.rotation], off, 'Handle visibly changes angle');
updateGame(scene, 0);
assert.equal(signal.active, true, 'E is consumed once');
events.get('keydown')({ code: 'KeyE', repeat: true });
updateGame(scene, 0);
assert.equal(signal.active, true, 'Keyboard repeat does not retoggle');
const away = { min: [-20,0,-20], max: [-19,1.8,-19] };
updatePressurePlates(scene, away, .6);
const exit = scene.getEntityByName('R01_Door02_Exit');
const panels = scene.getEntitiesByComponent(SlidingDoor).filter(e => e.parent === exit);
assert.equal(panels.length, 2);
assert(panels.every(e => Math.abs(e.getComponent(Transform).location[0] - e.getComponent(SlidingDoor).openX) < 1e-6));
for (const name of ['R01_FreestandingLever__FreestandingLever_Status', 'R01_LeverCable_Endpoint__Cable_End_Emissive']) {
    const material = scene.getEntityByName(name).getComponent(Mesh).getPrimitivesByMaterial(BasicMaterial)[0].material;
    assert.equal(material.baseColor[1], 1);
    assert.equal(material.emission[1], 2);
}
const original = [...camera.location];
camera.location = [position[0],1.7,position[2]+5];
assert.equal(updateLever(scene, camera, true), undefined);
assert.equal(signal.active, true, 'Out-of-reach use does nothing; lever stays on after leaving');
camera.location = original;
const wall = new Entity();
const wallTransform = new Transform(TransformType.Free);
wallTransform.location = [position[0],1,position[2]+.7];
wallTransform.scale = [.5,1,.1];
wall.addComponent(wallTransform); wall.addComponent(new BoxCollider()); scene.addEntity(wall);
assert.equal(updateLever(scene, camera, true), undefined);
assert.equal(signal.active, true, 'Wall blocks interaction');
scene.removeEntity(wall);
events.get('keyup')({ code: 'KeyE' });
events.get('keydown')({ code: 'KeyE', repeat: false });
assert.equal(updateGame(scene, 0), 'leverOn');
assert.equal(signal.active, false);
assert.deepEqual([...handle.rotation], off, 'Switching off restores original handle');
updatePressurePlates(scene, away, .12);
assert(panels.every(e => Math.abs(e.getComponent(Transform).location[0] - e.getComponent(SlidingDoor).closedX) < 1e-6));
assert.equal(scene.getEntityByName('R01_PressurePlate').getComponent(SignalState).active, false);
const cubeCollider = scene.getEntitiesByComponent(Carryable)[0].getComponent(Carryable).collider;
const cubePosition = cubeCollider.location;
camera.location = [cubePosition[0], cubePosition[1], cubePosition[2]+1.5];
camera.target = [...cubePosition];
assert.equal(updateCubeCarry(scene, camera, away, true, 0), 'drop');
assert.equal(getHeldCubeCollider(scene), cubeCollider);
camera.location = original;
camera.target = [position[0], .8, position[2]];
assert.equal(updateGame(scene, 0), 'drop', 'Held cube keeps drop prompt rather than lever prompt');
events.get('keydown')({ code: 'KeyE', repeat: false });
updateGame(scene, 0);
assert.equal(getHeldCubeCollider(scene), undefined, 'E drops held cube');
assert.equal(signal.active, false, 'Dropping cube does not also toggle lever');
// Facing the selector from the Storage entrance, +Z is right (B) and -Z is left (A).
const selector = scene.getEntityByName('R06_FreestandingLever');
const arm = scene.getEntitiesByComponent(Lever).find(e => e.parent === selector).getComponent(Transform);
const [sx, , sz] = selector.getComponent(Transform).location;
camera.location = [sx - 1.6, 1.7, sz];
camera.target = [sx, .9, sz];
function checkStorage(side) {
    assert.equal(arm.rotation[2] < 0, side === 'B', 'Handle points toward the open door');
    for (const route of ['A', 'B']) {
        const leaves = scene.getEntitiesByComponent(SlidingDoor).filter(e => e.parent.name === `R06_Storage${route}Door`);
        assert.equal(leaves.length, 2);
        for (const leaf of leaves) {
            const panel = leaf.getComponent(SlidingDoor);
            const expected = route === side ? panel.openX : panel.closedX;
            assert(Math.abs(leaf.getComponent(Transform).location[0] - expected) < .00001);
        }
        const wire = scene.entities.find(e => e.name?.startsWith(`R06_Cable_Lever${route}_Lead__`) && e.name.endsWith('_Emissive'));
        const light = wire.getComponent(Mesh).getPrimitivesByMaterial(BasicMaterial)[0].material;
        assert.equal(light.emission[1] > 0, route === side);
    }
}
checkStorage('B');
assert.equal(updateGame(scene, 0), 'leverLeft');
for (const side of ['A', 'B']) {
    events.get('keydown')({ code: 'KeyE', repeat: false });
    assert.equal(updateGame(scene, 0), side === 'A' ? 'leverRight' : 'leverLeft');
    events.get('keyup')({ code: 'KeyE' });
    updatePressurePlates(scene, away, .6);
    checkStorage(side);
}
console.log('PASS: real-map E toggle, repeat protection, handle rotation, green circuit, persistent activation, exit panels, range, wall occlusion and independent plate and Storage left/right routing.');
