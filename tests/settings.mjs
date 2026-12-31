import assert from "node:assert/strict";
import { loadSettings, saveSettings, defaultSettings } from "../dist/Settings.js";

const entries = new Map();
globalThis.localStorage = { getItem: key => entries.get(key), setItem: (key, value) => entries.set(key, value) };
const key = "cube-lab:settings";
entries.set(key, JSON.stringify({ fov: 80, sound: false, sensitivity: 1.4 }));
assert.deepEqual(loadSettings(), { ...defaultSettings, fov: 80, sound: false, sensitivity: 1.4 });
const custom = { ...defaultSettings, postProcessing: false, motionBlur: 0, sprintFov: 0,
    antiAliasing: "FXAA", shadows: false, ssao: false, parallax: false };
saveSettings(custom);
assert.deepEqual(loadSettings(), custom);
entries.set(key, JSON.stringify({ motionBlur: 200, sprintFov: -12, shadows: "no", antiAliasing: "bogus" }));
assert.deepEqual(loadSettings(), { ...defaultSettings, sprintFov: 0 });
entries.set(key, "{");
assert.deepEqual(loadSettings(), defaultSettings);
