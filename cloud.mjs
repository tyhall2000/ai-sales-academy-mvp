import http from 'node:http';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { createAppServer } from './server.mjs';
import { createCloudDatabase } from './cloud-db.mjs';
import { createAcademyAuth } from './cloud-auth.mjs';
import { createAcademyAdmin } from './cloud-admin.mjs';
import { authConfiguration } from './auth-configuration.mjs';
import { createAcademyTeams } from './cloud-teams.mjs';
import { handlePlatformAiSettings } from './platform-ai-api.mjs';
import { platformAiDefaults } from './platform-ai-settings.mjs';
import { handleScopedAiAdmin } from './scoped-ai-admin-api.mjs';
import { resolveScopedAiPolicy } from './scoped-ai-policy.mjs';
import { allowedHostedOrigins, authorizeOrigin, readWorkspaceCookie, csrfForWorkspace, ownerDemoWorkspaceId } from './cloud-security.mjs';

const equal = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const first = Buffer.from(a); const second = Buffer.from(b);
  return first.length === second.length && timingSafeEqual(first, second);
};

/** Each verified account owns one durable workspace. A database lease serializes writers. */
export function createHostedServer({ database, authentication, administration, teams, env = process.env, appFactory = createAppServer, liveConnector, disconnectGraceMs = 15000, sessionCheckMs = 5000 } = {}) {
  const origins = allowedHostedOrigins(env);
  const secret = env.ACADEMY_SESSION_SECRET;
  let db = database;
  let auth = authentication;
  let admin = administration;
  let sharedTeams = teams;
  const authenticationForRequest = () => auth ??= createAcademyAuth({ env, origins });
  const administrationForRequest = () => admin ??= createAcademyAdmin({ env, sendPasswordReset: body => authenticationForRequest().requestPasswordResetForUser(body) });
  const requiresVerification = authConfiguration(env).email.verificationRequired;
  const aiDefaults = platformAiDefaults({ textModel: env.GEMINI_MODEL });
  const databaseForRequest = async () => {
    db ??= createCloudDatabase({ env });
    await db.initialize();
    return db;
  };
  const configured = () => typeof secret === 'string' && secret.length >= 32 && origins.size > 0;
  const inMaintenance = () => env.ACADEMY_MAINTENANCE === 'true';
  const maintenanceMessage = 'The Academy is briefly paused while saved profiles move to the new database. Your saved work is preserved. Please try again in one minute.';
  function fail(res, status, code, message) {
    if (res.headersSent || res.destroyed) return;
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(JSON.stringify({ error: { code, message } }));
  }
  function safeFailure(res, error) {
    if (error?.status === 409 || error?.status === 429) return fail(res, error.status, error.code || 'WORKSPACE_BUSY', error.status === 409 ? 'This workspace is busy. Finish the current call or response, then try again.' : 'This demo has reached a usage limit. Wait a little or use the labeled sample walkthrough.');
    fail(res, 503, 'HOSTED_UNAVAILABLE', 'The hosted demo could not finish this request. Your saved work is preserved. Try again later.');
  }
  function pauseForMigration(res) {
    res.setHeader('Retry-After', '60');
    return fail(res, 503, 'ACADEMY_MAINTENANCE', maintenanceMessage);
  }
  function denyAccess(res, access, identity) {
    if (!access.allowed) { fail(res, 403, access.status === 'suspended' ? 'ACCOUNT_SUSPENDED' : 'ACCOUNT_ACCESS_CANCELED', 'Your Academy access is currently unavailable. Contact the owner for help.'); return true; }
    if (requiresVerification && identity.user.emailVerified !== true) { fail(res, 403, 'EMAIL_NOT_VERIFIED', 'Verify your email address to open the Academy.'); return true; }
    return false;
  }
  const isVerifiedOwner = (identity, access) => access?.allowed === true && access.isOwner === true && identity?.user.emailVerified === true;
  const workspaceFor = (req, database, identity, demoMode) => demoMode
    ? ownerDemoWorkspaceId(identity.user.id)
    : database.accountWorkspace(identity.user.id, readWorkspaceCookie(req.headers.cookie, secret));
  async function currentIdentity(req, original) {
    const current = await authenticationForRequest().getSession(req);
    if (!current || current.user.id !== original.user.id || current.session.id !== original.session.id) return null;
    return current;
  }
  async function appFor(workspaceId, holder, database, identity, access, { demoMode = false, onLiveEnded } = {}) {
    const ai = typeof database.getPlatformAiSettings === 'function'
      ? (await database.getPlatformAiSettings(aiDefaults)).settings
      : aiDefaults;
    const hasScopedPolicies = typeof database.effectiveAiPolicy === 'function';
    const accountId = identity.user.id;
    const scoped = hasScopedPolicies ? (await database.getScopedAiPolicy('account', accountId)).policy : {};
    const personal = resolveScopedAiPolicy(ai, scoped);
    const modelOptions = {
      envModel: personal.textModel, envCoachingModel: personal.coachingModel, envToolsModel: personal.toolsModel,
      hostedLiveModel: personal.liveModel, liveMaxCallSeconds: personal.maxCallSeconds, liveAiEnabled: personal.liveEnabled,
    };
    return appFactory({
      hosted: true,
      demoMode,
      persistence: database.persistence(workspaceId, holder),
      allowedOrigins: [...origins],
      csrfToken: csrfForWorkspace(workspaceId, secret, identity.session.id),
      account: demoMode ? { id: identity.user.id, name: 'Demo workspace', email: '', emailVerified: true } : identity.user,
      accountPolicy: demoMode ? {} : scoped,
      getTeams: demoMode ? undefined : () => sharedTeams ??= createAcademyTeams({ env }),
      accountAccess: demoMode ? { isOwner: false, status: 'active', ownerSetupAvailable: false }
        : { isOwner: access.isOwner, status: access.status, ownerSetupAvailable: access.ownerSetupAvailable },
      envKey: env.GEMINI_API_KEY || '',
      openAiCoachKey: env.OPENAI_COACH_API_KEY || '',
      openAiCoachModel: env.OPENAI_COACH_MODEL || '',
      ...modelOptions,
      ...(hasScopedPolicies ? {
        getAiPolicy: teamId => database.effectiveAiPolicy({ accountId, teamId: demoMode ? null : teamId, defaults: aiDefaults }),
      } : {}),
      dailyRequestLimit: ai.dailyLimit,
      starterScenarios: ai.scenarios.filter(({ enabled }) => enabled),
      reserveExternalRequest: (kind, context) => database.reserveRequest({
        dailyLimit: ai.dailyLimit, enforcePlatformLimit: true, accountId, kind,
        ...(hasScopedPolicies ? {
          defaults: aiDefaults,
          ...(context.task ? { task: context.task } : {}),
          ...(context.teamId && !demoMode ? { teamId: context.teamId } : {}),
          ...(context.expectedLiveModel ? { expectedLiveModel: context.expectedLiveModel } : {}),
        } : {}),
      }),
      liveTicketStore: {
        issue: ticket => database.issueTicket(workspaceId, ticket),
        consume: token => database.consumeTicket(workspaceId, token),
      },
      onLiveEnded,
      ...(liveConnector ? { liveConnector } : {}),
    });
  }

  const server = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    let release = async () => {};
    try {
      if (!configured()) return fail(res, 503, 'HOSTED_SETUP_REQUIRED', 'The demo owner is finishing the hosting setup. Please return shortly.');
      const pathname = new URL(req.url, `https://${req.headers.host}`).pathname;
      // OAuth and email links arrive as cross-site GET navigations. Their
      // state/PKCE or single-use token is validated by Better Auth itself.
      const accountCallback = req.method === 'GET' && origins.has(`https://${req.headers.host}`) && req.headers.origin === undefined &&
        (pathname === '/api/auth/error' || pathname === '/api/auth/callback/google' || pathname === '/api/auth/verify-email' || /^\/api\/auth\/reset-password\/[a-zA-Z0-9_-]+$/.test(pathname));
      if (!authorizeOrigin(req, origins) && !accountCallback) return fail(res, 403, 'ORIGIN_REJECTED', 'Open the demo using its own secure address.');
      if (!pathname.startsWith('/api/')) return fail(res, 404, 'NOT_FOUND', 'This endpoint could not be found.');
      const method = req.method || 'GET';
      const mode = req.headers['x-academy-demo'];
      if (mode !== undefined && mode !== '1') return fail(res, 400, 'INVALID_WORKSPACE_MODE', 'Open the demo from the owner dashboard.');
      const demoMode = mode === '1';
      if (demoMode && ['/api/admin', '/api/auth', '/api/teams'].some(prefix => pathname === prefix || pathname.startsWith(`${prefix}/`))) {
        return fail(res, 403, 'DEMO_SCOPE_RESTRICTED', 'Exit demo to open account, owner, or shared team tools.');
      }
      const publicRead = method === 'GET' && ['/api/health', '/api/auth-config'].includes(pathname);
      if (inMaintenance() && !publicRead) return pauseForMigration(res);
      if (pathname === '/api/auth-config' && method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify(authConfiguration(env)));
      }
      if (pathname === '/api/health' && method === 'GET' && inMaintenance()) {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ ok: true, hosted: true, localOnly: false, maintenance: true }));
      }
      if (pathname.startsWith('/api/auth/')) return await authenticationForRequest().handle(req, res);
      if (pathname === '/api/health' && method !== 'GET') return fail(res, 405, 'METHOD_NOT_ALLOWED', 'Use GET for the health check.');
      const database = await databaseForRequest();
      if (pathname === '/api/health' && method === 'GET') {
        await database.ping?.();
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ ok: true, hosted: true, localOnly: false }));
      }
      const identity = await authenticationForRequest().getSession(req);
      if (!identity) return fail(res, 401, 'AUTH_REQUIRED', 'Sign in to access your Sales Academy profile.');
      const administration = administrationForRequest();
      const access = await administration.getAccess(identity);
      if (demoMode && !isVerifiedOwner(identity, access)) return fail(res, 403, 'OWNER_REQUIRED', 'Sign in with the verified owner account to open the demo workspace.');
      const workspaceId = await workspaceFor(req, database, identity, demoMode);
      const writing = !['GET', 'HEAD'].includes(method);
      if (pathname === '/api/admin/ai' || pathname === '/api/admin/ai/scopes' || pathname.startsWith('/api/admin/ai/scopes/')) {
        const handler = pathname === '/api/admin/ai' ? handlePlatformAiSettings : handleScopedAiAdmin;
        return await handler(req, res, {
          database, defaults: aiDefaults, identity, access,
          secret,
          csrfValid: equal(req.headers['x-csrf-token'], csrfForWorkspace(workspaceId, secret, identity.session.id)),
          exactOrigin: req.headers.origin === `https://${req.headers.host}`,
          async confirmOwner() {
            const current = await currentIdentity(req, identity);
            return current && isVerifiedOwner(current, await administration.getAccess(current));
          },
          rateWrite: () => database.rateRequest(workspaceId, 20),
        });
      }
      if (pathname.startsWith('/api/admin/')) {
        if (writing) await database.rateRequest(workspaceId, 20);
        return await administration.handle(req, res, identity, {
          csrfValid: equal(req.headers['x-csrf-token'], csrfForWorkspace(workspaceId, secret, identity.session.id)),
          reauthenticate: password => authenticationForRequest().verifyCurrentPassword(req, password),
        });
      }
      if (denyAccess(res, access, identity)) return;
      if (writing && !equal(req.headers['x-csrf-token'], csrfForWorkspace(workspaceId, secret, identity.session.id))) return fail(res, 403, 'CSRF_REJECTED', 'Refresh this demo before making changes.');
      const holder = writing ? randomUUID() : undefined;
      if (writing) {
        await database.rateRequest(workspaceId, 45);
        if (!await database.acquireLease(workspaceId, holder, 100)) return fail(res, 409, 'WORKSPACE_BUSY', 'Finish the current call or response before changing this workspace.');
        let released = false;
        release = async () => { if (released) return; released = true; await database.releaseLease(workspaceId, holder); };
        if (res.destroyed || req.aborted) { await release(); return; }
        // Release before delivering the response, so its next action can immediately acquire the lease.
        const end = res.end.bind(res);
        let ending = false;
        res.end = (...args) => {
          if (ending) return res;
          ending = true;
          release().then(() => end(...args), () => { res.destroy(); });
          return res;
        };
        res.once('close', () => { release().catch(() => {}); });
      }
      const app = await appFor(workspaceId, holder, database, identity, access, { demoMode });
      if (res.destroyed || req.aborted) { await release(); return; }
      if (inMaintenance()) { await release(); return pauseForMigration(res); }
      const refreshed = await currentIdentity(req, identity);
      if (!refreshed) { await release(); return fail(res, 401, 'AUTH_REQUIRED', 'Sign in again to continue.'); }
      const refreshedAccess = await administration.getAccess(refreshed);
      if (demoMode && !isVerifiedOwner(refreshed, refreshedAccess)) { await release(); return fail(res, 403, 'OWNER_REQUIRED', 'Owner access is required to continue in the demo workspace.'); }
      if (denyAccess(res, refreshedAccess, refreshed)) { await release(); return; }
      if (demoMode) res.setHeader('X-Academy-Demo', '1');
      app.emit('request', req, res);
    } catch (error) {
      await release().catch(() => {});
      safeFailure(res, error);
    }
  });

  server.on('upgrade', async (req, socket, head) => {
    let release = async () => {};
    let dispatched = false;
    let grace;
    let sessionCheck;
    const stopSessionCheck = () => clearInterval(sessionCheck);
    socket.once('end', () => {
      if (!dispatched) { socket.destroy(); release().catch(() => {}); }
    });
    socket.once('close', () => {
      stopSessionCheck();
      if (!dispatched) release().catch(() => {});
      else {
        // The inner call saves final transcript turns before onLiveEnded releases its lease.
        grace = setTimeout(() => release().catch(() => {}), disconnectGraceMs);
        grace.unref?.();
      }
    });
    const deny = (status, maintenance = false) => {
      if (socket.destroyed) return;
      const body = maintenance ? JSON.stringify({ error: { code: 'ACADEMY_MAINTENANCE', message: maintenanceMessage } }) : '';
      socket.end(`HTTP/1.1 ${status} Connection rejected\r\nConnection: close\r\nCache-Control: no-store\r\n${maintenance ? 'Retry-After: 60\r\nContent-Type: application/json; charset=utf-8\r\n' : ''}Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
    };
    try {
      if (inMaintenance()) return deny(503, true);
      if (!configured()) return deny(503);
      if (!authorizeOrigin(req, origins) || req.headers.origin !== `https://${req.headers.host}`) return deny(403);
      const url = new URL(req.url, `https://${req.headers.host}`);
      if (url.pathname !== '/api/live') return deny(404);
      const mode = url.searchParams.getAll('demo');
      if (mode.length && (mode.length !== 1 || mode[0] !== '1')) return deny(400);
      const demoMode = mode.length === 1;
      const authentication = authenticationForRequest();
      const identity = await authentication.getSession(req);
      if (!identity) return deny(401);
      const administration = administrationForRequest();
      const access = await administration.getAccess(identity);
      if (!access.allowed || (requiresVerification && identity.user.emailVerified !== true) || (demoMode && !isVerifiedOwner(identity, access))) return deny(403);
      const database = await databaseForRequest();
      const workspaceId = await workspaceFor(req, database, identity, demoMode);
      const holder = randomUUID();
      if (socket.destroyed) return;
      if (!await database.acquireLease(workspaceId, holder, 285)) return deny(409);
      let released = false;
      release = async () => { if (released) return; released = true; clearTimeout(grace); await database.releaseLease(workspaceId, holder); };
      if (socket.destroyed) { await release(); return; }
      const app = await appFor(workspaceId, holder, database, identity, access, { demoMode, onLiveEnded: () => { stopSessionCheck(); return release(); } });
      if (socket.destroyed) { await release(); return; }
      if (inMaintenance()) { await release(); return deny(503, true); }
      const refreshed = await currentIdentity(req, identity);
      const refreshedAccess = refreshed && await administration.getAccess(refreshed);
      if (!refreshed || !refreshedAccess?.allowed || (requiresVerification && refreshed.user.emailVerified !== true) || (demoMode && !isVerifiedOwner(refreshed, refreshedAccess))) { await release(); return deny(refreshed ? 403 : 401); }
      let checking = false;
      sessionCheck = setInterval(async () => {
        if (checking || socket.destroyed) return;
        checking = true;
        try {
          if (inMaintenance()) {
            stopSessionCheck();
            // The bridge serializes shutdown after buffered transcript saves;
            // onLiveEnded releases the lease only after its final state write.
            await app.closeLiveCalls();
            return;
          }
          const current = await authentication.getSession(req);
          const access = current && await administration.getAccess(current);
          if (!current || current.session.id !== identity.session.id || current.user.id !== identity.user.id || !access?.allowed || (requiresVerification && current.user.emailVerified !== true) || (demoMode && !isVerifiedOwner(current, access))) {
            stopSessionCheck();
            await app.closeLiveCalls();
          } else await app.authorizeLiveSessions?.();
        } catch {
          stopSessionCheck();
          await app.closeLiveCalls().catch(() => {});
        } finally { checking = false; }
      }, sessionCheckMs);
      sessionCheck.unref?.();
      dispatched = true;
      app.emit('upgrade', req, socket, head);
    } catch {
      stopSessionCheck();
      await release().catch(() => {});
      deny(503);
    }
  });
  server.requestTimeout = 90000;
  server.headersTimeout = 15000;
  return server;
}
