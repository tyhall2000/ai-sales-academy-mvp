import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import http from 'node:http';
import { randomUUID, randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import pg from 'pg';
import { createAcademyAuth, buildAcademyAuthOptions } from '../cloud-auth.mjs';

const ENV = { NODE_ENV: 'production', APP_ORIGIN: 'https://auth.example', ACADEMY_SESSION_SECRET: 'a'.repeat(64), VERCEL: '1' };

test('email/password auth uses namespaced durable sessions, database rate limits and secure uncached cookies', () => {
  const options = buildAcademyAuthOptions({ env: ENV, pool: {} });
  assert.equal(options.emailAndPassword.minPasswordLength, 10);
  assert.equal(options.emailAndPassword.maxPasswordLength, 128);
  assert.equal(options.emailAndPassword.requireEmailVerification, false);
  assert.equal(options.emailAndPassword.sendResetPassword, undefined);
  assert.equal(options.session.cookieCache.enabled, false);
  assert.equal(options.rateLimit.storage, 'database');
  assert.equal(options.advanced.defaultCookieAttributes.httpOnly, true);
  assert.equal(options.advanced.defaultCookieAttributes.secure, true);
  assert.equal(options.advanced.cookiePrefix, 'academy_auth');
  assert.equal(options.advanced.trustedProxyHeaders, false);
  assert.deepEqual(options.advanced.ipAddress.ipAddressHeaders, ['x-vercel-forwarded-for', 'x-real-ip']);
  assert.deepEqual(options.baseURL.allowedHosts, ['auth.example']);
  assert.deepEqual(options.trustedOrigins, ['https://auth.example']);
  assert([options.user.modelName, options.session.modelName, options.account.modelName, options.verification.modelName, options.rateLimit.modelName].every((name) => name.startsWith('academy_auth_')));
});

test('auth rejects wildcard or foreign base origins and supports a secret override without exposing either secret', () => {
  assert.throws(() => buildAcademyAuthOptions({ env: ENV, pool: {}, origins: ['https://*.example'] }), { code: 'AUTH_UNAVAILABLE' });
  assert.throws(() => buildAcademyAuthOptions({ env: { ...ENV, BETTER_AUTH_URL: 'https://foreign.example' }, pool: {} }), { code: 'AUTH_UNAVAILABLE' });
  assert.throws(() => buildAcademyAuthOptions({ env: { ...ENV, ACADEMY_SESSION_SECRET: 'short' }, pool: {} }), { code: 'AUTH_UNAVAILABLE' });
  assert.throws(() => buildAcademyAuthOptions({ env: ENV, pool: {}, origins: ['http://localhost:4317'] }), { code: 'AUTH_UNAVAILABLE' });
  const options = buildAcademyAuthOptions({ env: { ...ENV, BETTER_AUTH_SECRET: 'b'.repeat(64) }, pool: {} });
  assert.equal(options.secret, 'b'.repeat(64));
});

function dispatchFacade(auth, { method = 'POST', host = 'auth.example', origin = 'https://auth.example', chunks = [], headers = {} } = {}) {
  return new Promise((resolve) => {
    const req = Readable.from(chunks);
    req.method = method; req.url = '/api/auth/sign-in/email'; req.headers = { host, origin, 'content-type': 'application/json', ...headers };
    const res = {
      headersSent: false, destroyed: false, headers: {},
      setHeader(name, value) { this.headers[name] = value; },
      writeHead(status) { this.status = status; this.headersSent = true; },
      end(value) { resolve({ status: this.status, body: JSON.parse(value) }); },
    };
    auth.handle(req, res);
  });
}

test('auth rejects foreign requests and oversized chunked bodies before database or password work', async () => {
  const auth = createAcademyAuth({ env: ENV, pool: {} });
  assert.equal(await auth.getSession({ headers: { host: 'auth.example' } }), null);
  assert.equal((await dispatchFacade(auth, { host: 'attacker.example' })).status, 403);
  assert.equal((await dispatchFacade(auth, { origin: 'https://attacker.example' })).status, 403);
  assert.equal((await dispatchFacade(auth, { method: 'PUT' })).status, 405);
  const over = await dispatchFacade(auth, { chunks: [Buffer.alloc(8192, 'x'), Buffer.alloc(8193, 'x')], headers: { 'transfer-encoding': 'chunked' } });
  assert.equal(over.status, 413);
  assert.equal(over.body.code, 'AUTH_REQUEST_TOO_LARGE');
});

test('real isolated Neon auth: signup, hashed password, cross-browser login, logout revocation and expiry', { skip: process.env.RUN_CLOUD_AUTH_SMOKE !== '1', timeout: 90000 }, async (t) => {
  if (!process.env.DATABASE_URL) throw new Error('The isolated auth smoke requires a configured database.');
  const secret = (await fs.readFile(new URL('../.local-data/hosting-session-secret', import.meta.url), 'utf8')).trim();
  const origin = 'https://auth-smoke.example';
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 3, connectionTimeoutMillis: 10000, idleTimeoutMillis: 1000, allowExitOnIdle: true });
  pool.on('error', () => {});
  const auth = createAcademyAuth({ env: { ...process.env, NODE_ENV: 'test', VERCEL: '', APP_ORIGIN: origin, BETTER_AUTH_URL: undefined, BETTER_AUTH_SECRET: undefined, ACADEMY_SESSION_SECRET: secret }, pool, origins: [origin] });
  const server = http.createServer((req, res) => { auth.handle(req, res); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const userIds = [];
  const ipBytes = randomBytes(2);
  const testIP = `198.18.${ipBytes[0]}.${ipBytes[1]}`;
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    try {
      if (userIds.length) {
        await pool.query('DELETE FROM "academy_auth_session" WHERE "userId" = ANY($1::text[])', [userIds]);
        await pool.query('DELETE FROM "academy_auth_account" WHERE "userId" = ANY($1::text[])', [userIds]);
        await pool.query('DELETE FROM "academy_auth_user" WHERE "id" = ANY($1::text[])', [userIds]);
      }
      await pool.query('DELETE FROM "academy_auth_rate_limit" WHERE "key" LIKE $1', [`${testIP}|%`]);
    } catch { throw new Error('Isolated authentication smoke rows could not be fully cleaned up. No shared tables were removed.'); }
    finally { await pool.end(); }
  });
  function request(route, body, cookie = '') {
    return new Promise((resolve, reject) => {
      const text = body === undefined ? undefined : JSON.stringify(body);
      const req = http.request({ hostname: '127.0.0.1', port: server.address().port, path: `/api/auth/${route}`, method: body === undefined ? 'GET' : 'POST', headers: { host: 'auth-smoke.example', origin, 'x-forwarded-for': testIP, ...(cookie ? { cookie } : {}), ...(text ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) } : {}) } }, (res) => {
        let output = ''; res.on('data', (chunk) => { output += chunk; });
        res.on('end', () => { try { resolve({ status: res.statusCode, body: JSON.parse(output), cookies: res.headers['set-cookie'] ?? [] }); } catch { reject(new Error('The isolated auth response was not JSON.')); } });
      });
      req.on('error', () => reject(new Error('The isolated authentication HTTP request failed.')));
      req.end(text);
    });
  }
  const cookieFor = (response) => response.cookies.map((value) => value.split(';')[0]).join('; ');
  const sessionFor = (cookie) => auth.getSession({ headers: { host: 'auth-smoke.example', origin, cookie } });
  await Promise.all([auth.initialize(), auth.initialize()]);
  assert.equal((await request('ok')).status, 200);
  const email = `smoke-${randomUUID()}@example.invalid`;
  const password = randomBytes(32).toString('base64url');
  const weak = await request('sign-up/email', { name: 'Isolated Auth Smoke', email, password: 'short' });
  assert.equal(weak.status, 400);
  const signup = await request('sign-up/email', { name: 'Isolated Auth Smoke', email, password });
  assert.equal(signup.status, 200);
  userIds.push(signup.body.user.id);
  assert(signup.cookies.some((value) => value.includes('HttpOnly') && value.includes('Secure')));
  const firstCookie = cookieFor(signup);
  const first = await sessionFor(firstCookie);
  assert.equal(first.user.id, signup.body.user.id);
  assert.equal(first.session.token, undefined);
  const hashes = await pool.query('SELECT password FROM "academy_auth_account" WHERE "userId" = $1', [first.user.id]);
  assert(hashes.rows[0].password && hashes.rows[0].password !== password);
  assert.equal((await request('sign-in/email', { email, password: randomBytes(24).toString('base64url') })).status, 401);
  const secondLogin = await request('sign-in/email', { email, password });
  assert.equal(secondLogin.status, 200);
  const secondCookie = cookieFor(secondLogin);
  const second = await sessionFor(secondCookie);
  assert.equal(second.user.id, first.user.id);
  assert.notEqual(second.session.id, first.session.id);
  assert.equal((await request('sign-out', {}, firstCookie)).status, 200);
  assert.equal(await sessionFor(firstCookie), null, 'Logout must revoke the old cookie immediately without cache.');
  assert.equal((await sessionFor(secondCookie)).user.id, first.user.id, 'A separate browser session stays valid.');
  await pool.query('UPDATE "academy_auth_session" SET "expiresAt" = NOW() - INTERVAL \'1 second\' WHERE id = $1', [second.session.id]);
  assert.equal(await sessionFor(secondCookie), null);
});
