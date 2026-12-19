/*
	AECS - Azurite's ECS architecture
	Made by FowlestOTA
*/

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
		this.scenesById = new Map();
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
		this.classComponents = new Map();
		this.tagsByName = new Map();
	}

	_component(cls) {
		const found = this.classComponents.get(cls);
		return found === undefined ? this.registerComponent(cls) : found;
	}

	_tag(name) {
		let tag = this.tagsByName.get(name);
		if (tag === undefined) {
			tag = this.registerTag();
			this.tagsByName.set(name, tag);
		}
		return tag;
	}

	createScene(name, hooks = {}) {
		if (this.scenes.has(name)) {
			throw new Error(`Scene "${name}" already exists`);
		}
		const scene = new Scene(this.nextSceneId++, name, hooks);
		this.scenes.set(name, scene);
		this.scenesById.set(scene.id, scene);
		return scene;
	}

	renameScene(scene, name) {
		if (typeof scene === "string") {
			const found = this.scenes.get(scene);
			if (found === undefined)
				throw new Error(`Unknown scene "${scene}"`);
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
		this.scenesById.delete(scene.id);
		return this.scenes.delete(name);
	}

	getEntityScene(entity) {
		return this.scenesById.get(this.entityScenes[entity]) ?? null;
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
		this.masks.fill(0, base, base + this.wordsPerEntity);
		const tagBase = entity * this.tagWordsPerEntity;
		this.tagMasks.fill(0, tagBase, tagBase + this.tagWordsPerEntity);

		for (const component of this.components) {
			component.data[entity] = undefined;
		}

		this.entityScenes[entity] = -1;
		this.recycledEntities.push(entity);
	}

	registerComponent(cls) {
		if (typeof cls !== "function") {
			throw new Error("Components must be classes");
		}
		const existing = this.classComponents.get(cls);
		if (existing !== undefined) return existing;

		const id = this.nextId++;
		const wordOffset = id >> 5;
		if (wordOffset >= this.wordsPerEntity) {
			throw new Error("Max components reached");
		}
		const component = {
			kind: "component",
			id,
			wordOffset,
			bitMask: 1 << (id & 31),
			data: new Array(this.maxEntities),
		};
		this.components[id] = component;
		this.classComponents.set(cls, component);
		return component;
	}

	spawn(...parts) {
		const entity = this.createEntity();
		for (const part of parts) {
			if (typeof part === "string") this.addTag(entity, part);
			else this.addComponent(entity, part);
		}
		return entity;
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

	addTag(entity, name) {
		const tag = this._tag(name);
		this.tagMasks[entity * this.tagWordsPerEntity + tag.wordOffset] |=
			tag.bitMask;
	}

	removeTag(entity, name) {
		const tag = this._tag(name);
		this.tagMasks[entity * this.tagWordsPerEntity + tag.wordOffset] &=
			~tag.bitMask;
	}

	hasTag(entity, name) {
		const tag = this._tag(name);
		return (
			(this.tagMasks[entity * this.tagWordsPerEntity + tag.wordOffset] &
				tag.bitMask) !==
			0
		);
	}

	addComponent(entity, instance) {
		const component = this._component(instance.constructor);
		this.masks[entity * this.wordsPerEntity + component.wordOffset] |=
			component.bitMask;
		component.data[entity] = instance;
		return instance;
	}

	getComponent(entity, cls) {
		return this.hasComponent(entity, cls)
			? this._component(cls).data[entity]
			: undefined;
	}

	removeComponent(entity, cls) {
		const component = this._component(cls);
		this.masks[entity * this.wordsPerEntity + component.wordOffset] &=
			~component.bitMask;
		component.data[entity] = undefined;
	}

	hasComponent(entity, cls) {
		const component = this._component(cls);
		return (
			(this.masks[entity * this.wordsPerEntity + component.wordOffset] &
				component.bitMask) !==
			0
		);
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
		const matches = (masks, base, offsets, required) => {
			for (let i = 0; i < offsets.length; i++) {
				if ((masks[base + offsets[i]] & required[i]) !== required[i]) {
					return false;
				}
			}
			return true;
		};
		items = items.map((i) =>
			typeof i === "string" ? this._tag(i) : this._component(i),
		);
		const comps = items.filter((i) => i.kind !== "tag");
		const [offsets, required] = build(comps);
		const [tagOffsets, requiredTags] = build(
			items.filter((i) => i.kind === "tag"),
		);
		const run = () => {
			const results = [];
			for (const [e] of run) results.push(e);
			return results;
		};
		run[Symbol.iterator] = function* () {
			const sceneId = this.scene.id;
			for (let e = 0; e < this.nextEntity; e++) {
				if (
					this.entityScenes[e] === sceneId &&
					matches(this.masks, e * this.wordsPerEntity, offsets, required) &&
					matches(
						this.tagMasks,
						e * this.tagWordsPerEntity,
						tagOffsets,
						requiredTags,
					)
				) {
					yield [e, ...comps.map((c) => c.data[e])];
				}
			}
		}.bind(this);
		return run;
	}
}
