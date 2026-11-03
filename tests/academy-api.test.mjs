import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createAppServer } from '../server.mjs';
import { SKILLS, createProfile, updateProfile } from '../learning.mjs';

const KEY = 'AQ.academy_http_fixture_key_not_a_real_secret_12345';
const candidate = value => new Response(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: typeof value === 'string' ? value : JSON.stringify(value) }] } }] }), { status: 200 });
const profileInput = { market: 'b2b', role: 'Independent founder', industry: 'Fictional software', experience: 'some', goals: ['discovery', 'objections'], weeklyPracticeGoal: 3 };
const sampleDocument = { title: 'Fictional scheduling preparation', summary: 'Review this original draft before use.', sections: [{ heading: 'Prepare', body: 'Confirm the fictional offer facts.', bullets: ['Ask a relevant question.'] }, { heading: 'Discover', body: 'Understand how scheduling works today.', bullets: ['Clarify before recommending.'] }, { heading: 'Next step', body: 'Invite a useful follow-up without assuming agreement.', bullets: ['Respect a refusal.'] }], nextSteps: ['Verify the draft.', 'Practice the conversation.'] };
const scenarioInput = market => ({ title: market === 'b2b' ? 'Scheduling decision in a fictional team' : 'A fictional consumer comparison', market, callType: market === 'b2b' ? 'discovery' : 'cold', focusSkill: market === 'b2b' ? 'discovery' : 'objections', context: { offer: market === 'b2b' ? 'Fictional scheduling software for repair teams' : 'A fictional optional cleaning package', buyer: market === 'b2b' ? 'An operations manager at a fictional repair company' : 'An individual comparing cleaning services', objective: 'Understand the relevant priorities and agree on a useful next step only if there is a fit' }, buyerSettings: { attitude: 'skeptical', difficulty: 'advanced', background: 'A fictional buyer with an existing alternative and limited time.' } });
function observedAssessment(session, status = 'developing') {
  const learner = session.transcript.find(turn => turn.role === 'learner');
  return { summary: 'A provisional observation of this fictional conversation.', nextAction: 'Practice one relevant follow-up.', prioritySkillId: session.focusSkill || 'discovery', transcriptionConcern: false, objections: [], skills: SKILLS.map(skill => ({ skillId: skill.id, status, rationale: 'This observation is limited to the actual supplied words.', evidence: [{ turnId: learner.id, quote: learner.text }] })) };
}
function legacyCall(id, timestamp, status = 'demonstrated') {
  const session = { id, mode: 'live', stage: 'baseline', scenarioId: 'baseline-agency', focusSkill: 'discovery', context: scenarioInput('b2b').context, buyerName: 'Fictional buyer', status: 'complete', createdAt: timestamp, updatedAt: timestamp, requestIds: [], transcript: [ { id: `${id}-b1`, role: 'buyer', text: 'We already have a scheduling process.' }, { id: `${id}-l1`, role: 'learner', text: 'What is working well with your current scheduling process?' }, { id: `${id}-b2`, role: 'buyer', text: 'Our coordinator assigns appointments.' }, { id: `${id}-l2`, role: 'learner', text: 'How do you know which appointments need another follow-up?' } ] };
  session.assessment = observedAssessment(session, status);
  return session;
}
function legacyState() {
  const calls = [legacyCall('legacy-call-a', '2026-01-01T12:00:00Z'), legacyCall('legacy-call-b', '2026-01-02T12:00:00Z')];
  let profile = createProfile(); for (const call of calls) profile = updateProfile(profile, call);
  return { version: 1, profile, sessions: calls, usage: { date: new Date().toISOString().slice(0, 10), requests: 0 }, workspace: { name: 'Existing private workspace', playbook: '', rubricGuidance: '', assignments: [] }, tools: [{ id: 'legacy-tool', kind: 'preparation', inputs: { offer: 'Legacy fictional offer', buyer: 'Legacy fictional buyer' }, document: sampleDocument, draft: true, createdAt: '2026-01-01T12:00:00Z' }] };
}
function diagnosticAnswers(catalog) { return Object.fromEntries(catalog.diagnostic.questions.map((question, index) => [question.id, ['b', 'a', 'c', 'b', 'a', 'c', 'b', 'a', 'c', 'b'][index]])); }
function firstQuiz(catalog) { return Object.fromEntries(catalog.courses[0].lessons[0].quiz.questions.map((question, index) => [question.id, ['b', 'c', 'a'][index]])); }

