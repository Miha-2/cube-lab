import type { Component } from "../Component.ts";

/** Local X coordinates exported on each moving door panel. */
export class SlidingDoor implements Component {
    constructor(public closedX: number, public openX: number) {}
}
