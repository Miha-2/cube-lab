import { vec4 } from "gl-matrix";
import type { BasicMaterial } from "./data/Material.ts";
import { floatsPerVertex, type Primitive } from "./data/Primitive.ts";

// A monochrome mask keeps the original blue or orange light of each cube.
function panel(x: number, y: number) {
    const u = Math.abs(x), v = Math.abs(y);
    const edge = Math.max(u, v, (u + v + 0.24) / 2);
    if (edge > 0.94) return 30;
    if (edge > 0.85) return 255;
    if (edge > 0.78) return 66;
    return 40 + 25 * (1 - y);
}

export async function createCubePanel() {
    const size = 256;
    const data = new Uint8ClampedArray(size * size * 4);
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
        const value = panel((2 * i + 1) / size - 1, (2 * j + 1) / size - 1);
        const k = 4 * (j * size + i);
        data[k] = data[k + 1] = data[k + 2] = value;
        data[k + 3] = 255;
    }
    const background = new ImageData(data, size, size);
    // Headless scene tests have no SVG decoder.
    if (typeof Image === "undefined") return createImageBitmap(background);

    const logo = new Image();
    logo.src = new URL("../cube.svg", import.meta.url).href;
    await logo.decode();
    const canvas = new OffscreenCanvas(size, size);
    const ctx = canvas.getContext("2d")!;
    // Use the menu SVG as a stencil. The material supplies the light colour.
    ctx.drawImage(logo, 40, 40, 176, 176);
    ctx.globalCompositeOperation = "source-in";
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, size, size);
    ctx.globalCompositeOperation = "destination-over";
    const base = await createImageBitmap(background);
    ctx.drawImage(base, 0, 0);
    base.close();
    return canvas.transferToImageBitmap();
}

export function finishCube(part: Primitive, satin: ImageBitmap, panelTexture: ImageBitmap) {
    const material = part.material as BasicMaterial;
    const lit = vec4.squaredLength(material.emission) > 0;
    const corners = material.name?.startsWith("PuzzleCube_Corners");
    material.baseTexture = lit ? panelTexture : satin;
    if (lit) {
        material.texturedEmission = true;
        vec4.scale(material.emission, material.emission, 1.65);
    } else if (corners) {
        material.baseColor = vec4.fromValues(0.024, 0.038, 0.059, 1);
        material.environmentStrength = 0.11;
    } else if (material.name?.startsWith("PuzzleCube_Frames")) {
        material.baseColor = vec4.fromValues(0.035, 0.06, 0.09, 1);
        material.environmentStrength = 0.22;
    } else if (material.name?.startsWith("PuzzleCube_EdgeArmor")) {
        material.baseColor = vec4.fromValues(0.22, 0.35, 0.49, 1);
    }

    // Project in local space so the mark stays upright on every side.
    const vertices = part.vertices;
    const width = lit ? 0.38 : 1;
    for (let i = 0; i < vertices.length; i += floatsPerVertex) {
        const x = vertices[i], y = vertices[i + 1], z = vertices[i + 2];
        const side = Math.abs(x) > Math.max(Math.abs(y), Math.abs(z));
        const cap = Math.abs(y) > Math.max(Math.abs(x), Math.abs(z));
        const u = cap ? x : side ? -Math.sign(x) * z : Math.sign(z) * x;
        const v = cap ? z * Math.sign(y) : -y;
        vertices[i + 6] = 0.5 + u / width;
        vertices[i + 7] = 0.5 + v / width;
    }
}
