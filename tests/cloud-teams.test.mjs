import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import pg from 'pg';
import { createAcademyTeams, AcademyTeamsError } from '../cloud-teams.mjs';
import { cloudPostgresOptions } from '../cloud-pg.mjs';

const actor = (id, extra = {}) => ({ id, name: `Fictional ${id}`, email: `${id}@example.invalid`, emailVerified: false, ...extra });
const OWNER = actor('owner-a'), MANAGER = actor('manager-a'), LEARNER = actor('learner-a'), OTHER = actor('learner-b'), OUTSIDE = actor('outside-a');
const roles = ['anon', 'authenticated', 'service_role'];
const tables = ['academy_teams', 'academy_team_members', 'academy_team_invites', 'academy_team_assignments', 'academy_team_submissions'];
const now = () => new Date().toISOString();
const key = (team, user) => `${team}:${user}`;
function memoryPool() {
  const data = { teams: new Map(), members: new Map(), invites: new Map(), assignments: new Map(), submissions: new Map(), users: new Map([OWNER, MANAGER, LEARNER, OTHER, OUTSIDE].map(u => [u.id, u])) };
  const calls = []; let backup, releaseCount = 0, endCount = 0, securityFailure = false;
  const row = value => ({ rows: value ? [structuredClone(value)] : [], rowCount: value ? 1 : 0 });
  const rows = values => ({ rows: structuredClone(values), rowCount: values.length });
  function seedTeam(id = 'team-a', ownerId = OWNER.id) {
    data.teams.set(id, { id, owner_id: ownerId, name: 'Fictional team', playbook: 'Private team playbook.', created_at: now(), updated_at: now() });
    seedMember(id, ownerId, 'manager', 'active'); return data.teams.get(id);
  }
  function seedMember(teamId, userId, role = 'learner', status = 'active') {
    data.users.set(userId, data.users.get(userId) || actor(userId));
    data.members.set(key(teamId, userId), { team_id: teamId, user_id: userId, role, status, joined_at: now(), approved_at: status === 'active' ? now() : null });
  }
  async function query(sql, values = []) {
    calls.push({ sql, values: structuredClone(values) });
    if (sql === 'BEGIN') { backup = structuredClone(data); return rows([]); }
    if (sql === 'COMMIT') { backup = null; return rows([]); }
    if (sql === 'ROLLBACK') { if (backup) for (const field of Object.keys(data)) data[field] = backup[field]; backup = null; return rows([]); }
    if (sql.startsWith('SET ') || sql.startsWith('CREATE ') || sql.startsWith('REVOKE ') || sql.startsWith('ALTER ')) return rows([]);
    const tag = /\/\* teams:([a-z-]+) \*\//.exec(sql)?.[1];
    const [a, b, c, d, e, f, g, h] = values;
    switch (tag) {
      case 'init-roles': return rows(roles.map(rolname => ({ rolname })));
      case 'init-columns': return rows(tables.map(relname => ({ relname, name: 'id' })));
      case 'init-security': return rows(tables.map(relname => ({ relname, rls: true, denied: !securityFailure })));
      case 'team': return row(data.teams.get(a));
      case 'actor': case 'member': return row(data.members.get(key(a, b)));
      case 'creator-lock': return row(data.users.has(a) ? { id: a } : null);
      case 'owned-count': return row({ count: [...data.teams.values()].filter(t => t.owner_id === a).length });
      case 'create': { const item = { id: a, owner_id: b, name: c, playbook: '', created_at: now(), updated_at: now() }; data.teams.set(a, item); return row(item); }
      case 'create-owner': seedMember(a, b, 'manager', 'active'); return rows([]);
      case 'update': { const item = data.teams.get(a); Object.assign(item, { name: b, playbook: c, updated_at: now() }); return row(item); }
      case 'replace-library': { const item = data.teams.get(a); item.training_library = JSON.parse(b); item.library_revision = (item.library_revision || 0) + 1; return row({ library_revision: item.library_revision }); }
      case 'list': return rows([...data.teams.values()].flatMap(t => { const m = data.members.get(key(t.id, a)); return t.owner_id === a || ['active', 'pending'].includes(m?.status) ? [{ ...t, role: t.owner_id === a ? 'owner' : m.role, status: t.owner_id === a ? 'active' : m.status }] : []; }));
      case 'roster': return rows([...data.members.values()].filter(m => m.team_id === a && (b || m.status === 'active')).map(m => ({ ...m, ...data.users.get(m.user_id), user_id: m.user_id, email_verified: data.users.get(m.user_id)?.emailVerified })));
      case 'assignments': return rows([...data.assignments.values()].filter(x => x.team_id === a && (b || !x.assignee_id || x.assignee_id === c)));
      case 'submissions': return rows([...data.submissions.values()].filter(x => x.team_id === a && ((b && !x.revoked_at) || (!b && x.user_id === c))).map(x => ({ ...x, user_name: data.users.get(x.user_id)?.name })));
      case 'expire-invites': for (const [inviteId, invite] of data.invites) if (invite.team_id === a && Date.parse(invite.expires_at) <= Date.now()) data.invites.delete(inviteId); return rows([]);
      case 'invite-count': return row({ count: [...data.invites.values()].filter(x => x.team_id === a && !x.used_at && Date.parse(x.expires_at) > Date.now()).length });
      case 'invite': { const item = { id: a, team_id: b, token_hash: c, created_by: d, expires_at: new Date(Date.now() + 7 * 86400000).toISOString(), used_at: null, used_by: null }; data.invites.set(a, item); return row(item); }
      case 'class-code-discover': return row([...data.teams.values()].find(t => t.training_library?.classroom?.joinCodeHash === a) ? { id: [...data.teams.values()].find(t => t.training_library?.classroom?.joinCodeHash === a).id } : null);
      case 'invite-discover': { const item = [...data.invites.values()].find(x => x.token_hash === a); return row(item ? { team_id: item.team_id } : null); }
      case 'invite-lock': return row([...data.invites.values()].find(x => x.token_hash === a && x.team_id === b && !x.used_at && Date.parse(x.expires_at) > Date.now()));
      case 'pending-count': return row({ count: [...data.members.values()].filter(x => x.team_id === a && x.status === 'pending').length });
      case 'join': seedMember(a, b, 'learner', 'pending'); return rows([]);
      case 'consume-invite': Object.assign(data.invites.get(a), { used_by: b, used_at: now() }); return rows([]);
      case 'active-count': return row({ count: [...data.members.values()].filter(x => x.team_id === a && x.status === 'active').length });
      case 'change-member': Object.assign(data.members.get(key(a, b)), { role: c, status: d }); return rows([]);
      case 'revoke-member-submissions': for (const item of data.submissions.values()) if (item.team_id === a && item.user_id === b) Object.assign(item, { payload: {}, revoked_at: now() }); return rows([]);
      case 'assignee': { const member = data.members.get(key(a, b)); return row(member?.status === 'active' ? { user_id: b } : null); }
      case 'assignment': { const item = data.assignments.get(b); return row(item?.team_id === a ? item : null); }
      case 'assignment-count': return row({ count: [...data.assignments.values()].filter(x => x.team_id === a && !x.archived).length });
      case 'reusable-assignment': return row([...data.assignments.values()].find(x => x.team_id === a && x.assignee_id === b && !x.archived && JSON.stringify(x.snapshot) === c));
      case 'create-assignment': { const item = { id: a, team_id: b, assignee_id: c, created_by: d, snapshot: JSON.parse(e), version: 1, archived: false, created_at: now(), updated_at: now() }; data.assignments.set(a, item); return row(item); }
      case 'update-assignment': { const item = data.assignments.get(b); Object.assign(item, { snapshot: JSON.parse(c), assignee_id: d, version: item.version + e, updated_at: now() }); return row(item); }
      case 'archive-assignment': { const item = data.assignments.get(b); if (!item.archived) { item.archived = true; item.version++; } return rows([]); }
      case 'existing-submission': return row([...data.submissions.values()].find(x => x.team_id === a && x.assignment_id === b && x.user_id === c && x.session_id === d));
      case 'submit': { const item = { id: a, team_id: b, assignment_id: c, user_id: d, session_id: e, assignment_version: f, share_transcript: g, payload: JSON.parse(h), created_at: now(), updated_at: now(), revoked_at: null }; data.submissions.set(a, item); return row(item); }
      case 'submission': { const item = data.submissions.get(b); return row(item?.team_id === a ? item : null); }
      case 'revoke-submission': Object.assign(data.submissions.get(b), { payload: {}, revoked_at: now() }); return rows([]);
      default: throw new Error(`Unexpected test query tag ${tag}`);
    }
  }
  return { data, calls, query, seedTeam, seedMember, setSecurityFailure: value => { securityFailure = value; }, get releases() { return releaseCount; }, get ends() { return endCount; }, connect: async () => ({ query, release() { releaseCount++; } }), end: async () => { endCount++; } };
}
const assignmentInput = (extra = {}) => ({ title: 'Fictional discovery practice', assigneeId: null, focusSkill: 'discovery', market: 'b2b', callType: 'cold', scenarioContext: { offer: 'Fictional scheduling software.', buyer: 'Fictional operations manager.', objective: 'Understand the scheduling process.' }, buyerSettings: { attitude: 'skeptical', difficulty: 'advanced', background: 'The buyer has an existing spreadsheet.' }, ...extra });
function completedSession(practice, extra = {}) {
  return { id: randomUUID(), mode: 'live', status: 'complete', context: structuredClone(practice.context), buyerSettings: structuredClone(practice.buyerSettings), focusSkill: practice.focusSkill, callType: practice.callType, market: practice.market,
    teamAssignment: structuredClone(practice.teamAssignment), teamAssignmentSnapshot: structuredClone(practice.teamAssignmentSnapshot), ...(practice.responseApproach ? { responseApproach: structuredClone(practice.responseApproach) } : {}),
    transcript: [{ id: 'buyer-turn', role: 'buyer', text: 'Private buyer concern about scheduling.' }, { id: 'learner-turn', role: 'learner', text: 'How do you handle schedule changes today?' }, { id: 'learner-next', role: 'learner', text: 'Who is involved when a schedule changes?' }],
    assessment: { summary: 'Private original coaching summary.', nextAction: 'Private next-step coaching.', prioritySkillId: 'discovery', transcriptionConcern: false, skills: ['opening', 'discovery', 'objections', 'next_step'].map(skillId => ({ skillId, status: 'not_observed', rationale: 'Private rationale.', evidence: [] })), objections: [] }, ...extra };
}
const rejects = (operation, status, code) => assert.rejects(operation, error => error instanceof AcademyTeamsError && error.status === status && (!code || error.code === code));
async function prepared() { const pool = memoryPool(); pool.seedTeam(); pool.seedMember('team-a', MANAGER.id, 'manager'); pool.seedMember('team-a', LEARNER.id); pool.seedMember('team-a', OTHER.id); return { pool, teams: createAcademyTeams({ pool, env: {} }) }; }

