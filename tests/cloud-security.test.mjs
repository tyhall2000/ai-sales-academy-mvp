import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { allowedHostedOrigins, authorizeOrigin, createWorkspaceCookie, readWorkspaceCookie, csrfForWorkspace } from '../cloud-security.mjs';

const secret = 'test-workspace-secret-with-more-than-32-characters';
const clock = Date.UTC(2026, 9, 19, 18, 0, 0);
const thirtyDays = 30 * 24 * 60 * 60 * 1000;
const cookieHeader = cookie => cookie.split(';')[0];

test('hosted allowlist uses exact HTTPS origins and supports Vercel bare hosts', () => {
  const origins = allowedHostedOrigins({ APP_ORIGIN: 'https://academy.example.com/', VERCEL_URL: 'academy-preview.vercel.app', VERCEL_BRANCH_URL: 'https://academy-branch.vercel.app', VERCEL_PROJECT_PRODUCTION_URL: 'academy.example.com' });
  assert.deepEqual([...origins], ['https://academy.example.com', 'https://academy-preview.vercel.app', 'https://academy-branch.vercel.app']);
  assert.deepEqual([...allowedHostedOrigins({})], []);
  assert.deepEqual([...allowedHostedOrigins({ APP_ORIGIN: 'https://academy.example.com:443' })], ['https://academy.example.com']);
  for (const value of ['http://academy.example.com', 'https://*.example.com', 'https://academy.example.com/path', 'https://person:password@academy.example.com', 'https://academy.example.com?query', 'https://academy.example.com#', ' https://academy.example.com', 'https://academy.example.com\n', 'https:\\academy.example.com', 'https://academy,example.com']) {
    assert.throws(() => allowedHostedOrigins({ APP_ORIGIN: value }), /^Error: Hosted origins must be exact HTTPS origins\.$/);
  }
  assert.throws(() => allowedHostedOrigins({ APP_ORIGIN: 'academy.example.com' }));
  assert.throws(() => allowedHostedOrigins({ VERCEL_URL: 'academy.vercel.app/anything' }));
});

test('origin authorization binds Host and Origin to the same exact configured deployment', () => {
  const origins = allowedHostedOrigins({ APP_ORIGIN: 'https://academy.example.com', VERCEL_URL: 'preview.vercel.app' });
  const req = (host, origin, fetchSite) => ({ headers: { host, ...(origin === undefined ? {} : { origin }), ...(fetchSite === undefined ? {} : { 'sec-fetch-site': fetchSite }) } });
  assert.equal(authorizeOrigin(req('academy.example.com', 'https://academy.example.com', 'same-origin'), origins), true);
  assert.equal(authorizeOrigin(req('academy.example.com'), origins), true);
  assert.equal(authorizeOrigin(req('preview.vercel.app', 'https://preview.vercel.app', 'none'), origins), true);
  for (const request of [req('attacker.example'), req('academy.example.com.attacker.example'), req('academy.example.com:443'), req('academy.example.com', 'https://preview.vercel.app'), req('academy.example.com', 'http://academy.example.com'), req('academy.example.com', 'https://academy.example.com/'), req('academy.example.com', 'null'), req('academy.example.com', ''), req('academy.example.com', 'https://academy.example.com', 'cross-site'), req('academy.example.com', undefined, 'Cross-Site'), req('academy.example.com', ['https://academy.example.com']), req(['academy.example.com']), { headers: { 'x-forwarded-host': 'academy.example.com' } }]) {
    assert.equal(authorizeOrigin(request, origins), false);
  }
  assert.equal(authorizeOrigin(req('academy.example.com'), new Set()), false);
});

