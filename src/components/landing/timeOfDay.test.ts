import assert from 'node:assert/strict';
import test from 'node:test';
import { askedHour, lightAt, taipeiHour, type RoomTime } from './timeOfDay';

test('the light turns without a jump at any minute of the day', () => {
  const weights = (hour: number) => {
    const { from, to, mix } = lightAt(hour);
    const share: Record<RoomTime, number> = { day: 0, dusk: 0, night: 0 };
    share[from] += 1 - mix;
    share[to] += mix;
    return share;
  };
  for (let minute = 0; minute < 24 * 60; minute++) {
    const now = weights(minute / 60), next = weights(((minute + 1) % (24 * 60)) / 60);
    for (const time of ['day', 'dusk', 'night'] as const) {
      assert.ok(Math.abs(now[time] - next[time]) < 0.02, `${minute}: ${time} ${now[time]} -> ${next[time]}`);
    }
  }
  assert.deepEqual(lightAt(12), { from: 'day', to: 'day', mix: 0 });
  assert.deepEqual(lightAt(17), { from: 'day', to: 'dusk', mix: 0.5 });
  assert.deepEqual(lightAt(19), { from: 'dusk', to: 'night', mix: 0.5 });
  assert.deepEqual(lightAt(23.9), { from: 'night', to: 'night', mix: 0 });
});

test('the clock is Taipei time, whatever the time zone of the visitor', () => {
  assert.equal(taipeiHour(new Date('2026-12-31T17:30:00+08:00')), 17.5);
  assert.equal(taipeiHour(new Date('2026-07-01T08:15:00-04:00')), 20.25);
  assert.equal(taipeiHour(new Date('2026-12-31T16:00:00Z')), 0);
});

test('the address can hold the clock still', () => {
  assert.equal(askedHour('?time=17:30'), 17.5);
  assert.equal(askedHour('?time=dusk'), 18);
  for (const search of ['', '?time=25:00', '?time=9:75', '?time=soon']) assert.equal(askedHour(search), null);
});
