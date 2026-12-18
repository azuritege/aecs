# Getting started

AECS is a small ECS that stores component data in typed arrays. Everything goes through a `World`, so that's the first thing to make. It takes the max number of entities and the max number of components, and the defaults are 32,768 and 512.

```js
import { World, Types } from "aecs";

const world = new World();
```

## Components

A component is a schema that maps field names to a type. Each field gets its own array with one slot per entity, which keeps the data tightly packed and fast to loop over.

```js
const Position = world.registerComponent({ x: Types.f32, y: Types.f32 });
const Velocity = world.registerComponent({ x: Types.f32, y: Types.f32 });
```

The available types are `f32`, `f64`, `i32`, `u32`, `u16`, `u8`, and `ref`. Use `ref` for anything that isn't a number, like strings or objects. It's a normal JS array, and it gets cleared when the component is removed or the entity is destroyed.

## Names

An entity can have a name, which is a string that is unique within the world. Setting a name that another entity already uses throws.

```js
world.setName(player, "player");
world.getName(player);        // "player" (null if unnamed)
world.findEntity("player");   // player (-1 if not found)
world.setName(player, null);  // clear
```

Destroying an entity frees its name.

## Hierarchy

Entities can be arranged in a parent/child tree. Children are kept in the order they were attached.

```js
world.setParent(wheel, car);
world.getParent(wheel);   // car (-1 if none)
world.getChildren(car);   // [wheel]
world.isDescendant(wheel, car); // true
world.setParent(wheel, -1); // detach
```

Parenting an entity to itself or one of its descendants throws. Destroying an entity also destroys all of its descendants.

## Tags

A tag is a data-less marker. Tags live in their own bitset, so they don't use up component ids. Their limit is the third `World` constructor argument, `maxTags` (default 256).

```js
const Player = world.registerTag();

world.addTag(player, Player);
world.hasTag(player, Player); // true
world.removeTag(player, Player);

// Tags and components can be mixed in one query.
world.query(Position, Player)();
```

Destroying an entity clears its tags.

## Entities

An entity is just a number. Create one, then add the components it needs and set its data.

```js
const player = world.createEntity();

world.addComponent(player, Position);
world.addComponent(player, Velocity);

Velocity.fields.x[player] = 2;
Velocity.fields.y[player] = -4;
```

You can check for a component with `world.hasComponent(player, Position)` and take it off with `world.removeComponent(player, Position)`. When you're done with an entity, `world.destroyEntity(player)` frees its id so the next `createEntity()` can reuse it.

## Systems

There isn't a system object. A system is a function that loops over a query. `world.query(...)` takes the components you want and gives back a function that returns every matching entity.

```js
const moving = world.query(Position, Velocity);

function movement(dt) {
	for (const e of moving()) {
		Position.fields.x[e] += Velocity.fields.x[e] * dt;
		Position.fields.y[e] += Velocity.fields.y[e] * dt;
	}
}

movement(1 / 60);
```

Make the query once and call it every frame. It checks the entities each time you call it, so it always sees the latest components.

## Scenes

A `World` holds the components and tags, and its entities live in scenes. There is always one current scene, and a new world starts with one called `"default"`. Entities go into the current scene when you create them, and queries and `findEntity` only look at the current scene. Components and tags are shared by every scene.

```js
const level = world.createScene("level1", {
	enter: (scene, from) => console.log("entered", scene.name, "from", from.name),
	exit: (scene, to) => console.log("leaving", scene.name, "for", to.name),
});

world.switchScene("level1");
world.scene;                       // the level1 scene
const boss = world.createEntity(); // lives in level1
world.createEntity(otherScene);    // or pick a scene explicitly
world.findEntity("boss", otherScene);
world.getScene("default");         // a scene by name (null if unknown)
world.removeScene("level1");       // destroys its entities; can't remove the current scene
world.renameScene("level1", "forest"); // by name or scene object; throws if the name is taken
```

`enter` and `exit` are optional. Switching to the current scene does nothing. Names are unique within a scene, and an entity can only be parented to one in the same scene. Entity ids are shared across scenes, so `maxEntities` is the total for the whole world. Run your systems every frame and they follow the switch.

## Running the tests

```
npm test
```
