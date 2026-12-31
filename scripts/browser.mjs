/** Shared muted browser launch for local regression probes.
 * CHROME_ARGS adds switches, e.g. "--use-gl=angle --use-angle=vulkan --enable-features=Vulkan
 * --ignore-gpu-blocklist" to use the machine's GPU. (gl-egl drops shapes from screenshots on NVIDIA,
 * in every version of the scene.) Software rendering takes about 20 s to draw the room for the first time.
 */
import { chromium } from 'playwright';

export const launchBrowser = () => chromium.launch({
  executablePath: process.env.CHROME_PATH,
  args: ['--mute-audio', ...(process.env.CHROME_ARGS?.split(' ') ?? [])],
});
