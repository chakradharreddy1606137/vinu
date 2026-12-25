/**
 * Speech Output ("Mouth"): prefers local device voices (English + Telugu) and tracks spoken text for echo filtering.
 */

export class Mouth {
  onChange = () => {};
  spoken = "";
  #turn = 0;
  #until = 0;

  voice(lang) {
    if (!window.speechSynthesis) return null;
    const voices = speechSynthesis.getVoices();
    const match = (localOnly) =>
      voices.find(
        (v) =>
          (!localOnly || v.localService) &&
          v.lang.toLowerCase().replace("_", "-").startsWith(lang)
      );
    return match(true) || match(false) || null;
  }

  unlock() {
    if (!window.speechSynthesis) return;
    const u = new SpeechSynthesisUtterance(" ");
    u.volume = 0;
    speechSynthesis.speak(u);
  }

  say(text, more = false) {
    if (!window.speechSynthesis || !text) return;
    const telugu = /[\u0c00-\u0c7f]/.test(text);
    const voice = this.voice(telugu ? "te" : "en-in") || (!telugu ? this.voice("en") : null);
    if (!more) this.stop();
    const turn = ++this.#turn;
    const u = new SpeechSynthesisUtterance(text);
    const done = () => {
      if (turn === this.#turn) {
        this.#turn++;
        this.#until = 0;
        this.onChange(false);
      }
    };
    if (voice) {
      u.voice = voice;
      u.lang = voice.lang;
    } else {
      u.lang = telugu ? "te-IN" : "en-IN";
    }
    u.onend = u.onerror = done;
    this.spoken = `${this.spoken} ${text}`.slice(-600);
    this.onChange(true);
    speechSynthesis.speak(u);
    this.#until = Math.max(this.#until, Date.now()) + 1500 + text.length * 100;
    setTimeout(done, Math.max(400, this.#until - Date.now()));
  }

  stop() {
    this.#turn++;
    this.#until = 0;
    window.speechSynthesis?.cancel();
    this.onChange(false);
  }
}
