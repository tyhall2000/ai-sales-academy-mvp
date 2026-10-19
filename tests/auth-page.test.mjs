import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

const authSource = await readFile(new URL('../public/auth-page.js', import.meta.url), 'utf8');
const appSource = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));
function element(overrides = {}) {
  const listeners = new Map();
  return {
    value: '', textContent: '', hidden: false, disabled: false, required: false, type: 'password', dataset: {}, attributes: {},
    addEventListener(type, callback) { listeners.set(type, callback); },
    dispatch(type, event = {}) { return listeners.get(type)?.({ preventDefault() {}, ...event }); },
    setAttribute(name, value) { this.attributes[name] = value; },
    removeAttribute(name) { delete this.attributes[name]; },
    focus() { this.focused = true; },
    ...overrides,
  };
}
function pageHarness({ search = '', session = null, post, config = { email: { enabled: false, verificationRequired: false }, socialProviders: { google: false } } } = {}) {
  const ids = new Map();
  const get = id => { if (!ids.has(id)) ids.set(id, element()); return ids.get(id); };
  const inputIds = ['auth-name', 'auth-email', 'auth-password', 'auth-confirm-password'];
  const tabs = ['login', 'signup'].map(mode => element({ dataset: { authMode: mode } }));
  const form = element({ querySelectorAll: () => inputIds.map(get) });
  const requests = [], routes = [], channels = [];
  class Channel { constructor(name) { this.name = name; this.sent = []; channels.push(this); } postMessage(value) { this.sent.push(value); } }
  const window = { BroadcastChannel: Channel, location: { search, pathname: '/login', origin: 'https://academy.example.test', replace: route => routes.push(route) }, addEventListener() {} };
  const document = { querySelector: selector => selector === '#auth-form' ? form : null, getElementById: get, querySelectorAll: () => tabs };
  const fetch = async (path, options) => {
    requests.push({ path, options });
    if (path === '/api/auth/get-session') return { ok: true, json: async () => session };
    if (path === '/api/auth-config') return { ok: true, json: async () => config };
    return post ? post(path, options) : { ok: true, json: async () => ({ user: { id: 'fictional-user' } }) };
  };
  vm.runInNewContext(authSource, { window, document, fetch, URLSearchParams, URL });
  return { get, tabs, form, requests, routes, channels, setSession: value => { session = value; }, helpers: window.AcademyAuthPage };
}

test('signup validates new passwords and confirmation without changing password whitespace', () => {
  const { helpers } = pageHarness();
  const valid = { mode: 'signup', name: '  Fictional Learner  ', email: ' demo@example.test ', password: '  long password  ', confirmation: '  long password  ' };
  const submission = helpers.validateSubmission(valid);
  assert.equal(submission.valid, true); assert.equal(submission.path, '/api/auth/sign-up/email');
  assert.deepEqual(JSON.parse(JSON.stringify(submission.payload)), { name: 'Fictional Learner', email: 'demo@example.test', password: '  long password  ' });
  for (const [change, field] of [[{ name: '' }, 'auth-name'], [{ email: 'bad-email' }, 'auth-email'], [{ password: 'short', confirmation: 'short' }, 'auth-password'], [{ password: 'x'.repeat(129), confirmation: 'x'.repeat(129) }, 'auth-password'], [{ confirmation: 'different' }, 'auth-confirm-password']]) {
    const result = helpers.validateSubmission({ ...valid, ...change }); assert.equal(result.valid, false); assert.equal(result.field, field);
  }
  assert.equal(helpers.validateSubmission({ mode: 'login', email: 'demo@example.test', password: 'oldpass' }).valid, true, 'Existing logins do not inherit the new-password minimum.');
});

