import test from "node:test";
import assert from "node:assert/strict";

import { World, Types } from "../src/aecs.js";

test("createEntity returns sequential ids", () => {
	const world = new World(10);
	assert.deepEqual(
		[world.createEntity(), world.createEntity(), world.createEntity()],
		[0, 1, 2],
	);
});

test("createEntity throws when maxEntities is reached", () => {
	const world = new World(2);
	world.createEntity();
	world.createEntity();
	assert.throws(() => world.createEntity(), /Max entities reached/);
});

test("destroyed entity ids are recycled", () => {
	const world = new World(10);
	const a = world.createEntity();
	world.createEntity();
	world.destroyEntity(a);
	assert.equal(world.createEntity(), a);
});

test("recycling frees capacity at the entity limit", () => {
	const world = new World(1);
	const e = world.createEntity();
	world.destroyEntity(e);
	assert.equal(world.createEntity(), e);
});

test("destroyEntity clears all component bits", () => {
	const world = new World(10);
	const A = world.registerComponent({ x: Types.f32 });
	const B = world.registerComponent({ y: Types.f32 });
	const e = world.createEntity();
	world.addComponent(e, A);
	world.addComponent(e, B);
	world.destroyEntity(e);
	assert.equal(world.hasComponent(e, A), false);
	assert.equal(world.hasComponent(e, B), false);
});

test("destroyEntity clears ref fields", () => {
	const world = new World(10);
	const C = world.registerComponent({ data: Types.ref });
	const e = world.createEntity();
	world.addComponent(e, C);
	C.fields.data[e] = { big: true };
	world.destroyEntity(e);
	assert.equal(C.fields.data[e], undefined);
});

test("registerComponent assigns incrementing ids", () => {
	const world = new World(10);
	const A = world.registerComponent({ x: Types.f32 });
	const B = world.registerComponent({ x: Types.f32 });
	assert.equal(A.id, 0);
	assert.equal(B.id, 1);
	assert.equal(world.components[1], B);
});

test("registerComponent allocates typed arrays sized to maxEntities", () => {
	const world = new World(10);
	const C = world.registerComponent({
		a: Types.f32,
		b: Types.f64,
		c: Types.i32,
		d: Types.u32,
		e: Types.u16,
		f: Types.u8,
		g: Types.ref,
	});
	assert.ok(C.fields.a instanceof Float32Array);
	assert.ok(C.fields.b instanceof Float64Array);
	assert.ok(C.fields.c instanceof Int32Array);
	assert.ok(C.fields.d instanceof Uint32Array);
	assert.ok(C.fields.e instanceof Uint16Array);
	assert.ok(C.fields.f instanceof Uint8Array);
	assert.ok(Array.isArray(C.fields.g));
	assert.equal(C.fields.a.length, 10);
});

test("registerComponent rejects invalid field types", () => {
	const world = new World(10);
	assert.throws(
		() => world.registerComponent({ x: "f32" }),
		/Invalid field constructor/,
	);
});

test("registerComponent throws past the component limit", () => {
	const world = new World(10, 32);
	for (let i = 0; i < 32; i++) world.registerComponent({ x: Types.u8 });
	assert.throws(
		() => world.registerComponent({ x: Types.u8 }),
		/Max components reached/,
	);
});

test("components beyond the first mask word work", () => {
	const world = new World(10, 64);
	let last;
	for (let i = 0; i < 40; i++)
		last = world.registerComponent({ x: Types.u8 });
	assert.equal(last.wordOffset, 1);
	const e = world.createEntity();
	world.addComponent(e, last);
	assert.equal(world.hasComponent(e, last), true);
});

test("component bit 31 (sign bit) is handled correctly", () => {
	const world = new World(10, 64);
	let c;
	for (let i = 0; i < 32; i++) c = world.registerComponent({ x: Types.u8 });
	const e = world.createEntity();
	world.addComponent(e, c);
	assert.equal(world.hasComponent(e, c), true);
	world.removeComponent(e, c);
	assert.equal(world.hasComponent(e, c), false);
});

