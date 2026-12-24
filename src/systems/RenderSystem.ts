import type { RenderState } from "../RenderState.ts";
import type { Scene } from "../Scene.ts";


// A system that renders the given scene.
// state: render state
// scene: the scene
export function render(state: RenderState, scene: Scene) {
    const canvasTexture = state.context.getCurrentTexture();
    const depthView = state.sceneDepthTexture.view;

    const commandEncoder = state.device.createCommandEncoder();

    const renderPass = commandEncoder.beginRenderPass({
        colorAttachments: [{
            view: state.bloom.sceneView,
            loadOp: 'clear',
            storeOp: 'store',
            clearValue: [0.003, 0.005, 0.009, 1.0]
        }, {
            view: state.bloom.emissionView,
            loadOp: 'clear',
            storeOp: 'store',
            clearValue: [0, 0, 0, 0]
        }],
        depthStencilAttachment: {
            view: depthView,
            depthStoreOp: 'discard',
            depthLoadOp: 'clear',
            depthClearValue: 1,
            depthReadOnly: false,
        }
    });

    state.litRenderer?.render(renderPass, scene);

    renderPass.end();
    state.bloom.render(commandEncoder, canvasTexture.createView({ format: state.canvasViewFormat }));
    state.device.queue.submit([commandEncoder.finish()]);
}
