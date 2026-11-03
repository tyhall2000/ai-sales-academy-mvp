# Prototype verification

## Saved-workspace product change — 3 November 2026

**Current implementation; final release verification pending:** Courses, lessons, quizzes, and course-completion UI/API actions are removed. Private legacy course state is retained without exposing a course offering. The new product centers saved offers, fictional companies and buyers, permission-confirmed call sources, an Objection map with several response approaches and voice/text simulation, explicit saved scenario variations, and company-admin publishing to team learners. Neutral surfaces and blue accents replace the dominant-blue workspace. Existing Google sign-in, account isolation, private call history, and progress remain part of the regression boundary.

**Focused checks completed:** Personal library/API checks passed for source normalization, persistence/restart, linked fictional identity in actual call creation, no course content/actions, exact source quotes, malformed analysis rejection, reviews invalidated after source edits, explicit child/baseline links, retry idempotency, source-scoped model requests, permission gates, and a 2,000,000-byte UTF-8 aggregate library limit that rejects writes before mutation rather than truncating existing items. Server-authoring policy checks reject forged browser plan/role claims and recheck permission before replaying personal call retries. Final full-suite counts and any subsequently completed browser/native/hosted checks must be entered below by the release verifier; earlier counts are historical.

**Roles and billing:** Membership-derived prototype access distinguishes solo authors, team owner/managers, and learner-only members. It is enforced server-side. Commercial paid-plan provisioning, subscriptions, checkout, and seat billing do not exist. Team roles never grant global platform ownership. Shared library saves use current role checks and revision protection; published assigned practice keeps company-controlled baseline settings and supports permitted adaptive focus.

**Imported-call boundary:** Audio input is limited to 3 MiB and sent to Google transiently; the Academy does not save raw uploaded audio. Five minutes or less is recommended; a supplied duration is checked, not independently proven for every media format. Text transcripts cap at 20,000 characters. The UI requires permission/redaction confirmation and a reviewed transcript before save/analysis. Free Google inputs may be used to improve its products; no confidential customer data should be used in the demo. Imported calls provide source material, not scored learner practice. Extracted objections must quote the selected transcript exactly, and derived items require explicit save. Physical microphone/speaker performance and human conversation quality remain separate tests.

**Prepared hosted verifier:** Ignored private `work/verify-saved-workspace-hosted.private.mjs` uses two fresh UUID-tagged disposable accounts and exact guarded cleanup. Without `--provider` it checks persistence/roles/isolation; with `--provider` it allows at most six fictional requests (offer review, call analysis, scenario variant, two buyer replies, one assessment), no retries. The script was syntax-checked but preparation alone is not evidence that the hosted checks passed. Runtime secrets are read only for exact synthetic cleanup and are not printed or written to results.

### Final release checks

Pending the root release verifier's actual run. Record new full-suite counts, native schema/privacy results, browser flows, hosted provider/account tests, cleanup confirmation, deployed commit, and any material remaining limit here. Do not inherit the 2 November release status as proof of this change.

---

The records below are historical. Course and quiz descriptions document prior behavior and are superseded by the 3 November product direction; they are not current feature claims.

**Historical feature expansion — 2 November 2026 (course product superseded):** Learning, scenario/reference libraries, progress, shared teams, and task-based navigation have passed local and native Supabase checks. The newest hosted release is live and passed its post-publication checks. The dated feature record at the end separates this evidence from earlier release and migration checks.

**Migration complete — 20 October 2026:** Supabase Free is live and verified at https://ai-sales-academy-mvp.vercel.app. Copy integrity, existing Google profile preservation, hosted account/isolation/history checks, and voice release checks passed. The Neon archive remains locked against new database connections. Email delivery still awaits a verified sender, the owner is unassigned, and human microphone/speaker testing remains a separate limitation. The 19 October checks below are historical evidence; the dated migration record at the end contains the new release and recovery evidence.

## Confirmed on 19 October 2026

