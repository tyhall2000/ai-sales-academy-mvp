# AI Sales Academy changes

## Finding call feedback and what to practise next · 8 December 2026

Ty could not find the feedback from his practice calls. The review opened
right after a call, but the page had no lasting address. Past calls sat
under a sidebar item called "Review", in rows titled like "Baseline · Buyer".
Home's "Next step" was plain text, sometimes listing leftover course items.
The Practice focus page and Home could also name different skills.

- The sidebar group is now **Feedback & progress**. Its first page is
  **Your calls**. Each row shows the scenario and buyer, the date, the four
  skill levels in words, and an **Open feedback** button. Its tabs are now
  Your calls, Progress, Practice focus, Saved moments, AI usage and
  Preferences.
- The review address (`#/review/call`) reopens the call this browser tab
  last reviewed, after a refresh or the back button. Call IDs stay out of
  URLs, as the existing navigation tests require. The ID is kept in
  `sessionStorage`, and it only reopens a call in the current workspace.
- **Next up** (`public/next-up.js`) is one recommendation shared by Home,
  every call's feedback and the Practice focus page. Its skill and reason
  come from the learning dashboard (`nextActions` review items, then
  `recommendations.focusSkill`). When the dashboard has none yet, it falls
  back to the viewed call's priority skill. Its one button, **Practice this
  scenario again**, uses the existing retry action, so a new practice starts
  only on that click. Sample walkthroughs and calls with unclear transcripts
  get their own wording. Older knowledge-check and lesson suggestions are no
  longer shown on Home.
- Each call's feedback starts with the call's name, date and summary, beside
  Next up. Below that, **How your skills are moving** shows each skill's
  latest level in words, its trend, and the existing history dots. Nothing
  new is scored.
- Every buyer and learner line in the review transcript has a **Save
  moment** button. It takes an optional note and uses the existing bookmarks
  API. The review shows how many moments are saved from that call and links
  to Saved moments.
- On phones, Home shows Next up (or the call in progress) and Recent calls
  first.

Tested: `npm test` (424 total, 419 passed, 0 failed, 5 optional database
checks skipped), including new tests in `tests/next-up.test.mjs` and two in
`tests/navigation.test.mjs`. In a local browser on port 4318, with a fake AI
provider and fictional data, at desktop and 375 px phone width: finished a
text practice call, landed on its feedback, saved a moment with a note,
refreshed and got the same call back, found it under Your calls and Home →
Recent calls, and checked that Home, the feedback and Practice focus named
the same skill. Practice this scenario again started one linked practice
call. Visiting Home, Practice and Your calls created no calls.

Not verified: the voice and microphone path (the hang-up review is
unchanged, but needs a person to test), real AI providers, hosted accounts,
team learner-only accounts, and interview or presentation calls in the new
Your calls rows.

## Home page: depth effects · 8 December 2026

Flat page elements now move in 3D space, using CSS and a few lines of
JavaScript, with no 3D library:
- The example call card tilts up to about 5 degrees toward a mouse pointer
  over the hero. Touch screens don't tilt.
- The coaching note sits slightly in front of the conversation, with a
  deeper shadow.
- The four "How practice works" steps are now cards. On wide screens they
  start as a stack and deal out into a row as the section scrolls into
  view. This uses scroll-driven animation, which browsers without it
  (currently Firefox) skip, showing the row as before.
- A product panel turns in when its tab is chosen.

Reduced motion turns off every movement through the page's existing rule,
and the tilt script doesn't start. Files: `public/marketing.css`,
`public/marketing.js`.

Tested on the local app (port 4318) in the built-in browser at 1280 px and
375 px: tilt values and how the tilted card renders, the steps dealing out
at three scroll positions, a panel mid-turn, and no sideways scrolling on
mobile. `npm test`: 416 total, 411 passed, 0 failed, 5 skipped. Not tested:
Safari, Firefox, a real mouse (the tilt was driven by synthetic pointer
events), and reduced motion on a real device.

## Home page: the example call plays like a call · 8 December 2026

The example exchange at the top of the public home page now plays in order,
like a short call. A call strip shows who is talking ("Casey is speaking",
"Your turn", "Reviewing your reply"), a small level meter and a call clock.
The buyer's lines arrive after typing dots, the reply choices step in one
after another, and the coaching note slides in with the quoted words
highlighted from left to right. "Try a different reply" cancels a sequence
part way through. The opening only plays once the demo is on screen, and the
clock pauses while it is scrolled out of view. With reduced motion turned
on, every step appears at once. No new libraries: plain CSS and JavaScript
in `public/index.html`, `public/marketing.css` and `public/marketing.js`.
The replies are still fixed, scripted text and make no AI requests.

Tested on the local app (port 4318) in the built-in browser: the opening,
the full sequence for a reply, a reset part way through, and the mobile
layout (375 px wide, no sideways scrolling). `npm test`: 416 total, 411
passed, 0 failed, 5 skipped. Not tested: a real device with reduced motion
turned on (the code path skips every wait, and the page's existing rule
turns off all animation), and Safari or Firefox.

## Account and team AI policies · 29 November 2026

The verified platform owner can open an account or team from the Owner
Dashboard and set its text, coaching, tools and live voice models, daily
request budget, call length, and feature permissions. The editor previews
each effective setting and where it comes from before enabling Save. Account
previews can include an active team membership. A changed draft, membership,
or policy revision requires a fresh review. The owner audit records each save.

An account's models apply in personal and demo practice. Team-owned work uses
the team's models, with account restrictions still in force. The server
checks access, policy and all applicable budgets before dispatching provider
requests. It charges the site, account and relevant team together and
updates the active call timer from the policy at connection. Saving a policy
uses separate private database records and leaves saved scenarios, templates,
practice history and demo contents alone.

Verified account and team preview, save, and reload in a local browser with
fictional data. The automated suite covered hosted practice and the policy
editor. A disposable PostgreSQL instance checked policy and audit storage,
scenario preservation, stale revisions, memberships, and quota rollback.
Real microphones, provider calls and production rollout were outside this
local review.

## Owner Dashboard AI controls · 29 November 2026

The owner can select models for text practice, coaching, AI tools, and live
voice, pause text and live voice independently, set shared and per-account
daily request limits, and set the duration of new voice calls. Existing
models, the 60-request site cap, 240-second maximum call duration, and built-in
templates are the defaults. The same account budget applies in personal and
demo workspaces. Starter templates can be duplicated and reordered. Existing
saved scenarios and the fixed walkthrough remain independent of the catalog.

The existing database stores the settings in a reserved record, with revision
checks and an audit event in the same statement. Quota reservations check
the saved policy and charge the account and shared counters in a single
transaction. Only a verified platform owner can open or save the controls.
The demo has no access to these settings.

Local browser review covered changing and reloading both models and limits,
adding a fictional template, opening it in the practice builder, and removing
the preview template. Isolated PostgreSQL verified saves, audit rollback,
revision conflicts, and quota enforcement. Router tests used simulated text
and voice providers. Production provider availability was not part of this
review.

## Owner demo workspace · 29 November 2026

The local review branch `owner-demo-workspace` starts from `c08c417`, the
verified production and GitHub main commit at the time of this change. It adds
**Open demo workspace** to the owner console and account menu. The demo includes
seeded fictional Solo records, a sample call shortcut, and **Exit demo**.

The same verified owner sign-in authorizes the demo on each request. Demo
practice is saved under a reserved workspace identifier using the existing
storage, rate, and call ticket mechanisms. Browser navigation preserves the
mode. API responses confirm the mode before the browser uses their contents.
The demo excludes the account directory, actual team data, and shared team
actions. Voice tickets stay scoped to demo or personal practice and an active
demo call ends when the owner session loses access.

The account-management console and the existing server-side owner binding
remain the activation path. For release, verify the intended account through
its current Google sign-in and bind its existing account ID. After Ty approved
the release, the verified Google-linked account was resolved and its account
ID was configured as a production-only Vercel environment setting. The review
copy uses fictional accounts.

