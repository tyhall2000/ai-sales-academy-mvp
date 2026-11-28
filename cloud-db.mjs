import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createCloudPostgresPool, postgresSql } from './cloud-pg.mjs';

export class CloudDatabaseError extends Error {
  constructor(status, code, message) { super(message); this.name = 'CloudDatabaseError'; this.status = status; this.code = code; }
}

const unavailable = () => new CloudDatabaseError(503, 'CLOUD_STORAGE_UNAVAILABLE', 'Demo storage is temporarily unavailable. Your saved work has not been intentionally cleared. Try again later.');
const conflict = () => new CloudDatabaseError(409, 'CLOUD_STATE_CONFLICT', 'This practice changed or its editing lock expired. Refresh before trying again.');
const validId = (value) => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
const copy = (value) => structuredClone(value);
const tokenHash = (token) => createHash('sha256').update(token).digest('hex');

/** One-shot parameterized SQL; callers own a workspace lease for every mutation. */
export function createCloudDatabase({ sql: suppliedSql, pool: suppliedPool, env = process.env, createPool = createCloudPostgresPool } = {}) {
  let client = suppliedSql;
  let pool = suppliedPool;
  let initialized;
  let closed = false;
  let closing;
  const getSql = () => {
    if (closed) throw unavailable();
    if (!client) {
      try { pool ??= createPool({ env }); client = postgresSql(pool); } catch { throw unavailable(); }
    }
    return client;
  };
  const protect = async (operation) => {
    try { return await operation(); }
    catch (error) { if (error instanceof CloudDatabaseError) throw error; throw unavailable(); }
  };
  const ids = (workspaceId, holder) => {
    if (!validId(workspaceId) || (holder !== undefined && !validId(holder))) throw new CloudDatabaseError(400, 'CLOUD_INVALID_WORKSPACE', 'The demo workspace could not be identified. Refresh this page.');
  };

  // A trivial read so a scheduled health check counts as database activity
  // on every call, not only when a new server instance initialises.
  function ping() { return protect(async () => { await initialize(); const sql = getSql(); await sql`SELECT 1`; }); }

  function initialize() {
    if (closed) return Promise.reject(unavailable());
    if (!initialized) initialized = protect(async () => {
      const sql = getSql();
      await sql`CREATE TABLE IF NOT EXISTS academy_workspaces (
        workspace_id text PRIMARY KEY, state jsonb NOT NULL,
        version bigint NOT NULL DEFAULT 0, updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
      )`;
      await sql`CREATE TABLE IF NOT EXISTS academy_account_workspaces (
        user_id text PRIMARY KEY, workspace_id text NOT NULL UNIQUE,
        created_at timestamptz NOT NULL DEFAULT clock_timestamp()
      )`;
      await sql`CREATE TABLE IF NOT EXISTS academy_leases (
        workspace_id text PRIMARY KEY, holder text NOT NULL, expires_at timestamptz NOT NULL
      )`;
      await sql`CREATE TABLE IF NOT EXISTS academy_live_tickets (
        token_hash text PRIMARY KEY, workspace_id text NOT NULL,
        ticket jsonb NOT NULL, expires_at timestamptz NOT NULL
      )`;
      await sql`CREATE INDEX IF NOT EXISTS academy_live_tickets_workspace_expiry ON academy_live_tickets (workspace_id, expires_at)`;
      await sql`CREATE TABLE IF NOT EXISTS academy_daily_usage (
        usage_day date PRIMARY KEY, requests integer NOT NULL
      )`;
      await sql`CREATE TABLE IF NOT EXISTS academy_rate_usage (
        workspace_id text NOT NULL, usage_minute timestamptz NOT NULL,
        requests integer NOT NULL, PRIMARY KEY (workspace_id, usage_minute)
      )`;
    }).catch((error) => { initialized = undefined; throw error; });
    return initialized;
  }

  async function acquireLease(workspaceId, holder, seconds = 90) {
    ids(workspaceId, holder);
    if (!validId(holder) || !Number.isInteger(seconds) || seconds < 1 || seconds > 900) throw new CloudDatabaseError(400, 'CLOUD_INVALID_LEASE', 'The demo editing lock could not be prepared.');
    return protect(async () => {
      await initialize(); const sql = getSql();
      const rows = await sql`INSERT INTO academy_leases (workspace_id, holder, expires_at)
        VALUES (${workspaceId}, ${holder}, clock_timestamp() + (${seconds} * interval '1 second'))
        ON CONFLICT (workspace_id) DO UPDATE SET holder = EXCLUDED.holder, expires_at = EXCLUDED.expires_at
        WHERE academy_leases.expires_at <= clock_timestamp() OR academy_leases.holder = EXCLUDED.holder
        RETURNING holder`;
      return rows.length > 0;
    });
  }

  async function releaseLease(workspaceId, holder) {
    ids(workspaceId, holder);
    if (!validId(holder)) throw conflict();
    return protect(async () => {
      await initialize(); const sql = getSql();
      const rows = await sql`DELETE FROM academy_leases WHERE workspace_id = ${workspaceId} AND holder = ${holder} RETURNING holder`;
      return rows.length > 0;
    });
  }

  function persistence(workspaceId, holder) {
    ids(workspaceId, holder);
    let version = null;
    let hasRead = false;
    return {
      async readState(fallback) {
        return protect(async () => {
          await initialize(); const sql = getSql();
          const rows = await sql`SELECT w.state, w.version, l.holder AS lease_holder
            FROM (SELECT 1) AS seed
            LEFT JOIN academy_workspaces AS w ON w.workspace_id = ${workspaceId}
            LEFT JOIN academy_leases AS l ON l.workspace_id = ${workspaceId} AND l.holder = ${holder ?? ''} AND l.expires_at > clock_timestamp()`;
          const row = rows[0] ?? {};
          if (holder && row.lease_holder !== holder) throw conflict();
          version = row.version == null ? null : Number(row.version);
          hasRead = true;
          const state = copy(row.state ?? fallback);
          // A new writer can hold this lease only after the previous writer ended
          // or expired. Read-only GETs must never pretend an ongoing call ended.
          if (holder && Array.isArray(state?.sessions)) for (const session of state.sessions) {
            if (session.status === 'assessing') session.status = 'active';
            if (session.liveCall?.active) session.liveCall = { ...session.liveCall, active: false, reason: 'previous_connection_ended' };
          }
          return state;
        });
      },
      async writeState(snapshot) {
        if (!holder) throw new CloudDatabaseError(403, 'CLOUD_READ_ONLY', 'This demo request cannot change saved practice data.');
        if (!hasRead) throw conflict();
        return protect(async () => {
          await initialize(); const sql = getSql();
          const serialized = JSON.stringify(snapshot);
          let rows;
          if (version === null) rows = await sql`INSERT INTO academy_workspaces (workspace_id, state, version)
            SELECT ${workspaceId}, ${serialized}::jsonb, 0 FROM academy_leases
            WHERE workspace_id = ${workspaceId} AND holder = ${holder} AND expires_at > clock_timestamp()
            ON CONFLICT (workspace_id) DO NOTHING RETURNING version`;
          else rows = await sql`UPDATE academy_workspaces AS w SET state = ${serialized}::jsonb, version = w.version + 1, updated_at = clock_timestamp()
            WHERE w.workspace_id = ${workspaceId} AND w.version = ${version}
              AND EXISTS (SELECT 1 FROM academy_leases AS l WHERE l.workspace_id = ${workspaceId} AND l.holder = ${holder} AND l.expires_at > clock_timestamp())
            RETURNING w.version`;
          if (!rows.length) throw conflict();
          version = Number(rows[0].version);
        });
      },
    };
  }

  async function issueTicket(workspaceId, ticket) {
    ids(workspaceId);
    if (!ticket || !validId(ticket.sessionId) || typeof ticket.model !== 'string' || ticket.model.length > 160 || typeof ticket.voice !== 'string' || ticket.voice.length > 64 || !Number.isFinite(ticket.expiresAt) || ticket.expiresAt <= Date.now() || ticket.expiresAt > Date.now() + 120000) throw new CloudDatabaseError(400, 'CLOUD_INVALID_TICKET', 'The private call connection could not be prepared.');
    return protect(async () => {
      await initialize(); const sql = getSql();
      const token = randomBytes(32).toString('base64url');
      const hash = tokenHash(token);
      const value = JSON.stringify({ sessionId: ticket.sessionId, model: ticket.model, voice: ticket.voice, expiresAt: ticket.expiresAt });
      await sql`WITH expired AS (DELETE FROM academy_live_tickets WHERE workspace_id = ${workspaceId} AND expires_at <= clock_timestamp())
        INSERT INTO academy_live_tickets (token_hash, workspace_id, ticket, expires_at)
        VALUES (${hash}, ${workspaceId}, ${value}::jsonb, to_timestamp(${ticket.expiresAt} / 1000.0))`;
      return token;
    });
  }

  async function consumeTicket(workspaceId, token) {
    ids(workspaceId);
    if (typeof token !== 'string' || !/^[a-zA-Z0-9_-]{43}$/.test(token)) return null;
    return protect(async () => {
      await initialize(); const sql = getSql();
      const rows = await sql`DELETE FROM academy_live_tickets
        WHERE token_hash = ${tokenHash(token)} AND workspace_id = ${workspaceId} AND expires_at > clock_timestamp()
        RETURNING ticket`;
      return rows[0]?.ticket ? copy(rows[0].ticket) : null;
    });
  }

  async function reserveRequest({ dailyLimit = 60 } = {}) {
    if (!Number.isInteger(dailyLimit) || dailyLimit < 1 || dailyLimit > 100000) throw new CloudDatabaseError(400, 'CLOUD_INVALID_LIMIT', 'The demo usage limit could not be checked.');
    return protect(async () => {
      await initialize(); const sql = getSql();
      const rows = await sql`INSERT INTO academy_daily_usage (usage_day, requests)
        VALUES ((clock_timestamp() AT TIME ZONE 'UTC')::date, 1)
        ON CONFLICT (usage_day) DO UPDATE SET requests = academy_daily_usage.requests + 1
        WHERE academy_daily_usage.requests < ${dailyLimit}
        RETURNING requests`;
      if (!rows.length) throw new CloudDatabaseError(429, 'CLOUD_DAILY_LIMIT', 'This demo has reached its shared daily usage limit. Return later or use the clearly labeled walkthrough.');
      return { requests: Number(rows[0].requests), limit: dailyLimit };
    });
  }

  async function rateRequest(workspaceId, limit = 45) {
    ids(workspaceId);
    if (!Number.isInteger(limit) || limit < 1 || limit > 10000) throw new CloudDatabaseError(400, 'CLOUD_INVALID_LIMIT', 'The demo request limit could not be checked.');
    return protect(async () => {
      await initialize(); const sql = getSql();
      const rows = await sql`INSERT INTO academy_rate_usage (workspace_id, usage_minute, requests)
        VALUES (${workspaceId}, date_trunc('minute', clock_timestamp()), 1)
        ON CONFLICT (workspace_id, usage_minute) DO UPDATE SET requests = academy_rate_usage.requests + 1
        WHERE academy_rate_usage.requests < ${limit}
        RETURNING requests`;
      if (!rows.length) throw new CloudDatabaseError(429, 'CLOUD_RATE_LIMIT', 'Too many demo requests. Wait a minute before trying again.');
      return { requests: Number(rows[0].requests), limit };
    });
  }

  /** Only pass a legacy ID recovered from the server-verified signed cookie. */
  async function accountWorkspace(userId, legacyWorkspaceId) {
    if (!validId(userId)) throw new CloudDatabaseError(401, 'CLOUD_ACCOUNT_REQUIRED', 'Sign in to open your saved practice workspace.');
    return protect(async () => {
      await initialize(); const sql = getSql();
      const existing = await sql`SELECT workspace_id FROM academy_account_workspaces WHERE user_id = ${userId}`;
      if (existing[0]?.workspace_id) return existing[0].workspace_id;
      const validLegacy = typeof legacyWorkspaceId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(legacyWorkspaceId);
      if (validLegacy) {
        // Both user and workspace uniqueness apply. A concurrent existing user
        // keeps its original workspace; a workspace claimed by someone else is
        // never merged into this account.
        const claimed = await sql`INSERT INTO academy_account_workspaces (user_id, workspace_id)
          VALUES (${userId}, ${legacyWorkspaceId}) ON CONFLICT DO NOTHING RETURNING workspace_id`;
        if (claimed[0]?.workspace_id) return claimed[0].workspace_id;
      }
      const freshId = randomUUID();
      const assigned = await sql`INSERT INTO academy_account_workspaces (user_id, workspace_id)
        VALUES (${userId}, ${freshId}) ON CONFLICT (user_id) DO UPDATE SET user_id = EXCLUDED.user_id
        RETURNING workspace_id`;
      if (!assigned[0]?.workspace_id) throw conflict();
      return assigned[0].workspace_id;
    });
  }

  function close() {
    if (!closing) {
      closed = true;
      closing = (async () => {
        if (initialized) await initialized.catch(() => {});
        if (!suppliedPool && !suppliedSql && pool) await pool.end();
      })();
    }
    return closing;
  }

  return { initialize, ping, acquireLease, releaseLease, persistence, issueTicket, consumeTicket, reserveRequest, rateRequest, accountWorkspace, close };
}
