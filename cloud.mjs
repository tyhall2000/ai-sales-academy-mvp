import http from 'node:http';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { createAppServer } from './server.mjs';
import { createCloudDatabase } from './cloud-db.mjs';
import { createAcademyAuth } from './cloud-auth.mjs';
import { allowedHostedOrigins, authorizeOrigin, readWorkspaceCookie, csrfForWorkspace } from './cloud-security.mjs';

const equal = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const first = Buffer.from(a); const second = Buffer.from(b);
  return first.length === second.length && timingSafeEqual(first, second);
};

/** Each verified account owns one durable workspace. A database lease serializes writers. */
export function createHostedServer({ database, authentication, env = process.env, appFactory = createAppServer, liveConnector, disconnectGraceMs = 15000, sessionCheckMs = 5000 } = {}) {
  const origins = allowedHostedOrigins(env);
  const secret = env.ACADEMY_SESSION_SECRET;
  let db = database;
  let auth = authentication;
  const authenticationForRequest = () => auth ??= createAcademyAuth({ env, origins });
  const databaseForRequest = async () => {
    db ??= createCloudDatabase();
    await db.initialize();
    return db;
  };
  const configured = () => typeof secret === 'string' && secret.length >= 32 && origins.size > 0;
  function fail(res, status, code, message) {
    if (res.headersSent || res.destroyed) return;
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(JSON.stringify({ error: { code, message } }));
  }
  function safeFailure(res, error) {
    if (error?.status === 409 || error?.status === 429) return fail(res, error.status, error.code || 'WORKSPACE_BUSY', error.status === 409 ? 'This workspace is busy. Finish the current call or response, then try again.' : 'This demo has reached a usage limit. Wait a little or use the labeled sample walkthrough.');
    fail(res, 503, 'HOSTED_UNAVAILABLE', 'The hosted demo could not finish this request. Your saved work is preserved. Try again later.');
  }
  async function appFor(workspaceId, holder, database, identity, onLiveEnded) {
    return appFactory({
      hosted: true,
      persistence: database.persistence(workspaceId, holder),
      allowedOrigins: [...origins],
      csrfToken: csrfForWorkspace(workspaceId, secret, identity.session.id),
      account: identity.user,
      envKey: env.GEMINI_API_KEY || '',
      envModel: env.GEMINI_MODEL || '',
      liveMaxCallSeconds: 240,
      reserveExternalRequest: () => database.reserveRequest({ dailyLimit: 60 }),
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
      if (!authorizeOrigin(req, origins)) return fail(res, 403, 'ORIGIN_REJECTED', 'Open the demo using its own secure address.');
      const pathname = new URL(req.url, `https://${req.headers.host}`).pathname;
      if (!pathname.startsWith('/api/')) return fail(res, 404, 'NOT_FOUND', 'This endpoint could not be found.');
      const method = req.method || 'GET';
      if (pathname.startsWith('/api/auth/')) return await authenticationForRequest().handle(req, res);
      if (pathname === '/api/health' && method !== 'GET') return fail(res, 405, 'METHOD_NOT_ALLOWED', 'Use GET for the health check.');
      const database = await databaseForRequest();
      if (pathname === '/api/health' && method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ ok: true, hosted: true, localOnly: false }));
      }
      const identity = await authenticationForRequest().getSession(req);
      if (!identity) return fail(res, 401, 'AUTH_REQUIRED', 'Sign in to access your Sales Academy profile.');
      const workspaceId = await database.accountWorkspace(identity.user.id, readWorkspaceCookie(req.headers.cookie, secret));
      const writing = !['GET', 'HEAD'].includes(method);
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
      const app = await appFor(workspaceId, holder, database, identity);
      if (res.destroyed || req.aborted) { await release(); return; }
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
    const deny = status => {
      if (socket.destroyed) return;
      socket.end(`HTTP/1.1 ${status} Connection rejected\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    };
    try {
      if (!configured()) return deny(503);
      if (!authorizeOrigin(req, origins) || req.headers.origin !== `https://${req.headers.host}`) return deny(403);
      const url = new URL(req.url, `https://${req.headers.host}`);
      if (url.pathname !== '/api/live') return deny(404);
      const authentication = authenticationForRequest();
      const identity = await authentication.getSession(req);
      if (!identity) return deny(401);
      const database = await databaseForRequest();
      const workspaceId = await database.accountWorkspace(identity.user.id, readWorkspaceCookie(req.headers.cookie, secret));
      const holder = randomUUID();
      if (socket.destroyed) return;
      if (!await database.acquireLease(workspaceId, holder, 285)) return deny(409);
      let released = false;
      release = async () => { if (released) return; released = true; clearTimeout(grace); await database.releaseLease(workspaceId, holder); };
      if (socket.destroyed) { await release(); return; }
      const app = await appFor(workspaceId, holder, database, identity, () => { stopSessionCheck(); return release(); });
      if (socket.destroyed) { await release(); return; }
      let checking = false;
      sessionCheck = setInterval(async () => {
        if (checking || socket.destroyed) return;
        checking = true;
        try {
          const current = await authentication.getSession(req);
          if (!current || current.session.id !== identity.session.id || current.user.id !== identity.user.id) {
            stopSessionCheck();
            await app.closeLiveCalls();
          }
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
