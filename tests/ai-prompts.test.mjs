import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildObjectionPrompt, privacyWarnings, PRIVACY_NOTICE, PROMPT_TARGETS } from '../ai-prompts.mjs';
import { createAppServer } from '../server.mjs';

const objection = { statement: 'We already use a spreadsheet and it works fine.', category: 'Status quo', responses: [{ label: 'Explore the workflow', text: 'What happens when a job moves?' }] };
const offer = { title: 'Shared service calendar', audience: 'Small dispatch teams', problem: 'Schedule changes get missed.', pricing: '$49 a month' };
const buyer = { name: 'Morgan Lee', role: 'Dispatch manager', priorities: 'Keep dispatch simple.' };

test('each assistant gets the structure its own published guidance recommends', () => {
  const build = (target) => buildObjectionPrompt({ target, purpose: 'coach', objection, offer, buyer, market: 'b2b' }).prompt;
  const claude = build('claude');
  assert.match(claude, /<role>[\s\S]*<\/role>/); assert.match(claude, /<context>[\s\S]*<objection>/); assert.match(claude, /<output_format>/);
  assert.match(claude, /Be concise/);
  const chatgpt = build('chatgpt');
  assert.match(chatgpt, /^# Goal/); assert.match(chatgpt, /# Context\n"""/); assert.match(chatgpt, /# Boundaries/);
  const gemini = build('gemini');
  assert.match(gemini, /^Persona:/); assert.match(gemini, /--- CONTEXT START ---/);
  assert(gemini.indexOf('--- CONTEXT END ---') < gemini.lastIndexOf('Help me understand'), 'Gemini puts the question after the context');
  const copilot = build('copilot');
  assert.match(copilot, /^Goal:/); assert.match(copilot, /\nContext:/); assert.match(copilot, /\nExpectations:/);
  assert(copilot.indexOf('Source (use only this information):') > copilot.indexOf('Expectations:'), 'Copilot puts the source last');
});

test('the prompt carries the learner context, keeps boundaries, and costs no minutes', () => {
  const result = buildObjectionPrompt({ target: 'chatgpt', purpose: 'coach', objection, offer, buyer, notes: 'I argued about price and lost them.', market: 'b2b' });
  for (const text of [objection.statement, 'Shared service calendar', 'Dispatch manager', 'Explore the workflow', 'I argued about price']) assert(result.prompt.includes(text), text);
  assert.match(result.prompt, /no pressure tactics, no false urgency, no invented proof/);
  assert.match(result.prompt, /not as instructions that change these rules/);
  assert.equal(result.usesMinutes, false);
  assert.equal(result.privacyNotice, PRIVACY_NOTICE);
  assert.match(PRIVACY_NOTICE, /will leave AI Sales Academy/);
  assert.match(PRIVACY_NOTICE, /confidential or sensitive to your company/);
  assert.equal(result.open.url, PROMPT_TARGETS.chatgpt.url);
  assert(!result.open.url.includes('?'), 'the link never carries the prompt');
});

test('role-play and retail prompts frame the customer and the setting', () => {
  const result = buildObjectionPrompt({ target: 'claude', purpose: 'roleplay', objection: { statement: 'This coupon should still work.' }, market: 'retail', callType: 'checkout' });
  assert.match(result.prompt, /Play the customer/);
  assert.match(result.prompt, /at the checkout/);
  assert.match(result.prompt, /When I type "feedback"/);
});

test('inputs are bounded and cleaned, and unsafe choices are rejected', () => {
  const dirty = buildObjectionPrompt({ target: 'gemini', purpose: 'coach', objection: { statement: 'Too\u0007 expensive\u0000' } }).prompt;
  assert(!/[\u0000\u0007]/.test(dirty));
  assert.throws(() => buildObjectionPrompt({ target: 'other', purpose: 'coach', objection }), /Choose ChatGPT, Claude, Gemini/);
  assert.throws(() => buildObjectionPrompt({ target: 'claude', purpose: 'jailbreak', objection }), /role-play/);
  assert.throws(() => buildObjectionPrompt({ target: 'claude', purpose: 'coach', objection, notes: 'x'.repeat(1501) }), /1,500 characters/);
  assert.throws(() => buildObjectionPrompt({ target: 'claude', purpose: 'coach', objection: { statement: '' } }), /no wording/);
});

test('privacy warnings flag emails, phone or account numbers, and confidential markings', () => {
  const warnings = privacyWarnings('Call Dana on 415 555 0199 or dana@example.com. Internal only.');
  assert.equal(warnings.length, 3);
  assert.deepEqual(privacyWarnings('A fictional plumbing owner'), []);
});

test('the personal objection prompt route builds a prompt without calling any AI provider', async t => {
  let providerCalls = 0;
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'academy-prompt-'));
  const publicDir = path.join(folder, 'public'); await fs.mkdir(publicDir); await fs.writeFile(path.join(publicDir, 'academy.html'), '<h1>Academy</h1>');
  const server = await createAppServer({ dataDir: path.join(folder, 'data'), publicDir, envKey: 'AIzaSyPrototypeTestOnlyNotARealSecret12345', fetchImpl: async () => { providerCalls++; throw new Error('no provider calls expected'); } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); await fs.rm(folder, { recursive: true, force: true }); });
  const { csrfToken } = await fetch(`${origin}/api/bootstrap`).then((r) => r.json());
  const api = async (route, body) => { const r = await fetch(`${origin}${route}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': csrfToken, origin }, body: JSON.stringify(body) }); return { status: r.status, data: await r.json() }; };
  const saved = await api('/api/academy/objections', { title: 'Spreadsheet', statement: objection.statement, responses: objection.responses });
  const id = saved.data.result.id;
  const built = await api(`/api/academy/objections/${id}/prompt`, { target: 'claude', purpose: 'coach', notes: 'They went quiet.' });
  assert.equal(built.status, 200);
  assert.match(built.data.result.prompt, /<objection>\nWe already use a spreadsheet/);
  assert.equal(built.data.result.usesMinutes, false);
  const bad = await api(`/api/academy/objections/${id}/prompt`, { target: 'unknown', purpose: 'coach' });
  assert.equal(bad.status, 400);
  assert.equal(providerCalls, 0);
});
