import test from 'node:test';
import assert from 'node:assert/strict';
import { SKILLS } from '../learning.mjs';
import { AcademyLearningError, createAcademyLearning, normalizeAcademyLearning, learningCatalog, updateLearningProfile, submitDiagnostic, submitQuiz, completeLesson, recordAcademyCall, callPracticeScore, learningDashboard, recommendDifficulty } from '../academy-learning.mjs';

const NOW = '2026-01-10T12:00:00.000Z';
const profileInput = { market: 'b2b', role: 'Founder', industry: 'Digital marketing', experience: 'some', goals: ['discovery', 'objections'], weeklyPracticeGoal: 3 };
const allLessons = () => learningCatalog().courses.flatMap(course => course.lessons);
const lessonAnswers = {
  'b2b-prepare': ['b', 'c', 'a'], 'b2b-permission': ['b', 'c', 'a'], 'b2b-process': ['b', 'c', 'a'], 'b2b-stakeholders': ['b', 'a', 'c'],
  'b2b-value-case': ['b', 'c', 'a'], 'b2b-incumbent': ['c', 'a', 'b'], 'b2b-meeting': ['b', 'c', 'a'], 'b2b-follow-up': ['a', 'b', 'c'],
  'b2c-introduction': ['b', 'c', 'a'], 'b2c-boundaries': ['a', 'b', 'c'], 'b2c-priorities': ['b', 'c', 'a'], 'b2c-tradeoffs': ['b', 'c', 'a'],
  'b2c-price': ['b', 'c', 'a'], 'b2c-proof': ['a', 'b', 'c'], 'b2c-choice': ['b', 'c', 'a'], 'b2c-handoff': ['b', 'c', 'a'],
};
const diagnosticAnswers = ['b', 'a', 'c', 'b', 'a', 'c', 'b', 'a', 'c', 'b'];
function answersFor(questions, options) { return Object.fromEntries(questions.map((question, index) => [question.id, options[index]])); }
function quizAnswers(id, correct = true) {
  const lesson = allLessons().find(item => item.id === id), options = lessonAnswers[id];
  return answersFor(lesson.quiz.questions, correct ? options : options.map(option => option === 'a' ? 'b' : 'a'));
}
function diagnostic(correct = true) { return answersFor(learningCatalog().diagnostic.questions, correct ? diagnosticAnswers : diagnosticAnswers.map(option => option === 'a' ? 'b' : 'a')); }
function initial(sessions = []) { return { version: 1, profile: { untouched: true }, sessions, workspace: { name: 'Keep this workspace' }, unrelated: { retained: true } }; }
function call(id, at, statuses = { opening: 'demonstrated', discovery: 'developing', objections: 'needs_practice', next_step: 'not_observed' }, extra = {}) {
  const transcript = [
    { id: `${id}-b1`, role: 'buyer', text: 'I have a moment. What is this about?' },
    { id: `${id}-l1`, role: 'learner', text: 'I’m Alex from Greenline. Could I ask one question about your inquiry process?' },
    { id: `${id}-b2`, role: 'buyer', text: 'Our coordinator handles inquiries and we already have a provider.' },
    { id: `${id}-l2`, role: 'learner', text: 'Understood. What is working well, and is there anything you would still like to improve?' },
  ];
  return { id, mode: 'live', status: 'complete', createdAt: at, updatedAt: at, focusSkill: 'objections', transcript,
    assessment: { summary: 'A fictional assessed call.', nextAction: 'Clarify a relevant concern.', prioritySkillId: 'objections', transcriptionConcern: false, skills: SKILLS.map(skill => ({ skillId: skill.id, status: statuses[skill.id] ?? 'not_observed', rationale: 'Observation limited to the supplied words.', evidence: (statuses[skill.id] ?? 'not_observed') === 'not_observed' ? [] : [{ turnId: `${id}-l2`, quote: 'What is working well' }] })), objections: [] }, ...extra };
}
function freeze(value) { if (value && typeof value === 'object') { Object.freeze(value); for (const child of Object.values(value)) freeze(child); } return value; }

