# AI Sales Academy prototype

A coded sales-practice workspace with saved offers, fictional buyers/companies, reusable scenarios, an interactive Objection map, continuous voice calls, and transcript-linked feedback. The main workspace uses neutral colors with blue accents and keeps the existing phone-call studio. Use fictional or redacted business information in the demonstration.

**Saved-workspace update — 3 November 2026:** Courses, lessons, quizzes, and course-completion navigation are removed. Solo users can save their own offers and practice profiles. Team owners/managers can build a shared company library from permissioned call excerpts and publish reusable practice for learners. Learner-only team members practice authorized scenarios; authoring restrictions are checked on the server. These capabilities currently derive from membership roles, **not paid subscription billing**. The product now opens on saved scenarios rather than a fresh conversation form. New scenarios, variants, and calls require explicit actions. Navigation separates **Practice, Objection map, Offers, Library, Review, and Team**.

Save an offer and ask for a draft review of its clarity, missing evidence, and positioning. Import a redacted transcript or an audio excerpt up to 3 MiB; shorter excerpts around five minutes work best. Audio is sent to Google for transcription and is not stored by the Academy. Review/redact the resulting text (maximum 20,000 characters) and confirm permission before saving. AI call analysis supplies exact-quote objections, response approaches, and fictional scenario ideas for review and explicit saving. Free-tier Google inputs may be used to improve its products.

Practice feedback uses four observed conversation skills. Numeric scores require evidence for all four, remain uncalibrated, and do not predict sales or revenue. The Academy is a practice product, not a course provider or source of professional sales certification. Prior course records remain inert private legacy data, not an offered feature. Consult [feature coverage](FEATURE%20COVERAGE.md) for scope and [verification](VERIFICATION.md) for the current release's actual checks. No paid services or new dependencies were added for this update.

The earlier security patches remain: constrained live-call messages/buffers, closed browser OAuth-token export routes, bounded provider responses, rejected credential-bearing redirects, authenticated workspace isolation, and server-only secrets. These address specific risks and are not a security certification.

