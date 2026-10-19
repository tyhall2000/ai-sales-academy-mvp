import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { randomUUID, randomBytes } from 'node:crypto';
import pg from 'pg';
import { createAcademyAdmin } from '../cloud-admin.mjs';

const identity = (id = 'owner-a', email = 'owner@example.invalid', verified = true) => ({ user: { id, email, emailVerified: verified }, session: { id: 'session-a', userId: id, expiresAt: new Date(Date.now() + 60000).toISOString() } });
function mockPool({ boundOwner, status = 'active', target = { id: 'learner-a', email: 'learner@example.invalid', emailVerified: true }, busy = false, claimFails = false } = {}) {
  const calls = [];
  const query = async (sql, values = []) => {
    const text = sql.replace(/\s+/g, ' ').trim(); calls.push({ text, values });
    if (text.startsWith('CREATE ') || ['BEGIN', 'COMMIT', 'ROLLBACK'].includes(text)) return { rows: [] };
    if (text.startsWith('SELECT') && text.includes('AS status') && text.includes('academy_owner_binding')) return { rows: [{ owner_user_id: boundOwner, status }] };
    if (text.startsWith('SELECT u.id, u.email')) return { rows: target ? [{ ...target, owner_user_id: boundOwner }] : [] };
    if (text.startsWith('SELECT workspace_id')) return { rows: [{ workspace_id: 'workspace-a' }] };
    if (text.startsWith('INSERT INTO academy_owner_binding')) {
      if (boundOwner || claimFails) return { rows: [] };
      boundOwner = values[0]; return { rows: [{ user_id: boundOwner }] };
    }
    if (text.startsWith('INSERT INTO academy_leases')) return { rows: busy ? [] : [{ holder: values[1] }] };
    if (text.startsWith('SELECT COUNT')) return { rows: [{ total: '1' }] };
    if (text.startsWith('SELECT u.id, u.name')) return { rows: [{ id: 'learner-a', name: 'Learner', email: 'learner@example.invalid', emailVerified: true, createdAt: new Date(), status, plan_label: 'Prototype demo', reason: '', owner_user_id: boundOwner }] };
    return { rows: [], rowCount: 1 };
  };
  return { calls, query, connect: async () => ({ query, release() {} }) };
}

test('owner defaults unassigned; signup order/client role cannot grant access and unverified owner email is insufficient', async () => {
  const pool = mockPool();
  const admin = createAcademyAdmin({ env: {}, pool });
  const firstSignup = identity('first-signup'); firstSignup.user.role = 'owner';
  const access = await admin.getAccess(firstSignup);
  assert.equal(access.isOwner, false);
  assert.equal(access.ownerAssigned, false);
  assert.equal(access.ownerSetupAvailable, false);
  await assert.rejects(() => admin.listUsers(firstSignup), { status: 403, code: 'OWNER_REQUIRED' });
  const byEmail = createAcademyAdmin({ env: { ACADEMY_OWNER_EMAIL: 'OWNER@example.invalid' }, pool });
  assert.equal((await byEmail.getAccess(identity('same-email', 'owner@example.invalid', false))).isOwner, false);
  assert.equal((await byEmail.getAccess(identity('verified-email', 'owner@example.invalid', true))).isOwner, true);
  await assert.rejects(() => admin.getAccess({ user: firstSignup.user }), { status: 401 });
});

test('private owner activation requires verified identity, server password reauth and one-use code; audit excludes the code', async () => {
  const secret = randomBytes(32).toString('base64url');
  const pool = mockPool();
  const admin = createAcademyAdmin({ env: { ACADEMY_OWNER_SETUP_SECRET: secret }, pool });
  assert.equal((await admin.getAccess(identity())).ownerSetupAvailable, true);
  await assert.rejects(() => admin.claimOwner(identity('unverified', 'x@example.invalid', false), secret, { recentlyReauthenticated: true }), { code: 'VERIFIED_EMAIL_REQUIRED' });
  await assert.rejects(() => admin.claimOwner(identity(), secret), { code: 'RECENT_REAUTH_REQUIRED' });
  await assert.rejects(() => admin.claimOwner(identity(), 'incorrect-code', { recentlyReauthenticated: true }), { code: 'OWNER_SETUP_REJECTED' });
  assert.equal((await admin.claimOwner(identity(), secret, { recentlyReauthenticated: true })).isOwner, true);
  await assert.rejects(() => admin.claimOwner(identity('second-owner'), secret, { recentlyReauthenticated: true }), { code: 'OWNER_ALREADY_ASSIGNED' });
  assert.equal((await admin.getAccess(identity())).isOwner, true);
  assert.equal((await admin.getAccess(identity())).ownerSetupAvailable, false);
  assert(!JSON.stringify(pool.calls).includes(secret));
  assert(pool.calls.some((call) => call.text.includes('ON CONFLICT (singleton) DO NOTHING')));
});

