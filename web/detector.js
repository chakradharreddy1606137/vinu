// Notices when you start and stop talking. Plain maths, so it can be tested without a microphone.
export const RATE = 16000;
const FRAME = 320, END = 35, BEFORE = 20, LONGEST = 15 * 50; // 20 ms frames: 0.7 s of quiet ends it, 0.4 s kept from before, 15 s at most

export class Detector {
  appIsTalking = false; // then it takes a louder, longer sound to interrupt
  level = 0;
  #waiting = new Float32Array(0); #recent = []; #speech = []; #levels = []; #noise = 0.003; #loud = 0; #quiet = 0; #frames = 0; #talking = false;

  feed(samples) {
    const all = new Float32Array(this.#waiting.length + samples.length), events = [];
    all.set(this.#waiting); all.set(samples, this.#waiting.length);
    let at = 0;
    for (; all.length - at >= FRAME; at += FRAME) { const e = this.#step(all.slice(at, at + FRAME)); if (e) events.push(e); }
    this.#waiting = all.slice(at);
    return events;
  }
  #step(frame) {
    const level = this.level = Math.sqrt(frame.reduce((n, x) => n + x * x, 0) / FRAME);
    const limit = Math.max(0.008, this.#noise * 3) * (this.appIsTalking && !this.#talking ? 1.8 : 1), voiced = level > limit;
    if (!this.#talking) {
      // Learn the room: drop quickly, rise slowly, and never from something as loud as speech.
      if (!voiced) this.#noise += (level - this.#noise) * (level < this.#noise ? 0.2 : 0.01);
      this.#recent.push(frame);
      if (this.#recent.length > BEFORE) this.#recent.shift();
      this.#loud = voiced ? this.#loud + 1 : Math.max(0, this.#loud - 2);
      if (this.#loud < (this.appIsTalking ? 8 : 6)) return null;
      this.#talking = true; this.#speech = this.#recent; this.#recent = []; this.#loud = this.#quiet = this.#frames = 0;
      return { type: "started" };
    }
    this.#speech.push(frame); this.#levels.push(level); this.#frames++;
    this.#quiet = voiced ? 0 : this.#quiet + 1;
    if (this.#quiet < END && this.#frames < LONGEST) return null;
    // Nobody talks 15 s without a pause: it was a steady noise, so learn it.
    if (this.#quiet < END) this.#noise = this.#levels.sort((a, b) => a - b)[this.#levels.length >> 2];
    this.#talking = false; this.#levels = [];
    const speech = new Float32Array(this.#speech.length * FRAME);
    this.#speech.forEach((f, i) => speech.set(f, i * FRAME));
    this.#speech = [];
    return { type: "ended", speech };
  }
}
