import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
const source = await readFile(new URL('../public/teams.js', import.meta.url), 'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));
function detail(role = 'owner', status = 'active') {
  return { team: { id: 'team-one', name: 'Fictional sales team', playbook: 'A fictional shared process.' }, membership: { role, status }, members: [{ userId: 'owner', name: 'Fictional Owner', email: 'owner@example.invalid', emailVerified: true, role: 'owner', status: 'active' }, { userId: 'learner', name: 'Fictional Learner', email: 'learner@example.invalid', emailVerified: true, role: 'learner', status: 'pending' }], assignments: [{ id: 'assignment-one', teamId: 'team-one', title: 'Fictional discovery practice', assigneeId: null, version: 2, archived: false, focusSkill: 'discovery', market: 'b2b', callType: 'discovery', scenarioContext: { offer: 'Fictional service', buyer: 'Fictional buyer', objective: 'Explore fit' }, buyerSettings: { attitude: 'neutral', difficulty: 'intermediate', background: '' } }], submissions: [] };
}
function harness({ record = detail(), accountId = 'owner', sessions = [], loginRequired = false } = {}) {
  const elements = new Map(), requests = [], events = {}, state = { view: 'teams', account: { id: accountId }, sessions, settings: { keyConfigured: true } };
  class Element {
    constructor(id = '') { this.id = id; this.listeners = {}; this.dataset = {}; this.attributes = {}; this.value = ''; this.type = ''; this.children = []; this.hidden = false; this.isConnected = true; this.classList = { contains: () => false }; }
    set innerHTML(value) { this.inner = value; for (const c of this.children) if (elements.get(c.id) === c) elements.delete(c.id); this.children = []; for (const m of value.matchAll(/<(?:input|button|textarea|select|div|section)[^>]*\bid="([^"]+)"[^>]*>/g)) { const c = new Element(m[1]); c.value = m[0].match(/\bvalue="([^"]*)"/)?.[1] || ''; c.type = m[0].match(/\btype="([^"]*)"/)?.[1] || ''; elements.set(c.id, c); this.children.push(c); } }
    get innerHTML() { return this.inner || ''; }
    addEventListener(name, fn) { this.listeners[name] = fn; }
    setAttribute(key, value) { this.attributes[key] = value; }
    contains() { return true; }
    focus() {}
    closest() { return this; }
    querySelector() { return this.submitButton || null; }
  }
  for (const id of ['teams-view', 'teams-nav', 'teams-refresh', 'teams-content', 'teams-status', 'teams-error']) elements.set(id, new Element(id));
  const document = { visibilityState: 'visible', getElementById: id => elements.get(id) || null, addEventListener: (name, fn) => { events[name] = fn; }, querySelectorAll: () => [] };
  let special = null;
  const core = { getState: () => state, escapeHTML: value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])), addViews() {}, rememberDraft() {}, showView: name => { state.view = name; }, requestId: () => 'synthetic-team-operation', openSettings() {}, async api(path, options) { requests.push({ path, options }); if (loginRequired) { const e = new Error('Sign in to use teams.'); e.code = 'TEAM_LOGIN_REQUIRED'; throw e; } if (special) { const r = special(path, options); if (r instanceof Error) throw r; if (r !== undefined) return r; } if (path === '/api/teams') return { teams: [{ id: record.team.id, name: record.team.name, ...record.membership }] }; return record; } };
  const window = { AcademyCore: core, confirm: () => true, addEventListener: (name, fn) => { events[name] = fn; }, AcademyFeatures: { launchSessionResponse: () => {} } };
  class FakeFormData { constructor(form) { this.values = form.values; } get(name) { return this.values[name] ?? null; } }
  vm.runInNewContext(source, { window, document, navigator: { clipboard: { writeText: async () => {} } }, URL, Date, FormData: FakeFormData });
  const element = id => elements.get(id);
  async function click(dataset) { const button = new Element(); button.dataset = dataset; element('teams-view').listeners.click({ target: button }); await flush(); }
  async function submit(id, values, dataset = {}, member = false) { const form = new Element(id); form.values = values; form.dataset = dataset; form.reportValidity = () => true; form.submitButton = new Element(); form.classList.contains = name => member && name === 'teams-member-form'; form.elements = { shareTranscript: { checked: values.shareTranscript === true } }; element('teams-view').listeners.submit({ target: form, preventDefault() {} }); await flush(); }
  return { window, document, element, requests, events, click, submit, special: fn => { special = fn; }, async open() { await window.AcademyTeams.open(); if (!loginRequired) await click({ teamOpen: record.team.id }); } };
}