async function appFor(t, { seedState, ...options } = {}) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'academy-http-'));
  const dataDir = path.join(folder, 'data'), publicDir = path.join(folder, 'public');
  await fs.mkdir(publicDir); await fs.writeFile(path.join(publicDir, 'academy.html'), '<h1>Isolated Academy fixture</h1>');
  if (seedState) { await fs.mkdir(dataDir); await fs.writeFile(path.join(dataDir, 'learning.json'), JSON.stringify(seedState)); }
  let server, origin, bootstrap;
  async function stop() {
    if (!server) return;
    await server.closeLiveCalls(); server.closeAllConnections();
    if (server.listening) await new Promise(resolve => server.close(resolve));
    server = null;
  }
  async function start() {
    server = await createAppServer({ dataDir, publicDir, envKey: KEY, envModel: '', fetchImpl: async () => candidate('A fictional buyer response.'), ...options });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${server.address().port}`;
    const response = await fetch(`${origin}/api/bootstrap`); bootstrap = await response.json();
    assert.equal(response.status, 200, 'Fixture bootstrap must be available.');
  }
  t.after(async () => { await stop(); await fs.rm(folder, { recursive: true, force: true }); });
  await start();
  async function api(route, body, method = body === undefined ? 'GET' : 'POST', overrides = {}) {
    const headers = { origin, 'content-type': 'application/json', ...(overrides.csrf === false ? {} : { 'x-csrf-token': bootstrap.csrfToken }), ...overrides.headers };
    const response = await fetch(`${origin}${route}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const result = { status: response.status, body: await response.json() };
    assert(!JSON.stringify(result.body).includes(KEY), `Server key must never appear in ${route} responses.`);
    return result;
  }
  return { api, dataDir, get bootstrap() { return bootstrap; }, async restart() { await stop(); await start(); } };
}

