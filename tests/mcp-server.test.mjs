import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createAppServer } from '../server.mjs';
import { TOOLS, handleMessage, academyClient } from '../mcp-server.mjs';

async function localApp(t) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'academy-mcp-'));
  await fs.mkdir(path.join(folder, 'public')); await fs.writeFile(path.join(folder, 'public', 'academy.html'), '<h1>fixture</h1>');
  const server = await createAppServer({ dataDir: path.join(folder, 'data'), publicDir: path.join(folder, 'public'), envKey: 'AQ.mcp_fixture_key_not_a_real_secret_12345', envModel: '', fetchImpl: async () => { throw new Error('No AI in these tests.'); } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await server.closeLiveCalls?.(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await fs.rm(folder, { recursive: true, force: true }); });
  return `http://127.0.0.1:${server.address().port}`;
}

test('the MCP server lists read-mostly tools and works through the local app API, including its permission rule', async t => {
  const client = academyClient(await localApp(t));
  const init = await handleMessage(client, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } });
  assert.equal(init.result.protocolVersion, '2025-06-18'); assert.ok(init.result.capabilities.tools);
  assert.equal(await handleMessage(client, { jsonrpc: '2.0', method: 'notifications/initialized' }), null);
  const listed = await handleMessage(client, { jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.deepEqual(listed.result.tools.map(tool => tool.name), TOOLS.map(tool => tool.name));
  const call = (name, args, id = 3) => handleMessage(client, { jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });
  const refused = await call('import_call_transcript', { title: 'A call', transcript: 'Me: Hi.\nBuyer: Hello.', permission_confirmed: false });
  assert.equal(refused.result.isError, true); assert.match(refused.result.content[0].text, /confirm/);
  const saved = await call('import_call_transcript', { title: 'Lost call', transcript: 'Me: Do you have two minutes?\nBuyer: We already have a vendor.', permission_confirmed: true });
  assert.equal(saved.result.isError, false); const id = /id: ([A-Za-z0-9_-]+)/.exec(saved.result.content[0].text)[1];
  assert.match((await call('list_library', { kind: 'calls' })).result.content[0].text, /Lost call/);
  assert.match((await call('get_call_source', { id })).result.content[0].text, /We already have a vendor/);
  assert.match((await call('add_objection', { title: 'Has a vendor', statement: 'We already have a vendor.' })).result.content[0].text, /Objection map/);
  assert.match((await call('get_skill_profile', {})).result.content[0].text, /not a grade/);
  assert.equal((await call('no_such_tool', {})).error.code, -32602);
  assert.equal((await handleMessage(client, { jsonrpc: '2.0', id: 9, method: 'resources/list' })).error.code, -32601);
});

test('the stdio entry point answers JSON-RPC lines and reports a stopped app clearly', async () => {
  const child = spawn(process.execPath, [new URL('../mcp-server.mjs', import.meta.url).pathname], { env: { ...process.env, ACADEMY_URL: 'http://127.0.0.1:9' }, stdio: ['pipe', 'pipe', 'inherit'] });
  const replies = [];
  child.stdout.setEncoding('utf8'); let buffer = '';
  const done = new Promise(resolve => child.stdout.on('data', chunk => { buffer += chunk; let index; while ((index = buffer.indexOf('\n')) >= 0) { replies.push(JSON.parse(buffer.slice(0, index))); buffer = buffer.slice(index + 1); } if (replies.length >= 3) resolve(); }));
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2026-07-28' } })}\n`);
  child.stdin.write('not json\n');
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'get_skill_profile', arguments: {} } })}\n`);
  await done; child.kill();
  assert.equal(replies.find(r => r.id === 1).result.serverInfo.name, 'ai-sales-academy');
  assert.equal(replies.find(r => r.id === null).error.code, -32700);
  const stopped = replies.find(r => r.id === 2).result;
  assert.equal(stopped.isError, true); assert.match(stopped.content[0].text, /not running/);
});