test('catalog has distinct B2B/B2C draft courses, substantive lessons, and no public quiz answer keys', () => {
  const catalog = learningCatalog();
  assert.equal(catalog.courses.length, 8);
  assert.equal(catalog.courses.filter(course => course.market === 'b2b').length, 4);
  assert.equal(catalog.courses.filter(course => course.market === 'b2c').length, 4);
  assert.match(catalog.notice, /uncalibrated/);
  assert.equal(catalog.diagnostic.questions.length, 10);
  const ids = new Set();
  for (const course of catalog.courses) {
    assert.equal(course.draft, true); assert.equal(course.lessons.length, 2);
    for (const lesson of course.lessons) {
      assert.equal(lesson.courseId, course.id); assert(!ids.has(lesson.id)); ids.add(lesson.id);
      assert(lesson.body.join(' ').length > 500); assert(lesson.example.improved.length > 45); assert(lesson.example.explanation.length > 35);
      assert(lesson.exercise.prompt.length > 30); assert.equal(lesson.exercise.checklist.length, 3);
      assert.equal(lesson.quiz.questions.length, 3);
      for (const question of lesson.quiz.questions) { assert.equal(question.options.length, 3); assert(!Object.hasOwn(question, 'correctOptionId')); assert(!Object.hasOwn(question, 'explanation')); }
    }
  }
  for (const question of catalog.diagnostic.questions) assert(!Object.hasOwn(question, 'correctOptionId'));
  catalog.courses[0].lessons[0].title = 'Changed by a client';
  assert.notEqual(learningCatalog().courses[0].lessons[0].title, 'Changed by a client');
});

test('legacy normalization starts with no fabricated onboarding, diagnostic, courses, or practice', () => {
  for (const value of [undefined, null, [], { version: 99 }, 'invalid']) assert.deepEqual(normalizeAcademyLearning(value), createAcademyLearning());
  const state = freeze(initial());
  const dashboard = learningDashboard(state, [], NOW);
  assert.equal(dashboard.totals.completedCalls, 0); assert.equal(dashboard.totals.completedLessons, 0);
  assert.equal(dashboard.totals.completedCourses, 0); assert.equal(dashboard.totals.practiceMinutes, null);
  assert.equal(dashboard.readiness.label, 'No call evidence yet'); assert.equal(dashboard.readiness.calibrated, false);
  assert.equal(dashboard.streak.currentDays, 0); assert.equal(dashboard.duePractice.length, 0);
  assert.equal(state.academyLearning, undefined);
});

test('onboarding is an immutable preference update, validates skills and bounds, and leaves observed profile untouched', () => {
  const state = freeze(initial());
  const next = updateLearningProfile(state, profileInput, new Date(NOW));
  assert.equal(next.profile, state.profile); assert.equal(next.sessions, state.sessions); assert.equal(next.workspace, state.workspace);
  assert.deepEqual(next.academyLearning.onboarding.goals, ['discovery', 'objections']);
  assert.equal(next.academyLearning.onboarding.completedAt, NOW);
  assert.equal(state.academyLearning, undefined);
  for (const input of [null, { ...profileInput, goals: ['invented_skill'] }, { ...profileInput, goals: ['discovery', 'discovery'] }, { ...profileInput, weeklyPracticeGoal: 0 }, { ...profileInput, weeklyPracticeGoal: 15 }, { ...profileInput, role: 'x'.repeat(81) }, { ...profileInput, isOwner: true }]) assert.throws(() => updateLearningProfile(state, input, NOW), error => error instanceof AcademyLearningError && error.status === 400);
  assert.equal(learningDashboard(next, [], NOW).readiness.observedSkillCount, 0, 'Self-reported experience is not observed ability.');
});

