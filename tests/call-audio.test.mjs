import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { validateCallAudio, CALL_IMPORT_CONFIG } from '../voice.mjs';

// The browser splitter is a plain script; run it in an isolated context with only btoa available.
const context = { btoa: value => Buffer.from(value, 'binary').toString('base64') };
vm.runInNewContext(fs.readFileSync(new URL('../public/call-audio.js', import.meta.url), 'utf8'), context);
const audio = context.AcademyCallAudio;

test('recordings are mixed to mono 8 kHz phone-quality audio', () => {
  const left = new Float32Array(48000).fill(0.5), right = new Float32Array(48000).fill(-0.5);
  const mono = audio.toPhoneQuality([left, right], 48000);
  assert.equal(mono.length, 8000);
  assert.ok(mono.every(value => Math.abs(value) < 1e-6), 'Opposite channels average to silence.');
  assert.equal(audio.toPhoneQuality([new Float32Array(16000).fill(0.25)], 16000)[100], 0.25);
});

test('long recordings split into parts under the upload limits, cut at a quiet moment', () => {
  const rate = audio.RATE, seconds = 20 * 60, samples = new Float32Array(rate * seconds);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.sin(i / 3) * 0.6;
  const quietAt = 160 * rate; samples.fill(0, quietAt, quietAt + rate); // one second of silence before the first limit
  const bounds = audio.partBounds(samples);
  assert.equal(bounds[0][0], 0); assert.equal(bounds.at(-1)[1], samples.length);
  for (let i = 1; i < bounds.length; i++) assert.equal(bounds[i][0], bounds[i - 1][1], 'Parts are contiguous, so no audio is lost.');
  for (const [start, end] of bounds) assert.ok((end - start) / rate <= audio.LIMITS.partSeconds);
  assert.ok(bounds[0][1] >= quietAt && bounds[0][1] <= quietAt + rate, 'The first cut falls in the silent second.');
  const longest = Math.max(...bounds.map(([start, end]) => end - start));
  const wav = audio.wavBytes(samples.subarray(0, longest));
  assert.ok(wav.length <= CALL_IMPORT_CONFIG.maxAudioBytes, 'Each part fits the transcription upload limit.');
  const checked = validateCallAudio({ audioBase64: Buffer.from(wav).toString('base64'), mimeType: 'audio/wav', durationMs: Math.round((longest / rate) * 1000), permissionConfirmed: true });
  assert.equal(checked.mimeType, 'audio/wav');
  assert.equal(audio.partBounds(new Float32Array(rate * 60)).length, 1, 'A short recording is one part.');
});
