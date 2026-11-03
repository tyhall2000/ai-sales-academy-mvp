import test from 'node:test';
import assert from 'node:assert/strict';
import { VOICE_CONFIG, VoiceError, transcribeAudio, synthesizeSpeech, pcmToWav } from '../voice.mjs';

const recording = Buffer.alloc(200, 1).toString('base64');
const jsonResponse = data => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
const asrResult = text => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({ transcript: text, unclear: false, hasSpeech: true }) }] } }] });

test('audio transcription keeps key server-side, requests verbatim speech, and requires review', async () => {
  let calls = 0;
  const result = await transcribeAudio({ apiKey: 'fake-key-for-test', audioBase64: recording, mimeType: 'audio/webm;codecs=opus', durationMs: 2000,
    fetchImpl: async (url, options) => {
      calls++;
      assert.match(url, /gemini-flash-lite-latest:generateContent$/);
      assert.ok(!url.includes('fake-key'));
      assert.equal(options.headers['x-goog-api-key'], 'fake-key-for-test');
      assert.equal(options.redirect, 'error');
      const body = JSON.parse(options.body);
      assert.equal(body.contents[0].parts[1].inlineData.mimeType, 'audio/webm');
      assert.equal(body.contents[0].parts[1].inlineData.data, recording);
      assert.match(body.systemInstruction.parts[0].text, /never improve/);
      return jsonResponse(asrResult('What happens to inquiries after business hours?'));
    },
  });
  assert.equal(calls, 1);
  assert.equal(result.text, 'What happens to inquiries after business hours?');
  assert.equal(result.reviewRequired, true);
  assert.ok(!JSON.stringify(result).includes('fake-key'));
});

test('voice rejects invalid, oversized, and overlong input before a provider request', async () => {
  let calls = 0;
  const fetchImpl = async () => { calls++; throw new Error('Unexpected request'); };
  for (const input of [
    { audioBase64: recording, mimeType: 'text/html' },
    { audioBase64: '<script>', mimeType: 'audio/wav' },
    { audioBase64: recording, mimeType: 'audio/wav', durationMs: 100000 },
    { audioBase64: Buffer.alloc(VOICE_CONFIG.maxAudioBytes + 1).toString('base64'), mimeType: 'audio/wav' },
  ]) await assert.rejects(transcribeAudio({ apiKey: 'fake', ...input, fetchImpl }), VoiceError);
  await assert.rejects(synthesizeSpeech({ apiKey: 'fake', text: 'x'.repeat(1601), fetchImpl }), VoiceError);
  await assert.rejects(synthesizeSpeech({ apiKey: 'fake', text: 'hello', voice: 'unknown', fetchImpl }), VoiceError);
  await assert.rejects(synthesizeSpeech({ apiKey: 'fake', text: 'hello', model: 'paid-unlisted-model', fetchImpl }), VoiceError);
  assert.equal(calls, 0);
});

test('transcription rejects no-speech and malformed responses without inventing a reply', async () => {
  for (const data of [
    { candidates: [{ content: { parts: [{ text: '{}' }] } }] },
    { candidates: [{ content: { parts: [{ text: '{"transcript":"","unclear":false,"hasSpeech":false}' }] } }] },
    { candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{}' }] } }] },
  ]) await assert.rejects(transcribeAudio({ apiKey: 'fake', audioBase64: recording, mimeType: 'audio/wav', fetchImpl: async () => jsonResponse(data) }), VoiceError);
});

test('legacy Google speech PCM is wrapped in a valid WAV and never uses browser speech synthesis', async () => {
  let calls = 0;
  const pcm = Buffer.alloc(48000, 0);
  const result = await synthesizeSpeech({ apiKey: 'fake', text: 'I already work with an agency.', voice: 'Kore', fetchImpl: async (url, options) => {
    calls++;
    assert.match(url, /gemini-2.5-flash-preview-tts:generateContent$/);
    const body = JSON.parse(options.body);
    assert.deepEqual(body.generationConfig.responseModalities, ['AUDIO']);
    assert.equal(body.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, 'Kore');
    return jsonResponse({ candidates: [{ finishReason: 'STOP', content: { parts: [{ inlineData: { mimeType: 'audio/L16;codec=pcm;rate=24000', data: pcm.toString('base64') } }] } }] });
  } });
  const wav = Buffer.from(result.audioBase64, 'base64');
  assert.equal(calls, 1);
  assert.equal(result.mimeType, 'audio/wav');
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.toString('ascii', 8, 12), 'WAVE');
  assert.equal(wav.readUInt32LE(24), 24000);
  assert.equal(wav.readUInt32LE(40), pcm.length);
  assert.equal(wav.length, pcm.length + 44);
});

