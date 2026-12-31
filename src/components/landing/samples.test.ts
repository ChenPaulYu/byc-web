import assert from 'node:assert/strict';
import test from 'node:test';
import { loadSample, loopRegion } from './audio/samples';

test('unsupported FLAC falls back to its WAV master and shares one in-flight decode', async t => {
  const requests: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    requests.push(url);
    return new Response(new Uint8Array([url.endsWith('.flac') ? 1 : 2]));
  });
  const decoded = {} as AudioBuffer;
  const ctx = { decodeAudioData: async (bytes: ArrayBuffer) => {
    if (new Uint8Array(bytes)[0] === 1) throw new Error('Unsupported codec');
    return decoded;
  } } as BaseAudioContext;
  const first = loadSample(ctx, 'codec-fallback.flac');
  const second = loadSample(ctx, 'codec-fallback.flac');
  assert.equal(first, second);
  assert.equal(await first, decoded);
  assert.deepEqual(requests, ['/samples/codec-fallback.flac', '/samples/codec-fallback.wav']);
});

test('failed requests are not decoded and can be retried after recovery', async t => {
  let online = false, decodes = 0;
  t.mock.method(globalThis, 'fetch', async () => new Response('sample', { status: online ? 200 : 404 }));
  const ctx = { decodeAudioData: async () => { decodes++; return {} as AudioBuffer; } } as unknown as BaseAudioContext;
  await assert.rejects(loadSample(ctx, 'network-retry.wav'));
  assert.equal(decodes, 0);
  online = true;
  await loadSample(ctx, 'network-retry.wav');
  assert.equal(decodes, 1);
});

test('a wrapped loop repeats its own length and falls back to the whole WAV master', async t => {
  const name = 'song.loop-12.500000.m4a';
  assert.deepEqual(loopRegion(name, { duration: 13 }), { start: 0.25, end: 12.75 });
  assert.equal(loopRegion(name, { duration: 12.5 }), null); // the master itself was decoded
  assert.equal(loopRegion('song.flac', { duration: 13 }), null);
  const requests: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => { requests.push(url); return new Response(new Uint8Array([url.endsWith('.m4a') ? 1 : 2])); });
  const ctx = { decodeAudioData: async (bytes: ArrayBuffer) => {
    if (new Uint8Array(bytes)[0] === 1) throw new Error('Unsupported codec');
    return {} as AudioBuffer;
  } } as BaseAudioContext;
  await loadSample(ctx, name);
  assert.deepEqual(requests, [`/samples/${name}`, '/samples/song.wav']);
});
