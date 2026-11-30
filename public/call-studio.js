(function installCallStudio() {
  'use strict';
  const core = window.AcademyCore;
  const words = () => core?.trackWords?.(core.getState().session?.market) || { partner: 'AI buyer', short: 'buyer', dial: 'Call the buyer' };
  const el = id => document.getElementById(id);
  let enabled = false;
  let reviewAfterHangup = false;
  let shownSession = null;
  let callState = { active: false, state: 'idle' };
  let startingReplies = 0;
  const learnerTurns = new Set();
  const audioDialog = el('audio-dialog');
  const devices = window.AcademyDeviceCheck.create({
    container: el('device-check'),
    getContext: () => ({ view: core.getState().view, sessionId: core.getState().session?.id, dialogOpen: audioDialog.open })
  });
  function closeAudioSetup() { devices.stop(); if (audioDialog.open) audioDialog.close(); }
  const call = window.AcademyLiveCall.create({
    request: (path, body) => core.api(path, { method: 'POST', body }),
    getContext: () => ({ sessionId: core.getState().session?.id, view: core.getState().view }),
    onStatus: next => {
      callState = next;
      el('live-call-status').textContent = next.label;
      const seconds = next.elapsedSeconds || next.seconds || 0;
      el('live-call-timer').textContent = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
      el('call-studio').dataset.state = next.state;
      el('dial-call').hidden = next.active;
      el('dial-call').disabled = !call.supported || Boolean(core.getState().session?.assessment);
      el('live-call-mute').disabled = !next.connected || next.state === 'ending';
      el('live-call-mute').textContent = next.muted ? 'Unmute microphone' : 'Mute microphone';
      el('hangup-call').disabled = !next.active || next.state === 'ending';
      el('voice-mode-toggle').disabled = next.active;
      el('open-audio-check').disabled = next.active;
      core.renderCallState();
    },
    onTranscript: turn => {
      if (core.getState().view !== 'session') return;
      el('live-call-caption').textContent = `${turn.role === 'learner' ? 'You' : words().partner.replace(/^AI /, '').replace(/^./, (c) => c.toUpperCase())}: ${turn.text}`;
      if (turn.role === 'learner' && turn.final) learnerTurns.add(turn.turnId);
      el('call-turn-count').textContent = String(startingReplies + learnerTurns.size).padStart(2, '0');
    },
    onError: error => { core.fieldError('#live-call-error', error.message); },
    onEnded: async ({ sessionId, reason }) => {
      try {
        const result = await core.api(`/api/sessions/${encodeURIComponent(sessionId)}`);
        if (core.getState().session?.id !== sessionId) return;
        core.updateEnvelope(result);
        if (core.getState().view === 'session') core.renderSession();
        const enough = result.session.transcript.filter(turn => turn.role === 'learner').length >= 2;
        if (reviewAfterHangup && enough && reason !== 'error' && core.getState().view === 'session') await core.assessSession();
        else if (reviewAfterHangup && !enough) core.notice(`The call is saved. Have at least two spoken exchanges before requesting coaching. You can call this ${words().short} again.`);
      } catch (error) { core.notice(`Your call has ended. ${error.message}`, true); }
      finally { reviewAfterHangup = false; }
    }
  });
  function show(value) {
    enabled = Boolean(value);
    const session = core.getState().session;
    const visible = enabled && session?.mode === 'live' && !session.assessment;
    document.body.dataset.liveStudio = String(Boolean(visible));
    el('call-studio').hidden = !visible;
    el('transcript').hidden = Boolean(visible);
    document.querySelector('.compose-area').hidden = visible || session?.mode === 'walkthrough' || Boolean(session?.assessment);
    const enough = (session?.transcript || []).filter(turn => turn.role === 'learner').length >= 2;
    el('end-session').hidden = Boolean(visible && (callState.active || !enough));
    if (!visible || !session) return;
    const name = session.persona?.name || session.buyerName || `Your ${words().short}`;
    el('live-buyer-name').textContent = name;
    el('live-buyer-initial').textContent = name[0] || 'B';
    el('live-call-kind').textContent = session.exercise === 'objection' ? 'LIVE OBJECTION PRACTICE' : ({ discovery: 'SIMULATED DISCOVERY CALL', floor: 'SIMULATED SALES-FLOOR CONVERSATION', checkout: 'SIMULATED CHECKOUT CONVERSATION', service: 'SIMULATED SERVICE CONVERSATION', job: 'SIMULATED JOB INTERVIEW', internship: 'SIMULATED INTERNSHIP INTERVIEW', program: 'SIMULATED PROGRAM INTERVIEW', qa: 'SIMULATED PRESENTATION Q&A' }[session.callType] || 'SIMULATED COLD CALL');
    const lineLabel = document.querySelector('.call-line-label'); if (lineLabel) lineLabel.textContent = `${words().partner} · practice line`;
    if (shownSession !== session.id) {
      shownSession = session.id; learnerTurns.clear();
      el('live-call-caption').textContent = `${words().dial} and speak naturally. Pause for their answer, or interrupt to respond.`;
      el('live-call-status').textContent = 'Ready when you are.';
      el('live-call-timer').textContent = '00:00';
      core.fieldError('#live-call-error', '');
    }
    el('dial-call').disabled = !call.supported;
    if (!call.supported) core.fieldError('#live-call-error', core.getState().hosted ? 'This browser cannot capture live microphone audio. Open this demo in a current version of Chrome or Safari.' : 'This browser cannot capture live microphone audio. Open this local app in Chrome or Safari on this Mac.');
    el('session-title').textContent = session.scenarioTitle || (session.exercise === 'objection' ? 'Objection practice' : words().title || 'Practice call');
    el('session-subtitle').textContent = `Speak with the simulated ${words().short}. When you finish, review the transcript and coaching.`;
  }
  el('dial-call').addEventListener('click', async () => {
    const session = core.getState().session;
    if (!session || session.assessment || callState.active) return;
    core.fieldError('#live-call-error', ''); closeAudioSetup(); core.stopListening(); window.speechSynthesis?.cancel();
    learnerTurns.clear(); startingReplies = session.transcript.filter(turn => turn.role === 'learner').length;
    try { await call.start(session.id, { voice: 'Kore', ...devices.getSelection() }); } catch (error) { core.fieldError('#live-call-error', error.message); }
  });
  el('open-audio-check').addEventListener('click', () => {
    if (callState.active) return;
    audioDialog.showModal(); devices.refreshDevices();
  });
  el('close-audio-check').addEventListener('click', closeAudioSetup);
  audioDialog.addEventListener('close', () => devices.stop());
  el('live-call-mute').addEventListener('click', () => call.mute());
  el('hangup-call').addEventListener('click', () => { reviewAfterHangup = true; call.hangup(); });
  window.AcademyCallStudio = Object.freeze({
    show,
    leave: () => { closeAudioSetup(); reviewAfterHangup = false; if (callState.active) call.hangup(); },
    active: () => Boolean(callState.active),
    state: () => callState,
    getCallState: () => enabled && core.getState().session?.mode === 'live' && !core.getState().session?.assessment ? { label: callState.active ? callState.label : 'Ready to call', detail: callState.active ? `Speak naturally. The ${words().short} responds when you pause.` : `Start a simulated call with your ${words().partner}.` } : null
  });
})();
