import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createAppServer } from '../server.mjs';
import { SKILLS } from '../learning.mjs';
import { buildToolRequest, validateDocument } from '../tools.mjs';

const KEY = 'AQ.fake_feature_test_key_not_a_real_secret_123456';
const sampleDocument = {
  title: 'Fictional sales workflow', summary: 'An AI-generated draft to review before use.',
  sections: [
    { heading: 'Prepare', body: 'Confirm the buyer’s context without assuming a need.', bullets: ['Check the offer facts.'] },
    { heading: 'Ask', body: 'Ask one relevant question and follow the answer.', bullets: ['Respect the buyer’s time.'] },
    { heading: 'Record', body: 'Record what was agreed and any opt-out.', bullets: ['Do not invent an outcome.'] },
  ],
  nextSteps: ['Review the draft against your actual offer.', 'Try it in a fictional practice.'],
};
const jsonCandidate = (value) => new Response(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: typeof value === 'string' ? value : JSON.stringify(value) }] } }] }), { status: 200 });
const noEvidence = () => ({ summary: 'A short completed practice.', skills: SKILLS.map((skill) => ({ skillId: skill.id, status: 'not_observed', rationale: 'Gather another example before judging this skill.', evidence: [] })), prioritySkillId: 'objections', nextAction: 'Try another relevant concern.', transcriptionConcern: false });

async function appFor(t, options = {}) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'academy-features-'));
  const dataDir = path.join(folder, 'data');
  const publicDir = path.join(folder, 'public');
  await fs.mkdir(publicDir);
  await fs.writeFile(path.join(publicDir, 'academy.html'), '<h1>Test</h1>');
  const server = await createAppServer({ dataDir, publicDir, envKey: '', ...options });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); await fs.rm(folder, { recursive: true, force: true }); });
  const bootstrap = await fetch(`${origin}/api/bootstrap`).then((response) => response.json());
  const api = async (route, body, method = 'POST') => {
    const response = await fetch(`${origin}${route}`, { method, headers: { origin, 'content-type': 'application/json', 'x-csrf-token': bootstrap.csrfToken }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() };
  };
  await api('/api/settings', { apiKey: KEY });
  return { api, dataDir, origin, bootstrap };
}

test('tool inputs are bounded and original scripts are required; malformed AI documents are rejected', () => {
  assert.throws(() => buildToolRequest('script', { offer: 'A service', buyer: 'An owner' }), /script/i);
  assert.throws(() => buildToolRequest('sop', { offer: 'a'.repeat(601), buyer: 'An owner' }), /600/);
  assert.throws(() => buildToolRequest('other', {}), /Choose/);
  assert.equal(validateDocument({ ...sampleDocument, sections: [{ heading: 'Empty', body: '', bullets: [] }] }), null);
  assert.deepEqual(validateDocument(sampleDocument), sampleDocument);
});

test('SOP, script improvement and preparation generate real provider-backed drafts and retries save only once', async (t) => {
  const calls = [];
  const app = await appFor(t, { fetchImpl: async (_url, options) => { calls.push(JSON.parse(options.body)); return jsonCandidate(sampleDocument); } });
  const inputs = { offer: 'Fictional scheduling software', buyer: 'An operations manager', channel: 'phone', goal: 'Agree on a short demonstration', process: 'Introduce, ask about scheduling, then arrange a demo.', original: 'Hello, can I ask how you manage scheduling today?', feedback: 'Make the introduction more specific.' };
  for (const kind of ['sop', 'script', 'preparation']) {
    const request = { kind, inputs, requestId: `tool-${kind}` };
    const first = await app.api('/api/tools/generate', request);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.equal(first.body.tool.kind, kind);
    assert.equal(first.body.tool.draft, true);
    assert.equal(first.body.tool.document.title, sampleDocument.title);
    assert.equal(first.body.tool.requestId, undefined);
    const retry = await app.api('/api/tools/generate', request);
    assert.equal(retry.body.tool.id, first.body.tool.id);
  }
  assert.equal(calls.length, 3);
  assert(calls.every((body) => body.generationConfig.responseJsonSchema));
  assert(calls[1].contents[0].parts[0].text.includes(inputs.original));
  assert(calls[1].systemInstruction.parts[0].text.includes('Do not copy a named trainer'));
  const history = await app.api('/api/tools/history', undefined, 'GET');
  assert.equal(history.body.tools.length, 3);
  assert(!JSON.stringify(history.body).includes(KEY));
  const conflict = await app.api('/api/tools/generate', { kind: 'sop', inputs: { ...inputs, goal: 'Different goal' }, requestId: 'tool-sop' });
  assert.equal(conflict.status, 409);
  await app.api('/api/tools/history', undefined, 'DELETE');
  assert.equal((await app.api('/api/tools/history', undefined, 'GET')).body.tools.length, 0);
});