test('Academy bootstrap and learning writes persist across restarts without replacing existing profile, calls, or drafts', async t => {
  const seed = legacyState(), app = await appFor(t, { seedState: seed });
  const academy = app.bootstrap.academy;
  assert.equal(academy.catalog.courses.length, 8); assert.equal(academy.catalog.courses.flatMap(course => course.lessons).length, 16);
  assert.equal(academy.catalog.diagnostic.questions.length, 10);
  for (const question of [...academy.catalog.diagnostic.questions, ...academy.catalog.courses.flatMap(course => course.lessons.flatMap(lesson => lesson.quiz.questions))]) {
    assert.equal(Object.hasOwn(question, 'correctOptionId'), false); assert.equal(Object.hasOwn(question, 'explanation'), false);
  }
  assert.equal(academy.dashboard.totals.completedCalls, 2); assert.equal(academy.dashboard.totals.completedLessons, 0);
  assert.equal((await app.api('/api/academy/profile', { ...profileInput, role: 'owner' }, 'PUT')).status, 200);
  const diagnostic = await app.api('/api/academy/diagnostic', { answers: diagnosticAnswers(academy.catalog) });
  assert.equal(diagnostic.status, 200); assert.equal(diagnostic.body.result.correctCount, 10);
  const lessonId = academy.catalog.courses[0].lessons[0].id;
  const read = await app.api(`/api/academy/lessons/${lessonId}/complete`, { reflection: 'Fictional fact, clearly labeled hypothesis, and a question that could disprove it.' });
  assert.equal(read.body.result.completed, false);
  const quiz = await app.api(`/api/academy/lessons/${lessonId}/quiz`, { answers: firstQuiz(academy.catalog) });
  assert.equal(quiz.body.result.completed, true); assert.equal(quiz.body.result.passed, true);
  const progress = await app.api('/api/academy/progress', { day: '2026-01-02', confidence: 3, meetingsBooked: 1, meetingsHeld: 1, dealsWon: 0, dealsLost: 1, revenue: null, notes: 'An explicitly self-reported fictional practice reflection.' });
  assert.equal(progress.status, 200); assert.equal(progress.body.progress.causalClaim, false);
  const savedScenario = await app.api('/api/academy/scenarios', scenarioInput('b2b')); assert.equal(savedScenario.status, 200);
  const reference = await app.api('/api/academy/references', { title: 'Owned scheduling notes', notes: 'Fictional scheduling practice notes that I own.', tags: ['scheduling'], permissionConfirmed: true, approvedForPractice: true });
  assert.equal(reference.status, 200);
  await app.restart();
  const resumed = (await app.api('/api/academy')).body;
  assert.equal(resumed.learning.onboarding.role, 'owner'); assert.equal(resumed.learning.onboarding.weeklyPracticeGoal, 3);
  assert.equal(resumed.learning.diagnostic.result.correctCount, 10); assert(resumed.learning.lessonProgress[lessonId].completedAt);
  assert.match(resumed.learning.lessonProgress[lessonId].exerciseResponse.text, /hypothesis/);
  assert.equal(resumed.library.scenarios[0].id, savedScenario.body.result.id); assert.equal(resumed.library.references[0].id, reference.body.result.id);
  assert.equal(resumed.progress.entryCount, 1); assert.equal(resumed.dashboard.totals.completedLessons, 1);
  assert.deepEqual(app.bootstrap.profile, seed.profile); assert.equal(app.bootstrap.sessions.length, seed.sessions.length);
  assert.equal((await app.api('/api/tools/history')).body.tools[0].id, 'legacy-tool');
  const disk = JSON.parse(await fs.readFile(path.join(app.dataDir, 'learning.json'), 'utf8'));
  assert.deepEqual(disk.profile, seed.profile); assert.equal(disk.sessions[0].id, seed.sessions[0].id); assert.equal(disk.tools[0].id, 'legacy-tool');
  assert.equal(disk.isOwner, undefined); assert.equal(disk.academyLearning.onboarding.isOwner, undefined);
  assert.equal((await app.api('/api/academy/profile', { ...profileInput, isOwner: true }, 'PUT')).status, 400);
  assert.equal((await app.api('/api/admin/users')).status, 404, 'Learning role text cannot create an administrative endpoint or privilege.');
});

test('Academy routes reject invalid answers, unknown lessons, missing CSRF, and foreign origins without changing progress', async t => {
  const app = await appFor(t);
  const before = (await app.api('/api/academy')).body;
  assert.equal((await app.api('/api/academy/diagnostic', { answers: {} })).status, 400);
  assert.equal((await app.api('/api/academy/lessons/b2b-prepare/quiz', { answers: {} })).status, 400);
  assert.equal((await app.api('/api/academy/lessons/not-a-lesson/complete', {})).status, 400);
  assert.equal((await app.api('/api/academy/profile', profileInput, 'PUT', { csrf: false })).status, 403);
  assert.equal((await app.api('/api/academy/profile', profileInput, 'PUT', { headers: { origin: 'https://attacker.invalid' } })).status, 403);
  assert.equal((await app.api('/api/academy', undefined, 'GET', { headers: { origin: 'https://attacker.invalid' } })).status, 403);
  const after = (await app.api('/api/academy')).body;
  assert.deepEqual(after.learning, before.learning); assert.deepEqual(after.library, before.library);
});