- Hosted release: https://ai-sales-academy-mvp.vercel.app with source in the private https://github.com/tyhall2000/ai-sales-academy-mvp repository. The hosting account uses Vercel Hobby and the connected Neon database uses its free plan. Deployment Protection was not weakened.
- Automated regression checks passed for the hosted persistence, account isolation, call flow, and interface work. The suite has continued to grow; use the current test summary for its total rather than treating an earlier count as the final release count. Opt-in database checks were run separately against provisioned Neon, using isolated synthetic rows. Persistence checks covered durable versioned state, lease contention, stale-write rejection, scoped single-use tickets, account/workspace mapping, and rate increments; test workspace rows were cleaned afterward.
- The hosted voice flow passed against the actual Vercel deployment and Google Gemini: WebSocket ready, native buyer audio, two fictional synthetic learner utterances, two saved learner turns, three saved buyer turns, hangup, real coaching with available objection review, and a targeted next exercise. A following workspace write succeeded, confirming its editing lease was released. No Mac learner data was uploaded.
- Fresh hosted workspaces contain no local history. Tests cover signed expiring cookies, different-browser isolation, exact HTTPS origins, session-bound CSRF, readonly connection settings, shared atomic daily quotas, and HTTP/WebSocket cancellation cleanup. A pre-dispatch disconnect issue found by integration tests was fixed before the final release.
- Automated checks for buyer briefs, device checks, and connected call review isolate saved data and mock provider responses. The assessor wording change passed the learning tests.
- Buyer attitude, difficulty, and fictional background are validated, persisted with sessions and assignments, preserved on retry, and included in both text and realtime buyer prompts. Browser checks confirmed skeptical/advanced settings in the pre-call brief without changing the phone layout.
- A new real Google text objection call in an isolated workspace preserved its buyer settings and produced two validated concern/response pairs with exact transcript evidence. The nullable response schema was accepted by Google. A separate unanswered-concern case was rejected by local evidence validation and saved no assessment; actual model-generated null response output is not marked verified. The assessor instructions now explicitly forbid rating learner objection handling from unanswered buyer words.
- The local speaker tone was exercised in the browser and correctly remained unconfirmed until a human confirms hearing it. Automated device tests cover ten-second microphone cleanup, silence versus detected sound, permission denial, stale capture, selected input/output routing, and unsupported output routing. Neither preflight check sends audio to Google or saves a recording.
- Connected review was checked in the browser: coaching links reveal and highlight exact transcript words, search is cleared when it hides the selected evidence, concern/response links select the correct turn, keyboard tabs work, and older calls explicitly show objection breakdown unavailable. Desktop (1440px) and phone (390px) checks found no horizontal page overflow. The sample stays clearly illustrative and does not update real progress.
- A real Google Gemini 3.8 Live call was tested with a fictional synthetic voice in a separate temporary workspace: native buyer greeting, two streamed learner utterances, two input transcripts, three spoken buyer responses, hangup, persisted transcript, real Gemini coaching, and a targeted next practice. The main learner profile was unchanged by this call test.
- Continuous microphone capture, PCM conversion, playback scheduling, interruption clearing, mute, cancellation, and provider-error cleanup are covered by browser SDK logic tests.
- Real Google SOP, script-improvement, and preparation requests succeeded. SOP editing, persistence, copying, and text download were checked through the interface.
- Manager playbook and assignment creation persisted through the interface; assignment launch opened a real practice. Backend tests cover completion from matching, assessed calls and reject stale assignment evidence.
- Cold/discovery selection and the live phone-call screen were checked in the browser. The visible call interface has no Record/Finish/Send-per-turn workflow.
- Browser console showed no errors or warnings during the final interface check.

## Still requires the presentation device

The user chose to test their microphone and speakers later. Actual human speech capture, echo conditions, hardware playback and perceived conversational latency are not marked verified. Before dialing, click **Check microphone & speakers**, run the ten-second microphone check, and play the tone. Confirm the speaker only if you hear it. Then click **Call buyer** to test the conversation. Use headphones and fictional details.

