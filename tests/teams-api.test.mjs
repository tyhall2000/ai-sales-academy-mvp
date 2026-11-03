import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { createHostedServer } from '../cloud.mjs';
import { createAppServer } from '../server.mjs';
import { AcademyTeamsError } from '../cloud-teams.mjs';
import { SKILLS } from '../learning.mjs';

const ORIGIN = 'https://teams-fixture.example';
const KEY = 'AQ.fixture_team_api_key_not_a_real_secret_12345';
const DB_SECRET = 'private_team_service_database_secret_fixture';
const AUTH_SECRET = 'private_verified_identity_token_fixture';
const TEAM_ID = 'fixture-team', ASSIGNMENT_ID = 'fixture-assignment';
const USER_A = { id: 'learner-a', name: 'Fictional learner A', email: 'learner-a@example.invalid', emailVerified: true, authToken: AUTH_SECRET };
const USER_B = { id: 'learner-b', name: 'Fictional learner B', email: 'learner-b@example.invalid', emailVerified: true };
const ROLE_BODY = { id: 'body-victim', userId: 'body-victim', ownerId: 'body-victim', actor: { id: 'body-victim' }, role: 'owner', isOwner: true };
const jsonCandidate = value => new Response(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: typeof value === 'string' ? value : JSON.stringify(value) }] } }] }), { status: 200 });
const pause = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
async function until(predicate) { const end = Date.now() + 5000; while (Date.now() < end) { const value = await predicate(); if (value) return value; await pause(5); } throw new Error('Timed out waiting for isolated team fixture.'); }
function fakeTeams() {
  const calls = [], members = new Set([USER_A.id, USER_B.id]);
  const controls = { version: 1, context: { offer: 'Fictional scheduling service for a repair team', buyer: 'A fictional operations buyer evaluating an existing calendar', objective: 'Understand the workflow and agree on an optional next review' }, beforeAssignment: null };
  const settings = { attitude: 'skeptical', difficulty: 'beginner', background: 'A fictional organizational buyer who wants clear implementation limits.' };
  const playbook = 'TEAM_PLAYBOOK_ALLOWED_MARKER: ask how scheduling assignments and follow-up are currently handled; do not invent savings.';
  function record(method, actor, args) { calls.push({ method, actor: structuredClone(actor), args: structuredClone(args) }); }
  function authorized(actor, teamId = TEAM_ID) { if (!members.has(actor.id) || teamId !== TEAM_ID) throw new AcademyTeamsError(404, 'TEAM_NOT_FOUND', 'This team was not found.'); }
  function assignment(assignmentId) {
    const snapshot = { title: 'Practice a useful scheduling discovery', market: 'b2b', callType: 'discovery', focusSkill: 'discovery', context: structuredClone(controls.context), buyerSettings: structuredClone(settings) };
    return { teamId: TEAM_ID, assignmentId, assignmentVersion: controls.version, teamPlaybook: playbook,
      privateRoster: [{ email: 'never-send-roster@example.invalid', token: AUTH_SECRET }], databaseSecret: DB_SECRET,
      practice: { ...structuredClone(snapshot), teamAssignment: { teamId: TEAM_ID, assignmentId, version: controls.version }, teamAssignmentSnapshot: { ...snapshot, privateSnapshotMarker: 'TEAM_ASSIGNMENT_SNAPSHOT_PRIVATE_MARKER' } } };
  }
  const service = {
    databaseSecret: DB_SECRET,
    async list(actor) { record('list', actor, []); return { teams: members.has(actor.id) ? [{ id: TEAM_ID, name: 'Fictional training team', role: 'learner', status: 'active' }] : [] }; },
    async create(actor, input) { record('create', actor, [input]); return { team: { id: TEAM_ID, name: input.name }, membership: { role: 'owner', status: 'active' } }; },
    async join(actor, input) { record('join', actor, [input]); return { team: { id: TEAM_ID, name: 'Fictional training team' }, membership: { role: 'learner', status: 'pending' } }; },
    async detail(actor, teamId) { record('detail', actor, [teamId]); authorized(actor, teamId); return { team: { id: TEAM_ID, name: 'Fictional training team', playbook }, membership: { role: 'learner', status: 'active' }, members: [], assignments: [], submissions: [] }; },
    async update(actor, teamId, input) { record('update', actor, [teamId, input]); authorized(actor, teamId); return { team: { id: teamId, ...input } }; },
    async invite(actor, teamId) { record('invite', actor, [teamId]); authorized(actor, teamId); return { token: 'synthetic-invite-token', teamId }; },
    async member(actor, teamId, memberId, input) { record('member', actor, [teamId, memberId, input]); authorized(actor, teamId); return { changed: true }; },
    async saveAssignment(actor, teamId, input) { record('saveAssignment', actor, [teamId, input]); authorized(actor, teamId); return { assignment: { id: ASSIGNMENT_ID, title: input.title } }; },
    async archiveAssignment(actor, teamId, assignmentId) { record('archiveAssignment', actor, [teamId, assignmentId]); authorized(actor, teamId); return { archived: true }; },
    async assignmentForPractice(actor, teamId, assignmentId) {
      record('assignmentForPractice', actor, [teamId, assignmentId]);
      if (controls.beforeAssignment) await controls.beforeAssignment(actor, teamId, assignmentId);
      authorized(actor, teamId);
      if (![ASSIGNMENT_ID, 'second-assignment'].includes(assignmentId)) throw new AcademyTeamsError(404, 'TEAM_ASSIGNMENT_NOT_FOUND', 'This assignment was not found.');
      return assignment(assignmentId);
    },
    async submit(actor, teamId, assignmentId, input) {
      record('submit', actor, [teamId, assignmentId, input]); authorized(actor, teamId);
      if (input.session.status !== 'complete' || !input.session.assessment || input.session.assessment.transcriptionConcern !== false) throw new AcademyTeamsError(400, 'TEAM_COMPLETED_PRACTICE_REQUIRED', 'Choose a completed reliable practice.');
      return { submission: { id: 'shared-fixture-result', teamId, assignmentId, userId: actor.id, sessionId: input.session.id, shareTranscript: input.shareTranscript } };
    },
    async revokeSubmission(actor, teamId, submissionId) { record('revokeSubmission', actor, [teamId, submissionId]); authorized(actor, teamId); return { revoked: true, id: submissionId }; },
  };
  return { service, calls, members, controls, playbook };
}

