/*
	AECS - Azurite's ECS architecture
	Made by FowlestOTA
*/

export const Types = Object.freeze({
	f32: Float32Array,
	f64: Float64Array,
	i32: Int32Array,
	u32: Uint32Array,
	u16: Uint16Array,
	u8: Uint8Array,
	ref: Array,
});

export class Scene {
	constructor(id, name, hooks = {}) {
		this.id = id;
		this.name = name;
		this.hooks = hooks;
		this.entitiesByName = new Map();
	}
}

export class World {
	constructor(maxEntities = 32768, maxComponents = 512, maxTags = 256) {
		this.maxEntities = maxEntities;
		this.wordsPerEntity = Math.ceil(maxComponents / 32);
		this.masks = new Uint32Array(maxEntities * this.wordsPerEntity);
		this.tagWordsPerEntity = Math.ceil(maxTags / 32);
		this.tagMasks = new Uint32Array(maxEntities * this.tagWordsPerEntity);
		this.nextTagId = 0;

		this.names = new Array(maxEntities).fill(null);
		this.entityScenes = new Int32Array(maxEntities).fill(-1);
		this.scenes = new Map();
		this.nextSceneId = 0;
		this.scene = this.createScene("default");

		this.parents = new Int32Array(maxEntities).fill(-1);
		this.firstChildren = new Int32Array(maxEntities).fill(-1);
		this.nextSiblings = new Int32Array(maxEntities).fill(-1);
		this.prevSiblings = new Int32Array(maxEntities).fill(-1);

		this.nextId = 0;
		this.nextEntity = 0;
		this.recycledEntities = [];
		this.components = [];
	}

	createScene(name, hooks = {}) {
		if (this.scenes.has(name)) {
			throw new Error(`Scene "${name}" already exists`);
		}
		const scene = new Scene(this.nextSceneId++, name, hooks);
		this.scenes.set(name, scene);
		return scene;
	}

	renameScene(scene, name) {
		if (typeof scene === "string") {
			const found = this.scenes.get(scene);
			if (found === undefined) throw new Error(`Unknown scene "${scene}"`);
			scene = found;
		}
		if (typeof name !== "string") {
			throw new Error("Scene name must be a string");
		}
		if (name === scene.name) return scene;
		if (this.scenes.has(name)) {
			throw new Error(`Scene "${name}" already exists`);
		}
		this.scenes.delete(scene.name);
		scene.name = name;
		this.scenes.set(name, scene);
		return scene;
	}

	getScene(name) {
		return this.scenes.get(name) ?? null;
	}

	switchScene(name) {
		const next = this.scenes.get(name);
		if (next === undefined) throw new Error(`Unknown scene "${name}"`);
		const prev = this.scene;
		if (next === prev) return next;
		if (prev.hooks.exit) prev.hooks.exit(prev, next);
		this.scene = next;
		if (next.hooks.enter) next.hooks.enter(next, prev);
		return next;
	}

	removeScene(name) {
		const scene = this.scenes.get(name);
		if (scene === undefined) return false;
		if (scene === this.scene) {
			throw new Error("Cannot remove the current scene");
		}
		for (let e = 0; e < this.nextEntity; e++) {
			if (this.entityScenes[e] === scene.id) this.destroyEntity(e);
		}
		return this.scenes.delete(name);
	}

	getEntityScene(entity) {
		for (const scene of this.scenes.values()) {
			if (scene.id === this.entityScenes[entity]) return scene;
		}
		return null;
	}

	createEntity(scene = this.scene) {
		let entity;
		if (this.recycledEntities.length > 0) {
			entity = this.recycledEntities.pop();
		} else if (this.nextEntity >= this.maxEntities) {
			throw new Error("Max entities reached");
		} else {
			entity = this.nextEntity++;
		}
		this.entityScenes[entity] = scene.id;
		return entity;
	}

	destroyEntity(entity) {
		this.setParent(entity, -1);

		const stack = [entity];
		while (stack.length > 0) {
			const e = stack.pop();
			for (
				let c = this.firstChildren[e];
				c !== -1;
				c = this.nextSiblings[c]
			) {
				stack.push(c);
			}
			this.firstChildren[e] = -1;
			this.parents[e] = -1;
			this.nextSiblings[e] = -1;
			this.prevSiblings[e] = -1;
			this._destroyOne(e);
		}
	}

	_destroyOne(entity) {
		this.setName(entity, null);
		const base = entity * this.wordsPerEntity;
		for (let w = 0; w < this.wordsPerEntity; w++) {
			this.masks[base + w] = 0;
		}

		const tagBase = entity * this.tagWordsPerEntity;
		for (let w = 0; w < this.tagWordsPerEntity; w++) {
			this.tagMasks[tagBase + w] = 0;
		}

		for (const component of this.components) {
			for (const fieldArray of Object.values(component.fields)) {
				if (Array.isArray(fieldArray)) {
					fieldArray[entity] = undefined;
				}
			}
		}

		this.entityScenes[entity] = -1;
		this.recycledEntities.push(entity);
	}

	registerComponent(schema) {
		const id = this.nextId++;
		const wordOffset = id >> 5;
		const bitMask = 1 << (id & 31);

		if (wordOffset >= this.wordsPerEntity) {
			throw new Error("Max components reached");
		}

		const fields = {};
		for (const [fieldName, ArrayConstructor] of Object.entries(schema)) {
			if (typeof ArrayConstructor !== "function") {
				throw new Error(`Invalid field constructor for "${fieldName}"`);
			}
			fields[fieldName] = new ArrayConstructor(this.maxEntities);
		}

		const component = {
			kind: "component",
			id,
			wordOffset,
			bitMask,
			fields,
		};
		this.components[id] = component;
		return component;
	}