test('account tabs and accessible password reveal update the correct fields without preserving old passwords', () => {
  const app = pageHarness();
  assert.equal(app.get('auth-name').disabled, true); assert.equal(app.get('auth-confirm-password').required, false);
  app.get('auth-password').value = 'fictional password';
  app.tabs[1].dispatch('click');
  assert.equal(app.get('auth-name-field').hidden, false); assert.equal(app.get('auth-name').required, true);
  assert.equal(app.get('auth-confirm-password').required, true); assert.equal(app.get('auth-password').autocomplete, 'new-password');
  assert.equal(app.get('auth-password').value, '');
  app.get('auth-show-password').dispatch('click');
  assert.equal(app.get('auth-password').type, 'text'); assert.equal(app.get('auth-confirm-password').type, 'text');
  assert.equal(app.get('auth-show-password').attributes['aria-pressed'], 'true');
  assert.equal(app.get('auth-show-password').attributes['aria-label'], 'Hide passwords');
  app.tabs[1].dispatch('keydown', { key: 'Home' });
  assert.equal(app.tabs[0].focused, true); assert.equal(app.get('auth-password').type, 'password');
  assert.equal(app.get('auth-password').autocomplete, 'current-password');
});

test('signup posts only account fields with same-origin credentials and always returns to the fixed studio route', async () => {
  const app = pageHarness({ search: '?mode=signup&next=https://untrusted.example' });
  app.get('auth-name').value = 'Fictional Learner'; app.get('auth-email').value = 'demo@example.test';
  app.get('auth-password').value = 'fictional-password'; app.get('auth-confirm-password').value = 'fictional-password';
  await app.form.dispatch('submit');
  const request = app.requests.find(item => item.options?.method === 'POST');
  assert.equal(request.path, '/api/auth/sign-up/email'); assert.equal(request.options.credentials, 'same-origin');
  assert.deepEqual(JSON.parse(request.options.body), { name: 'Fictional Learner', email: 'demo@example.test', password: 'fictional-password', callbackURL: 'https://academy.example.test/login?verified=1' });
  assert.deepEqual(app.routes, ['/academy']);
  assert.equal(app.get('auth-password').value, ''); assert.equal(app.get('auth-confirm-password').value, '');
  assert.equal(app.get('auth-submit').disabled, true, 'A successful request stays disabled while navigating.');
  assert.equal(app.channels[0].name, 'academy-auth');
  assert.deepEqual(JSON.parse(JSON.stringify(app.channels[0].sent)), [{ type: 'auth-changed' }], 'Cross-tab notifications contain no account or password data.');
});

test('pending login cannot double-submit and server errors show useful safe messages', async () => {
  let finish;
  const app = pageHarness({ post: () => new Promise(resolve => { finish = resolve; }) });
  app.get('auth-email').value = 'demo@example.test'; app.get('auth-password').value = 'fictional-password';
  const first = app.form.dispatch('submit'); await app.form.dispatch('submit'); await flush();
  assert.equal(app.requests.filter(item => item.options?.method === 'POST').length, 1);
  assert.ok(app.tabs.every(tab => tab.disabled));
  finish({ ok: false, status: 401, json: async () => ({ code: 'INVALID_EMAIL_OR_PASSWORD', message: '<private internal error>' }) });
  await first;
  assert.match(app.get('auth-error').textContent, /email or password is incorrect/);
  assert.doesNotMatch(app.get('auth-error').textContent, /private internal/);
  assert.equal(app.get('auth-submit').disabled, false); assert.deepEqual(app.routes, []);
  app.form.dispatch('input'); assert.equal(app.get('auth-error').hidden, true);
});

test('an existing authenticated session opens the studio without asking for a password', async () => {
  const app = pageHarness({ session: { user: { id: 'fictional-existing-user' }, session: {} } });
  await flush(); assert.deepEqual(app.routes, ['/academy']);
  assert.equal(app.requests[0].options.credentials, 'same-origin'); assert.equal(app.requests[0].options.cache, 'no-store');
});

