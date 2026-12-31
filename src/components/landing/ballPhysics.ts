/**
 * How the ball moves over the floor: a disc among the things that stand there. Plain numbers, no
 * three.js, so the tests can roll it. Used by RoomToys.tsx. Measures repeat the baked room's.
 */
export interface Ball { x: number; z: number; vx: number; vz: number }

export const BALL_RADIUS = 2.153;
export const BALL_HOME = { x: 8.2, z: 9.4 };
const ROOM = { left: -21.12, right: 21.12, back: -9.62, front: 39.62 };
const ROUND = [
  ...[-11.6, 11.6].flatMap(x => [-4.9, 4.9].map(z => ({ x, z, r: 0.62 }))), // the desk's legs
  { x: -7.2, z: 15.2, r: 5.4 }, // the chair's foot
];
const SQUARE = [
  { left: 13.4, right: 21.2, back: -9.7, front: -1.4 }, // the table with the lamp
  { left: 14.1, right: 21.2, back: 15.4, front: 37.6 }, // the cabinet
  { left: -17.8, right: -2.6, back: 34.6, front: 39.7 }, // the bookcase
];
const RUG = { left: -13, right: 14, back: -1, front: 21, top: 0.28 };

const BOUNCE = 0.55;
const FASTEST = 70;
/** Never move further than this at once, or a fast ball passes through a leg. */
const STRIDE = 0.4;

function bounce(ball: Ball, nx: number, nz: number, depth: number) {
  ball.x += nx * depth;
  ball.z += nz * depth;
  const into = ball.vx * nx + ball.vz * nz;
  if (into < 0) { ball.vx -= (1 + BOUNCE) * into * nx; ball.vz -= (1 + BOUNCE) * into * nz; }
}

function collide(ball: Ball) {
  for (const { x, z, r } of ROUND) {
    const dx = ball.x - x, dz = ball.z - z, distance = Math.hypot(dx, dz) || 1e-6, depth = r + BALL_RADIUS - distance;
    if (depth > 0) bounce(ball, dx / distance, dz / distance, depth);
  }
  for (const { left, right, back, front } of SQUARE) {
    const nearX = Math.min(right, Math.max(left, ball.x)), nearZ = Math.min(front, Math.max(back, ball.z));
    const dx = ball.x - nearX, dz = ball.z - nearZ, distance = Math.hypot(dx, dz);
    if (distance > 0 && distance < BALL_RADIUS) bounce(ball, dx / distance, dz / distance, BALL_RADIUS - distance);
    else if (distance === 0) { // pulled inside: out by the shortest way into the room
      const ways = [[ball.x - left, -1, 0], [right - ball.x, 1, 0], [ball.z - back, 0, -1], [front - ball.z, 0, 1]]
        .filter(([, nx, nz]) => (nx ? (nx > 0 ? right < ROOM.right - BALL_RADIUS * 2 : left > ROOM.left + BALL_RADIUS * 2)
          : (nz > 0 ? front < ROOM.front - BALL_RADIUS * 2 : back > ROOM.back + BALL_RADIUS * 2)));
      const [depth, nx, nz] = ways.sort((a, b) => a[0] - b[0])[0];
      bounce(ball, nx, nz, depth + BALL_RADIUS);
    }
  }
  if (ball.x < ROOM.left + BALL_RADIUS) bounce(ball, 1, 0, ROOM.left + BALL_RADIUS - ball.x);
  if (ball.x > ROOM.right - BALL_RADIUS) bounce(ball, -1, 0, ball.x - ROOM.right + BALL_RADIUS);
  if (ball.z < ROOM.back + BALL_RADIUS) bounce(ball, 0, 1, ROOM.back + BALL_RADIUS - ball.z);
  if (ball.z > ROOM.front - BALL_RADIUS) bounce(ball, 0, -1, ball.z - ROOM.front + BALL_RADIUS);
}

/** Moves the ball on by `seconds`; `hand` is where it is being pulled to, if anyone holds it. */
export function roll(ball: Ball, seconds: number, hand: { x: number; z: number } | null): void {
  if (hand) {
    ball.vx = (hand.x - ball.x) * 14;
    ball.vz = (hand.z - ball.z) * 14;
  } else { // it slows down evenly over the floor, and a little by its speed
    const speed = Math.hypot(ball.vx, ball.vz), left = Math.max(0, speed * Math.exp(-0.55 * seconds) - 3.2 * seconds);
    const keep = speed ? left / speed : 0;
    ball.vx *= keep;
    ball.vz *= keep;
  }
  const speed = Math.hypot(ball.vx, ball.vz);
  if (speed > FASTEST) { ball.vx *= FASTEST / speed; ball.vz *= FASTEST / speed; }
  const steps = Math.max(1, Math.ceil(Math.min(speed, FASTEST) * seconds / STRIDE));
  for (let i = 0; i < steps; i++) {
    ball.x += ball.vx * seconds / steps;
    ball.z += ball.vz * seconds / steps;
    collide(ball);
  }
}

/** Someone walks into it. Returns how hard, 0 if they do not touch. */
export function kick(ball: Ball, foot: { x: number; z: number; vx: number; vz: number }): number {
  const dx = ball.x - foot.x, dz = ball.z - foot.z, distance = Math.hypot(dx, dz) || 1e-6, depth = BALL_RADIUS + 1.1 - distance;
  if (depth <= 0) return 0;
  const nx = dx / distance, nz = dz / distance;
  const into = (foot.vx - ball.vx) * nx + (foot.vz - ball.vz) * nz;
  if (into <= 0) return 0;
  ball.vx += into * 1.7 * nx;
  ball.vz += into * 1.7 * nz;
  return into;
}

/** Height of what it lies on, above the bare floor. */
export function ground(x: number, z: number): number {
  const inside = Math.min(x - RUG.left, RUG.right - x, z - RUG.back, RUG.front - z);
  return RUG.top * Math.min(1, Math.max(0, inside / 0.8 + 0.5));
}
