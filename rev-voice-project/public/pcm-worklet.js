class PCMWriter extends AudioWorkletProcessor {
  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;
    const data = input[0];
    const pcm16 = new Int16Array(data.length);
    for (let i = 0; i < data.length; i++) {
      const s = Math.max(-1, Math.min(1, data[i]));
      pcm16[i] = (s < 0 ? s * 0x8000 : s * 0x7FFF) | 0;
    }
    let bin = '';
    for (let i = 0; i < pcm16.length; i++) {
      const v = pcm16[i];
      bin += String.fromCharCode(v & 0xff, (v >> 8) & 0xff);
    }
    const base64 = btoa(bin);
    this.port.postMessage({ type: 'chunk', base64 });
    return true;
  }
}
registerProcessor('pcm-writer', PCMWriter);
