import test from 'node:test';
import assert from 'node:assert/strict';
import { listFathomMeetings, fathomTranscript, labelTranscript, ConnectorError, FATHOM } from '../connectors.mjs';

const KEY = 'fake-fathom-key-for-tests-0123456789';
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

test('listing Fathom calls uses only the fixed API host and the key header, and returns no names beyond the recorder', async () => {
  const seen = [];
  const fetchImpl = async (url, options) => { seen.push({ url, options }); return reply({ items: [{ recording_id: 42, title: 'Weekly sync', meeting_title: 'Discovery: Northgate', recording_start_time: '2026-11-20T15:00:00Z', recording_end_time: '2026-11-20T15:31:00Z', created_at: '2026-11-20T15:32:00Z', calendar_invitees_domains_type: 'one_or_more_external', recorded_by: { name: 'Sam Seller', email: 'Sam@Example.com' }, calendar_invitees: [{ name: 'Private Buyer', email: 'buyer@client.com' }] }, { title: 'No id' }], next_cursor: 'abc123', limit: 10 }); };
  const result = await listFathomMeetings({ apiKey: KEY, fetchImpl });
  assert.equal(seen[0].url, `${FATHOM.base}/meetings`); assert.equal(seen[0].options.headers['X-Api-Key'], KEY); assert.ok(!seen[0].url.includes(KEY), 'The key never goes in a URL.');
  assert.deepEqual(result.meetings, [{ recordingId: 42, title: 'Discovery: Northgate', startedAt: '2026-11-20T15:00:00.000Z', minutes: 31, external: true, recorder: { name: 'Sam Seller', email: 'sam@example.com' } }]);
  assert.equal(result.nextCursor, 'abc123');
  assert.ok(!JSON.stringify(result).includes('Private Buyer') && !JSON.stringify(result).includes('buyer@client.com'), 'Invitee names and emails are not returned.');
  await listFathomMeetings({ apiKey: KEY, cursor: 'abc123', fetchImpl });
  assert.equal(seen[1].url, `${FATHOM.base}/meetings?cursor=abc123`);
});

test('Fathom errors and bad input fail safely without echoing the key', async () => {
  for (const [status, code] of [[401, 'FATHOM_KEY_REJECTED'], [429, 'FATHOM_RATE_LIMITED'], [500, 'FATHOM_ERROR']]) {
    await assert.rejects(listFathomMeetings({ apiKey: KEY, fetchImpl: async () => reply({}, status) }), error => error instanceof ConnectorError && error.code === code && !error.message.includes(KEY));
  }
  let calls = 0;
  await assert.rejects(listFathomMeetings({ apiKey: 'short', fetchImpl: async () => { calls++; return reply({ items: [] }); } }), { code: 'FATHOM_KEY_INVALID' });
  await assert.rejects(fathomTranscript({ apiKey: KEY, recordingId: '42; drop', fetchImpl: async () => { calls++; return reply({}); } }), { code: 'FATHOM_RECORDING_INVALID' });
  assert.equal(calls, 0, 'Invalid input never reaches Fathom.');
  await assert.rejects(listFathomMeetings({ apiKey: KEY, fetchImpl: async () => new Response('x'.repeat(FATHOM.maxBytes + 1)) }), { code: 'FATHOM_TOO_LARGE' });
  await assert.rejects(listFathomMeetings({ apiKey: KEY, fetchImpl: async () => { throw new Error('network'); } }), { code: 'FATHOM_UNREACHABLE' });
});

test('transcripts replace real speaker names with Me and numbered speakers, keep timestamps, and stay within the call-source limit', async () => {
  const items = [
    { speaker: { display_name: 'Sam Seller', matched_calendar_invitee_email: 'sam@example.com' }, text: 'Thanks for your time, Jordan.', timestamp: '00:00:05' },
    { speaker: { display_name: 'Jordan Buyer', matched_calendar_invitee_email: 'jordan@client.com' }, text: 'Sure. We already have a vendor.', timestamp: '00:00:09' },
    { speaker: { display_name: 'Alex Other', matched_calendar_invitee_email: null }, text: 'And the budget is set.', timestamp: 'bad' },
    { speaker: { display_name: 'Sam Seller', matched_calendar_invitee_email: 'sam@example.com' }, text: 'Understood.', timestamp: '00:00:20' },
  ];
  const result = await fathomTranscript({ apiKey: KEY, recordingId: 42, recorder: { name: 'Sam Seller', email: 'sam@example.com' }, fetchImpl: async url => { assert.equal(url, `${FATHOM.base}/recordings/42/transcript`); return reply({ transcript: items }); } });
  assert.equal(result.transcript, "[00:00:05] Me: Thanks for your time, Jordan.\n[00:00:09] Speaker 2: Sure. We already have a vendor.\nSpeaker 3: And the budget is set.\n[00:00:20] Me: Understood.");
  assert.deepEqual(result.speakers, ['Me', 'Speaker 2', 'Speaker 3']);
  assert.ok(!result.transcript.includes('Jordan Buyer') && !result.transcript.includes('jordan@client.com'));
  const long = labelTranscript(Array.from({ length: 30 }, () => ({ speaker: { display_name: 'A' }, text: 'x'.repeat(3000), timestamp: '00:00:01' })));
  assert.ok(long.truncated && long.transcript.length <= FATHOM.maxTranscriptChars);
  await assert.rejects(fathomTranscript({ apiKey: KEY, recordingId: 7, fetchImpl: async () => reply({ transcript: [] }) }), { code: 'FATHOM_EMPTY' });
});

test('the Fathom routes need the app CSRF token and never echo the key', async t => {
  const fsp = await import('node:fs/promises'), os = await import('node:os'), path = await import('node:path');
  const { createAppServer } = await import('../server.mjs');
  const folder = await fsp.mkdtemp(path.join(os.tmpdir(), 'academy-fathom-'));
  await fsp.mkdir(path.join(folder, 'public')); await fsp.writeFile(path.join(folder, 'public', 'academy.html'), '<h1>fixture</h1>');
  const outbound = [];
  const server = await createAppServer({ dataDir: path.join(folder, 'data'), publicDir: path.join(folder, 'public'), envKey: 'AQ.fathom_fixture_key_not_a_real_secret_1', envModel: '', fetchImpl: async (url, options) => { outbound.push({ url, key: options.headers['X-Api-Key'] }); return reply({ items: [{ recording_id: 5, title: 'Call', created_at: '2026-11-01T00:00:00Z' }], next_cursor: null }); } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await fsp.rm(folder, { recursive: true, force: true }); });
  const origin = `http://127.0.0.1:${server.address().port}`, csrf = (await (await fetch(`${origin}/api/bootstrap`)).json()).csrfToken;
  const post = (headers) => fetch(`${origin}/api/academy/connectors/fathom/meetings`, { method: 'POST', headers: { origin, 'content-type': 'application/json', ...headers }, body: JSON.stringify({ apiKey: KEY }) });
  assert.equal((await post({})).status, 403, 'A request without the CSRF token is refused.');
  const response = await post({ 'x-csrf-token': csrf }), text = await response.text();
  assert.equal(response.status, 200); assert.ok(!text.includes(KEY)); assert.equal(JSON.parse(text).meetings[0].recordingId, 5);
  assert.deepEqual(outbound, [{ url: `${FATHOM.base}/meetings`, key: KEY }]);
});