Google may return quota or high-demand errors. Saved work is preserved; the app does not automatically switch models, enable billing or retry. Each local live call is limited to five minutes; hosted calls use four minutes to leave runtime headroom. The local safety limit is 60 provider requests per day. The hosted app adds one shared atomic 60-request daily cap across visitors, plus a per-workspace mutation rate limit. A live connection reserves one request and feedback uses another. Google also enforces its own quotas.

## Product scope

The local application still runs at http://127.0.0.1:4317 on this Mac with one shared local workspace. The hosted landing page is `/`, the authenticated practice app is `/academy`, account access is `/login`, and the owner console is `/admin`. Hosted accounts have durable Neon workspaces and support signing into the same profile from another browser or device. Secure HttpOnly cookies identify database-backed sessions. The manager practice sandbox is still per workspace; it is not a team membership or employee permissions system. Both local and hosted versions have a small original lesson library and four core skill observations. Read FEATURE COVERAGE.md for the distinction between implemented demo features and the broader Academy vision. Prepared examples and verification conversations are fictional, not evidence of the user's sales ability. No real prospects are dialed.

Official implementation references: https://ai.google.dev/gemini-api/docs/live-api/get-started-websocket and https://ai.google.dev/gemini-api/docs/live-api/capabilities . Google lists the selected Live API in its free tier: https://ai.google.dev/gemini-api/docs/pricing . Actual quota/account availability governs each request.

## Account access update — October 19, 2026

Added real email/password signup, login, logout, durable account workspaces and a navy/aqua account page. Authenticated API requests and voice upgrades resolve a workspace through the verified Better Auth user. Session-scoped CSRF blocks old forms after a new login. Raw passwords are hashed by Better Auth, never retained in app settings or browser storage. Cookie caching is disabled so revoked sessions lose HTTP access immediately; ongoing voice connections recheck the session every five seconds and save completed turns before closing.

Regression checks include cross-tab account-change broadcasts, focus checks and stale-response race protection. The actual Neon authentication case passed separately: schema migration, weak-password rejection, signup, non-plaintext password storage, wrong-password rejection, second-browser login to the same user, logout revocation, independent-device session preservation and session expiry. The real Neon workspace smoke also passed separately, including stable account mapping and legacy workspace isolation. These checks used only isolated synthetic accounts and fictional content; the auth tests made no real email sends or Google requests.

Email verification and password recovery are now implemented; production delivery remains off until a verified owned sender domain is connected. Team membership and differentiated manager permissions remain outside the prototype. The local Mac workspace stays separate from hosted accounts. Human microphone/speaker testing remains pending as previously documented.

The protected Vercel preview passed the real hosted account flow: two isolated accounts, account A’s saved workspace and call recovered through a second login session, account B denied access to A’s call, cross-account CSRF rejected, wrong password rejected, logout invalidated the old cookie, and the independent session remained usable. Synthetic rows were removed afterward and credentials were held only in memory.

An authenticated real Google Live call also passed: native buyer audio (191,042 bytes), logout while connected, server closure after the session check, private API denial, saved buyer transcript after logging back in, and successful subsequent workspace editing. Its synthetic account was cleaned up. This used one provider connection and did not alter the main learner history.

Packaging now explicitly excludes local data, environment files, test work, version-control metadata and generated output from the function. A locally built package passed an actual-credential and private-path scan across 1,410 files. A rejected local package was canceled and removed while still unpublished; the local source’s real keys were never added to GitHub. Use an empty local environment file for packaging-only builds or deploy the source through the normal remote build; do not copy runtime secrets into build inputs.

## Owner administration and recovery update

The owner administration backend passed its nine checks, including an actual isolated Neon smoke. Synthetic-account checks exercised suspension, denied access, reinstatement, prototype plan labeling, Academy access cancellation, permanent deletion, and audit recording. Only rows created for those synthetic accounts were removed. No human accounts were inspected or changed, no owner slot was claimed, and no reset email was sent. Owner authorization is server-only: a trusted user ID, a verified matching configured email, or one private once-only setup claim. Signup order and client role fields cannot grant ownership. The owner is currently unassigned because the user will choose the account later.

