// Speaks with the phone's own voices, which work offline.
export class Mouth {
  onChange = () => {};
  spoken = ""; // what it said lately, to recognise its own echo
  #turn = 0; #until = 0;
  voice(lang) { return speechSynthesis.getVoices().find((v) => v.localService && v.lang.toLowerCase().replace("_", "-").startsWith(lang)); } // never an online voice: it would send your words away
  unlock() { // iPhone lets a page speak only after it has spoken once from a tap
    if (window.speechSynthesis) { const u = new SpeechSynthesisUtterance(" "); u.volume = 0; speechSynthesis.speak(u); }
  }
  // more: say it after what is being said now, instead of cutting that off.
  say(text, more) {
    if (!window.speechSynthesis || !text) return;
    const telugu = /[\u0c00-\u0c7f]/.test(text), voice = this.voice(telugu ? "te" : "en-in") || (!telugu && this.voice("en"));
    if (!voice) return; // no such voice on this phone: the words are still on the screen
    if (!more) this.stop();
    const turn = ++this.#turn, u = new SpeechSynthesisUtterance(text), done = () => { if (turn === this.#turn) { this.#turn++; this.#until = 0; this.onChange(false); } };
    u.voice = voice; u.lang = voice.lang; u.onend = u.onerror = done;
    this.spoken = (this.spoken + " " + text).slice(-600);
    this.onChange(true);
    speechSynthesis.speak(u);
    this.#until = Math.max(this.#until, Date.now()) + 1500 + text.length * 110;
    setTimeout(done, this.#until - Date.now()); // Safari sometimes forgets to say it has finished
  }
  stop() { this.#turn++; this.#until = 0; window.speechSynthesis?.cancel(); this.onChange(false); }
}
