# AI Sales Academy prototype

A local, coded practice studio for sales conversations. It brings together a learning cycle, focused objection practice, working sales documents, continuous simulated voice calls, and a shared manager playbook. The turquoise/aqua palette and existing phone layout are preserved. Use fictional business and prospect information for demonstrations.

## Open the app

Double-click **Start AI Sales Academy.command** in this folder. The app opens at **http://127.0.0.1:4317**. Keep the window opened by the launcher running while you use the app. If the app is already running, the launcher opens the existing studio.

The local copy already has its required dependencies installed. The launcher uses the Node.js runtime available in this Codex workspace, or a normal Node.js installation when available. No paid hosting or public deployment is required.

A fresh source copy requires **Node.js 22 or later** and the project's installed `node_modules`. The server uses the `ws` WebSocket package for live calls. For a developer setting up another copy, run `npm install` in this folder before `npm start` or the launcher; `package.json` and the lockfile describe the dependency. The existing local copy does not need that setup repeated.

The address works on the Mac running the app. There are no online accounts or public sharing links yet.

## A straightforward demonstration for tonight

1. Open **Practice**, choose **Agency**, **SaaS**, or **Consumer**, and review the fictional offer, buyer, and objective. A consumer preset is an information follow-up, not an unsolicited cold call.
2. Choose **Cold call** for an unexpected introduction or **Discovery call** for a scheduled conversation. Set **Buyer attitude** and **Practice difficulty**; add optional buyer background, then review the buyer brief.
3. Choose **Open call studio**, then **Check microphone & speakers**. Run the microphone and speaker checks described below, close the dialog, and choose **Call buyer**. Allow microphone access when prompted. The AI buyer answers with native Google audio.
4. Speak naturally. The microphone stays open, Google detects turns automatically, and you can interrupt the buyer. There is no Record/Finish/Send step for each spoken reply.
5. After at least two meaningful learner replies, choose **Hang up & review**. The app saves completed conversation turns and requests transcript-supported feedback.
6. In the review screen, select a **Coaching** excerpt to highlight its exact transcript turn. Open **Objections** to connect a buyer concern, your response, and coaching. Open the focused lesson or next challenge when time allows.
7. Show one focused exercise in **Objections**, one generated working document in **Toolkit**, and one playbook-guided assignment in **Manager** if those are useful to the audience.

Each live call is capped at **five minutes**. Text practice remains available if the device, connection, model, or free quota is unavailable. Test the actual microphone and speakers before demonstrating live voice.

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

## The learning cycle

The baseline gathers evidence across opening, discovery, objection handling, and a clear next step. It leads to a provisional skill profile, a targeted original draft lesson, a different practice situation, an unfamiliar-buyer reassessment, and mixed review. Later stages can show a challenge brief instead of repeating the same lesson.

History saves completed feedback and unfinished conversations on this Mac. Practice counts and skill signals come from saved live sessions. The app does not invent revenue results or numeric competence grades. Unsent text replies can survive movement between views within the current browser session; they are not promised to survive a reload.

The **sample walkthrough** is a fixed, clearly labeled illustration. It needs no API key, is not live AI, and never counts as the learner's personal progress.

## Objection Lab

Choose **Price**, **Timing**, **Existing provider**, or **Trust**, or enter a concern of your own. Review the offer, fictional buyer, and useful next step. Choose the buyer attitude, practice difficulty, and optional background. Select **Simulate this as a live call** if desired, start the exercise, then choose **Call buyer** in the call studio. **Check microphone & speakers** is available there too.

The buyer begins with the selected objection. Respond to the concern, ask a clarifying question, and continue for at least two learner replies before requesting feedback. An objection exercise starts in the middle of a conversation, so an opening may legitimately be unobserved. Respectful disagreement or a buyer declining is not automatically poor performance.

## Sales Toolkit

Choose a tool and add your offer, buyer, and goal:

- **SOP builder:** turn the current process and context into a repeatable working sales process.
- **Script improver:** supply an existing script and receive a revised working draft.
- **Call preparation:** build a call plan from the information you supply. The app does not independently research the prospect or invent missing prospect facts.

Generated material appears beside or below the form. Open **Edit before using or exporting** to revise it, then **Save edits**. **Copy document** and **Download document** use the editable text; downloads are plain-text `.txt` files. Saved drafts can be reopened from the toolkit's history.

Review facts, claims, company policy, and suitability before using a generated draft with customers. These documents are working materials, not validated expert training.

## Manager workspace

This is **one shared local workspace**, not separate manager and learner accounts. Anyone using this Mac's app can see its playbook, assignments, and practice history.

Save a workspace name, an original or permissioned draft playbook, and observable coaching guidance. New practice sessions use the saved guidance; existing sessions keep the context they started with.

