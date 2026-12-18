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

export class World {
	constructor(maxEntities = 32768, maxComponents = 512, maxTags = 256) {
		this.maxEntities = maxEntities;
		this.wordsPerEntity = Math.ceil(maxComponents / 32);
		this.masks = new Uint32Array(maxEntities * this.wordsPerEntity);
		this.tagWordsPerEntity = Math.ceil(maxTags / 32);
		this.tagMasks = new Uint32Array(maxEntities * this.tagWordsPerEntity);
		this.nextTagId = 0;

		this.names = new Array(maxEntities).fill(null);
		this.entitiesByName = new Map();

		this.parents = new Int32Array(maxEntities).fill(-1);
		this.firstChildren = new Int32Array(maxEntities).fill(-1);
		this.nextSiblings = new Int32Array(maxEntities).fill(-1);
		this.prevSiblings = new Int32Array(maxEntities).fill(-1);

		this.nextId = 0;
		this.nextEntity = 0;
		this.recycledEntities = [];
		this.components = [];
	}

	createEntity() {
		if (this.recycledEntities.length > 0) {
			return this.recycledEntities.pop();
		}
		if (this.nextEntity >= this.maxEntities) {
			throw new Error("Max entities reached");
		}
		return this.nextEntity++;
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
		const owner = name === null ? undefined : this.entitiesByName.get(name);
		if (owner !== undefined && owner !== entity) {
			throw new Error(`Entity name "${name}" is already in use`);
		}
		const old = this.names[entity];
		if (old !== null) this.entitiesByName.delete(old);
		this.names[entity] = name;
		if (name !== null) this.entitiesByName.set(name, entity);
	}

	getName(entity) {
		return this.names[entity];
	}

	findEntity(name) {
		const entity = this.entitiesByName.get(name);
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
			} = this;

			for (let entity = 0; entity < nextEntity; entity++) {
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
