/** Shared muted browser launch for local regression probes.
 * CHROME_ARGS adds switches, e.g. "--use-gl=angle --use-angle=gl-egl --ignore-gpu-blocklist" to use
 * the machine's GPU: software rendering takes about 20 s to draw the room for the first time.
 */
import { chromium } from 'playwright';

export const launchBrowser = () => chromium.launch({
  executablePath: process.env.CHROME_PATH,
  args: ['--mute-audio', ...(process.env.CHROME_ARGS?.split(' ') ?? [])],
});
