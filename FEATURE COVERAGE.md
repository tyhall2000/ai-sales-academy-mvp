# AI Sales Academy — feature coverage

Audit date: 19 October 2026. This compares the user's stated product and first-release requirements with the local prototype, rather than treating every capability mentioned in a competitor or infrastructure discussion as a promised feature.

**Status meanings:** Implemented = present in the local interface and application code at prototype depth. Partial = a useful subset exists, with a material limitation. Missing = the required experience is not currently delivered. Code presence is not a claim that every provider/device path has passed a live test.

**Voice requirement now implemented at prototype depth:** Open call studio → Call buyer → speak continuously with Google automatic turn detection and interruption handling → Hang up & review. The older per-turn record/transcribe/review/send controls are hidden. An isolated real-provider run passed with native buyer audio, two streamed fictional learner replies, both sides' transcripts, saved turns, assessment, and the next targeted-practice stage. The user's microphone/speakers and human conversational timing remain unverified on the presentation device; that device test was deferred.

## Requirements the user actually named

| Requirement | Status | What exists and what is still limited |
|---|---|---|
| Realistic AI cold-call practice | Implemented at prototype depth | A fictional buyer responds to the learner's offer, buyer brief, and objective in a continuous simulated cold call or scheduled discovery call. Text practice remains available. Human realism and timing still need device/user evaluation. |
| Natural simulated voice conversations | Implemented; device check pending | Google Live provides continuous microphone input, native buyer audio, automatic turns, interruption handling, and hangup-to-assessment. The real provider-to-saved-feedback path passed an isolated test. Actual microphone/speaker and real-user interruption quality remain to be checked. Calls are capped at five minutes. |
| Create their own situations and calls | Implemented, basic | Editable offer, buyer, objective, buyer background, attitude, and practice difficulty; Agency/SaaS/Consumer presets; custom objections; and manager assignments. This is a lightweight scenario composer, not a full scenario-authoring system. |
| Buyer briefs, attitude, and difficulty controls | Implemented at prototype depth | Friendly/neutral/skeptical attitudes, beginner/intermediate/advanced difficulty, and optional background shape text and live buyer behavior. Settings appear in the buyer brief and persist with sessions, objection exercises, assignments, and retries. They do not establish calibrated difficulty or change the four-skill rubric. |
| Microphone and speaker preflight | Implemented; human device check pending | A user-initiated local microphone meter stops after ten seconds or on stop, dialog close, navigation, or call start. Actual input must be detected; silence is not a pass. A local test tone requires explicit “I heard it” confirmation. Selected microphone and supported speaker routing feed the live call; unsupported browsers clearly use the system speaker. No API, saved audio, or Google transmission occurs during these checks. |
| Connected transcript, coaching, and objection review | Implemented at prototype depth | Searchable transcript and Coaching/Objections tabs connect verified excerpts to their exact turns. Objections link buyer concern, learner response, and coaching. Older calls without a breakdown explicitly show it as unavailable, rather than claiming no objections. Raw audio replay is not provided. |
| Analyze the learner's current sales ability | Partial | Baseline observations cover four conversation skills. There is no broad sales-knowledge assessment, calibrated proficiency test, or assessment of vocal delivery. |
| Feedback manager / AI coaching | Implemented, basic | Saved feedback, exact learner quotes, rationale, next action, searchable linked transcript review, objection breakdowns, and four skill observations. Missing evidence is separate from an observed ineffective attempt. |
| Adaptive progression manager | Partial | Explicit rules choose a focus and move through baseline → targeted practice → unfamiliar-buyer reassessment → mixed review. Manual buyer difficulty is available; automatic calibrated difficulty scaling and a larger personalized curriculum are not implemented. |
| Target weaknesses while strengthening strengths | Implemented at prototype depth | Observed development priorities guide practice; earlier demonstrated strengths are retained with later review flags. Mixed review brings strengths back into the conversation. This is not validated long-term mastery. |
| New situations that test the same skill | Partial | A different authored scenario framework and buyer are selected, with AI responses adapted to the supplied context. Manual buyer attitude and difficulty guide behavior. There is no unrestricted scenario-generation or calibrated adaptive difficulty engine. |
| Courses and learning material | Partial | Four original draft micro-lessons and a fixed rubric exist. There is no complete course catalog, module sequencing, knowledge quizzes, or reviewed training program. |
| Credible sourcing for the training material | Missing as an operating pipeline | Draft lessons are labeled honestly. No secured trainers, qualified curriculum review, source/permission catalog, or automated researched-content production system is implemented. |
| Objection Lab | Implemented at prototype depth | Price, timing, existing-provider, trust, and custom concerns launch focused text practice or a simulated live call, followed by evidence-based feedback. Actual presentation-device voice testing is still pending. |
| Script improvement | Implemented | Supply an original script and generate a revised working document. Real API generation passed. Shared document controls support editing, saving, reopening, copying, and text download. No conversion uplift is established. |
| Preparation before prospecting / calling | Implemented, basic | A call-plan generator uses supplied buyer and offer context; real API generation passed. It does not research real prospects or verify external prospect facts. |
| Sales SOP creation | Implemented | Real API generation, editing, saving, copying, and download were checked. The result is an original working process from supplied context, not a professionally validated SOP. |
| Manager controls | Partial | One local playbook, coaching guidance, focus-skill assignments, assignment editing, and completion linked to assessed calls. There are no separate managers, learner accounts, permissions, or private team workspaces. |
| Both individual sellers and company teams | Partial | An individual can use the full local learning loop. Manager-style assignment workflows exist, but there is no actual multi-user team product or per-learner team analytics. |
| B2B and B2C coaching/training aspects | Partial | B2B agency/SaaS and consumer follow-up presets plus custom context are available. They share the same four-skill rubric and small lesson library; distinct B2B/B2C curricula are not built. |
| Saved progress and continuing development | Implemented, basic | Local transcripts, observations, profile evidence, history, and resumable unfinished calls. No cloud sync or cross-device account history. |
| An overall cold-outreach score | Missing as a numeric feature | The current design uses qualitative evidence and provisional skill statuses. A calibrated aggregate score was not built and should not be implied by the dashboard. |
| Better meetings, close rates, confidence, and revenue | Not yet measured | These were identified as desired benefits and success measures. There is no CRM outcome integration, confidence survey, causal validation, or proof of commercial improvement. |

