/** The visitor's own feet, in socks: on boards or on the rug. Used by RoomControls.tsx. */
import { loadRoomSound, playRoomSound } from './audio';

const FILE = '/sounds/steps.m4a';
/** [start, length] in seconds. */
const TAKES: Record<'wood' | 'rug' | 'kick', number[][]> = {
  wood: [[0.08, 0.157], [0.317, 0.167], [0.564, 0.167], [0.81, 0.177], [1.067, 0.187], [1.334, 0.137], [1.551, 0.187], [1.818, 0.157]],
  rug: [[2.054, 0.367], [2.501, 0.167], [2.748, 0.147], [2.975, 0.157], [3.212, 0.247], [3.538, 0.137], [3.755, 0.277], [4.112, 0.187]],
  kick: [[4.379, 0.167], [4.626, 0.187], [4.892, 0.167], [5.139, 0.177]],
};

let last = -1;
const play = (kind: keyof typeof TAKES, gain: number, rate: number) => {
  const takes = TAKES[kind];
  let i = Math.floor(Math.random() * takes.length);
  if (i === last) i = (i + 1) % takes.length;
  last = i;
  const [start, length] = takes[i];
  playRoomSound(FILE, { start, length, gain, rate });
};

/** A foot against the ball, `force` 0..1. */
export const kickSound = (force: number) => play('kick', 0.2 + 0.45 * force, 0.95 + Math.random() * 0.1);

export class Footsteps {
  private left = false;

  load() { loadRoomSound(FILE).catch(() => {}); }

  /** Two feet are never quite the same. */
  fall(ground: 'wood' | 'rug', pace: number) {
    this.left = !this.left;
    play(ground, 0.16 + 0.2 * pace, (this.left ? 0.97 : 1.03) + (Math.random() - 0.5) * 0.06);
  }
}