test('diagnostic is server graded, rejects invented/missing answers, and never creates call competence', () => {
  const state = freeze(initial());
  const passed = submitDiagnostic(state, { answers: diagnostic(), percentage: 0 }, NOW);
  assert.equal(passed.result.correctCount, 10); assert.equal(passed.result.total, 10); assert.equal(passed.result.percentage, 100);
  assert.equal(passed.result.feedback.length, 10); assert(passed.result.feedback.every(item => item.correct));
  const wrong = submitDiagnostic(state, { answers: diagnostic(false), percentage: 100, passed: true }, NOW);
  assert.equal(wrong.result.correctCount, 0); assert.equal(wrong.result.skillBreakdown.length, 4);
  assert(wrong.result.recommendedCourseIds.length > 0);
  const dashboard = learningDashboard(wrong.state, [], NOW);
  assert.equal(dashboard.readiness.observedSkillCount, 0); assert.deepEqual(dashboard.recommendations.focusSkills, []);
  assert.equal(dashboard.recommendations.knowledgeFocusSkills.length, 4);
  assert.equal(dashboard.totals.completedLessons, 0);
  assert.throws(() => submitDiagnostic(state, { answers: {} }, NOW), AcademyLearningError);
  assert.throws(() => submitDiagnostic(state, { answers: { ...diagnostic(), injected: 'a' } }, NOW), AcademyLearningError);
  assert.throws(() => submitDiagnostic(state, null, NOW), AcademyLearningError);
  const repeat = submitDiagnostic(passed.state, { answers: diagnostic() }, '2026-01-11T12:00:00Z');
  assert.equal(repeat.state, passed.state); assert.equal(repeat.state.academyLearning.diagnostic.completedAt, NOW);
});

test('every lesson quiz grades its own answers, and a client cannot mark a failed attempt passed', () => {
  for (const lesson of allLessons()) {
    const good = submitQuiz(initial(), { lessonId: lesson.id, answers: quizAnswers(lesson.id) }, NOW);
    assert.equal(good.result.correctCount, 3, lesson.id); assert.equal(good.result.passed, true, lesson.id);
    assert.equal(good.result.completed, false, 'Passing a quiz alone is not reading acknowledgment.');
    const bad = submitQuiz(initial(), { lessonId: lesson.id, answers: quizAnswers(lesson.id, false), passed: true, bestCorrect: 3 }, NOW);
    assert.equal(bad.result.correctCount, 0, lesson.id); assert.equal(bad.result.passed, false, lesson.id);
    assert.equal(bad.state.academyLearning.lessonProgress[lesson.id].quizPassed, false);
  }
  assert.throws(() => submitQuiz(initial(), { lessonId: 'unknown', answers: {} }, NOW), error => error.code === 'ACADEMY_NOT_FOUND');
  assert.throws(() => submitQuiz(initial(), { lessonId: 'b2b-prepare', answers: quizAnswers('b2b-permission') }, NOW), AcademyLearningError);
  assert.throws(() => submitQuiz(initial(), null, NOW), AcademyLearningError);
});