## Named design plans versus optional future infrastructure

These are relevant to the product, but they should not be silently promoted into tonight's definition of a feature-complete prototype.

| Earlier plan or discussion | Current coverage | Scope distinction |
|---|---|---|
| Later retention checks and continuing reassessment | Partial | Immediate mixed review exists. Calendar-based spaced practice, due dates, reminders, and forgetting/retention models are missing. This was part of the learning design, not proof of a working feature. |
| Approved knowledge library and retrieval | Partial / optional infrastructure | Four lessons are selected by skill tags, and a local playbook is supplied as context. No Pinecone, vector search, citation-backed retrieval, or reviewed searchable course library is integrated. Pinecone itself is not the learning product. |
| “Remaster,” Retell, LiveKit, or another voice provider | Not integrated | “Remaster” remains unconfirmed. Alternative suppliers were researched, not promised as purchased integrations. Google is the current coded prototype path. |
| Subscription plans, usage allowances, payments, and enterprise pricing | Missing commercially | Proposed business-model details exist in presentation planning. No checkout, paid subscription, seat billing, or customer entitlement system has been built. Local request limits are not customer plans. |
| Full customer journey through renewal, advocacy, and reactivation | Presentation/business plan | There is no marketing automation, referral program, renewal workflow, or reactivation product module. Coverage in a pitch did not make these explicit first-release software requirements. |
| CRM, live prospect dialing, and external outreach automation | Future extension | The app practices with fictional buyers. It does not call real prospects, send outreach, sync a CRM, or execute a campaign. These should not be invented as missing tonight's named core. |
| Public hosting, sign-in, team isolation, SSO, and enterprise administration | Missing, future product infrastructure | The prototype deliberately has one shared local workspace. Loopback hosting and a private server-side API key do not establish enterprise access controls. |
| Expert validation and production reliability | Missing validation layer | Formative feedback and original drafts are labeled provisional. Tests and a working demo do not establish curriculum quality, fairness, sales outcomes, or production readiness. |

## What the demonstration can honestly claim

The prototype connects **a buyer brief with attitude/difficulty settings → local device checks → custom live-call or text buyer practice → transcript-linked coaching and objection review → a targeted lesson or challenge → new-situation practice → reassessment → saved evidence**. The turquoise/aqua palette and existing call layout remain in place. It also includes a custom Objection Lab, editable SOP/script/call-prep tools, and a local playbook-and-assignment workspace.

The immediate next voice task is a **human check of the presentation device**, not a new per-turn recording workflow. The main remaining product gaps are assessment depth, broader adaptive courses/scenarios, reviewed curriculum and sourcing, and the difference between a local manager demonstration and a multi-user team product. A working native-audio call does not make the full original Academy vision complete.

Verification snapshot: the isolated live test saved two learner turns and three buyer turns, produced real AI feedback, and selected the next practice stage without changing the main learner profile. This was the earlier provider-check baseline. The latest automated-suite result should be taken from the current test run, rather than a historical count. SOP, script, and call-preparation generation also passed real API checks. These are concrete prototype checks, not a claim of production reliability, educational validity, or device microphone verification.

## Evidence used

- The conversation's original first-release list: AI coaching and sales training, custom situations/calls, feedback manager, adaptive progression manager, voice conversations, manager controls, Objection Lab, and script improvement; later explicit preparation/SOP and natural-call clarification.
- `work/short_pitch_script.json`: baseline, skill profile, targeted lesson, new situations, reassessment, and strengths retained.
- `outputs/AI_Sales_Academy_Midterm_Script_and_Research_Notes.docx`: proposed curriculum/library, solo and small-team customers, B2B/B2C distinction, architecture, outcomes, and commercial hypotheses.
- `work/voice_integration_research.md`: natural browser conversations, turn/interruption behavior, separate assessment, transfer, and later retention as the intended design.
- `work/pinecone_remaster_research_2026_10_19.md`: retrieval is a supporting layer; the recalled voice product is unconfirmed.
- Current application code: `prototype/learning.mjs`, `prototype/tools.mjs`, `prototype/server.mjs`, `prototype/live.mjs`, `prototype/public/app.js`, `prototype/public/features.js`, `prototype/public/live-call.js`, `prototype/public/call-studio.js`, `prototype/public/live-audio-worklet.js`, `prototype/public/device-check.js`, `prototype/public/review.js`, the coaching-audio module, and the current interface. No private learner data or credentials were inspected for this audit.

This is a snapshot after the integrated provider-to-assessment live-call check. It is stronger evidence than an isolated transcription or TTS request. It still does not replace the pending human microphone/speaker and conversation-quality check.
