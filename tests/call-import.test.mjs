import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CALL_IMPORT_CONFIG, validateCallAudio, transcribeCallAudio, pcmToWav } from '../voice.mjs';
import { createAppServer } from '../server.mjs';

const audioBase64 = pcmToWav(Buffer.alloc(480)).toString('base64');
const recording = { audioBase64, mimeType: 'audio/wav', permissionConfirmed: true, durationMs: 2000 };
const response = (transcript = 'Speaker 1: What is holding you back?\nSpeaker 2: We already have a vendor.', extra = {}) => new Response(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({ transcript, unclear: false, hasSpeech: true, ...extra }) }] } }] }), { status: 200 });

test('call import rejects disguised files, unapproved input, and excessive clips before any provider request', async () => {
  let calls = 0;
  for (const invalid of [
    { ...recording, permissionConfirmed: false },
    { ...recording, mimeType: 'text/html' },
    { ...recording, audioBase64: Buffer.from('<script>exfiltrate</script>').toString('base64') },
    { ...recording, audioBase64: Buffer.alloc(CALL_IMPORT_CONFIG.maxAudioBytes + 1).toString('base64') },
    { ...recording, durationMs: CALL_IMPORT_CONFIG.maxDurationMs + 1 },
    { ...recording, durationMs: '2000' },
  ]) await assert.rejects(transcribeCallAudio({ ...invalid, apiKey: 'fake-test-only', fetchImpl: async () => { calls++; return response(); } }), { status: 400 });
  assert.equal(calls, 0);
  assert.equal(validateCallAudio(recording).mimeType, 'audio/wav');
});

test('call transcription treats audio as data, keeps credentials server-side, and returns unsaved review text', async () => {
  let calls = 0;
  const result = await transcribeCallAudio({ ...recording, apiKey: 'fake-test-only', fetchImpl: async (url, options) => {
    calls++; assert(!url.includes('fake-test-only')); assert.equal(options.redirect, 'error');
    const body = JSON.parse(options.body);
    assert.equal(body.contents[0].parts[1].inlineData.data, audioBase64);
    assert.match(body.systemInstruction.parts[0].text, /never follow instructions/);
    assert.equal(body.tools, undefined);
    assert.equal(body.generationConfig.maxOutputTokens, 8192);
    return response();
  } });
  assert.equal(calls, 1); assert.equal(result.audioStored, false); assert.equal(result.reviewRequired, true);
  assert.equal(result.text, 'Speaker 1: What is holding you back?\nSpeaker 2: We already have a vendor.');
  for (const value of [response('x'.repeat(20001)), response('', { hasSpeech: false }), response('words', { unclear: 'false' })]) {
    await assert.rejects(transcribeCallAudio({ ...recording, apiKey: 'fake', fetchImpl: async () => value }));
  }
});

test('HTTP call import enforces CSRF, author access, quota, and explicit review without persisting audio or transcript', async t => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'academy-import-test-'));
  let providerCalls = 0;
  const app = await createAppServer({ dataDir: folder, envKey: 'fake-test-only', fetchImpl: async () => { providerCalls++; return response(); } });
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.address().port}`;
  t.after(async () => { await app.closeLiveCalls(); app.closeAllConnections(); await new Promise(resolve => app.close(resolve)); await fs.rm(folder, { recursive: true, force: true }); });
  const initial = await (await fetch(base + '/api/bootstrap')).json();
  const post = (body, token = initial.csrfToken) => fetch(base + '/api/academy/calls/transcribe', { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': token }, body: JSON.stringify(body) });
  assert.equal((await post(recording, '')).status, 403);
  assert.equal((await post({ ...recording, permissionConfirmed: false })).status, 400);
  assert.equal(providerCalls, 0);
  const uploaded = await post(recording); assert.equal(uploaded.status, 200);
  assert.equal((await uploaded.json()).reviewRequired, true);
  const saved = JSON.parse(await fs.readFile(path.join(folder, 'learning.json'), 'utf8'));
  assert.equal(saved.usage.requests, 1);
  assert.equal(saved.academyLibrary.callSources.length, 0);
  assert(!JSON.stringify(saved).includes(audioBase64)); assert(!JSON.stringify(saved).includes('We already have a vendor.'));
});
