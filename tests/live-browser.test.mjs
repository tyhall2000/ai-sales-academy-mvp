import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../public/live-call.js', import.meta.url), 'utf8');
const workletSource = await readFile(new URL('../public/live-audio-worklet.js', import.meta.url), 'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));

function harness({ pendingPermission = false, routing = true, routingDenied = false } = {}) {
  const tracks = [{ enabled: true, stops: 0, stop() { this.stops++; } }];
  const stream = { getTracks: () => tracks, getAudioTracks: () => tracks };
  let grantPermission; let constraints; let captureCount = 0;
  const permission = pendingPermission ? new Promise(resolve => { grantPermission = () => resolve(stream); }) : Promise.resolve(stream);
  const contexts = [];
  const sockets = [];
  const node = () => ({ connect() {}, disconnect() {} });
  class AudioContext {
    constructor() { this.sampleRate = 48000; this.currentTime = 1; this.destination = {}; this.players = []; this.closed = false; contexts.push(this); }
    async resume() {}
    async close() { this.closed = true; }
    createMediaStreamSource() { return node(); }
    createGain() { return { ...node(), gain: { value: 1 } }; }
    createScriptProcessor() { this.processor = node(); return this.processor; }
    createBuffer(channels, length, rate) { const samples = new Float32Array(length); return { duration: length / rate, getChannelData: () => samples }; }
    createBufferSource() { const player = { ...node(), stop() { this.stopped = true; }, start(at) { this.startedAt = at; } }; this.players.push(player); return player; }
  }
  if (routing) AudioContext.prototype.setSinkId = async function(id) { this.sinkId = id; if (routingDenied) throw new Error('The selected speaker could not be used.'); };
  class WebSocket {
    constructor(url) { this.url = url; this.readyState = 1; this.bufferedAmount = 0; this.messages = []; sockets.push(this); }
    send(data) { this.messages.push(JSON.parse(data)); }
    close() { this.readyState = 3; this.closed = true; }
    receive(data) { this.onmessage?.({ data: JSON.stringify(data) }); }
  }
  let task = 0;
  const window = { isSecureContext: true, AudioContext, WebSocket, addEventListener() {}, removeEventListener() {} };
  const context = vm.createContext({ window, navigator: { mediaDevices: { getUserMedia: value => { captureCount++; constraints = value; return permission; } } }, WebSocket, location: { origin: 'http://127.0.0.1:4317', protocol: 'http:' }, URL,
    Uint8Array, Float32Array, ArrayBuffer, DataView, btoa, atob,
    setInterval: () => ++task, clearInterval() {}, setTimeout: () => ++task, clearTimeout() {} });
  vm.runInContext(source, context);
  return { create: window.AcademyLiveCall.create, tracks, contexts, sockets, grantPermission, getConstraints: () => constraints, getCaptureCount: () => captureCount };
}
function feedMic(audioContext, value = 0.3) {
  for (let i = 0; i < 3; i++) audioContext.processor.onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(2048).fill(value) }, outputBuffer: { getChannelData: () => new Float32Array(2048) } });
}
const ticket = { websocketPath: '/api/live?ticket=short-lived-test', config: { inputSampleRate: 16000, outputSampleRate: 24000, maxCallSeconds: 300 } };

test('live call streams real PCM automatically after ready and mute ends microphone input', async () => {
  const app = harness(); let ended;
  const client = app.create({ request: async (path) => { assert.equal(path, '/api/sessions/demo/live'); return ticket; }, onEnded: result => { ended = result; } });
  const pending = client.start('demo'); await flush();
  assert.equal(app.sockets.length, 1);
  assert.equal(app.sockets[0].url, 'ws://127.0.0.1:4317/api/live?ticket=short-lived-test');
  feedMic(app.contexts[0]);
  assert.equal(app.sockets[0].messages.length, 0, 'no audio before the provider is ready');
  app.sockets[0].receive({ type: 'ready' }); assert.equal(await pending, true);
  feedMic(app.contexts[0]);
  const recorded = app.sockets[0].messages.filter(item => item.type === 'audio');
  assert.ok(recorded.length > 0);
  assert.equal(recorded[0].mimeType, 'audio/pcm;rate=16000');
  assert.equal(Buffer.from(recorded[0].data, 'base64').length, 3200);
  assert.equal(client.mute(true), true);
  assert.equal(app.tracks[0].enabled, false);
  assert.equal(app.sockets[0].messages.at(-1).type, 'audioEnd');
  const before = app.sockets[0].messages.length; feedMic(app.contexts[0]); assert.equal(app.sockets[0].messages.length, before);
  client.mute(false); feedMic(app.contexts[0]); assert.ok(app.sockets[0].messages.length > before);
  client.hangup(); app.sockets[0].receive({ type: 'ended', session: { id: 'demo', transcript: [] } });
  assert.equal(ended.session.id, 'demo'); assert.equal(app.tracks[0].stops > 0, true); assert.equal(app.contexts[0].closed, true); assert.equal(client.getState().active, false);
});

