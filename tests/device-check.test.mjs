import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../public/device-check.js', import.meta.url), 'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));

function harness({ denied = false, pending = false, routing = true, routingDenied = false } = {}) {
  const elements = new Map(); const listeners = {};
  const element = key => ({ dataset: { device: key }, value: '', textContent: '', disabled: false, options: [], children: [], replaceChildren(...nodes) { this.options = nodes; this.children = nodes; }, append(node) { this.options.push(node); }, closest() { return this; } });
  const container = { classList: { add() {} }, set innerHTML(value) { for (const match of value.matchAll(/data-device="([^"]+)"/g)) elements.set(match[1], element(match[1])); }, querySelector(selector) { return elements.get(selector.match(/"([^"]+)"/)?.[1]); }, addEventListener(name, handler) { listeners[name] = handler; }, removeEventListener(name) { delete listeners[name]; } };
  const tracks = [{ stops: 0, stop() { this.stops++; } }]; const stream = { getTracks: () => tracks };
  let resolvePermission; let captures = 0; let constraints; let signals = 128; const contexts = []; let networkCalls = 0;
  const media = { async getUserMedia(value) { captures++; constraints = value; if (denied) throw Object.assign(new Error('denied'), { name: 'NotAllowedError' }); return pending ? new Promise(resolve => { resolvePermission = () => resolve(stream); }) : stream; }, async enumerateDevices() { return [{ kind: 'audioinput', deviceId: 'mic-1', label: 'Desk microphone' }, { kind: 'audiooutput', deviceId: 'speaker-1', label: 'Headphones' }]; }, addEventListener() {}, removeEventListener() {} };
  const node = () => ({ connect() {}, disconnect() {} });
  class AudioContext {
    constructor() { this.state = 'running'; this.currentTime = 1; this.destination = {}; this.closed = false; this.routes = []; contexts.push(this); }
    async resume() {}
    async close() { this.closed = true; }
    createMediaStreamSource() { return node(); }
    createAnalyser() { return { ...node(), fftSize: 256, getByteTimeDomainData(array) { array.fill(signals); } }; }
    createOscillator() { this.oscillator = { ...node(), frequency: { value: 0 }, start() { this.started = true; }, stop(at) { this.stoppedAt = at; } }; return this.oscillator; }
    createGain() { return { ...node(), gain: { setValueAtTime() {}, linearRampToValueAtTime() {} } }; }
  }
  if (routing) AudioContext.prototype.setSinkId = async function(id) { this.routes.push(id); if (routingDenied) throw new Error('Speaker routing was not allowed.'); };
  let taskId = 0; const tasks = new Map();
  const setTask = (fn, ms, interval = false) => { const id = ++taskId; tasks.set(id, { fn, ms, interval }); return id; };
  const window = { AudioContext, navigator: { mediaDevices: media }, isSecureContext: true, addEventListener() {}, removeEventListener() {} };
  const sandbox = vm.createContext({ window, document: { createElement: () => element('option') }, Uint8Array, setTimeout: (fn, ms) => setTask(fn, ms), clearTimeout: id => tasks.delete(id), setInterval: (fn, ms) => setTask(fn, ms, true), clearInterval: id => tasks.delete(id), fetch: () => { networkCalls++; throw new Error('No network is allowed in a device check'); } });
  vm.runInContext(source, sandbox);
  let context = { view: 'practice' }; const states = [];
  const client = window.AcademyDeviceCheck.create({ container, getContext: () => context, onChange: state => states.push(state) });
  return { client, elements, tracks, contexts, states, captureCount: () => captures, networkCount: () => networkCalls, getConstraints: () => constraints, grant: () => resolvePermission(), changeContext: () => { context = { view: 'history' }; }, signal: value => { signals = value; }, click: name => listeners.click({ target: elements.get(name) }), select: (name, value) => { elements.get(name).value = value; listeners.change({ target: elements.get(name) }); }, run(ms) { for (const [id, task] of [...tasks]) if (task.ms === ms && tasks.has(id)) { if (!task.interval) tasks.delete(id); task.fn(); } }, tasks };
}

