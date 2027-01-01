import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const events = new Map();
globalThis.window = { addEventListener(type, callback) { events.set(type, callback); } };
globalThis.ImageData = class { constructor(data, width, height) { Object.assign(this, { data, width, height }); } };
globalThis.createImageBitmap = async image => image;
globalThis.fetch = async () => new Response(await readFile(new URL('../data/map/map.glb', import.meta.url)));

const { createStarterScene } = await import('../dist/StarterScene.js');
const { Light, LightType } = await import('../dist/components/Light.js');
const { Mesh } = await import('../dist/components/Mesh.js');
const { BasicMaterial } = await import('../dist/data/Material.js');
const { floatsPerVertex } = await import('../dist/data/Primitive.js');

const scene = await createStarterScene();
const lights = scene.getEntitiesByComponent(Light).map(e => e.getComponent(Light)).filter(l => l.intensity > 0);
assert(lights.filter(l => l.type === LightType.Point).length >= 3);
assert(lights.some(l => l.type === LightType.Directional));

const parts = name => scene.getEntityByName(name).getComponent(Mesh).getPrimitivesByMaterial(BasicMaterial);
const floor = parts('R01_Floor_2_2')[0];
const cube = parts('R01_Cube_01');
const metal = floor.material.baseTexture;
assert(new Set(metal.data).size > 2);
const satin = cube[0].material.baseTexture;
assert.notEqual(satin, metal);
assert(new Set(satin.data).size > 2);
const map = floor.material.normalTexture;
assert(map.width > 1 && map.height > 1);
assert.deepEqual([...floor.vertices.slice(8, 11)], [1, 0, 0]);
const center = 4 * (map.width * (map.height / 2) + map.width / 2);
assert.deepEqual([...map.data.slice(center, center + 3)], [128, 128, 255]);
assert(map.data[2] < map.data[4 * 3 + 2 + 4 * map.width * 3] && map.data[center + 2] === 255,
    'Blue channel stores a recessed edge and a full-height tile centre');
assert(map.data[0] < 128 && map.data[(map.width - 1) * 4] > 128);
assert(map.data[1] < 128 && map.data[(map.height - 1) * map.width * 4 + 1] > 128);
assert.equal(cube[0].material.normalTexture, undefined);
assert.notEqual(cube.find(p => p.material.emission[1] > 0).material.baseTexture, metal);
for (const part of [floor, cube[0]]) {
    for (const component of [6, 7]) {
        const uv = part.vertices.filter((_, i) => i % floatsPerVertex === component);
        assert(Math.max(...uv) > Math.min(...uv));
    }
}

const { SlidingDoor } = await import('../dist/components/SlidingDoor.js');
const { Transform } = await import('../dist/components/Transform.js');
const panels = scene.getEntitiesByComponent(SlidingDoor);
const doors = new Set(panels.map(panel => panel.parent));
assert.equal(doors.size, 13);
function checkBothSides(part, offset, name) {
    const z = Array.from(part.indices, i => part.vertices[i * floatsPerVertex + 2] + offset);
    assert(Math.max(...z) > 0 && Math.min(...z) < 0, name);
    assert(Math.abs(Math.max(...z) + Math.min(...z)) < 0.0001, name);
}
for (const panel of panels) {
    for (const part of parts(panel.name)) checkBothSides(part, 0, panel.name);
}
for (const door of doors) {
    for (const trim of ['Frame', 'Outline', 'Indicator_TopLeft', 'Indicator_TopRight', 'Indicator_SideLeft', 'Indicator_SideRight']) {
        const name = door.name + '__Door_' + trim;
        const offset = scene.getEntityByName(name).getComponent(Transform).location[2];
        for (const part of parts(name)) checkBothSides(part, offset, name);
    }
}

// WebGPU rejects plain arrays even when they satisfy gl-matrix's vec4 type.
for (const entity of scene.getEntitiesByComponent(Mesh)) {
    for (const part of entity.getComponent(Mesh).getPrimitivesByMaterial(BasicMaterial) ?? []) {
        assert(part.material.baseColor instanceof Float32Array, entity.name + ' must upload a typed color');
    }
}

assert(!scene.entities.some(e => e.name?.includes('R04_Detail_BatteryRack')), 'Keep Relay cables and collision clear');
for (const entity of scene.getEntitiesByComponent(Mesh).filter(e => e.name?.includes('Detail_Lockers'))) {
    assert(parts(entity.name).every(p => p.material.emission.every(value => value === 0)));
}

const { labWalls, wallTest } = await import('../dist/renderers/WallOcclusion.js');
const walls = labWalls(scene);
const hidden = wallTest(walls, [10, 1.7, -6]);
assert(hidden(6, 1, -10, .1, .2, .1), 'Cull a box behind the solid section of the north wall');
assert(!hidden(10, 1, -10, .1, .2, .1), 'Keep sight through the doorway');
assert(!hidden(8, 1, -10, .5, .2, .5), 'Keep boxes partially visible through the doorway');
assert(!hidden(6, 1, -10, .1, 4, .1), 'Keep boxes extending above the wall');
assert(!hidden(8.5, 1, -7, .1, .2, .1), 'Keep boxes in front of the wall');
assert.equal(wallTest(walls, [10, -1, -36]), undefined, 'Do not cull against room walls in the pit');
