import { createHmac, timingSafeEqual } from 'node:crypto';
import { LIVE_CONFIG } from './live.mjs';
import { SUPPORTED_MODELS } from './provider.mjs';
import { ScopedAiPolicyError, resolveScopedAiPolicy, validateScopedAiPolicy } from './scoped-ai-policy.mjs';

const BASE_PATH = '/api/admin/ai/scopes';
const TARGET_ROUTE = /^\/api\/admin\/ai\/scopes\/(account|team)\/([a-zA-Z0-9_-]{1,128})(\/preview)?$/;
const TARGET_ID = /^[a-zA-Z0-9_-]{1,128}$/;
const PREVIEW_TOKEN = /^(\d{1,12})\.([A-Za-z0-9_-]{43})$/;
const BODY_LIMIT = 16 * 1024;
const PREVIEW_SECONDS = 10 * 60;
const DIRECTORY_PAGE_SIZE = 20;
const allowedScope = type => type === 'account' || type === 'team';
const choices = { textModels: SUPPORTED_MODELS, liveModels: LIVE_CONFIG.models };

class PolicyRequestError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function send(res, status, data) {
  if (res.headersSent || res.destroyed) return;
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(data));
}

function reject(res, status, code, message) {
  return send(res, status, { error: { code, message } });
}

function wrongMethod(res, methods) {
  res.setHeader('Allow', methods.join(', '));
  return reject(res, 405, 'METHOD_NOT_ALLOWED', 'Use the supported action for this policy screen.');
}

const badPolicy = message => new PolicyRequestError(400, 'INVALID_SCOPED_AI_POLICY', message);
const conflict = () => new PolicyRequestError(409, 'AI_POLICY_CONFLICT', 'The policy changed. Reload it and review your edits before saving.');
const previewRequired = () => new PolicyRequestError(409, 'AI_POLICY_PREVIEW_REQUIRED', 'Preview this draft again before saving.');
const showTarget = ({ id, name, email }) => ({ id, name, ...(email ? { email } : {}) });

async function readDraft(req) {
  if (String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new PolicyRequestError(415, 'JSON_REQUIRED', 'Send the AI policy as JSON.');
  }
  const tooLarge = () => new PolicyRequestError(413, 'AI_POLICY_TOO_LARGE', 'This AI policy exceeds the size limit.');
  if (Number(req.headers['content-length'] ?? 0) > BODY_LIMIT) throw tooLarge();
  const chunks = [];
  let bytes = 0;
  const body = typeof req.iterator === 'function' ? req.iterator({ destroyOnReturn: false }) : req;
  for await (const chunk of body) {
    const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    bytes += data.length;
    if (bytes > BODY_LIMIT) throw tooLarge();
    chunks.push(data);
  }
  let input;
  try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw badPolicy('The AI policy could not be read.'); }
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      !Number.isSafeInteger(input.revision) || input.revision < 0 || input.revision >= Number.MAX_SAFE_INTEGER) {
    throw badPolicy('Reload the policy to get its current revision.');
  }
  const teamId = input.teamId ?? null;
  if (teamId !== null && (typeof teamId !== 'string' || !TARGET_ID.test(teamId))) {
    throw badPolicy('Choose a valid team for the preview.');
  }
  return { revision: input.revision, policy: validateScopedAiPolicy(input.policy), teamId, previewToken: input.previewToken };
}

function parseDirectory(query) {
  const type = query.get('type') ?? 'team';
  const search = (query.get('search') ?? '').trim();
  const pageText = query.get('page') ?? '1';
  const page = Number(pageText);
  if (!allowedScope(type) || search.length > 120 || /[\u0000-\u001f\u007f]/.test(search) ||
      !/^[1-9]\d{0,5}$/.test(pageText) || page > 100000) {
    throw badPolicy('Choose a valid policy directory search or page.');
  }
  return { type, search, page, limit: DIRECTORY_PAGE_SIZE, offset: (page - 1) * DIRECTORY_PAGE_SIZE };
}

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])]));
  return value;
}

function signature(secret, expires, review) {
  return createHmac('sha256', secret)
    .update('academy-scoped-ai-review:v1:')
    .update(JSON.stringify([expires, stable(review)]))
    .digest('base64url');
}

function createToken(secret, review) {
  const expires = Math.floor(Date.now() / 1000) + PREVIEW_SECONDS;
  return `${expires}.${signature(secret, expires, review)}`;
}

function seenReview(secret, token, review) {
  const parsed = typeof token === 'string' && PREVIEW_TOKEN.exec(token);
  if (!parsed) return false;
  const expires = Number(parsed[1]);
  const now = Math.floor(Date.now() / 1000);
  if (expires <= now || expires > now + PREVIEW_SECONDS) return false;
  return timingSafeEqual(Buffer.from(parsed[2]), Buffer.from(signature(secret, expires, review)));
}

function effectiveFor(type, policy, state) {
  return type === 'account'
    ? resolveScopedAiPolicy(state.platform.settings, policy, state.team?.policy ?? null)
    : resolveScopedAiPolicy(state.platform.settings, {}, policy);
}

async function policyState(database, defaults, type, id, teamId) {
  if (type === 'team' && teamId !== null) throw badPolicy('Open an account to review its team membership.');
  const [target, platform, scope, contexts] = await Promise.all([
    database.getAiPolicyTarget(type, id),
    database.getPlatformAiSettings(defaults),
    database.getScopedAiPolicy(type, id),
    type === 'account' ? database.listAiPolicyContexts(id) : [],
  ]);
  if (!target) throw new PolicyRequestError(404, 'AI_POLICY_TARGET_NOT_FOUND', 'That account or team is no longer available.');
  if (teamId && !contexts.some(context => context.id === teamId)) {
    throw new PolicyRequestError(409, 'AI_POLICY_CONTEXT_CHANGED', 'That account no longer belongs to the selected team. Refresh the policy before continuing.');
  }
  const team = teamId ? await database.getScopedAiPolicy('team', teamId) : null;
  return { target: showTarget(target), platform, scope, contexts: contexts.map(showTarget), team };
}

