import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { vec3, quat } from 'gl-matrix';

// The importer uses browser image/event APIs even for solid-color materials.
globalThis.window = { addEventListener() {} };
globalThis.ImageData = class { constructor(data, width, height) { Object.assign(this, { data, width, height }); } };
globalThis.createImageBitmap = async image => image;
const { Scene } = await import('../dist/Scene.js');
const { Entity } = await import('../dist/Entity.js');
const { Transform, TransformType } = await import('../dist/components/Transform.js');
const { BoxCollider } = await import('../dist/components/BoxCollider.js');
const { Carryable } = await import('../dist/components/Carryable.js');
const { GLTFParser } = await import('../dist/parsers/GLTFParser.js');
const { computeTransforms } = await import('../dist/systems/TransformSystem.js');
const { getCubeImpacts, updateCubeCarry, getCubeInteractionTarget, getHeldCubeCollider } = await import('../dist/systems/CubeCarrySystem.js');
const { syncBoxColliders, getPlayerBoxContacts, resolvePlayerBoxMovement } = await import('../dist/systems/BoxCollisionSystem.js');

const { SignalState } = await import('../dist/components/SignalState.js');
const { updatePressurePlates } = await import('../dist/systems/PressurePlateSystem.js');
const { getMeshBounds } = await import('../dist/systems/BoxCollisionSystem.js');
const bytes = new Uint8Array(await readFile(new URL('../data/map/map.glb', import.meta.url)));
const parser = new GLTFParser();
await parser.setBinary(bytes);
const cubeNode = parser.data.nodes.find(node => ['R01_PuzzleCube', 'R01_Cube_01', 'CUBE'].includes(node.name));
assert(cubeNode, 'Expected the map cube');
// Test the next export's property without modifying the user's current GLB.
cubeNode.name = 'NameDoesNotControlPickup';
cubeNode.extras = { ...cubeNode.extras, game_type: 'cube' };
let scene = await parser.parseScene(parser.data.scene ?? 0);
const taggedCubes = parser.data.nodes.filter(node => node.extras?.game_type === 'cube');
assert.equal(scene.getEntitiesByComponent(Carryable).length, taggedCubes.length);
assert(scene.getEntityByName('NameDoesNotControlPickup').getComponent(Carryable));
// Exercise the real map loader and its direct entity-to-collider association.
// Add a collision proxy to old exports, without changing the file on disk.
const proxyName = 'Test_Cube_CollisionProxy';
const proxyIndex = parser.data.nodes.length;
parser.data.nodes.push({ name: proxyName, scale: [.5, .5, .5], extras: { collision_type: 'box' } });
cubeNode.children = [...(cubeNode.children ?? []), proxyIndex];
const oldJsonLength = new DataView(bytes.buffer, bytes.byteOffset).getUint32(12, true);
const json = new TextEncoder().encode(JSON.stringify(parser.data));
const padded = new Uint8Array(Math.ceil(json.length / 4) * 4).fill(32); padded.set(json);
const binaryTail = bytes.slice(20 + oldJsonLength);
const taggedGlb = new Uint8Array(20 + padded.length + binaryTail.length);
taggedGlb.set(bytes.slice(0, 20)); taggedGlb.set(padded, 20); taggedGlb.set(binaryTail, 20 + padded.length);
const header = new DataView(taggedGlb.buffer); header.setUint32(8, taggedGlb.length, true); header.setUint32(12, padded.length, true);
globalThis.fetch = async () => new Response(taggedGlb);
const { createStarterScene } = await import('../dist/StarterScene.js');
const imported = await createStarterScene();
const importedCube = imported.getEntityByName('NameDoesNotControlPickup');
assert.equal(importedCube.getComponent(Carryable).collider,
    imported.getEntityByName(`${proxyName} physics`).getComponent(Transform));
