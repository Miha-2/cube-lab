import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const events = new Map();
globalThis.window = { addEventListener(type, callback) { events.set(type, callback); } };
globalThis.ImageData = class { constructor(data, width, height) { Object.assign(this, { data, width, height }); } };
globalThis.createImageBitmap = async image => image;
globalThis.fetch = async () => new Response(await readFile(new URL('../data/map/map.glb', import.meta.url)));

const { createStarterScene } = await import('../dist/StarterScene.js');
const { Entity } = await import('../dist/Entity.js');
const { BoxCollider } = await import('../dist/components/BoxCollider.js');
const { Transform, TransformType } = await import('../dist/components/Transform.js');
const { updateGame } = await import('../dist/systems/GameSystem.js');

const scene = await createStarterScene();
const camera = scene.getEntityByName('PlayerCamera').getComponent(Transform);
const { Mesh } = await import('../dist/components/Mesh.js');
const { getMeshBounds } = await import('../dist/systems/BoxCollisionSystem.js');
const cloth = scene.getEntityByName('R05_GeneratorCloth');
const mesh = cloth.getComponent(Mesh);
const digits = scene.getEntityByName('R05_GeneratorCodeSign__Digits');
const sign = getMeshBounds(digits);
const hanging = getMeshBounds(cloth);
assert(!scene.getEntityByName('R05_Transformer'));
assert(hanging.min[0] > sign.max[0] && hanging.min[1] < sign.min[1] && hanging.max[1] > sign.max[1]);
camera.location = [-17, 1.7, -15.8];
camera.target = [-22, 1.45, -15.8];
assert.notEqual(updateGame(scene, 0), 'cloth');
camera.location = [-19.8, 1.7, -15.8];
camera.target = [-18, 1.5, -15.8];
assert.notEqual(updateGame(scene, 0), 'cloth');
camera.target = [-22, 1.45, -15.8];
const obstruction = new Entity();
const transform = new Transform(TransformType.Free);
transform.location = [-21, 1.5, -15.8];
transform.scale = [.1, .5, .5];
obstruction.addComponent(transform);
obstruction.addComponent(new BoxCollider());
scene.addEntity(obstruction);
events.get('keydown')({ code: 'KeyE', repeat: false });
assert.notEqual(updateGame(scene, 0), 'cloth');
scene.removeEntity(obstruction);
assert.equal(updateGame(scene, 0), 'cloth');
events.get('keydown')({ code: 'KeyE', repeat: false });
assert.equal(updateGame(scene, 0), undefined);
const tick = frames => {
    for (let i = 0; i < frames; i++) assert.notEqual(updateGame(scene, 1 / 30), 'cloth');
};
tick(15);
assert(mesh.verticesDirty);
assert(getMeshBounds(cloth).max[1] < hanging.max[1] && getMeshBounds(cloth).max[1] > .5);
tick(25);
const settled = getMeshBounds(cloth);
assert(settled.min[1] > 0 && settled.max[1] < .19);
assert.deepEqual(getMeshBounds(digits), sign);
mesh.verticesDirty = false;
events.get('keydown')({ code: 'KeyE', repeat: false });
tick(4);
assert(!mesh.verticesDirty);
assert.deepEqual(getMeshBounds(cloth), settled);

function useCloth(target, expected) {
    camera.target = target;
    assert.equal(updateGame(scene, 0), expected);
    events.get('keydown')({ code: 'KeyE', repeat: false });
    updateGame(scene, 0);
    for (let frame = 0; frame < 40; frame++) updateGame(scene, 1 / 30);
}
useCloth([-21.2, .05, -15.8], undefined);
assert.deepEqual(getMeshBounds(cloth), settled);
assert(!scene.getEntityByName('R06_StorageA_Cargo'));
const storage = scene.getEntityByName('R06_StorageACloth');
const before = getMeshBounds(storage);
const clue = getMeshBounds(scene.getEntityByName('R06_StorageAClue__Digit'));
assert(before.min[2] > clue.max[2] && before.min[0] < clue.min[0] && before.max[0] > clue.max[0]);
camera.location = [25, 1.7, -18.3];
useCloth([25, 1.8, -20.95], 'cloth');
const fallen = getMeshBounds(storage);
assert(fallen.max[1] < .19);
assert.deepEqual(getMeshBounds(cloth), settled);
useCloth([25, .05, -20.25], undefined);
assert.deepEqual(getMeshBounds(storage), fallen);

const { createReflectionScene } = await import('../dist/MapReflections.js');
const reflection = createReflectionScene(scene);
for (const name of ['R05_GeneratorCodeSign__Digits', 'R06_StorageAClue__Digit', 'R07_ContinuousFence', 'R07_Detail_FenceCrown']) {
    assert(!reflection.getEntityByName(name), name + ' should not be baked into static reflections');
}
