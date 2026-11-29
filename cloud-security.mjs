import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';

const COOKIE_NAME = 'academy_workspace';
const WORKSPACE_SECONDS = 30 * 24 * 60 * 60;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const OWNER_DEMO_ID = /^owner-demo-[0-9a-f]{64}$/;
const ACCOUNT_ID = /^[a-zA-Z0-9_-]{1,128}$/;
const SIGNED_WORKSPACE = /^([0-9a-f-]{36})\.([0-9]{1,12})\.([A-Za-z0-9_-]{43})$/;

function requireSecret(secret) {
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('A workspace signing secret of at least 32 characters is required.');
}

function requireClock(now) {
  if (!Number.isFinite(now) || now < 0) throw new Error('A valid workspace clock is required.');
  return Math.floor(now / 1000);
}

function digest(secret, purpose, value, encoding) {
  return createHmac('sha256', secret).update(`${purpose}:v1:`).update(value).digest(encoding);
}

function configuredOrigin(value, allowBareHost) {
  if (typeof value !== 'string' || value !== value.trim() || /[\s*\\?#]/.test(value)) throw new Error('Hosted origins must be exact HTTPS origins.');
  let parsed;
  try { parsed = new URL(allowBareHost && !value.includes('://') ? `https://${value}` : value); }
  catch { throw new Error('Hosted origins must be exact HTTPS origins.'); }
  const host = parsed.hostname.startsWith('[') ? parsed.hostname.slice(1, -1) : parsed.hostname;
  const hostnameValid = isIP(host) !== 0 || (host.length <= 253 && host.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)));
  if (parsed.protocol !== 'https:' || !hostnameValid || parsed.username || parsed.password || (parsed.pathname !== '/' && parsed.pathname !== '') || parsed.search || parsed.hash) throw new Error('Hosted origins must be exact HTTPS origins.');
  return parsed.origin;
}

/** Exact allowlist. Vercel's URL variables may contain bare deployment hosts. */
export function allowedHostedOrigins(env = process.env) {
  const origins = new Set();
  for (const name of ['APP_ORIGIN', 'VERCEL_URL', 'VERCEL_BRANCH_URL', 'VERCEL_PROJECT_PRODUCTION_URL']) {
    const value = env?.[name];
    if (value === undefined || value === '') continue;
    origins.add(configuredOrigin(value, name !== 'APP_ORIGIN'));
  }
  return origins;
}

/** A browser mutation must come from this request's exact configured HTTPS origin. */
export function authorizeOrigin(req, origins) {
  const headers = req?.headers;
  const host = headers?.host;
  if (typeof host !== 'string' || !host || host !== host.trim()) return false;
  const expected = `https://${host}`;
  const permitted = origins instanceof Set ? origins : new Set();
  if (!permitted.has(expected)) return false;
  try { if (new URL(expected).host !== host) return false; }
  catch { return false; }
  const fetchSite = headers['sec-fetch-site'];
  if (fetchSite !== undefined && (typeof fetchSite !== 'string' || !['same-origin', 'same-site', 'none'].includes(fetchSite.toLowerCase()))) return false;
  const origin = headers.origin;
  return origin === undefined || (typeof origin === 'string' && origin === expected);
}

/** A signed, expiring cookie isolates each browser's hosted demo workspace. */
export function createWorkspaceCookie(secret, now = Date.now()) {
  requireSecret(secret);
  const workspaceId = randomUUID();
  const expires = requireClock(now) + WORKSPACE_SECONDS;
  const payload = `${workspaceId}.${expires}`;
  const signature = digest(secret, 'workspace-cookie', payload, 'base64url');
  return {
    workspaceId,
    cookie: `${COOKIE_NAME}=${payload}.${signature}; Path=/; Max-Age=${WORKSPACE_SECONDS}; Secure; HttpOnly; SameSite=Lax`,
  };
}

/** Missing, duplicate, tampered, or expired cookies never return a workspace ID. */
export function readWorkspaceCookie(cookieHeader, secret, now = Date.now()) {
  requireSecret(secret);
  const current = requireClock(now);
  if (typeof cookieHeader !== 'string' || cookieHeader.length > 8192) return null;
  const values = cookieHeader.split(';').map(part => part.trim()).filter(part => part.startsWith(`${COOKIE_NAME}=`));
  if (values.length !== 1) return null;
  const raw = values[0].slice(COOKIE_NAME.length + 1);
  const match = SIGNED_WORKSPACE.exec(raw);
  if (!match) return null;
  const [, workspaceId, expiry, signature] = match;
  const expires = Number(expiry);
  if (!UUID_V4.test(workspaceId) || !Number.isSafeInteger(expires) || expires <= current) return null;
  const expected = digest(secret, 'workspace-cookie', `${workspaceId}.${expiry}`, 'base64url');
  if (!timingSafeEqual(Buffer.from(signature, 'utf8'), Buffer.from(expected, 'utf8'))) return null;
  return workspaceId;
}

/** This namespace cannot be reached by a normal account or legacy workspace mapping. */
export function ownerDemoWorkspaceId(userId) {
  if (typeof userId !== 'string' || !ACCOUNT_ID.test(userId)) throw new Error('A valid owner account is required.');
  return `owner-demo-${createHash('sha256').update(userId).digest('hex')}`;
}

/** Purpose and workspace separation bind mutations to the active session and workspace. */
export function csrfForWorkspace(workspaceId, secret, sessionId) {
  requireSecret(secret);
  if (typeof workspaceId !== 'string' || !(UUID_V4.test(workspaceId) || OWNER_DEMO_ID.test(workspaceId))) throw new Error('A valid demo workspace is required.');
  if ((sessionId !== undefined || OWNER_DEMO_ID.test(workspaceId)) && (typeof sessionId !== 'string' || !ACCOUNT_ID.test(sessionId))) throw new Error('A valid account session is required.');
  return digest(secret, 'workspace-csrf', sessionId ? `${workspaceId}:${sessionId}` : workspaceId, 'hex');
}
