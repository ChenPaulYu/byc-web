import assert from 'node:assert/strict';
import test from 'node:test';
import { fits, settle, sightFrom, Walker, wayTo, type Spot } from './walk';

const ahead: Spot = { x: 0, z: -1 };
const PLACES: Spot[] = [{ x: 7, z: 21 }, { x: -18, z: 12 }, { x: -18, z: 30 }, { x: 0, z: 30 }, { x: 10, z: 36 }, { x: 11, z: 10 }];

test('every place in the room can be walked to from every other, never through anything', () => {
  for (const from of PLACES) for (const to of PLACES) {
    if (from === to) continue;
    const walker = new Walker(from.x, from.z);
    walker.goTo(to);
    let seconds = 0;
    while (walker.busy && seconds < 20) {
      const { x, z } = walker;
      walker.move(1 / 60, ahead, 0);
      assert.ok(Math.hypot(walker.x - x, walker.z - z) < 0.4, 'no jump');
      const { x: sx, z: sz } = settle(walker);
      assert.ok(Math.hypot(sx - walker.x, sz - walker.z) < 0.02, `inside something at ${walker.x}, ${walker.z}`);
      seconds += 1 / 60;
    }
    assert.ok(Math.hypot(walker.x - to.x, walker.z - to.z) < 0.4, `${JSON.stringify(from)} -> ${JSON.stringify(to)}: ended at ${walker.x}, ${walker.z}`);
    assert.ok(seconds < 9, `took ${seconds}`);
  }
});

test('the way leads round the chair, and a spot under the desk means its edge', () => {
  const way = wayTo({ x: -18, z: 15 }, { x: 6, z: 15 });
  assert.ok(way.length > 1);
  assert.ok(way.every(spot => fits(settle(spot)) || Math.hypot(settle(spot).x - spot.x, settle(spot).z - spot.z) < 1e-6));
  const end = wayTo({ x: 7, z: 21 }, { x: 3, z: 0 }).at(-1)!;
  assert.equal(end.z, 9);
});

test('walking on at the desk bends over it, and walking back straightens up first', () => {
  const walker = new Walker(2, 12);
  for (let i = 0; i < 120; i++) walker.move(1 / 60, ahead, 1);
  assert.equal(walker.z, 9);
  assert.ok(walker.bend === 1, "bent all the way");
  for (let i = 0; i < 20; i++) walker.move(1 / 60, ahead, -1);
  assert.ok(walker.bend < 0.5 && walker.z < 9.1);
  for (let i = 0; i < 60; i++) walker.move(1 / 60, ahead, -1);
  assert.ok(walker.z > 12 && Number(walker.bend) === 0);
});

test('it starts and stops like a body, and takes steps', () => {
  const walker = new Walker(3, 34);
  let feet = 0;
  walker.move(1 / 60, ahead, 1);
  assert.ok(walker.speed < 2, 'no instant pace');
  for (let i = 0; i < 90; i++) feet += walker.move(1 / 60, ahead, 1);
  assert.ok(walker.speed > 9 && feet >= 2 && feet <= 4);
  walker.move(1 / 60, ahead, 0);
  assert.ok(walker.speed > 7, 'no instant stop');
  for (let i = 0; i < 90; i++) walker.move(1 / 60, ahead, 0);
  assert.equal(walker.speed, 0);
});

test('nobody is left facing a wall, and nobody is turned away from a view', () => {
  const east = Math.PI / 2;
  assert.ok(sightFrom({ x: -17.3, z: 24 }, -east), 'nose to the wall by the window');
  assert.equal(sightFrom({ x: 5, z: 30 }, 0), null, 'the desk is ahead');
});
