import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../public/admin.js', import.meta.url), 'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));
function element() { const listeners = new Map(); return { value: '', hidden: false, disabled: false, textContent: '', innerHTML: '', open: false, dataset: {}, attributes: {}, classList: { toggle() {} }, addEventListener(type, handler) { listeners.set(type, handler); }, dispatch(type, event = {}) { return listeners.get(type)?.({ preventDefault() {}, ...event }); }, setAttribute(name, value) { this.attributes[name] = value; }, showModal() { this.open = true; }, close() { this.open = false; listeners.get('close')?.(); } }; }
function harness({ access = { allowed: true, isOwner: false, ownerAssigned: false }, users = [], config = { email: { enabled: false } }, handle } = {}) {
  const nodes = new Map(), requests = [], routes = [], channels = [], events = {};
  const get = id => { if (!nodes.has(id)) nodes.set(id, element()); return nodes.get(id); };
  const window = { location: { replace: route => routes.push(route), reload: () => routes.push('reload') }, addEventListener: (name, handler) => { events[name] = handler; }, BroadcastChannel: class { constructor() { channels.push(this); } } };
  const document = { getElementById: get, addEventListener: (name, handler) => { events[`document:${name}`] = handler; }, querySelector: selector => get(selector) };
  const fetch = async (path, options) => {
    requests.push({ path, options });
    if (handle) { const result = handle(path, options); if (result !== undefined) return result; }
    const data = path === '/api/admin/access' ? { access } : path === '/api/bootstrap' ? { csrfToken: 'fictional-csrf' } : path === '/api/auth-config' ? config : path.startsWith('/api/admin/users?') ? { users, total: users.length, page: 1, pages: 1 } : path.startsWith('/api/admin/audit?') ? { events: [], total: 0, page: 1, pages: 1 } : { result: { message: 'done' } };
    return { ok: true, json: async () => data };
  };
  vm.runInNewContext(source, { window, document, fetch, URLSearchParams, CSS: { escape: value => value }, Date });
  return { get, requests, routes, channels, events, helpers: window.AcademyAdmin, setAccess: value => { access = value; }, clickAction(id, action) { get(`[data-action-select="${id}"]`).value = action; events['document:click']({ target: { closest: () => ({ dataset: { userAction: id } }) } }); } };
}
const target = { id: 'fictional-user', name: 'Fictional Learner', email: 'demo@example.test', isOwner: false, status: 'active' };

test('active learners cannot view the owner directory and activation stays private and explicitly gated', async () => {
  const normal = harness(); await flush(); assert.equal(normal.get('admin-console').hidden, true); assert.equal(normal.get('owner-setup-panel').hidden, true);
  assert.equal(normal.requests.some(item => item.path.startsWith('/api/admin/users?')), false);
  assert.equal(normal.helpers.canManage({ allowed: true, isOwner: false }), false);
  const unverified = harness({ access: { allowed: true, isOwner: false, ownerAssigned: false, ownerSetupAvailable: true, canClaimOwner: false } }); await flush();
  assert.equal(unverified.get('owner-setup-panel').hidden, false); assert.equal(unverified.get('owner-setup-submit').disabled, true);
  unverified.get('owner-setup-code').value = 'fictional-code'; unverified.get('owner-current-password').value = 'fictional-password'; await unverified.get('owner-setup-form').dispatch('submit');
  assert.equal(unverified.requests.some(item => item.path === '/api/admin/claim-owner'), false);
});

test('owner deletion requires the exact email confirmation and reauthentication, sends CSRF, and clears secrets', async () => {
  const page = harness({ access: { allowed: true, isOwner: true, ownerAssigned: true }, users: [target] }); await flush();
  page.clickAction(target.id, 'delete-user'); assert.equal(page.get('admin-action-dialog').open, true);
  page.get('admin-action-reason').value = 'Requested account removal'; page.get('admin-delete-confirmation').value = `DELETE ${target.id}`; page.get('admin-reauth-password').value = 'fictional-password';
  await page.get('admin-action-form').dispatch('submit'); assert.equal(page.requests.some(item => item.path.endsWith('/actions')), false);
  page.get('admin-delete-confirmation').value = `DELETE ${target.email}`; await page.get('admin-action-form').dispatch('submit');
  const request = page.requests.find(item => item.path.endsWith('/actions'));
  assert.equal(request.path, `/api/admin/users/${target.id}/actions`); assert.equal(request.options.headers['X-CSRF-Token'], 'fictional-csrf');
  assert.equal(JSON.parse(request.options.body).confirmation, `DELETE ${target.email}`); assert.equal(JSON.parse(request.options.body).currentPassword, 'fictional-password');
  assert.equal(page.get('admin-reauth-password').value, ''); assert.equal(page.get('admin-delete-confirmation').value, ''); assert.equal(page.get('admin-action-dialog').open, false);
  assert.match(page.helpers.validateAction({ action: 'delete-user', target: { ...target, isOwner: true } }), /eligible/);
});

