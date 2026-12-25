import type { Component } from "../Component.ts";

// Local X coordinates exported on each moving door panel.
export class SlidingDoor implements Component {
    constructor(public closedX: number, public openX: number) {}

    // Keep the clipping plane at the jamb as the panel slides along its local X axis.
    clipPlane(x: number) {
        const travel = this.openX - this.closedX;
        const side = Math.sign(travel);
        return new Float32Array([-side, 0, 0, Math.abs(travel) - side * x]);
    }
}
