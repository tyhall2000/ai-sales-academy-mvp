# Claude Code rebuild — interface pass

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

Then http://127.0.0.1:4318 for the marketing page, `/academy` for the workspace,
`/login` for the account page. The original app on port 4317 is untouched.

Worth a look specifically: the call studio layout, whether the light blue is now
restrained enough, and the label/heading scale across Practice, Offers and
Review. `public/theme.css` is the one file to edit if you want different
colours or a different type scale — nothing else holds a colour value.
