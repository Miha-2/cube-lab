import type { Component } from "../Component.ts";
import type { Transform } from "./Transform.ts";

export class PressurePlate implements Component {
    collider?: Transform;
}
