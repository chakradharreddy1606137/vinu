import { Detector, RATE } from "./detector.js";

// Downloads a file with progress. The service worker keeps it, so this happens once.
export async function getFile(url, progress) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Could not get ${url.split("/").pop()} (${r.status}).`);
  const total = Number(r.headers.get("content-length")) || 0, parts = [], reader = r.body.getReader();
  let got = 0;
  for (let step; !(step = await reader.read()).done;) { parts.push(step.value); got += step.value.length; progress?.(got, total); }
  return new Blob(parts).arrayBuffer();
}

export class Ears {
  detector = new Detector();
  #worker; #jobs = new Map(); #next = 1; #ctx; #stream;

  async load(progress) {
    const [engine, model] = await Promise.all([getFile("vendor/shruti/needle.wasm"), getFile("vendor/shruti/shruti-telugu.cact", progress)]);
    if (new TextDecoder("latin1").decode(model.slice(0, 200)).startsWith("<")) throw new Error("The speech file is damaged.");
    this.#worker = new Worker("speech-worker.js");
    this.#worker.onmessage = ({ data }) => {
      const job = this.#jobs.get(data.id);
      this.#jobs.delete(data.id);
      data.error ? job?.reject(new Error("Speech: " + data.error)) : job?.resolve(data.result);
    };
    this.#worker.onerror = (e) => { for (const j of this.#jobs.values()) j.reject(new Error("Speech: " + (e.message || "the engine stopped"))); this.#jobs.clear(); };
    await this.#ask({ type: "load", engine, model }, [engine, model]);
  }
  #ask(message, move) {
    return new Promise((resolve, reject) => {
      const id = this.#next++;
      this.#jobs.set(id, { resolve, reject });
      this.#worker.postMessage({ ...message, id }, move);
    });
  }
  hear(pcm) { return this.#ask({ type: "hear", pcm }, [pcm.buffer]); }

  get on() { return !!this.#stream; }
  async start(onEvent, onLost) {
    if (this.on) return;
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
      await ctx.audioWorklet.addModule("mic-worklet.js");
      const node = new AudioWorkletNode(ctx, "mic", { numberOfOutputs: 0 });
      node.port.onmessage = ({ data }) => this.detector.feed(data).forEach(onEvent);
      ctx.createMediaStreamSource(stream).connect(node);
      await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 1500))]);
      if (ctx.state !== "running") throw new Error("Tap the flower to let me listen.");
    } catch (e) { stream?.getTracks().forEach((t) => t.stop()); ctx.close(); throw e; }
    stream.getTracks().forEach((t) => { t.onended = () => { this.stop(); onLost(); }; }); // a phone call took the microphone
    this.#ctx = ctx; this.#stream = stream;
  }
  stop() {
    this.#stream?.getTracks().forEach((t) => { t.onended = null; t.stop(); });
    this.#ctx?.close();
    this.#stream = this.#ctx = null;
    const talking = this.detector.appIsTalking;
    this.detector = new Detector(); this.detector.appIsTalking = talking;
  }
}
export { RATE };