test('completion requires reading plus quiz, works in either order, saves exercise notes, and is idempotent', () => {
  const original = freeze(initial()), lessonId = 'b2b-prepare';
  const read = completeLesson(original, { lessonId, reflection: 'Fact: emergency service is advertised. Hypothesis: some inquiries arrive after hours.' }, NOW);
  assert.equal(read.result.read, true); assert.equal(read.result.completed, false); assert.equal(read.result.quizRequired, true);
  assert.match(read.state.academyLearning.lessonProgress[lessonId].exerciseResponse.text, /Hypothesis/);
  const passed = submitQuiz(read.state, { lessonId, answers: quizAnswers(lessonId) }, '2026-01-11T12:00:00Z');
  assert.equal(passed.result.completed, true);
  const completedAt = passed.state.academyLearning.lessonProgress[lessonId].completedAt;
  const repeatedRead = completeLesson(passed.state, { lessonId }, '2026-01-12T12:00:00Z');
  assert.equal(repeatedRead.state.academyLearning.lessonProgress[lessonId].completedAt, completedAt);
  assert.equal(repeatedRead.state.academyLearning.lessonProgress[lessonId].attempts, 1);
  const repeatedQuiz = submitQuiz(passed.state, { lessonId, answers: quizAnswers(lessonId) }, '2026-01-12T12:00:00Z');
  assert.equal(repeatedQuiz.state, passed.state);
  const quizFirst = submitQuiz(initial(), { lessonId, answers: quizAnswers(lessonId) }, NOW);
  const readSecond = completeLesson(quizFirst.state, { lessonId }, '2026-01-11T12:00:00Z');
  assert.equal(readSecond.result.completed, true);
  assert.equal(readSecond.state.academyLearning.lessonProgress[lessonId].lastQuiz.result.completed, true);
  assert.deepEqual(completeLesson(readSecond.state, { lessonId }, '2026-01-12T12:00:00Z').state, readSecond.state);
  const laterWrong = submitQuiz(readSecond.state, { lessonId, answers: quizAnswers(lessonId, false) }, '2026-01-12T12:00:00Z');
  assert.equal(laterWrong.result.passed, false); assert.equal(laterWrong.result.quizPassed, true); assert.equal(laterWrong.result.completed, true);
  assert.equal(laterWrong.state.academyLearning.lessonProgress[lessonId].bestCorrect, 3);
  assert.throws(() => completeLesson(initial(), { lessonId, reflection: 'x'.repeat(4001) }, NOW), AcademyLearningError);
  assert.equal(original.academyLearning, undefined);
});

test('course progress comes from completed lessons, not profile experience or diagnostic answers', () => {
  let state = submitDiagnostic(updateLearningProfile(initial(), profileInput, NOW), { answers: diagnostic() }, NOW).state;
  for (const lesson of learningCatalog().courses[0].lessons) {
    state = completeLesson(state, { lessonId: lesson.id }, NOW).state;
    state = submitQuiz(state, { lessonId: lesson.id, answers: quizAnswers(lesson.id) }, NOW).state;
  }
  const dashboard = learningDashboard(state, [], NOW);
  assert.equal(dashboard.totals.completedLessons, 2); assert.equal(dashboard.totals.completedCourses, 1);
  assert.equal(dashboard.courseProgress[0].percent, 100); assert.equal(dashboard.courseProgress[0].completed, true);
  assert.equal(dashboard.totals.completedCalls, 0); assert.equal(dashboard.readiness.observedSkillCount, 0);
  assert(dashboard.recommendations.courseIds.every(id => id.startsWith('b2b-')));
  assert(!dashboard.recommendations.courseIds.includes('b2b-outbound'));
});

test('legacy valid calls populate real dashboard signals without changing original call/profile or inventing courses', () => {
  const calls = [call('legacy-a', '2026-01-08T10:00:00Z'), call('legacy-b', '2026-01-09T10:00:00Z')];
  const state = freeze(initial(calls));
  const before = JSON.stringify(state), dashboard = learningDashboard(state, calls, NOW);
  assert.equal(JSON.stringify(state), before); assert.equal(state.academyLearning, undefined);
  assert.equal(dashboard.totals.completedCalls, 2); assert.equal(dashboard.totals.observedCalls, 2);
  assert.equal(dashboard.readiness.observedSkillCount, 3); assert.equal(dashboard.totals.completedLessons, 0);
  assert.equal(dashboard.readiness.skills.find(item => item.skillId === 'next_step').latestStatus, 'not_observed');
  assert.equal(dashboard.streak.currentDays, 2); assert.equal(dashboard.streak.longestDays, 2);
  assert.equal(dashboard.week.completedCalls, 2); assert.equal(dashboard.week.start, '2026-01-05T00:00:00.000Z');
  assert.equal(dashboard.timeSeries.reduce((sum, item) => sum + item.completedCalls, 0), 2);
  assert.equal(dashboard.totals.practiceMinutes, null, 'Text-call elapsed time is never invented as practice duration.');
});

