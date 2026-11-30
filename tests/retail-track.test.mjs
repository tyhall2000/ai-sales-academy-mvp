import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createAppServer } from '../server.mjs';
import * as learning from '../learning.mjs';
import * as tracks from '../practice-tracks.mjs';
import { liveSystemInstruction } from '../live.mjs';
import { createAcademyLibrary, saveScenario, scenarioForPractice } from '../academy-library.mjs';
import { STARTER_SCENARIOS } from '../academy-scenarios.mjs';

const fakeKey = 'AIzaSyPrototypeTestOnlyNotARealSecret12345';
const okResponse = (text) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] }), { status: 200, headers: { 'content-type': 'application/json' } });

async function localApp(t, options = {}) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'academy-retail-'));
  const publicDir = path.join(folder, 'public');
  await fs.mkdir(publicDir);
  await fs.writeFile(path.join(publicDir, 'academy.html'), '<h1>Academy</h1>');
  const server = await createAppServer({ dataDir: path.join(folder, 'data'), publicDir, envKey: '', ...options });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); await fs.rm(folder, { recursive: true, force: true }); });
  const bootstrap = await fetch(`${origin}/api/bootstrap`).then((response) => response.json());
  const api = async (route, body, method = 'POST') => {
    const response = await fetch(`${origin}${route}`, { method, headers: { 'content-type': 'application/json', 'x-csrf-token': bootstrap.csrfToken, origin }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, data: await response.json() };
  };
  return { api };
}

const retailContext = { offer: 'A fictional home-goods store. The coupon expired yesterday; expired coupons cannot be honored.', buyer: 'A regular customer at the checkout', objective: 'Explain the policy kindly and offer the loyalty discount' };

test('retail conversation types belong only to the retail track, and sales types only to sales', () => {
  for (const type of ['floor', 'checkout', 'service']) {
    assert.equal(tracks.callTypeFits('retail', type), true);
    assert.equal(tracks.callTypeFits('b2b', type), false);
    assert.equal(tracks.callTypeFits(null, type), false);
  }
  for (const type of ['cold', 'discovery']) {
    assert.equal(tracks.callTypeFits('b2b', type), true);
    assert.equal(tracks.callTypeFits('b2c', type), true);
    assert.equal(tracks.callTypeFits(null, type), true);
    assert.equal(tracks.callTypeFits('retail', type), false);
  }
  assert.equal(tracks.resolveMarket(undefined, 'checkout'), 'retail');
  assert.equal(tracks.resolveMarket(undefined, 'cold', 'b2c'), 'b2c');
  assert.equal(tracks.defaultCallType('retail'), 'floor');
  assert.equal(tracks.defaultCallType('b2b'), 'cold');
});

test('the upset attitude is accepted everywhere but stays bounded: firm, never abusive', () => {
  assert.equal(learning.normalizeBuyerSettings({ attitude: 'upset' }).attitude, 'upset');
  assert.equal(learning.normalizeBuyerSettings({ attitude: 'furious' }).attitude, 'neutral');
  const prompt = learning.buildBuyerSettingsPrompt({ attitude: 'upset' });
  assert.match(prompt, /never swear, insult, threaten, or use slurs/);
  assert.match(prompt, /Respect a request to pause or end/);
});

test('retail prompts frame a customer and judge the four skill slots with the retail rubric', () => {
  const scenario = { ...learning.SCENARIOS[0], track: 'retail' };
  const buyer = learning.buildBuyerPrompt({ scenario, context: retailContext });
  assert.match(buyer, /fictional customer in a supervised retail and customer-service practice exercise/);
  assert.match(buyer, /do not invent store policies or exceptions/);
  const assessor = learning.buildAssessorPrompt({ scenario, transcript: [], context: retailContext });
  assert.match(assessor, /retail and customer-service-practice prototype/);
  assert.match(assessor, /greeting & rapport/);
  assert.match(assessor, /recommendation & close/);
  assert.match(assessor, /"track":"retail"/);
  // The schema and its four skill ids are unchanged, so progress and analytics keep working.
  assert.deepEqual(learning.ASSESSMENT_SCHEMA.properties.prioritySkillId.enum, ['opening', 'discovery', 'objections', 'next_step']);
});