The administration feature set includes account search and pagination, session revocation, password-reset requests, and audited actions. Permanent deletion requires current-password reauthentication, the exact typed confirmation, and an available workspace lease. Owner/self destructive actions are blocked. Cancellation changes Academy access only, and a plan label is prototype metadata; this app has no paid subscriptions or payment cancellation integration. Plaintext passwords and a master password are never exposed. A Google-only owner can establish a credential password through the reset flow once email delivery is connected.

The authentication checks passed against actual Neon with all messages captured in memory instead of sent. They confirmed that email-enabled signup withholds a session, unverified sign-in is denied, verification tokens expire after one hour, expired verification is rejected, and verification requires explicit login. Verifying account B while account A is signed in does not replace A's cookie; replaying a verified link does not create a session. Better Auth treats repeated verification as an idempotent success, rather than a spent-token error.

Captured reset-message checks confirmed generic public responses for existing and missing accounts, a fixed trusted reset callback for owner-triggered messages, 30-minute expiry, expired-token rejection, password validation before spending a token, single-use reset tokens, and revocation of both existing browser sessions after a successful reset. Only the new password worked afterward. Current-password reauthentication correctly accepted and rejected synthetic passwords. Both real auth smoke flows passed; synthetic accounts and their remaining verification/session/rate-limit rows were cleaned up. Passwords, tokens, and message URLs were kept in memory and were not written to artifacts.

**Production setup still pending:** Resend terms were accepted and free provisioning was approved, but an owned sender domain has not been supplied. `ACADEMY_EMAIL_READY` remains off. The real transport requires server-only `RESEND_API_KEY`, `EMAIL_FROM`, and `ACADEMY_EMAIL_READY=true`; verification and recovery requests return an explicit setup-required response while delivery is off, and existing email/password accounts retain sign-in. The captured-message tests verify the implementation, not actual inbox delivery.

Google sign-in is implemented with basic `openid`, `email`, and `profile` scopes, account selection, online access, encrypted stored OAuth tokens, and disabled automatic linking. Google registration and Web OAuth client creation are complete. The client credentials are configured as production-only Vercel Secrets, with the canonical production origin configured separately. The live sign-in endpoint matched the registered client and exact callback, emitted a Secure HttpOnly state cookie and S256 PKCE challenge, requested only `openid email profile`, and rejected client-supplied additional scopes or offline access. The live browser button reached Google’s account chooser. The user completed first-account Google consent, the provider callback returned to the stable `/academy` address, and the real signed-in practice studio rendered the new learner profile with its own baseline workspace. The same session showed the owner-unassigned gate at `/admin`, confirming sign-in did not grant ownership. Google sign-in is verified end to end. Google supplies the verified identity for this provider flow; Academy verification and reset-message delivery remain off until a verified sender is connected. Google voice-provider checks described above are separate from Google account authentication.


The website/account release passed 160 automated checks (156 passed, four optional database cases skipped in the default run); the isolated database cases were exercised separately as described above. Public-entry checks distinguish the physical marketing `index.html` from `academy.html`, because the hosting platform serves its default index before the original root rewrite. The local root still opens the offline studio. All public HTML links, assets, and section anchors resolve against the real deployment routes.

A fresh hosted smoke confirmed signup, login, distinct-account workspace isolation, saved history across browser sessions, session-scoped CSRF, incorrect-password rejection, logout revocation, and preservation of an independent device session. Anonymous private APIs returned 401; an ordinary member was denied the owner user directory with 403. Disposable QA accounts and their workspace/session rows were removed afterward. The owner page displayed the unassigned-owner gate rather than user records.


Production release `da68980` is READY at https://ai-sales-academy-mvp.vercel.app/ (Google-enabled deployment: https://ai-sales-academy-6na11n447.vercel.app). Live routing checks confirmed the marketing homepage, Academy entry, login, privacy, recovery, and owner pages. Anonymous private and owner APIs remain denied after publication. Google credentials were scanned against all 75 release source files: no secret match was found; the local setup copy is private and excluded from Git and deployment packages.

