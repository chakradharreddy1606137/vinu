// The LLM, inside the browser. Optional: the plain commands work without it.
import { Wllama, LoggerWithoutDebug } from "./vendor/wllama/index.js";

export const MODEL = {
  name: "Qwen3.5 0.8B", mb: 533,
  url: "https://huggingface.co/unsloth/Qwen3.5-0.8B-GGUF/resolve/6ab461498e2023f6e3c1baea90a8f0fe38ab64d0/Qwen3.5-0.8B-Q4_K_M.gguf",
};
// Counts starts that never finished: Safari kills the page when memory runs out. Two in a row switch the LLM off.
const CRASHES = "brainCrashes";
let starting = false;
const crashes = () => Number(localStorage.getItem(CRASHES)) || 0;
const count = (n) => localStorage.setItem(CRASHES, String(Math.max(0, n)));
// Leaving the app yourself is not a crash.
document.addEventListener("visibilitychange", () => { if (starting) count(crashes() + (document.hidden ? -1 : 1)); });
window.addEventListener("pagehide", () => { if (starting && !document.hidden) { starting = false; count(crashes() - 1); } });
const file = (name) => fetch(name).then((r) => { if (!r.ok) throw new Error("Missing " + name); return r.text(); });

const tidy = (s) => s.replace(/<\|.*?\|>|[*_#`]|\p{Extended_Pictographic}/gu, "").replace(/\s+/g, " ").trim();

export class Brain {
  ready = false; gpu = true;
  #talk = []; // the last few turns, in memory only
  #llm; #start; #end; #grammar; #queue = Promise.resolve();

  static crashed() { return crashes() >= 2; }
  static forgive() { count(0); }
  #make() {
    const here = (f) => new URL("vendor/wllama/" + f, document.baseURI).href;
    const llm = new Wllama({ default: here("wllama.wasm") }, { allowOffline: true, suppressNativeLog: true, logger: LoggerWithoutDebug });
    llm.setCompat({ wasm: here("wllama-compat.wasm") }); // Safari's build, from our own files so it works offline
    return llm;
  }
  async saved() { return (await this.#make().modelManager.getModels()).some((m) => m.url === MODEL.url); }
  // Was the download started earlier? Then it can go on from there.
  async begun() { const c = this.#make().modelManager.cacheManager; return await c.getSize(await c.getNameFromURL(MODEL.url)) > 0; }
  // iPhone cuts the connection when you leave the app, sometimes without telling the page. No bytes for 30 seconds: connect again.
  async #get(progress) {
    for (let most = 0, tries = 0; ;) {
      const stop = new AbortController();
      let last = Date.now(), tick = last;
      const timer = setInterval(() => { const now = Date.now(); if (document.hidden || now - tick > 10000) last = now; tick = now; if (now - last > 30000) stop.abort(); }, 2000);
      try {
        return await this.#make().modelManager.getModelOrDownload(MODEL.url, { signal: stop.signal, progressCallback: ({ loaded, total }) => {
          last = Date.now();
          if (loaded > most) { most = loaded; tries = 0; }
          progress?.(loaded, total);
        } });
      } catch (e) {
        // The second case: the page before a reload still holds the file for a moment.
        if (!(stop.signal.aborted || e.name === "NoModificationAllowedError") || ++tries > 3) throw e;
        await new Promise((r) => setTimeout(r, 2000));
      } finally { clearInterval(timer); }
    }
  }
  async load(progress) {
    // Get the file first: closing the app during the download is not a crash.
    const model = await this.#get(progress);
    progress?.(1, 1);
    starting = true;
    if (!document.hidden) count(crashes() + 1);
    try {
      [this.#start, this.#end, this.#grammar] = await Promise.all(["prompt_start.txt", "prompt_end.txt", "grammar.gbnf"].map(file));
      const set = { n_ctx: 4096, n_batch: 256, n_ubatch: 64, n_parallel: 2 }; // 64: far less of the instructions is read again each time
      this.gpu = !!navigator.gpu;
      try { this.#llm = this.#make(); await this.#llm.loadModel(model, set); await this.#ask("hello"); }
      catch (e) {
        if (!this.gpu) throw e;
        console.warn("GPU failed, using the processor:", e);
        await this.#llm.exit().catch(() => {});
        this.gpu = false;
        this.#llm = this.#make();
        await this.#llm.loadModel(model, { ...set, n_gpu_layers: 0 });
        await this.#ask("hello");
      }
      this.ready = true;
    } finally { starting = false; count(0); }
  }
  async #ask(sentence) {
    const r = await this.#llm.createCompletion({ prompt: this.#start + sentence + this.#end, max_tokens: 80, temperature: 0, grammar: this.#grammar, cache_prompt: true });
    return r.choices[0].text;
  }
  #next(job) { return this.#queue = this.#queue.catch(() => {}).then(job); }
  answer(sentence) { return this.#next(() => this.#ask(sentence)); }

  // Conversation. Hands over each finished sentence at once, so the voice starts early.
  chat(sentence, language, onSentence, stopped) {
    return this.#next(async () => {
      const turn = (who, text) => `<|im_start|>${who}\n${text}<|im_end|>\n`, now = new Date();
      const prompt = turn("system", `You are Prasamsa, a warm and helpful voice assistant living inside the user's iPhone, with no internet. You are talking aloud, so answer in ${language} with one to three short, natural sentences. No lists, no symbols, no emoji. If you are not sure of a fact, or it needs the internet, say so honestly.`)
        + this.#talk.map(([who, text]) => turn(who, text)).join("")
        + turn("user", `${sentence}`) + "<|im_start|>assistant\n<think>\n\n</think>\n\n";
      let all = "", said = 0;
      const stream = await this.#llm.createCompletion({ prompt, max_tokens: 110, temperature: 0.4, top_p: 0.9, penalty_repeat: 1.1, cache_prompt: true, stream: true });
      for await (const chunk of stream) {
        if (stopped?.()) break;
        all += chunk.choices[0]?.text || "";
        for (let m; (m = all.slice(said).match(/^[^]*?[.!?।](?=\s)/));) { onSentence(tidy(m[0])); said += m[0].length; }
      }
      const rest = tidy(all.slice(said));
      if (rest && !stopped?.()) onSentence(/[.!?।]$/.test(rest) || !said ? rest : ""); // a sentence cut off in the middle is not spoken
      if (all.trim()) this.#talk = [...this.#talk, ["user", sentence], ["assistant", tidy(all)]].slice(-6);
    });
  }
  async remove() { await this.#llm?.exit(); this.ready = false; await this.#make().modelManager.clear(); }
}