test('suspension and access cancellation revoke sessions atomically with audited state; billing is explicitly unchanged', async () => {
  const pool = mockPool(); const admin = createAcademyAdmin({ env: { ACADEMY_OWNER_USER_ID: 'owner-a' }, pool });
  const result = await admin.performAction(identity(), { action: 'suspend', userId: 'learner-a', reason: 'Review requested by the owner.' });
  assert.equal(result.status, 'suspended');
  assert.equal(result.billingChanged, false);
  assert(pool.calls.some((call) => call.text.startsWith('DELETE FROM academy_auth_session')));
  assert(pool.calls.some((call) => call.text.startsWith('DELETE FROM academy_live_tickets')));
  const auditIndex = pool.calls.findIndex((call) => call.text.startsWith('INSERT INTO academy_admin_audit'));
  const commitIndex = pool.calls.findIndex((call) => call.text === 'COMMIT');
  assert(auditIndex > 0 && commitIndex > auditIndex);
  const canceled = await admin.performAction(identity(), { action: 'cancel-access', userId: 'learner-a', reason: 'Cancel Academy access.' });
  assert.equal(canceled.status, 'access_canceled');
  assert.match(canceled.message, /No payment subscription or billing was changed/);
  const blocked = createAcademyAdmin({ env: {}, pool: mockPool({ status: 'suspended' }) });
  assert.equal((await blocked.getAccess(identity('learner-a'))).allowed, false);
});

test('owner accounts and self cannot be suspended, canceled, deleted, reset or relabeled', async () => {
  for (const target of [{ id: 'owner-a', email: 'owner@example.invalid', emailVerified: true }, { id: 'other-owner', email: 'reserved@example.invalid', emailVerified: false }]) {
    for (const action of ['suspend', 'cancel-access', 'delete-user', 'send-password-reset', 'set-plan-label']) {
      const pool = mockPool({ target });
      const admin = createAcademyAdmin({ env: { ACADEMY_OWNER_USER_ID: 'owner-a', ACADEMY_OWNER_EMAIL: 'reserved@example.invalid' }, pool });
      await assert.rejects(() => admin.performAction(identity(), { action, userId: target.id, reason: 'A reason', planLabel: 'Demo', confirmation: `DELETE ${target.email}` }, { recentlyReauthenticated: true }), { code: 'OWNER_PROTECTED' });
      assert(pool.calls.some((call) => call.text === 'ROLLBACK'));
      assert(!pool.calls.some((call) => call.text.startsWith('DELETE ')));
    }
  }
});

test('permanent deletion requires typed email, fresh password proof and a free workspace lease before deleting data', async () => {
  const pool = mockPool(); const admin = createAcademyAdmin({ env: { ACADEMY_OWNER_USER_ID: 'owner-a' }, pool });
  const input = { action: 'delete-user', userId: 'learner-a', reason: 'Remove the isolated account.', confirmation: 'DELETE learner@example.invalid' };
  await assert.rejects(() => admin.performAction(identity(), input), { code: 'RECENT_REAUTH_REQUIRED' });
  await assert.rejects(() => admin.performAction(identity(), { ...input, confirmation: 'DELETE another@example.invalid' }, { recentlyReauthenticated: true }), { code: 'DELETE_CONFIRMATION_REQUIRED' });
  const busyPool = mockPool({ busy: true }); const busy = createAcademyAdmin({ env: { ACADEMY_OWNER_USER_ID: 'owner-a' }, pool: busyPool });
  await assert.rejects(() => busy.performAction(identity(), input, { recentlyReauthenticated: true }), { code: 'ACCOUNT_BUSY' });
  assert(!busyPool.calls.some((call) => call.text.startsWith('DELETE ')));
  const result = await admin.performAction(identity(), input, { recentlyReauthenticated: true });
  assert.equal(result.deleted, true);
  const leaseIndex = pool.calls.findIndex((call) => call.text.startsWith('INSERT INTO academy_leases'));
  const deletionIndex = pool.calls.findIndex((call) => call.text.startsWith('DELETE FROM academy_workspaces'));
  assert(leaseIndex >= 0 && deletionIndex > leaseIndex);
  for (const table of ['academy_live_tickets', 'academy_rate_usage', 'academy_workspaces', 'academy_account_workspaces', 'academy_auth_session', 'academy_auth_account', 'academy_auth_verification', 'academy_admin_accounts', 'academy_auth_user']) assert(pool.calls.some((call) => call.text.startsWith(`DELETE FROM ${table}`)), table);
  assert(pool.calls.some((call) => call.text.startsWith('INSERT INTO academy_admin_audit')));
});