test('team initialization is lazy, coalesced, and denies table/column client access before its single commit', async () => {
  const pool = memoryPool(); let factories = 0;
  const teams = createAcademyTeams({ env: {}, createPool: () => { factories++; return pool; } });
  assert.equal(factories, 0); assert.equal(pool.calls.length, 0);
  await Promise.all([teams.initialize(), teams.initialize()]);
  assert.equal(factories, 1); assert.equal(pool.calls.filter(call => call.sql === 'BEGIN').length, 1);
  const commit = pool.calls.findIndex(call => call.sql === 'COMMIT');
  for (const table of tables) {
    assert(pool.calls.some((call, index) => index < commit && call.sql.includes(`public."${table}" ENABLE ROW LEVEL SECURITY`)));
    assert(pool.calls.some((call, index) => index < commit && call.sql.startsWith('REVOKE SELECT (') && call.sql.includes(`public."${table}"`)));
    assert(pool.calls.some((call, index) => index < commit && call.sql.startsWith('REVOKE ALL PRIVILEGES') && call.sql.includes(`public."${table}"`)));
  }
  await Promise.all([teams.close(), teams.close()]); assert.equal(pool.ends, 1);
  await rejects(() => teams.list(OWNER), 503);
});

test('an unsuccessful ACL verification rolls back schema initialization and never exposes raw database errors', async () => {
  const pool = memoryPool(); pool.setSecurityFailure(true);
  const teams = createAcademyTeams({ pool });
  await rejects(() => teams.initialize(), 503, 'TEAM_UNAVAILABLE');
  assert(pool.calls.some(call => call.sql === 'ROLLBACK')); assert(!pool.calls.some(call => call.sql === 'COMMIT'));
  pool.setSecurityFailure(false); await teams.initialize(); await teams.close(); assert.equal(pool.ends, 0);
});

