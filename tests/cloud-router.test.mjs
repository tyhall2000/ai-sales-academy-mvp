import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { randomBytes, randomUUID } from 'node:crypto';
import WebSocket from 'ws';
import { createHostedServer } from '../cloud.mjs';
import { createAppServer } from '../server.mjs';
import { createWorkspaceCookie } from '../cloud-security.mjs';
import { validatePlatformAiSettings } from '../platform-ai-settings.mjs';
import { SKILLS } from '../learning.mjs';

const SECRET = 'fictional-hosted-test-secret-with-at-least-32-characters';
const ENV = { APP_ORIGIN: 'https://demo.example', VERCEL_URL: 'preview.example', ACADEMY_SESSION_SECRET: SECRET, GEMINI_API_KEY: 'AQ.fake_router_test_key_not_real_123456789' };
const candidate = text => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(predicate) {
  const deadline = Date.now() + 4000;
  while (Date.now() < deadline) { const result = predicate(); if (result) return result; await delay(5); }
  throw new Error('Timed out waiting for hosted router test event.');
}

function memoryDatabase({ quota = Infinity } = {}) {
  const states = new Map(), leases = new Map(), tickets = new Map(), accounts = new Map();
  const accountUsage = new Map();
  const acquired = [], released = [], reservations = [], rates = [];
  let requests = 0;
  let platformAi;
  return {
    states, leases, tickets, accounts, acquired, released, reservations, rates,
    get requests() { return requests; },
    async initialize() {},
    async getPlatformAiSettings(defaults) {
      return structuredClone(platformAi ?? { revision: 0, settings: defaults });
    },
    async savePlatformAiSettings({ revision, settings }) {
      const next = validatePlatformAiSettings(settings);
      if (revision !== (platformAi?.revision ?? 0)) {
        throw Object.assign(new Error('These settings changed.'), { status: 409, code: 'AI_SETTINGS_CONFLICT' });
      }
      platformAi = { revision: revision + 1, settings: next };
      return structuredClone(platformAi);
    },
    async aiRequestsToday() { return requests; },
    async accountWorkspace(userId, legacyId) {
      if (accounts.has(userId)) return accounts.get(userId);
      const candidate = legacyId && ![...accounts.values()].includes(legacyId) ? legacyId : randomUUID();
      accounts.set(userId, candidate); return candidate;
    },
    async acquireLease(id, holder, seconds) {
      if (leases.has(id)) return false;
      leases.set(id, holder); acquired.push({ id, holder, seconds }); return true;
    },
    async releaseLease(id, holder) {
      released.push({ id, holder });
      if (leases.get(id) !== holder) return false;
      leases.delete(id); return true;
    },
    persistence(id, holder) {
      return {
        async readState(fallback) { return structuredClone(states.get(id) ?? fallback); },
        async writeState(snapshot) {
          assert.ok(holder && leases.get(id) === holder, 'Every hosted state write must hold this workspace’s lease.');
          states.set(id, structuredClone(snapshot));
        },
      };
    },
    async reserveRequest(options) {
      reservations.push(options);
      const settings = options.enforcePlatformLimit ? platformAi?.settings : undefined;
      const limit = settings?.dailyLimit ?? options.dailyLimit;
      const refuse = code => { throw Object.assign(new Error('Fake shared quota reached.'), { status: 429, code }); };
      if (requests >= Math.min(quota, limit)) {
        refuse(limit === 0 ? 'CLOUD_AI_PAUSED' : 'CLOUD_DAILY_LIMIT');
      }
      if (options.kind === 'text' && settings?.textEnabled === false) refuse('CLOUD_TEXT_AI_PAUSED');
      if (options.kind === 'live' && settings?.liveEnabled === false) refuse('CLOUD_LIVE_AI_PAUSED');
      const accountRequests = accountUsage.get(options.accountId) ?? 0;
      if (settings?.perAccountDailyLimit > 0 && accountRequests >= settings.perAccountDailyLimit) {
        refuse('CLOUD_ACCOUNT_DAILY_LIMIT');
      }
      if (options.accountId) accountUsage.set(options.accountId, accountRequests + 1);
      requests++;
      return { requests, limit };
    },
    async rateRequest(id, limit) { rates.push({ id, limit }); },
    async issueTicket(id, ticket) {
      const token = randomBytes(32).toString('base64url'); tickets.set(token, { id, ticket: structuredClone(ticket) }); return token;
    },
    async consumeTicket(id, token) {
      const found = tickets.get(token);
      if (!found || found.id !== id || found.ticket.expiresAt <= Date.now()) return null;
      tickets.delete(token); return structuredClone(found.ticket);
    },
  };
}

class FakeGoogle extends EventEmitter {
  constructor({ open = true } = {}) {
    super(); this.readyState = 0; this.bufferedAmount = 0; this.sent = [];
    if (open) queueMicrotask(() => { this.readyState = 1; this.emit('open'); });
  }
  send(raw) { const message = JSON.parse(raw); this.sent.push(message); if (message.setup) queueMicrotask(() => this.emit('message', Buffer.from('{"setupComplete":{}}'))); }
  close() { if (this.readyState === 3) return; this.readyState = 3; queueMicrotask(() => this.emit('close', 1000)); }
}

