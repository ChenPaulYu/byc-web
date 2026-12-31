/**
 * The homepage's clock, in Taipei wherever the visitor is: it is a room there, with a Taipei street
 * outside. It says which baked light the room stands in, and how far it has turned to the next.
 *
 * The room exists in three lights. In between, two of them are blended, so nobody meets a different
 * room a minute later. Dawn passes through the dusk pictures: low sun on the same window.
 * `?time=17:30` holds the clock still, as do `?time=day`, `dusk` and `night`.
 * Used by entrySky.ts and LandingScene.tsx. No three.js: the entry screen reads this too.
 */
export type RoomTime = 'day' | 'dusk' | 'night';

/** `from` turning into `to`; `mix` is 0 when the room stands wholly in `from`. */
export interface RoomLight { from: RoomTime; to: RoomTime; mix: number }

/** Hour by hour, the light reached by then. Equal neighbours mean it stays. */
const DAY: [number, RoomTime][] = [
  [0, 'night'], [5, 'night'], [6, 'dusk'], [7, 'day'], [16, 'day'], [18, 'dusk'], [20, 'night'], [24, 'night'],
];

export function lightAt(hour: number): RoomLight {
  const next = Math.max(1, DAY.findIndex(([at]) => at > hour));
  const [start, from] = DAY[next - 1], [end, to] = DAY[next];
  if (from === to) return { from, to: from, mix: 0 };
  return { from, to, mix: (hour - start) / (end - start) };
}

const NAMED: Record<string, number> = { day: 12, dusk: 18, night: 22 };

/** The hour asked for in the address, or null to follow the clock. */
export function askedHour(search: string): number | null {
  const asked = new URLSearchParams(search).get('time') ?? '';
  if (asked in NAMED) return NAMED[asked];
  const [, hours, minutes] = /^(\d{1,2}):(\d{2})$/.exec(asked) ?? [];
  return hours && +hours < 24 && +minutes < 60 ? +hours + +minutes / 60 : null;
}

/** Taiwan keeps UTC+8 all year. */
export function taipeiHour(now: Date): number {
  return (now.getUTCHours() + 8) % 24 + now.getUTCMinutes() / 60;
}

export const hourNow = () => askedHour(window.location.search) ?? taipeiHour(new Date());
