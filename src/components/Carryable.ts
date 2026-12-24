import type { vec3 } from "gl-matrix";
import type { Component } from "../Component.ts";
import type { Transform } from "./Transform.ts";

export class Carryable implements Component {
    collider: Transform | undefined;
    spawn?: vec3;
    fallSpeed = 0;
}