test('modern Google speech uses documented interactions API and WAV result', async () => {
  const wav = pcmToWav(Buffer.alloc(100));
  const result = await synthesizeSpeech({ apiKey: 'fake', text: 'What do you mean by follow-up?', model: 'gemini-3.8-flash-lite-tts', fetchImpl: async (url, options) => {
    assert.match(url, /v1beta\/interactions$/);
    const body = JSON.parse(options.body);
    assert.equal(body.model, 'gemini-3.8-flash-lite-tts');
    assert.equal(body.input[0].content[0].text, 'What do you mean by follow-up?');
    assert.equal(body.response_format.mime_type, 'audio/wav');
    return jsonResponse({ steps: [{ type: 'model_output', content: [{ type: 'audio', mime_type: 'audio/wav', data: wav.toString('base64') }] }] });
  } });
  assert.equal(result.audioBase64, wav.toString('base64'));
});

test('voice quota and permission errors remain explicit and never retry or fall back', async () => {
  let calls = 0;
  await assert.rejects(synthesizeSpeech({ apiKey: 'fake', text: 'Hello.', fetchImpl: async () => {
    calls++; return new Response(JSON.stringify({ error: { message: 'provider internals should not leak' } }), { status: 429 });
  } }), error => error.code === 'VOICE_QUOTA' && error.status === 429 && !error.message.includes('provider internals'));
  assert.equal(calls, 1);
  await assert.rejects(synthesizeSpeech({ apiKey: 'fake', text: 'Hello.', fetchImpl: async () => new Response('{}', { status: 403 }) }), error => error.code === 'VOICE_UNAVAILABLE');
  await assert.rejects(transcribeAudio({ apiKey: 'fake', audioBase64: recording, mimeType: 'audio/wav', fetchImpl: async () => {
    calls++; return new Response('{"error":{"message":"high demand"}}', { status: 503 });
  } }), error => error.code === 'VOICE_BUSY' && error.status === 503 && /high demand/.test(error.message));
  assert.equal(calls, 2, 'a busy response makes one attempt and does not retry or fall back');
});

test('voice errors discard upstream bodies and successful streamed output stays bounded', async () => {
  let parsed = false, discarded = false;
  await assert.rejects(synthesizeSpeech({ apiKey: 'fake', text: 'Hello.', fetchImpl: async (_url, options) => {
    assert.equal(options.redirect, 'error');
    return { ok: false, status: 403, body: { cancel: async () => { discarded = true; } }, json: async () => { parsed = true; throw Error('private upstream detail'); } };
  } }), { code: 'VOICE_UNAVAILABLE' });
  assert.equal(discarded, true); assert.equal(parsed, false);
  let canceled = false;
  const body = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(12 * 1024 * 1024 + 1)); }, cancel() { canceled = true; } });
  await assert.rejects(synthesizeSpeech({ apiKey: 'fake', text: 'Hello.', fetchImpl: async () => new Response(body) }), { code: 'VOICE_RESPONSE_TOO_LARGE' });
  assert.equal(canceled, true);
});
