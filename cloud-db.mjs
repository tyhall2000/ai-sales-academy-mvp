import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createCloudPostgresPool, postgresSql } from './cloud-pg.mjs';
import { platformAiDefaults, validatePlatformAiSettings } from './platform-ai-settings.mjs';

export class CloudDatabaseError extends Error {
  constructor(status, code, message) { super(message); this.name = 'CloudDatabaseError'; this.status = status; this.code = code; }
}

const unavailable = () => new CloudDatabaseError(503, 'CLOUD_STORAGE_UNAVAILABLE', 'Demo storage is temporarily unavailable. Your saved work has not been intentionally cleared. Try again later.');
const conflict = () => new CloudDatabaseError(409, 'CLOUD_STATE_CONFLICT', 'This practice changed or its editing lock expired. Refresh before trying again.');
const validId = (value) => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
const copy = (value) => structuredClone(value);
const tokenHash = (token) => createHash('sha256').update(token).digest('hex');
// An internal record in the already private workspace table. Real workspaces
// use UUIDs, and owner demos use a distinct prefix.
const PLATFORM_AI_RECORD = 'platform-ai-settings-v1';
const ACCOUNT_AI_USAGE_PREFIX = 'platform-ai-account-';
const aiRevisionConflict = () => new CloudDatabaseError(409, 'AI_SETTINGS_CONFLICT', 'These AI settings changed in another session. Reload before saving.');
const dailyLimitReached = (paused = false) => new CloudDatabaseError(429, paused ? 'CLOUD_AI_PAUSED' : 'CLOUD_DAILY_LIMIT',
  paused ? 'AI is paused. You can still use the sample walkthrough.'
    : 'The Academy reached its shared daily AI limit. Use the sample walkthrough or try again later.');
const accountDailyLimitReached = () => new CloudDatabaseError(429, 'CLOUD_ACCOUNT_DAILY_LIMIT',
  'Your account reached its daily AI limit. Use the sample walkthrough or return tomorrow.');
const channelPaused = (kind) => kind === 'live'
  ? new CloudDatabaseError(429, 'CLOUD_LIVE_AI_PAUSED', 'Live voice is paused. You can still use the sample walkthrough.')
  : new CloudDatabaseError(429, 'CLOUD_TEXT_AI_PAUSED', 'Text AI is paused. You can still use the sample walkthrough.');

function platformSettingsResult(row, defaults) {
  if (!row) return { revision: 0, settings: copy(defaults) };
  const revision = Number(row.version);
  if (!Number.isSafeInteger(revision) || revision < 1 || !Array.isArray(row.state?.scenarios) ||
      row.state.scenarios.some(scenario => typeof scenario?.id !== 'string')) throw unavailable();
  return { revision, settings: validatePlatformAiSettings(row.state) };
}

