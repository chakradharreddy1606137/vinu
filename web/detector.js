/**
 * Voice Activity & Barge-In Detector (16 kHz mono PCM).
 * Adapts to steady background noise (e.g. ceiling fan) and ignores brief clicks.
 */

export const RATE = 16000;

export class Detector {
  level = 0;
  appIsTalking = false;
  #ring = new Float32Array(RATE * 0.4);
  #at = 0;
  #noise = 0.004;
  #speech = [];
  #voiced = 0;
  #silent = 0;
  #active = false;
  #room = 0;

  feed(chunk) {
    const out = [];
    for (let i = 0; i < chunk.length; i += 320) {
      const frame = chunk.subarray(i, Math.min(i + 320, chunk.length));
      if (frame.length < 160) continue;
      let sum = 0;
      for (let j = 0; j < frame.length; j++) sum += frame[j] * frame[j];
      const rms = Math.sqrt(sum / frame.length);
      this.level = rms;
      const ms = (frame.length / RATE) * 1000;

      if (!this.#active) {
        for (let j = 0; j < frame.length; j++) {
          this.#ring[this.#at++ % this.#ring.length] = frame[j];
        }
        const gate = Math.max(0.012, this.#noise * (this.appIsTalking ? 3.4 : 2.5));
        if (rms > gate) {
          this.#voiced += ms;
          const need = this.appIsTalking ? 140 : 100;
          if (this.#voiced >= need) {
            this.#active = true;
            this.#silent = 0;
            this.#speech = [this.#snapshot()];
            this.#speech.push(Float32Array.from(frame));
            out.push({ type: "started" });
          }
        } else {
          this.#voiced = Math.max(0, this.#voiced - ms);
          this.#room += ms;
          const alpha = this.#room < 1500 ? 0.08 : 0.02;
          this.#noise = this.#noise * (1 - alpha) + rms * alpha;
        }
      } else {
        this.#speech.push(Float32Array.from(frame));
        const total = this.#speech.reduce((n, p) => n + p.length, 0);
        const holdGate = Math.max(0.01, this.#noise * 2.0);
        if (rms > holdGate) this.#silent = 0;
        else this.#silent += ms;

        if (this.#silent >= 700 || total >= RATE * 15) {
          out.push({ type: "ended", speech: this.#join(total) });
          this.#active = false;
          this.#voiced = 0;
          this.#silent = 0;
          this.#speech = [];
        }
      }
    }
    return out;
  }

  #snapshot() {
    const out = new Float32Array(this.#ring.length);
    const pos = this.#at % this.#ring.length;
    out.set(this.#ring.subarray(pos));
    out.set(this.#ring.subarray(0, pos), this.#ring.length - pos);
    return out;
  }

  #join(total) {
    const out = new Float32Array(total);
    let offset = 0;
    for (const part of this.#speech) {
      out.set(part, offset);
      offset += part.length;
    }
    return out;
  }
}
