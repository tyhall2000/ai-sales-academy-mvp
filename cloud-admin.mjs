import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { createCloudPostgresPool } from './cloud-pg.mjs';

export class AcademyAdminError extends Error {
  constructor(status, code, message) { super(message); this.name = 'AcademyAdminError'; this.status = status; this.code = code; }
}

const ACTIONS = new Set(['suspend', 'reinstate', 'cancel-access', 'revoke-sessions', 'send-password-reset', 'set-plan-label', 'delete-user']);
const validId = (value) => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
const cleanEmail = (value) => typeof value === 'string' ? value.trim().toLowerCase() : '';
const unavailable = () => new AcademyAdminError(503, 'ADMIN_UNAVAILABLE', 'Account management is temporarily unavailable. Please try again later.');
const fail = (status, code, message) => { throw new AcademyAdminError(status, code, message); };
function text(value, name, limit, required = false) {
  if (value === undefined && !required) return '';
  if (typeof value !== 'string' || value.trim().length > limit || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value) || (required && !value.trim())) fail(400, 'INVALID_ADMIN_INPUT', `${name} must be ${required ? 'nonempty ' : ''}text of at most ${limit} characters.`);
  return value.trim();
}
function pagination(input = {}) {
  const page = Number(input.page ?? 1);
  const pageSize = Number(input.pageSize ?? 25);
  if (!Number.isInteger(page) || page < 1 || page > 100000 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 50) fail(400, 'INVALID_ADMIN_PAGE', 'Choose a valid page and a page size between 1 and 50.');
  return { page, pageSize, offset: (page - 1) * pageSize };
}

