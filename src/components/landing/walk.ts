/**
 * walk.ts — how a visitor gets about the room on foot: where a body fits, the way round the
 * furniture, and the pace of a walk. Plain numbers, no three.js and no input; RoomControls.tsx turns
 * gestures into these calls and puts the camera on the shoulders. Measures repeat the baked room's.
 */
export interface Spot { x: number; z: number }
/** Where the visitor is and how fast; the football reads this to be kicked. */
export interface Visitor extends Spot { vx: number; vz: number }

/** Eyes of someone standing, about 1.4 m above the floor of this rather low room. */
export const EYE = 9.6;
/** Eyes of someone bent over the desk. */
export const BENT = 3.6;
/** Half a body's width. */
const BODY = 1.8;
/** In front of the desk; the room's far side was never made to be seen from beyond it. */
const DESK_EDGE = 9;
const AREA = { left: -21.1 + BODY, right: 21.1 - BODY, back: DESK_EDGE, front: 39.6 - BODY };
const CHAIR = { x: -7.2, z: 15.2, r: 5.2 + BODY };
const SOLID = [
  { left: 14.1, right: 21.2, back: 15.4, front: 37.6 }, // the cabinet
  { left: -17.8, right: -2.6, back: 34.6, front: 39.7 }, // the bookcase
].map(({ left, right, back, front }) => ({ left: left - BODY, right: right + BODY, back: back - BODY, front: front + BODY }));

/** What there is to look at, and from how near it stops being a view. */
const SIGHTS = [
  { x: -1, y: 0, z: -2, near: 9 }, // the desk
  { x: -21, y: 5, z: 6, near: 3 }, // the window
  { x: 17.7, y: -3, z: 25.6, near: 5 }, // the trumpet, and the picture over it
  { x: -10.2, y: 2, z: 38, near: 5 }, // his prints over the bookcase
];

/** Someone who has walked up to a wall turns to what is worth seeing: the least turn that finds it. */
export function sightFrom(spot: Spot, yaw: number): { yaw: number; pitch: number } | null {
  const ahead = { x: Math.sin(yaw), z: -Math.cos(yaw) };
  const toWall = Math.min(
    ahead.x > 0 ? (21.1 - spot.x) / ahead.x : ahead.x < 0 ? (-21.1 - spot.x) / ahead.x : Infinity,
    ahead.z > 0 ? (39.6 - spot.z) / ahead.z : ahead.z < 0 ? (-9.6 - spot.z) / ahead.z : Infinity,
  );
  if (toWall > 12) return null;
  const views = SIGHTS.map(({ x, y, z, near }) => {
    const dx = x - spot.x, dz = z - spot.z, far = Math.hypot(dx, dz), to = Math.atan2(dx, -dz);
    return { yaw: to, pitch: Math.atan2(y - EYE, far), turn: Math.abs(Math.atan2(Math.sin(to - yaw), Math.cos(to - yaw))), seen: far > near };
  }).filter(view => view.seen).sort((a, b) => a.turn - b.turn);
  return views[0].turn < 0.35 ? null : { yaw: views[0].yaw, pitch: Math.max(-0.6, views[0].pitch) };
}

/** Units a second on foot, and how far one step reaches. */
const PACE = 10.5;
const STEP = 5.4;

export function fits({ x, z }: Spot): boolean {
  if (x < AREA.left || x > AREA.right || z < AREA.back || z > AREA.front) return false;
  if (Math.hypot(x - CHAIR.x, z - CHAIR.z) < CHAIR.r) return false;
  return !SOLID.some(box => x > box.left && x < box.right && z > box.back && z < box.front);
}

