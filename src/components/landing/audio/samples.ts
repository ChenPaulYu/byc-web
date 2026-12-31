/**
 * Fetches and decodes a sample by filename, cached so repeated triggers of the same pad never
 * refetch or redecode. FLAC samples can fall back to same-name WAV masters if loading
 * or decoding fails. Does not own the config fetch or the `/samples/<filename>` contract's
 * meaning — it just resolves a filename to a decoded buffer. `mpc.config.json` and the mapping
 * from pad key to filename stay owned by the React hook layer.
 */

/**
 * A lossy codec adds silence at both ends, which would click in a loop. `encode-samples.mjs` wraps
 * such a loop in its own tail and head and writes its true length into the name; playing that many
 * seconds from the middle is seamless whatever the decoder adds.
 */
const WRAPPED = /\.loop-(\d+\.\d+)\.m4a$/i;

/** The stretch of a decoded file to repeat, or null for all of it. */
export function loopRegion(filename: string, buffer: { duration: number }): { start: number; end: number } | null {
  const length = Number(WRAPPED.exec(filename)?.[1]);
  // The WAV master that stands in for an undecodable file has no wrapping to skip.
  if (!length || buffer.duration < length + 0.1) return null;
  const start = (buffer.duration - length) / 2;
  return { start, end: start + length };
}

/** The WAV master behind a compressed file, if there is one. */
const master = (filename: string): string | null => {
  const name = filename.replace(WRAPPED, '.wav').replace(/\.flac$/i, '.wav');
  return name === filename ? null : name;
};

const cache = new Map<string, Promise<AudioBuffer>>();

export async function fetchAudio(ctx: BaseAudioContext, url: string): Promise<AudioBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load audio sample: ${response.status}`);
  return ctx.decodeAudioData(await response.arrayBuffer());
}

/** Loads and decodes `/samples/<filename>`, reusing an in-flight or completed decode if one is
 * already cached. A failed load is evicted from the cache so a retry (e.g. after the network
 * comes back) isn't stuck replaying the same rejected promise. */
export function loadSample(ctx: BaseAudioContext, filename: string): Promise<AudioBuffer> {
  const cached = cache.get(filename);
  if (cached) return cached;

  const decode = (name: string) => fetchAudio(ctx, `/samples/${name}`);
  const pending = decode(filename).catch(error => {
    const original = master(filename);
    if (!original) throw error;
    return decode(original);
  });

  pending.catch(() => cache.delete(filename));
  cache.set(filename, pending);
  return pending;
}