Verification on this branch: 325 tests, 320 passed, zero failed, five optional
database checks skipped. Browser preview checked going from the owner console
to a seeded scenario, completing the sample walkthrough and transcript review,
exiting to personal practice, and denying demo access to a fictional learner.
Mock voice tests exercised ticket isolation and owner revocation. Live Google
sign-in, production storage, and the real voice provider remain release checks.

## Claude Code rebuild — interface pass

Date: 9 November 2026. Source baseline: commit `eb589ac7bb5cefb74cf3bbcb0f5023cd0cbec5e2`.
Local preview: `PORT=4318 npm start` → http://127.0.0.1:4318

This records what changed, what was tested, and what is still unverified. It is
an interface rebuild on the existing working application, not a new build and
not a release.

## What the problem actually was

The application already worked and already looked broadly light. Inspecting the
source showed the incoherence was in the styling architecture, not the layout:

- **1,187 distinct hex colours** across eleven stylesheets, nearly all used once
  or twice. Eight different near-identical off-whites (`#f0f5f9`, `#f0f4f8`,
  `#f1f4f7`, `#f1f5f9`, `#f2f5f8`, `#f3f6f8`, `#f4f6f8`, `#f7f9fb`) carried no
  distinction in meaning. There was no palette to be consistent with.
- **Seven competing `:root` blocks**, two of them inside `styles.css` alone,
  each redefining `--bg`, `--surface`, `--ink`, `--line` and `--accent` to
  different values. `navigation.css` carried an eighth palette on
  `body.task-navigation`.
- `styles.css` was a **dark** stylesheet; `academy-light.css` was a 23 KB
  per-selector patch that repainted it light through 233 `body.task-navigation`
  overrides. Anything the patch missed stayed dark — the transcript scrollbar
  and the whole device-check panel were still dark navy.
- **One primitive, many definitions.** `.eyebrow` was defined in 99 rules at
  sizes from 6 px to 12 px; `.button` in 105; `.text-button` in 42. The winner
  was whichever rule came last, which is why labels differed page to page.
- Interface text as small as **6 px**, paired with 65 px display headings.
- The public pages set headings in **Georgia serif** while the workspace used
  Inter, so the journey changed voice at sign-in. `.auth-story h1` alone had
  seven conflicting definitions.

## What changed

All changes are in `public/`. No server, API, authentication, team, library,
learning or provider logic was touched.

**1. `public/theme.css` (new, loads first on every page).** One source of
colour, type, spacing, radius and elevation: a nine-step neutral ramp, a
ten-step light-blue accent ramp, status colours, a single type scale and
control metrics. Legacy variable names (`--bg`, `--accent`, `--muted` …) are
aliased onto it, so rules that already used a variable became correct without a
patch.

**2. Every stylesheet folded onto the tokens.** A role-aware pass rewrote each
literal by what it was doing (background, border, text, scrollbar), inverting
the legacy dark values. Result: **1,187 distinct colours → 41, all defined in
`theme.css`, with zero hex literals in any other stylesheet.** The competing
`:root` palettes are gone.

**3. `academy-light.css` is no longer a patch.** It keeps its filename and its
load-last position, but it is now the component system: buttons, fields,
panels, chips, dialogs, navigation, call studio and review, defined once in
tokens. It went from 233 override rules to a readable system sheet.

**4. 527 duplicate type/colour declarations removed** from the legacy sheets for
the primitives the system now owns, plus 75 colour-compensation declarations in
`navigation.css` and the rules left empty. One definition now wins by being the
only one.

**5. Blue demoted to an accent.** 120 text declarations that the mechanical pass
had read as "accent" were originally desaturated blue-greys — body copy in the
dark theme. They were returned to neutral ink by checking each against its
baseline value. Blue now marks actions, selection, links and focus only.

**6. Decoration removed:** meaningless page counters (`LAB / 01`, `02 / 04`,
`BUILD / REFINE`), `[ AI ]` / `[ LOCAL ]` / `[ ↗ ]` bracket glyphs, the cyan
glow system, radial gradients behind the call studio and review, and the
grid-paper background images.

**7. One convention for labels.** Eyebrows are short sentence-case strings in
markup, rendered as small caps by the stylesheet, replacing a mix of
`SALES TOOLKIT / PREPARE WITH INTENTION`, `01 / SHARED CONTEXT` and sentence
case. Hard `<br>` breaks were removed from headings (one was rendering
"like" and "to" as a single word once the break was suppressed).

**8. One typeface.** Georgia display headings on the marketing, login and intro
panels are now the shared sans scale.

## Defects found and fixed

- **Mobile navigation drawer was unusable at phone width.** `styles.css` still
  carries the earlier icon-rail design, which turns `.sidebar` into a bottom bar
  under 480 px. `#app-navigation` has both classes, so the drawer inherited that
  geometry and opened as a 119 px sliver pinned to the bottom. **Verified this
  is pre-existing**, by running the pristine baseline commit alongside on port
  4319 and reproducing it there. The drawer now states its own geometry.
- **Dark remnants the old patch never reached:** the transcript scrollbar
  (`scrollbar-color: #334952 #0e1720`) and the entire microphone/speaker check
  panel, which used `rgba()` values and so was outside the hex-based patch.
- **Teams view left a stranded "Loading your teams…"** beside an error, and
  styled "you need a signed-in account" — an expected state in the local
  prototype — as a red error. Needing an account now reads as information; real
  failures still use the error channel. This is the only behavioural change
  (`public/teams.js`, 2 lines).
- **Accessibility:** 13 contrast failures and all text below 11 px were
  corrected. Two ink tokens were darkened to clear 4.5:1 on the sunken surface.

## Test results

`npm test` — **305 tests: 300 passed, 0 failed, 5 skipped**, matching the
documented baseline exactly. The 5 skips are the optional PostgreSQL cases,
which need a real database connection this copy intentionally does not have.
Run before changes, and after each stage.

Checked in the browser against the running preview on port 4318:

- All 18 Academy routes: **0 contrast failures, 0 text under 11 px, 0 horizontal
  overflow**, and **no JavaScript errors** across the full route sweep.
- Same audit at 375 px phone width: 0 contrast failures, 0 overflow. Drawer
  opens full height with all six destinations.
- Call studio opens with its layout intact: buyer brief, attitude/difficulty,
  timer, buyer avatar, waveform, **Call buyer / Mute microphone / Hang up &
  review**, and "Check microphone & speakers". No record/send-per-turn controls.
- Microphone meter and speaker-tone confirmation render and remain unconfirmed
  until a human confirms hearing the tone.
- Sample walkthrough → transcript-linked coaching: exact quotes, per-skill
  status, "See transcript · Turn N" links, side-by-side transcript.
- Objection map, Offers, Library (buyers/companies/call sources/reference
  notes), Playbook, Review (history/saved moments/progress/practice focus),
  Teams, Quick practice, Quick drill, Scripts & SOPs, marketing, login, privacy
  and the owner console.
- Creating a new objection opens the saved-library form with its response
  approaches.

## What is NOT verified

- **No real AI call was made.** This copy has no API key, so every provider path
  (live voice, coaching, offer review, call analysis, SOP/script generation) was
  exercised only as far as the connection dialog. Mock providers in the test
  suite cover the server side.
- **No human microphone or speaker test.** Voice quality, echo, latency and
  perceived realism still need your device. The continuous-call behaviour itself
  was not run end to end.
- **No hosted login, no account, no database.** Team roles, server-side
  Solo/learner/owner enforcement, persistence and account isolation are covered
  by the test suite but were not exercised against a live hosted account here.
  The Teams page in the local prototype only reaches its "needs an account"
  state.
- Nothing was deployed, pushed, published or pointed at production. The hosted
  app and the private repository are untouched.

## Reviewing it

```bash
PORT=4318 npm start
```