class FakeGoogle extends EventEmitter {
  constructor() { super(); this.readyState = 0; this.bufferedAmount = 0; this.sent = []; queueMicrotask(() => { this.readyState = WebSocket.OPEN; this.emit('open'); }); }
  send(raw) { const value = JSON.parse(raw); this.sent.push(value); if (value.setup) queueMicrotask(() => this.emit('message', Buffer.from(JSON.stringify({ setupComplete: {} })))); }
  google(value) { this.emit('message', Buffer.from(JSON.stringify(value))); }
  close() { if (this.readyState === WebSocket.CLOSED) return; this.readyState = WebSocket.CLOSED; queueMicrotask(() => this.emit('close', 1000)); }
}

async function fixture(t) {
  const teams = fakeTeams(), states = new Map(), leases = new Map(), tickets = new Map();
  const mappings = new Map([[USER_A.id, randomUUID()], [USER_B.id, randomUUID()]]);
  let reservations = 0;
  const database = { states, leases,
    async initialize() {}, async accountWorkspace(userId) { return mappings.get(userId); },
    async acquireLease(workspaceId, holder) { if (leases.has(workspaceId)) return false; leases.set(workspaceId, holder); return true; },
    async releaseLease(workspaceId, holder) { if (leases.get(workspaceId) === holder) leases.delete(workspaceId); },
    persistence(workspaceId, holder) { return { async readState(fallback) { return structuredClone(states.get(workspaceId) ?? fallback); }, async writeState(state) { assert.equal(leases.get(workspaceId), holder); states.set(workspaceId, structuredClone(state)); } }; },
    async reserveRequest() { reservations++; return { requests: reservations, limit: 60 }; }, async rateRequest() {},
    async issueTicket(workspaceId, ticket) { const token = randomUUID().replaceAll('-', '') + randomUUID().slice(0, 11).replaceAll('-', 'x'); tickets.set(token, { workspaceId, ticket }); return token; },
    async consumeTicket(workspaceId, token) { const found = tickets.get(token); if (!found || found.workspaceId !== workspaceId) return null; tickets.delete(token); return found.ticket; },
  };
  const apps = [], upstreams = [], providerRequests = [], clients = [];
  const users = { a: USER_A, b: USER_B };
  const identityFor = req => { const selected = req.headers.cookie?.match(/(?:^|;\s*)fixture_actor=([ab])(?:;|$)/)?.[1]; return selected ? { user: users[selected], session: { id: `verified-session-${selected}`, userId: users[selected].id, expiresAt: new Date(Date.now() + 3600000).toISOString() } } : null; };
  const authentication = { getSession: async req => identityFor(req), async handle(req, res) { res.writeHead(404); res.end('{}'); } };
  const administration = { async getAccess() { return { allowed: true, status: 'active', isOwner: false, ownerAssigned: false, ownerSetupAvailable: false }; }, async handle(req, res) { res.writeHead(403, { 'content-type': 'application/json' }); res.end('{"error":{"code":"OWNER_REQUIRED"}}'); } };
  const server = createHostedServer({ database, authentication, administration, teams: teams.service,
    env: { APP_ORIGIN: ORIGIN, ACADEMY_SESSION_SECRET: 'fictional-team-fixture-signing-secret-32-characters', GEMINI_API_KEY: KEY, GEMINI_MODEL: 'gemini-flash-lite-latest' }, sessionCheckMs: 10, disconnectGraceMs: 10,
    liveConnector: () => { const upstream = new FakeGoogle(); upstreams.push(upstream); return upstream; },
    appFactory: async config => {
      const app = await createAppServer({ ...config, fetchImpl: async (_url, options) => {
        const request = JSON.parse(options.body); providerRequests.push(request);
        if (request.generationConfig.responseJsonSchema?.properties?.skills) {
          const current = [...states.values()].flatMap(state => state.sessions).find(session => session.status === 'assessing');
          const learner = current.transcript.find(turn => turn.role === 'learner');
          return jsonCandidate({ summary: 'A saved provisional team-practice observation.', nextAction: 'Ask a relevant follow-up.', prioritySkillId: 'discovery', transcriptionConcern: false, objections: [], skills: SKILLS.map(skill => ({ skillId: skill.id, status: skill.id === 'discovery' ? 'developing' : 'not_observed', rationale: 'Limited evidence from this actual fictional turn.', evidence: skill.id === 'discovery' ? [{ turnId: learner.id, quote: learner.text }] : [] })) });
        }
        return jsonCandidate('Our fictional coordinator currently handles scheduling.');
      } }); apps.push(app); return app;
    },
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port, csrf = new Map();
  t.after(async () => {
    for (const client of clients) client.terminate();
    for (const app of apps) await app.closeLiveCalls();
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    await until(() => leases.size === 0);
  });
  function api(route, body, method = body === undefined ? 'GET' : 'POST', user = 'a', options = {}) {
    return new Promise((resolve, reject) => {
      const encoded = body === undefined ? undefined : JSON.stringify(body);
      const headers = { host: new URL(ORIGIN).host, origin: options.origin ?? ORIGIN, ...(user ? { cookie: `fixture_actor=${user}` } : {}), ...(options.noCsrf ? {} : { 'x-csrf-token': csrf.get(user) || '' }), ...(encoded === undefined ? {} : { 'content-type': 'application/json', 'content-length': Buffer.byteLength(encoded) }) };
      const req = http.request({ hostname: '127.0.0.1', port, path: route, method, headers, agent: false }, res => {
        const chunks = []; res.on('data', chunk => chunks.push(chunk)); res.on('end', () => {
          try {
            const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            for (const secret of [KEY, DB_SECRET, AUTH_SECRET]) assert(!JSON.stringify(value).includes(secret), 'Private server credentials must not be in HTTP responses.');
            if (route === '/api/bootstrap' && value.csrfToken) csrf.set(user, value.csrfToken);
            resolve({ status: res.statusCode, body: value });
          } catch (error) { reject(error); }
        });
      }); req.once('error', reject); req.setTimeout(5000, () => req.destroy(new Error('Team HTTP fixture timed out.'))); req.end(encoded);
    });
  }
  await api('/api/bootstrap', undefined, 'GET', 'a'); await api('/api/bootstrap', undefined, 'GET', 'b');
  async function connect(ticket, user = 'a') {
    const client = new WebSocket(`ws://127.0.0.1:${port}${ticket.websocketPath}`, { origin: ORIGIN, headers: { host: new URL(ORIGIN).host, cookie: `fixture_actor=${user}` } }); clients.push(client);
    const events = []; client.on('message', raw => events.push(JSON.parse(raw)));
    await new Promise((resolve, reject) => { client.once('open', resolve); client.once('error', reject); });
    return { client, events, wait: type => until(() => events.find(event => event.type === type)) };
  }
  async function assigned(requestId = 'assigned-call') { return api(`/api/teams/${TEAM_ID}/assignments/${ASSIGNMENT_ID}/practice`, { requestId }); }
  async function completeAssigned() {
    const started = await assigned(); assert.equal(started.status, 201);
    const id = started.body.session.id;
    assert.equal((await api(`/api/sessions/${id}/message`, { requestId: 'team-message-one', text: 'How are scheduling requests assigned today?' })).status, 200);
    assert.equal((await api(`/api/sessions/${id}/message`, { requestId: 'team-message-two', text: 'What happens when an appointment needs a follow-up?' })).status, 200);
    const assessed = await api(`/api/sessions/${id}/assess`, { requestId: 'team-assessment' }); assert.equal(assessed.status, 200);
    return assessed.body.session;
  }
  return { api, connect, assigned, completeAssigned, teams, database, states, mappings, providerRequests, upstreams, get reservations() { return reservations; } };
}

test('local teams explain login requirements, and hosted team routes require verified-account, CSRF, and same-origin access', async t => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'teams-local-'));
  const server = await createAppServer({ dataDir: folder, envKey: KEY });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await server.closeLiveCalls(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await fs.rm(folder, { recursive: true, force: true }); });
  const local = await fetch(`http://127.0.0.1:${server.address().port}/api/teams`);
  assert.equal(local.status, 409); assert.equal((await local.json()).error.code, 'TEAM_LOGIN_REQUIRED');
  const f = await fixture(t);
  assert.equal((await f.api('/api/teams', undefined, 'GET', null)).status, 401);
  assert.equal((await f.api('/api/teams', { name: 'Forbidden without CSRF' }, 'POST', 'a', { noCsrf: true })).status, 403);
  assert.equal((await f.api('/api/teams', undefined, 'GET', 'a', { origin: 'https://attacker.invalid' })).status, 403);
  assert.equal(f.teams.calls.length, 0);
});