test('failed drafts do not save invented results and tools use the shared daily provider limit', async (t) => {
  let calls = 0;
  const app = await appFor(t, { dailyRequestLimit: 2, fetchImpl: async () => { calls++; return jsonCandidate(calls === 1 ? { wrong: 'shape' } : sampleDocument); } });
  const request = { kind: 'preparation', inputs: { offer: 'A fictional offer', buyer: 'A homeowner' }, requestId: 'failed-tool' };
  const invalid = await app.api('/api/tools/generate', request);
  assert.equal(invalid.status, 502);
  assert.equal((await app.api('/api/tools/history', undefined, 'GET')).body.tools.length, 0);
  assert.equal((await app.api('/api/tools/generate', request)).status, 200);
  const capped = await app.api('/api/settings/test', {});
  assert.equal(capped.status, 429);
  assert.equal(capped.body.error.code, 'LOCAL_DAILY_LIMIT');
  assert.equal(calls, 2);
});

test('user draft edits persist without changing the original AI document or using another provider request', async (t) => {
  let calls = 0;
  const app = await appFor(t, { fetchImpl: async () => { calls++; return jsonCandidate(sampleDocument); } });
  const inputs = { offer: 'A fictional service', buyer: 'A small-business owner' };
  const generated = await app.api('/api/tools/generate', { kind: 'sop', inputs, requestId: 'editable-sop' });
  const tool = generated.body.tool;
  const editedText = 'My reviewed operating procedure\n\n1. Confirm offer facts.\n2. Respect an opt-out.\n';
  const saved = await app.api(`/api/tools/${tool.id}`, { editedText }, 'PUT');
  assert.equal(saved.status, 200);
  assert.equal(saved.body.tool.editedText, editedText);
  assert(saved.body.tool.userEditedAt);
  assert.deepEqual(saved.body.tool.document, sampleDocument);
  assert.deepEqual(saved.body.tool.inputs, tool.inputs);
  const history = await app.api('/api/tools/history', undefined, 'GET');
  assert.equal(history.body.tools[0].editedText, editedText);
  assert.equal(history.body.tools[0].userEditedAt, saved.body.tool.userEditedAt);
  const persisted = JSON.parse(await fs.readFile(path.join(app.dataDir, 'learning.json'), 'utf8'));
  assert.equal(persisted.tools[0].editedText, editedText);
  assert.deepEqual(persisted.tools[0].document, sampleDocument);
  assert.equal((await app.api(`/api/tools/${tool.id}`, { editedText: 'x'.repeat(20001) }, 'PUT')).status, 400);
  const bootstrap = await fetch(`${app.origin}/api/bootstrap`).then((res) => res.json());
  assert.equal(bootstrap.usage.requestsToday, 1);
  assert.equal(calls, 1);
});