test('team ownership comes from owner_id rather than caller/body role claims, with bounded owned teams', async () => {
  const pool = memoryPool(), teams = createAcademyTeams({ pool });
  const created = await teams.create(OWNER, { name: 'A real private team', ownerId: OUTSIDE.id, role: 'learner' });
  assert.equal(created.membership.role, 'owner'); assert.equal(created.team.ownerId, OWNER.id);
  const forged = { ...OUTSIDE, role: 'owner', isOwner: true };
  await rejects(() => teams.detail(forged, created.team.id), 404);
  assert.equal((await teams.list(forged)).teams.length, 0);
  for (const name of ['Second', 'Third', 'Fourth', 'Fifth']) await teams.create(OWNER, { name });
  await teams.create(OWNER, { name: 'A class counts too', kind: 'class', term: 'Spring 2027' });
  await rejects(() => teams.create(OWNER, { name: 'Seventh' }), 409, 'TEAM_LIMIT');
  assert(pool.calls.filter(call => call.sql.includes('teams:creator-lock')).every(call => call.sql.includes('FOR UPDATE')));
});

test('pending joins reveal only team name and own status; approval is exclusively the owner’s decision', async () => {
  const { pool, teams } = await prepared();
  pool.seedMember('team-a', OUTSIDE.id, 'learner', 'pending');
  const start = pool.calls.length, pending = await teams.detail(OUTSIDE, 'team-a');
  assert.deepEqual(pending, { team: { id: 'team-a', name: 'Fictional team' }, membership: { role: 'learner', status: 'pending' }, members: [], assignments: [], submissions: [] });
  assert(!pool.calls.slice(start).some(call => /teams:(roster|assignments|submissions)/.test(call.sql)));
  await rejects(() => teams.member(MANAGER, 'team-a', OUTSIDE.id, { status: 'active' }), 403);
  await rejects(() => teams.update(MANAGER, 'team-a', { name: 'Take over' }), 403);
  await rejects(() => teams.member(OWNER, 'team-a', OWNER.id, { status: 'removed' }), 403, 'TEAM_OWNER_PROTECTED');
  await teams.member(OWNER, 'team-a', OUTSIDE.id, { status: 'active', role: 'manager' });
  const manager = await teams.detail(OUTSIDE, 'team-a');
  assert.equal(manager.membership.role, 'manager'); assert(manager.members.every(item => !Object.hasOwn(item, 'email')));
  const learner = await teams.detail(LEARNER, 'team-a'); assert.deepEqual(learner.members, []);
});

test('invitations store only a hash, expire after seven days, are single-use, and cannot autoapprove unverified signups', async () => {
  const { pool, teams } = await prepared();
  const issued = await teams.invite(MANAGER, 'team-a');
  assert.match(issued.token, /^[A-Za-z0-9_-]{43}$/); assert(Date.parse(issued.expiresAt) - Date.now() > 6.9 * 86400000);
  assert(!JSON.stringify([...pool.data.invites.values()]).includes(issued.token));
  assert(pool.calls.some(call => call.sql.includes('teams:invite') && call.values.includes(createHash('sha256').update(issued.token).digest('hex'))));
  assert(!pool.calls.some(call => call.values.includes(issued.token)));
  const joined = await teams.join({ ...OUTSIDE, emailVerified: false, role: 'manager' }, { token: issued.token, role: 'manager' });
  assert.equal(joined.membership.status, 'pending'); assert.equal(joined.membership.role, 'learner'); assert.equal(joined.team.playbook, undefined);
  await rejects(() => teams.join(OUTSIDE, { token: issued.token }), 404);
  await rejects(() => teams.assignmentForPractice(OUTSIDE, 'team-a', 'unknown'), 403, 'TEAM_APPROVAL_REQUIRED');
  const expired = await teams.invite(OWNER, 'team-a'); const stored = [...pool.data.invites.values()].find(row => row.token_hash === createHash('sha256').update(expired.token).digest('hex')); stored.expires_at = '2000-01-01T00:00:00Z';
  await rejects(() => teams.join(OUTSIDE, { token: expired.token }), 404);
  await rejects(() => teams.join(OUTSIDE, { token: [] }), 400);
});

