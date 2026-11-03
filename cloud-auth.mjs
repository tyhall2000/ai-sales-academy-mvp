import { randomUUID } from 'node:crypto';
import { betterAuth } from 'better-auth';
import { toNodeHandler, fromNodeHeaders } from 'better-auth/node';
import { waitUntil } from '@vercel/functions';
import { allowedHostedOrigins } from './cloud-security.mjs';
import { AUTH_TABLES, migrateAcademyAuth } from './cloud-auth-schema.mjs';
import { authConfiguration } from './auth-configuration.mjs';
import { createAccountEmailDelivery } from './account-email.mjs';
import { createCloudPostgresPool } from './cloud-pg.mjs';

export class CloudAuthError extends Error {
  constructor(status = 503, code = 'AUTH_UNAVAILABLE', message = 'Sign-in is temporarily unavailable. Please try again later.') { super(message); this.name = 'CloudAuthError'; this.status = status; this.code = code; }
}

// Expose only the browser flows that the Academy actually implements. Better
// Auth also supplies token-export and account-management APIs; forwarding its
// whole router would make those available even though this app never needs them.
const BROWSER_AUTH_GET = new Set([
  '/api/auth/ok', '/api/auth/get-session', '/api/auth/callback/google',
  '/api/auth/error', '/api/auth/verify-email',
]);
const BROWSER_AUTH_POST = new Set([
  '/api/auth/sign-up/email', '/api/auth/sign-in/email', '/api/auth/sign-in/social',
  '/api/auth/sign-out', '/api/auth/request-password-reset',
  '/api/auth/send-verification-email', '/api/auth/reset-password',
]);

