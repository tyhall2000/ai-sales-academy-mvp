// Microphone processing stays on the browser's audio thread. Output is silent.
class AcademyPcmCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.pending = new Float32Array(0);
    this.position = 0;
    this.samples = [];
    this.ratio = sampleRate / 16000;
  }
  process(inputs, outputs) {
    for (const output of outputs) for (const channel of output) channel.fill(0);
    const channels = inputs[0];
    if (!channels?.length || !channels[0]?.length) return true;
    const mixed = new Float32Array(channels[0].length);
    for (const channel of channels) for (let i = 0; i < mixed.length; i++) mixed[i] += channel[i] / channels.length;
    const combined = new Float32Array(this.pending.length + mixed.length);
    combined.set(this.pending); combined.set(mixed, this.pending.length);
    while (this.position + 1 < combined.length) {
      const index = Math.floor(this.position);
      const value = combined[index] + (combined[index + 1] - combined[index]) * (this.position - index);
      this.samples.push(Math.max(-1, Math.min(1, value)));
      this.position += this.ratio;
      if (this.samples.length === 1600) {
        const pcm = new ArrayBuffer(3200); const view = new DataView(pcm);
        for (let i = 0; i < 1600; i++) view.setInt16(i * 2, this.samples[i] < 0 ? this.samples[i] * 32768 : this.samples[i] * 32767, true);
        this.port.postMessage({ type: 'pcm', buffer: pcm }, [pcm]);
        this.samples = [];
      }
    }
    const consumed = Math.min(Math.floor(this.position), Math.max(0, combined.length - 1));
    this.pending = combined.slice(consumed);
    this.position -= consumed;
    return true;
  }
}
registerProcessor('academy-pcm-capture', AcademyPcmCapture);