test('walkthroughs, unverified assessments, uncertain transcripts, unknown skills, and duplicate IDs do not inflate observed readiness', () => {
  const valid = call('real-one', '2026-01-01T10:00:00Z');
  const walkthrough = { ...call('sample', '2026-01-01T11:00:00Z'), mode: 'walkthrough' };
  const uncertain = call('uncertain', '2026-01-01T12:00:00Z'); uncertain.assessment.transcriptionConcern = true;
  const unclearTurn = call('unclear-turn', '2026-01-01T13:00:00Z'); unclearTurn.transcript[1].unclear = true;
  const invented = call('invented-evidence', '2026-01-01T14:00:00Z'); invented.assessment.skills[0].evidence[0].quote = 'Never actually said';
  const unknown = call('unknown-skill', '2026-01-01T15:00:00Z'); unknown.assessment.skills[0].skillId = 'secret-skill';
  const illustrated = call('illustrative', '2026-01-01T16:00:00Z'); illustrated.assessment.illustrative = true;
  const calls = [valid, walkthrough, uncertain, unclearTurn, invented, unknown, illustrated, clone(valid)];
  const dashboard = learningDashboard(initial(calls), calls, NOW);
  assert.equal(dashboard.totals.completedCalls, 1); assert.equal(dashboard.readiness.skills[0].observedCount, 1);
  for (const excluded of calls.slice(1, -1)) assert.equal(recordAcademyCall(initial(), excluded, NOW).academyLearning, undefined);
  const notObserved = call('not-observed', '2026-01-02T12:00:00Z', {});
  const unobserved = learningDashboard(initial([notObserved]), [notObserved], NOW);
  assert.equal(unobserved.totals.completedCalls, 1); assert.equal(unobserved.totals.observedCalls, 0);
  assert.equal(unobserved.readiness.label, 'No call evidence yet'); assert.equal(unobserved.duePractice.length, 0);
});

test('observed focus gets 1/3/7-day reviews, strong areas remain scheduled, and replay cannot duplicate completion', () => {
  const first = call('review-one', '2026-01-01T10:00:00Z');
  const state = freeze(initial([first])), saved = recordAcademyCall(state, first, NOW);
  const learning = saved.academyLearning;
  const targeted = learning.scheduledReviews.filter(item => item.skillId === 'objections');
  assert.deepEqual(targeted.map(item => item.intervalDays), [1, 3, 7]);
  assert.deepEqual(targeted.map(item => item.dueAt), ['2026-01-02T10:00:00.000Z', '2026-01-04T10:00:00.000Z', '2026-01-08T10:00:00.000Z']);
  assert(learning.scheduledReviews.some(item => item.skillId === 'opening' && item.kind === 'strength_review' && item.intervalDays === 7));
  assert.equal(recordAcademyCall(saved, first, NOW), saved);
  const due = learningDashboard(saved, [first], '2026-01-04T11:00:00Z');
  assert.equal(due.duePractice.length, 2); assert(due.duePractice.every(item => item.skillId === 'objections'));
  const second = call('review-two', '2026-01-03T10:00:00Z', { objections: 'demonstrated' });
  const reviewed = recordAcademyCall({ ...saved, sessions: [first, second] }, second, NOW);
  assert(reviewed.academyLearning.scheduledReviews.some(item => item.sourceSessionId === first.id && item.completedBySessionId === second.id));
  assert(reviewed.academyLearning.scheduledReviews.some(item => item.skillId === 'opening' && item.sourceSessionId === first.id && !item.completedAt));
  assert.equal(reviewed.profile, state.profile);
});

