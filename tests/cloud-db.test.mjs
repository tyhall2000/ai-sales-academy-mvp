import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { createCloudDatabase, CloudDatabaseError } from '../cloud-db.mjs';
import { createCloudPostgresPool, postgresSql } from '../cloud-pg.mjs';

function mockSql(handler = () => []) {
  const calls = [];
  const sql = async (strings, ...values) => {
    assert(Array.isArray(strings) && Object.hasOwn(strings, 'raw'), 'SQL must be a tagged template.');
    const text = strings.join('?').replace(/\s+/g, ' ').trim();
    calls.push({ text, values });
    return text.startsWith('CREATE ') ? [] : handler(text, values);
  };
  return { sql, calls };
}

test('schema initialization coalesces concurrent callers and database errors never expose credentials', async () => {
  const mocked = mockSql();
  const db = createCloudDatabase({ sql: mocked.sql });
  await Promise.all([db.initialize(), db.initialize(), db.initialize()]);
  assert.equal(mocked.calls.filter((call) => call.text.startsWith('CREATE TABLE')).length, 6);
  assert(mocked.calls.every((call) => call.values.length === 0));
  const bad = createCloudDatabase({ sql: async () => { throw new Error('postgresql://secret-user:secret-password@private.example/database'); } });
  await assert.rejects(() => bad.initialize(), (error) => {
    assert(error instanceof CloudDatabaseError);
    assert.equal(error.status, 503);
    assert(!error.message.includes('secret'));
    assert(!error.message.includes('private.example'));
    assert.equal(error.cause, undefined);
    return true;
  });
});

