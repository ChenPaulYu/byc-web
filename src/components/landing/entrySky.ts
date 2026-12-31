/**
 * The time of day on the homepage, by the visitor's own clock: the sky behind the entry screen,
 * and which of the three baked rooms waits behind it. `?time=day|dusk|night` shows another hour.
 * Plain CSS on purpose: this is the first paint, before any picture or three.js.
 * Used by welcome.tsx, fallback.tsx and LandingScene.tsx.
 */
export type RoomTime = 'day' | 'dusk' | 'night';

export interface EntrySky {
  name: 'morning' | 'day' | 'dusk' | 'night';
  /** Top to bottom. Text sits anywhere on it, so every stop must carry the ink. */
  stops: [string, string, string];
  ink: 'dark' | 'light';
}

const SKIES: Record<EntrySky['name'], EntrySky> = {
  morning: { name: 'morning', stops: ['#a9c6e3', '#f0d9cd', '#fbeadb'], ink: 'dark' },
  day: { name: 'day', stops: ['#8dbce6', '#c4def1', '#eef5f8'], ink: 'dark' },
  dusk: { name: 'dusk', stops: ['#35467f', '#7d5b8b', '#a3505a'], ink: 'light' },
  night: { name: 'night', stops: ['#1c3160', '#2d4a80', '#4a6496'], ink: 'light' },
};

export function skyAt(hour: number): EntrySky {
  if (hour >= 5 && hour < 8) return SKIES.morning;
  if (hour >= 8 && hour < 16) return SKIES.day;
  if (hour >= 16 && hour < 19) return SKIES.dusk;
  return SKIES.night;
}

export const roomTime = ({ name }: EntrySky): RoomTime => name === 'morning' ? 'day' : name;

export const skyNow = (): EntrySky => {
  const asked = new URLSearchParams(window.location.search).get('time');
  return asked === 'day' || asked === 'dusk' || asked === 'night' ? SKIES[asked] : skyAt(new Date().getHours());
};
export const skyBackground = ({ stops: [top, middle, bottom] }: EntrySky) =>
  `linear-gradient(to bottom, ${top}, ${middle} 60%, ${bottom})`;

export const INK = {
  dark: {
    title: 'text-neutral-900',
    sub: 'text-neutral-700',
    link: 'text-neutral-800 hover:text-blue-700 focus-visible:ring-blue-700',
    button: 'border-neutral-900/40 text-neutral-800 hover:border-neutral-900 hover:text-neutral-900 focus-visible:ring-blue-700',
  },
  light: {
    title: 'text-white',
    sub: 'text-white/90',
    link: 'text-white hover:text-[#ffd9b0] focus-visible:ring-[#ffd9b0]',
    button: 'border-white/50 text-white hover:border-white focus-visible:ring-[#ffd9b0]',
  },
} as const;