test('workspace cookie creates random UUIDs and secure browser-only cookie attributes', () => {
  const first = createWorkspaceCookie(secret, clock), second = createWorkspaceCookie(secret, clock);
  assert.match(first.workspaceId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.notEqual(first.workspaceId, second.workspaceId);
  for (const attribute of ['; Path=/', '; Max-Age=2592000', '; Secure', '; HttpOnly', '; SameSite=Lax']) assert.ok(first.cookie.includes(attribute));
  assert.equal(readWorkspaceCookie(cookieHeader(first.cookie), secret, clock), first.workspaceId);
  assert.equal(readWorkspaceCookie(`other=value; ${cookieHeader(first.cookie)}; another=value`, secret, clock), first.workspaceId);
});

test('tampered identities, signatures, expiry, and duplicate cookies cannot select a workspace', () => {
  const first = createWorkspaceCookie(secret, clock), second = createWorkspaceCookie(secret, clock);
  const raw = cookieHeader(first.cookie);
  const parts = raw.slice('academy_workspace='.length).split('.');
  const changeSignature = parts[2][0] === 'A' ? 'B' : 'A';
  for (const value of [raw.replace(first.workspaceId, second.workspaceId), `academy_workspace=${parts[0]}.${parts[1]}.${changeSignature}${parts[2].slice(1)}`, `academy_workspace=${parts[0]}.${Number(parts[1]) + 1}.${parts[2]}`, `${raw}; ${raw}`, `${raw}; ${cookieHeader(second.cookie)}`, 'academy_workspace=invalid', 'academy_workspace=', 'other=value', undefined, 'a'.repeat(8193)]) {
    assert.equal(readWorkspaceCookie(value, secret, clock), null);
  }
  assert.equal(readWorkspaceCookie(raw, `${secret}-different`, clock), null);
  assert.equal(readWorkspaceCookie(raw, secret, clock + thirtyDays - 1000), first.workspaceId);
  assert.equal(readWorkspaceCookie(raw, secret, clock + thirtyDays), null);
  assert.equal(readWorkspaceCookie(raw, secret, clock + thirtyDays + 1000), null);
});

test('even a correctly signed non-UUID payload cannot create a workspace', () => {
  const expiry = Math.floor(clock / 1000) + 100;
  const invalidId = '00000000-0000-0000-0000-000000000000';
  const payload = `${invalidId}.${expiry}`;
  const signature = createHmac('sha256', secret).update('workspace-cookie:v1:').update(payload).digest('base64url');
  assert.equal(readWorkspaceCookie(`academy_workspace=${payload}.${signature}`, secret, clock), null);
});

test('workspace CSRF tokens are deterministic, isolated, secret-bound 64-character hex digests', () => {
  const first = createWorkspaceCookie(secret, clock), second = createWorkspaceCookie(secret, clock);
  const token = csrfForWorkspace(first.workspaceId, secret);
  assert.match(token, /^[0-9a-f]{64}$/);
  assert.equal(csrfForWorkspace(first.workspaceId, secret), token);
  assert.notEqual(csrfForWorkspace(second.workspaceId, secret), token);
  assert.notEqual(csrfForWorkspace(first.workspaceId, `${secret}-different`), token);
  const signedIn = csrfForWorkspace(first.workspaceId, secret, 'first-session');
  assert.notEqual(signedIn, token);
  assert.equal(csrfForWorkspace(first.workspaceId, secret, 'first-session'), signedIn);
  assert.notEqual(csrfForWorkspace(first.workspaceId, secret, 'second-session'), signedIn, 'Signing in again requires a fresh session-bound CSRF token.');
  assert.throws(() => csrfForWorkspace(first.workspaceId, secret, 'invalid:session'));
  assert.throws(() => csrfForWorkspace('not-a-workspace', secret), /^Error: A valid demo workspace is required\.$/);
});

test('weak or missing signing secrets fail closed without including sensitive values in errors', () => {
  const id = createWorkspaceCookie(secret, clock).workspaceId;
  for (const weak of ['', 'private-value', 'x'.repeat(31), undefined, null]) {
    for (const call of [() => createWorkspaceCookie(weak, clock), () => readWorkspaceCookie('', weak, clock), () => csrfForWorkspace(id, weak)]) {
      assert.throws(call, /^Error: A workspace signing secret of at least 32 characters is required\.$/);
    }
  }
});
