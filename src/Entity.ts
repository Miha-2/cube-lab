import type { Component } from "./Component.ts";
import type { ComponentConstructor } from "./Utils.ts";

// Increases whenever a name, parent or component set changes, so queries can be cached.
let structureVersion = 0;
export function getStructureVersion() {
    return structureVersion;
}
export function markStructureChanged() {
    structureVersion++;
}

// The game entity. Entity can be an in-game object,
// camera, specific system, force, collider, etc.
// Entity contains components that define its properties.
export class Entity {
    private _name: string | null = null;
    private _parent: Entity | null = null;
    private _components = new Map<ComponentConstructor<any>, any>();

    get name() {
        return this._name;
    }

    set name(name: string | null) {
        if (name === this._name) return;
        this._name = name;
        structureVersion++;
    }

    // Adds a component. Keep in mind that an entity can have **only one** component of each type!
    // component: A component to add to the entity; should implement interface Component
    addComponent<T extends Component>(component: T) {
        this._components.set(component.constructor as ComponentConstructor<T>, component);
        structureVersion++;
    }

    // Retrieves the component of the provided type
    // from the entity if the component of that type
    // exists on the entity.
    // componentType: The constructor of specific component
    // Returns Component or undefined
    getComponent<T extends Component>(componentType: ComponentConstructor<T>): T | undefined {
        return this._components.get(componentType);
    }

    // Removes the component of provided type from the entity.
    // componentType: The constructor of specific component
    removeComponent<T extends Component>(componentType: ComponentConstructor<T>) {
        if (this._components.delete(componentType)) structureVersion++;
    }

    get parent() {
        return this._parent;
    }

    set parent(parent: Entity | null) {
        if (parent === this._parent) return;
        this._parent = parent;
        structureVersion++;
    }
}
