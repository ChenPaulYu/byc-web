import assert from 'node:assert/strict';
import test from 'node:test';
import { BALL_HOME, BALL_RADIUS, ground, kick, roll, type Ball } from './ballPhysics';

const inRoom = ({ x, z }: Ball) => Math.abs(x) <= 21.12 - BALL_RADIUS + 1e-6 && z >= -9.62 + BALL_RADIUS - 1e-6 && z <= 39.62 - BALL_RADIUS + 1e-6;

test('a kicked ball stays in the room, off the furniture, and comes to rest', () => {
  for (let kick = 0; kick < 72; kick++) {
    const angle = kick * Math.PI / 36, ball = { ...BALL_HOME, vx: 65 * Math.cos(angle), vz: 65 * Math.sin(angle) };
    for (let frame = 0; frame < 60 * 14; frame++) {
      roll(ball, 1 / 60, null);
      assert.ok(inRoom(ball), `kick ${kick}: left the room at ${ball.x}, ${ball.z}`);
    }
    assert.ok(Math.hypot(ball.vx, ball.vz) < 0.01, `kick ${kick}: still rolling`);
    assert.ok(Math.hypot(ball.x + 7.2, ball.z - 15.2) > 5.4 + BALL_RADIUS - 0.01, `kick ${kick}: inside the chair's foot`);
    assert.ok(!(ball.x > 14.1 && ball.z > 15.4 && ball.z < 37.6), `kick ${kick}: inside the cabinet`);
  }
});

test('a hand cannot pull it through a wall or into furniture', () => {
  for (const hand of [{ x: 200, z: 9 }, { x: 18, z: 26 }, { x: -10, z: 60 }, { x: -7.2, z: 15.2 }, { x: 18, z: -6 }]) {
    const ball = { ...BALL_HOME, vx: 0, vz: 0 };
    for (let frame = 0; frame < 180; frame++) { roll(ball, 1 / 60, hand); assert.ok(inRoom(ball)); }
    assert.ok(!(ball.x > 14.1 && ball.z > 15.4 && ball.z < 37.6));
  }
});

test('it lies on the rug at home and on the floor by the door', () => {
  assert.equal(ground(BALL_HOME.x, BALL_HOME.z), 0.28);
  assert.equal(ground(8, 36), 0);
});

test('walking into the ball sends it on ahead, and standing by it does nothing', () => {
  const ball = { ...BALL_HOME, vx: 0, vz: 0 };
  assert.equal(kick(ball, { x: BALL_HOME.x, z: BALL_HOME.z + 2.5, vx: 0, vz: 0 }), 0);
  assert.ok(kick(ball, { x: BALL_HOME.x, z: BALL_HOME.z + 2.5, vx: 0, vz: -10 }) > 9);
  assert.ok(ball.vz < -10 && Math.abs(ball.vx) < 1e-6);
});