test('every team service actor is server-derived and untrusted role/user identifiers cannot grant global ownership', async t => {
  const f = await fixture(t);
  const created = await f.api('/api/teams', { ...ROLE_BODY, name: 'An explicitly requested team' });
  assert.equal(created.status, 201);
  assert.deepEqual(f.teams.calls.at(-1).args[0], { name: 'An explicitly requested team' });
  const joined = await f.api('/api/teams/join', { ...ROLE_BODY, token: 'synthetic-invite-token' });
  assert.equal(joined.status, 200); assert.equal(joined.body.membership.role, 'learner'); assert.equal(joined.body.membership.status, 'pending');
  await f.api(`/api/teams/${TEAM_ID}`, { ...ROLE_BODY, name: 'Changed team name', playbook: 'A deliberately shared playbook.' }, 'PUT');
  assert.deepEqual(f.teams.calls.at(-1).args[1], { name: 'Changed team name', playbook: 'A deliberately shared playbook.' });
  for (const call of f.teams.calls) assert.deepEqual(call.actor, { id: USER_A.id, name: USER_A.name, email: USER_A.email, emailVerified: true });
  const changedProfile = await f.api('/api/academy/profile', { market: 'b2b', role: 'owner', industry: 'Fictional software', experience: 'some', goals: ['discovery'], weeklyPracticeGoal: 3 }, 'PUT');
  assert.equal(changedProfile.status, 200);
  const boot = await f.api('/api/bootstrap'); assert.equal(boot.body.accountAccess.isOwner, false);
  assert.equal((await f.api('/api/admin/users')).status, 403);
});

