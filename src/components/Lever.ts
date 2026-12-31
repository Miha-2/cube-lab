import type { Component } from "../Component.ts";
import type { quat } from "gl-matrix";

export class Lever implements Component {
    offRotation?: quat;
    // The signal state the handle was last posed for.
    shownActive?: boolean;
}
