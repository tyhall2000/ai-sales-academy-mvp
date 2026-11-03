import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { learningCatalog, createAcademyLearning, learningDashboard } from '../academy-learning.mjs';

const source = await readFile(new URL('../public/academy-learning.js', import.meta.url), 'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));
function snapshot() {
  const q = { id: 'q-one', prompt: 'What should you ask?', options: [{ id: 'a', label: 'A useful question' }, { id: 'b', label: 'An unsupported promise' }] };
  return {
    learning: { onboarding: { market: 'b2b', role: 'founder', industry: '', experience: 'some', goals: ['discovery'], weeklyPracticeGoal: 3 }, diagnostic: null, lessonProgress: {} },
    catalog: { skills: [{ id: 'discovery', label: 'Discovery' }], profileOptions: { markets: [{ id: 'b2b', label: 'B2B' }], roles: [{ id: 'founder', label: 'Founder' }], experiences: [{ id: 'some', label: 'Some experience' }] }, diagnostic: { title: 'Knowledge check', questions: [q] }, courses: [{ id: 'course-one', title: 'Working course', market: 'b2b', lessons: [{ id: 'lesson-one', title: 'Ask useful questions', body: ['A lesson.'], example: {}, exercise: { prompt: 'Try an opening', checklist: [] }, quiz: { requiredCorrect: 1, questions: [q] } }] }] },
    dashboard: { totals: {}, week: {}, recommendations: {} }, library: { scenarios: [], references: [], progressEntries: [] }, progress: {}, bookmarks: []
  };
}
function harness(initial = snapshot()) {
  const elements = new Map(), requests = [], state = { view: 'learning', booted: false, academy: initial, sessions: [], settings: { keyConfigured: true } };
  class Element {
    constructor(id = '') { this.id = id; this.attributes = {}; this.dataset = {}; this.listeners = {}; this.hidden = false; this.value = ''; this.checked = false; this.isConnected = true; this.inner = ''; this.children = []; }
    set innerHTML(value) {
      for (const child of this.children) if (elements.get(child.id) === child) elements.delete(child.id);
      this.inner = value; this.children = [];
      for (const match of value.matchAll(/<(input|textarea|select|button|section)[^>]*\bid="([^"]+)"[^>]*>/g)) { const child = new Element(match[2]); child.tagName = match[1]; const type = match[0].match(/\btype="([^"]+)"/); child.type = type?.[1]; this.children.push(child); elements.set(child.id, child); }
    }
    get innerHTML() { return this.inner; }
    addEventListener(name, fn) { this.listeners[name] = fn; }
    setAttribute(key, value) { this.attributes[key] = value; }
    getAttribute(key) { return this.attributes[key]; }
    contains() { return true; }
    querySelectorAll() { return this.children.filter(c => ['input', 'textarea', 'select'].includes(c.tagName)); }
    querySelector() { return this.submitButton || null; }
    focus() {}
  }
  for (const id of ['learning-view', 'al-tabs', 'al-panels', 'al-status', 'al-error', 'al-refresh', 'learning-center-nav']) elements.set(id, new Element(id));
  const document = { getElementById: id => elements.get(id) || null };
  let response = initial, idSequence = 0;
  const core = { getState: () => state, escapeHTML: value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])), addViews() {}, rememberDraft() {}, showView(name) { state.view = name; }, requestId: () => `synthetic-ui-request-${++idSequence}`, openSettings() {}, updateEnvelope() {}, renderFeedback() {}, renderSession() {}, async api(path, options) { requests.push({ path, options }); if (response instanceof Error) throw response; return response; } };
  class FormDataFake { constructor(form) { this.values = form.values; } get(name) { const value = this.values[name]; return Array.isArray(value) ? value[0] : value ?? null; } getAll(name) { const value = this.values[name]; return Array.isArray(value) ? value : value == null ? [] : [value]; } }
  const window = { AcademyCore: core, confirm: () => true };
  vm.runInNewContext(source, { window, document, URL, Date, FormData: FormDataFake });
  window.AcademyLearning.onBootstrap(initial);
  const element = id => elements.get(id);
  async function submit(id, values, dataset = {}) {
    const form = new Element(id); form.values = values; form.dataset = dataset; form.closest = () => form; form.reportValidity = () => true; form.elements = { permissionConfirmed: { checked: values.permissionConfirmed === true }, approvedForPractice: { checked: values.approvedForPractice === true } }; form.submitButton = new Element();
    element('learning-view').listeners.submit({ target: form, preventDefault() {} }); await flush();
  }
  return { window, state, requests, element, submit, chooseCourse: async id => { await element('learning-view').listeners.change({ target: { id: 'al-course-picker', value: id } }); await flush(); }, respond: value => { response = value; } };
}

