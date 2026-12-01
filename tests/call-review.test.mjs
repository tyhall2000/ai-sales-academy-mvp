import test from 'node:test';
import assert from 'node:assert/strict';
import { speakerLabels, callTurns, callReviewRequest, validateCallReview, storedCallReview, validatePersona, CallReviewError } from '../call-review.mjs';
import { learningDashboard } from '../academy-learning.mjs';
import { createAcademyApi } from '../academy-api.mjs';
import * as library from '../academy-library.mjs';

import { TRANSCRIPT, REVIEW } from './call-review-fixtures.mjs';
const settings = { learnerSpeaker: 'Me', market: 'b2b', callType: 'cold', callDate: '2026-11-20' };

test('speaker labels ignore timestamps, and turns give the chosen label the learner role', () => {
  assert.deepEqual(speakerLabels(TRANSCRIPT), ['Me', 'Buyer']);
  assert.deepEqual(speakerLabels('[01:02] Speaker 1: hello\n(1:05) Speaker 2: hi\n12:30 - Speaker 1: so'), ['Speaker 1', 'Speaker 2']);
  assert.equal(callTurns(TRANSCRIPT, 'Me')[0].text, "Hi, it's Sam from Brightline. Do you have two minutes?");
  const turns = callTurns('Me: Hi there.\nMe: Quick question.\nBuyer: Go on.\nMe: How do you book jobs?\nBuyer: By phone.', 'Me');
  assert.deepEqual(turns.map(turn => turn.role), ['learner', 'buyer', 'learner', 'buyer']);
  assert.equal(turns[0].text, 'Hi there. Quick question.');
  assert.throws(() => callTurns('Me: Hi.\nBuyer: Hello.', 'Me'), CallReviewError, 'Two learner turns are required.');
  assert.throws(() => callTurns('Me: Hi.\nBuyer: Hello.', 'Seller'), CallReviewError);
});

test('a real-call review uses the practice rubric, keeps only exact quotes from the learner, and rejects bad settings', () => {
  const call = { title: 'Lost call', transcript: 'Me: Hi, do you have two minutes?\nBuyer: Sure.\nMe: How do you book jobs today?\nBuyer: We already have a vendor for this.\nMe: I will send a brochure.' };
  const { request, turns } = callReviewRequest(call, settings);
  assert.match(request.text, /REAL sales conversation/); assert.match(request.text, /not a grade, a performance review/); assert.match(request.text, /Rubric:/);
  assert.equal(turns.filter(turn => turn.role === 'learner').length, 3);
  for (const bad of [{ ...settings, market: 'interview' }, { ...settings, callType: 'floor' }, { ...settings, callDate: '2999-01-01' }, { ...settings, learnerSpeaker: '' }]) assert.throws(() => callReviewRequest(call, bad), CallReviewError);
  const goodTurns = callTurns(TRANSCRIPT, 'Me');
  const review = validateCallReview(REVIEW, goodTurns, settings, '2026-11-21T10:00:00.000Z');
  assert.equal(review.skills.find(item => item.skillId === 'objections').status, 'needs_practice');
  assert.deepEqual(review.skills[0].evidence, [{ quote: 'Do you have two minutes?' }]);
  const forged = structuredClone(REVIEW); forged.skills[1].evidence = [{ turnId: 't4', quote: 'We already have a vendor for this.' }];
  assert.throws(() => validateCallReview(forged, goodTurns, settings, '2026-11-21T10:00:00.000Z'), error => error.code === 'CALL_REVIEW_NOT_VERIFIABLE', 'A buyer line is never evidence of the learner’s skill.');
  assert.equal(storedCallReview(review, TRANSCRIPT).skills.length, 4);
  assert.equal(storedCallReview(review, 'Me: A different call.\nBuyer: Yes.'), null, 'A review is dropped once its quotes no longer match.');
});