test('sales prompts are unchanged by the retail track', () => {
  const buyer = learning.buildBuyerPrompt({ scenario: learning.SCENARIOS[0], context: {} });
  assert.match(buyer, /fictional buyer in a supervised sales-practice exercise/);
  assert.doesNotMatch(buyer, /retail/);
  const assessor = learning.buildAssessorPrompt({ scenario: learning.SCENARIOS[0], transcript: [], context: {} });
  assert.match(assessor, /opening: a brief relevant introduction/);
  assert.doesNotMatch(assessor, /greeting & rapport/);
});

test('live voice instructions describe the retail setting instead of a cold call', () => {
  const session = { market: 'retail', callType: 'checkout', transcript: [{ id: '1', role: 'buyer', text: 'Hi, just these today.' }] };
  const text = liveSystemInstruction('BASE', session);
  assert.match(text, /fictional customer in a simulated spoken conversation/);
  assert.match(text, /Setting: An in-person conversation at the checkout/);
  assert.doesNotMatch(text, /cold call/);
  const sales = liveSystemInstruction('BASE', { callType: 'cold', transcript: [] });
  assert.match(sales, /Call type: An unexpected cold call/);
});

test('saved retail scenarios validate their conversation type and carry the track into practice', () => {
  const state = { academyLibrary: createAcademyLibrary() };
  const saved = saveScenario(state, { title: 'Expired coupon', market: 'retail', callType: 'checkout', context: retailContext, buyerSettings: { attitude: 'upset' } });
  const record = saved.result;
  assert.equal(record.market, 'retail');
  assert.equal(record.callType, 'checkout');
  assert.equal(record.buyerSettings.attitude, 'upset');
  const practice = scenarioForPractice(saved.state, record.id);
  assert.equal(practice.market, 'retail');
  assert.equal(practice.callType, 'checkout');
  assert.throws(() => saveScenario(state, { title: 'Mismatch', market: 'retail', callType: 'cold', context: retailContext }), /sales floor, the checkout, or the service desk/);
  assert.throws(() => saveScenario(state, { title: 'Mismatch', market: 'b2b', callType: 'checkout', context: retailContext }), /cold call or a discovery call/);
  // Switching an existing scenario to sales resets its retail conversation type rather than failing.
  const switched = saveScenario(saved.state, { id: record.id, market: 'b2b' }).result;
  assert.equal(switched.market, 'b2b');
  assert.equal(switched.callType, 'cold');
});

test('retail starter scenarios are valid saved scenarios', () => {
  const retail = STARTER_SCENARIOS.filter((item) => item.market === 'retail');
  assert(retail.length >= 4);
  const focus = new Set(retail.map((item) => item.focusSkill));
  for (const skill of ['opening', 'discovery', 'objections', 'next_step']) assert(focus.has(skill), `a retail starter practices ${skill}`);
  for (const starter of retail) {
    const { result } = saveScenario({ academyLibrary: createAcademyLibrary() }, { ...starter, id: undefined });
    assert.equal(result.market, 'retail');
    assert(tracks.RETAIL_CALL_TYPES.includes(result.callType));
  }
});

test('a retail practice session opens with the customer, keeps the track, and sends the retail framing to the AI', async t => {
  const seen = [];
  const fetchImpl = async (_url, options) => { seen.push(JSON.parse(options.body)); return okResponse('Fine, but I came all this way for that coupon.'); };
  const app = await localApp(t, { envKey: fakeKey, fetchImpl });
  const started = await app.api('/api/sessions', { mode: 'live', requestId: 'retail-start', market: 'retail', callType: 'checkout', ...retailContext, buyerSettings: { attitude: 'upset' } });
  assert.equal(started.status, 201);
  const session = started.data.session;
  assert.equal(session.market, 'retail');
  assert.equal(session.callType, 'checkout');
  assert.equal(session.transcript[0].text, 'Wait, that price is wrong. The sign said it was on sale.');
  const reply = await app.api(`/api/sessions/${session.id}/message`, { requestId: 'retail-message', text: 'I am sorry about that. Let me check the coupon for you.' });
  assert.equal(reply.status, 200);
  const system = JSON.stringify(seen.at(-1));
  assert.match(system, /retail and customer-service practice/);
  assert.match(system, /never swear, insult, threaten, or use slurs/);
});