test('learners only see assigned work, managers can assign, and foreign team/member IDs remain unavailable', async () => {
  const { pool, teams } = await prepared();
  const own = (await teams.saveAssignment(MANAGER, 'team-a', assignmentInput({ assigneeId: LEARNER.id }))).assignment;
  const group = (await teams.saveAssignment(OWNER, 'team-a', assignmentInput({ title: 'Group practice' }))).assignment;
  await rejects(() => teams.saveAssignment(LEARNER, 'team-a', assignmentInput()), 403);
  await rejects(() => teams.saveAssignment(MANAGER, 'team-a', assignmentInput({ assigneeId: OUTSIDE.id })), 404);
  assert.deepEqual((await teams.detail(OTHER, 'team-a')).assignments.map(a => a.id), [group.id]);
  assert.equal((await teams.detail(LEARNER, 'team-a')).assignments.length, 2);
  await rejects(() => teams.assignmentForPractice(OTHER, 'team-a', own.id), 404);
  pool.seedTeam('team-b', OUTSIDE.id);
  await rejects(() => teams.assignmentForPractice(OUTSIDE, 'team-b', own.id), 404);
  assert(pool.calls.filter(call => /teams:(team|actor|assignment) \*/.test(call.sql)).every(call => call.sql.includes('FOR UPDATE')));
});

test('assignment versions ignore JSONB key order, increment on actual changes, and archive prevents new practice', async () => {
  const { pool, teams } = await prepared();
  const first = (await teams.saveAssignment(OWNER, 'team-a', assignmentInput())).assignment;
  const row = pool.data.assignments.get(first.id);
  // Reorder every nested key as PostgreSQL jsonb may do; do not remove values.
  row.snapshot = { buyerSettings: { background: 'The buyer has an existing spreadsheet.', difficulty: 'advanced', attitude: 'skeptical' }, context: { objective: 'Understand the scheduling process.', buyer: 'Fictional operations manager.', offer: 'Fictional scheduling software.' }, callType: 'cold', market: 'b2b', focusSkill: 'discovery', title: 'Fictional discovery practice' };
  const unchanged = (await teams.saveAssignment(OWNER, 'team-a', { ...assignmentInput(), id: first.id })).assignment;
  assert.equal(unchanged.version, 1);
  const changed = (await teams.saveAssignment(OWNER, 'team-a', { id: first.id, title: 'A revised assignment' })).assignment;
  assert.equal(changed.version, 2);
  const practice = await teams.assignmentForPractice(LEARNER, 'team-a', first.id);
  assert.equal(practice.teamPlaybook, 'Private team playbook.'); assert.equal(practice.practice.teamAssignment.version, 2);
  await teams.archiveAssignment(MANAGER, 'team-a', first.id);
  await rejects(() => teams.assignmentForPractice(LEARNER, 'team-a', first.id), 409, 'TEAM_ASSIGNMENT_ARCHIVED');
});

test('aggregate-only sharing stores no private transcript, rationale, summary, outcome, or unrelated session data', async () => {
  const { pool, teams } = await prepared();
  const assignment = (await teams.saveAssignment(OWNER, 'team-a', assignmentInput())).assignment;
  const launch = await teams.assignmentForPractice(LEARNER, 'team-a', assignment.id);
  const session = completedSession(launch.practice, { secret: 'An unrelated server field.' });
  const result = await teams.submit(LEARNER, 'team-a', assignment.id, { session, shareTranscript: false });
  assert.deepEqual(Object.keys(result.submission.payload).sort(), ['completion', 'sharedTranscript', 'skills']);
  assert(result.submission.payload.skills.every(skill => Object.keys(skill).sort().join(',') === 'skillId,status'));
  assert(!JSON.stringify(pool.data.submissions.get(result.submission.id)).includes('Private'));
  assert(!JSON.stringify(pool.data.submissions.get(result.submission.id)).includes('unrelated'));
  assert.equal((await teams.detail(OTHER, 'team-a')).submissions.length, 0);
  assert.equal((await teams.detail(MANAGER, 'team-a')).submissions.length, 1);
  const retry = await teams.submit(LEARNER, 'team-a', assignment.id, { session, shareTranscript: false }); assert.equal(retry.submission.id, result.submission.id);
  await rejects(() => teams.submit(LEARNER, 'team-a', assignment.id, { session, shareTranscript: true }), 409, 'TEAM_SHARING_CHOICE_CHANGED');
});

test('transcript sharing is explicit, bounded and whitelisted, with assessed evidence revalidated', async () => {
  const { teams } = await prepared(); const assignment = (await teams.saveAssignment(OWNER, 'team-a', assignmentInput())).assignment;
  const launch = await teams.assignmentForPractice(LEARNER, 'team-a', assignment.id), session = completedSession(launch.practice);
  session.assessment.skills[1] = { skillId: 'discovery', status: 'demonstrated', rationale: 'Uses actual learner words.', evidence: [{ turnId: 'learner-turn', quote: 'How do you handle schedule changes today?' }] };
  const before = structuredClone(session);
  const result = await teams.submit(LEARNER, 'team-a', assignment.id, { session, shareTranscript: true });
  assert.equal(result.submission.payload.sharedTranscript, true); assert.equal(result.submission.payload.transcript.length, 3);
  assert.equal(result.submission.payload.assessment.skills[1].evidence[0].quote, session.transcript[1].text);
  assert.deepEqual(session, before);
  const forged = completedSession(launch.practice); forged.assessment.skills[0] = { skillId: 'opening', status: 'demonstrated', rationale: 'Invented.', evidence: [{ turnId: 'learner-turn', quote: 'Words never spoken.' }] };
  await rejects(() => teams.submit(LEARNER, 'team-a', assignment.id, { session: forged, shareTranscript: false }), 400, 'TEAM_INVALID_ASSESSMENT');
  for (const altered of [{ mode: 'walkthrough' }, { status: 'active' }, { assessment: { ...session.assessment, illustrative: true } }, { assessment: { ...session.assessment, transcriptionConcern: true } }]) await rejects(() => teams.submit(LEARNER, 'team-a', assignment.id, { session: completedSession(launch.practice, altered), shareTranscript: false }), 400);
  await rejects(() => teams.submit(LEARNER, 'team-a', assignment.id, { session }), 400, 'TEAM_SHARING_CHOICE_REQUIRED');
});