test('assigned practice uses authorized fields only, omits private snapshots, and cannot be forged through ordinary session creation', async t => {
  const f = await fixture(t);
  const request = { requestId: 'authorized-assignment', ...ROLE_BODY, context: { offer: 'FORGED_OFFER', buyer: 'FORGED_BUYER', objective: 'FORGED_GOAL' }, buyerSettings: { difficulty: 'advanced' }, adaptiveDifficulty: true, teamAssignment: { teamId: 'forged-team', assignmentId: 'forged-assignment', version: 999 }, teamAssignmentSnapshot: { private: 'FORGED_SNAPSHOT' }, transcript: [{ role: 'learner', text: 'FORGED_TRANSCRIPT' }], assessment: { summary: 'FORGED_ASSESSMENT' } };
  const started = await f.api(`/api/teams/${TEAM_ID}/assignments/${ASSIGNMENT_ID}/practice`, request);
  assert.equal(started.status, 201); const session = started.body.session;
  assert.deepEqual(session.context, f.teams.controls.context); assert.equal(session.focusSkill, 'discovery'); assert.equal(session.market, 'b2b'); assert.equal(session.callType, 'discovery');
  assert.equal(session.buyerSettings.difficulty, 'beginner'); assert.equal(session.difficultyRecommendation.source, 'manual');
  assert.deepEqual(session.teamAssignment, { teamId: TEAM_ID, assignmentId: ASSIGNMENT_ID, version: 1 });
  assert.equal(session.workspaceGuidance, undefined); assert.equal(session.teamAssignmentSnapshot, undefined);
  assert(!JSON.stringify(started.body).includes('TEAM_ASSIGNMENT_SNAPSHOT_PRIVATE_MARKER')); assert(!JSON.stringify(started.body).includes('FORGED_'));
  const privateSession = f.states.get(f.mappings.get(USER_A.id)).sessions.find(item => item.id === session.id);
  assert(privateSession.workspaceGuidance.playbook.includes('TEAM_PLAYBOOK_ALLOWED_MARKER')); assert(privateSession.teamAssignmentSnapshot);
  const response = await f.api(`/api/sessions/${session.id}/message`, { requestId: 'assigned-prompt', text: 'How are scheduling requests handled today?' }); assert.equal(response.status, 200);
  const prompt = JSON.stringify(f.providerRequests[0]); assert(prompt.includes('TEAM_PLAYBOOK_ALLOWED_MARKER'));
  for (const hidden of ['never-send-roster@example.invalid', 'TEAM_ASSIGNMENT_SNAPSHOT_PRIVATE_MARKER', USER_A.email, USER_B.email, KEY, DB_SECRET, AUTH_SECRET]) assert(!prompt.includes(hidden), hidden);
  assert.equal(f.teams.calls.filter(call => call.method === 'submit').length, 0);
  const ordinary = await f.api('/api/sessions', { mode: 'live', requestId: 'untrusted-assignment-metadata', teamAssignment: request.teamAssignment, teamAssignmentSnapshot: request.teamAssignmentSnapshot, assessment: request.assessment, transcript: request.transcript });
  assert.equal(ordinary.status, 201); assert.equal(ordinary.body.session.teamAssignment, undefined); assert.equal(ordinary.body.session.assessment, null);
  assert(!JSON.stringify(ordinary.body).includes('FORGED_'));
  const boot = await f.api('/api/bootstrap'); assert(boot.body.sessions.every(item => item.workspaceGuidance === undefined && item.teamAssignmentSnapshot === undefined));
});

