import test from 'node:test';
import assert from 'node:assert/strict';
import { createAcademyApi } from '../academy-api.mjs';
import { createAcademyLibrary, saveScenario, saveOffer, saveObjection } from '../academy-library.mjs';

const scenario = { title: 'A saved fictional baseline', market: 'b2b', callType: 'cold', focusSkill: 'opening', context: { offer: 'A fictional service', buyer: 'A fictional owner', objective: 'Ask a relevant opening question' }, buyerSettings: { attitude: 'neutral', difficulty: 'intermediate', background: '' } };
function fixture() {
  let state = { sessions: [], profile: {}, academyLibrary: createAcademyLibrary() }, permitted = true, providerCalls = 0, authorChecks = 0;
  state = saveScenario(state, scenario).state;
  state = saveOffer(state, { title: 'Fictional offer' }).state;
  state = saveObjection(state, { title: 'Price', statement: 'That costs too much.' }).state;
  const api = createAcademyApi({ getState: () => state, setState: value => { state = value; }, persist: async () => {}, providerCall: async () => { providerCalls++; return { data: {} }; }, createSession: input => ({ ...input, id: `fixture-call-${state.sessions.length}`, mode: 'live', status: 'in_progress', transcript: [] }), publicSession: value => value, nextExercise: () => null, locked: async (_area, _id, fn) => fn(), authorizeAuthoring: async () => { authorChecks++; if (!permitted) { const error = new Error('Team members practice assigned scenarios.'); error.status = 403; error.code = 'WORKSPACE_AUTHOR_REQUIRED'; throw error; } } });
  return { api, get state() { return state; }, get providerCalls() { return providerCalls; }, get authorChecks() { return authorChecks; }, deny() { permitted = false; } };
}
const denied = async fn => assert.rejects(fn, error => error.status === 403 && error.code === 'WORKSPACE_AUTHOR_REQUIRED');

test('server-authoritative authoring policy blocks all personal library writes and provider work regardless of browser plan claims', async () => {
  const f = fixture(); f.deny(); const before = structuredClone(f.state);
  for (const pathname of ['/api/academy/scenarios', '/api/academy/scenarios/generate', '/api/academy/offers', '/api/academy/companies', '/api/academy/buyers', '/api/academy/calls', '/api/academy/objections', '/api/academy/references', `/api/academy/offers/${f.state.academyLibrary.offers[0].id}/refine`]) await denied(() => f.api.handle({ pathname, method: 'POST', body: { ...scenario, plan: 'solo', role: 'owner', canAuthor: true, requestId: 'forged-authority' } }));
  await denied(() => f.api.handle({ pathname: `/api/academy/scenarios/${f.state.academyLibrary.scenarios[0].id}`, method: 'DELETE', body: { plan: 'solo' } }));
  assert.equal(f.providerCalls, 0); assert.deepEqual(f.state, before);
  assert.equal((await f.api.handle({ pathname: '/api/academy', method: 'GET' })).status, 200, 'Private legacy data stays readable; it grants no authoring right.');
});

test('personal scenario and objection simulation retries recheck current permissions before replaying a saved call', async () => {
  const f = fixture(), id = f.state.academyLibrary.scenarios[0].id;
  const created = await f.api.handle({ pathname: `/api/academy/scenarios/${id}/practice`, method: 'POST', body: { requestId: 'formerly-solo-practice' } });
  assert.equal(created.status, 201); f.deny();
  await denied(() => f.api.handle({ pathname: `/api/academy/scenarios/${id}/practice`, method: 'POST', body: { requestId: 'formerly-solo-practice', plan: 'solo' } }));
  await denied(() => f.api.handle({ pathname: `/api/academy/objections/${f.state.academyLibrary.objections[0].id}/practice`, method: 'POST', body: { requestId: 'learner-freeform-objection' } }));
  assert.equal(f.state.sessions.length, 1); assert.equal(f.providerCalls, 0); assert(f.authorChecks >= 4);
});

test('course content and course next-actions are absent even for a legacy profile with completed courses', async () => {
  const f = fixture(), response = await f.api.handle({ pathname: '/api/academy', method: 'GET' });
  assert.deepEqual(response.body.catalog.courses, []); assert.equal(response.body.learning.lessonProgress, undefined);
  assert.equal(response.body.dashboard.courseProgress, undefined); assert.equal(response.body.dashboard.totals.totalCourses, undefined);
  assert.equal(response.body.dashboard.recommendations.courseIds, undefined);
  assert(response.body.dashboard.nextActions.every(item => !Object.hasOwn(item, 'courseId') && !Object.hasOwn(item, 'lessonId') && item.type !== 'lesson'));
  await assert.rejects(() => f.api.handle({ pathname: '/api/academy/lessons/b2b-prepare/quiz', method: 'POST', body: {} }), error => error.status === 404);
});


test('authoring permission revoked while an AI request is running blocks personal generation and analysis commits', async () => {
  for (const action of ['generate', 'refine']) {
    let state = { sessions: [], profile: {}, academyLibrary: createAcademyLibrary() }, permitted = true, writes = 0;
    state = saveOffer(state, { title: 'A fictional offer' }).state;
    const before = structuredClone(state);
    const api = createAcademyApi({ getState: () => state, setState: value => { writes++; state = value; }, persist: async () => {}, providerCall: async () => { permitted = false; return { data: { ...scenario, summary: 'A clear draft', strengths: [], gaps: [], suggestedPositioning: 'A clear draft positioning.', questions: [], experiment: 'Test the wording.' } }; }, createSession: () => null, publicSession: value => value, nextExercise: () => null, locked: async (_area, _id, fn) => fn(), authorizeAuthoring: async () => { if (!permitted) throw Object.assign(new Error('Authoring access changed.'), { status: 403, code: 'WORKSPACE_AUTHOR_REQUIRED' }); } });
    await denied(() => api.handle({ pathname: action === 'generate' ? '/api/academy/scenarios/generate' : `/api/academy/offers/${state.academyLibrary.offers[0].id}/refine`, method: 'POST', body: { ...scenario, requestId: `revoked-${action}` } }));
    assert.equal(writes, 0); assert.deepEqual(state, before);
  }
});