test('saved business and consumer scenarios drive real call creation, manual/adaptive difficulty, CRUD, and stable retry IDs', async t => {
  const app = await appFor(t, { seedState: legacyState() });
  const b2b = await app.api('/api/academy/scenarios', scenarioInput('b2b'));
  const b2c = await app.api('/api/academy/scenarios', scenarioInput('b2c'));
  for (const saved of [b2b.body.result, b2c.body.result]) {
    const payload = { requestId: `practice-${saved.market}`, adaptiveDifficulty: false };
    const first = await app.api(`/api/academy/scenarios/${saved.id}/practice`, payload);
    assert.equal(first.status, 201); assert.equal(first.body.session.market, saved.market);
    assert.equal(first.body.session.callType, saved.callType); assert.equal(first.body.session.focusSkill, saved.focusSkill);
    assert.deepEqual(first.body.session.context, saved.context); assert.deepEqual(first.body.session.buyerSettings, saved.buyerSettings);
    assert.equal(first.body.session.difficultyRecommendation.source, 'manual');
    const retry = await app.api(`/api/academy/scenarios/${saved.id}/practice`, payload);
    assert.equal(retry.status, 200); assert.equal(retry.body.session.id, first.body.session.id);
    assert.equal((await app.api(`/api/academy/scenarios/${saved.id}/practice`, { ...payload, adaptiveDifficulty: true })).status, 409);
  }
  const automatic = await app.api(`/api/academy/scenarios/${b2b.body.result.id}/practice`, { requestId: 'automatic-business', adaptiveDifficulty: true });
  assert.equal(automatic.status, 201); assert.equal(automatic.body.session.buyerSettings.difficulty, 'advanced');
  assert.equal(automatic.body.session.difficultyRecommendation.source, 'automatic');
  const lessonPractice = await app.api('/api/academy/lessons/b2c-priorities/practice', { requestId: 'consumer-lesson', adaptiveDifficulty: false, buyerSettings: { attitude: 'friendly', difficulty: 'beginner', background: 'An original fictional household situation.' } });
  assert.equal(lessonPractice.status, 201); assert.equal(lessonPractice.body.session.market, 'b2c');
  assert.equal(lessonPractice.body.session.learningLessonId, 'b2c-priorities'); assert.equal(lessonPractice.body.session.focusSkill, 'discovery');
  assert.equal(lessonPractice.body.session.buyerSettings.difficulty, 'beginner');
  assert.equal((await app.api(`/api/academy/scenarios/${b2b.body.result.id}/practice`, { requestId: 'invalid-adaptive-flag', adaptiveDifficulty: 'no' })).status, 400);
  const edited = await app.api('/api/academy/scenarios', { id: b2b.body.result.id, title: 'A renamed owned scenario' });
  assert.equal(edited.status, 200); assert.equal(edited.body.result.id, b2b.body.result.id);
  assert.equal(edited.body.result.title, 'A renamed owned scenario');
  assert.equal((await app.api(`/api/academy/scenarios/${b2c.body.result.id}`, {}, 'DELETE')).status, 200);
  assert.equal((await app.api(`/api/academy/scenarios/${b2c.body.result.id}/practice`, { requestId: 'deleted-scenario' })).status, 404);
  await app.restart();
  const snapshot = (await app.api('/api/academy')).body;
  assert.equal(snapshot.library.scenarios.length, 1); assert.equal(snapshot.library.scenarios[0].title, 'A renamed owned scenario');
  assert.equal(app.bootstrap.sessions.length, 6, 'Two legacy calls plus four distinct new calls; retries and invalid flags do not add records.');
});