test('owner activation is available only through an enabled verified claim and clears the private setup inputs', async () => {
  const page = harness({ access: { allowed: true, isOwner: false, ownerAssigned: false, ownerSetupAvailable: true, canClaimOwner: true } }); await flush();
  page.get('owner-setup-code').value = 'fictional-code'; page.get('owner-current-password').value = 'fictional-password'; await page.get('owner-setup-form').dispatch('submit');
  const request = page.requests.find(item => item.path === '/api/admin/claim-owner');
  assert.deepEqual(JSON.parse(request.options.body), { setupCode: 'fictional-code', currentPassword: 'fictional-password' }); assert.equal(request.options.headers['X-CSRF-Token'], 'fictional-csrf');
  assert.equal(page.get('owner-setup-code').value, ''); assert.equal(page.get('owner-current-password').value, '');
});

test('cross-tab auth changes immediately remove the directory and a pending older response cannot restore it', async () => {
  let finish;
  const page = harness({ access: { allowed: true, isOwner: true, ownerAssigned: true }, handle: path => path.startsWith('/api/admin/users?') ? new Promise(resolve => { finish = resolve; }) : undefined }); await flush();
  assert.ok(finish); page.get('admin-reauth-password').value = 'fictional-unsent-password';
  page.channels[0].onmessage({ data: { type: 'auth-changed' } });
  assert.equal(page.get('admin-console').hidden, true); assert.equal(page.get('admin-users').innerHTML, ''); assert.equal(page.get('admin-reauth-password').value, ''); assert.deepEqual(page.routes, ['reload']);
  finish({ ok: true, json: async () => ({ users: [target], total: 1 }) }); await flush();
  assert.equal(page.get('admin-users').innerHTML, ''); assert.equal(page.get('admin-console').hidden, true);
});

test('focus rechecks permissions before restoring owner data and renders untrusted profile text safely', async () => {
  const page = harness({ access: { allowed: true, isOwner: true, ownerAssigned: true }, users: [{ ...target, name: '<img src=x onerror=alert(1)>' }] }); await flush();
  assert.match(page.get('admin-users').innerHTML, /&lt;img/); assert.doesNotMatch(page.get('admin-users').innerHTML, /<img/);
  page.setAccess({ allowed: true, isOwner: false, ownerAssigned: true }); const check = page.events.focus(); assert.equal(page.get('admin-console').hidden, true); await check;
  assert.equal(page.get('admin-console').hidden, true); assert.equal(page.get('admin-users').innerHTML, '');
});

test('back-cache snapshots clear owner data and secrets before a restored page rechecks the account', async () => {
  const page = harness({ access: { allowed: true, isOwner: true, ownerAssigned: true }, users: [target] }); await flush();
  assert.match(page.get('admin-users').innerHTML, /Fictional Learner/);
  page.clickAction(target.id, 'delete-user');
  page.get('admin-reauth-password').value = 'fictional-unsent-password';
  page.get('owner-setup-code').value = 'fictional-private-code';
  page.get('admin-audit').innerHTML = 'Previously loaded private audit details';
  page.events.pagehide({ persisted: true });
  assert.equal(page.get('admin-console').hidden, true);
  assert.equal(page.get('admin-users').innerHTML, '');
  assert.equal(page.get('admin-audit').innerHTML, '');
  assert.equal(page.get('admin-action-dialog').open, false);
  assert.equal(page.get('admin-reauth-password').value, '');
  assert.equal(page.get('owner-setup-code').value, '');
  page.setAccess({ allowed: true, isOwner: false, ownerAssigned: true });
  page.events.pageshow({ persisted: true }); await flush();
  assert.equal(page.get('admin-console').hidden, true);
  assert.equal(page.get('admin-users').innerHTML, '');
});