The immediate deployment error-log scan returned three PostgreSQL driver warnings about future SSL-mode semantics, rather than application exceptions. This release pins the current driver; the warning says its current `require` behavior verifies the server certificate. Normal hosted account and route checks completed successfully. No external monitoring drain was added.

Google documents a testing-status exception for apps that request only basic identity scopes: https://developers.google.com/identity/protocols/oauth2/production-readiness/overview . The prototype has not requested Gmail, Drive, calendar, or offline access.

## Supabase copy and archived source — 20 October 2026

Supabase Free was provisioned without a paid upgrade. Its PostgreSQL connection passed certificate-verified TLS using the official Supabase CA supplied as server-only `DATABASE_SSL_CA`. Production `DATABASE_URL` and `DATABASE_SSL_CA` have been stored as Vercel Secrets. Existing Google credentials and the authentication/session signing secrets were preserved; Better Auth remains the account system rather than Supabase Auth. The local Mac workspace was not copied.

The final source-to-target copy matched both row counts and fingerprints across all 14 Academy tables. This inventory records aggregate counts only; it contains no names, emails, passwords, tokens, connection strings, or raw workspace data.

| Copied table | Matching rows |
|---|---:|
| `academy_auth_user` | 3 |
| `academy_auth_session` | 3 |
| `academy_auth_account` | 3 |
| `academy_auth_verification` | 0 |
| `academy_auth_rate_limit` | 1 |
| `academy_workspaces` | 4 |
| `academy_account_workspaces` | 3 |
| `academy_leases` | 0 |
| `academy_live_tickets` | 0 |
| `academy_daily_usage` | 2 |
| `academy_rate_usage` | 17 |
| `academy_owner_binding` | 0 |
| `academy_admin_accounts` | 0 |
| `academy_admin_audit` | 0 |

Supabase security checks confirmed RLS plus denied client-role privileges and denied default grants for Academy tables. Actual REST requests against the authentication-user and workspace tables returned HTTP 401 with PostgreSQL permission code `42501`. These checks establish denial of those client API paths; normal application access still uses the server's PostgreSQL connection and Better Auth authorization.

The source archive is protected by a database connection lock, not merely a read-only default. A default read-only setting did not adequately freeze the existing Neon pooled path. The application database was therefore set to `ALLOW_CONNECTIONS=false`; other client backends were terminated, while one retained direct read-only reader completed the copy. New pooled and new direct connections to the source application database were both confirmed denied. A separate administrator connection through the alternate `postgres` database was tested as a recovery path. An attempted source ACL change was rolled back and made no effective ACL changes. The Neon resource is retained, not deleted, and is disconnected from Vercel.

Maintenance router checks passed for blocking private/account GETs, writes, callbacks, and new WebSocket connections before account/storage initialization. Read-only health/configuration remained available. A held final-turn save proved that graceful call shutdown retains its lease until buffered transcript turns are persisted. An already-admitted HTTP response was allowed to complete its save while new writes were refused. These automated checks used mock storage and do not substitute for release tests.

### Live release checks complete

Release commit `b8be2f9` is READY at https://ai-sales-academy-mvp.vercel.app. Deployment `dpl_iFhABra5vkeDavmQRWtGNBx71vEn` is available at https://ai-sales-academy-1lrsgs3hs.vercel.app. The browser's existing Google authentication cookie still opened the original member profile, with one completed practice and the saved unfinished practice visible. Local screenshot evidence is recorded at `outputs/supabase-google-profile-preserved.png`. Google authentication and its credentials were unchanged by the database migration.

The hosted account run passed signup, login, logout, separate-account isolation, saved history, session-scoped CSRF, and ordinary-member denial of the owner directory (HTTP 403). Both disposable accounts created by that run were removed afterward.

An initial post-migration voice rehearsal was interrupted by a local fetch/network failure and a cleanup timeout. Its disposable account was identified and removed. A fresh rerun passed: native buyer audio totaling 193,922 bytes, logout ending the connected call, a saved buyer transcript, release of the workspace lease, and removal of the disposable account. No unresolved migration defect remained from that interrupted rehearsal; the successful rerun supplies the voice release evidence. These synthetic calls do not replace the deferred human microphone and speaker check.