test('sharing rejects stale assignment versions or changed call focus/context/buyer settings', async () => {
  const { teams } = await prepared(), assignment = (await teams.saveAssignment(OWNER, 'team-a', assignmentInput())).assignment;
  const launch = await teams.assignmentForPractice(LEARNER, 'team-a', assignment.id);
  for (const altered of [{ focusSkill: 'opening' }, { context: { ...launch.practice.context, buyer: 'Different buyer.' } }, { buyerSettings: { ...launch.practice.buyerSettings, difficulty: 'beginner' } }, { teamAssignment: { ...launch.practice.teamAssignment, version: 999 } }]) await rejects(() => teams.submit(LEARNER, 'team-a', assignment.id, { session: completedSession(launch.practice, altered), shareTranscript: false }), 409, 'TEAM_ASSIGNMENT_CHANGED');
  await teams.saveAssignment(OWNER, 'team-a', { id: assignment.id, title: 'New version' });
  await rejects(() => teams.submit(LEARNER, 'team-a', assignment.id, { session: completedSession(launch.practice), shareTranscript: false }), 409, 'TEAM_ASSIGNMENT_CHANGED');
});

test('saved transcript limits reject incomplete or excessive evidence and mark truncated opt-in exports', async () => {
  const { teams } = await prepared(), assignment = (await teams.saveAssignment(OWNER, 'team-a', assignmentInput())).assignment;
  const launch = await teams.assignmentForPractice(LEARNER, 'team-a', assignment.id), session = completedSession(launch.practice);
  const excessTurn = structuredClone(session); excessTurn.transcript[0].text = 'x'.repeat(12001);
  await rejects(() => teams.submit(LEARNER, 'team-a', assignment.id, { session: excessTurn, shareTranscript: false }), 400, 'TEAM_INVALID_ASSESSMENT');
  const oneReply = structuredClone(session); oneReply.transcript.pop();
  await rejects(() => teams.submit(LEARNER, 'team-a', assignment.id, { session: oneReply, shareTranscript: false }), 400, 'TEAM_INVALID_ASSESSMENT');
  session.transcript.push(...Array.from({ length: 65 }, (_, index) => ({ id: `extra-buyer-${index}`, role: 'buyer', text: 'An additional fictional buyer reply.' })));
  const shared = (await teams.submit(LEARNER, 'team-a', assignment.id, { session, shareTranscript: true })).submission;
  assert.equal(shared.payload.transcript.length, 60); assert.equal(shared.payload.transcriptTruncated, true);
});

test('withdrawal clears shared data and stale retries cannot revive it; removal also revokes shares', async () => {
  const { pool, teams } = await prepared(), assignment = (await teams.saveAssignment(OWNER, 'team-a', assignmentInput())).assignment;
  const launch = await teams.assignmentForPractice(LEARNER, 'team-a', assignment.id), session = completedSession(launch.practice);
  const shared = (await teams.submit(LEARNER, 'team-a', assignment.id, { session, shareTranscript: true })).submission;
  await rejects(() => teams.revokeSubmission(MANAGER, 'team-a', shared.id), 404);
  await teams.revokeSubmission(LEARNER, 'team-a', shared.id);
  assert.deepEqual(pool.data.submissions.get(shared.id).payload, {});
  await rejects(() => teams.submit(LEARNER, 'team-a', assignment.id, { session, shareTranscript: true }), 409, 'TEAM_SUBMISSION_WITHDRAWN');
  const fresh = (await teams.submit(LEARNER, 'team-a', assignment.id, { session: completedSession(launch.practice), shareTranscript: true })).submission;
  await teams.member(OWNER, 'team-a', LEARNER.id, { status: 'removed' });
  assert.deepEqual(pool.data.submissions.get(fresh.id).payload, {});
  await rejects(() => teams.detail(LEARNER, 'team-a'), 404);
  await rejects(() => teams.submit(LEARNER, 'team-a', assignment.id, { session: completedSession(launch.practice), shareTranscript: true }), 404);
  await teams.member(OWNER, 'team-a', LEARNER.id, { status: 'active' });
  assert.equal((await teams.detail(LEARNER, 'team-a')).membership.status, 'active');
});

test('member and assignment capacities and hostile inputs fail before granting access or interpolating SQL', async () => {
  const { pool, teams } = await prepared();
  for (let index = 0; index < 21; index++) pool.seedMember('team-a', `extra-${index}`);
  pool.seedMember('team-a', OUTSIDE.id, 'learner', 'pending');
  await rejects(() => teams.member(OWNER, 'team-a', OUTSIDE.id, { status: 'active' }), 409, 'TEAM_MEMBER_LIMIT');
  const initial = (await teams.saveAssignment(OWNER, 'team-a', assignmentInput())).assignment;
  for (let index = 0; index < 49; index++) pool.data.assignments.set(`task-${index}`, { ...structuredClone(pool.data.assignments.get(initial.id)), id: `task-${index}` });
  await rejects(() => teams.saveAssignment(OWNER, 'team-a', assignmentInput()), 409, 'TEAM_ASSIGNMENT_LIMIT');
  const hostile = "A team'); DROP TABLE academy_auth_user; --";
  await teams.update(OWNER, 'team-a', { name: hostile });
  assert(pool.calls.some(call => call.values.includes(hostile))); assert(pool.calls.every(call => !call.sql.includes(hostile)));
  await rejects(() => teams.update(OWNER, 'team-a', { playbook: 'x'.repeat(4001) }), 400);
  await rejects(() => teams.saveAssignment(OWNER, 'team-a', assignmentInput({ scenarioContext: { ...assignmentInput().scenarioContext, objective: 'x'.repeat(401) } })), 400);
  await rejects(() => teams.saveAssignment(OWNER, 'team-a', JSON.parse('{"__proto__":{"role":"owner"}}')), 400);
  await rejects(() => teams.member(OWNER, 'team-a', MANAGER.id, { role: 'owner' }), 400);
});

