import test from 'node:test';
import assert from 'node:assert/strict';
import { AccountEmailError, createAccountEmailDelivery } from '../account-email.mjs';

// Every credential, address and token below is invented. All provider I/O is mocked.
const fakeKey = 're_not_a_real_key_for_account_email_tests';
const recipient = 'learner@example.invalid';
const fakeToken = 'invented-verification-token';
const fixture = () => ({
  APP_ORIGIN: 'https://academy.example',
  BETTER_AUTH_URL: 'https://academy.example',
  VERCEL_URL: 'academy-preview.example',
  VERCEL_BRANCH_URL: 'academy-branch.example',
  VERCEL_PROJECT_PRODUCTION_URL: 'academy-production.example',
  RESEND_API_KEY: fakeKey,
  EMAIL_FROM: 'AI Sales Academy <accounts@example.invalid>',
  ACADEMY_EMAIL_READY: 'true',
});
const verification = (overrides = {}) => ({
  kind: 'verification', to: recipient, name: 'Alex',
  url: `https://academy.example/api/auth/verify-email?token=${fakeToken}&callbackURL=https%3A%2F%2Facademy.example%2Flogin`,
  ...overrides,
});
function capture({ env = fixture(), reply = { ok: true, json: async () => ({ id: 'invented-provider-id' }) } } = {}) {
  const calls = [];
  const delivery = createAccountEmailDelivery({ env, fetchImpl: async (...args) => { calls.push(args); return reply; } });
  return { delivery, calls };
}
function unavailable(error) {
  assert.ok(error instanceof AccountEmailError);
  assert.equal(error.status, 503);
  assert.equal(error.code, 'EMAIL_UNAVAILABLE');
  assert.equal(error.message, 'Account email delivery is temporarily unavailable. Please try again later.');
  for (const value of [fakeKey, recipient, fakeToken]) assert.ok(!error.message.includes(value));
  assert.equal(error.cause, undefined);
  return true;
}

test('uses the fixed provider endpoint and keeps the API credential only in its authorization header', async () => {
  const { delivery, calls } = capture();
  assert.equal(delivery.enabled, true);
  assert.deepEqual(await delivery.send(verification()), { queued: true });
  assert.equal(calls.length, 1);
  const [endpoint, request] = calls[0];
  assert.equal(endpoint, 'https://api.resend.com/emails');
  assert.equal(new URL(endpoint).search, '');
  assert.equal(request.method, 'POST');
  assert.equal(request.headers.Authorization, `Bearer ${fakeKey}`);
  assert.equal(request.headers['Content-Type'], 'application/json');
  assert.ok(request.signal instanceof AbortSignal);
  assert.ok(!endpoint.includes(fakeKey));
  assert.ok(!request.body.includes(fakeKey));
  const body = JSON.parse(request.body);
  assert.equal(body.from, fixture().EMAIL_FROM);
  assert.deepEqual(body.to, [recipient]);
  assert.equal(body.subject, 'Verify your AI Sales Academy email');
  assert.ok(body.text.includes(verification().url));
});

test('sends the password reset action without exposing the provider response to callers', async () => {
  const { delivery, calls } = capture();
  const url = 'https://academy.example/api/auth/reset-password/invented-one-use-token?callbackURL=https%3A%2F%2Facademy.example%2Freset-password';
  const result = await delivery.send(verification({ kind: 'password-reset', name: '', url }));
  assert.deepEqual(result, { queued: true });
  const body = JSON.parse(calls[0][1].body);
  assert.equal(body.subject, 'Reset your AI Sales Academy password');
  assert.ok(body.text.startsWith('Hello,'));
  assert.ok(body.text.includes('30 minutes'));
  assert.ok(body.text.includes(url));
  assert.ok(!JSON.stringify(result).includes('invented-provider-id'));
});

test('escapes untrusted display names and link query characters in HTML email', async () => {
  const { delivery, calls } = capture();
  await delivery.send(verification({ name: '<img src=x onerror="alert(1)"> & \'Alex\'' }));
  const body = JSON.parse(calls[0][1].body);
  assert.ok(body.html.includes('&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &#39;Alex&#39;'));
  assert.ok(!body.html.includes('<img'));
  assert.ok(body.html.includes('&amp;callbackURL='));
});

