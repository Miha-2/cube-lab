import assert from 'node:assert/strict';
import { mat4 } from 'gl-matrix';
import { getMeshBounds, ViewFrustum } from '../dist/renderers/ViewFrustum.js';

const frustum = new ViewFrustum();
frustum.update(mat4.perspectiveZO(mat4.create(), Math.PI / 2, 1, 0.1, 10), mat4.create());
const bounds = getMeshBounds([{ vertices: new Float32Array([
    -1, -0.5, -0.25, 0, 0, 0, 0, 0, 0, 0, 0,
     1,  0.5,  0.25, 0, 0, 0, 0, 0, 0, 0, 0
]) }]);
assert.deepEqual(bounds, { center: [0, 0, 0], halfSize: [1, 0.5, 0.25] });
const at = (x, y, z) => mat4.fromTranslation(mat4.create(), [x, y, z]);
assert(frustum.intersectsMesh(bounds, at(0, 0, -2)));
assert(frustum.intersectsMesh(bounds, at(3, 0, -2)), 'Keep a mesh crossing a side plane');
assert(frustum.intersectsMesh(bounds, at(0, 0, 0)), 'Keep a mesh crossing the near plane');
assert(!frustum.intersectsMesh(bounds, at(4, 0, -2)));
assert(!frustum.intersectsMesh(bounds, at(0, 0, 1)));
assert(!frustum.intersectsMesh(bounds, at(0, 0, -11)));
const scaled = mat4.scale(mat4.create(), at(4, 0, -2), [-3, 1, 1]);
assert(frustum.intersectsMesh(bounds, scaled), 'Use the full extent of a scaled mesh');
