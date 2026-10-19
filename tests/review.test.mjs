import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../public/review.js', import.meta.url), 'utf8');
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const skills = ['opening', 'discovery', 'objections', 'next_step'].map(id => ({ id, label: id === 'next_step' ? 'Next step' : id }));
function fixture() {
  return {
    id: 'review-demo', mode: 'live', stage: 'baseline',
    transcript: [
      { id: 'buyer-1', role: 'buyer', text: 'I am busy. We already have an agency.' },
      { id: 'learner-1', role: 'learner', text: 'I understand. What is working well with your current agency?' },
      { id: 'buyer-2', role: 'buyer', text: 'The agency is okay, but we miss calls on weekends.' },
      { id: 'learner-2', role: 'learner', text: 'Could we compare how those weekend calls are handled?' },
    ],
    assessment: {
      summary: 'You explored the existing relationship.', nextAction: 'Ask about the effect of missed calls.', prioritySkillId: 'discovery', transcriptionConcern: false,
      skills: skills.map(skill => ({ skillId: skill.id, status: skill.id === 'discovery' ? 'developing' : 'not_observed', rationale: 'This call provides limited evidence.', evidence: skill.id === 'discovery' ? [{ turnId: 'learner-1', quote: 'What is working well with your current agency?' }] : [] })),
      objectionsAvailable: true,
      objections: [{ buyerTurnId: 'buyer-1', buyerQuote: 'We already have an agency.', learnerTurnId: 'learner-1', learnerQuote: 'What is working well with your current agency?', coaching: 'Explore the current setup before presenting your alternative.' }],
    },
  };
}

function node(overrides = {}) {
  const listeners = new Map();
  const classes = new Set();
  return {
    hidden: false, value: '', textContent: '', innerHTML: '', dataset: {}, focused: false, scrolled: false,
    classList: { add: value => classes.add(value), remove: value => classes.delete(value), contains: value => classes.has(value) },
    addEventListener(name, callback) { listeners.set(name, callback); },
    dispatch(name, event = {}) { listeners.get(name)?.(event); },
    setAttribute(name, value) { this[name] = value; },
    focus() { this.focused = true; }, scrollIntoView() { this.scrolled = true; },
    ...overrides,
  };
}

function harness(session = fixture()) {
  const search = node(), clear = node(), status = node(), timeline = node(), noResults = node(), intro = node();
  const tabs = ['coaching', 'objections'].map(name => node({ dataset: { reviewTab: name } }));
  const panels = { coaching: node(), objections: node({ hidden: true }) };
  const turnElements = session.transcript.map(turn => {
    const words = node({ textContent: turn.text });
    const indicator = node({ hidden: true });
    return node({ querySelector: selector => selector === '.review-turn-words' ? words : indicator, words, indicator });
  });
  const selectors = {
    '#review-transcript-search': search, '#review-clear-search': clear, '#review-transcript-status': status,
    '#review-timeline': timeline, '#review-no-search-results': noResults,
    '#review-panel-coaching': panels.coaching, '#review-panel-objections': panels.objections,
    ...Object.fromEntries(turnElements.map((element, index) => [`#review-turn-${index + 1}`, element])),
  };
  const container = node({ querySelector: selector => selectors[selector], querySelectorAll: () => tabs });
  const state = { session, skills, sessions: [session], nextExercise: { focusSkillId: 'discovery', lessonId: 'lesson-1', stage: 'practice' } };
  let voiceHooks = 0, openedLab = 0;
  const window = {
    AcademyCore: { getState: () => state, escapeHTML, skillName: id => skills.find(skill => skill.id === id)?.label || id },
    AcademyFeatures: { onFeedback: () => voiceHooks++, open: name => { if (name === 'objections') openedLab++; } },
    matchMedia: () => ({ matches: true }),
  };
  vm.runInNewContext(source, { window, document: { querySelector: selector => selector === '#feedback-content' ? container : intro } });
  const click = target => container.onclick({ target: { closest: selector => {
    if (selector === '[data-review-turn]' && target.turnId) return { dataset: { reviewTurn: target.turnId, reviewQuote: target.quote } };
    if (selector === '[data-review-tab]' && target.tab) return tabs.find(tab => tab.dataset.reviewTab === target.tab);
    if (selector === '[data-review-open-objections]' && target.lab) return {};
    return null;
  } } });
  return { review: window.AcademyReview, container, search, clear, status, noResults, turnElements, tabs, panels, click, state,
    get voiceHooks() { return voiceHooks; }, get openedLab() { return openedLab; } };
}