test('objection lab starts on the chosen concern and uses the ordinary evidence-based assessment loop', async (t) => {
  let buyerPrompt;
  const app = await appFor(t, { fetchImpl: async (_url, options) => {
    const body = JSON.parse(options.body);
    if (body.generationConfig.responseJsonSchema || body.generationConfig.responseFormat) return jsonCandidate(noEvidence());
    buyerPrompt = body.systemInstruction.parts[0].text;
    return jsonCandidate('I’m worried about the disruption, rather than only the price.');
  } });
  const objectionText = 'I’m interested, but another system sounds like too much work.';
  const created = await app.api('/api/sessions', { mode: 'live', exercise: 'objection', objectionText, context: { offer: 'Fictional scheduling software', buyer: 'An operations manager', objective: 'Understand the concern and explore fit' }, requestId: 'objection-create' });
  assert.equal(created.status, 201);
  const session = created.body.session;
  assert.equal(session.stage, 'practice');
  assert.equal(session.focusSkill, 'objections');
  assert.equal(session.exercise, 'objection');
  assert.equal(session.transcript[0].text, objectionText);
  await app.api(`/api/sessions/${session.id}/message`, { text: 'That makes sense. Which part would create the most work?', requestId: 'objection-1' });
  await app.api(`/api/sessions/${session.id}/message`, { text: 'What would need to stay the same for a discussion to be useful?', requestId: 'objection-2' });
  assert(buyerPrompt.includes('already in the middle'));
  assert(buyerPrompt.includes(objectionText));
  const feedback = await app.api(`/api/sessions/${session.id}/assess`, { requestId: 'objection-feedback' });
  assert.equal(feedback.status, 200);
  assert.equal(feedback.body.session.status, 'complete');
  assert.equal(feedback.body.nextExercise.stage, 'reassessment');
  assert.equal(feedback.body.nextExercise.focusSkillId, 'objections');
});