test('reviewed real calls join the skill history, show a trend, and lead the practice plan when they show a gap', () => {
  const review = (date, statuses) => ({ market: 'b2b', callType: 'cold', learnerSpeaker: 'Me', callDate: date, reviewedAt: `${date}T15:00:00.000Z`, summary: 's', prioritySkillId: 'objections', nextAction: 'n', transcriptionConcern: false, objections: [],
    skills: ['opening', 'discovery', 'objections', 'next_step'].map((skillId, index) => ({ skillId, status: statuses[index], rationale: 'r', evidence: statuses[index] === 'not_observed' ? [] : [{ quote: 'quote' }] })) });
  const state = { sessions: [], academyLibrary: { callSources: [
    { id: 'c1', title: 'First call', transcript: 'x', skillReview: review('2026-10-01', ['demonstrated', 'developing', 'demonstrated', 'not_observed']) },
    { id: 'c2', title: 'Second call', transcript: 'x', skillReview: review('2026-10-15', ['demonstrated', 'developing', 'developing', 'not_observed']) },
    { id: 'c3', title: 'Third call', transcript: 'x', skillReview: review('2026-11-01', ['demonstrated', 'demonstrated', 'needs_practice', 'not_observed']) },
    { id: 'c4', title: 'Unclear call', transcript: 'x', skillReview: { ...review('2026-11-02', ['needs_practice', 'needs_practice', 'needs_practice', 'needs_practice']), transcriptionConcern: true } },
  ] } };
  const dashboard = learningDashboard(state, [], '2026-11-30T12:00:00.000Z');
  const skill = id => dashboard.readiness.skills.find(item => item.skillId === id);
  assert.equal(skill('objections').trend, 'slipping'); assert.equal(skill('discovery').trend, 'improving'); assert.equal(skill('opening').trend, 'steady'); assert.equal(skill('next_step').trend, null);
  assert.equal(skill('objections').latestSource, 'real_call'); assert.equal(skill('objections').realCall.observedCount, 3);
  assert.equal(dashboard.recommendations.focusSkills[0], 'objections', 'The latest real-call gap leads the plan.');
  assert.equal(dashboard.totals.reviewedRealCalls, 3, 'A review with a transcription concern never counts.');
  assert.equal(dashboard.realCallReviews[0].callSourceId, 'c3');
  assert.equal(dashboard.practiceScore.score, null, 'Real calls are not part of the practice score.');
  assert.match(dashboard.readiness.realCallBasis, /3 of your own real calls/);
});

test('skill reviews are refused for team library calls', async () => {
  let state = { sessions: [], academyLibrary: library.createAcademyLibrary() };
  state = library.saveCallSource(state, { title: 'Team call', transcript: TRANSCRIPT, permissionConfirmed: true }, '2026-11-20T10:00:00Z').state;
  const id = state.academyLibrary.callSources[0].id;
  let calls = 0;
  const api = createAcademyApi({ getState: () => state, setState: value => { state = value; }, persist: async () => {}, providerCall: async () => { calls++; return { data: REVIEW }; }, createSession: () => null, publicSession: value => value, nextExercise: () => null, locked: (_n, _k, operation) => operation(), libraryScope: 'team' });
  await assert.rejects(api.handle({ pathname: `/api/academy/calls/${id}/review`, method: 'POST', body: { requestId: 'r1', ...settings } }), error => error.status === 403);
  assert.equal(calls, 0);
});

test('a character drawn from a call is fictional: names spoken in the call are rejected', () => {
  const transcript = 'Me: Hi Jordan, is this Harbor Plumbing?\nBuyer: Yes, Jordan speaking.';
  const ok = validatePersona({ name: 'Riley Okafor', role: 'Operations manager', priorities: 'Fewer missed calls', personality: 'Direct, short answers', objections: 'Already has a vendor', company: { name: 'Northgate Home Services', industry: 'Home services', size: '12 people', description: 'A fictional company.' } }, transcript);
  assert.equal(ok.buyer.fictional, true); assert.equal(ok.company.fictional, true);
  assert.throws(() => validatePersona({ ...ok.buyer, name: 'Jordan Reyes', company: ok.company }, transcript), error => error.code === 'PERSONA_NOT_FICTIONAL');
  assert.throws(() => validatePersona({ ...ok.buyer, company: { ...ok.company, name: 'Harbor Services' } }, transcript), error => error.code === 'PERSONA_NOT_FICTIONAL');
});