test('the server rejects mismatched tracks and conversation types', async t => {
  const app = await localApp(t, { envKey: fakeKey, fetchImpl: async () => okResponse('Hello.') });
  const wrongType = await app.api('/api/sessions', { mode: 'live', requestId: 'mismatch-1', market: 'retail', callType: 'cold', ...retailContext });
  assert.equal(wrongType.status, 400);
  assert.equal(wrongType.data.error.code, 'INVALID_CALL_TYPE');
  const wrongTrack = await app.api('/api/sessions', { mode: 'live', requestId: 'mismatch-2', market: 'b2b', callType: 'floor', ...retailContext });
  assert.equal(wrongTrack.status, 400);
  const unknown = await app.api('/api/sessions', { mode: 'live', requestId: 'mismatch-3', callType: 'telepathy', ...retailContext });
  assert.equal(unknown.status, 400);
  const badMarket = await app.api('/api/sessions', { mode: 'live', requestId: 'mismatch-4', market: 'wholesale', ...retailContext });
  assert.equal(badMarket.data.error.code, 'INVALID_MARKET');
  // A retail conversation type on its own implies the retail track.
  const implied = await app.api('/api/sessions', { mode: 'live', requestId: 'implied', callType: 'service', ...retailContext });
  assert.equal(implied.status, 201);
  assert.equal(implied.data.session.market, 'retail');
});

test('saved owner starter catalogs receive the retail examples once, and later deletions are kept', async () => {
  const { withNewStarterSets, validatePlatformAiSettings, platformAiDefaults } = await import('../platform-ai-settings.mjs');
  const salesOnly = { ...platformAiDefaults(), scenarios: platformAiDefaults().scenarios.filter((item) => item.market !== 'retail') };
  delete salesOnly.starterSets;
  const upgraded = validatePlatformAiSettings(withNewStarterSets(salesOnly));
  assert.equal(upgraded.scenarios.filter((item) => item.market === 'retail').length, 5);
  assert.deepEqual(upgraded.starterSets, ['retail']);
  // The owner deletes one retail starter and saves; reloading must not bring it back.
  const edited = validatePlatformAiSettings({ ...upgraded, scenarios: upgraded.scenarios.filter((item) => item.id !== 'retail-loyalty-close') });
  const reloaded = validatePlatformAiSettings(withNewStarterSets(edited));
  assert.equal(reloaded.scenarios.some((item) => item.id === 'retail-loyalty-close'), false);
  assert.equal(reloaded.scenarios.filter((item) => item.market === 'retail').length, 4);
});

test('the demo workspace shows sales and retail examples, and an existing demo receives retail once', async () => {
  const { demoLibraryFixtures, addDemoSets } = await import('../demo-fixtures.mjs');
  const fresh = demoLibraryFixtures();
  assert(fresh.scenarios.some((item) => item.market === 'b2b'));
  assert.equal(fresh.scenarios.filter((item) => item.market === 'retail').length, 3);
  const existing = { academyLibrary: { ...fresh, scenarios: fresh.scenarios.filter((item) => item.market !== 'retail'), folders: fresh.folders.slice(0, 1) } };
  const upgraded = addDemoSets(existing);
  assert.equal(upgraded.academyLibrary.scenarios.filter((item) => item.market === 'retail').length, 3);
  assert.deepEqual(upgraded.demoSets, ['retail']);
  assert.equal(addDemoSets(upgraded), upgraded, 'a demo that already has the retail set is left unchanged');
  const trimmed = { ...upgraded, academyLibrary: { ...upgraded.academyLibrary, scenarios: upgraded.academyLibrary.scenarios.filter((item) => item.id !== 'demo-retail-loyalty') } };
  assert.equal(addDemoSets(trimmed).academyLibrary.scenarios.some((item) => item.id === 'demo-retail-loyalty'), false);
});
