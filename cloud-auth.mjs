import { randomUUID } from 'node:crypto';
import { betterAuth } from 'better-auth';
import { toNodeHandler, fromNodeHeaders } from 'better-auth/node';
import pg from 'pg';
import { attachDatabasePool } from '@vercel/functions';
import { allowedHostedOrigins } from './cloud-security.mjs';
import { AUTH_TABLES, migrateAcademyAuth } from './cloud-auth-schema.mjs';

export class CloudAuthError extends Error {
  constructor(status = 503, code = 'AUTH_UNAVAILABLE', message = 'Sign-in is temporarily unavailable. Please try again later.') { super(message); this.name = 'CloudAuthError'; this.status = status; this.code = code; }
}

function exactOrigins(env, input) {
  const entries = input ? [...input] : [...allowedHostedOrigins(env)];
  if (!entries.length) throw new CloudAuthError();
  for (const value of entries) {
    let parsed;
    try { parsed = new URL(value); } catch { throw new CloudAuthError(); }
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
    if (parsed.origin !== value || value.includes('*') || (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && local && env.NODE_ENV !== 'production'))) throw new CloudAuthError();
  }
  return [...new Set(entries)];
}

export function buildAcademyAuthOptions({ env = process.env, pool, origins } = {}) {
  const trustedOrigins = exactOrigins(env, origins);
  const secret = env.BETTER_AUTH_SECRET || env.ACADEMY_SESSION_SECRET;
  if (typeof secret !== 'string' || secret.length < 32) throw new CloudAuthError();
  const canonical = env.BETTER_AUTH_URL || env.APP_ORIGIN || trustedOrigins[0];
  if (!trustedOrigins.includes(canonical)) throw new CloudAuthError();
  const secure = trustedOrigins.every((origin) => origin.startsWith('https://'));
  return {
    appName: 'AI Sales Academy', database: pool, secret,
    basePath: '/api/auth',
    baseURL: { allowedHosts: trustedOrigins.map((origin) => new URL(origin).host), protocol: secure ? 'https' : 'auto', fallback: canonical },
    trustedOrigins,
    emailAndPassword: { enabled: true, minPasswordLength: 10, maxPasswordLength: 128, requireEmailVerification: false, autoSignIn: true },
    user: { modelName: AUTH_TABLES.user, deleteUser: { enabled: false } },
    session: { modelName: AUTH_TABLES.session, expiresIn: 30 * 24 * 60 * 60, updateAge: 24 * 60 * 60, cookieCache: { enabled: false } },
    account: { modelName: AUTH_TABLES.account, accountLinking: { enabled: false } },
    verification: { modelName: AUTH_TABLES.verification },
    rateLimit: {
      enabled: true, storage: 'database', modelName: AUTH_TABLES.rateLimit, window: 60, max: 60,
      customRules: { '/sign-in/email': { window: 60, max: 10 }, '/sign-up/email': { window: 60, max: 5 } },
    },
    advanced: {
      cookiePrefix: 'academy_auth', useSecureCookies: secure,
      defaultCookieAttributes: { httpOnly: true, secure, sameSite: 'lax', path: '/' },
      crossSubDomainCookies: { enabled: false }, trustedProxyHeaders: false,
      ipAddress: { ipAddressHeaders: env.VERCEL ? ['x-vercel-forwarded-for', 'x-real-ip'] : ['x-forwarded-for'] },
      database: { generateId: () => randomUUID() },
    },
    logger: { disabled: true }, telemetry: { enabled: false },
  };
}

