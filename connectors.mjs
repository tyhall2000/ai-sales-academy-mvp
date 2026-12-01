/**
 * Importing calls from other apps. First connector: Fathom (read-only public API).
 *
 * The learner's own Fathom API key is sent by the browser for one request,
 * used once in the X-Api-Key header, and never stored, logged or returned.
 * Only Fathom's fixed API host is contacted. Responses are size-bounded and
 * shape-checked, and the transcript comes back as untrusted text for the
 * learner to review and redact before it is saved as a call source (the
 * existing permission and redaction steps still apply). Real speaker names are
 * replaced with "Me" (the person who recorded) and "Speaker 2", "Speaker 3"…,
 * so no names reach the library unless the learner types them.
 */
export const FATHOM = Object.freeze({ base: 'https://api.fathom.ai/external/v1', maxBytes: 4 * 1024 * 1024, timeoutMs: 15000, maxTranscriptChars: 40000 });

export class ConnectorError extends Error {
  constructor(status, code, message) { super(message); this.name = 'ConnectorError'; this.status = status; this.code = code; }
}
const fail = (status, code, message) => { throw new ConnectorError(status, code, message); };
const plain = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const clip = (value, max) => (typeof value === 'string' ? value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').trim().slice(0, max) : '');
const iso = value => (typeof value === 'string' && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null);

function apiKey(value) {
  const key = typeof value === 'string' ? value.trim() : '';
  if (!/^[A-Za-z0-9._~+/=-]{16,256}$/.test(key)) fail(400, 'FATHOM_KEY_INVALID', 'Paste the API key from Fathom → Settings → API Access.');
  return key;
}

async function fathomGet(path, key, fetchImpl) {
  let response;
  try { response = await fetchImpl(`${FATHOM.base}${path}`, { method: 'GET', headers: { 'X-Api-Key': key, Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(FATHOM.timeoutMs) }); }
  catch { fail(502, 'FATHOM_UNREACHABLE', 'Fathom could not be reached. Try again in a moment.'); }
  if (response.status === 401 || response.status === 403) fail(400, 'FATHOM_KEY_REJECTED', 'Fathom did not accept that API key. Check it in Fathom → Settings → API Access.');
  if (response.status === 429) fail(429, 'FATHOM_RATE_LIMITED', 'Fathom is limiting requests right now. Try again in a minute.');
  if (response.status === 404) fail(404, 'FATHOM_NOT_FOUND', 'Fathom could not find that recording for this API key.');
  if (!response.ok) fail(502, 'FATHOM_ERROR', 'Fathom returned an error. Nothing was imported.');
  const declared = Number(response.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > FATHOM.maxBytes) fail(502, 'FATHOM_TOO_LARGE', 'Fathom’s response was too large to import.');
  const text = await response.text();
  if (Buffer.byteLength(text, 'utf8') > FATHOM.maxBytes) fail(502, 'FATHOM_TOO_LARGE', 'Fathom’s response was too large to import.');
  try { return JSON.parse(text); } catch { fail(502, 'FATHOM_INVALID', 'Fathom’s response could not be read. Nothing was imported.'); }
}

/** Recent meetings for this key, newest first, without transcripts. */
export async function listFathomMeetings({ apiKey: suppliedKey, cursor, fetchImpl = globalThis.fetch }) {
  const key = apiKey(suppliedKey);
  if (cursor !== undefined && cursor !== null && (typeof cursor !== 'string' || !/^[A-Za-z0-9._~+/=-]{1,512}$/.test(cursor))) fail(400, 'FATHOM_CURSOR_INVALID', 'Start the list again.');
  const body = await fathomGet(`/meetings${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`, key, fetchImpl);
  if (!plain(body) || !Array.isArray(body.items)) fail(502, 'FATHOM_INVALID', 'Fathom’s response could not be read. Nothing was imported.');
  const meetings = body.items.slice(0, 50).filter(item => plain(item) && Number.isSafeInteger(item.recording_id)).map(item => {
    const start = iso(item.recording_start_time) || iso(item.scheduled_start_time) || iso(item.created_at), end = iso(item.recording_end_time);
    return {
      recordingId: item.recording_id,
      title: clip(item.meeting_title, 120) || clip(item.title, 120) || 'Fathom recording',
      startedAt: start,
      minutes: start && end ? Math.max(0, Math.round((Date.parse(end) - Date.parse(start)) / 60000)) : null,
      external: item.calendar_invitees_domains_type === 'one_or_more_external',
      recorder: { name: clip(item.recorded_by?.name, 120), email: clip(item.recorded_by?.email, 200).toLowerCase() },
    };
  });
  return { meetings, nextCursor: typeof body.next_cursor === 'string' && body.next_cursor ? body.next_cursor.slice(0, 512) : null };
}

/** Transcript lines with neutral speaker labels: the recorder is "Me", everyone else "Speaker 2", "Speaker 3"… in order of first speaking. */
export function labelTranscript(items, recorder = {}) {
  const labels = new Map(), name = clip(recorder.name, 120).toLowerCase(), email = clip(recorder.email, 200).toLowerCase();
  let next = 2, chars = 0, truncated = false;
  const lines = [];
  for (const item of Array.isArray(items) ? items : []) {
    if (!plain(item) || !plain(item.speaker)) continue;
    const text = clip(item.text, 4000); if (!text) continue;
    const display = clip(item.speaker.display_name, 120), matched = clip(item.speaker.matched_calendar_invitee_email, 200).toLowerCase();
    const who = matched || display.toLowerCase() || 'unknown';
    if (!labels.has(who)) labels.set(who, (email && matched === email) || (name && display.toLowerCase() === name) ? 'Me' : `Speaker ${next++}`);
    const stamp = /^\d{2}:\d{2}:\d{2}$/.test(item.timestamp || '') ? `[${item.timestamp}] ` : '';
    const line = `${stamp}${labels.get(who)}: ${text}`;
    if (chars + line.length + 1 > FATHOM.maxTranscriptChars) { truncated = true; break; }
    lines.push(line); chars += line.length + 1;
  }
  return { transcript: lines.join('\n'), speakers: [...new Set(labels.values())], truncated };
}

/** One recording's transcript, labelled and bounded. Nothing is saved here. */
export async function fathomTranscript({ apiKey: suppliedKey, recordingId, recorder, fetchImpl = globalThis.fetch }) {
  const key = apiKey(suppliedKey);
  if (!Number.isSafeInteger(recordingId) || recordingId <= 0) fail(400, 'FATHOM_RECORDING_INVALID', 'Choose one of your Fathom recordings.');
  const body = await fathomGet(`/recordings/${recordingId}/transcript`, key, fetchImpl);
  if (!plain(body) || !Array.isArray(body.transcript)) fail(502, 'FATHOM_INVALID', 'Fathom’s response could not be read. Nothing was imported.');
  const labelled = labelTranscript(body.transcript, plain(recorder) ? recorder : {});
  if (!labelled.transcript) fail(422, 'FATHOM_EMPTY', 'This recording has no transcript yet.');
  return { ...labelled, source: 'fathom', reviewRequired: true };
}