test('signup requiring email verification stays on the check-email step without claiming an active session', async () => {
  const app = pageHarness({ search: '?mode=signup', config: { email: { enabled: true, verificationRequired: true }, socialProviders: { google: false } }, post: async () => ({ ok: true, json: async () => ({ token: null, user: { id: 'pending-user', emailVerified: false } }) }) });
  app.get('auth-name').value = 'Fictional Learner'; app.get('auth-email').value = 'demo@example.test';
  app.get('auth-password').value = 'fictional-password'; app.get('auth-confirm-password').value = 'fictional-password';
  await app.form.dispatch('submit');
  assert.deepEqual(app.routes, []); assert.deepEqual(app.channels[0].sent, []);
  assert.match(app.get('auth-status').textContent, /Account created\. Check your email/);
  assert.equal(app.get('auth-resend').hidden, false); assert.equal(app.get('auth-submit').disabled, false);
  assert.equal(app.get('auth-password').value, ''); assert.equal(app.get('auth-confirm-password').value, '');
});

test('unverified login exposes a real resend action only with an email sender and uses the fixed callback', async () => {
  const app = pageHarness({ config: { email: { enabled: true, verificationRequired: true }, socialProviders: { google: false } }, post: async path => path.endsWith('sign-in/email') ? ({ ok: false, status: 403, json: async () => ({ code: 'EMAIL_NOT_VERIFIED' }) }) : ({ ok: true, json: async () => ({ success: true }) }) });
  app.get('auth-email').value = 'demo@example.test'; app.get('auth-password').value = 'fictional-password';
  await app.form.dispatch('submit'); assert.equal(app.get('auth-resend').hidden, false); assert.match(app.get('auth-error').textContent, /Verify your email/);
  await app.get('auth-resend').dispatch('click');
  const resend = app.requests.find(item => item.path === '/api/auth/send-verification-email');
  assert.deepEqual(JSON.parse(resend.options.body), { email: 'demo@example.test', callbackURL: 'https://academy.example.test/login?verified=1' });
  assert.match(app.get('auth-status').textContent, /^Request received\. If this account needs verification/);
  assert.doesNotMatch(app.get('auth-status').textContent, /will arrive|email (?:was )?sent/i); assert.deepEqual(app.routes, []);
  const unavailable = pageHarness(); await flush(); await unavailable.get('auth-resend').dispatch('click');
  assert.equal(unavailable.requests.some(item => item.path === '/api/auth/send-verification-email'), false);
});

test('Google sign-in stays unavailable until configured and rejects an untrusted redirect', async () => {
  const disabled = pageHarness(); await flush(); await disabled.get('auth-google').dispatch('click');
  assert.equal(disabled.get('auth-google').disabled, true); assert.match(disabled.get('auth-google-label').textContent, /setup pending/);
  assert.equal(disabled.requests.some(item => item.path === '/api/auth/sign-in/social'), false);
  const enabled = pageHarness({ config: { email: { enabled: false }, socialProviders: { google: true } }, post: async () => ({ ok: true, json: async () => ({ url: 'https://accounts.google.com/o/oauth2/v2/auth?state=fictional' }) }) });
  await flush(); await enabled.get('auth-google').dispatch('click');
  const social = enabled.requests.find(item => item.path === '/api/auth/sign-in/social');
  assert.deepEqual(JSON.parse(social.options.body), { provider: 'google', callbackURL: 'https://academy.example.test/academy' });
  assert.deepEqual(enabled.routes, ['https://accounts.google.com/o/oauth2/v2/auth?state=fictional']);
  assert.equal(enabled.helpers.safeGoogleRedirect('https://accounts.google.com.evil.test/path', 'https://academy.example.test'), null);
  assert.equal(enabled.helpers.safeGoogleRedirect('javascript:alert(1)', 'https://academy.example.test'), null);
  assert.equal(enabled.helpers.safeGoogleRedirect('https://private-password@accounts.google.com/path', 'https://academy.example.test'), null);
});

test('the verification callback explains the next step without creating a session', async () => {
  const page = pageHarness({ search: '?verified=1' }); await flush();
  assert.equal(page.get('auth-status').textContent, 'Email verified. Log in to continue.'); assert.deepEqual(page.routes, []);
  assert.equal(page.requests.some(item => item.options?.method === 'POST'), false);
  const failed = pageHarness({ search: '?verified=1&error=INVALID_TOKEN' }); await flush();
  assert.equal(failed.get('auth-status').hidden, true); assert.match(failed.get('auth-error').textContent, /may have expired/);
});

