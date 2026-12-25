// Turns the microphone's own rate (usually 48000) into the 16000 the speech model needs.
class Mic extends AudioWorkletProcessor {
  constructor() { super(); this.step = sampleRate / 16000; this.sum = 0; this.count = 0; this.at = 0; this.out = []; }
  process(inputs) {
    const input = inputs[0][0];
    if (!input) return true;
    for (const x of input) {
      this.sum += x; this.count++; this.at++;
      if (this.at >= this.step) { this.out.push(this.sum / this.count); this.sum = this.count = 0; this.at -= this.step; }
    }
    if (this.out.length >= 640) { const block = new Float32Array(this.out); this.out = []; this.port.postMessage(block, [block.buffer]); }
    return true;
  }
}
registerProcessor("mic", Mic);
