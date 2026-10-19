import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../public/voice.js', import.meta.url), 'utf8');
function harness() {
  const players = [];
  const tracks = [{ stops: 0, stop() { this.stops++; } }];
  let grantPermission;
  const permission = new Promise(resolve => { grantPermission = () => resolve({ getTracks: () => tracks }); });
  class Player {
    constructor(url) { this.url = url; this.paused = false; players.push(this); }
    async play() { if (Player.blocked) { Player.blocked = false; throw new Error('Gesture required'); } }
    pause() { this.paused = true; }
  }
  class Recorder { static isTypeSupported() { return true; } }
  const window = { isSecureContext: true, MediaRecorder: Recorder, addEventListener() {}, removeEventListener() {} };
  const context = vm.createContext({ window, navigator: { mediaDevices: { getUserMedia: () => permission } }, MediaRecorder: Recorder, Audio: Player,
    URL: { createObjectURL: () => 'blob:test', revokeObjectURL() {} }, Blob, atob, Uint8Array, setTimeout, clearTimeout, setInterval, clearInterval, console });
  vm.runInContext(source, context);
  return { create: window.AcademyVoice.create, tracks, grantPermission, players, Player };
}
const audioResult = { audioBase64: Buffer.alloc(48).toString('base64'), mimeType: 'audio/wav' };

test('cancelled microphone permission request immediately releases the eventual stream', async () => {
  const app = harness();
  const controller = app.create({ request: async () => { throw new Error('Must not call provider'); } });
  const pending = controller.startRecording();
  assert.equal(controller.getState().state, 'permission');
  controller.cancelRecording();
  app.grantPermission();
  assert.equal(await pending, false);
  assert.equal(app.tracks[0].stops, 1);
  assert.equal(controller.getState().state, 'idle');
  controller.destroy();
});

test('a stale TTS response cannot play after navigating to another session', async () => {
  const app = harness();
  let context = { sessionId: 'one', view: 'session' };
  let complete;
  const controller = app.create({ request: () => new Promise(resolve => { complete = resolve; }), getContext: () => context });
  const pending = controller.speak('Are you calling about marketing?');
  context = { sessionId: 'two', view: 'session' };
  controller.stop();
  complete(audioResult);
  assert.equal(await pending, false);
  assert.equal(app.players.length, 0);
  controller.destroy();
});

test('blocked autoplay can be replayed with a click without another provider request', async () => {
  const app = harness();
  app.Player.blocked = true;
  let requests = 0;
  const controller = app.create({ request: async () => { requests++; return audioResult; } });
  assert.equal(await controller.speak('Send me an email.'), false);
  assert.equal(controller.getState().playbackBlocked, true);
  assert.equal(await controller.playLast(), true);
  assert.equal(controller.getState().state, 'playing');
  assert.equal(requests, 1);
  controller.destroy();
});