Then http://127.0.0.1:4318/index.html for the marketing page, `/academy` for the
workspace, `/login` for the account page. Locally the bare address opens the
workspace; the hosted rewrite sends `/` to the marketing page. The original app on port 4317 is untouched.

Worth a look specifically: the call studio layout, whether the light blue is now
restrained enough, and the label/heading scale across Practice, Offers and
Review. `public/theme.css` is the one file to edit if you want different
colours or a different type scale — nothing else holds a colour value.

## Marketing page pass (after the interface commit)

Files: `public/index.html`, `public/marketing.css`, `public/marketing.js`.

A first version rewrote the page copy. Ty preferred the original messaging, so
**all original wording is restored verbatim**: headline, section headings and
labels, product tabs, the four steps, "Why it exists", both audience cards, all
six questions, the closing line, "Try the prototype", and the footer note. What
remains from the redesign is visual and interactive:

- **The hero example can be answered.** The original card (Casey, the offer,
  the goal, "We already have someone who does that", "What would you ask
  next?") now offers three replies. Each shows the buyer's answer and a
  coaching note quoting the reply. The replies and notes are new, fixed text
  labelled as a scripted example; no provider is called.
- **Sample review section**, added between the hero and the product tabs. It
  is introduced with sentences already on the page ("Review the evidence",
  "See what was observed and what wasn't"). The fictional transcript and
  coaching notes are new, use the app's real status labels, and the
  "See transcript · Turn N" links highlight the line.
- **Visual system.** Solid charcoal primary button, blue as accent only, 16 px
  body copy, nothing under 12 px (the page had 10 px labels), a white band for
  the four steps, and product tabs styled as a selectable list. The 01–04
  numbers on the product tabs are hidden; the step numbers remain.
- **Footer.** The public "Owner access" link is removed; `/admin` still works
  by address. Nothing else in the navigation changed.

Checked: `npm test` 305 / 300 passed / 0 failed / 5 skipped. In the browser at
1280 px and 375 px: no horizontal overflow, no contrast failures, no text under
12 px; the three replies and reset, the product tabs, and the transcript links
work. Not checked: the signed-in header state, which needs a hosted session.

## Workspace build-out: Home, folders, scenario builder (10 November 2026)

Prompted by Ty's review and two Hyperbound screen recordings used as a
reference for structure only (left-hand navigation with Home, a sectioned
scenario editor with a live preview, folders and tags, KPI tiles). No Hyperbound
text, branding or assets were copied.

**Server** (`academy-library.mjs`, `academy-api.mjs`, `teams-api.mjs`)

- New `folders` collection in the workspace library. Scenarios and objections
  take an optional `folderId`. Folder names are unique per workspace; deleting a
  folder keeps its items and unfiles them. Folders go through the same routes
  and authoring checks as other library items, so a team library has its own
  folders, authored by owners/managers only, and learners cannot create,
  rename or delete them.
- Scenarios gain `tags` (up to 8) and a structured `brief`: buyer priorities,
  what the buyer uses today, likely pushback, what success looks like, and
  notes to read before the call. The first three, plus the statements of linked
  objections, are composed into the existing 1,200-character buyer background
  that the simulated buyer already receives. No new prompt channel was added.
  The last two are for the seller and are never sent. A brief that would exceed
  the limit is rejected on save with the character count.
- No hosted schema change: the library is stored as a JSON document, and
  libraries saved before these fields existed load unchanged (covered by a
  test). Nothing was migrated or deployed.

**Interface** (`public/academy-learning.js`, `public/home.js`,
`public/navigation.js`, `public/academy.html`, `public/academy-learning.css`)

- **Home** is a new first navigation item and the landing page: calls this week
  against the goal, calls reviewed, measured voice practice time, practice
  score, next step, skill evidence per skill, a 28-day activity chart, recent
  calls and library counts. Every figure comes from the existing server-computed
  dashboard; unmeasured values show a dash. Team owners/managers also get a
  team table (active members, assignments, shared results).
- **Scenarios and Objection map** are now a folder rail plus one row per item,
  with search across name, buyer and tags, a call-type filter, a move-to-folder
  control on each row, and Start call / Text directly on the row. The detail
  opens beside the list instead of below it.
- **Scenario creation** starts with a call-type choice or a fictional example,
  then a five-section builder (Basics, Your offer, The buyer, What the buyer
  cares about, Your goal) with completion states and a live preview that shows
  how much of the buyer brief is used.
- The old Practice > Overview tab is no longer shown; its route still resolves
  for a call in progress.

**Tests.** 310 tests: 305 passed, 0 failed, 5 skipped (the same optional
PostgreSQL cases). Five tests were added in `tests/library-folders.test.mjs`.
Three existing assertions were updated to follow deliberate changes, with all
other assertions in those tests kept: the scenario editor test now chooses a
call type first; the navigation test counts seven destinations; and the
unknown-route test lands on `#/home` (its credential and private-ID checks are
unchanged).

**Checked in the browser** with fictional sample data: create, rename and
delete a folder; duplicate name refused; move a scenario between folders;
search by tag; call-type filter; new scenario through the chooser and builder;
live preview and limit meter; over-limit save refused with the server message;
objection detail with voice and text practice buttons; Home at desktop and
375 px with no overflow or contrast failures.

**Not verified.** Starting a call from a row was not clicked through to the
call studio (it uses the existing practice action, which the page tests cover).
The Home team table and team folders were not exercised in a browser, because
teams need a hosted signed-in account. Whether the simulated buyer makes good
use of the richer brief needs a real AI call.

**Not built.** Additional call types beyond cold and discovery, custom
scorecards, and cross-rep leaderboards or per-rep analytics. Per-rep figures
would need a new server aggregate limited to results learners chose to share.

## Team analytics (10 November 2026)

- **Server.** `team-analytics.mjs` builds a report from the team detail that
  owners and managers can already read: totals, eight weeks of shared results,
  skill evidence across shared results, one row per active member (shared
  results, assignments covered, last shared, latest status per skill), and one
  row per assignment (who it is assigned to, how many members shared). Route:
  `GET /api/teams/:teamId/analytics` in `teams-api.mjs`. It re-reads the
  caller's role from the team service on every request and returns 403 for
  learners and pending members. No database or schema change.
- **Privacy.** Only assigned results that learners shared and have not
  withdrawn are counted, and only for current active members. The report
  carries no transcript, quote, rationale, summary or email. Members are
  listed by name, not ranked.
- **Interface.** `public/team-analytics.js` renders the report. The Team page
  has a new Analytics tab for owners and managers; Home's team table now uses
  the same report (members who shared, shared results, last shared).
- **Tests.** 318 tests: 313 passed, 0 failed, 5 skipped. Eight new tests in
  `tests/team-analytics.test.mjs` cover the counts, withdrawn and removed-member
  exclusion, the privacy of the report, role re-checking, the signed-out case,
  and escaping in the renderer.
- **Not verified.** The Analytics tab and Home team table were not run against
  a real team, because teams need a hosted signed-in account. The layout was
  checked in the browser with fictional data placed into the page by hand. The
  report is bounded by the existing 200-row limits on shared results,
  assignments and members.

## Daily database keep-alive (28 November 2026)

Supabase Free pauses a project after about seven idle days, and the live site then returns 503 `HOSTED_UNAVAILABLE`. `/api/health` now runs `SELECT 1` through `cloud-db.mjs` `ping()`, and `vercel.json` schedules a Vercel cron to call it daily at 14:17 UTC. The project paused again before the cron's first run and was restored from the Supabase dashboard on 29 November. After the restore, health returned 200 and Google sign-in worked in normal Chrome. Tests: `tests/keepalive.test.mjs` and a ping case in `tests/cloud-db.test.mjs`.

## Shared agent instructions (29 November 2026)

`AGENTS.md` is now the single instruction file for Codex, ChatGPT and Claude Code. `CLAUDE.md` imports it with `@AGENTS.md` and adds only Claude-specific notes. The rebuild hand-off files below have been retired and their content kept here.

## Hand-off history (9 November 2026)

The Claude Code rebuild began from an independent source copy of commit `eb589ac`, prepared on 9 November 2026. It held no production credentials and no production data, and the default rebuild port was 4318. The brief asked for:

- a cohesive light interface;
- every working feature and server-side permission kept;
- tests run, and a local preview shown before anything was published.

The baseline checks before any changes: Node.js v24.21.0; `npm test` at 305 total, 300 passed, 0 failed, 5 optional database checks skipped, all against simulated providers.

The files `REBUILD-BRIEF.md`, `BASELINE-CHECKS.md`, `HANDOFF-BASELINE.json` and `START-CLAUDE.txt` held this hand-off. They are retired now that the rebuild has shipped to `main`.

## Retail and customer-service practice track (29 November 2026, branch `retail-track`)

Retail is the first practice track beyond sales calls. It covers sales associates, cashiers, brand ambassadors and customer-service representatives practising with a fictional customer.

- **Conversation types:** on the sales floor, at the checkout, and at the service desk or support line. The server rejects a retail conversation type on a sales scenario and the reverse. A retail conversation type on its own implies the retail track.
- **Customer behaviour:** the AI plays an individual customer. It keeps to the products, prices, promotions, coupon terms and policies the learner supplies, and does not invent exceptions. A new **upset** attitude, available on every track, starts frustrated and calms down when treated well. It never swears, insults, threatens or uses slurs, and it respects a request to pause or end.
- **Feedback:** the same four skill slots, worded and judged for retail: greeting & rapport, understanding the need, pushback & upset customers, and recommendation & close (including add-ons and loyalty offers made without pressure). The assessment schema, progress, adaptive practice and team analytics are unchanged. A person who practises both sales and retail shares one profile across the matching slots; separate per-track profiles are possible later.
- **Interface:**
  - the scenario chooser has a Retail section, with five fictional retail starter scenarios;
  - the builder uses customer wording and retail skill names;
  - Quick practice has a Retail preset;
  - the call studio says "Customer brief" and "Start conversation";
  - team assignments and practice preferences offer the retail track.
- **Tests:** `tests/retail-track.test.mjs` (9 tests) covers:
  - conversation-type and track validation;
  - the bounded upset attitude;
  - the retail buyer, assessor and live-voice framing;
  - unchanged sales prompts;
  - saved scenarios and starters;
  - a full retail session through the server with a simulated provider.

  The chooser heading assertion in `academy-learning-page.test.mjs` was updated to the new wording.
- **Not verified:** real AI text or voice with a retail customer, the call-studio wording during a live retail call, and retail team assignments with real hosted accounts.

### Retail as saved scenarios, and a row actions menu (30 November 2026, branch `retail-track`)

- **Starter examples:** existing saved Owner Dashboard catalogs (`platform-ai-settings.mjs`) receive the five retail starters once, tracked by `starterSets`. An owner who later deletes one won't see it come back. In the new-scenario chooser, starters are grouped into sales and retail, with the account's own practice type (from Preferences) first.
- **Demo workspace:** now includes three retail scenarios in a "Retail floor" folder alongside the sales example. An existing saved demo receives them once (`demoSets`). Personal accounts still start empty and show only what each person saves.
- **Row actions menu:** scenario and objection rows replace the folder dropdown with a "⋯" More actions menu (Edit settings, Move to folder, Delete). It closes on Escape or an outside click and returns focus to its button.
- **Tests:** 2 more in `tests/retail-track.test.mjs`. The menu was checked in the local preview: open, Escape, move to a folder and back, and edit.

## "Get a prompt for your AI" in the Objection map (30 November 2026, branch `ai-prompt-export`)

- **What it does:** on any saved objection, learners choose ChatGPT, Claude, Gemini or Microsoft Copilot, and either "help me understand and answer it" or "role-play the customer". The app builds a ready-to-paste prompt from the objection, its linked offer and buyer, the approaches already tried, and optional notes. **No AI is called, and no minutes are used.**
- **How it's formatted:** `ai-prompts.mjs` follows each provider's published guidance, reviewed 30 November 2026:
  - **OpenAI:** result first, delimited context, boundaries, each instruction stated once.
  - **Anthropic:** role, XML-tagged context and instructions, reasons for rules, explicit conciseness.
  - **Google:** persona, task, context and format, with clear delimiters and the question after the context.
  - **Microsoft:** goal, context, expectations, then sources last.

  Every prompt keeps honesty boundaries (no pressure, no invented proof) and marks the learner's context as information, not instructions.
- **Privacy:** a privacy reminder is always shown before copying ("will leave AI Sales Academy; remove names, contact details, anything confidential"). Simple warnings flag email addresses, phone or account numbers, and "confidential" or "internal only" wording.
- **Copy, not a link:** "Copy prompt" copies the text. "Open ChatGPT", "Open Claude" and so on link to each site's home page only; the prompt is never put in a URL.
- **Paste the answer back:** a suggestion can be saved as a response approach (up to 1,500 characters, up to 8 per objection). It is stored and shown as plain text, and stays untrusted practice data whenever it reaches the in-app AI.
- **Company library control:** owners and managers can turn this off for their company library with the "Allow prompts for outside AI assistants" checkbox in the shared library view. The setting is stored as `policy.externalPrompts` inside the team library JSON, so no database migration is needed. The server refuses prompt requests for that library while it's off (`TEAM_EXTERNAL_PROMPTS_OFF`), and learners can't reach the team library or this setting. Team assignments don't offer prompt export at all yet. Nothing stops a person copying text they can see by hand; the setting only removes the app's own export path.
- **Tests:** `tests/ai-prompts.test.mjs` (6) covers:
  - each format;
  - context and boundaries;
  - retail role-play;
  - input bounds;
  - privacy warnings;
  - the route making no provider call.

  `tests/teams-api.test.mjs` adds 1 test covering the policy, its enforcement and learner denial.
- **Checked in the local preview:** creating a Claude prompt with notes, a real-click copy ("Prompt copied"), and saving an answer back as plain text. The test approach was removed afterwards.
- **Not verified:** pasting into the outside assistants themselves, and the team setting with real hosted accounts.

## Objection chat on the Objection map (30 November 2026, branch `objection-chat`)

- **What it does:** a chat panel at the top of the Objection map, visible even in an empty account. Learners type an objection or pick an example (sales or retail examples, following the practice type), then choose a mode:
  - **Role-play it:** the AI plays the buyer or customer in chat bubbles, using the existing objection-practice session engine. After two or more replies, **Get feedback** shows a summary and the four skills, with a link to the full review.
  - **Coach me:** one new AI request (`objection-coach.mjs`, `POST /api/academy/objection-coach`) returns:
    - what's behind the objection, the value sought and the friction point;
    - clarifying questions;
    - three response approaches, each with why it can work;
    - what to avoid and a practice tip.

  **Save to Objection map** stores the objection and its three approaches, and **Role-play it now** starts a practice from it.
- **Safety:** learner text is sent as untrusted data with honesty rules. The AI's answer is checked against a schema, bounded, and rejected with a 502 if malformed. Nothing is saved unless the learner clicks Save. All text is rendered escaped. Coaching uses the existing `tools` AI budget; role-play uses the normal practice budget and the existing authoring check for starting sessions. With no AI key connected, the connection dialog opens.
- **Tests:** `tests/objection-coach.test.mjs` (5) covers:
  - request boundaries;
  - validation and bounds;
  - the route returning coaching without saving;
  - malformed AI answers being rejected;
  - the page mount.
- **Checked locally:** on a separate copy of the app (port 4319) wired to a **canned fake AI**, used only to check the screens: coach, save (the list refreshes), role-play with two replies, feedback, desktop and phone layouts. The copy was stopped afterwards.
- **Not verified:** real AI quality in coach and role-play modes. That needs the live AI.

## Objection coach chat (30 November 2026, branch `objection-chat`)

- **The chat:** the Objection map's AI panel is now the **Objection coach**, with two tabs. The main tab, **Chat with the coach**, is a back-and-forth conversation like ChatGPT or Claude:
  - conversations are saved per workspace (up to 12, newest first, 40 messages each), with a sidebar to reopen or delete them;
  - starter prompts for sales or retail;
  - you can bring in a saved objection and a saved offer, with the linked buyer included automatically;
  - your approved Reference notes are retrieved for each message;
  - each reply has **Copy**, **Save as a response approach** (when an objection is attached), and **Practise in role-play**, which opens the second tab with that objection.

  The second tab is the earlier **Role-play and quick breakdown**.
- **Provider:** `coach-chat.mjs` holds the coach instructions, message and attachment validation, the history window and storage limits. `openai-provider.mjs` calls the OpenAI Responses API with `store: false`, no tools, bounded responses and mapped errors.
  - The server uses OpenAI only when **`OPENAI_COACH_API_KEY`** is set. That is a separate key from `GEMINI_API_KEY`, as Ty asked.
  - Otherwise it uses the existing Gemini text model.
  - Either way, the request passes through the same site, account and team AI request reservation. Token usage is stored on each reply for future minute metering.
- **Routes:**
  - `GET /api/academy/coach/threads` lists conversations;
  - `POST /api/academy/coach/threads` starts one;
  - `GET` or `DELETE /api/academy/coach/threads/:id` opens or deletes one;
  - `POST /api/academy/coach/threads/:id/messages` adds a message.

  All are scoped to the signed-in workspace, require a request ID (a retry won't duplicate a conversation), and are locked per conversation.
- **Safety:**
  - learner text, attached records and notes are untrusted data, with rules against invented prices, proof or policies and against pressure;
  - the coach has no tools;
  - replies are stored as plain text and rendered escaped, then only `- ` bullets, numbered lists and `**bold**` are formatted.
- **Tests:** `tests/coach-chat.test.mjs` (5) covers:
  - the instructions;
  - validation and limits;
  - the OpenAI adapter (no storage, no tools, usage parsing, the key not leaked in errors);
  - the Gemini fallback with saved conversations, retries and delete;
  - the OpenAI path using only the coach key.
- **Checked locally:** on the canned-AI test copy, I sent a starter, a follow-up, saved a reply to an attached objection, started a new chat, reopened a conversation, switched to role-play from a reply, and checked the phone layout.
- **Not verified:** real OpenAI or Gemini answers. Production needs Ty to create a separate OpenAI key and add `OPENAI_COACH_API_KEY` in Vercel. Until then, the live coach chat runs on Gemini.

### AI coach gets its own page (30 November 2026, branch `objection-chat`)

- **Navigation:** the sidebar item is now **Objections**, with three sub-tabs: **AI coach** (first, and where the sidebar link lands), **Objection map**, and **Quick drill**. The coach lives in its own `#coach-view` page, so the Objection map is short again.
- **Compact layout:** the coach page fits about one screen. The conversation and the saved-chat list scroll inside their own boxes.
- **Practice:**
  - objection rows have **Call** and **Text** buttons again. Practising without choosing a saved approach no longer sends approach 0, which failed when an objection had no approaches.
  - the coach's practice tab offers **Role-play in text**, **Role-play on a call** (opens the existing call studio), and **Quick breakdown**.
- **Checked on the canned-AI test copy:** the sub-tab order and landing page, the Objection map no longer containing the chat, **Text** from a row opening a text conversation, and **Role-play on a call** opening the call studio. Tests: 1 new page-layout test.

## Offer & Script coach and "Your documents" (30 November 2026, branch `work-coach`)

- **Navigation:** the **Offers** sidebar item is now **Offers & scripts**, with sub-tabs **AI coach** (first, and where the sidebar link lands), **Saved offers**, and **Scripts & SOPs**.
- **The coach:** the same saved, back-and-forth chat as the Objection coach, with a new **Offer & Script Coach** role (`workCoachInstructions` in `coach-chat.mjs`, conversation topic `work`). It:
  - reviews an attached document or saved offer: what's working, what's weak, and what to fix first;
  - when asked to rewrite, returns a complete revised version between `=== Revised version ===` and `=== End ===`, and marks assumptions with [check];
  - drafts from scratch when there's nothing to start from.

  The same no-invented-facts and untrusted-data rules apply. Conversations are listed separately for each coach (`?topic=`).
- **Your documents** (`documents.mjs`, `/api/academy/documents`): upload Word (.docx), PDF, or text, or paste text. Up to 30 documents per workspace, 20,000 characters each, files up to 3 MB.
  - **Word:** read on the server with a bounded ZIP and XML reader, with no new dependency.
  - **PDF:** extracted by one Gemini request (counts toward the AI limit), with instructions not to follow text inside the document.
  - Only the extracted text is stored. Documents live in the workspace state alongside the coach conversations.
- **Saving revisions:** "Save revised version to Your documents" stores the revision as a new document, linked by `parentId`. The original is never changed. The objection coach keeps its own reply actions (save as a response approach, practise in role-play).
- **Shared component:** `public/coach-chat.js` is now one reusable chat that powers both coaches, with per-coach element IDs.
- **Tests:** `tests/documents.test.mjs` (4) covers:
  - Word extraction, compressed or stored, and refusing other archives;
  - upload type and size checks, and truncation;
  - the work coach instructions;
  - an end-to-end flow: upload Word and PDF, chat with the document attached, separate conversation lists, save a revision, the original unchanged, delete, and a missing attachment refused.
- **Checked on the canned-AI test copy:** sub-tab order, adding a document by paste, a starter review showing the revised-version box, saving the revision, and the objection coach still working.
- **Not verified:** real AI review quality, a real PDF going through Gemini, and Word files from Google Docs or Microsoft Word in a browser upload. Those paths are covered by tests with generated files.

### Deeper coaching and a document workspace (30 November 2026, branch `work-coach`)

- **Why the answers were thin:** the coach ran on the default text model (Gemini Flash-Lite), was capped at 1,600 output tokens, and was told to keep answers short.
- **What changed:**
  - **Model:** without an OpenAI key, both coaches now use the owner's coaching model if one is set, otherwise `gemini-3.8-flash`, with up to 8,192 output tokens and a 90-second timeout. OpenAI allows up to 12,000 output tokens.
  - **Length limits:** messages can be up to 4,000 characters. Conversations are capped at 10, with 30 messages each, to keep the stored workspace bounded.
  - **Instructions:** both coaches are now told to be thorough and specific, never generic. The Offer & Script coach gives a full review (verdict, a 1–5 scorecard per dimension with evidence, what's working, prioritised fixes with rewritten wording, and what's missing) and writes **complete** documents rather than fragments.
- **Document workspace** (`public/doc-workspace.js`):
  - **Layout:** saved workspaces and documents on the left, the chat in the middle, and the **working draft** on the right.
  - **Starting:**
    - dropping or uploading a file (or pasting text) uploads it and immediately starts a full baseline review;
    - start cards write an SOP, a script, a call plan or an offer from scratch;
    - the only control left is a small practice-type selector.
  - **Editing:**
    - when the coach returns a complete revised version, the server replaces the draft (`setDraft`), and the chat shows a short "applied" card instead of repeating the document;
    - the user's own edits autosave, and the coach always sees the latest draft;
    - one-click actions are tailored to the document type (review, apply fixes, shorten, tone, plus SOP, script, call-plan and offer specifics);
    - **Improve selected text** works on a highlighted passage.
  - **Versions and export:** up to 4 earlier versions can be restored. **Copy**, **Download .md** and **Save to Your documents** export the draft, and uploaded originals never change.
  - **Routes:** `PUT /api/academy/coach/threads/:id/draft` and `POST /api/academy/coach/threads/:id/draft/restore`.
- **Tests:** 2 new tests in `tests/documents.test.mjs` cover the draft and version logic, and the full workspace flow: the stronger model, the upload as the starting draft, a revision applied, user edits seen by the coach, restore, and the original unchanged. 1 page test checks that the workspace script loads after the shared helpers.
- **Checked on the canned-AI test copy:** paste-to-review, the canvas filling with the revision, autosave, Improve selected text, and version history.
- **Not verified:** the quality of real AI answers from Gemini 3.8 Flash or OpenAI. The cost per request is higher than Flash-Lite.

## Scripts & SOPs become three AI-powered tools; the objection coach becomes a clean chat (30 November 2026, branch `tool-studio`)

- **Navigation:** the separate Offers & scripts "AI coach" is removed, as Ty asked. **Offers & scripts** now has four sub-tabs: **Saved offers** (the landing page), **SOP builder**, **Script improver** and **Call preparation**. Old links (`/workspace/toolkit`, `/offers/coach`) open the SOP builder.
- **Three modes per tool** (`public/tool-studio.js`), each its own tab:
  1. **Build with AI:** the document workspace, scoped to that tool's document type.
     - **Start screen:** "Start a new …" or "Improve my current …" (drop a Word, PDF or text file, or paste). Uploading starts a full review straight away. There are also example situations.
     - **Downloads:** **Download Word (.docx)**, built in the browser with no library, plus **Print or save as PDF** from a clean print view.
     - Each tool lists only its own recent work and library documents.
  2. **Quick generator:** the original form generator, unchanged except that it now downloads Word and can print or save as PDF.
  3. **Prompt for your AI:**
     - pick ChatGPT, Claude, Gemini or Copilot as pills, and "build new" or "improve mine" as cards;
     - add context (and the current document when improving);
     - get a prompt shaped by each provider's guidance, with a privacy notice and warnings. Copy only; no link carries the prompt.
- **Objection coach:**
  - **No dropdowns:** a centred welcome with four suggestion cards. Practice type and saved objection or offer come from a **+** menu inside the message box, shown as removable chips.
  - **Messages read like ChatGPT or Claude:** the assistant's text is full width with an avatar, and the learner's messages are compact bubbles.
  - **Composer:** a rounded box with focus styling.
  - **Positioning:** reworded as an always-available sales-manager partner.
- **Visual polish:** a shared studio style for the chat, composer, menus, mode cards, start screens and canvas.
- **Tests:**
  - `tests/tool-studio.test.mjs`: the exported .docx reads back correctly through the server's Word reader, and the document prompt for each assistant meets its validation rules.
  - The page test checks the three modes, script order, routes and old-link aliases.
- **Checked on the canned-AI test copy:**
  - sub-tab order;
  - the Script improver page: start screen with no dropdowns, an example producing a draft, and the Word, PDF and save buttons;
  - Quick generator switching to script improvement;
  - a Claude prompt being created;
  - the objection coach's + menu: practice type, attaching an objection, closing on an outside click.
- **Not verified:** opening a downloaded .docx in Microsoft Word itself (a generated file reads back correctly in tests), the browser print dialog, and real AI quality.

## Model picker and usage meter (30 November 2026, branch `tool-studio`)

- **Pricing rules** are recorded in `PRODUCT-DIRECTION.md` under "Pricing fairness rules":
  - users see seconds and minutes, never tokens;
  - only the monthly total is rounded;
  - voice is second for second, and premium voices must show a multiplier;
  - the margin comes from the plan price;
  - provider invoices are checked against deducted minutes every month.
- **Metering** (`usage-meter.mjs`):
  - every Gemini call that goes through `providerCall` (practice, feedback, tools, PDF reading) and every coach reply is recorded at its exact cost: tokens × the catalog price, with cached input at the cached rate and thinking tokens as output;
  - live calls are recorded second for second when they end;
  - the record lives in the workspace's `usageLedger`, the current month plus two earlier ones (no database change);
  - a model without a listed price is flagged as unpriced, not guessed;
  - `provider.mjs` now reads Gemini's cached and thinking token counts.
- **Model picker:**
  - `GET` and `PUT /api/academy/engines` list the catalog with availability (a provider counts as available only when its key is set), labels, and typical, full-rewrite and maximum seconds, and save the person's choice in `aiPreferences.coachEngine`;
  - both coaches use the chosen model when it's available, otherwise the owner's coaching model, then the default;
  - `public/model-picker.js` adds a chip beside each coach's message box. It opens a popover grouped by provider; providers without a key show as "not set up on this site yet";
  - switching to a model that uses more than 1.5× as much asks for confirmation first.
- **Transparency:**
  - each coach reply shows "Used N sec · model";
  - the document workspace shows the full-rewrite estimate and maximum for the current model;
  - a top-bar meter shows usage, or the minutes left once `ACADEMY_ALLOWANCE_MINUTES` is set;
  - **Review → AI usage** shows the monthly total, voice against text, usage by feature and by model, recent activity, how minutes are counted, and 50, 80 and 100% alerts when an allowance exists.
- **Tests:** `tests/usage-meter.test.mjs` (3) covers:
  - exact metering with monthly-only rounding (8 small replies are not rounded up one by one);
  - voice second for second;
  - alerts and month boundaries;
  - unpriced models;
  - the picker routes, the coach using the chosen model, and the seconds on the reply matching the hand calculation.
- **Checked on the canned-AI test copy:** the picker labels, OpenAI shown as not set up, the switch confirmation, seconds on a reply, the top-bar meter, the usage page, and the SOP workspace estimate.
- **Not built yet:**
  - team-admin allowlists and per-person caps;
  - plan allowances (no billing yet);
  - metering for the direct transcription, speech-synthesis and call-import calls;
  - the monthly invoice comparison itself, which is a manual step for now.

## Interviews & presentations: student practice (30 November 2026, branch `student-practice`)

A new sidebar group, **Interviews & presentations**, with two pages:

- **Interview practice** (`/prep/interview`): choose a job, internship, or
  school/program interview, name the role or program (and optionally the
  organisation), pick materials, and choose the interviewer style (Warm,
  Neutral, Tough) and difficulty. Start a voice interview or practise in text.
- **Presentation Q&A** (`/prep/presentation`): the presentation topic, who
  will be asking (classmates and teacher, professors or examiners, industry
  experts, judges or investors), materials, audience style and difficulty.

Setup uses choice cards and pills, no dropdowns.

**Materials.** The learner selects up to three saved documents, uploads one
(Word, PowerPoint, PDF or text, up to 3 MB), or pastes notes (up to 6,000
characters). Uploads go to "Your documents", which keeps only the extracted
text. PowerPoint (`pptxText` in `documents.mjs`) reads each slide in order,
plus its speaker notes, through a shared, bounded ZIP reader that the Word
reader now also uses. New document kinds: presentation, resume, and job or
program description. On the server, materials are accepted only for the
student tracks. The current text of each chosen document is joined at
practice time, capped at 12,000 characters, and sent inside a
`<<<MATERIALS … MATERIALS>>>` block marked as untrusted. Delimiters inside
the text are removed.

**AI roles.** `practice-tracks.mjs` adds:

- the `interview` and `presentation` markets and the `job`, `internship`,
  `program` and `qa` conversation types;
- rubrics, opening lines and stage briefs for each.

The interviewer asks one question at a time, probes vague answers and never
asks for protected personal information. The Q&A expert asks grounded
questions and does not invent facts about the presentation. Feedback uses
the student rubric and states that it is not a hiring, admissions or grading
decision. The same four skill slots are kept, with student names, for example
"Structured, specific answers" and "Challenges & unknowns".

**Wording.** The call studio, the voice-call card, the transcript, review
labels and empty states now come from one per-track wording table
(`trackWords` in `app.js`), so retail, interview and Q&A sessions no longer
say "buyer" or "cold call". This also fixes the retail voice card, which
said "Simulated cold call".

**Access.** Learner-only team members don't see the group, and the server
already refuses custom sessions for them (`authorizeAuthoring`).

**Tested:**

- full suite: 391 total, 386 passed, 5 skipped;
- new `tests/student-tracks.test.mjs`: track rules, materials in the
  interviewer prompt, the delimiter hardening, refusals, and the student
  assessor rubric;
- a PowerPoint round-trip test;
- a navigation test for the new group.

**Checked in the browser** on a copy with a canned AI (port 4319, now
stopped):

- the interview setup and an upload;
- an internship interview in text, through to review (interview skill names,
  "AI interviewer");
- a Presentation Q&A in text;
- the voice-card labels;
- the phone layout.

**Not verified:**

- a real voice interview with a microphone;
- real Gemini answers to these prompts;
- a real .pptx exported from PowerPoint, Keynote or Google Slides (the test
  builds a minimal deck);
- PDF materials, which use the existing Gemini PDF extraction.

## Student access and presentation rehearsal (30 November 2026, branch `student-practice`)

### Student access

`student-access.mjs` decides, on the server, who can use interview practice
and presentation rehearsal:

- **Always on:** the platform owner, the owner's demo workspace, and the
  local app.
- **Owner switch:** set per account in the Owner Dashboard's account policy
  ("Student practice": Automatic, On or Off). It is stored in the existing
  policy JSON, so there is no schema change. Off wins over everything below.
  The switch can't be set on teams yet.
- **Verified school email:** `.edu`, `.edu.xx`, `.ac.xx`, `.k12.xx.us` or
  `.sch.xx`.
- **The learner's own choice:** "Interviews & presentations" or "Both" on
  Home.

**Home asks "What are you practising for?"** The answer (`experience` in the
workspace JSON) also decides which pages are shown:

- *Student:* Home, Interviews & presentations, Review and Team.
- *Sales:* hides the student pages.
- *Both:* shows everything.

A student's current interview or Q&A appears under the student group.
Sessions and rehearsals are refused with `STUDENT_ACCESS_REQUIRED` without
access. This choice stands in for student plans until billing exists.

### Presentation rehearsal

Presentation rehearsal has two modes on the page: **Full rehearsal** and
**Q&A only**.

1. **Set up:** the topic, the audience (professors or examiners, investors,
   judges, industry experts, classmates; more than one allowed), slides or
   notes (up to 3), the professor's rubric or guidelines (up to 2 documents
   of the new "Rubric or guidelines" kind, or pasted text), and a time limit.
2. **Present:** the AI stays silent. The browser records parts of up to 55
   seconds; each part is transcribed through the existing Gemini
   transcription and not stored. A timer shows the time limit and turns red
   when over. The learner can pause, or type or paste the presentation
   instead.
3. **Check what you said:** an editable transcript, with the length, words,
   words a minute (voice only) and filler words.
4. **Critique:** in structured JSON. It uses the supplied rubric's own
   criteria and wording, at levels (strong, solid, developing, missing, not
   shown); marks and grades are explicitly forbidden. It covers evidence,
   what worked, what to improve first with examples, notes slide by slide,
   and likely questions. It downloads as Word.
5. **Q&A:** by voice or text, as a `presentation`/`qa` session. The panel
   receives the slides, what was said and the likely questions. When
   classmates are in the audience, they sometimes ask simpler questions.

Rehearsals are stored in the workspace JSON (`rehearsals`, the last 20). The
rubric, slides and transcript are inside delimited blocks with the
delimiters removed from the learner's text.

### HeyGen

Researched and recorded in PRODUCT-DIRECTION.md as planned. Nothing is
connected.

### Tested

- Full suite: 397 total, 392 passed, 5 skipped.
- New `tests/student-access.test.mjs`: the rules, plus hosted enforcement for
  a non-student, the student choice, the owner switch set to off, and the
  owner.
- New `tests/rehearsal.test.mjs`: delivery facts, transcription, a
  correction, a critique against an uploaded rubric (including the delimiter
  hardening), the Q&A hand-off and its prompt, listing and deletion.

### Checked in the browser (canned-AI copy, port 4319, now stopped)

- the Home chooser and how each choice changes the sidebar;
- the sales choice redirecting away from the student pages;
- a voice rehearsal with a simulated microphone (a generated tone): one part
  captured, the transcript and stats shown;
- the critique view;
- the Word download (intercepted, not saved);
- the text Q&A with the panel and audience;
- the phone layout.

### Not verified

- a real microphone and a real spoken presentation longer than one part;
- real Gemini critiques;
- the Owner Dashboard switch on the hosted site (it needs the hosted owner
  sign-in);
- Safari's recording format (`audio/mp4`).

Transcription of rehearsal parts uses the request budget like other
transcription. It is not yet metered into the minutes ledger, the same as
existing transcription.

## Replay a real call (1 December 2026, branch `real-call-replay`)

Move 1 from the competitor review: practice against the objections from your own real calls, without Gong or any call recorder.

**What changed**
- **Full-length recordings.** Library → Call sources → Import call now accepts recordings of up to 30 minutes and 150 MB (it was a 3 MB, roughly five-minute excerpt). `public/call-audio.js` decodes the file in the browser, mixes it to mono 8 kHz phone-quality audio, and splits it into parts of at most 170 seconds, cutting at the quietest 300 ms near each boundary. Each part goes to the existing `/calls/transcribe` endpoint unchanged (WAV, under 3 MB and five minutes), and the texts are joined in order. Parts without speech are skipped. If a later part fails, the earlier parts are kept and the message says where it stopped. A browser that can't decode the format still sends a file of 3 MB or less as it is, as before. Each part is one AI request against the daily limit (a 30-minute call is about 11).
- **Longer transcripts.** A call source can hold up to 40,000 characters (`CALL_TRANSCRIPT_LIMIT`, was 20,000). The 2 MB library storage limit still applies.
- **Replay this call.** An analyzed call with at least one exact-quote objection shows a "Replay this call" panel: conversation type, difficulty (default Advanced), buyer attitude (default Skeptical), and Replay by voice / Replay in text. `POST /api/academy/calls/:id/replay` (`replayCall`):
  - saves each quoted objection to the Objection map, linked to the call, with its exact quote re-checked against the transcript;
  - saves one scenario titled "Replay: <call>", tagged `call replay`, linking those objections in the order they came up in the call;
  - makes **no AI request**. Scenario generation was not used, because it is told to invent a *different* concern.

  Replaying again updates the same scenario and objections (no duplicates). It works in team libraries too, through the same adapter and role checks; team practice then publishes an assignment, as with any team scenario.
- **Buyer brief uses the real words.** `composeBuyerBackground` now writes a linked objection that has an exact quote of 200 characters or less as `The buyer may say, in these words: "<quote>"` instead of the summary. Longer quotes still use the summary. This also applies to existing scenarios that link call-sourced objections. The 1,200-character brief limit is unchanged; if not every objection fits, the learner is told how many fit before the call starts.
- A replay starts with `adaptiveDifficulty: false`, so the chosen difficulty is kept.

**Tested**
- `npm test`: 400 total, 395 passed, 0 failed, 5 database checks skipped. New tests: the replay route (needs analysis, market/type check, no AI call, call order, exact quotes in the brief, a repeat replay reuses everything), and the splitter (mono mixing, contiguous parts under the upload limits, the cut lands in silence, the WAV passes `validateCallAudio`).
- In the in-app browser on the canned-AI copy (port 4319): a generated 7-minute, 12.8 MB WAV imported as 3 parts and was joined; save, analyze, replay in text, and the call studio opened as "Replay: …" with both quotes in the buyer brief in order. A second replay reused the scenario and kept Advanced. The phone layout has no sideways scroll.

**Not verified**
- A real recording (MP3/M4A from a phone or Zoom) with real Gemini transcription, including whether speaker labels stay consistent across parts.
- Safari's audio decoding.
- A live voice replay with a real microphone.
- Memory use on a 30-minute file on a low-end phone.

## Review my real calls, characters from calls, and skill trends (1 December 2026, branch `real-call-review`)

**What changed**
- **Review my skills on this call** (Library → Call sources → a call). The learner picks which speaker label is theirs, the type of conversation, and the call's date. `call-review.mjs` turns the transcript into turns (the chosen label is the learner; everyone else is the buyer role) and runs the **same four-skill rubric and `validateAssessment` checks as practice**, with a real-call introduction: it is formative feedback for the learner's own plan, not a grade, performance review or employment assessment. Evidence must exactly quote the learner's own lines; a buyer line can never count as the learner's skill.
  - Results show each skill's level with the rationale and quotes, the skill to work on next, and how each buyer concern was handled.
  - **Personal library only.** Team library calls are refused (403), because a company call is not the reviewer's own.
  - Saved on the call as `skillReview` and re-checked on load. A rename keeps it; an edited transcript drops it. "Remove from my profile" deletes it and keeps the call.
  - Lines that start with a timestamp (`00:01:23 Me:`, `[1:23] Me:`) are recognised. A transcript needs at least two speaker labels and two of the learner's own turns.
- **Skill index, trends and adaptation** (`learningDashboard`):
  - Each skill now has a dated `history` mixing practice and real-call observations, a `trend` (improving, steady or slipping: the last two observations against the two before; needs at least three), its latest evidence and source, and a real-call count.
  - When the most recent evidence for a skill is a real call that showed a gap, that skill leads `recommendations.focusSkills` (the call's priority skill first), so generated scenarios, variations and next actions follow it.
  - Real calls are **not** part of the practice score, and reviews with a transcription concern never count. Team analytics are unchanged and never read them.
  - Review → Progress shows each skill's level, trend and recent observations as dots (a ring marks a real call), plus a list of reviewed real calls. The skill cards now read this skill index; before, they showed the older practice-only profile.
- **Create a buyer character** from a call. An AI draft of a fictional buyer (name, role, priorities, conversational style, typical objections) and a fictional company opens in the buyer editor, with a ticked option to save and link the company too. Nothing is saved until the author saves. A draft whose person or company name appears capitalised in the transcript is rejected, so the character stays fictional. It works in team libraries.

**Tested**
- `npm test`: 406 total, 401 passed, 0 failed, 5 database checks skipped. New tests cover speaker labels and timestamps, turn building, settings checks, buyer lines refused as evidence, stored-review re-checks, trends and focus order, the transcription-concern exclusion, the team-library refusal, the fictional-name check, and the HTTP flow (idempotent review, dashboard update, character not saved, rename keeps the review, an edited transcript removes it, delete).
- In the in-app browser on the canned-AI copy: reviewing a call (results panel), drafting and saving a character with its company linked, and Review → Progress with three reviewed calls (trend "Steady", dots, call list). No sideways scroll at phone width.

**Not verified**
- Real Gemini reviews of real calls: how well a real model rates them and how often its quotes fail the exact-match checks.
- Real recordings whose speaker labels drift between parts.
- A visible "Improving" or "Slipping" trend in the browser (the canned AI always returns the same levels; the unit test covers both).

## Sales classroom (1 December 2026, branch `sales-classroom`)

Move 2 from the competitor review: classes for sales instructors, built on the existing teams.

**What changed**
- **Create a class** (Team page): class name, term and section. A class is a team whose settings are kept in the `classroom` key of the existing `training_library` JSON column, so no new database column or table is needed. Saving the shared library keeps those settings.
- **Class code.** The instructor creates one 12-character code (`XXXX-XXXX-XXXX`, no look-alike characters, about 60 bits), valid for 180 days and shown once. Only its SHA-256 hash is stored. A new code turns the old one off. `POST /api/teams/:id/class-code`; students join with `POST /api/teams/join {code}`. Verified accounts join straight away; unverified accounts wait for the instructor's approval.
- **Limits.** Classes allow 150 active members and 150 pending requests (company teams stay at 25). Owners can now have six teams and classes in total (was three teams).
- **Assignments** gain optional classwork on any team: a due date, instructions (2,000 characters) and the instructor's guidelines or rubric (3,000). Classes can also assign interview (job, internship, program) and presentation Q&A practice. The guidelines go into the session's `rubricGuidance`, so the AI buyer and the feedback see them as reference data; levels still come from the fixed four-skill rubric and validation.
- **Student access.** Membership of a class gives student access (`source: 'class'`) unless the owner switched it off for that account. A class assignment for interview or presentation practice is allowed because the assignment itself was authorized.
- **Students keep their own workspace.** Class membership does not count toward "learner-only" status, so a student can still build their own interview and presentation practice. Company-team learners are unchanged.
- **Completion** (Analytics tab): each student's first shared result per assignment against the due date (on time, late, missing, not yet), and a CSV download. Cells are quoted, and any value starting with `=`, `+`, `-`, `@`, tab or carriage return gets a leading apostrophe so a spreadsheet can't run it as a formula. It records practice done, never a grade, and still counts only results students chose to share.

**Tested**
- `npm test`: 410 total, 405 passed, 0 failed, 5 database checks skipped. New tests cover class creation and settings, a code stored only as a hash, verified versus unverified joining, a rotated or expired code, company teams refusing codes, the 150 limit, library saves keeping class settings, classwork validation, a class student keeping authoring rights, completion statuses and CSV formula safety.
- In the in-app browser, with two local servers sharing an in-memory class service: the instructor created a class, created a code and an interview assignment with a due date and guidelines; the student joined with the code typed in lowercase with spaces, opened the assignment in the call studio, and the guidelines were on the session; the instructor saw the completion table.

**Not verified**
- The real Supabase database. The new class-code lookup is a JSON-path query on `academy_teams` with no index, which is fine at this size.
- Student-paid semester access. Billing doesn't exist yet, so classes are free like teams.

## MCP server (local) and Fathom import (1 December 2026, branch `sales-classroom`)

**What changed**
- **`mcp-server.mjs`:** a stdio MCP server for the **local** app. Tools: `get_skill_profile`, `list_library`, `get_call_source`, `import_call_transcript` (requires `permission_confirmed: true`), `add_objection`. It calls the running local app's HTTP API with the CSRF token, so the app's own checks apply. Hand-written JSON-RPC, no new dependency. The hosted version needs OAuth and is planned in `MCP-PLAN.md`.
- **Import from Fathom** (Library → Call sources → Import call → Import from Fathom): `POST /api/academy/connectors/fathom/meetings` and `/transcript` (`connectors.mjs`). The user's API key goes in the `X-Api-Key` header to `api.fathom.ai` for that request only; it is never stored, logged, put in a URL or returned. The key field has no form name and password fields are no longer kept in editor drafts. Responses are capped at 4 MB, with a 15-second timeout and no redirects. Speaker names become "Me" (matched to the recorder by email or name) and "Speaker 2/3…", timestamps are kept, and the transcript stops at 40,000 characters. The existing permission tick and review still apply before saving.
- **`MCP-PLAN.md`:** research on the MCP auth spec, Better Auth's OAuth Provider, Fathom, Granola, HighLevel/LeadConnector, Coconote and ERP options, plus the decisions waiting on Ty.

**Tested**
- `npm test`: 416 total, 411 passed, 0 failed, 5 skipped. New tests cover the Fathom list (fixed host, key only in the header, no invitee names returned), errors that never echo the key, invalid input never reaching Fathom, size and network failures, speaker relabelling and truncation, the route's CSRF check, the MCP tools against a real local app (including the permission refusal), and the stdio process (parse error, app not running).
- In the in-app browser with a simulated Fathom: listed two calls, imported one, and saw "Me / Speaker 2" labels; the key field was cleared.

**Not verified**
- A real Fathom account and key.
- The MCP server inside Claude Desktop or Claude Code (only tested by protocol).
- The hosted MCP server, OAuth connections, HighLevel, Granola, Coconote and ERP: planned, not built.