test('local unauthenticated mode explains real login instead of fabricating team access', async () => {
  const page = harness({ loginRequired: true }); await page.open(); const html = page.element('teams-content').innerHTML;
  assert.match(html, /Teams need a signed-in account/); assert.match(html, /https:\/\/ai-sales-academy-mvp.vercel.app\/login/); assert.doesNotMatch(html, /teams-create-form/);
});

test('pending membership never renders a supplied playbook, member directory, or assignments', async () => {
  const page = harness({ record: detail('learner', 'pending'), accountId: 'learner' }); await page.open(); const html = page.element('teams-content').innerHTML;
  assert.match(html, /waiting for owner approval/); assert.doesNotMatch(html, /Fictional shared process|owner@example|Fictional discovery practice|teams-settings-form/);
});

test('team names are escaped and only owners receive membership approval controls', async () => {
  const owner = detail(); owner.team.name = '<img src=x onerror=alert(1)>';
  const page = harness({ record: owner }); await page.open(); await page.click({ teamPanel: 'members' });
  assert.match(page.element('teams-content').innerHTML, /&lt;img/); assert.doesNotMatch(page.element('teams-content').innerHTML, /<img/); assert.match(page.element('teams-content').innerHTML, /Approve membership/);
  const manager = harness({ record: detail('manager'), accountId: 'manager' }); await manager.open(); await manager.click({ teamPanel: 'members' }); assert.doesNotMatch(manager.element('teams-content').innerHTML, /teams-member-form|Approve membership/);
});

test('sharing only offers current-version assigned calls and leaves transcript consent unchecked', async () => {
  const record = detail('learner'); record.members = [];
  const sessions = [{ id: 'personal-call', title: 'Private unrelated practice', mode: 'live', assessment: {} }, { id: 'old-version', title: 'Old assignment version', mode: 'live', assessment: {}, teamAssignment: { teamId: 'team-one', assignmentId: 'assignment-one', version: 1 } }, { id: 'assigned-call', title: 'Current assigned practice', mode: 'live', assessment: {}, teamAssignment: { teamId: 'team-one', assignmentId: 'assignment-one', version: 2 } }];
  const page = harness({ record, accountId: 'learner', sessions }); await page.open(); await page.click({ teamPanel: 'shared' }); const html = page.element('teams-content').innerHTML;
  assert.match(html, /Current assigned practice/); assert.doesNotMatch(html, /Private unrelated practice|Old assignment version/); assert.doesNotMatch(html, /id="teams-share-transcript"[^>]*\bchecked/);
  await page.submit('teams-share-form', { assignmentId: 'assignment-one', sessionId: 'assigned-call', shareTranscript: false }); const post = page.requests.find(r => r.path.endsWith('/submissions') && r.options?.method === 'POST');
  assert.equal(post.options.body.shareTranscript, false); assert.equal(post.options.body.sessionId, 'assigned-call'); assert.deepEqual(Object.keys(post.options.body).sort(), ['sessionId', 'shareTranscript']);
});

test('invite codes remain in memory, clear on leaving the view, and never appear in request URLs', async () => {
  const token = 'A'.repeat(43), page = harness(); await page.open(); page.special(path => path.endsWith('/invites') ? { teamId: 'team-one', token, expiresAt: '2026-11-02T15:00:00Z' } : undefined);
  await page.click({ teamAction: 'invite' }); assert.equal(page.element('teams-invite-code').value, token); assert.equal(page.element('teams-invite-code').type, 'password');
  page.window.AcademyTeams.onViewChange('setup'); assert.equal(page.element('teams-invite-code').value, ''); assert.equal(page.element('teams-invite-output').hidden, true); assert.equal(page.requests.some(r => r.path.includes(token)), false);
  assert.doesNotMatch(source, /localStorage|sessionStorage/);
});

test('membership approval sends an explicit scoped role and active status', async () => {
  const page = harness(); await page.open(); await page.click({ teamPanel: 'members' }); await page.submit('approve', { role: 'manager' }, { userId: 'learner' }, true);
  const write = page.requests.find(r => r.path.endsWith('/members/learner') && r.options?.method === 'PUT'); assert.equal(write.options.body.status, 'active'); assert.equal(write.options.body.role, 'manager'); assert.equal(Object.hasOwn(write.options.body, 'isAdmin'), false);
});


test('a failed access refresh removes an old private team detail instead of leaving it visible', async () => {
  const page = harness(); await page.open(); assert.match(page.element('teams-content').innerHTML, /A fictional shared process/);
  page.special(path => { if (path === '/api/teams/team-one') { const error = new Error('Team not found.'); error.code = 'TEAM_NOT_FOUND'; return error; } });
  await page.window.AcademyTeams.load(); assert.doesNotMatch(page.element('teams-content').innerHTML, /A fictional shared process|teams-settings-form/); assert.match(page.element('teams-error').textContent, /Team not found/);
});
