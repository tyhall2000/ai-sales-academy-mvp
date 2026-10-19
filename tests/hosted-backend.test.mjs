import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { createAppServer } from '../server.mjs';

const ORIGIN = 'https://demo.example';
const CSRF = 'a'.repeat(64);
const KEY = 'AQ.hosted_test_key_not_a_real_secret_12345';

function memoryPersistence(seed) {
  let state = seed ? structuredClone(seed) : undefined;
  const writes = [];
  return {
    async readState(fallback) { return structuredClone(state ?? fallback); },
    async writeState(snapshot) { state = structuredClone(snapshot); writes.push(structuredClone(snapshot)); },
    snapshot: () => structuredClone(state), writes,
  };
}

async function appFor(t, options = {}) {
  const persistence = options.persistence ?? memoryPersistence();
  const dataDir = path.join(os.tmpdir(), `academy-unused-hosted-${randomUUID()}`);
  const server = await createAppServer({ hosted: true, persistence, allowedOrigins: [ORIGIN], csrfToken: CSRF, envKey: KEY, dataDir, ...options });
  t.after(async () => {
    await server.closeLiveCalls();
    server.closeAllConnections();
    if (server.listening) await new Promise((resolve) => server.close(resolve));
    await assert.rejects(() => fs.stat(dataDir), { code: 'ENOENT' }, 'Hosted persistence must not touch local data/settings files.');
  });
  return { server, persistence, dispatch: (route, body, method = 'POST', headers = {}) => dispatch(server, route, body, method, headers) };
}

function dispatch(server, route, body, method = 'POST', headers = {}) {
  return new Promise((resolve, reject) => {
    const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
    req.method = method; req.url = route;
    req.headers = { host: 'demo.example', origin: ORIGIN, 'content-type': 'application/json', 'x-csrf-token': CSRF, ...headers };
    const responseHeaders = {};
    const timer = setTimeout(() => reject(new Error('Hosted request did not complete.')), 3000);
    const res = {
      headersSent: false,
      setHeader(name, value) { responseHeaders[name.toLowerCase()] = value; },
      writeHead(status, values) { this.status = status; this.headersSent = true; Object.assign(responseHeaders, values); },
      end(value) { clearTimeout(timer); try { resolve({ status: this.status, data: JSON.parse(value), headers: responseHeaders }); } catch (error) { reject(error); } },
    };
    server.emit('request', req, res);
  });
}

test('hosted HTTP uses exact HTTPS origins, stable injected CSRF, safe unlistened server and server-only settings', async (t) => {
  let requests = 0;
  const app = await appFor(t, { reserveExternalRequest: async () => { requests++; } });
  assert.equal(app.server.address(), null);
  const bootstrap = await app.dispatch('/api/bootstrap', undefined, 'GET');
  assert.equal(bootstrap.status, 200);
  assert.equal(bootstrap.data.csrfToken, CSRF);
  assert.equal(bootstrap.data.hosted, true);
  assert.equal(bootstrap.data.settings.readOnly, true);
  assert.equal(bootstrap.data.settings.environmentKey, true);
  assert.equal(bootstrap.data.live.maxCallSeconds, 240);
  assert(!JSON.stringify(bootstrap.data).includes(KEY));
  assert(bootstrap.headers['content-security-policy'].includes('wss://demo.example'));
  assert(!bootstrap.headers['content-security-policy'].includes('ws://localhost'));
  assert.equal((await app.dispatch('/api/health', undefined, 'GET')).data.localOnly, false);
  for (const [route, method, body] of [['/api/settings', 'POST', { model: 'gemini-3.8-flash', apiKey: KEY }], ['/api/settings', 'DELETE', undefined], ['/api/settings/test', 'POST', {}]]) {
    const forbidden = await app.dispatch(route, body, method);
    assert.equal(forbidden.status, 403);
    assert.equal(forbidden.data.error.code, 'HOSTED_SETTINGS_READ_ONLY');
  }
  assert.equal(requests, 0);
  assert.equal((await app.dispatch('/api/workspace', { name: 'No write' }, 'PUT', { 'x-csrf-token': 'bad' })).status, 403);
  assert.equal((await app.dispatch('/api/bootstrap', undefined, 'GET', { host: 'demo.example.evil' })).status, 403);
  assert.equal((await app.dispatch('/api/bootstrap', undefined, 'GET', { origin: 'http://demo.example' })).status, 403);
  assert.equal((await app.dispatch('/api/bootstrap', undefined, 'GET', { origin: 'https://demo.example.evil' })).status, 403);
  await assert.rejects(() => createAppServer({ hosted: true, persistence: memoryPersistence(), allowedOrigins: ['https://*.example'] }), /exact/);
  await assert.rejects(() => createAppServer({ hosted: true, persistence: memoryPersistence() }), /explicit/);
});

test('hosted snapshots survive fresh servers and separate adapters never expose another learner workspace', async (t) => {
  const persistence = memoryPersistence();
  const first = await appFor(t, { persistence });
  const saved = await first.dispatch('/api/workspace', { name: 'Learner A', playbook: 'Use fictional buyer details.' }, 'PUT');
  assert.equal(saved.status, 200);
  assert.equal(saved.data.localOnly, false);
  const next = await appFor(t, { persistence });
  const boot = await next.dispatch('/api/bootstrap', undefined, 'GET');
  assert.equal(boot.data.workspace.name, 'Learner A');
  assert.equal(boot.data.workspace.playbook, 'Use fictional buyer details.');
  const another = await appFor(t);
  const otherBoot = await another.dispatch('/api/bootstrap', undefined, 'GET');
  assert.notEqual(otherBoot.data.workspace.name, 'Learner A');
  assert.equal(persistence.writes.length, 1);
});