/** The nearest place a body fits, so that one slides along things instead of stopping dead. */
export function settle(spot: Spot): Spot {
  let { x, z } = spot;
  for (let pass = 0; pass < 3; pass++) {
    const dx = x - CHAIR.x, dz = z - CHAIR.z, distance = Math.hypot(dx, dz) || 1e-6;
    if (distance < CHAIR.r) { x = CHAIR.x + dx / distance * CHAIR.r; z = CHAIR.z + dz / distance * CHAIR.r; }
    for (const box of SOLID) {
      if (!(x > box.left && x < box.right && z > box.back && z < box.front)) continue;
      const ways: [number, Spot][] = [[x - box.left, { x: box.left, z }], [z - box.back, { x, z: box.back }]];
      if (box.right < AREA.right) ways.push([box.right - x, { x: box.right, z }]);
      if (box.front < AREA.front) ways.push([box.front - z, { x, z: box.front }]);
      ({ x, z } = ways.sort((a, b) => a[0] - b[0])[0][1]);
    }
    x = Math.min(AREA.right, Math.max(AREA.left, x));
    z = Math.min(AREA.front, Math.max(AREA.back, z));
  }
  return { x, z };
}

const clear = (from: Spot, to: Spot) => {
  const steps = Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / 0.4);
  for (let i = 1; i < steps; i++) if (!fits({ x: from.x + (to.x - from.x) * i / steps, z: from.z + (to.z - from.z) * i / steps })) return false;
  return true;
};

const COLUMNS = Math.floor(AREA.right - AREA.left) + 1, ROWS = Math.floor(AREA.front - AREA.back) + 1;
const cell = (index: number): Spot => ({ x: AREA.left + index % COLUMNS, z: AREA.back + Math.floor(index / COLUMNS) });
const FREE = Array.from({ length: COLUMNS * ROWS }, (_, index) => fits({ x: cell(index).x || 1e-9, z: cell(index).z + 1e-9 }));

function nearestCell(spot: Spot): number {
  let best = 0, least = Infinity;
  FREE.forEach((free, index) => {
    if (!free) return;
    const { x, z } = cell(index), distance = Math.hypot(x - spot.x, z - spot.z);
    if (distance < least) { least = distance; best = index; }
  });
  return best;
}

/** Corners to walk through, the last being as near `to` as a body gets. The start is left out. */
export function wayTo(from: Spot, to: Spot): Spot[] {
  const goal = settle(to);
  if (clear(from, goal)) return [goal];
  const start = nearestCell(from), end = nearestCell(goal);
  const cost = new Map([[start, 0]]), before = new Map<number, number>(), open = new Set([start]);
  const guess = (index: number) => Math.hypot(cell(index).x - goal.x, cell(index).z - goal.z);
  while (open.size) {
    let at = -1, least = Infinity;
    for (const index of open) { const total = cost.get(index)! + guess(index); if (total < least) { least = total; at = index; } }
    if (at === end) break;
    open.delete(at);
    const column = at % COLUMNS, row = Math.floor(at / COLUMNS);
    for (let dc = -1; dc <= 1; dc++) for (let dr = -1; dr <= 1; dr++) {
      const c = column + dc, r = row + dr, next = r * COLUMNS + c;
      if ((!dc && !dr) || c < 0 || r < 0 || c >= COLUMNS || r >= ROWS || !FREE[next]) continue;
      const total = cost.get(at)! + Math.hypot(dc, dr);
      if (total < (cost.get(next) ?? Infinity)) { cost.set(next, total); before.set(next, at); open.add(next); }
    }
  }
  if (!cost.has(end)) return [];
  const cells: Spot[] = [goal];
  for (let at: number | undefined = end; at !== undefined && at !== start; at = before.get(at)) cells.unshift(cell(at));
  // Cut every corner that can be cut: nobody walks along a grid.
  const way: Spot[] = [];
  let here = from;
  for (let i = 0; i < cells.length;) {
    let far = i;
    for (let j = cells.length - 1; j > i; j--) if (clear(here, cells[j])) { far = j; break; }
    way.push(here = cells[far]);
    i = far + 1;
  }
  return way;
}

export class Walker implements Visitor {
  vx = 0;
  vz = 0;
  /** 0 standing, 1 bent over the desk. */
  bend = 0;
  /** Counts steps; the feet come down on whole numbers. */
  steps = 0;
  private way: Spot[] = [];
  /** Ground still to cover from the wheel or a pinch, along the view. */
  private shove = 0;

  constructor(public x: number, public z: number) {}

  get speed() { return Math.hypot(this.vx, this.vz); }
  get heading(): Spot | null { return this.way[0] ?? null; }
  get busy() { return this.way.length > 0 || Math.abs(this.shove) > 0.02 || this.speed > 0.02; }