test('device checks never request microphone or network on mount and permission denial stays explicit', async () => {
  const app = harness({ denied: true }); assert.equal(app.captureCount(), 0); assert.equal(app.contexts.length, 0);
  app.click('mic'); await flush();
  assert.equal(app.captureCount(), 1); assert.equal(app.client.getState().mic, 'error'); assert.match(app.elements.get('mic-status').textContent, /not allowed/); assert.equal(app.contexts[0].closed, true); assert.equal(app.networkCount(), 0);
  app.client.destroy();
});

test('stopping a pending permission request closes late microphone tracks without sampling', async () => {
  const app = harness({ pending: true }); app.click('mic'); app.client.stop(); app.grant(); await flush();
  assert.equal(app.tracks[0].stops, 1); assert.equal(app.contexts[0].closed, true); assert.notEqual(app.client.getState().mic, 'checking'); assert.equal(app.networkCount(), 0);
  app.client.destroy();
});

test('microphone detects actual input and releases capture after ten seconds; silence is not a pass', async () => {
  const quiet = harness(); quiet.click('mic'); await flush(); quiet.run(100); quiet.run(10000);
  assert.equal(quiet.client.getState().mic, 'quiet'); assert.equal(quiet.client.getState().inputDetected, false); assert.equal(quiet.tracks[0].stops, 1); quiet.client.destroy();
  const app = harness(); app.click('mic'); await flush(); app.signal(150); app.run(100); app.run(10000);
  assert.equal(app.client.getState().mic, 'detected'); assert.equal(app.client.getState().inputDetected, true); assert.equal(app.tracks[0].stops, 1); assert.equal(app.contexts[0].closed, true); assert.equal(app.networkCount(), 0); app.client.destroy();
});

test('navigation invalidates pending capture and closes an active microphone check', async () => {
  const app = harness({ pending: true }); app.click('mic'); app.changeContext(); app.run(400); app.grant(); await flush(); assert.equal(app.tracks[0].stops, 1); assert.equal(app.contexts[0].closed, true); app.client.destroy();
  const active = harness(); active.click('mic'); await flush(); active.changeContext(); active.run(400); assert.equal(active.tracks[0].stops, 1); assert.equal(active.contexts[0].closed, true); active.client.destroy();
});

test('speaker tone routes selected output and requires explicit confirmation after playback', async () => {
  const app = harness(); await app.client.refreshDevices(); app.select('output', 'speaker-1'); app.click('tone'); await flush();
  assert.deepEqual(app.contexts[0].routes, ['speaker-1']); assert.equal(app.client.getState().speakerConfirmed, false); assert.equal(app.elements.get('heard').disabled, true);
  app.contexts[0].oscillator.onended(); assert.equal(app.client.getState().speaker, 'unconfirmed'); assert.equal(app.client.getState().speakerConfirmed, false); assert.equal(app.elements.get('heard').disabled, false);
  app.click('heard'); assert.equal(app.client.getState().speakerConfirmed, true); assert.equal(app.captureCount(), 0); assert.equal(app.networkCount(), 0); app.client.destroy();
});

test('chosen microphone uses exact device and unsupported speaker routing clearly uses system default', async () => {
  const app = harness({ routing: false }); await app.client.refreshDevices(); app.select('input', 'mic-1'); app.click('mic'); await flush();
  assert.equal(app.getConstraints().audio.deviceId.exact, 'mic-1'); assert.equal(app.elements.get('output').disabled, true); assert.match(app.elements.get('devices-status').textContent, /system speaker/); assert.equal(app.client.getSelection().outputDeviceId, ''); app.client.destroy();
});

test('speaker routing failure does not claim sound played or enable confirmation', async () => {
  const app = harness({ routingDenied: true }); await app.client.refreshDevices(); app.select('output', 'speaker-1'); app.click('tone'); await flush();
  assert.equal(app.client.getState().speaker, 'error'); assert.equal(app.elements.get('heard').disabled, true); assert.equal(app.contexts[0].closed, true); assert.equal(app.contexts[0].oscillator, undefined); app.client.destroy();
});
