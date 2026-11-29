import { SUPPORTED_MODELS } from './provider.mjs';
import { LIVE_CONFIG } from './live.mjs';
import { PlatformAiSettingsError, validatePlatformAiSettings } from './platform-ai-settings.mjs';

const MAX_SETTINGS_BYTES = 400 * 1024;

function send(res, status, body) {
  if (res.headersSent || res.destroyed) return;
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(body));
}

const rejected = (res, status, code, message) => send(res, status, { error: { code, message } });

async function parseSettingsRequest(req) {
  if (String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new PlatformAiSettingsError('Send AI settings as JSON.', 415, 'JSON_REQUIRED');
  }
  const tooLarge = () => new PlatformAiSettingsError('These AI settings exceed the size limit.', 413, 'AI_SETTINGS_TOO_LARGE');
  if (Number(req.headers['content-length'] ?? 0) > MAX_SETTINGS_BYTES) throw tooLarge();
  const buffers = [];
  let size = 0;
  const body = typeof req.iterator === 'function' ? req.iterator({ destroyOnReturn: false }) : req;
  for await (const chunk of body) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_SETTINGS_BYTES) throw tooLarge();
    buffers.push(buffer);
  }
  let input;
  try { input = JSON.parse(Buffer.concat(buffers).toString('utf8')); }
  catch { throw new PlatformAiSettingsError('The settings request could not be read.'); }
  if (!input || !Number.isSafeInteger(input.revision) || input.revision < 0 || input.revision >= Number.MAX_SAFE_INTEGER) {
    throw new PlatformAiSettingsError('Reload AI controls to get the latest settings before saving.');
  }
  return { revision: input.revision, settings: validatePlatformAiSettings(input.settings) };
}

/** Reads and changes platform settings only within a verified owner session. */
export async function handlePlatformAiSettings(req, res, {
  database, defaults, identity, access, csrfValid, exactOrigin, confirmOwner, rateWrite,
}) {
  if (access?.allowed !== true || access?.isOwner !== true || identity?.user?.emailVerified !== true) {
    return rejected(res, 403, 'OWNER_REQUIRED', 'Only the verified Academy owner can manage AI settings.');
  }
  if (req.method !== 'GET' && req.method !== 'PUT') {
    res.setHeader('Allow', 'GET, PUT');
    return rejected(res, 405, 'METHOD_NOT_ALLOWED', 'Use GET to read settings or PUT to save them.');
  }
  if (req.method === 'PUT' && (!csrfValid || !exactOrigin)) {
    return rejected(res, 403, 'CSRF_REJECTED', 'Refresh the Owner Dashboard before saving AI settings.');
  }
  try {
    let record;
    let requestsToday;
    if (req.method === 'PUT') {
      const input = await parseSettingsRequest(req);
      await rateWrite();
      requestsToday = await database.aiRequestsToday();
      if (req.aborted || res.destroyed) return;
      if (!await confirmOwner()) return rejected(res, 403, 'OWNER_REQUIRED', 'Owner access is required to save AI settings.');
      record = await database.savePlatformAiSettings({ ...input, actorId: identity.user.id }, defaults);
    } else {
      [record, requestsToday] = await Promise.all([database.getPlatformAiSettings(defaults), database.aiRequestsToday()]);
      if (!await confirmOwner()) return rejected(res, 403, 'OWNER_REQUIRED', 'Owner access is required to read AI settings.');
    }
    return send(res, 200, {
      ...record, defaults, choices: { textModels: SUPPORTED_MODELS, liveModels: LIVE_CONFIG.models },
      usage: { requestsToday, timezone: 'UTC' },
    });
  } catch (error) {
    if (error instanceof PlatformAiSettingsError) {
      if (error.status === 413) req.resume?.();
      return rejected(res, error.status, error.code, error.message);
    }
    if (error?.status === 409 && error.code === 'AI_SETTINGS_CONFLICT') {
      return rejected(res, 409, error.code, 'Someone saved newer settings. Reload AI controls and review your edits before trying again.');
    }
    if (error?.status === 429) return rejected(res, 429, 'RATE_LIMITED', 'Wait a minute before trying to save again.');
    return rejected(res, 503, 'AI_SETTINGS_UNAVAILABLE', 'AI controls are temporarily unavailable. Try again shortly.');
  }
}