test('older calls reconciled later cannot replace a newer practice review schedule', () => {
  const older = call('older-call', '2026-01-01T10:00:00Z'), newer = call('newer-call', '2026-01-06T10:00:00Z');
  const recentFirst = recordAcademyCall(initial([older, newer]), newer, NOW);
  const backfilled = recordAcademyCall(recentFirst, older, NOW);
  assert(backfilled.academyLearning.scheduledReviews.filter(item => !item.completedAt && item.skillId === 'objections').every(item => item.sourceSessionId === newer.id));
});

test('difficulty uses two recent observations, respects manual control, and uncertain calls cannot lower it', () => {
  const goodA = call('good-a', '2026-01-01T10:00:00Z', { objections: 'demonstrated' });
  const goodB = call('good-b', '2026-01-02T10:00:00Z', { objections: 'demonstrated' });
  const uncertain = call('weak-but-uncertain', '2026-01-03T10:00:00Z', { objections: 'needs_practice' }); uncertain.assessment.transcriptionConcern = true;
  assert.equal(recommendDifficulty(initial(), [goodA], { focusSkill: 'objections', now: NOW }).difficulty, 'intermediate');
  assert.equal(recommendDifficulty(initial(), [goodA, goodB], { focusSkill: 'objections', now: NOW }).difficulty, 'advanced');
  assert.equal(recommendDifficulty(initial(), [goodA, goodB, uncertain], { focusSkill: 'objections', now: NOW }).difficulty, 'advanced');
  const weak = call('actual-practice-need', '2026-01-04T10:00:00Z', { objections: 'needs_practice' });
  assert.equal(recommendDifficulty(initial(), [goodA, goodB, weak], { focusSkill: 'objections', now: NOW }).difficulty, 'beginner');
  assert.equal(recommendDifficulty(initial(), [goodA, goodB, weak], { focusSkill: 'objections', manualDifficulty: 'advanced' }).source, 'manual');
  assert.throws(() => recommendDifficulty(initial(), [], { focusSkill: 'invented' }), AcademyLearningError);
  assert.throws(() => recommendDifficulty(initial(), [], { manualDifficulty: 'expert' }), AcademyLearningError);
  const dashboard = learningDashboard(initial([goodA, goodB, weak]), [goodA, goodB, weak], NOW);
  const signal = dashboard.readiness.skills.find(item => item.skillId === 'objections');
  assert.equal(signal.bestStatus, 'demonstrated'); assert.equal(signal.latestStatus, 'needs_practice'); assert.equal(signal.needsReview, true);
});

test('time-series and streaks use actual eligible dates, and voice time uses measured segments only', () => {
  const first = call('voice-a', '2026-01-08T12:02:00Z', undefined, { liveCall: { startedAt: '2026-01-08T12:00:00Z', endedAt: '2026-01-08T12:02:00Z' } });
  const second = call('text-b', '2026-01-09T12:00:00Z');
  const future = call('future', '2026-02-01T12:00:00Z');
  const dashboard = learningDashboard(initial([first, second, future]), [first, second, future], NOW);
  assert.equal(dashboard.totals.completedCalls, 2); assert.equal(dashboard.totals.practiceMinutes, 2); assert.equal(dashboard.totals.measuredVoiceCalls, 1);
  assert.equal(dashboard.timeSeries.find(item => item.date === '2026-01-08').practiceMinutes, 2);
  assert.equal(dashboard.timeSeries.find(item => item.date === '2026-01-09').practiceMinutes, null);
  assert.equal(dashboard.timeSeries.length, 28); assert.equal(dashboard.streak.currentDays, 2);
  assert.equal(learningDashboard(initial([first, second]), [first, second], '2026-01-12T12:00:00Z').streak.currentDays, 0);
});