  goTo(spot: Spot): Spot | null {
    this.shove = 0;
    this.way = wayTo(this, spot);
    return this.way[this.way.length - 1] ?? null;
  }

  /** Walk on along the view by about this much, forwards or back. */
  nudge(distance: number) {
    this.way = [];
    if (this.shove * distance < 0) this.shove = 0;
    this.shove = Math.max(-9, Math.min(9, this.shove + distance));
  }

  halt() { this.way = []; this.shove = 0; }

  /** Set down somewhere else, as after a flight. */
  place(x: number, z: number) { this.x = x; this.z = z; this.vx = this.vz = 0; this.halt(); }

  /**
   * `forward` is the direction of the view over the floor, `stride` what the keys ask for (-1..1).
   * Returns how many feet came down.
   */
  move(seconds: number, forward: Spot, stride: number): number {
    if (stride) this.halt();
    let wantX = 0, wantZ = 0;
    if (this.way.length) {
      const left = this.way.reduce((sum, spot, i) => sum + Math.hypot(spot.x - (i ? this.way[i - 1] : this).x, spot.z - (i ? this.way[i - 1] : this).z), 0);
      const dx = this.way[0].x - this.x, dz = this.way[0].z - this.z, distance = Math.hypot(dx, dz);
      const pace = Math.min(PACE, 0.5 + left * 2); // shorter steps before stopping
      if (distance > 1e-6) { wantX = dx / distance * pace; wantZ = dz / distance * pace; }
      if (distance < (this.way.length > 1 ? 1.1 : 0.12)) this.way.shift();
    } else {
      const along = stride ? stride * PACE * (stride < 0 ? 0.7 : 1) : Math.max(-PACE * 0.7, Math.min(PACE, this.shove * 3.4));
      wantX = forward.x * along;
      wantZ = forward.z * along;
    }
    const grip = 1 - Math.exp(-seconds / 0.17); // a body takes a moment to start and to stop
    this.vx += (wantX - this.vx) * grip;
    this.vz += (wantZ - this.vz) * grip;
    if (!wantX && !wantZ && this.speed < 0.15) this.vx = this.vz = 0;

    const from = { x: this.x, z: this.z };
    const to = settle({ x: this.x + this.vx * seconds, z: this.z + this.vz * seconds });
    this.x = to.x;
    this.z = to.z;
    const went = Math.hypot(to.x - from.x, to.z - from.z);
    const asked = Math.hypot(wantX, wantZ) * seconds;

    // At the desk there is nowhere further to go: bend over it instead, and straighten up to leave.
    const onward = this.way.length ? 0 : stride || Math.sign(this.shove);
    const atDesk = this.z < DESK_EDGE + 0.05 && forward.z < -0.45;
    if (atDesk && onward > 0) this.bend = Math.min(1, this.bend + seconds * 1.5);
    else if (onward < 0 && this.bend > 0) {
      this.bend = Math.max(0, this.bend - seconds * 2);
      if (this.bend > 0.05) { this.x = from.x; this.z = from.z; this.vx = this.vz = 0; }
    } else if (!atDesk || this.way.length) this.bend = Math.max(0, this.bend - seconds * 2);

    if (this.shove) {
      const covered = Math.max(went, asked * 0.6); // against a wall the wish still wears off
      this.shove = Math.abs(this.shove) <= covered ? 0 : this.shove - Math.sign(this.shove) * covered;
    }
    if (this.way.length && asked > 0.05 && went < asked * 0.02 && this.speed > 2) this.halt();
    this.vx = seconds ? (this.x - from.x) / seconds : 0;
    this.vz = seconds ? (this.z - from.z) / seconds : 0;

    const before = Math.floor(this.steps);
    this.steps += went / STEP;
    const feet = Math.floor(this.steps) - before;
    if (this.busy) return feet;
    // Standing still: the other foot is drawn up, unless it had hardly left the ground.
    const half = this.steps % 1 > 0.3;
    this.steps = Math.floor(this.steps) + (half ? 1 : 0);
    return feet + (half ? 1 : 0);
  }

  /** How much of a stride there is right now, 0..1: the head only sways while walking. */
  get sway() { return Math.min(1, this.speed / PACE); }
}