async function fixture(t, options = {}) {
  const database = options.database || memoryDatabase();
  const databaseCalls = [], authCalls = [], adminCalls = [];
  const trackedDatabase = new Proxy(database, { get(target, property) { const value = Reflect.get(target, property); return typeof value === 'function' ? (...args) => { databaseCalls.push(property); return value.apply(target, args); } : value; } });
  const env = { ...ENV, ...options.env };
  const innerApps = [], clients = [], upstreams = [], sockets = new Set();
  let factoryCalls = 0, providerCalls = 0;
  const identities = new Map(), users = new Map();
  const identityFor = req => {
    const token = req.headers.cookie?.split(';').map(part => part.trim()).find(part => part.startsWith('academy_test_session='))?.slice('academy_test_session='.length);
    const record = identities.get(token);
    return record && record.expiresAt > Date.now() ? record.identity : null;
  };
  const authentication = {
    getSession: async req => { authCalls.push('getSession'); return identityFor(req); },
    async handle(req, res) {
      authCalls.push('handle');
      const token = req.headers.cookie?.split(';').map(part => part.trim()).find(part => part.startsWith('academy_test_session='))?.slice('academy_test_session='.length);
      if (req.url === '/api/auth/sign-out' && req.method === 'POST') { identities.delete(token); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"success":true}'); return; }
      if (req.url === '/api/auth/get-session' && req.method === 'GET') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(identityFor(req))); return; }
      res.writeHead(404); res.end();
    },
  };
  const statuses = new Map(), owners = new Set();
  const accessFor = identity => ({ allowed: !statuses.has(identity.user.id), status: statuses.get(identity.user.id) || 'active', isOwner: owners.has(identity.user.id), ownerAssigned: owners.size > 0, ownerSetupAvailable: false });
  const administration = { getAccess: async identity => { adminCalls.push('getAccess'); return accessFor(identity); }, async handle(req,res,identity) { adminCalls.push('handle'); res.writeHead(req.url === '/api/admin/access' ? 200 : 403, { 'content-type': 'application/json' }); res.end(JSON.stringify(req.url === '/api/admin/access' ? { access: accessFor(identity) } : { error: { code: 'OWNER_REQUIRED' } })); } };
  const server = createHostedServer({
    database: trackedDatabase, authentication, administration, teams: { list: async () => ({ teams: [] }) }, env, disconnectGraceMs: 5, sessionCheckMs: 10,
    liveConnector: options.liveConnector || (() => { const upstream = new FakeGoogle(); upstreams.push(upstream); return upstream; }),
    appFactory: async config => {
      factoryCalls++;
      await options.beforeFactory?.(config);
      const app = await createAppServer({ ...config, fetchImpl: async (...args) => { providerCalls++; return options.fetchImpl ? options.fetchImpl(...args) : candidate('What would change about our current process?'); } });
      innerApps.push(app); return app;
    },
  });
  server.on('connection', socket => { sockets.add(socket); socket.once('close', () => sockets.delete(socket)); });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const port = server.address().port;
  t.after(async () => {
    for (const client of clients) if (client.readyState !== WebSocket.CLOSED) client.terminate();
    for (const app of innerApps) await app.closeLiveCalls();
    for (const socket of sockets) socket.destroy();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await until(() => database.leases.size === 0);
  });
  function rawRequest(route, { method = 'GET', headers = {}, body } = {}) {
    let request;
    const response = new Promise((resolve, reject) => {
      const encoded = body === undefined ? undefined : JSON.stringify(body);
      const requestHeaders = Object.fromEntries(Object.entries({ host: 'demo.example', origin: 'https://demo.example', 'sec-fetch-site': 'same-origin', ...(encoded ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(encoded) } : {}), ...headers }).filter(([, value]) => value !== undefined));
      request = http.request({ hostname: '127.0.0.1', port, path: route, method, headers: requestHeaders, agent: false }, res => {
        const chunks = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('end', () => { const text = Buffer.concat(chunks).toString('utf8'); let data; try { data = JSON.parse(text); } catch { data = text; } resolve({ status: res.statusCode, headers: res.headers, data }); });
      });
      request.on('error', reject);
      request.end(encoded);
    });
    return { request, response };
  }
  const request = (route, options) => rawRequest(route, options).response;
  async function browser(userId = randomUUID(), { verified = options.verified === true } = {}) {
    const user = users.get(userId) || { id: userId, name: 'Fictional Learner', email: `demo-${users.size}@example.test`, emailVerified: verified };
    users.set(userId, user);
    const token = randomBytes(32).toString('base64url');
    const identity = { user, session: { id: randomUUID(), userId } };
    identities.set(token, { identity, expiresAt: Date.now() + 60000 });
    const cookie = `academy_test_session=${token}`;
    const response = await request('/api/bootstrap', { headers: { cookie } }); assert.equal(response.status, 200);
    return { cookie, token, account: user, csrf: response.data.csrfToken, id: database.accounts.get(userId), boot: response.data };
  }
  const expire = visitor => { const record = identities.get(visitor.token); if (record) record.expiresAt = Date.now() - 1; };
  const api = (visitor, route, body, method = 'POST', headers = {}) => request(route, { method, body, headers: { cookie: visitor.cookie, 'x-csrf-token': visitor.csrf, ...(visitor.demo ? { 'x-academy-demo': '1' } : {}), ...headers } });
  async function demoBrowser(owner) {
    const response = await api(owner, '/api/bootstrap', undefined, 'GET', { 'x-academy-demo': '1' });
    assert.equal(response.status, 200);
    return { ...owner, demo: true, csrf: response.data.csrfToken, boot: response.data };
  }
  function connect(visitor, ticket, headers = {}) {
    const client = new WebSocket(`ws://127.0.0.1:${port}${ticket.websocketPath}`, { origin: 'https://demo.example', headers: { host: 'demo.example', cookie: visitor.cookie, ...headers } });
    clients.push(client);
    const events = []; let rejection, rejectionHeaders;
    client.on('message', raw => events.push(JSON.parse(String(raw))));
    client.on('unexpected-response', (_request, res) => { rejection = res.statusCode; rejectionHeaders = res.headers; res.resume(); client.terminate(); });
    client.on('error', () => {});
    return { client, events, rejected: () => until(() => rejection), get rejectionHeaders() { return rejectionHeaders; }, wait: type => until(() => events.find(event => event.type === type)) };
  }
  const session = async visitor => {
    const response = await api(visitor, '/api/sessions', { mode: 'live', requestId: `create-${randomBytes(8).toString('hex')}` });
    assert.equal(response.status, 201); return response.data.session;
  };
  const ticket = async (visitor, call) => {
    const response = await api(visitor, `/api/sessions/${call.id}/live`, {});
    assert.equal(response.status, 201); return response.data;
  };
  return { database, databaseCalls, authCalls, adminCalls, env, server, request, rawRequest, browser, demoBrowser, api, session, ticket, connect, expire, upstreams, statuses, owners, get factoryCalls() { return factoryCalls; }, get providerCalls() { return providerCalls; } };
}

test('owner demo bootstrap and durable practice stay separate from the owner’s real workspace and CSRF context', async t => {
  const app = await fixture(t, { verified: true }), owner = await app.browser();
  app.owners.add(owner.account.id);
  assert.equal((await app.api(owner, '/api/workspace', { name: 'Owner’s private playbook', playbook: 'Private account context.', rubricGuidance: '' }, 'PUT')).status, 200);
  const normalCall = await app.session(owner);
  const demo = await app.demoBrowser(owner);
  assert.equal(demo.boot.demoMode, true);
  assert.equal(demo.boot.account.name, 'Demo workspace');
  assert.ok(!demo.boot.account.email, 'The display identity must not disclose the owner’s email.');
  assert.equal(JSON.stringify(demo.boot).includes(owner.account.email), false);
  assert.equal(demo.boot.accountAccess.isOwner, false, 'Demo presentation must not expose owner-console capabilities.');
  assert.deepEqual(demo.boot.workspaceAccess.teams, []);
  assert.notEqual(demo.csrf, owner.csrf);
  for (const kind of ['offers', 'companies', 'buyers', 'scenarios', 'objections']) {
    assert.ok(demo.boot.academy.library[kind].length > 0, `Fictional demo ${kind} should be ready to explore.`);
  }
  assert.equal((await app.api(demo, `/api/sessions/${normalCall.id}`, undefined, 'GET')).status, 404);
  assert.equal((await app.api(demo, '/api/workspace', { name: 'Wrong real-workspace token' }, 'PUT', { 'x-csrf-token': owner.csrf })).status, 403);
  assert.equal((await app.api(owner, '/api/workspace', { name: 'Wrong demo token' }, 'PUT', { 'x-csrf-token': demo.csrf })).status, 403);
  assert.equal((await app.api(demo, '/api/workspace', { name: 'Fictional demo playbook', playbook: 'Ask about fictional scheduling.', rubricGuidance: '' }, 'PUT')).status, 200);
  const demoCall = await app.session(demo);
  assert.equal((await app.api(owner, `/api/sessions/${demoCall.id}`, undefined, 'GET')).status, 404);
  assert.equal((await app.api(owner, '/api/workspace', undefined, 'GET')).data.workspace.name, 'Owner’s private playbook');
  const resumedOwner = await app.browser(owner.account.id), resumedDemo = await app.demoBrowser(resumedOwner);
  assert.notEqual(resumedDemo.csrf, demo.csrf, 'Demo CSRF is bound to the current authenticated session.');
  assert.equal((await app.api(resumedDemo, '/api/workspace', undefined, 'GET')).data.workspace.name, 'Fictional demo playbook');
  assert.equal((await app.api(resumedDemo, `/api/sessions/${demoCall.id}`, undefined, 'GET')).status, 200);
  assert.equal((await app.api(resumedOwner, `/api/sessions/${normalCall.id}`, undefined, 'GET')).status, 200);
  assert.equal(app.database.accounts.size, 1, 'A demo namespace must not create another authentication identity.');
  const demoIds = [...app.database.states.keys()].filter(id => id !== owner.id);
  assert.equal(demoIds.length, 1);
  assert.match(demoIds[0], /^owner-demo-[a-f0-9]{64}$/);
  assert.equal(app.providerCalls, 0);
});