The release error-log scan returned zero entries. The final default regression run contained 181 tests: 177 passed and four opt-in database cases were skipped. A separate targeted Supabase run passed all 30 checks, including the four real database smoke cases.

The final database audit confirmed three users, four workspaces, three account/workspace mappings, zero owner bindings, zero active leases, and zero remaining QA accounts. After normal runtime initialization, all 14 Academy tables still had RLS enabled and client-role SELECT privileges denied. The owner remains unassigned. Verification/reset email delivery remains off pending a verified sender; passing captured-email tests does not claim inbox delivery.

**Rollback condition:** Supabase has accepted post-migration writes. Before reopening the source, pause new traffic, drain work, and preserve/reconcile those changes—including accounts, sessions/revocations, workspace state, and usage counts—before using Neon again. Repointing directly to the older archive would discard work or restore stale access. Reopening the locked application database uses the tested alternate-database administrator path. Only one database should accept app writes at a time; the retained archive is not an active second writer.

## Application security and design review — 2 November 2026

Reviewed release `bc29b86`, deployed as `dpl_42Zy6vXCKs1dx3ZzVd5dMQGPMRQD`, is live at https://ai-sales-academy-mvp.vercel.app. This was a focused source review and controlled application test, not an independent penetration-test certification. No cross-customer data-exfiltration path was demonstrated in the reviewed boundaries. Production abuse/flood tests were avoided; malformed-input and exhaustion tests used local sockets and mock providers. Database configuration checks read catalogs rather than customer records; account tests created and removed only tagged synthetic records.

### Fixes and hardening

| Finding | Change | Evidence |
|---|---|---|
| A valid JSON primitive such as `null` could reach an unchecked live-message property access and throw from the socket handler. | Require an object envelope and stop the affected call safely. | Invalid primitives, arrays, and binary inputs are rejected without taking down the local server. |
| Repeated control events, queued provider events during a slow save, or a non-reading audio client could accumulate work or buffers. | Bound incoming/control event rates, pending operations, and outbound backlog; stop admitting work while completed turns drain. | Real local socket tests cover control floods, a held transcript save, and a paused receiver. Normal hangup/logout still saves admitted transcript turns before releasing the workspace lease. |
| The entire Better Auth browser router exposed account/provider APIs the Academy does not use, including OAuth token export and refresh. | Allow only the actual Academy login, signup, session, logout, Google callback, verification, and recovery methods/paths. | Nineteen hostile method/path variants are rejected before storage initialization. Logged-in hosted test users receive HTTP 404 for token-export/refresh routes. This reduces unnecessary exposure; no library cross-user token leak was demonstrated. |
| Credential-bearing provider requests could follow HTTP redirects, and structured text responses lacked a streamed byte cap. | Reject redirects, cap successful streamed output, and discard untrusted error bodies. | Tests cover redirected request policy, oversize/error responses, and safe errors. A real fictional preparation draft passed after release. These are defense-in-depth changes, not evidence of a prior credential leak. |
| The dependency scan reported the Zod oversized-collection denial-of-service advisory through four affected nodes in the Vercel dependency chain. | Pin `@vercel/functions` to compatible patch `3.10.6`, updating its locked dependencies. | The follow-up npm audit reports zero known advisories. Advisory: https://github.com/advisories/GHSA-mrhx-c7xc-m3w5 . No production exploit through this dependency was demonstrated. |

### Verified data boundaries

