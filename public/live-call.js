(function installLiveCall(global) {
  'use strict';
  const INPUT_RATE = 16000;
  const OUTPUT_RATE = 24000;

  function create({ request, getContext = () => ({}), onStatus = () => {}, onTranscript = () => {}, onError = () => {}, onEnded = () => {} }) {
    if (typeof request !== 'function') throw new Error('A private app request callback is required.');
    let version = 0;
    let call = null;
    let audioContext = null;
    let stream = null;
    let source = null;
    let processor = null;
    let silent = null;
    let socket = null;
    let timer = null;
    let contextTimer = null;
    let endingTimer = null;
    let connectTimer = null;
    let nextPlayAt = 0;
    let muted = false;
    let destroyed = false;
    let readyResolve = null;
    let readyReject = null;
    let current = { state: 'idle', label: 'Ready for a live call', connected: false, active: false, muted: false, elapsedSeconds: 0, seconds: 0 };
    const playing = new Set();
    const contextKey = value => JSON.stringify(value || {});
    const isCurrent = (id, captured) => !destroyed && id === version && call && contextKey(getContext()) === contextKey(captured);

    function status(state, label, extra = {}) {
      if (destroyed) return;
      const { session, ...stateExtra } = extra;
      current = { ...current, state, label, muted, active: Boolean(call), ...stateExtra };
      current.seconds = current.elapsedSeconds;
      onStatus({ ...current, ...(session ? { session } : {}) });
    }
    function clearPlayback() {
      for (const item of playing) { item.onended = null; try { item.stop(); } catch {} }
      playing.clear(); nextPlayAt = 0;
    }
    function cleanup() {
      clearInterval(timer); clearInterval(contextTimer); clearTimeout(endingTimer); clearTimeout(connectTimer);
      timer = null; contextTimer = null; endingTimer = null; connectTimer = null;
      clearPlayback();
      if (processor) { if (processor.port) processor.port.onmessage = null; processor.onaudioprocess = null; try { processor.disconnect(); } catch {} }
      if (source) { try { source.disconnect(); } catch {} }
      if (silent) { try { silent.disconnect(); } catch {} }
      processor = null; source = null; silent = null;
      if (stream) stream.getTracks().forEach(track => track.stop());
      stream = null;
      if (audioContext) { const closing = audioContext.close?.(); closing?.catch?.(() => {}); }
      audioContext = null;
      if (socket) {
        socket.onopen = null; socket.onmessage = null; socket.onerror = null; socket.onclose = null;
        try { socket.close(1000, 'Call finished'); } catch {}
      }
      socket = null;
    }
    function finish({ session, reason = 'hangup', error } = {}) {
      if (!call) return;
      const finished = call;
      call = null; version++;
      if (readyReject) readyReject(error || new Error('The call ended before connecting.'));
      readyResolve = null; readyReject = null;
      cleanup();
      status(error ? 'error' : 'ended', error ? error.message : 'Call ended. Your conversation is saved for review.', { connected: false, active: false, sessionId: finished.sessionId });
      if (error) onError(error);
      onEnded({ session, sessionId: finished.sessionId, reason });
    }
    function send(message) {
      if (!socket || socket.readyState !== 1) return false;
      if (socket.bufferedAmount > 1024 * 1024) {
        finish({ reason: 'connection-slow', error: new Error('The connection is too slow for a live call. Try again on a stable connection.') });
        return false;
      }
      socket.send(JSON.stringify(message));
      return true;
    }
    function pcmBase64(buffer) {
      const bytes = new Uint8Array(buffer); let binary = '';
      for (let i = 0; i < bytes.length; i += 4096) binary += String.fromCharCode(...bytes.subarray(i, i + 4096));
      return btoa(binary);
    }
    function sendPcm(buffer, id, captured) {
      if (!isCurrent(id, captured) || muted || !current.connected || current.state === 'ending') return;
      send({ type: 'audio', data: pcmBase64(buffer), mimeType: 'audio/pcm;rate=16000' });
    }
    async function setupCapture(id, captured) {
      source = audioContext.createMediaStreamSource(stream);
      silent = audioContext.createGain(); silent.gain.value = 0;
      if (audioContext.audioWorklet && global.AudioWorkletNode) {
        try {
          await audioContext.audioWorklet.addModule('/live-audio-worklet.js');
          if (!isCurrent(id, captured)) return;
          processor = new AudioWorkletNode(audioContext, 'academy-pcm-capture');
          processor.port.onmessage = event => { if (event.data?.type === 'pcm') sendPcm(event.data.buffer, id, captured); };
        } catch (error) {
          if (!isCurrent(id, captured)) return;
          // Older embedded browsers can still stream real PCM through Web Audio.
          processor = null;
        }
      }
      if (!processor) {
        if (!audioContext.createScriptProcessor) throw new Error('This browser cannot capture live audio. Open this app in a current Chrome or Safari browser.');
        processor = audioContext.createScriptProcessor(2048, 1, 1);
        let pending = new Float32Array(0); let position = 0; let samples = [];
        const ratio = audioContext.sampleRate / INPUT_RATE;
        processor.onaudioprocess = event => {
          event.outputBuffer.getChannelData(0).fill(0);
          const input = event.inputBuffer.getChannelData(0);
          const combined = new Float32Array(pending.length + input.length); combined.set(pending); combined.set(input, pending.length);
          while (position + 1 < combined.length) {
            const index = Math.floor(position); const fraction = position - index;
            samples.push(Math.max(-1, Math.min(1, combined[index] + (combined[index + 1] - combined[index]) * fraction)));
            position += ratio;
            if (samples.length === 1600) {
              const pcm = new ArrayBuffer(3200); const view = new DataView(pcm);
              for (let i = 0; i < samples.length; i++) view.setInt16(i * 2, samples[i] < 0 ? samples[i] * 32768 : samples[i] * 32767, true);
              sendPcm(pcm, id, captured); samples = [];
            }
          }
          const consumed = Math.min(Math.floor(position), Math.max(0, combined.length - 1));
          pending = combined.slice(consumed); position -= consumed;
        };
      }
      if (!isCurrent(id, captured)) return;
      source.connect(processor); processor.connect(silent); silent.connect(audioContext.destination);
    }
    function playAudio(data, mimeType, id, captured) {
      if (!isCurrent(id, captured) || !audioContext || current.state === 'ending') return;
      if (typeof data !== 'string' || data.length > 2 * 1024 * 1024 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data) || !/^audio\/(pcm|l16)(;|$)/i.test(mimeType || 'audio/pcm')) throw new Error('The live service returned unreadable audio.');
      const decoded = atob(data);
      if (!decoded.length || decoded.length % 2) throw new Error('The live service returned an unsupported audio format.');
      const rate = Number(String(mimeType || '').match(/rate=(\d+)/)?.[1] || OUTPUT_RATE);
      if (rate < 8000 || rate > 48000 || !Number.isFinite(rate)) throw new Error('The live service returned an unsupported sample rate.');
      const pcm = new DataView(Uint8Array.from(decoded, char => char.charCodeAt(0)).buffer);
      const output = audioContext.createBuffer(1, decoded.length / 2, rate);
      const samples = output.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = pcm.getInt16(i * 2, true) / 32768;
      const player = audioContext.createBufferSource(); player.buffer = output; player.connect(audioContext.destination);
      const startsAt = Math.max(audioContext.currentTime + 0.02, nextPlayAt);
      if (startsAt - audioContext.currentTime > 30) throw new Error('The live audio queue grew too long. Please reconnect the call.');
      nextPlayAt = startsAt + output.duration; playing.add(player);
      player.onended = () => {
        playing.delete(player);
        if (isCurrent(id, captured) && !playing.size && current.state !== 'ending') status(muted ? 'muted' : 'listening', muted ? 'Microphone muted. The buyer can still speak.' : 'Your turn. Speak naturally; no Send button is needed.');
      };
      player.start(startsAt);
      status('speaking', 'AI buyer is speaking. You can interrupt naturally.');
    }
    async function start(sessionId, options = {}) {
      if (destroyed || call) return false;
      if (!sessionId) throw new Error('Start a practice session before opening a live call.');
      if (!global.isSecureContext || !navigator.mediaDevices?.getUserMedia || !(global.AudioContext || global.webkitAudioContext) || !global.WebSocket) {
        const error = new Error('Live audio is unavailable here. Open the local app in a current Chrome or Safari browser.');
        onError(error); status('error', error.message); return false;
      }
      const id = ++version; const captured = getContext(); muted = false;
      call = { sessionId, startedAt: null, maxSeconds: 300 };
      contextTimer = setInterval(() => { if (id === version && call && !isCurrent(id, captured)) hangup(); }, 500);
      status('permission', 'Allow microphone access to start your simulated phone call.', { connected: false, elapsedSeconds: 0, sessionId });
      try {
        // Create and resume synchronously from the user's click to unlock audio.
        const Context = global.AudioContext || global.webkitAudioContext;
        audioContext = new Context({ latencyHint: 'interactive' });
        const resumed = audioContext.resume();
        resumed?.catch?.(() => {});
        if (options.outputDeviceId) {
          if (typeof audioContext.setSinkId !== 'function') throw new Error('This browser uses your system speaker. Choose System default speaker before calling.');
          await audioContext.setSinkId(options.outputDeviceId);
          if (!isCurrent(id, captured)) { if (id === version && call) finish({ reason: 'cancelled' }); return false; }
        }
        const capturedStream = await navigator.mediaDevices.getUserMedia({ audio: { ...(options.inputDeviceId ? { deviceId: { exact: options.inputDeviceId } } : {}), echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
        if (!isCurrent(id, captured)) { capturedStream.getTracks().forEach(track => track.stop()); if (id === version && call) finish({ reason: 'cancelled' }); return false; }
        stream = capturedStream;
        let unlockTimer;
        try { await Promise.race([resumed, new Promise((resolve, reject) => { unlockTimer = setTimeout(() => reject(new Error('Your browser paused audio. Click Start live call again to enable your microphone and speakers.')), 3000); })]); }
        finally { clearTimeout(unlockTimer); }
        if (typeof audioContext?.state === 'string' && audioContext.state !== 'running') throw new Error('Your browser paused audio. Click Start live call again to enable your microphone and speakers.');
        await setupCapture(id, captured);
        if (!isCurrent(id, captured)) { if (id === version && call) finish({ reason: 'cancelled' }); return false; }
        status('connecting', 'Connecting your live AI buyer…');
        const result = await request(`/api/sessions/${encodeURIComponent(sessionId)}/live`, { ...(options.voice ? { voice: options.voice } : {}), ...(options.model ? { model: options.model } : {}) });
        if (!isCurrent(id, captured)) { if (id === version && call) finish({ reason: 'cancelled' }); return false; }
        if (!result?.websocketPath || !result.websocketPath.startsWith('/api/live?')) throw new Error('The app did not return a valid private call connection.');
        const url = new URL(result.websocketPath, location.origin);
        if (url.origin !== location.origin) throw new Error('The live connection must stay on this local app.');
        url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
        call.maxSeconds = Math.min(Math.max(Number(result.config?.maxCallSeconds) || 300, 30), 300);
        const ready = new Promise((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
        ready.catch(() => {});
        socket = new WebSocket(url.href);
        connectTimer = setTimeout(() => { if (isCurrent(id, captured) && !current.connected) finish({ reason: 'connection-timeout', error: new Error('The live service took too long to connect. Please try again.') }); }, 25000);
        socket.onmessage = event => {
          if (!isCurrent(id, captured)) return;
          let message;
          try {
            message = JSON.parse(event.data);
            if (message.type === 'ready') {
              if (current.connected) return;
              const maxSeconds = Number(message.config?.maxCallSeconds);
              if (Number.isInteger(maxSeconds) && maxSeconds >= 30 && maxSeconds <= 300) call.maxSeconds = maxSeconds;
              clearTimeout(connectTimer); call.startedAt = Date.now();
              status('listening', 'Call connected. Speak naturally; the buyer responds when you pause.', { connected: true, ...(message.session ? { session: message.session } : {}) });
              readyResolve?.(true); readyResolve = null; readyReject = null;
              timer = setInterval(() => {
                if (!isCurrent(id, captured)) { hangup(); return; }
                const elapsedSeconds = Math.floor((Date.now() - call.startedAt) / 1000);
                if (elapsedSeconds >= call.maxSeconds) { hangup(); return; }
                status(current.state, current.label, { elapsedSeconds });
              }, 1000);
            } else if (message.type === 'audio') playAudio(message.data, message.mimeType, id, captured);
            else if (message.type === 'inputTranscript' || message.type === 'outputTranscript') {
              if (typeof message.text === 'string' && message.text.length <= 10000) onTranscript({ role: message.type === 'inputTranscript' ? 'learner' : 'buyer', text: message.text, turnId: message.turnId, final: Boolean(message.final) });
            } else if (message.type === 'interrupted') { clearPlayback(); status(muted ? 'muted' : 'listening', muted ? 'Microphone muted.' : 'You interrupted the buyer. Keep speaking.'); }
            else if (message.type === 'turnComplete') { if (!playing.size) status(muted ? 'muted' : 'listening', muted ? 'Microphone muted.' : 'Your turn. Speak naturally.'); }
            else if (message.type === 'ended') finish({ session: message.session, reason: message.reason || 'hangup' });
            else if (message.type === 'error') { const error = new Error(message.message || 'The live call could not continue. Please try again.'); error.code = message.code; finish({ error, reason: 'service-error' }); }
          } catch (error) { finish({ error: new Error(error.message || 'The live connection returned an unreadable response.'), reason: 'invalid-response' }); }
        };
        socket.onerror = () => { if (isCurrent(id, captured)) finish({ reason: 'connection-error', error: new Error('The live connection failed. Check your connection and try again.') }); };
        socket.onclose = () => { if (isCurrent(id, captured)) finish(current.state === 'ending' ? { reason: 'hangup' } : { reason: 'connection-lost', error: new Error('The live call disconnected. Your completed conversation turns remain saved.') }); };
        return await ready;
      } catch (error) {
        if (!isCurrent(id, captured)) return false;
        const message = error?.name === 'NotAllowedError' ? 'Microphone permission was not granted. Allow access in your browser to join a live call.' : error?.name === 'NotFoundError' ? 'No microphone was found. Connect one before starting a live call.' : error?.name === 'OverconstrainedError' ? 'That microphone is no longer available. Choose another microphone in Sound check and try again.' : error.message || 'The live call could not start. Please try again.';
        finish({ error: Object.assign(new Error(message), { code: error.code }), reason: 'start-error' });
        return false;
      }
    }
    function mute(value = !muted) {
      if (!call || !current.connected || current.state === 'ending') return false;
      muted = Boolean(value);
      stream?.getAudioTracks?.().forEach(track => { track.enabled = !muted; });
      if (muted) send({ type: 'audioEnd' });
      status(muted ? 'muted' : playing.size ? 'speaking' : 'listening', muted ? 'Microphone muted. The buyer can still speak.' : playing.size ? 'AI buyer is speaking. You can interrupt naturally.' : 'Microphone on. Speak naturally.');
      return muted;
    }
    function hangup() {
      if (!call) return false;
      if (current.state === 'ending') return true;
      clearPlayback();
      stream?.getTracks?.().forEach(track => track.stop());
      status('ending', 'Ending the call and saving your conversation…');
      send({ type: 'audioEnd' });
      if (send({ type: 'hangup' })) endingTimer = setTimeout(() => finish({ reason: 'hangup' }), 2500);
      else finish({ reason: 'cancelled' });
      return true;
    }
    function destroy() {
      if (call) { send({ type: 'hangup' }); finish({ reason: 'closed' }); }
      cleanup(); destroyed = true; version++;
      global.removeEventListener('pagehide', hangup);
    }
    global.addEventListener('pagehide', hangup);
    return Object.freeze({ start, mute, hangup, destroy, getState: () => ({ ...current }), supported: Boolean(global.isSecureContext && navigator.mediaDevices?.getUserMedia && (global.AudioContext || global.webkitAudioContext) && global.WebSocket) });
  }
  global.AcademyLiveCall = Object.freeze({ create });
})(window);
