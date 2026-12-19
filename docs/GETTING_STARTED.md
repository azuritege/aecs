# Getting started

AECS is a small ECS. Components are plain classes, entities are numbers, and everything goes through a `World`.

```js
import { World } from "aecs";

const world = new World();
```

The constructor takes `maxEntities`, `maxComponents` and `maxTags`. The defaults are 32,768, 512 and 256.

## Components

A component is any class. There's no schema and no registration, since a class is registered with the world the first time you use it.

```js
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
```

TypeScript's `constructor(public x = 0, public y = 0) {}` works just as well.

## Entities

An entity is just a number. `spawn` creates one and gives it component instances, and a string in the list is added as a tag.

```js
const player = world.spawn(new Position(10, 10), new Velocity(1, 0), "player");
```

You can also build one step by step:

```js
const crate = world.createEntity();
world.addComponent(crate, new Position(5, 5)); // replaces an existing Position
```

The rest of the component calls take the class:

```js
world.hasComponent(player, Position); // true
world.getComponent(player, Position); // the Position instance (undefined if missing)
world.removeComponent(player, Velocity);
```

When you're done with an entity, `world.destroyEntity(player)` frees its id so the next `createEntity()` or `spawn()` can reuse it. Creating more than `maxEntities` throws. The limit on component classes is `maxComponents`.

## Tags

A tag is a data-less marker, and it's just a string. Tags live in their own bitset, so they don't use up component ids. A tag is registered the first time you use its name, and the limit is `maxTags`.

```js
world.addTag(player, "player");
world.hasTag(player, "player"); // true
world.removeTag(player, "player");
```

Destroying an entity clears its tags.

## Queries and systems

There isn't a system object. A system is a function that loops over a query. `world.query(...)` takes the component classes and tags you want, and you loop over it. Each step gives `[entity, ...components]`, with one instance per class in the order you listed them. Tags only filter, so they add nothing to the row.

```js
const moving = world.query(Position, Velocity);

function movement(dt) {
	for (const [, p, v] of moving) {
		p.x += v.x * dt;
		p.y += v.y * dt;
	}
}

movement(1 / 60);
```

The instances are the real components, so changing them changes the entity. Components and tags mix freely:

```js
for (const [entity, p] of world.query(Position, "player")) {
	console.log(entity, p.x, p.y);
}
```

Make the query once and loop over it every frame. It checks the entities each time, so it always sees the latest components.

If you only want the entities, calling the query, as in `moving()`, returns an array of them.

## Names

An entity can have a name, which is a string that is unique within its scene. Setting a name that another entity in the scene already uses throws.

```js
world.setName(player, "player");
world.getName(player); // "player" (null if unnamed)
world.findEntity("player"); // player (-1 if not found)
world.setName(player, null); // clear
```

Destroying an entity frees its name.

## Hierarchy

Entities can be arranged in a parent/child tree. Children are kept in the order they were attached.

```js
world.setParent(wheel, car);
world.getParent(wheel); // car (-1 if none)
world.getChildren(car); // [wheel]
world.isDescendant(wheel, car); // true
world.setParent(wheel, -1); // detach
```

Parenting an entity to itself or one of its descendants throws, and so does parenting across scenes. Destroying an entity also destroys all of its descendants.

## Scenes

A `World` holds the components and tags, and its entities live in scenes. There is always one current scene, and a new world starts with one called `"default"`. Entities go into the current scene when you create them, and queries and `findEntity` only look at the current scene. Components and tags are shared by every scene.

```js
const level = world.createScene("level1", {
	enter: (scene, from) =>
		console.log("entered", scene.name, "from", from.name),
	exit: (scene, to) => console.log("leaving", scene.name, "for", to.name),
});

world.switchScene("level1");
world.scene; // the level1 scene
const boss = world.createEntity(); // lives in level1
world.createEntity(otherScene); // or pick a scene explicitly
world.findEntity("boss", otherScene);
world.getScene("default"); // a scene by name (null if unknown)
world.getEntityScene(boss); // the scene an entity lives in
world.renameScene("level1", "forest"); // by name or scene object
world.removeScene("forest"); // destroys its entities
```

`enter` and `exit` are optional. Switching to the current scene does nothing. Creating or renaming to a name that's taken throws, and so does removing the current scene. Entity ids are shared across scenes, so `maxEntities` is the total for the whole world. Run your systems every frame and they follow the switch.

## Running the tests

```
npm test
```