**Database migration complete — 20 October 2026:** Supabase Free is live at [ai-sales-academy-mvp.vercel.app](https://ai-sales-academy-mvp.vercel.app), with matching copy counts/fingerprints across all 14 Academy tables and successful production account, saved-profile, persistence, and voice checks. The existing Google-signed-in profile and saved practices remained available. The retained Neon source is archived with new connections disabled and is disconnected from Vercel. Better Auth, Google credentials, and signing secrets are unchanged. Email delivery still awaits a verified sender, and the owner remains unassigned. The local Mac workspace is separate and was not copied.

## Open the app

**Hosted demo:** [ai-sales-academy-mvp.vercel.app](https://ai-sales-academy-mvp.vercel.app). The public landing page is `/`, the practice app is `/academy`, account access is `/login`, and the owner console is `/admin`. Open it in a browser; visitors do not install anything or supply an API key. The [source repository](https://github.com/tyhall2000/ai-sales-academy-mvp) is private and requires repository access.

Choose **Create account** on the hosted login page and enter your name, email, and a password of 10–128 characters. Returning learners choose **Sign in**, or use the connected Google sign-in. The account menu shows your name and email and includes **Sign out**. Better Auth verifies credentials against the hosted PostgreSQL database and uses a signed, Secure, HttpOnly session cookie. Passwords are hashed by Better Auth; the app never saves plaintext passwords. Each authenticated account owns a separate saved profile, practice history, tools, and playbook. Signing in to the same account on another device returns to that profile.

Email verification and password recovery are implemented and tested, but **production email delivery is pending a verified owned sender domain**. Resend terms have been accepted and the free setup approved; `ACADEMY_EMAIL_READY` remains off, so existing email/password accounts can still sign in. Recovery and verification email requests explicitly report that setup is required instead of pretending a message was sent. Once delivery is enabled, new or unverified email/password accounts must verify their address, then sign in explicitly. Verification links expire after one hour. Reset links expire after 30 minutes, work once, and revoke all account sessions after a successful reset.

Google sign-in is connected in production and has passed the actual account-chooser, provider callback, and signed-in Academy flow. The Web OAuth credentials remain server-only. It requests basic identity scopes, and automatic account linking is disabled. Owner access is separate from the manager-style practice sandbox and is currently unassigned; the first signup never becomes an administrator automatically.

An earlier anonymous hosted workspace can be claimed once by an authenticated account using its valid old cookie; an existing account never replaces its profile with another browser’s anonymous history. Local Mac history is not uploaded. Signing out ends the current browser’s session; other devices have their own sessions. Open calls in a revoked session are stopped by server checks within about five seconds.

**Local option:**

Double-click **Start AI Sales Academy.command** in this folder. The app opens at **http://127.0.0.1:4317**. Keep the window opened by the launcher running while you use the app. If the app is already running, the launcher opens the existing studio.

The local copy already has its required dependencies installed. The launcher uses the Node.js runtime available in this Codex workspace, or a normal Node.js installation when available. No paid hosting or public deployment is required.

A fresh source copy requires **Node.js 24**. Run `npm ci` in this folder to install the locked dependencies, then `npm start` or use the launcher. `npm install` is an alternative when intentionally updating dependencies. The Supabase migration uses `pg` for hosted PostgreSQL access and Better Auth accounts, and `ws` for live calls; the local option continues to save data on the Mac. The existing local copy does not need setup repeated.

The localhost address works only on the Mac running the app. Share the hosted HTTPS link for browser demos. Local and hosted histories are separate; this deployment does not upload the Mac's existing learner data.

## A straightforward demonstration

1. Open **Offers** and save a fictional offer. Ask for a draft refinement review; distinguish supplied proof from claims that still need validation.
2. In **Library**, save a fictional company and buyer. Optionally import a redacted, permissioned call excerpt, review its transcript, and analyze it. Save useful extracted objections or scenario suggestions explicitly.
3. Open **Practice → Saved scenarios**. Save a baseline using the offer/buyer, then reopen it and choose voice or text practice. The baseline stays reusable; returning to Practice does not automatically start another conversation.
4. In the voice studio, choose **Check microphone & speakers**, confirm the actual devices, then **Call buyer**. Speak naturally, pause for responses, and interrupt when appropriate. No per-turn recording buttons are required.
5. After at least two meaningful learner replies, choose **Hang up & review**. Follow coaching and objection quotes to their exact transcript turns. Save a useful moment for later.
6. Open the **Objection map** and select a saved response approach. Try it in text or out loud in a back-and-forth simulated conversation; the suggested words are hypotheses to test, not guaranteed rebuttals.
7. Create an explicit focused variation if useful. The saved child retains its baseline link. For a team, an owner/manager publishes the saved scenario/objection; a learner opens the authorized assignment instead of authoring a separate scenario.

Hosted live calls cap at four minutes and local calls at five. Text AI also depends on connection/quota. The clearly labeled sample walkthrough requires no live AI and never counts as personal progress. Actual microphone, speaker, echo conditions, and perceived conversation quality require a human check on the demonstration device.

## Buyer brief and practice settings

The scenario form includes **Friendly**, **Neutral**, or **Skeptical** buyer attitudes, **Beginner**, **Intermediate**, or **Advanced** difficulty, and optional background such as priorities, constraints, or an existing approach. The call studio's buyer brief keeps that context visible before the call. These settings also work in the Objection Lab and manager assignments, are saved with the session, and carry into retry practice.

Attitude and difficulty guide the AI buyer's behavior in text and live calls. They do not certify an objective difficulty level or change the four core coaching skills. A friendly buyer can still decline; an advanced buyer should ask deeper questions rather than become abusive or impossible to satisfy. Automatic calibrated difficulty progression remains future work.

## Microphone and speaker checks

Choose **Check microphone & speakers** in the call studio to open the sound-check dialog. Opening it does not request microphone access.

- **Check microphone:** allow permission and say a few words. The meter shows actual input, and the check stops automatically after ten seconds. **Stop check** ends it sooner. “Input detected” means the selected microphone responded to sound; it does not verify the speaker's identity or guarantee call quality. Silence is not a successful check.
- **Play test tone:** listen for a short local tone, then choose **I heard it** only if you heard it. The app does not automatically mark your speakers as working.
- Choose a microphone after permission reveals device names. Choose a speaker when the browser supports audio-output routing; otherwise the dialog explains that it uses your system speaker and that output changes belong in your device's sound settings. The live call uses the selected devices.

These pre-call checks run entirely on your device: no API requests, Google audio transmission, saved recording, or API credits. Closing the dialog, changing views, or starting a call stops any check and releases its microphone. Selections and completed confirmations remain for the current page session, unless the devices change. Live-call audio itself still goes to Google as explained below. Actual human microphone and speaker verification on the presentation device remains pending.

## Connected call review

After feedback is saved, the review screen brings the full text transcript and coaching into one workspace. Search the transcript or choose a coaching excerpt to jump to its verified turn and highlight the quoted words. The **Coaching** tab shows the four skill observations, their explanations, and supporting excerpts.

The **Objections** tab connects each identified buyer concern to the learner's response and an adjustment to try next. Both excerpts link back to their transcript turns. An unanswered concern is shown as an unobserved response. An older call without this breakdown says that it is unavailable; it is not treated as a call with no objections. A transcript-quality concern defers objection review. New calls with a completed breakdown can explicitly report that no buyer objections were identified.

This is transcript review, not audio replay: raw call recordings are not stored. Check AI feedback against the quoted conversation before relying on it.

## Continuing practice

The baseline gathers evidence across opening, discovery, objection handling, and a clear next step. Saved feedback recommends focused practice and retained-strength review. A deliberate variation action creates a separate relevant situation; it does not replace the baseline or publish company material without admin control. Personal calls may adapt difficulty, while team practice keeps the authorized company baseline and buyer settings.

Supabase PostgreSQL stores signed-in profiles, saved libraries, calls, and progress; the local app saves to this Mac. Counts and skill signals derive from actual saved live sessions, not imported customer conversations or fabricated revenue. Unsent reply drafts can survive switching views in the current browser session; they are not guaranteed across reloads. The sample walkthrough is illustrative and never increases progress.

## Objection map

Save a buyer concern, category, and several response approaches, optionally linked to an offer, fictional buyer, and exact call-source quote. Select an approach and choose text practice or **Try out loud**. The existing voice studio runs a continuous buyer conversation, not a read-a-line recording exercise. The buyer starts from the concern and reacts to actual replies. An opening can legitimately remain unobserved because an objection drill begins mid-conversation. A respectful decline is not automatically poor performance.

## Sales Toolkit

Choose a tool and add your offer, buyer, and goal:

- **SOP builder:** turn the current process and context into a repeatable working sales process.
- **Script improver:** supply an existing script and receive a revised working draft.
- **Call preparation:** build a call plan from the information you supply. The app does not independently research the prospect or invent missing prospect facts.

Generated material appears beside or below the form. Open **Edit before using or exporting** to revise it, then **Save edits**. **Copy document** and **Download document** use the editable text; downloads are plain-text `.txt` files. Saved drafts can be reopened from the toolkit's history.

Review facts, claims, company policy, and suitability before using a generated draft with customers. These documents are working materials, not validated expert training.

## Team authoring and publishing

A signed-in team owner/manager can save shared offers, fictional companies/buyers, permissioned call transcripts, objections, and reusable scenarios in the team's private library. AI review produces drafts outside the database transaction; saving rechecks role and library revision. Publish a saved scenario or objection as an assignment for a learner or the team. Repeated publication reuses matching assigned practice instead of duplicating the baseline.

Active learner-only members cannot author personal or shared practice material or switch a browser plan field to gain author access. They can practice authorized assignments, request adaptive focus within the company baseline, review private calls, and choose whether to share results. Owners approve membership and manage roles; manager privileges do not grant global platform administration. These are prototype membership capabilities, not paid-plan enrollment or checkout.

Sharing is explicit: summary-only shares contain skill statuses; full sharing can include that selected transcript/coaching. Unrelated personal history and financial notes stay private. Learners can withdraw a share. Role removal, archived assignments, and assignment version changes block further use; past private calls remain readable. The older **Personal playbook** is a private workspace tool, separate from shared team permissions. Local unauthenticated use has one workspace and no hosted team identity.

## Live simulated calls

The primary voice experience is a continuous browser call. Set the call type, choose **Open call studio**, and then **Call buyer**. Allow microphone access and use headphones to reduce speaker audio entering the microphone.

Speak normally and pause for the buyer. Google handles turn detection; speaking while the buyer is talking interrupts its response. **Mute microphone** temporarily stops your input. **Hang up & review** ends the call and requests assessment when there are at least two usable learner replies. There are no per-turn recording or Send controls in this mode.

Calls stop after **240 seconds hosted** or **300 seconds locally**. Completed transcript turns remain saved if the call ends or disconnects; review the saved conversation before reconnecting or assessing it. The call studio supports cold-call and scheduled discovery-call contexts. It simulates a buyer inside the app and does not dial real prospects.

Native audio and both sides' transcriptions pass through the app's server connection to Google: Vercel for the hosted demo or the local server on the Mac. The permanent API key stays server-side. **Raw call audio is not persisted by this app**; completed text turns are saved for feedback and progress. Google's free-tier inputs and outputs may be used to improve its products. Use fictional practice content, not confidential customer information.

Written coaching remains available after a call, and **Hear coaching feedback** offers separate spoken playback. Hosted playback is limited to a short coaching summary to keep the audio response small; the full written feedback is unaffected. Text practice is also available. The older record/transcribe/review/send controls are hidden from the primary call experience.

### What has been checked

An isolated end-to-end Google Live test passed with a native-audio greeting, two streamed fictional spoken learner replies, learner and buyer transcriptions, hangup, saved conversation turns, real AI assessment, and selection of the next targeted-practice stage. That test used two learner turns and three buyer turns, and did not alter the main learner profile. That was the earlier provider verification baseline. Automated checks also cover the new buyer settings, device-check lifecycle, and linked review behavior; consult the current test run for the latest suite result.

This establishes a working provider-to-assessment prototype path. The user's actual microphone, speakers, browser permissions, and conversational timing on the presentation device **still need a human device check**; that check was deferred by the user. Do not describe microphone hardware or real-user interruption quality as already verified.

The actual Vercel deployment passed the complete synthetic voice check: Google WebSocket ready, native buyer audio, two streamed fictional learner replies, saved turns from both sides, hangup, real coaching, and a targeted next practice. A following workspace write succeeded. Subsequent hosted account checks covered isolated profiles and logout revocation during a real Google connection. Isolated Neon tests also exercised owner administration and captured verification/reset messages without sending email. These checks do not replace a human microphone and speaker check. See `VERIFICATION.md` for the evidence and remaining setup.

Real API checks also returned working SOP, script-improvement, and call-preparation documents. SOP editing, saving, copying, and downloading were checked. Model quotas and account availability still apply; the app does not start a paid fallback automatically.

## AI connection and cost

**Hosted:** Google connection settings and models are managed by the demo owner. Visitors cannot replace, test, or delete the server key and do not need a personal key. Connection settings are read-only.

**Local:** open **Connection settings** and paste your own Google AI Studio key into the password field if a key is not already configured. The key is sent to the local server and stored privately on this computer. It is not put in browser storage, page source, call history, or the distributable source files. Local connection settings can test or remove the saved key.

The live deployment uses **Vercel Hobby** and **Supabase Free**. The former Neon Free source is retained offline rather than deleted. No paid hosting or database upgrade was enabled. Use Google's free tier and do not enable paid billing for this demonstration. Account and model quotas determine availability. An error stops the request and explains what happened; it must not create a pretend AI answer or silently switch to a paid provider.

The hosted demo enforces **60 AI/provider requests per UTC day across all visitors**, not 60 per visitor, plus **45 mutations per minute per account workspace**. A call connection, feedback assessment, and tool generation are separate requests; a call is not the only operation that consumes the allowance. Browser-only sound checks consume none. Clearing cookies does not reset the global AI allowance. The local app keeps its own 60-request daily cap and request limiter.

For development, `GEMINI_API_KEY` supplies a server-side key and `GEMINI_MODEL` can select an allowed model. Hosted storage uses `DATABASE_URL`; session signing uses `ACADEMY_SESSION_SECRET` (or an optional separate `BETTER_AUTH_SECRET` for authentication). Keep these in server environment secrets or ignored `.env` files, never Git, browser code, logs, or shared documents. The default text model is `gemini-flash-lite-latest`; there is no automatic model fallback. An alias may change its underlying model over time. The continuous call uses a separately available Google Live model; coaching playback uses a TTS model. Their free quotas and availability can differ from text generation.

## Where practice data is stored

**Hosted:** Supabase PostgreSQL stores authentication records (name, email, hashed password, expiring sessions) and each account’s practice sessions, assessments, profile, working drafts, guidance, and assignments. The live release is verified; the old Neon copy is retained offline for recovery. The browser’s HttpOnly cookie authenticates its session; it does not contain transcripts or the Google/database keys. Clearing cookies signs this browser out; signing in again restores the account’s profile. Authenticated HTTP requests and live-call connections resolve the workspace from the server-verified account, never a client-supplied user or workspace ID. Signing out revokes the session in the database; private HTTP access stops immediately and active calls recheck session validity every five seconds.

**Local:** the private `.local-data` directory stores sessions, assessments, progression, working drafts, workspace guidance, assignments, and the locally saved key. Raw microphone and buyer audio are not saved there. The local server only listens on the loopback address and should not be exposed directly to the public internet; the hosted router adds verified account isolation and durable persistence.

**Clear my practice history** in the hosted demo, or **Clear local practice history** locally, removes the current workspace's calls and learner profile and resets assignment completion links. It preserves the playbook, assignments, working documents, and usage allowance counts. Hosted visitors cannot remove the server key; remove a locally saved key separately through local connection settings.

Lessons and rubrics are original draft prototype content. A qualified sales practitioner has not reviewed or validated them. AI feedback is formative practice evidence, not a certification, proof of lasting job competence, or a prediction of higher revenue. The app does not process payments or make employment decisions.

## Development checks

After dependencies are installed, run `npm test` (or `node --test tests/*.test.mjs`) from this folder. Normal automated runs use fixtures and simulated providers rather than spending API credits. Optional isolated PostgreSQL checks use `RUN_CLOUD_DB_SMOKE=1`, `RUN_CLOUD_AUTH_SMOKE=1`, or `RUN_CLOUD_ADMIN_SMOKE=1` with an ignored server environment file; authentication email tests capture messages in memory and do not send them. The final regression run recorded 181 tests: 177 passed and four optional real-database checks were skipped. Those four Supabase smoke cases passed separately in a targeted 30-check run. Historical Neon checks and the successful live Supabase account/voice checks are recorded in `VERIFICATION.md`. A human check of the presentation device's microphone and speakers is still pending.

Official references:

- [Google API keys](https://ai.google.dev/gemini-api/docs/api-key)
- [Google API pricing](https://ai.google.dev/gemini-api/docs/pricing)
- [Google API rate limits](https://ai.google.dev/gemini-api/docs/rate-limits)
- [Google API terms](https://ai.google.dev/gemini-api/terms)

## Hosted account setup

Supabase provides PostgreSQL storage; Better Auth remains the account system, so no Supabase Auth identity migration or paid authentication service is required. The copy must preserve the existing `academy_auth_*` records, workspace mappings, password hashes, encrypted OAuth records, and server-only signing secrets. `academy_account_workspaces` maps an authenticated user to a stable workspace. The initial deployment applied the installed library’s generated migration before public traffic; initialization checks for missing schema. Auth routes are under `/api/auth/*`; `/login` serves account access and `/reset-password` handles a valid reset link. `/api/auth-config` exposes capability flags only. Exact configured HTTPS origins are allowed, and account mutations have a database-backed rate limit. Cookies stay host-scoped; preview and production sessions are separate.

Use the server-only PostgreSQL connection from Supabase's **Connect** dialog, with TLS enabled, as `DATABASE_URL`. Serverless instances should use the appropriate pooler connection and bounded connection pools. The browser does not need a Supabase publishable, secret, or service-role key. Academy tables must not be exposed to Supabase's public Data API roles. Current connection and migration guidance: [PostgreSQL connections](https://supabase.com/docs/guides/database/connecting-to-postgres), [Neon to Supabase](https://supabase.com/docs/guides/platform/migrating-to-supabase/neon).

The connection has passed certificate-verified TLS checks using Supabase's official CA. Configure that PEM certificate privately as `DATABASE_SSL_CA` when the runtime does not already trust its chain; both real newlines and escaped `\n` are accepted. The server passes the CA with certificate verification enabled. Without a configured CA, remote connections use `sslmode=verify-full`. Fix certificate configuration rather than using `rejectUnauthorized: false`; the database migration must not weaken transport verification. Both the database copy and the live production release have passed their separate checks.

For real email delivery, privately configure `RESEND_API_KEY` and `EMAIL_FROM` after verifying an owned sender domain, then set `ACADEMY_EMAIL_READY=true`. Until all three are ready, email requirements and delivery stay off. Google is connected in production through the configured Web OAuth client and exact `/api/auth/callback/google` redirect. Keep all credentials in Vercel server environment secrets or ignored local files. The example environment file contains variable names and safe defaults only.

## Database cutover pause

`ACADEMY_MAINTENANCE` defaults to `false`. Setting it to `true` pauses hosted account and private API requests, including Google/email callbacks and new live calls, with a migration message, HTTP 503, and a 60-second retry suggestion. Read-only health and capability endpoints remain available without accessing the database. Existing calls close through the normal transcript-save path on the next session check; their lease is released after the final save. Already-admitted HTTP operations can finish saving.

For this cutover, the source application database was locked with PostgreSQL `ALLOW_CONNECTIONS=false`, other client backends were terminated, and a retained direct read-only connection completed the final copy. Both new pooled and direct source connections were confirmed denied. A default read-only setting alone was insufficient for the old pooler, so it is not the archive protection relied on here. A separate administrator connection through the `postgres` database was tested for recovery. The Neon resource is retained and disconnected from Vercel; do not reopen its application database during normal Supabase operation.

Copy validation matched all 14 table counts and fingerprints, including three users, three account sessions, three linked credentials, four workspaces, and three account/workspace mappings. Supabase RLS and denied client-role/default grants were checked through SQL; actual REST attempts against account and workspace tables were denied. Production `DATABASE_URL` and `DATABASE_SSL_CA` are stored as secrets; Google and signing secrets are unchanged. Release `b8be2f9` passed live account, profile-preservation, persistence, and voice checks, and the release error-log scan returned zero entries. See `VERIFICATION.md` for the copy inventory and the interrupted voice rehearsal followed by its successful rerun.

For rollback, pause new traffic and drain saves/calls first. **Supabase has now accepted post-migration writes, so do not simply point the app back to Neon.** Preserve and reconcile those changes first, including sessions and revocations, account changes, practice data, and usage counts; otherwise rollback would discard new work or restore stale access. Reopening the archive uses the tested alternate-database administrator path. Keep only one database writable for the app. The archive is a recovery resource, not a current second copy of new Supabase activity.

## Owner administration

The `/admin` console supports paginated account search, suspension and reinstatement, Academy access cancellation, session revocation, password-reset requests, prototype plan labels, permanent account/workspace deletion, and an audit trail. Suspension and cancellation revoke account sessions; open calls recheck access. Permanent deletion requires current-password reauthentication and the exact typed account confirmation, and is refused while the target workspace has an active editing/call lease. The owner cannot suspend or delete their own account through these actions.

### AI controls and default scenarios

From **Owner Dashboard → AI controls**, choose a supported Gemini model for text practice and a Gemini Live model for new voice calls. Coaching and AI tools can use their own text models or inherit the text practice model. The text AI switch covers text practice, feedback, tools, call imports, transcription, and speech synthesis. The live voice switch controls new live conversations. Calls already in progress can finish with the settings in effect when they started.

Set a sitewide daily request limit, a default per-account daily limit, and a maximum duration for new voice calls. Daily usage resets at midnight UTC. The sitewide cap starts at 60 and setting it to zero pauses new provider requests. A value of zero in the **sitewide default per-account** field uses the sitewide cap as each account's ceiling. The fixed sample walkthrough is available while AI is paused. Provider quotas still apply.

Open **Accounts → AI policy** for an individual or **Team AI policies** for shared work. Each editor supports separate text practice, coaching, tool and live voice models, daily request budgets, a maximum call duration, and switches for text practice, coaching, tools and live voice. Choose **Inherit** to use the broader policy. A limit of zero in a scoped policy pauses AI for that account or team.

- Account model choices apply in personal practice and the owner demo. An assigned team practice or shared library action uses that team's choices. Where coaching and tools have no model set at either level, they follow the effective text practice model.
- The account's permissions and request limit follow the account across personal, demo and team work. A team request counts toward the account, the team and the sitewide budget. Each ceiling must have room, and a pause at any applicable level takes precedence. The shortest applicable call duration governs a new call.
- Select personal practice or an active team in the account editor to preview the full policy in that context. Team previews show the shared policy before an individual account's restrictions. The preview shows where each setting comes from, and saving requires a current preview of the same draft. Saved scenarios and practice data live separately from these policies.

The **Default role-play scenarios** section manages fictional templates in the Academy scenario builder. Add, edit, duplicate, reorder, hide, remove, or restore the built-in templates. Templates appear in the order you choose. When learners save a template, their own copy is independent. Catalog changes take effect when the app next loads the starter list. The role-play practice and sample walkthrough already saved in the owner demo are separate from this catalog.

Settings saves require a verified owner session and record an audit entry. Reload the settings if another tab saved a newer version before you. The platform starts with the deployed model, quota, call duration, and built-in templates until the first owner save.

There are **no paid subscriptions or billing integration**. Canceling access affects Academy access only; a plan label is descriptive prototype metadata, not proof of payment or a billing change. Owners cannot read plaintext passwords or use a master password. Password assistance sends the real reset flow only after email delivery is enabled.

Production owner access uses the existing Google sign-in for the verified account selected by Ty. The server binds the role to that account's ID. For a new installation, assign an owner as follows:

1. Create the intended account. To bind by email, the address must be verified; an unverified matching email never grants ownership.
2. Configure a trusted `ACADEMY_OWNER_USER_ID`, or configure `ACADEMY_OWNER_EMAIL` for a verified matching account. These are server environment bindings, never browser role fields.
3. Alternatively, configure a private random `ACADEMY_OWNER_SETUP_SECRET` of at least 32 characters. The verified intended account can claim the unassigned owner slot once using that code and its current password. The setup form appears only when this capability is enabled. A claimed owner cannot be replaced through the claim endpoint.

Choose one activation method; never put a setup secret in a public page or repository. A Google-only owner needs a credential password for sensitive reauthentication; once email delivery is ready, the password-reset flow can establish that password.

### Demo workspace

After platform owner access is assigned to a verified account, choose **Open demo workspace** from the owner console or Academy account menu. The demo starts with a fictional dispatch manager and a saved discovery scenario. It also includes a related offer, company, and objection with two responses to try. Use the sample walkthrough to present without an AI connection, or run text and voice practice when the hosted provider is available.

Demo work is saved separately from personal practice. Choose **Exit demo** to return to the regular Academy. The server requires current owner access on demo requests and live calls. Shared teams and account administration use the regular workspace. Live demo practice shares the hosted AI allowance.

The local server remains a separate offline-capable workspace. Its **Online profile** link opens the hosted login page. Do not expose the local server as the hosted account application.