async function readUsage(database, type, id, teamId) {
  if (typeof database.getAiPolicyUsage !== 'function') return undefined;
  try {
    const usage = await database.getAiPolicyUsage(type === 'account'
      ? { accountId: id, ...(teamId ? { teamId } : {}) }
      : { teamId: id });
    return { ...usage, timezone: 'UTC' };
  } catch {
    // A usage display is optional. Limits are always enforced by the transactional ledger.
    return undefined;
  }
}

/** Owner access and CSRF are supplied by the hosted router. Changes require a fresh reviewed draft. */
export async function handleScopedAiAdmin(req, res, {
  database, defaults, identity, access, csrfValid, exactOrigin, confirmOwner, rateWrite, secret,
}) {
  if (access?.allowed !== true || access?.isOwner !== true || identity?.user?.emailVerified !== true) {
    return reject(res, 403, 'OWNER_REQUIRED', 'Only the verified Academy owner can manage individual AI policies.');
  }
  if (req.headers['x-academy-demo'] !== undefined) {
    return reject(res, 403, 'DEMO_SCOPE_RESTRICTED', 'Exit demo to manage account or team AI policies.');
  }
  try {
    const url = new URL(req.url, 'https://academy.invalid');
    if (url.pathname === BASE_PATH) {
      if (req.method !== 'GET') return wrongMethod(res, ['GET']);
      const { type, search, page, limit, offset } = parseDirectory(url.searchParams);
      const { targets, total } = await database.listAiPolicyTargets({ type, search, limit, offset });
      if (!await confirmOwner()) return reject(res, 403, 'OWNER_REQUIRED', 'Owner access is required to read AI policies.');
      return send(res, 200, { targets: targets.map(showTarget), page, pages: Math.max(1, Math.ceil(total / limit)), total });
    }

    const match = TARGET_ROUTE.exec(url.pathname);
    if (!match) return reject(res, 404, 'AI_POLICY_NOT_FOUND', 'Choose an account or team AI policy.');
    const [, type, id, preview] = match;
    const methods = preview ? ['POST'] : ['GET', 'PUT'];
    if (!methods.includes(req.method)) return wrongMethod(res, methods);
    const writing = req.method !== 'GET';
    if (writing && (!csrfValid || !exactOrigin)) {
      return reject(res, 403, 'CSRF_REJECTED', 'Refresh the Owner Dashboard before changing AI policies.');
    }
    const draft = writing ? await readDraft(req) : null;
    if (draft && type === 'team' && draft.policy.studentPractice !== undefined) throw badPolicy('Student practice is set per account.');
    if (writing) await rateWrite();
    const teamId = draft?.teamId ?? null;
    const state = await policyState(database, defaults, type, id, teamId);
    const usage = await readUsage(database, type, id, teamId);
    if (req.aborted || res.destroyed) return;
    if (!await confirmOwner()) return reject(res, 403, 'OWNER_REQUIRED', 'Owner access is required to review or save this policy.');

    const current = state.scope;
    const detail = record => ({
      target: state.target, revision: record.revision, policy: record.policy, choices, contexts: state.contexts,
      effective: effectiveFor(type, record.policy, state), usage,
    });
    if (!draft) return send(res, 200, detail(current));
    if (draft.revision !== current.revision) throw conflict();
    if (typeof secret !== 'string' || secret.length < 32 || typeof identity.session?.id !== 'string') {
      throw new Error('Policy review is unavailable.');
    }
    const effective = effectiveFor(type, draft.policy, state);
    const review = {
      actorId: identity.user.id,
      sessionId: identity.session.id,
      type,
      id,
      teamId,
      revision: current.revision,
      platformRevision: state.platform.revision,
      contextTeamRevision: state.team?.revision ?? null,
      policy: draft.policy,
      effective,
    };
    if (preview) {
      return send(res, 200, { previewToken: createToken(secret, review), policy: draft.policy, effective, revision: current.revision, usage });
    }
    if (!seenReview(secret, draft.previewToken, review)) throw previewRequired();
    const saved = await database.saveScopedAiPolicy({
      type, id, revision: draft.revision, policy: draft.policy, actorId: identity.user.id,
      platformRevision: state.platform.revision,
      ...(teamId ? { contextTeamId: teamId, contextTeamRevision: state.team.revision } : {}),
    });
    return send(res, 200, detail(saved));
  } catch (error) {
    if (error instanceof PolicyRequestError || error instanceof ScopedAiPolicyError) {
      if (error.status === 413) req.resume?.();
      return reject(res, error.status, error.code, error.message);
    }
    if (error?.status === 409 && ['AI_SETTINGS_CONFLICT', 'AI_POLICY_CONTEXT_CHANGED'].includes(error.code)) {
      const stale = conflict();
      return reject(res, stale.status, stale.code, stale.message);
    }
    if (error?.status === 404 && error.code === 'AI_POLICY_TARGET_NOT_FOUND') {
      return reject(res, 404, error.code, 'That account or team is no longer available.');
    }
    if (error?.status === 429) return reject(res, 429, 'RATE_LIMITED', 'Wait a minute before reviewing or saving again.');
    return reject(res, 503, 'AI_SETTINGS_UNAVAILABLE', 'AI policy controls are temporarily unavailable. Try again shortly.');
  }
}