test('scenario generation uses a real mocked provider, locks user parameters, cannot overwrite a model-chosen ID, and enforces idempotency/quota', async t => {
  let calls = 0, existingId;
  const observed = [];
  const app = await appFor(t, { dailyRequestLimit: 2, fetchImpl: async (url, options) => {
    calls++; observed.push({ url, body: JSON.parse(options.body) });
    if (calls === 2) return candidate({ title: '', context: { buyer: [] }, buyerSettings: { background: 'Invalid generated output.' } });
    return candidate({ id: existingId, title: 'A newly generated fictional purchasing constraint', market: 'b2b', callType: 'cold', focusSkill: 'opening', context: { offer: 'MODEL_CHANGED_OFFER', buyer: 'A fictional consumer who wants a written comparison before deciding.', objective: 'MODEL_CHANGED_OBJECTIVE' }, buyerSettings: { attitude: 'friendly', difficulty: 'beginner', background: 'A fictional prior disappointment makes this consumer careful about commitments.' } });
  } });
  const existing = await app.api('/api/academy/scenarios', scenarioInput('b2b')); existingId = existing.body.result.id;
  const request = { ...scenarioInput('b2c'), callType: 'discovery', requestId: 'generated-consumer-once' };
  const [one, duplicate] = await Promise.all([app.api('/api/academy/scenarios/generate', request), app.api('/api/academy/scenarios/generate', request)]);
  assert.equal(one.status, 201); assert.equal(duplicate.body.result.id, one.body.result.id); assert.equal(calls, 1);
  const generated = one.body.result;
  assert.notEqual(generated.id, existingId); assert.equal(generated.market, request.market); assert.equal(generated.callType, request.callType);
  assert.equal(generated.focusSkill, request.focusSkill); assert.equal(generated.context.offer, request.context.offer); assert.equal(generated.context.objective, request.context.objective);
  assert.equal(generated.buyerSettings.attitude, request.buyerSettings.attitude); assert.equal(generated.buyerSettings.difficulty, request.buyerSettings.difficulty);
  assert.equal(one.body.library.scenarios.find(item => item.id === existingId).title, scenarioInput('b2b').title);
  assert(observed[0].body.generationConfig.responseJsonSchema); assert.equal(new URL(observed[0].url).origin, 'https://generativelanguage.googleapis.com');
  assert(!JSON.stringify(observed[0].body).includes(KEY));
  const retry = await app.api('/api/academy/scenarios/generate', request); assert.equal(retry.status, 200); assert.equal(calls, 1);
  assert.equal((await app.api('/api/academy/scenarios/generate', { ...request, focusSkill: 'next_step' })).status, 409);
  const malformed = await app.api('/api/academy/scenarios/generate', { ...request, requestId: 'invalid-generated-shape' });
  assert.equal(malformed.status, 502); assert.equal(malformed.body.error.code, 'SCENARIO_INVALID');
  assert.equal((await app.api('/api/academy')).body.library.scenarios.length, 2);
  const capped = await app.api('/api/academy/scenarios/generate', { ...request, requestId: 'over-shared-budget' });
  assert.equal(capped.status, 429); assert.equal(calls, 2);
});

