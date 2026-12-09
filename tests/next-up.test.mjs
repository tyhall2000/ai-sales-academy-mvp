import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../public/next-up.js', import.meta.url), 'utf8');
const escapeHTML = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const names = { opening: 'Opening', discovery: 'Discovery', objections: 'Objection handling', next_step: 'Securing a next step' };

function call(id, overrides = {}) {
  return { id, mode: 'live', scenarioTitle: 'Clinic scheduling', buyerName: 'Fictional buyer', updatedAt: '2026-12-01T12:00:00Z', assessment: { summary: 'Limited evidence.', nextAction: 'Ask what a missed booking costs.', prioritySkillId: 'objections', transcriptionConcern: false, skills: [] }, ...overrides };
}

function harness({ sessions = [], dashboard = {} } = {}) {
  const calls = [], listeners = {};
  const state = { sessions, scenarios: [], academy: { dashboard } };
  const core = {
    getState: () => state, escapeHTML, skillName: id => names[id],
    busy: () => {}, notice: text => calls.push(['notice', text]),
    api: async path => { calls.push(['api', path]); return { session: sessions.find(item => path.endsWith(encodeURIComponent(item.id))) }; },
    updateEnvelope: result => { state.session = result.session; },
    retrySession: async () => calls.push(['retry', state.session?.id]),
  };
  const document = { body: { getAttribute: () => null }, addEventListener: (name, fn) => { listeners[name] = fn; } };
  const window = { AcademyCore: core };
  vm.runInNewContext(source, { window, document });
  return { nextUp: window.AcademyNextUp, state, calls, click: target => listeners.click({ target, preventDefault() {} }) };
}

test('Next up uses the dashboard recommendation first, and the same skill on Home and on a call', () => {
  const latest = call('call-b');
  const page = harness({ sessions: [latest, call('call-a')], dashboard: { nextActions: [{ type: 'diagnostic', label: 'Take the sales knowledge check' }, { type: 'review', focusSkillId: 'discovery', reason: 'Revisit a skill identified in usable call evidence.' }], duePractice: [{}] } });
  assert.equal(page.nextUp.pick().skillId, 'discovery');
  assert.equal(page.nextUp.pick(call('call-a')).skillId, 'discovery', 'A call\'s own priority does not override the shared recommendation.');
  const home = page.nextUp.card({ context: 'home' });
  assert.match(home, /Practice discovery/); assert.match(home, /data-next-up-practice="call-b"/); assert.match(home, /1 due/);
  assert.doesNotMatch(home, /knowledge check|lesson|quiz/i, 'Course leftovers never appear in Next up.');
  const feedback = page.nextUp.card({ session: call('call-a'), context: 'feedback', bare: true });
  assert.match(feedback, /Practice discovery/); assert.match(feedback, /data-next-up-practice="call-a"/); assert.match(feedback, /From this call/);
});

test('without a dashboard recommendation, the viewed call\'s priority skill is used and labelled as such', () => {
  const page = harness({ sessions: [call('call-a')] });
  const choice = page.nextUp.pick(page.state.sessions[0]);
  assert.equal(choice.skillId, 'objections'); assert.match(choice.reason, /This call/);
});

test('first-time, sample and unclear-transcript cases never invent a focus or a grade', () => {
  const empty = harness();
  assert.match(empty.nextUp.card(), /Have your first practice call/);
  assert.match(empty.nextUp.card(), /data-route="\/practice\/scenarios"/);
  const sample = harness({ sessions: [] }).nextUp.card({ session: call('sample', { mode: 'walkthrough' }), context: 'feedback' });
  assert.match(sample, /does not count/); assert.doesNotMatch(sample, /data-next-up-practice/);
  const unclear = harness({ sessions: [] }).nextUp.card({ session: call('unclear', { assessment: { transcriptionConcern: true, skills: [] } }), context: 'feedback' });
  assert.match(unclear, /Check the words first/);
  for (const html of [sample, unclear, empty.nextUp.card()]) assert.doesNotMatch(html, /\/ ?100|score|grade|%/i);
});

test('the skills strip shows levels in words from existing history, and nothing before any evidence', () => {
  assert.equal(harness().nextUp.skillStrip(), '');
  const page = harness({ dashboard: { readiness: { skills: [{ skillId: 'discovery', latestEvidenceStatus: 'developing', trend: 'improving', history: [{ status: 'needs_practice', source: 'practice' }, { status: 'developing', source: 'real_call' }] }] } } });
  const html = page.nextUp.skillStrip();
  assert.match(html, /How your skills are moving/); assert.match(html, /Developing/); assert.match(html, /Improving/); assert.match(html, /ws-dot-real/);
  assert.doesNotMatch(html, /\d+ ?\/ ?100|%/);
});

test('Practice this scenario again loads the chosen call before retrying, and only on an explicit click', async () => {
  const page = harness({ sessions: [call('call-a')] });
  assert.equal(page.calls.length, 0, 'Rendering never starts a practice.');
  page.click({ closest: selector => selector === '[data-next-up-practice]' ? { dataset: { nextUpPractice: 'call-a' } } : null });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(page.calls, [['api', '/api/sessions/call-a'], ['retry', 'call-a']]);
});

test('call titles escape scenario and buyer names', () => {
  const page = harness();
  assert.equal(page.nextUp.callTitle(call('x', { scenarioTitle: 'Clinic', buyerName: 'Dana' })), 'Clinic · Dana');
  assert.equal(page.nextUp.callTitle(call('x', { scenarioTitle: null, buyerName: 'Dana' })), 'Call with Dana');
  const risky = harness({ sessions: [call('x', { scenarioTitle: '<img src=x>' })] }).nextUp.card({ context: 'home' });
  assert.match(risky, /Last call: &lt;img/); assert.doesNotMatch(risky, /<img/);
});
