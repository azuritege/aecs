import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { World } from "../src/aecs.js";

class Position {
	constructor(x = 0, y = 0) {
		this.x = x;
		this.y = y;
	}
}
class Velocity {
	constructor(x = 0, y = 0) {
		this.x = x;
		this.y = y;
	}
}
class Health {
	constructor(hp = 0) {
		this.hp = hp;
	}
}

const ids = (query) => [...query].map((row) => row[0]);

const makeComponent = () => class {};

describe("entities", () => {
	test("ids are sequential", () => {
		const world = new World(10);
		assert.deepEqual(
			[world.createEntity(), world.createEntity(), world.createEntity()],
			[0, 1, 2],
		);
	});

	test("creating past maxEntities throws", () => {
		const world = new World(2);
		world.createEntity();
		world.createEntity();
		assert.throws(() => world.createEntity(), /Max entities reached/);
	});

	test("destroyed ids are recycled, even at the limit", () => {
		const world = new World(1);
		const e = world.createEntity();
		world.destroyEntity(e);
		assert.equal(world.createEntity(), e);
	});

	test("destroying clears components and tags", () => {
		const world = new World(10);
		const e = world.spawn(new Position(), new Health(3), "enemy");
		world.destroyEntity(e);
		assert.ok(!world.hasComponent(e, Position));
		assert.ok(!world.hasComponent(e, Health));
		assert.ok(!world.hasTag(e, "enemy"));
		assert.equal(world.getComponent(e, Health), undefined);
		assert.equal(world.createEntity(), e);
		assert.ok(!world.hasComponent(e, Position));
	});

	test("spawn adds component instances and string tags", () => {
		const world = new World(10);
		const p = new Position(10, 20);
		const e = world.spawn(p, new Velocity(1, 0), "player");
		assert.ok(world.hasComponent(e, Position));
		assert.ok(world.hasComponent(e, Velocity));
		assert.ok(world.hasTag(e, "player"));
		assert.equal(world.getComponent(e, Position), p);
		assert.equal(world.getComponent(e, Velocity).x, 1);
	});

	test("spawn with nothing makes an empty entity", () => {
		const world = new World(10);
		assert.equal(world.spawn(), 0);
	});
});

describe("components", () => {
	test("any class works, with no setup", () => {
		const world = new World(10);
		const e = world.createEntity();
		const p = world.addComponent(e, new Position(1, 2));
		assert.equal(world.getComponent(e, Position), p);
		assert.equal(p.y, 2);
	});

	test("add, has, get and remove", () => {
		const world = new World(10);
		const e = world.createEntity();
		const other = world.createEntity();
		assert.ok(!world.hasComponent(e, Position));
		assert.equal(world.getComponent(e, Position), undefined);
		world.addComponent(e, new Position());
		assert.ok(world.hasComponent(e, Position));
		assert.ok(!world.hasComponent(e, Velocity));
		assert.ok(!world.hasComponent(other, Position));
		world.removeComponent(e, Position);
		assert.ok(!world.hasComponent(e, Position));
		assert.equal(world.getComponent(e, Position), undefined);
	});

	test("adding again replaces the instance", () => {
		const world = new World(10);
		const e = world.spawn(new Position(1, 1));
		const next = new Position(5, 5);
		world.addComponent(e, next);
		assert.equal(world.getComponent(e, Position), next);
	});

	test("ids increment in order of first use", () => {
		const world = new World(10);
		const a = world.registerComponent(Position);
		const b = world.registerComponent(Velocity);
		assert.equal(a.id, 0);
		assert.equal(b.id, 1);
		assert.equal(world.registerComponent(Position), a);
		assert.equal(world.components[1], b);
	});

	test("registering something that is not a class throws", () => {
		const world = new World(10);
		assert.throws(
			() => world.registerComponent({ x: 1 }),
			/must be classes/,
		);
	});

	test("registering past maxComponents throws", () => {
		const world = new World(10, 32);
		for (let i = 0; i < 32; i++) world.registerComponent(makeComponent());
		assert.throws(
			() => world.registerComponent(makeComponent()),
			/Max components reached/,
		);
	});

	test("components past the first mask word work", () => {
		const world = new World(10, 64);
		const comps = Array.from({ length: 40 }, makeComponent);
		for (const c of comps) world.registerComponent(c);
		const last = comps[39];
		assert.equal(world.registerComponent(last).wordOffset, 1);
		const e = world.spawn(new last());
		assert.ok(world.hasComponent(e, last));
	});

	test("bit 31 (the sign bit) is handled", () => {
		const world = new World(10, 64);
		const comps = Array.from({ length: 32 }, makeComponent);
		for (const c of comps) world.registerComponent(c);
		const c = comps[31];
		const e = world.spawn(new c());
		assert.ok(world.hasComponent(e, c));
		world.removeComponent(e, c);
		assert.ok(!world.hasComponent(e, c));
	});
});