	setParent(entity, parent) {
		if (parent !== -1) {
			if (entity === parent || this.isDescendant(parent, entity)) {
				throw new Error(
					"Cannot parent an entity to itself or a descendant",
				);
			}
		}
		if (
			parent !== -1 &&
			this.entityScenes[entity] !== this.entityScenes[parent]
		) {
			throw new Error("Cannot parent entities across scenes");
		}
		const old = this.parents[entity];
		if (old === parent) return;

		if (old !== -1) {
			const prev = this.prevSiblings[entity];
			const next = this.nextSiblings[entity];
			if (prev !== -1) this.nextSiblings[prev] = next;
			else this.firstChildren[old] = next;
			if (next !== -1) this.prevSiblings[next] = prev;
		}

		this.parents[entity] = parent;
		this.nextSiblings[entity] = -1;
		this.prevSiblings[entity] = -1;

		if (parent !== -1) {
			let last = this.firstChildren[parent];
			if (last === -1) {
				this.firstChildren[parent] = entity;
			} else {
				while (this.nextSiblings[last] !== -1)
					last = this.nextSiblings[last];
				this.nextSiblings[last] = entity;
				this.prevSiblings[entity] = last;
			}
		}
	}

	setName(entity, name) {
		if (name === undefined) name = null;
		if (name !== null && typeof name !== "string") {
			throw new Error("Entity name must be a string or null");
		}
		const scene = this.getEntityScene(entity);
		const byName = scene.entitiesByName;
		const owner = name === null ? undefined : byName.get(name);
		if (owner !== undefined && owner !== entity) {
			throw new Error(`Entity name "${name}" is already in use`);
		}
		const old = this.names[entity];
		if (old !== null) byName.delete(old);
		this.names[entity] = name;
		if (name !== null) byName.set(name, entity);
	}

	getName(entity) {
		return this.names[entity];
	}

	findEntity(name, scene = this.scene) {
		const entity = scene.entitiesByName.get(name);
		return entity === undefined ? -1 : entity;
	}

	getParent(entity) {
		return this.parents[entity];
	}

	getChildren(entity) {
		const children = [];
		for (
			let c = this.firstChildren[entity];
			c !== -1;
			c = this.nextSiblings[c]
		) {
			children.push(c);
		}
		return children;
	}

	isDescendant(entity, ancestor) {
		for (let p = this.parents[entity]; p !== -1; p = this.parents[p]) {
			if (p === ancestor) return true;
		}
		return false;
	}

	registerTag() {
		const id = this.nextTagId++;
		const wordOffset = id >> 5;
		if (wordOffset >= this.tagWordsPerEntity) {
			throw new Error("Max tags reached");
		}
		return { kind: "tag", id, wordOffset, bitMask: 1 << (id & 31) };
	}

	addTag(entity, tag) {
		this.tagMasks[entity * this.tagWordsPerEntity + tag.wordOffset] |=
			tag.bitMask;
	}

	removeTag(entity, tag) {
		this.tagMasks[entity * this.tagWordsPerEntity + tag.wordOffset] &=
			~tag.bitMask;
	}

	hasTag(entity, tag) {
		return (
			(this.tagMasks[entity * this.tagWordsPerEntity + tag.wordOffset] &
				tag.bitMask) !==
			0
		);
	}

	addComponent(entity, component) {
		const index = entity * this.wordsPerEntity + component.wordOffset;
		this.masks[index] |= component.bitMask;
	}

	removeComponent(entity, component) {
		const index = entity * this.wordsPerEntity + component.wordOffset;
		this.masks[index] &= ~component.bitMask;

		for (const fieldArray of Object.values(component.fields)) {
			if (Array.isArray(fieldArray)) {
				fieldArray[entity] = undefined;
			}
		}
	}

	hasComponent(entity, component) {
		const index = entity * this.wordsPerEntity + component.wordOffset;
		return (this.masks[index] & component.bitMask) !== 0;
	}

	query(...items) {
		const build = (list) => {
			const wordMap = new Map();
			for (const item of list) {
				wordMap.set(
					item.wordOffset,
					(wordMap.get(item.wordOffset) || 0) | item.bitMask,
				);
			}
			return [
				new Uint32Array(wordMap.keys()),
				new Uint32Array(wordMap.values()),
			];
		};
		const [offsets, requiredMasks] = build(
			items.filter((i) => i.kind !== "tag"),
		);
		const [tagOffsets, requiredTagMasks] = build(
			items.filter((i) => i.kind === "tag"),
		);
		const count = offsets.length;
		const tagCount = tagOffsets.length;

		return () => {
			const results = [];
			const {
				masks,
				wordsPerEntity,
				tagMasks,
				tagWordsPerEntity,
				nextEntity,
				entityScenes,
			} = this;
			const sceneId = this.scene.id;

			for (let entity = 0; entity < nextEntity; entity++) {
				if (entityScenes[entity] !== sceneId) continue;
				const base = entity * wordsPerEntity;
				let match = true;

				for (let i = 0; i < count; i++) {
					if (
						(masks[base + offsets[i]] & requiredMasks[i]) !==
						requiredMasks[i]
					) {
						match = false;
						break;
					}
				}

				if (match && tagCount > 0) {
					const tagBase = entity * tagWordsPerEntity;
					for (let i = 0; i < tagCount; i++) {
						if (
							(tagMasks[tagBase + tagOffsets[i]] &
								requiredTagMasks[i]) !==
							requiredTagMasks[i]
						) {
							match = false;
							break;
						}
					}
				}

				if (match) results.push(entity);
			}
			return results;
		};
	}
}
