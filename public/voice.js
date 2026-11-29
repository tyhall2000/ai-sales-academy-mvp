(function installAcademyVoice(global) {
  'use strict';

  const MAX_RECORDING_MS = 60000;
  const MAX_AUDIO_BYTES = 5 * 1024 * 1024;
  const FORMATS = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];

  function create({ request, getContext = () => ({}), onTranscript = () => {}, onStatus = () => {}, onError = () => {} }) {
    if (typeof request !== 'function') throw new Error('Voice needs a private app request callback.');
    let recorder = null;
    let stream = null;
    let timer = null;
    let hardStop = null;
    let startedAt = 0;
    let recordVersion = 0;
    let playVersion = 0;
    let audio = null;
    let audioUrl = null;
    let lastAudio = null;
    let destroyed = false;
    let current = { state: 'idle', label: 'Ready for voice practice', recording: false, busy: false };
    const cache = new Map();
    const contextKey = value => JSON.stringify(value || {});
    const isCurrent = captured => !destroyed && contextKey(getContext()) === contextKey(captured);

    function update(state, label, extra = {}) {
      if (destroyed) return;
      current = { state, label, recording: state === 'recording', busy: ['permission', 'transcribing', 'synthesizing'].includes(state), ...extra };
      onStatus({ ...current });
    }
    function report(error) {
      const safe = error instanceof Error ? error : new Error('Voice could not complete this request. You can continue with text.');
      update('error', safe.message);
      onError(safe);
    }
    function releaseMic() {
      clearInterval(timer); clearTimeout(hardStop);
      timer = null; hardStop = null;
      if (stream) stream.getTracks().forEach(track => track.stop());
      stream = null;
    }
    function stopPlayback() {
      playVersion += 1;
      if (audio) { audio.pause(); audio.onended = null; audio.onerror = null; }
      audio = null;
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      audioUrl = null;
    }
    function cancelRecording() {
      recordVersion += 1;
      const active = recorder;
      recorder = null;
      if (active) {
        active.ondataavailable = null; active.onstop = null; active.onerror = null;
        if (active.state !== 'inactive') { try { active.stop(); } catch {} }
      }
      releaseMic();
      if (!destroyed) update('idle', 'Recording cancelled. Nothing was sent.');
    }
    async function startRecording() {
      if (destroyed || current.busy || recorder?.state === 'recording') return false;
      if (!global.isSecureContext || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        report(new Error('Microphone recording is unavailable here. Open the local app in a current Chrome or Safari browser, or type your reply.'));
        return false;
      }
      stopPlayback();
      const version = ++recordVersion;
      const context = getContext();
      update('permission', 'Allow microphone access when your browser asks.');
      let capturedStream;
      try {
        capturedStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        if (destroyed || version !== recordVersion || !isCurrent(context)) { capturedStream.getTracks().forEach(track => track.stop()); return false; }
        stream = capturedStream;
        const mimeType = FORMATS.find(type => MediaRecorder.isTypeSupported?.(type));
        recorder = new MediaRecorder(stream, mimeType ? { mimeType, audioBitsPerSecond: 64000 } : undefined);
        const activeRecorder = recorder;
        const chunks = []; let size = 0;
        activeRecorder.ondataavailable = event => {
          if (!event.data?.size || version !== recordVersion) return;
          chunks.push(event.data); size += event.data.size;
          if (size > MAX_AUDIO_BYTES) { cancelRecording(); report(new Error('The recording became too large. Try a shorter reply.')); }
        };
        activeRecorder.onerror = () => { if (version === recordVersion) { cancelRecording(); report(new Error('The microphone stopped unexpectedly. Please record your reply again.')); } };
        activeRecorder.onstop = async () => {
          releaseMic();
          if (recorder === activeRecorder) recorder = null;
          if (version !== recordVersion || !isCurrent(context)) return;
          const durationMs = Math.min(Date.now() - startedAt, MAX_RECORDING_MS);
          if (durationMs < 500 || !chunks.length) { report(new Error('That recording was too short. Speak for at least one second and try again.')); return; }
          const recording = new Blob(chunks, { type: activeRecorder.mimeType || mimeType || 'audio/webm' });
          update('transcribing', 'Google is transcribing your reply. Review the words before sending.');
          try {
            const audioBase64 = await blobToBase64(recording);
            if (version !== recordVersion || !isCurrent(context)) return;
            const result = await request('/api/voice/transcribe', { audioBase64, mimeType: recording.type, durationMs, ...(context?.sessionId ? { sessionId: context.sessionId } : {}) });
            if (version !== recordVersion || !isCurrent(context)) return;
            if (!result || typeof result.text !== 'string' || !result.text.trim()) throw new Error('No clear transcript came back. Please record again.');
            onTranscript({ ...result, reviewRequired: true, context });
            update('ready', result.unclear ? 'Some words were unclear. Correct the transcript, then send it.' : 'Transcript ready. Review it, then send your reply.', { reviewRequired: true, unclear: Boolean(result.unclear) });
          } catch (error) { if (version === recordVersion && isCurrent(context)) report(error); }
        };
        startedAt = Date.now();
        activeRecorder.start(250);
        update('recording', 'Recording your reply · click Finish to transcribe.', { seconds: 0 });
        timer = setInterval(() => {
          if (version !== recordVersion || !isCurrent(context)) { cancelRecording(); return; }
          update('recording', 'Recording your reply · click Finish to transcribe.', { seconds: Math.floor((Date.now() - startedAt) / 1000) });
        }, 500);
        hardStop = setTimeout(stopRecording, MAX_RECORDING_MS);
        return true;
      } catch (error) {
        if (capturedStream) capturedStream.getTracks().forEach(track => track.stop());
        releaseMic();
        if (version !== recordVersion || !isCurrent(context)) return false;
        const message = error?.name === 'NotAllowedError' ? 'Microphone permission was not granted. Allow microphone access in this browser to speak, or type your reply.' : error?.name === 'NotFoundError' ? 'No microphone was found. Connect a microphone or type your reply.' : 'The microphone could not start. Check that another app is not using it, or type your reply.';
        report(new Error(message));
        return false;
      }
    }
    function stopRecording() {
      clearInterval(timer); clearTimeout(hardStop);
      if (!recorder || recorder.state !== 'recording') return false;
      update('transcribing', 'Finishing your recording…');
      recorder.stop();
      return true;
    }
    function blobToBase64(blob) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Your recording could not be read. Please try again.'));
        reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
        reader.readAsDataURL(blob);
      });
    }
    async function playStored(data, context, version) {
      if (version !== playVersion || !isCurrent(context)) return false;
      const bytes = Uint8Array.from(atob(data.audioBase64), char => char.charCodeAt(0));
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      audioUrl = URL.createObjectURL(new Blob([bytes], { type: data.mimeType }));
      const player = new Audio(audioUrl);
      audio = player;
      player.onended = () => { if (version === playVersion && isCurrent(context)) update('ready', 'Your turn. Record a reply, or type below.'); };
      player.onerror = () => { if (version === playVersion && isCurrent(context)) report(new Error('The generated audio could not play. You can continue with the visible transcript.')); };
      try {
        await player.play();
        if (version !== playVersion || !isCurrent(context)) { player.pause(); return false; }
        update('playing', 'AI voice is speaking. You can stop it at any time.', { canReplay: true });
        return true;
      } catch (error) {
        if (version === playVersion && isCurrent(context)) update('ready', 'Audio is ready. Click Play voice to start playback.', { canReplay: true, playbackBlocked: true });
        return false;
      }
    }
    async function speak(text, { voice = 'Kore', model } = {}) {
      if (destroyed) return false;
      if (recorder || current.state === 'permission' || current.state === 'transcribing') { onError(new Error('Finish or cancel your recording before playing the AI voice.')); return false; }
      stopPlayback();
      const version = playVersion;
      const context = getContext();
      const cacheKey = JSON.stringify({ text, voice, model, sessionId: context?.sessionId });
      update('synthesizing', 'Generating Google AI voice…');
      try {
        let result = cache.get(cacheKey);
        if (!result) {
          result = await request('/api/voice/speak', { text, voice, ...(model ? { model } : {}), ...(context?.sessionId ? { sessionId: context.sessionId } : {}) });
          if (typeof result?.audioBase64 !== 'string' || result.mimeType !== 'audio/wav') throw new Error('Google did not return playable audio. Continue with the visible transcript.');
          cache.set(cacheKey, result);
          if (cache.size > 8) cache.delete(cache.keys().next().value);
        }
        if (version !== playVersion || !isCurrent(context)) return false;
        lastAudio = { data: result, context };
        return await playStored(result, context, version);
      } catch (error) { if (version === playVersion && isCurrent(context)) report(error); return false; }
    }
    async function playLast() {
      if (!lastAudio || !isCurrent(lastAudio.context) || recorder || current.state === 'permission' || current.state === 'transcribing') return false;
      stopPlayback();
      return playStored(lastAudio.data, lastAudio.context, playVersion);
    }
    function stop() {
      cancelRecording(); stopPlayback();
      if (!destroyed) update('idle', 'Voice stopped. You can continue with text or record another reply.');
    }
    function destroy() {
      stop(); destroyed = true; cache.clear(); lastAudio = null; global.removeEventListener('pagehide', stop);
    }
    global.addEventListener('pagehide', stop);
    return Object.freeze({ startRecording, stopRecording, cancelRecording, speak, playLast, stop, destroy, getState: () => ({ ...current }), supported: Boolean(global.isSecureContext && navigator.mediaDevices?.getUserMedia && global.MediaRecorder) });
  }
  global.AcademyVoice = Object.freeze({ create });
})(window);