// Use the original map so spawn points and beam dimensions come from the game.
globalThis.fetch = async () => new Response(bytes);
const power = await createStarterScene();
const view = new Transform(TransformType.LookAt);
view.location = [-11.45, 0.75, -19.3];
view.target = [-11.45, 0.75, -18.48];
const away = { min: [-11.75, 0, -19.6], max: [-11.15, 1.8, -19] };
const powerCube = power.getEntityByName('R04_Cube_01');
const meshTransform = powerCube.getComponent(Transform);
assert.deepEqual(power.entities.filter(e => e.name?.endsWith('_LaserBeam')).map(e => e.name).sort(),
    ['R03_LaserBeam', 'R04_LaserBeam', 'R07_LaserBeam', 'R08_LaserBeam']);
const { getLaserBeams } = await import('../dist/systems/LaserSystem.js');
const contact = name => getLaserBeams(power).find(laser => laser.signal.id === name);
const beam = power.getEntityByName('R04_LaserBeam');
const full = getMeshBounds(beam);
const carried = powerCube.getComponent(Carryable);
meshTransform.location = [-11.45, 0.5, -18.48];
computeTransforms(power);
syncBoxColliders(power);
assert.equal(updateCubeCarry(power, view, away, true, .016), 'drop');
assert.equal(getHeldCubeCollider(power), carried.collider);
updatePressurePlates(power, away, .016);
assert(beam.getComponent(SignalState).active);
assert.equal(getCubeImpacts(power).size, 0);
const blocked = getMeshBounds(beam);
assert.equal(contact(beam.name).hitTime, 0);
assert(Math.abs(contact(beam.name).contact[0] - blocked.max[0]) < .001);
assert(Math.abs(blocked.min[0] - full.min[0]) < .001, 'Emitter stays fixed');
assert(Math.abs(blocked.max[0] - (carried.collider.location[0] - .5)) < .001, 'Beam ends at cube');
updateCubeCarry(power, view, away, true, .6);
updatePressurePlates(power, away, .6);
assert.equal(contact(beam.name).hitTime, .6);
assert(beam.getComponent(SignalState).active, 'Dropped cube keeps the beam blocked');

const falling = power.getEntityByName('R03_Cube_01');
const fallingMesh = falling.getComponent(Transform);
const rotated = power.getEntityByName('R03_LaserBeam');
const before = getMeshBounds(rotated);
fallingMesh.location = [-2.6, 1.6, -12.27];
computeTransforms(power);
syncBoxColliders(power);
updateCubeCarry(power, view, away, false, .016);
assert(fallingMesh.location[1] > 1.5, 'Cube clears the rotated beam');
updateCubeCarry(power, view, away, false, .6);
updatePressurePlates(power, away, .6);
assert(rotated.getComponent(SignalState).active);
assert(Math.abs(contact(rotated.name).contact[2] + 11.77) < .001);
assert(Math.abs(getMeshBounds(rotated).min[2] + 11.77) < .001, 'Rotated beam stops on the emitter side');
fallingMesh.location = [-2.6, .5, -11.35];
updatePressurePlates(power, away, .016);
assert(rotated.getComponent(SignalState).active, 'Cube touching the emitter still blocks the beam');
fallingMesh.location = [-1, .5, -12.27];
updatePressurePlates(power, away, .016);
assert(!rotated.getComponent(SignalState).active);
assert.equal(contact(rotated.name).hitTime, 0);
assert.deepEqual(getMeshBounds(rotated), before);

const plain = new GLTFParser();
await plain.setJson(JSON.stringify({ asset: { version: '2.0' }, scenes: [{ nodes: [0] }], nodes: [{ name: 'CUBE' }] }), './');
assert.equal((await plain.parseScene(0)).getEntitiesByComponent(Carryable).length, 0);

