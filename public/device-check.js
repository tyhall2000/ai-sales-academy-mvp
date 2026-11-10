(function installDeviceCheck(global) {
  'use strict';
  let serial = 0;
  const MAX_MIC_MS = 10000;
  const contextKey = value => JSON.stringify(value || {});
  const stopTracks = value => value?.getTracks?.().forEach(track => track.stop());
  const messageFor = error => error?.name === 'NotAllowedError' ? 'Microphone access was not allowed. Enable it in your browser and check again.' : error?.name === 'NotFoundError' ? 'No microphone was found. Connect a microphone and try again.' : error?.name === 'OverconstrainedError' ? 'That microphone is no longer available. Choose another device and check again.' : error?.message || 'The device check could not run. Please try again.';

  function create({ container, getContext = () => ({}), onChange = () => {} } = {}) {
    if (!container?.querySelector) throw new Error('A device-check container is required.');
    const prefix = `academy-device-${++serial}`;
    const Context = global.AudioContext || global.webkitAudioContext;
    const media = global.navigator?.mediaDevices;
    const micSupported = Boolean(global.isSecureContext && media?.getUserMedia && Context);
    const speakerSupported = Boolean(Context);
    const routingSupported = Boolean(Context?.prototype?.setSinkId);
    let destroyed = false; let revision = 0; let capture = null; let inputContext = null; let source = null; let analyser = null;
    let outputContext = null; let tone = null; let timeout = null; let sampleTimer = null; let watchTimer = null;
    let selectedInput = ''; let selectedOutput = ''; let mic = 'idle'; let speaker = 'idle'; let level = 0; let detected = false;
    let micMessage = micSupported ? 'Check your microphone before calling.' : 'Microphone checks require a current browser on this local app.';
    let speakerMessage = speakerSupported ? 'Play a short test tone, then confirm you heard it.' : 'Speaker checks are unavailable in this browser.';
    let devicesMessage = 'Your browser’s default devices are selected. Microphone names appear after permission.';
    let tonePlayed = false;
    container.classList.add('device-check');
    container.innerHTML = `<div class="device-check-heading"><div><p class="eyebrow">Pre-call check</p><h3>Your microphone and speaker</h3></div><span class="device-check-local">On your device</span></div>
      <p class="device-check-intro">These checks stay on this device. Nothing is sent to Google or saved.</p>
      <div class="device-check-row"><label for="${prefix}-input">Microphone</label><select id="${prefix}-input" data-device="input"><option value="">System default microphone</option></select><div class="device-check-actions"><button type="button" class="secondary" data-device="mic">Check microphone</button><meter data-device="meter" min="0" max="1" value="0" aria-label="Microphone input level">0</meter></div><p data-device="mic-status" role="status" aria-live="polite"></p></div>
      <div class="device-check-row"><label for="${prefix}-output">Speaker</label><select id="${prefix}-output" data-device="output"><option value="">System default speaker</option></select><div class="device-check-actions"><button type="button" class="secondary" data-device="tone">Play test tone</button><button type="button" class="secondary" data-device="heard" disabled>I heard it</button></div><p data-device="speaker-status" role="status" aria-live="polite"></p></div>
      <p class="device-check-note" data-device="devices-status"></p><button type="button" class="device-check-refresh" data-device="refresh">Refresh device list</button>`;
    const el = name => container.querySelector(`[data-device="${name}"]`);
    const getSelection = () => ({ inputDeviceId: selectedInput, outputDeviceId: selectedOutput });
    const getState = () => ({ mic, speaker, level, inputDetected: detected, speakerConfirmed: speaker === 'heard', micSupported, speakerSupported, routingSupported, ...getSelection() });
    function notify() { if (!destroyed) onChange(getState()); }
    function render() {
      if (destroyed) return;
      el('mic').disabled = !micSupported;
      el('mic').textContent = mic === 'permission' || mic === 'checking' ? 'Stop check' : 'Check microphone';
      el('mic-status').textContent = micMessage;
      el('mic-status').dataset.state = mic;
      el('meter').value = level;
      el('meter').textContent = `${Math.round(level * 100)}%`;
      el('tone').disabled = !speakerSupported || speaker === 'playing';
      el('tone').textContent = speaker === 'playing' ? 'Playing tone…' : 'Play test tone';
      el('heard').disabled = !tonePlayed || speaker === 'heard' || speaker === 'error';
      el('heard').textContent = speaker === 'heard' ? 'Sound confirmed' : 'I heard it';
      el('speaker-status').textContent = speakerMessage;
      el('speaker-status').dataset.state = speaker;
      el('output').disabled = !routingSupported;
      el('devices-status').textContent = `${devicesMessage}${routingSupported ? '' : ' This browser uses your system speaker. Change the output in your device’s sound settings.'}`;
    }
    function closeContext(value) { try { value?.close?.()?.catch?.(() => {}); } catch {} }
    function releaseMic() {
      clearTimeout(timeout); clearInterval(sampleTimer); timeout = null; sampleTimer = null;
      try { source?.disconnect(); } catch {} source = null; analyser = null;
      stopTracks(capture); capture = null; closeContext(inputContext); inputContext = null; level = 0;
    }
    function releaseTone() {
      if (tone) { tone.onended = null; try { tone.stop(); } catch {} }
      tone = null; closeContext(outputContext); outputContext = null;
    }
    function finishMic() {
      releaseMic();
      if (mic === 'checking' || mic === 'permission') {
        mic = detected ? 'detected' : 'quiet';
        micMessage = detected ? 'Input detected. Your microphone responded to sound.' : 'No input detected yet. Speak near the microphone, check mute, and try again.';
      }
    }
    function stop() {
      revision++;
      finishMic(); releaseTone(); clearInterval(watchTimer); watchTimer = null;
      if (speaker === 'playing') { speaker = 'idle'; speakerMessage = 'Speaker check stopped. Play the tone again to confirm sound.'; tonePlayed = false; }
      render(); notify();
    }
    function watch(captured) {
      clearInterval(watchTimer);
      watchTimer = setInterval(() => { if (contextKey(getContext()) !== contextKey(captured)) stop(); }, 400);
    }
    function fillDevices(select, devices, kind, currentId) {
      const fallback = document.createElement('option'); fallback.value = ''; fallback.textContent = kind === 'audioinput' ? 'System default microphone' : 'System default speaker';
      select.replaceChildren(fallback);
      let count = 0;
      for (const device of devices.filter(item => item.kind === kind && item.deviceId && item.deviceId !== 'default' && item.deviceId !== 'communications')) {
        const option = document.createElement('option'); option.value = device.deviceId; option.textContent = device.label || `${kind === 'audioinput' ? 'Microphone' : 'Speaker'} ${++count}`; select.append(option);
      }
      const available = [...select.options].some(option => option.value === currentId);
      select.value = available ? currentId : '';
      return available ? currentId : '';
    }
    async function refreshDevices() {
      if (!media?.enumerateDevices) { devicesMessage = 'This browser does not expose a device list. It will use your system defaults.'; render(); return []; }
      try {
        const devices = await media.enumerateDevices();
        if (destroyed) return [];
        const nextInput = fillDevices(el('input'), devices, 'audioinput', selectedInput);
        const nextOutput = routingSupported ? fillDevices(el('output'), devices, 'audiooutput', selectedOutput) : '';
        if (nextInput !== selectedInput || nextOutput !== selectedOutput) {
          stop();
          if (nextInput !== selectedInput) { mic = 'idle'; detected = false; micMessage = 'The previous microphone is unavailable. Check the selected microphone.'; }
          if (nextOutput !== selectedOutput) { speaker = 'idle'; tonePlayed = false; speakerMessage = 'The previous speaker is unavailable. Check your system default speaker.'; }
          selectedInput = nextInput; selectedOutput = nextOutput;
        }
        devicesMessage = devices.some(device => device.label) ? 'Choose the devices you will use for your call.' : 'Device names appear after microphone permission. The default devices work without a selection.';
        render(); notify(); return devices;
      } catch { devicesMessage = 'The device list could not be read. Your system default devices remain available.'; render(); return []; }
    }
    async function checkMic() {
      if (!micSupported || destroyed) return;
      if (mic === 'permission' || mic === 'checking') { stop(); return; }
      stop(); const id = ++revision; const captured = getContext(); detected = false; mic = 'permission'; micMessage = 'Allow microphone access, then say a few words. This check stops after 10 seconds.'; render(); notify(); watch(captured);
      try {
        // The context is created and resumed inside this user click, never on page load.
        inputContext = new Context(); const resumed = inputContext.resume(); resumed?.catch?.(() => {});
        const pending = await media.getUserMedia({ audio: { ...(selectedInput ? { deviceId: { exact: selectedInput } } : {}), echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        if (destroyed || id !== revision || contextKey(getContext()) !== contextKey(captured)) { stopTracks(pending); if (id === revision) stop(); return; }
        capture = pending;
        // Bound microphone ownership even if the browser never resumes Web Audio.
        timeout = setTimeout(() => { if (id === revision) { revision++; finishMic(); clearInterval(watchTimer); watchTimer = null; render(); notify(); } }, MAX_MIC_MS);
        await resumed;
        if (destroyed || id !== revision || contextKey(getContext()) !== contextKey(captured)) { if (id === revision) stop(); return; }
        if (inputContext.state && inputContext.state !== 'running') throw new Error('Your browser paused the sound check. Click Check microphone again.');
        source = inputContext.createMediaStreamSource(capture); analyser = inputContext.createAnalyser(); analyser.fftSize = 256; source.connect(analyser);
        const samples = new Uint8Array(analyser.fftSize);
        mic = 'checking'; micMessage = 'Speak normally and watch the input meter. No audio leaves your device.'; render(); notify();
        sampleTimer = setInterval(() => {
          if (destroyed || id !== revision || !analyser) return;
          analyser.getByteTimeDomainData(samples); let energy = 0;
          for (const value of samples) energy += ((value - 128) / 128) ** 2;
          const rms = Math.sqrt(energy / samples.length); level = Math.min(1, rms * 4);
          if (rms > 0.012) { detected = true; micMessage = 'Input detected. Keep speaking to test, or stop the check.'; }
          render();
        }, 100);
        await refreshDevices();
      } catch (error) {
        if (destroyed || id !== revision) return;
        releaseMic(); clearInterval(watchTimer); watchTimer = null; mic = 'error'; micMessage = messageFor(error); render(); notify();
      }
    }
    async function playTone() {
      if (!speakerSupported || destroyed) return;
      stop(); const id = ++revision; const captured = getContext(); speaker = 'playing'; tonePlayed = false; speakerMessage = 'Playing a short tone. Confirm only if you hear it.'; render(); notify(); watch(captured);
      try {
        outputContext = new Context(); const activeContext = outputContext;
        const resumed = activeContext.resume(); resumed?.catch?.(() => {});
        if (selectedOutput) {
          if (!activeContext.setSinkId) throw new Error('This browser uses your system speaker. Select the system default and try again.');
          await activeContext.setSinkId(selectedOutput);
        }
        await resumed;
        if (destroyed || id !== revision || contextKey(getContext()) !== contextKey(captured)) { closeContext(activeContext); if (id === revision) stop(); return; }
        if (activeContext.state && activeContext.state !== 'running') throw new Error('Your browser paused the tone. Click Play test tone again.');
        const oscillator = activeContext.createOscillator(); const gain = activeContext.createGain(); tone = oscillator;
        oscillator.type = 'sine'; oscillator.frequency.value = 660;
        gain.gain.setValueAtTime(0, activeContext.currentTime); gain.gain.linearRampToValueAtTime(0.1, activeContext.currentTime + 0.05); gain.gain.setValueAtTime(0.1, activeContext.currentTime + 0.55); gain.gain.linearRampToValueAtTime(0, activeContext.currentTime + 0.7);
        oscillator.connect(gain); gain.connect(activeContext.destination);
        oscillator.onended = () => {
          if (destroyed || id !== revision) return;
          tone = null; closeContext(outputContext); outputContext = null; clearInterval(watchTimer); watchTimer = null;
          speaker = 'unconfirmed'; tonePlayed = true; speakerMessage = 'Did you hear the tone? Click “I heard it” to confirm. If not, check volume and output settings.'; render(); notify();
        };
        oscillator.start(); oscillator.stop(activeContext.currentTime + 0.75);
      } catch (error) {
        if (destroyed || id !== revision) return;
        releaseTone(); clearInterval(watchTimer); watchTimer = null; speaker = 'error'; tonePlayed = false; speakerMessage = error?.name === 'NotFoundError' ? 'That speaker is no longer available. Choose the system default or refresh the device list.' : error?.message || 'The tone could not play. Check your system sound settings.'; render(); notify();
      }
    }
    function onClick(event) {
      const action = event.target.closest('[data-device]')?.dataset.device;
      if (action === 'mic') checkMic();
      else if (action === 'tone') playTone();
      else if (action === 'heard' && tonePlayed && speaker !== 'error') { speaker = 'heard'; speakerMessage = 'Speaker confirmed by you. Calls will use the selected output.'; render(); notify(); }
      else if (action === 'refresh') refreshDevices();
    }
    function onSelect(event) {
      if (event.target === el('input')) { stop(); selectedInput = event.target.value; mic = 'idle'; detected = false; micMessage = 'Microphone changed. Check it before your call.'; }
      else if (event.target === el('output')) { stop(); selectedOutput = event.target.value; speaker = 'idle'; tonePlayed = false; speakerMessage = 'Speaker changed. Play a test tone to check it.'; }
      else return;
      render(); notify();
    }
    function destroy() { if (destroyed) return; stop(); destroyed = true; container.removeEventListener('click', onClick); container.removeEventListener('change', onSelect); global.removeEventListener('pagehide', stop); media?.removeEventListener?.('devicechange', refreshDevices); }
    container.addEventListener('click', onClick); container.addEventListener('change', onSelect); global.addEventListener('pagehide', stop); media?.addEventListener?.('devicechange', refreshDevices);
    render();
    return Object.freeze({ stop, destroy, getSelection, getState, refreshDevices });
  }
  global.AcademyDeviceCheck = Object.freeze({ create });
})(window);