test('lesson-linked calls store only known lesson identifiers and normalization bounds retained events', () => {
  const linked = call('lesson-call', '2026-01-09T12:00:00Z', undefined, { learningLessonId: 'b2b-prepare' });
  const saved = recordAcademyCall(initial([linked]), linked, NOW);
  assert.equal(saved.academyLearning.practiceEvents[0].lessonId, 'b2b-prepare');
  const unknown = call('unknown-lesson-call', '2026-01-09T13:00:00Z', undefined, { learningLessonId: 'attacker-lesson' });
  assert.equal(recordAcademyCall(saved, unknown, NOW).academyLearning.practiceEvents[1].lessonId, null);
  const oversized = { ...createAcademyLearning(), reviewedCallIds: Array.from({ length: 500 }, (_, index) => `call-${index}`), practiceEvents: Array.from({ length: 500 }, (_, index) => ({ id: `call-${index}`, at: NOW, skillIds: ['opening', 'invented'], lessonId: null })), lessonProgress: { invented: { completedAt: NOW, quizPassed: true }, 'b2b-prepare': { completedAt: NOW, readAt: NOW, quizPassed: true, bestCorrect: 3 } } };
  const normalized = normalizeAcademyLearning(oversized);
  assert.equal(normalized.reviewedCallIds.length, 200); assert.equal(normalized.practiceEvents.length, 200);
  assert.deepEqual(normalized.practiceEvents[0].skillIds, ['opening']);
  assert.equal(normalized.lessonProgress.invented, undefined);
  assert.equal(normalized.lessonProgress['b2b-prepare'].completedAt, null, 'A forged completion flag without a real stored quiz is not retained.');
  assert.throws(() => learningDashboard(initial(), Array(201).fill(linked), NOW), AcademyLearningError);
});

test('practice rubric waits for all four observed skills and never treats unknown as failure or false perfection', () => {
  const unobserved = call('score-unknown', '2026-01-09T12:00:00Z', {});
  assert.equal(callPracticeScore(unobserved).score, null);
  assert.equal(callPracticeScore(unobserved).observedSkills, 0);
  const partial = call('score-partial', '2026-01-09T12:00:00Z', { opening: 'demonstrated', discovery: 'demonstrated', objections: 'demonstrated' });
  assert.equal(callPracticeScore(partial).score, null);
  assert.equal(callPracticeScore(partial).observedSkills, 3);
  assert.equal(callPracticeScore(partial).totalSkills, 4);
  for (const input of [undefined, null, {}, { score: 100 }]) {
    assert.equal(callPracticeScore(input).score, null);
    assert.equal(callPracticeScore(input).observedSkills, 0);
  }
});

test('practice rubric uses the explicit equal-weight points rather than any model-provided aggregate', () => {
  const cases = [['demonstrated', 100], ['developing', 50], ['needs_practice', 0]];
  for (const [status, expected] of cases) {
    const session = call(`score-${status}`, '2026-01-09T12:00:00Z', Object.fromEntries(SKILLS.map(skill => [skill.id, status])));
    session.score = 999; session.assessment.score = expected === 100 ? 0 : 100;
    const actual = callPracticeScore(freeze(session));
    assert.equal(actual.score, expected);
    assert.equal(actual.observedSkills, 4);
    assert.match(actual.method, /total points \/ 8/);
    assert.equal(actual.notice, 'Prototype practice rubric, not a revenue forecast.');
  }
  const mixed = call('score-rounding', '2026-01-09T12:00:00Z', { opening: 'demonstrated', discovery: 'developing', objections: 'needs_practice', next_step: 'needs_practice' });
  assert.equal(callPracticeScore(mixed).score, 38);
});