describe("tags", () => {
	test("tags are strings, registered on first use", () => {
		const world = new World(10);
		const a = world.createEntity();
		const b = world.createEntity();
		world.addTag(b, "enemy");
		assert.ok(world.hasTag(b, "enemy"));
		assert.ok(!world.hasTag(a, "enemy"));
		assert.ok(!world.hasTag(a, "never-added"));
		world.removeTag(b, "enemy");
		assert.ok(!world.hasTag(b, "enemy"));
	});

	test("tags do not use component ids", () => {
		const world = new World(10, 32, 64);
		for (let i = 0; i < 64; i++) world.addTag(0, `tag${i}`);
		for (let i = 0; i < 32; i++) world.registerComponent(makeComponent());
		assert.throws(() => world.addTag(0, "one-too-many"), /Max tags reached/);
		assert.throws(
			() => world.registerComponent(makeComponent()),
			/Max components reached/,
		);
	});
});

describe("queries", () => {
	test("match entities that have every component", () => {
		const world = new World(10);
		const both = world.spawn(new Position(), new Velocity());
		const onlyP = world.spawn(new Position());
		const onlyV = world.spawn(new Velocity());
		world.spawn();

		assert.deepEqual(ids(world.query(Position, Velocity)), [both]);
		assert.deepEqual(ids(world.query(Position)), [both, onlyP]);
		assert.deepEqual(ids(world.query(Velocity)), [both, onlyV]);
	});

	test("components in different mask words", () => {
		const world = new World(10, 64);
		const comps = Array.from({ length: 41 }, makeComponent);
		for (const c of comps) world.registerComponent(c);
		const first = comps[0];
		const last = comps[40];

		const both = world.spawn(new first(), new last());
		const onlyLast = world.spawn(new last());

		assert.deepEqual(ids(world.query(first, last)), [both]);
		assert.deepEqual(ids(world.query(last)), [both, onlyLast]);
	});

	test("tags and components mix in one query", () => {
		const world = new World(10);
		world.spawn(new Position());
		const b = world.spawn(new Position(), "player");

		assert.deepEqual(ids(world.query(Position, "player")), [b]);
		assert.deepEqual(ids(world.query("player")), [b]);
		world.removeTag(b, "player");
		assert.deepEqual(ids(world.query("player")), []);
	});

	test("a query reflects later changes when iterated again", () => {
		const world = new World(10);
		const query = world.query(Position);
		const e = world.createEntity();
		assert.deepEqual(ids(query), []);
		world.addComponent(e, new Position());
		assert.deepEqual(ids(query), [e]);
		world.removeComponent(e, Position);
		assert.deepEqual(ids(query), []);
	});

	test("destroyed entities are skipped", () => {
		const world = new World(10);
		const a = world.spawn(new Position());
		const b = world.spawn(new Position());
		world.destroyEntity(a);
		assert.deepEqual(ids(world.query(Position)), [b]);
	});

	test("rows are [entity, ...instances], one per component", () => {
		const world = new World(10);
		const p = new Position(1, 2);
		const v = new Velocity(3, 4);
		const e = world.spawn(p, v, "moving");

		const rows = [...world.query(Position, "moving", Velocity)];
		assert.equal(rows.length, 1);
		assert.deepEqual(rows[0], [e, p, v]);
		assert.equal(rows[0][1], p);
		assert.equal(rows[0][2], v);
	});

	test("instances are the real components, so writes stick", () => {
		const world = new World(10);
		const e = world.spawn(new Position(1, 1), new Velocity(2, 0));
		for (const [, p, v] of world.query(Position, Velocity)) p.x += v.x;
		assert.equal(world.getComponent(e, Position).x, 3);
	});

	test("calling a query returns an array of entities", () => {
		const world = new World(10);
		const e = world.spawn(new Position());
		assert.deepEqual(world.query(Position)(), [e]);
	});
});