function box(scene, name, position, scale = [.5, .5, .5]) {
    const entity = new Entity(); entity.name = name;
    const transform = new Transform(TransformType.Free);
    transform.location = [...position]; transform.scale = [...scale];
    entity.addComponent(transform); entity.addComponent(new BoxCollider()); scene.addEntity(entity);
    return transform;
}
function cube(scene, name, position) {
    const entity = new Entity(); entity.name = name;
    const transform = new Transform(TransformType.Free); transform.location = [...position];
    const carryable = new Carryable(); carryable.collider = box(scene, `${name} physics`, position);
    entity.addComponent(transform); entity.addComponent(carryable); scene.addEntity(entity);
    return { entity, transform, carryable };
}
const camera = new Transform(TransformType.LookAt);
camera.location = [0, 1.7, 0]; camera.target = [0, 1.7, -1];
const player = { min: [-.3, 0, -.3], max: [.3, 1.8, .3] };
scene = new Scene();
const near = cube(scene, 'Any name', [0, 1.7, -2]);
const far = cube(scene, 'Another name', [0, 1.7, -3]);
assert.equal(updateCubeCarry(scene, camera, player, false, 0), 'pickup');
assert.equal(getCubeInteractionTarget(scene), near.carryable.collider);
assert.equal(updateCubeCarry(scene, camera, player, true, .016), 'drop');
assert.equal(getCubeInteractionTarget(scene), near.carryable.collider);
assert.equal(getHeldCubeCollider(scene), near.carryable.collider);
assert.equal(far.transform.location[2], -3, 'Only the held cube should follow the camera');
const [cubeX, cubeY, cubeZ] = near.carryable.collider.location;
const aboveHeld = [cubeX, cubeY + 0.5 + 1.7, cubeZ];
const boxes = getPlayerBoxContacts(scene, aboveHeld, 1.7, .3, .1, getHeldCubeCollider(scene));
assert.equal(resolvePlayerBoxMovement(boxes, aboveHeld, [...aboveHeld]).groundEyeY, -Infinity,
    'The held cube must not support the player');
updateCubeCarry(scene, camera, player, true, 0);
assert.equal(getHeldCubeCollider(scene), undefined);
const blocker = box(scene, 'Wall', [0, 1.7, -1], [.5, 1, .1]);
assert.equal(updateCubeCarry(scene, camera, player, false, 0), undefined, 'Cannot pick through a wall');
blocker.location = [10, 1.7, -1];
camera.location = [2, 1.7, 0]; camera.target = [2, 1.7, -1];
const other = cube(scene, 'Third cube', [2, 1.7, -2]);
assert.equal(updateCubeCarry(scene, camera, player, false, 0), 'pickup');
assert.equal(getCubeInteractionTarget(scene), other.carryable.collider, 'Prompt follows the targeted cube');

scene = new Scene();
const a = cube(scene, 'Falling A', [5, 4, 0]);
const b = cube(scene, 'Falling B', [8, 6, 0]);
box(scene, 'Floor', [0, -.1, 0], [20, .1, 20]);
updateCubeCarry(scene, camera, player, false, .1);
assert(Math.abs(a.transform.location[1] - 3.95095) < 1e-5);
assert(Math.abs(b.transform.location[1] - 5.95095) < 1e-5);

scene = new Scene();
const parent = new Entity(); const parentTransform = new Transform(TransformType.Free);
parentTransform.location = [5, 0, 0]; parentTransform.rotation = quat.setAxisAngle(quat.create(), [0, 1, 0], Math.PI / 2);
parent.addComponent(parentTransform); scene.addEntity(parent);
const nested = cube(scene, 'Nested cube', [5, 4, 0]); nested.entity.parent = parent; nested.transform.location = [0, 4, 0];
computeTransforms(scene);
camera.location = [5, 4, 2]; camera.target = [5, 4, 0];
updateCubeCarry(scene, camera, { min: [4.7, 2.3, 1.7], max: [5.3, 4.1, 2.3] }, true, .016);
computeTransforms(scene);
const world = vec3.transformMat4(vec3.create(), [0, 0, 0], nested.transform.worldMatrix);
assert(vec3.distance(world, nested.carryable.collider.location) < 1e-5, 'Parented cube remains aligned with its collider');
console.log('Passed: laser switches, property import, name independence, nearest selection, occlusion, pickup/drop, per-cube prompt, independent gravity, parented transforms.');
