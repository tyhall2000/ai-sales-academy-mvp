import test from 'node:test';
import assert from 'node:assert/strict';
import * as library from '../academy-library.mjs';
import { createAcademyApi } from '../academy-api.mjs';

const NOW = '2026-11-10T12:00:00.000Z';
const scenario = extra => ({ title: 'Plumber cold call', market: 'b2b', callType: 'cold', context: { offer: 'A fictional website service.', buyer: 'A fictional plumbing business owner.', objective: 'Ask for a discovery meeting.' }, buyerSettings: { attitude: 'skeptical', difficulty: 'intermediate', background: 'Runs a small crew.' }, ...extra });
const empty = () => ({ academyLibrary: library.createAcademyLibrary(), sessions: [] });
const rejects = (fn, status, code) => assert.throws(fn, error => error.status === status && error.code === code);

test('folders organise scenarios and objections, enforce unique names, and unlink on deletion without deleting items', () => {
  let state = empty();
  let saved = library.saveLibraryItem(state, 'folders', { name: 'Outbound team', description: 'Cold call drills.' }, NOW); state = saved.state;
  const folder = saved.result;
  assert.equal(folder.name, 'Outbound team');
  rejects(() => library.saveLibraryItem(state, 'folders', { name: 'outbound TEAM' }, NOW), 409, 'ACADEMY_FOLDER_EXISTS');
  rejects(() => library.saveLibraryItem(state, 'folders', { name: '' }, NOW), 400, 'ACADEMY_INVALID_INPUT');

  saved = library.saveScenario(state, scenario({ folderId: folder.id }), NOW); state = saved.state;
  const filed = saved.result;
  assert.equal(filed.folderId, folder.id);
  saved = library.saveLibraryItem(state, 'objections', { title: 'Already have someone', statement: 'We already have someone who does that.', responses: [{ label: 'Ask', text: 'What happens after hours?' }], folderId: folder.id }, NOW); state = saved.state;
  assert.equal(saved.result.folderId, folder.id);
  rejects(() => library.saveScenario(state, scenario({ title: 'Other', folderId: 'missing-folder' }), NOW), 404, 'ACADEMY_ITEM_NOT_FOUND');

  // Renaming keeps the same folder and its contents.
  saved = library.saveLibraryItem(state, 'folders', { id: folder.id, name: 'Outbound' }, NOW); state = saved.state;
  assert.equal(saved.result.id, folder.id);
  assert.equal(state.academyLibrary.folders.length, 1);

  // Moving out of a folder is an explicit null.
  saved = library.saveScenario(state, { id: filed.id, folderId: null }, NOW);
  assert.equal(saved.result.folderId, undefined);

  state = library.deleteLibraryItem(state, 'folders', folder.id).state;
  assert.equal(state.academyLibrary.folders.length, 0);
  assert.equal(state.academyLibrary.scenarios.length, 1);
  assert.equal(state.academyLibrary.objections.length, 1);
  assert.equal(state.academyLibrary.scenarios[0].folderId, undefined);
  assert.equal(state.academyLibrary.objections[0].folderId, undefined);
});

test('libraries saved before folders existed still load, and a dangling folder reference is dropped', () => {
  const legacy = { version: 2, scenarios: [{ id: 'legacy-1', createdAt: NOW, updatedAt: NOW, ...scenario({}) }, { id: 'legacy-2', createdAt: NOW, updatedAt: NOW, ...scenario({ title: 'Dangling', folderId: 'gone' }) }] };
  const normalized = library.normalizeAcademyLibrary(legacy);
  assert.deepEqual(normalized.folders, []);
  assert.equal(normalized.scenarios.length, 2);
  assert.deepEqual(normalized.scenarios[0].tags, []);
  assert.equal(normalized.scenarios[0].brief.priorities, '');
  assert.equal(normalized.scenarios[1].folderId, undefined);
  // Practice from a legacy scenario is unchanged: the background is exactly what was saved.
  assert.equal(library.scenarioForPractice({ academyLibrary: legacy, sessions: [] }, 'legacy-1').buyerSettings.background, 'Runs a small crew.');
});