test('practice retries reauthorize membership and assignment version, do not duplicate calls, and reject overlapping targets', async t => {
  const f = await fixture(t);
  const first = await f.assigned('repeat-assigned'); assert.equal(first.status, 201);
  const retry = await f.assigned('repeat-assigned'); assert.equal(retry.status, 200); assert.equal(retry.body.session.id, first.body.session.id);
  assert.equal(f.states.get(f.mappings.get(USER_A.id)).sessions.length, 1);
  f.teams.controls.version = 2;
  assert.equal((await f.assigned('repeat-assigned')).status, 409);
  assert.equal((await f.api(`/api/teams/${TEAM_ID}/assignments/second-assignment/practice`, { requestId: 'repeat-assigned' })).status, 409);
  f.teams.members.delete(USER_A.id);
  assert.equal((await f.assigned('repeat-assigned')).status, 404); assert.equal((await f.assigned('new-removed-member')).status, 404);
  assert.equal((await f.api(`/api/sessions/${first.body.session.id}`)).status, 200, 'A learner may still read their own historical private transcript.');
  f.teams.members.add(USER_A.id);
  let release; const gate = new Promise(resolve => { release = resolve; });
  f.teams.controls.beforeAssignment = async (_actor, _team, assignmentId) => { if (assignmentId === ASSIGNMENT_ID) await gate; };
  const pending = f.assigned('concurrent-assignment-id');
  await until(() => f.teams.calls.some(call => call.method === 'assignmentForPractice' && call.args[1] === ASSIGNMENT_ID && f.database.leases.size));
  const other = await f.api(`/api/teams/${TEAM_ID}/assignments/second-assignment/practice`, { requestId: 'concurrent-assignment-id' });
  release(); f.teams.controls.beforeAssignment = null;
  assert.equal((await pending).status, 201); assert.equal(other.status, 409); assert.equal(other.body.session, undefined);
});