/** Owner privileges are server-owned. Signup order and client role fields have no effect. */
export function createAcademyAdmin({ env = process.env, pool: suppliedPool, sendPasswordReset } = {}) {
  let pool = suppliedPool;
  let initialized;
  let closed = false;
  let closing;
  const ownerId = validId(env.ACADEMY_OWNER_USER_ID) ? env.ACADEMY_OWNER_USER_ID : '';
  const ownerEmail = cleanEmail(env.ACADEMY_OWNER_EMAIL);
  const setupSecret = typeof env.ACADEMY_OWNER_SETUP_SECRET === 'string' && env.ACADEMY_OWNER_SETUP_SECRET.trim().length >= 32 ? env.ACADEMY_OWNER_SETUP_SECRET.trim() : '';
  const protect = async (operation) => {
    try { return await operation(); }
    catch (error) { if (error instanceof AcademyAdminError) throw error; throw unavailable(); }
  };
  const getPool = () => {
    if (closed) throw unavailable();
    if (!pool) {
      pool = createCloudPostgresPool({ env });
    }
    return pool;
  };
  const identityUser = (identity) => {
    const user = identity?.user;
    const session = identity?.session;
    if (!user || !validId(user.id) || !session || session.userId !== user.id || !Number.isFinite(new Date(session.expiresAt).getTime()) || new Date(session.expiresAt).getTime() <= Date.now()) fail(401, 'AUTH_REQUIRED', 'Sign in to manage this account.');
    return user;
  };
  const matchesOwner = (user, boundId, reserveEmail = false) => Boolean(
    (ownerId && user.id === ownerId) || (boundId && user.id === boundId) ||
    (ownerEmail && cleanEmail(user.email) === ownerEmail && (reserveEmail || user.emailVerified === true)),
  );

  function initialize() {
    if (closed) return Promise.reject(unavailable());
    if (!initialized) initialized = protect(async () => {
      const database = getPool();
      await database.query(`CREATE TABLE IF NOT EXISTS academy_owner_binding (
        singleton integer PRIMARY KEY CHECK (singleton = 1), user_id text NOT NULL UNIQUE,
        created_at timestamptz NOT NULL DEFAULT clock_timestamp()
      )`);
      await database.query(`CREATE TABLE IF NOT EXISTS academy_admin_accounts (
        user_id text PRIMARY KEY, status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'access_canceled')),
        reason text NOT NULL DEFAULT '', plan_label text NOT NULL DEFAULT 'Prototype demo',
        updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
      )`);
      await database.query(`CREATE TABLE IF NOT EXISTS academy_admin_audit (
        id text PRIMARY KEY, actor_user_id text NOT NULL, target_user_id text NOT NULL,
        action text NOT NULL, reason text NOT NULL DEFAULT '', details jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamptz NOT NULL DEFAULT clock_timestamp()
      )`);
      await database.query('CREATE INDEX IF NOT EXISTS academy_admin_audit_created ON academy_admin_audit (created_at DESC, id)');
    }).catch((error) => { initialized = undefined; throw error; });
    return initialized;
  }

  async function getAccess(identity) {
    const user = identityUser(identity);
    return protect(async () => {
      await initialize();
      const result = await getPool().query(`SELECT
        (SELECT user_id FROM academy_owner_binding WHERE singleton = 1) AS owner_user_id,
        COALESCE((SELECT status FROM academy_admin_accounts WHERE user_id = $1), 'active') AS status`, [user.id]);
      const row = result.rows[0] ?? {};
      const isOwner = matchesOwner(user, row.owner_user_id);
      const ownerAssigned = Boolean(ownerId || ownerEmail || row.owner_user_id);
      const status = isOwner ? 'active' : (['active', 'suspended', 'access_canceled'].includes(row.status) ? row.status : 'suspended');
      const ownerSetupAvailable = !ownerAssigned && Boolean(setupSecret);
      return { allowed: status === 'active', status, isOwner, ownerAssigned, ownerSetupAvailable, canClaimOwner: ownerSetupAvailable && user.emailVerified === true };
    });
  }

  async function requireOwner(identity) {
    const user = identityUser(identity);
    if (!(await getAccess(identity)).isOwner) fail(403, 'OWNER_REQUIRED', 'Only the configured Academy owner can use account management.');
    return user;
  }

  async function audit(client, actor, target, action, reason, details = {}) {
    await client.query('INSERT INTO academy_admin_audit (id, actor_user_id, target_user_id, action, reason, details) VALUES ($1, $2, $3, $4, $5, $6::jsonb)', [randomUUID(), actor, target, action, reason, JSON.stringify(details)]);
  }

  async function transaction(operation) {
    return protect(async () => {
      await initialize();
      const client = await getPool().connect();
      try { await client.query('BEGIN'); const output = await operation(client); await client.query('COMMIT'); return output; }
      catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error; }
      finally { client.release(); }
    });
  }

  async function claimOwner(identity, setupCode, { recentlyReauthenticated = false } = {}) {
    const user = identityUser(identity);
    if (user.emailVerified !== true) fail(403, 'VERIFIED_EMAIL_REQUIRED', 'Verify your email before activating owner access.');
    if (!recentlyReauthenticated) fail(403, 'RECENT_REAUTH_REQUIRED', 'Confirm your current password before activating owner access.');
    if (ownerId || ownerEmail) fail(409, 'OWNER_ALREADY_ASSIGNED', 'The owner is configured on the server.');
    if (!setupSecret || typeof setupCode !== 'string' || setupCode.length > 256) fail(403, 'OWNER_SETUP_REJECTED', 'The private owner activation code is unavailable or incorrect.');
    const expected = createHash('sha256').update(setupSecret).digest();
    const supplied = createHash('sha256').update(setupCode.trim()).digest();
    if (!timingSafeEqual(expected, supplied)) fail(403, 'OWNER_SETUP_REJECTED', 'The private owner activation code is unavailable or incorrect.');
    return transaction(async (client) => {
      const inserted = await client.query('INSERT INTO academy_owner_binding (singleton, user_id) VALUES (1, $1) ON CONFLICT (singleton) DO NOTHING RETURNING user_id', [user.id]);
      if (!inserted.rows.length) fail(409, 'OWNER_ALREADY_ASSIGNED', 'Owner access has already been activated. It cannot be reassigned from this page.');
      await audit(client, user.id, user.id, 'claim-owner', '', { method: 'private_activation' });
      return { ownerAssigned: true, isOwner: true, message: 'Owner access activated for this verified account.' };
    });
  }

  async function listUsers(identity, input = {}) {
    await requireOwner(identity);
    const { page, pageSize, offset } = pagination(input);
    const search = text(input.search, 'Search', 160);
    const pattern = `%${search.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;
    return protect(async () => {
      const database = getPool();
      const where = `($1 = '' OR u.email ILIKE $2 ESCAPE '\\' OR u.name ILIKE $2 ESCAPE '\\' OR u.id = $1)`;
      const count = await database.query(`SELECT COUNT(*) AS total FROM academy_auth_user AS u WHERE ${where}`, [search, pattern]);
      const result = await database.query(`SELECT u.id, u.name, u.email, u."emailVerified", u."createdAt",
          COALESCE(a.status, 'active') AS status, COALESCE(a.plan_label, 'Prototype demo') AS plan_label,
          COALESCE(a.reason, '') AS reason, (SELECT user_id FROM academy_owner_binding WHERE singleton = 1) AS owner_user_id
        FROM academy_auth_user AS u LEFT JOIN academy_admin_accounts AS a ON a.user_id = u.id
        WHERE ${where} ORDER BY u."createdAt" DESC, u.id LIMIT $3 OFFSET $4`, [search, pattern, pageSize, offset]);
      const total = Number(count.rows[0]?.total ?? 0);
      const users = result.rows.map((row) => ({
        id: row.id, name: row.name, email: row.email, emailVerified: row.emailVerified === true,
        createdAt: row.createdAt, status: row.status, reason: row.reason, planLabel: row.plan_label,
        isOwner: matchesOwner(row, row.owner_user_id, true), billingManaged: false,
      }));
      return { users, total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) };
    });
  }

  async function listAudit(identity, input = {}) {
    await requireOwner(identity);
    const { page, pageSize, offset } = pagination(input);
    return protect(async () => {
      const database = getPool();
      const count = await database.query('SELECT COUNT(*) AS total FROM academy_admin_audit');
      const result = await database.query('SELECT id, actor_user_id AS "actorUserId", target_user_id AS "targetUserId", action, reason, details, created_at AS "createdAt" FROM academy_admin_audit ORDER BY created_at DESC, id LIMIT $1 OFFSET $2', [pageSize, offset]);
      const total = Number(count.rows[0]?.total ?? 0);
      return { events: result.rows, total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) };
    });
  }

  async function performAction(identity, input, { recentlyReauthenticated = false } = {}) {
    const actor = await requireOwner(identity);
    if (!input || !ACTIONS.has(input.action) || !validId(input.userId)) fail(400, 'INVALID_ADMIN_ACTION', 'Choose an existing account and a supported action.');
    const { action, userId } = input;
    const reason = text(input.reason, 'Reason', 500, ['suspend', 'cancel-access', 'delete-user'].includes(action));
    const planLabel = action === 'set-plan-label' ? text(input.planLabel, 'Plan label', 60, true) : '';
    if (action === 'delete-user' && !recentlyReauthenticated) fail(403, 'RECENT_REAUTH_REQUIRED', 'Confirm your current password before permanently deleting an account.');
    return transaction(async (client) => {
      const found = await client.query('SELECT u.id, u.email, u."emailVerified", (SELECT user_id FROM academy_owner_binding WHERE singleton = 1) AS owner_user_id FROM academy_auth_user AS u WHERE u.id = $1 FOR UPDATE', [userId]);
      const target = found.rows[0];
      if (!target) fail(404, 'ACCOUNT_NOT_FOUND', 'This account could not be found.');
      if (target.id === actor.id || matchesOwner(target, target.owner_user_id, true)) fail(403, 'OWNER_PROTECTED', 'Owner accounts cannot be changed or removed through account management.');
      const mapped = await client.query('SELECT workspace_id FROM academy_account_workspaces WHERE user_id = $1 FOR UPDATE', [userId]);
      const workspaceId = mapped.rows[0]?.workspace_id;
      let status;
      let details = {};
      let message;
      if (['suspend', 'reinstate', 'cancel-access'].includes(action)) {
        status = { suspend: 'suspended', reinstate: 'active', 'cancel-access': 'access_canceled' }[action];
        await client.query(`INSERT INTO academy_admin_accounts (user_id, status, reason) VALUES ($1, $2, $3)
          ON CONFLICT (user_id) DO UPDATE SET status = EXCLUDED.status, reason = EXCLUDED.reason, updated_at = clock_timestamp()`, [userId, status, reason]);
        if (action !== 'reinstate') {
          await client.query('DELETE FROM academy_auth_session WHERE "userId" = $1', [userId]);
          if (workspaceId) await client.query('DELETE FROM academy_live_tickets WHERE workspace_id = $1', [workspaceId]);
        }
        details = { status, billingChanged: false };
        message = action === 'cancel-access' ? 'Academy access canceled and sessions revoked. No payment subscription or billing was changed.' : action === 'suspend' ? 'Account suspended and sessions revoked.' : 'Academy access reinstated. The user can sign in again.';
      } else if (action === 'revoke-sessions') {
        await client.query('DELETE FROM academy_auth_session WHERE "userId" = $1', [userId]);
        if (workspaceId) await client.query('DELETE FROM academy_live_tickets WHERE workspace_id = $1', [workspaceId]);
        message = 'All existing sessions revoked. The user may sign in again if Academy access is active.';
      } else if (action === 'send-password-reset') {
        if (typeof sendPasswordReset !== 'function') fail(503, 'PASSWORD_RESET_UNAVAILABLE', 'Password reset email is not configured yet.');
        await sendPasswordReset({ userId, email: target.email });
        details = { resetRequested: true };
        message = 'Password reset requested through the configured email service. Passwords are never shown to the owner.';
      } else if (action === 'set-plan-label') {
        await client.query(`INSERT INTO academy_admin_accounts (user_id, plan_label) VALUES ($1, $2)
          ON CONFLICT (user_id) DO UPDATE SET plan_label = EXCLUDED.plan_label, updated_at = clock_timestamp()`, [userId, planLabel]);
        details = { planLabel, billingChanged: false };
        message = 'Prototype plan label updated. No paid entitlement, payment, or subscription was created.';
      } else if (action === 'delete-user') {
        if (input.confirmation !== `DELETE ${target.email}`) fail(400, 'DELETE_CONFIRMATION_REQUIRED', 'Type DELETE followed by the account email exactly to confirm permanent deletion.');
        if (workspaceId) {
          const holder = `delete-${randomUUID()}`;
          const locked = await client.query(`INSERT INTO academy_leases (workspace_id, holder, expires_at)
            VALUES ($1, $2, clock_timestamp() + INTERVAL '15 minutes')
            ON CONFLICT (workspace_id) DO UPDATE SET holder = EXCLUDED.holder, expires_at = EXCLUDED.expires_at
            WHERE academy_leases.expires_at <= clock_timestamp() RETURNING holder`, [workspaceId, holder]);
          if (!locked.rows.length) fail(409, 'ACCOUNT_BUSY', 'This account has an active call or save in progress. End it before permanently deleting the account.');
          await client.query('DELETE FROM academy_live_tickets WHERE workspace_id = $1', [workspaceId]);
          await client.query('DELETE FROM academy_rate_usage WHERE workspace_id = $1', [workspaceId]);
          await client.query('DELETE FROM academy_workspaces WHERE workspace_id = $1', [workspaceId]);
        }
        await client.query('DELETE FROM academy_account_workspaces WHERE user_id = $1', [userId]);
        await client.query('DELETE FROM academy_auth_session WHERE "userId" = $1', [userId]);
        await client.query('DELETE FROM academy_auth_account WHERE "userId" = $1', [userId]);
        await client.query('DELETE FROM academy_auth_verification WHERE value = $1 OR identifier = $2 OR identifier = $1', [userId, target.email]);
        await client.query('DELETE FROM academy_admin_accounts WHERE user_id = $1', [userId]);
        await client.query('DELETE FROM academy_auth_user WHERE id = $1', [userId]);
        details = { deleted: true, workspaceDeleted: Boolean(workspaceId) };
        message = 'Account, sign-in sessions, linked credentials, reset tokens, and saved workspace permanently deleted. A security audit entry is retained.';
      }
      await audit(client, actor.id, userId, action, reason, details);
      return { action, userId, ...(status ? { status } : {}), ...(planLabel ? { planLabel } : {}), ...(action === 'delete-user' ? { deleted: true } : {}), billingChanged: false, message };
    });
  }

  async function handle(req, res, identity, { csrfValid = false, recentlyReauthenticated = false, reauthenticate } = {}) {
    const json = (status, value) => {
      if (res.headersSent || res.destroyed) return;
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      res.end(JSON.stringify(value));
    };
    try {
      const url = new URL(req.url, 'https://academy.invalid');
      if (url.pathname === '/api/admin/access' && req.method === 'GET') return json(200, { access: await getAccess(identity) });
      if (url.pathname === '/api/admin/users' && req.method === 'GET') return json(200, await listUsers(identity, Object.fromEntries(url.searchParams)));
      if (url.pathname === '/api/admin/audit' && req.method === 'GET') return json(200, await listAudit(identity, Object.fromEntries(url.searchParams)));
      if (req.method !== 'POST') fail(404, 'ADMIN_ROUTE_NOT_FOUND', 'This account-management action was not found.');
      identityUser(identity);
      if (!csrfValid) fail(403, 'CSRF_REJECTED', 'Refresh the page before making account changes.');
      const claim = url.pathname === '/api/admin/claim-owner';
      if (!claim) await requireOwner(identity);
      if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) fail(415, 'JSON_REQUIRED', 'Send account changes as JSON.');
      let bytes = 0; const chunks = [];
      const iterable = typeof req.iterator === 'function' ? req.iterator({ destroyOnReturn: false }) : req;
      for await (const chunk of iterable) { const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk); bytes += buffer.length; if (bytes > 16384) fail(413, 'ADMIN_REQUEST_TOO_LARGE', 'This account-management request is too large.'); chunks.push(buffer); }
      let body;
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { fail(400, 'INVALID_ADMIN_INPUT', 'This account-management request could not be read.'); }
      if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, 'INVALID_ADMIN_INPUT', 'This account-management request could not be read.');
      const match = /^\/api\/admin\/users\/([a-zA-Z0-9_-]{1,128})\/actions$/.exec(url.pathname);
      if (!claim && !match) fail(404, 'ADMIN_ROUTE_NOT_FOUND', 'This account-management action was not found.');
      if ((claim || body.action === 'delete-user') && !recentlyReauthenticated && typeof reauthenticate === 'function' && typeof body.currentPassword === 'string') recentlyReauthenticated = await reauthenticate(body.currentPassword) === true;
      if (claim) return json(200, { result: await claimOwner(identity, body.setupCode, { recentlyReauthenticated }) });
      return json(200, { result: await performAction(identity, { action: body.action, userId: match[1], reason: body.reason, planLabel: body.planLabel, confirmation: body.confirmation }, { recentlyReauthenticated }) });
    } catch (error) {
      const known = error instanceof AcademyAdminError;
      if (known && error.status === 413) { res.setHeader?.('Connection', 'close'); req.resume?.(); }
      json(known ? error.status : 503, { error: { code: known ? error.code : 'ADMIN_UNAVAILABLE', message: known ? error.message : unavailable().message } });
    }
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

  return { initialize, getAccess, listUsers, listAudit, performAction, claimOwner, handle, close };
}
