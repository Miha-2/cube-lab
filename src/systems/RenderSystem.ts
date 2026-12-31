import type { Camera } from "../components/Camera.ts";
import type { RenderState } from "../RenderState.ts";
import type { Scene } from "../Scene.ts";


// A system that renders the given scene.
// state: render state
// scene: the scene
export function render(state: RenderState, scene: Scene, camera: Camera) {
    const canvas = state.context.getCurrentTexture().createView({ format: state.canvasViewFormat });
    const { postProcessing, shadows, laserEffects } = state.settings;
    const msaa = state.getMultisampleTargets();
    const depthView = msaa?.depth.view ?? state.sceneDepthTexture.view;

    const commandEncoder = state.device.createCommandEncoder();

    if (shadows) state.litRenderer?.shadows.render(commandEncoder);
    if (state.litRenderer) {
        if (laserEffects) state.litRenderer.sparks.update(commandEncoder, scene);
        else state.litRenderer.sparks.count = 0;
    }
    const colors: GPURenderPassColorAttachment[] = [{
        view: msaa?.scene.view ?? (postProcessing ? state.bloom.sceneView : canvas),
        resolveTarget: msaa && state.bloom.sceneView,
        loadOp: 'clear',
        storeOp: msaa ? 'discard' : 'store',
        clearValue: [0.003, 0.005, 0.009, 1.0]
    }];
    if (postProcessing) {
        colors.push({
            view: msaa?.emission.view ?? state.bloom.emissionView,
            resolveTarget: msaa && state.bloom.emissionView,
            loadOp: 'clear',
            storeOp: msaa ? 'discard' : 'store',
            clearValue: [0, 0, 0, 0]
        });
    }
    const renderPass = commandEncoder.beginRenderPass({
        colorAttachments: colors,
        depthStencilAttachment: {
            view: depthView,
            depthStoreOp: 'discard',
            depthLoadOp: 'clear',
            depthClearValue: 1,
            depthReadOnly: false,
        }
    });

    state.litRenderer?.render(renderPass, scene, msaa ? "msaa" : postProcessing ? "hdr" : "direct");

    renderPass.end();
    if (postProcessing) state.bloom.render(commandEncoder, canvas, state.settings, camera);
    state.device.queue.submit([commandEncoder.finish()]);
}