test('learning center separates its seven panels and escapes reference content and unsafe links', async () => {
  const initial = snapshot(); initial.library.references = [{ id: 'r', title: '<img src=x onerror=alert(1)>', notes: '<script>steal()</script>', sourceType: 'own_playbook', sourceURL: 'javascript:alert(1)', tags: ['<iframe>'] }];
  const page = harness(initial); await page.window.AcademyLearning.open('library');
  const html = page.element('al-panel-library').innerHTML;
  assert.match(html, /&lt;img/); assert.match(html, /&lt;script&gt;/); assert.doesNotMatch(html, /<img|<script|href="javascript:/);
  assert.equal(page.element('al-panel-library').hidden, false); assert.equal(page.element('al-panel-courses').hidden, true);
  assert.match(page.element('al-tabs').innerHTML, /Feedback/); assert.equal(page.requests.length, 0, 'bootstrap snapshot avoids a second startup request');
});

test('profile form sends only learning context and rejects empty skill goals', async () => {
  const page = harness(); await page.window.AcademyLearning.open('profile');
  const values = { market: 'b2b', role: 'founder', industry: 'Fictional services', experience: 'some', goals: [], weeklyPracticeGoal: '4' };
  await page.submit('al-profile-form', values); assert.equal(page.requests.length, 0); assert.match(page.element('al-error').textContent, /at least one/);
  await page.submit('al-profile-form', { ...values, goals: ['discovery'] });
  assert.equal(page.requests[0].path, '/api/academy/profile'); assert.equal(page.requests[0].options.method, 'PUT');
  assert.equal(page.requests[0].options.body.weeklyPracticeGoal, 4); assert.deepEqual(Array.from(page.requests[0].options.body.goals), ['discovery']);
  assert.equal(Object.hasOwn(page.requests[0].options.body, 'userId'), false);
});

test('knowledge answers are submitted for server grading and explanations appear only after a saved result', async () => {
  const page = harness(); await page.window.AcademyLearning.open('assessment');
  assert.doesNotMatch(page.element('al-panel-assessment').innerHTML, /Knowledge check results|correctOptionId/);
  const updated = snapshot(); updated.learning.diagnostic = { answers: { 'q-one': 'b' }, result: { correctCount: 0, total: 1, feedback: [{ questionId: 'q-one', selectedOptionId: 'b', correctOptionId: 'a', correct: false, explanation: 'Ask about the buyer first.' }] } };
  page.respond(updated); await page.submit('al-diagnostic-form', { 'q-one': 'b' });
  assert.equal(page.requests[0].path, '/api/academy/diagnostic'); assert.equal(page.requests[0].options.body.answers['q-one'], 'b');
  assert.match(page.element('al-panel-assessment').innerHTML, /Ask about the buyer first/);
});

test('reference approval requires permission and never requests the source website', async () => {
  const page = harness(); await page.window.AcademyLearning.open('library');
  const values = { title: 'Working notes', sourceType: 'public_reference', sourceURL: 'https://example.invalid/source', notes: 'My own summary.', tags: 'opening, discovery', permissionConfirmed: false, approvedForPractice: true };
  await page.submit('al-reference-form', values); assert.equal(page.requests.length, 0); assert.match(page.element('al-error').textContent, /permission/);
  await page.submit('al-reference-form', { ...values, permissionConfirmed: true });
  assert.equal(page.requests.length, 1); assert.equal(page.requests[0].path, '/api/academy/references');
  assert.deepEqual(Array.from(page.requests[0].options.body.tags), ['opening', 'discovery']); assert.equal(page.requests[0].options.body.permissionConfirmed, true);
});

test('lesson exercise reflects saved notes and sends reflection without claiming graded call skill', async () => {
  const initial = snapshot(); initial.learning.lessonProgress['lesson-one'] = { exerciseResponse: { text: 'A fictional opening I tried.' } };
  const page = harness(initial); await page.window.AcademyLearning.open('courses');
  assert.match(page.element('al-panel-courses').innerHTML, /A fictional opening I tried/); assert.match(page.element('al-panel-courses').innerHTML, /reflection, not graded proof/);
  await page.submit('al-complete-form', { reflection: 'My revised fictional opening.' }, { lessonId: 'lesson-one' });
  assert.equal(page.requests[0].path, '/api/academy/lessons/lesson-one/complete'); assert.equal(page.requests[0].options.body.reflection, 'My revised fictional opening.');
});


test('retrying an uncertain generated scenario reuses its request while a later deliberate generation gets a new one', async () => {
  const page = harness(); await page.window.AcademyLearning.open('scenarios');
  const values = { brief: 'A fictional owner concerned about switching providers.', market: 'b2b', focusSkill: 'discovery' };
  page.respond(new Error('Temporary connection interruption.')); await page.submit('al-generate-form', values);
  const first = page.requests[0].options.body;
  assert.equal(first.buyerSettings.background, values.brief, 'the requested situation must reach the actual generation context');
  page.respond(snapshot()); await page.submit('al-generate-form', values);
  assert.equal(page.requests[1].options.body.requestId, first.requestId, 'retry must reuse the server receipt instead of spending again');
  await page.submit('al-generate-form', values);
  assert.notEqual(page.requests[2].options.body.requestId, first.requestId, 'a successful generation clears its receipt for a new deliberate action');
});

test('resubmitting unchanged quiz choices does not create another attempt', async () => {
  const initial = snapshot(); initial.learning.lessonProgress['lesson-one'] = { lastQuiz: { answers: { 'q-one': 'a' }, result: { correctCount: 1, total: 1, passed: true, feedback: [] } } };
  const page = harness(initial); await page.window.AcademyLearning.open('courses');
  await page.submit('al-quiz-form', { 'q-one': 'a' }, { lessonId: 'lesson-one' });
  assert.equal(page.requests.length, 0); assert.match(page.element('al-status').textContent, /already saved/);
  await page.submit('al-quiz-form', { 'q-one': 'b' }, { lessonId: 'lesson-one' }); assert.equal(page.requests.length, 1);
});


test('the real course catalog and dashboard render in every learning section without exposing pre-submission answer keys', async () => {
  const initial = snapshot(); initial.learning = createAcademyLearning(); initial.catalog = learningCatalog(); initial.dashboard = learningDashboard({ academyLearning: initial.learning, sessions: [] }, [], '2026-11-02T12:00:00Z');
  const page = harness(initial);
  for (const name of ['profile', 'assessment', 'courses', 'scenarios', 'library', 'progress', 'feedback']) {
    await page.window.AcademyLearning.open(name);
    assert.ok(page.element(`al-panel-${name}`).innerHTML.length > 100, `${name} renders a functional section`);
    assert.equal(page.element(`al-panel-${name}`).hidden, false);
  }
  await page.window.AcademyLearning.open('assessment'); assert.doesNotMatch(page.element('al-panel-assessment').innerHTML, /correctOptionId|Knowledge check results/);
  await page.window.AcademyLearning.open('courses'); assert.match(page.element('al-panel-courses').innerHTML, /Save notes and mark as read|Submit lesson quiz/);
});


test('compact course picker groups B2B/B2C and selects the first incomplete lesson without jumping after a quiz', async () => {
  const initial = snapshot(), first = initial.catalog.courses[0].lessons[0];
  const second = { ...first, id: 'lesson-two', title: 'Second focused lesson' };
  initial.catalog.courses[0].lessons.push(second);
  initial.catalog.courses.push({ id: 'consumer-course', title: 'Consumer conversations', market: 'b2c', lessons: [{ ...first, id: 'consumer-lesson', title: 'Consumer lesson' }] });
  initial.learning.lessonProgress['lesson-one'] = { readAt: '2026-11-01T12:00:00Z', completedAt: '2026-11-01T12:00:00Z', quizPassed: true };
  const page = harness(initial); await page.window.AcademyLearning.open('courses');
  let html = page.element('al-panel-courses').innerHTML;
  assert.match(html, /id="al-course-picker"/); assert.match(html, /optgroup label="B2B/); assert.match(html, /optgroup label="B2C/);
  assert.match(html, /al-lesson-body"><h3>Second focused lesson/);
  const graded = structuredClone(initial); graded.learning.lessonProgress['lesson-two'] = { readAt: '2026-11-02T12:00:00Z', completedAt: '2026-11-02T12:00:00Z', quizPassed: true, lastQuiz: { answers: { 'q-one': 'a' }, result: { correctCount: 1, total: 1, passed: true, feedback: [{ questionId: 'q-one', correct: true, explanation: 'Your submitted result remains available.' }] } } };
  page.respond(graded); await page.submit('al-quiz-form', { 'q-one': 'a' }, { lessonId: 'lesson-two' });
  html = page.element('al-panel-courses').innerHTML; assert.match(html, /al-lesson-body"><h3>Second focused lesson/); assert.match(html, /Your submitted result remains available/);
  await page.chooseCourse('consumer-course'); html = page.element('al-panel-courses').innerHTML;
  assert.match(html, /option value="consumer-course" selected/); assert.match(html, /al-lesson-body"><h3>Consumer lesson/);
});


test('switching compact courses preserves each lesson’s unsaved reflection in page memory', async () => {
  const initial = snapshot(), first = initial.catalog.courses[0].lessons[0];
  initial.catalog.courses.push({ id: 'consumer-course', title: 'Consumer conversations', market: 'b2c', lessons: [{ ...first, id: 'consumer-lesson', title: 'Consumer lesson' }] });
  const page = harness(initial); await page.window.AcademyLearning.open('courses');
  page.element('al-lesson-reflection-lesson-one').value = 'My unsaved fictional business example.'; page.element('learning-view').listeners.input({});
  await page.chooseCourse('consumer-course'); page.element('al-lesson-reflection-consumer-lesson').value = 'A different fictional household example.'; page.element('learning-view').listeners.input({});
  await page.chooseCourse('course-one'); assert.equal(page.element('al-lesson-reflection-lesson-one').value, 'My unsaved fictional business example.');
  await page.chooseCourse('consumer-course'); assert.equal(page.element('al-lesson-reflection-consumer-lesson').value, 'A different fictional household example.');
});