test('demo context requires the current owner and cannot access account administration', async t => {
  const app = await fixture(t, { verified: true }), owner = await app.browser(), learner = await app.browser();
  app.owners.add(owner.account.id);
  const denied = await app.api(learner, '/api/bootstrap', undefined, 'GET', { 'x-academy-demo': '1' });
  assert.equal(denied.status, 403);
  assert.equal(denied.data.error.code, 'OWNER_REQUIRED');
  assert.equal(app.database.states.has(learner.id), false, 'Rejected demo entry must not create demo state.');
  const anonymous = await app.request('/api/bootstrap', { headers: { 'x-academy-demo': '1' } });
  assert.equal(anonymous.status, 401);
  const demo = await app.demoBrowser(owner);
  const handles = app.adminCalls.filter(call => call === 'handle').length;
  for (const route of ['/api/admin/access', '/api/admin/users', '/api/admin/audit']) {
    assert.equal((await app.api(demo, route, undefined, 'GET')).status, 403, route);
  }
  assert.equal((await app.api(demo, '/api/admin/claim-owner', { setupCode: 'ordinary-fictional-demo-code', currentPassword: 'fictional-demo-password' })).status, 403);
  assert.equal(app.adminCalls.filter(call => call === 'handle').length, handles, 'Demo requests must stop before entering the account-management handler.');
  const normalAccess = await app.api(owner, '/api/admin/access', undefined, 'GET');
  assert.equal(normalAccess.status, 200); assert.equal(normalAccess.data.access.isOwner, true);
  app.owners.delete(owner.account.id);
  const revoked = await app.api(demo, '/api/bootstrap', undefined, 'GET');
  assert.equal(revoked.status, 403); assert.equal(revoked.data.error.code, 'OWNER_REQUIRED');
  assert.equal((await app.api(owner, '/api/bootstrap', undefined, 'GET')).status, 200, 'Removing owner privilege does not delete ordinary learner access.');
});

test('owner demo permission is rechecked before a waiting write can change the isolated workspace', async t => {
  let gate, resume;
  const app = await fixture(t, { verified: true, beforeFactory: async () => { if (gate) await gate; } });
  const owner = await app.browser(); app.owners.add(owner.account.id);
  const demo = await app.demoBrowser(owner);
  gate = new Promise(resolve => { resume = resolve; });
  const pending = app.api(demo, '/api/workspace', { name: 'Must not persist after owner removal' }, 'PUT');
  try { await until(() => app.database.leases.size > 0); app.owners.delete(owner.account.id); }
  finally { gate = null; resume(); }
  const result = await pending;
  assert.equal(result.status, 403); assert.equal(result.data.error.code, 'OWNER_REQUIRED');
  assert.equal(app.database.leases.size, 0);
  for (const snapshot of app.database.states.values()) assert.notEqual(snapshot.workspace?.name, 'Must not persist after owner removal');
});

test('owner demo live tickets stay in their context and an active call ends when owner access is removed', async t => {
  const app = await fixture(t, { verified: true }), owner = await app.browser(), learner = await app.browser();
  app.owners.add(owner.account.id);
  const demo = await app.demoBrowser(owner), call = await app.session(demo), ticket = await app.ticket(demo, call);
  const url = new URL(ticket.websocketPath, 'https://demo.example');
  assert.equal(url.searchParams.get('demo'), '1');
  url.searchParams.delete('demo');
  assert.equal(await app.connect(owner, { websocketPath: url.pathname + url.search }).rejected(), 401);
  assert.equal(await app.connect(learner, ticket).rejected(), 403);
  assert.equal(app.database.requests, 0, 'Rejected contexts must not contact a voice provider.');
  const live = app.connect(owner, ticket); await live.wait('ready');
  app.upstreams[0].emit('message', Buffer.from(JSON.stringify({ serverContent: { inputTranscription: { text: 'How do you schedule fictional repair jobs?' }, outputTranscription: { text: 'We use a fictional shared calendar.' } } })));
  await live.wait('inputTranscript');
  app.owners.delete(owner.account.id);
  await live.wait('ended'); await until(() => app.database.leases.size === 0);
  assert.equal(app.upstreams[0].readyState, 3);
  assert.equal((await app.api(demo, `/api/sessions/${call.id}`, undefined, 'GET')).status, 403);
  assert.equal((await app.api(owner, `/api/sessions/${call.id}`, undefined, 'GET')).status, 404);
  app.owners.add(owner.account.id);
  const restored = await app.api(demo, `/api/sessions/${call.id}`, undefined, 'GET');
  assert.equal(restored.status, 200);
  assert.equal(restored.data.session.liveCall.active, false);
  assert.ok(restored.data.session.transcript.some(turn => turn.text === 'How do you schedule fictional repair jobs?'));
  assert.equal(app.database.requests, 1);
});

test('a demo connection cannot consume the owner’s ordinary live ticket', async t => {
  const app = await fixture(t, { verified: true }), owner = await app.browser(); app.owners.add(owner.account.id);
  const call = await app.session(owner), ticket = await app.ticket(owner, call);
  const demoPath = `${ticket.websocketPath}&demo=1`;
  assert.equal(await app.connect(owner, { websocketPath: demoPath }).rejected(), 401);
  assert.equal(app.database.requests, 0);
  const live = app.connect(owner, ticket); await live.wait('ready');
  live.client.send('{"type":"hangup"}');
  await live.wait('ended'); await until(() => app.database.leases.size === 0);
  assert.equal(app.database.requests, 1);
  assert.equal((await app.api(owner, `/api/sessions/${call.id}`, undefined, 'GET')).status, 200);
});