test('review only links exact quotes to the named real speaker turn', () => {
  const { review } = harness();
  const session = fixture();
  const normal = review.buildModel(session, skills);
  assert.equal(normal.cards.find(item => item.skillId === 'discovery').evidence[0].link.index, 1);
  assert.equal(normal.objections[0].buyerLink.index, 0);
  assert.equal(normal.objections[0].learnerLink.index, 1);
  session.assessment.skills[1].evidence = [{ turnId: 'buyer-1', quote: 'We already have an agency.' }, { turnId: 'learner-1', quote: 'invented words' }];
  session.assessment.objections[0].buyerTurnId = 'learner-1';
  const mismatched = review.buildModel(session, skills);
  assert.ok(mismatched.cards[1].evidence.every(item => item.link === null));
  assert.equal(mismatched.objections[0].buyerLink, null);
  session.transcript.push({ ...session.transcript[1] });
  assert.equal(review.buildModel(session, skills).objections[0].learnerLink, null, 'Ambiguous duplicate IDs cannot become navigation links.');
});

test('old, empty, and deferred objection assessments remain distinct', () => {
  const old = fixture(); delete old.assessment.objections; delete old.assessment.objectionsAvailable;
  const app = harness(old); app.review.render();
  assert.match(app.container.innerHTML, /Objection breakdown unavailable for this older call/);
  assert.doesNotMatch(app.container.innerHTML, /No buyer objections were identified/);
  old.assessment.objections = []; old.assessment.objectionsAvailable = false;
  app.review.render(); assert.match(app.container.innerHTML, /unavailable for this older call/);
  old.assessment.objectionsAvailable = true;
  app.review.render(); assert.match(app.container.innerHTML, /No buyer objections were identified/);
  old.assessment.transcriptionConcern = true;
  app.review.render(); assert.match(app.container.innerHTML, /Objection review is deferred/);
  assert.doesNotMatch(app.container.innerHTML, /No buyer objections were identified/);
});

test('search followed by an evidence jump reveals and highlights the actual transcript turn', () => {
  const app = harness(); app.review.render();
  app.search.value = 'weekends'; app.search.dispatch('input');
  assert.equal(app.turnElements[0].hidden, true);
  assert.equal(app.turnElements[2].hidden, false);
  app.click({ turnId: 'learner-1', quote: 'What is working well with your current agency?' });
  assert.equal(app.search.value, '');
  assert.equal(app.turnElements[1].hidden, false);
  assert.equal(app.turnElements[1].focused, true);
  assert.equal(app.turnElements[1].scrolled, true);
  assert.match(app.turnElements[1].words.innerHTML, /<mark>What is working well with your current agency\?<\/mark>/);
  assert.match(app.status.textContent, /Search cleared/);
  assert.equal(app.turnElements[1].classList.contains('review-turn-selected'), true);
  app.click({ turnId: 'buyer-1', quote: 'We already have an agency.' });
  assert.equal(app.turnElements[1].classList.contains('review-turn-selected'), false);
  assert.equal(app.turnElements[0].classList.contains('review-turn-selected'), true);
  assert.equal(app.turnElements[1].words.textContent, fixture().transcript[1].text);
});

test('review exposes accessible tabs, exact evidence, and the existing learning and voice actions', () => {
  const app = harness(); assert.equal(app.review.render(), true);
  app.click({ tab: 'objections' });
  assert.equal(app.panels.coaching.hidden, true); assert.equal(app.panels.objections.hidden, false);
  assert.equal(app.tabs[1]['aria-selected'], 'true'); assert.equal(app.tabs[1].tabIndex, 0);
  const event = { key: 'Home', preventDefault() {}, target: { closest: () => app.tabs[1] } };
  app.container.onkeydown(event);
  assert.equal(app.panels.coaching.hidden, false); assert.equal(app.tabs[0].focused, true);
  assert.match(app.container.innerHTML, /data-action="show-plan"/);
  assert.match(app.container.innerHTML, /class="feedback-actions review-actions"/);
  assert.match(app.container.innerHTML, /data-action="history"/);
  assert.match(app.container.innerHTML, /data-action="new-practice"/);
  assert.equal(app.voiceHooks, 1);
  assert.equal((app.container.innerHTML.match(/class="review-skill"/g) || []).length, 4);
});

test('sample and untrusted content are presented honestly without executable markup or invented replay', () => {
  const session = fixture(); session.mode = 'walkthrough';
  session.transcript[0].text = '<img src=x onerror=alert(1)> We already have an agency.';
  session.assessment.summary = '<script>alert(1)</script>';
  const app = harness(session); app.review.render();
  assert.match(app.container.innerHTML, /SAMPLE WALKTHROUGH/);
  assert.match(app.container.innerHTML, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(app.container.innerHTML, /<script>|<img /);
  assert.match(app.container.innerHTML, /Audio recordings are not stored/);
  assert.doesNotMatch(app.container.innerHTML, /Replay audio|00:0/);
  app.click({ turnId: 'buyer-1', quote: '<img src=x onerror=alert(1)>' });
  assert.match(app.turnElements[0].words.innerHTML, /<mark>&lt;img /);
  assert.doesNotMatch(app.turnElements[0].words.innerHTML, /<img /);
});
