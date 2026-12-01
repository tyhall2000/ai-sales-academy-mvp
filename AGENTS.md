# AI Sales Academy: instructions for coding agents

This is Ty Hall's sales-practice application. These rules apply to every coding agent that works on it, including OpenAI Codex, ChatGPT and Claude Code. **This file is the single source of truth.** `CLAUDE.md` only imports it. Change rules here, not there.

## Working across Codex and Claude Code

- **One repository, one shared line.** The private repo is `github.com/tyhall2000/ai-sales-academy-mvp`. `main` holds the current app and is what production runs. Before starting, check `git status` and pull `main`. Finish each piece of work as a commit with a plain description, so the next agent can see what changed.
- **Pushing `main` deploys production.** Vercel builds `main` automatically. Do not push, deploy, or create public links without Ty's explicit instruction for that change. Feature branches are fine for review.
- **Two local copies exist on this Mac.** Both are clones of the same repo and sit side by side under the ChatGPT project folder:
  - `prototype/`: the original Codex working copy. Its local app uses port **4317** and its `.local-data`. It also holds the hosted configuration files described under "Security and data rules". Do not stop the app running on 4317.
  - `claude-code-rebuild/`: the Claude Code copy. Its local app uses port **4318**. It has no secrets and no user data.

  Whichever copy you work in, pull `main` first. The other copy may be behind.
- **Leave a trail.** Record notable product or infrastructure changes in `REBUILD-NOTES.md`: what changed, what was tested, and what was not verified. The next agent may be a different tool with no memory of your session.
- The parent folder's `AGENTS.md` and `sources/` are managed by the ChatGPT project mirror. They are read-only reference: do not edit, rename, or delete them. They may be replaced when a new ChatGPT task is created.
- Agent-specific add-ons stay out of Git. Examples are `prototype/.agents/skills` (the Supabase and Neon skills) and `.claude/`.

## Product requirements

- This is a practical sales workspace, not a course provider. Do not add courses, lessons, quizzes, trainer endorsements, or professional certifications.
- Preserve:
  - saved offers and offer refinement;
  - fictional companies and buyer profiles;
  - reusable B2B/B2C cold-call and discovery scenarios;
  - folders, tags, and the guided scenario builder;
  - explicit actions to create and vary scenarios.

  Returning to Practice must not create a new scenario or conversation.
- Voice must simulate a continuous phone call, with automatic turn-taking and interruption. Never replace it with record/send/finish controls for every turn. Preserve:
  - the existing call-studio layout and buyer brief;
  - the attitude and difficulty settings;
  - the microphone check and speaker check.
- Preserve the Objection map, multiple response approaches, and back-and-forth practice in both voice and text.
- Preserve:
  - permissioned or redacted call-source import;
  - transcript review;
  - exact-quote objection extraction;
  - scenario suggestions, which are saved only when the user explicitly saves them;
  - full-length recordings (up to 30 minutes), split in the browser by `public/call-audio.js` into parts of under three minutes and transcribed in order, with nothing stored;
  - **Replay this call** (`replayCall` in `academy-library.mjs`): an explicit action that saves the call's quoted objections and one replay scenario (tagged `call replay`), with no AI request. The buyer raises those objections in call order, using the exact quote when it is 200 characters or less. A replay keeps the difficulty the learner chose;
  - **Review my skills on this call** (`call-review.mjs`): the learner picks their own speaker label, and the coach rates the four skills with the practice rubric and `validateAssessment`, so evidence can only quote the learner's own lines. Reviews are personal-library only (refused for team libraries), are dropped when the transcript changes, and are never part of the practice score or team analytics. They feed the skill history, trends and practice focus in `learningDashboard`. Show levels with evidence, never a grade or a number;
  - **Create a buyer character** from a call: an AI draft of a fictional buyer and company, saved only when the author saves it. Names spoken in the call are rejected.
