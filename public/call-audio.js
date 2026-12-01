// Full-length call recordings for call-source import. The browser decodes the
// recording, mixes it to mono phone-quality audio (8 kHz), and splits it into
// parts of under three minutes, cut at the quietest moment near each boundary.
// Each part is a small WAV file the existing transcription endpoint accepts
// (3 MB and five minutes per request). Nothing is stored: the parts exist only
// in this page's memory while they upload.
(function (root) {
  'use strict';
  const RATE = 8000;
  const LIMITS = Object.freeze({
    maxRecordingSeconds: 30 * 60,
    maxFileBytes: 150 * 1024 * 1024,
    partSeconds: 170,
    searchSeconds: 15,
  });

  /** Mono 8 kHz samples from any channel layout and sample rate (box-filter average, then decimate). */
  function toPhoneQuality(channels, sampleRate) {
    if (!Array.isArray(channels) || !channels.length || !(sampleRate >= RATE)) throw new Error('This recording could not be read.');
    const length = channels[0].length, ratio = sampleRate / RATE, out = new Float32Array(Math.floor(length / ratio));
    for (let i = 0; i < out.length; i++) {
      const start = Math.floor(i * ratio), end = Math.max(start + 1, Math.floor((i + 1) * ratio));
      let sum = 0, count = 0;
      for (const data of channels) for (let j = start; j < end && j < length; j++) { sum += data[j]; count++; }
      out[i] = count ? sum / count : 0;
    }
    return out;
  }

  /** Part boundaries in samples. Each cut falls at the quietest 300 ms in the last few seconds before the limit. */
  function partBounds(samples, { partSeconds = LIMITS.partSeconds, searchSeconds = LIMITS.searchSeconds, rate = RATE } = {}) {
    const total = samples.length, size = Math.floor(partSeconds * rate), search = Math.floor(searchSeconds * rate), win = Math.floor(0.3 * rate);
    const bounds = [];
    let start = 0;
    while (total - start > size) {
      const limit = start + size;
      let best = limit, quietest = Infinity;
      for (let at = limit - search; at + win <= limit; at += Math.floor(win / 2)) {
        let energy = 0;
        for (let j = at; j < at + win; j++) energy += samples[j] * samples[j];
        if (energy < quietest) { quietest = energy; best = at + Math.floor(win / 2); }
      }
      bounds.push([start, best]);
      start = best;
    }
    if (total - start > 0) bounds.push([start, total]);
    return bounds;
  }

  /** 16-bit PCM WAV bytes for one part. */
  function wavBytes(samples, rate = RATE) {
    const bytes = new Uint8Array(44 + samples.length * 2), view = new DataView(bytes.buffer);
    const text = (offset, value) => { for (let i = 0; i < value.length; i++) bytes[offset + i] = value.charCodeAt(i); };
    text(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); text(8, 'WAVEfmt ');
    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
    text(36, 'data'); view.setUint32(40, samples.length * 2, true);
    for (let i = 0; i < samples.length; i++) view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 0x7fff, true);
    return bytes;
  }

  function base64(bytes) {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(binary);
  }

  /** Decodes a recording in the browser. Tries low sample rates first to keep memory small. */
  async function decode(file) {
    const Offline = root.OfflineAudioContext || root.webkitOfflineAudioContext;
    if (!Offline) throw new Error('This browser cannot read audio files. Paste a transcript instead.');
    const data = await file.arrayBuffer();
    let lastError;
    for (const rate of [16000, 22050, 44100]) {
      let context;
      try { context = new Offline(1, rate, rate); } catch (error) { lastError = error; continue; }
      try {
        const audio = await context.decodeAudioData(data.slice(0));
        const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i));
        return { channels, sampleRate: audio.sampleRate, seconds: audio.duration };
      } catch (error) { lastError = error; break; }
    }
    throw new Error(`This audio file could not be decoded${lastError?.message ? ` (${lastError.message})` : ''}. Export it as MP3, M4A or WAV and try again.`);
  }

  /** Splits a recording into parts. part(i) encodes one upload body at a time, so only one part's WAV is in memory. */
  async function prepare(file) {
    if (!file || file.size > LIMITS.maxFileBytes) throw new Error('Choose a recording smaller than 150 MB.');
    const decoded = await decode(file);
    if (decoded.seconds > LIMITS.maxRecordingSeconds) throw new Error('Use a recording of 30 minutes or less. Trim it, or import it in two halves.');
    const samples = toPhoneQuality(decoded.channels, decoded.sampleRate), bounds = partBounds(samples);
    const part = index => { const [start, end] = bounds[index]; return { audioBase64: base64(wavBytes(samples.subarray(start, end))), mimeType: 'audio/wav', durationMs: Math.max(250, Math.round(((end - start) / RATE) * 1000)) }; };
    return { seconds: decoded.seconds, count: bounds.length, part };
  }

  root.AcademyCallAudio = Object.freeze({ LIMITS, RATE, toPhoneQuality, partBounds, wavBytes, prepare });
})(typeof window !== 'undefined' ? window : globalThis);