- All 14 Academy tables have RLS enabled and effective table/column access denied to `anon`, `authenticated`, and `service_role`. No application tables are published through Realtime; no public client-callable `SECURITY DEFINER` functions or exposed default table grants were found. Public REST probes for account, session, and workspace tables used `limit=0` and returned HTTP 401 / PostgreSQL `42501`, without fetching customer rows. The Supabase advisor connector denied access, so these results come from direct read-only catalog checks and actual REST responses, not an advisor-panel scan.
- Account/workspace resolution, parameterized SQL, session-scoped CSRF, exact-origin checks, private owner binding, logout revocation, and cross-account call/tool boundaries held in tests. Supabase browser roles have no direct Academy table access; per-account authorization for the trusted server connection is enforced by the Academy server.
- AI requests contain the current workspace's scenario, playbook, and conversation rather than other workspaces, database credentials, or provider secrets. The models have no database, CRM, browsing, or executable tool access. A regression verifies that another workspace's marker and a server-secret marker never enter the model request. Prompt instructions cannot grant application permissions; this does not prove that model prose or grading is immune to manipulation.
- Reviewed user/model output is escaped or assigned through `textContent`; exports are plain text. No reproducible stored/reflected XSS or unsafe redirect was found. Account-change, logout, and browser-cache handling hide private views before another account can be displayed.
- Known configured credentials were absent from 79 tracked files and 156 historical Git blobs checked. This checks the known credentials, not every possible unknown secret pattern. The release upload inventory excludes environment files, local data, work files, Git metadata, and agent configuration. Public probes of environment, Git, settings, and server-source paths returned HTTP 404. HSTS, no-referrer, frame denial, content-type protection, and CSP were present.

### Validation results

- Default regression: 190 tests, 186 passed, four opt-in database cases skipped. A separate Supabase-targeted run passed all 31 checks, including those four real database cases. Captured email tests sent no real email.
- Live disposable-account checks passed forged signup-role/verification rejection, owner-directory denial, user/session query spoofing rejection, call/workspace/tool isolation, missing/foreign/cross-account CSRF rejection, token-export denial, login/logout, wrong-password rejection, saved history, and session-specific revocation. One fictional AI preparation request returned a validated draft. Both test accounts were removed afterward; global usage counters were retained.
- A separate synthetic hosted voice check received 181,922 bytes of buyer audio, saved the buyer transcript, ended on logout, denied the revoked session, released the workspace lease, and removed its test account. The existing Google-signed-in profile and saved progress also opened in the updated browser UI. Credentials and Google registration were unchanged. No human microphone recording was made during this review.
- The release-scoped error-log scan returned zero entries. Desktop and 390px phone-width checks found no horizontal overflow; mobile navigation worked. The public page, studio setup, login, and call view retain functional IDs and workflows. The call layout and aqua/navy colors remain; decorative orbs, rotated preview cards, and repetitive slogan copy were removed from the marketing/setup screens.

### Remaining limits

The free public demo can still have its shared allowance exhausted through otherwise valid account use. Email delivery and verification requirements remain off until the owner supplies a verified sender; owner activation is still intentionally unassigned. Public enrollment and the small shared quota are not an enterprise abuse-control system.

The server database connection remains a privileged trust boundary; this review did not replace it with a separate restricted runtime role or audit all cloud-account administration settings. Future changes to database access, shared teams, RAG, or model tools require new authorization tests. Model responses and semantic coaching can still be wrong or manipulated despite transcript-evidence checks.

Keep confidential, personal, and real customer records out of the current demonstration. Google's unpaid-service terms describe product-improvement processing and possible human review and instruct users not to submit sensitive, confidential, or personal information: https://aistudio.google.com/docs/terms#data-use-unpaid . No paid provider plan, additional security service, or new data source was enabled by this update.

## Feature expansion and navigation — 2 November 2026

### Functional scope

Added private learning preferences, a ten-question knowledge check, eight original draft B2B/B2C courses, 16 lessons with examples/exercises and 48 quiz questions, saved/AI-generated scenarios, automatic or manual difficulty, permissioned reference notes with bounded lexical retrieval, 1/3/7-day practice reviews, retained-strength reviews, exact-transcript bookmarks, and private self-reported outcomes/confidence.

The formative practice score is calculated from four equally weighted observed skill statuses. Unknown skills prevent a numeric score; quizzes, self-reported outcomes, and model-provided aggregate numbers cannot increase it. This is a prototype rubric, not validated sales readiness or a revenue prediction.