test("add/has/remove component", () => {
	const world = new World(10);
	const A = world.registerComponent({ x: Types.f32 });
	const B = world.registerComponent({ x: Types.f32 });
	const e = world.createEntity();
	assert.equal(world.hasComponent(e, A), false);
	world.addComponent(e, A);
	assert.equal(world.hasComponent(e, A), true);
	assert.equal(world.hasComponent(e, B), false);
	world.removeComponent(e, A);
	assert.equal(world.hasComponent(e, A), false);
});

test("components on one entity do not affect another", () => {
	const world = new World(10);
	const A = world.registerComponent({ x: Types.f32 });
	const e1 = world.createEntity();
	const e2 = world.createEntity();
	world.addComponent(e1, A);
	assert.equal(world.hasComponent(e2, A), false);
});

test("removeComponent clears ref fields but keeps numeric data", () => {
	const world = new World(10);
	const C = world.registerComponent({ n: Types.f32, r: Types.ref });
	const e = world.createEntity();
	world.addComponent(e, C);
	C.fields.n[e] = 5;
	C.fields.r[e] = {};
	world.removeComponent(e, C);
	assert.equal(C.fields.r[e], undefined);
	assert.equal(C.fields.n[e], 5);
});

test("query returns entities that have every listed component", () => {
	const world = new World(10);
	const A = world.registerComponent({ x: Types.f32 });
	const B = world.registerComponent({ x: Types.f32 });
	const both = world.createEntity();
	const onlyA = world.createEntity();
	const onlyB = world.createEntity();
	world.createEntity();
	world.addComponent(both, A);
	world.addComponent(both, B);
	world.addComponent(onlyA, A);
	world.addComponent(onlyB, B);

	assert.deepEqual(world.query(A, B)(), [both]);
	assert.deepEqual(world.query(A)(), [both, onlyA]);
	assert.deepEqual(world.query(B)(), [both, onlyB]);
});

test("query handles components in different mask words", () => {
	const world = new World(10, 64);
	const first = world.registerComponent({ x: Types.u8 });
	for (let i = 0; i < 39; i++) world.registerComponent({ x: Types.u8 });
	const last = world.registerComponent({ x: Types.u8 });
	assert.notEqual(first.wordOffset, last.wordOffset);

	const both = world.createEntity();
	const onlyLast = world.createEntity();
	world.addComponent(both, first);
	world.addComponent(both, last);
	world.addComponent(onlyLast, last);

	assert.deepEqual(world.query(first, last)(), [both]);
	assert.deepEqual(world.query(last)(), [both, onlyLast]);
});

test("query reflects later changes when re-run", () => {
	const world = new World(10);
	const A = world.registerComponent({ x: Types.f32 });
	const run = world.query(A);
	const e = world.createEntity();
	assert.deepEqual(run(), []);
	world.addComponent(e, A);
	assert.deepEqual(run(), [e]);
	world.removeComponent(e, A);
	assert.deepEqual(run(), []);
});

test("query excludes destroyed entities", () => {
	const world = new World(10);
	const A = world.registerComponent({ x: Types.f32 });
	const a = world.createEntity();
	const b = world.createEntity();
	world.addComponent(a, A);
	world.addComponent(b, A);
	world.destroyEntity(a);
	assert.deepEqual(world.query(A)(), [b]);
});

test("movement system updates only entities with Position and Velocity", () => {
	const world = new World(10);
	const Position = world.registerComponent({ x: Types.f32, y: Types.f32 });
	const Velocity = world.registerComponent({ x: Types.f32, y: Types.f32 });
	const moving = world.query(Position, Velocity);

	const movement = (dt) => {
		for (const e of moving()) {
			Position.fields.x[e] += Velocity.fields.x[e] * dt;
			Position.fields.y[e] += Velocity.fields.y[e] * dt;
		}
	};

	const mover = world.createEntity();
	world.addComponent(mover, Position);
	world.addComponent(mover, Velocity);
	Velocity.fields.x[mover] = 2;
	Velocity.fields.y[mover] = -4;

	const still = world.createEntity();
	world.addComponent(still, Position);

	movement(0.5);
	movement(0.5);

	assert.equal(Position.fields.x[mover], 2);
	assert.equal(Position.fields.y[mover], -4);
	assert.equal(Position.fields.x[still], 0);
});