test('sharing requires an explicit boolean and passes only the actual own saved call, never browser-supplied coaching or another workspace', async t => {
  const f = await fixture(t), session = await f.completeAssigned();
  assert.equal(f.teams.calls.filter(call => call.method === 'submit').length, 0, 'Assessment does not automatically share anything.');
  const route = `/api/teams/${TEAM_ID}/assignments/${ASSIGNMENT_ID}/submissions`;
  for (const shareTranscript of [undefined, null, 'true', 1]) {
    const payload = { sessionId: session.id, ...(shareTranscript === undefined ? {} : { shareTranscript }) };
    assert.equal((await f.api(route, payload)).status, 400);
  }
  assert.equal(f.teams.calls.filter(call => call.method === 'submit').length, 0);
  assert.equal((await f.api(route, { sessionId: session.id, shareTranscript: true }, 'POST', 'b')).status, 404);
  assert.equal((await f.api(route, { sessionId: 'another-private-call', shareTranscript: false, session, assessment: session.assessment })).status, 404);
  const summaryOnly = await f.api(route, { ...ROLE_BODY, sessionId: session.id, shareTranscript: false, session: { ...session, assessment: { summary: 'FORGED_ASSESSMENT' } }, transcript: [{ text: 'FORGED_TRANSCRIPT' }], assessment: { summary: 'FORGED_ASSESSMENT' } });
  assert.equal(summaryOnly.status, 201); assert.equal(summaryOnly.body.submission.shareTranscript, false);
  const submission = f.teams.calls.filter(call => call.method === 'submit').at(-1);
  assert.equal(submission.actor.id, USER_A.id); assert.equal(submission.args[2].shareTranscript, false);
  assert.equal(submission.args[2].session.id, session.id); assert.deepEqual(submission.args[2].session.assessment, session.assessment);
  assert.deepEqual(submission.args[2].session.transcript, session.transcript); assert(!JSON.stringify(submission.args[2].session).includes('FORGED_'));
  assert.equal((await f.api(route, { sessionId: session.id, shareTranscript: true })).status, 201);
  assert.equal(f.teams.calls.filter(call => call.method === 'submit').at(-1).args[2].shareTranscript, true);
  assert.equal((await f.api(`/api/teams/${TEAM_ID}/submissions/shared-fixture-result`, {}, 'DELETE')).status, 200);
  assert.equal((await f.api('/api/academy')).body.dashboard.totals.completedCalls, 1);
});