test('migration maintenance blocks every private/auth path and WebSocket before any account or database initialization', async t => {
  const app = await fixture(t, { env: { ACADEMY_MAINTENANCE: 'true' } });
  const requests = [
    ['/api/bootstrap'], ['/api/workspace'], ['/api/admin/access'], ['/api/tools/history'], ['/api/auth/get-session'],
    ['/api/workspace', { method: 'PUT', body: { name: 'Never written' } }],
    ['/api/auth/sign-up/email', { method: 'POST', body: { email: 'fictional@example.invalid' } }],
    ['/api/auth/sign-in/social', { method: 'POST', body: { provider: 'google' } }],
    ['/api/auth/sign-out', { method: 'POST', body: {} }],
    ['/api/health', { method: 'POST', body: {} }],
    ['/api/auth/callback/google?code=fictional&state=fictional', { headers: { origin: undefined, 'sec-fetch-site': 'cross-site' } }],
    ['/api/auth/verify-email?token=fictional', { headers: { origin: undefined, 'sec-fetch-site': 'cross-site' } }],
    ['/api/auth/reset-password/fictional-token', { headers: { origin: undefined, 'sec-fetch-site': 'cross-site' } }],
  ];
  for (const [route, options] of requests) {
    const response = await app.request(route, options);
    assert.equal(response.status, 503, route); assert.equal(response.data.error.code, 'ACADEMY_MAINTENANCE');
    assert.match(response.data.error.message, /saved profiles move to the new database/);
    assert.equal(response.headers['retry-after'], '60'); assert.equal(response.headers['cache-control'], 'no-store');
  }
  const live = app.connect({ cookie: 'academy_test_session=fictional' }, { websocketPath: '/api/live?ticket=fictional' });
  assert.equal(await live.rejected(), 503); assert.equal(live.rejectionHeaders['retry-after'], '60'); assert.equal(live.rejectionHeaders['cache-control'], 'no-store');
  const health = await app.request('/api/health'), config = await app.request('/api/auth-config');
  assert.equal(health.status, 200); assert.equal(health.data.maintenance, true); assert.equal(config.status, 200);
  assert.deepEqual(app.databaseCalls, []); assert.deepEqual(app.authCalls, []); assert.deepEqual(app.adminCalls, []);
  assert.equal(app.factoryCalls, 0); assert.equal(app.providerCalls, 0);
});

test('maintenance gracefully flushes buffered live turns before releasing the active call lease', async t => {
  const database = memoryDatabase(), persistence = database.persistence;
  let holdFinalSave = false, finalSaveStarted = false, releaseFinalSave;
  const finalSave = new Promise(resolve => { releaseFinalSave = resolve; });
  database.persistence = (id, holder) => {
    const store = persistence(id, holder);
    return { ...store, async writeState(snapshot) {
      if (holdFinalSave && !finalSaveStarted && snapshot.sessions?.some(session => session.transcript.some(turn => turn.text === 'A fictional pending learner turn.'))) {
        finalSaveStarted = true; await finalSave;
      }
      return store.writeState(snapshot);
    } };
  };
  const app = await fixture(t, { database }), visitor = await app.browser(), call = await app.session(visitor);
  const live = app.connect(visitor, await app.ticket(visitor, call)); await live.wait('ready');
  app.upstreams[0].emit('message', Buffer.from(JSON.stringify({ serverContent: { inputTranscription: { text: 'A fictional pending learner turn.' }, outputTranscription: { text: 'A fictional pending buyer turn.' } } })));
  await live.wait('inputTranscript');
  holdFinalSave = true; app.env.ACADEMY_MAINTENANCE = 'true';
  try {
    await until(() => finalSaveStarted);
    assert.equal(database.leases.has(visitor.id), true, 'Cutover must not see a released lease while the final transcript is still saving.');
    assert.equal(live.events.some(event => event.type === 'ended'), false);
  } finally { releaseFinalSave(); }
  const ended = await live.wait('ended'); await until(() => database.leases.size === 0);
  assert.equal(ended.session.liveCall.active, false);
  assert.deepEqual(database.states.get(visitor.id).sessions.find(session => session.id === call.id).transcript.map(turn => turn.text), ['A fictional pending learner turn.', 'A fictional pending buyer turn.']);
  assert.equal(app.upstreams[0].readyState, 3);
});

test('an admitted HTTP response can finish saving during maintenance while new writes are refused', async t => {
  let finish;
  const app = await fixture(t, { fetchImpl: () => new Promise(resolve => { finish = resolve; }) }), visitor = await app.browser(), call = await app.session(visitor);
  const pending = app.api(visitor, `/api/sessions/${call.id}/message`, { text: 'A fictional in-flight question?', requestId: 'maintenance-drain' });
  await until(() => app.providerCalls === 1); app.env.ACADEMY_MAINTENANCE = 'true';
  assert.equal((await app.api(visitor, '/api/workspace', { name: 'Must not be saved' }, 'PUT')).status, 503);
  assert.equal(app.database.leases.has(visitor.id), true);
  finish(candidate('A fictional in-flight answer.')); assert.equal((await pending).status, 200);
  assert.equal(app.database.leases.size, 0);
  assert.equal(app.database.states.get(visitor.id).sessions.find(session => session.id === call.id).transcript.at(-1).text, 'A fictional in-flight answer.');
});

test('hosted requests reload durable private workspaces and cannot read another browser’s call', async t => {
  const app = await fixture(t), first = await app.browser(), second = await app.browser();
  assert.equal(first.boot.hosted, true); assert.notEqual(first.id, second.id); assert.notEqual(first.csrf, second.csrf);
  const saved = await app.api(first, '/api/workspace', { name: 'Fictional first-browser playbook', playbook: 'Ask about the current process.', rubricGuidance: '' }, 'PUT');
  assert.equal(saved.status, 200);
  const own = await app.api(first, '/api/workspace', undefined, 'GET');
  const other = await app.api(second, '/api/workspace', undefined, 'GET');
  assert.equal(own.data.workspace.name, 'Fictional first-browser playbook');
  assert.notEqual(other.data.workspace.name, own.data.workspace.name);
  const call = await app.session(first);
  assert.equal((await app.api(second, `/api/sessions/${call.id}`, undefined, 'GET')).status, 404);
  assert.equal((await app.api(first, `/api/sessions/${call.id}`, undefined, 'GET')).status, 200);
  assert.ok(app.factoryCalls >= 7, 'Fresh HTTP requests instantiate from persisted workspace state.');
  assert.equal(app.providerCalls, 0); assert.equal(app.database.leases.size, 0);
});

test('a verified account resumes its own workspace from another session, with session-bound CSRF tokens', async t => {
  const app = await fixture(t), first = await app.browser();
  await app.api(first, '/api/workspace', { name: 'An account’s saved playbook', playbook: 'Keep the useful context.', rubricGuidance: '' }, 'PUT');
  const call = await app.session(first);
  const resumed = await app.browser(first.account.id);
  assert.equal(resumed.id, first.id); assert.notEqual(resumed.cookie, first.cookie); assert.notEqual(resumed.csrf, first.csrf);
  assert.equal(resumed.boot.account.id, first.account.id);
  assert.equal((await app.api(resumed, '/api/workspace', undefined, 'GET')).data.workspace.name, 'An account’s saved playbook');
  assert.equal((await app.api(resumed, `/api/sessions/${call.id}`, undefined, 'GET')).status, 200);
  assert.equal((await app.api(resumed, '/api/workspace', { name: 'Wrong session token' }, 'PUT', { 'x-csrf-token': first.csrf })).status, 403);
  assert.equal((await app.api(resumed, '/api/workspace', { name: 'Correct session token' }, 'PUT')).status, 200);
});

test('anonymous visitors and legacy workspace cookies cannot open private APIs or voice connections', async t => {
  const app = await fixture(t);
  const legacy = createWorkspaceCookie(SECRET);
  const cookie = legacy.cookie.split(';')[0];
  for (const headers of [{}, { cookie }]) {
    const response = await app.request('/api/bootstrap', { headers });
    assert.equal(response.status, 401); assert.equal(response.data.error.code, 'AUTH_REQUIRED');
    assert.equal((await app.request('/api/workspace', { headers })).status, 401);
  }
  assert.equal((await app.request('/api/health')).status, 200);
  assert.equal(await app.connect({ cookie }, { websocketPath: '/api/live?ticket=unused' }).rejected(), 401);
  assert.equal(app.database.acquired.length, 0); assert.equal(app.database.accounts.size, 0);
});

