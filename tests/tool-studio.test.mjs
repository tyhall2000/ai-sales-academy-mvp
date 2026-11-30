import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import { buildDocumentPrompt } from '../ai-prompts.mjs';
import { docxText } from '../documents.mjs';

async function exporter() {
  const source = await fs.readFile(new URL('../public/docx-export.js', import.meta.url), 'utf8');
  const context = { window: {}, TextEncoder, Blob, Uint8Array, Uint32Array, DataView, ArrayBuffer, String };
  vm.runInNewContext(source, context);
  return context.window.AcademyDocExport;
}

test('downloads are real Word documents that Word-compatible readers can open', async () => {
  const { buildDocx } = await exporter();
  const blob = buildDocx('Inbound lead SOP', '## Purpose\nRespond fast.\n- Call back within **5 minutes**\n1. Log the outcome & next step <today>');
  assert.equal(blob.type, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  const buffer = Buffer.from(await blob.arrayBuffer());
  assert.equal(buffer.subarray(0, 4).toString('hex'), '504b0304', 'a ZIP container');
  const text = docxText(buffer);
  for (const expected of ['Inbound lead SOP', 'Purpose', 'Respond fast.', '•\tCall back within 5 minutes', '1.\tLog the outcome & next step <today>']) assert(text.includes(expected), expected);
  assert(!text.includes('**') && !text.includes('##'), 'markup becomes formatting, not stray symbols');
});

test('the SOP, script and call-plan prompt follows each assistant’s structure and asks for complete documents', () => {
  const improve = buildDocumentPrompt({ target: 'claude', kind: 'sop', purpose: 'improve', details: 'Inbound leads for a plumbing company', existingText: 'Step 1: call back. Step 2: ask about the job and the budget.' });
  assert.match(improve.prompt, /<role>[\s\S]*<context>[\s\S]*Step 1: call back/);
  assert.match(improve.prompt, /complete improved document/);
  assert.equal(improve.usesMinutes, false);
  assert(!improve.open.url.includes('?'), 'the prompt never goes in a link');
  const create = buildDocumentPrompt({ target: 'chatgpt', kind: 'preparation', purpose: 'create', details: 'A renewal call with a customer who is shopping around' });
  assert.equal(create.kind, 'call_plan');
  assert.match(create.prompt, /^# Goal\nCreate a complete, ready-to-use call plan/);
  assert.match(buildDocumentPrompt({ target: 'copilot', kind: 'script', purpose: 'create', details: 'Cold calls to dental clinics' }).prompt, /Source \(use only this information\):[\s\S]*dental clinics$/);
  assert.throws(() => buildDocumentPrompt({ target: 'gemini', kind: 'sop', purpose: 'improve', existingText: 'short' }), /Paste the document/);
  assert.throws(() => buildDocumentPrompt({ target: 'gemini', kind: 'sop', purpose: 'create' }), /Describe what you sell/);
  assert.throws(() => buildDocumentPrompt({ target: 'gemini', kind: 'poem', purpose: 'create', details: 'something here' }), /SOP, a script or a call plan/);
});
