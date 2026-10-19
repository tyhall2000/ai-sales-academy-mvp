# Prototype verification — 19 October 2026

## Confirmed

- 70 automated tests passed after buyer briefs, device checks, and connected call review were integrated. Tests isolate saved data and mock provider responses. The final assessor wording change also passed all 15 learning tests.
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

Google may return quota or high-demand errors. Saved work is preserved; the app does not automatically switch models, enable billing or retry. Each live call is limited to five minutes. The local safety limit is 60 provider requests per day; a live connection reserves one request and feedback uses another. Google also enforces its own quotas.

## Product scope

The application runs privately at http://127.0.0.1:4317 on this Mac. It has one shared workspace, a small original lesson library and four core skill observations. Read FEATURE COVERAGE.md for the distinction between implemented demo features and the broader Academy vision. Prepared history examples are fictional test conversations, not evidence of the user's sales ability. No real prospects are dialed.

Official implementation references: https://ai.google.dev/gemini-api/docs/live-api/get-started-websocket and https://ai.google.dev/gemini-api/docs/live-api/capabilities . Google lists the selected Live API in its free tier: https://ai.google.dev/gemini-api/docs/pricing . Actual quota/account availability governs each request.