test('optional PostgreSQL teams smoke verifies real pending/approval, consent, versioning and cascade cleanup', { skip: process.env.RUN_CLOUD_TEAMS_SMOKE !== '1', timeout: 120000 }, async () => {
  if (!process.env.DATABASE_URL) throw new Error('The isolated teams smoke needs its explicitly configured database.');
  const pool = new pg.Pool({ ...cloudPostgresOptions(), max: 3 }); pool.on('error', () => {});
  const teams = createAcademyTeams({ pool, env: process.env });
  const ids = [randomUUID(), randomUUID()], tag = randomUUID();
  const users = ids.map((id, index) => actor(id, { name: `Isolated teams smoke ${tag} ${index}`, email: `team-smoke-${tag}-${index}@example.invalid` }));
  try {
    for (const u of users) await pool.query('INSERT INTO public.academy_auth_user(id,name,email,"emailVerified","createdAt","updatedAt") VALUES($1,$2,$3,false,clock_timestamp(),clock_timestamp())', [u.id, u.name, u.email]);
    const created = await teams.create(users[0], { name: `Synthetic team ${tag}` });
    const library = await teams.library(users[0], created.team.id);
    assert.equal(library.revision, 0);
    const savedLibrary = await teams.replaceLibrary(users[0], created.team.id, { revision: library.revision, library: library.library, operations: [] });
    assert.equal(savedLibrary.revision, 1);
    await rejects(() => teams.replaceLibrary(users[0], created.team.id, { revision: 0, library: library.library }), 409, 'TEAM_LIBRARY_CHANGED');
    const token = await teams.invite(users[0], created.team.id), joined = await teams.join(users[1], { token: token.token });
    assert.equal(joined.membership.status, 'pending'); assert.equal(joined.team.playbook, undefined);
    await teams.member(users[0], created.team.id, users[1].id, { status: 'active' });
    await rejects(() => teams.library(users[1], created.team.id), 403, 'TEAM_ROLE_REQUIRED');
    const drillInput = assignmentInput({ assigneeId: users[1].id, focusSkill: 'objections', callType: 'discovery', exercise: 'objection', objectionText: 'Our fictional team already has a spreadsheet.', buyerProfile: { name: 'Jordan Lee', role: 'Operations manager', companyName: 'Cedar Repairs', fictional: true }, responseApproach: { label: 'Clarify the current workflow', text: 'How does the spreadsheet handle a request that needs a second follow-up?' }, reuseExisting: true });
    const drill = (await teams.saveAssignment(users[0], created.team.id, drillInput)).assignment;
    assert.equal((await teams.saveAssignment(users[0], created.team.id, drillInput)).assignment.id, drill.id);
    const drillPractice = await teams.assignmentForPractice(users[1], created.team.id, drill.id);
    assert.equal(drillPractice.practice.exercise, 'objection'); assert.equal(drillPractice.practice.buyerProfile.name, 'Jordan Lee'); assert.deepEqual(drillPractice.practice.responseApproach, drillInput.responseApproach);
    const drillSession = completedSession(drillPractice.practice, { exercise: 'objection', objectionText: drillPractice.practice.objectionText });
    assert.equal((await teams.submit(users[1], created.team.id, drill.id, { session: drillSession, shareTranscript: false })).submission.shareTranscript, false);
    const assignment = (await teams.saveAssignment(users[0], created.team.id, assignmentInput({ assigneeId: users[1].id }))).assignment;
    const launch = await teams.assignmentForPractice(users[1], created.team.id, assignment.id), session = completedSession(launch.practice);
    const shared = (await teams.submit(users[1], created.team.id, assignment.id, { session, shareTranscript: false })).submission;
    assert(!JSON.stringify(shared.payload).includes('Private'));
    await teams.revokeSubmission(users[1], created.team.id, shared.id);
    await rejects(() => teams.submit(users[1], created.team.id, assignment.id, { session, shareTranscript: false }), 409, 'TEAM_SUBMISSION_WITHDRAWN');
    const security = await pool.query(`SELECT count(*)::int AS count,bool_and(relrowsecurity) AS rls FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND relname=ANY($1::text[])`, [tables]);
    assert.equal(security.rows[0].count, 5); assert.equal(security.rows[0].rls, true);
  } finally {
    await teams.close();
    for (const u of users) await pool.query('DELETE FROM public.academy_auth_user WHERE id=$1 AND name=$2 AND email=$3', [u.id, u.name, u.email]);
    const remainder = await pool.query('SELECT count(*)::int AS count FROM public.academy_teams WHERE owner_id=ANY($1::text[])', [ids]);
    assert.equal(remainder.rows[0].count, 0);
    await pool.end();
  }
});

test('published objection assignments keep the saved buyer and reuse their baseline without creating duplicate conversations', async () => {
  const { pool, teams } = await prepared();
  const input = assignmentInput({ focusSkill: 'objections', callType: 'discovery', exercise: 'objection', objectionText: 'Our team already has a provider.', buyerProfile: { name: 'Jordan Lee', role: 'Operations manager', companyName: 'Cedar Repairs', fictional: true }, reuseExisting: true });
  const first = (await teams.saveAssignment(OWNER, 'team-a', input)).assignment;
  const second = (await teams.saveAssignment(OWNER, 'team-a', input)).assignment;
  assert.equal(first.id, second.id); assert.equal(pool.data.assignments.size, 1);
  assert.equal(first.exercise, 'objection'); assert.equal(first.buyerProfile.companyName, 'Cedar Repairs');
  const practice = (await teams.assignmentForPractice(LEARNER, 'team-a', first.id)).practice;
  assert.equal(practice.objectionText, input.objectionText); assert.equal(practice.exercise, 'objection');
  const call = completedSession(practice, { exercise: 'objection', objectionText: input.objectionText });
  assert.equal((await teams.submit(LEARNER, 'team-a', first.id, { session: call, shareTranscript: false })).submission.assignmentVersion, 1);
  await rejects(() => teams.submit(LEARNER, 'team-a', first.id, { session: completedSession(practice), shareTranscript: false }), 409, 'TEAM_ASSIGNMENT_CHANGED');
  await rejects(() => teams.saveAssignment(LEARNER, 'team-a', input), 403);
});

