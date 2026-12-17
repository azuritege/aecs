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
	constructor(maxEntities = 32768, maxComponents = 512) {
		this.maxEntities = maxEntities;
		this.wordsPerEntity = Math.ceil(maxComponents / 32);
		this.masks = new Uint32Array(maxEntities * this.wordsPerEntity);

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
		const base = entity * this.wordsPerEntity;
		for (let w = 0; w < this.wordsPerEntity; w++) {
			this.masks[base + w] = 0;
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

		const component = { id, wordOffset, bitMask, fields };
		this.components[id] = component;
		return component;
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

	query(...components) {
		const wordMap = new Map();
		for (const comp of components) {
			const current = wordMap.get(comp.wordOffset) || 0;
			wordMap.set(comp.wordOffset, current | comp.bitMask);
		}

		const offsets = new Uint32Array(wordMap.keys());
		const requiredMasks = new Uint32Array(wordMap.values());
		const count = offsets.length;

		return () => {
			const results = [];
			const { masks, wordsPerEntity, nextEntity } = this;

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

				if (match) results.push(entity);
			}
			return results;
		};
	}
}