Shared Teams use separate server-only tables for teams, memberships, hashed invitations, versioned assignments, and explicitly shared submissions. Joining is pending until owner approval. Owners manage team membership; managers assign practice and review explicitly shared results. Personal history is not available through team controls. Summary sharing contains skill statuses; transcript/detailed-feedback sharing requires an additional choice. Withdrawal clears shared content, and removal also revokes submissions. Membership and assignment versions are rechecked before further team practice and before live-provider admission, with active-call revocation checked during hosted session monitoring.

### Verification

- Full regression: **274 tests total; 269 passed, zero failures, five opt-in database cases skipped**. This includes new cross-workspace, role/identity-forgery, exact-evidence, CSRF/origin, reference-scope, sharing-consent, stale-version, ticket-revocation, buffered voice-save, and navigation tests.
- Separate native Supabase Teams suite: **14/14 passed**, including real pending/approval, assigned practice validation, sharing, withdrawal, and cascade cleanup. The existing five workspace fingerprints were unchanged. Supabase reports PostgreSQL 17.11. All **19** Academy tables have RLS and no effective table/column access for browser/API roles. New schema security is applied transactionally, with indexes for ownership, memberships, assignments, and shared-result queries.
- Real Google provider flow: four fictional requests generated a new saved scenario, produced two buyer replies, and saved transcript-checked coaching with an approved reference note. The dashboard recorded the completed practice. Only two skills were observed, so the overall numeric score correctly remained absent. The isolated local test data was removed; real learner profiles were not modified.
- Browser checks: saved learning preferences, exercise notes, quiz grading/completion, a saved B2C scenario opening the existing voice studio, call resume after reload, owner team creation/playbook, pending learner join, explicit owner approval, a targeted assigned call, and role-specific screens. Team checks used exact-tagged disposable profiles and verified cleanup afterward.
- Desktop and actual 390-pixel phone viewport checks: six persistent task destinations, contextual navigation, mobile drawer/focus behavior, compact native B2B/B2C course selection, complete tab labels, back navigation, and no horizontal page overflow (375-pixel content width including the scrollbar). Temporary viewport overrides were reset. Unsaved lesson reflections survive switching courses.

No dependencies, paid services, new provider keys, or OAuth settings were added. Existing email-sender and platform-owner setup remain intentionally deferred. Human microphone/speaker quality and curriculum expert validation are not established by these checks. Hosted publication and post-release checks passed as recorded below.


### Hosted publication and final checks

The reviewed feature commit is `ebd3ef4`. Vercel built `https://ai-sales-academy-c5nfywl4n.vercel.app` (`dpl_CsMXzQtdroxgfPbqSaZNx7msCsxF`) successfully. Before promotion, the protected release returned health 200, unauthenticated Academy data 401, and the exact expected navigation-file checksum and module includes. It was promoted to `https://ai-sales-academy-mvp.vercel.app`.

The canonical public site then passed an actual two-account run covering catalog/score boundaries, learning preferences, diagnostic, read/quiz/reflection persistence, reference approval, private scenarios/outcomes, cross-account resource rejection, team pending membership and owner approval, assignment versioning, trusted manager settings, and private-call isolation. Three fictional real-provider requests produced two buyer turns and transcript-checked coaching. The learner explicitly shared only skill statuses; owner views contained no personal transcript, rationales, financial notes, or unrelated practice. Withdrawal cleared the shared result and a stale retry could not restore it. Member removal blocked team reads, new assigned practice, and additional prompts while preserving the learner's own historical transcript. Both disposable profiles and their teams, mappings, and workspaces were removed with guarded cleanup; the global usage counter was retained.

The existing Google-signed-in Ty Hall profile opened the published Courses screen without a new sign-in. No OAuth settings, credentials, or owner binding were changed. The local app is also running the updated code at `http://127.0.0.1:4317` with its existing local AI connection. Temporary UI test servers/profiles were stopped and cleaned, and the normal browser viewport was restored. The release package had 66 files, all required new modules, zero private-path uploads, and zero matches to the known runtime credentials checked against the staged source.