test('PostgreSQL pool adapter preserves row semantics, owns only its created pool and closes once', async () => {
  let created = 0; let ended = 0; const queries = [];
  const pool = {
    async query(text, values) { queries.push({ text, values }); return { rows: text.includes('RETURNING holder') ? [{ holder: 'holder-a' }] : [] }; },
    async end() { ended++; },
  };
  const db = createCloudDatabase({ env: {}, createPool: () => { created++; return pool; } });
  await Promise.all([db.initialize(), db.initialize()]);
  assert.equal(created, 1);
  assert.equal(await db.acquireLease('workspace-a', 'holder-a'), true);
  const lease = queries.find(query => query.text.includes('INSERT INTO academy_leases'));
  assert.match(lease.text, /VALUES \(\$1, \$2, clock_timestamp\(\) \+ \(\$3/);
  assert.deepEqual(lease.values, ['workspace-a', 'holder-a', 90]);
  await Promise.all([db.close(), db.close()]);
  assert.equal(ended, 1);
  await assert.rejects(db.initialize(), { code: 'CLOUD_STORAGE_UNAVAILABLE' });
  const supplied = createCloudDatabase({ pool });
  await supplied.initialize(); await supplied.close();
  assert.equal(ended, 1, 'Injected pools remain owned by their caller.');
  const tagged = createCloudDatabase({ sql: mockSql().sql });
  await tagged.initialize(); await tagged.close();
});

test('leases claim only expired or same-holder locks, release by holder, and keep identifiers parameterized', async () => {
  let claim = 0;
  const mocked = mockSql((text, values) => {
    if (text.startsWith('INSERT INTO academy_leases')) { claim++; return claim === 2 ? [] : [{ holder: values[1] }]; }
    if (text.startsWith('DELETE FROM academy_leases')) return [];
    return [];
  });
  const db = createCloudDatabase({ sql: mocked.sql });
  assert.equal(await db.acquireLease('workspace-a', 'holder-a'), true);
  assert.equal(await db.acquireLease('workspace-a', 'holder-b'), false);
  assert.equal(await db.acquireLease('workspace-a', 'holder-a', 300), true);
  assert.equal(await db.releaseLease('workspace-a', 'holder-b'), false);
  const query = mocked.calls.find((call) => call.text.startsWith('INSERT INTO academy_leases'));
  assert.match(query.text, /expires_at <= clock_timestamp\(\) OR academy_leases.holder = EXCLUDED.holder/);
  assert(!query.text.includes('workspace-a'));
  assert.deepEqual(query.values, ['workspace-a', 'holder-a', 90]);
  await assert.rejects(() => db.acquireLease('workspace-a', 'holder-a', 10000), { code: 'CLOUD_INVALID_LEASE' });
});

test('read-only state preserves live calls; leased state recovers stale flags and writes require lease plus optimistic version', async () => {
  const stored = { version: 1, sessions: [{ id: 'call-a', status: 'assessing', liveCall: { active: true } }], profile: {} };
  let updates = 0;
  const mocked = mockSql((text, values) => {
    if (text.startsWith('SELECT w.state')) return [{ state: stored, version: '4', lease_holder: values[2] || null }];
    if (text.startsWith('UPDATE academy_workspaces')) { updates++; return updates === 1 ? [{ version: '5' }] : []; }
    return [];
  });
  const db = createCloudDatabase({ sql: mocked.sql });
  const reader = db.persistence('workspace-a');
  const read = await reader.readState({});
  assert.equal(read.sessions[0].liveCall.active, true);
  await assert.rejects(() => reader.writeState(read), { status: 403, code: 'CLOUD_READ_ONLY' });
  const writer = db.persistence('workspace-a', 'holder-a');
  await assert.rejects(() => writer.writeState(stored), { code: 'CLOUD_STATE_CONFLICT' });
  const recovered = await writer.readState({});
  assert.equal(recovered.sessions[0].status, 'active');
  assert.equal(recovered.sessions[0].liveCall.active, false);
  assert.equal(stored.sessions[0].liveCall.active, true, 'Recovery must not mutate the database response object.');
  await writer.writeState(recovered);
  await assert.rejects(() => writer.writeState(recovered), { code: 'CLOUD_STATE_CONFLICT' });
  const writes = mocked.calls.filter((call) => call.text.startsWith('UPDATE academy_workspaces'));
  assert.equal(writes[0].values[2], 4);
  assert.equal(writes[1].values[2], 5);
  assert(writes.every((call) => call.text.includes('AND EXISTS') && call.text.includes('l.holder = ?') && call.text.includes('l.expires_at > clock_timestamp()')));
});

test('missing workspaces insert only through a live matching lease and reject racing first writes', async () => {
  const mocked = mockSql((text) => {
    if (text.startsWith('SELECT w.state')) return [{ state: null, version: null, lease_holder: 'holder-a' }];
    if (text.startsWith('INSERT INTO academy_workspaces')) return [];
    return [];
  });
  const db = createCloudDatabase({ sql: mocked.sql });
  const writer = db.persistence('workspace-a', 'holder-a');
  const fallback = { version: 1, sessions: [], profile: {} };
  assert.deepEqual(await writer.readState(fallback), fallback);
  await assert.rejects(() => writer.writeState(fallback), { code: 'CLOUD_STATE_CONFLICT' });
  const insert = mocked.calls.find((call) => call.text.startsWith('INSERT INTO academy_workspaces'));
  assert.match(insert.text, /FROM academy_leases/);
  assert.match(insert.text, /ON CONFLICT \(workspace_id\) DO NOTHING/);
});

test('live tickets store a hash, are workspace-bound, and consume atomically exactly once', async () => {
  const tickets = new Map();
  const mocked = mockSql((text, values) => {
    if (text.startsWith('WITH expired')) tickets.set(values[1], { workspace: values[2], ticket: JSON.parse(values[3]) });
    if (text.startsWith('DELETE FROM academy_live_tickets')) {
      const row = tickets.get(values[0]);
      if (!row || row.workspace !== values[1]) return [];
      tickets.delete(values[0]); return [{ ticket: row.ticket }];
    }
    return [];
  });
  const db = createCloudDatabase({ sql: mocked.sql });
  const ticket = { sessionId: 'session-a', model: 'gemini-3.8-live', voice: 'Kore', expiresAt: Date.now() + 60000 };
  const token = await db.issueTicket('workspace-a', ticket);
  assert.match(token, /^[a-zA-Z0-9_-]{43}$/);
  const issued = mocked.calls.find((call) => call.text.startsWith('WITH expired'));
  assert(!issued.values.includes(token));
  assert.equal(issued.values[1], createHash('sha256').update(token).digest('hex'));
  assert.equal(await db.consumeTicket('workspace-b', token), null);
  assert.deepEqual(await db.consumeTicket('workspace-a', token), ticket);
  assert.equal(await db.consumeTicket('workspace-a', token), null);
  assert.equal(await db.consumeTicket('workspace-a', 'invalid'), null);
  assert(mocked.calls.some((call) => call.text.includes('DELETE FROM academy_live_tickets') && call.text.includes('expires_at > clock_timestamp() RETURNING ticket')));
});

test('global and workspace limits use one conditional atomic increment and explicit safe 429 errors', async () => {
  let globalCalls = 0; let rateCalls = 0;
  const mocked = mockSql((text) => {
    if (text.startsWith('INSERT INTO academy_daily_usage')) return ++globalCalls === 1 ? [{ requests: 1 }] : [];
    if (text.startsWith('INSERT INTO academy_rate_usage')) return ++rateCalls === 1 ? [{ requests: 1 }] : [];
    return [];
  });
  const db = createCloudDatabase({ sql: mocked.sql });
  assert.deepEqual(await db.reserveRequest({ dailyLimit: 1 }), { requests: 1, limit: 1 });
  await assert.rejects(() => db.reserveRequest({ dailyLimit: 1 }), { status: 429, code: 'CLOUD_DAILY_LIMIT' });
  assert.deepEqual(await db.rateRequest('workspace-a', 1), { requests: 1, limit: 1 });
  await assert.rejects(() => db.rateRequest('workspace-a', 1), { status: 429, code: 'CLOUD_RATE_LIMIT' });
  const global = mocked.calls.find((call) => call.text.startsWith('INSERT INTO academy_daily_usage'));
  assert.match(global.text, /ON CONFLICT \(usage_day\) DO UPDATE SET requests = academy_daily_usage.requests \+ 1 WHERE academy_daily_usage.requests < \?/);
  const rate = mocked.calls.find((call) => call.text.startsWith('INSERT INTO academy_rate_usage'));
  assert.deepEqual(rate.values, ['workspace-a', 1]);
});

test('account workspaces stay stable across browsers and never claim another account’s legacy workspace', async () => {
  const accounts = new Map();
  const legacyId = randomUUID();
  const mocked = mockSql((text, values) => {
    if (text.startsWith('SELECT workspace_id')) return accounts.has(values[0]) ? [{ workspace_id: accounts.get(values[0]) }] : [];
    if (text.startsWith('INSERT INTO academy_account_workspaces')) {
      const [userId, workspaceId] = values;
      if (text.includes('ON CONFLICT DO NOTHING')) {
        if (accounts.has(userId) || [...accounts.values()].includes(workspaceId)) return [];
        accounts.set(userId, workspaceId);
      } else if (!accounts.has(userId)) accounts.set(userId, workspaceId);
      return [{ workspace_id: accounts.get(userId) }];
    }
    return [];
  });
  const db = createCloudDatabase({ sql: mocked.sql });
  assert.equal(await db.accountWorkspace('account-a', legacyId), legacyId);
  assert.equal(await db.accountWorkspace('account-a', randomUUID()), legacyId);
  const second = await db.accountWorkspace('account-b', legacyId);
  assert.notEqual(second, legacyId);
  assert.equal(await db.accountWorkspace('account-b'), second);
  const ignoredClientValue = await db.accountWorkspace('account-c', 'unverified-arbitrary-id');
  assert.match(ignoredClientValue, /^[0-9a-f-]{36}$/);
  assert.notEqual(ignoredClientValue, 'unverified-arbitrary-id');
  const legacyQuery = mocked.calls.find((call) => call.text.startsWith('INSERT INTO academy_account_workspaces') && call.values.includes(legacyId));
  assert.match(legacyQuery.text, /ON CONFLICT DO NOTHING/);
  assert(!legacyQuery.text.includes(legacyId));
});

test('real isolated PostgreSQL smoke: durable scoped state, CAS, leases and single-use tickets', { skip: process.env.RUN_CLOUD_DB_SMOKE !== '1' }, async () => {
  if (!process.env.DATABASE_URL) throw new Error('The isolated database smoke requires a configured database.');
  const pool = createCloudPostgresPool();
  const rawSql = postgresSql(pool);
  const db = createCloudDatabase({ pool });
  const workspaceId = randomUUID();
  const firstHolder = `first-${randomUUID()}`;
  const nextHolder = `next-${randomUUID()}`;
  const accountA = `account-${randomUUID()}`;
  const accountB = `account-${randomUUID()}`;
  const fallback = { version: 1, profile: { sessionCount: 0 }, sessions: [], usage: { requests: 0 } };
  try {
    await db.initialize();
    assert.equal(await db.acquireLease(workspaceId, firstHolder, 90), true);
    assert.equal(await db.acquireLease(workspaceId, nextHolder, 90), false);
    const first = db.persistence(workspaceId, firstHolder);
    assert.deepEqual(await first.readState(fallback), fallback);
    const snapshot = { ...fallback, sessions: [{ id: 'fictional-call', status: 'assessing', liveCall: { active: true } }] };
    await first.writeState(snapshot);
    const reader = db.persistence(workspaceId);
    assert.equal((await reader.readState(fallback)).sessions[0].liveCall.active, true);
    const stale = db.persistence(workspaceId, firstHolder);
    await stale.readState(fallback);
    await first.writeState({ ...snapshot, marker: 'a fresh durable version' });
    await assert.rejects(() => stale.writeState(snapshot), { code: 'CLOUD_STATE_CONFLICT' });
    const ticket = { sessionId: 'fictional-call', model: 'gemini-3.8-live', voice: 'Kore', expiresAt: Date.now() + 60000 };
    const token = await db.issueTicket(workspaceId, ticket);
    assert.equal(await db.consumeTicket(`other-${randomUUID()}`, token), null);
    assert.deepEqual(await db.consumeTicket(workspaceId, token), ticket);
    assert.equal(await db.consumeTicket(workspaceId, token), null);
    assert.equal(await db.releaseLease(workspaceId, nextHolder), false);
    assert.equal(await db.releaseLease(workspaceId, firstHolder), true);
    assert.equal(await db.acquireLease(workspaceId, nextHolder, 90), true);
    await assert.rejects(() => first.writeState(snapshot), { code: 'CLOUD_STATE_CONFLICT' });
    const next = db.persistence(workspaceId, nextHolder);
    const recovered = await next.readState(fallback);
    assert.equal(recovered.marker, 'a fresh durable version');
    assert.equal(recovered.sessions[0].status, 'active');
    assert.equal(recovered.sessions[0].liveCall.active, false);
    await next.writeState(recovered);
    assert.deepEqual(await db.rateRequest(workspaceId, 2), { requests: 1, limit: 2 });
    assert.equal(await db.accountWorkspace(accountA, workspaceId), workspaceId);
    assert.equal(await db.accountWorkspace(accountA, randomUUID()), workspaceId);
    const accountBWorkspace = await db.accountWorkspace(accountB, workspaceId);
    assert.notEqual(accountBWorkspace, workspaceId);
    const parallel = await Promise.all([db.accountWorkspace(accountB), db.accountWorkspace(accountB, randomUUID())]);
    assert.deepEqual(parallel, [accountBWorkspace, accountBWorkspace]);
  } finally {
    try {
      await rawSql`DELETE FROM academy_account_workspaces WHERE user_id = ${accountA} OR user_id = ${accountB}`;
      await rawSql`DELETE FROM academy_live_tickets WHERE workspace_id = ${workspaceId}`;
      await rawSql`DELETE FROM academy_rate_usage WHERE workspace_id = ${workspaceId}`;
      await rawSql`DELETE FROM academy_leases WHERE workspace_id = ${workspaceId}`;
      await rawSql`DELETE FROM academy_workspaces WHERE workspace_id = ${workspaceId}`;
    } catch { throw new Error('The isolated smoke rows could not be fully cleaned up. No shared tables were removed.'); }
    finally { await db.close(); await pool.end(); }
  }
});

test('ping runs a read on every call so a scheduled health check is real database activity', async () => {
  const mocked = mockSql(() => [{ '?column?': 1 }]);
  const db = createCloudDatabase({ sql: mocked.sql });
  await db.ping(); await db.ping();
  assert.equal(mocked.calls.filter((call) => call.text === 'SELECT 1').length, 2);
  const down = createCloudDatabase({ sql: async () => { throw new Error('postgresql://secret-user:secret-password@private.example/database'); } });
  await assert.rejects(() => down.ping(), (error) => error instanceof CloudDatabaseError && error.status === 503 && !error.message.includes('secret'));
});
