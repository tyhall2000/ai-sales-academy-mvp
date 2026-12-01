# MCP and app connections: plan and decisions

Written 1 December 2026. What is built is marked **Built**; everything else is a plan. The "Truthful limits" and security rules in `AGENTS.md` still apply.

There are two directions:

1. **The platform as an MCP server (inbound):** a user's own AI assistant (Claude, ChatGPT, Cursor and others) reads and adds to their AI Sales Academy workspace.
2. **Connecting other apps (outbound):** the platform pulls calls and context from a user's notetaker, CRM or ERP.

## 1. AI Sales Academy as an MCP server

**Built: local app, stdio (`mcp-server.mjs`).** It is a thin client of the running local app's own HTTP API: it fetches the CSRF token like the page does, so every request goes through the app's normal validation and limits. It never reads the data files directly. It has five tools:

- `get_skill_profile` (read only);
- `list_library` (read only; never full transcripts);
- `get_call_source` (read only);
- `import_call_transcript` (refused unless `permission_confirmed` is true);
- `add_objection`.

The JSON-RPC protocol is hand-written (initialize, ping, tools/list, tools/call) with no new dependency. Register it in Claude Desktop or Claude Code:

```json
{ "mcpServers": { "ai-sales-academy": { "command": "node", "args": ["/full/path/to/claude-code-rebuild/mcp-server.mjs"], "env": { "ACADEMY_URL": "http://127.0.0.1:4318" } } }
```

**Planned: hosted (remote) MCP server.** The MCP spec (2026-07-28) treats a remote server as an OAuth 2.1 resource server. It must publish Protected Resource Metadata (RFC 9728), and clients get user-bound tokens from an authorization server. Better Auth can be that authorization server through its OAuth 2.1 Provider plugin (`@better-auth/oauth-provider`, used with the JWT plugin); its older MCP plugin is being replaced by it. Steps:

1. Add the OAuth Provider and JWT plugins to `cloud-auth.mjs`, keeping Google sign-in and every existing account ID unchanged. **This adds Better Auth tables (OAuth clients, tokens, consents) to the production database, and adds a consent screen. Both need Ty's approval.**
2. Serve `/.well-known/oauth-protected-resource` and a Streamable HTTP endpoint at `/mcp` from `cloud.mjs`. Each tool call resolves the token to the user's account and workspace, then runs through the same server code as the web app (`createAcademyApi`, `teamsApi`). It never gets broader database access.
3. Scopes: start with `academy:read` (profile, library) and `academy:write` (add a transcript or objection). No scope to delete, share with a team, or change account settings. Learner-only team members keep their current limits.
4. Register client apps with Client ID Metadata Documents where supported, and fall back to dynamic registration. Short-lived access tokens, rotating refresh tokens, and a "Connected apps" page where the user can revoke access.
5. Rate-limit MCP calls through the existing request reservation, and meter any AI cost they cause in the same minutes ledger.

## 2. Connecting other apps

**Principle:** connections **import data** the user chooses, which is then reviewed and redacted like any call source. They never give the practice AI tools over a CRM or ERP: no write-back, and no model-initiated actions. This keeps the rule that "models get no general database, user-directory, browser, CRM, or external-action tools".

| App | What it offers (checked 1 December 2026) | Plan |
|---|---|---|
| **Fathom** | Official read-only REST API at `api.fathom.ai/external/v1`: `X-Api-Key` header, `GET /meetings`, `GET /recordings/{id}/transcript` (speaker display name, text, `HH:MM:SS`). It also has an official MCP server (`api.fathom.ai/mcp`) and OAuth apps (single `public_api` scope; refresh tokens rotate on every use). | **Built:** "Import from Fathom" in Library → Call sources → Import call. The user pastes their own key; it is used for that request only and **never stored**. Real speaker names become "Me" (the recorder) and "Speaker 2/3". Next: an OAuth "Connect Fathom" so no key is pasted (needs stored tokens, see decisions). |
| **Granola** | Official MCP server at `mcp.granola.ai/mcp`, browser OAuth only (no API keys for MCP). Transcript access is reported to be on paid plans. Whether a public REST API exists is unclear. | Connect as an MCP **client** with OAuth (client registration, PKCE, our redirect URL), then `get_meetings` and `get_meeting_transcript` to import a meeting. Needs stored tokens. Until then: paste or upload an exported transcript. |
| **HighLevel / LeadConnector** (same platform; LeadConnector is the white-label) | Official MCP server at `services.leadconnectorhq.com/mcp/`, with OAuth (recommended, more scopes) or a sub-account Private Integration Token plus a `locationId`. Tools depend on token scopes (contacts, calendars, conversations, opportunities and more). | Import call recordings or transcripts from Conversations as call sources, and contacts or opportunities as **fictionalised** buyer and company drafts, never real people. Start read-only with a Private Integration Token used once, like Fathom; then OAuth through a HighLevel Marketplace app. Check scopes against HighLevel's docs first. |
| **Coconote** | No public API or MCP server found. | Use what exists: paste text or upload an exported .txt, PDF or Word file (call import and Your documents already accept these). Recheck later. |
| **ERP** (NetSuite, Dynamics 365, Odoo, SAP) | Oracle (NetSuite) and Microsoft (Dynamics 365) have official MCP offerings. Odoo is community-built. SAP Business One has no confirmed official server. | Low priority for sales practice. The useful data is products, prices and terms, imported into **Offers** as drafts the user reviews. Build only when a customer asks, through one generic "connect an MCP server" client rather than one integration per ERP. |

**A generic "Connect an MCP server" option.** One MCP client inside the platform could reach any vendor's official MCP server (Granola, Fathom, HighLevel, NetSuite and others): OAuth per user, a read-only allowlist of tools per connector, and results shown to the user to choose what to import. It must never pass a connector's tools to the practice or coaching models.

## Decisions for Ty

1. **Hosted MCP server:** approve adding Better Auth's OAuth Provider and JWT plugins, their new production tables, and an OAuth consent screen. Without that, the MCP server stays local-only.
2. **Stored connections:** to "connect once" (OAuth for Fathom, Granola and HighLevel) the app must store each user's refresh tokens, encrypted with a new server secret (for example `CONNECTIONS_ENCRYPTION_KEY` in Vercel), in a new table. Approve the secret, the table, and an update to the privacy page naming each company. Until then, imports use a key pasted for one request (Fathom now; HighLevel next).
3. **Developer apps:** a HighLevel Marketplace app, a Fathom OAuth app, and possibly a Granola client registration, each with our production redirect URL. These are account sign-ups that Ty does himself.
4. **Order:** recommended order is (a) hosted MCP server, because "use your Academy from ChatGPT or Claude" is a differentiator; (b) HighLevel import, because it is the CRM your target customers already use; (c) Granola OAuth; (d) the generic MCP client; (e) ERP on request.

Sources: MCP authorization spec (modelcontextprotocol.io/specification/2026-07-28/basic/authorization); Better Auth OAuth Provider and MCP plugin docs (better-auth.com/docs/plugins/oauth-provider, /docs/plugins/mcp); Fathom developer docs (developers.fathom.ai: quickstart, list meetings, get transcript); Granola MCP (granola.ai/blog/granola-mcp-claude-chatgpt-cursor); HighLevel MCP (marketplace.gohighlevel.com/docs/other/mcp, help.gohighlevel.com article 155000005741); ERP MCP overview (chatforest.com/reviews/erp-business-management-mcp-servers). The third-party summaries were not all confirmed against vendor pages; check each vendor's docs before building its connector.