test('sample, uncertain, incomplete, duplicate-skill, and forged-evidence calls cannot emit a practice score', () => {
  const base = call('score-good', '2026-01-09T12:00:00Z', Object.fromEntries(SKILLS.map(skill => [skill.id, 'demonstrated'])));
  const variations = [
    session => { session.mode = 'walkthrough'; },
    session => { session.status = 'practice'; },
    session => { session.assessment.illustrative = true; },
    session => { session.assessment.transcriptionConcern = true; },
    session => { session.transcriptionUncertain = true; },
    session => { session.transcript[1].unclear = true; },
    session => { session.assessment.skills[0].evidence[0].quote = 'Fabricated words'; },
    session => { session.assessment.skills[0].skillId = 'discovery'; },
    session => { session.assessment.skills[0].skillId = 'unknown'; },
  ];
  for (const vary of variations) {
    const session = clone(base); vary(session);
    assert.equal(callPracticeScore(session).score, null);
    assert.equal(callPracticeScore(session).observedSkills, 0);
    assert.equal(learningDashboard(initial([session]), [session], NOW).practiceScoreTrend.length, 0);
  }
});

test('dashboard rubric combines latest usable evidence per skill, reports its limited basis, and keeps a per-call trend', () => {
  const first = call('score-early', '2026-01-08T12:00:00Z', { opening: 'demonstrated', discovery: 'developing' });
  const second = call('score-later', '2026-01-09T12:00:00Z', { objections: 'needs_practice', next_step: 'developing' });
  const uncertain = call('score-ignore-latest', '2026-01-10T11:00:00Z', Object.fromEntries(SKILLS.map(skill => [skill.id, 'demonstrated'])));
  uncertain.assessment.transcriptionConcern = true;
  const sessions = [second, uncertain, first, clone(second)], state = freeze(initial(sessions)), before = JSON.stringify(state);
  const result = learningDashboard(state, sessions, NOW);
  assert.equal(result.practiceScore.score, 50);
  assert.equal(result.practiceScore.observedSkills, 4);
  assert.equal(result.practiceScore.evidenceLevel, 'limited');
  assert.match(result.practiceScore.basis, /Latest usable observation/);
  assert.deepEqual(result.practiceScoreTrend, [
    { sessionId: first.id, date: '2026-01-08T12:00:00.000Z', score: null, observedSkills: 2, totalSkills: 4 },
    { sessionId: second.id, date: '2026-01-09T12:00:00.000Z', score: null, observedSkills: 2, totalSkills: 4 },
  ]);
  assert.equal(JSON.stringify(state), before);
  assert.equal(state.academyLearning, undefined, 'Legacy calls are calculated without storing an invented score or rewriting their profile.');
  const recent = call('score-recent', '2026-01-10T11:30:00Z', Object.fromEntries(SKILLS.map(skill => [skill.id, 'developing'])));
  const forming = learningDashboard(initial([first, second, recent]), [first, second, recent], NOW);
  assert.equal(forming.practiceScore.evidenceLevel, 'forming');
  assert.equal(forming.practiceScore.score, 50);
  assert.equal(forming.practiceScoreTrend.at(-1).score, 50);
  assert(!['validated', 'mastered'].includes(forming.practiceScore.evidenceLevel));
});

test('onboarding, quizzes, confidence, revenue, and forged stored-score fields never increase the practice rubric', () => {
  const lessonId = 'b2b-prepare';
  let state = submitDiagnostic(updateLearningProfile(initial(), profileInput, NOW), { answers: diagnostic() }, NOW).state;
  state = completeLesson(state, { lessonId }, NOW).state;
  state = submitQuiz(state, { lessonId, answers: quizAnswers(lessonId) }, NOW).state;
  state = { ...state, practiceScore: 100, academyLibrary: { progressEntries: [{ confidence: 10, revenue: 100000 }] } };
  const noCalls = learningDashboard(freeze(state), [], NOW);
  assert.equal(noCalls.practiceScore.score, null);
  assert.equal(noCalls.practiceScore.observedSkills, 0);
  assert.deepEqual(noCalls.practiceScoreTrend, []);
  const weak = call('score-observed-weak', '2026-01-09T12:00:00Z', Object.fromEntries(SKILLS.map(skill => [skill.id, 'needs_practice'])));
  assert.equal(learningDashboard(state, [weak], NOW).practiceScore.score, 0);
});

function clone(value) { return structuredClone(value); }