/** Parameterized SQL. Practice-state writes require a workspace lease. */
export function createCloudDatabase({ sql: suppliedSql, transaction: suppliedTransaction, pool: suppliedPool, env = process.env, createPool = createCloudPostgresPool } = {}) {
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
    if (!validId(workspaceId) || workspaceId === PLATFORM_AI_RECORD || workspaceId.startsWith(ACCOUNT_AI_USAGE_PREFIX) ||
        (holder !== undefined && !validId(holder))) {
      throw new CloudDatabaseError(400, 'CLOUD_INVALID_WORKSPACE', 'The demo workspace could not be identified. Refresh this page.');
    }
  };

  async function transaction(operation) {
    if (closed) throw unavailable();
    if (suppliedTransaction) return suppliedTransaction(operation);
    if (!pool) throw unavailable();
    const dedicated = await pool.connect();
    let discard = false;
    try {
      await dedicated.query('BEGIN');
      const result = await operation(postgresSql(dedicated));
      await dedicated.query('COMMIT');
      return result;
    } catch (error) {
      try { await dedicated.query('ROLLBACK'); }
      catch { discard = true; }
      throw error;
    } finally {
      if (discard) dedicated.release(true);
      else dedicated.release();
    }
  }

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

  async function getPlatformAiSettings(defaults = platformAiDefaults({ textModel: env.GEMINI_MODEL })) {
    return protect(async () => {
      await initialize();
      const sql = getSql();
      const [row] = await sql`SELECT state, version FROM academy_workspaces WHERE workspace_id = ${PLATFORM_AI_RECORD}`;
      return platformSettingsResult(row, defaults);
    });
  }

  async function savePlatformAiSettings({ revision, settings, actorId }) {
    if (!Number.isSafeInteger(revision) || revision < 0 || revision >= Number.MAX_SAFE_INTEGER) {
      throw new CloudDatabaseError(400, 'INVALID_AI_SETTINGS', 'Reload the AI settings before saving.');
    }
    if (!validId(actorId)) throw new CloudDatabaseError(403, 'OWNER_REQUIRED', 'A verified owner account is required.');
    const validated = validatePlatformAiSettings(settings);
    const state = JSON.stringify(validated);
    return protect(async () => {
      await initialize();
      const sql = getSql();
      // The first save claims revision zero. Later saves compare the version
      // before writing, so two owner tabs cannot overwrite each other silently.
      // The audit insert is in the same statement and rolls back with the change.
      const [row] = await sql`WITH created AS (
        INSERT INTO academy_workspaces (workspace_id, state, version)
        SELECT ${PLATFORM_AI_RECORD}, ${state}::jsonb, 1 WHERE ${revision}::bigint = 0
        ON CONFLICT (workspace_id) DO NOTHING RETURNING state, version
      ), edited AS (
        UPDATE academy_workspaces
        SET state = ${state}::jsonb, version = version + 1, updated_at = clock_timestamp()
        WHERE workspace_id = ${PLATFORM_AI_RECORD} AND version = ${revision}::bigint AND version > 0
        RETURNING state, version
      ), changed AS (
        SELECT state, version FROM created UNION ALL SELECT state, version FROM edited
      ), audited AS (
        INSERT INTO academy_admin_audit (id, actor_user_id, target_user_id, action, reason, details)
        SELECT ${randomUUID()}, ${actorId}, ${actorId}, 'update-ai-settings', '',
          jsonb_build_object(
            'revision', version, 'textModel', state->>'textModel', 'liveModel', state->>'liveModel',
            'coachingModel', state->>'coachingModel', 'toolsModel', state->>'toolsModel',
            'textEnabled', state->'textEnabled', 'liveEnabled', state->'liveEnabled',
            'dailyLimit', state->'dailyLimit', 'perAccountDailyLimit', state->'perAccountDailyLimit',
            'maxCallSeconds', state->'maxCallSeconds',
            'scenarioCount', jsonb_array_length(state->'scenarios'))
        FROM changed RETURNING id
      )
      SELECT changed.state, changed.version FROM changed CROSS JOIN audited`;
      if (!row) throw aiRevisionConflict();
      return platformSettingsResult(row);
    });
  }

  async function aiRequestsToday() {
    return protect(async () => {
      await initialize();
      const sql = getSql();
      const [row] = await sql`SELECT requests FROM academy_daily_usage
        WHERE usage_day = (clock_timestamp() AT TIME ZONE 'UTC')::date`;
      return Number(row?.requests ?? 0);
    });
  }

  async function reservePlatformRequest(sql, { dailyLimit, accountId, kind }) {
    // Hold the saved policy through the reservation and use one UTC day for
    // both limits, even if the transaction crosses midnight.
    const [policy] = await sql`WITH saved_policy AS MATERIALIZED (
      SELECT (state->>'dailyLimit')::integer AS daily_limit,
        (state->>'perAccountDailyLimit')::integer AS account_limit,
        (state->>'textEnabled')::boolean AS text_enabled,
        (state->>'liveEnabled')::boolean AS live_enabled
      FROM academy_workspaces WHERE workspace_id = ${PLATFORM_AI_RECORD} FOR SHARE
    )
    SELECT (transaction_timestamp() AT TIME ZONE 'UTC')::date::text AS usage_day, saved_policy.*
    FROM (SELECT 1) AS seed LEFT JOIN saved_policy ON true`;
    if (!policy?.usage_day) throw unavailable();
    const limit = policy.daily_limit ?? dailyLimit;
    if (limit === 0) throw dailyLimitReached(true);
    if ((kind === 'text' && policy.text_enabled === false) || (kind === 'live' && policy.live_enabled === false)) {
      throw channelPaused(kind);
    }
    const accountLimit = Math.min(limit, policy.account_limit || limit);
    const accountKey = ACCOUNT_AI_USAGE_PREFIX + tokenHash(accountId);
    // Counters also accrue when the account inherits the shared limit. A
    // later policy change therefore uses the actual usage for this UTC day.
    const [account] = await sql`INSERT INTO academy_rate_usage (workspace_id, usage_minute, requests)
      VALUES (${accountKey}, (${policy.usage_day}::date::timestamp AT TIME ZONE 'UTC'), 1)
      ON CONFLICT (workspace_id, usage_minute) DO UPDATE SET requests = academy_rate_usage.requests + 1
      WHERE academy_rate_usage.requests < ${accountLimit}
      RETURNING requests`;
    if (!account) throw accountLimit < limit ? accountDailyLimitReached() : dailyLimitReached();
    const [shared] = await sql`INSERT INTO academy_daily_usage (usage_day, requests)
      VALUES (${policy.usage_day}::date, 1)
      ON CONFLICT (usage_day) DO UPDATE SET requests = academy_daily_usage.requests + 1
      WHERE academy_daily_usage.requests < ${limit}
      RETURNING requests`;
    if (!shared) throw dailyLimitReached();
    // Once per active UTC day, prune only these counters. Regular per-minute
    // workspace rate rows and the shared usage ledger are unaffected.
    if (Number(shared.requests) === 1) {
      await sql`DELETE FROM academy_rate_usage
        WHERE workspace_id LIKE ${ACCOUNT_AI_USAGE_PREFIX + '%'}
          AND usage_minute < (${policy.usage_day}::date::timestamp AT TIME ZONE 'UTC')`;
    }
    return { requests: Number(shared.requests), limit, accountRequests: Number(account.requests), accountLimit };
  }

  async function reserveRequest({ dailyLimit = 60, enforcePlatformLimit = false, accountId, kind } = {}) {
    if (!Number.isInteger(dailyLimit) || dailyLimit < 0 || dailyLimit > 100000) throw new CloudDatabaseError(400, 'CLOUD_INVALID_LIMIT', 'The demo usage limit could not be checked.');
    if (enforcePlatformLimit) {
      if (!validId(accountId) || !['text', 'live'].includes(kind)) {
        throw new CloudDatabaseError(400, 'CLOUD_INVALID_AI_RESERVATION', 'The Academy could not confirm this account’s AI usage.');
      }
      return protect(async () => {
        await initialize();
        return transaction(sql => reservePlatformRequest(sql, { dailyLimit, accountId, kind }));
      });
    }
    if (dailyLimit === 0) throw dailyLimitReached(true);
    return protect(async () => {
      await initialize(); const sql = getSql();
      const rows = await sql`INSERT INTO academy_daily_usage (usage_day, requests)
        VALUES ((clock_timestamp() AT TIME ZONE 'UTC')::date, 1)
        ON CONFLICT (usage_day) DO UPDATE SET requests = academy_daily_usage.requests + 1
        WHERE academy_daily_usage.requests < ${dailyLimit}
        RETURNING requests`;
      if (!rows.length) throw dailyLimitReached();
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

  return {
    initialize, ping, acquireLease, releaseLease, persistence, issueTicket, consumeTicket, reserveRequest,
    getPlatformAiSettings, savePlatformAiSettings, aiRequestsToday, rateRequest, accountWorkspace, close,
  };
}
