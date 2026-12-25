/**
 * Dual-mode Speech Input ("Ears"):
 * 1) Offline Shruti Telugu/English WASM engine via AudioWorklet + Detector (works offline in iPhone Safari!)
 * 2) Browser Web Speech API fallback when Shruti WASM is not loaded.
 */

import { Detector, RATE } from "./detector.js";

async function fetchBytes(url, progress) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Could not fetch ${url} (${r.status})`);
  const total = Number(r.headers.get("content-length")) || 0;
  const reader = r.body.getReader();
  const parts = [];
  let got = 0;
  for (let step; !(step = await reader.read()).done;) {
    parts.push(step.value);
    got += step.value.length;
    progress?.(got, total);
  }
  return new Blob(parts).arrayBuffer();
}

export class Ears {
  detector = new Detector();
  on = false;
  lang = "en-IN";
  shrutiReady = false;

  #worker = null;
  #jobs = new Map();
  #nextId = 1;
  #loadingShruti = null;
  #rec = null;
  #stream = null;
  #ctx = null;
  #timer = null;
  #onSpeech = () => {};
  #onStart = () => {};
  #onState = () => {};

  static webSpeechSupported() {
    return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
  }

  static supported() {
    return Ears.webSpeechSupported() || Boolean(window.AudioContext || window.webkitAudioContext);
  }

  async loadShruti(progress) {
    if (this.shrutiReady) return;
    if (this.#loadingShruti) return this.#loadingShruti;
    this.#loadingShruti = (async () => {
      const [engine, model] = await Promise.all([
        fetchBytes("vendor/shruti/needle.wasm"),
        fetchBytes("vendor/shruti/shruti-telugu.cact", progress),
      ]);
      if (new TextDecoder("latin1").decode(model.slice(0, 200)).startsWith("<")) {
        throw new Error("Invalid Shruti speech file.");
      }
      this.#worker = new Worker("speech-worker.js");
      this.#worker.onmessage = ({ data }) => {
        const job = this.#jobs.get(data.id);
        this.#jobs.delete(data.id);
        data.error ? job?.reject(new Error(data.error)) : job?.resolve(data.result);
      };
      this.#worker.onerror = (e) => {
        for (const job of this.#jobs.values()) job.reject(new Error(e.message || "Speech worker failed"));
        this.#jobs.clear();
      };
      await this.#askWorker({ type: "load", engine, model }, [engine, model]);
      this.shrutiReady = true;
    })().finally(() => { this.#loadingShruti = null; });
    return this.#loadingShruti;
  }

  #askWorker(message, move) {
    return new Promise((resolve, reject) => {
      const id = this.#nextId++;
      this.#jobs.set(id, { resolve, reject });
      this.#worker.postMessage({ ...message, id }, move);
    });
  }

  async start({ onSpeech, onStart, onState, lang = "en-IN" }) {
    if (this.on) return;
    this.#onSpeech = onSpeech;
    this.#onStart = onStart;
    this.#onState = onState;
    this.lang = lang;

    if (this.shrutiReady && navigator.mediaDevices?.getUserMedia) {
      await this.#startShrutiMic();
      return;
    }

    if (/iPhone|iPad|iPod/.test(navigator.userAgent) && navigator.mediaDevices?.getUserMedia) {
      await this.loadShruti();
      await this.#startShrutiMic();
      return;
    }

    if (!Ears.webSpeechSupported()) {
      await this.loadShruti();
      await this.#startShrutiMic();
      return;
    }
    await this.#startMeter().catch(() => {});
    this.on = true;
    this.#spawnRecognizer();
  }

  async #startShrutiMic() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = new Ctx();
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      });
      await ctx.audioWorklet.addModule("mic-worklet.js");
      const node = new AudioWorkletNode(ctx, "mic", { numberOfOutputs: 0 });
      node.port.onmessage = ({ data }) => {
        for (const ev of this.detector.feed(data)) {
          if (ev.type === "started") this.#onStart();
          else if (ev.type === "ended") {
            this.#askWorker({ type: "hear", pcm: ev.speech }, [ev.speech.buffer])
              .then((txt) => txt?.trim() && this.#onSpeech(txt.trim()))
              .catch(() => {});
          }
        }
      };
      ctx.createMediaStreamSource(stream).connect(node);
      await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 1500))]);
      if (ctx.state !== "running") throw new Error("Tap the orb to allow microphone.");
    } catch (e) {
      stream?.getTracks().forEach((t) => t.stop());
      ctx.close().catch(() => {});
      throw e;
    }
    stream.getTracks().forEach((t) => {
      t.onended = () => { this.stop(); this.#onState(false, "Microphone was interrupted."); };
    });
    this.#ctx = ctx;
    this.#stream = stream;
    this.on = true;
    this.#onState(true);
  }

  async #startMeter() {
    if (!navigator.mediaDevices?.getUserMedia) return;
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) { stream.getTracks().forEach((t) => t.stop()); return; }
    const ctx = new Ctx();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    this.#timer = setInterval(() => {
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      this.detector.level = Math.sqrt(sum / buf.length);
    }, 60);
    this.#stream = stream;
    this.#ctx = ctx;
  }

  #spawnRecognizer() {
    if (!this.on) return;
    const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new Rec();
    rec.lang = this.lang;
    rec.interimResults = false;
    rec.continuous = false;
    rec.onstart = () => this.#onState(true);
    rec.onspeechstart = () => this.#onStart();
    rec.onresult = (e) => {
      const text = e.results?.[0]?.[0]?.transcript?.trim();
      if (text) this.#onSpeech(text);
    };
    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        this.stop();
        this.#onState(false, "Microphone permission denied.");
      } else if (e.error === "network" && !this.shrutiReady) {
        // No internet for the browser's own speech: use the engine on this device.
        this.stop();
        this.loadShruti().then(() => this.start()).catch(() => this.#onState(false, "Speech needs internet once."));
      }
    };
    rec.onend = () => {
      if (this.on) setTimeout(() => this.#spawnRecognizer(), 180);
    };
    this.#rec = rec;
    try { rec.start(); } catch { this.stop(); }
  }

  stop() {
    this.on = false;
    clearInterval(this.#timer);
    this.#timer = null;
    try { this.#rec?.stop(); } catch {}
    this.#rec = null;
    this.#stream?.getTracks().forEach((t) => { t.onended = null; t.stop(); });
    this.#ctx?.close().catch(() => {});
    this.#stream = null;
    this.#ctx = null;
    const talking = this.detector.appIsTalking;
    this.detector = new Detector();
    this.detector.appIsTalking = talking;
    this.#onState(false);
  }
}

export { RATE };
