/**
 * On-device iPhone/Browser LLM ("OfflineBrain"): Qwen3.5 0.8B Q4 via wllama WASM.
 * Loads wllama dynamically only when offline AI is downloaded/used so initial startup stays instant.
 */

export const OFFLINE_MODEL = {
  name: "Qwen3.5 0.8B",
  mb: 533,
  url: "https://huggingface.co/unsloth/Qwen3.5-0.8B-GGUF/resolve/6ab461498e2023f6e3c1baea90a8f0fe38ab64d0/Qwen3.5-0.8B-Q4_K_M.gguf",
};

const CRASHES = "prasamsa_brain_crashes";
let starting = false;
const crashes = () => Number(localStorage.getItem(CRASHES)) || 0;
const setCrashes = (n) => localStorage.setItem(CRASHES, String(Math.max(0, n)));

document.addEventListener("visibilitychange", () => {
  if (starting) setCrashes(crashes() + (document.hidden ? -1 : 1));
});
window.addEventListener("pagehide", () => {
  if (starting && !document.hidden) {
    starting = false;
    setCrashes(crashes() - 1);
  }
});

const readText = (name) => fetch(name).then((r) => {
  if (!r.ok) throw new Error(`Missing ${name}`);
  return r.text();
});

const tidy = (s) => s.replace(/<\|.*?\|>|[*_#`]|\p{Extended_Pictographic}/gu, "").replace(/\s+/g, " ").trim();

export class OfflineBrain {
  ready = false;
  gpu = true;
  #talk = [];
  #llm = null;
  #start = "";
  #end = "";
  #grammar = "";
  #queue = Promise.resolve();
  #mod = null;

  static crashed() { return crashes() >= 2; }
  static forgive() { setCrashes(0); }

  async #make() {
    if (!this.#mod) this.#mod = await import("./vendor/wllama/index.js");
    const { Wllama, LoggerWithoutDebug } = this.#mod;
    const here = (f) => new URL(`vendor/wllama/${f}`, document.baseURI).href;
    const llm = new Wllama({ default: here("wllama.wasm") }, { allowOffline: true, suppressNativeLog: true, logger: LoggerWithoutDebug });
    llm.setCompat({ wasm: here("wllama-compat.wasm") });
    return llm;
  }

  async saved() {
    try {
      const llm = await this.#make();
      return (await llm.modelManager.getModels()).some((m) => m.url === OFFLINE_MODEL.url);
    } catch {
      return false;
    }
  }

  async #get(progress) {
    for (let most = 0, tries = 0; ;) {
      const stop = new AbortController();
      let last = Date.now();
      let tick = last;
      const timer = setInterval(() => {
        const now = Date.now();
        if (document.hidden || now - tick > 10000) last = now;
        tick = now;
        if (now - last > 30000) stop.abort();
      }, 2000);
      try {
        const llm = await this.#make();
        return await llm.modelManager.getModelOrDownload({ url: OFFLINE_MODEL.url }, {
          signal: stop.signal,
          progressCallback: ({ loaded, total }) => {
            last = Date.now();
            if (loaded > most) { most = loaded; tries = 0; }
            progress?.(loaded, total);
          },
        });
      } catch (e) {
        if (!(stop.signal.aborted || e.name === "NoModificationAllowedError") || ++tries > 3) throw e;
        await new Promise((r) => setTimeout(r, 2000));
      } finally {
        clearInterval(timer);
      }
    }
  }

  async load(progress) {
    const model = await this.#get(progress);
    progress?.(1, 1);
    starting = true;
    if (!document.hidden) setCrashes(crashes() + 1);
    try {
      [this.#start, this.#end, this.#grammar] = await Promise.all(["prompt_start.txt", "prompt_end.txt", "grammar.gbnf"].map(readText));
      const opts = { n_ctx: 4096, n_batch: 256, n_ubatch: 64, n_parallel: 2 };
      this.gpu = Boolean(navigator.gpu);
      try {
        this.#llm = await this.#make();
        await this.#llm.loadModel(model, opts);
        await this.#ask("hello");
      } catch (e) {
        if (!this.gpu) throw e;
        await this.#llm?.exit().catch(() => {});
        this.gpu = false;
        this.#llm = await this.#make();
        await this.#llm.loadModel(model, { ...opts, n_gpu_layers: 0 });
        await this.#ask("hello");
      }
      this.ready = true;
    } finally {
      starting = false;
      setCrashes(0);
    }
  }

  async #ask(sentence) {
    const r = await this.#llm.createCompletion({
      prompt: this.#start + sentence + this.#end,
      max_tokens: 80,
      temperature: 0,
      grammar: this.#grammar,
      cache_prompt: true,
    });
    return r.choices[0].text;
  }

  #next(job) {
    return (this.#queue = this.#queue.catch(() => {}).then(job));
  }

  answer(sentence) {
    return this.#next(() => this.#ask(sentence));
  }

  chat(sentence, language) {
    return this.#next(async () => {
      const turn = (who, text) => `<|im_start|>${who}\n${text}<|im_end|>\n`;
      const prompt =
        turn("system", `You are Prasamsa, a warm voice assistant inside the user's iPhone, with no internet. Answer aloud in ${language} in 1 to 3 short natural sentences without lists or emoji.`) +
        this.#talk.map(([who, text]) => turn(who, text)).join("") +
        turn("user", sentence) +
        "<|im_start|>assistant\n<think>\n\n</think>\n\n";
      const r = await this.#llm.createCompletion({
        prompt,
        max_tokens: 110,
        temperature: 0.4,
        top_p: 0.9,
        penalty_repeat: 1.1,
        cache_prompt: true,
      });
      const out = tidy(r.choices?.[0]?.text || "");
      if (out) this.#talk = [...this.#talk, ["user", sentence], ["assistant", out]].slice(-6);
      return out || "I am listening.";
    });
  }

  async remove() {
    await this.#llm?.exit();
    this.ready = false;
    const llm = await this.#make();
    await llm.modelManager.clear();
  }
}
