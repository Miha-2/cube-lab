import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
globalThis.window = { addEventListener() {} };
globalThis.ImageData = class { constructor(data, width, height) { Object.assign(this, { data, width, height }); } };
globalThis.createImageBitmap = async image => image;
const bytes = await readFile(new URL('../data/map/map.glb', import.meta.url));
globalThis.fetch = async () => new Response(bytes);
const { createStarterScene } = await import('../dist/StarterScene.js');
const { Transform } = await import('../dist/components/Transform.js');
const { PressurePlate } = await import('../dist/components/PressurePlate.js');
const { SlidingDoor } = await import('../dist/components/SlidingDoor.js');
const { Carryable } = await import('../dist/components/Carryable.js');
const { SignalState } = await import('../dist/components/SignalState.js');
const { Mesh } = await import('../dist/components/Mesh.js');
const { BasicMaterial } = await import('../dist/data/Material.js');
const { getWorldBoxBounds, getPlayerBoxContacts, resolvePlayerBoxMovement } = await import('../dist/systems/BoxCollisionSystem.js');
const { updatePressurePlates } = await import('../dist/systems/PressurePlateSystem.js');
const scene = await createStarterScene();
const plate = scene.getEntitiesByComponent(PressurePlate)[0].getComponent(PressurePlate);
assert(plate.collider, 'Real plate collision proxy is associated');
const surface = getWorldBoxBounds(plate.collider);
const cx = (surface.min[0] + surface.max[0]) / 2, cz = (surface.min[2] + surface.max[2]) / 2;
const playerAt = (x, feet, z) => ({ min: [x-.3, feet, z-.3], max: [x+.3, feet+1.8, z+.3] });
const away = playerAt(-20, 0, -20);
const onPlate = playerAt(cx, surface.max[1], cz);
const signal = scene.getEntityByName('R01_PressurePlate').getComponent(SignalState);
const door = scene.getEntityByName('R01_Door01_ToLeverRoom');
const frame = scene.getEntityByName(`${door.name}__Door_Frame`).getComponent(Transform);
const frameBefore = [...frame.worldMatrix];
const panels = scene.getEntitiesByComponent(SlidingDoor).filter(e => e.parent === door);
assert.equal(panels.length, 2);
const cable = scene.getEntityByName('R01_PlateCable_Endpoint__Cable_End_Emissive');
const material = cable.getComponent(Mesh).getPrimitivesByMaterial(BasicMaterial)[0].material;
const crossDoor = () => {
    const start = [7, 1.7, -4], next = [9, 1.7, -4];
    resolvePlayerBoxMovement(getPlayerBoxContacts(scene, start, 1.7, .3, .1), start, next);
    return next[0];
};
updatePressurePlates(scene, away, 1);
assert.equal(signal.active, false);
assert(crossDoor() < 8, 'Closed panels block player');
updatePressurePlates(scene, onPlate, .3);
assert.equal(signal.active, true);
assert.equal(material.baseColor[1], 1);
assert.equal(material.emission[1], 2);
for (const entity of panels) {
    const panel = entity.getComponent(SlidingDoor);
    const x = entity.getComponent(Transform).location[0];
    const outer = Math.sign(panel.openX) * 0.5;
    const visible = (position, edge) => {
        const [nx, , , distance] = panel.clipPlane(position);
        return nx * edge + distance >= 0;
    };
    assert(visible(panel.closedX, outer), 'Closed panel fills the opening');
    assert(visible(x, -outer) && !visible(x, outer), 'Only the part inside the rotated frame stays visible');
    assert(!visible(panel.openX, -outer), 'Open panel is behind the wall');
}
updatePressurePlates(scene, onPlate, .3);
assert.equal(crossDoor(), 9, 'Open panels and their rotated proxies leave doorway clear');
assert.deepEqual([...frame.worldMatrix], frameBefore, 'Frame stays fixed');
for (let frame = 0; frame < 8; frame++) {
    updatePressurePlates(scene, playerAt(cx, surface.max[1]+1, cz), 1/60);
}
assert.equal(signal.active, false, 'Jumping above plate does not press it');
assert(panels.every(e => e.getComponent(Transform).location[0] === e.getComponent(SlidingDoor).closedX),
    'Door is fully closed within eight frames at 60 FPS after weight is removed');
assert(crossDoor() < 8, 'Removing weight closes collision panels');
assert.equal(material.emission[1], 0);
const cube = scene.getEntitiesByComponent(Carryable)[0];
const cubeTransform = cube.getComponent(Transform);
const cubeBounds = getWorldBoxBounds(cube.getComponent(Carryable).collider);
const offset = [cx-(cubeBounds.min[0]+cubeBounds.max[0])/2, surface.max[1]-cubeBounds.min[1], cz-(cubeBounds.min[2]+cubeBounds.max[2])/2];
cubeTransform.location = cubeTransform.location.map((v,i) => v+offset[i]);
updatePressurePlates(scene, away, 1);
assert.equal(signal.active, true, 'Resting cube powers plate without player');
assert.equal(crossDoor(), 9);
assert.equal(scene.getEntityByName('R01_FreestandingLever').getComponent(SignalState).active, false, 'Other circuit unchanged');
console.log('PASS: real-map player/cube activation, green cable, jumping release, opening/closing rotated door collisions, fixed frame, independent lever circuit.');