function browserAuthRoute(method, path) {
  if (method === 'GET') return BROWSER_AUTH_GET.has(path) || /^\/api\/auth\/reset-password\/[a-zA-Z0-9_-]+$/.test(path);
  return method === 'POST' && BROWSER_AUTH_POST.has(path);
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

export function buildAcademyAuthOptions({ env = process.env, pool, origins, sendAccountEmail } = {}) {
  const trustedOrigins = exactOrigins(env, origins);
  const secret = env.BETTER_AUTH_SECRET || env.ACADEMY_SESSION_SECRET;
  if (typeof secret !== 'string' || secret.length < 32) throw new CloudAuthError();
  const canonical = env.BETTER_AUTH_URL || env.APP_ORIGIN || trustedOrigins[0];
  if (!trustedOrigins.includes(canonical)) throw new CloudAuthError();
  const secure = trustedOrigins.every((origin) => origin.startsWith('https://'));
  const capabilities = authConfiguration(env);
  const emailEnabled = capabilities.email.enabled && typeof sendAccountEmail === 'function';
  const send = (kind) => async ({ user, url }) => { await sendAccountEmail({ kind, to: user.email, name: user.name, url }); };
  return {
    appName: 'AI Sales Academy', database: pool, secret,
    basePath: '/api/auth',
    baseURL: { allowedHosts: trustedOrigins.map((origin) => new URL(origin).host), protocol: secure ? 'https' : 'auto', fallback: canonical },
    trustedOrigins,
    emailAndPassword: {
      enabled: true, minPasswordLength: 10, maxPasswordLength: 128,
      requireEmailVerification: emailEnabled, autoSignIn: !emailEnabled,
      resetPasswordTokenExpiresIn: 30 * 60, revokeSessionsOnPasswordReset: true,
      ...(emailEnabled ? { sendResetPassword: send('password-reset') } : {}),
    },
    ...(emailEnabled ? { emailVerification: {
      sendVerificationEmail: send('verification'), sendOnSignUp: true, sendOnSignIn: true,
      // Verification confirms an address; explicit sign-in chooses the account.
      // A forwarded verification link must never replace another user's cookie.
      autoSignInAfterVerification: false, expiresIn: 60 * 60,
    } } : {}),
    socialProviders: capabilities.socialProviders.google ? { google: {
      clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET,
      scope: ['openid', 'email', 'profile'], disableDefaultScope: true,
      prompt: 'select_account', accessType: 'online', includeGrantedScopes: false,
      // Google supplies a signed email_verified claim. Unverified provider
      // addresses cannot gain access.
      requireEmailVerification: true,
    } } : {},
    user: { modelName: AUTH_TABLES.user, deleteUser: { enabled: false } },
    session: { modelName: AUTH_TABLES.session, expiresIn: 30 * 24 * 60 * 60, updateAge: 24 * 60 * 60, cookieCache: { enabled: false } },
    account: { modelName: AUTH_TABLES.account, accountLinking: { enabled: false }, encryptOAuthTokens: true },
    verification: { modelName: AUTH_TABLES.verification },
    rateLimit: {
      enabled: true, storage: 'database', modelName: AUTH_TABLES.rateLimit, window: 60, max: 60,
      customRules: {
        '/sign-in/email': { window: 60, max: 10 }, '/sign-up/email': { window: 60, max: 5 },
        '/request-password-reset': { window: 60, max: 3 }, '/send-verification-email': { window: 60, max: 3 },
        '/reset-password': { window: 60, max: 5 },
      },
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
export function createAcademyAuth({ env = process.env, pool: suppliedPool, origins, emailDelivery = createAccountEmailDelivery({ env }) } = {}) {
  const trustedOrigins = exactOrigins(env, origins);
  const canonical = env.BETTER_AUTH_URL || env.APP_ORIGIN || trustedOrigins[0];
  const config = authConfiguration(env);
  const emailReady = config.email.enabled && emailDelivery?.enabled === true && typeof emailDelivery.send === 'function';
  const configuration = () => ({ email: { enabled: emailReady, verificationRequired: emailReady }, socialProviders: { google: config.socialProviders.google } });
  let pool = suppliedPool;
  let auth;
  let nodeHandler;
  let initialized;
  let closed = false;
  let closing;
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
    if (closed) return Promise.reject(unavailable());
    if (!initialized) initialized = (async () => {
      try {
        if (!pool) {
          pool = createCloudPostgresPool({ env });
        }
        const sendAccountEmail = emailReady ? async (message) => {
          const delivery = Promise.resolve().then(() => emailDelivery.send(message));
          if (env.VERCEL) waitUntil(delivery.catch(() => { console.error('Account email delivery failed'); }));
          else await delivery;
        } : undefined;
        auth ??= betterAuth(buildAcademyAuthOptions({ env, pool, origins: trustedOrigins, sendAccountEmail }));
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
      const path = new URL(req.url, trustedOrigins[0]).pathname.replace(/\/$/, '');
      if (path === '/api/auth/link-social') return fail(res, 403, 'ACCOUNT_LINKING_DISABLED', 'Account linking is not available. Sign in using the method you used to create this account.');
      if (!browserAuthRoute(req.method, path)) return fail(res, 404, 'AUTH_ROUTE_NOT_FOUND', 'This account action is not available.');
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
      if (req.method === 'POST' && ['/api/auth/request-password-reset', '/api/auth/send-verification-email', '/api/auth/reset-password'].includes(path) && !emailReady) return fail(res, 503, 'EMAIL_SETUP_REQUIRED', 'Account email delivery will be available after the owner connects a verified sender.');
      if (/^\/api\/auth\/callback\/google$/.test(path) && !config.socialProviders.google) return fail(res, 503, 'GOOGLE_SETUP_REQUIRED', 'Google sign-in has not been connected yet.');
      if (req.method === 'POST' && path === '/api/auth/sign-in/social') {
        let body;
        try { body = JSON.parse(req.body || '{}'); } catch { return fail(res, 400, 'INVALID_AUTH_REQUEST', 'Check this sign-in request and try again.'); }
        if (body.provider !== 'google' || !config.socialProviders.google) return fail(res, 503, 'GOOGLE_SETUP_REQUIRED', 'Google sign-in has not been connected yet.');
        // Only browser authorization-code sign-in is exposed. Keep scopes and
        // refresh-token requests server-owned, even for a hand-written request.
        delete body.idToken; delete body.scopes; delete body.additionalParams;
        req.body = JSON.stringify(body);
        req.headers['content-length'] = String(Buffer.byteLength(req.body));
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

  async function verifyCurrentPassword(req, password) {
    if (!permitted(req) || !req.headers.cookie || typeof password !== 'string' || password.length < 10 || password.length > 128) return false;
    try {
      await initialize();
      const result = await auth.api.verifyPassword({ body: { password }, headers: fromNodeHeaders(req.headers) });
      return result?.status === true;
    } catch { return false; }
  }

  async function requestPasswordResetForUser({ userId, email } = {}) {
    if (!emailReady) throw new CloudAuthError(503, 'EMAIL_SETUP_REQUIRED', 'Account email delivery will be available after the owner connects a verified sender.');
    if (typeof userId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(userId) || typeof email !== 'string' || email.length > 254) throw unavailable();
    try {
      await initialize();
      const target = await pool.query('SELECT id FROM "academy_auth_user" WHERE id = $1 AND lower(email) = lower($2)', [userId, email]);
      if (target.rows.length) await auth.api.requestPasswordReset({ body: { email, redirectTo: new URL('/reset-password', canonical).href } });
      return { status: true, message: 'If the account can receive email, a password reset message will be sent.' };
    } catch { throw unavailable(); }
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

  function close() {
    if (!closing) {
      closed = true;
      closing = (async () => {
        if (initialized) await initialized.catch(() => {});
        if (!suppliedPool && pool) await pool.end();
      })();
    }
    return closing;
  }

  return { initialize, handle, getSession, configuration, verifyCurrentPassword, requestPasswordResetForUser, close };
}