test('password controls request a reset through the server callback without exposing or auditing passwords/tokens', async () => {
  const pool = mockPool(); const requests = [];
  const admin = createAcademyAdmin({ env: { ACADEMY_OWNER_USER_ID: 'owner-a' }, pool, sendPasswordReset: async (input) => { requests.push(input); return { internalToken: 'must-not-be-returned' }; } });
  const result = await admin.performAction(identity(), { action: 'send-password-reset', userId: 'learner-a' });
  assert.deepEqual(requests, [{ userId: 'learner-a', email: 'learner@example.invalid' }]);
  assert(!JSON.stringify(result).includes('must-not-be-returned'));
  assert(!JSON.stringify(pool.calls).includes('must-not-be-returned'));
  const missing = createAcademyAdmin({ env: { ACADEMY_OWNER_USER_ID: 'owner-a' }, pool: mockPool() });
  await assert.rejects(() => missing.performAction(identity(), { action: 'send-password-reset', userId: 'learner-a' }), { code: 'PASSWORD_RESET_UNAVAILABLE' });
});

test('user listing is parameterized, paginated and excludes password/session credentials', async () => {
  const pool = mockPool(); const admin = createAcademyAdmin({ env: { ACADEMY_OWNER_USER_ID: 'owner-a' }, pool });
  const result = await admin.listUsers(identity(), { search: "name%' OR 1=1 --", page: 2, pageSize: 10 });
  assert.equal(result.page, 2); assert.equal(result.pageSize, 10);
  assert.equal(result.users[0].billingManaged, false);
  const select = pool.calls.find((call) => call.text.startsWith('SELECT u.id, u.name'));
  assert(!select.text.includes('OR 1=1 --'));
  assert(!select.text.includes('password'));
  assert(!select.text.includes('token'));
  assert.deepEqual(select.values.slice(2), [10, 10]);
  await assert.rejects(() => admin.listUsers(identity(), { pageSize: 1000 }), { code: 'INVALID_ADMIN_PAGE' });
});

test('admin HTTP cannot trust a client reauth flag, needs CSRF, and passes password only to the trusted callback', async () => {
  const pool = mockPool(); const admin = createAcademyAdmin({ env: { ACADEMY_OWNER_USER_ID: 'owner-a' }, pool });
  const password = randomBytes(24).toString('base64url');
  function request(context) {
    return new Promise((resolve) => {
      const req = Readable.from([Buffer.from(JSON.stringify({ action: 'delete-user', reason: 'Remove test account.', confirmation: 'DELETE learner@example.invalid', currentPassword: password, recentlyReauthenticated: true }))]);
      req.url = '/api/admin/users/learner-a/actions'; req.method = 'POST'; req.headers = { 'content-type': 'application/json' };
      const res = { headersSent: false, setHeader() {}, writeHead(status) { this.status = status; this.headersSent = true; }, end(value) { resolve({ status: this.status, body: JSON.parse(value) }); } };
      admin.handle(req, res, identity(), context);
    });
  }
  assert.equal((await request({})).status, 403);
  assert.equal((await request({ csrfValid: true })).body.error.code, 'RECENT_REAUTH_REQUIRED');
  let checked = false;
  const result = await request({ csrfValid: true, reauthenticate: async (value) => { assert.equal(value, password); checked = true; return true; } });
  assert.equal(result.status, 200); assert.equal(checked, true);
  assert(!JSON.stringify(pool.calls).includes(password));
  assert(!JSON.stringify(result).includes(password));
});

