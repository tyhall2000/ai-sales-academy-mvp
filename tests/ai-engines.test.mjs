import test from 'node:test';
import assert from 'node:assert/strict';
import { ENGINES, priceOn, usageCost, allowanceSeconds, usageLabel, enginesFor } from '../ai-engines.mjs';
import { SUPPORTED_MODELS, validateModel, callGemini, noSamplingControls } from '../provider.mjs';
import { validOpenAiModel, OPENAI_MODELS } from '../openai-provider.mjs';

test('the catalog offers more OpenAI and Gemini models, each with a known price', () => {
  assert.deepEqual(OPENAI_MODELS, ['gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6.1-sol', 'gpt-6-sol', 'gpt-6.1-terra', 'gpt-6-luna']);
  for (const id of ['gemini-4-carbon', 'gemini-4-neon', 'gemini-4-argon', 'gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite']) assert(validateModel(id), id);
  assert.equal(SUPPORTED_MODELS[0].id, 'gemini-flash-lite-latest', 'the low-cost practice default stays first');
  assert.equal(SUPPORTED_MODELS.length, enginesFor('gemini').length);
  for (const engine of ENGINES) assert(engine.prices.length && engine.prices.every((p) => p.input > 0 && p.output > 0 && p.cached >= 0), engine.id);
  assert.equal(validOpenAiModel('gpt-6.2-sol'), true);
  assert.equal(validOpenAiModel('gpt-9-imaginary'), false, 'only catalogued models, whose prices we know');
});

test('dated price changes apply from their start date', () => {
  assert.equal(priceOn('gemini-4-argon', '2026-11-30').input, 2);
  assert.equal(priceOn('gemini-4-argon', '2026-12-01').input, 4);
  assert.equal(priceOn('gemini-3.8-flash', '2026-12-31T23:00:00Z').output, 3.75);
  assert.equal(priceOn('gemini-3.8-flash', '2027-01-01').output, 7.5);
  assert.equal(priceOn('not-a-model'), null);
});

test('token usage converts to dollars and then to allowance seconds (cost × 750, rounded up once)', () => {
  const cost = usageCost('gpt-6.2-sol', { inputTokens: 6000, cachedInputTokens: 4000, outputTokens: 1200, reasoningTokens: 300 }, '2026-11-30');
  assert.equal(Number(cost.toFixed(6)), Number(((2000 * 2 + 4000 * 0.10 + 1500 * 10) / 1e6).toFixed(6)), 'cached input at the cached rate; reasoning billed as output');
  assert.equal(allowanceSeconds(0.027), 21);
  assert.equal(allowanceSeconds(0.0225), 17);
  assert.equal(allowanceSeconds(0.0001), 1, 'a minimum of one second');
  assert.equal(allowanceSeconds(0), 0, 'nothing charged when nothing was used');
  assert.equal(allowanceSeconds(0.08), 60, 'one allowance minute is $0.08 of AI cost');
});

test('the engine picker can describe relative usage in plain words', () => {
  assert.equal(usageLabel('gemini-3.8-flash', '2026-11-30'), 'standard');
  assert.equal(usageLabel('gpt-6-luna', '2026-11-30'), 'uses less');
  assert.equal(usageLabel('gpt-6.2-astra', '2026-11-30'), 'uses about 11× more');
});

test('requests to Gemini 3.6+ and Gemini 4 leave out temperature, which those models no longer accept', async () => {
  assert.equal(noSamplingControls('gemini-4-hydrogen'), true); assert.equal(noSamplingControls('gemini-3.5-flash-lite'), false);
  let config;
  await callGemini({ apiKey: 'AIzaSyPrototypeTestOnlyNotARealSecret12345', model: 'gemini-4-hydrogen', text: 'Hi', temperature: 0.4, fetchImpl: async (_url, options) => { config = JSON.parse(options.body).generationConfig; return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ok' }] }, finishReason: 'STOP' }] }), { status: 200, headers: { 'content-type': 'application/json' } }); } });
  assert.equal(Object.hasOwn(config, 'temperature'), false);
});
