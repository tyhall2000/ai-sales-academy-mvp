import test from 'node:test';
import assert from 'node:assert/strict';
import { teamAnalytics } from '../team-analytics.mjs';
import { createTeamsApi } from '../teams-api.mjs';

const NOW = '2026-11-10T12:00:00.000Z';
const skills = (...statuses) => ['opening', 'discovery', 'objections', 'next_step'].map((skillId, index) => ({ skillId, status: statuses[index] }));
const SECRET = 'PRIVATE transcript line that must never reach analytics';
function detail(role = 'owner') {
  return {
    team: { id: 'team', name: 'Fictional team' }, membership: { role, status: 'active' },
    members: [
      { userId: 'owner', name: 'Olive Owner', role: 'owner', status: 'active', email: 'owner@example.invalid' },
      { userId: 'a', name: 'Ada Learner', role: 'learner', status: 'active', email: 'ada@example.invalid' },
      { userId: 'b', name: 'Ben Learner', role: 'learner', status: 'active' },
      { userId: 'gone', name: 'Removed Person', role: 'learner', status: 'removed' },
    ],
    assignments: [
      { id: 'cold', title: 'Cold opener', focusSkill: 'opening', callType: 'cold', archived: false, assigneeId: null },
      { id: 'solo', title: 'Ben only', focusSkill: 'objections', callType: 'discovery', archived: false, assigneeId: 'b' },
      { id: 'old', title: 'Archived drill', focusSkill: 'discovery', callType: 'cold', archived: true, assigneeId: null },
    ],
    submissions: [
      { id: 's1', assignmentId: 'cold', userId: 'a', userName: 'Ada Learner', shareTranscript: true, createdAt: '2026-11-03T10:00:00.000Z', revokedAt: null, payload: { skills: skills('needs_practice', 'developing', 'not_observed', 'needs_practice'), transcript: [{ id: 't1', role: 'learner', text: SECRET }], assessment: { summary: SECRET, skills: [{ skillId: 'opening', status: 'needs_practice', rationale: SECRET, evidence: [{ turnId: 't1', quote: SECRET }] }] } } },
      { id: 's2', assignmentId: 'cold', userId: 'a', userName: 'Ada Learner', shareTranscript: false, createdAt: '2026-11-09T10:00:00.000Z', revokedAt: null, payload: { skills: skills('demonstrated', 'demonstrated', 'not_observed', 'developing') } },
      { id: 's3', assignmentId: 'solo', userId: 'b', userName: 'Ben Learner', shareTranscript: false, createdAt: '2026-10-28T10:00:00.000Z', revokedAt: null, payload: { skills: skills('demonstrated', 'needs_practice', 'demonstrated', 'demonstrated') } },
      // Withdrawn: the service empties the payload and stamps revokedAt.
      { id: 's4', assignmentId: 'cold', userId: 'b', userName: 'Ben Learner', shareTranscript: false, createdAt: '2026-11-08T10:00:00.000Z', revokedAt: '2026-11-09T09:00:00.000Z', payload: {} },
      // From a member who was removed from the team.
      { id: 's5', assignmentId: 'cold', userId: 'gone', userName: 'Removed Person', shareTranscript: false, createdAt: '2026-11-08T10:00:00.000Z', revokedAt: null, payload: { skills: skills('demonstrated', 'demonstrated', 'demonstrated', 'demonstrated') } },
    ],
  };
}

test('team analytics count only current members’ shared, unwithdrawn results', () => {
  const report = teamAnalytics(detail(), NOW);
  assert.deepEqual(report.totals, { activeMembers: 3, activeAssignments: 2, sharedResults: 3, membersWhoShared: 2, sharedWithTranscript: 1, lastSharedAt: '2026-11-09T10:00:00.000Z' });
  const opening = report.skills.find(skill => skill.skillId === 'opening');
  assert.deepEqual({ demonstrated: opening.demonstrated, needsPractice: opening.needsPractice, observed: opening.observed, percent: opening.demonstratedPercent }, { demonstrated: 2, needsPractice: 1, observed: 3, percent: 67 });
  const objections = report.skills.find(skill => skill.skillId === 'objections');
  assert.deepEqual({ observed: objections.observed, notObserved: objections.notObserved, percent: objections.demonstratedPercent }, { observed: 1, notObserved: 2, percent: 100 });
});

