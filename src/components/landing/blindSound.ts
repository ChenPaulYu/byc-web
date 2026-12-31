/**
 * What the wooden blind sounds like: one file of short recordings, cut by the table below.
 *
 * A blind that runs by itself plays one recorded run and a knock as the rail lands. A blind pulled
 * by hand has no fixed length, so its sound follows the hand: the cord hisses with the speed, and
 * every slat that arrives or leaves gives one tick. Used by WindowBlind.tsx; ./audio plays it.
 */
import { loadRoomSound, playRoomSound, type RoomVoice } from './audio';

const FILE = '/sounds/blind.m4a';
/** [start, length] in seconds. */
const LOWER = [[0.12, 1.6], [1.84, 1.48]], RAISE = [[3.44, 1.4], [4.96, 1.58]];
const SLAT = [[6.66, 0.13], [6.91, 0.13], [7.16, 0.13], [7.41, 0.13], [7.66, 0.13], [7.91, 0.13]];
const SILL = [[8.16, 0.42], [8.7, 0.42], [9.24, 0.42]];
/** One second of cord that repeats. */
const CORD = [10.08, 1.0];
/** Closer ticks than this blur into noise. */
const TICK_GAP = 0.028;

export class BlindSound {
  private run: RoomVoice | null = null;
  private cord: RoomVoice | null = null;
  private last = new Map<number[][], number>();
  private slat = -1;
  private atSill = false;
  private wait = 0;
  private speed = 0;

  constructor(private readonly slats: number) {}

  load() { return loadRoomSound(FILE); }

  /** Never the same recording twice in a row. */
  private play(takes: number[][], gain: number, rate = 1) {
    let i = Math.floor(Math.random() * takes.length);
    if (i === this.last.get(takes)) i = (i + 1) % takes.length;
    this.last.set(takes, i);
    const [start, length] = takes[i];
    return playRoomSound(FILE, { start, length, gain, rate });
  }

  /** It starts to run by itself, `way` of the window's height to go. */
  start(down: boolean, way: number) {
    this.stop();
    if (way < 0.05) return;
    // A short way is a short pull: enter the recording late rather than speed it up.
    const takes = (down ? LOWER : RAISE).map(([at, length]) => {
      const skip = length * (1 - Math.min(1, way + 0.25));
      return [at + skip, length - skip];
    });
    const [start, length] = takes[Math.floor(Math.random() * takes.length)];
    this.run = playRoomSound(FILE, { start, length, gain: 0.8, rate: 0.96 + Math.random() * 0.08 });
  }

  /** The rail has reached the sill, or the head rail. */
  land(down: boolean) {
    this.run?.fade(0.15);
    this.run = null;
    this.play(SILL, down ? 0.6 : 0.28, down ? 0.95 + Math.random() * 0.1 : 1.45);
  }

  /** Every frame while it hangs from someone's hand. `drop` is 0..1. */
  pull(drop: number, moved: number, step: number) {
    this.speed += (Math.abs(moved) / Math.max(step, 1e-3) - this.speed) * (1 - Math.exp(-14 * step));
    if (this.speed > 0.03) this.cord ??= playRoomSound(FILE, { start: CORD[0], length: CORD[1], gain: 0, loop: true });
    this.cord?.setGain(Math.min(0.5, this.speed * 0.45));
    this.wait -= step;
    const slat = Math.round(drop * this.slats);
    if (this.slat >= 0 && slat !== this.slat && this.wait <= 0) {
      this.play(SLAT, Math.min(0.75, 0.28 + this.speed * 0.4), 0.9 + Math.random() * 0.22);
      this.wait = TICK_GAP;
    }
    this.slat = slat;
    const atSill = drop > 0.985;
    if (atSill && !this.atSill && moved > 0) this.play(SILL, Math.min(0.6, 0.25 + this.speed * 0.25));
    this.atSill = atSill;
  }

  /** Let go, taken hold of, or gone from the page. */
  stop() {
    this.run?.fade(0.08);
    this.cord?.fade(0.12);
    this.run = this.cord = null;
    this.slat = -1;
    this.speed = 0;
  }
}