test("system stops affecting an entity after a component is removed", () => {
	const world = new World(10);
	const Counter = world.registerComponent({ n: Types.u32 });
	const counters = world.query(Counter);

	const tick = () => {
		for (const e of counters()) Counter.fields.n[e]++;
	};

	const e = world.createEntity();
	world.addComponent(e, Counter);
	tick();
	world.removeComponent(e, Counter);
	tick();
	assert.equal(Counter.fields.n[e], 1);
});

test("system skips destroyed entities", () => {
	const world = new World(10);
	const Counter = world.registerComponent({ n: Types.u32 });
	const counters = world.query(Counter);

	const tick = () => {
		for (const e of counters()) Counter.fields.n[e]++;
	};

	const a = world.createEntity();
	const b = world.createEntity();
	world.addComponent(a, Counter);
	world.addComponent(b, Counter);
	world.destroyEntity(a);
	tick();
	assert.equal(Counter.fields.n[a], 0);
	assert.equal(Counter.fields.n[b], 1);
});

test("tags can be added, queried with components and removed", () => {
	const world = new World(10);
	const Pos = world.registerComponent({ x: Types.f32 });
	const Player = world.registerTag();
	const a = world.createEntity();
	const b = world.createEntity();
	world.addComponent(a, Pos);
	world.addComponent(b, Pos);
	world.addTag(b, Player);
	assert.ok(world.hasTag(b, Player));
	assert.ok(!world.hasTag(a, Player));
	assert.deepEqual(world.query(Pos, Player)(), [b]);
	assert.deepEqual(world.query(Player)(), [b]);
	world.removeTag(b, Player);
	assert.ok(!world.hasTag(b, Player));
	assert.deepEqual(world.query(Player)(), []);
});

test("tags do not consume component ids", () => {
	const world = new World(10, 32, 64);
	for (let i = 0; i < 64; i++) world.registerTag();
	for (let i = 0; i < 32; i++) world.registerComponent({});
	assert.throws(() => world.registerTag(), /Max tags reached/);
	assert.throws(() => world.registerComponent({}), /Max components reached/);
});

test("destroyEntity clears tags and recycled ids start clean", () => {
	const world = new World(10);
	const T = world.registerTag();
	const e = world.createEntity();
	world.addTag(e, T);
	world.destroyEntity(e);
	const e2 = world.createEntity();
	assert.equal(e2, e);
	assert.ok(!world.hasTag(e2, T));
});

test("setParent links children and getParent/getChildren reflect it", () => {
	const world = new World(10);
	const p = world.createEntity();
	const a = world.createEntity();
	const b = world.createEntity();
	assert.equal(world.getParent(a), -1);
	world.setParent(a, p);
	world.setParent(b, p);
	assert.equal(world.getParent(a), p);
	assert.deepEqual(world.getChildren(p), [a, b]);
});

test("reparenting and detaching update child lists", () => {
	const world = new World(10);
	const p1 = world.createEntity();
	const p2 = world.createEntity();
	const a = world.createEntity();
	const b = world.createEntity();
	const c = world.createEntity();
	[a, b, c].forEach((e) => world.setParent(e, p1));
	world.setParent(b, p2);
	assert.deepEqual(world.getChildren(p1), [a, c]);
	assert.deepEqual(world.getChildren(p2), [b]);
	world.setParent(a, -1);
	assert.deepEqual(world.getChildren(p1), [c]);
	assert.equal(world.getParent(a), -1);
});

test("setParent rejects cycles", () => {
	const world = new World(10);
	const a = world.createEntity();
	const b = world.createEntity();
	const c = world.createEntity();
	world.setParent(b, a);
	world.setParent(c, b);
	assert.throws(() => world.setParent(a, c), /Cannot parent/);
	assert.throws(() => world.setParent(a, a), /Cannot parent/);
	assert.ok(world.isDescendant(c, a));
	assert.ok(!world.isDescendant(a, c));
});