test('shared provider reservation runs before Google and a denied quota consumes no local usage or request', async (t) => {
  let reserved = 0; let providerRequests = 0;
  const events = [];
  const app = await appFor(t, {
    reserveExternalRequest: async () => { events.push('reserve'); reserved++; if (reserved > 1) throw Object.assign(new Error('Do not expose storage details'), { status: 429 }); },
    fetchImpl: async () => { events.push('google'); providerRequests++; return new Response(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'How would that fit our current process?' }] } }] })); },
  });
  const session = (await app.dispatch('/api/sessions', { mode: 'live', requestId: 'hosted-create' })).data.session;
  const first = await app.dispatch(`/api/sessions/${session.id}/message`, { text: 'May I ask how you handle missed calls?', requestId: 'hosted-one' });
  assert.equal(first.status, 200);
  const second = await app.dispatch(`/api/sessions/${session.id}/message`, { text: 'Which part takes the most time?', requestId: 'hosted-two' });
  assert.equal(second.status, 429);
  assert.equal(second.data.error.code, 'HOSTED_USAGE_LIMIT');
  assert(!JSON.stringify(second.data).includes('storage details'));
  assert.deepEqual(events, ['reserve', 'google', 'reserve']);
  assert.equal(providerRequests, 1);
  assert.equal(app.persistence.snapshot().usage.requests, 1);
});

class FakeGoogle extends EventEmitter {
  constructor() { super(); this.readyState = 0; this.bufferedAmount = 0; queueMicrotask(() => { this.readyState = 1; this.emit('open'); }); }
  send(value) { if (JSON.parse(value).setup) queueMicrotask(() => this.emit('message', Buffer.from(JSON.stringify({ setupComplete: {} })))); }
  close() { if (this.readyState === 3) return; this.readyState = 3; queueMicrotask(() => this.emit('close', 1000)); }
}

async function waitFor(predicate) {
  const until = Date.now() + 2000;
  while (Date.now() < until) { const value = predicate(); if (value) return value; await new Promise((resolve) => setTimeout(resolve, 5)); }
  throw new Error('Hosted live test event timed out.');
}

test('a remote one-use ticket works on a fresh instance and live completion persists before releasing its lease', async (t) => {
  const persistence = memoryPersistence();
  const tickets = new Map(); let reserved = 0; let ended;
  const liveTicketStore = {
    async issue(data) { const token = randomUUID(); tickets.set(token, structuredClone(data)); return token; },
    async consume(token) { const data = tickets.get(token); tickets.delete(token); return data ?? null; },
  };
  const first = await appFor(t, { persistence, liveTicketStore });
  const session = (await first.dispatch('/api/sessions', { mode: 'live', requestId: 'hosted-ticket-session' })).data.session;
  const issued = await first.dispatch(`/api/sessions/${session.id}/live`, {});
  assert.equal(issued.status, 201);
  assert.equal(issued.data.config.maxCallSeconds, 240);
  const second = await appFor(t, {
    persistence, liveTicketStore, liveConnector: () => new FakeGoogle(),
    reserveExternalRequest: async () => { reserved++; },
    onLiveEnded: async (id, metadata) => { ended = { id, metadata }; assert.equal(persistence.snapshot().sessions.find((item) => item.id === id).liveCall.active, false); },
  });
  await new Promise((resolve) => second.server.listen(0, '127.0.0.1', resolve));
  const url = `ws://127.0.0.1:${second.server.address().port}${issued.data.websocketPath}`;
  const client = new WebSocket(url, { origin: ORIGIN, headers: { host: 'demo.example' } });
  t.after(() => client.terminate());
  const events = [];
  client.on('message', (data) => events.push(JSON.parse(String(data))));
  await new Promise((resolve, reject) => { client.once('open', resolve); client.once('error', reject); });
  await waitFor(() => events.find((event) => event.type === 'ready'));
  assert.equal(reserved, 1);
  assert.equal(tickets.size, 0);
  const runningSnapshot = persistence.snapshot();
  assert.equal(runningSnapshot.sessions[0].liveCall.active, true);
  const observing = await appFor(t, { persistence });
  const unchanged = await observing.dispatch(`/api/sessions/${session.id}`, undefined, 'GET');
  assert.equal(unchanged.data.session.liveCall.active, true, 'Fresh hosted initialization must not terminate another instance’s active call.');
  const replay = new WebSocket(url, { origin: ORIGIN, headers: { host: 'demo.example' } });
  t.after(() => replay.terminate());
  await assert.rejects(() => new Promise((resolve, reject) => { replay.once('open', resolve); replay.once('error', reject); }));
  client.send(JSON.stringify({ type: 'hangup' }));
  await waitFor(() => events.find((event) => event.type === 'ended'));
  assert.equal(ended.id, session.id);
  assert.equal(ended.metadata.reason, 'hangup');
  assert.equal(persistence.snapshot().sessions[0].liveCall.active, false);
});