test('hosted mutations require the matching workspace CSRF token and exact same deployment origin', async t => {
  const app = await fixture(t), first = await app.browser(), second = await app.browser();
  const body = { name: 'Should not save', playbook: '', rubricGuidance: '' };
  for (const headers of [{ 'x-csrf-token': undefined }, { 'x-csrf-token': second.csrf }, { 'x-csrf-token': 'é'.repeat(64) }, { origin: 'https://preview.example' }, { 'sec-fetch-site': 'cross-site' }]) {
    assert.equal((await app.api(first, '/api/workspace', body, 'PUT', headers)).status, 403);
  }
  assert.equal((await app.request('/api/workspace', { method: 'PUT', body, headers: { 'x-csrf-token': first.csrf } })).status, 401);
  assert.equal(app.database.acquired.length, 0, 'Rejected mutations never acquire editing leases.');
  assert.equal((await app.api(first, '/api/settings', { model: 'gemini-3.8-flash' })).status, 403);
  assert.equal((await app.api(first, '/api/workspace', body, 'PUT')).status, 200);
  assert.equal(app.database.leases.size, 0);
  assert.equal(app.database.released.length, app.database.acquired.length);
});

test('all browsers share the provider quota, and resetting one workspace cannot bypass it', async t => {
  const database = memoryDatabase({ quota: 1 });
  const app = await fixture(t, { database }), first = await app.browser(), second = await app.browser();
  const callA = await app.session(first), callB = await app.session(second);
  assert.equal((await app.api(first, `/api/sessions/${callA.id}/message`, { text: 'How do you manage new inquiries?', requestId: 'quota-a' })).status, 200);
  const refused = await app.api(second, `/api/sessions/${callB.id}/message`, { text: 'What happens when you miss a call?', requestId: 'quota-b' });
  assert.equal(refused.status, 429); assert.equal(refused.data.error.code, 'HOSTED_USAGE_LIMIT');
  assert.equal(app.providerCalls, 1); assert.equal(database.requests, 1);
  assert.ok(database.reservations.every(options => options.dailyLimit === 60));
  assert.equal((await app.api(first, '/api/data', undefined, 'DELETE')).status, 200);
  const fresh = await app.session(first);
  assert.equal((await app.api(first, `/api/sessions/${fresh.id}/message`, { text: 'How do you track missed inquiries?', requestId: 'quota-after-reset' })).status, 429);
  assert.equal(app.providerCalls, 1); assert.equal(database.requests, 1);
  const unchanged = (await app.api(second, `/api/sessions/${callB.id}`, undefined, 'GET')).data.session;
  assert.equal(unchanged.transcript.filter(turn => turn.role === 'learner').length, 0);
});

test('platform AI settings require a verified owner, CSRF, and the current saved revision', async t => {
  const route = '/api/admin/ai';
  const app = await fixture(t, { verified: true });
  const owner = await app.browser(), member = await app.browser();
  const unverified = await app.browser(undefined, { verified: false });
  app.owners.add(owner.account.id);
  app.owners.add(unverified.account.id);
  const demo = await app.demoBrowser(owner);

  assert.equal((await app.request(route)).status, 401);
  for (const visitor of [member, unverified, demo]) {
    assert.equal((await app.api(visitor, route, undefined, 'GET')).status, 403);
  }
  const current = await app.api(owner, route, undefined, 'GET');
  assert.equal(current.status, 200);
  assert.equal(current.data.revision, 0);
  assert.equal(current.data.settings.dailyLimit, 60);
  assert.equal(current.data.settings.perAccountDailyLimit, 0);
  assert.equal(current.data.settings.coachingModel, null);
  assert.equal(current.data.settings.toolsModel, null);
  assert.equal(current.data.settings.textEnabled, true);
  assert.equal(current.data.settings.liveEnabled, true);
  assert.ok(current.data.choices.textModels.some(model => model.id === current.data.settings.textModel));
  assert.ok(current.data.choices.liveModels.some(model => model.id === current.data.settings.liveModel));
  assert.equal(JSON.stringify(current.data).includes(ENV.GEMINI_API_KEY), false);
  const body = { revision: current.data.revision, settings: { ...current.data.settings, dailyLimit: 10 } };
  for (const visitor of [member, unverified, demo]) {
    assert.equal((await app.api(visitor, route, body, 'PUT')).status, 403);
  }
  assert.equal((await app.api(owner, route, body, 'PUT', { 'x-csrf-token': member.csrf })).status, 403);
  assert.equal((await app.api(owner, route, body, 'PUT', { origin: 'https://preview.example' })).status, 403);
  const wrongType = await app.api(owner, route, body, 'PUT', { 'content-type': 'text/plain' });
  assert.equal(wrongType.status, 415);
  assert.equal(wrongType.data.error.code, 'JSON_REQUIRED');
  const oversized = await app.api(owner, route, { ...body, padding: 'x'.repeat(512 * 1024) }, 'PUT');
  assert.equal(oversized.status, 413);
  assert.equal(oversized.data.error.code, 'AI_SETTINGS_TOO_LARGE');
  const invalid = await app.api(owner, route, { ...body, settings: { ...body.settings, dailyLimit: -1 } }, 'PUT');
  assert.equal(invalid.status, 400);
  assert.equal(invalid.data.error.code, 'INVALID_AI_SETTINGS');
  const invalidAccountLimit = await app.api(owner, route, { ...body, settings: { ...body.settings, perAccountDailyLimit: 1001 } }, 'PUT');
  assert.equal(invalidAccountLimit.status, 400);
  assert.equal(invalidAccountLimit.data.error.code, 'INVALID_AI_SETTINGS');
  const saved = await app.api(owner, route, body, 'PUT');
  assert.equal(saved.status, 200);
  assert.equal(saved.data.revision, 1);
  assert.equal(saved.data.settings.dailyLimit, 10);
  const stale = await app.api(owner, route, body, 'PUT');
  assert.equal(stale.status, 409);
  assert.equal(stale.data.error.code, 'AI_SETTINGS_CONFLICT');
  const reopened = await app.browser(owner.account.id);
  const latest = await app.api(reopened, route, undefined, 'GET');
  assert.equal(latest.data.revision, 1);
  assert.equal(latest.data.settings.dailyLimit, 10);
});