test('members are listed by name with their latest shared statuses, including members who have shared nothing', () => {
  const report = teamAnalytics(detail(), NOW);
  assert.deepEqual(report.members.map(member => member.name), ['Ada Learner', 'Ben Learner', 'Olive Owner']);
  const [ada, ben, owner] = report.members;
  assert.deepEqual({ shared: ada.sharedResults, assignments: ada.assignmentsShared, last: ada.lastSharedAt, opening: ada.latestSkills.opening }, { shared: 2, assignments: 1, last: '2026-11-09T10:00:00.000Z', opening: 'demonstrated' });
  assert.equal(ben.sharedResults, 1, 'a withdrawn result is not counted');
  assert.deepEqual({ shared: owner.sharedResults, last: owner.lastSharedAt, latest: owner.latestSkills }, { shared: 0, last: null, latest: null });
});

test('assignments report who shared, and the weekly series covers eight UTC weeks', () => {
  const report = teamAnalytics(detail(), NOW);
  const cold = report.assignments.find(item => item.id === 'cold'), solo = report.assignments.find(item => item.id === 'solo');
  assert.deepEqual({ assignedTo: cold.assignedTo, eligible: cold.eligibleMembers, members: cold.membersShared, results: cold.sharedResults }, { assignedTo: 'Everyone', eligible: 3, members: 1, results: 2 });
  assert.deepEqual({ assignedTo: solo.assignedTo, eligible: solo.eligibleMembers, members: solo.membersShared }, { assignedTo: 'Ben Learner', eligible: 1, members: 1 });
  assert.equal(report.assignments.at(-1).archived, true);
  assert.equal(report.weekly.length, 8);
  assert.equal(report.weekly.at(-1).weekStart, '2026-11-09');
  assert.equal(report.weekly.at(-1).sharedResults, 1);
  assert.equal(report.weekly.at(-2).sharedResults, 1);
  assert.equal(report.weekly.reduce((sum, week) => sum + week.sharedResults, 0), 3);
});

test('the report never carries transcripts, quotes, rationale, summaries or email addresses', () => {
  const serialized = JSON.stringify(teamAnalytics(detail(), NOW));
  assert.doesNotMatch(serialized, /PRIVATE transcript/);
  assert.doesNotMatch(serialized, /example\.invalid|"email"|"transcript"|"rationale"|"evidence"|"summary"/);
});

test('an empty or malformed team produces zeros rather than an error', () => {
  const report = teamAnalytics({ membership: { role: 'owner', status: 'active' }, members: null, assignments: undefined, submissions: [null, { userId: 'x' }] }, NOW);
  assert.equal(report.totals.sharedResults, 0);
  assert.equal(report.skills.every(skill => skill.observed === 0 && skill.demonstratedPercent === null), true);
  assert.deepEqual(report.members, []);
});

test('the analytics route re-checks the caller’s current role on the server', async () => {
  let role = 'owner', status = 'active', calls = 0;
  const teams = { detail: async (actor, teamId) => { calls++; assert.equal(actor.id, 'verified-user'); assert.equal(teamId, 'team'); const value = detail(role); value.membership.status = status; if (role === 'learner') { value.members = []; value.submissions = value.submissions.filter(item => item.userId === 'a'); } return value; } };
  const api = createTeamsApi({ getTeams: async () => teams, account: { id: 'verified-user', name: 'Verified', email: 'verified@example.invalid', emailVerified: true }, getState: () => ({ sessions: [] }), setState: () => {}, persist: async () => {}, createSession: () => null, publicSession: value => value, nextExercise: () => null, academySnapshot: () => ({}), providerCall: async () => ({ data: {} }), locked: async (_a, _b, fn) => fn() });
  // A role or user supplied by the browser is ignored: the actor is the verified account.
  const allowed = await api.handle({ pathname: '/api/teams/team/analytics', method: 'GET', body: { role: 'owner', userId: 'someone-else' } });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.body.analytics.totals.sharedResults, 3);
  role = 'manager';
  assert.equal((await api.handle({ pathname: '/api/teams/team/analytics', method: 'GET' })).status, 200);
  role = 'learner';
  await assert.rejects(api.handle({ pathname: '/api/teams/team/analytics', method: 'GET', body: { role: 'owner' } }), error => error.status === 403 && error.code === 'TEAM_ROLE_REQUIRED');
  role = 'manager'; status = 'pending';
  await assert.rejects(api.handle({ pathname: '/api/teams/team/analytics', method: 'GET' }), error => error.status === 403 && error.code === 'TEAM_ROLE_REQUIRED');
  assert.equal(calls, 4, 'the role is read from the team service on every request');
  await assert.rejects(api.handle({ pathname: '/api/teams/team/analytics', method: 'POST', body: {} }), error => error.status === 404);
});