- Preserve the Home overview, transcript-linked coaching, bookmarks, progress, evidence-based adaptive practice, and retained-strength review. A practice score is not proof of revenue and not an employment assessment.
- Preserve the SOP builder, script improvement, call preparation, saved and editable tool documents, and approved private reference notes.
- Preserve the Objection coach (Objections → AI coach, `coach-chat.mjs` and `public/coach-chat.js`): a saved, ChatGPT-style chat with no form dropdowns. Context comes from a "+" menu in the message box. Under Offers & scripts, the **SOP builder**, **Script improver** and **Call preparation** are separate sub-tabs, each with three modes:
  - **Build with AI:** `public/doc-workspace.js`, a chat beside a live draft. Complete coach revisions replace the draft, versions are restorable, user edits autosave, and the draft downloads as Word (.docx, built by `public/docx-export.js`) or prints to PDF.
  - **Quick generator:** the original form.
  - **Prompt for your AI:** `buildDocumentPrompt` in `ai-prompts.mjs`.

  There is no separate Offers coach. Without an OpenAI key, the coaches use a stronger Gemini model than practice replies (the owner's coaching model, or `gemini-3.8-flash`). Preserve "Your documents" (`documents.mjs`): uploaded Word, PDF or text files, of which only the extracted text is kept. Originals are never overwritten.
- Practice tracks: sales calls (B2B and B2C: cold and discovery calls), retail and customer service (on the sales floor, at the checkout, and at the service desk or support line), interviews (job, internship, and school or program) and presentation Q&A. Every track uses the same four skill slots (`opening`, `discovery`, `objections`, `next_step`), so progress, adaptation and team analytics keep working. Each track words and judges those slots its own way (see `practice-tracks.mjs`). The "upset" attitude must stay firm but never abusive.
- Student access (`student-access.mjs`) is enforced on the server. It is on for the platform owner, the owner demo and the local app. Otherwise it turns on through the owner's per-account `studentPractice` switch (which can also turn it off), a verified school email, or the learner's own Home choice (`experience`: sales, student or both). The choice also decides which pages are shown. It is not a paid plan.
- Preserve presentation rehearsal (`rehearsal.mjs`, `public/rehearsal.js`). The AI audience stays silent while the student presents. Speech is recorded in parts under a minute, each transcribed and not stored. The critique uses the supplied rubric's criteria with levels, never marks or a grade. The Q&A session receives the slides, the delivery and the likely questions.
- Preserve Interviews & presentations (`public/student-practice.js`, routes `/prep/interview` and `/prep/presentation`): a pill-and-card setup with the learner's own materials (saved documents, including PowerPoint, and pasted notes; at most three documents), then the same call studio by voice or text. Materials are untrusted data inside a delimited block. Interviewers never ask for protected personal information, and feedback is never a hiring, admissions or grading decision.
- Keep the platform owner's demo workspace separate from personal practice, account management, and shared teams. It starts with fictional practice records. Require a verified, current owner session on the server and scope demo call tickets to that workspace.
- **Classes** (move 2, built on teams): an instructor creates a class (term, section), shares one class code, and publishes assignments (sales, retail, interview or presentation Q&A) with a due date, instructions and their own guidelines or rubric. Classroom settings live in the team's `training_library` JSON (`classroom` key), so there is no new column; only the class code's hash is stored. Verified accounts join straight away, others wait for approval; classes allow 150 members. Class membership gives student access and never makes a student a learner-only member (they keep their own personal practice). Instructor guidelines reach the buyer and feedback as reference data only; levels still come from the fixed four-skill rubric. Completion (on time, late, missing) can be downloaded as a spreadsheet-safe CSV; it records practice done, never a grade.
- Roles:
  - Solo users author their own personal libraries.
  - Team owners and managers author company libraries, publish assignments, and see team analytics.
  - Learner-only members practice the assignments they are authorized for. They cannot author their own scenarios or sources.

  Enforce all of this on the server.

## Design direction

- Use light, open, professional surfaces: off-white backgrounds, white panels, charcoal text, and restrained light-blue accents. Blue must not dominate.
- Use clear page hierarchy, deliberate spacing, consistent controls, accessible contrast, and usable mobile navigation.
- Avoid generic AI-dashboard decoration, oversized gradients or glows, meaningless stats, and putting everything on one page.
- Design tokens live in `public/theme.css`. Shared components live in `public/academy-light.css`, which loads last.

## Architecture

- Node.js 24 with native ESM, in plain HTML, CSS and JavaScript. There is no React and no frontend build pipeline.
- `server.mjs`: local HTTP server and app composition. `cloud.mjs` and `api/index.mjs`: the hosted Vercel request adapter. `/api/health` also pings the database.
- `cloud-auth.mjs`, `cloud-security.mjs`, `cloud-admin.mjs`: Better Auth, access checks, and owner controls. **Better Auth is the account system, not Supabase Auth.**
- `cloud-db.mjs`, `cloud-pg.mjs`, `cloud-teams.mjs`: Supabase PostgreSQL storage and team operations. The hosted schema has 19 tables. References to 14 tables describe the historical migration.
- `academy-api.mjs`, `academy-library.mjs`, `academy-scenarios.mjs`, `academy-learning.mjs`: saved libraries (including folders), structured AI requests, evidence and adaptation. `call-review.mjs`: real-call skill reviews and fictional characters drawn from calls.
- `teams-api.mjs` and `team-analytics.mjs` handle:
  - scoped team authoring and assignments;
  - current-role checks and result-sharing rules;
  - owner/manager analytics, which never include transcripts or quotes.
- `provider.mjs`, `live.mjs`, `voice.mjs`: Google text, live voice, and transcription. `ai-engines.mjs`: the catalog of offered Gemini and OpenAI text models, their dated prices, and the usage-to-seconds helpers. `usage-meter.mjs`: meters every AI call into the workspace's `usageLedger`. Text is charged at its exact cost × 750 seconds, with only the monthly total rounded; voice counts second for second. Users pick the coach model with `public/model-picker.js`; usage shows in Review → AI usage (`public/usage-page.js`) and a top-bar meter. `openai-provider.mjs`: OpenAI Responses API, used only by the objection coach chat when the server-only `OPENAI_COACH_API_KEY` is set (model `OPENAI_COACH_MODEL`, default `gpt-6-sol`). Without that key, the coach chat uses Gemini.
- `connectors.mjs`: imports from other apps (Fathom so far). A pasted API key is used for one request and never stored, logged or returned; only the vendor's fixed host is contacted; speaker names become "Me" and "Speaker N". `mcp-server.mjs`: the local stdio MCP server, a thin client of the local app's own API. `MCP-PLAN.md` holds the hosted MCP and connection plan and the decisions that wait on Ty. Connections import data for review; they never give the practice or coaching models CRM, ERP or other external tools.
- UI scripts are in `public/`: `app.js`, `home.js`, `academy-learning.js`, `navigation.js`, `call-studio.js`, `live-call.js`, `review.js`, `call-audio.js`, `student-practice.js`, `rehearsal.js`, `teams.js`, `team-analytics.js`. The marketing, auth and admin pages have their own CSS.

## Commands

- `npm test` runs the suite against simulated providers. The last full run was 416 total, 411 passed, 0 failed, 5 optional database checks skipped.
- `npm start` runs the app locally. Use `PORT=4318 npm start` in `claude-code-rebuild/`, and the default port 4317 in `prototype/`.
- For a clean install, use `npm ci`. Do not upgrade packages or change frameworks without a reason Ty has agreed to.

## Hosting facts

- Production: https://ai-sales-academy-mvp.vercel.app (Vercel Hobby, Git integration on `main`).
- The database is Supabase Free. The project is `ai-sales-academy`, in the "ENTP 4332 - AI in Action - Building Product" organization, which is managed through the Vercel Marketplace. Free projects pause after about seven idle days. A Vercel cron calls `/api/health` daily at 14:17 UTC to keep it active.
- If the site returns 503 `HOSTED_UNAVAILABLE`, first check whether the Supabase project is paused. Restoring it is a dashboard action that Ty signs in for.
- Google blocks OAuth sign-in in embedded browsers. Test Google sign-in in normal Chrome or Safari.
- The archived Neon database is not a live fallback.

## Security and data rules

- Never read, copy, print, upload or commit any of the following:
  - `.env*` files (except `.env.example`);
  - credentials, OAuth files, or cookies;
  - `.vercel/`;
  - `.local-data/`;
  - `work/` or `outputs/`;
  - production records.

  Never put secrets in client code or Git. Reading code and instruction files in either local copy is fine.
- Keep hosted identity IDs, account and workspace mappings, existing Google login behavior, and compatibility with saved data. Do not replace authentication, reset accounts, or migrate the live database as a side effect of UI work.
- Preserve all of these:
  - server authorization and workspace isolation;
  - team role and version checks;
  - explicit sharing and withdrawal;
  - origin and CSRF protections;
  - certificate verification;
  - bounded inputs and bounded provider responses;
  - prompt-injection boundaries;
  - voice revocation checks.
- Treat imported transcripts, references, and model output as untrusted data. Models get no general database, user-directory, browser, CRM, or external-action tools. Escape rendered text, and never render raw model HTML.
- Use fictional data in demos. Do not claim that browser-only role checks are access control. Do not grant Supabase's public role access to private account tables.
- Get Ty's review and explicit instruction before any of these: production database changes, paid services, billing changes, deployment, GitHub pushes, or new public links.
- Never publish, schedule, repost, or enable automated publishing to Ty's business LinkedIn. Drafts only.

## Product direction (planned, not built)

`PRODUCT-DIRECTION.md` holds Ty's current direction for AI models and voice engines (OpenAI live voice and reasoning, Gemini as the alternate, and ElevenLabs as a premium candidate), minute-based Solo and Team pricing, upgrades, and the founding cohort. Build toward it, but treat everything in it as planned until it ships. The truthful limits below still apply. Read its "Gaps" and "Open decisions" sections before starting any pricing, metering, billing or provider work.

## Truthful limits

- Paid subscriptions and seat billing are not implemented. Access capabilities come from membership roles.
- Production platform ownership is assigned to Ty's existing verified Google account by account ID. Changing that assignment requires Ty's explicit approval.
- Email delivery waits on a verified, owned sender domain. Leave it off.
- There is no real dialing, CRM integration, audio replay, or calibrated professional assessment.
- Do not claim that Pinecone or a researched training-content pipeline is integrated.
- Do not fake successful AI, email delivery, authentication, billing, or persistence.

## Acceptance

- Run the tests. Keep the meaningful security and role tests.
- Check:
  - saved-scenario reuse and offer editing;
  - fictional buyer identity;
  - voice and text objection flows;
  - transcript-linked review;
  - team restrictions;
  - navigation on desktop and mobile.
- Use mock providers unless real ones are separately authorized.
- State exactly which flows were tested and which still need a human to check the microphone or the provider. Never describe a scaffold or a screenshot as a completed, working feature.

## Working style Ty prefers

Do the work rather than handing routine coding or wiring back to Ty. Ask only when you need:
- account consent;
- credentials that Ty must enter privately;
- a real product decision.

Explain changes in plain language, and be honest about what was not verified.
