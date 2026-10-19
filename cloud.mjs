import http from 'node:http';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { createAppServer } from './server.mjs';
import { createCloudDatabase } from './cloud-db.mjs';
import { allowedHostedOrigins, authorizeOrigin, createWorkspaceCookie, readWorkspaceCookie, csrfForWorkspace } from './cloud-security.mjs';

const equal = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const first = Buffer.from(a); const second = Buffer.from(b);
  return first.length === second.length && timingSafeEqual(first, second);
};

/** Each request reloads its browser's durable workspace. A database lease serializes writers. */
export function createHostedServer({ database, env = process.env, appFactory = createAppServer, liveConnector, disconnectGraceMs = 15000 } = {}) {
  const origins = allowedHostedOrigins(env);
  const secret = env.ACADEMY_SESSION_SECRET;
  let db = database;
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
  async function appFor(workspaceId, holder, database, onLiveEnded) {
    return appFactory({
      hosted: true,
      persistence: database.persistence(workspaceId, holder),
      allowedOrigins: [...origins],
      csrfToken: csrfForWorkspace(workspaceId, secret),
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
      if (pathname === '/api/health' && method !== 'GET') return fail(res, 405, 'METHOD_NOT_ALLOWED', 'Use GET for the health check.');
      const writing = !['GET', 'HEAD'].includes(method);
      let workspaceId = readWorkspaceCookie(req.headers.cookie, secret);
      if (!workspaceId && pathname === '/api/bootstrap' && method === 'GET') {
        const created = createWorkspaceCookie(secret);
        workspaceId = created.workspaceId;
        res.setHeader('Set-Cookie', created.cookie);
      }
      if (!workspaceId && pathname !== '/api/health') return fail(res, 401, 'WORKSPACE_REQUIRED', 'Open the demo and refresh it before continuing.');
      if (writing && !equal(req.headers['x-csrf-token'], csrfForWorkspace(workspaceId, secret))) return fail(res, 403, 'CSRF_REJECTED', 'Refresh this demo before making changes.');
      const database = await databaseForRequest();
      if (pathname === '/api/health' && method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ ok: true, hosted: true, localOnly: false }));
      }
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
      const app = await appFor(workspaceId, holder, database);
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
    socket.once('end', () => {
      if (!dispatched) { socket.destroy(); release().catch(() => {}); }
    });
    socket.once('close', () => {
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
      const workspaceId = readWorkspaceCookie(req.headers.cookie, secret);
      if (!workspaceId) return deny(401);
      const database = await databaseForRequest();
      const holder = randomUUID();
      if (socket.destroyed) return;
      if (!await database.acquireLease(workspaceId, holder, 285)) return deny(409);
      let released = false;
      release = async () => { if (released) return; released = true; clearTimeout(grace); await database.releaseLease(workspaceId, holder); };
      if (socket.destroyed) { await release(); return; }
      const app = await appFor(workspaceId, holder, database, () => release());
      if (socket.destroyed) { await release(); return; }
      dispatched = true;
      app.emit('upgrade', req, socket, head);
    } catch {
      await release().catch(() => {});
      deny(503);
    }
  });
  server.requestTimeout = 90000;
  server.headersTimeout = 15000;
  return server;
}