test('isolated Neon admin smoke mutates and deletes only synthetic accounts/workspaces', { skip: process.env.RUN_CLOUD_ADMIN_SMOKE !== '1', timeout: 90000 }, async () => {
  if (!process.env.DATABASE_URL) throw new Error('The isolated admin smoke requires a configured database.');
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 3, connectionTimeoutMillis: 10000, idleTimeoutMillis: 1000, allowExitOnIdle: true });
  pool.on('error', () => {});
  const actorId = randomUUID(); const targetId = randomUUID(); const workspaceId = randomUUID();
  const email = `admin-smoke-${randomUUID()}@example.invalid`;
  const admin = createAcademyAdmin({ env: { ACADEMY_OWNER_USER_ID: actorId }, pool });
  try {
    await admin.initialize();
    await pool.query('INSERT INTO academy_auth_user (id, name, email, "emailVerified", "createdAt", "updatedAt") VALUES ($1, $2, $3, true, NOW(), NOW()), ($4, $5, $6, true, NOW(), NOW())', [actorId, 'Isolated Admin Smoke', `actor-${randomUUID()}@example.invalid`, targetId, 'Isolated Target Smoke', email]);
    await pool.query('INSERT INTO academy_account_workspaces (user_id, workspace_id) VALUES ($1, $2)', [targetId, workspaceId]);
    await pool.query('INSERT INTO academy_workspaces (workspace_id, state) VALUES ($1, $2::jsonb)', [workspaceId, JSON.stringify({ version: 1, sessions: [], profile: { sessionCount: 0 } })]);
    const actor = identity(actorId);
    assert.equal((await admin.performAction(actor, { action: 'suspend', userId: targetId, reason: 'Isolated suspension check.' })).status, 'suspended');
    assert.equal((await admin.getAccess(identity(targetId, email))).allowed, false);
    await admin.performAction(actor, { action: 'reinstate', userId: targetId });
    assert.equal((await admin.getAccess(identity(targetId, email))).allowed, true);
    await admin.performAction(actor, { action: 'set-plan-label', userId: targetId, planLabel: 'Prototype test label' });
    await admin.performAction(actor, { action: 'cancel-access', userId: targetId, reason: 'Isolated cancellation check.' });
    assert.equal((await admin.getAccess(identity(targetId, email))).status, 'access_canceled');
    const deleted = await admin.performAction(actor, { action: 'delete-user', userId: targetId, reason: 'Remove only the isolated test account.', confirmation: `DELETE ${email}` }, { recentlyReauthenticated: true });
    assert.equal(deleted.deleted, true);
    assert.equal((await pool.query('SELECT id FROM academy_auth_user WHERE id = $1', [targetId])).rows.length, 0);
    assert.equal((await pool.query('SELECT workspace_id FROM academy_workspaces WHERE workspace_id = $1', [workspaceId])).rows.length, 0);
    const auditRows = await pool.query('SELECT action, details FROM academy_admin_audit WHERE actor_user_id = $1', [actorId]);
    assert(auditRows.rows.some((row) => row.action === 'delete-user'));
  } finally {
    try {
      await pool.query('DELETE FROM academy_admin_audit WHERE actor_user_id = $1', [actorId]);
      await pool.query('DELETE FROM academy_admin_accounts WHERE user_id = $1 OR user_id = $2', [actorId, targetId]);
      await pool.query('DELETE FROM academy_auth_session WHERE "userId" = $1 OR "userId" = $2', [actorId, targetId]);
      await pool.query('DELETE FROM academy_auth_account WHERE "userId" = $1 OR "userId" = $2', [actorId, targetId]);
      await pool.query('DELETE FROM academy_auth_verification WHERE value = $1 OR value = $2', [actorId, targetId]);
      await pool.query('DELETE FROM academy_auth_user WHERE id = $1 OR id = $2', [actorId, targetId]);
      await pool.query('DELETE FROM academy_account_workspaces WHERE user_id = $1 OR user_id = $2', [actorId, targetId]);
      await pool.query('DELETE FROM academy_live_tickets WHERE workspace_id = $1', [workspaceId]);
      await pool.query('DELETE FROM academy_rate_usage WHERE workspace_id = $1', [workspaceId]);
      await pool.query('DELETE FROM academy_leases WHERE workspace_id = $1', [workspaceId]);
      await pool.query('DELETE FROM academy_workspaces WHERE workspace_id = $1', [workspaceId]);
    } catch { throw new Error('Isolated admin smoke rows could not be fully cleaned up. No shared owner binding or tables were removed.'); }
    finally { await pool.end(); }
  }
});