test('published starter changes preserve saved practice and the configured model and limit govern shared provider use', async t => {
  const route = '/api/admin/ai';
  const providerPaths = [];
  const app = await fixture(t, {
    verified: true,
    fetchImpl: url => {
      providerPaths.push(new URL(url).pathname);
      return candidate('How does fictional delivery scheduling work today?');
    },
  });
  const owner = await app.browser(), learner = await app.browser();
  app.owners.add(owner.account.id);
  const demo = await app.demoBrowser(owner);
  const original = learner.boot.academy.starterScenarios[0];
  const savedLearnerScenario = await app.api(learner, '/api/academy/scenarios', {
    ...original, id: undefined, title: 'My saved version of the original template',
  });
  assert.equal(savedLearnerScenario.status, 200);
  const savedId = savedLearnerScenario.data.result.id;
  const learnerCall = await app.session(learner), demoCall = await app.session(demo);
  const { data: current } = await app.api(owner, route, undefined, 'GET');
  const textModel = current.choices.textModels.find(model => model.id !== current.settings.textModel).id;
  const [firstDefault, secondDefault] = current.settings.scenarios;
  const newTemplate = { ...secondDefault, id: undefined, title: 'Fictional dispatch discovery (copy)', enabled: true };
  const scenarios = [secondDefault, { ...firstDefault, enabled: false }, newTemplate];
  const paused = await app.api(owner, route, {
    revision: current.revision, settings: { ...current.settings, textModel, dailyLimit: 0, scenarios },
  }, 'PUT');
  assert.equal(paused.status, 200);
  const copyId = paused.data.settings.scenarios.find(item => item.title === newTemplate.title).id;
  assert.ok(copyId);
  assert.notEqual(copyId, secondDefault.id);
  const learnerView = await app.api(learner, '/api/bootstrap', undefined, 'GET');
  assert.deepEqual(learnerView.data.academy.starterScenarios.map(item => item.id), [secondDefault.id, copyId]);
  assert.deepEqual(learnerView.data.academy.starterScenarios[1].context, secondDefault.context);
  assert.equal(learnerView.data.settings.model, textModel);
  const retained = learnerView.data.academy.library.scenarios.find(item => item.id === savedId);
  assert.equal(retained.title, 'My saved version of the original template');
  assert.deepEqual(retained.context, original.context);

  const pausedRequest = await app.api(learner, `/api/sessions/${learnerCall.id}/message`, {
    text: 'What makes your current scheduling process difficult?', requestId: 'paused-ai-request-regression',
  });
  assert.equal(pausedRequest.status, 429);
  assert.equal(pausedRequest.data.error.code, 'HOSTED_AI_PAUSED');
  assert.equal(providerPaths.length, 0);
  assert.equal(app.database.requests, 0);

  const resumed = await app.api(owner, route, {
    revision: paused.data.revision, settings: { ...paused.data.settings, dailyLimit: 1 },
  }, 'PUT');
  assert.equal(resumed.status, 200);
  const first = await app.api(learner, `/api/sessions/${learnerCall.id}/message`, {
    text: 'How do you share a schedule change with your team?', requestId: 'learner-shared-limit-regression',
  });
  assert.equal(first.status, 200);
  assert.deepEqual(providerPaths, [`/v1beta/models/${textModel}:generateContent`]);
  const refused = await app.api(demo, `/api/sessions/${demoCall.id}/message`, {
    text: 'How do you handle a missed appointment?', requestId: 'demo-shared-limit-regression',
  });
  assert.equal(refused.status, 429);
  assert.equal(refused.data.error.code, 'HOSTED_USAGE_LIMIT');
  assert.equal(providerPaths.length, 1);
  assert.deepEqual(app.database.reservations, [
    { dailyLimit: 0, enforcePlatformLimit: true, accountId: learner.account.id, kind: 'text' },
    { dailyLimit: 1, enforcePlatformLimit: true, accountId: learner.account.id, kind: 'text' },
    { dailyLimit: 1, enforcePlatformLimit: true, accountId: owner.account.id, kind: 'text' },
  ]);
  const after = await app.api(owner, route, undefined, 'GET');
  assert.equal(after.data.usage.requestsToday, 1);
  assert.equal(after.data.usage.timezone, 'UTC');
});

test('hosted voice uses the owner’s saved voice model and duration even from an older browser selection', async t => {
  const route = '/api/admin/ai';
  const app = await fixture(t, { verified: true });
  const owner = await app.browser(), learner = await app.browser();
  app.owners.add(owner.account.id);
  const { data: current } = await app.api(owner, route, undefined, 'GET');
  const liveModel = current.choices.liveModels.find(model => model.id !== current.settings.liveModel).id;
  const maxCallSeconds = 90;
  const call = await app.session(learner);
  const staleTicket = await app.ticket(learner, call);
  const published = await app.api(owner, route, {
    revision: current.revision, settings: { ...current.settings, liveModel, maxCallSeconds },
  }, 'PUT');
  assert.equal(published.status, 200);
  const staleLive = app.connect(learner, staleTicket);
  assert.ok([401, 409].includes(await staleLive.rejected()));
  assert.equal(app.upstreams.length, 0, 'A stale model ticket must stop before opening the provider.');
  await until(() => app.database.leases.size === 0);

  const ticket = await app.api(learner, `/api/sessions/${call.id}/live`, { model: current.settings.liveModel, voice: 'Puck' });
  assert.equal(ticket.status, 201);
  assert.equal(ticket.data.config.maxCallSeconds, maxCallSeconds);
  const live = app.connect(learner, ticket.data);
  const ready = await live.wait('ready');
  assert.equal(ready.model, liveModel);
  assert.equal(ready.config.maxCallSeconds, maxCallSeconds);
  const setup = app.upstreams[0].sent.find(message => message.setup).setup;
  assert.equal(setup.model, `models/${liveModel}`);
  assert.equal(setup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, 'Puck');
  live.client.send(JSON.stringify({ type: 'hangup' }));
  await live.wait('ended');
});

test('the selected coaching and tools models are used for their own requests and can inherit the default text model', async t => {
  const route = '/api/admin/ai';
  const modelsUsed = [];
  const coaching = {
    summary: 'A short fictional conversation.',
    prioritySkillId: 'discovery',
    nextAction: 'Ask about the current scheduling process.',
    transcriptionConcern: false,
    skills: SKILLS.map(({ id }) => ({
      skillId: id, status: 'not_observed', rationale: 'Gather more evidence before rating this skill.', evidence: [],
    })),
  };
  const draft = {
    title: 'Fictional scheduling workflow',
    summary: 'A short draft to check before use.',
    sections: [{ heading: 'Prepare', body: 'Review the buyer’s current process.', bullets: [] }],
    nextSteps: ['Confirm the fictional offer facts.'],
  };
  const app = await fixture(t, {
    verified: true,
    fetchImpl: (url, options) => {
      modelsUsed.push(new URL(url).pathname.split('/').at(-1).replace(':generateContent', ''));
      const { generationConfig } = JSON.parse(options.body);
      const schema = generationConfig.responseJsonSchema ?? generationConfig.responseFormat?.text?.schema;
      if (schema?.properties?.skills) return candidate(JSON.stringify(coaching));
      if (schema?.properties?.sections) return candidate(JSON.stringify(draft));
      return candidate('We use a shared appointment calendar.');
    },
  });
  const owner = await app.browser(), learner = await app.browser();
  app.owners.add(owner.account.id);
  const { data: current } = await app.api(owner, route, undefined, 'GET');
  const { textModel } = current.settings;
  const [coachingModel, toolsModel] = current.choices.textModels.filter(model => model.id !== textModel).map(model => model.id);
  const published = await app.api(owner, route, {
    revision: current.revision, settings: { ...current.settings, coachingModel, toolsModel },
  }, 'PUT');
  assert.equal(published.status, 200);

  const call = await app.session(learner);
  for (const [index, text] of ['How are appointments scheduled?', 'What happens when a visit is moved?'].entries()) {
    const turn = await app.api(learner, `/api/sessions/${call.id}/message`, { text, requestId: `model-route-turn-${index}` });
    assert.equal(turn.status, 200);
  }
  const review = await app.api(learner, `/api/sessions/${call.id}/assess`, { requestId: 'coaching-model-route' });
  assert.equal(review.status, 200, JSON.stringify(review.data));
  assert.equal(review.data.session.assessment.summary, coaching.summary);
  const runTool = requestId => app.api(learner, '/api/tools/generate', {
    requestId, kind: 'preparation', inputs: { offer: 'Fictional calendar service', buyer: 'A dispatch manager' },
  });
  const result = await runTool('tools-model-route');
  assert.equal(result.status, 200, JSON.stringify(result.data));
  assert.equal(result.data.tool.document.title, draft.title);
  assert.deepEqual(modelsUsed, [textModel, textModel, coachingModel, toolsModel]);

  const inherited = await app.api(owner, route, {
    revision: published.data.revision, settings: { ...published.data.settings, coachingModel: null, toolsModel: null },
  }, 'PUT');
  assert.equal(inherited.status, 200);
  assert.equal(inherited.data.settings.coachingModel, null);
  assert.equal(inherited.data.settings.toolsModel, null);
  assert.equal((await runTool('tools-model-inherits-default')).status, 200);
  assert.equal(modelsUsed.at(-1), textModel);
});