test('workspace settings persist, are snapshotted into calls, and cannot mark sample or unrelated sessions as completed assignments', async (t) => {
  const buyerPrompts = [];
  const app = await appFor(t, { fetchImpl: async (_url, options) => {
    const body = JSON.parse(options.body);
    if (body.generationConfig.responseJsonSchema || body.generationConfig.responseFormat) return jsonCandidate(noEvidence());
    buyerPrompts.push(body.systemInstruction.parts[0].text);
    return jsonCandidate('Tell me more about how that would fit.');
  } });
  const saved = await app.api('/api/workspace', { name: 'Practice lab', playbook: 'Do not promise guaranteed savings.', rubricGuidance: 'Ask a clarifying question before responding to an objection.' }, 'PUT');
  assert.equal(saved.status, 200);
  assert.equal(saved.body.localOnly, true);
  const context = { offer: 'A fictional maintenance plan', buyer: 'A homeowner', objective: 'Understand their concern and agree on an estimate' };
  const buyerSettings = { attitude: 'friendly', difficulty: 'beginner', background: 'A fictional homeowner who wants minimal interruption.' };
  const created = await app.api('/api/workspace/assignments', { title: 'Clarify the concern', focusSkill: 'objections', scenarioContext: context, buyerSettings });
  assert.equal(created.status, 201);
  const assignment = created.body.assignment;
  assert.equal(assignment.status, 'assigned');
  const edited = await app.api(`/api/workspace/assignments/${assignment.id}`, { title: 'Clarify before responding' }, 'PUT');
  assert.equal(edited.body.assignment.title, 'Clarify before responding');
  assert.equal((await app.api(`/api/workspace/assignments/${assignment.id}/complete`, { sessionId: 'does-not-exist' })).status, 409);
  const sample = await app.api('/api/sessions', { mode: 'walkthrough', requestId: 'assignment-sample' });
  assert.equal((await app.api(`/api/workspace/assignments/${assignment.id}/complete`, { sessionId: sample.body.session.id })).status, 409);
  const session = (await app.api('/api/sessions', { mode: 'live', assignmentId: assignment.id, buyerSettings: { attitude: 'skeptical', difficulty: 'advanced' }, requestId: 'assignment-practice' })).body.session;
  assert.deepEqual(session.context, context);
  assert.equal(session.focusSkill, 'objections');
  assert.equal(session.stage, 'practice');
  assert.equal(session.assignmentId, assignment.id);
  assert.deepEqual(session.buyerSettings, buyerSettings, 'Saved assignment settings take precedence over caller overrides.');
  await app.api('/api/workspace', { playbook: 'A changed playbook applies to later calls.' }, 'PUT');
  await app.api(`/api/sessions/${session.id}/message`, { requestId: 'assigned-1', text: 'Which part of maintenance is the biggest concern?' });
  await app.api(`/api/sessions/${session.id}/message`, { requestId: 'assigned-2', text: 'Would it help to discuss how an estimate would work?' });
  assert(buyerPrompts[0].includes('Do not promise guaranteed savings.'));
  assert(!buyerPrompts[0].includes('A changed playbook applies'));
  assert(buyerPrompts[0].includes('not a replacement'));
  assert(buyerPrompts[0].includes('Attitude: friendly.'));
  assert(buyerPrompts[0].includes('Difficulty: beginner.'));
  await app.api(`/api/sessions/${session.id}/assess`, { requestId: 'assigned-feedback' });
  const completed = await app.api(`/api/workspace/assignments/${assignment.id}/complete`, { sessionId: session.id });
  assert.equal(completed.status, 200);
  assert.equal(completed.body.assignment.status, 'complete');
  assert.equal(completed.body.assignment.completedSessionId, session.id);
  assert.equal((await app.api(`/api/workspace/assignments/${assignment.id}`, { title: 'Change the completed task' }, 'PUT')).status, 409);
  const disk = JSON.parse(await fs.readFile(path.join(app.dataDir, 'learning.json'), 'utf8'));
  assert.equal(disk.workspace.name, 'Practice lab');
  assert.equal(disk.workspace.assignments[0].completedSessionId, session.id);
  assert.deepEqual(disk.workspace.assignments[0].buyerSettings, buyerSettings);
  await app.api('/api/data', undefined, 'DELETE');
  const afterReset = (await app.api('/api/workspace', undefined, 'GET')).body.workspace;
  assert.equal(afterReset.assignments[0].status, 'assigned');
  assert.equal(afterReset.assignments[0].completedSessionId, null);
  await app.api(`/api/workspace/assignments/${assignment.id}`, undefined, 'DELETE');
  assert.equal((await app.api('/api/workspace', undefined, 'GET')).body.workspace.assignments.length, 0);
});

test('voice routes return reviewed transcription and playable audio without storing recordings', async (t) => {
  const audioBase64 = Buffer.from([1, 0, 2, 0]).toString('base64');
  let requests = 0;
  const app = await appFor(t, { fetchImpl: async (_url, options) => {
    requests++;
    const body = JSON.parse(options.body);
    if (body.generationConfig?.responseModalities?.includes('AUDIO')) return new Response(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ inlineData: { mimeType: 'audio/L16;rate=24000', data: audioBase64 } }] } }] }), { status: 200 });
    return jsonCandidate({ transcript: 'What is your main concern?', unclear: false, hasSpeech: true });
  } });
  const transcript = await app.api('/api/voice/transcribe', { audioBase64, mimeType: 'audio/wav', durationMs: 1000 });
  assert.equal(transcript.status, 200);
  assert.equal(transcript.body.reviewRequired, true);
  assert.equal(transcript.body.text, 'What is your main concern?');
  const spoken = await app.api('/api/voice/speak', { text: 'I need to understand the cost.', voice: 'Kore' });
  assert.equal(spoken.status, 200);
  assert.equal(spoken.body.mimeType, 'audio/wav');
  assert.equal(Buffer.from(spoken.body.audioBase64, 'base64').toString('ascii', 0, 4), 'RIFF');
  assert.equal(requests, 2);
  const persisted = await fs.readFile(path.join(app.dataDir, 'learning.json'), 'utf8');
  assert(!persisted.includes(audioBase64));
  assert(!persisted.includes('What is your main concern?'));
  const settings = await fetch(`${app.origin}/api/bootstrap`);
  assert(settings.headers.get('content-security-policy').includes('media-src \'self\' blob: data:'));
});