test('buyer audio queues continuously and user interruption clears every queued source', async () => {
  const app = harness(); const transcripts = [];
  const client = app.create({ request: async () => ticket, onTranscript: value => transcripts.push(value) });
  const pending = client.start('demo'); await flush(); app.sockets[0].receive({ type: 'ready' }); await pending;
  const data = Buffer.alloc(4800).toString('base64');
  app.sockets[0].receive({ type: 'audio', data, mimeType: 'audio/pcm;rate=24000' });
  app.sockets[0].receive({ type: 'audio', data, mimeType: 'audio/pcm;rate=24000' });
  assert.equal(client.getState().state, 'speaking');
  assert.ok(app.contexts[0].players[1].startedAt > app.contexts[0].players[0].startedAt);
  app.sockets[0].receive({ type: 'inputTranscript', text: 'May I ask a quick question?', turnId: 'learner-1', final: true });
  assert.equal(transcripts[0].role, 'learner'); assert.equal(transcripts[0].final, true);
  app.sockets[0].receive({ type: 'interrupted' });
  assert.equal(app.contexts[0].players.every(item => item.stopped), true);
  assert.equal(client.getState().state, 'listening');
  client.destroy();
});

test('cancelled pending microphone permission cannot leave an open stream or start a call', async () => {
  const app = harness({ pendingPermission: true }); let requests = 0;
  const client = app.create({ request: async () => { requests++; return ticket; } });
  const pending = client.start('demo'); client.hangup(); app.grantPermission();
  assert.equal(await pending, false); assert.equal(requests, 0); assert.equal(app.tracks[0].stops, 1); assert.equal(app.contexts[0].closed, true);
  client.destroy();
});

test('a provider error closes microphone and audio once, without retrying or fallback', async () => {
  const app = harness(); let requests = 0; const errors = []; const ended = [];
  const client = app.create({ request: async () => { requests++; return ticket; }, onError: error => errors.push(error), onEnded: value => ended.push(value) });
  const pending = client.start('demo'); await flush(); app.sockets[0].receive({ type: 'ready' }); await pending;
  app.sockets[0].receive({ type: 'error', code: 'LIVE_BUSY', message: 'Google is busy. Try again shortly.' });
  assert.equal(errors[0].code, 'LIVE_BUSY'); assert.equal(ended.length, 1); assert.equal(requests, 1);
  assert.equal(app.contexts[0].closed, true); assert.equal(app.tracks[0].stops > 0, true); assert.equal(client.getState().state, 'error');
  client.destroy();
});

test('audio worklet downsamples microphone audio into little-endian PCM chunks', () => {
  let Processor; const messages = [];
  class Base { constructor() { this.port = { postMessage: message => messages.push(message) }; } }
  const context = vm.createContext({ AudioWorkletProcessor: Base, sampleRate: 48000, Float32Array, ArrayBuffer, DataView, registerProcessor(name, value) { assert.equal(name, 'academy-pcm-capture'); Processor = value; } });
  vm.runInContext(workletSource, context); const processor = new Processor();
  for (let i = 0; i < 40; i++) {
    const output = new Float32Array(128).fill(1);
    processor.process([[new Float32Array(128).fill(0.5)]], [[output]]);
    assert.equal(output[0], 0, 'microphone output never feeds back into the speakers');
  }
  assert.equal(messages.length, 1); assert.equal(messages[0].buffer.byteLength, 3200);
  assert.equal(new DataView(messages[0].buffer).getInt16(0, true), 16383);
});


test('live call honors the microphone and speaker selected during sound check', async () => {
  const app = harness(); const client = app.create({ request: async () => ticket });
  const pending = client.start('demo', { inputDeviceId: 'desk-mic', outputDeviceId: 'headphones' }); await flush();
  assert.equal(app.getConstraints().audio.deviceId.exact, 'desk-mic'); assert.equal(app.contexts[0].sinkId, 'headphones');
  app.sockets[0].receive({ type: 'ready' }); assert.equal(await pending, true); client.destroy();
});

test('a selected speaker that cannot be routed fails before microphone capture or a provider request', async () => {
  for (const options of [{ routing: false }, { routingDenied: true }]) {
    const app = harness(options); let requests = 0;
    const client = app.create({ request: async () => { requests++; return ticket; } });
    assert.equal(await client.start('demo', { outputDeviceId: 'headphones' }), false);
    assert.equal(app.getCaptureCount(), 0); assert.equal(requests, 0); assert.equal(app.contexts[0].closed, true); assert.equal(client.getState().state, 'error'); client.destroy();
  }
});