test('text and voice pause independently and a daily account limit follows the owner into demo mode', async t => {
  const route = '/api/admin/ai';
  const app = await fixture(t, { verified: true });
  const owner = await app.browser(), learner = await app.browser();
  app.owners.add(owner.account.id);
  const demo = await app.demoBrowser(owner);
  const ownerCall = await app.session(owner), demoCall = await app.session(demo), learnerCall = await app.session(learner);
  const learnerTicket = await app.ticket(learner, learnerCall);
  const { data: current } = await app.api(owner, route, undefined, 'GET');
  const textPaused = await app.api(owner, route, {
    revision: current.revision,
    settings: { ...current.settings, dailyLimit: 8, perAccountDailyLimit: 1, textEnabled: false },
  }, 'PUT');
  assert.equal(textPaused.status, 200);
  const send = (visitor, call, requestId) => app.api(visitor, `/api/sessions/${call.id}/message`, {
    text: 'How do you handle last-minute appointment changes?', requestId,
  });
  const textDenied = await send(learner, learnerCall, 'text-paused');
  assert.equal(textDenied.status, 429);
  assert.equal(textDenied.data.error.code, 'HOSTED_TEXT_AI_PAUSED');
  assert.equal(app.providerCalls, 0);
  assert.equal(app.database.requests, 0);

  const ownerLive = app.connect(owner, await app.ticket(owner, ownerCall));
  await ownerLive.wait('ready');
  ownerLive.client.send(JSON.stringify({ type: 'hangup' }));
  await ownerLive.wait('ended');
  await until(() => app.database.leases.size === 0);
  assert.equal(app.upstreams.length, 1);
  assert.equal(app.database.requests, 1);

  const voicePaused = await app.api(owner, route, {
    revision: textPaused.data.revision,
    settings: { ...textPaused.data.settings, liveEnabled: false, textEnabled: true },
  }, 'PUT');
  assert.equal(voicePaused.status, 200);
  const newLive = await app.api(learner, `/api/sessions/${learnerCall.id}/live`, {});
  assert.equal(newLive.status, 429);
  assert.equal(newLive.data.error.code, 'HOSTED_LIVE_AI_PAUSED');
  assert.equal(await app.connect(learner, learnerTicket).rejected(), 429);
  assert.equal(app.upstreams.length, 1);
  await until(() => app.database.leases.size === 0);
  assert.equal(app.database.requests, 1, 'Paused calls do not reserve provider usage.');

  const demoDenied = await send(demo, demoCall, 'demo-owner-limit');
  assert.equal(demoDenied.status, 429);
  assert.equal(demoDenied.data.error.code, 'HOSTED_ACCOUNT_LIMIT');
  assert.equal((await send(learner, learnerCall, 'unaffected-learner')).status, 200);
  assert.equal(app.providerCalls, 1);
  assert.equal(app.database.requests, 2);
});

test('an HTTP write holds only its workspace lease and releases it before delivering the response', async t => {
  let completeProvider;
  const provider = new Promise(resolve => { completeProvider = resolve; });
  const app = await fixture(t, { fetchImpl: () => provider }), first = await app.browser(), second = await app.browser();
  const call = await app.session(first);
  const pending = app.api(first, `/api/sessions/${call.id}/message`, { text: 'What is your current process?', requestId: 'held-write' });
  await until(() => app.providerCalls === 1);
  assert.equal((await app.api(first, '/api/workspace', { name: 'Busy writer' }, 'PUT')).status, 409);
  assert.equal((await app.api(second, '/api/workspace', { name: 'Independent writer' }, 'PUT')).status, 200);
  completeProvider(candidate('We use a spreadsheet.'));
  assert.equal((await pending).status, 200);
  assert.equal(app.database.leases.has(first.id), false, 'The next action can acquire its lease as soon as the response arrives.');
  assert.equal((await app.api(first, '/api/workspace', { name: 'Next action' }, 'PUT')).status, 200);
  for (const acquired of app.database.acquired) assert.equal(app.database.released.filter(item => item.holder === acquired.holder).length, 1);
});

test('app initialization failure and a browser abort during initialization release their HTTP leases', async t => {
  let failure = false, gate = null;
  const app = await fixture(t, { beforeFactory: async () => { if (failure) throw new Error(`Sensitive internals ${ENV.GEMINI_API_KEY}`); if (gate) await gate; } });
  const visitor = await app.browser();
  failure = true;
  const failed = await app.api(visitor, '/api/workspace', { name: 'Unavailable' }, 'PUT');
  assert.equal(failed.status, 503); assert.doesNotMatch(JSON.stringify(failed.data), /Sensitive internals|fake_router_test/);
  assert.equal(app.database.leases.size, 0);
  failure = false; let resume; gate = new Promise(resolve => { resume = resolve; });
  const pending = app.rawRequest('/api/workspace', { method: 'PUT', headers: { cookie: visitor.cookie, 'x-csrf-token': visitor.csrf }, body: { name: 'Aborted initialization' } });
  const rejected = pending.response.catch(() => null);
  await until(() => app.database.leases.has(visitor.id));
  pending.request.destroy();
  await rejected; await until(() => app.database.leases.size === 0);
  gate = null; resume();
  await delay(15);
  for (const acquired of app.database.acquired) assert.equal(app.database.released.filter(item => item.holder === acquired.holder).length, 1);
});

test('private single-use live tickets survive an attempted cross-workspace use and release closed call leases', async t => {
  const app = await fixture(t), first = await app.browser(), second = await app.browser();
  const call = await app.session(first), ticket = await app.ticket(first, call);
  assert.equal(await app.connect(second, ticket).rejected(), 401);
  await until(() => app.database.leases.size === 0);
  assert.equal(app.database.requests, 0);
  const live = app.connect(first, ticket); await live.wait('ready');
  assert.equal(app.database.leases.has(first.id), true); assert.equal(app.database.requests, 1);
  live.client.send('{"type":"hangup"}');
  await live.wait('ended'); await until(() => app.database.leases.size === 0);
  assert.equal((await app.api(first, '/api/workspace', { name: 'After hangup' }, 'PUT')).status, 200);
  assert.equal(await app.connect(first, ticket).rejected(), 401);
  await until(() => app.database.leases.size === 0);
  for (const acquired of app.database.acquired) assert.equal(app.database.released.filter(item => item.holder === acquired.holder).length, 1);
});

