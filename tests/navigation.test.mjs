import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
const source = await readFile(new URL('../public/navigation.js', import.meta.url), 'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));
function harness({ hash = '', search = '', mobile = false, state: supplied = {} } = {}) {
  const elements = new Map(), events = {}, changes = [], calls = [];
  let document, currentSection = 'profile';
  class Element {
    constructor(id = '') { this.id = id; this.dataset = {}; this.attrs = {}; this.listeners = {}; this.children = []; this.isConnected = true; this.hidden = false; this.inert = false; this.disabled = false; this.classes = new Set(); this.classList = { add: n => this.classes.add(n), remove: n => this.classes.delete(n), toggle: (n, value) => value ? this.classes.add(n) : this.classes.delete(n), contains: n => this.classes.has(n) }; }
    set innerHTML(value) { this.inner = value; this.children = []; for (const m of value.matchAll(/<(a|button)[^>]*>/g)) { const e = new Element(m[0].match(/\bid="([^"]+)"/)?.[1] || ''); for (const a of m[0].matchAll(/([\w-]+)="([^"]*)"/g)) { e.attrs[a[1]] = a[2]; if (a[1].startsWith('data-')) e.dataset[a[1].slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = a[2]; } this.children.push(e); if (e.id) elements.set(e.id, e); } }
    get innerHTML() { return this.inner || ''; }
    addEventListener(name, fn) { this.listeners[name] = fn; }
    setAttribute(key, value) { this.attrs[key] = value; }
    getAttribute(key) { return this.attrs[key] || null; }
    removeAttribute(key) { delete this.attrs[key]; }
    querySelector() { return elements.get('primary-navigation').children[0]; }
    querySelectorAll() { return elements.get('primary-navigation').children; }
    focus() { document.activeElement = this; }
    scrollIntoView() { calls.push(['scrollScenario']); }
  }
  for (const id of ['primary-navigation', 'app-navigation', 'navigation-menu', 'navigation-backdrop', 'navigation-group-label', 'navigation-breadcrumb-group', 'navigation-breadcrumb-divider', 'today-title', 'today-description', 'breadcrumb-current', 'context-navigation', 'al-tabs', 'today-content', 'scenario-form', 'workspace']) elements.set(id, new Element(id));
  const body = new Element('body');
  document = { body, activeElement: elements.get('navigation-menu'), getElementById: id => elements.get(id) || null, querySelector: selector => selector === '.workspace' ? elements.get('workspace') : null, querySelectorAll: selector => selector === '[data-primary-group]' ? elements.get('primary-navigation').children : [], addEventListener: (name, fn) => { events[`document:${name}`] = fn; } };
  const state = { view: 'setup', booted: false, sending: false, sessions: [], activeSession: null, session: null, academy: { dashboard: { week: { goal: 3, completedCalls: 0 }, nextActions: [], recommendations: {} }, catalog: { skills: [] } }, ...supplied };
  const location = { hash, search, pathname: '/academy' };
  const media = { matches: mobile, addEventListener: (name, fn) => { events.media = fn; } };
  const history = { pushState: (_, __, url) => { changes.push({ type: 'push', url }); const u = new URL(url, 'https://academy.example'); location.hash = u.hash; location.search = u.search; }, replaceState: (_, __, url) => { changes.push({ type: 'replace', url }); const u = new URL(url, 'https://academy.example'); location.hash = u.hash; location.search = u.search; } };
  const core = { getState: () => state, escapeHTML: value => String(value ?? '').replaceAll('<', '&lt;').replaceAll('>', '&gt;'), addViews() {}, rememberDraft: () => calls.push(['rememberDraft']), notice: text => calls.push(['notice', text]), renderHistory: () => calls.push(['history']), renderSession: () => calls.push(['session']), renderFeedback: () => calls.push(['feedback']), showView(name) { state.view = name; window.AcademyNavigation?.onViewChange(name); }, async openPlan(options) { calls.push(['plan', options]); core.showView('plan'); }, async openSession(id) { calls.push(['openSession', id]); state.session = state.activeSession || state.sessions.find(s => s.id === id); core.showView('session'); } };
  const window = { AcademyCore: core, location, history, matchMedia: () => media, addEventListener: (name, fn) => { events[name] = fn; }, AcademyLearning: { getSnapshot: () => state.academy, getSection: () => currentSection, async open(section) { currentSection = section; core.showView('learning'); window.AcademyNavigation?.onSubsectionChange('learning', section); }, async openLesson(course, lesson) { calls.push(['lesson', course, lesson]); await window.AcademyLearning.open('courses'); } }, AcademyFeatures: { async open(name) { calls.push(['feature', name]); core.showView(name); } }, AcademyTeams: { async open() { calls.push(['teams']); core.showView('teams'); } } };
  vm.runInNewContext(source, { window, document });
  return { window, document, state, changes, calls, element: id => elements.get(id), ready: () => window.AcademyNavigation.onBootstrap(), async hash(value) { location.hash = value; events.hashchange(); await flush(); }, async route(path) { await window.AcademyNavigation.navigate(path); await flush(); }, events };
}

test('eight task destinations, with Home first, replace duplicated global feature tabs and deep links select their owning group', async () => {
  const page = harness({ hash: '#/workspace/references' }); await page.ready();
  assert.equal(page.element('primary-navigation').children.length, 8); assert.equal(page.element('primary-navigation').children[0].getAttribute('data-route') ?? page.element('primary-navigation').children[0].dataset?.route, '/home'); assert.equal(page.state.view, 'learning'); assert.equal(page.window.AcademyLearning.getSection(), 'library');
  assert.equal(page.document.body.dataset.navigationGroup, 'library'); assert.match(page.element('context-navigation').innerHTML, /Playbook/); assert.doesNotMatch(page.element('context-navigation').innerHTML, /Knowledge check/);
  assert.equal(page.element('primary-navigation').children.filter(e => e.getAttribute('aria-current') === 'page').length, 1);
});

test('hash back and forward open the corresponding focused workflows without losing the original plan', async () => {
  const page = harness({ hash: '#/learn/courses' }); await page.ready();
  assert.equal(page.window.AcademyLearning.getSection(), 'scenarios');
  await page.hash('#/practice/objections'); assert.equal(page.window.AcademyLearning.getSection(), 'objections');
  await page.hash('#/learn/plan'); assert.equal(page.state.view, 'plan'); assert.equal(page.calls.some(c => c[0] === 'plan'), true);
  await page.hash('#/review/bookmarks'); assert.equal(page.window.AcademyLearning.getSection(), 'feedback'); assert.equal(page.document.body.dataset.navigationGroup, 'review');
});

test('unknown routes and query credentials are removed without putting private IDs into new history URLs', async () => {
  const page = harness({ hash: '#/teams/private-member-id?token=private-token', search: '?apiKey=private-key' }); await page.ready();
  assert.equal(page.window.location.hash, '#/home'); assert.equal(page.window.location.search, ''); assert.equal(page.changes[0].type, 'replace');
  assert.equal(page.changes.some(c => /private-token|private-member-id|private-key/.test(c.url)), false);
});

test('an unfinished call is resumed without serializing its identifier into navigation', async () => {
  const page = harness({ state: { activeSession: { id: 'private-call-id', mode: 'live' } } }); await page.ready();
  assert.equal(page.state.view, 'session'); assert.equal(page.window.location.hash, '#/practice/call'); assert.equal(page.calls.some(c => c[0] === 'openSession' && c[1] === 'private-call-id'), true); assert.equal(page.changes.some(c => c.url.includes('private-call-id')), false);
});

test('in-flight AI replies block section changes and preserve the current draft', async () => {
  const page = harness({ hash: '#/practice/new' }); await page.ready(); page.state.sending = true; const remembered = page.calls.filter(c => c[0] === 'rememberDraft').length;
  await page.route('/today'); assert.equal(page.state.view, 'setup'); assert.equal(page.window.location.hash, '#/practice/new'); assert.equal(page.calls.filter(c => c[0] === 'rememberDraft').length, remembered); assert.match(page.calls.at(-1)[1], /current response/);
});

test('the established scenario form anchor remains a functioning scroll target', async () => {
  const page = harness({ hash: '#scenario-form' }); await page.ready(); assert.equal(page.state.view, 'setup'); assert.equal(page.calls.some(c => c[0] === 'scrollScenario'), true);
});

test('mobile navigation uses the same six links, traps focus, and restores the opener on Escape', async () => {
  const page = harness({ mobile: true }); await page.ready(); const opener = page.element('navigation-menu');
  opener.listeners.click(); assert.equal(opener.getAttribute('aria-expanded'), 'true'); assert.equal(page.element('app-navigation').getAttribute('aria-modal'), 'true'); assert.equal(page.element('workspace').inert, true);
  const links = page.element('primary-navigation').children;
  page.document.activeElement = links[0]; page.events['document:keydown']({ key: 'Tab', shiftKey: true, preventDefault() {} }); assert.equal(page.document.activeElement, links.at(-1));
  page.events['document:keydown']({ key: 'Tab', shiftKey: false, preventDefault() {} }); assert.equal(page.document.activeElement, links[0]);
  page.events['document:keydown']({ key: 'Escape', preventDefault() {} }); assert.equal(opener.getAttribute('aria-expanded'), 'false'); assert.equal(page.document.activeElement, opener); assert.equal(page.element('app-navigation').inert, true); assert.equal(page.element('workspace').inert, false);
});


test('Today uses the saved buyer and objective and avoids repeated Today breadcrumbs', async () => {
  const saved = { id: 'opaque-call', mode: 'live', buyerName: 'Casey', context: { objective: 'Ask for a discovery meeting.' } };
  const page = harness({ hash: '#/today', state: { activeSession: saved } }); await page.ready();
  assert.match(page.element('today-content').innerHTML, /Continue your call with Casey/); assert.match(page.element('today-content').innerHTML, /Ask for a discovery meeting/);
  assert.equal(page.element('today-title').textContent, 'Continue your practice.'); assert.equal(page.element('navigation-breadcrumb-group').textContent, 'Practice'); assert.equal(page.element('breadcrumb-current').textContent, 'Overview');
});

test('interview and presentation practice open their own setup page under one group', async () => {
  const page = harness({ hash: '#/prep/presentation' });
  const opened = [];
  page.window.AcademyStudentPractice = { async open(track) { opened.push(track); page.window.AcademyCore.showView('student'); } };
  await page.ready();
  assert.deepEqual(opened, ['presentation']); assert.equal(page.document.body.dataset.navigationGroup, 'student');
  assert.match(page.element('context-navigation').innerHTML, /Interview practice/); assert.match(page.element('context-navigation').innerHTML, /Presentation rehearsal/);
  await page.route('/prep/interview'); assert.deepEqual(opened, ['presentation', 'interview']); assert.equal(page.window.location.hash, '#/prep/interview');
});

test('a refreshed call review reopens the call this tab last reviewed, without its ID in the URL', async () => {
  const page = harness({ hash: '#/review/call', state: { sessions: [{ id: 'private-call-id', mode: 'live', assessment: { skills: [] } }] } });
  page.window.sessionStorage = { getItem: key => key === 'academy.reviewCall' ? 'private-call-id' : null };
  await page.ready();
  assert.equal(page.calls.some(c => c[0] === 'openSession' && c[1] === 'private-call-id'), true);
  assert.equal(page.state.view, 'feedback'); assert.equal(page.window.location.hash, '#/review/call');
  assert.equal(page.element('navigation-group-label').textContent, 'Feedback & progress');
  assert.equal(page.changes.some(c => c.url.includes('private-call-id')), false);
  const other = harness({ hash: '#/review/call' });
  other.window.sessionStorage = { getItem: () => 'call-from-another-account' };
  await other.ready();
  assert.equal(other.calls.some(c => c[0] === 'openSession'), false, 'Only a call in this workspace can be reopened.');
  assert.equal(other.window.location.hash, '#/review/history');
});

test('Your calls leads the Feedback & progress pages', async () => {
  const page = harness({ hash: '#/review/history' }); await page.ready();
  const links = [...page.element('context-navigation').innerHTML.matchAll(/data-route="[^"]+"[^>]*>([^<]+)</g)].map(m => m[1]);
  assert.deepEqual(links.slice(0, 3), ['Your calls', 'Progress', 'Practice focus']);
});