test('editing an assignment’s skill or scenario cannot reuse an older completed call as evidence', async (t) => {
  const app = await appFor(t, { fetchImpl: async (_url, options) => {
    const body = JSON.parse(options.body);
    return body.generationConfig.responseJsonSchema || body.generationConfig.responseFormat ? jsonCandidate(noEvidence()) : jsonCandidate('What would that involve?');
  } });
  const scenarioContext = { offer: 'A fictional service', buyer: 'A small-business owner', objective: 'Explore a useful next step' };
  const assignment = (await app.api('/api/workspace/assignments', { title: 'Practice the concern', focusSkill: 'objections', scenarioContext })).body.assignment;
  const session = (await app.api('/api/sessions', { mode: 'live', assignmentId: assignment.id, requestId: 'snapshot-start' })).body.session;
  await app.api(`/api/sessions/${session.id}/message`, { requestId: 'snapshot-1', text: 'Which part of the process concerns you?' });
  await app.api(`/api/sessions/${session.id}/message`, { requestId: 'snapshot-2', text: 'What would need to be different for this to be useful?' });
  const assessed = await app.api(`/api/sessions/${session.id}/assess`, { requestId: 'snapshot-assess' });
  assert.equal(assessed.status, 200);

  await app.api(`/api/workspace/assignments/${assignment.id}`, { focusSkill: 'discovery' }, 'PUT');
  const wrongFocus = await app.api(`/api/workspace/assignments/${assignment.id}/complete`, { sessionId: session.id });
  assert.equal(wrongFocus.status, 409);
  assert.equal(wrongFocus.body.error.code, 'ASSIGNMENT_CHANGED');

  await app.api(`/api/workspace/assignments/${assignment.id}`, { focusSkill: 'objections', scenarioContext: { ...scenarioContext, buyer: 'A homeowner with a different purchase situation' } }, 'PUT');
  const wrongScenario = await app.api(`/api/workspace/assignments/${assignment.id}/complete`, { sessionId: session.id });
  assert.equal(wrongScenario.status, 409);
  assert.equal(wrongScenario.body.error.code, 'ASSIGNMENT_CHANGED');
  const workspace = (await app.api('/api/workspace', undefined, 'GET')).body.workspace;
  assert.equal(workspace.assignments[0].status, 'assigned');
  assert.equal(workspace.assignments[0].completedSessionId, null);
  const savedCall = await fetch(`${app.origin}/api/sessions/${session.id}`).then((res) => res.json());
  assert.equal(savedCall.session.status, 'complete');
  assert.deepEqual(savedCall.session.assessment, assessed.body.session.assessment);
  assert.deepEqual(savedCall.session.context, scenarioContext);

  for (const buyerSettings of [{ attitude: 'skeptical' }, { difficulty: 'advanced' }, { background: 'A changed fictional buyer situation.' }]) {
    await app.api(`/api/workspace/assignments/${assignment.id}`, { scenarioContext, buyerSettings }, 'PUT');
    const wrongSettings = await app.api(`/api/workspace/assignments/${assignment.id}/complete`, { sessionId: session.id });
    assert.equal(wrongSettings.status, 409);
    assert.equal(wrongSettings.body.error.code, 'ASSIGNMENT_CHANGED');
  }

  // A title change does not change what the learner actually practiced.
  await app.api(`/api/workspace/assignments/${assignment.id}`, { title: 'Renamed practice assignment', scenarioContext, buyerSettings: { attitude: 'neutral', difficulty: 'intermediate', background: '' } }, 'PUT');
  const titleOnly = await app.api(`/api/workspace/assignments/${assignment.id}/complete`, { sessionId: session.id });
  assert.equal(titleOnly.status, 200);
  assert.equal(titleOnly.body.assignment.completedSessionId, session.id);
});