describe("systems", () => {
	test("movement only touches entities with Position and Velocity", () => {
		const world = new World(10);
		const moving = world.query(Position, Velocity);
		const movement = (dt) => {
			for (const [, p, v] of moving) {
				p.x += v.x * dt;
				p.y += v.y * dt;
			}
		};

		const mover = world.spawn(new Position(), new Velocity(2, -4));
		const still = world.spawn(new Position());

		movement(0.5);
		movement(0.5);

		assert.deepEqual(world.getComponent(mover, Position), new Position(2, -4));
		assert.deepEqual(world.getComponent(still, Position), new Position());
	});

	test("a system stops affecting an entity once its component is removed", () => {
		const world = new World(10);
		const query = world.query(Health);
		const tick = () => {
			for (const [, h] of query) h.hp++;
		};
		const e = world.spawn(new Health());
		const h = world.getComponent(e, Health);
		tick();
		world.removeComponent(e, Health);
		tick();
		assert.equal(h.hp, 1);
	});

	test("a system skips destroyed entities", () => {
		const world = new World(10);
		const query = world.query(Health);
		const a = world.spawn(new Health());
		const b = world.spawn(new Health());
		const ha = world.getComponent(a, Health);
		const hb = world.getComponent(b, Health);
		world.destroyEntity(a);
		for (const [, h] of query) h.hp++;
		assert.equal(ha.hp, 0);
		assert.equal(hb.hp, 1);
	});
});

describe("hierarchy", () => {
	test("setParent links children", () => {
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
		const [a, b, c] = [0, 1, 2].map(() => world.createEntity());
		for (const e of [a, b, c]) world.setParent(e, p1);
		world.setParent(b, p2);
		assert.deepEqual(world.getChildren(p1), [a, c]);
		assert.deepEqual(world.getChildren(p2), [b]);
		world.setParent(a, -1);
		assert.deepEqual(world.getChildren(p1), [c]);
		assert.equal(world.getParent(a), -1);
	});

	test("cycles are rejected", () => {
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

	test("destroying destroys descendants and detaches from the parent", () => {
		const world = new World(10);
		const root = world.createEntity();
		const mid = world.createEntity();
		const leaf = world.createEntity();
		const other = world.createEntity();
		world.setParent(mid, root);
		world.setParent(leaf, mid);
		world.setParent(other, root);
		world.addComponent(leaf, new Position());

		world.destroyEntity(mid);
		assert.deepEqual(world.getChildren(root), [other]);
		assert.ok(!world.hasComponent(leaf, Position));

		const recycled = [world.createEntity(), world.createEntity()].sort();
		assert.deepEqual(recycled, [mid, leaf].sort());
		for (const e of recycled) {
			assert.equal(world.getParent(e), -1);
			assert.deepEqual(world.getChildren(e), []);
		}
	});
});

describe("names", () => {
	test("entities can be named and found", () => {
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

	test("destroying frees the name", () => {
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
});

describe("scenes", () => {
	test("switching runs hooks and queries only see the current scene", () => {
		const world = new World(10);
		const log = [];
		const menu = world.scene;
		const level = world.createScene("level", {
			enter: (s, from) => log.push(["enter", s.name, from.name]),
			exit: (s, to) => log.push(["exit", s.name, to.name]),
		});
		const query = world.query(Position);

		const a = world.spawn(new Position());
		world.setName(a, "hero");

		world.switchScene("level");
		assert.equal(world.scene, level);
		assert.deepEqual(ids(query), []);
		const b = world.spawn(new Position());
		world.setName(b, "hero");
		assert.deepEqual(ids(query), [b]);
		assert.equal(world.findEntity("hero"), b);
		assert.equal(world.findEntity("hero", menu), a);
		assert.equal(world.getEntityScene(b), level);

		world.switchScene("default");
		assert.deepEqual(ids(query), [a]);
		assert.deepEqual(log, [
			["enter", "level", "default"],
			["exit", "level", "default"],
		]);
	});

	test("entities cannot be parented across scenes", () => {
		const world = new World(10);
		const other = world.createScene("other");
		const a = world.createEntity();
		const b = world.createEntity(other);
		assert.throws(() => world.setParent(a, b), /across scenes/);
	});

	test("scene errors", () => {
		const world = new World(10);
		world.createScene("level");
		assert.throws(() => world.createScene("level"), /already exists/);
		assert.throws(() => world.switchScene("nope"), /Unknown scene/);
		assert.throws(() => world.removeScene("default"), /current/);
		assert.equal(world.removeScene("nope"), false);
	});

	test("removing a scene destroys its entities", () => {
		const world = new World(10);
		world.createScene("level");
		world.switchScene("level");
		const b = world.createEntity();
		world.switchScene("default");
		assert.equal(world.removeScene("level"), true);
		assert.equal(world.getScene("level"), null);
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
});