Create an assignment with a title, one of the four focus skills, an offer, a fictional buyer, an objective, and the buyer attitude, difficulty, and optional background. Start it from the saved assignment card. Completion is connected to a saved practice session that receives valid feedback. Editing an assignment changes the saved assignment; it does not rewrite an earlier call's transcript.

The summary counts real saved assignments, linked completions, and completed practice calls. It is not an enterprise permissions system, employee ranking, or employment-decision tool.

## Live simulated calls

The primary voice experience is a continuous browser call. Set the call type, choose **Open call studio**, and then **Call buyer**. Allow microphone access and use headphones to reduce speaker audio entering the microphone.

Speak normally and pause for the buyer. Google handles turn detection; speaking while the buyer is talking interrupts its response. **Mute microphone** temporarily stops your input. **Hang up & review** ends the call and requests assessment when there are at least two usable learner replies. There are no per-turn recording or Send controls in this mode.

Calls stop after **five minutes**. Completed transcript turns remain saved if the call ends or disconnects; review the saved conversation before reconnecting or assessing it. The call studio supports cold-call and scheduled discovery-call contexts. It simulates a buyer inside the app and does not dial real prospects.

Native audio and both sides' transcriptions pass through a local server connection to Google. The permanent API key stays on the local server. **Raw call audio is not persisted by this app**; completed text turns are saved for feedback and progress. Google's free-tier inputs and outputs may be used to improve its products. Use fictional practice content, not confidential customer information.

Written coaching remains available after a call, and **Hear coaching feedback** offers separate spoken playback. Text practice is also available. The older record/transcribe/review/send controls are hidden from the primary call experience.

### What has been checked

An isolated end-to-end Google Live test passed with a native-audio greeting, two streamed fictional spoken learner replies, learner and buyer transcriptions, hangup, saved conversation turns, real AI assessment, and selection of the next targeted-practice stage. That test used two learner turns and three buyer turns, and did not alter the main learner profile. That was the earlier provider verification baseline. Automated checks also cover the new buyer settings, device-check lifecycle, and linked review behavior; consult the current test run for the latest suite result.

This establishes a working provider-to-assessment prototype path. The user's actual microphone, speakers, browser permissions, and conversational timing on the presentation device **still need a human device check**; that check was deferred by the user. Do not describe microphone hardware or real-user interruption quality as already verified.

Real API checks also returned working SOP, script-improvement, and call-preparation documents. SOP editing, saving, copying, and downloading were checked. Model quotas and account availability still apply; the app does not start a paid fallback automatically.

## AI connection and cost

Open **Connection settings** and paste your own Google AI Studio key into the password field if a key is not already configured. The key is sent to the local server and stored privately on this computer. It is not put in browser storage, page source, call history, or the distributable source files. The connection settings can test or remove the saved key.

Use Google's free tier and do not enable paid billing for this demonstration. Account and model quotas determine availability. An error stops the request and explains what happened; it must not create a pretend AI answer or silently switch to a paid provider. There is no paid hosting or new purchase required to open this local app.

For development, `GEMINI_API_KEY` can supply a server-side key and `GEMINI_MODEL` can select an allowed model. The default recommendation is `gemini-flash-lite-latest`; there is no automatic model fallback. An alias may change its underlying model over time. The continuous call uses a separately available Google Live model; coaching playback uses a TTS model. Their free quotas and availability can differ from text generation. Live calls have a five-minute cap and the app also enforces local usage limits.

## What stays on this Mac

The private `.local-data` directory stores sessions, assessments, progression, working drafts, workspace guidance, assignments, and the locally saved key. Raw microphone and buyer audio are not saved there. The server only listens on the local loopback address and is not intended for public internet exposure.

**Clear local practice history** removes calls and the learner profile, and resets assignment completion links. It preserves the saved playbook, assignments, working documents, API key, and usage count. Remove the saved key separately through connection settings.

Lessons and rubrics are original draft prototype content. A qualified sales practitioner has not reviewed or validated them. AI feedback is formative practice evidence, not a certification, proof of lasting job competence, or a prediction of higher revenue. The app does not process payments or make employment decisions.

## Development checks

After dependencies are installed, run `npm test` (or `node --test tests/*.test.mjs`) from this folder. The automated suite uses fixtures and simulated provider responses rather than spending API credits. The separate live Google checks described above exercised the actual provider. A human check of the presentation device's microphone and speakers is still pending.

Official references:

- [Google API keys](https://ai.google.dev/gemini-api/docs/api-key)
- [Google API pricing](https://ai.google.dev/gemini-api/docs/pricing)
- [Google API rate limits](https://ai.google.dev/gemini-api/docs/rate-limits)
- [Google API terms](https://ai.google.dev/gemini-api/terms)