function logoutHarness({ active = false, confirmed = true, success = true } = {}) {
  const controls = new Map(), order = [], messages = [];
  const get = selector => { if (!controls.has(selector)) controls.set(selector, element()); return controls.get(selector); };
  const state = { hosted: true, account: { id: 'user-a' }, profile: {}, sessions: [{}], session: {}, activeSession: {}, drafts: new Map([['draft', 'words']]) };
  const window = {
    confirm: () => confirmed,
    AcademyFeatures: { stopVoice: () => order.push('stop-voice') },
    AcademyCallStudio: { active: () => active, leave: () => { order.push('hangup'); active = false; } },
  };
  const code = appSource.slice(appSource.indexOf('async function signOut()'), appSource.indexOf('\nasync function bootstrap()'));
  const context = { window, state, $: get, Date, setTimeout, fetch: async (path, options) => { order.push('sign-out-request'); assert.equal(path, '/api/auth/sign-out'); assert.equal(options.credentials, 'same-origin'); assert.equal(options.body, '{}'); return { ok: success }; }, announceAuthChange: () => order.push('broadcast-auth-change'), redirectToLogin: () => order.push('redirect-login'), notice: message => messages.push(message) };
  vm.runInNewContext(code, context);
  return { run: context.signOut, state, order, controls, messages };
}

test('sign out stops audio and ends the active call before invalidating the session and clearing account state', async () => {
  const app = logoutHarness({ active: true }); await app.run();
  assert.deepEqual(app.order, ['stop-voice', 'hangup', 'sign-out-request', 'broadcast-auth-change', 'redirect-login']);
  assert.equal(app.state.account, null); assert.equal(app.state.profile, null); assert.equal(app.state.session, null);
  assert.equal(app.state.sessions.length, 0); assert.equal(app.state.drafts.size, 0);
  const canceled = logoutHarness({ active: true, confirmed: false }); await canceled.run();
  assert.deepEqual(canceled.order, []); assert.equal(canceled.state.account.id, 'user-a');
  const failed = logoutHarness({ success: false }); await failed.run();
  assert.equal(failed.state.account.id, 'user-a'); assert.match(failed.messages[0], /try again/);
});

test('a protected API’s AUTH_REQUIRED response starts login navigation before exposing a private view', async () => {
  let redirects = 0;
  const code = appSource.slice(appSource.indexOf('async function api('), appSource.indexOf('\nfunction notice('));
  const context = { state: { csrfToken: 'fictional-csrf' }, fetch: async () => ({ ok: false, status: 401, json: async () => ({ error: { code: 'AUTH_REQUIRED', message: 'Log in first.' } }) }), redirectToLogin: () => redirects++ };
  vm.runInNewContext(code, context);
  await assert.rejects(() => context.api('/api/bootstrap'), error => error.code === 'AUTH_REQUIRED');
  assert.equal(redirects, 1);
});

test('login reacts to another tab’s account change by checking the session and clearing password fields', async () => {
  const app = pageHarness(); await flush();
  app.get('auth-password').value = 'fictional-unsent-password';
  app.setSession({ user: { id: 'user-in-another-tab' } });
  app.channels[0].onmessage({ data: { type: 'auth-changed' } });
  app.channels[0].onmessage({ data: { type: 'auth-changed' } });
  await flush();
  assert.equal(app.get('auth-password').value, '');
  assert.deepEqual(app.routes, ['/academy']);
  assert.equal(app.requests.filter(item => item.path === '/api/auth/get-session').length, 2, 'Concurrent cross-tab checks share one request.');
});