test('only relevant permissioned references enter buyer, assessor, and tool requests; private outcome/bookmark notes stay out and deleting a reference stops retrieval', async t => {
  const outbound = []; let latestSession;
  const app = await appFor(t, { seedState: legacyState(), fetchImpl: async (_url, options) => {
    const request = JSON.parse(options.body); outbound.push(request);
    const schema = request.generationConfig.responseJsonSchema ?? request.generationConfig.responseFormat?.text?.schema;
    if (schema?.properties?.sections) return candidate(sampleDocument);
    if (schema?.properties?.skills) return candidate(observedAssessment(latestSession));
    return candidate('Our fictional coordinator currently handles scheduling.');
  } });
  await app.api('/api/academy/profile', { ...profileInput, role: 'PRIVATE_ONBOARDING_ROLE_MARKER' }, 'PUT');
  const allowed = await app.api('/api/academy/references', { title: 'Scheduling team guidance', notes: 'SCHEDULING_ALLOWED_REFERENCE_MARKER. Ask how the scheduling coordinator assigns appointments.', tags: ['scheduling'], permissionConfirmed: true, approvedForPractice: true });
  assert.equal(allowed.status, 200);
  assert.equal((await app.api('/api/academy/references', { title: 'Scheduling unapproved notes', notes: 'SCHEDULING_UNAPPROVED_MARKER', tags: ['scheduling'], permissionConfirmed: true, approvedForPractice: false })).status, 200);
  assert.equal((await app.api('/api/academy/references', { title: 'Orchid care', notes: 'ORCHID_IRRELEVANT_MARKER orchid violet potting botanical', tags: ['orchids'], permissionConfirmed: true, approvedForPractice: true })).status, 200);
  assert.equal((await app.api('/api/academy/references', { title: 'Unpermissioned scheduling notes', notes: 'SCHEDULING_UNPERMISSIONED_MARKER', tags: ['scheduling'], permissionConfirmed: false, approvedForPractice: true })).status, 400);
  assert.equal((await app.api('/api/academy/progress', { day: '2026-01-03', confidence: 5, revenue: 123.45, notes: 'PRIVATE_FINANCIAL_SELFREPORT_MARKER' })).status, 200);
  const legacy = legacyState().sessions[0];
  assert.equal((await app.api('/api/academy/bookmarks', { sessionId: legacy.id, turnId: legacy.transcript[1].id, quote: 'What is working well', notes: 'PRIVATE_FEEDBACK_BOOKMARK_MARKER' })).status, 200);
  const created = await app.api('/api/sessions', { mode: 'live', requestId: 'reference-practice', context: scenarioInput('b2b').context }); latestSession = created.body.session;
  latestSession = (await app.api(`/api/sessions/${latestSession.id}/message`, { requestId: 'reference-turn-1', text: 'How are scheduling requests assigned today?' })).body.session;
  latestSession = (await app.api(`/api/sessions/${latestSession.id}/message`, { requestId: 'reference-turn-2', text: 'Which scheduling steps need a follow-up?' })).body.session;
  const assessed = await app.api(`/api/sessions/${latestSession.id}/assess`, { requestId: 'reference-assessment' });
  assert.equal(assessed.status, 200, JSON.stringify(assessed.body));
  assert.equal((await app.api('/api/tools/generate', { kind: 'preparation', requestId: 'reference-tool', inputs: { offer: scenarioInput('b2b').context.offer, buyer: scenarioInput('b2b').context.buyer, goal: 'Understand scheduling priorities' } })).status, 200);
  assert.equal(outbound.length, 4);
  for (const request of outbound) {
    const serialized = JSON.stringify(request);
    assert(serialized.includes('SCHEDULING_ALLOWED_REFERENCE_MARKER'));
    for (const forbidden of ['SCHEDULING_UNAPPROVED_MARKER', 'SCHEDULING_UNPERMISSIONED_MARKER', 'ORCHID_IRRELEVANT_MARKER', 'PRIVATE_FINANCIAL_SELFREPORT_MARKER', 'PRIVATE_FEEDBACK_BOOKMARK_MARKER', 'PRIVATE_ONBOARDING_ROLE_MARKER', KEY]) assert(!serialized.includes(forbidden), forbidden);
    assert.equal(request.tools, undefined);
  }
  assert.equal((await app.api(`/api/academy/references/${allowed.body.result.id}`, {}, 'DELETE')).status, 200);
  const next = (await app.api('/api/sessions', { mode: 'live', requestId: 'reference-removed-next', context: scenarioInput('b2b').context })).body.session;
  assert.equal((await app.api(`/api/sessions/${next.id}/message`, { requestId: 'removed-reference-turn', text: 'How does scheduling work today?' })).status, 200);
  assert(!JSON.stringify(outbound.at(-1)).includes('SCHEDULING_ALLOWED_REFERENCE_MARKER'));
});