test('failed upstream setup releases the live lease and preserves a usable saved call', async t => {
  const app = await fixture(t, { liveConnector: () => { throw new Error('Fictional upstream setup failure.'); } });
  const visitor = await app.browser(), call = await app.session(visitor);
  const live = app.connect(visitor, await app.ticket(visitor, call));
  await live.wait('ended'); await until(() => app.database.leases.size === 0);
  const saved = await app.api(visitor, `/api/sessions/${call.id}`, undefined, 'GET');
  assert.equal(saved.status, 200); assert.equal(saved.data.session.liveCall.active, false);
  assert.equal(app.database.requests, 1);
  for (const acquired of app.database.acquired) assert.equal(app.database.released.filter(item => item.holder === acquired.holder).length, 1);
});

test('disconnecting before live dispatch or during unfinished provider setup does not strand editing leases', async t => {
  let gate = null, resume;
  const app = await fixture(t, { beforeFactory: async () => { if (gate) await gate; }, liveConnector: () => new FakeGoogle({ open: false }) });
  const visitor = await app.browser(), call = await app.session(visitor), ticket = await app.ticket(visitor, call);
  gate = new Promise(resolve => { resume = resolve; });
  const before = app.connect(visitor, ticket);
  await until(() => app.database.leases.has(visitor.id));
  before.client.terminate();
  try { await until(() => app.database.leases.size === 0); }
  finally { gate = null; resume(); }
  await delay(15);
  assert.equal(app.database.requests, 0, 'A call canceled before dispatch never reserves a provider request.');
  const during = app.connect(visitor, ticket);
  await until(() => during.client.readyState === WebSocket.OPEN);
  during.client.terminate(); await until(() => app.database.leases.size === 0);
  assert.equal(app.database.requests, 1);
  for (const acquired of app.database.acquired) assert.equal(app.database.released.filter(item => item.holder === acquired.holder).length, 1);
});

test('signing out revokes protected HTTP access and closes an existing voice connection without deleting account progress', async t => {
  const app = await fixture(t), visitor = await app.browser(), call = await app.session(visitor);
  const live = app.connect(visitor, await app.ticket(visitor, call)); await live.wait('ready');
  assert.equal(app.database.leases.has(visitor.id), true);
  assert.equal((await app.api(visitor, '/api/auth/sign-out', {})).status, 200);
  const denied = await app.api(visitor, '/api/bootstrap', undefined, 'GET');
  assert.equal(denied.status, 401); assert.equal(denied.data.error.code, 'AUTH_REQUIRED');
  await live.wait('ended'); await until(() => app.database.leases.size === 0);
  assert.equal(await app.connect(visitor, { websocketPath: '/api/live?ticket=unused' }).rejected(), 401);
  const resumed = await app.browser(visitor.account.id);
  const saved = await app.api(resumed, `/api/sessions/${call.id}`, undefined, 'GET');
  assert.equal(saved.status, 200); assert.equal(saved.data.session.liveCall.active, false);
  assert.equal(resumed.id, visitor.id);
});

test('session expiry rejects new private requests and ends a live call’s provider connection', async t => {
  const app = await fixture(t), visitor = await app.browser(), call = await app.session(visitor);
  const live = app.connect(visitor, await app.ticket(visitor, call)); await live.wait('ready');
  app.expire(visitor);
  assert.equal((await app.api(visitor, '/api/workspace', undefined, 'GET')).status, 401);
  await live.wait('ended'); await until(() => app.database.leases.size === 0);
  assert.equal(app.upstreams[0].readyState, 3);
  assert.equal(app.database.requests, 1);
});


test('public auth capabilities expose flags without credentials and account callbacks can arrive from email or Google', async t => {
  const app = await fixture(t);
  const config = await app.request('/api/auth-config');
  assert.equal(config.status, 200);
  assert.deepEqual(config.data, { email: { enabled: false, verificationRequired: false }, socialProviders: { google: false } });
  assert.equal(JSON.stringify(config.data).includes(ENV.GEMINI_API_KEY), false);
  for (const route of ['/api/auth/callback/google?code=fictional&state=fictional', '/api/auth/verify-email?token=fictional', '/api/auth/reset-password/fictional-token']) {
    const callback = await app.request(route, { headers: { origin: undefined, 'sec-fetch-site': 'cross-site' } });
    assert.equal(callback.status, 404, 'The trusted-host callback reaches the auth adapter, which rejects the fictional token.');
  }
  assert.equal((await app.request('/api/bootstrap', { headers: { origin: undefined, 'sec-fetch-site': 'cross-site' } })).status, 403);
  assert.equal((await app.request('/api/auth/callback/google', { headers: { host: 'foreign.example', origin: undefined, 'sec-fetch-site': 'cross-site' } })).status, 403);
});

test('suspended and canceled accounts cannot use private APIs or open voice, and suspension stops an existing call', async t => {
  const app = await fixture(t), visitor = await app.browser(), call = await app.session(visitor);
  const ticket = await app.ticket(visitor, call), live = app.connect(visitor, ticket);
  await live.wait('ready');
  app.statuses.set(visitor.account.id, 'suspended');
  const denied = await app.api(visitor, '/api/bootstrap', undefined, 'GET');
  assert.equal(denied.status, 403); assert.equal(denied.data.error.code, 'ACCOUNT_SUSPENDED');
  await live.wait('ended'); await until(() => app.database.leases.size === 0);
  assert.equal(await app.connect(visitor, ticket).rejected(), 403);
  assert.equal((await app.api(visitor, '/api/admin/access', undefined, 'GET')).data.access.allowed, false);
  app.statuses.set(visitor.account.id, 'access_canceled');
  assert.equal((await app.api(visitor, '/api/bootstrap', undefined, 'GET')).data.error.code, 'ACCOUNT_ACCESS_CANCELED');
  app.statuses.delete(visitor.account.id);
  assert.equal((await app.api(visitor, `/api/sessions/${call.id}`, undefined, 'GET')).status, 200);
});

test('access is checked again after initialization so suspension cannot race a waiting workspace write', async t => {
  let gate, resume;
  const app = await fixture(t, { beforeFactory: async () => { if (gate) await gate; } });
  const visitor = await app.browser();
  gate = new Promise(resolve => { resume = resolve; });
  const pending = app.api(visitor, '/api/workspace', { name: 'Must never persist' }, 'PUT');
  await until(() => app.database.leases.has(visitor.id));
  app.statuses.set(visitor.account.id, 'suspended'); gate = null; resume();
  assert.equal((await pending).status, 403);
  assert.equal(app.database.leases.size, 0);
  assert.notEqual(app.database.states.get(visitor.id)?.workspace?.name, 'Must never persist');
});

test('email verification gates private practice only after delivery is configured', async t => {
  const app = await fixture(t, { verified: true, env: { RESEND_API_KEY: 'fictional-email-service-key', EMAIL_FROM: 'demo@example.invalid', ACADEMY_EMAIL_READY: 'true' } });
  const visitor = await app.browser();
  visitor.account.emailVerified = false;
  const denied = await app.api(visitor, '/api/bootstrap', undefined, 'GET');
  assert.equal(denied.status, 403); assert.equal(denied.data.error.code, 'EMAIL_NOT_VERIFIED');
  visitor.account.emailVerified = true;
  assert.equal((await app.api(visitor, '/api/bootstrap', undefined, 'GET')).status, 200);
});
