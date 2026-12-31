/** How a lamp turned over changes the light on what has no picture for it (chair, ball, toys, blind).
 * Measured from the baked pictures. Used by roomPictures.ts. */
import type { RoomTime } from './timeOfDay';

export const LAMP_TINT: Record<RoomTime, Record<'desk' | 'globe', [number, number, number]>> = {
  day: { desk: [1.207, 1.164, 1.144], globe: [1.147, 1.118, 1.102] },
  dusk: { desk: [0.79, 0.833, 0.939], globe: [0.999, 1.033, 1.078] },
  night: { desk: [0.465, 0.593, 0.778], globe: [0.897, 0.973, 1.07] },
};
