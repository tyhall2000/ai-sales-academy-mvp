import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../public/account-pages.js', import.meta.url), 'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));
function element() { const listeners = new Map(); return { value: '', hidden: false, disabled: false, textContent: '', type: 'password', attributes: {}, addEventListener(type, handler) { listeners.set(type, handler); }, dispatch(type, event = {}) { return listeners.get(type)?.({ preventDefault() {}, ...event }); }, setAttribute(name, value) { this.attributes[name] = value; } }; }
function harness({ page = 'forgot', search = '', config = { email: { enabled: false } }, access = { allowed: false, status: 'suspended' }, post } = {}) {
  const nodes = new Map(), requests = [], routes = [], messages = [];
  const get = id => { if (!nodes.has(id)) nodes.set(id, element()); return nodes.get(id); };
  const window = { location: { origin: 'https://academy.example.test', search, replace: path => routes.push(path) }, BroadcastChannel: class { postMessage(data) { messages.push(data); } close() {} } };
  const document = { body: { dataset: { accountPage: page } }, getElementById: get };
  const fetch = async (path, options) => { requests.push({ path, options }); if (path === '/api/auth-config') return { ok: true, json: async () => config }; if (path === '/api/admin/access') return { ok: true, json: async () => ({ access }) }; return post ? post(path, options) : { ok: true, json: async () => ({ success: true }) }; };
  vm.runInNewContext(source, { window, document, fetch, URL, URLSearchParams });
  return { get, requests, routes, messages, helpers: window.AcademyAccountPages, submit: () => get('account-form').dispatch('submit') };
}

test('recovery never claims an email was sent when the verified sender is unavailable', async () => {
  const page = harness(); await flush(); page.get('account-email').value = 'demo@example.test'; await page.submit();
  assert.equal(page.get('account-submit').disabled, true); assert.match(page.get('account-setup').textContent, /not configured/);
  assert.match(page.get('account-error').textContent, /No email request was sent/);
  assert.equal(page.requests.some(request => request.options?.method === 'POST'), false);
});

test('recovery and verification requests have fixed same-origin destinations and generic success language', async () => {
  for (const mode of ['forgot', 'verify']) {
    const page = harness({ page: mode, search: '?redirectTo=https://untrusted.example', config: { email: { enabled: true } } }); await flush();
    page.get('account-email').value = '  demo@example.test  '; await page.submit();
    const request = page.requests.find(item => item.options?.method === 'POST');
    assert.equal(request.path, mode === 'forgot' ? '/api/auth/request-password-reset' : '/api/auth/send-verification-email');
    assert.deepEqual(JSON.parse(request.options.body), mode === 'forgot' ? { email: 'demo@example.test', redirectTo: 'https://academy.example.test/reset-password' } : { email: 'demo@example.test', callbackURL: 'https://academy.example.test/login?verified=1' });
    assert.equal(request.options.credentials, 'same-origin'); assert.match(page.get('account-status').textContent, /^Request received\. If /);
    assert.doesNotMatch(page.get('account-status').textContent, /will arrive|email (?:was )?sent/i); assert.deepEqual(page.routes, []);
  }
});

test('reset requires a link and matching new passwords, preserves password whitespace, and clears completed secrets', async () => {
  const missing = harness({ page: 'reset' }); missing.get('account-password').value = 'fictional password'; missing.get('account-confirm').value = 'fictional password'; await missing.submit();
  assert.equal(missing.requests.length, 0); assert.match(missing.get('account-error').textContent, /new reset link/);
  const page = harness({ page: 'reset', search: '?token=fictional-token&callbackURL=https://untrusted.example' });
  page.get('account-password').value = '  fictional password  '; page.get('account-confirm').value = 'mismatch'; await page.submit(); assert.equal(page.requests.length, 0);
  page.get('account-confirm').value = '  fictional password  '; await page.submit();
  assert.equal(page.requests[0].path, '/api/auth/reset-password'); assert.deepEqual(JSON.parse(page.requests[0].options.body), { newPassword: '  fictional password  ', token: 'fictional-token' });
  assert.equal(page.get('account-password').value, ''); assert.equal(page.get('account-confirm').value, ''); assert.equal(page.get('account-submit').disabled, true);
  await page.submit(); assert.equal(page.requests.length, 1);
  assert.deepEqual(page.routes, []); assert.match(page.get('account-status').textContent, /Password updated/);
});

test('verification uses the native auth handler and only a fixed Academy callback', () => {
  const page = harness({ page: 'verify', search: '?token=fictional-token&callbackURL=https://untrusted.example' });
  const url = new URL(page.get('verification-action').href);
  assert.equal(url.origin, 'https://academy.example.test'); assert.equal(url.pathname, '/api/auth/verify-email'); assert.equal(url.searchParams.get('token'), 'fictional-token');
  assert.equal(url.searchParams.get('callbackURL'), 'https://academy.example.test/login?verified=1'); assert.equal(page.helpers.verificationURL('bad token', url.origin), null);
});

test('restricted accounts show access status and can actually sign out without an invented support address', async () => {
  const page = harness({ page: 'restricted', access: { allowed: false, status: 'access_canceled' } }); await flush();
  assert.match(page.get('account-title').textContent, /canceled/); assert.match(page.get('access-description').textContent, /project owner/);
  await page.submit(); assert.deepEqual(page.routes, ['/login']); assert.deepEqual(JSON.parse(JSON.stringify(page.messages)), [{ type: 'auth-changed' }]);
  const request = page.requests.find(item => item.path === '/api/auth/sign-out'); assert.equal(request.options.body, '{}'); assert.equal(request.options.credentials, 'same-origin');
});
