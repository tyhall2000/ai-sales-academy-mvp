import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import http from 'node:http';
import { randomUUID, randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import pg from 'pg';
import { createEmailVerificationToken } from 'better-auth/api';
import { createAcademyAuth, buildAcademyAuthOptions } from '../cloud-auth.mjs';
import { cloudPostgresOptions } from '../cloud-pg.mjs';

const ENV = { NODE_ENV: 'production', APP_ORIGIN: 'https://auth.example', ACADEMY_SESSION_SECRET: 'a'.repeat(64), VERCEL: '1' };
const READY_ENV = { ...ENV, RESEND_API_KEY: 'test-email-provider-credential', EMAIL_FROM: 'Academy <accounts@example.invalid>', ACADEMY_EMAIL_READY: 'true', GOOGLE_CLIENT_ID: 'test-client.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'test-google-secret-value' };

test('email/password auth uses namespaced durable sessions, database rate limits and secure uncached cookies', () => {
  const options = buildAcademyAuthOptions({ env: ENV, pool: {} });
  assert.equal(options.emailAndPassword.minPasswordLength, 10);
  assert.equal(options.emailAndPassword.maxPasswordLength, 128);
  assert.equal(options.emailAndPassword.requireEmailVerification, false);
  assert.equal(options.emailAndPassword.sendResetPassword, undefined);
  assert.equal(options.emailVerification, undefined);
  assert.deepEqual(options.socialProviders, {});
  assert.equal(options.account.encryptOAuthTokens, true);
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

test('ready account email enables verification and short lived reset links, with minimum Google scopes and no account linking', async () => {
  const deliveries = [];
  const options = buildAcademyAuthOptions({ env: READY_ENV, pool: {}, sendAccountEmail: async (message) => deliveries.push(message) });
  assert.equal(options.emailAndPassword.requireEmailVerification, true);
  assert.equal(options.emailAndPassword.autoSignIn, false);
  assert.equal(options.emailAndPassword.resetPasswordTokenExpiresIn, 1800);
  assert.equal(options.emailAndPassword.revokeSessionsOnPasswordReset, true);
  assert.equal(options.emailVerification.sendOnSignUp, true);
  assert.equal(options.emailVerification.sendOnSignIn, true);
  assert.equal(options.emailVerification.autoSignInAfterVerification, false);
  assert.equal(options.emailVerification.expiresIn, 3600);
  assert.equal(options.account.accountLinking.enabled, false);
  assert.deepEqual(options.socialProviders.google.scope, ['openid', 'email', 'profile']);
  assert.equal(options.socialProviders.google.accessType, 'online');
  assert.equal(options.socialProviders.google.prompt, 'select_account');
  assert.equal(options.socialProviders.google.includeGrantedScopes, false);
  assert.equal(options.socialProviders.google.requireEmailVerification, true);
  const data = { user: { name: 'Synthetic', email: 'sample@example.invalid' }, url: 'https://auth.example/never-requested', token: 'not-forwarded' };
  await options.emailAndPassword.sendResetPassword(data);
  await options.emailVerification.sendVerificationEmail(data);
  assert.deepEqual(deliveries.map(({ kind }) => kind), ['password-reset', 'verification']);
  assert(deliveries.every((message) => message.token === undefined && message.to === data.user.email));
});

test('auth rejects wildcard or foreign base origins and supports a secret override without exposing either secret', () => {
  assert.throws(() => buildAcademyAuthOptions({ env: ENV, pool: {}, origins: ['https://*.example'] }), { code: 'AUTH_UNAVAILABLE' });
  assert.throws(() => buildAcademyAuthOptions({ env: { ...ENV, BETTER_AUTH_URL: 'https://foreign.example' }, pool: {} }), { code: 'AUTH_UNAVAILABLE' });
  assert.throws(() => buildAcademyAuthOptions({ env: { ...ENV, ACADEMY_SESSION_SECRET: 'short' }, pool: {} }), { code: 'AUTH_UNAVAILABLE' });
  assert.throws(() => buildAcademyAuthOptions({ env: ENV, pool: {}, origins: ['http://localhost:4317'] }), { code: 'AUTH_UNAVAILABLE' });
  const options = buildAcademyAuthOptions({ env: { ...ENV, BETTER_AUTH_SECRET: 'b'.repeat(64) }, pool: {} });
  assert.equal(options.secret, 'b'.repeat(64));
});

function dispatchFacade(auth, { method = 'POST', path = '/api/auth/sign-in/email', host = 'auth.example', origin = 'https://auth.example', chunks = [], headers = {} } = {}) {
  return new Promise((resolve) => {
    const req = Readable.from(chunks);
    req.method = method; req.url = path; req.headers = { host, origin, 'content-type': 'application/json', ...headers };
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

test('unconfigured recovery and Google routes explicitly reject before database access; safe configuration contains no credentials', async () => {
  const auth = createAcademyAuth({ env: ENV, pool: {} });
  assert.deepEqual(auth.configuration(), { email: { enabled: false, verificationRequired: false }, socialProviders: { google: false } });
  for (const path of ['request-password-reset', 'send-verification-email', 'reset-password']) {
    const response = await dispatchFacade(auth, { path: `/api/auth/${path}`, chunks: ['{}'] });
    assert.equal(response.status, 503); assert.equal(response.body.code, 'EMAIL_SETUP_REQUIRED');
  }
  const google = await dispatchFacade(auth, { path: '/api/auth/sign-in/social', chunks: [JSON.stringify({ provider: 'google' })] });
  assert.equal(google.status, 503); assert.equal(google.body.code, 'GOOGLE_SETUP_REQUIRED');
  const callback = await dispatchFacade(auth, { method: 'GET', path: '/api/auth/callback/google' });
  assert.equal(callback.status, 503); assert.equal(callback.body.code, 'GOOGLE_SETUP_REQUIRED');
  const linking = await dispatchFacade(auth, { path: '/api/auth/link-social', chunks: ['{}'] });
  assert.equal(linking.status, 403); assert.equal(linking.body.code, 'ACCOUNT_LINKING_DISABLED');
  assert.equal(await auth.verifyCurrentPassword({ headers: { host: 'auth.example' } }, 'long-password'), false);
  await assert.rejects(auth.requestPasswordResetForUser({ userId: 'example', email: 'sample@example.invalid' }), { code: 'EMAIL_SETUP_REQUIRED' });
});

test('browser authentication cannot export OAuth credentials or reach unused library account APIs', async () => {
  let databaseCalls = 0;
  const auth = createAcademyAuth({ env: ENV, pool: { query() { databaseCalls++; throw new Error('The blocked route reached the database.'); } } });
  for (const [method, path] of [
    ['POST', '/api/auth/get-access-token'], ['POST', '/api/auth/refresh-token'],
    ['GET', '/api/auth/account-info'], ['GET', '/api/auth/list-accounts'],
    ['POST', '/api/auth/unlink-account'], ['POST', '/api/auth/update-user'],
    ['POST', '/api/auth/change-email'], ['POST', '/api/auth/change-password'],
    ['POST', '/api/auth/delete-user'], ['GET', '/api/auth/list-sessions'],
    ['POST', '/api/auth/revoke-session'], ['POST', '/api/auth/revoke-sessions'],
    ['POST', '/api/auth/revoke-other-sessions'], ['POST', '/api/auth/future-plugin-route'],
    ['POST', '/api/auth/%67et-access-token'], ['POST', '/api/auth/get-access-token/'],
    ['GET', '/api/auth/sign-out'], ['POST', '/api/auth/get-session'],
    ['GET', '/api/auth/reset-password/not/a/token'],
  ]) {
    const response = await dispatchFacade(auth, { method, path, headers: { cookie: 'academy_auth.session_token=fictional-cookie' }, chunks: ['{"accountId":"someone-else","userId":"another-user"}'] });
    assert.equal(response.status, 404, `${method} ${path} must be unavailable to browsers.`);
    assert.equal(response.body.code, 'AUTH_ROUTE_NOT_FOUND');
  }
  assert.equal(databaseCalls, 0, 'Rejected library routes must not initialize or query authentication storage.');
});

test('real isolated PostgreSQL auth: signup, hashed password, cross-browser login, logout revocation and expiry', { skip: process.env.RUN_CLOUD_AUTH_SMOKE !== '1', timeout: 90000 }, async (t) => {
  if (!process.env.DATABASE_URL) throw new Error('The isolated auth smoke requires a configured database.');
  const secret = (await fs.readFile(new URL('../.local-data/hosting-session-secret', import.meta.url), 'utf8')).trim();
  const origin = 'https://auth-smoke.example';
  const pool = new pg.Pool({ ...cloudPostgresOptions(), max: 3, idleTimeoutMillis: 1000 });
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

test('real isolated PostgreSQL captured email: verified access, expiration, reset single use and all-session revocation', { skip: process.env.RUN_CLOUD_AUTH_SMOKE !== '1', timeout: 90000 }, async (t) => {
  if (!process.env.DATABASE_URL) throw new Error('The isolated auth smoke requires a configured database.');
  const secret = (await fs.readFile(new URL('../.local-data/hosting-session-secret', import.meta.url), 'utf8')).trim();
  const origin = 'https://mail-smoke.example';
  const pool = new pg.Pool({ ...cloudPostgresOptions(), max: 3, idleTimeoutMillis: 1000 });
  pool.on('error', () => {});
  const deliveries = [];
  const env = { ...process.env, ...READY_ENV, NODE_ENV: 'test', VERCEL: '', DATABASE_URL: process.env.DATABASE_URL, APP_ORIGIN: origin, BETTER_AUTH_URL: undefined, BETTER_AUTH_SECRET: undefined, ACADEMY_SESSION_SECRET: secret, GOOGLE_CLIENT_ID: undefined, GOOGLE_CLIENT_SECRET: undefined };
  const auth = createAcademyAuth({ env, pool, origins: [origin], emailDelivery: { enabled: true, send: async (message) => { deliveries.push(message); } } });
  const server = http.createServer((req, res) => { auth.handle(req, res); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const userIds = [];
  const ipBytes = randomBytes(2);
  const testIP = `198.19.${ipBytes[0]}.${ipBytes[1]}`;
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    try {
      if (userIds.length) {
        await pool.query('DELETE FROM "academy_auth_verification" WHERE value = ANY($1::text[])', [userIds]);
        await pool.query('DELETE FROM "academy_auth_session" WHERE "userId" = ANY($1::text[])', [userIds]);
        await pool.query('DELETE FROM "academy_auth_account" WHERE "userId" = ANY($1::text[])', [userIds]);
        await pool.query('DELETE FROM "academy_auth_user" WHERE id = ANY($1::text[])', [userIds]);
      }
      await pool.query('DELETE FROM "academy_auth_rate_limit" WHERE "key" LIKE $1', [`${testIP}|%`]);
    } catch { throw new Error('Only isolated account email smoke rows need cleanup. No shared tables were removed.'); }
    finally { deliveries.length = 0; await pool.end(); }
  });
  function request(path, body, cookie = '') {
    return new Promise((resolve, reject) => {
      const text = body === undefined ? undefined : JSON.stringify(body);
      const req = http.request({ hostname: '127.0.0.1', port: server.address().port, path, method: body === undefined ? 'GET' : 'POST', headers: { host: 'mail-smoke.example', origin, 'x-forwarded-for': testIP, ...(cookie ? { cookie } : {}), ...(text ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) } : {}) } }, (res) => {
        let output = ''; res.on('data', (chunk) => { output += chunk; });
        res.on('end', () => {
          let body; try { body = output ? JSON.parse(output) : null; } catch { body = null; }
          resolve({ status: res.statusCode, body, cookies: res.headers['set-cookie'] ?? [], location: res.headers.location });
        });
      });
      req.on('error', () => reject(new Error('The isolated captured-email HTTP request failed.')));
      req.end(text);
    });
  }
  const route = (path) => `/api/auth/${path}`;
  const cookieFor = (response) => response.cookies.map((value) => value.split(';')[0]).join('; ');
  const headersFor = (cookie) => ({ headers: { host: 'mail-smoke.example', origin, cookie } });
  await auth.initialize();
  assert.deepEqual(auth.configuration(), { email: { enabled: true, verificationRequired: true }, socialProviders: { google: false } });
  const email = `mail-smoke-${randomUUID()}@example.invalid`;
  const password = randomBytes(32).toString('base64url');
  const signup = await request(route('sign-up/email'), { name: 'Isolated Mail Smoke', email, password, callbackURL: `${origin}/` });
  assert.equal(signup.status, 200);
  userIds.push(signup.body.user.id);
  assert.equal(cookieFor(signup), '', 'Unverified signup cannot open a session.');
  assert.equal(deliveries.length, 1);
  assert.equal(deliveries[0].kind, 'verification');
  assert.equal((await request(route('sign-in/email'), { email, password })).status, 403);
  assert.equal(deliveries.length, 2, 'Unverified sign-in sends another verification message.');
  const expired = await createEmailVerificationToken(secret, email, undefined, -10);
  const expiredVerification = await request(`${route('verify-email')}?token=${encodeURIComponent(expired)}`);
  assert.equal(expiredVerification.status, 401);
  assert.equal(expiredVerification.body.code, 'TOKEN_EXPIRED');
  const verificationURL = new URL(deliveries[0].url);
  const claims = JSON.parse(Buffer.from(verificationURL.searchParams.get('token').split('.')[1], 'base64url').toString());
  assert.equal(claims.exp - claims.iat, 3600);
  const verified = await request(`${verificationURL.pathname}${verificationURL.search}`);
  assert.equal(verified.status, 302);
  assert.equal(cookieFor(verified), '', 'Verifying an address requires explicit account sign-in.');
  const firstLogin = await request(route('sign-in/email'), { email, password });
  assert.equal(firstLogin.status, 200);
  const firstCookie = cookieFor(firstLogin);
  const first = await auth.getSession(headersFor(firstCookie));
  assert.equal(first.user.emailVerified, true);
  const secondEmail = `mail-smoke-${randomUUID()}@example.invalid`;
  const secondSignup = await request(route('sign-up/email'), { name: 'Isolated Second Mail Smoke', email: secondEmail, password, callbackURL: `${origin}/` });
  assert.equal(secondSignup.status, 200);
  userIds.push(secondSignup.body.user.id);
  const otherVerificationURL = new URL(deliveries.at(-1).url);
  const otherVerified = await request(`${otherVerificationURL.pathname}${otherVerificationURL.search}`, undefined, firstCookie);
  assert.equal(otherVerified.status, 302);
  assert.equal(cookieFor(otherVerified), '', 'A different account verification link must not overwrite the signed-in account cookie.');
  assert.equal((await auth.getSession(headersFor(firstCookie))).user.id, first.user.id);
  const repeat = await request(`${verificationURL.pathname}${verificationURL.search}`);
  assert.equal(repeat.status, 302);
  assert.equal(cookieFor(repeat), '', 'Replaying the verified JWT cannot grant a new session.');
  assert.equal(await auth.verifyCurrentPassword(headersFor(firstCookie), password), true);
  assert.equal(await auth.verifyCurrentPassword(headersFor(firstCookie), randomBytes(32).toString('base64url')), false);
  const login = await request(route('sign-in/email'), { email, password });
  assert.equal(login.status, 200);
  const secondCookie = cookieFor(login);
  assert((await auth.getSession(headersFor(secondCookie))).user.id === first.user.id);
  const unknown = await request(route('request-password-reset'), { email: `unknown-${randomUUID()}@example.invalid`, redirectTo: `${origin}/reset-password` });
  assert.equal(unknown.status, 200);
  const beforeExpired = deliveries.length;
  const resetRequest = await request(route('request-password-reset'), { email, redirectTo: `${origin}/reset-password` });
  assert.equal(resetRequest.status, 200);
  assert.deepEqual(unknown.body, resetRequest.body, 'The public reset response does not reveal whether an account exists.');
  assert.equal(deliveries.length, beforeExpired + 1);
  const expiredResetURL = new URL(deliveries.at(-1).url);
  const expiredResetToken = expiredResetURL.pathname.split('/').at(-1);
  const expiration = await pool.query('SELECT "expiresAt" FROM "academy_auth_verification" WHERE value = $1 ORDER BY "createdAt" DESC LIMIT 1', [first.user.id]);
  assert(new Date(expiration.rows[0].expiresAt).getTime() - Date.now() > 29 * 60 * 1000);
  assert(new Date(expiration.rows[0].expiresAt).getTime() - Date.now() <= 30 * 60 * 1000);
  await pool.query('UPDATE "academy_auth_verification" SET "expiresAt" = NOW() - INTERVAL \'1 second\' WHERE value = $1', [first.user.id]);
  const nextPassword = randomBytes(32).toString('base64url');
  assert.equal((await request(route('reset-password'), { token: expiredResetToken, newPassword: nextPassword })).status, 400);
  const reset = await auth.requestPasswordResetForUser({ userId: first.user.id, email });
  assert.deepEqual(Object.keys(reset).sort(), ['message', 'status']);
  const resetURL = new URL(deliveries.at(-1).url);
  assert.equal(resetURL.searchParams.get('callbackURL'), `${origin}/reset-password`);
  const callback = await request(`${resetURL.pathname}${resetURL.search}`);
  assert.equal(callback.status, 302);
  const resetToken = new URL(callback.location).searchParams.get('token');
  assert(resetToken);
  assert.equal((await request(route('reset-password'), { token: resetToken, newPassword: 'short' })).status, 400);
  assert.equal((await request(route('reset-password'), { token: resetToken, newPassword: nextPassword })).status, 200);
  assert.equal(await auth.getSession(headersFor(firstCookie)), null);
  assert.equal(await auth.getSession(headersFor(secondCookie)), null);
  assert.equal((await request(route('reset-password'), { token: resetToken, newPassword: password })).status, 400, 'Reset tokens cannot be reused.');
  assert.equal((await request(route('sign-in/email'), { email, password })).status, 401);
  assert.equal((await request(route('sign-in/email'), { email, password: nextPassword })).status, 200);
});