/** Server-owned email/password accounts backed by the existing Postgres database. */
export function createAcademyAuth({ env = process.env, pool: suppliedPool, origins } = {}) {
  const trustedOrigins = exactOrigins(env, origins);
  let pool = suppliedPool;
  let auth;
  let nodeHandler;
  let initialized;
  const unavailable = () => new CloudAuthError();
  const permitted = (req) => {
    const host = req?.headers?.host;
    if (typeof host !== 'string') return false;
    const sameHost = trustedOrigins.find((origin) => new URL(origin).host === host);
    return Boolean(sameHost && (req.headers.origin === undefined || req.headers.origin === sameHost));
  };
  const fail = (res, status, code, message) => {
    if (res.headersSent || res.destroyed) return;
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    res.end(JSON.stringify({ code, message }));
  };

  function initialize() {
    if (!initialized) initialized = (async () => {
      try {
        if (!pool) {
          if (!env.DATABASE_URL) throw unavailable();
          pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 3, idleTimeoutMillis: 10000, connectionTimeoutMillis: 10000, allowExitOnIdle: true });
          pool.on('error', () => {});
          if (env.VERCEL) attachDatabasePool(pool);
        }
        auth ??= betterAuth(buildAcademyAuthOptions({ env, pool, origins: trustedOrigins }));
        const result = await migrateAcademyAuth(auth.options);
        nodeHandler = toNodeHandler(auth);
        return result;
      } catch { throw unavailable(); }
    })().catch((error) => { initialized = undefined; throw error; });
    return initialized;
  }

  async function handle(req, res) {
    if (!permitted(req)) return fail(res, 403, 'AUTH_ORIGIN_REJECTED', 'Use this app’s own address to sign in.');
    if (!['GET', 'POST'].includes(req.method)) return fail(res, 405, 'METHOD_NOT_ALLOWED', 'This sign-in endpoint supports GET and POST.');
    if (Number(req.headers['content-length'] || 0) > 16384) return fail(res, 413, 'AUTH_REQUEST_TOO_LARGE', 'This sign-in request is too large.');
    try {
      if (req.method === 'POST') {
        let body;
        if (req.body !== undefined && (!req.readable || req.readableEnded)) body = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
        else {
          const chunks = []; let bytes = 0;
          const iterable = typeof req.iterator === 'function' ? req.iterator({ destroyOnReturn: false }) : req;
          for await (const chunk of iterable) {
            const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            bytes += buffer.length;
            if (bytes > 16384) throw new CloudAuthError(413, 'AUTH_REQUEST_TOO_LARGE', 'This sign-in request is too large.');
            chunks.push(buffer);
          }
          body = Buffer.concat(chunks).toString('utf8');
        }
        if (Buffer.byteLength(body) > 16384) throw new CloudAuthError(413, 'AUTH_REQUEST_TOO_LARGE', 'This sign-in request is too large.');
        // Better Call's installed Node adapter explicitly accepts req.body after
        // the raw stream ends. Preserve its bytes, rather than parsing secrets.
        req.body = body;
      }
      const matchedOrigin = trustedOrigins.find((origin) => new URL(origin).host === req.headers.host);
      req.headers['x-forwarded-proto'] = new URL(matchedOrigin).protocol.slice(0, -1);
      if (req.headers[':authority'] !== undefined) delete req.headers[':authority'];
      await initialize(); await nodeHandler(req, res);
    } catch (error) {
      if (error instanceof CloudAuthError && error.status === 413) {
        res.setHeader('Connection', 'close');
        fail(res, 413, error.code, error.message);
        req.resume?.();
      } else fail(res, 503, 'AUTH_UNAVAILABLE', 'Sign-in is temporarily unavailable. Please try again later.');
    }
  }

  async function getSession(req) {
    if (!permitted(req) || !req.headers.cookie) return null;
    try {
      await initialize();
      const result = await auth.api.getSession({ headers: fromNodeHeaders(req.headers), query: { disableCookieCache: true, disableRefresh: true } });
      const user = result?.user;
      const session = result?.session;
      const expires = session?.expiresAt ? new Date(session.expiresAt).getTime() : 0;
      if (!user || typeof user.id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(user.id) || !session || session.userId !== user.id || typeof session.id !== 'string' || !Number.isFinite(expires) || expires <= Date.now()) return null;
      return {
        user: { id: user.id, name: String(user.name || '').slice(0, 160), email: String(user.email || '').slice(0, 254), emailVerified: user.emailVerified === true },
        session: { id: session.id, userId: user.id, expiresAt: new Date(expires).toISOString() },
      };
    } catch { throw unavailable(); }
  }

  return { initialize, handle, getSession, close: async () => { if (!suppliedPool && pool) await pool.end(); } };
}
