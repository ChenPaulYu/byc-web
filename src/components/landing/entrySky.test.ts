import assert from 'node:assert/strict';
import test from 'node:test';
import { roomTime, skyAt } from './entrySky';

test('every hour has the sky of its part of the day', () => {
  const names = Array.from({ length: 24 }, (_, hour) => skyAt(hour).name);
  assert.deepEqual([names[4], names[5], names[8], names[16], names[19], names[0]],
    ['night', 'morning', 'day', 'dusk', 'night', 'night']);
  assert.deepEqual([4, 5, 8, 16, 19].map(hour => roomTime(skyAt(hour))), ['night', 'day', 'day', 'dusk', 'night']);
});

test('text stays readable on every part of every sky', () => {
  const channel = (v: number) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  const luminance = (rgb: number[]) => 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
  const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  for (const hour of [6, 12, 17, 22]) {
    const { name, stops, ink } = skyAt(hour);
    for (const stop of stops) {
      // The faintest text used on it: neutral-700, or white at 90%.
      const back = rgb(stop), text = ink === 'dark' ? [64, 64, 64] : back.map(c => 255 * 0.9 + c * 0.1);
      const [a, b] = [luminance(text), luminance(back)].sort((x, y) => y - x);
      assert.ok((a + 0.05) / (b + 0.05) >= 4.5, `${name} ${stop}: ${((a + 0.05) / (b + 0.05)).toFixed(2)}`);
    }
  }
});