test('accepts only explicitly configured HTTPS app origins for action links', async () => {
  for (const origin of ['https://academy.example', 'https://academy-preview.example', 'https://academy-branch.example', 'https://academy-production.example']) {
    const { delivery, calls } = capture();
    await delivery.send(verification({ url: `${origin}/api/auth/verify-email?token=${fakeToken}` }));
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], 'https://api.resend.com/emails');
  }
});

test('blocks foreign, non-HTTPS and wrong-action URLs before any provider request', async () => {
  const cases = [
    { url: 'https://attacker.example/api/auth/verify-email?token=secret' },
    { url: 'https://academy.example.attacker.example/api/auth/verify-email' },
    { url: 'https://academy.example:444/api/auth/verify-email' },
    { url: 'http://academy.example/api/auth/verify-email' },
    { url: 'javascript:alert(1)' },
    { url: '/api/auth/verify-email' },
    { url: 'not a url' },
    { url: 'https://academy.example/login' },
    { url: 'https://academy.example/api/auth/verify-email/extra' },
    { kind: 'password-reset', url: 'https://academy.example/api/auth/verify-email' },
    { kind: 'verification', url: 'https://academy.example/api/auth/reset-password/invented-token' },
  ];
  for (const item of cases) {
    const { delivery, calls } = capture();
    await assert.rejects(delivery.send(verification(item)), unavailable);
    assert.equal(calls.length, 0);
  }
});

test('rejects invalid message types and recipients before contacting the provider', async () => {
  const cases = [
    { kind: 'marketing' }, { kind: undefined }, { to: '' }, { to: undefined },
    { to: 'learner' }, { to: 'a@example.invalid\r\nBcc: other@example.invalid' },
    { to: `${'a'.repeat(250)}@example.invalid` },
  ];
  for (const item of cases) {
    const { delivery, calls } = capture();
    await assert.rejects(delivery.send(verification(item)), unavailable);
    assert.equal(calls.length, 0);
  }
});

test('disabled or incomplete email setup never contacts a provider', async () => {
  for (const changes of [{ ACADEMY_EMAIL_READY: undefined }, { ACADEMY_EMAIL_READY: 'false' }, { RESEND_API_KEY: undefined }, { RESEND_API_KEY: 'short' }, { EMAIL_FROM: undefined }, { EMAIL_FROM: 'not-a-sender' }]) {
    const { delivery, calls } = capture({ env: { ...fixture(), ...changes } });
    assert.equal(delivery.enabled, false);
    await assert.rejects(delivery.send(verification()), error => {
      assert.ok(error instanceof AccountEmailError);
      assert.equal(error.status, 503);
      assert.equal(error.code, 'EMAIL_SETUP_REQUIRED');
      assert.ok(!error.message.includes(fakeKey));
      return true;
    });
    assert.equal(calls.length, 0);
  }
});

test('provider rejection is redacted without reading or forwarding its response body', async () => {
  let read = false;
  const { delivery, calls } = capture({ reply: { ok: false, json: async () => { read = true; throw new Error(`${fakeKey} ${recipient} ${fakeToken}`); } } });
  await assert.rejects(delivery.send(verification()), unavailable);
  assert.equal(calls.length, 1);
  assert.equal(read, false);
});

test('network and malformed provider responses return the same safe failure', async () => {
  const replies = [
    { ok: true, json: async () => { throw new Error(`${fakeKey} ${recipient} ${fakeToken}`); } },
    { ok: true, json: async () => null },
    { ok: true, json: async () => ({ id: 123, error: fakeKey }) },
    { ok: true, json: async () => ({ error: fakeToken }) },
  ];
  for (const reply of replies) {
    const { delivery } = capture({ reply });
    await assert.rejects(delivery.send(verification()), unavailable);
  }
  const delivery = createAccountEmailDelivery({ env: fixture(), fetchImpl: async () => { throw new Error(`Network failed ${fakeKey} ${recipient} ${fakeToken}`); } });
  await assert.rejects(delivery.send(verification()), unavailable);
});