test('shared source libraries are admin-only, revision-checked, and absent from learner-visible team detail', async () => {
  const { pool, teams } = await prepared();
  const empty = await teams.library(OWNER, 'team-a');
  assert.equal(empty.revision, 0); assert.deepEqual(empty.operations, []);
  const input = { ...empty.library, references: [{ id: 'private-source', title: 'Restricted source', notes: 'PRIVATE_RAW_CALL_SOURCE_MARKER', sourceURL: '', tags: [], sourceType: 'own_playbook', permissionConfirmed: true, approvedForPractice: true, reviewStatus: 'unreviewed', createdAt: now(), updatedAt: now() }] };
  const written = await teams.replaceLibrary(MANAGER, 'team-a', { revision: 0, library: input, operations: [{ id: 'generation-1', signature: 'bounded-private-input', resultId: 'scenario-1' }] });
  assert.equal(written.revision, 1);
  assert.equal((await teams.library(OWNER, 'team-a')).library.references[0].notes, 'PRIVATE_RAW_CALL_SOURCE_MARKER');
  assert.equal(pool.data.teams.get('team-a').library_revision, 1);
  await rejects(() => teams.library(LEARNER, 'team-a'), 403, 'TEAM_ROLE_REQUIRED');
  await rejects(() => teams.replaceLibrary(LEARNER, 'team-a', { revision: 1, library: input }), 403, 'TEAM_ROLE_REQUIRED');
  await rejects(() => teams.library(OUTSIDE, 'team-a'), 404);
  await rejects(() => teams.replaceLibrary(MANAGER, 'team-a', { revision: 0, library: input }), 409, 'TEAM_LIBRARY_CHANGED');
  assert(!JSON.stringify(await teams.detail(LEARNER, 'team-a')).includes('PRIVATE_RAW_CALL_SOURCE_MARKER'));
  await teams.member(OWNER, 'team-a', MANAGER.id, { status: 'removed' });
  await rejects(() => teams.replaceLibrary(MANAGER, 'team-a', { revision: 1, library: input }), 404);
});

test('shared library storage limits measure UTF-8 bytes before publishing a response that could strand a team', async () => {
  const { pool, teams } = await prepared(), initial = await teams.library(OWNER, 'team-a');
  const library = { ...initial.library, callSources: Array.from({ length: 50 }, (_, index) => ({ id: `call-${index}`, title: `Redacted source ${index}`, transcript: '漢'.repeat(20000), permissionConfirmed: true, sourceType: 'transcript', createdAt: now(), updatedAt: now() })) };
  assert(JSON.stringify(library).length < 2_000_000); assert(Buffer.byteLength(JSON.stringify(library), 'utf8') > 2_000_000);
  await rejects(() => teams.replaceLibrary(OWNER, 'team-a', { revision: 0, library }), 409, 'TEAM_LIBRARY_LIMIT');
  assert.equal(pool.data.teams.get('team-a').training_library, undefined);
});

test('an adaptive result may differ only in its trusted practice focus while keeping the published assignment intact', async () => {
  const { teams } = await prepared(), saved = (await teams.saveAssignment(OWNER, 'team-a', assignmentInput())).assignment;
  const baseline = (await teams.assignmentForPractice(LEARNER, 'team-a', saved.id)).practice;
  const session = completedSession(baseline, { focusSkill: 'opening', teamAdaptation: { baseFocusSkill: 'discovery', focusSkill: 'opening' } });
  assert.equal((await teams.submit(LEARNER, 'team-a', saved.id, { session, shareTranscript: false })).submission.assignmentVersion, 1);
  for (const changed of [
    { teamAdaptation: { baseFocusSkill: 'objections', focusSkill: 'opening' } },
    { teamAdaptation: { baseFocusSkill: 'discovery', focusSkill: 'next_step' } },
    { teamAdaptation: { baseFocusSkill: 'discovery', focusSkill: 'opening', override: true } },
    { buyerSettings: { ...session.buyerSettings, difficulty: 'beginner' } },
    { context: { ...session.context, offer: 'A different offer' } },
  ]) await rejects(() => teams.submit(LEARNER, 'team-a', saved.id, { session: { ...session, ...changed }, shareTranscript: false }), 409, 'TEAM_ASSIGNMENT_CHANGED');
  assert.equal((await teams.assignmentForPractice(LEARNER, 'team-a', saved.id)).practice.focusSkill, 'discovery');
});