test('bookmarks require exact own-call evidence and reset removes derived call data while retaining owned learning material', async t => {
  const seed = legacyState(), app = await appFor(t, { seedState: seed });
  const lessonId = app.bootstrap.academy.catalog.courses[0].lessons[0].id;
  await app.api(`/api/academy/lessons/${lessonId}/complete`, { reflection: 'A saved fictional preparation exercise.' });
  await app.api(`/api/academy/lessons/${lessonId}/quiz`, { answers: firstQuiz(app.bootstrap.academy.catalog) });
  const scenario = await app.api('/api/academy/scenarios', scenarioInput('b2b'));
  const reference = await app.api('/api/academy/references', { title: 'Retain this owned note', notes: 'Fictional scheduling reference.', permissionConfirmed: true, approvedForPractice: true });
  const original = seed.sessions[0], turn = original.transcript[1];
  const bookmark = await app.api('/api/academy/bookmarks', { sessionId: original.id, turnId: turn.id, quote: 'What is working well', notes: 'Try this follow-up again.' });
  assert.equal(bookmark.status, 200); assert.equal(bookmark.body.bookmarks.length, 1);
  const duplicate = await app.api('/api/academy/bookmarks', { sessionId: original.id, turnId: turn.id, quote: 'What is working well', notes: 'Try this follow-up again.' });
  assert.equal(duplicate.body.result.id, bookmark.body.result.id);
  assert.equal((await app.api('/api/academy/bookmarks', { sessionId: 'unknown-customer-call', turnId: turn.id, quote: 'What is working well' })).status, 404);
  assert.equal((await app.api('/api/academy/bookmarks', { sessionId: original.id, turnId: seed.sessions[1].transcript[1].id, quote: 'What is working well' })).status, 400);
  assert.equal((await app.api('/api/academy/bookmarks', { sessionId: original.id, turnId: turn.id, quote: 'Words not present in the actual turn.' })).status, 400);
  const reset = await app.api('/api/data', undefined, 'DELETE'); assert.equal(reset.status, 200);
  const snapshot = (await app.api('/api/academy')).body;
  assert.equal(snapshot.bookmarks.length, 0); assert.equal(snapshot.dashboard.totals.completedCalls, 0);
  assert.equal(snapshot.learning.reviewedCallIds.length, 0); assert.equal(snapshot.learning.practiceEvents.length, 0); assert.equal(snapshot.learning.scheduledReviews.length, 0);
  assert(snapshot.learning.lessonProgress[lessonId].completedAt); assert.equal(snapshot.library.scenarios[0].id, scenario.body.result.id); assert.equal(snapshot.library.references[0].id, reference.body.result.id);
  const disk = JSON.parse(await fs.readFile(path.join(app.dataDir, 'learning.json'), 'utf8'));
  assert.equal(disk.sessions.length, 0); assert.equal(disk.academyLibrary.feedbackBookmarks.length, 0); assert.equal(disk.academyLearning.practiceEvents.length, 0);
  await app.restart(); assert.equal(app.bootstrap.academy.dashboard.totals.completedCalls, 0); assert.equal(app.bootstrap.academy.learning.lessonProgress[lessonId].quizPassed, true);
});

test('two isolated persistence workspaces cannot read, edit, practice, or bookmark each other’s IDs or learning progress', async t => {
  const a = await appFor(t, { seedState: legacyState() }), b = await appFor(t);
  const saved = await a.api('/api/academy/scenarios', scenarioInput('b2b'));
  const reference = await a.api('/api/academy/references', { title: 'Tenant A scheduling reference', notes: 'TENANT_A_PRIVATE_REFERENCE_MARKER scheduling', tags: ['scheduling'], permissionConfirmed: true, approvedForPractice: true });
  await a.api('/api/academy/diagnostic', { answers: diagnosticAnswers(a.bootstrap.academy.catalog) });
  const before = (await b.api('/api/academy')).body;
  assert.equal(before.learning.diagnostic, null); assert.equal(before.library.scenarios.length, 0); assert.equal(before.library.references.length, 0);
  assert.equal((await b.api(`/api/academy/scenarios/${saved.body.result.id}/practice`, { requestId: 'foreign-scenario' })).status, 404);
  assert.equal((await b.api('/api/academy/scenarios', { ...scenarioInput('b2b'), id: saved.body.result.id, title: 'Overwrite another workspace' })).status, 404);
  assert.equal((await b.api(`/api/academy/references/${reference.body.result.id}`, {}, 'DELETE')).status, 404);
  const legacy = legacyState().sessions[0];
  assert.equal((await b.api(`/api/sessions/${legacy.id}`)).status, 404);
  assert.equal((await b.api('/api/academy/bookmarks', { sessionId: legacy.id, turnId: legacy.transcript[1].id, quote: 'What is working well' })).status, 404);
  assert.equal((await b.api('/api/academy/references/search?query=scheduling')).body.references.length, 0);
  assert(!JSON.stringify((await b.api('/api/academy')).body).includes('TENANT_A_PRIVATE_REFERENCE_MARKER'));
  assert.equal((await a.api('/api/academy')).body.library.scenarios[0].title, scenarioInput('b2b').title);
  await a.restart(); await b.restart();
  assert.equal(a.bootstrap.academy.learning.diagnostic.result.correctCount, 10); assert.equal(b.bootstrap.academy.learning.diagnostic, null);
});