test('removal or assignment changes block future team-context actions while private historical reads remain available', async t => {
  const f = await fixture(t), first = await f.assigned('future-access');
  const id = first.body.session.id;
  f.teams.members.delete(USER_A.id);
  for (const action of ['message', 'assess', 'retry', 'live']) {
    const response = await f.api(`/api/sessions/${id}/${action}`, { requestId: `removed-${action}`, text: 'This must never reach Google.' });
    assert.equal(response.status, 404, action);
  }
  assert.equal(f.providerRequests.length, 0); assert.equal(f.reservations, 0);
  assert.equal((await f.api(`/api/sessions/${id}`)).status, 200);
  f.teams.members.add(USER_A.id); f.teams.controls.version++;
  assert.equal((await f.api(`/api/sessions/${id}/message`, { requestId: 'changed-version', text: 'This older assignment must be rejected.' })).status, 409);
  assert.equal(f.providerRequests.length, 0);
});

test('a ticket issued before team removal cannot open Google or consume provider quota after removal', async t => {
  const f = await fixture(t), first = await f.assigned('revoked-ticket');
  const ticket = await f.api(`/api/sessions/${first.body.session.id}/live`, {}); assert.equal(ticket.status, 201);
  f.teams.members.delete(USER_A.id);
  await assert.rejects(() => f.connect(ticket.body));
  assert.equal(f.upstreams.length, 0); assert.equal(f.reservations, 0);
  await until(() => f.database.leases.size === 0);
});

test('active assigned voice stops on membership removal and saves buffered transcript before releasing the workspace', async t => {
  const f = await fixture(t), first = await f.assigned('active-removal');
  const ticket = await f.api(`/api/sessions/${first.body.session.id}/live`, {}); assert.equal(ticket.status, 201);
  const live = await f.connect(ticket.body); await live.wait('ready');
  f.upstreams[0].google({ serverContent: { outputTranscription: { text: 'A fictional buyer’s final saved words.' } } });
  await live.wait('outputTranscript');
  f.teams.members.delete(USER_A.id);
  const ended = await live.wait('ended'); assert.equal(ended.reason, 'server_stop');
  await until(() => f.database.leases.size === 0);
  const saved = await f.api(`/api/sessions/${first.body.session.id}`);
  assert.equal(saved.status, 200); assert.equal(saved.body.session.liveCall.active, false);
  assert(saved.body.session.transcript.some(turn => turn.text === 'A fictional buyer’s final saved words.'));
  assert.equal(f.teams.calls.filter(call => call.method === 'submit').length, 0);
});
