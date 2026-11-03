# AI Sales Academy — feature coverage

Updated: **3 November 2026**. The Academy is a sales-practice workspace, **not a course provider**. The user removed courses, lessons, quizzes, and course-completion paths from the product. Prior course records remain inert private legacy data so the change does not destroy existing work; they are not offered or exposed in the Academy interface/API.

**Release status:** The saved-workspace implementation and focused local checks are complete. Final full-suite, browser, native database, and hosted release results for this change belong in `VERIFICATION.md`; do not apply the earlier 2 November release's test counts to this release.

Hosted demo: [ai-sales-academy-mvp.vercel.app](https://ai-sales-academy-mvp.vercel.app). Private source: [tyhall2000/ai-sales-academy-mvp](https://github.com/tyhall2000/ai-sales-academy-mvp). Local studio: `http://127.0.0.1:4317`.

## The product now

The core workflow is **save an offer, fictional company and buyer → save a relevant scenario → practice repeatedly in text or voice → review evidence → target a weak skill without losing the baseline**. A redacted call excerpt can supply objections and fictional scenario ideas. The Objection map keeps several response approaches and opens real back-and-forth text or voice practice for each. New scenarios and new conversations are explicit choices, rather than automatic page-load actions.

The interface uses a neutral workspace with blue accents. Navigation separates **Practice, Objection map, Offers, Library, Review, and Team**. Saved libraries and a selected item's details take priority over long creation forms. The existing continuous-call studio remains available after choosing practice.

## Working prototype coverage

| Feature | Implemented behavior and limits |
|---|---|
| Saved scenarios | Create, edit, reopen, delete, and repeatedly practice saved B2B/B2C cold/discovery scenarios. Each stores offer, buyer, objective, focus, attitude, difficulty, background, and optional links to saved offer/buyer/company/call/objections. A new practice creates a saved conversation; retries of the same request do not duplicate it. |
| Relevant AI variations | An explicit action saves a child linked to its original baseline. The original remains unchanged. The selected offer, market, objective, and baseline buyer context are retained; focus can target observed practice needs. Only deliberately selected source records and relevant approved notes enter generation. AI suggestions do not silently replace saved scenarios. |
| Offer refinement | Save audience, problem, promise, deliverables, pricing, differentiation, supplied proof, next step, and notes. AI review returns strengths, gaps, proposed positioning, validation questions, and one experiment. Reviews are editable-source drafts; an edited source invalidates its old review. The system does not validate market demand or invent proof/ROI guarantees. |
| Fictional company and buyer profiles | Save reusable fictional companies and people with roles, priorities, personalities, and likely objections. Linked buyer identity appears in the call. Cross-workspace IDs are rejected. Actual customer names/contact information are not needed for a demonstration. |
| Call sources | Paste or drop a `.txt` transcript, or submit an audio excerpt for transcription. Audio has a 3 MiB input limit; around five minutes or less is recommended. A client-supplied duration is checked when present, not independently established by the server for every media format. Saved transcripts are limited to 20,000 characters. Review/redact the text and confirm permission before saving. No raw uploaded audio is retained. |
| Call analysis | AI extracts explicit objections with exact source quotes, draft response approaches, observable conversation notes, and fictional scenario suggestions. The server rejects invented quotes. Analysis suggestions require review and an explicit save before becoming objection/scenario records. Imported calls do not earn practice scores or claim to establish a salesperson's competence. |
| Objection map, text and voice | Save buyer statements, category, provenance, and up to eight response approaches. Choose an approach to test in a continuous voice conversation or text exchange. The AI buyer reacts to the learner's actual response; it does not assume that reading a suggested line means success. The same saved objection can be rehearsed repeatedly. |
| Continuous simulated calls | Browser microphone → Google Live automatic turns/interruption → native buyer speech → hangup and transcript-supported coaching. It simulates a buyer, not real prospect dialing. Hosted calls cap at four minutes; local calls at five. Voice quality and perceived realism still need human testing. |
| Buyer brief and device checks | Review fictional buyer, objective, attitude, difficulty, and background before dialing. Local mic meter and explicit speaker-tone confirmation do not send sound to Google or store audio. Actual presentation-device listening/microphone checks remain the user's separate test. |
| Coaching and linked review | Opening, discovery, objection handling, and next-step observations cite exact saved transcript turns. Search, coaching, and objections connect to the conversation; evidence bookmarks return to actual saved moments. Missing evidence stays unobserved. No call-audio replay is provided. |
| Adaptive practice | Checked prior call evidence informs focus, challenge, and due reviews. Personal practice supports automatic or manual difficulty. Team adaptive practice targets a weak skill within an authorized assignment while preserving its company-controlled baseline and authorized buyer settings. It does not publish a new company scenario without an admin action. |
| Strength retention | Earlier demonstrated skills remain visible; scheduled in-app reviews revisit strengths and needs. Rules use 1/3/7-day focus reviews and seven-day strength reviews. These intervals are prototype decisions, not validated retention or mastery claims; no reminder emails are sent. |
| Progress | Saved live calls generate counts, evidence coverage, skill signals, practice trends, and measured voice minutes. Confidence, meetings booked/held, wins/losses, and optional revenue are separately self-reported. Imported calls, diagnostic answers, and financial entries do not increase the call rubric or establish causal benefits. |
| Practice score | Four equally weighted observed skills: needs practice = 0, developing = 1, demonstrated = 2; round total / 8 × 100. A numeric call score requires usable evidence for all four; partial coverage shows no score. It is formative, uncalibrated, and not a certification, employment assessment, or revenue forecast. |
| Scripts, SOPs, and preparation | Generate working documents from supplied context and approved notes; edit/save/reopen/copy/download. No autonomous prospect research or fabricated buyer facts. Generated procedures require factual and company-policy review. |
| Reference notes | Own or permissioned notes enter practice only after explicit permission and practice approval. Bounded lexical matching selects relevant excerpts. No URL scraping, trainer endorsement, licensed-course library, or automatic professional authority is claimed. |
| Accounts and persistence | Better Auth email/password and Google sign-in, logout, isolated account workspaces, saved profiles/history, and cross-device restoration remain. Supabase Free PostgreSQL stores state; Supabase Auth is not the account system. |

The library enforces record limits and an aggregate **2,000,000-byte UTF-8 cap** before writes, preventing a large import from silently dropping saved work. References, source transcripts, and AI responses are bounded. Model requests have no general database, account-directory, browser, CRM, or external-action tool.

## Solo and team control

These are **server-enforced prototype capabilities derived from current team membership**, not a live paid-subscription system:

| Context | Access |
|---|---|
| Solo / no active team membership | Can manage the personal offers, companies, buyers, call sources, objections, and saved scenarios and practice them. The individual is the author and learner. |
| Active team owner or manager | Can author the team's private shared library, review call-derived drafts, publish saved scenarios/objections as assignments, and manage permitted team operations. Repeated publication reuses a matching saved assignment. |
| Active learner-only membership | Practices authorized published assignments. Cannot create personal/shared scenarios, import sources, author offers/profiles/objections, or evade the restriction with a browser `plan`, `role`, or `canAuthor` value. Creating another team does not promote that learner into author access. |

A pending invitation is not an active authoring entitlement. Team ownership is scoped to that team; it never grants global platform administration. A person with a legitimate owner/manager membership can author permitted workspaces, but cannot edit another company's library without that company's role.

Team join codes expire, are single-use, and are stored as hashes. Joining creates a pending learner request; the owner approves membership and changes roles. Assignment practice rechecks current membership and version. Removing a member or changing an assignment blocks subsequent use and stops a revoked live connection after its check. Private past calls remain readable by their learner.

Assigned results stay private until explicitly shared. Summary-only sharing contains skill statuses rather than transcripts or coaching quotes; full sharing is a separate deliberate choice. Owners/managers cannot browse unrelated private history or personal financial entries. Withdrawal clears the shared payload and stale retries cannot restore it. Shared authoring uses revision checks so concurrent saves or role removal cannot overwrite a newer team library.

## Data, costs, and remaining setup

- **Voice/import privacy:** Uploaded audio is transmitted to Google for transcription and is transient in the Academy. The reviewed, saved transcript persists in the selected personal or team-admin library. The user must have permission and remove sensitive customer information. Free Google inputs/outputs may be used for product improvement; use fictional/redacted demonstration data.
- **Storage/auth:** Existing Google login credentials, identity system, private profiles, and progress are retained. Native Supabase table access remains private; the server's database role is privileged, so application authorization remains essential.
- **Mail and platform owner:** Real verification/reset email delivery awaits a verified owned sender. The global platform-owner account remains unassigned at the user's request. Team admins do not claim it. Account moderation code does not create a paid-subscription cancellation function.
- **Costs:** No paid plan or new dependency is required by this change. The hosted demo uses the existing shared 60-provider-request UTC daily cap and 45 mutations/minute/workspace; valid visitors can exhaust that shared allowance. These are demo safeguards, not purchased entitlements.
- **Not built:** Checkout, paid subscriptions, seat billing, actual commercial plan enrollment, payment cancellation/refunds, CRM integration, real dialing, enterprise SSO/SCIM, raw-audio replay, calibrated sales assessment, validated business uplift, or a licensed/researched training-content pipeline.
- **Infrastructure:** Pinecone and alternative voice vendors are not integrated. Personalization, retrieval, saved scenarios, and role checks are application logic over Supabase state; changing the database alone does not supply that logic.

## Verification boundary

New focused checks cover additive record normalization, no course exposure/actions, permissioned imports, exact quote provenance, source-edit review invalidation, saved identity in actual call creation, baseline preservation, retry idempotency, private-data exclusion from model requests, server authoring gates, and aggregate UTF-8 storage limits. Current final totals and actual hosted/browser/database evidence must be recorded in `VERIFICATION.md` after those checks run. No claim of complete security, expert sales authority, or production readiness follows from passing prototype tests.