test('without a signed-in account the analytics route reports that teams need the hosted Academy', async () => {
  const api = createTeamsApi({ getTeams: undefined, account: null, getState: () => ({ sessions: [] }), setState: () => {}, persist: async () => {}, createSession: () => null, publicSession: value => value, nextExercise: () => null, academySnapshot: () => ({}), providerCall: async () => ({ data: {} }), locked: async (_a, _b, fn) => fn() });
  await assert.rejects(api.handle({ pathname: '/api/teams/team/analytics', method: 'GET' }), error => error.status === 409 && error.code === 'TEAM_LOGIN_REQUIRED');
});

test('the analytics page renderer shows the server report and escapes member and assignment names', async () => {
  const { readFile } = await import('node:fs/promises');
  const vm = await import('node:vm');
  const source = await readFile(new URL('../public/team-analytics.js', import.meta.url), 'utf8');
  const escapeHTML = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const requests = [], window = { AcademyCore: { escapeHTML, api: async path => { requests.push(path); return { analytics: { totals: {} } }; } } };
  vm.runInNewContext(source, { window });
  const hostile = detail();
  hostile.members[1].name = '<img src=x onerror=alert(1)>';
  hostile.assignments[0].title = '<script>bad()</script>';
  const html = window.AcademyTeamAnalytics.html(teamAnalytics(hostile, NOW));
  assert.doesNotMatch(html, /<img|<script/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html, /&lt;script&gt;bad\(\)&lt;\/script&gt;/);
  assert.match(html, /Members who shared/); assert.match(html, /2<span> \/ 3<\/span>/);
  assert.match(html, /Demonstrated in 2 of 3 observed/);
  assert.match(html, /Listed by name, not ranked/);
  assert.match(html, /1 of 3/);
  assert.match(html, /not an employment assessment/);
  assert.match(window.AcademyTeamAnalytics.html(null), /not available/);
  await window.AcademyTeamAnalytics.load('team/../x');
  assert.deepEqual(requests, ['/api/teams/team%2F..%2Fx/analytics']);
});

test('class completion compares each learner\'s first shared result with the due date, and the CSV is safe to open in a spreadsheet', async () => {
  const { readFile } = await import('node:fs/promises');
  const vm = await import('node:vm');
  const report = detail();
  report.team = { classroom: { kind: 'class', term: 'Spring 2027' } };
  report.assignments[0].classwork = { dueAt: '2026-01-01T00:00:00.000Z' };
  report.members[1].name = '=HYPERLINK(\"http://bad\")';
  const analytics = teamAnalytics(report, NOW);
  assert.equal(analytics.classroom.term, 'Spring 2027');
  assert.ok(analytics.completion.length >= 1);
  for (const row of analytics.completion) for (const value of Object.values(row.byAssignment)) assert.ok(['on_time', 'late', 'shared', 'missing', 'not_yet'].includes(value));
  const source = await readFile(new URL('../public/team-analytics.js', import.meta.url), 'utf8');
  const window = { AcademyCore: { escapeHTML: value => String(value).replace(/[&<>\"']/g, c => '&#' + c.charCodeAt(0) + ';'), api: async () => ({}) } };
  vm.runInNewContext(source, { window });
  const csv = window.AcademyTeamAnalytics.completionCSV(analytics);
  assert.doesNotMatch(csv, /(^|,)\"=/m, 'A cell never starts with a formula character.');
  assert.match(csv, /\"'=HYPERLINK/);
});
