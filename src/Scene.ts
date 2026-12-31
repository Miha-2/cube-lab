import { getStructureVersion, markStructureChanged, type Entity } from "./Entity.ts";
import type { ComponentConstructor } from "./Utils.ts";

// The scene containing all entities.
// Queries are cached until an entity, component or name changes, because systems
// look up the same components and names many times per frame in a map of thousands of entities.
export class Scene {
    private _entities: Entity[] = [];
    private _cacheVersion = -1;
    private _byComponent = new Map<ComponentConstructor, readonly Entity[]>();
    private _byName = new Map<string, Entity>();

    get entities(): readonly Entity[] {
        return this._entities;
    }

    // Adds entity to the scene.
    // entity: Entity object to add to the scene
    addEntity(entity: Entity) {
        this._entities.push(entity);
        markStructureChanged();
    }

    // Removes the entity from the scene.
    // entity: Entity object to remove from the scene
    removeEntity(entity: Entity) {
        const i = this._entities.indexOf(entity);
        if (i !== -1) {
            this._entities.splice(i, 1);
            markStructureChanged();
        }
    }

    private validateCache() {
        const version = getStructureVersion();
        if (version === this._cacheVersion) return;
        this._cacheVersion = version;
        this._byComponent.clear();
        this._byName.clear();
        for (const entity of this._entities) {
            // Keep the first match, like a linear search would.
            if (entity.name !== null && !this._byName.has(entity.name)) this._byName.set(entity.name, entity);
        }
    }

    // Retrieves all entities containing the specific component. Usage: getEntitiesByComponent(Camera).
    // The returned list is shared between callers and must not be modified.
    // componentType: The constructor of a specific component, e.g., Camera, Mesh, ...
    // Returns List of entities
    getEntitiesByComponent(componentType: ComponentConstructor): readonly Entity[] {
        this.validateCache();
        let entities = this._byComponent.get(componentType);
        if (!entities) {
            entities = this._entities.filter(entity => entity.getComponent(componentType));
            this._byComponent.set(componentType, entities);
        }
        return entities;
    }

    // Retrieves the entity with the given name if it exists. May return null otherwise.
    // name: name of the entity
    // Returns the entity or null
    getEntityByName(name: string) {
        this.validateCache();
        return this._byName.get(name) ?? null;
    }
}
