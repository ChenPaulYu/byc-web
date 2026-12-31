/** Generate compressed siblings for the configured WAV masters: 16-bit FLAC for the pads, which must
 * start on time, and AAC for the long loop, wrapped so that it still repeats without a click.
 * Normal builds need no FFmpeg.
 * The masters are 24-bit. Eight bits below hearing doubled the download, so the copies are dithered
 * to 16 and checked to stay within that step of the master.
 * Run npm run samples:encode after changing a master. Commit the verified FLAC files alongside it.
 * Configuration remains explicit: choose the .flac name to use the smaller asset.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const config = JSON.parse(readFileSync('public/mpc.config.json', 'utf8'));
const filenames = new Set([config.loop, ...Object.values(config.pads)]);
// Compare at full decoded precision so a future float/32-bit master cannot silently pass
// after both comparison inputs have been quantized down to FLAC's supported sample depth.
const pcm = file => execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-map', '0:a:0',
  '-f', 'f64le', '-acodec', 'pcm_f64le', 'pipe:1'], { maxBuffer: 64 * 1024 * 1024 });
const samples = file => { const raw = pcm(file); return new Float64Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)); };
let sourceBytes = 0, compressedBytes = 0;
const WRAP = 0.25; // seconds of the loop's own tail and head around it, see audio/samples.ts
const loopName = /\.loop-\d+\.\d+\.m4a$/i;
if (loopName.test(config.loop)) {
  filenames.delete(config.loop);
  assert.equal(path.basename(config.loop), config.loop, 'Sample filenames must stay inside public/samples');
  const master = path.join('public/samples', config.loop.replace(loopName, '.wav'));
  const [rate, channels] = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'a:0',
    '-show_entries', 'stream=sample_rate,channels', '-of', 'csv=p=0', master]).toString().trim().split(',').map(Number);
  const frames = samples(master).length / channels, wrap = Math.round(WRAP * rate);
  const name = `${path.basename(master, '.wav')}.loop-${(frames / rate).toFixed(6)}.m4a`;
  assert.equal(name, config.loop, `The master has changed: set "loop" in public/mpc.config.json to ${name}`);
  const output = path.join('public/samples', name);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', master, '-filter_complex',
    `[0:a]asplit=3[a][b][c];[a]atrim=start_sample=${frames - wrap},asetpts=N/SR/TB[tail];`
    + `[c]atrim=end_sample=${wrap},asetpts=N/SR/TB[head];[tail][b][head]concat=n=3:v=0:a=1`,
    '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', output]);
  sourceBytes += statSync(master).size;
  compressedBytes += statSync(output).size;
  console.log(`PASS wrapped loop: ${name} (${statSync(output).size} bytes)`);
}
for (const filename of filenames) {
  if (!/\.(wav|flac)$/i.test(filename)) continue;
  assert.equal(path.basename(filename), filename, 'Sample filenames must stay inside public/samples');
  const master = path.join('public/samples', filename.replace(/\.(wav|flac)$/i, '.wav'));
  const output = master.replace(/\.wav$/, '.flac');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', master, '-map', '0:a:0',
    '-af', 'aresample=osf=s16:dither_method=triangular_hp', '-sample_fmt', 's16',
    '-c:a', 'flac', '-compression_level', '12', output]);
  const before = samples(master), after = samples(output);
  assert.equal(after.length, before.length, `${filename}: the loop must keep its exact length`);
  const furthest = after.reduce((far, value, i) => Math.max(far, Math.abs(value - before[i])), 0);
  assert.ok(furthest < 4 / 32768, `${filename}: ${furthest} is more than 16-bit rounding`);
  sourceBytes += statSync(master).size;
  compressedBytes += statSync(output).size;
  console.log(`PASS 16-bit copy: ${path.basename(output)} (${statSync(output).size} bytes)`);
}
console.log(JSON.stringify({ sourceBytes, compressedBytes, savedPercent: (1 - compressedBytes / sourceBytes) * 100 }));