test("destroyEntity destroys descendants and detaches from parent", () => {
	const world = new World(10);
	const Pos = world.registerComponent({ x: Types.f32 });
	const root = world.createEntity();
	const mid = world.createEntity();
	const leaf = world.createEntity();
	const other = world.createEntity();
	world.setParent(mid, root);
	world.setParent(leaf, mid);
	world.setParent(other, root);
	world.addComponent(leaf, Pos);
	world.destroyEntity(mid);
	assert.deepEqual(world.getChildren(root), [other]);
	assert.ok(!world.hasComponent(leaf, Pos));
	const recycled = [world.createEntity(), world.createEntity()].sort();
	assert.deepEqual(recycled, [mid, leaf].sort());
	for (const e of recycled) {
		assert.equal(world.getParent(e), -1);
		assert.deepEqual(world.getChildren(e), []);
	}
});

test("entities can be named and found by name", () => {
	const world = new World(10);
	const a = world.createEntity();
	const b = world.createEntity();
	assert.equal(world.getName(a), null);
	world.setName(a, "player");
	world.setName(b, "camera");
	assert.equal(world.getName(a), "player");
	assert.equal(world.findEntity("camera"), b);
	assert.equal(world.findEntity("missing"), -1);
});

test("names are unique and can be renamed or cleared", () => {
	const world = new World(10);
	const a = world.createEntity();
	const b = world.createEntity();
	world.setName(a, "x");
	assert.throws(() => world.setName(b, "x"), /already in use/);
	world.setName(a, "x");
	world.setName(a, "y");
	assert.equal(world.findEntity("x"), -1);
	world.setName(b, "x");
	world.setName(a, null);
	assert.equal(world.getName(a), null);
	assert.equal(world.findEntity("y"), -1);
	assert.throws(() => world.setName(a, 5), /must be a string/);
});

test("destroyEntity frees the name for reuse", () => {
	const world = new World(10);
	const parent = world.createEntity();
	const child = world.createEntity();
	world.setParent(child, parent);
	world.setName(parent, "p");
	world.setName(child, "c");
	world.destroyEntity(parent);
	assert.equal(world.findEntity("p"), -1);
	assert.equal(world.findEntity("c"), -1);
	const e = world.createEntity();
	assert.equal(world.getName(e), null);
	world.setName(e, "p");
	assert.equal(world.findEntity("p"), e);
});

test("world switches scenes and queries only see the current scene", () => {
	const world = new World(10);
	const C = world.registerComponent({ x: Types.f32 });
	const log = [];
	const menu = world.scene;
	const level = world.createScene("level", {
		enter: (s, from) => log.push(["enter", s.name, from.name]),
		exit: (s, to) => log.push(["exit", s.name, to.name]),
	});
	const q = world.query(C);

	const a = world.createEntity();
	world.addComponent(a, C);
	world.setName(a, "hero");

	world.switchScene("level");
	assert.equal(world.scene, level);
	assert.deepEqual(q(), []);
	const b = world.createEntity();
	world.addComponent(b, C);
	world.setName(b, "hero");
	assert.deepEqual(q(), [b]);
	assert.equal(world.findEntity("hero"), b);
	assert.equal(world.findEntity("hero", menu), a);
	assert.throws(() => world.setParent(a, b), /across scenes/);

	world.switchScene("default");
	assert.deepEqual(q(), [a]);
	assert.deepEqual(log, [
		["enter", "level", "default"],
		["exit", "level", "default"],
	]);
	assert.throws(() => world.switchScene("nope"), /Unknown scene/);
	assert.throws(() => world.removeScene("default"), /current/);
	assert.equal(world.removeScene("level"), true);
	assert.equal(world.createEntity(), b);
});

test("scenes can be renamed", () => {
	const world = new World(10);
	const level = world.createScene("level");
	world.createScene("other");
	world.renameScene("level", "stage");
	assert.equal(level.name, "stage");
	assert.equal(world.getScene("level"), null);
	assert.equal(world.getScene("stage"), level);
	world.switchScene("stage");
	world.renameScene(world.scene, "final");
	assert.equal(world.getScene("final"), level);
	assert.throws(() => world.renameScene(level, "other"), /already exists/);
	assert.throws(() => world.renameScene("nope", "x"), /Unknown scene/);
});