function syncHarness({ hosted = true, fetchImpl = async () => ({ ok: true, json: async () => ({ user: { id: 'user-a' } }) }) } = {}) {
  const events = [], requests = [], messages = [], nodes = new Map(), listeners = {};
  const state = { hosted, booted: true, account: { id: 'user-a' } };
  const get = selector => { if (!nodes.has(selector)) nodes.set(selector, element()); return nodes.get(selector); };
  let visible = true;
  const channel = { postMessage: value => messages.push(value) };
  const window = {
    location: { hostname: hosted ? 'demo.example' : '127.0.0.1', reload: () => events.push('reload'), replace: path => events.push(`replace:${path}`) },
    AcademyFeatures: { stopVoice: () => events.push('stop-voice') },
    AcademyCallStudio: { leave: () => events.push('hangup') },
    addEventListener: (name, callback) => { listeners[name] = callback; },
  };
  const document = { visibilityState: 'visible', addEventListener: (name, callback) => { listeners[name] = callback; } };
  const redirect = appSource.slice(appSource.indexOf('function redirectToLogin()'), appSource.indexOf('\nfunction renderAccount()'));
  const helpers = appSource.slice(appSource.indexOf('function announceAuthChange()'), appSource.indexOf('\nasync function signOut()'));
  const handlers = appSource.slice(appSource.indexOf('if (authChannel) authChannel.onmessage'), appSource.indexOf("window.addEventListener('pagehide'"));
  const context = { window, document, state, authChannel: channel, $: get, fetch: async (...args) => { requests.push(args); return fetchImpl(...args); }, setAppVisibility: (value, message) => { visible = value; events.push(value ? 'reveal' : `hide:${message}`); } };
  vm.runInNewContext(`let accountCheckPromise = null; let authReloading = false;\n${redirect}\n${helpers}\n${handlers}`, context);
  return { context, state, events, requests, messages, channel, listeners, get, get visible() { return visible; } };
}

test('hosted focus and visibility checks hide private content until the same account is verified and deduplicate requests', async () => {
  let finish;
  const app = syncHarness({ fetchImpl: () => new Promise(resolve => { finish = resolve; }) });
  app.listeners.focus(); app.listeners.visibilitychange();
  assert.equal(app.visible, false); assert.equal(app.requests.length, 1);
  assert.equal(app.requests[0][0], '/api/auth/get-session');
  assert.equal(app.requests[0][1].credentials, 'same-origin'); assert.equal(app.requests[0][1].cache, 'no-store');
  finish({ ok: true, json: async () => ({ user: { id: 'user-a' } }) });
  await flush();
  assert.equal(app.visible, true); assert.equal(app.events.includes('hangup'), false);
  const local = syncHarness({ hosted: false }); local.listeners.focus(); await flush();
  assert.equal(local.requests.length, 0); assert.equal(local.visible, true);
});

test('cross-tab auth changes stop audio, hide the studio, and reload without a pending older check revealing it again', async () => {
  let finish;
  const app = syncHarness({ fetchImpl: () => new Promise(resolve => { finish = resolve; }) });
  app.listeners.focus();
  app.channel.onmessage({ data: { type: 'auth-changed' } });
  assert.equal(app.visible, false); assert.equal(app.state.booted, false);
  assert.ok(app.events.includes('stop-voice')); assert.ok(app.events.includes('hangup')); assert.ok(app.events.includes('reload'));
  finish({ ok: true, json: async () => ({ user: { id: 'user-a' } }) }); await flush();
  assert.equal(app.visible, false); assert.equal(app.events.includes('reveal'), false);
  app.context.announceAuthChange();
  assert.deepEqual(JSON.parse(JSON.stringify(app.messages)), [{ type: 'auth-changed' }]);
});

test('changed or expired accounts never reveal the old studio, and failed checks leave a retry path', async () => {
  const changed = syncHarness({ fetchImpl: async () => ({ ok: true, json: async () => ({ user: { id: 'user-b' } }) }) });
  await changed.context.checkAccountSession();
  assert.equal(changed.visible, false); assert.ok(changed.events.includes('reload'));
  const expired = syncHarness({ fetchImpl: async () => ({ ok: true, json: async () => null }) });
  await expired.context.checkAccountSession();
  assert.equal(expired.visible, false); assert.ok(expired.events.includes('replace:/login'));
  const failed = syncHarness({ fetchImpl: async () => { throw new Error('Network unavailable.'); } });
  await failed.context.checkAccountSession();
  assert.equal(failed.visible, false); assert.equal(failed.get('#app-startup-retry').hidden, false);
  assert.ok(failed.events.includes('hangup'));
});