test('the structured brief reaches the buyer only through the bounded background, and seller-only notes are never sent', () => {
  let state = empty();
  let saved = library.saveLibraryItem(state, 'objections', { title: 'Has a vendor', statement: 'We already have someone who does that.', responses: [{ label: 'Ask', text: 'What happens after hours?' }] }, NOW); state = saved.state;
  const objection = saved.result;
  saved = library.saveScenario(state, scenario({ tags: ['Cold', 'cold', 'Trades'], objectionIds: [objection.id], brief: { priorities: 'Keeping the crew booked.', currentSolution: 'A nephew maintains the site.', concerns: 'Was burned by an agency.', successCriteria: 'Meeting booked.', prepNotes: 'Wear headphones.' } }), NOW); state = saved.state;
  assert.deepEqual(saved.result.tags, ['cold', 'trades']);
  const practice = library.scenarioForPractice(state, saved.result.id);
  const background = practice.buyerSettings.background;
  assert.match(background, /^Runs a small crew\./);
  assert.match(background, /Buyer priorities: Keeping the crew booked\./);
  assert.match(background, /What the buyer uses today: A nephew maintains the site\./);
  assert.match(background, /Likely pushback: Was burned by an agency\./);
  assert.match(background, /The buyer may say: We already have someone who does that\./);
  assert.doesNotMatch(background, /Wear headphones|Meeting booked/);
  assert.ok(background.length <= library.BUYER_BACKGROUND_LIMIT);
  assert.equal(practice.brief, undefined);
  // The stored record keeps the seller's own background untouched.
  assert.equal(state.academyLibrary.scenarios[0].buyerSettings.background, 'Runs a small crew.');
});

test('an over-long brief is rejected on save, and long linked objections are left out rather than truncated', () => {
  let state = empty();
  rejects(() => library.saveScenario(state, scenario({ buyerSettings: { attitude: 'neutral', difficulty: 'intermediate', background: 'b'.repeat(1100) }, brief: { priorities: 'p'.repeat(300) } }), NOW), 400, 'ACADEMY_BRIEF_TOO_LONG');
  rejects(() => library.saveScenario(state, scenario({ tags: Array.from({ length: 9 }, (_, i) => `t${i}`) }), NOW), 400, 'ACADEMY_INVALID_INPUT');
  let saved = library.saveLibraryItem(state, 'objections', { title: 'Long', statement: 'x'.repeat(900), responses: [] }, NOW); state = saved.state;
  const long = saved.result;
  saved = library.saveLibraryItem(state, 'objections', { title: 'Longer', statement: 'y'.repeat(900), responses: [] }, NOW); state = saved.state;
  saved = library.saveScenario(state, scenario({ objectionIds: [long.id, saved.result.id] }), NOW); state = saved.state;
  const background = library.scenarioForPractice(state, saved.result.id).buyerSettings.background;
  assert.ok(background.length <= library.BUYER_BACKGROUND_LIMIT);
  assert.match(background, /x{900}/);
  assert.doesNotMatch(background, /y{10}/);
});

test('folder routes require authoring access on the server and never reach the library for a learner', async () => {
  let state = { ...empty(), academyOperations: [] }, permitted = true, checks = 0;
  const api = createAcademyApi({ getState: () => state, setState: value => { state = value; }, persist: async () => {}, providerCall: async () => ({ data: {} }), createSession: () => null, publicSession: value => value, nextExercise: () => null, locked: async (_area, _id, fn) => fn(), authorizeAuthoring: async () => { checks++; if (!permitted) throw Object.assign(new Error('Team members practice assigned scenarios.'), { status: 403, code: 'WORKSPACE_AUTHOR_REQUIRED' }); } });
  const created = await api.handle({ pathname: '/api/academy/folders', method: 'POST', body: { name: 'Discovery drills' } });
  assert.equal(created.status, 200);
  assert.equal(state.academyLibrary.folders.length, 1);
  assert.ok(checks >= 1);
  permitted = false;
  await assert.rejects(api.handle({ pathname: '/api/academy/folders', method: 'POST', body: { name: 'Learner folder' } }), error => error.status === 403 && error.code === 'WORKSPACE_AUTHOR_REQUIRED');
  await assert.rejects(api.handle({ pathname: `/api/academy/folders/${state.academyLibrary.folders[0].id}`, method: 'DELETE' }), error => error.status === 403);
  assert.equal(state.academyLibrary.folders.length, 1);
  assert.equal(state.academyLibrary.folders[0].name, 'Discovery drills');
});