test('published response approaches are bounded, visible in the approved drill, and cannot change in a submitted call', async () => {
  const { teams } = await prepared();
  const input = assignmentInput({ focusSkill: 'objections', callType: 'discovery', exercise: 'objection', objectionText: 'We already have a provider.', responseApproach: { label: 'Explore the remaining gap', text: 'Is there anything you still wish worked better, or are your current needs covered?', privateSource: 'DO_NOT_PUBLISH_PRIVATE_SOURCE' } });
  const saved = (await teams.saveAssignment(OWNER, 'team-a', input)).assignment;
  assert.deepEqual(saved.responseApproach, { label: input.responseApproach.label, text: input.responseApproach.text });
  const detail = await teams.detail(LEARNER, 'team-a');
  assert.equal(detail.assignments[0].responseApproach.text, input.responseApproach.text);
  assert(!JSON.stringify(detail).includes('DO_NOT_PUBLISH_PRIVATE_SOURCE'));
  const practice = (await teams.assignmentForPractice(LEARNER, 'team-a', saved.id)).practice;
  const session = completedSession(practice, { exercise: 'objection', objectionText: practice.objectionText });
  assert.equal((await teams.submit(LEARNER, 'team-a', saved.id, { session, shareTranscript: false })).submission.assignmentVersion, 1);
  await rejects(() => teams.submit(LEARNER, 'team-a', saved.id, { session: { ...session, responseApproach: { ...session.responseApproach, text: 'A forged unapproved response' } }, shareTranscript: false }), 409, 'TEAM_ASSIGNMENT_CHANGED');
  for (const responseApproach of [{ label: 'x'.repeat(81), text: 'Bounded text' }, { label: 'Bounded label', text: 'x'.repeat(1501) }]) await rejects(() => teams.saveAssignment(OWNER, 'team-a', { ...input, responseApproach }), 400);
  await rejects(() => teams.saveAssignment(LEARNER, 'team-a', input), 403);
});

test('a class keeps its settings, shows a join code once, stores only its hash, and lets verified students join straight away', async () => {
  const pool = memoryPool(), teams = createAcademyTeams({ pool, env: {} });
  const created = await teams.create(OWNER, { name: 'Sales 3310', kind: 'class', term: 'Spring 2027', section: '02' });
  assert.deepEqual(created.team.classroom, { kind: 'class', term: 'Spring 2027', section: '02', joinCodeActive: false, joinCodeExpiresAt: null });
  const teamId = created.team.id;
  const issued = await teams.classCode(OWNER, teamId);
  assert.match(issued.code, /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  const stored = JSON.stringify(pool.data.teams.get(teamId).training_library);
  assert(!stored.includes(issued.code.replaceAll('-', '')) && !stored.includes(issued.code), 'Only the hash of the class code is stored.');
  assert.equal((await teams.detail(OWNER, teamId)).team.classroom.joinCodeActive, true);
  const verified = { ...LEARNER, emailVerified: true };
  const joined = await teams.joinClass(verified, { code: issued.code.toLowerCase() });
  assert.deepEqual(joined.membership, { role: 'learner', status: 'active' });
  assert.equal(joined.team.classroom.term, 'Spring 2027'); assert.equal(joined.team.classroom.joinCodeActive, undefined, 'Students do not see code details.');
  await rejects(() => teams.joinClass(verified, { code: issued.code }), 409, 'TEAM_ALREADY_MEMBER');
  const pending = await teams.joinClass({ ...OTHER, emailVerified: false }, { code: issued.code });
  assert.equal(pending.membership.status, 'pending', 'An unverified account waits for the instructor.');
  const rotated = await teams.classCode(OWNER, teamId);
  await rejects(() => teams.joinClass({ ...OUTSIDE, emailVerified: true }, { code: issued.code }), 404, 'TEAM_CLASS_CODE_NOT_FOUND');
  await rejects(() => teams.joinClass({ ...OUTSIDE, emailVerified: true }, { code: 'not-a-code' }), 400, 'TEAM_INVALID_CLASS_CODE');
  pool.data.teams.get(teamId).training_library.classroom.joinCodeExpiresAt = new Date(Date.now() - 1000).toISOString();
  await rejects(() => teams.joinClass({ ...OUTSIDE, emailVerified: true }, { code: rotated.code }), 404, 'TEAM_CLASS_CODE_NOT_FOUND');
  const list = await teams.list(verified);
  assert.equal(list.teams[0].kind, 'class'); assert.equal(list.teams[0].term, 'Spring 2027');
  const company = await teams.create(OWNER, { name: 'A company team' });
  await rejects(() => teams.classCode(OWNER, company.team.id), 400, 'TEAM_NOT_A_CLASS');
  await rejects(() => teams.classCode(verified, teamId), 403);
});

test('classes allow more students than company teams, keep classroom settings when the library changes, and carry classwork', async () => {
  const pool = memoryPool(), teams = createAcademyTeams({ pool, env: {} });
  const created = await teams.create(OWNER, { name: 'Sales 3310', kind: 'class', term: 'Fall 2027' }), teamId = created.team.id;
  for (let index = 0; index < 30; index++) pool.seedMember(teamId, `student-${index}`, 'learner', 'active');
  pool.seedMember(teamId, LEARNER.id, 'learner', 'pending');
  assert.equal((await teams.member(OWNER, teamId, LEARNER.id, { status: 'active' })).membership.role, 'owner', 'A 32nd class member can be approved.');
  const library = await teams.library(OWNER, teamId);
  await teams.replaceLibrary(OWNER, teamId, { library: library.library, operations: [], revision: library.revision });
  assert.equal(pool.data.teams.get(teamId).training_library.classroom.term, 'Fall 2027', 'Saving the shared library keeps the class settings.');
  const saved = await teams.saveAssignment(OWNER, teamId, assignmentInput({ classwork: { dueAt: '2027-10-01T23:59:00Z', instructions: 'Practice twice before class.', guidelines: 'Ask two open questions before pitching.' } }));
  assert.deepEqual(saved.assignment.classwork, { dueAt: '2027-10-01T23:59:00.000Z', instructions: 'Practice twice before class.', guidelines: 'Ask two open questions before pitching.' });
  await rejects(() => teams.saveAssignment(OWNER, teamId, assignmentInput({ classwork: { dueAt: 'next tuesday' } })), 400, 'TEAM_INVALID_ASSIGNMENT');
  const practice = await teams.assignmentForPractice(OWNER, teamId, saved.assignment.id);
  assert.equal(practice.assignment.classwork.guidelines, 'Ask two open questions before pitching.');
});
