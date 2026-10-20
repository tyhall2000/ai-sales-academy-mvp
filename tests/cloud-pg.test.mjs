import test from 'node:test';
import assert from 'node:assert/strict';
import { cloudPostgresOptions, createCloudPostgresPool, postgresSql } from '../cloud-pg.mjs';
import { createAcademyAuth } from '../cloud-auth.mjs';
import { createAcademyAdmin } from '../cloud-admin.mjs';

const ENV = { NODE_ENV: 'production', DATABASE_URL: 'postgresql://test-user:test-password@pooler.example:6543/postgres?sslmode=require' };

test('external database connections force verified TLS and small reusable pools without leaking driver details', () => {
  for (const mode of ['disable', 'prefer', 'require', 'no-verify']) {
    const options = cloudPostgresOptions({ ...ENV, DATABASE_URL: ENV.DATABASE_URL.replace('require', mode) });
    assert.equal(new URL(options.connectionString).searchParams.get('sslmode'), 'verify-full');
    assert.equal(options.max, 1);
    assert.equal(options.connectionTimeoutMillis, 10000);
    assert.equal(options.idleTimeoutMillis, 10000);
    assert.equal(options.allowExitOnIdle, true);
  }
  assert.equal(new URL(cloudPostgresOptions({ ...ENV, DATABASE_URL: 'postgres://test@localhost/db?sslmode=disable' }).connectionString).searchParams.get('sslmode'), 'verify-full');
  assert.equal(new URL(cloudPostgresOptions({ NODE_ENV: 'test', DATABASE_URL: 'postgres://test@127.0.0.1/db?sslmode=disable' }).connectionString).searchParams.get('sslmode'), 'disable');
  for (const value of ['', 'not-a-url-with-private-details', 'https://private.example', 'postgres://test@private.example/db#fragment']) {
    assert.throws(() => cloudPostgresOptions({ ...ENV, DATABASE_URL: value }), (error) => error.message === 'The server database connection is unavailable.' && error.cause === undefined);
  }
});

test('explicit server CA remains verified and cannot be overwritten by connection-string SSL flags', () => {
  const options = cloudPostgresOptions({ ...ENV, DATABASE_URL: `${ENV.DATABASE_URL}&sslrootcert=unused&sslcert=unused&sslkey=unused`, DATABASE_SSL_CA: '-----BEGIN CERTIFICATE-----\\nfictional-test-certificate\\n-----END CERTIFICATE-----' });
  assert.equal(options.ssl.rejectUnauthorized, true);
  assert(options.ssl.ca.includes('\nfictional-test-certificate\n'));
  for (const flag of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey']) assert.equal(new URL(options.connectionString).searchParams.has(flag), false);
  assert.throws(() => cloudPostgresOptions({ ...ENV, DATABASE_SSL_CA: 'not-a-certificate' }), /server database connection is unavailable/);
});

test('pool instances stay separate, attach to Vercel once per pool and suppress raw error details', () => {
  const instances = [], attached = [];
  class Pool {
    constructor(options) { this.options = options; this.listeners = {}; instances.push(this); }
    on(event, callback) { this.listeners[event] = callback; }
  }
  const first = createCloudPostgresPool({ env: { ...ENV, VERCEL: '1' }, Pool, attach: pool => attached.push(pool) });
  const second = createCloudPostgresPool({ env: { ...ENV, VERCEL: '1' }, Pool, attach: pool => attached.push(pool) });
  assert.notEqual(first, second);
  assert.deepEqual(attached, instances);
  assert.doesNotThrow(() => first.listeners.error(new Error('private connection details')));
  assert.throws(() => createCloudPostgresPool({ env: ENV, Pool: class { constructor() { throw new Error('postgres://private-credentials'); } } }), (error) => !error.message.includes('credentials') && error.cause === undefined);
});

test('tagged SQL keeps hostile values parameterized and uses unnamed PostgreSQL queries', async () => {
  const calls = [];
  const row = { state: { sessions: [] }, version: '4' };
  const pool = { async query(...args) { calls.push(args); return { rows: [row] }; } };
  const sql = postgresSql(pool);
  const hostile = "workspace'; DROP TABLE academy_workspaces; --";
  assert.deepEqual(await sql`SELECT state FROM academy_workspaces WHERE workspace_id = ${hostile} AND version = ${4}`, [row]);
  assert.equal(calls[0][0], 'SELECT state FROM academy_workspaces WHERE workspace_id = $1 AND version = $2');
  assert.deepEqual(calls[0][1], [hostile, 4]);
  assert.equal(calls[0].length, 2, 'No statement name or prepare configuration is introduced.');
  await assert.rejects(sql('SELECT unsafe'), /server database connection is unavailable/);
  assert.equal(calls.length, 1);
});

test('authentication and administration never close caller-owned pools, and closing is idempotent', async () => {
  let ended = 0;
  const pool = { async end() { ended++; } };
  const auth = createAcademyAuth({ env: { APP_ORIGIN: 'https://auth.example', ACADEMY_SESSION_SECRET: 'x'.repeat(64) }, pool });
  const admin = createAcademyAdmin({ env: {}, pool });
  await Promise.all([auth.close(), auth.close(), admin.close(), admin.close()]);
  assert.equal(ended, 0);
  await assert.rejects(auth.initialize(), { code: 'AUTH_UNAVAILABLE' });
  await assert.rejects(admin.initialize(), { code: 'ADMIN_UNAVAILABLE' });
});
