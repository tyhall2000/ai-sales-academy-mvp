import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { recordTextUsage, recordVoiceUsage, usageSummary } from '../usage-meter.mjs';
import { createAppServer } from '../server.mjs';

test('text is metered at exact cost and only the monthly total is rounded; voice counts second for second', () => {
  const state = {};
  // Eight small Gemini 3.8 Flash replies of about 0.8 seconds each must not be rounded up to a second each.
  for (let i = 0; i < 8; i += 1) recordTextUsage(state, { feature: 'practice', engine: 'gemini-3.8-flash', usage: { inputTokens: 1300, outputTokens: 20 }, at: '2026-11-30T10:00:00Z' });
  const practice = usageSummary(state, { now: '2026-11-30T12:00:00Z' });
  const exact = 8 * ((1300 * 0.75 + 20 * 3.75) / 1e6) * 750;
  assert.equal(practice.textSeconds, Math.ceil(exact), `about ${exact.toFixed(2)} seconds, rounded once`);
  assert(practice.textSeconds < 8, 'never one second per message');
  recordVoiceUsage(state, { seconds: 125.4, engine: 'gemini-3.8-live', at: '2026-11-30T11:00:00Z' });
  const both = usageSummary(state, { now: '2026-11-30T12:00:00Z', allowanceMinutes: 1 });
  assert.equal(both.voiceSeconds, 125);
  assert.equal(both.usedSeconds, Math.ceil(exact + 125));
  assert.equal(both.alert, 100); assert.equal(both.remainingSeconds, 0);
  assert.deepEqual(both.byFeature.map((f) => f.id), ['voice', 'practice']);
  recordTextUsage(state, { feature: 'coach', engine: 'mystery-model', usage: { inputTokens: 10 }, at: '2026-11-30T11:30:00Z' });
  assert.equal(usageSummary(state, { now: '2026-11-30T12:00:00Z' }).unpricedCalls, 1, 'a model without a known price is flagged, not guessed');
  assert.equal(usageSummary(state, { now: '2026-12-02T00:00:00Z' }).usedSeconds, 0, 'a new month starts at zero');
});

test('alerts appear at 50%, 80% and 100% of a plan allowance', () => {
  const state = {};
  recordVoiceUsage(state, { seconds: 30, at: '2026-11-30T00:00:00Z' });
  assert.equal(usageSummary(state, { now: '2026-11-30T01:00:00Z', allowanceMinutes: 1 }).alert, 50);
  recordVoiceUsage(state, { seconds: 20, at: '2026-11-30T00:00:00Z' });
  assert.equal(usageSummary(state, { now: '2026-11-30T01:00:00Z', allowanceMinutes: 1 }).alert, 80);
  assert.equal(usageSummary(state, { now: '2026-11-30T01:00:00Z' }).alert, null, 'no alerts until plans set an allowance');
});

async function localApp(t, options) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'academy-usage-'));
  const publicDir = path.join(folder, 'public'); await fs.mkdir(publicDir); await fs.writeFile(path.join(publicDir, 'academy.html'), '<h1>Academy</h1>');
  const server = await createAppServer({ dataDir: path.join(folder, 'data'), publicDir, envKey: 'AIzaSyPrototypeTestOnlyNotARealSecret12345', ...options });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); await fs.rm(folder, { recursive: true, force: true }); });
  const { csrfToken } = await fetch(`${origin}/api/bootstrap`).then((r) => r.json());
  return async (route, body, method = body === undefined ? 'GET' : 'POST') => { const r = await fetch(`${origin}${route}`, { method, headers: { 'content-type': 'application/json', 'x-csrf-token': csrfToken, origin }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, data: await r.json() }; };
}
const gemini = (text) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 6000, candidatesTokenCount: 1500, thoughtsTokenCount: 500, cachedContentTokenCount: 2000, totalTokenCount: 8000 } }), { status: 200, headers: { 'content-type': 'application/json' } });

test('people pick a model that is set up, the coach uses it, and the reply shows the seconds it used', async t => {
  const urls = [];
  const api = await localApp(t, { fetchImpl: async (url) => { urls.push(String(url)); return gemini('Here is a thorough answer.'); } });
  const list = await api('/api/academy/engines');
  assert.equal(list.data.current, 'gemini-3.8-flash');
  assert.equal(list.data.engines.find((e) => e.id === 'gpt-6.2-sol').available, false, 'OpenAI needs its key first');
  assert.equal(list.data.engines.find((e) => e.id === 'gemini-4-hydrogen').available, true);
  assert.equal(list.data.engines.find((e) => e.id === 'gemini-3.8-flash').label, 'standard');
  assert.equal((await api('/api/academy/engines', { engineId: 'gpt-6.2-sol' }, 'PUT')).status, 400);
  const chosen = await api('/api/academy/engines', { engineId: 'gemini-4-hydrogen' }, 'PUT');
  assert.equal(chosen.data.current, 'gemini-4-hydrogen'); assert.equal(chosen.data.chosenByUser, true);
  const chat = await api('/api/academy/coach/threads', { message: 'Help with a price objection.', requestId: 'meter-1' });
  assert.match(urls.at(-1), /models\/gemini-4-hydrogen:generateContent/);
  const reply = chat.data.thread.messages[1];
  // 4,000 new input at $1.50, 2,000 cached at $0.075, 1,500 output + 500 thinking at $7.50 per million, × 750.
  const expected = ((4000 * 1.5 + 2000 * 0.075 + 2000 * 7.5) / 1e6) * 750;
  assert.equal(reply.seconds, Math.round(expected * 10) / 10);
  const usage = (await api('/api/academy/usage')).data.usage;
  assert.equal(usage.textSeconds, Math.ceil(expected));
  assert.equal(usage.byEngine[0].id, 'gemini-4-hydrogen');
  assert.equal(usage.byFeature[0].id, 'coach');
  assert.equal((await api('/api/academy/engines', { engineId: null }, 'PUT')).data.current, 'gemini-3.8-flash', 'back to the default');
});
